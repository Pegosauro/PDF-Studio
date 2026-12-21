import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("adds the Strumenti settings category with toolbar guidance and base font", async () => {
  const html = await read("public/editor/index.html");

  assert.match(html, /data-settings-tab="tools"[\s\S]*?<span>Strumenti<\/span>/);
  assert.match(html, /data-settings-panel="tools"/);
  assert.match(html, /id="baseTextFontSetting"[^>]*data-setting-key="baseTextFont"/);
  assert.match(html, /id="toolbarToolsSettingsList"/);
  assert.match(html, /id="toolbarCustomizeFromSettingsBtn"/);
  assert.match(html, /id="toolbarResetFromSettingsBtn"/);
});

test("keeps both search lens images readable in dark mode", async () => {
  const styles = await read("public/editor/style.css");
  const darkRules = styles.slice(styles.indexOf("V3.17.1 - Coerenza completa del tema scuro"));

  assert.match(darkRules, /html\[data-theme="dark"\] \.viewbar-search-btn img/);
  assert.match(darkRules, /html\[data-theme="dark"\] img\.pdf-search-icon/);
  assert.match(darkRules, /filter:\s*var\(--dark-icon-filter\)/);
});

test("stores the text default in document state and serialized recovery formats", async () => {
  const [state, backup, project, tools, textEdit] = await Promise.all([
    read("public/editor/js/core/01_state.js"),
    read("public/editor/js/project/00_local_backup.js"),
    read("public/editor/js/project/01_project_file.js"),
    read("public/editor/js/annotations/04_annotations_tools.js"),
    read("public/editor/js/annotations/05_annotations_text_edit.js"),
  ]);

  assert.match(state, /defaultTextFont:\s*options\.defaultTextFont/);
  assert.match(backup, /defaultTextFont:\s*state\.defaultTextFont/);
  assert.match(backup, /record\.defaultTextFont/);
  assert.match(project, /defaultTextFont:\s*App\.state\.defaultTextFont/);
  assert.match(project, /project\.settings\?\.defaultTextFont/);
  assert.match(tools, /fontFamily:\s*App\.getDocumentTextFont\?\.\(\)/);
  assert.match(textEdit, /setDocumentTextFont\?\.\(App\.els\.fontFamily\.value\)/);
});

test("keeps text defaults independent between open document sessions", async () => {
  const [stateSource, managerSource] = await Promise.all([
    read("public/editor/js/core/01_state.js"),
    read("public/editor/js/documents/00_document_manager.js"),
  ]);
  let uid = 0;
  const classList = { toggle() {}, remove() {} };
  const context = {
    window: { PDFStudio: {
      uid: () => `font_${++uid}`,
      getSetting: key => key === "baseTextFont" ? "Helvetica" : undefined,
      getBaseTextFont: () => "Helvetica",
      setDocumentTextFont(value) { this.state.defaultTextFont = value || "Helvetica"; },
    } },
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

  const first = await App.createDocumentSession({ name: "Primo.pdf", activate: false });
  const second = await App.createDocumentSession({ name: "Secondo.pdf", activate: false });
  first.state.defaultTextFont = "TimesRoman";

  await App.activateDocumentSession(first.id, { refresh: false, force: true });
  assert.equal(App.state.defaultTextFont, "TimesRoman");
  await App.activateDocumentSession(second.id, { refresh: false, force: true });
  assert.equal(App.state.defaultTextFont, "Helvetica");
  await App.activateDocumentSession(first.id, { refresh: false, force: true });
  assert.equal(App.state.defaultTextFont, "TimesRoman");
});

test("toolbar customization supports visibility while protecting Select", async () => {
  const source = await read("public/editor/js/ui/13_toolbar_customizer.js");

  assert.match(source, /hiddenTools/);
  assert.match(source, /LOCKED_TOOL_IDS\s*=\s*new Set\(\["select"\]\)/);
  assert.match(source, /toolbar-hidden-tool/);
  assert.match(source, /renderToolbarSettingsGuide/);
});

test("settings are isolated from the editor paint pass", async () => {
  const html = await read("public/editor/index.html");
  const css = await read("public/editor/style.css");
  assert.match(html, /<\/main>\s*<\/div>\s*<div class="settings-backdrop hidden"/);
  assert.match(css, /body\.settings-open > \.app,[\s\S]*?\{[^}]*visibility:\s*hidden/);
  assert.doesNotMatch(css, /body\.settings-open > \.app\s*\{[^}]*filter:/);
  const backdrop = css.match(/\.settings-backdrop\s*\{[^}]+\}/)[0];
  assert.doesNotMatch(backdrop, /backdrop-filter/);
});

