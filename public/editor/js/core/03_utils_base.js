/* ==========================================================
   core/03_utils_base.js
   Utility base
   ========================================================== */

(function (App) {
  App.uid = function uid() {
    return Math.random().toString(36).slice(2, 10);
  };

  App.debug = function debug(message, error = null) {
    if (error) console.error(message, error);
    else console.log(message);
  };

  App.clamp = function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  };

  App.pageLabel = function pageLabel(index) {
    return `Pagina ${index + 1}`;
  };

  App.getCurrentPage = function getCurrentPage() {
    if (App.state.selectedPageIndex < 0) return null;
    return App.state.pages[App.state.selectedPageIndex] || null;
  };

  App.selectedAnnotation = function selectedAnnotation() {
    const pageInfo = App.getCurrentPage();
    if (!pageInfo || !App.state.selectedAnnId) return null;

    return pageInfo.annotations.find(a => a.id === App.state.selectedAnnId) || null;
  };

  App.cssFont = function cssFont(name) {
    if (name === "TimesRoman") return "Times New Roman, serif";
    if (name === "Courier") return "Courier New, monospace";
    return "Helvetica, Arial, sans-serif";
  };

  App.normalizePdfFontStyle = function normalizePdfFontStyle(style) {
    const value = String(style || "regular");
    const hasBold = value.includes("bold");
    const hasItalic = value.includes("italic");

    if (hasBold && hasItalic) return "bolditalic";
    if (hasBold) return "bold";
    if (hasItalic) return "italic";
    return "regular";
  };


  App.percentToOpacity = function percentToOpacity(value, fallback = 0) {
    const raw = String(value ?? "").replace("%", "").trim();
    const number = Number(raw);
    if (!Number.isFinite(number)) return App.clamp(Number(fallback) || 0, 0, 1);
    return App.clamp(number / 100, 0, 1);
  };

  App.opacityToPercent = function opacityToPercent(value, fallback = 0) {
    const number = Number(value);
    if (!Number.isFinite(number)) return Math.round(App.clamp(Number(fallback) || 0, 0, 1) * 100);
    return Math.round(App.clamp(number, 0, 1) * 100);
  };

  App.getHighlightOpacity = function getHighlightOpacity() {
    const raw = App.els.highlightOpacity?.value;
    const percent = raw === '' || raw == null ? 34 : Number(raw);
    return App.clamp(Number.isFinite(percent) ? percent / 100 : 0.34, 0.05, 0.8);
  };

  App.rgbaFromHex = function rgbaFromHex(hex, opacity = 1) {
    const rgb = App.hexToRgb01?.(hex || "#ffffff") || { r: 1, g: 1, b: 1 };
    const r = Math.round(App.clamp(rgb.r, 0, 1) * 255);
    const g = Math.round(App.clamp(rgb.g, 0, 1) * 255);
    const b = Math.round(App.clamp(rgb.b, 0, 1) * 255);
    return `rgba(${r}, ${g}, ${b}, ${App.clamp(Number(opacity) || 0, 0, 1)})`;
  };

  App.escapeHtml = function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  };

  App.setSvgAttrs = function setSvgAttrs(el, attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      el.setAttribute(key, value);
    }
  };
})(window.PDFStudio);
