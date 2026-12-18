import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import libs from "pdf-lib";
import pdfjsLib from "../public/editor/vendor/pdf.min.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = fileURLToPath(new URL("../public/editor/vendor/pdf.worker.min.js", import.meta.url));

const read = file => readFile(new URL("../public/editor/js/pdf/" + file + ".js", import.meta.url), "utf8");

async function setup(extra = {}) {
  const app = {libs, state:{}, ...extra};
  const button = {dataset:{}, setAttribute() {}};
  const context = vm.createContext({
    window:{PDFStudio:app}, document:{querySelector:() => button},
    Uint8Array, ArrayBuffer, pdfjsLib, queueMicrotask
  });
  for (const file of ["04_pdf_cache", "07_pdf_native_objects_engine", "05a_pdf_cad_text", "08_pdf_native_objects_ui"]) {
    vm.runInContext(await read(file), context);
  }
  return {app,button,context};
}

async function fixture(useObjectStreams) {
  const doc = await libs.PDFDocument.create();
  const first = doc.addPage([300,400]);
  const second = doc.addPage([300,400]);
  const font = await doc.embedFont(libs.StandardFonts.Helvetica);
  const streams = ["LEFT","RIGHT"].map((word,i) => doc.context.register(doc.context.flateStream(
    "BT /F 12 Tf " + (20 + 100*i) + " 50 Td (" + word + ") Tj ET"
  )));
  const shared = doc.context.register(doc.context.obj(streams));
  for (const p of [first,second]) {
    p.node.setFontDictionary(libs.PDFName.of("F"), font.ref);
    p.node.set(libs.PDFName.of("Contents"), shared);
  }
  if (useObjectStreams) doc.context.register(doc.context.stream(new Uint8Array(2_000_000)));
  return doc.save({useObjectStreams});
}

async function words(pdf, pageNumber) {
  const page = await pdf.getPage(pageNumber);
  return (await page.getTextContent()).items.map(item => item.str.trim()).filter(Boolean);
}

for (const compressed of [false,true]) {
  test("incremental preview isolates shared page streams, xref stream " + compressed, async () => {
    const {app} = await setup();
    const bytes = await fixture(compressed);
    const doc = await libs.PDFDocument.load(bytes,{updateMetadata:false});
    const {objects} = app.inspectNativePdfPageInDocument(doc,1);
    assert.equal(objects.length,2);
    const max = doc.context.largestObjectNumber;
    for (const i of [0,1]) {
      const delta = app.buildNativePreviewDelta(doc,bytes,1,[{...objects[i], deleted:true}]);
      assert.ok(delta.length < 2048);
      assert.equal(doc.context.largestObjectNumber, max);
      const prevSize = Number(/\/Size\s+(\d+)/.exec(Buffer.from(bytes.slice(-1024)).toString("latin1"))[1]);
      const trailer = Buffer.from(delta).toString("latin1");
      assert.ok(Number(/\/Size\s+(\d+)/.exec(trailer)[1]) > prevSize);
      const preview = await app.openNativePreview(bytes,delta);
      try {
        assert.equal(preview.numPages,2);
        assert.deepEqual(await words(preview,2),[i ? "LEFT" : "RIGHT"]);
        assert.deepEqual(await words(preview,1),["LEFT","RIGHT"]);
      } finally {
        await preview.destroy();
      }
    }
    assert.equal(app.inspectNativePdfPageInDocument(doc,1).objects.length,2);
    assert.throws(() => app.buildNativePreviewDelta(doc,bytes.slice(0,20),1,objects), /Indice PDF/);
  });
}

test("worker reuses analysis for cumulative previews and never edits its parsed source", async () => {
  const engine = await read("07_pdf_native_objects_engine");
  let handler, response, loads = 0;
  const self = {
    PDFLib:{...libs,PDFDocument:{load(...args) { loads++; return libs.PDFDocument.load(...args); }}},
    addEventListener(_,fn) { handler = fn; },
    postMessage(data) { response = data; }
  };
  const ctx = vm.createContext({self,window:self,Uint8Array,ArrayBuffer,
    importScripts(path) { if (path.endsWith("_engine.js")) vm.runInContext(engine,ctx); }
  });
  vm.runInContext(await read("07a_pdf_native_objects_worker"),ctx);
  const call = (type,extra = {}) => handler({data:{type,sourceKey:"file",pageIndex:1,...extra}});
  const bytes = await fixture(false);
  await call("analyze",{sourceBytes:bytes.buffer});
  const edits = response.result.objects.map(o => ({...o,deleted:true}));
  await call("preview",{nativeObjects:edits.slice(0,1)});
  assert.equal(response.error,undefined);
  await call("preview",{nativeObjects:edits});
  assert.equal(response.error,undefined);
  await call("analyze");
  assert.equal(response.result.objects.length,2);
  assert.equal(loads,1);
  await call("release",{sourceKeys:["file"]});
  await call("analyze");
  assert.equal(response.code,"SOURCE_MISSING");
});

