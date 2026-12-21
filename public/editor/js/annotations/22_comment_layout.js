/* One set of numbered anchors for both PDF Text annotations and editor notes. */
(function (App) {
  let frame, rail, leaders, items = [], lastActive, signature;
  const gap = 12;
  function init(wrap) {
    rail = document.createElement("aside");
    rail.id = "commentMargin";
    rail.setAttribute("aria-label", "Note a margine");
    leaders = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    leaders.id = "commentLeaders";
    leaders.setAttribute("aria-hidden", "true");
    document.body.append(leaders, rail);
    wrap.addEventListener("scroll", App.scheduleCommentLayout, { passive: true });
    rail.addEventListener("scroll", App.scheduleCommentLayout, { passive: true });
    window.addEventListener("resize", App.scheduleCommentLayout);
    new ResizeObserver(App.scheduleCommentLayout).observe(wrap);
    new ResizeObserver(App.scheduleCommentLayout).observe(document.getElementById("commentComposer"));
  }

  function describe(node, page, locals) {
    const n = node.commentSource;
    const a = n ? App.getEffectiveNativePdfComment(page, n.annotation, n.index) : locals.get(node.dataset.id);
    const id = node.dataset.commentKey || node.dataset.id;
    return { node, id, author: a?.author || a?.title || "Autore", text: a?.contents || "Nuovo commento" };
  }

  function buildCards() {
    const fragment = document.createDocumentFragment();
    for (const item of items) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "margin-note";
      card.dataset.key = item.id;
      const number = document.createElement("span");
      number.textContent = item.node.dataset.number || "…";
      const author = document.createElement("strong");
      author.textContent = item.author;
      const body = document.createElement("p");
      body.textContent = item.text;
      card.append(number, author, body);
      card.addEventListener("click", () => {
        const current = items.find(row => row.id === card.dataset.key);
        if (!current) return;
        if (current.node.commentSource) App.openImportedComment(current.node);
        else if (current.node.dataset.id) App.openCommentAtActivePage(current.id, current.node);
        else current.node.click();
      });
      fragment.append(card);
    }
    rail.replaceChildren(fragment);
  }

  App.isCommentMarginVisible = () => !!rail && !rail.hidden;
  App.placeMarginComposer = (panel, id) => {
    if (!rail || rail.hidden) return false;
    const item = items.find(row => row.id === id);
    if (!item?.card) return false;
    const box = item.card.getBoundingClientRect();
    const area = rail.getBoundingClientRect();
    panel.style.width = box.width + "px";
    panel.style.maxHeight = (area.height - 2 * gap) + "px";
    panel.style.left = box.left + "px";
    panel.style.top = Math.max(area.top + gap, Math.min(box.top, area.bottom - panel.offsetHeight - gap)) + "px";
    return true;
  };

  function layout() {
    frame = 0;
    if (App.isSettingsPanelOpen?.()) return;
    const { stageWrap: wrap, stage } = App.els;
    if (!wrap || !stage) return;
    if (!rail) init(wrap);
    const page = App.getCurrentPage();
    const nodes = page ? [...stage.querySelectorAll(".ann-comment,.native-pdf-comment,.comment-draft-pin")] : [];
    if (!nodes.length && rail.hidden && !App.activeCommentId()) return;
    const active = App.activeCommentId();
    let number = 0;
    for (const node of nodes) {
      if (!node.classList.contains("comment-draft-pin") && node.dataset.number !== String(++number)) node.dataset.number = String(number);
      node.classList.toggle("note-active", (node.dataset.commentKey || node.dataset.id) === active);
    }
    const available = wrap.parentElement.clientWidth;
    const show = nodes.length && available >= 690 && !App.isMobileWorkspace?.() && App.getSetting("commentMode") === "margin";
    const width = show ? Math.min(325, Math.max(256, Math.round(available * .31))) : 0;
    wrap.style.marginRight = width ? width + "px" : "";
    rail.hidden = leaders.hidden = !show;
    leaders.style.display = show ? "block" : "none";
    if (!show) {
      rail.replaceChildren();
      leaders.replaceChildren();
      items = [];
      signature = lastActive = null;
      App.positionComment();
      return;
    }
    const bounds = wrap.getBoundingClientRect();
    Object.assign(rail.style, { left: bounds.right + "px", top: bounds.top + "px", width: width + "px", height: bounds.height + "px" });
    Object.assign(leaders.style, { left: bounds.left + "px", top: bounds.top + "px", width: bounds.width + "px", height: bounds.height + "px" });
    const locals = new Map(page.annotations.filter(a => a.type === "comment").map(a => [a.id, a]));
    items = nodes.map(node => {
      const rect = node.getBoundingClientRect();
      return { ...describe(node, page, locals), x: rect.right - bounds.left, y: rect.top + rect.height / 2 - bounds.top };
    }).sort((a,b) => a.y - b.y);
    const key = JSON.stringify([page.id, items.map(i => [i.id, i.author, i.text, i.node.dataset.number])]);
    if (signature !== key) {
      buildCards();
      signature = key;
    }
    const panel = document.getElementById("commentComposer");
    const cards = rail.children;
    const sizes = items.map((item, index) => {
      item.card = cards[index];
      return item.id === active ? panel.offsetHeight : item.card.offsetHeight;
    });
    let bottom = gap;
    for (const [index, item] of items.entries()) {
      item.top = Math.max(bottom, Math.min(item.y - 28, bounds.height - sizes[index] - gap));
      bottom = item.top + sizes[index] + gap;
    }
    // Backfill empty space above clusters near the bottom of the sheet.
    let limit = bounds.height;
    for (let i = items.length - 1; i >= 0; i--) {
      const row = items[i];
      row.top = Math.min(row.top, limit - sizes[i] - gap);
      limit = row.top;
    }
    const offset = Math.max(0, gap - limit);
    for (const row of items) {
      row.top += offset;
      row.card.style.top = row.top + "px";
      row.card.style.visibility = row.id === active ? "hidden" : "";
      if (row.id === active && active !== lastActive) rail.scrollTop = Math.max(0, row.top - row.y + 28);
    }
    lastActive = active;
    App.positionComment();
    const paths = document.createDocumentFragment();
    for (const row of items) {
      if (row.y < 0 || row.y > bounds.height || row.x < 0 || row.x > bounds.width) continue;
      const line = document.createElementNS(leaders.namespaceURI, "path");
      const y = row.id === active ? panel.getBoundingClientRect().top - bounds.top + 28 : row.top + 28 - rail.scrollTop;
      line.setAttribute("d", `M${row.x} ${row.y} H${Math.max(row.x, bounds.width - 30)} L${bounds.width} ${y}`);
      line.setAttribute("stroke", row.id === active ? "#df990a" : "#8996a9");
      paths.append(line);
    }
    leaders.replaceChildren(paths);
  }
  App.scheduleCommentLayout = () => { if (!frame && !App.isSettingsPanelOpen?.()) frame = requestAnimationFrame(layout); };
})(window.PDFStudio);
