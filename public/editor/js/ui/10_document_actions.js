/* ==========================================================
   ui/10_document_actions.js
   Chiusura lavoro corrente
   ========================================================== */

(function (App) {
  App.showCloseDocumentDialog = function showCloseDocumentDialog() {
    const existing = document.getElementById("appCloseDocumentDialog");
    if (existing) existing.closeDialog?.();

    return new Promise(resolve => {
      const dialog = document.createElement("div");
      dialog.id = "appCloseDocumentDialog";
      dialog.className = "custom-dialog-backdrop custom-dialog-warning";
      dialog.innerHTML = `
        <div class="custom-dialog close-document-dialog" role="dialog" aria-modal="true" aria-labelledby="appCloseDocumentDialogTitle">
          <div class="custom-dialog-icon" aria-hidden="true">${App.getDialogIconSvg?.("warning") || ""}</div>
          <div class="custom-dialog-content close-document-content">
            <h2 id="appCloseDocumentDialogTitle">Chiudi documento</h2>
            <p>Il documento contiene modifiche non salvate.</p>
            <div class="custom-dialog-detail close-document-detail">
              <strong>Prima di chiudere</strong>
              <span>Vuoi salvare le modifiche prima di chiudere?</span>
            </div>
            <div class="custom-dialog-actions close-document-actions">
              <div class="close-document-actions-left">
                <button class="btn small ghost" type="button" data-close-action="cancel">Annulla</button>
                <button class="btn small ghost danger close-document-discard" type="button" data-close-action="discard">Chiudi senza salvare</button>
              </div>
              <div class="close-document-actions-right">
                <button class="btn small primary" type="button" data-close-action="save">Salva</button>
              </div>
            </div>
          </div>
        </div>`;

      let backdropPointerStarted = false;
      let releaseFocus;
      const finish = action => {
        document.removeEventListener("keydown", onKeyDown);
        dialog.remove();
        releaseFocus?.();
        resolve(action);
      };
      const onKeyDown = event => {
        if (event.key === "Escape") {
          event.preventDefault();
          finish("cancel");
        }
      };
      dialog.closeDialog = () => finish('cancel');

      dialog.addEventListener("pointerdown", event => {
        backdropPointerStarted = event.target === dialog;
      });

      dialog.addEventListener("click", event => {
        const action = event.target.closest("[data-close-action]")?.dataset.closeAction;
        const isBackdropClick = event.target === dialog && backdropPointerStarted;
        backdropPointerStarted = false;
        if (action) finish(action);
        else if (isBackdropClick) finish("cancel");
      });

      document.body.appendChild(dialog);
      releaseFocus = App.trapDialogFocus?.(dialog, '[data-close-action="cancel"]');
      document.addEventListener("keydown", onKeyDown);
      requestAnimationFrame(() => dialog.querySelector('[data-close-action="cancel"]')?.focus());
    });
  };

  App.resetWorkspaceAfterClose = async function resetWorkspaceAfterClose() {
    const activeDocument = App.getActiveDocument?.();
    if (activeDocument) {
      await App.removeDocumentSession?.(activeDocument.id);
      App.localBackup.suspended = false;
      if (!App.getActiveDocument?.()) App.setStatus?.("Documento chiuso");
      App.showToast?.("Documento chiuso", "info");
      return;
    }

    await App.resetProjectWorkspace?.();
    App.localBackup.suspended = false;
    App.clearPdfCache?.();
    App.state.tool = "select";
    App.state.firstPoint = null;
    App.state.livePreviewPoint = null;
    App.state.pendingImageData = null;
    App.state.selectionBox = null;
    App.state.activeGroupId = null;
    App.state.outlineDirty = true;
    App.updateGroupEditModeChrome?.();
    await App.refreshAll?.();
    App.setStatus?.("Documento chiuso");
    App.showToast?.("Documento chiuso", "info");
  };

  App.closeCurrentDocument = async function closeCurrentDocument() {
    if (App.documents?.loadingDocumentId === App.documents?.activeId) {
      App.showToast?.("Attendi il completamento dell’apertura del file", "warning");
      return false;
    }
    if (App.state.isExporting || App.state.isSavingProject) {
      App.showToast?.("Attendi la fine del salvataggio o dell’esportazione", "warning");
      return false;
    }
    if (!App.state.pages.length) return false;

    App.finishActiveTextEdit?.();
    if (!App.hasDocumentChanges?.()) {
      await App.resetWorkspaceAfterClose?.();
      return true;
    }

    const action = await App.showCloseDocumentDialog?.();
    if (!action || action === "cancel") return false;

    if (action === "save") {
      const current = App.state;
      if (!await App.savePdf?.() || current !== App.state || App.hasDocumentChanges?.()) return false;
      await App.resetWorkspaceAfterClose?.();
      return true;
    }

    if (action === "discard") {
      await App.clearLocalBackup?.(false);
      await App.resetWorkspaceAfterClose?.();
      return true;
    }

    return false;
  };
})(window.PDFStudio);
