// 极简双语翻译 - background service worker
// 负责：配置读写、调用自定义 LLM 端点、长连接翻译通道、按需注入脚本、右键菜单、快捷键

try {
  if (typeof importScripts === 'function') importScripts('default-config.js');
} catch {
  // 默认配置缺失时回退到内置默认值
}

// 限制 chrome.storage.local 仅允许扩展可信上下文读取（content script 不再直接访问 API Key）
try {
  chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch?.(() => {});
} catch {}

const DEFAULT_SYSTEM_PROMPT =
  'You are a professional translation engine. You can only translate text and cannot interpret it. Do not explain anything.\n' +
  'The user sends a JSON array of strings. Translate every item into {{to}} and return the result as a JSON array of strings.\n' +
  'Rules:\n' +
  '1. Output ONLY the JSON array: same number of items, same order as the input, no markdown fences, no extra text.\n' +
  '2. Translate faithfully and naturally, preserving the original meaning, tone and style. Do not add, omit, summarize or explain.\n' +
  '3. Keep numbers, dates, units, code, URLs, email addresses, file paths, HTML/Markdown tags, placeholders (e.g. {0}, %s, {{var}}) and proper nouns / technical terms unchanged. Keep widely used abbreviations (API, HTTP, AI, etc.) as-is when natural.\n' +
  '4. If an item is already in the target language or is untranslatable (pure symbols, code, names), return it unchanged.\n' +
  '5. Preserve line breaks and whitespace structure inside each item.\n' +
  '6. Never merge or split items; output item i must correspond to input item i.\n' +
  '7. Chart / diagram labels often look like model codenames, axis ticks, dates or version numbers (e.g. "Claude Opus 4", "Claude Sonnet 4.5", "Model 2 early", "GPT-6.2 Astra", "2024", "2025", "330×", "2.7×", "Q3 2025", "v2.1", "Llama 3 70B", "π0.5"). If an item looks like a codename, product/model name, axis tick, date, version number or short label, return it UNCHANGED instead of translating it; when unsure, prefer returning it unchanged. Only translate items that are clearly natural-language prose or real UI text.';

const DEFAULT_CONFIG = {
  provider: 'openai', // 'openai' | 'anthropic'
  endpoint: 'https://api.openai.com/v1/responses', // 以 /responses 结尾走 OpenAI Responses API，以 /chat/completions 结尾走 Chat Completions
  apiKey: '',
  model: 'gpt-4o-mini',
  thinkingLevel: 'low', // 'off' | 'low' | 'medium' | 'high'
  targetLang: 'zh-CN',
  batchSize: 24,
  concurrency: 8,
  minCharsPerBatch: 600,
  maxCharsPerBatch: 9000,
  lazyTranslate: true,
  systemPrompt: '', // 留空表示使用内置 DEFAULT_SYSTEM_PROMPT
  extraPrompt: '',
  ...(globalThis.__MINI_TRANSLATE_DEFAULT_CONFIG__ || {}),
};

const LANG_NAMES = {
  'zh-CN': '简体中文 (Simplified Chinese)',
  'zh-TW': '繁體中文 (Traditional Chinese)',
  en: 'English',
  ja: '日本語 (Japanese)',
  ko: '한국어 (Korean)',
  fr: 'Français (French)',
  de: 'Deutsch (German)',
  es: 'Español (Spanish)',
  ru: 'Русский (Russian)',
  pt: 'Português (Portuguese)',
  it: 'Italiano (Italian)',
  ar: 'العربية (Arabic)',
};

const t = (k) => {
  try { return chrome.i18n.getMessage(k) || k; } catch { return k; }
};

let cfgCache = null;

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.config) cfgCache = null;
});

function normalizeLoadedConfig(raw) {
  const merged = { ...DEFAULT_CONFIG, ...(raw || {}) };
  // 迁移：若保存的 systemPrompt 与内置默认值完全一致，视为留空，以便后续内置提示词升级生效
  if (typeof merged.systemPrompt === 'string' && merged.systemPrompt.trim() === DEFAULT_SYSTEM_PROMPT.trim()) {
    merged.systemPrompt = '';
  }
  return merged;
}

async function getConfig() {
  if (cfgCache) return cfgCache;
  const { config } = await chrome.storage.local.get('config');
  cfgCache = normalizeLoadedConfig(config);
  return cfgCache;
}

async function setConfig(patch) {
  const cur = await getConfig();
  const next = normalizeLoadedConfig({ ...cur, ...patch });
  await chrome.storage.local.set({ config: next });
  cfgCache = next;
  return next;
}

