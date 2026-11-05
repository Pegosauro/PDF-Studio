/* ==========================================================
   core/98_diagnostics.js
   Diagnostica attivabile con ?debug=1
   ========================================================== */

(function (App) {
  App.diagnostics = {
    enabled: false,
    panel: null,
    body: null,
    errors: [],
    warnings: [],
    checks: []
  };

  App.isDebugMode = function isDebugMode() {
    const params = new URLSearchParams(window.location.search);
    return params.get("debug") === "1" || params.get("debug") === "true";
  };

  App.enableDiagnosticsIfNeeded = function enableDiagnosticsIfNeeded() {
    App.diagnostics.enabled = App.isDebugMode();

    window.addEventListener("error", event => {
      App.logDiagnosticError("Errore JavaScript", event.error || event.message);
    });

    window.addEventListener("unhandledrejection", event => {
      App.logDiagnosticError("Errore Promise non gestito", event.reason);
    });

    if (!App.diagnostics.enabled) return;

    App.createDiagnosticsPanel();
    App.logDiagnosticInfo("Diagnostica attiva");
  };

  App.createDiagnosticsPanel = function createDiagnosticsPanel() {
    if (App.diagnostics.panel) return;

    const panel = document.createElement("div");
    panel.id = "diagnosticsPanel";
    panel.innerHTML = `
      <div class="diagnostics-header">
        <strong>Diagnostica PDF Studio</strong>
        <button type="button" id="diagnosticsClearBtn">Pulisci</button>
      </div>
      <div class="diagnostics-body" id="diagnosticsBody">Avvio diagnostica...</div>
    `;

    document.body.appendChild(panel);

    App.diagnostics.panel = panel;
    App.diagnostics.body = panel.querySelector("#diagnosticsBody");

    panel.querySelector("#diagnosticsClearBtn").addEventListener("click", () => {
      App.diagnostics.errors = [];
      App.diagnostics.warnings = [];
      App.diagnostics.checks = [];
      App.diagnostics.body.textContent = "Diagnostica pulita.";
    });
  };

  App.logDiagnosticInfo = function logDiagnosticInfo(message) {
    App.diagnostics.checks.push(message);
    App.renderDiagnostics();
  };

  App.logDiagnosticWarning = function logDiagnosticWarning(message) {
    App.diagnostics.warnings.push(message);
    App.renderDiagnostics();
  };

  App.logDiagnosticError = function logDiagnosticError(message, error = null) {
    const formatted = App.formatDiagnosticError(message, error);
    App.diagnostics.errors.push(formatted);
    console.error(message, error);

    App.showToast("Errore tecnico. Apri con ?debug=1 per i dettagli.", "error");
    App.renderDiagnostics();
  };

  App.formatDiagnosticError = function formatDiagnosticError(message, error = null) {
    if (!error) return message;

    if (typeof error === "string") {
      return `${message}: ${error}`;
    }

    return [
      message,
      error.name ? `Nome: ${error.name}` : "",
      error.message ? `Messaggio: ${error.message}` : "",
      error.stack ? `Stack: ${error.stack}` : ""
    ].filter(Boolean).join("\n");
  };

  App.renderDiagnostics = function renderDiagnostics() {
    if (!App.diagnostics.enabled || !App.diagnostics.body) return;

    const lines = [];

    lines.push(`Errori: ${App.diagnostics.errors.length}`);
    lines.push(`Avvisi: ${App.diagnostics.warnings.length}`);
    lines.push(`Check: ${App.diagnostics.checks.length}`);
    lines.push("");

    if (App.diagnostics.errors.length) {
      lines.push("ERRORI");
      App.diagnostics.errors.forEach((item, index) => {
        lines.push(`${index + 1}. ${item}`);
      });
      lines.push("");
    }

    if (App.diagnostics.warnings.length) {
      lines.push("AVVISI");
      App.diagnostics.warnings.forEach((item, index) => {
        lines.push(`${index + 1}. ${item}`);
      });
      lines.push("");
    }

    if (App.diagnostics.checks.length) {
      lines.push("CHECK");
      App.diagnostics.checks.forEach((item, index) => {
        lines.push(`${index + 1}. ${item}`);
      });
    }

    App.diagnostics.body.textContent = lines.join("\n");
  };

  App.showToast = function showToast(message, type = "info", options = {}) {
    let toast = document.getElementById("appToast");

    if (!toast) {
      toast = document.createElement("div");
      toast.id = "appToast";
      document.body.appendChild(toast);
    }

    const actionLabel = typeof options.actionLabel === "string" ? options.actionLabel.trim() : "";
    const onAction = typeof options.onAction === "function" ? options.onAction : null;
    const duration = Math.max(1000, Number(options.duration) || 3500);
    const messageNode = document.createElement("span");
    messageNode.className = "app-toast-message";
    messageNode.textContent = message;

    toast.replaceChildren(messageNode);
    toast.className = `app-toast ${type}${actionLabel && onAction ? " has-action" : ""} visible`;
    toast.setAttribute("role", type === "error" ? "alert" : "status");
    toast.setAttribute("aria-live", type === "error" ? "assertive" : "polite");

    if (actionLabel && onAction) {
      const actionButton = document.createElement("button");
      actionButton.type = "button";
      actionButton.className = "app-toast-action";
      actionButton.textContent = actionLabel;
      actionButton.addEventListener("click", async () => {
        actionButton.disabled = true;
        clearTimeout(App.toastTimer);
        toast.classList.remove("visible");
        await onAction();
      }, { once: true });
      toast.appendChild(actionButton);
    }

    clearTimeout(App.toastTimer);
    App.toastTimer = setTimeout(() => {
      toast.classList.remove("visible");
    }, duration);
  };

  App.runStartupChecks = function runStartupChecks() {
    const checks = [
      ["pdfjsLib", () => !!window.pdfjsLib],
      ["PDFLib", () => !!window.PDFLib],
      ["JSZip", () => !!window.JSZip],
      ["Fontkit se font personalizzati presenti", () => !(Array.isArray(App.customFonts) && App.customFonts.length) || !!(window.fontkit || window.Fontkit)],
      ["PDFStudio namespace", () => !!window.PDFStudio],
      ["DOM cache", () => !!App.els && Object.keys(App.els).length > 0],
      ["Pagine state", () => Array.isArray(App.state.pages)],
      ["Thumbnail cache", () => App.state.thumbMap instanceof Map],
      ["Funzione loadPdfFiles", () => typeof App.loadPdfFiles === "function"],
      ["Funzione renderCurrentPage", () => typeof App.renderCurrentPage === "function"],
      ["Funzione renderOverlay", () => typeof App.renderOverlay === "function"],
      ["Funzione queueRenderOverlay", () => typeof App.queueRenderOverlay === "function"],
      ["Funzione renderThumbs", () => typeof App.renderThumbs === "function"],
      ["Funzione renderPdfOutline", () => typeof App.renderPdfOutline === "function"],
      ["Funzione setSidebarMode", () => typeof App.setSidebarMode === "function"],
      ["Funzione exportPdf", () => typeof App.exportPdf === "function"],
      ["Funzione saveProjectFile", () => typeof App.saveProjectFile === "function"],
      ["Funzione openProjectFile", () => typeof App.openProjectFile === "function"],
      ["Funzione handleOpenFiles", () => typeof App.handleOpenFiles === "function"],
      ["Funzione createExportReport", () => typeof App.createExportReport === "function"],
      ["Funzione getPdfDocumentForPage", () => typeof App.getPdfDocumentForPage === "function"],
      ["Funzione queueVisibleThumbRenders", () => typeof App.queueVisibleThumbRenders === "function"],
      ["Funzione scheduleVisibleThumbRenders", () => typeof App.scheduleVisibleThumbRenders === "function"],
      ["Funzione exportBookmarksToPdf", () => typeof App.exportBookmarksToPdf === "function"],
      ["Funzione addCustomBookmark", () => typeof App.addCustomBookmark === "function"],
      ["Funzione setTool", () => typeof App.setTool === "function"],
      ["Funzione duplicateSelectedAnnotation", () => typeof App.duplicateSelectedAnnotation === "function"],
      ["Funzione copySelectedAnnotation", () => typeof App.copySelectedAnnotation === "function"],
      ["Funzione pasteAnnotation", () => typeof App.pasteAnnotation === "function"],
      ["Funzione moveSelectedLayer", () => typeof App.moveSelectedLayer === "function"],
      ["Funzione toggleSelectedLock", () => typeof App.toggleSelectedLock === "function"],
      ["Funzione renderLivePreview", () => typeof App.renderLivePreview === "function"],
      ["Funzione switchToSelectKeepSelection", () => typeof App.switchToSelectKeepSelection === "function"],
      ["Funzione saveLocalBackup", () => typeof App.saveLocalBackup === "function"],
      ["Funzione checkLocalBackupOnStartup", () => typeof App.checkLocalBackupOnStartup === "function"],
      ["Gestione documenti multipli", () => !!App.documents && typeof App.createDocumentSession === "function"],
      ["Barra schede documenti", () => !!App.els.documentTabsBar && !!App.els.documentTabsList],
      ["Funzione createFloatingToolbar", () => typeof App.createFloatingToolbar === "function"],
      ["Funzione snapLineEndpointToAngle", () => typeof App.snapLineEndpointToAngle === "function"],
      ["Funzione applyRotationInput", () => typeof App.applyRotationInput === "function"],
      ["Funzione applyLineProps", () => typeof App.applyLineProps === "function"],
      ["Funzione buildSmartGuides", () => typeof App.buildSmartGuides === "function"],
      ["Funzione constrainResizeBoxAspect", () => typeof App.constrainResizeBoxAspect === "function"],
      ["Funzione alignSelectedTextToPage", () => typeof App.alignSelectedTextToPage === "function"],
      ["Funzione updateInspectorVisibility", () => typeof App.updateInspectorVisibility === "function"],
      ["Funzione rotateSelectedPages", () => typeof App.rotateSelectedPages === "function"],
      ["Funzione exportSelectedPages", () => typeof App.exportSelectedPages === "function"],
      ["Funzione createPageMenus", () => typeof App.createPageMenus === "function"]
    ];

    checks.forEach(([label, test]) => {
      try {
        if (test()) {
          App.logDiagnosticInfo(`OK: ${label}`);
        } else {
          App.logDiagnosticWarning(`KO: ${label}`);
        }
      } catch (error) {
        App.logDiagnosticError(`Check fallito: ${label}`, error);
      }
    });
  };

  App.buildDiagnosticsReport = function buildDiagnosticsReport() {
    return {
      date: new Date().toISOString(),
      userAgent: navigator.userAgent,
      location: window.location.href,
      debugEnabled: App.diagnostics.enabled,
      pages: App.state?.pages?.length || 0,
      selectedPageIndex: App.state?.selectedPageIndex,
      selectedAnnId: App.state?.selectedAnnId,
      tool: App.state?.tool,
      zoom: App.state?.zoom,
      historyLength: App.state?.history?.length || 0,
      lastExportReport: App.state?.lastExportReport || null,
      errors: App.diagnostics.errors,
      warnings: App.diagnostics.warnings,
      checks: App.diagnostics.checks
    };
  };

  App.downloadDiagnosticsReport = function downloadDiagnosticsReport() {
    const report = App.buildDiagnosticsReport();
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const link = document.createElement("a");

    link.href = URL.createObjectURL(blob);
    link.download = "pdf_studio_diagnostics.json";
    link.click();

    URL.revokeObjectURL(link.href);
  };
})(window.PDFStudio);
