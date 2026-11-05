/* ==========================================================
   pdf/04_pdf_export_audit.js
   Controlli leggeri export PDF Studio
   ========================================================== */

(function (App) {
  App.runExportCompatibilityCheck = function runExportCompatibilityCheck(pageInfo = App.getCurrentPage?.()) {
    const report = {
      ok: true,
      warnings: [],
      checked: {
        rotatedRects: 0,
        rotatedImages: 0,
        rotatedEllipses: 0,
        highlights: 0,
        canvasImages: 0
      }
    };

    const annotations = Array.isArray(pageInfo?.annotations) ? pageInfo.annotations : [];
    for (const ann of annotations) {
      if (!ann || ann.pageBackground) continue;
      if (ann.type === "rect" && Number(ann.rotation || 0)) report.checked.rotatedRects += 1;
      if (ann.type === "image" && Number(ann.rotation || 0)) report.checked.rotatedImages += 1;
      if (ann.type === "ellipse" && Number(ann.rotation || 0)) report.checked.rotatedEllipses += 1;
      if (ann.type === "highlight") report.checked.highlights += 1;
      if (ann.type === "image" && ann.src) report.checked.canvasImages += 1;
    }

    if (!App.libs?.degrees) {
      report.ok = false;
      report.warnings.push("PDF-Lib degrees non disponibile.");
    }

    if (typeof App.drawAnnotationsOnCanvas !== "function") {
      report.ok = false;
      report.warnings.push("Renderer canvas annotazioni non disponibile.");
    }

    if (typeof App.exportPdfRotation !== "function") {
      report.ok = false;
      report.warnings.push("Normalizzazione rotazione PDF non disponibile.");
    }

    return report;
  };
})(window.PDFStudio);
