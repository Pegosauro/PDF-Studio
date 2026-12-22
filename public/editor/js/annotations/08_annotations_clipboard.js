/* ==========================================================
   annotations/08_annotations_clipboard.js
   Copia, taglia, incolla e duplicazione oggetti
   ========================================================== */

(function (App) {
  const PASTE_OFFSET = 15;

  App.deepClonePlain = function deepClonePlain(value) {
    if (typeof structuredClone === "function") return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  };

  App.cloneAnnotationsForClipboard = function cloneAnnotationsForClipboard(annotations = []) {
    return annotations.map(ann => App.deepClonePlain(ann));
  };

  App.remapClonedAnnotationIds = function remapClonedAnnotationIds(annotations = [], options = {}) {
    const groupMap = new Map();

    return annotations.map(source => {
      const copy = App.deepClonePlain(source);
      copy.id = App.uid();

      if (copy.groupId && !options.preserveGroupId) {
        if (!groupMap.has(copy.groupId)) groupMap.set(copy.groupId, `grp_${App.uid()}`);
        copy.groupId = groupMap.get(copy.groupId);
      }

      if (options.forceGroupId) copy.groupId = options.forceGroupId;

      return copy;
    });
  };

  App.offsetAnnotation = function offsetAnnotation(ann, offset = PASTE_OFFSET) {
    if (!ann || !offset) return ann;

    if (ann.type === "line" || ann.type === "arrow") {
      ann.x1 = Number(ann.x1 || 0) + offset;
      ann.y1 = Number(ann.y1 || 0) + offset;
      ann.x2 = Number(ann.x2 || 0) + offset;
      ann.y2 = Number(ann.y2 || 0) + offset;
      return ann;
    }

    ann.x = Number(ann.x || 0) + offset;
    ann.y = Number(ann.y || 0) + offset;

    if (Array.isArray(ann.rects)) {
      ann.rects = ann.rects.map(rect => ({
        ...rect,
        x: Number(rect.x || 0) + offset,
        y: Number(rect.y || 0) + offset
      }));
    }

    if (Array.isArray(ann.points)) {
      ann.points = ann.points.map(point => ({ ...point }));
    }

    return ann;
  };

  App.cloneAnnotationForPaste = function cloneAnnotationForPaste(ann, offset = PASTE_OFFSET) {
    const copy = App.remapClonedAnnotationIds([ann])[0];
    return App.offsetAnnotation(copy, offset);
  };

  App.copySelectedAnnotation = function copySelectedAnnotation() {
    const selected = App.selectedAnnotations?.() || [];
    if (!selected.length) return false;

    App.state.clipboard = {
      type: "pdfstudio-annotations",
      sourcePageIndex: App.state.selectedPageIndex,
      annotations: App.cloneAnnotationsForClipboard(selected),
      createdAt: Date.now()
    };

    App.setStatus(selected.length > 1 ? `${selected.length} oggetti copiati` : "Oggetto copiato");
    return true;
  };

  App.cutSelectedAnnotation = async function cutSelectedAnnotation() {
    const pageInfo = App.getCurrentPage();
    const selected = App.selectedAnnotations?.() || [];
    if (!pageInfo || !selected.length) return false;

    const cuttable = selected.filter(ann => !App.isAnnotationLocked?.(ann));
    const lockedCount = selected.length - cuttable.length;

    if (!cuttable.length) {
      App.setStatus?.("Oggetti bloccati: sbloccali prima di tagliarli");
      return false;
    }

    App.state.clipboard = {
      type: "pdfstudio-annotations",
      sourcePageIndex: App.state.selectedPageIndex,
      annotations: App.cloneAnnotationsForClipboard(cuttable),
      createdAt: Date.now()
    };

    App.pushHistory?.(cuttable.length > 1 ? "taglio oggetti" : "taglio oggetto");

    const ids = new Set(cuttable.map(ann => ann.id));
    pageInfo.annotations = pageInfo.annotations.filter(ann => !ids.has(ann.id));
    App.clearAnnotationSelection?.(false);
    App.updateInspectorVisibility?.();
    App.markPageDirty?.();
    App.scheduleLocalBackup?.();
    App.renderOverlay?.();
    await App.renderThumbs?.();

    if (lockedCount) App.setStatus?.(`${cuttable.length} oggetti tagliati. ${lockedCount} bloccati ignorati.`);
    else App.setStatus?.(cuttable.length > 1 ? `${cuttable.length} oggetti tagliati` : "Oggetto tagliato");
    return true;
  };

  App.hasInternalClipboardAnnotations = function hasInternalClipboardAnnotations() {
    const clip = App.state.clipboard;
    if (Array.isArray(clip)) return clip.length > 0;
    return clip?.type === "pdfstudio-annotations" && Array.isArray(clip.annotations) && clip.annotations.length > 0;
  };

  App.getInternalClipboardAnnotations = function getInternalClipboardAnnotations() {
    const clip = App.state.clipboard;
    if (Array.isArray(clip)) return clip;
    if (clip?.type === "pdfstudio-annotations") return clip.annotations || [];
    return [];
  };

  App.pasteAnnotation = async function pasteAnnotation() {
    if (App.state.clipboard?.type === "pdfstudio-native") return App.pasteNativePdfSelection();
    const pageInfo = App.getCurrentPage();
    if (!pageInfo || !App.hasInternalClipboardAnnotations?.()) return false;

    const source = App.getInternalClipboardAnnotations();
    if (!source.length) return false;

    const samePage = App.state.clipboard?.sourcePageIndex === App.state.selectedPageIndex;
    const offset = samePage ? PASTE_OFFSET : 0;
    const copies = App.remapClonedAnnotationIds(source, App.state.activeGroupId ? { forceGroupId: App.state.activeGroupId } : {}).map(ann => App.offsetAnnotation(ann, offset));

    App.pushHistory?.(copies.length > 1 ? "incolla oggetti" : "incolla oggetto");

    if (!Array.isArray(pageInfo.annotations)) pageInfo.annotations = [];
    App.adaptDimensions?.(pageInfo,copies);
    pageInfo.annotations.push(...copies);
    App.selectAnnotations?.(copies.map(copy => copy.id));

    App.markPageDirty?.();
    App.scheduleLocalBackup?.();
    App.renderOverlay?.();
    await App.renderThumbs?.();

    App.setStatus?.(copies.length > 1 ? `${copies.length} oggetti incollati` : "Oggetto incollato");
    return true;
  };

  App.duplicateSelectedAnnotation = async function duplicateSelectedAnnotation() {
    const pageInfo = App.getCurrentPage();
    const selected = App.selectedAnnotations?.() || [];
    if (!pageInfo || !selected.length) return false;

    const duplicable = selected.filter(ann => !App.isAnnotationLocked?.(ann));
    const lockedCount = selected.length - duplicable.length;

    if (!duplicable.length) {
      App.setStatus?.("Oggetti bloccati: sbloccali prima di duplicarli");
      return false;
    }

    App.pushHistory?.(duplicable.length > 1 ? "duplica oggetti" : "duplica oggetto");

    const copies = App.remapClonedAnnotationIds(duplicable, App.state.activeGroupId ? { forceGroupId: App.state.activeGroupId } : {}).map(ann => App.offsetAnnotation(ann, PASTE_OFFSET));
    if (!Array.isArray(pageInfo.annotations)) pageInfo.annotations = [];
    App.adaptDimensions?.(pageInfo,copies);
    pageInfo.annotations.push(...copies);
    App.selectAnnotations?.(copies.map(copy => copy.id));

    App.markPageDirty?.();
    App.scheduleLocalBackup?.();
    App.renderOverlay?.();
    await App.renderThumbs?.();

    if (lockedCount) App.setStatus?.(`${copies.length} oggetti duplicati. ${lockedCount} bloccati ignorati.`);
    else App.setStatus?.(copies.length > 1 ? `${copies.length} oggetti duplicati` : "Oggetto duplicato");
    return true;
  };

  App.getClipboardInsertPoint = function getClipboardInsertPoint(pageInfo, w = 200, h = 80) {
    const visible = App.getVisibleRect?.(pageInfo) || { x: 0, y: 0, w: pageInfo?.width || 595, h: pageInfo?.height || 842 };
    return {
      x: Math.max(0, visible.x + (visible.w - w) / 2),
      y: Math.max(0, visible.y + (visible.h - h) / 2)
    };
  };


  App.imageDataUrlToPngDataUrl = function imageDataUrlToPngDataUrl(dataUrl = "") {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth || image.width || 1;
          canvas.height = image.naturalHeight || image.height || 1;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(image, 0, 0);
          resolve(canvas.toDataURL("image/png"));
        } catch (error) {
          reject(error);
        }
      };
      image.onerror = () => reject(new Error("Immagine non convertibile in PNG."));
      image.src = dataUrl;
    });
  };

  App.insertClipboardImageFile = async function insertClipboardImageFile(file) {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo || !file) return false;

    try {
      let src = await App.fileToDataUrl(file);
      let mime = file.type || (src.match(/^data:([^;]+)/)?.[1]) || "image/png";

      if (!/image\/(png|jpe?g|webp)/i.test(mime)) {
        src = await App.imageDataUrlToPngDataUrl(src);
        mime = "image/png";
      }

      const size = await App.getImageDimensions(src);
      const imageData = {
        src,
        mime,
        name: file.name || "immagine da appunti",
        naturalWidth: size.naturalWidth,
        naturalHeight: size.naturalHeight
      };
      const startBox = App.getInitialImageBox?.(pageInfo, { x: 0, y: 0 }, imageData) || { w: 200, h: 120 };
      const point = App.getClipboardInsertPoint(pageInfo, startBox.w, startBox.h);
      const box = App.getInitialImageBox?.(pageInfo, point, imageData) || { ...point, w: startBox.w, h: startBox.h };

      App.pushHistory?.("incolla immagine da appunti");
      const ann = {
        id: App.uid(),
        type: "image",
        ...box,
        src: imageData.src,
        mime: imageData.mime,
        name: imageData.name,
        naturalWidth: imageData.naturalWidth,
        naturalHeight: imageData.naturalHeight,
        opacity: 1,
        keepAspect: true,
        rotation: 0
      };

      if (!Array.isArray(pageInfo.annotations)) pageInfo.annotations = [];
      pageInfo.annotations.push(ann);
      App.selectAnnotations?.([ann.id]);
      App.markPageDirty?.();
      App.scheduleLocalBackup?.();
      App.renderOverlay?.();
      await App.renderThumbs?.();
      App.setStatus?.("Immagine incollata dagli appunti");
      return true;
    } catch (error) {
      App.logDiagnosticWarning?.(error.message || "Immagine da appunti non supportata");
      App.showToast?.("Immagine negli appunti non supportata dal browser", "warning");
      return false;
    }
  };

  App.insertClipboardText = async function insertClipboardText(text) {
    const pageInfo = App.getCurrentPage();
    const cleanText = String(text || "").trim();
    if (!pageInfo || !cleanText) return false;

    const w = 320;
    const h = Math.max(42, Math.min(180, cleanText.split(/\r?\n/).length * 28 + 16));
    const point = App.getClipboardInsertPoint(pageInfo, w, h);

    App.pushHistory?.("incolla testo da appunti");
    const ann = {
      id: App.uid(),
      type: "text",
      x: point.x,
      y: point.y,
      w,
      h,
      text: cleanText,
      fontFamily: App.getDocumentTextFont?.() || App.els.fontFamily?.value || "Helvetica",
      fontSize: Number(App.els.fontSize?.value) || 24,
      color: App.els.textColor?.value || "#111111",
      fontStyle: App.els.fontStyle?.value || "regular",
      align: App.els.textAlign?.value || "left",
      bgEnabled: !!App.els.textBgEnabled?.checked,
      bgFill: App.els.textBgColor?.value || "#ffffff",
      bgOpacity: App.percentToOpacity?.(App.els.textBgOpacity?.value, 1) ?? 1,
      borderEnabled: !!App.els.textBorderEnabled?.checked,
      borderStroke: App.els.textBorderColor?.value || "#d71920",
      borderWidth: Math.max(0, Number(App.els.textBorderWidth?.value) || 0),
      rotation: 0
    };

    App.normalizeTextAnnotationBox?.(ann);
    if (!Array.isArray(pageInfo.annotations)) pageInfo.annotations = [];
    pageInfo.annotations.push(ann);
    App.selectAnnotations?.([ann.id]);
    App.loadAnnotationProps?.(ann);
    App.markPageDirty?.();
    App.scheduleLocalBackup?.();
    App.renderOverlay?.();
    await App.renderThumbs?.();
    App.setStatus?.("Testo incollato dagli appunti");
    return true;
  };

  App.handleExternalPaste = async function handleExternalPaste(event) {
    if (!App.getCurrentPage?.()) return false;

    const data = event.clipboardData;
    if (!data) return false;

    const items = Array.from(data.items || []);
    const imageItem = items.find(item => /^image\//i.test(item.type || ""));

    if (imageItem) {
      const file = imageItem.getAsFile?.();
      if (file) {
        event.preventDefault();
        return await App.insertClipboardImageFile(file);
      }
    }

    const svgText = data.getData?.("image/svg+xml") || "";
    if (svgText && svgText.trim()) {
      const blob = new Blob([svgText], { type: "image/svg+xml" });
      const file = new File([blob], "clipboard.svg", { type: "image/svg+xml" });
      event.preventDefault();
      return await App.insertClipboardImageFile(file);
    }

    const text = data.getData?.("text/plain") || "";
    if (text.trim()) {
      event.preventDefault();
      return await App.insertClipboardText(text);
    }

    App.showToast?.("Appunti non leggibili: il formato potrebbe essere proprietario dell'app di origine.", "warning");
    return false;
  };
})(window.PDFStudio);
