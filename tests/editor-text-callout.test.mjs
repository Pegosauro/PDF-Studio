import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PDFDocument, rgb, degrees, StandardFonts } from 'pdf-lib';

async function setup() {
  const App = {
    libs: { rgb, degrees }, state: {},
    clamp: (n, a, b) => Math.max(a, Math.min(b, n)),
    hexToRgb01: hex => {
      const n = parseInt(hex.slice(1), 16);
      return { r: (n >> 16 & 255) / 255, g: (n >> 8 & 255) / 255, b: (n & 255) / 255 };
    }
  };
  for (const path of ['pdf/03_pdf_export_annotations.js', 'annotations/17_annotations_line_markers.js', 'annotations/20_annotations_text_callout.js']) {
    new Function('window', 'document', await readFile(new URL('../public/editor/js/' + path, import.meta.url), 'utf8'))({ PDFStudio: App }, {});
  }
  return App;
}
const text = () => ({ type: 'text', x: 100, y: 100, w: 200, h: 40, text: 'Richiamo', fontFamily: 'Helvetica', fontStyle: 'regular', fontSize: 16, color: '#1f1f1f', calloutEnabled: true, calloutTipU: 1.5, calloutTipV: .5 });

test('callout stays attached to the border through movement, resize, rotation and reload', async () => {
  const App = await setup();
  const ann = text();
  let line = App.getTextCalloutLine(ann);
  assert.deepEqual([line.x1, line.y1, line.x2, line.y2], [300, 120, 400, 120]);
  ann.x += 20; ann.y += 30; ann.w *= 2;
  line = App.getTextCalloutLine(ann);
  assert.deepEqual([line.x1, line.y1, line.x2, line.y2], [520, 150, 720, 150]);
  ann.rotation = 90;
  line = App.getTextCalloutLine(ann);
  assert.ok(Math.abs(line.x2 - 320) < 1e-8);
  assert.ok(Math.abs(line.y2 - 550) < 1e-8);
  App.setTextCalloutTip(ann, { x: 40, y: 80 });
  line = App.getTextCalloutLine(JSON.parse(JSON.stringify(ann)));
  assert.ok(Math.abs(line.x2 - 40) < 1e-8);
  assert.ok(Math.abs(line.y2 - 80) < 1e-8);
  assert.equal(App.getTextCalloutLine({ ...ann, calloutEnabled: false }), null);
});

test('all shared arrow markers export inside text to a reloadable PDF', async () => {
  const App = await setup();
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  let exportedLines = 0;
  const exportLine = App.exportLine;
  App.exportLine = (...args) => { exportedLines++; return exportLine(...args); };
  for (const marker of App.LINE_MARKER_OPTIONS) {
    const page = pdf.addPage([600, 800]);
    await App.exportText(page, { ...text(), rotation: 35, calloutMarker: marker.value }, 800, async () => font);
  }
  const loaded = await PDFDocument.load(await pdf.save());
  assert.equal(exportedLines, 6);
  assert.equal(loaded.getPageCount(), 6);
  for (const page of loaded.getPages()) assert.ok(page.node.Contents());
});

async function loadFeature(App, path, document = {}) {
  new Function('window', 'document', await readFile(new URL('../public/editor/js/' + path, import.meta.url), 'utf8'))({ PDFStudio: App }, document);
}

test('Ctrl dragging a text arrow creates one branch and leaves the original tip unchanged', async () => {
  const App = await setup(), ann = text();
  const originalLine = App.getTextCalloutLine(ann);
  App.getCurrentPage = () => ({ annotations: [ann] });
  App.screenToPdfPoint = event => ({ x: event.clientX, y: event.clientY });
  App.renderOverlay = () => {};
  ann.id = 'text';
  App.state.drag = { type: 'textCallout', id: 'text', branchIndex: -1, originalTip: { x: originalLine.x2, y: originalLine.y2 }, startX: originalLine.x2, startY: originalLine.y2 };
  // Ctrl can be pressed after the drag has already begun.
  App.updateTextCalloutDrag({ clientX: 410, clientY: 140, ctrlKey: false });
  App.updateTextCalloutDrag({ clientX: 420, clientY: 150, ctrlKey: true });
  App.updateTextCalloutDrag({ clientX: 450, clientY: 180, ctrlKey: true });
  const lines = App.getTextCalloutLines(ann);
  assert.equal(lines.length, 2);
  assert.deepEqual([lines[0].x2, lines[0].y2], [400, 120]);
  assert.deepEqual([lines[1].x2, lines[1].y2], [450, 180]);
  assert.equal(JSON.parse(JSON.stringify(ann)).calloutBranches.length, 1);
});

