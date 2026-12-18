/* ==========================================================
   pdf/06_pdf_search.js
   Ricerca globale nel testo nativo PDF
   ========================================================== */

(function (App) {
  App.pdfSearch = {
    open: false,
    query: "",
    results: [],
    currentIndex: -1,
    searching: false,
    token: 0,
    debounceTimer: null,
    scrollPending: false,
    textCache: new Map()
  };

  App.getPdfSearchCacheKey = function getPdfSearchCacheKey(pageInfo) {
    if (!pageInfo || pageInfo.blank) return null;
    return `${App.getNativePdfRenderKey?.(pageInfo) || App.getPdfSourceKey?.(pageInfo) || pageInfo.sourceId || pageInfo.id}:${pageInfo.sourcePageIndex || 0}`;
  };

  App.textFromPdfTextContent = function textFromPdfTextContent(textContent) {
    return (textContent?.items || [])
      .map(item => String(item?.str || ""))
      .join("");
  };

  App.cachePdfSearchTextContent = function cachePdfSearchTextContent(pageInfo, textContent) {
    const key = App.getPdfSearchCacheKey?.(pageInfo);
    if (!key) return;
    App.pdfSearch.textCache.set(key, Promise.resolve({
      text: App.textFromPdfTextContent?.(textContent) || ""
    }));
  };

  App.getPdfSearchPageData = async function getPdfSearchPageData(pageInfo) {
    const key = App.getPdfSearchCacheKey?.(pageInfo);
    if (!key) return { text: "" };

    if (!App.pdfSearch.textCache.has(key)) {
      const pending = (async () => {
        const page = await App.getPdfPageForPageInfo?.(pageInfo);
        if (!page) return { text: "" };
        const textContent = await App.getSelectablePdfTextContent(pageInfo, page);
        return { text: App.textFromPdfTextContent?.(textContent) || "" };
      })();

      App.pdfSearch.textCache.set(key, pending);
      pending.catch(() => App.pdfSearch.textCache.delete(key));
    }

    return App.pdfSearch.textCache.get(key);
  };

  App.findPdfTextOccurrences = function findPdfTextOccurrences(text, query) {
    const source = String(text || "").toLocaleLowerCase("it");
    const needle = String(query || "").toLocaleLowerCase("it");
    if (!needle) return [];

    const offsets = [];
    let from = 0;
    while (from <= source.length - needle.length) {
      const index = source.indexOf(needle, from);
      if (index < 0) break;
      offsets.push(index);
      from = index + Math.max(1, needle.length);
    }
    return offsets;
  };

  App.openPdfSearch = function openPdfSearch() {
    const search = App.pdfSearch;
    search.open = true;
    App.els.pdfSearchBar?.classList.remove("hidden");
    App.updatePdfSearchControls?.();
    App.renderSearchMatchesForCurrentPage?.();
    requestAnimationFrame(() => {
      App.els.pdfSearchInput?.focus();
      App.els.pdfSearchInput?.select();
    });
  };

  App.closePdfSearch = function closePdfSearch() {
    const search = App.pdfSearch;
    search.open = false;
    search.token++;
    search.searching = false;
    search.scrollPending = false;
    clearTimeout(search.debounceTimer);
    App.els.pdfSearchBar?.classList.add("hidden");
    App.clearPdfSearchHighlights?.();
    App.els.pdfSearchInput?.blur();
  };

  App.resetPdfSearch = function resetPdfSearch(options = {}) {
    const search = App.pdfSearch;
    search.token++;
    search.results = [];
    search.currentIndex = -1;
    search.searching = false;
    search.scrollPending = false;
    clearTimeout(search.debounceTimer);

    if (options.clearCache) search.textCache.clear();
    if (options.clearQuery) {
      search.query = "";
      if (App.els.pdfSearchInput) App.els.pdfSearchInput.value = "";
    }
    if (options.close) App.closePdfSearch?.();
    App.clearPdfSearchHighlights?.();
    App.updatePdfSearchControls?.();
  };

  App.schedulePdfSearch = function schedulePdfSearch(delay = 180) {
    // Invalidate in-flight results as soon as the query changes.
    App.pdfSearch.token++;
    clearTimeout(App.pdfSearch.debounceTimer);
    App.pdfSearch.debounceTimer = window.setTimeout(() => {
      App.performPdfSearch?.(App.els.pdfSearchInput?.value || "");
    }, Math.max(0, delay));
  };

  App.performPdfSearch = async function performPdfSearch(rawQuery) {
    const search = App.pdfSearch;
    const query = String(rawQuery || "").trim();
    const token = ++search.token;
    search.query = query;
    search.results = [];
    search.currentIndex = -1;
    search.scrollPending = false;
    App.clearPdfSearchHighlights?.();

    if (!query || !App.state.pages.length) {
      search.searching = false;
      App.updatePdfSearchControls?.();
      return;
    }

    search.searching = true;
    App.updatePdfSearchControls?.({ progress: 0 });

    const results = [];
    const pages = [...App.state.pages];

    for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
      if (token !== search.token || !search.open) return;

      const pageInfo = pages[pageIndex];
      try {
        const data = await App.getPdfSearchPageData?.(pageInfo);
        if (token !== search.token || !search.open) return;

        const offsets = App.findPdfTextOccurrences?.(data?.text || "", query) || [];
        offsets.forEach((offset, pageOccurrence) => {
          results.push({
            pageId: pageInfo.id,
            pageIndexAtSearch: pageIndex,
            pageOccurrence,
            offset
          });
        });
      } catch (error) {
        App.debug?.(`Ricerca testo non disponibile a pagina ${pageIndex + 1}`, error);
      }

      if ((pageIndex + 1) % 6 === 0 || pageIndex === pages.length - 1) {
        App.updatePdfSearchControls?.({ progress: pageIndex + 1, totalPages: pages.length });
        await new Promise(resolve => window.setTimeout(resolve, 0));
      }
    }

    if (token !== search.token || !search.open) return;

    search.searching = false;
    search.results = results;
    const currentPageId = App.getCurrentPage?.()?.id;
    const resultOnCurrentPage = results.findIndex(result => result.pageId === currentPageId);
    search.currentIndex = resultOnCurrentPage >= 0 ? resultOnCurrentPage : (results.length ? 0 : -1);
    App.updatePdfSearchControls?.();

    if (search.currentIndex >= 0) {
      await App.goToPdfSearchResult?.(search.currentIndex);
    } else {
      App.renderSearchMatchesForCurrentPage?.();
      App.setStatus?.(`Nessun risultato per “${query}”`);
    }
  };

  App.sanitizePdfSearchResults = function sanitizePdfSearchResults() {
    const pageOrder = new Map(App.state.pages.map((page, index) => [page.id, index]));
    App.pdfSearch.results = App.pdfSearch.results
      .filter(result => pageOrder.has(result.pageId))
      .sort((a, b) => pageOrder.get(a.pageId) - pageOrder.get(b.pageId) || a.pageOccurrence - b.pageOccurrence);

    if (!App.pdfSearch.results.length) App.pdfSearch.currentIndex = -1;
    else App.pdfSearch.currentIndex = App.clamp(App.pdfSearch.currentIndex, 0, App.pdfSearch.results.length - 1);
  };

  App.goToPdfSearchResult = async function goToPdfSearchResult(index) {
    const search = App.pdfSearch;
    App.sanitizePdfSearchResults?.();
    if (!search.results.length) {
      App.updatePdfSearchControls?.();
      return;
    }

    search.currentIndex = ((index % search.results.length) + search.results.length) % search.results.length;
    const result = search.results[search.currentIndex];
    const pageIndex = App.state.pages.findIndex(page => page.id === result.pageId);
    if (pageIndex < 0) return;

    search.scrollPending = true;
    App.updatePdfSearchControls?.();

    if (pageIndex !== App.state.selectedPageIndex) {
      await App.selectPage?.(pageIndex, false);
    } else {
      App.renderSearchMatchesForCurrentPage?.({ scrollToActive: true });
    }

    App.setStatus?.(`Risultato ${search.currentIndex + 1} di ${search.results.length} · pagina ${pageIndex + 1}`);
  };

  App.movePdfSearchResult = async function movePdfSearchResult(direction = 1) {
    const search = App.pdfSearch;
    if (!search.open) App.openPdfSearch?.();
    if (!search.results.length || search.searching) return;
    await App.goToPdfSearchResult?.(search.currentIndex + direction);
  };

  App.clearPdfSearchHighlights = function clearPdfSearchHighlights() {
    App.els.pdfTextLayer?.querySelector?.(".pdf-search-highlights")?.remove();
  };

  App.getPdfSearchDomMatches = function getPdfSearchDomMatches(content, query) {
    if (!content || !query) return [];

    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    const entries = [];
    let text = "";
    let node = walker.nextNode();

    while (node) {
      const value = String(node.nodeValue || "");
      if (value) {
        entries.push({ node, start: text.length, end: text.length + value.length });
        text += value;
      }
      node = walker.nextNode();
    }

    const offsets = App.findPdfTextOccurrences?.(text, query) || [];
    return offsets.map(offset => {
      const endOffset = offset + query.length;
      const startEntry = entries.find(entry => offset >= entry.start && offset < entry.end);
      const endEntry = entries.find(entry => endOffset > entry.start && endOffset <= entry.end);
      if (!startEntry || !endEntry) return null;

      const range = document.createRange();
      range.setStart(startEntry.node, offset - startEntry.start);
      range.setEnd(endEntry.node, endOffset - endEntry.start);
      return range;
    }).filter(Boolean);
  };

  App.renderSearchMatchesForCurrentPage = function renderSearchMatchesForCurrentPage(options = {}) {
    App.clearPdfSearchHighlights?.();
    const search = App.pdfSearch;
    if (!search.open || !search.query || !search.results.length) return;

    const pageInfo = App.getCurrentPage?.();
    const layer = App.els.pdfTextLayer;
    const content = layer?.querySelector?.(".pdf-text-layer-content");
    if (!pageInfo || !layer || !content) return;

    const pageResults = search.results.filter(result => result.pageId === pageInfo.id);
    if (!pageResults.length) return;

    const activeResult = search.results[search.currentIndex];
    const ranges = App.getPdfSearchDomMatches?.(content, search.query) || [];
    const highlights = document.createElement("div");
    highlights.className = "pdf-search-highlights";
    const layerRect = layer.getBoundingClientRect();
    let activeMarker = null;

    ranges.forEach((range, occurrenceIndex) => {
      const isActive = activeResult?.pageId === pageInfo.id && activeResult?.pageOccurrence === occurrenceIndex;
      for (const rect of range.getClientRects()) {
        const left = Math.max(rect.left, layerRect.left);
        const top = Math.max(rect.top, layerRect.top);
        const right = Math.min(rect.right, layerRect.right);
        const bottom = Math.min(rect.bottom, layerRect.bottom);
        if (right - left < 1 || bottom - top < 1) continue;

        const marker = document.createElement("div");
        marker.className = `pdf-search-match${isActive ? " active" : ""}`;
        marker.style.left = `${left - layerRect.left}px`;
        marker.style.top = `${top - layerRect.top}px`;
        marker.style.width = `${right - left}px`;
        marker.style.height = `${bottom - top}px`;
        highlights.appendChild(marker);
        if (isActive && !activeMarker) activeMarker = marker;
      }
    });

    layer.prepend(highlights);
    if ((options.scrollToActive || search.scrollPending) && activeMarker) {
      search.scrollPending = false;
      requestAnimationFrame(() => activeMarker.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" }));
    } else if (options.scrollToActive) {
      search.scrollPending = false;
    }
  };

  App.updatePdfSearchControls = function updatePdfSearchControls(options = {}) {
    const search = App.pdfSearch;
    const total = search.results.length;
    const current = total && search.currentIndex >= 0 ? search.currentIndex + 1 : 0;
    const hasResults = total > 0 && !search.searching;

    App.els.pdfSearchBar?.classList.toggle("is-searching", !!search.searching);
    App.els.pdfSearchBar?.setAttribute("aria-busy", search.searching ? "true" : "false");
    if (App.els.pdfSearchPrevBtn) App.els.pdfSearchPrevBtn.disabled = !hasResults;
    if (App.els.pdfSearchNextBtn) App.els.pdfSearchNextBtn.disabled = !hasResults;

    if (!App.els.pdfSearchCounter) return;
    if (search.searching) {
      const progress = Number(options.progress || 0);
      const totalPages = Number(options.totalPages || App.state.pages.length || 0);
      App.els.pdfSearchCounter.textContent = totalPages ? `${progress}/${totalPages}` : "…";
      App.els.pdfSearchCounter.title = "Pagine analizzate";
    } else {
      App.els.pdfSearchCounter.textContent = `${current}/${total}`;
      App.els.pdfSearchCounter.title = total ? `${total} risultati` : "Nessun risultato";
    }
  };

  App.bindPdfSearchEvents = function bindPdfSearchEvents() {
    App.els.searchPdfBtn?.addEventListener("click", App.openPdfSearch);
    App.els.pdfSearchCloseBtn?.addEventListener("click", App.closePdfSearch);
    App.els.pdfSearchPrevBtn?.addEventListener("click", () => App.movePdfSearchResult?.(-1));
    App.els.pdfSearchNextBtn?.addEventListener("click", () => App.movePdfSearchResult?.(1));
    App.els.pdfSearchInput?.addEventListener("input", () => App.schedulePdfSearch?.());
    App.els.pdfSearchInput?.addEventListener("keydown", event => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      event.stopPropagation();
      const inputQuery = String(App.els.pdfSearchInput?.value || "").trim();
      if (inputQuery !== App.pdfSearch.query || App.pdfSearch.searching) {
        clearTimeout(App.pdfSearch.debounceTimer);
        App.performPdfSearch?.(inputQuery);
      } else {
        App.movePdfSearchResult?.(event.shiftKey ? -1 : 1);
      }
    });
    App.updatePdfSearchControls?.();
  };
})(window.PDFStudio);
