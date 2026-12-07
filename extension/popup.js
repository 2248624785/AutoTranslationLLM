/* Popup controller for AutoTranslationLLM MV2 */
(function () {
  'use strict';

  const {
    LANGUAGES,
    getLanguageLabel,
    loadConfig,
    saveConfig,
    getActiveTab,
    sendTabMessage,
    sendRuntimeMessage,
    ext
  } = globalThis.LocalTranslateShared;

  const selectSource = document.getElementById('select-source');
  const selectTarget = document.getElementById('select-target');
  const detectedHint = document.getElementById('detected-hint');
  const panelIdle = document.getElementById('panel-idle');
  const panelTranslating = document.getElementById('panel-translating');
  const panelTranslated = document.getElementById('panel-translated');
  const errorBanner = document.getElementById('error-banner');
  const errorText = document.getElementById('error-text');
  const progressCount = document.getElementById('progress-count');
  const progressFill = document.getElementById('progress-fill');
  const chkAlwaysLang = document.getElementById('chk-always-lang');
  const chkNeverDomain = document.getElementById('chk-never-domain');
  const lblAlwaysLang = document.getElementById('lbl-always-lang');
  const lblNeverDomain = document.getElementById('lbl-never-domain');
  const footerModelInfo = document.getElementById('footer-model-info');
  const btnTheme = document.getElementById('btn-theme');

  let activeTabId = null;
  let currentHostname = '';
  let currentDetectedLang = 'en_US';
  let currentPrefMode = 'replace';
  let currentTheme = 'auto';

  function applyTheme(theme) {
    currentTheme = theme || 'auto';
    if (currentTheme === 'dark' || currentTheme === 'light') {
      document.documentElement.setAttribute('data-theme', currentTheme);
      document.documentElement.style.colorScheme = currentTheme;
    } else {
      document.documentElement.removeAttribute('data-theme');
      const prefersDark =
        window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.style.colorScheme = prefersDark ? 'dark' : 'light';
    }
  }

  function populateSelects(config) {
    selectSource.innerHTML = '';
    selectTarget.innerHTML = '';

    for (const lang of LANGUAGES) {
      const optSrc = document.createElement('option');
      optSrc.value = lang.code;
      optSrc.textContent = lang.label;
      selectSource.appendChild(optSrc);

      if (lang.code !== 'auto') {
        const optTgt = document.createElement('option');
        optTgt.value = lang.code;
        optTgt.textContent = lang.label;
        selectTarget.appendChild(optTgt);
      }
    }

    selectSource.value = config.sourceLang || 'auto';
    selectTarget.value = config.targetLang || 'zh_CN';
  }

  function renderViewState(tabState) {
    if (!tabState) return;

    currentDetectedLang = tabState.detectedLang || 'en_US';
    currentHostname = tabState.hostname || currentHostname;
    detectedHint.textContent = `(${getLanguageLabel(currentDetectedLang)})`;
    lblAlwaysLang.textContent = `始终翻译 ${getLanguageLabel(currentDetectedLang)} 网页`;
    if (currentHostname) {
      lblNeverDomain.textContent = `一律不翻译 ${currentHostname}`;
    }

    if (tabState.errorMessage) {
      errorBanner.classList.remove('hidden');
      errorText.textContent = tabState.errorMessage;
    } else {
      errorBanner.classList.add('hidden');
    }

    panelIdle.classList.add('hidden');
    panelTranslating.classList.add('hidden');
    panelTranslated.classList.add('hidden');

    if (tabState.status === 'translating') {
      panelTranslating.classList.remove('hidden');
      const done = tabState.doneBlocks || 0;
      const total = tabState.totalBlocks || 0;
      progressCount.textContent = `${done} / ${total}`;
      progressFill.style.width = total > 0 ? `${Math.round((done / total) * 100)}%` : '12%';
    } else if (tabState.status === 'translated') {
      panelTranslated.classList.remove('hidden');
      document.querySelectorAll('[data-view-mode]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-view-mode') === tabState.viewMode);
      });
    } else {
      panelIdle.classList.remove('hidden');
    }
  }

  function updatePrefModeButtons(mode) {
    currentPrefMode = mode;
    document.querySelectorAll('[data-pref-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-pref-mode') === mode);
    });
  }

  function formatEndpointHost(url) {
    try {
      const parsed = new URL(url);
      return parsed.host;
    } catch {
      return url;
    }
  }

  async function init() {
    const config = await loadConfig();
    applyTheme(config.theme);
    populateSelects(config);
    updatePrefModeButtons(config.displayMode || 'replace');
    footerModelInfo.textContent = `${config.model} · ${formatEndpointHost(config.apiBaseUrl)}`;

    const tab = await getActiveTab();
    if (tab && tab.id != null) {
      activeTabId = tab.id;
      try {
        if (tab.url) currentHostname = new URL(tab.url).hostname;
      } catch (_) {}

      try {
        const state = await sendTabMessage(activeTabId, { type: 'LT_GET_STATE' });
        renderViewState(state);
      } catch (_) {
        errorBanner.classList.remove('hidden');
        errorText.textContent = '当前页面不支持注入翻译脚本（例如浏览器内部页面）。';
        document.getElementById('btn-translate').disabled = true;
      }
    }

    chkAlwaysLang.checked = (config.alwaysTranslateLangs || []).includes(currentDetectedLang);
    chkNeverDomain.checked = Boolean(
      currentHostname && (config.neverTranslateDomains || []).includes(currentHostname)
    );
  }

  btnTheme.addEventListener('click', async () => {
    const isDarkNow =
      currentTheme === 'dark' ||
      (currentTheme === 'auto' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    const nextTheme = isDarkNow ? 'light' : 'dark';
    applyTheme(nextTheme);
    await saveConfig({ theme: nextTheme });
  });

  document.querySelectorAll('[data-pref-mode]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mode = btn.getAttribute('data-pref-mode');
      updatePrefModeButtons(mode);
      await saveConfig({ displayMode: mode });
    });
  });

  document.querySelectorAll('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (activeTabId == null) return;
      const mode = btn.getAttribute('data-view-mode');
      const state = await sendTabMessage(activeTabId, { type: 'LT_SET_MODE', mode });
      renderViewState(state);
    });
  });

  selectSource.addEventListener('change', () => {
    saveConfig({ sourceLang: selectSource.value });
  });

  selectTarget.addEventListener('change', () => {
    saveConfig({ targetLang: selectTarget.value });
  });

  async function startPageTranslation(displayModeOverride) {
    if (activeTabId == null) return;
    renderViewState({ status: 'translating', doneBlocks: 0, totalBlocks: 0, detectedLang: currentDetectedLang });
    try {
      const state = await sendTabMessage(activeTabId, {
        type: 'LT_START_TRANSLATE',
        sourceLang: selectSource.value,
        targetLang: selectTarget.value,
        displayMode: displayModeOverride
      });
      if (state) renderViewState(state);
    } catch (_) {
      // Progress updates arrive via LT_PROGRESS_BROADCAST
    }
  }

  document.getElementById('btn-translate').addEventListener('click', () => {
    startPageTranslation(currentPrefMode);
  });

  document.getElementById('btn-translate-more').addEventListener('click', () => {
    startPageTranslation();
  });

  document.getElementById('btn-cancel').addEventListener('click', async () => {
    if (activeTabId == null) return;
    const state = await sendTabMessage(activeTabId, { type: 'LT_CANCEL_TRANSLATE' });
    renderViewState(state);
  });

  chkAlwaysLang.addEventListener('change', async () => {
    const config = await loadConfig();
    const list = new Set(config.alwaysTranslateLangs || []);
    if (chkAlwaysLang.checked) list.add(currentDetectedLang);
    else list.delete(currentDetectedLang);
    await saveConfig({ alwaysTranslateLangs: Array.from(list) });
  });

  chkNeverDomain.addEventListener('change', async () => {
    if (!currentHostname) return;
    const config = await loadConfig();
    const list = new Set(config.neverTranslateDomains || []);
    if (chkNeverDomain.checked) list.add(currentHostname);
    else list.delete(currentHostname);
    await saveConfig({ neverTranslateDomains: Array.from(list) });
  });

  function openOptions() {
    sendRuntimeMessage({ type: 'LT_OPEN_OPTIONS' }).catch(() => {});
    window.close();
  }

  document.getElementById('btn-options').addEventListener('click', openOptions);
  document.getElementById('btn-footer-options').addEventListener('click', openOptions);
  document.getElementById('btn-error-settings').addEventListener('click', openOptions);
  document.getElementById('btn-close').addEventListener('click', () => window.close());

  ext.runtime.onMessage.addListener((message) => {
    if (message && message.type === 'LT_PROGRESS_BROADCAST' && message.state) {
      renderViewState(message.state);
    }
  });

  if (ext && ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener((changes) => {
      if (changes && changes.atlConfig && changes.atlConfig.newValue) {
        applyTheme(changes.atlConfig.newValue.theme || 'auto');
      }
    });
  }

  init();
})();
