/* ==========================================================
   annotations/17_annotations_line_markers.js
   Estremità evolute per linee e frecce
   ========================================================== */

(function (App) {
  App.LINE_STROKE_STYLE_OPTIONS = [
    { value: "solid", label: "Normale" },
    { value: "dashed", label: "Tratteggiato" },
    { value: "dotted", label: "Puntinato" },
    { value: "pen", label: "Penna" }
  ];

  App.SHAPE_STROKE_STYLE_OPTIONS = App.LINE_STROKE_STYLE_OPTIONS;

  App.HATCH_STYLE_OPTIONS = [
    { value: "precise", label: "Preciso" },
    { value: "pen", label: "Penna" }
  ];

  App.LINE_MARKER_OPTIONS = [
    { value: "none", label: "Nessuna" },
    { value: "arrow-filled", label: "Freccia piena" },
    { value: "arrow-open", label: "Freccia aperta" },
    { value: "dot", label: "Pallino" },
    { value: "slash", label: "Linea diagonale" },
    { value: "bar", label: "Linea perpendicolare" }
  ];

  App.getDefaultLineMarker = function getDefaultLineMarker(ann, position = "end") {
    if (!ann) return "none";
    if (position === "end" && ann.type === "arrow") return "arrow-filled";
    return "none";
  };

  App.normalizeLineMarker = function normalizeLineMarker(value, fallback = "none") {
    const normalized = String(value || fallback || "none");
    return (App.LINE_MARKER_OPTIONS || []).some(item => item.value === normalized) ? normalized : fallback;
  };

  App.getLineMarkerScale = function (ann) {
    const value = Number(ann?.markerScale ?? 1);
    return Number.isFinite(value) ? Math.max(0.25, Math.min(4, value)) : 1;
  };

  App.normalizeLineAnnotation = function normalizeLineAnnotation(ann) {
    if (!ann || (ann.type !== "line" && ann.type !== "arrow")) return ann;

    ann.startMarker = App.normalizeLineMarker?.(ann.startMarker, App.getDefaultLineMarker?.(ann, "start") || "none") || "none";
    ann.endMarker = App.normalizeLineMarker?.(ann.endMarker, App.getDefaultLineMarker?.(ann, "end") || "none") || "none";
    ann.markerScale = App.getLineMarkerScale(ann);
    ann.strokeStyle = ann.strokeStyle || "solid";
    ann.stroke = ann.stroke || ann.fill || "#d71920";
    ann.fill = ann.fill || ann.stroke;
    ann.strokeWidth = Math.max(1, Number(ann.strokeWidth || 3) || 3);
    ann.lineOpacity = App.clamp?.(Number(ann.lineOpacity ?? 1), 0, 1) ?? Math.max(0, Math.min(1, Number(ann.lineOpacity ?? 1)));

    return ann;
  };

  App.lineMarkerIsArrow = function lineMarkerIsArrow(value) {
    return value === "arrow-filled" || value === "arrow-open";
  };

  App.updateLineAnnotationTypeFromMarkers = function updateLineAnnotationTypeFromMarkers(ann) {
    if (!ann || (ann.type !== "line" && ann.type !== "arrow")) return ann;
    const hasArrow = App.lineMarkerIsArrow?.(ann.startMarker) || App.lineMarkerIsArrow?.(ann.endMarker);
    ann.type = hasArrow ? "arrow" : "line";
    return ann;
  };

  App.getLineMarkerLabel = function getLineMarkerLabel(value) {
    return (App.LINE_MARKER_OPTIONS || []).find(item => item.value === value)?.label || "Nessuna";
  };

  App.getLineMarkerPreviewSvg = function getLineMarkerPreviewSvg(value = "none", side = "end") {
    const marker = App.normalizeLineMarker?.(value, "none") || "none";
    const isStart = side === "start";
    const color = "currentColor";
    const stroke = `stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
    const tipX = isStart ? 7 : 29;
    const baseX = isStart ? 16 : 20;
    const commonLine = `<line x1="7" y1="14" x2="29" y2="14" ${stroke}/>`;

    if (marker === "arrow-filled") {
      return `<svg viewBox="0 0 36 28" aria-hidden="true">${commonLine}<path d="M${tipX} 14 L${baseX} 9 L${baseX} 19 Z" fill="${color}"/></svg>`;
    }

    if (marker === "arrow-open") {
      return `<svg viewBox="0 0 36 28" aria-hidden="true">${commonLine}<path d="M${tipX} 14 L${baseX} 9 M${tipX} 14 L${baseX} 19" fill="none" ${stroke}/></svg>`;
    }

    if (marker === "dot") {
      return `<svg viewBox="0 0 36 28" aria-hidden="true">${commonLine}<circle cx="${tipX}" cy="14" r="4" fill="${color}"/></svg>`;
    }

    if (marker === "slash") {
      return `<svg viewBox="0 0 36 28" aria-hidden="true">${commonLine}<line x1="${tipX - 5}" y1="20" x2="${tipX + 5}" y2="8" ${stroke}/></svg>`;
    }

    if (marker === "bar") {
      return `<svg viewBox="0 0 36 28" aria-hidden="true">${commonLine}<line x1="${tipX}" y1="7" x2="${tipX}" y2="21" ${stroke}/></svg>`;
    }

    return `<svg viewBox="0 0 36 28" aria-hidden="true">${commonLine}</svg>`;
  };

  App.updateLineMarkerPreview = function updateLineMarkerPreview(which = "both") {
    const update = (select, preview) => {
      if (!select || !preview) return;
      const side = preview === App.els?.lineStartMarkerPreview ? "start" : "end";
      preview.innerHTML = App.getLineMarkerPreviewSvg?.(select.value, side) || "";
      preview.dataset.marker = select.value || "none";
      preview.setAttribute("aria-label", App.getLineMarkerLabel?.(select.value) || "Nessuna");
    };

    if (which === "both" || which === "start") update(App.els?.lineStartMarker, App.els?.lineStartMarkerPreview);
    if (which === "both" || which === "end") update(App.els?.lineEndMarker, App.els?.lineEndMarkerPreview);
  };

  App.setLineToolMarkerDefaults = function setLineToolMarkerDefaults(tool) {
    if (!App.els?.lineStartMarker || !App.els?.lineEndMarker) return;
    if (tool === "line") {
      App.els.lineStartMarker.value = "none";
      App.els.lineEndMarker.value = "none";
    }
    if (tool === "arrow") {
      App.els.lineStartMarker.value = "none";
      App.els.lineEndMarker.value = "arrow-filled";
    }
    App.updateLineMarkerPreview?.("both");
  };

  App.getLineOpacityFromInspector = function getLineOpacityFromInspector(fallback = 1) {
    if (App.els?.lineOpacity) return App.percentToOpacity?.(App.els.lineOpacity.value, fallback) ?? fallback;
    return fallback;
  };

})(window.PDFStudio);
