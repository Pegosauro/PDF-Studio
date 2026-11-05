/* ==========================================================
   core/08_maintenance.js
   Manutenzione stato, migrazioni leggere e protezioni runtime
   ========================================================== */

(function (App) {
  App.toFiniteNumber = function toFiniteNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  };

  App.toPositiveNumber = function toPositiveNumber(value, fallback = 1, min = 1) {
    const number = App.toFiniteNumber(value, fallback);
    return Math.max(min, number);
  };

  App.normalizeAngleValue = function normalizeAngleValue(value, fallback = 0) {
    const number = App.toFiniteNumber(value, fallback);
    const normalized = ((number % 360) + 360) % 360;
    return Number.isFinite(normalized) ? normalized : fallback;
  };

  App.cleanAnnotationForRuntime = function cleanAnnotationForRuntime(annotation) {
    if (!annotation || typeof annotation !== "object") return annotation;

    annotation.id = annotation.id || App.uid?.() || Math.random().toString(36).slice(2, 10);
    annotation.type = annotation.type || "rect";

    if (annotation.rotation !== undefined) {
      annotation.rotation = App.normalizeAngleValue(annotation.rotation, 0);
    }

    if (annotation.groupRotation !== undefined) {
      annotation.groupRotation = App.normalizeAngleValue(annotation.groupRotation, 0);
    }

    if (annotation.opacity !== undefined) annotation.opacity = App.clamp(App.toFiniteNumber(annotation.opacity, 0), 0, 1);
    if (annotation.lineOpacity !== undefined) annotation.lineOpacity = App.clamp(App.toFiniteNumber(annotation.lineOpacity, 1), 0, 1);
    if (annotation.bgOpacity !== undefined) annotation.bgOpacity = App.clamp(App.toFiniteNumber(annotation.bgOpacity, 1), 0, 1);
    if (annotation.imageOpacity !== undefined) annotation.imageOpacity = App.clamp(App.toFiniteNumber(annotation.imageOpacity, 1), 0, 1);

    if (annotation.type === "line" || annotation.type === "arrow") {
      annotation.x1 = App.toFiniteNumber(annotation.x1, annotation.x || 0);
      annotation.y1 = App.toFiniteNumber(annotation.y1, annotation.y || 0);
      annotation.x2 = App.toFiniteNumber(annotation.x2, annotation.x1 + 1);
      annotation.y2 = App.toFiniteNumber(annotation.y2, annotation.y1 + 1);
      annotation.strokeWidth = App.toPositiveNumber(annotation.strokeWidth, 2, 0.25);
      annotation.strokeStyle = annotation.strokeStyle || "solid";
      annotation.lineOpacity = App.clamp(App.toFiniteNumber(annotation.lineOpacity ?? annotation.opacity, 1), 0, 1);
      App.normalizeLineAnnotation?.(annotation);
      App.updateLineAnnotationTypeFromMarkers?.(annotation);
      return annotation;
    }

    if (["text", "rect", "ellipse", "image"].includes(annotation.type)) {
      annotation.x = App.toFiniteNumber(annotation.x, 0);
      annotation.y = App.toFiniteNumber(annotation.y, 0);
      annotation.w = App.toPositiveNumber(annotation.w, 1, 1);
      annotation.h = App.toPositiveNumber(annotation.h, 1, 1);
    }

    if (annotation.type === "rect" || annotation.type === "ellipse") {
      annotation.strokeWidth = App.toPositiveNumber(annotation.strokeWidth, 2, 0.25);
      annotation.strokeStyle = annotation.strokeStyle || "solid";
      annotation.fillStyle = annotation.fillStyle || "solid";
      annotation.hatchStyle = annotation.hatchStyle || "precise";
      annotation.opacity = App.clamp(App.toFiniteNumber(annotation.opacity, 0), 0, 1);
    }

    if (annotation.type === "text") {
      annotation.fontSize = App.toPositiveNumber(annotation.fontSize, 18, 1);
      annotation.fontFamily = annotation.fontFamily || "Helvetica";
      annotation.text = String(annotation.text ?? "");
      annotation.align = annotation.align || "left";
      annotation.fontStyle = annotation.fontStyle || "regular";
    }

    if (annotation.type === "highlight") {
      annotation.opacity = App.clamp(App.toFiniteNumber(annotation.opacity, 0.38), 0, 1);
      annotation.blendMode = annotation.blendMode || "multiply";
      annotation.rects = Array.isArray(annotation.rects) ? annotation.rects.filter(Boolean) : [];
    }

    if (annotation.type === "freehand") {
      annotation.points = Array.isArray(annotation.points) ? annotation.points.filter(Boolean) : [];
      annotation.strokeWidth = App.toPositiveNumber(annotation.strokeWidth, 2, 0.25);
      annotation.opacity = App.clamp(App.toFiniteNumber(annotation.opacity, 1), 0, 1);
    }

    return annotation;
  };

  App.cleanPageForRuntime = function cleanPageForRuntime(page) {
    if (!page || typeof page !== "object") return page;

    page.id = page.id || App.uid?.() || Math.random().toString(36).slice(2, 10);
    page.width = App.toPositiveNumber(page.width, 595, 1);
    page.height = App.toPositiveNumber(page.height, 842, 1);
    page.pdfRotation = App.normalizeAngleValue(page.pdfRotation, 0);
    page.rotation = App.normalizeAngleValue(page.rotation, 0);
    page.annotations = Array.isArray(page.annotations) ? page.annotations.filter(Boolean).map(App.cleanAnnotationForRuntime) : [];
    page.nativePdfCommentEdits = page.nativePdfCommentEdits && typeof page.nativePdfCommentEdits === "object"
      ? page.nativePdfCommentEdits
      : {};
    for (const [key, edit] of Object.entries(page.nativePdfCommentEdits)) {
      if (!edit || typeof edit !== "object") {
        delete page.nativePdfCommentEdits[key];
        continue;
      }
      if (Array.isArray(edit.rect) && edit.rect.length >= 4) {
        edit.rect = edit.rect.slice(0, 4).map(value => App.toFiniteNumber(value, 0));
      } else {
        delete edit.rect;
      }
      if (edit.contents !== undefined) edit.contents = String(edit.contents);
      if (edit.author !== undefined) edit.author = String(edit.author);
      edit.deleted = edit.deleted === true;
    }
    page.thumbVersion = App.toPositiveNumber(page.thumbVersion, 1, 1);
    page.thumbRenderedVersion = Number.isFinite(Number(page.thumbRenderedVersion)) ? Number(page.thumbRenderedVersion) : -1;

    const groupCounts = new Map();
    for (const ann of page.annotations) {
      if (ann?.groupId) groupCounts.set(ann.groupId, (groupCounts.get(ann.groupId) || 0) + 1);
    }
    for (const ann of page.annotations) {
      if (ann?.groupId && (groupCounts.get(ann.groupId) || 0) < 2) {
        delete ann.groupId;
        delete ann.groupRotation;
      }
    }

    return page;
  };

  App.normalizeAppState = function normalizeAppState(options = {}) {
    if (!Array.isArray(App.state.pages)) App.state.pages = [];
    App.state.pages = App.state.pages.filter(Boolean).map(App.cleanPageForRuntime);

    if (App.state.selectedPageIndex >= App.state.pages.length) App.state.selectedPageIndex = App.state.pages.length - 1;
    if (App.state.selectedPageIndex < 0 && App.state.pages.length) App.state.selectedPageIndex = 0;
    if (!App.state.pages.length) App.state.selectedPageIndex = -1;

    const page = App.getCurrentPage?.();
    const validAnnIds = new Set((page?.annotations || []).map(ann => ann.id));
    App.state.selectedAnnIds = Array.isArray(App.state.selectedAnnIds)
      ? App.state.selectedAnnIds.filter(id => validAnnIds.has(id))
      : [];
    App.state.selectedAnnId = validAnnIds.has(App.state.selectedAnnId)
      ? App.state.selectedAnnId
      : (App.state.selectedAnnIds.at(-1) || null);

    const validNativeObjectIds = new Set((page?.nativePdfObjects || []).filter(object => object && !object.deleted).map(object => object.id));
    App.state.selectedNativePdfObjectIds = Array.isArray(App.state.selectedNativePdfObjectIds)
      ? [...new Set(App.state.selectedNativePdfObjectIds.filter(id => validNativeObjectIds.has(id)))]
      : (validNativeObjectIds.has(App.state.selectedNativePdfObjectId) ? [App.state.selectedNativePdfObjectId] : []);
    App.state.selectedNativePdfObjectId = validNativeObjectIds.has(App.state.selectedNativePdfObjectId)
      ? App.state.selectedNativePdfObjectId
      : (App.state.selectedNativePdfObjectIds.at(-1) || null);

    App.state.selectedPageIndexes = Array.isArray(App.state.selectedPageIndexes)
      ? [...new Set(App.state.selectedPageIndexes.filter(index => index >= 0 && index < App.state.pages.length))]
      : [];

    if (!App.state.selectedPageIndexes.length && App.state.selectedPageIndex >= 0) {
      App.state.selectedPageIndexes = [App.state.selectedPageIndex];
    }

    if (App.state.activeGroupId && page) {
      const members = page.annotations.filter(ann => ann?.groupId === App.state.activeGroupId);
      if (members.length < 2) App.state.activeGroupId = null;
    }

    if (!(App.state.thumbMap instanceof Map)) App.state.thumbMap = new Map();
    if (!Array.isArray(App.state.history)) App.state.history = [];
    if (!Array.isArray(App.state.redoStack)) App.state.redoStack = [];
    if (!App.state.library || typeof App.state.library !== "object") App.state.library = { symbols: [], texts: [] };
    if (!Array.isArray(App.state.library.symbols)) App.state.library.symbols = [];
    if (!Array.isArray(App.state.library.texts)) App.state.library.texts = [];

    App.state.zoom = App.toPositiveNumber(App.state.zoom, 1, 0.05);
    App.state.fitZoom = App.toPositiveNumber(App.state.fitZoom, 1, 0.05);

    if (!options.silent) App.logDiagnosticInfo?.("Stato runtime normalizzato");
    return true;
  };

  App.trimHistory = function trimHistory(maxItems = 36) {
    if (!Array.isArray(App.state.history)) App.state.history = [];
    if (!Array.isArray(App.state.redoStack)) App.state.redoStack = [];
    const limit = Math.max(5, Number(maxItems) || 36);
    if (App.state.history.length > limit) {
      App.state.history.splice(0, App.state.history.length - limit);
    }
    if (App.state.redoStack.length > limit) {
      App.state.redoStack.splice(0, App.state.redoStack.length - limit);
    }
    App.updateUndoButton?.();
  };

  App.trimThumbnailCache = function trimThumbnailCache() {
    if (!(App.state.thumbMap instanceof Map)) return;
    const validIds = new Set(App.state.pages.map(page => page.id));
    for (const [id, item] of App.state.thumbMap.entries()) {
      if (!validIds.has(id)) {
        item?.wrapper?.remove?.();
        App.state.thumbMap.delete(id);
      }
    }
  };


  App.markDocumentDirty = function markDocumentDirty(reason = "") {
    App.state.unsavedChanges = true;
    App.state.lastExportSucceeded = false;
    App.updateDocumentTabs?.();
    if (reason) App.logDiagnosticInfo?.(`Documento modificato: ${reason}`);
  };

  App.markDocumentClean = function markDocumentClean(reason = "") {
    App.state.unsavedChanges = false;
    App.state.lastCleanAt = new Date().toISOString();
    if (reason === "export") App.state.lastExportSucceeded = true;
    App.updateDocumentTabs?.();
    const activeDocumentId = App.getActiveDocument?.()?.id || null;
    App.clearLocalBackup?.(false, activeDocumentId).finally?.(() => {
      App.writeWorkspaceBackupIndex?.({ silent: true });
    });
    if (reason) App.logDiagnosticInfo?.(`Documento pulito: ${reason}`);
  };

  App.hasDocumentChanges = function hasDocumentChanges() {
    return !!App.state.unsavedChanges;
  };

  App.runMaintenanceChecks = function runMaintenanceChecks() {
    App.normalizeAppState?.({ silent: true });
    App.trimHistory?.();
    App.trimThumbnailCache?.();
    App.logDiagnosticInfo?.("Check manutenzione completato");
  };
})(window.PDFStudio);