test("opening and closing settings releases the editor layer and restores its previous accessibility state", async () => {
  let focused;
  const node = (...classes) => {
    const set = new Set(classes);
    return {
      inert: false,
      classList: { add: x => set.add(x), remove: x => set.delete(x), contains: x => set.has(x) },
      setAttribute() {},
      focus() { focused = this; }
    };
  };
  const backdrop = node("hidden"), settings = node("hidden"), body = node(),
    opener = node(), appRoot = node(), alreadyInert = node();
  alreadyInert.inert = true;
  const App = { state: {}, els: { settingsPanel: settings, settingsBtn: opener } };
  const document = { body, activeElement: opener, getElementById: () => backdrop, querySelectorAll: () => [appRoot, alreadyInert] };
  vm.runInNewContext(await read("public/editor/js/ui/11_settings_panel.js"), {
    window: { PDFStudio: App }, document, requestAnimationFrame: callback => callback(), clearTimeout, setTimeout
  });
  App.activateSettingsTab = () => {};
  App.syncSettingsPanel = () => {};
  App.openSettingsPanel();
  assert.equal(appRoot.inert, true);
  assert.equal(body.classList.contains("settings-open"), true);
  assert.equal(settings.classList.contains("hidden"), false);
  assert.equal(focused, settings);
  App.openSettingsPanel("tools"); // Reopening must not overwrite the saved inert flags.
  App.closeSettingsPanel();
  assert.equal(body.classList.contains("settings-open"), false);
  assert.equal(backdrop.classList.contains("hidden"), true);
  assert.equal(appRoot.inert, false);
  assert.equal(alreadyInert.inert, true);
  assert.equal(focused, opener);
});

test("PDF rendering preferences are coalesced until settings close", async () => {
  const timers = new Map(), calls = [];
  let hidden = false, i = 0;
  const panel = { classList: { contains: () => hidden, add: () => { hidden = true; } } };
  const App = {
    state: {}, els: { settingsPanel: panel },
    getCurrentPage: () => ({}), invalidateThumbnailRenderCache: () => calls.push("invalidate"),
    renderCurrentPage: async () => calls.push("page"), renderThumbs: async () => calls.push("thumbs"),
    renderOverlay: () => calls.push("overlay"), processThumbRenderQueue: () => calls.push("resume")
  };
  vm.runInNewContext(await read("public/editor/js/ui/11_settings_panel.js"), {
    window: { PDFStudio: App },
    document: { getElementById: () => null, body: { classList: { remove() {} } } },
    clearTimeout: id => timers.delete(id),
    setTimeout: fn => { timers.set(++i, fn); return i; }
  });
  App.scheduleSettingsRender("mainRenderQuality");
  App.scheduleSettingsRender("thumbnailQuality");
  App.scheduleSettingsRender("performanceMode");
  App.applySettingsSideEffects("handleSize");
  assert.equal(timers.size, 0);
  assert.deepEqual(calls, []);
  App.closeSettingsPanel();
  assert.equal(timers.size, 1);
  await [...timers.values()][0]();
  assert.deepEqual(calls, ["invalidate", "page", "thumbs", "resume"]);
});

test("backup sizes use binary byte length without converting PDF buffers to text", async () => {
  const App = {};
  vm.runInNewContext(await read("public/editor/js/ui/11a_settings_features.js"), { window: { PDFStudio: App }, Blob });
  const binary = new Uint8Array(1024);
  binary.toString = () => { throw Error("must not stringify the PDF data"); };
  const record = { sources: [{ data: binary }, { data: "YQ==" }], pages: [{}] };
  const size = App.getBackupRecordSizeBytes(record);
  assert.equal(size, 1024 + 1 + new Blob([JSON.stringify({ ...record, sources: [] })]).size);
});

test("thumbnail queue remains pending while settings are open", async () => {
  const entry = {};
  const App = { performance: { thumbRenderQueue: [entry] }, isSettingsPanelOpen: () => true };
  vm.runInNewContext(await read("public/editor/js/thumbnails/00_thumb_cache.js"), { window: { PDFStudio: App } });
  await App.processThumbRenderQueue();
  assert.deepEqual(App.performance.thumbRenderQueue, [entry]);
  assert.ok(!App.performance.thumbRenderRunning);
});