test("protected documents block tool activation and automatic CAD analysis, even with cached objects", async () => {
  let page = {sourceBytes:new Uint8Array(1),nativePdfObjectsAnalyzed:true, nativePdfObjects:[{id:"old"}]};
  let scans = 0;
  const {app,button} = await setup({
    getCurrentPage:() => page,
    inspectNativePdfPageResponsive:async () => { scans++; },
    setTool:tool => { app.state.tool = tool; }
  });
  app.state.tool = "pdf-object";
  const protectedPdf = {getPermissions:async () => []};
  await app.checkNativePdfProtection(page.sourceBytes,protectedPdf);
  assert.equal(await app.activateNativePdfObjectTool(),false);
  assert.equal(button.disabled,true);
  assert.equal(app.state.tool,"select");
  assert.equal(app.getNativePdfObjectById("old",page),null);
  const empty = {items:[]};
  const result = await app.getSelectablePdfTextContent(page,{
    getTextContent:async () => empty, getOperatorList:async () => { scans++; }
  });
  assert.equal(result, empty);
  assert.equal(scans,0);
  assert.throws(() => app.inspectNativePdfPageInDocument({isEncrypted:true}),{code:"ENCRYPTED_NATIVE_EDIT_UNSUPPORTED"});
  page = {sourceBytes:new Uint8Array(2)};
  assert.equal(await app.checkNativePdfProtection(page.sourceBytes,{
    getPermissions:async () => null, getMetadata:async () => ({info:{EncryptFilterName:"Standard"}})
  }),true);
  page = {sourceBytes:new Uint8Array(3)};
  await app.checkNativePdfProtection(page.sourceBytes,{getPermissions:async () => null});
  app.updateNativePdfToolAvailability();
  assert.equal(button.disabled,false);
});

test("failed incremental rendering falls back once and shares the result with thumbnails", async () => {
  const {app, context} = await setup();
  context.window.Worker = class {};
  const bytes = await fixture(false);
  let incremental = 0, full = 0;
  app.buildNativePdfPreviewDeltaResponsive = async () => {
    incremental++;
    throw new Error("unsupported xref");
  };
  app.getRenderablePdfBytesForPage = async () => {
    full++;
    return bytes;
  };
  const page = {id:"p", sourceId:"src", sourceBytes:bytes, sourcePageIndex:1,
    nativePdfObjects:[{id:"sample",deleted:true}]};
  const get = () => app.getPdfPageForPageInfo(page);
  const [canvas, thumbnail] = await Promise.all([get(),get()]);
  assert.equal(canvas,thumbnail);
  assert.equal(canvas.pageNumber,2);
  assert.deepEqual([incremental,full],[1,1]);
  await app.releasePdfCacheForExport();
});

test("deletion tracks only the affected page and supports undo and redo", async () => {
  const page = {id:"p",nativePdfObjects:[{id:"a"},{id:"b"}]};
  const other = {id:"other"};
  const state = {pages:[other,page], selectedPageIndex:1, selectedPageIndexes:[1], history:[], redoStack:[],
    selectedNativePdfObjectIds:["b"], selectedNativePdfObjectId:"b"};
  const {app,context} = await setup({
    state, els:{}, getCurrentPage:() => state.pages[1],
    getFitZoom:() => 1, clamp:n => n, refreshAll:async () => {}, setStatus() {}
  });
  vm.runInContext(await read("../core/06_history"),context);
  app.beginNativePdfDeleteProgress = () => {};
  app.shouldAnimateNativePdfObjectDeletion = () => false;
  app.yieldNativePdfDeleteUi = async () => {};
  assert.equal(await app.deleteSelectedNativePdfObject(),true);
  assert.equal(state.history[0].pages.length,1);
  assert.equal(state.history[0].pageId,"p");
  assert.equal(app.getCurrentPage().nativePdfObjects[1].deleted,true);
  await app.undoLast();
  assert.ok(!app.getCurrentPage().nativePdfObjects[1].deleted);
  await app.redoLast();
  assert.equal(app.getCurrentPage().nativePdfObjects[1].deleted,true);
  assert.equal(state.pages[0],other);
});
