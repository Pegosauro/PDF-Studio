/* ==========================================================
   annotations/18_inspector_graphic_pickers.js
   Picker grafici per estremità linee/frecce e retini
   ========================================================== */

(function (App) {

  App.LINE_STROKE_STYLE_OPTIONS = App.LINE_STROKE_STYLE_OPTIONS || [
    { value: "solid", label: "Normale" },
    { value: "dashed", label: "Tratteggiato" },
    { value: "dotted", label: "Puntinato" },
    { value: "pen", label: "Penna" }
  ];

  App.SHAPE_STROKE_STYLE_OPTIONS = App.SHAPE_STROKE_STYLE_OPTIONS || App.LINE_STROKE_STYLE_OPTIONS;

  App.HATCH_STYLE_OPTIONS = App.HATCH_STYLE_OPTIONS || [
    { value: "precise", label: "Preciso" },
    { value: "pen", label: "Penna" }
  ];

  App.SHAPE_FILL_STYLE_OPTIONS = [
    { value: "solid", label: "Pieno" },
    { value: "none", label: "Nessuno" },
    { value: "horiz", label: "Righe orizzontali" },
    { value: "vert", label: "Righe verticali" },
    { value: "diag1", label: "Diagonali /" },
    { value: "diag2", label: "Diagonali \\" },
    { value: "cross", label: "Retino incrociato" },
    { value: "dots", label: "Punti" }
  ];

  App.dispatchInspectorSelectChange = function dispatchInspectorSelectChange(select) {
    if (!select) return;
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };

  App.closeInspectorGraphicPicker = function closeInspectorGraphicPicker() {
    const picker = document.getElementById("inspectorGraphicPicker");
    if (picker) picker.remove();
    App.state.openInspectorGraphicPicker = null;
  };

  App.positionInspectorGraphicPicker = function positionInspectorGraphicPicker(picker, trigger) {
    if (!picker || !trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 10;
    const box = picker.getBoundingClientRect();
    picker.style.left = `${Math.max(viewportPadding, Math.min(window.innerWidth - box.width - viewportPadding, rect.left))}px`;
    picker.style.top = `${Math.max(viewportPadding, Math.min(window.innerHeight - box.height - viewportPadding, rect.bottom + 6))}px`;
  };

  App.openInspectorGraphicPicker = function openInspectorGraphicPicker(config = {}) {
    const { trigger, select, options, renderOption, onPick, title = "Scegli" } = config;
    if (!trigger || !select || !Array.isArray(options)) return;

    const alreadyOpen = App.state.openInspectorGraphicPicker?.trigger === trigger;
    App.closeInspectorGraphicPicker?.();
    if (alreadyOpen) return;

    const picker = document.createElement("div");
    picker.id = "inspectorGraphicPicker";
    picker.className = "inspector-graphic-picker";
    picker.classList.toggle("icons-only", !!config.iconsOnly);
    picker.setAttribute("role", "menu");
    picker.addEventListener("mousedown", event => event.stopPropagation());
    picker.addEventListener("pointerdown", event => event.stopPropagation());
    picker.innerHTML = `<div class="inspector-graphic-picker-title">${title}</div>`;

    const applyPick = (option, event = null) => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      if (!option || !select) return;
      select.value = option.value;
      App.dispatchInspectorSelectChange?.(select);
      onPick?.(option.value);
      App.applyInspectorChangesLive?.({ target: select });
      App.closeInspectorGraphicPicker?.();
    };

    const grid = document.createElement("div");
    grid.className = "inspector-graphic-picker-grid";

    const safeOptions = options.length ? options : [{ value: select.value || "solid", label: "Corrente" }];

    grid.addEventListener("pointerdown", event => {
      const button = event.target.closest(".inspector-graphic-option");
      if (!button) return;
      const option = safeOptions.find(item => item.value === button.dataset.value);
      applyPick(option, event);
    });

    grid.addEventListener("click", event => {
      const button = event.target.closest(".inspector-graphic-option");
      if (!button) return;
      const option = safeOptions.find(item => item.value === button.dataset.value);
      applyPick(option, event);
    });

    safeOptions.forEach(option => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "inspector-graphic-option";
      button.dataset.value = option.value;
      button.setAttribute("role", "menuitem");
      button.setAttribute("aria-label", option.label);
      button.title = option.label;
      button.classList.toggle("active", select.value === option.value);
      button.innerHTML = `
        <span class="inspector-graphic-option-preview">${renderOption(option.value)}</span>
        ${config.iconsOnly ? "" : `<span class="inspector-graphic-option-label">${option.label}</span>`}
      `;
      button.addEventListener("mousedown", event => {
        event.preventDefault();
        event.stopPropagation();
      });
      grid.appendChild(button);
    });

    picker.appendChild(grid);
    document.body.appendChild(picker);
    App.positionInspectorGraphicPicker?.(picker, trigger);
    App.state.openInspectorGraphicPicker = { trigger, picker };
    if (config.iconsOnly) {
      (grid.querySelector(".active") || grid.querySelector("button"))?.focus({ preventScroll: true });
      picker.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        event.preventDefault(); event.stopPropagation();
        App.closeInspectorGraphicPicker(); trigger.focus({ preventScroll: true });
      });
    }

    setTimeout(() => {
      const closeOnOutside = event => {
        if (!picker.isConnected) {
          document.removeEventListener("pointerdown", closeOnOutside, true);
          document.removeEventListener("mousedown", closeOnOutside, true);
          return;
        }
        if (picker.contains(event.target) || trigger.contains(event.target)) return;
        App.closeInspectorGraphicPicker?.();
        document.removeEventListener("pointerdown", closeOnOutside, true);
        document.removeEventListener("mousedown", closeOnOutside, true);
      };
      document.addEventListener("pointerdown", closeOnOutside, true);
      document.addEventListener("mousedown", closeOnOutside, true);
    }, 0);
  };

  App.getShapeFillStyleLabel = function getShapeFillStyleLabel(value) {
    return (App.SHAPE_FILL_STYLE_OPTIONS || []).find(item => item.value === value)?.label || "Pieno";
  };

  App.getShapeFillStylePreviewSvg = function getShapeFillStylePreviewSvg(value = "solid") {
    const style = String(value || "solid");
    const stroke = "currentColor";
    const fill = "currentColor";
    const baseRect = '<rect x="5" y="5" width="34" height="24" rx="3" fill="none" stroke="currentColor" stroke-width="1.5"/>';

    if (style === "none") {
      return `<svg viewBox="0 0 44 34" aria-hidden="true">${baseRect}<line x1="8" y1="27" x2="36" y2="7" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".75"/></svg>`;
    }

    if (style === "solid") {
      return `<svg viewBox="0 0 44 34" aria-hidden="true"><rect x="5" y="5" width="34" height="24" rx="3" fill="${fill}" opacity=".26" stroke="${stroke}" stroke-width="1.5"/></svg>`;
    }

    const lines = [];
    const add = (x1, y1, x2, y2) => lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`);

    if (style === "horiz" || style === "cross") {
      [11, 17, 23].forEach(y => add(8, y, 36, y));
    }
    if (style === "vert" || style === "cross") {
      [13, 22, 31].forEach(x => add(x, 8, x, 26));
    }
    if (style === "diag1") {
      [[7,26,28,5],[15,29,39,5],[5,18,19,5],[25,29,39,15]].forEach(v => add(...v));
    }
    if (style === "diag2") {
      [[7,8,28,29],[15,5,39,29],[5,16,19,29],[25,5,39,19]].forEach(v => add(...v));
    }

    if (style === "dots") {
      return `<svg viewBox="0 0 44 34" aria-hidden="true">${baseRect}<circle cx="14" cy="13" r="2.1" fill="currentColor"/><circle cx="24" cy="13" r="2.1" fill="currentColor"/><circle cx="34" cy="13" r="2.1" fill="currentColor"/><circle cx="14" cy="22" r="2.1" fill="currentColor"/><circle cx="24" cy="22" r="2.1" fill="currentColor"/><circle cx="34" cy="22" r="2.1" fill="currentColor"/></svg>`;
    }

    return `<svg viewBox="0 0 44 34" aria-hidden="true">${baseRect}${lines.join("")}</svg>`;
  };

  App.updateShapeFillStylePreview = function updateShapeFillStylePreview() {
    const select = App.els?.shapeFillStyle;
    const preview = App.els?.shapeFillStylePreview;
    if (!select || !preview) return;
    preview.innerHTML = App.getShapeFillStylePreviewSvg?.(select.value) || "";
    preview.dataset.value = select.value || "solid";
    preview.setAttribute("aria-label", App.getShapeFillStyleLabel?.(select.value) || "Pieno");
  };

  App.getLineStrokeStyleLabel = function getLineStrokeStyleLabel(value) {
    return (App.LINE_STROKE_STYLE_OPTIONS || []).find(item => item.value === value)?.label || "Normale";
  };

  App.getLineStrokeStylePreviewSvg = function getLineStrokeStylePreviewSvg(value = "solid") {
    const style = String(value || "solid");
    const stroke = 'stroke="currentColor" stroke-width="3" stroke-linecap="round"';
    const dash = style === "dashed" ? ' stroke-dasharray="8 5"' : style === "dotted" ? ' stroke-dasharray="1 6"' : style === "pen" ? ' stroke-dasharray="10 4 2 4"' : '';
    const extra = style === "pen" ? '<line x1="7" y1="18" x2="37" y2="18" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-dasharray="5 7" opacity=".45"/>' : '';
    return `<svg viewBox="0 0 44 34" aria-hidden="true"><line x1="7" y1="17" x2="37" y2="17" ${stroke}${dash}/>${extra}</svg>`;
  };

  App.updateLineStrokeStylePreview = function updateLineStrokeStylePreview() {
    const select = App.els?.lineStrokeStyle;
    const preview = App.els?.lineStrokeStylePreview;
    if (!select || !preview) return;
    preview.innerHTML = App.getLineStrokeStylePreviewSvg?.(select.value) || "";
    preview.dataset.value = select.value || "solid";
    preview.setAttribute("aria-label", App.getLineStrokeStyleLabel?.(select.value) || "Normale");
  };

  App.getShapeStrokeStyleLabel = function getShapeStrokeStyleLabel(value) {
    return (App.SHAPE_STROKE_STYLE_OPTIONS || []).find(item => item.value === value)?.label || "Normale";
  };

  App.getShapeStrokeStylePreviewSvg = function getShapeStrokeStylePreviewSvg(value = "solid") {
    return App.getLineStrokeStylePreviewSvg?.(value) || "";
  };

  App.updateShapeStrokeStylePreview = function updateShapeStrokeStylePreview() {
    const select = App.els?.shapeStrokeStyle;
    const preview = App.els?.shapeStrokeStylePreview;
    if (!select || !preview) return;
    preview.innerHTML = App.getShapeStrokeStylePreviewSvg?.(select.value) || "";
    preview.dataset.value = select.value || "solid";
    preview.setAttribute("aria-label", App.getShapeStrokeStyleLabel?.(select.value) || "Normale");
  };

  App.getHatchStyleLabel = function getHatchStyleLabel(value) {
    return (App.HATCH_STYLE_OPTIONS || []).find(item => item.value === value)?.label || "Preciso";
  };

  App.getHatchStylePreviewSvg = function getHatchStylePreviewSvg(value = "precise") {
    const style = String(value || "precise");
    if (style === "pen") {
      return App.getLineStrokeStylePreviewSvg?.("pen") || `<svg viewBox="0 0 44 34" aria-hidden="true"><line x1="7" y1="17" x2="37" y2="17" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-dasharray="10 4 2 4"/></svg>`;
    }
    return App.getLineStrokeStylePreviewSvg?.("solid") || `<svg viewBox="0 0 44 34" aria-hidden="true"><line x1="7" y1="17" x2="37" y2="17" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;
  };

  App.updateHatchStylePreview = function updateHatchStylePreview() {
    const select = App.els?.shapeHatchStyle;
    const preview = App.els?.shapeHatchStylePreview;
    if (!select || !preview) return;
    preview.innerHTML = App.getHatchStylePreviewSvg?.(select.value) || "";
    preview.dataset.value = select.value || "precise";
    preview.setAttribute("aria-label", App.getHatchStyleLabel?.(select.value) || "Preciso");
  };

  App.updateLineFullPreview = function updateLineFullPreview() {
    const preview = App.els?.lineFullPreview;
    if (!preview) return;

    const start = App.els?.lineStartMarker?.value || "none";
    const end = App.els?.lineEndMarker?.value || "none";
    const strokeStyle = App.els?.lineStrokeStyle?.value || "solid";
    const width = Math.max(1, Number(App.els?.lineWidth?.value || 3) || 3);
    const dash = strokeStyle === "dashed" ? ' stroke-dasharray="8 5"' : strokeStyle === "dotted" ? ' stroke-dasharray="1 6" stroke-linecap="round"' : strokeStyle === "pen" ? ' stroke-dasharray="10 4 2 4"' : '';
    const strokeWidth = Math.max(2, Math.min(5, width));

    const markerSvg = (value, side) => {
      const marker = App.normalizeLineMarker?.(value, "none") || "none";
      const x = side === "start" ? 15 : 125;
      const dir = side === "start" ? 1 : -1;
      const fill = "currentColor";
      const stroke = `stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"`;
      if (marker === "arrow-filled") return `<path d="M${x} 18 L${x + dir * 12} 11 L${x + dir * 12} 25 Z" fill="${fill}"/>`;
      if (marker === "arrow-open") return `<path d="M${x} 18 L${x + dir * 12} 11 M${x} 18 L${x + dir * 12} 25" fill="none" ${stroke}/>`;
      if (marker === "dot") return `<circle cx="${x}" cy="18" r="5" fill="${fill}"/>`;
      if (marker === "slash") return `<line x1="${x - 5}" y1="26" x2="${x + 5}" y2="10" ${stroke}/>`;
      if (marker === "bar") return `<line x1="${x}" y1="9" x2="${x}" y2="27" ${stroke}/>`;
      return "";
    };

    preview.innerHTML = `
      <svg viewBox="0 0 140 36" aria-hidden="true">
        <line x1="15" y1="18" x2="125" y2="18" stroke="currentColor" stroke-width="${strokeWidth}"${dash}/>
        ${markerSvg(start, "start")}
        ${markerSvg(end, "end")}
      </svg>
    `;
  };

  App.updateInspectorGraphicPreviews = function updateInspectorGraphicPreviews() {
    App.updateLineMarkerPreview?.("both");
    App.updateLineStrokeStylePreview?.();
    App.updateLineFullPreview?.();
    App.updateShapeFillStylePreview?.();
    App.updateShapeStrokeStylePreview?.();
    App.updateHatchStylePreview?.();
  };

  App.createLineEndActions = function createLineEndActions() {
    if (!App.els?.lineEndMarker || App.els.lineEndActions) return;
    const row = document.querySelector(".line-marker-row");
    if (!row) return;

    const full = document.createElement("div");
    full.className = "line-full-preview";
    full.id = "lineFullPreview";
    row.insertAdjacentElement("afterend", full);
    App.els.lineFullPreview = full;

    const actions = document.createElement("div");
    actions.className = "line-end-actions";
    actions.innerHTML = `
      <button type="button" class="mini-action-btn" data-line-action="swap">Inverti estremità</button>
      <button type="button" class="mini-action-btn" data-line-action="clear">Rimuovi estremità</button>
    `;
    full.insertAdjacentElement("afterend", actions);
    App.els.lineEndActions = actions;

    actions.addEventListener("click", event => {
      const button = event.target.closest("[data-line-action]");
      if (!button) return;
      event.preventDefault();
      if (button.dataset.lineAction === "swap") {
        const start = App.els.lineStartMarker.value;
        App.els.lineStartMarker.value = App.els.lineEndMarker.value;
        App.els.lineEndMarker.value = start;
      }
      if (button.dataset.lineAction === "clear") {
        App.els.lineStartMarker.value = "none";
        App.els.lineEndMarker.value = "none";
      }
      App.dispatchInspectorSelectChange?.(App.els.lineStartMarker);
      App.dispatchInspectorSelectChange?.(App.els.lineEndMarker);
      App.updateInspectorGraphicPreviews?.();
    });
  };

  App.setupLineMarkerGraphicPicker = function setupLineMarkerGraphicPicker() {
    const bind = (select, preview, title, which, iconsOnly = false) => {
      if (!select || !preview || preview.dataset.graphicPickerBound === "1") return;
      select.classList.add("inspector-native-select-hidden");
      preview.classList.add("clickable-preview");
      preview.tabIndex = 0;
      preview.setAttribute("role", "button");
      preview.removeAttribute("aria-hidden");
      preview.setAttribute("aria-label", title);
      preview.dataset.graphicPickerBound = "1";
      const open = event => {
        event.preventDefault();
        event.stopPropagation();
        App.openInspectorGraphicPicker?.({
          trigger: preview,
          select,
          title,
          iconsOnly,
          options: App.LINE_MARKER_OPTIONS || [],
          renderOption: value => App.getLineMarkerPreviewSvg?.(value, which) || "",
          onPick: () => {
            App.updateTextCalloutControls?.();
            App.updateLineMarkerPreview?.(which);
            App.updateLineFullPreview?.();
          }
        });
      };
      preview.addEventListener("pointerdown", open);
      preview.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
      });
      preview.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        open(event);
      });
    };

    bind(App.els?.lineStartMarker, App.els?.lineStartMarkerPreview, "Estremità iniziale", "start");
    bind(App.els?.lineEndMarker, App.els?.lineEndMarkerPreview, "Estremità finale", "end");
    bind(App.els?.textCalloutMarker, App.els?.textCalloutPreview, "Punta freccia", "end", true);
  };

  App.setupLineStrokeStyleGraphicPicker = function setupLineStrokeStyleGraphicPicker() {
    const select = App.els?.lineStrokeStyle;
    if (!select || App.els.lineStrokeStylePreview) return;

    const preview = document.createElement("span");
    preview.id = "lineStrokeStylePreview";
    preview.className = "line-stroke-style-preview clickable-preview";
    preview.tabIndex = 0;
    preview.setAttribute("role", "button");
    preview.setAttribute("aria-label", "Stile linea");

    const wrap = document.createElement("div");
    wrap.className = "line-stroke-graphic-control";
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    wrap.appendChild(preview);
    select.classList.add("inspector-native-select-hidden");
    App.els.lineStrokeStylePreview = preview;

    const open = event => {
      event.preventDefault();
      event.stopPropagation();
      App.openInspectorGraphicPicker?.({
        trigger: preview,
        select,
        title: "Stile linea",
        options: App.LINE_STROKE_STYLE_OPTIONS || [],
        renderOption: value => App.getLineStrokeStylePreviewSvg?.(value) || "",
        onPick: () => {
          App.updateLineStrokeStylePreview?.();
          App.updateLineFullPreview?.();
        }
      });
    };
    preview.addEventListener("pointerdown", open);
    preview.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
    });
    preview.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      open(event);
    });
  };

  App.setupShapeFillGraphicPicker = function setupShapeFillGraphicPicker() {
    const select = App.els?.shapeFillStyle;
    if (!select || App.els.shapeFillStylePreview) return;

    const preview = document.createElement("span");
    preview.id = "shapeFillStylePreview";
    preview.className = "shape-fill-preview clickable-preview";
    preview.tabIndex = 0;
    preview.setAttribute("role", "button");
    preview.setAttribute("aria-label", "Tipo riempimento");

    const label = select.closest("label");
    const wrap = document.createElement("div");
    wrap.className = "shape-fill-graphic-control";
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    wrap.appendChild(preview);
    select.classList.add("inspector-native-select-hidden");
    App.els.shapeFillStylePreview = preview;

    const open = event => {
      event.preventDefault();
      event.stopPropagation();
      App.openInspectorGraphicPicker?.({
        trigger: preview,
        select,
        title: "Tipo riempimento",
        options: App.SHAPE_FILL_STYLE_OPTIONS || [],
        renderOption: value => App.getShapeFillStylePreviewSvg?.(value) || "",
        onPick: () => {
          App.updateShapeFillStylePreview?.();
          App.updateShapeStyleControlState?.();
        }
      });
    };
    preview.addEventListener("pointerdown", open);
    preview.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
    });
    preview.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      open(event);
    });
  };


  App.setupSelectGraphicPicker = function setupSelectGraphicPicker(config = {}) {
    const { select, previewId, className, ariaLabel, title, options, renderOption, onPick } = config;
    if (!select || App.els?.[previewId]) return;

    const preview = document.createElement("span");
    preview.id = previewId;
    preview.className = `${className || "inspector-select-preview"} clickable-preview`;
    preview.tabIndex = 0;
    preview.setAttribute("role", "button");
    preview.setAttribute("aria-label", ariaLabel || title || "Scegli");

    const wrap = document.createElement("div");
    wrap.className = `${className || "inspector-select"}-graphic-control`;
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    wrap.appendChild(preview);
    select.classList.add("inspector-native-select-hidden");
    App.els[previewId] = preview;

    const open = event => {
      event.preventDefault();
      event.stopPropagation();
      App.openInspectorGraphicPicker?.({ trigger: preview, select, title, options, renderOption, onPick });
    };
    preview.addEventListener("pointerdown", open);
    preview.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
    });
    preview.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      open(event);
    });
  };

  App.setupShapeStrokeStyleGraphicPicker = function setupShapeStrokeStyleGraphicPicker() {
    App.setupSelectGraphicPicker?.({
      select: App.els?.shapeStrokeStyle,
      previewId: "shapeStrokeStylePreview",
      className: "shape-stroke-style-preview",
      ariaLabel: "Stile contorno",
      title: "Stile contorno",
      options: App.SHAPE_STROKE_STYLE_OPTIONS || [],
      renderOption: value => App.getShapeStrokeStylePreviewSvg?.(value) || "",
      onPick: () => App.updateShapeStrokeStylePreview?.()
    });
  };

  App.setupHatchStyleGraphicPicker = function setupHatchStyleGraphicPicker() {
    App.setupSelectGraphicPicker?.({
      select: App.els?.shapeHatchStyle,
      previewId: "shapeHatchStylePreview",
      className: "shape-hatch-style-preview",
      ariaLabel: "Stile retino",
      title: "Stile retino",
      options: App.HATCH_STYLE_OPTIONS || [],
      renderOption: value => App.getHatchStylePreviewSvg?.(value) || "",
      onPick: () => App.updateHatchStylePreview?.()
    });
  };

  App.setupInspectorGraphicPickers = function setupInspectorGraphicPickers() {
    App.createLineEndActions?.();
    App.setupLineMarkerGraphicPicker?.();
    App.setupLineStrokeStyleGraphicPicker?.();
    App.setupShapeFillGraphicPicker?.();
    App.setupShapeStrokeStyleGraphicPicker?.();
    App.setupHatchStyleGraphicPicker?.();
    App.updateInspectorGraphicPreviews?.();
  };

})(window.PDFStudio);
