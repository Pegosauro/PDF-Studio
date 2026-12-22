/* ==========================================================
   pages/00_pages_navigation.js
   Navigazione pagina
   ========================================================== */

(function (App) {
  App.selectPage = async function selectPage(index, useFit = true, options = {}) {
    if (!App.state.pages.length) return;
    App.finishActiveTextEdit?.();
    App.state.liveInspectorEditing = false;

    App.setSinglePageSelection(index);
    App.state.firstPoint = null;

    // La selezione non deve ricostruire l'intera lista delle miniature:
    // aggiorniamo solo le classi interessate e manteniamo stabile lo scroll.
    App.updateThumbSelection?.();
    App.ensureSelectedThumbVisible?.({ behavior: options.thumbBehavior || "smooth" });

    if (useFit) {
      App.state.fitZoom = App.getFitZoom();
      App.state.zoom = App.state.fitZoom;
    }

    await App.renderCurrentPage();

    if (App.state.tool === "measure") App.prepareMeasureSnap?.(App.getCurrentPage());
    if (App.state.tool === "pdf-object") {
      try {
        await App.prepareNativePdfObjectsForPage?.(App.getCurrentPage?.(), { silent: true });
        App.renderOverlay?.();
      } catch (error) {
        App.logDiagnosticWarning?.("Oggetti PDF non disponibili sulla pagina selezionata", error);
      }
    }
    App.queueThumbRender?.(App.state.selectedPageIndex, 30);
    App.highlightActiveOutlinePage?.();
    App.scheduleLocalBackup?.();
  };
})(window.PDFStudio);
