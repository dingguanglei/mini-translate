const $ = (id) => document.getElementById(id);

const POPUP_I18N = {
  'zh-CN': {
    title: '极简双语翻译',
    toggle: '翻译当前页面',
    restore: '还原当前页面',
    options: '打开设置',
    targetLang: '目标语言',
    showFab: '显示悬浮球',
    loading: '加载配置中…',
    unconfigured: '尚未配置，请点击右上角齿轮',
    notExt: '请在 Chrome 扩展中打开此页面',
    unsupported: '当前页面不支持翻译（如 chrome://）',
    openaiCompat: 'OpenAI 兼容',
    tip: 'Alt+Shift+T 切换 · 右键翻译选中文字',
  },
  en: {
    title: 'Mini Translate',
    toggle: 'Translate page',
    restore: 'Restore original',
    options: 'Open settings',
    targetLang: 'Target language',
    showFab: 'Show floating button',
    loading: 'Loading…',
    unconfigured: 'Not configured — open settings',
    notExt: 'Open from the Chrome extension',
    unsupported: 'This page cannot be translated',
    openaiCompat: 'OpenAI-compat',
    tip: 'Alt+Shift+T to toggle · Right-click selection',
  },
  ja: {
    title: 'ミニバイリンガル翻訳',
    toggle: 'このページを翻訳',
    restore: '原文に戻す',
    options: '設定を開く',
    targetLang: '対象言語',
    showFab: 'フローティングボタン',
    loading: '読み込み中…',
    unconfigured: '未設定です。歯車から設定してください',
    notExt: 'Chrome 拡張機能から開いてください',
    unsupported: 'このページは翻訳できません',
    openaiCompat: 'OpenAI 互換',
    tip: 'Alt+Shift+T で切替 · 選択して右クリック',
  },
};

function uiLang() {
  try {
    const saved = localStorage.getItem('__mt_ui_lang');
    if (saved && POPUP_I18N[saved]) return saved;
  } catch {}
  const l = (navigator.language || 'zh-CN').toLowerCase();
  if (l.startsWith('zh')) return 'zh-CN';
  if (l.startsWith('ja')) return 'ja';
  return 'en';
}

function applyI18n() {
  const t = POPUP_I18N[uiLang()] || POPUP_I18N['zh-CN'];
  document.title = t.title;
  $('title').textContent = t.title;
  $('toggle').textContent = t.toggle;
  $('options').title = t.options;
  $('options').setAttribute('aria-label', t.options);
  $('lblTargetLang').textContent = t.targetLang;
  $('lblShowFab').textContent = t.showFab;
  $('tip').textContent = t.tip;
  $('toggle').dataset.labelToggle = t.toggle;
  $('toggle').dataset.labelRestore = t.restore;
  return t;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function setStatus(text, cls) {
  const el = $('status');
  el.textContent = text;
  el.className = 'status ' + (cls || '');
}

const T = applyI18n();
let curConfig = null;

function renderSummary(c) {
  const configured = c && c.apiKey && c.endpoint && c.model;
  if (!configured) {
    $('cfgSummary').textContent = T.unconfigured;
    return;
  }
  const proto = c.provider === 'anthropic' ? 'Anthropic' : /\/responses(\?|$)/.test(c.endpoint || '') ? 'Responses' : T.openaiCompat;
  $('cfgSummary').textContent = `${proto} · ${c.model} → ${c.targetLang}`;
}

(async () => {
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
    $('cfgSummary').textContent = T.notExt;
    return;
  }
  $('cfgSummary').textContent = T.loading;
  const [cfgResp, syncRes] = await Promise.all([
    chrome.runtime.sendMessage({ type: 'getConfig' }),
    chrome.storage.sync.get('prefs').catch(() => ({})),
  ]);
  if (cfgResp && cfgResp.ok) {
    curConfig = cfgResp.config;
    $('targetLang').value = curConfig.targetLang || 'zh-CN';
    renderSummary(curConfig);
  }
  const prefs = (syncRes && syncRes.prefs) || {};
  $('showFab').checked = prefs.showFab !== false;

  const tab = await getActiveTab();
  if (tab && tab.id != null) {
    try {
      const st = await chrome.tabs.sendMessage(tab.id, { type: 'getState' }, { frameId: 0 });
      if (st && st.ok && (st.translated || st.translating)) {
        $('toggle').textContent = $('toggle').dataset.labelRestore || T.restore;
      }
    } catch {
      // 受限页面（chrome:// 等）
    }
  }
})();

$('toggle').addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab || tab.id == null) return;
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'toggleOnTab', tabId: tab.id });
    if (!resp || !resp.ok) throw new Error((resp && resp.error) || 'failed');
    window.close();
  } catch {
    setStatus(T.unsupported, 'err');
  }
});

$('targetLang').addEventListener('change', async () => {
  const targetLang = $('targetLang').value;
  const resp = await chrome.runtime.sendMessage({ type: 'setConfig', config: { targetLang } });
  if (resp && resp.ok) {
    curConfig = resp.config;
    renderSummary(curConfig);
  }
});

$('showFab').addEventListener('change', async () => {
  const showFab = $('showFab').checked;
  try {
    const { prefs } = await chrome.storage.sync.get('prefs');
    await chrome.storage.sync.set({ prefs: { ...(prefs || {}), showFab } });
  } catch {}
});

$('options').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
  window.close();
});
