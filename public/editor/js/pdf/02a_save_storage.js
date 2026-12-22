/* Private to this browser. Never store file handles or the original workspace
   inside a PDF. A file can only recover layers for its exact saved bytes. */
(function (App) {
  let connection;
  function database() {
    if (!connection) connection = new Promise((resolve, reject) => {
      const open = indexedDB.open("pdfstudio-saves", 1);
      open.onupgradeneeded = () => {
        open.result.createObjectStore("previous");
        open.result.createObjectStore("layers").createIndex("time", "time");
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(new Error("Memoria locale occupata"));
    }).catch(error => { connection = null; throw error; });
    return connection;
  }

  async function access(store, mode, action) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const request = action(tx.objectStore(store));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error);
    });
  }

  App.backupPreviousPdf = async (file, bytes) => {
    const meta = { name: file.name, time: Date.now() };
    await access("previous", "readwrite", store => {
      store.put(meta, "meta");
      // A file-backed Blob may become unreadable after the original is replaced.
      store.put(new Blob([bytes], { type: "application/pdf" }), "pdf");
    });
  };

  const byId = id => document.getElementById(id);
  App.refreshPreviousPdf = async () => {
    const meta = await access("previous", "readonly", s => s.get("meta")).catch(() => null);
    byId("previousPdfName").textContent = meta
      ? meta.name + " · " + new Date(meta.time).toLocaleString("it-IT") : "Nessuna versione precedente";
    byId("recoverPreviousPdf").disabled = byId("forgetPreviousPdf").disabled = !meta;
  };
  byId("recoverPreviousPdf").onclick = async () => {
    try {
      let meta;
      const pdf = await access("previous", "readonly", s => {
        s.get("meta").onsuccess = event => { meta = event.target.result; };
        return s.get("pdf");
      });
      if (pdf) App.downloadBlob(pdf, App.getBaseFilename(meta.name) + " precedente.pdf");
    } catch { App.showToast("Copia precedente non disponibile", "warning"); }
  };
  for (const [id, store, message] of [
    ["forgetPreviousPdf", "previous", "Eliminare la copia precedente dal browser?"],
    ["clearSavedLayers", "layers", "Dimenticare tutti gli elementi modificabili? I file PDF sul disco resteranno invariati."]
  ]) {
    byId(id).onclick = async () => {
      if (!await App.showCustomConfirm(message, { confirmText: "Elimina", danger: true })) return;
      try {
        await access(store, "readwrite", s => s.clear());
        await App.refreshPreviousPdf();
        App.showToast("Dati locali eliminati", "info");
      } catch { App.showToast("Impossibile eliminare i dati locali", "warning"); }
    };
  }

  App.pdfFingerprint = async bytes => {
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, b => b.toString(16).padStart(2, "0")).join("");
  };

  // Standard PDF content stream for every reader. Keep its exact reference
  // locally, so the editor can replace this stream with live objects on reload.
  const key = name => window.PDFLib.PDFName.of(name);
  function resources(page) {
    const dict = page.node.Resources();
    return ["Font", "XObject", "ExtGState"].map(name => {
      const group = dict?.lookup(key(name));
      return [name, group?.keys().map(k => k.decodeText()) || []];
    });
  }

  App.beginSaveLayer = (page, info) => {
    const items = info.annotations.filter(a => a.type !== "comment");
    if (!items.length || items.some(a => a.pdfFragment || !["text", "rect", "ellipse", "highlight", "arrow", "line", "freehand", "image"].includes(a.type))) return;
    const before = new Map(resources(page));
    const stream = page.getContentStream(false);
    const ref = page.contentStreamRef.toString();
    return () => {
      if (page.contentStream !== stream) return null;
      const added = resources(page).map(([name, keys]) =>
        [name, keys.filter(k => !before.get(name).includes(k))]);
      return { ref, added, measureScale: info.measureScale, items: JSON.parse(JSON.stringify(items)),
        rotation: info.rotation, pdfRotation: info.pdfRotation, width: info.width, height: info.height, crop: info.crop };
    };
  };

  App.storeSaveLayers = async (hash, layers) => {
    if (!layers.some(Boolean)) return;
    await access("layers", "readwrite", store => {
      store.put({ time: Date.now(), layers }, hash);
      store.index("time").getAllKeys().onsuccess = event => {
        for (const old of event.target.result.slice(0, -10)) store.delete(old);
      };
    });
  };

  App.restoreSaveLayers = async (bytes, hash) => {
    if (!hash || !App.getSetting("saveEditable")) return;
    const record = await access("layers", "readonly", s => s.get(hash));
    if (!record) return;
    const doc = await App.libs.PDFDocument.load(bytes, { updateMetadata: false });
    if (doc.getPageCount() !== record.layers.length) return;
    const pages = doc.getPages();
    for (const [i, layer] of record.layers.entries()) {
      if (!layer || layer.scaleOnly) continue;
      const page = pages[i];
      const contents = page.node.Contents();
      const last = contents.size() - 1;
      const ref = contents.get(last);
      if (String(ref) !== layer.ref) return;
      contents.remove(last);
      doc.context.delete(ref);
      for (const [name, keys] of layer.added) {
        const group = page.node.Resources()?.lookup(key(name));
        for (const k of keys) group?.delete(key(k));
      }
      page.setRotation(App.libs.degrees(layer.pdfRotation || 0));
      if (layer.crop) {
        const box = page.getMediaBox();
        page.setCropBox(box.x, box.y, box.width, box.height);
      }
    }
    const base = await doc.save({ updateFieldAppearances: false });
    return { bytes: base, layers: record.layers };
  };
})(window.PDFStudio);
