/* Background page for AutoTranslationLLM MV2 */
(function () {
  'use strict';

  const {
    loadConfig,
    normalizeChatCompletionsUrl,
    normalizeModelsUrl,
    parseExtraBodyJson,
    getLanguageLabel,
    DEFAULT_SYSTEM_PROMPT,
    ext
  } = globalThis.LocalTranslateShared;

  const activeControllers = new Map();

  function buildHeaders(apiKey) {
    const headers = {
      'Content-Type': 'application/json'
    };
    const key = String(apiKey || '').trim();
    if (key) {
      headers['Authorization'] = `Bearer ${key}`;
    }
    return headers;
  }

  function extractDeltaContent(delta) {
    if (!delta) return '';
    if (typeof delta.content === 'string') return delta.content;
    if (Array.isArray(delta.content)) {
      return delta.content
        .map((part) => (typeof part === 'string' ? part : part && part.text ? part.text : ''))
        .join('');
    }
    return '';
  }

  async function parseSseStream(response, onPartial) {
    if (!response.body || typeof response.body.getReader !== 'function') {
      const json = await response.json();
      return extractMessageText(json);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let content = '';
    let reasoningContent = '';
    let lastEmitAt = 0;
    let lastEmittedLen = 0;

    const maybeEmit = (deltaText, force) => {
      if (typeof onPartial !== 'function') return;
      const cleaned = stripThinkingTags(content);
      if (!cleaned || cleaned.length === lastEmittedLen) return;
      const now = Date.now();
      const hasBoundary = /[\n。！？.!?]|\[SEG/i.test(deltaText || '');
      if (force || hasBoundary || now - lastEmitAt >= 65) {
        lastEmitAt = now;
        lastEmittedLen = cleaned.length;
        onPartial(cleaned);
      }
    };

    const processLine = (rawLine) => {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) return;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') {
        maybeEmit('', true);
        return;
      }
      try {
        const chunk = JSON.parse(payload);
        const choice = chunk && chunk.choices && chunk.choices[0];
        if (!choice) return;
        const deltaText = extractDeltaContent(choice.delta);
        if (deltaText) {
          content += deltaText;
          maybeEmit(deltaText, false);
        } else if (typeof choice.text === 'string') {
          content += choice.text;
          maybeEmit(choice.text, false);
        } else if (choice.delta) {
          const r = choice.delta.reasoning_content || choice.delta.reasoning;
          if (typeof r === 'string' && r) {
            reasoningContent += r;
          }
        }
      } catch (_) {
        // Ignore malformed keep-alive or partial SSE lines
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const rawLine of lines) {
          processLine(rawLine);
        }
      }
      if (buffer.trim()) {
        for (const rawLine of buffer.split(/\r?\n/)) {
          processLine(rawLine);
        }
      }
      maybeEmit('', true);
    } finally {
      try {
        reader.releaseLock();
      } catch (_) {}
    }

    if (!content.trim() && reasoningContent.trim()) {
      return reasoningContent;
    }
    return content;
  }

  function extractMessageText(json) {
    const choice = json && json.choices && json.choices[0];
    if (choice && choice.message) {
      const msg = choice.message;
      if (typeof msg.content === 'string') {
        if (msg.content.trim()) return msg.content;
        // Fallback when thinking/reasoning filled reasoning_content instead of content
        if (typeof msg.reasoning_content === 'string' && msg.reasoning_content.trim()) {
          return msg.reasoning_content;
        }
        return msg.content;
      }
      if (Array.isArray(msg.content)) {
        return msg.content
          .map((part) => (typeof part === 'string' ? part : part && part.text ? part.text : ''))
          .join('');
      }
      if (msg.content == null) {
        if (typeof msg.reasoning_content === 'string' && msg.reasoning_content.trim()) {
          return msg.reasoning_content;
        }
        if (typeof msg.reasoning === 'string' && msg.reasoning.trim()) {
          return msg.reasoning;
        }
        return '';
      }
    }
    if (choice && typeof choice.text === 'string') {
      return choice.text;
    }
    if (json && typeof json.response === 'string') {
      return json.response;
    }
    throw new Error('模型返回格式不符合 OpenAI Chat Completions 规范');
  }

  function stripThinkingTags(text) {
    return String(text || '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/<\|channel>thought[\s\S]*?<channel\|>/gi, '')
      .replace(/<think>[\s\S]*$/gi, '')
      .replace(/<\|channel>thought[\s\S]*$/gi, '')
      .trim();
  }

  function registerController(tabId, controller) {
    if (tabId == null) return;
    if (!activeControllers.has(tabId)) {
      activeControllers.set(tabId, new Set());
    }
    activeControllers.get(tabId).add(controller);
  }

  function unregisterController(tabId, controller) {
    if (tabId != null && activeControllers.has(tabId)) {
      activeControllers.get(tabId).delete(controller);
    }
  }

  const LEGACY_PROMPT_PREFIX =
    'You are a precise browser webpage translation engine. Translate the user text naturally and accurately into {{targetLang}}. Preserve all inline placeholder tokens like [[0]], [[/0]], [[ATOM_0]]';

  async function callOpenAiTranslate({ text, targetLang, sourceLang, tabId, externalController, onPartial }) {
    const config = await loadConfig();
    const url = normalizeChatCompletionsUrl(config.apiBaseUrl);
    const targetLabel = getLanguageLabel(targetLang || config.targetLang);
    const sourceHint =
      sourceLang && sourceLang !== 'auto'
        ? `Source language is ${getLanguageLabel(sourceLang)}. `
        : '';

    const rawPrompt = (config.systemPrompt || '').trim();
    const effectivePromptTemplate =
      !rawPrompt || rawPrompt.startsWith(LEGACY_PROMPT_PREFIX) ? DEFAULT_SYSTEM_PROMPT : rawPrompt;

    const systemPrompt =
      sourceHint + effectivePromptTemplate.replace(/\{\{targetLang\}\}/g, targetLabel);

    const extraBody = parseExtraBodyJson(config.extraBodyJson);
    const useStream = Boolean(config.stream);

    const payload = {
      ...extraBody,
      model: String(config.model || '').trim() || 'qwen2.5:7b',
      temperature: Number(config.temperature ?? 1),
      top_p: Number(config.topP ?? 0.95),
      max_tokens: Number(config.maxTokens ?? 8192),
      stream: useStream,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: text }
      ]
    };

    if (config.reasoningEffort && config.reasoningEffort !== 'default' && payload.reasoning_effort === undefined) {
      payload.reasoning_effort = config.reasoningEffort;
    }

    const controller = externalController || new AbortController();
    const timeoutMs = Math.max(5000, Number(config.timeoutSec || 360) * 1000);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    registerController(tabId, controller);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: buildHeaders(config.apiKey),
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status} ${response.statusText}${errBody ? ': ' + errBody.slice(0, 180) : ''}`);
      }

      const rawOutput = useStream
        ? await parseSseStream(response, onPartial)
        : extractMessageText(await response.json());
      const cleaned = stripThinkingTags(rawOutput);
      if (!cleaned) {
        throw new Error('模型返回内容为空（若开启了思考/推理模式，请调大输出 Max Tokens 或切换推理档位）');
      }
      return cleaned;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error(
          timedOut
            ? `请求超过 ${Math.round(timeoutMs / 1000)} 秒超时（请在设置中调大请求超时秒数）`
            : '请求已取消'
        );
      }
      throw new Error(
        `连接本地 LLM 失败（${url}）：${err && err.message ? err.message : String(err)}`
      );
    } finally {
      clearTimeout(timer);
      unregisterController(tabId, controller);
    }
  }

  async function fetchAvailableModels(customBaseUrl, customApiKey) {
    const config = await loadConfig();
    const url = normalizeModelsUrl(customBaseUrl || config.apiBaseUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: buildHeaders(customApiKey !== undefined ? customApiKey : config.apiKey),
        signal: controller.signal
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }
      const data = await response.json();
      const items = Array.isArray(data && data.data)
        ? data.data
        : Array.isArray(data && data.models)
          ? data.models
          : [];
      return items
        .map((m) => (typeof m === 'string' ? m : m.id || m.name))
        .filter(Boolean);
    } finally {
      clearTimeout(timer);
    }
  }

  async function testConnection(overrideConfig) {
    const base = await loadConfig();
    const merged = { ...base, ...(overrideConfig || {}) };
    const url = normalizeChatCompletionsUrl(merged.apiBaseUrl);
    const started = Date.now();
    const extraBody = parseExtraBodyJson(merged.extraBodyJson);

    const payload = {
      ...extraBody,
      model: String(merged.model || '').trim() || 'qwen2.5:7b',
      temperature: 0,
      max_tokens: 24,
      stream: false,
      messages: [
        { role: 'system', content: 'Reply with OK only.' },
        { role: 'user', content: 'Ping' }
      ]
    };

    if (merged.reasoningEffort && merged.reasoningEffort !== 'default' && payload.reasoning_effort === undefined) {
      payload.reasoning_effort = merged.reasoningEffort;
    }

    const controller = new AbortController();
    const testTimeoutMs = Math.max(30000, Number(merged.timeoutSec || 360) * 1000);
    const timer = setTimeout(() => controller.abort(), testTimeoutMs);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: buildHeaders(merged.apiKey),
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      if (!response.ok) {
        const txt = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status}: ${txt.slice(0, 160)}`);
      }
      const json = await response.json();
      const reply = stripThinkingTags(extractMessageText(json));
      return {
        ok: true,
        latencyMs: Date.now() - started,
        reply: reply.slice(0, 60) || 'OK',
        endpoint: url
      };
    } finally {
      clearTimeout(timer);
    }
  }

  function abortTabRequests(tabId) {
    const set = activeControllers.get(tabId);
    if (!set) return;
    for (const ctrl of set) {
      try {
        ctrl.abort();
      } catch (_) {}
    }
    set.clear();
  }

  function updateBadge(tabId, status, text) {
    if (!ext.browserAction || tabId == null) return;
    try {
      if (status === 'translating') {
        ext.browserAction.setBadgeBackgroundColor({ color: '#2563EB', tabId });
        ext.browserAction.setBadgeText({ text: text || '...', tabId });
      } else if (status === 'translated') {
        ext.browserAction.setBadgeBackgroundColor({ color: '#16A34A', tabId });
        ext.browserAction.setBadgeText({ text: '译', tabId });
      } else if (status === 'error') {
        ext.browserAction.setBadgeBackgroundColor({ color: '#DC2626', tabId });
        ext.browserAction.setBadgeText({ text: '!', tabId });
      } else {
        ext.browserAction.setBadgeText({ text: '', tabId });
      }
    } catch (_) {}
  }

  // Context menu registration (MV2 compatible across Firefox 140 & Chromium 120)
  let menuSyncQueue = Promise.resolve();

  function getContextMenuVisibility(cfg) {
    const mode = cfg && typeof cfg.contextMenuMode === 'string' ? cfg.contextMenuMode : 'all';
    if (mode === 'none') return { page: false, selection: false };
    if (mode === 'page') return { page: true, selection: false };
    if (mode === 'selection') return { page: false, selection: true };
    return { page: true, selection: true };
  }

  function removeAllContextMenus() {
    if (!ext.contextMenus) return Promise.resolve();
    return new Promise((resolve) => {
      try {
        let settled = false;
        const done = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };
        const maybePromise = ext.contextMenus.removeAll(done);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(done, done);
        }
      } catch (_) {
        resolve();
      }
    });
  }

  function createContextMenuItem(props) {
    try {
      if (typeof chrome !== 'undefined' && ext === chrome) {
        ext.contextMenus.create(props, () => {
          void (ext.runtime && ext.runtime.lastError);
        });
      } else {
        ext.contextMenus.create(props);
      }
    } catch (_) {}
  }

  function registerContextMenus(overrideConfig) {
    if (!ext.contextMenus) return Promise.resolve();
    menuSyncQueue = menuSyncQueue
      .then(async () => {
        const cfg = overrideConfig || (await loadConfig());
        const visibility = getContextMenuVisibility(cfg);
        await removeAllContextMenus();
        if (visibility.page) {
          createContextMenuItem({
            id: 'lt-translate-page',
            title: '使用 LLM 翻译此页',
            contexts: ['page']
          });
        }
        if (visibility.selection) {
          createContextMenuItem({
            id: 'lt-translate-selection',
            title: '使用 LLM 翻译选中文本',
            contexts: ['selection']
          });
        }
      })
      .catch(() => {});
    return menuSyncQueue;
  }

  if (ext.runtime && ext.runtime.onInstalled) {
    ext.runtime.onInstalled.addListener(() => {
      registerContextMenus();
    });
  }
  if (ext.runtime && ext.runtime.onStartup) {
    ext.runtime.onStartup.addListener(() => {
      registerContextMenus();
    });
  }
  if (ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener((changes) => {
      if (changes && changes.atlConfig && changes.atlConfig.newValue) {
        const nextMode = changes.atlConfig.newValue.contextMenuMode || 'all';
        const prevMode =
          changes.atlConfig.oldValue && changes.atlConfig.oldValue.contextMenuMode
            ? changes.atlConfig.oldValue.contextMenuMode
            : null;
        if (nextMode !== prevMode) {
          registerContextMenus(changes.atlConfig.newValue);
        }
      }
    });
  }
  registerContextMenus();

  if (ext.contextMenus && ext.contextMenus.onClicked) {
    ext.contextMenus.onClicked.addListener((info, tab) => {
      if (!tab || tab.id == null) return;
      if (info.menuItemId === 'lt-translate-page') {
        ext.tabs.sendMessage(tab.id, { type: 'LT_TOGGLE_PAGE' });
      } else if (info.menuItemId === 'lt-translate-selection' && info.selectionText) {
        ext.tabs.sendMessage(tab.id, {
          type: 'LT_TRANSLATE_SELECTION',
          text: info.selectionText
        });
      }
    });
  }

  if (ext.commands && ext.commands.onCommand) {
    ext.commands.onCommand.addListener((command) => {
      if (command === 'toggle-translate') {
        ext.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (tabs && tabs[0] && tabs[0].id != null) {
            ext.tabs.sendMessage(tabs[0].id, { type: 'LT_TOGGLE_PAGE' });
          }
        });
      }
    });
  }

  if (ext.tabs && ext.tabs.onRemoved) {
    ext.tabs.onRemoved.addListener((tabId) => {
      abortTabRequests(tabId);
    });
  }

  // Long-lived Port channel prevents browser message port timeouts on slow local LLMs
  if (ext.runtime && ext.runtime.onConnect) {
    ext.runtime.onConnect.addListener((port) => {
      if (!port || port.name !== 'atl-translate') return;

      let disconnected = false;
      const portControllers = new Set();

      port.onDisconnect.addListener(() => {
        disconnected = true;
        for (const ctrl of portControllers) {
          try {
            ctrl.abort();
          } catch (_) {}
        }
        portControllers.clear();
      });

      port.onMessage.addListener((msg) => {
        if (!msg || msg.type !== 'LT_LLM_TRANSLATE') return;

        const tabId = port.sender && port.sender.tab ? port.sender.tab.id : msg.tabId;
        const controller = new AbortController();
        portControllers.add(controller);

        const heartbeat = setInterval(() => {
          if (disconnected) return;
          try {
            port.postMessage({ type: 'LT_PORT_PING', requestId: msg.requestId });
          } catch (_) {
            disconnected = true;
          }
        }, 10000);

        callOpenAiTranslate({
          text: msg.text,
          targetLang: msg.targetLang,
          sourceLang: msg.sourceLang,
          tabId,
          externalController: controller,
          onPartial: (partialText) => {
            if (!disconnected && partialText) {
              try {
                port.postMessage({
                  type: 'LT_LLM_STREAM_CHUNK',
                  requestId: msg.requestId,
                  text: partialText
                });
              } catch (_) {
                disconnected = true;
              }
            }
          }
        })
          .then((result) => {
            if (!disconnected) {
              try {
                port.postMessage({ type: 'LT_LLM_RESULT', requestId: msg.requestId, ok: true, text: result });
              } catch (_) {}
            }
          })
          .catch((err) => {
            if (!disconnected) {
              try {
                port.postMessage({
                  type: 'LT_LLM_RESULT',
                  requestId: msg.requestId,
                  ok: false,
                  error: err && err.message ? err.message : String(err)
                });
              } catch (_) {}
            }
          })
          .finally(() => {
            clearInterval(heartbeat);
            portControllers.delete(controller);
          });
      });
    });
  }

  ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const tabId = sender && sender.tab ? sender.tab.id : message.tabId;

    if (!message || !message.type) return false;

    if (message.type === 'LT_LLM_TRANSLATE') {
      callOpenAiTranslate({
        text: message.text,
        targetLang: message.targetLang,
        sourceLang: message.sourceLang,
        tabId
      })
        .then((result) => sendResponse({ ok: true, text: result }))
        .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
      return true;
    }

    if (message.type === 'LT_FETCH_MODELS') {
      fetchAvailableModels(message.apiBaseUrl, message.apiKey)
        .then((models) => sendResponse({ ok: true, models }))
        .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
      return true;
    }

    if (message.type === 'LT_TEST_CONNECTION') {
      testConnection(message.config)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
      return true;
    }

    if (message.type === 'LT_ABORT_TAB') {
      if (message.tabId != null) abortTabRequests(message.tabId);
      else if (tabId != null) abortTabRequests(tabId);
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === 'LT_UPDATE_BADGE') {
      updateBadge(tabId, message.status, message.text);
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === 'LT_PROGRESS_BROADCAST') {
      // Acknowledge cleanly when popup is closed so runtime.lastError is never emitted
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === 'LT_OPEN_OPTIONS') {
      if (ext.runtime.openOptionsPage) {
        ext.runtime.openOptionsPage();
      }
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
})();
