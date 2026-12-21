import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';

async function load(App, modules, extra = {}) {
  let id = 0;
  const frames = new Map(), timers = new Map();
  const context = {
    window: { PDFStudio: App, setTimeout: (fn) => { timers.set(++id, fn); return id; } },
    document: {}, structuredClone, Uint8Array, Map, Set, WeakMap, Promise, Date,
    setTimeout: (fn) => { timers.set(++id, fn); return id; }, clearTimeout: n => timers.delete(n),
    requestAnimationFrame: fn => { frames.set(++id, fn); return id; }, cancelAnimationFrame: n => frames.delete(n),
    btoa, atob, ...extra
  };
  vm.createContext(context);
  for (const module of modules) vm.runInContext(await readFile(new URL(`../public/editor/js/${module}.js`, import.meta.url), 'utf8'), context);
  return { frames, timers, context, paint: () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); } };
}
function baseApp(pages) {
  const App = {
    state: { pages, selectedPageIndex: 0, selectedPageIndexes: [0], selectedAnnId: 'text', selectedAnnIds: ['text'], history: [], redoStack: [], zoom: 1 },
    els: {}, clamp: (x,a,b) => Math.min(b,Math.max(a,x)), refreshAll: async () => {}, setStatus: () => {}, getFitZoom: () => 1
  };
  App.getCurrentPage = () => App.state.pages[App.state.selectedPageIndex];
  App.selectedAnnotation = () => App.getCurrentPage().annotations[0];
  return App;
}

test('page-only undo interleaves with page reorder, restores text and preserves other pages', async () => {
  const pages = Array.from({length:120},(_,i)=>({id:`page${i}`,annotations:[{id:'text',type:'text',text:`original ${i}`}],thumbVersion:1}));
  const App=baseApp(pages);
  await load(App,['core/06_history']);
  App.pushHistory('text',{pageOnly:true});
  assert.equal(App.state.history[0].pages.length,1);
  App.state.pages[0].annotations[0].text='changed';
  const untouched=App.state.pages[1];
  await App.undoLast(); assert.equal(App.state.pages[0].annotations[0].text,'original 0');
  assert.equal(App.state.pages[1],untouched);
  await App.redoLast(); assert.equal(App.state.pages[0].annotations[0].text,'changed');
  App.pushHistory('reorder');
  App.state.pages.reverse();
  await App.undoLast(); assert.equal(App.state.pages[0].id,'page0');
  await App.undoLast(); assert.equal(App.state.pages[0].annotations[0].text,'original 0');
  await App.redoLast(); await App.redoLast(); assert.equal(App.state.pages[0].id,'page119');
});

test('120 text inputs commit data synchronously, paint once and never rebuild the overlay', async () => {
  const ann={id:'text',type:'text',text:'old'}, App=baseApp([{id:'page',annotations:[ann]}]);
  let history=0, updates=0, full=0;
  const node={}; App.els={textValue:{value:'',style:{},scrollHeight:38,clientWidth:200},overlay:{querySelector:()=>node}};
  App.pushHistory=()=>history++; App.markPageDirty=()=>{}; App.renderOverlay=()=>full++;
  const runtime=await load(App,['annotations/05_annotations_text_edit']);
  App.updateTextNode=()=>updates++; App.getVisibleRect=()=>({});
  App.syncTextEditSelectionGeometry=()=>{};
  for(let i=0;i<120;i++) { App.els.textValue.value=`value ${i}`; await App.applyInspectorChangesLive({target:App.els.textValue}); }
  assert.equal(ann.text,'value 119'); assert.equal(history,1); assert.equal(updates,0);
  runtime.paint(); assert.equal(updates,1); assert.equal(full,0);
  const other={id:'other',type:'text',text:'other'};
  App.getCurrentPage().annotations=[other];App.state.selectedAnnId='other';
  App.els.textValue.value='second'; await App.applyInspectorChangesLive({target:App.els.textValue});
  assert.equal(history,2,'a different annotation always gets its own undo boundary');
});

test('pending text repaint cannot modify a different document', async()=>{
  const ann={id:'text',type:'text'},App=baseApp([{id:'p',annotations:[ann]}]);
  App.els.overlay={querySelector:()=>{throw Error('stale repaint');}};
  const runtime=await load(App,['annotations/05_annotations_text_edit']);
  App.queueAnnotationContentRender(ann); App.state={pages:[{id:'other',annotations:[]}],selectedPageIndex:0};
  runtime.paint();
});