test('Ctrl endpoint dragging forks a normal arrow once and preserves the original', async () => {
  const App = await setup();
  await loadFeature(App, 'annotations/06_annotations_move_resize.js');
  const ann = { id: 'original', type: 'arrow', x1: 10, y1: 20, x2: 100, y2: 20, markerScale: 2 };
  const page = { annotations: [ann] };
  App.getCurrentPage = () => page; App.uid = () => 'fork'; App.queueRenderOverlay = () => {};
  App.state.zoom = 1;
  App.state.drag = { type: 'resize', id: ann.id, mode: 'end', startX: 100, startY: 20, original: { ...ann } };
  App.handleDragMove({ clientX: 110, clientY: 30 });
  App.handleDragMove({ clientX: 130, clientY: 50, ctrlKey: true });
  App.handleDragMove({ clientX: 140, clientY: 70, ctrlKey: true });
  assert.equal(page.annotations.length, 2);
  assert.deepEqual([ann.x1, ann.y1, ann.x2, ann.y2], [10, 20, 100, 20]);
  assert.deepEqual([page.annotations[1].x1, page.annotations[1].y1, page.annotations[1].x2, page.annotations[1].y2], [10, 20, 140, 70]);
  assert.equal(page.annotations[1].markerScale, 2);
});

test('arrowhead dimensions scale without moving tips or changing stroke thickness', async () => {
  const App = await setup();
  const paths = [];
  App.drawExportClosedPath = (page, points) => paths.push(points);
  const color = { r: 0, g: 0, b: 0 };
  App.drawExportLineMarker({}, 'arrow-filled', { x: 100, y: 100 }, 0, 2, color, { markerScale: .5 });
  App.drawExportLineMarker({}, 'arrow-filled', { x: 100, y: 100 }, 0, 2, color, { markerScale: 2 });
  const height = points => Math.abs(points[1].y - points[2].y);
  assert.ok(Math.abs(height(paths[1]) / height(paths[0]) - 4) < 1e-8);
  assert.deepEqual(paths[0][0], paths[1][0]);
  assert.equal(App.getTextCalloutLine({ ...text(), calloutMarkerScale: 2 }).markerScale, 2);
});

test('palette contains 5 by 7 unique colors and keeps only seven distinct extra recents', async () => {
  const App = {};
  await loadFeature(App, 'ui/15_color_palette.js');
  assert.equal(App.COLOR_PALETTE_ROWS.length, 5);
  assert.ok(App.COLOR_PALETTE_ROWS.every(row => row.length === 7));
  assert.equal(new Set(App.COLOR_PALETTE_ROWS.flat()).size, 35);
  const recent = App.normalizeRecentColors(['#ABCDEF', '#abcdef', '#ffffff', 'invalid', ...Array.from({ length: 10 }, (_, n) => '#12345' + n)]);
  assert.equal(recent.length, 7);
  assert.equal(recent[0], '#abcdef');
  assert.ok(!recent.includes('#ffffff'));
  assert.deepEqual(App.normalizeRecentColors(null), []);
});

test('select all uses all selectable native objects and ignores stale page changes', async () => {
  const App = { state: { tool: 'pdf-object' } };
  await loadFeature(App, 'pdf/08_pdf_native_objects_ui.js');
  const page = {}; let current = page; let selected = null;
  App.getCurrentPage = () => current;
  App.prepareNativePdfObjectsForPage = async () => true;
  App.getNativePdfObjectSpatialIndex = () => ({ byId: new Map([['text', {}], ['image', {}], ['vector', {}]]) });
  App.setNativePdfObjectSelection = ids => (selected = ids);
  await App.selectAllNativePdfObjects();
  assert.deepEqual(selected, ['text', 'image', 'vector']);
  selected = null;
  App.prepareNativePdfObjectsForPage = async () => { current = {}; };
  await App.selectAllNativePdfObjects();
  assert.equal(selected, null);
});

test('Ctrl+A is handled only by native object mode outside text fields and dialogs', async () => {
  const document = { activeElement: null };
  const App = { state: { tool: 'pdf-object' }, els: { settingsPanel: { classList: { contains: () => true } } } };
  await loadFeature(App, 'events/02_keyboard_events.js', document);
  let selected = 0, prevented = 0, modal = false;
  App.selectAllNativePdfObjects = async () => { selected++; };
  App.isModalDialogActive = () => modal;
  // End unrelated shortcut routing after the Ctrl+A branch.
  App.handleConfiguredShortcut = () => true;
  const event = { key: 'a', ctrlKey: true, preventDefault: () => { prevented++; } };
  await App.onWindowKeyDown(event);
  assert.equal(selected, 1); assert.equal(prevented, 1);
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
    document.activeElement = { tagName }; await App.onWindowKeyDown(event);
  }
  document.activeElement = { isContentEditable: true }; await App.onWindowKeyDown(event);
  document.activeElement = null; modal = true; await App.onWindowKeyDown(event);
  modal = false; App.state.tool = 'select'; await App.onWindowKeyDown(event);
  assert.equal(selected, 1); assert.equal(prevented, 1);
});

