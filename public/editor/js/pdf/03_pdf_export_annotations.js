/* ==========================================================
   pdf/03_pdf_export_annotations.js
   Esportazione annotazioni
   ========================================================== */

(function (App) {
  App.exportNumber = function exportNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  };

  App.exportOpacity = function exportOpacity(value, fallback = 1) {
    return App.clamp?.(App.exportNumber(value, fallback), 0, 1) ?? Math.max(0, Math.min(1, App.exportNumber(value, fallback)));
  };


  App.exportShapeFillOpacity = function exportShapeFillOpacity(ann, fallback = 1) {
    const raw = ann?.opacity;
    if (raw === undefined || raw === null || raw === "") return App.exportOpacity(fallback, 1);
    return App.exportOpacity(raw, fallback);
  };

  App.exportPdfRotation = function exportPdfRotation(annOrAngle = 0) {
    const angle = typeof annOrAngle === "object"
      ? App.exportNumber(annOrAngle?.rotation, 0)
      : App.exportNumber(annOrAngle, 0);

    // L'interfaccia/canvas usa asse Y verso il basso: un angolo positivo appare orario.
    // Il PDF usa asse Y verso l'alto: per ottenere la stessa rotazione visiva serve invertire il segno.
    return -angle;
  };

  App.rotateExportScreenPoint = function rotateExportScreenPoint(point, center, angleDegrees = 0) {
    const angle = App.exportNumber(angleDegrees, 0) * Math.PI / 180;
    if (!angle) return { x: point.x, y: point.y };

    const dx = point.x - center.x;
    const dy = point.y - center.y;

    return {
      x: center.x + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: center.y + dx * Math.sin(angle) + dy * Math.cos(angle)
    };
  };

  App.exportScreenPointToPdf = function exportScreenPointToPdf(point, pageHeight) {
    return {
      x: App.exportNumber(point.x, 0),
      y: pageHeight - App.exportNumber(point.y, 0)
    };
  };

  App.getExportRotatedRectPdfPoints = function getExportRotatedRectPdfPoints(ann, pageHeight) {
    const x = App.exportNumber(ann.x, 0);
    const y = App.exportNumber(ann.y, 0);
    const w = Math.max(0.1, App.exportNumber(ann.w, 1));
    const h = Math.max(0.1, App.exportNumber(ann.h, 1));
    const angle = App.exportNumber(ann.rotation, 0);
    const center = { x: x + w / 2, y: y + h / 2 };

    return [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h }
    ].map(point => App.exportScreenPointToPdf(App.rotateExportScreenPoint(point, center, angle), pageHeight));
  };

  App.drawExportClosedPath = function drawExportClosedPath(page, points, options = {}) {
    if (!page || !Array.isArray(points) || points.length < 3) return false;
    if (typeof page.drawSvgPath !== "function") return false;

    const origin = points[0];
    const path = points
      .map((point, index) => {
        const localX = point.x - origin.x;
        const localY = origin.y - point.y;
        return `${index === 0 ? "M" : "L"} ${localX} ${localY}`;
      })
      .join(" ") + " Z";

    // drawSvgPath usa coordinate SVG locali con asse Y rivolto verso il basso.
    // L'origine esplicita mantiene i punti finali nelle coordinate PDF attese.
    page.drawSvgPath(path, { ...options, x: origin.x, y: origin.y });
    return true;
  };

  App.drawExportRotatedRectBorder = function drawExportRotatedRectBorder(page, ann, pageHeight, thickness, stroke) {
    const points = App.getExportRotatedRectPdfPoints(ann, pageHeight);
    const styleAnn = { ...ann };

    for (let i = 0; i < points.length; i++) {
      App.drawExportLineStyled(
        page,
        points[i],
        points[(i + 1) % points.length],
        thickness,
        stroke,
        styleAnn
      );
    }
  };

  App.drawExportSolidRectFill = function drawExportSolidRectFill(page, ann, pageHeight, fill, opacity) {
    if (!page || !ann || opacity <= 0) return;

    const x = App.exportNumber(ann.x, 0);
    const y = App.exportNumber(ann.y, 0);
    const w = Math.max(0.1, App.exportNumber(ann.w, 1));
    const h = Math.max(0.1, App.exportNumber(ann.h, 1));
    const rotation = App.exportNumber(ann.rotation, 0);
    const pdfColor = App.libs.rgb(fill.r, fill.g, fill.b);

    if (!rotation) {
      page.drawRectangle({
        x,
        y: pageHeight - y - h,
        width: w,
        height: h,
        color: pdfColor,
        opacity
      });
      return;
    }

    // PDF-lib può ignorare o spostare il fill chiuso di un rettangolo ruotato
    // a seconda del viewer. Per i rettangoli ruotati usiamo quindi SOLO un
    // riempimento vettoriale a scanline molto fitto, ruotato attorno al centro.
    // Non disegniamo anche il path pieno, per evitare lo sdoppiamento visto in export.
    const center = { x: x + w / 2, y: y + h / 2 };
    const step = Math.max(0.28, Math.min(0.6, Math.min(w, h) / 180));
    const thickness = Math.max(0.85, step * 2.2);
    const styleAnn = { strokeStyle: "solid", exportOpacity: opacity, lineOpacity: opacity };

    for (let yy = step / 2; yy < h; yy += step) {
      const p1 = { x, y: y + yy };
      const p2 = { x: x + w, y: y + yy };
      const rp1 = App.rotateExportScreenPoint(p1, center, rotation);
      const rp2 = App.rotateExportScreenPoint(p2, center, rotation);
      App.drawExportLineStyled(
        page,
        App.exportScreenPointToPdf(rp1, pageHeight),
        App.exportScreenPointToPdf(rp2, pageHeight),
        thickness,
        fill,
        styleAnn
      );
    }
  };

  App.getExportRotatedBoxPdfCenter = function getExportRotatedBoxPdfCenter(ann, pageHeight) {
    return {
      x: App.exportNumber(ann.x, 0) + App.exportNumber(ann.w, 1) / 2,
      y: pageHeight - App.exportNumber(ann.y, 0) - App.exportNumber(ann.h, 1) / 2
    };
  };

  App.getExportAnnotationScreenBox = function getExportAnnotationScreenBox(ann) {
    const x = App.exportNumber(ann?.x, 0);
    const y = App.exportNumber(ann?.y, 0);
    const w = Math.max(0.1, App.exportNumber(ann?.w, 1));
    const h = Math.max(0.1, App.exportNumber(ann?.h, 1));

    return {
      x,
      y,
      w,
      h,
      center: { x: x + w / 2, y: y + h / 2 },
      rotation: App.exportNumber(ann?.rotation, 0)
    };
  };

  App.exportAnnotationScreenPointToPdf = function exportAnnotationScreenPointToPdf(ann, point, pageHeight) {
    const box = App.getExportAnnotationScreenBox(ann);
    const rotatedPoint = box.rotation
      ? App.rotateExportScreenPoint(point, box.center, box.rotation)
      : point;

    return App.exportScreenPointToPdf(rotatedPoint, pageHeight);
  };

  App.drawExportTextBoxBackground = function drawExportTextBoxBackground(page, ann, pageHeight) {
    if (!ann?.bgEnabled && !ann?.borderEnabled) return;

    const rotation = App.exportNumber(ann.rotation, 0);
    const x = App.exportNumber(ann.x, 0);
    const y = App.exportNumber(ann.y, 0);
    const w = Math.max(0.1, App.exportNumber(ann.w, 1));
    const h = Math.max(0.1, App.exportNumber(ann.h, 1));
    const bg = App.hexToRgb01(ann.bgFill || "#ffffff");
    const border = App.hexToRgb01(ann.borderStroke || "#d71920");
    const borderWidth = Math.max(0, App.exportNumber(ann.borderWidth, 1));

    if (!rotation) {
      const options = {
        x,
        y: pageHeight - y - h,
        width: w,
        height: h
      };

      if (ann.bgEnabled) {
        options.color = App.libs.rgb(bg.r, bg.g, bg.b);
        options.opacity = App.exportOpacity(ann.bgOpacity, 1);
      }

      if (ann.borderEnabled && borderWidth > 0) {
        options.borderColor = App.libs.rgb(border.r, border.g, border.b);
        options.borderWidth = borderWidth;
        options.borderOpacity = 1;
      }

      page.drawRectangle(options);
      return;
    }

    if (ann.bgEnabled) {
      App.drawExportSolidRectFill?.(
        page,
        ann,
        pageHeight,
        bg,
        App.exportOpacity(ann.bgOpacity, 1)
      );
    }

    if (ann.borderEnabled && borderWidth > 0) {
      const borderAnn = {
        ...ann,
        strokeStyle: "solid",
        strokeWidth: borderWidth,
        exportOpacity: 1,
        lineOpacity: 1
      };
      App.drawExportRotatedRectBorder?.(page, borderAnn, pageHeight, borderWidth, border);
    }
  };

  App.getExportImageRotationOptions = function getExportImageRotationOptions(ann, pageHeight, layer = ann) {
    const cx = App.exportNumber(ann.x, 0) + App.exportNumber(ann.w, 1) / 2;
    const cy = App.exportNumber(ann.y, 0) + App.exportNumber(ann.h, 1) / 2;
    const width = Math.max(0.1, App.exportNumber(layer.w, 1));
    const height = Math.max(0.1, App.exportNumber(layer.h, 1));
    // PDF-lib rotates an image around its lower left; match the editor's center.
    const bottomLeft = App.rotateExportScreenPoint({
      x: App.exportNumber(layer.x, 0),
      y: App.exportNumber(layer.y, 0) + height
    }, { x: cx, y: cy }, ann.rotation);
    return {
      ...App.exportScreenPointToPdf(bottomLeft, pageHeight),
      width,
      height,
      rotate: App.libs.degrees(App.exportPdfRotation(ann))
    };
  };

  App.getExportDashArray = function getExportDashArray(style, thickness) {
    if (style === 'dashed') return [Math.max(6, thickness * 3), Math.max(4, thickness * 1.8)];
    if (style === 'dotted') return [Math.max(1, thickness * 0.8), Math.max(4, thickness * 2.3)];
    if (style === 'pen') return [Math.max(9, thickness * 4), Math.max(3, thickness), Math.max(2, thickness), Math.max(3, thickness)];
    return undefined;
  };

  App.drawExportLineStyled = function drawExportLineStyled(page, start, end, thickness, color, ann) {
    const dashArray = App.getExportDashArray(ann.strokeStyle || 'solid', thickness);
    const options = {
      start,
      end,
      thickness,
      color: App.libs.rgb(color.r, color.g, color.b)
    };
    if (dashArray) options.dashArray = dashArray;
    if (ann && ann.exportOpacity !== undefined) options.opacity = App.exportOpacity(ann.exportOpacity, 1);
    else if (ann && ann.lineOpacity !== undefined) options.opacity = App.exportOpacity(ann.lineOpacity, 1);
    page.drawLine(options);

    if ((ann.strokeStyle || 'solid') === 'pen') {
      page.drawLine({
        ...options,
        start: { x: start.x + 0.8, y: start.y + 0.5 },
        end: { x: end.x + 0.8, y: end.y + 0.5 },
        opacity: 0.45
      });
    }
  };

  App.exportHighlight = function exportHighlight(page, ann, pageHeight) {
    const fill = App.hexToRgb01(ann.fill || ann.color || "#ffd400");
    const rects = Array.isArray(ann.rects) && ann.rects.length
      ? ann.rects
      : [{ x: ann.x, y: ann.y, w: ann.w, h: ann.h }];

    for (const rect of rects) {
      const options = {
        x: App.exportNumber(rect.x, 0),
        y: pageHeight - App.exportNumber(rect.y, 0) - App.exportNumber(rect.h, 1),
        width: Math.max(0.1, App.exportNumber(rect.w, 1)),
        height: Math.max(0.1, App.exportNumber(rect.h, 1)),
        color: App.libs.rgb(fill.r, fill.g, fill.b),
        opacity: App.exportOpacity(ann.opacity, 0.38),
        rotate: App.libs.degrees(App.exportPdfRotation(ann))
      };

      // pdf-lib 1.17 non espone in modo stabile il blend mode PDF.
      // Manteniamo il fallback vettoriale con opacità per non rompere la compatibilità PDF.
      page.drawRectangle(options);
    }
  };

  App.exportText = async function exportText(page, ann, pageHeight, getFont) {
    App.normalizeTextAnnotationBox?.(ann);
    for (const callout of App.getTextCalloutLines?.(ann) || []) App.exportLine(page, callout, pageHeight);
    const font = await getFont(ann.fontFamily, ann.fontStyle);
    const color = App.hexToRgb01(ann.color);
    App.normalizeTextAnnotationBox?.(ann);

    const fontSize = Math.max(1, App.exportNumber(ann.fontSize, 24));
    const metrics = App.getTextBoxMetrics?.(ann) || { paddingX: 4, paddingY: 2, lineHeight: fontSize * 1.18 };
    const lineHeight = metrics.lineHeight;
    const availableWidth = Math.max(1, App.exportNumber(ann.w, 1) - metrics.paddingX * 2);
    const wrappedLines = App.wrapTextToWidth?.(
      ann.text || "Testo",
      value => font.widthOfTextAtSize(String(value || ""), fontSize),
      availableWidth
    ) || String(ann.text || "Testo").split("\n");
    const lines = App.limitWrappedTextLinesToBox?.(wrappedLines, ann, lineHeight, fontSize) || wrappedLines;

    App.drawExportTextBoxBackground?.(page, ann, pageHeight);

    lines.forEach((line, i) => {
      const safeLine = String(line || "");
      const textWidth = font.widthOfTextAtSize(safeLine, fontSize);

      let screenX = App.exportNumber(ann.x, 0) + metrics.paddingX;
      if (ann.align === "center") screenX = App.exportNumber(ann.x, 0) + metrics.paddingX + (availableWidth - textWidth) / 2;
      if (ann.align === "right") screenX = App.exportNumber(ann.x, 0) + metrics.paddingX + availableWidth - textWidth;

      const screenY = App.exportNumber(ann.y, 0) + metrics.paddingY + fontSize + i * lineHeight;
      if (!safeLine) return;

      const pdfPoint = App.exportAnnotationScreenPointToPdf?.(ann, { x: screenX, y: screenY }, pageHeight)
        || App.exportScreenPointToPdf({ x: screenX, y: screenY }, pageHeight);

      page.drawText(safeLine, {
        x: pdfPoint.x,
        y: pdfPoint.y,
        size: fontSize,
        font,
        color: App.libs.rgb(color.r, color.g, color.b),
        rotate: App.libs.degrees(App.exportPdfRotation(ann))
      });

      if (String(ann.fontStyle || "").includes("underline")) {
        const underlineY = screenY + 2;
        const start = App.exportAnnotationScreenPointToPdf?.(ann, { x: screenX, y: underlineY }, pageHeight)
          || App.exportScreenPointToPdf({ x: screenX, y: underlineY }, pageHeight);
        const end = App.exportAnnotationScreenPointToPdf?.(ann, { x: screenX + textWidth, y: underlineY }, pageHeight)
          || App.exportScreenPointToPdf({ x: screenX + textWidth, y: underlineY }, pageHeight);

        App.drawExportLineStyled?.(
          page,
          start,
          end,
          Math.max(0.75, fontSize / 18),
          color,
          { strokeStyle: "solid", exportOpacity: 1, lineOpacity: 1 }
        );
      }
    });
  };

  App.getLineRectIntersectionSegment = function getLineRectIntersectionSegment(m, q, xMin, yMin, xMax, yMax) {
    const points = [];
    const addPoint = (x, y) => {
      const eps = 0.0001;
      if (x < xMin - eps || x > xMax + eps || y < yMin - eps || y > yMax + eps) return;
      if (points.some(point => Math.abs(point.x - x) < eps && Math.abs(point.y - y) < eps)) return;
      points.push({
        x: Math.max(xMin, Math.min(xMax, x)),
        y: Math.max(yMin, Math.min(yMax, y))
      });
    };

    addPoint(xMin, m * xMin + q);
    addPoint(xMax, m * xMax + q);

    if (Math.abs(m) > 0.0001) {
      addPoint((yMin - q) / m, yMin);
      addPoint((yMax - q) / m, yMax);
    }

    if (points.length < 2) return null;

    points.sort((a, b) => (a.x - b.x) || (a.y - b.y));
    return [points[0], points[points.length - 1]];
  };


  App.exportRotatedScreenLine = function exportRotatedScreenLine(page, ann, pageHeight, p1, p2, thickness, color, styleAnn) {
    const x = App.exportNumber(ann.x, 0);
    const y = App.exportNumber(ann.y, 0);
    const w = Math.max(0.1, App.exportNumber(ann.w, 1));
    const h = Math.max(0.1, App.exportNumber(ann.h, 1));
    const angle = App.exportNumber(ann.rotation, 0);
    const center = { x: x + w / 2, y: y + h / 2 };
    const rp1 = angle ? App.rotateExportScreenPoint(p1, center, angle) : p1;
    const rp2 = angle ? App.rotateExportScreenPoint(p2, center, angle) : p2;
    App.drawExportLineStyled(
      page,
      App.exportScreenPointToPdf(rp1, pageHeight),
      App.exportScreenPointToPdf(rp2, pageHeight),
      thickness,
      color,
      styleAnn
    );
  };

  App.exportShapeHatchRect = function exportShapeHatchRect(page, ann, pageHeight) {
    const style = ann.fillStyle || 'solid';
    if (style === 'solid' || style === 'none') return;

    const opacity = App.exportOpacity(ann.opacity, 0);
    if (opacity <= 0) return;

    const fill = App.hexToRgb01(ann.fill);
    const x = App.exportNumber(ann.x, 0);
    const y = App.exportNumber(ann.y, 0);
    const w = Math.max(0.1, App.exportNumber(ann.w, 1));
    const h = Math.max(0.1, App.exportNumber(ann.h, 1));
    const gap = 12;
    const thickness = Math.max(0.3, App.exportNumber(ann.strokeWidth, 1) * 0.28);
    const styleAnn = { strokeStyle: ann.hatchStyle === 'pen' ? 'pen' : 'solid', exportOpacity: opacity };

    const drawLocalLine = (sx, sy, ex, ey) => {
      if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(ex) || !Number.isFinite(ey)) return;
      if (Math.hypot(ex - sx, ey - sy) < 0.5) return;
      App.exportRotatedScreenLine?.(
        page,
        ann,
        pageHeight,
        { x: x + sx, y: y + sy },
        { x: x + ex, y: y + ey },
        thickness,
        fill,
        styleAnn
      );
    };

    const drawLocalSlopeLines = (m) => {
      const xMin = 0;
      const yMin = 0;
      const xMax = w;
      const yMax = h;
      const cornerQs = [
        yMin - m * xMin,
        yMin - m * xMax,
        yMax - m * xMin,
        yMax - m * xMax
      ];
      const qMin = Math.min(...cornerQs);
      const qMax = Math.max(...cornerQs);
      const startQ = Math.floor((qMin - gap) / gap) * gap;
      const endQ = Math.ceil((qMax + gap) / gap) * gap;

      for (let q = startQ; q <= endQ; q += gap) {
        const segment = App.getLineRectIntersectionSegment(m, q, xMin, yMin, xMax, yMax);
        if (!segment) continue;
        drawLocalLine(segment[0].x, segment[0].y, segment[1].x, segment[1].y);
      }
    };

    if (style === 'horiz' || style === 'cross') {
      for (let yy = 0; yy <= h; yy += gap) drawLocalLine(0, yy, w, yy);
    }

    if (style === 'vert' || style === 'cross') {
      for (let xx = 0; xx <= w; xx += gap) drawLocalLine(xx, 0, xx, h);
    }

    if (style === 'diag1') {
      drawLocalSlopeLines(-1);
    }

    if (style === 'diag2') {
      drawLocalSlopeLines(1);
    }

    if (style === 'dots') {
      const angle = App.exportNumber(ann.rotation, 0);
      const center = { x: x + w / 2, y: y + h / 2 };
      for (let yy = gap / 2; yy <= h; yy += gap) {
        for (let xx = gap / 2; xx <= w; xx += gap) {
          const screenPoint = angle ? App.rotateExportScreenPoint({ x: x + xx, y: y + yy }, center, angle) : { x: x + xx, y: y + yy };
          const point = App.exportScreenPointToPdf(screenPoint, pageHeight);
          page.drawEllipse({
            x: point.x,
            y: point.y,
            xScale: 0.9,
            yScale: 0.9,
            color: App.libs.rgb(fill.r, fill.g, fill.b),
            opacity
          });
        }
      }
    }
  };

  App.getLineEllipseIntersectionSegment = function getLineEllipseIntersectionSegment(m, q, cx, cy, rx, ry) {
    if (rx <= 0 || ry <= 0) return null;

    const a = (1 / (rx * rx)) + ((m * m) / (ry * ry));
    const b = (-2 * cx / (rx * rx)) + (2 * m * (q - cy) / (ry * ry));
    const c = (cx * cx / (rx * rx)) + ((q - cy) * (q - cy) / (ry * ry)) - 1;
    const discriminant = b * b - 4 * a * c;

    if (discriminant < 0) return null;

    const sqrt = Math.sqrt(Math.max(0, discriminant));
    const x1 = (-b - sqrt) / (2 * a);
    const x2 = (-b + sqrt) / (2 * a);
    const y1 = m * x1 + q;
    const y2 = m * x2 + q;

    if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
    if (Math.hypot(x2 - x1, y2 - y1) < 0.5) return null;

    return [{ x: x1, y: y1 }, { x: x2, y: y2 }];
  };

  App.exportShapeHatchEllipse = function exportShapeHatchEllipse(page, ann, pageHeight) {
    const style = ann.fillStyle || 'solid';
    if (style === 'solid' || style === 'none') return;

    const opacity = App.exportOpacity(ann.opacity, 0);
    if (opacity <= 0) return;

    const fill = App.hexToRgb01(ann.fill);
    const cx = App.exportNumber(ann.x, 0) + App.exportNumber(ann.w, 1) / 2;
    const cy = pageHeight - App.exportNumber(ann.y, 0) - App.exportNumber(ann.h, 1) / 2;
    const rx = Math.max(0.1, App.exportNumber(ann.w, 1) / 2);
    const ry = Math.max(0.1, App.exportNumber(ann.h, 1) / 2);
    const gap = 12;
    const thickness = Math.max(0.3, App.exportNumber(ann.strokeWidth, 1) * 0.28);
    const xMin = cx - rx;
    const xMax = cx + rx;
    const yMin = cy - ry;
    const yMax = cy + ry;

    const drawLine = (sx, sy, ex, ey) => {
      if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(ex) || !Number.isFinite(ey)) return;
      if (Math.hypot(ex - sx, ey - sy) < 0.5) return;

      App.drawExportLineStyled(
        page,
        { x: sx, y: sy },
        { x: ex, y: ey },
        thickness,
        fill,
        { strokeStyle: ann.hatchStyle === 'pen' ? 'pen' : 'solid', exportOpacity: opacity }
      );
    };

    const drawEllipseSlopeLines = (m) => {
      const cornerQs = [
        yMin - m * xMin,
        yMin - m * xMax,
        yMax - m * xMin,
        yMax - m * xMax
      ];

      const qMin = Math.min(...cornerQs);
      const qMax = Math.max(...cornerQs);
      const startQ = Math.floor((qMin - gap) / gap) * gap;
      const endQ = Math.ceil((qMax + gap) / gap) * gap;

      for (let q = startQ; q <= endQ; q += gap) {
        const segment = App.getLineEllipseIntersectionSegment(m, q, cx, cy, rx, ry);
        if (!segment) continue;
        drawLine(segment[0].x, segment[0].y, segment[1].x, segment[1].y);
      }
    };

    if (style === 'horiz' || style === 'cross' || style === 'dots') {
      for (let y = yMin; y <= yMax; y += gap) {
        const term = 1 - ((y - cy) * (y - cy)) / (ry * ry);
        if (term < 0) continue;

        const dx = rx * Math.sqrt(term);

        if (style === 'dots') {
          for (let x = cx - dx; x <= cx + dx; x += gap) {
            page.drawEllipse({
              x,
              y,
              xScale: 0.9,
              yScale: 0.9,
              color: App.libs.rgb(fill.r, fill.g, fill.b),
              opacity
            });
          }
        } else {
          drawLine(cx - dx, y, cx + dx, y);
        }
      }
    }

    if (style === 'vert' || style === 'cross') {
      for (let x = xMin; x <= xMax; x += gap) {
        const term = 1 - ((x - cx) * (x - cx)) / (rx * rx);
        if (term < 0) continue;

        const dy = ry * Math.sqrt(term);
        drawLine(x, cy - dy, x, cy + dy);
      }
    }

    if (style === 'diag1') {
      drawEllipseSlopeLines(-1);
    }

    if (style === 'diag2') {
      drawEllipseSlopeLines(1);
    }
  };

  App.exportRect = function exportRect(page, ann, pageHeight) {
    const stroke = App.hexToRgb01(ann.stroke);
    const fill = App.hexToRgb01(ann.fill);
    const x = App.exportNumber(ann.x, 0);
    const y = pageHeight - App.exportNumber(ann.y, 0) - App.exportNumber(ann.h, 1);
    const w = Math.max(0.1, App.exportNumber(ann.w, 1));
    const h = Math.max(0.1, App.exportNumber(ann.h, 1));
    const thickness = Math.max(0.1, App.exportNumber(ann.strokeWidth, 1));
    const fillStyle = ann.fillStyle || 'solid';
    const rotation = App.exportNumber(ann.rotation, 0);

    if (fillStyle === 'solid') {
      App.drawExportSolidRectFill?.(page, ann, pageHeight, fill, App.exportShapeFillOpacity?.(ann, 1) ?? App.exportOpacity(ann.opacity, 1));
    }

    if (fillStyle !== 'none' && fillStyle !== 'solid') {
      // Fallback sicuro: i pattern PDF restano non ruotati, ma il bordo viene ruotato correttamente.
      App.exportShapeHatchRect(page, ann, pageHeight);
    }

    if (rotation) {
      App.drawExportRotatedRectBorder(page, ann, pageHeight, thickness, stroke);
    } else {
      App.drawExportLineStyled(page, {x, y}, {x:x+w, y}, thickness, stroke, ann);
      App.drawExportLineStyled(page, {x:x+w, y}, {x:x+w, y:y+h}, thickness, stroke, ann);
      App.drawExportLineStyled(page, {x:x+w, y:y+h}, {x, y:y+h}, thickness, stroke, ann);
      App.drawExportLineStyled(page, {x, y:y+h}, {x, y}, thickness, stroke, ann);
    }
  };

  App.exportEllipse = function exportEllipse(page, ann, pageHeight) {
    const stroke = App.hexToRgb01(ann.stroke);
    const fill = App.hexToRgb01(ann.fill);
    const options = {
      x: App.exportNumber(ann.x, 0) + App.exportNumber(ann.w, 1) / 2,
      y: pageHeight - App.exportNumber(ann.y, 0) - App.exportNumber(ann.h, 1) / 2,
      xScale: Math.max(0.1, App.exportNumber(ann.w, 1) / 2),
      yScale: Math.max(0.1, App.exportNumber(ann.h, 1) / 2),
      borderColor: App.libs.rgb(stroke.r, stroke.g, stroke.b),
      borderWidth: Math.max(0, App.exportNumber(ann.strokeWidth, 1)),
      borderOpacity: 1,
      rotate: App.libs.degrees(App.exportPdfRotation(ann))
    };
    const fillStyle = ann.fillStyle || 'solid';
    const dash = App.getExportDashArray(ann.strokeStyle || 'solid', options.borderWidth);
    if (dash) options.borderDashArray = dash;
    if (fillStyle === 'solid') {
      options.color = App.libs.rgb(fill.r, fill.g, fill.b);
      options.opacity = App.exportOpacity(ann.opacity, 0);
    }
    page.drawEllipse(options);
    if ((ann.strokeStyle || 'solid') === 'pen') {
      page.drawEllipse({ ...options, x: options.x + 0.8, y: options.y + 0.5, opacity: 0.45, borderOpacity: 0.45 });
    }
    if (fillStyle !== 'none' && fillStyle !== 'solid') {
      App.exportShapeHatchEllipse(page, ann, pageHeight);
    }
  };


  App.exportFreehand = function exportFreehand(page, ann, pageHeight) {
    const points = Array.isArray(ann.points) ? ann.points : [];
    if (points.length < 2) return;

    const stroke = App.hexToRgb01(ann.stroke || "#d71920");
    const thickness = Math.max(0.1, App.exportNumber(ann.strokeWidth, 1));
    const opacity = App.exportOpacity(ann.opacity, 1);

    const absolutePoints = points.map(point => ({
      x: App.exportNumber(ann.x, 0) + App.exportNumber(point.x, 0),
      y: pageHeight - App.exportNumber(ann.y, 0) - App.exportNumber(point.y, 0)
    }));

    for (let i = 0; i < absolutePoints.length - 1; i++) {
      App.drawExportLineStyled(
        page,
        absolutePoints[i],
        absolutePoints[i + 1],
        thickness,
        stroke,
        { strokeStyle: ann.strokeStyle || "solid", exportOpacity: opacity }
      );
    }

  };

  App.getExportFilledArrowShaftInset = function getExportFilledArrowShaftInset(thickness, markerScale = 1) {
    const safeThickness = Math.max(0.1, App.exportNumber(thickness, 1));
    const markerLength = Math.max(8, 12 + safeThickness * 1.2) * markerScale;
    const headDepth = markerLength * Math.cos(Math.PI / 6);
    const desiredOverlap = Math.max(1, safeThickness * 0.3);
    const minimumDepthForShaft = (safeThickness / 2 + 0.8) / Math.tan(Math.PI / 6);
    const maximumOverlap = Math.max(0, headDepth - minimumDepthForShaft);
    const overlap = Math.min(desiredOverlap, maximumOverlap);

    return Math.max(0, headDepth - overlap);
  };

  App.exportLine = function exportLine(page, ann, pageHeight) {
    App.normalizeLineAnnotation?.(ann);

    const stroke = App.hexToRgb01(ann.stroke || "#d71920");
    const start = { x: App.exportNumber(ann.x1, 0), y: pageHeight - App.exportNumber(ann.y1, 0) };
    const end = { x: App.exportNumber(ann.x2, 0), y: pageHeight - App.exportNumber(ann.y2, 0) };
    const thickness = Math.max(0.1, App.exportNumber(ann.strokeWidth, 1));
    const styleAnn = { ...ann, exportOpacity: App.exportOpacity(ann.lineOpacity, 1) };
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const lineLength = Math.hypot(end.x - start.x, end.y - start.y);
    const direction = {
      x: lineLength > 0 ? (end.x - start.x) / lineLength : 0,
      y: lineLength > 0 ? (end.y - start.y) / lineLength : 0
    };

    let startInset = ann.startMarker === "arrow-filled"
      ? App.getExportFilledArrowShaftInset(thickness, App.getLineMarkerScale?.(ann) || 1)
      : 0;
    let endInset = ann.endMarker === "arrow-filled"
      ? App.getExportFilledArrowShaftInset(thickness, App.getLineMarkerScale?.(ann) || 1)
      : 0;

    const totalInset = startInset + endInset;
    const availableLength = Math.max(0, lineLength - 0.1);
    if (totalInset > availableLength && totalInset > 0) {
      const scale = availableLength / totalInset;
      startInset *= scale;
      endInset *= scale;
    }

    const shaftStart = {
      x: start.x + direction.x * startInset,
      y: start.y + direction.y * startInset
    };
    const shaftEnd = {
      x: end.x - direction.x * endInset,
      y: end.y - direction.y * endInset
    };

    if (Math.hypot(shaftEnd.x - shaftStart.x, shaftEnd.y - shaftStart.y) > 0.05) {
      App.drawExportLineStyled(page, shaftStart, shaftEnd, thickness, stroke, styleAnn);
    }
    App.drawExportLineMarker?.(page, ann.startMarker, start, angle + Math.PI, thickness, stroke, styleAnn);
    App.drawExportLineMarker?.(page, ann.endMarker, end, angle, thickness, stroke, styleAnn);
  };

  App.drawExportLineMarker = function drawExportLineMarker(page, marker, point, angle, thickness, color, ann) {
    marker = App.normalizeLineMarker?.(marker, "none") || "none";
    if (marker === "none") return;

    const markerScale = App.getLineMarkerScale?.(ann) || 1;
    const len = Math.max(8, 12 + thickness * 1.2) * markerScale;
    const half = Math.max(4 * markerScale, len * 0.42);
    const left = {
      x: point.x - Math.cos(angle - Math.PI / 6) * len,
      y: point.y - Math.sin(angle - Math.PI / 6) * len
    };
    const right = {
      x: point.x - Math.cos(angle + Math.PI / 6) * len,
      y: point.y - Math.sin(angle + Math.PI / 6) * len
    };
    const opacity = App.exportOpacity(ann?.lineOpacity, 1);
    const markerAnn = { ...(ann || {}), strokeStyle: "solid", exportOpacity: opacity, lineOpacity: opacity };

    if (marker === "arrow-filled") {
      const pdfColor = App.libs.rgb(color.r, color.g, color.b);
      const fillOptions = {
        color: pdfColor,
        opacity
      };

      // La punta viene esportata come un unico poligono vettoriale pieno.
      // Evitiamo bordi e segmenti sovrapposti, che nei viewer PDF possono
      // sporgere dai vertici e spezzare visivamente gli angoli del triangolo.
      App.drawExportClosedPath?.(page, [point, left, right], fillOptions);
      return;
    }

    if (marker === "arrow-open") {
      App.drawExportLineStyled(page, left, point, thickness, color, markerAnn);
      App.drawExportLineStyled(page, point, right, thickness, color, markerAnn);
      return;
    }

    if (marker === "dot") {
      page.drawEllipse({
        x: point.x,
        y: point.y,
        xScale: Math.max(2.5, thickness * 1.45) * markerScale,
        yScale: Math.max(2.5, thickness * 1.45) * markerScale,
        color: App.libs.rgb(color.r, color.g, color.b),
        borderColor: App.libs.rgb(color.r, color.g, color.b),
        borderWidth: Math.max(0.1, thickness * 0.35),
        opacity,
        borderOpacity: opacity
      });
      return;
    }

    const markerAngle = marker === "bar" ? angle + Math.PI / 2 : angle + Math.PI / 4;
    const p1 = { x: point.x + Math.cos(markerAngle) * half, y: point.y + Math.sin(markerAngle) * half };
    const p2 = { x: point.x - Math.cos(markerAngle) * half, y: point.y - Math.sin(markerAngle) * half };
    App.drawExportLineStyled(page, p1, p2, thickness, color, markerAnn);
  };
  App.dataUrlToArrayBuffer = async function dataUrlToArrayBuffer(dataUrl = "") {
    const response = await fetch(dataUrl);
    return await response.arrayBuffer();
  };

  App.imageDataUrlToPngArrayBuffer = function imageDataUrlToPngArrayBuffer(dataUrl = "") {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth || image.width || 1;
          canvas.height = image.naturalHeight || image.height || 1;

          const ctx = canvas.getContext("2d");
          ctx.drawImage(image, 0, 0);

          canvas.toBlob(blob => {
            if (!blob) {
              reject(new Error("Conversione immagine non riuscita."));
              return;
            }

            blob.arrayBuffer().then(resolve).catch(reject);
          }, "image/png");
        } catch (error) {
          reject(error);
        }
      };
      image.onerror = () => reject(new Error("Immagine non valida o non convertibile."));
      image.src = dataUrl;
    });
  };

  App.getEmbeddedPdfImage = async function getEmbeddedPdfImage(doc, ann) {
    if (!ann?.src) return null;

    const mime = String(ann.mime || "").toLowerCase();
    const src = String(ann.src || "");
    const effectiveMime = mime || (src.startsWith("data:image/jpeg") || src.startsWith("data:image/jpg")
      ? "image/jpeg"
      : src.startsWith("data:image/webp")
        ? "image/webp"
        : "image/png");

    const cacheKey = `${effectiveMime}:${src.length}:${ann.id || ""}`;
    doc.__pdfStudioImageCache = doc.__pdfStudioImageCache || new Map();

    if (doc.__pdfStudioImageCache.has(cacheKey)) {
      return doc.__pdfStudioImageCache.get(cacheKey);
    }

    let bytes;

    if (effectiveMime.includes("webp")) {
      bytes = await App.imageDataUrlToPngArrayBuffer(src);
      const embedded = await doc.embedPng(bytes);
      doc.__pdfStudioImageCache.set(cacheKey, embedded);
      return embedded;
    }

    bytes = await App.dataUrlToArrayBuffer(src);

    const embedded = effectiveMime.includes("jpeg") || effectiveMime.includes("jpg")
      ? await doc.embedJpg(bytes)
      : await doc.embedPng(bytes);

    doc.__pdfStudioImageCache.set(cacheKey, embedded);
    return embedded;
  };

  App.exportImage = async function exportImage(page, ann, pageHeight, doc) {
    const embedded = ann.pdfFragment
      ? (await doc.embedPdf(App.base64ToUint8(ann.pdfFragment)))[0]
      : await App.getEmbeddedPdfImage(doc, ann);
    if (!embedded) return;

    const opacity = App.exportOpacity(ann.opacity, 1);
    const effects = App.getImageEffects?.(ann);
    if (effects?.shadow && opacity > 0) {
      const tile = App.getImageShadowTile(ann.w, ann.h);
      if (tile) {
        doc.__pdfStudioShadowCache ||= new WeakMap();
        let shadowImage = doc.__pdfStudioShadowCache.get(tile.canvas);
        if (!shadowImage) {
          shadowImage = await doc.embedPng(tile.canvas.toDataURL("image/png"));
          doc.__pdfStudioShadowCache.set(tile.canvas, shadowImage);
        }
        page.drawImage(shadowImage, {
          ...App.getExportImageRotationOptions(ann, pageHeight, {
            x: ann.x - tile.pad, y: ann.y - tile.pad, w: tile.width, h: tile.height
          }),
          opacity
        });
      }
    }

    const placement = {...App.getExportImageRotationOptions(ann, pageHeight), opacity};
    if (ann.pdfFragment) page.drawPage(embedded, placement);
    else page.drawImage(embedded, placement);

    if (effects?.border && opacity > 0) {
      const t = App.getImageBorderThickness(effects.width, ann.w, ann.h);
      const angle = Number(ann.rotation || 0);
      const center = { x: ann.x + ann.w / 2, y: ann.y + ann.h / 2 };
      const inset = [
        { x: ann.x + t / 2, y: ann.y + t / 2 },
        { x: ann.x + ann.w - t / 2, y: ann.y + t / 2 },
        { x: ann.x + ann.w - t / 2, y: ann.y + ann.h - t / 2 },
        { x: ann.x + t / 2, y: ann.y + ann.h - t / 2 }
      ].map(point => App.exportScreenPointToPdf(App.rotateExportScreenPoint(point, center, angle), pageHeight));
      const { r, g, b } = App.hexToRgb01(effects.color);
      App.drawExportClosedPath(page, inset, {
        borderColor: App.libs.rgb(r, g, b), borderWidth: t, borderOpacity: opacity
      });
    }
  };

  App.toPdfDateString = function toPdfDateString(value = new Date()) {
    const date = value instanceof Date ? value : new Date(value);
    const safe = Number.isNaN(date.getTime()) ? new Date() : date;
    const pad = number => String(number).padStart(2, "0");
    return `D:${safe.getUTCFullYear()}${pad(safe.getUTCMonth() + 1)}${pad(safe.getUTCDate())}${pad(safe.getUTCHours())}${pad(safe.getUTCMinutes())}${pad(safe.getUTCSeconds())}Z`;
  };

  App.exportPdfComment = function exportPdfComment(page, ann, pageHeight, doc) {
    if (!page || !ann || !doc?.context) return false;

    const { PDFName, PDFArray, PDFString, PDFHexString } = App.libs;
    if (!PDFName || !PDFArray || !PDFString || !PDFHexString) return false;

    const x = App.exportNumber(ann.x, 0);
    const y = pageHeight - App.exportNumber(ann.y, 0) - Math.max(1, App.exportNumber(ann.h, 28));
    const w = Math.max(18, App.exportNumber(ann.w, 28));
    const h = Math.max(18, App.exportNumber(ann.h, 28));
    const color = App.hexToRgb01(ann.color || "#ffd84d");
    const contents = String(ann.contents || "Nuovo commento");
    const author = String(ann.author || "Autore");
    const subject = String(ann.subject || "Commento");
    const modified = App.toPdfDateString?.(ann.updatedAt || ann.createdAt || new Date()) || App.toPdfDateString(new Date());

    const annotation = doc.context.obj({
      Type: "Annot",
      Subtype: "Text",
      Rect: [x, y, x + w, y + h],
      Contents: PDFHexString.fromText(contents),
      T: PDFHexString.fromText(author),
      Subj: PDFHexString.fromText(subject),
      NM: PDFString.of(String(ann.id || App.uid?.() || Date.now())),
      M: PDFString.of(modified),
      CreationDate: PDFString.of(App.toPdfDateString?.(ann.createdAt || new Date()) || modified),
      Name: "Comment",
      C: [color.r, color.g, color.b],
      CA: 1,
      F: 4,
      P: page.ref
    });
    const annotationRef = doc.context.register(annotation);
    const annotsKey = PDFName.of("Annots");
    let annots = page.node.lookupMaybe(annotsKey, PDFArray);
    if (!annots) {
      annots = doc.context.obj([]);
      page.node.set(annotsKey, annots);
    }
    annots.push(annotationRef);
    return true;
  };


})(window.PDFStudio);
