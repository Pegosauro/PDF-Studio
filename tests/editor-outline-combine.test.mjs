import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';
import * as PDFLib from 'pdf-lib';

async function setup() {
  let id = 0;
  const classes = { toggle() {}, add() {}, remove() {} };
  const element = () => ({ classList: classes, replaceChildren() { this.textContent = ''; }, textContent: '' });
  const App = { uid: () => `id_${++id}`, getPdfSourceKey: page => page.sourceId };
  const context = vm.createContext({
    window: { PDFStudio: App }, document: { body: { classList: classes }, getElementById: () => null, querySelector: () => null },
    structuredClone, setTimeout, clearTimeout, requestAnimationFrame: fn => { fn(); return 1; }, cancelAnimationFrame() {},
    CSS: { escape: value => value }
  });
  for (const file of ['core/01_state', 'core/06_history', 'documents/00_document_manager', 'documents/01_document_combine', 'outline/00_pdf_outline']) {
    vm.runInContext(await readFile(new URL(`../public/editor/js/${file}.js`, import.meta.url), 'utf8'), context);
  }
  App.els = Object.fromEntries(['outlineTree', 'outlineStatus', 'sidebarThumbTab', 'sidebarOutlineTab', 'sidebarThumbView', 'sidebarOutlineView'].map(key => [key, element()]));
  App.paints = [];
  App.paintOutlineTree = tree => { App.paints.push(tree); App.els.outlineTree.textContent = tree.map(item => item.title).join(','); };
  App.refreshAll = async () => {};
  App.getPdfDocumentForPage = async () => ({ getOutline: async () => [] });
  return App;
}
function page(id, sourceId = id) {
  return { id, sourceId, sourceName: `${sourceId}.pdf`, sourceBytes: new Uint8Array([1,2]), sourcePageIndex: 0,
    width: 100, height: 100, annotations: [{ id: `ann_${id}`, type: 'text', text: `Note ${id}` }], nativePdfCommentEdits: { one: { text: 'comment' } } };
}
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }

test('a late outline belongs to its document and cannot paint over a newly opened PDF', async () => {
  const App = await setup(), old = App.state, wait = deferred();
  old.pages = [page('old')];
  App.getPdfDocumentForPage = async p => ({ getOutline: () => p.id === 'old' ? wait.promise : Promise.resolve([{ title: 'New heading', dest: [0] }]) });
  const previous = App.renderPdfOutline();
  await Promise.resolve();
  App.state = App.createDocumentState();
  const current = App.state;
  current.pages = [page('new')];
  await App.renderPdfOutline();
  wait.resolve([{ title: 'Old heading', dest: [0] }]);
  await previous;
  assert.equal(App.els.outlineTree.textContent, 'new.pdf');
  assert.equal(current.bookmarkTree[0].children[0].pageId, 'new');
  assert.equal(old.bookmarkTree[0].children[0].pageId, 'old');
  assert.equal(App.paints.length, 1);
});

test('invalidating an in-flight outline prevents stale writes within the same document', async () => {
  const App = await setup(), wait = deferred();
  App.state.pages = [page('old')];
  App.getPdfDocumentForPage = async p => ({ getOutline: () => p.id === 'old' ? wait.promise : Promise.resolve([{ title: 'Replacement', dest: [0] }]) });
  const oldRequest = App.renderPdfOutline();
  await Promise.resolve();
  App.state.pages = [page('replacement')];
  App.markOutlineDirty();
  await App.renderPdfOutline();
  wait.resolve([{ title: 'Obsolete', dest: [0] }]);
  await oldRequest;
  assert.equal(App.state.bookmarkTree[0].children[0].title, 'Replacement');
  assert.equal(App.els.outlineTree.textContent, 'replacement.pdf');
});

