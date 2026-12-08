/* Content script for AutoTranslationLLM MV2 — safe DOM extraction, layout preservation, inline tag preservation & rendering */
(function () {
  'use strict';

  if (globalThis.__localTranslateInitialized) return;
  globalThis.__localTranslateInitialized = true;

  const { loadConfig, estimateTokenCount, sendRuntimeMessage, ext } = globalThis.LocalTranslateShared;

  const ACCEPT_BLOCK_TAGS = new Set([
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
    'CAPTION',
    'LEGEND'
  ]);

  const ACCEPT_INLINE_OR_LEAF_TAGS = new Set(['DIV', 'SPAN', 'A', 'BUTTON', 'LABEL']);

  const LAYOUT_CONTAINER_TAGS = new Set([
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
    'CAPTION',
    'DIV',
    'SECTION',
    'ARTICLE',
    'NAV',
    'ASIDE',
    'MAIN',
    'HEADER',
    'FOOTER',
    'UL',
    'OL',
    'DL',
    'TABLE',
    'THEAD',
    'TBODY',
    'TFOOT',
    'TR',
    'FORM',
    'FIELDSET',
    'LEGEND',
    'DETAILS',
    'DIALOG',
    'FIGURE',
    'PRE',
    'ADDRESS',
    'CENTER',
    'MENU',
    'HGROUP',
    'SEARCH',
    'INPUT',
    'SELECT',
    'TEXTAREA',
    'BUTTON',
    'IFRAME',
    'CANVAS',
    'VIDEO',
    'AUDIO',
    'OBJECT',
    'EMBED',
    'HR',
    'LABEL'
  ]);

  const NON_TRANSLATABLE_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEMPLATE',
    'SVG',
    'CANVAS',
    'VIDEO',
    'AUDIO',
    'IFRAME',
    'OBJECT',
    'EMBED',
    'CODE',
    'PRE',
    'KBD',
    'SAMP',
    'VAR',
    'TEXTAREA',
    'INPUT',
    'SELECT',
    'OPTION',
    'OPTGROUP',
    'PROGRESS',
    'METER',
    'MAP',
    'AREA',
    'MATH',
    'IMG',
    'PICTURE',
    'SOURCE',
    'TRACK',
    'BR',
    'HR',
    'WBR'
  ]);

  const BLOCK_DISPLAY_VALUES = new Set([
    'block',
    'flex',
    'inline-flex',
    'grid',
    'inline-grid',
    'list-item',
    'table',
    'table-row',
    'table-cell',
    'table-caption',
    'table-header-group',
    'table-row-group',
    'table-footer-group',
    'flow-root'
  ]);

  const ATOMIC_INLINE_TAGS = new Set([
    'CODE',
    'KBD',
    'SAMP',
    'VAR',
    'IMG',
    'SVG',
    'BR',
    'HR',
    'INPUT',
    'SELECT',
    'TEXTAREA',
    'BUTTON',
    'PICTURE',
    'MATH'
  ]);

  const WRAPPER_INLINE_TAGS = new Set([
    'A',
    'STRONG',
    'B',
    'EM',
    'I',
    'U',
    'MARK',
    'SPAN',
    'SMALL',
    'SUP',
    'SUB',
    'CITE',
    'Q',
    'ABBR',
    'TIME',
    'S',
    'DEL',
    'INS'
  ]);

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
    records: new Map(), // id -> record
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
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    if (style.clip === 'rect(0px, 0px, 0px, 0px)' || style.clipPath === 'inset(50%)') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    if (rect.width <= 2 && rect.height <= 2 && style.overflow === 'hidden') return false;
    return true;
  }

  function isChildNodeHidden(node) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
    if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') return true;
    try {
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return true;
      }
      if (style.clip === 'rect(0px, 0px, 0px, 0px)' || style.clipPath === 'inset(50%)') {
        return true;
      }
    } catch (_) {}
    return false;
  }

  function hasBlockOrLayoutChild(el) {
    for (const child of el.children) {
      if (LAYOUT_CONTAINER_TAGS.has(child.tagName)) {
        return true;
      }
      try {
        const disp = window.getComputedStyle(child).display;
        if (BLOCK_DISPLAY_VALUES.has(disp)) {
          return true;
        }
      } catch (_) {}
      if (hasBlockOrLayoutChild(child)) return true;
    }
    return false;
  }

  function hasInteractiveFormDescendant(el) {
    return Boolean(el.querySelector && el.querySelector('input, select, textarea, form, iframe, canvas, video, audio'));
  }

  function shouldExclude(el, excludeSelector) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return true;
    if (NON_TRANSLATABLE_TAGS.has(el.tagName)) return true;
    if (
      el.closest(
        '#local-translate-infobar-host, #local-translate-selection-host, .lt-bilingual-block, [contenteditable="true"], [contenteditable=""], [aria-hidden="true"], [hidden], [inert], svg, math, script, style, noscript, template, code, pre, kbd, samp, var, textarea, select'
      )
    ) {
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

  function hasVisualContent(node) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
    if (node.querySelector && node.querySelector('svg, img, input, select, textarea, button, picture')) {
      return true;
    }
    return Boolean(
      node.hasAttribute('class') ||
        node.hasAttribute('style') ||
        node.hasAttribute('role') ||
        node.hasAttribute('aria-hidden')
    );
  }

  function unwrapSingleInlineTarget(el) {
    let target = el;
    while (target) {
      const meaningfulChildren = Array.from(target.childNodes).filter((node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          return Boolean((node.nodeValue || '').trim());
        }
        return node.nodeType === Node.ELEMENT_NODE && !node.classList.contains('lt-bilingual-block');
      });

      if (meaningfulChildren.length !== 1) break;
      const only = meaningfulChildren[0];
      if (
        only.nodeType === Node.ELEMENT_NODE &&
        WRAPPER_INLINE_TAGS.has(only.tagName) &&
        !isChildNodeHidden(only) &&
        !NON_TRANSLATABLE_TAGS.has(only.tagName)
      ) {
        target = only;
        continue;
      }
      break;
    }
    return target;
  }

  function unwrapChainedWrapper(rootNode) {
    const outerClone = rootNode.cloneNode(false);
    let insertLeaf = outerClone;
    let innerNode = rootNode;
    let containsLink = rootNode.tagName === 'A';

    while (true) {
      const meaningful = Array.from(innerNode.childNodes).filter((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
          return Boolean((child.nodeValue || '').trim());
        }
        return !(child.nodeType === Node.ELEMENT_NODE && child.classList && child.classList.contains('lt-bilingual-block'));
      });

      if (meaningful.length !== 1) break;
      const only = meaningful[0];
      if (
        only.nodeType === Node.ELEMENT_NODE &&
        WRAPPER_INLINE_TAGS.has(only.tagName) &&
        !isChildNodeHidden(only) &&
        !NON_TRANSLATABLE_TAGS.has(only.tagName)
      ) {
        try {
          if (BLOCK_DISPLAY_VALUES.has(window.getComputedStyle(only).display)) {
            break;
          }
        } catch (_) {}
        if (only.tagName === 'A' && containsLink) break;
        const childClone = only.cloneNode(false);
        insertLeaf.appendChild(childClone);
        insertLeaf = childClone;
        if (only.tagName === 'A') containsLink = true;
        innerNode = only;
        continue;
      }
      break;
    }

    return { template: outerClone, contentNode: innerNode, containsLink };
  }

  function isAtomicCitationSup(node) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE || node.tagName !== 'SUP') return false;
    if (
      node.classList &&
      (node.classList.contains('reference') ||
        node.classList.contains('mw-ref') ||
        node.classList.contains('footnote') ||
        node.classList.contains('citation'))
    ) {
      return true;
    }
    const anchor = node.querySelector && node.querySelector('a[href]');
    if (!anchor) return false;
    const href = anchor.getAttribute('href') || '';
    if (/^#(?:cite_note|fn|footnote|ref|note)/i.test(href)) return true;
    const txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
    return /^\[\s*(?:\d+|[a-z]{1,2}|note\s*\d+)\s*\]$/i.test(txt);
  }

  function serializeBlockWithPlaceholders(el) {
    const renderTarget = unwrapSingleInlineTarget(el);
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
      if (isChildNodeHidden(node)) {
        const token = `[[ATOM_${atomCounter++}]]`;
        placeholders.set(token, { type: 'atom', node: node.cloneNode(true), hiddenOrVisual: true });
        return token;
      }
      const tag = node.tagName;
      if (ATOMIC_INLINE_TAGS.has(tag) || NON_TRANSLATABLE_TAGS.has(tag) || isAtomicCitationSup(node)) {
        const token = `[[ATOM_${atomCounter++}]]`;
        placeholders.set(token, { type: 'atom', node: node.cloneNode(true), hiddenOrVisual: true });
        return token;
      }
      if (WRAPPER_INLINE_TAGS.has(tag)) {
        const { template, contentNode, containsLink } = unwrapChainedWrapper(node);
        const inner = Array.from(contentNode.childNodes).map(walk).join('');
        if (!inner.trim()) {
          if (hasVisualContent(node) || (contentNode !== node && hasVisualContent(contentNode))) {
            const token = `[[ATOM_${atomCounter++}]]`;
            placeholders.set(token, { type: 'atom', node: node.cloneNode(true), hiddenOrVisual: true });
            return token;
          }
          return inner;
        }
        // Pure bracket/paren punctuation spans (e.g. Wikipedia <span class="cite-bracket">[</span>)
        // never need translation and would otherwise emit triple brackets like [[2]][[[/2]].
        if (!containsLink && /^[\[\]{}()]+$/.test(inner.trim())) {
          const token = `[[ATOM_${atomCounter++}]]`;
          placeholders.set(token, { type: 'atom', node: node.cloneNode(true), hiddenOrVisual: true });
          return token;
        }
        const idx = wrapCounter++;
        const openToken = `[[${idx}]]`;
        const closeToken = `[[/${idx}]]`;
        const sourceInnerText = inner.replace(/\[\[(?:ATOM_\d+|\/?\d+)\]\]/g, '').replace(/\s+/g, ' ').trim();
        placeholders.set(String(idx), {
          type: 'wrap',
          tag,
          containsLink,
          template,
          sourceInnerText
        });
        return `${openToken}${inner}${closeToken}`;
      }
      return Array.from(node.childNodes).map(walk).join('');
    }

    const childList = Array.from(renderTarget.childNodes).filter(
      (n) => !(n.nodeType === Node.ELEMENT_NODE && n.classList && n.classList.contains('lt-bilingual-block'))
    );

    const rawText = childList.map(walk).join('');
    let normalized = rawText.replace(/\s+/g, ' ').trim();

    // Peel purely leading / trailing atomic tokens (e.g., leading icons, trailing badges/arrows)
    // so the LLM sees clean text without risking dropping leading/trailing icons.
    const leadingAtoms = [];
    const trailingAtoms = [];

    while (true) {
      const m = normalized.match(/^(\[\[ATOM_\d+\]\])\s*/);
      if (!m) break;
      const entry = placeholders.get(m[1]);
      if (!entry) break;
      leadingAtoms.push(entry.node.cloneNode(true));
      placeholders.delete(m[1]);
      normalized = normalized.slice(m[0].length);
    }

    while (true) {
      const m = normalized.match(/\s*(\[\[ATOM_\d+\]\])$/);
      if (!m) break;
      const entry = placeholders.get(m[1]);
      if (!entry) break;
      trailingAtoms.unshift(entry.node.cloneNode(true));
      placeholders.delete(m[1]);
      normalized = normalized.slice(0, normalized.length - m[0].length);
    }

    return {
      renderTarget,
      text: normalized.trim(),
      placeholders,
      leadingAtoms,
      trailingAtoms
    };
  }

  function sanitizeStreamingTextTail(text) {
    return String(text || '').replace(/(\[\[?\/?(?:ATOM_)?[A-Za-z0-9_]*|\[SEG(?:\s+\d*)?)$/i, '');
  }

  function escapeRegExp(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function buildLinkFallbackCandidates(sourceInnerText) {
    const raw = String(sourceInnerText || '').trim();
    if (!raw || raw.length < 2) return [];
    const candidates = [];
    candidates.push(new RegExp(escapeRegExp(raw), 'g'));
    const paren = raw.match(/^(.+?)\s*\(([^)]+)\)$/);
    if (paren && paren[1].trim().length >= 2) {
      candidates.push(new RegExp(`${escapeRegExp(paren[1].trim())}\\s*[（(][^）)]+[）)]`, 'g'));
    }
    return candidates;
  }

  function recoverOmittedLinkPlaceholders(frag, placeholders, usedWrapIds) {
    const missing = [];
    for (const [id, entry] of placeholders.entries()) {
      if (entry && entry.type === 'wrap' && entry.containsLink && !usedWrapIds.has(id) && entry.sourceInnerText) {
        missing.push(entry);
      }
    }
    if (missing.length === 0) return;

    for (const entry of missing) {
      const patterns = buildLinkFallbackCandidates(entry.sourceInnerText);
      for (const regex of patterns) {
        const walker = document.createTreeWalker(frag, NodeFilter.SHOW_TEXT);
        const matches = [];
        let node;
        while ((node = walker.nextNode())) {
          let insideLink = false;
          let p = node.parentNode;
          while (p && p !== frag) {
            if (p.tagName === 'A') {
              insideLink = true;
              break;
            }
            p = p.parentNode;
          }
          if (insideLink) continue;

          const text = node.nodeValue || '';
          regex.lastIndex = 0;
          let m;
          while ((m = regex.exec(text)) !== null) {
            matches.push({ node, start: m.index, end: m.index + m[0].length, matchedText: m[0] });
            if (m[0].length === 0) break;
          }
        }

        if (matches.length === 1) {
          const hit = matches[0];
          const val = hit.node.nodeValue || '';
          const parent = hit.node.parentNode;
          if (!parent) break;
          const before = val.slice(0, hit.start);
          const after = val.slice(hit.end);
          const clone = entry.template.cloneNode(true);
          let insertContainer = clone;
          while (insertContainer.firstElementChild) {
            insertContainer = insertContainer.firstElementChild;
          }
          insertContainer.appendChild(document.createTextNode(hit.matchedText));

          const replacementFrag = document.createDocumentFragment();
          if (before) replacementFrag.appendChild(document.createTextNode(before));
          replacementFrag.appendChild(clone);
          if (after) replacementFrag.appendChild(document.createTextNode(after));
          parent.replaceChild(replacementFrag, hit.node);
          break;
        }
      }
    }
  }

  function buildFragmentFromTranslation(
    translatedText,
    placeholders,
    leadingAtoms = [],
    trailingAtoms = [],
    options = {}
  ) {
    const isStreaming = Boolean(options && options.isStreaming);
    const sourceHasDoubleBrackets = Boolean(options && options.sourceHasDoubleBrackets);
    const frag = document.createDocumentFragment();

    for (const atom of leadingAtoms) {
      frag.appendChild(atom.cloneNode(true));
      if (atom.nodeType === Node.ELEMENT_NODE && atom.tagName !== 'BR') {
        frag.appendChild(document.createTextNode(' '));
      }
    }

    let normalized = String(translatedText || '')
      .replace(/\[\[\s*(\d+)\s*\]\]/g, '[[$1]]')
      .replace(/\[\[\s*\/\s*(\d+)\s*\]\]/g, '[[/$1]]')
      .replace(/\[\[\s*(ATOM_\d+)\s*\]\]/g, '[[$1]]')
      .replace(/^\s*\[SEG\s+\d+\]\s*:?\s*/i, '');

    if (isStreaming) {
      normalized = sanitizeStreamingTextTail(normalized);
    }

    const tokenRegex = /(\[\[ATOM_\d+\]\]|\[\[\d+\]\]|\[\[\/\d+\]\])/g;

    const isTokenPart = (part) => /^\[\[(?:ATOM_\d+|\d+|\/\d+)\]\]$/.test(part);

    // Token-protect already-intact [[n]], [[/n]], [[ATOM_n]] markers first so adjacent literal
    // brackets (e.g. [[[/2]] or [[3]]]) never break valid tags or leak [/1e[[2].
    const repairPlainChunk = (chunk) =>
      chunk
        .replace(
          /\[\[\s*(ATOM_\d+)\s*\]|(?<!\[)\[\s*(ATOM_\d+)\s*\]\]|(?<!\[)\[\s*(ATOM_\d+)\s*\](?!\])/g,
          (_full, a, b, c) => `[[${a ?? b ?? c}]]`
        )
        .replace(
          /\[\[\s*(\d+)\s*\]|(?<!\[)\[\s*(\d+)\s*\]\]|\[\[\s*(\d+)(?=[\s\u4e00-\u9fffA-Za-z.,;!?。！？，、]|$)/g,
          (_full, halfRightId, halfLeftId, bareOpenId) => {
            const id = halfRightId ?? halfLeftId ?? bareOpenId;
            return placeholders.has(id) ? `[[${id}]]` : '';
          }
        )
        .replace(
          /\[\s*\/\s*(\d+)\s*\]\]|\[\[\s*\/\s*(\d+)\s*\](?!\])|\[\s*\/\s*(\d+)\s*\]|\[\[\s*\/\s*(\d+)(?=\D|$)/g,
          (_full, halfCloseId, halfOpenSlashId, singleId, bareSlashId) => {
            const id = halfCloseId ?? halfOpenSlashId ?? singleId ?? bareSlashId;
            return placeholders.has(id) ? `[[/${id}]]` : '';
          }
        )
        .replace(/(?<!\[)\[\s*\/\s*(\d+)(?=[^\d\]]|$)/g, (full, id) => {
          return placeholders.has(id) ? `[[/${id}]]` : full;
        });

    let parts = [];
    for (const segment of normalized.split(tokenRegex)) {
      if (!segment) continue;
      if (isTokenPart(segment)) {
        parts.push(segment);
      } else {
        for (const sub of repairPlainChunk(segment).split(tokenRegex)) {
          if (sub) parts.push(sub);
        }
      }
    }

    const singleFixedParts = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (isTokenPart(part)) {
        singleFixedParts.push(part);
        continue;
      }
      const replaced = part.replace(/(?<!\[)\[(\d+)\](?!\])/g, (full, id, offset, whole) => {
        if (!placeholders.has(id)) return full;
        const afterSame = whole.slice(offset + full.length);
        if (afterSame.includes(`[[/${id}]]`)) return `[[${id}]]`;
        for (let k = i + 1; k < parts.length; k++) {
          if (parts[k] === `[[/${id}]]`) return `[[${id}]]`;
        }
        return full;
      });
      for (const sub of replaced.split(tokenRegex)) {
        if (!sub) continue;
        if (!isTokenPart(sub) && placeholders.size > 0 && !sourceHasDoubleBrackets) {
          const cleanedText = sub.replace(/\[\[|\]\]/g, '');
          if (cleanedText) singleFixedParts.push(cleanedText);
        } else {
          singleFixedParts.push(sub);
        }
      }
    }
    parts = singleFixedParts;

    if (!isStreaming) {
      for (let idx = 0; idx < parts.length; idx++) {
        const openMatch = parts[idx].match(/^\[\[(\d+)\]\]$/);
        if (!openMatch) continue;
        const id = openMatch[1];
        const entry = placeholders.get(id);
        if (!entry || !entry.template) continue;

        let matchedClose = false;
        for (let j = idx + 1; j < parts.length; j++) {
          if (parts[j] === `[[/${id}]]`) {
            matchedClose = true;
            break;
          }
        }
        if (matchedClose) continue;

        const sourceLen = entry.sourceInnerText ? entry.sourceInnerText.length : 24;
        const maxSpan = Math.max(48, sourceLen * 2.5);
        let accLen = 0;
        let insertAt = -1;
        for (let j = idx + 1; j < parts.length; j++) {
          const p = parts[j];
          if (/^\[\[/.test(p)) {
            insertAt = j;
            break;
          }
          const sentenceBreak = p.search(/[。！？.!?\n]/);
          if (sentenceBreak !== -1) {
            const after = p.slice(sentenceBreak);
            const restIsOnlyPunct =
              /^[。！？.!?\s]*$/.test(after) &&
              parts.slice(j + 1).every((tail) => /^[。！？.!?\s]*$/.test(tail));
            if (restIsOnlyPunct && accLen + sentenceBreak <= maxSpan && sentenceBreak > 0) {
              const before = p.slice(0, sentenceBreak);
              parts.splice(j, 1, before, `[[/${id}]]`, after);
              insertAt = -2;
            }
            break;
          }
          accLen += p.length;
          if (accLen > maxSpan) {
            break;
          }
        }
        if (insertAt > idx) {
          const prev = parts[insertAt - 1];
          const conn = prev ? prev.match(/^(.*?)(\s*(?:和|与|及|and|or)\s*)$/i) : null;
          if (conn && conn[1]) {
            parts.splice(insertAt - 1, 1, conn[1], `[[/${id}]]`, conn[2]);
          } else {
            parts.splice(insertAt, 0, `[[/${id}]]`);
          }
        } else if (insertAt === -1 && accLen > 0 && accLen <= maxSpan) {
          parts.push(`[[/${id}]]`);
        }
      }
    }

    // Pre-pass: detect unclosed opening [[id]] tags so a dropped closing tag from an LLM
    // never wraps the entire remaining paragraph in an unclosed <a> / <i> / <b>.
    const simStack = [];
    for (let idx = 0; idx < parts.length; idx++) {
      const part = parts[idx];
      if (!part) continue;
      const openMatch = part.match(/^\[\[(\d+)\]\]$/);
      if (openMatch) {
        const id = openMatch[1];
        const entry = placeholders.get(id);
        if (entry && entry.template) {
          simStack.push({ id, partIndex: idx });
        }
        continue;
      }
      const closeMatch = part.match(/^\[\[\/(\d+)\]\]$/);
      if (closeMatch) {
        const id = closeMatch[1];
        for (let i = simStack.length - 1; i >= 0; i--) {
          if (simStack[i].id === id) {
            simStack.length = i;
            break;
          }
        }
      }
    }
    const unclosedOpenIndices = new Set(simStack.map((item) => item.partIndex));

    const stack = [{ container: frag, wrapId: null, containsLink: false }];
    const usedWrapIds = new Set();

    for (let idx = 0; idx < parts.length; idx++) {
      const part = parts[idx];
      if (!part) continue;
      if (/^\[\[ATOM_\d+\]\]$/.test(part)) {
        const entry = placeholders.get(part);
        if (entry && entry.node) {
          stack[stack.length - 1].container.appendChild(entry.node.cloneNode(true));
        }
        continue;
      }
      const openMatch = part.match(/^\[\[(\d+)\]\]$/);
      if (openMatch) {
        if (unclosedOpenIndices.has(idx)) {
          continue;
        }
        const id = openMatch[1];
        const entry = placeholders.get(id);
        if (entry && entry.template) {
          usedWrapIds.add(id);
          const isLink = Boolean(entry.containsLink || entry.tag === 'A');
          if (isLink) {
            for (let i = stack.length - 1; i >= 1; i--) {
              if (stack[i].containsLink) {
                stack.length = i;
                break;
              }
            }
          }
          const clone = entry.template.cloneNode(true);
          let insertContainer = clone;
          while (insertContainer.firstElementChild) {
            insertContainer = insertContainer.firstElementChild;
          }
          stack[stack.length - 1].container.appendChild(clone);
          stack.push({ container: insertContainer, wrapId: id, containsLink: isLink });
        }
        continue;
      }
      const closeMatch = part.match(/^\[\[\/(\d+)\]\]$/);
      if (closeMatch) {
        const id = closeMatch[1];
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i].wrapId === id) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      stack[stack.length - 1].container.appendChild(document.createTextNode(part));
    }

    if (!isStreaming) {
      recoverOmittedLinkPlaceholders(frag, placeholders, usedWrapIds);
    }

    for (const atom of trailingAtoms) {
      if (atom.nodeType === Node.ELEMENT_NODE && atom.tagName !== 'BR') {
        frag.appendChild(document.createTextNode(' '));
      }
      frag.appendChild(atom.cloneNode(true));
    }

    return frag;
  }

  function isMeaningfulText(text) {
    if (!text || text.length < 2) return false;
    const withoutTokens = text.replace(/\[\[ATOM_\d+\]\]|\[\[\/?\d+\]\]/g, '').trim();
    if (withoutTokens.length < 2) return false;
    if (/^[\d\s.,:%$€£¥+\-/*=()[\]{}|\\<>@#!?~`'"·•—–-]+$/.test(withoutTokens)) return false;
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
        if (!isElementVisible(node)) {
          return NodeFilter.FILTER_REJECT;
        }
        if (hasInteractiveFormDescendant(node)) {
          return NodeFilter.FILTER_SKIP;
        }
        if (ACCEPT_BLOCK_TAGS.has(node.tagName)) {
          return hasBlockOrLayoutChild(node) ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT;
        }
        if (ACCEPT_INLINE_OR_LEAF_TAGS.has(node.tagName)) {
          return hasBlockOrLayoutChild(node) ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_SKIP;
      }
    });

    let current;
    while ((current = walker.nextNode())) {
      if (current.dataset.ltId && state.records.has(Number(current.dataset.ltId))) {
        const existingRec = state.records.get(Number(current.dataset.ltId));
        if (existingRec && existingRec.element === current) {
          candidates.push(existingRec.id);
          continue;
        }
      }
      if (current.parentElement && current.parentElement.closest('[data-lt-id]')) {
        continue;
      }

      const serialized = serializeBlockWithPlaceholders(current);
      if (!isMeaningfulText(serialized.text)) continue;

      const id = state.nextId++;
      current.dataset.ltId = String(id);
      const originalNodes = Array.from(serialized.renderTarget.childNodes)
        .filter((n) => !(n.nodeType === Node.ELEMENT_NODE && n.classList.contains('lt-bilingual-block')))
        .map((n) => n.cloneNode(true));

      const sourceHasDoubleBrackets = /\[\[|\]\]/.test(serialized.renderTarget.textContent || '');
      state.records.set(id, {
        id,
        kind: 'element',
        element: current,
        renderTarget: serialized.renderTarget,
        sourceText: serialized.text,
        sourceHasDoubleBrackets,
        placeholders: serialized.placeholders,
        leadingAtoms: serialized.leadingAtoms,
        trailingAtoms: serialized.trailingAtoms,
        originalNodes,
        translatedText: null
      });
      candidates.push(id);
    }

    // Second pass: capture bare text nodes inside skipped mixed containers
    // (e.g. `<label><input type="radio"> Small</label>` or `<li>Heading <ul>...</ul></li>`)
    const existingTextNodeMap = new Map();
    for (const rec of state.records.values()) {
      if (rec.kind === 'textnode' && rec.textNode) {
        existingTextNodeMap.set(rec.textNode, rec.id);
      }
    }

    const textWalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let txt;
    while ((txt = textWalker.nextNode())) {
      const existingId = existingTextNodeMap.get(txt);
      if (existingId != null) {
        candidates.push(existingId);
        continue;
      }
      const parent = txt.parentElement;
      if (!parent || shouldExclude(parent, excludeSelector) || !isElementVisible(parent)) continue;
      if (parent.closest('[data-lt-id]')) continue;
      if (parent.classList && parent.classList.contains('lt-bilingual-block')) continue;

      const raw = txt.nodeValue || '';
      const trimmed = raw.trim();
      if (!isMeaningfulText(trimmed)) continue;

      const leadMatch = raw.match(/^\s*/);
      const trailMatch = raw.match(/\s*$/);
      const id = state.nextId++;

      state.records.set(id, {
        id,
        kind: 'textnode',
        textNode: txt,
        element: parent,
        sourceText: trimmed,
        originalRaw: raw,
        leadingWs: leadMatch ? leadMatch[0] : '',
        trailingWs: trailMatch ? trailMatch[0] : '',
        translatedText: null
      });
      candidates.push(id);
    }

    // Sort viewport-visible elements first
    const vh = window.innerHeight || 900;
    candidates.sort((aId, bId) => {
      const aEl = state.records.get(aId).element;
      const bEl = state.records.get(bId).element;
      const aRect = aEl.getBoundingClientRect();
      const bRect = bEl.getBoundingClientRect();
      const aInView = aRect.bottom >= 0 && aRect.top <= vh * 1.25;
      const bInView = bRect.bottom >= 0 && bRect.top <= vh * 1.25;
      if (aInView !== bInView) return aInView ? -1 : 1;
      return aRect.top - bRect.top;
    });

    return candidates;
  }

  function applyTextNodeRender(record, mode) {
    const node = record.textNode;
    const parent = record.element;
    if (!node || !node.isConnected || !parent || !parent.isConnected) return;

    const existingSpan = parent.querySelector(`:scope > span.lt-bilingual-block[data-lt-text-id="${record.id}"]`);
    if (existingSpan) existingSpan.remove();

    if (mode === 'original' || !record.translatedText) {
      node.nodeValue = record.originalRaw;
      return;
    }

    if (mode === 'replace') {
      node.nodeValue = `${record.leadingWs}${record.translatedText}${record.trailingWs}`;
      return;
    }

    if (mode === 'bilingual') {
      node.nodeValue = record.originalRaw;
      const span = document.createElement('span');
      span.className = 'lt-bilingual-block';
      span.setAttribute('data-lt-text-id', String(record.id));
      span.textContent = record.translatedText;
      node.parentNode.insertBefore(span, node.nextSibling);
    }
  }

  function applyBlockRender(record, mode, isStreaming = false) {
    if (record.kind === 'textnode') {
      applyTextNodeRender(record, mode);
      return;
    }

    const hostEl = record.element;
    const targetEl = record.renderTarget && record.renderTarget.isConnected ? record.renderTarget : hostEl;
    if (!hostEl || !hostEl.isConnected || !targetEl || !targetEl.isConnected) return;

    const existingInHost = hostEl.querySelector(':scope > .lt-bilingual-block');
    if (existingInHost) existingInHost.remove();
    const existingInTarget = targetEl.querySelector(':scope > .lt-bilingual-block');
    if (existingInTarget) existingInTarget.remove();

    if (mode === 'original' || !record.translatedText) {
      targetEl.innerHTML = '';
      for (const n of record.originalNodes) {
        targetEl.appendChild(n.cloneNode(true));
      }
      hostEl.removeAttribute('data-lt-mode');
      return;
    }

    const fragOptions = {
      isStreaming: Boolean(isStreaming),
      sourceHasDoubleBrackets: Boolean(record.sourceHasDoubleBrackets)
    };

    if (mode === 'replace') {
      targetEl.innerHTML = '';
      targetEl.appendChild(
        buildFragmentFromTranslation(
          record.translatedText,
          record.placeholders,
          record.leadingAtoms,
          record.trailingAtoms,
          fragOptions
        )
      );
      hostEl.setAttribute('data-lt-mode', 'replace');
      return;
    }

    if (mode === 'bilingual') {
      targetEl.innerHTML = '';
      for (const n of record.originalNodes) {
        targetEl.appendChild(n.cloneNode(true));
      }

      let useInlineSpan = false;
      try {
        const hostDisplay = window.getComputedStyle(hostEl).display;
        if (
          hostEl.tagName === 'SPAN' ||
          hostEl.tagName === 'A' ||
          hostEl.tagName === 'LABEL' ||
          hostEl.tagName === 'BUTTON' ||
          hostDisplay.includes('inline') ||
          hostDisplay.includes('flex') ||
          hostDisplay.includes('grid')
        ) {
          useInlineSpan = true;
        }
      } catch (_) {}

      const wrapper = document.createElement(useInlineSpan ? 'span' : 'div');
      wrapper.className = 'lt-bilingual-block';
      wrapper.appendChild(
        buildFragmentFromTranslation(
          record.translatedText,
          record.placeholders,
          record.leadingAtoms,
          record.trailingAtoms,
          fragOptions
        )
      );
      hostEl.appendChild(wrapper);
      hostEl.setAttribute('data-lt-mode', 'bilingual');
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
    const limit = Math.max(200, batchCharLimit || 1024);
    const tokenLimit = Math.max(256, (maxInputTokens || 2048) - 350);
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
      const single = cleaned.replace(/^\[SEG\s+0\]\s*:?\s*\n?/i, '').trim();
      output.set(batch[0].id, single || batch[0].sourceText);
      return output;
    }

    const regex = /\[\s*SEG\s+(\d+)\s*\]\s*:?\s*\n?/gi;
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

  function parsePartialBatchReply(partialReply, batch) {
    const cleaned = String(partialReply || '').trim();
    const output = new Map();
    if (!cleaned || batch.length === 0) return output;

    if (batch.length === 1) {
      const single = sanitizeStreamingTextTail(cleaned.replace(/^\s*\[SEG\s+0\]\s*:?\s*\n?/i, '')).trim();
      if (single) {
        output.set(batch[0].id, { text: single, complete: false });
      }
      return output;
    }

    const regex = /\[\s*SEG\s+(\d+)\s*\]\s*:?\s*\n?/gi;
    const hits = [];
    let m;
    while ((m = regex.exec(cleaned)) !== null) {
      hits.push({ idx: Number(m[1]), start: m.index, contentStart: m.index + m[0].length });
    }

    if (hits.length > 0) {
      for (let i = 0; i < hits.length; i++) {
        const cur = hits[i];
        const next = hits[i + 1];
        const isComplete = Boolean(next);
        const rawSlice = cleaned.slice(cur.contentStart, next ? next.start : cleaned.length);
        const text = (isComplete ? rawSlice : sanitizeStreamingTextTail(rawSlice)).trim();
        if (batch[cur.idx] && text) {
          output.set(batch[cur.idx].id, { text, complete: isComplete });
        }
      }
      return output;
    }

    const parts = cleaned.split(/\n{2,}/);
    for (let i = 0; i < parts.length && i < batch.length; i++) {
      const isComplete = i < parts.length - 1;
      const raw = parts[i];
      const text = (isComplete ? raw : sanitizeStreamingTextTail(raw)).trim();
      if (text) {
        output.set(batch[i].id, { text, complete: isComplete });
      }
    }
    return output;
  }

  function translateViaPort({ text, targetLang, sourceLang, requestId, onChunk }) {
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
        if (msg.type === 'LT_LLM_STREAM_CHUNK' && msg.requestId === requestId) {
          if (typeof onChunk === 'function' && typeof msg.text === 'string') {
            onChunk(msg.text);
          }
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
    const fallbackMode = state.viewMode !== 'original' ? state.viewMode : (config.displayMode || 'replace');
    state.viewMode = displayMode && displayMode !== 'original' ? displayMode : fallbackMode;
    state.detectedLang = detectPageLanguage();
    state.errorMessage = '';

    for (const rec of state.records.values()) {
      if (rec.translatedText && rec.translatedTargetLang && rec.translatedTargetLang !== state.targetLang) {
        rec.translatedText = null;
        rec.translatedTargetLang = null;
      }
    }

    const ids = collectTranslatableBlocks(config.excludeSelectors);
    const pendingIds = ids.filter((id) => !state.records.get(id).translatedText);

    // Ensure all already-translated blocks stay rendered in the active translated view mode
    // (never lost when toggling from original or translating newly revealed menus).
    for (const rec of state.records.values()) {
      if (rec.translatedText) {
        applyBlockRender(rec, state.viewMode);
      }
    }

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
        const streamCompletedIds = new Set();

        const resp = await translateViaPort({
          text: promptText,
          targetLang: state.targetLang,
          sourceLang: state.sourceLang === 'auto' ? state.detectedLang : state.sourceLang,
          requestId: `${token}-${nextBatchIdx}`,
          onChunk: (partialText) => {
            if (state.runToken !== token) return;
            const updates = parsePartialBatchReply(partialText, batch);
            let changed = false;
            for (const rec of batch) {
              const upd = updates.get(rec.id);
              if (!upd || !upd.text) continue;
              const needsCompletionPass = Boolean(upd.complete && rec.streamingRender);
              if (rec.translatedText !== upd.text || needsCompletionPass) {
                rec.translatedText = upd.text;
                rec.translatedTargetLang = state.targetLang;
                rec.streamingRender = !upd.complete;
                applyBlockRender(rec, state.viewMode, !upd.complete);
                changed = true;
              }
              if (upd.complete && !streamCompletedIds.has(rec.id)) {
                streamCompletedIds.add(rec.id);
                state.doneBlocks++;
                changed = true;
              }
            }
            if (changed) {
              notifyProgress();
            }
          }
        });

        if (state.runToken !== token) return;
        if (!resp || !resp.ok) {
          throw new Error((resp && resp.error) || '翻译请求失败');
        }

        const parsedMap = parseBatchReply(resp.text, batch);
        for (const rec of batch) {
          rec.translatedText = parsedMap.get(rec.id) || rec.sourceText;
          rec.translatedTargetLang = state.targetLang;
          rec.streamingRender = false;
          applyBlockRender(rec, state.viewMode, false);
          if (!streamCompletedIds.has(rec.id)) {
            state.doneBlocks++;
          }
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
    if (config.showInfobar === false || (state.status === 'idle' && state.records.size === 0)) {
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
        :host { all: initial; color-scheme: ${isDark ? 'dark' : 'light'}; }
        .bar {
          position: fixed;
          top: 14px;
          right: 16px;
          z-index: 2147483647;
          color-scheme: ${isDark ? 'dark' : 'light'};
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
          gap: 8px;
          max-width: 480px;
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
        button.more {
          background: ${isDark ? '#334155' : '#f1f5f9'};
          color: ${isDark ? '#e2e8f0' : '#334155'};
        }
        button.more:hover {
          background: ${isDark ? '#475569' : '#e2e8f0'};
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
                 </div>
                 <button class="more" data-action="more" title="翻译新展开或未翻译的页面内容">补翻</button>`
        }
        <button class="close" data-action="close" title="关闭悬浮栏">×</button>
      </div>
    `;

    infobarShadow.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyModeToAll(btn.getAttribute('data-mode'));
      });
    });

    const moreBtn = infobarShadow.querySelector('[data-action="more"]');
    if (moreBtn) moreBtn.addEventListener('click', () => startTranslation());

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

    const config = await loadConfig();
    const isDark =
      config.theme === 'dark' ||
      (config.theme !== 'light' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);

    const renderBox = (bodyText, isError) => {
      shadow.innerHTML = `
        <style>
          :host { all: initial; color-scheme: ${isDark ? 'dark' : 'light'}; }
          .card {
            position: fixed;
            bottom: 20px;
            right: 20px;
            z-index: 2147483647;
            color-scheme: ${isDark ? 'dark' : 'light'};
            width: 340px;
            max-width: calc(100vw - 32px);
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
            background: ${isDark ? '#1e293b' : '#ffffff'};
            color: ${isDark ? '#f8fafc' : '#0f172a'};
            border: 1px solid ${isDark ? '#475569' : '#cbd5e1'};
            border-radius: 12px;
            box-shadow: 0 12px 32px rgba(15, 23, 42, 0.24);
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
            color: ${isDark ? '#cbd5e1' : '#475569'};
          }
          .close {
            border: none;
            background: transparent;
            cursor: pointer;
            font-size: 16px;
            color: ${isDark ? '#94a3b8' : '#64748b'};
          }
          .body { white-space: pre-wrap; color: ${isError ? (isDark ? '#fca5a5' : '#dc2626') : (isDark ? '#f8fafc' : '#0f172a')}; }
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
      const resp = await translateViaPort({
        text: selectedText,
        targetLang: config.targetLang,
        sourceLang: 'auto',
        requestId: `sel-${Date.now()}`,
        onChunk: (partialText) => {
          renderBox(partialText, false);
        }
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
        sendResponse(getPublicState());
      } else if (state.status === 'translated' && state.viewMode !== 'original') {
        sendResponse(getPublicState());
        loadConfig()
          .then((config) => {
            const ids = collectTranslatableBlocks(config.excludeSelectors);
            const hasPending = ids.some((id) => {
              const rec = state.records.get(id);
              return rec && !rec.translatedText;
            });
            if (hasPending) {
              startTranslation();
            } else {
              applyModeToAll('original');
            }
          })
          .catch(() => applyModeToAll('original'));
      } else {
        sendResponse(getPublicState());
        startTranslation();
      }
      return false;
    }

    if (message.type === 'LT_TRANSLATE_SELECTION') {
      translateSelectionPopup(message.text);
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  if (ext && ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener((changes) => {
      if (changes && changes.atlConfig) {
        renderInfobar();
      }
    });
  }

  // Expose pure test helpers only under explicit window flag for automated DOM verification
  globalThis.__ATL_CONTENT_TEST__ = {
    collectTranslatableBlocks,
    applyBlockRender,
    applyModeToAll,
    serializeBlockWithPlaceholders,
    buildFragmentFromTranslation,
    parseBatchReply,
    parsePartialBatchReply,
    startTranslation,
    getState: () => state
  };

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
