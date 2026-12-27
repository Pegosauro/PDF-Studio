/* ==========================================================
   outline/02_export_bookmarks.js
   Esportazione bookmark nel PDF finale
   ========================================================== */

(function (App) {
  App.collectBookmarksForExport = function collectBookmarksForExport(exportIndexes) {
    const indexToOutput = new Map();
    exportIndexes.forEach((appIndex, outputIndex) => indexToOutput.set(appIndex, outputIndex));

    const clean = items => {
      const result = [];

      for (const item of items || []) {
        App.resolveBookmarkPage?.(item);

        const outputIndex = item.appPageIndex !== null && item.appPageIndex !== undefined
          ? indexToOutput.get(item.appPageIndex)
          : null;

        const children = clean(item.children || []);

        if (outputIndex !== undefined && outputIndex !== null || children.length) {
          result.push({
            title: item.title || "Bookmark",
            outputIndex: outputIndex !== undefined ? outputIndex : null,
            children
          });
        }
      }

      return result;
    };

    return clean(App.state.bookmarkTree || App.state.outlineItems || []);
  };

  App.exportBookmarksToPdf = async function exportBookmarksToPdf(pdfDoc, exportedPages, exportIndexes) {
    // Original outlines are loaded lazily by the sidebar; export must not depend on it.
    await App.readDocumentOutline?.();
    const bookmarkTree = App.collectBookmarksForExport(exportIndexes);
    if (!bookmarkTree.length) return;

    try {
      const PDFName = App.libs.PDFName || PDFLib.PDFName;
      const PDFNumber = App.libs.PDFNumber || PDFLib.PDFNumber;
      const PDFHexString = App.libs.PDFHexString || PDFLib.PDFHexString;
      const PDFString = App.libs.PDFString || PDFLib.PDFString;
      const context = pdfDoc.context;

      const titleObject = title => {
        if (PDFHexString?.fromText) return PDFHexString.fromText(title);
        return PDFString.of(title);
      };

      const outlineDict = context.obj({});
      const outlineRef = context.register(outlineDict);

      const linkSiblings = entries => {
        entries.forEach((entry, index) => {
          if (index > 0) entry.dict.set(PDFName.of("Prev"), entries[index - 1].ref);
          if (index < entries.length - 1) entry.dict.set(PDFName.of("Next"), entries[index + 1].ref);
        });
      };

      const createOutlineItems = (nodes, parentRef) => {
        const entries = [];

        for (const node of nodes) {
          const dict = context.obj({});
          const ref = context.register(dict);

          dict.set(PDFName.of("Title"), titleObject(node.title || "Bookmark"));
          dict.set(PDFName.of("Parent"), parentRef);

          if (node.outputIndex !== null && node.outputIndex !== undefined) {
            const page = exportedPages[node.outputIndex];
            if (page?.ref) {
              dict.set(PDFName.of("Dest"), context.obj([page.ref, PDFName.of("Fit")]));
            }
          }

          const children = createOutlineItems(node.children || [], ref);
          if (children.length) {
            dict.set(PDFName.of("First"), children[0].ref);
            dict.set(PDFName.of("Last"), children[children.length - 1].ref);
            dict.set(PDFName.of("Count"), PDFNumber?.of ? PDFNumber.of(children.length) : context.obj(children.length));
            linkSiblings(children);
          }

          entries.push({ ref, dict });
        }

        return entries;
      };

      const topEntries = createOutlineItems(bookmarkTree, outlineRef);
      if (!topEntries.length) return;

      linkSiblings(topEntries);

      outlineDict.set(PDFName.of("Type"), PDFName.of("Outlines"));
      outlineDict.set(PDFName.of("First"), topEntries[0].ref);
      outlineDict.set(PDFName.of("Last"), topEntries[topEntries.length - 1].ref);
      outlineDict.set(PDFName.of("Count"), PDFNumber?.of ? PDFNumber.of(topEntries.length) : context.obj(topEntries.length));

      pdfDoc.catalog.set(PDFName.of("Outlines"), outlineRef);
      pdfDoc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));

      App.logDiagnosticInfo?.(`Bookmark esportati: ${topEntries.length} voci principali`);
    } catch (error) {
      App.logDiagnosticError?.("Errore esportazione bookmark", error);
      App.showToast?.("PDF esportato, ma bookmark non scritti correttamente", "error");
    }
  };
})(window.PDFStudio);
