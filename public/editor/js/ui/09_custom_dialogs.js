/* ==========================================================
   ui/09_custom_dialogs.js
   Popup custom al posto dei popup di sistema
   ========================================================== */

(function (App) {
  App.getFocusableControls = function getFocusableControls(root) {
    return [...root.querySelectorAll('button, input, textarea, select, a[href], [tabindex], [contenteditable="true"]')]
      .filter(node => !node.disabled && !node.inert && node.tabIndex >= 0 && node.getClientRects().length && !node.closest('[inert]'));
  };

  App.trapDialogFocus = function trapDialogFocus(dialog, initialSelector) {
    const active = document.activeElement;
    const returnFocus = active?.closest?.('.object-context-menu, .outline-context-menu, .document-tab-context-menu')?.contextReturnFocus || active;
    const background = [...document.body.children].filter(node => node !== dialog)
      .map(node => ({ node, inert: node.inert }));
    for (const { node } of background) node.inert = true;
    const panel = dialog.querySelector('[role="dialog"]');
    panel.tabIndex = -1;
    const focusFirst = () => (dialog.querySelector(initialSelector) || App.getFocusableControls(dialog)[0] || panel).focus();
    const onKey = event => {
      if (event.key !== 'Tab' || !dialog.isConnected || dialog.inert) return;
      const controls = App.getFocusableControls(dialog);
      const first = controls[0], last = controls.at(-1);
      if (!controls.length || !dialog.contains(document.activeElement) ||
          (event.shiftKey && document.activeElement === first) ||
          (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        (event.shiftKey ? last : first)?.focus();
        if (!controls.length) panel.focus();
      }
    };
    const onFocus = event => {
      if (dialog.isConnected && !dialog.inert && !dialog.contains(event.target)) focusFirst();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocus);
    focusFirst();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocus);
      for (const { node, inert } of background) node.inert = inert;
      if (returnFocus?.isConnected && !returnFocus.closest('[inert]')) returnFocus.focus({ preventScroll: true });
    };
  };

  App.escapeDialogHtml = function escapeDialogHtml(value = "") {
    if (App.escapeHtml) return App.escapeHtml(value);
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  };

  App.getDialogIconSvg = function getDialogIconSvg(type = "info") {
    const icons = {
      info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>',
      warning: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 3.5 19h17L12 4Z"/><path d="M12 9v4"/><path d="M12 16h.01"/></svg>',
      danger: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M9 9l6 6"/><path d="M15 9l-6 6"/></svg>',
      question: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M9.75 9.25A2.45 2.45 0 0 1 12.1 7.8c1.45 0 2.55.92 2.55 2.16 0 1.1-.7 1.68-1.64 2.26-.73.45-1.01.88-1.01 1.58"/><path d="M12 17h.01"/></svg>',
      input: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z"/><path d="m13.5 7.5 3 3"/></svg>',
      export: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 15.5V20h14v-4.5"/></svg>'
    };
    return icons[type] || icons.info;
  };

  App.showCustomDialog = function showCustomDialog(options = {}) {
    const existing = document.getElementById("appCustomDialog");
    if (existing) existing.closeDialog?.();

    const type = options.type || "info";
    const title = options.title || "PDF Studio";
    const message = options.message || "";
    const detail = options.detail || "";
    const hasInput = !!options.input;
    const inputLabel = options.inputLabel || "Nome";
    const defaultValue = String(options.defaultValue ?? "");
    const placeholder = options.placeholder || "";
    const required = options.required !== false;
    const maxLength = Number(options.maxLength || 120);
    const confirmText = options.confirmText || "OK";
    const cancelText = options.cancelText || "Annulla";
    const showCancel = !!options.showCancel || hasInput;
    const closeOnBackdrop = options.closeOnBackdrop !== false;
    const danger = !!options.danger || type === "danger";

    return new Promise(resolve => {
      const dialog = document.createElement("div");
      dialog.id = "appCustomDialog";
      dialog.className = `custom-dialog-backdrop custom-dialog-${type}`;
      dialog.innerHTML = `
        <div class="custom-dialog" role="dialog" aria-modal="true" aria-labelledby="appCustomDialogTitle">
          <div class="custom-dialog-icon" aria-hidden="true">${App.getDialogIconSvg(type)}</div>
          <div class="custom-dialog-content">
            <h2 id="appCustomDialogTitle">${App.escapeDialogHtml(title)}</h2>
            ${message ? `<p>${App.escapeDialogHtml(message)}</p>` : ""}
            ${detail ? `<div class="custom-dialog-detail">${App.escapeDialogHtml(detail)}</div>` : ""}
            ${hasInput ? `
              <label class="custom-dialog-field">
                <span>${App.escapeDialogHtml(inputLabel)}</span>
                <input id="appCustomDialogInput" type="text" maxlength="${maxLength}" value="${App.escapeDialogHtml(defaultValue)}" placeholder="${App.escapeDialogHtml(placeholder)}" autocomplete="off" />
              </label>
              <div class="custom-dialog-error" id="appCustomDialogError" aria-live="polite"></div>
            ` : ""}
            <div class="custom-dialog-actions">
              ${showCancel ? `<button class="btn small ghost" type="button" data-dialog-action="cancel">${App.escapeDialogHtml(cancelText)}</button>` : ""}
              <button class="btn small ${danger ? "danger" : "primary"}" type="button" data-dialog-action="confirm">${App.escapeDialogHtml(confirmText)}</button>
            </div>
          </div>
        </div>`;

      let releaseFocus;
      const finish = result => {
        document.removeEventListener("keydown", onKeyDown);
        dialog.remove();
        releaseFocus?.();
        resolve(result);
      };

      const confirm = () => {
        const input = dialog.querySelector("#appCustomDialogInput");
        if (hasInput) {
          const value = String(input?.value || "").trim();
          if (required && !value) {
            const error = dialog.querySelector("#appCustomDialogError");
            if (error) error.textContent = options.requiredMessage || "Inserisci un valore valido.";
            input?.focus();
            return;
          }
          finish({ confirmed: true, value });
          return;
        }
        finish({ confirmed: true, value: null });
      };

      const cancel = () => finish({ confirmed: false, value: null });
      dialog.closeDialog = cancel;

      const onKeyDown = event => {
        if (event.key === "Escape") {
          event.preventDefault();
          cancel();
        }
        if (event.key === "Enter" && (!hasInput || event.target?.id === "appCustomDialogInput")) {
          event.preventDefault();
          confirm();
        }
      };

      let backdropPointerStarted = false;

      dialog.addEventListener("pointerdown", event => {
        backdropPointerStarted = event.target === dialog;
      });

      dialog.addEventListener("click", event => {
        const action = event.target.closest("[data-dialog-action]")?.dataset.dialogAction;
        const isBackdropClick = event.target === dialog && backdropPointerStarted;
        backdropPointerStarted = false;

        if (action === "cancel" || (closeOnBackdrop && isBackdropClick)) cancel();
        if (action === "confirm") confirm();
      });

      document.body.appendChild(dialog);
      releaseFocus = App.trapDialogFocus(dialog, hasInput ? '#appCustomDialogInput' : '[data-dialog-action="confirm"]');
      document.addEventListener("keydown", onKeyDown);

      requestAnimationFrame(() => {
        const input = dialog.querySelector("#appCustomDialogInput");
        if (input) {
          input.focus();
          input.select();
          return;
        }
        dialog.querySelector('[data-dialog-action="confirm"]')?.focus();
      });
    });
  };

  App.showCustomAlert = async function showCustomAlert(message, options = {}) {
    await App.showCustomDialog({
      type: options.type || "info",
      title: options.title || "Avviso",
      message,
      detail: options.detail || "",
      confirmText: options.confirmText || "OK",
      showCancel: false
    });
  };

  App.showCustomConfirm = async function showCustomConfirm(message, options = {}) {
    const result = await App.showCustomDialog({
      type: options.type || "question",
      title: options.title || "Conferma azione",
      message,
      detail: options.detail || "",
      confirmText: options.confirmText || "Conferma",
      cancelText: options.cancelText || "Annulla",
      showCancel: true,
      danger: !!options.danger
    });
    return !!result.confirmed;
  };

  App.showCustomPrompt = async function showCustomPrompt(message, defaultValue = "", options = {}) {
    const result = await App.showCustomDialog({
      type: options.type || "input",
      title: options.title || message || "Inserisci valore",
      message: options.message || "",
      detail: options.detail || "",
      input: true,
      inputLabel: options.inputLabel || message || "Valore",
      defaultValue,
      placeholder: options.placeholder || "",
      required: options.required !== false,
      maxLength: options.maxLength || 120,
      requiredMessage: options.requiredMessage || "Inserisci un valore valido.",
      confirmText: options.confirmText || "Conferma",
      cancelText: options.cancelText || "Annulla"
    });
    return result.confirmed ? result.value : null;
  };


  App.showExportOptionsDialog = function showExportOptionsDialog(options = {}) {
    App.closeCommentWorkspace?.();
    const existing = document.getElementById("appExportDialog");
    if (existing) existing.closeDialog?.();

    const suggestedBaseName = App.sanitizeExportBaseName?.(options.suggestedBaseName || "pdf_modificato") || "pdf_modificato";
    const pageCount = Math.max(1, Number(options.pageCount || 1));
    const indexes = App.getExportPageIndexes(options.pageIndexes);
    const notes = App.getCommentExportSummary?.(indexes);
    const firstRect = App.getVisibleRect(App.state.pages[indexes[0]]);
    const initialSize = { width: Math.max(1, Math.round(firstRect.w * 2)), height: Math.max(1, Math.round(firstRect.h * 2)) };

    return new Promise(resolve => {
      const dialog = document.createElement("div");
      dialog.id = "appExportDialog";
      dialog.className = "custom-dialog-backdrop custom-dialog-export";
      dialog.innerHTML = `
        <div class="custom-dialog export-options-dialog" role="dialog" aria-modal="true" aria-labelledby="appExportDialogTitle">
          <div class="custom-dialog-icon" aria-hidden="true">${App.getDialogIconSvg("export")}</div>
          <div class="custom-dialog-content">
            <h2 id="appExportDialogTitle">Esporta</h2>
            <p>Scegli formato e nome file, poi salva nei Download oppure scegli la destinazione.</p>
            <div class="export-options-grid">
              <label class="custom-dialog-field export-name-field">
                <span>Nome file</span>
                <input id="exportFileNameInput" type="text" maxlength="140" value="${App.escapeDialogHtml(suggestedBaseName)}" autocomplete="off" />
              </label>

              <div class="export-format-field">
                <span class="export-options-label">Formato</span>
                <div class="export-format-toggle" role="radiogroup" aria-label="Formato esportazione">
                  <button type="button" role="radio" aria-checked="true" class="active" data-export-format="pdf">.PDF</button>
                  <button type="button" role="radio" aria-checked="false" data-export-format="png">.PNG</button>
                  <button type="button" role="radio" aria-checked="false" data-export-format="jpg">.JPG</button>
                </div>
              </div>

              <div class="export-image-size hidden" id="exportImageSizeField">
                <span class="export-options-label">Dimensioni immagine · Proporzioni vincolate</span>
                <div class="export-image-size-fields">
                  <label class="custom-dialog-field"><span>Larghezza (px)</span>
                    <input id="exportImageWidth" type="number" min="1" max="16384" step="1" value="${initialSize.width}" />
                  </label>
                  <label class="custom-dialog-field"><span>Altezza (px)</span>
                    <input id="exportImageHeight" type="number" min="1" max="16384" step="1" value="${initialSize.height}" />
                  </label>
                </div>
                <div class="hint">Testi e vettori renderizzati direttamente alla risoluzione scelta. Le foto mantengono il dettaglio disponibile nell’originale. PNG senza compressione con perdita; JPG alla qualità selezionata.</div>
                ${pageCount > 1 ? '<div class="hint" id="exportImageSizeNote">Dimensioni della prima pagina. Ogni pagina conserva le proprie proporzioni.</div>' : ''}
              </div>

              <label class="custom-dialog-field export-quality-field hidden" id="exportJpgQualityField">
                <span>Qualità JPG</span>
                <select id="exportJpgQualitySelect">
                  <option value="1" selected>Massima</option>
                  <option value="0.92">Alta</option>
                  <option value="0.8">Media</option>
                  <option value="0.65">Compatta</option>
                </select>
              </label>

              <div class="custom-dialog-detail export-folder-note">
                <strong>Esporta</strong> salva nei Download. <strong>Esporta in…</strong> permette di scegliere il file o la cartella.
                ${pageCount > 1 ? `<br>${pageCount} pagine selezionate: PDF unico, immagini esportate una per pagina.` : ""}
              </div>

              <p class="hint" id="exportCommentSummary" hidden></p>
              <div class="custom-dialog-error" id="exportDialogError" aria-live="polite"></div>
            </div>
            <div class="custom-dialog-actions">
              <button class="btn small ghost" type="button" data-export-action="cancel">Annulla</button>
              <button class="btn small" type="button" data-export-action="save-as">Esporta in…</button>
              <button class="btn small primary" type="button" data-export-action="confirm">Esporta</button>
            </div>
          </div>
        </div>`;

      let selectedFormat = "pdf";
      let imageAxis = 'width';
      let sizeChanged = false;
      let backdropPointerStarted = false;

      let releaseFocus;
      const finish = result => {
        document.removeEventListener("keydown", onKeyDown);
        dialog.remove();
        releaseFocus?.();
        resolve(result);
      };

      const updateCommentSummary = () => {
        const status = dialog.querySelector("#exportCommentSummary");
        status.hidden = !notes?.drafts && (!notes?.comments || selectedFormat !== "pdf");
        status.textContent = [
          notes?.comments && selectedFormat === "pdf" ? `Commenti aggiunti inclusi: ${notes.comments}.` : "",
          notes?.drafts ? `Bozze non esportate: ${notes.drafts}.` : ""
        ].filter(Boolean).join(" ");
      };
      updateCommentSummary();

      const setFormat = format => {
        selectedFormat = ["pdf", "png", "jpg"].includes(format) ? format : "pdf";
        updateCommentSummary();
        dialog.querySelectorAll("[data-export-format]").forEach(button => {
          button.classList.toggle("active", button.dataset.exportFormat === selectedFormat);
          button.setAttribute('aria-checked', String(button.dataset.exportFormat === selectedFormat));
        });
        dialog.querySelector("#exportJpgQualityField")?.classList.toggle("hidden", selectedFormat !== "jpg");
        dialog.querySelector('#exportImageSizeField').classList.toggle('hidden', selectedFormat === 'pdf');
      };

      const readImageSize = () => ({
        axis: imageAxis,
        pixels: Number(dialog.querySelector(imageAxis === 'height' ? '#exportImageHeight' : '#exportImageWidth').value)
      });
      dialog.querySelectorAll('#exportImageWidth, #exportImageHeight').forEach(input => {
        input.addEventListener('input', () => {
          imageAxis = input.id === 'exportImageHeight' ? 'height' : 'width';
          sizeChanged = true;
          const pixels = Number(input.value);
          const error = dialog.querySelector('#exportDialogError');
          error.textContent = '';
          if (Number.isInteger(pixels) && pixels > 0) {
            const other = dialog.querySelector(imageAxis === 'width' ? '#exportImageHeight' : '#exportImageWidth');
            other.value = Math.max(1, Math.round(pixels * (imageAxis === 'width' ? firstRect.h / firstRect.w : firstRect.w / firstRect.h)));
          }
          const note = dialog.querySelector('#exportImageSizeNote');
          if (note) note.textContent = `${imageAxis === 'width' ? 'Larghezza' : 'Altezza'} uguale per tutte le pagine; l’altro lato si adatta alle proporzioni di ciascuna.`;
        });
      });

      const confirm = async (destination = "download") => {
        const nameInput = dialog.querySelector("#exportFileNameInput");
        const error = dialog.querySelector("#exportDialogError");
        const baseName = App.sanitizeExportBaseName?.(nameInput?.value || "") || String(nameInput?.value || "").trim();

        if (!baseName) {
          if (error) error.textContent = "Inserisci un nome file valido.";
          nameInput?.focus();
          return;
        }

        if (selectedFormat !== 'pdf') {
          try {
            for (const index of indexes) {
              const rect = App.getVisibleRect(App.state.pages[index]);
              App.getImageExportSize(rect.w, rect.h, { scale: 2, imageSize: sizeChanged ? readImageSize() : null });
            }
          } catch (err) {
            error.textContent = err.message;
            return;
          }
        }
        finish({
          confirmed: true,
          format: selectedFormat,
          baseName,
          jpgQuality: Number(dialog.querySelector("#exportJpgQualitySelect")?.value || 1),
          imageSize: sizeChanged ? readImageSize() : null,
          destination
        });
      };

      const cancel = () => finish({ confirmed: false });
      dialog.closeDialog = cancel;

      const onKeyDown = event => {
        const formatButton = event.target.closest?.('[data-export-format]');
        if (formatButton && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          const buttons = [...dialog.querySelectorAll('[data-export-format]')];
          const direction = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1;
          const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (buttons.indexOf(formatButton) + direction + buttons.length) % buttons.length;
          setFormat(buttons[index].dataset.exportFormat);
          buttons[index].focus();
        }
        if (event.key === "Escape") {
          event.preventDefault();
          cancel();
        }
        if (event.key === "Enter" && event.target?.id === "exportFileNameInput") {
          event.preventDefault();
          confirm("download");
        }
      };

      dialog.addEventListener("pointerdown", event => {
        backdropPointerStarted = event.target === dialog;
      });

      dialog.addEventListener("click", event => {
        const formatButton = event.target.closest("[data-export-format]");
        if (formatButton) {
          setFormat(formatButton.dataset.exportFormat);
          return;
        }

        const action = event.target.closest("[data-export-action]")?.dataset.exportAction;
        const isBackdropClick = event.target === dialog && backdropPointerStarted;
        backdropPointerStarted = false;

        if (action === "cancel" || isBackdropClick) cancel();
        if (action === "confirm") confirm("download");
        if (action === "save-as") confirm("picker");
      });

      document.body.appendChild(dialog);
      releaseFocus = App.trapDialogFocus(dialog, '#exportFileNameInput');
      document.addEventListener("keydown", onKeyDown);
      requestAnimationFrame(() => {
        const input = dialog.querySelector("#exportFileNameInput");
        input?.focus();
        input?.select();
      });
    });
  };

})(window.PDFStudio);
