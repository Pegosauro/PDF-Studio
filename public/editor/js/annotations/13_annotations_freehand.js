/* ==========================================================
   annotations/13_annotations_freehand.js
   Strumento disegno a mano libera
   ========================================================== */

(function (App) {
  App.isFreehandTool = function isFreehandTool(tool = App.state.tool) {
    return tool === "freehand";
  };

  App.getFreehandStyleFromInspector = function getFreehandStyleFromInspector() {
    const stroke = App.els.freehandStroke?.value || App.els.lineStroke?.value || "#d71920";
    return {
      stroke,
      fill: stroke,
      strokeWidth: Math.max(1, Number(App.els.freehandWidth?.value || App.els.lineWidth?.value || 3) || 3),
      strokeStyle: App.els.freehandStrokeStyle?.value || "solid",
      opacity: App.percentToOpacity?.(App.els.freehandOpacity?.value, 1) ?? 1,
      smoothing: Math.max(0, Math.min(80, Number(App.els.freehandSmoothing?.value || 35) || 0))
    };
  };

  App.cloneFreehandPoints = function cloneFreehandPoints(points = []) {
    return Array.isArray(points)
      ? points.map(point => ({ x: Number(point.x) || 0, y: Number(point.y) || 0 }))
      : [];
  };

  App.simplifyFreehandPoints = function simplifyFreehandPoints(points = [], smoothing = 35) {
    if (!Array.isArray(points) || points.length <= 2) return App.cloneFreehandPoints(points);

    const tolerance = Math.max(0, Number(smoothing) || 0) / 28;
    if (tolerance <= 0.05) return App.cloneFreehandPoints(points);

    const simplified = [points[0]];
    let last = points[0];

    for (let i = 1; i < points.length - 1; i++) {
      const point = points[i];
      if (Math.hypot(point.x - last.x, point.y - last.y) >= tolerance) {
        simplified.push(point);
        last = point;
      }
    }

    simplified.push(points[points.length - 1]);
    return App.cloneFreehandPoints(simplified);
  };

  App.createFreehandAnnotation = function createFreehandAnnotation(points = [], style = App.getFreehandStyleFromInspector()) {
    const cleaned = App.simplifyFreehandPoints(points, style.smoothing);
    const xs = cleaned.map(point => point.x);
    const ys = cleaned.map(point => point.y);
    const strokePad = Math.max(2, Number(style.strokeWidth || 3) / 2 + 2);
    const minX = Math.min(...xs) - strokePad;
    const minY = Math.min(...ys) - strokePad;
    const maxX = Math.max(...xs) + strokePad;
    const maxY = Math.max(...ys) + strokePad;

    return {
      id: App.uid(),
      type: "freehand",
      x: Math.max(0, minX),
      y: Math.max(0, minY),
      w: Math.max(4, maxX - minX),
      h: Math.max(4, maxY - minY),
      points: cleaned.map(point => ({ x: point.x - Math.max(0, minX), y: point.y - Math.max(0, minY) })),
      stroke: style.stroke,
      fill: style.stroke,
      strokeWidth: style.strokeWidth,
      strokeStyle: style.strokeStyle,
      opacity: style.opacity,
      smoothing: style.smoothing,
      rotation: 0
    };
  };

  App.startFreehandDraw = function startFreehandDraw(event) {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo || event.button !== 0) return false;

    event.preventDefault();
    event.stopPropagation();

    const point = App.screenToPdfPoint(event);
    App.clearAnnotationSelection?.(false);
    App.state.drag = {
      type: "freehandDraw",
      points: [point],
      style: App.getFreehandStyleFromInspector(),
      moved: false
    };
    App.renderOverlay?.();
    return true;
  };

  App.updateFreehandDraw = function updateFreehandDraw(event) {
    const drag = App.state.drag;
    if (drag?.type !== "freehandDraw") return;

    const point = App.screenToPdfPoint(event);
    if (!point) return;

    const last = drag.points[drag.points.length - 1];
    const minStep = Math.max(0.45, 1.5 / Math.max(0.1, App.state.zoom || 1));
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < minStep) return;

    drag.points.push(point);
    drag.moved = drag.points.length > 2;
    App.queueRenderOverlay?.();
  };

  App.finishFreehandDraw = async function finishFreehandDraw() {
    const drag = App.state.drag;
    const pageInfo = App.getCurrentPage();
    App.state.drag = null;

    if (!pageInfo || drag?.type !== "freehandDraw") return;

    if (!drag.moved || drag.points.length < 2) {
      App.renderOverlay?.();
      return;
    }

    const ann = App.createFreehandAnnotation(drag.points, drag.style);
    App.pushHistory?.("disegno mano libera");
    if (App.state.activeGroupId) ann.groupId = App.state.activeGroupId;
    pageInfo.annotations.push(ann);
    App.state.selectedAnnId = ann.id;
    App.state.selectedAnnIds = [ann.id];
    App.markPageDirty?.();
    App.switchToSelectKeepSelection?.();
    App.loadAnnotationProps?.(ann);
    App.renderOverlay?.();
    await App.renderThumbs?.();
    App.setStatus?.("Disegno inserito. Strumento tornato su Seleziona / Sposta");
  };

  App.freehandPointsToSvgPath = function freehandPointsToSvgPath(points = [], scaleX = 1, scaleY = 1) {
    if (!Array.isArray(points) || !points.length) return "";
    const pts = points.map(point => ({ x: (Number(point.x) || 0) * scaleX, y: (Number(point.y) || 0) * scaleY }));
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;

    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const midX = (pts[i].x + pts[i + 1].x) / 2;
      const midY = (pts[i].y + pts[i + 1].y) / 2;
      d += ` Q ${pts[i].x} ${pts[i].y} ${midX} ${midY}`;
    }
    const last = pts[pts.length - 1];
    d += ` L ${last.x} ${last.y}`;
    return d;
  };

  App.renderFreehandLivePreview = function renderFreehandLivePreview(visible = App.getVisibleRect()) {
    const drag = App.state.drag;
    if (drag?.type !== "freehandDraw" || !Array.isArray(drag.points) || drag.points.length < 2) return;

    const xs = drag.points.map(point => point.x);
    const ys = drag.points.map(point => point.y);
    const pad = Math.max(4, Number(drag.style?.strokeWidth || 3) * App.state.zoom);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const maxX = Math.max(...xs);
    const maxY = Math.max(...ys);

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("ann", "ann-shape", "ann-freehand", "freehand-live");
    svg.style.left = `${(minX - visible.x) * App.state.zoom - pad}px`;
    svg.style.top = `${(minY - visible.y) * App.state.zoom - pad}px`;
    svg.style.width = `${Math.max(1, (maxX - minX) * App.state.zoom + pad * 2)}px`;
    svg.style.height = `${Math.max(1, (maxY - minY) * App.state.zoom + pad * 2)}px`;
    svg.style.overflow = "visible";

    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    const localPoints = drag.points.map(point => ({ x: point.x - minX + pad / App.state.zoom, y: point.y - minY + pad / App.state.zoom }));
    App.setSvgAttrs(path, {
      d: App.freehandPointsToSvgPath(localPoints, App.state.zoom, App.state.zoom),
      fill: "none",
      stroke: drag.style?.stroke || "#d71920",
      "stroke-width": Math.max(1, Number(drag.style?.strokeWidth || 3) * App.state.zoom),
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "stroke-opacity": drag.style?.opacity ?? 1
    });
    const dash = App.getStrokeDashArray?.(drag.style?.strokeStyle || "solid", drag.style?.strokeWidth || 3);
    if (dash) path.setAttribute("stroke-dasharray", dash);
    svg.appendChild(path);
    App.els.overlay.appendChild(svg);
  };
})(window.PDFStudio);
