import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
const files=["14_annotations_hit_test","24_measure_snap","25_smart_dimensions","23_dimensions"];
const sources=await Promise.all(files.map(name=>readFile(new URL("../public/editor/js/annotations/"+name+".js",import.meta.url),"utf8")));
const pt=(x,y)=>({x,y});
const circle=(rx,ry,angle=2*Math.PI)=>Array.from({length:65},(_,i)=>pt(100+rx*Math.cos(angle*i/64),100+ry*Math.sin(angle*i/64)));
function setup(paths=[]) {
  const page={id:1,annotations:[]};
  const controls={};
  const document={getElementById:id=>controls[id] ||= {querySelector:()=>({})}};
  const entries=paths.map(points=>({stroke:{points},object:{kind:"vector"}}));
  const app={
    state:{zoom:1},getCurrentPage:()=>page,selectedAnnotations:()=>[],
    queryNativePdfObjectSpatialIndex:()=>entries,applyShapeConstraint:(_,a,b)=>b,
    clearLivePreview(){},renderOverlay(){},setStatus(){},pushHistory(){},markPageDirty(){},
    switchToSelectKeepSelection(){},uid:()=>String(page.annotations.length)
  };
  const ctx=vm.createContext({window:{PDFStudio:app},document});
  sources.forEach(code=>vm.runInContext(code,ctx));
  return {app,page,controls,click:(x,y)=>app.insertMeasurement(page,pt(x,y))};
}

test("closed paths give diameter, open arcs give radius, ellipses are rejected",async()=>{
  for (const [span,mode,value] of [[2*Math.PI,"diameter","Ø 50,8 mm"],[Math.PI/2,"radius","R 25,4 mm"]]) {
    const {app,page,click}=setup([circle(72,72,span)]);
    await click(151,151);await click(190,190);
    const a=page.annotations[0];
    assert.equal(a.dimension.mode,mode);
    assert.equal(app.dimensionGeometry(a).text,value);
  }
  assert.equal(setup().app.fitMeasureCircle(circle(80,40)),null);
});

test("angle follows the sides clicked and ignores page scale",async()=>{
  const {app,page,click}=setup([[pt(0,0),pt(200,0)],[pt(100,0),pt(200,100)]]);
  page.measureScale=50;
  await click(25,1);await click(151,49);await click(100,55);
  assert.equal(app.dimensionGeometry(page.annotations[0]).text,"135,0°");
});

test("snap uses a screen distance, Alt bypasses, extension lines are excluded",()=>{
  const {app,page}=setup([[pt(0,50),pt(100,50)],[pt(50,0),pt(50,100)]]);
  const p=pt(53,53);
  assert.equal(app.measureSnap(page,p).label,"Intersezione");
  assert.equal(app.measureSnap(page,pt(98,49)).label,"Estremo");
  assert.equal(app.measureSnap(page,p,true).point,p);
  app.state.zoom=4;
  assert.equal(app.measureSnap(page,p).label,undefined);
  assert.equal(app.measureIntersection({a:pt(0,0),b:pt(1,0)},{a:pt(2,-1),b:pt(2,1)}),null);
});

test("concave outline closes on first vertex with both scaled quantities",async()=>{
  const {app,page,controls,click}=setup();
  page.measureScale=72/25.4;
  controls.measureMode.value="polygon";
  controls.measureMode.onchange();
  for (const p of [[0,0],[100,0],[100,50],[50,50],[50,100],[0,100],[1,1]]) await click(...p);
  const a=page.annotations[0];
  assert.equal(app.dimensionGeometry(a).text,"A 7500,0 mm²   ·   P 400,0 mm");
  app.adaptDimensions({measureScale:144/25.4},[a]);
  assert.equal(app.dimensionGeometry(a).text,"A 30000,0 mm²   ·   P 800,0 mm");
  assert.equal(app.simpleMeasurePolygon([pt(0,0),pt(5,5),pt(5,0),pt(0,5)]),false);
});
