import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const scripts = await Promise.all(["07_pdf_native_objects_engine", "08_pdf_native_objects_ui", "08a_native_geometry"]
  .map(name => readFile(new URL("../public/editor/js/pdf/" + name + ".js", import.meta.url), "utf8")));

function setup(rotation = false) {
  const panel = { querySelectorAll: () => [], querySelector: () => ({ checked: true }) };
  const page = {
    nativePdfViewportTransform: rotation ? [0,1,1,0,0,0] : [1,0,0,-1,0,500],
    nativePdfObjects: [10, 25, 70, 200].map((x,i) => ({
      id: String(i), bboxPdf: { x, y: 100 + 10*i, w: 10, h: 20 },
      nativePdfGroupId: i < 2 ? "g" : null
    }))
  };
  const App = {
    state: { tool: "pdf-object", selectedNativePdfObjectIds: ["0","1","2","3"] },
    history: 0, pushHistory() { this.history++; },
    getCurrentPage: () => page, getVisibleRect: () => ({ x: 5, y: 7 })
  };
  const context = vm.createContext({ window: { PDFStudio: App }, document: { getElementById: () => panel } });
  for (const script of scripts) vm.runInContext(script, context);
  for (const name of ["renderOverlay","markPageDirty","scheduleNativePdfObjectRender","invalidateNativePdfObjectCache",
    "scheduleNativePdfObjectSpatialIndexBuild","showToast"]) App[name] = () => {};
  const boxes = () => page.nativePdfObjects.map(o => App.getNativePdfObjectUiBox(page, o));
  return { App, boxes };
}
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6, a+" != "+b);
test("equal gaps keep both outside groups fixed and use one undo step", () => {
  const { App, boxes } = setup();
  App.transformNativeGeometry("xgap");
  assert.deepEqual(boxes().map(b=>b.x), [10,25,112.5,200]);
  assert.equal(App.history,1);
  App.transformNativeGeometry("y0");
  const [a,b,c,d] = boxes();
  near(a.y - b.y,10);
  near(b.y,c.y);
  near(b.y,d.y);
});
test("measurements use the visible sheet origin even on a rotated page", () => {
  const { App, boxes } = setup(true);
  App.state.selectedNativePdfObjectIds = ["2"];
  App.transformNativeGeometry("x",25.4);
  App.transformNativeGeometry("y",12.7);
  App.transformNativeGeometry("w",50.8);
  const b = boxes()[2];
  near(b.x,77); near(b.y,43); near(b.w,144); near(b.h,72);
  App.transformNativeGeometry("angle",90);
  App.transformNativeGeometry("flipY");
  const rotated = boxes()[2];
  near(rotated.w,72); near(rotated.h,144);
  near(rotated.x+36,149); near(rotated.y+72,79);
});
test("invalid size, full turn and protected PDF leave history untouched", () => {
  const { App } = setup();
  assert.equal(App.transformNativeGeometry("h",0),false);
  assert.equal(App.transformNativeGeometry("angle",360),false);
  App.isNativePdfProtected = () => true;
  assert.equal(App.transformNativeGeometry("flipX"),false);
  assert.equal(App.history,0);
});
