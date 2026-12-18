/* ==========================================================
   pdf/05_pdf_text_layer.js
   Text layer PDF.js e strumento evidenziatore testo originale
   ========================================================== */

(function (App) {
  App.updateTextLayerMode = function updateTextLayerMode() {
    const textSelectionActive = App.state.tool === "select";
    const highlightActive = App.state.tool === "highlight";
    const active = textSelectionActive || highlightActive;

    App.els.stage?.classList.toggle("pdf-text-selection-mode", active);
    App.els.stage?.classList.toggle("highlight-text-mode", highlightActive);
    App.els.pdfTextLayer?.classList.toggle("pdf-text-selection-mode", active);
    App.els.pdfTextLayer?.setAttribute("aria-hidden", active ? "false" : "true");
    if (!active) {
      App.els.pdfTextLayer?.querySelector?.(".pdf-selection-ink")?.remove();
      App.els.pdfTextLayer?.classList.remove("has-selection-ink");
    }
  };

  App.clearPdfTextLayer = function clearPdfTextLayer() {
    if (!App.els.pdfTextLayer) return;
    App.state.textLayerToken++;
    const cssWidth = parseFloat(App.els.canvas?.style?.width) || App.els.canvas?.width || 0;
    const cssHeight = parseFloat(App.els.canvas?.style?.height) || App.els.canvas?.height || 0;
    App.els.pdfTextLayer.innerHTML = "";
    App.els.pdfTextLayer.style.width = `${cssWidth}px`;
    App.els.pdfTextLayer.style.height = `${cssHeight}px`;
    App.updateTextLayerMode?.();
  };

  App.renderPdfTextLayer = async function renderPdfTextLayer(pageInfo, pdfPage, viewport, visible, token, stateRef = App.state) {
    const layer = App.els.pdfTextLayer;
    if (!layer) return;

    const localToken = ++stateRef.textLayerToken;
    const cssWidth = parseFloat(App.els.canvas?.style?.width) || App.els.canvas?.width || 0;
    const cssHeight = parseFloat(App.els.canvas?.style?.height) || App.els.canvas?.height || 0;
    layer.classList.remove("has-selection-ink");
    layer.innerHTML = "";
    layer.style.width = `${cssWidth}px`;
    layer.style.height = `${cssHeight}px`;
    layer.style.setProperty("--scale-factor", String(stateRef.zoom || 1));
    App.updateTextLayerMode?.();

    if (!pageInfo || pageInfo.blank || !pdfPage || !viewport) return;

    try {
      const textContent = await App.getSelectablePdfTextContent(pageInfo, pdfPage);
      if (App.state !== stateRef || token !== stateRef.renderToken || localToken !== stateRef.textLayerToken) return;
      App.cachePdfSearchTextContent?.(pageInfo, textContent);

      const content = document.createElement("div");
      content.className = "pdf-text-layer-content textLayer";
      if (textContent.cadLettering) content.classList.add("cad-lettering");
      content.style.left = `${-(visible.x || 0) * stateRef.zoom}px`;
      content.style.top = `${-(visible.y || 0) * stateRef.zoom}px`;
      content.style.width = `${viewport.width}px`;
      content.style.height = `${viewport.height}px`;
      content.style.setProperty("--scale-factor", String(stateRef.zoom || 1));
      layer.appendChild(content);

      const textDivs = [];
      if (window.pdfjsLib?.renderTextLayer) {
        const task = window.pdfjsLib.renderTextLayer({
          textContentSource: textContent,
          container: content,
          viewport,
          textDivs
        });

        if (task?.promise) await task.promise;
      } else if (window.pdfjsLib?.TextLayer) {
        const textLayer = new window.pdfjsLib.TextLayer({
          textContentSource: textContent,
          container: content,
          viewport
        });
        await textLayer.render();
      } else {
        App.renderSimpleTextLayerFallback?.(textContent, content, viewport);
      }

      if (App.state !== stateRef || token !== stateRef.renderToken || localToken !== stateRef.textLayerToken) return;
      for (const [index, span] of textDivs.entries()) {
        const item = textContent.items[index];
        if (!item?.str) continue;
        if (!item.str.trim()) span.classList.add("pdf-text-space");
        // PDF.js skips width fitting on single characters, including bullets.
        if (item.str.length === 1 && item.width > 0 && !span.style.transform &&
            !textContent.styles[item.fontName]?.vertical) {
          span.style.width = `${item.width * viewport.scale}px`;
          span.style.overflow = "hidden";
        }
      }
      App.renderSearchMatchesForCurrentPage?.({ scrollToActive: !!App.pdfSearch?.scrollPending });
    } catch (error) {
      App.debug?.("Text layer non disponibile", error);
      if (App.state === stateRef && localToken === stateRef.textLayerToken) layer.innerHTML = "";
    }
  };

  // PDF.js emits standalone whitespace spans and absolutely positioned BRs.
  // Read only the selected characters of each text span, keeping the BRs
  // for clipboard line breaks but never for paint or highlight geometry.
  function selectedRuns(layer, selection) {
    const content = layer?.querySelector(".pdf-text-layer-content");
    const runs = [];
    if (!content || !selection || selection.isCollapsed) return runs;
    for (let i = 0; i < selection.rangeCount; i++) {
      const range = selection.getRangeAt(i);
      if (!content.contains(range.commonAncestorContainer)) continue;
      const start = range.startContainer, end = range.endContainer;
      const first = start === content ? start.childNodes[range.startOffset]
        : start.nodeType === 3 ? start.parentNode : start;
      const last = end === content ? end.childNodes[range.endOffset - 1]
        : end.nodeType === 3 ? end.parentNode : end;
      if (!first || !last || first.parentNode !== content || last.parentNode !== content) continue;
      let newline = false;
      for (let span = first; span; span = span.nextSibling) {
        if (span.nodeName === "BR") newline = true;
        else if (span.nodeName === "SPAN" && span.firstChild?.nodeType === 3) {
          const node = span.firstChild;
          const from = node === start ? range.startOffset : span === start && range.startOffset ? node.length : 0;
          const to = node === end ? range.endOffset : span === end && !range.endOffset ? 0 : node.length;
          if (to > from) {
            runs.push({ span, node, from, to, newline, text: node.data.slice(from, to) });
            newline = false;
          }
        }
        if (span === last) break;
      }
    }
    return runs;
  }

  App.pdfSelectionText = function pdfSelectionText(runs) {
    return runs.map((run, i) => (i && run.newline ? "\n" : "") + run.text).join("");
  };

  function inkRects(layer, selection) {
    const rects = [];
    const part = document.createRange();
    for (const { span, node, from, to, text } of selectedRuns(layer, selection)) {
      if (!text.trim()) continue;
      const box = span.getBoundingClientRect();
      part.setStart(node, from);
      part.setEnd(node, to);
      for (const ink of part.getClientRects()) {
        // Browser font metrics can exceed a line's PDF advance.
        const left = Math.max(ink.left, box.left), top = Math.max(ink.top, box.top);
        const right = Math.min(ink.right, box.right), bottom = Math.min(ink.bottom, box.bottom);
        if (right > left && bottom > top) rects.push({ left, top, right, bottom });
      }
    }
    return rects;
  }

  function paintSelection() {
    const layer = App.els.pdfTextLayer;
    if (!layer) return;
    const selection = window.getSelection();
    const rects = ["select", "highlight"].includes(App.state.tool) ? inkRects(layer, selection) : [];
    layer.querySelector(".pdf-selection-ink")?.remove();
    layer.classList.toggle("has-selection-ink", !!rects.length);
    if (!rects.length) return;
    const bounds = layer.getBoundingClientRect();
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("pdf-selection-ink");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    // One fill makes overlapping fragments the same shade as adjacent text.
    path.setAttribute("d", rects.map(r =>
      `M${r.left - bounds.left} ${r.top - bounds.top}h${r.right - r.left}v${r.bottom - r.top}H${r.left - bounds.left}Z`
    ).join(""));
    svg.append(path);
    layer.append(svg);
  }

  App.bindPdfTextLayerEvents = function bindPdfTextLayerEvents() {
    if (!App.els.pdfTextLayer) return;

    let pending = false;
    document.addEventListener("selectionchange", () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; paintSelection(); });
    });
    document.addEventListener("copy", event => {
      if (event.defaultPrevented || !event.clipboardData || App.isTextEntryActive?.() ||
          App.isModalDialogActive?.() || !App.hasNativePdfTextSelection()) return;
      const text = App.pdfSelectionText(selectedRuns(App.els.pdfTextLayer, window.getSelection()));
      if (!text) return;
      event.clipboardData.setData("text/plain", text);
      event.preventDefault();
    });

    App.els.stageWrap?.addEventListener("mousedown", event => {
      if (event.button !== 0 || App.state.tool !== "select") return;
      if (event.target.closest?.(".pdf-text-layer span, .pdf-text-layer br")) return;
      App.clearNativePdfTextSelection?.();
    }, true);

    App.els.pdfTextLayer.addEventListener("mousedown", event => {
      if (App.state.tool !== "highlight") return;
      App.state.selectedAnnId = null;
      App.state.selectedAnnIds = [];
      App.renderOverlay?.();
      event.stopPropagation();
    });

    App.els.pdfTextLayer.addEventListener("mouseup", event => {
      if (App.state.tool !== "highlight") return;
      event.stopPropagation();
      window.setTimeout(() => App.createHighlightsFromSelection?.(), 0);
    });
  };

  App.clearNativePdfTextSelection = function clearNativePdfTextSelection() {
    const selection = window.getSelection?.();
    const layer = App.els.pdfTextLayer;
    if (!selection || !layer || selection.rangeCount === 0) return false;

    const belongsToPdfTextLayer = layer.contains(selection.anchorNode)
      || layer.contains(selection.focusNode)
      || Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index))
        .some(range => layer.contains(range.startContainer) || layer.contains(range.endContainer));

    if (!belongsToPdfTextLayer) return false;
    selection.removeAllRanges();
    return true;
  };

  App.hasNativePdfTextSelection = function hasNativePdfTextSelection() {
    if (App.state.tool !== "select") return false;
    const selection = window.getSelection?.();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;

    const layer = App.els.pdfTextLayer;
    if (!layer) return false;

    for (let index = 0; index < selection.rangeCount; index++) {
      const range = selection.getRangeAt(index);
      if (layer.contains(range.commonAncestorContainer)) return true;
    }

    return false;
  };

  App.createHighlightsFromSelection = async function createHighlightsFromSelection() {
    const pageInfo = App.getCurrentPage();
    const selection = window.getSelection();

    if (!pageInfo || !selection || selection.rangeCount === 0 || selection.isCollapsed) return;

    const stageRect = App.els.stage.getBoundingClientRect();
    const visible = App.getVisibleRect(pageInfo);
    const rects = [];

    for (const clientRect of inkRects(App.els.pdfTextLayer, selection)) {
      const left = Math.max(clientRect.left, stageRect.left);
      const top = Math.max(clientRect.top, stageRect.top);
      const right = Math.min(clientRect.right, stageRect.right);
      const bottom = Math.min(clientRect.bottom, stageRect.bottom);
      if (right <= left || bottom <= top) continue;
      rects.push({
        x: visible.x + (left - stageRect.left) / App.state.zoom,
        y: visible.y + (top - stageRect.top) / App.state.zoom,
        w: (right - left) / App.state.zoom,
        h: (bottom - top) / App.state.zoom
      });
    }

    selection.removeAllRanges();

    const merged = App.mergeHighlightRects(rects)
      .filter(rect => rect.w >= 2 && rect.h >= 2);

    if (!merged.length) {
      App.setStatus("Nessun testo selezionato da evidenziare");
      return;
    }

    App.pushHistory("evidenziazione testo PDF");

    const highlight = App.createHighlightAnnotation(merged);
    pageInfo.annotations.push(highlight);

    App.state.selectedAnnId = highlight.id;
    App.state.selectedAnnIds = [highlight.id];
    App.markPageDirty();
    App.updateInspectorVisibility?.();
    App.renderOverlay();
    await App.renderThumbs();
    App.setStatus(`Evidenziazione aggiunta su ${merged.length} area${merged.length > 1 ? "e" : ""}`);
  };

  App.createHighlightAnnotation = function createHighlightAnnotation(rectOrRects) {
    const rects = Array.isArray(rectOrRects) ? rectOrRects : [rectOrRects];
    const bounds = App.getAnnotationsBounds?.(rects.map(rect => ({ type: "rect", ...rect }))) || rects[0];
    const color = App.els.highlightColor?.value || "#ffd400";
    const opacity = App.getHighlightOpacity();
    const blendMode = App.els.highlightBlendMode?.value || "multiply";

    return {
      id: App.uid(),
      type: "highlight",
      x: Math.max(0, bounds.x),
      y: Math.max(0, bounds.y),
      w: Math.max(2, bounds.w),
      h: Math.max(2, bounds.h),
      rects: rects.map(rect => ({
        x: Math.max(0, rect.x),
        y: Math.max(0, rect.y),
        w: Math.max(2, rect.w),
        h: Math.max(2, rect.h)
      })),
      color,
      fill: color,
      stroke: color,
      strokeWidth: 0,
      opacity,
      blendMode,
      rotation: 0
    };
  };

  App.mergeHighlightRects = function mergeHighlightRects(rects) {
    const sorted = [...rects].sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2) || a.x - b.x);
    const merged = [];

    for (const rect of sorted) {
      const current = merged[merged.length - 1];
      if (!current) {
        merged.push({ ...rect });
        continue;
      }

      const currentCenter = current.y + current.h / 2;
      const rectCenter = rect.y + rect.h / 2;
      const sameLine = Math.abs(currentCenter - rectCenter) <= Math.max(current.h, rect.h) * 0.45;
      const gap = Math.min(4, Math.max(current.h, rect.h) * 0.4);
      const closeEnough = rect.x <= current.x + current.w + gap && current.x <= rect.x + rect.w + gap;

      if (sameLine && closeEnough) {
        const left = Math.min(current.x, rect.x);
        const top = Math.min(current.y, rect.y);
        const right = Math.max(current.x + current.w, rect.x + rect.w);
        const bottom = Math.max(current.y + current.h, rect.y + rect.h);
        current.x = left;
        current.y = top;
        current.w = right - left;
        current.h = bottom - top;
      } else {
        merged.push({ ...rect });
      }
    }

    return merged;
  };

  App.renderSimpleTextLayerFallback = function renderSimpleTextLayerFallback(textContent, container, viewport) {
    const Util = window.pdfjsLib?.Util;
    if (!Util || !textContent?.items?.length) return;

    for (const item of textContent.items) {
      if (!item.str) continue;

      const tx = Util.transform(viewport.transform, item.transform);
      const span = document.createElement("span");
      span.textContent = item.str;
      span.style.left = `${tx[4]}px`;
      span.style.top = `${tx[5]}px`;
      span.style.fontSize = `${Math.hypot(tx[2], tx[3]) || 10}px`;
      span.style.transform = `scaleX(${Math.max(0.1, item.width / Math.max(1, item.str.length * 5))})`;
      container.appendChild(span);
    }
  };
})(window.PDFStudio);
