/* ==========================================================
   pdf/07b_pdf_native_objects_async.js
   Coordinamento non bloccante dell'analisi e preparazione PDF
   ========================================================== */

(function (App) {
  const pending = new Map();
  const cachedSourceKeys = new Set();
  let worker = null;
  let nextRequestId = 0;

  function backgroundWorkerError(message, code) {
    const error = new Error(message);
    error.code = code;
    return error;
  }

  function rejectPending(error) {
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  }

  function destroyWorker(error) {
    worker?.terminate?.();
    worker = null;
    cachedSourceKeys.clear();
    if (error) rejectPending(error);
  }

  function getNativePdfAnalysisWorker() {
    if (worker) return worker;
    if (typeof window.Worker !== "function") return null;

    const workerUrl = new URL("js/pdf/07a_pdf_native_objects_worker.js", document.baseURI);
    worker = new window.Worker(workerUrl);
    worker.addEventListener("message", event => {
      const request = pending.get(event.data?.requestId);
      if (!request) return;
      pending.delete(event.data.requestId);
      if (event.data?.error) {
        request.reject(backgroundWorkerError(event.data.error, event.data?.code || "NATIVE_PDF_WORKER_FAILED"));
      } else {
        request.resolve(event.data?.result);
      }
    });
    worker.addEventListener("error", event => {
      destroyWorker(backgroundWorkerError(
        event?.message || "Il motore PDF in background si è interrotto.",
        "BACKGROUND_WORKER_CRASHED"
      ));
    });
    worker.addEventListener("messageerror", () => {
      destroyWorker(backgroundWorkerError(
        "Il risultato dell’elaborazione PDF non può essere trasferito all’interfaccia.",
        "BACKGROUND_WORKER_MESSAGE_FAILED"
      ));
    });
    return worker;
  }

  function getSourceKey(pageInfo) {
    return App.getPdfSourceKey?.(pageInfo) || pageInfo?.sourceId || pageInfo?.id || "source";
  }

  function copySourceBytes(pageInfo) {
    return pageInfo.sourceBytes instanceof Uint8Array
      ? pageInfo.sourceBytes.slice()
      : new Uint8Array(pageInfo.sourceBytes).slice();
  }

  function requestBackgroundWorker(message, transfer = []) {
    const backgroundWorker = getNativePdfAnalysisWorker();
    if (!backgroundWorker) {
      return Promise.reject(backgroundWorkerError(
        "Questo browser non supporta il motore PDF in background.",
        "BACKGROUND_WORKER_UNAVAILABLE"
      ));
    }

    const requestId = ++nextRequestId;
    const result = new Promise((resolve, reject) => pending.set(requestId, { resolve, reject }));
    try {
      backgroundWorker.postMessage({ ...message, requestId }, transfer);
    } catch (error) {
      pending.delete(requestId);
      destroyWorker();
      return Promise.reject(backgroundWorkerError(
        error?.message || "Impossibile inviare il PDF al motore in background.",
        "BACKGROUND_WORKER_MESSAGE_FAILED"
      ));
    }
    return result;
  }

  async function requestWithCachedSource(type, pageInfo, payload = {}) {
    if (App.isNativePdfProtected?.(pageInfo)) throw App.nativePdfProtectionError();
    const sourceKey = getSourceKey(pageInfo);
    const send = async includeSource => {
      const message = {
        type,
        sourceKey,
        pageIndex: pageInfo.sourcePageIndex || 0,
        ...payload
      };
      const transfer = [];
      if (includeSource) {
        const sourceBytes = copySourceBytes(pageInfo);
        message.sourceBytes = sourceBytes.buffer;
        transfer.push(sourceBytes.buffer);
      }
      const result = await requestBackgroundWorker(message, transfer);
      cachedSourceKeys.add(sourceKey);
      return result;
    };

    try {
      return await send(!cachedSourceKeys.has(sourceKey));
    } catch (error) {
      if (error?.code !== "SOURCE_MISSING") throw error;
      cachedSourceKeys.delete(sourceKey);
      return send(true);
    }
  }

  App.nativeClipboardBytes = async clip => new Uint8Array(await requestWithCachedSource("clipboard",clip,{
    objects:clip.objects,viewport:clip.viewport,box:clip.box
  }));

  App.readNativePdfTextFieldResponsive = (pageInfo,object) =>
    requestWithCachedSource("textField",pageInfo,{object});

  App.recognizeCadTextResponsive = pageInfo => requestWithCachedSource("cadText", pageInfo);

  App.inspectNativePdfPageResponsive = async function inspectNativePdfPageResponsive(pageInfo) {
    if (!pageInfo?.sourceBytes || pageInfo.blank) {
      throw new Error("Questa pagina non contiene un PDF originale modificabile.");
    }

    const result = await requestWithCachedSource("analyze", pageInfo);
    return result || { objects: [], warnings: [], truncated: false, totalDetected: 0 };
  };

  App.buildNativePdfRenderBytesResponsive = pageInfo => requestEditBytes("render", pageInfo);
  App.buildNativePdfPreviewDeltaResponsive = pageInfo => requestEditBytes("preview", pageInfo);

  async function requestEditBytes(type, pageInfo) {
    if (!pageInfo?.sourceBytes || pageInfo.blank) {
      throw new Error("Questa pagina non contiene un PDF originale modificabile.");
    }

    const nativeObjects = (pageInfo.nativePdfObjects || [])
      .filter(object => object?.nativeCopy ? !object.deleted : object?.deleted || object?.vectorStyle || object?.textValue || App.isNativePdfObjectTransformed?.(object))
      .map(object => ({
        id: object.id,
        kind: object.kind,
        nativeCopy: object.nativeCopy,
        deleted: !!object.deleted,
        originalOperator: object.originalOperator,
        joinedStreams: object.joinedStreams,
        // Polylines and recognition masks are not needed to edit a stream.
        vectorParts: object.vectorParts?.map(({rangeStart,rangeEnd,segmentFingerprint,ctm,strokePart,originalOperator}) =>
          ({rangeStart,rangeEnd,segmentFingerprint,ctm,strokePart,originalOperator})),
        strokePart: object.strokePart,
        textSpan: object.textSpan,
        textSource: object.textSource,
        textValue: object.textValue,
        vectorStyle: object.vectorStyle,
        streamIndex: object.streamIndex,
        streamLength: object.streamLength,
        rangeStart: object.rangeStart,
        rangeEnd: object.rangeEnd,
        segmentFingerprint: object.segmentFingerprint,
        ctm: Array.isArray(object.ctm) ? [...object.ctm] : null,
        transformPdf: App.getNativePdfObjectTransform?.(object) || [1, 0, 0, 1, 0, 0]
      }));

    const result = await requestWithCachedSource(type, pageInfo, { nativeObjects });
    return result instanceof ArrayBuffer ? new Uint8Array(result) : new Uint8Array(result || 0);
  }

  App.releaseNativePdfWorkerSources = function releaseNativePdfWorkerSources(pages = []) {
    const sourceKeys = [...new Set((pages || []).map(getSourceKey).filter(Boolean))];
    if (!sourceKeys.length) return;
    sourceKeys.forEach(sourceKey => cachedSourceKeys.delete(sourceKey));
    if (!worker) return;
    try {
      worker.postMessage({ type: "release", sourceKeys });
    } catch {
      destroyWorker();
    }
  };

  App.clearNativePdfWorkerSources = function clearNativePdfWorkerSources() {
    const sourceKeys = [...cachedSourceKeys];
    cachedSourceKeys.clear();
    if (!worker || !sourceKeys.length) return;
    try {
      worker.postMessage({ type: "release", sourceKeys });
    } catch {
      destroyWorker();
    }
  };
})(window.PDFStudio);
