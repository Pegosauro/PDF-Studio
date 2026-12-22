/* ==========================================================
   ui/08_export_progress.js
   Popup avanzamento esportazione PDF
   ========================================================== */

(function (App) {
  App.exportProgress = {
    active: false,
    startedAt: null,
    lastPage: 0,
    totalPages: 0
  };

  App.createExportProgressDialog = function createExportProgressDialog() {
    let dialog = document.getElementById("exportProgressDialog");
    if (dialog) return dialog;

    dialog = document.createElement("div");
    dialog.id = "exportProgressDialog";
    dialog.className = "export-progress-backdrop hidden";
    dialog.innerHTML = `
      <div class="export-progress-dialog">
        <h2>Esportazione in corso</h2>
        <div class="export-progress-phase" id="exportProgressPhase">Preparazione...</div>
        <div class="export-progress-meta" id="exportProgressMeta">Pagina 0 di 0</div>
        <div class="export-progress-bar">
          <div class="export-progress-fill" id="exportProgressFill"></div>
        </div>
        <div class="export-progress-percent" id="exportProgressPercent">0%</div>
        <div class="export-progress-note" id="exportProgressNote">Non chiudere questa finestra durante l’esportazione.</div>
      </div>
    `;

    document.body.appendChild(dialog);
    return dialog;
  };

  App.showExportProgress = function showExportProgress(totalPages = 0) {
    const dialog = App.createExportProgressDialog();
    dialog.querySelector("h2").textContent = App.state.isSavingProject ? "Salvataggio PDF" : "Esportazione in corso";
    dialog.querySelector("#exportProgressNote").textContent = "Attendi il completamento prima di chiudere la finestra.";

    App.exportProgress.active = true;
    App.exportProgress.startedAt = Date.now();
    App.exportProgress.totalPages = totalPages;
    App.exportProgress.lastPage = 0;

    dialog.classList.remove("hidden");
    App.setExportBusy(true);
    App.updateExportProgress(0, totalPages, "Preparazione esportazione...");
  };

  App.updateExportProgress = function updateExportProgress(current, total, phase = "") {
    const dialog = App.createExportProgressDialog();

    const safeTotal = Math.max(1, total || App.exportProgress.totalPages || 1);
    const safeCurrent = Math.max(0, Math.min(current || 0, safeTotal));
    const percent = Math.round((safeCurrent / safeTotal) * 100);

    dialog.querySelector("#exportProgressPhase").textContent = phase || "Esportazione...";
    dialog.querySelector("#exportProgressMeta").textContent = `Pagina ${safeCurrent} di ${safeTotal}`;
    dialog.querySelector("#exportProgressFill").style.width = `${percent}%`;
    dialog.querySelector("#exportProgressPercent").textContent = `${percent}%`;

    App.exportProgress.lastPage = safeCurrent;
    App.exportProgress.totalPages = safeTotal;
  };

  App.updateExportPhase = function updateExportPhase(phase, percent = null) {
    const dialog = App.createExportProgressDialog();

    dialog.querySelector("#exportProgressPhase").textContent = phase;

    if (percent !== null) {
      const p = Math.max(0, Math.min(100, Math.round(percent)));
      dialog.querySelector("#exportProgressFill").style.width = `${p}%`;
      dialog.querySelector("#exportProgressPercent").textContent = `${p}%`;
    }
  };

  App.hideExportProgress = function hideExportProgress() {
    const dialog = document.getElementById("exportProgressDialog");
    if (dialog) dialog.classList.add("hidden");

    App.exportProgress.active = false;
    App.setExportBusy(false);
  };

  App.showExportError = function showExportError(error, pageNumber = null, totalPages = null) {
    const dialog = App.createExportProgressDialog();
    dialog.classList.remove("hidden");

    const message = error?.message || String(error || "Errore sconosciuto");
    const pageInfo = pageNumber && totalPages ? `Ultima pagina elaborata: ${pageNumber} di ${totalPages}` : "";

    dialog.querySelector("#exportProgressPhase").textContent = "Esportazione interrotta";
    dialog.querySelector("#exportProgressMeta").textContent = pageInfo || "Errore durante l’esportazione";
    dialog.querySelector("#exportProgressNote").innerHTML = `
      Possibili cause: PDF troppo grande per la memoria disponibile, pagina corrotta o contenuto non copiabile.<br>
      Dettaglio: ${App.escapeHtml ? App.escapeHtml(message) : message}
    `;
    dialog.querySelector("#exportProgressFill").style.width = "100%";
    dialog.querySelector("#exportProgressPercent").textContent = "Errore";

    App.setExportBusy(false);
  };

  App.setExportBusy = function setExportBusy(isBusy) {
    App.state.isExporting = !!isBusy;
    document.body.classList.toggle("is-exporting", !!isBusy);

    document.querySelectorAll("button, input, select, textarea").forEach(element => {
      if (element.closest("#exportProgressDialog")) return;

      if (isBusy) {
        element.dataset.exportPrevDisabled = element.disabled ? "1" : "0";
        element.disabled = true;
      } else {
        if (element.dataset.exportPrevDisabled === "1") {
          element.disabled = true;
        } else {
          element.disabled = false;
        }

        delete element.dataset.exportPrevDisabled;
      }
    });

    if (!isBusy) {
      App.updateSaveControls?.();
      App.updateUndoButton?.();
      App.updatePageControls?.();
    }
  };

  App.exportYield = function exportYield() {
    return new Promise(resolve => setTimeout(resolve, 0));
  };
})(window.PDFStudio);