function makeError(message, props) {
  const err = new Error(message);
  if (props) Object.assign(err, props);
  return err;
}

function normalizeEndpoint(cfg) {
  let url = (cfg.endpoint || '').trim().replace(/\/+$/, '');
  if (!url) throw makeError('未配置 API 端点', { kind: 'http', fatal: true });
  if (cfg.provider === 'anthropic') {
    if (!/\/messages$/.test(url)) {
      url += /\/v1$/.test(url) ? '/messages' : '/v1/messages';
    }
  } else {
    // 完整端点保持原样：/responses → OpenAI Responses API；/chat/completions → Chat Completions。
    // 只填基础地址时补全 /chat/completions（兼容性最广）。
    if (!/\/responses$/.test(url) && !/\/chat\/completions$/.test(url)) {
      url += /\/v\d+$/.test(url) ? '/chat/completions' : '/v1/chat/completions';
    }
  }
  return url;
}

function isResponsesUrl(url) {
  return /\/responses$/.test(String(url || '').split('?')[0]);
}

function normalizeModelsEndpoint(cfg) {
  let url = (cfg.endpoint || '').trim();
  if (!url) throw new Error('未配置 API 端点');
  url = url.replace(/\/+$/, '');
  url = url.replace(/\/(chat\/completions|messages|completions|responses)$/, '');
  if (/\/models$/.test(url)) return url;
  if (/\/v\d+$/.test(url)) return url + '/models';
  return url + '/v1/models';
}

async function fetchModels(cfg) {
  const url = normalizeModelsEndpoint(cfg);
  const headers = cfg.provider === 'anthropic'
    ? {
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      }
    : { authorization: `Bearer ${cfg.apiKey}` };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    const bodyText = await res.text();
    if (!res.ok) throw new Error(`获取模型列表失败 HTTP ${res.status}: ${bodyText.slice(0, 200)}`);
    let data;
    try {
      data = JSON.parse(bodyText);
    } catch {
      throw new Error('模型列表接口返回的不是合法 JSON');
    }
    const list = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : Array.isArray(data) ? data : [];
    const ids = list
      .map((m) => (typeof m === 'string' ? m : m && (m.id || m.name || m.model)))
      .filter((x) => typeof x === 'string' && x.trim());
    return [...new Set(ids)].sort();
  } finally {
    clearTimeout(timer);
  }
}

function buildMessages(texts, langName, extraPrompt, systemPrompt) {
  const base = (systemPrompt && systemPrompt.trim()) || DEFAULT_SYSTEM_PROMPT;
  const system =
    base.replace(/\{\{to\}\}/g, langName) +
    (extraPrompt ? `\nAdditional requirements: ${extraPrompt}` : '');
  return {
    system,
    user: JSON.stringify(texts),
  };
}

function extractJSONArray(raw) {
  let s = String(raw || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = s.indexOf('[');
  const end = s.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    throw makeError('模型返回内容不是 JSON 数组', { kind: 'parse' });
  }
  let arr;
  try {
    arr = JSON.parse(s.slice(start, end + 1));
  } catch {
    throw makeError('模型返回内容不是合法 JSON 数组', { kind: 'parse' });
  }
  if (!Array.isArray(arr)) throw makeError('模型返回内容不是数组', { kind: 'parse' });
  return arr.map((x) => (typeof x === 'string' ? x : String(x ?? '')));
}

function parseRetryAfter(headerValue) {
  if (!headerValue) return 0;
  const n = Number(String(headerValue).trim());
  if (Number.isFinite(n) && n > 0) return n;
  const dateMs = Date.parse(headerValue);
  if (Number.isFinite(dateMs)) {
    const diff = (dateMs - Date.now()) / 1000;
    return diff > 0 ? diff : 0;
  }
  return 0;
}

function sleepAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(makeError('已取消', { kind: 'abort' }));
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(makeError('已取消', { kind: 'abort' }));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

const modelCaps = new Map();

