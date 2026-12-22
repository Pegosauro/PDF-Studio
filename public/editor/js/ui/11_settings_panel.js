/* ==========================================================
   ui/11_settings_panel.js
   Preferenze, tema e finestra impostazioni
   ========================================================== */

(function (App) {
  const STORAGE_KEY = "pdfstudio_app_settings_v1";
  const DEFAULT_SETTINGS = {
    commentMode: "float", commentAuthor: "",
    theme: "system", uiScale: "comfortable", toolbarSize: "normal", initialZoom: "fit", startupTool: "select", baseTextFont: "Helvetica",
    wheelZoomSpeed: 100, selectionColor: "#d71920", handleColor: "#d71920", handleSize: 12,
    selectionOutlineWidth: 2, thumbnailQuality: "medium", mainRenderQuality: "high", performanceMode: "auto",
    cachePolicy: "auto", reduceEffects: false, increasedContrast: false, dragSensitivity: 4, rotationSnapStep: 15,
    smartGuidesEnabled: true, keepToolActive: false, activePageColor: "#d71920",
    keepActiveThumbVisible: true, highlightActivePage: true,
    sidebarThumbnailSize: "normal", confirmDeletePages: true, confirmDeleteObjects: false,
    saveConfirmOverwrite: true, saveCheckChanges: true, saveKeepPrevious: true, saveAuto: false, saveEditable: true,
    backupEnabled: true, backupDelay: 30000, backupMaxSessions: 5
  };
  const NUMBER_KEYS = new Set(["wheelZoomSpeed", "handleSize", "selectionOutlineWidth", "dragSensitivity", "rotationSnapStep", "backupDelay", "backupMaxSessions"]);
  const CHECK_KEYS = new Set([
    "confirmDeletePages", "confirmDeleteObjects", "reduceEffects", "increasedContrast", "smartGuidesEnabled",
    "keepToolActive", "keepActiveThumbVisible", "highlightActivePage", "saveConfirmOverwrite", "saveCheckChanges", "saveKeepPrevious", "saveAuto", "saveEditable", "backupEnabled"
  ]);
  const COLOR_KEYS = new Set(["selectionColor", "handleColor", "activePageColor"]);
  const ENUMS = {
    commentMode: ["float", "margin"],
    theme: ["system", "light", "dark"], uiScale: ["compact", "comfortable", "large"], toolbarSize: ["compact", "normal", "large"],
    initialZoom: ["fit", "100", "125", "150"], startupTool: ["select", "pdf-object", "text", "highlight", "comment"],
    thumbnailQuality: ["low", "medium", "high", "max"], mainRenderQuality: ["normal", "high", "max"],
    performanceMode: ["auto", "light", "balanced", "quality"], cachePolicy: ["auto", "low", "balanced", "high"],
    sidebarThumbnailSize: ["small", "normal", "large"]
  };
  const PERFORMANCE_PRESETS = {
    auto: { thumbnailQuality: "medium", mainRenderQuality: "high", cachePolicy: "auto" },
    light: { thumbnailQuality: "low", mainRenderQuality: "normal", cachePolicy: "low" },
    balanced: { thumbnailQuality: "medium", mainRenderQuality: "high", cachePolicy: "balanced" },
    quality: { thumbnailQuality: "max", mainRenderQuality: "max", cachePolicy: "high" }
  };
  const SETTINGS_CATEGORY_KEYS = {
    comments: ["commentMode", "commentAuthor"],
    general: ["theme", "uiScale", "toolbarSize", "reduceEffects", "increasedContrast", "initialZoom"],
    editing: ["wheelZoomSpeed", "dragSensitivity", "rotationSnapStep", "smartGuidesEnabled"],
    tools: ["startupTool", "keepToolActive", "baseTextFont"],
    selection: ["selectionColor", "selectionOutlineWidth", "handleColor", "handleSize"],
    view: ["sidebarThumbnailSize", "keepActiveThumbVisible", "highlightActivePage", "activePageColor"],
    performance: ["performanceMode", "mainRenderQuality", "thumbnailQuality", "cachePolicy"],
    save: ["confirmDeleteObjects", "confirmDeletePages", "saveConfirmOverwrite", "saveCheckChanges", "saveKeepPrevious", "saveAuto", "saveEditable", "backupEnabled", "backupDelay", "backupMaxSessions"],
    shortcuts: [],
    about: []
  };

  App.DEFAULT_APP_SETTINGS = DEFAULT_SETTINGS;
  App.appSettings = { ...DEFAULT_SETTINGS };

  App.normalizeHexColor = function normalizeHexColor(value, fallback = "#d71920") {
    const text = String(value || "").trim();
    return /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : fallback;
  };

  App.normalizeAppSettingValue = function normalizeAppSettingValue(key, value) {
    if (key === "commentAuthor") return typeof value === "string" ? value.trim().slice(0, 120) : "";
    if (CHECK_KEYS.has(key)) return !!value;
    if (COLOR_KEYS.has(key)) return App.normalizeHexColor(value, DEFAULT_SETTINGS[key]);
    if (ENUMS[key]) return ENUMS[key].includes(String(value)) ? String(value) : DEFAULT_SETTINGS[key];
    if (key === "baseTextFont") return App.getFontDefinition?.(String(value || ""))?.value || DEFAULT_SETTINGS.baseTextFont;
    if (!NUMBER_KEYS.has(key)) return value ?? DEFAULT_SETTINGS[key];
    const raw = Number(value);
    const fallback = DEFAULT_SETTINGS[key];
    const number = Number.isFinite(raw) ? raw : fallback;
    if (key === "wheelZoomSpeed") return Math.min(200, Math.max(25, number));
    if (key === "handleSize") return Math.min(22, Math.max(6, number));
    if (key === "selectionOutlineWidth") return Math.min(4, Math.max(1, number));
    if (key === "dragSensitivity") return Math.round(Math.min(12, Math.max(1, number)));
    if (key === "rotationSnapStep") return [5, 10, 15, 30, 45, 90].includes(number) ? number : fallback;
    if (key === "backupDelay") return [15000, 30000, 60000, 120000].includes(number) ? number : fallback;
    if (key === "backupMaxSessions") return [3, 5, 10, 20].includes(number) ? number : fallback;
    return number;
  };

  App.loadSettingsFromStorage = function loadSettingsFromStorage() {
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}"); } catch { stored = {}; }
    const next = { ...DEFAULT_SETTINGS };
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (Object.prototype.hasOwnProperty.call(stored, key)) next[key] = App.normalizeAppSettingValue(key, stored[key]);
    }
    App.appSettings = next;
    if (!App.getActiveDocument?.() && !App.state?.pages?.length && App.state) App.state.defaultTextFont = next.baseTextFont;
    if (next.performanceMode !== "auto" && next.thumbnailQuality === "medium" && next.mainRenderQuality === "high" && next.cachePolicy === "auto") {
      App.applyPerformancePreset?.(next.performanceMode);
      App.saveSettingsToStorage?.();
    }
    App.applySettingsToDocument?.();
    App.syncSettingsPanel?.();
    return next;
  };

  App.saveSettingsToStorage = function saveSettingsToStorage() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(App.appSettings || DEFAULT_SETTINGS)); }
    catch (error) { App.debug?.("Impossibile salvare le impostazioni", error); }
  };

  App.getSetting = key => App.appSettings?.[key] ?? DEFAULT_SETTINGS[key];
  App.getBaseTextFont = () => App.getFontDefinition?.(App.getSetting("baseTextFont"))?.value || DEFAULT_SETTINGS.baseTextFont;
  App.getDocumentTextFont = () => App.getFontDefinition?.(App.state?.defaultTextFont || App.getBaseTextFont())?.value || DEFAULT_SETTINGS.baseTextFont;
  App.getWheelZoomFactor = () => 1 + (App.ZOOM_WHEEL_FACTOR - 1) * ((App.getSetting("wheelZoomSpeed") || 100) / 100);
  App.getHandleSize = () => App.normalizeAppSettingValue("handleSize", App.getSetting("handleSize"));
  App.getDragThreshold = () => App.normalizeAppSettingValue("dragSensitivity", App.getSetting("dragSensitivity"));
  App.getRotationSnapStep = () => App.normalizeAppSettingValue("rotationSnapStep", App.getSetting("rotationSnapStep"));
  App.getInitialZoomValue = fitZoom => App.getSetting("initialZoom") === "fit" ? fitZoom : Number(App.getSetting("initialZoom")) / 100;

  App.getPerformancePreset = mode => ({ ...(PERFORMANCE_PRESETS[mode] || PERFORMANCE_PRESETS.auto) });

  App.applyPerformancePreset = function applyPerformancePreset(mode = App.getSetting("performanceMode")) {
    const preset = App.getPerformancePreset(mode);
    for (const [key, value] of Object.entries(preset)) App.appSettings[key] = value;
    return preset;
  };

  App.isPerformanceCustomized = function isPerformanceCustomized() {
    const preset = App.getPerformancePreset(App.getSetting("performanceMode"));
    return Object.entries(preset).some(([key, value]) => App.getSetting(key) !== value);
  };

  App.applyCachePolicy = function applyCachePolicy() {
    if (!App.performance) return;
    const policy = App.getSetting("cachePolicy");
    const memory = Number(navigator.deviceMemory || 0);
    const automatic = App.state?.isLargePdf || (memory && memory <= 4) ? 14 : 28;
    App.performance.thumbMaxQueueLargePdf = policy === "low" ? 12 : policy === "balanced" ? 28 : policy === "high" ? 48 : automatic;
  };

  App.getPerformanceQualityFactor = function getPerformanceQualityFactor() {
    const mode = App.getSetting("performanceMode");
    return mode === "auto" && App.state?.isLargePdf ? 0.82 : 1;
  };
  App.getThumbnailQualityFactor = function getThumbnailQualityFactor() {
    const quality = App.getSetting("thumbnailQuality");
    const base = quality === "low" ? 0.72 : quality === "high" ? 1.28 : quality === "max" ? 1.55 : 1;
    return base * App.getPerformanceQualityFactor();
  };
  App.getMainRenderQualityFactor = function getMainRenderQualityFactor() {
    const quality = App.getSetting("mainRenderQuality");
    const base = quality === "normal" ? 1 : quality === "max" ? 1.75 : 1.35;
    return Math.min(2.25, Math.max(0.75, base * App.getPerformanceQualityFactor()));
  };
  App.getCanvasSmoothingQuality = () => App.getSetting("mainRenderQuality") === "normal" ? "medium" : "high";
  App.hexToRgba = function hexToRgba(hex, alpha = 1) {
    const safe = App.normalizeHexColor(hex).replace("#", "");
    return `rgba(${parseInt(safe.slice(0, 2), 16)}, ${parseInt(safe.slice(2, 4), 16)}, ${parseInt(safe.slice(4, 6), 16)}, ${alpha})`;
  };

  App.applySettingsToDocument = function applySettingsToDocument() {
    const root = document.documentElement;
    const body = document.body;
    const selection = App.getSetting("selectionColor");
    const handles = App.getSetting("handleColor");
    const activePage = App.getSetting("activePageColor");
    const handleSize = App.getHandleSize();
    const thumbSize = App.getSetting("sidebarThumbnailSize");
    const requestedTheme = App.getSetting("theme");
    const resolvedTheme = requestedTheme === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : requestedTheme;
    root.dataset.theme = resolvedTheme;
    root.style.colorScheme = resolvedTheme;
    root.style.setProperty("--selection-color", selection);
    root.style.setProperty("--selection-soft", App.hexToRgba(selection, 0.10));
    root.style.setProperty("--selection-outline-width", `${App.getSetting("selectionOutlineWidth")}px`);
    root.style.setProperty("--handle-color", handles);
    root.style.setProperty("--handle-size", `${handleSize}px`);
    root.style.setProperty("--handle-offset", `${-(handleSize / 2)}px`);
    root.style.setProperty("--handle-edge-long", `${Math.max(18, handleSize * 2)}px`);
    root.style.setProperty("--handle-edge-short", `${Math.max(6, Math.round(handleSize * 0.58))}px`);
    root.style.setProperty("--active-page-color", App.getSetting("highlightActivePage") ? activePage : "var(--line)");
    root.style.setProperty("--active-page-soft", App.hexToRgba(activePage, App.getSetting("highlightActivePage") ? 0.12 : 0));
    root.style.setProperty("--settings-sidebar-width", thumbSize === "small" ? "220px" : thumbSize === "large" ? "330px" : "260px");
    if (body) {
      body.dataset.performanceMode = App.getSetting("performanceMode");
      body.dataset.uiScale = App.getSetting("uiScale");
      if (!App.isSettingsPanelOpen?.()) App.scheduleCommentLayout?.();
      body.dataset.toolbarSize = App.getSetting("toolbarSize");
      body.classList.toggle("reduce-effects", !!App.getSetting("reduceEffects"));
      body.classList.toggle("increased-contrast", !!App.getSetting("increasedContrast"));
    }
    App.applyCachePolicy?.();
  };

  App.updateSettingsModifiedIndicators = function updateSettingsModifiedIndicators() {
    document.querySelectorAll("[data-settings-tab]").forEach(button => {
      const tab = button.dataset.settingsTab;
      let modified = (SETTINGS_CATEGORY_KEYS[tab] || []).some(key => App.getSetting(key) !== DEFAULT_SETTINGS[key]);
      if (tab === "shortcuts" && App.DEFAULT_SHORTCUTS) {
        modified = Object.keys(App.DEFAULT_SHORTCUTS).some(key => App.customShortcuts?.[key] !== App.DEFAULT_SHORTCUTS[key]);
      }
      if (tab === "tools") modified = modified || !!App.hasCustomToolbarLayout?.();
      button.classList.toggle("modified", modified);
    });
    document.getElementById("performanceCustomBadge")?.classList.toggle("hidden", !App.isPerformanceCustomized?.());
  };

  App.syncSettingsPanel = function syncSettingsPanel(keys = null) {
    document.querySelectorAll("[data-setting-key]").forEach(control => {
      const key = control.dataset.settingKey;
      if (keys && !keys.includes(key)) return;
      const value = App.getSetting(key);
      if (control.type === "checkbox" || control.type === "radio") {
        const checked = control.type === "checkbox" ? !!value : String(control.value) === String(value);
        if (control.checked !== checked) control.checked = checked;
      } else if (control.value !== String(value)) control.value = String(value);
      if (key === "baseTextFont") App.syncFontPickerFromSelect?.(control);
    });
    document.querySelectorAll('[data-setting-key="backupDelay"], [data-setting-key="backupMaxSessions"]').forEach(control => {
      control.disabled = !App.getSetting("backupEnabled");
    });
    if (!keys || keys.includes("baseTextFont")) App.syncDocumentTextFontSettingUi?.();
    App.updateSettingsModifiedIndicators?.();
  };

  App.syncDocumentTextFontSettingUi = function syncDocumentTextFontSettingUi() {
    const output = document.getElementById("currentDocumentTextFont");
    if (!output) return;
    const font = App.getFontDefinition?.(App.getDocumentTextFont()) || { label: App.getDocumentTextFont() };
    output.value = font.label || font.value || "Helvetica";
    output.textContent = output.value;
    output.style.fontFamily = App.cssFont?.(font.value) || "inherit";
  };

  App.showSettingsSavedNote = function showSettingsSavedNote(message = "Impostazioni salvate automaticamente su questo dispositivo.") {
    const note = document.getElementById("settingsSaveNote");
    if (!note) return;
    note.textContent = message;
    note.classList.add("settings-save-note-active");
    clearTimeout(App.state.settingsSaveNoteTimer);
    App.state.settingsSaveNoteTimer = setTimeout(() => note.classList.remove("settings-save-note-active"), 1200);
  };

  // Preferences are saved immediately. Expensive PDF work is coalesced and
  // postponed until the modal closes, so scrolling never competes for it.
  const pendingRender = new Set();
  let pendingOverlay = false;
  let renderTimer = null;
  App.isSettingsPanelOpen = () => {
    const panel = App.els?.settingsPanel;
    return !!panel && !panel.classList.contains("hidden");
  };

  function requestSettingsRender() {
    clearTimeout(renderTimer);
    renderTimer = null;
    if (App.isSettingsPanelOpen()) return;
    if (!pendingRender.size && !pendingOverlay) return;
    renderTimer = setTimeout(async () => {
      renderTimer = null;
      if (App.isSettingsPanelOpen()) return;
      const keys = [...pendingRender];
      pendingRender.clear();
      const overlay = pendingOverlay;
      pendingOverlay = false;
      const redrawPdf = keys.some(key => ["mainRenderQuality", "performanceMode"].includes(key));
      const redrawThumbs = keys.some(key => ["thumbnailQuality", "sidebarThumbnailSize", "performanceMode"].includes(key));
      try {
        if (redrawThumbs) App.invalidateThumbnailRenderCache?.();
        const resized = keys.includes("viewport") && await App.onWindowResize?.();
        if (!resized && redrawPdf && App.getCurrentPage?.()) await App.renderCurrentPage?.();
        else if (!resized && overlay) App.renderOverlay?.();
        if (redrawThumbs) await App.renderThumbs?.();
      } catch (error) {
        App.debug?.("Impossibile aggiornare il documento dopo le impostazioni", error);
      } finally {
        App.processThumbRenderQueue?.();
      }
    }, 60);
  }

  App.scheduleSettingsRender = function scheduleSettingsRender(key) {
    pendingRender.add(key);
    requestSettingsRender();
  };

  App.updateSettingFromControl = function updateSettingFromControl(control) {
    const key = control?.dataset?.settingKey;
    if (!key || !Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) return;
    const rawValue = control.type === "checkbox" ? control.checked : control.value;
    const next = App.normalizeAppSettingValue(key, rawValue);
    if (App.getSetting(key) === next) return;
    App.appSettings[key] = next;
    if (key === "performanceMode") App.applyPerformancePreset?.(App.appSettings[key]);
    App.saveSettingsToStorage?.();
    if (["theme", "uiScale", "toolbarSize", "selectionColor", "selectionOutlineWidth", "handleColor", "handleSize", "sidebarThumbnailSize", "activePageColor", "highlightActivePage", "performanceMode", "cachePolicy", "reduceEffects", "increasedContrast"].includes(key)) App.applySettingsToDocument?.();
    App.syncSettingsPanel?.(key === "performanceMode" ? [key, "thumbnailQuality", "mainRenderQuality", "cachePolicy"] : [key]);
    App.showSettingsSavedNote?.();
    App.applySettingsSideEffects?.(key);
  };

  App.applySettingsSideEffects = function applySettingsSideEffects(key) {
    if (["handleColor", "handleSize", "selectionColor", "selectionOutlineWidth"].includes(key)) {
      if (App.isSettingsPanelOpen()) pendingOverlay = true;
      else App.renderOverlay?.();
    }
    if (key === "commentMode" && !App.isSettingsPanelOpen()) App.scheduleCommentLayout?.();
    if (["thumbnailQuality", "sidebarThumbnailSize", "activePageColor", "highlightActivePage", "mainRenderQuality", "performanceMode", "cachePolicy"].includes(key)) App.scheduleSettingsRender?.(key);
    if (key === "saveAuto") App.schedulePdfAutosave?.();
    if (["backupEnabled", "backupDelay"].includes(key)) {
      clearTimeout(App.localBackup?.timer);
      if (App.getSetting("backupEnabled")) App.scheduleLocalBackup?.();
    }
    if (key === "backupMaxSessions") {
      App.pruneLocalBackupSessions?.()
        .then?.(() => App.refreshSettingsBackupList?.())
        .catch?.(error => App.debug?.("Impossibile applicare il limite dei backup", error));
    }
    if (key === "smartGuidesEnabled" && !App.getSetting("smartGuidesEnabled")) {
      App.state.snapLockedActive = false;
      App.clearSmartGuides?.();
      if (App.isSettingsPanelOpen()) pendingOverlay = true;
      else App.queueRenderOverlay?.();
    }
    if (key === "keepActiveThumbVisible" && !App.getSetting("keepActiveThumbVisible")) App.cancelSelectedThumbScroll?.();
    if (key === "baseTextFont" && !App.getActiveDocument?.() && !App.state?.pages?.length) {
      App.state.defaultTextFont = App.getBaseTextFont();
      App.applyDocumentTextFontToInspector?.();
      App.syncDocumentTextFontSettingUi?.();
    }
  };

  App.activateSettingsTab = function activateSettingsTab(tab = "general") {
    App.state.settingsActiveTab = tab;
    document.querySelectorAll("[data-settings-tab]").forEach(button => {
      const active = button.dataset.settingsTab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-current", active ? "page" : "false");
    });
    document.querySelectorAll("[data-settings-panel]").forEach(panel => panel.classList.toggle("hidden", panel.dataset.settingsPanel !== tab));
    if (tab === "save") App.refreshSettingsBackupList?.();
    if (tab === "tools") {
      App.renderToolbarSettingsGuide?.();
      App.syncDocumentTextFontSettingUi?.();
    }
    if (tab === "about") App.refreshSettingsAppInfo?.();
    const resetCategory = document.getElementById("settingsResetCategoryBtn");
    if (resetCategory) resetCategory.disabled = tab === "about";
  };

  App.getSettingsFocusable = () => [...(App.els.settingsPanel?.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])') || [])]
    .filter(element => !element.closest(".hidden") && element.getClientRects().length);

  // Settings are outside the editor's rendering layer. Remember the existing
  // inert state so closing the dialog cannot unlock another modal's background.
  let settingsBackground = [];
  App.openSettingsPanel = function openSettingsPanel(tab = "general") {
    App.refreshPreviousPdf?.();
    const panel = App.els.settingsPanel;
    if (!panel) return;
    if (!panel.classList.contains("hidden")) {
      App.activateSettingsTab?.(tab);
      return;
    }
    App.state.settingsPreviousFocus = document.activeElement;
    const backdrop = document.getElementById("settingsBackdrop");
    backdrop?.classList.remove("hidden");
    backdrop?.setAttribute("aria-hidden", "false");
    panel.classList.remove("hidden");
    document.body.classList.add("settings-open");
    App.els.settingsBtn?.classList.add("active");
    App.els.settingsBtn?.setAttribute("aria-expanded", "true");
    settingsBackground = [...document.querySelectorAll("body > .app, #commentComposer, #commentMargin, #cropQuickActions")]
      .map(node => [node, node.inert]);
    settingsBackground.forEach(([node]) => { node.inert = true; });
    App.activateSettingsTab?.(tab);
    App.syncSettingsPanel?.();
    App.refreshSettingsAppInfo?.();
    requestAnimationFrame(() => panel.focus());
  };

  App.closeSettingsPanel = function closeSettingsPanel() {
    if (App.isAppReloadBusy?.()) return;
    if (App.els.settingsPanel?.classList.contains("hidden")) return;
    App.els.settingsPanel?.classList.add("hidden");
    const backdrop = document.getElementById("settingsBackdrop");
    backdrop?.classList.add("hidden");
    backdrop?.setAttribute("aria-hidden", "true");
    document.body.classList.remove("settings-open");
    App.els.settingsBtn?.classList.remove("active");
    App.els.settingsBtn?.setAttribute("aria-expanded", "false");
    settingsBackground.forEach(([node, wasInert]) => { node.inert = wasInert; });
    settingsBackground = [];
    App.state.settingsPreviousFocus?.focus?.({ preventScroll: true });
    App.scheduleCommentLayout?.();
    requestSettingsRender();
    if (!pendingRender.size && !pendingOverlay) App.processThumbRenderQueue?.();
  };

  App.toggleSettingsPanel = function toggleSettingsPanel(event) {
    event?.preventDefault?.(); event?.stopPropagation?.();
    if (App.els.settingsPanel?.classList.contains("hidden")) App.openSettingsPanel?.();
    else App.closeSettingsPanel?.();
  };

  App.resetAppSettings = async function resetAppSettings() {
    const confirmed = await App.showCustomConfirm?.("Vuoi riportare tutte le impostazioni ai valori predefiniti?", { title: "Ripristina impostazioni", confirmText: "Ripristina", type: "warning" });
    if (!confirmed) return;
    App.appSettings = { ...DEFAULT_SETTINGS };
    App.saveSettingsToStorage?.();
    App.applySettingsToDocument?.();
    App.syncSettingsPanel?.();
    App.resetCustomShortcuts?.({ silent: true });
    App.resetToolbarLayout?.({ silent: true });
    App.showSettingsSavedNote?.("Impostazioni ripristinate.");
    App.applySettingsSideEffects?.("backupEnabled");
    App.applySettingsSideEffects?.("baseTextFont");
    App.scheduleSettingsRender?.("performanceMode");
  };

  App.resetSettingsCategory = async function resetSettingsCategory() {
    const tab = App.state.settingsActiveTab || "general";
    if (tab === "about") return;
    const label = document.querySelector(`[data-settings-tab="${tab}"] span`)?.textContent || "categoria";
    const confirmed = await App.showCustomConfirm?.(`Vuoi ripristinare la categoria “${label}”?`, { title: "Ripristina categoria", confirmText: "Ripristina", type: "warning" });
    if (!confirmed) return;
    if (tab === "shortcuts") {
      App.resetCustomShortcuts?.({ silent: true });
    } else {
      for (const key of SETTINGS_CATEGORY_KEYS[tab] || []) App.appSettings[key] = DEFAULT_SETTINGS[key];
      if (tab === "performance") App.applyPerformancePreset?.(DEFAULT_SETTINGS.performanceMode);
      if (tab === "tools") App.resetToolbarLayout?.({ silent: true });
      App.saveSettingsToStorage?.();
      App.applySettingsToDocument?.();
      App.syncSettingsPanel?.();
      const sideEffectKey = { editing: "smartGuidesEnabled", tools: "baseTextFont", selection: "selectionColor", view: "sidebarThumbnailSize", performance: "performanceMode", save: "backupEnabled" }[tab];
      if (sideEffectKey) App.applySettingsSideEffects?.(sideEffectKey);
    }
    App.updateSettingsModifiedIndicators?.();
    App.showSettingsSavedNote?.(`Categoria “${label}” ripristinata.`);
  };

  App.bindSettingsEvents = function bindSettingsEvents() {
    App.els.settingsBtn?.setAttribute("aria-expanded", "false");
    App.els.settingsBtn?.setAttribute("aria-haspopup", "dialog");
    App.els.settingsBtn?.addEventListener("click", App.toggleSettingsPanel);
    App.els.settingsCloseBtn?.addEventListener("click", App.closeSettingsPanel);
    App.els.settingsResetBtn?.addEventListener("click", App.resetAppSettings);
    document.getElementById("settingsResetCategoryBtn")?.addEventListener("click", App.resetSettingsCategory);
    document.getElementById("settingsBackdrop")?.addEventListener("click", App.closeSettingsPanel);
    document.querySelectorAll("[data-settings-tab]").forEach(button => button.addEventListener("click", () => App.activateSettingsTab(button.dataset.settingsTab)));
    document.querySelectorAll("[data-settings-tab]").forEach(button => button.addEventListener("keydown", event => {
      if (!["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(event.key)) return;
      event.preventDefault();
      const buttons = [...document.querySelectorAll("[data-settings-tab]")];
      const direction = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 : -1;
      const target = buttons[(buttons.indexOf(button) + direction + buttons.length) % buttons.length];
      target.focus(); App.activateSettingsTab?.(target.dataset.settingsTab);
    }));
    document.querySelector('[data-setting-key="commentAuthor"]')?.addEventListener("input", event => {
      App.appSettings.commentAuthor = App.normalizeAppSettingValue("commentAuthor", event.target.value);
      App.saveSettingsToStorage();
    });
    document.querySelectorAll("[data-setting-key]").forEach(control => control.addEventListener(control.type === "range" ? "input" : "change", () => App.updateSettingFromControl(control)));
    document.addEventListener("keydown", event => {
      const panel = App.els.settingsPanel;
      if (!panel || panel.inert || panel.classList.contains("hidden")) return;
      if (event.key === "Escape") { event.preventDefault(); App.closeSettingsPanel?.(); return; }
      if (event.key !== "Tab") return;
      const focusable = App.getSettingsFocusable?.() || [];
      if (!focusable.length) { event.preventDefault(); panel.focus(); return; }
      const first = focusable[0]; const last = focusable.at(-1);
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => { if (App.getSetting("theme") === "system") App.applySettingsToDocument?.(); });
  };
})(window.PDFStudio);
