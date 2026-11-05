/* ==========================================================
   crop/00_crop_render.js
   Rendering riquadro ritaglio
   ========================================================== */

(function (App) {
  App.renderCropBox = function renderCropBox() {
    const pageInfo = App.getCurrentPage();
    const active = !!pageInfo && App.state.tool === 'crop';
    App.els.cropBox.classList.toggle('visible', active);
    const actions = document.getElementById('cropQuickActions');
    if (actions) actions.hidden = !active;
    if (!pageInfo) return;
    const format = document.getElementById('cropFormat');
    if (format) format.value = pageInfo.cropFormat || 'free';

    const visible = App.getVisibleRect(pageInfo);
    const draft = pageInfo.draftCrop || pageInfo.crop || {
      x: 0,
      y: 0,
      w: pageInfo.width,
      h: pageInfo.height
    };

    App.els.cropBox.style.left = `${(draft.x - visible.x) * App.state.zoom}px`;
    App.els.cropBox.style.top = `${(draft.y - visible.y) * App.state.zoom}px`;
    App.els.cropBox.style.width = `${draft.w * App.state.zoom}px`;
    App.els.cropBox.style.height = `${draft.h * App.state.zoom}px`;
    App.els.cropBox.classList.toggle("visible", App.state.tool === "crop");
    if (active) App.positionCropActions();
  };

  App.positionCropActions = function positionCropActions() {
    const actions = document.getElementById('cropQuickActions');
    if (!actions || actions.hidden) return;
    const rect = App.els.cropBox.getBoundingClientRect();
    const wrap = App.els.stageWrap.getBoundingClientRect();
    const width = actions.offsetWidth;
    const height = actions.offsetHeight;
    actions.style.left = `${Math.max(wrap.left + 8, Math.min(rect.right - width, wrap.right - width - 8))}px`;
    actions.style.top = `${Math.max(wrap.top + 8, Math.min(rect.top - height - 16, wrap.bottom - height - 8))}px`;
  };
})(window.PDFStudio);