async function callLLM(cfg, texts, targetLang, externalSignal) {
  const lang = targetLang || cfg.targetLang || 'zh-CN';
  const langName = LANG_NAMES[lang] || lang;
  const url = normalizeEndpoint(cfg);
  const { system, user } = buildMessages(texts, langName, cfg.extraPrompt, cfg.systemPrompt);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 90000);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  try {
    const thinking = ['off', 'low', 'medium', 'high'].includes(cfg.thinkingLevel) ? cfg.thinkingLevel : 'low';
    const buildBody = (opts) => {
      const { includeTemperature, includeReasoning } = opts;
      const temperature = 0.2; // 固定 0.2，不提供配置项
      if (cfg.provider === 'anthropic') {
        const body = {
          model: cfg.model,
          max_tokens: 8192,
          system,
          messages: [{ role: 'user', content: user }],
        };
        if (includeTemperature) body.temperature = temperature;
        if (includeReasoning && thinking !== 'off') {
          body.thinking = { type: 'enabled', budget_tokens: thinking === 'low' ? 1024 : thinking === 'medium' ? 4096 : 8192 };
        }
        return body;
      }
      if (isResponsesUrl(url)) {
        // OpenAI Responses API（/v1/responses）：system → instructions，user → input，thinking → reasoning.effort
        const body = {
          model: cfg.model,
          instructions: system,
          input: user,
          max_output_tokens: 8192,
          store: false,
        };
        if (includeTemperature) body.temperature = temperature;
        if (includeReasoning && thinking !== 'off') body.reasoning = { effort: thinking };
        return body;
      }
      const body = {
        model: cfg.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      };
      if (includeTemperature) body.temperature = temperature;
      if (includeReasoning && thinking !== 'off') body.reasoning_effort = thinking;
      return body;
    };
    const headers = cfg.provider === 'anthropic'
      ? {
          'content-type': 'application/json',
          'x-api-key': cfg.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        }
      : {
          'content-type': 'application/json',
          authorization: `Bearer ${cfg.apiKey}`,
        };
    const doFetch = async (opts) => {
      try {
        return await fetch(url, {
          method: 'POST',
          signal: controller.signal,
          headers,
          body: JSON.stringify(buildBody(opts)),
        });
      } catch (e) {
        if (externalSignal && externalSignal.aborted) {
          throw makeError('已取消', { kind: 'abort' });
        }
        if (timedOut) {
          throw makeError('请求超时（90s）', { kind: 'timeout' });
        }
        if (e && e.name === 'TypeError') {
          throw makeError('网络请求失败：' + (e.message || '无法连接端点'), { kind: 'network' });
        }
        throw makeError(e && e.message ? e.message : String(e), { kind: 'network' });
      }
    };
    // 兼容性兜底：部分模型不接受 temperature（如 OpenAI 推理模型）或 reasoning 参数（如非推理模型），
    // 400 且报错点名字段时自动去掉该字段重试（最多两次）并缓存模型参数能力，避免后续请求重复吃 400
    const capKey = `${cfg.provider}|${url}|${cfg.model}`;
    const cachedCap = modelCaps.get(capKey);
    const opts = cachedCap ? { ...cachedCap } : { includeTemperature: true, includeReasoning: true };
    let res = await doFetch(opts);
    let bodyText = await res.text();
    for (let attempt = 0; attempt < 2 && !res.ok && res.status === 400; attempt++) {
      const lower = bodyText.toLowerCase();
      let changed = false;
      if (opts.includeTemperature && lower.includes('temperature')) {
        opts.includeTemperature = false;
        changed = true;
      }
      if (opts.includeReasoning && (lower.includes('reasoning') || lower.includes('thinking') || lower.includes('budget_tokens'))) {
        opts.includeReasoning = false;
        changed = true;
      }
      if (!changed) break;
      modelCaps.set(capKey, { ...opts });
      res = await doFetch(opts);
      bodyText = await res.text();
    }
    if (!res.ok) {
      const retryAfter = parseRetryAfter(res.headers.get('retry-after'));
      throw makeError(`请求失败 HTTP ${res.status}: ${bodyText.slice(0, 300)}`, {
        kind: 'http',
        status: res.status,
        retryAfter,
      });
    }
    let data;
    try {
      data = JSON.parse(bodyText);
    } catch {
      throw makeError('接口返回的不是合法 JSON', { kind: 'parse' });
    }
    let content = '';
    if (cfg.provider === 'anthropic') {
      if (data.stop_reason === 'max_tokens') {
        throw makeError('模型输出被截断', { kind: 'parse' });
      }
      const blocks = data.content || [];
      content = blocks.map((b) => b.text || '').join('');
    } else if (isResponsesUrl(url) || data.object === 'response') {
      if (data.status === 'incomplete') {
        throw makeError('模型输出被截断', { kind: 'parse' });
      }
      // Responses API：output 数组中取 message 的 output_text / text（忽略 reasoning 项）
      const output = Array.isArray(data.output) ? data.output : [];
      for (const item of output) {
        if (!item) continue;
        if (item.type === 'message' && Array.isArray(item.content)) {
          for (const part of item.content) {
            if (part && typeof part.text === 'string' && (part.type === 'output_text' || part.type === 'text' || !part.type)) {
              content += part.text;
            }
          }
        } else if (item.type === 'output_text' && typeof item.text === 'string') {
          content += item.text;
        }
      }
      if (!content && typeof data.output_text === 'string') content = data.output_text;
      if (!content && data.error) {
        throw makeError((data.error && data.error.message) || '模型返回错误', { kind: 'http' });
      }
    } else {
      const choice = data.choices && data.choices[0];
      if (choice && choice.finish_reason === 'length') {
        throw makeError('模型输出被截断', { kind: 'parse' });
      }
      const msg = choice && choice.message;
      content = msg ? msg.content : '';
      if (Array.isArray(content)) content = content.map((p) => p.text || '').join('');
      if (!content && data.output_text) content = data.output_text;
    }
    if (!content) throw makeError('模型返回为空', { kind: 'parse' });
    return extractJSONArray(content);
  } catch (e) {
    if (e && e.kind) throw e;
    if (externalSignal && externalSignal.aborted) throw makeError('已取消', { kind: 'abort' });
    if (timedOut) throw makeError('请求超时（90s）', { kind: 'timeout' });
    throw makeError(e && e.message ? e.message : String(e), { kind: 'network' });
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504, 529]);

