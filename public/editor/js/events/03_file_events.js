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

    App.els.dropzone.addEventListener("drop", async event => {
      event.preventDefault();
      App.els.dropzone.style.borderColor = "#b8b8b8";
      const files = [...event.dataTransfer.files];
      const items = [...(event.dataTransfer.items || [])].filter(item => item.kind === "file");
      await Promise.all(items.map(async (item, i) => {
        try {
          const handle = await item.getAsFileSystemHandle?.();
          if (handle?.kind === "file" && files[i]?.name === handle.name) {
            files[i] = await handle.getFile();
            App.rememberPdfHandle?.(files[i], handle);
          }
        } catch { /* Il file rimane disponibile in sola lettura. */ }
      }));
      App.handleOpenFiles(files);
    });
  };
})(window.PDFStudio);
