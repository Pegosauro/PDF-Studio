/* ==========================================================
   annotations/10_annotations_live_preview.js
   Anteprima live durante inserimento forme
   ========================================================== */

(function (App) {
  App.isShapeTool = function isShapeTool(tool = App.state.tool) {
    return ["rect", "ellipse", "line", "arrow", "measure", "freehand"].includes(tool);
  };

  App.applyShapeConstraint = function applyShapeConstraint(tool, p1, p2, shiftKey = false) {
    if (!shiftKey || !p1 || !p2) return p2;

    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;

    if (tool === "rect" || tool === "ellipse") {
      const side = Math.max(8, Math.max(Math.abs(dx), Math.abs(dy)));
      return {
        x: p1.x + Math.sign(dx || 1) * side,
        y: p1.y + Math.sign(dy || 1) * side
      };
    }

    if (tool === "line" || tool === "arrow") {
      const length = Math.max(1, Math.hypot(dx, dy));
      const angle = Math.atan2(dy, dx);
      const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
      return {
        x: p1.x + Math.cos(snappedAngle) * length,
        y: p1.y + Math.sin(snappedAngle) * length
      };
    }

    return p2;
  };

  App.shouldRenderLivePreview = function shouldRenderLivePreview() {
    return (
      App.isShapeTool() &&
      !!App.state.firstPoint &&
      !!App.state.livePreviewPoint
    );
  };

  App.getLivePreviewEndPoint = function getLivePreviewEndPoint() {
    return App.applyShapeConstraint(
      App.state.tool,
      App.state.firstPoint,
      App.state.livePreviewPoint,
      !!App.state.livePreviewShiftKey
    );
  };

  App.createLivePreviewAnnotation = function createLivePreviewAnnotation() {
    const p1 = App.state.firstPoint;
    const p2 = App.getLivePreviewEndPoint();

    if (!p1 || !p2) return null;
    if (App.state.tool === "measure") return App.measurePreview(p1,p2,App.state.livePreviewShiftKey);

    if (App.state.tool === "line" || App.state.tool === "arrow") {
      return {
        id: "__live_preview__",
        type: App.state.tool,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        stroke: App.els.lineStroke?.value || App.els.shapeStroke.value,
        fill: App.els.lineStroke?.value || App.els.shapeStroke.value,
        strokeWidth: Number(App.els.lineWidth?.value || App.els.shapeWidth.value) || 3,
        strokeStyle: App.els.lineStrokeStyle?.value || "solid",
        markerScale: App.getLineMarkerScale({ markerScale: Number(App.els.lineMarkerSize?.value || 100) / 100 }),
        startMarker: App.els.lineStartMarker?.value || "none",
        endMarker: App.els.lineEndMarker?.value || (App.state.tool === "arrow" ? "arrow-filled" : "none"),
        lineOpacity: App.getLineOpacityFromInspector?.(1) ?? 1,
        opacity: 0,
        preview: true
      };
    }

    return {
      id: "__live_preview__",
      type: App.state.tool,
      ...App.normalizeRect(p1.x, p1.y, p2.x, p2.y),
      stroke: App.els.shapeStroke.value,
      fill: App.els.shapeFill.value,
      strokeWidth: Number(App.els.shapeWidth.value) || 3,
      strokeStyle: App.els.shapeStrokeStyle?.value || "solid",
      fillStyle: App.els.shapeFillStyle?.value || "solid",
      hatchStyle: App.els.shapeHatchStyle?.value || "precise",
      opacity: App.percentToOpacity?.(App.els.shapeOpacity.value, 0) ?? 0,
      preview: true
    };
  };


  App.getTextInsertPreviewAnnotation = function getTextInsertPreviewAnnotation() {
    const point = App.state.textInsertPreviewPoint;
    if (App.state.tool !== "text" || !point || App.state.drag || App.state.editingTextAnnId) return null;

    const ann = {
      id: "__text_insert_preview__",
      type: "text",
      x: point.x,
      y: point.y,
      w: 260,
      h: 0,
      text: App.els.textValue?.value || "Testo",
      fontFamily: App.getDocumentTextFont?.() || App.els.fontFamily?.value || "Helvetica",
      fontSize: Number(App.els.fontSize?.value) || 24,
      color: App.els.textColor?.value || "#1f1f1f",
      fontStyle: App.getInspectorTextStyleValue?.() || App.els.fontStyle?.value || "normal",
      align: App.els.textAlign?.value || "left",
      bgEnabled: !!App.els.textBgEnabled?.checked,
      bgFill: App.els.textBgColor?.value || "#ffffff",
      bgOpacity: App.percentToOpacity?.(App.els.textBgOpacity?.value, 1) ?? 1,
      borderEnabled: !!App.els.textBorderEnabled?.checked,
      borderStroke: App.els.textBorderColor?.value || "#d71920",
      borderWidth: Math.max(0, Number(App.els.textBorderWidth?.value) || 0),
      preview: true
    };

    App.normalizeTextAnnotationBox?.(ann);
    App.applyTextCalloutProps?.(ann);
    return ann;
  };

  App.renderTextInsertPreview = function renderTextInsertPreview() {
    const ann = App.getTextInsertPreviewAnnotation?.();
    if (!ann) return;

    const visible = App.getVisibleRect();
    if (!App.annotationVisible?.(ann, App.getStageWrapPdfRect?.() || visible)) return;

    App.renderTextCallout?.(ann, visible, true);
    const node = App.createTextNode?.(ann, visible);
    if (!node) return;
    node.classList.add("text-insert-preview");
    node.style.pointerEvents = "none";
    App.els.overlay.appendChild(node);
  };

  App.updateTextInsertPreviewFromMouse = function updateTextInsertPreviewFromMouse(event) {
    if (App.state.tool !== "text" || App.state.drag || App.state.editingTextAnnId || !App.getCurrentPage()) {
      App.clearTextInsertPreview?.();
      return;
    }

    if (!App.isEventInsideStagePage?.(event)) {
      App.clearTextInsertPreview?.();
      return;
    }

    const point = App.screenToPdfPoint?.(event);
    if (!point) {
      App.clearTextInsertPreview?.();
      return;
    }

    const current = App.state.textInsertPreviewPoint;
    if (current && Math.abs(current.x - point.x) < 0.5 && Math.abs(current.y - point.y) < 0.5) return;

    App.state.textInsertPreviewPoint = point;
    App.queueRenderOverlay?.();
  };

  App.clearTextInsertPreview = function clearTextInsertPreview(render = false) {
    if (!App.state.textInsertPreviewPoint) return;
    App.state.textInsertPreviewPoint = null;
    if (render) App.renderOverlay?.();
  };



  App.getImageInsertPreviewAnnotation = function getImageInsertPreviewAnnotation() {
    const point = App.state.imageInsertPreviewPoint;
    const pageInfo = App.getCurrentPage?.();
    const imageData = App.state.pendingImageData;
    if (App.state.tool !== "image" || !point || !pageInfo || !imageData || App.state.drag) return null;

    const box = App.getInitialImageBox?.(pageInfo, point, imageData);
    if (!box) return null;

    return {
      id: "__image_insert_preview__",
      type: "image",
      ...box,
      src: imageData.src,
      mime: imageData.mime,
      name: imageData.name,
      naturalWidth: imageData.naturalWidth,
      naturalHeight: imageData.naturalHeight,
      opacity: Math.max(0.15, Math.min(1, App.percentToOpacity?.(App.els.imageOpacity?.value, 1) ?? 1)),
      keepAspect: true,
      rotation: 0,
      preview: true
    };
  };

  App.renderImageInsertPreview = function renderImageInsertPreview() {
    const ann = App.getImageInsertPreviewAnnotation?.();
    if (!ann) return;

    const visible = App.getVisibleRect();
    if (!App.annotationVisible?.(ann, App.getStageWrapPdfRect?.() || visible)) return;

    const node = App.createImageNode?.(ann, visible);
    if (!node) return;
    node.classList.add("image-insert-preview");
    node.style.pointerEvents = "none";
    App.els.overlay.appendChild(node);
  };

  App.updateImageInsertPreviewFromMouse = function updateImageInsertPreviewFromMouse(event) {
    if (App.state.tool !== "image" || App.state.drag || !App.getCurrentPage() || !App.state.pendingImageData) {
      App.clearImageInsertPreview?.();
      return;
    }

    if (!App.isEventInsideStagePage?.(event)) {
      App.clearImageInsertPreview?.();
      return;
    }

    const point = App.screenToPdfPoint?.(event);
    if (!point) {
      App.clearImageInsertPreview?.();
      return;
    }

    const current = App.state.imageInsertPreviewPoint;
    if (current && Math.abs(current.x - point.x) < 0.5 && Math.abs(current.y - point.y) < 0.5) return;

    App.state.imageInsertPreviewPoint = point;
    App.queueRenderOverlay?.();
  };

  App.clearImageInsertPreview = function clearImageInsertPreview(render = false) {
    if (!App.state.imageInsertPreviewPoint) return;
    App.state.imageInsertPreviewPoint = null;
    if (render) App.renderOverlay?.();
  };



  App.getLibraryPlacementPreviewAnnotations = function getLibraryPlacementPreviewAnnotations() {
    const pending = App.state.pendingLibraryPlacement;
    const point = App.state.libraryPlacementPreviewPoint;
    const pageInfo = App.getCurrentPage?.();
    if (!pending?.id || !point || !pageInfo || App.state.drag) return [];
    const built = App.buildLibraryCopies?.(pending.id);
    if (!built?.copies?.length) return [];
    App.placeLibraryCopiesAtPoint?.(built.copies, point);
    built.copies.forEach(ann => {
      ann.preview = true;
      ann.id = `${ann.id}__preview`;
    });
    return built.copies;
  };

  App.renderLibraryPlacementPreview = function renderLibraryPlacementPreview() {
    const anns = App.getLibraryPlacementPreviewAnnotations?.() || [];
    if (!anns.length) return;
    const visible = App.getVisibleRect();
    const renderVisible = App.getStageWrapPdfRect?.() || visible;
    for (const ann of anns) {
      if (!App.annotationVisible?.(ann, renderVisible)) continue;
      const node = ann.type === "text"
        ? App.createTextNode?.(ann, visible)
        : ann.type === "highlight"
          ? App.createHighlightNode?.(ann, visible)
          : ann.type === "image"
            ? App.createImageNode?.(ann, visible)
            : ann.type === "freehand"
              ? App.createFreehandNode?.(ann, visible)
              : App.createShapeNode?.(ann, visible);
      if (!node) continue;
      node.classList.add("library-placement-preview");
      node.style.pointerEvents = "none";
      App.els.overlay.appendChild(node);
    }
  };

  App.updateLibraryPlacementPreviewFromMouse = function updateLibraryPlacementPreviewFromMouse(event) {
    const pending = App.state.pendingLibraryPlacement;
    if (!pending?.id || App.state.drag || !App.getCurrentPage?.()) {
      App.clearLibraryPlacementPreview?.();
      return;
    }
    if (!App.isEventInsideStagePage?.(event)) {
      App.clearLibraryPlacementPreview?.();
      return;
    }
    const point = App.screenToPdfPoint?.(event);
    if (!point) {
      App.clearLibraryPlacementPreview?.();
      return;
    }
    const current = App.state.libraryPlacementPreviewPoint;
    if (current && Math.abs(current.x - point.x) < 0.5 && Math.abs(current.y - point.y) < 0.5) return;
    App.state.libraryPlacementPreviewPoint = point;
    App.queueRenderOverlay?.();
  };

  App.clearLibraryPlacementPreview = function clearLibraryPlacementPreview(render = false) {
    if (!App.state.libraryPlacementPreviewPoint) return;
    App.state.libraryPlacementPreviewPoint = null;
    if (render) App.renderOverlay?.();
  };

  App.renderLivePreview = function renderLivePreview() {
    if (!App.shouldRenderLivePreview()) return;

    const ann = App.createLivePreviewAnnotation();
    if (!ann) return;

    const visible = App.getVisibleRect();
    if (!App.annotationVisible(ann, visible)) return;

    const node = App.createShapeNode(ann, visible);
    node.classList.add("live-preview-shape");
    node.style.pointerEvents = "none";

    App.els.overlay.appendChild(node);
  };

  App.updateLivePreviewFromMouse = function updateLivePreviewFromMouse(event) {
    if (!App.shouldTrackLivePreview(event)) return;

    const raw = App.screenToPdfPoint(event);
    const start = App.state.firstPoint;
    App.state.livePreviewPoint = App.state.tool === "measure" && !start?.end && !start?.angle && !start?.circle
      ? App.measureSnap(App.getCurrentPage(),raw,event.altKey).point : raw;
    App.state.livePreviewShiftKey = !!event.shiftKey;
    App.queueRenderOverlay?.();
  };

  App.refreshLivePreviewConstraint = function refreshLivePreviewConstraint(shiftKey) {
    if (!App.shouldRenderLivePreview()) return;

    const next = !!shiftKey;
    if (App.state.livePreviewShiftKey === next) return;

    App.state.livePreviewShiftKey = next;
    App.renderOverlay();
  };

  App.shouldTrackLivePreview = function shouldTrackLivePreview(event) {
    if (!App.isShapeTool()) return false;
    if (!App.state.firstPoint) return false;
    if (App.state.drag) return false;
    if (!App.getCurrentPage()) return false;

    const rect = App.els.stage.getBoundingClientRect();

    return (
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom
    );
  };

  App.clearLivePreview = function clearLivePreview() {
    App.state.livePreviewPoint = null;
    App.state.livePreviewShiftKey = false;
  };
})(window.PDFStudio);