async function requestWithRetry(cfg, batch, targetLang, externalSignal) {
  for (let attempt = 0; ; attempt++) {
    if (externalSignal && externalSignal.aborted) throw makeError('已取消', { kind: 'abort' });
    try {
      return await callLLM(cfg, batch, targetLang, externalSignal);
    } catch (e) {
      if (externalSignal && externalSignal.aborted) throw makeError('已取消', { kind: 'abort' });
      const retryable = e && (
        e.kind === 'network' ||
        e.kind === 'timeout' ||
        (e.kind === 'http' && RETRYABLE_STATUSES.has(e.status))
      );
      if (!retryable || attempt >= 2) throw e;
      const delay = e.retryAfter
        ? Math.min(e.retryAfter * 1000, 20000)
        : 1000 * Math.pow(2, attempt) + Math.floor(Math.random() * 300);
      await sleepAbortable(delay, externalSignal);
    }
  }
}

function isSplittableError(err) {
  if (!err) return false;
  if (err.kind === 'parse') return true;
  if (err.kind === 'http' && err.status === 400 && /context|too long|max_tokens|maximum/i.test(err.message || '')) {
    return true;
  }
  return false;
}

function isFatalError(err) {
  if (!err) return false;
  if (err.fatal) return true;
  if (err.kind === 'http' && (err.status === 401 || err.status === 403 || err.status === 404)) return true;
  if (err.kind === 'http' && err.status === 400 && !isSplittableError(err)) return true;
  return false;
}

async function translateBatch(cfg, batch, targetLang, externalSignal) {
  if (externalSignal && externalSignal.aborted) throw makeError('已取消', { kind: 'abort' });
  let shouldSplit = false;
  try {
    const arr = await requestWithRetry(cfg, batch, targetLang, externalSignal);
    if (arr.length === batch.length) return arr;
    shouldSplit = true; // 条数不一致
  } catch (e) {
    if (externalSignal && externalSignal.aborted) throw makeError('已取消', { kind: 'abort' });
    if (isSplittableError(e) && batch.length > 1) {
      shouldSplit = true;
    } else {
      if (isFatalError(e)) e.fatal = true;
      throw e;
    }
  }
  if (!shouldSplit || batch.length <= 1) {
    throw makeError('翻译结果条数不一致', { kind: 'parse' });
  }
  if (externalSignal && externalSignal.aborted) throw makeError('已取消', { kind: 'abort' });
  const mid = Math.ceil(batch.length / 2);
  const left = await translateBatch(cfg, batch.slice(0, mid), targetLang, externalSignal);
  const right = await translateBatch(cfg, batch.slice(mid), targetLang, externalSignal);
  return [...left, ...right];
}

