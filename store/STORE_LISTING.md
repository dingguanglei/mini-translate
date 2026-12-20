# 商店上架材料草稿（Chrome Web Store / Edge Add-ons）

> 适用版本：`1.1.1` | 打包文件：`dist/mini-translate-1.1.1.zip`

## 基本信息

- **推荐分类**：生产力工具（Productivity）
- **默认语言**：`en`（已内置 `_locales/en`、`_locales/zh_CN`、`_locales/ja`）
- **支持平台**：Chrome / Edge 桌面版（`minimum_chrome_version: 116`）

## 商店文案（中文）

- **名称**：极简双语翻译
- **简短描述**（≤132 字符，实际 54 字符）：
  网页双语对照翻译与划词翻译，使用你自己的 LLM 端点（兼容 OpenAI / Anthropic），轻量、按需加载。
- **详细描述**：

> 极简双语翻译是一款专注于核心阅读体验的轻量级浏览器扩展：只保留「网页双语对照翻译」与「划词翻译」，翻译引擎完全使用你自己配置的 LLM 端点。
>
> **核心特点**
> - **低开销、按需加载**：平时每个网页仅驻留约 24 KB 的轻量悬浮球入口（Shadow DOM 隔离，不污染页面样式）；翻译引擎和 iframe 仅在你点击翻译时按需注入。
> - **视口懒加载省 Token**：默认仅翻译可视区域附近的段落，滚动时继续翻译，减少无意义的 API 消耗（也可在设置中切换为整页翻译）。
> - **双语对照与智能过滤**：译文紧随原文下方展示，自动跳过代码块、小字号刻度、日期/版本号、URL、邮箱、数学公式和代码标识。
> - **划词翻译**：选中文本后右键即可翻译，立即显示加载状态，支持一键复制与 Esc 关闭。
> - **自带端点与隐私可控**：支持 OpenAI Responses / Chat Completions 协议及任意兼容服务（DeepSeek、OpenRouter、Ollama、vLLM、one-api 等）和 Anthropic Messages API。API Key 仅保存在本机扩展可信存储中，无开发者服务器、无统计、无广告。
> - **简洁交互**：30px 扁平悬浮球（可拖拽、贴边收起、可隐藏）、紧凑弹窗、快捷键 `Alt+Shift+T` 一键翻译/还原。
>
> **使用前准备**
> 本扩展不内置 API Key。安装后请在设置页填写你自己的 LLM 端点与 API Key（支持一键测试连接与拉取模型列表）。

## Store Listing (English)

- **Name**: Mini Translate
- **Short description** (≤132 chars, actual 119 chars):
  Lightweight bilingual webpage & selection translator powered by your own LLM endpoint (OpenAI / Anthropic compatible).
- **Detailed description**:

> Mini Translate keeps web translation fast, clean, and private. It focuses strictly on bilingual side-by-side page translation and selection translation, powered by your own LLM API endpoint.
>
> **Highlights**
> - **Lightweight & on-demand**: Only a ~24 KB Shadow DOM loader runs on top-level pages. The translation engine and content-rich iframes are injected only when you click Translate.
> - **Viewport lazy translation**: Translates content near the viewport first and continues as you scroll, saving tokens and avoiding unnecessary requests.
> - **Smart filtering**: Inserts translations directly below source paragraphs while skipping code blocks, tiny labels, dates, version numbers, URLs, emails, formulas, and code identifiers.
> - **Selection translation**: Right-click selected text to open a compact floating panel with instant loading feedback, one-click copy, and Esc to close.
> - **Bring your own LLM**: Compatible with OpenAI Responses / Chat Completions (and DeepSeek, OpenRouter, Ollama, vLLM, etc.) as well as Anthropic Messages API. No developer backend, no analytics, no ads.
> - **Minimal UI**: 30px flat floating button (draggable, collapsible, hideable), compact popup, and `Alt+Shift+T` shortcut.
>
> **Note**: No API key is bundled. Enter your own endpoint and API key in Settings after installation.

## 单一用途说明（Single Purpose）

> 中文：为 HTTP/HTTPS 网页提供双语对照翻译和划词翻译，将用户主动触发的待译文本发送至用户自行配置的 LLM 端点并展示译文。
>
> English: Provides bilingual side-by-side webpage translation and selection translation on HTTP/HTTPS pages by sending user-initiated text to the user's own configured LLM endpoint.

## 权限使用理由（Permission Justifications）

| 权限 | 审核填写理由（English） |
| --- | --- |
| `storage` | Stores user configuration (LLM endpoint, API key, model, target language, prompt settings) in `chrome.storage.local` (restricted to `TRUSTED_CONTEXTS`) and lightweight floating-button preferences in `chrome.storage.sync`. |
| `contextMenus` | Adds a "Translate selection" item to the browser context menu so users can translate highlighted text on demand. |
| `scripting` | Injects the translation engine (`translator.js`) on demand when the user clicks Translate, probes and injects content-rich iframes only after user action, and re-injects the lightweight top-frame loader into already-open tabs after install/update. |
| `host_permissions` (`http://*/*`, `https://*/*`) | Required to render the optional floating toggle button and insert bilingual translations on user-visited HTTP/HTTPS webpages, and to send translation requests from the background service worker to the user-configured LLM endpoint. |

## 数据使用披露（Data Usage Disclosures）

- **Website content（网站内容）**：会读取并传输——仅在用户点击翻译、按下快捷键或使用右键选区翻译时，发送到**用户自己配置的第三方 LLM 端点**。
- **Authentication information（API Key）**：仅保存在用户本机 `chrome.storage.local`（`TRUSTED_CONTEXTS`），仅在调用用户自配端点时携带在请求头中。
- **认证声明（Certifications）**：
  - 不出售用户数据给第三方；
  - 不将用户数据用于与扩展核心翻译功能无关的用途；
  - 不用于信用评分或借贷目的；
  - **不包含远程执行代码**（所有脚本均打包在扩展包内）；
  - 设置页底部包含一个可选的捐赠链接，指向 GitHub 仓库 README（`#support`）；扩展内不包含任何付费或内购功能。

## 上架前需准备的素材清单

- [x] **隐私政策公开 URL**：`https://github.com/dingguanglei/mini-translate/blob/main/PRIVACY.md`
- [x] **主页 / 源码仓库 URL**：`https://github.com/dingguanglei/mini-translate`
- [x] **支持网址 / Support URL**：`https://github.com/dingguanglei/mini-translate/issues`
- [x] **默认模型确认**：已确认保留 `gpt-5.6-luna`（`default-config.js` 中 `apiKey` 为空，`scripts/build.sh` 已内置泄露扫描）。
- [x] **商店截图**（1280×800 或 640×400，已生成 4 张至 `store/assets/`）：
  1. 网页双语对照翻译效果（含悬浮球）；
  2. 划词翻译浮窗（带复制按钮）；
  3. 紧凑弹出面板；
  4. 设置页（连接 + 翻译 + 折叠的高级设置）。
- [x] **小型宣传图**（440×280 JPG，已生成至 `store/assets/`）。
- [x] **开发者支持邮箱**：`support@aibrew.me`（已在 Chrome Web Store 后台验证）。
