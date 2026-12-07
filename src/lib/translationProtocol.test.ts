import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EXTENSION_CONFIG,
  LANGUAGES,
  buildChatCompletionsPayload,
  createSegmentBatches,
  detectSampleTextLanguage,
  extractChatResponseText,
  normalizeAndBalancePlaceholderParts,
  normalizeChatCompletionsUrl,
  normalizeModelsUrl,
  parseExtraBodyJson,
  parseTranslatedSegments,
  resolveContextMenuVisibility,
  stripThinkingTags,
} from './translationProtocol';

test('DEFAULT_EXTENSION_CONFIG matches updated user defaults', () => {
  assert.equal(DEFAULT_EXTENSION_CONFIG.apiBaseUrl, 'http://127.0.0.1:80/v1');
  assert.equal(DEFAULT_EXTENSION_CONFIG.displayMode, 'replace');
  assert.equal(DEFAULT_EXTENSION_CONFIG.maxInputTokens, 2048);
  assert.equal(DEFAULT_EXTENSION_CONFIG.batchCharLimit, 1024);
  assert.equal(DEFAULT_EXTENSION_CONFIG.temperature, 1);
  assert.equal(DEFAULT_EXTENSION_CONFIG.topP, 0.95);
  assert.equal(DEFAULT_EXTENSION_CONFIG.timeoutSec, 360);
  assert.equal(DEFAULT_EXTENSION_CONFIG.targetLang, 'zh_CN');
  assert.equal(DEFAULT_EXTENSION_CONFIG.reasoningEffort, 'default');
  assert.equal(DEFAULT_EXTENSION_CONFIG.showInfobar, true);
  assert.equal(DEFAULT_EXTENSION_CONFIG.contextMenuMode, 'all');
});

test('LANGUAGES include ISO 3166 country/region codes', () => {
  assert.equal(LANGUAGES.find((l) => l.code === 'en_US')?.label, '英文-美国 (en_US)');
  assert.equal(LANGUAGES.find((l) => l.code === 'zh_CN')?.label, '中文-中国内地 (zh_CN)');
});

test('normalizeChatCompletionsUrl handles base, /v1, and full completion URLs', () => {
  assert.equal(
    normalizeChatCompletionsUrl('http://127.0.0.1:80'),
    'http://127.0.0.1/v1/chat/completions'
  );
  assert.equal(
    normalizeChatCompletionsUrl('http://127.0.0.1:1234/v1/'),
    'http://127.0.0.1:1234/v1/chat/completions'
  );
  assert.equal(
    normalizeChatCompletionsUrl('https://my-llm.example.com/api/v1/chat/completions'),
    'https://my-llm.example.com/api/v1/chat/completions'
  );
  assert.throws(() => normalizeChatCompletionsUrl(''), /不能为空/);
  assert.throws(() => normalizeChatCompletionsUrl('ftp://localhost:11434'), /仅支持/);
});

test('normalizeModelsUrl maps chat URL to /models', () => {
  assert.equal(
    normalizeModelsUrl('http://127.0.0.1:80/v1'),
    'http://127.0.0.1/v1/models'
  );
});

test('parseExtraBodyJson validates JSON objects strictly', () => {
  assert.deepEqual(parseExtraBodyJson(''), {});
  assert.deepEqual(parseExtraBodyJson('{"keep_alive": "10m", "think": false}'), {
    keep_alive: '10m',
    think: false,
  });
  assert.throws(() => parseExtraBodyJson('[1, 2]'), /JSON 对象/);
  assert.throws(() => parseExtraBodyJson('{invalid}'), /格式错误/);
});

test('createSegmentBatches & parseTranslatedSegments respect char and input token limits', () => {
  const segments = [
    { id: 10, text: 'First paragraph about web browsers.' },
    { id: 11, text: 'Second paragraph about local models.' },
    { id: 12, text: 'Third paragraph with [[0]]link[[/0]].' },
  ];

  const batches = createSegmentBatches(segments, 1024, 2048);
  assert.equal(batches.length, 1);

  const tightTokenBatches = createSegmentBatches(
    [
      { id: 1, text: 'A'.repeat(1200) },
      { id: 2, text: 'B'.repeat(1200) },
    ],
    5000,
    700
  );
  assert.equal(tightTokenBatches.length, 2);

  const mockReply = `[SEG 0]\n第一段关于浏览器。\n\n[SEG 1]\n第二段关于本地模型。\n\n[SEG 2]\n第三段带有 [[0]]链接[[/0]]。`;
  const parsed = parseTranslatedSegments(mockReply, batches[0].segments);
  assert.equal(parsed.get(10), '第一段关于浏览器。');
  assert.equal(parsed.get(11), '第二段关于本地模型。');
  assert.equal(parsed.get(12), '第三段带有 [[0]]链接[[/0]]。');
});

