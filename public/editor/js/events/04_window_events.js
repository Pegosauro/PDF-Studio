/* ==========================================================
   events/04_window_events.js
   Eventi finestra e binding principale
   ========================================================== */

(function (App) {
  App.bindWindowEvents = function bindWindowEvents() {
    let resizeTimer;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(App.onWindowResize, 120);
    });
    const flushBackup = () => {
      App.activeTextEdit?.flush?.();
      App.saveLocalBackup?.({ silent: true, reason: "uscita dalla pagina" });
    };
    window.addEventListener("pagehide", flushBackup);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushBackup();
    });
  };

  App.onWindowResize = async function onWindowResize() {
    if (!App.getCurrentPage()) return false;
    if (App.isSettingsPanelOpen?.()) {
      App.scheduleSettingsRender?.("viewport");
      return false;
    }

    const wasFit = Math.abs(App.state.zoom - App.state.fitZoom) < 0.01;
    App.state.fitZoom = App.getFitZoom();

    if (wasFit) {
      App.state.zoom = App.state.fitZoom;
      await App.renderCurrentPage();
      return true;
    }
    return false;
  };

  App.bindEvents = function bindEvents() {
    App.bindToolbarEvents();
    App.bindToolbarCustomizer?.();
    App.bindSettingsEvents?.();
    App.bindSettingsFeatureEvents?.();
    App.bindPdfSearchEvents?.();
    App.bindStageEvents();
    App.bindKeyboardEvents();
    App.bindFileEvents();
    App.bindWindowEvents();
  };
})(window.PDFStudio);
