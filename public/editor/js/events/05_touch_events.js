/* Touch adapter for the existing editor operations. Mouse listeners stay untouched. */
(function (App) {
  App.getTouchPair = function (points) {
    const [a, b] = points;
    return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) };
  };
  App.bindTouchEvents = function () {
    const wrap = App.els.stageWrap;
    const pointers = new Map();
    let gesture = null, holdTimer = null, lastTap = null, suppressUntil = 0, finishing = false;
    const handles = '.object-handle, .object-rotate-handle, .multi-selection-handle, .multi-selection-rotate-handle, .multi-selection-box, .native-pdf-selection-handle, .native-pdf-selection-rotate-handle, .text-callout-handle, .crop-handle, #cropBox';
    const clearHold = () => { clearTimeout(holdTimer); holdTimer = null; };
    const mouse = (type, point, target = point.target, extra = {}) => {
      const additive = App.mobile.multi && ['select', 'pdf-object'].includes(App.state.tool) && ['mousedown', 'click'].includes(type) && !target.closest?.(handles);
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0, buttons: type === 'mouseup' || type === 'click' || type === 'dblclick' ? 0 : 1, detail: 1, clientX: point.clientX, clientY: point.clientY, shiftKey: !!additive, ...extra });
      target.dispatchEvent(event);
      return event;
    };
    const finishEdit = () => {
      const result = App.onDocumentMouseUp?.();
      if (result?.catch) result.catch(error => { App.debug?.('Fine gesto touch', error); App.state.drag = null; });
    };
    const context = point => {
      clearHold();
      if (gesture?.kind === 'edit') finishEdit();
      if (App.state.tool === 'pdf-object' && wrap.contains(point.target)) App.openMobilePanel('right');
      else if (point.target.closest('.toolbar')) App.showToolbarContextMenu?.({ clientX: point.clientX, clientY: point.clientY, preventDefault() {}, stopPropagation() {} });
      else mouse('contextmenu', point, point.target.isConnected ? point.target : document.elementFromPoint(point.clientX, point.clientY) || wrap, { button: 2, buttons: 0 });
      if (gesture) gesture.kind = 'hold';
      suppressUntil = Date.now() + 900;
    };
    document.addEventListener('pointerdown', event => {
      if (!App.isMobileWorkspace?.() || !['touch', 'pen'].includes(event.pointerType) || finishing) return;
      const target = event.target;
      if (target.closest('input, textarea, select, [contenteditable="true"], .ann-text.editing')) return;
      if (target.closest('.native-pdf-link, .native-pdf-comment, .native-pdf-comment-popup, a')) return;
      const inStage = wrap.contains(target);
      if (!inStage) {
        // A deliberate hold opens the same contextual actions as desktop right-click.
        if (target.closest('.thumb, .outline-row, .document-tab-wrap, .toolbar') && !target.closest('[data-act], .document-tab-close')) {
          if (App.mobile.reorder && target.closest('.thumb')) return;
          if (App.state.toolbarCustomizeMode && target.closest('.toolbar')) {
            event.preventDefault();
            const dataTransfer = { setData() {} };
            App.onToolbarCustomizeDragStart?.({ target, dataTransfer, preventDefault() {} });
            if (App.state.toolbarDrag) { gesture = { kind: 'toolbar', start: event, target, dataTransfer }; pointers.set(event.pointerId, event); }
            return;
          }
          gesture = { kind: 'outside', start: event, target };
          pointers.set(event.pointerId, event);
          holdTimer = setTimeout(() => context(event), 600);
        }
        return;
      }
      // Preserve native PDF text selection and highlighting in edit mode.
      if (!App.mobile.pan && ['select', 'highlight'].includes(App.state.tool) && target.closest('.pdf-text-layer span, .pdf-text-layer br')) return;
      event.preventDefault();
      pointers.set(event.pointerId, event);
      if (pointers.size === 2 && gesture?.kind !== 'outside') {
        clearHold();
        if (gesture?.kind === 'edit') finishEdit();
        const pair = App.getTouchPair([...pointers.values()]);
        const stageRect = App.els.stage.getBoundingClientRect();
        gesture = { kind: 'pinch', pair, zoom: App.state.zoom, nextZoom: App.state.zoom, point: App.screenToPdfPoint({ clientX: pair.x, clientY: pair.y }), stageRect, transform: App.els.stage.style.transform, origin: App.els.stage.style.transformOrigin };
        App.els.stage.style.transformOrigin = '0 0';
        lastTap = null;
        return;
      }
      if (pointers.size !== 1) return;
      const pan = App.mobile.pan && event.pointerType !== 'pen' && !target.closest(handles);
      gesture = { kind: pan ? 'pan' : 'edit', start: event, target, moved: false, left: wrap.scrollLeft, top: wrap.scrollTop };
      if (!pan) {
        const hit = App.state.tool === 'select' && !target.closest(handles) && App.findAnnotationAtPoint?.(App.screenToPdfPoint(event), { includeText: true, includeLocked: false });
        gesture.hitId = hit?.id;
        // Text boxes have no mouse-down handler; route their touch selection/move directly.
        if (hit?.type === 'text') App.startMoveAnnotationFromHitTest?.(new MouseEvent('mousedown', { clientX: event.clientX, clientY: event.clientY, button: 0, detail: 1, shiftKey: !!App.mobile.multi }), hit);
        else mouse('mousedown', event, target);
      }
      if (App.state.tool === 'select' || pan) holdTimer = setTimeout(() => context(event), 600);
    }, { capture: true, passive: false });
    document.addEventListener('pointermove', event => {
      if (!pointers.has(event.pointerId) || !gesture) return;
      pointers.set(event.pointerId, event);
      const distance = Math.hypot(event.clientX - gesture.start?.clientX, event.clientY - gesture.start?.clientY);
      if (distance > 7) { clearHold(); gesture.moved = true; }
      if (gesture.kind === 'outside') return;
      event.preventDefault();
      if (gesture.kind === 'pinch') {
        const pair = App.getTouchPair([...pointers.values()]);
        const nextZoom = App.clamp(gesture.zoom * pair.distance / gesture.pair.distance, App.ZOOM_MIN, App.ZOOM_MAX);
        const scale = nextZoom / gesture.zoom;
        const dx = pair.x - gesture.stageRect.left - (gesture.pair.x - gesture.stageRect.left) * scale;
        const dy = pair.y - gesture.stageRect.top - (gesture.pair.y - gesture.stageRect.top) * scale;
        gesture.nextZoom = nextZoom; gesture.lastPair = pair;
        App.els.stage.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`;
      } else if (gesture.kind === 'pan') {
        wrap.scrollLeft = gesture.left - (event.clientX - gesture.start.clientX);
        wrap.scrollTop = gesture.top - (event.clientY - gesture.start.clientY);
      } else if (gesture.kind === 'edit') mouse('mousemove', event, document.elementFromPoint(event.clientX, event.clientY) || wrap);
      else if (gesture.kind === 'toolbar') {
        const target = document.elementFromPoint(event.clientX, event.clientY) || gesture.target;
        App.onToolbarCustomizeDragOver?.({ target, clientX: event.clientX, dataTransfer: gesture.dataTransfer, preventDefault() {} });
        const rect = document.querySelector('.topbar-tools').getBoundingClientRect();
        if (event.clientX < rect.left + 32) document.querySelector('.topbar-tools').scrollLeft -= 12;
        if (event.clientX > rect.right - 32) document.querySelector('.topbar-tools').scrollLeft += 12;
      }
    }, { capture: true, passive: false });
    const end = async event => {
      if (!pointers.has(event.pointerId) || !gesture) return;
      clearHold(); pointers.delete(event.pointerId);
      const current = gesture;
      if (current.kind === 'pinch') {
        gesture = null; pointers.clear(); finishing = true; suppressUntil = Date.now() + 600;
        const stage = App.els.stage;
        stage.style.transform = current.transform; stage.style.transformOrigin = current.origin;
        try {
          App.state.zoom = current.nextZoom;
          await App.renderCurrentPage();
          const rect = wrap.getBoundingClientRect(), visible = App.getVisibleRect(), pair = current.lastPair || current.pair;
          wrap.scrollLeft = Math.max(0, stage.offsetLeft + (current.point.x - visible.x) * App.state.zoom - (pair.x - rect.left));
          wrap.scrollTop = Math.max(0, stage.offsetTop + (current.point.y - visible.y) * App.state.zoom - (pair.y - rect.top));
        } catch (error) { App.debug?.('Zoom touch', error); }
        finally { finishing = false; }
        return;
      }
      if (pointers.size) return;
      gesture = null;
      if (current.kind === 'outside') return;
      event.preventDefault(); suppressUntil = Date.now() + 600;
      if (current.kind === 'hold') return;
      if (current.kind === 'toolbar') {
        if (event.type !== 'pointercancel') App.onToolbarCustomizeDrop?.({ target: document.elementFromPoint(event.clientX, event.clientY) || current.target, preventDefault() {} });
        App.onToolbarCustomizeDragEnd?.(); return;
      }
      if (current.kind === 'edit') finishEdit();
      if (current.moved || event.type === 'pointercancel') { lastTap = null; App.state.suppressNextStageClick = false; return; }
      const comment = current.target.closest?.('.ann-comment');
      if (comment?.isConnected && !App.mobile.multi) {
        App.openCommentAtActivePage?.(comment.dataset.id, comment);
        return;
      }
      if (current.kind === 'pan') return;
      const target = document.elementFromPoint(event.clientX, event.clientY) || wrap;
      const hit = App.findAnnotationAtPoint?.(App.screenToPdfPoint(event), { includeText: true, includeLocked: false });
      if (hit && lastTap?.id === hit.id && Date.now() - lastTap.time < 350) {
        App.state.suppressNextStageClick = false;
        mouse('dblclick', event, target, { detail: 2 }); lastTap = null;
      } else {
        lastTap = hit ? { id: hit.id, time: Date.now() } : null;
        mouse('click', event, target);
      }
    };
    document.addEventListener('pointerup', end, { capture: true, passive: false });
    document.addEventListener('pointercancel', end, { capture: true, passive: false });
    // Prevent compatibility mouse events from replaying a completed touch operation.
    for (const type of ['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu']) document.addEventListener(type, event => {
      if (!App.isMobileWorkspace?.() || !event.isTrusted || Date.now() > suppressUntil ||
          event.target.closest?.('.native-pdf-link, .native-pdf-comment, .native-pdf-comment-popup')) return;
      if (wrap.contains(event.target) || event.target.closest('.thumb, .outline-row, .document-tab-wrap')) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    const reset = () => {
      clearHold(); pointers.clear();
      if (gesture?.kind === 'pinch') { App.els.stage.style.transform = gesture.transform; App.els.stage.style.transformOrigin = gesture.origin; }
      if (gesture?.kind === 'edit') finishEdit();
      if (gesture?.kind === 'toolbar') App.onToolbarCustomizeDragEnd?.();
      gesture = null; lastTap = null;
    };
    window.addEventListener('blur', reset);
    App.mobile.media.addEventListener('change', reset);
  };
})(window.PDFStudio);
