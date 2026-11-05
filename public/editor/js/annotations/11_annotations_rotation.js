/* ==========================================================
   annotations/11_annotations_rotation.js
   Rotazione oggetti tramite input e maniglia
   ========================================================== */

(function (App) {
  App.canRotateAnnotation = function canRotateAnnotation(ann) {
    return !!ann && ["text", "rect", "ellipse", "image"].includes(ann.type);
  };

  App.normalizeRotation = function normalizeRotation(value) {
    let angle = Number(value) || 0;
    angle = ((angle % 360) + 360) % 360;
    if (angle > 180) angle -= 360;
    return Math.round(angle * 10) / 10;
  };

  App.snapRotation = function snapRotation(angle, step = 15) {
    return Math.round(angle / step) * step;
  };

  App.applyAnnotationRotationStyle = function applyAnnotationRotationStyle(node, ann) {
    if (!App.canRotateAnnotation(ann)) return;

    const angle = App.normalizeRotation(ann.rotation || 0);
    node.style.transformOrigin = "center center";
    node.style.transform = `rotate(${angle}deg)`;
  };

  App.updateRotationInput = function updateRotationInput(ann = App.selectedAnnotation()) {
    if (!App.els.rotationInput) return;

    const selectedGroupId = App.getSelectedWholeGroupId?.();
    if (selectedGroupId) {
      App.els.rotationInput.disabled = false;
      App.els.rotationInput.value = 0;
      App.els.rotationInput.title = "Ruota l'intero gruppo di un angolo relativo";
      return;
    }

    App.els.rotationInput.title = "";
    App.els.rotationInput.disabled = !App.canRotateAnnotation(ann);
    App.els.rotationInput.value = App.canRotateAnnotation(ann)
      ? App.normalizeRotation(ann.rotation || 0)
      : 0;
  };

  App.applyRotationProp = function applyRotationProp(ann = App.selectedAnnotation()) {
    if (!App.canRotateAnnotation(ann) || !App.els.rotationInput) return;
    const calloutTips = App.getTextCalloutLines?.(ann) || [];
    ann.rotation = App.normalizeRotation(App.els.rotationInput.value);
    App.restoreTextCalloutTips?.(ann, calloutTips);
  };

  App.getAnnotationCenterScreen = function getAnnotationCenterScreen(ann) {
    const visible = App.getVisibleRect();
    const box = App.getAnnotationBox(ann);

    return {
      x: (box.x + box.w / 2 - visible.x) * App.state.zoom,
      y: (box.y + box.h / 2 - visible.y) * App.state.zoom
    };
  };

  App.getPointerAngleFromCenter = function getPointerAngleFromCenter(event, ann) {
    const stage = App.els.stage.getBoundingClientRect();
    const center = App.getAnnotationCenterScreen(ann);
    const pointerX = event.clientX - stage.left;
    const pointerY = event.clientY - stage.top;

    return Math.atan2(pointerY - center.y, pointerX - center.x) * 180 / Math.PI;
  };


  App.rotatePointAround = function rotatePointAround(point, center, angleDegrees = 0) {
    const angle = App.exportNumber ? App.exportNumber(angleDegrees, 0) * Math.PI / 180 : (Number(angleDegrees) || 0) * Math.PI / 180;
    const dx = point.x - center.x;
    const dy = point.y - center.y;
    return {
      x: center.x + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: center.y + dx * Math.sin(angle) + dy * Math.cos(angle)
    };
  };

  App.rotateAnnotationAroundCenter = function rotateAnnotationAroundCenter(ann, original, center, deltaAngle = 0) {
    if (!ann || !original || !center) return;
    const calloutTips = App.getTextCalloutLines?.(original) || [];

    if (ann.type === "line" || ann.type === "arrow") {
      const p1 = App.rotatePointAround({ x: original.x1, y: original.y1 }, center, deltaAngle);
      const p2 = App.rotatePointAround({ x: original.x2, y: original.y2 }, center, deltaAngle);
      ann.x1 = p1.x;
      ann.y1 = p1.y;
      ann.x2 = p2.x;
      ann.y2 = p2.y;
      return;
    }

    if (ann.type === "highlight" && Array.isArray(original.rects)) {
      const originalBox = App.getAnnotationBox?.(original) || original;
      const originalCenter = { x: originalBox.x + originalBox.w / 2, y: originalBox.y + originalBox.h / 2 };
      const rotatedCenter = App.rotatePointAround(originalCenter, center, deltaAngle);
      const dx = rotatedCenter.x - originalCenter.x;
      const dy = rotatedCenter.y - originalCenter.y;
      ann.rects = original.rects.map(rect => ({ ...rect, x: rect.x + dx, y: rect.y + dy }));
      ann.rotation = App.normalizeRotation((original.rotation || 0) + deltaAngle);
      return;
    }

    const box = App.getAnnotationBox?.(original) || original;
    const originalCenter = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    const rotatedCenter = App.rotatePointAround(originalCenter, center, deltaAngle);

    ann.x = rotatedCenter.x - box.w / 2;
    ann.y = rotatedCenter.y - box.h / 2;
    ann.w = original.w;
    ann.h = original.h;

    if (ann.type === "freehand" && Array.isArray(original.points)) {
      ann.points = original.points.map(point => ({ ...point }));
    }

    if (["text", "rect", "ellipse", "image", "freehand"].includes(ann.type)) {
      ann.rotation = App.normalizeRotation((original.rotation || 0) + deltaAngle);
    }

    App.restoreTextCalloutTips?.(ann, calloutTips);
  };

  App.getPointerAngleFromScreenCenter = function getPointerAngleFromScreenCenter(event, screenCenter) {
    const stage = App.els.stage.getBoundingClientRect();
    const pointerX = event.clientX - stage.left;
    const pointerY = event.clientY - stage.top;
    return Math.atan2(pointerY - screenCenter.y, pointerX - screenCenter.x) * 180 / Math.PI;
  };

  App.startRotateMultiSelection = function startRotateMultiSelection(event) {
    event.preventDefault();
    event.stopPropagation();

    const pageInfo = App.getCurrentPage?.();
    if (!pageInfo) return;

    const selected = (App.selectedAnnotations?.() || []).filter(ann => !App.isAnnotationLocked?.(ann));
    const groupId = event.currentTarget?.dataset?.groupId || App.getSelectedWholeGroupId?.();
    if (!groupId || selected.length < 2) return;

    const bounds = App.getAnnotationsBounds?.(selected);
    if (!bounds) return;

    const visible = App.getVisibleRect();
    const screenCenter = {
      x: (bounds.x + bounds.w / 2 - visible.x) * App.state.zoom,
      y: (bounds.y + bounds.h / 2 - visible.y) * App.state.zoom
    };

    App.pushHistory("rotazione gruppo");
    App.state.drag = {
      type: "rotateMulti",
      groupId,
      ids: selected.map(ann => ann.id),
      center: { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 },
      screenCenter,
      startAngle: App.getPointerAngleFromScreenCenter(event, screenCenter),
      initialGroupRotation: App.getGroupVisualRotation?.(groupId, pageInfo) || 0,
      originals: Object.fromEntries(selected.map(ann => [ann.id, App.cloneAnnotationForDrag?.(ann) || { ...ann }]))
    };
  };

  App.handleRotateMultiMove = function handleRotateMultiMove(event) {
    const drag = App.state.drag;
    const pageInfo = App.getCurrentPage();
    if (drag?.type !== "rotateMulti" || !pageInfo) return;

    const currentAngle = App.getPointerAngleFromScreenCenter(event, drag.screenCenter);
    const startAngle = Number.isFinite(Number(drag.startAngle)) ? Number(drag.startAngle) : currentAngle;
    const rawDeltaAngle = Number.isFinite(Number(currentAngle - startAngle)) ? currentAngle - startAngle : 0;
    let deltaAngle = rawDeltaAngle;

    if (event.shiftKey) {
      const initialGroupRotation = Number.isFinite(Number(drag.initialGroupRotation))
        ? Number(drag.initialGroupRotation)
        : 0;
      const absoluteAngle = App.normalizeRotation?.(initialGroupRotation + rawDeltaAngle) ?? (initialGroupRotation + rawDeltaAngle);
      const snappedAbsoluteAngle = App.snapRotation(absoluteAngle, App.getRotationSnapStep?.() || 15);
      deltaAngle = App.normalizeRotation?.(snappedAbsoluteAngle - initialGroupRotation) ?? (snappedAbsoluteAngle - initialGroupRotation);
    }

    for (const id of drag.ids || []) {
      const ann = pageInfo.annotations.find(item => item.id === id);
      const original = drag.originals?.[id];
      if (!ann || !original || App.isAnnotationLocked?.(ann)) continue;
      App.rotateAnnotationAroundCenter?.(ann, original, drag.center, deltaAngle);
      ann.groupRotation = App.normalizeRotation?.((original.groupRotation || 0) + deltaAngle) || 0;
    }

    App.renderOverlay?.();
  };

  App.startRotateAnnotation = function startRotateAnnotation(event) {
    event.preventDefault();
    event.stopPropagation();

    const id = event.target.dataset.id;
    const pageInfo = App.getCurrentPage();
    const ann = pageInfo?.annotations.find(a => a.id === id);
    if (!ann || App.isAnnotationLocked(ann) || !App.canRotateAnnotation(ann)) return;

    App.pushHistory("rotazione oggetto");

    App.state.selectedAnnId = id;
    App.state.selectedAnnIds = [id];
    App.state.drag = {
      type: "rotate",
      id,
      startAngle: App.getPointerAngleFromCenter(event, ann),
      originalRotation: App.normalizeRotation(ann.rotation || 0),
      calloutTips: App.getTextCalloutLines?.(ann) || []
    };
  };

  App.handleRotateMove = function handleRotateMove(event) {
    const pageInfo = App.getCurrentPage();
    const ann = pageInfo?.annotations.find(a => a.id === App.state.drag?.id);
    if (!ann || !App.canRotateAnnotation(ann)) return;

    const currentAngle = App.getPointerAngleFromCenter(event, ann);
    let nextAngle = App.state.drag.originalRotation + (currentAngle - App.state.drag.startAngle);

    if (event.shiftKey) {
      nextAngle = App.snapRotation(nextAngle, App.getRotationSnapStep?.() || 15);
    }

    ann.rotation = App.normalizeRotation(nextAngle);
    App.restoreTextCalloutTips?.(ann, App.state.drag.calloutTips || []);
    App.updateRotationInput(ann);
    App.renderOverlay();
  };

  App.applyRotationInput = async function applyRotationInput() {
    const selectedGroupId = App.getSelectedWholeGroupId?.();
    if (selectedGroupId) {
      const members = (App.getGroupMembers?.(selectedGroupId) || []).filter(ann => !App.isAnnotationLocked?.(ann));
      const bounds = App.getAnnotationsBounds?.(members);
      const deltaAngle = App.normalizeRotation(Number(App.els.rotationInput?.value || 0) || 0);
      if (!members.length || !bounds || !deltaAngle) return;

      App.pushHistory("rotazione gruppo");
      const center = { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
      const originals = Object.fromEntries(members.map(ann => [ann.id, App.cloneAnnotationForDrag?.(ann) || { ...ann }]));
      for (const ann of members) {
        App.rotateAnnotationAroundCenter?.(ann, originals[ann.id], center, deltaAngle);
        ann.groupRotation = App.normalizeRotation?.((originals[ann.id]?.groupRotation || 0) + deltaAngle) || 0;
      }
      App.els.rotationInput.value = 0;
      App.markPageDirty();
      App.renderOverlay();
      await App.renderThumbs();
      return;
    }

    const ann = App.selectedAnnotation();
    if (!App.canRotateAnnotation(ann)) return;

    App.pushHistory("modifica rotazione");
    App.applyRotationProp(ann);

    App.markPageDirty();
    App.renderOverlay();
    await App.renderThumbs();
  };
})(window.PDFStudio);
