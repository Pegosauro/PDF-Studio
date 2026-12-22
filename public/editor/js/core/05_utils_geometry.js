/* ==========================================================
   core/05_utils_geometry.js
   Utility coordinate e geometria
   ========================================================== */

(function (App) {
  App.getVisibleRect = function getVisibleRect(pageInfo = App.getCurrentPage()) {
    if (!pageInfo) return { x: 0, y: 0, w: 1, h: 1 };

    return pageInfo.crop || {
      x: 0,
      y: 0,
      w: pageInfo.width,
      h: pageInfo.height
    };
  };

  App.getFitZoom = function getFitZoom() {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo) return 1;

    const visible = App.getVisibleRect(pageInfo);
    const rect = App.els.stageWrap.getBoundingClientRect();

    return App.clamp(
      Math.min((rect.width - 80) / visible.w, (rect.height - 80) / visible.h),
      0.2,
      4
    );
  };

  App.screenToPdfPoint = function screenToPdfPoint(event) {
    const stage = App.els.stage.getBoundingClientRect();
    const visible = App.getVisibleRect();

    return {
      x: visible.x + (event.clientX - stage.left) / App.state.zoom,
      y: visible.y + (event.clientY - stage.top) / App.state.zoom
    };
  };

  App.isEventInsideStagePage = function isEventInsideStagePage(event) {
    const stage = App.els.stage?.getBoundingClientRect?.();
    if (!stage) return false;

    return (
      event.clientX >= stage.left &&
      event.clientX <= stage.right &&
      event.clientY >= stage.top &&
      event.clientY <= stage.bottom
    );
  };

  App.isEventInsideStageWrap = function isEventInsideStageWrap(event) {
    const wrap = App.els.stageWrap?.getBoundingClientRect?.();
    if (!wrap) return false;

    return (
      event.clientX >= wrap.left &&
      event.clientX <= wrap.right &&
      event.clientY >= wrap.top &&
      event.clientY <= wrap.bottom
    );
  };

  App.getStageWrapPdfRect = function getStageWrapPdfRect(pageInfo = App.getCurrentPage()) {
    const visible = App.getVisibleRect(pageInfo);
    const stageRect = App.els.stage?.getBoundingClientRect?.();
    const wrapRect = App.els.stageWrap?.getBoundingClientRect?.();
    const zoom = Math.max(0.1, Number(App.state.zoom) || 1);

    if (!stageRect || !wrapRect || !Number.isFinite(stageRect.left) || !Number.isFinite(wrapRect.left)) {
      return visible;
    }

    const margin = 48 / zoom;
    return {
      x: visible.x + (wrapRect.left - stageRect.left) / zoom - margin,
      y: visible.y + (wrapRect.top - stageRect.top) / zoom - margin,
      w: wrapRect.width / zoom + margin * 2,
      h: wrapRect.height / zoom + margin * 2
    };
  };

  App.normalizeRect = function normalizeRect(x1, y1, x2, y2) {
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      w: Math.max(8, Math.abs(x2 - x1)),
      h: Math.max(8, Math.abs(y2 - y1))
    };
  };

  App.getAnnotationBox = function getAnnotationBox(ann) {
    if (ann.type === "highlight" && Array.isArray(ann.rects) && ann.rects.length) {
      const left = Math.min(...ann.rects.map(rect => rect.x));
      const top = Math.min(...ann.rects.map(rect => rect.y));
      const right = Math.max(...ann.rects.map(rect => rect.x + rect.w));
      const bottom = Math.max(...ann.rects.map(rect => rect.y + rect.h));
      return { x: left, y: top, w: Math.max(1, right - left), h: Math.max(1, bottom - top) };
    }

    if (ann.type === "line" || ann.type === "arrow") {
      return {
        x: Math.min(ann.x1, ann.x2),
        y: Math.min(ann.y1, ann.y2),
        w: Math.max(1, Math.abs(ann.x2 - ann.x1)),
        h: Math.max(1, Math.abs(ann.y2 - ann.y1))
      };
    }

    return {
      x: ann.x,
      y: ann.y,
      w: ann.w,
      h: ann.h
    };
  };


  App.boxesIntersect = function boxesIntersect(a, b, padding = 0) {
    if (!a || !b) return false;

    return !((a.x + a.w) < (b.x - padding) ||
      (b.x + b.w) < (a.x - padding) ||
      (a.y + a.h) < (b.y - padding) ||
      (b.y + b.h) < (a.y - padding));
  };

  App.getAnnotationRevealSamplePoints = function getAnnotationRevealSamplePoints(ann) {
    if (!ann) return [];

    if (ann.type === "line" || ann.type === "arrow") {
      return [
        { x: ann.x1, y: ann.y1 },
        { x: ann.x2, y: ann.y2 },
        { x: (ann.x1 + ann.x2) / 2, y: (ann.y1 + ann.y2) / 2 }
      ];
    }

    if (ann.type === "freehand" && Array.isArray(ann.points) && ann.points.length) {
      const first = ann.points[0];
      const mid = ann.points[Math.floor(ann.points.length / 2)];
      const last = ann.points[ann.points.length - 1];
      return [first, mid, last]
        .filter(Boolean)
        .map(pt => ({ x: (ann.x || 0) + (Number(pt.x) || 0), y: (ann.y || 0) + (Number(pt.y) || 0) }));
    }

    if (ann.type === "highlight" && Array.isArray(ann.rects) && ann.rects.length) {
      return ann.rects.flatMap(rect => {
        const cx = rect.x + rect.w / 2;
        const cy = rect.y + rect.h / 2;
        return [
          { x: cx, y: cy },
          { x: rect.x, y: cy },
          { x: rect.x + rect.w, y: cy },
          { x: cx, y: rect.y },
          { x: cx, y: rect.y + rect.h }
        ];
      });
    }

    const box = App.getAnnotationBox(ann);
    if (!box) return [];
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;

    return [
      { x: cx, y: cy },
      { x: box.x, y: box.y },
      { x: box.x + box.w, y: box.y },
      { x: box.x, y: box.y + box.h },
      { x: box.x + box.w, y: box.y + box.h },
      { x: cx, y: box.y },
      { x: cx, y: box.y + box.h },
      { x: box.x, y: cy },
      { x: box.x + box.w, y: cy }
    ];
  };

  App.annotationsTouchForReveal = function annotationsTouchForReveal(selectedAnn, occluderAnn) {
    const selectedBox = App.getAnnotationBox(selectedAnn);
    const occluderBox = App.getAnnotationBox(occluderAnn);
    if (!selectedBox || !occluderBox) return false;

    const tolerance = Math.max(
      1,
      App.getHitTolerancePdf?.(selectedAnn) || 1,
      App.getHitTolerancePdf?.(occluderAnn) || 1
    );

    if (!App.boxesIntersect(selectedBox, occluderBox, tolerance * 0.25)) return false;

    const ix1 = Math.max(selectedBox.x, occluderBox.x) - tolerance;
    const iy1 = Math.max(selectedBox.y, occluderBox.y) - tolerance;
    const ix2 = Math.min(selectedBox.x + selectedBox.w, occluderBox.x + occluderBox.w) + tolerance;
    const iy2 = Math.min(selectedBox.y + selectedBox.h, occluderBox.y + occluderBox.h) + tolerance;

    const inIntersection = pt => pt && pt.x >= ix1 && pt.x <= ix2 && pt.y >= iy1 && pt.y <= iy2;
    const selectedPoints = (App.getAnnotationRevealSamplePoints?.(selectedAnn) || []).filter(inIntersection);
    const occluderPoints = (App.getAnnotationRevealSamplePoints?.(occluderAnn) || []).filter(inIntersection);

    if (selectedPoints.some(pt => App.hitTestAnnotation?.(pt, occluderAnn))) return true;
    if (occluderPoints.some(pt => App.hitTestAnnotation?.(pt, selectedAnn))) return true;

    const probePoints = [
      { x: (ix1 + ix2) / 2, y: (iy1 + iy2) / 2 },
      { x: ix1, y: iy1 },
      { x: ix2, y: iy1 },
      { x: ix1, y: iy2 },
      { x: ix2, y: iy2 }
    ];

    return probePoints.some(pt => App.hitTestAnnotation?.(pt, selectedAnn) && App.hitTestAnnotation?.(pt, occluderAnn));
  };

  App.shouldFadeAnnotationForSelectedReveal = function shouldFadeAnnotationForSelectedReveal(selectedAnn, occluderAnn) {
    if (!selectedAnn || !occluderAnn || selectedAnn.id === occluderAnn.id) return false;
    if (occluderAnn.pageBackground) return false;

    return App.annotationsTouchForReveal?.(selectedAnn, occluderAnn) || false;
  };
  App.annotationVisible = function annotationVisible(ann, visible) {
    const box = { ...App.getAnnotationBox(ann) };
    if (ann.dimension && App.dimensionGeometry) {
      const {lines,center,w,h}=App.dimensionGeometry(ann);
      let left=center.x-w/2,right=left+w,top=center.y-h/2,bottom=top+h;
      for (const pair of lines) for (const p of pair) {
        left=Math.min(left,p.x); right=Math.max(right,p.x);
        top=Math.min(top,p.y); bottom=Math.max(bottom,p.y);
      }
      return right>=visible.x && left<=visible.x+visible.w && bottom>=visible.y && top<=visible.y+visible.h;
    }
    for (const callout of App.getTextCalloutLines?.(ann) || []) {
      const margin = Math.max(20, (12 + callout.strokeWidth * 1.2) * (callout.markerScale || 1));
      const right = Math.max(box.x + box.w, callout.x1 + margin, callout.x2 + margin);
      const bottom = Math.max(box.y + box.h, callout.y1 + margin, callout.y2 + margin);
      box.x = Math.min(box.x, callout.x1 - margin, callout.x2 - margin);
      box.y = Math.min(box.y, callout.y1 - margin, callout.y2 - margin);
      box.w = right - box.x;
      box.h = bottom - box.y;
    }

    return (
      box.x + box.w >= visible.x &&
      box.x <= visible.x + visible.w &&
      box.y + box.h >= visible.y &&
      box.y <= visible.y + visible.h
    );
  };

  App.arrowPath = function arrowPath(x1, y1, x2, y2, len) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const p1x = x2 - len * Math.cos(angle - Math.PI / 6);
    const p1y = y2 - len * Math.sin(angle - Math.PI / 6);
    const p2x = x2 - len * Math.cos(angle + Math.PI / 6);
    const p2y = y2 - len * Math.sin(angle + Math.PI / 6);

    return `M ${x2} ${y2} L ${p1x} ${p1y} M ${x2} ${y2} L ${p2x} ${p2y}`;
  };

  App.getTextBoxMetrics = function getTextBoxMetrics(ann) {
    const fontSize = Math.max(1, Number(ann?.fontSize) || 24);
    const lines = Math.max(1, String(ann?.text || "Testo").split("\n").length);
    const paddingY = 2;
    const paddingX = 4;
    const lineHeight = fontSize * 1.18;

    return {
      paddingX,
      paddingY,
      lineHeight,
      minW: 40,
      minH: Math.max(6, lines * lineHeight + paddingY * 2)
    };
  };

  App.normalizeTextAnnotationBox = function normalizeTextAnnotationBox(ann) {
    if (!ann || ann.type !== "text") return ann;

    const metrics = App.getTextBoxMetrics(ann);
    ann.w = Math.max(metrics.minW, Number(ann.w) || 0);
    ann.h = Math.max(metrics.minH, Number(ann.h) || 0);
    return ann;
  };

  App.wrapTextToWidth = function wrapTextToWidth(text = "", measureWidth, maxWidth = Infinity) {
    const measure = typeof measureWidth === "function" ? measureWidth : value => String(value || "").length * 8;
    const widthLimit = Math.max(1, Number(maxWidth) || 1);
    const rawLines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
    const output = [];

    const pushBrokenToken = token => {
      let current = "";
      for (const char of String(token || "")) {
        const candidate = current + char;
        if (current && measure(candidate) > widthLimit) {
          output.push(current);
          current = char;
        } else {
          current = candidate;
        }
      }
      return current;
    };

    for (const rawLine of rawLines) {
      if (rawLine === "") {
        output.push("");
        continue;
      }

      const tokens = rawLine.match(/\S+|\s+/g) || [rawLine];
      let current = "";

      for (let token of tokens) {
        if (!token) continue;

        if (/^\s+$/.test(token)) {
          if (current && !/\s$/.test(current)) current += " ";
          continue;
        }

        token = String(token);
        const needsSpace = current && !/\s$/.test(current);
        const candidate = current + (needsSpace ? " " : "") + token;

        if (!current || measure(candidate.trimEnd()) <= widthLimit) {
          current = candidate;
          continue;
        }

        output.push(current.trimEnd());

        if (measure(token) <= widthLimit) {
          current = token;
          continue;
        }

        current = pushBrokenToken(token);
      }

      output.push(current.trimEnd());
    }

    return output.length ? output : [""];
  };

  App.limitWrappedTextLinesToBox = function limitWrappedTextLinesToBox(lines, ann, lineHeight, fontSize) {
    const height = Math.max(1, Number(ann?.h) || 1);
    const lh = Math.max(1, Number(lineHeight) || Number(fontSize) || 1);
    const fs = Math.max(1, Number(fontSize) || 1);
    const paddingY = App.getTextBoxMetrics?.(ann)?.paddingY || 0;
    const maxLines = Math.max(0, Math.floor((height - paddingY * 2 - fs) / lh) + 1);
    return (Array.isArray(lines) ? lines : [""]).slice(0, maxLines);
  };

})(window.PDFStudio);
