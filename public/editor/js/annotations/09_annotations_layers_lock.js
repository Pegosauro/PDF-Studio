/* ==========================================================
   annotations/09_annotations_layers_lock.js
   Livelli e blocco oggetti
   ========================================================== */

(function (App) {
  App.getSelectedAnnotationIndex = function getSelectedAnnotationIndex() {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo || !App.state.selectedAnnId) return -1;

    return pageInfo.annotations.findIndex(a => a.id === App.state.selectedAnnId);
  };

  App.getSelectedGroupLayerId = function getSelectedGroupLayerId() {
    if (App.state.activeGroupId) return null;
    const selected = App.selectedAnnotations?.() || [];
    if (!selected.length) return null;
    const groupId = selected[0]?.groupId;
    if (!groupId) return null;
    const members = App.getGroupMembers?.(groupId) || [];
    if (members.length < 2) return null;
    const selectedSet = new Set(selected.map(ann => ann.id));
    return members.every(ann => selectedSet.has(ann.id)) ? groupId : null;
  };

  App.getLayerUnits = function getLayerUnits(pageInfo = App.getCurrentPage()) {
    const units = [];
    const seenGroups = new Set();

    for (const ann of pageInfo?.annotations || []) {
      if (!ann) continue;
      if (ann.groupId && App.state.activeGroupId !== ann.groupId) {
        if (seenGroups.has(ann.groupId)) continue;
        seenGroups.add(ann.groupId);
        units.push({ type: "group", groupId: ann.groupId, items: App.getGroupMembers?.(ann.groupId, pageInfo) || [] });
      } else {
        units.push({ type: "annotation", id: ann.id, items: [ann] });
      }
    }

    return units;
  };

  App.rebuildAnnotationsFromLayerUnits = function rebuildAnnotationsFromLayerUnits(units = [], pageInfo = App.getCurrentPage()) {
    if (!pageInfo) return false;
    pageInfo.annotations = units.flatMap(unit => unit.items || []).filter(Boolean);
    return true;
  };

  App.moveGroupLayer = async function moveGroupLayer(groupId, direction) {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo || !groupId) return false;

    App.compactGroupBlock?.(groupId, pageInfo);
    const units = App.getLayerUnits(pageInfo);
    const index = units.findIndex(unit => unit.type === "group" && unit.groupId === groupId);
    if (index < 0) return false;

    let newIndex = index;
    if (direction === "forward") newIndex = Math.min(units.length - 1, index + 1);
    if (direction === "backward") newIndex = Math.max(0, index - 1);
    if (direction === "front") newIndex = units.length - 1;
    if (direction === "back") newIndex = 0;
    if (newIndex === index) return false;

    App.pushHistory("modifica livello gruppo");
    const [unit] = units.splice(index, 1);
    units.splice(newIndex, 0, unit);
    App.rebuildAnnotationsFromLayerUnits(units, pageInfo);

    App.state.selectedAnnIds = (unit.items || []).map(ann => ann.id);
    App.state.selectedAnnId = App.state.selectedAnnIds.at(-1) || null;
    App.markPageDirty();
    App.renderOverlay();
    await App.renderThumbs();
    App.setStatus("Livello gruppo aggiornato");
    return true;
  };

  App.moveAnnotationWithinActiveGroup = async function moveAnnotationWithinActiveGroup(ann, direction) {
    const pageInfo = App.getCurrentPage();
    const groupId = App.state.activeGroupId;
    if (!pageInfo || !groupId || !ann || ann.groupId !== groupId) return false;

    App.compactGroupBlock?.(groupId, pageInfo);
    const groupIds = (App.getGroupMembers?.(groupId, pageInfo) || []).map(item => item.id);
    const currentIndex = groupIds.indexOf(ann.id);
    if (currentIndex < 0) return false;

    let newIndex = currentIndex;
    if (direction === "forward") newIndex = Math.min(groupIds.length - 1, currentIndex + 1);
    if (direction === "backward") newIndex = Math.max(0, currentIndex - 1);
    if (direction === "front") newIndex = groupIds.length - 1;
    if (direction === "back") newIndex = 0;
    if (newIndex === currentIndex) return false;

    App.pushHistory("modifica sottolivello gruppo");
    const members = App.getGroupMembers?.(groupId, pageInfo) || [];
    const firstIndex = pageInfo.annotations.findIndex(item => item.groupId === groupId);
    const nextMembers = [...members];
    const [item] = nextMembers.splice(currentIndex, 1);
    nextMembers.splice(newIndex, 0, item);

    const others = pageInfo.annotations.filter(item => item.groupId !== groupId);
    pageInfo.annotations = [
      ...others.slice(0, firstIndex),
      ...nextMembers,
      ...others.slice(firstIndex)
    ];

    App.state.selectedAnnIds = [ann.id];
    App.state.selectedAnnId = ann.id;
    App.markPageDirty();
    App.renderOverlay();
    await App.renderThumbs();
    App.setStatus("Sottolivello gruppo aggiornato");
    return true;
  };

  App.moveSelectedLayer = async function moveSelectedLayer(direction) {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo) return false;

    const selectedGroupId = App.getSelectedGroupLayerId?.();
    if (selectedGroupId) return App.moveGroupLayer?.(selectedGroupId, direction);

    const ann = App.selectedAnnotation?.();
    if (!ann) return false;

    if (App.state.activeGroupId) {
      return App.moveAnnotationWithinActiveGroup?.(ann, direction);
    }

    const index = App.getSelectedAnnotationIndex();
    if (index < 0) return false;

    const max = pageInfo.annotations.length - 1;
    let newIndex = index;

    if (direction === "forward") newIndex = Math.min(max, index + 1);
    if (direction === "backward") newIndex = Math.max(0, index - 1);
    if (direction === "front") newIndex = max;
    if (direction === "back") newIndex = 0;

    if (newIndex === index) return false;

    App.pushHistory("modifica livello oggetto");

    const [item] = pageInfo.annotations.splice(index, 1);
    pageInfo.annotations.splice(newIndex, 0, item);

    App.markPageDirty();
    App.renderOverlay();
    await App.renderThumbs();

    App.setStatus("Livello oggetto aggiornato");
    return true;
  };

  App.toggleSelectedLock = async function toggleSelectedLock() {
    const ann = App.selectedAnnotation();
    if (!ann) return false;

    App.pushHistory(ann.locked ? "sblocca oggetto" : "blocca oggetto");

    ann.locked = !ann.locked;

    App.markPageDirty();
    App.renderOverlay();
    await App.renderThumbs();

    App.setStatus(ann.locked ? "Oggetto bloccato" : "Oggetto sbloccato");
    return true;
  };

  App.isAnnotationLocked = function isAnnotationLocked(ann) {
    return !!ann?.locked;
  };
})(window.PDFStudio);
