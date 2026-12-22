/* ==========================================================
   project/01_project_file.js
   Salvataggio e apertura progetto .pdfstudio
   ========================================================== */

(function (App) {
  const PROJECT_FORMAT = "pdfstudio-project";
  const PROJECT_VERSION = 1;
  const PROJECT_JSON = "project.json";
  const SOURCES_DIR = "sources";
  const IMAGES_DIR = "images";

  App.getProjectZip = function getProjectZip() {
    const JSZipRef = window.JSZip || App.libs?.JSZip;
    if (!JSZipRef) {
      throw new Error("JSZip non caricato: impossibile salvare o aprire file .pdfstudio.");
    }
    return JSZipRef;
  };

  App.dataUrlToUint8Array = function dataUrlToUint8Array(dataUrl = "") {
    const match = String(dataUrl).match(/^data:([^;,]+)?(;base64)?,(.*)$/);
    if (!match) return new Uint8Array();

    const isBase64 = !!match[2];
    const payload = match[3] || "";
    const binary = isBase64 ? atob(payload) : decodeURIComponent(payload);
    const bytes = new Uint8Array(binary.length);

    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    return {
      bytes,
      mime: match[1] || "application/octet-stream"
    };
  };

  App.uint8ArrayToDataUrl = function uint8ArrayToDataUrl(bytes, mime = "application/octet-stream") {
    let binary = "";
    const chunkSize = 0x8000;

    for (let i = 0; i < bytes.length; i += chunkSize) {
      const chunk = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...chunk);
    }

    return `data:${mime};base64,${btoa(binary)}`;
  };

  App.getImageProjectExtension = function getImageProjectExtension(mime = "") {
    if (/jpe?g/i.test(mime)) return "jpg";
    if (/webp/i.test(mime)) return "webp";
    return "png";
  };

  App.getProjectImageMimeFromPath = function getProjectImageMimeFromPath(path = "", fallback = "image/png") {
    const name = String(path || "").toLowerCase();
    if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
    if (name.endsWith(".webp")) return "image/webp";
    if (name.endsWith(".png")) return "image/png";
    return fallback || "image/png";
  };

  App.collectProjectImageRefs = function collectProjectImageRefs(project) {
    const refs = new Map();

    for (const page of project?.pages || []) {
      for (const annotation of page?.annotations || []) {
        if (annotation?.type === "image" && annotation.imageRef && !refs.has(annotation.imageRef)) {
          refs.set(annotation.imageRef, annotation.mime || "image/png");
        }
      }
    }

    return refs;
  };


  App.isProjectFile = function isProjectFile(file) {
    return !!file && String(file.name || "").toLowerCase().endsWith(".pdfstudio");
  };

  App.sanitizeProjectFilename = function sanitizeProjectFilename(name = "progetto") {
    return String(name || "progetto")
      .replace(/\.[^.]+$/i, "")
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, " ")
      .trim() || "progetto";
  };

  App.getSuggestedProjectFilename = function getSuggestedProjectFilename() {
    const sourceNames = [...new Set(
      App.state.pages
        .filter(page => !page.blank && page.sourceName)
        .map(page => page.sourceName)
    )];

    if (sourceNames.length === 1) {
      return `${App.sanitizeProjectFilename(sourceNames[0])}.pdfstudio`;
    }

    if (sourceNames.length > 1) {
      return "PDF Studio progetto combinato.pdfstudio";
    }

    return "PDF Studio progetto.pdfstudio";
  };

  App.cloneProjectAnnotation = function cloneProjectAnnotation(annotation) {
    return App.cloneAnnotation ? App.cloneAnnotation(annotation) : {
      ...annotation,
      rects: Array.isArray(annotation?.rects) ? annotation.rects.map(rect => ({ ...rect })) : annotation?.rects,
      bboxPdf: annotation?.bboxPdf ? { ...annotation.bboxPdf } : annotation?.bboxPdf,
      ctm: Array.isArray(annotation?.ctm) ? [...annotation.ctm] : annotation?.ctm,
      transformPdf: Array.isArray(annotation?.transformPdf) ? [...annotation.transformPdf] : annotation?.transformPdf
    };
  };

  App.ensureProjectFileExtension = function ensureProjectFileExtension(filename = "") {
    const cleanName = App.sanitizeProjectFilename(filename || "PDF Studio progetto");
    return cleanName.toLowerCase().endsWith(".pdfstudio") ? cleanName : `${cleanName}.pdfstudio`;
  };

  App.downloadProjectBlobFallback = function downloadProjectBlobFallback(blob, filename) {
    const link = document.createElement("a");
    const objectUrl = URL.createObjectURL(blob);

    link.href = objectUrl;
    link.download = App.ensureProjectFileExtension(filename || App.getSuggestedProjectFilename());
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  App.createProjectSaveTarget = async function createProjectSaveTarget(suggestedName) {
    const filename = App.ensureProjectFileExtension(suggestedName || App.getSuggestedProjectFilename());

    if (typeof window.showSaveFilePicker !== "function") {
      return {
        mode: "download",
        filename,
        fallback: true
      };
    }

    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{
          description: "Progetto PDF Studio",
          accept: {
            "application/octet-stream": [".pdfstudio"]
          }
        }],
        excludeAcceptAllOption: false
      });

      return {
        mode: "picker",
        handle,
        filename: handle.name || filename,
        fallback: false
      };
    } catch (error) {
      if (error?.name === "AbortError") {
        return {
          mode: "cancelled",
          filename,
          fallback: false
        };
      }

      App.logDiagnosticError?.("Errore apertura dialog salvataggio progetto, uso fallback download", error);
      return {
        mode: "download",
        filename,
        fallback: true,
        error
      };
    }
  };

  App.writeProjectBlobToTarget = async function writeProjectBlobToTarget(blob, target) {
    if (target?.mode === "picker" && target.handle) {
      const writable = await target.handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return target;
    }

    App.downloadProjectBlobFallback(blob, target?.filename || App.getSuggestedProjectFilename());
    return {
      ...(target || {}),
      mode: "download",
      fallback: true
    };
  };

  App.restoreProjectAnnotation = function restoreProjectAnnotation(annotation, imageMap = new Map()) {
    const cloned = App.cloneProjectAnnotation(annotation);

    if (cloned?.type === "image") {
      if (!cloned.src && cloned.imageRef && imageMap?.has?.(cloned.imageRef)) {
        cloned.src = imageMap.get(cloned.imageRef);
      }

      if (!cloned.mime && cloned.src) {
        cloned.mime = cloned.src.match(/^data:([^;]+)/)?.[1] || "image/png";
      }
    }

    if (cloned?.type === "line" || cloned?.type === "arrow") {
      App.normalizeLineAnnotation?.(cloned);
      App.updateLineAnnotationTypeFromMarkers?.(cloned);
    }

    return cloned;
  };

  App.isProjectImagePage = function isProjectImagePage(page, annotations = null) {
    const list = Array.isArray(annotations) ? annotations : (page?.annotations || []);
    return !!page?.imagePage || list.some(ann => ann?.type === "image" && ann?.pageBackground);
  };

  App.buildProjectPackage = function buildProjectPackage() {
    App.normalizeAppState?.({ silent: true });
    const sourceMap = new Map();
    const sources = [];
    const imageMap = new Map();
    const images = [];

    const getSourceRef = page => {
      if (page.blank || !page.sourceBytes) return null;

      if (!sourceMap.has(page.sourceBytes)) {
        const id = `src_${sources.length}`;
        const filename = `${id}.pdf`;
        sourceMap.set(page.sourceBytes, id);
        sources.push({
          id,
          name: page.sourceName || filename,
          path: `${SOURCES_DIR}/${filename}`,
          byteLength: page.sourceBytes.byteLength || page.sourceBytes.length || 0,
          bytes: page.sourceBytes
        });
      }

      return sourceMap.get(page.sourceBytes);
    };

    const getImageRef = annotation => {
      if (!annotation || annotation.type !== "image" || !annotation.src) return null;

      if (!imageMap.has(annotation.src)) {
        const data = App.dataUrlToUint8Array(annotation.src);
        const id = `img_${images.length}`;
        const mime = annotation.mime || data.mime || "image/png";
        const filename = `${id}.${App.getImageProjectExtension(mime)}`;

        imageMap.set(annotation.src, id);
        images.push({
          id,
          name: annotation.name || filename,
          mime,
          path: `${IMAGES_DIR}/${filename}`,
          byteLength: data.bytes.byteLength || data.bytes.length || 0,
          bytes: data.bytes
        });
      }

      return imageMap.get(annotation.src);
    };

    const clonePageAnnotation = annotation => {
      const cloned = App.cloneProjectAnnotation(annotation);

      if (cloned?.type === "image") {
        const imageRef = getImageRef(annotation);
        delete cloned.src;
        cloned.imageRef = imageRef;
      }

      return cloned;
    };

    const pages = App.state.pages.map(page => ({
      id: page.id || App.uid(),
      sourceRef: getSourceRef(page),
      pageSourceKey: page.sourceId || null,
      sourceName: page.sourceName || null,
      sourcePageIndex: page.sourcePageIndex || 0,
      width: page.width,
      height: page.height,
      pdfRotation: page.pdfRotation || 0,
      rotation: page.rotation || 0,
      measureScale: page.measureScale,
      crop: page.crop ? { ...page.crop } : null,
      draftCrop: null,
      annotations: (page.annotations || []).map(clonePageAnnotation),
      nativePdfObjects: Array.isArray(page.nativePdfObjects)
        ? page.nativePdfObjects.map(App.cloneProjectAnnotation)
        : [],
      nativePdfCommentEdits: App.cloneProjectAnnotation(page.nativePdfCommentEdits || {}),
      nativePdfObjectsAnalyzed: !!page.nativePdfObjectsAnalyzed,
      nativePdfObjectsAnalysisVersion: Number(page.nativePdfObjectsAnalysisVersion || 0),
      nativePdfObjectWarnings: Array.isArray(page.nativePdfObjectWarnings) ? [...page.nativePdfObjectWarnings] : [],
      nativePdfObjectsTruncated: !!page.nativePdfObjectsTruncated,
      blank: !!page.blank,
      imagePage: !!page.imagePage,
      thumbVersion: 1,
      thumbRenderedVersion: -1
    }));

    const project = {
      app: "PDF Studio",
      format: PROJECT_FORMAT,
      formatVersion: PROJECT_VERSION,
      appVersion: "3.19.0",
      createdAt: new Date().toISOString(),
      savedAt: new Date().toISOString(),
      selectedPageIndex: App.state.selectedPageIndex,
      selectedAnnIds: [...(App.state.selectedAnnIds || [])],
      selectedPageIndexes: [...(App.state.selectedPageIndexes || [])],
      lastPageSelectionIndex: App.state.lastPageSelectionIndex ?? -1,
      sidebarMode: App.state.sidebarMode || "thumbs",
      outlineOpenState: { ...(App.state.outlineOpenState || {}) },
      bookmarkTree: App.cloneBookmarkTree ? App.cloneBookmarkTree(App.state.bookmarkTree || []) : [],
      customBookmarks: (App.state.customBookmarks || []).map(bookmark => ({ ...bookmark })),
      library: App.getLibraryExportData ? App.getLibraryExportData().library : (App.deepClonePlain?.(App.state.library) || null),
      settings: {
        zoom: App.state.zoom || 1,
        fitZoom: App.state.fitZoom || 1,
        defaultTextFont: App.state.defaultTextFont || App.getBaseTextFont?.() || "Helvetica"
      },
      sources: sources.map(({ bytes, ...source }) => source),
      images: images.map(({ bytes, ...image }) => image),
      pages
    };

    return { project, sources, images };
  };

  App.saveProjectFile = async function saveProjectFile() {
    App.finishActiveTextEdit?.();
    if (!App.state.pages.length) {
      App.setStatus?.("Nessun progetto da salvare");
      App.showToast?.("Carica almeno un PDF o crea una pagina vuota prima di salvare il progetto.", "warning");
      return false;
    }

    if (App.state.isSavingProject) return false;
    const savingState = App.state;
    savingState.isSavingProject = true;

    try {
      const suggestedFilename = App.getSuggestedProjectFilename();
      App.setStatus?.("Scelta posizione e nome progetto...");
      const saveTarget = await App.createProjectSaveTarget(suggestedFilename);

      if (saveTarget?.mode === "cancelled") {
        App.setStatus?.("Salvataggio progetto annullato");
        App.showToast?.("Salvataggio annullato", "warning");
        return false;
      }

      const JSZipRef = App.getProjectZip();
      const zip = new JSZipRef();
      const { project, sources, images } = App.buildProjectPackage();

      App.setStatus?.("Preparazione progetto .pdfstudio...");

      zip.file(PROJECT_JSON, JSON.stringify(project, null, 2));
      for (const source of sources) {
        zip.file(source.path, source.bytes);
      }

      for (const image of images) {
        zip.file(image.path, image.bytes);
      }

      const blob = await zip.generateAsync({
        type: "blob",
        compression: "DEFLATE",
        compressionOptions: { level: 6 }
      });

      const saveResult = await App.writeProjectBlobToTarget(blob, saveTarget);

      if (saveResult?.fallback) {
        App.setStatus?.("Progetto .pdfstudio scaricato");
        App.showToast?.("Il browser non consente la scelta diretta della cartella: progetto scaricato nella cartella download.", "warning");
      } else {
        App.setStatus?.(`Progetto .pdfstudio salvato: ${saveResult.filename}`);
        App.showToast?.("Progetto salvato", "info");
      }

      App.detachPdfTarget?.();
      App.updateActiveDocumentName?.(saveResult?.filename || suggestedFilename, "project");
      App.markDocumentClean?.("salvataggio progetto");
      App.logDiagnosticInfo?.(`Progetto salvato: ${saveResult?.filename || App.getSuggestedProjectFilename()}, ${project.pages.length} pagine, ${project.sources.length} sorgenti, ${project.images?.length || 0} immagini`);
      return true;
    } catch (error) {
      App.logDiagnosticError?.("Errore salvataggio progetto", error);
      App.setStatus?.("Errore salvataggio progetto");
      App.showToast?.(error.message || "Errore salvataggio progetto", "error");
      return false;
    } finally {
      savingState.isSavingProject = false;
    }
  };

  App.validateProjectData = function validateProjectData(project) {
    if (!project || typeof project !== "object") {
      throw new Error("Formato progetto non valido.");
    }

    if (project.format !== PROJECT_FORMAT) {
      throw new Error("Il file selezionato non è un progetto PDF Studio valido.");
    }

    if (!Array.isArray(project.pages)) {
      throw new Error("Progetto non valido: elenco pagine mancante.");
    }

    if (Number(project.formatVersion || 0) > PROJECT_VERSION) {
      throw new Error(`Versione progetto non supportata: ${project.formatVersion}.`);
    }
  };

  App.readProjectFile = async function readProjectFile(file) {
    const JSZipRef = App.getProjectZip();
    const zip = await JSZipRef.loadAsync(file);
    const projectEntry = zip.file(PROJECT_JSON);

    if (!projectEntry) {
      throw new Error("project.json non trovato nel file .pdfstudio.");
    }

    const project = JSON.parse(await projectEntry.async("string"));
    App.validateProjectData(project);

    const sourceMap = new Map();
    const imageMap = new Map();

    for (const source of project.sources || []) {
      const entry = zip.file(source.path);
      if (!entry) {
        throw new Error(`Sorgente PDF mancante nel progetto: ${source.path}`);
      }
      sourceMap.set(source.id, new Uint8Array(await entry.async("uint8array")));
    }

    for (const image of project.images || []) {
      const entry = zip.file(image.path);
      if (!entry) {
        throw new Error(`Immagine mancante nel progetto: ${image.path}`);
      }

      const bytes = new Uint8Array(await entry.async("uint8array"));
      imageMap.set(image.id, App.uint8ArrayToDataUrl(bytes, image.mime || "image/png"));
    }

    const requiredImageRefs = App.collectProjectImageRefs(project);
    const legacyExtensions = ["png", "jpg", "jpeg", "webp"];

    for (const [imageRef, fallbackMime] of requiredImageRefs) {
      if (imageMap.has(imageRef)) continue;

      let legacyEntry = null;
      let legacyPath = "";

      for (const extension of legacyExtensions) {
        const candidatePath = `${IMAGES_DIR}/${imageRef}.${extension}`;
        const candidateEntry = zip.file(candidatePath);
        if (candidateEntry) {
          legacyEntry = candidateEntry;
          legacyPath = candidatePath;
          break;
        }
      }

      if (legacyEntry) {
        const bytes = new Uint8Array(await legacyEntry.async("uint8array"));
        imageMap.set(imageRef, App.uint8ArrayToDataUrl(bytes, App.getProjectImageMimeFromPath(legacyPath, fallbackMime)));
      }
    }

    return { project, sourceMap, imageMap };
  };

  App.resetProjectWorkspace = async function resetProjectWorkspace() {
    clearTimeout(App.localBackup?.timer);
    App.localBackup.suspended = true;

    const previousPages = [...App.state.pages];
    await App.clearLocalBackup?.(false);
    App.clearPdfCacheForPages?.(previousPages);
    App.resetPdfSearch?.({ close: true, clearQuery: true, clearCache: true });
    App.state.pages = [];
    App.state.selectedPageIndex = -1;
    App.state.selectedAnnId = null;
    App.state.selectedAnnIds = [];
    App.state.selectedNativePdfObjectId = null;
    App.state.selectedNativePdfObjectIds = [];
    App.state.selectedPageIndexes = [];
    App.state.lastPageSelectionIndex = -1;
    App.state.firstPoint = null;
    App.state.livePreviewPoint = null;
    App.state.pendingImageData = null;
    App.state.selectionBox = null;
    App.state.history = [];
    App.state.redoStack = [];
    App.state.thumbMap.clear();
    App.els.thumbs.innerHTML = "";
    App.state.outlineDirty = true;
    App.state.outlineOpenState = {};
    App.state.bookmarkTree = [];
    App.state.customBookmarks = [];
    App.updateUndoButton?.();
    App.markDocumentClean?.("workspace vuoto");
  };

  App.restoreProjectState = async function restoreProjectState(project, sourceMap, imageMap = new Map()) {
    App.setStatus?.("Ricostruzione progetto...");

    App.state.pages = project.pages.map(page => {
      const annotations = (page.annotations || []).map(annotation => App.restoreProjectAnnotation(annotation, imageMap));
      const imagePage = App.isProjectImagePage(page, annotations);
      const sourceBytes = (page.blank || imagePage) ? null : sourceMap.get(page.sourceRef);

      return {
        id: page.id || App.uid(),
        sourceId: page.pageSourceKey || page.sourceRef || App.uid(),
        sourceName: page.sourceName || (imagePage ? "Immagine" : "PDF"),
        sourceBytes,
        sourcePageIndex: page.sourcePageIndex || 0,
        width: page.width,
        height: page.height,
        pdfRotation: page.pdfRotation || 0,
        rotation: page.rotation || 0,
        measureScale: page.measureScale,
        crop: page.crop ? { ...page.crop } : null,
        draftCrop: null,
        annotations,
        nativePdfObjects: Array.isArray(page.nativePdfObjects)
          ? page.nativePdfObjects.map(App.cloneProjectAnnotation)
          : [],
        nativePdfCommentEdits: App.cloneProjectAnnotation(page.nativePdfCommentEdits || {}),
        nativePdfObjectsAnalyzed: !!page.nativePdfObjectsAnalyzed,
        nativePdfObjectsAnalysisVersion: Number(page.nativePdfObjectsAnalysisVersion || 0),
        nativePdfObjectWarnings: Array.isArray(page.nativePdfObjectWarnings) ? [...page.nativePdfObjectWarnings] : [],
        nativePdfObjectsTruncated: !!page.nativePdfObjectsTruncated,
        blank: !!page.blank || imagePage,
        imagePage,
        thumbVersion: 1,
        thumbRenderedVersion: -1
      };
    }).filter(page => page.blank || page.sourceBytes || page.imagePage);

    App.state.history = [];
    App.state.redoStack = [];
    App.state.thumbMap.clear();
    App.els.thumbs.innerHTML = "";
    App.state.selectedPageIndex = App.clamp(project.selectedPageIndex || 0, 0, Math.max(0, App.state.pages.length - 1));
    App.state.selectedPageIndexes = Array.isArray(project.selectedPageIndexes)
      ? project.selectedPageIndexes.filter(index => index >= 0 && index < App.state.pages.length)
      : [App.state.selectedPageIndex];
    App.state.lastPageSelectionIndex = project.lastPageSelectionIndex ?? App.state.selectedPageIndex;
    App.state.selectedAnnIds = Array.isArray(project.selectedAnnIds) ? [...project.selectedAnnIds] : [];
    App.state.selectedAnnId = App.state.selectedAnnIds[App.state.selectedAnnIds.length - 1] || null;
    App.state.selectedNativePdfObjectId = null;
    App.state.selectedNativePdfObjectIds = [];
    App.state.tool = "select";
    App.state.firstPoint = null;
    App.state.livePreviewPoint = null;
    App.state.pendingImageData = null;
    App.state.selectionBox = null;
    App.state.sidebarMode = project.sidebarMode || "thumbs";
    App.state.outlineOpenState = project.outlineOpenState || {};
    App.state.bookmarkTree = Array.isArray(project.bookmarkTree)
      ? (App.cloneBookmarkTree ? App.cloneBookmarkTree(project.bookmarkTree) : project.bookmarkTree.map(item => ({ ...item })))
      : [];
    App.state.customBookmarks = Array.isArray(project.customBookmarks)
      ? project.customBookmarks.map(bookmark => ({ ...bookmark }))
      : [];
    if (project.library && App.importLibraryData) {
      App.importLibraryData(project.library, { merge: false, silent: true });
    }
    App.syncSharedDocumentState?.(App.state);
    App.state.zoom = project.settings?.zoom || 1;
    App.state.fitZoom = project.settings?.fitZoom || 1;
    App.state.defaultTextFont = App.getFontDefinition?.(project.settings?.defaultTextFont || App.getBaseTextFont?.())?.value || "Helvetica";

    if (!App.state.selectedPageIndexes.length && App.state.pages.length) {
      App.state.selectedPageIndexes = [App.state.selectedPageIndex];
    }

    if (App.getCurrentPage()) {
      App.state.fitZoom = App.getFitZoom();
      App.state.zoom = App.getInitialZoomValue?.(App.state.fitZoom) || App.state.fitZoom;
    }

    App.normalizeAppState?.({ silent: true });

    if (!App.state.bookmarkTree.length) App.markOutlineDirty?.();
    else App.state.outlineDirty = false;

    App.updateLargePdfMode?.();
    App.updateUndoButton?.();
    App.setTool?.("select");
    if (App.setSidebarMode) await App.setSidebarMode(App.state.sidebarMode || "thumbs");
    await App.refreshAll?.();
    App.markDocumentClean?.("progetto aperto");
  };

  App.openProjectFile = async function openProjectFile(file, options = {}) {
    let createdDocument = null;
    try {
      if (App.documents && options.replaceCurrent !== true) {
        createdDocument = await App.createDocumentSession?.({
          name: file.name,
          kind: "project",
          activate: true
        });
        if (!createdDocument) return false;
        App.documents.loadingDocumentId = createdDocument.id;
      } else if (App.state.pages.length) {
        const proceed = await App.showCustomConfirm?.("Aprire questo progetto sostituirà il lavoro corrente. Continuare?", {
          title: "Apri progetto",
          detail: "Il lavoro corrente verrà sostituito dal progetto selezionato.",
          confirmText: "Apri progetto",
          cancelText: "Annulla",
          type: "warning"
        });
        if (!proceed) return;
      }

      App.setStatus?.("Caricamento progetto .pdfstudio...");
      const { project, sourceMap, imageMap } = await App.readProjectFile(file);
      await App.resetProjectWorkspace();
      await App.restoreProjectState(project, sourceMap, imageMap);
      App.localBackup.suspended = false;
      App.updateActiveDocumentName?.(file.name, "project");
      App.scheduleLocalBackup?.();
      App.setStatus?.(`Progetto aperto: ${App.state.pages.length} pagine`);
      App.showToast?.("Progetto aperto correttamente", "info");
      App.logDiagnosticInfo?.(`Progetto aperto: ${file.name}, ${App.state.pages.length} pagine`);
    } catch (error) {
      App.localBackup.suspended = false;
      if (createdDocument && App.documents?.loadingDocumentId === createdDocument.id) {
        App.documents.loadingDocumentId = null;
      }
      if (createdDocument) {
        await App.removeDocumentSession?.(createdDocument.id);
      }
      App.logDiagnosticError?.("Errore apertura progetto", error);
      App.setStatus?.("Errore apertura progetto");
      App.showToast?.(error.message || "Formato progetto non valido", "error");
    } finally {
      if (createdDocument && App.documents?.loadingDocumentId === createdDocument.id) {
        App.documents.loadingDocumentId = null;
      }
    }
  };

  App.processOpenFiles = async function processOpenFiles(files) {
    const list = [...(files || [])];
    if (!list.length) return;
    if (App.documents?.combining) {
      App.showToast?.("Attendi il completamento della combinazione", "warning");
      return;
    }
    if (App.state.isExporting || App.state.isSavingProject) {
      App.showToast?.("Attendi la fine del salvataggio o dell’esportazione prima di aprire altri file", "warning");
      return;
    }

    let opened = 0;
    let unsupported = 0;

    for (const file of list) {
      if (App.isProjectFile(file)) {
        const before = App.documents?.order?.length || 0;
        await App.openProjectFile(file);
        if ((App.documents?.order?.length || 0) > before) opened += 1;
        continue;
      }

      const isPdf = file.type === "application/pdf" || String(file.name || "").toLowerCase().endsWith(".pdf");
      const isImage = App.isImageFile?.(file);
      if (!isPdf && !isImage) {
        unsupported += 1;
        continue;
      }

      const previousDocumentId = App.documents?.activeId || null;
      const documentSession = await App.createDocumentSession?.({
        name: file.name,
        kind: isImage ? "image" : "pdf",
        activate: true
      });

      if (!documentSession) {
        unsupported += 1;
        continue;
      } else {
        App.documents.loadingDocumentId = documentSession.id;
        try {
          if (isPdf) await App.loadPdfFiles([file], true);
          else await App.loadImageFilesAsPages?.([file], true);
        } finally {
          if (App.documents.loadingDocumentId === documentSession.id) App.documents.loadingDocumentId = null;
        }
      }

      if (App.state.pages.length) {
        if (isPdf) App.attachPdfTarget?.(documentSession, file);
        App.updateActiveDocumentName?.(file.name, isImage ? "image" : "pdf");
        App.scheduleLocalBackup?.();
        opened += 1;
      } else if (documentSession) {
        await App.removeDocumentSession?.(documentSession.id);
        if (previousDocumentId && App.documents?.items?.has(previousDocumentId)) {
          await App.activateDocumentSession?.(previousDocumentId);
        }
      }
    }

    if (!opened) {
      App.setStatus?.("Nessun file valido selezionato");
      App.showToast?.("Seleziona PDF, progetto .pdfstudio o immagini supportate", "warning");
      return;
    }

    if (unsupported) App.showToast?.(`${unsupported} file non supportat${unsupported === 1 ? "o" : "i"}`, "warning");
    if (opened > 1) App.setStatus?.(`${opened} documenti aperti in parallelo`);
  };

  App.fileOpenQueue = Promise.resolve();
  App.handleOpenFiles = function handleOpenFiles(files) {
    const snapshot = [...(files || [])];
    App.fileOpenQueue = App.fileOpenQueue
      .catch(() => {})
      .then(() => App.processOpenFiles(snapshot));
    return App.fileOpenQueue;
  };
})(window.PDFStudio);
