/* ==========================================================
   core/04_utils_color.js
   Utility colori
   ========================================================== */

(function (App) {
  App.hexToRgb01 = function hexToRgb01(hex) {
    const n = parseInt(String(hex || "#000000").replace("#", ""), 16);

    return {
      r: ((n >> 16) & 255) / 255,
      g: ((n >> 8) & 255) / 255,
      b: (n & 255) / 255
    };
  };

  App.hexWithAlpha = function hexWithAlpha(hex, alpha) {
    const c = App.hexToRgb01(hex);

    return `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${Number(alpha || 0)})`;
  };
})(window.PDFStudio);
