export type DisplayMode = 'replace' | 'bilingual';
export type BrowserChromeStyle = 'chromium' | 'firefox';
export type ReasoningEffort = 'default' | 'none' | 'off' | 'on' | 'minimal' | 'low' | 'medium' | 'high';
export type ThemePreference = 'auto' | 'light' | 'dark';
export type ContextMenuMode = 'all' | 'page' | 'selection' | 'none';

export interface ExtensionConfig {
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  topP: number;
  maxInputTokens: number;
  maxTokens: number;
  reasoningEffort: ReasoningEffort;
  timeoutSec: number;
  concurrency: number;
  batchCharLimit: number;
  stream: boolean;
  systemPrompt: string;
  extraBodyJson: string;
  targetLang: string;
  sourceLang: string;
  displayMode: DisplayMode;
  theme: ThemePreference;
  showInfobar: boolean;
  contextMenuMode: ContextMenuMode;
  excludeSelectors: string;
  alwaysTranslateLangs: string[];
  neverTranslateDomains: string[];
  alwaysTranslateDomains: string[];
}

export interface EndpointPreset {
  id: string;
  name: string;
  baseUrl: string;
  defaultModel: string;
  note: string;
}

export const REASONING_EFFORT_OPTIONS: Array<{ value: ReasoningEffort; label: string }> = [
  { value: 'default', label: '不指定（默认）' },
  { value: 'none', label: '无推理 (none)' },
  { value: 'off', label: '关闭推理 (off)' },
  { value: 'on', label: '开启推理 (on)' },
  { value: 'minimal', label: '极低 (minimal)' },
  { value: 'low', label: '低 (low)' },
  { value: 'medium', label: '中 (medium)' },
  { value: 'high', label: '高 (high)' },
];

export const ENDPOINT_PRESETS: EndpointPreset[] = [
  {
    id: 'local80',
    name: '本地网关 (:80)',
    baseUrl: 'http://127.0.0.1:80/v1',
    defaultModel: 'qwen2.5:7b',
    note: '默认本地 80 端口 OpenAI 兼容入口',
  },
  {
    id: 'ollama',
    name: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:7b',
    note: '默认本地端口 11434，无需 API Key',
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    note: 'LM Studio Local Server 默认端口 1234',
  },
  {
    id: 'llamacpp',
    name: 'llama.cpp server',
    baseUrl: 'http://127.0.0.1:8080/v1',
    defaultModel: 'gpt-3.5-turbo',
    note: 'llama-server OpenAI 兼容端点 8080',
  },
  {
    id: 'vllm',
    name: 'vLLM',
    baseUrl: 'http://127.0.0.1:8000/v1',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
    note: '高性能推理服务端口 8000',
  },
];

export const LANGUAGES = [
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
  { code: 'ru_RU', label: '俄文-俄罗斯 (ru_RU)' },
] as const;

export const DEFAULT_SYSTEM_PROMPT =
  'You are a precise browser webpage translation engine. Translate the user text naturally and accurately into {{targetLang}}. Preserve all inline placeholder tokens like [[0]], [[/0]], [[ATOM_0]] and batch segment markers like [SEG 0] exactly as written without translating or altering them. Output only the translated result with no extra commentary.';

export const DEFAULT_EXTENSION_CONFIG: ExtensionConfig = {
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
  alwaysTranslateDomains: [],
};

export function normalizeChatCompletionsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('API 端点地址不能为空');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('API 端点地址格式无效，请包含 http:// 或 https://');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('API 端点仅支持 http:// 或 https:// 协议');
  }

  const pathname = parsed.pathname.replace(/\/+$/, '');
  if (pathname.endsWith('/chat/completions')) {
    return parsed.toString().replace(/\/+$/, '');
  }
  if (pathname.endsWith('/v1')) {
    return `${parsed.origin}${pathname}/chat/completions`;
  }
  if (pathname === '' || pathname === '/') {
    return `${parsed.origin}/v1/chat/completions`;
  }
  return `${parsed.origin}${pathname}/chat/completions`;
}

export function normalizeModelsUrl(rawUrl: string): string {
  const chatUrl = normalizeChatCompletionsUrl(rawUrl);
  return chatUrl.replace(/\/chat\/completions$/, '/models');
}

export function parseExtraBodyJson(extraBodyJson: string): Record<string, unknown> {
  const trimmed = extraBodyJson.trim();
  if (!trimmed) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('额外请求体 JSON 格式错误，请检查引号与逗号');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('额外请求体必须是 JSON 对象（例如 {"keep_alive": "10m"}）');
  }
  return parsed as Record<string, unknown>;
}

