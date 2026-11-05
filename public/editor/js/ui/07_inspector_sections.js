/* ==========================================================
   ui/07_inspector_sections.js
   Sezioni richiudibili del pannello proprietà
   ========================================================== */

(function (App) {
  const STORAGE_KEY = "PDFStudioInspectorCollapsedSections";

  function readCollapsedState() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function writeCollapsedState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state || {}));
    } catch {
      // Ignora browser con storage disabilitato.
    }
  }

  App.prepareInspectorSections = function prepareInspectorSections() {
    const collapsedState = readCollapsedState();

    document.querySelectorAll(".inspector .section").forEach((section, index) => {
      if (section.classList.contains("section-prepared")) return;

      const title = section.querySelector(":scope > h3");
      if (!title) return;

      const label = title.textContent.trim() || "Sezione";
      const key = section.dataset.inspectorSection || `static-${index}-${label}`;
      section.dataset.sectionKey = key;

      const body = document.createElement("div");
      body.className = "section-body";

      while (title.nextSibling) {
        body.appendChild(title.nextSibling);
      }

      const button = document.createElement("button");
      button.type = "button";
      button.className = "section-toggle";
      button.setAttribute("aria-expanded", "true");
      button.innerHTML = `<span class="section-title-label">${App.escapeHtml?.(label) || label}</span>`;

      title.textContent = "";
      title.appendChild(button);
      section.appendChild(body);
      section.classList.add("section-prepared");

      if (collapsedState[key]) {
        section.classList.add("section-collapsed");
        button.setAttribute("aria-expanded", "false");
      }

      button.addEventListener("click", () => {
        const collapsed = section.classList.toggle("section-collapsed");
        button.setAttribute("aria-expanded", collapsed ? "false" : "true");
        collapsedState[key] = collapsed;
        writeCollapsedState(collapsedState);
      });
    });
  };

  App.setInspectorSectionTitle = function setInspectorSectionTitle(sectionKey, title) {
    const section = document.querySelector(`.inspector .section[data-inspector-section="${sectionKey}"]`);
    if (!section) return;

    const label = section.querySelector(":scope > h3 .section-title-label") || section.querySelector(":scope > h3");
    if (!label) return;
    label.textContent = title || "";
  };

})(window.PDFStudio);
