import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const loadBackupModule = async app => {
  const source = await read("public/editor/js/project/00_local_backup.js");
  const context = {
    window: { PDFStudio: app },
    clearTimeout,
    setTimeout,
    Uint8Array,
    Map,
    Set,
    WeakMap,
    Promise,
    Date,
  };
  vm.runInNewContext(source, context);
  return context.window.PDFStudio;
};

test("loads the multi-document manager in the editor shell", async () => {
  const html = await read("public/editor/index.html");
  assert.match(html, /id="documentTabsBar"/);
  assert.match(html, /js\/documents\/00_document_manager\.js/);
  assert.ok(
    html.indexOf("js/project/01_project_file.js") < html.indexOf("js/documents/00_document_manager.js"),
    "the manager must load after project and backup helpers",
  );
});

test("keeps independent document state and backup records", async () => {
  const [state, manager, backup] = await Promise.all([
    read("public/editor/js/core/01_state.js"),
    read("public/editor/js/documents/00_document_manager.js"),
    read("public/editor/js/project/00_local_backup.js"),
  ]);

  assert.match(state, /createDocumentState/);
  assert.match(manager, /activateDocumentSession/);
  assert.match(manager, /hibernateDocumentSession/);
  assert.match(backup, /`document:\$\{activeDocument\.id\}`/);
  assert.match(backup, /recordKind:\s*"workspace"/);
});

test("backs up only documents with unsaved changes", async () => {
  const clean = { id: "clean", state: { pages: [{}], unsavedChanges: false } };
  const dirty = { id: "dirty", state: { pages: [{}], unsavedChanges: true } };
  const app = await loadBackupModule({
    state: clean.state,
    documents: {
      activeId: "clean",
      order: ["clean", "dirty"],
      items: new Map([["clean", clean], ["dirty", dirty]]),
    },
  });
  const deleted = [];
  const written = [];
  app.getActiveDocument = () => app.documents.items.get(app.documents.activeId) || null;
  app.deleteBackupRecord = async id => deleted.push(id);
  app.writeBackupRecord = async record => written.push(record);
  app.serializeLocalBackup = documentSession => ({
    id: `document:${documentSession.id}`,
    recordKind: "document",
    savedAt: "now",
    pages: [{}],
    unsavedChanges: true,
  });

  await app.saveDocumentBackup(clean, { silent: true });
  assert.ok(deleted.includes("document:clean"));
  assert.equal(written.some(record => record.id === "document:clean"), false);
  assert.deepEqual(Array.from(written.find(record => record.id === "workspace").documentIds), ["dirty"]);

  written.length = 0;
  await app.saveDocumentBackup(dirty, { silent: true });
  assert.ok(written.some(record => record.id === "document:dirty"));
});

test("offers recovery only for modified or legacy backup records", async () => {
  const app = await loadBackupModule({
    state: { pages: [] },
    documents: { activeId: null, order: [], items: new Map() },
  });
  const workspace = {
    id: "workspace",
    recordKind: "workspace",
    activeId: "clean",
    documentIds: ["clean", "dirty", "legacy"],
  };
  const clean = { id: "document:clean", documentId: "clean", pages: [{}], unsavedChanges: false };
  const dirty = { id: "document:dirty", documentId: "dirty", pages: [{}], unsavedChanges: true };
  const legacy = { id: "document:legacy", documentId: "legacy", pages: [{}] };
  const deleted = [];
  const written = [];
  let recoverable = [];
  app.readAllBackupRecords = async () => [workspace, clean, dirty, legacy];
  app.deleteBackupRecord = async id => deleted.push(id);
  app.writeBackupRecord = async record => written.push(record);
  app.setRecoverableDocuments = records => { recoverable = records; };

  await app.checkLocalBackupOnStartup();

  assert.deepEqual(Array.from(recoverable, record => record.documentId), ["dirty", "legacy"]);
  assert.ok(deleted.includes("document:clean"));
  const sanitizedWorkspace = written.find(record => record.id === "workspace");
  assert.deepEqual(Array.from(sanitizedWorkspace.documentIds), ["dirty", "legacy"]);
  assert.equal(sanitizedWorkspace.activeId, "legacy");
});

