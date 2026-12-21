/* ==========================================================
   pdf/01_pdf_main_render.js
   Rendering PDF principale
   ========================================================== */

(function (App) {
  App.refreshAll = async function refreshAll(options = {}) {
    const state = App.state;
    const hasPages = App.state.pages.length > 0;

    App.els.dropzone.classList.toggle("hidden", hasPages);
    App.els.emptyState.classList.toggle("hidden", hasPages);
    App.els.stage.classList.toggle("hidden", !hasPages);

    if (hasPages && options.fitPage === true) {
      App.state.fitZoom = App.getFitZoom?.() || App.state.fitZoom || 1;
      App.state.zoom = App.getInitialZoomValue?.(App.state.fitZoom) || App.state.fitZoom;
    }

    App.updatePageControls();
    App.updateZoomControls();

    if (!hasPages) {
      App.cancelWheelZoom?.();
      App.resetWheelZoomLayers?.();
      App.updateNativePdfToolAvailability?.();
      App.els.overlay.innerHTML = "";
      App.clearPdfTextLayer?.();
      App.clearNativePdfAnnotationsLayer?.();
      return;
    }

    await App.renderCurrentPage();
    if (App.state !== state) return;
    await App.renderThumbs();
    App.scheduleLocalBackup?.();
  };

  App.renderCurrentPage = async function renderCurrentPage(options = {}) {
    App.cancelWheelZoom?.();
    App.finishActiveTextEdit?.();
    const state = App.state;
    const pageInfo = App.getCurrentPage();
    if (!pageInfo) return;

    const token = ++state.renderToken;
    if (state.renderTask) {
      try { state.renderTask.cancel(); } catch {}
      state.renderTask = null;
    }

    const visible = App.getVisibleRect(pageInfo);
    const scale = state.zoom;
    const renderQualityFactor = App.getMainRenderQualityFactor?.() || 1;
    const renderScale = Math.max(0.1, scale * renderQualityFactor);

    App.logDiagnosticInfo(`Rendering pagina ${state.selectedPageIndex + 1} - zoom ${Math.round(scale * 100)}% - qualità ${Math.round(renderQualityFactor * 100)}%`);
    App.setStatus(state.isLargePdf ? "Rendering pagina in modalità PDF grande..." : "Rendering pagina...");
    App.els.stage.classList.add("is-rendering");

    const canvas = App.els.canvas;
    const preserveCanvas = options.preserveCanvas === true && !pageInfo.blank && canvas.width > 0 && canvas.height > 0;
    if (!preserveCanvas) App.resetWheelZoomLayers?.();
    const renderCanvas = preserveCanvas ? document.createElement("canvas") : canvas;
    const ctx = renderCanvas.getContext("2d");
    let renderedPdfPage = null;
    let renderedViewport = null;

    const cssWidth = Math.max(1, Math.round(visible.w * scale));
    const cssHeight = Math.max(1, Math.round(visible.h * scale));
    const renderWidth = Math.max(1, Math.round(visible.w * renderScale));
    const renderHeight = Math.max(1, Math.round(visible.h * renderScale));

    renderCanvas.width = renderWidth;
    renderCanvas.height = renderHeight;
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;

    App.els.stage.style.width = `${cssWidth}px`;
    App.els.stage.style.height = `${cssHeight}px`;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = App.getCanvasSmoothingQuality?.() || "high";
    ctx.clearRect(0, 0, renderCanvas.width, renderCanvas.height);

    try {
      if (pageInfo.sourceBytes && App.ensureNativePdfProtection) {
        await App.ensureNativePdfProtection(pageInfo);
        if (App.state !== state || token !== state.renderToken) return;
      }
      App.updateNativePdfToolAvailability?.();
      if (pageInfo.blank) {
        await App.waitForPageCanvasImages?.(pageInfo);
        if (App.state !== state || token !== state.renderToken) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        App.drawImagePageBackground?.(ctx, pageInfo, renderScale, visible);
      } else {
        const page = await App.getPdfPageForPageInfo(pageInfo);
        if (App.state !== state || token !== state.renderToken) return;

        const rotation = ((pageInfo.pdfRotation || 0) + (pageInfo.rotation || 0)) % 360;
        const viewport = page.getViewport({ scale: renderScale, rotation });
        const textViewport = page.getViewport({ scale, rotation });
        renderedPdfPage = page;
        renderedViewport = textViewport;
        App.setNativePdfViewport?.(pageInfo, page.getViewport({ scale: 1, rotation }));

        const task = page.render({
          canvasContext: ctx,
          viewport,
          transform: [1, 0, 0, 1, -visible.x * renderScale, -visible.y * renderScale]
        });

        state.renderTask = task;
        await task.promise;

        if (App.state !== state || token !== state.renderToken) return;
      }

      if (preserveCanvas) {
        canvas.width = renderWidth;
        canvas.height = renderHeight;
        const visibleContext = canvas.getContext("2d");
        visibleContext.imageSmoothingEnabled = true;
        visibleContext.imageSmoothingQuality = App.getCanvasSmoothingQuality?.() || "high";
        visibleContext.drawImage(renderCanvas, 0, 0);
        App.resetWheelZoomLayers?.();
      }
    } catch (error) {
      if (error?.name !== "RenderingCancelledException") {
        App.debug("Errore rendering anteprima principale", error);
        if (preserveCanvas) {
          App.showToast?.("Impossibile aggiornare l’anteprima: la pagina precedente resta visibile.", "warning");
        } else {
          ctx.fillStyle = "#fff5f5";
          ctx.fillRect(0, 0, renderCanvas.width, renderCanvas.height);
          ctx.fillStyle = "#d71920";
          ctx.font = "16px sans-serif";
          ctx.fillText("Errore rendering PDF", 20, 40);
        }
      }
      return;
    } finally {
      if (preserveCanvas) {
        renderCanvas.width = 1;
        renderCanvas.height = 1;
      }
      if (App.state === state && token === state.renderToken) {
        state.renderTask = null;
        App.els.stage.classList.remove("is-rendering");
      }
    }

    if (App.state !== state || token !== state.renderToken) return;

    // Place deletion particles in the same frame as the new canvas. Waiting
    // for the text and annotation layers would make the erased pixels flash.
    options.onCanvasReady?.();
    App.renderOverlay();
    if (renderedPdfPage && renderedViewport) {
      await Promise.all([
        App.renderPdfTextLayer?.(pageInfo, renderedPdfPage, renderedViewport, visible, token, state),
        App.renderNativePdfAnnotations?.(pageInfo, renderedPdfPage, renderedViewport, visible, token, state)
      ]);
    } else {
      App.clearPdfTextLayer?.();
      App.clearNativePdfAnnotationsLayer?.();
    }

    if (App.state !== state || token !== state.renderToken) return;

    const nativeInfo = [
      state.currentNativeLinkCount ? `${state.currentNativeLinkCount} link` : "",
      state.currentNativeCommentCount ? `${state.currentNativeCommentCount} comment${state.currentNativeCommentCount === 1 ? "o" : "i"}` : ""
    ].filter(Boolean).join(" · ");
    App.setStatus(state.isLargePdf
      ? `PDF grande: pagina caricata, miniature progressive${nativeInfo ? ` · ${nativeInfo}` : ""}`
      : `${App.pageLabel(state.selectedPageIndex)} di ${state.pages.length}${nativeInfo ? ` · ${nativeInfo}` : ""}`);
    App.updatePageControls();
    App.updateZoomControls();
    App.scheduleVisibleThumbRenders?.();
  };
})(window.PDFStudio);
