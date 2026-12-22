/* A write capability belongs to a single live tab. It never follows an
   inserted page, a project, a backup, or the document clipboard. */
(function (App) {
  const handles = new WeakMap();
  const sources = new WeakMap();
  const targets = new WeakMap();
  const revisions = new WeakMap();
  const byId = id => document.getElementById(id);
  const pdfType = { description: "Documento PDF", accept: { "application/pdf": [".pdf"] } };
  const supported = () => typeof window.showSaveFilePicker === "function";
  const changed = "Il file sul disco è cambiato dopo l’apertura. Salva le modifiche in un altro PDF.";
  const fallback = "Impossibile aggiornare il file. Verifica i permessi o scegli un’altra destinazione.";
  const version = state => revisions.get(state) || 0;
  let timer;

  App.rememberPdfHandle = (file, handle) => handles.set(file, handle);
  App.openDocumentPicker = async () => {
    if (!window.showOpenFilePicker) return App.els.openPdfInput.click();
    try {
      const picked = await window.showOpenFilePicker({
        multiple: true,
        types: [{ description: "PDF, immagini e progetti", accept: {
          ...pdfType.accept, "image/png": [".png"], "image/jpeg": [".jpg", ".jpeg"],
          "image/webp": [".webp"], "image/heic": [".heic", ".heif"],
          "application/octet-stream": [".pdfstudio"]
        }}]
      });
      const files = await Promise.all(picked.map(async handle => {
        const file = await handle.getFile();
        App.rememberPdfHandle(file, handle);
        return file;
      }));
      await App.handleOpenFiles(files);
    } catch (error) {
      if (error.name === "AbortError") return;
      if (error.name === "SecurityError" || error instanceof TypeError) return App.els.openPdfInput.click();
      App.showToast("Apertura non riuscita. Controlla l’accesso al file.", "warning");
    }
  };

  App.prepareSavedPdf = async (file, bytes) => {
    if (!window.crypto?.subtle) return;
    const hash = await App.pdfFingerprint(bytes);
    sources.set(file, { hash });
    return App.restoreSaveLayers(bytes, hash);
  };
  App.notePdfFeatures = (file, info, blocked) => {
    const source = sources.get(file);
    if (source) source.copyOnly = blocked || !!(info?.IsAcroFormPresent || info?.IsXFAPresent || info?.IsSignaturesPresent || info?.IsCollectionPresent);
  };
  App.attachPdfTarget = (session, file) => {
    const handle = handles.get(file);
    const source = sources.get(file);
    if (handle && source && /\.pdf$/i.test(file.name)) targets.set(session, { ...source, handle, saved: false });
  };
  App.detachPdfTarget = () => targets.delete(App.getActiveDocument());
  const sameEntry = (a, b) => a === b || a.isSameEntry(b);
  App.isWorkingPdf = async (handle, except = null) => {
    for (const session of App.getOpenDocuments()) {
      const other = targets.get(session);
      if (other && session !== except && await sameEntry(handle, other.handle)) return true;
    }
    return false;
  };

  const menu = byId("saveChoices");
  const toggle = byId("saveChoicesBtn");
  const save = byId("savePdfBtn");
  const now = byId("saveNowBtn");
  const saveAs = byId("saveAsBtn");
  function hide() {
    menu.classList.add("hidden");
    toggle.setAttribute("aria-expanded", "false");
  }
  App.updateSaveControls = () => {
    const state = App.state;
    const disabled = !state?.pages.length || state.isExporting || state.isSavingProject || !!App.documents?.loadingDocumentId;
    toggle.disabled = saveAs.disabled = disabled;
    save.disabled = now.disabled = disabled || !state.unsavedChanges;
    const target = targets.get(App.getActiveDocument());
    const label = target ? "Salva " + target.handle.name : supported() ? "Salva con nome…" : "Scarica una copia PDF";
    save.title = label;
    save.dataset.tooltip = target ? "Salva" : label;
    if (disabled) hide();
  };
  save.onclick = now.onclick = () => App.savePdf();
  saveAs.onclick = () => App.savePdf({ as: true });
  toggle.onclick = () => {
    if (!menu.classList.contains("hidden")) return hide();
    const box = save.getBoundingClientRect();
    for (const [btn, key] of [[now, "save"], [saveAs, "saveAs"]]) {
      btn.querySelector("kbd").textContent = App.formatShortcut(App.customShortcuts[key]);
    }
    menu.classList.remove("hidden");
    toggle.setAttribute("aria-expanded", "true");
    menu.style.top = box.bottom + 5 + "px";
    menu.style.left = Math.max(4, Math.min(box.left, innerWidth - menu.offsetWidth - 5)) + "px";
    (now.disabled ? saveAs : now).focus();
  };
  document.addEventListener("pointerdown", event => {
    if (!menu.contains(event.target) && !toggle.contains(event.target)) hide();
  });
  menu.addEventListener("focusout", event => {
    if (event.relatedTarget !== toggle && !menu.contains(event.relatedTarget)) hide();
  });
  menu.addEventListener("keydown", event => {
    if (event.key === "Escape") { event.stopPropagation(); hide(); toggle.focus(); }
  });
  window.addEventListener("resize", hide);

  App.cancelPdfAutosave = () => clearTimeout(timer);
  App.schedulePdfAutosave = () => {
    clearTimeout(timer);
    const session = App.getActiveDocument();
    if (!App.getSetting("saveAuto") || !session?.state.unsavedChanges || !targets.get(session)?.saved) return;
    timer = setTimeout(() => {
      if (session !== App.getActiveDocument() || !App.getSetting("saveAuto")) return;
      const state = session.state;
      if (state.drag || state.editingTextAnnId || App.isModalDialogActive() || App.isTextEntryActive() ||
          App.hasOpenCommentComposer?.() || document.hidden) return App.schedulePdfAutosave();
      App.savePdf({ auto: true });
    }, 30000);
  };
  App.notePdfChange = () => {
    revisions.set(App.state, version(App.state) + 1);
    App.schedulePdfAutosave();
  };

  class SaveIssue extends Error {}
  async function read(handle) {
    const file = await handle.getFile();
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { file, bytes, hash: await App.pdfFingerprint(bytes) };
  }

  async function write(handle, result, previous, check, valid) {
    const expected = await App.pdfFingerprint(result.bytes);
    const verification = await App.libs.PDFDocument.load(result.bytes, { updateMetadata: false });
    if (verification.getPageCount() !== result.totalPages) throw new SaveIssue("PDF incompleto. Salvataggio interrotto.");
    if (!valid()) throw new SaveIssue("Il documento è cambiato. Ripeti il salvataggio.");
    const writable = await handle.createWritable({ mode: "exclusive" });
    try {
      await writable.write(result.bytes);

      if (!valid()) throw new SaveIssue("Il documento è cambiato. Ripeti il salvataggio.");
      if (previous.file.size && App.getSetting("saveKeepPrevious")) {
        try { await App.backupPreviousPdf(previous.file, previous.bytes); }
        catch { throw new SaveIssue("Spazio locale insufficiente per la copia di sicurezza. Scegli un nuovo file."); }
      }
      if (check && (await read(handle)).hash !== previous.hash) throw new SaveIssue(changed);
      if (!valid()) throw new SaveIssue("Il documento è cambiato. Ripeti il salvataggio.");
      await writable.close();
    } catch (error) {
      try { await writable.abort(); } catch { /* Already closed or aborted. */ }
      throw error;
    }
    if ((await read(handle)).hash !== expected) throw new SaveIssue("Impossibile verificare il PDF scritto. Controlla il file sul disco.");
    return expected;
  }

  async function permission(handle, auto) {
    const options = { mode: "readwrite" };
    if (!handle.queryPermission) return !auto;
    if (await handle.queryPermission(options) === "granted") return true;
    return !auto && await handle.requestPermission(options) === "granted";
  }

  App.savePdf = async function savePdf({ as = false, auto = false } = {}) {
    hide();
    const state = App.state;
    const session = App.getActiveDocument();
    if (!session || !state.pages.length || state.isSavingProject || state.isExporting || App.documents.loadingDocumentId) return false;
    const target = targets.get(session);
    if (auto && (!target?.saved || !App.getSetting("saveAuto"))) return false;
    if (!auto && (document.activeElement?.dataset?.geometry || document.activeElement?.closest?.("#nativeStyle"))) document.activeElement.blur();
    if (!auto) App.finishActiveTextEdit?.();
    if (!as && !state.unsavedChanges) return false;
    const revision = version(state);
    const valid = () => session === App.getActiveDocument() && state === App.state && revision === version(state);
    const suggestedName = session.name.replace(/\.(pdf|pdfstudio|png|jpe?g|webp|heic|heif)$/i, "") + ".pdf";
    let handle = target?.handle;
    let retry = false;
    let progress = false;
    state.isSavingProject = true;
    App.updateSaveControls();
    try {
      if (!as && target?.copyOnly) throw new SaveIssue("Il PDF contiene protezioni, firme o moduli. La copia potrebbe perdere queste funzionalità. Conserva l’originale.");
      if (as || !handle) {
        handle = supported() ? await window.showSaveFilePicker({ suggestedName, types: [pdfType], excludeAcceptAllOption: true }) : null;
      }
      let previous;
      const check = auto || App.getSetting("saveCheckChanges");
      if (handle) {
        if (!/\.pdf$/i.test(handle.name)) throw new SaveIssue("Scegli un nome con estensione .pdf.");
        const same = target && await sameEntry(handle, target.handle);
        if (same && target.copyOnly) throw new SaveIssue("Per preservare l’originale scegli un altro file.");
        if (!await permission(handle, auto)) throw new SaveIssue(fallback);
        if (await App.isWorkingPdf(handle, session)) throw new SaveIssue("Questo PDF è aperto in un’altra scheda. Scegli un altro file.");
        previous = await read(handle);
        if (same && check && previous.hash !== target.hash) throw new SaveIssue(changed);
        if (previous.file.size && !(same && target.saved) && App.getSetting("saveConfirmOverwrite")) {
          if (auto || !await App.showCustomConfirm("Sostituire «" + handle.name + "» con il documento modificato?", {
            title: "Salva PDF", type: "warning", confirmText: "Sovrascrivi",
            detail: "I salvataggi successivi aggiorneranno questo file. Per conservare l’originale usa Salva con nome."
          })) return false;
        }
      }
      if (!valid()) return false;
      const comments = App.captureCommentExport?.(state.pages.map((_, i) => i));
      const layers = App.getSetting("saveEditable") ? [] : null;
      progress = true;
      const result = await App.createExportPdfBytes(null, handle?.name || suggestedName, { saving: true, layers });
      if (!result?.bytes || !valid()) return false;
      if (!handle) {
        App.downloadBlob(new Blob([result.bytes], { type: "application/pdf" }), suggestedName);
        App.showToast("Download avviato. Verifica la copia prima di chiudere. Il PDF originale resta invariato.", "info");
        App.setStatus("Download avviato · salvataggio sul disco non verificabile");
        return false;
      }
      App.updateExportPhase("Verifica e scrittura del PDF…", 99);
      const hash = await write(handle, result, previous, check, valid);
      targets.set(session, { handle, hash, saved: true });
      App.updateActiveDocumentName(handle.name, "pdf");
      App.confirmCommentExport?.(comments);
      if (layers) {
        try { await App.storeSaveLayers(hash, layers); }
        catch { App.showToast("PDF scritto. Memoria locale insufficiente per riaprire gli elementi modificabili.", "warning"); }
      }
      if (!valid()) return false;
      App.markDocumentClean("salvataggio PDF");
      App.setStatus((auto ? "Salvato automaticamente · " : "Salvato · ") + handle.name);
      return true;
    } catch (error) {
      if (error.name === "AbortError") return false;
      if (!(error instanceof SaveIssue)) App.logDiagnosticError?.("Salvataggio PDF", error);
      if (progress) { App.hideExportProgress(); progress = false; }
      const message = error instanceof SaveIssue ? error.message : fallback;
      App.setStatus("Modifiche non salvate");
      if (auto || as) App.showToast(message, "warning");
      else retry = await App.showCustomConfirm(message, {
        title: "Salvataggio non completato", type: "warning", confirmText: supported() ? "Salva con nome…" : "Scarica copia"
      });
    } finally {
      if (progress) App.hideExportProgress();
      state.isSavingProject = false;
      App.updateSaveControls();
    }
    return retry && valid() ? App.savePdf({ as: true }) : false;
  };
})(window.PDFStudio);
