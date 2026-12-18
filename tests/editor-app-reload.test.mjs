import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const code = await readFile(new URL("../public/editor/js/project/00_local_backup.js", import.meta.url), "utf8");

function workspace() {
  const storage = new Map(), db = new Map(), opened = [], autosaved = [];
  const key = "pdfStudio.reloadWorkspace";
  const docs = ["alfa", "beta"].map((id, i) => ({
    id, name: id + ".pdf", kind: "pdf", scroll: { stageTop: i * 100 },
    state: { unsavedChanges: !!i, pages: [{ id, width: 100, height: 100, sourceBytes: new Uint8Array([37, i]), annotations: [] }] }
  }));
  const app = {
    state: docs[1].state, documents: { activeId: docs[1].id },
    uid: () => "unit",
    getOpenDocuments: () => docs,
    createFreshDocumentState: () => ({}), clamp: (v, min, max) => Math.min(max, Math.max(min, v)),
  };
  vm.runInNewContext(code, {
    window: { PDFStudio: app }, Uint8Array, sessionStorage: {
      getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key)
    }
  });
  const put = async record => db.set(record.id, structuredClone(record));
  Object.assign(app, {
    writeBackupRecord: put, readBackupRecord: async id => db.get(id), deleteBackupRecord: async id => db.delete(id),
    createDocumentSession: async doc => (opened.push(doc), doc),
    activateDocumentSession: async id => (app.documents.activeId = id, true),
    saveDocumentBackup: doc => autosaved.push(doc.id)
  });
  return { app, docs, opened, autosaved, db, storage, key };
}

test("reload handoff restores both clean and dirty PDFs, active tab, order and scroll", async () => {
  const { app, opened, autosaved, db, storage, key } = workspace();
  await app.snapshotWorkspaceForReload();
  assert.equal(storage.get(key), "reload:unit");
  app.documents.activeId = null;
  await app.restoreWorkspaceAfterReload();
  assert.deepEqual(opened.map(d => d.id), ["alfa", "beta"]);
  assert.deepEqual(opened.map(d => d.state.unsavedChanges), [false, true]);
  assert.equal(opened[1].scroll.stageTop, 100);
  assert.equal(opened[1].state.pages[0].sourceBytes[1], 1);
  assert.equal(app.documents.activeId, "beta");
  assert.deepEqual(autosaved, ["beta"]);
  assert.equal(storage.has(key), false);
  assert.equal(db.size, 0);
});

test("no reload handoff is armed if the temporary backup cannot be written", async () => {
  const { app, storage, key } = workspace();
  app.writeBackupRecord = async () => { throw new Error("quota"); };
  await assert.rejects(app.snapshotWorkspaceForReload(), /quota/);
  assert.equal(storage.has(key), false);
});

test("an invalid handoff does not open a partial session or delete recoverable data", async () => {
  const { app, opened, db, storage, key } = workspace();
  await app.snapshotWorkspaceForReload();
  db.get("reload:unit").records[1].sources = [];
  await assert.rejects(app.restoreWorkspaceAfterReload(), /non ripristinabile/);
  assert.equal(opened.length, 0);
  assert.equal(storage.get(key), "reload:unit");
  assert.equal(db.has("reload:unit"), true);
});