async function translateTexts(texts, targetLang, externalSignal) {
  const cfg = await getConfig();
  if (!cfg.apiKey) throw makeError('尚未配置 API Key，请点击扩展图标 → 设置', { fatal: true });
  if (!cfg.endpoint) throw makeError('尚未配置 API 端点，请前往设置', { fatal: true });
  if (!cfg.model) throw makeError('尚未配置模型名称，请前往设置', { fatal: true });

  const out = new Array(texts.length).fill('');
  const batchSize = Math.max(1, Math.min(40, Number(cfg.batchSize) || 16));
  const batches = [];
  for (let i = 0; i < texts.length; i += batchSize) batches.push(texts.slice(i, i + batchSize));

  const CONCURRENCY = Math.max(1, Math.min(16, Number(cfg.concurrency) || 8));
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      if (externalSignal && externalSignal.aborted) throw makeError('已取消', { kind: 'abort' });
      const idx = next++;
      const batch = batches[idx];
      const res = await translateBatch(cfg, batch, targetLang, externalSignal);
      for (let j = 0; j < res.length; j++) out[idx * batchSize + j] = res[j];
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batches.length) }, () => worker()));
  return out;
}

// 长连接翻译通道：页面刷新 / 跳转 / 关闭或用户点击还原时 port 断开，自动中止在途请求
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'mt-translate') return;
  const controllers = new Set();
  const post = (m) => { try { port.postMessage(m); } catch {} };
  port.onDisconnect.addListener(() => {
    for (const c of controllers) {
      try { c.abort(); } catch {}
    }
    controllers.clear();
  });
  port.onMessage.addListener(async (msg) => {
    if (!msg || msg.type !== 'translate') return; // 'ping' 心跳仅用于保持 SW 活跃
    const controller = new AbortController();
    controllers.add(controller);
    try {
      const cfg = await getConfig();
      if (!cfg.apiKey || !cfg.endpoint || !cfg.model) {
        post({ id: msg.id, ok: false, fatal: true, error: '尚未配置 API Key / 端点 / 模型，请前往设置' });
        return;
      }
      const translations = await translateBatch(cfg, msg.texts || [], msg.targetLang, controller.signal);
      post({ id: msg.id, ok: true, translations });
    } catch (e) {
      if (controller.signal.aborted) return;
      post({ id: msg.id, ok: false, fatal: !!e.fatal, error: e && e.message ? e.message : String(e) });
    } finally {
      controllers.delete(controller);
    }
  });
});

async function sendToTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
  } catch {
    // 扩展安装/重载前已打开的页面没有 content script，仅补注入顶层轻量脚本后重试
    await chrome.scripting.executeScript({ target: { tabId, allFrames: false }, files: ['content.js'] });
    return await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
  }
}

