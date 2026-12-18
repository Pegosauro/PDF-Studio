/* ==========================================================
   pdf/05a_pdf_native_annotations.js
   Collegamenti e commenti standard già presenti nel PDF
   ========================================================== */

(function (App) {
  let nativeCommentOpenTimer = null;
  let nativeCommentCloseTimer = null;
  let layoutNativeComment = null;
  const draftEdits = new WeakMap();

  App.getPendingNativeCommentEdit = function getPendingNativeCommentEdit(state = App.state) {
    return [...(draftEdits.get(state)?.values() || [])].find(edit =>
      state.pages.some(page => page.id === edit.pageId && !page.nativePdfCommentEdits?.[edit.key]?.deleted)
    ) || null;
  };

  App.bindNativePdfAnnotationsEvents = function bindNativePdfAnnotationsEvents() {
    if (App.state.nativePdfAnnotationsEventsBound) return;
    App.state.nativePdfAnnotationsEventsBound = true;

    document.addEventListener("pointerdown", event => {
      if (!App.els?.pdfNativeAnnotationsLayer?.querySelector?.(".native-pdf-comment-popup")) return;
      if (event.target.closest?.(".native-pdf-comment-popup, .native-pdf-comment")) return;
      App.closeNativePdfCommentPopup?.();
    });

    document.addEventListener("keydown", event => {
      if (event.key === "Escape") App.closeNativePdfCommentPopup?.({ restoreFocus: true });
    });
    const layout = () => layoutNativeComment?.();
    window.addEventListener("resize", layout);
    window.visualViewport?.addEventListener("resize", layout);
    window.visualViewport?.addEventListener("scroll", layout);
    App.els.stageWrap?.addEventListener("scroll", layout, { passive: true });
  };

  App.clearNativePdfAnnotationsLayer = function clearNativePdfAnnotationsLayer() {
    const layer = App.els?.pdfNativeAnnotationsLayer;
    if (!layer) return;
    App.state.nativeAnnotationsLayerToken++;
    App.state.currentNativeLinkCount = 0;
    App.state.currentNativeCommentCount = 0;
    layer.innerHTML = "";
    layer.classList.remove("has-native-pdf-annotations");
  };

  App.getNativePdfAnnotationBox = function getNativePdfAnnotationBox(annotation, viewport, visible) {
    if (!annotation?.rect || annotation.rect.length < 4 || !viewport?.convertToViewportRectangle) return null;
    const rect = viewport.convertToViewportRectangle(annotation.rect);
    const left = Math.min(rect[0], rect[2]) - (visible.x || 0) * App.state.zoom;
    const top = Math.min(rect[1], rect[3]) - (visible.y || 0) * App.state.zoom;
    const width = Math.max(1, Math.abs(rect[2] - rect[0]));
    const height = Math.max(1, Math.abs(rect[3] - rect[1]));
    return { left, top, width, height };
  };

  App.getSafePdfLinkUrl = function getSafePdfLinkUrl(value) {
    const raw = String(value || "").trim();
    if (!raw) return null;
    try {
      const url = new URL(raw, window.location.href);
      if (!["http:", "https:", "mailto:", "tel:"].includes(url.protocol)) return null;
      return url.href;
    } catch {
      return null;
    }
  };

  App.getNativePdfCommentKey = function getNativePdfCommentKey(annotation, index = 0) {
    return String(annotation?.id || annotation?.annotationId || `index:${index}`);
  };

  App.getNativePdfCommentEdit = function getNativePdfCommentEdit(pageInfo, annotation, index = 0) {
    const edits = pageInfo?.nativePdfCommentEdits;
    if (!edits || typeof edits !== "object") return null;
    const key = App.getNativePdfCommentKey(annotation, index);
    return edits[key] || Object.values(edits).find(edit =>
      edit && (edit.sourceId === annotation?.id || Number(edit.sourceIndex) === Number(index))
    ) || null;
  };

  App.getEffectiveNativePdfComment = function getEffectiveNativePdfComment(pageInfo, annotation, index = 0) {
    const edit = App.getNativePdfCommentEdit(pageInfo, annotation, index);
    return {
      ...annotation,
      rect: Array.isArray(edit?.rect) ? [...edit.rect] : annotation?.rect,
      contents: edit?.contents ?? annotation?.contentsObj?.str ?? annotation?.contents ?? "Commento senza testo",
      title: edit?.author ?? annotation?.titleObj?.str ?? annotation?.title ?? "Autore",
      deleted: edit?.deleted === true,
      edit
    };
  };

  App.setNativePdfCommentEdit = function setNativePdfCommentEdit(pageInfo, annotation, index, changes = {}) {
    if (!pageInfo) return null;
    if (!pageInfo.nativePdfCommentEdits || typeof pageInfo.nativePdfCommentEdits !== "object") {
      pageInfo.nativePdfCommentEdits = {};
    }
    const key = App.getNativePdfCommentKey(annotation, index);
    const current = App.getNativePdfCommentEdit(pageInfo, annotation, index) || {};
    const edit = {
      ...current,
      ...changes,
      sourceId: annotation?.id || current.sourceId || null,
      sourceIndex: Number.isInteger(index) ? index : (current.sourceIndex || 0),
      updatedAt: new Date().toISOString()
    };
    if (Array.isArray(edit.rect)) edit.rect = edit.rect.map(Number);
    pageInfo.nativePdfCommentEdits[key] = edit;
    return edit;
  };

  App.commitNativePdfCommentEdit = function commitNativePdfCommentEdit(pageInfo, annotation, index, changes, label) {
    App.pushHistory?.(label || "modifica commento PDF esistente");
    const edit = App.setNativePdfCommentEdit(pageInfo, annotation, index, changes);
    App.markPageDirty?.(App.state.pages.indexOf(pageInfo), { reason: label || "commento PDF modificato" });
    return edit;
  };

  function normalizePdfAnnotationRef(value) {
    const match = String(value || "").trim().match(/^(\d+)(?:\s+(\d+))?\s*R$/i);
    return match ? `${match[1]}:${match[2] || 0}` : String(value || "").replace(/\s+/g, "");
  }

  App.applyNativePdfCommentEditsToDocument = function applyNativePdfCommentEditsToDocument(doc, pageIndex, edits) {
    if (!doc?.context || !edits || typeof edits !== "object" || !Object.keys(edits).length) return 0;
    const { PDFName, PDFArray, PDFDict, PDFHexString } = App.libs;
    if (!PDFName || !PDFArray || !PDFDict || !PDFHexString) return 0;
    const page = doc.getPage(pageIndex);
    const annotsKey = PDFName.of("Annots");
    const annots = page?.node?.lookupMaybe?.(annotsKey, PDFArray);
    if (!annots) return 0;

    let changed = 0;
    const editList = Object.values(edits).filter(Boolean);
    for (let index = annots.size() - 1; index >= 0; index -= 1) {
      const raw = annots.get(index);
      const dict = annots.lookup(index, PDFDict);
      if (!dict) continue;
      const subtype = dict.lookupMaybe(PDFName.of("Subtype"), PDFName)?.asString?.();
      if (subtype !== "/Text") continue;
      const refKey = normalizePdfAnnotationRef(raw?.toString?.());
      const edit = editList.find(item => {
        const sourceRef = normalizePdfAnnotationRef(item.sourceId);
        return /^\d+:\d+$/.test(sourceRef)
          ? sourceRef === refKey
          : Number(item.sourceIndex) === index;
      });
      if (!edit) continue;

      if (edit.deleted) {
        annots.remove(index);
        changed += 1;
        continue;
      }
      if (Array.isArray(edit.rect) && edit.rect.length >= 4) {
        dict.set(PDFName.of("Rect"), doc.context.obj(edit.rect.slice(0, 4).map(Number)));
      }
      if (edit.contents !== undefined) dict.set(PDFName.of("Contents"), PDFHexString.fromText(String(edit.contents)));
      if (edit.author !== undefined) dict.set(PDFName.of("T"), PDFHexString.fromText(String(edit.author)));
      changed += 1;
    }
    if (!annots.size()) page.node.delete(annotsKey);
    return changed;
  };

  App.exportNativePdfAnnotationsFromRaster = async function exportNativePdfAnnotationsFromRaster(
    page,
    pdfPage,
    viewport,
    scale,
    doc,
    pageInfo = null
  ) {
    if (!page || !pdfPage?.getAnnotations || !viewport?.convertToViewportRectangle || !doc?.context) return 0;
    const annotations = await pdfPage.getAnnotations({ intent: "display" });
    const { PDFName, PDFArray, PDFHexString } = App.libs;
    if (!PDFName || !PDFArray || !PDFHexString) return 0;

    const annotsKey = PDFName.of("Annots");
    let annots = page.node.lookupMaybe(annotsKey, PDFArray);
    if (!annots) {
      annots = doc.context.obj([]);
      page.node.set(annotsKey, annots);
    }

    let exported = 0;
    const safeScale = Math.max(0.01, Number(scale) || 1);
    const pageHeight = page.getHeight();

    for (let index = 0; index < (annotations || []).length; index += 1) {
      const annotation = annotations[index];
      const effective = App.getEffectiveNativePdfComment(pageInfo, annotation, index);
      const subtype = String(annotation?.subtype || "");
      const isComment = subtype === "Text" || annotation?.annotationType === 1;
      if (isComment && effective.deleted) continue;
      const effectiveRect = isComment ? effective.rect : annotation?.rect;
      if (!effectiveRect || effectiveRect.length < 4) continue;
      const viewportRect = viewport.convertToViewportRectangle(effectiveRect);
      const left = Math.min(viewportRect[0], viewportRect[2]) / safeScale;
      const top = Math.min(viewportRect[1], viewportRect[3]) / safeScale;
      const width = Math.max(1, Math.abs(viewportRect[2] - viewportRect[0]) / safeScale);
      const height = Math.max(1, Math.abs(viewportRect[3] - viewportRect[1]) / safeScale);
      const y = pageHeight - top - height;
      const isLink = subtype === "Link" || annotation.annotationType === 2;

      if (isLink) {
        const safeUrl = App.getSafePdfLinkUrl(annotation.url);
        if (!safeUrl) continue;
        const link = doc.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [left, y, left + width, y + height],
          Border: [0, 0, 0],
          A: {
            Type: "Action",
            S: "URI",
            URI: PDFHexString.fromText(safeUrl)
          },
          F: 4,
          P: page.ref
        });
        annots.push(doc.context.register(link));
        exported += 1;
        continue;
      }

      if (isComment) {
        const added = App.exportPdfComment?.(page, {
          id: annotation.id,
          x: left,
          y: top,
          w: width,
          h: height,
          contents: effective.contents,
          author: effective.title,
          subject: "Commento PDF",
          color: "#ffd84d"
        }, pageHeight, doc);
        if (added) exported += 1;
      }
    }

    if (!annots.size()) page.node.delete(annotsKey);
    return exported;
  };

  App.navigateToPdfDestination = async function navigateToPdfDestination(pageInfo, destination) {
    try {
      const pdf = await App.getPdfDocumentForPage?.(pageInfo);
      if (!pdf) return false;
      const destArray = typeof destination === "string"
        ? await pdf.getDestination(destination)
        : destination;
      if (!Array.isArray(destArray) || !destArray.length) return false;

      const pageRef = destArray[0];
      const sourcePageIndex = Number.isInteger(pageRef)
        ? pageRef
        : await pdf.getPageIndex(pageRef);
      const targetIndex = App.state.pages.findIndex(page =>
        !page.blank &&
        page.sourceId === pageInfo.sourceId &&
        page.sourcePageIndex === sourcePageIndex
      );
      if (targetIndex < 0) return false;
      await App.selectPage?.(targetIndex, true);
      return true;
    } catch (error) {
      App.debug?.("Destinazione collegamento PDF non disponibile", error);
      return false;
    }
  };

  App.runNamedPdfAction = async function runNamedPdfAction(action) {
    const current = App.state.selectedPageIndex;
    const last = Math.max(0, App.state.pages.length - 1);
    const targets = {
      FirstPage: 0,
      PrevPage: Math.max(0, current - 1),
      NextPage: Math.min(last, current + 1),
      LastPage: last
    };
    if (!Object.prototype.hasOwnProperty.call(targets, action)) return false;
    await App.selectPage?.(targets[action], true);
    return true;
  };

  App.createNativePdfLinkNode = function createNativePdfLinkNode(annotation, box, pageInfo) {
    const safeUrl = App.getSafePdfLinkUrl(annotation.url);
    const node = safeUrl ? document.createElement("a") : document.createElement("button");
    node.className = "native-pdf-link";
    node.style.left = `${box.left}px`;
    node.style.top = `${box.top}px`;
    node.style.width = `${box.width}px`;
    node.style.height = `${box.height}px`;

    if (safeUrl) {
      node.href = safeUrl;
      node.rel = "noopener noreferrer";
      if (!safeUrl.startsWith("mailto:") && !safeUrl.startsWith("tel:")) node.target = "_blank";
      node.title = annotation.titleObj?.str || annotation.title || safeUrl;
      node.setAttribute("aria-label", `Apri collegamento: ${node.title}`);
    } else {
      node.type = "button";
      node.title = annotation.titleObj?.str || annotation.title || "Vai alla destinazione nel PDF";
      node.setAttribute("aria-label", node.title);
      node.addEventListener("click", async event => {
        event.preventDefault();
        event.stopPropagation();
        const navigated = annotation.dest
          ? await App.navigateToPdfDestination?.(pageInfo, annotation.dest)
          : await App.runNamedPdfAction?.(annotation.action);
        if (!navigated) App.showToast?.("Destinazione del collegamento non disponibile", "warning");
      });
    }

    node.addEventListener("mousedown", event => event.stopPropagation());
    node.addEventListener("click", event => event.stopPropagation());
    return node;
  };

  App.closeNativePdfCommentPopup = function closeNativePdfCommentPopup(options = {}) {
    clearTimeout(nativeCommentOpenTimer);
    clearTimeout(nativeCommentCloseTimer);
    layoutNativeComment = null;
    const popup = App.els?.pdfNativeAnnotationsLayer?.querySelector?.(".native-pdf-comment-popup");
    if (!popup) return;
    const triggerId = popup.dataset.triggerId;
    popup.remove();
    if (options.restoreFocus && triggerId) {
      App.els.pdfNativeAnnotationsLayer?.querySelector?.(`[data-native-comment-id="${CSS.escape(triggerId)}"]`)?.focus?.();
    }
  };

  App.scheduleNativePdfCommentPopupClose = function scheduleNativePdfCommentPopupClose(delay = 220) {
    clearTimeout(nativeCommentCloseTimer);
    nativeCommentCloseTimer = setTimeout(() => {
      const popup = App.els?.pdfNativeAnnotationsLayer?.querySelector?.(".native-pdf-comment-popup");
      if (!popup || popup.dataset.pinned === "1" || popup.dataset.dirty === "1") return;
      const active = document.activeElement;
      if (popup.contains(active)) return;
      App.closeNativePdfCommentPopup?.();
    }, delay);
  };

  App.openNativePdfCommentPopup = function openNativePdfCommentPopup(
    annotation,
    trigger,
    box,
    pageInfo,
    index,
    options = {}
  ) {
    const layer = App.els.pdfNativeAnnotationsLayer;
    if (!layer || App.hasOpenCommentComposer?.()) return;
    clearTimeout(nativeCommentOpenTimer);
    clearTimeout(nativeCommentCloseTimer);
    const triggerId = trigger.dataset.nativeCommentId || "";
    const current = layer.querySelector(".native-pdf-comment-popup");
    if (current?.dataset.triggerId === triggerId) {
      if (options.pinned) current.dataset.pinned = "1";
      if (options.focus) current.querySelector("textarea")?.focus({ preventScroll: true });
      return current;
    }
    if (current && !options.pinned && (current.dataset.dirty === "1" || current.contains(document.activeElement))) return;
    App.closeNativePdfCommentPopup?.();

    const effective = App.getEffectiveNativePdfComment(pageInfo, annotation, index);
    const popup = document.createElement("section");
    const author = effective.title || "Autore";
    const contents = effective.contents || "";
    const state = App.state;
    const draftId = JSON.stringify([pageInfo.id, triggerId]);
    if (!draftEdits.has(state)) draftEdits.set(state, new Map());
    const drafts = draftEdits.get(state);
    const draft = drafts.get(draftId);
    const width = 286;
    const layerWidth = layer.clientWidth || App.els.stage?.clientWidth || width;
    const preferredLeft = box.left + box.width + 10;
    const left = preferredLeft + width <= layerWidth - 8
      ? preferredLeft
      : Math.max(8, box.left - width - 10);
    const top = Math.max(8, box.top);

    popup.className = "native-pdf-comment-popup";
    popup.style.left = `${left}px`;
    popup.style.top = `${top}px`;
    popup.dataset.triggerId = triggerId;
    popup.dataset.pinned = options.pinned ? "1" : "0";
    popup.setAttribute("role", "dialog");
    popup.setAttribute("aria-modal", "false");
    popup.setAttribute("aria-label", `Commento PDF di ${author}`);

    const head = document.createElement("div");
    head.className = "native-pdf-comment-popup-head";
    const heading = document.createElement("strong");
    heading.textContent = "Commento PDF";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "native-pdf-comment-popup-close";
    close.setAttribute("aria-label", "Chiudi commento");
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    close.addEventListener("click", event => {
      event.stopPropagation();
      App.closeNativePdfCommentPopup?.({ restoreFocus: true });
    });
    head.append(heading, close);

    const form = document.createElement("div");
    form.className = "native-pdf-comment-popup-form";
    const authorLabel = document.createElement("label");
    authorLabel.textContent = "Autore";
    const authorInput = document.createElement("input");
    authorInput.type = "text";
    authorInput.maxLength = 120;
    authorInput.value = draft?.author ?? author;
    authorLabel.append(authorInput);
    const textLabel = document.createElement("label");
    textLabel.textContent = "Commento";
    const textarea = document.createElement("textarea");
    textarea.maxLength = 4000;
    textarea.rows = 3;
    textarea.value = draft?.contents ?? contents;
    textarea.placeholder = "Scrivi il commento…";
    textLabel.append(textarea);
    const details = document.createElement("details");
    const detailsLabel = document.createElement("summary");
    detailsLabel.textContent = "Autore";
    details.append(detailsLabel, authorLabel);
    details.addEventListener("toggle", () => layoutNativeComment?.());
    form.append(textLabel, details);

    const actions = document.createElement("div");
    actions.className = "native-pdf-comment-popup-actions";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "native-pdf-comment-popup-action danger";
    remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5M14 11v5"/></svg><span>Rimuovi</span>';
    remove.setAttribute("aria-label", "Rimuovi commento PDF");
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "native-pdf-comment-popup-action secondary";
    cancel.textContent = "Annulla";
    const save = document.createElement("button");
    save.type = "button";
    save.className = "native-pdf-comment-popup-action primary";
    save.textContent = "Salva commento";
    actions.append(remove, cancel, save);
    let initialAuthor = author;
    let initialContents = contents;
    const updateDraft = () => {
      const next = { key: triggerId, pageId: pageInfo.id, author: authorInput.value, contents: textarea.value };
      const dirty = next.author.trim() !== initialAuthor || next.contents.trim() !== initialContents;
      if (dirty) drafts.set(draftId, next);
      else drafts.delete(draftId);
      popup.dataset.dirty = dirty ? "1" : "0";
      save.disabled = !dirty || !next.contents.trim();
    };

    authorInput.addEventListener("input", updateDraft);
    textarea.addEventListener("input", updateDraft);
    updateDraft();
    cancel.addEventListener("click", event => {
      event.stopPropagation();
      drafts.delete(draftId);
      App.closeNativePdfCommentPopup?.();
      trigger.focus({ preventScroll: true });
    });
    save.addEventListener("click", event => {
      event.stopPropagation();
      if (save.disabled || App.state !== state || App.getCurrentPage?.() !== pageInfo) return;
      const nextAuthor = authorInput.value.trim() || "Autore";
      const nextContents = textarea.value.trim();
      App.commitNativePdfCommentEdit?.(pageInfo, annotation, index, {
        author: nextAuthor, contents: nextContents, deleted: false
      }, "modifica commento PDF esistente");
      initialAuthor = authorInput.value = nextAuthor;
      initialContents = textarea.value = nextContents;
      trigger.setAttribute("aria-label", `Commento di ${nextAuthor}: ${nextContents}. Trascina per spostare.`);
      updateDraft();
      textarea.focus({ preventScroll: true });
      App.showToast?.("Commento PDF aggiornato", "info");
    });
    remove.addEventListener("click", async event => {
      event.stopPropagation();
      popup.dataset.pinned = "1";
      const confirmed = await App.showCustomConfirm?.("Rimuovere questo commento dal PDF?", {
        title: "Rimuovi commento",
        confirmText: "Rimuovi",
        cancelText: "Annulla",
        danger: true
      });
      if (!confirmed) return;
      drafts.delete(draftId);
      App.commitNativePdfCommentEdit?.(pageInfo, annotation, index, { deleted: true }, "rimozione commento PDF esistente");
      App.closeNativePdfCommentPopup?.();
      trigger.remove();
      App.state.currentNativeCommentCount = Math.max(0, Number(App.state.currentNativeCommentCount || 0) - 1);
      App.showToast?.("Commento PDF rimosso", "info");
    });

    popup.append(head, form, actions);
    popup.addEventListener("pointerenter", () => clearTimeout(nativeCommentCloseTimer));
    popup.addEventListener("pointerleave", () => App.scheduleNativePdfCommentPopupClose?.(260));
    popup.addEventListener("pointerdown", event => event.stopPropagation());
    popup.addEventListener("click", event => event.stopPropagation());
    popup.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        App.closeNativePdfCommentPopup?.({ restoreFocus: true });
      } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        event.stopPropagation();
        save.click();
      }
    });
    layer.appendChild(popup);
    layoutNativeComment = () => {
      if (!popup.isConnected || !App.isMobileWorkspace?.()) return;
      const vp = window.visualViewport;
      const stage = layer.getBoundingClientRect();
      const bounds = App.els.stageWrap?.getBoundingClientRect();
      const vpTop = vp?.offsetTop || 0;
      const vpBottom = vpTop + (vp?.height || window.innerHeight);
      const topEdge = Math.max(vpTop, bounds?.top ?? vpTop) + 8;
      const bottomEdge = Math.min(vpBottom, bounds?.bottom ?? vpBottom) - 8;
      popup.style.maxHeight = `${Math.max(112, bottomEdge - topEdge)}px`;
      const y = Math.max(topEdge, Math.min(stage.top + box.top, bottomEdge - popup.offsetHeight));
      popup.style.top = `${y - stage.top}px`;
    };
    layoutNativeComment();
    if (options.focus) textarea.focus({ preventScroll: true });
    return popup;
  };

  App.createNativePdfCommentNode = function createNativePdfCommentNode(annotation, box, index, pageInfo, viewport) {
    const effective = App.getEffectiveNativePdfComment(pageInfo, annotation, index);
    let keyboardMoveActive = false;
    const node = document.createElement("button");
    const contents = effective.contents;
    const author = effective.title;
    node.type = "button";
    node.className = "native-pdf-comment";
    node.dataset.nativeCommentId = App.getNativePdfCommentKey(annotation, index);
    node.style.left = `${box.left}px`;
    node.style.top = `${box.top}px`;
    node.style.width = `${Math.max(28, box.width)}px`;
    node.style.height = `${Math.max(28, box.height)}px`;
    node.setAttribute("aria-label", `Commento di ${author}: ${contents}. Trascina per spostare.`);
    node.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="note-fill" d="M5.2 3.5h10.7l3 3v12.1a1.9 1.9 0 0 1-1.9 1.9H5.2a1.9 1.9 0 0 1-1.9-1.9V5.4a1.9 1.9 0 0 1 1.9-1.9Z"/><path d="M15.8 3.8v3.4h3.4M7.2 10h8.4M7.2 13.5h8.4M7.2 17h5.4"/></svg>';
    node.addEventListener("pointerenter", event => {
      if (event.pointerType !== "mouse" || event.buttons) return;
      clearTimeout(nativeCommentCloseTimer);
      clearTimeout(nativeCommentOpenTimer);
      nativeCommentOpenTimer = setTimeout(() => {
        if (!node.isConnected || !node.matches(":hover")) return;
        App.openNativePdfCommentPopup?.(annotation, node, {
          left: parseFloat(node.style.left) || box.left,
          top: parseFloat(node.style.top) || box.top,
          width: node.offsetWidth || Math.max(28, box.width),
          height: node.offsetHeight || Math.max(28, box.height)
        }, pageInfo, index);
      }, 180);
    });
    node.addEventListener("pointerleave", () => {
      clearTimeout(nativeCommentOpenTimer);
      App.scheduleNativePdfCommentPopupClose?.(350);
    });
    node.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        node.click();
        return;
      }
      const directions = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1]
      };
      const direction = directions[event.key];
      if (!direction || !viewport?.convertToPdfPoint) return;
      event.preventDefault();
      event.stopPropagation();
      if (!keyboardMoveActive) {
        keyboardMoveActive = true;
        App.pushHistory?.("spostamento commento PDF esistente");
      }
      App.closeNativePdfCommentPopup?.();
      const step = event.shiftKey ? 10 : 1;
      const dx = direction[0] * step;
      const dy = direction[1] * step;
      const maxLeft = Math.max(0, (node.parentElement?.clientWidth || 0) - (node.offsetWidth || 28));
      const maxTop = Math.max(0, (node.parentElement?.clientHeight || 0) - (node.offsetHeight || 28));
      const previousLeft = parseFloat(node.style.left) || 0;
      const previousTop = parseFloat(node.style.top) || 0;
      const nextLeft = Math.max(0, Math.min(maxLeft, previousLeft + dx));
      const nextTop = Math.max(0, Math.min(maxTop, previousTop + dy));
      const appliedDx = nextLeft - previousLeft;
      const appliedDy = nextTop - previousTop;
      node.style.left = `${nextLeft}px`;
      node.style.top = `${nextTop}px`;
      const current = App.getEffectiveNativePdfComment(pageInfo, annotation, index);
      const origin = viewport.convertToPdfPoint(0, 0);
      const shifted = viewport.convertToPdfPoint(appliedDx, appliedDy);
      const deltaX = shifted[0] - origin[0];
      const deltaY = shifted[1] - origin[1];
      const rect = current.rect.map((value, rectIndex) => Number(value) + (rectIndex % 2 === 0 ? deltaX : deltaY));
      App.setNativePdfCommentEdit?.(pageInfo, annotation, index, { rect, deleted: false });
      App.markPageDirty?.(App.state.pages.indexOf(pageInfo), { reason: "commento PDF spostato" });
    });
    node.addEventListener("keyup", event => {
      if (event.key.startsWith("Arrow")) keyboardMoveActive = false;
    });
    node.addEventListener("pointerdown", event => {
      const dragEffective = App.getEffectiveNativePdfComment(pageInfo, annotation, index);
      if (event.button !== 0 || !Array.isArray(dragEffective.rect) || !viewport?.convertToPdfPoint) return;
      event.preventDefault();
      event.stopPropagation();
      App.closeNativePdfCommentPopup?.();
      const startX = event.clientX;
      const startY = event.clientY;
      const startLeft = parseFloat(node.style.left) || 0;
      const startTop = parseFloat(node.style.top) || 0;
      let moved = false;
      node.setPointerCapture?.(event.pointerId);

      const move = moveEvent => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        if (!moved) {
          moved = true;
          App.pushHistory?.("spostamento commento PDF esistente");
          node.classList.add("is-dragging");
        }
        const maxLeft = Math.max(0, (node.parentElement?.clientWidth || 0) - (node.offsetWidth || 28));
        const maxTop = Math.max(0, (node.parentElement?.clientHeight || 0) - (node.offsetHeight || 28));
        node.style.left = `${Math.max(0, Math.min(maxLeft, startLeft + dx))}px`;
        node.style.top = `${Math.max(0, Math.min(maxTop, startTop + dy))}px`;
      };

      const finish = finishEvent => {
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", finish);
        node.removeEventListener("pointercancel", finish);
        node.releasePointerCapture?.(event.pointerId);
        node.classList.remove("is-dragging");
        if (!moved) {
          if (finishEvent.type === "pointerup" && ["touch", "pen"].includes(finishEvent.pointerType)) node.click();
          return;
        }
        const dx = (parseFloat(node.style.left) || 0) - startLeft;
        const dy = (parseFloat(node.style.top) || 0) - startTop;
        const origin = viewport.convertToPdfPoint(0, 0);
        const shifted = viewport.convertToPdfPoint(dx, dy);
        const deltaX = shifted[0] - origin[0];
        const deltaY = shifted[1] - origin[1];
        const rect = dragEffective.rect.map((value, rectIndex) => Number(value) + (rectIndex % 2 === 0 ? deltaX : deltaY));
        App.setNativePdfCommentEdit?.(pageInfo, annotation, index, { rect, deleted: false });
        App.markPageDirty?.(App.state.pages.indexOf(pageInfo), { reason: "commento PDF spostato" });
        node.dataset.suppressClick = "1";
        setTimeout(() => { delete node.dataset.suppressClick; }, 0);
        App.showToast?.("Commento PDF spostato", "info");
        finishEvent.preventDefault?.();
      };

      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", finish);
      node.addEventListener("pointercancel", finish);
    });
    node.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      if (node.dataset.suppressClick === "1") return;
      App.openNativePdfCommentPopup?.(annotation, node, {
        left: parseFloat(node.style.left) || box.left,
        top: parseFloat(node.style.top) || box.top,
        width: node.offsetWidth || Math.max(28, box.width),
        height: node.offsetHeight || Math.max(28, box.height)
      }, pageInfo, index, { pinned: true, focus: true });
    });
    return node;
  };

  App.renderNativePdfAnnotations = async function renderNativePdfAnnotations(pageInfo, pdfPage, viewport, visible, token, stateRef = App.state) {
    const layer = App.els?.pdfNativeAnnotationsLayer;
    if (!layer) return;
    const localToken = ++stateRef.nativeAnnotationsLayerToken;
    layer.innerHTML = "";
    layer.style.width = `${parseFloat(App.els.canvas?.style?.width) || 0}px`;
    layer.style.height = `${parseFloat(App.els.canvas?.style?.height) || 0}px`;
    stateRef.currentNativeLinkCount = 0;
    stateRef.currentNativeCommentCount = 0;

    if (!pageInfo || pageInfo.blank || !pdfPage || !viewport) return;

    try {
      const annotations = await pdfPage.getAnnotations({ intent: "display" });
      if (App.state !== stateRef || token !== stateRef.renderToken || localToken !== stateRef.nativeAnnotationsLayerToken) return;

      annotations.forEach((annotation, index) => {
        const subtype = String(annotation.subtype || "");
        const isLink = subtype === "Link" || annotation.annotationType === 2;
        const isComment = subtype === "Text" || annotation.annotationType === 1;
        const effective = isComment
          ? App.getEffectiveNativePdfComment?.(pageInfo, annotation, index)
          : annotation;
        if (effective?.deleted) return;
        const box = App.getNativePdfAnnotationBox?.(effective, viewport, visible);
        if (!box) return;

        if (isLink && (annotation.url || annotation.dest || annotation.action)) {
          const node = App.createNativePdfLinkNode?.(annotation, box, pageInfo);
          if (node) {
            layer.appendChild(node);
            stateRef.currentNativeLinkCount++;
          }
        } else if (isComment) {
          const node = App.createNativePdfCommentNode?.(annotation, box, index, pageInfo, viewport);
          if (node) {
            layer.appendChild(node);
            stateRef.currentNativeCommentCount++;
          }
        }
      });

      App.refreshCommentWorkspace?.();
      layer.classList.toggle(
        "has-native-pdf-annotations",
        stateRef.currentNativeLinkCount + stateRef.currentNativeCommentCount > 0
      );
    } catch (error) {
      App.debug?.("Annotazioni PDF native non disponibili", error);
      if (App.state === stateRef && localToken === stateRef.nativeAnnotationsLayerToken) layer.innerHTML = "";
    }
  };
})(window.PDFStudio);
