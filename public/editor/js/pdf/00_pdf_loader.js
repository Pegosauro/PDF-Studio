/* ==========================================================
   pdf/00_pdf_loader.js
   Caricamento PDF
   ========================================================== */

(function (App) {
  // Prepare pages before committing a mixed selection to the workspace.
  App.readPdfPages = async function readPdfPages(file) {
    const loadedPages = [];
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sourceId = App.uid();
    const pdf = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
    try {
      await App.checkNativePdfProtection?.(bytes, pdf);

      App.logDiagnosticInfo(`PDF letto: ${file.name} - ${pdf.numPages} pagine`);

      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const pdfRotation = page.rotate || 0;
        const viewport = page.getViewport({ scale: 1, rotation: pdfRotation });

        loadedPages.push({
          id: App.uid(),
          sourceId,
          sourceName: file.name,
          sourceBytes: bytes,
          sourcePageIndex: i - 1,
          width: viewport.width,
          height: viewport.height,
          pdfRotation,
          rotation: 0,
          crop: null,
          draftCrop: null,
          annotations: [],
          nativePdfCommentEdits: {},
          blank: false,
          thumbVersion: 1,
          thumbRenderedVersion: -1,
        });
        if (i % 24 === 0) {
          App.setStatus(
            `Caricamento ${file.name}: ${i}/${pdf.numPages} pagine…`,
          );
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
      App.pdfCache?.set(sourceId, Promise.resolve(pdf));
      return loadedPages;
    } catch (error) {
      await pdf.destroy();
      throw error;
    }
  };

  App.loadPdfFiles = async function loadPdfFiles(
    files,
    replace = false,
    insertIndex = null,
  ) {
    const pdfFiles = [...files].filter((file) => {
      return (
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf")
      );
    });

    if (!pdfFiles.length) {
      App.setStatus("Nessun PDF valido selezionato");
      return;
    }

    App.resetPdfSearch?.({
      close: true,
      clearQuery: true,
      clearCache: !!replace,
    });

    if (replace) {
      const previousPages = [...App.state.pages];
      await App.clearLocalBackup?.(false);
      App.clearPdfCacheForPages?.(previousPages);
      App.state.pages = [];
      App.state.selectedPageIndex = -1;
      App.state.selectedAnnId = null;
      App.state.selectedAnnIds = [];
      App.state.selectedNativePdfObjectId = null;
      App.state.selectedNativePdfObjectIds = [];
      App.state.firstPoint = null;
      App.state.history = [];
      App.state.redoStack = [];
      App.state.thumbMap.clear();
      App.els.thumbs.innerHTML = "";
      App.updateUndoButton();
      App.markOutlineDirty?.();
      if (App.state.sidebarMode === "outline") void App.renderPdfOutline?.();
    } else {
      App.pushHistory("aggiunta PDF");
    }

    const loadedPages = [];

    App.setStatus("Caricamento PDF...");
    App.logDiagnosticInfo(`Caricamento PDF: ${pdfFiles.length} file`);

    for (const file of pdfFiles) {
      try {
        loadedPages.push(...(await App.readPdfPages(file)));
      } catch (error) {
        App.debug(`Errore caricamento PDF ${file.name}`, error);
        App.setStatus(`Errore caricamento PDF: ${file.name}`);
      }
    }

    if (loadedPages.length) {
      if (replace) {
        App.state.pages = loadedPages;
        App.setSinglePageSelection(0);
      } else {
        const targetIndex = Number.isInteger(insertIndex)
          ? App.clamp(insertIndex, 0, App.state.pages.length)
          : App.state.pages.length;

        App.state.pages.splice(targetIndex, 0, ...loadedPages);
        App.setSinglePageSelection(targetIndex);
      }
    }

    App.state.pendingPdfInsertIndex = null;
    App.normalizeAppState?.({ silent: true });

    if (App.state.pages.length && App.state.selectedPageIndex === -1) {
      App.setSinglePageSelection(0);
    }

    App.updateLargePdfMode?.();
    App.markOutlineDirty?.();
    const outlineReady =
      App.state.sidebarMode === "outline" ? App.renderPdfOutline?.() : null;
    await App.refreshAll({ fitPage: !!App.getCurrentPage() });
    await outlineReady;

    if (!App.state.pages.length) {
      App.logDiagnosticWarning("Nessuna pagina caricata dopo il loadPdfFiles");
      App.setStatus("Nessuna pagina caricata");
      return;
    }

    App.setStatus(`${App.state.pages.length} pagine caricate`);
    if (replace) App.markDocumentClean?.("pdf aperto");
  };
})(window.PDFStudio);
