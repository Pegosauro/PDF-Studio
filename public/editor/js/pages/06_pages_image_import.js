/* ==========================================================
   pages/06_pages_image_import.js
   Creazione/inserimento pagine partendo da immagini
   ========================================================== */

(function (App) {
  const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif"];
  const IMAGE_MIME_RE = /^image\/(png|jpe?g|webp|heic|heif)$/i;
  const MAX_IMAGE_PAGE_SIDE = 841.89;
  const MIN_IMAGE_PAGE_SIDE = 72;

  App.isImageFile = function isImageFile(file) {
    if (!file) return false;
    const name = (file.name || "").toLowerCase();
    return IMAGE_MIME_RE.test(file.type || "") || IMAGE_EXTENSIONS.some(ext => name.endsWith(ext));
  };

  App.readImageFileAsDataUrl = function readImageFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error(`Impossibile leggere l'immagine: ${file?.name || "file"}`));
      reader.readAsDataURL(file);
    });
  };

  App.getImageNaturalSize = function getImageNaturalSize(src, name = "immagine") {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve({
        width: image.naturalWidth || image.width || 1,
        height: image.naturalHeight || image.height || 1
      });
      image.onerror = () => reject(new Error(`Formato immagine non supportato dal browser: ${name}`));
      image.src = src;
    });
  };

  App.getImagePageSize = function getImagePageSize(naturalWidth, naturalHeight) {
    const w = Math.max(1, Number(naturalWidth) || 1);
    const h = Math.max(1, Number(naturalHeight) || 1);
    const scale = Math.min(1, MAX_IMAGE_PAGE_SIDE / Math.max(w, h));
    let pageW = Math.max(MIN_IMAGE_PAGE_SIDE, w * scale);
    let pageH = Math.max(MIN_IMAGE_PAGE_SIDE, h * scale);

    return {
      width: Math.round(pageW * 100) / 100,
      height: Math.round(pageH * 100) / 100
    };
  };

  App.createImagePageFromFile = async function createImagePageFromFile(file) {
    const src = await App.readImageFileAsDataUrl(file);
    const natural = await App.getImageNaturalSize(src, file.name);
    const size = App.getImagePageSize(natural.width, natural.height);

    return {
      id: App.uid(),
      sourceName: file.name || "Immagine",
      sourceBytes: null,
      sourcePageIndex: 0,
      width: size.width,
      height: size.height,
      rotation: 0,
      crop: null,
      draftCrop: null,
      annotations: [{
        id: App.uid(),
        type: "image",
        x: 0,
        y: 0,
        w: size.width,
        h: size.height,
        rotation: 0,
        src,
        mime: file.type || (src.match(/^data:([^;]+)/)?.[1]) || "image/png",
        name: file.name || "Immagine",
        naturalWidth: natural.width,
        naturalHeight: natural.height,
        opacity: 1,
        keepAspect: true,
        locked: true,
        pageBackground: true
      }],
      blank: true,
      imagePage: true,
      thumbVersion: 1,
      thumbRenderedVersion: -1
    };
  };



  App.getPageBackgroundImageAnnotation = function getPageBackgroundImageAnnotation(pageInfo) {
    if (!pageInfo?.imagePage || !Array.isArray(pageInfo.annotations)) return null;
    return pageInfo.annotations.find(ann => ann?.type === "image" && ann.pageBackground) || null;
  };

  App.drawImagePageBackground = function drawImagePageBackground(ctx, pageInfo, scale, visible) {
    const bg = App.getPageBackgroundImageAnnotation?.(pageInfo);
    if (!bg || !App.drawCanvasImage) return;
    ctx.save();
    App.drawCanvasImage(ctx, bg, scale, visible);
    ctx.restore();
  };

  App.loadImageFilesAsPages = async function loadImageFilesAsPages(files, replace = false, insertIndex = null) {
    const imageFiles = [...(files || [])].filter(App.isImageFile);

    if (!imageFiles.length) return 0;

    App.resetPdfSearch?.({ close: true, clearQuery: true, clearCache: !!replace });

    if (replace) {
      const previousPages = [...App.state.pages];
      await App.clearLocalBackup?.(false);
      App.clearPdfCacheForPages?.(previousPages);
      App.state.pages = [];
      App.state.selectedPageIndex = -1;
      App.state.selectedAnnId = null;
      App.state.selectedAnnIds = [];
      App.state.firstPoint = null;
      App.state.history = [];
      App.state.redoStack = [];
      App.state.thumbMap.clear();
      App.els.thumbs.innerHTML = "";
      App.updateUndoButton?.();
    } else {
      App.pushHistory?.("aggiunta pagine da immagini");
    }

    App.setStatus?.("Creazione pagine da immagini...");

    const loadedPages = [];
    const unsupported = [];

    for (const file of imageFiles) {
      try {
        loadedPages.push(await App.createImagePageFromFile(file));
      } catch (error) {
        unsupported.push(file.name || "immagine");
        App.logDiagnosticWarning?.(`${error.message || "Immagine non caricata"}`);
      }
    }

    if (loadedPages.length) {
      const targetIndex = replace
        ? 0
        : Number.isInteger(insertIndex)
          ? App.clamp(insertIndex, 0, App.state.pages.length)
          : App.state.pages.length;

      if (replace) App.state.pages = loadedPages;
      else App.state.pages.splice(targetIndex, 0, ...loadedPages);

      App.setSinglePageSelection(targetIndex);
      App.state.fitZoom = App.getFitZoom?.() || App.state.fitZoom;
      App.state.zoom = App.state.fitZoom;
      await App.refreshAll?.();
      App.updateLargePdfMode?.();
      App.markOutlineDirty?.();
      if (App.state.sidebarMode === "outline") await App.renderPdfOutline?.();
      App.scheduleLocalBackup?.();
    }

    App.state.pendingPdfInsertIndex = null;

    if (unsupported.length) {
      App.showToast?.(`Immagini non supportate: ${unsupported.join(", ")}`, "warning");
    }

    if (loadedPages.length) {
      App.setStatus?.(loadedPages.length === 1 ? "1 pagina creata da immagine" : `${loadedPages.length} pagine create da immagini`);
      if (replace) App.markDocumentClean?.("immagini aperte");
    }

    return loadedPages.length;
  };
})(window.PDFStudio);
