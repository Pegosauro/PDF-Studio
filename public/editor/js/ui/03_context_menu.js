/* ==========================================================
   ui/03_context_menu.js
   Menu contestuale oggetti con proprietà rapide
   ========================================================== */

(function (App) {

  App.contextSvg = function contextSvg(paths) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
  };

  App.iconTextAlignLeft = function iconTextAlignLeft() {
    return App.contextSvg('<path d="M4 6h13M4 10h9M4 14h13M4 18h9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>');
  };

  App.iconTextAlignCenter = function iconTextAlignCenter() {
    return App.contextSvg('<path d="M6 6h12M8 10h8M6 14h12M8 18h8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>');
  };

  App.iconTextAlignRight = function iconTextAlignRight() {
    return App.contextSvg('<path d="M7 6h13M11 10h9M7 14h13M11 18h9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>');
  };

  App.createContextMenu = function createContextMenu() {
    if (document.getElementById("objectContextMenu")) return;

    const menu = document.createElement("div");
    menu.id = "objectContextMenu";
    menu.className = "object-context-menu hidden";
    menu.classList.add("context-menu-v36");
    menu.innerHTML = `
      <div class="context-section context-text-tools" data-section="text-tools">
        <div class="context-title">Testo</div>
        <div class="context-grid two">
          <select data-quick="fontFamily" title="Font">
            <option value="Helvetica">Helvetica</option>
            <option value="TimesRoman">Times</option>
            <option value="Courier">Courier</option>
          </select>
          <input data-quick="fontSize" type="number" min="6" max="120" step="1" title="Dimensione">
        </div>
        <div class="context-grid one">
          <input data-quick="textColor" type="color" title="Colore testo">
        </div>
        <div class="context-style-row" aria-label="Stile testo">
          <button type="button" data-action="toggle-bold" class="style-toggle bold" title="Grassetto">B</button>
          <button type="button" data-action="toggle-italic" class="style-toggle italic" title="Corsivo">I</button>
          <button type="button" data-action="toggle-underline" class="style-toggle underline" title="Sottolineato">S</button>
        </div>
        <div class="context-icon-row" aria-label="Allineamento testo">
          <button type="button" data-action="text-align-left" title="Allinea a sinistra">${App.iconTextAlignLeft?.() || "L"}</button>
          <button type="button" data-action="text-align-center" title="Allinea al centro">${App.iconTextAlignCenter?.() || "C"}</button>
          <button type="button" data-action="text-align-right" title="Allinea a destra">${App.iconTextAlignRight?.() || "R"}</button>
        </div>
      </div>

      <div class="context-section context-shape-tools" data-section="shape-tools">
        <div class="context-title">Forma</div>
        <div class="context-grid two">
          <label>Spessore <input data-quick="shapeWidth" type="number" min="1" max="40" step="1"></label>
          <label>Opacità % <input data-quick="shapeOpacity" type="number" min="0" max="100" step="1"></label>
        </div>
        <div class="context-grid two">
          <label>Bordo <input data-quick="shapeStroke" type="color"></label>
          <label>Riempimento <input data-quick="shapeFill" type="color"></label>
        </div>
      </div>

      <div class="context-section" data-section="edit-actions">
        <div class="context-title">Modifica</div>
        <button type="button" data-action="copy">Copia</button>
        <button type="button" data-action="paste">Incolla</button>
        <button type="button" data-action="duplicate">Duplica</button>
        <button type="button" data-action="delete">Elimina</button>
      </div>

      <div class="context-section" data-section="level-actions">
        <div class="context-title">Livello</div>
        <button type="button" data-action="front">Porta in primo piano</button>
        <button type="button" data-action="forward">Porta avanti</button>
        <button type="button" data-action="backward">Manda dietro</button>
        <button type="button" data-action="back">Manda sullo sfondo</button>
      </div>

      <div class="context-section" data-section="group-actions">
        <div class="context-title">Gruppo</div>
        <button type="button" data-action="edit-group">Modifica gruppo</button>
        <button type="button" data-action="exit-group">Fine modifica gruppo</button>
        <button type="button" data-action="group">Raggruppa selezione</button>
        <button type="button" data-action="ungroup">Separa gruppo</button>
      </div>

      <div class="context-section" data-section="library-actions">
        <div class="context-title">Libreria</div>
        <button type="button" data-action="save-library">Salva in libreria</button>
      </div>

      <div class="context-section context-text-align-page" data-section="text-align-page">
        <div class="context-title">Allinea testo alla pagina</div>
        <div class="context-icon-row page-align-icons">
          <button type="button" data-action="align-page-left" title="Sinistra pagina">⇤</button>
          <button type="button" data-action="align-page-center" title="Centro pagina">↔</button>
          <button type="button" data-action="align-page-right" title="Destra pagina">⇥</button>
          <button type="button" data-action="align-page-top" title="Alto">⇡</button>
          <button type="button" data-action="align-page-middle" title="Centro verticale">↕</button>
          <button type="button" data-action="align-page-bottom" title="Basso">⇣</button>
        </div>
      </div>

      <div class="context-section" data-section="protect-actions">
        <div class="context-title">Protezione</div>
        <button type="button" data-action="lock">Blocca/Sblocca oggetto</button>
      </div>
    `;

    document.body.appendChild(menu);
    App.populateFontSelectors?.();

    menu.addEventListener("pointerdown", event => event.stopPropagation());
    menu.addEventListener("click", event => event.stopPropagation());
    menu.addEventListener("click", App.onContextMenuAction);
    menu.addEventListener("input", App.onContextQuickInput);
    menu.addEventListener("change", App.onContextQuickInput);
    document.addEventListener("click", App.hideObjectContextMenu);
    window.addEventListener("resize", App.hideObjectContextMenu);
  };

  App.showObjectContextMenu = function showObjectContextMenu(event, annotationId) {
    event.preventDefault();
    event.stopPropagation();

    const menu = document.getElementById("objectContextMenu");
    if (!menu) return;

    App.state.contextMenuTargetId = annotationId;

    const selectedIds = App.state.selectedAnnIds || [];
    const keepCurrentSelection = selectedIds.length > 1 && selectedIds.includes(annotationId);
    if (!keepCurrentSelection) {
      App.selectAnnotation?.(annotationId);
    }

    const ann = App.selectedAnnotation();
    if (ann) App.loadAnnotationProps(ann);

    App.renderOverlay();
    App.syncContextMenuForAnnotation(ann);

    menu.classList.remove("hidden");

    const menuRect = menu.getBoundingClientRect();
    const left = Math.min(event.clientX, window.innerWidth - menuRect.width - 8);
    const top = Math.min(event.clientY, window.innerHeight - menuRect.height - 8);

    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${Math.max(8, top)}px`;
  };


  App.showMultiSelectionContextMenu = function showMultiSelectionContextMenu(event) {
    event.preventDefault();
    event.stopPropagation();

    const selected = App.selectedAnnotations?.() || [];
    if (selected.length < 2) return;

    const menu = document.getElementById("objectContextMenu");
    if (!menu) return;

    App.state.contextMenuTargetId = null;
    App.syncContextMenuForAnnotation(selected.at(-1));
    menu.classList.remove("hidden");

    const menuRect = menu.getBoundingClientRect();
    const left = Math.min(event.clientX, window.innerWidth - menuRect.width - 8);
    const top = Math.min(event.clientY, window.innerHeight - menuRect.height - 8);

    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${Math.max(8, top)}px`;
  };

  App.setContextActionVisible = function setContextActionVisible(menu, action, visible) {
    const button = menu?.querySelector?.(`[data-action="${action}"]`);
    if (button) {
      button.classList.toggle("hidden", !visible);
      button.disabled = !visible;
    }
  };

  App.setContextSectionVisible = function setContextSectionVisible(menu, section, visible) {
    const node = menu?.querySelector?.(`[data-section="${section}"]`);
    if (node) node.classList.toggle("hidden", !visible);
  };

  App.syncContextMenuForAnnotation = function syncContextMenuForAnnotation(ann) {
    const menu = document.getElementById("objectContextMenu");
    if (!menu || !ann) return;

    const selected = App.selectedAnnotations?.() || [];
    const selectedCount = selected.length;
    const isSingle = selectedCount === 1;
    const isText = isSingle && ann.type === "text";
    const isShape = isSingle && ["rect", "ellipse", "line", "arrow"].includes(ann.type);
    const activeGroupId = App.state.activeGroupId || null;
    const selectedWholeGroupId = App.getSelectedWholeGroupId?.();
    const canEditGroup = !activeGroupId && !!selectedWholeGroupId;
    const canGroup = !activeGroupId && selected.filter(item => !App.isAnnotationLocked?.(item)).length >= 2 && !selectedWholeGroupId;
    const canUngroup = !activeGroupId && !!selectedWholeGroupId;
    const canPaste = !!App.state.clipboard;
    const saveInfo = App.getSelectedLibrarySaveInfo?.(selected) || { canSave: false, label: "Salva in libreria" };

    App.setContextSectionVisible(menu, "text-tools", isText);
    App.setContextSectionVisible(menu, "text-align-page", isText);
    App.setContextSectionVisible(menu, "shape-tools", isShape);
    App.setContextSectionVisible(menu, "edit-actions", selectedCount > 0 || canPaste);
    App.setContextSectionVisible(menu, "level-actions", selectedCount > 0);
    App.setContextSectionVisible(menu, "group-actions", canEditGroup || !!activeGroupId || canGroup || canUngroup);
    App.setContextSectionVisible(menu, "library-actions", !!saveInfo.canSave);
    App.setContextSectionVisible(menu, "protect-actions", selectedCount > 0);

    App.setContextActionVisible(menu, "copy", selectedCount > 0);
    App.setContextActionVisible(menu, "paste", canPaste);
    App.setContextActionVisible(menu, "duplicate", selectedCount > 0);
    App.setContextActionVisible(menu, "delete", selectedCount > 0);

    App.setContextActionVisible(menu, "front", selectedCount > 0);
    App.setContextActionVisible(menu, "forward", selectedCount > 0);
    App.setContextActionVisible(menu, "backward", selectedCount > 0);
    App.setContextActionVisible(menu, "back", selectedCount > 0);

    App.setContextActionVisible(menu, "edit-group", canEditGroup);
    App.setContextActionVisible(menu, "exit-group", !!activeGroupId);
    App.setContextActionVisible(menu, "group", canGroup);
    App.setContextActionVisible(menu, "ungroup", canUngroup);

    const saveLibraryButton = menu.querySelector('[data-action="save-library"]');
    App.setContextActionVisible(menu, "save-library", !!saveInfo.canSave);
    if (saveLibraryButton) saveLibraryButton.textContent = saveInfo.label || "Salva in libreria";

    const lockButton = menu.querySelector('[data-action="lock"]');
    App.setContextActionVisible(menu, "lock", selectedCount > 0);
    if (lockButton) {
      const allLocked = selected.length && selected.every(item => item.locked);
      lockButton.textContent = allLocked ? "Sblocca oggetto" : "Blocca oggetto";
    }

    App.setQuickValue("fontFamily", ann.fontFamily);
    App.setQuickValue("fontSize", ann.fontSize);
    App.setQuickValue("textColor", ann.color);

    App.syncStyleToggle("toggle-bold", App.hasTextStyle(ann, "bold"));
    App.syncStyleToggle("toggle-italic", App.hasTextStyle(ann, "italic"));
    App.syncStyleToggle("toggle-underline", App.hasTextStyle(ann, "underline"));

    App.setQuickValue("shapeStroke", ann.stroke);
    App.setQuickValue("shapeFill", ann.fill);
    App.setQuickValue("shapeWidth", ann.strokeWidth);
    App.setQuickValue("shapeOpacity", App.opacityToPercent?.(ann.opacity ?? 0, 0) ?? 0);
  };

  App.setQuickValue = function setQuickValue(name, value) {
    const input = document.querySelector(`#objectContextMenu [data-quick="${name}"]`);
    if (input && value !== undefined && value !== null) {
      input.value = value;
      if (name === "fontFamily") App.syncFontPickerFromSelect?.(input);
    }
  };

  App.syncStyleToggle = function syncStyleToggle(action, isActive) {
    const button = document.querySelector(`#objectContextMenu [data-action="${action}"]`);
    if (button) button.classList.toggle("active", !!isActive);
  };

  App.hideObjectContextMenu = function hideObjectContextMenu(event = null) {
    if (event?.target?.closest?.("#objectContextMenu")) return;

    const menu = document.getElementById("objectContextMenu");
    if (!menu) return;

    menu.classList.add("hidden");
  };

  App.onContextQuickInput = async function onContextQuickInput(event) {
    const input = event.target.closest("[data-quick]");
    if (!input) return;

    event.preventDefault();
    event.stopPropagation();

    if (App.state.contextMenuTargetId) {
      const selectedIds = App.state.selectedAnnIds || [];
      if (!(selectedIds.length > 1 && selectedIds.includes(App.state.contextMenuTargetId))) {
        App.selectAnnotation?.(App.state.contextMenuTargetId);
      }
    }

    const ann = App.selectedAnnotation();
    if (!ann || ann.locked) return;

    App.applyContextQuickValue(ann, input.dataset.quick, input.value);
    App.loadAnnotationProps(ann);
    App.markPageDirty();
    App.renderOverlay();
    await App.renderThumbs();
    App.syncContextMenuForAnnotation(ann);
  };

  App.applyContextQuickValue = function applyContextQuickValue(ann, key, value) {
    if (key === "fontFamily") {
      ann.fontFamily = value;
      App.setDocumentTextFont?.(value);
    }
    if (key === "fontSize") ann.fontSize = Number(value) || 24;
    if (key === "textColor") ann.color = value;

    if (key === "shapeStroke") ann.stroke = value;
    if (key === "shapeFill") ann.fill = value;
    if (key === "shapeWidth") ann.strokeWidth = Number(value) || 3;
    if (key === "shapeOpacity") ann.opacity = App.percentToOpacity?.(value, 0) ?? 0;
  };

  App.onContextMenuAction = async function onContextMenuAction(event) {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    event.preventDefault();
    event.stopPropagation();

    const action = button.dataset.action;

    if (App.state.contextMenuTargetId) {
      const selectedIds = App.state.selectedAnnIds || [];
      if (!(selectedIds.length > 1 && selectedIds.includes(App.state.contextMenuTargetId))) {
        App.selectAnnotation?.(App.state.contextMenuTargetId);
      }
    }

    if (action === "save-library") {
      App.hideObjectContextMenu();
      await App.saveSelectionToLibraryFromContext?.();
      return;
    }

    if (action === "edit-group") {
      const groupId = App.getSelectedWholeGroupId?.();
      if (groupId) App.enterGroupEditMode?.(groupId);
    }
    if (action === "exit-group") App.exitGroupEditMode?.(true);
    if (action === "copy") App.copySelectedAnnotation();
    if (action === "paste") await App.pasteAnnotation();
    if (action === "duplicate") await App.duplicateSelectedAnnotation();
    if (action === "group") await App.groupSelectedAnnotations?.();
    if (action === "ungroup") await App.ungroupSelectedAnnotations?.();

    if (action === "front") await App.moveSelectedLayer("front");
    if (action === "forward") await App.moveSelectedLayer("forward");
    if (action === "backward") await App.moveSelectedLayer("backward");
    if (action === "back") await App.moveSelectedLayer("back");

    if (action === "toggle-bold") await App.toggleSelectedTextStyle("bold");
    if (action === "toggle-italic") await App.toggleSelectedTextStyle("italic");
    if (action === "toggle-underline") await App.toggleSelectedTextStyle("underline");

    if (action === "text-align-left") await App.setSelectedTextAlign("left");
    if (action === "text-align-center") await App.setSelectedTextAlign("center");
    if (action === "text-align-right") await App.setSelectedTextAlign("right");

    if (action === "align-page-left") await App.alignSelectedTextToPage("left");
    if (action === "align-page-center") await App.alignSelectedTextToPage("center");
    if (action === "align-page-right") await App.alignSelectedTextToPage("right");
    if (action === "align-page-top") await App.alignSelectedTextToPage("top");
    if (action === "align-page-middle") await App.alignSelectedTextToPage("middle");
    if (action === "align-page-bottom") await App.alignSelectedTextToPage("bottom");

    if (action === "lock") await App.toggleSelectedLock();
    if (action === "delete") await App.deleteSelectedAnnotation();

    const keepOpenActions = new Set([
      "toggle-bold",
      "toggle-italic",
      "toggle-underline",
      "text-align-left",
      "text-align-center",
      "text-align-right",
      "align-page-left",
      "align-page-center",
      "align-page-right",
      "align-page-top",
      "align-page-middle",
      "align-page-bottom"
    ]);

    if (keepOpenActions.has(action)) {
      App.syncContextMenuForAnnotation(App.selectedAnnotation());
    } else {
      App.hideObjectContextMenu();
    }
  };

  App.hasTextStyle = function hasTextStyle(ann, style) {
    return String(ann?.fontStyle || "regular").includes(style);
  };

  App.toggleSelectedTextStyle = async function toggleSelectedTextStyle(style) {
    const ann = App.selectedAnnotation();
    if (!ann || ann.type !== "text" || ann.locked) return false;

    App.pushHistory("modifica stile testo");

    const current = new Set(String(ann.fontStyle || "regular").split("-").filter(Boolean));
    current.delete("regular");

    if (current.has(style)) current.delete(style);
    else current.add(style);

    ann.fontStyle = current.size ? [...current].sort().join("-") : "regular";

    App.loadAnnotationProps(ann);
    App.markPageDirty();
    App.renderOverlay();
    await App.renderThumbs();
    return true;
  };

  App.setSelectedTextAlign = async function setSelectedTextAlign(align) {
    const ann = App.selectedAnnotation();
    if (!ann || ann.type !== "text" || ann.locked) return false;

    App.pushHistory("allineamento testo");
    ann.align = align;

    App.loadAnnotationProps(ann);
    App.markPageDirty();
    App.renderOverlay();
    await App.renderThumbs();

    return true;
  };
})(window.PDFStudio);
