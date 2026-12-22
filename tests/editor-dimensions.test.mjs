import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
const code=await readFile(new URL("../public/editor/js/annotations/23_dimensions.js",import.meta.url),"utf8");

function setup() {
  const page={id:1,width:600,height:500,annotations:[]};
  const controls={};
  const document={getElementById:key=>controls[key] ||= {querySelector:()=>({})}};
  const app={
    state:{zoom:1},getCurrentPage:()=>page,selectedAnnotations:()=>[],
    applyShapeConstraint:(_,a,b)=>b,uid:()=>"dim",history:0,pushHistory(){ this.history++; },
    setStatus(){},clearLivePreview(){},renderOverlay(){},switchToSelectKeepSelection(){},markPageDirty(){}
  };
  vm.runInNewContext(code,{document,window:{PDFStudio:app}});
  const click=(x,y)=>app.insertMeasurement(page,{x,y});
  return {app,page,click,controls};
}
function sample(mode) {
  return {x1:0,y1:0,x2:216,y2:288,dimension:{mode,scale:10,unit:"cm",digits:2,offset:12}};
}

test("aligned and projected dimensions are independent of zoom and paper offset",()=>{
  const {app}=setup();
  for (const zoom of [.25,1,6]) {
    app.state.zoom=zoom;
    for (const [mode,expected] of [["aligned","127,00 cm"],["horizontal","76,20 cm"],["vertical","101,60 cm"]]) {
      const a=sample(mode);
      assert.equal(app.dimensionGeometry(a).text,expected);
      a.dimension.offset=-400;
      assert.equal(app.dimensionGeometry(a).text,expected);
    }
  }
});

test("area uses squared scale, including when corners are reversed",()=>{
  const {app}=setup();
  const a=sample("area");
  a.x2=-216;
  assert.equal(app.dimensionGeometry(a).text,"7741,92 cm²");
  a.dimension.scale=20;
  assert.equal(app.dimensionGeometry(a).text,"30967,68 cm²");
});

test("calibration, third click, reassignment of scale and page isolation",async()=>{
  const {app,page,click,controls}=setup();
  app.state.calibrating=true;
  app.showCustomPrompt=async()=>"250,5";
  await click(10,10); await click(82,10);
  assert.equal(page.annotations.length,0);
  await click(10,10); await click(82,10);
  assert.equal(page.annotations.length,0);
  await click(45,34);
  const a=page.annotations[0];
  assert.equal(a.dimension.offset,24);
  assert.equal(app.dimensionGeometry(a).text,"250,5 mm");
  const copy=structuredClone(a);
  app.adaptDimensions({measureScale:5},[copy]);
  assert.equal(app.dimensionGeometry(copy).text,"127,0 mm");
  controls.measureScale.value="2,5";
  controls.measureScale.onchange();
  assert.equal(app.dimensionGeometry(a).text,"63,5 mm");
  assert.equal(app.dimensionGeometry(copy).text,"127,0 mm");
});

test("quick distances and cancelled calibration never create undo entries",async()=>{
  const {app,page,click,controls}=setup();
  controls.measureMode.value="quick";
  controls.measureMode.onchange();
  await click(50,20); await click(122,20);
  assert.equal(controls.measureValue.textContent,"25,4 mm");
  app.state.calibrating=true;
  app.showCustomPrompt=async()=>null;
  await click(10,10); await click(20,10);
  assert.equal(page.annotations.length,0);
  assert.equal(page.measureScale,undefined);
  assert.equal(app.history,0);
});

test("a projected dimension follows the page through four right turns",()=>{
  const {app,page}=setup();
  const a=sample("horizontal");
  page.annotations.push(a);
  const before=structuredClone(a);
  for(let turn=0;turn<4;turn++) {
    app.rotatePageDimensions(page,90);
    [page.width,page.height]=[page.height,page.width];
    assert.equal(app.dimensionGeometry(a).text,"76,20 cm");
  }
  assert.deepEqual(structuredClone(a),before);
});
