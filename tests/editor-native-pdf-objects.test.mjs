import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import PDFLib from "pdf-lib";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

async function loadNativeEngine() {
  const source = await read("public/editor/js/pdf/07_pdf_native_objects_engine.js");
  const App = { libs: PDFLib };
  const context = {
    window: { PDFStudio: App },
    Uint8Array,
    Set,
    Map,
    WeakMap,
    Math,
    Number,
    Error,
  };
  context.window.window = context.window;
  vm.runInNewContext(source, context);
  return App;
}

function decodePageContent(doc, pageIndex = 0) {
  const contents = doc.getPage(pageIndex).node.Contents();
  const streams = contents instanceof PDFLib.PDFArray
    ? Array.from({ length: contents.size() }, (_, index) => contents.lookup(index))
    : [contents];
  return streams.map(stream => Buffer.from(PDFLib.decodePDFRawStream(stream).decode()).toString("latin1")).join("\n");
}

async function createFixture() {
  const doc = await PDFLib.PDFDocument.create();
  const page = doc.addPage([420, 300]);
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  page.drawText("TESTO ORIGINALE", {
    x: 36,
    y: 260,
    size: 16,
    font,
    color: PDFLib.rgb(0.18, 0.36, 0.62),
  });
  page.drawRectangle({ x: 55, y: 105, width: 95, height: 70, color: PDFLib.rgb(0.1, 0.45, 0.9) });
  const png = await doc.embedPng("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mP8z8Dwn4GBgYGJAQoAHgQCAfFmPz8AAAAASUVORK5CYII=");
  page.drawImage(png, { x: 180, y: 35, width: 80, height: 60 });
  const secondPage = doc.addPage([420, 300]);
  secondPage.drawText("SECONDA PAGINA", { x: 36, y: 260, size: 16, font });
  return new Uint8Array(await doc.save({ useObjectStreams: false }));
}

test("extracts original text, vectors and images as native PDF objects", async () => {
  const App = await loadNativeEngine();
  const doc = await PDFLib.PDFDocument.load(await createFixture(), { updateMetadata: false });
  const result = App.inspectNativePdfPageInDocument(doc, 0);

  assert.equal(result.objects.length, 3);
  assert.deepEqual([...result.objects.map(object => object.kind)].sort(), ["image", "text", "vector"]);
  const textObject = result.objects.find(object => object.kind === "text");
  assert.match(textObject.label, /Testo PDF originale/);
  assert.ok(textObject.bboxPdf.x <= 36.1 && textObject.bboxPdf.x >= 35.9);
  assert.ok(textObject.bboxPdf.y < 260 && textObject.bboxPdf.y > 255);
  assert.ok(textObject.bboxPdf.w > 80);
  assert.ok(textObject.bboxPdf.h >= 15);
});

test("moves native PDF text without rewriting its font or color operators", async () => {
  const App = await loadNativeEngine();
  const doc = await PDFLib.PDFDocument.load(await createFixture(), { updateMetadata: false });
  const before = decodePageContent(doc);
  const result = App.inspectNativePdfPageInDocument(doc, 0);
  const textObject = result.objects.find(object => object.kind === "text");
  const originalTextSegment = before.slice(textObject.rangeStart, textObject.rangeEnd);

  assert.match(originalTextSegment, /\/Helvetica[^\s]* 16 Tf/);
  assert.match(originalTextSegment, /Tj/);
  App.setNativePdfObjectTransform(textObject, [1, 0, 0, 1, 28, -14]);
  App.applyNativePdfObjectsToDocument(doc, 0, result.objects);

  const after = decodePageContent(doc);
  assert.ok(after.includes(originalTextSegment), "the complete original text block must stay byte-for-byte intact");
  assert.match(after, /0\.18 0\.36 0\.62 rg/);
  assert.match(after, /1 0 0 1 28 -14 cm/);
  assert.match(after, /1 0 0 1 -28 14 cm/);
  assert.doesNotMatch(
    after,
    /q\s+1 0 0 1 28 -14 cm[\s\S]*?% PDF Studio: fine trasformazione oggetto originale\s+Q/,
    "moving a text block must not hide its inherited font/color state behind q/Q",
  );
});

test("keeps inherited PDF text state across separate BT/ET blocks", async () => {
  const App = await loadNativeEngine();
  const source = [
    "BT /F1 12 Tf 1 0 0 1 10 80 Tm (PRIMO) Tj ET",
    "BT 1 0 0 1 10 50 Tm (SECONDO) Tj ET",
  ].join("\n");

  const result = App.analyzeNativePdfContentStream(source, new Map(), 0);
  assert.equal(result.unsupported, false);
  assert.equal(result.objects.length, 2);
  assert.deepEqual([...result.objects.map(object => object.kind)], ["text", "text"]);
  assert.ok(result.objects[1].bboxPdf.w > 1, "the second block must reuse the inherited font size");
});

test("recognizes inline images without losing the objects that follow them", async () => {
  const App = await loadNativeEngine();
  const source = [
    "q 20 0 0 10 30 40 cm",
    "BI /W 1 /H 1 /CS /RGB /BPC 8 ID abc EI",
    "Q",
    "BT /F1 10 Tf 1 0 0 1 12 90 Tm (DOPO) Tj ET",
  ].join("\n");

  const tokenized = App.tokenizeNativePdfContent(source);
  const result = App.analyzeNativePdfContentStream(source, new Map(), 0);
  assert.equal(tokenized.unsupported, false);
  assert.ok(tokenized.operators.some(operator => operator.name === "INLINE_IMAGE"));
  assert.deepEqual([...result.objects.map(object => object.kind)], ["image", "text"]);
});

test("deletes PDF text paint while preserving font and color state", async () => {
  const App = await loadNativeEngine();
  const doc = await PDFLib.PDFDocument.load(await createFixture(), { updateMetadata: false });
  const result = App.inspectNativePdfPageInDocument(doc, 0);
  const textObject = result.objects.find(object => object.kind === "text");
  textObject.deleted = true;

  App.applyNativePdfObjectsToDocument(doc, 0, result.objects);
  const after = decodePageContent(doc);
  assert.match(after, /\/Helvetica[^\s]* 16 Tf/);
  assert.match(after, /0\.18 0\.36 0\.62 rg/);
  assert.match(after, /\(\) Tj/);
  assert.doesNotMatch(after, /TESTO ORIGINALE/);
});

test("treats a Form XObject containing text as one movable text object", async () => {
  const App = await loadNativeEngine();
  const source = "q\n2 0 0 2 40 60 cm\n/FmText Do\nQ";
  const xObjects = new Map([
    ["/FmText", {
      kind: "form",
      bbox: [0, 0, 80, 20],
      matrix: [1, 0, 0, 1, 0, 0],
      containsText: true,
    }],
  ]);

  const result = App.analyzeNativePdfContentStream(source, xObjects, 0);
  assert.equal(result.objects.length, 1);
  assert.equal(result.objects[0].kind, "text");
  assert.deepEqual(
    { ...result.objects[0].bboxPdf },
    { x: 40, y: 60, w: 160, h: 40 },
  );
  assert.equal(source.slice(result.objects[0].rangeStart, result.objects[0].rangeEnd), source);
});

test("ignores empty Form XObjects that would otherwise cover the whole page", async () => {
  const App = await loadNativeEngine();
  const doc = await PDFLib.PDFDocument.create();
  const page = doc.addPage([420, 300]);
  const formDictionary = doc.context.obj({
    Type: "XObject",
    Subtype: "Form",
    BBox: [0, 0, 420, 300],
    Resources: {},
  });
  const emptyForm = PDFLib.PDFRawStream.of(formDictionary, new Uint8Array());
  const emptyFormReference = doc.context.register(emptyForm);
  const emptyFormName = PDFLib.PDFName.of("FmEmpty");
  page.node.setXObject(emptyFormName, emptyFormReference);
  page.pushOperators(PDFLib.PDFOperator.of(PDFLib.PDFOperatorNames.DrawObject, [emptyFormName]));

  const loaded = await PDFLib.PDFDocument.load(await doc.save({ useObjectStreams: false }));
  const result = App.inspectNativePdfPageInDocument(loaded, 0);

  assert.equal(result.objects.length, 0);
  assert.equal(result.totalDetected, 0);
});

test("recognizes a painted clipping path only when its graphics state is isolated", async () => {
  const App = await loadNativeEngine();
  const isolated = "q\n10 10 40 30 re\nW S\nQ";
  const unsafe = "10 10 40 30 re\nW S";

  const isolatedResult = App.analyzeNativePdfContentStream(isolated, new Map(), 0);
  const unsafeResult = App.analyzeNativePdfContentStream(unsafe, new Map(), 0);

  assert.equal(isolatedResult.objects.length, 1);
  assert.equal(isolatedResult.objects[0].kind, "vector");
  assert.equal(isolated.slice(isolatedResult.objects[0].rangeStart, isolatedResult.objects[0].rangeEnd), isolated);
  assert.equal(unsafeResult.objects.length, 0, "a clipping path must not be made movable without a matching q/Q scope");
});

test("detects every native object without a per-page cap", async () => {
  const App = await loadNativeEngine();
  const doc = await PDFLib.PDFDocument.create();
  const page = doc.addPage([1000, 1000]);
  const objectCount = 12000;
  const source = Array.from({ length: objectCount }, (_, index) => `${index % 1000} ${Math.floor(index / 1000)} 0.5 0.5 re f`).join("\n");
  const stream = doc.context.flateStream(source);
  const streamRef = doc.context.register(stream);
  page.node.set(PDFLib.PDFName.of("Contents"), streamRef);
  const loaded = await PDFLib.PDFDocument.load(await doc.save({ useObjectStreams: false }));
  const result = App.inspectNativePdfPageInDocument(loaded, 0);

  assert.equal(result.objects.length, objectCount);
  assert.equal(result.totalDetected, objectCount);
  assert.equal(result.truncated, false);
});

test("analyzes a PDF through the background worker protocol", async () => {
  const [workerSource, engineSource] = await Promise.all([
    read("public/editor/js/pdf/07a_pdf_native_objects_worker.js"),
    read("public/editor/js/pdf/07_pdf_native_objects_engine.js"),
  ]);
  let messageHandler = null;
  let response = null;
  let context;
  const sandbox = {
    Uint8Array,
    Set,
    Map,
    WeakMap,
    Math,
    Number,
    Error,
    addEventListener(type, handler) {
      if (type === "message") messageHandler = handler;
    },
    postMessage(value) { response = value; },
    importScripts(path) {
      if (path.endsWith("pdf-lib.min.js")) sandbox.PDFLib = PDFLib;
      else if (path === "07_pdf_native_objects_engine.js") vm.runInContext(engineSource, context);
      else throw new Error(`Unexpected worker import: ${path}`);
    },
  };
  sandbox.self = sandbox;
  context = vm.createContext(sandbox);
  vm.runInContext(workerSource, context);

  const fixture = await createFixture();
  await messageHandler({ data: { requestId: 7, sourceBytes: fixture.buffer, pageIndex: 0 } });
  assert.equal(response.requestId, 7);
  assert.equal(response.error, undefined);
  assert.deepEqual([...response.result.objects.map(object => object.kind)].sort(), ["image", "text", "vector"]);
});

