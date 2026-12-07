import { useEffect, useState } from 'react';
import { Download, Moon, Sun } from 'lucide-react';
import BrowserSimulator from './components/BrowserSimulator';
import ExtensionPackageView from './components/ExtensionPackageView';
import OptionsStudio from './components/OptionsStudio';
import { downloadExtensionPackage } from './lib/clientDownload';
import {
  DEFAULT_EXTENSION_CONFIG,
  type ExtensionConfig,
  type ThemePreference,
} from './lib/translationProtocol';

type ActiveTab = 'simulator' | 'options' | 'package';

const STORAGE_KEY = 'autotranslationllm-mv2-workbench-config-v2';

function loadSavedConfig(): ExtensionConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_EXTENSION_CONFIG;
    return { ...DEFAULT_EXTENSION_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_EXTENSION_CONFIG;
  }
}

function resolveIsDark(theme: ThemePreference): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('simulator');
  const [config, setConfig] = useState<ExtensionConfig>(() => loadSavedConfig());
  const [downloadingZip, setDownloadingZip] = useState<boolean>(false);
  const [downloadError, setDownloadError] = useState<string>('');
  const [isDark, setIsDark] = useState<boolean>(() => resolveIsDark(loadSavedConfig().theme));

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota issues
    }
  }, [config]);

  useEffect(() => {
    const apply = () => {
      const dark = resolveIsDark(config.theme);
      setIsDark(dark);
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    };
    apply();

    if (config.theme === 'auto' && window.matchMedia) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      mql.addEventListener('change', apply);
      return () => mql.removeEventListener('change', apply);
    }
    return undefined;
  }, [config.theme]);

  const handlePatchConfig = (patch: Partial<ExtensionConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleToggleDark = () => {
    handlePatchConfig({ theme: isDark ? 'light' : 'dark' });
  };

  const handleTopDownloadZip = async () => {
    setDownloadingZip(true);
    setDownloadError('');
    try {
      await downloadExtensionPackage('zip');
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      {/* Three-zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 md:flex-nowrap md:gap-8 md:px-6 md:py-3.5">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('simulator');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            AutoTranslationLLM
          </a>

          {/* Zone 2: Single-line navigation links */}
          <nav
            aria-label="主工作区导航"
            className="order-3 flex w-full items-center justify-between gap-4 border-t border-slate-100 pt-2 text-sm font-medium dark:border-slate-800 md:order-none md:w-auto md:justify-start md:gap-6 md:border-t-0 md:pt-0"
          >
            <button
              type="button"
              onClick={() => setActiveTab('simulator')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'simulator'
                  ? 'border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              交互预览
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('options')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'options'
                  ? 'border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              参数配置
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('package')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'package'
                  ? 'border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              源码与安装
            </button>
          </nav>

          {/* Zone 3: Single primary CTA */}
          <div className="shrink-0">
            <button
              type="button"
              disabled={downloadingZip}
              onClick={handleTopDownloadZip}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0 md:px-4"
            >
              <Download className="h-3.5 w-3.5" />
              {downloadingZip ? '打包中...' : '下载扩展 .zip'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {downloadError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/60 dark:text-rose-300"
          >
            {downloadError}
          </div>
        )}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              AutoTranslationLLM 网页翻译扩展工作台
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Manifest V2 架构 · OpenAI 兼容接口 · 兼容 Firefox 140 与 Chromium 120 · Unlicense 开源
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              当前预设：{config.model} · {config.apiBaseUrl}
            </span>
            <button
              type="button"
              onClick={handleToggleDark}
              aria-label={isDark ? '切换为浅色主题' : '切换为暗色主题'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {isDark ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5 text-slate-600" />}
              {isDark ? '浅色模式' : '暗色模式'}
            </button>
          </div>
        </div>

        {activeTab === 'simulator' && (
          <BrowserSimulator
            config={config}
            onUpdateConfig={handlePatchConfig}
            onOpenOptions={() => setActiveTab('options')}
          />
        )}

        {activeTab === 'options' && (
          <OptionsStudio
            config={config}
            onSaveConfig={(next) => setConfig(next)}
          />
        )}

        {activeTab === 'package' && <ExtensionPackageView />}
      </main>
    </div>
  );
}
