/* ==========================================================
   annotations/19_annotations_comments.js
   Commenti visuali nell'editor, esportati come annotazioni PDF standard
   ========================================================== */

(function (App) {
  const DEFAULT_SIZE = 28;

  App.insertCommentAt = function insertCommentAt(pageInfo, point) {
    return App.startCommentDraft?.(pageInfo, point);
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
      App.openWorkspaceComment?.(ann, node);
    };

    node.addEventListener("dblclick", focusEditor);
    node.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") focusEditor(event);
    });

    return node;
  };
})(window.PDFStudio);
