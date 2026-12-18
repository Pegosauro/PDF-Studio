/* ==========================================================
   pdf/04_pdf_cache.js
   Cache PDF.js e modalità PDF grandi
   ========================================================== */

(function (App) {
  App.pdfCache = new Map();

  // PDF.js returns null for an unencrypted PDF and an array (possibly
  // empty) for a permissions dictionary. Check even files opened without
  // a password. Share the result across pages, duplicates and undo.
  const protections = new WeakMap();
  App.isNativePdfProtected = pageInfo => protections.get(pageInfo?.sourceBytes)?.blocked === true;
  App.checkNativePdfProtection = function checkNativePdfProtection(bytes, pdf) {
    if (!bytes) return false;
    const cached = protections.get(bytes);
    if (cached) return cached.pending;
    const entry = {blocked:false};
    entry.pending = (async () => {
      try {
        entry.blocked = Array.isArray(await pdf.getPermissions?.()) ||
          !!(await pdf.getMetadata?.())?.info?.EncryptFilterName;
      } catch (error) {
        App.debug?.("Impossibile verificare la protezione del PDF", error);
        entry.blocked = true;
      }
      return entry.blocked;
    })();
    protections.set(bytes, entry);
    return entry.pending;
  };

  App.ensureNativePdfProtection = async function ensureNativePdfProtection(pageInfo) {
    if (!pageInfo?.sourceBytes || pageInfo.blank) return false;
    const cached = protections.get(pageInfo.sourceBytes);
    if (cached) return cached.pending;
    const pdf = await App.getPdfDocumentForPage(pageInfo, {sourceOnly:true});
    return App.checkNativePdfProtection(pageInfo.sourceBytes, pdf);
  };

  App.performance = {
    largePdfPagesThreshold: 80,
    largePdfSizeThreshold: 50 * 1024 * 1024,
    thumbRenderQueue: [],
    thumbRenderRunning: false,
    thumbQueueScheduled: false,
    thumbObserver: null,
    thumbMaxQueueLargePdf: 28
  };

  App.getPdfSourceKey = function getPdfSourceKey(pageInfo) {
    if (!pageInfo || pageInfo.blank) return null;

    if (!pageInfo.sourceId) {
      const size = pageInfo.sourceBytes?.byteLength || 0;
      pageInfo.sourceId = `${pageInfo.sourceName || "pdf"}_${size}_${pageInfo.sourcePageIndex || 0}`;
    }

    return pageInfo.sourceId;
  };

  // PDF.js owns and may transfer each supplied buffer. Copy only the requested
  // slices, including reads crossing the boundary between the PDF and its delta.
  App.openNativePreview = async function openNativePreview(bytes, delta) {
    const length = bytes.length + delta.length;
    const read = (begin, end) => {
      const chunk = new Uint8Array(end - begin);
      if (begin < bytes.length) chunk.set(bytes.subarray(begin, Math.min(end, bytes.length)));
      if (end > bytes.length) chunk.set(delta.subarray(Math.max(0, begin - bytes.length), end - bytes.length),
        Math.max(0, bytes.length - begin));
      return chunk;
    };
    const chunkSize = 65536;
    if (length <= 16 * chunkSize || !pdfjsLib.PDFDataRangeTransport) {
      return pdfjsLib.getDocument({ data: read(0, length) }).promise;
    }
    const range = new pdfjsLib.PDFDataRangeTransport(length, read(0, chunkSize));
    let aborted = false;
    range.abort = () => { aborted = true; };
    range.requestDataRange = (begin,end) => {
      queueMicrotask(() => {
        if (!aborted) range.onDataRange(begin, read(begin, end));
      });
    };
    const task = pdfjsLib.getDocument({
      range, rangeChunkSize: chunkSize, disableStream: true, disableAutoFetch: true
    });
    try {
      return await task.promise;
    } catch (error) {
      await task.destroy().catch(() => {});
      throw error;
    }
  };

  App.getPdfDocumentForPage = async function getPdfDocumentForPage(pageInfo, options = {}) {
    if (!pageInfo || pageInfo.blank || !pageInfo.sourceBytes) return null;

    const sourceKey = App.getPdfSourceKey(pageInfo);
    const useNativeEdits = !options.sourceOnly && App.hasNativePdfObjectEdits?.(pageInfo) &&
      !App.isNativePdfProtected(pageInfo);
    const key = useNativeEdits ? App.getNativePdfRenderKey?.(pageInfo) || sourceKey : sourceKey;

    if (!App.pdfCache.has(key)) {
      const pending = (async () => {
        if (useNativeEdits && App.buildNativePdfPreviewDeltaResponsive && typeof window.Worker === "function") {
          try {
            const delta = await App.buildNativePdfPreviewDeltaResponsive(pageInfo);
            return await App.openNativePreview(pageInfo.sourceBytes, delta);
          } catch (error) {
            if (error?.code === "ENCRYPTED_NATIVE_EDIT_UNSUPPORTED") throw error;
            App.debug?.("Anteprima incrementale non disponibile, uso del documento completo", error);
          }
        }
        const bytes = useNativeEdits
          ? await (App.getRenderablePdfBytesForPage?.(pageInfo) || pageInfo.sourceBytes)
          : pageInfo.sourceBytes;
        return pdfjsLib.getDocument({ data: bytes.slice() }).promise;
      })();
      App.pdfCache.set(key, pending);
      pending.catch(() => {
        if (App.pdfCache.get(key) === pending) App.pdfCache.delete(key);
      });
    }

    return App.pdfCache.get(key);
  };

  App.getPdfPageForPageInfo = async function getPdfPageForPageInfo(pageInfo, options = {}) {
    const pdf = await App.getPdfDocumentForPage(pageInfo, options);
    if (!pdf) return null;
    const pageNumber = (pageInfo.sourcePageIndex || 0) + 1;
    return pdf.getPage(pageNumber);
  };

  App.disposeCachedPdfDocument = function disposeCachedPdfDocument(cached) {
    Promise.resolve(cached).then(pdf => pdf?.destroy?.()).catch(() => {});
  };

  App.clearPdfCache = function clearPdfCache() {
    for (const cached of App.pdfCache.values()) App.disposeCachedPdfDocument(cached);
    App.pdfCache.clear();
    App.clearNativePdfWorkerSources?.();
  };

  App.releasePdfCacheForExport = async function releasePdfCacheForExport() {
    const cachedDocuments = [...App.pdfCache.values()];
    App.pdfCache.clear();
    App.clearNativePdfWorkerSources?.();

    await Promise.allSettled(cachedDocuments.map(async cached => {
      const pdf = await cached;
      await pdf?.cleanup?.();
      await pdf?.destroy?.();
    }));
  };

  App.clearPdfCacheForPages = function clearPdfCacheForPages(pages = []) {
    App.releaseNativePdfWorkerSources?.(pages);
    const keys = new Set();
    for (const pageInfo of pages || []) {
      const key = App.getPdfSourceKey?.(pageInfo);
      if (key) keys.add(key);
      App.invalidateNativePdfObjectCache?.(pageInfo);
    }
    for (const key of [...App.pdfCache.keys()]) {
      if ([...keys].some(sourceKey => key === sourceKey || String(key).startsWith(`${sourceKey}|native|`))) {
        App.disposeCachedPdfDocument(App.pdfCache.get(key));
        App.pdfCache.delete(key);
      }
    }
    for (const key of App.pdfSearch?.textCache?.keys?.() || []) {
      if ([...keys].some(sourceKey => String(key).startsWith(`${sourceKey}:`))) App.pdfSearch.textCache.delete(key);
    }
  };

  App.updateLargePdfMode = function updateLargePdfMode() {
    const totalPages = App.state.pages.length;
    const sources = new Set();
    let totalBytes = 0;

    for (const page of App.state.pages) {
      if (!page.sourceBytes || sources.has(page.sourceBytes)) continue;
      sources.add(page.sourceBytes);
      totalBytes += page.sourceBytes.byteLength || 0;
    }

    App.state.isLargePdf =
      totalPages >= App.performance.largePdfPagesThreshold ||
      totalBytes >= App.performance.largePdfSizeThreshold;

    document.body.classList.toggle("large-pdf-mode", !!App.state.isLargePdf);

    if (App.state.isLargePdf) {
      App.trimNativePdfObjectCache?.();
      App.showToast?.("PDF grande: anteprime caricate progressivamente", "info");
      App.logDiagnosticInfo?.(`Modalità PDF grande attiva: ${totalPages} pagine, ${Math.round(totalBytes / 1024 / 1024)} MB`);
    }
  };
})(window.PDFStudio);
