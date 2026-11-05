/* ==========================================================
   annotations/05_annotations_text_edit.js
   Editing testo e proprietà oggetti
   ========================================================== */

(function (App) {
  App.getTextEditValue = function getTextEditValue(node) {
    if (!node?.childNodes?.length) return String(node?.textContent ?? "").replace(/\r\n?/g, "\n");
    let value = "";
    const read = current => {
      for (const child of current.childNodes || []) {
        if (child.nodeType === 3) value += child.nodeValue || "";
        else if (child.nodeName === "BR") {
          if (!child.hasAttribute?.("data-text-edit-placeholder")) value += "\n";
        }
        else {
          const block = ["DIV", "P", "LI"].includes(child.nodeName);
          if (block && value && !value.endsWith("\n")) value += "\n";
          read(child);
          if (block && child.nextSibling && !value.endsWith("\n")) value += "\n";
        }
      }
    };
    read(node);
    return value.replace(/\r\n?/g, "\n");
  };

  App.insertTextEditLineBreak = function insertTextEditLineBreak(node) {
    const selection = window.getSelection?.();
    if (!node || !selection?.rangeCount) return false;
    const range = selection.getRangeAt(0);
    range.deleteContents();
    const lineBreak = document.createElement("br");
    range.insertNode(lineBreak);
    // A terminal BR alone is not a visible caret line in contenteditable.
    // Keep a non-content placeholder after it so typing continues on the new line.
    let trailing = lineBreak.nextSibling;
    while (trailing?.nodeType === 3 && !trailing.nodeValue) trailing = trailing.nextSibling;
    if (!trailing && lineBreak.parentNode) {
      const placeholder = document.createElement("br");
      placeholder.setAttribute("data-text-edit-placeholder", "");
      lineBreak.parentNode.appendChild(placeholder);
    }
    range.setStartAfter(lineBreak);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  };

  App.syncTextEditSelectionGeometry = function syncTextEditSelectionGeometry(ann) {
    const overlay = App.els?.overlay;
    const visible = App.getVisibleRect?.();
    if (!ann || !overlay || !visible) return;

    const box = App.getAnnotationBox?.(ann) || ann;
    const selectionBox = Array.from(overlay.querySelectorAll?.(".text-selection-box") || [])
      .find(item => item.dataset.id === ann.id);
    if (selectionBox) {
      selectionBox.style.left = `${(box.x - visible.x) * App.state.zoom}px`;
      selectionBox.style.top = `${(box.y - visible.y) * App.state.zoom}px`;
      selectionBox.style.width = `${Math.max(1, box.w * App.state.zoom)}px`;
      selectionBox.style.height = `${Math.max(1, box.h * App.state.zoom)}px`;
      App.applyAnnotationRotationStyle?.(selectionBox, ann);
    }

    const pointForMode = mode => ({
      nw: [ann.x, ann.y], ne: [ann.x + ann.w, ann.y],
      sw: [ann.x, ann.y + ann.h], se: [ann.x + ann.w, ann.y + ann.h],
      n: [ann.x + ann.w / 2, ann.y], e: [ann.x + ann.w, ann.y + ann.h / 2],
      s: [ann.x + ann.w / 2, ann.y + ann.h], w: [ann.x, ann.y + ann.h / 2]
    })[mode];

    for (const handle of overlay.querySelectorAll?.(`.object-handle[data-id="${ann.id}"]`) || []) {
      const coordinates = pointForMode(handle.dataset.resize);
      if (!coordinates) continue;
      const point = App.getRotatedScreenPoint?.(ann, coordinates[0], coordinates[1], visible);
      if (!point) continue;
      const size = App.getHandleSize?.() || 12;
      const edge = ["n", "e", "s", "w"].includes(handle.dataset.resize);
      const horizontal = ["n", "s"].includes(handle.dataset.resize);
      const width = edge ? (horizontal ? Math.max(18, size * 2) : Math.max(6, Math.round(size * 0.58))) : size;
      const height = edge ? (horizontal ? Math.max(6, Math.round(size * 0.58)) : Math.max(18, size * 2)) : size;
      handle.style.left = `${point.x - width / 2}px`;
      handle.style.top = `${point.y - height / 2}px`;
    }

    const rotateHandle = Array.from(overlay.querySelectorAll?.(".object-rotate-handle") || [])
      .find(item => item.dataset.id === ann.id);
    if (rotateHandle) {
      const anchor = App.getRotatedScreenPoint?.(ann, box.x + box.w / 2, box.y - 34 / App.state.zoom, visible);
      if (anchor) {
        const size = Math.max(18, (App.getHandleSize?.() || 12) + 6);
        rotateHandle.style.left = `${anchor.x - size / 2}px`;
        rotateHandle.style.top = `${anchor.y - size / 2}px`;
      }
    }
  };

  App.syncActiveTextEdit = function syncActiveTextEdit(node, ann, minimumHeight = 0) {
    if (!node || !ann) return;
    const calloutTips = App.getTextCalloutLines?.(ann) || [];
    ann.text = App.getTextEditValue(node);
    node.style.height = "auto";
    const metrics = App.getTextBoxMetrics?.(ann) || { minH: 6 };
    const measuredHeight = Math.max(0, Number(node.scrollHeight || 0) / Math.max(0.01, App.state.zoom || 1));
    ann.h = Math.max(Number(minimumHeight) || 0, metrics.minH, measuredHeight);
    App.restoreTextCalloutTips?.(ann, calloutTips);
    node.style.height = `${Math.max(1, ann.h * App.state.zoom)}px`;
    if (App.els?.textValue) App.els.textValue.value = ann.text;
    App.autoResizeInspectorTextArea?.();
    App.syncTextEditSelectionGeometry?.(ann);
    App.refreshTextCalloutDuringEdit?.(ann);
  };

  App.activateTextEdit = function activateTextEdit(node, id, options = {}) {
    const pageInfo = App.getCurrentPage();
    const ann = pageInfo?.annotations.find(a => a.id === id);
    if (!node || !ann) return;

    if (node.isContentEditable) return;

    App.pushHistory("modifica testo", { pageOnly: true });
    App.state.editingTextAnnId = id;

    node.contentEditable = "true";
    node.classList.add("editing");
    node.focus();

    const minimumHeight = Math.max(App.getTextBoxMetrics?.(ann)?.minH || 6, Number(ann.h) || 0);
    const state = App.state;
    let frame = null;
    const flush = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      App.syncActiveTextEdit(node, ann, minimumHeight);
    };
    const sync = () => {
      // Keep data current immediately; defer layout reads/writes to one paint.
      ann.text = App.getTextEditValue(node);
      App.requestImmediateLocalBackup?.("modifica testo");
      if (frame === null) frame = requestAnimationFrame(flush);
    };
    App.activeTextEdit = { node, ann, page: pageInfo, flush };
    const insertLineBreak = event => {
      event.preventDefault();
      if (App.insertTextEditLineBreak(node)) {
        flush();
        App.requestImmediateLocalBackup?.("modifica testo");
      }
    };

    const onKeyDown = event => {
      if (!event.isComposing && event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.altKey) insertLineBreak(event);
    };
    const onBeforeInput = event => {
      if (!event.isComposing && (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak")) insertLineBreak(event);
    };
    node.addEventListener("keydown", onKeyDown);
    node.addEventListener("beforeinput", onBeforeInput);
    node.addEventListener("input", sync);

    const range = document.createRange();
    range.selectNodeContents(node);
    if (!options.selectAll) range.collapse(false);

    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);

    node.addEventListener("blur", async () => {
      flush();
      node.removeEventListener("input", sync);
      node.removeEventListener("keydown", onKeyDown);
      node.removeEventListener("beforeinput", onBeforeInput);
      if (App.activeTextEdit?.node === node) App.activeTextEdit = null;
      ann.text = ann.text || "Testo";
      App.normalizeTextAnnotationBox?.(ann);
      if (App.state === state) App.els.textValue.value = ann.text;

      node.contentEditable = "false";
      node.classList.remove("editing");
      if (state.editingTextAnnId === id) {
        state.editingTextAnnId = null;
      }
      pageInfo.thumbVersion = (pageInfo.thumbVersion || 0) + 1;
      if (App.state === state) {
        App.requestImmediateLocalBackup?.("modifica testo");
        App.renderOverlay();
        App.queueThumbRender?.(state.pages.indexOf(pageInfo), 20);
      }
    }, { once: true });
  };

  App.finishActiveTextEdit = function finishActiveTextEdit() {
    const edit = App.activeTextEdit;
    if (!edit) return;
    edit.flush();
    edit.node.blur();
  };


  App.normalizeInspectorTextStyle = function normalizeInspectorTextStyle(style = "regular") {
    const value = String(style || "regular");
    const hasBold = value.includes("bold");
    const hasItalic = value.includes("italic");
    const hasUnderline = value.includes("underline");

    const base = hasBold && hasItalic ? "bolditalic" : hasBold ? "bold" : hasItalic ? "italic" : "regular";
    if (!hasUnderline) return base;
    return base === "regular" ? "underline" : `${base}-underline`;
  };

  App.getInspectorTextStyleValue = function getInspectorTextStyleValue() {
    const fallback = App.els.fontStyle?.value || "regular";
    return App.normalizeInspectorTextStyle?.(fallback) || fallback;
  };

  App.setInspectorTextStyleValue = function setInspectorTextStyleValue(value, sync = true) {
    if (!App.els.fontStyle) return;
    const normalized = App.normalizeInspectorTextStyle?.(value) || "regular";
    App.els.fontStyle.value = normalized;
    if (App.els.fontStyle.value !== normalized) {
      const option = document.createElement("option");
      option.value = normalized;
      option.textContent = normalized;
      App.els.fontStyle.appendChild(option);
      App.els.fontStyle.value = normalized;
    }
    if (sync) App.syncInspectorTextControls?.();
  };

  App.syncInspectorTextControls = function syncInspectorTextControls() {
    const style = App.getInspectorTextStyleValue?.() || "regular";
    const hasBold = style.includes("bold");
    const hasItalic = style.includes("italic");
    const hasUnderline = style.includes("underline");

    [
      [App.els.textBoldBtn, hasBold],
      [App.els.textItalicBtn, hasItalic],
      [App.els.textUnderlineBtn, hasUnderline]
    ].forEach(([button, active]) => {
      if (!button) return;
      button.classList.toggle("active", !!active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });

    const align = App.els.textAlign?.value || "left";
    [
      [App.els.textAlignLeftBtn, align === "left"],
      [App.els.textAlignCenterBtn, align === "center"],
      [App.els.textAlignRightBtn, align === "right"]
    ].forEach(([button, active]) => {
      if (!button) return;
      button.classList.toggle("active", !!active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
  };

  App.toggleInspectorTextStyle = async function toggleInspectorTextStyle(style) {
    const current = App.getInspectorTextStyleValue?.() || "regular";
    let hasBold = current.includes("bold");
    let hasItalic = current.includes("italic");
    let hasUnderline = current.includes("underline");

    if (style === "bold") hasBold = !hasBold;
    if (style === "italic") hasItalic = !hasItalic;
    if (style === "underline") hasUnderline = !hasUnderline;

    const base = hasBold && hasItalic ? "bolditalic" : hasBold ? "bold" : hasItalic ? "italic" : "regular";
    const next = hasUnderline ? (base === "regular" ? "underline" : `${base}-underline`) : base;
    App.setInspectorTextStyleValue?.(next);

    const ann = App.selectedAnnotation?.();
    if (ann?.type === "text") await App.applyInspectorChangesLive?.({ target: App.els.fontStyle });
  };

  App.setInspectorTextAlign = async function setInspectorTextAlign(align) {
    if (!App.els.textAlign) return;
    App.els.textAlign.value = align || "left";
    App.syncInspectorTextControls?.();

    const ann = App.selectedAnnotation?.();
    if (ann?.type === "text") await App.applyInspectorChangesLive?.({ target: App.els.textAlign });
  };

  App.autoResizeInspectorTextArea = function autoResizeInspectorTextArea() {
    const textarea = App.els.textValue;
    if (!textarea) return;
    const width = textarea.clientWidth;
    if (textarea._lastResizeValue === textarea.value && textarea._lastResizeWidth === width) return;
    textarea._lastResizeValue = textarea.value;
    textarea._lastResizeWidth = width;
    textarea.style.height = "auto";
    const next = Math.max(38, Math.min(116, textarea.scrollHeight));
    textarea.style.height = `${next}px`;
  };

  App.queueInspectorTextResize = function queueInspectorTextResize() {
    if (App.inspectorTextResizeFrame) return;
    App.inspectorTextResizeFrame = requestAnimationFrame(() => {
      App.inspectorTextResizeFrame = null;
      App.autoResizeInspectorTextArea?.();
    });
  };

  App.queueAnnotationContentRender = function queueAnnotationContentRender(ann) {
    const state = App.state;
    const page = App.getCurrentPage();
    if (!state.contentRenderAnnotations) state.contentRenderAnnotations = new Set();
    state.contentRenderAnnotations.add(ann);
    if (state.contentRenderFrame) return;
    state.contentRenderFrame = requestAnimationFrame(() => {
      state.contentRenderFrame = null;
      const pending = [...state.contentRenderAnnotations];
      state.contentRenderAnnotations.clear();
      if (App.state !== state || App.getCurrentPage() !== page) return;
      for (const item of pending) {
        if (!page.annotations.includes(item)) continue;
        const node = App.els.overlay.querySelector(`.ann[data-id="${item.id}"]`);
        if (!node) { App.queueRenderOverlay?.(); continue; }
        if (item.type === "text") {
          const tips = App.getTextCalloutLines?.(item) || [];
          App.updateTextNode?.(node, item, App.getVisibleRect());
          App.restoreTextCalloutTips?.(item, tips);
          App.syncTextEditSelectionGeometry?.(item);
          App.refreshTextCalloutDuringEdit?.(item);
        } else if (item.type === "comment") {
          node.title = `${item.author || "Autore"}: ${item.contents}`;
          node.setAttribute("aria-label", `Commento di ${item.author || "Autore"}: ${item.contents}`);
        }
      }
      App.queueInspectorTextResize?.();
    });
  };

  App.applyPropsToSelected = async function applyPropsToSelected(options = {}) {
    const ann = App.selectedAnnotation();
    if (!ann || App.isAnnotationLocked?.(ann)) return;

    const pushHistory = options.pushHistory !== false;
    const renderThumbs = options.renderThumbs !== false;

    if (pushHistory) App.pushHistory("modifica proprietà");

    if (ann.type === "text") {
      App.applyTextProps(ann);
    } else if (ann.type === "highlight") {
      App.applyHighlightProps(ann);
    } else if (ann.type === "image") {
      App.applyImageProps(ann);
    } else if (ann.type === "line" || ann.type === "arrow") {
      App.applyLineProps(ann);
    } else if (ann.type === "freehand") {
      App.applyFreehandProps(ann);
    } else if (ann.type === "comment") {
      App.applyCommentProps?.(ann);
    } else {
      App.applyShapeProps(ann);
    }

    if (ann.type !== "comment") App.applyRotationProp?.(ann);

    App.markPageDirty();
    App.updateInspectorVisibility?.();
    if (options.queueOverlay) App.queueRenderOverlay?.();
    else App.renderOverlay();
    if (renderThumbs) await App.renderThumbs();
    else App.scheduleLiveInspectorThumbs?.();
  };

  App.applyTextProps = function applyTextProps(ann) {
    App.applyTextCalloutProps?.(ann);
    ann.text = App.els.textValue.value || "Testo";
    ann.fontFamily = App.els.fontFamily.value;
    ann.fontSize = Number(App.els.fontSize.value) || 24;
    ann.color = App.els.textColor.value;
    ann.fontStyle = App.getInspectorTextStyleValue?.() || App.els.fontStyle.value || "regular";
    ann.align = App.els.textAlign.value;
    ann.bgEnabled = !!App.els.textBgEnabled?.checked;
    ann.bgFill = App.els.textBgColor?.value || ann.bgFill || "#ffffff";
    ann.bgOpacity = App.percentToOpacity?.(App.els.textBgOpacity?.value, 1) ?? 1;
    ann.borderEnabled = !!App.els.textBorderEnabled?.checked;
    ann.borderStroke = App.els.textBorderColor?.value || ann.borderStroke || "#d71920";
    ann.borderWidth = Math.max(0, Number(App.els.textBorderWidth?.value) || 0);
    App.normalizeTextAnnotationBox?.(ann);
  };

  App.applyHighlightProps = function applyHighlightProps(ann) {
    const color = App.els.highlightColor?.value || ann.fill || ann.color || "#ffd400";
    ann.color = color;
    ann.fill = color;
    ann.stroke = color;
    ann.strokeWidth = 0;
    ann.opacity = App.getHighlightOpacity();
    ann.blendMode = App.els.highlightBlendMode?.value || "multiply";
  };

  App.applyImageProps = function applyImageProps(ann) {
    ann.opacity = App.percentToOpacity?.(App.els.imageOpacity?.value, 1) ?? 1;
    ann.keepAspect = App.els.imageKeepAspect?.checked !== false;
  };


  App.applyShapeProps = function applyShapeProps(ann) {
    ann.stroke = App.els.shapeStroke.value;
    ann.fill = App.els.shapeFill.value;
    ann.strokeWidth = Number(App.els.shapeWidth.value) || 3;
    ann.strokeStyle = App.els.shapeStrokeStyle?.value || ann.strokeStyle || "solid";
    ann.fillStyle = App.els.shapeFillStyle?.value || ann.fillStyle || "solid";
    ann.hatchStyle = App.els.shapeHatchStyle?.value || ann.hatchStyle || "precise";
    ann.opacity = App.percentToOpacity?.(App.els.shapeOpacity.value, 0) ?? 0;
    App.updateInspectorGraphicPreviews?.();
  };

  App.applyFreehandProps = function applyFreehandProps(ann) {
    const stroke = App.els.freehandStroke?.value || ann.stroke || "#d71920";
    ann.stroke = stroke;
    ann.fill = stroke;
    ann.strokeWidth = Math.max(1, Number(App.els.freehandWidth?.value || ann.strokeWidth || 3) || 3);
    ann.strokeStyle = App.els.freehandStrokeStyle?.value || ann.strokeStyle || "solid";
    ann.opacity = App.percentToOpacity?.(App.els.freehandOpacity?.value, 1) ?? 1;
    ann.smoothing = Math.max(0, Math.min(80, Number(App.els.freehandSmoothing?.value ?? ann.smoothing ?? 35) || 0));
  };

  App.applyLineProps = function applyLineProps(ann) {
    const stroke = App.els.lineStroke?.value || ann.stroke || App.els.shapeStroke?.value || "#d71920";
    ann.stroke = stroke;
    ann.fill = stroke;
    ann.strokeWidth = Number(App.els.lineWidth?.value || ann.strokeWidth || 3) || 3;
    ann.strokeStyle = App.els.lineStrokeStyle?.value || ann.strokeStyle || "solid";
    ann.markerScale = App.getLineMarkerScale({ markerScale: Number(App.els.lineMarkerSize?.value || 100) / 100 });
    ann.startMarker = App.els.lineStartMarker?.value || ann.startMarker || "none";
    ann.endMarker = App.els.lineEndMarker?.value || ann.endMarker || "none";
    ann.lineOpacity = App.getLineOpacityFromInspector?.(ann.lineOpacity ?? 1) ?? 1;
    ann.opacity = 0;
    App.normalizeLineAnnotation?.(ann);
    App.updateLineAnnotationTypeFromMarkers?.(ann);
    App.updateLineMarkerPreview?.("both");
    App.updateLineStrokeStylePreview?.();
    App.updateLineFullPreview?.();
  };

  App.syncOpacityControlPair = function syncOpacityControlPair(source, range, input) {
    if (!source || !range || !input) return;
    const value = App.clamp(Number(source.value), Number(input.min || 0), Number(input.max || 100));
    range.value = Number.isFinite(value) ? value : 0;
    input.value = Number.isFinite(value) ? value : 0;
  };

  App.beginLiveInspectorHistory = function beginLiveInspectorHistory() {
    const key = `${App.getCurrentPage()?.id}:${App.state.selectedAnnId}`;
    if (App.state.liveInspectorEditing && App.state.liveInspectorKey === key) return;
    App.state.liveInspectorKey = key;
    App.state.liveInspectorEditing = true;
    App.pushHistory("modifica proprietà", { pageOnly: true });
  };

  App.finishLiveInspectorHistorySoon = function finishLiveInspectorHistorySoon() {
    const state = App.state;
    clearTimeout(state.liveInspectorTimer);
    state.liveInspectorTimer = setTimeout(() => {
      state.liveInspectorEditing = false;
    }, 700);
  };

  App.scheduleLiveInspectorThumbs = function scheduleLiveInspectorThumbs() {
    const state = App.state;
    const page = App.getCurrentPage();
    clearTimeout(state.liveInspectorThumbTimer);
    state.liveInspectorThumbTimer = setTimeout(() => {
      if (App.state !== state) return;
      const index = state.pages.indexOf(page);
      if (index >= 0) App.queueThumbRender?.(index, 20);
    }, App.state.isLargePdf ? 900 : 600);
  };

  App.updateShapeStyleControlState = function updateShapeStyleControlState() {
    const fillStyle = App.els.shapeFillStyle?.value || "solid";
    const hasFill = fillStyle !== "none";
    const hasHatch = !["none", "solid"].includes(fillStyle);

    document.querySelectorAll('[data-shape-style-option="fill-color"]').forEach(element => {
      element.classList.toggle("option-hidden", !hasFill);
    });

    document.querySelectorAll('[data-shape-style-option="fill-opacity"]').forEach(element => {
      element.classList.toggle("option-hidden", !hasFill);
    });

    document.querySelectorAll('[data-shape-style-option="hatch-style"]').forEach(element => {
      element.classList.toggle("option-hidden", !hasHatch);
    });

    [App.els.shapeFill, App.els.shapeOpacity, App.els.shapeOpacityRange].forEach(element => {
      if (element) element.disabled = !hasFill;
    });

    if (App.els.shapeHatchStyle) App.els.shapeHatchStyle.disabled = !hasHatch;
    App.updateShapeFillStylePreview?.();
  };


  App.applyInspectorChangesLive = async function applyInspectorChangesLive(event = null) {
    if (event?.target === App.els.textValue) App.queueInspectorTextResize?.();
    if (event?.target === App.els.fontStyle || event?.target === App.els.textAlign) App.syncInspectorTextControls?.();
    if (event?.target === App.els.fontFamily) App.setDocumentTextFont?.(App.els.fontFamily.value);

    const ann = App.selectedAnnotation();
    if (!ann || App.isAnnotationLocked?.(ann)) return;

    const textInput = event?.target === App.els.textValue && ann.type === "text";
    const commentInput = ann.type === "comment" && [App.els.commentText, App.els.commentAuthor].includes(event?.target);
    if (textInput || commentInput) {
      App.beginLiveInspectorHistory();
      if (textInput) ann.text = App.els.textValue.value;
      else App.applyCommentProps?.(ann);
      App.markPageDirty();
      App.queueAnnotationContentRender?.(ann);
      App.scheduleLiveInspectorThumbs?.();
      App.finishLiveInspectorHistorySoon();
      return;
    }

    if (event?.target === App.els.imageOpacityRange) {
      App.syncOpacityControlPair(App.els.imageOpacityRange, App.els.imageOpacityRange, App.els.imageOpacity);
    }

    if (event?.target === App.els.highlightOpacity || event?.target === App.els.highlightOpacityRange) {
      App.syncOpacityControlPair(event.target, App.els.highlightOpacityRange, App.els.highlightOpacity);
    }

    if (event?.target === App.els.imageOpacity) {
      App.syncOpacityControlPair(App.els.imageOpacity, App.els.imageOpacityRange, App.els.imageOpacity);
    }

    if (event?.target === App.els.freehandOpacityRange) {
      App.syncOpacityControlPair(App.els.freehandOpacityRange, App.els.freehandOpacityRange, App.els.freehandOpacity);
    }

    if (event?.target === App.els.freehandOpacity) {
      App.syncOpacityControlPair(App.els.freehandOpacity, App.els.freehandOpacityRange, App.els.freehandOpacity);
    }

    if (event?.target === App.els.shapeOpacityRange) {
      App.syncOpacityControlPair(App.els.shapeOpacityRange, App.els.shapeOpacityRange, App.els.shapeOpacity);
    }

    if (event?.target === App.els.shapeOpacity) {
      App.syncOpacityControlPair(App.els.shapeOpacity, App.els.shapeOpacityRange, App.els.shapeOpacity);
    }

    if (event?.target === App.els.textBgOpacityRange) {
      App.syncOpacityControlPair(App.els.textBgOpacityRange, App.els.textBgOpacityRange, App.els.textBgOpacity);
    }

    if (event?.target === App.els.textBgOpacity) {
      App.syncOpacityControlPair(App.els.textBgOpacity, App.els.textBgOpacityRange, App.els.textBgOpacity);
    }

    App.updateTextBoxControlState?.();
    App.updateShapeStyleControlState?.();
    App.beginLiveInspectorHistory();
    await App.applyPropsToSelected({ pushHistory: false, renderThumbs: false, queueOverlay: true });
    App.finishLiveInspectorHistorySoon();
    App.setLiveStatusSoon?.("Proprietà aggiornate");
  };

  App.deleteSelectedAnnotation = async function deleteSelectedAnnotation() {
    const pageInfo = App.getCurrentPage();
    const selected = App.selectedAnnotations?.() || [];
    if (!pageInfo || !selected.length) return;

    const lockedCount = selected.filter(App.isAnnotationLocked).length;
    const deletableIds = selected
      .filter(ann => !App.isAnnotationLocked(ann))
      .map(ann => ann.id);

    if (!deletableIds.length) {
      App.setStatus("Oggetti bloccati: sbloccali prima di eliminarli");
      return;
    }

    if (App.getSetting?.("confirmDeleteObjects") === true) {
      const confirmed = await App.showCustomConfirm?.(
        deletableIds.length > 1
          ? `Vuoi eliminare ${deletableIds.length} oggetti selezionati?`
          : "Vuoi eliminare l'oggetto selezionato?",
        {
          title: deletableIds.length > 1 ? "Elimina oggetti" : "Elimina oggetto",
          confirmText: "Elimina",
          type: "danger",
          danger: true
        }
      );
      if (!confirmed) return;
    }

    App.pushHistory(deletableIds.length > 1 ? "eliminazione oggetti" : "eliminazione oggetto");

    const toDelete = new Set(deletableIds);
    pageInfo.annotations = pageInfo.annotations.filter(a => !toDelete.has(a.id));
    App.clearAnnotationSelection?.(false);
    App.updateInspectorVisibility?.();

    App.markPageDirty();
    App.renderOverlay();
    await App.renderThumbs();

    if (lockedCount) App.setStatus(`${deletableIds.length} oggetti eliminati. ${lockedCount} bloccati ignorati.`);
    else App.setStatus(deletableIds.length > 1 ? `${deletableIds.length} oggetti eliminati` : "Oggetto eliminato");
  };
})(window.PDFStudio);
