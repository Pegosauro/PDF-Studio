import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFString,
} from "pdf-lib";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("crop resize keeps its original ratio while Shift is pressed", async () => {
  const source = await read("public/editor/js/crop/02_crop_drag.js");
  const pageInfo = { width: 600, height: 800, draftCrop: { x: 100, y: 120, w: 200, h: 100 } };
  const App = {
    state: {
      zoom: 1,
      drag: {
        type: "crop",
        mode: "se",
        startX: 0,
        startY: 0,
        original: { ...pageInfo.draftCrop },
      },
    },
    getCurrentPage: () => pageInfo,
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    renderCropBox() {},
  };
  vm.runInNewContext(source, { window: { PDFStudio: App }, Math });

  App.handleCropDrag({ clientX: 130, clientY: 12, shiftKey: true });
  assert.ok(Math.abs(pageInfo.draftCrop.w / pageInfo.draftCrop.h - 2) < 1e-9);
  assert.equal(pageInfo.draftCrop.x, 100);
  assert.equal(pageInfo.draftCrop.y, 120);
});

test("external PDF links reject unsafe protocols", async () => {
  const source = await read("public/editor/js/pdf/05a_pdf_native_annotations.js");
  const App = { state: {}, els: {} };
  const context = {
    window: { PDFStudio: App, location: { href: "https://example.test/editor/" } },
    URL,
    String,
    Object,
    Array,
    Math,
  };
  vm.runInNewContext(source, context);

  assert.equal(App.getSafePdfLinkUrl("javascript:alert(1)"), null);
  assert.equal(App.getSafePdfLinkUrl("file:///tmp/test.pdf"), null);
  assert.equal(App.getSafePdfLinkUrl("https://openai.com/").startsWith("https://openai.com/"), true);
  assert.equal(App.getSafePdfLinkUrl("mailto:test@example.com").startsWith("mailto:"), true);
});

test("comments are exported as standard PDF Text annotations", async () => {
  const source = await read("public/editor/js/pdf/03_pdf_export_annotations.js");
  const App = {
    libs: {
      PDFArray,
      PDFDict,
      PDFDocument,
      PDFHexString,
      PDFName,
      PDFNumber,
      PDFRawStream,
      PDFString,
    },
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    hexToRgb01: hex => {
      const value = Number.parseInt(hex.slice(1), 16);
      return { r: ((value >> 16) & 255) / 255, g: ((value >> 8) & 255) / 255, b: (value & 255) / 255 };
    },
    uid: () => "test-id",
  };
  vm.runInNewContext(source, {
    window: { PDFStudio: App },
    document: {},
    Image: class {},
    fetch: async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }),
    Date,
    Math,
    Number,
    String,
    Map,
  });

  const document = await PDFDocument.create();
  const page = document.addPage([400, 600]);
  const added = App.exportPdfComment(page, {
    id: "comment-1",
    type: "comment",
    x: 40,
    y: 60,
    w: 28,
    h: 28,
    contents: "Nota interoperabile",
    author: "Matteo",
    color: "#ffd84d",
  }, 600, document);

  assert.equal(added, true);
  const bytes = await document.save();
  const loaded = await PDFDocument.load(bytes);
  const loadedPage = loaded.getPage(0);
  const annots = loadedPage.node.lookup(PDFName.of("Annots"), PDFArray);
  assert.equal(annots.size(), 1);
  const dict = annots.lookup(0, PDFDict);
  assert.equal(dict.lookup(PDFName.of("Subtype"), PDFName).asString(), "/Text");
  assert.equal(dict.lookup(PDFName.of("Contents"), PDFHexString).decodeText(), "Nota interoperabile");
  assert.equal(dict.lookup(PDFName.of("T"), PDFHexString).decodeText(), "Matteo");
});

test("encrypted-page raster fallback keeps external links and comments as standard PDF annotations", async () => {
  const [annotationExport, nativeAnnotations] = await Promise.all([
    read("public/editor/js/pdf/03_pdf_export_annotations.js"),
    read("public/editor/js/pdf/05a_pdf_native_annotations.js"),
  ]);
  const App = {
    state: {},
    els: {},
    libs: {
      PDFArray,
      PDFDict,
      PDFDocument,
      PDFHexString,
      PDFName,
      PDFNumber,
      PDFRawStream,
      PDFString,
    },
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    hexToRgb01: hex => {
      const value = Number.parseInt(hex.slice(1), 16);
      return { r: ((value >> 16) & 255) / 255, g: ((value >> 8) & 255) / 255, b: (value & 255) / 255 };
    },
    uid: () => "test-id",
  };
  const context = {
    window: { PDFStudio: App, location: { href: "https://example.test/editor/" } },
    document: {},
    Image: class {},
    fetch: async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }),
    URL,
    Date,
    Math,
    Number,
    String,
    Map,
    Array,
    Object,
  };
  context.window.window = context.window;
  vm.runInNewContext(annotationExport, context);
  vm.runInNewContext(nativeAnnotations, context);

  const document = await PDFDocument.create();
  const page = document.addPage([400, 600]);
  const pdfPage = {
    getAnnotations: async () => [
      { subtype: "Link", rect: [20, 30, 120, 50], url: "https://openai.com/" },
      { id: "22R", subtype: "Text", rect: [160, 60, 188, 88], contents: "Nota originale", title: "Matteo" },
    ],
  };
  const viewport = { convertToViewportRectangle: rect => rect };
  const pageInfo = {
    nativePdfCommentEdits: {
      "22R": { sourceId: "22R", sourceIndex: 1, contents: "Nota aggiornata", author: "Matteo P." },
    },
  };

  const count = await App.exportNativePdfAnnotationsFromRaster(page, pdfPage, viewport, 1, document, pageInfo);
  assert.equal(count, 2);

  const bytes = await document.save();
  const loaded = await PDFDocument.load(bytes);
  const annots = loaded.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray);
  assert.equal(annots.size(), 2);
  assert.equal(annots.lookup(0, PDFDict).lookup(PDFName.of("Subtype"), PDFName).asString(), "/Link");
  const comment = annots.lookup(1, PDFDict);
  assert.equal(comment.lookup(PDFName.of("Subtype"), PDFName).asString(), "/Text");
  assert.equal(comment.lookup(PDFName.of("Contents"), PDFHexString).decodeText(), "Nota aggiornata");
  assert.equal(comment.lookup(PDFName.of("T"), PDFHexString).decodeText(), "Matteo P.");
});

