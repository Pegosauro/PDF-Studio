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
// Analysis and incremental previews only read the source. Keep at most one
// parsed document, and never hand it to the mutating full-document writer.
let activeSource = null;
function loadSource(bytes, writable) {
  if (!writable && activeSource?.bytes === bytes) return activeSource.pending;
  const pending = self.PDFLib.PDFDocument.load(bytes, {
    ignoreEncryption: true, updateMetadata: false, parseSpeed: 500
  });
  if (!writable) {
    activeSource = {bytes, pending};
    pending.catch(() => {
      if (activeSource?.pending === pending) activeSource = null;
    });
  }
  return pending;
}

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
    for (const sourceKey of event.data?.sourceKeys || []) {
      const key = String(sourceKey);
      if (activeSource?.bytes === sourceCache.get(key)) activeSource = null;
      sourceCache.delete(key);
    }
    return;
  }

  const requestId = event.data?.requestId;
  try {
    const bytes = getSourceBytes(event.data);
    const pageIndex = Math.max(0, Number(event.data?.pageIndex) || 0);
    const doc = await loadSource(bytes, type === "render" || (type === "clipboard" && event.data.objects?.some(o=>o.textRecovery)));
    self.PDFStudio.assertNativePdfUnprotected(doc);

    if (type === "clipboard") {
      const {objects,viewport,box} = event.data;
      const pdf = await self.PDFStudio.buildNativeClipboardPdf(doc,pageIndex,objects,viewport,box);
      self.postMessage({requestId,type,result:pdf.buffer},[pdf.buffer]);
      return;
    }

    if (type === "textField") {
      const result = self.PDFStudio.readNativePdfTextField(doc,pageIndex,event.data.object);
      self.postMessage({requestId,type,result});
      return;
    }

    if (type === "preview") {
      const delta = await self.PDFStudio.buildNativePreviewDelta(doc, bytes, pageIndex, event.data.nativeObjects);
      self.postMessage({ requestId, type, result:delta.buffer }, [delta.buffer]);
      return;
    }

    if (type === "render") {
      await self.PDFStudio.applyNativePdfObjectsToDocument(doc, pageIndex, event.data?.nativeObjects || []);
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
