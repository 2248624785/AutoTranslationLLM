/* Options page controller for AutoTranslationLLM MV2 */
(function () {
  'use strict';

  const {
    DEFAULT_CONFIG,
    DEFAULT_SYSTEM_PROMPT,
    REASONING_EFFORT_OPTIONS,
    ENDPOINT_PRESETS,
    LANGUAGES,
    getLanguageLabel,
    normalizeChatCompletionsUrl,
    parseExtraBodyJson,
    loadConfig,
    saveConfig,
    sendRuntimeMessage
  } = globalThis.LocalTranslateShared;

  const fields = {
    apiBaseUrl: document.getElementById('apiBaseUrl'),
    apiKey: document.getElementById('apiKey'),
    model: document.getElementById('model'),
    temperature: document.getElementById('temperature'),
    topP: document.getElementById('topP'),
    reasoningEffort: document.getElementById('reasoningEffort'),
    maxInputTokens: document.getElementById('maxInputTokens'),
    maxTokens: document.getElementById('maxTokens'),
    concurrency: document.getElementById('concurrency'),
    batchCharLimit: document.getElementById('batchCharLimit'),
    timeoutSec: document.getElementById('timeoutSec'),
    stream: document.getElementById('stream'),
    systemPrompt: document.getElementById('systemPrompt'),
    extraBodyJson: document.getElementById('extraBodyJson'),
    targetLang: document.getElementById('targetLang'),
    displayMode: document.getElementById('displayMode'),
    theme: document.getElementById('theme'),
    showInfobar: document.getElementById('showInfobar'),
    contextMenuMode: document.getElementById('contextMenuMode'),
    excludeSelectors: document.getElementById('excludeSelectors')
  };

  const valTemperature = document.getElementById('val-temperature');
  const valTopP = document.getElementById('val-topP');
  const testResult = document.getElementById('test-result');
  const toast = document.getElementById('status-toast');
  const modelDatalist = document.getElementById('model-datalist');
  const neverDomainsList = document.getElementById('never-domains-list');
  const alwaysLangsList = document.getElementById('always-langs-list');

  let currentRules = {
    neverTranslateDomains: [],
    alwaysTranslateLangs: [],
    alwaysTranslateDomains: []
  };

  function applyTheme(theme) {
    if (theme === 'dark' || theme === 'light') {
      document.documentElement.setAttribute('data-theme', theme);
      document.documentElement.style.colorScheme = theme;
    } else {
      document.documentElement.removeAttribute('data-theme');
      const prefersDark =
        window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.style.colorScheme = prefersDark ? 'dark' : 'light';
    }
  }

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => toast.classList.add('hidden'), 2600);
  }

  function populateSelectOptions() {
    fields.targetLang.innerHTML = '';
    for (const lang of LANGUAGES) {
      if (lang.code === 'auto') continue;
      const opt = document.createElement('option');
      opt.value = lang.code;
      opt.textContent = lang.label;
      fields.targetLang.appendChild(opt);
    }

    fields.reasoningEffort.innerHTML = '';
    for (const optDef of REASONING_EFFORT_OPTIONS) {
      const opt = document.createElement('option');
      opt.value = optDef.value;
      opt.textContent = optDef.label;
      fields.reasoningEffort.appendChild(opt);
    }
  }

  function renderRuleLists() {
    neverDomainsList.innerHTML = '';
    if (currentRules.neverTranslateDomains.length === 0) {
      neverDomainsList.innerHTML = '<span class="domain-empty">暂无忽略域名</span>';
    } else {
      for (const domain of currentRules.neverTranslateDomains) {
        const row = document.createElement('div');
        row.className = 'domain-item';
        row.innerHTML = `<span>${domain}</span>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'link-btn';
        btn.textContent = '移除';
        btn.addEventListener('click', async () => {
          currentRules.neverTranslateDomains = currentRules.neverTranslateDomains.filter((d) => d !== domain);
          await saveConfig({ neverTranslateDomains: currentRules.neverTranslateDomains });
          renderRuleLists();
        });
        row.appendChild(btn);
        neverDomainsList.appendChild(row);
      }
    }

    alwaysLangsList.innerHTML = '';
    if (currentRules.alwaysTranslateLangs.length === 0) {
      alwaysLangsList.innerHTML = '<span class="domain-empty">暂无自动翻译语言</span>';
    } else {
      for (const code of currentRules.alwaysTranslateLangs) {
        const row = document.createElement('div');
        row.className = 'domain-item';
        row.innerHTML = `<span>${getLanguageLabel(code)}</span>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'link-btn';
        btn.textContent = '移除';
        btn.addEventListener('click', async () => {
          currentRules.alwaysTranslateLangs = currentRules.alwaysTranslateLangs.filter((c) => c !== code);
          await saveConfig({ alwaysTranslateLangs: currentRules.alwaysTranslateLangs });
          renderRuleLists();
        });
        row.appendChild(btn);
        alwaysLangsList.appendChild(row);
      }
    }
  }

  function applyConfigToForm(cfg) {
    fields.apiBaseUrl.value = cfg.apiBaseUrl;
    fields.apiKey.value = cfg.apiKey || '';
    fields.model.value = cfg.model;
    fields.temperature.value = cfg.temperature;
    fields.topP.value = cfg.topP;
    fields.reasoningEffort.value = cfg.reasoningEffort || 'default';
    fields.maxInputTokens.value = cfg.maxInputTokens || 2048;
    fields.maxTokens.value = cfg.maxTokens || 8192;
    fields.concurrency.value = cfg.concurrency;
    fields.batchCharLimit.value = cfg.batchCharLimit || 1024;
    fields.timeoutSec.value = cfg.timeoutSec;
    fields.stream.checked = Boolean(cfg.stream);
    fields.systemPrompt.value = cfg.systemPrompt || DEFAULT_SYSTEM_PROMPT;
    fields.extraBodyJson.value = cfg.extraBodyJson || '';
    fields.targetLang.value = cfg.targetLang || 'zh_CN';
    fields.displayMode.value = cfg.displayMode || 'replace';
    fields.theme.value = cfg.theme || 'auto';
    fields.showInfobar.checked = cfg.showInfobar !== false;
    fields.contextMenuMode.value = cfg.contextMenuMode || 'all';
    fields.excludeSelectors.value = cfg.excludeSelectors || DEFAULT_CONFIG.excludeSelectors;

    applyTheme(fields.theme.value);
    valTemperature.textContent = String(fields.temperature.value);
    valTopP.textContent = String(fields.topP.value);

    currentRules = {
      neverTranslateDomains: cfg.neverTranslateDomains || [],
      alwaysTranslateLangs: cfg.alwaysTranslateLangs || [],
      alwaysTranslateDomains: cfg.alwaysTranslateDomains || []
    };
    renderRuleLists();
  }

  function collectFormConfig() {
    normalizeChatCompletionsUrl(fields.apiBaseUrl.value);
    parseExtraBodyJson(fields.extraBodyJson.value);

    return {
      apiBaseUrl: fields.apiBaseUrl.value.trim(),
      apiKey: fields.apiKey.value.trim(),
      model: fields.model.value.trim() || 'qwen2.5:7b',
      temperature: Number(fields.temperature.value),
      topP: Number(fields.topP.value),
      reasoningEffort: fields.reasoningEffort.value || 'default',
      maxInputTokens: Math.max(512, Number(fields.maxInputTokens.value)),
      maxTokens: Math.max(128, Number(fields.maxTokens.value)),
      concurrency: Math.max(1, Math.min(6, Number(fields.concurrency.value))),
      batchCharLimit: Math.max(200, Number(fields.batchCharLimit.value)),
      timeoutSec: Math.max(5, Number(fields.timeoutSec.value)),
      stream: Boolean(fields.stream.checked),
      systemPrompt: fields.systemPrompt.value.trim() || DEFAULT_SYSTEM_PROMPT,
      extraBodyJson: fields.extraBodyJson.value.trim(),
      targetLang: fields.targetLang.value,
      displayMode: fields.displayMode.value,
      theme: fields.theme.value,
      showInfobar: Boolean(fields.showInfobar.checked),
      contextMenuMode: fields.contextMenuMode.value || 'all',
      excludeSelectors: fields.excludeSelectors.value.trim(),
      neverTranslateDomains: currentRules.neverTranslateDomains,
      alwaysTranslateLangs: currentRules.alwaysTranslateLangs,
      alwaysTranslateDomains: currentRules.alwaysTranslateDomains
    };
  }

  fields.temperature.addEventListener('input', () => {
    valTemperature.textContent = fields.temperature.value;
  });
  fields.topP.addEventListener('input', () => {
    valTopP.textContent = fields.topP.value;
  });
  fields.theme.addEventListener('change', () => {
    applyTheme(fields.theme.value);
  });

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-preset');
      const preset = ENDPOINT_PRESETS.find((p) => p.id === id);
      if (!preset) return;
      fields.apiBaseUrl.value = preset.baseUrl;
      fields.model.value = preset.defaultModel;
      showToast(`已填充 ${preset.name} 默认配置`);
    });
  });

  document.getElementById('btn-toggle-key').addEventListener('click', (e) => {
    const isPwd = fields.apiKey.type === 'password';
    fields.apiKey.type = isPwd ? 'text' : 'password';
    e.currentTarget.textContent = isPwd ? '隐藏' : '显示';
  });

  document.getElementById('btn-reset-prompt').addEventListener('click', () => {
    fields.systemPrompt.value = DEFAULT_SYSTEM_PROMPT;
  });

  document.getElementById('btn-fetch-models').addEventListener('click', async () => {
    testResult.className = 'test-result';
    testResult.textContent = '正在读取 /v1/models...';
    try {
      const resp = await sendRuntimeMessage({
        type: 'LT_FETCH_MODELS',
        apiBaseUrl: fields.apiBaseUrl.value.trim(),
        apiKey: fields.apiKey.value.trim()
      });
      if (!resp || !resp.ok) throw new Error((resp && resp.error) || '获取模型失败');
      modelDatalist.innerHTML = '';
      for (const m of resp.models) {
        const opt = document.createElement('option');
        opt.value = m;
        modelDatalist.appendChild(opt);
      }
      if (resp.models.length > 0 && !resp.models.includes(fields.model.value.trim())) {
        fields.model.value = resp.models[0];
      }
      testResult.className = 'test-result ok';
      testResult.textContent = `成功发现 ${resp.models.length} 个模型（可在模型输入框下拉选择）`;
    } catch (err) {
      testResult.className = 'test-result err';
      testResult.textContent = err.message || String(err);
    }
  });

  document.getElementById('btn-test-conn').addEventListener('click', async () => {
    testResult.className = 'test-result';
    testResult.textContent = '正在测试连接...';
    try {
      const cfg = collectFormConfig();
      const resp = await sendRuntimeMessage({ type: 'LT_TEST_CONNECTION', config: cfg });
      if (!resp || !resp.ok) throw new Error((resp && resp.error) || '连接测试失败');
      testResult.className = 'test-result ok';
      testResult.textContent = `连接成功 · 延迟 ${resp.latencyMs}ms · 响应: ${resp.reply}`;
    } catch (err) {
      testResult.className = 'test-result err';
      testResult.textContent = err.message || String(err);
    }
  });

  document.getElementById('btn-reset-defaults').addEventListener('click', async () => {
    const saved = await saveConfig({ ...DEFAULT_CONFIG });
    applyConfigToForm(saved);
    showToast('已恢复默认配置');
  });

  document.getElementById('btn-save').addEventListener('click', async () => {
    try {
      const next = collectFormConfig();
      await saveConfig(next);
      showToast('设置已保存');
    } catch (err) {
      showToast(`保存失败：${err.message || String(err)}`);
    }
  });

  document.getElementById('btn-export').addEventListener('click', async () => {
    const cfg = await loadConfig();
    const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'autotranslationllm-config.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('input-import').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const saved = await saveConfig(parsed);
      applyConfigToForm(saved);
      showToast('配置已导入并保存');
    } catch (err) {
      showToast(`导入失败：${err.message || String(err)}`);
    }
  });

  if (globalThis.LocalTranslateShared.ext && globalThis.LocalTranslateShared.ext.storage && globalThis.LocalTranslateShared.ext.storage.onChanged) {
    globalThis.LocalTranslateShared.ext.storage.onChanged.addListener((changes) => {
      if (changes && changes.atlConfig && changes.atlConfig.newValue) {
        const nextTheme = changes.atlConfig.newValue.theme || 'auto';
        fields.theme.value = nextTheme;
        applyTheme(nextTheme);
      }
    });
  }

  populateSelectOptions();
  loadConfig().then(applyConfigToForm);
})();
