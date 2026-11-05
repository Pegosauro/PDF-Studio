/* ==========================================================
   thumbnails/02_thumb_events.js
   Creazione miniature e riordino via drag & drop (pointer-based)
   - Overlay flottante della pagina trascinata che segue il cursore
   - Nessuna pagina trascinata visibile nell'elenco: solo lo slot d'origine
     svuotato e l'indicatore del punto di inserimento
   - Auto-scroll quando si trascina vicino ai bordi
   ========================================================== */

(function (App) {
  const DRAG_THRESHOLD = 5;       // px prima che il click diventi trascinamento
  const AUTOSCROLL_MARGIN = 52;   // px dai bordi entro cui scatta l'auto-scroll
  const AUTOSCROLL_MAX = 18;      // px per frame al massimo

  /* Mantenuta per compatibilità con renderThumbs: il binding ora è per-thumb. */
  App.bindThumbDragContainerEvents = function bindThumbDragContainerEvents() {
    /* Nessun listener a livello container: il drag è gestito via pointer events. */
  };

  App.createThumb = function createThumb(pageInfo) {
    const wrapper = document.createElement("div");
    wrapper.className = "thumb";

    const canvas = document.createElement("canvas");
    canvas.width = 120;
    canvas.height = 160;
    canvas.classList.add("thumb-placeholder");
    wrapper.appendChild(canvas);

    const info = document.createElement("div");
    info.className = "thumb-info";
    wrapper.appendChild(info);

    const actions = document.createElement("div");
    actions.className = "thumb-actions";
    actions.innerHTML = `
      <button class="btn small thumb-rotate-btn" data-act="rotate-left" title="Ruota di 90° in senso antiorario" aria-label="Ruota di 90° in senso antiorario">
        <img src="icons/tools/rotate-counterclockwise.svg" alt="" aria-hidden="true">
      </button>
      <button class="btn small thumb-rotate-btn" data-act="rotate-right" title="Ruota di 90° in senso orario" aria-label="Ruota di 90° in senso orario">
        <img src="icons/tools/rotate-clockwise.svg" alt="" aria-hidden="true">
      </button>
      <button class="btn small danger" data-act="del" title="Elimina pagina" aria-label="Elimina pagina">Elimina</button>
    `;
    wrapper.appendChild(actions);

    wrapper.addEventListener("click", async event => {
      if (event.target.closest?.("[data-act]")) return;
      if (App.state.thumbDragSuppressClick) {
        App.state.thumbDragSuppressClick = false;
        return;
      }
      await App.handlePageThumbClick(event, Number(wrapper.dataset.index));
    });

    wrapper.addEventListener('keydown', async event => {
      if (event.target !== wrapper) return;
      const index = Number(wrapper.dataset.index);
      let next = index;
      if (['ArrowDown', 'ArrowRight'].includes(event.key)) next = Math.min(App.state.pages.length - 1, index + 1);
      else if (['ArrowUp', 'ArrowLeft'].includes(event.key)) next = Math.max(0, index - 1);
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = App.state.pages.length - 1;
      else if (!['Enter', ' '].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      await App.handlePageThumbClick(event, next);
      const page = App.state.pages[next];
      App.state.thumbMap.get(page?.id)?.wrapper.focus({ preventScroll: true });
      App.ensureSelectedThumbVisible?.({ behavior: 'auto' });
    });

    wrapper.addEventListener("contextmenu", async event => {
      await App.showPageContextMenu(event, Number(wrapper.dataset.index));
    });

    wrapper.addEventListener("pointerdown", event => {
      App.onThumbPointerDown?.(event, wrapper);
    });

    actions.addEventListener("click", async event => {
      const action = event.target.closest?.("[data-act]")?.dataset.act;
      if (!action) return;

      event.stopPropagation();

      const index = Number(wrapper.dataset.index);

      if (action === "rotate-left" || action === "rotate-right") {
        await App.ensurePageContextSelection?.(index);
        await App.rotateSelectedPages?.(action === "rotate-left" ? -90 : 90);
        App.requestImmediateLocalBackup?.("rotazione pagine");
        return;
      }

      let changed = false;

      if (action === "del") {
        changed = await App.deletePage(index);
      }

      if (!changed) return;
      App.requestImmediateLocalBackup?.("modifica pagine");
      await App.refreshAll();
    });

    return { wrapper, canvas, info };
  };

  /* ---------- Avvio / soglia ---------- */

  App.onThumbPointerDown = function onThumbPointerDown(event, wrapper) {
    if (event.button !== 0) return;                       // solo tasto sinistro
    if (event.target.closest?.("[data-act]")) return;     // non sui pulsanti azione

    const sourceIndex = Number(wrapper?.dataset?.index);
    if (!Number.isFinite(sourceIndex) || sourceIndex < 0) return;

    App.state.thumbDragPending = {
      wrapper,
      sourceIndex,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY
    };

    window.addEventListener("pointermove", App.onThumbPointerMove);
    window.addEventListener("pointerup", App.onThumbPointerUp);
    window.addEventListener("pointercancel", App.onThumbPointerUp);
  };

  App.onThumbPointerMove = function onThumbPointerMove(event) {
    const pending = App.state.thumbDragPending;
    if (!pending || event.pointerId !== pending.pointerId) return;

    if (!App.state.thumbDrag) {
      const dist = Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY);
      if (dist < DRAG_THRESHOLD) return;
      App.beginThumbDrag?.(pending, event);
    }

    event.preventDefault();
    App.moveThumbDragOverlay?.(event);
    App.updateThumbDropPreview?.(event);
    App.handleThumbAutoScroll?.(event);
  };

  App.onThumbPointerUp = async function onThumbPointerUp(event) {
    const pending = App.state.thumbDragPending;
    if (pending && event.pointerId !== pending.pointerId) return;

    window.removeEventListener("pointermove", App.onThumbPointerMove);
    window.removeEventListener("pointerup", App.onThumbPointerUp);
    window.removeEventListener("pointercancel", App.onThumbPointerUp);

    App.state.thumbDragPending = null;

    if (App.state.thumbDrag) {
      App.state.thumbDragSuppressClick = true;          // evita che parta la selezione
      setTimeout(() => { App.state.thumbDragSuppressClick = false; }, 0);
      await App.commitThumbDragDrop?.(event);
    }
  };

  App.beginThumbDrag = function beginThumbDrag(pending, event) {
    const { wrapper, sourceIndex } = pending;

    App.state.thumbDrag = {
      sourceIndex,
      insertIndex: sourceIndex,
      orientation: App.getThumbDragOrientation?.() || "vertical",
      pointerId: pending.pointerId
    };

    const rect = wrapper.getBoundingClientRect();
    App.state.thumbDrag.grabOffsetX = event.clientX - rect.left;
    App.state.thumbDrag.grabOffsetY = event.clientY - rect.top;
    App.state.thumbDrag.width = rect.width;

    App.buildThumbDragOverlay?.(wrapper, rect);

    wrapper.classList.add("thumb-dragging-source");
    App.els.thumbs?.classList.add("thumbs-drag-active");
  };

  /* ---------- Overlay flottante ---------- */

  App.buildThumbDragOverlay = function buildThumbDragOverlay(wrapper, rect) {
    const overlay = wrapper.cloneNode(true);
    overlay.classList.remove("thumb-dragging-source", "selected", "page-selected", "page-current");
    overlay.classList.add("thumb-drag-overlay");
    overlay.removeAttribute("data-index");
    overlay.querySelector(".thumb-actions")?.remove();

    // cloneNode non copia i pixel del canvas: li ridisegno dalla sorgente.
    const srcCanvas = wrapper.querySelector("canvas");
    const dstCanvas = overlay.querySelector("canvas");
    if (srcCanvas && dstCanvas) {
      dstCanvas.width = srcCanvas.width;
      dstCanvas.height = srcCanvas.height;
      try {
        dstCanvas.getContext("2d")?.drawImage(srcCanvas, 0, 0);
      } catch (_) {}
    }

    overlay.style.width = `${Math.round(rect.width)}px`;
    document.body.appendChild(overlay);
    App.state.thumbDrag.overlay = overlay;
  };

  App.moveThumbDragOverlay = function moveThumbDragOverlay(event) {
    const drag = App.state.thumbDrag;
    if (!drag?.overlay) return;
    const x = event.clientX - (drag.grabOffsetX || 0);
    const y = event.clientY - (drag.grabOffsetY || 0);
    drag.overlay.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) rotate(-2deg) scale(1.04)`;
  };

  /* ---------- Auto-scroll ai bordi ---------- */

  App.handleThumbAutoScroll = function handleThumbAutoScroll(event) {
    const thumbs = App.els?.thumbs;
    if (!thumbs) return;
    const box = thumbs.getBoundingClientRect();

    let speed = 0;
    if (event.clientY < box.top + AUTOSCROLL_MARGIN) {
      const ratio = (box.top + AUTOSCROLL_MARGIN - event.clientY) / AUTOSCROLL_MARGIN;
      speed = -Math.ceil(ratio * AUTOSCROLL_MAX);
    } else if (event.clientY > box.bottom - AUTOSCROLL_MARGIN) {
      const ratio = (event.clientY - (box.bottom - AUTOSCROLL_MARGIN)) / AUTOSCROLL_MARGIN;
      speed = Math.ceil(ratio * AUTOSCROLL_MAX);
    }

    App.state.thumbAutoScrollSpeed = speed;
    if (speed === 0) {
      App.stopThumbAutoScroll?.();
      return;
    }
    if (App.state.thumbAutoScrollRAF) return;

    const step = () => {
      const sp = App.state.thumbAutoScrollSpeed || 0;
      if (!App.state.thumbDrag || sp === 0) {
        App.state.thumbAutoScrollRAF = null;
        return;
      }
      thumbs.scrollTop += sp;
      App.state.thumbAutoScrollRAF = requestAnimationFrame(step);
    };
    App.state.thumbAutoScrollRAF = requestAnimationFrame(step);
  };

  App.stopThumbAutoScroll = function stopThumbAutoScroll() {
    if (App.state.thumbAutoScrollRAF) {
      cancelAnimationFrame(App.state.thumbAutoScrollRAF);
      App.state.thumbAutoScrollRAF = null;
    }
    App.state.thumbAutoScrollSpeed = 0;
  };

  /* ---------- Geometria del punto di inserimento (invariata) ---------- */

  App.getThumbDragOrientation = function getThumbDragOrientation() {
    const thumbs = App.els?.thumbs;
    if (!thumbs) return "vertical";
    const style = getComputedStyle(thumbs);
    const columns = style.gridTemplateColumns && style.gridTemplateColumns !== "none"
      ? style.gridTemplateColumns.split(" ").filter(Boolean).length
      : 1;
    return (style.display === "grid" && columns > 1) ? "grid" : "vertical";
  };

  App.getThumbDropRows = function getThumbDropRows(thumbs = []) {
    const rows = [];
    const sorted = thumbs
      .map(node => ({ node, rect: node.getBoundingClientRect(), index: Number(node.dataset.index) }))
      .filter(item => Number.isFinite(item.index))
      .sort((a, b) => (a.rect.top - b.rect.top) || (a.rect.left - b.rect.left));

    for (const item of sorted) {
      const last = rows[rows.length - 1];
      if (!last || Math.abs(item.rect.top - last.top) > Math.max(12, item.rect.height * 0.35)) {
        rows.push({ top: item.rect.top, bottom: item.rect.bottom, items: [item] });
      } else {
        last.items.push(item);
        last.top = Math.min(last.top, item.rect.top);
        last.bottom = Math.max(last.bottom, item.rect.bottom);
      }
    }

    rows.forEach(row => row.items.sort((a, b) => a.rect.left - b.rect.left));
    return rows;
  };

  App.getThumbDropInsertIndex = function getThumbDropInsertIndex(event) {
    if (!App.state.pages.length) return 0;
    const thumbs = Array.from(App.els?.thumbs?.querySelectorAll?.(".thumb") || [])
      .filter(node => node?.isConnected && Number.isFinite(Number(node.dataset.index)));
    if (!thumbs.length) return App.state.pages.length;

    const orientation = App.getThumbDragOrientation?.() || "vertical";
    let insertIndex = App.state.pages.length;

    if (orientation !== "grid") {
      const sorted = thumbs
        .map(node => ({ rect: node.getBoundingClientRect(), index: Number(node.dataset.index) }))
        .sort((a, b) => a.rect.top - b.rect.top);

      for (const item of sorted) {
        if (event.clientY < item.rect.top + item.rect.height / 2) {
          insertIndex = item.index;
          break;
        }
      }
      return App.clamp?.(insertIndex, 0, App.state.pages.length) ?? Math.max(0, Math.min(App.state.pages.length, insertIndex));
    }

    const rows = App.getThumbDropRows?.(thumbs) || [];
    for (const row of rows) {
      const rowMid = row.top + (row.bottom - row.top) / 2;
      if (event.clientY < row.top - 10) {
        insertIndex = row.items[0]?.index ?? insertIndex;
        break;
      }
      if (event.clientY <= row.bottom + 10 || event.clientY < rowMid) {
        insertIndex = (row.items[row.items.length - 1]?.index ?? App.state.pages.length) + 1;
        for (const item of row.items) {
          if (event.clientX < item.rect.left + item.rect.width / 2) {
            insertIndex = item.index;
            break;
          }
        }
        break;
      }
    }

    return App.clamp?.(insertIndex, 0, App.state.pages.length) ?? Math.max(0, Math.min(App.state.pages.length, insertIndex));
  };

  App.getThumbDropTargetForInsertIndex = function getThumbDropTargetForInsertIndex(insertIndex) {
    const thumbs = Array.from(App.els?.thumbs?.querySelectorAll?.(".thumb") || [])
      .filter(node => node?.isConnected && Number.isFinite(Number(node.dataset.index)))
      .sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index));

    const beforeNode = thumbs.find(node => Number(node.dataset.index) >= insertIndex) || null;
    const afterNode = beforeNode ? null : thumbs[thumbs.length - 1] || null;
    return { beforeNode, afterNode, thumbs };
  };

  /* ---------- Indicatore del punto di inserimento ---------- */

  App.updateThumbDropPreview = function updateThumbDropPreview(event) {
    const drag = App.state.thumbDrag;
    if (!drag || !App.els?.thumbs) return;

    const orientation = App.getThumbDragOrientation?.() || "vertical";
    const insertIndex = App.getThumbDropInsertIndex?.(event) ?? drag.sourceIndex;

    if (drag.insertIndex === insertIndex && drag.orientation === orientation && drag.indicatorPlaced) return;
    drag.insertIndex = insertIndex;
    drag.orientation = orientation;
    drag.indicatorPlaced = true;

    App.els.thumbs.classList.toggle("thumbs-drop-grid", orientation === "grid");

    App.els.thumbs.querySelectorAll(".thumb-drop-before,.thumb-drop-after").forEach(node => {
      node.classList.remove("thumb-drop-before", "thumb-drop-after");
    });

    const { beforeNode, afterNode } = App.getThumbDropTargetForInsertIndex?.(insertIndex) || {};
    if (beforeNode) {
      beforeNode.classList.add("thumb-drop-before");
    } else if (afterNode) {
      afterNode.classList.add("thumb-drop-after");
    }
  };

  App.hideThumbDropPlaceholder = function hideThumbDropPlaceholder() {
    App.els.thumbs?.querySelectorAll?.(".thumb-drop-before,.thumb-drop-after").forEach(node => {
      node.classList.remove("thumb-drop-before", "thumb-drop-after");
    });
    App.els.thumbs?.classList.remove("thumbs-drop-grid");
  };

  /* ---------- Commit ---------- */

  App.getThumbMoveTargetIndex = function getThumbMoveTargetIndex(from, insertIndex) {
    const count = App.state.pages.length;
    if (!count) return -1;
    let target = Number(insertIndex);
    if (from < target) target -= 1;
    target = App.clamp?.(target, 0, count - 1) ?? Math.max(0, Math.min(count - 1, target));
    return target;
  };

  App.commitThumbDragDrop = async function commitThumbDragDrop() {
    const drag = App.state.thumbDrag;
    if (!drag) return false;

    const from = Number(drag.sourceIndex);
    const to = App.getThumbMoveTargetIndex?.(from, drag.insertIndex) ?? from;

    App.cleanupThumbDrag?.();

    if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) {
      App.renderThumbs?.();
      return false;
    }

    App.movePage(from, to);
    App.setSinglePageSelection?.(to);
    App.requestImmediateLocalBackup?.("riordino pagine");
    await App.refreshAll?.();
    App.showToast?.("Pagina spostata", "info");
    App.setStatus?.(`Pagina spostata in posizione ${to + 1}`);
    return true;
  };

  App.cleanupThumbDrag = function cleanupThumbDrag() {
    App.stopThumbAutoScroll?.();
    App.hideThumbDropPlaceholder?.();
    App.state.thumbDrag?.overlay?.remove?.();
    App.els.thumbs?.classList.remove("thumbs-drag-active");
    App.els.thumbs?.querySelectorAll?.(".thumb-dragging-source").forEach(node => {
      node.classList.remove("thumb-dragging-source");
    });
    App.state.thumbDrag = null;
  };
})(window.PDFStudio);