test("rewrites edited PDF content through the cached background worker source", async () => {
  const [workerSource, engineSource] = await Promise.all([
    read("public/editor/js/pdf/07a_pdf_native_objects_worker.js"),
    read("public/editor/js/pdf/07_pdf_native_objects_engine.js"),
  ]);
  let messageHandler = null;
  let response = null;
  let context;
  const sandbox = {
    Uint8Array,
    Set,
    Map,
    WeakMap,
    Math,
    Number,
    Error,
    addEventListener(type, handler) {
      if (type === "message") messageHandler = handler;
    },
    postMessage(value) { response = value; },
    importScripts(path) {
      if (path.endsWith("pdf-lib.min.js")) sandbox.PDFLib = PDFLib;
      else if (path === "07_pdf_native_objects_engine.js") vm.runInContext(engineSource, context);
      else throw new Error(`Unexpected worker import: ${path}`);
    },
  };
  sandbox.self = sandbox;
  context = vm.createContext(sandbox);
  vm.runInContext(workerSource, context);

  const fixture = await createFixture();
  await messageHandler({ data: {
    type: "analyze",
    requestId: 1,
    sourceKey: "fixture-source",
    sourceBytes: fixture.buffer,
    pageIndex: 0,
  } });
  const textObject = response.result.objects.find(object => object.kind === "text");
  textObject.deleted = true;

  await messageHandler({ data: {
    type: "render",
    requestId: 2,
    sourceKey: "fixture-source",
    pageIndex: 0,
    nativeObjects: [textObject],
  } });

  assert.equal(response.error, undefined);
  const rendered = await PDFLib.PDFDocument.load(new Uint8Array(response.result));
  const content = decodePageContent(rendered);
  assert.match(content, /\(\) Tj/);
  assert.doesNotMatch(content, /TESTO ORIGINALE/);
});

test("reuses one transferred PDF source for analysis and background render requests", async () => {
  const source = await read("public/editor/js/pdf/07b_pdf_native_objects_async.js");
  const messages = [];
  const listeners = new Map();

  class FakeWorker {
    addEventListener(type, handler) { listeners.set(type, handler); }
    terminate() {}
    postMessage(message) {
      messages.push(message);
      const result = message.type === "render"
        ? new Uint8Array([7, 8, 9]).buffer
        : { objects: [], warnings: [], truncated: false, totalDetected: 0 };
      queueMicrotask(() => listeners.get("message")?.({ data: { requestId: message.requestId, result } }));
    }
  }

  const pageInfo = {
    id: "page-worker-cache",
    sourceId: "source-worker-cache",
    sourceBytes: new Uint8Array([1, 2, 3, 4]),
    sourcePageIndex: 0,
    nativePdfObjects: [{
      id: "deleted-object",
      deleted: true,
      kind: "vector",
      streamIndex: 0,
      streamLength: 10,
      rangeStart: 0,
      rangeEnd: 4,
      segmentFingerprint: "fingerprint",
      ctm: [1, 0, 0, 1, 0, 0],
      transformPdf: [1, 0, 0, 1, 0, 0],
    }],
  };
  const App = {
    getPdfSourceKey: () => pageInfo.sourceId,
    isNativePdfObjectTransformed: () => false,
    getNativePdfObjectTransform: object => object.transformPdf,
  };
  const context = {
    window: { PDFStudio: App, Worker: FakeWorker },
    document: { baseURI: "https://example.test/editor/" },
    URL,
    Uint8Array,
    ArrayBuffer,
    Set,
    Map,
    Error,
    Promise,
    queueMicrotask,
  };
  context.window.window = context.window;
  vm.runInNewContext(source, context);

  await App.inspectNativePdfPageResponsive(pageInfo);
  const rendered = await App.buildNativePdfRenderBytesResponsive(pageInfo);

  assert.deepEqual([...rendered], [7, 8, 9]);
  assert.equal(messages[0].type, "analyze");
  assert.ok(messages[0].sourceBytes instanceof ArrayBuffer);
  assert.equal(messages[1].type, "render");
  assert.equal(messages[1].sourceBytes, undefined, "the cached source must not be transferred again");
  assert.equal(messages[1].nativeObjects.length, 1);
});

test("moves and deletes the exact original content-stream segments", async () => {
  const App = await loadNativeEngine();
  const doc = await PDFLib.PDFDocument.load(await createFixture(), { updateMetadata: false });
  const before = decodePageContent(doc);
  const result = App.inspectNativePdfPageInDocument(doc, 0);
  const vector = result.objects.find(object => object.kind === "vector");
  const image = result.objects.find(object => object.kind === "image");
  const originalVectorSegment = before.slice(vector.rangeStart, vector.rangeEnd);
  const originalImageSegment = before.slice(image.rangeStart, image.rangeEnd);

  vector.txPdf = 24;
  vector.tyPdf = -12;
  image.deleted = true;
  App.applyNativePdfObjectsToDocument(doc, 0, result.objects);

  const after = decodePageContent(doc);
  assert.match(after, /BT[\s\S]*TESTO|BT[\s\S]*Tj/);
  assert.ok(after.startsWith(before.slice(0, vector.rangeStart)), "the original text operators must stay byte-for-byte unchanged");
  assert.ok(after.includes(originalVectorSegment), "the moved vector operators must remain byte-for-byte intact");
  assert.ok(!after.includes(originalImageSegment), "the deleted image invocation must be removed from the original stream");
  assert.match(after, /1 0 0 1 24 -12 cm/);
});

test("preserves the full original document when building native render bytes", async () => {
  const App = await loadNativeEngine();
  const sourceBytes = await createFixture();
  const source = await PDFLib.PDFDocument.load(sourceBytes, { updateMetadata: false });
  const result = App.inspectNativePdfPageInDocument(source, 0);
  result.objects.find(object => object.kind === "vector").txPdf = 18;

  const pageInfo = {
    id: "page-preview",
    sourceBytes,
    sourcePageIndex: 0,
    nativePdfObjects: result.objects,
  };
  const renderableSource = await PDFLib.PDFDocument.load(await App.getRenderablePdfBytesForPage(pageInfo));

  assert.equal(renderableSource.getPageCount(), 2);
  assert.match(decodePageContent(renderableSource), /1 0 0 1 18 0 cm/);
  assert.match(decodePageContent(renderableSource, 1), /BT[\s\S]*SECONDA PAGINA|BT[\s\S]*Tj/);
});

test("delegates edited render-byte generation to the background builder when available", async () => {
  const App = await loadNativeEngine();
  const pageInfo = {
    id: "page-background-render",
    sourceBytes: new Uint8Array([1, 2, 3]),
    sourcePageIndex: 0,
    nativePdfObjects: [{
      id: "deleted-a",
      deleted: true,
      transformPdf: [1, 0, 0, 1, 0, 0],
    }],
  };
  let receivedPage = null;
  App.buildNativePdfRenderBytesResponsive = async page => {
    receivedPage = page;
    return new Uint8Array([9, 8, 7]);
  };

  const result = await App.getRenderablePdfBytesForPage(pageInfo);
  assert.equal(receivedPage, pageInfo);
  assert.deepEqual([...result], [9, 8, 7]);
});

test("falls back to compatible local render-byte generation when the worker is unavailable", async () => {
  const App = await loadNativeEngine();
  const sourceBytes = await createFixture();
  const source = await PDFLib.PDFDocument.load(sourceBytes, { updateMetadata: false });
  const analysis = App.inspectNativePdfPageInDocument(source, 0);
  const imageObject = analysis.objects.find(object => object.kind === "image");
  const originalImageSegment = decodePageContent(source).slice(imageObject.rangeStart, imageObject.rangeEnd);
  imageObject.deleted = true;
  const pageInfo = {
    id: "page-worker-fallback",
    sourceBytes,
    sourcePageIndex: 0,
    nativePdfObjects: analysis.objects,
  };
  App.buildNativePdfRenderBytesResponsive = async () => {
    const error = new Error("worker unavailable");
    error.code = "BACKGROUND_WORKER_UNAVAILABLE";
    throw error;
  };

  const rendered = await PDFLib.PDFDocument.load(await App.getRenderablePdfBytesForPage(pageInfo));
  assert.ok(!decodePageContent(rendered).includes(originalImageSegment));
});

test("keeps transformed PDF objects in their original paint order", async () => {
  const App = await loadNativeEngine();
  const doc = await PDFLib.PDFDocument.load(await createFixture(), { updateMetadata: false });
  const before = decodePageContent(doc);
  const result = App.inspectNativePdfPageInDocument(doc, 0);
  const ordered = [...result.objects].sort((left, right) => left.rangeStart - right.rangeStart);
  const originalSegments = ordered.map(object => before.slice(object.rangeStart, object.rangeEnd));

  App.setNativePdfObjectTransform(ordered[0], [1.2, 0, 0, 1.2, 14, 8]);
  App.setNativePdfObjectTransform(ordered[1], [0, 1, -1, 0, 315, 12]);
  App.applyNativePdfObjectsToDocument(doc, 0, result.objects);

  const after = decodePageContent(doc);
  const transformedPositions = originalSegments.map(segment => after.indexOf(segment));
  assert.ok(transformedPositions.every(position => position >= 0), "every exact source segment must remain present");
  assert.ok(transformedPositions[0] < transformedPositions[1], "native transforms must not reorder content-stream segments");
  assert.match(after, /1\.2 0 0 1\.2 14 8 cm/);
  assert.match(after, /0 1 -1 0 315 12 cm/);
});

