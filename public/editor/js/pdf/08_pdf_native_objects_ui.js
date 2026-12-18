/* ==========================================================
   pdf/08_pdf_native_objects_ui.js
   Selezione e modifica degli oggetti appartenenti al PDF originale
   ========================================================== */

(function (App) {
  const NATIVE_PDF_IDENTITY = Object.freeze([1, 0, 0, 1, 0, 0]);
  const NATIVE_PDF_SPATIAL_CELL_SIZE = 96;
  const NATIVE_PDF_SPATIAL_CHUNK_SIZE = 750;
  const NATIVE_PDF_MAX_GRID_CELLS_PER_OBJECT = 96;
  const NATIVE_PDF_DOM_HITBOX_LIMIT = 800;
  const NATIVE_PDF_CANVAS_OUTLINE_LIMIT = 3000;
  const NATIVE_PDF_ORIENTED_SELECTION_LIMIT = 256;

  function normalizeNativePdfMatrix(matrix, fallback = NATIVE_PDF_IDENTITY) {
    if (!Array.isArray(matrix) || matrix.length < 6) return [...fallback];
    const values = matrix.slice(0, 6).map(Number);
    return values.every(Number.isFinite) ? values : [...fallback];
  }

  function multiplyNativePdfMatrices(left, right) {
    if (typeof App.multiplyPdfMatrices === "function") return App.multiplyPdfMatrices(left, right);
    const [a1, b1, c1, d1, e1, f1] = normalizeNativePdfMatrix(left);
    const [a2, b2, c2, d2, e2, f2] = normalizeNativePdfMatrix(right);
    return [
      a1 * a2 + c1 * b2,
      b1 * a2 + d1 * b2,
      a1 * c2 + c1 * d2,
      b1 * c2 + d1 * d2,
      a1 * e2 + c1 * f2 + e1,
      b1 * e2 + d1 * f2 + f1
    ];
  }

  function invertNativePdfMatrix(matrix) {
    const [a, b, c, d, e, f] = normalizeNativePdfMatrix(matrix);
    const determinant = a * d - b * c;
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 0.000000001) return null;
    return [
      d / determinant,
      -b / determinant,
      -c / determinant,
      a / determinant,
      (c * f - d * e) / determinant,
      (b * e - a * f) / determinant
    ];
  }

  function getNativePdfObjectTransform(object) {
    if (typeof App.getNativePdfObjectTransform === "function") {
      return normalizeNativePdfMatrix(App.getNativePdfObjectTransform(object));
    }
    if (Array.isArray(object?.transformPdf)) {
      const normalized = normalizeNativePdfMatrix(object.transformPdf);
      const legacyX = Number(object?.txPdf || 0);
      const legacyY = Number(object?.tyPdf || 0);
      const isIdentity = normalized.every((value, index) => Math.abs(value - NATIVE_PDF_IDENTITY[index]) < 0.0000001);
      if (isIdentity && (Math.abs(legacyX) > 0.0000001 || Math.abs(legacyY) > 0.0000001)) {
        return [1, 0, 0, 1, legacyX, legacyY];
      }
      return normalized;
    }
    return [1, 0, 0, 1, Number(object?.txPdf || 0), Number(object?.tyPdf || 0)];
  }

  function setNativePdfObjectTransform(object, matrix) {
    const normalized = normalizeNativePdfMatrix(matrix);
    if (typeof App.setNativePdfObjectTransform === "function") {
      App.setNativePdfObjectTransform(object, normalized);
      return normalized;
    }
    object.transformPdf = normalized;
    object.txPdf = normalized[4];
    object.tyPdf = normalized[5];
    return normalized;
  }

  function getNativePdfObjectLookup(pageInfo) {
    if (!pageInfo || App.isNativePdfProtected?.(pageInfo)) return new Map();
    const source = Array.isArray(pageInfo.nativePdfObjects) ? pageInfo.nativePdfObjects : [];
    const cached = pageInfo.nativePdfObjectLookup;
    if (cached?.source === source && cached.length === source.length) return cached.byId;
    const byId = new Map(source.filter(Boolean).map(object => [object.id, object]));
    pageInfo.nativePdfObjectLookup = { source, length: source.length, byId };
    return byId;
  }

  App.getNativePdfObjectById = function getNativePdfObjectById(id, pageInfo = App.getCurrentPage?.()) {
    const object = getNativePdfObjectLookup(pageInfo).get(id);
    return object && !object.deleted ? object : null;
  };

  App.setNativePdfViewport = function setNativePdfViewport(pageInfo, viewport) {
    if (!pageInfo || !viewport?.transform) return;
    const transform = Array.from(viewport.transform, value => Number(value) || 0);
    const width = Number(viewport.width) || pageInfo.width;
    const height = Number(viewport.height) || pageInfo.height;
    const changed = !Array.isArray(pageInfo.nativePdfViewportTransform) ||
      transform.some((value, index) => Math.abs(value - Number(pageInfo.nativePdfViewportTransform[index] || 0)) > 0.000001) ||
      Math.abs(width - Number(pageInfo.nativePdfViewportWidth || 0)) > 0.000001 ||
      Math.abs(height - Number(pageInfo.nativePdfViewportHeight || 0)) > 0.000001;
    pageInfo.nativePdfViewportTransform = transform;
    pageInfo.nativePdfViewportWidth = width;
    pageInfo.nativePdfViewportHeight = height;
    if (changed) App.invalidateNativePdfObjectSpatialIndex?.(pageInfo);
  };

  App.transformNativeViewportMatrixToPdf = function transformNativeViewportMatrixToPdf(pageInfo, viewportMatrix) {
    const viewport = normalizeNativePdfMatrix(pageInfo?.nativePdfViewportTransform);
    const inverse = invertNativePdfMatrix(viewport);
    if (!inverse) return normalizeNativePdfMatrix(viewportMatrix);
    return multiplyNativePdfMatrices(multiplyNativePdfMatrices(inverse, viewportMatrix), viewport);
  };

  App.applyNativePdfSelectionTransform = function applyNativePdfSelectionTransform(pageInfo, originals, viewportMatrix) {
    if (!pageInfo || !Array.isArray(originals) || !originals.length) return false;
    const pageMatrix = App.transformNativeViewportMatrixToPdf?.(pageInfo, viewportMatrix) || viewportMatrix;
    const objects = getNativePdfObjectLookup(pageInfo);
    let changed = false;
    for (const original of originals) {
      const object = objects.get(original.id);
      if (!object) continue;
      setNativePdfObjectTransform(object, multiplyNativePdfMatrices(pageMatrix, original.transformPdf));
      changed = true;
    }
    return changed;
  };

  App.getSelectedNativePdfObjectIds = function getSelectedNativePdfObjectIds(pageInfo = App.getCurrentPage?.()) {
    if (!pageInfo) return [];

    const requested = Array.isArray(App.state?.selectedNativePdfObjectIds)
      ? App.state.selectedNativePdfObjectIds
      : (App.state?.selectedNativePdfObjectId ? [App.state.selectedNativePdfObjectId] : []);
    const objects = getNativePdfObjectLookup(pageInfo);
    return [...new Set(requested.filter(id => {
      const object = objects.get(id);
      return object && !object.deleted;
    }))];
  };

  App.getSelectedNativePdfObjects = function getSelectedNativePdfObjects(pageInfo = App.getCurrentPage?.()) {
    const objects = getNativePdfObjectLookup(pageInfo);
    return (App.getSelectedNativePdfObjectIds?.(pageInfo) || [])
      .map(id => objects.get(id))
      .filter(object => object && !object.deleted);
  };

  App.getSelectedNativePdfObject = function getSelectedNativePdfObject(pageInfo = App.getCurrentPage?.()) {
    const objects = App.getSelectedNativePdfObjects?.(pageInfo) || [];
    if (!objects.length) return null;
    return objects.find(object => object.id === App.state?.selectedNativePdfObjectId) || objects.at(-1) || null;
  };

  App.isNativePdfObjectSelected = function isNativePdfObjectSelected(id, pageInfo = App.getCurrentPage?.()) {
    return (App.getSelectedNativePdfObjectIds?.(pageInfo) || []).includes(id);
  };

  App.getNativePdfObjectGroupIds = function getNativePdfObjectGroupIds(id, pageInfo = App.getCurrentPage?.()) {
    const object = App.getNativePdfObjectById?.(id, pageInfo);
    if (!object) return [];
    if (!object.nativePdfGroupId) return [object.id];
    return (pageInfo.nativePdfObjects || [])
      .filter(item => item && !item.deleted && item.nativePdfGroupId === object.nativePdfGroupId)
      .map(item => item.id);
  };

  App.expandNativePdfObjectGroupIds = function expandNativePdfObjectGroupIds(ids = [], pageInfo = App.getCurrentPage?.()) {
    const requested = new Set(ids || []);
    const objects = getNativePdfObjectLookup(pageInfo);
    const groupIds = new Set();
    for (const id of requested) {
      const object = objects.get(id);
      if (object && !object.deleted && object.nativePdfGroupId) groupIds.add(object.nativePdfGroupId);
    }
    if (!groupIds.size) {
      return [...requested].filter(id => {
        const object = objects.get(id);
        return object && !object.deleted;
      });
    }

    return (pageInfo?.nativePdfObjects || [])
      .filter(object => object && !object.deleted && (requested.has(object.id) || groupIds.has(object.nativePdfGroupId)))
      .map(object => object.id);
  };

  App.setNativePdfObjectSelection = function setNativePdfObjectSelection(ids = [], options = {}) {
    const pageInfo = options.pageInfo || App.getCurrentPage?.();
    const objects = getNativePdfObjectLookup(pageInfo);
    const isAvailable = id => {
      const object = objects.get(id);
      return !!object && !object.deleted;
    };
    const expandedIds = options.expandGroups === false
      ? ids
      : App.expandNativePdfObjectGroupIds?.(ids, pageInfo) || ids;
    const validIds = [...new Set((expandedIds || []).filter(isAvailable))];
    const preferredPrimary = isAvailable(options.primaryId) && validIds.includes(options.primaryId)
      ? options.primaryId
      : validIds.at(-1) || null;

    App.clearAnnotationSelection?.(false);
    App.state.selectedNativePdfObjectIds = validIds;
    App.state.selectedNativePdfObjectId = preferredPrimary;
    App.updateInspectorVisibility?.();
    if (options.render !== false) App.renderOverlay?.();
    return validIds;
  };

  App.clearNativePdfObjectSelection = function clearNativePdfObjectSelection(render = true) {
    App.state.selectedNativePdfObjectIds = [];
    App.state.selectedNativePdfObjectId = null;
    App.updateInspectorVisibility?.();
    if (render) App.renderOverlay?.();
  };

  App.cancelPendingNativePdfObjectRender = function cancelPendingNativePdfObjectRender() {
    if (!App.state?.nativePdfRenderTimer) return;
    clearTimeout(App.state.nativePdfRenderTimer);
    App.state.nativePdfRenderTimer = null;
  };

  App.scheduleNativePdfObjectRender = function scheduleNativePdfObjectRender(pageInfo, delay = 100) {
    if (!pageInfo) return;
    App.cancelPendingNativePdfObjectRender?.();
    const state = App.state;
    const pageId = pageInfo.id;
    const pageIndex = state.selectedPageIndex;
    state.nativePdfRenderTimer = setTimeout(async () => {
      state.nativePdfRenderTimer = null;
      if (App.state !== state || App.getCurrentPage?.()?.id !== pageId) return;
      await App.renderCurrentPage?.({ preserveCanvas: true });
      if (App.state === state) App.queueThumbRender?.(pageIndex, 30);
    }, Math.max(0, Number(delay) || 0));
  };

  function getNativePdfObjectStableKey(object) {
    if (!object) return "";
    return [
      Number(object.streamIndex || 0),
      Number(object.rangeStart || 0),
      Number(object.rangeEnd || 0),
      object.segmentFingerprint || "",
      object.joinedStreams ? "joined" : "local",
      object.kind || ""
    ].join("|");
  }

  async function mergeNativePdfObjectEdits(objects = [], previousObjects = []) {
    const byStableKey = new Map();
    for (let index = 0; index < previousObjects.length; index += 1) {
      const object = previousObjects[index];
      if (object) {
        byStableKey.set(getNativePdfObjectStableKey(object), object);
      }
      if (index > 0 && index % 2000 === 0) await yieldNativePdfUi();
    }

    const matched = new Set();
    const merged = [];
    for (let index = 0; index < objects.length; index += 1) {
      const object = objects[index];
      const previous = byStableKey.get(getNativePdfObjectStableKey(object));
      if (previous) matched.add(previous);
      merged.push(!previous ? object : {
        ...object,
        deleted: !!previous.deleted,
        transformPdf: Array.isArray(previous.transformPdf) ? [...previous.transformPdf] : object.transformPdf,
        txPdf: Number(previous.txPdf || 0),
        tyPdf: Number(previous.tyPdf || 0),
        ...(previous.nativePdfGroupId ? { nativePdfGroupId: previous.nativePdfGroupId } : {})
      });
      if (index > 0 && index % 2000 === 0) await yieldNativePdfUi();
    }
    // A legacy edit can address a compound path that is now split. Mixing
    // old and new ranges could discard the edit or produce overlapping edits.
    if (previousObjects.some(o=>o && !matched.has(o) && (o.deleted || o.nativePdfGroupId ||
        o.txPdf || o.tyPdf || App.isNativePdfObjectTransformed?.(o)))) {
      return previousObjects;
    }
    return merged;
  }

  App.updateNativePdfToolAvailability = function updateNativePdfToolAvailability() {
    const blocked = !!App.isNativePdfProtected?.(App.getCurrentPage?.());
    if (blocked && App.state.tool === "pdf-object") App.setTool?.("select");
    if (typeof document === "undefined") return;
    const button = document.querySelector?.('button[data-tool="pdf-object"]');
    if (!button) return;
    button.disabled = blocked;
    button.title = blocked ? "Rilevamento disattivato su PDF protetto" : "Modifica oggetti originali del PDF";
    button.dataset.tooltip = blocked ? button.title : "Oggetti PDF";
    button.setAttribute("aria-label", blocked ? button.title : "Oggetti PDF");
  };

  App.prepareNativePdfObjectsForPage = async function prepareNativePdfObjectsForPage(pageInfo, options = {}) {
    if (!pageInfo || pageInfo.blank || !pageInfo.sourceBytes) {
      if (!options.silent) App.showToast?.("Questa pagina non contiene oggetti PDF originali.", "warning");
      return false;
    }

    if (App.isNativePdfProtected?.(pageInfo) || await App.ensureNativePdfProtection?.(pageInfo)) {
      if (App.getCurrentPage?.() === pageInfo) App.updateNativePdfToolAvailability();
      throw App.nativePdfProtectionError();
    }
    const requiredAnalysisVersion = Number(App.NATIVE_PDF_OBJECT_ANALYSIS_VERSION || 1);
    const currentAnalysisVersion = Number(pageInfo.nativePdfObjectsAnalysisVersion || 0);
    if (!pageInfo.nativePdfObjectsAnalyzed || currentAnalysisVersion < requiredAnalysisVersion) {
      if (!pageInfo.nativePdfObjectsAnalysisPromise) {
        pageInfo.nativePdfObjectsAnalysisPromise = (async () => {
          if (!options.silent) App.setStatus?.("Analisi degli oggetti originali del PDF in background...");
          const previousObjects = Array.isArray(pageInfo.nativePdfObjects) ? pageInfo.nativePdfObjects : [];
          const inspect = App.inspectNativePdfPageResponsive || App.inspectNativePdfPage;
          if (typeof inspect !== "function") throw new Error("Motore di analisi degli oggetti PDF non disponibile.");
          const result = await inspect(pageInfo);
          pageInfo.nativePdfObjects = await mergeNativePdfObjectEdits(result?.objects || [], previousObjects);
          pageInfo.nativePdfObjectsAnalyzed = true;
          pageInfo.nativePdfObjectsAnalysisVersion = requiredAnalysisVersion;
          pageInfo.nativePdfObjectWarnings = result?.warnings || [];
          pageInfo.nativePdfObjectsTruncated = false;
          pageInfo.nativePdfObjectsTotalDetected = pageInfo.nativePdfObjects.length;
          pageInfo.nativePdfObjectLookup = null;
          App.invalidateNativePdfObjectSpatialIndex?.(pageInfo);
        })();
      }
      try {
        await pageInfo.nativePdfObjectsAnalysisPromise;
      } finally {
        pageInfo.nativePdfObjectsAnalysisPromise = null;
      }
    }

    const pdfPage = await App.getPdfPageForPageInfo?.(pageInfo, { sourceOnly: true });
    if (pdfPage) {
      const rotation = ((pageInfo.pdfRotation || 0) + (pageInfo.rotation || 0)) % 360;
      App.setNativePdfViewport?.(pageInfo, pdfPage.getViewport({ scale: 1, rotation }));
    }

    await App.buildNativePdfObjectSpatialIndex?.(pageInfo);

    return (pageInfo.nativePdfObjects || []).some(object => !object.deleted);
  };

  App.activateNativePdfObjectTool = async function activateNativePdfObjectTool() {
    const pageInfo = App.getCurrentPage?.();
    if (!pageInfo || pageInfo.blank || !pageInfo.sourceBytes) {
      App.showToast?.("Apri una pagina PDF per modificare gli oggetti originali.", "warning");
      return false;
    }

    try {
      const hasObjects = await App.prepareNativePdfObjectsForPage(pageInfo);
      if (App.getCurrentPage?.() !== pageInfo) return false;
      if (!hasObjects) {
        const detail = pageInfo.nativePdfObjectWarnings?.[0]
          ? ` ${pageInfo.nativePdfObjectWarnings[0]}`
          : "";
        await App.showCustomAlert?.(`Non sono stati trovati testi, tracciati vettoriali, immagini o Form modificabili in sicurezza.${detail}`, {
          title: "Nessun oggetto PDF modificabile",
          type: "info"
        });
        return false;
      }

      App.setTool?.("pdf-object");
      const available = (pageInfo.nativePdfObjects || []).filter(object => !object.deleted).length;
      const lettering = pageInfo.nativePdfObjects.filter(o=>!o.deleted && o.vectorParts).length;
      App.setStatus?.(`${available} oggetti PDF disponibili` + (lettering ? ` · ${lettering} testi vettoriali` : ""));
      App.showToast?.(lettering
        ? "Le scritte disegnate sono selezionabili come blocchi. Usa Separa per intervenire sui singoli tratti."
        : "Usa Maiusc+clic o trascina un riquadro per selezionare più oggetti.", "info");
      return true;
    } catch (error) {
      if (error?.code === "ENCRYPTED_NATIVE_EDIT_UNSUPPORTED") {
        App.showToast?.(error.message, "warning");
        return false;
      }
      App.logDiagnosticError?.("Errore analisi oggetti PDF originali", error);
      await App.showCustomAlert?.(error?.message || "Questo PDF non consente una modifica sicura dei content stream.", {
        title: "Oggetti PDF non disponibili",
        type: "warning"
      });
      return false;
    }
  };

  App.transformNativePdfVectorToViewport = function transformNativePdfVectorToViewport(pageInfo, dxPdf, dyPdf) {
    const [a, b, c, d] = pageInfo?.nativePdfViewportTransform || [1, 0, 0, -1];
    return {
      x: a * dxPdf + c * dyPdf,
      y: b * dxPdf + d * dyPdf
    };
  };

  App.transformNativeViewportVectorToPdf = function transformNativeViewportVectorToPdf(pageInfo, dx, dy) {
    const [a, b, c, d] = pageInfo?.nativePdfViewportTransform || [1, 0, 0, -1];
    const determinant = a * d - b * c;
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 0.000000001) return { x: dx, y: -dy };
    return {
      x: (d * dx - c * dy) / determinant,
      y: (-b * dx + a * dy) / determinant
    };
  };

  App.getNativePdfObjectUiCorners = function getNativePdfObjectUiCorners(pageInfo, object) {
    const matrix = pageInfo?.nativePdfViewportTransform;
    const box = object?.bboxPdf;
    if (!matrix || !box) return [];

    const objectTransform = getNativePdfObjectTransform(object);
    const corners = [
      [box.x, box.y],
      [box.x + box.w, box.y],
      [box.x + box.w, box.y + box.h],
      [box.x, box.y + box.h]
    ].map(([x, y]) => App.transformPdfPoint?.(objectTransform, x, y) || { x, y })
      .map(point => App.transformPdfPoint?.(matrix, point.x, point.y) || point);

    return corners;
  };

  function getNativePdfBoxFromCorners(corners) {
    if (!Array.isArray(corners) || !corners.length) return null;
    const minX = Math.min(...corners.map(point => point.x));
    const minY = Math.min(...corners.map(point => point.y));
    const maxX = Math.max(...corners.map(point => point.x));
    const maxY = Math.max(...corners.map(point => point.y));
    return { x: minX, y: minY, w: Math.max(0.5, maxX - minX), h: Math.max(0.5, maxY - minY) };
  }

  function nativePdfPointDistance(left, right) {
    return Math.hypot((right?.x || 0) - (left?.x || 0), (right?.y || 0) - (left?.y || 0));
  }

  function orderNativePdfFrameCorners(corners) {
    if (!Array.isArray(corners) || corners.length !== 4) return corners || [];
    let topEdgeIndex = 0;
    let topEdgeScore = null;
    for (let index = 0; index < 4; index += 1) {
      const next = (index + 1) % 4;
      const score = {
        y: (corners[index].y + corners[next].y) / 2,
        x: (corners[index].x + corners[next].x) / 2
      };
      if (!topEdgeScore || score.y < topEdgeScore.y - 0.0001 ||
          (Math.abs(score.y - topEdgeScore.y) < 0.0001 && score.x < topEdgeScore.x)) {
        topEdgeIndex = index;
        topEdgeScore = score;
      }
    }

    const forward = [0, 1, 2, 3].map(offset => corners[(topEdgeIndex + offset) % 4]);
    if (forward[0].x < forward[1].x - 0.0001 ||
        (Math.abs(forward[0].x - forward[1].x) < 0.0001 && forward[0].y <= forward[1].y)) {
      return forward;
    }
    return [forward[1], forward[0], forward[3], forward[2]];
  }

  function createNativePdfFrame(corners) {
    const ordered = orderNativePdfFrameCorners(corners);
    if (ordered.length !== 4) return null;
    const width = nativePdfPointDistance(ordered[0], ordered[1]);
    const height = nativePdfPointDistance(ordered[0], ordered[3]);
    if (width < 0.000001 || height < 0.000001) return null;
    const axisX = {
      x: (ordered[1].x - ordered[0].x) / width,
      y: (ordered[1].y - ordered[0].y) / width
    };
    const axisY = {
      x: (ordered[3].x - ordered[0].x) / height,
      y: (ordered[3].y - ordered[0].y) / height
    };
    const matrix = [axisX.x, axisX.y, axisY.x, axisY.y, ordered[0].x, ordered[0].y];
    if (!invertNativePdfMatrix(matrix)) return null;
    const minX = Math.min(...ordered.map(point => point.x));
    const minY = Math.min(...ordered.map(point => point.y));
    const maxX = Math.max(...ordered.map(point => point.x));
    const maxY = Math.max(...ordered.map(point => point.y));
    return {
      corners: ordered.map(point => ({ ...point })),
      width,
      height,
      axisX,
      axisY,
      matrix,
      center: {
        x: ordered.reduce((sum, point) => sum + point.x, 0) / 4,
        y: ordered.reduce((sum, point) => sum + point.y, 0) / 4
      },
      bounds: { x: minX, y: minY, w: Math.max(0.5, maxX - minX), h: Math.max(0.5, maxY - minY) }
    };
  }

  function getNativePdfConvexHull(points = []) {
    const unique = [...new Map(points.map(point => [`${point.x.toFixed(6)}|${point.y.toFixed(6)}`, point])).values()]
      .sort((left, right) => left.x - right.x || left.y - right.y);
    if (unique.length <= 2) return unique;
    const cross = (origin, left, right) =>
      (left.x - origin.x) * (right.y - origin.y) - (left.y - origin.y) * (right.x - origin.x);
    const lower = [];
    for (const point of unique) {
      while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), point) <= 0) lower.pop();
      lower.push(point);
    }
    const upper = [];
    for (const point of [...unique].reverse()) {
      while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), point) <= 0) upper.pop();
      upper.push(point);
    }
    lower.pop();
    upper.pop();
    return [...lower, ...upper];
  }

  function getMinimumAreaNativePdfFrame(points = []) {
    const hull = getNativePdfConvexHull(points);
    if (!hull.length) return null;
    if (hull.length < 3) {
      const minX = Math.min(...hull.map(point => point.x));
      const minY = Math.min(...hull.map(point => point.y));
      const maxX = Math.max(...hull.map(point => point.x));
      const maxY = Math.max(...hull.map(point => point.y));
      return createNativePdfFrame([
        { x: minX, y: minY }, { x: Math.max(minX + 0.5, maxX), y: minY },
        { x: Math.max(minX + 0.5, maxX), y: Math.max(minY + 0.5, maxY) },
        { x: minX, y: Math.max(minY + 0.5, maxY) }
      ]);
    }

    let best = null;
    for (let index = 0; index < hull.length; index += 1) {
      const next = hull[(index + 1) % hull.length];
      const angle = Math.atan2(next.y - hull[index].y, next.x - hull[index].x);
      const cosine = Math.cos(angle);
      const sine = Math.sin(angle);
      const rotated = hull.map(point => ({
        x: point.x * cosine + point.y * sine,
        y: -point.x * sine + point.y * cosine
      }));
      const minX = Math.min(...rotated.map(point => point.x));
      const minY = Math.min(...rotated.map(point => point.y));
      const maxX = Math.max(...rotated.map(point => point.x));
      const maxY = Math.max(...rotated.map(point => point.y));
      const area = (maxX - minX) * (maxY - minY);
      if (best && area >= best.area - 0.000001) continue;
      const restore = point => ({
        x: point.x * cosine - point.y * sine,
        y: point.x * sine + point.y * cosine
      });
      best = {
        area,
        corners: [
          restore({ x: minX, y: minY }),
          restore({ x: maxX, y: minY }),
          restore({ x: maxX, y: maxY }),
          restore({ x: minX, y: maxY })
        ]
      };
    }
    return createNativePdfFrame(best?.corners || []);
  }

  App.getNativePdfSelectionFrame = function getNativePdfSelectionFrame(pageInfo = App.getCurrentPage?.(), objects = App.getSelectedNativePdfObjects?.(pageInfo) || []) {
    if ((objects || []).length > NATIVE_PDF_ORIENTED_SELECTION_LIMIT) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const object of objects) {
        const box = App.getNativePdfObjectUiBox?.(pageInfo, object);
        if (!box) continue;
        minX = Math.min(minX, box.x);
        minY = Math.min(minY, box.y);
        maxX = Math.max(maxX, box.x + box.w);
        maxY = Math.max(maxY, box.y + box.h);
      }
      if (!Number.isFinite(minX)) return null;
      return createNativePdfFrame([
        { x: minX, y: minY },
        { x: Math.max(minX + 0.5, maxX), y: minY },
        { x: Math.max(minX + 0.5, maxX), y: Math.max(minY + 0.5, maxY) },
        { x: minX, y: Math.max(minY + 0.5, maxY) }
      ]);
    }
    const objectCorners = (objects || [])
      .map(object => App.getNativePdfObjectUiCorners?.(pageInfo, object) || [])
      .filter(corners => corners.length === 4);
    if (!objectCorners.length) return null;
    if (objectCorners.length === 1) return createNativePdfFrame(objectCorners[0]);
    return getMinimumAreaNativePdfFrame(objectCorners.flat());
  };

  App.getNativePdfObjectUiBox = function getNativePdfObjectUiBox(pageInfo, object) {
    const corners = App.getNativePdfObjectUiCorners?.(pageInfo, object) || [];
    return getNativePdfBoxFromCorners(corners);
  };

  App.getNativePdfSelectionBounds = function getNativePdfSelectionBounds(pageInfo = App.getCurrentPage?.(), objects = App.getSelectedNativePdfObjects?.(pageInfo) || []) {
    return App.getNativePdfSelectionFrame?.(pageInfo, objects)?.bounds || null;
  };

  App.compareNativePdfPaintOrder = function compareNativePdfPaintOrder(left, right) {
    const streamDelta = Number(left?.streamIndex || 0) - Number(right?.streamIndex || 0);
    if (streamDelta) return streamDelta;
    const rangeDelta = Number(left?.rangeStart || 0) - Number(right?.rangeStart || 0);
    if (rangeDelta) return rangeDelta;
    return String(left?.id || "").localeCompare(String(right?.id || ""));
  };

  function getNativePdfSpatialTransformKey(pageInfo) {
    return [
      ...(pageInfo?.nativePdfViewportTransform || []),
      Number(pageInfo?.nativePdfViewportWidth || 0),
      Number(pageInfo?.nativePdfViewportHeight || 0)
    ].map(value => Number(value || 0).toFixed(6)).join("|");
  }

  function nativePdfRectsIntersect(left, right) {
    return !!left && !!right && !(
      left.x + left.w < right.x || right.x + right.w < left.x ||
      left.y + left.h < right.y || right.y + right.h < left.y
    );
  }

  function yieldNativePdfUi() {
    return new Promise(resolve => {
      if (typeof requestIdleCallback === "function") {
        requestIdleCallback(() => resolve(), { timeout: 32 });
      } else {
        setTimeout(resolve, 0);
      }
    });
  }

  App.invalidateNativePdfObjectSpatialIndex = function invalidateNativePdfObjectSpatialIndex(pageInfo) {
    if (!pageInfo) return;
    pageInfo.nativePdfObjectSpatialIndexRevision = Number(pageInfo.nativePdfObjectSpatialIndexRevision || 0) + 1;
    pageInfo.nativePdfObjectSpatialIndex = null;
    pageInfo.nativePdfObjectSpatialIndexPromise = null;
  };

  App.getNativePdfObjectSpatialIndex = function getNativePdfObjectSpatialIndex(pageInfo = App.getCurrentPage?.()) {
    const index = pageInfo?.nativePdfObjectSpatialIndex;
    const objects = pageInfo?.nativePdfObjects || [];
    if (!index || index.source !== objects || index.sourceLength !== objects.length) return null;
    if (index.transformKey !== getNativePdfSpatialTransformKey(pageInfo)) return null;
    return index;
  };

  App.buildNativePdfObjectSpatialIndex = function buildNativePdfObjectSpatialIndex(pageInfo = App.getCurrentPage?.(), options = {}) {
    if (!pageInfo?.nativePdfViewportTransform) return Promise.resolve(null);
    const ready = App.getNativePdfObjectSpatialIndex?.(pageInfo);
    if (ready) return Promise.resolve(ready);
    if (pageInfo.nativePdfObjectSpatialIndexPromise) return pageInfo.nativePdfObjectSpatialIndexPromise;

    const source = Array.isArray(pageInfo.nativePdfObjects) ? pageInfo.nativePdfObjects : [];
    const revision = Number(pageInfo.nativePdfObjectSpatialIndexRevision || 0);
    const transformKey = getNativePdfSpatialTransformKey(pageInfo);
    const cellSize = Math.max(16, Number(options.cellSize) || NATIVE_PDF_SPATIAL_CELL_SIZE);
    const yieldEvery = Math.max(1, Number(options.yieldEvery) || NATIVE_PDF_SPATIAL_CHUNK_SIZE);
    const yieldControl = typeof options.yieldControl === "function" ? options.yieldControl : yieldNativePdfUi;

    const promise = (async () => {
      const byId = new Map();
      const grid = new Map();
      const globalEntries = [];
      let minCellX = Infinity;
      let minCellY = Infinity;
      let maxCellX = -Infinity;
      let maxCellY = -Infinity;

      for (let index = 0; index < source.length; index += 1) {
        if (index > 0 && index % yieldEvery === 0) await yieldControl();
        if (Number(pageInfo.nativePdfObjectSpatialIndexRevision || 0) !== revision) return null;

        const object = source[index];
        if (!object || object.deleted) continue;
        const corners = App.getNativePdfObjectUiCorners?.(pageInfo, object) || [];
        const box = getNativePdfBoxFromCorners(corners);
        if (!box || corners.length !== 4 || ![box.x, box.y, box.w, box.h].every(Number.isFinite)) continue;

        const entry = { object, corners, box, sourceIndex: index, stroke:getStrokeGeometry(object,pageInfo) };
        byId.set(object.id, entry);
        const startX = Math.floor(box.x / cellSize);
        const startY = Math.floor(box.y / cellSize);
        const endX = Math.floor((box.x + box.w) / cellSize);
        const endY = Math.floor((box.y + box.h) / cellSize);
        const cellCount = Math.max(1, endX - startX + 1) * Math.max(1, endY - startY + 1);
        if (cellCount > NATIVE_PDF_MAX_GRID_CELLS_PER_OBJECT) {
          globalEntries.push(entry);
          continue;
        }

        minCellX = Math.min(minCellX, startX);
        minCellY = Math.min(minCellY, startY);
        maxCellX = Math.max(maxCellX, endX);
        maxCellY = Math.max(maxCellY, endY);
        for (let cellY = startY; cellY <= endY; cellY += 1) {
          for (let cellX = startX; cellX <= endX; cellX += 1) {
            const key = `${cellX}|${cellY}`;
            const bucket = grid.get(key);
            if (bucket) bucket.push(entry);
            else grid.set(key, [entry]);
          }
        }
      }

      if (Number(pageInfo.nativePdfObjectSpatialIndexRevision || 0) !== revision) return null;
      const spatialIndex = {
        source,
        sourceLength: source.length,
        transformKey,
        cellSize,
        byId,
        grid,
        globalEntries,
        minCellX,
        minCellY,
        maxCellX,
        maxCellY,
        count: byId.size
      };
      pageInfo.nativePdfObjectSpatialIndex = spatialIndex;
      return spatialIndex;
    })();

    pageInfo.nativePdfObjectSpatialIndexPromise = promise;
    const clearPromise = () => {
      if (pageInfo.nativePdfObjectSpatialIndexPromise === promise) {
        pageInfo.nativePdfObjectSpatialIndexPromise = null;
      }
    };
    promise.then(clearPromise, clearPromise);
    return promise;
  };

  App.scheduleNativePdfObjectSpatialIndexBuild = function scheduleNativePdfObjectSpatialIndexBuild(pageInfo = App.getCurrentPage?.()) {
    if (App.isNativePdfProtected?.(pageInfo) || !pageInfo?.nativePdfObjectsAnalyzed || !pageInfo.nativePdfViewportTransform) return null;
    return App.buildNativePdfObjectSpatialIndex?.(pageInfo)?.then(index => {
      if (index && App.getCurrentPage?.() === pageInfo && App.state.tool === "pdf-object") App.queueRenderOverlay?.();
      return index;
    }).catch(error => App.logDiagnosticError?.("Errore indice oggetti PDF", error));
  };

  App.queryNativePdfObjectSpatialIndex = function queryNativePdfObjectSpatialIndex(pageInfo, rect) {
    const index = App.getNativePdfObjectSpatialIndex?.(pageInfo);
    if (!index || !rect) return [];
    const query = {
      x: Math.min(Number(rect.x) || 0, (Number(rect.x) || 0) + (Number(rect.w) || 0)),
      y: Math.min(Number(rect.y) || 0, (Number(rect.y) || 0) + (Number(rect.h) || 0)),
      w: Math.abs(Number(rect.w) || 0),
      h: Math.abs(Number(rect.h) || 0)
    };
    const found = new Map();
    for (const entry of index.globalEntries) {
      if (!entry.object.deleted && nativePdfRectsIntersect(entry.box, query)) found.set(entry.object.id, entry);
    }

    if (Number.isFinite(index.minCellX)) {
      const startX = Math.max(index.minCellX, Math.floor(query.x / index.cellSize));
      const startY = Math.max(index.minCellY, Math.floor(query.y / index.cellSize));
      const endX = Math.min(index.maxCellX, Math.floor((query.x + query.w) / index.cellSize));
      const endY = Math.min(index.maxCellY, Math.floor((query.y + query.h) / index.cellSize));
      for (let cellY = startY; cellY <= endY; cellY += 1) {
        for (let cellX = startX; cellX <= endX; cellX += 1) {
          for (const entry of index.grid.get(`${cellX}|${cellY}`) || []) {
            if (!found.has(entry.object.id) && !entry.object.deleted && nativePdfRectsIntersect(entry.box, query)) {
              found.set(entry.object.id, entry);
            }
          }
        }
      }
    }
    return [...found.values()];
  };

  function nativePdfPointInPolygon(point, corners) {
    let inside = false;
    for (let index = 0, previous = corners.length - 1; index < corners.length; previous = index++) {
      const currentPoint = corners[index];
      const previousPoint = corners[previous];
      const intersects = ((currentPoint.y > point.y) !== (previousPoint.y > point.y)) &&
        point.x < (previousPoint.x - currentPoint.x) * (point.y - currentPoint.y) /
          ((previousPoint.y - currentPoint.y) || 0.0000001) + currentPoint.x;
      if (intersects) inside = !inside;
    }
    return inside;
  }

  function nativePdfPointToSegmentDistance(point, start, end) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (!lengthSquared) return Math.hypot(point.x - start.x, point.y - start.y);
    const ratio = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
    return Math.hypot(point.x - (start.x + ratio * dx), point.y - (start.y + ratio * dy));
  }

  function getStrokeGeometry(object,pageInfo) {
    if (!object.strokePoints) return null;
    const matrix = multiplyNativePdfMatrices(pageInfo.nativePdfViewportTransform,getNativePdfObjectTransform(object));
    const points = [];
    for(let i=0;i<object.strokePoints.length;i+=2) {
      points.push(App.transformPdfPoint(matrix,object.strokePoints[i],object.strokePoints[i+1]));
    }
    const radius = object.strokeRadius * Math.max(Math.hypot(matrix[0],matrix[1]),Math.hypot(matrix[2],matrix[3]));
    return {points,radius};
  }

  function strokeCrossesRect(stroke,rect) {
    const {points,radius}=stroke;
    for (let i=1;i<points.length;i++) {
      const start=points[i-1], end=points[i];
      let lo=0, hi=1;
      for (const axis of ["x","y"]) {
        const delta=end[axis]-start[axis];
        const from=rect[axis]-radius-start[axis];
        const to=from+(axis==="x" ? rect.w : rect.h)+2*radius;
        if (!delta) {
          if (from>0 || to<0) hi=-1;
        } else {
          lo=Math.max(lo,Math.min(from/delta,to/delta));
          hi=Math.min(hi,Math.max(from/delta,to/delta));
        }
      }
      if (lo<=hi) return true;
    }
    return false;
  }

  App.findNativePdfObjectAtPoint = function findNativePdfObjectAtPoint(point, pageInfo = App.getCurrentPage?.(), options = {}) {
    if (!point || !pageInfo) return null;
    if (!App.getNativePdfObjectSpatialIndex?.(pageInfo)) {
      App.scheduleNativePdfObjectSpatialIndexBuild?.(pageInfo);
      return null;
    }
    const tolerance = Math.max(0.25, Number(options.tolerance) || 5 / Math.max(0.1, App.state.zoom || 1));
    const candidates = App.queryNativePdfObjectSpatialIndex?.(pageInfo, {
      x: point.x - tolerance,
      y: point.y - tolerance,
      w: tolerance * 2,
      h: tolerance * 2
    }) || [];
    let best = null, nearest = Infinity;
    for (const entry of candidates) {
      const corners = entry.corners || [];
      let distance = Infinity;
      if (entry.stroke) {
        const {points,radius}=entry.stroke;
        for (let i=1;i<points.length;i++) {
          distance = Math.min(distance,nativePdfPointToSegmentDistance(point,points[i-1],points[i]));
        }
        distance=Math.max(0,distance-radius);
      } else {
        distance=nativePdfPointInPolygon(point,corners) ? 0 : Math.min(...corners.map((corner,index)=>
          nativePdfPointToSegmentDistance(point,corner,corners[(index+1)%corners.length])));
      }
      if (distance>tolerance || distance>nearest) continue;
      if (!best || distance<nearest || App.compareNativePdfPaintOrder(best.object,entry.object)<=0) {
        best=entry;
        nearest=distance;
      }
    }
    return best?.object || null;
  };

  App.updateNativePdfObjectHover = function updateNativePdfObjectHover(event) {
    const pageInfo = App.getCurrentPage?.();
    const canHitTest = App.state.tool === "pdf-object" && !App.state.drag && pageInfo &&
      !event.target?.closest?.(".native-pdf-selection-handle, .native-pdf-selection-rotate-handle") &&
      (App.isEventInsideStageWrap?.(event) ?? true);
    const point = canHitTest ? App.screenToPdfPoint?.(event) : null;
    const object = point ? App.findNativePdfObjectAtPoint?.(point, pageInfo) : null;
    const nextId = object?.id || null;
    App.els?.stage?.classList?.toggle("native-pdf-object-hit-cursor", !!nextId);
    App.els?.stageWrap?.classList?.toggle("native-pdf-object-hit-cursor", !!nextId);
    if (App.state.hoverNativePdfObjectId === nextId) return object;
    App.state.hoverNativePdfObjectId = nextId;
    App.queueRenderOverlay?.();
    return object;
  };

  App.selectAllNativePdfObjects = async function () {
    const pageInfo = App.getCurrentPage?.();
    if (!pageInfo || App.state.tool !== "pdf-object") return;
    try {
      await App.prepareNativePdfObjectsForPage(pageInfo, { silent: true });
      if (App.getCurrentPage?.() !== pageInfo || App.state.tool !== "pdf-object" ||
          App.isTextEntryActive?.() || App.isModalDialogActive?.()) return;
      const index = App.getNativePdfObjectSpatialIndex?.(pageInfo);
      const ids = index ? Array.from(index.byId.keys()) : (pageInfo.nativePdfObjects || [])
        .filter(object => object && !object.deleted && App.getNativePdfObjectUiBox?.(pageInfo, object))
        .map(object => object.id);
      const selected = App.setNativePdfObjectSelection(ids, { pageInfo, expandGroups: false });
      App.setStatus?.(`${selected.length} oggetti PDF originali selezionati`);
    } catch (error) {
      App.logDiagnosticError?.("Selezione oggetti PDF", error);
      App.setStatus?.("Impossibile selezionare gli oggetti PDF. Riprova dopo l'analisi della pagina.");
    }
  };

  App.selectNativePdfObject = function selectNativePdfObject(id, additive = false) {
    const pageInfo = App.getCurrentPage?.();
    const object = App.getNativePdfObjectById?.(id, pageInfo);
    if (!object) return false;

    const current = App.getSelectedNativePdfObjectIds?.(pageInfo) || [];
    const targetIds = App.getNativePdfObjectGroupIds?.(id, pageInfo) || [id];
    let ids;
    if (additive) {
      const removeTarget = targetIds.every(targetId => current.includes(targetId));
      ids = removeTarget
        ? current.filter(currentId => !targetIds.includes(currentId))
        : [...current, ...targetIds];
    } else {
      ids = targetIds;
    }

    const selected = App.setNativePdfObjectSelection?.(ids, {
      pageInfo,
      primaryId: ids.includes(id) ? id : ids.at(-1),
      expandGroups: false
    }) || ids;
    App.setStatus?.(selected.length > 1
      ? `${selected.length} oggetti PDF originali selezionati`
      : selected.length === 1
        ? `${object.label} selezionato · contenuto PDF originale`
        : "Selezione oggetti PDF annullata");
    return true;
  };

  App.startNativePdfObjectMoveById = function startNativePdfObjectMoveById(event, id) {
    if (event.button !== 0 || App.state.tool !== "pdf-object") return;
    const pageInfo = App.getCurrentPage?.();
    const object = App.getNativePdfObjectById?.(id, pageInfo);
    if (!object) return;

    event.preventDefault();
    event.stopPropagation();
    App.state.suppressNextStageClick = true;
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    if (additive) {
      App.selectNativePdfObject?.(id, true);
      return true;
    }

    if (!App.isNativePdfObjectSelected?.(id, pageInfo)) {
      App.selectNativePdfObject?.(id, false);
    } else {
      App.state.selectedNativePdfObjectId = id;
      App.renderOverlay?.();
    }

    const ids = App.getSelectedNativePdfObjectIds?.(pageInfo) || [id];
    const objects = getNativePdfObjectLookup(pageInfo);
    const originals = ids.map(objectId => {
      const selectedObject = objects.get(objectId);
      return selectedObject ? {
        id: objectId,
        transformPdf: getNativePdfObjectTransform(selectedObject)
      } : null;
    }).filter(Boolean);

    App.cancelPendingNativePdfObjectRender?.();
    App.state.drag = {
      type: "nativePdfObjectMove",
      id,
      ids: originals.map(item => item.id),
      originals,
      startX: event.clientX,
      startY: event.clientY,
      historyPushed: false,
      moved: false
    };
    return true;
  };

  App.startNativePdfObjectMove = function startNativePdfObjectMove(event) {
    return App.startNativePdfObjectMoveById?.(event, event.currentTarget?.dataset?.nativePdfObjectId);
  };

  App.updateNativePdfObjectMove = function updateNativePdfObjectMove(event) {
    const drag = App.state.drag;
    if (drag?.type !== "nativePdfObjectMove") return false;
    const pageInfo = App.getCurrentPage?.();
    if (!pageInfo) return true;
    const objects = getNativePdfObjectLookup(pageInfo);
    const originals = Array.isArray(drag.originals) ? drag.originals : [];
    if (!originals.some(item => {
      const object = objects.get(item.id);
      return object && !object.deleted;
    })) return true;

    const screenDx = event.clientX - drag.startX;
    const screenDy = event.clientY - drag.startY;
    if (!drag.historyPushed && Math.hypot(screenDx, screenDy) < (App.getDragThreshold?.() || 4)) return true;

    if (!drag.historyPushed) {
      App.pushHistory?.(originals.length > 1 ? "spostamento oggetti PDF originali" : "spostamento oggetto PDF originale");
      drag.historyPushed = true;
      drag.moved = true;
    }

    let dx = screenDx / Math.max(0.01, App.state.zoom || 1);
    let dy = screenDy / Math.max(0.01, App.state.zoom || 1);
    if (event.shiftKey) {
      if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    App.applyNativePdfSelectionTransform?.(pageInfo, originals, [1, 0, 0, 1, dx, dy]);
    App.queueRenderOverlay?.();
    App.setStatus?.(originals.length > 1
      ? `Anteprima posizione di ${originals.length} oggetti · rilascia per applicare`
      : "Anteprima posizione · rilascia per applicare al PDF originale");
    return true;
  };

  App.finishNativePdfObjectMove = async function finishNativePdfObjectMove() {
    const drag = App.state.drag;
    if (drag?.type !== "nativePdfObjectMove") return false;
    App.state.drag = null;

    if (!drag.moved) {
      App.renderOverlay?.();
      return true;
    }

    const pageInfo = App.getCurrentPage?.();
    App.cancelPendingNativePdfObjectRender?.();
    App.invalidateNativePdfObjectCache?.(pageInfo);
    App.invalidateNativePdfObjectSpatialIndex?.(pageInfo);
    App.scheduleNativePdfObjectSpatialIndexBuild?.(pageInfo);
    const count = Array.isArray(drag.ids) ? drag.ids.length : 1;
    App.markPageDirty?.(App.state.selectedPageIndex, { reason: count > 1 ? "oggetti PDF originali spostati" : "oggetto PDF originale spostato" });
    App.queueRenderOverlay?.();
    await App.renderCurrentPage?.({ preserveCanvas: true });
    App.queueThumbRender?.(App.state.selectedPageIndex, 30);
    App.setStatus?.(count > 1
      ? `${count} oggetti spostati nei content stream del PDF originale`
      : "Oggetto spostato nel content stream del PDF originale");
    return true;
  };

  App.resizeNativePdfSelectionBounds = function resizeNativePdfSelectionBounds(original, mode, dx, dy, preserveAspect = false) {
    if (!original) return null;
    const minSize = Math.max(0.5, 12 / Math.max(0.1, App.state.zoom || 1));
    let left = original.x;
    let top = original.y;
    let right = original.x + original.w;
    let bottom = original.y + original.h;

    if (mode.includes("w")) left = Math.min(right - minSize, original.x + dx);
    if (mode.includes("e")) right = Math.max(left + minSize, original.x + original.w + dx);
    if (mode.includes("n")) top = Math.min(bottom - minSize, original.y + dy);
    if (mode.includes("s")) bottom = Math.max(top + minSize, original.y + original.h + dy);

    let next = { x: left, y: top, w: right - left, h: bottom - top };
    if (preserveAspect && mode.length > 1) {
      if (typeof App.constrainResizeBoxAspect === "function") {
        next = App.constrainResizeBoxAspect(original, next, mode, minSize, minSize);
      } else {
        const ratio = Math.max(minSize, original.w) / Math.max(minSize, original.h);
        const widthFromHeight = next.h * ratio;
        const heightFromWidth = next.w / ratio;
        if (Math.abs(widthFromHeight - next.w) <= Math.abs(heightFromWidth - next.h)) {
          if (mode.includes("w")) next.x = original.x + original.w - widthFromHeight;
          next.w = widthFromHeight;
        } else {
          if (mode.includes("n")) next.y = original.y + original.h - heightFromWidth;
          next.h = heightFromWidth;
        }
      }
    }
    return next;
  };

  App.startResizeNativePdfSelection = function startResizeNativePdfSelection(event) {
    if (event.button !== 0 || App.state.tool !== "pdf-object") return false;
    const pageInfo = App.getCurrentPage?.();
    const objects = App.getSelectedNativePdfObjects?.(pageInfo) || [];
    const frame = App.getNativePdfSelectionFrame?.(pageInfo, objects);
    const mode = event.currentTarget?.dataset?.resize || event.target?.dataset?.resize;
    if (!pageInfo || !objects.length || !frame || !mode) return false;

    event.preventDefault();
    event.stopPropagation();
    App.cancelPendingNativePdfObjectRender?.();
    App.state.drag = {
      type: "nativePdfObjectResize",
      mode,
      ids: objects.map(object => object.id),
      originals: objects.map(object => ({ id: object.id, transformPdf: getNativePdfObjectTransform(object) })),
      frame: {
        matrix: [...frame.matrix],
        width: frame.width,
        height: frame.height
      },
      bounds: { x: 0, y: 0, w: frame.width, h: frame.height },
      startX: event.clientX,
      startY: event.clientY,
      historyPushed: false,
      changed: false
    };
    return true;
  };

  App.updateResizeNativePdfSelection = function updateResizeNativePdfSelection(event) {
    const drag = App.state.drag;
    const pageInfo = App.getCurrentPage?.();
    if (drag?.type !== "nativePdfObjectResize" || !pageInfo) return false;
    const viewportDx = (event.clientX - drag.startX) / Math.max(0.1, App.state.zoom || 1);
    const viewportDy = (event.clientY - drag.startY) / Math.max(0.1, App.state.zoom || 1);
    if (!drag.historyPushed && Math.hypot(viewportDx, viewportDy) < 0.5) return true;

    if (!drag.historyPushed) {
      App.pushHistory?.(drag.ids.length > 1 ? "ridimensionamento oggetti PDF originali" : "ridimensionamento oggetto PDF originale");
      drag.historyPushed = true;
    }

    const inverseFrame = invertNativePdfMatrix(drag.frame?.matrix);
    if (!inverseFrame) return true;
    const localDx = inverseFrame[0] * viewportDx + inverseFrame[2] * viewportDy;
    const localDy = inverseFrame[1] * viewportDx + inverseFrame[3] * viewportDy;
    const next = App.resizeNativePdfSelectionBounds?.(drag.bounds, drag.mode, localDx, localDy, !!event.shiftKey);
    if (!next) return true;
    const sx = next.w / Math.max(0.000001, drag.bounds.w);
    const sy = next.h / Math.max(0.000001, drag.bounds.h);
    const localMatrix = [sx, 0, 0, sy, next.x, next.y];
    const viewportMatrix = multiplyNativePdfMatrices(
      multiplyNativePdfMatrices(drag.frame.matrix, localMatrix),
      inverseFrame
    );
    App.applyNativePdfSelectionTransform?.(pageInfo, drag.originals, viewportMatrix);
    drag.changed = true;
    App.queueRenderOverlay?.();
    App.setStatus?.(drag.ids.length > 1
      ? `Ridimensionamento di ${drag.ids.length} oggetti PDF · rilascia per applicare`
      : "Ridimensionamento oggetto PDF · rilascia per applicare");
    return true;
  };

  App.getNativePdfPointerViewport = function getNativePdfPointerViewport(event, pageInfo = App.getCurrentPage?.()) {
    const stageRect = App.els?.stage?.getBoundingClientRect?.();
    const visible = App.getVisibleRect?.(pageInfo) || { x: 0, y: 0 };
    if (!stageRect) return null;
    const zoom = Math.max(0.1, App.state.zoom || 1);
    return {
      x: visible.x + (event.clientX - stageRect.left) / zoom,
      y: visible.y + (event.clientY - stageRect.top) / zoom
    };
  };

  App.startRotateNativePdfSelection = function startRotateNativePdfSelection(event) {
    if (event.button !== 0 || App.state.tool !== "pdf-object") return false;
    const pageInfo = App.getCurrentPage?.();
    const objects = App.getSelectedNativePdfObjects?.(pageInfo) || [];
    const frame = App.getNativePdfSelectionFrame?.(pageInfo, objects);
    const pointer = App.getNativePdfPointerViewport?.(event, pageInfo);
    if (!pageInfo || !objects.length || !frame || !pointer) return false;

    event.preventDefault();
    event.stopPropagation();
    const center = { ...frame.center };
    App.cancelPendingNativePdfObjectRender?.();
    App.state.drag = {
      type: "nativePdfObjectRotate",
      ids: objects.map(object => object.id),
      originals: objects.map(object => ({ id: object.id, transformPdf: getNativePdfObjectTransform(object) })),
      center,
      startAngle: Math.atan2(pointer.y - center.y, pointer.x - center.x) * 180 / Math.PI,
      historyPushed: false,
      changed: false,
      deltaAngle: 0
    };
    return true;
  };

  App.updateRotateNativePdfSelection = function updateRotateNativePdfSelection(event) {
    const drag = App.state.drag;
    const pageInfo = App.getCurrentPage?.();
    const pointer = App.getNativePdfPointerViewport?.(event, pageInfo);
    if (drag?.type !== "nativePdfObjectRotate" || !pageInfo || !pointer) return false;
    const pointerAngle = Math.atan2(pointer.y - drag.center.y, pointer.x - drag.center.x) * 180 / Math.PI;
    let deltaAngle = ((pointerAngle - drag.startAngle + 540) % 360) - 180;
    if (event.shiftKey) deltaAngle = Math.round(deltaAngle / 15) * 15;
    if (!drag.historyPushed && Math.abs(deltaAngle) < 0.25) return true;

    if (!drag.historyPushed) {
      App.pushHistory?.(drag.ids.length > 1 ? "rotazione oggetti PDF originali" : "rotazione oggetto PDF originale");
      drag.historyPushed = true;
    }

    const radians = deltaAngle * Math.PI / 180;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    const { x: centerX, y: centerY } = drag.center;
    const viewportMatrix = [
      cosine,
      sine,
      -sine,
      cosine,
      centerX - cosine * centerX + sine * centerY,
      centerY - sine * centerX - cosine * centerY
    ];
    App.applyNativePdfSelectionTransform?.(pageInfo, drag.originals, viewportMatrix);
    drag.changed = true;
    drag.deltaAngle = deltaAngle;
    App.queueRenderOverlay?.();
    App.setStatus?.(`${drag.ids.length > 1 ? `${drag.ids.length} oggetti` : "Oggetto"} · rotazione ${Math.round(deltaAngle * 10) / 10}°`);
    return true;
  };

  App.finishNativePdfObjectTransform = async function finishNativePdfObjectTransform(type, labels) {
    const drag = App.state.drag;
    if (drag?.type !== type) return false;
    App.state.drag = null;
    if (!drag.changed) {
      App.renderOverlay?.();
      return true;
    }

    const pageInfo = App.getCurrentPage?.();
    App.invalidateNativePdfObjectCache?.(pageInfo);
    App.invalidateNativePdfObjectSpatialIndex?.(pageInfo);
    App.scheduleNativePdfObjectSpatialIndexBuild?.(pageInfo);
    const wording = labels || {};
    App.markPageDirty?.(App.state.selectedPageIndex, {
      reason: drag.ids.length > 1 ? wording.reasonPlural : wording.reasonSingular
    });
    App.queueRenderOverlay?.();
    await App.renderCurrentPage?.({ preserveCanvas: true });
    App.queueThumbRender?.(App.state.selectedPageIndex, 30);
    App.updateNativePdfInspector?.();
    App.setStatus?.(drag.ids.length > 1
      ? `${drag.ids.length} oggetti PDF originali ${wording.plural}`
      : `Oggetto PDF originale ${wording.singular}`);
    return true;
  };

  App.finishResizeNativePdfSelection = async function finishResizeNativePdfSelection() {
    return App.finishNativePdfObjectTransform?.("nativePdfObjectResize", {
      singular: "ridimensionato",
      plural: "ridimensionati",
      reasonSingular: "oggetto PDF originale ridimensionato",
      reasonPlural: "oggetti PDF originali ridimensionati"
    });
  };

  App.finishRotateNativePdfSelection = async function finishRotateNativePdfSelection() {
    return App.finishNativePdfObjectTransform?.("nativePdfObjectRotate", {
      singular: "ruotato",
      plural: "ruotati",
      reasonSingular: "oggetto PDF originale ruotato",
      reasonPlural: "oggetti PDF originali ruotati"
    });
  };

  const NATIVE_PDF_DELETE_EFFECT_LIMIT = 24;
  const NATIVE_PDF_DELETE_FEEDBACK_DELAY = 300;

  App.shouldAnimateNativePdfObjectDeletion = function shouldAnimateNativePdfObjectDeletion(count) {
    if (!Number.isFinite(count) || count < 1 || count > NATIVE_PDF_DELETE_EFFECT_LIMIT) return false;
    return !(typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  };

  App.createNativePdfDeleteProgress = function createNativePdfDeleteProgress() {
    if (typeof document === "undefined") return null;
    let progress = document.getElementById("nativePdfDeleteProgress");
    if (progress) return progress;

    progress = document.createElement("div");
    progress.id = "nativePdfDeleteProgress";
    progress.className = "native-pdf-delete-progress";
    progress.setAttribute("role", "status");
    progress.setAttribute("aria-live", "polite");
    progress.setAttribute("aria-atomic", "true");
    progress.innerHTML = `
      <span class="native-pdf-delete-spinner" aria-hidden="true"></span>
      <span class="native-pdf-delete-copy">
        <strong data-delete-progress-phase>Preparazione eliminazione</strong>
        <span data-delete-progress-meta>Fase 1 di 3</span>
      </span>
      <span class="native-pdf-delete-steps" aria-hidden="true">
        <i></i><i></i><i></i>
      </span>
    `;

    const host = App.els?.stageWrap?.closest?.(".workspace") || document.body;
    host.appendChild(progress);
    return progress;
  };

  App.showNativePdfDeleteProgress = function showNativePdfDeleteProgress() {
    const operation = App.nativePdfDeleteProgress;
    if (!operation?.active) return false;
    const progress = App.createNativePdfDeleteProgress?.();
    if (!progress) return false;
    operation.visible = true;
    progress.classList.add("is-visible");
    return true;
  };

  App.updateNativePdfDeleteProgress = function updateNativePdfDeleteProgress(phase, step = 1) {
    const operation = App.nativePdfDeleteProgress;
    if (!operation?.active) return;
    operation.step = Math.max(1, Math.min(3, Number(step) || 1));
    operation.phase = phase;

    const progress = typeof document !== "undefined" ? document.getElementById("nativePdfDeleteProgress") : null;
    if (!progress) return;
    const phaseNode = progress.querySelector("[data-delete-progress-phase]");
    const metaNode = progress.querySelector("[data-delete-progress-meta]");
    if (phaseNode) phaseNode.textContent = phase;
    if (metaNode) {
      const objectLabel = operation.count === 1 ? "1 oggetto" : `${operation.count} oggetti`;
      metaNode.textContent = `${objectLabel} · fase ${operation.step} di 3`;
    }
    progress.querySelectorAll(".native-pdf-delete-steps i").forEach((node, index) => {
      node.classList.toggle("is-complete", index < operation.step);
    });
  };

  App.setNativePdfDeleteBusy = function setNativePdfDeleteBusy(isBusy) {
    const stageWrap = App.els?.stageWrap;
    const deleteButton = App.els?.nativePdfDeleteBtn;
    stageWrap?.classList?.toggle?.("native-pdf-delete-busy", !!isBusy);
    stageWrap?.setAttribute?.("aria-busy", isBusy ? "true" : "false");

    if (!deleteButton) return;
    const label = deleteButton.querySelector?.(".action-label");
    if (isBusy) {
      deleteButton.dataset.deletePreviousLabel = label?.textContent || "Elimina";
      deleteButton.disabled = true;
      deleteButton.setAttribute("aria-busy", "true");
      if (label) label.textContent = "Elimino…";
    } else {
      deleteButton.removeAttribute("aria-busy");
      if (label) label.textContent = deleteButton.dataset.deletePreviousLabel || "Elimina";
      delete deleteButton.dataset.deletePreviousLabel;
      App.updateNativePdfInspector?.();
    }
  };

  App.beginNativePdfDeleteProgress = function beginNativePdfDeleteProgress(count, options = {}) {
    if (App.nativePdfDeleteProgress?.active) return false;
    clearTimeout(App.nativePdfDeleteProgress?.hideTimer);
    if (typeof document !== "undefined") {
      document.getElementById("nativePdfDeleteProgress")?.classList.remove("is-visible");
    }
    App.nativePdfDeleteProgress = {
      active: true,
      visible: false,
      count,
      phase: "Preparazione eliminazione",
      step: 1,
      showTimer: null,
      hideTimer: null
    };
    App.setNativePdfDeleteBusy?.(true);
    App.updateNativePdfDeleteProgress?.("Preparazione eliminazione", 1);

    if (typeof document !== "undefined") {
      if (options.immediate === true) {
        App.showNativePdfDeleteProgress?.();
        App.updateNativePdfDeleteProgress?.("Preparazione eliminazione", 1);
      } else {
        App.nativePdfDeleteProgress.showTimer = setTimeout(() => {
          App.showNativePdfDeleteProgress?.();
          App.updateNativePdfDeleteProgress?.(App.nativePdfDeleteProgress?.phase || "Eliminazione in corso", App.nativePdfDeleteProgress?.step || 1);
        }, NATIVE_PDF_DELETE_FEEDBACK_DELAY);
      }
    }
    return true;
  };

  App.finishNativePdfDeleteProgress = function finishNativePdfDeleteProgress() {
    const operation = App.nativePdfDeleteProgress;
    if (!operation) return;
    clearTimeout(operation.showTimer);
    App.updateNativePdfDeleteProgress?.("Eliminazione completata", 3);
    operation.active = false;
    App.setNativePdfDeleteBusy?.(false);

    const progress = typeof document !== "undefined" ? document.getElementById("nativePdfDeleteProgress") : null;
    if (!progress) return;
    if (operation.visible) {
      operation.hideTimer = setTimeout(() => progress.classList.remove("is-visible"), 320);
    } else {
      progress.classList.remove("is-visible");
    }
  };

  App.yieldNativePdfDeleteUi = function yieldNativePdfDeleteUi() {
    if (typeof requestAnimationFrame === "function") {
      return new Promise(resolve => requestAnimationFrame(() => resolve()));
    }
    return new Promise(resolve => setTimeout(resolve, 0));
  };

  App.captureNativePdfObjectDisintegration = function captureNativePdfObjectDisintegration(objects, pageInfo = App.getCurrentPage?.()) {
    if (typeof document === "undefined" || !pageInfo || !Array.isArray(objects) || !objects.length) return null;
    if (!App.shouldAnimateNativePdfObjectDeletion?.(objects.length)) return null;

    const canvas = App.els?.canvas;
    const visible = App.getVisibleRect?.(pageInfo);
    const zoom = Math.max(0.1, Number(App.state?.zoom) || 1);
    const cssWidth = canvas?.clientWidth || parseFloat(canvas?.style?.width) || 0;
    const cssHeight = canvas?.clientHeight || parseFloat(canvas?.style?.height) || 0;
    if (!canvas || !visible || canvas.width < 1 || canvas.height < 1 || cssWidth < 1 || cssHeight < 1) return null;

    const scaleX = canvas.width / cssWidth;
    const scaleY = canvas.height / cssHeight;
    const captures = [];
    const geometries = [];

    for (const object of objects) {
      const corners = App.getNativePdfObjectUiCorners?.(pageInfo, object) || [];
      if (corners.length !== 4) continue;
      const screenPoints = getNativePdfScreenPoints(corners, visible, zoom);
      const bounds = getNativePdfScreenBounds(screenPoints);
      if (!bounds) continue;

      const left = Math.max(0, bounds.x);
      const top = Math.max(0, bounds.y);
      const right = Math.min(cssWidth, bounds.x + bounds.w);
      const bottom = Math.min(cssHeight, bounds.y + bounds.h);
      const width = right - left;
      const height = bottom - top;
      if (width < 1 || height < 1) continue;

      geometries.push({ objectId: object.id, screenPoints, left, top, width, height });
    }

    if (!geometries.length) return null;

    const captureGeometry = geometry => {
      const { objectId = null, screenPoints = null, left, top, width, height } = geometry;

      const snapshot = document.createElement("canvas");
      snapshot.width = Math.max(1, Math.ceil(width * scaleX));
      snapshot.height = Math.max(1, Math.ceil(height * scaleY));
      const context = snapshot.getContext("2d", { willReadFrequently: true });
      if (!context) return;

      if (screenPoints) {
        const localScaleX = snapshot.width / width;
        const localScaleY = snapshot.height / height;
        context.save();
        context.beginPath();
        screenPoints.forEach((point, index) => {
          const x = (point.x - left) * localScaleX;
          const y = (point.y - top) * localScaleY;
          if (index === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.closePath();
        context.clip();
      }
      context.drawImage(
        canvas,
        left * scaleX,
        top * scaleY,
        width * scaleX,
        height * scaleY,
        0,
        0,
        snapshot.width,
        snapshot.height
      );
      if (screenPoints) context.restore();
      captures.push({ objectId, left, top, width, height, snapshot });
    };

    if (geometries.length > 16) {
      const left = Math.min(...geometries.map(geometry => geometry.left));
      const top = Math.min(...geometries.map(geometry => geometry.top));
      const right = Math.max(...geometries.map(geometry => geometry.left + geometry.width));
      const bottom = Math.max(...geometries.map(geometry => geometry.top + geometry.height));
      captureGeometry({ left, top, width: right - left, height: bottom - top });
    } else {
      geometries.forEach(captureGeometry);
    }

    return captures.length ? { captures, pageId: pageInfo.id } : null;
  };

  App.playNativePdfObjectDisintegration = function playNativePdfObjectDisintegration(effect, pageInfo = App.getCurrentPage?.()) {
    if (typeof document === "undefined" || !effect?.captures?.length || !pageInfo || effect.pageId !== pageInfo.id) return false;
    const canvas = App.els?.canvas;
    const stage = App.els?.stage;
    const cssWidth = canvas?.clientWidth || parseFloat(canvas?.style?.width) || 0;
    const cssHeight = canvas?.clientHeight || parseFloat(canvas?.style?.height) || 0;
    if (!canvas || !stage || canvas.width < 1 || canvas.height < 1 || cssWidth < 1 || cssHeight < 1) return false;

    const scaleX = canvas.width / cssWidth;
    const scaleY = canvas.height / cssHeight;
    const layer = document.createElement("div");
    layer.className = "native-pdf-disintegration-layer";
    layer.setAttribute("aria-hidden", "true");
    const totalBudget = 180;
    const fragmentsPerCapture = Math.max(1, Math.floor(totalBudget / effect.captures.length));
    let fragmentCount = 0;

    effect.captures.forEach((capture, captureIndex) => {
      const comparison = document.createElement("canvas");
      comparison.width = capture.snapshot.width;
      comparison.height = capture.snapshot.height;
      const comparisonContext = comparison.getContext("2d", { willReadFrequently: true });
      const snapshotContext = capture.snapshot.getContext("2d", { willReadFrequently: true });
      if (!comparisonContext || !snapshotContext) return;

      comparisonContext.drawImage(
        canvas,
        capture.left * scaleX,
        capture.top * scaleY,
        capture.width * scaleX,
        capture.height * scaleY,
        0,
        0,
        comparison.width,
        comparison.height
      );

      try {
        const original = snapshotContext.getImageData(0, 0, capture.snapshot.width, capture.snapshot.height);
        const current = comparisonContext.getImageData(0, 0, comparison.width, comparison.height);
        for (let offset = 0; offset < original.data.length; offset += 4) {
          const difference = Math.max(
            Math.abs(original.data[offset] - current.data[offset]),
            Math.abs(original.data[offset + 1] - current.data[offset + 1]),
            Math.abs(original.data[offset + 2] - current.data[offset + 2]),
            Math.abs(original.data[offset + 3] - current.data[offset + 3])
          );
          original.data[offset + 3] = Math.round(original.data[offset + 3] * Math.min(1, difference / 22));
        }
        snapshotContext.putImageData(original, 0, 0);
      } catch {
        // If pixel comparison is unavailable, the clipped snapshot still provides a graceful dissolve.
      }

      const aspect = Math.max(0.2, Math.min(5, capture.width / capture.height));
      const columns = Math.max(1, Math.min(12, Math.round(Math.sqrt(fragmentsPerCapture * aspect))));
      const rows = Math.max(1, Math.min(12, Math.ceil(fragmentsPerCapture / columns)));

      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          if (fragmentCount >= totalBudget) break;
          const sourceLeft = Math.floor(column * capture.snapshot.width / columns);
          const sourceTop = Math.floor(row * capture.snapshot.height / rows);
          const sourceRight = Math.ceil((column + 1) * capture.snapshot.width / columns);
          const sourceBottom = Math.ceil((row + 1) * capture.snapshot.height / rows);
          const sourceWidth = Math.max(1, sourceRight - sourceLeft);
          const sourceHeight = Math.max(1, sourceBottom - sourceTop);
          const image = snapshotContext.getImageData(sourceLeft, sourceTop, sourceWidth, sourceHeight);
          let hasVisiblePixel = false;
          for (let alpha = 3; alpha < image.data.length; alpha += 16) {
            if (image.data[alpha] > 8) {
              hasVisiblePixel = true;
              break;
            }
          }
          if (!hasVisiblePixel) continue;

          const fragment = document.createElement("canvas");
          fragment.className = "native-pdf-disintegration-fragment";
          fragment.width = sourceWidth;
          fragment.height = sourceHeight;
          fragment.getContext("2d")?.putImageData(image, 0, 0);
          const cssLeft = capture.left + column * capture.width / columns;
          const cssTop = capture.top + row * capture.height / rows;
          const cssFragmentWidth = capture.width / columns;
          const cssFragmentHeight = capture.height / rows;
          fragment.style.left = `${cssLeft}px`;
          fragment.style.top = `${cssTop}px`;
          fragment.style.width = `${cssFragmentWidth}px`;
          fragment.style.height = `${cssFragmentHeight}px`;

          const seed = (captureIndex + 1) * 97 + row * 31 + column * 53;
          fragment.style.setProperty("--dust-x", `${14 + seed % 48}px`);
          fragment.style.setProperty("--dust-y", `${-48 + seed % 38}px`);
          fragment.style.setProperty("--dust-rotation", `${-38 + seed % 77}deg`);
          fragment.style.setProperty("--dust-delay", `${seed % 8 * 14}ms`);
          fragment.style.setProperty("--dust-duration", `${520 + seed % 130}ms`);
          layer.appendChild(fragment);
          fragmentCount += 1;
        }
      }
    });

    if (!fragmentCount) return false;
    stage.appendChild(layer);
    void layer.offsetWidth;
    layer.classList.add("is-active");
    const removeLayer = () => layer.remove();
    const lastFragment = layer.lastElementChild;
    lastFragment?.addEventListener?.("animationend", removeLayer, { once: true });
    window.setTimeout?.(removeLayer, 900);
    return true;
  };

  App.deleteSelectedNativePdfObject = async function deleteSelectedNativePdfObject() {
    if (App.nativePdfDeleteProgress?.active) {
      App.showToast?.("Eliminazione già in corso", "warning");
      return false;
    }

    const pageInfo = App.getCurrentPage?.();
    const objects = App.getSelectedNativePdfObjects?.(pageInfo) || [];
    if (!pageInfo || !objects.length) return false;
    const count = objects.length;

    if (App.getSetting?.("confirmDeleteObjects") === true) {
      const confirmed = await App.showCustomConfirm?.(count > 1
        ? `Vuoi eliminare ${count} elementi dai content stream del PDF originale?`
        : "Vuoi eliminare questo elemento dal content stream del PDF originale?", {
        title: count > 1 ? "Elimina oggetti PDF originali" : "Elimina oggetto PDF originale",
        confirmText: "Elimina",
        type: "danger",
        danger: true
      });
      if (!confirmed) return false;
    }

    const useDisintegration = App.shouldAnimateNativePdfObjectDeletion?.(count) === true;
    App.beginNativePdfDeleteProgress?.(count, { immediate: !useDisintegration });

    try {
      if (!useDisintegration) await App.yieldNativePdfDeleteUi?.();
      const disintegration = useDisintegration
        ? App.captureNativePdfObjectDisintegration?.(objects, pageInfo)
        : null;

      if (App.getCurrentPage?.() !== pageInfo || App.isNativePdfProtected?.(pageInfo)) return false;
      App.pushHistory?.(count > 1 ? "eliminazione oggetti PDF originali" : "eliminazione oggetto PDF originale", { pageOnly: true });
      App.cancelPendingNativePdfObjectRender?.();
      objects.forEach(object => { object.deleted = true; });
      App.clearNativePdfObjectSelection?.(false);
      App.invalidateNativePdfObjectCache?.(pageInfo);
      App.markPageDirty?.(App.state.selectedPageIndex, { reason: count > 1 ? "oggetti PDF originali eliminati" : "oggetto PDF originale eliminato" });
      App.renderOverlay?.();
      App.updateNativePdfDeleteProgress?.("Preparazione pagina in background", 2);
      if (!useDisintegration) await App.yieldNativePdfDeleteUi?.();
      await App.renderCurrentPage?.({ preserveCanvas: true });
      if (App.getCurrentPage?.() !== pageInfo) return true;
      App.playNativePdfObjectDisintegration?.(disintegration, pageInfo);
      App.queueThumbRender?.(App.state.selectedPageIndex, 30);
      App.setStatus?.(count > 1
        ? `${count} oggetti eliminati dai content stream del PDF originale`
        : "Oggetto eliminato dal content stream del PDF originale");
    } finally {
      App.finishNativePdfDeleteProgress?.();
    }

    App.showToast?.(count > 1 ? `${count} oggetti eliminati` : "Oggetto eliminato", "info", {
      actionLabel: "Annulla",
      duration: 6500,
      onAction: async () => App.undoLast?.()
    });
    return true;
  };

  App.nudgeSelectedNativePdfObject = async function nudgeSelectedNativePdfObject(key, step = 1) {
    const pageInfo = App.getCurrentPage?.();
    const objects = App.getSelectedNativePdfObjects?.(pageInfo) || [];
    if (!pageInfo || !objects.length || App.state.tool !== "pdf-object") return false;

    let dx = 0;
    let dy = 0;
    if (key === "ArrowLeft") dx = -step;
    if (key === "ArrowRight") dx = step;
    if (key === "ArrowUp") dy = -step;
    if (key === "ArrowDown") dy = step;
    if (!dx && !dy) return false;

    App.pushHistory?.(objects.length > 1 ? "spostamento preciso oggetti PDF originali" : "spostamento preciso oggetto PDF originale");
    const originals = objects.map(object => ({ id: object.id, transformPdf: getNativePdfObjectTransform(object) }));
    App.applyNativePdfSelectionTransform?.(pageInfo, originals, [1, 0, 0, 1, dx, dy]);
    App.invalidateNativePdfObjectCache?.(pageInfo);
    App.invalidateNativePdfObjectSpatialIndex?.(pageInfo);
    App.scheduleNativePdfObjectSpatialIndexBuild?.(pageInfo);
    App.markPageDirty?.(App.state.selectedPageIndex, { reason: objects.length > 1 ? "oggetti PDF originali spostati" : "oggetto PDF originale spostato" });
    App.renderOverlay?.();
    App.scheduleNativePdfObjectRender?.(pageInfo, 100);
    App.setStatus?.(objects.length > 1
      ? `${objects.length} oggetti PDF originali spostati di ${step}px`
      : `Oggetto PDF originale spostato di ${step}px`);
    return true;
  };

  App.getNativePdfObjectMarqueeCandidateIds = function getNativePdfObjectMarqueeCandidateIds(box = App.state.selectionBox) {
    const pageInfo = App.getCurrentPage?.();
    if (!pageInfo || !box?.nativePdfObjects) return [];

    const rect = App.normalizeRect(box.start.x, box.start.y, box.current.x, box.current.y);
    const containMode = (box.current.x - box.start.x) >= 0;
    const spatialIndex = App.getNativePdfObjectSpatialIndex?.(pageInfo);
    if (!spatialIndex) App.scheduleNativePdfObjectSpatialIndexBuild?.(pageInfo);
    const candidates = spatialIndex
      ? App.queryNativePdfObjectSpatialIndex(pageInfo, rect)
      : (pageInfo.nativePdfObjects || []).length <= NATIVE_PDF_DOM_HITBOX_LIMIT
        ? (pageInfo.nativePdfObjects || []).filter(object => object && !object.deleted).map(object => ({
          object,
          box: App.getNativePdfObjectUiBox?.(pageInfo, object)
        }))
        : [];
    return candidates
      .filter(entry => {
        const objectBox = entry.box;
        if (!objectBox) return false;
        if (containMode) {
          return objectBox.x >= rect.x && objectBox.y >= rect.y &&
            objectBox.x + objectBox.w <= rect.x + rect.w &&
            objectBox.y + objectBox.h <= rect.y + rect.h;
        }
        const stroke=entry.stroke || getStrokeGeometry(entry.object,pageInfo);
        if (stroke) return strokeCrossesRect(stroke,rect);
        return !(objectBox.x + objectBox.w < rect.x || objectBox.x > rect.x + rect.w ||
          objectBox.y + objectBox.h < rect.y || objectBox.y > rect.y + rect.h);
      })
      .map(entry => entry.object.id);
  };

  App.startNativePdfObjectMarquee = function startNativePdfObjectMarquee(event) {
    if (event.button !== 0 || App.state.tool !== "pdf-object") return false;
    const point = App.screenToPdfPoint?.(event);
    if (!point) return false;

    event.preventDefault();
    App.state.drag = {
      type: "nativePdfObjectMarquee",
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      additive: !!(event.shiftKey || event.ctrlKey || event.metaKey),
      originalIds: App.getSelectedNativePdfObjectIds?.() || []
    };
    App.state.selectionBox = { start: point, current: point, nativePdfObjects: true };
    return true;
  };

  App.updateNativePdfObjectMarquee = function updateNativePdfObjectMarquee(event) {
    if (App.state.drag?.type !== "nativePdfObjectMarquee" || !App.state.selectionBox) return false;
    const point = App.screenToPdfPoint?.(event);
    if (!point) return true;

    App.state.selectionBox.current = point;
    App.state.drag.moved = Math.hypot(event.clientX - App.state.drag.startX, event.clientY - App.state.drag.startY) > 4;
    App.queueRenderOverlay?.();
    return true;
  };

  App.finishNativePdfObjectMarquee = function finishNativePdfObjectMarquee() {
    const drag = App.state.drag;
    const box = App.state.selectionBox;
    App.state.drag = null;
    App.state.selectionBox = null;

    if (!box || !drag?.moved) {
      App.renderOverlay?.();
      return false;
    }

    const candidateIds = App.getNativePdfObjectMarqueeCandidateIds?.(box) || [];
    const ids = drag.additive
      ? [...new Set([...(drag.originalIds || []), ...candidateIds])]
      : candidateIds;
    App.state.suppressNextStageClick = true;
    App.setNativePdfObjectSelection?.(ids, { render: false, primaryId: ids.at(-1) });
    App.renderOverlay?.();

    const containMode = (box.current.x - box.start.x) >= 0;
    App.setStatus?.(ids.length
      ? `${ids.length} oggetti PDF originali selezionati (${containMode ? "contenuti" : "intersecati"})`
      : "Nessun oggetto PDF originale nella selezione");
    return true;
  };

  App.getSelectedNativePdfGroupState = function getSelectedNativePdfGroupState(pageInfo = App.getCurrentPage?.()) {
    const objects = App.getSelectedNativePdfObjects?.(pageInfo) || [];
    const groupId = objects.length > 1 ? objects[0]?.nativePdfGroupId : null;
    const isSingleGroup = !!groupId && objects.every(object => object.nativePdfGroupId === groupId);
    return { objects, groupId: isSingleGroup ? groupId : null, isSingleGroup };
  };

  App.toggleSelectedNativePdfObjectGroup = function toggleSelectedNativePdfObjectGroup() {
    const pageInfo = App.getCurrentPage?.();
    const groupState = App.getSelectedNativePdfGroupState?.(pageInfo);
    const objects = groupState?.objects || [];
    if (pageInfo && objects.length===1 && objects[0].vectorParts?.length>1) {
      App.pushHistory?.("separazione testo vettoriale");
      const {vectorParts,...parent}=objects[0];
      const pieces=vectorParts.map(part=>({
        ...parent,...part,kind:"vector",label:"Tratto vettoriale",nativePdfGroupId:null
      }));
      pageInfo.nativePdfObjects=pageInfo.nativePdfObjects.flatMap(o=>o===objects[0] ? pieces : [o]);
      pageInfo.nativePdfObjectsTotalDetected=pageInfo.nativePdfObjects.length;
      App.invalidateNativePdfObjectSpatialIndex?.(pageInfo);
      App.scheduleNativePdfObjectSpatialIndexBuild?.(pageInfo);
      App.setNativePdfObjectSelection(pieces.map(piece=>piece.id));
      App.scheduleLocalBackup?.();
      App.updateNativePdfInspector?.();
      App.setStatus?.(`Testo separato in ${pieces.length} tratti. Premi Esc per selezionarne uno.`);
      return true;
    }
    if (!pageInfo || objects.length < 2) return false;

    if (groupState.isSingleGroup) {
      App.pushHistory?.("separazione gruppo oggetti PDF originali");
      objects.forEach(object => { delete object.nativePdfGroupId; });
      App.setStatus?.(`${objects.length} oggetti PDF separati`);
    } else {
      App.pushHistory?.("raggruppamento oggetti PDF originali");
      const groupId = `pdf-native-group-${App.uid?.() || Date.now()}`;
      objects.forEach(object => { object.nativePdfGroupId = groupId; });
      App.setStatus?.(`${objects.length} oggetti PDF raggruppati · ora si muovono assieme`);
    }

    App.scheduleLocalBackup?.();
    App.renderOverlay?.();
    App.updateNativePdfInspector?.();
    return true;
  };

  App.updateNativePdfInspector = function updateNativePdfInspector(objects = App.getSelectedNativePdfObjects?.() || []) {
    const count = objects.length;
    const groupState = App.getSelectedNativePdfGroupState?.();
    const single = count === 1 ? objects[0] : null;

    App.setInspectorSectionTitle?.("pdf-object", count > 1
      ? `${count} oggetti PDF originali`
      : single?.label || "Oggetto PDF originale");

    if (App.els?.nativePdfSelectionCount) {
      App.els.nativePdfSelectionCount.textContent = count === 1
        ? "1 oggetto selezionato"
        : `${count} oggetti selezionati`;
    }
    if (App.els?.nativePdfSelectionHint) {
      App.els.nativePdfSelectionHint.textContent = count > 1
        ? "Le maniglie trasformano l’intera selezione mantenendo invariati ordine e aspetto originali nel PDF."
        : single?.vectorParts
          ? "Scritta composta da tracciati. Puoi spostarla, ridimensionarla o separarne i tratti. I caratteri non sono copiabili."
        : single?.kind === "text"
          ? "Il testo viene trattato come un oggetto: font e colori originali restano invariati."
          : "Le maniglie modificano direttamente questo elemento nel content stream originale.";
    }

    const editButton = App.els?.nativePdfEditBtn;
    const groupButton = App.els?.nativePdfGroupBtn;
    const deleteButton = App.els?.nativePdfDeleteBtn;
    if (editButton) editButton.disabled = count === 0;
    if (deleteButton) deleteButton.disabled = count === 0;
    if (groupButton) {
      const canSplit = single?.vectorParts?.length > 1;
      groupButton.disabled = count < 2 && !canSplit;
      groupButton.classList.toggle("action-hidden", groupButton.disabled);
      const label = groupButton.querySelector(".action-label");
      const ungroup = canSplit || !!groupState?.isSingleGroup;
      if (label) label.textContent = ungroup ? "Separa" : "Raggruppa";
      groupButton.title = ungroup
        ? "Separa gli oggetti PDF originali selezionati"
        : "Raggruppa gli oggetti PDF originali selezionati";
      groupButton.setAttribute("aria-label", groupButton.title);
    }
  };

  App.focusNativePdfObjectEditor = function focusNativePdfObjectEditor() {
    const objects = App.getSelectedNativePdfObjects?.() || [];
    if (!objects.length) return false;
    App.renderOverlay?.();
    const focusSelection = () => {
      const box = App.els?.overlay?.querySelector?.(".native-pdf-selection-box");
      if (!box) return;
      box.focus?.({ preventScroll: true });
      box.classList.add("is-emphasized");
      window.setTimeout?.(() => box.classList.remove("is-emphasized"), 380);
    };
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(focusSelection);
    else focusSelection();
    App.setStatus?.(objects.length > 1
      ? `Modifica diretta di ${objects.length} oggetti PDF originali`
      : "Modifica diretta dell’oggetto PDF originale");
    return true;
  };

  function getNativePdfScreenPoints(corners, visible, zoom) {
    return (corners || []).map(point => ({
      x: (point.x - visible.x) * zoom,
      y: (point.y - visible.y) * zoom
    }));
  }

  function getNativePdfScreenBounds(points) {
    if (!points?.length) return null;
    const minX = Math.min(...points.map(point => point.x));
    const minY = Math.min(...points.map(point => point.y));
    const maxX = Math.max(...points.map(point => point.x));
    const maxY = Math.max(...points.map(point => point.y));
    return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
  }

  function appendNativePdfPolygon(container, points, className, connector = null, open = false) {
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.classList.add(className);
    svg.setAttribute("viewBox", `0 0 ${Math.max(1, container.offsetWidth || parseFloat(container.style.width) || 1)} ${Math.max(1, container.offsetHeight || parseFloat(container.style.height) || 1)}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");

    if (connector) {
      const line = document.createElementNS(namespace, "line");
      line.classList.add("native-pdf-frame-connector");
      line.setAttribute("x1", String(connector.from.x));
      line.setAttribute("y1", String(connector.from.y));
      line.setAttribute("x2", String(connector.to.x));
      line.setAttribute("y2", String(connector.to.y));
      svg.appendChild(line);
    }

    const polygonPoints = points.map(point => `${point.x},${point.y}`).join(" ");
    const halo = document.createElementNS(namespace, "polygon");
    halo.classList.add("native-pdf-frame-halo");
    halo.setAttribute("points", polygonPoints);
    svg.appendChild(halo);
    const outline = document.createElementNS(namespace, open ? "polyline" : "polygon");
    if (open) outline.style.fill="none";
    outline.classList.add("native-pdf-frame-outline");
    outline.setAttribute("points", polygonPoints);
    svg.appendChild(outline);
    container.appendChild(svg);
    return svg;
  }

  function setNativePdfHandlePosition(handle, point, bounds) {
    handle.style.left = `${point.x - bounds.x}px`;
    handle.style.top = `${point.y - bounds.y}px`;
    handle.style.right = "auto";
    handle.style.bottom = "auto";
    handle.style.transform = "translate(-50%, -50%)";
  }

  App.renderNativePdfSelectionBox = function renderNativePdfSelectionBox(items, visible, pageInfo = App.getCurrentPage?.()) {
    if (!Array.isArray(items) || !items.length || !visible) return;
    const frame = App.getNativePdfSelectionFrame?.(pageInfo, items.map(item => item.object));
    if (!frame) return;
    const zoom = Math.max(0.1, App.state.zoom || 1);
    const screenPoints = getNativePdfScreenPoints(frame.corners, visible, zoom);
    const screenBounds = getNativePdfScreenBounds(screenPoints);
    if (!screenBounds) return;
    const relativePoints = screenPoints.map(point => ({ x: point.x - screenBounds.x, y: point.y - screenBounds.y }));
    const topMidpoint = {
      x: (screenPoints[0].x + screenPoints[1].x) / 2,
      y: (screenPoints[0].y + screenPoints[1].y) / 2
    };
    const center = {
      x: screenPoints.reduce((sum, point) => sum + point.x, 0) / 4,
      y: screenPoints.reduce((sum, point) => sum + point.y, 0) / 4
    };
    const outwardLength = Math.hypot(topMidpoint.x - center.x, topMidpoint.y - center.y) || 1;
    const rotatePoint = {
      x: topMidpoint.x + (topMidpoint.x - center.x) / outwardLength * 38,
      y: topMidpoint.y + (topMidpoint.y - center.y) / outwardLength * 38
    };

    const box = document.createElement("div");
    box.className = `native-pdf-selection-box is-oriented${items.length > 1 ? " is-multiple" : ""}`;
    box.tabIndex = -1;
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", items.length > 1
      ? `Selezione di ${items.length} oggetti PDF originali`
      : "Oggetto PDF originale selezionato");
    box.style.left = `${screenBounds.x}px`;
    box.style.top = `${screenBounds.y}px`;
    box.style.width = `${screenBounds.w}px`;
    box.style.height = `${screenBounds.h}px`;
    appendNativePdfPolygon(box, relativePoints, "native-pdf-selection-frame", {
      from: { x: topMidpoint.x - screenBounds.x, y: topMidpoint.y - screenBounds.y },
      to: { x: rotatePoint.x - screenBounds.x, y: rotatePoint.y - screenBounds.y }
    });

    const positions = {
      nw: screenPoints[0],
      ne: screenPoints[1],
      se: screenPoints[2],
      sw: screenPoints[3],
      n: topMidpoint,
      e: { x: (screenPoints[1].x + screenPoints[2].x) / 2, y: (screenPoints[1].y + screenPoints[2].y) / 2 },
      s: { x: (screenPoints[2].x + screenPoints[3].x) / 2, y: (screenPoints[2].y + screenPoints[3].y) / 2 },
      w: { x: (screenPoints[3].x + screenPoints[0].x) / 2, y: (screenPoints[3].y + screenPoints[0].y) / 2 }
    };
    const cornerModes = ["nw", "ne", "sw", "se"];
    const edgeModes = App.getVisibleEdgeStretchModes?.(frame.width * zoom, frame.height * zoom) || ["n", "e", "s", "w"];
    for (const mode of [...cornerModes, ...edgeModes]) {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = `native-pdf-selection-handle ${mode}${mode.length === 1 ? " edge-stretch" : ""}`;
      handle.dataset.resize = mode;
      handle.title = mode.length === 1 ? "Stira la selezione" : "Ridimensiona la selezione";
      handle.setAttribute("aria-label", handle.title);
      handle.addEventListener("mousedown", App.startResizeNativePdfSelection);
      setNativePdfHandlePosition(handle, positions[mode], screenBounds);
      box.appendChild(handle);
    }

    const rotate = document.createElement("button");
    rotate.type = "button";
    rotate.className = "native-pdf-selection-rotate-handle";
    rotate.title = items.length > 1 ? "Ruota insieme gli oggetti selezionati" : "Ruota l’oggetto PDF originale";
    rotate.setAttribute("aria-label", rotate.title);
    rotate.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 7v5h-5"/><path d="M18.2 12a7 7 0 1 1-1.6-4.4L19 10"/></svg>';
    rotate.addEventListener("mousedown", App.startRotateNativePdfSelection);
    setNativePdfHandlePosition(rotate, rotatePoint, screenBounds);
    box.appendChild(rotate);

    App.els.overlay.appendChild(box);
  };

  function intersectNativePdfRects(left, right) {
    if (!left || !right) return null;
    const x = Math.max(left.x, right.x);
    const y = Math.max(left.y, right.y);
    const maxX = Math.min(left.x + left.w, right.x + right.w);
    const maxY = Math.min(left.y + left.h, right.y + right.h);
    return maxX > x && maxY > y ? { x, y, w: maxX - x, h: maxY - y } : null;
  }

  function limitNativePdfCanvasEntries(entries, limit = NATIVE_PDF_CANVAS_OUTLINE_LIMIT) {
    if (entries.length <= limit) return entries;
    const step = entries.length / limit;
    return Array.from({ length: limit }, (_, index) => entries[Math.floor(index * step)]);
  }

  function strokeNativePdfCanvasEntries(context, entries, renderRect, zoom, color, lineWidth) {
    if (!entries.length) return;
    context.beginPath();
    for (const entry of entries) {
      const points = entry.stroke?.points || entry.corners || [];
      if (points.length < 2) continue;
      context.moveTo((points[0].x - renderRect.x) * zoom, (points[0].y - renderRect.y) * zoom);
      for (let index = 1; index < points.length; index += 1) {
        context.lineTo((points[index].x - renderRect.x) * zoom, (points[index].y - renderRect.y) * zoom);
      }
      if (!entry.stroke) context.closePath();
    }
    context.strokeStyle = color;
    context.lineWidth = lineWidth;
    context.stroke();
  }

  function renderNativePdfObjectMap(entries, renderRect, visible, selectedIds, marqueeIds) {
    if (!renderRect || typeof document === "undefined") return;
    const zoom = Math.max(0.1, Number(App.state.zoom) || 1);
    const cssWidth = Math.max(1, renderRect.w * zoom);
    const cssHeight = Math.max(1, renderRect.h * zoom);
    const density = Math.min(2, Math.max(1, Number(window.devicePixelRatio) || 1));
    const canvas = document.createElement("canvas");
    canvas.className = "native-pdf-object-map";
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.left = `${(renderRect.x - visible.x) * zoom}px`;
    canvas.style.top = `${(renderRect.y - visible.y) * zoom}px`;
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    canvas.width = Math.max(1, Math.ceil(cssWidth * density));
    canvas.height = Math.max(1, Math.ceil(cssHeight * density));

    const context = canvas.getContext("2d");
    if (context) {
      context.scale(density, density);
      context.lineJoin = "round";
      const hoverId = App.state.hoverNativePdfObjectId;
      const normal = [];
      const emphasized = [];
      const hovered = [];
      for (const entry of entries) {
        const id = entry.object.id;
        if (selectedIds.has(id)) continue;
        if (id === hoverId) hovered.push(entry);
        else if (marqueeIds.has(id)) emphasized.push(entry);
        else normal.push(entry);
      }
      strokeNativePdfCanvasEntries(context, limitNativePdfCanvasEntries(normal), renderRect, zoom, "rgba(105, 112, 124, 0.42)", 1);
      strokeNativePdfCanvasEntries(context, limitNativePdfCanvasEntries(emphasized), renderRect, zoom, "rgba(24, 103, 209, 0.92)", 1.35);
      strokeNativePdfCanvasEntries(context, hovered, renderRect, zoom, "rgba(24, 103, 209, 0.95)", 1.7);
    }
    App.els.overlay.appendChild(canvas);
  }

  App.renderNativePdfObjectControls = function renderNativePdfObjectControls(visible = App.getVisibleRect?.()) {
    if (App.state.tool !== "pdf-object") return;
    const pageInfo = App.getCurrentPage?.();
    if (App.isNativePdfProtected?.(pageInfo) || !pageInfo?.nativePdfObjectsAnalyzed || !pageInfo.nativePdfViewportTransform || !visible) return;

    const selectedIds = new Set(App.getSelectedNativePdfObjectIds?.(pageInfo) || []);
    const marqueeIds = new Set(App.getNativePdfObjectMarqueeCandidateIds?.() || []);
    const selectedItems = (App.getSelectedNativePdfObjects?.(pageInfo) || []).map(object => {
      const corners = App.getNativePdfObjectUiCorners?.(pageInfo, object) || [];
      return { object, corners, box: getNativePdfBoxFromCorners(corners) };
    }).filter(item => item.box && item.corners.length === 4);

    const viewportRect = App.getStageWrapPdfRect?.(pageInfo) || visible;
    const renderRect = intersectNativePdfRects(viewportRect, visible);
    const spatialIndex = App.getNativePdfObjectSpatialIndex?.(pageInfo);
    if (!spatialIndex) App.scheduleNativePdfObjectSpatialIndexBuild?.(pageInfo);
    let entries = spatialIndex && renderRect
      ? App.queryNativePdfObjectSpatialIndex(pageInfo, renderRect)
      : [];
    if (spatialIndex?.count > NATIVE_PDF_DOM_HITBOX_LIMIT) {
      renderNativePdfObjectMap(entries, renderRect, visible, selectedIds, marqueeIds);
    } else {
      entries.sort((left, right) => App.compareNativePdfPaintOrder?.(left.object, right.object) || 0);
      for (const { object, box, corners, stroke } of entries) {
        const selected = selectedIds.has(object.id);
        const primary = App.state.selectedNativePdfObjectId === object.id;
        const marqueeCandidate = marqueeIds.has(object.id);
        const node = document.createElement("div");
        node.className = `native-pdf-object-hitbox native-pdf-object-${object.kind}${selected ? " selection-member" : ""}${marqueeCandidate ? " marquee-candidate" : ""}`;
        node.dataset.nativePdfObjectId = object.id;
        node.setAttribute("role", "button");
        node.setAttribute("aria-pressed", selected ? "true" : "false");
        node.tabIndex = primary ? 0 : -1;
        node.title = `${object.label} · contenuto originale`;
        node.style.left = `${(box.x - visible.x) * App.state.zoom}px`;
        node.style.top = `${(box.y - visible.y) * App.state.zoom}px`;
        node.style.width = `${Math.max(1, box.w * App.state.zoom)}px`;
        node.style.height = `${Math.max(1, box.h * App.state.zoom)}px`;
        // Let the stage perform the same precise hit test in both DOM and
        // canvas mode. A diagonal must not capture its whole bounding box.
        node.style.pointerEvents = "none";
        if (App.state.hoverNativePdfObjectId===object.id) node.style.color="rgb(24,103,209)";
        const nodePoints = (stroke?.points || corners).map(point => ({
          x: (point.x - box.x) * App.state.zoom,
          y: (point.y - box.y) * App.state.zoom
        }));
        appendNativePdfPolygon(node, nodePoints, "native-pdf-object-frame", null, !!stroke);
        node.addEventListener("mousedown", App.startNativePdfObjectMove);
        node.addEventListener("click", event => {
          event.preventDefault();
          event.stopPropagation();
        });
        node.addEventListener("keydown", event => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          App.selectNativePdfObject?.(object.id, event.shiftKey || event.ctrlKey || event.metaKey);
        });
        App.els.overlay.appendChild(node);
      }
    }

    App.renderNativePdfSelectionBox?.(selectedItems, visible, pageInfo);
  };
})(window.PDFStudio);
