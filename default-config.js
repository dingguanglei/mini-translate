// 默认 LLM 配置（可编辑）
// 修改后重新加载扩展生效；设置页保存的配置会覆盖此处。
// 默认端点：OpenAI 官方 Responses API（https://api.openai.com/v1/responses），模型 gpt-5.6-luna。
// 发布版本不内置 API Key：安装后请在设置页填写自己的 API Key（或在此填入自己的 Key 后重新加载扩展）。
globalThis.__MINI_TRANSLATE_DEFAULT_CONFIG__ = {
  "provider": "openai",
  "endpoint": "https://api.openai.com/v1/responses",
  // 发布前必须保持为空字符串，build.sh 会做泄露检查
  "apiKey": "",
  "model": "gpt-5.6-luna",
  "thinkingLevel": "low",
  "targetLang": "zh-CN",
  "batchSize": 24,
  "concurrency": 8,
  "lazyTranslate": true,
  "extraPrompt": ""
};
