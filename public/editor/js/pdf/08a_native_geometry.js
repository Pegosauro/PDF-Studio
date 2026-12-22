/* Dimensions refer to the displayed sheet, independently of zoom or drawing scale. */
(function (App) {
  const mm = 25.4 / 72;
  const panel = document.getElementById("nativeGeometry");
  const fields = [...panel.querySelectorAll("[data-geometry]")];
  const buttons = [...panel.querySelectorAll("[data-layout]")];
  const lock = panel.querySelector("#nativeKeepRatio");
  function include(box, b) {
    if (!box) return { ...b };
    const x = Math.min(box.x, b.x), y = Math.min(box.y, b.y);
    return { x, y, w: Math.max(box.x + box.w, b.x + b.w) - x, h: Math.max(box.y + box.h, b.y + b.h) - y };
  }

  function selection(page, objects) {
    if (!page || !objects?.length || App.isNativePdfProtected?.(page)) return;
    const groups = new Map();
    let bounds;
    for (const object of objects) {
      const corners = App.getNativePdfObjectUiCorners(page, object);
      if (corners.length !== 4) return;
      const xs = corners.map(p => p.x), ys = corners.map(p => p.y);
      const x = Math.min(...xs), y = Math.min(...ys);
      const box = { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
      if (!Object.values(box).every(Number.isFinite)) return;
      const key = object.nativePdfGroupId || object;
      const group = groups.get(key) || { objects: [] };
      group.objects.push(object);
      group.box = include(group.box, box);
      groups.set(key, group);
      bounds = include(bounds, box);
    }
    return { bounds, groups: [...groups.values()], objects, origin: App.getVisibleRect(page) };
  }

  App.refreshNativeGeometry = function (objects = App.getSelectedNativePdfObjects()) {
    App.refreshNativeStyle?.(objects);
    const data = selection(App.getCurrentPage(), objects);
    panel.hidden = !data;
    if (!data) return;
    const { bounds, origin, groups } = data;
    for (const field of fields) {
      const key = field.dataset.geometry;
      const value = key === "angle" ? 0 : (bounds[key] - (["x","y"].includes(key) ? origin[key] : 0)) * mm;
      field.disabled = ["w","h"].includes(key) && bounds[key] < 1e-6;
      field.value = Number(value.toFixed(3)).toLocaleString("it-IT", { useGrouping: false, maximumFractionDigits: 3 });
    }
    for (const btn of buttons) btn.disabled = groups.length < Number(btn.dataset.min || 1);
  };

  function plan(data, action, input) {
    const { bounds: b, objects, groups, origin } = data;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const move = (objects, dx, dy) => ({ objects, matrix: [1,0,0,1,dx,dy] });
    const full = matrix => [{ objects, matrix }];
    if (action === "x") return [move(objects, origin.x + input / mm - b.x, 0)];
    if (action === "y") return [move(objects, 0, origin.y + input / mm - b.y)];
    if (action === "w" || action === "h") {
      const factor = input / mm / b[action];
      if (!Number.isFinite(factor) || factor <= 0 || factor > 10000) return;
      const sx = lock.checked || action === "w" ? factor : 1;
      const sy = lock.checked || action === "h" ? factor : 1;
      return full([sx,0,0,sy,b.x*(1-sx),b.y*(1-sy)]);
    }
    if (action === "flipX") return full([-1,0,0,1,2*cx,0]);
    if (action === "flipY") return full([1,0,0,-1,0,2*cy]);
    if (action === "angle") {
      const radians = (input % 360) * Math.PI / 180;
      const c = Math.cos(radians), s = Math.sin(radians);
      return full([c,s,-s,c,cx-c*cx+s*cy,cy-s*cx-c*cy]);
    }
    const axis = action[0], size = axis === "x" ? "w" : "h";
    const shift = (g, delta) => move(g.objects, axis === "x" ? delta : 0, axis === "y" ? delta : 0);
    if (action.endsWith("gap")) {
      if (groups.length < 3) return [];
      groups.sort((a,b) => a.box[axis] - b.box[axis]);
      const first = groups[0].box, last = groups.at(-1).box;
      const free = last[axis] + last[size] - first[axis] - groups.reduce((sum,g) => sum + g.box[size], 0);
      if (free < -1e-6) {
        App.showToast("Spazio insufficiente. Allontana i due oggetti esterni.", "warning");
        return [];
      }
      const gap = free / (groups.length - 1);
      let cursor = first[axis] + first[size] + gap;
      return groups.slice(1,-1).map(g => {
        const change = shift(g, cursor - g.box[axis]);
        cursor += g.box[size] + gap;
        return change;
      });
    }
    const fraction = Number(action.slice(1));
    return groups.map(g => shift(g, b[axis] - g.box[axis] + fraction * (b[size] - g.box[size])));
  }

  App.transformNativeGeometry = function (action, input = 0) {
    const page = App.getCurrentPage();
    if (App.state.tool !== "pdf-object" || App.state.drag || App.state.isExporting || App.state.isSavingProject) return false;
    const data = selection(page, App.getSelectedNativePdfObjects());
    if (!data) return false;
    const changes = plan(data, action, input);
    if (!changes || changes.some(change => !change.matrix.every(Number.isFinite))) {
      App.showToast("Inserisci una misura valida. Le dimensioni devono essere positive.", "warning");
      App.refreshNativeGeometry();
      return false;
    }
    const identity = [1,0,0,1,0,0];
    const pending = changes.filter(({matrix}) => matrix.some((n,i) => Math.abs(n-identity[i]) > 1e-8));
    if (!pending.length) { App.refreshNativeGeometry(); return false; }
    App.pushHistory("trasformazione oggetti PDF", { pageOnly: true });
    for (const {objects, matrix} of pending) {
      const originals = objects.map(o => ({ id: o.id, transformPdf: App.getNativePdfObjectTransform(o) }));
      App.applyNativePdfSelectionTransform(page, originals, matrix);
    }
    App.invalidateNativePdfObjectCache(page);
    App.invalidateNativePdfObjectSpatialIndex(page);
    App.scheduleNativePdfObjectSpatialIndexBuild(page);
    App.markPageDirty(App.state.selectedPageIndex, { reason: "trasformazione oggetti PDF" });
    App.refreshNativeGeometry();
    App.renderOverlay();
    App.scheduleNativePdfObjectRender(page, 80);
    return true;
  };

  for (const field of fields) {
    field.addEventListener("keydown", event => {
      if (event.key === "Escape" || event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") App.refreshNativeGeometry();
        field.blur();
      }
    });
    field.addEventListener("change", () => {
      const raw = field.value.trim().replace(",", ".");
      const value = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) ? Number(raw) : NaN;
      App.transformNativeGeometry(field.dataset.geometry, value);
    });
  }
  for (const button of buttons) button.onclick = () => App.transformNativeGeometry(button.dataset.layout);
})(window.PDFStudio);
