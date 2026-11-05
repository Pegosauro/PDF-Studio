/* ==========================================================
   annotations/19_annotations_comments.js
   Commenti visuali nell'editor, esportati come annotazioni PDF standard
   ========================================================== */

(function (App) {
  const DEFAULT_SIZE = 28;

  App.insertCommentAt = async function insertCommentAt(pageInfo, point) {
    if (!pageInfo || !point) return;

    const size = DEFAULT_SIZE;
    const contents = String(App.els.commentText?.value || "Nuovo commento").trim() || "Nuovo commento";
    const author = String(App.els.commentAuthor?.value || "Autore").trim() || "Autore";

    App.pushHistory?.("inserimento commento PDF");

    const ann = {
      id: App.uid(),
      type: "comment",
      x: App.clamp(point.x - size / 2, 0, Math.max(0, pageInfo.width - size)),
      y: App.clamp(point.y - size / 2, 0, Math.max(0, pageInfo.height - size)),
      w: size,
      h: size,
      contents,
      author,
      subject: "Commento",
      color: App.els.commentColor?.value || "#ffd84d",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      rotation: 0
    };

    pageInfo.annotations.push(ann);
    App.state.selectedAnnId = ann.id;
    App.state.selectedAnnIds = [ann.id];
    App.markPageDirty?.();
    App.switchToSelectKeepSelection?.();
    App.loadAnnotationProps?.(ann);
    App.renderOverlay?.();
    await App.renderThumbs?.();

    requestAnimationFrame(() => {
      App.els.commentText?.focus?.();
      App.els.commentText?.select?.();
    });

    App.setStatus?.("Commento PDF inserito. Scrivi la nota nel pannello Proprietà.");
  };

  App.applyCommentProps = function applyCommentProps(ann) {
    if (!ann || ann.type !== "comment") return;
    ann.contents = String(App.els.commentText?.value || "").trim() || "Nuovo commento";
    ann.author = String(App.els.commentAuthor?.value || "Autore").trim() || "Autore";
    ann.color = App.els.commentColor?.value || ann.color || "#ffd84d";
    ann.subject = ann.subject || "Commento";
    ann.updatedAt = new Date().toISOString();
    ann.w = DEFAULT_SIZE;
    ann.h = DEFAULT_SIZE;
  };

  App.createCommentNode = function createCommentNode(ann, visible) {
    const node = document.createElement("div");
    const size = Math.max(24, DEFAULT_SIZE * App.state.zoom);
    const color = ann.color || "#ffd84d";
    const contents = String(ann.contents || "Commento");

    node.className = "ann ann-comment";
    node.style.left = `${(ann.x - visible.x) * App.state.zoom}px`;
    node.style.top = `${(ann.y - visible.y) * App.state.zoom}px`;
    node.style.width = `${size}px`;
    node.style.height = `${size}px`;
    node.style.setProperty("--comment-color", color);
    node.title = `${ann.author || "Autore"}: ${contents}`;
    node.setAttribute("role", "button");
    node.setAttribute("tabindex", "0");
    node.setAttribute("aria-label", `Commento di ${ann.author || "Autore"}: ${contents}`);
    node.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path class="comment-note-fill" d="M5.2 3.5h10.7l3 3v12.1a1.9 1.9 0 0 1-1.9 1.9H5.2a1.9 1.9 0 0 1-1.9-1.9V5.4a1.9 1.9 0 0 1 1.9-1.9Z"/>
        <path d="M15.8 3.8v3.4h3.4M7.2 10h8.4M7.2 13.5h8.4M7.2 17h5.4"/>
      </svg>
    `;

    const focusEditor = event => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      App.selectAnnotation?.(ann.id);
      requestAnimationFrame(() => App.els.commentText?.focus?.());
    };

    node.addEventListener("dblclick", focusEditor);
    node.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") focusEditor(event);
    });

    return node;
  };
})(window.PDFStudio);
