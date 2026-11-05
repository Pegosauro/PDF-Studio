/* ==========================================================
   pages/05_pages_export_selection.js
   Esporta solo pagine selezionate
   ========================================================== */

(function (App) {
  App.exportSelectedPages = async function exportSelectedPages() {
    const indexes = App.getSelectedPageIndexes();
    if (!indexes.length) return;

    await App.exportWithOptions?.(indexes);
  };
})(window.PDFStudio);
