import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile, access } from 'node:fs/promises';
import postcss from 'postcss';

const read = path => readFile(new URL(`../public/editor/${path}`, import.meta.url), 'utf8');
class Node {
  constructor(parent = null, selector = '') { this.parent = parent; this.selector = selector; this.listeners = {}; this.style = {}; this.isConnected = true; this.scrollLeft = 120; this.scrollTop = 160; this.offsetLeft = 12; this.offsetTop = 12; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  contains(node) { return node === this || !!node?.parent && this.contains(node.parent); }
  closest(query) { return this.selector && query.split(',').some(x => x.trim() === this.selector) ? this : this.parent?.closest(query) || null; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 375, height: 500 }; }
  dispatchEvent(event) { event.target ||= this; for (const fn of this.listeners[event.type] || []) fn(event); if (event.bubbles && !event.stopped) this.parent?.dispatchEvent(event); return true; }
}
class Mouse {
  constructor(type, init = {}) { Object.assign(this, { type, button: 0, isTrusted: false }, init); }
  preventDefault() { this.prevented = true; }
  stopPropagation() { this.stopped = true; }
  stopImmediatePropagation() { this.stopped = true; }
}
async function setup({ mobile = true, pan = false, tool = 'select' } = {}) {
  const document = new Node(), window = new Node();
  const wrap = new Node(document, '#stageWrap'), stage = new Node(wrap), node = new Node(stage);
  const media = new Node();
  let hit = null, finished = 0, renders = 0;
  const events = [];
  const App = {
    mobile: { pan, multi: false, media }, els: { stageWrap: wrap, stage }, state: { tool, zoom: 1, drag: null },
    isMobileWorkspace: () => mobile, ZOOM_MIN: .2, ZOOM_MAX: 10, clamp: (v, a, b) => Math.min(b, Math.max(a, v)),
    screenToPdfPoint: p => ({ x: p.clientX, y: p.clientY }),
    getVisibleRect: () => ({ x: 0, y: 0 }),
    findAnnotationAtPoint: () => hit,
    startMoveAnnotationFromHitTest: (event, ann) => { App.state.drag = { type: 'move', id: ann.id }; events.push(['text', event.shiftKey]); },
    onDocumentMouseUp: () => { finished++; App.state.drag = null; },
    renderCurrentPage: async () => { renders++; },
  };
  document.elementFromPoint = () => node;
  for (const type of ['mousedown', 'mousemove', 'click', 'dblclick', 'contextmenu']) node.addEventListener(type, e => events.push([type, e.shiftKey, e.clientX]));
  window.PDFStudio = App;
  const timers = new Map(); let timerId = 0;
  vm.runInNewContext(await read('js/events/05_touch_events.js'), { window, document, MouseEvent: Mouse, setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id), console });
  App.bindTouchEvents();
  const pointer = async (type, x = 100, y = 100, id = 1, target = node, pointerType = 'touch') => {
    const event = new Mouse(type, { target, pointerId: id, pointerType, clientX: x, clientY: y });
    for (const fn of document.listeners[type] || []) await fn(event);
    return event;
  };
  return { App, document, node, wrap, stage, pointer, events, media, timers, setHit: value => { hit = value; }, counts: () => ({ finished, renders }) };
}

