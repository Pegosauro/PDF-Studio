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
