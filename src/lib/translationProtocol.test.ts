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
  parsePartialTranslatedSegments,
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

test('normalizeAndBalancePlaceholderParts detects unclosed openings, repairs malformed brackets, and auto-closes bounded phrases safely', () => {
  // Long multi-sentence unclosed [[0]] must be dropped so it never swallows the whole paragraph
  const unclosedLong = normalizeAndBalancePlaceholderParts(
    '[[0]]乔治·华盛顿在18世纪被描绘了数次。例如[[5]]雅典图画馆肖像[[/5]]，引用[1]。',
    ['0', '5'],
    { wrapSourceLengths: { '0': 25, '5': 10 } }
  );
  assert.equal(unclosedLong.parts[0], '[[0]]');
  assert.equal(unclosedLong.unclosedOpenIndices.has(0), true);
  assert.equal(unclosedLong.unclosedOpenIndices.has(unclosedLong.parts.indexOf('[[5]]')), false);
  assert.equal(unclosedLong.parts.join('').includes('[1]'), true);

  // Short bounded unclosed [[0]] / [[1]] before next tag or clause end auto-closes cleanly
  const unclosedHatnote = normalizeAndBalancePlaceholderParts(
    '"HK"重定向至此处。其他用途，请参阅[[0]]香港（歧义词）和[[1]]HK（歧义词）。',
    ['0', '1'],
    { wrapSourceLengths: { '0': 26, '1': 19 } }
  );
  assert.equal(unclosedHatnote.unclosedOpenIndices.size, 0);
  assert.equal(
    unclosedHatnote.parts.join(''),
    '"HK"重定向至此处。其他用途，请参阅[[0]]香港（歧义词）[[/0]]和[[1]]HK（歧义词）[[/1]]。'
  );

  // Repairs malformed brackets and cleans stray ]] artifacts without breaking [16] citations
  const repairedBrackets = normalizeAndBalancePlaceholderParts(
    '[[0]第一段[/0] 以及 [1]]第二段[[/1 还有 1941]] 与 [16]',
    ['0', '1']
  );
  assert.deepEqual(repairedBrackets.parts, [
    '[[0]]',
    '第一段',
    '[[/0]]',
    ' 以及 ',
    '[[1]]',
    '第二段',
    '[[/1]]',
    ' 还有 1941 与 [16]',
  ]);
  assert.equal(repairedBrackets.unclosedOpenIndices.size, 0);

  // Protects valid tokens adjacent to literal '[' or ']' (e.g. [[1]][[2]][[[/2]]e[[3]]][[/3]][[/1]])
  const preservedNestedCite = normalizeAndBalancePlaceholderParts(
    '[[1]][[2]][[[/2]]e[[3]]][[/3]][[/1]]',
    ['1', '2', '3']
  );
  assert.deepEqual(preservedNestedCite.parts, [
    '[[1]]',
    '[[2]]',
    '[',
    '[[/2]]',
    'e',
    '[[3]]',
    ']',
    '[[/3]]',
    '[[/1]]',
  ]);

  // Repairs CJK-adjacent broken closing tags ([[/8至) and [/1e[[2] leaks cleanly
  const cjkClosingAndBracketLeak = normalizeAndBalancePlaceholderParts(
    '时间为[[8]]1941[[/8至[[9]]1945[[/9]]，香港[[1]][/1e[[2]中国',
    ['1', '2', '8', '9']
  );
  assert.equal(cjkClosingAndBracketLeak.parts.join(''), '时间为[[8]]1941[[/8]]至[[9]]1945[[/9]]，香港[[1]][[/1]]e[[2]]中国[[/2]]');
  const plainLeakText = cjkClosingAndBracketLeak.parts.filter((p) => !p.startsWith('[[')).join('');
  assert.equal(plainLeakText, '时间为1941至1945，香港e中国');
});

test('parsePartialTranslatedSegments streams complete and in-progress segments incrementally', () => {
  const segs = [
    { id: 1, text: 'First sentence.' },
    { id: 2, text: 'Second sentence.' },
    { id: 3, text: 'Third sentence.' },
  ];

  const partial = parsePartialTranslatedSegments(
    '[SEG 0]\n第一句。\n\n[SEG 1]\n第二句正在生成[[0',
    segs
  );
  assert.deepEqual(partial.get(1), { text: '第一句。', complete: true });
  assert.deepEqual(partial.get(2), { text: '第二句正在生成', complete: false });
  assert.equal(partial.has(3), false);

  const singlePartial = parsePartialTranslatedSegments('第一段流式输出[SEG', [{ id: 9, text: 'Single block.' }]);
  assert.deepEqual(singlePartial.get(9), { text: '第一段流式输出', complete: false });
});

test('resolveContextMenuVisibility maps all, page, selection, and none modes accurately', () => {
  assert.deepEqual(resolveContextMenuVisibility('all'), { page: true, selection: true });
  assert.deepEqual(resolveContextMenuVisibility('page'), { page: true, selection: false });
  assert.deepEqual(resolveContextMenuVisibility('selection'), { page: false, selection: true });
  assert.deepEqual(resolveContextMenuVisibility('none'), { page: false, selection: false });
  assert.deepEqual(resolveContextMenuVisibility(undefined), { page: true, selection: true });
});
