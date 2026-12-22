import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const code = await readFile(new URL("../public/editor/js/pdf/02b_pdf_save.js", import.meta.url), "utf8");

function fixture() {
  const ui = { dataset: {}, addEventListener() {}, setAttribute() {}, classList: { add() {} } };
  const state = { pages: [{}], unsavedChanges: true };
  const session = { state, name: "test.pdf" };
  const saved = [];
  const App = {
    state, documents: {}, getActiveDocument: () => session, getOpenDocuments: () => [session],
    getSetting: key => key === "saveCheckChanges",
    pdfFingerprint: b => b.toString(), restoreSaveLayers() {},
    showToast() {}, setStatus() {}, updateExportPhase() {}, hideExportProgress() {},
    showCustomConfirm: async () => false, markDocumentClean: () => { state.unsavedChanges = false; },
    updateActiveDocumentName: name => { session.name = name; },
    libs: { PDFDocument: { load: async () => ({ getPageCount: () => 1 }) } },
    createExportPdfBytes: async () => ({ bytes: Uint8Array.of(42), totalPages: 1 }),
    downloadBlob: () => saved.push("download")
  };
  const window = { PDFStudio: App, crypto: { subtle: {} }, addEventListener() {} };
  vm.runInNewContext(code, { window, document: { ...ui, getElementById: () => ui }, Blob, clearTimeout, Uint8Array });
  function file(name) {
    return {
      name, bytes: Uint8Array.of(1), isSameEntry(other) { return this === other; },
      async getFile() { return { size: this.bytes.length, arrayBuffer: () => this.bytes }; },
      async createWritable() {
        let pending;
        return { write: b => { pending = b; }, close: () => { this.bytes = pending; saved.push(name); } };
      }
    };
  }
  async function attach(handle) {
    const source = { name: handle.name };
    App.rememberPdfHandle(source, handle);
    await App.prepareSavedPdf(source, handle.bytes);
    App.attachPdfTarget(session, source);
  }
  return { App, state, window, session, saved, file, attach };
}

test("Save As retargets only after the write succeeds", async () => {
  const { App, window, session, state, saved, attach, file } = fixture();
  await attach(file("test.pdf"));
  const copy = file("copy.pdf");
  window.showSaveFilePicker = async () => copy;
  assert.equal(await App.savePdf({ as: true }), true);
  assert.equal(session.name, copy.name);
  assert.equal(state.unsavedChanges, false);
  assert.equal(await App.savePdf(), false);
  state.unsavedChanges = true;
  await App.savePdf();
  assert.deepEqual(saved, ["copy.pdf", "copy.pdf"]);
});

test("a same-size change during generation prevents commit", async () => {
  const { App, state, saved, attach, file } = fixture();
  const original = file("test.pdf");
  await attach(original);
  const generate = App.createExportPdfBytes;
  App.createExportPdfBytes = () => { original.bytes[0]++; return generate(); };
  assert.equal(await App.savePdf(), false);
  assert.equal(state.unsavedChanges, true);
  assert.deepEqual(saved, []);
});

test("cancellation and unverified downloads leave the document dirty", async () => {
  const { App, window, state, saved } = fixture();
  window.showSaveFilePicker = async () => { throw { name: "AbortError" }; };
  assert.equal(await App.savePdf(), false);
  assert.deepEqual(saved, []);
  delete window.showSaveFilePicker;
  assert.equal(await App.savePdf(), false);
  assert.deepEqual(saved, ["download"]);
  assert.equal(state.unsavedChanges, true);
  assert.equal(state.isSavingProject, false);
});