async function loadNativeUi(pageInfo, overrides = {}, browser = {}, document = undefined) {
  const source = await read("public/editor/js/pdf/08_pdf_native_objects_ui.js");
  const App = {
    state: {
      tool: "pdf-object",
      zoom: 1,
      selectedPageIndex: 0,
      selectedAnnId: null,
      selectedAnnIds: [],
      selectedNativePdfObjectId: null,
      selectedNativePdfObjectIds: [],
      selectionBox: null,
      drag: null,
    },
    getCurrentPage: () => pageInfo,
    clearAnnotationSelection() {},
    updateInspectorVisibility() {},
    renderOverlay() {},
    setStatus() {},
    scheduleLocalBackup() {},
    pushHistory() {},
    markPageDirty() {},
    invalidateNativePdfObjectCache() {},
    queueThumbRender() {},
    queueRenderOverlay() {},
    renderCurrentPage: async () => {},
    getDragThreshold: () => 4,
    getVisibleRect: () => ({ x: 0, y: 0, w: pageInfo.width || 420, h: pageInfo.height || 300 }),
    els: {
      stage: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    },
    transformPdfPoint: (matrix, x, y) => ({
      x: matrix[0] * x + matrix[2] * y + matrix[4],
      y: matrix[1] * x + matrix[3] * y + matrix[5],
    }),
    normalizeRect: (x1, y1, x2, y2) => ({
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      w: Math.abs(x2 - x1),
      h: Math.abs(y2 - y1),
    }),
    uid: () => "group-test",
    ...overrides,
  };
  const context = {
    window: { PDFStudio: App, ...browser },
    document,
    Uint8Array,
    Set,
    Map,
    Math,
    Number,
    Date,
    clearTimeout,
    setTimeout,
  };
  context.window.window = context.window;
  vm.runInNewContext(source, context);
  return App;
}

test("refreshes legacy native analysis to add text while preserving existing edits", async () => {
  const previousVector = {
    id: "vector-old",
    kind: "vector",
    streamIndex: 0,
    rangeStart: 100,
    rangeEnd: 130,
    segmentFingerprint: "same-vector",
    bboxPdf: { x: 10, y: 10, w: 20, h: 20 },
    transformPdf: [1, 0, 0, 1, 12, 7],
    txPdf: 12,
    tyPdf: 7,
    nativePdfGroupId: "saved-group",
  };
  const pageInfo = {
    id: "page-analysis-upgrade",
    sourceBytes: new Uint8Array([1]),
    nativePdfObjectsAnalyzed: true,
    nativePdfObjectsAnalysisVersion: 1,
    nativePdfObjects: [previousVector],
  };
  const refreshedVector = {
    ...previousVector,
    id: "vector-new",
    transformPdf: [1, 0, 0, 1, 0, 0],
    txPdf: 0,
    tyPdf: 0,
    nativePdfGroupId: undefined,
  };
  const App = await loadNativeUi(pageInfo, {
    NATIVE_PDF_OBJECT_ANALYSIS_VERSION: 2,
    inspectNativePdfPage: async () => ({
      objects: [
        refreshedVector,
        {
          id: "text-new",
          kind: "text",
          streamIndex: 0,
          rangeStart: 20,
          rangeEnd: 80,
          segmentFingerprint: "text",
          bboxPdf: { x: 20, y: 200, w: 90, h: 16 },
        },
      ],
      warnings: [],
      truncated: false,
    }),
  });

  assert.equal(await App.prepareNativePdfObjectsForPage(pageInfo, { silent: true }), true);
  assert.equal(pageInfo.nativePdfObjectsAnalysisVersion, 2);
  assert.equal(pageInfo.nativePdfObjects.length, 2);
  assert.deepEqual([...pageInfo.nativePdfObjects[0].transformPdf], [1, 0, 0, 1, 12, 7]);
  assert.equal(pageInfo.nativePdfObjects[0].nativePdfGroupId, "saved-group");
  assert.equal(pageInfo.nativePdfObjects[1].kind, "text");
});

test("supports Shift selection, persistent grouping and precise group movement", async () => {
  const pageInfo = {
    id: "page-selection",
    nativePdfViewportTransform: [1, 0, 0, 1, 0, 0],
    nativePdfObjects: [
      { id: "a", label: "A", bboxPdf: { x: 0, y: 0, w: 10, h: 10 } },
      { id: "b", label: "B", bboxPdf: { x: 20, y: 0, w: 10, h: 10 } },
      { id: "c", label: "C", bboxPdf: { x: 100, y: 100, w: 10, h: 10 } },
    ],
  };
  let renderOptions = null;
  const App = await loadNativeUi(pageInfo, {
    renderCurrentPage: async options => { renderOptions = options; },
  });

  App.selectNativePdfObject("a");
  App.selectNativePdfObject("b", true);
  assert.deepEqual([...App.state.selectedNativePdfObjectIds], ["a", "b"]);

  assert.equal(App.toggleSelectedNativePdfObjectGroup(), true);
  assert.equal(pageInfo.nativePdfObjects[0].nativePdfGroupId, pageInfo.nativePdfObjects[1].nativePdfGroupId);

  App.clearNativePdfObjectSelection(false);
  App.selectNativePdfObject("a");
  assert.deepEqual([...App.state.selectedNativePdfObjectIds], ["a", "b"]);

  App.startNativePdfObjectMove({
    button: 0,
    currentTarget: { dataset: { nativePdfObjectId: "a" } },
    clientX: 0,
    clientY: 0,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    preventDefault() {},
    stopPropagation() {},
  });
  App.updateNativePdfObjectMove({ clientX: 12, clientY: 7, shiftKey: false });

  assert.equal(pageInfo.nativePdfObjects[0].txPdf, 12);
  assert.equal(pageInfo.nativePdfObjects[0].tyPdf, 7);
  assert.equal(pageInfo.nativePdfObjects[1].txPdf, 12);
  assert.equal(pageInfo.nativePdfObjects[1].tyPdf, 7);
  assert.equal(pageInfo.nativePdfObjects[2].txPdf, undefined);

  await App.finishNativePdfObjectMove();
  assert.equal(renderOptions?.preserveCanvas, true);

  assert.equal(App.toggleSelectedNativePdfObjectGroup(), true);
  assert.equal(pageInfo.nativePdfObjects[0].nativePdfGroupId, undefined);
  assert.equal(pageInfo.nativePdfObjects[1].nativePdfGroupId, undefined);
});

test("selects native PDF objects with a marquee and deletes a group in one render", async () => {
  const pageInfo = {
    id: "page-marquee",
    nativePdfViewportTransform: [1, 0, 0, 1, 0, 0],
    nativePdfObjects: [
      { id: "a", label: "A", bboxPdf: { x: 0, y: 0, w: 10, h: 10 } },
      { id: "b", label: "B", bboxPdf: { x: 20, y: 0, w: 10, h: 10 } },
      { id: "c", label: "C", bboxPdf: { x: 100, y: 100, w: 10, h: 10 } },
    ],
  };
  let renderCount = 0;
  const App = await loadNativeUi(pageInfo, {
    getSetting: () => false,
    renderCurrentPage: async options => {
      assert.equal(options?.preserveCanvas, true);
      renderCount += 1;
    },
  });

  const box = {
    nativePdfObjects: true,
    start: { x: -1, y: -1 },
    current: { x: 35, y: 15 },
  };
  assert.deepEqual([...App.getNativePdfObjectMarqueeCandidateIds(box)], ["a", "b"]);

  App.state.drag = { type: "nativePdfObjectMarquee", moved: true, additive: false, originalIds: [] };
  App.state.selectionBox = box;
  assert.equal(App.finishNativePdfObjectMarquee(), true);
  assert.deepEqual([...App.state.selectedNativePdfObjectIds], ["a", "b"]);

  App.toggleSelectedNativePdfObjectGroup();
  await App.deleteSelectedNativePdfObject();
  assert.equal(pageInfo.nativePdfObjects[0].deleted, true);
  assert.equal(pageInfo.nativePdfObjects[1].deleted, true);
  assert.equal(pageInfo.nativePdfObjects[2].deleted, undefined);
  assert.equal(renderCount, 1);
});

test("captures deleted pixels before mutation and starts disintegration after the PDF rerender", async () => {
  const pageInfo = {
    id: "page-delete-effect",
    nativePdfObjects: [{ id: "a", label: "A", bboxPdf: { x: 0, y: 0, w: 10, h: 10 } }],
  };
  const timeline = [];
  const App = await loadNativeUi(pageInfo, { getSetting: () => false });
  App.state.selectedNativePdfObjectId = "a";
  App.state.selectedNativePdfObjectIds = ["a"];
  App.captureNativePdfObjectDisintegration = objects => {
    assert.equal(objects[0].deleted, undefined);
    timeline.push("capture");
    return { marker: "captured" };
  };
  App.renderCurrentPage = async options => {
    assert.equal(options?.preserveCanvas, true);
    assert.equal(pageInfo.nativePdfObjects[0].deleted, true);
    timeline.push("render");
    options.onCanvasReady();
  };
  App.playNativePdfObjectDisintegration = effect => {
    assert.equal(effect.marker, "captured");
    timeline.push("play");
    return true;
  };

  assert.equal(await App.deleteSelectedNativePdfObject(), true);
  assert.deepEqual(timeline, ["capture", "render", "play"]);
});

test("fine dust accepts any positive selection size and respects reduced motion", async () => {
  const app = await loadNativeUi({});
  assert.equal(app.shouldAnimateNativePdfObjectDeletion(24), true);
  assert.equal(app.shouldAnimateNativePdfObjectDeletion(25), true);
  assert.equal(app.shouldAnimateNativePdfObjectDeletion(1_000_000), true);
  const reduced = await loadNativeUi({}, {}, {matchMedia: () => ({matches:true})});
  assert.equal(app.shouldAnimateNativePdfObjectDeletion(0), false);
  assert.equal(reduced.shouldAnimateNativePdfObjectDeletion(1), false);
  assert.equal(reduced.shouldAnimateNativePdfObjectDeletion(5000), false);
});

test("one layer disperses only changed ink, cancels stale frames and bounds high zoom", async () => {
  const page = {width:9000,height:6000,nativePdfViewportTransform:[1,0,0,1,0,0]};
  let next, layer, removed = 0, reads = 0;
  const canvas = {width:18000,height:12000,clientWidth:9000,clientHeight:6000};
  const context = {
    drawImage() {},
    getImageData(x,y,w,h) {
      assert.ok(w*h <= 320000);
      const data = new Uint8ClampedArray(w*h*4).fill(255);
      data.set([4,8,16,255],0); // unchanged line underneath
      if (reads++ % 2 === 0) data.set([58,72,86,255],16);
      return {data};
    },
    createImageData(w,h) { return {data:new Uint8ClampedArray(w*h*4)}; },
    putImageData(frame) { layerPixels = frame.data; }
  };
  let layerPixels;
  const document = {createElement: tag => {
    assert.equal(tag,"canvas");
    return {getContext:() => context, style:{}, setAttribute(){}, remove(){ removed++; }};
  }};
  const app = await loadNativeUi(page, {
    els:{canvas,stage:{appendChild(node){ layer = node; }}}
  }, {
    requestAnimationFrame(fn) { next = fn; return 1; },
    cancelAnimationFrame() { next = null; }
  }, document);
  const run = width => {
    const obj = {bboxPdf:{x:0,y:0,w:width,h:width}};
    const capture = app.captureNativePdfObjectDisintegration([obj,obj],page);
    assert.equal(app.playNativePdfObjectDisintegration(capture,page),true);
  };
  run(40);
  assert.equal(reads,2);
  assert.equal(layer.className,"native-pdf-disintegration-layer");
  const origin = layerPixels.indexOf(58);
  assert.deepEqual([...layerPixels.filter(x => x !== 0)], [58,72,86,255]);
  next(0);
  next(290);
  assert.notEqual(layerPixels.indexOf(58),origin);
  assert.ok(layerPixels.includes(58));
  run(9000);
  assert.equal(removed,1);
  next(400);
  app.state.renderToken = 2;
  next(430);
  assert.equal(removed,2);
  assert.equal(next,null);
  run(40);
  next(500);
  next(1250);
  assert.equal(removed,3);
  assert.equal(next,null);
  context.getImageData = () => { throw Error("unavailable"); };
  assert.equal(app.captureNativePdfObjectDisintegration([{bboxPdf:{x:1,y:2,w:4,h:3}}],page),null);
});

