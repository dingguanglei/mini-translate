const $ = (id) => document.getElementById(id);

const PRESETS = {
  openai: 'https://api.openai.com/v1/responses',
  anthropic: 'https://api.anthropic.com/v1/messages',
};

const I18N = {
  'zh-CN': {
    title: '极简双语翻译',
    sub: '自定义 LLM 端点 · 按需双语翻译',
    connTitle: '连接',
    provider: '接口协议',
    providerOpenai: 'OpenAI 兼容（Responses / Chat Completions）',
    providerAnthropic: 'Anthropic（/v1/messages）',
    endpoint: 'API 端点',
    endpointHint: '支持完整地址（/responses、/chat/completions）或基础地址（自动补全）。',
    apiKey: 'API Key',
    showKey: '显示',
    hideKey: '隐藏',
    model: '模型名称',
    fetchModels: '获取模型',
    modelHint: '可从端点拉取模型列表，或直接手动填写。',
    behaviorTitle: '翻译',
    targetLang: '目标语言',
    lazyLabel: '仅翻译可视区域附近（滚动时继续，节省 Token）',
    showFabLabel: '显示页面悬浮球',
    advancedTitle: '高级设置',
    thinkingLevel: 'Thinking 强度',
    thinkingOff: '关闭（不传 reasoning 参数）',
    thinkingLow: 'low（默认）',
    thinkingHint: '翻译任务用 low 或关闭即可。',
    batchSize: '每批文本数',
    concurrency: '并发请求数',
    concurrencyHint: '范围 1–16，过高可能触发接口限流。',
    systemPrompt: '系统提示词',
    systemPromptHint: '{{to}} 会替换为目标语言名，留空使用内置规则。',
    systemPromptPh: '留空使用内置提示词',
    fillDefault: '填入内置提示词',
    extraPrompt: '附加提示词',
    save: '保存设置',
    test: '测试连接',
    notExt: '请在 Chrome 扩展中打开此页面',
    needEndpoint: '请填写 API 端点',
    needModel: '请填写模型名称',
    saved: '已保存',
    saveFail: '保存失败：',
    testing: '正在测试…',
    testOk: '连接成功：Hello, world. → ',
    testFail: '连接失败：',
    needKey: '请先填写 API Key',
    fetching: '正在获取模型列表…',
    fetchFail: '获取失败：',
    fetchEmpty: '端点返回空列表，请手动填写模型名',
    fetchOk: (n, list) => `已获取 ${n} 个模型：${list}`,
    feedback: '反馈问题',
    support: '❤ 支持作者',
  },
  en: {
    title: 'Mini Translate',
    sub: 'Custom LLM endpoint · On-demand bilingual translation',
    connTitle: 'Connection',
    provider: 'Protocol',
    providerOpenai: 'OpenAI-compatible (Responses / Chat Completions)',
    providerAnthropic: 'Anthropic (/v1/messages)',
    endpoint: 'API Endpoint',
    endpointHint: 'Full URL (/responses, /chat/completions) or base URL (auto-completed).',
    apiKey: 'API Key',
    showKey: 'Show',
    hideKey: 'Hide',
    model: 'Model',
    fetchModels: 'Fetch',
    modelHint: 'Pull available models from the endpoint or type manually.',
    behaviorTitle: 'Translation',
    targetLang: 'Target language',
    lazyLabel: 'Translate near viewport only (saves tokens while scrolling)',
    showFabLabel: 'Show floating button',
    advancedTitle: 'Advanced',
    thinkingLevel: 'Thinking level',
    thinkingOff: 'Off (no reasoning param)',
    thinkingLow: 'low (default)',
    thinkingHint: 'low or Off is recommended for translation.',
    batchSize: 'Texts per batch',
    concurrency: 'Concurrency',
    concurrencyHint: 'Range 1–16; too high may hit rate limits.',
    systemPrompt: 'System prompt',
    systemPromptHint: '{{to}} is replaced with the target language; leave empty for default.',
    systemPromptPh: 'Leave empty to use built-in prompt',
    fillDefault: 'Load built-in',
    extraPrompt: 'Extra prompt',
    save: 'Save',
    test: 'Test connection',
    notExt: 'Open this page from the Chrome extension',
    needEndpoint: 'Please enter the API endpoint',
    needModel: 'Please enter the model name',
    saved: 'Saved',
    saveFail: 'Save failed: ',
    testing: 'Testing…',
    testOk: 'Connected: Hello, world. → ',
    testFail: 'Connection failed: ',
    needKey: 'Please enter the API Key first',
    fetching: 'Fetching models…',
    fetchFail: 'Fetch failed: ',
    fetchEmpty: 'Empty model list returned; enter manually',
    fetchOk: (n, list) => `Fetched ${n} models: ${list}`,
    feedback: 'Report issue',
    support: '❤ Support',
  },
  ja: {
    title: 'ミニバイリンガル翻訳',
    sub: 'カスタム LLM エンドポイント · オンデマンド翻訳',
    connTitle: '接続',
    provider: 'プロトコル',
    providerOpenai: 'OpenAI 互換（Responses / Chat Completions）',
    providerAnthropic: 'Anthropic（/v1/messages）',
    endpoint: 'API エンドポイント',
    endpointHint: '完全な URL（/responses、/chat/completions）またはベース URL（自動補完）。',
    apiKey: 'API Key',
    showKey: '表示',
    hideKey: '隠す',
    model: 'モデル名',
    fetchModels: '取得',
    modelHint: '一覧を取得するか、手動で入力できます。',
    behaviorTitle: '翻訳',
    targetLang: '対象言語',
    lazyLabel: '表示領域付近のみ翻訳（スクロール時に継続しトークン節約）',
    showFabLabel: 'フローティングボタンを表示',
    advancedTitle: '詳細設定',
    thinkingLevel: 'Thinking 強度',
    thinkingOff: 'オフ（reasoning なし）',
    thinkingLow: 'low（既定）',
    thinkingHint: '翻訳には low またはオフで十分です。',
    batchSize: 'バッチ件数',
    concurrency: '同時リクエスト数',
    concurrencyHint: '1–16。高すぎるとレート制限にかかる場合があります。',
    systemPrompt: 'システムプロンプト',
    systemPromptHint: '{{to}} は対象言語名に置換。空欄で既定を使用。',
    systemPromptPh: '空欄で既定プロンプトを使用',
    fillDefault: '既定を入力',
    extraPrompt: '追加プロンプト',
    save: '保存',
    test: '接続テスト',
    notExt: 'Chrome 拡張機能から開いてください',
    needEndpoint: 'API エンドポイントを入力してください',
    needModel: 'モデル名を入力してください',
    saved: '保存しました',
    saveFail: '保存に失敗：',
    testing: 'テスト中…',
    testOk: '接続成功：Hello, world. → ',
    testFail: '接続失敗：',
    needKey: '先に API Key を入力してください',
    fetching: '取得中…',
    fetchFail: '取得に失敗：',
    fetchEmpty: '空の一覧が返されました。手動で入力してください',
    fetchOk: (n, list) => `${n} 件取得：${list}`,
    feedback: '問題を報告',
    support: '❤ 作者を支援',
  },
};

