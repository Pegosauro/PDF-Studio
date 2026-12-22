/* ==========================================================
   documents/00_document_manager.js
   Sessioni multi-documento e barra schede compatta
   ========================================================== */

(function (App) {
  const UNTITLED_NAME = "Documento senza titolo";

  App.documents = {
    items: new Map(),
    order: [],
    activeId: null,
    initialized: false,
    switchPromise: Promise.resolve(),
    loadingDocumentId: null,
    recoverableRecords: [],
    recoveryIndex: null,
    tabDragPending: null,
    tabDrag: null,
    tabDragSuppressClick: false,
    contextMenuSourceId: null,
    shared: {
      library: null,
      clipboard: null,
      lastUsedTool: "text",
      sidebarMode: null,
      thumbnailsExpanded: false
    }
  };

  App.normalizeDocumentName = function normalizeDocumentName(name = "") {
    const clean = String(name || "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
    return clean || UNTITLED_NAME;
  };

  App.getActiveDocument = function getActiveDocument() {
    return App.documents.items.get(App.documents.activeId) || null;
  };

  App.getOpenDocuments = function getOpenDocuments() {
    return App.documents.order
      .map(id => App.documents.items.get(id))
      .filter(Boolean);
  };

  App.hasOpenDocuments = function hasOpenDocuments() {
    return App.documents.order.length > 0;
  };

  App.syncSharedDocumentState = function syncSharedDocumentState(sourceState = App.state) {
    if (!sourceState) return;
    if (sourceState.library) App.documents.shared.library = sourceState.library;
    App.documents.shared.clipboard = sourceState.clipboard || App.documents.shared.clipboard || null;
    App.documents.shared.lastUsedTool = sourceState.lastUsedTool || App.documents.shared.lastUsedTool || "text";
    App.documents.shared.thumbnailsExpanded = !!sourceState.thumbnailsExpanded;
    App.documents.shared.sidebarMode = sourceState.sidebarMode || "thumbs";
  };

  App.applySharedDocumentState = function applySharedDocumentState(targetState) {
    if (!targetState) return;
    if (!App.documents.shared.library) App.documents.shared.library = { symbols: [], texts: [] };
    targetState.library = App.documents.shared.library;
    targetState.clipboard = App.documents.shared.clipboard;
    targetState.lastUsedTool = App.documents.shared.lastUsedTool || targetState.lastUsedTool || "text";
    targetState.thumbnailsExpanded = !!App.documents.shared.thumbnailsExpanded;
    targetState.sidebarMode = App.documents.shared.sidebarMode || targetState.sidebarMode || "thumbs";
  };

  App.createFreshDocumentState = function createFreshDocumentState() {
    return App.createDocumentState?.({
      library: App.documents.shared.library || App.state?.library,
      clipboard: App.documents.shared.clipboard,
      lastUsedTool: App.documents.shared.lastUsedTool,
      thumbnailsExpanded: App.documents.shared.thumbnailsExpanded
    }) || { pages: [], selectedPageIndex: -1, history: [], redoStack: [], thumbMap: new Map() };
  };

  App.createDocumentSession = async function createDocumentSession(options = {}) {
    App.syncSharedDocumentState?.();

    let id = String(options.id || `doc_${App.uid?.() || Date.now()}`);
    while (App.documents.items.has(id)) id = `doc_${App.uid?.() || `${Date.now()}_${Math.random()}`}`;

    const state = options.state || App.createFreshDocumentState();
    App.applySharedDocumentState?.(state);

    const documentSession = {
      id,
      name: App.normalizeDocumentName(options.name),
      kind: options.kind || "pdf",
      state,
      createdAt: options.createdAt || new Date().toISOString(),
      lastActiveAt: options.lastActiveAt || new Date().toISOString(),
      scroll: {
        thumbsTop: 0,
        thumbsLeft: 0,
        stageTop: 0,
        stageLeft: 0,
        ...(options.scroll || {})
      }
    };

    App.documents.items.set(id, documentSession);
    App.documents.order.push(id);
    App.renderDocumentTabs?.();
    App.writeWorkspaceBackupIndex?.({ silent: true });

    if (options.activate !== false) {
      const activated = await App.activateDocumentSession(id, {
        refresh: options.refresh !== false,
        savePrevious: options.savePrevious !== false,
        force: true
      });
      if (!activated) {
        App.documents.items.delete(id);
        App.documents.order = App.documents.order.filter(documentId => documentId !== id);
        App.renderDocumentTabs?.();
        return null;
      }
    }

    return documentSession;
  };

  App.ensureActiveDocumentSession = function ensureActiveDocumentSession(options = {}) {
    const active = App.getActiveDocument?.();
    if (active) return active;
    if (!options.force && !App.state?.pages?.length) return null;

    App.syncSharedDocumentState?.();
    const id = `doc_${App.uid?.() || Date.now()}`;
    const documentSession = {
      id,
      name: App.normalizeDocumentName(options.name || App.state?.pages?.[0]?.sourceName),
      kind: options.kind || "document",
      state: App.state,
      createdAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
      scroll: { thumbsTop: 0, thumbsLeft: 0, stageTop: 0, stageLeft: 0 }
    };

    App.documents.items.set(id, documentSession);
    App.documents.order.push(id);
    App.documents.activeId = id;
    App.renderDocumentTabs?.();
    App.updateDocumentWindowTitle?.();
    App.writeWorkspaceBackupIndex?.({ silent: true });
    return documentSession;
  };

  App.captureActiveDocumentUiState = function captureActiveDocumentUiState() {
    const active = App.getActiveDocument?.();
    if (!active) return null;

    active.state = App.state;
    active.lastActiveAt = new Date().toISOString();
    active.scroll = {
      thumbsTop: App.els.thumbs?.scrollTop || 0,
      thumbsLeft: App.els.thumbs?.scrollLeft || 0,
      stageTop: App.els.stageWrap?.scrollTop || 0,
      stageLeft: App.els.stageWrap?.scrollLeft || 0
    };
    App.syncSharedDocumentState?.(active.state);
    return active;
  };

  App.cancelDocumentRenderActivity = function cancelDocumentRenderActivity(state = App.state) {
    if (!state) return;

    App.cancelWheelZoom?.(state);
    state.renderToken = Number(state.renderToken || 0) + 1;
    state.textLayerToken = Number(state.textLayerToken || 0) + 1;

    if (state.renderTask) {
      try { state.renderTask.cancel?.(); } catch {}
      state.renderTask = null;
    }
    if (state.overlayRenderFrame) {
      cancelAnimationFrame(state.overlayRenderFrame);
      state.overlayRenderFrame = null;
    }
    if (state.thumbAutoScrollRAF) {
      cancelAnimationFrame(state.thumbAutoScrollRAF);
      state.thumbAutoScrollRAF = null;
    }

    clearTimeout(state.liveStatusTimer);
    clearTimeout(state.liveInspectorTimer);
    clearTimeout(state.liveInspectorThumbTimer);
    state.liveInspectorEditing = false;
    if (state.contentRenderFrame) cancelAnimationFrame(state.contentRenderFrame);
    state.contentRenderFrame = null;
    state.contentRenderAnnotations?.clear();
    clearTimeout(state.thumbRenderScheduleTimer);
    state.overlayRenderQueued = false;
    state.drag = null;
    state.thumbDrag = null;
    state.thumbDragPending = null;
    state.spacePanActive = false;
    state.spacePanDragging = false;

    if (App.performance?.thumbRenderQueue) App.performance.thumbRenderQueue.length = 0;
    App.resetPdfSearch?.({ close: true, clearQuery: true, clearCache: false });
    App.clearNativePdfTextSelection?.();
    App.hideObjectContextMenu?.();
    App.hidePageContextMenu?.();
    App.hideGlobalContextMenu?.();
  };

  App.hibernateDocumentSession = function hibernateDocumentSession(documentSession) {
    const state = documentSession?.state;
    if (!state) return;

    state.thumbMap?.forEach?.(item => item?.wrapper?.remove?.());
    const shouldTrimHeavyCaches = !!state.isLargePdf || App.documents.order.length > 3;
    if (!shouldTrimHeavyCaches) return;

    App.releaseThumbPixels?.(state);
    state.thumbMap?.clear?.();
    for (const page of state.pages || []) page.thumbRenderedVersion = -1;
    App.clearPdfCacheForPages?.(state.pages || []);
  };

  App.restoreDocumentScroll = function restoreDocumentScroll(documentSession) {
    requestAnimationFrame(() => {
      if (App.getActiveDocument?.()?.id !== documentSession?.id) return;
      if (App.els.thumbs) {
        App.els.thumbs.scrollTop = documentSession.scroll?.thumbsTop || 0;
        App.els.thumbs.scrollLeft = documentSession.scroll?.thumbsLeft || 0;
      }
      if (App.els.stageWrap) {
        App.els.stageWrap.scrollTop = documentSession.scroll?.stageTop || 0;
        App.els.stageWrap.scrollLeft = documentSession.scroll?.stageLeft || 0;
      }
      App.ensureSelectedThumbVisible?.({ behavior: "auto" });
    });
  };

  App.performDocumentActivation = async function performDocumentActivation(id, options = {}) {
    const target = App.documents.items.get(id);
    if (!target) return false;
    if (App.documents.combining && !options.fromCombine) return false;

    const previous = App.getActiveDocument?.();
    if (App.documents.loadingDocumentId && target.id !== App.documents.loadingDocumentId) {
      App.showToast?.("Attendi il completamento dell’apertura del file", "warning");
      return false;
    }
    if (previous?.id !== target.id && (previous?.state?.isExporting || previous?.state?.isSavingProject)) {
      App.showToast?.("Attendi la fine del salvataggio o dell’esportazione prima di cambiare documento", "warning");
      return false;
    }
    if (previous?.id === target.id && !options.force) {
      App.updateDocumentTabs?.();
      return true;
    }

    if (previous && previous.id !== target.id) {
      App.finishActiveTextEdit?.();
      App.captureActiveDocumentUiState?.();
      if (options.savePrevious !== false && previous.state?.pages?.length) {
        // Capture the previous document after the new page gets a chance to paint.
        const savePrevious = () => {
          if (App.documents.items.get(previous.id) === previous) App.saveDocumentBackup?.(previous, { silent: true, reason: "cambio documento" });
        };
        if (window.requestIdleCallback) window.requestIdleCallback(savePrevious, { timeout: 1500 });
        else setTimeout(savePrevious, 0);
      }
      App.cancelDocumentRenderActivity?.(previous.state);
      App.hibernateDocumentSession?.(previous);
    }

    App.els.thumbs?.replaceChildren();
    App.els.overlay?.replaceChildren();
    App.els.pdfTextLayer?.replaceChildren();

    App.documents.activeId = target.id;
    App.state = target.state;
    App.schedulePdfAutosave?.();
    App.applySharedDocumentState?.(App.state);
    App.els.outlineTree?.replaceChildren();
    App.hideOutlineContextMenu?.();
    void App.setSidebarMode?.(App.state.sidebarMode || "thumbs", { save: false });
    App.setDocumentTextFont?.(App.state.defaultTextFont || App.getBaseTextFont?.());
    target.lastActiveAt = new Date().toISOString();

    document.body.classList.toggle("large-pdf-mode", !!App.state.isLargePdf);
    App.updateDocumentTabs?.();
    App.updateDocumentWindowTitle?.();
    App.updateExpandedThumbnailsUi?.();
    App.updateUndoButton?.();
    App.setTool?.(App.state.tool || "select");

    if (options.refresh !== false) {
      if (App.getCurrentPage?.()) {
        App.state.fitZoom = App.getFitZoom?.() || App.state.fitZoom || 1;
        if (!Number.isFinite(App.state.zoom) || App.state.zoom <= 0) App.state.zoom = App.state.fitZoom;
      }
      await App.refreshAll?.();
      App.updateInspectorVisibility?.();
      App.restoreDocumentScroll?.(target);
    }

    App.writeWorkspaceBackupIndex?.({ silent: true });
    return true;
  };

  App.activateDocumentSession = function activateDocumentSession(id, options = {}) {
    App.documents.switchPromise = App.documents.switchPromise
      .catch(() => {})
      .then(() => App.performDocumentActivation(id, options));
    return App.documents.switchPromise;
  };

  App.updateActiveDocumentName = function updateActiveDocumentName(name, kind = null) {
    const active = App.getActiveDocument?.() || App.ensureActiveDocumentSession?.({ force: true, name, kind });
    if (!active) return;
    active.name = App.normalizeDocumentName(name || active.name);
    if (kind) active.kind = kind;
    App.updateDocumentTabs?.();
    App.updateDocumentWindowTitle?.();
    App.writeWorkspaceBackupIndex?.({ silent: true });
  };

  App.updateDocumentWindowTitle = function updateDocumentWindowTitle() {
    const active = App.getActiveDocument?.();
    document.title = active ? `${active.name} · PDF Studio` : "PDF Studio";
  };

  App.getDocumentFileIcon = function getDocumentFileIcon(kind = "") {
    const image = kind === "image";
    return image
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m5 18 5-5 3 3 2-2 4 4"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/></svg>';
  };

  App.reorderDocumentSession = function reorderDocumentSession(id, targetIndex, options = {}) {
    const from = App.documents.order.indexOf(id);
    if (from < 0 || App.documents.order.length < 2) return false;

    const safeTarget = App.clamp?.(Number(targetIndex), 0, App.documents.order.length - 1)
      ?? Math.max(0, Math.min(App.documents.order.length - 1, Number(targetIndex)));
    if (!Number.isFinite(safeTarget) || from === safeTarget) return false;

    const nextOrder = [...App.documents.order];
    nextOrder.splice(from, 1);
    nextOrder.splice(safeTarget, 0, id);
    App.documents.order = nextOrder;
    App.renderDocumentTabs?.();
    App.writeWorkspaceBackupIndex?.({ silent: true });

    if (options.focus !== false) {
      requestAnimationFrame(() => document.getElementById(`documentTab_${id}`)?.focus());
    }
    if (options.announce !== false) {
      App.setStatus?.(`Scheda spostata in posizione ${safeTarget + 1}`);
      App.showToast?.("Ordine delle schede aggiornato", "info");
    }
    return true;
  };

  App.getDocumentTabPreviewCanvas = function getDocumentTabPreviewCanvas(documentSession) {
    const state = documentSession?.state;
    const page = state?.pages?.[Math.max(0, state.selectedPageIndex || 0)] || state?.pages?.[0];
    const sourceCanvas = page ? state?.thumbMap?.get?.(page.id)?.canvas : null;
    if (!sourceCanvas?.width || !sourceCanvas?.height) return null;

    const canvas = document.createElement("canvas");
    canvas.className = "document-move-preview-canvas";
    canvas.width = 42;
    canvas.height = 54;
    const context = canvas.getContext("2d");
    if (!context) return null;

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const scale = Math.min(canvas.width / sourceCanvas.width, canvas.height / sourceCanvas.height);
    const width = Math.max(1, Math.round(sourceCanvas.width * scale));
    const height = Math.max(1, Math.round(sourceCanvas.height * scale));
    try {
      context.drawImage(sourceCanvas, Math.round((canvas.width - width) / 2), Math.round((canvas.height - height) / 2), width, height);
      return canvas;
    } catch {
      return null;
    }
  };

  App.createDocumentTabContextMenu = function createDocumentTabContextMenu() {
    if (document.getElementById("documentTabContextMenu")) return;

    const menu = document.createElement("div");
    menu.id = "documentTabContextMenu";
    menu.className = "document-tab-context-menu hidden";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Azioni documento");
    menu.innerHTML = `
      <div class="document-tab-context-head">
        <span>Documento</span>
        <strong data-document-context-name></strong>
      </div>
      <button type="button" class="document-tab-context-action" data-document-menu-action="move" role="menuitem" aria-haspopup="menu" aria-expanded="false">
        <span class="document-tab-context-action-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M4 7h7l2 2h7v10H4z"/><path d="m10 12 2 2 2-2M12 14V8"/></svg>
        </span>
        <span>Sposta in…</span>
        <span class="document-tab-context-chevron" aria-hidden="true">›</span>
      </button>
      <div class="document-move-targets hidden" data-document-move-targets role="menu" aria-label="Documenti di destinazione"></div>
    `;
    document.body.appendChild(menu);

    menu.addEventListener("click", async event => {
      const actionButton = event.target.closest?.("[data-document-menu-action='move']");
      if (actionButton) {
        event.preventDefault();
        event.stopPropagation();
        const targets = menu.querySelector("[data-document-move-targets]");
        const willOpen = targets?.classList.contains("hidden");
        targets?.classList.toggle("hidden", !willOpen);
        actionButton.setAttribute("aria-expanded", willOpen ? "true" : "false");
        if (willOpen) {
          App.positionDocumentTabContextMenu?.(menu, Number(menu.dataset.anchorX), Number(menu.dataset.anchorY));
          targets?.querySelector("button:not(:disabled)")?.focus();
        }
        return;
      }

      const targetButton = event.target.closest?.("[data-document-move-target]");
      if (!targetButton) return;
      event.preventDefault();
      event.stopPropagation();
      const sourceId = App.documents.contextMenuSourceId;
      const targetId = targetButton.dataset.documentMoveTarget;
      App.hideDocumentTabContextMenu?.();
      await App.requestMoveDocumentIntoDocument?.(sourceId, targetId);
    });

    menu.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        const sourceId = App.documents.contextMenuSourceId;
        App.hideDocumentTabContextMenu?.();
        document.getElementById(`documentTab_${sourceId}`)?.focus();
      }
    });

    document.addEventListener("pointerdown", event => {
      if (!menu.contains(event.target)) App.hideDocumentTabContextMenu?.();
    }, true);
    window.addEventListener("blur", App.hideDocumentTabContextMenu);
    window.addEventListener("resize", App.hideDocumentTabContextMenu);
  };

  App.populateDocumentMoveTargets = function populateDocumentMoveTargets(sourceId) {
    const menu = document.getElementById("documentTabContextMenu");
    const container = menu?.querySelector("[data-document-move-targets]");
    if (!container) return 0;

    const targets = (App.getOpenDocuments?.() || []).filter(documentSession => documentSession.id !== sourceId);
    container.replaceChildren();

    for (const documentSession of targets) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "document-move-target";
      button.dataset.documentMoveTarget = documentSession.id;
      button.setAttribute("role", "menuitem");

      const preview = document.createElement("span");
      preview.className = "document-move-preview";
      const previewCanvas = App.getDocumentTabPreviewCanvas?.(documentSession);
      if (previewCanvas) preview.appendChild(previewCanvas);
      else preview.innerHTML = App.getDocumentFileIcon?.(documentSession.kind) || "";

      const text = document.createElement("span");
      text.className = "document-move-target-text";
      const name = document.createElement("strong");
      name.textContent = documentSession.name;
      const meta = document.createElement("small");
      const pageCount = documentSession.state?.pages?.length || 0;
      meta.textContent = pageCount === 1 ? "1 pagina" : `${pageCount} pagine`;
      text.append(name, meta);

      const arrow = document.createElement("span");
      arrow.className = "document-move-target-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "→";
      button.append(preview, text, arrow);
      container.appendChild(button);
    }
    return targets.length;
  };

  App.positionDocumentTabContextMenu = function positionDocumentTabContextMenu(menu, anchorX, anchorY) {
    if (!menu) return;
    const margin = 8;
    const rect = menu.getBoundingClientRect();
    const left = Math.max(margin, Math.min(anchorX, window.innerWidth - rect.width - margin));
    const top = Math.max(margin, Math.min(anchorY, window.innerHeight - rect.height - margin));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  };

  App.showDocumentTabContextMenu = function showDocumentTabContextMenu(event, sourceId) {
    if (!App.documents.items.has(sourceId)) return;
    event?.preventDefault?.();
    event?.stopPropagation?.();
    App.createDocumentTabContextMenu?.();

    const menu = document.getElementById("documentTabContextMenu");
    if (!menu) return;
    App.documents.contextMenuSourceId = sourceId;
    menu.querySelector("[data-document-context-name]").textContent = App.documents.items.get(sourceId)?.name || "Documento";
    const targetCount = App.populateDocumentMoveTargets?.(sourceId) || 0;
    const moveButton = menu.querySelector("[data-document-menu-action='move']");
    const targets = menu.querySelector("[data-document-move-targets]");
    moveButton.disabled = targetCount === 0;
    moveButton.setAttribute("aria-expanded", "false");
    targets?.classList.add("hidden");

    const tabRect = document.getElementById(`documentTab_${sourceId}`)?.getBoundingClientRect?.();
    const anchorX = Number.isFinite(event?.clientX) && event.clientX > 0 ? event.clientX : (tabRect?.left || 8) + 12;
    const anchorY = Number.isFinite(event?.clientY) && event.clientY > 0 ? event.clientY : (tabRect?.bottom || 8) + 4;
    menu.dataset.anchorX = String(anchorX);
    menu.dataset.anchorY = String(anchorY);
    menu.classList.remove("hidden");
    App.positionDocumentTabContextMenu?.(menu, anchorX, anchorY);
    moveButton.focus();
  };

  App.hideDocumentTabContextMenu = function hideDocumentTabContextMenu() {
    document.getElementById("documentTabContextMenu")?.classList.add("hidden");
  };

  App.requestMoveDocumentIntoDocument = async function requestMoveDocumentIntoDocument(sourceId, targetId) {
    const source = App.documents.items.get(sourceId);
    const target = App.documents.items.get(targetId);
    if (!source || !target || source.id === target.id) return false;

    const pageCount = source.state?.pages?.length || 0;
    const confirmed = App.showCustomConfirm
      ? await App.showCustomConfirm(
          `Spostare ${pageCount === 1 ? "1 pagina" : `${pageCount} pagine`} di “${source.name}” in “${target.name}”?`,
          {
            title: "Sposta documento",
            detail: `Le pagine verranno aggiunte in fondo a “${target.name}” e la scheda “${source.name}” verrà chiusa.`,
            confirmText: "Sposta documento",
            cancelText: "Annulla",
            type: "warning"
          }
        )
      : true;
    if (!confirmed) return false;
    return App.moveDocumentIntoDocument?.(sourceId, targetId);
  };

  App.moveDocumentIntoDocument = async function moveDocumentIntoDocument(sourceId, targetId) {
    const source = App.documents.items.get(sourceId);
    const target = App.documents.items.get(targetId);
    if (!source || !target || source.id === target.id) return false;
    if (App.documents.loadingDocumentId || source.state?.isExporting || source.state?.isSavingProject || target.state?.isExporting || target.state?.isSavingProject) {
      App.showToast?.("Attendi la fine dell’operazione in corso", "warning");
      return false;
    }

    const sourcePages = Array.isArray(source.state?.pages) ? source.state.pages : [];
    if (!sourcePages.length) {
      App.showToast?.("Il documento da spostare non contiene pagine", "warning");
      return false;
    }

    App.setStatus?.(`Spostamento di “${source.name}”...`);
    await new Promise(resolve => requestAnimationFrame(resolve));
    if (App.documents.activeId !== targetId) {
      const activated = await App.activateDocumentSession?.(targetId, { force: true, savePrevious: true });
      if (!activated || App.documents.activeId !== targetId) return false;
    }

    const insertIndex = target.state.pages.length;
    App.pushHistory?.("spostamento documento");
    const existingIds = new Set(target.state.pages.map(page => page.id));
    const movedPages = sourcePages.map(page => {
      const moved = App.clonePage ? App.clonePage(page) : { ...page };
      if (!moved.id || existingIds.has(moved.id)) moved.id = App.uid?.() || `${Date.now()}_${Math.random()}`;
      existingIds.add(moved.id);
      moved.thumbVersion = (moved.thumbVersion || 0) + 1;
      moved.thumbRenderedVersion = -1;
      return moved;
    });

    target.state.pages.push(...movedPages);
    App.markOutlineDirty?.(target.state);
    App.setSinglePageSelection?.(insertIndex);
    App.updateLargePdfMode?.();

    const removed = await App.removeDocumentSession?.(sourceId);
    if (!removed) return false;

    await App.refreshAll?.({ fitPage: true });
    if (App.state.sidebarMode === "outline") await App.renderPdfOutline?.();
    App.ensureSelectedThumbVisible?.({ behavior: "smooth", force: true });
    App.requestImmediateLocalBackup?.("spostamento documento");
    App.writeWorkspaceBackupIndex?.({ silent: true });
    App.setStatus?.(`${source.name} spostato in fondo a ${target.name}`);
    App.showToast?.(`${movedPages.length === 1 ? "1 pagina spostata" : `${movedPages.length} pagine spostate`} in “${target.name}”`, "info");
    return true;
  };

  App.renderDocumentTabs = function renderDocumentTabs() {
    App.updateSaveControls?.();
    const list = App.els.documentTabsList;
    const bar = App.els.documentTabsBar;
    if (!list || !bar) return;

    const documents = App.getOpenDocuments?.() || [];
    list.replaceChildren();

    for (const documentSession of documents) {
      const wrapper = document.createElement("div");
      wrapper.className = "document-tab-wrap";
      wrapper.dataset.documentId = documentSession.id;

      const tab = document.createElement("button");
      const active = documentSession.id === App.documents.activeId;
      tab.type = "button";
      tab.className = "document-tab";
      tab.dataset.documentAction = "activate";
      tab.dataset.documentId = documentSession.id;
      tab.id = `documentTab_${documentSession.id}`;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", active ? "true" : "false");
      tab.setAttribute("aria-controls", "mainWorkspace");
      tab.tabIndex = active || (!App.documents.activeId && documents[0]?.id === documentSession.id) ? 0 : -1;
      tab.title = documentSession.name;

      const icon = document.createElement("span");
      icon.className = "document-tab-icon";
      icon.innerHTML = App.getDocumentFileIcon?.(documentSession.kind) || "";

      const label = document.createElement("span");
      label.className = "document-tab-label";
      label.textContent = documentSession.name;

      const dirty = document.createElement("span");
      dirty.className = "document-tab-dirty";
      dirty.textContent = "*";
      dirty.setAttribute("aria-label", "Modifiche non salvate");
      dirty.classList.toggle("hidden", !documentSession.state?.unsavedChanges);

      tab.append(icon, label, dirty);

      const select = document.createElement("input");
      select.type = "checkbox";
      select.className = "document-tab-select";
      select.dataset.documentId = documentSession.id;
      select.setAttribute("aria-label", `Seleziona per combinare ${documentSession.name}`);
      select.hidden = !App.documents.selectionMode;

      const close = document.createElement("button");
      close.type = "button";
      close.className = "document-tab-close";
      close.dataset.documentAction = "close";
      close.dataset.documentId = documentSession.id;
      close.title = `Chiudi ${documentSession.name}`;
      close.setAttribute("aria-label", `Chiudi ${documentSession.name}`);
      close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

      wrapper.classList.toggle("active", active);
      wrapper.append(select, tab, close);
      list.appendChild(wrapper);
    }

    App.updateDocumentCombineUi?.();
    App.updateDocumentRecoveryNotice?.();
  };

  App.updateDocumentTabs = function updateDocumentTabs() {
    App.updateSaveControls?.();
    const list = App.els.documentTabsList;
    const bar = App.els.documentTabsBar;
    if (!list || !bar || list.children.length !== App.documents.order.length) {
      App.renderDocumentTabs?.();
      return;
    }

    for (const id of App.documents.order) {
      const documentSession = App.documents.items.get(id);
      const wrapper = list.querySelector(`.document-tab-wrap[data-document-id="${CSS.escape(id)}"]`);
      if (!documentSession || !wrapper) {
        App.renderDocumentTabs?.();
        return;
      }

      const active = id === App.documents.activeId;
      wrapper.classList.toggle("active", active);
      const tab = wrapper.querySelector(".document-tab");
      const label = wrapper.querySelector(".document-tab-label");
      const dirty = wrapper.querySelector(".document-tab-dirty");
      const close = wrapper.querySelector(".document-tab-close");
      if (tab) {
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tab.tabIndex = active ? 0 : -1;
        tab.title = documentSession.name;
      }
      if (label) label.textContent = documentSession.name;
      dirty?.classList.toggle("hidden", !documentSession.state?.unsavedChanges);
      if (close) {
        close.title = `Chiudi ${documentSession.name}`;
        close.setAttribute("aria-label", `Chiudi ${documentSession.name}`);
      }
    }
    App.updateDocumentCombineUi?.();
    App.updateDocumentRecoveryNotice?.();
  };

  App.focusRelativeDocumentTab = function focusRelativeDocumentTab(currentId, direction) {
    const order = App.documents.order;
    if (order.length < 2) return;
    const currentIndex = Math.max(0, order.indexOf(currentId));
    const nextIndex = (currentIndex + direction + order.length) % order.length;
    const nextId = order[nextIndex];
    App.activateDocumentSession?.(nextId).then(() => {
      document.getElementById(`documentTab_${nextId}`)?.focus();
    });
  };

  App.activateRelativeDocument = function activateRelativeDocument(direction = 1) {
    const order = App.documents.order;
    if (order.length < 2) return false;
    const currentIndex = Math.max(0, order.indexOf(App.documents.activeId));
    const nextId = order[(currentIndex + direction + order.length) % order.length];
    App.activateDocumentSession?.(nextId);
    return true;
  };

  App.onDocumentTabPointerDown = function onDocumentTabPointerDown(event) {
    if (App.documents.selectionMode || App.documents.combining || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.button !== 0 || event.target.closest?.(".document-tab-close")) return;
    const wrapper = event.target.closest?.(".document-tab-wrap");
    const sourceId = wrapper?.dataset.documentId;
    if (!wrapper || !App.documents.items.has(sourceId) || App.documents.order.length < 2) return;

    App.documents.tabDragPending = {
      sourceId,
      wrapper,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY
    };
    window.addEventListener("pointermove", App.onDocumentTabPointerMove);
    window.addEventListener("pointerup", App.onDocumentTabPointerUp);
    window.addEventListener("pointercancel", App.onDocumentTabPointerUp);
  };

  App.onDocumentTabPointerMove = function onDocumentTabPointerMove(event) {
    const pending = App.documents.tabDragPending;
    if (!pending || event.pointerId !== pending.pointerId) return;
    if (!App.documents.tabDrag) {
      const distance = Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY);
      if (distance < 6) return;
      App.beginDocumentTabDrag?.(pending, event);
    }

    event.preventDefault();
    App.moveDocumentTabDragGhost?.(event);
    App.updateDocumentTabDropPosition?.(event);
    App.scrollDocumentTabsDuringDrag?.(event);
  };

  App.beginDocumentTabDrag = function beginDocumentTabDrag(pending, event) {
    const rect = pending.wrapper.getBoundingClientRect();
    const ghost = pending.wrapper.cloneNode(true);
    ghost.className = "document-tab-drag-ghost";
    ghost.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
    ghost.querySelector(".document-tab-close")?.remove();
    ghost.style.width = `${Math.round(rect.width)}px`;
    ghost.style.height = `${Math.round(rect.height)}px`;
    document.body.appendChild(ghost);

    App.documents.tabDrag = {
      sourceId: pending.sourceId,
      wrapper: pending.wrapper,
      pointerId: pending.pointerId,
      ghost,
      grabOffsetX: event.clientX - rect.left,
      top: rect.top,
      initialOrder: [...App.documents.order]
    };
    pending.wrapper.classList.add("document-tab-drag-source");
    App.els.documentTabsList?.classList.add("document-tabs-reordering");
    document.body.classList.add("document-tab-dragging");
    App.hideDocumentTabContextMenu?.();
    App.moveDocumentTabDragGhost?.(event);
  };

  App.moveDocumentTabDragGhost = function moveDocumentTabDragGhost(event) {
    const drag = App.documents.tabDrag;
    if (!drag?.ghost) return;
    const maxX = Math.max(8, window.innerWidth - drag.ghost.offsetWidth - 8);
    const x = Math.max(8, Math.min(maxX, event.clientX - drag.grabOffsetX));
    drag.ghost.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(drag.top)}px, 0) rotate(-1deg) scale(1.02)`;
  };

  App.animateDocumentTabReflow = function animateDocumentTabReflow(previousRects) {
    if (App.getSetting?.("reduceEffects") || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    for (const wrapper of App.els.documentTabsList?.querySelectorAll?.(".document-tab-wrap") || []) {
      if (wrapper === App.documents.tabDrag?.wrapper || typeof wrapper.animate !== "function") continue;
      const previous = previousRects.get(wrapper);
      const current = wrapper.getBoundingClientRect();
      const deltaX = previous ? previous.left - current.left : 0;
      if (Math.abs(deltaX) < 1) continue;
      wrapper.getAnimations?.().forEach(animation => animation.cancel());
      wrapper.animate(
        [{ transform: `translateX(${deltaX}px)` }, { transform: "translateX(0)" }],
        { duration: 190, easing: "cubic-bezier(.2,.8,.2,1)" }
      );
    }
  };

  App.updateDocumentTabDropPosition = function updateDocumentTabDropPosition(event) {
    const drag = App.documents.tabDrag;
    const list = App.els.documentTabsList;
    if (!drag?.wrapper || !list) return;

    const siblings = Array.from(list.querySelectorAll(".document-tab-wrap")).filter(node => node !== drag.wrapper);
    const before = siblings.find(node => {
      const rect = node.getBoundingClientRect();
      return event.clientX < rect.left + rect.width / 2;
    }) || null;
    if (before === drag.wrapper.nextElementSibling || (!before && drag.wrapper === list.lastElementChild)) return;

    const previousRects = new Map(Array.from(list.children).map(node => [node, node.getBoundingClientRect()]));
    list.insertBefore(drag.wrapper, before);
    App.animateDocumentTabReflow?.(previousRects);
  };

  App.scrollDocumentTabsDuringDrag = function scrollDocumentTabsDuringDrag(event) {
    const list = App.els.documentTabsList;
    if (!list) return;
    const rect = list.getBoundingClientRect();
    const margin = Math.min(52, rect.width * 0.18);
    if (event.clientX < rect.left + margin) {
      list.scrollLeft -= Math.ceil((rect.left + margin - event.clientX) / 4);
    } else if (event.clientX > rect.right - margin) {
      list.scrollLeft += Math.ceil((event.clientX - (rect.right - margin)) / 4);
    }
  };

  App.onDocumentTabPointerUp = function onDocumentTabPointerUp(event) {
    const pending = App.documents.tabDragPending;
    if (pending && event.pointerId !== pending.pointerId) return;
    window.removeEventListener("pointermove", App.onDocumentTabPointerMove);
    window.removeEventListener("pointerup", App.onDocumentTabPointerUp);
    window.removeEventListener("pointercancel", App.onDocumentTabPointerUp);
    App.documents.tabDragPending = null;

    const drag = App.documents.tabDrag;
    if (!drag) return;
    App.documents.tabDragSuppressClick = true;
    setTimeout(() => { App.documents.tabDragSuppressClick = false; }, 0);

    if (event.type === "pointercancel") {
      App.documents.order = [...drag.initialOrder];
      App.cleanupDocumentTabDrag?.();
      App.renderDocumentTabs?.();
      return;
    }

    const nextOrder = Array.from(App.els.documentTabsList?.querySelectorAll?.(".document-tab-wrap") || [])
      .map(node => node.dataset.documentId)
      .filter(id => App.documents.items.has(id));
    const changed = nextOrder.length === App.documents.order.length
      && nextOrder.some((id, index) => id !== App.documents.order[index]);
    if (changed) App.documents.order = nextOrder;
    App.cleanupDocumentTabDrag?.();

    if (changed) {
      App.writeWorkspaceBackupIndex?.({ silent: true });
      App.setStatus?.("Ordine delle schede aggiornato");
      App.showToast?.("Scheda spostata", "info");
    }
  };

  App.cleanupDocumentTabDrag = function cleanupDocumentTabDrag() {
    const drag = App.documents.tabDrag;
    drag?.ghost?.remove?.();
    drag?.wrapper?.classList.remove?.("document-tab-drag-source");
    App.els.documentTabsList?.classList.remove("document-tabs-reordering");
    document.body.classList.remove("document-tab-dragging");
    App.documents.tabDrag = null;
  };

  App.bindDocumentTabEvents = function bindDocumentTabEvents() {
    if (!App.els.documentTabsBar || App.documents.initialized) return;

    App.els.documentTabsBar.addEventListener("click", async event => {
      if (App.documents.tabDragSuppressClick) return;
      const target = event.target.closest("[data-document-action]");
      const action = target?.dataset.documentAction;
      const id = target?.dataset.documentId;
      if (!action || !id) return;

      if (action === "activate" && (App.documents.selectionMode || event.ctrlKey || event.metaKey || event.shiftKey)) {
        App.toggleDocumentSelection?.(id, { range: event.shiftKey });
        return;
      }
      if (action === "activate") await App.activateDocumentSession?.(id);
      if (action === "close") await App.closeDocumentById?.(id);
    });

    App.els.documentTabsList?.addEventListener("auxclick", async event => {
      if (event.button !== 1) return;
      const tab = event.target.closest("[data-document-action='activate']");
      if (!tab?.dataset.documentId) return;
      event.preventDefault();
      await App.closeDocumentById?.(tab.dataset.documentId);
    });

    App.els.documentTabsList?.addEventListener("pointerdown", App.onDocumentTabPointerDown);
    App.els.documentTabsList?.addEventListener("contextmenu", event => {
      const tab = event.target.closest("[data-document-action='activate']");
      if (!tab?.dataset.documentId) return;
      App.showDocumentTabContextMenu?.(event, tab.dataset.documentId);
    });

    App.els.documentTabsList?.addEventListener("keydown", event => {
      if (event.key === "Escape" && App.documents.selectionMode) {
        event.preventDefault();
        App.cancelDocumentSelection?.();
        return;
      }
      const tab = event.target.closest("[role='tab']");
      if (!tab) return;
      if ((event.altKey || event.ctrlKey || event.metaKey) && event.shiftKey && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
        event.preventDefault();
        const direction = event.key === "ArrowRight" ? 1 : -1;
        const currentIndex = App.documents.order.indexOf(tab.dataset.documentId);
        App.reorderDocumentSession?.(tab.dataset.documentId, currentIndex + direction);
        return;
      }
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        App.showDocumentTabContextMenu?.(event, tab.dataset.documentId);
        return;
      }
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        App.focusRelativeDocumentTab?.(tab.dataset.documentId, event.key === "ArrowRight" ? 1 : -1);
      }
      if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        const id = event.key === "Home" ? App.documents.order[0] : App.documents.order.at(-1);
        if (id) App.activateDocumentSession?.(id).then(() => document.getElementById(`documentTab_${id}`)?.focus());
      }
    });

    App.els.documentTabsList?.addEventListener("wheel", event => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      App.els.documentTabsList.scrollLeft += event.deltaY;
      event.preventDefault();
    }, { passive: false });

    App.els.documentTabsOpenBtn?.addEventListener("click", () => App.openDocumentPicker());
    App.bindDocumentCombineEvents?.();
    App.els.documentRecoveryRestoreBtn?.addEventListener("click", () => App.restoreRecoverableDocuments?.());
    App.els.documentRecoveryDiscardBtn?.addEventListener("click", () => App.discardRecoverableDocuments?.());
    App.documents.initialized = true;
  };

  App.disposeDocumentState = function disposeDocumentState(documentSession) {
    const state = documentSession?.state;
    if (!state) return;
    if (state === App.state) App.cancelPdfAutosave?.();
    App.cancelDocumentRenderActivity?.(state);
    state.thumbMap?.forEach?.(item => item?.wrapper?.remove?.());
    App.releaseThumbPixels?.(state);
    state.thumbMap?.clear?.();
    App.clearPdfCacheForPages?.(state.pages || []);
    state.pages = [];
    state.history = [];
    state.redoStack = [];
  };

  App.removeDocumentSession = async function removeDocumentSession(id, options = {}) {
    const documentSession = App.documents.items.get(id);
    if (!documentSession) return false;

    const index = App.documents.order.indexOf(id);
    const wasActive = App.documents.activeId === id;
    const nextId = App.documents.order[index + 1] || App.documents.order[index - 1] || null;

    if (wasActive) App.captureActiveDocumentUiState?.();
    App.documents.items.delete(id);
    App.documents.order = App.documents.order.filter(documentId => documentId !== id);
    App.documents.selectedIds?.delete(id);
    if (App.documents.selectionAnchorId === id) App.documents.selectionAnchorId = null;
    if (wasActive) App.documents.activeId = null;

    App.disposeDocumentState?.(documentSession);
    if (options.keepBackup !== true) await App.clearLocalBackup?.(false, id);

    if (wasActive && nextId && App.documents.items.has(nextId)) {
      await App.activateDocumentSession(nextId, { force: true, savePrevious: false });
    } else if (wasActive) {
      App.syncSharedDocumentState?.(documentSession.state);
      App.state = App.createFreshDocumentState();
      App.applySharedDocumentState?.(App.state);
      void App.setSidebarMode?.(App.state.sidebarMode || "thumbs", { save: false });
      App.els.thumbs?.replaceChildren();
      App.els.overlay?.replaceChildren();
      App.els.pdfTextLayer?.replaceChildren();
      document.body.classList.remove("large-pdf-mode");
      App.resetPdfSearch?.({ close: true, clearQuery: true, clearCache: false });
      App.setTool?.("select");
      await App.refreshAll?.();
      App.updateInspectorVisibility?.();
      App.setStatus?.("Nessun PDF caricato");
      App.updateDocumentWindowTitle?.();
    }

    App.renderDocumentTabs?.();
    App.writeWorkspaceBackupIndex?.({ silent: true });
    return true;
  };

  App.closeDocumentById = async function closeDocumentById(id) {
    if (App.documents.combining) return false;
    if (!App.documents.items.has(id)) return false;
    if (App.documents.loadingDocumentId === id) {
      App.showToast?.("Attendi il completamento dell’apertura del file", "warning");
      return false;
    }
    if (App.documents.activeId !== id) await App.activateDocumentSession?.(id);
    return App.closeCurrentDocument?.();
  };

  App.setRecoverableDocuments = function setRecoverableDocuments(records = [], index = null) {
    App.documents.recoverableRecords = Array.isArray(records) ? records : [];
    App.documents.recoveryIndex = index || null;
    App.renderDocumentTabs?.();
  };

  App.updateDocumentRecoveryNotice = function updateDocumentRecoveryNotice() {
    const notice = App.els.documentRecoveryNotice;
    const restore = App.els.documentRecoveryRestoreBtn;
    if (!notice || !restore) return;

    const count = App.documents.recoverableRecords.length;
    notice.classList.toggle("hidden", !count);
    restore.textContent = count === 1 ? "Ripristina lavoro precedente" : `Ripristina sessione · ${count} file`;
  };

  App.restoreRecoverableDocuments = async function restoreRecoverableDocuments() {
    const records = [...App.documents.recoverableRecords];
    if (!records.length) return;

    const index = App.documents.recoveryIndex || {};
    const restoredIds = [];
    App.setStatus?.("Ripristino sessione precedente...");

    for (const record of records) {
      try {
        const state = App.deserializeLocalBackup?.(record);
        if (!state?.pages?.length) continue;

        const preferredId = record.documentId || (record.id === "current" ? null : String(record.id || "").replace(/^document:/, ""));
        const documentSession = await App.createDocumentSession({
          id: preferredId || undefined,
          name: record.documentName || record.pages?.[0]?.sourceName || "Lavoro recuperato",
          kind: record.documentKind || "recovered",
          state,
          activate: false,
          createdAt: record.createdAt,
          lastActiveAt: record.savedAt
        });
        if (documentSession) restoredIds.push(documentSession.id);

        if (record.id === "current") await App.deleteBackupRecord?.("current");
      } catch (error) {
        App.logDiagnosticError?.("Documento di backup non ripristinabile", error);
      }
    }

    App.documents.recoverableRecords = [];
    App.documents.recoveryIndex = null;
    App.renderDocumentTabs?.();

    const preferredActive = index.activeId && restoredIds.includes(index.activeId) ? index.activeId : restoredIds.at(-1);
    if (preferredActive) {
      await App.activateDocumentSession?.(preferredActive, { force: true, savePrevious: true });
      App.setStatus?.(restoredIds.length === 1 ? "Lavoro precedente ripristinato" : `${restoredIds.length} documenti ripristinati`);
      App.showToast?.(restoredIds.length === 1 ? "Lavoro ripristinato" : "Sessione ripristinata", "info");
      for (const id of restoredIds) {
        const documentSession = App.documents.items.get(id);
        if (documentSession) App.saveDocumentBackup?.(documentSession, { silent: true, reason: "sessione ripristinata" });
      }
    }

    App.writeWorkspaceBackupIndex?.({ silent: true });
  };

  App.discardRecoverableDocuments = async function discardRecoverableDocuments() {
    const records = [...App.documents.recoverableRecords];
    if (!records.length) return;
    const confirmed = await App.showCustomConfirm?.(
      records.length === 1
        ? "Eliminare definitivamente il lavoro recuperabile?"
        : `Eliminare definitivamente i ${records.length} documenti recuperabili?`,
      {
        title: "Elimina sessione precedente",
        detail: "I documenti attualmente aperti non verranno modificati.",
        confirmText: "Elimina sessione",
        cancelText: "Annulla",
        type: "warning"
      }
    );
    if (!confirmed) return;
    for (const record of records) await App.deleteBackupRecord?.(record.id);
    await App.deleteBackupRecord?.("workspace");
    App.documents.recoverableRecords = [];
    App.documents.recoveryIndex = null;
    App.renderDocumentTabs?.();
    App.setStatus?.("Sessione precedente eliminata");
    App.showToast?.("Sessione precedente eliminata", "info");
  };

  App.initializeDocumentManager = function initializeDocumentManager() {
    App.documents.shared.library = App.state.library || { symbols: [], texts: [] };
    App.documents.shared.clipboard = App.state.clipboard || null;
    App.documents.shared.lastUsedTool = App.state.lastUsedTool || "text";
    App.documents.shared.thumbnailsExpanded = !!App.state.thumbnailsExpanded;
    App.bindDocumentTabEvents?.();
    App.renderDocumentTabs?.();
    App.updateDocumentWindowTitle?.();
  };
})(window.PDFStudio);