test('moving rotated text keeps every arrow tip fixed through dragging, guides and keyboard nudges', async () => {
  const App = await setup();
  await loadFeature(App, 'annotations/06_annotations_move_resize.js');
  const ann = { ...text(), rotation: 28, calloutBranches: [{ calloutTipU: -.6, calloutTipV: 2 }] };
  const original = App.cloneAnnotationForDrag(ann);
  const tips = App.getTextCalloutLines(ann).map(line => [line.x2, line.y2]);
  const checkTips = () => App.getTextCalloutLines(ann).forEach((line, i) => {
    assert.ok(Math.abs(line.x2 - tips[i][0]) < 1e-8);
    assert.ok(Math.abs(line.y2 - tips[i][1]) < 1e-8);
  });
  App.moveAnnotation(ann, original, 75, -30); checkTips();
  App.moveAnnotation(ann, original, -45, 20); checkTips();
  App.offsetAnnotationForSmartGuide(ann, 8, -2); checkTips();
  App.getCurrentPage = () => ({ annotations: [ann] });
  App.selectedAnnotations = () => [ann];
  await App.nudgeSelectedAnnotations('ArrowRight', 10); checkTips();
  assert.deepEqual(App.getTextCalloutLines(original).map(line => [line.x2, line.y2]), tips);
});

test('resizing and rotating a text box keep every callout tip fixed', async () => {
  const App = await setup();
  await loadFeature(App, 'annotations/06_annotations_move_resize.js');
  await loadFeature(App, 'annotations/11_annotations_rotation.js');
  const ann = { ...text(), rotation: 28, calloutBranches: [{ calloutTipU: -.6, calloutTipV: 2 }] };
  const fixedTips = App.getTextCalloutLines(ann).map(line => [line.x2, line.y2]);
  const checkTips = () => App.getTextCalloutLines(ann).forEach((line, index) => {
    assert.ok(Math.abs(line.x2 - fixedTips[index][0]) < 1e-8);
    assert.ok(Math.abs(line.y2 - fixedTips[index][1]) < 1e-8);
  });

  let original = App.cloneAnnotationForDrag(ann);
  App.resizeAnnotation(ann, original, 'se', 90, 55); checkTips();

  original = App.cloneAnnotationForDrag(ann);
  App.scaleAnnotationToBounds(ann, original, { x: ann.x, y: ann.y, w: ann.w, h: ann.h }, { x: 40, y: 70, w: 360, h: 130 });
  checkTips();

  App.els = { rotationInput: { value: 83 } };
  App.applyRotationProp(ann); checkTips();

  original = App.cloneAnnotationForDrag(ann);
  App.getAnnotationBox = item => item;
  App.rotateAnnotationAroundCenter(ann, original, { x: 250, y: 300 }, -37); checkTips();
});

test('text callout endpoint handle uses the selection handle color token', async () => {
  const css = await readFile(new URL('../public/editor/style.css', import.meta.url), 'utf8');
  const rule = css.match(/\.text-callout-handle\s*\{([^}]+)\}/)?.[1] || '';
  assert.match(rule, /background:\s*var\(--handle-color\)/);
  assert.doesNotMatch(rule, /background:\s*#fff/);
});

test('text alignment keeps callout tips fixed', async () => {
  const App = await setup();
  await loadFeature(App, 'annotations/12_annotations_alignment.js');
  const ann = text();
  const before = App.getTextCalloutLine(ann);
  App.getCurrentPage = () => ({}); App.selectedAnnotation = () => ann;
  App.isAnnotationLocked = () => false; App.getVisibleRect = () => ({ x: 0, y: 0, w: 600, h: 800 });
  App.pushHistory = App.markPageDirty = App.renderOverlay = App.renderThumbs = App.setStatus = () => {};
  await App.alignSelectedTextToPage('right');
  assert.equal(ann.x, 400);
  const after = App.getTextCalloutLine(ann);
  assert.deepEqual([after.x2, after.y2], [before.x2, before.y2]);
});