let lang = 'zh-CN';
const t = (k) => (I18N[lang] && I18N[lang][k] !== undefined ? I18N[lang][k] : I18N['zh-CN'][k]);

function applyI18n() {
  document.documentElement.lang = lang;
  document.title = t('title');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const v = t(el.getAttribute('data-i18n'));
    if (typeof v === 'string') el.textContent = v;
  });
  $('modelHint').textContent = t('modelHint');
  $('systemPrompt').placeholder = t('systemPromptPh');
  $('toggleKey').textContent = $('apiKey').type === 'password' ? t('showKey') : t('hideKey');
}

function readForm() {
  return {
    provider: $('provider').value,
    endpoint: $('endpoint').value.trim(),
    apiKey: $('apiKey').value.trim(),
    model: $('model').value.trim(),
    thinkingLevel: $('thinkingLevel').value,
    targetLang: $('targetLang').value,
    lazyTranslate: $('lazyTranslate').checked,
    batchSize: Math.max(1, Math.min(40, Number($('batchSize').value) || 24)),
    concurrency: Math.max(1, Math.min(16, Number($('concurrency').value) || 8)),
    systemPrompt: $('systemPrompt').value.trim(),
    extraPrompt: $('extraPrompt').value.trim(),
  };
}

function fillForm(cfg) {
  $('provider').value = cfg.provider || 'openai';
  $('endpoint').value = cfg.endpoint || '';
  $('apiKey').value = cfg.apiKey || '';
  $('model').value = cfg.model || '';
  $('thinkingLevel').value = cfg.thinkingLevel || 'low';
  $('targetLang').value = cfg.targetLang || 'zh-CN';
  $('lazyTranslate').checked = cfg.lazyTranslate !== false;
  $('batchSize').value = cfg.batchSize || 24;
  $('concurrency').value = cfg.concurrency || 8;
  $('systemPrompt').value = cfg.systemPrompt || '';
  $('extraPrompt').value = cfg.extraPrompt || '';
}