export function estimateTokenCount(text: string): number {
  let asciiCount = 0;
  let nonAsciiCount = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) < 128) asciiCount++;
    else nonAsciiCount++;
  }
  return Math.ceil(asciiCount / 3.5 + nonAsciiCount * 1.15);
}

export interface TextSegment {
  id: number;
  text: string;
}

export interface SegmentBatch {
  segments: TextSegment[];
  promptText: string;
}

export function createSegmentBatches(
  segments: TextSegment[],
  batchCharLimit = 1024,
  maxInputTokens = 2048
): SegmentBatch[] {
  const charLimit = Math.max(200, batchCharLimit);
  // Reserve ~350 tokens for system prompt + message envelope
  const tokenLimit = Math.max(256, maxInputTokens - 350);
  const batches: SegmentBatch[] = [];
  let current: TextSegment[] = [];
  let currentChars = 0;
  let currentTokens = 0;

  for (const seg of segments) {
    const cleanText = seg.text.trim();
    if (!cleanText) continue;
    const segTokens = estimateTokenCount(cleanText) + 12;

    if (
      current.length > 0 &&
      (currentChars + cleanText.length > charLimit || currentTokens + segTokens > tokenLimit)
    ) {
      batches.push({
        segments: current,
        promptText: formatSegmentsForPrompt(current),
      });
      current = [];
      currentChars = 0;
      currentTokens = 0;
    }

    current.push({ id: seg.id, text: cleanText });
    currentChars += cleanText.length;
    currentTokens += segTokens;
  }

  if (current.length > 0) {
    batches.push({
      segments: current,
      promptText: formatSegmentsForPrompt(current),
    });
  }

  return batches;
}

export function formatSegmentsForPrompt(segments: TextSegment[]): string {
  if (segments.length === 1) {
    return segments[0].text;
  }
  return segments
    .map((seg, index) => `[SEG ${index}]\n${seg.text}`)
    .join('\n\n');
}

export function parseTranslatedSegments(
  rawResponse: string,
  segments: TextSegment[]
): Map<number, string> {
  const result = new Map<number, string>();
  const cleaned = rawResponse.trim();

  if (segments.length === 1) {
    const singleCleaned = cleaned.replace(/^\[SEG\s+0\]\s*\n?/i, '').trim();
    result.set(segments[0].id, singleCleaned || segments[0].text);
    return result;
  }

  const markerRegex = /\[SEG\s+(\d+)\]\s*\n?/gi;
  const matches: Array<{ idx: number; start: number; contentStart: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = markerRegex.exec(cleaned)) !== null) {
    matches.push({
      idx: Number(match[1]),
      start: match.index,
      contentStart: match.index + match[0].length,
    });
  }

  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i++) {
      const current = matches[i];
      const next = matches[i + 1];
      const slice = cleaned
        .slice(current.contentStart, next ? next.start : cleaned.length)
        .trim();
      const targetSeg = segments[current.idx];
      if (targetSeg && slice) {
        result.set(targetSeg.id, slice);
      }
    }
  }

  if (result.size === 0) {
    const lines = cleaned
      .split(/\n{2,}/)
      .map((l) => l.trim())
      .filter(Boolean);
    segments.forEach((seg, idx) => {
      result.set(seg.id, lines[idx] ?? seg.text);
    });
  } else {
    segments.forEach((seg) => {
      if (!result.has(seg.id)) {
        result.set(seg.id, seg.text);
      }
    });
  }

  return result;
}

export function getLanguageLabel(code: string): string {
  const found = LANGUAGES.find((l) => l.code === code);
  return found ? found.label : code;
}

export function buildChatCompletionsPayload(
  config: ExtensionConfig,
  userContent: string,
  targetLangCode: string,
  streamOverride?: boolean
): Record<string, unknown> {
  const targetLabel = getLanguageLabel(targetLangCode);
  const systemMessage = (config.systemPrompt || DEFAULT_SYSTEM_PROMPT).replace(
    /\{\{targetLang\}\}/g,
    targetLabel
  );
  const extraBody = parseExtraBodyJson(config.extraBodyJson);

  const payload: Record<string, unknown> = {
    model: config.model.trim() || 'qwen2.5:7b',
    temperature: Number(config.temperature),
    top_p: Number(config.topP),
    max_tokens: Number(config.maxTokens),
    stream: streamOverride ?? Boolean(config.stream),
    messages: [
      { role: 'system', content: systemMessage },
      { role: 'user', content: userContent },
    ],
  };

  if (config.reasoningEffort && config.reasoningEffort !== 'default') {
    payload.reasoning_effort = config.reasoningEffort;
  }

  return {
    ...payload,
    ...extraBody,
  };
}