test('visible thumbnail scheduling stays bounded when selection and scroll are far apart', async()=>{
  const App=baseApp(Array.from({length:1000},(_,i)=>({id:`p${i}`,thumbVersion:1})));
  App.els.thumbs={};
  await load(App,['pdf/04_pdf_cache','thumbnails/00_thumb_cache']);
  App.state.isLargePdf=true;App.state.selectedPageIndex=2;
  App.processThumbRenderQueue=()=>{};
  App.getVisibleThumbIndexRange=()=>({start:800,end:805});
  App.queueVisibleThumbRenders();
  const indexes=App.performance.thumbRenderQueue.map(e=>e.index);
  assert.equal(indexes.length,9); assert.ok(indexes.includes(2)); assert.ok(indexes.includes(805));
  assert.ok(!indexes.includes(400));
});

test('queued thumbnails follow the page identity after reordering and reject stale documents', async()=>{
  const a={id:'a',thumbVersion:1},b={id:'b',thumbVersion:1};const App=baseApp([a,b]);
  await load(App,['pdf/04_pdf_cache','thumbnails/00_thumb_cache']);
  App.state.thumbMap=new Map([['a',{canvas:{classList:{remove(){},add(){}}}}]]);
  const rendered=[];App.renderThumbCanvas=async page=>{rendered.push(page.id);return true;};App.thumbIdle=async()=>{};
  App.performance.thumbRenderQueue=[{page:a,state:App.state,index:0}];App.state.pages=[b,a];
  await App.processThumbRenderQueue();assert.deepEqual(rendered,['a']);
  App.performance.thumbRenderQueue=[{page:b,state:{},index:0}];await App.processThumbRenderQueue();assert.deepEqual(rendered,['a']);
});

test('concurrent edited-PDF requests share one parse and failed loads can retry', async()=>{
  const App=baseApp([]);let parses=0,fail=true;
  await load(App,['pdf/04_pdf_cache'],{pdfjsLib:{getDocument:()=>{parses++;return{promise:fail?Promise.reject(Error('failed')):Promise.resolve({id:1})};}}});
  const page={sourceId:'pdf',sourceBytes:new Uint8Array([1,2,3])};
  App.hasNativePdfObjectEdits=()=>true;App.getNativePdfRenderKey=()=> 'edited';
  App.getRenderablePdfBytesForPage=async()=>page.sourceBytes;
  await Promise.allSettled([App.getPdfDocumentForPage(page),App.getPdfDocumentForPage(page)]);
  assert.equal(parses,1);assert.equal(App.pdfCache.size,0);fail=false;
  await Promise.all([App.getPdfDocumentForPage(page),App.getPdfDocumentForPage(page)]);assert.equal(parses,2);
});

test('binary backup and legacy base64 backup both restore shared source bytes and text',async()=>{
  const bytes=new Uint8Array([37,80,68,70]);
  const page={id:'p',sourceId:'pdf',sourceBytes:bytes,width:595,height:842,annotations:[{id:'text',type:'text',text:'è\n保存'}]};
  const App=baseApp([page,{...page,id:'p2'}]);
  await load(App,['project/00_local_backup']);
  const binary=App.serializeLocalBackup(null,App.state,{binarySources:true});
  assert.equal(binary.sources.length,1);assert.ok(binary.sources[0].data instanceof Uint8Array);
  const restored=App.deserializeLocalBackup(binary);
  assert.deepEqual([...restored.pages[0].sourceBytes],[37,80,68,70]);
  assert.equal(restored.pages[0].sourceBytes,restored.pages[1].sourceBytes);
  assert.equal(restored.pages[0].annotations[0].text,'è\n保存');
  const legacy=App.serializeLocalBackup();assert.equal(typeof legacy.sources[0].data,'string');
  assert.deepEqual([...App.deserializeLocalBackup(legacy).pages[0].sourceBytes],[37,80,68,70]);
});

