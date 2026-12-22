/* ==========================================================
   ui/13_toolbar_customizer.js
   Personalizzazione toolbar
   - tasto destro su area vuota toolbar
   - riordino icone strumenti e sezioni tramite drag&drop
   - salvataggio automatico layout su localStorage
   ========================================================== */

(function (App) {
  const STORAGE_KEY = "pdfStudio.toolbarLayout.v1";
  const TOOL_ITEM_SELECTOR = ".tool-group-tools .tool-btn";
  const SECTION_SELECTOR = ".tool-group[data-toolbar-section]";
  const LOCKED_SECTION_SELECTOR = "[data-toolbar-locked='true']";
  const DROP_INDICATOR_SELECTOR = ".toolbar-drop-before, .toolbar-drop-after";
  const DEFAULT_TOOL_ORDER = ["select", "pdf-object", "crop", "text", "image", "highlight", "comment", "rect", "ellipse", "measure", "line", "arrow", "freehand", "libraryBtn"];
  const DEFAULT_SECTION_ORDER = ["file", "tools", "actions"];
  const LOCKED_TOOL_IDS = new Set(["select"]);
  const TOOL_GUIDE = {
    select: ["Seleziona", "Seleziona, sposta e ridimensiona gli oggetti."],
    "pdf-object": ["Oggetti PDF", "Interviene sugli oggetti originali del PDF."],
    crop: ["Ritaglia", "Regola l’area visibile della pagina."],
    text: ["Testo", "Inserisce testi con il font corrente del documento."],
    image: ["Immagine", "Inserisce immagini PNG, JPG o WebP."],
    highlight: ["Evidenzia", "Evidenzia il testo originale selezionato."],
    comment: ["Commento", "Aggiunge una nota PDF compatibile."],
    rect: ["Rettangolo", "Disegna forme rettangolari configurabili."],
    ellipse: ["Cerchio", "Disegna cerchi ed ellissi."],
    measure: ["Misure e quote", "Misura distanze e aree in scala."],
    line: ["Linea", "Disegna segmenti con stile configurabile."],
    arrow: ["Freccia", "Disegna linee con terminali a freccia."],
    freehand: ["Disegno", "Disegna tratti a mano libera."],
    libraryBtn: ["Libreria", "Apre simboli e testi salvati."],
  };

  App.createToolbarContextMenu = function createToolbarContextMenu() {
    if (document.getElementById("toolbarContextMenu")) return;

    const menu = document.createElement("div");
    menu.id = "toolbarContextMenu";
    menu.className = "object-context-menu context-menu-v36 toolbar-context-menu hidden";
    menu.innerHTML = `
      <div class="context-section">
        <div class="context-title">Toolbar</div>
        <button type="button" data-toolbar-menu-action="customize">Personalizza toolbar</button>
        <button type="button" data-toolbar-menu-action="finish" class="hidden">Fine personalizzazione</button>
        <button type="button" data-toolbar-menu-action="reset" class="hidden">Ripristina toolbar</button>
      </div>
    `;

    document.body.appendChild(menu);
    menu.addEventListener("pointerdown", event => event.stopPropagation());
    menu.addEventListener("click", event => event.stopPropagation());
    menu.addEventListener("click", App.onToolbarContextMenuAction);
  };

  App.bindToolbarCustomizer = function bindToolbarCustomizer() {
    if (App.state.toolbarCustomizerBound) return;
    App.state.toolbarCustomizerBound = true;

    App.createToolbarContextMenu?.();
    App.ensureToolbarCustomizePill?.();
    App.prepareToolbarCustomizeDom?.();
    App.applySavedToolbarLayout?.();
    App.setToolbarCustomizeMode?.(false, { silent: true });
    App.bindToolbarSettingsActions?.();

    const toolbar = App.getMainToolbar?.();
    if (!toolbar) return;

    toolbar.addEventListener("dragstart", App.onToolbarCustomizeDragStart);
    toolbar.addEventListener("dragover", App.onToolbarCustomizeDragOver);
    toolbar.addEventListener("drop", App.onToolbarCustomizeDrop);
    toolbar.addEventListener("dragend", App.onToolbarCustomizeDragEnd);

    toolbar.addEventListener("click", App.onToolbarCustomizeClickCapture, true);
    toolbar.addEventListener("pointerdown", App.onToolbarCustomizePointerCapture, true);

    document.addEventListener("click", App.hideToolbarContextMenu);
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && App.state.toolbarCustomizeMode) {
        App.setToolbarCustomizeMode?.(false);
      }
    });
  };

  App.getMainToolbar = function getMainToolbar() {
    return document.getElementById("mainToolbar") || document.querySelector("[data-toolbar-root]") || document.querySelector(".toolbar");
  };

  App.prepareToolbarCustomizeDom = function prepareToolbarCustomizeDom() {
    const toolbar = App.getMainToolbar?.();
    if (!toolbar) return;

    toolbar.querySelectorAll(SECTION_SELECTOR).forEach(group => {
      const id = App.getToolbarSectionId?.(group);
      if (id) group.dataset.toolbarSection = id;
      const locked = group.matches(LOCKED_SECTION_SELECTOR);
      group.dataset.toolbarMovable = locked ? "false" : "true";
    });

    toolbar.querySelectorAll(TOOL_ITEM_SELECTOR).forEach((button, index) => {
      const id = App.getToolbarItemId?.(button) || `tool-${index}`;
      button.dataset.toolbarItem = id;
      button.dataset.toolbarMovable = "true";
    });
  };

  App.getToolbarItemId = function getToolbarItemId(button) {
    if (!button) return "";
    return button.dataset.toolbarItem || button.dataset.tool || button.id || button.getAttribute("aria-label") || "";
  };

  App.getToolbarSectionId = function getToolbarSectionId(group) {
    if (!group) return "";
    if (group.dataset.toolbarSection) return group.dataset.toolbarSection;
    if (group.classList.contains("tool-group-file")) return "file";
    if (group.classList.contains("tool-group-tools")) return "tools";
    if (group.classList.contains("tool-group-actions")) return "actions";
    return group.getAttribute("aria-label") || "";
  };

  App.readToolbarLayout = function readToolbarLayout() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const layout = JSON.parse(raw);
      if (!layout || layout.version !== 1) return null;
      return layout;
    } catch (error) {
      console.warn("Layout toolbar non valido, ripristino standard", error);
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
  };

  App.saveToolbarLayout = function saveToolbarLayout() {
    const toolbar = App.getMainToolbar?.();
    const toolGroup = toolbar?.querySelector?.(".tool-group-tools");
    if (!toolbar || !toolGroup) return;

    const toolOrder = Array.from(toolGroup.querySelectorAll(".tool-btn"))
      .map(button => App.getToolbarItemId?.(button))
      .filter(Boolean);

    const sectionOrder = Array.from(toolbar.querySelectorAll(SECTION_SELECTOR))
      .filter(group => !group.matches(LOCKED_SECTION_SELECTOR))
      .map(group => App.getToolbarSectionId?.(group))
      .filter(Boolean);

    const hiddenTools = Array.from(toolGroup.querySelectorAll(".toolbar-hidden-tool"))
      .map(button => App.getToolbarItemId?.(button))
      .filter(id => id && !LOCKED_TOOL_IDS.has(id));
    const layout = { version: 1, toolOrder, sectionOrder, hiddenTools, savedAt: new Date().toISOString() };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
    App.updateSettingsModifiedIndicators?.();
  };

  App.applySavedToolbarLayout = function applySavedToolbarLayout() {
    App.prepareToolbarCustomizeDom?.();
    const layout = App.readToolbarLayout?.();
    if (!layout) {
      App.applyToolbarVisibility?.(null);
      return;
    }

    const toolbar = App.getMainToolbar?.();
    const toolGroup = toolbar?.querySelector?.(".tool-group-tools");
    if (!toolbar || !toolGroup) return;

    if (Array.isArray(layout.toolOrder)) {
      const buttons = Array.from(toolGroup.querySelectorAll(".tool-btn"));
      const byId = new Map(buttons.map(button => [App.getToolbarItemId?.(button), button]));
      const applied = new Set();

      layout.toolOrder.forEach(id => {
        const button = byId.get(id);
        if (!button) return;
        toolGroup.appendChild(button);
        applied.add(id);
      });

      buttons.forEach(button => {
        const id = App.getToolbarItemId?.(button);
        if (!applied.has(id)) toolGroup.appendChild(button);
      });
    }

    if (Array.isArray(layout.sectionOrder)) {
      const groups = Array.from(toolbar.querySelectorAll(SECTION_SELECTOR));
      const byId = new Map(groups.map(group => [App.getToolbarSectionId?.(group), group]));
      const applied = new Set();

      layout.sectionOrder.forEach(id => {
        const group = byId.get(id);
        if (!group || group.matches(LOCKED_SECTION_SELECTOR)) return;
        toolbar.appendChild(group);
        applied.add(id);
      });

      groups.forEach(group => {
        const id = App.getToolbarSectionId?.(group);
        if (group.matches(LOCKED_SECTION_SELECTOR) || applied.has(id)) return;
        toolbar.appendChild(group);
      });
    }
    App.applyToolbarVisibility?.(layout);
  };

  App.resetToolbarLayout = function resetToolbarLayout(options = {}) {
    localStorage.removeItem(STORAGE_KEY);
    App.restoreDefaultToolbarOrder?.();
    App.applyToolbarVisibility?.(null);
    App.renderToolbarSettingsGuide?.();
    App.updateSettingsModifiedIndicators?.();
    if (!options.silent) App.setStatus?.("Toolbar ripristinata");
  };

  App.restoreDefaultToolbarOrder = function restoreDefaultToolbarOrder() {
    const toolbar = App.getMainToolbar?.();
    const toolGroup = toolbar?.querySelector?.(".tool-group-tools");
    if (!toolbar || !toolGroup) return;

    const buttonsById = new Map(Array.from(toolGroup.querySelectorAll(".tool-btn")).map(button => [App.getToolbarItemId?.(button), button]));
    DEFAULT_TOOL_ORDER.forEach(id => {
      const button = buttonsById.get(id);
      if (button) toolGroup.appendChild(button);
    });

    DEFAULT_SECTION_ORDER.forEach(id => {
      const group = toolbar.querySelector(`[data-toolbar-section="${id}"]`);
      if (group) toolbar.appendChild(group);
    });
  };

  App.applyToolbarVisibility = function applyToolbarVisibility(layout = App.readToolbarLayout?.()) {
    const hidden = new Set(Array.isArray(layout?.hiddenTools) ? layout.hiddenTools : []);
    App.getMainToolbar?.()?.querySelectorAll?.(TOOL_ITEM_SELECTOR).forEach(button => {
      const id = App.getToolbarItemId?.(button);
      button.classList.toggle("toolbar-hidden-tool", !!id && hidden.has(id) && !LOCKED_TOOL_IDS.has(id));
    });
  };

  App.hasCustomToolbarLayout = function hasCustomToolbarLayout() {
    const layout = App.readToolbarLayout?.();
    if (!layout) return false;
    const hidden = (layout.hiddenTools || []).filter(id => !LOCKED_TOOL_IDS.has(id));
    const toolsChanged = Array.isArray(layout.toolOrder) && layout.toolOrder.join("|") !== DEFAULT_TOOL_ORDER.join("|");
    const sectionsChanged = Array.isArray(layout.sectionOrder) && layout.sectionOrder.join("|") !== DEFAULT_SECTION_ORDER.join("|");
    return !!hidden.length || toolsChanged || sectionsChanged;
  };

  App.setToolbarToolVisibility = function setToolbarToolVisibility(id, visible) {
    if (!id || LOCKED_TOOL_IDS.has(id)) return;
    const button = App.getMainToolbar?.()?.querySelector?.(`[data-toolbar-item="${CSS.escape(id)}"]`);
    if (!button) return;
    button.classList.toggle("toolbar-hidden-tool", !visible);
    if (!visible && button.dataset.tool && App.state.tool === button.dataset.tool) App.setTool?.("select");
    App.saveToolbarLayout?.();
    const toggle = document.querySelector(`[data-toolbar-visibility="${CSS.escape(id)}"]`);
    const label = TOOL_GUIDE[id]?.[0] || button.getAttribute("aria-label") || id;
    if (toggle) {
      toggle.checked = !!visible;
      toggle.setAttribute("aria-label", `${visible ? "Nascondi" : "Mostra"} ${label} nella toolbar`);
    }
    App.showSettingsSavedNote?.("Pulsanti della toolbar aggiornati.");
  };

  App.renderToolbarSettingsGuide = function renderToolbarSettingsGuide() {
    const list = document.getElementById("toolbarToolsSettingsList");
    const toolbar = App.getMainToolbar?.();
    if (!list || !toolbar) return;
    const buttons = [...toolbar.querySelectorAll(TOOL_ITEM_SELECTOR)];
    const signature = JSON.stringify(buttons.map(button => [
      App.getToolbarItemId?.(button), button.classList.contains("toolbar-hidden-tool"),
      button.querySelector("img")?.getAttribute("src"), button.getAttribute("aria-label")
    ]));
    if (list.settingsGuideSignature === signature) return;
    list.settingsGuideSignature = signature;
    const fragment = document.createDocumentFragment();

    buttons.forEach(button => {
      const id = App.getToolbarItemId?.(button);
      if (!id) return;
      const info = TOOL_GUIDE[id] || [button.getAttribute("aria-label") || id, button.title || "Strumento dell’editor."];
      const row = document.createElement("label");
      row.className = "settings-tool-guide-item";

      const icon = document.createElement("span");
      icon.className = "settings-tool-guide-icon";
      const source = button.querySelector("img")?.getAttribute("src");
      if (source) {
        const image = document.createElement("img");
        image.src = source;
        image.alt = "";
        image.setAttribute("aria-hidden", "true");
        icon.appendChild(image);
      }

      const copy = document.createElement("span");
      copy.className = "settings-tool-guide-copy";
      const title = document.createElement("strong");
      title.textContent = info[0];
      const hint = document.createElement("small");
      hint.textContent = info[1];
      copy.append(title, hint);

      const toggle = document.createElement("input");
      toggle.type = "checkbox";
      toggle.className = "settings-switch";
      toggle.dataset.toolbarVisibility = id;
      toggle.checked = !button.classList.contains("toolbar-hidden-tool");
      toggle.disabled = LOCKED_TOOL_IDS.has(id);
      toggle.setAttribute("aria-label", `${toggle.checked ? "Nascondi" : "Mostra"} ${info[0]} nella toolbar`);
      toggle.addEventListener("change", () => App.setToolbarToolVisibility?.(id, toggle.checked));

      row.append(icon, copy, toggle);
      fragment.appendChild(row);
    });
    list.replaceChildren(fragment);
  };

  App.bindToolbarSettingsActions = function bindToolbarSettingsActions() {
    if (App.state.toolbarSettingsActionsBound) return;
    App.state.toolbarSettingsActionsBound = true;
    document.getElementById("toolbarCustomizeFromSettingsBtn")?.addEventListener("click", () => {
      App.closeSettingsPanel?.();
      requestAnimationFrame(() => {
        App.setToolbarCustomizeMode?.(true);
        App.getMainToolbar?.()?.focus?.({ preventScroll: true });
      });
    });
    document.getElementById("toolbarResetFromSettingsBtn")?.addEventListener("click", () => App.resetToolbarLayout?.());
  };

  App.ensureToolbarCustomizePill = function ensureToolbarCustomizePill() {
    if (document.getElementById("toolbarCustomizePill")) return;

    const pill = document.createElement("div");
    pill.id = "toolbarCustomizePill";
    pill.className = "toolbar-customize-pill hidden";
    pill.innerHTML = `
      <span>Personalizzazione toolbar attiva</span>
      <button type="button" data-toolbar-pill-action="finish">Fine</button>
      <button type="button" data-toolbar-pill-action="reset">Ripristina</button>
    `;
    document.body.appendChild(pill);
    pill.addEventListener("click", App.onToolbarCustomizePillAction);
  };

  App.setToolbarCustomizeMode = function setToolbarCustomizeMode(enabled, options = {}) {
    const toolbar = App.getMainToolbar?.();
    if (!toolbar) return;

    App.state.toolbarCustomizeMode = !!enabled;
    document.body.classList.toggle("toolbar-customize-mode", !!enabled);
    toolbar.classList.toggle("is-customizing", !!enabled);

    toolbar.querySelectorAll(TOOL_ITEM_SELECTOR).forEach(button => {
      button.draggable = !!enabled;
      button.classList.toggle("toolbar-draggable-item", !!enabled);
    });

    toolbar.querySelectorAll(SECTION_SELECTOR).forEach(group => {
      const movable = !group.matches(LOCKED_SECTION_SELECTOR);
      group.draggable = !!enabled && movable;
      group.classList.toggle("toolbar-draggable-section", !!enabled && movable);
      group.classList.toggle("toolbar-locked-section", !!enabled && !movable);
    });

    const pill = document.getElementById("toolbarCustomizePill");
    pill?.classList.toggle("hidden", !enabled);

    App.hideToolbarContextMenu?.();
    if (!options.silent) {
      App.setStatus?.(enabled ? "Personalizzazione toolbar attiva" : "Personalizzazione toolbar terminata");
    }
  };

  App.showToolbarContextMenu = function showToolbarContextMenu(event) {
    const menu = document.getElementById("toolbarContextMenu");
    if (!menu) return;

    const active = !!App.state.toolbarCustomizeMode;
    menu.querySelector('[data-toolbar-menu-action="customize"]')?.classList.toggle("hidden", active);
    menu.querySelector('[data-toolbar-menu-action="finish"]')?.classList.toggle("hidden", !active);
    menu.querySelector('[data-toolbar-menu-action="reset"]')?.classList.toggle("hidden", !active);

    App.positionFloatingMenu?.(menu, event.clientX, event.clientY);
    menu.classList.remove("hidden");
  };

  App.hideToolbarContextMenu = function hideToolbarContextMenu(event = null) {
    if (event?.target?.closest?.("#toolbarContextMenu")) return;
    document.getElementById("toolbarContextMenu")?.classList.add("hidden");
  };

  App.onToolbarContextMenuAction = function onToolbarContextMenuAction(event) {
    const button = event.target.closest("button[data-toolbar-menu-action]");
    if (!button) return;

    event.preventDefault();
    event.stopPropagation();

    const action = button.dataset.toolbarMenuAction;
    if (action === "customize") App.setToolbarCustomizeMode?.(true);
    if (action === "finish") App.setToolbarCustomizeMode?.(false);
    if (action === "reset") App.resetToolbarLayout?.();

    App.hideToolbarContextMenu?.();
  };

  App.onToolbarCustomizePillAction = function onToolbarCustomizePillAction(event) {
    const button = event.target.closest("button[data-toolbar-pill-action]");
    if (!button) return;
    event.preventDefault();

    const action = button.dataset.toolbarPillAction;
    if (action === "finish") App.setToolbarCustomizeMode?.(false);
    if (action === "reset") App.resetToolbarLayout?.();
  };

  App.handleToolbarContextMenu = function handleToolbarContextMenu(event) {
    const toolbar = event.target.closest?.("[data-toolbar-root], .toolbar");
    if (!toolbar) return false;

    event.preventDefault();
    event.stopPropagation();

    const interactive = event.target.closest?.("button, input, select, textarea, a, label, .settings-panel");
    if (interactive) return true;

    App.showToolbarContextMenu?.(event);
    return true;
  };

  App.onToolbarCustomizeClickCapture = function onToolbarCustomizeClickCapture(event) {
    if (!App.state.toolbarCustomizeMode) return;
    if (event.target.closest?.("#toolbarCustomizePill, #toolbarContextMenu")) return;

    const toolbar = event.target.closest?.("[data-toolbar-root], .toolbar");
    if (!toolbar) return;

    // In modalità personalizzazione i pulsanti non devono attivare strumenti o azioni.
    if (event.target.closest?.("button, input, select, textarea, a")) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  App.onToolbarCustomizePointerCapture = function onToolbarCustomizePointerCapture(event) {
    if (!App.state.toolbarCustomizeMode) return;
    const toolbar = event.target.closest?.("[data-toolbar-root], .toolbar");
    if (!toolbar) return;
    if (event.button === 0 && event.target.closest?.("button")) {
      // Evita focus/attivazioni accidentali prima del drag.
      event.target.closest("button")?.blur?.();
    }
  };

  App.clearToolbarCustomizeDropIndicators = function clearToolbarCustomizeDropIndicators() {
    App.getMainToolbar?.()?.querySelectorAll?.(DROP_INDICATOR_SELECTOR).forEach(element => {
      element.classList.remove("toolbar-drop-before", "toolbar-drop-after");
    });
  };

  App.getToolbarDropInsertIndex = function getToolbarDropInsertIndex(elements = [], clientX = 0) {
    const coordinate = Number(clientX) || 0;
    const candidates = Array.from(elements).filter(Boolean);
    const beforeIndex = candidates.findIndex(element => {
      const rect = element.getBoundingClientRect?.();
      if (!rect) return false;
      return coordinate < rect.left + rect.width / 2;
    });
    return beforeIndex < 0 ? candidates.length : beforeIndex;
  };

  App.showToolbarCustomizeDropIndicator = function showToolbarCustomizeDropIndicator(elements = [], insertIndex = 0) {
    App.clearToolbarCustomizeDropIndicators?.();
    const candidates = Array.from(elements).filter(Boolean);
    if (!candidates.length) return;
    if (insertIndex >= candidates.length) candidates.at(-1)?.classList.add("toolbar-drop-after");
    else candidates[Math.max(0, insertIndex)]?.classList.add("toolbar-drop-before");
  };

  function getToolbarItemOrder(container) {
    if (!container) return [];
    return Array.from(container.querySelectorAll(".tool-btn"))
      .map(element => App.getToolbarItemId?.(element))
      .filter(Boolean);
  }

  function getToolbarSectionOrder(toolbar) {
    if (!toolbar) return [];
    return Array.from(toolbar.querySelectorAll(SECTION_SELECTOR))
      .filter(section => !section.matches(LOCKED_SECTION_SELECTOR))
      .map(section => App.getToolbarSectionId?.(section))
      .filter(Boolean);
  }

  function ordersMatch(left = [], right = []) {
    return left.length === right.length && left.every((value, index) => value === right[index]);
  }

  App.onToolbarCustomizeDragStart = function onToolbarCustomizeDragStart(event) {
    if (!App.state.toolbarCustomizeMode) return event.preventDefault();

    const toolbar = App.getMainToolbar?.();
    const toolItem = event.target.closest?.(TOOL_ITEM_SELECTOR);
    if (toolItem && toolbar?.contains(toolItem)) {
      const toolGroup = toolItem.closest?.(".tool-group-tools");
      App.clearToolbarCustomizeDropIndicators?.();
      App.state.toolbarDrag = {
        type: "tool",
        element: toolItem,
        container: toolGroup,
        id: App.getToolbarItemId?.(toolItem),
        originalOrder: getToolbarItemOrder(toolGroup),
        insertIndex: null,
        dropKey: null
      };
      toolItem.classList.add("toolbar-dragging");
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", `tool:${App.state.toolbarDrag.id}`);
      return;
    }

    const section = event.target.closest?.(SECTION_SELECTOR);
    const draggingFromButton = !!event.target.closest?.("button, input, select, textarea, a");
    if (section && !section.matches(LOCKED_SECTION_SELECTOR) && !draggingFromButton) {
      App.clearToolbarCustomizeDropIndicators?.();
      App.state.toolbarDrag = {
        type: "section",
        element: section,
        container: toolbar,
        id: App.getToolbarSectionId?.(section),
        originalOrder: getToolbarSectionOrder(toolbar),
        insertIndex: null,
        dropKey: null
      };
      section.classList.add("toolbar-dragging");
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", `section:${App.state.toolbarDrag.id}`);
      return;
    }

    event.preventDefault();
  };

  App.onToolbarCustomizeDragOver = function onToolbarCustomizeDragOver(event) {
    const drag = App.state.toolbarDrag;
    if (!App.state.toolbarCustomizeMode || !drag?.element) return;

    if (drag.type === "tool") {
      const toolGroup = App.getMainToolbar?.()?.querySelector?.(".tool-group-tools");
      if (!toolGroup || event.target.closest?.(".tool-group-tools") !== toolGroup) {
        drag.insertIndex = null;
        drag.dropKey = null;
        App.clearToolbarCustomizeDropIndicators?.();
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      const candidates = Array.from(toolGroup.querySelectorAll(".tool-btn")).filter(element => element !== drag.element);
      const insertIndex = App.getToolbarDropInsertIndex?.(candidates, event.clientX) ?? candidates.length;
      const dropKey = `tool:${insertIndex}`;
      drag.insertIndex = insertIndex;
      drag.container = toolGroup;
      if (drag.dropKey === dropKey) return;
      drag.dropKey = dropKey;
      App.showToolbarCustomizeDropIndicator?.(candidates, insertIndex);
      return;
    }

    if (drag.type === "section") {
      const toolbar = App.getMainToolbar?.();
      if (!toolbar || !toolbar.contains(event.target)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      const candidates = Array.from(toolbar.querySelectorAll(SECTION_SELECTOR))
        .filter(section => section !== drag.element && !section.matches(LOCKED_SECTION_SELECTOR));
      const insertIndex = App.getToolbarDropInsertIndex?.(candidates, event.clientX) ?? candidates.length;
      const dropKey = `section:${insertIndex}`;
      drag.insertIndex = insertIndex;
      drag.container = toolbar;
      if (drag.dropKey === dropKey) return;
      drag.dropKey = dropKey;
      App.showToolbarCustomizeDropIndicator?.(candidates, insertIndex);
    }
  };

  App.onToolbarCustomizeDrop = function onToolbarCustomizeDrop(event) {
    const drag = App.state.toolbarDrag;
    if (!App.state.toolbarCustomizeMode || !drag?.element || !Number.isInteger(drag.insertIndex)) return;
    if (drag.type === "tool" && event.target?.closest?.(".tool-group-tools") !== drag.container) return;
    event.preventDefault();
    const toolbar = App.getMainToolbar?.();
    if (drag.type === "tool") {
      const toolGroup = drag.container || toolbar?.querySelector?.(".tool-group-tools");
      const candidates = Array.from(toolGroup?.querySelectorAll?.(".tool-btn") || []).filter(element => element !== drag.element);
      toolGroup?.insertBefore?.(drag.element, candidates[drag.insertIndex] || null);
      const changed = !ordersMatch(drag.originalOrder, getToolbarItemOrder(toolGroup));
      if (changed) {
        App.saveToolbarLayout?.();
        App.setStatus?.("Posizione strumento salvata");
      }
    }

    if (drag.type === "section") {
      const candidates = Array.from(toolbar?.querySelectorAll?.(SECTION_SELECTOR) || [])
        .filter(section => section !== drag.element && !section.matches(LOCKED_SECTION_SELECTOR));
      const exportGroup = toolbar?.querySelector?.(LOCKED_SECTION_SELECTOR);
      toolbar?.insertBefore?.(drag.element, candidates[drag.insertIndex] || exportGroup || null);
      const changed = !ordersMatch(drag.originalOrder, getToolbarSectionOrder(toolbar));
      if (changed) {
        App.saveToolbarLayout?.();
        App.setStatus?.("Posizione sezione salvata");
      }
    }
    App.clearToolbarCustomizeDropIndicators?.();
  };

  App.onToolbarCustomizeDragEnd = function onToolbarCustomizeDragEnd() {
    const drag = App.state.toolbarDrag;
    if (drag?.element) drag.element.classList.remove("toolbar-dragging");
    App.clearToolbarCustomizeDropIndicators?.();
    App.state.toolbarDrag = null;
  };
})(window.PDFStudio);