test("bulk animation compares just the viewport with no per-object geometry reads", async () => {
  const page = {width:12000,height:8000};
  const canvas = {width:24000,height:16000,clientWidth:12000,clientHeight:8000};
  let reads = 0, layers = 0, bounds = 0;
  const context = {
    drawImage() {},
    getImageData(x,y,w,h) {
      const data = new Uint8ClampedArray(w*h*4);
      if (!reads++) data.set([1,2,3,255]);
      return {data};
    },
    createImageData(w,h) { return {data:new Uint8ClampedArray(w*h*4)}; },
    putImageData() {}
  };
  const doc = {createElement:() => ({getContext:() => context, style:{}, setAttribute(){}, remove(){}})};
  const app = await loadNativeUi(page, {
    els:{canvas,stage:{appendChild(){layers++;}}},
    getStageWrapPdfRect:() => ({x:200,y:400,w:1280,h:720})
  }, {requestAnimationFrame:() => 1}, doc);
  app.getNativePdfObjectUiBox = () => { bounds++; };
  const capture = app.captureNativePdfObjectDisintegration(new Array(1_000_000),page);
  assert.equal(bounds,0);
  assert.deepEqual([capture.left,capture.top,capture.width,capture.height],[198,398,1284,724]);
  assert.ok(capture.scratch.width*capture.scratch.height <= 320000);
  assert.equal(app.playNativePdfObjectDisintegration(capture,page),true);
  assert.equal(reads,2);
  assert.equal(layers,1);
});

test("mass deletion keeps progress feedback and plays one effect when the new canvas is ready", async () => {
  const objectCount = 5000;
  const pageInfo = {
    id: "page-mass-delete",
    nativePdfObjects: Array.from({ length: objectCount }, (_, index) => ({
      id: `object-${index}`,
      label: `Oggetto ${index}`,
      bboxPdf: { x: index, y: 0, w: 1, h: 1 },
    })),
  };
  const timeline = [];
  let toastOptions = null;
  const App = await loadNativeUi(pageInfo, {
    getSetting: () => false,
    renderCurrentPage: async options => {
      timeline.push(["render"]);
      options.onCanvasReady();
    },
    showToast: (message, type, options) => {
      timeline.push(["toast", message, type]);
      toastOptions = options;
    },
  });
  App.captureNativePdfObjectDisintegration = objects => {
    timeline.push(["capture",objects.length]);
    return {count:objects.length};
  };
  App.playNativePdfObjectDisintegration = effect => timeline.push(["play",effect.count]);
  App.beginNativePdfDeleteProgress = (count, options) => timeline.push(["begin", count, options.immediate]);
  App.updateNativePdfDeleteProgress = (phase, step) => timeline.push(["phase", phase, step]);
  App.yieldNativePdfDeleteUi = async () => timeline.push(["yield"]);
  App.finishNativePdfDeleteProgress = () => timeline.push(["finish"]);
  App.state.selectedNativePdfObjectIds = pageInfo.nativePdfObjects.map(object => object.id);

  assert.equal(await App.deleteSelectedNativePdfObject(), true);
  assert.ok(pageInfo.nativePdfObjects.every(object => object.deleted === true));
  assert.deepEqual(timeline, [
    ["begin", objectCount, true],
    ["yield"],
    ["capture",objectCount],
    ["phase", "Preparazione pagina in background", 2],
    ["yield"],
    ["render"],
    ["play",objectCount],
    ["finish"],
    ["toast", `${objectCount} oggetti eliminati`, "info"],
  ]);
  assert.equal(toastOptions.actionLabel, "Annulla");
  assert.equal(toastOptions.duration, 6500);
});

test("starts a native PDF marquee from coordinates outside the page", async () => {
  const pageInfo = {
    id: "page-outside-marquee",
    nativePdfObjects: [],
  };
  let prevented = false;
  const App = await loadNativeUi(pageInfo, {
    screenToPdfPoint: () => ({ x: -40, y: -25 }),
  });

  assert.equal(App.startNativePdfObjectMarquee({
    button: 0,
    clientX: 10,
    clientY: 20,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    preventDefault() { prevented = true; },
  }), true);
  assert.equal(prevented, true);
  assert.deepEqual({ ...App.state.selectionBox.start }, { x: -40, y: -25 });
});