test('callout controls belong to the text options and use the icon-only marker picker', async () => {
  const html = await readFile(new URL('../public/editor/index.html', import.meta.url), 'utf8');
  const textSection = html.slice(html.indexOf('data-inspector-section="text"'), html.indexOf('data-inspector-section="shape"'));
  assert.ok(textSection.includes('id="textCalloutBlock"'));
  assert.ok(textSection.includes('id="textBgEnabled"') && textSection.includes('id="textBorderEnabled"'));
  assert.ok(!html.includes('data-inspector-section="text-callout"'));
  assert.ok(!html.includes('<h3>Freccia del testo</h3>'));
  const picker = await readFile(new URL('../public/editor/js/annotations/18_inspector_graphic_pickers.js', import.meta.url), 'utf8');
  assert.ok(picker.includes('App.els?.textCalloutPreview, "Punta freccia", "end", true'));
  assert.ok(picker.includes('config.iconsOnly ? ""'));
});

test('new text starts editing before thumbnails render and selects its complete value', async () => {
  const order = [];
  const App = {
    state: {},
    els: {
      textValue: { value: 'Testo nuovo' }, fontFamily: { value: 'Helvetica' }, fontSize: { value: '24' },
      textColor: { value: '#111111' }, fontStyle: { value: 'regular' }, textAlign: { value: 'left' },
      overlay: { querySelector: () => ({}) }
    },
    pushHistory: () => {}, uid: () => 'new-text', getDocumentTextFont: () => 'Helvetica',
    getInspectorTextStyleValue: () => 'regular', percentToOpacity: () => 1,
    normalizeTextAnnotationBox: ann => { ann.h = 32; }, markPageDirty: () => {},
    switchToSelectKeepSelection: () => {}, renderOverlay: () => {}, setStatus: () => {},
    activateTextEdit: (_node, _id, options) => order.push(['edit', options]),
    renderThumbs: async () => { order.push(['thumbs']); }
  };
  await loadFeature(App, 'annotations/04_annotations_tools.js');
  App.switchToSelectKeepSelection = () => {};
  const page = { annotations: [] };
  await App.insertTextAt(page, { x: 10, y: 20 });
  assert.equal(page.annotations[0].text, 'Testo nuovo');
  assert.deepEqual(order, [['edit', { selectAll: true }], ['thumbs']]);
});

test('Enter inserts a real newline and immediately grows the editable text box', async () => {
  const listeners = {};
  const children = [{ nodeType: 3, nodeName: "#text", nodeValue: "Prima" }];
  const range = {
    deleteContents: () => {},
    insertNode: child => { children.push(child); },
    setStartAfter: () => {}, collapse: () => {}, selectNodeContents: () => {}
  };
  const selection = { rangeCount: 1, getRangeAt: () => range, removeAllRanges: () => {}, addRange: () => {} };
  const document = { createRange: () => range, createElement: name => ({ nodeType: 1, nodeName: name.toUpperCase(), childNodes: [] }) };
  const App = {
    state: { zoom: 2 }, els: { textValue: { value: '', style: {}, scrollHeight: 38 } },
    getCurrentPage: () => ({ annotations: [ann] }), pushHistory: () => {},
    getTextBoxMetrics: item => ({ minH: String(item.text || '').split('\n').length * 30 }),
    getTextCalloutLines: () => [], autoResizeInspectorTextArea: () => {}
  };
  const ann = { id: 'text', type: 'text', text: 'Prima', h: 30 };
  const node = {
    isContentEditable: false, contentEditable: 'false', textContent: 'Prima', childNodes: children, scrollHeight: 30,
    style: {}, classList: { add: () => {} }, focus: () => {},
    addEventListener: (type, handler) => { listeners[type] = handler; }
  };
  const source = await readFile(new URL('../public/editor/js/annotations/05_annotations_text_edit.js', import.meta.url), 'utf8');
  new Function('window', 'document', source)({ PDFStudio: App, getSelection: () => selection }, document);
  App.activateTextEdit(node, ann.id, { selectAll: true });
  let prevented = false;
  listeners.keydown({ key: 'Enter', ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(ann.text, 'Prima\n');
  assert.equal(ann.h, 60);
  assert.equal(node.style.height, '120px');
});

test('editable text background stays below selection outlines and every handle', async () => {
  const css = await readFile(new URL('../public/editor/style.css', import.meta.url), 'utf8');
  assert.match(css, /#overlay \.ann-text\.editing\s*\{\s*z-index:\s*33\s*!important;/);
  assert.match(css, /\.text-selection-box\s*\{[^}]*z-index:\s*34;/s);
  assert.match(css, /\.object-handle\s*\{\s*z-index:\s*36;/);
  assert.match(css, /\.text-callout-handle\s*\{[^}]*z-index:\s*38;/s);
});
