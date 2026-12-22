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
  const NATIVE_PDF_OBJECT_ANALYSIS_VERSION = 12;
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
        parts.push({ bytes: decodePdfStringBytes(token.raw), start:token.start, end:token.end });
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

  // Preserve both matrices: Td/T* are relative to the line origin whereas
  // adjacent strings and TJ adjustments advance only the text cursor.
  function textCursor(state) {
    const [a,b,,,x,y] = state.lineMatrix;
    const dx = state.textMatrix[4]-x, dy = state.textMatrix[5]-y;
    const scale = (a*a+b*b)*state.fontSize*state.horizontalScale/100;
    return {
      line: [...state.lineMatrix],
      adjustment: scale ? -1000*(dx*a+dy*b)/scale : 0
    };
  }

  function recordTextPart(block, state, part, matrix, box, advance) {
    const op = block.operation;
    const array = op.name === "TJ";
    const start = array ? op.operands.at(-1).start+part.start : op.start;
    const end = array ? op.operands.at(-1).start+part.end : op.end;
    const origin = App.transformPdfPoint(matrix,0,state.rise);
    const length = Math.hypot(matrix[0],matrix[1]) || 1;
    const ux = matrix[0]/length, uy = matrix[1]/length;
    const height = Math.abs(state.fontSize)*Math.hypot(matrix[2],matrix[3]);
    const style = [state.fontName,state.fontSize,state.horizontalScale,state.renderingMode,
      state.rise,block.paintVersion,...matrix.slice(0,4)].join("|");
    let run = block.runs.at(-1);
    const dx = origin.x-(run?.tip.x || 0), dy = origin.y-(run?.tip.y || 0);
    const gap = dx*ux+dy*uy;
    if (!run || run.style!==style || Math.abs(dy*ux-dx*uy)>height*.22 ||
        gap>height*.72 || gap < -height*.35) {
      run = {
        style, start, bounds:null, showStart:op.start,
        // A single, horizontal text-show operand can be replaced without
        // rewriting font selection, position, size, colour or text scaling.
        field:(array || op.name==="Tj") && state.fontName && state.fontSize>0 &&
          state.horizontalScale>0 && matrix[0]>0 && matrix[3]>0 && !matrix[1] && !matrix[2] ? {
            start, fontName:state.fontName, fontSize:state.fontSize, array,
            charSpacing:state.charSpacing, wordSpacing:state.wordSpacing,
            scale:matrix[0]*state.horizontalScale/100
          } : null,
        cursor: op.name==="'" || op.name==='"' ? block.beforeShow : textCursor(state),
        startsInArray:array
      };
      block.runs.push(run);
    }
    if (run.showStart !== op.start) run.field = null;
    run.bounds = includeBox(run.bounds,box);
    run.end = end;
    run.endsInArray = array;
    run.tip = App.transformPdfPoint(matrix,advance,state.rise);
    return run;
  }

  function fieldMetadata(run) {
    return run?.field ? {textSource:{...run.field, end:run.end, width:boundsToBox(run.bounds).w}} : {};
  }

  function renderCursor(cursor) {
    return cursor.line.map(formatPdfNumber).join(" ")+" Tm"+
      (cursor.adjustment ? " ["+formatPdfNumber(cursor.adjustment)+"] TJ" : "");
  }

  function editTextRun(edit, original) {
    const span = edit.textSpan;
    const body = (span.startsInArray ? "[" : "")+original+(span.endsInArray ? "] TJ" : "");
    const lines = [span.startsInArray ? "] TJ" : ""];
    if (edit.deleted) {
      lines.push(removeTextPaintPreservingState(body) ?? "", renderCursor(span.after));
    } else {
      const local = localTransformForCtm(edit.ctm,App.getNativePdfObjectTransform(edit));
      // cm is not legal inside BT. Resume the exact line and character
      // position on both sides, without resetting inherited font or colour.
      lines.push("ET", local.map(formatPdfNumber).join(" ")+" cm",
        "BT", renderCursor(span.before), body, "ET",
        invertPdfMatrix(local).map(formatPdfNumber).join(" ")+" cm",
        "BT", renderCursor(span.after));
    }
    if (span.endsInArray) lines.push("[");
    return "\n"+lines.join("\n")+"\n";
  }

  function showTextParts(textState, parts, ctm, fonts, textBlock) {
    for (const part of parts) {
      if (Number.isFinite(part.adjustment)) {
        const adjustment = -part.adjustment / 1000 * (Number(textState.fontSize) || 0) * ((Number(textState.horizontalScale) || 100) / 100);
        textState.textMatrix = App.multiplyPdfMatrices(textState.textMatrix, [1, 0, 0, 1, adjustment, 0]);
        continue;
      }

      let run;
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
        run = recordTextPart(textBlock,textState,part,textToPage,box,metrics.advance);
      }
      if (textState.renderingMode >= 4) textBlock.unsafeClip = true;
      textState.textMatrix = App.multiplyPdfMatrices(textState.textMatrix, [1, 0, 0, 1, metrics.advance, 0]);
      if (run) run.after = textCursor(textState);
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

  // A single S can paint hundreds of independent CAD pen strokes. Keep fills
  // (holes), clipping paths and paths with interleaved state changes atomic.
  function strokeCandidates(candidate, operators, pad, clipBounds) {
    if (candidate.requiresIsolatedScope) return [candidate];
    const strokes = [];
    let stroke;
    for (let i = candidate.startOperatorIndex; i < candidate.endOperatorIndex; i++) {
      const op = operators[i];
      if (!PATH_BUILD_OPERATORS.has(op.name)) return [candidate];
      if (op.name === "m" || op.name === "re") {
        stroke = { start: op.start, index: i, points: [], bounds: null };
        strokes.push(stroke);
      }
      if (!stroke) return [candidate];
      const add = (x, y) => {
        const point = App.transformPdfPoint(candidate.ctm, x, y);
        stroke.bounds = includePoint(stroke.bounds, point);
        stroke.points.push(point.x, point.y);
      };
      const [x,y,a,b,c,d] = numericOperands(op);
      if (op.name === "m" || op.name === "l") add(x,y);
      else if (op.name === "re") {
        add(x,y); add(x+a,y); add(x+a,y+b); add(x,y+b); add(x,y);
        stroke.rect = true;
      } else if (op.name === "h") stroke.points.push(...stroke.points.slice(0,2));
      else {
        (stroke.curves ||= []).push(stroke.points.length/2-1);
        const [px,py] = stroke.points.slice(-2);
        const end = op.name === "c" ? [c,d] : [a,b];
        const control1 = op.name === "v" ? {x:px,y:py} : App.transformPdfPoint(candidate.ctm,x,y);
        const control2 = App.transformPdfPoint(candidate.ctm,a,b);
        const last = App.transformPdfPoint(candidate.ctm,...end);
        // Flatten only the picking geometry. Original Bézier operators stay intact.
        for (let step=1; step<=16; step++) {
          const t=step/16, u=1-t;
          const interpolate = (p,key) => u**3*p + 3*u*u*t*control1[key] + 3*u*t*t*control2[key] + t**3*last[key];
          const point={x:interpolate(px,"x"), y:interpolate(py,"y")};
          stroke.bounds=includePoint(stroke.bounds,point);
          stroke.points.push(point.x,point.y);
        }
      }
    }
    if (!/^[Ss]$/.test(candidate.originalOperator)) {
      // Preserve holes and fill semantics as one editable object.
      candidate.extra={measurePaths:strokes.map(({points,curves})=>({points,curves}))};
      return [candidate];
    }
    const result = [];
    for (const [i, part] of strokes.entries()) {
      if (!part.bounds || part.points.length < 4) continue;
      const next = strokes[i+1];
      const b = part.bounds;
      const bbox = boundsToBox(intersectBounds({
        minX:b.minX-pad, minY:b.minY-pad, maxX:b.maxX+pad, maxY:b.maxY+pad
      },clipBounds));
      if (!bbox) continue;
      if (!next && candidate.originalOperator === "s") part.points.push(...part.points.slice(0,2));
      const split = strokes.length > 1;
      result.push({
        ...candidate, bbox,
        order: split ? candidate.order + "." + i : candidate.order,
        start:part.start, end:next ? operators[next.index-1].end : candidate.end,
        startOperatorIndex:part.index, endOperatorIndex:next ? next.index-1 : candidate.endOperatorIndex,
        extra:{
          strokePoints:part.points, curveStarts:part.curves, strokeRadius:pad, penVersion:candidate.penVersion,
          ...(part.rect ? { strokeRect:true } : {}),
          ...(split ? { strokePart: next ? "inner" : "last" } : {})
        }
      });
    }
    return result;
  }

  // Recognise runs of pen lettering, without inferring Unicode. Each selection
  // owns only its original intervals, never the material between those intervals.
  function groupCadLettering(objects, source) {
    // Preserve the contour only for compact filled lettering (e.g. balloons).
    // It is used for recognition, never to split or repaint a filled path.
    function contour(part) {
      if (!/^f\*?$/i.test(part.originalOperator) || part.rangeEnd-part.rangeStart>8192) return;
      const points = [];
      const { operators } = App.tokenizeNativePdfContent(source.slice(part.rangeStart, part.rangeEnd));
      for (const op of operators) {
        if (op.name === "m" && points.length) return;
        if (op.name === "m" || op.name === "l") {
          const [x,y] = numericOperands(op);
          const point = App.transformPdfPoint(part.ctm, x, y);
          points.push(point.x, point.y);
        } else if (!["h","f","F","f*"].includes(op.name)) return;
      }
      if (points.length >= 4) return points.concat(points.slice(0,2));
    }

    const groups = new Map(), used = new Set();
    const positions = new Map(objects.map((object,index)=>[object,index]));
    function collect(items, verticalLettering = false) {
      items.sort((a,b) => a.rangeStart-b.rangeStart);
      const first = items[0];
      let bboxPdf = boundsToBox(items.reduce((bounds,o) => includeBox(bounds,o.bboxPdf), null));
      if (first.strokePoints && items.length>2 && bboxPdf.w>bboxPdf.h*1.5) {
        const {x,y,w,h} = bboxPdf;
        const last = positions.get(items.at(-1));
        // Include small inner dots drawn between the other pen strokes, and
        // compact filled superscripts immediately following the run.
        const members = new Set(items);
        for (let i=positions.get(first)+1; i<=Math.min(last+6,objects.length-1); i++) {
          const o=objects[i], b=o.bboxPdf;
          if (members.has(o) || used.has(o)) continue;
          if (i<=last) {
            if (o.penVersion!==first.penVersion || o.strokeRadius!==first.strokeRadius || b.w>h*.25 || b.h>h*.25 ||
                b.x<x || b.x+b.w>x+w || b.y<y || b.y+b.h>y+h) continue;
          } else if (!/^f\*?$/i.test(o.originalOperator) || b.x<x+w || b.x+b.w>x+w+h*.6 ||
              b.y<y+h*.45 || b.y+b.h>y+h*1.15) break;
          items.push(o);
          bboxPdf=boundsToBox(includeBox(boxToBounds(bboxPdf),b));
        }
        items.sort((a,b)=>a.rangeStart-b.rangeStart);
      }
      const vectorParts = items.map(({rangeStart,rangeEnd,segmentFingerprint,ctm,strokePart,
        originalOperator,strokePoints,strokeRadius,bboxPdf,id,vectorPaint}) => ({
        rangeStart,rangeEnd,segmentFingerprint,ctm,strokePart,originalOperator,strokePoints,strokeRadius,bboxPdf,id,vectorPaint
      }));
      for (const part of vectorParts) {
        if (!part.strokePoints) part.contourPoints = contour(part);
      }
      groups.set(first, {
        ...first, id:first.id+"-lettering", kind:"text", label:"Testo vettoriale",
        strokePoints:undefined, strokePart:undefined, strokeRadius:undefined,
        bboxPdf, vectorParts, verticalLettering
      });
      items.forEach(item => used.add(item));
    }

    const pens = new Map();
    const dividers = objects.filter(o=>o.strokePoints?.length===4 && o.bboxPdf.h>o.bboxPdf.w*6)
      .map(o=>o.bboxPdf).sort((a,b)=>a.x-b.x);
    function separates(row,item) {
      let lo=0, hi=dividers.length;
      while(lo<hi) {
        const mid=(lo+hi)>>1;
        if(dividers[mid].x<row.right) lo=mid+1;
        else hi=mid;
      }
      for(let i=lo; i<dividers.length && dividers[i].x<item.x; i++) {
        const d=dividers[i];
        if(d.y<=row.bottom && d.y+d.h>=row.top) return true;
      }
      return false;
    }
    for (const [index, o] of objects.entries()) {
      if (!o.strokePoints || o.strokeRect) continue;
      const {x,y,w,h} = o.bboxPdf;
      const r = o.strokeRadius;
      // A single filled character inside a circular reference balloon.
      if (o.strokePoints.length >= 24 && Math.abs(w-h) < w*0.07 && w > 8) {
        const cx=x+w/2, cy=y+h/2;
        const ring=o.strokePoints.every((v,i,p) => i%2 || Math.abs(Math.hypot(v-cx,p[i+1]-cy)-w/2+r)<w*0.055);
        const inside=[];
        for (let j=index+1; ring && j<objects.length && j<=index+32; j++) {
          const obj=objects[j], b=obj.bboxPdf;
          if (!/^([fF]|f\*)$/.test(obj.originalOperator) || b.x<x+.17*w || b.y<y+.17*h ||
              b.x+b.w>x+.83*w || b.y+b.h>y+.83*h) break;
          inside.push(obj);
        }
        const ink=boundsToBox(inside.reduce((bounds,item)=>includeBox(bounds,item.bboxPdf),null));
        if (ink && ink.h>h*.25 && ink.w>w*.15 && Math.abs(ink.x+ink.w/2-cx)<w*.1 &&
            Math.abs(ink.y+ink.h/2-cy)<h*.1 && inside.length>1) collect(inside);
      }
      if (Math.max(w,h)>Math.min(72,86*r)) continue;
      if (!pens.has(r)) pens.set(r,[]);
      pens.get(r).push(o);
    }

    for (const [radius,pen] of pens) {
      if (pen.length<4) continue;
      // Find recurring letter heights for this pen. Exclude long rules,
      // hatch strokes, isolated decorations and mechanical outlines.
      const heights=new Map();
      for (const o of pen) {
        const {w,h}=o.bboxPdf;
        if (h<radius*8 || w>h*1.1 || o.strokePoints.length<6) continue;
        const key=Math.round(h/(radius*1.5));
        heights.set(key,(heights.get(key)||0)+1);
      }
      const peaks=[...heights].filter(([,n])=>n>=3).map(([k])=>k*radius*1.5);
      if (!peaks.length) continue;
      const regular=pen.filter(o=>o.strokePoints.length>=6 && o.bboxPdf.w<=o.bboxPdf.h*1.1 &&
        peaks.some(h=>Math.abs(o.bboxPdf.h-h)<h*.12));
      const dense=regular.length>=14 && regular.length>pen.length*.34;

      function scan(vertical) {
        const rows=[];
        const strokes=pen.filter(o=>!used.has(o)).map(o=>{
          const {x,y,w,h}=o.bboxPdf;
          return vertical ? {o,x:y,y:x,w:h,h:w} : {o,x,y,w,h};
        }).sort((a,b)=>a.x-b.x || b.h-a.h);
        let active=[];
        for (const item of strokes) {
          const {x,y,w,h}=item;
          if (w>radius*48 || h>radius*80) continue;
          let best=null, score=Infinity;
          active=active.filter(row=>x-row.right<=Math.max(row.size,h)*1.32);
          // On very dense hatch drawings, prefer individual vectors over
          // expensive guesses across hundreds of concurrent baselines.
          if (active.length > 256) return;
          for (const row of active) {
            const size=Math.max(h,row.size);
            const gap=x-row.right;
            const bottom=Math.min(row.bottom,y), top=Math.max(row.top,y+h);
            const offset=Math.abs((y+h/2)-(row.top+row.bottom)/2);
            if (top-bottom>size*1.46 || offset>size*.77 || gap>size*1.32 ||
                (gap>size*.45 && Math.min(h,row.size)<size*.27 && w>size*.7 && y<row.top-size*.3)) continue;
            const last=row.items.at(-1).o;
            if (last.penVersion!==item.o.penVersion) continue;
            if (gap>0 && (Math.abs(last.rangeEnd-item.o.rangeStart)>2000 ||
                (!vertical && separates(row,item)))) continue;
            const distance=Math.max(0,gap)+offset;
            if (distance<score) { score=distance; best=row; }
          }
          if (!best) {
            best={left:x,right:x,bottom:y,top:y+h,size:h,items:[]};
            rows.push(best);
            active.push(best);
          }
          best.items.push(item);
          best.right=Math.max(best.right,x+w);
          best.bottom=Math.min(best.bottom,y);
          best.top=Math.max(best.top,y+h);
          best.size=Math.max(best.size,h);
        }
        // Dots, accents and crossbars can precede their stems in drawing order.
        if (!vertical && dense) {
          const marks=rows.filter(row=>row.size<radius*7);
          const bases=rows.filter(row=>row.size>=radius*7);
          let cursor=0;
          for (const mark of marks) {
            while(cursor<bases.length && bases[cursor].right<mark.left-radius*5) cursor++;
            for(let i=cursor;i<bases.length && bases[i].left<mark.right+radius*5;i++) {
              const base=bases[i];
              if (mark.items[0].o.penVersion!==base.items[0].o.penVersion || mark.left<base.left-radius*5 || mark.right>base.right+radius*5 ||
                  mark.bottom<base.bottom-base.size*.27 || mark.top>base.top+base.size*.27) continue;
              for (const item of mark.items) base.items.push(item);
              mark.items=[];
              break;
            }
          }
        }
        for (const row of rows) {
          if (row.items.length===2 && row.items.every(t=>t.o.strokePoints.length>24 &&
              Math.abs(t.w-t.h)<t.w*.1 && Math.abs(t.x+t.w/2-(row.left+row.right)/2)<radius)) continue;
          if (row.items.some(t=>used.has(t.o))) continue;
          const size=row.top-row.bottom;
          const major=row.items.filter(t=>t.h>=size*.52 && t.w<=size*1.1 && t.o.strokePoints.length>=6);
          const aligned=major.filter(t=>peaks.some(h=>Math.abs(t.h-h)<h*.15));
          if (vertical) {
            if (!dense || aligned.length<4 || row.right-row.left<size*3) continue;
          } else if (dense) {
            if (!major.length || (!aligned.length && major.length<2)) continue;
          } else if (aligned.length<3 || row.right-row.left<size*1.5 ||
                     major.length<row.items.length*.45 || row.items.some(t=>t.w>size*1.15)) continue;
          collect(row.items.map(t=>t.o), vertical);
        }
      }
      scan(true);
      scan(false);
    }
    return objects.filter(o=>!used.has(o)||groups.has(o)).map(o=>groups.get(o)||o);
  }

  function finalizeNativeCandidates(source, operators, candidates, scopeMap, streamIndex) {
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
        if (candidate.extra?.strokePart || scope.hasText || scope.drawables.size !== 1) continue;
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

      // Split text runs already exclude q/Q and cm. Scanning the entire BT
      // block once per run would make long multi-line pages quadratic.
      if (!isolatedByScope && !candidate.extra?.textSpan &&
          !pathRangeCanBeWrapped(operators, candidate.startOperatorIndex, candidate.endOperatorIndex)) {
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
        originalOperator: candidate.originalOperator || null,
        ...candidate.extra
      });
    }

    finalized.sort((left, right) => left.rangeStart - right.rangeStart);
    return finalized.filter((candidate, index) => {
      const previous = finalized[index - 1];
      return !previous || candidate.rangeStart >= previous.rangeEnd;
    });
  }

  App.analyzeNativePdfContentStream = function analyzeNativePdfContentStream(source, xObjects = new Map(), streamIndex = 0, fonts = new Map(), options = {}) {
    const tokenized = options.tokenized || App.tokenizeNativePdfContent(source);
    if (tokenized.unsupported) {
      return { objects: [], unsupported: true, reason: tokenized.reason };
    }

    const initialState = options.initialState || {};
    const operators = tokenized.operators;
    const scopesById = new Map();
    const scopeStack = [];
    const candidates = [];
    const graphicsStack = Array.isArray(initialState.graphicsStack)
      ? initialState.graphicsStack.map(saved => ({
        ctm: Array.isArray(saved.ctm) ? [...saved.ctm] : [...IDENTITY_MATRIX],
        lineWidth: saved.lineWidth ?? 1, stroke: saved.stroke, fill: saved.fill,
        clipBounds: cloneBounds(saved.clipBounds),
        textState: snapshotTextState(saved.textState)
      }))
      : [];
    let ctm = Array.isArray(initialState.ctm) ? [...initialState.ctm] : [...IDENTITY_MATRIX];
    let lineWidth = initialState.lineWidth ?? 1;
    let { stroke = "#000000", fill = "#000000" } = initialState;
    let clipBounds = cloneBounds(initialState.clipBounds) || boxToBounds(options.pageBox);
    let inText = false;
    let path = null;
    let clipPending = false;
    let candidateOrder = 0;
    let penVersion = 0;
    let textCandidateOrder = 0;
    let textState = createTextState(initialState.textState);
    let textBlock = null;

    const markTextInScopes = () => {
      for (const scope of scopeStack) scope.hasText = true;
    };

    const addCandidateToScopes = (candidate, scopeIds) => {
      for (const id of scopeIds) {
        const scope = scopesById.get(id);
        scope?.drawables.add(candidate.order);
      }
    };

    for (let operatorIndex = 0; operatorIndex < operators.length; operatorIndex += 1) {
      const operation = operators[operatorIndex];
      const name = operation.name;

      if (/^(?:RG|rg|G|g|K|k|SCN?|scn?|CS|cs)$/.test(name)) {
        const values = numericOperands(operation);
        const channels = name.toLowerCase() === "g" ? Array(3).fill(values[0]) :
          name.toLowerCase() === "rg" ? values : [];
        const color = channels.length === 3 && channels.every(Number.isFinite)
          ? "#" + channels.map(n => Math.round(Math.max(0, Math.min(1, n))*255).toString(16).padStart(2,"0")).join("")
          : null;
        if (name === name.toUpperCase()) stroke = color;
        else fill = color;
      }
      if (name === "gs") lineWidth = null;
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
          runs: [],
          paintVersion: 0,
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
          const runs = textBlock.runs;
          if (runs.length<2 || textBlock.keepTogether) {
            if (runs.length===1 && !textBlock.keepTogether) candidate.extra = fieldMetadata(runs[0]);
            candidates.push(candidate);
            addCandidateToScopes(candidate, candidate.scopeIds);
          } else {
            for (const [index,run] of runs.entries()) {
              const piece = {
                ...candidate, order:candidate.order+"."+index,
                start:run.start, end:run.end, bbox:boundsToBox(run.bounds),
                originalOperator:"text-run",
                extra:{...fieldMetadata(run), textSpan:{
                  before:run.cursor, after:run.after,
                  startsInArray:run.startsInArray, endsInArray:run.endsInArray
                }}
              };
              candidates.push(piece);
              addCandidateToScopes(piece,piece.scopeIds);
            }
          }
        }
        inText = false;
        textBlock = null;
        path = null;
        continue;
      }

      if (inText) {
        textBlock.operation = operation;
        if (name==="'" || name==='"') textBlock.beforeShow = textCursor(textState);
        if (/^(?:rg|RG|k|K|g|G|scn?|SCN?|gs|BDC|BMC|EMC)$/.test(name)) textBlock.paintVersion++;
        if (name==="q" || name==="Q" || name==="cm") textBlock.keepTogether = true;
        updateTextState(operation, textState, ctm, fonts, textBlock);
        continue;
      }

      if (name === "q") {
        graphicsStack.push({
          ctm: [...ctm],
          lineWidth, stroke, fill,
          clipBounds: cloneBounds(clipBounds),
          textState: snapshotTextState(textState)
        });
        const scope = {
          id: `scope-${streamIndex}-${operation.start}-${scopesById.size}`,
          start: operation.start,
          end: -1,
          ctmBefore: [...ctm],
          hasText: false,
          drawables: new Set()
        };
        scopesById.set(scope.id,scope);
        scopeStack.push(scope);
        continue;
      }

      if (name === "Q") {
        const saved = graphicsStack.pop();
        if (saved) {
          ctm = saved.ctm;
          lineWidth = saved.lineWidth;
          stroke = saved.stroke; fill = saved.fill;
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

      if (/^(RG|G|K|CS|SCN?|gs|BDC|BMC|EMC)$/.test(name)) penVersion++;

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
          const pad = isStroke ? Math.max(0.25, (lineWidth ?? 1) * Math.max(scaleX, scaleY) / 2) : 0;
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
              penVersion,
              requiresIsolatedScope: !!path.hasClip
            };
            for (const part of strokeCandidates(candidate, operators, pad, clipBounds)) {
              // Never wrap a clip or split a path containing state changes.
              const end = part.endOperatorIndex + (part.extra?.strokePart === "inner" ? 1 : 0);
              if (!path.hasClip && operators.slice(part.startOperatorIndex, end).every(op => PATH_BUILD_OPERATORS.has(op.name))) {
                part.extra = { ...part.extra, vectorPaint: {
                  stroke, fill, lineWidth, matrix: path.ctm.slice(0, 4)
                }};
              }
              candidates.push(part);
              addCandidateToScopes(part, part.scopeIds);
            }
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
      objects: groupCadLettering(finalizeNativeCandidates(source, operators, candidates, scopesById, streamIndex), source),
      unsupported: false,
      reason: null,
      finalState: {
        ctm: [...ctm],
        lineWidth, stroke, fill,
        clipBounds: cloneBounds(clipBounds),
        textState: snapshotTextState(textState),
        graphicsStack: graphicsStack.map(saved => ({
          ctm: [...saved.ctm],
          lineWidth: saved.lineWidth, stroke: saved.stroke, fill: saved.fill,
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

      // CID fonts encode advances as either consecutive widths or ranges.
      if (codeBytes===2) {
        const list=getDictionaryEntry(metricsSource, "W", libs);
        let i=0;
        while (i<(list?.size?.() || 0) && widths.size<65536) {
          const start=getPdfNumericValue(list.lookup(i++));
          const next=list.lookup(i++);
          if (!Number.isInteger(start) || start<0 || start>65535) break;
          if (next instanceof libs.PDFArray) {
            for(let j=0; j<next.size() && start+j<65536; j++) widths.set(start+j,getPdfNumericValue(next.lookup(j)));
          } else {
            const end=getPdfNumericValue(next);
            const width=getPdfNumericValue(list.lookup(i++));
            if (!Number.isInteger(end) || end<start || end>65535) break;
            for(let code=start; code<=end; code++) widths.set(code,width);
          }
        }
      } else if (!widths.size && libs.StandardFontEmbedder && Object.values(libs.StandardFonts || {}).includes(baseFont.slice(1))) {
        const standard=libs.StandardFontEmbedder.for(baseFont.slice(1));
        for (let code=32;code<=126;code++) {
          try { widths.set(code,standard.widthOfTextAtSize(String.fromCharCode(code),1000)); }
          catch { /* Symbol or unavailable encoding */ }
        }
      }
      const defaultWidth = getPdfNumericValue(getDictionaryEntry(metricsSource, "DW", libs))
        ?? (codeBytes===2 ? 1000 : descriptorMetrics.missingWidth);
      metadata.set(resourceName.toString(), {
        fontDict, metricsSource, subtype,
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

  // Only invert explicit, unambiguous single-character mappings. A ToUnicode
  // CMap is data, never executable PostScript. Skip ligatures and surrogates.
  function readUnicodeMap(stream, libs) {
    const bytes = decodePdfStream(stream, libs);
    if (bytes.length > 4194304) return null;
    const source = pdfBytesToString(bytes).replace(/%[^\r\n]*/g, "");
    if (/\busecmap\b/.test(source)) return null;
    const result = new Map();
    const hex = token => /^<(?:[\da-f]{2}){1,2}>$/i.test(token) ? parseInt(token.slice(1,-1),16) : NaN;
    let budget = 65536;
    for (const block of source.matchAll(/\bbeginbf(char|range)\b([\s\S]*?)\bendbf\1\b/g)) {
      const tokens = block[2].match(/<[^<>]*>|\[|\]|[^\s<>\[\]]+/g) || [];
      let i = 0;
      while (i < tokens.length) {
        const first = hex(tokens[i++]);
        const last = block[1] === "char" ? first : hex(tokens[i++]);
        if (!(first <= last) || (budget -= last-first+1) < 0) return null;
        const array = tokens[i] === "[";
        const base = hex(tokens[i++]);
        for (let code=first; code<=last; code++) {
          const point = array ? hex(tokens[i++]) : base + code-first;
          if (result.has(code)) return null;
          if (point >= 32 && point <= 0xfffc && !(point >= 0x7f && point < 0xa0) &&
              !(point >= 0xd800 && point <= 0xf8ff)) result.set(code,String.fromCharCode(point));
        }
        if (array && tokens[i++] !== "]") return null;
      }
    }
    return result;
  }

  const unavailableText = "Impossibile modificare questa scritta mantenendo il font originale.";
  function textAlphabet(font, libs) {
    if (!font) throw new Error(unavailableText);
    if (font.alphabet) return font.alphabet;
    const {fontDict, baseFont, subtype, widths, codeBytes} = font;
    const encoding = getDictionaryEntry(fontDict,"Encoding",libs)?.toString();
    const unicode = getDictionaryEntry(fontDict,"ToUnicode",libs);
    const name = baseFont.slice(1);
    const standard = /^(Helvetica|Courier|Times)(-|$)/.test(name) &&
      Object.values(libs.StandardFonts || {}).includes(name) &&
      !getDictionaryEntry(fontDict,"FontDescriptor",libs);
    let mapping;
    if (standard && !unicode && encoding === "/WinAnsiEncoding") {
      const embedder = libs.StandardFontEmbedder.for(name);
      mapping = new Map();
      for (const point of embedder.encoding.supportedCodePoints) {
        const char = String.fromCodePoint(point);
        const code = embedder.encoding.encodeUnicodeCodePoint(point).code;
        mapping.set(code,char);
        if (!widths.has(code)) widths.set(code,embedder.widthOfTextAtSize(char,1000));
      }
    } else if (unicode && (subtype === "/TrueType" || subtype === "/Type1" ||
        (subtype === "/Type0" && encoding === "/Identity-H"))) {
      const descriptor = getDictionaryEntry(font.metricsSource,"FontDescriptor",libs);
      if (["FontFile","FontFile2","FontFile3"].some(key => getDictionaryEntry(descriptor,key,libs))) {
        mapping = readUnicodeMap(unicode,libs);
      }
    }
    if (!mapping?.size) throw new Error(unavailableText);
    const glyphs = new Map(), byCode = new Map();
    for (const [code,char] of mapping) {
      const width = widths.get(code);
      if (!(width > 0) || code >= 256**codeBytes || !code) continue;
      const hex = code.toString(16).padStart(2*codeBytes,"0");
      const glyph = {hex,width,space:codeBytes===1 && code===32};
      byCode.set(code,glyph);
      glyphs.set(char, glyphs.has(char) ? null : glyph);
    }
    return font.alphabet = {mapping,glyphs,byCode};
  }

  function fieldFromSegment(object, segment, fonts) {
    const spec = object.textSource;
    if (!spec || object.kind !== "text" || object.vectorParts || object.deleted ||
        fingerprintSource(segment) !== object.segmentFingerprint ||
        !(object.rangeStart <= spec.start && spec.start < spec.end && spec.end <= object.rangeEnd)) {
      throw new Error(unavailableText);
    }
    const font = fonts.get(spec.fontName);
    const alphabet = textAlphabet(font, window.PDFLib || App.libs);
    let glyphs = alphabet.glyphs;
    const raw = segment.slice(spec.start-object.rangeStart,spec.end-object.rangeStart);
    const parsed = App.tokenizeNativePdfContent(spec.array ? "["+raw+"] TJ" : raw);
    const operation = parsed.operators[0];
    if (parsed.unsupported || parsed.operators.length !== 1 || operation.name !== (spec.array ? "TJ" : "Tj")) {
      throw new Error(unavailableText);
    }
    const chars = [], kerning = [];
    let adjustment = 0;
    for (const part of getTextShowParts(operation)) {
      if (Number.isFinite(part.adjustment)) { adjustment += part.adjustment; continue; }
      if (part.bytes.length % font.codeBytes) throw new Error(unavailableText);
      for (const code of getFontGlyphCodes(part.bytes,font)) {
        const char = alphabet.mapping.get(code);
        const glyph = alphabet.byCode.get(code);
        if (!glyph) throw new Error(unavailableText);
        // Some fonts map both ordinary and tabular digits to the same
        // Unicode value. Resolve only the variant present in this field.
        if (glyphs.get(char) === null) {
          if (glyphs === alphabet.glyphs) glyphs = new Map(glyphs);
          glyphs.set(char,glyph);
        }
        if (glyphs.get(char) !== glyph) throw new Error(unavailableText);
        kerning.push(adjustment);
        chars.push(char);
        adjustment = 0;
      }
    }
    if (!chars.join("").trim()) throw new Error(unavailableText);
    return {original:chars.join(""), kerning, glyphs, spec, name:font.baseFont.replace(/^\/(?:[A-Z]{6}\+)?/,"")};
  }

  App.readNativePdfTextField = function(doc,pageIndex,object) {
    App.assertNativePdfUnprotected(doc);
    const page = doc.getPage(pageIndex);
    const streams = getPageContentStreams(page,App.libs);
    const source = object.joinedStreams ? streams.map(item=>pdfBytesToString(item.bytes)).join("\n")
      : pdfBytesToString(streams[object.streamIndex].bytes);
    const fonts = getFontMetadata(page.node.Resources(),doc,App.libs);
    return fieldFromSegment(object,source.slice(object.rangeStart,object.rangeEnd),fonts);
  };

  // Reuse the same font resource and all graphics/text state. Preserve the
  // original pair adjustments on the unmodified prefix and suffix.
  function encodeLine(field,value) {
    if (typeof value !== "string" || !value.trim()) throw new Error("Inserisci il testo o usa Elimina per rimuoverlo.");
    const {original,kerning,glyphs,spec} = field;
    let prefix = 0, suffix = 0;
    while (prefix < value.length && value[prefix] === original[prefix]) prefix++;
    while (suffix < Math.min(original.length,value.length)-prefix &&
           value.at(-1-suffix) === original.at(-1-suffix)) suffix++;
    let body = "<", advance = 0, i = 0;
    for (const char of value) {
      const glyph = glyphs.get(char);
      if (!glyph) throw new Error("Carattere non disponibile nel font originale «"+char+"».");
      const adjust = i < prefix ? kerning[i] :
        i > value.length-suffix ? kerning[original.length-value.length+i] : 0;
      if (adjust) body += "> "+formatPdfNumber(adjust)+" <";
      body += glyph.hex;
      advance += glyph.width - adjust + 1000*(spec.charSpacing + (glyph.space ? spec.wordSpacing : 0))/spec.fontSize;
      i++;
    }
    return {body:body+">",advance};
  }

  App.prepareNativePdfTextEdit = function(field,value) {
    const {spec,original} = field;
    const before = encodeLine(field,original);
    const after = encodeLine(field,value);
    const correction = after.advance-before.advance;
    const width = spec.width + correction*spec.fontSize*spec.scale/1000;
    if (!(width>0 && Number.isFinite(width))) throw new Error(unavailableText);
    return {body:after.body,correction,width};
  };

  function replaceTextOperand(edit, segment, fonts) {
    const field = fieldFromSegment(edit,segment,fonts);
    const {body,correction} = App.prepareNativePdfTextEdit(field,edit.textValue);
    const {start,end,array} = field.spec;
    // TJ advances the text cursor without touching the line origin. Restore
    // the old advance so a neighbouring run starts at its original position.
    const adjusted = body + (edit.textSpan && correction ? " "+formatPdfNumber(correction) : "");
    const operand = array ? adjusted+" " : "["+adjusted+"] TJ";
    return segment.slice(0,start-edit.rangeStart)+operand+segment.slice(end-edit.rangeStart);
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

  App.nativePdfProtectionError = function nativePdfProtectionError() {
    const error = new Error("Il rilevamento degli oggetti è disattivato sui PDF protetti.");
    error.code = "ENCRYPTED_NATIVE_EDIT_UNSUPPORTED";
    return error;
  };

  App.assertNativePdfUnprotected = function assertNativePdfUnprotected(doc) {
    if (doc?.isEncrypted || doc?.context?.trailerInfo?.Encrypt) throw App.nativePdfProtectionError();
  };

  App.inspectNativePdfPageInDocument = function inspectNativePdfPageInDocument(doc, pageIndex = 0) {
    App.assertNativePdfUnprotected(doc);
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

    // PDF /Contents arrays form one logical sequence, even across a move,
    // a line or an open text object. Keep legacy offsets for single streams.
    const joined = streams.length > 1 ? streams.map(record => pdfBytesToString(record.bytes)).join("\n") : null;
    const tokenized = joined !== null ? App.tokenizeNativePdfContent(joined) : null;
    const records = tokenized && !tokenized.unsupported
      ? [{ streamIndex: 0, joined, tokenized }] : streams;
    for (const record of records) {
      const source = record.joined ?? pdfBytesToString(record.bytes);
      const result = App.analyzeNativePdfContentStream(source, xObjects, record.streamIndex, fonts, {
        tokenized: record.tokenized,
        initialState: analysisState,
        pageBox
      });
      if (result.unsupported) {
        warnings.push(`Flusso ${record.streamIndex + 1}: immagine inline non terminata o ambigua; gli altri flussi restano disponibili.`);
        continue;
      }
      for (const object of result.objects) {
        if (record.joined != null) object.joinedStreams = true;
        objects.push(object);
      }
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
    if (App.isNativePdfProtected?.(pageInfo)) throw App.nativePdfProtectionError();
    const doc = await App.libs.PDFDocument.load(pageInfo.sourceBytes, {
      ignoreEncryption: true,
      updateMetadata: false,
      parseSpeed: 500
    });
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

  App.isNativePdfObjectEdited = object => object?.nativeCopy ? !object.deleted : object?.deleted || !!object?.vectorStyle || typeof object?.textValue === "string" ||
    App.isNativePdfObjectTransformed(object);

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

  // The CTM can be set inside an isolated q/Q range. Use the actual path
  // matrix, not the range's initial CTM. Width is in local PDF units.
  App.vectorWidthScale = object => {
    const [a,b,c,d] = object.vectorPaint.matrix;
    const [e,f,g,h] = App.getNativePdfObjectTransform(object);
    const x = e*a+g*b, y = f*a+h*b, u = e*c+g*d, v = f*c+h*d;
    const scale = Math.hypot(x,y);
    if (!scale || Math.abs(scale-Math.hypot(u,v)) > scale*1e-5 ||
        Math.abs(x*u+y*v) > scale*scale*1e-5) return null;
    return scale * 25.4 / 72;
  };

  function styledVector(edit, source) {
    const style = edit.vectorStyle;
    if (!style || edit.deleted) return source;
    const {operators, unsupported} = App.tokenizeNativePdfContent(source);
    const inner = edit.strokePart === "inner";
    const paint = operators.filter(op => PATH_PAINT_OPERATORS.has(op.name) && op.name !== "n");
    const fail = () => { throw new Error("Impossibile isolare lo stile di questo tracciato."); };
    if (unsupported || edit.kind !== "vector" || paint.length !== (inner ? 0 : 1)) fail();
    const op = inner ? { name:"S", start:source.length, end:source.length } : paint[0];
    const end = inner ? operators.length : operators.indexOf(op);
    let start = end;
    while (start && PATH_BUILD_OPERATORS.has(operators[start-1].name)) start--;
    if (start === end || !["m","re"].includes(operators[start].name)) fail();
    const from = operators[start].start;
    const stroke = style.stroke === undefined ? /[SsBb]/.test(op.name) : style.stroke !== null;
    const fill = style.fill === undefined ? /[fFbB]/.test(op.name) : style.fill !== null;
    if (!stroke && !fill) fail();
    const commands = ["q"];
    for (const [color, command] of [[style.stroke,"RG"],[style.fill,"rg"]]) {
      if (color == null) continue;
      if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) fail();
      commands.push(color.slice(1).match(/../g).map(pair => formatPdfNumber(parseInt(pair,16)/255)).join(" ")+" "+command);
    }
    if (style.width !== undefined) {
      if (!Number.isFinite(style.width) || style.width < 0 || style.width > 100000) fail();
      commands.push(formatPdfNumber(style.width)+" w");
    }
    commands.push(source.slice(from,op.start));
    if (/^[sb]/.test(op.name)) commands.push("h");
    commands.push(fill ? (stroke ? "B" : "f") + (op.name.endsWith("*") ? "*" : "") : "S", "Q");
    return source.slice(0,from)+"\n"+commands.join("\n")+"\n"+source.slice(op.end);
  }

  // Paint a duplicate at its source, before the original changes any state.
  // Never reuse an already edited segment: every instance has its own text
  // and transform. A partial TJ or polyline must be closed before q/cm.
  function paintNativeCopy(copy, segment) {
    const local = localTransformForCtm(copy.ctm,App.getNativePdfObjectTransform(copy));
    const transform = local.map(formatPdfNumber).join(" ")+" cm";
    const span = copy.textSpan;
    if (span) {
      const cursor = renderCursor(span.before);
      const body = (span.startsInArray ? "[" : "")+segment+(span.endsInArray ? "] TJ" : "");
      return [span.startsInArray ? "] TJ" : "", "ET", "q", transform, "BT",
        cursor, body, "ET", "Q", "BT", cursor, span.startsInArray ? "[" : ""].join("\n");
    }
    return ["",copy.strokePart ? "S" : "", "q", transform, segment,
      copy.strokePart === "inner" ? "S" : "", "Q", ""].join("\n");
  }

  // Page-local resource names and byte ranges cannot be applied to another
  // page. Replay only the state leading to each selected range, and paint
  // the snapshot into a new, tightly bounded one-page PDF.
  App.buildNativeClipboardPdf = async function(doc,pageIndex,objects,viewport,box) {
    App.assertNativePdfUnprotected(doc);
    const libs = window.PDFLib || App.libs;
    const page = doc.getPage(pageIndex);
    const streams = getPageContentStreams(page,libs);
    const resources = page.node.Resources();
    const parts = objects.flatMap(object => object.vectorParts
      ? object.vectorParts.map(part=>({...object,...part})) : [object])
      .sort((a,b)=>a.rangeStart-b.rangeStart);
    if (!parts.length || !(box.w>0 && box.h>0) || (streams.length>1 && !parts.every(o=>o.joinedStreams))) {
      throw new Error("Selezione non trasferibile su un’altra pagina.");
    }
    const source = streams.map(s=>pdfBytesToString(s.bytes)).join("\n");
    const {operators,unsupported} = App.tokenizeNativePdfContent(source);
    if (unsupported) throw new Error("Flusso PDF non supportato.");
    const matrix = App.multiplyPdfMatrices([1,0,0,-1,-box.x,box.y+box.h],viewport);
    const lines = ["q",matrix.map(formatPdfNumber).join(" ")+" cm"];
    const state = new Set("q Q cm w J j M d ri i gs CS cs SC SCN sc scn G g RG rg K k BT ET Tc Tw Tz TL Tf Tr Ts Td TD Tm T*".split(" "));
    let next=0, depth=0, inText=false, fonts, path=[];
    for (const op of operators) {
      if (next===parts.length) break;
      // TJ arrays may contain several separate selectable text runs.
      while (next<parts.length && parts[next].rangeStart<op.end) {
        const part = parts[next++];
        let body = source.slice(part.rangeStart,part.rangeEnd);
        if (part.rangeStart<op.start || part.streamLength!==source.length ||
            fingerprintSource(body)!==part.segmentFingerprint) throw new Error("Oggetto PDF non più disponibile.");
        if (typeof part.textValue==="string") {
          fonts ||= getFontMetadata(resources,doc,libs);
          body = replaceTextOperand(part,body,fonts);
        }
        const paint = paintNativeCopy(part,body);
        lines.push(part.textSpan?.startsInArray ? "["+paint+"] TJ" : paint);
      }
      const raw = source.slice(op.start,op.end);
      if (state.has(op.name)) {
        lines.push(raw);
        if (op.name==="q") depth++;
        if (op.name==="Q") depth--;
        if (op.name==="BT") inText=true;
        if (op.name==="ET") inText=false;
      } else if (op.name==="'" || op.name==='"') {
        lines.push(removeTextPaintPreservingState(raw));
      } else if (PATH_BUILD_OPERATORS.has(op.name)) path.push(raw);
      else if (op.name==="W" || op.name==="W*") lines.push(path.join("\n"),op.name,"n");
      else if (PATH_PAINT_OPERATORS.has(op.name) || op.name==="n") path=[];
    }
    if (next!==parts.length || depth<0) throw new Error("Selezione PDF incompleta.");
    if (inText) lines.push("ET");
    lines.push("Q\n".repeat(depth+1));
    const content = lines.join("\n");
    const parsed = App.tokenizeNativePdfContent(content);
    if (parsed.unsupported) throw new Error("Impossibile trasferire la selezione.");
    const out = await libs.PDFDocument.create();
    const target = out.addPage();
    target.setSize(box.w,box.h);
    const copier = libs.PDFObjectCopier.for(doc.context,out.context);
    const used = out.context.obj({});
    const categories = new Map(Object.entries({
      Tf:"Font",Do:"XObject",gs:"ExtGState",CS:"ColorSpace",cs:"ColorSpace",
      sh:"Shading",SCN:"Pattern",scn:"Pattern",BDC:"Properties"
    }));
    for (const op of parsed.operators) {
      const category = categories.get(op.name);
      if (!category) continue;
      const name = op.operands.at(op.name==="Tf" ? -2 : -1)?.raw;
      if (!name?.startsWith("/")) continue;
      const key = libs.PDFName.of(name.slice(1));
      const resource = getDictionaryEntry(resources,category,libs)?.get(key);
      if (!resource) continue;
      const type = libs.PDFName.of(category);
      if (!used.has(type)) used.set(type,out.context.obj({}));
      if (!used.get(type).has(key)) used.get(type).set(key,copier.copy(resource));
    }
    target.node.set(libs.PDFName.of("Resources"),used);
    target.node.set(libs.PDFName.of("Contents"),out.context.register(out.context.flateStream(pdfStringToBytes(content))));
    return out.save({updateFieldAppearances:false});
  };

  App.applyNativePdfObjectsToDocument = function applyNativePdfObjectsToDocument(doc, pageIndex, nativeObjects = []) {
    const libs = App.libs;
    App.assertNativePdfUnprotected(doc);
    const edits = (nativeObjects || []).filter(App.isNativePdfObjectEdited);
    if (!edits.length) return false;

    const page = doc.getPage(pageIndex);
    if (!page) throw new Error("Pagina PDF non disponibile durante la modifica.");
    const streams = getPageContentStreams(page, libs);
    const editsByStream = new Map();
    let fonts;
    const joined = edits.some(edit => edit.joinedStreams);
    if (joined && edits.some(edit => !edit.joinedStreams || edit.streamIndex !== 0)) {
      throw new Error("Analisi degli oggetti PDF incompatibili.");
    }
    const parts = edits.flatMap(edit => edit.vectorParts
      ? edit.vectorParts.map(part => ({ ...edit, ...part })) : [edit]);
    for (const edit of parts) {
      if (!editsByStream.has(edit.streamIndex)) editsByStream.set(edit.streamIndex, []);
      editsByStream.get(edit.streamIndex).push(edit);
    }

    for (const [streamIndex, streamEdits] of editsByStream.entries()) {
      const record = streams[streamIndex];
      if (!record) throw new Error("Il content stream originale non corrisponde più alla pagina.");
      const source = joined ? streams.map(item => pdfBytesToString(item.bytes)).join("\n") : pdfBytesToString(record.bytes);

      const sorted = [...streamEdits].sort((left, right) => right.rangeStart - left.rangeStart);
      let previousStart = source.length + 1;
      const chunks = [];
      let tail = source.length;

      for (let i=0; i<sorted.length;) {
        const first = sorted[i];
        if (!Number.isInteger(first.rangeStart) || !Number.isInteger(first.rangeEnd) ||
            first.rangeStart < 0 || first.rangeEnd > source.length || first.rangeStart >= first.rangeEnd) {
          throw new Error("Riferimento all'oggetto PDF originale non più valido.");
        }
        if (first.rangeEnd > previousStart) throw new Error("Intervalli di oggetti PDF sovrapposti: modifica annullata.");
        let originalSegment = source.slice(first.rangeStart,first.rangeEnd);
        if (fingerprintSource(originalSegment) !== first.segmentFingerprint) {
          throw new Error("L'oggetto PDF originale è cambiato e non può essere modificato in sicurezza.");
        }

        // Consume a source range only once, regardless of how many copies
        // refer to it. Only one entry can modify the original itself.
        let edit = null;
        const copies = [];
        while (i<sorted.length && sorted[i].rangeStart === first.rangeStart) {
          const item = sorted[i++];
          if (item.streamLength !== source.length || item.rangeEnd !== first.rangeEnd ||
              item.segmentFingerprint !== first.segmentFingerprint) {
            throw new Error("Il riferimento non corrisponde all’oggetto originale.");
          }
          if (!item.nativeCopy) {
            if (edit) throw new Error("Intervalli di oggetti PDF sovrapposti: modifica annullata.");
            edit = item;
            continue;
          }
          let segment = originalSegment;
          if (typeof item.textValue === "string") {
            fonts ||= getFontMetadata(page.node.Resources(), page.doc, libs);
            segment = replaceTextOperand(item,originalSegment,fonts);
          }
          copies.push(paintNativeCopy(item,styledVector(item,segment)));
        }
        const unchanged = !edit;
        edit ||= first;
        const textEdit = !unchanged && !edit.deleted && typeof edit.textValue === "string";
        if (textEdit) {
          fonts ||= getFontMetadata(page.node.Resources(),page.doc,libs);
          originalSegment = replaceTextOperand(edit,originalSegment,fonts);
        }
        if (!unchanged) originalSegment = styledVector(edit, originalSegment);
        let replacement;
        // Finish earlier subpaths before changing the CTM. An erased final
        // close-and-stroke must not close the preceding open subpath.
        if (unchanged || (textEdit && !App.isNativePdfObjectTransformed(edit))) replacement = originalSegment;
        else if (edit.vectorStyle && !edit.deleted && !edit.strokePart && !App.isNativePdfObjectTransformed(edit)) replacement = originalSegment;
        else if (edit.textSpan) replacement = editTextRun(edit,originalSegment);
        else if (edit.strokePart && edit.deleted) replacement = edit.strokePart === "last" ? "\nS\n" : "\n";
        else if (edit.strokePart) {
          const local = localTransformForCtm(edit.ctm, App.getNativePdfObjectTransform(edit));
          replacement = `\nS\nq\n${local.map(formatPdfNumber).join(" ")} cm\n${originalSegment}\n${edit.strokePart === "inner" ? "S" : ""}\nQ\n`;
        } else if (edit.deleted) replacement = getDeletedNativePdfReplacement(edit, originalSegment);
        else {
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

        chunks.push(source.slice(edit.rangeEnd,tail),replacement,copies.join(""));
        tail = edit.rangeStart;
        previousStart = edit.rangeStart;
      }

      chunks.push(source.slice(0,tail));
      const modified = chunks.reverse().join("");
      const newDict = record.stream.dict.clone(doc.context);
      newDict.delete(libs.PDFName.of("Filter"));
      newDict.delete(libs.PDFName.of("DecodeParms"));
      newDict.delete(libs.PDFName.of("Length"));
      const replacementStream = libs.PDFRawStream.of(newDict, pdfStringToBytes(modified));
      const replacementRef = doc.context.register(replacementStream);

      if (joined) page.node.set(libs.PDFName.of("Contents"), replacementRef);
      else if (record.holder instanceof libs.PDFArray) record.holder.set(record.index, replacementRef);
      else record.holder.set(libs.PDFName.of("Contents"), replacementRef);
    }

    return true;
  };

  App.hasNativePdfObjectEdits = function hasNativePdfObjectEdits(pageInfo) {
    return (pageInfo?.nativePdfObjects || []).some(App.isNativePdfObjectEdited);
  };

  App.getNativePdfEditSignature = function getNativePdfEditSignature(pageInfo) {
    const signature = (pageInfo?.nativePdfObjects || [])
      .filter(App.isNativePdfObjectEdited)
      .map(object => `${object.id}:${JSON.stringify(object.textValue)}:${JSON.stringify(object.vectorStyle)}:${object.deleted ? 1 : 0}:${App.getNativePdfObjectTransform(object).map(formatPdfNumber).join(",")}`)
      .join("|");
    return fingerprintSource(signature);
  };

  App.getNativePdfRenderKey = function getNativePdfRenderKey(pageInfo) {
    const sourceKey = App.getPdfSourceKey?.(pageInfo) || pageInfo?.sourceId || "source";
    if (!App.hasNativePdfObjectEdits(pageInfo)) return sourceKey;
    return `${sourceKey}|native|${pageInfo.id}|${App.getNativePdfEditSignature(pageInfo)}`;
  };

  // Preview only. Append a fresh page dictionary and the edited streams to the
  // original byte range. Keep all original references (fonts, layers, links,
  // annotation IDs, page numbers). Never use incremental bytes for export.
  App.buildNativePreviewDelta = function buildNativePreviewDelta(doc, bytes, pageIndex, edits) {
    const libs = window.PDFLib || App.libs;
    App.assertNativePdfUnprotected(doc);
    const tail = pdfBytesToString(bytes.subarray(Math.max(0, bytes.length - 65536)));
    const previous = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail);
    const { Root, Info, ID } = doc.context.trailerInfo;
    if (!previous || !Number(previous[1]) || Number(previous[1]) >= bytes.length ||
        !(Root instanceof libs.PDFRef)) throw new Error("Indice PDF non compatibile con l’anteprima incrementale.");

    // pdf-lib drops xref streams and free entries from its object map. The
    // latest trailer's Size reserves those numbers too, including in PDFs
    // containing earlier incremental updates.
    const prev = Number(previous[1]);
    const header = pdfBytesToString(bytes.subarray(prev, prev + 65536));
    const trailer = header.startsWith("xref") ? tail.slice(tail.lastIndexOf("trailer")) : header.split("stream", 1)[0];
    const size = Number(/\/Size\s+(\d+)\b/.exec(trailer)?.[1]);
    if (!Number.isSafeInteger(size) || size <= 0 || size > 0x7fffffff ||
        !/^(?:xref\b|\d+\s+\d+\s+obj\b)/.test(header)) throw new Error("Trailer PDF non supportato.");

    // Keep the parsed source immutable even for pages sharing a Contents array.
    // The node resolves existing references in the source. All replacements
    // are registered exclusively in the temporary context.
    const page = doc.getPage(pageIndex);
    const node = page.node.clone();
    const contents = node.Contents();
    if (contents instanceof libs.PDFArray) node.set(libs.PDFName.of("Contents"), contents.clone());
    const context = libs.PDFContext.create();
    context.largestObjectNumber = Math.max(size - 1, doc.context.largestObjectNumber);
    context.assign(page.ref, node);
    const target = {context, getPage: () => ({node, doc})};
    App.applyNativePdfObjectsToDocument(target, pageIndex, edits);

    const xref = libs.PDFCrossRefSection.createEmpty();
    const parts = [];
    let length = 0;
    function append(part) {
      parts.push(part);
      length += typeof part === "string" ? part.length : part.sizeInBytes();
    }
    append("\n");
    for (const [ref, object] of context.enumerateIndirectObjects()) {
      xref.addEntry(ref, bytes.length + length);
      append(`${ref.objectNumber} ${ref.generationNumber} obj\n`);
      append(object);
      append("\nendobj\n");
    }
    const offset = bytes.length + length;
    append(xref);
    append("\n");
    append(libs.PDFTrailerDict.of(context.obj({
      Size: context.largestObjectNumber + 1, Root, Info, ID, Prev: prev
    })));
    append("\n");
    append(libs.PDFTrailer.forLastCrossRefSectionOffset(offset));
    const delta = new Uint8Array(length);
    let cursor = 0;
    for (const part of parts) {
      if (typeof part === "string") {
        delta.set(pdfStringToBytes(part), cursor);
        cursor += part.length;
      } else cursor += part.copyBytesInto(delta, cursor);
    }
    return delta;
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
      if (String(key).includes(`|native|${pageInfo.id}|`)) {
        App.disposeCachedPdfDocument?.(App.pdfCache.get(key));
        App.pdfCache.delete(key);
      }
    }
  };
})(window.PDFStudio);
