import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

async function load(files, App = {}) {
  const context = vm.createContext({ window: { PDFStudio: App } });
  for (const file of files) {
    vm.runInContext(await readFile(new URL(`../public/editor/js/${file}`, import.meta.url), "utf8"), context);
  }
  return App;
}

const effects = "annotations/19_image_effects.js";
const exporter = "pdf/03_pdf_export_annotations.js";

test("legacy images and page backgrounds have no effects; a color and width are validated", async () => {
  const app = await load([effects]);
  assert.deepEqual({ ...app.getImageEffects({}) }, { shadow: false, border: false, color: "#2563eb", width: 2 });
  const result = app.getImageEffects({ pageBackground: true, imageShadow: true, imageBorder: true, imageBorderColor: "#0088AA", imageBorderWidth: 100 });
  assert.deepEqual({ ...result }, { shadow: false, border: false, color: "#0088aa", width: 20 });
  assert.equal(app.getImageEffects({ imageBorderColor: "invalid" }).color, "#2563eb");
  assert.equal(app.getImageEffects({ imageBorderWidth: 0.1 }).width, 0.5);
});

test("CSS effects are independent, scale with zoom, and don't alter the object dimensions", async () => {
  const app = await load([effects]);
  const ann = { w: 80, h: 40, imageShadow: true, imageBorder: true, imageBorderWidth: 3, imageBorderColor: "#334455" };
  const css = app.getImageEffectCSS(ann, 2);
  assert.match(css.shadow, /^6px 10px 20px/);
  assert.equal(css.border, "inset 0 0 0 6px #334455");
  assert.equal(app.getImageEffectCSS({ ...ann, imageBorder: false }, 2).border, "");
  assert.equal(app.getImageEffectCSS({ ...ann, imageShadow: false }, 2).shadow, "");
});

test("PDF effects are drawn in order, and padded shadow and original share the rotation center", async () => {
  const calls = [];
  const page = { drawImage: (...args) => calls.push(["image", ...args]), drawSvgPath: (...args) => calls.push(["path", ...args]) };
  const doc = { embedPng: async () => "shadow" };
  const app = await load([effects, exporter], {
    libs: { degrees: x => x, rgb: (...x) => x },
    hexToRgb01: () => ({ r: 0, g: 0.5, b: 1 })
  });
  const ann = { id: "img", x: 100, y: 80, w: 80, h: 40, rotation: 90, opacity: .8, imageShadow: true, imageBorder: true, imageBorderWidth: 3 };
  app.getEmbeddedPdfImage = async () => "original";
  app.getImageShadowTile = () => ({ canvas: { toDataURL: () => "shadow data" }, pad: 20, width: 120, height: 80 });
  await app.exportImage(page, ann, 400, doc);
  assert.deepEqual(calls.map(x => x[0]), ["image", "image", "path"]);
  assert.equal(calls[0][1], "shadow");
  assert.equal(calls[1][1], "original");
  assert.deepEqual({ ...calls[1][2] }, { x: 120, y: 340, width: 80, height: 40, rotate: -90, opacity: .8 });
  assert.equal(calls[0][2].x, 100);
  assert.equal(calls[0][2].y, 360);
  assert.equal(calls[2][2].borderWidth, 3);
  assert.equal(calls[2][2].borderOpacity, .8);
});
