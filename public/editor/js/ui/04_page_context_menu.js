/* ==========================================================
   ui/04_page_context_menu.js
   Menu contestuale miniature e pulsante +
   ========================================================== */

(function (App) {
  App.createPageMenus = function createPageMenus() {
    if (!document.getElementById("pageContextMenu")) {
      const menu = document.createElement("div");
      menu.id = "pageContextMenu";
      menu.className = "object-context-menu page-context-menu hidden";
      menu.innerHTML = `
        <button type="button" data-page-action="rotate-right">Ruota a destra</button>
        <button type="button" data-page-action="rotate-left">Ruota a sinistra</button>
        <div class="context-separator"></div>
        <button type="button" data-page-action="add-blank-before">Pagina vuota prima</button>
        <button type="button" data-page-action="add-blank-after">Pagina vuota dopo</button>
        <button type="button" data-page-action="add-pdf-before">Inserisci PDF/immagini prima</button>
        <button type="button" data-page-action="add-pdf-after">Inserisci PDF/immagini dopo</button>
        <div class="context-separator"></div>
        <button type="button" data-page-action="duplicate-selected">Duplica selezionate</button>
        <button type="button" data-page-action="export-selected">Esporta selezionate</button>
        <button type="button" data-page-action="delete-selected">Elimina selezionate</button>
      `;
      document.body.appendChild(menu);
      menu.addEventListener("click", App.onPageContextMenuAction);
    }

    if (!document.getElementById("thumbAddMenu")) {
      const addMenu = document.createElement("div");
      addMenu.id = "thumbAddMenu";
      addMenu.className = "object-context-menu thumb-add-menu hidden";
      addMenu.innerHTML = `
        <button type="button" data-add-action="blank-end">Aggiungi pagina vuota alla fine</button>
        <button type="button" data-add-action="pdf-end">Aggiungi PDF/immagini alla fine</button>
      `;
      document.body.appendChild(addMenu);
      addMenu.addEventListener("click", App.onThumbAddMenuAction);
    }

    document.addEventListener("click", () => {
      App.hidePageContextMenu();
      App.hideThumbAddMenu();
    });

    window.addEventListener("blur", () => {
      App.hidePageContextMenu();
      App.hideThumbAddMenu();
    });
  };

  App.showPageContextMenu = async function showPageContextMenu(event, index) {
    event.preventDefault();
    event.stopPropagation();

    await App.ensurePageContextSelection(index);

    const menu = document.getElementById("pageContextMenu");
    if (!menu) return;

    menu.dataset.index = index;
    App.positionFloatingMenu(menu, event.clientX, event.clientY);
    menu.classList.remove("hidden");
  };

  App.hidePageContextMenu = function hidePageContextMenu() {
    const menu = document.getElementById("pageContextMenu");
    if (menu) menu.classList.add("hidden");
  };

  App.onPageContextMenuAction = async function onPageContextMenuAction(event) {
    const button = event.target.closest("button[data-page-action]");
    if (!button) return;

    event.preventDefault();
    event.stopPropagation();

    const menu = document.getElementById("pageContextMenu");
    const index = Number(menu?.dataset.index ?? App.state.selectedPageIndex);
    const action = button.dataset.pageAction;

    if (action === "rotate-right") await App.rotateSelectedPages(90);
    if (action === "rotate-left") await App.rotateSelectedPages(-90);

    if (action === "add-blank-before") await App.addBlankBefore(index);
    if (action === "add-blank-after") await App.addBlankAfter(index);

    if (action === "add-pdf-before") App.requestPdfInsert("before", index);
    if (action === "add-pdf-after") App.requestPdfInsert("after", index);

    if (action === "duplicate-selected") {
      App.duplicateCurrentPage();
      if (App.getCurrentPage()) {
        App.state.fitZoom = App.getFitZoom();
        App.state.zoom = App.state.fitZoom;
      }
      await App.refreshAll();
    }

    if (action === "export-selected") await App.exportSelectedPages();
    if (action === "delete-selected") {
      const deleted = await App.deletePage(index);
      if (deleted) await App.refreshAll();
    }

    App.hidePageContextMenu();
  };

  App.showThumbAddMenu = function showThumbAddMenu(event) {
    event.preventDefault();
    event.stopPropagation();

    const menu = document.getElementById("thumbAddMenu");
    if (!menu) return;

    const rect = App.els.thumbAddBtn.getBoundingClientRect();
    App.positionFloatingMenu(menu, rect.left, rect.bottom + 6);
    menu.classList.remove("hidden");
  };

  App.hideThumbAddMenu = function hideThumbAddMenu() {
    const menu = document.getElementById("thumbAddMenu");
    if (menu) menu.classList.add("hidden");
  };

  App.onThumbAddMenuAction = async function onThumbAddMenuAction(event) {
    const button = event.target.closest("button[data-add-action]");
    if (!button) return;

    event.preventDefault();
    event.stopPropagation();

    const action = button.dataset.addAction;

    if (action === "blank-end") await App.addBlankAtEnd();
    if (action === "pdf-end") App.requestPdfInsert("end");

    App.hideThumbAddMenu();
  };

  App.positionFloatingMenu = function positionFloatingMenu(menu, clientX, clientY) {
    menu.classList.remove("hidden");
    const rect = menu.getBoundingClientRect();

    const left = Math.min(clientX, window.innerWidth - rect.width - 8);
    const top = Math.min(clientY, window.innerHeight - rect.height - 8);

    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${Math.max(8, top)}px`;
  };
})(window.PDFStudio);
