/* ==========================================================
   outline/01_custom_bookmarks.js
   Gestione bookmark modificabili e menu tasto destro indice
   ========================================================== */

(function (App) {
  App.createOutlineContextMenu = function createOutlineContextMenu() {
    if (document.getElementById("outlineContextMenu")) return;

    const menu = document.createElement("div");
    menu.id = "outlineContextMenu";
    menu.className = "outline-context-menu hidden";
    menu.innerHTML = `
      <button type="button" data-action="go">Vai alla pagina</button>
      <div class="context-separator"></div>
      <button type="button" data-action="add-before">Aggiungi bookmark prima</button>
      <button type="button" data-action="add-after">Aggiungi bookmark dopo</button>
      <button type="button" data-action="add-child">Aggiungi bookmark come sottoindice</button>
      <button type="button" data-action="add-end">Aggiungi bookmark alla fine</button>
      <div class="context-separator"></div>
      <button type="button" data-action="rename">Rinomina bookmark</button>
      <button type="button" data-action="remove">Rimuovi bookmark</button>
    `;

    document.body.appendChild(menu);

    menu.addEventListener("click", App.onOutlineContextAction);
    document.addEventListener("click", App.hideOutlineContextMenu);
    window.addEventListener("blur", App.hideOutlineContextMenu);
    window.addEventListener("resize", App.hideOutlineContextMenu);

    App.els.outlineTree.addEventListener("contextmenu", event => {
      if (event.target.closest(".outline-row")) return;
      App.showOutlineContextMenu(event, null);
    });
  };

  App.showOutlineContextMenu = function showOutlineContextMenu(event, item = null) {
    event.preventDefault();
    event.stopPropagation();

    const menu = document.getElementById("outlineContextMenu");
    if (!menu) return;

    App.state.outlineContextItemId = item?.id || null;

    const canGo = item && item.appPageIndex !== null && item.appPageIndex !== undefined;
    const hasTarget = !!item;
    const isSourceGroup = !!item?.sourceGroup;

    menu.querySelector('[data-action="go"]').disabled = !canGo;
    menu.querySelector('[data-action="add-before"]').disabled = !hasTarget;
    menu.querySelector('[data-action="add-after"]').disabled = !hasTarget;
    menu.querySelector('[data-action="add-child"]').disabled = !hasTarget;
    menu.querySelector('[data-action="add-end"]').disabled = hasTarget;
    menu.querySelector('[data-action="rename"]').disabled = !hasTarget || isSourceGroup;
    menu.querySelector('[data-action="remove"]').disabled = !hasTarget || isSourceGroup;

    menu.classList.remove("hidden");

    const rect = menu.getBoundingClientRect();
    const left = Math.min(event.clientX, window.innerWidth - rect.width - 8);
    const top = Math.min(event.clientY, window.innerHeight - rect.height - 8);

    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${Math.max(8, top)}px`;
  };

  App.hideOutlineContextMenu = function hideOutlineContextMenu() {
    document.getElementById("outlineContextMenu")?.classList.add("hidden");
  };

  App.onOutlineContextAction = async function onOutlineContextAction(event) {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    event.preventDefault();
    event.stopPropagation();

    const action = button.dataset.action;
    const target = App.findBookmarkNode(App.state.outlineContextItemId);

    if (action === "go" && target?.node?.appPageIndex !== null && target?.node?.appPageIndex !== undefined) {
      await App.selectPage(target.node.appPageIndex, true);
      App.highlightActiveOutlinePage?.();
    }

    if (["add-before", "add-after", "add-child", "add-end"].includes(action)) {
      const placement = action.replace("add-", "");
      App.openBookmarkDialog("add", target?.node || null, placement);
    }

    if (action === "rename" && target?.node && !target.node.sourceGroup) {
      App.openBookmarkDialog("rename", target.node, "rename");
    }

    if (action === "remove" && target?.node && !target.node.sourceGroup) {
      App.removeBookmarkNode(target.node.id);
    }

    App.hideOutlineContextMenu();
  };

  App.findBookmarkNode = function findBookmarkNode(id, items = App.state.bookmarkTree || [], parent = null) {
    if (!id) return null;

    for (let index = 0; index < items.length; index++) {
      const node = items[index];
      if (node.id === id) return { node, parent, siblings: items, index };

      const child = App.findBookmarkNode(id, node.children || [], node);
      if (child) return child;
    }

    return null;
  };

  App.openBookmarkDialog = function openBookmarkDialog(mode, target = null, placement = "end") {
    const currentPage = App.state.selectedPageIndex;
    if (currentPage < 0 || !App.state.pages.length) return;

    const existing = document.getElementById("bookmarkDialog");
    if (existing) existing.remove();

    const isRename = mode === "rename" && target;
    const pageIndex = isRename
      ? (target.appPageIndex ?? currentPage)
      : currentPage;

    const defaultTitle = isRename
      ? target.title
      : `Bookmark pagina ${pageIndex + 1}`;

    const placementText = App.getBookmarkPlacementLabel(target, placement);

    const dialog = document.createElement("div");
    dialog.id = "bookmarkDialog";
    dialog.className = "bookmark-dialog-backdrop";
    dialog.innerHTML = `
      <div class="bookmark-dialog">
        <h2>${isRename ? "Rinomina bookmark" : "Aggiungi bookmark"}</h2>
        <div class="bookmark-dialog-page">Pagina collegata: <strong>${pageIndex + 1}</strong></div>
        ${!isRename ? `<div class="bookmark-dialog-page">Posizione: <strong>${placementText}</strong></div>` : ""}
        <label>
          Nome bookmark
          <input type="text" id="bookmarkNameInput" value="">
        </label>
        <div class="bookmark-dialog-actions">
          <button type="button" class="btn" data-action="cancel">Annulla</button>
          <button type="button" class="btn primary" data-action="save">${isRename ? "Salva" : "Aggiungi"}</button>
        </div>
      </div>
    `;

    document.body.appendChild(dialog);

    const input = dialog.querySelector("#bookmarkNameInput");
    input.value = defaultTitle;
    input.focus();
    input.select();

    const save = async () => {
      const title = input.value.trim() || defaultTitle;

      if (isRename) {
        App.renameBookmarkNode(target.id, title);
      } else {
        App.insertCustomBookmark(title, pageIndex, target?.id || null, placement);
      }

      dialog.remove();
    };

    dialog.addEventListener("click", async event => {
      const action = event.target.dataset.action;
      if (!action) return;

      if (action === "cancel") dialog.remove();
      if (action === "save") await save();
    });

    input.addEventListener("keydown", async event => {
      if (event.key === "Enter") await save();
      if (event.key === "Escape") dialog.remove();
    });
  };

  App.getBookmarkPlacementLabel = function getBookmarkPlacementLabel(target, placement) {
    if (!target || placement === "end") return "alla fine dell’indice";
    if (placement === "before") return `prima di “${target.title}”`;
    if (placement === "after") return `dopo “${target.title}”`;
    if (placement === "child") return `come sottoindice di “${target.title}”`;
    return "alla fine dell’indice";
  };

  App.createCustomBookmarkNode = function createCustomBookmarkNode(title, pageIndex) {
    return {
      id: App.uid(),
      title,
      appPageIndex: pageIndex,
      pageIndex,
      pageId: App.state.pages[pageIndex]?.id || null,
      children: [],
      custom: true,
      original: false
    };
  };

  App.insertCustomBookmark = function insertCustomBookmark(title, pageIndex, targetId = null, placement = "end") {
    const node = App.createCustomBookmarkNode(title, pageIndex);
    App.state.bookmarkTree = App.state.bookmarkTree || [];

    const target = App.findBookmarkNode(targetId);

    if (!target || placement === "end") {
      App.state.bookmarkTree.push(node);
    } else if (placement === "child") {
      target.node.children = target.node.children || [];
      target.node.children.push(node);
      App.state.outlineOpenState = App.state.outlineOpenState || {};
      App.state.outlineOpenState[target.node.id] = true;
    } else if (placement === "before") {
      target.siblings.splice(target.index, 0, node);
    } else if (placement === "after") {
      target.siblings.splice(target.index + 1, 0, node);
    }

    App.syncLegacyCustomBookmarks();
    App.paintOutlineTree(App.state.bookmarkTree);
    App.scheduleLocalBackup?.();
    App.setStatus("Bookmark aggiunto");
  };

  App.renameBookmarkNode = function renameBookmarkNode(id, title) {
    const target = App.findBookmarkNode(id);
    if (!target?.node) return;

    target.node.title = title;
    if (!target.node.custom) target.node.edited = true;

    App.syncLegacyCustomBookmarks();
    App.paintOutlineTree(App.state.bookmarkTree);
    App.scheduleLocalBackup?.();
    App.setStatus("Bookmark rinominato");
  };

  App.removeBookmarkNode = function removeBookmarkNode(id) {
    const target = App.findBookmarkNode(id);
    if (!target?.siblings) return;

    target.siblings.splice(target.index, 1);

    App.syncLegacyCustomBookmarks();
    App.paintOutlineTree(App.state.bookmarkTree);
    App.scheduleLocalBackup?.();
    App.setStatus("Bookmark rimosso");
  };

  App.syncLegacyCustomBookmarks = function syncLegacyCustomBookmarks() {
    const list = [];

    const visit = items => {
      for (const item of items || []) {
        if (item.custom) list.push({ ...item, children: App.cloneBookmarkTree(item.children || []) });
        if (item.children?.length) visit(item.children);
      }
    };

    visit(App.state.bookmarkTree || []);
    App.state.customBookmarks = list;
  };


  /* Compatibilità con versioni precedenti */
  App.addCustomBookmark = function addCustomBookmark(title, pageIndex = App.state.selectedPageIndex) {
    App.insertCustomBookmark(title, pageIndex, null, "end");
  };

  App.renameCustomBookmark = function renameCustomBookmark(id, title) {
    App.renameBookmarkNode(id, title);
  };

  App.removeCustomBookmark = function removeCustomBookmark(id) {
    App.removeBookmarkNode(id);
  };

  /* Compatibilità con chiamate vecchie */
  App.getValidCustomBookmarks = function getValidCustomBookmarks() {
    App.syncLegacyCustomBookmarks();
    return App.state.customBookmarks || [];
  };
})(window.PDFStudio);
