import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("renders native edits from the complete PDF and keeps the original page index", async () => {
  const source = await read("public/editor/js/pdf/04_pdf_cache.js");
  const sourceBytes = new Uint8Array([1, 2, 3]);
  const editedBytes = new Uint8Array([7, 8, 9]);
  const pageInfo = {
    id: "page-2",
    sourceId: "source-1",
    sourceBytes,
    sourcePageIndex: 1,
    nativePdfObjects: [{ id: "native-1", txPdf: 12 }],
  };
  const calls = { renderable: 0, pageNumbers: [], documentBytes: [] };
  const pdfDocument = {
    getPage: async pageNumber => {
      calls.pageNumbers.push(pageNumber);
      return { pageNumber };
    },
  };
  const App = {
    hasNativePdfObjectEdits: () => true,
    getNativePdfRenderKey: () => "source-1|native|page-2|move-12",
    getRenderablePdfBytesForPage: async () => {
      calls.renderable += 1;
      return editedBytes;
    },
    getRenderableNativePdfPreviewBytes: async () => {
      throw new Error("the lossy single-page preview must not be used");
    },
  };
  const context = {
    window: { PDFStudio: App },
    pdfjsLib: {
      getDocument: ({ data }) => {
        calls.documentBytes.push([...data]);
        return { promise: Promise.resolve(pdfDocument) };
      },
    },
    Uint8Array,
    Map,
    Set,
    String,
  };
  context.window.window = context.window;
  vm.runInNewContext(source, context);

  const editedPage = await App.getPdfPageForPageInfo(pageInfo);
  const originalPage = await App.getPdfPageForPageInfo(pageInfo, { sourceOnly: true });

  assert.equal(calls.renderable, 1);
  assert.deepEqual(calls.documentBytes, [[...editedBytes], [...sourceBytes]]);
  assert.deepEqual(calls.pageNumbers, [2, 2]);
  assert.equal(editedPage.pageNumber, 2);
  assert.equal(originalPage.pageNumber, 2);
});

test("keeps the current PDF canvas visible until the native-object render is complete", async () => {
  const source = await read("public/editor/js/pdf/01_pdf_main_render.js");
  let finishPdfRender;
  let signalPdfRenderStarted;
  const pdfRenderStarted = new Promise(resolve => { signalPdfRenderStarted = resolve; });

  const visibleContext = {
    clearCount: 0,
    drawCount: 0,
    clearRect() { this.clearCount += 1; },
    drawImage() { this.drawCount += 1; },
    fillRect() {},
    fillText() {},
  };
  const stagingContext = {
    clearCount: 0,
    clearRect() { this.clearCount += 1; },
    drawImage() {},
    fillRect() {},
    fillText() {},
  };
  const visibleCanvas = {
    width: 640,
    height: 480,
    style: { width: "640px", height: "480px" },
    getContext: () => visibleContext,
  };
  const stagingCanvas = {
    width: 0,
    height: 0,
    style: {},
    getContext: () => stagingContext,
  };
  const classNames = new Set();
  const pageInfo = { id: "page-1", width: 200, height: 300, sourcePageIndex: 0, rotation: 0, pdfRotation: 0 };
  const pdfPage = {
    getViewport: ({ scale }) => ({ width: 200 * scale, height: 300 * scale, transform: [scale, 0, 0, -scale, 0, 300 * scale] }),
    render: ({ canvasContext }) => {
      assert.equal(canvasContext, stagingContext);
      signalPdfRenderStarted();
      return {
        promise: new Promise(resolve => { finishPdfRender = resolve; }),
        cancel() {},
      };
    },
  };
  const state = {
    pages: [pageInfo],
    selectedPageIndex: 0,
    zoom: 1,
    renderToken: 0,
    renderTask: null,
    isLargePdf: false,
  };
  let overlayRendered = false;
  const App = {
    state,
    els: {
      canvas: visibleCanvas,
      stage: {
        style: {},
        classList: {
          add: name => classNames.add(name),
          remove: name => classNames.delete(name),
        },
      },
    },
    getCurrentPage: () => pageInfo,
    getVisibleRect: () => ({ x: 0, y: 0, w: 200, h: 300 }),
    getMainRenderQualityFactor: () => 1,
    getCanvasSmoothingQuality: () => "high",
    getPdfPageForPageInfo: async () => pdfPage,
    setNativePdfViewport() {},
    renderPdfTextLayer: async () => {},
    clearPdfTextLayer() {},
    renderOverlay: () => { overlayRendered = true; },
    setStatus() {},
    logDiagnosticInfo() {},
    debug() {},
    updatePageControls() {},
    updateZoomControls() {},
    scheduleVisibleThumbRenders() {},
    pageLabel: () => "Pagina 1",
  };
  const context = {
    window: { PDFStudio: App },
    document: { createElement: tag => {
      assert.equal(tag, "canvas");
      return stagingCanvas;
    } },
    Math,
  };
  context.window.window = context.window;
  vm.runInNewContext(source, context);

  let canvasReady = false;
  const pending = App.renderCurrentPage({
    preserveCanvas: true,
    onCanvasReady() {
      assert.equal(visibleContext.drawCount, 1);
      assert.equal(overlayRendered, false);
      canvasReady = true;
    }
  });
  await pdfRenderStarted;

  assert.equal(visibleCanvas.width, 640, "the visible frame must not be resized while PDF.js is rendering");
  assert.equal(visibleCanvas.height, 480);
  assert.equal(visibleContext.clearCount, 0);
  assert.equal(visibleContext.drawCount, 0);
  assert.equal(stagingContext.clearCount, 1);
  assert.equal(classNames.has("is-rendering"), true);

  finishPdfRender();
  await pending;

  assert.equal(visibleCanvas.width, 200);
  assert.equal(visibleCanvas.height, 300);
  assert.equal(visibleContext.drawCount, 1, "the completed frame must be committed atomically");
  assert.equal(classNames.has("is-rendering"), false);
  assert.equal(overlayRendered, true);
  assert.equal(canvasReady, true);
});