test('group render order remains stable for interleaved groups and active group editing',async()=>{
 const page={annotations:[{id:'a',groupId:'g'},{id:'b',groupId:'h'},{id:'c',groupId:'g'},{id:'d',groupId:'h'},{id:'e'}]};
 const App=baseApp([page]);await load(App,['annotations/00_annotations_state']);
 assert.deepEqual(Array.from(App.getAnnotationRenderOrder(page),a=>a.id),['a','c','b','d','e']);
 App.state.activeGroupId='g';
 assert.deepEqual(Array.from(App.getAnnotationRenderOrder(page),a=>a.id),['a','b','d','c','e']);
});

test('inline input avoids layout until paint, flushes on blur, and does not accumulate listeners',async()=>{
 const ann={id:'text',type:'text',text:'old',h:30},App=baseApp([{id:'p',annotations:[ann]}]);
 const handlers=new Map();let layouts=0;
 const node={contentEditable:'false',textContent:'old',style:{},classList:{add(){},remove(){}},focus(){},
   get isContentEditable(){return this.contentEditable==='true';},
   get scrollHeight(){layouts++;return 45;},
   addEventListener(type,fn,options){if(!handlers.has(type))handlers.set(type,[]);handlers.get(type).push({fn,once:options?.once});},
   removeEventListener(type,fn){handlers.set(type,(handlers.get(type)||[]).filter(e=>e.fn!==fn));},
   emit(type,event={}){for(const e of [...(handlers.get(type)||[])]){if(e.once)this.removeEventListener(type,e.fn);e.fn(event);}},
   blur(){this.emit('blur');}
 };
 App.els.textValue={value:'',style:{},scrollHeight:38}; App.pushHistory=()=>{};App.renderOverlay=()=>{};
 const selection={removeAllRanges(){},addRange(){}};
 const runtime=await load(App,['annotations/05_annotations_text_edit'],{document:{createRange:()=>({selectNodeContents(){},collapse(){}})}});
 runtime.context.window.getSelection=()=>selection;App.autoResizeInspectorTextArea=()=>{};
 App.activateTextEdit(node,'text');
 for(let i=0;i<100;i++){node.textContent=`text ${i}`;node.emit('input');}
 assert.equal(ann.text,'text 99');assert.equal(layouts,0);assert.equal(runtime.frames.size,1);
 App.finishActiveTextEdit();assert.equal(ann.text,'text 99');assert.equal(runtime.frames.size,0);assert.equal(App.activeTextEdit,null);
 App.activateTextEdit(node,'text');assert.equal(handlers.get('input').length,1);assert.equal(handlers.get('keydown').length,1);
 node.blur();assert.equal(handlers.get('input').length,0);
});

test('pasted contenteditable block lines retain their line breaks without innerText layout',async()=>{
 const App={};await load(App,['annotations/05_annotations_text_edit']);
 const text=value=>({nodeType:3,nodeValue:value,nodeName:'#text'});
 const line={nodeName:'DIV',childNodes:[text('seconda')]};
 const node={childNodes:[text('prima'),line]};
 assert.equal(App.getTextEditValue(node),'prima\nseconda');
});

test('Enter at the end creates a visible caret line even after Range splits an empty text node',async()=>{
 const App={};const children=[];
 const parent={appendChild(node){children.push(node);node.parentNode=this;}};
 const selection={rangeCount:1,removeAllRanges(){},addRange(){},getRangeAt:()=>range};
 const range={deleteContents(){},insertNode(node){node.parentNode=parent;node.nextSibling={nodeType:3,nodeValue:'',nextSibling:null};children.push(node);},setStartAfter(){},collapse(){}};
 const runtime=await load(App,['annotations/05_annotations_text_edit'],{document:{createElement:()=>({nodeName:'BR',setAttribute(name){this[name]=true;},hasAttribute(name){return this[name]===true;}})}});
 runtime.context.window.getSelection=()=>selection;
 assert.equal(App.insertTextEditLineBreak({}),true);
 assert.equal(children.length,2);assert.equal(children[1]['data-text-edit-placeholder'],true);
 assert.equal(App.getTextEditValue({childNodes:children}),'\n','placeholder is excluded from saved text');
});

