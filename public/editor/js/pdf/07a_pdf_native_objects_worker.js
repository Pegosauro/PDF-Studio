/* ==========================================================
   pdf/07a_pdf_native_objects_worker.js
   Analisi e preparazione dei PDF modificati fuori dal thread dell'interfaccia
   ========================================================== */

self.window = self;
self.PDFStudio = self.PDFStudio || {};

importScripts("../../vendor/pdf-lib.min.js");

self.PDFStudio.libs = self.PDFLib;
importScripts("07_pdf_native_objects_engine.js");

const sourceCache = new Map();

function getSourceBytes(data) {
  const sourceKey = String(data?.sourceKey || "");
  if (data?.sourceBytes) {
    const bytes = new Uint8Array(data.sourceBytes);
    if (sourceKey) sourceCache.set(sourceKey, bytes);
    return bytes;
  }

  const cached = sourceKey ? sourceCache.get(sourceKey) : null;
  if (cached) return cached;
  const error = new Error("Il PDF originale non è più disponibile nel motore in background.");
  error.code = "SOURCE_MISSING";
  throw error;
}

self.addEventListener("message", async event => {
  const type = event.data?.type || "analyze";
  if (type === "release") {
    for (const sourceKey of event.data?.sourceKeys || []) sourceCache.delete(String(sourceKey));
    return;
  }

  const requestId = event.data?.requestId;
  try {
    const bytes = getSourceBytes(event.data);
    const pageIndex = Math.max(0, Number(event.data?.pageIndex) || 0);
    const doc = await self.PDFLib.PDFDocument.load(bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
      parseSpeed: 500
    });
    if (doc.isEncrypted) {
      const error = new Error("Le modifiche dirette agli oggetti non sono disponibili per i PDF protetti.");
      error.code = "ENCRYPTED_NATIVE_EDIT_UNSUPPORTED";
      throw error;
    }

    if (type === "render") {
      self.PDFStudio.applyNativePdfObjectsToDocument(doc, pageIndex, event.data?.nativeObjects || []);
      const renderedBytes = new Uint8Array(await doc.save({
        useObjectStreams: false,
        updateFieldAppearances: false
      }));
      self.postMessage({ requestId, type, result: renderedBytes.buffer }, [renderedBytes.buffer]);
      return;
    }

    const result = self.PDFStudio.inspectNativePdfPageInDocument(doc, pageIndex);
    if (type === "cadText") {
      if (!self.PDFStudio.cadTextContent) importScripts("05a_pdf_cad_text.js");
      self.postMessage({ requestId, type, result: self.PDFStudio.cadTextContent(result.objects) });
      return;
    }
    self.postMessage({ requestId, type, result });
  } catch (error) {
    self.postMessage({
      requestId,
      type,
      code: error?.code || "NATIVE_PDF_WORKER_FAILED",
      error: error?.message || "Elaborazione PDF in background non riuscita."
    });
  }
});
