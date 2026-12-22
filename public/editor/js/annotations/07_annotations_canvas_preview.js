/* ==========================================================
   annotations/07_annotations_canvas_preview.js
   Disegno annotazioni su canvas miniature
   ========================================================== */

(function (App) {
  App.drawAnnotationsOnCanvas = function drawAnnotationsOnCanvas(ctx, pageInfo, scale, visible) {
    const renderAnnotations = App.getAnnotationRenderOrder?.(pageInfo, { forceGroupBlocks: true }) || pageInfo.annotations;
    for (const ann of renderAnnotations) {
      if (ann?.pageBackground) continue;
      if (!App.annotationVisible(ann, visible)) continue;

      ctx.save();
      ctx.lineWidth = Math.max(1, (ann.strokeWidth || 1) * scale);

      if (ann.type === "highlight") App.drawCanvasHighlight(ctx, ann, scale, visible);
      if (ann.type === "text") App.drawCanvasText(ctx, ann, scale, visible);
      if (ann.type === "rect") App.drawCanvasRect(ctx, ann, scale, visible);
      if (ann.type === "ellipse") App.drawCanvasEllipse(ctx, ann, scale, visible);
      if (ann.type === "image") App.drawCanvasImage(ctx, ann, scale, visible);
      if (ann.type === "freehand") App.drawCanvasFreehand(ctx, ann, scale, visible);
      if (ann.type === "line" || ann.type === "arrow") App.drawCanvasLine(ctx, ann, scale, visible);
      if (ann.type === "comment") App.drawCanvasComment(ctx, ann, scale, visible);

      ctx.restore();
    }
  };

  App.withCanvasRotation = function withCanvasRotation(ctx, ann, scale, visible, drawFn) {
    const angle = Number(ann.rotation || 0);

    if (!angle || ["line", "arrow"].includes(ann.type)) {
      drawFn();
      return;
    }

    const box = App.getAnnotationBox(ann);
    const cx = (box.x - visible.x + box.w / 2) * scale;
    const cy = (box.y - visible.y + box.h / 2) * scale;

    ctx.translate(cx, cy);
    ctx.rotate(angle * Math.PI / 180);
    ctx.translate(-cx, -cy);
    drawFn();
  };

  App.drawCanvasComment = function drawCanvasComment(ctx, ann, scale, visible) {
    const x = (ann.x - visible.x) * scale;
    const y = (ann.y - visible.y) * scale;
    const w = Math.max(4, (ann.w || 28) * scale);
    const h = Math.max(4, (ann.h || 28) * scale);
    const fold = Math.min(w, h) * 0.28;

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - fold, y);
    ctx.lineTo(x + w, y + fold);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = ann.color || "#ffd84d";
    ctx.fill();
    ctx.strokeStyle = "#705b00";
    ctx.lineWidth = Math.max(0.6, scale);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x + w - fold, y);
    ctx.lineTo(x + w - fold, y + fold);
    ctx.lineTo(x + w, y + fold);
    ctx.stroke();
  };

  App.applyCanvasStrokeStyle = function applyCanvasStrokeStyle(ctx, ann, scale) {
    ctx.strokeStyle = ann.stroke;
    const w = Math.max(1, (ann.strokeWidth || 1) * scale);
    if (ann.strokeStyle === 'dashed') ctx.setLineDash([Math.max(4, w * 3), Math.max(3, w * 1.8)]);
    else if (ann.strokeStyle === 'dotted') ctx.setLineDash([Math.max(1, w * 0.8), Math.max(3, w * 2.3)]);
    else if (ann.strokeStyle === 'pen') ctx.setLineDash([Math.max(7, w * 4), Math.max(3, w), Math.max(2, w), Math.max(3, w)]);
    else ctx.setLineDash([]);
  };

  App.fillCanvasPattern = function fillCanvasPattern(ctx, ann, x, y, w, h, ellipse = false, scale = 1) {
    const style = ann.fillStyle || 'solid';
    const opacity = App.clamp?.(Number(ann.opacity ?? 0), 0, 1) ?? Math.max(0, Math.min(1, Number(ann.opacity ?? 0)));
    if (style === 'none' || opacity <= 0) return;

    if (style === 'solid') {
      ctx.fillStyle = App.hexWithAlpha(ann.fill, opacity);
      if (ellipse) ctx.fill();
      else ctx.fillRect(x, y, w, h);
      return;
    }

    ctx.save();

    ctx.beginPath();
    if (ellipse) {
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    } else {
      ctx.rect(x, y, w, h);
    }
    ctx.clip();

    ctx.strokeStyle = App.hexWithAlpha(ann.fill, opacity);
    ctx.fillStyle = App.hexWithAlpha(ann.fill, opacity);
    ctx.lineWidth = Math.max(1, (ann.strokeWidth || 1) * scale * 0.35);
    ctx.lineCap = (ann.hatchStyle || 'precise') === 'pen' ? 'round' : 'square';

    const gap = Math.max(6, 12 * scale);
    const xMin = x;
    const xMax = x + w;
    const yMin = y;
    const yMax = y + h;

    const drawLine = (x1, y1, x2, y2) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      if ((ann.hatchStyle || 'precise') === 'pen') {
        const previousAlpha = ctx.globalAlpha;
        ctx.globalAlpha = previousAlpha * 0.55;
        ctx.beginPath();
        ctx.moveTo(x1 + 0.8, y1 + 0.5);
        ctx.lineTo(x2 + 0.8, y2 + 0.5);
        ctx.stroke();
        ctx.globalAlpha = previousAlpha;
      }
    };

    if (style === 'horiz' || style === 'cross') {
      for (let yy = yMin; yy <= yMax; yy += gap) drawLine(xMin, yy, xMax, yy);
    }

    if (style === 'vert' || style === 'cross') {
      for (let xx = xMin; xx <= xMax; xx += gap) drawLine(xx, yMin, xx, yMax);
    }

    if (style === 'diag1') {
      for (let offset = -h; offset <= w; offset += gap) {
        drawLine(xMin + offset, yMax, xMin + offset + h, yMin);
      }
    }

    if (style === 'diag2') {
      for (let offset = -h; offset <= w; offset += gap) {
        drawLine(xMin + offset, yMin, xMin + offset + h, yMax);
      }
    }

    if (style === 'dots') {
      for (let yy = yMin + gap / 2; yy <= yMax; yy += gap) {
        for (let xx = xMin + gap / 2; xx <= xMax; xx += gap) {
          ctx.beginPath();
          ctx.arc(xx, yy, Math.max(0.8, scale * 0.9), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
  };

  App.pageUsesCanvasImage = function pageUsesCanvasImage(pageInfo, src) {
    if (!pageInfo || !src || !Array.isArray(pageInfo.annotations)) return false;
    return pageInfo.annotations.some(ann => ann?.type === "image" && ann.src === src);
  };

  App.invalidateCanvasImageThumbs = function invalidateCanvasImageThumbs(src) {
    if (!src || !Array.isArray(App.state?.pages)) return;

    App.state.pages.forEach((page, index) => {
      if (!App.pageUsesCanvasImage?.(page, src)) return;

      page.thumbVersion = (page.thumbVersion || 0) + 1;
      page.thumbRenderedVersion = -1;
      App.queueThumbRender?.(index, index === App.state.selectedPageIndex ? 40 : 18);
    });
  };

  App.getCachedCanvasImage = function getCachedCanvasImage(ann) {
    if (!ann?.src) return null;

    App.canvasImageCache = App.canvasImageCache || new Map();
    const cached = App.canvasImageCache.get(ann.src);
    if (cached) return cached;

    const image = new Image();
    image.addEventListener("load", () => {
      App.invalidateCanvasImageThumbs?.(ann.src);
      const currentPage = App.getCurrentPage?.();
      if (App.pageUsesCanvasImage?.(currentPage, ann.src)) {
        App.renderCurrentPage?.();
      }
    }, { once: true });
    image.src = ann.src;
    App.canvasImageCache.set(ann.src, image);
    return image;
  };

  App.waitForCanvasImageReady = function waitForCanvasImageReady(ann) {
    const image = App.getCachedCanvasImage?.(ann);
    if (!image) return Promise.resolve(false);
    if (image.complete && image.naturalWidth) return Promise.resolve(true);

    if (image.__pdfStudioReadyPromise) return image.__pdfStudioReadyPromise;

    image.__pdfStudioReadyPromise = new Promise(resolve => {
      const done = () => resolve(!!image.naturalWidth);
      image.addEventListener("load", done, { once: true });
      image.addEventListener("error", () => resolve(false), { once: true });
    });

    return image.__pdfStudioReadyPromise;
  };

  App.waitForPageCanvasImages = function waitForPageCanvasImages(pageInfo) {
    const images = Array.isArray(pageInfo?.annotations)
      ? pageInfo.annotations.filter(ann => ann?.type === "image" && ann.src)
      : [];

    if (!images.length) return Promise.resolve([]);
    return Promise.all(images.map(ann => App.waitForCanvasImageReady?.(ann)));
  };

  App.drawCanvasImage = function drawCanvasImage(ctx, ann, scale, visible) {
    const image = App.getCachedCanvasImage?.(ann);
    if (!image || !image.complete || !image.naturalWidth) return false;

    App.withCanvasRotation(ctx, ann, scale, visible, () => {
      const previousAlpha = ctx.globalAlpha;
      ctx.globalAlpha = previousAlpha * (App.clamp?.(Number(ann.opacity ?? 1), 0, 1) ?? 1);
      const x = (ann.x - visible.x) * scale;
      const y = (ann.y - visible.y) * scale;
      const w = ann.w * scale;
      const h = ann.h * scale;
      const effects = App.getImageEffects?.(ann);
      if (effects?.shadow) {
        const tile = App.getImageShadowTile(ann.w, ann.h);
        if (tile) ctx.drawImage(tile.canvas, x - tile.pad * scale, y - tile.pad * scale, tile.width * scale, tile.height * scale);
      }
      ctx.drawImage(image, x, y, w, h);
      if (effects?.border) {
        const t = App.getImageBorderThickness(effects.width, ann.w, ann.h) * scale;
        ctx.strokeStyle = effects.color;
        ctx.lineWidth = t;
        ctx.setLineDash([]);
        ctx.strokeRect(x + t / 2, y + t / 2, w - t, h - t);
      }
      ctx.globalAlpha = previousAlpha;
    });

    return true;
  };


  App.getCanvasHighlightCompositeOperation = function getCanvasHighlightCompositeOperation(ann) {
    const blendMode = String(ann?.blendMode || "multiply").toLowerCase();
    return blendMode === "normal" || blendMode === "source-over" ? "source-over" : "multiply";
  };

  App.drawCanvasHighlight = function drawCanvasHighlight(ctx, ann, scale, visible) {
    App.withCanvasRotation(ctx, ann, scale, visible, () => {
      const previousComposite = ctx.globalCompositeOperation;
      const previousAlpha = ctx.globalAlpha;
      const rects = Array.isArray(ann.rects) && ann.rects.length
        ? ann.rects
        : [{ x: ann.x, y: ann.y, w: ann.w, h: ann.h }];

      ctx.globalCompositeOperation = App.getCanvasHighlightCompositeOperation?.(ann) || "multiply";
      ctx.globalAlpha = previousAlpha * (App.clamp?.(Number(ann.opacity ?? 0.38), 0, 1) ?? 0.38);
      ctx.fillStyle = ann.fill || ann.color || "#ffd400";

      for (const rect of rects) {
        ctx.fillRect(
          (rect.x - visible.x) * scale,
          (rect.y - visible.y) * scale,
          Math.max(0.5, rect.w * scale),
          Math.max(0.5, rect.h * scale)
        );
      }

      ctx.globalAlpha = previousAlpha;
      ctx.globalCompositeOperation = previousComposite;
    });
  };

  App.drawCanvasText = function drawCanvasText(ctx, ann, scale, visible) {
    App.normalizeTextAnnotationBox?.(ann);
    for (const callout of App.getTextCalloutLines?.(ann) || []) {
      ctx.save();
      ctx.lineWidth = Math.max(1, callout.strokeWidth * scale);
      App.drawCanvasLine(ctx, callout, scale, visible);
      ctx.restore();
    }
    App.normalizeTextAnnotationBox?.(ann);

    App.withCanvasRotation(ctx, ann, scale, visible, () => {
      const fontSize = Math.max(1, Number(ann.fontSize) || 24);
      const size = fontSize * scale;
      const metrics = App.getTextBoxMetrics?.(ann) || { paddingX: 4, paddingY: 2, lineHeight: fontSize * 1.18 };
      const lineHeight = metrics.lineHeight * scale;
      const x = (ann.x - visible.x) * scale;
      const y = (ann.y - visible.y) * scale;
      const w = Math.max(1, ann.w * scale);
      const h = Math.max(1, ann.h * scale);
      const contentX = x + metrics.paddingX * scale;
      const contentWidth = Math.max(1, w - metrics.paddingX * 2 * scale);

      if (ann.bgEnabled) {
        ctx.fillStyle = App.rgbaFromHex?.(ann.bgFill || "#ffffff", ann.bgOpacity ?? 1) || ann.bgFill || "#ffffff";
        ctx.fillRect(x, y, w, h);
      }

      if (ann.borderEnabled && Number(ann.borderWidth || 0) > 0) {
        ctx.strokeStyle = ann.borderStroke || "#d71920";
        ctx.lineWidth = Math.max(1, Number(ann.borderWidth || 1) * scale);
        ctx.strokeRect(x, y, w, h);
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();

      ctx.fillStyle = ann.color || "#1f1f1f";
      ctx.font = `${String(ann.fontStyle||'').includes("italic") ? "italic " : ""}${String(ann.fontStyle||'').includes("bold") ? "bold " : ""}${size}px ${App.cssFont(ann.fontFamily)}`;
      ctx.textBaseline = "alphabetic";

      const wrappedLines = App.wrapTextToWidth?.(ann.text || "Testo", value => ctx.measureText(String(value || "")).width, contentWidth) || String(ann.text || "Testo").split("\n");
      const lines = App.limitWrappedTextLinesToBox?.(wrappedLines, { ...ann, h: h / scale }, lineHeight / scale, fontSize) || wrappedLines;

      lines.forEach((line, i) => {
        const safeLine = String(line || "");
        if (!safeLine) return;

        const textWidth = ctx.measureText(safeLine).width;
        let tx = contentX;
        if (ann.align === "center") tx = contentX + (contentWidth - textWidth) / 2;
        if (ann.align === "right") tx = contentX + contentWidth - textWidth;

        const ty = y + metrics.paddingY * scale + size + i * lineHeight;
        ctx.fillText(safeLine, tx, ty);

        if (String(ann.fontStyle||'').includes("underline")) {
          ctx.beginPath();
          ctx.moveTo(tx, ty + 2 * scale);
          ctx.lineTo(tx + textWidth, ty + 2 * scale);
          ctx.strokeStyle = ann.color || "#1f1f1f";
          ctx.lineWidth = Math.max(1, scale);
          ctx.stroke();
        }
      });

      ctx.restore();
    });
  };

  App.drawCanvasRect = function drawCanvasRect(ctx, ann, scale, visible) {
    App.withCanvasRotation(ctx, ann, scale, visible, () => {
      const x=(ann.x-visible.x)*scale, y=(ann.y-visible.y)*scale, w=ann.w*scale, h=ann.h*scale;
      App.fillCanvasPattern(ctx, ann, x, y, w, h, false, scale);
      App.applyCanvasStrokeStyle(ctx, ann, scale);
      ctx.strokeRect(x, y, w, h);
      if ((ann.strokeStyle||'solid') === 'pen') { ctx.globalAlpha = 0.45; ctx.strokeRect(x+0.8, y+0.5, w, h); ctx.globalAlpha = 1; }
    });
  };

  App.drawCanvasEllipse = function drawCanvasEllipse(ctx, ann, scale, visible) {
    App.withCanvasRotation(ctx, ann, scale, visible, () => {
      const cx=(ann.x-visible.x+ann.w/2)*scale, cy=(ann.y-visible.y+ann.h/2)*scale, rx=ann.w*scale/2, ry=ann.h*scale/2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      App.fillCanvasPattern(ctx, ann, cx-rx, cy-ry, rx*2, ry*2, true, scale);
      App.applyCanvasStrokeStyle(ctx, ann, scale);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      if ((ann.strokeStyle||'solid') === 'pen') { ctx.globalAlpha = 0.45; ctx.beginPath(); ctx.ellipse(cx+0.8, cy+0.5, rx, ry, 0, 0, Math.PI*2); ctx.stroke(); ctx.globalAlpha = 1; }
    });
  };

  App.drawCanvasFreehand = function drawCanvasFreehand(ctx, ann, scale, visible) {
    const points = Array.isArray(ann.points) ? ann.points : [];
    if (points.length < 2) return;

    App.withCanvasRotation(ctx, ann, scale, visible, () => {
      ctx.save();
      ctx.globalAlpha = App.clamp?.(Number(ann.opacity ?? 1), 0, 1) ?? 1;
      ctx.strokeStyle = ann.stroke || "#d71920";
      ctx.lineWidth = Math.max(1, (ann.strokeWidth || 1) * scale);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      App.applyCanvasStrokeStyle?.(ctx, ann, scale);

      ctx.beginPath();
      ctx.moveTo((ann.x + points[0].x - visible.x) * scale, (ann.y + points[0].y - visible.y) * scale);
      if (points.length === 2) {
        ctx.lineTo((ann.x + points[1].x - visible.x) * scale, (ann.y + points[1].y - visible.y) * scale);
      } else {
        for (let i = 1; i < points.length - 1; i++) {
          const current = points[i];
          const next = points[i + 1];
          const midX = (current.x + next.x) / 2;
          const midY = (current.y + next.y) / 2;
          ctx.quadraticCurveTo(
            (ann.x + current.x - visible.x) * scale,
            (ann.y + current.y - visible.y) * scale,
            (ann.x + midX - visible.x) * scale,
            (ann.y + midY - visible.y) * scale
          );
        }
        const last = points[points.length - 1];
        ctx.lineTo((ann.x + last.x - visible.x) * scale, (ann.y + last.y - visible.y) * scale);
      }
      ctx.stroke();

      if ((ann.strokeStyle || "solid") === "pen") {
        ctx.globalAlpha *= 0.45;
        ctx.translate(0.8, 0.5);
        ctx.stroke();
      }
      ctx.restore();
    });
  };

  App.drawCanvasLine = function drawCanvasLine(ctx, ann, scale, visible) {
    if (ann.dimension) return App.dimensionCanvas(ctx,ann,scale,visible);
    App.normalizeLineAnnotation?.(ann);
    App.applyCanvasStrokeStyle(ctx, ann, scale);

    const x1 = (ann.x1 - visible.x) * scale;
    const y1 = (ann.y1 - visible.y) * scale;
    const x2 = (ann.x2 - visible.x) * scale;
    const y2 = (ann.y2 - visible.y) * scale;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const previousAlpha = ctx.globalAlpha;
    ctx.globalAlpha = previousAlpha * (App.clamp?.(Number(ann.lineOpacity ?? 1), 0, 1) ?? 1);

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    if ((ann.strokeStyle || 'solid') === 'pen') {
      ctx.globalAlpha *= 0.45;
      ctx.beginPath();
      ctx.moveTo(x1 + 0.8, y1 + 0.5);
      ctx.lineTo(x2 + 0.8, y2 + 0.5);
      ctx.stroke();
      ctx.globalAlpha = previousAlpha * (App.clamp?.(Number(ann.lineOpacity ?? 1), 0, 1) ?? 1);
    }

    App.drawCanvasLineMarker?.(ctx, ann.startMarker, { x: x1, y: y1 }, angle + Math.PI, ann, scale);
    App.drawCanvasLineMarker?.(ctx, ann.endMarker, { x: x2, y: y2 }, angle, ann, scale);
    ctx.globalAlpha = previousAlpha;
  };

  App.drawCanvasLineMarker = function drawCanvasLineMarker(ctx, marker, point, angle, ann, scale) {
    marker = App.normalizeLineMarker?.(marker, "none") || "none";
    if (marker === "none") return;

    const strokeWidth = Math.max(1, (ann.strokeWidth || 1) * scale);
    const markerScale = App.getLineMarkerScale(ann);
    const len = Math.max(8, 12 * scale + strokeWidth * 0.9) * markerScale;
    const half = Math.max(4 * markerScale, len * 0.42);
    const left = {
      x: point.x - Math.cos(angle - Math.PI / 6) * len,
      y: point.y - Math.sin(angle - Math.PI / 6) * len
    };
    const right = {
      x: point.x - Math.cos(angle + Math.PI / 6) * len,
      y: point.y - Math.sin(angle + Math.PI / 6) * len
    };

    ctx.save();
    ctx.strokeStyle = ann.stroke || "#d71920";
    ctx.fillStyle = ann.stroke || "#d71920";
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash([]);

    if (marker === "arrow-filled") {
      ctx.beginPath();
      ctx.moveTo(point.x, point.y);
      ctx.lineTo(left.x, left.y);
      ctx.lineTo(right.x, right.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (marker === "arrow-open") {
      ctx.beginPath();
      ctx.moveTo(left.x, left.y);
      ctx.lineTo(point.x, point.y);
      ctx.lineTo(right.x, right.y);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (marker === "dot") {
      ctx.beginPath();
      ctx.arc(point.x, point.y, Math.max(3, strokeWidth * 1.45) * markerScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    const markerAngle = marker === "bar" ? angle + Math.PI / 2 : angle + Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(point.x + Math.cos(markerAngle) * half, point.y + Math.sin(markerAngle) * half);
    ctx.lineTo(point.x - Math.cos(markerAngle) * half, point.y - Math.sin(markerAngle) * half);
    ctx.stroke();
    ctx.restore();
  };
})(window.PDFStudio);
