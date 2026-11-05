/* ==========================================================
   crop/02_crop_drag.js
   Drag riquadro ritaglio
   ========================================================== */

(function (App) {
  App.startCropDrag = function startCropDrag(event) {
    if (App.state.tool !== "crop") return;

    event.preventDefault();
    event.stopPropagation();

    const pageInfo = App.getCurrentPage();
    if (!pageInfo) return;

    if (!pageInfo.draftCrop) {
      pageInfo.draftCrop = pageInfo.crop ? { ...pageInfo.crop } : {
        x: 0,
        y: 0,
        w: pageInfo.width,
        h: pageInfo.height
      };
    }

    let mode = "move";
    if (event.target.classList.contains("nw")) mode = "nw";
    if (event.target.classList.contains("ne")) mode = "ne";
    if (event.target.classList.contains("sw")) mode = "sw";
    if (event.target.classList.contains("se")) mode = "se";

    App.state.drag = {
      type: "crop",
      mode,
      startX: event.clientX,
      startY: event.clientY,
      original: { ...pageInfo.draftCrop }
    };
  };

  App.handleCropDrag = function handleCropDrag(event) {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo || !App.state.drag || App.state.drag.type !== "crop") return;

    const dx = (event.clientX - App.state.drag.startX) / App.state.zoom;
    const dy = (event.clientY - App.state.drag.startY) / App.state.zoom;
    const mode = App.state.drag.mode;
    const original = App.state.drag.original;
    const bounds = App.getVisibleRect?.(pageInfo) || { x: 0, y: 0, w: pageInfo.width, h: pageInfo.height };
    const right = bounds.x + bounds.w;
    const bottom = bounds.y + bounds.h;
    let crop = { ...original };

    if (mode === "move") {
      crop.x = App.clamp(original.x + dx, bounds.x, right - crop.w);
      crop.y = App.clamp(original.y + dy, bounds.y, bottom - crop.h);
    } else if (event.shiftKey || App.cropFormats?.[pageInfo.cropFormat]) {
      const ratio = Math.max(0.0001, original.w / Math.max(0.0001, original.h));
      const growsEast = mode.includes("e");
      const growsSouth = mode.includes("s");
      const anchorX = growsEast ? original.x : original.x + original.w;
      const anchorY = growsSouth ? original.y : original.y + original.h;
      const rawWidth = Math.max(1, Math.abs((growsEast ? original.x + original.w + dx : original.x + dx) - anchorX));
      const rawHeight = Math.max(1, Math.abs((growsSouth ? original.y + original.h + dy : original.y + dy) - anchorY));
      const widthDriven = Math.abs(dx) / Math.max(1, original.w) >= Math.abs(dy) / Math.max(1, original.h);
      let width = widthDriven ? rawWidth : rawHeight * ratio;
      const maxWidthFromPage = growsEast ? right - anchorX : anchorX - bounds.x;
      const maxHeightFromPage = growsSouth ? bottom - anchorY : anchorY - bounds.y;
      const maxWidth = Math.max(1, Math.min(maxWidthFromPage, maxHeightFromPage * ratio));
      const minWidth = Math.min(maxWidth, Math.max(20, 20 * ratio));

      width = App.clamp(width, minWidth, maxWidth);
      const height = width / ratio;

      crop.w = width;
      crop.h = height;
      crop.x = growsEast ? anchorX : anchorX - width;
      crop.y = growsSouth ? anchorY : anchorY - height;
    } else {
      if (mode.includes("e")) crop.w = Math.min(right - crop.x, Math.max(20, original.w + dx));
      if (mode.includes("s")) crop.h = Math.min(bottom - crop.y, Math.max(20, original.h + dy));

      if (mode.includes("w")) {
        const nx = App.clamp(original.x + dx, bounds.x, Math.max(bounds.x, original.x + original.w - 20));
        crop.w = original.w + (original.x - nx);
        crop.x = nx;
      }

      if (mode.includes("n")) {
        const ny = App.clamp(original.y + dy, bounds.y, Math.max(bounds.y, original.y + original.h - 20));
        crop.h = original.h + (original.y - ny);
        crop.y = ny;
      }
    }

    pageInfo.draftCrop = crop;
    App.renderCropBox();
  };
})(window.PDFStudio);
