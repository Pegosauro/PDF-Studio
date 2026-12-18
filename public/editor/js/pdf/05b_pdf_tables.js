/* Table extraction uses the rendered page's text and painted PDF rules.
   Positions stay in page units, independent of display zoom. */
(function (App) {
  function rulesFromPage(list, pdf, viewport) {
    const { OPS, Util } = pdf;
    const horizontal = [], vertical = [], stack = [];
    let matrix = viewport.transform, pending = [];
    const point = (x, y) => Util.applyTransform([x, y], matrix);
    function edge(a, b) {
      if (!a || !b) return;
      const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
      if (dx > 4 && dy < .5) pending.push([horizontal, a[1], Math.min(a[0], b[0]), Math.max(a[0], b[0])]);
      if (dy > 4 && dx < .5) pending.push([vertical, a[0], Math.min(a[1], b[1]), Math.max(a[1], b[1])]);
    }
    const strokes = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke,
      OPS.closeFillStroke, OPS.closeEOFillStroke]);
    for (let i = 0; i < list.fnArray.length; i++) {
      const op = list.fnArray[i], args = list.argsArray[i];
      if (op === OPS.save) stack.push(matrix);
      else if (op === OPS.transform) matrix = Util.transform(matrix, args);
      else if (op === OPS.paintFormXObjectBegin) {
        stack.push(matrix);
        if (args[0]) matrix = Util.transform(matrix, args[0]);
      } else if (op === OPS.restore || op === OPS.paintFormXObjectEnd) {
        matrix = stack.pop() || viewport.transform;
      } else if (op === OPS.constructPath) {
        const [commands, values] = args;
        let j = 0, current, start;
        for (const command of commands) {
          if (command === OPS.rectangle) {
            const x = values[j++], y = values[j++], w = values[j++], h = values[j++];
            const corners = [point(x, y), point(x + w, y), point(x + w, y + h), point(x, y + h)];
            for (let k = 0; k < 4; k++) edge(corners[k], corners[(k + 1) % 4]);
            current = start = corners[0];
          } else if (command === OPS.closePath) {
            edge(current, start);
            current = start;
          } else {
            if (command === OPS.curveTo) j += 4;
            if (command === OPS.curveTo2 || command === OPS.curveTo3) j += 2;
            const next = point(values[j++], values[j++]);
            if (command === OPS.lineTo) edge(current, next);
            if (command === OPS.moveTo) start = next;
            current = next;
          }
        }
      } else if (strokes.has(op) || op === OPS.fill || op === OPS.eoFill || op === OPS.endPath) {
        if (strokes.has(op)) {
          for (const [axis, at, from, to] of pending) axis.push({ at, from, to });
        }
        pending = [];
      }
    }
    return { horizontal, vertical };
  }

  // Snap nearly coincident rules and connect fragments interrupted by dashes
  // or half-width offsets at cell intersections.
  function joinRules(lines) {
    const levels = [];
    for (const line of lines.sort((a, b) => a.at - b.at)) {
      let level = levels.at(-1);
      if (!level || line.at - level.at > 1) levels.push(level = { at: line.at, lines: [] });
      level.lines.push(line);
    }
    return levels.flatMap(level => {
      const spans = [];
      for (const line of level.lines.sort((a, b) => a.from - b.from)) {
        const prev = spans.at(-1);
        if (prev && line.from <= prev.to + 2.5) prev.to = Math.max(prev.to, line.to);
        else spans.push({ at: level.at, from: line.from, to: line.to });
      }
      return spans;
    });
  }

  function cellText(items) {
    const lines = [];
    for (const token of items.sort((a, b) => a.y - b.y)) {
      let line = lines.at(-1);
      if (!line || token.y - line.y > token.size * .42) {
        lines.push(line = { y: token.y, parts: [] });
      }
      line.parts.push(token);
    }
    const result = [];
    for (const { parts } of lines) {
      let text = "", right = 0;
      for (const part of parts.sort((a, b) => a.x - b.x)) {
        const gap = part.x - right;
        if (text && (gap > part.size * .14 || part.leadingSpace)) text += " ";
        text += part.text;
        right = part.x + part.width;
      }
      if (result.at(-1)?.text !== text) result.push({ text, font: parts[0].font });
    }
    return result;
  }

  // Text in a vertically merged cell may be centred several rows below
  // the start. Read it over the whole span before assigning it to rows.
  function buildTable(lines, xs, tokens) {
    const ys = lines.map(line => line.at);
    const rows = Array.from({ length: lines.length - 1 }, () => []);
    let filled = 0;
    for (let col = 0; col < xs.length - 1; col++) {
      const left = xs[col], right = xs[col + 1], middle = (left + right) / 2;
      const column = tokens.filter(t => t.cx >= left && t.cx < right && t.cy >= ys[0] && t.cy < ys.at(-1))
        .sort((a, b) => a.cy - b.cy);
      let start = 0, cursor = 0;
      for (let boundary = 1; boundary < lines.length; boundary++) {
        const line = lines[boundary];
        if (boundary < lines.length - 1 && (line.from > middle || line.to < middle)) continue;
        const items = [];
        while (cursor < column.length && column[cursor].cy < line.at) items.push(column[cursor++]);
        const text = cellText(items);
        if (text.length) filled++;
        for (let r = start; r < boundary; r++) rows[r].push({ text, continued: r > start });
        start = boundary;
      }
    }
    if (filled < Math.max(4, rows.length * (xs.length - 1) * .25)) return null;
    const headings = rows[0].map(cell => cell.text);
    const secondary = headings[0].at(-1)?.font;
    const twoStyles = headings.every(parts => parts.length > 1 &&
      parts.at(-1).font === secondary && parts[0].font !== secondary);
    return { rows, xs, ys, twoStyles };
  }

  App.detectPdfTables = function detectPdfTables(textContent, list, pdf, viewport) {
    const tokens = [];
    for (const item of textContent.items) {
      const text = item.str?.trim();
      if (!text) continue;
      const tx = pdf.Util.transform(viewport.transform, item.transform);
      const size = Math.hypot(tx[2], tx[3]);
      if (Math.abs(tx[1]) > size * .05 || tx[0] <= 0) continue;
      tokens.push({ text, font: item.fontName, size, x: tx[4], y: tx[5], width: item.width,
        cx: tx[4] + item.width / 2, cy: tx[5] - .35 * size, leadingSpace: /^\s/.test(item.str) });
    }
    if (tokens.length < 4) return [];
    const { horizontal, vertical } = rulesFromPage(list, pdf, viewport);
    const across = joinRules(horizontal), down = joinRules(vertical);
    const tables = [];
    const seen = new Set();
    for (const top of across) {
      if (seen.has(top) || top.to - top.from < 24) continue;
      const dividers = down.filter(v => v.at > top.from + 3 && v.at < top.to - 3 &&
        v.from <= top.at + 2.5 && v.to > top.at + 8);
      if (!dividers.length) continue;
      const xs = [top.from, ...dividers.map(v => v.at), top.to];
      const bottom = Math.min(...dividers.map(v => v.to));
      const lines = across.filter(h => h.at >= top.at && h.at <= bottom + 2.5 &&
        h.from >= top.from - 2 && h.to <= top.to + 2 && h.to - h.from >= (top.to - top.from) * .3);
      if (lines.length < 3 || Math.abs(lines.at(-1).at - bottom) > 2.5 ||
          lines.some((line, i) => i && line.at - lines[i - 1].at < 3)) continue;
      for (const line of lines) seen.add(line);
      const table = buildTable(lines, xs, tokens);
      if (table) tables.push(table);
    }
    return tables;
  };

  App.pdfTableValues = function pdfTableValues(table, { repeat = true, heading = "both" } = {}) {
    return table.rows.map((row, i) => row.map(cell => {
      if (!repeat && cell.continued) return "";
      const parts = cell.text;
      if (i === 0 && table.twoStyles) {
        const primary = parts.slice(0, -1).map(p => p.text).join(" ");
        const secondary = parts.at(-1).text;
        if (heading === "primary") return primary;
        if (heading === "secondary") return secondary;
        return primary + " / " + secondary;
      }
      return parts.map(part => part.text).join(" ");
    }));
  };

  App.pdfTableTSV = function pdfTableTSV(values, bounds) {
    const { top, bottom, left, right } = bounds;
    return values.slice(top, bottom + 1).map(row => row.slice(left, right + 1).map(value => {
      const text = value.replace(/[\t\r\n]+/g, " ").trim();
      // Keep numeric signs, but never let untrusted cell contents start a formula.
      return /^[=+@-]/.test(text) && !/^[+-]?\d+([.,]\d+)?$/.test(text) ? "'" + text : text;
    }).join("\t")).join("\r\n");
  };
})(window.PDFStudio);
