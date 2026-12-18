/* Image object effects, in PDF points. Existing projects default to no effects. */
(function (App) {
  const defaultColor = "#2563eb";
  const shadow = Object.freeze({ dx: 3, dy: 5, blur: 10, pad: 20, color: "rgba(26,41,57,0.34)" });
  const shadowCache = new Map();

  App.getImageEffects = function getImageEffects(ann) {
    const rawWidth = Number(ann?.imageBorderWidth);
    return {
      shadow: !ann?.pageBackground && ann?.imageShadow === true,
      border: !ann?.pageBackground && ann?.imageBorder === true,
      color: /^#[0-9a-f]{6}$/i.test(ann?.imageBorderColor || "") ? ann.imageBorderColor.toLowerCase() : defaultColor,
      width: Number.isFinite(rawWidth) && rawWidth > 0 ? Math.min(20, Math.max(0.5, rawWidth)) : 2
    };
  };

  App.getImageBorderThickness = (width, w, h) => Math.min(width, w / 2, h / 2);

  App.getImageEffectCSS = function getImageEffectCSS(ann, zoom) {
    const effects = App.getImageEffects(ann);
    return {
      shadow: effects.shadow
        ? `${shadow.dx * zoom}px ${shadow.dy * zoom}px ${shadow.blur * zoom}px ${shadow.color}`
        : "",
      border: effects.border
        ? `inset 0 0 0 ${App.getImageBorderThickness(effects.width, ann.w, ann.h) * zoom}px ${effects.color}`
        : ""
    };
  };

  // Cache a bounded, transparent shadow tile independently of the original image
  // so PDF export can still embed the source image at its original resolution.
  App.getImageShadowTile = function getImageShadowTile(w, h) {
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    const { pad, blur, dx, dy, color } = shadow;
    const width = w + pad * 2;
    const height = h + pad * 2;
    const key = `${w}:${h}`;
    if (shadowCache.has(key)) {
      const tile = shadowCache.get(key);
      shadowCache.delete(key);
      shadowCache.set(key, tile);
      return tile;
    }

    const canvas = document.createElement("canvas");
    const scale = Math.min(2, 1024 / Math.max(width, height));
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const sx = canvas.width / width;
    const sy = canvas.height / height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.shadowColor = color;
    ctx.shadowOffsetX = dx * sx;
    ctx.shadowOffsetY = dy * sy;
    ctx.shadowBlur = blur * Math.min(sx, sy);
    ctx.fillRect(pad * sx, pad * sy, w * sx, h * sy);
    ctx.shadowColor = "transparent";
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillRect(pad * sx, pad * sy, w * sx, h * sy);

    const tile = { canvas, pad, width, height };
    shadowCache.set(key, tile);
    if (shadowCache.size > 8) shadowCache.delete(shadowCache.keys().next().value);
    return tile;
  };

  App.getImageEffectControls = () => ({
    panel: document.getElementById("imageEffects"),
    shadow: document.getElementById("imageShadow"),
    border: document.getElementById("imageBorder"),
    color: document.getElementById("imageBorderColor"),
    width: document.getElementById("imageBorderWidth")
  });

  App.syncImageEffectControls = function syncImageEffectControls(ann) {
    const fields = App.getImageEffectControls();
    if (!fields.panel) return;
    const visible = ann?.type === "image" && !ann.pageBackground;
    fields.panel.hidden = !visible;
    if (!visible) return;

    const effects = App.getImageEffects(ann);
    const locked = !!App.isAnnotationLocked?.(ann);
    fields.shadow.checked = effects.shadow;
    fields.border.checked = effects.border;
    fields.shadow.disabled = fields.border.disabled = locked;
    fields.color.value = effects.color;
    fields.width.value = effects.width;
    fields.color.disabled = fields.width.disabled = locked || !effects.border;
  };

  App.bindImageEffectControls = function bindImageEffectControls() {
    const fields = App.getImageEffectControls();
    if (!fields.panel) return;
    const keys = { shadow: "imageShadow", border: "imageBorder", color: "imageBorderColor", width: "imageBorderWidth" };

    const apply = (key, live) => {
      const ann = App.selectedAnnotation?.();
      if (ann?.type !== "image" || ann.pageBackground || App.isAnnotationLocked?.(ann)) return;
      const before = App.getImageEffects(ann);
      if ((key === "color" || key === "width") && !before.border) return;
      if (live && key === "width" && !Number.isFinite(fields.width.valueAsNumber)) return;

      const prop = keys[key];
      const raw = key === "shadow" || key === "border" ? fields[key].checked : fields[key].value;
      const value = App.getImageEffects({ ...ann, [prop]: raw })[key];
      if (value !== before[key]) {
        if (key === "shadow" || key === "border") {
          clearTimeout(App.state.liveInspectorTimer);
          App.state.liveInspectorEditing = false;
          App.pushHistory("modifica effetti immagine", { pageOnly: true });
        } else {
          App.beginLiveInspectorHistory?.();
          App.finishLiveInspectorHistorySoon?.();
        }
        ann[prop] = value;
        App.markPageDirty();
        App.queueRenderOverlay?.();
        App.scheduleLiveInspectorThumbs?.();
      }
      if (!live) App.syncImageEffectControls(ann);
    };

    for (const key of ["shadow", "border", "color", "width"]) {
      fields[key].addEventListener("change", () => apply(key, false));
      if (key === "color" || key === "width") fields[key].addEventListener("input", () => apply(key, true));
    }
  };
})(window.PDFStudio);
