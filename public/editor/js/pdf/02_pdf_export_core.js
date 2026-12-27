/* ==========================================================
   pdf/02_pdf_export_core.js
   Esportazione PDF - struttura, font e progresso
   ========================================================== */

(function (App) {
  App.getBaseFilename = function getBaseFilename(name = "PDF") {
    return String(name || "PDF").replace(/\.pdf$/i, "").trim() || "PDF";
  };

  App.getSuggestedExportFilename = function getSuggestedExportFilename(pageIndexes = null) {
    const fullExport = !Array.isArray(pageIndexes);
    const sourceNames = [...new Set(
      App.state.pages
        .filter(page => !page.blank && page.sourceName)
        .map(page => page.sourceName)
    )];

    if (fullExport && sourceNames.length === 1) {
      return `${App.getBaseFilename(sourceNames[0])} modificato.pdf`;
    }

    if (fullExport && sourceNames.length > 1) {
      return "PDF combinato modificato.pdf";
    }

    return "pdf_modificato.pdf";
  };

  App.resolveExportFilename = async function resolveExportFilename(pageIndexes = null, filename = null) {
    if (filename && filename !== "pdf_modificato.pdf") {
      return filename.toLowerCase().endsWith(".pdf") ? filename : `${filename}.pdf`;
    }

    const suggested = App.getSuggestedExportFilename(pageIndexes);
    const sourceNames = [...new Set(
      App.state.pages
        .filter(page => !page.blank && page.sourceName)
        .map(page => page.sourceName)
    )];

    if (!Array.isArray(pageIndexes) && sourceNames.length > 1) {
      const chosen = await App.showCustomPrompt?.("Nome PDF esportato", suggested, {
        title: "Esporta PDF combinato",
        message: "Scegli il nome del file PDF da esportare.",
        inputLabel: "Nome file",
        confirmText: "Esporta",
        cancelText: "Annulla",
        maxLength: 140
      });
      if (chosen === null) return null;
      const clean = chosen.trim() || suggested;
      return clean.toLowerCase().endsWith(".pdf") ? clean : `${clean}.pdf`;
    }

    return suggested;
  };


  App.createExportReport = function createExportReport(pagesToExport = []) {
    const report = {
      startedAt: new Date().toISOString(),
      pages: pagesToExport.length,
      blankPages: 0,
      croppedPages: 0,
      rotatedPages: 0,
      annotations: 0,
      nativePdfObjects: 0,
      nativePdfObjectsDeleted: 0,
      byType: {
        text: 0,
        highlight: 0,
        rect: 0,
        ellipse: 0,
        line: 0,
        arrow: 0,
        image: 0,
        comment: 0
      },
      customFonts: [],
      fontEmbedModes: {},
      pageSizes: {},
      warnings: []
    };

    const fonts = new Set();

    pagesToExport.forEach((pageInfo, pageIndex) => {
      if (pageInfo.blank) report.blankPages += 1;
      if (pageInfo.crop) report.croppedPages += 1;
      if (pageInfo.rotation) report.rotatedPages += 1;

      const width = Math.round(Number(pageInfo.width) || 0);
      const height = Math.round(Number(pageInfo.height) || 0);
      const sizeKey = `${width}x${height}`;
      report.pageSizes[sizeKey] = (report.pageSizes[sizeKey] || 0) + 1;

      (pageInfo.annotations || []).forEach(ann => {
        report.annotations += 1;
        if (Object.prototype.hasOwnProperty.call(report.byType, ann.type)) {
          report.byType[ann.type] += 1;
        }

        if (ann.type === "text") {
          const fontDef = App.getFontDefinition?.(ann.fontFamily);
          if (fontDef && !fontDef.standard) fonts.add(fontDef.label || fontDef.value);
        }

        const box = App.getAnnotationBox?.(ann);
        const hasInvalidBox = !box || [box.x, box.y, box.w, box.h].some(value => !Number.isFinite(Number(value)));
        if (hasInvalidBox) {
          report.warnings.push(`Elemento ${ann.type || "sconosciuto"} con coordinate non valide a pagina ${pageIndex + 1}`);
        }
      });

      (pageInfo.nativePdfObjects || []).forEach(object => {
        const transformed = typeof App.isNativePdfObjectTransformed === "function"
          ? App.isNativePdfObjectTransformed(object)
          : !!(object?.txPdf || object?.tyPdf);
        if (!object || (object.nativeCopy ? object.deleted : !object.deleted && !object.textValue && !transformed)) return;
        report.nativePdfObjects += 1;
        if (object.deleted) report.nativePdfObjectsDeleted += 1;
      });
    });

    report.customFonts = [...fonts].sort();
    return report;
  };

  App.finalizeExportReport = function finalizeExportReport(report, bytes, filename) {
    if (!report) return null;

    report.finishedAt = new Date().toISOString();
    report.filename = filename;
    report.bytes = bytes?.length || 0;
    App.state.lastExportReport = report;

    const fontText = report.customFonts.length
      ? ` Font custom: ${report.customFonts.join(", ")}.`
      : "";
    const embedText = report.fontEmbedModes && Object.keys(report.fontEmbedModes).length
      ? ` Embed font: ${Object.entries(report.fontEmbedModes).map(([name, mode]) => `${name}=${mode}`).join(", ")}.`
      : "";

    App.logDiagnosticInfo?.(
      `Export: ${report.pages} pagine, ${report.annotations} elementi editor, ${report.nativePdfObjects || 0} oggetti PDF originali modificati, ` +
      `testi ${report.byType.text}, evidenziazioni ${report.byType.highlight}, ` +
      `forme ${report.byType.rect + report.byType.ellipse}, linee ${report.byType.line + report.byType.arrow}, immagini ${report.byType.image || 0}.` +
      fontText + embedText
    );

    if (report.warnings.length) {
      App.logDiagnosticWarning?.(`Export con ${report.warnings.length} avvisi: ${report.warnings.slice(0, 4).join(" | ")}`);
    }

    return report;
  };

  App.getSuggestedExportBaseName = function getSuggestedExportBaseName(pageIndexes = null) {
    return App.getBaseFilename(App.getSuggestedExportFilename(pageIndexes));
  };

  App.sanitizeExportBaseName = function sanitizeExportBaseName(value = "pdf_modificato") {
    const clean = String(value || "")
      .replace(/\.(pdf|png|jpe?g)$/i, "")
      .replace(/[\\/:*?"<>|]/g, "_")
      .trim();
    return clean || "pdf_modificato";
  };

  App.getExportFilenameForFormat = function getExportFilenameForFormat(baseName, format, pageNumber = null, totalPages = 1) {
    const safeBase = App.sanitizeExportBaseName(baseName);
    const ext = format === "jpg" ? "jpg" : format === "png" ? "png" : "pdf";
    if ((format === "png" || format === "jpg") && totalPages > 1) {
      const pad = String(pageNumber || 1).padStart(Math.max(2, String(totalPages).length), "0");
      return `${safeBase}_p${pad}.${ext}`;
    }
    return `${safeBase}.${ext}`;
  };

  App.downloadBlob = function downloadBlob(blob, filename) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  App.getExportPickerType = function getExportPickerType(format = "pdf") {
    if (format === "png") return { description: "Immagine PNG", mime: "image/png", extension: ".png" };
    if (format === "jpg") return { description: "Immagine JPG", mime: "image/jpeg", extension: ".jpg" };
    return { description: "Documento PDF", mime: "application/pdf", extension: ".pdf" };
  };

  App.createExportSaveTarget = async function createExportSaveTarget(options = {}) {
    if (options.destination !== "picker") return { mode: "download", fallback: false };

    const format = options.format === "jpg" ? "jpg" : options.format === "png" ? "png" : "pdf";
    const multipleFiles = !!options.multipleFiles;

    try {
      if (multipleFiles) {
        if (typeof window.showDirectoryPicker !== "function") {
          App.showToast?.("La scelta della cartella non è disponibile: i file verranno salvati nei Download.", "warning");
          return { mode: "download", fallback: true };
        }

        const handle = await window.showDirectoryPicker({ mode: "readwrite" });
        return { mode: "directory", handle, fallback: false };
      }

      if (typeof window.showSaveFilePicker !== "function") {
        App.showToast?.("La scelta del percorso non è disponibile: il file verrà salvato nei Download.", "warning");
        return { mode: "download", fallback: true };
      }

      const type = App.getExportPickerType(format);
      const handle = await window.showSaveFilePicker({
        suggestedName: options.filename || `pdf_modificato${type.extension}`,
        types: [{
          description: type.description,
          accept: { [type.mime]: [type.extension] }
        }],
        excludeAcceptAllOption: false
      });

      return { mode: "file", handle, fallback: false };
    } catch (error) {
      if (error?.name === "AbortError") return { mode: "cancelled", fallback: false };
      App.logDiagnosticError?.("Errore scelta destinazione esportazione", error);
      App.showToast?.("Impossibile aprire la destinazione scelta: il file verrà salvato nei Download.", "warning");
      return { mode: "download", fallback: true, error };
    }
  };

  App.saveExportBlob = async function saveExportBlob(blob, filename, target = null) {
    if (target?.mode === "file" && target.handle) {
      const writable = await target.handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return "file";
    }

    if (target?.mode === "directory" && target.handle) {
      const fileHandle = await target.handle.getFileHandle(filename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      return "directory";
    }

    App.downloadBlob(blob, filename);
    return "download";
  };

  App.getPdfLibExportLoadOptions = function getPdfLibExportLoadOptions() {
    return {
      ignoreEncryption: true,
      updateMetadata: false,
      parseSpeed: 500
    };
  };

  App.loadPdfLibExportSourceDocument = function loadPdfLibExportSourceDocument(bytes) {
    return App.libs.PDFDocument.load(bytes, App.getPdfLibExportLoadOptions());
  };

  App.getEncryptedPdfExportScale = function getEncryptedPdfExportScale(pageInfo) {
    const width = Math.max(1, Number(pageInfo?.width) || 1);
    const height = Math.max(1, Number(pageInfo?.height) || 1);
    const preferredScale = App.state.isLargePdf ? 1.5 : 2;
    const maxPixels = App.state.isLargePdf ? 10_000_000 : 16_000_000;
    return Math.max(0.75, Math.min(preferredScale, Math.sqrt(maxPixels / (width * height))));
  };

  App.renderEncryptedPdfPageForExport = async function renderEncryptedPdfPageForExport(pageInfo, out) {
    const pdfPage = await App.getPdfPageForPageInfo(pageInfo, { sourceOnly: true });
    if (!pdfPage) throw new Error("Pagina del PDF protetto non disponibile per l’esportazione.");

    const scale = App.getEncryptedPdfExportScale(pageInfo);
    const viewport = pdfPage.getViewport({
      scale,
      rotation: pageInfo.pdfRotation || 0
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    try {
      await pdfPage.render({ canvasContext: ctx, viewport }).promise;
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          result => result ? resolve(result) : reject(new Error("Impossibile convertire la pagina protetta.")),
          "image/jpeg",
          App.state.isLargePdf ? 0.88 : 0.92
        );
      });
      const image = await out.embedJpg(await blob.arrayBuffer());
      const page = out.addPage([pageInfo.width, pageInfo.height]);
      page.drawImage(image, {
        x: 0,
        y: 0,
        width: pageInfo.width,
        height: pageInfo.height
      });
      await App.exportNativePdfAnnotationsFromRaster?.(page, pdfPage, viewport, scale, out, pageInfo);
      return page;
    } finally {
      canvas.width = 1;
      canvas.height = 1;
      pdfPage.cleanup?.();
    }
  };

  // copyPages() copies the destination's original page object, not the page
  // subsequently inserted into the output tree. Capture its source index before
  // copying, then bind it to the real output page after all pages exist.
  App.collectExportInternalLinks = async function collectExportInternalLinks(source, pageInfo, sourcePageIndexes) {
    const { PDFName, PDFArray, PDFDict, PDFNumber, PDFString, PDFHexString } = App.libs;
    if (!source?.context || !PDFName || !PDFArray || !PDFDict) return [];
    const key = PDFName.of;
    const annots = source.getPage(pageInfo.sourcePageIndex).node.lookupMaybe(key("Annots"), PDFArray);
    if (!annots) return [];
    const lookup = (dict, name) => dict ? source.context.lookup(dict.get(key(name))) : undefined;
    const links = [];
    let sourceIndexes = sourcePageIndexes.get(source);
    for (let index = 0; index < annots.size(); index++) {
      const annotation = annots.lookup(index);
      if (!(annotation instanceof PDFDict) || lookup(annotation, "Subtype")?.toString() !== "/Link") continue;
      const action = lookup(annotation, "A");
      const viaAction = action instanceof PDFDict && lookup(action, "S")?.toString() === "/GoTo";
      const holder = viaAction ? action : annotation;
      const destKey = viaAction ? "D" : "Dest";
      const dest = lookup(holder, destKey);
      if (dest === undefined && !viaAction) continue; // URI and other nonlocal actions
      let targetIndex = null;
      let namedTail = null;
      if (dest instanceof PDFArray && dest.size() >= 2) {
        if (!sourceIndexes) {
          sourceIndexes = new Map(source.getPages().map((page, i) => [page.ref.toString(), i]));
          sourcePageIndexes.set(source, sourceIndexes);
        }
        const pageRef = dest.get(0);
        targetIndex = pageRef instanceof PDFNumber ? pageRef.asNumber() : sourceIndexes.get(pageRef?.toString());
      } else if (dest instanceof PDFName || dest instanceof PDFString || dest instanceof PDFHexString) {
        // Destination names belong to the source catalog, which is not copied.
        try {
          const pdf = await App.getPdfDocumentForPage(pageInfo, { sourceOnly: true });
          const resolved = await pdf.getDestination(dest.decodeText());
          if (Array.isArray(resolved) && resolved.length >= 2 && resolved[1]?.name) {
            targetIndex = Number.isInteger(resolved[0]) ? resolved[0] : await pdf.getPageIndex(resolved[0]);
            namedTail = resolved.slice(1);
          }
        } catch (error) {
          App.debug?.("Destinazione PDF nominata non disponibile", error);
        }
      }
      links.push({ index, viaAction, targetIndex, namedTail });
    }
    return links;
  };

  App.remapExportInternalLinks = function remapExportInternalLinks(out, page, links, getTargetPage) {
    if (!links?.length) return;
    const { PDFName, PDFArray, PDFDict } = App.libs;
    const key = PDFName.of;
    const annots = page.node.lookupMaybe(key("Annots"), PDFArray);
    if (!annots) return;
    for (const link of [...links].reverse()) {
      const annotation = annots.lookup(link.index);
      if (!(annotation instanceof PDFDict)) continue;
      const target = Number.isInteger(link.targetIndex) ? getTargetPage(link.targetIndex) : null;
      if (!target) {
        // A deleted/excluded destination cannot remain a clickable orphan.
        annots.remove(link.index);
        continue;
      }
      const holder = link.viaAction ? annotation.lookup(key("A"), PDFDict) : annotation;
      const destKey = key(link.viaAction ? "D" : "Dest");
      const original = out.context.lookup(holder.get(destKey));
      if (original instanceof PDFArray && original.size() >= 2) {
        original.set(0, target.ref); // retain original destination mode/coordinates
      } else if (link.namedTail) {
        const [mode, ...coords] = link.namedTail;
        holder.set(destKey, out.context.obj([target.ref, key(mode.name), ...coords]));
      } else {
        annots.remove(link.index);
      }
    }
    if (!annots.size()) page.node.delete(key("Annots"));
  };

  App.createExportPdfBytes = async function createExportPdfBytes(pageIndexes = null, filename = "pdf_modificato.pdf") {
    App.finishActiveTextEdit?.();
    App.normalizeAppState?.({ silent: true });
    const exportIndexes = Array.isArray(pageIndexes)
      ? pageIndexes.filter(index => index >= 0 && index < App.state.pages.length)
      : App.state.pages.map((_, index) => index);

    const pagesToExport = exportIndexes.map(index => App.state.pages[index]).filter(Boolean);
    if (!pagesToExport.length) return null;

    const totalPages = pagesToExport.length;
    let lastProcessedPage = 0;

    App.showExportProgress?.(totalPages);
    if (App.state.isLargePdf) {
      App.updateExportProgress?.(0, totalPages, "Liberazione memoria per il PDF grande...");
      await App.releasePdfCacheForExport?.();
      await App.exportYield?.();
    }

    const out = await App.libs.PDFDocument.create();
    const fontCache = new Map();
    const sourceDocCache = new Map();
    const encryptedSourceKeys = new Set();
    const sourceDocCacheLimit = App.state.isLargePdf ? 1 : 3;
    const exportReport = App.createExportReport?.(pagesToExport) || null;

    function trackCustomFontEmbed(fontDef, embedOptions) {
      if (!exportReport || !fontDef || fontDef.standard) return;
      const label = fontDef.label || fontDef.value;
      exportReport.fontEmbedModes[label] = embedOptions?.pdfStudioFullEmbed
        ? "completo"
        : "subset";
    }

    async function getFont(name, style) {
      const normalizedStyle = App.normalizePdfFontStyle(style);
      const fontDef = App.getFontDefinition?.(name) || { value: "Helvetica", standard: true };
      const key = `${fontDef.value}-${normalizedStyle}`;
      if (fontCache.has(key)) return fontCache.get(key);

      if (!fontDef.standard) {
        const fontFile = App.getCustomFontFileForStyle?.(fontDef, normalizedStyle);

        if (!fontFile) {
          throw new Error(`Font personalizzato senza file configurato: ${fontDef.label || fontDef.value}`);
        }

        if (!App.libs.fontkit) {
          throw new Error("Fontkit non caricato: impossibile incorporare font personalizzati nel PDF.");
        }

        if (!out.__pdfStudioFontkitRegistered) {
          out.registerFontkit(App.libs.fontkit);
          out.__pdfStudioFontkitRegistered = true;
        }

        const bytes = await App.fontResourceToArrayBuffer(fontFile);
        const embedOptions = App.getCustomFontEmbedOptions?.(fontDef, fontFile) || { subset: true };
        const font = await out.embedFont(bytes, { subset: embedOptions.subset !== false });
        trackCustomFontEmbed(fontDef, embedOptions);
        fontCache.set(key, font);
        return font;
      }

      const StandardFonts = App.libs.StandardFonts;
      let fontName = StandardFonts.Helvetica;

      if (name === "Helvetica" && normalizedStyle === "bold") fontName = StandardFonts.HelveticaBold;
      if (name === "Helvetica" && normalizedStyle === "italic") fontName = StandardFonts.HelveticaOblique;
      if (name === "Helvetica" && normalizedStyle === "bolditalic") fontName = StandardFonts.HelveticaBoldOblique;

      if (name === "TimesRoman" && normalizedStyle === "regular") fontName = StandardFonts.TimesRoman;
      if (name === "TimesRoman" && normalizedStyle === "bold") fontName = StandardFonts.TimesRomanBold;
      if (name === "TimesRoman" && normalizedStyle === "italic") fontName = StandardFonts.TimesRomanItalic;
      if (name === "TimesRoman" && normalizedStyle === "bolditalic") fontName = StandardFonts.TimesRomanBoldItalic;

      if (name === "Courier" && normalizedStyle === "regular") fontName = StandardFonts.Courier;
      if (name === "Courier" && normalizedStyle === "bold") fontName = StandardFonts.CourierBold;
      if (name === "Courier" && normalizedStyle === "italic") fontName = StandardFonts.CourierOblique;
      if (name === "Courier" && normalizedStyle === "bolditalic") fontName = StandardFonts.CourierBoldOblique;

      const font = await out.embedFont(fontName);
      fontCache.set(key, font);
      return font;
    }

    function getSourceKey(pageInfo) {
      return pageInfo.sourceId
        || App.getPdfSourceKey?.(pageInfo)
        || pageInfo.sourceName
        || "source";
    }

    function trimSourceDocCache(currentKey) {
      if (sourceDocCache.size <= sourceDocCacheLimit) return;
      for (const key of sourceDocCache.keys()) {
        if (key === currentKey) continue;
        sourceDocCache.delete(key);
        if (sourceDocCache.size <= sourceDocCacheLimit) break;
      }
    }

    async function getSourcePdfDoc(pageInfo) {
      if (!pageInfo?.sourceBytes) return null;

      const baseSourceKey = getSourceKey(pageInfo);
      if (encryptedSourceKeys.has(baseSourceKey)) return null;

      const sourceKey = App.getNativePdfRenderKey?.(pageInfo)
        || baseSourceKey;

      if (!sourceDocCache.has(sourceKey)) {
        const hasNativeEdits = App.hasNativePdfObjectEdits?.(pageInfo) === true;
        const originalDoc = await App.loadPdfLibExportSourceDocument(pageInfo.sourceBytes);

        if (originalDoc.isEncrypted) {
          encryptedSourceKeys.add(baseSourceKey);
          exportReport?.warnings?.push(
            `${pageInfo.sourceName || "PDF protetto"}: pagine convertite progressivamente per mantenere compatibilità e memoria stabile.`
          );
          return null;
        }

        if (hasNativeEdits) {
          // This freshly loaded export source belongs only to this edit key.
          // Copy the modified page directly, without a save/reparse round trip.
          App.applyNativePdfObjectsToDocument(originalDoc, pageInfo.sourcePageIndex || 0, pageInfo.nativePdfObjects);
        }
        sourceDocCache.set(sourceKey, Promise.resolve(originalDoc));
        trimSourceDocCache(sourceKey);
      }

      return sourceDocCache.get(sourceKey);
    }

    try {
      const exportedPages = [];
      const pendingInternalLinks = [];
      const sourcePageIndexes = new WeakMap();
      const outputBySource = new Map();

      App.updateExportProgress?.(0, totalPages, "Preparazione pagine...");

      for (let i = 0; i < pagesToExport.length; i++) {
        const pageInfo = pagesToExport[i];
        lastProcessedPage = i + 1;

        App.updateExportProgress?.(
          lastProcessedPage,
          totalPages,
          `Copia pagina ${lastProcessedPage} di ${totalPages}...`
        );

        let page;

        if (pageInfo.blank) {
          page = out.addPage([pageInfo.width, pageInfo.height]);
        } else {
          const src = await getSourcePdfDoc(pageInfo);
          if (!src && encryptedSourceKeys.has(getSourceKey(pageInfo))) {
            App.updateExportProgress?.(
              lastProcessedPage,
              totalPages,
              `Conversione protetta pagina ${lastProcessedPage} di ${totalPages}...`
            );
            page = await App.renderEncryptedPdfPageForExport(pageInfo, out);
          } else {
            /* Punto d'aggancio per un futuro editing dei form field PDF
               prima della copia della pagina (feature non ancora implementata). */
            App.applyNativePdfCommentEditsToDocument?.(
              src,
              pageInfo.sourcePageIndex,
              pageInfo.nativePdfCommentEdits
            );
            const links = await App.collectExportInternalLinks(src, pageInfo, sourcePageIndexes);
            const [copied] = await out.copyPages(src, [pageInfo.sourcePageIndex]);
            page = out.addPage(copied);
            if (links.length) pendingInternalLinks.push({ page, sourceKey: getSourceKey(pageInfo), links });
          }
        }

        const pageHeight = page.getHeight();

        if (pageInfo.rotation) {
          page.setRotation(App.libs.degrees(pageInfo.rotation));
        }

        if (pageInfo.crop) {
          page.setCropBox(
            pageInfo.crop.x,
            pageHeight - pageInfo.crop.y - pageInfo.crop.h,
            pageInfo.crop.w,
            pageInfo.crop.h
          );
        }

        exportedPages.push(page);
        if (!pageInfo.blank) {
          const sourceKey = getSourceKey(pageInfo);
          if (!outputBySource.has(sourceKey)) outputBySource.set(sourceKey, new Map());
          const byIndex = outputBySource.get(sourceKey);
          if (!byIndex.has(pageInfo.sourcePageIndex)) byIndex.set(pageInfo.sourcePageIndex, page);
        }

        if (pageInfo.annotations?.length) {
          App.updateExportProgress?.(
            lastProcessedPage,
            totalPages,
            `Applicazione elementi pagina ${lastProcessedPage} di ${totalPages}...`
          );

          const orderedAnnotations = [
            ...(App.getAnnotationRenderOrder?.({ ...pageInfo, annotations: pageInfo.annotations.filter(ann => ann.pageBackground) }, { forceGroupBlocks: true }) || pageInfo.annotations.filter(ann => ann.pageBackground)),
            ...(App.getAnnotationRenderOrder?.({ ...pageInfo, annotations: pageInfo.annotations.filter(ann => !ann.pageBackground) }, { forceGroupBlocks: true }) || pageInfo.annotations.filter(ann => !ann.pageBackground))
          ];

          for (const ann of orderedAnnotations) {
            if (ann.type === "highlight") App.exportHighlight(page, ann, pageHeight);
            if (ann.type === "text") await App.exportText(page, ann, pageHeight, getFont);
            if (ann.type === "rect") App.exportRect(page, ann, pageHeight);
            if (ann.type === "ellipse") App.exportEllipse(page, ann, pageHeight);
            if (ann.type === "line" || ann.type === "arrow") App.exportLine(page, ann, pageHeight);
            if (ann.type === "image") await App.exportImage(page, ann, pageHeight, out);
            if (ann.type === "freehand") App.exportFreehand(page, ann, pageHeight);
            if (ann.type === "comment") App.exportPdfComment?.(page, ann, pageHeight, out);
          }
        }

        await App.exportYield?.();
      }

      for (const entry of pendingInternalLinks) {
        const targets = outputBySource.get(entry.sourceKey);
        App.remapExportInternalLinks(out, entry.page, entry.links, index => targets?.get(index));
      }

      App.updateExportPhase?.("Scrittura bookmark...", 96);
      await App.exportBookmarksToPdf?.(out, exportedPages, exportIndexes);
      await App.exportYield?.();

      App.updateExportPhase?.("Generazione file finale...", 98);
      const bytes = await out.save({
        useObjectStreams: true,
        addDefaultPage: false,
        objectsPerTick: App.state.isLargePdf ? 20 : 50,
        updateFieldAppearances: false
      });
      App.finalizeExportReport?.(exportReport, bytes, filename);
      await App.exportYield?.();

      return { bytes, report: exportReport, totalPages, exportIndexes, pagesToExport };
    } catch (error) {
      App.logDiagnosticError?.("Errore creazione PDF esportato", error);
      App.showExportError?.(error, lastProcessedPage, totalPages);
      throw error;
    } finally {
      sourceDocCache.clear();
      encryptedSourceKeys.clear();
      fontCache.clear();
      if (App.state.isLargePdf) await App.releasePdfCacheForExport?.();
    }
  };

  App.getExportPageIndexes = function getExportPageIndexes(pageIndexes = null) {
    return Array.isArray(pageIndexes)
      ? pageIndexes.filter(index => index >= 0 && index < App.state.pages.length)
      : App.state.pages.map((_, index) => index);
  };

  App.createCanvasExportPageInfo = function createCanvasExportPageInfo(pageInfo) {
    const annotations = Array.isArray(pageInfo?.annotations) ? pageInfo.annotations : [];
    return {
      ...pageInfo,
      annotations: annotations.filter(ann => ann && !ann.pageBackground)
    };
  };

  App.getImageExportSize = function getImageExportSize(width, height, options = {}) {
    let scale = Number(options.scale || 2);
    if (options.imageSize) {
      const { axis, pixels } = options.imageSize;
      if (!['width', 'height'].includes(axis) || !Number.isInteger(pixels) || pixels < 1) {
        throw new Error('Inserisci dimensioni intere in pixel maggiori di zero.');
      }
      scale = pixels / (axis === 'height' ? height : width);
    }
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    if (!Number.isFinite(scale) || scale <= 0 || w > 16384 || h > 16384 || w * h > 64000000) {
      throw new Error('Dimensioni troppo grandi: massimo 16.384 px per lato e 64 megapixel per immagine. Riduci larghezza o altezza.');
    }
    return { width: w, height: h, scale };
  };

  App.renderPageToExportCanvas = async function renderPageToExportCanvas(pageInfo, scale, format, size = null) {
    const visible = App.getVisibleRect(pageInfo);
    const canvas = document.createElement("canvas");
    const dimensions = size || App.getImageExportSize(visible.w, visible.h, { scale });
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;
    const ctx = canvas.getContext("2d", { alpha: format !== "jpg" });
    if (!ctx) throw new Error('Memoria insufficiente per queste dimensioni. Riduci i pixel e riprova.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.save();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    if (pageInfo.blank) {
      await App.waitForPageCanvasImages?.(pageInfo);
      App.drawImagePageBackground?.(ctx, pageInfo, scale, visible);
    } else {
      const page = await App.getPdfPageForPageInfo(pageInfo);
      const viewport = page.getViewport({
        scale,
        rotation: ((pageInfo.pdfRotation || 0) + (pageInfo.rotation || 0)) % 360
      });

      await page.render({
        canvasContext: ctx,
        viewport,
        transform: [1, 0, 0, 1, -visible.x * scale, -visible.y * scale]
      }).promise;
    }

    await App.waitForPageCanvasImages?.(pageInfo);

    const previousComposite = ctx.globalCompositeOperation;
    App.drawAnnotationsOnCanvas?.(ctx, App.createCanvasExportPageInfo(pageInfo), scale, visible);
    ctx.globalCompositeOperation = previousComposite;

    return canvas;
  };

  App.exportImagesFromPages = async function exportImagesFromPages(pageIndexes = null, options = {}) {
    const format = options.format === "jpg" ? "jpg" : "png";
    const mime = format === "jpg" ? "image/jpeg" : "image/png";
    const quality = format === "jpg" ? App.clamp?.(Number(options.jpgQuality ?? 1), 0.1, 1) ?? 1 : undefined;
    const baseName = App.sanitizeExportBaseName(options.baseName || "pdf_modificato");
    const exportIndexes = App.getExportPageIndexes?.(pageIndexes) || [];
    const total = exportIndexes.length;
    const savedFiles = [];
    // Validate every page before saving any image, including mixed page sizes.
    const sizes = exportIndexes.map(index => {
      const rect = App.getVisibleRect(App.state.pages[index]);
      return App.getImageExportSize(rect.w, rect.h, options);
    });

    for (let i = 0; i < total; i++) {
      const pageIndex = exportIndexes[i];
      const pageInfo = App.state.pages[pageIndex];
      if (!pageInfo) continue;

      App.updateExportProgress?.(i + 1, total, `Rendering immagine ${i + 1} di ${total}...`);

      const size = sizes[i];
      const canvas = await App.renderPageToExportCanvas(pageInfo, size.scale, format, size);
      try {
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(result => result ? resolve(result) : reject(new Error("Impossibile creare l’immagine esportata.")), mime, quality);
      });

      const filename = App.getExportFilenameForFormat(baseName, format, i + 1, total);
      await App.saveExportBlob(blob, filename, options.saveTarget);
      savedFiles.push(filename);

      } finally {
        canvas.width = 1;
        canvas.height = 1;
      }
      await App.exportYield?.();
    }

    return savedFiles;
  };

  App.exportImagesFromPdfBytes = async function exportImagesFromPdfBytes(pdfBytes, options = {}) {
    const format = options.format === "jpg" ? "jpg" : "png";
    const mime = format === "jpg" ? "image/jpeg" : "image/png";
    const quality = format === "jpg" ? App.clamp?.(Number(options.jpgQuality ?? 1), 0.1, 1) ?? 1 : undefined;
    const baseName = App.sanitizeExportBaseName(options.baseName || "pdf_modificato");
    const pdf = await window.pdfjsLib.getDocument({ data: pdfBytes.slice ? pdfBytes.slice(0) : pdfBytes }).promise;
    const total = pdf.numPages || 0;
    const savedFiles = [];

    for (let pageNumber = 1; pageNumber <= total; pageNumber++) {
      App.updateExportProgress?.(pageNumber, total, `Rendering immagine ${pageNumber} di ${total}...`);
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: Number(options.scale || 2) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d", { alpha: format !== "jpg" });

      if (format === "jpg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      await page.render({ canvasContext: ctx, viewport }).promise;
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(result => result ? resolve(result) : reject(new Error("Impossibile creare l’immagine esportata.")), mime, quality);
      });
      const filename = App.getExportFilenameForFormat(baseName, format, pageNumber, total);
      await App.saveExportBlob(blob, filename, options.saveTarget);
      savedFiles.push(filename);
      canvas.width = 1;
      canvas.height = 1;
      await App.exportYield?.();
    }

    if (pdf.destroy) await pdf.destroy();
    return savedFiles;
  };

  App.exportDocument = async function exportDocument(options = {}) {
    if (!App.state.pages.length || App.state.isExporting) return;

    const pageIndexes = options.pageIndexes ?? null;
    const format = options.format || "pdf";
    const baseName = App.sanitizeExportBaseName(options.baseName || App.getSuggestedExportBaseName(pageIndexes));
    const pdfFilename = App.getExportFilenameForFormat(baseName, "pdf");

    const exportIndexes = Array.isArray(pageIndexes)
      ? pageIndexes.filter(index => index >= 0 && index < App.state.pages.length)
      : App.state.pages.map((_, index) => index);

    if (!exportIndexes.length) return;

    const totalPages = exportIndexes.length;
    const primaryFilename = App.getExportFilenameForFormat(baseName, format, 1, totalPages);
    const saveTarget = await App.createExportSaveTarget?.({
      destination: options.destination || "download",
      format,
      filename: primaryFilename,
      multipleFiles: format !== "pdf" && totalPages > 1
    }) || { mode: "download" };
    if (saveTarget.mode === "cancelled") return false;

    App.setStatus(format === "pdf" ? "Esportazione PDF..." : `Esportazione ${format.toUpperCase()}...`);

    try {
      const commentSnapshot = format === "pdf" ? App.captureCommentExport?.(exportIndexes) : null;
      const result = await App.createExportPdfBytes(pageIndexes, pdfFilename);
      if (!result?.bytes) return false;

      if (format === "pdf") {
        App.updateExportPhase?.("Salvataggio PDF...", 100);
        const blob = new Blob([result.bytes], { type: "application/pdf" });
        await App.saveExportBlob(blob, pdfFilename, saveTarget);
        App.confirmCommentExport?.(commentSnapshot);
      } else {
        App.updateExportPhase?.("Preparazione immagini...", 99);
        await App.exportImagesFromPages(pageIndexes, {
          format,
          baseName,
          jpgQuality: options.jpgQuality ?? 1,
          scale: options.imageScale || 2,
          imageSize: options.imageSize,
          saveTarget
        });
      }

      if (!Array.isArray(pageIndexes)) {
        App.scheduleLocalBackup?.();
        App.showToast?.(`${format === "pdf" ? "PDF" : format.toUpperCase()} esportato. Backup locale mantenuto.`, "info");
        App.markDocumentClean?.("export");
      }

      App.hideExportProgress?.();
      const exportedCount = result.report?.annotations ?? 0;
      App.setStatus(`${format === "pdf" ? "PDF" : format.toUpperCase()} esportato: ${totalPages} pagine, ${exportedCount} elementi`);
      return true;
    } catch (error) {
      App.logDiagnosticError?.(`Errore esportazione ${format.toUpperCase()}`, error);
      if (!document.getElementById("exportProgressDialog")) App.showExportError?.(error, null, totalPages);
      App.setStatus(`Errore esportazione ${format.toUpperCase()}`);
      return false;
    }
  };

  App.exportWithOptions = async function exportWithOptions(pageIndexes = null) {
    if (!App.state.pages.length || App.state.isExporting) return;
    const exportIndexes = Array.isArray(pageIndexes)
      ? pageIndexes.filter(index => index >= 0 && index < App.state.pages.length)
      : App.state.pages.map((_, index) => index);
    if (!exportIndexes.length) return;

    const options = await App.showExportOptionsDialog?.({
      pageIndexes,
      pageCount: exportIndexes.length,
      suggestedBaseName: App.getSuggestedExportBaseName(pageIndexes)
    });
    if (!options?.confirmed) return;

    return await App.exportDocument({
      pageIndexes,
      format: options.format,
      baseName: options.baseName,
      jpgQuality: options.jpgQuality,
      imageSize: options.imageSize,
      destination: options.destination,
    });
  };

  App.printDocument = async function printDocument() {
    if (!App.state.pages.length) {
      App.showToast?.("Apri un documento prima di avviare la stampa.", "warning");
      return false;
    }
    if (App.state.isExporting) return false;

    const filename = App.getSuggestedExportFilename?.() || "PDF Studio.pdf";
    App.setStatus?.("Preparazione stampa...");

    let printFrame = null;
    let printUrl = null;
    let cleanupTimer = null;

    const cleanup = () => {
      if (cleanupTimer) clearTimeout(cleanupTimer);
      if (printFrame?.isConnected) printFrame.remove();
      if (printUrl) URL.revokeObjectURL(printUrl);
      printFrame = null;
      printUrl = null;
    };

    try {
      const resultPromise = App.createExportPdfBytes(null, filename);
      const progressDialog = document.getElementById("exportProgressDialog");
      const progressTitle = progressDialog?.querySelector("h2");
      const progressNote = progressDialog?.querySelector("#exportProgressNote");
      if (progressTitle) progressTitle.textContent = "Preparazione stampa";
      if (progressNote) progressNote.textContent = "Il documento verrà aperto direttamente nella finestra di stampa.";

      const result = await resultPromise;
      if (!result?.bytes) {
        App.hideExportProgress?.();
        App.setStatus?.("Stampa non disponibile");
        return false;
      }

      App.updateExportPhase?.("Apertura finestra di stampa...", 100);
      printUrl = URL.createObjectURL(new Blob([result.bytes], { type: "application/pdf" }));
      printFrame = document.createElement("iframe");
      printFrame.className = "print-document-frame";
      printFrame.title = "Documento PDF da stampare";
      printFrame.setAttribute("aria-hidden", "true");

      printFrame.addEventListener("load", () => {
        App.hideExportProgress?.();
        App.setStatus?.(`Documento pronto per la stampa: ${result.totalPages} pagine`);

        const frameWindow = printFrame?.contentWindow;
        if (!frameWindow) {
          cleanup();
          App.showToast?.("Impossibile aprire la finestra di stampa.", "error");
          return;
        }

        frameWindow.addEventListener?.("afterprint", () => setTimeout(cleanup, 500), { once: true });
        setTimeout(() => {
          try {
            frameWindow.focus();
            frameWindow.print();
          } catch (error) {
            App.logDiagnosticError?.("Errore apertura stampa", error);
            App.showToast?.("Il browser ha bloccato la finestra di stampa.", "error");
            cleanup();
          }
        }, 350);

        cleanupTimer = setTimeout(cleanup, 120000);
      }, { once: true });

      document.body.appendChild(printFrame);
      printFrame.src = printUrl;
      return true;
    } catch (error) {
      cleanup();
      App.logDiagnosticError?.("Errore preparazione stampa", error);
      if (!document.getElementById("exportProgressDialog")) App.showExportError?.(error, null, App.state.pages.length);
      App.setStatus?.("Errore preparazione stampa");
      return false;
    }
  };

  App.exportPdf = async function exportPdf(pageIndexes = null, filename = null) {
    const baseName = filename
      ? App.sanitizeExportBaseName(filename)
      : App.getSuggestedExportBaseName(pageIndexes);
    return await App.exportDocument({ pageIndexes, format: "pdf", baseName });
  };
})(window.PDFStudio);
