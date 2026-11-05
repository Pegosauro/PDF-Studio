/* ==========================================================
   events/03_file_events.js
   Input file e drag&drop
   ========================================================== */

(function (App) {
  App.bindFileEvents = function bindFileEvents() {
    App.els.openPdfInput.addEventListener("change", async event => {
      await App.handleOpenFiles(event.target.files);
      event.target.value = "";
    });

    App.els.appendPdfInput.addEventListener("change", async event => {
      await App.loadFilesAtInsertPosition?.(event.target.files, App.state.pendingPdfInsertIndex);
      event.target.value = "";
    });

    App.els.imageInput?.addEventListener("change", async event => {
      const file = event.target.files?.[0];
      if (file) await App.prepareImageInsertion?.(file);
      event.target.value = "";
    });

    App.els.dropzone.addEventListener("dragover", event => {
      event.preventDefault();
      App.els.dropzone.style.borderColor = "var(--accent)";
    });

    App.els.dropzone.addEventListener("dragleave", () => {
      App.els.dropzone.style.borderColor = "#b8b8b8";
    });

    App.els.dropzone.addEventListener("drop", event => {
      event.preventDefault();
      App.els.dropzone.style.borderColor = "#b8b8b8";
      App.handleOpenFiles(event.dataTransfer.files);
    });
  };
})(window.PDFStudio);
