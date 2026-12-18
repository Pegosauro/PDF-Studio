import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import PDFLib from "pdf-lib";

async function engine() {
  const app = { libs: PDFLib };
  const window = { PDFStudio: app };
  for (const name of ["07_pdf_native_objects_engine", "05a_pdf_cad_text"]) {
    const file = new URL("../public/editor/js/pdf/" + name + ".js", import.meta.url);
    vm.runInNewContext(await readFile(file, "utf8"), { window });
  }
  return app;
}

// Synthetic plotter strokes. No font resources or text operators.
function plot(scale = 1) {
  const paths = [
    [0,0,3,9,6,0], [1,3,5,3], [8,7,10,9,10,0],
    [16,9,22,9,18,0], [33,9,29,3,35,3], [33,9,33,0],
    [37,9,43,9,39,0]
  ];
  return (scale * .8) + " w " + paths.map(path => {
    let source = "";
    for (let i = 0; i < path.length; i += 2) {
      source += (10 + path[i] * scale) + " " + (60 + path[i+1] * scale) + (i ? " l " : " m ");
    }
    return source;
  }).join("") + "S";
}

const emptyPage = { getTextContent: async () => ({items:[], styles:{}}) };
const text = content => content.items.map(item => item.str).join("");

test("CAD paths become PDF.js words with explicit spaces and stable coordinates", async () => {
  const app = await engine();
  for (const scale of [.5, 1, 2]) {
    const doc = await PDFLib.PDFDocument.create();
    const page = doc.addPage([200,200]);
    page.node.set(PDFLib.PDFName.of("Contents"), doc.context.register(doc.context.flateStream(plot(scale))));
    const info = {sourceBytes:await doc.save()};
    const original = info.sourceBytes.slice();
    const result = await app.getSelectablePdfTextContent(info, emptyPage);
    assert.deepEqual(Array.from(result.items, i => i.str), ["A17", " ", "47"]);
    assert.equal(result.items.at(-1).hasEOL, true);
    assert.equal(result.items[0].transform[4], 10 - Math.max(.25, scale * .4));
    assert.deepEqual(info.sourceBytes, original);
    assert.equal(info.nativePdfObjects, undefined);
  }
});

test("rotated labels, transformed objects and deletions update the overlay", async () => {
  const app = await engine();
  const {objects} = app.analyzeNativePdfContentStream(plot());
  const info = {sourceBytes:new Uint8Array(1), nativePdfObjectsAnalyzed:true, nativePdfObjects:objects};
  const get = () => app.getSelectablePdfTextContent(info, emptyPage);
  const original = (await get()).items[0];
  app.setNativePdfObjectTransform(objects[0], [0,1,-1,0,120,5]);
  const rotated = (await get()).items[0];
  assert.equal(rotated.transform[0], 0);
  assert.equal(rotated.transform[1], original.height);
  assert.equal(rotated.transform[4], 120 - original.transform[5]);
  assert.equal(rotated.transform[5], original.transform[4] + 5);
  objects[0].deleted = true;
  assert.equal(text(await get()), "");
  objects[0].deleted = false;
  assert.equal(text(await get()), "A17 47");
});

test("pen lettering can be read along the vertical axis", async () => {
  const app = await engine();
  const {objects:[label]} = app.analyzeNativePdfContentStream(plot());
  for (const part of label.vectorParts) {
    const p = part.strokePoints;
    for (let i = 0; i < p.length; i += 2) [p[i],p[i+1]] = [120-p[i+1],p[i]];
  }
  const {x,y,w,h} = label.bboxPdf;
  label.bboxPdf = {x:120-y-h, y:x, w:h, h:w};
  label.verticalLettering = true;
  const result = app.cadTextContent([label]);
  assert.equal(text(result), "A17 47");
  assert.equal(result.items[0].transform[0], 0);
  assert.equal(result.items[0].transform[1], h);
});

test("preserves native text and shares analysis across zooms, search and table copy", async () => {
  const app = await engine();
  const info = {sourceBytes:new Uint8Array(1)};
  const original = {items:[{str:"Native"}]};
  let calls = 0;
  app.inspectNativePdfPage = async () => {
    calls++;
    return app.analyzeNativePdfContentStream(plot());
  };
  assert.equal(await app.getSelectablePdfTextContent(info, {getTextContent:async () => original}), original);
  assert.equal(calls, 0);
  const get = () => app.getSelectablePdfTextContent(info, emptyPage);
  const [a,b] = await Promise.all([get(),get()]);
  assert.equal(calls, 1);
  assert.equal(a,b);
  assert.equal(await get(), a);
  info.sourcePageIndex = 1;
  await get();
  assert.equal(calls, 2);
});

test("unsupported geometry and failed analysis leave the page usable", async () => {
  const app = await engine();
  const {objects} = app.analyzeNativePdfContentStream("0.8 w 10 5 m 90 5 l 90 70 l S");
  assert.equal(text(app.cadTextContent(objects)), "");
  app.inspectNativePdfPage = async () => { throw new Error("unsupported"); };
  const info = {sourceBytes:new Uint8Array(1)};
  assert.equal(text(await app.getSelectablePdfTextContent(info, emptyPage)), "");
  app.inspectNativePdfPage = async () => app.analyzeNativePdfContentStream(plot());
  assert.equal(text(await app.getSelectablePdfTextContent(info, emptyPage)), "A17 47");
});
