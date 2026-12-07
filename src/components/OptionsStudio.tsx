import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, RotateCcw } from 'lucide-react';
import {
  type ContextMenuMode,
  DEFAULT_EXTENSION_CONFIG,
  DEFAULT_SYSTEM_PROMPT,
  ENDPOINT_PRESETS,
  type ExtensionConfig,
  LANGUAGES,
  REASONING_EFFORT_OPTIONS,
  type ReasoningEffort,
  type ThemePreference,
  getLanguageLabel,
  normalizeChatCompletionsUrl,
  normalizeModelsUrl,
  parseExtraBodyJson,
} from '../lib/translationProtocol';

interface OptionsStudioProps {
  config: ExtensionConfig;
  onSaveConfig: (next: ExtensionConfig) => void;
}

export default function OptionsStudio({ config, onSaveConfig }: OptionsStudioProps) {
  const [draft, setDraft] = useState<ExtensionConfig>(config);
  const [showKey, setShowKey] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [statusMessage, setStatusMessage] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string>('');

  useEffect(() => {
    setDraft((prev) => ({
      ...prev,
      theme: config.theme,
      alwaysTranslateLangs: config.alwaysTranslateLangs,
      neverTranslateDomains: config.neverTranslateDomains,
      displayMode: config.displayMode,
      targetLang: config.targetLang,
    }));
  }, [
    config.theme,
    config.alwaysTranslateLangs,
    config.neverTranslateDomains,
    config.displayMode,
    config.targetLang,
  ]);

  const updateDraft = (patch: Partial<ExtensionConfig>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const applyPreset = (presetId: string) => {
    const preset = ENDPOINT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    updateDraft({
      apiBaseUrl: preset.baseUrl,
      model: preset.defaultModel,
    });
    setStatusMessage({ kind: 'info', text: `已填充 ${preset.name} 默认配置（${preset.note}）` });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      normalizeChatCompletionsUrl(draft.apiBaseUrl);
      parseExtraBodyJson(draft.extraBodyJson);
      onSaveConfig(draft);
      setSaveFeedback('配置已保存并同步至模拟弹窗');
      setStatusMessage(null);
      setTimeout(() => setSaveFeedback(''), 2800);
    } catch (err) {
      setStatusMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleFetchModels = async () => {
    setStatusMessage({ kind: 'info', text: '正在请求 /v1/models...' });
    try {
      const modelsUrl = normalizeModelsUrl(draft.apiBaseUrl);
      const headers: Record<string, string> = {};
      if (draft.apiKey.trim()) headers.Authorization = `Bearer ${draft.apiKey.trim()}`;
      const resp = await fetch(modelsUrl, { headers });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
      const json = await resp.json();
      const rawList = Array.isArray(json?.data)
        ? json.data
        : Array.isArray(json?.models)
          ? json.models
          : [];
      const names = rawList
        .map((m: unknown) =>
          typeof m === 'string'
            ? m
            : (m as { id?: string; name?: string })?.id || (m as { name?: string })?.name || ''
        )
        .filter(Boolean);
      setDiscoveredModels(names);
      if (names.length > 0) {
        updateDraft({ model: names[0] });
      }
      setStatusMessage({ kind: 'ok', text: `已发现 ${names.length} 个模型：${names.join(', ')}` });
    } catch (err) {
      setStatusMessage({
        kind: 'err',
        text: `获取模型列表失败：${err instanceof Error ? err.message : String(err)}（提示：浏览器直接访问本地端口需服务端允许 CORS，正式安装 MV2 扩展后可无视 CORS 直连）`,
      });
    }
  };

  const handleTestConnection = async () => {
    setStatusMessage({ kind: 'info', text: '正在发送测试推理请求...' });
    const started = performance.now();
    try {
      const url = normalizeChatCompletionsUrl(draft.apiBaseUrl);
      const extra = parseExtraBodyJson(draft.extraBodyJson);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (draft.apiKey.trim()) headers.Authorization = `Bearer ${draft.apiKey.trim()}`;

      const payload: Record<string, unknown> = {
        ...extra,
        model: draft.model.trim() || 'qwen2.5:7b',
        temperature: 0,
        max_tokens: 16,
        stream: false,
        messages: [
          { role: 'system', content: 'Reply with OK only.' },
          { role: 'user', content: 'Ping' },
        ],
      };
      if (draft.reasoningEffort !== 'default') {
        payload.reasoning_effort = draft.reasoningEffort;
      }

      const resp = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
      const data = await resp.json();
      const reply = data?.choices?.[0]?.message?.content ?? data?.response ?? 'OK';
      const ms = Math.round(performance.now() - started);
      setStatusMessage({
        kind: 'ok',
        text: `连接成功 · 耗时 ${ms} ms · 返回: ${String(reply).slice(0, 40)}`,
      });
    } catch (err) {
      setStatusMessage({
        kind: 'err',
        text: `连接测试失败：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'autotranslationllm-config.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-6 py-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            API 端点与模型参数配置
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            与扩展内 <code className="font-mono text-xs text-slate-700 dark:text-slate-300">options.html</code> 保持 1:1 同步的参数设计，可直接导出 JSON 导入到 AutoTranslationLLM。
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportJson}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            导出配置 JSON
          </button>
          <button
            type="submit"
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
          >
            保存参数配置
          </button>
        </div>
      </div>

      {saveFeedback && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/60 dark:text-emerald-300"
        >
          {saveFeedback}
        </div>
      )}

      {/* Section 1: Endpoint & Model */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            1. OpenAI 兼容服务端
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {ENDPOINT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-500 dark:hover:text-blue-400 whitespace-nowrap"
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <label htmlFor="opt-api-url" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              API 端点地址 (Base URL)
            </label>
            <input
              id="opt-api-url"
              type="url"
              value={draft.apiBaseUrl}
              onChange={(e) => updateDraft({ apiBaseUrl: e.target.value })}
              placeholder="http://127.0.0.1:80/v1"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              默认 <code className="font-mono">http://127.0.0.1:80/v1</code>；支持输入基础地址或完整{' '}
              <code className="font-mono">/chat/completions</code> 地址，扩展会自动规范化路径。
            </p>
          </div>

          <div>
            <label htmlFor="opt-api-key" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              API Key（本地模型可留空）
            </label>
            <div className="flex gap-2">
              <input
                id="opt-api-key"
                type={showKey ? 'text' : 'password'}
                value={draft.apiKey}
                onChange={(e) => updateDraft({ apiKey: e.target.value })}
                placeholder="sk-... 或留空"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                className="inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="opt-model" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              模型名称 (Model ID)
            </label>
            <div className="flex gap-2">
              <input
                id="opt-model"
                type="text"
                list="studio-model-list"
                value={draft.model}
                onChange={(e) => updateDraft({ model: e.target.value })}
                placeholder="qwen2.5:7b"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handleFetchModels}
                className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                获取模型列表
              </button>
            </div>
            <datalist id="studio-model-list">
              {discoveredModels.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleTestConnection}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            测试端点连接
          </button>
          {statusMessage && (
            <span
              className={`text-xs ${
                statusMessage.kind === 'ok'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : statusMessage.kind === 'err'
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {statusMessage.text}
            </span>
          )}
        </div>
      </section>

      {/* Section 2: Inference Params */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="mb-5 text-base font-semibold text-slate-900 dark:text-slate-100">
          2. 模型推理与分批参数
        </h3>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="opt-temp" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Temperature
              </label>
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                {draft.temperature}
              </span>
            </div>
            <input
              id="opt-temp"
              type="range"
              min="0"
              max="2"
              step="0.05"
              value={draft.temperature}
              onChange={(e) => updateDraft({ temperature: Number(e.target.value) })}
              className="w-full accent-blue-600"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="opt-top-p" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Top P
              </label>
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                {draft.topP}
              </span>
            </div>
            <input
              id="opt-top-p"
              type="range"
              min="0.1"
              max="1"
              step="0.05"
              value={draft.topP}
              onChange={(e) => updateDraft({ topP: Number(e.target.value) })}
              className="w-full accent-blue-600"
            />
          </div>

          <div>
            <label htmlFor="opt-reasoning" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              推理强度 (Reasoning Effort)
            </label>
            <select
              id="opt-reasoning"
              value={draft.reasoningEffort}
              onChange={(e) => updateDraft({ reasoningEffort: e.target.value as ReasoningEffort })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {REASONING_EFFORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="opt-max-input-tokens" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              输入 Token 上限
            </label>
            <input
              id="opt-max-input-tokens"
              type="number"
              min="512"
              max="131072"
              step="512"
              value={draft.maxInputTokens}
              onChange={(e) => updateDraft({ maxInputTokens: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="opt-max-tokens" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              输出 Max Tokens
            </label>
            <input
              id="opt-max-tokens"
              type="number"
              min="128"
              max="65536"
              step="128"
              value={draft.maxTokens}
              onChange={(e) => updateDraft({ maxTokens: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="opt-batch" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              单批合并字符上限
            </label>
            <input
              id="opt-batch"
              type="number"
              min="200"
              max="12000"
              step="128"
              value={draft.batchCharLimit}
              onChange={(e) => updateDraft({ batchCharLimit: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="opt-concurrency" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              并发请求数 (Concurrency)
            </label>
            <input
              id="opt-concurrency"
              type="number"
              min="1"
              max="6"
              value={draft.concurrency}
              onChange={(e) => updateDraft({ concurrency: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="opt-timeout" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              请求超时 (秒)
            </label>
            <input
              id="opt-timeout"
              type="number"
              min="5"
              max="900"
              step="10"
              value={draft.timeoutSec}
              onChange={(e) => updateDraft({ timeoutSec: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 tabular-nums"
            />
          </div>
        </div>

        <div className="mt-4 space-y-4">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={draft.stream}
              onChange={(e) => updateDraft({ stream: e.target.checked })}
              className="h-4 w-4 accent-blue-600"
            />
            <span>启用 SSE 流式接收 (stream: true)</span>
          </label>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="opt-sys-prompt" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                系统提示词 (System Prompt)
              </label>
              <button
                type="button"
                onClick={() => updateDraft({ systemPrompt: DEFAULT_SYSTEM_PROMPT })}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                <RotateCcw className="h-3 w-3" /> 恢复默认
              </button>
            </div>
            <textarea
              id="opt-sys-prompt"
              rows={3}
              value={draft.systemPrompt}
              onChange={(e) => updateDraft({ systemPrompt: e.target.value })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="opt-extra-json" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              额外请求体 JSON 参数（可选，例如 Ollama keep_alive 或关闭思考模式）
            </label>
            <textarea
              id="opt-extra-json"
              rows={2}
              value={draft.extraBodyJson}
              onChange={(e) => updateDraft({ extraBodyJson: e.target.value })}
              placeholder='{"keep_alive": "10m"}'
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>
      </section>

      {/* Section 3: Rules */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="mb-5 text-base font-semibold text-slate-900 dark:text-slate-100">
          3. 翻译行为、外观主题与站点规则
        </h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="opt-target-lang" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              默认目标语言
            </label>
            <select
              id="opt-target-lang"
              value={draft.targetLang}
              onChange={(e) => updateDraft({ targetLang: e.target.value })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {LANGUAGES.filter((l) => l.code !== 'auto').map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="opt-display-mode" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              默认展示模式
            </label>
            <select
              id="opt-display-mode"
              value={draft.displayMode}
              onChange={(e) => updateDraft({ displayMode: e.target.value as 'replace' | 'bilingual' })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="replace">替换原文（原生网页翻译体验）</option>
              <option value="bilingual">双语对照（保留原文 + 下方译文）</option>
            </select>
          </div>

          <div>
            <label htmlFor="opt-theme" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              界面主题外观
            </label>
            <select
              id="opt-theme"
              value={draft.theme}
              onChange={(e) => updateDraft({ theme: e.target.value as ThemePreference })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="auto">跟随系统（自动昼夜切换）</option>
              <option value="dark">暗色模式（夜间友好）</option>
              <option value="light">浅色模式</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={draft.showInfobar !== false}
                onChange={(e) => updateDraft({ showInfobar: e.target.checked })}
                className="h-4 w-4 accent-blue-600"
              />
              <span>在已翻译页面右上角显示页内悬浮控制栏</span>
            </label>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="opt-context-menu-mode" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              网页右键菜单显示
            </label>
            <select
              id="opt-context-menu-mode"
              value={draft.contextMenuMode || 'all'}
              onChange={(e) => updateDraft({ contextMenuMode: e.target.value as ContextMenuMode })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="all">显示全部（使用 LLM 翻译此页 + 翻译选中文本）</option>
              <option value="page">仅显示“使用 LLM 翻译此页”</option>
              <option value="selection">仅显示“使用 LLM 翻译选中文本”</option>
              <option value="none">不显示右键菜单</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="opt-exclude" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              忽略翻译的 CSS 选择器
            </label>
            <input
              id="opt-exclude"
              type="text"
              value={draft.excludeSelectors}
              onChange={(e) => updateDraft({ excludeSelectors: e.target.value })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              一律不翻译的域名
            </span>
            <div className="min-h-[44px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800/70">
              {draft.neverTranslateDomains.length === 0 ? (
                <span className="text-slate-400">暂无忽略域名</span>
              ) : (
                <div className="space-y-1">
                  {draft.neverTranslateDomains.map((d) => (
                    <div key={d} className="flex items-center justify-between">
                      <span className="font-mono text-slate-700 dark:text-slate-200">{d}</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft({
                            neverTranslateDomains: draft.neverTranslateDomains.filter((x) => x !== d),
                          })
                        }
                        className="text-blue-600 hover:underline dark:text-blue-400"
                      >
                        移除
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="md:col-span-2">
            <span className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              自动翻译的语言
            </span>
            <div className="min-h-[44px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800/70">
              {draft.alwaysTranslateLangs.length === 0 ? (
                <span className="text-slate-400">暂无自动翻译语言</span>
              ) : (
                <div className="space-y-1">
                  {draft.alwaysTranslateLangs.map((code) => (
                    <div key={code} className="flex items-center justify-between">
                      <span className="text-slate-700 dark:text-slate-200">
                        {getLanguageLabel(code)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft({
                            alwaysTranslateLangs: draft.alwaysTranslateLangs.filter((x) => x !== code),
                          })
                        }
                        className="text-blue-600 hover:underline dark:text-blue-400"
                      >
                        移除
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={() => {
              setDraft(DEFAULT_EXTENSION_CONFIG);
              onSaveConfig(DEFAULT_EXTENSION_CONFIG);
              setSaveFeedback('已恢复出厂默认设置');
            }}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          >
            恢复出厂默认配置
          </button>
        </div>
      </section>
    </form>
  );
}
