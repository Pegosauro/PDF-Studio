/* On-demand spreadsheet preview. No document text is sent to a service. */
(function (App) {
  function columnName(index) {
    let name = "";
    for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) {
      name = String.fromCharCode(65 + (n - 1) % 26) + name;
    }
    return name;
  }

  App.openPdfTableCopy = async function openPdfTableCopy(point) {
    App.hideAllContextMenus?.();
    const page = App.getCurrentPage?.();
    if (!page || page.blank) return App.showToast?.("Apri una pagina PDF con testo selezionabile.", "info");
    if (document.querySelector(".pdf-table-dialog")) return;
    const dialog = document.createElement("dialog");
    dialog.className = "pdf-table-dialog";
    dialog.setAttribute("aria-labelledby", "pdfTableTitle");
    dialog.innerHTML = `
      <header>
        <div><h2 id="pdfTableTitle">Copia tabella per Excel</h2>
          <p>Trascina sulle celle o scegli una lettera o un numero per selezionare una colonna o una riga.</p>
        </div>
        <button type="button" class="btn small" data-close autofocus>Chiudi</button>
      </header>
      <section hidden>
        <label>Tabella <select data-table></select></label>
        <label>Intestazione <select data-heading></select></label>
        <label><input type="checkbox" data-repeat checked> Ripeti i valori delle celle unite</label>
        <button type="button" class="btn small" data-all>Seleziona tutto</button>
      </section>
      <div class="pdf-table-scroll" tabindex="0" aria-label="Anteprima tabella"></div>
      <footer>
        <span role="status">Riconoscimento della tabella in corso…</span>
        <button type="button" class="btn primary" data-copy disabled>Copia per Excel</button>
      </footer>`;
    const get = selector => dialog.querySelector(selector);
    const status = get('[role="status"]'), pane = get(".pdf-table-scroll");
    const tableSelect = get("[data-table]"), heading = get("[data-heading]");
    const repeat = get("[data-repeat]"), copy = get("[data-copy]");
    get("[data-close]").onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.addEventListener("keydown", event => event.stopPropagation());
    dialog.addEventListener("paste", event => event.stopPropagation());
    document.body.append(dialog);
    dialog.showModal();

    let tables;
    try {
      const pdfPage = await App.getPdfPageForPageInfo(page);
      const [text, list] = await Promise.all([App.getSelectablePdfTextContent(page, pdfPage), pdfPage.getOperatorList()]);
      if (!dialog.open || page !== App.getCurrentPage()) return dialog.close();
      const viewport = pdfPage.getViewport({ scale: 1, rotation: 0 });
      tables = App.detectPdfTables(text, list, window.pdfjsLib, viewport);
      if (point) {
        const rendered = pdfPage.getViewport({ scale: 1, rotation: (page.pdfRotation || 0) + (page.rotation || 0) });
        const [x, y] = viewport.convertToViewportPoint(...rendered.convertToPdfPoint(point.x, point.y));
        const hit = tables.findIndex(t => x >= t.xs[0] && x <= t.xs.at(-1) && y >= t.ys[0] && y <= t.ys.at(-1));
        if (hit > 0) tables.unshift(...tables.splice(hit, 1));
      }
    } catch (error) {
      App.logDiagnosticError?.("Lettura tabella PDF", error);
      status.textContent = "Impossibile leggere la tabella di questa pagina.";
      return;
    }
    if (!tables.length) {
      status.textContent = "Nessuna tabella riconosciuta. Servono testo selezionabile e una griglia con linee orizzontali e verticali.";
      return;
    }
    get("section").hidden = false;
    tables.forEach((table, i) => tableSelect.add(new Option(String(i + 1), String(i))));
    tableSelect.parentElement.hidden = tables.length === 1;
    let values, anchor, bounds, drag = null;
    const current = () => tables[Number(tableSelect.value)];
    const cellAt = target => {
      const cell = target?.closest?.("[data-row]");
      return cell && pane.contains(cell) ? { r: Number(cell.dataset.row), c: Number(cell.dataset.col) } : null;
    };

    function select(from, to = from) {
      anchor = from;
      const allRows = from.r < 0 || to.r < 0, allCols = from.c < 0 || to.c < 0;
      bounds = {
        top: allRows ? 0 : Math.min(from.r, to.r), bottom: allRows ? values.length - 1 : Math.max(from.r, to.r),
        left: allCols ? 0 : Math.min(from.c, to.c), right: allCols ? values[0].length - 1 : Math.max(from.c, to.c)
      };
      const { top, bottom, left, right } = bounds;
      for (const cell of pane.querySelectorAll("td")) {
        const r = Number(cell.dataset.row), c = Number(cell.dataset.col);
        cell.classList.toggle("picked", r >= top && r <= bottom && c >= left && c <= right);
      }
      status.textContent = `${columnName(left)}${top + 1}–${columnName(right)}${bottom + 1} · ${bottom - top + 1} × ${right - left + 1}`;
    }

    function render(reset) {
      const table = current();
      if (reset) {
        heading.replaceChildren(new Option("Completa", "both"));
        if (table.twoStyles) {
          const label = table.rows[0][0].text;
          heading.add(new Option(label.slice(0, -1).map(p => p.text).join(" "), "primary"));
          heading.add(new Option(label.at(-1).text, "secondary"));
          heading.value = "primary";
        }
        heading.add(new Option("Escludi prima riga", "omit"));
        repeat.parentElement.hidden = !table.rows.some(row => row.some(c => c.continued));
      }
      const sameRows = values && values.length === table.rows.length - Number(heading.value === "omit");
      values = App.pdfTableValues(table, { repeat: repeat.checked, heading: heading.value });
      if (heading.value === "omit") values.shift();
      const grid = document.createElement("table");
      function addCell(row, r, c, text) {
        const cell = document.createElement(r < 0 || c < 0 ? "th" : "td");
        cell.dataset.row = r;
        cell.dataset.col = c;
        cell.textContent = text;
        row.append(cell);
      }
      const header = grid.createTHead().insertRow();
      addCell(header, -1, -1, "↘");
      values[0].forEach((_, c) => addCell(header, -1, c, columnName(c)));
      const body = grid.createTBody();
      values.forEach((line, r) => {
        const row = body.insertRow();
        addCell(row, r, -1, String(r + 1));
        line.forEach((text, c) => addCell(row, r, c, text));
      });
      pane.replaceChildren(grid);
      if (!reset && sameRows && bounds) {
        select({ r: bounds.top, c: bounds.left }, { r: bounds.bottom, c: bounds.right });
      } else {
        select({ r: -1, c: -1 });
      }
      copy.disabled = false;
    }

    tableSelect.onchange = () => render(true);
    heading.onchange = repeat.onchange = () => render(false);
    get("[data-all]").onclick = () => select({ r: -1, c: -1 });
    pane.onpointerdown = event => {
      const cell = cellAt(event.target);
      if (!cell || event.button !== 0 || event.pointerType === "touch") return;
      event.preventDefault();
      pane.focus({ preventScroll: true });
      drag = event.shiftKey && anchor.r >= 0 && anchor.c >= 0 ? anchor : cell;
      pane.setPointerCapture(event.pointerId);
      select(drag, cell);
    };
    pane.onpointermove = event => {
      if (!drag) return;
      const box = pane.getBoundingClientRect();
      if (event.clientY < box.top + 24) pane.scrollTop -= 16;
      if (event.clientY > box.bottom - 20) pane.scrollTop += 16;
      if (event.clientX < box.left + 24) pane.scrollLeft -= 16;
      if (event.clientX > box.right - 20) pane.scrollLeft += 16;
      const cell = cellAt(document.elementFromPoint(event.clientX, event.clientY));
      if (!cell) return;
      if (drag.r >= 0 && cell.r < 0) cell.r = 0;
      if (drag.c >= 0 && cell.c < 0) cell.c = 0;
      select(drag, cell);
    };
    pane.onlostpointercapture = pane.onpointercancel = pane.onpointerup = () => { drag = null; };
    pane.onclick = event => {
      const cell = cellAt(event.target);
      if (event.pointerType === "touch" && cell) select(cell);
    };

    async function write() {
      const text = App.pdfTableTSV(values, bounds);
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const field = document.createElement("textarea");
        field.value = text;
        field.style.position = "absolute";
        field.style.opacity = "0";
        dialog.append(field);
        field.select();
        let ok = false;
        try { ok = document.execCommand("copy"); } catch { /* Clipboard blocked */ }
        if (!ok) {
          field.removeAttribute("style");
          field.setAttribute("aria-label", "Testo da copiare manualmente");
          field.onkeydown = e => e.stopPropagation();
          field.onblur = () => field.remove();
          field.select();
          status.textContent = "Copia automatica bloccata. Premi Ctrl+C sul testo selezionato.";
          return;
        }
        field.remove();
        copy.focus();
      }
      status.textContent = "Copiato. Incolla in Excel con Ctrl+V.";
    }
    copy.onclick = write;
    dialog.addEventListener("keydown", event => {
      if (!event.ctrlKey && !event.metaKey) return;
      if (event.key.toLowerCase() === "c") { event.preventDefault(); void write(); }
      if (event.key.toLowerCase() === "a") { event.preventDefault(); select({ r: -1, c: -1 }); }
    });
    render(true);
  };
})(window.PDFStudio);
