/* ==========================================================
   events/00_toolbar_events.js
   Eventi toolbar e pulsanti
   ========================================================== */

(function (App) {
  App.bindToolbarEvents = function bindToolbarEvents() {
    App.els.openPdfBtn.addEventListener("click", () => App.els.openPdfInput.click());
    App.els.libraryBtn?.addEventListener("click", () => App.toggleLibraryPanel?.());
    App.els.undoBtn.addEventListener("click", App.undoLast);
    App.els.redoBtn.addEventListener("click", App.redoLast);
    App.els.exportBtn.addEventListener("click", () => App.exportWithOptions?.());
    App.els.printBtn?.addEventListener("click", () => App.printDocument?.());

    const toolbarSurface = App.els.topbarTools;
    if (toolbarSurface) {
      toolbarSurface.addEventListener("selectstart", event => {
        if (event.target.closest?.(".settings-panel, input, textarea, select, [contenteditable='true']")) return;
        event.preventDefault();
        window.getSelection?.()?.removeAllRanges?.();
      });

      toolbarSurface.addEventListener("dragstart", event => {
        const customizing = toolbarSurface.querySelector(".toolbar.is-customizing");
        if (!customizing && event.target.closest?.(".toolbar img, .toolbar svg, .settings-btn svg")) {
          event.preventDefault();
        }
      });

      toolbarSurface.addEventListener("scroll", () => {
        if (toolbarSurface.scrollTop !== 0) toolbarSurface.scrollTop = 0;
      }, { passive: true });
    }

    App.els.thumbAddBtn.addEventListener("click", App.showThumbAddMenu);

    document.querySelectorAll("[data-tool]").forEach(button => {
      button.addEventListener("click", async () => {
        const tool = button.dataset.tool;
        if (tool === "pdf-object") {
          await App.activateNativePdfObjectTool?.();
          return;
        }
        App.setTool(tool);
        if (tool === "image" && !App.state.pendingImageData) {
          App.els.imageInput?.click();
        }
      });
    });

    App.els.cropBox.addEventListener("mousedown", App.startCropDrag);
    App.els.resetCropBtn.addEventListener("click", App.resetCrop);
    App.els.applyCropBtn.addEventListener("click", App.applyCrop);
    App.els.clearCropBtn.addEventListener("click", App.clearCrop);
    document.getElementById('cropFormat').addEventListener('change', event => App.setCropFormat(event.target.value));
    document.getElementById('cancelCropBtn').addEventListener('click', App.cancelCrop);
    const cropActions = document.getElementById('cropQuickActions');
    cropActions.addEventListener('mousedown', event => event.stopPropagation());
    cropActions.addEventListener('click', event => {
      event.stopPropagation();
      const action = event.target.closest('[data-crop-action]')?.dataset.cropAction;
      if (action === 'apply') App.applyCrop();
      if (action === 'reset') App.resetCrop();
      if (action === 'cancel') App.cancelCrop();
    });
    App.els.stageWrap.addEventListener('scroll', App.positionCropActions, { passive: true });
    window.addEventListener('resize', App.positionCropActions);

    App.els.alignTools?.addEventListener("click", async event => {
      const button = event.target.closest("[data-align-command]");
      if (!button) return;
      event.preventDefault();
      await App.alignOrDistributeSelectedAnnotations?.(button.dataset.alignCommand);
    });

    App.els.groupAnnBtn?.addEventListener("click", App.groupSelectedAnnotations);
    App.els.ungroupAnnBtn?.addEventListener("click", App.ungroupSelectedAnnotations);
    App.els.saveSelectionLibraryBtn?.addEventListener("click", App.saveSelectionToLibraryFromContext);
    App.els.deleteAnnBtn.addEventListener("click", App.deleteSelectedAnnotation);
    App.els.nativePdfEditBtn?.addEventListener("click", App.focusNativePdfObjectEditor);
    App.els.nativePdfGroupBtn?.addEventListener("click", App.toggleSelectedNativePdfObjectGroup);
    App.els.nativePdfDeleteBtn?.addEventListener("click", App.deleteSelectedNativePdfObject);

    [App.els.textBoldBtn, App.els.textItalicBtn, App.els.textUnderlineBtn].filter(Boolean).forEach(button => {
      button.addEventListener("click", event => {
        event.preventDefault();
        App.toggleInspectorTextStyle?.(button.dataset.textStyle);
      });
    });

    [App.els.textAlignLeftBtn, App.els.textAlignCenterBtn, App.els.textAlignRightBtn].filter(Boolean).forEach(button => {
      button.addEventListener("click", event => {
        event.preventDefault();
        App.setInspectorTextAlign?.(button.dataset.textAlign);
      });
    });

    App.els.textValue?.addEventListener("input", App.queueInspectorTextResize);
    App.els.fontStyle?.addEventListener("change", App.syncInspectorTextControls);
    App.els.textAlign?.addEventListener("change", App.syncInspectorTextControls);
    [App.els.lineStartMarker, App.els.lineEndMarker].filter(Boolean).forEach(select => {
      select.addEventListener("input", () => App.updateInspectorGraphicPreviews?.());
      select.addEventListener("change", () => App.updateInspectorGraphicPreviews?.());
    });
    App.els.lineStrokeStyle?.addEventListener("input", () => App.updateInspectorGraphicPreviews?.());
    App.els.lineStrokeStyle?.addEventListener("change", () => App.updateInspectorGraphicPreviews?.());
    [App.els.shapeStrokeStyle, App.els.shapeFillStyle, App.els.shapeHatchStyle].filter(Boolean).forEach(select => {
      select.addEventListener("input", () => App.updateInspectorGraphicPreviews?.());
      select.addEventListener("change", () => App.updateInspectorGraphicPreviews?.());
    });
    App.els.lineOpacityRange?.addEventListener("input", event => App.syncOpacityControlPair?.(event.target, App.els.lineOpacityRange, App.els.lineOpacity));
    App.els.lineOpacity?.addEventListener("input", event => App.syncOpacityControlPair?.(event.target, App.els.lineOpacityRange, App.els.lineOpacity));
    App.setupInspectorGraphicPickers?.();

    App.els.prevPageBtn.addEventListener("click", () => App.selectPage(App.state.selectedPageIndex - 1, true));
    App.els.nextPageBtn.addEventListener("click", () => App.selectPage(App.state.selectedPageIndex + 1, true));
    App.els.pageNumberInput.addEventListener("change", App.onPageNumberInputChange);
    App.els.pageNumberInput.addEventListener("keydown", App.onPageNumberInputKeydown);

    App.els.zoomInBtn.addEventListener("click", App.onZoomIn);
    App.els.zoomOutBtn.addEventListener("click", App.onZoomOut);
    App.els.zoomInput.addEventListener("change", App.onZoomInputChange);
    App.els.fitBtn.addEventListener("click", App.onFitZoom);

    App.bindLibraryEvents?.();
    App.bindInspectorLiveEvents?.();
    App.bindImageEffectControls?.();
    App.els.rotationInput?.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        App.applyInspectorChangesLive?.(event);
        App.els.rotationInput.blur();
      }
    });
  };

  App.bindInspectorLiveEvents = function bindInspectorLiveEvents() {
    const liveControls = [
      App.els.textValue,
      App.els.fontFamily,
      App.els.fontSize,
      App.els.textColor,
      App.els.fontStyle,
      App.els.textAlign,
      App.els.textBgEnabled,
      App.els.textBgColor,
      App.els.textBgOpacity,
      App.els.textBgOpacityRange,
      App.els.textBorderEnabled,
      App.els.textBorderColor,
      App.els.textBorderWidth,
      App.els.textCalloutEnabled,
      App.els.textCalloutMarker,
      App.els.textCalloutWidth,
      App.els.textCalloutColor,
      App.els.imageOpacity,
      App.els.imageOpacityRange,
      App.els.imageKeepAspect,
      App.els.shapeStroke,
      App.els.shapeFill,
      App.els.shapeWidth,
      App.els.shapeStrokeStyle,
      App.els.shapeFillStyle,
      App.els.shapeHatchStyle,
      App.els.shapeOpacity,
      App.els.shapeOpacityRange,
      App.els.lineStroke,
      App.els.lineWidth,
      App.els.lineMarkerSize,
      App.els.textCalloutSize,
      App.els.lineStrokeStyle,
      App.els.lineStartMarker,
      App.els.lineEndMarker,
      App.els.lineOpacity,
      App.els.lineOpacityRange,
      App.els.freehandStroke,
      App.els.freehandWidth,
      App.els.freehandStrokeStyle,
      App.els.freehandOpacity,
      App.els.freehandOpacityRange,
      App.els.freehandSmoothing,
      App.els.highlightColor,
      App.els.highlightOpacity,
      App.els.highlightOpacityRange,
      App.els.highlightBlendMode,
      App.els.commentText,
      App.els.commentAuthor,
      App.els.commentColor,
      App.els.rotationInput
    ].filter(Boolean);

    liveControls.forEach(control => {
      control.addEventListener("input", App.applyInspectorChangesLive);
      control.addEventListener("change", App.applyInspectorChangesLive);
    });
  };

  App.onAddBlankPage = async function onAddBlankPage() {
    App.addBlankPage("end");
    App.state.fitZoom = App.getFitZoom();
    App.state.zoom = App.state.fitZoom;
    await App.refreshAll();
  };

  App.onDuplicatePage = async function onDuplicatePage() {
    App.duplicateCurrentPage();
    App.state.fitZoom = App.getFitZoom();
    App.state.zoom = App.state.fitZoom;
    await App.refreshAll();
  };

  App.onDeletePage = async function onDeletePage() {
    const deleted = await App.deletePage();
    if (!deleted) return;

    if (App.getCurrentPage()) {
      App.state.fitZoom = App.getFitZoom();
      App.state.zoom = App.state.fitZoom;
    }

    await App.refreshAll();
  };


  App.goToPageFromInput = async function goToPageFromInput() {
    const total = App.state.pages.length;
    if (!total) return;

    const requested = Number(App.els.pageNumberInput.value);
    const safePage = App.clamp(
      Number.isFinite(requested) ? requested : App.state.selectedPageIndex + 1,
      1,
      total
    );

    App.els.pageNumberInput.value = safePage;
    await App.selectPage(safePage - 1, true);
  };

  App.onPageNumberInputChange = async function onPageNumberInputChange() {
    await App.goToPageFromInput();
  };

  App.onPageNumberInputKeydown = async function onPageNumberInputKeydown(event) {
    if (event.key !== "Enter") return;

    event.preventDefault();
    await App.goToPageFromInput();
    App.els.pageNumberInput.blur();
  };

  App.onZoomIn = async function onZoomIn() {
    await App.setZoomAndRender(App.state.zoom + 0.15);
  };

  App.onZoomOut = async function onZoomOut() {
    await App.setZoomAndRender(App.state.zoom - 0.15);
  };

  App.onZoomInputChange = async function onZoomInputChange() {
    const value = Number(App.els.zoomInput.value);
    if (!Number.isFinite(value)) return App.updateZoomControls();

    await App.setZoomAndRender(value / 100);
  };

  App.onFitZoom = async function onFitZoom() {
    App.state.fitZoom = App.getFitZoom();
    App.state.zoom = App.state.fitZoom;
    await App.renderCurrentPage();
  };
})(window.PDFStudio);
