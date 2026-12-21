/* ==========================================================
   thumbnails/00_thumb_cache.js
   Cache miniature
   ========================================================== */

(function (App) {
  App.removeUnusedThumbs = function removeUnusedThumbs(used) {
    for (const [id, item] of App.state.thumbMap.entries()) {
      if (!used.has(id)) {
        item.wrapper.remove();
        App.state.thumbMap.delete(id);
      }
    }
  };

  App.removeThumbById = function removeThumbById(pageId) {
    const item = App.state.thumbMap.get(pageId);

    if (item?.wrapper) {
      item.wrapper.remove();
    }

    App.state.thumbMap.delete(pageId);
  };

  App.pruneThumbDom = function pruneThumbDom() {
    const validIds = new Set(App.state.pages.map(page => page.id));

    App.els.thumbs.querySelectorAll(".thumb").forEach(node => {
      const index = Number(node.dataset.index);
      const page = App.state.pages[index];

      if (!page || !validIds.has(page.id)) {
        node.remove();
      }
    });
  };
})(window.PDFStudio);


/* ==========================================================
   V2.13 - Coda rendering miniature ottimizzata
   ========================================================== */

(function (App) {
  App.scheduleVisibleThumbRenders = function scheduleVisibleThumbRenders() {
    if (App.performance.thumbQueueScheduled) return;

    App.performance.thumbQueueScheduled = true;
    requestAnimationFrame(() => {
      App.performance.thumbQueueScheduled = false;
      App.queueVisibleThumbRenders?.();
    });
  };

  App.queueThumbRender = function queueThumbRender(index, priority = 0) {
    const pageInfo = App.state.pages[index];
    if (!pageInfo) return;

    const targetVersion = pageInfo.thumbVersion || 0;
    if ((pageInfo.thumbRenderedVersion ?? -1) === targetVersion) return;

    const existing = App.performance.thumbRenderQueue.find(item => item.page === pageInfo && item.state === App.state);
    if (existing) {
      existing.priority = Math.max(existing.priority, priority);
      existing.version = targetVersion;
    } else {
      App.performance.thumbRenderQueue.push({ index, page: pageInfo, state: App.state, priority, version: targetVersion });
    }

    App.performance.thumbRenderQueue.sort((a, b) => b.priority - a.priority);

    if (App.state.isLargePdf && App.performance.thumbRenderQueue.length > App.performance.thumbMaxQueueLargePdf) {
      const limit = Math.max(App.performance.thumbMaxQueueLargePdf, getThumbCache(App.state).pinned.size);
      if (App.performance.thumbRenderQueue.length > limit) App.performance.thumbRenderQueue.length = limit;
    }

    App.processThumbRenderQueue();
  };

  // Keep the DOM slots and their aspect ratios stable; release only the
  // backing pixels of older thumbnails. Never evict the current viewport.
  const caches = new WeakMap();
  function getThumbCache(state) {
    if (!caches.has(state)) caches.set(state, { items: new Map(), pinned: new Set(), pixels: 0 });
    return caches.get(state);
  }

  function trimThumbPixels(state, cache) {
    const policy = App.getSetting?.("cachePolicy");
    const limit = ({ low: 4, balanced: 12, high: 24 }[policy] ||
      (state.isLargePdf || (window.navigator?.deviceMemory || 8) <= 4 ? 8 : 12)) * 1024 * 1024;
    for (const [id, entry] of cache.items) {
      const item = state.thumbMap?.get(id);
      if (item?.canvas !== entry.canvas) {
        cache.items.delete(id);
        cache.pixels -= entry.pixels;
        continue;
      }
      if (cache.pixels <= limit || cache.pinned.has(id) || entry.canvas === cache.painting ||
          state.pages[state.selectedPageIndex]?.id === id) continue;
      const current = state.pages[Number(item.wrapper?.dataset?.index)];
      if (current?.id !== id) continue;
      entry.canvas.width = entry.canvas.height = 1;
      entry.canvas.classList.add("thumb-placeholder");
      current.thumbRenderedVersion = -1;
      cache.pixels -= entry.pixels;
      cache.items.delete(id);
    }
  }

  function rememberThumb(state, page, canvas) {
    const cache = getThumbCache(state);
    const pixels = canvas.width * canvas.height;
    if (!Number.isFinite(pixels)) return;
    cache.pixels += pixels - (cache.items.get(page.id)?.pixels || 0);
    cache.items.delete(page.id);
    cache.items.set(page.id, { canvas, pixels });
    trimThumbPixels(state, cache);
  }

  App.releaseThumbPixels = state => caches.delete(state);

  App.queueVisibleThumbRenders = function queueVisibleThumbRenders() {
    if (!App.els.thumbs || !App.state.pages.length) return;

    const current = App.state.selectedPageIndex;
    const range = App.getVisibleThumbIndexRange();
    const pad = App.state.isLargePdf ? 1 : 3;

    // Visible pages and the current page are separate windows, never one huge span.
    const indexes = new Set();
    if (range.end >= range.start) {
      for (let i = range.start; i <= range.end; i++) indexes.add(i);
    }
    for (let i = Math.max(0, current - pad); i <= Math.min(App.state.pages.length - 1, current + pad); i++) indexes.add(i);
    const state = App.state;
    const wanted = new Set([...indexes].map(i => state.pages[i]).filter(Boolean));
    const cache = getThumbCache(state);
    cache.pinned = new Set([...wanted].map(page => page.id));
    for (const id of cache.pinned) {
      const entry = cache.items.get(id);
      if (entry) {
        cache.items.delete(id);
        cache.items.set(id, entry);
      }
    }
    trimThumbPixels(state, cache);
    // Stale prefetch entries used to fill the whole queue during fast scrolling.
    const perf = App.performance;
    perf.thumbRenderQueue = perf.thumbRenderQueue.filter(entry =>
      entry.state === state && wanted.has(entry.page));
    App.queueThumbRender(current, 20);
    for (const i of indexes) if (i !== current) App.queueThumbRender(i, 8);
  };

  App.observeThumbVisibility = function observeThumbVisibility() {
    if (!window.IntersectionObserver || !App.els.thumbs) return;
    const perf = App.performance;
    if (!perf.thumbObserver) {
      perf.visibleThumbIds = new Set();
      perf.observedThumbNodes = new Set();
      perf.thumbObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) perf.visibleThumbIds.add(entry.target);
          else perf.visibleThumbIds.delete(entry.target);
        }
        App.scheduleVisibleThumbRenders?.();
      }, { root: App.els.thumbs, rootMargin: "160px" });
    }
    const nodes = new Set(App.els.thumbs.querySelectorAll(".thumb"));
    for (const node of perf.observedThumbNodes) {
      if (!nodes.has(node)) {
        perf.thumbObserver.unobserve(node);
        perf.visibleThumbIds.delete(node);
        perf.observedThumbNodes.delete(node);
      }
    }
    for (const node of nodes) {
      if (perf.observedThumbNodes.has(node)) continue;
      perf.observedThumbNodes.add(node);
      perf.thumbObserver.observe(node);
    }
  };

  App.getVisibleThumbIndexRange = function getVisibleThumbIndexRange() {
    const container = App.els.thumbs;
    const observed = App.performance.visibleThumbIds;
    const nodes = observed ? [...observed].filter(node => node.parentNode === container)
      : Array.from(container.querySelectorAll(".thumb"));
    let start = Infinity;
    let end = -1;
    const containerRect = observed ? null : container.getBoundingClientRect();
    for (const node of nodes) {
      const index = Number(node.dataset.index);
      const rect = observed ? null : node.getBoundingClientRect();
      if (observed || (rect.bottom >= containerRect.top - 160 && rect.top <= containerRect.bottom + 160)) {
        start = Math.min(start, index);
        end = Math.max(end, index);
      }
    }
    if (end < 0) return { start: 0, end: -1 };
    const pad = App.state.isLargePdf ? 1 : 2;
    return { start: Math.max(0, start - pad), end: Math.min(App.state.pages.length - 1, end + pad) };
  };

  App.thumbIdle = function thumbIdle() {
    return new Promise(resolve => {
      if ("requestIdleCallback" in window) {
        requestIdleCallback(resolve, { timeout: App.state.isLargePdf ? 220 : 120 });
      } else {
        setTimeout(resolve, App.state.isLargePdf ? 32 : 16);
      }
    });
  };

  App.processThumbRenderQueue = async function processThumbRenderQueue() {
    if (App.performance.thumbRenderRunning || App.isSettingsPanelOpen?.()) return;

    App.performance.thumbRenderRunning = true;

    try {
      while (App.performance.thumbRenderQueue.length && !App.isSettingsPanelOpen?.()) {
        const entry = App.performance.thumbRenderQueue.shift();
        const { page: pageInfo, state } = entry;
        if (state !== App.state) continue;
        const index = state.pages.indexOf(pageInfo);
        if (index < 0) continue;

        const item = App.state.thumbMap.get(pageInfo.id);
        if (!item?.canvas) continue;

        const targetVersion = pageInfo.thumbVersion || 0;
        if ((pageInfo.thumbRenderedVersion ?? -1) === targetVersion) continue;

        const cache = getThumbCache(state);
        cache.painting = item.canvas;
        let rendered;
        try {
          rendered = await App.renderThumbCanvas(pageInfo, item.canvas);
        } finally {
          cache.painting = null;
        }
        if (App.state !== state || state.thumbMap.get(pageInfo.id) !== item || !state.pages.includes(pageInfo)) continue;
        if (rendered === false) continue;

        if ((pageInfo.thumbVersion || 0) === targetVersion) {
          item.canvas.classList.remove("thumb-placeholder");
          pageInfo.thumbRenderedVersion = targetVersion;
          rememberThumb(state, pageInfo, item.canvas);
        } else {
          item.canvas.classList.add("thumb-placeholder");
          App.queueThumbRender(index, 12);
        }

        await App.thumbIdle();
      }
    } finally {
      App.performance.thumbRenderRunning = false;

      if (App.performance.thumbRenderQueue.length && !App.isSettingsPanelOpen?.()) {
        requestAnimationFrame(() => App.processThumbRenderQueue?.());
      }
    }
  };
})(window.PDFStudio);