test("existing standard PDF comments can be moved, edited and removed", async () => {
  const source = await read("public/editor/js/pdf/05a_pdf_native_annotations.js");
  const App = {
    state: { pages: [] },
    els: {},
    libs: { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFString },
  };
  const context = {
    window: { PDFStudio: App, location: { href: "https://example.test/editor/" } },
    document: {},
    URL,
    Date,
    Math,
    Number,
    String,
    Map,
    Set,
    Array,
    Object,
    clearTimeout,
    setTimeout,
  };
  context.window.window = context.window;
  vm.runInNewContext(source, context);

  const document = await PDFDocument.create();
  const page = document.addPage([400, 600]);
  const annotation = document.context.obj({
    Type: "Annot",
    Subtype: "Text",
    Rect: [40, 500, 68, 528],
    Contents: PDFHexString.fromText("Nota originale"),
    T: PDFHexString.fromText("Autore"),
    P: page.ref,
  });
  const ref = document.context.register(annotation);
  page.node.set(PDFName.of("Annots"), document.context.obj([ref]));
  const sourceId = `${ref.objectNumber}R`;
  const edits = {
    [sourceId]: {
      sourceId,
      sourceIndex: 0,
      rect: [90, 430, 118, 458],
      contents: "Nota modificata",
      author: "Matteo",
    },
  };

  assert.equal(App.applyNativePdfCommentEditsToDocument(document, 0, edits), 1);
  const movedBytes = await document.save();
  const moved = await PDFDocument.load(movedBytes);
  const movedAnnots = moved.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray);
  const movedComment = movedAnnots.lookup(0, PDFDict);
  assert.equal(movedComment.lookup(PDFName.of("Contents"), PDFHexString).decodeText(), "Nota modificata");
  assert.equal(movedComment.lookup(PDFName.of("T"), PDFHexString).decodeText(), "Matteo");
  const rect = movedComment.lookup(PDFName.of("Rect"), PDFArray);
  assert.deepEqual(Array.from({ length: rect.size() }, (_, index) => rect.lookup(index, PDFNumber).asNumber()), [90, 430, 118, 458]);

  assert.equal(App.applyNativePdfCommentEditsToDocument(moved, 0, {
    removed: { sourceIndex: 0, deleted: true },
  }), 1);
  assert.equal(moved.getPage(0).node.lookupMaybe(PDFName.of("Annots"), PDFArray), undefined);
});

test("comment command and native annotation layer are present in the editor", async () => {
  const [html, canvasPreview] = await Promise.all([
    read("public/editor/index.html"),
    read("public/editor/js/annotations/07_annotations_canvas_preview.js"),
  ]);
  assert.match(html, /data-tool="comment"/);
  assert.match(html, /id="commentText"/);
  assert.match(html, /id="pdfNativeAnnotationsLayer"/);
  assert.match(html, /js\/pdf\/05a_pdf_native_annotations\.js/);
  assert.match(canvasPreview, /ann\.type === "comment"/);
  assert.match(canvasPreview, /drawCanvasComment/);
});

test("native PDF comment popup supports hover, keyboard edit, drag and removal controls", async () => {
  const [nativeComments, styles] = await Promise.all([
    read("public/editor/js/pdf/05a_pdf_native_annotations.js"),
    read("public/editor/style.css"),
  ]);
  assert.match(nativeComments, /pointerenter[\s\S]*nativeCommentOpenTimer/);
  assert.match(nativeComments, /spostamento commento PDF esistente/);
  assert.match(nativeComments, /modifica commento PDF esistente/);
  assert.match(nativeComments, /rimozione commento PDF esistente/);
  assert.match(nativeComments, /showCustomConfirm/);
  assert.match(styles, /\.native-pdf-comment-popup-form/);
  assert.match(styles, /\.native-pdf-comment-popup-action\.danger/);
  assert.match(styles, /\.native-pdf-comment\.is-dragging/);
});
