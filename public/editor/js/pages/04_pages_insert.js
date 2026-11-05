/* ==========================================================
   pages/04_pages_insert.js
   Inserimento pagina vuota o PDF in posizione precisa
   ========================================================== */

(function (App) {
  App.addBlankAtEnd = async function addBlankAtEnd() {
    App.addBlankPage("end");
    App.state.fitZoom = App.getFitZoom();
    App.state.zoom = App.state.fitZoom;
    await App.refreshAll();
  };

  App.addBlankBefore = async function addBlankBefore(index = App.state.selectedPageIndex) {
    App.addBlankPage("before", index);
    App.state.fitZoom = App.getFitZoom();
    App.state.zoom = App.state.fitZoom;
    await App.refreshAll();
  };

  App.addBlankAfter = async function addBlankAfter(index = App.state.selectedPageIndex) {
    App.addBlankPage("after", index);
    App.state.fitZoom = App.getFitZoom();
    App.state.zoom = App.state.fitZoom;
    await App.refreshAll();
  };

  App.loadFilesAtInsertPosition = async function loadFilesAtInsertPosition(files, insertIndex = null) {
    const list = [...(files || [])];
    if (!list.length) return;
    App.ensureActiveDocumentSession?.({
      force: true,
      name: App.state.pages.length ? undefined : (list[0]?.name || "Nuovo documento"),
      kind: "combined"
    });

    const pdfFiles = list.filter(file => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"));
    const imageFiles = list.filter(file => App.isImageFile?.(file));
    let targetIndex = Number.isInteger(insertIndex) ? App.clamp(insertIndex, 0, App.state.pages.length) : App.state.pages.length;

    if (pdfFiles.length) {
      await App.loadPdfFiles(pdfFiles, false, targetIndex);
      targetIndex += pdfFiles.length;
    }

    if (imageFiles.length) {
      await App.loadImageFilesAsPages?.(imageFiles, false, targetIndex);
    }

    if (!pdfFiles.length && !imageFiles.length) {
      App.setStatus?.("Nessun PDF o immagine valida selezionata");
      App.showToast?.("Formato non supportato", "warning");
    }

    App.state.pendingPdfInsertIndex = null;
  };

  App.requestPdfInsert = function requestPdfInsert(position = "end", referenceIndex = App.state.selectedPageIndex) {
    if (position === "before") {
      App.state.pendingPdfInsertIndex = App.clamp(referenceIndex, 0, App.state.pages.length);
    } else if (position === "after") {
      App.state.pendingPdfInsertIndex = App.clamp(referenceIndex + 1, 0, App.state.pages.length);
    } else {
      App.state.pendingPdfInsertIndex = App.state.pages.length;
    }

    App.els.appendPdfInput.click();
  };
})(window.PDFStudio);