test("switches document state without mixing pages", async () => {
  const [stateSource, managerSource] = await Promise.all([
    read("public/editor/js/core/01_state.js"),
    read("public/editor/js/documents/00_document_manager.js"),
  ]);

  let uid = 0;
  const classList = { toggle() {}, remove() {} };
  const context = {
    window: { PDFStudio: { uid: () => `test_${++uid}` } },
    document: { body: { classList }, title: "", getElementById: () => null },
    CSS: { escape: value => value },
    requestAnimationFrame: callback => { callback(); return 1; },
    cancelAnimationFrame() {},
    clearTimeout,
    setTimeout,
  };
  context.window.window = context.window;

  vm.runInNewContext(stateSource, context);
  vm.runInNewContext(managerSource, context);
  const App = context.window.PDFStudio;

  const first = await App.createDocumentSession({ name: "A.pdf", activate: false });
  const second = await App.createDocumentSession({ name: "B.pdf", activate: false });
  assert.notEqual(first.state, second.state);

  await App.activateDocumentSession(first.id, { refresh: false, force: true });
  App.state.pages.push({ id: "page-a", annotations: [] });
  await App.activateDocumentSession(second.id, { refresh: false, force: true });

  assert.equal(first.state.pages.length, 1);
  assert.equal(second.state.pages.length, 0);
  assert.equal(App.state, second.state);
});

test("keeps PWA launches in the existing app window", async () => {
  const manifest = JSON.parse(await read("public/editor/manifest.webmanifest"));
  assert.equal(manifest.file_handlers?.[0]?.launch_type, "single-client");
  assert.equal(manifest.launch_handler?.client_mode, "focus-existing");
});

test("uses the same release version in the visible UI and updater", async () => {
  const [html, pwa, serviceWorker] = await Promise.all([
    read("public/editor/index.html"),
    read("public/editor/js/pwa.js"),
    read("public/editor/sw.js"),
  ]);

  const version = pwa.match(/APP_VERSION\s*=\s*"(\d+\.\d+\.\d+)"/)?.[1];
  assert.ok(version, "updater declares a release version");
  assert.equal(html.match(/id="appVersionLabel">([^<]+)<\/dd>/)?.[1], version);
  assert.ok(serviceWorker.includes(`pdf-studio-${version}-pwa-`));
});

test("reorders document sessions and persists the visual order", async () => {
  const [stateSource, managerSource] = await Promise.all([
    read("public/editor/js/core/01_state.js"),
    read("public/editor/js/documents/00_document_manager.js"),
  ]);
  const context = {
    window: { PDFStudio: { uid: (() => { let id = 0; return () => `tab_${++id}`; })() } },
    document: { body: { classList: { add() {}, remove() {}, toggle() {} } }, title: "", getElementById: () => null },
    CSS: { escape: value => value },
    requestAnimationFrame: callback => { callback(); return 1; },
    cancelAnimationFrame() {},
    clearTimeout,
    setTimeout,
  };
  context.window.window = context.window;
  vm.runInNewContext(stateSource, context);
  vm.runInNewContext(managerSource, context);
  const App = context.window.PDFStudio;
  const first = await App.createDocumentSession({ name: "A.pdf", activate: false });
  const second = await App.createDocumentSession({ name: "B.pdf", activate: false });
  const third = await App.createDocumentSession({ name: "C.pdf", activate: false });

  assert.equal(App.reorderDocumentSession(third.id, 0, { announce: false, focus: false }), true);
  assert.deepEqual(Array.from(App.documents.order), [third.id, first.id, second.id]);
});

test("moves every source page to the end of the target before closing the source tab", async () => {
  const [stateSource, managerSource] = await Promise.all([
    read("public/editor/js/core/01_state.js"),
    read("public/editor/js/documents/00_document_manager.js"),
  ]);
  let uid = 0;
  const context = {
    window: { PDFStudio: { uid: () => `move_${++uid}` } },
    document: { body: { classList: { add() {}, remove() {}, toggle() {} } }, title: "", getElementById: () => null },
    CSS: { escape: value => value },
    requestAnimationFrame: callback => { callback(); return 1; },
    cancelAnimationFrame() {},
    clearTimeout,
    setTimeout,
  };
  context.window.window = context.window;
  vm.runInNewContext(stateSource, context);
  vm.runInNewContext(managerSource, context);
  const App = context.window.PDFStudio;
  const source = await App.createDocumentSession({ name: "Origine.pdf", activate: false });
  const target = await App.createDocumentSession({ name: "Destinazione.pdf", activate: false });
  source.state.pages.push(
    { id: "source-1", sourceName: "Origine.pdf", annotations: [] },
    { id: "source-2", sourceName: "Origine.pdf", annotations: [] },
  );
  target.state.pages.push({ id: "target-1", sourceName: "Destinazione.pdf", annotations: [] });
  App.documents.activeId = target.id;
  App.state = target.state;
  App.clonePage = page => ({ ...page, annotations: [...(page.annotations || [])] });
  App.pushHistory = () => { target.state.unsavedChanges = true; };
  App.setSinglePageSelection = index => {
    target.state.selectedPageIndex = index;
    target.state.selectedPageIndexes = [index];
  };
  App.clearLocalBackup = async () => {};
  App.refreshAll = async () => {};

  assert.equal(await App.moveDocumentIntoDocument(source.id, target.id), true);
  assert.deepEqual(Array.from(target.state.pages, page => page.id), ["target-1", "source-1", "source-2"]);
  assert.equal(target.state.selectedPageIndex, 1);
  assert.equal(App.documents.items.has(source.id), false);
  assert.deepEqual(Array.from(App.documents.order), [target.id]);
  assert.equal(target.state.unsavedChanges, true);
});

