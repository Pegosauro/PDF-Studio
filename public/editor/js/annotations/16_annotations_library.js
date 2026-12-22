/* ==========================================================
   annotations/16_annotations_library.js
   Libreria simboli e testi preimpostati
   ========================================================== */

(function (App) {
  const STORAGE_KEY = "pdfstudio_library_v1";
  const FILE_VERSION = "pdfstudio_lib_v1";

  App.ensureLibraryState = function ensureLibraryState() {
    if (!App.state.library || typeof App.state.library !== "object") {
      App.state.library = { symbols: [], texts: [] };
    }
    if (!Array.isArray(App.state.library.symbols)) App.state.library.symbols = [];
    if (!Array.isArray(App.state.library.texts)) App.state.library.texts = [];
    if (!App.state.libraryTab) App.state.libraryTab = "symbols";
  };

  App.loadLibraryFromStorage = function loadLibraryFromStorage() {
    App.ensureLibraryState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      App.importLibraryData(data, { merge: false, silent: true });
    } catch (error) {
      App.logDiagnosticWarning?.(`Libreria locale non leggibile: ${error.message}`);
    }
  };

  App.saveLibraryToStorage = function saveLibraryToStorage() {
    App.ensureLibraryState();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(App.getLibraryExportData()));
    } catch (error) {
      App.showToast?.("Libreria non salvata nel browser: spazio locale insufficiente.", "warning");
    }
  };

  App.getLibraryExportData = function getLibraryExportData() {
    App.ensureLibraryState();
    return {
      type: FILE_VERSION,
      app: "PDF Studio",
      exportedAt: new Date().toISOString(),
      library: App.deepClonePlain?.(App.state.library) || JSON.parse(JSON.stringify(App.state.library))
    };
  };

  App.importLibraryData = function importLibraryData(data, options = {}) {
    App.ensureLibraryState();
    const library = data?.library || data;
    const symbols = Array.isArray(library?.symbols) ? library.symbols : [];
    const texts = Array.isArray(library?.texts) ? library.texts : [];

    const normalized = {
      symbols: symbols.filter(item => item && Array.isArray(item.annotations) && item.annotations.some(App.isValidLibraryAnnotation)),
      texts: texts.filter(item => item && item.annotation && item.annotation.type === "text")
    };

    if (options.merge) {
      App.state.library.symbols.push(...normalized.symbols.map(App.prepareImportedLibraryItem));
      App.state.library.texts.push(...normalized.texts.map(App.prepareImportedLibraryItem));
    } else {
      App.state.library = {
        symbols: normalized.symbols.map(App.prepareImportedLibraryItem),
        texts: normalized.texts.map(App.prepareImportedLibraryItem)
      };
    }

    App.saveLibraryToStorage?.();
    App.renderLibraryPanel?.();
    if (!options.silent) {
      const total = App.state.library.symbols.length + App.state.library.texts.length;
      App.setStatus?.(`Libreria importata: ${total} elementi disponibili`);
    }
    return true;
  };


  App.isValidLibraryAnnotation = function isValidLibraryAnnotation(ann) {
    if (!ann || typeof ann !== "object") return false;
    const validTypes = new Set(["text", "rect", "ellipse", "line", "arrow", "highlight", "image", "freehand"]);
    return validTypes.has(ann.type);
  };

  App.normalizeLibraryAnnotation = function normalizeLibraryAnnotation(ann) {
    const copy = App.deepClonePlain?.(ann) || JSON.parse(JSON.stringify(ann));
    copy.id = copy.id || App.uid();
    if (["rect", "ellipse", "text", "highlight", "image", "freehand"].includes(copy.type)) {
      copy.x = Number(copy.x || 0);
      copy.y = Number(copy.y || 0);
      copy.w = Math.max(1, Number(copy.w || 1));
      copy.h = Math.max(1, Number(copy.h || 1));
    }
    if (["line", "arrow"].includes(copy.type)) {
      copy.x1 = Number(copy.x1 || 0);
      copy.y1 = Number(copy.y1 || 0);
      copy.x2 = Number(copy.x2 || copy.x1 || 0);
      copy.y2 = Number(copy.y2 || copy.y1 || 0);
      App.normalizeLineAnnotation?.(copy);
    }
    if (copy.type === "highlight" && !Array.isArray(copy.rects)) copy.rects = [];
    if (copy.type === "freehand" && !Array.isArray(copy.points)) copy.points = [];
    return copy;
  };

  App.sanitizeLibraryItemName = function sanitizeLibraryItemName(name, fallback = "Elemento libreria") {
    const cleaned = String(name || "").replace(/\s+/g, " ").trim();
    return cleaned ? cleaned.slice(0, 80) : fallback;
  };

  App.requestLibraryItemName = function requestLibraryItemName(options = {}) {
    const existing = document.getElementById("librarySaveDialog");
    if (existing) existing.remove();

    const title = options.title || "Salva in libreria";
    const description = options.description || "Assegna un nome all’elemento selezionato.";
    const label = options.label || "Nome elemento";
    const defaultName = App.sanitizeLibraryItemName(options.defaultName || "Elemento libreria");
    const meta = options.meta || "";

    return new Promise(resolve => {
      const dialog = document.createElement("div");
      dialog.id = "librarySaveDialog";
      dialog.className = "library-save-backdrop";
      dialog.innerHTML = `
        <div class="library-save-dialog" role="dialog" aria-modal="true" aria-labelledby="librarySaveTitle">
          <div class="library-save-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5V20l-7-3.2L5 20V6.5Z"/></svg>
          </div>
          <div class="library-save-content">
            <h2 id="librarySaveTitle">${App.escapeHtml?.(title) || title}</h2>
            <p>${App.escapeHtml?.(description) || description}</p>
            ${meta ? `<div class="library-save-meta">${App.escapeHtml?.(meta) || meta}</div>` : ""}
            <label>
              ${App.escapeHtml?.(label) || label}
              <input id="librarySaveNameInput" type="text" maxlength="80" value="${App.escapeHtml?.(defaultName) || defaultName}" autocomplete="off" />
            </label>
            <div class="library-save-error" id="librarySaveError" aria-live="polite"></div>
            <div class="library-save-actions">
              <button class="btn small ghost" type="button" data-library-save-action="cancel">Annulla</button>
              <button class="btn small primary" type="button" data-library-save-action="confirm">Salva</button>
            </div>
          </div>
        </div>`;

      const close = value => {
        document.removeEventListener("keydown", onKeyDown);
        dialog.remove();
        resolve(value);
      };

      const confirm = () => {
        const input = dialog.querySelector("#librarySaveNameInput");
        const error = dialog.querySelector("#librarySaveError");
        const name = App.sanitizeLibraryItemName(input?.value || "", "");
        if (!name) {
          if (error) error.textContent = "Inserisci un nome per salvare l’elemento.";
          input?.focus();
          return;
        }
        close(name);
      };

      const onKeyDown = event => {
        if (event.key === "Escape") close(null);
        if (event.key === "Enter") {
          event.preventDefault();
          confirm();
        }
      };

      let backdropPointerStarted = false;

      dialog.addEventListener("pointerdown", event => {
        backdropPointerStarted = event.target === dialog;
      });

      dialog.addEventListener("click", event => {
        const action = event.target.closest("[data-library-save-action]")?.dataset.librarySaveAction;
        const isBackdropClick = event.target === dialog && backdropPointerStarted;
        backdropPointerStarted = false;

        if (isBackdropClick || action === "cancel") close(null);
        if (action === "confirm") confirm();
      });

      document.body.appendChild(dialog);
      document.addEventListener("keydown", onKeyDown);

      requestAnimationFrame(() => {
        const input = dialog.querySelector("#librarySaveNameInput");
        input?.focus();
        input?.select();
      });
    });
  };

  App.prepareImportedLibraryItem = function prepareImportedLibraryItem(item) {
    const copy = App.deepClonePlain?.(item) || JSON.parse(JSON.stringify(item));
    copy.id = String(copy.id || App.uid()).replace(/[^a-zA-Z0-9_-]/g, "") || App.uid();
    copy.name = App.sanitizeLibraryItemName(copy.name);
    copy.createdAt = Number(copy.createdAt) || Date.now();

    if (Array.isArray(copy.annotations)) {
      copy.annotations = copy.annotations
        .filter(App.isValidLibraryAnnotation)
        .map(App.normalizeLibraryAnnotation);
    }

    if (copy.annotation) {
      copy.annotation = App.normalizeLibraryAnnotation(copy.annotation);
    }

    return copy;
  };

  App.bindLibraryEvents = function bindLibraryEvents() {
    App.els.libraryCloseBtn?.addEventListener("click", () => App.closeLibraryPanel?.());
    App.els.saveSymbolBtn?.addEventListener("click", App.saveSelectedAsLibrarySymbol);
    App.els.saveTextPresetBtn?.addEventListener("click", App.saveSelectedAsTextPreset);
    App.els.exportLibraryBtn?.addEventListener("click", App.exportLibraryFile);
    App.els.importLibraryBtn?.addEventListener("click", () => App.els.importLibraryInput?.click());
    App.els.importLibraryInput?.addEventListener("change", App.onImportLibraryFile);

    document.querySelectorAll("[data-library-tab]").forEach(button => {
      button.addEventListener("click", () => {
        App.state.libraryTab = button.dataset.libraryTab || "symbols";
        App.renderLibraryPanel?.();
      });
    });

    App.els.libraryList?.addEventListener("click", async event => {
      const button = event.target.closest("[data-library-action]");
      if (!button) return;
      const action = button.dataset.libraryAction;
      const id = button.closest("[data-library-id]")?.dataset.libraryId;
      if (!id) return;
      event.preventDefault();
      if (action === "insert") await App.insertLibraryItem(id, { direct: false });
      if (action === "duplicate") await App.duplicateLibraryItem(id);
      if (action === "rename") await App.renameLibraryItem(id);
      if (action === "delete") await App.deleteLibraryItem(id);
    });

    App.els.libraryList?.addEventListener("dblclick", async event => {
      const insertButton = event.target.closest(".library-insert");
      if (!insertButton) return;
      const id = insertButton.closest("[data-library-id]")?.dataset.libraryId;
      if (!id) return;
      event.preventDefault();
      App.clearPendingLibraryPlacement?.({ render: false, silent: true });
      await App.insertLibraryItem(id, { direct: true });
    });
  };

  App.toggleLibraryPanel = function toggleLibraryPanel(force) {
    const next = typeof force === "boolean" ? force : !App.state.libraryOpen;
    if (next) return App.openLibraryPanel();
    return App.closeLibraryPanel();
  };

  App.openLibraryPanel = function openLibraryPanel() {
    App.ensureLibraryState();
    App.state.libraryOpen = true;
    App.els.libraryBtn?.classList.add("active");
    App.renderLibraryPanel?.();
    App.updateInspectorVisibility?.();
  };

  App.closeLibraryPanel = function closeLibraryPanel() {
    App.state.libraryOpen = false;
    App.els.libraryBtn?.classList.remove("active");
    App.updateInspectorVisibility?.();
  };

  App.renderLibraryPanel = function renderLibraryPanel() {
    App.ensureLibraryState();
    if (!App.els.libraryList) return;

    document.querySelectorAll("[data-library-tab]").forEach(button => {
      button.classList.toggle("active", button.dataset.libraryTab === App.state.libraryTab);
    });

    const tab = App.state.libraryTab === "texts" ? "texts" : "symbols";
    const items = App.state.library[tab] || [];
    if (!items.length) {
      App.els.libraryList.innerHTML = `<div class="library-empty">${tab === "texts" ? "Nessun testo salvato." : "Nessun simbolo salvato."}</div>`;
      return;
    }

    App.els.libraryList.innerHTML = items.map(item => App.libraryItemHtml(item, tab)).join("");
  };

  App.libraryItemHtml = function libraryItemHtml(item, tab) {
    const name = App.escapeHtml?.(item.name || "Elemento") || String(item.name || "Elemento");
    const safeId = App.escapeHtml?.(item.id || "") || String(item.id || "");
    const rawMeta = tab === "texts"
      ? (App.getLibraryTextPreview(item.annotation) || "Testo")
      : App.getLibrarySymbolMeta(item);
    const meta = App.escapeHtml?.(rawMeta) || rawMeta;

    return `
      <div class="library-item library-item-${tab}${App.state.pendingLibraryPlacement?.id === item.id ? " library-item-armed" : ""}" data-library-id="${safeId}">
        <button class="library-insert" type="button" data-library-action="insert" title="Inserisci">
          <span class="library-preview">${App.libraryPreviewSvg(item, tab)}</span>
          <span class="library-info"><strong>${name}</strong><small>${meta}</small></span>
        </button>
        <div class="library-item-actions" aria-label="Azioni elemento libreria">
          <button class="icon-action-btn" type="button" data-library-action="duplicate" title="Duplica" aria-label="Duplica">
            <svg viewBox="0 0 24 24"><rect x="8" y="8" width="10" height="10" rx="2"/><path d="M6 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </button>
          <button class="icon-action-btn" type="button" data-library-action="rename" title="Rinomina" aria-label="Rinomina">
            <svg viewBox="0 0 24 24"><path d="m4 20 4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z"/><path d="m13.5 7.5 3 3"/></svg>
          </button>
          <button class="icon-action-btn danger-icon" type="button" data-library-action="delete" title="Elimina" aria-label="Elimina">
            <svg viewBox="0 0 24 24"><path d="M5 7h14"/><path d="M9 7V5h6v2"/><path d="M8 10v9"/><path d="M16 10v9"/><path d="M7 7l1 13h8l1-13"/></svg>
          </button>
        </div>
      </div>`;
  };

  App.getLibrarySymbolMeta = function getLibrarySymbolMeta(item = {}) {
    const annotations = Array.isArray(item.annotations) ? item.annotations : [];
    if (!annotations.length) return "Simbolo";
    if (annotations.length > 1) return `${annotations.length} oggetti`;
    return App.getAnnotationDisplayName?.(annotations[0]) || "Simbolo";
  };

  App.getLibraryTextPreview = function getLibraryTextPreview(ann = {}) {
    const text = String(ann.text || "Testo").replace(/\s+/g, " ").trim();
    return text.length > 38 ? `${text.slice(0, 35)}...` : text;
  };

  App.escapeXmlAttr = function escapeXmlAttr(value = "") {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  };

  App.escapeXmlText = function escapeXmlText(value = "") {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  };

  App.libraryPreviewSvg = function libraryPreviewSvg(item, tab) {
    try {
      if (tab === "texts") return App.libraryTextPreviewSvg(item?.annotation || {});
      return App.librarySymbolPreviewSvg(item);
    } catch (error) {
      App.logDiagnosticWarning?.(`Anteprima libreria non generata: ${error.message}`);
      return tab === "texts"
        ? `<svg viewBox="0 0 120 72"><path d="M18 20h84M28 20v36M68 20v36M18 56h34"/></svg>`
        : `<svg viewBox="0 0 120 72"><rect x="18" y="18" width="36" height="28" rx="4"/><circle cx="78" cy="36" r="16"/><path d="M20 58h80"/></svg>`;
    }
  };

  App.libraryTextPreviewSvg = function libraryTextPreviewSvg(ann = {}) {
    const fill = ann.bgEnabled ? (ann.bgFill || "#ffffff") : "transparent";
    const fillOpacity = ann.bgEnabled ? App.clamp?.(Number(ann.bgOpacity ?? 1), 0, 1) ?? 1 : 0;
    const stroke = ann.borderEnabled ? (ann.borderStroke || "#d71920") : "transparent";
    const strokeWidth = ann.borderEnabled ? Math.max(0.8, Math.min(4, Number(ann.borderWidth || 1))) : 0;
    const color = ann.color || "#111111";
    const fontSize = Math.max(10, Math.min(22, Number(ann.fontSize || 18)));
    const fontFamily = App.escapeXmlAttr(App.cssFont?.(ann.fontFamily || "Helvetica") || "Helvetica, Arial, sans-serif");
    const weight = String(ann.fontStyle || "").includes("bold") ? "800" : "500";
    const italic = String(ann.fontStyle || "").includes("italic") ? "italic" : "normal";
    const decoration = String(ann.fontStyle || "").includes("underline") ? "underline" : "none";
    const align = ann.align === "center" ? "center" : ann.align === "right" ? "right" : "left";
    const text = App.escapeXmlText(App.getLibraryTextPreview(ann) || "Testo");

    return `<svg viewBox="0 0 120 72" xmlns="http://www.w3.org/2000/svg">
      <rect x="8" y="10" width="104" height="52" rx="8" fill="${App.escapeXmlAttr(fill)}" fill-opacity="${fillOpacity}" stroke="${App.escapeXmlAttr(stroke)}" stroke-width="${strokeWidth}"/>
      <foreignObject x="14" y="16" width="92" height="40">
        <div xmlns="http://www.w3.org/1999/xhtml" style="width:92px;height:40px;overflow:hidden;display:flex;align-items:center;justify-content:${align === "center" ? "center" : align === "right" ? "flex-end" : "flex-start"};font-family:${fontFamily};font-size:${fontSize}px;line-height:1.15;color:${App.escapeXmlAttr(color)};font-weight:${weight};font-style:${italic};text-decoration:${decoration};text-align:${align};white-space:normal;word-break:break-word;">
          ${text}
        </div>
      </foreignObject>
    </svg>`;
  };

  App.librarySymbolPreviewSvg = function librarySymbolPreviewSvg(item = {}) {
    const annotations = (Array.isArray(item.annotations) ? item.annotations : [])
      .filter(App.isValidLibraryAnnotation)
      .map(ann => App.normalizeLibraryAnnotation(ann));

    if (!annotations.length) {
      return `<svg viewBox="0 0 120 72"><rect x="18" y="18" width="36" height="28" rx="4"/><circle cx="78" cy="36" r="16"/><path d="M20 58h80"/></svg>`;
    }

    const bounds = App.getAnnotationsBounds?.(annotations) || item.bounds || { x: 0, y: 0, w: 120, h: 72 };
    const pad = Math.max(8, Math.max(bounds.w, bounds.h) * 0.08);
    const viewBox = `${bounds.x - pad} ${bounds.y - pad} ${Math.max(1, bounds.w + pad * 2)} ${Math.max(1, bounds.h + pad * 2)}`;
    const body = annotations.map(ann => App.libraryAnnotationPreviewElement(ann)).join("\n");

    return `<svg viewBox="${App.escapeXmlAttr(viewBox)}" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet">${body}</svg>`;
  };

  App.libraryAnnotationRotation = function libraryAnnotationRotation(ann = {}, box = null) {
    const angle = Number(ann.rotation || 0);
    if (!angle) return "";
    const b = box || App.getAnnotationBox?.(ann);
    if (!b) return "";
    return ` transform="rotate(${angle} ${b.x + b.w / 2} ${b.y + b.h / 2})"`;
  };

  App.libraryAnnotationPreviewElement = function libraryAnnotationPreviewElement(ann = {}) {
    const box = App.getAnnotationBox?.(ann) || { x: ann.x || 0, y: ann.y || 0, w: ann.w || 1, h: ann.h || 1 };
    const stroke = App.escapeXmlAttr(ann.stroke || ann.color || "#d71920");
    const fill = App.escapeXmlAttr(ann.fill || ann.bgFill || "#ffffff");
    const strokeWidth = Math.max(0.8, Number(ann.strokeWidth || ann.borderWidth || 1));
    const opacity = App.clamp?.(Number(ann.opacity ?? ann.lineOpacity ?? 1), 0, 1) ?? 1;
    const dash = App.getLibraryPreviewDashArray?.(ann.strokeStyle, strokeWidth);
    const dashAttr = dash ? ` stroke-dasharray="${dash}"` : "";

    if (ann.type === "rect") {
      return `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="4" fill="${fill}" fill-opacity="${App.clamp?.(Number(ann.opacity ?? 0), 0, 1) ?? 0}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}${App.libraryAnnotationRotation(ann, box)}/>`;
    }

    if (ann.type === "ellipse") {
      return `<ellipse cx="${box.x + box.w / 2}" cy="${box.y + box.h / 2}" rx="${box.w / 2}" ry="${box.h / 2}" fill="${fill}" fill-opacity="${App.clamp?.(Number(ann.opacity ?? 0), 0, 1) ?? 0}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}${App.libraryAnnotationRotation(ann, box)}/>`;
    }

    if (ann.type === "highlight") {
      const rects = Array.isArray(ann.rects) && ann.rects.length ? ann.rects : [box];
      return `<g style="mix-blend-mode:multiply">${rects.map(rect => `<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" fill="${App.escapeXmlAttr(ann.fill || ann.color || "#ffd400")}" fill-opacity="${App.clamp?.(Number(ann.opacity ?? 0.38), 0, 1) ?? 0.38}"/>`).join("")}</g>`;
    }

    if (ann.type === "line" || ann.type === "arrow") {
      App.normalizeLineAnnotation?.(ann);
      const common = `stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${App.clamp?.(Number(ann.lineOpacity ?? 1), 0, 1) ?? 1}"${dashAttr}`;
      const angle = Math.atan2((ann.y2 || 0) - (ann.y1 || 0), (ann.x2 || 0) - (ann.x1 || 0));
      return `<g><line x1="${ann.x1}" y1="${ann.y1}" x2="${ann.x2}" y2="${ann.y2}" ${common}/>${App.libraryLineMarkerElement(ann.startMarker, { x: ann.x1, y: ann.y1 }, angle + Math.PI, ann, strokeWidth)}${App.libraryLineMarkerElement(ann.endMarker, { x: ann.x2, y: ann.y2 }, angle, ann, strokeWidth)}</g>`;
    }

    if (ann.type === "text") {
      const bg = ann.bgEnabled ? `<rect x="${ann.x}" y="${ann.y}" width="${ann.w}" height="${ann.h}" fill="${App.escapeXmlAttr(ann.bgFill || "#ffffff")}" fill-opacity="${App.clamp?.(Number(ann.bgOpacity ?? 1), 0, 1) ?? 1}"/>` : "";
      const border = ann.borderEnabled ? `<rect x="${ann.x}" y="${ann.y}" width="${ann.w}" height="${ann.h}" fill="none" stroke="${App.escapeXmlAttr(ann.borderStroke || "#d71920")}" stroke-width="${Math.max(0.8, Number(ann.borderWidth || 1))}"/>` : "";
      const text = App.escapeXmlText(App.getLibraryTextPreview(ann) || "Testo");
      const fontSize = Math.max(8, Number(ann.fontSize || 18));
      const y = Number(ann.y || 0) + fontSize * 1.2;
      const x = Number(ann.x || 0) + 4;
      const rot = App.libraryAnnotationRotation(ann, box);
      return `<g${rot}>${bg}${border}<text x="${x}" y="${y}" font-family="${App.escapeXmlAttr(ann.fontFamily || "Helvetica")}" font-size="${fontSize}" fill="${App.escapeXmlAttr(ann.color || "#111111")}" font-weight="${String(ann.fontStyle || "").includes("bold") ? "800" : "400"}" font-style="${String(ann.fontStyle || "").includes("italic") ? "italic" : "normal"}">${text}</text></g>`;
    }

    if (ann.type === "image" && ann.src) {
      return `<image href="${App.escapeXmlAttr(ann.src)}" x="${ann.x}" y="${ann.y}" width="${ann.w}" height="${ann.h}" opacity="${opacity}" preserveAspectRatio="xMidYMid meet"${App.libraryAnnotationRotation(ann, box)}/>`;
    }

    if (ann.type === "freehand" && Array.isArray(ann.points) && ann.points.length) {
      const d = ann.points.map((pt, index) => `${index ? "L" : "M"} ${(ann.x || 0) + (Number(pt.x) || 0)} ${(ann.y || 0) + (Number(pt.y) || 0)}`).join(" ");
      return `<path d="${App.escapeXmlAttr(d)}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"${dashAttr}/>`;
    }

    return `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"/>`;
  };

  App.getLibraryPreviewDashArray = function getLibraryPreviewDashArray(style, strokeWidth = 1) {
    if (style === "dashed") return `${Math.max(6, strokeWidth * 3)} ${Math.max(4, strokeWidth * 1.8)}`;
    if (style === "dotted") return `${Math.max(1.2, strokeWidth * 0.8)} ${Math.max(4, strokeWidth * 2.4)}`;
    return "";
  };

  App.libraryLineMarkerElement = function libraryLineMarkerElement(marker, point, angle, ann = {}, strokeWidth = 1) {
    marker = App.normalizeLineMarker?.(marker, "none") || "none";
    if (marker === "none") return "";
    const color = App.escapeXmlAttr(ann.stroke || "#d71920");
    const opacity = App.clamp?.(Number(ann.lineOpacity ?? 1), 0, 1) ?? 1;
    const len = Math.max(8, 8 + strokeWidth * 1.2);
    const half = Math.max(4, len * 0.42);
    const left = { x: point.x - Math.cos(angle - Math.PI / 6) * len, y: point.y - Math.sin(angle - Math.PI / 6) * len };
    const right = { x: point.x - Math.cos(angle + Math.PI / 6) * len, y: point.y - Math.sin(angle + Math.PI / 6) * len };

    if (marker === "arrow-filled") return `<path d="M ${point.x} ${point.y} L ${left.x} ${left.y} L ${right.x} ${right.y} Z" fill="${color}" fill-opacity="${opacity}" stroke="${color}" stroke-width="${Math.max(0.5, strokeWidth * 0.6)}"/>`;
    if (marker === "arrow-open") return `<path d="M ${left.x} ${left.y} L ${point.x} ${point.y} L ${right.x} ${right.y}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${opacity}"/>`;
    if (marker === "dot") return `<circle cx="${point.x}" cy="${point.y}" r="${Math.max(3, strokeWidth * 1.45)}" fill="${color}" fill-opacity="${opacity}"/>`;

    const markerAngle = marker === "bar" ? angle + Math.PI / 2 : angle + Math.PI / 4;
    const p1 = { x: point.x + Math.cos(markerAngle) * half, y: point.y + Math.sin(markerAngle) * half };
    const p2 = { x: point.x - Math.cos(markerAngle) * half, y: point.y - Math.sin(markerAngle) * half };
    return `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-opacity="${opacity}"/>`;
  };

  App.getSelectedLibrarySaveInfo = function getSelectedLibrarySaveInfo(selected = App.selectedAnnotations?.() || []) {
    const valid = selected
      .filter(ann => !ann?.pageBackground)
      .filter(App.isValidLibraryAnnotation);

    if (!valid.length) return { canSave: false, label: "Salva in libreria" };

    if (valid.length === 1 && valid[0].type === "text") {
      return { canSave: true, mode: "text", label: "Salva testo in libreria" };
    }

    const hasGroup = valid.some(ann => ann.groupId);
    if (valid.length > 1 && hasGroup) {
      return { canSave: true, mode: "symbol", label: "Salva gruppo in libreria" };
    }

    if (valid.length > 1) {
      return { canSave: true, mode: "symbol", label: "Salva selezione in libreria" };
    }

    return { canSave: true, mode: "symbol", label: "Salva forma in libreria" };
  };

  App.saveSelectedAsLibrarySymbol = async function saveSelectedAsLibrarySymbol(options = {}) {
    App.ensureLibraryState?.();
    const selected = App.selectedAnnotations?.() || [];
    if (!selected.length) {
      App.setStatus?.("Seleziona uno o più oggetti da salvare come simbolo");
      return false;
    }

    const fallbackName = options.defaultName || `Simbolo ${App.state.library.symbols.length + 1}`;
    const name = await App.requestLibraryItemName?.({
      title: options.promptTitle || "Salva simbolo in libreria",
      description: "Salva la forma o la selezione corrente come elemento riutilizzabile.",
      label: "Nome simbolo",
      defaultName: fallbackName,
      meta: `Categoria: Simboli · ${selected.length > 1 ? `${selected.length} oggetti selezionati` : (App.getAnnotationDisplayName?.(selected[0]) || "Forma selezionata")}`
    });
    if (!name) return false;

    const annotations = (App.cloneAnnotationsForClipboard?.(selected) || selected.map(ann => App.deepClonePlain(ann)))
      .filter(ann => !ann?.pageBackground)
      .filter(App.isValidLibraryAnnotation)
      .map(App.normalizeLibraryAnnotation);
    const bounds = App.getAnnotationsBounds?.(annotations);
    if (!annotations.length || !bounds) {
      App.setStatus?.("La selezione non contiene oggetti salvabili");
      return false;
    }
    App.state.library.symbols.push({
      id: App.uid(),
      name,
      createdAt: Date.now(),
      bounds,
      annotations
    });

    App.saveLibraryToStorage?.();
    App.state.libraryTab = "symbols";
    App.renderLibraryPanel?.();
    App.setStatus?.(annotations.length > 1 ? "Selezione salvata in libreria" : "Forma salvata in libreria");
    return true;
  };

  App.saveSelectedAsTextPreset = async function saveSelectedAsTextPreset(options = {}) {
    App.ensureLibraryState?.();
    const selected = App.selectedAnnotations?.() || [];
    const textAnn = selected.length === 1 && selected[0]?.type === "text" ? selected[0] : null;
    if (!textAnn) {
      App.setStatus?.("Seleziona un solo testo da salvare come preimpostato");
      return false;
    }

    const fallbackName = options.defaultName || `Testo ${App.state.library.texts.length + 1}`;
    const name = await App.requestLibraryItemName?.({
      title: options.promptTitle || "Salva testo in libreria",
      description: "Salva il testo selezionato come preimpostazione riutilizzabile.",
      label: "Nome testo",
      defaultName: fallbackName,
      meta: `Categoria: Testi · ${App.getLibraryTextPreview?.(textAnn) || "Testo selezionato"}`
    });
    if (!name) return false;

    App.state.library.texts.push({
      id: App.uid(),
      name,
      createdAt: Date.now(),
      annotation: App.normalizeLibraryAnnotation(textAnn)
    });

    App.saveLibraryToStorage?.();
    App.state.libraryTab = "texts";
    App.renderLibraryPanel?.();
    App.setStatus?.("Testo salvato in libreria");
    return true;
  };

  App.saveSelectionToLibraryFromContext = async function saveSelectionToLibraryFromContext() {
    App.ensureLibraryState?.();
    const selected = App.selectedAnnotations?.() || [];
    const info = App.getSelectedLibrarySaveInfo?.(selected);

    if (!info?.canSave) {
      App.setStatus?.("La selezione non contiene elementi salvabili in libreria");
      return false;
    }

    if (info.mode === "text") {
      const textPreview = App.getLibraryTextPreview?.(selected[0]) || `Testo ${App.state.library.texts.length + 1}`;
      return App.saveSelectedAsTextPreset?.({
        promptTitle: "Nome testo in libreria",
        defaultName: textPreview || `Testo ${App.state.library.texts.length + 1}`
      });
    }

    const defaultName = selected.length > 1
      ? `Gruppo ${App.state.library.symbols.length + 1}`
      : `${App.getAnnotationDisplayName?.(selected[0]) || "Forma"} ${App.state.library.symbols.length + 1}`;

    return App.saveSelectedAsLibrarySymbol?.({
      promptTitle: "Nome elemento in libreria",
      defaultName
    });
  };


  App.getLibraryItemById = function getLibraryItemById(id) {
    App.ensureLibraryState();
    for (const tab of ["symbols", "texts"]) {
      const item = (App.state.library?.[tab] || []).find(entry => entry.id === id);
      if (item) return { item, tab };
    }
    return null;
  };

  App.buildLibraryCopies = function buildLibraryCopies(id) {
    const found = App.getLibraryItemById?.(id);
    if (!found?.item) return null;
    const source = found.tab === "texts" ? [found.item.annotation] : found.item.annotations;
    const copies = App.remapClonedAnnotationIds?.(source) || source.map(ann => App.deepClonePlain(ann));
    return { ...found, copies };
  };

  App.armLibraryItemPlacement = async function armLibraryItemPlacement(id) {
    const pageInfo = App.getCurrentPage?.();
    if (!pageInfo) {
      App.setStatus?.("Apri o crea un PDF prima di inserire elementi dalla libreria");
      return false;
    }
    const found = App.getLibraryItemById?.(id);
    if (!found?.item) return false;

    App.state.pendingLibraryPlacement = { id: found.item.id, tab: found.tab };
    App.state.libraryPlacementPreviewPoint = null;
    App.renderLibraryPanel?.();
    App.renderOverlay?.();
    App.setStatus?.(found.tab === "texts" ? "Testo libreria pronto. Muovi il mouse sulla pagina e clicca per inserirlo. Doppio click per inserimento diretto." : "Simbolo libreria pronto. Muovi il mouse sulla pagina e clicca per inserirlo. Doppio click per inserimento diretto.");
    App.showToast?.("Elemento libreria pronto: clicca sulla pagina per inserirlo", "info");
    return true;
  };

  App.clearPendingLibraryPlacement = function clearPendingLibraryPlacement(options = {}) {
    if (!App.state.pendingLibraryPlacement && !App.state.libraryPlacementPreviewPoint) return;
    App.state.pendingLibraryPlacement = null;
    App.state.libraryPlacementPreviewPoint = null;
    if (!options.silent) App.renderLibraryPanel?.();
    if (options.render) App.renderOverlay?.();
  };

  App.placeLibraryCopiesAtPoint = function placeLibraryCopiesAtPoint(copies = [], point) {
    const bounds = App.getAnnotationsBounds?.(copies);
    if (!bounds || !point) return;
    const dx = Number(point.x || 0) - bounds.x;
    const dy = Number(point.y || 0) - bounds.y;
    copies.forEach(ann => App.moveAnnotationByDeltaForLibrary(ann, dx, dy));
  };

  App.insertPendingLibraryPlacementAt = async function insertPendingLibraryPlacementAt(pageInfo, point) {
    const pending = App.state.pendingLibraryPlacement;
    if (!pending?.id || !pageInfo || !point) return false;
    const built = App.buildLibraryCopies?.(pending.id);
    if (!built?.copies?.length) return false;

    App.pushHistory?.(built.tab === "texts" ? "inserimento testo da libreria" : "inserimento simbolo da libreria");
    App.placeLibraryCopiesAtPoint?.(built.copies, point);
    if (!Array.isArray(pageInfo.annotations)) pageInfo.annotations = [];
    App.adaptDimensions?.(pageInfo,built.copies);
    pageInfo.annotations.push(...built.copies);
    App.selectAnnotations?.(built.copies.map(copy => copy.id));

    App.clearPendingLibraryPlacement?.({ render: false, silent: false });
    const shouldReturnToSelect = built.tab === "texts" || built.copies.length > 1 || built.copies.some(copy => copy?.groupId);
    if (shouldReturnToSelect) {
      App.switchToSelectKeepSelection?.();
    }

    App.closeLibraryPanel?.();
    App.markPageDirty?.();
    App.scheduleLocalBackup?.();
    App.renderOverlay?.();
    await App.renderThumbs?.();
    App.setStatus?.(built.tab === "texts" ? "Testo inserito dalla libreria. Strumento Seleziona attivo." : "Simbolo inserito dalla libreria. Strumento Seleziona attivo.");
    return true;
  };

  App.insertLibraryItem = async function insertLibraryItem(id, options = {}) {
    if (!options?.direct) {
      return App.armLibraryItemPlacement?.(id);
    }

    const pageInfo = App.getCurrentPage?.();
    if (!pageInfo) {
      App.setStatus?.("Apri o crea un PDF prima di inserire elementi dalla libreria");
      return false;
    }

    const built = App.buildLibraryCopies?.(id);
    if (!built?.item) return false;

    App.pushHistory?.(built.tab === "texts" ? "inserimento testo da libreria" : "inserimento simbolo da libreria");
    App.placeLibraryCopiesAtPageCenter(pageInfo, built.copies);

    if (!Array.isArray(pageInfo.annotations)) pageInfo.annotations = [];
    App.adaptDimensions?.(pageInfo,built.copies);
    pageInfo.annotations.push(...built.copies);
    App.selectAnnotations?.(built.copies.map(copy => copy.id));

    const shouldReturnToSelect = built.tab === "texts" || built.copies.length > 1 || built.copies.some(copy => copy?.groupId);
    if (shouldReturnToSelect) {
      App.switchToSelectKeepSelection?.();
    }

    App.closeLibraryPanel?.();
    App.markPageDirty?.();
    App.scheduleLocalBackup?.();
    App.renderOverlay?.();
    await App.renderThumbs?.();
    App.setStatus?.(built.tab === "texts" ? "Testo inserito dalla libreria. Strumento Seleziona attivo." : "Simbolo inserito dalla libreria. Strumento Seleziona attivo.");
    return true;
  };

  App.placeLibraryCopiesAtPageCenter = function placeLibraryCopiesAtPageCenter(pageInfo, copies = []) {
    const bounds = App.getAnnotationsBounds?.(copies);
    if (!bounds) return;
    const visible = App.getVisibleRect?.(pageInfo) || { x: 0, y: 0, w: pageInfo.width || 595, h: pageInfo.height || 842 };
    const dx = visible.x + (visible.w - bounds.w) / 2 - bounds.x;
    const dy = visible.y + (visible.h - bounds.h) / 2 - bounds.y;
    copies.forEach(ann => App.moveAnnotationByDeltaForLibrary(ann, dx, dy));
  };

  App.moveAnnotationByDeltaForLibrary = function moveAnnotationByDeltaForLibrary(ann, dx, dy) {
    if (ann.type === "line" || ann.type === "arrow") {
      ann.x1 += dx; ann.y1 += dy; ann.x2 += dx; ann.y2 += dy;
      return;
    }
    ann.x = Number(ann.x || 0) + dx;
    ann.y = Number(ann.y || 0) + dy;
    if (Array.isArray(ann.rects)) {
      ann.rects.forEach(rect => { rect.x = Number(rect.x || 0) + dx; rect.y = Number(rect.y || 0) + dy; });
    }
    if (Array.isArray(ann.points)) {
      ann.points = ann.points.map(point => ({ ...point }));
    }
  };

  App.duplicateLibraryItem = async function duplicateLibraryItem(id) {
    const tab = App.state.libraryTab === "texts" ? "texts" : "symbols";
    const list = App.state.library[tab] || [];
    const item = list.find(entry => entry.id === id);
    if (!item) return false;

    const copy = App.deepClonePlain?.(item) || JSON.parse(JSON.stringify(item));
    copy.id = App.uid();
    copy.createdAt = Date.now();
    copy.name = App.sanitizeLibraryItemName(`${item.name || "Elemento"} copia`);

    if (Array.isArray(copy.annotations)) copy.annotations = copy.annotations.map(App.normalizeLibraryAnnotation);
    if (copy.annotation) copy.annotation = App.normalizeLibraryAnnotation(copy.annotation);

    list.push(copy);
    App.saveLibraryToStorage?.();
    App.renderLibraryPanel?.();
    App.setStatus?.(tab === "texts" ? "Testo duplicato in libreria" : "Simbolo duplicato in libreria");
    return true;
  };

  App.renameLibraryItem = async function renameLibraryItem(id) {
    const tab = App.state.libraryTab === "texts" ? "texts" : "symbols";
    const item = (App.state.library[tab] || []).find(entry => entry.id === id);
    if (!item) return false;
    const rawName = await App.showCustomPrompt?.("Nuovo nome", item.name || "Elemento", {
      title: "Rinomina elemento",
      message: "Modifica il nome visualizzato nella libreria.",
      inputLabel: "Nome elemento",
      confirmText: "Rinomina",
      cancelText: "Annulla",
      maxLength: 80
    });
    const name = App.sanitizeLibraryItemName(rawName, "");
    if (!name) return false;
    item.name = name;
    App.saveLibraryToStorage?.();
    App.renderLibraryPanel?.();
    return true;
  };

  App.deleteLibraryItem = async function deleteLibraryItem(id) {
    const tab = App.state.libraryTab === "texts" ? "texts" : "symbols";
    const item = (App.state.library[tab] || []).find(entry => entry.id === id);
    if (!item) return false;
    const proceed = await App.showCustomConfirm?.(`Eliminare "${item.name || "Elemento"}" dalla libreria?`, {
      title: "Elimina dalla libreria",
      detail: "L’elemento verrà rimosso dalla libreria locale.",
      confirmText: "Elimina",
      cancelText: "Annulla",
      type: "danger",
      danger: true
    });
    if (!proceed) return false;
    App.state.library[tab] = App.state.library[tab].filter(entry => entry.id !== id);
    App.saveLibraryToStorage?.();
    App.renderLibraryPanel?.();
    return true;
  };

  App.exportLibraryFile = function exportLibraryFile() {
    const blob = new Blob([JSON.stringify(App.getLibraryExportData(), null, 2)], { type: "application/pdfstudio-lib" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "pdf_studio_libreria.pdfstudio_lib";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
    App.setStatus?.("Libreria esportata");
  };

  App.onImportLibraryFile = async function onImportLibraryFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/\.pdfstudio_lib$/i.test(file.name || "")) {
      App.showToast?.("Seleziona un file libreria con estensione .pdfstudio_lib.", "warning");
      return;
    }
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      App.importLibraryData(data, { merge: false });
    } catch (error) {
      App.showToast?.("File libreria non valido o non leggibile.", "warning");
    }
  };
})(window.PDFStudio);
