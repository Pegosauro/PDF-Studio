/* ==========================================================
   pdf/00_pdf_loader.js
   Caricamento PDF
   ========================================================== */

(function (App) {
  App.loadPdfFiles = async function loadPdfFiles(files, replace = false, insertIndex = null) {
    const pdfFiles = [...files].filter(file => {
      return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    });

    if (!pdfFiles.length) {
      App.setStatus("Nessun PDF valido selezionato");
      return;
    }

    App.resetPdfSearch?.({ close: true, clearQuery: true, clearCache: !!replace });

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
      App.releaseThumbPixels?.(App.state);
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
      let sourceId;
      try {
        const original = new Uint8Array(await file.arrayBuffer());
        let restored;
        try { restored = await App.prepareSavedPdf?.(file, original); }
        catch (error) { App.debug?.("Elementi locali non disponibili", error); }
        const bytes = restored?.bytes || original;
        sourceId = App.uid();
        const pdf = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
        const blocked = await App.checkNativePdfProtection?.(bytes, pdf);
        if (App.notePdfFeatures) {
          const metadata = await pdf.getMetadata().catch(() => null);
          App.notePdfFeatures(file, metadata?.info, blocked || !metadata);
        }
        // Share the already parsed document with the main view and thumbnails.
        App.pdfCache?.set(sourceId, Promise.resolve(pdf));

        App.logDiagnosticInfo(`PDF letto: ${file.name} - ${pdf.numPages} pagine`);

        // Batch page metadata requests to the PDF.js worker, preserving page
        // order and keeping the number of outstanding requests bounded.
        const filePages = [];
        const batchSize = 8;
        let lastYield = Date.now();
        for (let start = 1; start <= pdf.numPages; start += batchSize) {
          const count = Math.min(batchSize, pdf.numPages - start + 1);
          const batch = await Promise.all(Array.from({ length: count },
            (_, offset) => pdf.getPage(start + offset)));
          for (const [offset, page] of batch.entries()) {
            const pdfRotation = page.rotate || 0;
            const viewport = page.getViewport({ scale: 1, rotation: pdfRotation });

            const layer = restored?.layers[start + offset - 1];
            filePages.push({
              id: App.uid(),
              sourceId,
              sourceName: file.name,
              sourceBytes: bytes,
              sourcePageIndex: start + offset - 1,
              width: layer?.width || viewport.width,
              height: layer?.height || viewport.height,
              pdfRotation,
              rotation: layer?.rotation || 0,
              crop: layer?.crop || null,
              draftCrop: null,
              measureScale: layer?.measureScale,
              annotations: layer?.items || [],
              nativePdfCommentEdits: {},
              blank: false,
              thumbVersion: 1,
              thumbRenderedVersion: -1
            });
          }
          if (Date.now() - lastYield >= 40) {
            App.setStatus(`Caricamento ${file.name}: ${filePages.length}/${pdf.numPages} pagine…`);
            await new Promise(resolve => setTimeout(resolve, 0));
            lastYield = Date.now();
          }
        }
        // Never expose a truncated document if a later page failed.
        for (const page of filePages) loadedPages.push(page);
      } catch (error) {
        const failed = App.pdfCache?.get(sourceId);
        if (failed) {
          App.pdfCache.delete(sourceId);
          App.disposeCachedPdfDocument?.(failed);
        }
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
    const outlineReady = App.state.sidebarMode === "outline" ? App.renderPdfOutline?.() : null;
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