test('opening a PDF reuses its parsed document for page view and thumbnails',async()=>{
 let parses=0,serial=0;
 const parsed={numPages:3,getPage:async()=>({rotate:0,getViewport:()=>({width:595,height:842})})};
 const App=baseApp([]);App.uid=()=>`id${++serial}`;App.pushHistory=()=>{};App.logDiagnosticInfo=()=>{};App.debug=error=>{throw error;};
 App.setSinglePageSelection=index=>{App.state.selectedPageIndex=index;};
 await load(App,['pdf/04_pdf_cache','pdf/00_pdf_loader'],{pdfjsLib:{getDocument:()=>{parses++;return{promise:Promise.resolve(parsed)};}}});
 App.updateLargePdfMode=()=>{};
 await App.loadPdfFiles([{type:'application/pdf',name:'test.pdf',arrayBuffer:async()=>new Uint8Array([37,80,68,70]).buffer}]);
 assert.equal(App.state.pages.length,3);
 assert.equal(await App.getPdfDocumentForPage(App.state.pages[0]),parsed);
 assert.equal(await App.getPdfDocumentForPage(App.state.pages[2]),parsed);
 assert.equal(parses,1);
});

test('wheel bursts preserve the pointer anchor and settle in a single full render', async () => {
  const page = { id: 'a', width: 1200, height: 900 };
  const App = baseApp([page]);
  const wrap = {scrollLeft:150, scrollTop:90};
  const stage = {style:{},getBoundingClientRect:()=>({left:200-wrap.scrollLeft,top:100-wrap.scrollTop})};
  App.els = { stage, stageWrap:wrap, zoomInput:{}, canvas:{style:{}}, pdfTextLayer:{style:{width:'1200px'}} };
  const calls = [];
  App.renderCurrentPage = options => calls.push(options.preserveCanvas);
  const runtime = await load(App,['core/05_utils_geometry','ui/02_zoom_controls']);
  const e = {clientX:450,clientY:270,deltaY:-1};
  const anchor = App.screenToPdfPoint(e);
  const jobs = Array.from({length:8},()=>App.zoomAtMouse(e));
  assert.equal(runtime.timers.size,1);
  assert.equal(calls.length,0);
  assert.ok(Math.abs(App.state.zoom-1.12**8)<1e-8);
  assert.ok(Math.abs(App.screenToPdfPoint(e).x-anchor.x)<1e-8);
  assert.ok(Math.abs(App.screenToPdfPoint(e).y-anchor.y)<1e-8);
  [...runtime.timers.values()][0]();
  await Promise.all(jobs);
  assert.deepEqual(calls,[true]);
  App.resetWheelZoomLayers();
  assert.equal(App.els.pdfTextLayer.style.scale,'');
});

test('a delayed wheel render cannot overwrite another page or document', async () => {
  const App=baseApp([{id:'a',width:1000,height:800},{id:'b',width:1000,height:800}]);
  App.els={stage:{style:{},getBoundingClientRect:()=>({left:0,top:0})},stageWrap:{scrollLeft:0,scrollTop:0},canvas:{style:{}},zoomInput:{}};
  App.renderCurrentPage=()=>assert.fail('stale zoom');
  const runtime=await load(App,['core/05_utils_geometry','ui/02_zoom_controls']);
  const event={deltaY:1,clientX:100,clientY:100};
  const first=App.zoomAtMouse(event);
  App.state.selectedPageIndex=1;
  [...runtime.timers.values()][0]();
  await first;
  runtime.timers.clear();
  const next=App.zoomAtMouse(event);
  App.cancelWheelZoom(App.state);
  await next;
  assert.equal(runtime.timers.size,0);
});

test('fast sidebar scrolling drops obsolete requests before the queue fills', async()=>{
  const App=baseApp(Array.from({length:300},(_,i)=>({id:'p'+i,thumbVersion:1})));
  App.els.thumbs={};
  await load(App,['pdf/04_pdf_cache','thumbnails/00_thumb_cache']);
  App.state.isLargePdf=true;
  App.processThumbRenderQueue=()=>{};
  App.performance.thumbMaxQueueLargePdf=12;
  for(let i=10;i<=260;i+=10){
    App.getVisibleThumbIndexRange=()=>({start:i,end:i+15});
    App.queueVisibleThumbRenders();
  }
  const queue=App.performance.thumbRenderQueue.map(e=>e.index);
  assert.equal(queue.length,18);
  assert.ok(queue.includes(0));
  for(let i=260;i<=275;i++) assert.ok(queue.includes(i));
  assert.ok(!queue.includes(10));
});

