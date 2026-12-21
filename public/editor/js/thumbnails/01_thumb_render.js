/* ==========================================================
   thumbnails/01_thumb_render.js
   Rendering miniature
   ========================================================== */

(function (App) {
  App.cancelSelectedThumbScroll = function cancelSelectedThumbScroll() {
    if (!App.performance?.thumbScrollRAF) return;
    cancelAnimationFrame(App.performance.thumbScrollRAF);
    App.performance.thumbScrollRAF = null;
  };

  App.scrollThumbsTo = function scrollThumbsTo(targetTop, targetLeft, options = {}) {
    const container = App.els?.thumbs;
    if (!container) return;

    const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
    const maxLeft = Math.max(0, container.scrollWidth - container.clientWidth);
    const top = App.clamp?.(targetTop, 0, maxTop) ?? Math.max(0, Math.min(maxTop, targetTop));
    const left = App.clamp?.(targetLeft, 0, maxLeft) ?? Math.max(0, Math.min(maxLeft, targetLeft));
    const startTop = container.scrollTop;
    const startLeft = container.scrollLeft;
    const distance = Math.hypot(top - startTop, left - startLeft);

    App.cancelSelectedThumbScroll?.();
    if (distance < 1) return;

    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (options.behavior === "auto" || reduceMotion) {
      container.scrollTop = top;
      container.scrollLeft = left;
      return;
    }

    const duration = App.clamp?.(130 + distance * 0.16, 150, 280)
      ?? Math.max(150, Math.min(280, 130 + distance * 0.16));
    const startedAt = window.performance?.now?.() ?? Date.now();

    const step = timestamp => {
      const elapsed = Math.max(0, timestamp - startedAt);
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);

      container.scrollTop = startTop + (top - startTop) * eased;
      container.scrollLeft = startLeft + (left - startLeft) * eased;

      if (progress < 1) {
        App.performance.thumbScrollRAF = requestAnimationFrame(step);
      } else {
        App.performance.thumbScrollRAF = null;
      }
    };

    App.performance.thumbScrollRAF = requestAnimationFrame(step);
  };

  const thumbSelections = new WeakMap();

  App.updateThumbSelection = function updateThumbSelection() {
    const container = App.els?.thumbs;
    if (!container) return;

    const current = App.state?.selectedPageIndex ?? -1;
    const selectedIndexes = App.getSelectedPageIndexes?.() || (current >= 0 ? [current] : []);
    const selected = new Set(selectedIndexes);
    const selectionOrder = new Map(selectedIndexes.map((index, order) => [index, order + 1]));
    const isMultiple = selectedIndexes.length > 1;

    if (App.els?.pageSelectionStatus) {
      App.els.pageSelectionStatus.textContent = isMultiple ? `${selectedIndexes.length} selezionate` : "";
      App.els.pageSelectionStatus.classList.toggle("hidden", !isMultiple);
    }

    const previous = thumbSelections.get(container);
    const touched = new Set([...selected, current]);
    let nodes;
    if (previous && container.children && previous.pages === App.state.pages &&
        previous.length === container.children.length) {
      nodes = [...new Set([...previous.touched, ...touched])]
        .map(index => container.children[index]).filter(Boolean);
    } else {
      nodes = container.querySelectorAll(".thumb");
    }
    thumbSelections.set(container, { pages: App.state.pages, length: container.children?.length, touched });
    nodes.forEach(node => {
      const index = Number(node.dataset.index);
      const isSelected = selected.has(index);
      node.tabIndex = index === current ? 0 : -1;
      const page = App.state.pages?.[index];
      if (page) node.setAttribute?.("aria-label", `Pagina ${index + 1}${isSelected ? ', selezionata' : ''}. ${page.blank ? 'Pagina vuota' : page.sourceName || 'PDF'}`);
      node.classList.toggle("selected", index === current);
      node.classList.toggle("page-current", index === current);
      node.classList.toggle("page-selected", isSelected);
      node.classList.toggle("page-multi-selected", isMultiple && isSelected);
      if (isMultiple && isSelected) node.dataset.selectionOrder = String(selectionOrder.get(index));
      else delete node.dataset.selectionOrder;
    });
  };

  App.ensureSelectedThumbVisible = function ensureSelectedThumbVisible(options = {}) {
    if (App.getSetting?.("keepActiveThumbVisible") === false && !options.force) return;
    const container = App.els?.thumbs;
    const index = App.state?.selectedPageIndex;

    if (!container || App.state?.sidebarMode !== "thumbs" || index < 0 || !container.offsetParent) return;

    const selectedThumb = container.querySelector(`.thumb[data-index="${index}"]`);
    if (!selectedThumb) return;

    const containerRect = container.getBoundingClientRect();
    const thumbRect = selectedThumb.getBoundingClientRect();
    const edgeGap = 8;
    let top = container.scrollTop;
    let left = container.scrollLeft;

    if (thumbRect.height > containerRect.height - edgeGap * 2) {
      top += thumbRect.top - containerRect.top - edgeGap;
    } else if (thumbRect.top < containerRect.top + edgeGap) {
      top += thumbRect.top - containerRect.top - edgeGap;
    } else if (thumbRect.bottom > containerRect.bottom - edgeGap) {
      top += thumbRect.bottom - containerRect.bottom + edgeGap;
    }

    if (thumbRect.width > containerRect.width - edgeGap * 2) {
      left += thumbRect.left - containerRect.left - edgeGap;
    } else if (thumbRect.left < containerRect.left + edgeGap) {
      left += thumbRect.left - containerRect.left - edgeGap;
    } else if (thumbRect.right > containerRect.right - edgeGap) {
      left += thumbRect.right - containerRect.right + edgeGap;
    }

    const targetTop = Math.max(0, top);
    const targetLeft = Math.max(0, left);
    const needsScroll = Math.abs(targetTop - container.scrollTop) > 1
      || Math.abs(targetLeft - container.scrollLeft) > 1;

    if (!needsScroll) return;

    App.scrollThumbsTo?.(targetTop, targetLeft, {
      behavior: options.behavior || "smooth"
    });
  };

  App.renderThumbs = async function renderThumbs() {
    App.bindThumbDragContainerEvents?.();
    const used = new Set();
    const orderedNodes = [];
    const selectedIndexes = App.getSelectedPageIndexes?.() || [];
    const selectedSet = new Set(selectedIndexes);
    const selectionOrder = new Map(selectedIndexes.map((index, order) => [index, order + 1]));
    const isMultiple = selectedIndexes.length > 1;

    if (App.els?.pageSelectionStatus) {
      App.els.pageSelectionStatus.textContent = isMultiple ? `${selectedIndexes.length} selezionate` : "";
      App.els.pageSelectionStatus.classList.toggle("hidden", !isMultiple);
    }

    for (let i = 0; i < App.state.pages.length; i++) {
      const pageInfo = App.state.pages[i];
      used.add(pageInfo.id);

      let item = App.state.thumbMap.get(pageInfo.id);

      if (!item) {
        item = App.createThumb(pageInfo);
        App.state.thumbMap.set(pageInfo.id, item);
      }

      item.wrapper.dataset.index = i;
      item.wrapper.tabIndex = i === App.state.selectedPageIndex ? 0 : -1;
      item.wrapper.setAttribute('role', 'group');
      item.wrapper.setAttribute('aria-label', `Pagina ${i + 1}${selectedSet.has(i) ? ', selezionata' : ''}. ${pageInfo.blank ? 'Pagina vuota' : pageInfo.sourceName || 'PDF'}`);
      item.wrapper.classList.toggle("selected", i === App.state.selectedPageIndex);
      const isSelected = selectedSet.has(i);
      item.wrapper.classList.toggle("page-selected", isSelected);
      item.wrapper.classList.toggle("page-current", i === App.state.selectedPageIndex);
      item.wrapper.classList.toggle("page-multi-selected", isMultiple && isSelected);
      if (isMultiple && isSelected) item.wrapper.dataset.selectionOrder = String(selectionOrder.get(i));
      else delete item.wrapper.dataset.selectionOrder;

      const rotationBadge = pageInfo.rotation ? ` <span class="thumb-rotate-badge">↻ ${pageInfo.rotation}°</span>` : "";
      const infoHtml = `<span>${App.pageLabel(i)}${rotationBadge}</span><span>${App.escapeHtml?.(pageInfo.blank ? "vuota" : pageInfo.sourceName) || ""}</span>`;
      if (item.infoHtml !== infoHtml) {
        item.info.innerHTML = infoHtml;
        item.infoHtml = infoHtml;
      }

      orderedNodes.push(item.wrapper);
    }

    App.removeUnusedThumbs(used);
    const children = App.els.thumbs.children;
    const orderChanged = children.length !== orderedNodes.length || orderedNodes.some((node, index) => children[index] !== node);
    if (orderChanged) {
      const fragment = document.createDocumentFragment();
      orderedNodes.forEach(node => fragment.appendChild(node));
      App.els.thumbs.replaceChildren(fragment);
    }
    thumbSelections.set(App.els.thumbs, {
      pages: App.state.pages, length: orderedNodes.length,
      touched: new Set([...selectedIndexes, App.state.selectedPageIndex])
    });
    App.observeThumbVisibility?.();
    App.trimThumbnailCache?.();

    App.scheduleVisibleThumbRenders?.();
  };

  App.getThumbnailRenderScale = function getThumbnailRenderScale(pageInfo, canvas, visible = App.getVisibleRect(pageInfo)) {
    const expanded = !!App.state.thumbnailsExpanded;
    const dpr = App.clamp?.(window.devicePixelRatio || 1, 1.5, 3) || Math.min(3, Math.max(1.5, window.devicePixelRatio || 1));

    const rect = canvas?.getBoundingClientRect?.();
    const wrapperRect = canvas?.closest?.(".thumb")?.getBoundingClientRect?.();
    const sidebarRect = App.els.sidebarPanel?.getBoundingClientRect?.();

    const measuredCssWidth = rect?.width || 0;
    const wrapperCssWidth = wrapperRect?.width ? Math.max(1, wrapperRect.width - (expanded ? 18 : 16)) : 0;
    const fallbackCssWidth = expanded
      ? Math.max(150, Math.min(230, (sidebarRect?.width || 520) / 3))
      : Math.max(140, Math.min(210, (sidebarRect?.width || 220) - 28));

    const cssWidth = Math.max(80, measuredCssWidth || wrapperCssWidth || fallbackCssWidth);
    const qualityFactor = App.getThumbnailQualityFactor?.() || 1;
    const supersample = (expanded ? 1.18 : 1.45) * qualityFactor;
    const rawScale = (cssWidth * dpr * supersample) / Math.max(1, visible.w || pageInfo?.width || 1);

    const minScale = (expanded ? 0.48 : 0.42) * Math.min(1, qualityFactor);
    const baseMaxScale = App.state.isLargePdf
      ? (expanded ? 0.78 : 0.62)
      : (expanded ? 1.05 : 0.82);
    const maxScale = Math.max(baseMaxScale, baseMaxScale * Math.max(1, qualityFactor));

    return App.clamp?.(rawScale, minScale, maxScale) || Math.min(maxScale, Math.max(minScale, rawScale));
  };

  App.renderThumbCanvas = async function renderThumbCanvas(pageInfo, canvas) {
    const state = App.state;
    const visible = App.getVisibleRect(pageInfo);
    const scale = App.getThumbnailRenderScale?.(pageInfo, canvas, visible) || (App.state.thumbnailsExpanded ? 0.48 : 0.42);
    const ctx = canvas.getContext("2d", { alpha: false });

    const targetWidth = Math.max(1, Math.round(visible.w * scale));
    const targetHeight = Math.max(1, Math.round(visible.h * scale));

    if (canvas.width !== targetWidth) canvas.width = targetWidth;
    if (canvas.height !== targetHeight) canvas.height = targetHeight;

    canvas.style.aspectRatio = `${targetWidth} / ${targetHeight}`;
    canvas.style.height = "auto";

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = (App.getSetting?.("thumbnailQuality") === "low") ? "medium" : "high";
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    await App.waitForPageCanvasImages?.(pageInfo);
    if (App.state !== state) return false;

    if (pageInfo.blank) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      App.drawImagePageBackground?.(ctx, pageInfo, scale, visible);
    } else {
      try {
        const page = await App.getPdfPageForPageInfo(pageInfo);
        if (App.state !== state) return false;
        const viewport = page.getViewport({ scale, rotation: ((pageInfo.pdfRotation || 0) + (pageInfo.rotation || 0)) % 360 });

        await page.render({
          canvasContext: ctx,
          viewport,
          transform: [1, 0, 0, 1, -visible.x * scale, -visible.y * scale]
        }).promise;
      } catch (error) {
        App.debug("Errore miniatura", error);
        ctx.fillStyle = "#fff5f5";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
    }

    if (App.state !== state) return false;
    App.drawAnnotationsOnCanvas(ctx, pageInfo, scale, visible);
    return true;
  };
})(window.PDFStudio);
