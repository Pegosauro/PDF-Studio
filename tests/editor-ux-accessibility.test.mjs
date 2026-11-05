import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const source = name => readFile(new URL(`../public/editor/js/${name}.js`, import.meta.url), 'utf8');

async function modalFixture() {
  const listeners = new Map(), App = {};
  const document = { addEventListener(type, fn) { (listeners.get(type) || listeners.set(type, []).get(type)).push(fn); }, removeEventListener(type, fn) { listeners.set(type, (listeners.get(type) || []).filter(x => x !== fn)); } };
  const control = () => ({ tabIndex: 0, isConnected: true, focus() { document.activeElement = this; }, getClientRects: () => [1], closest: () => null });
  const opener = control(), first = control(), hidden = control(), disabled = control(), last = control();
  hidden.getClientRects = () => []; disabled.disabled = true;
  const panel = control(), background = { inert: false }, alreadyInert = { inert: true };
  const dialog = { isConnected: true, contains: node => [first, hidden, disabled, last, panel].includes(node), querySelector: selector => selector === '[role="dialog"]' ? panel : first, querySelectorAll: () => [first, hidden, disabled, last] };
  document.activeElement = opener; document.body = { children: [background, alreadyInert, dialog] };
  vm.runInNewContext(await source('ui/09_custom_dialogs'), { window: { PDFStudio: App }, document });
  const event = (key, shiftKey = false) => ({ key, shiftKey, preventDefault() { this.prevented = true; }, stopImmediatePropagation() {} });
  const send = (type, e) => { for (const fn of listeners.get(type) || []) fn(e); return e; };
  return { App, document, opener, first, last, background, alreadyInert, dialog, listeners, event, send };
}

test('modal focus wraps in both directions and skips hidden or disabled controls', async () => {
  const f = await modalFixture(); const release = f.App.trapDialogFocus(f.dialog, '#first');
  assert.equal(f.document.activeElement, f.first); assert.equal(f.background.inert, true);
  assert.equal(f.App.getFocusableControls(f.dialog).length, 2);
  f.last.focus(); assert.equal(f.send('keydown', f.event('Tab')).prevented, true); assert.equal(f.document.activeElement, f.first);
  f.send('keydown', f.event('Tab', true)); assert.equal(f.document.activeElement, f.last);
  f.first.focus(); assert.equal(f.send('keydown', f.event('Tab')).prevented, undefined, 'normal intermediate tabs retain browser behavior');
  release(); assert.equal(f.document.activeElement, f.opener); assert.equal(f.background.inert, false); assert.equal(f.alreadyInert.inert, true);
  assert.equal(f.listeners.get('keydown').length, 0); assert.equal(f.listeners.get('focusin').length, 0);
  release(); assert.equal(f.background.inert, false, 'cleanup is safe to call twice');
});

test('focus cannot leak to the background and detached launchers are not refocused', async () => {
  const f = await modalFixture(); const release = f.App.trapDialogFocus(f.dialog, '#first');
  f.document.activeElement = f.opener; f.send('focusin', { target: f.opener }); assert.equal(f.document.activeElement, f.first);
  f.opener.isConnected = false; release(); assert.equal(f.document.activeElement, f.first);
});

test('nested modal cleanup restores the underlying modal before the app', async () => {
  const f = await modalFixture(); const releaseOuter = f.App.trapDialogFocus(f.dialog, '#first');
  const inner = { ...f.dialog, contains: node => node === f.last };
  f.document.body.children.push(inner); const releaseInner = f.App.trapDialogFocus(inner, '#first');
  assert.equal(f.dialog.inert, true); releaseInner(); assert.equal(f.dialog.inert, undefined); assert.equal(f.background.inert, true);
  releaseOuter(); assert.equal(f.background.inert, false);
});

test('highlight percentages create and edit decimal opacity without changing saved format', async () => {
  const App = { els: { highlightOpacity: { value: '34' }, highlightColor: { value: '#ffd400' } }, uid: () => 'highlight' };
  const context = vm.createContext({ window: { PDFStudio: App } });
  for (const name of ['core/03_utils_base','pdf/05_pdf_text_layer','annotations/05_annotations_text_edit']) vm.runInContext(await source(name), context);
  const ann = App.createHighlightAnnotation({ x: 0, y: 0, w: 100, h: 10 });
  assert.equal(ann.opacity, .34);
  App.els.highlightOpacity.value = '55'; App.applyHighlightProps(ann); assert.equal(ann.opacity, .55);
  for (const [value, expected] of [['5',.05],['80',.8],['100',.8],['',.34],['invalid',.34]]) {
    App.els.highlightOpacity.value = value; assert.equal(App.getHighlightOpacity(), expected);
  }
  assert.equal(App.opacityToPercent(JSON.parse('{"opacity":0.34}').opacity), 34);
  vm.runInContext(await source('annotations/00_annotations_state'), context);
  App.els.highlightOpacityRange = { value: '' };
  App.loadAnnotationProps(JSON.parse('{"type":"highlight","opacity":0.34}'));
  assert.equal(App.els.highlightOpacity.value, 34);
  assert.equal(App.els.highlightOpacityRange.value, 34);
  App.els.highlightOpacity.value = '55'; App.applyHighlightProps(ann);
  App.loadAnnotationProps(JSON.parse(JSON.stringify(ann)));
  assert.equal(App.els.highlightOpacity.value, 55, 'new annotations retain the same percentage after reload');
});

test('highlight slider uses its bounds and stays synchronized with the numeric field', async () => {
  const App = { clamp: (v,a,b) => Math.max(a, Math.min(b,v)) };
  vm.runInNewContext(await source('annotations/05_annotations_text_edit'), { window: { PDFStudio: App } });
  const input = { min: '5', max: '80', value: '99' }, range = { value: '34' };
  App.syncOpacityControlPair(input, range, input); assert.equal(input.value, 80); assert.equal(range.value, 80);
  range.value = 23; App.syncOpacityControlPair(range, range, input); assert.equal(input.value, 23);
});

test('touch hints describe taps and do not require mouse-only gestures', async () => {
  const App = { isMobileWorkspace: () => true };
  vm.runInNewContext(await source('ui/05_inspector_visibility'), { window: { PDFStudio: App } });
  assert.match(App.getToolDisplayInfo('rect').hint, /Tocca/);
  assert.match(App.getToolDisplayInfo('highlight').hint, /barra inferiore/);
  App.isMobileWorkspace = () => false;
  assert.match(App.getToolDisplayInfo('rect').hint, /click/);
});

test('context routes use the selected page and bookmark, and place the menu at its launcher', async () => {
  const calls = [], classes = { contains: () => false };
  const menus = new Map(['pageContextMenu','outlineContextMenu'].map(id => [id,{ classList: classes, setAttribute() {}, querySelectorAll: () => [] }]));
  const App = { state: { selectedPageIndex: 3, outlineContextItemId: 'bookmark' }, hideAllContextMenus() {},
    getFocusableControls: () => [], showPageContextMenu: async (event,index) => calls.push(['page',index,event.clientX,event.clientY]),
    findBookmarkNode: id => ({ node: { id } }), showOutlineContextMenu: (_event,node) => calls.push(['outline',node.id]) };
  vm.runInNewContext(await source('ui/17_accessible_actions'), { window: { PDFStudio: App }, document: { getElementById: id => menus.get(id) } });
  const anchor = { getBoundingClientRect: () => ({ left: 12, bottom: 42 }) };
  await App.openAccessibleContext('page', anchor); await App.openAccessibleContext('outline', anchor);
  assert.deepEqual(calls,[['page',3,12,46],['outline','bookmark']]);
});
