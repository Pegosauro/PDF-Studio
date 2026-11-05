import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("page selection does not rebuild the thumbnail list", async () => {
  const source = await read("public/editor/js/pages/00_pages_navigation.js");

  assert.match(source, /updateThumbSelection/);
  assert.doesNotMatch(source, /renderThumbs\s*\(/);
});

test("single-page selection updates thumbnail classes only", async () => {
  const source = await read("public/editor/js/thumbnails/01_thumb_render.js");
  const nodes = [0, 1, 2].map(index => {
    const classes = new Set();
    return {
      dataset: { index: String(index) },
      classList: {
        toggle(name, enabled) {
          if (enabled) classes.add(name);
          else classes.delete(name);
        },
      },
      classes,
    };
  });

  const App = {
    state: { selectedPageIndex: 1 },
    els: { thumbs: { querySelectorAll: () => nodes } },
    performance: {},
    getSelectedPageIndexes: () => [1],
  };
  const context = {
    window: { PDFStudio: App },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    Date,
    Math,
    Set,
  };
  context.window.window = context.window;

  vm.runInNewContext(source, context);
  App.updateThumbSelection();

  assert.equal(nodes[0].classes.size, 0);
  assert.deepEqual([...nodes[1].classes].sort(), ["page-current", "page-selected", "selected"]);
  assert.equal(nodes[2].classes.size, 0);
});

test("multi-page selection shows numbered thumbnails and a visible count", async () => {
  const source = await read("public/editor/js/thumbnails/01_thumb_render.js");
  const nodes = [0, 1, 2].map(index => {
    const classes = new Set();
    return {
      dataset: { index: String(index) },
      classList: {
        toggle(name, enabled) {
          if (enabled) classes.add(name);
          else classes.delete(name);
        },
      },
      classes,
    };
  });
  const statusClasses = new Set(["hidden"]);
  const status = {
    textContent: "",
    classList: {
      toggle(name, enabled) {
        if (enabled) statusClasses.add(name);
        else statusClasses.delete(name);
      },
    },
  };
  const App = {
    state: { selectedPageIndex: 2 },
    els: { thumbs: { querySelectorAll: () => nodes }, pageSelectionStatus: status },
    performance: {},
    getSelectedPageIndexes: () => [0, 2],
  };
  const context = {
    window: { PDFStudio: App },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    Date,
    Math,
    Map,
    Set,
  };
  context.window.window = context.window;

  vm.runInNewContext(source, context);
  App.updateThumbSelection();

  assert.equal(nodes[0].dataset.selectionOrder, "1");
  assert.equal(nodes[2].dataset.selectionOrder, "2");
  assert.ok(nodes[0].classes.has("page-multi-selected"));
  assert.ok(nodes[2].classes.has("page-multi-selected"));
  assert.equal(status.textContent, "2 selezionate");
  assert.equal(statusClasses.has("hidden"), false);
});

test("dark theme uses a lighter selected-page surface and does not rely on color alone", async () => {
  const [html, styles] = await Promise.all([
    read("public/editor/index.html"),
    read("public/editor/style.css"),
  ]);

  assert.match(html, /id="pageSelectionStatus"[^>]*aria-live="polite"/);
  assert.match(styles, /html\[data-theme="dark"\] \.thumb\.page-selected[\s\S]*color-mix/);
  assert.match(styles, /\.thumb\.page-multi-selected::before[\s\S]*attr\(data-selection-order\)/);
});

test("wheel navigation is thresholded and rate limited", async () => {
  const [state, events] = await Promise.all([
    read("public/editor/js/core/01_state.js"),
    read("public/editor/js/events/01_stage_events.js"),
  ]);

  assert.match(state, /pageWheelAccumulator:\s*0/);
  assert.match(state, /pageWheelCooldownUntil:\s*0/);
  assert.match(events, /pageWheelAccumulator\s*<\s*32/);
  assert.match(events, /pageWheelCooldownUntil\s*=\s*now\s*\+\s*190/);
});

test("manual thumbnail input cancels automatic scrolling", async () => {
  const source = await read("public/editor/js/core/99_init.js");

  assert.match(source, /addEventListener\("wheel",\s*\(\)\s*=>\s*App\.cancelSelectedThumbScroll/);
  assert.match(source, /addEventListener\("pointerdown",\s*\(\)\s*=>\s*App\.cancelSelectedThumbScroll/);
});

test("allows zoom up to 1000 percent from every zoom control", async () => {
  const [html, zoomControls] = await Promise.all([
    read("public/editor/index.html"),
    read("public/editor/js/ui/02_zoom_controls.js"),
  ]);

  assert.match(html, /id="zoomInput"[^>]*max="1000"/);
  assert.match(zoomControls, /App\.ZOOM_MAX\s*=\s*10/);
  assert.match(zoomControls, /clamp\(Number\(nextZoom\)[^\n]*App\.ZOOM_MAX\)/);
  assert.match(zoomControls, /clamp\(oldZoom \* factor[^\n]*App\.ZOOM_MAX\)/);
});

test("Delete removes pages only while thumbnail selection owns the keyboard context", async () => {
  const [state, selection, keyboard] = await Promise.all([
    read("public/editor/js/core/01_state.js"),
    read("public/editor/js/pages/02_pages_selection.js"),
    read("public/editor/js/events/02_keyboard_events.js"),
  ]);

  assert.match(state, /pagePreviewSelectionActive:\s*false/);
  assert.match(selection, /activatePagePreviewSelection/);
  assert.match(keyboard, /document\.addEventListener\("pointerdown",\s*App\.deactivatePagePreviewSelection,\s*true\)/);
  assert.match(keyboard, /event\.key === "Delete"[\s\S]*pagePreviewSelectionActive[\s\S]*deletePage/);
});

test("thumbnail arrow actions use the supplied 90-degree rotation icons", async () => {
  const source = await read("public/editor/js/thumbnails/02_thumb_events.js");

  assert.match(source, /data-act="rotate-left"/);
  assert.match(source, /rotate-counterclockwise\.svg/);
  assert.match(source, /data-act="rotate-right"/);
  assert.match(source, /rotate-clockwise\.svg/);
  assert.doesNotMatch(source, /data-act="up"/);
  assert.doesNotMatch(source, /data-act="down"/);
  assert.match(source, /rotateSelectedPages\?\.\(action === "rotate-left" \? -90 : 90\)/);
});