test("does not gate the PDF object marquee to the page rectangle", async () => {
  const events = await read("public/editor/js/events/01_stage_events.js");

  assert.match(events, /if \(App\.state\.tool === "pdf-object"\) \{[\s\S]{0,500}findNativePdfObjectAtPoint[\s\S]{0,500}startNativePdfObjectMarquee/);
  assert.doesNotMatch(events, /isEventInsideStagePage\?\.\(event\)[^\n]*startNativePdfObjectMarquee/);
});

test("resizes and rotates one shared native PDF selection frame", async () => {
  const pageInfo = {
    id: "page-transform",
    width: 420,
    height: 300,
    nativePdfViewportTransform: [1, 0, 0, 1, 0, 0],
    nativePdfObjects: [
      { id: "a", label: "A", bboxPdf: { x: 0, y: 0, w: 10, h: 10 } },
      { id: "b", label: "B", bboxPdf: { x: 20, y: 0, w: 10, h: 10 } },
    ],
  };
  let renderCount = 0;
  const App = await loadNativeUi(pageInfo, {
    renderCurrentPage: async options => {
      assert.equal(options?.preserveCanvas, true);
      renderCount += 1;
    },
  });

  App.setNativePdfObjectSelection(["a", "b"]);
  App.startResizeNativePdfSelection({
    button: 0,
    currentTarget: { dataset: { resize: "se" } },
    clientX: 30,
    clientY: 10,
    preventDefault() {},
    stopPropagation() {},
  });
  App.updateResizeNativePdfSelection({ clientX: 60, clientY: 20, shiftKey: false });

  assert.deepEqual([...pageInfo.nativePdfObjects[0].transformPdf], [2, 0, 0, 2, 0, 0]);
  assert.deepEqual([...pageInfo.nativePdfObjects[1].transformPdf], [2, 0, 0, 2, 0, 0]);
  await App.finishResizeNativePdfSelection();

  App.startRotateNativePdfSelection({
    button: 0,
    clientX: 30,
    clientY: -28,
    preventDefault() {},
    stopPropagation() {},
  });
  App.updateRotateNativePdfSelection({ clientX: 68, clientY: 10, shiftKey: true });

  const firstTransform = [...pageInfo.nativePdfObjects[0].transformPdf].map(value => Math.round(value * 1000) / 1000);
  const secondTransform = [...pageInfo.nativePdfObjects[1].transformPdf].map(value => Math.round(value * 1000) / 1000);
  assert.deepEqual(firstTransform, [0, 2, -2, 0, 40, -20]);
  assert.deepEqual(secondTransform, [0, 2, -2, 0, 40, -20]);
  await App.finishRotateNativePdfSelection();
  assert.equal(renderCount, 2);
});

test("keeps the native PDF selection frame oriented with a rotated object", async () => {
  const angle = Math.PI / 4;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const pageInfo = {
    id: "page-oriented-frame",
    nativePdfViewportTransform: [1, 0, 0, 1, 0, 0],
    nativePdfObjects: [{
      id: "rotated",
      bboxPdf: { x: 0, y: 0, w: 20, h: 10 },
      transformPdf: [cosine, sine, -sine, cosine, 40, 20],
    }],
  };
  const App = await loadNativeUi(pageInfo);
  App.setNativePdfObjectSelection(["rotated"], { render: false });

  const frame = App.getNativePdfSelectionFrame(pageInfo);
  assert.ok(frame);
  assert.deepEqual(
    [frame.width, frame.height].sort((left, right) => left - right).map(value => Math.round(value)),
    [10, 20],
  );
  assert.ok(Math.abs(frame.axisX.x) > 0.6 && Math.abs(frame.axisX.y) > 0.6);
  assert.ok(frame.bounds.w > 20 && frame.bounds.h > 20, "the frame bounds may expand, but its edges stay rotated");
});

test("sorts native hit targets by the original PDF paint sequence", async () => {
  const App = await loadNativeUi({ nativePdfObjects: [] });
  const objects = [
    { id: "last-stream", streamIndex: 1, rangeStart: 1 },
    { id: "later", streamIndex: 0, rangeStart: 900 },
    { id: "earlier", streamIndex: 0, rangeStart: 20 },
  ];

  objects.sort(App.compareNativePdfPaintOrder);
  assert.deepEqual(objects.map(object => object.id), ["earlier", "later", "last-stream"]);
});

test("indexes 20000 native objects in chunks and queries only the requested area", async () => {
  const objectCount = 20000;
  const pageInfo = {
    id: "page-spatial-load",
    width: 1000,
    height: 500,
    nativePdfObjectsAnalyzed: true,
    nativePdfViewportTransform: [1, 0, 0, 1, 0, 0],
    nativePdfViewportWidth: 1000,
    nativePdfViewportHeight: 500,
    nativePdfObjects: Array.from({ length: objectCount }, (_, index) => ({
      id: `object-${index}`,
      kind: "vector",
      streamIndex: 0,
      rangeStart: index,
      bboxPdf: {
        x: (index % 250) * 4,
        y: Math.floor(index / 250) * 4,
        w: 2,
        h: 2,
      },
    })),
  };
  const App = await loadNativeUi(pageInfo);
  let yields = 0;
  const startedAt = performance.now();
  const index = await App.buildNativePdfObjectSpatialIndex(pageInfo, {
    cellSize: 32,
    yieldEvery: 500,
    yieldControl: async () => { yields += 1; },
  });
  const elapsed = performance.now() - startedAt;

  assert.equal(index.count, objectCount);
  assert.ok(yields >= 39, "index construction must yield between chunks");
  assert.ok(elapsed < 5000, `spatial index took ${Math.round(elapsed)}ms`);
  const nearby = App.queryNativePdfObjectSpatialIndex(pageInfo, { x: 0, y: 0, w: 20, h: 20 });
  assert.ok(nearby.length > 0 && nearby.length < 100);

  const marqueeIds = App.getNativePdfObjectMarqueeCandidateIds({
    nativePdfObjects: true,
    start: { x: 0, y: 0 },
    current: { x: 20, y: 20 },
  });
  assert.equal(marqueeIds.length, 25);

  const frame = App.getNativePdfSelectionFrame(pageInfo, pageInfo.nativePdfObjects);
  assert.ok(frame?.bounds.w >= 998 && frame?.bounds.h >= 318);
});

test("spatial hit testing selects the topmost overlapping PDF object", async () => {
  const pageInfo = {
    id: "page-spatial-hit",
    nativePdfObjectsAnalyzed: true,
    nativePdfViewportTransform: [1, 0, 0, 1, 0, 0],
    nativePdfViewportWidth: 100,
    nativePdfViewportHeight: 100,
    nativePdfObjects: [
      { id: "under", streamIndex: 0, rangeStart: 10, bboxPdf: { x: 10, y: 10, w: 30, h: 30 } },
      { id: "over", streamIndex: 0, rangeStart: 20, bboxPdf: { x: 10, y: 10, w: 30, h: 30 } },
    ],
  };
  const App = await loadNativeUi(pageInfo);
  await App.buildNativePdfObjectSpatialIndex(pageInfo, { yieldControl: async () => {} });
  assert.equal(App.findNativePdfObjectAtPoint({ x: 20, y: 20 }, pageInfo)?.id, "over");
});

test("loads the native object tool without creating editor annotations", async () => {
  const [html, ui, worker, asyncAnalysis, stageEvents, history, project, backup, styles, serviceWorker] = await Promise.all([
    read("public/editor/index.html"),
    read("public/editor/js/pdf/08_pdf_native_objects_ui.js"),
    read("public/editor/js/pdf/07a_pdf_native_objects_worker.js"),
    read("public/editor/js/pdf/07b_pdf_native_objects_async.js"),
    read("public/editor/js/events/01_stage_events.js"),
    read("public/editor/js/core/06_history.js"),
    read("public/editor/js/project/01_project_file.js"),
    read("public/editor/js/project/00_local_backup.js"),
    read("public/editor/style.css"),
    read("public/editor/sw.js"),
  ]);

  assert.match(html, /data-tool="pdf-object"/);
  assert.match(html, /07_pdf_native_objects_engine\.js/);
  assert.match(html, /07b_pdf_native_objects_async\.js/);
  assert.match(worker, /importScripts\("07_pdf_native_objects_engine\.js"\)/);
  assert.match(asyncAnalysis, /new window\.Worker/);
  assert.match(serviceWorker, /07a_pdf_native_objects_worker\.js/);
  assert.match(history, /nativePdfObjectSpatialIndex:\s*null/);
  assert.match(ui, /nativePdfObjects/);
  assert.match(ui, /nativePdfObjectMarquee/);
  assert.match(ui, /toggleSelectedNativePdfObjectGroup/);
  assert.match(ui, /renderNativePdfSelectionBox/);
  assert.match(ui, /startResizeNativePdfSelection/);
  assert.match(ui, /startRotateNativePdfSelection/);
  assert.match(ui, /getNativePdfSelectionFrame/);
  assert.match(ui, /appendNativePdfPolygon/);
  assert.match(ui, /compareNativePdfPaintOrder/);
  assert.match(ui, /preserveCanvas: true/);
  assert.match(ui, /captureNativePdfObjectDisintegration/);
  assert.match(ui, /playNativePdfObjectDisintegration/);
  assert.match(html, /data-inspector-section="pdf-object"/);
  assert.match(html, /id="nativePdfEditBtn"/);
  assert.match(html, /id="nativePdfGroupBtn"/);
  assert.match(html, /id="nativePdfDeleteBtn"/);
  assert.match(styles, /\.native-pdf-object-frame/);
  assert.match(styles, /\.native-pdf-object-map/);
  assert.match(styles, /\.native-pdf-selection-frame/);
  assert.match(styles, /\.native-pdf-selection-box/);
  assert.match(styles, /\.native-pdf-selection-handle/);
  assert.match(styles, /\.native-pdf-selection-rotate-handle/);
  assert.match(styles, /\.native-pdf-disintegration-layer/);
  assert.doesNotMatch(styles, /native-pdf-disintegration-fragment/);
  assert.match(stageEvents, /nativePdfObjectResize/);
  assert.match(stageEvents, /nativePdfObjectRotate/);
  assert.doesNotMatch(ui, /native-pdf-object-delete/);
  assert.doesNotMatch(styles, /\.native-pdf-object-delete/);
  assert.doesNotMatch(ui, /annotations\.push/);
  assert.match(project, /nativePdfObjects/);
  assert.match(backup, /transformPdf/);
});

async function drawingDocument(...sources) {
  const doc = await PDFLib.PDFDocument.create();
  const page = doc.addPage([600, 500]);
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  page.node.setFontDictionary(PDFLib.PDFName.of("F"), font.ref);
  const refs = sources.map(source => doc.context.register(doc.context.flateStream(source)));
  page.node.set(PDFLib.PDFName.of("Contents"), doc.context.obj(refs));
  return PDFLib.PDFDocument.load(await doc.save());
}

test("pen strokes crossing stream boundaries stay independently editable", async () => {
  const app = await loadNativeEngine();
  const doc = await drawingDocument("q 2 w 10 10 m 20 20 l", "30 40 l 100 100 m 150 140 l 250 220 m 290 240 l s Q");
  const {objects} = app.inspectNativePdfPageInDocument(doc);
  assert.equal(objects.length, 3);
  assert.equal(objects[0].strokePoints.length, 6);
  assert.ok(objects[0].bboxPdf.w < 23);
  app.setNativePdfObjectTransform(objects[1], [1,0,0,1,7,0]);
  objects[2].deleted = true;
  app.applyNativePdfObjectsToDocument(doc, 0, objects);
  const reload = await PDFLib.PDFDocument.load(await doc.save());
  const after = app.inspectNativePdfPageInDocument(reload).objects;
  assert.equal(after.length, 2);
  assert.equal(after[0].bboxPdf.x, objects[0].bboxPdf.x);
  assert.equal(after[1].bboxPdf.x, objects[1].bboxPdf.x + 7);
  assert.doesNotMatch(decodePageContent(reload), /290 240 l/);
});

test("compound fills, clipping and state changes do not become independent strokes", async () => {
  const app = await loadNativeEngine();
  for (const stream of [
    "10 10 80 80 re 30 30 20 20 re f*",
    "q 10 10 80 80 re 30 30 20 20 re W S Q",
    "10 10 m 20 20 l 2 w 130 130 m 140 140 l S",
  ]) assert.equal(app.analyzeNativePdfContentStream(stream).objects.length, 1);
});

test("keeps adjacent fragments together and separates labels, styles, lines and TJ columns", async () => {
  const app = await loadNativeEngine();
  const doc = await drawingDocument([
    "BT /F 12 Tf 16 TL 20 400 Td (Label) Tj ( one) Tj",
    "200 0 Td (Second) Tj T* (Below) Tj",
    "1 0 0 1 20 300 Tm [(A) -30 (B) -5000 (C)] TJ",
    "1 0 0 rg (Red) Tj ET"
  ].join("\n"));
  const {objects} = app.inspectNativePdfPageInDocument(doc);
  assert.equal(objects.length, 6);
  assert.ok(objects.every(o => o.kind === "text" && o.textSpan));
  assert.equal(objects[1].bboxPdf.x, 220);
  assert.equal(objects[2].bboxPdf.y, objects[1].bboxPdf.y - 16);
  assert.ok(objects[4].bboxPdf.x > objects[3].bboxPdf.x + 60);
  app.setNativePdfObjectTransform(objects[1], [1,0,0,1,40,0]);
  objects[3].deleted = true;
  app.applyNativePdfObjectsToDocument(doc, 0, objects);
  const source = decodePageContent(doc);
  assert.doesNotMatch(source, /\(A\)|\(B\)/);
  assert.match(source, /\(C\)/);
  const after = app.inspectNativePdfPageInDocument(doc).objects;
  assert.equal(after.length, 5);
  assert.equal(after[1].bboxPdf.x, 260);
  for (const [i,j] of [[0,0],[2,2],[3,4],[4,5]]) {
    assert.ok(Math.abs(after[i].bboxPdf.x - objects[j].bboxPdf.x) < 0.001);
    assert.ok(Math.abs(after[i].bboxPdf.y - objects[j].bboxPdf.y) < 0.001);
  }
});

test("rotated text splits along its own baseline and keeps clipping text protected", async () => {
  const app = await loadNativeEngine();
  const source = "BT /F 12 Tf 0 1 -1 0 120 30 Tm (AB) Tj 0 1 -1 0 120 180 Tm (CD) Tj ET";
  const objects = app.analyzeNativePdfContentStream(source).objects;
  assert.equal(objects.length,2);
  assert.equal(objects[1].bboxPdf.y,180);
  assert.equal(app.analyzeNativePdfContentStream(source.replace("BT","BT 7 Tr")).objects.length,0);
});

test("CAD runs respect cell borders, preserve unrelated paths, and split back into strokes", async () => {
  const app = await loadNativeEngine();
  const glyph = x => `${x} 60 m ${x+2} 68 l ${x+4} 60 l`;
  const doc = await drawingDocument("0.8 w "+[10,16,22].map(glyph).join(" ")+
    " 29 40 m 29 80 l "+[32,38,44].map(glyph).join(" ")+" S");
  const {objects} = app.inspectNativePdfPageInDocument(doc);
  assert.equal(objects.length,3);
  assert.deepEqual([...objects.map(o=>o.kind)], ["text","vector","text"]);
  assert.equal(objects[0].vectorParts.length,3);
  objects[0].deleted=true;
  app.applyNativePdfObjectsToDocument(doc,0,objects);
  const content = decodePageContent(doc);
  assert.doesNotMatch(content,/10 60 m/);
  assert.match(content,/29 40 m 29 80 l/);
  assert.match(content,/32 60 m/);
  const page = { nativePdfObjects: objects, nativePdfViewportTransform: [1,0,0,1,0,0] };
  const ui = await loadNativeUi(page);
  ui.selectNativePdfObject(objects[2].id);
  assert.equal(ui.toggleSelectedNativePdfObjectGroup(),true);
  assert.equal(ui.getSelectedNativePdfObjects().length,3);
  assert.ok(ui.getSelectedNativePdfObjects().every(o=>!o.vectorParts && o.kind==="vector"));
});

test("clicks and crossing windows test actual strokes including transformed outlines", async () => {
  const engine = await loadNativeEngine();
  const objects = engine.analyzeNativePdfContentStream("10 10 m 90 90 l 10 15 m 90 95 l S 0 0 120 120 re S").objects;
  const page = { nativePdfObjects: objects, nativePdfViewportTransform: [1,0,0,1,0,0] };
  const ui = await loadNativeUi(page);
  await ui.buildNativePdfObjectSpatialIndex(page);
  assert.equal(ui.findNativePdfObjectAtPoint({x:50,y:50}),objects[0]);
  assert.equal(ui.findNativePdfObjectAtPoint({x:50,y:55}),objects[1]);
  assert.equal(ui.findNativePdfObjectAtPoint({x:25,y:70}),null);
  const crossing = (x,y) => ui.getNativePdfObjectMarqueeCandidateIds({
    nativePdfObjects:true, start:{x:x+2,y:y-2}, current:{x:x-2,y:y+2}
  });
  assert.equal(crossing(25,70).length,0);
  assert.equal(crossing(50,50)[0],objects[0].id);
  engine.setNativePdfObjectTransform(objects[0],[0,1,-1,0,100,0]);
  ui.invalidateNativePdfObjectSpatialIndex(page);
  await ui.buildNativePdfObjectSpatialIndex(page);
  assert.equal(ui.findNativePdfObjectAtPoint({x:30,y:70}),objects[0]);
  assert.equal(ui.findNativePdfObjectAtPoint({x:30,y:30},page,{tolerance:1}),null);
});

test("direct edits keep the original font reference, text matrix, size and color across preview and export", async () => {
  const app = await loadNativeEngine();
  const bytes = await createFixture();
  const doc = await PDFLib.PDFDocument.load(bytes);
  const {objects} = app.inspectNativePdfPageInDocument(doc);
  const object = objects.find(o=>o.kind==="text");
  const field = app.readNativePdfTextField(doc,0,object);
  assert.equal(field.name,"Helvetica");
  assert.equal(field.original,"TESTO ORIGINALE");
  const page = {id:"test",nativePdfObjects:objects};
  const key = app.getNativePdfRenderKey(page);
  object.textValue = "Prova è (A) / #";
  assert.notEqual(key,app.getNativePdfRenderKey(page));
  const before = decodePageContent(doc);
  const delta = app.buildNativePreviewDelta(doc,bytes,0,objects);
  assert.equal(decodePageContent(doc),before);
  app.applyNativePdfObjectsToDocument(doc,0,JSON.parse(JSON.stringify(objects)));
  for (const data of [Buffer.concat([bytes,delta]),await doc.save()]) {
    const edited = await PDFLib.PDFDocument.load(data);
    const after = decodePageContent(edited);
    assert.equal(before.replace(/<[\da-f]+> Tj/i,""),after.replace(/\[<[\da-f]+>\] TJ/i,""));
    const text = app.inspectNativePdfPageInDocument(edited).objects.find(o=>o.kind==="text");
    assert.equal(app.readNativePdfTextField(edited,0,text).original,object.textValue);
    assert.equal(text.bboxPdf.h,object.bboxPdf.h);
    assert.equal(text.bboxPdf.x,object.bboxPdf.x);
  }
});

test("kerning survives a partial edit and a longer string leaves adjacent TJ text in position", async () => {
  const app = await loadNativeEngine();
  const doc = await drawingDocument("BT /F 1 Tf 12 0 0 12 40 310 Tm", "[(A)-20(V)-3500(B)]TJ 0 -2 Td (C) Tj ET");
  const {objects} = app.inspectNativePdfPageInDocument(doc);
  assert.equal(objects.length,3);
  assert.equal(app.readNativePdfTextField(doc,0,objects[0]).original,"AV");
  objects[0].textValue = "AVA";
  objects[2].textValue = "XYZ";
  app.applyNativePdfObjectsToDocument(doc,0,objects);
  const saved = await PDFLib.PDFDocument.load(await doc.save());
  assert.match(decodePageContent(saved),/<41> -20 <5641> 667 -3500/);
  const updated = app.inspectNativePdfPageInDocument(saved).objects;
  assert.ok(Math.abs(objects[1].bboxPdf.x-updated[1].bboxPdf.x)<0.0001);
  assert.equal(updated[2].bboxPdf.y,objects[2].bboxPdf.y);
  assert.equal(app.readNativePdfTextField(saved,0,updated[2]).original,"XYZ");
});

test("unavailable characters, outlined lettering, unsupported rotation and protected documents fail closed", async () => {
  const app = await loadNativeEngine();
  const doc = await drawingDocument("BT /F 12 Tf (ABC) Tj ET BT /F 12 Tf 0 1 -1 0 30 40 Tm (ABC) Tj ET");
  const [object,rotated] = app.inspectNativePdfPageInDocument(doc).objects;
  const before = decodePageContent(doc);
  for (const other of [rotated,{...object,vectorParts:[{}]}]) {
    assert.throws(()=>app.readNativePdfTextField(doc,0,other),/font originale/);
  }
  assert.throws(()=>app.readNativePdfTextField({isEncrypted:true},0,object),/protett/);
  object.textValue = "Nuovo 🦊";
  assert.throws(()=>app.applyNativePdfObjectsToDocument(doc,0,[object]),/non disponibile/);
  assert.equal(decodePageContent(doc),before);
  object.deleted = true;
  app.applyNativePdfObjectsToDocument(doc,0,[object]);
  assert.doesNotMatch(decodePageContent(doc),/Tf \(ABC\) Tj/);
});

test("custom subset mapping uses exact font codes and never guesses missing or duplicate variants", async () => {
  const app = await loadNativeEngine();
  const doc = await drawingDocument("BT /F 10 Tf <01020304> Tj ET");
  const ctx = doc.context;
  const cmap = "2 beginbfrange\n<01><03><0041>\n<04><05>[<0031><0031>]\nendbfrange\n1 beginbfchar\n<06><0044>\nendbfchar";
  const font = ctx.obj({
    Type:"Font",Subtype:"Type1",BaseFont:"ABCDEF+Subset",FirstChar:1,LastChar:6,
    Widths:[500,500,500,500,600,0],
    FontDescriptor:ctx.obj({FontFile3:ctx.register(ctx.flateStream("fixture"))}),
    ToUnicode:ctx.register(ctx.flateStream(cmap))
  });
  doc.getPage(0).node.setFontDictionary(PDFLib.PDFName.of("F"),ctx.register(font));
  const [object] = app.inspectNativePdfPageInDocument(doc).objects;
  const field = app.readNativePdfTextField(doc,0,object);
  assert.equal(field.original,"ABC1");
  assert.throws(()=>app.prepareNativePdfTextEdit(field,"D"),/non disponibile/);
  assert.equal(app.prepareNativePdfTextEdit(field,"1CA").body,"<040301>");
  object.textValue = "1CA";
  app.applyNativePdfObjectsToDocument(doc,0,[object]);
  assert.match(decodePageContent(doc),/\/F 10 Tf \[<040301>\] TJ/);
});

test("double click edits a single field, records history only on change and can restore the source", async () => {
  const engine = await loadNativeEngine();
  const doc = await drawingDocument("BT /F 12 Tf (ABC) Tj ET");
  const {objects} = engine.inspectNativePdfPageInDocument(doc);
  const [object] = objects;
  const field = engine.readNativePdfTextField(doc,0,object);
  const page = {nativePdfObjects:objects};
  const history=[];
  const app = await loadNativeUi(page,{...engine,pushHistory:()=>history.push(object.textValue)});
  let selected;
  app.editNativePdfText = o => {selected=o;};
  app.startNativePdfObjectMoveById({button:0,detail:2,preventDefault(){},stopPropagation(){}},object.id);
  assert.equal(selected,object);
  assert.equal(app.state.drag,null);
  assert.equal(await app.commitNativePdfText(page,object,field,"ABC"),false);
  await assert.rejects(app.commitNativePdfText(page,object,field,"🦊"),/non disponibile/);
  assert.equal(history.length,0);
  assert.equal(await app.commitNativePdfText(page,object,field,"ABCDEF"),true);
  assert.ok(object.bboxPdf.w>field.spec.width);
  assert.equal(await app.commitNativePdfText(page,object,field,"ABC"),true);
  assert.deepEqual(history,[undefined,"ABCDEF"]);
  assert.equal(object.bboxPdf.w,field.spec.width);
  assert.equal(app.hasNativePdfObjectEdits(page),false);
});

test("the native text field blocks an unavailable glyph, cancels cleanly and applies a valid correction", async () => {
  const engine = await loadNativeEngine();
  const doc = await drawingDocument("BT /F 12 Tf (ABC) Tj ET");
  const {objects} = engine.inspectNativePdfPageInDocument(doc);
  const object = objects[0];
  const page = {nativePdfObjects:objects};
  let active;
  function createElement() {
    const input = {
      addEventListener(type,fn){ this[type]=fn; },
      focus(){}, select(){}, setAttribute(){}, removeAttribute(){}
    };
    const nodes = {input,small:{},p:{},form:{},'[type="submit"]':{},'[type="button"]':{}};
    return {
      nodes,querySelector(selector){return nodes[selector];},
      setAttribute(){},addEventListener(){},showModal(){active=this;},close(){active=null;}
    };
  }
  const app = await loadNativeUi(page,{
    ...engine,
    readNativePdfTextFieldResponsive: async () => structuredClone(engine.readNativePdfTextField(doc,0,object))
  },{},{createElement,body:{appendChild(){}}});
  app.setNativePdfObjectSelection([object.id]);
  await app.focusNativePdfObjectEditor();
  assert.equal(active.nodes.input.value,"ABC");
  active.nodes.input.value="😀";
  active.nodes.input.input();
  assert.equal(active.nodes['[type="submit"]'].disabled,true);
  await active.nodes.form.onsubmit({preventDefault(){}});
  assert.equal(object.textValue,undefined);
  active.nodes['[type="button"]'].onclick();
  assert.equal(active,null);
  await app.focusNativePdfObjectEditor();
  active.nodes.input.value="ABCDEF";
  active.nodes.input.input();
  assert.match(active.nodes.p.textContent,/più largo/);
  await active.nodes.form.onsubmit({preventDefault(){}});
  assert.equal(active,null);
  assert.equal(object.textValue,"ABCDEF");
});

test("Ctrl click toggles membership while Ctrl drag copies groups once on release at viewport scale", async () => {
  const page = {nativePdfViewportTransform:[1,0,0,-1,0,400],
    nativePdfObjects:["a","b","c"].map((id,i)=>({id,bboxPdf:{x:i*15,y:20,w:10,h:8},
      nativePdfGroupId:i<2?"group":null,txPdf:3}))};
  let history=0;
  const app = await loadNativeUi(page,{pushHistory:()=>history++});
  app.state.zoom=2;
  const start = id=>app.startNativePdfObjectMoveById({button:0,ctrlKey:true,clientX:0,clientY:0,
    preventDefault(){},stopPropagation(){}},id);
  app.selectNativePdfObject("a");
  start("c");
  app.updateNativePdfObjectMove({clientX:1,clientY:1});
  await app.finishNativePdfObjectMove();
  assert.equal(app.getSelectedNativePdfObjects().length,3);
  start("c");
  await app.finishNativePdfObjectMove();
  assert.equal(history,0);
  start("b");
  app.updateNativePdfObjectMove({clientX:20,clientY:12});
  assert.equal(page.nativePdfObjects.length,3);
  assert.equal(history,0);
  await app.finishNativePdfObjectMove();
  assert.equal(history,1);
  assert.equal(page.nativePdfObjects.length,5);
  const [a,b]=app.getSelectedNativePdfObjects();
  assert.ok(a.nativeCopy && b.nativeCopy);
  assert.equal(a.nativePdfGroupId,b.nativePdfGroupId);
  assert.notEqual(a.nativePdfGroupId,"group");
  assert.equal(a.txPdf,13);
  assert.equal(b.tyPdf,-6);
  assert.equal(page.nativePdfObjects[0].txPdf,3);
  start(a.id);
  app.updateNativePdfObjectMove({clientX:20,clientY:10,shiftKey:true});
  await app.finishNativePdfObjectMove();
  assert.equal(app.getSelectedNativePdfObject().txPdf,23);
  assert.equal(app.getSelectedNativePdfObject().tyPdf,-6);
  assert.equal(new Set(page.nativePdfObjects.map(o=>o.id)).size,7);
});

test("copies of text, paths and images survive incremental preview and export, independently of originals",async()=>{
  const app=await loadNativeEngine();
  const bytes=await createFixture();
  const doc=await PDFLib.PDFDocument.load(bytes);
  const {objects}=app.inspectNativePdfPageInDocument(doc);
  const copies=objects.map(o=>({...o,id:o.id+"-copy",nativeCopy:true,transformPdf:[1,0,0,1,25,-20]}));
  const edits=objects.concat(copies);
  const delta=app.buildNativePreviewDelta(doc,bytes,0,edits);
  app.applyNativePdfObjectsToDocument(doc,0,edits);
  for(const data of [Buffer.concat([bytes,delta]),await doc.save()]){
    const result=app.inspectNativePdfPageInDocument(await PDFLib.PDFDocument.load(data)).objects;
    assert.equal(result.length,6);
    for(const o of objects){
      const xs=result.filter(x=>x.kind===o.kind).map(x=>x.bboxPdf.x).sort((a,b)=>a-b);
      assert.equal(xs.length,2);
      assert.ok(Math.abs(xs[0]-o.bboxPdf.x)<0.001);
      assert.ok(Math.abs(xs[1]-o.bboxPdf.x-25)<0.001);
    }
  }
  for(const copy of copies) copy.deleted=true;
  assert.equal(app.hasNativePdfObjectEdits({nativePdfObjects:edits}),false);
});

test("multiple copies sharing a TJ segment keep separate text when the original is removed",async()=>{
  const app=await loadNativeEngine();
  const doc=await drawingDocument("BT /F 12 Tf 12 300 Td [(ABC) -4000 (DEF)] TJ ET");
  const {objects}=app.inspectNativePdfPageInDocument(doc);
  const [a,b]=objects;
  const copies=["ONE","TWO"].map((textValue,i)=>({...a,id:textValue,textValue,
    nativeCopy:true,transformPdf:[1,0,0,1,0,-30*(i+1)]}));
  a.deleted=true;
  app.applyNativePdfObjectsToDocument(doc,0,[a,b,...copies]);
  const saved=await PDFLib.PDFDocument.load(await doc.save());
  const result=app.inspectNativePdfPageInDocument(saved).objects;
  assert.deepEqual([...result.map(o=>app.readNativePdfTextField(saved,0,o).original)],["ONE","TWO","DEF"]);
  assert.ok(Math.abs(result[2].bboxPdf.x-b.bboxPdf.x)<0.01);
});

test("copying one subpath never moves its neighbours or closes an unrelated stroke",async()=>{
  const app=await loadNativeEngine();
  const doc=await drawingDocument("10 10 m 30 10 l 100 20 m 130 40 l 200 30 m 230 60 l S");
  const {objects}=app.inspectNativePdfPageInDocument(doc);
  const copy={...objects[1],nativeCopy:true,id:"copy",transformPdf:[1,0,0,1,30,50]};
  app.applyNativePdfObjectsToDocument(doc,0,[...objects,copy]);
  const saved=await PDFLib.PDFDocument.load(await doc.save());
  const result=app.inspectNativePdfPageInDocument(saved).objects;
  assert.deepEqual([...result.map(o=>o.strokePoints[0])],[10,130,100,200]);
});

test("Ctrl drag from the ordinary text layer copies only the text even on quick release over a graphic",async()=>{
  const page={sourceBytes:new Uint8Array([1]),nativePdfViewportTransform:[1,0,0,-1,0,400],
    nativePdfObjects:["text","vector"].map(kind=>({kind,id:kind,bboxPdf:{x:10,y:290,w:40,h:15}}))};
  const app=await loadNativeUi(page,{
    screenToPdfPoint:()=>({x:20,y:100}),
    setTool:tool=>{app.state.tool=tool;}
  });
  vm.runInNewContext(await read("public/editor/js/events/01_stage_events.js"),{window:{PDFStudio:app}});
  app.state.tool="select";
  let prevented=false, analyses=0, ready;
  app.prepareNativePdfObjectsForPage=async()=>{
    analyses++;
    await new Promise(resolve=>{ready=resolve;});
    await app.buildNativePdfObjectSpatialIndex(page);
  };
  const event={button:0,clientX:20,clientY:100,preventDefault(){prevented=true;},stopPropagation(){},
    target:{closest:selector=>selector.includes(".pdf-text-layer span")}};
  app.onStageMouseDown(event);
  assert.equal(prevented,false);
  assert.equal(app.state.drag,null);
  app.onStageMouseDown({...event,ctrlKey:true});
  await app.onDocumentMouseUp(event);
  assert.equal(analyses,0);
  app.onStageMouseDown({...event,ctrlKey:true});
  assert.equal(prevented,true);
  app.onDocumentMouseMove({...event,clientX:40});
  const done=app.onDocumentMouseUp({...event,clientX:65,clientY:110});
  assert.equal(page.nativePdfObjects.length,2);
  ready();
  await done;
  assert.equal(analyses,1);
  assert.equal(app.state.tool,"pdf-object");
  assert.equal(app.state.drag,null);
  assert.equal(page.nativePdfObjects.length,3);
  const copy=app.getSelectedNativePdfObject();
  assert.equal(copy.kind,"text");
  assert.equal(copy.txPdf,45);
  assert.equal(copy.tyPdf,-10);
  assert.equal(page.nativePdfObjects[0].txPdf,undefined);
});

test("cancelled text drags and protected pages cannot create a copy",async()=>{
  const page={sourceBytes:new Uint8Array([1]),nativePdfObjects:[]};
  const app=await loadNativeUi(page);
  app.state.tool="select";
  const event={clientX:10,clientY:10,preventDefault(){},stopPropagation(){}};
  app.isNativePdfProtected=()=>true;
  assert.equal(app.startPdfTextCopy(event,{}),false);
  app.isNativePdfProtected=()=>false;
  app.prepareNativePdfObjectsForPage=async()=>true;
  assert.equal(app.startPdfTextCopy(event,{}),true);
  const pending=app.trackPdfTextCopy({...event,clientX:30});
  app.state.drag=null;
  await pending;
  assert.equal(app.state.tool,"select");
  assert.equal(page.nativePdfObjects.length,0);
});

test("Ctrl+C snapshots selected PDF objects and Ctrl+V can paste repeatedly after deletion",async()=>{
  const engine=await loadNativeEngine();
  const doc=await drawingDocument("BT /F 12 Tf 25 240 Td (Before) Tj ET 50 190 30 25 re f");
  const {objects}=engine.inspectNativePdfPageInDocument(doc);
  const page={id:"p",sourceBytes:await doc.save(),nativePdfObjects:objects,
    nativePdfViewportTransform:[1,0,0,-1,0,300],annotations:[]};
  const document={querySelector:()=>null};
  const app=await loadNativeUi(page,engine,{},document);
  const window={PDFStudio:app};
  for (const file of ["annotations/08_annotations_clipboard","events/02_keyboard_events"]) {
    vm.runInNewContext(await read("public/editor/js/"+file+".js"),{window,document,structuredClone});
  }
  app.els.settingsPanel={classList:{contains:()=>true}};
  app.prepareNativePdfObjectsForPage=async()=>true;
  app.setTool=tool=>{app.state.tool=tool;};
  const press=async key=>{
    let prevented=false;
    await app.onWindowKeyDown({key,ctrlKey:true,preventDefault(){prevented=true;}});
    return prevented;
  };
  objects.forEach(o=>{o.nativePdfGroupId="old";});
  objects[0].textValue="Edited";
  app.setNativePdfObjectSelection([objects[0].id]);
  assert.equal(await press("c"),true);
  objects[0].textValue="Later";
  objects.forEach(o=>{o.deleted=true;});
  app.clearNativePdfObjectSelection(false);
  app.state.tool="select";
  assert.equal(await press("v"),true);
  assert.equal(await press("v"),true);
  const [a,b,c,d]=page.nativePdfObjects.slice(2);
  assert.equal(a.textValue,"Edited");
  assert.equal(a.nativePdfGroupId,b.nativePdfGroupId);
  assert.notEqual(a.nativePdfGroupId,c.nativePdfGroupId);
  assert.equal(a.txPdf,15);
  assert.equal(d.txPdf,30);
  assert.deepEqual([...app.getSelectedNativePdfObjectIds()],[c.id,d.id]);
  engine.applyNativePdfObjectsToDocument(doc,0,page.nativePdfObjects);
  const saved=await PDFLib.PDFDocument.load(await doc.save());
  const result=engine.inspectNativePdfPageInDocument(saved).objects;
  assert.equal(result.length,4);
  for (const text of result.filter(o=>o.kind==="text")) {
    assert.equal(engine.readNativePdfTextField(saved,0,text).original,"Edited");
  }
  app.hasNativePdfTextSelection=()=>true;
  assert.equal(await press("c"),false);
  document.activeElement={tagName:"INPUT"};
  assert.equal(await press("v"),false);
});

test("transfer between PDF pages includes just the chosen text, preserves font and supports multiple TJ runs",async()=>{
  const app=await loadNativeEngine();
  const doc=await drawingDocument("BT /F 14 Tf 50 350 Td [(ONE) -4000 (TWO) -4000 (THREE)] TJ ET 20 30 150 60 re f");
  const {objects}=app.inspectNativePdfPageInDocument(doc);
  const selected=[objects[0],objects[2]];
  const bytes=await app.buildNativeClipboardPdf(doc,0,selected,[1,0,0,-1,0,500],{x:45,y:120,w:300,h:80});
  const saved=await PDFLib.PDFDocument.load(bytes);
  const result=app.inspectNativePdfPageInDocument(saved).objects;
  assert.deepEqual([...result.map(o=>app.readNativePdfTextField(saved,0,o).original)],["ONE","THREE"]);
  assert.doesNotMatch(decodePageContent(saved),/TWO|150 60 re/);
  assert.equal(app.readNativePdfTextField(saved,0,result[0]).name,"Helvetica");
  assert.equal(result[1].bboxPdf.h,objects[2].bboxPdf.h);
  assert.equal(saved.getPage(0).getWidth(),300);
});

test("transferred PDF blocks preserve selected images and vectors and omit unselected images",async()=>{
  const app=await loadNativeEngine();
  const doc=await PDFLib.PDFDocument.load(await createFixture());
  const {objects}=app.inspectNativePdfPageInDocument(doc);
  for (const includeImage of [false,true]) {
    const selection=objects.filter(o=>o.kind==="vector" || (includeImage && o.kind==="image"));
    const bytes=await app.buildNativeClipboardPdf(doc,0,selection,[1,0,0,-1,0,300],{x:0,y:0,w:420,h:300});
    const saved=await PDFLib.PDFDocument.load(bytes);
    const result=app.inspectNativePdfPageInDocument(saved).objects;
    assert.equal(result.length,selection.length);
    assert.ok(result.some(o=>o.kind==="vector"));
    assert.equal(result.some(o=>o.kind==="image"),includeImage);
    const resources=saved.getPage(0).node.Resources();
    assert.equal(resources.has(PDFLib.PDFName.of("XObject")),includeImage);
  }
});

test("cross-page paste reuses its preview, exports an embedded PDF and respects protection",async()=>{
  const engine=await loadNativeEngine();
  const doc=await drawingDocument("BT /F 12 Tf 25 300 Td (ABC) Tj ET");
  const objects=engine.inspectNativePdfPageInDocument(doc).objects;
  const source={id:"source",nativePdfViewportTransform:[1,0,0,-1,0,500],sourceBytes:await doc.save(),nativePdfObjects:objects};
  let current=source, renders=0;
  const pdfjsLib={getDocument:()=>({promise:Promise.resolve({
    getPage:async()=>({getViewport:()=>({width:60,height:30}),render:()=>{renders++;return {promise:Promise.resolve()};}}),
    destroy:async()=>{}
  })})};
  const document={createElement:()=>({getContext:()=>({}),toDataURL:()=>"data:image/png;base64,preview"})};
  const app=await loadNativeUi(source,{
    ...engine,getCurrentPage:()=>current,deepClonePlain:structuredClone,
    setTool:tool=>{app.state.tool=tool;},
    nativeClipboardBytes:clip=>engine.buildNativeClipboardPdf(doc,0,clip.objects,clip.viewport,clip.box),
    uint8ToBase64:bytes=>Buffer.from(bytes).toString("base64"),
    base64ToUint8:value=>new Uint8Array(Buffer.from(value,"base64")),
    isNativePdfProtected:page=>page.blocked
  },{pdfjsLib},document);
  app.setNativePdfObjectSelection([objects[0].id]);
  assert.ok(app.copyNativePdfSelection());
  current={id:"other",blocked:true,annotations:[]};
  assert.equal(await app.pasteNativePdfSelection(),false);
  assert.equal(current.annotations.length,0);
  current.blocked=false;
  assert.ok(await app.pasteNativePdfSelection());
  assert.ok(await app.pasteNativePdfSelection());
  const [a,b]=current.annotations;
  assert.equal(renders,1);
  assert.ok(a.pdfFragment);
  assert.notEqual(a.x,b.x);
  vm.runInNewContext(await read("public/editor/js/pdf/03_pdf_export_annotations.js"),{window:{PDFStudio:app}});
  const out=await PDFLib.PDFDocument.create();
  const target=out.addPage([420,300]);
  await app.exportImage(target,a,300,out);
  const saved=await PDFLib.PDFDocument.load(await out.save());
  const [block]=engine.inspectNativePdfPageInDocument(saved).objects;
  assert.equal(block.kind,"text");
  assert.match(block.originalOperator,/Do$/);
});

test("dragging from an unselected PDF object draws a marquee, only a later drag moves the selection", async () => {
  const page = { nativePdfViewportTransform: [1,0,0,1,0,0],
    nativePdfObjects: ["a","b","c"].map((id,i) => ({id, bboxPdf:{x:i*20,y:10,w:10,h:10}})) };
  let history = 0;
  const app = await loadNativeUi(page, {
    screenToPdfPoint: e => ({x:e.clientX,y:e.clientY}), pushHistory: () => history++
  });
  vm.runInNewContext(await read("public/editor/js/events/01_stage_events.js"), {window:{PDFStudio:app}});
  const down = {button:0,clientX:5,clientY:15,currentTarget:{dataset:{nativePdfObjectId:"a"}},
    target:{closest:()=>false},preventDefault(){},stopPropagation(){}};
  const ids = () => [...app.getSelectedNativePdfObjectIds()];
  app.selectNativePdfObject("c");
  app.startNativePdfObjectMove(down);
  assert.deepEqual(ids(), ["c"]);
  assert.equal(app.state.drag.type, "nativePdfObjectMarquee");
  app.updateNativePdfObjectMarquee({clientX:34,clientY:30});
  await app.onDocumentMouseUp({clientX:34,clientY:30});
  assert.deepEqual(ids(), []);
  assert.equal(history,0);
  assert.ok(page.nativePdfObjects.every(o=>o.txPdf===undefined));
  app.findNativePdfObjectAtPoint = () => page.nativePdfObjects[0];
  app.onStageMouseDown(down);
  await app.onDocumentMouseUp({clientX:7,clientY:15});
  assert.deepEqual(ids(), ["a"]);
  app.selectNativePdfObject("b",true);
  app.onStageMouseDown(down);
  app.updateNativePdfObjectMove({clientX:15,clientY:20});
  await app.onDocumentMouseUp();
  assert.equal(history,1);
  assert.deepEqual(page.nativePdfObjects.map(o=>o.txPdf),[10,10,undefined]);
  app.clearNativePdfObjectSelection(false);
  app.startNativePdfObjectMoveById({...down,clientX:45}, "c");
  await app.onDocumentMouseUp({clientX:24,clientY:26});
  assert.deepEqual(ids(),["b","c"]);
  assert.equal(history,1);
});

test("native style keeps even-odd holes and the surrounding graphics state", async () => {
  const app = await loadNativeEngine();
  const doc = await drawingDocument("0 1 0 RG 2 w q 2 0 0 2 0 0 cm 10 10 80 80 re 20 20 30 30 re f* Q 300 30 40 40 re S");
  const {objects} = app.inspectNativePdfPageInDocument(doc);
  assert.equal(objects.length,2);
  assert.equal(app.vectorWidthScale(objects[0]), 2*25.4/72);
  const page = { nativePdfObjects: objects };
  const clean = app.getNativePdfRenderKey(page);
  objects[0].vectorStyle = { fill:"#0000ff", stroke:"#ff0000", width:3 };
  assert.notEqual(app.getNativePdfRenderKey(page),clean);
  app.applyNativePdfObjectsToDocument(doc,0,objects);
  const after = app.inspectNativePdfPageInDocument(await PDFLib.PDFDocument.load(await doc.save())).objects;
  assert.equal(after[0].originalOperator,"B*");
  assert.equal(after[0].vectorPaint.stroke,"#ff0000");
  assert.equal(after[0].vectorPaint.fill,"#0000ff");
  assert.equal(after[1].vectorPaint.stroke,"#00ff00");
  assert.equal(after[1].vectorPaint.lineWidth,2);
  delete objects[0].vectorStyle;
  assert.equal(app.getNativePdfRenderKey(page),clean);
});

test("restyling one subpath does not change adjacent pen strokes", async () => {
  const app = await loadNativeEngine();
  const doc = await drawingDocument("1 w 10 10 m 20 20 l 100 100 m 150 140 l 250 220 m 290 240 l S");
  const {objects} = app.inspectNativePdfPageInDocument(doc);
  objects[1].vectorStyle = { stroke:"#ff0000", width:4 };
  app.applyNativePdfObjectsToDocument(doc,0,objects);
  const after = app.inspectNativePdfPageInDocument(await PDFLib.PDFDocument.load(await doc.save())).objects;
  assert.deepEqual(Array.from(after,o=>o.vectorPaint.lineWidth),[1,4,1]);
  assert.deepEqual(Array.from(after,o=>o.vectorPaint.stroke),["#000000","#ff0000","#000000"]);
});

test("style changes on a duplicate preserve the original and support no fill", async () => {
  const app = await loadNativeEngine();
  const doc = await drawingDocument("q 1 0 0 rg 10 20 30 40 re B Q");
  const {objects} = app.inspectNativePdfPageInDocument(doc);
  const copy = {...objects[0],id:"copy",nativeCopy:true,vectorStyle:{fill:null,stroke:"#00ff00"}};
  app.setNativePdfObjectTransform(copy,[1,0,0,1,100,0]);
  app.applyNativePdfObjectsToDocument(doc,0,[objects[0],copy]);
  const after = app.inspectNativePdfPageInDocument(await PDFLib.PDFDocument.load(await doc.save())).objects;
  assert.equal(after.length,2);
  assert.equal(after.find(o=>o.originalOperator==="B").vectorPaint.fill,"#ff0000");
  assert.equal(after.find(o=>o.originalOperator==="S").vectorPaint.stroke,"#00ff00");
});

test("clip paths have no style controls and invalid paint instructions are refused", async () => {
  const app = await loadNativeEngine();
  const doc = await drawingDocument("q 10 10 50 40 re W S Q 200 200 40 50 re S");
  const {objects} = app.inspectNativePdfPageInDocument(doc);
  assert.equal(objects[0].vectorPaint,undefined);
  objects[1].vectorStyle={stroke:"bad"};
  assert.throws(()=>app.applyNativePdfObjectsToDocument(doc,0,objects),/stile/);
});
