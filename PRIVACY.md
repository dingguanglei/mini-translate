# 隐私政策（Privacy Policy）

极简双语翻译（Mini Translate）扩展的隐私政策。

> 最后更新：2026-12-20

## 我们收集什么数据

本扩展**不收集、不存储、不上传任何用户个人信息或浏览数据**。扩展没有自己的服务器，也不包含任何统计、埋点或广告代码。

## 扩展会发送什么数据

- 当你点击翻译、使用快捷键或右键「翻译所选文本」时，扩展会读取当前页面中需要翻译的文本（在默认懒加载模式下仅读取可视区域附近的内容），并将其发送到**你自己在扩展设置页中配置的 LLM 端点**（例如 OpenAI 官方 API 或你填写的其他兼容端点）。
- 文本的发送目标完全由你的配置决定；扩展本身不会把文本发送到其他任何地址。

## 本地存储

- **`chrome.storage.local`**：保存你在设置页填写的端点地址、API Key、模型名称、目标语言、批大小、并发数与提示词等配置。仅保存在本机，且扩展通过 `setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })` 限制仅允许扩展可信上下文（后台 Service Worker、弹窗、设置页）读取，网页侧内容脚本无法访问 API Key。
- **`chrome.storage.sync`**：仅保存悬浮球的显示开关、折叠状态与垂直位置偏好（不包含 API Key 或任何网页内容），以便在你的浏览器账号下同步界面偏好。
- 这些数据不会被发送到开发者或任何第三方服务器（API Key 仅在你发起翻译请求时发送给你自己配置的 LLM 端点）。

## 权限用途

- `storage`：保存上述本地配置（`storage.local`）与悬浮球界面偏好（`storage.sync`）。
- `contextMenus`：提供右键「翻译所选文本」菜单。
- `scripting`：在用户触发翻译时按需注入翻译引擎 `translator.js` 与有实际内容的 iframe；并在扩展安装或重载后，为已打开的顶层 HTTP/HTTPS 页面补注入轻量入口脚本 `content.js`。
- `host_permissions`（`http://*/*`、`https://*/*`）：仅在 HTTP/HTTPS 网页中挂载轻量 UI 与按需执行双语对照翻译，并由后台 Service Worker 请求用户配置的 LLM 端点。
- `commands`：注册快捷键 `Alt+Shift+T` 切换翻译 / 还原。

## 第三方

- 你配置的 LLM 端点（例如 OpenAI、Anthropic 或其他兼容服务）对你发送的文本的处理，适用该服务自己的隐私政策。
- 本扩展不与其他任何第三方共享数据。

## 联系方式

如有疑问或建议，请通过邮箱 `support@aibrew.me` 或 GitHub Issues 反馈：https://github.com/dingguanglei/mini-translate/issues

---

# Privacy Policy (English)

Privacy Policy for the **Mini Translate** browser extension.

> Last updated: 2026-12-20

## What We Collect

This extension **does not collect, store, or upload any personal information or browsing history**. There is no developer-operated server, and the extension contains no analytics, tracking, or advertising code.

## What Data the Extension Sends

- When you click Translate, press the shortcut, or select "Translate selection" from the context menu, the extension reads the text to be translated on the current page (by default in lazy mode, only content near the viewport) and sends it directly to the **LLM endpoint you configured in the extension settings** (such as the official OpenAI API or any compatible endpoint you specify).
- Where the text is sent is determined solely by your configuration; the extension never sends page text to any other destination.

## Local Storage

- **`chrome.storage.local`**: Stores your endpoint URL, API key, model name, target language, batch size, concurrency, and prompt settings locally on your device. Access is restricted with `setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })` so only trusted extension contexts (background service worker, popup, and options page) can read it; webpage content scripts cannot access your API key.
- **`chrome.storage.sync`**: Stores only lightweight floating-button UI preferences (visibility toggle, collapsed state, and vertical position). It does not store your API key or any webpage content.
- None of this data is sent to the developer or any third-party server (your API key is sent only to your own configured LLM endpoint when you initiate a translation request).

## Permissions Usage

- `storage`: Saves the local configuration (`storage.local`) and floating-button UI preferences (`storage.sync`) described above.
- `contextMenus`: Adds the "Translate selection" item to the browser context menu.
- `scripting`: Injects the translation engine (`translator.js`) and content-rich iframes on demand when you trigger translation, and re-injects the lightweight top-frame loader (`content.js`) into already-open HTTP/HTTPS tabs after install or reload.
- `host_permissions` (`http://*/*`, `https://*/*`): Needed only to mount the lightweight UI and perform on-demand bilingual translation on HTTP/HTTPS webpages, and to send requests from the background service worker to your configured LLM endpoint.
- `commands`: Registers the `Alt+Shift+T` keyboard shortcut to toggle translation / restore.

## Third Parties

- Text sent to the LLM endpoint you configure (e.g., OpenAI, Anthropic, or another compatible service) is governed by that provider's own privacy policy.
- This extension does not share data with any other third party.

## Contact

For questions or feedback, please contact `support@aibrew.me` or open an issue on GitHub: https://github.com/dingguanglei/mini-translate/issues
