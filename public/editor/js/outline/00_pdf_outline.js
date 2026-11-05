/* ==========================================================
   outline/00_pdf_outline.js
   Sidebar Anteprime / Indice PDF modificabile
   ========================================================== */

(function (App) {
  const outlineRequests = new WeakMap();
  App.bindOutlineEvents = function bindOutlineEvents() {
    App.els.sidebarThumbTab.addEventListener("click", () => App.setSidebarMode("thumbs"));
    App.els.sidebarThumbTab.addEventListener("dblclick", async event => {
      event.preventDefault();
      await App.toggleExpandedThumbnails?.();
    });
    App.els.sidebarOutlineTab.addEventListener("click", () => App.setSidebarMode("outline"));
  };

  App.applyExpandedThumbnailsState = function applyExpandedThumbnailsState() {
    const expanded = !!App.state.thumbnailsExpanded;
    document.querySelector(".app")?.classList.toggle("thumbs-expanded", expanded);
    App.els.sidebarPanel?.classList.toggle("thumbs-expanded", expanded);
    App.els.sidebarThumbTab?.classList.toggle("expanded", expanded);
  };

  App.invalidateThumbnailRenderCache = function invalidateThumbnailRenderCache() {
    App.performance.thumbRenderQueue.length = 0;

    for (const page of App.state.pages) {
      page.thumbVersion = (page.thumbVersion || 0) + 1;
      page.thumbRenderedVersion = -1;
    }

    App.els.thumbs?.querySelectorAll("canvas").forEach(canvas => {
      canvas.classList.add("thumb-placeholder");
    });
  };

  App.toggleExpandedThumbnails = async function toggleExpandedThumbnails() {
    if (App.state.sidebarMode !== "thumbs") {
      await App.setSidebarMode("thumbs");
    }

    App.state.thumbnailsExpanded = !App.state.thumbnailsExpanded;
    App.applyExpandedThumbnailsState?.();
    App.invalidateThumbnailRenderCache?.();

    requestAnimationFrame(() => {
      App.scheduleVisibleThumbRenders?.();
    });

    setTimeout(() => App.scheduleVisibleThumbRenders?.(), 120);
    setTimeout(() => App.scheduleVisibleThumbRenders?.(), 260);
  };

  App.setSidebarMode = async function setSidebarMode(mode, options = {}) {
    App.state.sidebarMode = mode;
    if (App.documents?.shared) App.documents.shared.sidebarMode = mode;

    App.els.sidebarThumbTab.classList.toggle("active", mode === "thumbs");
    App.els.sidebarOutlineTab.classList.toggle("active", mode === "outline");
    App.els.sidebarThumbView.classList.toggle("hidden", mode !== "thumbs");
    App.els.sidebarOutlineView.classList.toggle("hidden", mode !== "outline");

    if (mode === "outline") {
      await App.renderPdfOutline(false);
    }

    if (mode === "thumbs") {
      App.applyExpandedThumbnailsState?.();
      requestAnimationFrame(() => App.ensureSelectedThumbVisible?.({ behavior: "auto" }));
      App.queueVisibleThumbRenders?.();
    }

    if (options.save !== false) App.scheduleLocalBackup?.();
  };

  App.markOutlineDirty = function markOutlineDirty(state = App.state) {
    state.outlineRevision = (state.outlineRevision || 0) + 1;
    outlineRequests.delete(state);
    state.outlineDirty = true;
    state.outlineItems = [];
    state.bookmarkTree = [];
    if (state === App.state) {
      App.els.outlineTree?.replaceChildren();
      App.hideOutlineContextMenu?.();
    }
  };

  App.getPdfSourcesForOutline = function getPdfSourcesForOutline(state = App.state) {
    const sources = new Map();

    state.pages.forEach((page, appPageIndex) => {
      if (page.blank || !page.sourceBytes) return;

      const sourceId = App.getPdfSourceKey(page);

      if (!sources.has(sourceId)) {
        sources.set(sourceId, {
          sourceId,
          sourceName: page.sourceName || "PDF",
          pageInfo: page,
          appPageIndexes: new Map(),
          appPageIds: new Map()
        });
      }

      sources.get(sourceId).appPageIndexes.set(page.sourcePageIndex, appPageIndex);
      sources.get(sourceId).appPageIds.set(appPageIndex, page.id);
    });

    return Array.from(sources.values());
  };

  App.reloadOriginalPdfOutline = async function reloadOriginalPdfOutline() {
    App.markOutlineDirty();
    await App.renderPdfOutline(true);
  };

  // Read into the owning state, even if the user switches tabs while PDF.js awaits.
  App.readDocumentOutline = async function readDocumentOutline(state = App.state) {
    if (!state.outlineDirty) return state.bookmarkTree || [];
    if (outlineRequests.has(state)) return outlineRequests.get(state);
    const revision = state.outlineRevision || 0;
    const sources = App.getPdfSourcesForOutline(state);
    const request = (async () => {
      const tree = [];

      for (const source of sources) {
        const pdf = await App.getPdfDocumentForPage(source.pageInfo, { sourceOnly: true });
        const outline = await pdf.getOutline();
        if ((state.outlineRevision || 0) !== revision) return state.bookmarkTree || [];

        if (!outline || !outline.length) continue;

        const children = await App.resolveOutlineItems(pdf, outline, source, []);
        if (!children.length) continue;

        tree.push({
          id: `source_${source.sourceId}`,
          originalKey: `source_${source.sourceId}`,
          title: source.sourceName,
          appPageIndex: null,
          pageId: null,
          children,
          sourceGroup: true,
          custom: false,
          original: true
        });
      }

      if ((state.outlineRevision || 0) !== revision) return state.bookmarkTree || [];
      state.outlineItems = App.cloneBookmarkTree(tree);
      state.bookmarkTree = App.cloneBookmarkTree(tree);
      state.outlineDirty = false;
      return state.bookmarkTree;
    })();
    outlineRequests.set(state, request);
    try {
      return await request;
    } finally {
      if (outlineRequests.get(state) === request) outlineRequests.delete(state);
    }
  };

  App.renderPdfOutline = async function renderPdfOutline() {
    const state = App.state;
    const revision = state.outlineRevision || 0;
    App.els.outlineTree.replaceChildren();
    App.hideOutlineContextMenu?.();
    if (!state.pages.length) {
      App.els.outlineStatus.textContent = "Apri un PDF per visualizzare l’indice.";
      return;
    }
    App.els.outlineStatus.textContent = "Lettura indice PDF...";
    try {
      const tree = await App.readDocumentOutline(state);
      if (App.state !== state || (state.outlineRevision || 0) !== revision) return;
      App.paintOutlineTree(tree);
    } catch (error) {
      if (App.state === state && (state.outlineRevision || 0) === revision) {
        App.els.outlineStatus.textContent = "Errore durante la lettura dell’indice.";
      }
      App.logDiagnosticError?.("Errore lettura indice PDF", error);
    }
  };

  App.resolveOutlineItems = async function resolveOutlineItems(pdf, outlineItems, source, path) {
    const resolved = [];

    for (let index = 0; index < outlineItems.length; index++) {
      const item = outlineItems[index];
      const itemPath = [...path, index];
      const appPageIndex = await App.resolveOutlineDestination(pdf, item.dest, source);
      const children = item.items?.length
        ? await App.resolveOutlineItems(pdf, item.items, source, itemPath)
        : [];

      if (appPageIndex === null && !children.length) continue;

      resolved.push({
        id: `orig_${source.sourceId}_${itemPath.join("_")}`,
        originalKey: `orig_${source.sourceId}_${itemPath.join("_")}`,
        title: item.title || "Voce indice",
        appPageIndex,
        pageId: appPageIndex !== null ? source.appPageIds.get(appPageIndex) || null : null,
        children,
        custom: false,
        original: true
      });
    }

    return resolved;
  };

  App.resolveOutlineDestination = async function resolveOutlineDestination(pdf, dest, source) {
    if (!dest) return null;

    try {
      const destination = typeof dest === "string" ? await pdf.getDestination(dest) : dest;
      if (!destination || destination[0] == null) return null;

      const pdfPageIndex = typeof destination[0] === "object"
        ? await pdf.getPageIndex(destination[0])
        : Number(destination[0]);

      if (!Number.isFinite(pdfPageIndex)) return null;

      return source.appPageIndexes.has(pdfPageIndex)
        ? source.appPageIndexes.get(pdfPageIndex)
        : null;
    } catch (error) {
      App.logDiagnosticWarning?.(`Destinazione indice non risolta: ${source.sourceName}`);
      return null;
    }
  };

  App.cloneBookmarkTree = function cloneBookmarkTree(items) {
    return (items || []).map(item => ({
      ...item,
      children: App.cloneBookmarkTree(item.children || [])
    }));
  };

  App.paintOutlineTree = function paintOutlineTree(items) {
    App.els.outlineTree.innerHTML = "";

    const tree = Array.isArray(items) ? items : [];

    if (!tree.length) {
      App.els.outlineStatus.textContent = "Questo PDF non contiene un indice navigabile.";
      return;
    }

    App.els.outlineStatus.textContent = "";
    const fragment = document.createDocumentFragment();

    tree.forEach(item => {
      fragment.appendChild(App.createOutlineNode(item, 0));
    });

    App.els.outlineTree.appendChild(fragment);
    App.highlightActiveOutlinePage();
  };

  App.createOutlineNode = function createOutlineNode(item, level) {
    App.resolveBookmarkPage(item);

    const wrapper = document.createElement("div");
    wrapper.className = `outline-node level-${Math.min(level, 5)}`;
    wrapper.classList.toggle("custom-outline-node", !!item.custom);
    wrapper.dataset.outlineId = item.id || "";

    const row = document.createElement("button");
    row.type = "button";
    row.className = "outline-row";
    row.style.setProperty("--outline-level", level);
    row.dataset.outlineId = item.id || "";
    row.dataset.custom = item.custom ? "1" : "0";
    row.dataset.outlineLevel = String(level);
    row.dataset.pageIndex = item.appPageIndex !== null && item.appPageIndex !== undefined ? String(item.appPageIndex) : "";

    const hasChildren = !!item.children?.length;
    const isOpen = App.state.outlineOpenState?.[item.id] !== false;
    wrapper.classList.toggle("collapsed", hasChildren && !isOpen);

    const pageLabel = item.appPageIndex !== null && item.appPageIndex !== undefined ? `Pag. ${item.appPageIndex + 1}` : "";

    row.innerHTML = `
      <span class="outline-chevron" aria-hidden="true"></span>
      <span class="outline-title"></span>
      <span class="outline-page">${pageLabel}</span>
    `;

    const chevron = row.querySelector(".outline-chevron");
    chevron.textContent = hasChildren ? (isOpen ? "▾" : "▸") : "";
    row.querySelector(".outline-title").textContent = item.title;

    row.addEventListener("contextmenu", event => {
      App.showOutlineContextMenu?.(event, item);
    });

    chevron.addEventListener("click", event => {
      if (!hasChildren) return;
      event.preventDefault();
      event.stopPropagation();
      App.toggleOutlineNode(item.id, wrapper, chevron);
    });

    row.addEventListener("click", async event => {
      if (event.target.closest(".outline-chevron")) return;

      if (item.appPageIndex !== null && item.appPageIndex !== undefined) {
        await App.selectPage(item.appPageIndex, true);
        App.highlightActiveOutlinePage();
        return;
      }

      if (hasChildren) {
        App.toggleOutlineNode(item.id, wrapper, chevron);
      }
    });

    wrapper.appendChild(row);

    if (hasChildren) {
      const children = document.createElement("div");
      children.className = "outline-children";

      item.children.forEach(child => {
        children.appendChild(App.createOutlineNode(child, level + 1));
      });

      wrapper.appendChild(children);
    }

    return wrapper;
  };

  App.toggleOutlineNode = function toggleOutlineNode(id, wrapper, chevron) {
    App.state.outlineOpenState = App.state.outlineOpenState || {};
    const willCollapse = !wrapper.classList.contains("collapsed");

    wrapper.classList.toggle("collapsed", willCollapse);
    App.state.outlineOpenState[id] = !willCollapse;
    chevron.textContent = willCollapse ? "▸" : "▾";

    App.scheduleLocalBackup?.();
  };

  App.resolveBookmarkPage = function resolveBookmarkPage(item) {
    if (!item) return item;

    if (item.pageId) {
      const resolved = App.state.pages.findIndex(page => page.id === item.pageId);
      if (resolved >= 0) {
        item.appPageIndex = resolved;
        item.pageIndex = resolved;
      } else {
        item.appPageIndex = null;
        item.pageIndex = null;
      }
    }

    if (item.appPageIndex === undefined && item.pageIndex !== undefined) {
      item.appPageIndex = item.pageIndex;
    }

    if (item.appPageIndex !== null && item.appPageIndex !== undefined) {
      if (item.appPageIndex < 0 || item.appPageIndex >= App.state.pages.length) {
        item.appPageIndex = null;
        item.pageIndex = null;
      }
    }

    return item;
  };

  App.highlightActiveOutlinePage = function highlightActiveOutlinePage() {
    const current = App.state.selectedPageIndex;
    const rows = Array.from(App.els.outlineTree.querySelectorAll(".outline-row"));

    rows.forEach(row => row.classList.remove("active-outline-page"));

    if (!Number.isFinite(current) || current < 0) return;

    rows.forEach(row => {
      const pageIndex = Number(row.dataset.pageIndex);
      if (Number.isFinite(pageIndex) && pageIndex === current) {
        row.classList.add("active-outline-page");
      }
    });
  };
})(window.PDFStudio);