test('buildChatCompletionsPayload merges reasoning_effort and extra body cleanly', () => {
  const omittedDefault = buildChatCompletionsPayload(
    DEFAULT_EXTENSION_CONFIG,
    'Hello',
    'zh_CN'
  );
  assert.equal('reasoning_effort' in omittedDefault, false);

  const payload = buildChatCompletionsPayload(
    {
      ...DEFAULT_EXTENSION_CONFIG,
      model: 'qwen2.5:14b',
      temperature: 1,
      topP: 0.95,
      maxTokens: 8192,
      reasoningEffort: 'low',
      extraBodyJson: '{"keep_alive": "5m"}',
    },
    'Hello world',
    'zh_CN'
  );

  assert.equal(payload.model, 'qwen2.5:14b');
  assert.equal(payload.temperature, 1);
  assert.equal(payload.top_p, 0.95);
  assert.equal(payload.max_tokens, 8192);
  assert.equal(payload.reasoning_effort, 'low');
  assert.equal(payload.keep_alive, '5m');

  const gemmaOff = buildChatCompletionsPayload(
    { ...DEFAULT_EXTENSION_CONFIG, reasoningEffort: 'off' },
    'Hello',
    'zh_CN'
  );
  const gemmaOn = buildChatCompletionsPayload(
    { ...DEFAULT_EXTENSION_CONFIG, reasoningEffort: 'on' },
    'Hello',
    'zh_CN'
  );
  assert.equal(gemmaOff.reasoning_effort, 'off');
  assert.equal(gemmaOn.reasoning_effort, 'on');
});

test('detectSampleTextLanguage returns ISO3166 language codes', () => {
  assert.equal(detectSampleTextLanguage('Browser architecture and rendering pipeline'), 'en_US');
  assert.equal(detectSampleTextLanguage('ローカル大規模言語モデルでウェブページを翻訳します'), 'ja_JP');
  assert.equal(detectSampleTextLanguage('Große Sprachmodelle für lokale Übersetzungen'), 'de_DE');
  assert.equal(detectSampleTextLanguage('本地大语言模型网页翻译扩展程序'), 'zh_CN');
});

test('stripThinkingTags and extractChatResponseText handle Qwen <think> and Gemma 4 channel tags', () => {
  assert.equal(
    stripThinkingTags('<think>internal</think>\n你好世界'),
    '你好世界'
  );
  assert.equal(
    stripThinkingTags('<|channel>thought\nLet me translate...\n<channel|>译文结果'),
    '译文结果'
  );
  assert.equal(
    extractChatResponseText({
      choices: [{ message: { content: null, reasoning_content: '兜底文本' } }],
    }),
    '兜底文本'
  );
});

test('normalizeAndBalancePlaceholderParts detects unclosed openings and repairs malformed brackets safely', () => {
  const unclosedLink = normalizeAndBalancePlaceholderParts(
    '[[0]]乔治·华盛顿在18世纪被描绘了数次。例如[[5]]雅典图画馆肖像[[/5]]，引用[1]。',
    ['0', '5']
  );
  assert.equal(unclosedLink.parts[0], '[[0]]');
  assert.equal(unclosedLink.unclosedOpenIndices.has(0), true);
  assert.equal(unclosedLink.unclosedOpenIndices.has(unclosedLink.parts.indexOf('[[5]]')), false);
  assert.equal(unclosedLink.parts.join('').includes('[1]'), true);

  const repairedBrackets = normalizeAndBalancePlaceholderParts(
    '[[0]第一段[/0] 以及 [[1]]第二段[/1]] 还有 [/99]',
    ['0', '1']
  );
  assert.deepEqual(repairedBrackets.parts, ['[[0]]', '第一段', '[[/0]]', ' 以及 ', '[[1]]', '第二段', '[[/1]]', ' 还有 ']);
  assert.equal(repairedBrackets.unclosedOpenIndices.size, 0);
});

test('resolveContextMenuVisibility maps all, page, selection, and none modes accurately', () => {
  assert.deepEqual(resolveContextMenuVisibility('all'), { page: true, selection: true });
  assert.deepEqual(resolveContextMenuVisibility('page'), { page: true, selection: false });
  assert.deepEqual(resolveContextMenuVisibility('selection'), { page: false, selection: true });
  assert.deepEqual(resolveContextMenuVisibility('none'), { page: false, selection: false });
  assert.deepEqual(resolveContextMenuVisibility(undefined), { page: true, selection: true });
});
