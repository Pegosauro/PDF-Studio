/* ==========================================================
   pages/02_pages_selection.js
   Selezione multipla pagine
   ========================================================== */

(function (App) {
  App.activatePagePreviewSelection = function activatePagePreviewSelection() {
    App.state.pagePreviewSelectionActive = App.getSelectedPageIndexes().length > 0;
  };

  App.deactivatePagePreviewSelection = function deactivatePagePreviewSelection() {
    App.state.pagePreviewSelectionActive = false;
  };

  App.getSelectedPageIndexes = function getSelectedPageIndexes() {
    const valid = App.state.selectedPageIndexes
      .filter(index => index >= 0 && index < App.state.pages.length);

    if (!valid.length && App.state.selectedPageIndex >= 0) {
      return [App.state.selectedPageIndex];
    }

    return [...new Set(valid)].sort((a, b) => a - b);
  };

  App.isPageSelected = function isPageSelected(index) {
    return App.getSelectedPageIndexes().includes(index);
  };

  App.setSinglePageSelection = function setSinglePageSelection(index) {
    if (!App.state.pages.length) {
      App.state.selectedPageIndex = -1;
      App.state.selectedPageIndexes = [];
      App.state.lastPageSelectionIndex = -1;
      return;
    }

    const safeIndex = App.clamp(index, 0, App.state.pages.length - 1);

    App.state.selectedPageIndex = safeIndex;
    App.state.selectedPageIndexes = [safeIndex];
    App.state.lastPageSelectionIndex = safeIndex;
    App.state.selectedAnnId = null;
    App.state.selectedAnnIds = [];
    App.state.selectedNativePdfObjectId = null;
    App.state.selectedNativePdfObjectIds = [];
  };

  App.togglePageSelection = function togglePageSelection(index) {
    if (index < 0 || index >= App.state.pages.length) return;

    const current = new Set(App.getSelectedPageIndexes());

    if (current.has(index) && current.size > 1) {
      current.delete(index);
    } else {
      current.add(index);
    }

    App.state.selectedPageIndexes = [...current].sort((a, b) => a - b);
    App.state.selectedPageIndex = index;
    App.state.lastPageSelectionIndex = index;
    App.state.selectedAnnId = null;
    App.state.selectedAnnIds = [];
    App.state.selectedNativePdfObjectId = null;
    App.state.selectedNativePdfObjectIds = [];
  };

  App.selectPageRange = function selectPageRange(index) {
    if (index < 0 || index >= App.state.pages.length) return;

    const anchor = App.state.lastPageSelectionIndex >= 0
      ? App.state.lastPageSelectionIndex
      : App.state.selectedPageIndex;

    const start = Math.min(anchor, index);
    const end = Math.max(anchor, index);

    App.state.selectedPageIndexes = [];

    for (let i = start; i <= end; i++) {
      App.state.selectedPageIndexes.push(i);
    }

    App.state.selectedPageIndex = index;
    App.state.selectedAnnId = null;
    App.state.selectedAnnIds = [];
    App.state.selectedNativePdfObjectId = null;
    App.state.selectedNativePdfObjectIds = [];
  };

  App.handlePageThumbClick = async function handlePageThumbClick(event, index) {
    if (event.shiftKey) {
      App.selectPageRange(index);
      App.activatePagePreviewSelection();
      App.updateThumbSelection?.();
      await App.renderCurrentPage();
      App.scheduleLocalBackup?.();
      return;
    }

    if (event.ctrlKey || event.metaKey) {
      App.togglePageSelection(index);
      App.activatePagePreviewSelection();
      App.updateThumbSelection?.();
      await App.renderCurrentPage();
      App.scheduleLocalBackup?.();
      return;
    }

    App.setSinglePageSelection(index);
    App.activatePagePreviewSelection();
    await App.selectPage(index, true);
  };

  App.ensurePageContextSelection = async function ensurePageContextSelection(index) {
    if (!App.isPageSelected(index)) {
      App.setSinglePageSelection(index);
      App.updateThumbSelection?.();
      App.state.fitZoom = App.getFitZoom();
      App.state.zoom = App.state.fitZoom;
      await App.renderCurrentPage();
    }
  };

  App.reindexSelectedPagesAfterDelete = function reindexSelectedPagesAfterDelete(preferredIndex = 0) {
    if (!App.state.pages.length) {
      App.setSinglePageSelection(-1);
      return;
    }

    const safeIndex = App.clamp(preferredIndex, 0, App.state.pages.length - 1);
    App.setSinglePageSelection(safeIndex);
  };
})(window.PDFStudio);
