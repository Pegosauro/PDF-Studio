/* ==========================================================
   ui/00_status.js
   Stato testuale interfaccia
   ========================================================== */

(function (App) {
  App.setStatus = function setStatus(text) {
    if (App.els.status.textContent === text) return;
    App.els.status.textContent = text;
  };

  App.setLiveStatusSoon = function setLiveStatusSoon(text, delay = 180) {
    clearTimeout(App.state.liveStatusTimer);
    App.state.liveStatusTimer = setTimeout(() => {
      App.setStatus(text);
    }, delay);
  };
})(window.PDFStudio);