test('thumbnail pixel budget keeps visible pages, then re-renders evicted pages on demand', async()=>{
  const pages=Array.from({length:14},(_,i)=>({id:'p'+i,thumbVersion:1}));
  const App=baseApp(pages);
  App.state.isLargePdf=true;
  App.els.thumbs={};
  await load(App,['pdf/04_pdf_cache','thumbnails/00_thumb_cache']);
  App.state.thumbMap=new Map(pages.map((page,i)=>[page.id,{
    wrapper:{dataset:{index:i}},canvas:{width:1,height:1,classList:{add(){},remove(){}},style:{aspectRatio:'1 / 1'}}
  }]));
  App.getSetting=()=> 'low';
  App.thumbIdle=async()=>{};
  App.renderThumbCanvas=async(page,canvas)=>{canvas.width=canvas.height=1024;return true};
  let index=2;
  App.getVisibleThumbIndexRange=()=>({start:index,end:index});
  const process=App.processThumbRenderQueue;
  App.processThumbRenderQueue=()=>{};
  for(;index<14;index++){
    App.queueVisibleThumbRenders();
    await process();
  }
  const canvas=i=>App.state.thumbMap.get(pages[i].id).canvas;
  assert.equal(canvas(0).width,1024);
  assert.equal(canvas(2).width,1);
  assert.equal(canvas(2).style.aspectRatio,'1 / 1');
  assert.equal(pages[2].thumbRenderedVersion,-1);
  assert.equal(canvas(13).width,1024);
  index=2;
  App.queueVisibleThumbRenders();
  await process();
  assert.equal(canvas(2).width,1024);
  assert.equal(pages[2].thumbRenderedVersion,1);
});

test('dense selection uses indexed bounds at rest and fresh geometry while dragging',async()=>{
  const objects=Array.from({length:500},(_,i)=>({id:'o'+i,bboxPdf:{x:i,y:0,w:1,h:2}}));
  const page={id:'a',nativePdfObjects:objects,nativePdfViewportTransform:[1,0,0,1,0,0]};
  const App=baseApp([page]);
  await load(App,['pdf/08_pdf_native_objects_ui']);
  App.transformPdfPoint=(m,x,y)=>({x:x+m[4],y:y+m[5]});
  await App.buildNativePdfObjectSpatialIndex(page,{yieldControl:async()=>{}});
  const original=App.getNativePdfObjectUiCorners;
  let calls=0;
  App.getNativePdfObjectUiCorners=(...args)=>{calls++;return original(...args)};
  assert.equal(App.getNativePdfSelectionFrame(page,objects).bounds.w,500);
  assert.equal(calls,0);
  App.state.drag={type:'nativePdfObjectMove'};
  objects[499].transformPdf=[1,0,0,1,20,0];
  assert.equal(App.getNativePdfSelectionFrame(page,objects).bounds.w,520);
  assert.equal(calls,500);
});

test('page metadata requests are bounded, ordered and never commit a partial file',async()=>{
  let serial=0, busy=0, peak=0, destroyed=0, broken=true;
  const parsed={numPages:19,destroy(){destroyed++},async getPage(i){
    peak=Math.max(peak,++busy);
    await Promise.resolve();
    busy--;
    if (broken && i===11) throw Error('bad page');
    return {rotate:i%2?0:90,getViewport:()=>({width:500+i,height:700})};
  }};
  const App=baseApp([]);
  App.uid=()=>String(++serial);
  App.logDiagnosticInfo=App.logDiagnosticWarning=App.debug=App.pushHistory=()=>{};
  App.setSinglePageSelection=i=>{App.state.selectedPageIndex=i;};
  await load(App,['pdf/04_pdf_cache','pdf/00_pdf_loader'],{pdfjsLib:{getDocument:()=>({promise:Promise.resolve(parsed)})}});
  App.updateLargePdfMode=()=>{};
  const file={type:'application/pdf',name:'test.pdf',arrayBuffer:async()=>new Uint8Array([37,80,68,70]).buffer};
  await App.loadPdfFiles([file]);
  assert.equal(App.state.pages.length,0);
  assert.equal(App.pdfCache.size,0);
  assert.equal(destroyed,1);
  broken=false;
  await App.loadPdfFiles([file]);
  assert.ok(peak>1 && peak<=8);
  assert.equal(App.state.pages.length,19);
  App.state.pages.forEach((page,i)=>{
    assert.equal(page.sourcePageIndex,i);
    assert.equal(page.width,501+i);
    assert.equal(page.pdfRotation,i%2?90:0);
  });
});
