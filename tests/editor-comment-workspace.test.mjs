import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const code = await readFile(new URL("../public/editor/js/annotations/21_comment_workspace.js", import.meta.url), "utf8");

test("print/export accounting is limited to confirmed comments on requested pages", () => {
  const app = { state: { pages: [
    { id: "p1", annotations: [{ id: "a", type: "comment", contents: "Page one" }, { id: "b", type: "rect" }, { id: "c", type: "comment", contents: "  " }] },
    { id: "p2", annotations: [{ id: "d", type: "comment", contents: "Page two" }] }
  ] } };
  vm.runInNewContext(code, { window: { PDFStudio: app } });
  assert.equal(app.getCommentExportSummary([0]).comments, 1);
  assert.equal(app.getCommentExportSummary([0]).drafts, 0);
  assert.deepEqual([...app.captureCommentExport([1]).revisions.keys()], ["d"]);
  const captured = app.captureCommentExport([0]);
  app.state.pages[0].annotations[0].contents = "A later edit";
  assert.notEqual(captured.revisions.get("a"), app.captureCommentExport([0]).revisions.get("a"));
  app.state = { pages: [] };
  app.confirmCommentExport(captured);
  assert.equal(app.getCommentExportSummary([]).comments, 0);
});

test("export records comment revisions only after a successful PDF save", async () => {
  const script = await readFile(new URL("../public/editor/js/pdf/02_pdf_export_core.js", import.meta.url), "utf8");
  const order = [];
  let failed = false;
  const app = {};
  vm.runInNewContext(script, { window: { PDFStudio: app }, document: { getElementById: () => null }, Blob });
  Object.assign(app, {
    state: { pages: [{}] },
    sanitizeExportBaseName: x => x, getExportFilenameForFormat: x => x,
    createExportSaveTarget: async () => ({ mode: "download" }),
    setStatus() {}, captureCommentExport: () => { order.push("capture"); return {}; },
    createExportPdfBytes: async () => { order.push("build"); return { bytes: new Uint8Array([5]) }; },
    saveExportBlob: async () => { order.push("save"); if (failed) throw new Error("cancel"); },
    confirmCommentExport: () => order.push("confirmed"),
    exportImagesFromPages: async () => order.push("images")
  });
  assert.equal(await app.exportDocument({ format: "pdf", baseName: "test" }), true);
  assert.deepEqual(order.splice(0), ["capture", "build", "save", "confirmed"]);
  failed = true;
  assert.equal(await app.exportDocument({ format: "pdf", baseName: "test" }), false);
  assert.deepEqual(order.splice(0), ["capture", "build", "save"]);
  assert.equal(await app.exportDocument({ format: "png", baseName: "test" }), true);
  assert.deepEqual(order, ["build", "images"]);
});
