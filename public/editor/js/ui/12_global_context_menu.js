/* ==========================================================
   ui/12_global_context_menu.js
   Gestione globale tasto destro
   - blocca il menu nativo del browser in tutta l'app
   - mostra menu dedicati solo nelle aree operative
   ========================================================== */

(function (App) {
  App.createStageBlankContextMenu = function createStageBlankContextMenu() {
    if (document.getElementById("stageBlankContextMenu")) return;

    const menu = document.createElement("div");
    menu.id = "stageBlankContextMenu";
    menu.className = "object-context-menu context-menu-v36 stage-blank-context-menu hidden";
    menu.innerHTML = `
      <div class="context-section" data-section="stage-edit">
        <div class="context-title">Pagina</div>
        <button type="button" data-stage-action="copy-table">Copia tabella per Excel…</button>
        <button type="button" data-stage-action="paste-here">Incolla qui</button>
        <button type="button" data-stage-action="select-all">Seleziona tutti gli oggetti</button>
        <button type="button" data-stage-action="deselect">Deseleziona</button>
        <button type="button" data-stage-action="fit-page">Adatta pagina</button>
      </div>
      <div class="context-section" data-section="stage-insert">
        <div class="context-title">Inserisci</div>
        <button type="button" data-stage-action="add-text">Testo qui</button>
        <button type="button" data-stage-action="add-rect">Rettangolo qui</button>
        <button type="button" data-stage-action="add-ellipse">Cerchio qui</button>
        <button type="button" data-stage-action="add-line">Linea qui</button>
        <button type="button" data-stage-action="add-arrow">Freccia qui</button>
      </div>
    `;

    document.body.appendChild(menu);
    menu.addEventListener("pointerdown", event => event.stopPropagation());
    menu.addEventListener("click", event => event.stopPropagation());
    menu.addEventListener("click", App.onStageBlankContextMenuAction);
  };

  App.bindGlobalContextMenu = function bindGlobalContextMenu() {
    if (App.state.globalContextMenuBound) return;
    App.state.globalContextMenuBound = true;

    App.createStageBlankContextMenu?.();

    document.addEventListener("contextmenu", App.onGlobalContextMenuCapture, { capture: true });
    document.addEventListener("contextmenu", App.onGlobalContextMenuBubble);
    document.addEventListener("click", App.hideStageBlankContextMenu);
    window.addEventListener("blur", App.hideAllContextMenus);
    window.addEventListener("resize", App.hideAllContextMenus);
  };

  App.isInsideAnyCustomContextMenu = function isInsideAnyCustomContextMenu(target) {
    return !!target?.closest?.("#accessibleActionsMenu, #objectContextMenu, #pageContextMenu, #thumbAddMenu, #outlineContextMenu, #stageBlankContextMenu, #toolbarContextMenu");
  };

  App.hideAllContextMenus = function hideAllContextMenus() {
    App.hideObjectContextMenu?.();
    App.hidePageContextMenu?.();
    App.hideThumbAddMenu?.();
    App.hideOutlineContextMenu?.();
    App.hideStageBlankContextMenu?.();
    App.hideToolbarContextMenu?.();
  };

  App.onGlobalContextMenuCapture = function onGlobalContextMenuCapture(event) {
    // On phones, keep the system selection/copy menu and keyboard editing available.
    if (event.target.closest?.("input, textarea, select, [contenteditable='true']") ||
        (App.isMobileWorkspace?.() && event.target.closest?.('.pdf-text-layer'))) {
      event.stopImmediatePropagation();
      return;
    }
    // Regola principale: dentro PDF Studio non deve mai comparire il menu nativo del browser.
    event.preventDefault();

    if (App.isInsideAnyCustomContextMenu?.(event.target)) return;

    // Chiude eventuali menu già aperti prima di lasciare passare l'evento ai menu specifici.
    App.hideAllContextMenus?.();
  };

  App.onGlobalContextMenuBubble = function onGlobalContextMenuBubble(event) {
    if (App.isInsideAnyCustomContextMenu?.(event.target)) return;

    event.preventDefault();
    event.stopPropagation();

    const editableTarget = event.target.closest?.("input, textarea, select, [contenteditable='true']");
    if (editableTarget) return;

    if (event.target.closest?.("[data-toolbar-root], .toolbar")) {
      if (App.handleToolbarContextMenu?.(event)) return;
    }

    if (event.target.closest?.("#stageWrap")) {
      App.handleStageBlankOrObjectContextMenu?.(event);
      return;
    }

    // Pannelli, bottoni, sidebar vuota e aree non operative: nessun menu.
  };

  App.handleStageBlankOrObjectContextMenu = function handleStageBlankOrObjectContextMenu(event) {
    if (!App.getCurrentPage?.()) return;
    if (!App.isEventInsideStagePage?.(event)) return;
    if (event.target.closest?.(".object-handle, .object-handles, #cropBox")) return;

    const point = App.screenToPdfPoint?.(event);
    if (!point) return;

    const hit =
      App.findAnnotationAtPoint?.(point, { cycle: false, includeText: true, includeLocked: true }) ||
      App.findShapeAtPoint?.(point);

    if (hit?.id) {
      App.showObjectContextMenu?.(event, hit.id);
      return;
    }

    App.showStageBlankContextMenu?.(event, point);
  };

  App.showStageBlankContextMenu = function showStageBlankContextMenu(event, point) {
    event.preventDefault();
    event.stopPropagation();

    const menu = document.getElementById("stageBlankContextMenu");
    if (!menu) return;

    menu.dataset.x = String(point?.x ?? 0);
    menu.dataset.y = String(point?.y ?? 0);

    const canPaste = !!App.hasInternalClipboardAnnotations?.();
    const hasObjects = !!App.getCurrentPage?.()?.annotations?.some?.(ann => ann && !ann.pageBackground);
    const hasSelection = !!(App.selectedAnnotations?.() || []).length;

    App.setStageContextButtonDisabled(menu, "paste-here", !canPaste);
    App.setStageContextButtonDisabled(menu, "select-all", !hasObjects);
    App.setStageContextButtonDisabled(menu, "deselect", !hasSelection);

    App.positionFloatingMenu?.(menu, event.clientX, event.clientY);
    menu.classList.remove("hidden");
  };

  App.setStageContextButtonDisabled = function setStageContextButtonDisabled(menu, action, disabled) {
    const button = menu?.querySelector?.(`[data-stage-action="${action}"]`);
    if (button) button.disabled = !!disabled;
  };

  App.hideStageBlankContextMenu = function hideStageBlankContextMenu(event = null) {
    if (event?.target?.closest?.("#stageBlankContextMenu")) return;
    document.getElementById("stageBlankContextMenu")?.classList.add("hidden");
  };

  App.getStageContextPoint = function getStageContextPoint() {
    const menu = document.getElementById("stageBlankContextMenu");
    return {
      x: Number(menu?.dataset.x || 0),
      y: Number(menu?.dataset.y || 0)
    };
  };

  App.onStageBlankContextMenuAction = async function onStageBlankContextMenuAction(event) {
    const button = event.target.closest("button[data-stage-action]");
    if (!button || button.disabled) return;

    event.preventDefault();
    event.stopPropagation();

    const action = button.dataset.stageAction;
    const point = App.getStageContextPoint?.() || { x: 0, y: 0 };

    if (action === "copy-table") return App.openPdfTableCopy(point);
    if (action === "paste-here") await App.pasteAnnotationAtPoint?.(point);
    if (action === "select-all") App.selectAllAnnotationsOnCurrentPage?.();
    if (action === "deselect") App.clearAnnotationSelection?.();
    if (action === "fit-page") await App.fitPageFromContext?.();

    if (action === "add-text") await App.insertDefaultObjectFromContext?.("text", point);
    if (action === "add-rect") await App.insertDefaultObjectFromContext?.("rect", point);
    if (action === "add-ellipse") await App.insertDefaultObjectFromContext?.("ellipse", point);
    if (action === "add-line") await App.insertDefaultObjectFromContext?.("line", point);
    if (action === "add-arrow") await App.insertDefaultObjectFromContext?.("arrow", point);

    App.hideStageBlankContextMenu?.();
  };

  App.moveAnnotationBy = function moveAnnotationBy(ann, dx, dy) {
    if (!ann) return ann;

    if (ann.type === "line" || ann.type === "arrow") {
      ann.x1 = Number(ann.x1 || 0) + dx;
      ann.y1 = Number(ann.y1 || 0) + dy;
      ann.x2 = Number(ann.x2 || 0) + dx;
      ann.y2 = Number(ann.y2 || 0) + dy;
      App.normalizeLineAnnotation?.(ann);
      return ann;
    }

    ann.x = Number(ann.x || 0) + dx;
    ann.y = Number(ann.y || 0) + dy;

    if (Array.isArray(ann.rects)) {
      ann.rects = ann.rects.map(rect => ({
        ...rect,
        x: Number(rect.x || 0) + dx,
        y: Number(rect.y || 0) + dy
      }));
    }

    return ann;
  };

  App.pasteAnnotationAtPoint = async function pasteAnnotationAtPoint(point) {
    const pageInfo = App.getCurrentPage?.();
    if (!pageInfo || !App.hasInternalClipboardAnnotations?.()) return false;

    const source = App.getInternalClipboardAnnotations?.() || [];
    if (!source.length) return false;

    const copies = App.remapClonedAnnotationIds?.(source, App.state.activeGroupId ? { forceGroupId: App.state.activeGroupId } : {}) || [];
    const bounds = App.getAnnotationsBounds?.(copies);
    if (bounds) {
      const dx = Number(point.x || 0) - bounds.x;
      const dy = Number(point.y || 0) - bounds.y;
      copies.forEach(copy => App.moveAnnotationBy?.(copy, dx, dy));
    }

    App.pushHistory?.(copies.length > 1 ? "incolla oggetti qui" : "incolla oggetto qui");
    if (!Array.isArray(pageInfo.annotations)) pageInfo.annotations = [];
    pageInfo.annotations.push(...copies);
    App.selectAnnotations?.(copies.map(copy => copy.id));
    App.markPageDirty?.();
    App.scheduleLocalBackup?.();
    App.renderOverlay?.();
    await App.renderThumbs?.();
    App.setStatus?.(copies.length > 1 ? `${copies.length} oggetti incollati qui` : "Oggetto incollato qui");
    return true;
  };

  App.selectAllAnnotationsOnCurrentPage = function selectAllAnnotationsOnCurrentPage() {
    const pageInfo = App.getCurrentPage?.();
    if (!pageInfo) return false;

    const ids = (pageInfo.annotations || [])
      .filter(ann => ann && !ann.pageBackground)
      .filter(ann => !App.state.activeGroupId || ann.groupId === App.state.activeGroupId)
      .map(ann => ann.id)
      .filter(Boolean);

    App.selectAnnotations?.(ids);
    return ids.length > 0;
  };

  App.fitPageFromContext = async function fitPageFromContext() {
    if (!App.getCurrentPage?.()) return false;
    App.state.fitZoom = App.getFitZoom?.() || App.state.fitZoom || 1;
    App.state.zoom = App.state.fitZoom;
    await App.refreshAll?.();
    App.setStatus?.("Pagina adattata");
    return true;
  };

  App.insertDefaultObjectFromContext = async function insertDefaultObjectFromContext(tool, point) {
    const pageInfo = App.getCurrentPage?.();
    if (!pageInfo || !point) return false;

    App.setTool?.(tool);

    if (tool === "text") {
      await App.insertAt?.(point);
      return true;
    }

    const size = {
      rect: { x: 170, y: 95 },
      ellipse: { x: 150, y: 95 },
      line: { x: 170, y: 0 },
      arrow: { x: 170, y: 0 }
    }[tool] || { x: 150, y: 90 };

    App.state.firstPoint = point;
    await App.insertAt?.({ x: point.x + size.x, y: point.y + size.y });
    return true;
  };
})(window.PDFStudio);
