import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as PDFLib from 'pdf-lib';

const { PDFDocument, PDFName, PDFArray, PDFDict, PDFString } = PDFLib;
const key = PDFName.of;
async function source() {
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([400,600]);
  const second = pdf.addPage([400,600]);
  const link = value => pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10,20,100,35], ...value }));
  first.node.set(key('Annots'), pdf.context.obj([
    link({ A: { S: 'GoTo', D: [second.ref, key('XYZ'), 20, 500, null] } }),
    link({ Dest: [second.ref, key('Fit')] }),
    link({ A: { S: 'GoTo', D: PDFString.of('chapter') } }),
    link({ A: { S: 'URI', URI: PDFString.of('https://example.com/') } }),
  ]));
  return pdf.save();
}
function info(bytes, sourceId, sourcePageIndex) {
  return { id: `${sourceId}-${sourcePageIndex}`, sourceBytes: bytes, sourceId, sourceName: `${sourceId}.pdf`, sourcePageIndex, width:400,height:600, annotations: [] };
}
async function app(pages) {
  const App = { libs: PDFLib, state:{ pages, outlineDirty:true }, getVisibleRect: p=>({ x:0,y:0,w:p.width,h:p.height }),
    getPdfDocumentForPage: async ()=>({getDestination: async name=>name === 'chapter' ? [1,{name:'FitH'},500] : null}),
    readDocumentOutline: async ()=>{ App.state.outlineDirty=false; App.state.bookmarkTree = [{ title:'Chapter 2', pageId:'A-1', appPageIndex:pages.findIndex(p=>p.id==='A-1'),children:[] }]; },
    resolveBookmarkPage: item=>{ item.appPageIndex=pages.findIndex(p=>p.id===item.pageId); if(item.appPageIndex<0)item.appPageIndex=null; } };
  for(const file of ['pdf/02_pdf_export_core','outline/02_export_bookmarks']) {
    const src = await readFile(new URL(`../public/editor/js/${file}.js`,import.meta.url),'utf8');
    new Function('window','PDFLib',src)({PDFStudio:App},PDFLib);
  }
  return App;
}
function getLink(page, i, direct=false) {
  const dict=page.node.lookup(key('Annots'),PDFArray).lookup(i,PDFDict);
  return direct?dict.lookup(key('Dest'),PDFArray):dict.lookup(key('A'),PDFDict).lookup(key('D'),PDFArray);
}
test('export remaps explicit, direct and named PDF destinations after merging, crop and reorder; lazy bookmarks preserved', async()=>{
  const bytes=await source(), other=await PDFDocument.create(); other.addPage([400,600]);
  const target={...info(bytes,'A',1),crop:{x:0,y:100,w:400,h:400}};
  const original={...info(bytes,'A',0),rotation:90};
  const App=await app([info(await other.save(),'B',0),target,original]);
  const output=await PDFDocument.load((await App.createExportPdfBytes()).bytes);
  const final=output.getPage(2); const ref=output.getPage(1).ref.toString();
  assert.equal(getLink(final,0).get(0).toString(),ref);
  assert.equal(getLink(final,0).get(2).toString(),'20');
  assert.equal(getLink(final,0).get(3).toString(),'500');
  assert.equal(getLink(final,1,true).get(0).toString(),ref);
  assert.equal(getLink(final,2).get(0).toString(),ref);
  assert.equal(getLink(final,2).get(1).toString(),'/FitH');
  assert.equal(getLink(final,2).get(2).toString(),'500');
  const annots=final.node.lookup(key('Annots'),PDFArray);
  assert.deepEqual(annots.lookup(0,PDFDict).lookup(key('Rect'),PDFArray).asArray().map(x=>x.toString()),['10','20','100','35']);
  assert.equal(annots.lookup(3,PDFDict).lookup(key('A'),PDFDict).lookup(key('URI'),PDFString).decodeText(),'https://example.com/');
  assert.equal(final.getRotation().angle,90);assert.equal(output.getPage(1).getCropBox().height,400);
  assert.equal(App.state.outlineDirty,false);
  const outline=output.catalog.lookup(key('Outlines'),PDFDict).lookup(key('First'),PDFDict);
  assert.equal(outline.lookup(key('Dest'),PDFArray).get(0).toString(),ref);
});
test('export removes links to an excluded destination without removing external URI links', async()=>{
  const bytes=await source();const App=await app([info(bytes,'A',0),info(bytes,'A',1)]);
  const output=await PDFDocument.load((await App.createExportPdfBytes([0])).bytes);
  const annots=output.getPage(0).node.lookup(key('Annots'),PDFArray);
  assert.equal(annots.size(),1);
  assert.equal(annots.lookup(0,PDFDict).lookup(key('A'),PDFDict).lookup(key('URI'),PDFString).decodeText(),'https://example.com/');
  assert.equal(output.catalog.get(key('Outlines')),undefined);
});
