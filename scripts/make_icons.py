#!/usr/bin/env python3
"""使用 Playwright 将矢量 SVG 渲染为透明背景的 PNG 扩展图标（16/32/48/128）。"""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "icons"
ICONS.mkdir(exist_ok=True)


def make_svg(size: int) -> str:
    # Chrome Web Store 128 图标规范：96px 主体 + 16px 透明边距；小尺寸略微减小边距与加粗描边
    if size >= 128:
        pad = 16
        rx = 22
        stroke = 2.0
    elif size >= 48:
        pad = 4
        rx = 9
        stroke = 2.1
    elif size >= 32:
        pad = 2
        rx = 6.5
        stroke = 2.2
    else:
        pad = 1
        rx = 3.5
        stroke = 2.4
    rect_size = size - pad * 2
    glyph_size = rect_size * 0.64
    offset = pad + (rect_size - glyph_size) / 2
    return f"""<!doctype html>
<html>
<head><meta charset="utf-8"><style>
  html, body {{ margin: 0; padding: 0; background: transparent; width: {size}px; height: {size}px; overflow: hidden; }}
  svg {{ display: block; width: {size}px; height: {size}px; }}
</style></head>
<body>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#4aa3ff"/>
      <stop offset="100%" stop-color="#0a6cff"/>
    </linearGradient>
  </defs>
  <rect x="{pad}" y="{pad}" width="{rect_size}" height="{rect_size}" rx="{rx}" fill="url(#bg)"/>
  <g transform="translate({offset:.2f}, {offset:.2f}) scale({glyph_size / 24:.4f})">
    <path d="M4 5h7M7.5 5c0 3.5-1.5 6-4 8M5 9c1 2 2.5 3.5 4.5 4.5" fill="none" stroke="#ffffff" stroke-width="{stroke}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M12 19l4-9 4 9M13.5 16h5" fill="none" stroke="#ffffff" stroke-width="{stroke}" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>
</body>
</html>"""


def main() -> None:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for size in (16, 32, 48, 128):
            page = browser.new_page(viewport={"width": size, "height": size}, device_scale_factor=1)
            page.set_content(make_svg(size))
            out = ICONS / f"icon{size}.png"
            page.screenshot(path=str(out), omit_background=True)
            page.close()
            print(f"Generated {out} ({out.stat().st_size} bytes)")
        browser.close()


if __name__ == "__main__":
    main()