test("exposes an accessible move menu and animated pointer reordering for document tabs", async () => {
  const [manager, styles] = await Promise.all([
    read("public/editor/js/documents/00_document_manager.js"),
    read("public/editor/style.css"),
  ]);

  assert.match(manager, /data-document-menu-action="move"[\s\S]*Sposta in…/);
  assert.match(manager, /getDocumentTabPreviewCanvas/);
  assert.match(manager, /onDocumentTabPointerDown/);
  assert.match(manager, /animateDocumentTabReflow/);
  assert.match(manager, /getSetting\?\.\("reduceEffects"\)/);
  assert.match(manager, /prefers-reduced-motion: reduce/);
  assert.match(styles, /\.document-tab-drag-ghost/);
  assert.match(styles, /\.document-tab-context-menu/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.document-tab-wrap/);
});

test("keeps the document tab row visible with zero, one, or multiple documents", async () => {
  const [html, styles, manager] = await Promise.all([
    read("public/editor/index.html"),
    read("public/editor/style.css"),
    read("public/editor/js/documents/00_document_manager.js"),
  ]);

  assert.match(html, /class="document-tabs-bar" id="documentTabsBar"/);
  assert.doesNotMatch(html, /id="closeDocumentBtn"/);
  const approvedLayout = styles.slice(styles.indexOf("V3.12.12 - Barre superiori della stessa altezza"));
  assert.match(approvedLayout, /\.app\s*\{[\s\S]*grid-template-rows:\s*108px minmax\(0, 1fr\)/);
  assert.match(approvedLayout, /\.topbar\s*\{[\s\S]*grid-template-rows:\s*54px 54px/);
  assert.match(approvedLayout, /\.toolbar \.tool-btn-icon\s*\{[\s\S]*width:\s*19px;[\s\S]*height:\s*19px/);
  assert.match(approvedLayout, /\.topbar-primary \.document-tab-icon\s*\{[\s\S]*width:\s*18px;[\s\S]*height:\s*18px/);
  assert.match(styles, /\.main\s*\{[\s\S]*grid-row:\s*2/);
  assert.match(styles, /\.document-tabs-list\s*\{[\s\S]*flex:\s*0 1 auto/);
  assert.ok(
    html.indexOf('id="documentTabsList"') < html.indexOf('id="documentTabsOpenBtn"'),
    "the new-document button must follow the open-document tabs",
  );
  assert.doesNotMatch(styles, /\.document-tabs-bar\.hidden/);
  assert.doesNotMatch(manager, /bar\.classList\.toggle\("hidden"/);
});

test("places document tabs above the complete toolbar", async () => {
  const html = await read("public/editor/index.html");
  const brand = html.indexOf('class="brand"');
  const tabs = html.indexOf('id="documentTabsBar"');
  const toolsRow = html.indexOf('class="topbar-tools"');
  const settings = html.indexOf('id="settingsBtn"');
  const toolbar = html.indexOf('id="mainToolbar"');
  const workspace = html.indexOf('id="mainWorkspace"');

  assert.ok(brand < tabs, "document tabs must follow the brand in the first row");
  assert.ok(tabs < toolsRow, "the document row must be above the tools row");
  assert.ok(toolsRow < settings && settings < toolbar, "settings and toolbar must share the second row");
  assert.ok(toolbar < workspace, "both header rows must remain above the workspace");
});

test("fits a newly opened PDF after the page layout becomes active", async () => {
  const [loader, renderer] = await Promise.all([
    read("public/editor/js/pdf/00_pdf_loader.js"),
    read("public/editor/js/pdf/01_pdf_main_render.js"),
  ]);

  assert.match(loader, /refreshAll\(\{ fitPage: !!App\.getCurrentPage\(\) \}\)/);
  assert.doesNotMatch(loader, /App\.state\.fitZoom\s*=\s*App\.getFitZoom\(\)[\s\S]{0,120}App\.refreshAll\(\)/);
  assert.match(renderer, /classList\.toggle\("hidden", hasPages\)[\s\S]*options\.fitPage === true[\s\S]*App\.state\.zoom = App\.getInitialZoomValue\?\.\(App\.state\.fitZoom\) \|\| App\.state\.fitZoom/);
});
