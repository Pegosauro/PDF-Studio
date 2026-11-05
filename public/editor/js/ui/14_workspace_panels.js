/* Pannelli compattabili e titoli completi dell'indice. */
(function (App) {
  App.bindWorkspacePanels = function () {
    const main = document.getElementById("mainWorkspace");
    const storageKey = "PDFStudioCollapsedPanels";
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(storageKey) || "{}") || {}; } catch {}
    for (const [side, selector, label] of [["left", "#sidebarPanel", "Pagine"], ["right", ".inspector", "Proprietà"]]) {
      const panel = document.querySelector(selector);
      const bar = document.createElement("div");
      bar.className = "panel-collapse-bar";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "panel-collapse-toggle";
      button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M16 9l-3 3 3 3"/></svg>';
      const railLabel = document.createElement("span");
      railLabel.className = "panel-rail-label";
      railLabel.textContent = label;
      const bodyId = `panel-${side}-content`;
      const body = document.createElement("div");
      body.id = bodyId;
      body.className = "panel-expanded-content";
      while (panel.firstChild) body.appendChild(panel.firstChild);
      button.setAttribute("aria-controls", bodyId);
      bar.append(button, railLabel);
      panel.append(bar, body);
      const apply = () => {
        const collapsed = saved[side] === true;
        main.classList.toggle(`panel-${side}-collapsed`, collapsed);
        panel.classList.toggle("panel-collapsed", collapsed);
        body.hidden = collapsed;
        button.setAttribute("aria-expanded", String(!collapsed));
        button.title = `${collapsed ? "Espandi" : "Compatta"} ${label.toLowerCase()}`;
        button.setAttribute("aria-label", button.title);
      };
      button.addEventListener("click", () => {
        saved[side] = !saved[side];
        apply();
        try { localStorage.setItem(storageKey, JSON.stringify(saved)); } catch {}
        requestAnimationFrame(() => {
          App.onWindowResize?.();
          App.scheduleVisibleThumbRenders?.();
          App.ensureSelectedThumbVisible?.({ behavior: "auto" });
        });
      });
      apply();
    }
    App.bindOutlineTitleTooltip();
  };

  App.bindOutlineTitleTooltip = function () {
    const tree = App.els.outlineTree;
    const tooltip = document.createElement("div");
    tooltip.id = "outlineFullTitle";
    tooltip.className = "outline-full-title hidden";
    tooltip.setAttribute("role", "tooltip");
    document.body.appendChild(tooltip);
    let active = null;
    const hide = () => {
      active?.removeAttribute("aria-describedby");
      active = null;
      tooltip.classList.add("hidden");
    };
    const show = event => {
      const row = event.target.closest(".outline-row");
      if (row === active) return;
      hide();
      const title = row?.querySelector(".outline-title");
      if (!title || title.scrollWidth <= title.clientWidth) return;
      active = row;
      tooltip.textContent = title.textContent;
      row.setAttribute("aria-describedby", tooltip.id);
      tooltip.classList.remove("hidden");
      const rect = row.getBoundingClientRect();
      const box = tooltip.getBoundingClientRect();
      tooltip.style.left = `${Math.max(8, Math.min(rect.right + 8, window.innerWidth - box.width - 8))}px`;
      tooltip.style.top = `${Math.max(8, Math.min(rect.top, window.innerHeight - box.height - 8))}px`;
    };
    tree.addEventListener("pointerover", show);
    tree.addEventListener("focusin", show);
    tree.addEventListener("pointerleave", event => { if (!tooltip.contains(event.relatedTarget)) hide(); });
    tooltip.addEventListener("pointerleave", hide);
    tree.addEventListener("focusout", hide);
    tree.addEventListener("click", hide);
    document.addEventListener("keydown", event => { if (event.key === "Escape") hide(); });
    document.addEventListener("scroll", event => { if (event.target !== tooltip) hide(); }, true);
    document.addEventListener("pointerdown", event => { if (!tooltip.contains(event.target)) hide(); });
    window.addEventListener("resize", hide);
  };
})(window.PDFStudio);
