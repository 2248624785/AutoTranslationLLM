/* Background service worker/event page for AutoTranslationLLM MV2 */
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

  async function parseSseStream(response) {
    if (!response.body || typeof response.body.getReader !== 'function') {
      const json = await response.json();
      return extractMessageText(json);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let content = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const chunk = JSON.parse(payload);
          const delta = chunk && chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
          if (delta && typeof delta.content === 'string') {
            content += delta.content;
          }
        } catch (_) {
          // Ignore malformed keep-alive or partial SSE lines
        }
      }
    }

    return content;
  }

  function extractMessageText(json) {
    const choice = json && json.choices && json.choices[0];
    if (choice && choice.message && typeof choice.message.content === 'string') {
      return choice.message.content;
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
      .trim();
  }

  async function callOpenAiTranslate({ text, targetLang, sourceLang, tabId, requestId }) {
    const config = await loadConfig();
    const url = normalizeChatCompletionsUrl(config.apiBaseUrl);
    const targetLabel = getLanguageLabel(targetLang || config.targetLang);
    const sourceHint =
      sourceLang && sourceLang !== 'auto'
        ? `Source language is ${getLanguageLabel(sourceLang)}. `
        : '';

    const systemPrompt =
      sourceHint +
      (config.systemPrompt || DEFAULT_SYSTEM_PROMPT).replace(/\{\{targetLang\}\}/g, targetLabel);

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

    const controller = new AbortController();
    const timeoutMs = Math.max(5000, Number(config.timeoutSec || 360) * 1000);
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const key = tabId != null ? `${tabId}:${requestId || Date.now()}` : null;
    if (key) {
      if (!activeControllers.has(tabId)) {
        activeControllers.set(tabId, new Set());
      }
      activeControllers.get(tabId).add(controller);
    }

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

      const rawOutput = useStream ? await parseSseStream(response) : extractMessageText(await response.json());
      return stripThinkingTags(rawOutput);
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('请求已取消或超时（请检查本地模型推理时间或调大超时限制）');
      }
      throw new Error(
        `连接本地 LLM 失败（${url}）：${err && err.message ? err.message : String(err)}`
      );
    } finally {
      clearTimeout(timer);
      if (tabId != null && activeControllers.has(tabId)) {
        activeControllers.get(tabId).delete(controller);
      }
    }
  }

  async function fetchAvailableModels(customBaseUrl, customApiKey) {
    const config = await loadConfig();
    const url = normalizeModelsUrl(customBaseUrl || config.apiBaseUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);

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

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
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
        reply: reply.slice(0, 60),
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
  function registerContextMenus() {
    if (!ext.contextMenus) return;
    try {
      ext.contextMenus.removeAll(() => {
        ext.contextMenus.create({
          id: 'lt-translate-page',
          title: '使用 LLM 翻译此页',
          contexts: ['page']
        });
        ext.contextMenus.create({
          id: 'lt-translate-selection',
          title: '使用 LLM 翻译选中文本',
          contexts: ['selection']
        });
      });
    } catch (_) {}
  }

  if (ext.runtime && ext.runtime.onInstalled) {
    ext.runtime.onInstalled.addListener(registerContextMenus);
  }
  if (ext.runtime && ext.runtime.onStartup) {
    ext.runtime.onStartup.addListener(registerContextMenus);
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

  ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const tabId = sender && sender.tab ? sender.tab.id : message.tabId;

    if (!message || !message.type) return false;

    if (message.type === 'LT_LLM_TRANSLATE') {
      callOpenAiTranslate({
        text: message.text,
        targetLang: message.targetLang,
        sourceLang: message.sourceLang,
        tabId,
        requestId: message.requestId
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
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === 'LT_UPDATE_BADGE') {
      updateBadge(tabId, message.status, message.text);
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
