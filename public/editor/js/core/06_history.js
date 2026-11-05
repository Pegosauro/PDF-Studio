/* ==========================================================
   core/06_history.js
   Undo / storico
   ========================================================== */

(function (App) {
  App.cloneAnnotation = function cloneAnnotation(annotation) {
    if (!annotation) return annotation;

    if (typeof structuredClone === "function") {
      return structuredClone(annotation);
    }

    return JSON.parse(JSON.stringify(annotation));
  };

  App.clonePage = function clonePage(pageInfo) {
    return {
      ...pageInfo,
      crop: pageInfo.crop ? { ...pageInfo.crop } : null,
      draftCrop: pageInfo.draftCrop ? { ...pageInfo.draftCrop } : null,
      annotations: (pageInfo.annotations || []).map(App.cloneAnnotation),
      nativePdfObjects: Array.isArray(pageInfo.nativePdfObjects)
        ? pageInfo.nativePdfObjects.map(App.cloneAnnotation)
        : undefined,
      nativePdfCommentEdits: pageInfo.nativePdfCommentEdits
        ? App.cloneAnnotation(pageInfo.nativePdfCommentEdits)
        : {},
      nativePdfObjectLookup: null,
      nativePdfObjectSpatialIndex: null,
      nativePdfObjectSpatialIndexPromise: null,
      nativePdfObjectsAnalysisPromise: null,
      thumbRenderedVersion: -1
    };
  };

  /* Cattura lo stato corrente come snapshot (senza inserirlo in alcuna pila). */
  App.captureSnapshot = function captureSnapshot(label, options = {}) {
    const pageId = options.pageOnly ? App.getCurrentPage()?.id : options.pageId;
    const page = pageId ? App.state.pages.find(item => item.id === pageId) : null;
    return {
      label,
      pageId: page?.id || null,
      selectedPageIndex: App.state.selectedPageIndex,
      selectedPageIndexes: [...App.state.selectedPageIndexes],
      lastPageSelectionIndex: App.state.lastPageSelectionIndex,
      selectedAnnId: App.state.selectedAnnId,
      selectedAnnIds: [...(App.state.selectedAnnIds || [])],
      selectedNativePdfObjectId: App.state.selectedNativePdfObjectId || null,
      selectedNativePdfObjectIds: [...(App.state.selectedNativePdfObjectIds || [])],
      pages: page ? [App.clonePage(page)] : App.state.pages.map(App.clonePage)
    };
  };

  /* Applica uno snapshot allo stato. Non tocca le pile annulla/ripeti. */
  App.restoreSnapshot = function restoreSnapshot(snapshot) {
    if (snapshot.pageId) {
      const index = App.state.pages.findIndex(page => page.id === snapshot.pageId);
      if (index >= 0) App.state.pages[index] = App.clonePage(snapshot.pages[0]);
    } else {
      App.state.pages = snapshot.pages.map(App.clonePage);
    }
    App.state.selectedPageIndex = App.clamp(
      snapshot.selectedPageIndex,
      0,
      Math.max(0, App.state.pages.length - 1)
    );
    App.state.selectedPageIndexes = snapshot.selectedPageIndexes || [];
    App.state.lastPageSelectionIndex = snapshot.lastPageSelectionIndex ?? App.state.selectedPageIndex;
    App.state.pagePreviewSelectionActive = false;
    App.state.selectedAnnId = snapshot.selectedAnnId;
    App.state.selectedAnnIds = snapshot.selectedAnnIds || (snapshot.selectedAnnId ? [snapshot.selectedAnnId] : []);
    App.state.selectedNativePdfObjectId = snapshot.selectedNativePdfObjectId || null;
    App.state.selectedNativePdfObjectIds = Array.isArray(snapshot.selectedNativePdfObjectIds)
      ? [...snapshot.selectedNativePdfObjectIds]
      : (snapshot.selectedNativePdfObjectId ? [snapshot.selectedNativePdfObjectId] : []);
    App.state.firstPoint = null;
    App.normalizeAppState?.({ silent: true });

    App.state.pages.forEach(page => {
      if (snapshot.pageId && page.id !== snapshot.pageId) return;
      page.thumbVersion = (page.thumbVersion || 0) + 1;
      page.thumbRenderedVersion = -1;
    });

    if (!App.state.pages.length) {
      App.state.selectedPageIndex = -1;
    }

    if (App.getCurrentPage()) {
      App.state.fitZoom = App.getFitZoom();
      App.state.zoom = App.state.fitZoom;
    }
    const selected = App.selectedAnnotation?.();
    if (selected) App.loadAnnotationProps?.(selected);
    else App.updateInspectorVisibility?.();
  };

  App.pushHistory = function pushHistory(label, options = {}) {
    if (options.pageOnly) App.cleanPageForRuntime?.(App.getCurrentPage());
    else App.normalizeAppState?.({ silent: true });
    App.markDocumentDirty?.(label || "modifica");
    App.state.history.push(App.captureSnapshot(label, options));

    // Una nuova modifica invalida il percorso di "ripeti" in avanti.
    App.state.redoStack = [];

    App.trimHistory?.(36);

    App.updateUndoButton();
  };

  App.undoLast = async function undoLast() {
    App.finishActiveTextEdit?.();
    App.state.liveInspectorEditing = false;
    const snapshot = App.state.history.pop();
    if (!snapshot) return;

    // Salva lo stato attuale così il "ripeti" sa dove tornare.
    if (!Array.isArray(App.state.redoStack)) App.state.redoStack = [];
    App.state.redoStack.push(App.captureSnapshot(snapshot.label, { pageId: snapshot.pageId }));

    App.restoreSnapshot(snapshot);
    App.markDocumentDirty?.(snapshot.label || "annulla");
    App.updateUndoButton();

    await App.refreshAll();
    App.setStatus(`Annullato: ${snapshot.label}`);
  };

  App.redoLast = async function redoLast() {
    App.finishActiveTextEdit?.();
    App.state.liveInspectorEditing = false;
    if (!Array.isArray(App.state.redoStack)) App.state.redoStack = [];
    const snapshot = App.state.redoStack.pop();
    if (!snapshot) return;

    // Rimette lo stato attuale nella pila annulla così l'undo resta a catena.
    // Push diretto: NON uso pushHistory, che azzererebbe il redoStack.
    App.state.history.push(App.captureSnapshot(snapshot.label, { pageId: snapshot.pageId }));
    App.markDocumentDirty?.(snapshot.label || "modifica");

    App.restoreSnapshot(snapshot);
    App.updateUndoButton();

    await App.refreshAll();
    App.setStatus(`Ripetuto: ${snapshot.label}`);
  };

  App.updateUndoButton = function updateUndoButton() {
    if (App.els.undoBtn) {
      App.els.undoBtn.disabled = App.state.history.length === 0;
    }
    if (App.els.redoBtn) {
      App.els.redoBtn.disabled = !Array.isArray(App.state.redoStack) || App.state.redoStack.length === 0;
    }
  };

  App.markPageDirty = function markPageDirty(index = App.state.selectedPageIndex, options = {}) {
    const pageInfo = App.state.pages[index];
    if (!pageInfo) return;

    pageInfo.thumbVersion = (pageInfo.thumbVersion || 0) + 1;

    if (options.backup !== false) {
      App.requestImmediateLocalBackup?.(options.reason || "pagina modificata");
    }
  };
})(window.PDFStudio);
