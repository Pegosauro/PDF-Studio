/* ==========================================================
   core/07_font_manager.js
   Gestione font standard e personalizzati
   ========================================================== */

(function (App) {
  const STANDARD_FONTS = [
    { value: "Helvetica", label: "Helvetica", cssFamily: "Helvetica, Arial, sans-serif", standard: true },
    { value: "TimesRoman", label: "Times Roman", cssFamily: "Times New Roman, Times, serif", standard: true },
    { value: "Courier", label: "Courier", cssFamily: "Courier New, Courier, monospace", standard: true }
  ];

  App.standardFonts = STANDARD_FONTS;

  App.getAvailableFonts = function getAvailableFonts() {
    const configured = Array.isArray(App.customFonts) ? App.customFonts : [];
    const imported = Array.isArray(App.importedFonts) ? App.importedFonts : [];
    const normalizedCustom = [...configured, ...imported]
      .filter(font => font && font.value && font.label)
      .map(font => ({ ...font, standard: false }));

    return [...STANDARD_FONTS, ...normalizedCustom];
  };

  App.getFontDefinition = function getFontDefinition(value) {
    return App.getAvailableFonts().find(font => font.value === value) || STANDARD_FONTS[0];
  };

  App.getCustomFontFileForStyle = function getCustomFontFileForStyle(fontDef, style = "regular") {
    if (!fontDef || fontDef.standard) return null;

    const normalizedStyle = App.normalizePdfFontStyle?.(style) || "regular";
    const files = fontDef.files || {};

    return files[normalizedStyle]
      || (normalizedStyle === "bolditalic" ? files.bold || files.italic : null)
      || (normalizedStyle === "bold" ? files.regular || files.italic : null)
      || (normalizedStyle === "italic" ? files.regular || files.bold : null)
      || files.regular
      || fontDef.file
      || null;
  };

  App.cssFont = function cssFont(name) {
    const fontDef = App.getFontDefinition(name);
    return fontDef.cssFamily || `${fontDef.label}, Helvetica, Arial, sans-serif`;
  };

  App.getFontFormatFromResource = function getFontFormatFromResource(resource, fallback = "truetype") {
    const text = String(resource || "").toLowerCase();
    if (text.includes("font/otf") || text.includes("opentype") || text.endsWith(".otf")) return "opentype";
    if (text.includes("font/ttf") || text.includes("truetype") || text.endsWith(".ttf")) return "truetype";
    return fallback;
  };

  App.getCustomFontEmbedOptions = function getCustomFontEmbedOptions(fontDef, resource) {
    const value = String(fontDef?.value || "").toLowerCase();
    const label = String(fontDef?.label || "").toLowerCase();
    const format = App.getFontFormatFromResource?.(resource, "truetype");

    /*
      Alcuni font OTF/CFF, in particolare Nitti Grotesk Italic/BoldItalic,
      possono generare subset non accettati da tutti i motori PDF.
      Per questi casi incorporiamo il font completo: file più pesante,
      ma maggiore compatibilità in visualizzazione/stampa.
    */
    const needsFullEmbed = format === "opentype" || value.includes("nitti") || label.includes("nitti");

    return {
      subset: !needsFullEmbed,
      pdfStudioFullEmbed: needsFullEmbed,
      pdfStudioFormat: format
    };
  };

  App.fontResourceToArrayBuffer = async function fontResourceToArrayBuffer(resource) {
    const value = String(resource || "");

    if (value.startsWith("data:")) {
      const comma = value.indexOf(",");
      if (comma < 0) throw new Error("Font importato non valido: data URL incompleto.");

      const meta = value.slice(0, comma);
      const body = value.slice(comma + 1);
      const binary = meta.includes(";base64")
        ? atob(body)
        : decodeURIComponent(body);

      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes.buffer;
    }

    let response;
    try {
      response = await fetch(value);
    } catch (error) {
      throw new Error(`Impossibile leggere il font ${value}. Con index.html locale usa font integrati come data URL invece di percorsi cartella.`);
    }

    if (!response.ok) throw new Error(`Font non trovato: ${value}`);
    return response.arrayBuffer();
  };

  App.getFontPickerLabel = function getFontPickerLabel(font, compact = false) {
    if (!font) return "Helvetica";
    if (compact && font.value === "TimesRoman") return "Times";
    return font.label || font.value || "Helvetica";
  };

  App.closeFontPickers = function closeFontPickers(except = null) {
    document.querySelectorAll(".font-picker.open").forEach(picker => {
      if (picker !== except) picker.classList.remove("open");
    });
  };

  App.ensureFontPickerEvents = function ensureFontPickerEvents() {
    if (App.state?.fontPickerEventsInstalled) return;
    if (App.state) App.state.fontPickerEventsInstalled = true;

    document.addEventListener("pointerdown", event => {
      if (event.target?.closest?.(".font-picker")) return;
      App.closeFontPickers?.();
    });

    document.addEventListener("keydown", event => {
      if (event.key === "Escape") App.closeFontPickers?.();
    });
  };

  App.syncFontPickerFromSelect = function syncFontPickerFromSelect(select) {
    const picker = select?.pdfStudioFontPicker;
    if (!select || !picker) return;

    const font = App.getFontDefinition(select.value);
    const label = App.getFontPickerLabel(font, picker.compact);
    picker.buttonLabel.textContent = label;
    picker.button.style.fontFamily = App.cssFont(font.value);
    picker.root.dataset.value = font.value;
    picker.list.querySelectorAll(".font-picker-option").forEach(option => {
      option.classList.toggle("selected", option.dataset.value === font.value);
      option.setAttribute("aria-selected", option.dataset.value === font.value ? "true" : "false");
    });
  };

  App.renderFontPickerOptions = function renderFontPickerOptions(select) {
    const picker = select?.pdfStudioFontPicker;
    if (!select || !picker) return;

    picker.list.innerHTML = "";

    for (const font of App.getAvailableFonts()) {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "font-picker-option";
      option.dataset.value = font.value;
      option.setAttribute("role", "option");
      option.style.fontFamily = App.cssFont(font.value);

      const label = document.createElement("span");
      label.className = "font-picker-option-label";
      label.textContent = App.getFontPickerLabel(font, picker.compact);

      const sample = document.createElement("span");
      sample.className = "font-picker-option-sample";
      sample.textContent = "Aa";

      const check = document.createElement("span");
      check.className = "font-picker-option-check";
      check.textContent = "✓";

      option.append(label, sample, check);
      option.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();

        select.value = font.value;
        App.syncFontPickerFromSelect?.(select);
        select.dispatchEvent(new Event("change", { bubbles: true }));
        App.closeFontPickers?.();
        picker.button.focus({ preventScroll: true });
      });

      picker.list.appendChild(option);
    }

    App.syncFontPickerFromSelect(select);
  };

  App.createFontPickerForSelect = function createFontPickerForSelect(select, compact = false) {
    if (!select) return null;
    App.ensureFontPickerEvents?.();

    if (select.pdfStudioFontPicker) {
      select.pdfStudioFontPicker.compact = compact;
      App.renderFontPickerOptions?.(select);
      return select.pdfStudioFontPicker.root;
    }

    select.classList.add("font-select-native");

    const root = document.createElement("div");
    root.className = `font-picker ${compact ? "compact" : ""}`.trim();

    const button = document.createElement("button");
    button.type = "button";
    button.className = "font-picker-trigger";
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", "false");

    const buttonLabel = document.createElement("span");
    buttonLabel.className = "font-picker-current";

    const arrow = document.createElement("span");
    arrow.className = "font-picker-arrow";
    arrow.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7.5l5 5 5-5"/></svg>';

    const list = document.createElement("div");
    list.className = "font-picker-list";
    list.setAttribute("role", "listbox");

    button.append(buttonLabel, arrow);
    root.append(button, list);

    select.insertAdjacentElement("afterend", root);

    const picker = { root, button, buttonLabel, list, compact };
    select.pdfStudioFontPicker = picker;

    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();

      const willOpen = !root.classList.contains("open");
      App.closeFontPickers?.(root);
      root.classList.toggle("open", willOpen);
      button.setAttribute("aria-expanded", willOpen ? "true" : "false");

      if (willOpen) {
        App.syncFontPickerFromSelect?.(select);
        const selected = list.querySelector(".font-picker-option.selected") || list.querySelector(".font-picker-option");
        selected?.scrollIntoView?.({ block: "nearest" });
      }
    });

    button.addEventListener("keydown", event => {
      if (!["ArrowDown", "Enter", " "].includes(event.key)) return;
      event.preventDefault();
      root.classList.add("open");
      button.setAttribute("aria-expanded", "true");
      const selected = list.querySelector(".font-picker-option.selected") || list.querySelector(".font-picker-option");
      selected?.focus?.({ preventScroll: true });
    });

    list.addEventListener("keydown", event => {
      const options = Array.from(list.querySelectorAll(".font-picker-option"));
      const index = options.indexOf(document.activeElement);

      if (event.key === "Escape") {
        event.preventDefault();
        App.closeFontPickers?.();
        button.focus({ preventScroll: true });
        return;
      }

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const next = options[(Math.max(0, index) + delta + options.length) % options.length];
        next?.focus?.({ preventScroll: true });
      }
    });

    select.addEventListener("change", () => App.syncFontPickerFromSelect?.(select));
    App.renderFontPickerOptions(select);
    return root;
  };

  App.populateFontSelect = function populateFontSelect(select, compact = false) {
    if (!select) return;

    const current = select.value || "Helvetica";
    select.innerHTML = "";

    for (const font of App.getAvailableFonts()) {
      const option = document.createElement("option");
      option.value = font.value;
      option.textContent = App.getFontPickerLabel(font, compact);
      option.style.fontFamily = App.cssFont(font.value);
      select.appendChild(option);
    }

    select.value = App.getFontDefinition(current).value;
    App.createFontPickerForSelect(select, compact);
    App.syncFontPickerFromSelect?.(select);
  };

  App.populateFontSelectors = function populateFontSelectors() {
    App.populateFontSelect(App.els?.fontFamily, false);
    App.populateFontSelect(document.getElementById("baseTextFontSetting"), false);

    document.querySelectorAll('select[data-quick="fontFamily"]').forEach(select => {
      App.populateFontSelect(select, true);
    });
  };

  App.installCustomFontFaces = function installCustomFontFaces() {
    const fonts = App.getAvailableFonts().filter(font => !font.standard);
    let style = document.getElementById("customFontFaces");

    if (!style) {
      style = document.createElement("style");
      style.id = "customFontFaces";
      document.head.appendChild(style);
    }

    const rules = [];

    for (const font of fonts) {
      const cssFamily = String(font.cssFamily || font.label || font.value).split(",")[0].replaceAll('"', '\\"');
      const entries = [
        ["regular", "normal", "normal"],
        ["bold", "700", "normal"],
        ["italic", "normal", "italic"],
        ["bolditalic", "700", "italic"]
      ];

      for (const [styleKey, weight, fontStyle] of entries) {
        const file = App.getCustomFontFileForStyle(font, styleKey);
        if (!file) continue;
        const format = App.getFontFormatFromResource?.(file) || "truetype";
        rules.push(`@font-face{font-family:"${cssFamily}";src:url("${file}") format("${format}");font-weight:${weight};font-style:${fontStyle};font-display:swap;}`);
      }
    }

    style.textContent = rules.join("\n");
  };

  App.prepareFontUi = function prepareFontUi() {
    App.installCustomFontFaces?.();
    App.populateFontSelectors?.();
  };
})(window.PDFStudio);