test('empty outlines are cached and concurrent reads are deduplicated', async () => {
  const App = await setup(), wait = deferred();
  let reads = 0;
  App.state.pages = [page('no-outline')];
  App.getPdfDocumentForPage = async () => ({ getOutline: () => { reads++; return wait.promise; } });
  const first = App.renderPdfOutline(), second = App.renderPdfOutline();
  wait.resolve([]);
  await Promise.all([first, second]);
  await App.renderPdfOutline();
  assert.equal(reads, 1);
  assert.equal(App.state.outlineDirty, false);
  assert.equal(App.els.outlineTree.textContent, '');
});

test('opening and switching sessions preserves the visible Indice mode and clears stale rows immediately', async () => {
  const App = await setup();
  const first = await App.createDocumentSession({ name: 'A.pdf' });
  first.state.pages = [page('a')];
  await App.setSidebarMode('outline');
  App.els.outlineTree.textContent = 'stale';
  const second = await App.createDocumentSession({ name: 'B.pdf' });
  assert.equal(second.state.sidebarMode, 'outline');
  assert.equal(App.els.outlineTree.textContent, '');
  assert.match(App.els.outlineStatus.textContent, /Apri un PDF/);
  await App.activateDocumentSession(first.id);
  assert.equal(App.state.sidebarMode, 'outline');
});

test('range selection, toggling and cancellation leave the active PDF unchanged', async () => {
  const App = await setup();
  const docs = [];
  for (const name of ['A', 'B', 'C']) {
    const doc = await App.createDocumentSession({ name, activate: false });
    doc.state.pages = [page(name)]; docs.push(doc);
  }
  await App.activateDocumentSession(docs[0].id);
  App.toggleDocumentSelection(docs[2].id, { range: true });
  assert.deepEqual(Array.from(App.getSelectedDocuments(), doc => doc.name), ['A','B','C']);
  assert.equal(App.documents.activeId, docs[0].id);
  App.toggleDocumentSelection(docs[1].id);
  assert.deepEqual(Array.from(App.getSelectedDocuments(), doc => doc.name), ['A','C']);
  App.cancelDocumentSelection();
  assert.equal(App.documents.selectionMode, false);
  assert.equal(App.getSelectedDocuments().length, 0);
});

test('combination follows visible tab order, preserves originals and remaps bookmarks and repeated sources', async () => {
  const App = await setup();
  const a = await App.createDocumentSession({ name: 'A.pdf', activate: false });
  const b = await App.createDocumentSession({ name: 'B.pdf', activate: false });
  a.state.pages = [page('same-page', 'shared-source')];
  b.state.pages = [page('same-page', 'shared-source')];
  a.state.pages[0].annotations[0].text = 'A note';
  b.state.pages[0].annotations[0].text = 'B note';
  a.state.bookmarkTree = [{ id: 'bookmark', title: 'Custom A', pageId: 'same-page', custom: true, children: [] }];
  b.state.bookmarkTree = [{ id: 'bookmark', title: 'Custom B', pageId: 'same-page', custom: true, children: [] }];
  a.state.outlineDirty = b.state.outlineDirty = false;
  await App.activateDocumentSession(a.id);
  App.documents.selectedIds.add(a.id); App.documents.selectedIds.add(b.id);
  App.reorderDocumentSession(b.id, 0, { announce: false, focus: false });
  const result = await App.combineSelectedDocuments();
  assert.ok(result);
  assert.deepEqual(Array.from(result.state.pages, p => p.annotations[0].text), ['B note','A note']);
  assert.equal(App.getOpenDocuments().length, 3);
  assert.equal(a.state.pages.length, 1); assert.equal(b.state.pages.length, 1);
  assert.notEqual(result.state.pages[0].id, result.state.pages[1].id);
  assert.notEqual(result.state.pages[0].sourceId, result.state.pages[1].sourceId);
  assert.equal(result.state.pages[0].sourceBytes, b.state.pages[0].sourceBytes, 'immutable PDF bytes are reused');
  assert.equal(result.state.bookmarkTree[0].children[0].title, 'Custom B');
  assert.equal(result.state.bookmarkTree[1].children[0].pageId, result.state.pages[1].id);
  assert.equal(result.state.bookmarkTree[1].children[0].appPageIndex, 1);
  result.state.pages[0].annotations[0].text = 'Edited copy';
  result.state.pages[0].nativePdfCommentEdits.one.text = 'Edited comment';
  assert.equal(b.state.pages[0].annotations[0].text, 'B note');
  assert.equal(b.state.pages[0].nativePdfCommentEdits.one.text, 'comment');
  assert.equal(result.state.unsavedChanges, true);
  assert.equal(App.documents.activeId, result.id);
  assert.equal(App.getSelectedDocuments().length, 0);
});

