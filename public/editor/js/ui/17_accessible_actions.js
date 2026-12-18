/* Explicit context actions for mouse, touch and keyboard. */
(function (App) {
  const menuIds = ['accessibleActionsMenu', 'pageContextMenu', 'objectContextMenu', 'outlineContextMenu', 'stageBlankContextMenu', 'documentTabContextMenu', 'thumbAddMenu'];
  App.contextEventAt = function contextEventAt(anchor) {
    const rect = anchor.getBoundingClientRect();
    return { clientX: rect.left, clientY: rect.bottom + 4, preventDefault() {}, stopPropagation() {} };
  };
  App.focusContextMenu = function focusContextMenu(id, anchor) {
    const menu = document.getElementById(id);
    if (!menu || menu.classList.contains('hidden')) return;
    menu.contextReturnFocus = anchor;
    if (!menu.getAttribute?.('role')) menu.setAttribute('role', 'group');
    App.getFocusableControls(menu)[0]?.focus();
  };
  App.openAccessibleContext = async function openAccessibleContext(kind, anchor, target = null) {
    App.hideAllContextMenus?.();
    const event = App.contextEventAt(anchor);
    let id;
    if (kind === 'table') return App.openPdfTableCopy();
    if (kind === 'page') {
      const index = target == null ? App.state.selectedPageIndex : Number(target);
      if (index < 0) return;
      await App.showPageContextMenu(event, index); id = 'pageContextMenu';
    } else if (kind === 'selection') {
      const selected = App.selectedAnnotations?.() || [];
      if (selected.length > 1) App.showMultiSelectionContextMenu(event);
      else if (selected.length) App.showObjectContextMenu(event, selected[0].id);
      else return;
      id = 'objectContextMenu';
    } else if (kind === 'outline') {
      const item = App.findBookmarkNode?.(target || App.state.outlineContextItemId)?.node || null;
      App.showOutlineContextMenu(event, item); id = 'outlineContextMenu';
    } else if (kind === 'document') {
      App.showDocumentTabContextMenu(event, target || App.documents.activeId); id = 'documentTabContextMenu';
    } else if (kind === 'stage') {
      const rect = App.getVisibleRect(App.getCurrentPage());
      App.showStageBlankContextMenu(event, { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }); id = 'stageBlankContextMenu';
    }
    if (id) {
      document.getElementById(id)?.setAttribute('aria-label', { page: 'Azioni pagina', selection: 'Azioni selezione', outline: 'Azioni indice', document: 'Azioni documento', stage: 'Inserisci nella pagina' }[kind]);
      App.focusContextMenu(id, anchor);
    }
  };
  App.bindAccessibleActions = function bindAccessibleActions() {
    const button = document.createElement('button');
    button.id = 'contextActionsBtn'; button.className = 'btn small context-actions-button'; button.type = 'button';
    button.textContent = 'Azioni'; button.setAttribute('aria-label', 'Azioni del documento e della selezione');
    button.setAttribute('aria-haspopup', 'true'); button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'accessibleActionsMenu');
    document.querySelector('.viewbar-left').append(button);
    const menu = document.createElement('div');
    menu.id = 'accessibleActionsMenu'; menu.className = 'object-context-menu accessible-actions-menu hidden';
    menu.setAttribute('aria-label', 'Scegli le azioni');
    for (const [kind, label] of [['page', 'Azioni pagina'], ['selection', 'Azioni selezione'], ['outline', 'Azioni indice'], ['document', 'Azioni documento'], ['table', 'Copia tabella per Excel…'], ['stage', 'Inserisci nella pagina']]) {
      const action = document.createElement('button'); action.type = 'button'; action.dataset.contextKind = kind; action.textContent = label; menu.append(action);
    }
    document.body.append(menu);
    const hide = App.hideAllContextMenus;
    App.hideAllContextMenus = function () { hide?.(); menu.classList.add('hidden'); button.setAttribute('aria-expanded', 'false'); App.hideDocumentTabContextMenu?.(); };
    button.addEventListener('click', event => {
      event.stopPropagation();
      const open = menu.classList.contains('hidden'); App.hideAllContextMenus();
      if (!open) return;
      const hasPage = !!App.getCurrentPage();
      for (const action of menu.querySelectorAll('button')) {
        action.disabled = !hasPage || (action.dataset.contextKind === 'selection' && !(App.selectedAnnotations?.() || []).length);
      }
      menu.querySelector('[data-context-kind="page"]').textContent = hasPage ? `Azioni pagina ${App.state.selectedPageIndex + 1}` : 'Azioni pagina';
      const eventAtButton = App.contextEventAt(button);
      App.positionFloatingMenu(menu, eventAtButton.clientX, eventAtButton.clientY);
      button.setAttribute('aria-expanded', 'true'); App.focusContextMenu(menu.id, button);
    });
    menu.addEventListener('click', event => {
      const action = event.target.closest('[data-context-kind]');
      if (!action || action.disabled) return;
      event.stopPropagation(); void App.openAccessibleContext(action.dataset.contextKind, button);
    });
    document.addEventListener('click', event => { if (!menu.contains(event.target) && event.target !== button) { menu.classList.add('hidden'); button.setAttribute('aria-expanded', 'false'); } });
    document.addEventListener('click', event => {
      const row = event.target.closest('.outline-row');
      if (row) App.state.outlineContextItemId = row.dataset.outlineId;
    }, true);
    document.addEventListener('keydown', event => {
      if (App.isModalDialogActive?.()) return;
      const activeMenu = menuIds.map(id => document.getElementById(id)).find(node => node && !node.classList.contains('hidden') && node.contains(event.target));
      if (activeMenu) {
        if (event.key === 'Escape') {
          event.preventDefault(); event.stopImmediatePropagation();
          App.hideAllContextMenus(); activeMenu.contextReturnFocus?.focus(); return;
        }
        if (event.key === 'Tab') {
          setTimeout(() => { if (!activeMenu.contains(document.activeElement)) App.hideAllContextMenus(); }, 0); return;
        }
        if (!event.target.matches('input, textarea, select') && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          const items = App.getFocusableControls(activeMenu);
          if (!items.length) return;
          event.preventDefault(); event.stopImmediatePropagation();
          const index = items.indexOf(document.activeElement);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
          items[next].focus(); return;
        }
      }
      if (!(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) || event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const row = event.target.closest('.outline-row'), thumb = event.target.closest('.thumb'), tab = event.target.closest('[data-document-action="activate"]');
      const kind = row ? 'outline' : thumb ? 'page' : tab ? 'document' : event.target.closest('#stageWrap') ? ((App.selectedAnnotations?.() || []).length ? 'selection' : 'stage') : null;
      if (!kind) return;
      event.preventDefault(); event.stopImmediatePropagation();
      void App.openAccessibleContext(kind, event.target, row?.dataset.outlineId || thumb?.dataset.index || tab?.dataset.documentId);
    }, true);
    App.els.status.setAttribute('role', 'status'); App.els.status.setAttribute('aria-live', 'polite'); App.els.status.setAttribute('aria-atomic', 'true');
    App.els.stageWrap.tabIndex = 0; App.els.stageWrap.setAttribute('aria-label', 'Pagina PDF. Usa Azioni o Maiusc+F10 per i comandi.');
  };
})(window.PDFStudio);
