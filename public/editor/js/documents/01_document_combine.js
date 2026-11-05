/* Select open tabs and combine copies in their visible order. */
(function (App) {
  App.documents.selectedIds = new Set();
  App.documents.selectionMode = false;
  App.documents.selectionAnchorId = null;
  App.documents.combining = false;

  App.getSelectedDocuments = function getSelectedDocuments() {
    return App.getOpenDocuments().filter(doc => App.documents.selectedIds.has(doc.id) && doc.state.pages.length);
  };

  App.startDocumentSelection = function startDocumentSelection() {
    if (App.documents.combining) return;
    App.documents.selectionMode = true;
    const active = App.getActiveDocument();
    if (active?.state.pages.length) {
      App.documents.selectedIds.add(active.id);
      App.documents.selectionAnchorId = active.id;
    }
    App.updateDocumentCombineUi();
  };

  App.cancelDocumentSelection = function cancelDocumentSelection() {
    if (App.documents.combining) return;
    App.documents.selectionMode = false;
    App.documents.selectedIds.clear();
    App.documents.selectionAnchorId = null;
    App.updateDocumentCombineUi();
    App.els.documentCombineBtn?.focus();
  };

  App.toggleDocumentSelection = function toggleDocumentSelection(id, options = {}) {
    if (App.documents.combining || !App.documents.items.get(id)?.state.pages.length) return;
    if (!App.documents.selectionMode) App.startDocumentSelection();
    const { order, selectedIds, selectionAnchorId } = App.documents;
    if (options.range && order.includes(selectionAnchorId)) {
      const ends = [order.indexOf(selectionAnchorId), order.indexOf(id)].sort((a, b) => a - b);
      order.slice(ends[0], ends[1] + 1).forEach(documentId => {
        if (App.documents.items.get(documentId)?.state.pages.length) selectedIds.add(documentId);
      });
    } else {
      if (selectedIds.has(id)) selectedIds.delete(id);
      else selectedIds.add(id);
      App.documents.selectionAnchorId = id;
    }
    App.updateDocumentCombineUi();
  };

  App.updateDocumentCombineUi = function updateDocumentCombineUi() {
    const { selectionMode, selectedIds, combining } = App.documents;
    const selected = App.getSelectedDocuments();
    const count = selected.length;
    const available = App.getOpenDocuments().filter(doc => doc.state.pages.length).length;
    const help = selectionMode
      ? `${count} file selezionati. Seleziona almeno 2 schede: saranno combinati da sinistra a destra in una nuova scheda. Gli originali restano aperti.`
      : "Seleziona più schede per combinarle in un nuovo PDF. Puoi anche usare Ctrl/Cmd + clic o Maiusc + clic.";
    const button = App.els.documentCombineBtn;
    if (button) {
      button.textContent = combining ? "Combinazione…" : selectionMode ? `Combina (${count})` : "Combina PDF";
      button.disabled = combining || !!App.documents.loadingDocumentId || (selectionMode ? count < 2 : available < 2);
      button.title = available < 2 ? "Apri almeno due file per combinarli" : help;
      button.setAttribute("aria-pressed", String(selectionMode));
    }
    if (App.els.documentCombineCancelBtn) {
      App.els.documentCombineCancelBtn.hidden = !selectionMode;
      App.els.documentCombineCancelBtn.disabled = combining;
    }
    if (App.els.documentCombineStatus) App.els.documentCombineStatus.textContent = selectionMode ? help : "";
    App.els.documentTabsBar?.classList.toggle("document-selection-mode", selectionMode);
    App.els.documentTabsBar?.setAttribute("aria-busy", String(combining));
    App.els.documentTabsList?.querySelectorAll(".document-tab-wrap").forEach(wrapper => {
      const id = wrapper.dataset.documentId;
      const doc = App.documents.items.get(id);
      wrapper.classList.toggle("selected-for-combine", selectionMode && selectedIds.has(id));
      const checkbox = wrapper.querySelector(".document-tab-select");
      if (checkbox) {
        checkbox.hidden = !selectionMode;
        checkbox.checked = selectedIds.has(id);
        checkbox.disabled = combining || !doc?.state.pages.length;
        checkbox.setAttribute("aria-label", `Seleziona per combinare ${doc?.name || "documento"}`);
      }
    });
  };

  App.bindDocumentCombineEvents = function bindDocumentCombineEvents() {
    App.els.documentCombineBtn?.addEventListener("click", () => {
      if (App.documents.selectionMode) void App.combineSelectedDocuments();
      else {
        App.startDocumentSelection();
        App.showToast?.("Seleziona le schede da combinare, poi premi Combina. Ordine: da sinistra a destra.", "info");
      }
    });
    App.els.documentCombineCancelBtn?.addEventListener("click", App.cancelDocumentSelection);
    App.els.documentTabsList?.addEventListener("click", event => {
      const checkbox = event.target.closest(".document-tab-select");
      if (checkbox) App.toggleDocumentSelection(checkbox.dataset.documentId, { range: event.shiftKey });
    });
  };

  App.combineSelectedDocuments = async function combineSelectedDocuments() {
    const documents = App.getSelectedDocuments();
    if (documents.length < 2 || App.documents.combining) return null;
    if (App.documents.loadingDocumentId || App.getOpenDocuments().some(doc => doc.state.isExporting || doc.state.isSavingProject)) {
      App.showToast?.("Attendi la fine dell’operazione in corso", "warning");
      return null;
    }
    App.finishActiveTextEdit?.();
    App.documents.combining = true;
    App.updateDocumentCombineUi();
    const workspaceWasInert = App.els.mainWorkspace?.inert || false;
    const toolbarWasInert = App.els.topbarTools?.inert || false;
    if (App.els.mainWorkspace) App.els.mainWorkspace.inert = true;
    if (App.els.topbarTools) App.els.topbarTools.inert = true;
    let combined = null;
    try {
      const state = App.createFreshDocumentState();
      let copied = 0;
      const total = documents.reduce((sum, doc) => sum + doc.state.pages.length, 0);
      for (const doc of documents) {
        const offset = state.pages.length;
        const pageIds = new Map();
        const sourceIds = new Map();
        for (const page of doc.state.pages) {
          const copy = App.clonePage(page);
          copy.id = App.uid();
          pageIds.set(page.id, copy.id);
          if (!page.blank) {
            const sourceKey = App.getPdfSourceKey(page);
            if (!sourceIds.has(sourceKey)) sourceIds.set(sourceKey, App.uid());
            copy.sourceId = sourceIds.get(sourceKey);
          }
          state.pages.push(copy);
          if (++copied % 12 === 0) {
            App.setStatus?.(`Combinazione: ${copied}/${total} pagine…`);
            await new Promise(resolve => setTimeout(resolve, 0));
          }
        }
        const tree = await App.readDocumentOutline(doc.state);
        // Avoid repeating the filename when the original outline has a single source group.
        const children = tree.length === 1 && tree[0].sourceGroup && tree[0].title === doc.name && !tree[0].pageId
          ? tree[0].children : tree;
        const indexesById = new Map(doc.state.pages.map((page, index) => [page.id, index]));
        const remap = items => (items || []).map(item => {
          const localIndex = item.pageId
            ? (indexesById.get(item.pageId) ?? -1)
            : (item.appPageIndex ?? item.pageIndex ?? -1);
          const valid = Number.isInteger(localIndex) && localIndex >= 0 && localIndex < doc.state.pages.length;
          return {
            ...item,
            id: App.uid(),
            originalKey: undefined,
            pageId: valid ? pageIds.get(doc.state.pages[localIndex].id) : null,
            appPageIndex: valid ? offset + localIndex : null,
            pageIndex: valid ? offset + localIndex : null,
            children: remap(item.children)
          };
        });
        state.bookmarkTree.push({
          id: App.uid(), title: doc.name, sourceGroup: true,
          pageId: state.pages[offset].id, appPageIndex: offset,
          children: remap(children)
        });
      }
      state.outlineItems = App.cloneBookmarkTree(state.bookmarkTree);
      state.outlineDirty = false;
      state.unsavedChanges = true;
      state.selectedPageIndex = 0;
      state.selectedPageIndexes = [0];
      state.lastPageSelectionIndex = 0;
      const baseName = `Combinato (${documents.length} file)`;
      let name = `${baseName}.pdf`, suffix = 2;
      const names = new Set(App.getOpenDocuments().map(doc => doc.name));
      while (names.has(name)) name = `${baseName} ${suffix++}.pdf`;
      combined = await App.createDocumentSession({ name, kind: "pdf", state, activate: false });
      const activated = await App.activateDocumentSession(combined.id, { force: true, refresh: false, fromCombine: true });
      if (!activated) throw new Error("Impossibile aprire il documento combinato");
      App.updateLargePdfMode?.();
      await App.refreshAll?.({ fitPage: true });
      App.requestImmediateLocalBackup?.("combinazione documenti");
      App.setStatus?.(`${documents.length} file combinati · ${total} pagine. Gli originali restano aperti.`);
      App.showToast?.(`Creato “${name}” con ${total} pagine`, "info");
      App.documents.selectionMode = false;
      App.documents.selectedIds.clear();
      App.documents.selectionAnchorId = null;
      return combined;
    } catch (error) {
      App.logDiagnosticError?.("Errore combinazione documenti", error);
      App.showToast?.("Combinazione non completata. I documenti originali sono disponibili; riprova.", "error");
      if (combined && App.documents.activeId !== combined.id) await App.removeDocumentSession(combined.id);
      return null;
    } finally {
      App.documents.combining = false;
      if (App.els.mainWorkspace) App.els.mainWorkspace.inert = workspaceWasInert;
      if (App.els.topbarTools) App.els.topbarTools.inert = toolbarWasInert;
      App.updateDocumentCombineUi();
    }
  };
})(window.PDFStudio);
