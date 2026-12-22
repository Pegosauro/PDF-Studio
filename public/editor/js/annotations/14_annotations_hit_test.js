/* ==========================================================
   annotations/14_annotations_hit_test.js
   Hit-test geometrico preciso per forme
   ========================================================== */

(function (App) {
  App.getHitTolerancePdf = function getHitTolerancePdf(ann = null) {
    const base = 7 / Math.max(0.1, App.state.zoom || 1);
    const stroke = Math.max(0, Number(ann?.strokeWidth || 0) / 2);
    return Math.max(base, stroke + base * 0.45);
  };

  App.findAnnotationsAtPoint = function findAnnotationsAtPoint(point, options = {}) {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo || !point) return [];

    const includeText = options.includeText !== false;
    const includeLocked = options.includeLocked !== false;
    const hits = [];

    for (let i = pageInfo.annotations.length - 1; i >= 0; i--) {
      const ann = pageInfo.annotations[i];
      if (!ann || ann.pageBackground) continue;
      if (!App.isAnnotationSelectableInCurrentGroup?.(ann)) continue;
      if (!includeText && ann.type === "text") continue;
      if (!includeLocked && App.isAnnotationLocked?.(ann)) continue;
      if (App.hitTestAnnotation(point, ann)) hits.push(ann);
    }

    return hits;
  };

  App.getAnnotationFromHitCycle = function getAnnotationFromHitCycle(point, hits = []) {
    if (!point || !hits.length) return null;

    const ids = hits.map(ann => ann.id).join("|");
    const previous = App.state.hitCycle;
    const sameStack = previous && previous.ids === ids;
    const sameSpot = previous && Math.hypot(point.x - previous.x, point.y - previous.y) <= App.getHitTolerancePdf();
    const fresh = previous && Date.now() - previous.time < 1400;

    let index = 0;
    if (sameStack && sameSpot && fresh && hits.length > 1) {
      index = (Number(previous.index) + 1) % hits.length;
    } else {
      const selectedIndex = hits.findIndex(ann => App.isAnnotationSelected?.(ann.id));
      index = selectedIndex >= 0 ? selectedIndex : 0;
    }

    App.state.hitCycle = { x: point.x, y: point.y, ids, index, time: Date.now() };
    return hits[index] || hits[0] || null;
  };

  App.findAnnotationAtPoint = function findAnnotationAtPoint(point, options = {}) {
    const hits = App.findAnnotationsAtPoint(point, options);
    if (options.cycle) return App.getAnnotationFromHitCycle(point, hits);
    return hits[0] || null;
  };

  App.findShapeAtPoint = function findShapeAtPoint(point) {
    return App.findAnnotationAtPoint(point, { includeText: false });
  };

  App.hitTestAnnotation = function hitTestAnnotation(point, ann) {
    if (!ann || !point) return false;

    if (ann.type === "text") {
      return App.hitTestText(point, ann, App.getHitTolerancePdf(ann));
    }

    if (ann.type === "freehand") {
      return App.hitTestFreehand(point, ann, App.getHitTolerancePdf(ann));
    }

    if (ann.type === "line" || ann.type === "arrow") {
      if (ann.dimension) return App.hitDimension(point,ann,App.getHitTolerancePdf(ann));
      return App.hitTestLineOrArrow(point, ann, App.getHitTolerancePdf(ann));
    }

    if (ann.type === "highlight" && Array.isArray(ann.rects) && ann.rects.length) {
      return ann.rects.some(rect => App.hitTestRect(point, { ...ann, ...rect, rects: null }, App.getHitTolerancePdf(ann)));
    }

    if (ann.type === "image") {
      return App.hitTestRect(point, ann, App.getHitTolerancePdf(ann));
    }

    if (ann.type === "rect" || ann.type === "highlight") {
      return App.hitTestRect(point, ann, App.getHitTolerancePdf(ann));
    }

    if (ann.type === "ellipse") {
      return App.hitTestEllipse(point, ann, App.getHitTolerancePdf(ann));
    }

    return false;
  };

  App.hitTestFreehand = function hitTestFreehand(point, ann, tolerance) {
    const p = App.unrotatePointForAnnotation(point, ann);
    const points = Array.isArray(ann.points) ? ann.points : [];
    if (points.length < 2) return App.hitTestRect(p, ann, tolerance);

    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (App.distancePointToSegment(
        p.x,
        p.y,
        (ann.x || 0) + (Number(a.x) || 0),
        (ann.y || 0) + (Number(a.y) || 0),
        (ann.x || 0) + (Number(b.x) || 0),
        (ann.y || 0) + (Number(b.y) || 0)
      ) <= Math.max(tolerance, (Number(ann.strokeWidth || 1) / 2) + tolerance * 0.35)) return true;
    }

    return false;
  };

  App.hitTestLineOrArrow = function hitTestLineOrArrow(point, ann, tolerance) {
    if (App.distancePointToSegment(point.x, point.y, ann.x1, ann.y1, ann.x2, ann.y2) <= tolerance) {
      return true;
    }

    if (ann.type !== "arrow") return false;

    const angle = Math.atan2(ann.y2 - ann.y1, ann.x2 - ann.x1);
    const len = 14;

    const p1 = {
      x: ann.x2 - len * Math.cos(angle - Math.PI / 6),
      y: ann.y2 - len * Math.sin(angle - Math.PI / 6)
    };

    const p2 = {
      x: ann.x2 - len * Math.cos(angle + Math.PI / 6),
      y: ann.y2 - len * Math.sin(angle + Math.PI / 6)
    };

    return (
      App.distancePointToSegment(point.x, point.y, ann.x2, ann.y2, p1.x, p1.y) <= tolerance ||
      App.distancePointToSegment(point.x, point.y, ann.x2, ann.y2, p2.x, p2.y) <= tolerance
    );
  };

  App.distancePointToSegment = function distancePointToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;

    if (lenSq === 0) return Math.hypot(px - x1, py - y1);

    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    const x = x1 + t * dx;
    const y = y1 + t * dy;

    return Math.hypot(px - x, py - y);
  };


  App.hitTestText = function hitTestText(point, ann, tolerance) {
    const p = App.unrotatePointForAnnotation(point, ann);
    return (
      p.x >= ann.x - tolerance &&
      p.x <= ann.x + ann.w + tolerance &&
      p.y >= ann.y - tolerance &&
      p.y <= ann.y + ann.h + tolerance
    );
  };

  App.hitTestRect = function hitTestRect(point, ann, tolerance) {
    const p = App.unrotatePointForAnnotation(point, ann);
    const withinX = p.x >= ann.x - tolerance && p.x <= ann.x + ann.w + tolerance;
    const withinY = p.y >= ann.y - tolerance && p.y <= ann.y + ann.h + tolerance;
    if (!withinX || !withinY) return false;

    if (App.annotationFillIsVisible(ann)) {
      return p.x >= ann.x && p.x <= ann.x + ann.w && p.y >= ann.y && p.y <= ann.y + ann.h;
    }

    const left = Math.abs(p.x - ann.x) <= tolerance;
    const right = Math.abs(p.x - (ann.x + ann.w)) <= tolerance;
    const top = Math.abs(p.y - ann.y) <= tolerance;
    const bottom = Math.abs(p.y - (ann.y + ann.h)) <= tolerance;

    return (left || right || top || bottom) && withinX && withinY;
  };

  App.hitTestEllipse = function hitTestEllipse(point, ann, tolerance) {
    const p = App.unrotatePointForAnnotation(point, ann);
    const cx = ann.x + ann.w / 2;
    const cy = ann.y + ann.h / 2;
    const rx = Math.max(1, ann.w / 2);
    const ry = Math.max(1, ann.h / 2);

    const nx = (p.x - cx) / rx;
    const ny = (p.y - cy) / ry;
    const value = nx * nx + ny * ny;

    if (App.annotationFillIsVisible(ann)) {
      return value <= 1;
    }

    const avgRadius = Math.max(1, (rx + ry) / 2);
    const normalizedTolerance = tolerance / avgRadius;

    return Math.abs(Math.sqrt(value) - 1) <= normalizedTolerance;
  };

  App.unrotatePointForAnnotation = function unrotatePointForAnnotation(point, ann) {
    const angle = -((Number(ann.rotation) || 0) * Math.PI / 180);
    if (!angle) return { ...point };

    const cx = ann.x + ann.w / 2;
    const cy = ann.y + ann.h / 2;
    const dx = point.x - cx;
    const dy = point.y - cy;

    return {
      x: cx + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: cy + dx * Math.sin(angle) + dy * Math.cos(angle)
    };
  };

  App.annotationFillIsVisible = function annotationFillIsVisible(ann) {
    if (ann.type === "image") return true;
    if (ann.type === "freehand") return false;
    if (!(ann.type === "rect" || ann.type === "ellipse" || ann.type === "highlight")) return false;
    if (!ann.fill || ann.fill === "none" || ann.fill === "transparent") return false;
    return Number(ann.opacity || 0) > 0.01;
  };

  App.startMoveAnnotationFromHitTest = function startMoveAnnotationFromHitTest(event, ann) {
    if (!ann || App.isAnnotationLocked?.(ann)) return false;

    event.preventDefault();
    event.stopPropagation();

    if (event.detail >= 2 && ann.groupId && App.state.activeGroupId !== ann.groupId) {
      App.state.suppressNextStageClick = true;
      App.enterGroupEditMode?.(ann.groupId);
      return true;
    }

    const duplicateDrag = !!event.ctrlKey;
    const additiveClick = !duplicateDrag && (event.shiftKey || event.metaKey);

    if (additiveClick) {
      App.selectAnnotation?.(ann.id, true);
      App.state.suppressNextStageClick = true;
      return true;
    }

    let selected = App.selectedAnnotations?.() || [];
    let movingGroup = selected.length > 1 && selected.some(item => item.id === ann.id);

    if (!movingGroup) {
      App.selectAnnotation?.(ann.id);
      selected = App.selectedAnnotations?.() || [];
      movingGroup = selected.length > 1 && selected.some(item => item.id === ann.id);
    }

    const movable = selected.filter(item => !App.isAnnotationLocked(item));
    App.state.suppressNextStageClick = true;
    App.state.drag = movingGroup
      ? {
          type: "moveMulti",
          ids: movable.map(item => item.id),
          startX: event.clientX,
          startY: event.clientY,
          originals: Object.fromEntries(movable.map(item => [item.id, App.cloneAnnotationForDrag?.(item) || { ...item }])),
          historyPushed: false,
          hasMoved: false,
          duplicateOnMove: duplicateDrag,
          duplicateCreated: false
        }
      : {
          type: "move",
          id: ann.id,
          startX: event.clientX,
          startY: event.clientY,
          original: App.cloneAnnotationForDrag?.(ann) || { ...ann },
          historyPushed: false,
          hasMoved: false,
          duplicateOnMove: duplicateDrag,
          duplicateCreated: false
        };

    App.renderOverlay();
    return true;
  };
})(window.PDFStudio);
