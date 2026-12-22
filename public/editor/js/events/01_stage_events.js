/* ==========================================================
   events/01_stage_events.js
   Eventi area PDF e mouse globale
   ========================================================== */

(function (App) {
  App.bindStageEvents = function bindStageEvents() {
    App.els.stageWrap.addEventListener("click", App.onStageClick);
    App.els.stageWrap.addEventListener("dblclick", App.onStageDoubleClick);
    App.els.stageWrap.addEventListener("mousedown", App.onStageMouseDown);
    App.els.stageWrap.addEventListener("contextmenu", App.onStageContextMenu);
    App.els.stageWrap.addEventListener("wheel", App.onStageWheel, { passive: false });
    App.bindPdfTextLayerEvents?.();

    document.addEventListener("mousemove", App.onDocumentMouseMove);
    document.addEventListener("mouseup", App.onDocumentMouseUp);
  };



  App.onStageDoubleClick = function onStageDoubleClick(event) {
    if (App.state.tool === "pdf-object") return;
    if (event.button !== 0) return;
    if (event.target.closest(".ann-text.editing") || event.target.closest("[contenteditable='true']")) return;
    if (event.target.closest(".object-handle") || event.target.closest(".object-handles") || event.target.closest("#cropBox")) return;

    const point = App.screenToPdfPoint?.(event);
    if (!point) return;

    const hit = App.findAnnotationAtPoint?.(point, { cycle: false, includeText: true, includeLocked: false }) || App.findShapeAtPoint?.(point);
    if (!hit) return;

    event.preventDefault();
    event.stopPropagation();
    App.state.suppressNextStageClick = true;

    if (hit.groupId && App.state.activeGroupId !== hit.groupId) {
      App.selectAnnotation?.(hit.id);
      App.enterGroupEditMode?.(hit.groupId);
      return;
    }

    if (hit.type === "text") {
      App.selectAnnotation?.(hit.id);
      App.renderOverlay?.();
      requestAnimationFrame(() => {
        const node = App.els.overlay?.querySelector?.(`.ann[data-id="${hit.id}"]`);
        if (node) App.activateTextEdit?.(node, hit.id);
      });
    }
  };

  App.onStageClick = async function onStageClick(event) {
    if (event.button !== 0) return;
    if (event.detail > 1) return;

    if (App.state.spacePanActive || App.state.spacePanSuppressClick) {
      App.state.spacePanSuppressClick = false;
      return;
    }

    if (App.state.suppressNextStageClick) {
      App.state.suppressNextStageClick = false;
      return;
    }

    if (App.state.pendingLibraryPlacement?.id) {
      if (App.isEventInsideStagePage?.(event)) {
        await App.insertPendingLibraryPlacementAt?.(App.getCurrentPage?.(), App.screenToPdfPoint(event));
      }
      return;
    }

    if (App.state.tool === "pdf-object") {
      App.clearNativePdfObjectSelection?.();
      return;
    }

    if (["rect", "ellipse", "line", "arrow", "measure"].includes(App.state.tool)) {
      if (App.isEventInsideStagePage?.(event)) {
        await App.insertAt(App.screenToPdfPoint(event), event);
      }
      return;
    }

    const isExistingObject =
      event.target.closest(".ann") ||
      event.target.closest(".object-handle") ||
      event.target.closest(".object-handles") ||
      event.target.closest("#cropBox");

    if (isExistingObject) return;

    if (App.state.tool === "freehand") return;

    if (App.state.tool === "text" || App.state.tool === "image" || App.state.tool === "comment") {
      if (App.isEventInsideStagePage?.(event)) {
        await App.insertAt(App.screenToPdfPoint(event));
      }
      return;
    }

    if (App.state.tool === "select") {
      const hit = App.findShapeAtPoint?.(App.screenToPdfPoint(event));
      if (hit) {
        const additive = event.shiftKey || event.metaKey || event.ctrlKey;
        App.selectAnnotation(hit.id, additive);
        if (!additive && hit.type === "comment") App.openWorkspaceComment?.(hit, App.els.overlay?.querySelector(`[data-id="${CSS.escape(hit.id)}"]`));
        return;
      }
    }

    App.clearAnnotationSelection?.();
  };

  App.onStageMouseDown = function onStageMouseDown(event) {
    if (App.state.spacePanActive && event.button === 0) {
      event.preventDefault();
      event.stopPropagation();
      App.state.drag = {
        type: "pan",
        viaSpace: true,
        startX: event.clientX,
        startY: event.clientY,
        startScrollLeft: App.els.stageWrap.scrollLeft,
        startScrollTop: App.els.stageWrap.scrollTop
      };
      App.state.spacePanDragging = true;
      App.state.spacePanSuppressClick = true;
      App.els.stageWrap.classList.add("space-panning");
      App.els.stage?.classList.add("space-panning");
      return;
    }

    if (event.button === 1) {
      event.preventDefault();

      App.state.drag = {
        type: "pan",
        startX: event.clientX,
        startY: event.clientY,
        startScrollLeft: App.els.stageWrap.scrollLeft,
        startScrollTop: App.els.stageWrap.scrollTop
      };

      App.els.stageWrap.classList.add("middle-panning");
      return;
    }

    if (event.button !== 0) return;
    if (App.state.tool === "pdf-object") {
      if (event.target.closest(".native-pdf-object-hitbox, .native-pdf-selection-handle, .native-pdf-selection-rotate-handle")) return;
      const hit = App.findNativePdfObjectAtPoint?.(App.screenToPdfPoint?.(event), App.getCurrentPage?.());
      if (hit && App.startNativePdfObjectMoveById?.(event, hit.id)) return;
      App.startNativePdfObjectMarquee?.(event);
      return;
    }
    if (App.state.tool === "freehand") {
      if (App.isEventInsideStagePage?.(event)) {
        App.startFreehandDraw?.(event);
      }
      return;
    }
    if (App.state.tool !== "select") return;
    if (event.target.closest(".ann-text")) return;
    if (event.target.closest(".object-handle") || event.target.closest(".object-handles") || event.target.closest("#cropBox")) return;

    const point = App.screenToPdfPoint(event);
    const hit = App.findAnnotationAtPoint?.(point, { cycle: true, includeText: false, includeLocked: false }) || App.findShapeAtPoint?.(point);
    if (hit) {
      App.clearNativePdfTextSelection?.();
      if (event.detail >= 2 && hit.groupId && App.state.activeGroupId !== hit.groupId) {
        event.preventDefault();
        event.stopPropagation();
        App.state.suppressNextStageClick = true;
        App.enterGroupEditMode?.(hit.groupId);
        return;
      }
      App.startMoveAnnotationFromHitTest(event, hit);
      return;
    }

    if (event.target.closest(".pdf-text-layer span, .pdf-text-layer br")) {
      if ((event.ctrlKey || event.metaKey) && event.target.closest(".pdf-text-layer span") &&
          App.startPdfTextCopy?.(event,point)) return;
      App.clearAnnotationSelection?.(false);
      return;
    }

    App.startSelectionMarquee?.(event);
  };


  App.onStageContextMenu = function onStageContextMenu(event) {
    if (App.state.tool !== "select") return;
    if (event.target.closest(".ann-text") || event.target.closest(".object-context-menu")) return;

    const hit = App.findShapeAtPoint?.(App.screenToPdfPoint(event));
    if (!hit) return;

    App.showObjectContextMenu?.(event, hit.id);
  };

  App.setHoverAnnotation = function setHoverAnnotation(id) {
    const nextId = id || null;
    if (App.state.hoverAnnId === nextId) return;

    App.state.hoverAnnId = nextId;
    App.renderOverlay?.();
  };

  App.updateShapeHitCursor = function updateShapeHitCursor(event) {
    if (App.state.drag?.type === "marquee") return;

    if (App.state.editingTextAnnId || document.activeElement?.isContentEditable) {
      App.els.stage.classList.remove("shape-hit-cursor", "text-hit-cursor", "move-hit-cursor");
      App.els.stageWrap?.classList.remove("shape-hit-cursor", "text-hit-cursor", "move-hit-cursor");
      return;
    }

    if (App.state.tool !== "select" || !App.getCurrentPage()) {
      App.els.stage.classList.remove("shape-hit-cursor", "text-hit-cursor", "move-hit-cursor");
      App.els.stageWrap?.classList.remove("shape-hit-cursor", "text-hit-cursor", "move-hit-cursor");
      App.setHoverAnnotation?.(null);
      return;
    }

    const inside = App.isEventInsideStageWrap?.(event);

    if (!inside || event.target.closest(".object-handle") || event.target.closest(".object-handles") || event.target.closest("#cropBox")) {
      App.els.stage.classList.remove("shape-hit-cursor", "text-hit-cursor", "move-hit-cursor");
      App.els.stageWrap?.classList.remove("shape-hit-cursor", "text-hit-cursor", "move-hit-cursor");
      App.setHoverAnnotation?.(null);
      return;
    }

    const textNode = event.target.closest(".ann-text");
    if (textNode) {
      const textAnn = App.getCurrentPage()?.annotations?.find(item => item.id === textNode.dataset.id);
      App.els.stage.classList.remove("shape-hit-cursor", "text-hit-cursor", "move-hit-cursor");
      App.els.stageWrap?.classList.remove("shape-hit-cursor", "text-hit-cursor", "move-hit-cursor");
      App.els.stage.classList.toggle("text-hit-cursor", !!(textAnn && !textAnn.locked));
      App.els.stageWrap?.classList.toggle("text-hit-cursor", !!(textAnn && !textAnn.locked));
      App.setHoverAnnotation?.(textAnn && !textAnn.locked ? textAnn.id : null);
      return;
    }

    const point = App.screenToPdfPoint(event);
    const hit = App.findAnnotationAtPoint?.(point, { includeText: true, includeLocked: false });
    const selectableHit = hit && !hit.locked ? hit : null;

    App.els.stage.classList.remove("shape-hit-cursor", "text-hit-cursor", "move-hit-cursor");
    App.els.stageWrap?.classList.remove("shape-hit-cursor", "text-hit-cursor", "move-hit-cursor");
    if (selectableHit?.type === "text") {
      App.els.stage.classList.add("text-hit-cursor");
      App.els.stageWrap?.classList.add("text-hit-cursor");
    } else if (selectableHit) {
      App.els.stage.classList.add("shape-hit-cursor");
      App.els.stageWrap?.classList.add("shape-hit-cursor");
    }
    App.setHoverAnnotation?.(selectableHit?.id || null);
  };

  App.startSelectionMarquee = function startSelectionMarquee(event) {
    event.preventDefault();
    const point = App.screenToPdfPoint(event);
    if (!point) return;

    App.state.drag = {
      type: "marquee",
      startX: event.clientX,
      startY: event.clientY,
      moved: false
    };

    App.state.selectionBox = {
      start: point,
      current: point
    };
  };

  App.updateSelectionMarquee = function updateSelectionMarquee(event) {
    if (App.state.drag?.type !== "marquee" || !App.state.selectionBox) return;

    const point = App.screenToPdfPoint(event);
    if (!point) return;

    App.state.selectionBox.current = point;
    App.state.drag.moved = Math.hypot(event.clientX - App.state.drag.startX, event.clientY - App.state.drag.startY) > 4;
    App.renderOverlay?.();
  };

  App.annotationIntersectsRect = function annotationIntersectsRect(ann, rect) {
    const box = App.getAnnotationBox(ann);
    if (!box) return false;

    return !(
      box.x + box.w < rect.x ||
      box.x > rect.x + rect.w ||
      box.y + box.h < rect.y ||
      box.y > rect.y + rect.h
    );
  };

  App.annotationContainedInRect = function annotationContainedInRect(ann, rect) {
    const box = App.getAnnotationBox(ann);
    if (!box) return false;

    return (
      box.x >= rect.x &&
      box.y >= rect.y &&
      box.x + box.w <= rect.x + rect.w &&
      box.y + box.h <= rect.y + rect.h
    );
  };


  App.getSelectionMarqueeCandidateIds = function getSelectionMarqueeCandidateIds(box = App.state.selectionBox) {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo || !box || box.nativePdfObjects) return [];

    const rect = App.normalizeRect(box.start.x, box.start.y, box.current.x, box.current.y);
    const containMode = (box.current.x - box.start.x) >= 0;
    const rawIds = pageInfo.annotations
      .filter(ann => !ann.locked && !ann.pageBackground && App.isAnnotationSelectableInCurrentGroup?.(ann) && (containMode
        ? App.annotationContainedInRect(ann, rect)
        : App.annotationIntersectsRect(ann, rect)))
      .map(ann => ann.id);

    return App.expandSelectionIdsForGroupMode?.(App.normalizeAnnotationIds?.(rawIds) || rawIds) || rawIds;
  };

  App.finishSelectionMarquee = function finishSelectionMarquee() {
    const drag = App.state.drag;
    const box = App.state.selectionBox;
    const pageInfo = App.getCurrentPage();

    App.state.drag = null;
    App.state.selectionBox = null;

    if (!pageInfo || !box || !drag?.moved) {
      App.renderOverlay?.();
      return;
    }

    const containMode = (box.current.x - box.start.x) >= 0;
    const ids = App.getSelectionMarqueeCandidateIds?.(box) || [];

    App.state.suppressNextStageClick = true;
    App.selectAnnotations?.(ids);
    App.setStatus(ids.length
      ? `${ids.length} oggetti selezionati (${containMode ? "contenuti" : "intersecati"})`
      : "Nessun oggetto nella selezione");
  };

  App.onDocumentMouseMove = function onDocumentMouseMove(event) {
    if (App.state.drag?.type === "textCallout") {
      App.updateTextCalloutDrag(event);
      return;
    }
    if (App.state.tool === "measure") App.showMeasureSnap?.(event);
    if (!App.state.drag) {
      App.clearSmartGuides?.();
      if (App.state.tool === "pdf-object") {
        App.updateNativePdfObjectHover?.(event);
        return;
      }
      App.updateLivePreviewFromMouse?.(event);
      App.updateTextInsertPreviewFromMouse?.(event);
      App.updateImageInsertPreviewFromMouse?.(event);
      App.updateLibraryPlacementPreviewFromMouse?.(event);
      App.updateShapeHitCursor?.(event);
      return;
    }

    if (App.state.drag.type === "pdfTextCopy") {
      App.trackPdfTextCopy(event);
      return;
    }
    if (App.state.drag.type === "nativePdfObjectMove") {
      App.updateNativePdfObjectMove?.(event);
      return;
    }

    if (App.state.drag.type === "nativePdfObjectResize") {
      App.updateResizeNativePdfSelection?.(event);
      return;
    }

    if (App.state.drag.type === "nativePdfObjectRotate") {
      App.updateRotateNativePdfSelection?.(event);
      return;
    }

    if (App.state.drag.type === "nativePdfObjectMarquee") {
      App.updateNativePdfObjectMarquee?.(event);
      return;
    }

    if (App.state.drag.type === "pan") {
      App.els.stageWrap.scrollLeft = App.state.drag.startScrollLeft - (event.clientX - App.state.drag.startX);
      App.els.stageWrap.scrollTop = App.state.drag.startScrollTop - (event.clientY - App.state.drag.startY);
      return;
    }

    if (App.state.drag.type === "marquee") {
      App.updateSelectionMarquee(event);
      return;
    }

    if (App.state.drag.type === "freehandDraw") {
      App.updateFreehandDraw?.(event);
      return;
    }

    if (App.state.drag.type === "crop") {
      App.handleCropDrag(event);
      return;
    }

    App.handleDragMove(event);
  };

  App.onDocumentMouseUp = async function onDocumentMouseUp(event) {
    if (App.state.drag?.type === "textCallout") {
      await App.finishTextCalloutDrag();
      return;
    }
    if (App.state.drag?.type === "pdfTextCopy") {
      await App.trackPdfTextCopy(event,true);
      return;
    }
    if (App.state.drag?.type === "nativePdfObjectMove") {
      if (App.state.drag.copy && Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY)) {
        App.updateNativePdfObjectMove?.(event);
      }
      await App.finishNativePdfObjectMove?.();
      return;
    }

    if (App.state.drag?.type === "nativePdfObjectResize") {
      await App.finishResizeNativePdfSelection?.();
      return;
    }

    if (App.state.drag?.type === "nativePdfObjectRotate") {
      await App.finishRotateNativePdfSelection?.();
      return;
    }

    if (App.state.drag?.type === "nativePdfObjectMarquee") {
      App.finishNativePdfObjectMarquee?.(event);
      return;
    }

    if (App.state.drag?.type === "crop") {
      App.state.drag = null;
      App.clearSmartGuides?.();
      return;
    }

    if (App.state.drag?.type === "pan") {
      const wasSpacePan = !!App.state.drag.viaSpace;
      App.state.drag = null;
      App.state.spacePanDragging = false;
      App.state.spacePanSuppressClick = App.state.spacePanSuppressClick || wasSpacePan;
      App.clearSmartGuides?.();
      App.els.stageWrap.classList.remove("middle-panning", "space-panning");
      App.els.stage?.classList.remove("space-panning");
      return;
    }

    if (App.state.drag?.type === "marquee") {
      App.finishSelectionMarquee?.();
      return;
    }

    if (App.state.drag?.type === "freehandDraw") {
      await App.finishFreehandDraw?.();
      return;
    }

    await App.finishDrag();
  };

  App.onStageWheel = async function onStageWheel(event) {
    if (!App.state.pages.length) return;

    const active = document.activeElement;
    if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;

    if (event.ctrlKey) {
      event.preventDefault();
      event.stopPropagation();
      await App.zoomAtMouse?.(event);
      return;
    }

    const fitZoom = App.getFitZoom?.() || App.state.fitZoom || 1;
    const currentZoom = Number(App.state.zoom || 1);
    const zoomTolerance = 0.01;
    if (currentZoom > fitZoom + zoomTolerance) return;

    const canScrollVertically = App.els.stageWrap.scrollHeight > App.els.stageWrap.clientHeight + 2;
    const atTop = App.els.stageWrap.scrollTop <= 0;
    const atBottom = App.els.stageWrap.scrollTop + App.els.stageWrap.clientHeight >= App.els.stageWrap.scrollHeight - 2;

    const shouldChange =
      !canScrollVertically ||
      (event.deltaY < 0 && atTop) ||
      (event.deltaY > 0 && atBottom);

    if (!shouldChange) {
      App.state.pageWheelAccumulator = 0;
      App.state.pageWheelDirection = 0;
      return;
    }

    const direction = Math.sign(event.deltaY);
    if (!direction) return;

    event.preventDefault();

    const now = window.performance?.now?.() ?? Date.now();
    if (now < (App.state.pageWheelCooldownUntil || 0)) return;

    if (App.state.pageWheelDirection !== direction) {
      App.state.pageWheelAccumulator = 0;
      App.state.pageWheelDirection = direction;
    }

    App.state.pageWheelAccumulator += Math.abs(event.deltaY);
    if (App.state.pageWheelAccumulator < 32) return;

    App.state.pageWheelAccumulator = 0;
    App.state.pageWheelCooldownUntil = now + 190;

    if (event.deltaY > 0 && App.state.selectedPageIndex < App.state.pages.length - 1) {
      await App.selectPage(App.state.selectedPageIndex + 1, true, { thumbBehavior: "smooth" });
    }

    if (event.deltaY < 0 && App.state.selectedPageIndex > 0) {
      await App.selectPage(App.state.selectedPageIndex - 1, true, { thumbBehavior: "smooth" });
    }
  };
})(window.PDFStudio);
