/* ==========================================================
   annotations/12_annotations_alignment.js
   Allineamento e distribuzione oggetti selezionati
   ========================================================== */

(function (App) {
  App.isTextAnnotation = function isTextAnnotation(ann) {
    return !!ann && ann.type === "text";
  };

  App.alignSelectedTextToPage = async function alignSelectedTextToPage(mode) {
    const pageInfo = App.getCurrentPage();
    const ann = App.selectedAnnotation();
    if (!pageInfo || !App.isTextAnnotation(ann) || App.isAnnotationLocked(ann)) return false;

    const visible = App.getVisibleRect(pageInfo);

    App.pushHistory("allineamento testo");
    const calloutTips = App.getTextCalloutLines?.(ann) || [];

    if (mode === "left") ann.x = visible.x;
    if (mode === "center") ann.x = visible.x + (visible.w - ann.w) / 2;
    if (mode === "right") ann.x = visible.x + visible.w - ann.w;
    if (mode === "top") ann.y = visible.y;
    if (mode === "middle") ann.y = visible.y + (visible.h - ann.h) / 2;
    if (mode === "bottom") ann.y = visible.y + visible.h - ann.h;

    App.restoreTextCalloutTips?.(ann, calloutTips);
    App.markPageDirty();
    App.renderOverlay();
    await App.renderThumbs();
    App.setStatus("Testo allineato");
    return true;
  };

  App.moveAnnotationByDelta = function moveAnnotationByDelta(ann, dx = 0, dy = 0) {
    if (!ann || (!dx && !dy)) return;

    if (App.offsetAnnotationForSmartGuide) {
      App.offsetAnnotationForSmartGuide(ann, dx, dy);
      return;
    }

    if (ann.type === "line" || ann.type === "arrow") {
      ann.x1 = ann.x1 + dx;
      ann.y1 = ann.y1 + dy;
      ann.x2 = ann.x2 + dx;
      ann.y2 = ann.y2 + dy;
      return;
    }

    const calloutTips = App.getTextCalloutLines?.(ann) || [];
    ann.x = (ann.x || 0) + dx;
    ann.y = (ann.y || 0) + dy;
    App.restoreTextCalloutTips?.(ann, calloutTips);

    if (ann.type === "highlight" && Array.isArray(ann.rects)) {
      ann.rects = ann.rects.map(rect => ({
        ...rect,
        x: rect.x + dx,
        y: rect.y + dy
      }));
    }
  };

  App.getAlignableSelection = function getAlignableSelection() {
    return (App.selectedAnnotations?.() || [])
      .filter(ann => ann && !App.isAnnotationLocked?.(ann))
      .map(ann => ({ ann, box: App.getAnnotationBox?.(ann) }))
      .filter(item => item.box);
  };

  App.alignOrDistributeSelectedAnnotations = async function alignOrDistributeSelectedAnnotations(command) {
    const items = App.getAlignableSelection?.() || [];
    if (items.length < 2) {
      App.setStatus?.("Seleziona almeno due oggetti non bloccati");
      return false;
    }

    if ((command === "distribute-x" || command === "distribute-y") && items.length < 3) {
      App.setStatus?.("Per distribuire servono almeno tre oggetti non bloccati");
      return false;
    }

    const selectedBounds = App.getAnnotationsBounds?.(items.map(item => item.ann));
    if (!selectedBounds) return false;

    const originalBoxes = new Map(items.map(item => [item.ann.id, { ...item.box }]));
    const sortedX = [...items].sort((a, b) => a.box.x - b.box.x);
    const sortedY = [...items].sort((a, b) => a.box.y - b.box.y);

    App.pushHistory?.(command?.startsWith("distribute") ? "distribuzione oggetti" : "allineamento oggetti");

    if (command === "distribute-x" && items.length >= 3) {
      const first = sortedX[0].box;
      const last = sortedX[sortedX.length - 1].box;
      const startCenter = first.x + first.w / 2;
      const endCenter = last.x + last.w / 2;
      const gap = (endCenter - startCenter) / (sortedX.length - 1);

      sortedX.forEach((item, index) => {
        const original = originalBoxes.get(item.ann.id);
        const targetCenter = startCenter + gap * index;
        const dx = targetCenter - (original.x + original.w / 2);
        App.moveAnnotationByDelta?.(item.ann, dx, 0);
      });
    } else if (command === "distribute-y" && items.length >= 3) {
      const first = sortedY[0].box;
      const last = sortedY[sortedY.length - 1].box;
      const startCenter = first.y + first.h / 2;
      const endCenter = last.y + last.h / 2;
      const gap = (endCenter - startCenter) / (sortedY.length - 1);

      sortedY.forEach((item, index) => {
        const original = originalBoxes.get(item.ann.id);
        const targetCenter = startCenter + gap * index;
        const dy = targetCenter - (original.y + original.h / 2);
        App.moveAnnotationByDelta?.(item.ann, 0, dy);
      });
    } else {
      for (const item of items) {
        const box = originalBoxes.get(item.ann.id);
        let dx = 0;
        let dy = 0;

        if (command === "left") dx = selectedBounds.x - box.x;
        if (command === "right") dx = selectedBounds.x + selectedBounds.w - (box.x + box.w);
        if (command === "center-x") dx = selectedBounds.x + selectedBounds.w / 2 - (box.x + box.w / 2);
        if (command === "top") dy = selectedBounds.y - box.y;
        if (command === "bottom") dy = selectedBounds.y + selectedBounds.h - (box.y + box.h);
        if (command === "center-y") dy = selectedBounds.y + selectedBounds.h / 2 - (box.y + box.h / 2);

        App.moveAnnotationByDelta?.(item.ann, dx, dy);
      }
    }

    App.markPageDirty?.();
    App.renderOverlay?.();
    await App.renderThumbs?.();
    App.scheduleLocalBackup?.();
    App.setStatus?.("Allineamento aggiornato");
    return true;
  };
})(window.PDFStudio);
