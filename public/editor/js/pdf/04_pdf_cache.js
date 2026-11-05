/* ==========================================================
   pdf/04_pdf_cache.js
   Cache PDF.js e modalità PDF grandi
   ========================================================== */

(function (App) {
  App.pdfCache = new Map();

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

  App.getPdfDocumentForPage = async function getPdfDocumentForPage(pageInfo, options = {}) {
    if (!pageInfo || pageInfo.blank || !pageInfo.sourceBytes) return null;

    const sourceKey = App.getPdfSourceKey(pageInfo);
    const hasNativeEdits = App.hasNativePdfObjectEdits?.(pageInfo) === true;
    const sourceOnly = options.sourceOnly === true;
    const useNativeEdits = hasNativeEdits && !sourceOnly;
    const nativeKey = App.getNativePdfRenderKey?.(pageInfo) || sourceKey;
    const key = useNativeEdits ? nativeKey : sourceKey;

    if (!App.pdfCache.has(key)) {
      const pending = (async () => {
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