export function stripThinkingTags(text: string): string {
  return String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\|channel>thought[\s\S]*?<channel\|>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .replace(/<\|channel>thought[\s\S]*$/gi, '')
    .trim();
}

export function extractChatResponseText(json: unknown): string {
  const data = json as {
    choices?: Array<{
      text?: string;
      message?: {
        content?: string | Array<{ text?: string } | string> | null;
        reasoning_content?: string;
        reasoning?: string;
      };
    }>;
    response?: string;
  };
  const choice = data?.choices?.[0];
  let raw = '';
  if (choice?.message) {
    const msg = choice.message;
    if (typeof msg.content === 'string') {
      raw = msg.content.trim() ? msg.content : msg.reasoning_content || msg.reasoning || msg.content;
    } else if (Array.isArray(msg.content)) {
      raw = msg.content
        .map((p) => (typeof p === 'string' ? p : p?.text || ''))
        .join('');
    } else if (msg.content == null) {
      raw = msg.reasoning_content || msg.reasoning || '';
    }
  } else if (typeof choice?.text === 'string') {
    raw = choice.text;
  } else if (typeof data?.response === 'string') {
    raw = data.response;
  }
  return stripThinkingTags(raw);
}

export function detectSampleTextLanguage(text: string): string {
  const sample = text.slice(0, 600);
  if (/[\u3040-\u309f\u30a0-\u30ff]/.test(sample)) return 'ja_JP';
  if (/[\uac00-\ud7af]/.test(sample)) return 'ko_KR';
  if (/[\u0400-\u04ff]/.test(sample)) return 'ru_RU';
  if (/[äöüßÄÖÜ]/.test(sample)) return 'de_DE';
  if (/[éèêëàâçùûîïœ]/i.test(sample)) return 'fr_FR';
  if (/[\u4e00-\u9fff]/.test(sample)) return 'zh_CN';
  return 'en_US';
}

export function normalizeAndBalancePlaceholderParts(
  translatedText: string,
  validWrapIds: Iterable<string>
): { parts: string[]; unclosedOpenIndices: Set<number> } {
  const validIds = new Set(validWrapIds);
  let normalized = String(translatedText || '')
    .replace(/\[\[\s*(\d+)\s*\]\]/g, '[[$1]]')
    .replace(/\[\[\s*\/\s*(\d+)\s*\]\]/g, '[[/$1]]')
    .replace(/\[\[\s*(ATOM_\d+)\s*\]\]/g, '[[$1]]')
    .replace(/^\s*\[SEG\s+\d+\]\s*:?\s*/i, '');

  normalized = normalized
    .replace(/\[\[\s*(\d+)\s*\]\]|\[\[\s*(\d+)\s*\]/g, (_full, exactId, halfOpenId) => {
      if (exactId !== undefined) return `[[${exactId}]]`;
      return validIds.has(halfOpenId) ? `[[${halfOpenId}]]` : '';
    })
    .replace(
      /\[\[\s*\/\s*(\d+)\s*\]\]|\[\s*\/\s*(\d+)\s*\]\]|\[\s*\/\s*(\d+)\s*\]/g,
      (_full, doubleId, halfCloseId, singleId) => {
        if (doubleId !== undefined) return `[[/${doubleId}]]`;
        const id = halfCloseId !== undefined ? halfCloseId : singleId;
        return validIds.has(id) ? `[[/${id}]]` : '';
      }
    );

  const tokenRegex = /(\[\[ATOM_\d+\]\]|\[\[\d+\]\]|\[\[\/\d+\]\])/g;
  const parts = normalized.split(tokenRegex).filter(Boolean);
  const simStack: Array<{ id: string; partIndex: number }> = [];

  for (let idx = 0; idx < parts.length; idx++) {
    const part = parts[idx];
    const openMatch = part.match(/^\[\[(\d+)\]\]$/);
    if (openMatch) {
      const id = openMatch[1];
      if (validIds.has(id)) {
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

  return {
    parts,
    unclosedOpenIndices: new Set(simStack.map((item) => item.partIndex)),
  };
}

export function resolveContextMenuVisibility(mode?: ContextMenuMode | string): {
  page: boolean;
  selection: boolean;
} {
  if (mode === 'none') return { page: false, selection: false };
  if (mode === 'page') return { page: true, selection: false };
  if (mode === 'selection') return { page: false, selection: true };
  return { page: true, selection: true };
}


