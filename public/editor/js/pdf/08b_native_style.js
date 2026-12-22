/* Only native paths with an isolated paint operation can be restyled. */
(function (App) {
  const panel = document.getElementById("nativeStyle");
  const width = document.getElementById("vectorWidth");
  const reset = document.getElementById("vectorReset");
  const rows = [...panel.querySelectorAll("[data-paint]")];
  const supported = o => o.kind === "vector" && o.vectorPaint && !o.deleted;
  function paint(o, key, style = o.vectorStyle) {
    if (style?.[key] !== undefined) return style[key];
    const enabled = key === "stroke" ? /[SsBb]/ : /[fFbB]/;
    return enabled.test(o.originalOperator) ? o.vectorPaint[key] ?? "original" : null;
  }

  function common(items, read) {
    const first = read(items[0]);
    return items.every(item => read(item) === first) ? first : "mixed";
  }

  App.refreshNativeStyle = function (objects = App.getSelectedNativePdfObjects()) {
    const vectors = objects.filter(supported);
    panel.hidden = !vectors.length;
    if (panel.hidden) return;
    for (const row of rows) {
      const key = row.dataset.paint;
      const picker = row.querySelector("input[type=color]");
      const hex = row.querySelector("input[type=text]");
      const value = common(vectors, o => paint(o,key));
      const known = value?.startsWith("#");
      picker.value = known ? value : "#000000";
      picker.classList.toggle("unset", !known);
      hex.value = known ? value.toUpperCase() : "";
      hex.placeholder = value === "mixed" ? "Vari" : value ? "Originale" : "Nessuno";
      row.querySelector("button").disabled = vectors.some(o => !paint(o,key === "stroke" ? "fill" : "stroke")) || value === null;
    }
    const uniform = vectors.every(o => App.vectorWidthScale(o));
    const hasStroke = vectors.every(o => paint(o,"stroke"));
    width.disabled = !uniform || !hasStroke;
    const value = common(vectors, o => {
      const w = o.vectorStyle?.width ?? o.vectorPaint.lineWidth;
      return w == null ? "" : Number((w * App.vectorWidthScale(o)).toFixed(3)).toString().replace(".",",");
    });
    width.value = width.disabled || value === "mixed" ? "" : value;
    width.placeholder = width.disabled ? "—" : value === "mixed" ? "Vari" : "Originale";
    reset.disabled = !vectors.some(o => o.vectorStyle);
    document.getElementById("vectorHint").textContent = [
      vectors.length < objects.length ? "Modifica solo i tracciati compatibili (" + vectors.length + " di " + objects.length + ")." : "",
      !uniform ? "Spessore variabile per la deformazione del tracciato." : !hasStroke ? "Scegli un colore per attivare il contorno." : "",
      "Mantieni almeno il contorno o il riempimento."
    ].filter(Boolean).join(" ");
  };

  function apply(key, value) {
    const page = App.getCurrentPage();
    if (!page || App.isNativePdfProtected(page) || App.state.tool !== "pdf-object" ||
        App.state.drag || App.state.isExporting || App.state.isSavingProject) return;
    const vectors = App.getSelectedNativePdfObjects().filter(supported);
    const changes = [];
    for (const o of vectors) {
      const style = { ...o.vectorStyle };
      if (key === "reset") {
        if (o.vectorStyle) changes.push([o,null]);
        continue;
      }
      if (key === "width") {
        const scale = App.vectorWidthScale(o);
        if (!scale || !paint(o,"stroke") || !Number.isFinite(value) || value < 0 ||
            value / scale > 100000 || (value > 0 && value / scale < 0.000001)) {
          App.showToast("Inserisci uno spessore valido in millimetri.", "warning");
          return App.refreshNativeStyle();
        }
        style.width = value / scale;
      } else {
        if (value !== null && !/^#[0-9a-f]{6}$/.test(value)) {
          App.showToast("Usa un codice colore come #D71920.", "warning");
          return App.refreshNativeStyle();
        }
        style[key] = value;
        if (!paint(o,"stroke",style) && !paint(o,"fill",style)) return App.refreshNativeStyle();
      }
      if (style[key] !== o.vectorStyle?.[key]) changes.push([o,style]);
    }
    if (!changes.length) return App.refreshNativeStyle();
    App.pushHistory("aspetto tracciati PDF", { pageOnly: true });
    for (const [o,style] of changes) {
      if (style) o.vectorStyle = style;
      else delete o.vectorStyle;
    }
    App.invalidateNativePdfObjectCache(page);
    App.markPageDirty(App.state.selectedPageIndex, { reason: "aspetto tracciati PDF" });
    App.refreshNativeStyle();
    App.scheduleNativePdfObjectRender(page, 60);
  }

  reset.onclick = () => apply("reset");
  for (const row of rows) {
    const key = row.dataset.paint;
    row.querySelector("button").onclick = () => apply(key,null);
    for (const field of row.querySelectorAll("input")) {
      field.onchange = () => apply(key,"#" + field.value.trim().replace(/^#/,"").toLowerCase());
    }
  }
  width.onchange = () => {
    const raw = width.value.trim().replace(",",".");
    apply("width", /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) ? Number(raw) : NaN);
  };
  panel.addEventListener("keydown", event => {
    if (event.target.type !== "text") return;
    if (event.key === "Escape" || event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") App.refreshNativeStyle();
      event.target.blur();
    }
  });
})(window.PDFStudio);
