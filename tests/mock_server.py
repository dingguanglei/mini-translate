#!/usr/bin/env python3
"""本地 Mock LLM 与测试夹具服务器（127.0.0.1:8787）。"""
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

TESTS_DIR = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PORT = 8787

lock = threading.Lock()
stats = {"requests": 0, "items": 0}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # 保持日志简洁
        print(f"[mock] {format % args}", flush=True)

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")

    def _json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def _file(self, filename):
        path = TESTS_DIR / filename
        if not path.exists():
            self.send_response(404)
            self.end_headers()
            return
        body = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/fixture.html":
            self._file("fixture.html")
        elif path == "/frame.html":
            self._file("frame.html")
        elif path == "/stats":
            with lock:
                self._json(200, dict(stats))
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        length = int(self.headers.get("Content-Length") or "0")
        raw = self.rfile.read(length) if length > 0 else b""
        if path == "/reset":
            with lock:
                stats["requests"] = 0
                stats["items"] = 0
            self._json(200, {"ok": True})
            return
        if path == "/v1/chat/completions":
            try:
                data = json.loads(raw.decode("utf-8"))
                user_msg = data["messages"][-1]["content"]
                arr = json.loads(user_msg)
                if not isinstance(arr, list):
                    raise ValueError("not a list")
            except Exception as exc:
                self._json(400, {"error": {"message": f"bad request: {exc}"}})
                return

            with lock:
                stats["requests"] += 1
                stats["items"] += len(arr)

            if any("FAIL401" in str(x) for x in arr):
                self._json(401, {"error": {"message": "Invalid API key"}})
                return

            time.sleep(0.3)
            translated = [f"【译】{s}" for s in arr]
            self._json(
                200,
                {
                    "choices": [
                        {
                            "message": {"content": json.dumps(translated, ensure_ascii=False)},
                            "finish_reason": "stop",
                        }
                    ]
                },
            )
            return
        self.send_response(404)
        self.end_headers()


if __name__ == "__main__":
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Mock server listening on http://{HOST}:{PORT}", flush=True)
    srv.serve_forever()
