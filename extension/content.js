/* Content script for LocalTranslate MV2 — DOM extraction, inline tag preservation, bilingual & replace rendering */
(function () {
  'use strict';

  if (globalThis.__localTranslateInitialized) return;
  globalThis.__localTranslateInitialized = true;

  const { loadConfig, estimateTokenCount, sendRuntimeMessage, ext } = globalThis.LocalTranslateShared;

  const BLOCK_TAGS = new Set([
    'P',
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'LI',
    'BLOCKQUOTE',
    'TD',
    'TH',
    'FIGCAPTION',
    'DT',
    'DD',
    'SUMMARY',
    'CAPTION'
  ]);

  const ATOMIC_INLINE_TAGS = new Set(['CODE', 'KBD', 'SAMP', 'VAR', 'IMG', 'SVG', 'BR', 'HR']);
  const WRAPPER_INLINE_TAGS = new Set(['A', 'STRONG', 'B', 'EM', 'I', 'U', 'MARK', 'SPAN', 'SMALL', 'SUP', 'SUB']);

  const state = {
    status: 'idle', // 'idle' | 'translating' | 'translated' | 'error'
    viewMode: 'replace', // 'replace' | 'bilingual' | 'original'
    detectedLang: 'en_US',
    sourceLang: 'auto',
    targetLang: 'zh_CN',
    doneBlocks: 0,
    totalBlocks: 0,
    errorMessage: '',
    runToken: 0,
    records: new Map(), // id -> { element, originalNodes, translatedText, placeholders }
    nextId: 1
  };

  let infobarHost = null;
  let infobarShadow = null;
  let selectionHost = null;

  function detectPageLanguage() {
    const htmlLang = (document.documentElement.getAttribute('lang') || '').trim().toLowerCase();
    if (htmlLang) {
      if (htmlLang.startsWith('zh-tw') || htmlLang.startsWith('zh-hk') || htmlLang.includes('hant')) return 'zh_TW';
      if (htmlLang.startsWith('zh')) return 'zh_CN';
      if (htmlLang.startsWith('en-gb')) return 'en_GB';
      if (htmlLang.startsWith('en')) return 'en_US';
      if (htmlLang.startsWith('ja')) return 'ja_JP';
      if (htmlLang.startsWith('ko')) return 'ko_KR';
      if (htmlLang.startsWith('fr')) return 'fr_FR';
      if (htmlLang.startsWith('de')) return 'de_DE';
      if (htmlLang.startsWith('es')) return 'es_ES';
      if (htmlLang.startsWith('ru')) return 'ru_RU';
    }
    const sample = (document.body ? document.body.innerText : '').slice(0, 800);
    if (/[\u3040-\u309f\u30a0-\u30ff]/.test(sample)) return 'ja_JP';
    if (/[\uac00-\ud7af]/.test(sample)) return 'ko_KR';
    if (/[\u0400-\u04ff]/.test(sample)) return 'ru_RU';
    if (/[äöüßÄÖÜ]/.test(sample)) return 'de_DE';
    if (/[éèêëàâçùûîïœ]/i.test(sample)) return 'fr_FR';
    if (/[\u4e00-\u9fff]/.test(sample)) return 'zh_CN';
    return 'en_US';
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function hasBlockChild(el) {
    for (const child of el.children) {
      if (BLOCK_TAGS.has(child.tagName) || ['DIV', 'SECTION', 'ARTICLE', 'UL', 'OL', 'TABLE', 'HEADER', 'FOOTER'].includes(child.tagName)) {
        return true;
      }
      if (hasBlockChild(child)) return true;
    }
    return false;
  }

  function shouldExclude(el, excludeSelector) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return true;
    if (el.closest('#local-translate-infobar-host, #local-translate-selection-host, .lt-bilingual-block')) {
      return true;
    }
    if (excludeSelector) {
      try {
        if (el.matches(excludeSelector) || el.closest(excludeSelector)) {
          return true;
        }
      } catch (_) {}
    }
    return false;
  }

  function serializeBlockWithPlaceholders(el) {
    const placeholders = new Map();
    let atomCounter = 0;
    let wrapCounter = 0;

    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.nodeValue || '';
      }
      if (node.nodeType !== Node.ELEMENT_NODE) {
        return '';
      }
      if (node.classList && node.classList.contains('lt-bilingual-block')) {
        return '';
      }
      const tag = node.tagName;
      if (ATOMIC_INLINE_TAGS.has(tag)) {
        const token = `[[ATOM_${atomCounter++}]]`;
        placeholders.set(token, { type: 'atom', node: node.cloneNode(true) });
        return token;
      }
      if (WRAPPER_INLINE_TAGS.has(tag)) {
        const inner = Array.from(node.childNodes).map(walk).join('');
        if (!inner.trim()) return inner;
        const idx = wrapCounter++;
        const openToken = `[[${idx}]]`;
        const closeToken = `[[/${idx}]]`;
        placeholders.set(String(idx), { type: 'wrap', tag, template: node.cloneNode(false) });
        return `${openToken}${inner}${closeToken}`;
      }
      return Array.from(node.childNodes).map(walk).join('');
    }

    const rawText = Array.from(el.childNodes).map(walk).join('');
    const normalized = rawText.replace(/\s+/g, ' ').trim();
    return { text: normalized, placeholders };
  }

  function buildFragmentFromTranslation(translatedText, placeholders) {
    const frag = document.createDocumentFragment();
    const tokenRegex = /(\[\[ATOM_\d+\]\]|\[\[\d+\]\]|\[\[\/\d+\]\])/g;
    const parts = translatedText.split(tokenRegex);
    const stack = [frag];

    for (const part of parts) {
      if (!part) continue;
      if (/^\[\[ATOM_\d+\]\]$/.test(part)) {
        const entry = placeholders.get(part);
        if (entry && entry.node) {
          stack[stack.length - 1].appendChild(entry.node.cloneNode(true));
        }
        continue;
      }
      const openMatch = part.match(/^\[\[(\d+)\]\]$/);
      if (openMatch) {
        const entry = placeholders.get(openMatch[1]);
        if (entry && entry.template) {
          const clone = entry.template.cloneNode(false);
          stack[stack.length - 1].appendChild(clone);
          stack.push(clone);
        }
        continue;
      }
      const closeMatch = part.match(/^\[\[\/(\d+)\]\]$/);
      if (closeMatch) {
        if (stack.length > 1) {
          stack.pop();
        }
        continue;
      }
      stack[stack.length - 1].appendChild(document.createTextNode(part));
    }

    return frag;
  }

  function isMeaningfulText(text) {
    if (!text || text.length < 3) return false;
    const withoutTokens = text.replace(/\[\[ATOM_\d+\]\]|\[\[\/?\d+\]\]/g, '').trim();
    if (withoutTokens.length < 2) return false;
    if (/^[\d\s.,:%$€£¥+\-/*=()[\]{}|\\<>@#!?~`'"]+$/.test(withoutTokens)) return false;
    if (/^https?:\/\/\S+$/i.test(withoutTokens)) return false;
    return true;
  }

  function collectTranslatableBlocks(excludeSelector) {
    const candidates = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        if (shouldExclude(node, excludeSelector)) {
          return NodeFilter.FILTER_REJECT;
        }
        if (BLOCK_TAGS.has(node.tagName)) {
          return NodeFilter.FILTER_ACCEPT;
        }
        if ((node.tagName === 'DIV' || node.tagName === 'SPAN') && !hasBlockChild(node)) {
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_SKIP;
      }
    });

    let current;
    while ((current = walker.nextNode())) {
      if (!isElementVisible(current)) continue;
      if (current.dataset.ltId && state.records.has(Number(current.dataset.ltId))) {
        candidates.push(Number(current.dataset.ltId));
        continue;
      }
      // Avoid nested block duplication
      if (current.parentElement && current.parentElement.closest('[data-lt-id]')) {
        continue;
      }
      const { text, placeholders } = serializeBlockWithPlaceholders(current);
      if (!isMeaningfulText(text)) continue;

      const id = state.nextId++;
      current.dataset.ltId = String(id);
      const originalNodes = Array.from(current.childNodes)
        .filter((n) => !(n.nodeType === Node.ELEMENT_NODE && n.classList.contains('lt-bilingual-block')))
        .map((n) => n.cloneNode(true));

      state.records.set(id, {
        id,
        element: current,
        sourceText: text,
        placeholders,
        originalNodes,
        translatedText: null
      });
      candidates.push(id);
    }

    // Sort viewport-visible elements first
    const vh = window.innerHeight || 900;
    candidates.sort((aId, bId) => {
      const aRect = state.records.get(aId).element.getBoundingClientRect();
      const bRect = state.records.get(bId).element.getBoundingClientRect();
      const aInView = aRect.bottom >= 0 && aRect.top <= vh * 1.25;
      const bInView = bRect.bottom >= 0 && bRect.top <= vh * 1.25;
      if (aInView !== bInView) return aInView ? -1 : 1;
      return aRect.top - bRect.top;
    });

    return candidates;
  }

  function applyBlockRender(record, mode) {
    const el = record.element;
    if (!el || !el.isConnected) return;

    // Remove existing bilingual child if present
    const existingBilingual = el.querySelector(':scope > .lt-bilingual-block');
    if (existingBilingual) existingBilingual.remove();

    if (mode === 'original' || !record.translatedText) {
      el.innerHTML = '';
      for (const n of record.originalNodes) {
        el.appendChild(n.cloneNode(true));
      }
      el.removeAttribute('data-lt-mode');
      return;
    }

    if (mode === 'replace') {
      el.innerHTML = '';
      el.appendChild(buildFragmentFromTranslation(record.translatedText, record.placeholders));
      el.setAttribute('data-lt-mode', 'replace');
      return;
    }

    if (mode === 'bilingual') {
      el.innerHTML = '';
      for (const n of record.originalNodes) {
        el.appendChild(n.cloneNode(true));
      }
      const isInlineHost = el.tagName === 'SPAN' || el.tagName === 'A' || el.tagName === 'LABEL';
      const wrapper = document.createElement(isInlineHost ? 'span' : 'div');
      wrapper.className = 'lt-bilingual-block';
      wrapper.appendChild(buildFragmentFromTranslation(record.translatedText, record.placeholders));
      el.appendChild(wrapper);
      el.setAttribute('data-lt-mode', 'bilingual');
    }
  }

  function applyModeToAll(mode) {
    state.viewMode = mode;
    for (const record of state.records.values()) {
      if (record.translatedText) {
        applyBlockRender(record, mode);
      }
    }
    if (mode === 'original' || state.records.size === 0) {
      state.status = 'idle';
      notifyBadge('idle', '');
    } else {
      state.status = 'translated';
      notifyBadge('translated', '译');
    }
    notifyProgress();
  }

  function createBatches(recordIds, batchCharLimit, maxInputTokens) {
    const limit = Math.max(200, batchCharLimit || 3072);
    const tokenLimit = Math.max(256, (maxInputTokens || 8192) - 350);
    const batches = [];
    let current = [];
    let chars = 0;
    let tokens = 0;

    for (const id of recordIds) {
      const rec = state.records.get(id);
      if (!rec || rec.translatedText) continue;
      const segTokens = estimateTokenCount(rec.sourceText) + 12;
      if (current.length > 0 && (chars + rec.sourceText.length > limit || tokens + segTokens > tokenLimit)) {
        batches.push(current);
        current = [];
        chars = 0;
        tokens = 0;
      }
      current.push(rec);
      chars += rec.sourceText.length;
      tokens += segTokens;
    }

    if (current.length > 0) {
      batches.push(current);
    }
    return batches;
  }

  function formatBatchPrompt(batch) {
    if (batch.length === 1) return batch[0].sourceText;
    return batch.map((rec, idx) => `[SEG ${idx}]\n${rec.sourceText}`).join('\n\n');
  }

  function parseBatchReply(rawReply, batch) {
    const cleaned = String(rawReply || '').trim();
    const output = new Map();

    if (batch.length === 1) {
      const single = cleaned.replace(/^\[SEG\s+0\]\s*\n?/i, '').trim();
      output.set(batch[0].id, single || batch[0].sourceText);
      return output;
    }

    const regex = /\[SEG\s+(\d+)\]\s*\n?/gi;
    const hits = [];
    let m;
    while ((m = regex.exec(cleaned)) !== null) {
      hits.push({ idx: Number(m[1]), start: m.index, contentStart: m.index + m[0].length });
    }

    if (hits.length > 0) {
      for (let i = 0; i < hits.length; i++) {
        const cur = hits[i];
        const next = hits[i + 1];
        const text = cleaned.slice(cur.contentStart, next ? next.start : cleaned.length).trim();
        if (batch[cur.idx] && text) {
          output.set(batch[cur.idx].id, text);
        }
      }
    } else {
      const parts = cleaned.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
      batch.forEach((rec, idx) => {
        output.set(rec.id, parts[idx] || rec.sourceText);
      });
    }

    return output;
  }

  function translateViaPort({ text, targetLang, sourceLang, requestId }) {
    if (!ext || !ext.runtime || typeof ext.runtime.connect !== 'function') {
      return sendRuntimeMessage({
        type: 'LT_LLM_TRANSLATE',
        text,
        targetLang,
        sourceLang,
        requestId
      });
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      let port;
      try {
        port = ext.runtime.connect({ name: 'atl-translate' });
      } catch (err) {
        reject(err);
        return;
      }

      const cleanup = () => {
        try {
          port.disconnect();
        } catch (_) {}
      };

      port.onMessage.addListener((msg) => {
        if (!msg) return;
        if (msg.type === 'LT_PORT_PING') {
          return;
        }
        if (msg.type === 'LT_LLM_RESULT' && msg.requestId === requestId) {
          settled = true;
          cleanup();
          resolve({ ok: Boolean(msg.ok), text: msg.text, error: msg.error });
        }
      });

      port.onDisconnect.addListener(() => {
        if (!settled) {
          settled = true;
          const err = ext.runtime && ext.runtime.lastError;
          reject(new Error((err && err.message) || '与扩展后台的连接提前断开'));
        }
      });

      try {
        port.postMessage({
          type: 'LT_LLM_TRANSLATE',
          requestId,
          text,
          targetLang,
          sourceLang
        });
      } catch (err) {
        settled = true;
        cleanup();
        reject(err);
      }
    });
  }

  function notifyBadge(status, text) {
    sendRuntimeMessage({ type: 'LT_UPDATE_BADGE', status, text }).catch(() => {});
  }

  function notifyProgress() {
    renderInfobar();
    sendRuntimeMessage({
      type: 'LT_PROGRESS_BROADCAST',
      state: getPublicState()
    }).catch(() => {});
  }

  function getPublicState() {
    return {
      status: state.status,
      viewMode: state.viewMode,
      detectedLang: state.detectedLang,
      sourceLang: state.sourceLang,
      targetLang: state.targetLang,
      doneBlocks: state.doneBlocks,
      totalBlocks: state.totalBlocks,
      errorMessage: state.errorMessage,
      hostname: window.location.hostname
    };
  }

  async function startTranslation({ sourceLang, targetLang, displayMode } = {}) {
    const config = await loadConfig();
    const token = ++state.runToken;

    state.sourceLang = sourceLang || config.sourceLang || 'auto';
    state.targetLang = targetLang || config.targetLang || 'zh_CN';
    state.viewMode = displayMode || config.displayMode || 'replace';
    state.detectedLang = detectPageLanguage();
    state.errorMessage = '';

    const ids = collectTranslatableBlocks(config.excludeSelectors);
    const pendingIds = ids.filter((id) => !state.records.get(id).translatedText);

    if (pendingIds.length === 0) {
      applyModeToAll(state.viewMode);
      return getPublicState();
    }

    state.status = 'translating';
    state.doneBlocks = ids.length - pendingIds.length;
    state.totalBlocks = ids.length;
    notifyBadge('translating', '...');
    notifyProgress();

    const batches = createBatches(pendingIds, config.batchCharLimit, config.maxInputTokens);
    const concurrency = Math.max(1, Math.min(6, Number(config.concurrency || 2)));
    let nextBatchIdx = 0;

    async function worker() {
      while (nextBatchIdx < batches.length) {
        if (state.runToken !== token) return;
        const batch = batches[nextBatchIdx++];
        const promptText = formatBatchPrompt(batch);
        const resp = await translateViaPort({
          text: promptText,
          targetLang: state.targetLang,
          sourceLang: state.sourceLang === 'auto' ? state.detectedLang : state.sourceLang,
          requestId: `${token}-${nextBatchIdx}`
        });

        if (state.runToken !== token) return;
        if (!resp || !resp.ok) {
          throw new Error((resp && resp.error) || '翻译请求失败');
        }

        const parsedMap = parseBatchReply(resp.text, batch);
        for (const rec of batch) {
          rec.translatedText = parsedMap.get(rec.id) || rec.sourceText;
          applyBlockRender(rec, state.viewMode);
          state.doneBlocks++;
        }
        notifyProgress();
      }
    }

    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, batches.length) }, () => worker()));
      if (state.runToken === token) {
        state.status = 'translated';
        notifyBadge('translated', '译');
        notifyProgress();
      }
    } catch (err) {
      if (state.runToken === token) {
        state.status = 'error';
        state.errorMessage = err && err.message ? err.message : String(err);
        notifyBadge('error', '!');
        notifyProgress();
      }
    }

    return getPublicState();
  }

  function cancelTranslation() {
    state.runToken++;
    sendRuntimeMessage({ type: 'LT_ABORT_TAB' }).catch(() => {});
    state.status = state.doneBlocks > 0 ? 'translated' : 'idle';
    notifyBadge(state.status === 'translated' ? 'translated' : 'idle', state.status === 'translated' ? '译' : '');
    notifyProgress();
  }

  function ensureInfobar() {
    if (infobarHost) return;
    infobarHost = document.createElement('div');
    infobarHost.id = 'local-translate-infobar-host';
    infobarShadow = infobarHost.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(infobarHost);
  }

  function removeInfobar() {
    if (infobarHost) {
      infobarHost.remove();
      infobarHost = null;
      infobarShadow = null;
    }
  }

  async function renderInfobar() {
    const config = await loadConfig();
    if (!config.showInfobar || (state.status === 'idle' && state.records.size === 0)) {
      removeInfobar();
      return;
    }
    if (state.status === 'idle' && state.viewMode === 'original') {
      removeInfobar();
      return;
    }

    ensureInfobar();
    const pct = state.totalBlocks > 0 ? Math.round((state.doneBlocks / state.totalBlocks) * 100) : 0;
    const isDark =
      config.theme === 'dark' ||
      (config.theme !== 'light' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);

    infobarShadow.innerHTML = `
      <style>
        :host { all: initial; }
        .bar {
          position: fixed;
          top: 14px;
          right: 16px;
          z-index: 2147483647;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
          font-size: 13px;
          color: ${isDark ? '#f8fafc' : '#0f172a'};
          background: ${isDark ? 'rgba(30, 41, 59, 0.96)' : 'rgba(255, 255, 255, 0.96)'};
          backdrop-filter: blur(10px);
          border: 1px solid ${isDark ? '#475569' : '#cbd5e1'};
          border-radius: 10px;
          box-shadow: 0 8px 24px rgba(15, 23, 42, 0.22);
          padding: 8px 12px;
          display: flex;
          align-items: center;
          gap: 10px;
          max-width: 440px;
        }
        .status {
          font-weight: 600;
          white-space: nowrap;
          font-variant-numeric: tabular-nums;
        }
        .err { color: ${isDark ? '#fca5a5' : '#dc2626'}; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .seg {
          display: inline-flex;
          background: ${isDark ? '#0f172a' : '#f1f5f9'};
          border-radius: 7px;
          padding: 2px;
          gap: 2px;
        }
        button {
          border: none;
          background: transparent;
          font: inherit;
          font-size: 12px;
          font-weight: 500;
          padding: 4px 8px;
          border-radius: 5px;
          cursor: pointer;
          color: ${isDark ? '#cbd5e1' : '#475569'};
          white-space: nowrap;
        }
        button.active {
          background: ${isDark ? '#2563eb' : '#ffffff'};
          color: ${isDark ? '#ffffff' : '#1d4ed8'};
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
        }
        button.cancel {
          background: ${isDark ? '#7f1d1d' : '#fee2e2'};
          color: ${isDark ? '#fecaca' : '#b91c1c'};
        }
        button.close {
          padding: 2px 6px;
          color: ${isDark ? '#94a3b8' : '#64748b'};
        }
      </style>
      <div class="bar" role="region" aria-label="网页翻译控制栏">
        ${
          state.status === 'translating'
            ? `<span class="status">翻译中 ${state.doneBlocks}/${state.totalBlocks} (${pct}%)</span>
               <button class="cancel" data-action="cancel">停止</button>`
            : state.status === 'error'
              ? `<span class="err" title="${escapeHtml(state.errorMessage)}">翻译出错: ${escapeHtml(state.errorMessage)}</span>
                 <button data-action="retry">重试</button>`
              : `<span class="status">已翻译</span>
                 <div class="seg">
                   <button class="${state.viewMode === 'replace' ? 'active' : ''}" data-mode="replace">译文</button>
                   <button class="${state.viewMode === 'bilingual' ? 'active' : ''}" data-mode="bilingual">双语</button>
                   <button class="${state.viewMode === 'original' ? 'active' : ''}" data-mode="original">原文</button>
                 </div>`
        }
        <button class="close" data-action="close" title="关闭悬浮栏">×</button>
      </div>
    `;

    infobarShadow.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyModeToAll(btn.getAttribute('data-mode'));
      });
    });

    const cancelBtn = infobarShadow.querySelector('[data-action="cancel"]');
    if (cancelBtn) cancelBtn.addEventListener('click', cancelTranslation);

    const retryBtn = infobarShadow.querySelector('[data-action="retry"]');
    if (retryBtn) retryBtn.addEventListener('click', () => startTranslation());

    const closeBtn = infobarShadow.querySelector('[data-action="close"]');
    if (closeBtn) closeBtn.addEventListener('click', removeInfobar);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function translateSelectionPopup(selectedText) {
    if (!selectedText || !selectedText.trim()) return;
    if (selectionHost) selectionHost.remove();

    selectionHost = document.createElement('div');
    selectionHost.id = 'local-translate-selection-host';
    const shadow = selectionHost.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(selectionHost);

    const renderBox = (bodyText, isError) => {
      shadow.innerHTML = `
        <style>
          :host { all: initial; }
          .card {
            position: fixed;
            bottom: 20px;
            right: 20px;
            z-index: 2147483647;
            width: 340px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
            background: #ffffff;
            color: #0f172a;
            border: 1px solid #cbd5e1;
            border-radius: 12px;
            box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
            padding: 12px 14px;
            font-size: 13px;
            line-height: 1.55;
          }
          .head {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 8px;
            font-weight: 600;
            font-size: 12px;
            color: #475569;
          }
          .close {
            border: none;
            background: transparent;
            cursor: pointer;
            font-size: 16px;
            color: #64748b;
          }
          .body { white-space: pre-wrap; color: ${isError ? '#dc2626' : '#0f172a'}; }
        </style>
        <div class="card">
          <div class="head">
            <span>划词翻译结果</span>
            <button class="close" id="lt-sel-close">×</button>
          </div>
          <div class="body">${escapeHtml(bodyText)}</div>
        </div>
      `;
      shadow.getElementById('lt-sel-close').addEventListener('click', () => {
        selectionHost.remove();
        selectionHost = null;
      });
    };

    renderBox('正在请求本地大模型翻译...', false);
    try {
      const config = await loadConfig();
      const resp = await translateViaPort({
        text: selectedText,
        targetLang: config.targetLang,
        sourceLang: 'auto',
        requestId: `sel-${Date.now()}`
      });
      if (!resp || !resp.ok) throw new Error((resp && resp.error) || '翻译失败');
      renderBox(resp.text, false);
    } catch (err) {
      renderBox(err.message || String(err), true);
    }
  }

  // Listen to commands from popup & background
  ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;

    if (message.type === 'LT_GET_STATE') {
      state.detectedLang = detectPageLanguage();
      sendResponse(getPublicState());
      return false;
    }

    if (message.type === 'LT_START_TRANSLATE') {
      // Reply immediately so closing the popup never breaks an active translation
      state.status = 'translating';
      state.errorMessage = '';
      sendResponse(getPublicState());
      startTranslation(message);
      return false;
    }

    if (message.type === 'LT_SET_MODE') {
      applyModeToAll(message.mode);
      sendResponse(getPublicState());
      return false;
    }

    if (message.type === 'LT_CANCEL_TRANSLATE') {
      cancelTranslation();
      sendResponse(getPublicState());
      return false;
    }

    if (message.type === 'LT_TOGGLE_PAGE') {
      if (state.status === 'translating') {
        cancelTranslation();
      } else if (state.status === 'translated' && state.viewMode !== 'original') {
        applyModeToAll('original');
      } else {
        startTranslation();
      }
      sendResponse(getPublicState());
      return false;
    }

    if (message.type === 'LT_TRANSLATE_SELECTION') {
      translateSelectionPopup(message.text);
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  // Check auto-translate preferences on page load
  (async function checkAutoTranslate() {
    try {
      const config = await loadConfig();
      const host = window.location.hostname;
      if (!host) return;
      if ((config.neverTranslateDomains || []).includes(host)) return;

      const detected = detectPageLanguage();
      state.detectedLang = detected;
      const shouldAlwaysDomain = (config.alwaysTranslateDomains || []).includes(host);
      const shouldAlwaysLang =
        (config.alwaysTranslateLangs || []).includes(detected) && detected !== config.targetLang;

      if (shouldAlwaysDomain || shouldAlwaysLang) {
        startTranslation({ displayMode: config.displayMode });
      }
    } catch (_) {}
  })();
})();
