/* ==========================================================
   annotations/04_annotations_tools.js
   Strumenti e inserimento oggetti
   ========================================================== */

(function (App) {
  App.setDocumentTextFont = function setDocumentTextFont(value) {
    if (!App.state) return "Helvetica";
    const font = App.getFontDefinition?.(value || App.getSetting?.("baseTextFont"))?.value || "Helvetica";
    App.state.defaultTextFont = font;
    App.syncDocumentTextFontSettingUi?.();
    return font;
  };

  App.applyDocumentTextFontToInspector = function applyDocumentTextFontToInspector() {
    if (!App.els?.fontFamily) return;
    const font = App.setDocumentTextFont?.(App.state?.defaultTextFont || App.getSetting?.("baseTextFont")) || "Helvetica";
    App.els.fontFamily.value = font;
    App.syncFontPickerFromSelect?.(App.els.fontFamily);
  };

  App.setTool = function setTool(tool) {
    if (tool === "pdf-object" && App.isNativePdfProtected?.(App.getCurrentPage?.())) tool = "select";
    if (tool && tool !== "select") {
      App.state.lastUsedTool = tool;
    }
    App.state.calibrating = false;
    if (tool === "measure") App.prepareMeasureSnap?.(App.getCurrentPage?.());
    const badge = document.getElementById?.("measureSnapBadge");
    if (badge) badge.hidden = true;
    App.state.quickMeasure = null;
    App.state.tool = tool;
    if (tool === "line" || tool === "arrow") App.setLineToolMarkerDefaults?.(tool);
    if (App.els?.stage) {
      App.els.stage.dataset.tool = tool || "select";
      App.els.stage.classList.toggle("freehand-cursor", tool === "freehand");
    }
    if (App.els?.stageWrap) {
      App.els.stageWrap.dataset.tool = tool || "select";
    }
    App.state.firstPoint = null;
    App.clearLivePreview?.();
    App.clearTextInsertPreview?.();
    App.clearImageInsertPreview?.();
    App.clearPendingLibraryPlacement?.({ render: false, silent: true });
    App.state.selectedAnnId = null;
    App.state.selectedAnnIds = [];
    if (tool === "text") App.applyDocumentTextFontToInspector?.();
    if (tool !== "pdf-object") {
      App.state.selectedNativePdfObjectId = null;
      App.state.selectedNativePdfObjectIds = [];
    }
    App.updateTextLayerMode?.();

    document.querySelectorAll("[data-tool]").forEach(button => {
      button.classList.toggle("active", button.dataset.tool === tool);
    });

    const info = App.getToolDisplayInfo?.(tool) || { title: tool, hint: "" };
    App.updateToolInspectorTitle?.(tool);
    App.setStatus?.(info.title || `Strumento ${tool}`);

    App.renderOverlay();
    App.renderCropBox();
    App.updateInspectorVisibility?.();
  };

  App.activateLastUsedTool = function activateLastUsedTool() {
    const tool = App.state.lastUsedTool || "text";
    if (tool === "pdf-object") {
      App.activateNativePdfObjectTool?.();
      return;
    }
    App.setTool?.(tool);
    if (tool === "image" && !App.state.pendingImageData) {
      App.els.imageInput?.click();
    }
  };

  App.switchToSelectKeepSelection = function switchToSelectKeepSelection(options = {}) {
    if (!options.force && App.getSetting?.("keepToolActive") && App.state.tool !== "select") {
      App.state.firstPoint = null;
      App.clearLivePreview?.();
      App.clearTextInsertPreview?.();
      App.clearImageInsertPreview?.();
      App.renderOverlay?.();
      return;
    }
    App.state.tool = "select";
    const badge = document.getElementById?.("measureSnapBadge");
    if (badge) badge.hidden = true;
    if (App.els?.stage) {
      App.els.stage.dataset.tool = "select";
      App.els.stage.classList.remove("freehand-cursor");
    }
    if (App.els?.stageWrap) {
      App.els.stageWrap.dataset.tool = "select";
    }
    App.state.firstPoint = null;
    App.state.selectedNativePdfObjectId = null;
    App.state.selectedNativePdfObjectIds = [];
    App.clearLivePreview?.();
    App.clearTextInsertPreview?.();
    App.clearImageInsertPreview?.();
    App.updateTextLayerMode?.();

    document.querySelectorAll("[data-tool]").forEach(button => {
      button.classList.toggle("active", button.dataset.tool === "select");
    });

    App.updateToolInspectorTitle?.("select");
    App.renderCropBox();
    App.updateInspectorVisibility?.();
  };

  App.insertAt = async function insertAt(point, event = null) {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo) return;

    if (App.state.tool === "measure") return App.insertMeasurement(pageInfo, point, event);
    if (App.state.tool === "text") {
      await App.insertTextAt(pageInfo, point);
      return;
    }

    if (App.state.tool === "image") {
      await App.insertImageAt(pageInfo, point);
      return;
    }

    if (App.state.tool === "comment") {
      await App.insertCommentAt?.(pageInfo, point);
      return;
    }

    if (["rect", "ellipse", "line", "arrow"].includes(App.state.tool)) {
      await App.insertShapeAt(pageInfo, point, event);
    }
  };

  App.fileToDataUrl = function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("Impossibile leggere il file immagine."));
      reader.readAsDataURL(file);
    });
  };

  App.getImageDimensions = function getImageDimensions(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve({
        naturalWidth: image.naturalWidth || image.width || 1,
        naturalHeight: image.naturalHeight || image.height || 1
      });
      image.onerror = () => reject(new Error("Immagine non valida o non supportata."));
      image.src = src;
    });
  };

  App.prepareImageInsertion = async function prepareImageInsertion(file) {
    if (!file || !/^image\/(png|jpeg|webp)$/i.test(file.type || "")) {
      App.showToast?.("Formato immagine non supportato. Usa PNG, JPG o WEBP.", "warning");
      return false;
    }

    try {
      const src = await App.fileToDataUrl(file);
      const size = await App.getImageDimensions(src);

      App.state.pendingImageData = {
        src,
        mime: file.type || "image/png",
        name: file.name || "immagine",
        naturalWidth: size.naturalWidth,
        naturalHeight: size.naturalHeight
      };

      App.setTool("image");
      App.setStatus?.("Immagine pronta. Clicca sulla pagina per inserirla.");
      App.showToast?.("Clicca sulla pagina per inserire l'immagine", "info");
      return true;
    } catch (error) {
      App.logDiagnosticError?.("Errore lettura immagine", error);
      App.showToast?.(error.message || "Errore lettura immagine", "error");
      return false;
    }
  };

  App.getInitialImageBox = function getInitialImageBox(pageInfo, point, imageData) {
    const visible = App.getVisibleRect?.(pageInfo) || { w: pageInfo.width, h: pageInfo.height };
    const maxW = Math.max(80, visible.w * 0.32);
    const maxH = Math.max(80, visible.h * 0.32);
    const ratio = Math.max(0.01, (imageData.naturalWidth || 1) / (imageData.naturalHeight || 1));

    let w = Math.min(imageData.naturalWidth || maxW, maxW);
    let h = w / ratio;

    if (h > maxH) {
      h = maxH;
      w = h * ratio;
    }

    return {
      x: Math.max(0, point.x),
      y: Math.max(0, point.y),
      w: Math.max(20, w),
      h: Math.max(20, h)
    };
  };

  App.insertImageAt = async function insertImageAt(pageInfo, point) {
    if (!App.state.pendingImageData) {
      App.els.imageInput?.click();
      App.setStatus?.("Scegli un'immagine PNG, JPG o WEBP.");
      return;
    }

    App.pushHistory("inserimento immagine");

    const imageData = App.state.pendingImageData;
    const box = App.getInitialImageBox(pageInfo, point, imageData);
    const ann = {
      id: App.uid(),
      type: "image",
      ...box,
      src: imageData.src,
      mime: imageData.mime,
      name: imageData.name,
      naturalWidth: imageData.naturalWidth,
      naturalHeight: imageData.naturalHeight,
      opacity: App.percentToOpacity?.(App.els.imageOpacity?.value, 1) ?? 1,
      keepAspect: App.els.imageKeepAspect?.checked !== false,
      rotation: 0
    };

    if (App.state.activeGroupId) ann.groupId = App.state.activeGroupId;
    pageInfo.annotations.push(ann);
    App.state.selectedAnnId = ann.id;
    App.state.selectedAnnIds = [ann.id];
    App.state.pendingImageData = null;
    App.markPageDirty();
    App.clearTextInsertPreview?.();
    App.clearImageInsertPreview?.();

    App.switchToSelectKeepSelection();
    App.loadAnnotationProps?.(ann);
    App.renderOverlay();
    await App.renderThumbs();

    App.setStatus("Immagine inserita. Strumento tornato su Seleziona / Sposta");
  };



  App.insertTextAt = async function insertTextAt(pageInfo, point) {
    App.pushHistory("inserimento testo");

    const ann = {
      id: App.uid(),
      type: "text",
      x: point.x,
      y: point.y,
      w: 260,
      h: 0,
      text: App.els.textValue.value || "Testo",
      fontFamily: App.getDocumentTextFont?.() || App.els.fontFamily.value,
      fontSize: Number(App.els.fontSize.value) || 24,
      color: App.els.textColor.value,
      fontStyle: App.getInspectorTextStyleValue?.() || App.els.fontStyle.value,
      align: App.els.textAlign.value,
      bgEnabled: !!App.els.textBgEnabled?.checked,
      bgFill: App.els.textBgColor?.value || "#ffffff",
      bgOpacity: App.percentToOpacity?.(App.els.textBgOpacity?.value, 1) ?? 1,
      borderEnabled: !!App.els.textBorderEnabled?.checked,
      borderStroke: App.els.textBorderColor?.value || "#d71920",
      borderWidth: Math.max(0, Number(App.els.textBorderWidth?.value) || 0)
    };

    App.normalizeTextAnnotationBox?.(ann);
    App.applyTextCalloutProps?.(ann);
    if (App.state.activeGroupId) ann.groupId = App.state.activeGroupId;

    pageInfo.annotations.push(ann);
    App.state.selectedAnnId = ann.id;
    App.state.selectedAnnIds = [ann.id];
    App.markPageDirty();

    App.switchToSelectKeepSelection();
    App.renderOverlay();
    App.activateTextEdit(App.els.overlay.querySelector(`[data-id="${ann.id}"]`), ann.id, { selectAll: true });
    await App.renderThumbs();
    App.setStatus("Testo inserito. Strumento tornato su Seleziona / Sposta");
  };

  App.insertShapeAt = async function insertShapeAt(pageInfo, point, event = null) {
    if (!App.state.firstPoint) {
      App.state.firstPoint = point;
      App.state.livePreviewPoint = point;
      App.renderOverlay();
      App.setStatus("Primo punto inserito. Muovi il mouse per l'anteprima, poi clicca il punto finale.");
      return;
    }

    App.pushHistory("inserimento forma");

    const p1 = App.state.firstPoint;
    const p2 = App.applyShapeConstraint(App.state.tool, p1, point, !!event?.shiftKey);
    let ann;

    if (App.state.tool === "line" || App.state.tool === "arrow") {
      ann = App.createLineAnnotation(p1, p2);
    } else {
      ann = App.createAreaAnnotation(p1, p2);
    }

    if (App.state.activeGroupId) ann.groupId = App.state.activeGroupId;
    pageInfo.annotations.push(ann);
    App.state.selectedAnnId = ann.id;
    App.state.selectedAnnIds = [ann.id];
    App.state.firstPoint = null;
    App.clearLivePreview?.();
    App.markPageDirty();

    App.switchToSelectKeepSelection();
    App.renderOverlay();
    await App.renderThumbs();

    App.setStatus(ann.type === "line" || ann.type === "arrow"
      ? "Linea/Freccia inserita. Strumento tornato su Seleziona / Sposta"
      : "Forma inserita. Strumento tornato su Seleziona / Sposta");
  };

  App.createLineAnnotation = function createLineAnnotation(p1, p2) {
    const stroke = App.els.lineStroke?.value || App.els.shapeStroke.value;
    const ann = {
      id: App.uid(),
      type: App.state.tool,
      x1: p1.x,
      y1: p1.y,
      x2: p2.x,
      y2: p2.y,
      stroke,
      fill: stroke,
      strokeWidth: Number(App.els.lineWidth?.value || App.els.shapeWidth.value) || 3,
      strokeStyle: App.els.lineStrokeStyle?.value || "solid",
      markerScale: App.getLineMarkerScale({ markerScale: Number(App.els.lineMarkerSize?.value || 100) / 100 }),
      startMarker: App.els.lineStartMarker?.value || "none",
      endMarker: App.els.lineEndMarker?.value || (App.state.tool === "arrow" ? "arrow-filled" : "none"),
      lineOpacity: App.getLineOpacityFromInspector?.(1) ?? 1,
      opacity: 0
    };
    App.normalizeLineAnnotation?.(ann);
    App.updateLineAnnotationTypeFromMarkers?.(ann);
    return ann;
  };

  App.createAreaAnnotation = function createAreaAnnotation(p1, p2) {
    return {
      id: App.uid(),
      type: App.state.tool,
      ...App.normalizeRect(p1.x, p1.y, p2.x, p2.y),
      stroke: App.els.shapeStroke.value,
      fill: App.els.shapeFill.value,
      strokeWidth: Number(App.els.shapeWidth.value) || 3,
      strokeStyle: App.els.shapeStrokeStyle?.value || "solid",
      fillStyle: App.els.shapeFillStyle?.value || "solid",
      hatchStyle: App.els.shapeHatchStyle?.value || "precise",
      opacity: App.percentToOpacity?.(App.els.shapeOpacity.value, 0) ?? 0,
      rotation: 0
    };
  };
})(window.PDFStudio);
