export interface SampleBlock {
  id: number;
  tag: 'h1' | 'h2' | 'p' | 'li';
  sourceHtml: string;
  sourcePlain: string;
  demoZhCN: string;
  demoZhTW: string;
  demoEn: string;
}

export interface SamplePage {
  id: string;
  title: string;
  url: string;
  hostname: string;
  langCode: string;
  langName: string;
  blocks: SampleBlock[];
  codeSample?: string;
}

export const SAMPLE_PAGES: SamplePage[] = [
  {
    id: 'en-docs',
    title: 'Local Inference in Browser Extensions',
    url: 'https://developer.example.local/docs/local-llm-extensions',
    hostname: 'developer.example.local',
    langCode: 'en_US',
    langName: '英文-美国 (en_US)',
    blocks: [
      {
        id: 1,
        tag: 'h1',
        sourceHtml: 'Running Local Language Models for Private Page Translation',
        sourcePlain: 'Running Local Language Models for Private Page Translation',
        demoZhCN: '使用本地大语言模型实现隐私安全的网页翻译',
        demoZhTW: '使用本地大語言模型實現隱私安全的網頁翻譯',
        demoEn: 'Running Local Language Models for Private Page Translation',
      },
      {
        id: 2,
        tag: 'p',
        sourceHtml:
          'Modern OpenAI-compatible servers such as Ollama and LM Studio expose a local <code>/v1/chat/completions</code> endpoint over HTTP, allowing Manifest V2 extensions to translate webpages without sending browsing history to third-party clouds.',
        sourcePlain:
          'Modern OpenAI-compatible servers such as Ollama and LM Studio expose a local [[ATOM_0]] endpoint over HTTP, allowing Manifest V2 extensions to translate webpages without sending browsing history to third-party clouds.',
        demoZhCN:
          '现代 OpenAI 兼容服务端（例如 Ollama 与 LM Studio）通过 HTTP 提供本地 <code>/v1/chat/completions</code> 接口，使 Manifest V2 扩展无需将浏览历史发送至第三方云端即可完成网页翻译。',
        demoZhTW:
          '現代 OpenAI 相容伺服端（例如 Ollama 與 LM Studio）透過 HTTP 提供本地 <code>/v1/chat/completions</code> 介面，使 Manifest V2 擴充功能無需將瀏覽歷史傳送至第三方雲端即可完成網頁翻譯。',
        demoEn:
          'Modern OpenAI-compatible servers such as Ollama and LM Studio expose a local <code>/v1/chat/completions</code> endpoint over HTTP, allowing Manifest V2 extensions to translate webpages without sending browsing history to third-party clouds.',
      },
      {
        id: 3,
        tag: 'h2',
        sourceHtml: 'Preserving Inline Links and Code Blocks',
        sourcePlain: 'Preserving Inline Links and Code Blocks',
        demoZhCN: '保留行内链接与代码块结构',
        demoZhTW: '保留行內連結與程式碼區塊結構',
        demoEn: 'Preserving Inline Links and Code Blocks',
      },
      {
        id: 4,
        tag: 'p',
        sourceHtml:
          'Before dispatching text to the model, the content script replaces inline elements with structural placeholders and keeps <code>&lt;pre&gt;</code> blocks untouched. Review the <a href="#manifest" class="underline text-blue-600">Manifest V2 permission specification</a> for host access details.',
        sourcePlain:
          'Before dispatching text to the model, the content script replaces inline elements with structural placeholders and keeps [[ATOM_0]] blocks untouched. Review the [[0]]Manifest V2 permission specification[[/0]] for host access details.',
        demoZhCN:
          '在将文本发送给模型前，内容脚本会用结构占位符保护行内元素，并保持 <code>&lt;pre&gt;</code> 代码块原样不动。可参阅 <a href="#manifest" class="underline text-blue-600">Manifest V2 权限规范</a> 了解主机访问详情。',
        demoZhTW:
          '在將文字傳送給模型前，內容腳本會使用結構佔位符保護行內元素，並保持 <code>&lt;pre&gt;</code> 程式碼區塊原樣不動。可參閱 <a href="#manifest" class="underline text-blue-600">Manifest V2 權限規範</a> 了解主機存取詳情。',
        demoEn:
          'Before dispatching text to the model, the content script replaces inline elements with structural placeholders and keeps <code>&lt;pre&gt;</code> blocks untouched. Review the <a href="#manifest" class="underline text-blue-600">Manifest V2 permission specification</a> for host access details.',
      },
      {
        id: 5,
        tag: 'li',
        sourceHtml:
          'Viewport-first scheduling prioritizes paragraphs currently visible on screen so readers start reading immediately.',
        sourcePlain:
          'Viewport-first scheduling prioritizes paragraphs currently visible on screen so readers start reading immediately.',
        demoZhCN: '视口优先调度会先翻译当前屏幕可见段落，让用户无需等待整页完成即可开始阅读。',
        demoZhTW: '視口優先排程會先翻譯當前螢幕可見段落，讓使用者無需等待整頁完成即可開始閱讀。',
        demoEn:
          'Viewport-first scheduling prioritizes paragraphs currently visible on screen so readers start reading immediately.',
      },
    ],
    codeSample: `// Background fetch to local OpenAI-compatible server (no CORS issues in MV2)\nfetch("http://localhost:11434/v1/chat/completions", {\n  method: "POST",\n  headers: { "Content-Type": "application/json" },\n  body: JSON.stringify({ model: "qwen2.5:7b", temperature: 0.2, messages })\n});`,
  },
  {
    id: 'ja-article',
    title: 'ブラウザ標準UIに馴染む翻訳拡張の設計',
    url: 'https://news.example.jp.local/tech/firefox-chromium-translate',
    hostname: 'news.example.jp.local',
    langCode: 'ja_JP',
    langName: '日文-日本 (ja_JP)',
    blocks: [
      {
        id: 1,
        tag: 'h1',
        sourceHtml: 'Firefox 140とChromium 120で動作するローカルLLM翻訳',
        sourcePlain: 'Firefox 140とChromium 120で動作するローカルLLM翻訳',
        demoZhCN: '兼容 Firefox 140 与 Chromium 120 的本地大语言模型网页翻译',
        demoZhTW: '相容 Firefox 140 與 Chromium 120 的本地大語言模型網頁翻譯',
        demoEn: 'Local LLM Web Translation Running on Firefox 140 and Chromium 120',
      },
      {
        id: 2,
        tag: 'p',
        sourceHtml:
          '近年のブラウザは標準でページ翻訳機能を備えていますが、機密文書や社内ドキュメントでは外部クラウドへテキストを送信できないケースが多く存在します。',
        sourcePlain:
          '近年のブラウザは標準でページ翻訳機能を備えていますが、機密文書や社内ドキュメントでは外部クラウドへテキストを送信できないケースが多く存在します。',
        demoZhCN:
          '尽管现代浏览器普遍内置了网页翻译功能，但在处理机密文档或企业内网资料时，往往无法将文本内容发送至外部云端服务器。',
        demoZhTW:
          '儘管現代瀏覽器普遍內建了網頁翻譯功能，但在處理機密文件或企業內網資料時，往往無法將文字內容傳送至外部雲端伺服器。',
        demoEn:
          'While modern browsers include built-in translation, confidential documents and internal portals often prohibit sending text to external clouds.',
      },
      {
        id: 3,
        tag: 'p',
        sourceHtml:
          'Manifest V2のイベントページを経由することで、ローカルホスト上の推論サーバーへ直接リクエストを送信し、原文と訳文を瞬時に切り替えることができます。',
        sourcePlain:
          'Manifest V2のイベントページを経由することで、ローカルホスト上の推論サーバーへ直接リクエストを送信し、原文と訳文を瞬時に切り替えることができます。',
        demoZhCN:
          '通过 Manifest V2 后台事件页，扩展程序可直接向本机推理服务器发送请求，并在原文、译文与双语对照之间瞬时切换。',
        demoZhTW:
          '透過 Manifest V2 背景事件頁，擴充功能可直接向本機推論伺服器傳送請求，並在原文、譯文與雙語對照之間瞬時切換。',
        demoEn:
          'Through a Manifest V2 background page, the extension calls localhost inference servers directly and switches instantaneously between original and translated views.',
      },
    ],
  },
  {
    id: 'de-blog',
    title: 'Lokale Sprachmodelle im Browser-Alltag',
    url: 'https://engineering.example.de.local/artikel/lokale-uebersetzung',
    hostname: 'engineering.example.de.local',
    langCode: 'de_DE',
    langName: '德文-德国 (de_DE)',
    blocks: [
      {
        id: 1,
        tag: 'h1',
        sourceHtml: 'Datenschutzfreundliche Web-Übersetzung mit llama.cpp',
        sourcePlain: 'Datenschutzfreundliche Web-Übersetzung mit llama.cpp',
        demoZhCN: '基于 llama.cpp 的隐私友好型网页翻译方案',
        demoZhTW: '基於 llama.cpp 的隱私友好型網頁翻譯方案',
        demoEn: 'Privacy-Friendly Web Translation Powered by llama.cpp',
      },
      {
        id: 2,
        tag: 'p',
        sourceHtml:
          'Durch die Bündelung kurzer Absätze in kompakte Stapel reduziert sich die Anzahl der HTTP-Anfragen erheblich, was besonders auf lokalen GPUs spürbare Geschwindigkeitsvorteile bringt.',
        sourcePlain:
          'Durch die Bündelung kurzer Absätze in kompakte Stapel reduziert sich die Anzahl der HTTP-Anfragen erheblich, was besonders auf lokalen GPUs spürbare Geschwindigkeitsvorteile bringt.',
        demoZhCN:
          '通过将简短段落合并为紧凑批次，可大幅减少 HTTP 请求往返次数，在本地 GPU 推理场景下带来显著的速度提升。',
        demoZhTW:
          '透過將簡短段落合併為緊湊批次，可大幅減少 HTTP 請求往返次數，在本地 GPU 推論場景下帶來顯著的速度提升。',
        demoEn:
          'Bundling short paragraphs into compact batches dramatically cuts HTTP round-trips, yielding noticeable speedups on local GPUs.',
      },
      {
        id: 3,
        tag: 'p',
        sourceHtml:
          'Parameter wie <code>temperature</code> und <code>top_p</code> lassen sich direkt im Einstellungsmenü für jedes Modell feinabstimmen.',
        sourcePlain:
          'Parameter wie [[ATOM_0]] und [[ATOM_1]] lassen sich direkt im Einstellungsmenü für jedes Modell feinabstimmen.',
        demoZhCN:
          '诸如 <code>temperature</code> 与 <code>top_p</code> 等推理参数均可在设置面板中针对不同模型进行精细调节。',
        demoZhTW:
          '諸如 <code>temperature</code> 與 <code>top_p</code> 等推論參數均可在設定面板中針對不同模型進行精細調節。',
        demoEn:
          'Parameters such as <code>temperature</code> and <code>top_p</code> can be fine-tuned per model directly inside the settings menu.',
      },
    ],
  },
];