test('double click cannot create two combined documents; a failed read leaves originals and selection intact', async () => {
  const App = await setup(), wait = deferred();
  for (const name of ['A','B']) {
    const doc = await App.createDocumentSession({ name, activate: false });
    doc.state.pages = [page(name)]; App.documents.selectedIds.add(doc.id);
  }
  App.readDocumentOutline = async () => { await wait.promise; throw new Error('bad outline'); };
  const first = App.combineSelectedDocuments();
  assert.equal(await App.combineSelectedDocuments(), null);
  wait.resolve();
  assert.equal(await first, null);
  assert.equal(App.getOpenDocuments().length, 2);
  assert.equal(App.getSelectedDocuments().length, 2);
  assert.equal(App.documents.combining, false);
});

test('closing a selected document removes it from the pending combination', async () => {
  const App = await setup();
  const doc = await App.createDocumentSession({ name: 'A', activate: false });
  doc.state.pages = [page('A')]; App.documents.selectedIds.add(doc.id);
  await App.removeDocumentSession(doc.id);
  assert.equal(App.documents.selectedIds.has(doc.id), false);
  assert.equal(await App.combineSelectedDocuments(), null);
});

test('combined source pages and bookmark destinations survive real PDF export and reload', async () => {
  const App = await setup();
  App.libs = PDFLib;
  App.getVisibleRect = p => ({ x: 0, y: 0, w: p.width, h: p.height });
  App.logDiagnosticInfo = () => {};
  for (const file of ['pdf/02_pdf_export_core', 'outline/02_export_bookmarks']) {
    // pdf-lib validates Array identity, so run the exporter in its own realm.
    const source = await readFile(new URL(`../public/editor/js/${file}.js`, import.meta.url), 'utf8');
    new Function('window', 'PDFLib', source)({ PDFStudio: App }, PDFLib);
  }
  for (const [name, width] of [['A.pdf',111],['B.pdf',222]]) {
    const pdf = await PDFLib.PDFDocument.create();
    pdf.addPage([width,400]);
    const doc = await App.createDocumentSession({ name, activate: false });
    doc.state.pages = [{ ...page(name), sourceBytes: await pdf.save(), annotations: [], width, height: 400 }];
    doc.state.outlineDirty = false;
    doc.state.bookmarkTree = [{ id: name, title: `Capitolo ${name}`, pageId: name, appPageIndex: 0, children: [] }];
    App.documents.selectedIds.add(doc.id);
  }
  const combined = await App.combineSelectedDocuments();
  assert.ok(combined);
  const exported = await App.createExportPdfBytes();
  const loaded = await PDFLib.PDFDocument.load(exported.bytes);
  assert.deepEqual(loaded.getPages().map(p => p.getWidth()), [111,222]);
  const outlines = loaded.catalog.lookup(PDFLib.PDFName.of('Outlines'), PDFLib.PDFDict);
  const first = outlines.lookup(PDFLib.PDFName.of('First'), PDFLib.PDFDict);
  const second = first.lookup(PDFLib.PDFName.of('Next'), PDFLib.PDFDict);
  const chapter = second.lookup(PDFLib.PDFName.of('First'), PDFLib.PDFDict);
  assert.equal(chapter.lookup(PDFLib.PDFName.of('Title'), PDFLib.PDFHexString).decodeText(), 'Capitolo B.pdf');
  assert.equal(chapter.lookup(PDFLib.PDFName.of('Dest'), PDFLib.PDFArray).get(0).toString(), loaded.getPage(1).ref.toString());
});
