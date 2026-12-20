#!/usr/bin/env python3
"""极简双语翻译 MV3 扩展端到端测试（需要 mock_server.py 在 127.0.0.1:8787 运行）。"""
import json
import shutil
import sys
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PROFILE = ROOT / "tests" / ".profile"
BASE_URL = "http://127.0.0.1:8787"


def http_get_json(path: str):
    with urllib.request.urlopen(BASE_URL + path, timeout=5) as resp:
        return json.loads(resp.read().decode("utf-8"))


def http_post(path: str):
    req = urllib.request.Request(BASE_URL + path, method="POST", data=b"")
    with urllib.request.urlopen(req, timeout=5) as resp:
        return json.loads(resp.read().decode("utf-8"))


def run_suite(headless: bool) -> None:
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
        )
        try:
            sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=20000)
            ext_id = sw.url.split("/")[2]
            print(f"PASS: service worker loaded (headless={headless}, ext_id={ext_id})")

            sw.evaluate("""() => chrome.storage.local.set({config: {
                provider: 'openai',
                endpoint: 'http://127.0.0.1:8787/v1/chat/completions',
                apiKey: 'test-key',
                model: 'mock',
                thinkingLevel: 'off',
                targetLang: 'zh-CN',
                batchSize: 24,
                concurrency: 4,
                lazyTranslate: true
            }})""")
            sw.evaluate("() => chrome.storage.sync.set({prefs: {showFab: true, fabCollapsed: false, fabTop: null}})")

            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)

            page.goto(BASE_URL + "/fixture.html", wait_until="networkidle")
            page.wait_for_selector("#mini-translate-ui", state="attached", timeout=5000)
            page.wait_for_selector("#mini-translate-ui .fab-main", state="visible", timeout=5000)
            print("PASS: #mini-translate-ui mounted")

            assert page.locator("#mini-translate-style").count() == 0, "style should not be injected before clicking translate"
            print("PASS: #mini-translate-style absent before translate")

            # 1) 懒加载模式
            http_post("/reset")
            fab = page.locator("#mini-translate-ui .fab-main")
            fab.click()
            page.wait_for_function(
                "() => document.querySelectorAll('.mini-translate-block:not(.mini-translate-loading)').length > 5",
                timeout=15000,
            )
            page.wait_for_timeout(2000)
            st_lazy = http_get_json("/stats")
            print(f"INFO: lazy stats after initial viewport = {st_lazy}")
            assert 0 < st_lazy["items"] < 200, f"expected lazy items in (0, 200), got {st_lazy}"
            print("PASS: lazy translation limited initial requests")

            first_tr = page.evaluate("""() => {
                const p1 = document.getElementById('p-1');
                const n = p1 && p1.nextElementSibling;
                return n && n.hasAttribute('data-mini-translate') ? n.textContent : '';
            }""")
            assert first_tr.startswith("【译】"), f"expected first translation prefix, got: {first_tr!r}"
            print("PASS: first paragraph translated with expected prefix")

            pre_tr = page.evaluate("""() => {
                const pre = document.querySelector('pre');
                return !!(pre && pre.nextElementSibling && pre.nextElementSibling.hasAttribute('data-mini-translate'));
            }""")
            assert not pre_tr, "pre/code block must not be translated"
            tiny_tr = page.evaluate("""() => {
                const d = document.querySelector('.tiny');
                return !!(d && d.nextElementSibling && d.nextElementSibling.hasAttribute('data-mini-translate'));
            }""")
            assert not tiny_tr, "9px tiny text must not be translated"
            print("PASS: pre/code and 9px text skipped")

            # 2) 滚动触发懒加载到底部
            for _ in range(10):
                page.mouse.wheel(0, 3000)
                page.wait_for_timeout(400)
            page.wait_for_timeout(2000)
            st_after = http_get_json("/stats")
            print(f"INFO: lazy stats after scrolling = {st_after}")
            assert st_after["items"] > st_lazy["items"], f"expected items to grow after scroll: {st_lazy} -> {st_after}"
            last_tr = page.evaluate("""() => {
                const p = document.getElementById('p-300');
                const n = p && p.nextElementSibling;
                return n && n.hasAttribute('data-mini-translate') ? n.textContent : '';
            }""")
            assert last_tr.startswith("【译】"), f"expected last paragraph translated after scroll, got: {last_tr!r}"
            print("PASS: scrolling triggered translation down to paragraph 300")

            # 3) iframe 按需注入并翻译
            fl = page.frame_locator("iframe#subframe")
            fl.locator(".mini-translate-block:not(.mini-translate-loading)").first.wait_for(timeout=10000)
            print("PASS: iframe injected and translated on demand")

            # 4) 再次点击 FAB 还原
            fab.click()
            page.wait_for_function("() => document.querySelectorAll('[data-mini-translate]').length === 0", timeout=5000)
            assert page.locator("#mini-translate-style").count() == 0, "style should be removed after restore"
            iframe_left = fl.locator("[data-mini-translate]").count()
            assert iframe_left == 0, f"expected 0 translated nodes in iframe after restore, got {iframe_left}"
            print("PASS: restore cleared main document, style tag, and iframe")

            # 5) 非懒加载模式
            sw.evaluate("""() => chrome.storage.local.set({config: {
                provider: 'openai',
                endpoint: 'http://127.0.0.1:8787/v1/chat/completions',
                apiKey: 'test-key',
                model: 'mock',
                thinkingLevel: 'off',
                targetLang: 'zh-CN',
                batchSize: 24,
                concurrency: 4,
                lazyTranslate: false
            }})""")
            http_post("/reset")
            page.reload(wait_until="networkidle")
            page.wait_for_selector("#mini-translate-ui .fab-main", timeout=5000)
            page.locator("#mini-translate-ui .fab-main").click()
            page.wait_for_function(
                "() => document.querySelectorAll('.mini-translate-block:not(.mini-translate-loading)').length > 10 && document.querySelectorAll('.mini-translate-loading').length === 0",
                timeout=30000,
            )
            page.wait_for_timeout(1500)
            st_full = http_get_json("/stats")
            print(f"INFO: non-lazy stats = {st_full}")
            assert st_full["items"] >= 300, f"expected >= 300 items in non-lazy mode, got {st_full}"
            print("PASS: non-lazy mode translated all paragraphs")

            # 6) 悬浮球显示/隐藏开关
            sw.evaluate("() => chrome.storage.sync.set({prefs: {showFab: false, fabCollapsed: false, fabTop: null}})")
            page.wait_for_function(
                "() => { const h = document.getElementById('mini-translate-ui'); return !h || !h.shadowRoot.querySelector('.fab'); }",
                timeout=5000,
            )
            print("PASS: showFab=false hides FAB")
            sw.evaluate("() => chrome.storage.sync.set({prefs: {showFab: true, fabCollapsed: false, fabTop: null}})")
            page.wait_for_function(
                "() => { const h = document.getElementById('mini-translate-ui'); return !!(h && h.shadowRoot.querySelector('.fab')); }",
                timeout=5000,
            )
            print("PASS: showFab=true restores FAB")

            # 7) 401 不应二分放大请求
            http_post("/reset")
            page.evaluate("""() => {
                const p = document.createElement('p');
                p.id = 'p-fail401';
                p.textContent = 'Trigger FAIL401 unauthorized test paragraph now.';
                document.body.prepend(p);
                for (let i = 0; i < 6; i++) {
                    const q = document.createElement('p');
                    q.textContent = 'Extra paragraph for 401 batch amplification check number ' + i + ' today.';
                    document.body.prepend(q);
                }
            }""")
            # 先还原，然后重新触发翻译（用非懒模式测试同批 401）
            page.locator("#mini-translate-ui .fab-main").click()
            page.wait_for_function("() => document.querySelectorAll('[data-mini-translate]').length === 0", timeout=5000)
            http_post("/reset")
            page.locator("#mini-translate-ui .fab-main").click()
            page.wait_for_timeout(2000)
            st_401 = http_get_json("/stats")
            print(f"INFO: 401 test stats = {st_401}")
            assert st_401["requests"] <= 16, f"expected no binary-split amplification on 401, got {st_401}"
            print("PASS: 401 error did not amplify requests via binary split")

            # 8) popup & options 页面无报错
            popup_page = ctx.new_page()
            popup_errs = []
            popup_page.on("pageerror", lambda e: popup_errs.append(str(e)))
            popup_page.goto(f"chrome-extension://{ext_id}/popup.html", wait_until="networkidle")
            assert popup_page.locator("#toggle").count() == 1
            popup_page.wait_for_function(
                "() => (document.getElementById('cfgSummary')?.textContent || '').includes('mock')",
                timeout=5000,
            )
            pop_summary = popup_page.locator("#cfgSummary").text_content() or ""
            assert "尚未配置" not in pop_summary, f"popup wrongly showed unconfigured: {pop_summary!r}"
            assert not popup_errs, f"popup errors: {popup_errs}"
            popup_page.close()
            print(f"PASS: popup.html rendered cleanly ({pop_summary})")

            opt_page = ctx.new_page()
            opt_errs = []
            opt_page.on("pageerror", lambda e: opt_errs.append(str(e)))
            opt_page.goto(f"chrome-extension://{ext_id}/options.html", wait_until="networkidle")
            ep_val = opt_page.locator("#endpoint").input_value()
            assert ep_val == "http://127.0.0.1:8787/v1/chat/completions", f"unexpected endpoint value: {ep_val!r}"
            key_val = opt_page.locator("#apiKey").input_value()
            assert key_val == "test-key", f"options page lost API key, got: {key_val!r}"
            assert not opt_errs, f"options errors: {opt_errs}"
            opt_page.close()
            print("PASS: options.html rendered cleanly and loaded config + API key")

            assert not errors, f"fixture page errors: {errors}"
            print("ALL E2E TESTS PASSED")
        finally:
            ctx.close()


if __name__ == "__main__":
    try:
        run_suite(headless=True)
    except Exception as exc:
        print(f"HEADLESS RUN FAILED: {exc}", flush=True)
        print("Retrying with headless=False...", flush=True)
        run_suite(headless=False)
