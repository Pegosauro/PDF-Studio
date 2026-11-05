/* ==========================================================
   annotations/03_annotations_handles.js
   Maniglie oggetti
   ========================================================== */

(function (App) {
  App.getRotatedScreenPoint = function getRotatedScreenPoint(ann, x, y, visible = App.getVisibleRect()) {
    const box = App.getAnnotationBox(ann);
    const angle = App.canRotateAnnotation?.(ann) ? App.normalizeRotation(ann.rotation || 0) * Math.PI / 180 : 0;
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const dx = x - cx;
    const dy = y - cy;

    const rx = cx + dx * Math.cos(angle) - dy * Math.sin(angle);
    const ry = cy + dx * Math.sin(angle) + dy * Math.cos(angle);

    return {
      x: (rx - visible.x) * App.state.zoom,
      y: (ry - visible.y) * App.state.zoom
    };
  };




  App.getAnnotationVisualCorners = function getAnnotationVisualCorners(ann) {
    if (!ann) return [];

    if (ann.type === "line" || ann.type === "arrow") {
      return [
        { x: Number(ann.x1) || 0, y: Number(ann.y1) || 0 },
        { x: Number(ann.x2) || 0, y: Number(ann.y2) || 0 }
      ];
    }

    const box = App.getAnnotationBox?.(ann);
    if (!box) return [];

    const corners = [
      { x: box.x, y: box.y },
      { x: box.x + box.w, y: box.y },
      { x: box.x + box.w, y: box.y + box.h },
      { x: box.x, y: box.y + box.h }
    ];

    const angle = App.canRotateAnnotation?.(ann) ? App.normalizeRotation(Number(ann.rotation || 0)) : 0;
    if (!angle) return corners;

    const center = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    return corners.map(point => App.rotatePointAround?.(point, center, angle) || point);
  };

  App.getGroupVisualRotation = function getGroupVisualRotation(groupId, pageInfo = App.getCurrentPage()) {
    const members = App.getGroupMembers?.(groupId, pageInfo) || [];
    const withRotation = members
      .map(ann => Number(ann.groupRotation || 0))
      .filter(value => Number.isFinite(value) && Math.abs(value) > 0.0001);

    if (!withRotation.length) return 0;
    return App.normalizeRotation?.(withRotation[withRotation.length - 1]) || 0;
  };

  App.getGroupSelectionFrame = function getGroupSelectionFrame(groupId, visible = App.getVisibleRect()) {
    const pageInfo = App.getCurrentPage();
    const members = App.getGroupMembers?.(groupId, pageInfo) || [];
    const fallback = App.getAnnotationsBounds?.(members);
    if (!groupId || !members.length || !fallback) return null;

    const angle = App.getGroupVisualRotation?.(groupId, pageInfo) || 0;
    if (!angle) {
      return {
        x: fallback.x,
        y: fallback.y,
        w: fallback.w,
        h: fallback.h,
        angle: 0,
        screenLeft: (fallback.x - visible.x) * App.state.zoom,
        screenTop: (fallback.y - visible.y) * App.state.zoom,
        screenW: Math.max(1, fallback.w * App.state.zoom),
        screenH: Math.max(1, fallback.h * App.state.zoom)
      };
    }

    const center = { x: fallback.x + fallback.w / 2, y: fallback.y + fallback.h / 2 };
    const visualPoints = members.flatMap(ann => App.getAnnotationVisualCorners?.(ann) || []);
    if (!visualPoints.length) return null;

    const localPoints = visualPoints.map(point => App.rotatePointAround?.(point, center, -angle) || point);
    const minX = Math.min(...localPoints.map(point => point.x));
    const maxX = Math.max(...localPoints.map(point => point.x));
    const minY = Math.min(...localPoints.map(point => point.y));
    const maxY = Math.max(...localPoints.map(point => point.y));
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    const localCenter = { x: minX + w / 2, y: minY + h / 2 };
    const rotatedCenter = App.rotatePointAround?.(localCenter, center, angle) || center;
    const x = rotatedCenter.x - w / 2;
    const y = rotatedCenter.y - h / 2;

    return {
      x,
      y,
      w,
      h,
      angle,
      screenLeft: (x - visible.x) * App.state.zoom,
      screenTop: (y - visible.y) * App.state.zoom,
      screenW: Math.max(1, w * App.state.zoom),
      screenH: Math.max(1, h * App.state.zoom)
    };
  };
  App.renderMultiSelectionBox = function renderMultiSelectionBox(visible = App.getVisibleRect()) {
    const selected = App.selectedAnnotations?.() || [];
    const movable = selected.filter(ann => !App.isAnnotationLocked?.(ann));
    if (selected.length < 2 || !movable.length) return;

    const selectedGroupId = App.getSelectedWholeGroupId?.();
    const bounds = selectedGroupId
      ? App.getGroupSelectionFrame?.(selectedGroupId, visible)
      : App.getAnnotationsBounds?.(selected);
    if (!bounds) return;

    const box = document.createElement("div");
    box.className = `multi-selection-box${selectedGroupId ? " whole-group-selection" : ""}`;
    if (selectedGroupId) box.dataset.groupId = selectedGroupId;
    box.style.left = `${selectedGroupId ? bounds.screenLeft : (bounds.x - visible.x) * App.state.zoom}px`;
    box.style.top = `${selectedGroupId ? bounds.screenTop : (bounds.y - visible.y) * App.state.zoom}px`;
    box.style.width = `${selectedGroupId ? bounds.screenW : Math.max(1, bounds.w * App.state.zoom)}px`;
    box.style.height = `${selectedGroupId ? bounds.screenH : Math.max(1, bounds.h * App.state.zoom)}px`;
    if (selectedGroupId && bounds.angle) {
      box.style.transform = `rotate(${bounds.angle}deg)`;
      box.style.transformOrigin = "center center";
    }
    box.title = selectedGroupId
      ? "Trascina per spostare il gruppo. Doppio click per modificarlo."
      : "Trascina per spostare la selezione";
    box.addEventListener("mousedown", App.startMoveMultiSelectionBox);
    box.addEventListener("dblclick", event => {
      const groupId = event.currentTarget.dataset.groupId || App.getSelectedWholeGroupId?.();
      if (!groupId) return;
      event.preventDefault();
      event.stopPropagation();
      App.enterGroupEditMode?.(groupId);
    });
    box.addEventListener("contextmenu", App.showMultiSelectionContextMenu);
    App.els.overlay.appendChild(box);

    const handles = ["nw", "ne", "sw", "se"];
    const screenW = selectedGroupId ? bounds.screenW : Math.max(1, bounds.w * App.state.zoom);
    const screenH = selectedGroupId ? bounds.screenH : Math.max(1, bounds.h * App.state.zoom);
    const edgeStretchModes = App.getVisibleEdgeStretchModes?.(screenW, screenH) || [];
    const allHandles = [...handles, ...edgeStretchModes];

    for (const mode of allHandles) {
      const handle = document.createElement("div");
      handle.className = `multi-selection-handle ${mode}${mode.length === 1 ? " edge-stretch" : ""}`;
      handle.dataset.resize = mode;
      handle.title = mode.length === 1 ? "Stira selezione" : "Ridimensiona selezione";
      handle.addEventListener("mousedown", App.startResizeMultiSelection);
      box.appendChild(handle);
    }

    if (selectedGroupId && typeof App.startRotateMultiSelection === "function") {
      const rotate = document.createElement("div");
      rotate.className = "object-rotate-handle multi-selection-rotate-handle";
      rotate.dataset.groupId = selectedGroupId;
      rotate.title = "Ruota gruppo";
      rotate.innerHTML = "↻";
      rotate.addEventListener("mousedown", App.startRotateMultiSelection);
      box.appendChild(rotate);
    }
  };

  App.createHandles = function createHandles(ann, visible) {
    if (ann.locked) return;

    if (ann.type === "line" || ann.type === "arrow") {
      App.createPointHandle(ann, "start", ann.x1, ann.y1, visible);
      App.createPointHandle(ann, "end", ann.x2, ann.y2, visible);
      return;
    }

    if (ann.type === "ellipse") {
      App.createEllipseHandles(ann, visible);
      App.createRotationHandle(ann, visible);
      return;
    }

    if (ann.type === "text") {
      App.createTextSelectionBox(ann, visible);
    }

    App.createRectLikeHandles(ann, visible);
    App.createRotationHandle(ann, visible);
  };


  App.createTextSelectionBox = function createTextSelectionBox(ann, visible) {
    App.normalizeTextAnnotationBox?.(ann);

    const box = App.getAnnotationBox(ann);
    const node = document.createElement("div");
    node.className = "text-selection-box";
    node.dataset.id = ann.id;
    node.style.left = `${(box.x - visible.x) * App.state.zoom}px`;
    node.style.top = `${(box.y - visible.y) * App.state.zoom}px`;
    node.style.width = `${Math.max(1, box.w * App.state.zoom)}px`;
    node.style.height = `${Math.max(1, box.h * App.state.zoom)}px`;
    App.applyAnnotationRotationStyle?.(node, ann);
    App.els.overlay.appendChild(node);
  };

  App.getVisibleEdgeStretchModes = function getVisibleEdgeStretchModes(screenW, screenH) {
    const w = Number(screenW) || 0;
    const h = Number(screenH) || 0;
    const modes = [];

    /*
      Le maniglie centrali sono indipendenti per asse:
      - n/s dipendono dalla larghezza disponibile del lato orizzontale;
      - e/w dipendono dall'altezza disponibile del lato verticale.
      Così un oggetto stretto ma alto mantiene le maniglie sui lati lunghi.
    */
    if (w >= 58) modes.push("n", "s");
    if (h >= 42) modes.push("e", "w");

    return modes;
  };

  App.shouldShowEdgeStretchHandles = function shouldShowEdgeStretchHandles(screenW, screenH) {
    return (App.getVisibleEdgeStretchModes?.(screenW, screenH) || []).length > 0;
  };

  App.supportsEdgeStretchHandles = function supportsEdgeStretchHandles(ann) {
    if (!ann) return false;
    if (ann.type === "text" || ann.type === "rect") return true;
    const selectedGroupId = App.getSelectedWholeGroupId?.();
    return !!selectedGroupId;
  };

  App.createRectLikeHandles = function createRectLikeHandles(ann, visible) {
    const points = [
      ["nw", ann.x, ann.y],
      ["ne", ann.x + ann.w, ann.y],
      ["sw", ann.x, ann.y + ann.h],
      ["se", ann.x + ann.w, ann.y + ann.h]
    ];

    points.forEach(([mode, x, y]) => {
      App.createAbsoluteHandle(ann, mode, x, y, visible, mode);
    });

    const screenW = Math.max(1, Number(ann.w || 0) * App.state.zoom);
    const screenH = Math.max(1, Number(ann.h || 0) * App.state.zoom);
    if (!App.supportsEdgeStretchHandles?.(ann)) return;

    const visibleEdgeModes = new Set(App.getVisibleEdgeStretchModes?.(screenW, screenH) || []);
    if (!visibleEdgeModes.size) return;

    const edgePoints = [
      ["n", ann.x + ann.w / 2, ann.y],
      ["e", ann.x + ann.w, ann.y + ann.h / 2],
      ["s", ann.x + ann.w / 2, ann.y + ann.h],
      ["w", ann.x, ann.y + ann.h / 2]
    ];

    edgePoints.forEach(([mode, x, y]) => {
      if (!visibleEdgeModes.has(mode)) return;
      App.createEdgeStretchHandle(ann, mode, x, y, visible);
    });
  };

  App.createEllipseHandles = function createEllipseHandles(ann, visible) {
    const points = [
      ["n", ann.x + ann.w / 2, ann.y],
      ["e", ann.x + ann.w, ann.y + ann.h / 2],
      ["s", ann.x + ann.w / 2, ann.y + ann.h],
      ["w", ann.x, ann.y + ann.h / 2]
    ];

    points.forEach(([mode, x, y]) => {
      App.createAbsoluteHandle(ann, mode, x, y, visible, `ellipse-${mode}`);
    });
  };



  App.createEdgeStretchHandle = function createEdgeStretchHandle(ann, mode, x, y, visible) {
    const point = App.getRotatedScreenPoint(ann, x, y, visible);
    const h = document.createElement("div");
    const angle = App.canRotateAnnotation?.(ann) ? App.normalizeRotation(ann.rotation || 0) : 0;
    const horizontal = mode === "n" || mode === "s";
    const handleSize = App.getHandleSize?.() || 12;
    const w = horizontal ? Math.max(18, handleSize * 2) : Math.max(6, Math.round(handleSize * 0.58));
    const ht = horizontal ? Math.max(6, Math.round(handleSize * 0.58)) : Math.max(18, handleSize * 2);

    h.className = `object-handle edge-stretch ${mode}`;
    h.dataset.id = ann.id;
    h.dataset.resize = mode;
    h.title = "Stira oggetto";
    h.style.position = "absolute";
    h.style.left = `${point.x - w / 2}px`;
    h.style.top = `${point.y - ht / 2}px`;
    h.style.transform = `rotate(${angle}deg)`;
    h.addEventListener("mousedown", App.startResizeAnnotation);

    App.els.overlay.appendChild(h);
  };

  App.createAbsoluteHandle = function createAbsoluteHandle(ann, mode, x, y, visible, classMode) {
    const point = App.getRotatedScreenPoint(ann, x, y, visible);
    const h = document.createElement("div");
    const angle = App.canRotateAnnotation?.(ann) ? App.normalizeRotation(ann.rotation || 0) : 0;
    const handleSize = App.getHandleSize?.() || 12;

    h.className = `object-handle ${classMode}`;
    h.dataset.id = ann.id;
    h.dataset.resize = mode;
    h.style.position = "absolute";
    h.style.left = `${point.x - handleSize / 2}px`;
    h.style.top = `${point.y - handleSize / 2}px`;
    h.style.transform = `rotate(${angle}deg)`;
    h.addEventListener("mousedown", App.startResizeAnnotation);

    App.els.overlay.appendChild(h);
  };

  App.createPointHandle = function createPointHandle(ann, mode, x, y, visible) {
    const h = document.createElement("div");

    h.className = `object-handle ${mode === "start" ? "start" : "end"}`;
    h.title = "Trascina estremità · Ctrl + trascina per sdoppiare";
    h.dataset.id = ann.id;
    h.dataset.resize = mode;
    h.style.position = "absolute";
    const handleSize = App.getHandleSize?.() || 12;
    h.style.left = `${(x - visible.x) * App.state.zoom - handleSize / 2}px`;
    h.style.top = `${(y - visible.y) * App.state.zoom - handleSize / 2}px`;
    h.addEventListener("mousedown", App.startResizeAnnotation);

    App.els.overlay.appendChild(h);
  };

  App.createRotationHandle = function createRotationHandle(ann, visible) {
    if (!App.canRotateAnnotation?.(ann)) return;

    const box = App.getAnnotationBox(ann);
    const angle = App.normalizeRotation(ann.rotation || 0);
    const handleDistance = 34 / App.state.zoom;
    const anchorX = box.x + box.w / 2;
    const anchorY = box.y - handleDistance;
    const point = App.getRotatedScreenPoint(ann, anchorX, anchorY, visible);

    const handle = document.createElement("div");
    handle.className = "object-rotate-handle";
    handle.dataset.id = ann.id;
    handle.title = "Ruota oggetto";
    handle.innerHTML = "↻";
    const rotateSize = Math.max(18, (App.getHandleSize?.() || 12) + 6);
    handle.style.width = `${rotateSize}px`;
    handle.style.height = `${rotateSize}px`;
    handle.style.left = `${point.x - rotateSize / 2}px`;
    handle.style.top = `${point.y - rotateSize / 2}px`;
    handle.style.transform = `rotate(${angle}deg)`;
    handle.addEventListener("mousedown", App.startRotateAnnotation);

    App.els.overlay.appendChild(handle);
  };
})(window.PDFStudio);
