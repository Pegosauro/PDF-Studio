/* A draft belongs to one open document and is not an exportable annotation. */
(function (App) {
  const local = new WeakMap();
  const nativeCache = new WeakMap();
  let active = null;
  let ui;
  let listVersion = 0;
  let listKey = "";
  let scan = null;
  let sending = false;
  let hoverOpen = 0;
  let hoverClose = 0;

  function workspace(state = App.state) {
    if (!local.has(state)) local.set(state, { drafts: new Map(), edits: new Map(), exported: new Map(), panel: false, color: "#ffd84d" });
    return local.get(state);
  }

  function revision(a) {
    return JSON.stringify([a.contents, a.author, a.color, a.x, a.y, a.w, a.h, a.updatedAt, a.locked]);
  }

  App.captureCommentExport = function captureCommentExport(indexes) {
    const state = App.state;
    const revisions = new Map();
    for (const index of indexes) {
      for (const a of state.pages[index]?.annotations || []) {
        if (a.type === "comment" && String(a.contents || "").trim()) revisions.set(a.id, revision(a));
      }
    }
    return { state, revisions };
  };

  App.confirmCommentExport = function confirmCommentExport(snapshot) {
    if (!snapshot) return;
    const w = workspace(snapshot.state);
    for (const [id, sig] of snapshot.revisions) w.exported.set(id, sig);
    if (App.state === snapshot.state) updateList(true);
  };

  App.getCommentExportSummary = function getCommentExportSummary(indexes) {
    const state = App.state;
    const selectedPages = new Set(indexes.map(i => state.pages[i]?.id));
    const drafts = [...workspace(state).drafts.values()].filter(d => selectedPages.has(d.pageId) && d.text.trim()).length;
    return { comments: App.captureCommentExport(indexes).revisions.size, drafts };
  };

  App.isCommentListPinned = () => !!ui && workspace().panel;
  App.hasOpenCommentComposer = () => !!active;
  App.closeCommentWorkspace = () => close(true);

  function fields() {
    return { text: ui.text.value, author: ui.author.value, color: ui.color.value };
  }

  function recordChanges() {
    if (!active?.editing) return;
    const value = fields();
    if (active.draft) {
      Object.assign(active.draft, value);
      return;
    }
    const a = active.annotation;
    const w = workspace(active.state);
    const changed = value.text.trim() !== (a.contents || "") ||
      value.author.trim() !== (a.author || "Autore") || value.color !== (a.color || "#ffd84d");
    if (changed) w.edits.set(a.id, { ...value, id: a.id, pageId: active.pageId, key: a.native?.node.dataset.nativeCommentId });
    else w.edits.delete(a.id);
  }

  App.findCommentBlockingReload = function findCommentBlockingReload() {
    const docs = App.getOpenDocuments?.() || [];
    const current = docs.find(doc => doc.state === App.state);
    for (const doc of [{ id: current?.id, state: App.state }, ...docs.filter(doc => doc !== current)]) {
      const w = local.get(doc.state);
      const draft = [...(w?.drafts.values() || [])].find(d => d.text.trim() && doc.state.pages.some(p => p.id === d.pageId));
      if (draft) return { state: doc.state, id: doc.id, pending: draft, type: "new" };
      const edit = [...(w?.edits.values() || [])].find(d => doc.state.pages.some(p => p.id === d.pageId && p.annotations.some(a => a.id === d.id)));
      if (edit) return { state: doc.state, id: doc.id, pending: edit, type: "edit" };
      const native = [...(w?.edits.values() || [])].find(d => d.key && doc.state.pages.some(p => p.id === d.pageId && !p.nativePdfCommentEdits?.[d.key]?.deleted));
      if (native) return { state: doc.state, id: doc.id, pending: native, type: "native" };
    }
    return null;
  };

  App.resumeCommentBeforeReload = async function resumeCommentBeforeReload() {
    const recovery = App.findCommentBlockingReload();
    if (!recovery) return;
    const { state, id, type, pending } = recovery;
    App.closeSettingsPanel?.();
    if (App.state !== state && !await App.activateDocumentSession?.(id)) return;
    const index = App.state.pages.findIndex(p => p.id === pending.pageId);
    if (index < 0) return;
    if (App.state.selectedPageIndex !== index) await App.selectPage(index);
    const page = App.getCurrentPage();
    if (page?.id !== pending.pageId) return;
    if (type === "new") open(page, pending, null, ui.toggle);
    else if (type === "edit") {
      const a = page.annotations.find(a => a.id === pending.id);
      if (a) open(page, null, a, ui.toggle);
    } else {
      App.els.pdfNativeAnnotationsLayer?.querySelector(`[data-native-comment-id="${CSS.escape(pending.key)}"]`)?.click();
    }
  };

  function close(keep = true, focus = false) {
    clearTimeout(hoverOpen);
    clearTimeout(hoverClose);
    if (!active) return;
    const current = active;
    active = null;
    App.scheduleCommentLayout?.();
    const w = workspace(current.state);
    if (current.draft && (!keep || !current.draft.text.trim())) w.drafts.delete(current.draft.id);
    if (current.annotation && !keep) w.edits.delete(current.annotation.id);
    ui.panel.hidden = true;
    if (App.state === current.state) {
      if (current.draft) App.queueRenderOverlay?.();
      updateList(true);
      if (current.draft && keep && current.draft.text.trim()) App.setStatus?.("Bozza conservata nei Commenti");
    }
    if (focus && current.trigger?.isConnected) current.trigger.focus({ preventScroll: true });
    else if (focus) ui.toggle.focus({ preventScroll: true });
  }

  App.activeCommentId = () => active?.annotation?.id || active?.draft?.id;
  App.positionComment = position;
  App.leaveImportedComment = scheduleHoverClose;
  App.openImportedComment = function (node, hover = false) {
    const native = node.commentSource;
    if (!native || native.page !== App.getCurrentPage()) return;
    const a = App.getEffectiveNativePdfComment(native.page, native.annotation, native.index);
    if (a.deleted) return;
    open(native.page, null, {
      id: node.dataset.commentKey, native, type: "comment", contents: a.contents,
      author: a.title || "Autore", color: "#ffd84d", updatedAt: a.edit?.updatedAt
    }, node, { hover });
  };

  function position() {
    if (!active || ui.panel.hidden) return;
    if (active.state !== App.state || App.getCurrentPage()?.id !== active.pageId) {
      close(true);
      return;
    }

    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft || 0;
    const top = viewport?.offsetTop || 0;
    const width = viewport?.width || window.innerWidth;
    const height = viewport?.height || window.innerHeight;
    const panelWidth = Math.min(340, width - 20);
    const stage = App.els.stage?.getBoundingClientRect();
    const visible = App.getVisibleRect();
    const point = active.draft || active.annotation;
    const zoom = App.state.zoom;
    if (point.native && !point.native.node.isConnected) {
      const key = CSS.escape(point.id);
      const replacement = App.els.pdfNativeAnnotationsLayer?.querySelector(`[data-comment-key="${key}"]`);
      if (!replacement) return close(true);
      point.native = replacement.commentSource;
      active.trigger = replacement;
    }
    if (App.placeMarginComposer?.(ui.panel, App.activeCommentId())) return;
    const pin = point.native?.node.getBoundingClientRect();
    const x = pin ? pin.left + pin.width / 2 : stage ? stage.left + (point.x - visible.x + 14) * zoom : width / 2;
    const y = pin ? pin.top + pin.height / 2 : stage ? stage.top + (point.y - visible.y + 14) * zoom : height / 2;
    const phone = width < 660 || !!App.isMobileWorkspace?.();
    const cap = (v, min, max) => Math.max(min, Math.min(v, max));
    ui.panel.style.width = `${panelWidth}px`;
    ui.panel.style.maxHeight = `${Math.max(120, height - 20)}px`;
    const panelHeight = ui.panel.offsetHeight;
    const px = phone ? left + (width - panelWidth) / 2 : cap(x + 24 + panelWidth <= left + width - 12 ? x + 24 : x - panelWidth - 24, left + 10, left + width - panelWidth - 10);
    const py = phone ? top + height - panelHeight - 10 : cap(y - 70, top + 10, top + height - panelHeight - 10);
    ui.panel.style.left = `${px}px`;
    ui.panel.style.top = `${py}px`;
  }

  function updateSave() {
    if (!active?.editing) return;
    const w = workspace(active.state);
    ui.save.disabled = !ui.text.value.trim() || (!active.draft && !w.edits.has(active.annotation.id));
  }

  function setCommentStatus(annotation) {
    const label = annotation
      ? (workspace().exported.get(annotation.id) === revision(annotation) ? "Incluso nel PDF esportato" : "Nel documento · da esportare")
      : "";
    ui.readStatus.textContent = label;
    ui.formStatus.textContent = label;
    ui.formStatus.hidden = !label;
  }

  function scheduleHoverClose() {
    clearTimeout(hoverOpen);
    clearTimeout(hoverClose);
    hoverClose = setTimeout(() => {
      if (!active?.hover || ui.panel.matches(":hover") || active.trigger?.matches?.(":hover") ||
          ui.panel.contains(document.activeElement)) return;
      if (workspace(active.state).edits.has(active.annotation.id)) return;
      close(true);
    }, 350);
  }

  function open(page, draft, annotation, trigger, options = {}) {
    if (!ui || !page) return;
    const hover = !!options.hover;
    if (hover && App.isCommentMarginVisible?.()) return;
    if (active?.state === App.state && active.pageId === page.id &&
        ((draft && active.draft === draft) || (annotation && active.annotation?.id === annotation.id))) {
      if (!hover) {
        active.hover = false;
        active.trigger = trigger?.isConnected ? trigger : active.trigger;
        (active.editing ? ui.text : ui.close).focus({ preventScroll: true });
      }
      return;
    }
    if (hover && active && (!active.hover || ui.panel.contains(document.activeElement) ||
        workspace(active.state).edits.has(active.annotation?.id))) return;
    close(true);
    App.scheduleCommentLayout?.();
    if (!hover && App.isMobileWorkspace?.() && App.mobile?.panel) App.openMobilePanel?.(null);
    const editable = !!draft || !App.isAnnotationLocked?.(annotation);
    active = { state: App.state, pageId: page.id, draft, annotation, trigger, editing: editable, hover };
    const w = workspace();
    const src = draft || w.edits.get(annotation.id);
    ui.title.textContent = src?.author || annotation?.author || "Autore";
    ui.remove.hidden = !!draft || !editable;
    ui.color.parentElement.hidden = !!annotation?.native;
    ui.details.querySelector("summary").textContent = "Dettagli";
    ui.meta.textContent = `Pagina ${App.state.selectedPageIndex + 1}`;
    ui.panel.hidden = false;
    ui.form.hidden = !editable;
    ui.read.hidden = editable;
    ui.text.maxLength = Math.max(4000, annotation?.contents?.length || 0);
    ui.text.value = src?.text ?? annotation?.contents ?? "";
    ui.author.value = src?.author ?? annotation?.author ?? "Autore";
    ui.color.value = src?.color || annotation?.color || w.color;
    ui.body.textContent = annotation?.contents || "";
    setCommentStatus(annotation);
    updateSave();
    ui.details.open = false;
    position();
    if (draft) App.renderOverlay?.();
    if (!hover) (editable ? ui.text : ui.close).focus({ preventScroll: true });
  }

  App.bindWorkspaceCommentHover = function bindWorkspaceCommentHover(ann, node) {
    node.addEventListener("pointerenter", event => {
      if (event.pointerType !== "mouse" || event.buttons || !["select", "comment"].includes(App.state.tool) ||
          App.state.drag || !App.els.settingsPanel?.classList.contains("hidden")) return;
      clearTimeout(hoverOpen);
      clearTimeout(hoverClose);
      const page = App.getCurrentPage();
      const state = App.state;
      hoverOpen = setTimeout(() => {
        if (node.isConnected && node.matches(":hover") && App.state === state &&
            App.getCurrentPage() === page && page?.annotations.includes(ann) && !App.state.drag) {
          open(page, null, ann, node, { hover: true });
        }
      }, 120);
    });
    node.addEventListener("pointerleave", scheduleHoverClose);
  };

  App.startCommentDraft = function startCommentDraft(page, point) {
    if (!ui || page !== App.getCurrentPage() || !point) return;
    const w = workspace();
    const draft = { id: App.uid(), pageId: page.id, x: App.clamp(point.x - 14, 0, Math.max(0, page.width - 28)), y: App.clamp(point.y - 14, 0, Math.max(0, page.height - 28)), text: "", author: App.getSetting?.("commentAuthor") || "Autore", color: w.color };
    w.drafts.set(draft.id, draft);
    open(page, draft, null, document.querySelector('[data-tool="comment"]'));
  };

  App.openWorkspaceComment = function openWorkspaceComment(ann, trigger) {
    const page = App.getCurrentPage();
    if (!page?.annotations.includes(ann) || !ui) return;
    open(page, null, ann, trigger);
  };

  App.openCommentAtActivePage = function openCommentAtActivePage(id, trigger) {
    const page = App.getCurrentPage();
    const annotation = page?.annotations.find(a => a.id === id && a.type === "comment");
    if (annotation) open(page, null, annotation, trigger);
  };

  async function commit(quiet = false) {
    const current = active;
    const page = App.getCurrentPage();
    const text = ui.text.value.trim();
    if (sending || ui.save.disabled || !current?.editing || !text || current.state !== App.state || page?.id !== current.pageId || App.isAnnotationLocked?.(current.annotation)) return;
    if (!current.draft && !current.annotation.native && !page.annotations.includes(current.annotation)) return close(false, true);
    sending = true;
    try {
      const now = new Date().toISOString();
      const w = workspace();
      const author = ui.author.value.trim() || "Autore";
      w.color = ui.color.value || "#ffd84d";
      const values = { contents: text, author, color: w.color, updatedAt: now };
      if (current.draft) {
        App.pushHistory?.("inserimento commento PDF", { pageOnly: true });
        const d = current.draft;
        const ann = { id: App.uid(), type: "comment", x: d.x, y: d.y, w: 28, h: 28, subject: "Commento", createdAt: now, rotation: 0, ...values };
        page.annotations.push(ann);
        close(false);
        App.state.selectedAnnId = ann.id;
        App.state.selectedAnnIds = [ann.id];
        App.switchToSelectKeepSelection?.();
        App.markPageDirty?.();
        App.setStatus?.("Commento aggiunto al documento. Esporta per includerlo nel file PDF.");
        if (!quiet) open(page, null, ann, current.trigger);
      } else {
        const ann = current.annotation;
        if (ann.contents !== values.contents || ann.author !== values.author || ann.color !== values.color) {
          if (ann.native) {
            const { annotation, index, node } = ann.native;
            App.commitNativePdfCommentEdit(page, annotation, index, { contents: text, ...(author !== ann.author ? { author } : {}) }, "modifica commento PDF esistente");
            node.setAttribute("aria-label", `Commento di ${author}: ${text}. Trascina per spostare.`);
          } else App.pushHistory?.("modifica commento PDF", { pageOnly: true });
          Object.assign(ann, values);
          ui.title.textContent = author;
          if (!ann.native) App.markPageDirty?.();
          App.scheduleCommentLayout?.();
        }
        w.edits.delete(ann.id);
        ui.text.value = ann.contents;
        ui.author.value = ann.author;
        ui.color.value = ann.color;
        setCommentStatus(ann);
        updateSave();
        if (!quiet) ui.text.focus({ preventScroll: true });
        updateList(true);
        App.setStatus?.("Commento aggiornato nel documento");
      }
      App.queueThumbRender?.(App.state.selectedPageIndex, 20);
    } finally { sending = false; }
  }

  App.renderCommentDraftMarkers = function renderCommentDraftMarkers(page, visible) {
    if (!ui || !page) return;
    App.scheduleCommentLayout?.();
    if (active && (active.state !== App.state || page.id !== active.pageId ||
        (active.annotation && !active.annotation.native && !page.annotations.includes(active.annotation)))) close(true);
    const w = workspace();
    for (const d of w.drafts.values()) {
      if (d.pageId !== page.id || (!d.text.trim() && active?.draft !== d)) continue;
      const button = document.createElement("button");
      button.dataset.commentKey = d.id;
      button.type = "button";
      button.className = "comment-draft-pin";
      button.style.left = `${(d.x + 14 - visible.x) * App.state.zoom}px`;
      button.style.top = `${(d.y + 14 - visible.y) * App.state.zoom}px`;
      button.setAttribute("aria-label", "Riprendi bozza sulla pagina");
      button.textContent = "…";
      button.addEventListener("pointerdown", e => e.stopPropagation());
      button.addEventListener("mousedown", e => e.stopPropagation());
      button.addEventListener("click", e => { e.stopPropagation(); open(page, d, null, button); });
      App.els.overlay.appendChild(button);
    }
    if (active) position();
  };

  function nativeEntries(page) {
    const cached = nativeCache.get(page);
    if (cached) return cached;
    if (page.blank || page.imagePage || !App.getPdfPageForPageInfo) return Promise.resolve([]);
    const task = Promise.resolve().then(async () => {
      const pdfPage = await App.getPdfPageForPageInfo(page);
      const annotations = await pdfPage?.getAnnotations({ intent: "display" }) || [];
      return annotations.map((annotation, index) => ({ annotation, index }))
        .filter(({ annotation }) => annotation.subtype === "Text" || annotation.annotationType === 1);
    }).catch(() => []);
    nativeCache.set(page, task);
    return task;
  }

  function scanNative(state) {
    if (scan?.state === state && scan.list === ui.list && scan.key === listKey) return scan;
    const task = { state, list: ui.list, key: listKey, rows: new Map(), working: true };
    scan = task;
    const pages = state.pages.slice();
    let next = 0;
    const read = async () => {
      while (next < pages.length && scan === task && App.state === state && ui.isVisible) {
        const i = next++;
        const page = pages[i];
        const rows = await nativeEntries(page);
        if (rows.length) task.rows.set(page.id, rows);
      }
    };
    void Promise.all(Array.from({ length: Math.min(4, pages.length) }, read)).then(() => {
      if (scan !== task) return;
      task.working = false;
      if (App.state === state && ui.isVisible) updateList(true);
    });
    return task;
  }

  function updateList(force = false) {
    if (!ui?.isVisible || !App.state) return;
    const state = App.state;
    const w = workspace();
    const pk = state.pages.map(p => p.id).join("|");
    if (scan?.state !== state || pk !== listKey) { scan = null; listKey = pk; }
    if (!force && scan?.working) return;
    const task = scanNative(state);
    const version = ++listVersion;
    const rows = document.createDocumentFragment();
    let count = 0;
    const append = (page, index, label, content, status, action, draft = false) => {
      count++;
      const button = document.createElement("button");
      button.type = "button";
      button.className = `comment-list-entry${draft ? " is-draft" : ""}`;
      const head = document.createElement("strong");
      head.textContent = `${label} · Pagina ${index + 1}`;
      const body = document.createElement("span");
      body.textContent = content;
      const footer = document.createElement("small");
      footer.textContent = status;
      button.append(head, body, footer);
      button.addEventListener("click", async () => {
        if (App.state !== state || version !== listVersion) return;
        close(true);
        const currentIndex = state.pages.findIndex(p => p.id === page.id);
        if (currentIndex < 0) return;
        if (App.getCurrentPage()?.id !== page.id) await App.selectPage(currentIndex);
        if (App.state === state && App.getCurrentPage()?.id === page.id) action(button);
      });
      rows.append(button);
    };
    state.pages.forEach((page, index) => {
      for (const d of w.drafts.values()) if (d.pageId === page.id && d.text.trim()) {
        append(page, index, "Bozza", d.text, "Riprendi", b => open(App.getCurrentPage(), d, null, b), true);
      }
      for (const a of page.annotations || []) if (a.type === "comment") {
        append(page, index, a.author || "Autore", a.contents, w.exported.get(a.id) === revision(a) ? "Incluso nel PDF esportato" : "Nel documento · da esportare", b => {
          const ann = App.getCurrentPage()?.annotations.find(item => item.id === a.id);
          if (ann) { App.selectAnnotation?.(ann.id); open(App.getCurrentPage(), null, ann, b); }
        });
      }
      for (const { annotation, index: nativeIndex } of task.rows.get(page.id) || []) {
        const a = App.getEffectiveNativePdfComment?.(page, annotation, nativeIndex) || annotation;
        if (a.deleted) continue;
        const key = App.getNativePdfCommentKey?.(annotation, nativeIndex);
        append(page, index, a.title || a.titleObj?.str || "Autore", a.contents || a.contentsObj?.str || "Commento PDF", "Nel documento", () => {
          if (App.isMobileWorkspace?.()) App.openMobilePanel?.(null);
          App.els.pdfNativeAnnotationsLayer?.querySelector(`[data-native-comment-id="${CSS.escape(key)}"]`)?.click();
        });
      }
    });
    if (!count) {
      const hint = document.createElement("p");
      hint.className = "hint";
      hint.textContent = task.working ? "Ricerca dei commenti nel PDF…" : "Nessun commento. Scegli Commento e indica un punto sul foglio.";
      rows.append(hint);
    }
    ui.list.replaceChildren(rows);
  }

  App.updateCommentWorkspace = function updateCommentWorkspace(visible) {
    if (!ui) return;
    if (active && (active.state !== App.state || App.getCurrentPage()?.id !== active.pageId)) close(true);
    if (!visible && ui.isVisible) scan = null;
    ui.isVisible = visible;
    ui.toggle.setAttribute("aria-pressed", String(workspace().panel));
    if (visible) updateList();
  };

  App.refreshCommentWorkspace = () => {
    App.scheduleCommentLayout?.();
    updateList(true);
  };
  App.bindCommentWorkspace = function bindCommentWorkspace() {
    const byId = id => document.getElementById(id);
    ui = {
      panel: byId("commentComposer"), form: byId("commentComposerForm"), text: App.els.commentText, author: App.els.commentAuthor, color: App.els.commentColor,
      title: byId("commentComposerTitle"), meta: byId("commentComposerMeta"), details: byId("commentDetails"),
      read: byId("commentRead"), body: byId("commentReadBody"), readStatus: byId("commentReadStatus"), formStatus: byId("commentFormStatus"),
      remove: byId("commentRemove"), close: byId("commentClose"), cancel: byId("commentCancel"), save: byId("commentSave"),
      list: byId("commentWorkspaceList"), toggle: byId("commentWorkspaceToggle")
    };
    if (!ui.panel) { ui = null; return; }
    ui.toggle.addEventListener("click", () => { const w = workspace(); w.panel = !w.panel; App.updateInspectorVisibility?.(); });
    ui.remove.addEventListener("click", async () => {
      const ann = active?.annotation;
      if (!ann || !active.editing) return;
      const page = App.getCurrentPage();
      close(true);
      if (ann.native) await App.removeNativeComment(page, ann.native);
      else {
        App.selectAnnotation(ann.id);
        await App.deleteSelectedAnnotation();
      }
    });
    function finish() {
      if (!active) return;
      if (!ui.save.disabled && active.editing) void commit(true);
      close(true);
    }
    ui.close.addEventListener("click", finish);
    ui.cancel.addEventListener("click", () => close(false, true));
    ui.panel.addEventListener("pointerenter", () => clearTimeout(hoverClose));
    ui.panel.addEventListener("pointerleave", scheduleHoverClose);
    ui.form.addEventListener("submit", e => { e.preventDefault(); void commit(); });
    const onInput = () => {
      recordChanges();
      updateSave();
      if (active?.draft) updateList(true);
    };
    for (const input of [ui.text, ui.author, ui.color]) input.addEventListener("input", onInput);
    ui.details.addEventListener("toggle", position);
    ui.panel.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(false, true); }
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); void commit(); }
    });
    document.addEventListener("pointerdown", e => {
      if (active && !ui.panel.contains(e.target) && !e.target.closest?.("#settingsBtn, #settingsPanel, #settingsBackdrop")) finish();
    }, true);
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    App.els.stageWrap?.addEventListener("scroll", position, { passive: true });
  };
})(window.PDFStudio);
