// 极简双语翻译 - 按需注入的翻译引擎（translator.js）
// 仅在用户点击翻译、使用快捷键或顶层派发到有实际内容的 iframe 时注入。
// 模块划分：
//   1. 运行环境、端口通道与视口优先挂载队列
//   2. 文本过滤（保留原有启发式判定逻辑）
//   3. DOM 扫描（带样式缓存 + 时间切片）与译文插入
//   4. 翻译控制器与请求队列（支持按视口懒加载）
//   5. 译文块样式（按需注入，还原时移除）

(() => {
  // ============ 1. 运行环境与基础工具 ============
  if (window.__mtEngine) return;

  const IS_TOP = (() => { try { return window.top === window; } catch { return true; } })();
  const STYLE_ID = 'mini-translate-style';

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

  const notify = () => {
    if (IS_TOP) {
      if (window.__mtUI) window.__mtUI.refresh();
    } else {
      reportFrameProgress();
    }
  };
  const toast = (txt, ms) => {
    if (IS_TOP && window.__mtUI) window.__mtUI.toast(txt, ms);
  };
  const hideToast = () => {
    if (IS_TOP && window.__mtUI) window.__mtUI.hideToast();
  };

  // 长连接翻译端口客户端（含 20s 心跳保活与断开自动清理）
  let port = null;
  let seq = 0;
  let hb = 0;
  const pending = new Map();

  function getPort() {
    if (port) return port;
    port = chrome.runtime.connect({ name: 'mt-translate' });
    port.onMessage.addListener((m) => {
      const p = pending.get(m && m.id);
      if (!p) return;
      pending.delete(m.id);
      if (!pending.size) stopHb();
      p.resolve(m);
    });
    port.onDisconnect.addListener(() => {
      port = null;
      stopHb();
      const list = [...pending.values()];
      pending.clear();
      for (const p of list) p.resolve({ ok: false, disconnected: true, error: '连接中断' });
    });
    return port;
  }

  function startHb() {
    if (!hb) {
      hb = setInterval(() => {
        try { port && port.postMessage({ type: 'ping' }); } catch {}
      }, 20000);
    }
  }

  function stopHb() {
    clearInterval(hb);
    hb = 0;
  }

  function request(texts, targetLang) {
    return new Promise((resolve) => {
      if (!chrome.runtime || !chrome.runtime.id) {
        return resolve({ ok: false, invalidated: true, fatal: true, error: t('toastReloaded') });
      }
      const id = ++seq;
      pending.set(id, { resolve });
      try {
        getPort().postMessage({ type: 'translate', id, texts, targetLang });
        startHb();
      } catch {
        pending.delete(id);
        resolve({ ok: false, invalidated: true, fatal: true, error: t('toastReloaded') });
      }
    });
  }

  function closePort() {
    const p = port;
    port = null;
    stopHb();
    const list = [...pending.values()];
    pending.clear();
    for (const x of list) x.resolve({ ok: false, aborted: true });
    if (p) {
      try { p.disconnect(); } catch {}
    }
  }

  // 视口优先挂载队列（rAF 帧驱动，每帧只写不读）
  const MOUNT_ROOT_MARGIN = '100% 0px 100% 0px';
  const MOUNT_MAX_PER_FRAME = 16;
  const MOUNT_BUDGET_MS = 8;
  const itemByEl = new WeakMap();

  function stopMountRun(r) {
    if (!r) return;
    r.stopped = true;
    if (r.io) { try { r.io.disconnect(); } catch {} r.io = null; }
    if (r.raf) { cancelAnimationFrame(r.raf); r.raf = 0; }
    r.queue.length = 0;
    r.queued.clear();
  }

  function startMountRun(items, mountItem, onMountedBatch, onIdle, onEnter) {
    stopMountRun(ctrl.mountRun);
    const run = { stopped: false, raf: 0, io: null, queue: [], queued: new Set(), waiting: 0 };
    ctrl.mountRun = run;

    const scheduleFrame = () => {
      if (run.raf || run.stopped) return;
      run.raf = requestAnimationFrame(flushFrame);
    };

    const flushFrame = () => {
      run.raf = 0;
      if (run.stopped) return;
      const t0 = performance.now();
      let n = 0;
      const mountedNow = [];
      while (run.queue.length && n < MOUNT_MAX_PER_FRAME && performance.now() - t0 < MOUNT_BUDGET_MS) {
        const it = run.queue.shift();
        run.queued.delete(it);
        if (it.mounted) continue;
        mountItem(it);
        mountedNow.push(it);
        n++;
      }
      if (mountedNow.length && onMountedBatch) onMountedBatch(mountedNow);
      if (run.queue.length) scheduleFrame();
      else if (onIdle) onIdle();
    };

    const enqueue = (it) => {
      if (run.stopped || it.mounted || run.queued.has(it)) return;
      run.queued.add(it);
      run.queue.push(it);
      if (onEnter) onEnter(it);
      scheduleFrame();
    };

    const vh = window.innerHeight || 800;
    const distToViewport = (it) => {
      const r = it.el.getBoundingClientRect();
      if (r.bottom < 0) return -r.bottom;
      if (r.top > vh) return r.top - vh;
      return 0;
    };
    const inExpandedViewport = (it) => {
      const r = it.el.getBoundingClientRect();
      return r.bottom > -vh && r.top < vh * 2;
    };

    const ordered = items.slice().sort((a, b) => distToViewport(a) - distToViewport(b));
    const offscreen = [];
    for (const it of ordered) {
      if (inExpandedViewport(it)) enqueue(it);
      else offscreen.push(it);
    }

    if (offscreen.length && typeof IntersectionObserver === 'function') {
      run.waiting = offscreen.length;
      run.io = new IntersectionObserver((entries) => {
        if (run.stopped) return;
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const it = itemByEl.get(e.target);
          if (!it) continue;
          run.io.unobserve(e.target);
          run.waiting = Math.max(0, run.waiting - 1);
          enqueue(it);
        }
        if (run.waiting === 0 && run.io) {
          try { run.io.disconnect(); } catch {}
          run.io = null;
        }
      }, { rootMargin: MOUNT_ROOT_MARGIN });
      for (const it of offscreen) {
        itemByEl.set(it.el, it);
        run.io.observe(it.el);
      }
    } else {
      for (const it of offscreen) enqueue(it);
    }
    return run;
  }

  // ============ 扫描缓存与时间切片工具 ============
  let scanMemo = null; // { cs: Map, vis: Map }
  const cs = (el) => {
    if (!scanMemo) return getComputedStyle(el);
    let s = scanMemo.cs.get(el);
    if (!s) {
      s = getComputedStyle(el);
      scanMemo.cs.set(el, s);
    }
    return s;
  };
  const NON_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'TITLE']);
  function hasVisibleText(el) {
    const memo = scanMemo && scanMemo.vis;
    if (memo && memo.has(el)) return memo.get(el);
    let found = false;
    const hidden = cs(el).visibility === 'hidden';
    for (let n = el.firstChild; n && !found; n = n.nextSibling) {
      if (n.nodeType === 3) {
        if (!hidden && /\S/.test(n.data)) found = true;
      } else if (n.nodeType === 1) {
        if (NON_TEXT_TAGS.has(n.tagName.toUpperCase()) || n.hasAttribute('data-mini-translate')) continue;
        if (cs(n).display === 'none') continue;
        if (hasVisibleText(n)) found = true;
      }
    }
    if (memo) memo.set(el, found);
    return found;
  }
  const yieldToMain = () =>
    (globalThis.scheduler && typeof scheduler.yield === 'function')
      ? scheduler.yield()
      : new Promise((r) => setTimeout(r, 0));

  // ============ 2. 文本过滤 ============

  // 判断是否值得翻译：过滤小字号文本与型号/日期/版本类短标识（如 π0.5、Dec '24、GPT-6.2 Astra）
  function looksLikeLabel(text) {
    const t = text.trim();
    if (!t || t.length > 40) return false;
    // 日期：ISO / 斜杠日期 / 月日年，如 2026-12-18、12/18/2026、Dec 18, 2026
    if (/^\d{4}[-/.]\d{1,2}([-/.]\d{1,2})?$/.test(t)) return true;
    if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(t)) return true;
    if (/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}(,?\s+\d{4})?$/i.test(t)) return true;
    if (/[,;:]/.test(t)) return false;
    const words = t.split(/\s+/).length;
    if (words > 5) return false;
    // 章节/小节编号开头的标题（如 3.1. Variables and Mutability）不是型号标签
    if (/^\d+(\.\d+)+\.?\s+\S/.test(t)) return false;
    // 月份+年份，如 Dec '24 / Jun 2025
    if (/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s*['’]?\d{2,4}/i.test(t)) return true;
    // 版本号 / 型号，如 6.2、π0.5、π1-dev1、v2.1（仅限很短标签）
    if (words <= 2 && /\d+\.\d+/.test(t)) return true;
    if (words <= 3 && /[A-Za-zπΠ]\d|\d[A-Za-z]/.test(t)) return true;
    // 纯数字 / 百分比 / 纯符号 / 倍数刻度（330×、2.7x）
    if (/^[\d\s.,%+\-–—/×x]+$/.test(t)) return true;
    // 型号/代号短语：以大写专名开头、带版本数字的短标签，如 Claude Opus 4、Model 2 early、Claude Sonnet 4.5、Llama 3 70B
    if (/^[A-Z][\w.+-]*(?:\s+[A-Za-z][\w.+-]*){0,3}\s+\d+(\.\d+)?[A-Za-z]?(?:\s+(?:[a-z]{2,10}|\d+[A-Za-z]?))?$/.test(t)) return true;
    return false;
  }

  // 判断是否为“非翻译内容”：邮箱、URL、文件名、路径、公式、纯符号、代码标识等
  function looksLikeNonTranslatable(text) {
    const t = text.trim();
    if (!t) return true;
    // 邮箱地址（整段）
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return true;
    // 网址 / 纯域名
    if (/^(https?:\/\/|ftp:\/\/|www\.)\S+$/i.test(t)) return true;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t)) return true;
    // 文件名（含常见扩展名，允许非 ASCII 如 π1.pdf）
    if (/^[^\s/\\]+\.(pdf|png|jpe?g|gif|svg|webp|ico|bmp|mp4|mov|avi|mp3|wav|flac|zip|rar|7z|tar|gz|tgz|docx?|xlsx?|pptx?|txt|md|csv|tsv|json|xml|ya?ml|toml|html?|css|js|mjs|cjs|ts|tsx|jsx|py|rs|go|java|kt|c|cc|cpp|h|hpp|sh|bash|zsh|exe|msi|dmg|pkg|apk|ipa|iso|log|ini|cfg|conf|lock|env)$/i.test(t)) return true;
    // 文件路径 / 纯 URL 路径
    if (/^(\/|~\/|\.\.?\/)[\w./~-]+$/.test(t) && t.length > 1) return true;
    if (/^[A-Za-z]:\\[^\s]+$/.test(t)) return true;
    // IP 地址（可带端口）
    if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(t)) return true;
    // 十六进制颜色
    if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(t)) return true;
    // LaTeX / 数学公式块
    if (/^\$[^$]+\$$/.test(t) || /^\\\(.+\\\)$/.test(t) || /^\\\[.+\\\]$/.test(t) || /^\\begin\{/.test(t)) return true;
    // 纯符号 / 数字 / 数学表达式（不含字母）
    if (/^[\d\s+\-*/=<>≤≥≠±×÷^_()\[\]{}|.,;:%'′″°µπΣ∑∫√∞≈~!?@#&$€£¥\\]+$/.test(t)) return true;
    // 电话 / 编号（纯数字与分隔符）
    if (/^[+()\d\s\-./]+$/.test(t)) return true;
    // 简短数学/物理公式：含数学运算符且词数很少，如 E = mc²、x + y = z
    if (t.length <= 60 && /[=+×÷≤≥≠≈∑∫√^]/.test(t) && !/[,;:]/.test(t) && !/[.!?]$/.test(t) && t.split(/\s+/).filter(Boolean).length <= 6) return true;
    // 代码语句样片段：含赋值/分号/花括号/箭头且很短
    if (t.length <= 80 && /[{};]|=>|:=/.test(t) && /[=(){};]/.test(t) && !/[.!?]$/.test(t)) return true;
    // 纯符号（箭头、几何符号等，无字母数字）
    if (!/[A-Za-z0-9一-鿿\p{L}]/u.test(t)) return true;
    // 代码样标识：camelCase / snake_case / foo.bar() / 含 () {} => ; 的无空格片段
    if (/^[a-z]+([A-Z][a-z0-9]*)+$/.test(t)) return true;
    if (/^[A-Za-z_$][\w$]*$/.test(t) && /[_$]/.test(t)) return true;
    if (!/\s/.test(t) && /[A-Za-z_$][\w$.]*\(\)|[{};]|=>/.test(t)) return true;
    // 整段几乎只有邮箱/URL（去掉后只剩标点）
    const stripped = t
      .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '')
      .replace(/(https?:\/\/|ftp:\/\/|www\.)\S+/gi, '')
      .replace(/[\s,;:|()\[\]<>。，；：]/g, '');
    if (!stripped) return true;
    return false;
  }

  // 斜置/旋转的文字（图表坐标轴标签等）通常是短标签，翻译后容易错位，跳过
  function isRotated(el) {
    let cur = el;
    for (let i = 0; i < 3 && cur && cur !== document.body; i++, cur = cur.parentElement) {
      const tf = cs(cur).transform;
      if (!tf || tf === 'none') continue;
      const m2 = tf.match(/^matrix\(([^)]+)\)$/);
      if (m2) {
        const p = m2[1].split(',').map(Number);
        if (Math.abs(p[1]) > 0.01 || Math.abs(p[2]) > 0.01) return true;
      } else {
        const m3 = tf.match(/^matrix3d\(([^)]+)\)$/);
        if (m3) {
          const p = m3[1].split(',').map(Number);
          if (Math.abs(p[1]) > 0.01 || Math.abs(p[4]) > 0.01) return true;
        }
      }
    }
    return false;
  }

  const MIN_FONT_SIZE = 11;

  function shouldTranslate(el, text, cfg, targetLang) {
    if (text.length < 2 || text.length > 50000) return false;
    if (!/[\p{L}]/u.test(text)) return false;
    if (isRotated(el)) return false;
    const fs = parseFloat(cs(el).fontSize) || 16;
    if (fs < MIN_FONT_SIZE) return false;
    if (looksLikeNonTranslatable(text)) return false;
    if (looksLikeLabel(text)) return false;
    // 原文已经是目标语言（例如中文页面里本就中文的文本）则跳过
    if (targetLang && /^zh/i.test(targetLang) && /[一-鿿]/.test(text) && !/[A-Za-z]{3,}/.test(text)) return false;
    return true;
  }

  // ============ 3. DOM 扫描与译文插入 ============

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION',
    'CODE', 'PRE', 'SVG', 'MATH', 'BR', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS',
    'IFRAME', 'OBJECT', 'EMBED', 'HEAD', 'META', 'LINK', 'TITLE',
  ]);
  const INLINE_TEXT_TAGS = new Set(['SPAN', 'A', 'EM', 'STRONG', 'B', 'I', 'SMALL', 'LABEL', 'BUTTON']);
  const MONO_FONT_RE = /monospace|ui-monospace|consolas|menlo|monaco|courier|fira code|source code|roboto mono|ubuntu mono|jetbrains mono|sf mono|sfmono|dejavu sans mono|liberation mono|andale mono|lucida console/i;

  function isRendered(el) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const s = cs(el);
    if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
    if (el.closest('[hidden], [aria-hidden="true"]')) return false;
    if (/^inset\(\s*50%/.test(s.clipPath || '')) return false;
    if (/^rect\(\s*0(px)?[,\s]+0(px)?[,\s]+0(px)?[,\s]+0(px)?\s*\)$/.test(s.clip || '')) return false;
    if (r.width <= 2 && r.height <= 2) return false;
    if (r.bottom <= 0 && (s.position === 'fixed' || (s.position === 'absolute' && window.scrollY <= 0))) return false;
    return true;
  }

  function isBlock(el) {
    const d = cs(el).display;
    return d === 'block' || d === 'flex' || d === 'grid' || d === 'list-item' ||
      d === 'table-cell' || d === 'table-caption' || d === 'flow-root' ||
      d === 'inline-block' || d === 'inline-flex' || d === 'inline-grid' ||
      d === 'table' || d === 'table-row' || d === 'table-row-group' || d === 'table-header-group' ||
      d === 'table-footer-group' || d === 'table-column' || d === 'table-column-group';
  }

  function hasFormControl(el) {
    return !!el.querySelector('select, textarea, option, datalist');
  }

  function textWithoutControls(el) {
    const clone = el.cloneNode(true);
    clone.querySelectorAll('select, option, textarea, datalist, input').forEach((n) => n.remove());
    return (clone.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function hasBlockTextChild(el) {
    for (const c of el.children) {
      if (c.hasAttribute('data-mini-translate')) continue;
      const css = cs(c);
      if (css.display === 'none' || css.visibility === 'hidden') continue;
      const tag = c.tagName.toUpperCase();
      if (SKIP_TAGS.has(tag)) {
        const txt = (tag === 'SVG' || tag === 'MATH') ? (c.textContent || '').trim() : (c.innerText || '').trim();
        if (txt && (css.display !== 'inline' && css.display !== 'contents' || tag === 'SVG' || tag === 'MATH')) return true;
        continue;
      }
      if (css.display === 'contents') {
        if (hasBlockTextChild(c)) return true;
        continue;
      }
      if (isBlock(c)) {
        if (hasVisibleText(c)) return true;
        continue;
      }
      if (c.children.length && hasBlockTextChild(c)) return true;
    }
    return false;
  }

  function isCodeLikeBlock(el) {
    if (el.getAttribute && el.getAttribute('translate') === 'no') return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    if (/(^|\s|[-_])(notranslate|hljs|highlight-source|highlight-code|code-?block|codeblock|sourceCode)(\s|$|[-_])/i.test(cls)) return true;
    const s = cs(el);
    const ws = s.whiteSpace;
    if ((ws === 'pre' || ws === 'pre-wrap' || ws === 'break-spaces') && MONO_FONT_RE.test(s.fontFamily)) return true;
    return false;
  }

  // 显式栈先序遍历 + 8ms 时间切片
  async function collectLeafBlocks(root, myGen) {
    const out = [];
    const stack = [];
    for (let i = root.children.length - 1; i >= 0; i--) stack.push(root.children[i]);
    let sliceStart = performance.now();

    while (stack.length) {
      if (performance.now() - sliceStart >= 8) {
        await yieldToMain();
        if (myGen !== ctrl.gen) return null;
        sliceStart = performance.now();
      }
      const el = stack.pop();
      if (!el || el.nodeType !== 1) continue;
      if (el.hasAttribute('data-mini-translate')) continue;
      if (SKIP_TAGS.has(el.tagName.toUpperCase())) continue;
      if (el.isContentEditable) continue;
      if (el.closest('code, pre')) continue;
      if (el.closest('.notranslate, [translate="no"]')) continue;
      if (isCodeLikeBlock(el)) continue;
      const style = cs(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (style.display === 'contents') {
        for (let i = el.children.length - 1; i >= 0; i--) stack.push(el.children[i]);
        continue;
      }

      if (isBlock(el)) {
        if (!hasBlockTextChild(el)) {
          const text = hasFormControl(el) ? textWithoutControls(el) : (el.innerText || '').trim();
          if (text.length >= 2 && /[\p{L}\p{N}]/u.test(text) && isRendered(el)) {
            out.push(el);
          }
          continue;
        }
      }
      for (let i = el.children.length - 1; i >= 0; i--) stack.push(el.children[i]);
    }
    return out;
  }

  function inClippedHorizontalBar(el) {
    let p = el.parentElement;
    for (let i = 0; i < 5 && p && p !== document.body; i++, p = p.parentElement) {
      const s = cs(p);
      const ov = s.overflow + ' ' + s.overflowX + ' ' + s.overflowY;
      if (/(hidden|auto|scroll|clip)/.test(ov)) {
        const r = p.getBoundingClientRect();
        if (r.height > 0 && r.height <= 80 && r.width > r.height * 2) return true;
      }
    }
    return false;
  }

  function chooseInsertMode(el) {
    const ownText0 = (el.innerText || '').trim();
    if (ownText0.length < 40 && inClippedHorizontalBar(el)) return 'inline';
    const ownStyle = cs(el);
    if (ownStyle.overflow === 'hidden' && ownStyle.whiteSpace === 'nowrap' && ownStyle.textOverflow === 'ellipsis') {
      const ownH = el.getBoundingClientRect().height;
      if (ownH > 0 && ownH <= 40) return 'inline-after';
    }
    if (el.tagName === 'TD' || el.tagName === 'TH' || el.tagName === 'LI' ||
        el.tagName === 'DT' || el.tagName === 'DD' || el.tagName === 'FIGCAPTION' ||
        el.tagName === 'CAPTION') {
      const pp = el.parentElement;
      if (el.tagName === 'LI' && pp) {
        const pps = cs(pp);
        if ((pps.display === 'flex' || pps.display === 'inline-flex') &&
            (pps.flexDirection === 'row' || pps.flexDirection === 'row-reverse')) {
          const ppr = pp.getBoundingClientRect();
          if (ppr.height > 0 && ppr.height <= 80) return 'inline';
        }
      }
      return 'inside';
    }
    const ownRect = el.getBoundingClientRect();
    if (ownRect.width > 0 && ownRect.width < 130 && ownText0.length < 24) {
      return 'inline';
    }
    const inButton = el.closest('button, a, [role="button"], [role="tab"], [role="menuitem"], summary');
    if (inButton && inButton !== el && INLINE_TEXT_TAGS.has(el.tagName)) {
      return 'inline';
    }
    const own = cs(el);
    if ((own.display === 'flex' || own.display === 'inline-flex') &&
        (own.flexDirection === 'row' || own.flexDirection === 'row-reverse')) {
      return 'after';
    }
    if (own.display === 'grid' || own.display === 'inline-grid') {
      const cols = own.gridTemplateColumns;
      if (cols && cols.trim().split(/\s+/).length > 1) return 'after';
    }
    const p = el.parentElement;
    if (!p) return 'after';
    const ps = cs(p);
    const pd = ps.display;
    if ((pd === 'flex' || pd === 'inline-flex') && (ps.flexDirection === 'row' || ps.flexDirection === 'row-reverse')) {
      if (el.tagName === 'SPAN' || el.tagName === 'A' || el.tagName === 'EM' || el.tagName === 'STRONG') return 'inline';
      const pr = p.getBoundingClientRect();
      if (pr.height > 0 && pr.height <= 80) return 'inline';
      return 'inside';
    }
    if (pd === 'grid' || pd === 'inline-grid') {
      const pr = p.getBoundingClientRect();
      if (pr.width > 0 && pr.width < 130) return 'inline';
      return 'inside';
    }
    return 'after';
  }

  function captureItemMetrics(it) {
    const el = it.el;
    const s = cs(el);
    it.fs = s.fontSize || '';
    it.whiteSpace = s.whiteSpace || '';
    it.inlineAfterFlex = false;
    if (it.mode === 'inline-after') {
      const p = el.parentElement;
      if (p) {
        const ps = cs(p);
        it.inlineAfterFlex = (ps.display === 'flex' || ps.display === 'inline-flex') &&
          (ps.flexDirection === 'row' || ps.flexDirection === 'row-reverse');
      }
    }
  }

  function makeTranslationNode(el, text, mode, item) {
    const inline = mode === 'inline' || mode === 'inline-after';
    const tag = inline ? 'span' : el.tagName === 'P' ? 'p' : 'div';
    const node = document.createElement(tag);
    node.className = 'mini-translate-block' + (inline ? ' mini-translate-inline' : '');
    if (mode === 'inline-after') node.classList.add('mt-after');
    if (inline && text.length > 10) {
      const ws = item ? item.whiteSpace : getComputedStyle(el).whiteSpace;
      if (ws && ws !== 'nowrap' && ws !== 'pre') node.classList.add('mt-wrap');
    }
    node.setAttribute('data-mini-translate', '1');
    node.textContent = text;
    if (!inline) {
      const fs = item ? item.fs : getComputedStyle(el).fontSize;
      if (fs) node.style.fontSize = fs;
    }
    return node;
  }

  function makeLoadingNode(el, mode, item) {
    const inline = mode === 'inline' || mode === 'inline-after';
    const tag = inline ? 'span' : el.tagName === 'P' ? 'p' : 'div';
    const node = document.createElement(tag);
    node.className = 'mini-translate-block mini-translate-loading' + (inline ? ' mini-translate-inline' : '');
    node.setAttribute('data-mini-translate', '1');
    node.setAttribute('data-mini-translate-loading', '1');
    node.setAttribute('aria-label', t('fabTranslating'));
    const spinner = document.createElement('span');
    spinner.className = 'mt-spinner';
    node.appendChild(spinner);
    if (!inline) {
      const fs = item ? item.fs : getComputedStyle(el).fontSize;
      if (fs) node.style.fontSize = fs;
    }
    return node;
  }

  const trackedStyles = new Map();

  function setTrackedStyle(el, prop, value, priority) {
    if (!el || !el.style) return;
    let rec = trackedStyles.get(el);
    if (!rec) {
      rec = new Map();
      trackedStyles.set(el, rec);
    }
    if (!rec.has(prop)) {
      rec.set(prop, {
        value: el.style.getPropertyValue(prop),
        priority: el.style.getPropertyPriority(prop),
      });
    }
    el.style.setProperty(prop, value, priority || '');
  }

  function restoreTrackedStyles() {
    for (const [el, rec] of trackedStyles) {
      if (!el || !el.style) continue;
      for (const [prop, orig] of rec) {
        if (orig.value) el.style.setProperty(prop, orig.value, orig.priority || '');
        else el.style.removeProperty(prop);
      }
    }
    trackedStyles.clear();
  }

  function insertTranslation(el, node, mode, item) {
    if (mode === 'inline' || mode === 'inside') {
      el.appendChild(node);
      return;
    }
    el.insertAdjacentElement('afterend', node);
    if (mode === 'inline-after') {
      const inFlex = item ? item.inlineAfterFlex : (() => {
        const p = node.parentElement;
        if (!p) return false;
        const ps = getComputedStyle(p);
        return (ps.display === 'flex' || ps.display === 'inline-flex') &&
          (ps.flexDirection === 'row' || ps.flexDirection === 'row-reverse');
      })();
      if (inFlex) {
        node.style.setProperty('max-width', '45%', 'important');
        setTrackedStyle(el, 'min-width', '0', 'important');
      }
    }
  }

  function fixAfterOverflow(items) {
    const moves = [];
    for (const it of items) {
      if (it.mode !== 'after' || !it.node || !it.node.isConnected) continue;
      const node = it.node;
      const p = node.parentElement;
      if (!p || p === document.body || p === document.documentElement) continue;
      const ps = getComputedStyle(p);
      if (!(ps.overflow === 'visible' && ps.display !== 'flex' && ps.display !== 'grid' &&
            ps.display !== 'inline-flex' && ps.display !== 'inline-grid')) continue;
      const pr = p.getBoundingClientRect();
      const nr = node.getBoundingClientRect();
      if (pr.height > 0 && nr.bottom > pr.bottom + 2 && nr.height > 0) moves.push([p, node]);
    }
    for (const [p, node] of moves) p.insertAdjacentElement('afterend', node);
  }

  function recordFlexBarBaselines(items) {
    for (const it of items) {
      it.bar = null;
      if (it.mode !== 'inline') continue;
      let row = null;
      let cur = it.el.parentElement;
      for (let i = 0; i < 4 && cur && cur !== document.body; i++, cur = cur.parentElement) {
        const s = cs(cur);
        if ((s.display === 'flex' || s.display === 'inline-flex') &&
            (s.flexDirection === 'row' || s.flexDirection === 'row-reverse') &&
            s.flexWrap === 'nowrap') { row = cur; break; }
      }
      if (!row) continue;
      let itemAnc = row;
      let p = row.parentElement;
      while (p && p !== document.body) {
        const ps = cs(p);
        if (ps.display === 'flex' || ps.display === 'inline-flex' || ps.display === 'grid' || ps.display === 'inline-grid') break;
        itemAnc = p;
        p = p.parentElement;
      }
      if (!p || p === document.body) continue;
      const siblings = [...p.children].filter((c) => c !== itemAnc);
      if (!siblings.length) continue;
      it.bar = {
        row, itemAnc, parent: p,
        origW: itemAnc.getBoundingClientRect().width,
        siblingW: siblings.map((c) => c.getBoundingClientRect().width),
        siblings, fixed: false,
      };
    }
  }

  function fixFlexBars(bars) {
    if (!bars || !bars.length) return;
    const toFix = [];
    for (const bar of bars) {
      if (!bar || bar.fixed) continue;
      if (!(bar.itemAnc.getBoundingClientRect().width > bar.origW + 4)) continue;
      let squeezed = false;
      for (let i = 0; i < bar.siblings.length; i++) {
        if (bar.siblingW[i] > 0 && bar.siblings[i].getBoundingClientRect().width < bar.siblingW[i] * 0.5) {
          squeezed = true;
          break;
        }
      }
      if (squeezed) toFix.push(bar);
    }
    for (const bar of toFix) {
      bar.fixed = true;
      setTrackedStyle(bar.row, 'flex-wrap', 'wrap', 'important');
      setTrackedStyle(bar.itemAnc, 'max-width', bar.origW + 'px', 'important');
      setTrackedStyle(bar.itemAnc, 'flex-shrink', '0', 'important');
    }
  }

  const PARAGRAPH_SPLIT_CHARS = 2500;

  async function collectTranslatableItems(cfg, targetLang, splitChars, myGen) {
    scanMemo = { cs: new Map(), vis: new Map() };
    try {
      const blocks = await collectLeafBlocks(document.body, myGen);
      if (!blocks || myGen !== ctrl.gen) return null;
      const items = [];
      const limit = splitChars || PARAGRAPH_SPLIT_CHARS;
      let sliceStart = performance.now();
      for (const el of blocks) {
        if (performance.now() - sliceStart >= 8) {
          await yieldToMain();
          if (myGen !== ctrl.gen) return null;
          sliceStart = performance.now();
        }
        const text = hasFormControl(el) ? textWithoutControls(el) : (el.innerText || '').trim();
        if (!shouldTranslate(el, text, cfg, targetLang)) continue;
        let pieces = null;
        if (text.length > limit) {
          const parts = splitLongText(text, limit);
          if (parts.length > 1) pieces = parts;
        }
        items.push({ el, text, mode: chooseInsertMode(el), pieces });
      }
      recordFlexBarBaselines(items);
      for (const it of items) captureItemMetrics(it);
      return items;
    } finally {
      scanMemo = null;
    }
  }

  function splitLongText(text, maxChars) {
    const parts = [];
    let rest = text;
    while (rest.length > maxChars) {
      const slice = rest.slice(0, maxChars);
      let cut = -1;
      const m = slice.match(/[\s\S]*[.!?。！？；;\n]/);
      if (m && m[0].length > maxChars * 0.3) cut = m[0].length;
      else {
        const sp = slice.lastIndexOf(' ');
        cut = sp > maxChars * 0.3 ? sp + 1 : maxChars;
      }
      const piece = rest.slice(0, cut).trim();
      if (piece) parts.push(piece);
      rest = rest.slice(cut).trim();
    }
    if (rest) parts.push(rest);
    return parts;
  }

  // ============ 4. 翻译控制器与请求队列 ============

  const ctrl = {
    phase: 'idle', // 'idle' | 'translating' | 'done'
    gen: 0,
    total: 0,
    done: 0,
    cache: new Map(),
    cacheKey: '',
    mountRun: null,
    queueActive: false,
    pumpTimer: 0,
    ready: [],
  };

  function effectivePhase() {
    if (ctrl.phase === 'done' && !document.querySelector('.mini-translate-block') && !ctrl.mountRun && !ctrl.queueActive) {
      return 'idle';
    }
    return ctrl.phase;
  }

  function reportFrameProgress() {
    if (IS_TOP) return;
    const phase = effectivePhase();
    sendMessageSafe({
      type: 'frameProgress',
      translating: phase === 'translating',
      done: ctrl.done,
      total: ctrl.total,
    });
  }

  function resetState() {
    ctrl.phase = 'idle';
    ctrl.total = 0;
    ctrl.done = 0;
    ctrl.queueActive = false;
    clearTimeout(ctrl.pumpTimer);
    ctrl.pumpTimer = 0;
    ctrl.ready = [];
    stopMountRun(ctrl.mountRun);
    ctrl.mountRun = null;
  }

  function restoreTranslation() {
    ctrl.gen++;
    closePort();
    stopMountRun(ctrl.mountRun);
    ctrl.mountRun = null;
    clearTimeout(ctrl.pumpTimer);
    ctrl.pumpTimer = 0;
    ctrl.ready = [];
    document.querySelectorAll('[data-mini-translate]').forEach((n) => n.remove());
    restoreTrackedStyles();
    removeStyle();
    hideToast();
    resetState();
    notify();
  }

  async function startTranslation() {
    if (ctrl.phase === 'translating') return;
    injectStyle();
    const myGen = ++ctrl.gen;
    closePort();
    stopMountRun(ctrl.mountRun);
    ctrl.mountRun = null;
    clearTimeout(ctrl.pumpTimer);
    ctrl.pumpTimer = 0;
    ctrl.ready = [];
    ctrl.phase = 'translating';
    ctrl.total = 0;
    ctrl.done = 0;
    ctrl.queueActive = false;
    notify();

    try {
      const cfgResp = await sendMessageSafe({ type: 'getConfig' });
      if (myGen !== ctrl.gen) return;
      if (!cfgResp || !cfgResp.ok) {
        resetState();
        removeStyle();
        notify();
        toast(cfgResp && cfgResp.invalidated ? t('toastReloaded') : t('toastConfigFailed'), 3000);
        return;
      }
      const cfg = cfgResp.config;
      if (!cfg.hasKey) {
        resetState();
        removeStyle();
        notify();
        toast(t('toastNoKey'), 3000);
        return;
      }
      const targetLang = cfg.targetLang || 'zh-CN';
      const nextCacheKey = `${targetLang}|${cfg.model || ''}|${cfg.systemPrompt || ''}|${cfg.extraPrompt || ''}`;
      if (ctrl.cacheKey !== nextCacheKey) {
        ctrl.cache.clear();
        ctrl.cacheKey = nextCacheKey;
      }
      const lazy = cfg.lazyTranslate !== false;
      const batchSize = Math.max(1, Math.min(40, Number(cfg.batchSize) || 24));
      const concurrency = Math.max(1, Math.min(16, Number(cfg.concurrency) || 8));
      const minChars = Math.max(0, Math.min(4000, Number(cfg.minCharsPerBatch) || 600));
      const maxChars = Math.max(1500, Math.min(20000, Number(cfg.maxCharsPerBatch) || 9000));
      const hardMaxItems = Math.min(120, batchSize * 4);

      const items = await collectTranslatableItems(cfg, targetLang, Math.min(PARAGRAPH_SPLIT_CHARS, maxChars), myGen);
      if (!items || myGen !== ctrl.gen) return;
      if (!items.length) {
        resetState();
        removeStyle();
        notify();
        if (!IS_TOP) return;
        toast(t('toastNoText'), 1500);
        return;
      }

      // 构建去重单元
      const unitByText = new Map();
      const pendingBars = [];
      let fatalFailed = false;
      let partialToastShown = false;

      for (const it of items) {
        it.mounted = false;
        it.finalText = null;
        it.placeholder = null;
        it.node = null;
        it.enqueued = false;
        it.counted = false;
        it.failed = false;
        it.units = [];
        if (ctrl.cache.has(it.text)) {
          it.finalText = ctrl.cache.get(it.text);
          it.counted = true;
          ctrl.total++;
          ctrl.done++;
          continue;
        }
        const pieces = it.pieces || null;
        if (pieces) it.pieceResults = new Array(pieces.length).fill(null);
        const texts = pieces || [it.text];
        for (let idx = 0; idx < texts.length; idx++) {
          const txt = texts[idx];
          let u = unitByText.get(txt);
          if (!u) {
            u = { text: txt, targets: [], queued: false, done: false };
            unitByText.set(txt, u);
          }
          u.targets.push({ item: it, pieceIndex: pieces ? idx : null });
          it.units.push(u);
        }
      }

      let ready = [];
      ctrl.ready = ready;
      let inflight = 0;

      const cleanupItemPlaceholder = (it) => {
        if (it.placeholder && it.placeholder.parentNode) it.placeholder.remove();
        it.placeholder = null;
      };

      const finishItem = (it, tr) => {
        if (it.finalText != null) return;
        it.finalText = tr;
        if (!it.counted) {
          it.counted = true;
          ctrl.total++;
        }
        if (it.mounted) {
          if (tr.trim() === it.text.trim()) {
            cleanupItemPlaceholder(it);
          } else {
            const node = makeTranslationNode(it.el, tr, it.mode, it);
            it.node = node;
            if (it.placeholder && it.placeholder.parentNode) it.placeholder.replaceWith(node);
            else insertTranslation(it.el, node, it.mode, it);
          }
          it.placeholder = null;
          if (it.bar) pendingBars.push(it.bar);
        }
        ctrl.done++;
      };

      const applyUnitResult = (unit, tr) => {
        unit.done = true;
        ctrl.cache.set(unit.text, tr);
        for (const { item: it, pieceIndex } of unit.targets) {
          if (pieceIndex != null) {
            it.pieceResults[pieceIndex] = tr;
            if (it.pieceResults.every((x) => x != null)) {
              const joined = it.pieceResults.join(' ');
              ctrl.cache.set(it.text, joined);
              finishItem(it, joined);
            }
          } else {
            finishItem(it, tr);
          }
        }
      };

      const onQueueIdle = () => {
        if (myGen !== ctrl.gen) return;
        ctrl.queueActive = false;
        // 移除已请求但无译文的 loading 占位
        for (const it of items) {
          if (it.enqueued && it.finalText == null && it.placeholder) cleanupItemPlaceholder(it);
        }
        const hasNodes = !!document.querySelector('.mini-translate-block');
        const stillWatching = !!(lazy && ctrl.mountRun && !ctrl.mountRun.stopped && ctrl.mountRun.waiting > 0 && !fatalFailed);
        if (!stillWatching && items.every((it) => it.finalText != null || it.failed)) {
          stopMountRun(ctrl.mountRun);
          ctrl.mountRun = null;
        }
        ctrl.phase = (hasNodes || stillWatching) ? 'done' : 'idle';
        if (!hasNodes && !stillWatching) removeStyle();
        if (!fatalFailed && !partialToastShown) hideToast();
        notify();
      };

      const takeBatch = () => {
        const batch = [];
        let chars = 0;
        while (ready.length) {
          const u = ready[0];
          // 跳过所有目标元素都已脱离 DOM 的单元
          if (u.done || u.targets.every((tg) => !tg.item.el.isConnected)) {
            ready.shift();
            continue;
          }
          const len = u.text.length;
          if (batch.length) {
            const full = batch.length >= batchSize && chars >= minChars;
            const overflow = chars + len > maxChars;
            const tooMany = batch.length >= hardMaxItems;
            if (full || overflow || tooMany) break;
          }
          ready.shift();
          batch.push(u);
          chars += len;
        }
        return batch;
      };

      const sendWithReconnect = async (texts) => {
        let resp = await request(texts, targetLang);
        if (resp && resp.disconnected && myGen === ctrl.gen && !fatalFailed) {
          resp = await request(texts, targetLang);
        }
        return resp;
      };

      const pump = () => {
        if (myGen !== ctrl.gen || fatalFailed) return;
        while (inflight < concurrency && ready.length) {
          const batch = takeBatch();
          if (!batch.length) break;
          inflight++;
          ctrl.queueActive = true;
          if (ctrl.phase !== 'translating') {
            ctrl.phase = 'translating';
            notify();
          }
          const texts = batch.map((u) => u.text);
          sendWithReconnect(texts).then((resp) => {
            if (myGen !== ctrl.gen) return;
            inflight--;
            if (resp && resp.aborted) {
              if (inflight === 0 && !ready.length) onQueueIdle();
              return;
            }
            if (!resp || !resp.ok) {
              const errMsg = (resp && resp.error) || '未知错误';
              if (resp && resp.fatal) {
                fatalFailed = true;
                ready.length = 0;
                closePort();
                document.querySelectorAll('[data-mini-translate-loading]').forEach((n) => n.remove());
                for (const it of items) {
                  if (it.placeholder) it.placeholder = null;
                }
                toast(resp.invalidated ? t('toastReloaded') : (t('toastFailed') + errMsg), 4000);
                onQueueIdle();
                return;
              }
              // 非致命失败：仅清理本批对应占位，不写缓存，下次可重译
              for (const u of batch) {
                u.queued = false;
                for (const tg of u.targets) {
                  tg.item.failed = true;
                  if (tg.item.finalText == null) cleanupItemPlaceholder(tg.item);
                }
              }
              if (!partialToastShown) {
                partialToastShown = true;
                toast(t('toastPartial') + errMsg, 4000);
              }
            } else {
              const translations = resp.translations || [];
              for (let i = 0; i < batch.length; i++) {
                const tr = translations[i];
                if (typeof tr !== 'string') continue;
                applyUnitResult(batch[i], tr);
              }
            }
            fixFlexBars(pendingBars.splice(0));
            notify();
            if (ready.length && !fatalFailed) pump();
            else if (inflight === 0) onQueueIdle();
          });
        }
        if (inflight === 0 && !ready.length) onQueueIdle();
      };

      const schedulePump = () => {
        if (ctrl.pumpTimer || myGen !== ctrl.gen || fatalFailed) return;
        ctrl.pumpTimer = setTimeout(() => {
          ctrl.pumpTimer = 0;
          pump();
        }, 0);
      };

      const queueItem = (it) => {
        if (myGen !== ctrl.gen || fatalFailed) return;
        if (it.finalText != null || it.enqueued) return;
        it.enqueued = true;
        if (!it.counted) {
          it.counted = true;
          ctrl.total++;
        }
        let added = false;
        for (const u of it.units) {
          if (u.queued || u.done) continue;
          u.queued = true;
          ready.push(u);
          added = true;
        }
        if (added) {
          ctrl.queueActive = true;
          ctrl.phase = 'translating';
          schedulePump();
        }
        notify();
      };

      const mountItem = (it) => {
        if (it.mounted) return;
        if (!it.el.isConnected) {
          it.mounted = true;
          return;
        }
        it.mounted = true;
        if (it.finalText != null) {
          if (it.finalText.trim() !== it.text.trim()) {
            it.node = makeTranslationNode(it.el, it.finalText, it.mode, it);
            insertTranslation(it.el, it.node, it.mode, it);
            if (it.bar) pendingBars.push(it.bar);
          }
          return;
        }
        if (fatalFailed || it.failed || myGen !== ctrl.gen) return;
        it.placeholder = makeLoadingNode(it.el, it.mode, it);
        it.node = it.placeholder;
        insertTranslation(it.el, it.placeholder, it.mode, it);
      };

      let pendingFix = [];
      const onMountedBatch = (mountedNow) => {
        for (const it of mountedNow) pendingFix.push(it);
      };
      const onMountIdle = () => {
        if (myGen !== ctrl.gen) return;
        const batch = pendingFix;
        pendingFix = [];
        if (batch.length) fixAfterOverflow(batch);
        if (pendingBars.length) fixFlexBars(pendingBars.splice(0));
      };

      if (lazy) {
        startMountRun(items, mountItem, onMountedBatch, onMountIdle, queueItem);
      } else {
        const vh = window.innerHeight || 800;
        const dist = (it) => {
          const r = it.el.getBoundingClientRect();
          if (r.bottom < 0) return -r.bottom;
          if (r.top > vh) return r.top - vh;
          return 0;
        };
        const ordered = items.slice().sort((a, b) => dist(a) - dist(b));
        for (const it of ordered) queueItem(it);
        startMountRun(items, mountItem, onMountedBatch, onMountIdle, null);
      }

      notify();
      // 若所有段落都已命中缓存，直接收尾
      if (inflight === 0 && !ready.length && !ctrl.pumpTimer) {
        onQueueIdle();
      }
    } catch (e) {
      if (myGen !== ctrl.gen) return;
      stopMountRun(ctrl.mountRun);
      ctrl.mountRun = null;
      document.querySelectorAll('[data-mini-translate-loading]').forEach((n) => n.remove());
      const hasNodes = !!document.querySelector('.mini-translate-block');
      ctrl.phase = hasNodes ? 'done' : 'idle';
      if (!hasNodes) removeStyle();
      hideToast();
      notify();
      toast(t('toastFailed') + (e && e.message ? e.message : String(e)), 3000);
    }
  }

  // ============ 5. 译文块样式（按需注入，还原时移除） ============

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .mini-translate-block {
        margin: 0.25em 0 0.55em 0 !important;
        padding: 0 !important;
        color: inherit !important;
        font: inherit !important;
        line-height: 1.6 !important;
        opacity: 0.92;
        border-left: 2px solid rgba(10,132,255,0.5) !important;
        padding-left: 0.55em !important;
        white-space: pre-wrap;
      }
      .mini-translate-block.mini-translate-inline {
        display: inline !important;
        margin: 0 0 0 0.4em !important;
        padding: 0 0 0 0.4em !important;
        border-left: 2px solid rgba(10,132,255,0.45) !important;
        white-space: nowrap !important;
        font-size: 0.8em !important;
        line-height: 1 !important;
        vertical-align: baseline !important;
        opacity: 0.85;
      }
      .mini-translate-block.mini-translate-inline.mt-wrap {
        white-space: normal !important;
        overflow-wrap: anywhere;
      }
      .mini-translate-block.mini-translate-inline.mt-after {
        min-width: 0 !important;
        max-width: 100%;
        overflow: hidden !important;
        text-overflow: ellipsis;
        flex: 0 1 auto;
      }
      .mini-translate-block.mini-translate-loading {
        display: flex; align-items: center; gap: 6px; opacity: 1; font-style: normal;
        min-height: 1.2em;
        padding: 0 !important;
        border: none !important;
        background: transparent !important;
        box-shadow: none !important;
      }
      .mini-translate-block .mt-spinner {
        width: 12px; height: 12px; flex: none; border-radius: 50%;
        border: 2px solid rgba(10,132,255,0.2); border-top-color: #0a84ff;
        animation: mt-block-spin 0.8s linear infinite; display: inline-block;
      }
      .mini-translate-block.mini-translate-inline.mini-translate-loading {
        display: inline !important;
        min-height: 0 !important;
        padding: 0 0 0 0.4em !important;
        margin: 0 0 0 0.4em !important;
        border: none !important;
        border-left: 2px solid rgba(10,132,255,0.45) !important;
        border-radius: 0 !important;
        background: transparent !important;
        box-shadow: none !important;
        -webkit-backdrop-filter: none !important; backdrop-filter: none !important;
        line-height: 1 !important;
        font-size: 0.8em !important;
        white-space: nowrap !important;
        vertical-align: baseline !important;
        width: auto !important;
      }
      .mini-translate-block.mini-translate-inline.mini-translate-loading .mt-spinner {
        width: 0.85em; height: 0.85em; border-width: 1.5px; vertical-align: -1px; margin: 0;
      }
      @keyframes mt-block-spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) {
        .mini-translate-block .mt-spinner { animation: none; }
      }
    `;
    document.documentElement.appendChild(style);
  }

  function removeStyle() {
    const el = document.getElementById(STYLE_ID);
    if (el) el.remove();
  }

  // 子框架独立监听顶层转发的翻译 / 还原指令
  if (!IS_TOP) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg && msg.type === 'subframeAction') {
        if (msg.action === 'remove') {
          if (ctrl.phase !== 'idle' || document.querySelector('.mini-translate-block')) restoreTranslation();
        } else if (msg.action === 'translate') {
          const bodyText = document.body ? (document.body.innerText || '').trim() : '';
          if (effectivePhase() === 'idle' && bodyText.length >= 80) startTranslation();
        }
        sendResponse({ ok: true });
      }
      return false;
    });
  }

  window.__mtEngine = {
    start: startTranslation,
    restore: restoreTranslation,
    getState: () => ({ phase: effectivePhase(), done: ctrl.done, total: ctrl.total }),
  };
})();
