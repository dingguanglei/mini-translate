# 极简双语翻译（Mini Translate）

轻量的 Chrome/Edge 网页双语对照与划词翻译扩展，使用你自己的 LLM 端点（兼容 OpenAI / Anthropic）。

[隐私政策](PRIVACY.md) · [MIT 许可证](LICENSE) · [支持作者](#support)

## 功能

- **整页双语对照**：译文紧跟原文下方展示，默认只翻译可视区域附近，滚动时继续，省 Token。
- **划词翻译**：选中文本后右键翻译，支持一键复制与 `Esc` 关闭。
- **自带端点**：支持 OpenAI Responses / Chat Completions、任意兼容服务与 Anthropic Messages API。
- **轻量低干扰**：常驻脚本约 24 KB，翻译引擎按需加载，Shadow DOM 隔离不影响原页面。
- **快捷操作**：`Alt+Shift+T` 一键翻译 / 还原当前页面。

## 界面预览

| 整页双语对照 | 划词翻译浮窗 |
| :---: | :---: |
| ![整页双语对照](store/assets/screenshot-1-bilingual.jpg) | ![划词翻译浮窗](store/assets/screenshot-2-selection.jpg) |
| **紧凑弹出面板** | **设置页** |
| ![紧凑弹出面板](store/assets/screenshot-3-popup.jpg) | ![设置页](store/assets/screenshot-4-options.jpg) |

## 安装

商店版即将上架，目前可通过开发者模式加载：

1. 打开 `chrome://extensions/`，开启右上角「开发者模式」。
2. 点击「加载已解压的扩展程序」，选择本项目目录。
3. 在扩展设置页填写 API Key → 点击「测试连接」→ 保存。

## 端点示例

| 服务 | 协议 | 端点 | 默认 / 示例模型 |
| --- | --- | --- | --- |
| OpenAI | `openai` | `https://api.openai.com/v1/responses`（默认） | `gpt-5.6-luna`（可在设置页修改） |
| DeepSeek | `openai` | `https://api.deepseek.com/v1` | `deepseek-chat` |
| Ollama（本地） | `openai` | `http://localhost:11434/v1` | `qwen2.5` |
| Anthropic | `anthropic` | `https://api.anthropic.com/v1/messages` | `claude-sonnet-4-5` |

## 省钱技巧：OpenAI 数据共享免费额度

OpenAI 会给开启「数据共享」的账号提供每日免费 token，日常网页翻译基本够用：

1. 在 [OpenAI Platform](https://platform.openai.com) 绑定支付方式并**先提前充值至少 5 美元**（免费额度仅对达到 Usage Tier 1 及以上且账户保持正余额的账号开放，不充值无法使用）。
2. 新建一个**专用 Project**（例如 `mini-translate`），在这个 Project 下创建 API Key，填进扩展设置。
3. 打开 **Settings → Organization → Data controls → Sharing**，开启「Share inputs and outputs with OpenAI」，范围**只选这个 Project**。
4. 页面显示 “You're enrolled for complimentary daily tokens” 就说明已生效，额度每天 00:00 UTC 重置。参考额度（以后台显示为准）：mini/nano 等小模型在 Tier 1–2 每天 250 万 token，大模型每天 25 万 token。
5. 在 Sharing 页面确认你用的模型在适用列表里。翻译推荐用 mini 系列小模型；如果默认的 `gpt-5.6-luna` 不在列表里，可以在设置页换成列表里的模型。超出额度会按正常价格计费，建议给这个 Project 设一个预算上限。

> ⚠️ 开启后，这个 Project 发出的网页文本会被 OpenAI 用于训练模型。请不要用这个 Key 翻译隐私、机密或公司内部内容。是否有资格由 OpenAI 决定，账户必须先充值 5 美元并保持正余额，政策也可能随时调整。

## 隐私

本扩展不收集任何用户数据，待译文本仅发往你自己在设置页配置的 LLM 端点。API Key 仅保存在本机 `chrome.storage.local`（仅扩展可信上下文可读），详见 [PRIVACY.md](PRIVACY.md)。

## 开发

```bash
python3 tests/mock_server.py   # 启动本地 Mock 服务
python3 tests/e2e_test.py      # 运行 Playwright 端到端测试
bash scripts/build.sh          # 校验并打包至 dist/mini-translate-<版本>.zip
```

## 反馈

翻译错误或功能问题请在 [Issues](https://github.com/dingguanglei/mini-translate/issues/new/choose) 选择模板提交（请勿附带 API Key）。

<a id="support"></a>
## 支持作者

扩展完全免费，捐赠不会解锁任何额外功能。如果对你有帮助，欢迎在 [爱发电](https://afdian.com/a/nalanlianyi) 一次性支持（不会自动续费）。

## 许可证

MIT © dingguanglei，见 [LICENSE](LICENSE)
