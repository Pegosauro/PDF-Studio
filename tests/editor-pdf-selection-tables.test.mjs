import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import pdf from "../public/editor/vendor/pdf.min.js";

const read = file => readFile(new URL("../public/editor/js/pdf/" + file + ".js", import.meta.url), "utf8");

async function tablesEngine() {
  const app = {};
  vm.runInNewContext(await read("05b_pdf_tables"), { window: { PDFStudio: app } });
  return app;
}

function example() {
  const { OPS } = pdf;
  const list = { fnArray: [], argsArray: [] };
  const emit = (op, args = null) => { list.fnArray.push(op); list.argsArray.push(args); };
  function rule(x, y, w, h) {
    emit(OPS.save);
    emit(OPS.transform, [1, 0, 0, 1, x, y]);
    emit(OPS.constructPath, [[OPS.moveTo, OPS.lineTo], [0, 0, w, h]]);
    emit(OPS.stroke);
    emit(OPS.restore);
  }
  for (const y of [0, 40, 100]) rule(0, y, 300, 0);
  rule(100, 70, 200, 0);
  for (const x of [100, 200]) {
    rule(x, 0, 0, 39.7);
    rule(x, 40.3, 0, 59.7);
  }
  const items = [];
  function text(str, x, y, fontName = "normal") {
    items.push({ str, width: 30, transform: [9, 0, 0, 9, x, y], fontName });
  }
  for (const [i, title] of ["Tipo", "Larghezza", "Verso"].entries()) {
    text(title, 10 + i * 100, 15);
    text(["Type", "Width", "Direction"][i], 10 + i * 100, 27, "secondary");
  }
  text("Gruppo", 15, 68);
  text("Gruppo", 15, 79, "secondary");
  text("A ≤ 200", 120, 58);
  text("→", 220, 58);
  text("200 < A ≤ 250", 120, 86);
  text("↑", 220, 86);
  text("footer", 15, 135);
  return [{ items }, list, pdf, { transform: [1, 0, 0, 1, 0, 0] }];
}

test("vertical merges, two header styles, repeated names and partial Excel ranges", async () => {
  const app = await tablesEngine();
  const [table] = app.detectPdfTables(...example());
  assert.equal(table.rows.length, 3);
  assert.equal(table.twoStyles, true);
  const values = app.pdfTableValues(table, { heading: "primary" });
  assert.equal(values[0].join("|"), "Tipo|Larghezza|Verso");
  assert.equal(values[1][0], "Gruppo");
  assert.equal(values[2][0], "Gruppo");
  assert.equal(app.pdfTableValues(table, { repeat: false })[2][0], "");
  assert.equal(app.pdfTableValues(table, { heading: "secondary" })[0][1], "Width");
  assert.equal(app.pdfTableTSV(values, { top: 1, left: 1, bottom: 2, right: 2 }),
    "A ≤ 200\t→\r\n200 < A ≤ 250\t↑");
});

test("plain prose and pages without text do not produce a grid", async () => {
  const app = await tablesEngine();
  const [text, list, lib, viewport] = example();
  assert.equal(app.detectPdfTables(text, { fnArray: [], argsArray: [] }, lib, viewport).length, 0);
  assert.equal(app.detectPdfTables({ items: [] }, list, lib, viewport).length, 0);
});

test("Excel paste preserves blank cells and signed numbers while escaping formulas", async () => {
  const app = await tablesEngine();
  assert.equal(app.pdfTableTSV([["=1+2", "", "-12", "two\nlines", "→"]],
    { top: 0, bottom: 0, left: 0, right: 4 }), "'=1+2\t\t-12\ttwo lines\t→");
});

test("a wrapped bullet list only paints text, retains breaks and copies partial words", async () => {
  const children = [], events = {}, paths = [];
  const content = { childNodes: children, contains: () => true };
  const layer = {
    addEventListener() {}, contains: () => true, classList: { toggle() {} },
    querySelector: name => name === ".pdf-text-layer-content" ? content : null,
    getBoundingClientRect: () => ({ left: 0, top: 0 }), append() {}
  };
  function add(text, x, y) {
    const rect = { left: x, right: x + text.length * 5, top: y, bottom: y + 8 };
    const span = { nodeName: text ? "SPAN" : "BR", parentNode: content, getBoundingClientRect: () => rect };
    if (text) span.firstChild = { nodeType: 3, data: text, length: text.length, parentNode: span };
    if (children.length) children.at(-1).nextSibling = span;
    children.push(span);
  }
  add("Prima", 200, 10);
  add("", 0, 0); add("·", 190, 19); add(" ", 192, 19); add("Seconda", 200, 19);
  add("", 0, 0); add("continua", 200, 28);
  const range = {
    commonAncestorContainer: content, startContainer: children[0].firstChild,
    startOffset: 2, endContainer: children.at(-1).firstChild, endOffset: 4
  };
  const selection = { rangeCount: 1, isCollapsed: false, getRangeAt: () => range };
  const document = {
    addEventListener(name, fn) { events[name] = fn; },
    createElementNS: () => ({ classList: { add() {} }, append() {}, setAttribute(k, v) { if (k === "d") paths.push(v); } }),
    createRange() {
      let box, start, end;
      return {
        setStart(node, i) { box = node.parentNode.getBoundingClientRect(); start = i; },
        setEnd(node, i) { end = i; },
        getClientRects() { return [{ top: box.top - 2, bottom: box.bottom + 2, left: box.left + start * 5, right: box.left + end * 5 }]; }
      };
    }
  };
  const app = { state: { tool: "select" }, els: { pdfTextLayer: layer } };
  vm.runInNewContext(await read("05_pdf_text_layer"), {
    window: { PDFStudio: app, getSelection: () => selection }, document, requestAnimationFrame: fn => fn()
  });
  app.bindPdfTextLayerEvents();
  events.selectionchange();
  assert.equal(paths[0], "M210 10h15v8H210ZM190 19h5v8H190ZM200 19h35v8H200ZM200 28h20v8H200Z");
  let copy = "";
  events.copy({ clipboardData: { setData(type, data) { copy = data; } }, preventDefault() {} });
  assert.equal(copy, "ima\n· Seconda\ncont");
});
