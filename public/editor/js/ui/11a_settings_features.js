/* ==========================================================
   ui/11a_settings_features.js
   Backup, scorciatoie e strumenti avanzati delle impostazioni
   ========================================================== */

(function (App) {
  const SHORTCUTS_KEY = "pdfstudio_shortcuts_v1";
  const SHORTCUT_DEFINITIONS = [
    { id: "open", label: "Apri documento", defaultValue: "Mod+O" },
    { id: "save", label: "Salva PDF", defaultValue: "Mod+S" },
    { id: "saveAs", label: "Salva con nome", defaultValue: "Mod+Shift+S" },
    { id: "export", label: "Esporta documento", defaultValue: "Mod+Shift+E" },
    { id: "search", label: "Cerca nel PDF", defaultValue: "Mod+F" },
    { id: "undo", label: "Annulla", defaultValue: "Mod+Z" },
    { id: "redo", label: "Ripeti", defaultValue: "Mod+Shift+Z" },
    { id: "print", label: "Stampa", defaultValue: "Mod+P" },
    { id: "settings", label: "Apri impostazioni", defaultValue: "Mod+," }
  ];

  App.DEFAULT_SHORTCUTS = Object.fromEntries(SHORTCUT_DEFINITIONS.map(item => [item.id, item.defaultValue]));
  App.customShortcuts = { ...App.DEFAULT_SHORTCUTS };

  function migrateShortcuts(stored) {
    if (!stored || typeof stored !== "object") return {};
    if (!stored.save && stored.export === "Mod+S") delete stored.export;
    for (const id of ["save", "saveAs", "export"]) {
      if (!stored[id] && Object.values(stored).includes(App.DEFAULT_SHORTCUTS[id])) stored[id] = "";
    }
    return stored;
  }

  App.loadCustomShortcuts = function loadCustomShortcuts() {
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(SHORTCUTS_KEY) || "{}"); } catch { stored = {}; }
    stored = migrateShortcuts(stored);
    App.customShortcuts = { ...App.DEFAULT_SHORTCUTS };
    for (const item of SHORTCUT_DEFINITIONS) {
      if (typeof stored[item.id] === "string") App.customShortcuts[item.id] = stored[item.id];
    }
  };

  App.saveCustomShortcuts = function saveCustomShortcuts() {
    try { localStorage.setItem(SHORTCUTS_KEY, JSON.stringify(App.customShortcuts)); } catch {}
    App.updateSettingsModifiedIndicators?.();
  };

  App.shortcutFromEvent = function shortcutFromEvent(event) {
    const key = event.key === " " ? "Space" : event.key.length === 1 ? event.key.toUpperCase() : event.key;
    if (["Control", "Meta", "Alt", "Shift"].includes(key)) return "";
    return [event.ctrlKey || event.metaKey ? "Mod" : "", event.altKey ? "Alt" : "", event.shiftKey ? "Shift" : "", key]
      .filter(Boolean).join("+");
  };

  App.matchesShortcutAction = (event, action) => !!App.customShortcuts?.[action] && App.shortcutFromEvent?.(event) === App.customShortcuts[action];

  App.formatShortcut = value => String(value || "").replace("Mod", /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl").replaceAll("+", " + ");

  App.renderShortcutList = function renderShortcutList(query = "") {
    const list = document.getElementById("shortcutList");
    if (!list) return;
    const normalized = query.trim().toLowerCase();
    const items = SHORTCUT_DEFINITIONS.filter(item => item.label.toLowerCase().includes(normalized));
    list.replaceChildren();
    if (!items.length) {
      const empty = document.createElement("div"); empty.className = "settings-empty"; empty.textContent = "Nessun comando trovato."; list.append(empty); return true;
    }
    for (const item of items) {
      const row = document.createElement("div"); row.className = "settings-shortcut-row";
      const label = document.createElement("span"); label.textContent = item.label;
      const input = document.createElement("input");
      input.type = "text"; input.readOnly = true; input.value = App.formatShortcut(App.customShortcuts[item.id]);
      input.setAttribute("aria-label", `Scorciatoia per ${item.label}`);
      input.title = "Seleziona e premi la nuova combinazione";
      input.addEventListener("keydown", event => {
        event.preventDefault(); event.stopPropagation();
        if (event.key === "Escape" || event.key === "Tab") { input.blur(); return; }
        const value = App.shortcutFromEvent(event);
        if (!value) return;
        const conflict = SHORTCUT_DEFINITIONS.find(other => other.id !== item.id && App.customShortcuts[other.id] === value);
        const status = document.getElementById("shortcutStatus");
        if (conflict) {
          if (status) { status.textContent = `Già usata da “${conflict.label}”.`; status.classList.add("is-error"); }
          return;
        }
        App.customShortcuts[item.id] = value;
        App.saveCustomShortcuts?.();
        input.value = App.formatShortcut(value);
        if (status) { status.textContent = "Scorciatoia salvata."; status.classList.remove("is-error"); }
      });
      input.addEventListener("focus", () => input.select());
      row.append(label, input); list.append(row);
    }
  };

  App.resetCustomShortcuts = function resetCustomShortcuts(options = {}) {
    App.customShortcuts = { ...App.DEFAULT_SHORTCUTS };
    App.saveCustomShortcuts?.();
    App.renderShortcutList?.(document.getElementById("shortcutSearchInput")?.value || "");
    const status = document.getElementById("shortcutStatus");
    if (status) { status.textContent = ""; status.classList.remove("is-error"); }
    if (!options.silent) App.showSettingsSavedNote?.("Scorciatoie ripristinate.");
  };

  App.getBackupRecordSizeBytes = function getBackupRecordSizeBytes(record) {
    const sourceBytes = (record?.sources || []).reduce((total, source) => {
      const data = source?.data;
      // Binary PDFs can be hundreds of MB. String(typedArray) expands the
      // complete buffer into decimal text and can freeze the settings dialog.
      if (typeof data === "string") {
        const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
        return total + Math.max(0, Math.floor(data.length * 3 / 4) - padding);
      }
      return total + (Number(data?.byteLength ?? data?.size ?? 0) || 0);
    }, 0);
    const metadataBytes = new Blob([JSON.stringify({ ...record, sources: [] })]).size;
    return sourceBytes + metadataBytes;
  };

  App.formatStorageSize = function formatStorageSize(bytes) {
    const value = Number(bytes || 0);
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  };

  App.runShortcutAction = async function runShortcutAction(action) {
    if (action === "open") App.openDocumentPicker();
    else if (action === "save" || action === "saveAs") await App.savePdf?.({ as: action === "saveAs" });
    else if (action === "export") await App.exportWithOptions?.();
    else if (action === "search") App.openPdfSearch?.();
    else if (action === "undo") await App.undoLast?.();
    else if (action === "redo") await App.redoLast?.();
    else if (action === "print") await App.printDocument?.();
    else if (action === "settings") App.openSettingsPanel?.();
  };

  App.handleConfiguredShortcut = function handleConfiguredShortcut(event) {
    if (!App.customShortcuts) return false;
    const save = ["save", "saveAs"].find(id => App.matchesShortcutAction(event, id));
    if (save && (!App.isTextEntryActive?.() || event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (!event.repeat && !App.isModalDialogActive?.()) App.runShortcutAction?.(save);
      return true;
    }
    if (App.isTextEntryActive?.()) return false;
    const action = SHORTCUT_DEFINITIONS.find(item => App.matchesShortcutAction(event, item.id));
    if (!action) return false;
    event.preventDefault();
    App.runShortcutAction?.(action.id);
    return true;
  };

  let backupListRequest = null;
  let backupListRevision = 0;
  let renderedBackupRevision = -1;
  App.invalidateSettingsBackupList = () => { backupListRevision++; };
  App.refreshSettingsBackupList = function refreshSettingsBackupList(force = false) {
    if (force) App.invalidateSettingsBackupList();
    if (backupListRequest) return backupListRequest;
    if (renderedBackupRevision === backupListRevision) return Promise.resolve();
    const revision = backupListRevision;
    backupListRequest = renderBackupList().then(ok => {
      if (ok) renderedBackupRevision = revision;
    }).finally(() => { backupListRequest = null; });
    return backupListRequest;
  };

  async function renderBackupList() {
    const list = document.getElementById("settingsBackupList");
    if (!list) return;
    list.innerHTML = '<div class="settings-empty">Caricamento backup…</div>';
    try {
      const records = (await App.readAllBackupRecords?.() || [])
        .filter(record => Array.isArray(record.pages) && record.pages.length)
        .map(record => ({ id: record.id, documentName: record.documentName, savedAt: record.savedAt,
          pageCount: record.pages.length, bytes: App.getBackupRecordSizeBytes(record) }))
        .sort((a, b) => String(b.savedAt || "").localeCompare(String(a.savedAt || "")));
      const totalBytes = records.reduce((total, record) => total + record.bytes, 0);
      const usage = document.getElementById("settingsBackupUsage");
      if (usage) usage.textContent = `${records.length} ${records.length === 1 ? "sessione" : "sessioni"} · ${App.formatStorageSize(totalBytes)}`;
      list.replaceChildren();
      if (!records.length) {
        const empty = document.createElement("div"); empty.className = "settings-empty"; empty.textContent = "Nessun backup locale disponibile."; list.append(empty); return;
      }
      for (const record of records) {
        const row = document.createElement("div"); row.className = "settings-backup-row";
        const info = document.createElement("div");
        const name = document.createElement("strong"); name.textContent = record.documentName || "Documento senza nome";
        const meta = document.createElement("small");
        meta.textContent = `${record.pageCount} pagine · ${App.formatStorageSize(record.bytes)} · ${record.savedAt ? new Intl.DateTimeFormat("it", { dateStyle: "short", timeStyle: "short" }).format(new Date(record.savedAt)) : "data non disponibile"}`;
        info.append(name, meta);
        const actions = document.createElement("div"); actions.className = "settings-backup-actions";
        const restore = document.createElement("button"); restore.className = "btn small"; restore.type = "button"; restore.textContent = "Ripristina";
        restore.addEventListener("click", async () => {
          const confirmed = await App.showCustomConfirm?.(`Vuoi ripristinare “${record.documentName || "Documento senza nome"}”? Le modifiche correnti non salvate verranno sostituite.`, { title: "Ripristina backup", confirmText: "Ripristina", type: "warning" });
          if (!confirmed) return;
          const stored = await App.readBackupRecord?.(record.id);
          if (!stored) { await App.refreshSettingsBackupList?.(true); return; }
          await App.restoreLocalBackupState?.(stored); App.closeSettingsPanel?.();
        });
        const remove = document.createElement("button"); remove.className = "btn small danger"; remove.type = "button"; remove.textContent = "Elimina";
        remove.addEventListener("click", async () => {
          const confirmed = await App.showCustomConfirm?.(`Eliminare il backup di “${record.documentName || "Documento senza nome"}”?`, { title: "Elimina backup", confirmText: "Elimina", type: "warning" });
          if (!confirmed) return;
          await App.deleteBackupRecord?.(record.id); await App.refreshSettingsBackupList?.();
        });
        actions.append(restore, remove); row.append(info, actions); list.append(row);
      }
      return true;
    } catch {
      list.innerHTML = '<div class="settings-empty is-error">Impossibile leggere i backup locali.</div>';
      const usage = document.getElementById("settingsBackupUsage");
      if (usage) usage.textContent = "Spazio non disponibile";
    }
  };

  App.clearAllSettingsBackups = async function clearAllSettingsBackups() {
    const confirmed = await App.showCustomConfirm?.("Vuoi eliminare tutti i backup locali? Questa operazione non può essere annullata.", { title: "Elimina backup", confirmText: "Elimina tutti", type: "warning" });
    if (!confirmed) return;
    const records = await App.readAllBackupRecords?.() || [];
    await Promise.all(records.map(record => App.deleteBackupRecord?.(record.id)));
    await App.refreshSettingsBackupList?.();
    App.showSettingsSavedNote?.("Tutti i backup sono stati eliminati.");
  };

  App.clearRenderCachesFromSettings = async function clearRenderCachesFromSettings() {
    const status = document.getElementById("renderCacheStatus");
    if (status) status.textContent = "Pulizia…";
    App.invalidateThumbnailRenderCache?.();
    App.clearPdfCache?.();
    App.resetPdfSearch?.({ clearCache: true });
    if (status) status.textContent = "Cache svuotata.";
    App.showToast?.("Cache di rendering svuotata", "info");
  };

  App.refreshSettingsAppInfo = async function refreshSettingsAppInfo() {
    const offline = document.getElementById("appOfflineStatus");
    const lastCheck = document.getElementById("appLastUpdateCheck");
    const storage = document.getElementById("appStorageStatus");
    const navStorage = document.getElementById("settingsNavStorage");
    const storageBar = document.getElementById("settingsStorageBar");
    if (offline) {
      let ready = false;
      try { ready = !!(await navigator.serviceWorker?.getRegistration?.()); } catch {}
      offline.textContent = ready ? (navigator.onLine ? "Pronta" : "Attiva · offline") : "Non disponibile";
      offline.classList.toggle("is-offline", !navigator.onLine);
    }
    if (lastCheck) {
      const value = localStorage.getItem("pdfStudio.lastUpdateCheck");
      lastCheck.textContent = value ? new Intl.DateTimeFormat("it", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)) : "Mai";
    }
    if (storage && navigator.storage?.estimate) {
      try {
        const estimate = await navigator.storage.estimate();
        const used = Number(estimate.usage || 0) / (1024 * 1024);
        const quota = Number(estimate.quota || 0) / (1024 * 1024);
        storage.textContent = quota ? `${used.toFixed(1)} MB di ${Math.round(quota)} MB` : `${used.toFixed(1)} MB`;
        if (navStorage) navStorage.textContent = `${used.toFixed(1)} MB utilizzati`;
        if (storageBar) storageBar.style.width = `${quota ? Math.max(2, Math.min(100, (used / quota) * 100)) : 2}%`;
      } catch { storage.textContent = "Non disponibile"; }
    } else if (storage) storage.textContent = "Non disponibile";
  };

  App.exportAllSettings = function exportAllSettings() {
    const payload = { app: "PDF Studio", schemaVersion: 1, version: App.APP_VERSION || "3.19.0", exportedAt: new Date().toISOString(), settings: App.appSettings, shortcuts: App.customShortcuts };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = "pdf-studio-impostazioni.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  App.importAllSettings = async function importAllSettings(file) {
    try {
      const payload = JSON.parse(await file.text());
      if (!payload || typeof payload.settings !== "object") throw new Error("Formato non valido");
      const next = { ...App.DEFAULT_APP_SETTINGS };
      for (const key of Object.keys(next)) if (Object.prototype.hasOwnProperty.call(payload.settings, key)) next[key] = App.normalizeAppSettingValue(key, payload.settings[key]);
      App.appSettings = next;
      if (payload.shortcuts && typeof payload.shortcuts === "object") {
        const imported = migrateShortcuts(payload.shortcuts);
        for (const id of Object.keys(App.DEFAULT_SHORTCUTS)) if (typeof imported[id] === "string") App.customShortcuts[id] = imported[id];
        App.saveCustomShortcuts?.();
      }
      App.saveSettingsToStorage?.(); App.applySettingsToDocument?.(); App.syncSettingsPanel?.(); App.renderShortcutList?.(); App.scheduleSettingsRender?.("performanceMode");
      App.showSettingsSavedNote?.("Impostazioni importate correttamente.");
    } catch { App.showSettingsSavedNote?.("File impostazioni non valido."); }
  };

  App.bindSettingsFeatureEvents = function bindSettingsFeatureEvents() {
    App.loadCustomShortcuts?.();
    App.renderShortcutList?.();
    App.updateSettingsModifiedIndicators?.();
    document.getElementById("shortcutSearchInput")?.addEventListener("input", event => App.renderShortcutList?.(event.target.value));
    document.getElementById("resetShortcutsBtn")?.addEventListener("click", () => App.resetCustomShortcuts?.());
    document.getElementById("refreshBackupsBtn")?.addEventListener("click", () => App.refreshSettingsBackupList?.(true));
    window.addEventListener("storage", event => { if (event.key === "pdfStudio.backupListChanged") App.invalidateSettingsBackupList?.(); });
    document.getElementById("clearAllBackupsBtn")?.addEventListener("click", () => App.clearAllSettingsBackups?.());
    document.getElementById("clearRenderCacheBtn")?.addEventListener("click", () => App.clearRenderCachesFromSettings?.());
    document.getElementById("exportSettingsBtn")?.addEventListener("click", () => App.exportAllSettings?.());
    document.getElementById("importSettingsBtn")?.addEventListener("click", () => document.getElementById("importSettingsInput")?.click());
    document.getElementById("importSettingsInput")?.addEventListener("change", event => { const file = event.target.files?.[0]; if (file) App.importAllSettings?.(file); event.target.value = ""; });
    window.addEventListener("online", () => App.refreshSettingsAppInfo?.());
    window.addEventListener("offline", () => App.refreshSettingsAppInfo?.());
  };
})(window.PDFStudio);