test('one-finger navigation pans without editing or adding an annotation', async () => {
  const f = await setup({ pan: true });
  await f.pointer('pointerdown', 100, 100); await f.pointer('pointermove', 80, 70); await f.pointer('pointerup', 80, 70);
  assert.equal(f.wrap.scrollLeft, 140); assert.equal(f.wrap.scrollTop, 190);
  assert.equal(f.events.length, 0); assert.equal(f.counts().finished, 0);
});
test('touch editing forwards drag coordinates and additive selection to existing operations', async () => {
  const f = await setup(); f.App.mobile.multi = true;
  await f.pointer('pointerdown'); await f.pointer('pointermove', 140, 160); await f.pointer('pointerup', 140, 160);
  assert.deepEqual(f.events.map(x => x[0]), ['mousedown', 'mousemove']);
  assert.equal(f.events[0][1], true); assert.equal(f.events[1][2], 140); assert.equal(f.counts().finished, 1);
});
test('text touch uses the text hit-test move path and double tap reaches the text editor', async () => {
  const f = await setup(); f.setHit({ id: 'text-1', type: 'text' });
  await f.pointer('pointerdown'); await f.pointer('pointerup');
  await f.pointer('pointerdown'); await f.pointer('pointerup');
  assert.equal(f.events.filter(x => x[0] === 'text').length, 2);
  assert.equal(f.events.filter(x => x[0] === 'dblclick').length, 1);
});
test('two-finger zoom renders once on release and restores the temporary page transform', async () => {
  const f = await setup({ pan: true }); f.stage.style.transform = ''; f.stage.style.transformOrigin = '';
  await f.pointer('pointerdown', 100, 100, 1); await f.pointer('pointerdown', 200, 100, 2);
  await f.pointer('pointermove', 300, 100, 2); assert.match(f.stage.style.transform, /scale\(2\)/);
  await f.pointer('pointerup', 300, 100, 2);
  assert.equal(f.App.state.zoom, 2); assert.equal(f.counts().renders, 1);
  assert.ok(Number.isFinite(f.wrap.scrollLeft)); assert.ok(Number.isFinite(f.wrap.scrollTop));
  assert.equal(f.stage.style.transform, ''); assert.equal(f.stage.style.transformOrigin, '');
});
test('pointer cancellation finishes an edit without inserting an object or replaying a click', async () => {
  const f = await setup({ tool: 'freehand' });
  await f.pointer('pointerdown'); await f.pointer('pointercancel');
  assert.equal(f.counts().finished, 1); assert.equal(f.events.filter(x => x[0] === 'click').length, 0);
});
test('desktop touch and mouse input stay outside the mobile adapter', async () => {
  const f = await setup({ mobile: false });
  const event = await f.pointer('pointerdown'); await f.pointer('pointermove', 10, 10); await f.pointer('pointerup');
  assert.equal(event.prevented, undefined); assert.equal(f.events.length, 0); assert.equal(f.wrap.scrollLeft, 120);
  const mobile = await setup(); await mobile.pointer('pointerdown', 100, 100, 1, mobile.node, 'mouse');
  assert.equal(mobile.events.length, 0);
});
test('native PDF text and editable fields remain available to the phone selection and keyboard', async () => {
  const f = await setup(); f.node.selector = '.pdf-text-layer span';
  const event = await f.pointer('pointerdown'); assert.equal(event.prevented, undefined); assert.equal(f.events.length, 0);
  f.node.selector = 'textarea'; const input = await f.pointer('pointerdown'); assert.equal(input.prevented, undefined);
});
test('hold opens contextual actions and consumes the release', async () => {
  const f = await setup({ pan: true }); await f.pointer('pointerdown');
  for (const fn of [...f.timers.values()]) fn();
  await f.pointer('pointerup'); assert.equal(f.events.filter(x => x[0] === 'contextmenu').length, 1);
  assert.equal(f.events.filter(x => x[0] === 'click').length, 0);
});
test('mobile preview is bounded at 1000% while export engines stay separate', async () => {
  const App = {}; vm.runInNewContext(await read('js/ui/16_mobile_workspace.js'), { window: { PDFStudio: App } });
  for (const [w, h, z] of [[600, 800, 10], [10000, 6000, 4], [300, 300, .5]]) {
    const q = App.getMobilePreviewQuality(2, w, h, z);
    assert.ok(w * z * q <= 4096 + .01); assert.ok(h * z * q <= 4096 + .01);
    assert.ok(w * h * z * z * q * q <= 6000000 + .01);
  }
  assert.equal(App.getMobilePreviewQuality(1, 600, 800, .4), 1);
});
test('all mobile layout overrides are confined to phone media queries and offline assets exist', async () => {
  const css = postcss.parse(await read('mobile.css'));
  for (const rule of css.nodes) {
    if (rule.type === 'comment') continue;
    if (rule.type === 'rule') { assert.equal(rule.selector, '.mobile-only'); assert.equal(rule.first.value, 'none'); }
    else { assert.equal(rule.name, 'media'); assert.match(rule.params, /max-width: 767px/); }
  }
  const html = await read('index.html');
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (/^(?:https?:|#)/.test(match[1]) || match[1].startsWith('icons/tools/')) continue;
    await access(new URL(`../public/editor/${match[1]}`, import.meta.url));
  }
});
