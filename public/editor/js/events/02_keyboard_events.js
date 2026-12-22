/* ==========================================================
   events/02_keyboard_events.js
   Eventi tastiera
   ========================================================== */

(function (App) {
  App.bindKeyboardEvents = function bindKeyboardEvents() {
    window.addEventListener("keydown", App.onWindowKeyDown);
    window.addEventListener("keyup", App.onWindowKeyUp);
    window.addEventListener("blur", () => App.deactivateSpacePan?.({ force: true }));
    window.addEventListener("paste", App.onWindowPaste);
    // A real browser copy (selected characters or an input) supersedes
    // internal objects, including the clipboard shared between PDF tabs.
    const clearInternal = () => {
      App.state.clipboard = null;
      if (App.documents?.shared) App.documents.shared.clipboard = null;
    };
    document.addEventListener("copy", clearInternal, true);
    document.addEventListener("cut", clearInternal, true);
    document.addEventListener("pointerdown", App.deactivatePagePreviewSelection, true);
  };

  App.isTextEntryActive = function isTextEntryActive() {
    const active = document.activeElement;
    return !!(active && (active.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)));
  };

  App.isModalDialogActive = function isModalDialogActive() {
    return !!document.querySelector(".native-text-dialog[open], .pdf-table-dialog[open], .custom-dialog-backdrop, .library-save-backdrop, .bookmark-dialog-backdrop, .restore-backup-backdrop, .export-progress-backdrop:not(.hidden), .inspector-graphic-picker, .color-palette-popover, .settings-panel:not(.hidden)");
  };

  App.activateSpacePan = function activateSpacePan() {
    if (App.state.spacePanActive) return true;
    if (!App.els?.stageWrap || !App.state.pages?.length) return false;
    App.state.spacePanActive = true;
    App.state.spacePanDragging = false;
    App.els.stageWrap.classList.add("space-pan-active");
    App.els.stage?.classList.add("space-pan-active");
    App.setStatus?.("Manina attiva: trascina per spostarti nel foglio");
    return true;
  };

  App.deactivateSpacePan = function deactivateSpacePan(options = {}) {
    if (!App.state.spacePanActive && !App.state.spacePanDragging) return;
    App.state.spacePanActive = false;
    App.state.spacePanDragging = false;
    if (App.state.drag?.type === "pan" && App.state.drag?.viaSpace) {
      App.state.drag = null;
      App.state.spacePanSuppressClick = true;
    }
    App.els?.stageWrap?.classList.remove("space-pan-active", "space-panning");
    App.els?.stage?.classList.remove("space-pan-active", "space-panning");
    if (!options.force) App.setStatus?.("Manina disattivata");
  };

  App.onWindowKeyDown = async function onWindowKeyDown(event) {
    const active = document.activeElement;
    const isEditing =
      active &&
      (
        active.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)
      );

    if (!App.els?.settingsPanel?.classList.contains("hidden")) return;

    if (!isEditing && App.state.tool === "measure" && App.state.firstPoint?.polygon && !App.isModalDialogActive?.() &&
        ["Enter","Backspace"].includes(event.key)) {
      event.preventDefault();
      if (event.key === "Enter") App.finishMeasurePolygon();
      else {
        const s = App.state.firstPoint;
        s.polygon.pop();
        if (!s.polygon.length) App.state.firstPoint = null;
        App.renderOverlay(); App.syncMeasurePanel(null);
      }
      return;
    }
    if (!isEditing && !App.isModalDialogActive?.() && App.state.tool === 'crop' &&
        !event.ctrlKey && !event.metaKey && !event.altKey && ['Enter', 'Escape'].includes(event.key)) {
      event.preventDefault();
      if (event.key === 'Enter') await App.applyCrop();
      else App.cancelCrop();
      return;
    }

    if (!isEditing && !App.isModalDialogActive?.() && App.state.tool === "pdf-object" &&
        (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "a") {
      event.preventDefault();
      if (!event.repeat) await App.selectAllNativePdfObjects?.();
      return;
    }

    if (App.handleConfiguredShortcut?.(event)) return;

    if (event.key !== "Delete" && !["Shift", "Control", "Meta", "Alt"].includes(event.key)) {
      App.deactivatePagePreviewSelection?.();
    }

    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key === "Tab" && !App.isModalDialogActive?.()) {
      const used = App.activateRelativeDocument?.(event.shiftKey ? -1 : 1);
      if (used) event.preventDefault();
      return;
    }

    if (App.matchesShortcutAction?.(event, "search")) {
      event.preventDefault();
      App.openPdfSearch?.();
      return;
    }

    if (App.pdfSearch?.open && event.key === "Escape" && !App.isModalDialogActive?.()) {
      event.preventDefault();
      App.closePdfSearch?.();
      return;
    }

    if (event.key === "F3") {
      event.preventDefault();
      await App.movePdfSearchResult?.(event.shiftKey ? -1 : 1);
      return;
    }

    if (!isEditing && !event.ctrlKey && !event.metaKey && !event.altKey && (event.code === "Space" || event.key === " ")) {
      if (App.isModalDialogActive?.()) return;
      if (!event.repeat) App.activateSpacePan?.();
      event.preventDefault();
      return;
    }

    if (event.key === "Shift") {
      App.refreshLivePreviewConstraint?.(true);

      if (!isEditing && !event.repeat) {
        const now = Date.now();
        const last = Number(App.state.lastShiftTapTime || 0);
        if (now - last <= 430) {
          event.preventDefault();
          App.state.lastShiftTapTime = 0;
          App.toggleSmartSnapLocked?.();
          return;
        }
        App.state.lastShiftTapTime = now;
      }
    }

    if (!isEditing && event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      if (document.getElementById("appCustomDialog") || document.getElementById("appExportDialog") || document.getElementById("librarySaveDialog")) return;
      event.preventDefault();
      App.activateLastUsedTool?.();
      return;
    }

    if (event.key === "Escape") {
      if (document.getElementById("appCustomDialog") || document.getElementById("appExportDialog") || document.getElementById("librarySaveDialog")) return;

      event.preventDefault();
      App.state.firstPoint = null;
      App.state.drag = null;
      App.state.selectionBox = null;
      App.clearLivePreview?.();
      App.clearSmartGuides?.();
      App.hideObjectContextMenu?.();

      if (document.activeElement?.isContentEditable) {
        document.activeElement.blur();
      }

      if (App.state.activeGroupId) {
        App.exitGroupEditMode?.(true);
        return;
      }

      if (App.state.tool !== "select") {
        App.switchToSelectKeepSelection?.({ force: true });
      } else if (!document.activeElement?.isContentEditable) {
        App.clearAnnotationSelection?.(false);
      }

      App.renderOverlay?.();
      App.setStatus("Strumento Seleziona attivo");
      return;
    }


    if (!isEditing && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
      const nativeUsed = await App.nudgeSelectedNativePdfObject?.(event.key, event.shiftKey ? 10 : 1);
      if (nativeUsed) {
        event.preventDefault();
        return;
      }
      const used = await App.nudgeSelectedAnnotations?.(event.key, event.shiftKey ? 10 : 1);
      if (used) {
        event.preventDefault();
        return;
      }
    }

    if (
      !isEditing &&
      event.key === "Delete" &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      App.state.pagePreviewSelectionActive &&
      App.getSelectedPageIndexes?.().length
    ) {
      event.preventDefault();
      App.deactivatePagePreviewSelection?.();
      const deleted = await App.deletePage?.(App.state.selectedPageIndex);
      if (deleted) {
        App.requestImmediateLocalBackup?.("eliminazione pagine");
        await App.refreshAll?.();
      }
      return;
    }

    if (!isEditing && (event.key === "Delete" || event.key === "Backspace")) {
      event.preventDefault();
      if (await App.deleteSelectedNativePdfObject?.()) return;
      await App.deleteSelectedAnnotation();
    }

    if (!isEditing && (event.ctrlKey || event.metaKey) && ["c","v"].includes(event.key.toLowerCase()) &&
        App.isModalDialogActive?.()) return;

    if (!isEditing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
      if (App.hasNativePdfTextSelection?.()) return;
      event.preventDefault();
      if (!App.copyNativePdfSelection?.()) App.copySelectedAnnotation();
    }

    if (!isEditing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") {
      if (App.state.clipboard?.type === "pdfstudio-native") {
        event.preventDefault();
        await App.pasteNativePdfSelection();
      } else if (App.hasInternalClipboardAnnotations?.()) {
        event.preventDefault();
        await App.pasteAnnotation();
      }
      return;
    }

    if (!isEditing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "x") {
      event.preventDefault();
      await App.cutSelectedAnnotation?.();
    }

    if (!isEditing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
      event.preventDefault();
      await App.duplicateSelectedAnnotation();
    }

    if (!isEditing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "r") {
      event.preventDefault();
      await App.rotateSelectedPages(event.shiftKey ? -90 : 90);
    }

    if (App.matchesShortcutAction?.(event, event.shiftKey ? "redo" : "undo")) {
      event.preventDefault();
      if (event.shiftKey) {
        await App.redoLast?.();
      } else {
        await App.undoLast();
      }
    }

    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "y" && !App.customShortcuts) {
      event.preventDefault();
      await App.redoLast?.();
    }

    if (App.matchesShortcutAction?.(event, "export")) {
      event.preventDefault();
      await App.exportWithOptions?.();
    }
  };


  App.onWindowPaste = async function onWindowPaste(event) {
    const active = document.activeElement;
    const isEditing =
      active &&
      (
        active.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)
      );

    if (isEditing || App.hasInternalClipboardAnnotations?.()) return;
    await App.handleExternalPaste?.(event);
  };


  App.onWindowKeyUp = function onWindowKeyUp(event) {
    if (event.code === "Space" || event.key === " ") {
      App.deactivateSpacePan?.();
      event.preventDefault();
      return;
    }
    if (event.key === "Shift") App.refreshLivePreviewConstraint?.(false);
    if (event.key === "Alt") {
      App.clearSmartGuides?.();
      App.queueRenderOverlay?.();
    }
  };
})(window.PDFStudio);
