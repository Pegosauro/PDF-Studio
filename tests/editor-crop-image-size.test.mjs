import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

async function load(App, files, extra = {}) {
  const context = vm.createContext({ window: { PDFStudio: App }, ...extra });
  for (const file of files) vm.runInContext(await readFile(new URL(`../public/editor/js/${file}`, import.meta.url), 'utf8'), context);
}

test('presets keep their ratio at all four corners and stay inside an existing crop', async () => {
  const page = { width: 600, height: 800, crop: { x: 50, y: 80, w: 500, h: 650 } };
  const App = { state: { zoom: 1 }, getCurrentPage: () => page,
    getVisibleRect: () => page.crop, renderCropBox() {},
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)) };
  await load(App, ['crop/01_crop_actions.js', 'crop/02_crop_drag.js']);
  for (const format of ['square', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16']) {
    for (const mode of ['nw', 'ne', 'sw', 'se']) {
      page.draftCrop = null;
      App.setCropFormat(format);
      App.state.drag = { type: 'crop', mode, startX: 0, startY: 0, original: { ...page.draftCrop } };
      App.handleCropDrag({ clientX: mode.includes('e') ? 1000 : -1000, clientY: mode.includes('s') ? 1000 : -1000 });
      const r = page.draftCrop;
      assert.ok(Math.abs(r.w / r.h - App.cropFormats[format]) < 1e-9);
      assert.ok(r.x >= 50 - 1e-9 && r.y >= 80 - 1e-9);
      assert.ok(r.x + r.w <= 550 + 1e-9 && r.y + r.h <= 730 + 1e-9);
    }
  }
});

test('cancel leaves confirmed crop and history untouched; reset restores visible bounds and free mode', async () => {
  const saved = { x: 50, y: 60, w: 400, h: 500 };
  const page = { width: 600, height: 800, crop: saved };
  const App = { state: {}, getCurrentPage: () => page, getVisibleRect: () => saved,
    renderCropBox() {}, setTool(tool) { this.state.tool = tool; }, setStatus() {},
    pushHistory() { assert.fail('Draft cancellation must not alter history'); },
    markPageDirty() { assert.fail('Draft cancellation must not mark document modified'); } };
  await load(App, ['crop/01_crop_actions.js']);
  App.setCropFormat('square');
  App.resetCrop();
  assert.equal(page.draftCrop.w, 400);
  assert.equal(page.draftCrop.h, 500);
  assert.equal(page.cropFormat, 'free');
  App.cancelCrop();
  assert.equal(page.crop, saved);
  assert.equal(page.draftCrop, null);
  assert.equal(App.state.tool, 'select');
});

test('image dimensions preserve selected axis and proportions, including mixed and rotated pages', async () => {
  const App = {};
  await load(App, ['pdf/02_pdf_export_core.js']);
  for (const [w, h] of [[595.28, 841.89], [841.89, 595.28], [300, 300]]) {
    const byWidth = App.getImageExportSize(w, h, { imageSize: { axis: 'width', pixels: 3000 } });
    assert.equal(byWidth.width, 3000);
    assert.equal(byWidth.height, Math.round(3000 * h / w));
    const byHeight = App.getImageExportSize(w, h, { imageSize: { axis: 'height', pixels: 2400 } });
    assert.equal(byHeight.height, 2400);
    assert.equal(byHeight.width, Math.round(2400 * w / h));
  }
  for (const pixels of [0, -1, 1.5, NaN, Infinity, 20000]) {
    assert.throws(() => App.getImageExportSize(600, 800, { imageSize: { axis: 'width', pixels } }));
  }
  assert.throws(() => App.getImageExportSize(600, 800, { imageSize: { axis: 'width', pixels: 10000 } }));
});

test('vector page is rendered directly at requested scale and crop offset, independently of preview zoom', async () => {
  const page = { width: 600, height: 800, crop: { x: 50, y: 70, w: 400, h: 500 }, rotation: 90 };
  let renderArgs;
  let viewportArgs;
  const ctx = { save() {}, restore() {}, fillRect() {} };
  const canvas = { getContext: () => ctx };
  const App = { state: { zoom: 0.5 }, getVisibleRect: () => page.crop,
    getPdfPageForPageInfo: async () => ({
      getViewport(args) { viewportArgs = args; return args; },
      render(args) { renderArgs = args; return { promise: Promise.resolve() }; }
    }) };
  await load(App, ['pdf/02_pdf_export_core.js'], { document: { createElement: () => canvas } });
  const size = App.getImageExportSize(400, 500, { imageSize: { axis: 'width', pixels: 2400 } });
  const result = await App.renderPageToExportCanvas(page, size.scale, 'png', size);
  assert.equal(result.width, 2400);
  assert.equal(result.height, 3000);
  assert.equal(viewportArgs.scale, 6);
  assert.equal(viewportArgs.rotation, 90);
  assert.equal(renderArgs.transform[4], -300);
  assert.equal(renderArgs.transform[5], -420);
});
