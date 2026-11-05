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

  App.zoomAtMouse = async function zoomAtMouse(event) {
    if (!App.getCurrentPage?.()) return;

    const oldZoom = App.state.zoom || 1;
    const direction = event.deltaY < 0 ? 1 : -1;
    const wheelFactor = App.getWheelZoomFactor?.() || App.ZOOM_WHEEL_FACTOR;
    const factor = direction > 0 ? wheelFactor : 1 / wheelFactor;
    const nextZoom = App.clamp(oldZoom * factor, App.ZOOM_MIN, App.ZOOM_MAX);

    if (Math.abs(nextZoom - oldZoom) < 0.001) {
      App.updateZoomControls();
      return;
    }

    const wrap = App.els.stageWrap;
    const wrapRect = wrap.getBoundingClientRect();
    const pointerX = event.clientX - wrapRect.left;
    const pointerY = event.clientY - wrapRect.top;
    const pdfPoint = App.screenToPdfPoint(event);

    App.state.zoom = nextZoom;
    await App.renderCurrentPage();

    const visible = App.getVisibleRect();
    const targetX = (pdfPoint.x - visible.x) * App.state.zoom;
    const targetY = (pdfPoint.y - visible.y) * App.state.zoom;

    wrap.scrollLeft = Math.max(0, App.els.stage.offsetLeft + targetX - pointerX);
    wrap.scrollTop = Math.max(0, App.els.stage.offsetTop + targetY - pointerY);
  };
})(window.PDFStudio);
