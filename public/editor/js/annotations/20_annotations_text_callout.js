/* Richiamo del testo: geometria condivisa da editor, miniature ed esportazione. */
(function (App) {
  App.getTextCalloutLine = function (ann, branchIndex = -1) {
    if (ann?.type !== "text" || !ann.calloutEnabled) return null;
    const w = Math.max(1, ann.w), h = Math.max(1, ann.h);
    const tip = branchIndex < 0 ? ann : ann.calloutBranches?.[branchIndex] || {};
    const u = Number.isFinite(tip.calloutTipU) ? tip.calloutTipU : 1.25;
    const v = Number.isFinite(tip.calloutTipV) ? tip.calloutTipV : 2;
    const dx = (u - 0.5) * w, dy = (v - 0.5) * h;
    // Interseca il raggio centro-punta con il bordo del riquadro.
    const factor = Math.max(Math.abs(dx) / (w / 2), Math.abs(dy) / (h / 2));
    const center = { x: ann.x + w / 2, y: ann.y + h / 2 };
    const rotate = point => App.rotateExportScreenPoint(point, center, ann.rotation || 0);
    const start = rotate({ x: center.x + dx / Math.max(1, factor), y: center.y + dy / Math.max(1, factor) });
    const end = rotate({ x: ann.x + u * w, y: ann.y + v * h });
    return {
      type: "arrow", x1: start.x, y1: start.y, x2: end.x, y2: end.y,
      stroke: ann.calloutColor || ann.color || "#1f1f1f",
      strokeWidth: Math.max(1, Math.min(30, Number(ann.calloutWidth) || 2)),
      strokeStyle: "solid", startMarker: "none",
      endMarker: App.normalizeLineMarker(ann.calloutMarker, "arrow-filled"),
      markerScale: App.getLineMarkerScale({ markerScale: ann.calloutMarkerScale }),
      branchIndex, lineOpacity: 1, rotation: 0
    };
  };

  App.getTextCalloutLines = function (ann) {
    if (ann?.type !== "text" || !ann.calloutEnabled) return [];
    return [-1, ...(ann.calloutBranches || []).map((_, index) => index)]
      .map(index => App.getTextCalloutLine(ann, index));
  };

  App.setTextCalloutTip = function (ann, point, branchIndex = -1) {
    const w = Math.max(1, ann.w), h = Math.max(1, ann.h);
    const center = { x: ann.x + w / 2, y: ann.y + h / 2 };
    const local = App.rotateExportScreenPoint(point, center, -(ann.rotation || 0));
    const tip = { calloutTipU: (local.x - ann.x) / w, calloutTipV: (local.y - ann.y) / h };
    if (branchIndex < 0) Object.assign(ann, tip);
    else ann.calloutBranches = (ann.calloutBranches || []).map((branch, index) => index === branchIndex ? tip : branch);
  };

  App.restoreTextCalloutTips = function (ann, lines = []) {
    for (const line of lines) App.setTextCalloutTip(ann, { x: line.x2, y: line.y2 }, line.branchIndex);
  };

  App.applyTextCalloutProps = function (ann) {
    ann.calloutEnabled = !!App.els.textCalloutEnabled?.checked;
    ann.calloutMarker = App.els.textCalloutMarker?.value || "arrow-filled";
    ann.calloutWidth = Math.max(1, Math.min(30, Number(App.els.textCalloutWidth?.value) || 2));
    ann.calloutColor = App.els.textCalloutColor?.value || ann.color;
    ann.calloutMarkerScale = App.getLineMarkerScale({ markerScale: Number(App.els.textCalloutSize?.value || 100) / 100 });
  };

  App.loadTextCalloutProps = function (ann) {
    App.els.textCalloutEnabled.checked = !!ann.calloutEnabled;
    App.els.textCalloutMarker.value = App.normalizeLineMarker(ann.calloutMarker, "arrow-filled");
    App.els.textCalloutWidth.value = ann.calloutWidth || 2;
    App.els.textCalloutSize.value = Math.round(App.getLineMarkerScale({ markerScale: ann.calloutMarkerScale }) * 100);
    App.els.textCalloutColor.value = ann.calloutColor || ann.color || "#1f1f1f";
    App.updateTextCalloutControls();
  };

  App.updateTextCalloutControls = function () {
    const enabled = !!App.els.textCalloutEnabled?.checked;
    document.getElementById("textCalloutOptions")?.classList.toggle("hidden", !enabled);
    const preview = document.getElementById("textCalloutPreview");
    if (preview) preview.innerHTML = App.getLineMarkerPreviewSvg(App.els.textCalloutMarker.value);
  };

  App.prepareTextCalloutControls = function () {
    ["textCalloutEnabled", "textCalloutMarker", "textCalloutWidth", "textCalloutColor", "textCalloutSize"].forEach(id => {
      const control = App.els[id] = document.getElementById(id);
      control.addEventListener("input", App.updateTextCalloutControls);
    });
    for (const marker of App.LINE_MARKER_OPTIONS) {
      const option = document.createElement("option");
      option.value = marker.value;
      option.textContent = marker.label;
      App.els.textCalloutMarker.appendChild(option);
    }
    App.els.textCalloutPreview = document.getElementById("textCalloutPreview");
    App.els.textCalloutMarker.value = "arrow-filled";
    App.updateTextCalloutControls();
  };

  App.renderTextCallout = function (ann, visible, preview = false) {
    App.normalizeTextAnnotationBox?.(ann);
    for (const line of App.getTextCalloutLines(ann)) App.renderTextCalloutBranch(ann, line, visible, preview);
  };

  App.renderTextCalloutBranch = function (ann, line, visible, preview) {
    const branchIndex = line.branchIndex;
    const node = App.createShapeNode(line, visible);
    node.classList.add("text-callout-line");
    node.dataset.textId = ann.id;
    const selectable = !preview && App.state.tool === "select" && App.state.editingTextAnnId !== ann.id && !App.isAnnotationLocked?.(ann);
    node.classList.toggle("callout-selectable", selectable);
    node.classList.toggle("callout-selected", !preview && App.isAnnotationSelected(ann.id));
    node.setAttribute("aria-hidden", "true");
    if (preview) node.style.opacity = "0.65";
    if (selectable) {
      const box = App.getAnnotationBox(line);
      const hit = document.createElementNS("http://www.w3.org/2000/svg", "line");
      App.setSvgAttrs(hit, {
        x1: (line.x1 - box.x) * App.state.zoom, y1: (line.y1 - box.y) * App.state.zoom,
        x2: (line.x2 - box.x) * App.state.zoom, y2: (line.y2 - box.y) * App.state.zoom,
        stroke: "transparent", "stroke-width": Math.max(12, line.strokeWidth * App.state.zoom + 8)
      });
      hit.classList.add("callout-hit-target");
      node.appendChild(hit);
      node.addEventListener("mousedown", event => {
        if (event.button !== 0) return;
        event.preventDefault(); event.stopPropagation();
        App.clearNativePdfTextSelection?.();
        App.state.suppressNextStageClick = true;
        App.selectAnnotation(ann.id, event.shiftKey);
      });
      node.addEventListener("click", event => event.stopPropagation());
      node.addEventListener("dblclick", event => event.stopPropagation());
    }
    App.els.overlay.appendChild(node);
    if (!selectable || !App.isAnnotationSelected(ann.id) || App.hasMultiAnnotationSelection() || App.state.editingTextAnnId) return;
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = "text-callout-handle object-handle";
    handle.dataset.textId = ann.id;
    handle.dataset.branchIndex = branchIndex;
    handle.style.left = `${(line.x2 - visible.x) * App.state.zoom}px`;
    handle.style.top = `${(line.y2 - visible.y) * App.state.zoom}px`;
    handle.title = "Sposta punta · Ctrl + trascina per sdoppiare · Canc per rimuovere";
    handle.setAttribute("aria-label", `Punta freccia ${branchIndex + 2}: trascina, usa i tasti freccia o Canc`);
    handle.addEventListener("click", event => event.stopPropagation());
    handle.addEventListener("mousedown", event => {
      if (event.button !== 0) return;
      event.preventDefault(); event.stopPropagation();
      App.pushHistory("modifica freccia del testo");
      App.state.drag = {
        type: "textCallout", id: ann.id, branchIndex,
        forkRequested: !!(event.ctrlKey || event.metaKey),
        startX: event.clientX, startY: event.clientY,
        originalTip: { x: line.x2, y: line.y2 }
      };
    });
    handle.addEventListener("keydown", event => {
      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!delta && event.key !== "Delete") return;
      event.preventDefault(); event.stopPropagation();
      App.pushHistory("modifica freccia del testo");
      if (event.key === "Delete") {
        if (branchIndex >= 0) ann.calloutBranches = ann.calloutBranches.filter((_, index) => index !== branchIndex);
        else if (ann.calloutBranches?.length) {
          const [first, ...rest] = ann.calloutBranches;
          Object.assign(ann, first); ann.calloutBranches = rest;
        } else ann.calloutEnabled = false;
        App.loadTextCalloutProps(ann);
      } else {
        const step = event.shiftKey ? 10 : 1;
        App.setTextCalloutTip(ann, { x: line.x2 + delta[0] * step, y: line.y2 + delta[1] * step }, branchIndex);
      }
      App.markPageDirty(); App.renderOverlay();
      App.els.overlay.querySelector(`.text-callout-handle[data-branch-index="${branchIndex}"]`)?.focus();
      App.scheduleLiveInspectorThumbs?.();
    });
    App.els.overlay.appendChild(handle);
  };

  App.refreshTextCalloutDuringEdit = function refreshTextCalloutDuringEdit(ann) {
    const overlay = App.els?.overlay;
    const visible = App.getVisibleRect?.();
    if (!overlay || !visible) return;
    for (const node of overlay.querySelectorAll?.(".text-callout-line") || []) {
      if (node.dataset.textId === ann.id) node.remove();
    }
    for (const node of overlay.querySelectorAll?.(".text-callout-handle") || []) {
      if (node.dataset.textId === ann.id || node.dataset.id === ann.id) node.remove();
    }
    for (const line of App.getTextCalloutLines(ann)) App.renderTextCalloutBranch(ann, line, visible, false);
  };

  App.updateTextCalloutDrag = function (event) {
    const drag = App.state.drag;
    const ann = App.getCurrentPage()?.annotations.find(item => item.id === drag?.id);
    const point = App.screenToPdfPoint(event);
    if (!ann || !point) return;
    if (!drag.forked && (drag.forkRequested || event.ctrlKey || event.metaKey) &&
        Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= 4) {
      App.setTextCalloutTip(ann, drag.originalTip, drag.branchIndex);
      const source = drag.branchIndex < 0 ? ann : ann.calloutBranches[drag.branchIndex];
      ann.calloutBranches = [...(ann.calloutBranches || []), { calloutTipU: source.calloutTipU, calloutTipV: source.calloutTipV }];
      drag.branchIndex = ann.calloutBranches.length - 1;
      drag.forked = true;
    }
    App.setTextCalloutTip(ann, point, drag.branchIndex);
    App.renderOverlay();
  };

  App.finishTextCalloutDrag = async function () {
    App.state.drag = null;
    App.state.suppressNextStageClick = true;
    App.markPageDirty();
    App.renderOverlay();
    await App.renderThumbs();
  };
})(window.PDFStudio);
