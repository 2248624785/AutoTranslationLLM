/* Cross-browser MV2 shared config & WebExtension API shim (Firefox 140 + Chromium 120) */
(function (globalScope) {
  'use strict';

  const DEFAULT_SYSTEM_PROMPT =
    'You are a precise browser webpage translation engine. Translate the user text naturally and accurately into {{targetLang}}. Preserve all batch markers like [SEG 0] and inline placeholders like [[0]]...[[/0]] and [[ATOM_0]] exactly: always wrap the translated link/styled phrase with the matching [[n]] and [[/n]] tags (Example: "See [[0]]documentation[[/0]]." -> "请参阅[[0]]文档[[/0]]。"). Output only the translated text with no extra commentary.';

  const DEFAULT_CONFIG = {
    apiBaseUrl: 'http://127.0.0.1:80/v1',
    apiKey: '',
    model: 'qwen2.5:7b',
    temperature: 1,
    topP: 0.95,
    maxInputTokens: 2048,
    maxTokens: 8192,
    reasoningEffort: 'default',
    timeoutSec: 360,
    concurrency: 2,
    batchCharLimit: 1024,
    stream: false,
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    extraBodyJson: '',
    targetLang: 'zh_CN',
    sourceLang: 'auto',
    displayMode: 'replace',
    theme: 'auto',
    showInfobar: true,
    contextMenuMode: 'all',
    excludeSelectors:
      'code, pre, kbd, samp, var, script, style, noscript, textarea, input, select, svg, [translate="no"], .notranslate',
    alwaysTranslateLangs: [],
    neverTranslateDomains: [],
    alwaysTranslateDomains: []
  };

  const REASONING_EFFORT_OPTIONS = [
    { value: 'default', label: '不指定（默认）' },
    { value: 'none', label: '无推理 (none)' },
    { value: 'off', label: '关闭推理 (off)' },
    { value: 'on', label: '开启推理 (on)' },
    { value: 'minimal', label: '极低 (minimal)' },
    { value: 'low', label: '低 (low)' },
    { value: 'medium', label: '中 (medium)' },
    { value: 'high', label: '高 (high)' },
    { value: 'xhigh', label: '超高 (xhigh)' }
  ];

  const ENDPOINT_PRESETS = [
    {
      id: 'local80',
      name: '本地网关 (:80)',
      baseUrl: 'http://127.0.0.1:80/v1',
      defaultModel: 'qwen2.5:7b'
    },
    {
      id: 'ollama',
      name: 'Ollama',
      baseUrl: 'http://localhost:11434/v1',
      defaultModel: 'qwen2.5:7b'
    },
    {
      id: 'lmstudio',
      name: 'LM Studio',
      baseUrl: 'http://127.0.0.1:1234/v1',
      defaultModel: 'local-model'
    },
    {
      id: 'llamacpp',
      name: 'llama.cpp server',
      baseUrl: 'http://127.0.0.1:8080/v1',
      defaultModel: 'gpt-3.5-turbo'
    },
    {
      id: 'vllm',
      name: 'vLLM',
      baseUrl: 'http://127.0.0.1:8000/v1',
      defaultModel: 'Qwen/Qwen2.5-7B-Instruct'
    }
  ];

  const LANGUAGES = [
    { code: 'auto', label: '自动检测 (Auto)' },
    { code: 'zh_CN', label: '中文-中国内地 (zh_CN)' },
    { code: 'zh_TW', label: '中文-中国台湾 (zh_TW)' },
    { code: 'en_US', label: '英文-美国 (en_US)' },
    { code: 'en_GB', label: '英文-英国 (en_GB)' },
    { code: 'ja_JP', label: '日文-日本 (ja_JP)' },
    { code: 'ko_KR', label: '韩文-韩国 (ko_KR)' },
    { code: 'fr_FR', label: '法文-法国 (fr_FR)' },
    { code: 'de_DE', label: '德文-德国 (de_DE)' },
    { code: 'es_ES', label: '西班牙文-西班牙 (es_ES)' },
    { code: 'ru_RU', label: '俄文-俄罗斯 (ru_RU)' }
  ];

  function getLanguageLabel(code) {
    const found = LANGUAGES.find((item) => item.code === code);
    return found ? found.label : code;
  }

  function estimateTokenCount(text) {
    let asciiCount = 0;
    let nonAsciiCount = 0;
    const str = String(text || '');
    for (let i = 0; i < str.length; i++) {
      if (str.charCodeAt(i) < 128) asciiCount++;
      else nonAsciiCount++;
    }
    return Math.ceil(asciiCount / 3.5 + nonAsciiCount * 1.15);
  }

  function normalizeChatCompletionsUrl(rawUrl) {
    const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
    if (!trimmed) {
      throw new Error('API 端点地址不能为空');
    }
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('API 端点仅支持 http:// 或 https://');
    }
    const pathname = parsed.pathname.replace(/\/+$/, '');
    if (pathname.endsWith('/chat/completions')) {
      return parsed.toString().replace(/\/+$/, '');
    }
    if (pathname.endsWith('/v1')) {
      return parsed.origin + pathname + '/chat/completions';
    }
    if (pathname === '' || pathname === '/') {
      return parsed.origin + '/v1/chat/completions';
    }
    return parsed.origin + pathname + '/chat/completions';
  }

  function normalizeModelsUrl(rawUrl) {
    return normalizeChatCompletionsUrl(rawUrl).replace(/\/chat\/completions$/, '/models');
  }

  function parseExtraBodyJson(rawJson) {
    const trimmed = String(rawJson || '').trim();
    if (!trimmed) return {};
    const parsed = JSON.parse(trimmed);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('额外请求体必须是 JSON 对象');
    }
    return parsed;
  }

  const ext = typeof chrome !== 'undefined' ? chrome : globalScope.browser;

  function promisify(fn, ctx) {
    return function (...args) {
      return new Promise((resolve, reject) => {
        try {
          const maybePromise = fn.call(ctx, ...args, (result) => {
            const err = ext && ext.runtime && ext.runtime.lastError;
            if (err) {
              reject(new Error(err.message || String(err)));
            } else {
              resolve(result);
            }
          });
          if (maybePromise && typeof maybePromise.then === 'function') {
            maybePromise.then(resolve, reject);
          }
        } catch (error) {
          reject(error);
        }
      });
    };
  }

  const storageArea = ext && ext.storage ? (ext.storage.local || ext.storage.sync) : null;

  async function loadConfig() {
    if (!storageArea) return { ...DEFAULT_CONFIG };
    const getAsync = promisify(storageArea.get, storageArea);
    const stored = await getAsync({ atlConfig: DEFAULT_CONFIG });
    return { ...DEFAULT_CONFIG, ...(stored && stored.atlConfig ? stored.atlConfig : {}) };
  }

  async function saveConfig(patch) {
    const current = await loadConfig();
    const next = { ...current, ...patch };
    if (storageArea) {
      const setAsync = promisify(storageArea.set, storageArea);
      await setAsync({ atlConfig: next });
    }
    return next;
  }

  async function sendRuntimeMessage(message) {
    const sendAsync = promisify(ext.runtime.sendMessage, ext.runtime);
    return sendAsync(message);
  }

  async function sendTabMessage(tabId, message) {
    const sendAsync = promisify(ext.tabs.sendMessage, ext.tabs);
    return sendAsync(tabId, message);
  }

  async function getActiveTab() {
    const queryAsync = promisify(ext.tabs.query, ext.tabs);
    const tabs = await queryAsync({ active: true, currentWindow: true });
    return tabs && tabs[0] ? tabs[0] : null;
  }

  globalScope.LocalTranslateShared = {
    DEFAULT_CONFIG,
    DEFAULT_SYSTEM_PROMPT,
    REASONING_EFFORT_OPTIONS,
    ENDPOINT_PRESETS,
    LANGUAGES,
    getLanguageLabel,
    estimateTokenCount,
    normalizeChatCompletionsUrl,
    normalizeModelsUrl,
    parseExtraBodyJson,
    loadConfig,
    saveConfig,
    sendRuntimeMessage,
    sendTabMessage,
    getActiveTab,
    ext
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
