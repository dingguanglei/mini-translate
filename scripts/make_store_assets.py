#!/usr/bin/env python3
"""使用 Playwright 渲染 Chrome Web Store / Edge Add-ons 商店截图（1280x800）与小型宣传图（440x280）。"""
import base64
import json
import shutil
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "store" / "assets-src"
OUT = ROOT / "store" / "assets"
PROFILE = ROOT / "tests" / ".assets_profile"
HOST = "127.0.0.1"
PORT = 8799

TRANSLATIONS = {
    " ".join(k.split()): v
    for k, v in json.loads((SRC / "demo_translations.json").read_text("utf-8")).items()
}


class DemoHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        print(f"[demo] {format % args}", flush=True)

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/demo.html":
            body = (SRC / "demo.html").read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self._cors()
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path == "/v1/chat/completions":
            length = int(self.headers.get("Content-Length") or "0")
            raw = self.rfile.read(length) if length > 0 else b"{}"
            data = json.loads(raw.decode("utf-8"))
            arr = json.loads(data["messages"][-1]["content"])
            out = []
            for s in arr:
                norm = " ".join(str(s).split())
                out.append(TRANSLATIONS.get(norm, s))
            payload = json.dumps(
                {
                    "choices": [
                        {
                            "message": {"content": json.dumps(out, ensure_ascii=False)},
                            "finish_reason": "stop",
                        }
                    ]
                },
                ensure_ascii=False,
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self._cors()
            self.end_headers()
            self.wfile.write(payload)
            return
        self.send_response(404)
        self.end_headers()


def data_uri(path: Path, mime: str) -> str:
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def capture(headless: bool) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    if PROFILE.exists():
        shutil.rmtree(PROFILE)
    PROFILE.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(
            str(PROFILE),
            channel="chromium",
            headless=headless,
            args=[
                f"--disable-extensions-except={ROOT}",
                f"--load-extension={ROOT}",
            ],
            viewport={"width": 1280, "height": 800},
            device_scale_factor=1,
            color_scheme="light",
        )
        try:
            sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=20000)
            ext_id = sw.url.split("/")[2]
            print(f"Service worker ready (headless={headless}, ext_id={ext_id})", flush=True)

            # 写入演示配置并关闭首次安装自动打开的设置页
            sw.evaluate(f"""() => chrome.storage.local.set({{config: {{
                provider: 'openai',
                endpoint: 'http://{HOST}:{PORT}/v1/chat/completions',
                apiKey: 'demo-key',
                model: 'gpt-5.6-luna',
                thinkingLevel: 'off',
                targetLang: 'zh-CN',
                batchSize: 24,
                concurrency: 4,
                lazyTranslate: true,
                systemPrompt: '',
                extraPrompt: ''
            }}}})""")
            sw.evaluate("() => chrome.storage.sync.set({prefs: {showFab: true, fabCollapsed: false, fabTop: null}})")
            for pg in list(ctx.pages):
                if pg.url.startswith(f"chrome-extension://{ext_id}"):
                    pg.close()

            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.set_viewport_size({"width": 1280, "height": 800})
            page.goto(f"http://{HOST}:{PORT}/demo.html", wait_until="networkidle")
            page.wait_for_selector("#mini-translate-ui", state="attached", timeout=10000)
            page.wait_for_selector("#mini-translate-ui .fab-main", state="visible", timeout=10000)

            # 1) 双语对照翻译截图
            page.locator("#mini-translate-ui .fab-main").click()
            try:
                page.wait_for_function(
                    "() => document.querySelectorAll('.mini-translate-block:not(.mini-translate-loading)').length >= 5 && document.querySelectorAll('.mini-translate-loading').length === 0",
                    timeout=20000,
                )
            except Exception:
                counts = page.evaluate("""() => ({
                    done: document.querySelectorAll('.mini-translate-block:not(.mini-translate-loading)').length,
                    loading: document.querySelectorAll('.mini-translate-loading').length,
                    toast: document.getElementById('mini-translate-ui')?.shadowRoot?.querySelector('.toast')?.textContent || ''
                })""")
                print(f"Wait debug counts={counts}", flush=True)
                raise
            page.mouse.move(10, 10)
            page.wait_for_timeout(800)
            shot1 = OUT / "screenshot-1-bilingual.jpg"
            page.screenshot(path=str(shot1), type="jpeg", quality=92)
            print(f"Saved {shot1}", flush=True)

            # 2) 选区划词翻译截图
            page.reload(wait_until="networkidle")
            page.wait_for_selector("#mini-translate-ui .fab-main", state="visible", timeout=10000)
            orig_sentence = "Good browser extensions feel invisible until the moment you need them."
            tr_sentence = TRANSLATIONS[orig_sentence]
            page.evaluate("""(sentence) => {
                const p = document.querySelector('article p');
                if (!p || !p.firstChild) return;
                const text = p.firstChild.textContent || '';
                const idx = text.indexOf(sentence);
                if (idx < 0) return;
                const range = document.createRange();
                range.setStart(p.firstChild, idx);
                range.setEnd(p.firstChild, idx + sentence.length);
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
            }""", orig_sentence)
            sw.evaluate("""async ({orig, tr}) => {
                const tabs = await chrome.tabs.query({url: 'http://127.0.0.1:8799/*'});
                if (!tabs.length) throw new Error('demo tab not found');
                await chrome.tabs.sendMessage(tabs[0].id, {
                    type: 'showSelectionTranslation',
                    original: orig,
                    translation: tr
                }, {frameId: 0});
            }""", {"orig": orig_sentence, "tr": tr_sentence})
            page.wait_for_timeout(500)
            shot2 = OUT / "screenshot-2-selection.jpg"
            page.screenshot(path=str(shot2), type="jpeg", quality=92)
            print(f"Saved {shot2}", flush=True)

            # 3) 弹窗合成截图：先切到官方端点与占位 key，确保摘要显示正式模型名
            sw.evaluate("""async () => {
                await chrome.storage.local.set({config: {
                    provider: 'openai',
                    endpoint: 'https://api.openai.com/v1/responses',
                    apiKey: 'demo-key-placeholder',
                    model: 'gpt-5.6-luna',
                    thinkingLevel: 'low',
                    targetLang: 'zh-CN',
                    batchSize: 24,
                    concurrency: 8,
                    lazyTranslate: true,
                    systemPrompt: '',
                    extraPrompt: ''
                }});
            }""")
            popup_page = ctx.new_page()
            popup_page.set_viewport_size({"width": 256, "height": 420})
            popup_cdp = ctx.new_cdp_session(popup_page)
            popup_cdp.send("Emulation.setDeviceMetricsOverride", {
                "width": 256, "height": 420, "deviceScaleFactor": 2, "mobile": False
            })
            popup_page.goto(f"chrome-extension://{ext_id}/popup.html", wait_until="networkidle")
            popup_page.wait_for_function(
                "() => (document.getElementById('cfgSummary')?.textContent || '').includes('gpt-5.6-luna')",
                timeout=5000,
            )
            popup_page.wait_for_timeout(200)
            popup_tmp = OUT / "_popup_tmp.png"
            popup_page.locator("body").screenshot(path=str(popup_tmp))
            popup_page.close()

            comp = ctx.new_page()
            comp.set_viewport_size({"width": 1280, "height": 800})
            comp.set_content(f"""<!doctype html>
<html><head><meta charset="utf-8"><style>
  html, body {{ margin: 0; padding: 0; width: 1280px; height: 800px; overflow: hidden; position: relative; }}
  .bg {{ position: absolute; inset: 0; width: 1280px; height: 800px; object-fit: cover; }}
  .dim {{ position: absolute; inset: 0; background: rgba(0, 0, 0, 0.25); }}
  .pop {{
    position: absolute; top: 24px; right: 24px; width: 232px;
    border-radius: 12px; overflow: hidden;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.35), 0 2px 8px rgba(0, 0, 0, 0.16);
    display: block;
  }}
</style></head>
<body>
  <img class="bg" src="{data_uri(shot1, 'image/jpeg')}">
  <div class="dim"></div>
  <img class="pop" src="{data_uri(popup_tmp, 'image/png')}">
</body></html>""")
            comp.wait_for_timeout(300)
            shot3 = OUT / "screenshot-3-popup.jpg"
            comp.screenshot(path=str(shot3), type="jpeg", quality=92)
            comp.close()
            popup_tmp.unlink(missing_ok=True)
            print(f"Saved {shot3}", flush=True)

            # 4) 设置页截图（保持官方端点，不显示任何 apiKey 圆点，避免 127.0.0.1）
            opt_page = ctx.new_page()
            opt_page.set_viewport_size({"width": 1280, "height": 800})
            opt_page.goto(f"chrome-extension://{ext_id}/options.html", wait_until="networkidle")
            opt_page.wait_for_timeout(400)
            shot4 = OUT / "screenshot-4-options.jpg"
            opt_page.screenshot(path=str(shot4), type="jpeg", quality=92)
            opt_page.close()
            print(f"Saved {shot4}", flush=True)

            # 5) 小型宣传图 440x280
            promo = ctx.new_page()
            promo.set_viewport_size({"width": 440, "height": 280})
            promo.set_content(f"""<!doctype html>
<html><head><meta charset="utf-8"><style>
  html, body {{
    margin: 0; padding: 0; width: 440px; height: 280px; overflow: hidden;
    background: linear-gradient(135deg, #4aa3ff 0%, #0a6cff 100%);
    font-family: -apple-system, "SF Pro Display", "PingFang SC", "Microsoft YaHei", sans-serif;
    display: flex; align-items: center; justify-content: center;
  }}
  .wrap {{
    display: flex; align-items: center; gap: 22px; padding: 0 32px; width: 100%; box-sizing: border-box;
  }}
  .icon {{
    width: 96px; height: 96px; flex: none;
    filter: drop-shadow(0 8px 18px rgba(0, 0, 0, 0.22));
  }}
  .text {{ color: #ffffff; }}
  .title {{ font-size: 28px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.2; margin: 0 0 8px; }}
  .sub {{ font-size: 14px; font-weight: 500; opacity: 0.94; line-height: 1.4; margin: 0 0 10px; }}
  .note {{ font-size: 12px; opacity: 0.82; line-height: 1.4; margin: 0; }}
</style></head>
<body>
  <div class="wrap">
    <img class="icon" src="{data_uri(ROOT / 'icons' / 'icon128.png', 'image/png')}">
    <div class="text">
      <div class="title">极简双语翻译</div>
      <div class="sub">Mini Translate · 网页双语对照翻译</div>
      <div class="note">自带 LLM 端点 · 轻量按需</div>
    </div>
  </div>
</body></html>""")
            promo.wait_for_timeout(300)
            shot5 = OUT / "promo-small-440x280.jpg"
            promo.screenshot(path=str(shot5), type="jpeg", quality=92)
            promo.close()
            print(f"Saved {shot5}", flush=True)
        finally:
            ctx.close()
            if PROFILE.exists():
                shutil.rmtree(PROFILE, ignore_errors=True)


def main() -> None:
    srv = ThreadingHTTPServer((HOST, PORT), DemoHandler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    print(f"Demo server on http://{HOST}:{PORT}", flush=True)
    try:
        try:
            capture(headless=True)
        except Exception as exc:
            print(f"Headless capture failed: {exc}; retrying headful...", flush=True)
            capture(headless=False)
    finally:
        srv.shutdown()
        srv.server_close()


if __name__ == "__main__":
    main()
