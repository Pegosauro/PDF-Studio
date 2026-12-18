/* ==========================================================
   core/99_init.js
   Inizializzazione app
   ========================================================== */

window.addEventListener("DOMContentLoaded", async () => {
  const App = window.PDFStudio;

  if (!window.pdfjsLib || !window.PDFLib) {
    await App.showCustomAlert?.("Librerie PDF non caricate. Ricarica PDF Studio.", {
      title: "Librerie mancanti",
      type: "danger"
    });
    return;
  }

  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "vendor/pdf.worker.min.js";

  App.libs = {
    PDFDocument: PDFLib.PDFDocument,
    rgb: PDFLib.rgb,
    degrees: PDFLib.degrees,
    StandardFonts: PDFLib.StandardFonts,
    PDFName: PDFLib.PDFName,
    PDFNumber: PDFLib.PDFNumber,
    PDFArray: PDFLib.PDFArray,
    PDFDict: PDFLib.PDFDict,
    PDFRawStream: PDFLib.PDFRawStream,
    decodePDFRawStream: PDFLib.decodePDFRawStream,
    PDFString: PDFLib.PDFString,
    PDFHexString: PDFLib.PDFHexString,
    fontkit: window.fontkit || window.Fontkit || null,
    JSZip: window.JSZip || null
  };

  try {
    App.enableDiagnosticsIfNeeded();
    App.cacheDom();
    App.validateDom();
    App.loadSettingsFromStorage?.();
    App.prepareTextCalloutControls?.();
    App.prepareInspectorSections?.();
    App.bindWorkspacePanels?.();
    App.bindColorPalette?.();
    App.loadLibraryFromStorage?.();
    App.initializeDocumentManager?.();
    App.bindEvents();
    App.bindCommentWorkspace?.();
    App.bindNativePdfAnnotationsEvents?.();
    App.applyExpandedThumbnailsState?.();
    App.bindOutlineEvents?.();
    App.createContextMenu();
    App.prepareFontUi?.();
    App.createOutlineContextMenu?.();
    App.els.thumbs.addEventListener("scroll", () => App.scheduleVisibleThumbRenders?.(), { passive: true });
    App.els.thumbs.addEventListener("wheel", () => App.cancelSelectedThumbScroll?.(), { passive: true });
    App.els.thumbs.addEventListener("pointerdown", () => App.cancelSelectedThumbScroll?.(), { passive: true });
    App.els.thumbs.addEventListener("touchstart", () => App.cancelSelectedThumbScroll?.(), { passive: true });
    App.createFloatingToolbar?.();
    App.createPageMenus();
    App.bindGlobalContextMenu?.();
    App.bindMobileWorkspace?.();
    App.bindTouchEvents?.();
    App.bindAccessibleActions?.();
    App.updateUndoButton();
    App.setTool(App.getSetting?.("startupTool") || "select");
    App.setStatus("Nessun PDF caricato");
    App.updateInspectorVisibility?.();
    App.updateShapeStyleControlState?.();
    App.runStartupChecks();
    App.runMaintenanceChecks?.();
    try {
      await App.restoreWorkspaceAfterReload?.();
      App.finishAppReload?.();
    } catch (error) {
      App.logDiagnosticError?.("Ripristino dopo ricarica", error);
      App.showToast?.("Impossibile riaprire tutti i documenti. La copia temporanea non è stata eliminata.", "error");
    }
    App.checkLocalBackupOnStartup?.();
  } catch (error) {
    console.error("Errore inizializzazione PDF Studio", error);
    await App.showCustomAlert?.(`Errore inizializzazione: ${error.message}`, {
      title: "Errore inizializzazione",
      type: "danger"
    });
  }
});
