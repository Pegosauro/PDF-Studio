import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

class FakeClassList {
  constructor() {
    this.values = new Set();
  }

  add(...names) {
    names.forEach(name => this.values.add(name));
  }

  remove(...names) {
    names.forEach(name => this.values.delete(name));
  }

  contains(name) {
    return this.values.has(name);
  }
}

async function loadToolbarCustomizer() {
  const source = await read("public/editor/js/ui/13_toolbar_customizer.js");
  const App = { state: {} };
  const context = {
    window: { PDFStudio: App },
    Map,
    Set,
    Array,
    Number,
    Date,
    console,
  };
  context.window.window = context.window;
  vm.runInNewContext(source, context);
  return App;
}

function createTool(id, left) {
  return {
    dataset: { toolbarItem: id },
    classList: new FakeClassList(),
    getBoundingClientRect: () => ({ left, width: 30 }),
  };
}

test("computes stable toolbar insertion slots from item centers", async () => {
  const App = await loadToolbarCustomizer();
  const items = [createTool("a", 0), createTool("b", 40), createTool("c", 80)];

  assert.equal(App.getToolbarDropInsertIndex(items, 0), 0);
  assert.equal(App.getToolbarDropInsertIndex(items, 14), 0);
  assert.equal(App.getToolbarDropInsertIndex(items, 15), 1);
  assert.equal(App.getToolbarDropInsertIndex(items, 55), 2);
  assert.equal(App.getToolbarDropInsertIndex(items, 200), 3);
});

test("keeps toolbar DOM stable during dragover and reorders only on drop", async () => {
  const App = await loadToolbarCustomizer();
  const first = createTool("a", 0);
  const dragged = createTool("b", 40);
  const last = createTool("c", 80);
  const children = [first, dragged, last];
  let insertCalls = 0;
  let saved = 0;

  const toolGroup = {
    classList: new FakeClassList(),
    querySelectorAll: () => [...children],
    contains: element => children.includes(element),
    insertBefore(element, reference) {
      insertCalls += 1;
      children.splice(children.indexOf(element), 1);
      const targetIndex = reference ? children.indexOf(reference) : children.length;
      children.splice(targetIndex, 0, element);
    },
  };
  const toolbar = {
    querySelector: selector => selector === ".tool-group-tools" ? toolGroup : null,
    querySelectorAll: () => [toolGroup, ...children],
    contains: element => element === toolGroup || children.includes(element),
  };
  App.getMainToolbar = () => toolbar;
  App.saveToolbarLayout = () => { saved += 1; };
  App.setStatus = () => {};
  App.state.toolbarCustomizeMode = true;
  App.state.toolbarDrag = {
    type: "tool",
    element: dragged,
    container: toolGroup,
    id: "b",
    originalOrder: ["a", "b", "c"],
    insertIndex: null,
    dropKey: null,
    dropped: false,
  };

  const dragEvent = {
    target: { closest: selector => selector === ".tool-group-tools" ? toolGroup : null },
    clientX: 130,
    dataTransfer: {},
    preventDefault() {},
  };
  App.onToolbarCustomizeDragOver(dragEvent);

  assert.equal(insertCalls, 0, "dragover must not move live DOM nodes");
  assert.deepEqual(children.map(item => item.dataset.toolbarItem), ["a", "b", "c"]);
  assert.equal(App.state.toolbarDrag.insertIndex, 2);
  assert.equal(last.classList.contains("toolbar-drop-after"), true);

  App.onToolbarCustomizeDrop({
    target: { closest: selector => selector === ".tool-group-tools" ? toolGroup : null },
    preventDefault() {},
  });
  assert.equal(insertCalls, 1);
  assert.deepEqual(children.map(item => item.dataset.toolbarItem), ["a", "c", "b"]);
  assert.equal(saved, 1);
});

