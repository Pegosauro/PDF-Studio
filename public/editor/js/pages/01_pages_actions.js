/* ==========================================================
   pages/01_pages_actions.js
   Azioni su pagine
   ========================================================== */

(function (App) {
  App.movePage = function movePage(from, to) {
    if (
      from === to ||
      from < 0 ||
      to < 0 ||
      from >= App.state.pages.length ||
      to >= App.state.pages.length
    ) {
      return;
    }

    App.pushHistory("riordino pagine");

    const [page] = App.state.pages.splice(from, 1);
    App.state.pages.splice(to, 0, page);
    App.state.selectedPageIndex = to;
  };

  App.createBlankPage = function createBlankPage() {
    return {
      id: App.uid(),
      sourceName: "Pagina vuota",
      sourceBytes: null,
      sourcePageIndex: 0,
      width: 595.28,
      height: 841.89,
      rotation: 0,
      crop: null,
      draftCrop: null,
      annotations: [],
      blank: true,
      thumbVersion: 1,
      thumbRenderedVersion: -1
    };
  };

  App.addBlankPage = function addBlankPage(position = "end", referenceIndex = App.state.selectedPageIndex) {
    App.ensureActiveDocumentSession?.({ force: true, name: "Nuovo documento", kind: "blank" });
    App.pushHistory("aggiunta pagina vuota");

    let insertIndex = App.state.pages.length;

    if (position === "before") insertIndex = App.clamp(referenceIndex, 0, App.state.pages.length);
    if (position === "after") insertIndex = App.clamp(referenceIndex + 1, 0, App.state.pages.length);

    App.state.pages.splice(insertIndex, 0, App.createBlankPage());
    App.setSinglePageSelection(insertIndex);
  };

  App.duplicateCurrentPage = function duplicateCurrentPage() {
    const indexes = App.getSelectedPageIndexes();
    if (!indexes.length) return;

    App.pushHistory("duplicazione pagine");

    const copies = indexes.map(index => {
      const copy = App.clonePage(App.state.pages[index]);
      const groupMap = new Map();

      copy.id = App.uid();
      copy.annotations = copy.annotations.map(annotation => {
        const cloned = App.cloneAnnotation?.(annotation) || { ...annotation };
        cloned.id = App.uid();

        if (cloned.groupId) {
          if (!groupMap.has(cloned.groupId)) groupMap.set(cloned.groupId, App.uid());
          cloned.groupId = groupMap.get(cloned.groupId);
        }

        return cloned;
      });
      copy.thumbVersion = 1;
      copy.thumbRenderedVersion = -1;
      return copy;
    });

    const insertIndex = Math.max(...indexes) + 1;
    App.state.pages.splice(insertIndex, 0, ...copies);

    App.state.selectedPageIndexes = copies.map((_, offset) => insertIndex + offset);
    App.state.selectedPageIndex = insertIndex;
    App.state.lastPageSelectionIndex = insertIndex;
    App.state.selectedAnnId = null;
    App.state.selectedAnnIds = [];
    App.state.selectedNativePdfObjectId = null;
    App.state.selectedNativePdfObjectIds = [];
    App.setStatus?.(copies.length > 1 ? `${copies.length} pagine duplicate` : "Pagina duplicata");
  };

  App.deletePage = async function deletePage(index = App.state.selectedPageIndex) {
    const indexes = App.getSelectedPageIndexes();
    const targets = indexes.length > 1 ? indexes : [index];

    const validTargets = [...new Set(targets)]
      .filter(i => i >= 0 && i < App.state.pages.length)
      .sort((a, b) => b - a);

    if (!validTargets.length) return false;

    if (App.getSetting?.("confirmDeletePages") !== false) {
      const confirmed = await App.showCustomConfirm?.(
        validTargets.length > 1
          ? `Vuoi eliminare ${validTargets.length} pagine selezionate?`
          : "Vuoi eliminare questa pagina?",
        {
          title: validTargets.length > 1 ? "Elimina pagine" : "Elimina pagina",
          confirmText: "Elimina",
          type: "danger",
          danger: true
        }
      );
      if (!confirmed) return false;
    }

    App.pushHistory(validTargets.length > 1 ? "eliminazione pagine selezionate" : "eliminazione pagina");

    const preferredIndex = Math.min(...validTargets);

    validTargets.forEach(i => {
      const [removed] = App.state.pages.splice(i, 1);
      if (removed) App.removeThumbById?.(removed.id);
    });

    App.reindexSelectedPagesAfterDelete(preferredIndex);
    App.state.selectedAnnId = null;
    App.state.selectedAnnIds = [];
    App.state.selectedNativePdfObjectId = null;
    App.state.selectedNativePdfObjectIds = [];
    return true;
  };
})(window.PDFStudio);
