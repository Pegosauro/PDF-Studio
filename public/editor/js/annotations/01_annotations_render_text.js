/* ==========================================================
   annotations/01_annotations_render_text.js
   Rendering testo
   ========================================================== */

(function (App) {
  App.updateTextNode = function updateTextNode(node, ann, visible) {
    App.normalizeTextAnnotationBox?.(ann);
    const metrics = App.getTextBoxMetrics?.(ann) || { paddingX: 4, paddingY: 2, lineHeight: ann.fontSize * 1.18 };

    if (!node.isContentEditable && node.textContent !== (ann.text ?? "")) node.textContent = ann.text ?? "";
    node.style.left = `${(ann.x - visible.x) * App.state.zoom}px`;
    node.style.top = `${(ann.y - visible.y) * App.state.zoom}px`;
    node.style.width = `${Math.max(40, ann.w * App.state.zoom)}px`;
    node.style.height = `${Math.max(1, ann.h * App.state.zoom)}px`;
    node.style.minHeight = "0";
    node.style.padding = `${metrics.paddingY * App.state.zoom}px ${metrics.paddingX * App.state.zoom}px`;
    node.style.fontFamily = App.cssFont(ann.fontFamily);
    node.style.fontSize = `${ann.fontSize * App.state.zoom}px`;
    node.style.lineHeight = `${metrics.lineHeight * App.state.zoom}px`;
    node.style.color = ann.color;
    node.style.fontWeight = ann.fontStyle.includes("bold") ? "800" : "400";
    node.style.fontStyle = ann.fontStyle.includes("italic") ? "italic" : "normal";
    node.style.textAlign = ann.align;
    node.style.textDecoration = ann.fontStyle.includes("underline") ? "underline" : "none";
    node.style.background = ann.bgEnabled
      ? App.rgbaFromHex?.(ann.bgFill || "#ffffff", ann.bgOpacity ?? 1)
      : "transparent";
    node.style.boxShadow = ann.borderEnabled && Number(ann.borderWidth || 0) > 0
      ? `inset 0 0 0 ${Math.max(1, Number(ann.borderWidth || 1) * App.state.zoom)}px ${App.rgbaFromHex?.(ann.borderStroke || "#d71920", 1)}`
      : "none";
    node.title = "Doppio click per modificare";
    App.applyAnnotationRotationStyle?.(node, ann);
    return node;
  };

  App.createTextNode = function createTextNode(ann, visible) {
    const node = document.createElement("div");
    node.className = "ann ann-text";
    App.updateTextNode(node, ann, visible);

    node.addEventListener("dblclick", event => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      App.state.selectedAnnId = ann.id;
      App.state.selectedAnnIds = [ann.id];
      App.activateTextEdit(node, ann.id);
    });

    return node;
  };
})(window.PDFStudio);
