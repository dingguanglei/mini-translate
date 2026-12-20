// 极简双语翻译 - 轻量常驻入口（content.js）
// 仅在顶层页面运行；使用 Shadow DOM 隔离悬浮球、toast 与选区浮窗样式，不污染宿主页面。
// 翻译引擎 translator.js 在用户首次点击翻译 / 触发快捷键时按需注入。

(() => {
  const contextAlive = (() => {
    try { return !!(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id); } catch { return false; }
  })();
  if (window.__mtLoader && contextAlive) return;
  window.__mtLoader = true;

  let IS_TOP = true;
  try { IS_TOP = window.top === window; } catch {}
  if (!IS_TOP) return;

  const UI_ID = 'mini-translate-ui';
  const OLD_FAB_ID = 'mini-translate-fab';

  const t = (k) => {
    try { return chrome.i18n.getMessage(k) || k; } catch { return k; }
  };

  async function sendMessageSafe(msg) {
    try {
      if (!chrome.runtime || !chrome.runtime.id) {
        return { ok: false, invalidated: true, error: t('toastReloaded') };
      }
      const resp = await chrome.runtime.sendMessage(msg);
      return resp || { ok: false, error: '扩展无响应' };
    } catch (e) {
      const m = e && e.message ? e.message : String(e);
      if (/context invalidated/i.test(m)) {
        return { ok: false, invalidated: true, error: t('toastReloaded') };
      }
      return { ok: false, error: m };
    }
  }

  // 扩展重载/升级后清理旧版本残留节点
  function cleanupStale() {
    for (const id of [OLD_FAB_ID, UI_ID, 'mini-translate-toast', 'mini-translate-bubble', 'mini-translate-style']) {
      const el = document.getElementById(id);
      if (el) el.remove();
    }
    document.querySelectorAll('[data-mini-translate]').forEach((n) => n.remove());
  }
  cleanupStale();

  // 偏好设置（chrome.storage.sync 跨设备同步，键 'prefs'）
  const DEFAULT_PREFS = { showFab: true, fabCollapsed: false, fabTop: null };
  let prefs = { ...DEFAULT_PREFS };

  function savePrefs(patch) {
    prefs = { ...prefs, ...patch };
    try { chrome.storage.sync.set({ prefs }); } catch {}
  }

  // 子框架翻译状态聚合
  const subFrames = new Map();
  function subFrameAgg() {
    let translating = false;
    let done = 0;
    let total = 0;
    for (const f of subFrames.values()) {
      if (f.translating) translating = true;
      done += f.done || 0;
      total += f.total || 0;
    }
    return { translating, done, total };
  }

  // Shadow DOM 宿主（懒创建，保证不污染宿主页面）
  let host = null;
  let root = null;
  let fabEl = null;
  let toastEl = null;
  let toastTimer = 0;
  let bubbleEl = null;
  let bubbleOutsideDown = null;
  let bubbleKeyDown = null;

  const SHADOW_CSS = `
:host{all:initial;font-family:-apple-system,"SF Pro Text","PingFang SC","Microsoft YaHei",sans-serif}
*{box-sizing:border-box}
.fab{position:fixed;right:14px;top:50%;transform:translateY(-50%);z-index:2147483645;display:flex;flex-direction:column;align-items:center;gap:4px;opacity:.55;transition:opacity .15s ease,transform .22s cubic-bezier(.32,.72,0,1),right .22s cubic-bezier(.32,.72,0,1)}
.fab.dragging{transition:none!important}
.fab:hover,.fab.active,.fab.loading{opacity:1}
.fab.collapsed{cursor:pointer;opacity:.72}
.fab.collapsed:hover{opacity:1}
.fab.collapsed .fab-main{pointer-events:none}
.fab.collapsed .fab-gear,.fab.collapsed .fab-collapse,.fab.collapsed .fab-badge{opacity:0!important;pointer-events:none!important}
.fab.collapsed .fab-icon{opacity:0}
.fab.collapsed .fab-main::before{content:"‹";position:absolute;left:3px;top:50%;transform:translateY(-50%);font-size:13px;font-weight:700;color:#fff;line-height:1}
.fab button{margin:0;padding:0;border:none;font:inherit;line-height:1;appearance:none;cursor:pointer}
.fab-main{width:30px;height:30px;border-radius:50%;background:#0a84ff;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.18);display:flex;align-items:center;justify-content:center;position:relative;touch-action:none;user-select:none}
.fab-main:hover{filter:brightness(1.06)}
.fab-main.active{background:#30b35a}
.fab-main.loading{cursor:progress}
.fab-icon{width:16px;height:16px;pointer-events:none}
.fab-ring{position:absolute;inset:-3px;width:calc(100% + 6px);height:calc(100% + 6px);pointer-events:none;display:none;transform-origin:50% 50%}
.fab-main.loading .fab-ring{display:block;animation:mt-ring-spin 1.1s linear infinite}
.fab-ring circle{fill:none;stroke-width:2.2}
.fab-ring-track{stroke:rgba(10,132,255,.18)}
.fab-ring-bar{stroke:#0a84ff;stroke-linecap:round;stroke-dasharray:24 62}
@keyframes mt-ring-spin{to{transform:rotate(360deg)}}
.fab-badge{position:absolute;top:-5px;right:-6px;min-width:13px;height:13px;border-radius:999px;background:#1d1d1f;color:#fff;font-size:8px;font-weight:600;line-height:13px;padding:0 3px;text-align:center;display:none;pointer-events:none;box-shadow:0 1px 3px rgba(0,0,0,.25)}
.fab-badge.show{display:block}
.fab-gear,.fab-collapse{width:20px;height:20px;border-radius:50%;background:#fff;color:#3c3c43;border:1px solid rgba(0,0,0,.1);box-shadow:0 2px 6px rgba(0,0,0,.14);display:flex;align-items:center;justify-content:center;opacity:0;transform:translateY(-3px) scale(.92);pointer-events:none;transition:opacity .15s ease,transform .15s ease,color .12s ease}
.fab:hover .fab-gear,.fab:hover .fab-collapse{opacity:1;transform:translateY(0) scale(1);pointer-events:auto}
.fab-gear:hover,.fab-collapse:hover{color:#0a84ff}
.fab-gear svg{width:12px;height:12px;pointer-events:none}
.fab-collapse{font-size:13px;font-weight:600}
.toast{position:fixed;right:16px;bottom:16px;z-index:2147483646;background:rgba(28,28,30,.9);color:#fff;font-size:12px;line-height:1.4;font-weight:500;padding:7px 12px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.22);pointer-events:none;max-width:min(360px,calc(100vw - 32px))}
.bubble{position:fixed;z-index:2147483647;max-width:340px;min-width:180px;background:#fff;color:#1d1d1f;border:1px solid rgba(0,0,0,.1);border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.18),0 1px 4px rgba(0,0,0,.08);padding:10px 12px;font-size:13px;line-height:1.55;white-space:pre-wrap;word-break:break-word;animation:mt-pop-in .16s ease-out}
@keyframes mt-pop-in{from{opacity:0;transform:translateY(4px) scale(.98)}to{opacity:1;transform:none}}
.b-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;font-size:11px;font-weight:600;color:#6e6e73}
.b-actions{display:flex;align-items:center;gap:4px}
.b-btn{cursor:pointer;border:none;background:rgba(120,120,128,.12);color:#3c3c43;font:inherit;font-size:11px;font-weight:500;border-radius:5px;padding:2px 6px;line-height:1.3}
.b-btn:hover{background:rgba(120,120,128,.22)}
.b-close{width:20px;height:20px;padding:0;border-radius:50%;display:inline-flex;align-items:center;justify-content:center}
.b-orig{font-size:11px;color:#6e6e73;margin-bottom:6px;max-height:54px;overflow:hidden}
.b-body{color:#1d1d1f}
.b-err{color:#d93025}
.b-loading{display:inline-flex;align-items:center;gap:6px;color:#6e6e73}
.b-spinner{width:12px;height:12px;border-radius:50%;border:2px solid rgba(10,132,255,.22);border-top-color:#0a84ff;animation:mt-ring-spin .8s linear infinite}
@media(prefers-color-scheme:dark){
.fab-gear,.fab-collapse{background:#2c2c2e;color:#f5f5f7;border-color:rgba(255,255,255,.14)}
.fab-gear:hover,.fab-collapse:hover{color:#409cff}
.fab-badge{background:#3a3a3c}
.bubble{background:#2c2c2e;color:#f5f5f7;border-color:rgba(255,255,255,.14)}
.b-body{color:#f5f5f7}
.b-head,.b-orig,.b-loading{color:#a1a1a6}
.b-btn{background:rgba(255,255,255,.12);color:#f5f5f7}
.b-btn:hover{background:rgba(255,255,255,.2)}
.b-err{color:#ff6961}
}
@media(prefers-reduced-motion:reduce){.fab,.fab-gear,.fab-collapse{transition:none}.fab-main.loading .fab-ring,.b-spinner,.bubble{animation:none}}
@media print{:host{display:none!important}}`;

  function ensureShadow() {
    if (root && host && host.isConnected) return root;
    host = document.createElement('div');
    host.id = UI_ID;
    host.style.cssText = 'all:initial;position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;';
    root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = SHADOW_CSS;
    root.appendChild(style);
    document.documentElement.appendChild(host);
    return root;
  }

  // ============ Toast ============
  function showToast(text, durationMs) {
    ensureShadow();
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast';
      root.appendChild(toastEl);
    }
    if (toastEl.textContent !== text) toastEl.textContent = text;
    toastEl.style.display = 'block';
    clearTimeout(toastTimer);
    if (durationMs > 0) toastTimer = setTimeout(hideToast, durationMs);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    if (toastEl) {
      toastEl.remove();
      toastEl = null;
    }
  }

  // ============ 选区翻译浮窗 ============
  let currentTranslation = '';

  function removeBubble() {
    if (bubbleOutsideDown) {
      document.removeEventListener('mousedown', bubbleOutsideDown);
      bubbleOutsideDown = null;
    }
    if (bubbleKeyDown) {
      document.removeEventListener('keydown', bubbleKeyDown);
      bubbleKeyDown = null;
    }
    if (bubbleEl) {
      bubbleEl.remove();
      bubbleEl = null;
    }
  }

  function bindBubbleListeners() {
    if (!bubbleOutsideDown) {
      bubbleOutsideDown = (e) => {
        if (!bubbleEl) return;
        const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
        if (!path.includes(bubbleEl)) removeBubble();
      };
      document.addEventListener('mousedown', bubbleOutsideDown);
    }
    if (!bubbleKeyDown) {
      bubbleKeyDown = (e) => {
        if (e.key === 'Escape') removeBubble();
      };
      document.addEventListener('keydown', bubbleKeyDown);
    }
  }

  function positionBubble(el) {
    const sel = window.getSelection();
    let rect = null;
    if (sel && sel.rangeCount > 0) {
      const r = sel.getRangeAt(0).getBoundingClientRect();
      if (r && (r.width || r.height)) rect = r;
    }
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const left = Math.max(8, Math.min(rect ? rect.left : 40, vw - 356));
    const top = Math.max(8, Math.min(rect ? rect.bottom + 8 : 80, vh - 140));
    el.style.left = left + 'px';
    el.style.top = top + 'px';
  }

  function updateBubbleBody(body, copyBtn, msg) {
    body.textContent = '';
    body.className = 'b-body';
    if (msg.loading) {
      currentTranslation = '';
      if (copyBtn) copyBtn.style.display = 'none';
      const wrap = document.createElement('span');
      wrap.className = 'b-loading';
      const sp = document.createElement('span');
      sp.className = 'b-spinner';
      wrap.appendChild(sp);
      wrap.appendChild(document.createTextNode(t('bubbleLoading')));
      body.appendChild(wrap);
    } else if (msg.error) {
      currentTranslation = '';
      if (copyBtn) copyBtn.style.display = 'none';
      body.className = 'b-body b-err';
      body.textContent = msg.error;
    } else {
      currentTranslation = msg.translation || '';
      if (copyBtn) {
        copyBtn.style.display = currentTranslation ? 'inline-block' : 'none';
        copyBtn.textContent = t('bubbleCopy');
      }
      body.textContent = currentTranslation;
    }
  }

  function showBubble(msg) {
    ensureShadow();
    const original = msg.original || '';
    // 若浮窗已存在且原文相同，原地更新正文（不重建、不移动）
    if (bubbleEl && bubbleEl.dataset.orig === original) {
      const body = bubbleEl.querySelector('.b-body');
      const copyBtn = bubbleEl.querySelector('.b-copy');
      if (body) updateBubbleBody(body, copyBtn, msg);
      return;
    }
    removeBubble();

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.dataset.orig = original;

    const head = document.createElement('div');
    head.className = 'b-head';
    const title = document.createElement('span');
    title.textContent = t('bubbleTitle');

    const actions = document.createElement('div');
    actions.className = 'b-actions';
    const copyBtn = document.createElement('button');
    copyBtn.className = 'b-btn b-copy';
    copyBtn.textContent = t('bubbleCopy');
    copyBtn.addEventListener('click', async () => {
      if (!currentTranslation) return;
      try {
        await navigator.clipboard.writeText(currentTranslation);
        copyBtn.textContent = t('bubbleCopied');
        setTimeout(() => {
          if (copyBtn.isConnected) copyBtn.textContent = t('bubbleCopy');
        }, 1200);
      } catch {}
    });
    const closeBtn = document.createElement('button');
    closeBtn.className = 'b-btn b-close';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', t('bubbleClose'));
    closeBtn.addEventListener('click', removeBubble);
    actions.appendChild(copyBtn);
    actions.appendChild(closeBtn);

    head.appendChild(title);
    head.appendChild(actions);
    bubble.appendChild(head);

    if (original) {
      const orig = document.createElement('div');
      orig.className = 'b-orig';
      orig.textContent = original.length > 120 ? original.slice(0, 120) + '…' : original;
      bubble.appendChild(orig);
    }

    const body = document.createElement('div');
    updateBubbleBody(body, copyBtn, msg);
    bubble.appendChild(body);

    positionBubble(bubble);
    root.appendChild(bubble);
    bubbleEl = bubble;
    bindBubbleListeners();
  }

  // ============ 悬浮球 ============
  const FAB_SVG =
    '<svg class="fab-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M4 5h7M7.5 5c0 3.5-1.5 6-4 8M5 9c1 2 2.5 3.5 4.5 4.5"/>' +
    '<path d="M12 19l4-9 4 9M13.5 16h5"/></svg>';
  const RING_R = 13.5;
  const RING_C = 2 * Math.PI * RING_R;
  const RING_SVG =
    '<svg class="fab-ring" viewBox="0 0 30 30" aria-hidden="true">' +
    `<circle class="fab-ring-track" cx="15" cy="15" r="${RING_R}"/>` +
    `<circle class="fab-ring-bar" cx="15" cy="15" r="${RING_R}"/>` +
    '</svg>';
  const GEAR_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="12" cy="12" r="3"/>' +
    '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  const DRAG_THRESHOLD = 10;

  function applyFabPosition() {
    if (!fabEl) return;
    if (typeof prefs.fabTop === 'number' && Number.isFinite(prefs.fabTop)) {
      const vh = window.innerHeight || 800;
      const top = Math.max(0, Math.min(vh - 30, Math.round(prefs.fabTop * vh)));
      fabEl.style.top = top + 'px';
      fabEl.style.transform = prefs.fabCollapsed ? 'translateX(calc(100% - 10px))' : 'none';
    } else {
      fabEl.style.top = '50%';
      fabEl.style.transform = prefs.fabCollapsed ? 'translate(calc(100% - 10px), -50%)' : 'translateY(-50%)';
    }
    if (prefs.fabCollapsed) {
      fabEl.style.left = 'auto';
      fabEl.style.right = '0';
    } else {
      fabEl.style.left = 'auto';
      fabEl.style.right = '14px';
    }
    fabEl.classList.toggle('collapsed', !!prefs.fabCollapsed);
  }

  function setFabCollapsed(v, persist = true) {
    prefs.fabCollapsed = !!v;
    applyFabPosition();
    if (persist) savePrefs({ fabCollapsed: prefs.fabCollapsed });
  }

  function refresh() {
    if (!fabEl) return;
    const main = fabEl.querySelector('.fab-main');
    const badge = fabEl.querySelector('.fab-badge');
    if (!main) return;
    const engState = window.__mtEngine ? window.__mtEngine.getState() : { phase: 'idle', done: 0, total: 0 };
    const agg = subFrameAgg();
    const loading = engState.phase === 'translating' || agg.translating;
    const active = engState.phase === 'done' || loading || agg.total > 0;
    fabEl.classList.toggle('active', active && !loading);
    fabEl.classList.toggle('loading', loading);
    main.classList.toggle('active', active && !loading);
    main.classList.toggle('loading', loading);

    const title = prefs.fabCollapsed ? t('fabExpand') : loading ? t('fabTranslating') : active ? t('fabRestore') : t('fabTranslate');
    if (main.title !== title) main.title = title;
    if (main.getAttribute('aria-label') !== title) main.setAttribute('aria-label', title);

    const done = (engState.done || 0) + agg.done;
    const total = (engState.total || 0) + agg.total;
    const ringBar = main.querySelector('.fab-ring-bar');
    if (ringBar && loading) {
      if (total > 0) {
        const ratio = Math.max(0, Math.min(1, done / total));
        const dash = RING_C * Math.max(0.08, ratio);
        ringBar.style.strokeDasharray = `${dash.toFixed(1)} ${(RING_C - dash + 0.01).toFixed(1)}`;
        const hue = Math.round(211 - 69 * ratio);
        ringBar.style.stroke = `hsl(${hue}, 90%, 52%)`;
      } else {
        ringBar.style.strokeDasharray = '';
        ringBar.style.stroke = '';
      }
    }
    if (!badge) return;
    const badgeText = loading && total > 0 ? `${done}/${total}` : '';
    if (badgeText) {
      if (badge.textContent !== badgeText) badge.textContent = badgeText;
      badge.classList.add('show');
    } else {
      badge.classList.remove('show');
    }
  }

  function mountFab() {
    if (fabEl || !prefs.showFab) return;
    ensureShadow();

    const fab = document.createElement('div');
    fab.className = 'fab';

    const main = document.createElement('button');
    main.className = 'fab-main';
    main.innerHTML = RING_SVG + FAB_SVG;
    const badge = document.createElement('span');
    badge.className = 'fab-badge';
    main.appendChild(badge);

    const gear = document.createElement('button');
    gear.className = 'fab-gear';
    gear.title = t('fabSettings');
    gear.setAttribute('aria-label', t('fabSettings'));
    gear.innerHTML = GEAR_SVG;
    gear.addEventListener('click', (e) => {
      e.stopPropagation();
      sendMessageSafe({ type: 'openOptions' });
    });

    const collapse = document.createElement('button');
    collapse.className = 'fab-collapse';
    collapse.title = t('fabCollapse');
    collapse.setAttribute('aria-label', t('fabCollapse'));
    collapse.textContent = '›';
    collapse.addEventListener('click', (e) => {
      e.stopPropagation();
      setFabCollapsed(true);
      refresh();
    });

    let drag = null;
    main.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      drag = { startX: e.clientX, startY: e.clientY, top: fab.getBoundingClientRect().top, moved: false };
      try { main.setPointerCapture(e.pointerId); } catch {}
    });
    main.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        drag.moved = true;
        fab.classList.remove('collapsed');
        fab.classList.add('dragging');
      }
      const rect = fab.getBoundingClientRect();
      const w = rect.width || 30;
      const h = rect.height || 78;
      const left = Math.max(0, Math.min(window.innerWidth - w, e.clientX - w / 2));
      const top = Math.max(0, Math.min(window.innerHeight - h, drag.top + dy));
      fab.style.left = left + 'px';
      fab.style.top = top + 'px';
      fab.style.right = 'auto';
      fab.style.transform = 'none';
    });
    const finishPointer = (cancelled) => {
      if (!drag) return;
      const moved = drag.moved;
      drag = null;
      fab.classList.remove('dragging');
      if (!moved) {
        if (cancelled) return;
        if (prefs.fabCollapsed) {
          setFabCollapsed(false);
          refresh();
        } else {
          toggle();
        }
        return;
      }
      const rect = fab.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const top = Math.max(0, Math.min(vh - rect.height, rect.top));
      savePrefs({ fabTop: top / vh, fabCollapsed: false });
      if (window.innerWidth - rect.right < 24) {
        fab.style.left = 'auto';
        fab.style.right = '14px';
        fab.style.top = top + 'px';
        fab.style.transform = 'none';
      }
      refresh();
    };
    main.addEventListener('pointerup', () => finishPointer(false));
    main.addEventListener('pointercancel', () => finishPointer(true));
    main.addEventListener('click', (e) => e.stopPropagation());

    fab.appendChild(main);
    fab.appendChild(gear);
    fab.appendChild(collapse);
    fab.addEventListener('click', (e) => {
      if (prefs.fabCollapsed) {
        e.stopPropagation();
        setFabCollapsed(false);
        refresh();
      }
    });

    root.appendChild(fab);
    fabEl = fab;
    applyFabPosition();
    refresh();
  }

  function unmountFab() {
    if (fabEl) {
      fabEl.remove();
      fabEl = null;
    }
  }

  // ============ 引擎按需加载与切换 ============
  let enginePromise = null;
  async function ensureEngine() {
    if (window.__mtEngine) return window.__mtEngine;
    if (!enginePromise) {
      enginePromise = sendMessageSafe({ type: 'ensureEngine' })
        .then((resp) => {
          enginePromise = null;
          if (!resp || !resp.ok || !window.__mtEngine) return null;
          return window.__mtEngine;
        })
        .catch(() => {
          enginePromise = null;
          return null;
        });
    }
    return enginePromise;
  }

  async function toggle() {
    const eng = await ensureEngine();
    if (!eng) {
      showToast(t('toastReloaded'), 3000);
      return;
    }
    const st = eng.getState();
    const agg = subFrameAgg();
    if (st.phase === 'translating' || st.phase === 'done' || agg.translating || agg.total > 0) {
      eng.restore();
      subFrames.clear();
      sendMessageSafe({ type: 'broadcastSubframes', action: 'remove' });
    } else {
      eng.start();
      sendMessageSafe({ type: 'injectSubframes' });
    }
    refresh();
  }

  window.__mtUI = { refresh, toast: showToast, hideToast };

  // 消息入口（仅顶层处理 UI/切换/子框架进度/选区浮窗）
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return false;
    if (msg.type === 'toggleTranslation') {
      toggle();
      sendResponse({ ok: true });
    } else if (msg.type === 'getState') {
      const engState = window.__mtEngine ? window.__mtEngine.getState() : { phase: 'idle', done: 0, total: 0 };
      const agg = subFrameAgg();
      sendResponse({
        ok: true,
        translated: engState.phase === 'done' || agg.translating || agg.total > 0,
        translating: engState.phase === 'translating' || agg.translating,
      });
    } else if (msg.type === 'frameProgress') {
      if (msg.frameId != null) {
        subFrames.set(msg.frameId, { translating: !!msg.translating, done: msg.done || 0, total: msg.total || 0 });
        refresh();
      }
      sendResponse({ ok: true });
    } else if (msg.type === 'showSelectionTranslation') {
      showBubble(msg);
      sendResponse({ ok: true });
    }
    return false;
  });

  // 同步读取/监听用户偏好（显示/隐藏悬浮球、位置、收起状态）
  function applyPrefs(next) {
    prefs = { ...DEFAULT_PREFS, ...(next || {}) };
    if (prefs.showFab) {
      if (!fabEl) mountFab();
      else applyFabPosition();
    } else {
      unmountFab();
    }
    refresh();
  }

  const init = () => {
    try {
      chrome.storage.sync.get('prefs', (res) => {
        applyPrefs(res && res.prefs);
      });
    } catch {
      mountFab();
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes.prefs) {
        applyPrefs(changes.prefs.newValue);
      }
    });
  } catch {}
})();
