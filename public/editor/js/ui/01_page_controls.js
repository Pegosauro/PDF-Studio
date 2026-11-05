/* ==========================================================
   ui/01_page_controls.js
   Contatore e navigazione pagina
   ========================================================== */

(function (App) {
  App.updatePageControls = function updatePageControls() {
    const total = App.state.pages.length;
    const current = App.state.selectedPageIndex >= 0 ? App.state.selectedPageIndex + 1 : 0;

    App.els.pageNumberInput.disabled = total === 0;
    App.els.pageNumberInput.value = current || 1;
    App.els.pageNumberInput.max = Math.max(1, total);
    App.els.pageTotalLabel.textContent = `/ ${total}`;

    App.els.prevPageBtn.disabled = current <= 1;
    App.els.nextPageBtn.disabled = current >= total || total === 0;
  };
})(window.PDFStudio);
