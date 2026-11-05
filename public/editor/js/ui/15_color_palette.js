/* Palette comune a tutti i selettori colore, compresi quelli creati nei menu. */
(function (App) {
  const columns = [
    { name: "Rosso", colors: ["#fee2e2", "#fca5a5", "#ef4444", "#dc2626", "#7f1d1d"] },
    { name: "Arancione", colors: ["#ffedd5", "#fdba74", "#f97316", "#ea580c", "#7c2d12"] },
    { name: "Giallo", colors: ["#fef9c3", "#fde047", "#facc15", "#ca8a04", "#713f12"] },
    { name: "Verde", colors: ["#dcfce7", "#86efac", "#22c55e", "#16a34a", "#14532d"] },
    { name: "Blu", colors: ["#dbeafe", "#93c5fd", "#3b82f6", "#2563eb", "#1e3a8a"] },
    { name: "Viola", colors: ["#f3e8ff", "#d8b4fe", "#a855f7", "#9333ea", "#581c87"] },
    { name: "Bianco / nero", colors: ["#ffffff", "#d1d5db", "#9ca3af", "#4b5563", "#000000"] }
  ];
  App.COLOR_PALETTE_ROWS = Array.from({ length: 5 }, (_, row) => columns.map(column => column.colors[row]));
  const predefined = new Set(App.COLOR_PALETTE_ROWS.flat());
  const storageKey = "PDFStudioRecentExtraColors";
  const validColor = color => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color);
  App.normalizeRecentColors = function (colors) {
    return [...new Set((Array.isArray(colors) ? colors : []).filter(validColor).map(color => color.toLowerCase()))]
      .filter(color => !predefined.has(color)).slice(0, 7);
  };
  App.rememberExtraColor = function (color) {
    if (!validColor(color) || predefined.has(color.toLowerCase())) return;
    App.recentExtraColors = App.normalizeRecentColors([color, ...(App.recentExtraColors || [])]);
    try { localStorage.setItem(storageKey, JSON.stringify(App.recentExtraColors)); } catch {}
  };

  App.bindColorPalette = function () {
    try { App.recentExtraColors = App.normalizeRecentColors(JSON.parse(localStorage.getItem(storageKey) || "[]")); }
    catch { App.recentExtraColors = []; }
    let panel = null, source = null, bypass = false;
    const close = (restoreFocus = false) => {
      const previous = source;
      panel?.remove(); panel = null; source = null;
      previous?.setAttribute("aria-expanded", "false");
      if (restoreFocus && previous?.isConnected) previous.focus({ preventScroll: true });
    };
    const open = input => {
      if (input.disabled) return;
      if (source === input && panel) { close(true); return; }
      close(); source = input;
      panel = document.createElement("div");
      panel.className = "color-palette-popover";
      panel.id = "colorPalettePopover";
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", "Scegli colore");
      input.setAttribute("aria-controls", panel.id);
      input.setAttribute("aria-expanded", "true");
      panel.addEventListener("click", event => event.stopPropagation());
      panel.addEventListener("mousedown", event => event.stopPropagation());
      panel.addEventListener("pointerdown", event => event.stopPropagation());
      panel.innerHTML = '<div class="color-palette-heading"><strong>Colori</strong><button type="button" class="color-palette-native" title="Apri il selettore colori classico" aria-label="Apri il selettore colori classico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3 1.7 1.7 0 0 1 1.2-2.8H17A4 4 0 0 0 21 11c0-4.4-4-8-9-8Z"/><circle cx="7" cy="10" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/><circle cx="17" cy="11" r="1"/></svg></button></div>';
      const grid = document.createElement("div");
      grid.className = "color-palette-grid";
      grid.setAttribute("role", "group");
      grid.setAttribute("aria-label", "35 colori predefiniti: cinque righe e sette colonne");
      const addSwatch = (container, color, label) => {
        const swatch = document.createElement("button");
        swatch.type = "button"; swatch.className = "color-palette-swatch";
        swatch.style.setProperty("--swatch", color);
        swatch.dataset.color = color;
        swatch.title = `${label} · ${color.toUpperCase()}`;
        swatch.setAttribute("aria-label", swatch.title);
        swatch.setAttribute("aria-pressed", String(input.value.toLowerCase() === color));
        const n = parseInt(color.slice(1), 16);
        swatch.style.setProperty("--swatch-check", ((n >> 16) * .299 + ((n >> 8) & 255) * .587 + (n & 255) * .114) > 155 ? "#111111" : "#ffffff");
        swatch.addEventListener("click", () => {
          if (!input.isConnected || input.disabled) { close(); return; }
          input.value = color;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
          close(true);
        });
        container.appendChild(swatch);
      };
      App.COLOR_PALETTE_ROWS.forEach((row, r) => row.forEach((color, c) => addSwatch(grid, color, `${columns[c].name}, sfumatura ${r + 1}`)));
      panel.appendChild(grid);
      if (App.recentExtraColors.length) {
        const recent = document.createElement("div");
        recent.className = "color-palette-recent";
        const label = document.createElement("div"); label.className = "color-palette-recent-label"; label.textContent = "Recenti";
        const row = document.createElement("div"); row.className = "color-palette-grid color-palette-recent-row";
        row.setAttribute("role", "group"); row.setAttribute("aria-label", "Colori recenti non presenti nella palette");
        App.recentExtraColors.forEach(color => addSwatch(row, color, "Colore recente"));
        recent.append(label, row); panel.appendChild(recent);
      }
      panel.querySelector(".color-palette-native").addEventListener("click", () => {
        close(true);
        if (!input.isConnected || input.disabled) return;
        bypass = true;
        try { if (typeof input.showPicker === "function") input.showPicker(); else input.click(); }
        catch { input.click(); }
        finally { bypass = false; }
      });
      panel.addEventListener("keydown", event => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); return; }
        const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
        const buttons = [...panel.querySelectorAll(".color-palette-swatch")];
        const index = buttons.indexOf(document.activeElement);
        if (index >= 0 && (event.key in steps || event.key === "Home" || event.key === "End")) {
          event.preventDefault(); event.stopPropagation();
          const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : Math.max(0, Math.min(buttons.length - 1, index + steps[event.key]));
          buttons[next].focus();
        }
      });
      document.body.appendChild(panel);
      const rect = input.getBoundingClientRect(), box = panel.getBoundingClientRect();
      panel.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - box.width - 8))}px`;
      panel.style.top = `${Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - box.height - 8))}px`;
      (panel.querySelector('[aria-pressed="true"]') || panel.querySelector(".color-palette-swatch"))?.focus({ preventScroll: true });
    };
    document.addEventListener("click", event => {
      const input = event.target.closest?.('input[type="color"]');
      if (!input || bypass) return;
      event.preventDefault(); event.stopPropagation(); open(input);
    }, true);
    document.addEventListener("keydown", event => {
      const input = event.target.closest?.('input[type="color"]');
      if (input && !bypass && ["Enter", " "].includes(event.key)) {
        event.preventDefault(); event.stopPropagation(); open(input);
      }
    }, true);
    document.addEventListener("change", event => {
      if (event.target.matches?.('input[type="color"]')) App.rememberExtraColor(event.target.value);
    }, true);
    document.addEventListener("pointerdown", event => {
      if (panel && !panel.contains(event.target) && event.target !== source) close();
    }, true);
    document.addEventListener("focusin", event => {
      if (panel && !panel.contains(event.target) && event.target !== source) close();
    });
    document.addEventListener("scroll", event => { if (panel && !panel.contains(event.target)) close(); }, true);
    window.addEventListener("resize", () => close());
  };
})(window.PDFStudio);