function setStatus(text, cls) {
  const el = $('status');
  el.textContent = text;
  el.className = cls || '';
}

$('uiLang').addEventListener('change', () => {
  lang = $('uiLang').value;
  try { localStorage.setItem('__mt_ui_lang', lang); } catch {}
  applyI18n();
});

$('provider').addEventListener('change', () => {
  const cur = $('endpoint').value.trim();
  if (!cur || Object.values(PRESETS).includes(cur)) {
    $('endpoint').value = PRESETS[$('provider').value] || '';
  }
});

$('toggleKey').addEventListener('click', () => {
  const inp = $('apiKey');
  const next = inp.type === 'password' ? 'text' : 'password';
  inp.type = next;
  $('toggleKey').textContent = next === 'password' ? t('showKey') : t('hideKey');
});

$('fillDefaultPrompt').addEventListener('click', async () => {
  const resp = await chrome.runtime.sendMessage({ type: 'getDefaults' });
  if (resp && resp.ok && resp.systemPrompt) {
    $('systemPrompt').value = resp.systemPrompt;
  }
});

$('save').addEventListener('click', async () => {
  const cfg = readForm();
  if (!cfg.endpoint) return setStatus(t('needEndpoint'), 'err');
  if (!cfg.model) return setStatus(t('needModel'), 'err');
  const showFab = $('showFab').checked;
  const resp = await chrome.runtime.sendMessage({ type: 'setConfig', config: cfg });
  try {
    const { prefs } = await chrome.storage.sync.get('prefs');
    await chrome.storage.sync.set({ prefs: { ...(prefs || {}), showFab } });
  } catch {}
  if (resp && resp.ok) setStatus(t('saved'), 'ok');
  else setStatus(t('saveFail') + ((resp && resp.error) || '?'), 'err');
});

$('test').addEventListener('click', async () => {
  const cfg = readForm();
  $('test').disabled = true;
  setStatus(t('testing'), '');
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'testConfig', config: cfg });
    if (resp && resp.ok) setStatus(t('testOk') + resp.sample, 'ok');
    else setStatus(t('testFail') + ((resp && resp.error) || '?'), 'err');
  } catch (e) {
    setStatus(t('testFail') + e.message, 'err');
  } finally {
    $('test').disabled = false;
  }
});

$('fetchModels').addEventListener('click', async () => {
  const cfg = readForm();
  if (!cfg.endpoint) return setStatus(t('needEndpoint'), 'err');
  if (!cfg.apiKey) return setStatus(t('needKey'), 'err');
  const btn = $('fetchModels');
  btn.disabled = true;
  const hint = $('modelHint');
  hint.textContent = t('fetching');
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'fetchModels', config: cfg });
    if (resp && resp.ok) {
      const list = $('modelList');
      list.replaceChildren();
      for (const id of resp.models) {
        const opt = document.createElement('option');
        opt.value = id;
        list.appendChild(opt);
      }
      if (!resp.models.length) {
        hint.textContent = t('fetchEmpty');
      } else {
        const sep = lang === 'en' ? ', ' : '、';
        const preview = resp.models.slice(0, 8).join(sep) + (resp.models.length > 8 ? '…' : '');
        hint.textContent = t('fetchOk')(resp.models.length, preview);
        if (!cfg.model || !resp.models.includes(cfg.model)) {
          $('model').value = resp.models[0];
        }
      }
    } else {
      hint.textContent = t('fetchFail') + ((resp && resp.error) || '?');
    }
  } catch (e) {
    hint.textContent = t('fetchFail') + e.message;
  } finally {
    btn.disabled = false;
  }
});

(async () => {
  let saved = null;
  try { saved = localStorage.getItem('__mt_ui_lang'); } catch {}
  if (saved && I18N[saved]) {
    lang = saved;
  } else {
    const nl = (navigator.language || 'zh-CN').toLowerCase();
    lang = nl.startsWith('zh') ? 'zh-CN' : nl.startsWith('ja') ? 'ja' : 'en';
  }
  $('uiLang').value = lang;
  applyI18n();

  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
    setStatus(t('notExt'), 'err');
    return;
  }
  const [cfgResp, syncRes] = await Promise.all([
    chrome.runtime.sendMessage({ type: 'getConfig' }),
    chrome.storage.sync.get('prefs').catch(() => ({})),
  ]);
  if (cfgResp && cfgResp.ok) fillForm(cfgResp.config);
  const prefs = (syncRes && syncRes.prefs) || {};
  $('showFab').checked = prefs.showFab !== false;
})();
