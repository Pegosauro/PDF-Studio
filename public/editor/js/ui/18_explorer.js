// Desktop file picker. Only user-granted root handles are persisted.
(function (App) {
  const pref = "pdfStudio.explorer.";
  function setting(key, fallback) {
    try {
      return localStorage.getItem(pref + key) || fallback;
    } catch {
      return fallback;
    }
  }
  function save(key, value) {
    try {
      localStorage.setItem(pref + key, value);
    } catch {}
  }
  async function rootsDB(method, ...args) {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("pdfStudioExplorer", 1);
      req.onupgradeneeded = () =>
        req.result.createObjectStore("roots", { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(
          "roots",
          method === "getAll" ? "readonly" : "readwrite",
        );
        const req = tx.objectStore("roots")[method](...args);
        tx.oncomplete = () => resolve(req.result);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }
  function el(tag, cls = "", text = "") {
    const node = document.createElement(tag);
    node.className = cls;
    node.textContent = text;
    return node;
  }
  function button(label, fn, cls = "", tip = label) {
    const b = el("button", cls, label);
    b.type = "button";
    b.title = tip;
    b.setAttribute("aria-label", tip);
    b.onclick = fn;
    return b;
  }
  function icon(name) {
    const img = el("img");
    img.src = "icons/tools/" + name + ".svg";
    img.alt = "";
    return img;
  }
  // Small, consistent outline icons with a stroke inherited from the row.
  function treeIcon(name) {
    const paths = {
      folder:
        '<path class="folder-shape" d="M3 6.5a1.5 1.5 0 0 1 1.5-1.5h5l2 2H19.5A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>',
      "folder-open":
        '<path class="folder-shape" d="M3 18V6.5A1.5 1.5 0 0 1 4.5 5h5l2 2h7A1.5 1.5 0 0 1 20 8.5V10"/><path class="folder-shape" d="M3 18.5 6 11h15a1 1 0 0 1 .9 1.4l-2.6 6.4A1.8 1.8 0 0 1 17.6 20H4.4A1.5 1.5 0 0 1 3 18.5Z"/>',
      chevron: '<path d="m9 6 6 6-6 6"/>',
      close: '<path d="m7 7 10 10M17 7 7 17"/>',
    };
    const marker = el("span", "tree-icon " + name);
    marker.setAttribute("aria-hidden", "true");
    marker.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
      paths[name] +
      "</svg>";
    return marker;
  }
  const ext = (name) => name.split(".").pop().toUpperCase();
  const byName = new Intl.Collator("it", {
    numeric: true,
    sensitivity: "base",
  });
  const date = new Intl.DateTimeFormat("it-IT", {
    dateStyle: "short",
    timeStyle: "short",
  });
  const size = (n) =>
    n < 1048576
      ? Math.ceil(n / 1024) + " KB"
      : (n / 1048576).toLocaleString("it", { maximumFractionDigits: 1 }) +
        " MB";
  const folders = typeof window.showDirectoryPicker === "function";
  let visible = false;
  function start(initial = []) {
    if (visible) return;
    visible = true;
    const d = el("dialog");
    d.id = "fileExplorer";
    d.setAttribute("aria-label", "Esplora file");
    d.innerHTML = `
   <div class="bar"><strong><img src="icons/tools/file-open.svg" alt="">Esplora file</strong>
    <button data-back title="Indietro" aria-label="Indietro">←</button><button data-up title="Cartella superiore" aria-label="Cartella superiore">↑</button>
    <div class="crumbs"></div><input type="search" placeholder="Cerca nella cartella" aria-label="Cerca nella cartella">
    <button data-close aria-label="Chiudi">✕</button></div>
   <div class="body">
    <div class="folders"><small>APRI DA</small><div class="locations"></div><small class="tree-heading">Cartelle autorizzate</small><div class="tree" role="group" aria-label="Cartelle autorizzate"></div>
     <small>Accesso in sola lettura</small><button data-add>＋ Aggiungi cartella</button></div>
    <div class="center"><div class="heading"><strong></strong><small></small><div class="mode">
     <button data-grid>⊞ Anteprime</button><button data-list>☰ Elenco</button></div></div>
     <div class="items"></div><small class="tips"></small><button data-files>Scegli file dal PC</button></div>
    <div class="preview"><strong>Anteprima</strong><b></b><small></small><div class="paperbox"></div>
     <div class="pager"><button aria-label="Pagina precedente">‹</button><span></span><button aria-label="Pagina successiva">›</button></div></div>
    <div class="merge" hidden><h2>Ordine dei file</h2><div>Trascina i file per riordinarli. Ogni immagine diventa una pagina. Gli originali restano intatti.</div>
     <div class="order"></div><label>Nome del nuovo PDF &nbsp; <input value="Combinato.pdf" maxlength="180"></label></div>
   </div><div class="message" role="status" hidden></div><div class="actions"><div class="summary"></div>
   <button data-open>Apri in schede separate</button><button data-append>Aggiungi al PDF attivo</button><button data-merge class="primary">Unisci in un nuovo PDF</button>
   <button data-return>Torna ai file</button><button data-create class="primary">Crea PDF</button></div>`;
    document.body.append(d);
    const $ = (s) => d.querySelector(s),
      items = $(".items"),
      search = $("[type=search]"),
      tree = $(".tree"),
      paper = $(".paperbox");
    const selected = new Map(),
      history = [],
      roots = [],
      loose = [],
      records = new Map();
    let dir = null,
      entries = [],
      shown = [],
      current = null,
      page = 1,
      anchor = null,
      nav = 0,
      busy = false,
      order = null;
    let grid = setting("view", "grid") === "grid",
      zoom = Math.max(50, Math.min(175, Number(setting("zoom", 100)) || 100));
    const active = App.getActiveDocument(),
      hasPdf = active && active.kind !== "image" && App.state.pages.length > 0;
    const message = (t) => {
      $(".message").hidden = !t;
      $(".message").textContent = t;
    };
    function resize() {
      d.style.height =
        Math.max(
          0,
          innerHeight -
            document.querySelector(".topbar").getBoundingClientRect().bottom,
        ) + "px";
    }
    resize();
    window.addEventListener("resize", resize);
    function close() {
      if (!busy) d.close();
    }
    d.oncancel = (e) => {
      e.preventDefault();
      close();
    };
    d.onclose = () => {
      visible = false;
      nav++;
      observer.disconnect();
      window.removeEventListener("resize", resize);
      d.remove();
    };
    d.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    d.onkeyup = (e) => e.stopPropagation();
    $("[data-close]").onclick = close;
    function lock(value) {
      busy = value;
      for (const n of d.children) n.inert = value;
    }
    function summary() {
      const a = $(".summary"),
        n = selected.size;
      a.replaceChildren(
        el(
          "b",
          "",
          n +
            " file " +
            (n === 1 ? "selezionato" : "selezionati") +
            (order
              ? " · " + order.reduce((v, r) => v + r.pages, 0) + " pagine"
              : ""),
        ),
        el("br"),
        el("small", "", "PDF attivo · " + (hasPdf ? active.name : "Nessuno")),
      );
      $("[data-open]").disabled = !n;
      $("[data-append]").disabled = !n || !hasPdf;
      $("[data-merge]").disabled = n < 2;
      for (const k of ["open", "append", "merge"])
        $("[data-" + k + "]").hidden = !!order;
      for (const k of ["return", "create"])
        $("[data-" + k + "]").hidden = !order;
    }
    function record(key, name, handle, file) {
      const r = records.get(key) || { key, name, type: ext(name), handle };
      if (file) r.file = file;
      records.set(key, r);
      return r;
    }
    async function get(r) {
      return r.file || (r.file = await r.handle.getFile());
    }
    async function draw(r, box, num = 1, detail = false) {
      const token = Symbol();
      box.token = token;
      const valid = () => box.isConnected && box.token === token && d.open;
      let task, url;
      try {
        const file = await get(r);
        if (!valid()) return;
        const c = el("canvas"),
          ctx = c.getContext("2d");
        const width = Math.min(1800, Math.max(100, box.clientWidth * 1.6)),
          height = Math.max(100, box.clientHeight * 1.6);
        if (r.type === "PDF") {
          task = pdfjsLib.getDocument({
            data: new Uint8Array(await file.arrayBuffer()),
          });
          const pdf = await task.promise;
          r.pages = pdf.numPages;
          if (!valid()) return;
          const pg = await pdf.getPage(num),
            base = pg.getViewport({ scale: 1 });
          const viewport = pg.getViewport({
            scale: Math.min(width / base.width, height / base.height),
          });
          c.width = viewport.width;
          c.height = viewport.height;
          await pg.render({ canvasContext: ctx, viewport }).promise;
        } else {
          const img = new Image();
          url = URL.createObjectURL(file);
          img.src = url;
          await img.decode();
          const scale = Math.min(width / img.width, height / img.height, 1);
          c.width = img.width * scale;
          c.height = img.height * scale;
          ctx.drawImage(img, 0, 0, c.width, c.height);
          r.pages = 1;
        }
        if (valid()) box.replaceChildren(c);
      } catch {
        if (valid()) box.textContent = "Anteprima non disponibile";
      } finally {
        if (url) URL.revokeObjectURL(url);
        if (task) await task.destroy().catch(() => {});
        if (detail && valid()) pager();
      }
    }
    function pager() {
      const n = current?.pages || 1;
      $(".pager").hidden = current?.type !== "PDF";
      $(".pager span").textContent = "Pagina " + page + " di " + n;
      $(".pager button").disabled = page === 1;
      $(".pager button:last-child").disabled = page >= n;
      $(".preview small").textContent = current
        ? [current.type, current.file && size(current.file.size)]
            .filter(Boolean)
            .join(" · ")
        : "";
    }
    function focusFile(r, num = 1) {
      current = r;
      page = num;
      paper.token = null;
      paper.textContent = r ? "Caricamento…" : "Evidenzia un file";
      $(".preview b").textContent = r?.name || "";
      pager();
      if (r) void draw(r, paper, num, true);
      sync();
    }
    $(".pager button").onclick = () => focusFile(current, page - 1);
    $(".pager button:last-child").onclick = () => focusFile(current, page + 1);
    // Limit parallel decodes. Drop queued work after a folder, filter or zoom change.
    let running = 0,
      queue = [];
    function pump() {
      while (running < 3 && queue.length) {
        const row = queue.shift();
        if (!row.isConnected || !d.open) continue;
        running++;
        hydrate(row).finally(() => {
          running--;
          pump();
        });
      }
    }
    async function hydrate(row) {
      const r = row.rec;
      try {
        if (row.art) await draw(r, row.art);
        else {
          const f = await get(r);
          row.children[4].textContent = size(f.size);
          row.children[5].textContent = date.format(f.lastModified);
          if (r.type === "PDF") {
            if (!r.pages) {
              const task = pdfjsLib.getDocument({
                data: new Uint8Array(await f.arrayBuffer()),
              });
              try {
                r.pages = (await task.promise).numPages;
              } finally {
                await task.destroy();
              }
            }
            row.children[3].textContent = r.pages;
          }
        }
      } catch {
        row.title = r.name + " · File non leggibile";
      }
    }
    const observer = new IntersectionObserver(
      (changes) => {
        for (const c of changes)
          if (c.isIntersecting && c.target.isConnected) {
            if (!c.target.art) observer.unobserve(c.target);
            queue.push(c.target);
          } else if (c.target.art) {
            // Do not retain decoded canvases while scrolling long directories.
            queue = queue.filter((row) => row !== c.target);
            c.target.art.token = null;
            c.target.art.textContent = c.target.rec.type;
          }
        pump();
      },
      { root: items, rootMargin: "100px" },
    );
    function sync() {
      for (const row of items.querySelectorAll(".entry")) {
        if (!row.rec) continue;
        const on = selected.has(row.rec.key);
        row.classList.toggle("chosen", on);
        row.classList.toggle("current", row.rec === current);
        row.querySelector("input").checked = on;
      }
      summary();
    }
    function pick(r, e, check) {
      if (e.shiftKey && shown.includes(anchor)) {
        if (!e.ctrlKey && !e.metaKey) selected.clear();
        const a = shown.indexOf(anchor),
          b = shown.indexOf(r);
        for (const f of shown.slice(Math.min(a, b), Math.max(a, b) + 1))
          selected.set(f.key, f);
      } else {
        if (check || e.ctrlKey || e.metaKey) {
          if (selected.has(r.key)) selected.delete(r.key);
          else selected.set(r.key, r);
        }
        anchor = r;
      }
      focusFile(r);
    }
    function paint(keep = false) {
      const scroll = keep ? items.scrollTop : 0;
      observer.disconnect();
      queue = [];
      items.replaceChildren();
      items.className = "items " + (grid ? "grid" : "list");
      items.style.setProperty(
        "--tile",
        (zoom < 100 ? 145 + (zoom - 50) * 1.6 : (225 * zoom) / 100) + "px",
      );
      items.style.setProperty(
        "--art",
        (zoom < 100 ? 105 + (zoom - 50) * 1.3 : (170 * zoom) / 100) + "px",
      );
      $("[data-grid]").classList.toggle("active", grid);
      $("[data-list]").classList.toggle("active", !grid);
      $(".tips").textContent =
        "Ctrl + clic · Shift + clic per selezionare" +
        (grid ? "　 Ctrl + rotella · Zoom " + zoom + "%" : "");
      const filtered = entries.filter((r) =>
        r.name.toLowerCase().includes(search.value.trim().toLowerCase()),
      );
      shown = filtered.filter((r) => !r.folder);
      $(".heading strong").textContent = dir?.name || "File scelti";
      $(".heading small").textContent = shown.length + " file";
      if (!filtered.length) {
        items.style.display = "block";
        items.append(
          el(
            "p",
            "",
            search.value
              ? "Nessun risultato"
              : dir
                ? "Nessun PDF o immagine in questa cartella"
                : folders
                  ? "Aggiungi una cartella o scegli i file dal PC."
                  : "Scegli i file dal PC.",
          ),
        );
        return;
      }
      items.style.display = "";
      if (!grid) {
        const h = el("div", "labels");
        for (const t of [
          "",
          "Nome",
          "Tipo",
          "Pagine",
          "Dimensione",
          "Ultima modifica",
        ])
          h.append(el("span", "", t));
        items.append(h);
      }
      for (const r of filtered) {
        const row = el("div", "entry");
        row.title = r.name;
        row.tabIndex = 0;
        row.onkeydown = (e) => {
          if (e.target === row && ["Enter", " "].includes(e.key)) {
            e.preventDefault();
            if (r.folder) navigate(r);
            else pick(r, e, true);
          }
        };
        if (r.folder) {
          row.onclick = () => navigate(r);
          const img = icon("file-open");
          img.width = grid ? 58 : 17;
          if (grid) {
            const art = el("div", "art");
            art.append(img);
            row.append(art, el("div", "desc", r.name));
          } else
            row.append(img, el("b", "cut", r.name), el("span", "", "Cartella"));
          items.append(row);
          continue;
        }
        row.rec = r;
        const check = el("input");
        check.type = "checkbox";
        check.setAttribute("aria-label", "Seleziona " + r.name);
        row.onclick = (e) => pick(r, e, e.target === check);
        const eye = el("img", "eye");
        eye.src = eyeIcon;
        eye.alt = "In anteprima";
        row.append(check);
        const title = el("div", "desc");
        title.append(
          el("span", "", grid ? r.name.slice(0, -r.type.length - 1) : r.name),
        );
        if (grid) {
          row.art = el("div", "art", r.type);
          title.append(el("small", "", r.type));
          row.append(eye, row.art, title);
        } else {
          title.append(eye);
          row.append(
            title,
            ...[r.type, r.type === "PDF" ? "…" : "—", "…", "…"].map((t) =>
              el("span", "", t),
            ),
          );
        }
        items.append(row);
        observer.observe(row);
      }
      items.scrollTop = scroll;
      sync();
    }
    search.oninput = () => {
      paint();
      focusFile(shown[0]);
    };
    for (const key of ["grid", "list"])
      $("[data-" + key + "]").onclick = () => {
        grid = key === "grid";
        save("view", key);
        paint();
      };
    items.addEventListener(
      "wheel",
      (e) => {
        if (!e.ctrlKey || !grid || !e.deltaY) return;
        e.preventDefault();
        e.stopPropagation();
        const next = Math.max(
          50,
          Math.min(175, zoom - 10 * Math.sign(e.deltaY)),
        );
        if (next === zoom) return;
        const row = e.target.closest(".entry"),
          index = [...items.children].indexOf(row);
        const y = row?.getBoundingClientRect().top;
        zoom = next;
        save("zoom", zoom);
        paint(true);
        if (index >= 0)
          items.scrollTop +=
            items.children[index].getBoundingClientRect().top - y;
      },
      { passive: false },
    );
    async function access(node) {
      const h = node.root.handle;
      if (
        (await h.queryPermission({ mode: "read" })) !== "granted" &&
        (await h.requestPermission({ mode: "read" })) !== "granted"
      )
        throw Error("Accesso non consentito");
    }
    async function scan(node, onlyFolders = false) {
      await access(node);
      const children = [],
        files = [];
      for await (const h of node.handle.values()) {
        const key = node.key + "/" + h.name;
        if (h.kind === "directory") {
          const child = node.children?.find((c) => c.key === key) || {
            name: h.name,
            key,
            root: node.root,
            parent: node,
            folder: true,
          };
          child.handle = h;
          children.push(child);
        } else if (
          !onlyFolders &&
          (ext(h.name) === "PDF" || App.isImageFile(h))
        ) {
          const r = record(key, h.name, h);
          r.handle = h;
          r.file = r.pages = null;
          files.push(r);
        }
      }
      const sort = (a, b) => byName.compare(a.name, b.name);
      node.children = children.sort(sort);
      node.expanded = true;
      return [...node.children, ...files.sort(sort)];
    }
    function branches() {
      const scrollTop = tree.scrollTop;
      const focused = tree.contains(document.activeElement)
        ? document.activeElement
        : null;
      const focusKey = focused?.closest(".branch")?.dataset.key;
      const focusPart = focused?.dataset.part;
      tree.replaceChildren();

      function branch(n, level, continuation = [], last = false) {
        const row = el(
          "div",
          "branch" + (dir === n ? " active" : "") + (!level ? " root" : ""),
        );
        const depth = Math.min(level, 5);
        row.dataset.key = n.key;
        row.style.setProperty("--indent", depth * 16 + "px");
        // Draw only the lines that lead to a visible sibling or child.
        for (let i = 0; i < depth; i++) {
          const elbow = i === depth - 1;
          if (!elbow && !continuation[i]) continue;
          const guide = el(
            "span",
            "tree-guide" +
              (elbow ? " elbow" : "") +
              (elbow && last ? " last" : ""),
          );
          guide.style.left = 12 + i * 16 + "px";
          guide.setAttribute("aria-hidden", "true");
          row.append(guide);
        }
        const leaf = Array.isArray(n.children) && n.children.length === 0;
        const toggle = button(
          "",
          async () => {
            try {
              if (n.expanded) n.expanded = false;
              else await scan(n, true);
              branches();
            } catch {
              message("Accesso non disponibile. Riautorizza la cartella.");
            }
          },
          "tree-toggle",
          (n.expanded ? "Comprimi " : "Espandi ") + n.name,
        );
        toggle.dataset.part = "toggle";
        toggle.disabled = leaf;
        if (!leaf) toggle.setAttribute("aria-expanded", String(!!n.expanded));
        toggle.classList.toggle("expanded", !!n.expanded);
        toggle.classList.toggle("leaf", leaf);
        toggle.append(treeIcon("chevron"));
        const open = button("", () => navigate(n), "dir", n.name);
        open.dataset.part = "folder";
        if (dir === n) open.setAttribute("aria-current", "location");
        open.append(
          treeIcon(
            dir === n || (n.expanded && !leaf) ? "folder-open" : "folder",
          ),
          el("span", "tree-name", n.name),
        );
        row.append(toggle, open);
        if (!level) {
          const remove = button(
            "",
            async () => {
              try {
                await rootsDB("delete", n.id);
              } catch {
                message("Impossibile aggiornare le cartelle salvate.");
              }
              roots.splice(roots.indexOf(n), 1);
              for (const k of records.keys())
                if (k.startsWith(n.key + "/")) {
                  records.delete(k);
                  selected.delete(k);
                }
              for (let i = history.length - 1; i >= 0; i--)
                if (history[i]?.root === n) history.splice(i, 1);
              if (dir?.root === n) await navigate(null, false);
              else {
                nav++;
                branches();
                sync();
                pathBar();
              }
            },
            "tree-remove",
            "Rimuovi " +
              n.name +
              " dai collegamenti senza eliminare la cartella",
          );
          remove.dataset.part = "remove";
          remove.append(treeIcon("close"));
          row.append(remove);
        }
        tree.append(row);
        if (n.expanded)
          n.children?.forEach((c, i) =>
            branch(
              c,
              level + 1,
              level ? [...continuation, !last] : [],
              i === n.children.length - 1,
            ),
          );
      }
      roots.forEach((n) => branch(n, 0));
      if (loose.length)
        tree.append(button("File scelti", () => navigate(null), "tree-loose"));
      if (!roots.length && !loose.length)
        tree.append(
          el(
            "small",
            "tree-empty",
            "Aggiungi una cartella per accedere ai tuoi file.",
          ),
        );
      tree.scrollTop = scrollTop;
      if (focusKey && focusPart) {
        const row = [...tree.querySelectorAll(".branch")].find(
          (r) => r.dataset.key === focusKey,
        );
        row
          ?.querySelector('[data-part="' + focusPart + '"]')
          ?.focus({ preventScroll: true });
      }
    }
    function pathBar() {
      const path = [];
      for (let n = dir; n; n = n.parent) path.unshift(n);
      const crumbs = $(".crumbs");
      crumbs.replaceChildren();
      for (const n of path) {
        if (crumbs.childNodes.length) crumbs.append("›");
        crumbs.append(button(n.name, () => navigate(n)));
      }
      if (!dir)
        crumbs.textContent = loose.length
          ? "File scelti"
          : "Cartelle autorizzate";
      crumbs.scrollLeft = crumbs.scrollWidth;
      $("[data-back]").disabled = !history.length;
      $("[data-up]").disabled = !dir?.parent;
      search.placeholder = dir ? "Cerca nella cartella" : "Cerca nei file";
    }
    async function navigate(n, push = true) {
      const id = ++nav;
      message(n ? "Apertura cartella…" : "");
      try {
        const next = n ? await scan(n) : loose;
        if (id !== nav || !d.open) return;
        if (push && dir !== n) history.push(dir);
        dir = n;
        entries = next;
        search.value = "";
        anchor = null;
        selected.clear();
        if (!n) for (const r of loose) selected.set(r.key, r);
        for (let a = n?.parent; a; a = a.parent) a.expanded = true;
        message("");
        branches();
        pathBar();
        paint();
        focusFile(shown[0]);
      } catch {
        if (id === nav)
          message(
            "Cartella non accessibile. Controlla i permessi o aggiungila di nuovo.",
          );
      }
    }
    function root({ id, handle }) {
      const n = {
        id,
        key: id,
        handle,
        name: handle.name || "Cartella",
        folder: true,
      };
      n.root = n;
      roots.push(n);
      return n;
    }
    async function chooseFolder(startIn) {
      try {
        const handle = await window.showDirectoryPicker(
          startIn
            ? { mode: "read", startIn, id: "folder-" + startIn }
            : { mode: "read" },
        );
        for (const n of roots)
          if (await n.handle.isSameEntry(handle)) return navigate(n);
        const entry = { id: App.uid(), handle };
        const n = root(entry);
        branches();
        await navigate(n);
        try {
          await rootsDB("put", entry);
        } catch {
          message("Cartella disponibile solo per questa sessione.");
        }
      } catch (e) {
        if (e.name === "AbortError" && startIn)
          message(
            "Nessuna cartella aperta. Se il browser limita l’accesso, seleziona una sottocartella o usa File accanto al percorso.",
          );
        else if (e.name !== "AbortError")
          message(
            "Impossibile aggiungere la cartella. Puoi scegliere singoli file.",
          );
      }
    }
    $("[data-add]").onclick = () => chooseFolder();
    for (const [place, label] of [
      ["desktop", "Desktop"],
      ["downloads", "Download"],
      ["documents", "Documenti"],
    ]) {
      const row = el("div", "location");
      const pickFolder = button(
        label,
        () => chooseFolder(place),
        "",
        "Scegli una cartella partendo da " + label,
      );
      pickFolder.prepend(icon("file-open"));
      row.append(pickFolder);
      if (typeof window.showOpenFilePicker === "function") {
        row.append(
          button(
            "File",
            async () => {
              try {
                const handles = await window.showOpenFilePicker({
                  startIn: place,
                  id: "files-" + place,
                  multiple: true,
                  types: [
                    {
                      description: "PDF e immagini",
                      accept: {
                        "application/pdf": [".pdf"],
                        "image/*": [
                          ".png",
                          ".jpg",
                          ".jpeg",
                          ".webp",
                          ".heic",
                          ".heif",
                        ],
                      },
                    },
                  ],
                  excludeAcceptAllOption: true,
                });
                if (handles.length)
                  add(await Promise.all(handles.map((h) => h.getFile())));
              } catch (error) {
                if (error.name !== "AbortError")
                  message(
                    "Impossibile leggere i file. Usa Scegli file dal PC.",
                  );
              }
            },
            "",
            "Scegli singoli file da " + label,
          ),
        );
      }
      $(".locations").append(row);
    }
    $("[data-back]").onclick = () => navigate(history.pop(), false);
    $("[data-up]").onclick = () => navigate(dir.parent);
    function add(files) {
      for (const f of files)
        if (ext(f.name) === "PDF" || App.isImageFile(f))
          loose.push(record(App.uid(), f.name, null, f));
      navigate(null);
      $("[data-files]").textContent = "Aggiungi altri file";
    }
    const input = fileInput();
    input.onchange = () => {
      const files = [...input.files];
      input.value = "";
      if (files.some(App.isProjectFile)) {
        close();
        App.handleOpenFiles(files);
        return;
      }
      if (files.length) add(files);
    };
    $("[data-files]").onclick = () => input.click();
    function reorder() {
      let offset = 0;
      const list = $(".order");
      list.replaceChildren();
      order.forEach((r, i) => {
        const row = el("div", "sortrow"),
          art = el("div", "art", r.type);
        const range =
          r.pages === 1
            ? "Pagina " + (offset + 1)
            : "Pagine " + (offset + 1) + "–" + (offset + r.pages);
        offset += r.pages;
        row.append(
          el("span", "", "⠿"),
          el("b", "", i + 1),
          art,
          el("b", "cut", r.name),
          el("span", "", range),
        );
        row.title = r.name;
        list.append(row);
        row.art = art;
        row.rec = r;
        observerOrder.observe(row);
        row.onpointerdown = (e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          e.preventDefault();
          row.setPointerCapture(e.pointerId);
          const rect = row.getBoundingClientRect(),
            ghost = row.cloneNode(true);
          const canvas = art.querySelector("canvas");
          if (canvas)
            ghost
              .querySelector("canvas")
              .getContext("2d")
              .drawImage(canvas, 0, 0);
          ghost.classList.add("ghost");
          ghost.style.width = rect.width + "px";
          ghost.style.left = rect.left + "px";
          ghost.style.top = rect.top + "px";
          d.append(ghost);
          row.style.opacity = ".35";
          let target = i,
            timer;
          function move(y) {
            if (!d.open) {
              clearInterval(timer);
              return;
            }
            ghost.style.top = rect.top + y - e.clientY + "px";
            const box = $(".merge").getBoundingClientRect();
            if (y < box.top + 48 || y > box.bottom - 48)
              $(".merge").scrollTop += y < box.top + 48 ? -12 : 12;
            const rows = [...list.children];
            rows.forEach((x) => x.classList.remove("before", "after"));
            target = rows.findIndex((x) => {
              const b = x.getBoundingClientRect();
              return y < b.top + b.height / 2;
            });
            if (target < 0) target = rows.length;
            (rows[target] || rows.at(-1)).classList.add(
              target === rows.length ? "after" : "before",
            );
          }
          row.onpointermove = (ev) => {
            clearInterval(timer);
            move(ev.clientY);
            timer = setInterval(() => move(ev.clientY), 40);
          };
          row.onlostpointercapture = () => finish(false);
          function finish(commit) {
            clearInterval(timer);
            ghost.remove();
            row.onlostpointercapture =
              row.onpointermove =
              row.onpointerup =
              row.onpointercancel =
                null;
            if (commit && target !== i) {
              order.splice(i, 1);
              order.splice(target > i ? target - 1 : target, 0, r);
            }
            observerOrder.disconnect();
            reorder();
          }
          row.onpointerup = (ev) => {
            move(ev.clientY);
            finish(true);
          };
          row.onpointercancel = () => finish(false);
        };
      });
    }
    const observerOrder = new IntersectionObserver(
      (cs) => {
        for (const c of cs)
          if (c.isIntersecting) {
            observerOrder.unobserve(c.target);
            queue.push(c.target);
          }
        pump();
      },
      { root: $(".merge") },
    );
    d.addEventListener("close", () => observerOrder.disconnect());
    function mode(value) {
      order = value;
      $(".merge").hidden = !order;
      for (const s of [
        ".center",
        ".preview",
        ".folders",
        ".crumbs",
        "[data-back]",
        "[data-up]",
        "[type=search]",
      ])
        $(s).hidden =
          !!order ||
          (!folders && ![".center", ".preview", "[type=search]"].includes(s));
      if (order) reorder();
      else observerOrder.disconnect();
      summary();
    }
    $("[data-return]").onclick = () => {
      mode(null);
      message("");
    };
    async function action(kind) {
      const batch = order || [...selected.values()];
      nav++;
      if (!batch.length || busy) return;
      lock(true);
      message("Preparazione dei file…");
      let item,
        committed = false,
        prepared = [];
      try {
        const files = [];
        for (const r of batch) {
          item = r;
          const file = await get(r);
          files.push(file);
          if (kind === "merge" && !r.pages) {
            if (r.type === "PDF") {
              const task = pdfjsLib.getDocument({
                data: new Uint8Array(await file.arrayBuffer()),
              });
              try {
                r.pages = (await task.promise).numPages;
              } finally {
                await task.destroy();
              }
            } else r.pages = 1;
          }
        }
        if (kind === "merge") {
          $(".merge input").value = (dir?.name || "Combinato") + ".pdf";
          mode(batch);
          message("");
          return;
        }
        if (kind === "open") {
          const before = App.getOpenDocuments().length;
          await App.handleOpenFiles(files);
          if (App.getOpenDocuments().length - before !== files.length) {
            message(
              "Alcuni file non sono stati aperti. Controlla le schede disponibili.",
            );
            return;
          }
        } else {
          for (const r of batch) {
            item = r;
            message("Lettura di " + r.name + "…");
            if (r.type === "PDF")
              prepared.push(...(await App.readPdfPages(r.file)));
            else prepared.push(await App.createImagePageFromFile(r.file));
          }
          item = null;
          if (kind === "append") {
            if (!hasPdf || App.getActiveDocument() !== active)
              throw Error("Il documento attivo è cambiato.");
            App.finishActiveTextEdit?.();
            App.pushHistory("aggiunta file");
            const index = App.state.pages.length;
            App.state.pages.push(...prepared);
            committed = true;
            App.setSinglePageSelection(index);
          } else {
            const base =
              $(".merge input")
                .value.trim()
                .replace(/\.pdf$/i, "")
                .replace(/[\\/:*?"<>|]/g, "_") || "Combinato";
            const state = App.createFreshDocumentState();
            state.pages = prepared;
            state.unsavedChanges = true;
            state.selectedPageIndex = state.lastPageSelectionIndex = 0;
            state.selectedPageIndexes = [0];
            if (
              !(await App.createDocumentSession({
                name: base + ".pdf",
                kind: "pdf",
                state,
                refresh: false,
              }))
            )
              throw Error("Impossibile creare la scheda.");
            committed = true;
          }
          App.resetPdfSearch?.({ close: true, clearQuery: true });
          App.updateLargePdfMode?.();
          App.markOutlineDirty?.();
          await App.refreshAll({ fitPage: true });
          App.requestImmediateLocalBackup?.("esplora file");
          App.setStatus(
            prepared.length +
              " pagine " +
              (kind === "append" ? "aggiunte" : "nel nuovo PDF"),
          );
        }
        d.close();
      } catch (error) {
        if (committed) {
          d.close();
          App.showToast?.(
            "Pagine caricate. Verifica il documento aperto.",
            "warning",
          );
        } else {
          App.clearPdfCacheForPages?.(prepared);
          message(
            item
              ? "Impossibile leggere " +
                  item.name +
                  ". Controlla il formato e i permessi."
              : error.message,
          );
        }
      } finally {
        lock(false);
      }
    }
    for (const key of ["merge", "create", "open", "append"])
      $("[data-" + key + "]").onclick = () => action(key);
    d.showModal();
    mode(null);
    if (!folders) {
      $(".body").classList.add("loose");
      add(initial);
    } else {
      navigate(null, false);
      rootsDB("getAll")
        .then((saved) => {
          if (!d.open) return;
          for (const entry of saved) root(entry);
          branches();
        })
        .catch(() =>
          message(
            "Cartelle salvate non disponibili. Puoi aggiungere una cartella per questa sessione.",
          ),
        );
    }
  }
  const eyeIcon =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#444" stroke-width="2"><path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
    );
  function fileInput() {
    const input = el("input");
    input.type = "file";
    input.multiple = true;
    input.accept = App.els.openPdfInput.accept;
    return input;
  }
  // Cover the toolbar, new tab button and keyboard shortcut without changing OS launches.
  document.getElementById("openPdfInput").addEventListener("click", (e) => {
    if (App.isMobileWorkspace?.()) return;
    e.preventDefault();
    if (visible) return;
    if (
      App.documents.loadingDocumentId ||
      App.documents.combining ||
      App.state.isExporting ||
      App.state.isSavingProject
    ) {
      App.showToast?.("Attendi la fine dell’operazione in corso", "warning");
      return;
    }
    App.finishActiveTextEdit?.();
    if (folders) return start();
    const input = fileInput();
    input.onchange = () => {
      const files = [...input.files];
      if (files.some(App.isProjectFile)) App.handleOpenFiles(files);
      else if (files.length) start(files);
    };
    input.click();
  });
})(window.PDFStudio);
