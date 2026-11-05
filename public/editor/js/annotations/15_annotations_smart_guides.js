/* ==========================================================
   annotations/15_annotations_smart_guides.js
   Guide intelligenti con aggancio richiamabili con Alt / blocco con doppio Shift
   ========================================================== */

(function (App) {
  App.getGuideAnchorPoints = function getGuideAnchorPoints(box) {
    return {
      left: box.x,
      centerX: box.x + box.w / 2,
      right: box.x + box.w,
      top: box.y,
      centerY: box.y + box.h / 2,
      bottom: box.y + box.h
    };
  };

  App.getSmartGuideTolerance = function getSmartGuideTolerance() {
    return Math.max(2, 8 / Math.max(0.2, App.state.zoom || 1));
  };

  App.isSmartSnapRequested = function isSmartSnapRequested(event) {
    if (App.getSetting?.("smartGuidesEnabled") === false) return false;
    const altPressed = !!event?.altKey;

    if (App.state.snapLockedActive) {
      return !altPressed;
    }

    return altPressed;
  };

  App.toggleSmartSnapLocked = function toggleSmartSnapLocked() {
    if (App.getSetting?.("smartGuidesEnabled") === false) {
      App.state.snapLockedActive = false;
      App.clearSmartGuides?.();
      App.showToast?.("Guide intelligenti disattivate nelle impostazioni", "info");
      return;
    }
    App.state.snapLockedActive = !App.state.snapLockedActive;
    App.clearSmartGuides?.();
    App.queueRenderOverlay?.();
    const message = App.state.snapLockedActive ? "Snap ATTIVO" : "Snap DISATTIVATO";
    if (typeof App.showToast === "function") App.showToast(message, "info");
    else App.setStatus?.(message);
  };

  App.toggleSmartSnapEnabled = App.toggleSmartSnapLocked;

  App.getSmartGuideCandidates = function getSmartGuideCandidates(activeBox, excludedIds = []) {
    const pageInfo = App.getCurrentPage?.();
    if (!pageInfo || !activeBox) return { vertical: null, horizontal: null };

    const excluded = new Set(excludedIds.filter(Boolean));
    const active = App.getGuideAnchorPoints(activeBox);
    const tolerance = App.getSmartGuideTolerance();

    const verticalPairs = [
      ["left", "left"], ["left", "centerX"], ["left", "right"],
      ["centerX", "left"], ["centerX", "centerX"], ["centerX", "right"],
      ["right", "left"], ["right", "centerX"], ["right", "right"]
    ];
    const horizontalPairs = [
      ["top", "top"], ["top", "centerY"], ["top", "bottom"],
      ["centerY", "top"], ["centerY", "centerY"], ["centerY", "bottom"],
      ["bottom", "top"], ["bottom", "centerY"], ["bottom", "bottom"]
    ];

    let bestVertical = null;
    let bestHorizontal = null;

    const considerTargetBox = function considerTargetBox(box, source = "object") {
      if (!box) return;
      const target = App.getGuideAnchorPoints(box);

      for (const [aKey, tKey] of verticalPairs) {
        const delta = target[tKey] - active[aKey];
        const distance = Math.abs(delta);
        if (distance > tolerance) continue;

        if (!bestVertical || distance < bestVertical.distance) {
          bestVertical = {
            type: "vertical",
            source,
            x: target[tKey],
            y1: Math.min(activeBox.y, box.y),
            y2: Math.max(activeBox.y + activeBox.h, box.y + box.h),
            delta,
            distance
          };
        }
      }

      for (const [aKey, tKey] of horizontalPairs) {
        const delta = target[tKey] - active[aKey];
        const distance = Math.abs(delta);
        if (distance > tolerance) continue;

        if (!bestHorizontal || distance < bestHorizontal.distance) {
          bestHorizontal = {
            type: "horizontal",
            source,
            y: target[tKey],
            x1: Math.min(activeBox.x, box.x),
            x2: Math.max(activeBox.x + activeBox.w, box.x + box.w),
            delta,
            distance
          };
        }
      }
    };

    const pageBox = App.getVisibleRect?.(pageInfo) || { x: 0, y: 0, w: pageInfo.width || 1, h: pageInfo.height || 1 };
    considerTargetBox(pageBox, "page");

    for (const ann of pageInfo.annotations || []) {
      if (!ann || excluded.has(ann.id) || !App.isAnnotationSelectableInCurrentGroup?.(ann)) continue;
      const box = App.getAnnotationBox?.(ann);
      if (!box) continue;
      considerTargetBox(box, "object");
    }

    return {
      vertical: bestVertical,
      horizontal: bestHorizontal
    };
  };

  App.buildSmartGuides = function buildSmartGuides(activeBox, excludedIds = []) {
    const candidates = App.getSmartGuideCandidates?.(activeBox, excludedIds) || {};
    return [candidates.vertical, candidates.horizontal].filter(Boolean);
  };

  App.getSelectedSmartGuideContext = function getSelectedSmartGuideContext(drag) {
    const selectedIds = drag?.type === "moveMulti" || drag?.type === "resizeMulti"
      ? (drag.ids || [])
      : drag?.id
        ? [drag.id]
        : (App.state.selectedAnnIds || []);

    const selected = App.selectedAnnotations?.() || [];
    const selectedSet = new Set(selectedIds);

    const activeBox = selectedIds.length > 1
      ? App.getAnnotationsBounds?.(selected.filter(ann => selectedSet.has(ann.id)))
      : App.getAnnotationBox?.(selected.find(ann => ann.id === selectedIds[0]) || App.selectedAnnotation?.());

    return { selectedIds, activeBox };
  };

  App.applySmartGuideSnapForDrag = function applySmartGuideSnapForDrag(event, drag) {
    if (!App.isSmartSnapRequested?.(event) || !drag) {
      App.state.smartGuides = [];
      return { dx: 0, dy: 0, guides: [] };
    }

    const { selectedIds, activeBox } = App.getSelectedSmartGuideContext(drag);
    const candidates = App.getSmartGuideCandidates?.(activeBox, selectedIds) || {};

    const dx = candidates.vertical?.delta || 0;
    const dy = candidates.horizontal?.delta || 0;

    const snappedBox = activeBox
      ? { ...activeBox, x: activeBox.x + dx, y: activeBox.y + dy }
      : activeBox;

    const guides = App.buildSmartGuides?.(snappedBox, selectedIds) || [candidates.vertical, candidates.horizontal].filter(Boolean);
    App.state.smartGuides = guides;

    return { dx, dy, guides };
  };

  App.updateSmartGuidesForDrag = function updateSmartGuidesForDrag(event, drag) {
    if (!App.isSmartSnapRequested?.(event) || !drag) {
      App.state.smartGuides = [];
      return;
    }

    const { selectedIds, activeBox } = App.getSelectedSmartGuideContext(drag);
    App.state.smartGuides = App.buildSmartGuides?.(activeBox, selectedIds) || [];
  };

  App.clearSmartGuides = function clearSmartGuides() {
    if (!App.state.smartGuides?.length) return;
    App.state.smartGuides = [];
  };

  App.renderSmartGuides = function renderSmartGuides(visible = App.getVisibleRect()) {
    const guides = App.state.smartGuides || [];
    if (!guides.length) return;

    for (const guide of guides) {
      const node = document.createElement("div");
      node.className = `smart-guide ${guide.type}`;

      if (guide.type === "vertical") {
        node.style.left = `${(guide.x - visible.x) * App.state.zoom}px`;
        node.style.top = `${(guide.y1 - visible.y) * App.state.zoom}px`;
        node.style.height = `${Math.max(1, (guide.y2 - guide.y1) * App.state.zoom)}px`;
      }

      if (guide.type === "horizontal") {
        node.style.left = `${(guide.x1 - visible.x) * App.state.zoom}px`;
        node.style.top = `${(guide.y - visible.y) * App.state.zoom}px`;
        node.style.width = `${Math.max(1, (guide.x2 - guide.x1) * App.state.zoom)}px`;
      }

      App.els.overlay.appendChild(node);
    }
  };
})(window.PDFStudio);
