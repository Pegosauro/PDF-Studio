/* ==========================================================
   project/00_local_backup.js
   Backup locale automatico modifiche non salvate
   ========================================================== */

(function (App) {
  const DB_NAME = "PDFStudioLocalBackup";
  const DB_VERSION = 1;
  const STORE_NAME = "backups";
  const BACKUP_KEY = "current";
  const WORKSPACE_KEY = "workspace";
  const RELOAD_SESSION = "pdfStudio.reloadWorkspace";

  App.localBackup = {
    timer: null,
    immediateTimer: null,
    saveQueue: Promise.resolve(),
    indexQueue: Promise.resolve(),
    suspended: false,
    lastSavedAt: null,
    restorePromptOpen: false,
    sourceBase64Cache: new WeakMap(),
    lastPruneAt: 0
  };

  App.openBackupDb = function openBackupDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  };

  function notifyBackupListChange(id) {
    if (id === WORKSPACE_KEY || String(id).startsWith("reload:")) return;
    App.invalidateSettingsBackupList?.();
    try { localStorage.setItem("pdfStudio.backupListChanged", String(Date.now())); } catch {}
  }

  App.writeBackupRecord = async function writeBackupRecord(record) {
    const db = await App.openBackupDb();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => { notifyBackupListChange(record.id); resolve(); };
      tx.onerror = () => reject(tx.error);
    }).finally(() => db.close());
  };

  App.readBackupRecord = async function readBackupRecord(id = BACKUP_KEY) {
    const db = await App.openBackupDb();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).get(id);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    }).finally(() => db.close());
  };

  App.readAllBackupRecords = async function readAllBackupRecords() {
    const db = await App.openBackupDb();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    }).finally(() => db.close());
  };

  App.deleteBackupRecord = async function deleteBackupRecord(id = BACKUP_KEY) {
    const db = await App.openBackupDb();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => { notifyBackupListChange(id); resolve(); };
      tx.onerror = () => reject(tx.error);
    }).finally(() => db.close());
  };

  App.uint8ToBase64 = function uint8ToBase64(bytes) {
    let binary = "";
    const chunk = 0x8000;

    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }

    return btoa(binary);
  };

  App.base64ToUint8 = function base64ToUint8(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);

    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    return bytes;
  };

  App.serializeLocalBackup = function serializeLocalBackup(documentSession = null, stateOverride = null, options = {}) {
    const activeDocument = documentSession || App.getActiveDocument?.() || null;
    const state = stateOverride || activeDocument?.state || App.state;
    if (state === App.state) App.normalizeAppState?.({ silent: true });
    const sourceMap = new Map();
    const sources = [];

    const getSourceId = page => {
      if (page.blank || !page.sourceBytes) return null;

      if (!sourceMap.has(page.sourceBytes)) {
        const id = `src_${sources.length}`;
        sourceMap.set(page.sourceBytes, id);
        if (!options.binarySources && !App.localBackup.sourceBase64Cache.has(page.sourceBytes)) {
          App.localBackup.sourceBase64Cache.set(page.sourceBytes, App.uint8ToBase64(page.sourceBytes));
        }

        sources.push({
          id,
          name: page.sourceName || "PDF",
          data: options.binarySources ? page.sourceBytes : App.localBackup.sourceBase64Cache.get(page.sourceBytes)
        });
      }

      return sourceMap.get(page.sourceBytes);
    };

    return {
      id: activeDocument ? `document:${activeDocument.id}` : BACKUP_KEY,
      recordKind: "document",
      documentId: activeDocument?.id || null,
      documentName: activeDocument?.name || state.pages?.[0]?.sourceName || "Lavoro recuperato",
      documentKind: activeDocument?.kind || "document",
      createdAt: activeDocument?.createdAt || new Date().toISOString(),
      app: "PDF Studio",
      version: "3.19.0",
      savedAt: new Date().toISOString(),
      selectedPageIndex: state.selectedPageIndex,
      selectedAnnIds: [...(state.selectedAnnIds || [])],
      selectedNativePdfObjectId: state.selectedNativePdfObjectId || null,
      selectedNativePdfObjectIds: [...(state.selectedNativePdfObjectIds || [])],
      selectedPageIndexes: [...(state.selectedPageIndexes || [])],
      lastPageSelectionIndex: state.lastPageSelectionIndex ?? -1,
      tool: state.tool,
      defaultTextFont: state.defaultTextFont || App.getBaseTextFont?.() || "Helvetica",
      zoom: state.zoom,
      fitZoom: state.fitZoom,
      sidebarMode: state.sidebarMode || "thumbs",
      outlineOpenState: { ...(state.outlineOpenState || {}) },
      bookmarkTree: App.cloneBookmarkTree ? App.cloneBookmarkTree(state.bookmarkTree || []) : [],
      customBookmarks: (state.customBookmarks || []).map(bookmark => ({ ...bookmark })),
      unsavedChanges: !!state.unsavedChanges,
      lastCleanAt: state.lastCleanAt || null,
      sources,
      pages: state.pages.map(page => ({
        id: page.id,
        sourceId: getSourceId(page),
        pageSourceKey: page.sourceId,
        sourceName: page.sourceName,
        sourcePageIndex: page.sourcePageIndex,
        width: page.width,
        height: page.height,
        pdfRotation: page.pdfRotation || 0,
        rotation: page.rotation || 0,
        measureScale: page.measureScale,
        crop: page.crop ? { ...page.crop } : null,
        draftCrop: null,
        annotations: page.annotations.map(annotation => ({ ...annotation })),
        nativePdfObjects: Array.isArray(page.nativePdfObjects)
          ? page.nativePdfObjects.map(object => ({
            ...object,
            bboxPdf: object.bboxPdf ? { ...object.bboxPdf } : null,
            ctm: Array.isArray(object.ctm) ? [...object.ctm] : object.ctm,
            transformPdf: Array.isArray(object.transformPdf) ? [...object.transformPdf] : object.transformPdf
          }))
          : [],
        nativePdfCommentEdits: App.cloneAnnotation?.(page.nativePdfCommentEdits || {}) || { ...(page.nativePdfCommentEdits || {}) },
        nativePdfObjectsAnalyzed: !!page.nativePdfObjectsAnalyzed,
        nativePdfObjectsAnalysisVersion: Number(page.nativePdfObjectsAnalysisVersion || 0),
        nativePdfObjectWarnings: Array.isArray(page.nativePdfObjectWarnings) ? [...page.nativePdfObjectWarnings] : [],
        nativePdfObjectsTruncated: !!page.nativePdfObjectsTruncated,
        blank: !!page.blank,
        imagePage: !!page.imagePage,
        thumbVersion: 1,
        thumbRenderedVersion: -1
      }))
    };
  };

  App.deserializeLocalBackup = function deserializeLocalBackup(record) {
    if (!record || !Array.isArray(record.pages)) return null;

    const sourceMap = new Map();
    for (const source of record.sources || []) {
      sourceMap.set(source.id, typeof source.data === "string"
        ? App.base64ToUint8(source.data)
        : new Uint8Array(source.data));
    }

    const state = App.createFreshDocumentState?.() || App.createDocumentState?.() || {};
    state.pages = record.pages.map(page => {
      const annotations = (page.annotations || []).map(annotation => ({ ...annotation }));
      const imagePage = !!page.imagePage || annotations.some(ann => ann?.type === "image" && ann?.pageBackground);

      return {
        id: page.id || App.uid(),
        sourceId: page.pageSourceKey || page.sourceId,
        sourceName: page.sourceName || (imagePage ? "Immagine" : "PDF"),
        sourceBytes: (page.blank || imagePage) ? null : sourceMap.get(page.sourceId),
        sourcePageIndex: page.sourcePageIndex || 0,
        width: page.width,
        height: page.height,
        pdfRotation: page.pdfRotation || 0,
        rotation: page.rotation || 0,
        measureScale: page.measureScale,
        crop: page.crop ? { ...page.crop } : null,
        draftCrop: null,
        annotations,
        nativePdfObjects: Array.isArray(page.nativePdfObjects)
          ? page.nativePdfObjects.map(object => ({
            ...object,
            bboxPdf: object.bboxPdf ? { ...object.bboxPdf } : null,
            ctm: Array.isArray(object.ctm) ? [...object.ctm] : object.ctm,
            transformPdf: Array.isArray(object.transformPdf) ? [...object.transformPdf] : object.transformPdf
          }))
          : [],
        nativePdfCommentEdits: App.cloneAnnotation?.(page.nativePdfCommentEdits || {}) || { ...(page.nativePdfCommentEdits || {}) },
        nativePdfObjectsAnalyzed: !!page.nativePdfObjectsAnalyzed,
        nativePdfObjectsAnalysisVersion: Number(page.nativePdfObjectsAnalysisVersion || 0),
        nativePdfObjectWarnings: Array.isArray(page.nativePdfObjectWarnings) ? [...page.nativePdfObjectWarnings] : [],
        nativePdfObjectsTruncated: !!page.nativePdfObjectsTruncated,
        blank: !!page.blank || imagePage,
        imagePage,
        thumbVersion: 1,
        thumbRenderedVersion: -1
      };
    }).filter(page => page.blank || page.sourceBytes || page.imagePage);

    state.history = [];
    state.redoStack = [];
    state.thumbMap = new Map();
    state.selectedPageIndex = App.clamp(record.selectedPageIndex || 0, 0, Math.max(0, state.pages.length - 1));
    state.selectedPageIndexes = Array.isArray(record.selectedPageIndexes)
      ? record.selectedPageIndexes.filter(index => index >= 0 && index < state.pages.length)
      : [state.selectedPageIndex];
    state.lastPageSelectionIndex = record.lastPageSelectionIndex ?? state.selectedPageIndex;
    state.selectedAnnIds = Array.isArray(record.selectedAnnIds) ? [...record.selectedAnnIds] : [];
    state.selectedAnnId = state.selectedAnnIds.at(-1) || null;
    state.selectedNativePdfObjectId = record.selectedNativePdfObjectId || null;
    state.selectedNativePdfObjectIds = Array.isArray(record.selectedNativePdfObjectIds)
      ? [...record.selectedNativePdfObjectIds]
      : (record.selectedNativePdfObjectId ? [record.selectedNativePdfObjectId] : []);
    state.tool = "select";
    state.defaultTextFont = App.getFontDefinition?.(record.defaultTextFont || App.getBaseTextFont?.())?.value || "Helvetica";
    state.sidebarMode = record.sidebarMode || "thumbs";
    state.outlineOpenState = record.outlineOpenState || {};
    state.bookmarkTree = Array.isArray(record.bookmarkTree)
      ? (App.cloneBookmarkTree ? App.cloneBookmarkTree(record.bookmarkTree) : record.bookmarkTree.map(item => ({ ...item })))
      : [];
    state.customBookmarks = Array.isArray(record.customBookmarks)
      ? record.customBookmarks.map(bookmark => ({ ...bookmark }))
      : [];
    state.outlineDirty = !state.bookmarkTree.length;
    state.zoom = record.zoom || 1;
    state.fitZoom = record.fitZoom || 1;
    state.unsavedChanges = typeof record.unsavedChanges === "boolean" ? record.unsavedChanges : true;
    state.lastCleanAt = record.lastCleanAt || null;

    if (!state.selectedPageIndexes.length && state.pages.length) state.selectedPageIndexes = [state.selectedPageIndex];
    App.applySharedDocumentState?.(state);
    return state;
  };

  App.restoreLocalBackupState = async function restoreLocalBackupState(record) {
    const state = App.deserializeLocalBackup?.(record);
    if (!state) return false;

    App.localBackup.suspended = true;
    try {
      let active = App.getActiveDocument?.();
      if (!active) {
        active = await App.createDocumentSession?.({
          name: record.documentName || "Lavoro recuperato",
          kind: record.documentKind || "recovered",
          state,
          activate: false
        });
      } else {
        active.state = state;
      }

      App.state = state;
      if (active) App.documents.activeId = active.id;
      App.normalizeAppState?.({ silent: true });
      if (App.getCurrentPage()) {
        App.state.fitZoom = App.getFitZoom();
        App.state.zoom = App.state.fitZoom;
      }
      if (App.setSidebarMode) await App.setSidebarMode(App.state.sidebarMode || "thumbs");
      App.updateUndoButton?.();
      App.setTool?.("select");
      await App.refreshAll?.();
      App.updateDocumentTabs?.();
      App.setStatus?.("Backup locale ripristinato");
      App.showToast?.("Backup locale ripristinato", "info");
      return true;
    } finally {
      App.localBackup.suspended = false;
      App.scheduleLocalBackup?.();
    }
  };

  App.isDocumentBackupEligible = function isDocumentBackupEligible(documentSession = null, stateOverride = null) {
    const state = stateOverride || documentSession?.state || App.state;
    return !!state?.pages?.length && state.unsavedChanges === true;
  };

  App.scheduleLocalBackup = function scheduleLocalBackup() {
    if (App.localBackup.suspended) return;
    if (App.getSetting?.("backupEnabled") === false) return;
    if (!App.isDocumentBackupEligible?.(null, App.state)) return;

    const documentSession = App.getActiveDocument?.() || App.ensureActiveDocumentSession?.({
      force: true,
      name: App.state.pages?.[0]?.sourceName
    });

    const requestedDelay = Number(App.getSetting?.("backupDelay") || 30000);
    const delay = App.state.isLargePdf ? Math.max(requestedDelay, 60000) : requestedDelay;

    clearTimeout(App.localBackup.timer);
    App.localBackup.timer = setTimeout(() => {
      App.saveDocumentBackup?.(documentSession);
    }, delay);
  };

  App.requestImmediateLocalBackup = function requestImmediateLocalBackup(reason = "") {
    if (App.localBackup.suspended) return;
    if (App.getSetting?.("backupEnabled") === false) return;
    if (!App.isDocumentBackupEligible?.(null, App.state)) return;

    const documentSession = App.getActiveDocument?.() || App.ensureActiveDocumentSession?.({
      force: true,
      name: App.state.pages?.[0]?.sourceName
    });

    clearTimeout(App.localBackup.timer);
    clearTimeout(App.localBackup.immediateTimer);
    App.localBackup.immediateTimer = setTimeout(() => {
      App.saveDocumentBackup?.(documentSession, { silent: true, immediate: true, reason });
    }, App.state.isLargePdf ? 1800 : 1000);
  };

  App.saveDocumentBackup = function saveDocumentBackup(documentSession, options = {}) {
    if (App.localBackup.suspended) return;
    if (App.getSetting?.("backupEnabled") === false) return;
    const documentToSave = documentSession || App.getActiveDocument?.();
    const state = documentToSave?.state || App.state;
    const documentId = documentToSave?.id || null;

    if (!App.isDocumentBackupEligible?.(documentToSave, state)) {
      App.localBackup.saveQueue = App.localBackup.saveQueue
        .catch(() => {})
        .then(async () => {
          await App.deleteBackupRecord(documentId ? `document:${documentId}` : BACKUP_KEY);
          await App.writeWorkspaceBackupIndex?.({ silent: true });
          if (App.getActiveDocument?.()?.id === documentId) App.localBackup.lastSavedAt = null;
        })
        .catch(error => App.logDiagnosticError?.("Errore pulizia backup locale", error));
      return App.localBackup.saveQueue;
    }

    let record;
    try {
      if (state === App.state) App.activeTextEdit?.flush?.();
      // IndexedDB supports binary buffers: no base64 expansion on the input thread.
      record = App.serializeLocalBackup(documentToSave, state, { binarySources: true });
    } catch (error) {
      App.logDiagnosticError?.("Errore preparazione backup locale", error);
      return;
    }

    App.localBackup.saveQueue = App.localBackup.saveQueue
      .catch(() => {})
      .then(async () => {
        await App.writeBackupRecord(record);
        if (Date.now() - App.localBackup.lastPruneAt > 60000) {
          App.localBackup.lastPruneAt = Date.now();
          await App.pruneLocalBackupSessions?.();
        }
        await App.writeWorkspaceBackupIndex?.({ silent: true });
        App.localBackup.lastSavedAt = record.savedAt;
        if (!options.silent && App.getActiveDocument?.()?.id === documentToSave?.id) App.setStatus("Backup locale aggiornato");
        App.logDiagnosticInfo?.(options.reason ? `Backup locale aggiornato: ${options.reason}` : "Backup locale aggiornato");
      })
      .catch(error => App.logDiagnosticError?.("Errore salvataggio backup locale", error));

    return App.localBackup.saveQueue;
  };

  App.saveLocalBackup = function saveLocalBackup(options = {}) {
    const documentSession = App.getActiveDocument?.() || App.ensureActiveDocumentSession?.({
      force: !!App.state.pages.length,
      name: App.state.pages?.[0]?.sourceName
    });
    return App.saveDocumentBackup?.(documentSession, options);
  };

  App.writeWorkspaceBackupIndex = function writeWorkspaceBackupIndex() {
    if (!App.documents) return;
    const documentIds = App.documents.order.filter(id => {
      const documentSession = App.documents.items.get(id);
      return App.isDocumentBackupEligible?.(documentSession, documentSession?.state);
    });
    const record = {
      id: WORKSPACE_KEY,
      recordKind: "workspace",
      version: "3.19.0",
      savedAt: new Date().toISOString(),
      activeId: documentIds.includes(App.documents.activeId) ? App.documents.activeId : documentIds.at(-1) || null,
      documentIds
    };

    App.localBackup.indexQueue = App.localBackup.indexQueue
      .catch(() => {})
      .then(() => documentIds.length ? App.writeBackupRecord(record) : App.deleteBackupRecord(WORKSPACE_KEY))
      .catch(error => App.logDiagnosticError?.("Errore indice backup sessione", error));
    return App.localBackup.indexQueue;
  };

  App.pruneLocalBackupSessions = async function pruneLocalBackupSessions(maxSessions = App.getSetting?.("backupMaxSessions") || 5) {
    const limit = Math.max(1, Number(maxSessions) || 5);
    const records = (await App.readAllBackupRecords?.() || [])
      .filter(record => Array.isArray(record.pages) && record.pages.length)
      .sort((a, b) => String(b.savedAt || "").localeCompare(String(a.savedAt || "")));
    const expired = records.slice(limit);
    for (const record of expired) await App.deleteBackupRecord?.(record.id);
    return expired.length;
  };

  App.clearLocalBackup = async function clearLocalBackup(showMessage = true, documentId = null) {
    clearTimeout(App.localBackup.timer);
    clearTimeout(App.localBackup.immediateTimer);

    try {
      const activeId = documentId || App.getActiveDocument?.()?.id;
      await App.localBackup.saveQueue?.catch?.(() => {});
      await App.deleteBackupRecord(activeId ? `document:${activeId}` : BACKUP_KEY);
      App.localBackup.lastSavedAt = null;
      if (showMessage) {
        App.setStatus("Backup locale eliminato");
        App.showToast?.("Backup locale eliminato", "info");
      }
    } catch (error) {
      App.logDiagnosticError?.("Errore eliminazione backup locale", error);
    }
  };

  // A one-shot, tab-scoped handoff, separate from autosaves and their pruning.
  App.snapshotWorkspaceForReload = async function snapshotWorkspaceForReload() {
    if (sessionStorage.getItem(RELOAD_SESSION)) throw new Error("Ripristino precedente ancora in corso");
    App.activeTextEdit?.flush?.();
    App.captureActiveDocumentUiState?.();
    const documents = App.getOpenDocuments().filter(doc => doc.state.pages?.length);
    if (!documents.length) return;
    const id = `reload:${App.uid()}`;
    const records = documents.map(doc => ({
      ...App.serializeLocalBackup(doc, doc.state, { binarySources: true }),
      scroll: { ...doc.scroll }
    }));
    if (records.some(record => record.pages.some(page => !page.blank && !page.imagePage && !page.sourceId))) {
      throw new Error("Dati del PDF incompleti");
    }
    await App.writeBackupRecord({ id, recordKind: "reload", records, activeId: App.documents.activeId });
    try {
      sessionStorage.setItem(RELOAD_SESSION, id);
    } catch (error) {
      await App.deleteBackupRecord(id).catch(() => {});
      throw error;
    }
  };

  App.restoreWorkspaceAfterReload = async function restoreWorkspaceAfterReload() {
    const id = sessionStorage.getItem(RELOAD_SESSION);
    if (!id) return;
    const snapshot = await App.readBackupRecord(id);
    if (snapshot?.recordKind !== "reload" || !snapshot.records?.length) throw new Error("Copia temporanea non disponibile");

    // Validate the entire handoff before creating tabs.
    const decoded = snapshot.records.map(record => {
      const state = App.deserializeLocalBackup(record);
      if (!state?.pages.length || state.pages.length !== record.pages.length) throw new Error("PDF non ripristinabile");
      return { record, state };
    });
    const restored = [];
    for (const { record, state } of decoded) {
      restored.push(await App.createDocumentSession({
        id: record.documentId, name: record.documentName, kind: record.documentKind,
        state, createdAt: record.createdAt, scroll: record.scroll, activate: false
      }));
    }
    const active = restored.find(doc => doc.id === snapshot.activeId) || restored.at(-1);
    if (!await App.activateDocumentSession(active.id, { force: true, savePrevious: false })) throw new Error("Scheda non riapribile");
    sessionStorage.removeItem(RELOAD_SESSION);
    await App.deleteBackupRecord(id).catch(error => App.logDiagnosticError?.("Pulizia copia temporanea", error));
    for (const doc of restored) {
      if (doc.state.unsavedChanges) App.saveDocumentBackup?.(doc, { silent: true, reason: "ricarica app" });
    }
  };

  App.checkLocalBackupOnStartup = async function checkLocalBackupOnStartup() {
    try {
      const allRecords = await App.readAllBackupRecords();
      const workspace = allRecords.find(record => record.id === WORKSPACE_KEY) || null;
      const openIds = new Set(App.documents?.order || []);
      const documentRecords = allRecords.filter(record =>
        Array.isArray(record.pages)
        && record.pages.length
        && (record.id === BACKUP_KEY || record.recordKind === "document" || String(record.id).startsWith("document:"))
        && !openIds.has(record.documentId || String(record.id).replace(/^document:/, ""))
      );
      const staleCleanRecords = documentRecords.filter(record => record.unsavedChanges === false);
      const documents = documentRecords.filter(record => record.unsavedChanges !== false);

      for (const record of staleCleanRecords) await App.deleteBackupRecord(record.id);
      if (!documents.length) {
        if (workspace) await App.deleteBackupRecord(WORKSPACE_KEY);
        return;
      }

      const order = Array.isArray(workspace?.documentIds) ? workspace.documentIds : [];
      const recoverableIds = new Set(documents.map(record =>
        record.documentId || String(record.id).replace(/^document:/, "")
      ));
      if (workspace) {
        const documentIds = order.filter(id => recoverableIds.has(id));
        for (const id of recoverableIds) {
          if (!documentIds.includes(id)) documentIds.push(id);
        }
        const activeId = documentIds.includes(workspace.activeId) ? workspace.activeId : documentIds.at(-1) || null;
        if (documentIds.length !== order.length || activeId !== workspace.activeId) {
          await App.writeBackupRecord({ ...workspace, documentIds, activeId, savedAt: new Date().toISOString() });
        }
      }
      documents.sort((a, b) => {
        const aId = a.documentId || String(a.id).replace(/^document:/, "");
        const bId = b.documentId || String(b.id).replace(/^document:/, "");
        const aIndex = order.indexOf(aId);
        const bIndex = order.indexOf(bId);
        if (aIndex >= 0 || bIndex >= 0) return (aIndex < 0 ? Number.MAX_SAFE_INTEGER : aIndex) - (bIndex < 0 ? Number.MAX_SAFE_INTEGER : bIndex);
        return String(a.savedAt || "").localeCompare(String(b.savedAt || ""));
      });

      App.setRecoverableDocuments?.(documents, workspace);
    } catch (error) {
      App.logDiagnosticError?.("Errore lettura backup locale", error);
    }
  };

  App.showRestoreBackupDialog = function showRestoreBackupDialog(record) {
    if (!record) return;
    App.setRecoverableDocuments?.([record], null);
  };
})(window.PDFStudio);
