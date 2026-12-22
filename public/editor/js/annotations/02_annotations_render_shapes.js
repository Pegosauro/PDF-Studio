/* ==========================================================
   annotations/02_annotations_render_shapes.js
   Rendering forme e overlay
   ========================================================== */

(function (App) {
  App.queueRenderOverlay = function queueRenderOverlay() {
    const state = App.state;
    if (state.overlayRenderQueued) return;

    App.state.overlayRenderQueued = true;
    App.state.overlayRenderFrame = requestAnimationFrame(() => {
      state.overlayRenderQueued = false;
      state.overlayRenderFrame = null;
      if (App.state !== state) return;
      App.renderOverlay();
    });
  };

  App.getAnnotationGlowColor = function getAnnotationGlowColor(ann) {
    if (!ann) return "#d71920";
    if (ann.type === "text") return ann.color || "#1f1f1f";
    if (ann.type === "highlight") return ann.fill || ann.color || "#ffd400";
    if (ann.type === "image") return "#2f80ed";
    if (ann.type === "comment") return ann.color || "#d7a400";
    return ann.stroke || ann.fill || "#d71920";
  };

  App.getHoveredAnnotationIds = function getHoveredAnnotationIds() {
    const hoverId = App.state.hoverAnnId;
    if (!hoverId) return [];
    return App.getAnnotationGroupIds?.(hoverId) || [hoverId];
  };

  App.renderOverlay = function renderOverlay() {
    App.state.overlayRenderQueued = false;
    if (App.state.overlayRenderFrame) {
      cancelAnimationFrame(App.state.overlayRenderFrame);
      App.state.overlayRenderFrame = null;
    }
    const pageInfo = App.getCurrentPage();
    // A scroll/hover repaint must never replace the active contenteditable or its caret.
    if (App.activeTextEdit?.page === pageInfo && App.activeTextEdit.node.isContentEditable) return;
    App.els.overlay.innerHTML = "";
    App.els.stage?.querySelectorAll(".stage-highlight-render").forEach(node => node.remove());

    if (!pageInfo) return;

    const visible = App.getVisibleRect(pageInfo);
    const renderVisible = App.getStageWrapPdfRect?.(pageInfo) || visible;
    const hoveredIds = new Set(App.getHoveredAnnotationIds?.() || []);
    const marqueeCandidateIds = new Set(App.getSelectionMarqueeCandidateIds?.() || []);
    const selectedIds = App.normalizeAnnotationIds?.(App.state.selectedAnnIds || []) || [];
    const selectedIdSet = new Set(selectedIds);
    const singleSelectedId = selectedIds.length === 1 ? selectedIds[0] : (selectedIds.length ? null : App.state.selectedAnnId);
    const selectedAnn = singleSelectedId ? pageInfo.annotations.find(ann => ann?.id === singleSelectedId) || null : null;
    if (selectedAnn?.dimension) App.refreshMeasureValue?.(selectedAnn);
    const fadeForRevealIds = new Set();

    const renderAnnotations = App.getAnnotationRenderOrder?.(pageInfo) || pageInfo.annotations;

    if (selectedAnn) {
      const selectedIndex = renderAnnotations.findIndex(ann => ann?.id === selectedAnn.id);
      for (let i = selectedIndex + 1; i < renderAnnotations.length; i++) {
        const occluder = renderAnnotations[i];
        if (!occluder || occluder.pageBackground) continue;
        if (App.shouldFadeAnnotationForSelectedReveal?.(selectedAnn, occluder)) {
          fadeForRevealIds.add(occluder.id);
        }
      }
    }

    for (const ann of renderAnnotations) {
      if (ann?.pageBackground) continue;
      if (!App.annotationVisible(ann, renderVisible)) continue;

      if (ann.type === "text") App.renderTextCallout?.(ann, visible);
      const node = ann.type === "text"
        ? App.createTextNode(ann, visible)
        : ann.type === "highlight"
          ? App.createHighlightNode(ann, visible)
          : ann.type === "image"
            ? App.createImageNode(ann, visible)
            : ann.type === "comment"
              ? App.createCommentNode(ann, visible)
            : ann.type === "freehand"
              ? App.createFreehandNode(ann, visible)
              : App.createShapeNode(ann, visible);

      node.dataset.id = ann.id;
      node.style.setProperty("--ann-glow-color", App.getAnnotationGlowColor(ann));

      if (ann.type !== "text") {
        node.classList.add("precise-hit-shape");
      }

      if (App.isShapeTool?.(App.state.tool) || App.state.tool === "comment") {
        node.classList.add("insert-tool-pass-through");
      }

      const isSelected = selectedIdSet.has(ann.id) || ann.id === App.state.selectedAnnId;

      if (isSelected) {
        node.classList.add("selected");
      }

      if (ann.groupId) {
        node.classList.add("grouped");
      }

      if (App.state.activeGroupId) {
        if (ann.groupId === App.state.activeGroupId) node.classList.add("active-group-member");
        else node.classList.add("group-edit-muted");
      }

      if (hoveredIds.has(ann.id) && !ann.locked) {
        if (isSelected) {
          node.classList.add("selected-hover-glow");
        } else {
          node.classList.add("ann-hover");
        }
      }

      if (marqueeCandidateIds.has(ann.id)) {
        node.classList.add("marquee-candidate-glow");
      }

      if (ann.locked) {
        node.classList.add("locked");
      }

      if (fadeForRevealIds.has(ann.id)) {
        node.classList.add("reveal-selected-underlay-fade");
      }

      if (selectedAnn?.id === ann.id && fadeForRevealIds.size) {
        node.classList.add("selected-under-occlusion");
      }

      node.addEventListener("click", event => {
        event.stopPropagation();

        if (event.detail >= 2 && ann.groupId && App.state.activeGroupId !== ann.groupId) {
          App.enterGroupEditMode?.(ann.groupId);
          return;
        }

        if (ann.type === "text" && event.detail >= 2) {
          App.state.selectedAnnId = ann.id;
          App.state.selectedAnnIds = [ann.id];
          App.activateTextEdit(node, ann.id);
          return;
        }

        if (event.shiftKey || event.ctrlKey || event.metaKey) {
          App.selectAnnotation(ann.id, true);
          return;
        }

        if (!App.isAnnotationSelected?.(ann.id)) {
          App.selectAnnotation(ann.id);
        }
        if (ann.type === "comment" && App.state.tool === "select" && !App.state.suppressNextStageClick) {
          App.openWorkspaceComment?.(ann, node);
        }
      });

      node.addEventListener("contextmenu", event => {
        App.showObjectContextMenu(event, ann.id);
      });

      node.addEventListener("mousedown", App.startMoveAnnotation);

      if (ann.type === "highlight") {
        node.classList.add("stage-highlight-render");
        App.els.stage.insertBefore(node, App.els.pdfTextLayer || App.els.overlay);
      } else {
        App.els.overlay.appendChild(node);
      }

      if (isSelected && !App.hasMultiAnnotationSelection?.() && ann.type !== "comment") {
        App.createHandles(ann, visible);
      }
    }

    App.renderMultiSelectionBox?.(visible);
    App.renderActiveGroupEditBox?.(visible);
    App.renderSelectionMarquee?.(visible);
    App.renderSmartGuides?.(visible);
    App.renderFreehandLivePreview?.(visible);
    App.renderLivePreview?.();
    App.renderTextInsertPreview?.();
    App.renderImageInsertPreview?.();
    App.renderLibraryPlacementPreview?.();
    App.renderNativePdfObjectControls?.(visible);
    App.renderCommentDraftMarkers?.(pageInfo, renderVisible);
  };

  App.renderActiveGroupEditBox = function renderActiveGroupEditBox(visible = App.getVisibleRect()) {
    const groupId = App.state.activeGroupId;
    if (!groupId) return;

    const bounds = App.getGroupBounds?.(groupId);
    if (!bounds) return;

    const node = document.createElement("div");
    node.className = "active-group-edit-box";
    node.style.left = `${(bounds.x - visible.x) * App.state.zoom}px`;
    node.style.top = `${(bounds.y - visible.y) * App.state.zoom}px`;
    node.style.width = `${Math.max(1, bounds.w * App.state.zoom)}px`;
    node.style.height = `${Math.max(1, bounds.h * App.state.zoom)}px`;
    App.els.overlay.appendChild(node);
  };

  App.createImageNode = function createImageNode(ann, visible) {
    const node = document.createElement("div");
    node.className = "ann ann-image";
    node.style.left = `${(ann.x - visible.x) * App.state.zoom}px`;
    node.style.top = `${(ann.y - visible.y) * App.state.zoom}px`;
    node.style.width = `${Math.max(1, ann.w * App.state.zoom)}px`;
    node.style.height = `${Math.max(1, ann.h * App.state.zoom)}px`;
    node.style.opacity = App.clamp?.(Number(ann.opacity ?? 1), 0, 1) ?? Math.max(0, Math.min(1, Number(ann.opacity ?? 1)));

    const img = document.createElement("img");
    img.src = ann.src || "";
    img.alt = ann.name || "Immagine";
    img.draggable = false;
    node.appendChild(img);

    const effects = App.getImageEffectCSS?.(ann, App.state.zoom);
    if (effects?.shadow || effects?.border) {
      // Keep selection handles and the precise hit box independent of effects.
      node.classList.add("image-with-effects");
      const layer = document.createElement("span");
      layer.className = "image-effect-layer";
      layer.setAttribute("aria-hidden", "true");
      layer.style.boxShadow = [effects.shadow, effects.border].filter(Boolean).join(", ");
      node.appendChild(layer);
    }

    App.applyAnnotationRotationStyle?.(node, ann);
    return node;
  };


  App.createHighlightNode = function createHighlightNode(ann, visible) {
    const node = document.createElement("div");
    node.className = "ann ann-highlight";
    node.style.left = `${(ann.x - visible.x) * App.state.zoom}px`;
    node.style.top = `${(ann.y - visible.y) * App.state.zoom}px`;
    node.style.width = `${Math.max(1, ann.w * App.state.zoom)}px`;
    node.style.height = `${Math.max(1, ann.h * App.state.zoom)}px`;
    node.style.mixBlendMode = (ann.blendMode || "multiply") === "normal" ? "normal" : "multiply";

    const rects = Array.isArray(ann.rects) && ann.rects.length
      ? ann.rects
      : [{ x: ann.x, y: ann.y, w: ann.w, h: ann.h }];

    node.style.background = "transparent";
    node.style.border = "0";
    node.dataset.blendMode = (ann.blendMode || "multiply") === "normal" ? "normal" : "multiply";

    for (const rect of rects) {
      const segment = document.createElement("div");
      segment.className = "ann-highlight-segment";
      segment.style.left = `${(rect.x - ann.x) * App.state.zoom}px`;
      segment.style.top = `${(rect.y - ann.y) * App.state.zoom}px`;
      segment.style.width = `${Math.max(1, rect.w * App.state.zoom)}px`;
      segment.style.height = `${Math.max(1, rect.h * App.state.zoom)}px`;
      segment.style.background = App.hexWithAlpha(ann.fill || ann.color || "#ffd400", ann.opacity ?? 0.38);
      node.appendChild(segment);
    }

    App.applyAnnotationRotationStyle?.(node, ann);
    return node;
  };

  App.renderSelectionMarquee = function renderSelectionMarquee(visible = App.getVisibleRect()) {
    const box = App.state.selectionBox;
    if (!box) return;

    const rect = App.normalizeRect(box.start.x, box.start.y, box.current.x, box.current.y);
    const node = document.createElement("div");
    const containMode = (box.current.x - box.start.x) >= 0;
    node.className = `selection-marquee ${containMode ? "contain" : "intersect"}${box.nativePdfObjects ? " native-pdf-object-marquee" : ""}`;
    node.style.left = `${(rect.x - visible.x) * App.state.zoom}px`;
    node.style.top = `${(rect.y - visible.y) * App.state.zoom}px`;
    node.style.width = `${Math.max(1, rect.w * App.state.zoom)}px`;
    node.style.height = `${Math.max(1, rect.h * App.state.zoom)}px`;
    App.els.overlay.appendChild(node);
  };

  App.getStrokeDashArray = function getStrokeDashArray(style, strokeWidth = 1, zoom = App.state.zoom || 1) {
    const w = Math.max(1, strokeWidth * zoom);
    if (style === "dashed") return `${Math.max(6, w * 3)} ${Math.max(4, w * 1.8)}`;
    if (style === "dotted") return `${Math.max(1.2, w * 0.8)} ${Math.max(4, w * 2.4)}`;
    if (style === "pen") return `${Math.max(10, w * 4)} ${Math.max(3, w * 1.25)} ${Math.max(2, w)} ${Math.max(3, w * 1.1)}`;
    return null;
  };

  App.makePatternId = function makePatternId(ann, suffix) {
    return `pattern_${String(ann.id || "ann").replace(/[^a-zA-Z0-9_-]/g, "_")}_${suffix}`;
  };

  App.applySvgFillForShape = function applySvgFillForShape(svg, element, ann, box) {
    const fillStyle = ann.fillStyle || "solid";
    const opacity = App.clamp?.(Number(ann.opacity ?? 0), 0, 1) ?? Math.max(0, Math.min(1, Number(ann.opacity ?? 0)));
    const color = ann.fill || "#ffffff";

    if (fillStyle === "none") {
      element.setAttribute("fill", "none");
      element.setAttribute("fill-opacity", "0");
      return;
    }

    if (fillStyle === "solid") {
      element.setAttribute("fill", color);
      element.setAttribute("fill-opacity", opacity);
      return;
    }

    if (opacity <= 0) {
      element.setAttribute("fill", "none");
      element.setAttribute("fill-opacity", "0");
      return;
    }

    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    const pattern = document.createElementNS("http://www.w3.org/2000/svg", "pattern");
    const id = App.makePatternId(ann, fillStyle);
    const hatchStyle = ann.hatchStyle || "precise";
    const size = 12 * App.state.zoom;

    pattern.setAttribute("id", id);
    pattern.setAttribute("patternUnits", "userSpaceOnUse");
    pattern.setAttribute("width", size);
    pattern.setAttribute("height", size);

    const addLine = (x1, y1, x2, y2, extra = {}) => {
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      App.setSvgAttrs(line, {
        x1, y1, x2, y2,
        stroke: color,
        "stroke-width": Math.max(1, (ann.strokeWidth || 1) * 0.45 * App.state.zoom),
        "stroke-opacity": opacity,
        "stroke-linecap": hatchStyle === "pen" ? "round" : "square",
        "shape-rendering": hatchStyle === "pen" ? "auto" : "crispEdges",
        ...extra
      });
      pattern.appendChild(line);
    };

    const addDot = (cx, cy, r) => {
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      App.setSvgAttrs(dot, {
        cx, cy, r,
        fill: color,
        "fill-opacity": opacity
      });
      pattern.appendChild(dot);
    };

    if (fillStyle in { horiz:1, cross:1 }) addLine(0, size / 2, size, size / 2);
    if (fillStyle in { vert:1, cross:1 }) addLine(size / 2, 0, size / 2, size);
    if (fillStyle === "diag1") { addLine(-size, size * 2, size * 2, -size); addLine(-size, size, size, -size); addLine(0, size * 2, size * 2, 0); }
    if (fillStyle === "diag2") { addLine(-size, -size, size * 2, size * 2); addLine(-size, 0, size, size * 2); addLine(0, -size, size * 2, size); }
    if (fillStyle === "dots") { addDot(size/2, size/2, Math.max(0.9, App.state.zoom*1.1)); }

    if (hatchStyle === "pen") {
      const cloneLines = [...pattern.querySelectorAll('line')];
      cloneLines.forEach(line => {
        const dupe = line.cloneNode(true);
        dupe.setAttribute('stroke-opacity', String(opacity * 0.55));
        dupe.setAttribute('transform', 'translate(0.9 0.5)');
        pattern.appendChild(dupe);
      });
      const cloneDots = [...pattern.querySelectorAll('circle')];
      cloneDots.forEach(dot => {
        const dupe = dot.cloneNode(true);
        dupe.setAttribute('fill-opacity', String(opacity * 0.55));
        dupe.setAttribute('transform', 'translate(0.7 0.4)');
        pattern.appendChild(dupe);
      });
    }

    defs.appendChild(pattern);
    svg.appendChild(defs);
    element.setAttribute("fill", `url(#${id})`);
    element.setAttribute("fill-opacity", "1");
  };

  App.decoratePenStrokeShape = function decoratePenStrokeShape(svg, baseElement) {
    const penElement = baseElement.cloneNode(true);
    penElement.setAttribute("stroke-opacity", "0.42");
    penElement.setAttribute("transform", `${penElement.getAttribute("transform") || ""} translate(0.8 0.5)`.trim());
    svg.appendChild(penElement);
  };

  App.createFreehandNode = function createFreehandNode(ann, visible) {
    const box = App.getAnnotationBox(ann);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("ann", "ann-shape", "ann-freehand");
    svg.style.left = `${(box.x - visible.x) * App.state.zoom}px`;
    svg.style.top = `${(box.y - visible.y) * App.state.zoom}px`;
    svg.style.width = `${Math.max(1, box.w * App.state.zoom)}px`;
    svg.style.height = `${Math.max(1, box.h * App.state.zoom)}px`;
    svg.setAttribute("width", Math.max(1, box.w * App.state.zoom));
    svg.setAttribute("height", Math.max(1, box.h * App.state.zoom));
    svg.style.overflow = "visible";
    svg.style.opacity = App.clamp?.(Number(ann.opacity ?? 1), 0, 1) ?? 1;
    App.applyAnnotationRotationStyle?.(svg, ann);

    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    App.setSvgAttrs(path, {
      d: App.freehandPointsToSvgPath?.(ann.points || [], App.state.zoom, App.state.zoom) || "",
      fill: "none",
      stroke: ann.stroke || "#d71920",
      "stroke-width": Math.max(1, (ann.strokeWidth || 1) * App.state.zoom),
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    });
    const dash = App.getStrokeDashArray(ann.strokeStyle || "solid", ann.strokeWidth || 1);
    if (dash) path.setAttribute("stroke-dasharray", dash);
    svg.appendChild(path);
    if ((ann.strokeStyle || "solid") === "pen") App.decoratePenStrokeShape(svg, path);
    return svg;
  };

  App.createShapeNode = function createShapeNode(ann, visible) {
    if (ann?.type === "line" || ann?.type === "arrow") App.normalizeLineAnnotation?.(ann);
    const box = App.getAnnotationBox(ann);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");

    svg.classList.add("ann", "ann-shape");
    if (App.shapeHasVisibleFill?.(ann)) {
      svg.classList.add("filled-shape-border-hover");
    }
    svg.style.left = `${(box.x - visible.x) * App.state.zoom}px`;
    svg.style.top = `${(box.y - visible.y) * App.state.zoom}px`;
    svg.style.width = `${Math.max(1, box.w * App.state.zoom)}px`;
    svg.style.height = `${Math.max(1, box.h * App.state.zoom)}px`;
    svg.setAttribute("width", Math.max(1, box.w * App.state.zoom));
    svg.setAttribute("height", Math.max(1, box.h * App.state.zoom));
    svg.style.overflow = "visible";
    App.applyAnnotationRotationStyle?.(svg, ann);

    const strokeWidth = Math.max(1, (ann.strokeWidth || 1) * App.state.zoom);
    const common = {
      stroke: ann.stroke || "#d71920",
      "stroke-width": strokeWidth,
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    };
    if (ann.type === "line" || ann.type === "arrow") {
      common["stroke-opacity"] = App.clamp?.(Number(ann.lineOpacity ?? 1), 0, 1) ?? 1;
    }
    const dash = App.getStrokeDashArray(ann.strokeStyle || "solid", ann.strokeWidth || 1);
    if (dash) common["stroke-dasharray"] = dash;

    if (ann.type === "rect") App.appendRect(svg, ann, box, strokeWidth, common);
    if (ann.type === "ellipse") App.appendEllipse(svg, ann, box, strokeWidth, common);
    if (ann.type === "line" || ann.type === "arrow") App.appendLineOrArrow(svg, ann, box, common);

    return svg;
  };


  App.shapeHasVisibleFill = function shapeHasVisibleFill(ann) {
    if (!ann || !(ann.type === "rect" || ann.type === "ellipse")) return false;
    const fillStyle = ann.fillStyle || "solid";
    if (fillStyle === "none") return false;
    const opacity = App.clamp?.(Number(ann.opacity ?? 0), 0, 1) ?? Math.max(0, Math.min(1, Number(ann.opacity ?? 0)));
    if (opacity <= 0) return false;
    const fill = String(ann.fill || "").toLowerCase();
    return fill !== "none" && fill !== "transparent";
  };

  App.appendHoverBorderOnlyOutline = function appendHoverBorderOnlyOutline(svg, baseElement, ann, strokeWidth) {
    if (!svg || !baseElement || !App.shapeHasVisibleFill?.(ann)) return;

    const outline = baseElement.cloneNode(false);
    outline.classList.add("hover-border-only-outline");
    outline.setAttribute("fill", "none");
    outline.setAttribute("fill-opacity", "0");
    outline.setAttribute("stroke", ann.stroke || "#d71920");
    outline.setAttribute("stroke-opacity", "1");
    outline.setAttribute("stroke-width", Math.max(1, strokeWidth + Math.max(1, App.state.zoom || 1)));
    outline.setAttribute("stroke-linecap", "round");
    outline.setAttribute("stroke-linejoin", "round");
    outline.removeAttribute("stroke-dasharray");
    outline.setAttribute("pointer-events", "none");
    svg.appendChild(outline);
  };
  App.appendRect = function appendRect(svg, ann, box, strokeWidth, common) {
    const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    App.setSvgAttrs(r, {
      x: strokeWidth / 2,
      y: strokeWidth / 2,
      width: Math.max(1, box.w * App.state.zoom - strokeWidth),
      height: Math.max(1, box.h * App.state.zoom - strokeWidth),
      rx: 4,
      ...common
    });
    App.applySvgFillForShape(svg, r, ann, box);
    svg.appendChild(r);
    if ((ann.strokeStyle || "solid") === "pen") App.decoratePenStrokeShape(svg, r);
    App.appendHoverBorderOnlyOutline?.(svg, r, ann, strokeWidth);
  };

  App.appendEllipse = function appendEllipse(svg, ann, box, strokeWidth, common) {
    const e = document.createElementNS("http://www.w3.org/2000/svg", "ellipse");
    App.setSvgAttrs(e, {
      cx: box.w * App.state.zoom / 2,
      cy: box.h * App.state.zoom / 2,
      rx: Math.max(1, box.w * App.state.zoom / 2 - strokeWidth),
      ry: Math.max(1, box.h * App.state.zoom / 2 - strokeWidth),
      ...common
    });
    App.applySvgFillForShape(svg, e, ann, box);
    svg.appendChild(e);
    if ((ann.strokeStyle || "solid") === "pen") App.decoratePenStrokeShape(svg, e);
    App.appendHoverBorderOnlyOutline?.(svg, e, ann, strokeWidth);
  };

  App.appendLineOrArrow = function appendLineOrArrow(svg, ann, box, common) {
    if (ann.dimension) return App.dimensionSvg(svg,ann,box);
    App.normalizeLineAnnotation?.(ann);

    const x1 = (ann.x1 - box.x) * App.state.zoom;
    const y1 = (ann.y1 - box.y) * App.state.zoom;
    const x2 = (ann.x2 - box.x) * App.state.zoom;
    const y2 = (ann.y2 - box.y) * App.state.zoom;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const strokeWidth = Math.max(1, (ann.strokeWidth || 1) * App.state.zoom);

    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    App.setSvgAttrs(line, { x1, y1, x2, y2, ...common, fill: 'none' });
    svg.appendChild(line);
    if ((ann.strokeStyle || "solid") === "pen") App.decoratePenStrokeShape(svg, line);

    App.appendSvgLineMarker?.(svg, ann.startMarker, { x: x1, y: y1 }, angle + Math.PI, common, strokeWidth, App.getLineMarkerScale(ann));
    App.appendSvgLineMarker?.(svg, ann.endMarker, { x: x2, y: y2 }, angle, common, strokeWidth, App.getLineMarkerScale(ann));
  };

  App.appendSvgLineMarker = function appendSvgLineMarker(svg, marker, point, angle, common, strokeWidth, markerScale = 1) {
    marker = App.normalizeLineMarker?.(marker, "none") || "none";
    if (marker === "none") return;

    const ns = "http://www.w3.org/2000/svg";
    const color = common.stroke || "#d71920";
    const opacity = common["stroke-opacity"] ?? 1;
    const len = Math.max(8, 12 * App.state.zoom + strokeWidth * 0.9) * markerScale;
    const half = Math.max(4 * markerScale, len * 0.42);
    const back = {
      x: point.x - Math.cos(angle) * len,
      y: point.y - Math.sin(angle) * len
    };
    const left = {
      x: point.x - Math.cos(angle - Math.PI / 6) * len,
      y: point.y - Math.sin(angle - Math.PI / 6) * len
    };
    const right = {
      x: point.x - Math.cos(angle + Math.PI / 6) * len,
      y: point.y - Math.sin(angle + Math.PI / 6) * len
    };

    const markerCommon = {
      stroke: color,
      "stroke-width": strokeWidth,
      "stroke-opacity": opacity,
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    };

    if (marker === "arrow-filled") {
      const path = document.createElementNS(ns, "path");
      App.setSvgAttrs(path, {
        d: `M ${point.x} ${point.y} L ${left.x} ${left.y} L ${right.x} ${right.y} Z`,
        fill: color,
        "fill-opacity": opacity,
        stroke: color,
        "stroke-opacity": opacity,
        "stroke-width": Math.max(0.5, strokeWidth * 0.6),
        "stroke-linejoin": "round"
      });
      svg.appendChild(path);
      return;
    }

    if (marker === "arrow-open") {
      const path = document.createElementNS(ns, "path");
      App.setSvgAttrs(path, {
        d: `M ${left.x} ${left.y} L ${point.x} ${point.y} L ${right.x} ${right.y}`,
        fill: "none",
        ...markerCommon
      });
      svg.appendChild(path);
      return;
    }

    if (marker === "dot") {
      const circle = document.createElementNS(ns, "circle");
      App.setSvgAttrs(circle, {
        cx: point.x,
        cy: point.y,
        r: Math.max(3, strokeWidth * 1.45) * markerScale,
        fill: color,
        "fill-opacity": opacity,
        stroke: color,
        "stroke-opacity": opacity,
        "stroke-width": Math.max(0.5, strokeWidth * 0.45)
      });
      svg.appendChild(circle);
      return;
    }

    const markerAngle = marker === "bar" ? angle + Math.PI / 2 : angle + Math.PI / 4;
    const p1 = {
      x: point.x + Math.cos(markerAngle) * half,
      y: point.y + Math.sin(markerAngle) * half
    };
    const p2 = {
      x: point.x - Math.cos(markerAngle) * half,
      y: point.y - Math.sin(markerAngle) * half
    };

    const cap = document.createElementNS(ns, "line");
    App.setSvgAttrs(cap, { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, ...markerCommon });
    svg.appendChild(cap);
  };})(window.PDFStudio);