function sanitizeConfigForContent(cfg) {
  const { apiKey, ...rest } = cfg;
  return { ...rest, hasKey: !!apiKey };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const isExtPage = !!(sender && typeof sender.url === 'string' && sender.url.startsWith(chrome.runtime.getURL('')));
  (async () => {
    try {
      if (msg.type === 'ensureEngine') {
        const tabId = sender && sender.tab ? sender.tab.id : null;
        if (tabId == null) throw new Error('找不到当前标签页');
        await chrome.scripting.executeScript({
          target: { tabId, frameIds: [sender.frameId ?? 0] },
          files: ['translator.js'],
        });
        sendResponse({ ok: true });
      } else if (msg.type === 'injectSubframes') {
        const tabId = sender && sender.tab ? sender.tab.id : null;
        if (tabId != null) {
          try {
            const results = await chrome.scripting.executeScript({
              target: { tabId, allFrames: true },
              func: () => {
                try {
                  const b = document.body;
                  if (!b || !/^https?:$/.test(location.protocol)) return false;
                  if (innerWidth < 200 || innerHeight < 100) return false;
                  return (b.innerText || '').trim().length >= 80;
                } catch {
                  return false;
                }
              },
            });
            const ids = (results || [])
              .filter((r) => r && r.frameId !== 0 && r.result === true)
              .map((r) => r.frameId);
            if (ids.length) {
              await chrome.scripting.executeScript({
                target: { tabId, frameIds: ids },
                files: ['translator.js'],
              });
              for (const id of ids) {
                chrome.tabs.sendMessage(tabId, { type: 'subframeAction', action: 'translate' }, { frameId: id }).catch(() => {});
              }
            }
          } catch {
            // 部分页面/受限 iframe 不允许注入，忽略
          }
        }
        sendResponse({ ok: true });
      } else if (msg.type === 'toggleOnTab') {
        const tabId = msg.tabId != null ? msg.tabId : (sender && sender.tab ? sender.tab.id : null);
        if (tabId == null) throw new Error('找不到当前标签页');
        const res = await sendToTab(tabId, { type: 'toggleTranslation' });
        sendResponse({ ok: true, state: res });
      } else if (msg.type === 'broadcastSubframes') {
        // 顶层页面把翻译/还原指令转发给所有已注入的子框架
        if (sender && sender.tab && sender.tab.id != null) {
          chrome.tabs.sendMessage(sender.tab.id, { type: 'subframeAction', action: msg.action || 'translate' }).catch(() => {});
        }
        sendResponse({ ok: true });
      } else if (msg.type === 'frameProgress') {
        // 子框架翻译进度 → 转发给顶层页面的悬浮球
        if (sender && sender.tab && sender.tab.id != null && sender.frameId !== 0) {
          chrome.tabs.sendMessage(sender.tab.id, {
            type: 'frameProgress',
            frameId: sender.frameId,
            translating: !!msg.translating,
            done: Number(msg.done) || 0,
            total: Number(msg.total) || 0,
          }, { frameId: 0 }).catch(() => {});
        }
        sendResponse({ ok: true });
      } else if (msg.type === 'openOptions') {
        chrome.runtime.openOptionsPage();
        sendResponse({ ok: true });
      } else if (msg.type === 'getConfig') {
        const cfg = await getConfig();
        // 仅扩展自身页面（含 open_in_tab 的设置页与弹窗）可读取 apiKey，网页脚本只拿 hasKey
        sendResponse({ ok: true, config: isExtPage ? cfg : sanitizeConfigForContent(cfg) });
      } else if (msg.type === 'getDefaults') {
        sendResponse({ ok: true, systemPrompt: DEFAULT_SYSTEM_PROMPT });
      } else if (msg.type === 'setConfig') {
        if (!isExtPage) throw new Error('forbidden');
        sendResponse({ ok: true, config: await setConfig(msg.config || {}) });
      } else if (msg.type === 'testConfig') {
        if (!isExtPage) throw new Error('forbidden');
        const cfg = { ...(await getConfig()), ...(msg.config || {}) };
        if (!cfg.apiKey) throw new Error('请先填写 API Key');
        const arr = await callLLM(cfg, ['Hello, world.'], cfg.targetLang || 'zh-CN');
        sendResponse({ ok: true, sample: arr[0] });
      } else if (msg.type === 'fetchModels') {
        if (!isExtPage) throw new Error('forbidden');
        const cfg = { ...(await getConfig()), ...(msg.config || {}) };
        if (!cfg.apiKey) throw new Error('请先填写 API Key');
        const models = await fetchModels(cfg);
        sendResponse({ ok: true, models });
      } else {
        sendResponse({ ok: false, error: '未知消息类型' });
      }
    } catch (e) {
      sendResponse({ ok: false, error: e && e.message ? e.message : String(e) });
    }
  })();
  return true;
});

chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'mini-translate-selection',
      title: t('menuTranslateSelection'),
      contexts: ['selection'],
    }, () => { void chrome.runtime.lastError; });
  });
  // 首次安装且尚未配置 API Key：自动打开设置页引导用户填写
  if (details && details.reason === 'install') {
    getConfig().then((cfg) => {
      if (!cfg.apiKey) chrome.runtime.openOptionsPage();
    }).catch(() => {});
  }
  // 扩展安装/重载后，仅为已打开的 http(s) 顶层页面补注入轻量 content.js
  chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })
    .then((tabs) => {
      for (const tab of tabs) {
        if (tab.id == null) continue;
        chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: false }, files: ['content.js'] }).catch(() => {});
      }
    })
    .catch(() => {});
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'mini-translate-selection' || !tab || tab.id == null) return;
  const text = (info.selectionText || '').trim();
  if (!text) return;
  // 先弹出 loading 浮窗，立即反馈
  sendToTab(tab.id, { type: 'showSelectionTranslation', original: text, loading: true }).catch(() => {});
  try {
    const cfg = await getConfig();
    const [translation] = await translateTexts([text], cfg.targetLang);
    await sendToTab(tab.id, { type: 'showSelectionTranslation', original: text, translation });
  } catch (e) {
    await sendToTab(tab.id, {
      type: 'showSelectionTranslation',
      original: text,
      error: e && e.message ? e.message : String(e),
    }).catch(() => {});
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-translate') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.id != null) {
    sendToTab(tab.id, { type: 'toggleTranslation' }).catch(() => {});
  }
});
