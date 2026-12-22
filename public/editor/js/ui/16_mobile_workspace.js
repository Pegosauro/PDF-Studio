/* Smartphone workspace: reuse existing controls, never persist mobile panel state. */
(function (App) {
  App.MOBILE_QUERY = '(max-width: 767px), (max-width: 1024px) and (max-height: 600px) and (pointer: coarse)';
  App.isMobileWorkspace = () => !!App.mobile?.media.matches;
  App.getMobilePreviewQuality = function (quality, width, height, zoom) {
    const w = Math.max(1, width * zoom), h = Math.max(1, height * zoom);
    return Math.min(quality, 4096 / w, 4096 / h, Math.sqrt(6000000 / (w * h)));
  };
  App.bindMobileWorkspace = function () {
    if (App.mobile) return;
    const media = window.matchMedia(App.MOBILE_QUERY);
    const mobile = App.mobile = { media, panel: null, pan: true, multi: false, reorder: false };
    const app = document.querySelector('.app');
    const panels = { left: document.querySelector('.sidebar'), right: document.querySelector('.inspector') };
    const icons = {
      left: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
      right: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',
      pan: '<path d="M12 3v18M3 12h18m-12-6 3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3"/>',
      multi: '<rect x="3" y="3" width="12" height="12" rx="2"/><path d="M9 18v3h12V9h-3M6 9l2 2 4-4"/>',
      actions: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
    };
    const dock = document.createElement('nav');
    dock.className = 'mobile-only mobile-dock'; dock.setAttribute('aria-label', 'Comandi smartphone');
    for (const [id, label] of [['left', 'Pagine'], ['right', 'Proprietà'], ['pan', 'Naviga'], ['multi', 'Multipla'], ['actions', 'Azioni']]) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.mobileAction = id;
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[id]}</svg><span>${label}</span>`;
      button.setAttribute('aria-label', { pan: 'Navigazione con un dito; disattiva per modificare', multi: 'Selezione multipla di oggetti e pagine' }[id] || label);
      if (panels[id]) { button.setAttribute('aria-controls', `panel-${id}-content`); button.setAttribute('aria-expanded', 'false'); }
      else if (id !== 'actions') button.setAttribute('aria-pressed', String(id === 'pan'));
      dock.append(button);
    }
    app.append(dock);
    const backdrop = document.createElement('div'); backdrop.className = 'mobile-only mobile-backdrop'; backdrop.hidden = true;
    backdrop.setAttribute('aria-hidden', 'true'); app.append(backdrop);
    const update = () => {
      App.els.stageWrap.classList.toggle('mobile-pan-mode', media.matches && mobile.pan);
      for (const button of dock.querySelectorAll('button')) {
        const id = button.dataset.mobileAction;
        if (panels[id]) button.setAttribute('aria-expanded', String(mobile.panel === id));
        if (id === 'pan' || id === 'multi') button.setAttribute('aria-pressed', String(mobile[id]));
      }
      reorderButton.setAttribute('aria-pressed', String(mobile.reorder));
      panels.left.classList.toggle('mobile-reordering', media.matches && mobile.reorder);
    };
    App.setMobilePan = value => { mobile.pan = !!value; update(); };
    App.openMobilePanel = function (side) {
      if (!media.matches) return;
      const previous = mobile.panel;
      mobile.panel = side;
      for (const [key, panel] of Object.entries(panels)) {
        panel.classList.toggle('mobile-panel-open', key === side);
        panel.inert = key !== side;
        panel.setAttribute('aria-hidden', String(key !== side));
        panel.querySelector('.panel-expanded-content').hidden = false;
      }
      backdrop.hidden = !side;
      update();
      if (side) {
        mobile.returnFocus = dock.querySelector(`[data-mobile-action="${side}"]`);
        panels[side].querySelector('.panel-collapse-toggle').focus();
        if (side === 'left') { App.scheduleVisibleThumbRenders?.(); App.ensureSelectedThumbVisible?.({ behavior: 'auto' }); }
      } else if (previous) mobile.returnFocus?.focus();
    };
    dock.addEventListener('click', event => {
      const id = event.target.closest('button')?.dataset.mobileAction;
      if (panels[id]) App.openMobilePanel(mobile.panel === id ? null : id);
      if (id === 'pan') { mobile.pan = !mobile.pan; App.openMobilePanel(null); update(); }
      if (id === 'multi') { mobile.multi = !mobile.multi; mobile.pan = false; update(); }
      if (id === 'actions') {
        event.stopPropagation();
        if (mobile.panel === 'left') { App.showPageContextMenu?.(event, App.state.selectedPageIndex); return; }
        App.openMobilePanel(null);
        if (App.state.tool === 'highlight') { App.createHighlightsFromSelection?.(); return; }
        if (App.state.tool === 'pdf-object') { App.openMobilePanel('right'); return; }
        const selected = App.selectedAnnotations?.() || [];
        if (selected.length > 1) App.showMultiSelectionContextMenu?.(event);
        else if (selected.length) App.showObjectContextMenu?.(event, selected[0].id);
        else {
          const visible = App.getVisibleRect?.();
          if (App.getCurrentPage?.()) App.showStageBlankContextMenu?.(event, { x: visible.x + visible.w / 2, y: visible.y + visible.h / 2 });
          else App.els.openPdfInput?.click();
        }
      }
    });
    backdrop.addEventListener('click', () => App.openMobilePanel(null));
    const tools = document.createElement('div'); tools.className = 'mobile-only mobile-panel-tools';
    const reorderButton = document.createElement('button'); reorderButton.className = 'btn'; reorderButton.type = 'button'; reorderButton.textContent = 'Riordina';
    reorderButton.setAttribute('aria-pressed', 'false');
    reorderButton.addEventListener('click', () => { mobile.reorder = !mobile.reorder; update(); App.setStatus?.(mobile.reorder ? 'Trascina le anteprime per riordinare; disattiva Riordina per scorrere' : 'Scorri le anteprime con un dito'); });
    const pageMenuButton = document.createElement('button'); pageMenuButton.className = 'btn'; pageMenuButton.type = 'button'; pageMenuButton.textContent = 'Azioni pagine';
    pageMenuButton.addEventListener('click', event => { event.stopPropagation(); App.showPageContextMenu?.(event, App.state.selectedPageIndex); });
    tools.append(reorderButton, pageMenuButton); panels.left.querySelector('.panel-expanded-content').prepend(tools);
    for (const side of ['left', 'right']) panels[side].querySelector('.panel-collapse-toggle').addEventListener('click', event => {
      if (!media.matches) return;
      event.preventDefault(); event.stopImmediatePropagation(); App.openMobilePanel(null);
    }, true);
    document.addEventListener('keydown', event => {
      if (!media.matches || !mobile.panel || document.querySelector('.settings-panel:not(.hidden), .custom-dialog-backdrop:not(.hidden)')) return;
      if (event.key === 'Escape') { App.openMobilePanel(null); event.preventDefault(); }
      if (event.key !== 'Tab') return;
      const items = [...panels[mobile.panel].querySelectorAll('button, input, textarea, select, [tabindex="0"]')].filter(node => !node.disabled && node.getClientRects().length);
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { last?.focus(); event.preventDefault(); }
      else if (!event.shiftKey && document.activeElement === last) { first?.focus(); event.preventDefault(); }
    });
    const right = document.querySelector('.viewbar-left');
    for (const [source, label, text] of [['prevPageBtn', 'Pagina precedente', '‹'], ['nextPageBtn', 'Pagina successiva', '›']]) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'btn small mobile-only mobile-page-arrow'; button.textContent = text; button.setAttribute('aria-label', label);
      button.addEventListener('click', () => document.getElementById(source).click()); right.append(button);
      const original = document.getElementById(source);
      const sync = () => { button.disabled = original.disabled; }; sync(); new MutationObserver(sync).observe(original, { attributes: true, attributeFilter: ['disabled'] });
    }
    const openButton = document.createElement('button'); openButton.className = 'btn primary mobile-only'; openButton.type = 'button'; openButton.textContent = 'Apri PDF';
    openButton.addEventListener('click', () => App.els.openPdfInput.click()); document.querySelector('#emptyState > div').append(openButton);
    const originalFit = App.getFitZoom;
    App.getFitZoom = function () {
      if (!media.matches || !App.getCurrentPage?.()) return originalFit.call(App);
      const rect = App.els.stageWrap.getBoundingClientRect(), visible = App.getVisibleRect();
      return App.clamp(Math.min((rect.width - 24) / visible.w, (rect.height - 24) / visible.h), App.ZOOM_MIN, 4);
    };
    const originalQuality = App.getMainRenderQualityFactor;
    App.getMainRenderQualityFactor = function () {
      const quality = originalQuality?.call(App) || 1;
      if (!media.matches || !App.getCurrentPage?.()) return quality;
      const visible = App.getVisibleRect();
      return App.getMobilePreviewQuality(quality, visible.w, visible.h, App.state.zoom);
    };
    const initialZoom = App.getInitialZoomValue;
    App.getInitialZoomValue = fit => media.matches ? fit : initialZoom.call(App, fit);
    const setTool = App.setTool;
    App.setTool = function (tool) { const result = setTool.call(App, tool); if (media.matches && tool !== 'select') App.setMobilePan(false); return result; };
    document.querySelector('.toolbar').addEventListener('click', event => {
      if (media.matches && event.target.closest('button[data-tool]')) App.setMobilePan(false);
    }, true);
    const thumbDown = App.onThumbPointerDown;
    App.onThumbPointerDown = function (event, wrapper) { if (media.matches && event.pointerType === 'touch' && !mobile.reorder) return; return thumbDown.call(App, event, wrapper); };
    document.addEventListener('click', event => {
      if (!media.matches || !mobile.multi || !event.target.closest('.thumb') || event.target.closest('[data-act]')) return;
      Object.defineProperty(event, 'ctrlKey', { value: true });
    }, true);
    let savedPanels = null;
    const applyMode = () => {
      if (media.matches) {
        if (!savedPanels) savedPanels = Object.fromEntries(Object.entries(panels).map(([side, panel]) => [side, { hidden: panel.querySelector('.panel-expanded-content').hidden, aria: panel.getAttribute('aria-hidden'), inert: panel.inert }]));
        App.openMobilePanel(null);
      } else if (savedPanels) {
        for (const [side, panel] of Object.entries(panels)) {
          panel.querySelector('.panel-expanded-content').hidden = savedPanels[side].hidden;
          panel.inert = savedPanels[side].inert;
          if (savedPanels[side].aria === null) panel.removeAttribute('aria-hidden'); else panel.setAttribute('aria-hidden', savedPanels[side].aria);
          panel.classList.remove('mobile-panel-open', 'mobile-reordering');
        }
        savedPanels = null; mobile.panel = null; backdrop.hidden = true;
        document.documentElement.style.removeProperty('--mobile-viewport-height');
      }
      update(); App.onWindowResize?.();
    };
    media.addEventListener('change', applyMode);
    const viewport = () => {
      if (media.matches) document.documentElement.style.setProperty('--mobile-viewport-height', `${window.visualViewport?.height || window.innerHeight}px`);
    };
    window.visualViewport?.addEventListener('resize', viewport);
    window.addEventListener('resize', viewport);
    applyMode(); viewport();
  };
})(window.PDFStudio);
