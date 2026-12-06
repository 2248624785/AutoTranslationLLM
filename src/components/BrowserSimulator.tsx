import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Languages,
  Lock,
  RotateCw,
  Settings,
  X,
} from 'lucide-react';
import { SAMPLE_PAGES, type SampleBlock } from '../data/samplePages';
import {
  type BrowserChromeStyle,
  type DisplayMode,
  type ExtensionConfig,
  LANGUAGES,
  buildChatCompletionsPayload,
  createSegmentBatches,
  getLanguageLabel,
  normalizeChatCompletionsUrl,
  parseTranslatedSegments,
} from '../lib/translationProtocol';

interface BrowserSimulatorProps {
  config: ExtensionConfig;
  onUpdateConfig: (patch: Partial<ExtensionConfig>) => void;
  onOpenOptions: () => void;
}

type SimStatus = 'idle' | 'translating' | 'translated' | 'error';
type ViewMode = DisplayMode | 'original';

function renderSafeInlineMarkup(markup: string): React.ReactNode {
  const parts = markup.split(/(<code>[\s\S]*?<\/code>|<a\b[^>]*>[\s\S]*?<\/a>)/g);
  return parts.map((part, idx) => {
    const codeMatch = part.match(/^<code>([\s\S]*?)<\/code>$/);
    if (codeMatch) {
      const decoded = codeMatch[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      return (
        <code
          key={idx}
          className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[0.88em] text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          {decoded}
        </code>
      );
    }
    const linkMatch = part.match(/^<a\b[^>]*>([\s\S]*?)<\/a>$/);
    if (linkMatch) {
      return (
        <a
          key={idx}
          href="#manifest"
          onClick={(e) => e.preventDefault()}
          className="text-blue-600 underline decoration-blue-300 underline-offset-2 hover:text-blue-700 dark:text-blue-400 dark:decoration-blue-700 dark:hover:text-blue-300"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function getDemoTranslation(block: SampleBlock, targetLang: string): string {
  if (targetLang === 'zh_TW') return block.demoZhTW;
  if (targetLang === 'en_US' || targetLang === 'en_GB') return block.demoEn;
  return block.demoZhCN;
}

export default function BrowserSimulator({
  config,
  onUpdateConfig,
  onOpenOptions,
}: BrowserSimulatorProps) {
  const [chromeStyle, setChromeStyle] = useState<BrowserChromeStyle>('chromium');
  const [sampleId, setSampleId] = useState<string>(SAMPLE_PAGES[0].id);
  const [popupOpen, setPopupOpen] = useState<boolean>(true);
  const [engineMode, setEngineMode] = useState<'demo' | 'live'>('demo');
  const [simStatus, setSimStatus] = useState<SimStatus>('idle');
  const [viewMode, setViewMode] = useState<ViewMode>(config.displayMode);
  const [prefMode, setPrefMode] = useState<DisplayMode>(config.displayMode);
  const [sourceLang, setSourceLang] = useState<string>(config.sourceLang || 'auto');
  const [targetLang, setTargetLang] = useState<string>(config.targetLang || 'zh_CN');
  const [doneCount, setDoneCount] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [translatedMap, setTranslatedMap] = useState<Record<number, string>>({});
  const [infobarVisible, setInfobarVisible] = useState<boolean>(true);

  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef<number>(0);

  const activePage = useMemo(
    () => SAMPLE_PAGES.find((p) => p.id === sampleId) || SAMPLE_PAGES[0],
    [sampleId]
  );

  useEffect(() => {
    setPrefMode(config.displayMode);
    if (simStatus === 'idle') {
      setViewMode(config.displayMode);
    }
  }, [config.displayMode, simStatus]);

  useEffect(() => {
    setTargetLang(config.targetLang || 'zh_CN');
  }, [config.targetLang]);

  const resetTranslationState = () => {
    runIdRef.current++;
    if (abortRef.current) abortRef.current.abort();
    setSimStatus('idle');
    setDoneCount(0);
    setErrorMsg('');
    setTranslatedMap({});
    setViewMode(prefMode);
    setInfobarVisible(true);
  };

  const handleSelectPage = (id: string) => {
    setSampleId(id);
    resetTranslationState();
  };

  const runTranslation = async () => {
    const token = ++runIdRef.current;
    setSimStatus('translating');
    setErrorMsg('');
    setDoneCount(0);
    setTranslatedMap({});
    setViewMode(prefMode);
    setInfobarVisible(true);

    if (engineMode === 'demo') {
      for (let i = 0; i < activePage.blocks.length; i++) {
        await new Promise((r) => setTimeout(r, 170));
        if (runIdRef.current !== token) return;
        const blk = activePage.blocks[i];
        setTranslatedMap((prev) => ({
          ...prev,
          [blk.id]: getDemoTranslation(blk, targetLang),
        }));
        setDoneCount(i + 1);
      }
      if (runIdRef.current === token) {
        setSimStatus('translated');
      }
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const url = normalizeChatCompletionsUrl(config.apiBaseUrl);
      const segments = activePage.blocks.map((b) => ({ id: b.id, text: b.sourcePlain }));
      const batches = createSegmentBatches(
        segments,
        config.batchCharLimit,
        config.maxInputTokens
      );
      let completed = 0;

      for (const batch of batches) {
        if (runIdRef.current !== token) return;
        const payload = buildChatCompletionsPayload(config, batch.promptText, targetLang, false);
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (config.apiKey.trim()) {
          headers.Authorization = `Bearer ${config.apiKey.trim()}`;
        }

        const resp = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (!resp.ok) {
          const txt = await resp.text().catch(() => '');
          throw new Error(`HTTP ${resp.status} ${resp.statusText}${txt ? ': ' + txt.slice(0, 120) : ''}`);
        }
        const json = await resp.json();
        const content =
          json?.choices?.[0]?.message?.content ?? json?.choices?.[0]?.text ?? json?.response ?? '';
        const parsed = parseTranslatedSegments(String(content), batch.segments);

        const nextPatch: Record<number, string> = {};
        for (const seg of batch.segments) {
          nextPatch[seg.id] = parsed.get(seg.id) || seg.text;
          completed++;
        }
        setTranslatedMap((prev) => ({ ...prev, ...nextPatch }));
        setDoneCount(completed);
      }
      if (runIdRef.current === token) {
        setSimStatus('translated');
      }
    } catch (err) {
      if (runIdRef.current !== token) return;
      const msg = err instanceof Error ? err.message : String(err);
      setSimStatus('error');
      setErrorMsg(
        `无法连接到 ${config.apiBaseUrl}（${msg}）。若浏览器页面受 CORS 限制，请下载 MV2 扩展在真实浏览器中使用，或切换为“内置演示模拟”。`
      );
    }
  };

  const handleCancel = () => {
    runIdRef.current++;
    if (abortRef.current) abortRef.current.abort();
    setSimStatus(doneCount > 0 ? 'translated' : 'idle');
  };

  const endpointHost = useMemo(() => {
    try {
      return new URL(config.apiBaseUrl).host;
    } catch {
      return config.apiBaseUrl;
    }
  }, [config.apiBaseUrl]);

  const isAlwaysLang = config.alwaysTranslateLangs.includes(activePage.langCode);
  const isNeverDomain = config.neverTranslateDomains.includes(activePage.hostname);

  const toggleAlwaysLang = () => {
    const set = new Set(config.alwaysTranslateLangs);
    if (set.has(activePage.langCode)) set.delete(activePage.langCode);
    else set.add(activePage.langCode);
    onUpdateConfig({ alwaysTranslateLangs: Array.from(set) });
  };

  const toggleNeverDomain = () => {
    const set = new Set(config.neverTranslateDomains);
    if (set.has(activePage.hostname)) set.delete(activePage.hostname);
    else set.add(activePage.hostname);
    onUpdateConfig({ neverTranslateDomains: Array.from(set) });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Simulator control strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">浏览器外观</span>
            <div className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setChromeStyle('chromium')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  chromeStyle === 'chromium'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                Chromium 120 风格
              </button>
              <button
                type="button"
                onClick={() => setChromeStyle('firefox')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  chromeStyle === 'firefox'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                Firefox 140 风格
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="sim-sample-select" className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
              测试网页
            </label>
            <select
              id="sim-sample-select"
              value={sampleId}
              onChange={(e) => handleSelectPage(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {SAMPLE_PAGES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.langName} · {p.hostname}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setEngineMode('demo')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                engineMode === 'demo'
                  ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-700 dark:text-blue-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              内置演示模拟
            </button>
            <button
              type="button"
              onClick={() => setEngineMode('live')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                engineMode === 'live'
                  ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-700 dark:text-blue-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              直连本地 API
            </button>
          </div>

          <button
            type="button"
            onClick={runTranslation}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            title="模拟右键菜单触发"
          >
            右键：使用 LLM 翻译此页
          </button>

          <button
            type="button"
            onClick={() => setPopupOpen((v) => !v)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
          >
            {popupOpen ? '收起翻译弹窗' : '展开翻译弹窗'}
          </button>
        </div>
      </div>

      {/* Simulated Browser Window */}
      <div className="relative overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
        {/* Tab Strip */}
        <div
          className={`flex items-end gap-2 px-3 pt-2.5 ${
            chromeStyle === 'chromium'
              ? 'bg-[#DFE3E8] dark:bg-slate-950'
              : 'bg-[#F0F0F4] dark:bg-slate-950'
          }`}
        >
          <div className="flex items-center gap-1.5 pb-2.5 pl-1 pr-2">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-400/60 dark:bg-slate-600" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-400/60 dark:bg-slate-600" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-400/60 dark:bg-slate-600" />
          </div>
          <div
            className={`flex max-w-[260px] items-center justify-between gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 ${
              chromeStyle === 'chromium'
                ? 'rounded-t-lg bg-white dark:bg-slate-900'
                : 'mb-1 rounded-md bg-white shadow-xs dark:bg-slate-900'
            }`}
          >
            <span className="truncate">{activePage.title}</span>
            <span className="text-slate-400">×</span>
          </div>
        </div>

        {/* Navigation / Omnibox Toolbar */}
        <div
          className={`flex items-center gap-2.5 border-b border-slate-200 px-3 py-2 dark:border-slate-800 ${
            chromeStyle === 'chromium'
              ? 'bg-white dark:bg-slate-900'
              : 'bg-[#F9F9FB] dark:bg-slate-900'
          }`}
        >
          <div className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full">
              <ArrowLeft className="h-3.5 w-3.5" />
            </span>
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full opacity-40">
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full">
              <RotateCw className="h-3.5 w-3.5" />
            </span>
          </div>

          <div
            className={`flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-1.5 text-xs ${
              chromeStyle === 'chromium'
                ? 'rounded-full bg-[#F1F3F4] text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                : 'rounded-md border border-slate-300 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2 overflow-hidden">
              <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
              <span className="truncate font-mono text-[12px]">{activePage.url}</span>
            </div>
            {chromeStyle === 'firefox' && (
              <button
                type="button"
                onClick={() => setPopupOpen((v) => !v)}
                aria-label="Firefox 地址栏翻译图标"
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  simStatus === 'translated'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                <Languages className="h-3.5 w-3.5" />
                {simStatus === 'translated' ? '已译' : ''}
              </button>
            )}
          </div>

          {/* Browser Extension Action Button */}
          <div className="relative flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPopupOpen((v) => !v)}
              aria-label="AutoTranslationLLM 扩展按钮"
              className={`relative inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                popupOpen
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-400'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Languages className="h-4 w-4" />
              {simStatus === 'translated' && (
                <span className="absolute -bottom-0.5 -right-0.5 rounded bg-emerald-600 px-1 text-[9px] font-semibold leading-tight text-white">
                  译
                </span>
              )}
              {simStatus === 'translating' && (
                <span className="absolute -bottom-0.5 -right-0.5 rounded bg-blue-600 px-1 text-[9px] font-semibold leading-tight text-white">
                  ...
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Webpage Viewport + Overlaid Native Translate Popup */}
        <div
          className={`relative min-h-[520px] bg-white px-6 py-8 dark:bg-slate-900 md:pl-10 ${
            popupOpen ? 'md:pr-[396px]' : 'md:pr-10'
          }`}
        >
          {/* Simulated In-Page Shadow DOM Infobar */}
          {config.showInfobar && infobarVisible && (simStatus === 'translating' || simStatus === 'translated') && (
            <div
              data-testid="sim-infobar"
              className="mb-6 flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/95 px-3.5 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-100"
            >
              {simStatus === 'translating' ? (
                <>
                  <span className="font-medium tabular-nums">
                    正在翻译页面段落 {doneCount} / {activePage.blocks.length}
                  </span>
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="rounded bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60"
                  >
                    停止
                  </button>
                </>
              ) : (
                <>
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    AutoTranslationLLM · {config.model}
                  </span>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-md bg-slate-200/70 p-0.5 dark:bg-slate-700/80">
                      {(['replace', 'bilingual', 'original'] as ViewMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setViewMode(m)}
                          className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                            viewMode === m
                              ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-900 dark:text-blue-400'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                          }`}
                        >
                          {m === 'replace' ? '译文' : m === 'bilingual' ? '双语' : '原文'}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setInfobarVisible(false)}
                      aria-label="关闭页内悬浮控制栏"
                      className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Webpage Article Content */}
          <article className="max-w-2xl space-y-4">
            {activePage.blocks.map((block) => {
              const translated = translatedMap[block.id];
              const showTranslatedOnly = Boolean(translated) && viewMode === 'replace';
              const showBilingual = Boolean(translated) && viewMode === 'bilingual';

              const Tag = block.tag;
              const tagClass =
                block.tag === 'h1'
                  ? 'text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100'
                  : block.tag === 'h2'
                    ? 'pt-2 text-lg font-semibold text-slate-900 dark:text-slate-100'
                    : block.tag === 'li'
                      ? 'ml-5 list-disc text-[15px] leading-relaxed text-slate-700 dark:text-slate-300'
                      : 'text-[15px] leading-relaxed text-slate-700 dark:text-slate-300';

              return (
                <Tag key={block.id} className={tagClass} data-testid={`sim-block-${block.id}`}>
                  <span>
                    {showTranslatedOnly
                      ? renderSafeInlineMarkup(translated)
                      : renderSafeInlineMarkup(block.sourceHtml)}
                  </span>
                  {showBilingual && (
                    <span className="mt-1.5 block border-t border-dashed border-slate-200 pt-1.5 text-[0.94em] font-normal text-slate-600 dark:border-slate-700 dark:text-slate-400">
                      {renderSafeInlineMarkup(translated)}
                    </span>
                  )}
                </Tag>
              );
            })}

            {activePage.codeSample && (
              <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-900 p-4 text-xs leading-relaxed text-slate-100 dark:border-slate-700 dark:bg-slate-950">
                <code>{activePage.codeSample}</code>
              </pre>
            )}
          </article>

          {/* Native Browser Translate Extension Popup Overlay */}
          {popupOpen && (
            <div
              role="dialog"
              aria-label="AutoTranslationLLM 扩展弹出窗口"
              className={`mt-6 w-full max-w-[348px] border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-900 md:absolute md:right-4 md:top-3 md:mt-0 ${
                chromeStyle === 'chromium' ? 'rounded-xl' : 'rounded-lg'
              }`}
            >
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Languages className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                    AutoTranslationLLM
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onOpenOptions}
                    aria-label="弹窗设置按钮"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPopupOpen(false)}
                    aria-label="关闭扩展弹窗"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mb-3 grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                <div>
                  <label htmlFor="popup-src-lang" className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                    源语言 <span className="text-blue-600 dark:text-blue-400">({activePage.langCode})</span>
                  </label>
                  <select
                    id="popup-src-lang"
                    value={sourceLang}
                    onChange={(e) => setSourceLang(e.target.value)}
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="pb-1.5 text-xs text-slate-400">→</span>
                <div>
                  <label htmlFor="popup-tgt-lang" className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                    目标语言
                  </label>
                  <select
                    id="popup-tgt-lang"
                    value={targetLang}
                    onChange={(e) => {
                      setTargetLang(e.target.value);
                      onUpdateConfig({ targetLang: e.target.value });
                    }}
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {LANGUAGES.filter((l) => l.code !== 'auto').map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {errorMsg && (
                <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
                  <p>{errorMsg}</p>
                  <button
                    type="button"
                    onClick={onOpenOptions}
                    className="mt-1 font-medium text-rose-800 underline dark:text-rose-200"
                  >
                    检查 API 设置
                  </button>
                </div>
              )}

              {simStatus === 'idle' || simStatus === 'error' ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400">展示模式</span>
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setPrefMode('replace');
                          onUpdateConfig({ displayMode: 'replace' });
                        }}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                          prefMode === 'replace'
                            ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-700 dark:text-blue-400'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        替换原文
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPrefMode('bilingual');
                          onUpdateConfig({ displayMode: 'bilingual' });
                        }}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                          prefMode === 'bilingual'
                            ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-700 dark:text-blue-400'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        双语对照
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={runTranslation}
                    className="h-9 w-full rounded-lg bg-blue-600 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                  >
                    使用 LLM 翻译此页
                  </button>
                </div>
              ) : simStatus === 'translating' ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span>正在调用本地模型翻译</span>
                    <span className="font-mono tabular-nums">
                      {doneCount} / {activePage.blocks.length}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full bg-blue-600 transition-all duration-150"
                      style={{
                        width: `${Math.round((doneCount / activePage.blocks.length) * 100)}%`,
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    取消翻译
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setViewMode('replace')}
                      className={`rounded-md py-1.5 text-xs font-medium whitespace-nowrap ${
                        viewMode === 'replace'
                          ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-700 dark:text-blue-400'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      显示译文
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('bilingual')}
                      className={`rounded-md py-1.5 text-xs font-medium whitespace-nowrap ${
                        viewMode === 'bilingual'
                          ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-700 dark:text-blue-400'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      双语对照
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('original')}
                      className={`rounded-md py-1.5 text-xs font-medium whitespace-nowrap ${
                        viewMode === 'original'
                          ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-700 dark:text-blue-400'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      显示原文
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                      <Check className="h-3 w-3" /> 已翻译 {activePage.blocks.length} 段
                    </span>
                    <button
                      type="button"
                      onClick={runTranslation}
                      className="text-blue-600 hover:underline dark:text-blue-400"
                    >
                      重新翻译
                    </button>
                  </div>
                </div>
              )}

              <div className="mt-3 space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={isAlwaysLang}
                    onChange={toggleAlwaysLang}
                    className="h-3.5 w-3.5 accent-blue-600"
                  />
                  <span>始终翻译 {getLanguageLabel(activePage.langCode)} 网页</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={isNeverDomain}
                    onChange={toggleNeverDomain}
                    className="h-3.5 w-3.5 accent-blue-600"
                  />
                  <span>一律不翻译 {activePage.hostname}</span>
                </label>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <span className="truncate font-mono">
                  {config.model} · {endpointHost}
                </span>
                <button
                  type="button"
                  onClick={onOpenOptions}
                  className="shrink-0 font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  参数设置
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
