/* ==========================================================
   pages/03_pages_rotation.js
   Rotazione pagine
   ========================================================== */

(function (App) {
  App.rotateSelectedPages = async function rotateSelectedPages(delta) {
    const indexes = App.getSelectedPageIndexes();
    if (!indexes.length) return;

    App.pushHistory(delta > 0 ? "rotazione pagine a destra" : "rotazione pagine a sinistra");

    indexes.forEach(index => {
      const page = App.state.pages[index];
      if (!page) return;

      App.rotatePageDimensions?.(page,delta);
      page.rotation = ((page.rotation || 0) + delta + 360) % 360;

      if (Math.abs(delta) % 180 !== 0) {
        const oldWidth = page.width;
        page.width = page.height;
        page.height = oldWidth;
      }

      page.crop = null;
      page.draftCrop = null;
      page.thumbVersion = (page.thumbVersion || 0) + 1;
      page.thumbRenderedVersion = -1;
    });

    App.state.fitZoom = App.getFitZoom();
    App.state.zoom = App.state.fitZoom;

    await App.refreshAll();
    App.setStatus("Rotazione applicata");
  };
})(window.PDFStudio);
