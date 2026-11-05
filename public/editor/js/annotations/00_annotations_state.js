/* ==========================================================
   annotations/00_annotations_state.js
   Selezione annotazioni e caricamento proprietà
   ========================================================== */

(function (App) {
  App.normalizeAnnotationIds = function normalizeAnnotationIds(ids = []) {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo) return [];

    const valid = new Set(pageInfo.annotations.map(annotation => annotation.id));
    const normalized = [];

    for (const id of ids) {
      if (!id || !valid.has(id) || normalized.includes(id)) continue;
      normalized.push(id);
    }

    return normalized;
  };


  App.isGroupEditMode = function isGroupEditMode(groupId = null) {
    if (!App.state.activeGroupId) return false;
    return groupId ? App.state.activeGroupId === groupId : true;
  };

  App.getGroupMembers = function getGroupMembers(groupId, pageInfo = App.getCurrentPage()) {
    if (!pageInfo || !groupId) return [];
    return (pageInfo.annotations || []).filter(ann => ann?.groupId === groupId);
  };

  App.isGroupSelectedAsBlock = function isGroupSelectedAsBlock(groupId) {
    if (!groupId || App.state.activeGroupId === groupId) return false;
    const members = App.getGroupMembers(groupId);
    if (members.length < 2) return false;
    const selected = new Set(App.state.selectedAnnIds || []);
    return members.every(ann => selected.has(ann.id));
  };

  App.getSelectedWholeGroupId = function getSelectedWholeGroupId() {
    if (App.state.activeGroupId) return null;
    const selected = App.selectedAnnotations?.() || [];
    if (selected.length < 2) return null;

    const groupId = selected[0]?.groupId || null;
    if (!groupId) return null;
    if (!selected.every(ann => ann?.groupId === groupId)) return null;

    const members = App.getGroupMembers?.(groupId) || [];
    if (members.length < 2 || members.length !== selected.length) return null;
    const selectedIds = new Set(selected.map(ann => ann.id));
    return members.every(ann => selectedIds.has(ann.id)) ? groupId : null;
  };

  App.enterSelectedGroupEditMode = function enterSelectedGroupEditMode() {
    const groupId = App.getSelectedWholeGroupId?.();
    return groupId ? App.enterGroupEditMode?.(groupId) : false;
  };

  App.isAnnotationSelectableInCurrentGroup = function isAnnotationSelectableInCurrentGroup(ann) {
    if (!ann) return false;
    if (!App.state.activeGroupId) return true;
    return ann.groupId === App.state.activeGroupId;
  };

  App.expandSelectionIdsForGroupMode = function expandSelectionIdsForGroupMode(ids = []) {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo) return [];

    const result = [];
    const add = id => {
      if (id && !result.includes(id)) result.push(id);
    };

    for (const id of ids) {
      const ann = pageInfo.annotations.find(item => item.id === id);
      if (!ann) continue;

      if (App.state.activeGroupId && ann.groupId === App.state.activeGroupId) {
        add(id);
        continue;
      }

      if (!App.state.activeGroupId && ann.groupId) {
        App.getGroupMembers(ann.groupId, pageInfo).forEach(member => add(member.id));
        continue;
      }

      if (!App.state.activeGroupId) add(id);
    }

    return result;
  };

  App.getGroupBounds = function getGroupBounds(groupId, pageInfo = App.getCurrentPage()) {
    return App.getAnnotationsBounds?.(App.getGroupMembers(groupId, pageInfo)) || null;
  };

  App.compactGroupBlock = function compactGroupBlock(groupId, pageInfo = App.getCurrentPage()) {
    if (!pageInfo || !groupId) return false;
    const annotations = pageInfo.annotations || [];
    const members = annotations.filter(ann => ann?.groupId === groupId);
    if (members.length < 2) return false;

    const firstIndex = annotations.findIndex(ann => ann?.groupId === groupId);
    if (firstIndex < 0) return false;

    const others = annotations.filter(ann => ann?.groupId !== groupId);
    const insertIndex = Math.min(firstIndex, others.length);
    pageInfo.annotations = [
      ...others.slice(0, insertIndex),
      ...members,
      ...others.slice(insertIndex)
    ];
    return true;
  };

  App.getAnnotationRenderOrder = function getAnnotationRenderOrder(pageInfo = App.getCurrentPage(), options = {}) {
    if (!pageInfo) return [];
    const includeBackground = options.includeBackground !== false;
    const annotations = Array.isArray(pageInfo.annotations) ? pageInfo.annotations : [];
    const renderedGroups = new Set();
    const ordered = [];
    const groups = new Map();
    for (const ann of annotations) {
      if (!ann?.groupId || (!includeBackground && ann.pageBackground)) continue;
      if (!groups.has(ann.groupId)) groups.set(ann.groupId, []);
      groups.get(ann.groupId).push(ann);
    }

    for (const ann of annotations) {
      if (!ann) continue;
      if (!includeBackground && ann.pageBackground) continue;

      if (ann.groupId && (options.forceGroupBlocks || App.state.activeGroupId !== ann.groupId)) {
        if (renderedGroups.has(ann.groupId)) continue;
        renderedGroups.add(ann.groupId);
        const members = groups.get(ann.groupId) || [];
        ordered.push(...members);
        continue;
      }

      ordered.push(ann);
    }

    return ordered;
  };



  App.prepareGroupForBaseEditMode = function prepareGroupForBaseEditMode(groupId) {
    const pageInfo = App.getCurrentPage();
    const members = App.getGroupMembers?.(groupId, pageInfo) || [];
    if (!groupId || members.length < 2) return null;

    const angle = App.getGroupVisualRotation?.(groupId, pageInfo) || 0;
    if (!angle) {
      App.state.activeGroupEditTransform = null;
      return null;
    }

    const bounds = App.getAnnotationsBounds?.(members);
    if (!bounds) {
      App.state.activeGroupEditTransform = null;
      return null;
    }

    const center = { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
    const originals = Object.fromEntries(members.map(ann => [ann.id, App.cloneAnnotationForDrag?.(ann) || { ...ann }]));

    for (const ann of members) {
      const original = originals[ann.id];
      if (!ann || !original) continue;
      App.rotateAnnotationAroundCenter?.(ann, original, center, -angle);
      ann.groupRotation = 0;
    }

    App.state.activeGroupEditTransform = { groupId, angle };
    return App.state.activeGroupEditTransform;
  };

  App.restoreGroupAfterBaseEditMode = function restoreGroupAfterBaseEditMode(groupId) {
    const transform = App.state.activeGroupEditTransform;
    if (!transform || transform.groupId !== groupId || !transform.angle) {
      App.state.activeGroupEditTransform = null;
      return false;
    }

    const members = App.getGroupMembers?.(groupId) || [];
    if (members.length < 2) {
      App.state.activeGroupEditTransform = null;
      return false;
    }

    const bounds = App.getAnnotationsBounds?.(members);
    if (!bounds) {
      App.state.activeGroupEditTransform = null;
      return false;
    }

    const center = { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
    const originals = Object.fromEntries(members.map(ann => [ann.id, App.cloneAnnotationForDrag?.(ann) || { ...ann }]));

    for (const ann of members) {
      const original = originals[ann.id];
      if (!ann || !original) continue;
      App.rotateAnnotationAroundCenter?.(ann, original, center, transform.angle);
      ann.groupRotation = App.normalizeRotation?.(transform.angle) || transform.angle;
    }

    App.state.activeGroupEditTransform = null;
    return true;
  };

  App.ensureGroupEditExitButton = function ensureGroupEditExitButton() {
    if (App.els.groupEditExitBtn && App.els.groupEditExitBtn.isConnected) return App.els.groupEditExitBtn;
    if (!App.els.stageWrap) return null;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "groupEditExitBtn";
    btn.className = "group-edit-exit-btn hidden";
    btn.setAttribute("aria-label", "Esci dalla modalità modifica gruppo");
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M9.1 16.9 4.2 12l1.4-1.4 3.5 3.5 9.3-9.3 1.4 1.4z"></path>
      </svg>
      <span>Fine modifica</span>
    `;
    btn.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      App.exitGroupEditMode?.(true);
    });
    App.els.stageWrap.appendChild(btn);
    App.els.groupEditExitBtn = btn;
    return btn;
  };

  App.updateGroupEditModeChrome = function updateGroupEditModeChrome() {
    const active = !!App.state.activeGroupId;
    const stageWrap = App.els?.stageWrap;
    if (stageWrap) {
      stageWrap.classList.toggle("group-edit-mode", active);
    }

    const btn = App.ensureGroupEditExitButton?.();
    if (btn) {
      btn.classList.toggle("hidden", !active);
      btn.disabled = !active;
    }
  };

  App.enterGroupEditMode = function enterGroupEditMode(groupId) {
    const members = App.getGroupMembers(groupId);
    if (!groupId || members.length < 2) return false;

    App.prepareGroupForBaseEditMode?.(groupId);
    App.state.activeGroupId = groupId;
    App.state.selectedAnnIds = [];
    App.state.selectedAnnId = null;
    App.state.hitCycle = null;
    App.hideObjectContextMenu?.();
    App.updateInspectorVisibility?.();
    App.updateGroupEditModeChrome?.();
    App.renderOverlay?.();
    App.setStatus?.("Modifica gruppo attiva");
    App.showToast?.("MODALITA' MODIFICA GRUPPO", "warning");
    return true;
  };

  App.exitGroupEditMode = function exitGroupEditMode(selectGroup = true) {
    const groupId = App.state.activeGroupId;
    if (!groupId) return false;

    App.restoreGroupAfterBaseEditMode?.(groupId);
    App.state.activeGroupId = null;
    App.state.hitCycle = null;
    if (selectGroup) {
      const ids = App.getGroupMembers(groupId).map(ann => ann.id);
      App.state.selectedAnnIds = ids;
      App.state.selectedAnnId = ids.at(-1) || null;
    } else {
      App.state.selectedAnnIds = [];
      App.state.selectedAnnId = null;
    }
    App.updateInspectorVisibility?.();
    App.updateGroupEditModeChrome?.();
    App.renderOverlay?.();
    App.setStatus?.("Modifica gruppo chiusa");
    return true;
  };

  App.selectAnnotations = function selectAnnotations(ids = []) {
    const normalized = App.expandSelectionIdsForGroupMode?.(App.normalizeAnnotationIds(ids)) || App.normalizeAnnotationIds(ids);

    App.state.selectedAnnIds = normalized;
    App.state.selectedAnnId = normalized.length ? normalized[normalized.length - 1] : null;
    App.state.liveInspectorEditing = false;
    clearTimeout(App.state.liveInspectorTimer);

    const ann = App.selectedAnnotation();
    if (ann && normalized.length === 1) App.loadAnnotationProps(ann);
    App.updateInspectorVisibility?.();
    App.renderOverlay();

    if (normalized.length > 1) {
      App.setStatus?.(`${normalized.length} oggetti selezionati`);
    } else if (ann) {
      App.setStatus?.(`${App.getAnnotationDisplayName?.(ann) || "Oggetto"} selezionato`);
    }
  };

  App.selectAnnotation = function selectAnnotation(id, additive = false) {
    if (!id) {
      App.clearAnnotationSelection?.();
      return;
    }

    const groupIds = App.getAnnotationGroupIds?.(id) || [id];

    if (additive) {
      const current = App.state.selectedAnnIds || [];
      const allSelected = groupIds.every(groupId => current.includes(groupId));
      const next = allSelected
        ? current.filter(item => !groupIds.includes(item))
        : [...current, ...groupIds];
      App.selectAnnotations(next);
      return;
    }

    App.selectAnnotations(groupIds);
  };

  App.clearAnnotationSelection = function clearAnnotationSelection(render = true) {
    App.state.selectedAnnId = null;
    App.state.selectedAnnIds = [];
    App.state.selectionBox = null;
    App.updateInspectorVisibility?.();
    if (render) App.renderOverlay?.();
  };

  App.isAnnotationSelected = function isAnnotationSelected(id) {
    if (!id) return false;
    return (App.state.selectedAnnIds || []).includes(id) || App.state.selectedAnnId === id;
  };

  App.selectedAnnotations = function selectedAnnotations() {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo) return [];

    const ids = App.normalizeAnnotationIds(App.state.selectedAnnIds || []);
    if (!ids.length && App.state.selectedAnnId) ids.push(App.state.selectedAnnId);

    return ids
      .map(id => pageInfo.annotations.find(annotation => annotation.id === id))
      .filter(Boolean);
  };

  App.hasMultiAnnotationSelection = function hasMultiAnnotationSelection() {
    return App.selectedAnnotations().length > 1;
  };


  App.getAnnotationsBounds = function getAnnotationsBounds(annotations = []) {
    const boxes = annotations
      .filter(Boolean)
      .map(ann => App.getAnnotationBox?.(ann))
      .filter(Boolean);

    if (!boxes.length) return null;

    const left = Math.min(...boxes.map(box => box.x));
    const top = Math.min(...boxes.map(box => box.y));
    const right = Math.max(...boxes.map(box => box.x + box.w));
    const bottom = Math.max(...boxes.map(box => box.y + box.h));

    return {
      x: left,
      y: top,
      w: Math.max(1, right - left),
      h: Math.max(1, bottom - top)
    };
  };

  App.getAnnotationGroupIds = function getAnnotationGroupIds(annotationId) {
    const pageInfo = App.getCurrentPage();
    const ann = pageInfo?.annotations.find(item => item.id === annotationId);
    if (!pageInfo || !ann?.groupId) return annotationId ? [annotationId] : [];
    if (App.state.activeGroupId === ann.groupId) return [annotationId];
    return pageInfo.annotations
      .filter(item => item.groupId === ann.groupId)
      .map(item => item.id);
  };

  App.groupSelectedAnnotations = async function groupSelectedAnnotations() {
    if (App.state.activeGroupId) {
      App.setStatus?.("Esci dal gruppo prima di creare un nuovo gruppo");
      return false;
    }
    const selected = App.selectedAnnotations?.() || [];
    const groupable = selected.filter(ann => !App.isAnnotationLocked?.(ann));

    if (groupable.length < 2) {
      App.setStatus?.("Seleziona almeno due oggetti non bloccati da raggruppare");
      return false;
    }

    App.pushHistory?.("raggruppamento oggetti");
    const groupId = `grp_${App.uid()}`;
    groupable.forEach(ann => { ann.groupId = groupId; });
    App.compactGroupBlock?.(groupId);

    App.state.selectedAnnIds = groupable.map(ann => ann.id);
    App.state.selectedAnnId = App.state.selectedAnnIds.at(-1) || null;

    App.markPageDirty?.();
    App.updateInspectorVisibility?.();
    App.renderOverlay?.();
    await App.renderThumbs?.();
    App.setStatus?.(`${groupable.length} oggetti raggruppati`);
    return true;
  };

  App.ungroupSelectedAnnotations = async function ungroupSelectedAnnotations() {
    if (App.state.activeGroupId) {
      App.setStatus?.("Esci dal gruppo prima di separarlo");
      return false;
    }
    const selected = App.selectedAnnotations?.() || [];
    const grouped = selected.filter(ann => ann.groupId);

    if (!grouped.length) {
      App.setStatus?.("Nessun gruppo da separare nella selezione");
      return false;
    }

    App.pushHistory?.("separazione gruppo");
    grouped.forEach(ann => { delete ann.groupId; });

    App.markPageDirty?.();
    App.renderOverlay?.();
    await App.renderThumbs?.();
    App.setStatus?.("Gruppo separato");
    return true;
  };

  App.loadAnnotationProps = function loadAnnotationProps(ann) {
    if (!ann) return;

    if (ann.type === "text") {
      App.loadTextCalloutProps?.(ann);
      App.els.textValue.value = ann.text || "Testo";
      App.autoResizeInspectorTextArea?.();
      App.els.fontFamily.value = App.getFontDefinition?.(ann.fontFamily)?.value || ann.fontFamily || "Helvetica";
      App.syncFontPickerFromSelect?.(App.els.fontFamily);
      App.els.fontSize.value = ann.fontSize;
      App.els.textColor.value = ann.color;
      App.setInspectorTextStyleValue?.(ann.fontStyle || "regular", false);
      App.els.textAlign.value = ann.align || "left";
      App.syncInspectorTextControls?.();
      App.els.textBgEnabled.checked = !!ann.bgEnabled;
      App.els.textBgColor.value = ann.bgFill || "#ffffff";
      App.setTextBgOpacityControls?.(ann.bgOpacity ?? 1);
      App.els.textBorderEnabled.checked = !!ann.borderEnabled;
      App.els.textBorderColor.value = ann.borderStroke || "#d71920";
      App.els.textBorderWidth.value = ann.borderWidth ?? 1;
      App.updateTextBoxControlState?.();
      App.updateRotationInput?.(ann);
      return;
    }

    if (ann.type === "highlight") {
      const color = ann.fill || ann.color || "#ffd400";
      if (App.els.highlightColor) App.els.highlightColor.value = color;
      const percent = App.opacityToPercent?.(ann.opacity ?? 0.34, 0.34) ?? 34;
      if (App.els.highlightOpacity) App.els.highlightOpacity.value = percent;
      if (App.els.highlightOpacityRange) App.els.highlightOpacityRange.value = percent;
      if (App.els.highlightBlendMode) App.els.highlightBlendMode.value = ann.blendMode || "multiply";
      App.updateRotationInput?.(ann);
      return;
    }

    if (ann.type === "image") {
      App.setImageOpacityControls?.(ann.opacity ?? 1);
      if (App.els.imageKeepAspect) App.els.imageKeepAspect.checked = ann.keepAspect !== false;
      App.updateRotationInput?.(ann);
      return;
    }

    if (ann.type === "comment") {
      if (App.els.commentText) App.els.commentText.value = ann.contents || "";
      if (App.els.commentAuthor) App.els.commentAuthor.value = ann.author || "Autore";
      if (App.els.commentColor) App.els.commentColor.value = ann.color || "#ffd84d";
      return;
    }

    if (ann.type === "line" || ann.type === "arrow") {
      App.normalizeLineAnnotation?.(ann);
      if (App.els.lineStroke) App.els.lineStroke.value = ann.stroke || "#d71920";
      if (App.els.lineWidth) App.els.lineWidth.value = ann.strokeWidth ?? 3;
      if (App.els.lineMarkerSize) App.els.lineMarkerSize.value = Math.round(App.getLineMarkerScale(ann) * 100);
      if (App.els.lineStrokeStyle) App.els.lineStrokeStyle.value = ann.strokeStyle || "solid";
      if (App.els.lineStartMarker) App.els.lineStartMarker.value = ann.startMarker || "none";
      if (App.els.lineEndMarker) App.els.lineEndMarker.value = ann.endMarker || "none";
      if (App.els.lineOpacity) App.els.lineOpacity.value = Math.round((ann.lineOpacity ?? 1) * 100);
      if (App.els.lineOpacityRange) App.els.lineOpacityRange.value = Math.round((ann.lineOpacity ?? 1) * 100);
      App.updateLineMarkerPreview?.("both");
      App.updateLineStrokeStylePreview?.();
      App.updateLineFullPreview?.();
      App.updateRotationInput?.(ann);
      return;
    }

    if (ann.type === "freehand") {
      if (App.els.freehandStroke) App.els.freehandStroke.value = ann.stroke || "#d71920";
      if (App.els.freehandWidth) App.els.freehandWidth.value = ann.strokeWidth ?? 3;
      if (App.els.freehandStrokeStyle) App.els.freehandStrokeStyle.value = ann.strokeStyle || "solid";
      App.setFreehandOpacityControls?.(ann.opacity ?? 1);
      if (App.els.freehandSmoothing) App.els.freehandSmoothing.value = ann.smoothing ?? 35;
      App.updateRotationInput?.(ann);
      return;
    }

    App.els.shapeStroke.value = ann.stroke;
    App.els.shapeFill.value = ann.fill;
    App.els.shapeWidth.value = ann.strokeWidth;
    if (App.els.shapeStrokeStyle) App.els.shapeStrokeStyle.value = ann.strokeStyle || "solid";
    if (App.els.shapeFillStyle) App.els.shapeFillStyle.value = ann.fillStyle || "solid";
    if (App.els.shapeHatchStyle) App.els.shapeHatchStyle.value = ann.hatchStyle || "precise";
    App.setShapeOpacityControls?.(ann.opacity ?? 0);
    App.updateShapeStyleControlState?.();
    App.updateInspectorGraphicPreviews?.();
    App.updateRotationInput?.(ann);
  };

  App.setFreehandOpacityControls = function setFreehandOpacityControls(opacity) {
    const percent = App.opacityToPercent?.(opacity, 1) ?? 100;
    if (App.els.freehandOpacity) App.els.freehandOpacity.value = percent;
    if (App.els.freehandOpacityRange) App.els.freehandOpacityRange.value = percent;
  };

  App.setImageOpacityControls = function setImageOpacityControls(opacity) {
    const percent = App.opacityToPercent?.(opacity, 1) ?? 100;
    if (App.els.imageOpacity) App.els.imageOpacity.value = percent;
    if (App.els.imageOpacityRange) App.els.imageOpacityRange.value = percent;
  };


  App.setShapeOpacityControls = function setShapeOpacityControls(opacity) {
    const percent = App.opacityToPercent?.(opacity, 0) ?? 0;
    if (App.els.shapeOpacity) App.els.shapeOpacity.value = percent;
    if (App.els.shapeOpacityRange) App.els.shapeOpacityRange.value = percent;
  };

  App.setTextBgOpacityControls = function setTextBgOpacityControls(opacity) {
    const percent = App.opacityToPercent?.(opacity, 1) ?? 100;
    if (App.els.textBgOpacity) App.els.textBgOpacity.value = percent;
    if (App.els.textBgOpacityRange) App.els.textBgOpacityRange.value = percent;
  };

  App.updateTextBoxControlState = function updateTextBoxControlState() {
    const bgEnabled = !!App.els.textBgEnabled?.checked;
    const borderEnabled = !!App.els.textBorderEnabled?.checked;

    [App.els.textBgColor, App.els.textBgOpacity, App.els.textBgOpacityRange].forEach(element => {
      if (element) element.disabled = !bgEnabled;
    });

    [App.els.textBorderColor, App.els.textBorderWidth].forEach(element => {
      if (element) element.disabled = !borderEnabled;
    });

    document.querySelector('[data-text-box-option="bg"]')?.classList.toggle("option-hidden", !bgEnabled);
    document.querySelector('[data-text-box-option="border"]')?.classList.toggle("option-hidden", !borderEnabled);
  };
})(window.PDFStudio);
