/* ==========================================================
   ui/02_zoom_controls.js
   Controlli zoom
   ========================================================== */

(function (App) {
  App.ZOOM_MIN = 0.2;
  App.ZOOM_MAX = 10;
  App.ZOOM_WHEEL_FACTOR = 1.12;

  App.updateZoomControls = function updateZoomControls() {
    App.els.zoomInput.value = Math.round(App.state.zoom * 100);
  };

  App.setZoomAndRender = async function setZoomAndRender(nextZoom) {
    const safeZoom = App.clamp(Number(nextZoom) || 1, App.ZOOM_MIN, App.ZOOM_MAX);
    if (Math.abs(safeZoom - App.state.zoom) < 0.001) {
      App.updateZoomControls();
      return;
    }

    App.state.zoom = safeZoom;
    await App.renderCurrentPage();
  };

  // The wheel updates layout immediately. Only the settled zoom needs a new
  // PDF.js raster and text layer. Each burst belongs to one page and session.
  let pending = null;
  App.cancelWheelZoom = function cancelWheelZoom(state) {
    if (!pending || (state && pending.state !== state)) return;
    const job = pending;
    pending = null;
    clearTimeout(job.timer);
    job.resolve();
  };

  App.resetWheelZoomLayers = function resetWheelZoomLayers() {
    for (const layer of [App.els.pdfTextLayer, App.els.pdfNativeAnnotationsLayer]) {
      if (!layer?.style) continue;
      layer.style.scale = "";
      layer.style.transformOrigin = "";
    }
  };

  App.zoomAtMouse = async function zoomAtMouse(event) {
    const page = App.getCurrentPage?.();
    if (!page || !event.deltaY) return;
    const state = App.state;
    const oldZoom = state.zoom || 1;
    const wheelFactor = App.getWheelZoomFactor?.() || App.ZOOM_WHEEL_FACTOR;
    const factor = event.deltaY < 0 ? wheelFactor : 1 / wheelFactor;
    const zoom = App.clamp(oldZoom * factor, App.ZOOM_MIN, App.ZOOM_MAX);
    if (Math.abs(zoom - oldZoom) < 0.001) return pending?.done;

    const { stage, stageWrap: wrap, canvas } = App.els;
    App.finishActiveTextEdit?.();
    const visible = App.getVisibleRect(page);
    const point = App.screenToPdfPoint(event);
    const x = (point.x - visible.x) * zoom;
    const y = (point.y - visible.y) * zoom;
    state.zoom = zoom;
    const width = Math.max(1, Math.round(visible.w * zoom));
    const height = Math.max(1, Math.round(visible.h * zoom));
    stage.style.width = canvas.style.width = width + "px";
    stage.style.height = canvas.style.height = height + "px";
    for (const layer of [App.els.pdfTextLayer, App.els.pdfNativeAnnotationsLayer]) {
      const previousWidth = parseFloat(layer?.style.width);
      if (!(previousWidth > 0)) continue;
      layer.style.transformOrigin = "0 0";
      layer.style.scale = String(width / previousWidth);
    }
    // offsetLeft can refer to an ancestor other than the scrolling container.
    const rect = stage.getBoundingClientRect();
    wrap.scrollLeft += rect.left + x - event.clientX;
    wrap.scrollTop += rect.top + y - event.clientY;
    App.updateZoomControls();
    App.queueRenderOverlay?.();
    App.positionCropActions?.();

    if (pending?.state !== state || pending.page !== page) {
      App.cancelWheelZoom();
      const job = { state, page };
      job.done = new Promise(resolve => { job.resolve = resolve; });
      pending = job;
    }
    const job = pending;
    clearTimeout(job.timer);
    // Invalidate any superseded canvas or text work, including a previous
    // wheel burst whose final asynchronous render has already started.
    state.renderToken = (state.renderToken || 0) + 1;
    state.renderTask?.cancel?.();
    state.renderTask = null;
    job.timer = setTimeout(() => {
      if (pending !== job) return;
      pending = null;
      if (App.state !== state || App.getCurrentPage() !== page || state.zoom !== zoom) {
        job.resolve();
        return;
      }
      job.resolve(App.renderCurrentPage({ preserveCanvas: true }));
    }, 85);
    return job.done;
  };
})(window.PDFStudio);
