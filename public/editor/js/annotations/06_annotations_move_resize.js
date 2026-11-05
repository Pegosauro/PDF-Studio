/* ==========================================================
   annotations/06_annotations_move_resize.js
   Spostamento e ridimensionamento oggetti
   ========================================================== */

(function (App) {

  App.cloneAnnotationForDrag = function cloneAnnotationForDrag(ann) {
    if (!ann) return null;
    const copy = { ...ann };
    if (Array.isArray(ann.calloutBranches)) copy.calloutBranches = ann.calloutBranches.map(branch => ({ ...branch }));
    if (Array.isArray(ann.rects)) copy.rects = ann.rects.map(rect => ({ ...rect }));
    if (Array.isArray(ann.points)) copy.points = ann.points.map(point => ({ ...point }));
    return copy;
  };

  App.constrainMoveDelta = function constrainMoveDelta(dx, dy, shiftKey = false) {
    if (!shiftKey) return { dx, dy };
    return Math.abs(dx) >= Math.abs(dy) ? { dx, dy: 0 } : { dx: 0, dy };
  };

  App.ensureDuplicateDragCopies = function ensureDuplicateDragCopies(drag, pageInfo) {
    if (!drag?.duplicateOnMove || drag.duplicateCreated || !pageInfo) return;

    const source = drag.type === "moveMulti"
      ? (drag.ids || []).map(id => drag.originals?.[id]).filter(Boolean)
      : drag.original ? [drag.original] : [];

    if (!source.length) {
      drag.duplicateCreated = true;
      return;
    }

    const copies = typeof App.remapClonedAnnotationIds === "function"
      ? App.remapClonedAnnotationIds(source, App.state.activeGroupId ? { forceGroupId: App.state.activeGroupId } : {})
      : source.map(item => ({ ...App.cloneAnnotationForDrag(item), id: App.uid(), ...(App.state.activeGroupId ? { groupId: App.state.activeGroupId } : {}) }));

    if (!Array.isArray(pageInfo.annotations)) pageInfo.annotations = [];
    pageInfo.annotations.push(...copies);

    if (drag.type === "moveMulti") {
      drag.ids = copies.map(copy => copy.id);
      drag.originals = Object.fromEntries(copies.map(copy => [copy.id, App.cloneAnnotationForDrag(copy)]));
      App.selectAnnotations?.(drag.ids);
    } else {
      const copy = copies[0];
      drag.id = copy.id;
      drag.original = App.cloneAnnotationForDrag(copy);
      App.selectAnnotation?.(copy.id);
    }

    drag.duplicateCreated = true;
  };



  App.restoreDragSourcesBeforeLateDuplicate = function restoreDragSourcesBeforeLateDuplicate(drag, pageInfo) {
    if (!drag || !pageInfo) return;

    if (drag.type === "moveMulti") {
      for (const id of drag.ids || []) {
        const item = pageInfo.annotations.find(ann => ann.id === id);
        const original = drag.originals?.[id];
        if (!item || !original || App.isAnnotationLocked?.(item)) continue;
        App.moveAnnotation(item, original, 0, 0);
      }
      return;
    }

    if (drag.type === "move") {
      const item = pageInfo.annotations.find(ann => ann.id === drag.id);
      if (!item || !drag.original || App.isAnnotationLocked?.(item)) return;
      App.moveAnnotation(item, drag.original, 0, 0);
    }
  };

  App.activateDuplicateDragOnDemand = function activateDuplicateDragOnDemand(drag, pageInfo, event) {
    if (!drag || !pageInfo || !event?.ctrlKey) return;
    if (drag.type !== "move" && drag.type !== "moveMulti") return;
    if (drag.duplicateOnMove || drag.duplicateCreated) return;

    drag.duplicateOnMove = true;

    if (drag.historyPushed) {
      App.restoreDragSourcesBeforeLateDuplicate?.(drag, pageInfo);
      App.ensureDuplicateDragCopies?.(drag, pageInfo);
      drag.hasMoved = true;
    }
  };

  App.startMoveMultiSelectionBox = function startMoveMultiSelectionBox(event) {
    if (App.state.tool !== "select") return;
    if (event.target.closest(".multi-selection-handle")) return;

    if (event.detail >= 2) {
      const groupId = event.currentTarget?.dataset?.groupId || App.getSelectedWholeGroupId?.();
      if (groupId) {
        event.preventDefault();
        event.stopPropagation();
        App.enterGroupEditMode?.(groupId);
        return;
      }
    }

    const selected = App.selectedAnnotations?.() || [];
    const movable = selected.filter(ann => !App.isAnnotationLocked?.(ann));
    if (movable.length < 2) return;

    event.preventDefault();
    event.stopPropagation();

    App.state.drag = {
      type: "moveMulti",
      ids: movable.map(ann => ann.id),
      startX: event.clientX,
      startY: event.clientY,
      originals: Object.fromEntries(movable.map(ann => [ann.id, App.cloneAnnotationForDrag(ann)])),
      historyPushed: false,
      hasMoved: false,
      duplicateOnMove: !!event.ctrlKey,
      duplicateCreated: false
    };
  };

  App.startResizeMultiSelection = function startResizeMultiSelection(event) {
    event.preventDefault();
    event.stopPropagation();

    const selected = App.selectedAnnotations?.() || [];
    const resizable = selected.filter(ann => !App.isAnnotationLocked?.(ann));
    const bounds = App.getAnnotationsBounds?.(resizable);

    if (resizable.length < 2 || !bounds) return;

    App.pushHistory("ridimensionamento selezione");

    App.state.drag = {
      type: "resizeMulti",
      mode: event.target.dataset.resize,
      startX: event.clientX,
      startY: event.clientY,
      bounds: { ...bounds },
      ids: resizable.map(ann => ann.id),
      originals: Object.fromEntries(resizable.map(ann => [ann.id, App.cloneAnnotationForDrag(ann)]))
    };
  };

  App.startMoveAnnotation = function startMoveAnnotation(event) {
    if (App.state.tool !== "select") return;
    if (event.target.classList.contains("object-handle")) return;
    if (event.currentTarget.classList.contains("editing")) return;

    /*
      Il doppio click sui testi deve entrare in modifica.
      Lo intercettiamo già al mousedown del secondo click, così non dipendiamo
      dal fatto che il browser generi dblclick sullo stesso nodo DOM.
    */
    const point = App.screenToPdfPoint?.(event);
    const cycledHit = event.detail < 2
      ? App.findAnnotationAtPoint?.(point, { cycle: true, includeText: true, includeLocked: false })
      : null;
    const id = cycledHit?.id || event.currentTarget.dataset.id;

    const pageInfo = App.getCurrentPage();
    const target = pageInfo?.annotations.find(a => a.id === id);

    if (event.detail >= 2 && target?.groupId && App.state.activeGroupId !== target.groupId) {
      event.preventDefault();
      event.stopPropagation();
      App.enterGroupEditMode?.(target.groupId);
      return;
    }

    if (event.detail >= 2 && event.currentTarget.classList.contains("ann-text")) {
      event.preventDefault();
      event.stopPropagation();
      App.state.selectedAnnId = id;
      App.state.selectedAnnIds = [id];
      App.activateTextEdit(event.currentTarget, id);
      return;
    }

    if (!target || App.isAnnotationLocked(target)) return;

    event.preventDefault();
    event.stopPropagation();

    const duplicateDrag = !!event.ctrlKey;
    const additiveClick = !duplicateDrag && (event.shiftKey || event.metaKey);
    if (additiveClick) {
      App.selectAnnotation(id, true);
      return;
    }

    let selected = App.selectedAnnotations?.() || [];
    let movingGroup = selected.length > 1 && selected.some(ann => ann.id === id);

    if (!movingGroup) {
      App.selectAnnotation?.(id);
      selected = App.selectedAnnotations?.() || [];
      movingGroup = selected.length > 1 && selected.some(ann => ann.id === id);
    }

    const movable = selected.filter(ann => !App.isAnnotationLocked(ann));
    App.state.drag = movingGroup
      ? {
          type: "moveMulti",
          ids: movable.map(ann => ann.id),
          startX: event.clientX,
          startY: event.clientY,
          originals: Object.fromEntries(movable.map(ann => [ann.id, App.cloneAnnotationForDrag(ann)])) ,
          historyPushed: false,
          hasMoved: false,
          duplicateOnMove: duplicateDrag,
          duplicateCreated: false
        }
      : {
          type: "move",
          id,
          startX: event.clientX,
          startY: event.clientY,
          original: App.cloneAnnotationForDrag(target),
          historyPushed: false,
          hasMoved: false,
          duplicateOnMove: duplicateDrag,
          duplicateCreated: false
        };
  };

  App.startResizeAnnotation = function startResizeAnnotation(event) {
    event.preventDefault();
    event.stopPropagation();

    const id = event.target.dataset.id;
    const pageInfo = App.getCurrentPage();
    const ann = pageInfo?.annotations.find(a => a.id === id);
    if (!ann || App.isAnnotationLocked(ann)) return;

    App.pushHistory("ridimensionamento oggetto");

    App.state.selectedAnnId = id;
    App.state.selectedAnnIds = [id];
    App.state.drag = {
      type: "resize",
      forkRequested: !!(event.ctrlKey || event.metaKey),
      id,
      mode: event.target.dataset.resize,
      startX: event.clientX,
      startY: event.clientY,
      original: App.cloneAnnotationForDrag(ann)
    };
  };

  App.handleDragMove = function handleDragMove(event) {
    if (!App.state.drag) return;

    const pageInfo = App.getCurrentPage();
    const drag = App.state.drag;
    let ann = drag.id ? pageInfo?.annotations.find(a => a.id === drag.id) : null;

    const rawDx = (event.clientX - drag.startX) / App.state.zoom;
    const rawDy = (event.clientY - drag.startY) / App.state.zoom;
    const { dx, dy } = App.constrainMoveDelta?.(rawDx, rawDy, event.shiftKey && (drag.type === "move" || drag.type === "moveMulti")) || { dx: rawDx, dy: rawDy };
    const screenDistance = Math.hypot(
      event.clientX - drag.startX,
      event.clientY - drag.startY
    );

    if (drag.type === "move" || drag.type === "moveMulti") {
      App.activateDuplicateDragOnDemand?.(drag, pageInfo, event);

      if (!drag.historyPushed) {
        if (screenDistance < (App.getDragThreshold?.() || 4)) return;

        if (event.ctrlKey) {
          drag.duplicateOnMove = true;
        }

        App.pushHistory(drag.duplicateOnMove
          ? (drag.type === "moveMulti" ? "duplica e sposta oggetti" : "duplica e sposta oggetto")
          : (drag.type === "moveMulti" ? "spostamento oggetti" : "spostamento oggetto"));
        drag.historyPushed = true;
        drag.hasMoved = true;
        App.ensureDuplicateDragCopies?.(drag, pageInfo);
      }

      if (drag.type === "moveMulti") {
        for (const id of drag.ids || []) {
          const item = pageInfo?.annotations.find(a => a.id === id);
          const original = drag.originals?.[id];
          if (!item || !original || App.isAnnotationLocked(item)) continue;
          App.moveAnnotation(item, original, dx, dy);
        }

        const snap = App.applySmartGuideSnapForDrag?.(event, drag) || { dx: 0, dy: 0 };
        if (snap.dx || snap.dy) {
          for (const id of drag.ids || []) {
            const item = pageInfo?.annotations.find(a => a.id === id);
            if (!item || App.isAnnotationLocked(item)) continue;
            App.offsetAnnotationForSmartGuide?.(item, snap.dx, snap.dy);
          }
        }
      } else {
        const currentAnn = pageInfo?.annotations.find(a => a.id === drag.id);
        if (currentAnn) {
          App.moveAnnotation(currentAnn, drag.original, dx, dy);

          const snap = App.applySmartGuideSnapForDrag?.(event, drag) || { dx: 0, dy: 0 };
          if (snap.dx || snap.dy) {
            App.offsetAnnotationForSmartGuide?.(currentAnn, snap.dx, snap.dy);
          }
        }
      }

      App.queueRenderOverlay?.();
      return;
    }

    if (drag.type === "resizeMulti") {
      let nextBounds = App.resizeMultiBounds(drag.bounds, drag.mode, dx, dy, event.shiftKey);

      if (App.isSmartSnapRequested?.(event)) {
        const previewBounds = { ...nextBounds };
        const candidates = App.getSmartGuideCandidates?.(previewBounds, drag.ids || []) || {};
        if (candidates.vertical?.delta) {
          previewBounds.x += candidates.vertical.delta;
        }
        if (candidates.horizontal?.delta) {
          previewBounds.y += candidates.horizontal.delta;
        }
        nextBounds = previewBounds;
        App.state.smartGuides = App.buildSmartGuides?.(nextBounds, drag.ids || []) || [];
      } else {
        App.clearSmartGuides?.();
      }

      for (const id of drag.ids || []) {
        const item = pageInfo?.annotations.find(a => a.id === id);
        const original = drag.originals?.[id];
        if (!item || !original || App.isAnnotationLocked(item)) continue;
        App.scaleAnnotationToBounds(item, original, drag.bounds, nextBounds);
      }

      App.queueRenderOverlay?.();
      return;
    }

    if (drag.type === "rotateMulti") {
      App.handleRotateMultiMove?.(event);
      return;
    }

    if (!ann) return;

    if (drag.type === "resize") {
      if (!drag.endpointForked && (drag.forkRequested || event.ctrlKey || event.metaKey) &&
          ["line", "arrow"].includes(ann.type) && ["start", "end"].includes(drag.mode) && screenDistance >= 4) {
        const copy = { ...App.cloneAnnotationForDrag(drag.original), id: App.uid() };
        Object.assign(ann, App.cloneAnnotationForDrag(drag.original));
        pageInfo.annotations.splice(pageInfo.annotations.indexOf(ann) + 1, 0, copy);
        ann = copy;
        drag.id = copy.id;
        drag.endpointForked = true;
        App.state.selectedAnnId = copy.id;
        App.state.selectedAnnIds = [copy.id];
      }
      App.resizeAnnotation(ann, drag.original, drag.mode, dx, dy, event.shiftKey);

      const snap = App.applySmartGuideSnapForDrag?.(event, drag) || { dx: 0, dy: 0 };
      if (snap.dx || snap.dy) {
        App.offsetAnnotationForSmartGuide?.(ann, snap.dx, snap.dy);
      }

      App.queueRenderOverlay?.();
      return;
    }

    if (drag.type === "rotate") {
      App.handleRotateMove?.(event);
    }
  };

  App.offsetAnnotationForSmartGuide = function offsetAnnotationForSmartGuide(ann, dx = 0, dy = 0) {
    if (!ann || (!dx && !dy)) return;

    if (ann.type === "line" || ann.type === "arrow") {
      ann.x1 = ann.x1 + dx;
      ann.y1 = ann.y1 + dy;
      ann.x2 = ann.x2 + dx;
      ann.y2 = ann.y2 + dy;
      return;
    }

    const calloutTips = App.getTextCalloutLines?.(ann) || [];
    ann.x = (ann.x || 0) + dx;
    ann.y = (ann.y || 0) + dy;
    App.restoreTextCalloutTips?.(ann, calloutTips);

    if (ann.type === "highlight" && Array.isArray(ann.rects)) {
      ann.rects = ann.rects.map(rect => ({
        ...rect,
        x: rect.x + dx,
        y: rect.y + dy
      }));
    }
  };


  App.moveAnnotation = function moveAnnotation(ann, original, dx, dy) {
    if (ann.type === "line" || ann.type === "arrow") {
      ann.x1 = original.x1 + dx;
      ann.y1 = original.y1 + dy;
      ann.x2 = original.x2 + dx;
      ann.y2 = original.y2 + dy;
      return;
    }

    const calloutTips = App.getTextCalloutLines?.(original) || [];
    ann.x = original.x + dx;
    ann.y = original.y + dy;
    App.restoreTextCalloutTips?.(ann, calloutTips);

    if (ann.type === "highlight" && Array.isArray(original.rects)) {
      ann.rects = original.rects.map(rect => ({
        ...rect,
        x: rect.x + dx,
        y: rect.y + dy
      }));
    }
  };


  App.resizeMultiBounds = function resizeMultiBounds(original, mode, dx, dy, shiftKey = false) {
    const minSize = 20;
    let left = original.x;
    let top = original.y;
    let right = original.x + original.w;
    let bottom = original.y + original.h;

    if (mode.includes("w")) left = Math.min(right - minSize, original.x + dx);
    if (mode.includes("e")) right = Math.max(left + minSize, original.x + original.w + dx);
    if (mode.includes("n")) top = Math.min(bottom - minSize, original.y + dy);
    if (mode.includes("s")) bottom = Math.max(top + minSize, original.y + original.h + dy);

    let next = { x: left, y: top, w: right - left, h: bottom - top };

    if (shiftKey && mode.length >= 2) {
      next = App.constrainResizeBoxAspect?.(original, next, mode, minSize, minSize) || next;
    }

    return next;
  };

  App.scaleAnnotationToBounds = function scaleAnnotationToBounds(ann, original, originalBounds, nextBounds) {
    const calloutTips = App.getTextCalloutLines?.(original) || [];
    const sx = nextBounds.w / Math.max(1, originalBounds.w);
    const sy = nextBounds.h / Math.max(1, originalBounds.h);
    const mapX = x => nextBounds.x + (x - originalBounds.x) * sx;
    const mapY = y => nextBounds.y + (y - originalBounds.y) * sy;

    if (ann.type === "line" || ann.type === "arrow") {
      ann.x1 = mapX(original.x1);
      ann.y1 = mapY(original.y1);
      ann.x2 = mapX(original.x2);
      ann.y2 = mapY(original.y2);
      return;
    }

    ann.x = mapX(original.x);
    ann.y = mapY(original.y);
    const textMinH = ann.type === "text" ? (App.getTextBoxMetrics?.(ann)?.minH || 6) : 6;
    ann.w = Math.max(ann.type === "text" ? 20 : 6, original.w * sx);
    ann.h = Math.max(textMinH, original.h * sy);

    if (ann.type === "highlight" && Array.isArray(original.rects)) {
      ann.rects = original.rects.map(rect => ({
        x: mapX(rect.x),
        y: mapY(rect.y),
        w: Math.max(2, rect.w * sx),
        h: Math.max(2, rect.h * sy)
      }));
    }

    if (ann.type === "freehand" && Array.isArray(original.points)) {
      ann.points = original.points.map(point => ({
        x: Math.max(0, Number(point.x || 0) * sx),
        y: Math.max(0, Number(point.y || 0) * sy)
      }));
    }

    App.restoreTextCalloutTips?.(ann, calloutTips);
  };

  App.resizeAnnotation = function resizeAnnotation(ann, original, mode, dx, dy, shiftKey = false) {
    if (ann.type === "line" || ann.type === "arrow") {
      App.resizeLineAnnotation(ann, original, mode, dx, dy, shiftKey);
      return;
    }

    const calloutTips = App.getTextCalloutLines?.(original) || [];
    App.resizeAreaAnnotation(ann, original, mode, dx, dy, shiftKey || (ann.type === "image" && ann.keepAspect !== false));
    App.restoreTextCalloutTips?.(ann, calloutTips);
  };

  App.resizeLineAnnotation = function resizeLineAnnotation(ann, original, mode, dx, dy, shiftKey = false) {
    ann.x1 = original.x1;
    ann.y1 = original.y1;
    ann.x2 = original.x2;
    ann.y2 = original.y2;

    if (mode === "start") {
      ann.x1 = original.x1 + dx;
      ann.y1 = original.y1 + dy;

      if (shiftKey) {
        App.snapLineEndpointToAngle(ann, "start");
      }
    }

    if (mode === "end") {
      ann.x2 = original.x2 + dx;
      ann.y2 = original.y2 + dy;

      if (shiftKey) {
        App.snapLineEndpointToAngle(ann, "end");
      }
    }
  };

  App.snapLineEndpointToAngle = function snapLineEndpointToAngle(ann, mode) {
    const fixed = mode === "start"
      ? { x: ann.x2, y: ann.y2 }
      : { x: ann.x1, y: ann.y1 };

    const moving = mode === "start"
      ? { x: ann.x1, y: ann.y1 }
      : { x: ann.x2, y: ann.y2 };

    const dx = moving.x - fixed.x;
    const dy = moving.y - fixed.y;
    const length = Math.max(1, Math.hypot(dx, dy));
    const snappedAngle = App.snapRotation(Math.atan2(dy, dx) * 180 / Math.PI, 45) * Math.PI / 180;

    const next = {
      x: fixed.x + Math.cos(snappedAngle) * length,
      y: fixed.y + Math.sin(snappedAngle) * length
    };

    if (mode === "start") {
      ann.x1 = next.x;
      ann.y1 = next.y;
    } else {
      ann.x2 = next.x;
      ann.y2 = next.y;
    }
  };

  App.constrainResizeBoxAspect = function constrainResizeBoxAspect(original, next, mode, minW = 10, minH = 10) {
    if (!original?.w || !original?.h) return next;

    const ratio = Math.max(minW, Math.abs(original.w)) / Math.max(minH, Math.abs(original.h));
    let left = next.x;
    let top = next.y;
    let right = next.x + next.w;
    let bottom = next.y + next.h;
    const originalRight = original.x + original.w;
    const originalBottom = original.y + original.h;

    if (mode.includes("e") && mode.includes("s")) {
      const widthFromHeight = next.h * ratio;
      const heightFromWidth = next.w / ratio;
      if (Math.abs(widthFromHeight - next.w) < Math.abs(heightFromWidth - next.h)) right = left + widthFromHeight;
      else bottom = top + heightFromWidth;
    } else if (mode.includes("w") && mode.includes("s")) {
      const widthFromHeight = next.h * ratio;
      const heightFromWidth = next.w / ratio;
      if (Math.abs(widthFromHeight - next.w) < Math.abs(heightFromWidth - next.h)) left = originalRight - widthFromHeight;
      else bottom = top + heightFromWidth;
    } else if (mode.includes("e") && mode.includes("n")) {
      const widthFromHeight = next.h * ratio;
      const heightFromWidth = next.w / ratio;
      if (Math.abs(widthFromHeight - next.w) < Math.abs(heightFromWidth - next.h)) right = left + widthFromHeight;
      else top = originalBottom - heightFromWidth;
    } else if (mode.includes("w") && mode.includes("n")) {
      const widthFromHeight = next.h * ratio;
      const heightFromWidth = next.w / ratio;
      if (Math.abs(widthFromHeight - next.w) < Math.abs(heightFromWidth - next.h)) left = originalRight - widthFromHeight;
      else top = originalBottom - heightFromWidth;
    } else if (mode.includes("e") || mode.includes("w")) {
      const height = Math.max(minH, next.w / ratio);
      top = original.y + (original.h - height) / 2;
      bottom = top + height;
    } else if (mode.includes("n") || mode.includes("s")) {
      const width = Math.max(minW, next.h * ratio);
      left = original.x + (original.w - width) / 2;
      right = left + width;
    }

    return {
      x: left,
      y: top,
      w: Math.max(minW, right - left),
      h: Math.max(minH, bottom - top)
    };
  };

  App.resizeAreaAnnotation = function resizeAreaAnnotation(ann, original, mode, dx, dy, shiftKey = false) {
    let { x, y, w, h } = original;
    const minW = ann.type === "text" ? 20 : 10;
    const minH = ann.type === "text" ? (App.getTextBoxMetrics?.(ann)?.minH || 6) : 10;

    if (mode.includes("e")) w = Math.max(minW, original.w + dx);
    if (mode.includes("s")) h = Math.max(minH, original.h + dy);

    if (mode.includes("w")) {
      const nx = Math.min(original.x + original.w - minW, original.x + dx);
      w = original.w + (original.x - nx);
      x = nx;
    }

    if (mode.includes("n")) {
      const ny = Math.min(original.y + original.h - minH, original.y + dy);
      h = original.h + (original.y - ny);
      y = ny;
    }

    let next = { x, y, w, h };
    if (shiftKey) {
      next = App.constrainResizeBoxAspect?.(original, next, mode, minW, minH) || next;
    }

    ann.x = next.x;
    ann.y = next.y;
    ann.w = Math.max(minW, next.w);
    ann.h = Math.max(minH, next.h);

    if ((ann.type === "highlight" && Array.isArray(original.rects)) || (ann.type === "freehand" && Array.isArray(original.points))) {
      const originalBounds = App.getAnnotationBox?.(original) || { x: original.x, y: original.y, w: original.w, h: original.h };
      App.scaleAnnotationToBounds?.(ann, original, originalBounds, { x: ann.x, y: ann.y, w: ann.w, h: ann.h });
    }
  };


  App.nudgeSelectedAnnotations = async function nudgeSelectedAnnotations(key, step = 1) {
    const pageInfo = App.getCurrentPage?.();
    if (!pageInfo) return false;

    const selected = (App.selectedAnnotations?.() || []).filter(ann => !App.isAnnotationLocked?.(ann));
    if (!selected.length) return false;

    let dx = 0;
    let dy = 0;
    if (key === "ArrowLeft") dx = -step;
    if (key === "ArrowRight") dx = step;
    if (key === "ArrowUp") dy = -step;
    if (key === "ArrowDown") dy = step;
    if (!dx && !dy) return false;

    App.pushHistory?.(selected.length > 1 ? "spostamento preciso oggetti" : "spostamento preciso oggetto");

    for (const ann of selected) {
      App.offsetAnnotationForSmartGuide?.(ann, dx, dy);
    }

    App.markPageDirty?.();
    App.renderOverlay?.();
    await App.renderThumbs?.();
    App.scheduleLocalBackup?.();
    App.setStatus?.(`Spostamento ${step}px`);
    return true;
  };

  App.finishDrag = async function finishDrag() {
    if (!App.state.drag) return;

    const completedDrag = App.state.drag;
    App.state.drag = null;
    App.clearSmartGuides?.();

    if ((completedDrag.type === "move" || completedDrag.type === "moveMulti") && !completedDrag.hasMoved) {
      App.renderOverlay();
      return;
    }

    App.markPageDirty();
    App.renderOverlay();
    await App.renderThumbs();
  };
})(window.PDFStudio);
