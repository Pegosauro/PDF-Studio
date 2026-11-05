/* ==========================================================
   crop/01_crop_actions.js
   Azioni ritaglio
   ========================================================== */

(function (App) {
  App.cropFormats = { free: 0, square: 1, '4:3': 4 / 3, '3:4': 3 / 4, '3:2': 3 / 2, '2:3': 2 / 3, '16:9': 16 / 9, '9:16': 9 / 16 };

  App.setCropFormat = function setCropFormat(value) {
    const page = App.getCurrentPage();
    if (!page) return;
    page.cropFormat = Object.hasOwn(App.cropFormats, value) ? value : 'free';
    const ratio = App.cropFormats[page.cropFormat];
    if (ratio) {
      const rect = page.draftCrop || App.getVisibleRect(page);
      const w = Math.min(rect.w, rect.h * ratio);
      const h = w / ratio;
      page.draftCrop = { x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h };
    }
    App.renderCropBox();
  };

  App.cancelCrop = function cancelCrop() {
    const page = App.getCurrentPage();
    if (!page) return;
    page.draftCrop = null;
    page.cropFormat = 'free';
    App.state.drag = null;
    App.setTool('select');
    App.setStatus('Ritaglio non confermato annullato');
  };

  App.resetCrop = function resetCrop() {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo) return;

    pageInfo.draftCrop = { ...App.getVisibleRect(pageInfo) };
    pageInfo.cropFormat = 'free';

    App.renderCropBox();
  };

  App.applyCrop = async function applyCrop() {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo) return;

    App.pushHistory("ritaglio pagina");

    if (!pageInfo.draftCrop) {
      pageInfo.draftCrop = pageInfo.crop || {
        x: 0,
        y: 0,
        w: pageInfo.width,
        h: pageInfo.height
      };
    }

    pageInfo.crop = { ...pageInfo.draftCrop };
    pageInfo.draftCrop = null;
    pageInfo.cropFormat = 'free';

    App.markPageDirty();
    App.state.fitZoom = App.getFitZoom();
    App.state.zoom = App.state.fitZoom;
    App.setTool("select");

    await App.refreshAll();
    App.setStatus("Ritaglio applicato");
  };

  App.clearCrop = async function clearCrop() {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo) return;

    App.pushHistory("annulla ritaglio");

    pageInfo.crop = null;
    pageInfo.draftCrop = null;
    pageInfo.cropFormat = 'free';

    App.markPageDirty();
    App.state.fitZoom = App.getFitZoom();
    App.state.zoom = App.state.fitZoom;
    App.setTool("select");

    await App.refreshAll();
    App.setStatus("Ritaglio annullato");
  };
})(window.PDFStudio);
