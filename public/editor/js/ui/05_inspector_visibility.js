/* ==========================================================
   ui/05_inspector_visibility.js
   Pannello proprietà contestuale
   ========================================================== */

(function (App) {
  App.getAnnotationDisplayName = function getAnnotationDisplayName(ann) {
    if (!ann) return "Nessun oggetto";
    if (ann.dimension) return ann.dimension.mode === "area" ? "Area rettangolare" : "Quota";

    const labels = {
      text: "Testo",
      rect: "Rettangolo",
      ellipse: "Cerchio / Ellisse",
      line: "Linea",
      arrow: "Freccia",
      highlight: "Evidenziazione",
      image: "Immagine",
      freehand: "Disegno",
      comment: "Commento PDF"
    };

    return labels[ann.type] || "Elemento";
  };

  App.updateInspectorVisibility = function updateInspectorVisibility() {
    const sections = document.querySelectorAll("[data-inspector-section]");
    const selected = App.selectedAnnotations?.() || [];
    const ann = selected.length === 1 ? selected[0] : App.selectedAnnotation();
    const tool = App.state.tool;
    const nativeSelected = tool === "pdf-object"
      ? App.getSelectedNativePdfObjects?.() || []
      : [];

    const show = new Set();

    if (App.els.inspectorPanel) {
      App.els.inspectorPanel.classList.toggle("library-open", !!App.state.libraryOpen);
    }

    if (App.els.libraryPanel) {
      App.els.libraryPanel.classList.toggle("hidden", !App.state.libraryOpen);
    }

    if (App.state.libraryOpen) {
      App.updateCommentWorkspace?.(false);
      sections.forEach(section => section.classList.add("inspector-hidden"));
      App.renderLibraryPanel?.();
      return;
    }

    if (App.isCommentListPinned?.()) {
      show.add("comment");
      if (ann?.type === "comment") show.add("actions");
    } else if (nativeSelected.length) {
      show.add("pdf-object");
    } else if (selected.length > 1) {
      show.add("selected");
      show.add("align");
      show.add("actions");
    } else if (ann) {
      if (ann.type === "text") {
        show.add("text");
        show.add("rotation");
        show.add("actions");
      } else if (["rect", "ellipse"].includes(ann.type)) {
        show.add("shape");
        show.add("rotation");
        show.add("actions");
      } else if (ann.type === "highlight") {
        show.add("highlight");
        show.add("actions");
      } else if (ann.type === "image") {
        show.add("image");
        show.add("rotation");
        show.add("actions");
      } else if (["line", "arrow"].includes(ann.type)) {
        show.add(ann.dimension ? "measure" : "line");
        show.add("actions");
      } else if (ann.type === "freehand") {
        show.add("freehand");
        show.add("rotation");
        show.add("actions");
      } else if (ann.type === "comment") {
        show.add("comment");
        show.add("actions");
      }
    } else {
      show.add(tool === "measure" ? "measure" : "tool");

      if (tool === "crop") {
        show.add("crop");
      } else if (tool === "text") {
        show.add("text");
      } else if (["rect", "ellipse"].includes(tool)) {
        show.add("shape");
      } else if (["line", "arrow"].includes(tool)) {
        show.add("line");
      } else if (tool === "highlight") {
        show.add("highlight");
      } else if (tool === "image") {
        show.add("image");
      } else if (tool === "freehand") {
        show.add("freehand");
      } else if (tool === "comment") {
        show.add("comment");
      }
    }

    sections.forEach(section => {
      const key = section.dataset.inspectorSection;
      section.classList.toggle("inspector-hidden", !show.has(key));
    });

    if (show.has("measure")) App.syncMeasurePanel?.(ann);
    App.updateCommentWorkspace?.(show.has("comment"));
    App.updateSelectedObjectLabel?.(ann, selected.length);
    App.updateToolInspectorTitle?.(tool);
    App.updateRotationInput?.(selected.length === 1 ? ann : null);
    App.syncImageEffectControls?.(show.has("image") ? ann : null);
    App.updateTextBoxControlState?.();
    App.syncInspectorTextControls?.();
    App.autoResizeInspectorTextArea?.();
    App.updateInspectorActionButtons?.(selected);
    App.updateNativePdfInspector?.(nativeSelected);
  };


  App.updateInspectorActionButtons = function updateInspectorActionButtons(selected = App.selectedAnnotations?.() || []) {
    const count = selected.length;
    const groupBtn = App.els?.groupAnnBtn;
    const ungroupBtn = App.els?.ungroupAnnBtn;
    const saveBtn = App.els?.saveSelectionLibraryBtn;
    const deleteBtn = App.els?.deleteAnnBtn;

    const hasSelection = count > 0;
    const wholeGroupId = App.getSelectedWholeGroupId?.();
    const hasGroupedSelection = selected.some(ann => !!ann?.groupId);

    if (groupBtn) {
      groupBtn.disabled = count < 2;
      groupBtn.classList.toggle("action-disabled", groupBtn.disabled);
    }

    if (ungroupBtn) {
      ungroupBtn.disabled = count < 2 || (!wholeGroupId && !hasGroupedSelection) || !!App.state.activeGroupId;
      ungroupBtn.classList.toggle("action-disabled", ungroupBtn.disabled);
    }

    if (saveBtn) {
      saveBtn.disabled = !hasSelection;
      saveBtn.classList.toggle("action-disabled", saveBtn.disabled);
    }

    if (deleteBtn) {
      deleteBtn.disabled = !hasSelection;
      deleteBtn.classList.toggle("action-disabled", deleteBtn.disabled);
    }
  };

  App.getToolDisplayInfo = function getToolDisplayInfo(tool) {
    const data = {
      measure: { title: "Misure e quote", hint: "Indica due punti sulla tavola." },
      select: {
        title: "Seleziona / Sposta",
        hint: "Seleziona gli oggetti oppure trascina sul testo originale del PDF per copiarlo."
      },
      "pdf-object": {
        title: "Oggetti PDF originali",
        hint: "Seleziona testi, immagini e grafica del PDF. Ctrl+A seleziona tutti gli oggetti modificabili della pagina."
      },
      crop: {
        title: "Ritaglia",
        hint: "Regola il riquadro e premi Conferma ritaglio."
      },
      text: {
        title: "Testo",
        hint: "Clicca sulla pagina per inserire un testo."
      },
      image: {
        title: "Immagine",
        hint: "Scegli PNG/JPG/WEBP e clicca sulla pagina per inserirla."
      },
      highlight: {
        title: "Evidenzia",
        hint: "Seleziona il testo originale del PDF da evidenziare."
      },
      comment: {
        title: "Commento PDF",
        hint: "Clicca sulla pagina per inserire una nota standard, leggibile anche negli altri programmi PDF."
      },
      rect: {
        title: "Rettangolo",
        hint: "Primo click per il punto iniziale, secondo click per il punto finale."
      },
      ellipse: {
        title: "Cerchio / Ellisse",
        hint: "Primo click per il punto iniziale, secondo click per il punto finale. Usa Shift per un cerchio perfetto."
      },
      line: {
        title: "Linea",
        hint: "Primo click per il punto iniziale, secondo click per il punto finale. Usa Shift per vincolare orizzontale/verticale."
      },
      arrow: {
        title: "Freccia",
        hint: "Primo click per il punto iniziale, secondo click per il punto finale. Usa Shift per vincolare orizzontale/verticale."
      },
      freehand: {
        title: "Disegno",
        hint: "Tieni premuto il mouse e disegna a mano libera. Rilascia per creare l’oggetto."
      }
    };

    const info = data[tool] || { title: tool || "Strumento", hint: "" };
    const touch = App.isMobileWorkspace?.() || window.matchMedia?.('(any-pointer: coarse)').matches;
    if (!touch) return info;
    const hints = {
      select: 'Tocca un oggetto per selezionarlo. Trascina per spostarlo; tocca due volte un testo per scrivere. Azioni apre i comandi della selezione.',
      'pdf-object': 'Tocca gli oggetti originali del PDF per selezionarli. Usa Proprietà per le modifiche e Multipla, se disponibile, per selezionarne più di uno.',
      crop: 'Trascina le maniglie del ritaglio, poi tocca Conferma. Annulla ripristina il riquadro precedente.',
      text: 'Tocca la pagina per inserire un testo. Scrivi direttamente sulla pagina o nel campo Contenuto.',
      image: 'Scegli PNG, JPG o WebP, poi tocca la pagina per posizionare l’immagine.',
      highlight: App.isMobileWorkspace?.() ? 'Seleziona il testo originale del PDF e tocca Azioni nella barra inferiore per applicare l’evidenziazione.' : 'Seleziona il testo originale del PDF per evidenziarlo; regola colore e opacità in Proprietà.',
      comment: 'Tocca la pagina e scrivi vicino al punto: salva il commento o riprendi la bozza più tardi.',
      rect: 'Tocca il punto iniziale e poi il punto finale del rettangolo.',
      ellipse: 'Tocca il punto iniziale e poi il punto finale dell’ellisse.',
      line: 'Tocca il punto iniziale e poi il punto finale della linea.',
      arrow: 'Tocca il punto iniziale e poi il punto finale della freccia.',
      freehand: 'Trascina il dito o la penna sulla pagina per disegnare. Solleva per completare il tratto.'
    };
    return { ...info, hint: hints[tool] || info.hint };
  };

  App.updateToolInspectorTitle = function updateToolInspectorTitle(tool = App.state.tool) {
    const info = App.getToolDisplayInfo(tool);
    App.setInspectorSectionTitle?.("tool", info.title);
    if (App.els.toolHint) App.els.toolHint.textContent = info.hint;
  };

  App.updateSelectedObjectLabel = function updateSelectedObjectLabel(ann, selectedCount = 0) {
    if (selectedCount > 1) {
      const groupId = !App.state.activeGroupId && ann?.groupId ? ann.groupId : null;
      const members = groupId ? App.getGroupMembers?.(groupId) || [] : [];
      const isWholeGroup = groupId && members.length === selectedCount && members.every(item => App.isAnnotationSelected?.(item.id));
      App.setInspectorSectionTitle?.("selected", isWholeGroup ? `Gruppo · ${selectedCount} oggetti` : `${selectedCount} oggetti selezionati`);
      if (App.els.selectedObjectHint) App.els.selectedObjectHint.textContent = isWholeGroup
        ? "Doppio click sul gruppo per modificarne gli elementi interni."
        : "Modifica, raggruppa o elimina gli elementi selezionati.";
      return;
    }

    if (!ann) {
      App.setInspectorSectionTitle?.("selected", "Nessun oggetto selezionato");
      if (App.els.selectedObjectHint) App.els.selectedObjectHint.textContent = "Seleziona un elemento nella pagina per modificarne le proprietà.";
      return;
    }

    const locked = ann.locked ? " · bloccato" : "";
    App.setInspectorSectionTitle?.("selected", `${App.getAnnotationDisplayName(ann)}${locked}`);
    if (App.els.selectedObjectHint) App.els.selectedObjectHint.textContent = "Modifica le proprietà disponibili per questo elemento.";
  };
})(window.PDFStudio);
