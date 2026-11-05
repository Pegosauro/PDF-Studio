/* ==========================================================
   pdf/07_pdf_native_objects_engine.js
   Analisi e modifica diretta degli oggetti nei content stream PDF
   ========================================================== */

(function (App) {
  const PATH_BUILD_OPERATORS = new Set(["m", "l", "c", "v", "y", "h", "re"]);
  const PATH_PAINT_OPERATORS = new Set(["S", "s", "f", "F", "f*", "B", "B*", "b", "b*", "n"]);
  const TEXT_OPERATORS = new Set(["BT", "ET", "Tj", "TJ", "'", "\""]);
  const TEXT_SHOW_OPERATORS = new Set(["Tj", "TJ", "'", "\""]);
  const PDF_CONTENT_OPERATORS = new Set([
    "b", "B", "b*", "B*", "BDC", "BMC", "BT", "BX", "c", "cm", "CS", "cs", "d", "d0", "d1",
    "Do", "DP", "EMC", "ET", "EX", "f", "F", "f*", "G", "g", "gs", "h", "i", "j", "J", "K", "k",
    "l", "m", "M", "MP", "n", "q", "Q", "re", "RG", "rg", "ri", "s", "S", "SC", "SCN", "sc", "scn",
    "sh", "T*", "Tc", "Td", "TD", "Tf", "Tj", "TJ", "TL", "Tm", "Tr", "Ts", "Tw", "Tz", "v", "w",
    "W", "W*", "y", "'", "\""
  ]);
  const NATIVE_PDF_OBJECT_ANALYSIS_VERSION = 7;
  const IDENTITY_MATRIX = Object.freeze([1, 0, 0, 1, 0, 0]);
  const editedBytesCache = new Map();

  App.NATIVE_PDF_OBJECT_ANALYSIS_VERSION = NATIVE_PDF_OBJECT_ANALYSIS_VERSION;

  App.trimNativePdfObjectCache = function trimNativePdfObjectCache(keepKey = null) {
    const limit = App.state?.isLargePdf ? 1 : 6;
    for (const key of editedBytesCache.keys()) {
      if (editedBytesCache.size <= limit) break;
      if (key === keepKey) continue;
      editedBytesCache.delete(key);
    }
  };

  function pdfBytesToString(bytes) {
    let output = "";
    const chunkSize = 0x8000;
    for (let index = 0; index < bytes.length; index += chunkSize) {
      output += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
    }
    return output;
  }

  function pdfStringToBytes(source) {
    const bytes = new Uint8Array(source.length);
    for (let index = 0; index < source.length; index += 1) bytes[index] = source.charCodeAt(index) & 0xff;
    return bytes;
  }

  function isWhiteSpace(char) {
    return char === "\x00" || char === "\t" || char === "\n" || char === "\f" || char === "\r" || char === " ";
  }

  function isDelimiter(char) {
    return !char || isWhiteSpace(char) || "()<>[]{}/%".includes(char);
  }

  function skipWhiteSpaceAndComments(source, start) {
    let index = start;
    while (index < source.length) {
      if (isWhiteSpace(source[index])) {
        index += 1;
        continue;
      }
      if (source[index] === "%") {
        while (index < source.length && source[index] !== "\n" && source[index] !== "\r") index += 1;
        continue;
      }
      break;
    }
    return index;
  }

  function scanLiteralString(source, start) {
    let depth = 1;
    let index = start + 1;
    while (index < source.length && depth > 0) {
      const char = source[index];
      if (char === "\\") {
        index += 2;
        continue;
      }
      if (char === "(") depth += 1;
      if (char === ")") depth -= 1;
      index += 1;
    }
    return index;
  }

  function scanHexString(source, start) {
    let index = start + 1;
    while (index < source.length && source[index] !== ">") index += 1;
    return Math.min(source.length, index + 1);
  }

  function scanCompositeObject(source, start, opener) {
    const stack = [opener === "[" ? "]" : ">>"];
    let index = start + (opener === "[" ? 1 : 2);

    while (index < source.length && stack.length) {
      const char = source[index];
      const pair = source.slice(index, index + 2);

      if (char === "%") {
        while (index < source.length && source[index] !== "\n" && source[index] !== "\r") index += 1;
        continue;
      }
      if (char === "(") {
        index = scanLiteralString(source, index);
        continue;
      }
      if (pair === "<<") {
        stack.push(">>");
        index += 2;
        continue;
      }
      if (pair === ">>" && stack.at(-1) === ">>") {
        stack.pop();
        index += 2;
        continue;
      }
      if (char === "[") {
        stack.push("]");
        index += 1;
        continue;
      }
      if (char === "]" && stack.at(-1) === "]") {
        stack.pop();
        index += 1;
        continue;
      }
      if (char === "<" && source[index + 1] !== "<") {
        index = scanHexString(source, index);
        continue;
      }
      index += 1;
    }

    return index;
  }

  function readPdfToken(source, start) {
    const index = skipWhiteSpaceAndComments(source, start);
    if (index >= source.length) return null;

    const char = source[index];
    let end = index + 1;

    if (char === "(") end = scanLiteralString(source, index);
    else if (char === "<" && source[index + 1] === "<") end = scanCompositeObject(source, index, "<<");
    else if (char === "<") end = scanHexString(source, index);
    else if (char === "[") end = scanCompositeObject(source, index, "[");
    else if (char === "/") {
      while (end < source.length && !isDelimiter(source[end])) end += 1;
    } else if (char === "]" || (char === ">" && source[index + 1] === ">")) {
      end = index + (char === ">" ? 2 : 1);
    } else {
      while (end < source.length && !isDelimiter(source[end])) end += 1;
    }

    return { raw: source.slice(index, end), start: index, end };
  }

  function isNumericToken(raw) {
    return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw);
  }

  function isPdfOperandRaw(raw = "") {
    return raw.startsWith("/") ||
      raw.startsWith("(") ||
      raw.startsWith("<") ||
      raw.startsWith("[") ||
      isNumericToken(raw) ||
      raw === "true" || raw === "false" || raw === "null";
  }

  function hasPlausibleOperatorAfterInlineImage(source, start) {
    let index = start;
    for (let count = 0; count < 16; count += 1) {
      const token = readPdfToken(source, index);
      if (!token) return true;
      index = token.end;
      if (isPdfOperandRaw(token.raw)) continue;
      return PDF_CONTENT_OPERATORS.has(token.raw);
    }
    return false;
  }

  function scanInlineImage(source, biToken) {
    let index = biToken.end;
    let idToken = null;
    while (index < source.length) {
      const token = readPdfToken(source, index);
      if (!token) return null;
      index = token.end;
      if (token.raw === "ID") {
        idToken = token;
        break;
      }
      if (token.raw === "BI" || token.raw === "EI") return null;
    }
    if (!idToken) return null;

    let dataStart = idToken.end;
    if (source[dataStart] === "\r" && source[dataStart + 1] === "\n") dataStart += 2;
    else if (isWhiteSpace(source[dataStart])) dataStart += 1;

    for (let cursor = dataStart + 1; cursor < source.length - 1; cursor += 1) {
      if (source[cursor] !== "E" || source[cursor + 1] !== "I") continue;
      if (!isWhiteSpace(source[cursor - 1]) || !isDelimiter(source[cursor + 2])) continue;
      const end = cursor + 2;
      if (!hasPlausibleOperatorAfterInlineImage(source, end)) continue;
      return {
        start: biToken.start,
        end,
        dataStart,
        dataEnd: cursor - 1
      };
    }
    return null;
  }

  App.tokenizeNativePdfContent = function tokenizeNativePdfContent(source = "") {
    const operators = [];
    let operands = [];
    let index = 0;

    while (index < source.length) {
      const token = readPdfToken(source, index);
      if (!token) break;
      index = token.end;

      if (token.raw === "BI") {
        const inlineImage = scanInlineImage(source, token);
        if (!inlineImage) return { operators, unsupported: true, reason: "inline-image-non-terminata" };
        operators.push({
          name: "INLINE_IMAGE",
          operands: [],
          start: token.start,
          operatorStart: token.start,
          end: inlineImage.end,
          inlineImage
        });
        operands = [];
        index = inlineImage.end;
        continue;
      }

      if (isPdfOperandRaw(token.raw)) {
        operands.push(token);
        continue;
      }

      operators.push({
        name: token.raw,
        operands,
        start: operands[0]?.start ?? token.start,
        operatorStart: token.start,
        end: token.end
      });
      operands = [];
    }

    return { operators, unsupported: false, reason: null };
  };

  App.multiplyPdfMatrices = function multiplyPdfMatrices(left, right) {
    const [a1, b1, c1, d1, e1, f1] = left || IDENTITY_MATRIX;
    const [a2, b2, c2, d2, e2, f2] = right || IDENTITY_MATRIX;
    return [
      a1 * a2 + c1 * b2,
      b1 * a2 + d1 * b2,
      a1 * c2 + c1 * d2,
      b1 * c2 + d1 * d2,
      a1 * e2 + c1 * f2 + e1,
      b1 * e2 + d1 * f2 + f1
    ];
  };

  App.transformPdfPoint = function transformPdfPoint(matrix, x, y) {
    const [a, b, c, d, e, f] = matrix || IDENTITY_MATRIX;
    return { x: a * x + c * y + e, y: b * x + d * y + f };
  };

  function numericOperands(operation) {
    return (operation?.operands || []).map(token => Number(token.raw));
  }

  function includePoint(bounds, point) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return bounds;
    if (!bounds) return { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y };
    bounds.minX = Math.min(bounds.minX, point.x);
    bounds.minY = Math.min(bounds.minY, point.y);
    bounds.maxX = Math.max(bounds.maxX, point.x);
    bounds.maxY = Math.max(bounds.maxY, point.y);
    return bounds;
  }

  function bboxFromCorners(matrix, box = [0, 0, 1, 1]) {
    const [x1, y1, x2, y2] = box;
    const points = [
      App.transformPdfPoint(matrix, x1, y1),
      App.transformPdfPoint(matrix, x2, y1),
      App.transformPdfPoint(matrix, x2, y2),
      App.transformPdfPoint(matrix, x1, y2)
    ];
    const bounds = points.reduce(includePoint, null);
    return bounds && {
      x: bounds.minX,
      y: bounds.minY,
      w: Math.max(0.01, bounds.maxX - bounds.minX),
      h: Math.max(0.01, bounds.maxY - bounds.minY)
    };
  }

  function includeBox(bounds, box) {
    if (!box) return bounds;
    bounds = includePoint(bounds, { x: box.x, y: box.y });
    bounds = includePoint(bounds, { x: box.x + box.w, y: box.y });
    bounds = includePoint(bounds, { x: box.x + box.w, y: box.y + box.h });
    return includePoint(bounds, { x: box.x, y: box.y + box.h });
  }

  function boundsToBox(bounds) {
    if (!bounds) return null;
    return {
      x: bounds.minX,
      y: bounds.minY,
      w: Math.max(0.01, bounds.maxX - bounds.minX),
      h: Math.max(0.01, bounds.maxY - bounds.minY)
    };
  }

  function boxToBounds(box) {
    if (!box) return null;
    const x = Number(box.x) || 0;
    const y = Number(box.y) || 0;
    const width = Number(box.w ?? box.width) || 0;
    const height = Number(box.h ?? box.height) || 0;
    return { minX: x, minY: y, maxX: x + width, maxY: y + height };
  }

  function cloneBounds(bounds) {
    return bounds ? { minX: bounds.minX, minY: bounds.minY, maxX: bounds.maxX, maxY: bounds.maxY } : null;
  }

  function intersectBounds(left, right) {
    if (!left) return cloneBounds(right);
    if (!right) return cloneBounds(left);
    const intersection = {
      minX: Math.max(left.minX, right.minX),
      minY: Math.max(left.minY, right.minY),
      maxX: Math.min(left.maxX, right.maxX),
      maxY: Math.min(left.maxY, right.maxY)
    };
    return intersection.maxX > intersection.minX && intersection.maxY > intersection.minY ? intersection : null;
  }

  function decodePdfLiteralStringBytes(raw = "") {
    const bytes = [];
    const end = raw.endsWith(")") ? raw.length - 1 : raw.length;
    for (let index = raw.startsWith("(") ? 1 : 0; index < end; index += 1) {
      let code = raw.charCodeAt(index) & 0xff;
      if (raw[index] !== "\\") {
        bytes.push(code);
        continue;
      }

      index += 1;
      if (index >= end) break;
      const escaped = raw[index];
      const named = { n: 10, r: 13, t: 9, b: 8, f: 12 };
      if (Object.prototype.hasOwnProperty.call(named, escaped)) {
        bytes.push(named[escaped]);
        continue;
      }
      if (escaped === "\n") continue;
      if (escaped === "\r") {
        if (raw[index + 1] === "\n") index += 1;
        continue;
      }
      if (/[0-7]/.test(escaped)) {
        let octal = escaped;
        while (octal.length < 3 && /[0-7]/.test(raw[index + 1] || "")) {
          octal += raw[++index];
        }
        bytes.push(parseInt(octal, 8) & 0xff);
        continue;
      }
      code = escaped.charCodeAt(0) & 0xff;
      bytes.push(code);
    }
    return bytes;
  }

  function decodePdfHexStringBytes(raw = "") {
    let hex = raw.replace(/^</, "").replace(/>$/, "").replace(/\s+/g, "");
    if (hex.length % 2) hex += "0";
    const bytes = [];
    for (let index = 0; index < hex.length; index += 2) {
      const value = Number.parseInt(hex.slice(index, index + 2), 16);
      if (Number.isFinite(value)) bytes.push(value);
    }
    return bytes;
  }

  function decodePdfStringBytes(raw = "") {
    if (raw.startsWith("(")) return decodePdfLiteralStringBytes(raw);
    if (raw.startsWith("<") && !raw.startsWith("<<")) return decodePdfHexStringBytes(raw);
    return [];
  }

  function parsePdfTextArray(raw = "") {
    const parts = [];
    let index = raw.startsWith("[") ? 1 : 0;
    const end = raw.endsWith("]") ? raw.length - 1 : raw.length;
    while (index < end) {
      const token = readPdfToken(raw, index);
      if (!token || token.start >= end) break;
      index = token.end;
      if (token.raw.startsWith("(") || (token.raw.startsWith("<") && !token.raw.startsWith("<<"))) {
        parts.push({ bytes: decodePdfStringBytes(token.raw) });
      } else if (isNumericToken(token.raw)) {
        parts.push({ adjustment: Number(token.raw) });
      }
    }
    return parts;
  }

  function getTextShowParts(operation) {
    if (!TEXT_SHOW_OPERATORS.has(operation?.name)) return [];
    const raw = operation.operands.at(-1)?.raw || "";
    if (operation.name === "TJ") return parsePdfTextArray(raw);
    return [{ bytes: decodePdfStringBytes(raw) }];
  }

  function estimateSimpleGlyphWidth(code, baseFont = "") {
    if (/Courier/i.test(baseFont)) return 0.6;
    const char = String.fromCharCode(code);
    if (char === " ") return 0.25;
    if (/[ilI1.,'`!:;|]/.test(char)) return 0.28;
    if (/[MW@%&#]/.test(char)) return 0.85;
    if (/[A-Z]/.test(char)) return /Times/i.test(baseFont) ? 0.64 : 0.66;
    if (/[0-9]/.test(char)) return 0.56;
    return /Times/i.test(baseFont) ? 0.48 : 0.52;
  }

  function getFontGlyphCodes(bytes, font) {
    const codeBytes = Math.max(1, Number(font?.codeBytes || 1));
    if (codeBytes === 1) return bytes;
    const codes = [];
    for (let index = 0; index < bytes.length; index += codeBytes) {
      let code = 0;
      for (let offset = 0; offset < codeBytes; offset += 1) code = (code << 8) | (bytes[index + offset] || 0);
      codes.push(code);
    }
    return codes;
  }

  function getTextStringMetrics(bytes, textState, fonts) {
    const font = fonts.get(textState.fontName) || null;
    const codes = getFontGlyphCodes(bytes || [], font);
    const fontSize = Number(textState.fontSize) || 0;
    const horizontalScale = (Number(textState.horizontalScale) || 100) / 100;
    let widthEm = 0;
    let spaces = 0;

    for (const code of codes) {
      const width = font?.widths?.get?.(code);
      widthEm += Number.isFinite(width)
        ? width / 1000
        : Number.isFinite(font?.defaultWidth)
          ? font.defaultWidth / 1000
          : estimateSimpleGlyphWidth(code, font?.baseFont || "");
      if ((font?.codeBytes || 1) === 1 && code === 32) spaces += 1;
    }

    const glyphAdvance = widthEm * fontSize * horizontalScale;
    const charAdvance = codes.length * (Number(textState.charSpacing) || 0) * horizontalScale;
    const wordAdvance = spaces * (Number(textState.wordSpacing) || 0) * horizontalScale;
    return {
      advance: glyphAdvance + charAdvance + wordAdvance,
      paintedAdvance: glyphAdvance + Math.max(0, codes.length - 1) * (Number(textState.charSpacing) || 0) * horizontalScale + wordAdvance,
      ascent: Number.isFinite(font?.ascent) ? font.ascent : 0.8,
      descent: Number.isFinite(font?.descent) ? font.descent : -0.2
    };
  }

  function createTextState(base = {}) {
    return {
      fontName: base.fontName || null,
      fontSize: Number(base.fontSize) || 0,
      charSpacing: Number(base.charSpacing) || 0,
      wordSpacing: Number(base.wordSpacing) || 0,
      horizontalScale: Number.isFinite(Number(base.horizontalScale)) ? Number(base.horizontalScale) : 100,
      leading: Number(base.leading) || 0,
      rise: Number(base.rise) || 0,
      renderingMode: Number(base.renderingMode) || 0,
      textMatrix: [...IDENTITY_MATRIX],
      lineMatrix: [...IDENTITY_MATRIX]
    };
  }

  function snapshotTextState(textState = {}) {
    return {
      fontName: textState.fontName || null,
      fontSize: Number(textState.fontSize) || 0,
      charSpacing: Number(textState.charSpacing) || 0,
      wordSpacing: Number(textState.wordSpacing) || 0,
      horizontalScale: Number.isFinite(Number(textState.horizontalScale)) ? Number(textState.horizontalScale) : 100,
      leading: Number(textState.leading) || 0,
      rise: Number(textState.rise) || 0,
      renderingMode: Number(textState.renderingMode) || 0
    };
  }

  function moveTextLine(textState, tx, ty) {
    const translation = [1, 0, 0, 1, Number(tx) || 0, Number(ty) || 0];
    textState.lineMatrix = App.multiplyPdfMatrices(textState.lineMatrix, translation);
    textState.textMatrix = [...textState.lineMatrix];
  }

  function showTextParts(textState, parts, ctm, fonts, textBlock) {
    for (const part of parts) {
      if (Number.isFinite(part.adjustment)) {
        const adjustment = -part.adjustment / 1000 * (Number(textState.fontSize) || 0) * ((Number(textState.horizontalScale) || 100) / 100);
        textState.textMatrix = App.multiplyPdfMatrices(textState.textMatrix, [1, 0, 0, 1, adjustment, 0]);
        continue;
      }

      const metrics = getTextStringMetrics(part.bytes || [], textState, fonts);
      const fontSize = Math.abs(Number(textState.fontSize) || 0);
      const rise = Number(textState.rise) || 0;
      if (part.bytes?.length && fontSize > 0 && textState.renderingMode !== 3 && textState.renderingMode < 7) {
        const textToPage = App.multiplyPdfMatrices(ctm, textState.textMatrix);
        const box = bboxFromCorners(textToPage, [
          0,
          metrics.descent * fontSize + rise,
          metrics.paintedAdvance,
          metrics.ascent * fontSize + rise
        ]);
        textBlock.bounds = includeBox(textBlock.bounds, box);
      }
      if (textState.renderingMode >= 4) textBlock.unsafeClip = true;
      textState.textMatrix = App.multiplyPdfMatrices(textState.textMatrix, [1, 0, 0, 1, metrics.advance, 0]);
    }
  }

  function updateTextState(operation, textState, ctm, fonts, textBlock) {
    const values = numericOperands(operation);
    switch (operation.name) {
      case "Tc":
        if (Number.isFinite(values[0])) textState.charSpacing = values[0];
        break;
      case "Tw":
        if (Number.isFinite(values[0])) textState.wordSpacing = values[0];
        break;
      case "Tz":
        if (Number.isFinite(values[0])) textState.horizontalScale = values[0];
        break;
      case "TL":
        if (Number.isFinite(values[0])) textState.leading = values[0];
        break;
      case "Tf": {
        const size = Number(operation.operands.at(-1)?.raw);
        const name = operation.operands.at(-2)?.raw;
        if (name?.startsWith("/")) textState.fontName = name;
        if (Number.isFinite(size)) textState.fontSize = size;
        break;
      }
      case "Tr":
        if (Number.isFinite(values[0])) textState.renderingMode = Math.max(0, Math.min(7, Math.trunc(values[0])));
        break;
      case "Ts":
        if (Number.isFinite(values[0])) textState.rise = values[0];
        break;
      case "Tm":
        if (values.length >= 6 && values.slice(0, 6).every(Number.isFinite)) {
          textState.textMatrix = values.slice(0, 6);
          textState.lineMatrix = values.slice(0, 6);
        }
        break;
      case "Td":
        if (values.length >= 2) moveTextLine(textState, values[0], values[1]);
        break;
      case "TD":
        if (values.length >= 2) {
          textState.leading = -values[1];
          moveTextLine(textState, values[0], values[1]);
        }
        break;
      case "T*":
        moveTextLine(textState, 0, -textState.leading);
        break;
      case "'":
        moveTextLine(textState, 0, -textState.leading);
        showTextParts(textState, getTextShowParts(operation), ctm, fonts, textBlock);
        break;
      case "\"":
        if (Number.isFinite(values[0])) textState.wordSpacing = values[0];
        if (Number.isFinite(values[1])) textState.charSpacing = values[1];
        moveTextLine(textState, 0, -textState.leading);
        showTextParts(textState, getTextShowParts(operation), ctm, fonts, textBlock);
        break;
      case "Tj":
      case "TJ":
        showTextParts(textState, getTextShowParts(operation), ctm, fonts, textBlock);
        break;
    }
  }

  function pathRangeCanBeWrapped(operators, startIndex, endIndex) {
    let balance = 0;
    let minimum = 0;
    for (let index = startIndex; index <= endIndex; index += 1) {
      if (operators[index]?.name === "q") balance += 1;
      if (operators[index]?.name === "Q") balance -= 1;
      minimum = Math.min(minimum, balance);
    }
    return minimum >= 0 && balance === 0;
  }

  function fingerprintSource(source) {
    let hash = 2166136261;
    for (let index = 0; index < source.length; index += 1) {
      hash ^= source.charCodeAt(index) & 0xff;
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function finalizeNativeCandidates(source, operators, candidates, scopes, streamIndex) {
    const scopeMap = new Map(scopes.map(scope => [scope.id, scope]));
    const finalized = [];

    for (const candidate of candidates) {
      let rangeStart = candidate.start;
      let rangeEnd = candidate.end;
      let ctmAtRangeStart = candidate.ctm;
      let isolatedByScope = false;

      const candidateScopes = (candidate.scopeIds || [])
        .map(id => scopeMap.get(id))
        .filter(scope => scope && scope.end >= candidate.end)
        .reverse();

      for (const scope of candidateScopes) {
        if (scope.hasText || scope.drawables.size !== 1) continue;
        rangeStart = scope.start;
        rangeEnd = scope.end;
        ctmAtRangeStart = scope.ctmBefore;
        isolatedByScope = true;
        break;
      }

      // A path that paints and establishes a clipping area (for example W S)
      // can only be moved safely together with its isolated q/Q graphics state.
      // Wrapping that path alone would let its clip leak onto neighbouring content.
      if (candidate.requiresIsolatedScope && !isolatedByScope) continue;

      if (!isolatedByScope && !pathRangeCanBeWrapped(operators, candidate.startOperatorIndex, candidate.endOperatorIndex)) {
        continue;
      }

      const segment = source.slice(rangeStart, rangeEnd);
      if (!segment.trim()) continue;
      const bbox = candidate.bbox;
      if (!bbox || !Number.isFinite(bbox.x + bbox.y + bbox.w + bbox.h) || bbox.w < 0.01 || bbox.h < 0.01) continue;

      finalized.push({
        id: `pdf-native-${streamIndex}-${rangeStart}-${rangeEnd}-${candidate.kind}-${candidate.order}`,
        kind: candidate.kind,
        label: candidate.kind === "image"
          ? "Immagine PDF originale"
          : candidate.kind === "text"
            ? "Testo PDF originale"
            : "Oggetto PDF originale",
        streamIndex,
        rangeStart,
        rangeEnd,
        streamLength: source.length,
        segmentFingerprint: fingerprintSource(segment),
        ctm: ctmAtRangeStart.map(value => Number(value) || 0),
        bboxPdf: { ...bbox },
        transformPdf: [...IDENTITY_MATRIX],
        txPdf: 0,
        tyPdf: 0,
        deleted: false,
        originalOperator: candidate.originalOperator || null
      });
    }

    finalized.sort((left, right) => left.rangeStart - right.rangeStart);
    return finalized.filter((candidate, index) => {
      const previous = finalized[index - 1];
      return !previous || candidate.rangeStart >= previous.rangeEnd;
    });
  }

  App.analyzeNativePdfContentStream = function analyzeNativePdfContentStream(source, xObjects = new Map(), streamIndex = 0, fonts = new Map(), options = {}) {
    const tokenized = App.tokenizeNativePdfContent(source);
    if (tokenized.unsupported) {
      return { objects: [], unsupported: true, reason: tokenized.reason };
    }

    const initialState = options.initialState || {};
    const operators = tokenized.operators;
    const scopes = [];
    const scopeStack = [];
    const candidates = [];
    const graphicsStack = Array.isArray(initialState.graphicsStack)
      ? initialState.graphicsStack.map(saved => ({
        ctm: Array.isArray(saved.ctm) ? [...saved.ctm] : [...IDENTITY_MATRIX],
        lineWidth: Number(saved.lineWidth) || 1,
        clipBounds: cloneBounds(saved.clipBounds),
        textState: snapshotTextState(saved.textState)
      }))
      : [];
    let ctm = Array.isArray(initialState.ctm) ? [...initialState.ctm] : [...IDENTITY_MATRIX];
    let lineWidth = Number(initialState.lineWidth) || 1;
    let clipBounds = cloneBounds(initialState.clipBounds) || boxToBounds(options.pageBox);
    let inText = false;
    let path = null;
    let clipPending = false;
    let candidateOrder = 0;
    let textCandidateOrder = 0;
    let textState = createTextState(initialState.textState);
    let textBlock = null;

    const markTextInScopes = () => {
      for (const scope of scopeStack) scope.hasText = true;
    };

    const addCandidateToScopes = (candidate, scopeIds) => {
      for (const id of scopeIds) {
        const scope = scopes.find(item => item.id === id);
        scope?.drawables.add(candidate.order);
      }
    };

    for (let operatorIndex = 0; operatorIndex < operators.length; operatorIndex += 1) {
      const operation = operators[operatorIndex];
      const name = operation.name;

      if (TEXT_OPERATORS.has(name) || inText) markTextInScopes();
      if (name === "BT") {
        inText = true;
        textState = createTextState(textState);
        textBlock = {
          order: `text-${textCandidateOrder++}`,
          start: operation.start,
          startOperatorIndex: operatorIndex,
          ctm: [...ctm],
          scopeIds: scopeStack.map(scope => scope.id),
          bounds: null,
          unsafeClip: false
        };
        path = null;
        continue;
      }
      if (name === "ET") {
        if (inText && textBlock?.bounds && !textBlock.unsafeClip) {
          const candidate = {
            order: textBlock.order,
            kind: "text",
            start: textBlock.start,
            end: operation.end,
            startOperatorIndex: textBlock.startOperatorIndex,
            endOperatorIndex: operatorIndex,
            ctm: textBlock.ctm,
            scopeIds: textBlock.scopeIds,
            bbox: boundsToBox(textBlock.bounds),
            originalOperator: "BT … ET"
          };
          candidates.push(candidate);
          addCandidateToScopes(candidate, candidate.scopeIds);
        }
        inText = false;
        textBlock = null;
        path = null;
        continue;
      }

      if (inText) {
        updateTextState(operation, textState, ctm, fonts, textBlock);
        continue;
      }

      if (name === "q") {
        graphicsStack.push({
          ctm: [...ctm],
          lineWidth,
          clipBounds: cloneBounds(clipBounds),
          textState: snapshotTextState(textState)
        });
        const scope = {
          id: `scope-${streamIndex}-${operation.start}-${scopes.length}`,
          start: operation.start,
          end: -1,
          ctmBefore: [...ctm],
          hasText: false,
          drawables: new Set()
        };
        scopes.push(scope);
        scopeStack.push(scope);
        continue;
      }

      if (name === "Q") {
        const saved = graphicsStack.pop();
        if (saved) {
          ctm = saved.ctm;
          lineWidth = saved.lineWidth;
          clipBounds = cloneBounds(saved.clipBounds);
          textState = createTextState(saved.textState);
        }
        const scope = scopeStack.pop();
        if (scope) scope.end = operation.end;
        continue;
      }

      if (name === "cm") {
        const values = numericOperands(operation);
        if (values.length >= 6 && values.slice(0, 6).every(Number.isFinite)) {
          ctm = App.multiplyPdfMatrices(ctm, values.slice(0, 6));
        }
        continue;
      }

      if (name === "w") {
        const value = Number(operation.operands[0]?.raw);
        if (Number.isFinite(value)) lineWidth = Math.max(0, value);
        continue;
      }

      if (name === "W" || name === "W*") {
        clipPending = true;
        if (path) path.hasClip = true;
        continue;
      }

      if (PATH_BUILD_OPERATORS.has(name)) {
        if (!path) {
          path = {
            start: operation.start,
            startOperatorIndex: operatorIndex,
            ctm: [...ctm],
            scopeIds: scopeStack.map(scope => scope.id),
            bounds: null,
            currentPoint: null,
            hasClip: clipPending
          };
        }

        const values = numericOperands(operation);
        const addLocalPoint = (x, y) => {
          if (!Number.isFinite(x) || !Number.isFinite(y)) return;
          path.bounds = includePoint(path.bounds, App.transformPdfPoint(ctm, x, y));
          path.currentPoint = { x, y };
        };

        if ((name === "m" || name === "l") && values.length >= 2) addLocalPoint(values[0], values[1]);
        if (name === "c" && values.length >= 6) {
          addLocalPoint(values[0], values[1]);
          addLocalPoint(values[2], values[3]);
          addLocalPoint(values[4], values[5]);
        }
        if (name === "v" && values.length >= 4) {
          if (path.currentPoint) addLocalPoint(path.currentPoint.x, path.currentPoint.y);
          addLocalPoint(values[0], values[1]);
          addLocalPoint(values[2], values[3]);
        }
        if (name === "y" && values.length >= 4) {
          addLocalPoint(values[0], values[1]);
          addLocalPoint(values[2], values[3]);
        }
        if (name === "re" && values.length >= 4) {
          const [x, y, width, height] = values;
          addLocalPoint(x, y);
          addLocalPoint(x + width, y);
          addLocalPoint(x + width, y + height);
          addLocalPoint(x, y + height);
        }
        continue;
      }

      if (PATH_PAINT_OPERATORS.has(name) && path) {
        const paints = name !== "n";
        if (paints && path.bounds) {
          const scaleX = Math.hypot(path.ctm[0], path.ctm[1]);
          const scaleY = Math.hypot(path.ctm[2], path.ctm[3]);
          const isStroke = /[SBsb]/.test(name);
          const pad = isStroke ? Math.max(0.25, lineWidth * Math.max(scaleX, scaleY) / 2) : 0;
          const rawBbox = {
            x: path.bounds.minX - pad,
            y: path.bounds.minY - pad,
            w: Math.max(0.01, path.bounds.maxX - path.bounds.minX + pad * 2),
            h: Math.max(0.01, path.bounds.maxY - path.bounds.minY + pad * 2)
          };
          const bbox = boundsToBox(intersectBounds(boxToBounds(rawBbox), clipBounds));
          if (bbox) {
            const candidate = {
              order: candidateOrder++,
              kind: "vector",
              start: path.start,
              end: operation.end,
              startOperatorIndex: path.startOperatorIndex,
              endOperatorIndex: operatorIndex,
              ctm: path.ctm,
              scopeIds: path.scopeIds,
              bbox,
              originalOperator: name,
              requiresIsolatedScope: !!path.hasClip
            };
            candidates.push(candidate);
            addCandidateToScopes(candidate, candidate.scopeIds);
          }
        }
        if (path.hasClip && path.bounds) clipBounds = intersectBounds(clipBounds, path.bounds);
        path = null;
        clipPending = false;
        continue;
      }

      if (name === "INLINE_IMAGE") {
        const bbox = boundsToBox(intersectBounds(boxToBounds(bboxFromCorners(ctm, [0, 0, 1, 1])), clipBounds));
        if (bbox) {
          const candidate = {
            order: candidateOrder++,
            kind: "image",
            start: operation.start,
            end: operation.end,
            startOperatorIndex: operatorIndex,
            endOperatorIndex: operatorIndex,
            ctm: [...ctm],
            scopeIds: scopeStack.map(scope => scope.id),
            bbox,
            originalOperator: "BI … EI"
          };
          candidates.push(candidate);
          addCandidateToScopes(candidate, candidate.scopeIds);
        }
        continue;
      }

      if (name === "sh" && clipBounds) {
        const candidate = {
          order: candidateOrder++,
          kind: "vector",
          start: operation.start,
          end: operation.end,
          startOperatorIndex: operatorIndex,
          endOperatorIndex: operatorIndex,
          ctm: [...ctm],
          scopeIds: scopeStack.map(scope => scope.id),
          bbox: boundsToBox(clipBounds),
          originalOperator: `${operation.operands.at(-1)?.raw || "Shading"} sh`
        };
        candidates.push(candidate);
        addCandidateToScopes(candidate, candidate.scopeIds);
        continue;
      }

      if (name === "Do") {
        const resourceName = operation.operands.at(-1)?.raw;
        const resource = xObjects.get(resourceName);
        if (!resource) continue;
        if (resource.kind === "form" && resource.isEmpty) continue;

        const objectMatrix = resource.kind === "form"
          ? App.multiplyPdfMatrices(ctm, resource.matrix || IDENTITY_MATRIX)
          : ctm;
        const bbox = boundsToBox(intersectBounds(
          boxToBounds(bboxFromCorners(objectMatrix, resource.bbox || [0, 0, 1, 1])),
          clipBounds
        ));
        if (!bbox) continue;
        const containsText = resource.kind === "form" && resource.containsText;
        const candidate = {
          order: containsText ? `text-${textCandidateOrder++}` : candidateOrder++,
          kind: containsText ? "text" : resource.kind === "image" ? "image" : "vector",
          start: operation.start,
          end: operation.end,
          startOperatorIndex: operatorIndex,
          endOperatorIndex: operatorIndex,
          ctm: [...ctm],
          scopeIds: scopeStack.map(scope => scope.id),
          bbox,
          originalOperator: `${resourceName || "XObject"} Do`
        };
        candidates.push(candidate);
        addCandidateToScopes(candidate, candidate.scopeIds);
      }
    }

    for (const scope of scopeStack) scope.end = -1;
    return {
      objects: finalizeNativeCandidates(source, operators, candidates, scopes, streamIndex),
      unsupported: false,
      reason: null,
      finalState: {
        ctm: [...ctm],
        lineWidth,
        clipBounds: cloneBounds(clipBounds),
        textState: snapshotTextState(textState),
        graphicsStack: graphicsStack.map(saved => ({
          ctm: [...saved.ctm],
          lineWidth: saved.lineWidth,
          clipBounds: cloneBounds(saved.clipBounds),
          textState: snapshotTextState(saved.textState)
        }))
      }
    };
  };

  function pdfArrayToNumbers(array, libs, fallback) {
    if (!array || typeof array.size !== "function") return [...fallback];
    const values = [];
    for (let index = 0; index < array.size(); index += 1) {
      const value = array.lookup?.(index, libs.PDFNumber) || array.get?.(index);
      const number = value?.asNumber?.() ?? Number(value?.toString?.());
      if (!Number.isFinite(number)) return [...fallback];
      values.push(number);
    }
    return values;
  }

  function decodePdfStream(stream, libs) {
    if (!stream) throw new Error("Content stream PDF mancante.");
    if (typeof stream.getUnencodedContents === "function") {
      try { return stream.getUnencodedContents(); } catch {}
    }
    if (!stream.contents || typeof libs.decodePDFRawStream !== "function") {
      throw new Error("Filtro del content stream PDF non supportato.");
    }
    return libs.decodePDFRawStream(stream).decode();
  }

  function getPageContentStreams(page, libs) {
    const contents = page?.node?.Contents?.();
    if (!contents) return [];
    const context = page.doc.context;
    const rawEntries = contents instanceof libs.PDFArray
      ? Array.from({ length: contents.size() }, (_, index) => ({ holder: contents, index, object: contents.get(index) }))
      : [{ holder: page.node, index: null, object: contents }];

    return rawEntries.map((entry, streamIndex) => {
      const stream = context.lookup(entry.object);
      return {
        ...entry,
        streamIndex,
        stream,
        bytes: decodePdfStream(stream, libs)
      };
    });
  }

  function getDictionaryEntry(dict, name, libs) {
    if (!dict) return null;
    const key = libs.PDFName.of(name);
    const value = dict.get?.(key);
    return value ? dict.context?.lookup?.(value) || value : null;
  }

  function getPdfNumericValue(value) {
    const number = value?.asNumber?.() ?? Number(value?.toString?.());
    return Number.isFinite(number) ? number : null;
  }

  function getFontDescriptorMetrics(fontDict, libs) {
    const descriptor = getDictionaryEntry(fontDict, "FontDescriptor", libs);
    let ascent = getPdfNumericValue(getDictionaryEntry(descriptor, "Ascent", libs));
    let descent = getPdfNumericValue(getDictionaryEntry(descriptor, "Descent", libs));
    const bbox = pdfArrayToNumbers(
      getDictionaryEntry(descriptor, "FontBBox", libs) || getDictionaryEntry(fontDict, "FontBBox", libs),
      libs,
      []
    );

    if (!Number.isFinite(ascent) && bbox.length >= 4) ascent = bbox[3];
    if (!Number.isFinite(descent) && bbox.length >= 4) descent = bbox[1];
    return {
      ascent: Number.isFinite(ascent) ? Math.max(0.1, Math.min(2, ascent / 1000)) : 0.8,
      descent: Number.isFinite(descent) ? Math.max(-1, Math.min(0, descent / 1000)) : -0.2,
      missingWidth: getPdfNumericValue(getDictionaryEntry(descriptor, "MissingWidth", libs))
    };
  }

  function getFontMetadata(resources, doc, libs) {
    const metadata = new Map();
    const fontResources = getDictionaryEntry(resources, "Font", libs);
    if (!fontResources?.entries) return metadata;

    for (const [resourceName, rawFont] of fontResources.entries()) {
      const fontDict = doc.context.lookup(rawFont);
      if (!fontDict) continue;
      const subtype = getDictionaryEntry(fontDict, "Subtype", libs)?.toString?.() || "";
      const baseFont = getDictionaryEntry(fontDict, "BaseFont", libs)?.toString?.() || "";
      let metricsSource = fontDict;
      let codeBytes = subtype === "/Type0" ? 2 : 1;

      if (subtype === "/Type0") {
        const descendants = getDictionaryEntry(fontDict, "DescendantFonts", libs);
        metricsSource = descendants?.lookup?.(0) || descendants?.get?.(0) || fontDict;
        metricsSource = doc.context.lookup(metricsSource) || metricsSource;
      }

      const descriptorMetrics = getFontDescriptorMetrics(metricsSource, libs);
      const widthsArray = getDictionaryEntry(metricsSource, "Widths", libs);
      const firstChar = getPdfNumericValue(getDictionaryEntry(metricsSource, "FirstChar", libs)) || 0;
      const widths = new Map();
      if (widthsArray?.size && codeBytes === 1) {
        for (let index = 0; index < widthsArray.size(); index += 1) {
          const width = getPdfNumericValue(widthsArray.lookup?.(index) || widthsArray.get?.(index));
          if (Number.isFinite(width)) widths.set(firstChar + index, width);
        }
      }

      const defaultWidth = getPdfNumericValue(getDictionaryEntry(metricsSource, "DW", libs))
        ?? descriptorMetrics.missingWidth;
      metadata.set(resourceName.toString(), {
        subtype,
        baseFont,
        codeBytes,
        widths,
        defaultWidth,
        ascent: descriptorMetrics.ascent,
        descent: descriptorMetrics.descent
      });
    }

    return metadata;
  }

  function inspectFormForText(stream, parentResources, doc, libs, visited, depth = 0) {
    if (!stream || depth > 5 || visited.has(stream)) return true;
    visited.add(stream);
    try {
      const source = pdfBytesToString(decodePdfStream(stream, libs));
      const tokenized = App.tokenizeNativePdfContent(source);
      if (tokenized.unsupported || tokenized.operators.some(operation => TEXT_OPERATORS.has(operation.name))) return true;

      const resources = getDictionaryEntry(stream.dict, "Resources", libs) || parentResources;
      const nested = getXObjectMetadata(resources, doc, libs, visited, depth + 1);
      return tokenized.operators.some(operation => {
        if (operation.name !== "Do") return false;
        const name = operation.operands.at(-1)?.raw;
        const meta = nested.get(name);
        return meta?.kind === "form" && meta.containsText;
      });
    } catch {
      return true;
    } finally {
      visited.delete(stream);
    }
  }

  function isEmptyFormStream(stream, libs) {
    try {
      const source = pdfBytesToString(decodePdfStream(stream, libs));
      const tokenized = App.tokenizeNativePdfContent(source);
      return !tokenized.unsupported && tokenized.operators.length === 0;
    } catch {
      return false;
    }
  }

  function getXObjectMetadata(resources, doc, libs, visited = new Set(), depth = 0) {
    const metadata = new Map();
    const xObjectDict = getDictionaryEntry(resources, "XObject", libs);
    if (!xObjectDict?.entries) return metadata;

    for (const [name, rawObject] of xObjectDict.entries()) {
      const stream = doc.context.lookup(rawObject);
      const subtype = getDictionaryEntry(stream?.dict, "Subtype", libs)?.toString?.() || "";
      const key = name.toString();

      if (subtype === "/Image") {
        metadata.set(key, { kind: "image", bbox: [0, 0, 1, 1], matrix: [...IDENTITY_MATRIX], containsText: false });
        continue;
      }

      if (subtype === "/Form") {
        const bbox = pdfArrayToNumbers(getDictionaryEntry(stream.dict, "BBox", libs), libs, [0, 0, 1, 1]);
        const matrix = pdfArrayToNumbers(getDictionaryEntry(stream.dict, "Matrix", libs), libs, IDENTITY_MATRIX);
        const isEmpty = isEmptyFormStream(stream, libs);
        metadata.set(key, {
          kind: "form",
          bbox: bbox.length >= 4 ? bbox.slice(0, 4) : [0, 0, 1, 1],
          matrix: matrix.length >= 6 ? matrix.slice(0, 6) : [...IDENTITY_MATRIX],
          containsText: !isEmpty && inspectFormForText(stream, resources, doc, libs, visited, depth),
          isEmpty
        });
      }
    }

    return metadata;
  }

  App.inspectNativePdfPageInDocument = function inspectNativePdfPageInDocument(doc, pageIndex = 0) {
    const libs = App.libs;
    const page = doc.getPage(pageIndex);
    if (!page) throw new Error("Pagina PDF non disponibile.");

    const resources = page.node.Resources?.();
    const xObjects = getXObjectMetadata(resources, doc, libs);
    const fonts = getFontMetadata(resources, doc, libs);
    const streams = getPageContentStreams(page, libs);
    const cropBox = page.getCropBox?.() || page.getMediaBox?.() || {
      x: 0,
      y: 0,
      width: page.getWidth?.() || 1,
      height: page.getHeight?.() || 1
    };
    const pageBox = { x: cropBox.x, y: cropBox.y, width: cropBox.width, height: cropBox.height };
    const warnings = [];
    const objects = [];
    let analysisState = null;

    for (const record of streams) {
      const source = pdfBytesToString(record.bytes);
      const result = App.analyzeNativePdfContentStream(source, xObjects, record.streamIndex, fonts, {
        initialState: analysisState,
        pageBox
      });
      if (result.unsupported) {
        warnings.push(`Flusso ${record.streamIndex + 1}: immagine inline non terminata o ambigua; gli altri flussi restano disponibili.`);
        continue;
      }
      for (const object of result.objects) objects.push(object);
      analysisState = result.finalState || analysisState;
    }

    return {
      objects,
      warnings,
      truncated: false,
      totalDetected: objects.length
    };
  };

  App.inspectNativePdfPage = async function inspectNativePdfPage(pageInfo) {
    if (!pageInfo?.sourceBytes || pageInfo.blank) throw new Error("Questa pagina non contiene un PDF originale modificabile.");
    const doc = await App.libs.PDFDocument.load(pageInfo.sourceBytes, {
      ignoreEncryption: true,
      updateMetadata: false,
      parseSpeed: 500
    });
    if (doc.isEncrypted) {
      const error = new Error("Gli oggetti interni di un PDF protetto non sono modificabili direttamente; usa annotazioni e strumenti sovrapposti.");
      error.code = "ENCRYPTED_NATIVE_EDIT_UNSUPPORTED";
      throw error;
    }
    return App.inspectNativePdfPageInDocument(doc, pageInfo.sourcePageIndex || 0);
  };

  function formatPdfNumber(value) {
    if (!Number.isFinite(value) || Math.abs(value) < 0.0000001) return "0";
    return Number(value.toFixed(7)).toString();
  }

  function normalizePdfMatrix(matrix, fallback = IDENTITY_MATRIX) {
    if (!Array.isArray(matrix) || matrix.length < 6) return [...fallback];
    const values = matrix.slice(0, 6).map(Number);
    return values.every(Number.isFinite) ? values : [...fallback];
  }

  function invertPdfMatrix(matrix) {
    const [a, b, c, d, e, f] = normalizePdfMatrix(matrix);
    const determinant = a * d - b * c;
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 0.000000001) {
      throw new Error("Trasformazione originale non invertibile: oggetto non trasformabile in sicurezza.");
    }
    return [
      d / determinant,
      -b / determinant,
      -c / determinant,
      a / determinant,
      (c * f - d * e) / determinant,
      (b * e - a * f) / determinant
    ];
  }

  function isIdentityPdfMatrix(matrix) {
    const normalized = normalizePdfMatrix(matrix);
    return normalized.every((value, index) => Math.abs(value - IDENTITY_MATRIX[index]) < 0.0000001);
  }

  App.getNativePdfObjectTransform = function getNativePdfObjectTransform(object) {
    if (Array.isArray(object?.transformPdf) && object.transformPdf.length >= 6) {
      const normalized = normalizePdfMatrix(object.transformPdf);
      const legacyX = Number(object?.txPdf || 0);
      const legacyY = Number(object?.tyPdf || 0);
      if (isIdentityPdfMatrix(normalized) && (Math.abs(legacyX) > 0.0000001 || Math.abs(legacyY) > 0.0000001)) {
        return [1, 0, 0, 1, legacyX, legacyY];
      }
      return normalized;
    }
    return [1, 0, 0, 1, Number(object?.txPdf || 0), Number(object?.tyPdf || 0)];
  };

  App.setNativePdfObjectTransform = function setNativePdfObjectTransform(object, matrix) {
    if (!object) return [...IDENTITY_MATRIX];
    const normalized = normalizePdfMatrix(matrix);
    object.transformPdf = normalized;
    object.txPdf = normalized[4];
    object.tyPdf = normalized[5];
    return normalized;
  };

  App.isNativePdfObjectTransformed = function isNativePdfObjectTransformed(object) {
    return !isIdentityPdfMatrix(App.getNativePdfObjectTransform(object));
  };

  function localTransformForCtm(ctm, pageTransform) {
    const current = normalizePdfMatrix(ctm);
    const inverse = invertPdfMatrix(current);
    return App.multiplyPdfMatrices(App.multiplyPdfMatrices(inverse, normalizePdfMatrix(pageTransform)), current);
  }

  function removeTextPaintPreservingState(source) {
    const tokenized = App.tokenizeNativePdfContent(source);
    if (tokenized.unsupported) return null;
    const shows = tokenized.operators.filter(operation => TEXT_SHOW_OPERATORS.has(operation.name));
    if (!shows.length) return null;
    let sanitized = source;
    for (const operation of [...shows].sort((left, right) => right.start - left.start)) {
      let replacement = "";
      if (operation.name === "Tj") replacement = "() Tj";
      else if (operation.name === "TJ") replacement = "[] TJ";
      else if (operation.name === "'") replacement = "() '";
      else if (operation.name === "\"") {
        const wordSpacing = operation.operands[0]?.raw || "0";
        const charSpacing = operation.operands[1]?.raw || "0";
        replacement = `${wordSpacing} ${charSpacing} () \"`;
      }
      sanitized = `${sanitized.slice(0, operation.start)}${replacement}${sanitized.slice(operation.end)}`;
    }
    return sanitized;
  }

  function getDeletedNativePdfReplacement(edit, originalSegment) {
    if (edit?.kind === "text" && edit?.originalOperator === "BT … ET") {
      const stateOnlyText = removeTextPaintPreservingState(originalSegment);
      if (stateOnlyText != null) {
        return `\n% PDF Studio: testo originale eliminato, stato grafico preservato\n${stateOnlyText}`;
      }
    }
    return "\n% PDF Studio: oggetto PDF originale eliminato\n";
  }

  App.applyNativePdfObjectsToDocument = function applyNativePdfObjectsToDocument(doc, pageIndex, nativeObjects = []) {
    const libs = App.libs;
    const edits = (nativeObjects || []).filter(object => object?.deleted || App.isNativePdfObjectTransformed(object));
    if (!edits.length) return false;

    const page = doc.getPage(pageIndex);
    if (!page) throw new Error("Pagina PDF non disponibile durante la modifica.");
    const streams = getPageContentStreams(page, libs);
    const editsByStream = new Map();
    for (const edit of edits) {
      if (!editsByStream.has(edit.streamIndex)) editsByStream.set(edit.streamIndex, []);
      editsByStream.get(edit.streamIndex).push(edit);
    }

    for (const [streamIndex, streamEdits] of editsByStream.entries()) {
      const record = streams[streamIndex];
      if (!record) throw new Error("Il content stream originale non corrisponde più alla pagina.");
      const source = pdfBytesToString(record.bytes);

      const sorted = [...streamEdits].sort((left, right) => right.rangeStart - left.rangeStart);
      let previousStart = source.length + 1;
      let modified = source;

      for (const edit of sorted) {
        if (edit.streamLength !== source.length || edit.rangeStart < 0 || edit.rangeEnd > source.length || edit.rangeStart >= edit.rangeEnd) {
          throw new Error("Riferimento all'oggetto PDF originale non più valido.");
        }
        if (edit.rangeEnd > previousStart) throw new Error("Intervalli di oggetti PDF sovrapposti: modifica annullata.");

        const originalSegment = source.slice(edit.rangeStart, edit.rangeEnd);
        if (fingerprintSource(originalSegment) !== edit.segmentFingerprint) {
          throw new Error("L'oggetto PDF originale è cambiato e non può essere modificato in sicurezza.");
        }

        let replacement = getDeletedNativePdfReplacement(edit, originalSegment);
        if (!edit.deleted) {
          const local = localTransformForCtm(edit.ctm, App.getNativePdfObjectTransform(edit));
          const restore = invertPdfMatrix(local);
          replacement = `\n${[
            "% PDF Studio: trasformazione oggetto originale",
            `${local.map(formatPdfNumber).join(" ")} cm`,
            originalSegment,
            `${restore.map(formatPdfNumber).join(" ")} cm`,
            "% PDF Studio: fine trasformazione oggetto originale"
          ].join("\n")}\n`;
        }

        modified = `${modified.slice(0, edit.rangeStart)}${replacement}${modified.slice(edit.rangeEnd)}`;
        previousStart = edit.rangeStart;
      }

      const newDict = record.stream.dict.clone(doc.context);
      newDict.delete(libs.PDFName.of("Filter"));
      newDict.delete(libs.PDFName.of("DecodeParms"));
      newDict.delete(libs.PDFName.of("Length"));
      const replacementStream = libs.PDFRawStream.of(newDict, pdfStringToBytes(modified));
      const replacementRef = doc.context.register(replacementStream);

      if (record.holder instanceof libs.PDFArray) record.holder.set(record.index, replacementRef);
      else record.holder.set(libs.PDFName.of("Contents"), replacementRef);
    }

    return true;
  };

  App.hasNativePdfObjectEdits = function hasNativePdfObjectEdits(pageInfo) {
    return (pageInfo?.nativePdfObjects || []).some(object => object?.deleted || App.isNativePdfObjectTransformed(object));
  };

  App.getNativePdfEditSignature = function getNativePdfEditSignature(pageInfo) {
    const signature = (pageInfo?.nativePdfObjects || [])
      .filter(object => object?.deleted || App.isNativePdfObjectTransformed(object))
      .map(object => `${object.id}:${object.deleted ? 1 : 0}:${App.getNativePdfObjectTransform(object).map(formatPdfNumber).join(",")}`)
      .join("|");
    return fingerprintSource(signature);
  };

  App.getNativePdfRenderKey = function getNativePdfRenderKey(pageInfo) {
    const sourceKey = App.getPdfSourceKey?.(pageInfo) || pageInfo?.sourceId || "source";
    if (!App.hasNativePdfObjectEdits(pageInfo)) return sourceKey;
    return `${sourceKey}|native|${pageInfo.id}|${App.getNativePdfEditSignature(pageInfo)}`;
  };

  App.getRenderablePdfBytesForPage = async function getRenderablePdfBytesForPage(pageInfo) {
    if (!App.hasNativePdfObjectEdits(pageInfo)) return pageInfo.sourceBytes;
    const key = `${pageInfo.id}|${App.getNativePdfEditSignature(pageInfo)}`;
    if (!editedBytesCache.has(key)) {
      const pending = (async () => {
        if (typeof App.buildNativePdfRenderBytesResponsive === "function") {
          try {
            return await App.buildNativePdfRenderBytesResponsive(pageInfo);
          } catch (error) {
            const fallbackCodes = new Set([
              "BACKGROUND_WORKER_UNAVAILABLE",
              "BACKGROUND_WORKER_CRASHED",
              "BACKGROUND_WORKER_MESSAGE_FAILED"
            ]);
            if (!fallbackCodes.has(error?.code)) throw error;
            App.logDiagnosticWarning?.("Motore PDF in background non disponibile: uso temporaneamente il rendering locale.");
          }
        }

        const doc = await App.libs.PDFDocument.load(pageInfo.sourceBytes, {
          ignoreEncryption: true,
          updateMetadata: false,
          parseSpeed: 500
        });
        if (doc.isEncrypted) {
          const error = new Error("Le modifiche dirette agli oggetti non sono disponibili per i PDF protetti.");
          error.code = "ENCRYPTED_NATIVE_EDIT_UNSUPPORTED";
          throw error;
        }
        App.applyNativePdfObjectsToDocument(doc, pageInfo.sourcePageIndex || 0, pageInfo.nativePdfObjects || []);
        return new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
      })();
      editedBytesCache.set(key, pending);
      pending.catch(() => editedBytesCache.delete(key));
    }
    const bytes = await editedBytesCache.get(key);
    App.trimNativePdfObjectCache(key);
    return bytes;
  };

  App.invalidateNativePdfObjectCache = function invalidateNativePdfObjectCache(pageInfo) {
    if (!pageInfo) return;
    for (const key of [...editedBytesCache.keys()]) {
      if (key.startsWith(`${pageInfo.id}|`)) editedBytesCache.delete(key);
    }
    for (const key of [...(App.pdfCache?.keys?.() || [])]) {
      if (String(key).includes(`|native|${pageInfo.id}|`)) App.pdfCache.delete(key);
    }
  };
})(window.PDFStudio);