test("default toolbar reset includes the native PDF object tool", async () => {
  const source = await read("public/editor/js/ui/13_toolbar_customizer.js");
  assert.match(source, /\["select", "pdf-object", "crop"/);
});

test("keeps Export inside the File toolbar group", async () => {
  const html = await read("public/editor/index.html");
  const fileGroup = html.match(/<div class="tool-group tool-group-file"[\s\S]*?<\/div>/)?.[0] || "";

  assert.match(fileGroup, /id="openPdfBtn"/);
  assert.match(fileGroup, /id="savePdfBtn" aria-label="Salva PDF"/);
  assert.match(fileGroup, /id="saveChoicesBtn"/);
  assert.match(fileGroup, /id="exportBtn"/);
  assert.match(fileGroup, /id="printBtn"/);
  assert.doesNotMatch(fileGroup, /id="saveProjectBtn"/);
  assert.doesNotMatch(html, /tool-group-export|data-toolbar-section="export"/);
});

test("prints the generated PDF document from the File toolbar", async () => {
  const [dom, events, exportCore] = await Promise.all([
    read("public/editor/js/core/02_dom.js"),
    read("public/editor/js/events/00_toolbar_events.js"),
    read("public/editor/js/pdf/02_pdf_export_core.js")
  ]);

  assert.match(dom, /printBtn:\s*document\.getElementById\("printBtn"\)/);
  assert.match(events, /printBtn\?\.addEventListener\("click",\s*\(\)\s*=>\s*App\.printDocument\?\.\(\)\)/);
  assert.match(exportCore, /App\.printDocument\s*=\s*async function printDocument/);
  assert.match(exportCore, /App\.createExportPdfBytes\(null, filename\)/);
  assert.match(exportCore, /frameWindow\.print\(\)/);
});

test("uses accessible SVG-only actions in the File toolbar", async () => {
  const html = await read("public/editor/index.html");
  const fileGroup = html.match(/<div class="tool-group tool-group-file"[\s\S]*?<\/div>/)?.[0] || "";

  for (const [id, icon, label] of [
    ["openPdfBtn", "file-open.svg", "Apri un documento"],
    ["exportBtn", "export.svg", "Esporta documento"],
    ["printBtn", "print.svg", "Stampa documento"],
  ]) {
    assert.match(fileGroup, new RegExp(`id="${id}"[^>]*aria-label="${label}"[^>]*data-tooltip=`));
    assert.match(fileGroup, new RegExp(`src="icons/tools/${icon}"`));
  }
  assert.doesNotMatch(fileGroup, /save-project\.svg|Salva progetto/);
  assert.doesNotMatch(fileGroup, /class="tool-btn-label"/);
});

test("offers direct PDF saving when closing a modified document", async () => {
  const source = await read("public/editor/js/ui/10_document_actions.js");

  assert.match(source, /data-close-action="save"/);
  assert.match(source, /!await App.savePdf/);
  assert.doesNotMatch(source, /exportWithOptions/);
  assert.doesNotMatch(source, /data-close-action="save-project"/);
  assert.doesNotMatch(source, /saveProjectFile/);
});

test("uses the supplied search icon in both search controls", async () => {
  const html = await read("public/editor/index.html");
  assert.equal((html.match(/src="icons\/tools\/search\.svg"/g) || []).length, 2);
  assert.match(html, /class="pdf-search-icon"[^>]*alt=""[^>]*aria-hidden="true"/);
  assert.match(html, /id="searchPdfBtn"[^>]*aria-label="Cerca nel PDF"[\s\S]*?<img src="icons\/tools\/search\.svg" alt="" aria-hidden="true"/);
});

test("keeps toolbar icon images decorative while buttons retain accessible names", async () => {
  const html = await read("public/editor/index.html");
  for (const tool of ["pdf-object", "crop", "text", "image", "highlight", "rect", "ellipse", "arrow", "freehand"]) {
    assert.match(html, new RegExp(`data-tool="${tool}"[^>]*aria-label="[^"]+"[\\s\\S]*?<img src="icons/tools/${tool}\\.svg" alt=""`));
  }
});

test("registers Xavier Mono and Handy for preview, export and offline use", async () => {
  const [config, serviceWorker, xavier, handy] = await Promise.all([
    read("public/editor/js/config/00_custom_fonts.js"),
    read("public/editor/sw.js"),
    readFile(new URL("../public/editor/fonts/xavier-mono-regular.ttf", import.meta.url)),
    readFile(new URL("../public/editor/fonts/handy-regular.ttf", import.meta.url)),
  ]);

  assert.match(config, /value:\s*"XavierMono"[\s\S]*?label:\s*"Xavier Mono"[\s\S]*?regular:\s*"fonts\/xavier-mono-regular\.ttf"/);
  assert.match(config, /value:\s*"Handy"[\s\S]*?label:\s*"Handy"[\s\S]*?regular:\s*"fonts\/handy-regular\.ttf"/);
  assert.match(serviceWorker, /\.\/fonts\/xavier-mono-regular\.ttf/);
  assert.match(serviceWorker, /\.\/fonts\/handy-regular\.ttf/);
  assert.equal(xavier.subarray(0, 4).toString("hex"), "00010000");
  assert.equal(handy.subarray(0, 4).toString("hex"), "00010000");
});

test("centers the simplified brand and prevents accidental toolbar selection scroll", async () => {
  const [html, styles, dom, events] = await Promise.all([
    read("public/editor/index.html"),
    read("public/editor/style.css"),
    read("public/editor/js/core/02_dom.js"),
    read("public/editor/js/events/00_toolbar_events.js"),
  ]);

  assert.doesNotMatch(html, /class="brand-subtitle"/);
  assert.doesNotMatch(html, /PWA locale · funziona offline/);
  assert.match(styles, /\.topbar-primary \.brand\s*\{[\s\S]*height:\s*54px;[\s\S]*align-items:\s*center/);
  assert.match(styles, /\.topbar-tools > \.toolbar[\s\S]*user-select:\s*none/);
  assert.match(dom, /topbarTools:\s*document\.querySelector\("\.topbar-tools"\)/);
  assert.match(events, /toolbarSurface\.addEventListener\("selectstart"/);
  assert.match(events, /toolbarSurface\.scrollTop = 0/);
});

test("keeps a visible one-pixel separator between document and tool bars", async () => {
  const styles = await read("public/editor/style.css");

  assert.match(styles, /\.topbar-primary\s*\{\s*border-bottom:\s*0;/);
  assert.match(styles, /\.topbar-tools\s*\{\s*border-top:\s*1px solid var\(--line\);/);
});

test("keeps document-tab close buttons free of hover and active backgrounds", async () => {
  const styles = await read("public/editor/style.css");

  assert.match(styles, /\.document-tab-close:hover,\s*\.document-tab-close:active\s*\{\s*background:\s*transparent;/);
});
