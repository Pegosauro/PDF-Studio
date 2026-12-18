// Convert grouped CAD pen paths to temporary PDF.js text items. No font,
// hidden text stream or annotation is added to the document.
(function (App) {
  // Normalized 8 x 10 ink masks, top row first, MSB on the left.
  // Each prototype stores one character, typical aspect ratio and ten rows.
  const prototypes = [
    ["/", 0.57, "0103060c081830604080"],
    ["0", 0.67, "7e42c381818181c3463e"],
    ["1", 0.22, "073dc101010101010101"],
    ["2", 0.67, "7c42c303060c183060ff"],
    ["3", 0.67, "7f060c0c07010181c37e"],
    ["4", 0.71, "0c0c14346444ff040404"],
    ["5", 0.67, "7e4040fec3010181c37e"],
    ["6", 0.62, "3e42c098fec38181c23c"],
    ["7", 0.67, "ff030206040818103020"],
    ["8", 0.67, "7ec283663cc38181c37e"],
    ["9", 0.63, "3cc38181c37f1903c27c"],
    ["A", 0.75, "1818183c24667e42c381"],
    ["B", 0.67, "fe838181fe87818183fe"],
    ["C", 0.66, "3e63c180808080c1633e"],
    ["D", 0.58, "fc8683818181818386fc"],
    ["E", 0.57, "ff808080f880808080ff"],
    ["F", 0.62, "ff808080f88080808080"],
    ["G", 0.71, "3e63c180808087c1633e"],
    ["H", 0.67, "8181818181ff81818181"],
    ["J", 0.62, "1f01010101010181c37e"],
    ["K", 0.67, "8183868c98e8c4868381"],
    ["L", 0.58, "808080808080808080ff"],
    ["M", 0.77, "8181c3c3e7a5a5999999"],
    ["N", 0.67, "81c1e1b191898d878381"],
    ["O", 0.71, "3c46c381818181c3463c"],
    ["P", 0.67, "fe83818183fc80808080"],
    ["Q", 0.69, "3c42c3818181c34e3e03"],
    ["R", 0.63, "fe838181fe8884868281"],
    ["S", 0.63, "7ec380c0780e0101c37e"],
    ["T", 0.67, "ff080808080808080808"],
    ["U", 0.67, "8181818181818181c37e"],
    ["V", 0.79, "81814242662424181818"],
    ["W", 0.96, "8181999999a5a5666642"],
    ["X", 0.67, "81c3663c18183c664281"],
    ["Y", 0.71, "81c36624180808080808"],
    ["Z", 0.62, "ff03060c0818306040ff"],
    ["a", 0.87, "3f63c181818181c1633f"],
    ["b", 0.54, "808080fcc2838181c3fc"],
    ["c", 0.81, "3e63c180808080c1633e"],
    ["d", 0.54, "0101013fe3c18181e33f"],
    ["e", 0.81, "3e63c181ff8080c1633e"],
    ["f", 0.38, "1f1820fe202020202020"],
    ["g", 0.58, "3fe3818181633f01033e"],
    ["h", 0.46, "808080bee38181818181"],
    ["i", 0.08, "ff7e0008080808080808"],
    ["j", 0.30, "070700010101010183fe"],
    ["k", 0.55, "808080838698f0c88681"],
    ["m", 1.50, "f6d99989898989898989"],
    ["n", 0.75, "bee3c181818181818181"],
    ["o", 0.88, "3c66c381818181c3663c"],
    ["p", 0.58, "fcc7818181c7fc808080"],
    ["q", 0.58, "3f63c18181e33f010101"],
    ["r", 0.56, "9ff0c080808080808080"],
    ["s", 0.75, "7ec381c07c070181c37e"],
    ["t", 0.37, "101010fe10101010100f"],
    ["u", 0.81, "8181818181818183c77d"],
    ["v", 0.88, "81814242662424181818"],
    ["w", 1.12, "9999995b5a5e76662626"],
    ["x", 0.84, "81c3663c18183c664281"],
    ["y", 0.63, "c1436226341c181030e0"],
    ["z", 0.75, "ff03060c0818306040ff"],
    ["±", 0.95, "08080808ff08080808ff"],
    ["Ø", 0.75, "3d47c78d8999b1e346bc"],
    ["à", 0.58, "601c023fc3818181673d"],
    // Filled contours
    ["A", 1.03, "1818181c3c3c266666ff"],
    ["B", 0.88, "fc6e66667e67636377fe"],
    ["C", 0.86, "3f7763c0c0c0c0e3773f"],
    ["D", 1.10, "fc6e6763636363676efc"],
    ["E", 0.97, "fe6662667e7e666363ff"],
    ["²", 0.69, "187e6e660e0c183bfffe"],
    // Condensed double strokes
    ["/", 0.36, "0303060c0818306040c0"],
    ["0", 0.40, "3c7ec3c3c3c3c3c3763e"],
    ["2", 0.40, "3c7ec303060c183060ff"],
    ["3", 0.39, "7f7e0c181e0303c3e77e"],
    ["B", 0.36, "feffc3c3ffffc3c3c7fe"],
    ["C", 0.42, "3c7fc3c08080c0c3673e"],
    ["S", 0.40, "7effc0e07c0e0301e77e"],
    ["d", 0.38, "0303033fffc3c3c3e73f"],
    ["e", 0.50, "3c7ee3c3ffffc2c37f3e"],
    ["i", 0.10, "ffff001c14141414141c"],
    ["m", 0.98, "b6ffdb99999999999999"],
    ["n", 0.52, "deffe3c3c3c3c3c3c3c3"],
    ["o", 0.56, "3c7ec3c3c3c3c3c37e3c"],
    ["p", 0.37, "fcffc3c3c3e7fcc0c0c0"],
    ["r", 0.38, "cffff0e0c0c0c0c0c0c0"],
    ["t", 0.19, "181818ffff1818181818"],
    ["u", 0.52, "c3c3c3c3c3c3c3c7ff7b"],
  ].map(([char, aspect, hex]) => ({
    char, aspect, rows: hex.match(/../g).map(byte => parseInt(byte, 16))
  }));
  const bits = Uint8Array.from({ length: 256 }, (_, n) => n.toString(2).replace(/0/g, "").length);

  function raster({ paths, left, top, width, height }) {
    const rows = new Uint8Array(10);
    for (const path of paths) {
      let x, y;
      for (let i = 0; i < path.length; i += 2) {
        const u = 7 * (path[i] - left) / width;
        const v = 9 * (top - path[i+1]) / height;
        if (i) {
          const n = Math.max(1, Math.ceil(4 * Math.max(Math.abs(u-x), Math.abs(v-y)) - 1e-6));
          for (let j = 0; j <= n; j++) {
            const row = Math.round(y + (v-y)*j/n + 1e-6);
            const col = Math.round(x + (u-x)*j/n + 1e-6);
            rows[row] |= 128 >> col;
          }
        }
        x = u;
        y = v;
      }
    }
    return rows;
  }

  function identify(glyph, cap) {
    const { width, height, paths } = glyph;
    if (height < cap * .18 && width < cap * .2) return ".";
    if (height < cap * .06 && width > cap * .3 && width < cap) return "-";
    if (height < cap * .38 || width > 2 * height) return "";
    if (width < height * .055) return "I";
    if (width < height * .23 && paths.length === 2 &&
        paths.every(path => path.length >= 6) && height < .8 * cap) return ":";
    const rows = raster(glyph);
    // Crossbars and detached dots can shift a pixel with plotter rounding.
    if (paths.length === 2 && width < .2 * height &&
        paths.some(p => p.length === 4 && Math.abs(p[1]-p[3]) > .5 * height)) return "i";
    if (paths.length === 2 && width < .5 * height && paths.some(p =>
        p.length === 4 && Math.abs(p[0]-p[2]) > width * .65 && Math.abs(p[1]-p[3]) < height * .05)) {
      if (rows[0] & 1) return "f";
      if (rows[9] & 1) return "t";
    }
    if (paths.length === 1 && height < .8 * cap && rows.slice(3,6).includes(255) &&
        (rows[6] & 128) && !(rows[6] & 1)) return "e";
    // Reject weak matches. Use Dice distance on ink, with smaller penalties
    // for the aspect ratio and for the height relative to the capitals.
    let best = .35, result = "";
    for (const {char, aspect, rows: model} of prototypes) {
      const ratio = Math.abs(Math.log(width / height / aspect));
      if (ratio > .72) continue;
      let mismatch = 0, ink = 0;
      for (let i = 0; i < rows.length; i++) {
        mismatch += bits[rows[i] ^ model[i]];
        ink += bits[rows[i]] + bits[model[i]];
      }
      const expected = /[acemnorsuwxz]/.test(char) ? .67 : char === "/" ? 1.5 : char === "²" ? .55 : 1;
      const score = mismatch / ink + .14 * ratio + .38 * Math.abs(height / cap - expected);
      if (score < best) {
        best = score;
        result = char;
      }
    }
    return result;
  }

  // Group strokes by overlap along the writing axis. Use the centerlines
  // (not the inflated picking boxes) so narrow gaps stay open.
  function segment(parts, vertical) {
    const strokes = [];
    for (const part of parts) {
      const points = part.strokePoints || part.contourPoints;
      if (!points || points.length < 4 || points.length > 8192) return [];
      const path = [];
      let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
      for (let i = 0; i < points.length; i += 2) {
        const x = vertical ? points[i+1] : points[i];
        const y = vertical ? -points[i] : points[i+1];
        if (!Number.isFinite(x+y)) return [];
        path.push(x,y);
        left = Math.min(left,x);
        right = Math.max(right,x);
        bottom = Math.min(bottom,y);
        top = Math.max(top,y);
      }
      strokes.push({left,right,bottom,top,path});
    }
    const glyphs = [];
    for (const s of strokes.sort((a,b) => a.left-b.left)) {
      const prev = glyphs.at(-1);
      if (!prev || s.left > prev.right + 1e-5) {
        glyphs.push({left:s.left, right:s.right, bottom:s.bottom, top:s.top, paths:[s.path]});
      } else {
        prev.paths.push(s.path);
        prev.right = Math.max(prev.right,s.right);
        prev.top = Math.max(prev.top,s.top);
        prev.bottom = Math.min(prev.bottom,s.bottom);
      }
    }
    for (const g of glyphs) {
      g.width = g.right - g.left;
      g.height = g.top - g.bottom;
    }
    return glyphs;
  }

  function readWord(chars) {
    // A circular outline and a plain upright are ambiguous in pen fonts.
    const numeric = /[0-9±]/.test(chars) && /^[0-9O±.Øx/:-]+$/.test(chars);
    return chars.replace(/[O0]/g, (_, i) => numeric || /[0-9]/.test((chars[i-1] || "") + (chars[i+1] || "")) ? "0" : "O")
      .replace(/I/g, (_, i) => i && (/[a-z]/.test(chars) || /^[A-Z]I\.$/.test(chars)) ? "l" : "I");
  }

  function readLabel(object) {
    const {vectorParts} = object;
    const vertical = object.verticalLettering;
    const glyphs = segment(vectorParts, vertical);
    if (!glyphs.length) return [];
    // Ignore tall slashes when estimating the capital height.
    const heights = glyphs.filter(g => !(g.paths.length === 1 && g.paths[0].length === 4 &&
      g.height > g.width && g.width > .25 * g.height)).map(g => g.height).sort((a,b) => a-b);
    const cap = heights[Math.ceil(.8 * (heights.length-1))];
    if (!cap) return [];
    const words = [];
    for (const g of glyphs) {
      const char = identify(g, cap);
      if (!char) return [];
      const last = words.at(-1);
      if (!last || g.left - last.right > cap * (last.str.endsWith("1") ? .75 : .51)) {
        words.push({str:char, left:g.left, right:g.right});
      } else {
        last.str += char;
        last.right = g.right;
      }
    }
    return words.map(w => ({...w, str:readWord(w.str)}));
  }
  function labelItems(object) {
    const words = readLabel(object);
    if (!words.length) return [];
    const {x,y,w,h} = object.bboxPdf;
    const vertical = object.verticalLettering;
    const size = vertical ? w : h;
    const base = (vertical ? -x-w : y) + size * .2;
    const pad = Math.min(size * .1, object.vectorParts[0].strokeRadius || 0);
    const matrix = App.getNativePdfObjectTransform(object);
    const items = [];
    function add(str, start, end, hasEOL) {
      // The local axes for vertical plotter labels are (y, -x).
      const local = vertical ? [0,size,-size,0,-base,start] : [size,0,0,size,start,base];
      const transform = App.multiplyPdfMatrices(matrix, local);
      const width = (end - start) * Math.hypot(transform[0],transform[1]) / size;
      const height = Math.hypot(transform[2],transform[3]);
      items.push({str, transform, width, height, dir:"ltr", fontName:"cad", hasEOL});
    }
    for (const [i,word] of words.entries()) {
      if (i) add(" ", words[i-1].right + pad, word.left - pad, false);
      add(word.str, word.left - pad, word.right + pad, i === words.length - 1);
    }
    return items;
  }

  App.cadTextContent = function cadTextContent(objects) {
    const labels = [];
    for (const object of objects) {
      if (object.deleted || object.kind !== "text" || !object.vectorParts?.length ||
          object.vectorParts.length > 4096) continue;
      const items = labelItems(object);
      if (!items.length) continue;
      const {transform, height} = items[0];
      labels.push({items, x:transform[4], y:transform[5], height});
    }
    // The paint order in a plot file is unrelated to reading order.
    const rows = [];
    for (const label of labels.sort((a,b) => b.y-a.y)) {
      const row = rows.at(-1);
      if (row && row.y-label.y <= .45 * Math.min(row.height,label.height)) row.labels.push(label);
      else rows.push({y:label.y, height:label.height, labels:[label]});
    }
    return {
      cadLettering: true,
      items:rows.flatMap(row => row.labels.sort((a,b) => a.x-b.x).flatMap(label => label.items)),
      styles:{cad:{fontFamily:"sans-serif", ascent:.8, descent:-.2, vertical:false}}
    };
  };

  // Cache only the small text overlay, not the editor's complete geometry.
  const overlays = new WeakMap();
  async function recognize(pageInfo, page) {
    if (pageInfo.nativePdfObjectsAnalyzed || App.hasNativePdfObjectEdits(pageInfo)) {
      return App.cadTextContent(pageInfo.nativePdfObjects || []);
    }
    const ops = window.pdfjsLib?.OPS;
    if (ops && page.getOperatorList) {
      const list = await page.getOperatorList();
      if (!list.fnArray.includes(ops.constructPath)) return null;
    }
    if (App.recognizeCadTextResponsive && typeof window.Worker === "function") {
      return App.recognizeCadTextResponsive(pageInfo);
    }
    const result = await App.inspectNativePdfPage(pageInfo);
    return App.cadTextContent(result.objects);
  }

  App.getSelectablePdfTextContent = async function getSelectablePdfTextContent(pageInfo, page) {
    const original = await page.getTextContent();
    if (!pageInfo?.sourceBytes || pageInfo.blank || original.items.some(item => item.str?.trim())) return original;
    if (await App.ensureNativePdfProtection?.(pageInfo)) return original;
    const signature = App.getNativePdfEditSignature(pageInfo);
    let entry = overlays.get(pageInfo);
    if (!entry || entry.bytes !== pageInfo.sourceBytes || entry.index !== pageInfo.sourcePageIndex ||
        entry.signature !== signature) {
      entry = {bytes:pageInfo.sourceBytes, index:pageInfo.sourcePageIndex, signature, pending:recognize(pageInfo,page)};
      overlays.set(pageInfo, entry);
    }
    try {
      const overlay = await entry.pending;
      return overlay?.items?.length ? overlay : original;
    } catch (error) {
      if (overlays.get(pageInfo) === entry) overlays.delete(pageInfo);
      App.debug?.("Riconoscimento scritte CAD non disponibile", error);
      return original;
    }
  };
})(window.PDFStudio);
