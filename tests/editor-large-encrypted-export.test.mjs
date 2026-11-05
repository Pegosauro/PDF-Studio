import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("encrypted PDF export uses the bounded raster fallback instead of copying encrypted streams", async () => {
  const source = await read("public/editor/js/pdf/02_pdf_export_core.js");
  const loadOptions = [];
  const calls = { copyPages: 0, drawImage: 0, embedJpg: 0, cacheRelease: 0 };
  const outputPage = {
    getHeight: () => 400,
    drawImage: () => { calls.drawImage += 1; },
    setRotation() {},
    setCropBox() {},
  };
  const outputDocument = {
    addPage: () => outputPage,
    embedJpg: async () => {
      calls.embedJpg += 1;
      return { kind: "jpg" };
    },
    copyPages: async () => {
      calls.copyPages += 1;
      return [outputPage];
    },
    save: async options => {
      assert.equal(options.objectsPerTick, 20);
      return new Uint8Array([37, 80, 68, 70]);
    },
  };
  const pdfPage = {
    getViewport: ({ scale }) => ({ width: 300 * scale, height: 400 * scale }),
    render: () => ({ promise: Promise.resolve() }),
    cleanup() {},
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ fillStyle: "", fillRect() {} }),
    toBlob: callback => callback(new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" })),
  };
  const pageInfo = {
    id: "page-1",
    sourceId: "source-1",
    sourceName: "protetto.pdf",
    sourceBytes: new Uint8Array([1, 2, 3]),
    sourcePageIndex: 0,
    width: 300,
    height: 400,
    pdfRotation: 0,
    rotation: 0,
    crop: null,
    annotations: [],
    nativePdfObjects: [],
    blank: false,
  };
  const pages = Array.from({ length: 140 }, (_, index) => ({
    ...pageInfo,
    id: `page-${index + 1}`,
    sourcePageIndex: index,
  }));
  const App = {
    state: { pages, isLargePdf: true },
    libs: {
      PDFDocument: {
        create: async () => outputDocument,
        load: async (_bytes, options) => {
          loadOptions.push(options);
          return { isEncrypted: true };
        },
      },
    },
    getPdfPageForPageInfo: async (_pageInfo, options) => {
      assert.equal(options.sourceOnly, true);
      return pdfPage;
    },
    getPdfSourceKey: value => value.sourceId,
    getVisibleRect: value => ({ x: 0, y: 0, w: value.width, h: value.height }),
    normalizeAppState() {},
    showExportProgress() {},
    updateExportProgress() {},
    updateExportPhase() {},
    exportYield: async () => {},
    releasePdfCacheForExport: async () => { calls.cacheRelease += 1; },
    logDiagnosticInfo() {},
  };
  const context = {
    window: { PDFStudio: App },
    document: { createElement: tag => {
      assert.equal(tag, "canvas");
      return canvas;
    } },
    Blob,
    Date,
    Map,
    Set,
    Math,
    Number,
    String,
    Uint8Array,
  };
  context.window.window = context.window;
  vm.runInNewContext(source, context);

  const result = await App.createExportPdfBytes();

  assert.deepEqual([...result.bytes], [37, 80, 68, 70]);
  assert.equal(result.totalPages, 140);
  assert.equal(loadOptions.length, 1);
  assert.equal(loadOptions[0].ignoreEncryption, true);
  assert.equal(loadOptions[0].updateMetadata, false);
  assert.equal(loadOptions[0].parseSpeed, 500);
  assert.equal(calls.copyPages, 0, "encrypted streams must never be copied into an unencrypted output");
  assert.equal(calls.embedJpg, 140);
  assert.equal(calls.drawImage, 140);
  assert.equal(calls.cacheRelease, 2, "large-PDF caches are released before and after export");
  assert.match(result.report.warnings[0], /pagine convertite progressivamente/);
});

test("large PDF mode bounds full-document caches", async () => {
  const [exportCore, nativeEngine, pdfCache] = await Promise.all([
    read("public/editor/js/pdf/02_pdf_export_core.js"),
    read("public/editor/js/pdf/07_pdf_native_objects_engine.js"),
    read("public/editor/js/pdf/04_pdf_cache.js"),
  ]);

  assert.match(exportCore, /sourceDocCacheLimit\s*=\s*App\.state\.isLargePdf\s*\?\s*1\s*:\s*3/);
  assert.match(nativeEngine, /App\.state\?\.isLargePdf\s*\?\s*1\s*:\s*6/);
  assert.match(pdfCache, /releasePdfCacheForExport/);
  assert.match(exportCore, /objectsPerTick:\s*App\.state\.isLargePdf\s*\?\s*20\s*:\s*50/);
});
