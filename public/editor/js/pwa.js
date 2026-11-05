/* ==========================================================
   PWA: installazione, uso offline e apertura file dal sistema
   ========================================================== */

(function () {
  const APP_VERSION = "3.23.3";
  const FORCE_UPDATE_STATE_KEY = "pdfStudio.forceUpdateState";
  const LAST_UPDATE_CHECK_KEY = "pdfStudio.lastUpdateCheck";
  let installPrompt = null;

  window.PDFStudio.APP_VERSION = APP_VERSION;

  function syncVersionInfo() {
    const label = document.getElementById("appVersionLabel");
    if (label) label.textContent = APP_VERSION;
  }

  function setForceUpdateUi(options = {}) {
    const button = document.getElementById("reinstallUpdateBtn");
    const status = document.getElementById("forceUpdateStatus");
    if (button) {
      button.disabled = !!options.busy;
      button.textContent = options.busy ? "Reinstallazione…" : "Reinstalla";
    }
    if (status) {
      status.textContent = options.message || "";
      status.classList.toggle("is-error", !!options.error);
    }
  }

  function syncWindowControlsSafeArea() {
    const overlay = navigator.windowControlsOverlay;
    const root = document.documentElement;
    if (!overlay || typeof overlay.getTitlebarAreaRect !== "function") {
      root.style.setProperty("--window-controls-safe-right", "0px");
      document.body?.classList.remove("window-controls-overlay-visible");
      return;
    }

    const titlebarArea = overlay.getTitlebarAreaRect();
    const safeRight = overlay.visible
      ? Math.max(0, Math.ceil(window.innerWidth - titlebarArea.x - titlebarArea.width))
      : 0;

    root.style.setProperty("--window-controls-safe-right", `${safeRight}px`);
    document.body?.classList.toggle("window-controls-overlay-visible", overlay.visible);
  }

  function isStandalone() {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  }

  function updateInstallButton() {
    const button = document.getElementById("pwaInstallBtn");
    if (!button) return;
    button.classList.toggle("hidden", !installPrompt || isStandalone());
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    updateInstallButton();
  });

  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    updateInstallButton();
    window.PDFStudio?.showToast?.("PDF Studio installato", "info");
  });

  async function installApp() {
    if (!installPrompt) return;
    const prompt = installPrompt;
    installPrompt = null;
    updateInstallButton();
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice?.outcome !== "accepted") {
      window.PDFStudio?.showToast?.("Installazione annullata", "info");
    }
  }

  async function checkForAppUpdate() {
    const button = document.getElementById("checkUpdateBtn");
    if (!navigator.onLine) {
      setForceUpdateUi({ message: "Serve una connessione Internet per controllare gli aggiornamenti.", error: true });
      return;
    }
    if (button) { button.disabled = true; button.textContent = "Controllo…"; }
    setForceUpdateUi({ message: "Controllo della versione disponibile…" });
    try {
      const registration = await navigator.serviceWorker?.getRegistration?.();
      await registration?.update?.();
      const checkedAt = new Date().toISOString();
      localStorage.setItem(LAST_UPDATE_CHECK_KEY, checkedAt);
      const waiting = !!registration?.waiting;
      setForceUpdateUi({ message: waiting ? "Aggiornamento disponibile. Reinstalla dall’opzione avanzata." : `PDF Studio è aggiornato · v${APP_VERSION}` });
      window.PDFStudio?.refreshSettingsAppInfo?.();
    } catch (error) {
      console.warn("Controllo aggiornamenti non riuscito", error);
      setForceUpdateUi({ message: "Controllo non riuscito. Riprova.", error: true });
    } finally {
      if (button) { button.disabled = false; button.textContent = "Controlla aggiornamenti"; }
    }
  }

  async function forceAppUpdate() {
    if (!navigator.onLine) {
      setForceUpdateUi({ message: "Serve una connessione Internet.", error: true });
      window.PDFStudio?.showToast?.("Connettiti a Internet per aggiornare PDF Studio", "warning");
      return;
    }

    setForceUpdateUi({ busy: true, message: "Salvataggio e rinnovo dei file dell’app…" });

    try {
      if (window.PDFStudio?.state?.pages?.length) {
        await window.PDFStudio.saveLocalBackup?.({
          silent: true,
          immediate: true,
          reason: "aggiornamento forzato"
        });
      }

      sessionStorage.setItem(FORCE_UPDATE_STATE_KEY, "pending");

      if ("serviceWorker" in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map(registration => registration.unregister()));
      }

      if ("caches" in window) {
        const cacheNames = await caches.keys();
        await Promise.all(
          cacheNames
            .filter(name => name.startsWith("pdf-studio-"))
            .map(name => caches.delete(name))
        );
      }

      const refreshUrl = new URL("./", window.location.href);
      refreshUrl.searchParams.set("force-update", String(Date.now()));
      window.location.replace(refreshUrl.href);
    } catch (error) {
      console.error("Aggiornamento forzato non riuscito", error);
      sessionStorage.removeItem(FORCE_UPDATE_STATE_KEY);
      setForceUpdateUi({ message: "Aggiornamento non riuscito. Riprova.", error: true });
      window.PDFStudio?.showToast?.("Impossibile aggiornare PDF Studio", "error");
    }
  }

  async function completeForcedUpdate() {
    const phase = sessionStorage.getItem(FORCE_UPDATE_STATE_KEY);
    if (!phase) return;

    if (phase === "pending") {
      setForceUpdateUi({ busy: true, message: "Installazione della versione aggiornata…" });
      sessionStorage.setItem(FORCE_UPDATE_STATE_KEY, "reloading");
      await navigator.serviceWorker.ready;
      window.location.replace(new URL("./", window.location.href).href);
      return;
    }

    if (phase === "reloading") {
      sessionStorage.removeItem(FORCE_UPDATE_STATE_KEY);
      setForceUpdateUi({ message: `Aggiornamento completato · v${APP_VERSION}` });
      try {
        const App = await waitForPdfStudio();
        App.showToast?.(`PDF Studio aggiornato alla versione ${APP_VERSION}`, "info");
      } catch {}
    }
  }

  window.PDFStudio.forcePwaUpdate = forceAppUpdate;
  window.PDFStudio.checkForAppUpdate = checkForAppUpdate;

  function waitForPdfStudio() {
    return new Promise((resolve, reject) => {
      const startedAt = Date.now();
      const check = () => {
        if (typeof window.PDFStudio?.handleOpenFiles === "function" && window.PDFStudio?.els?.openPdfInput) {
          resolve(window.PDFStudio);
          return;
        }
        if (Date.now() - startedAt > 15000) {
          reject(new Error("PDF Studio non è pronto"));
          return;
        }
        window.setTimeout(check, 80);
      };
      check();
    });
  }

  async function openLaunchedFiles(fileHandles) {
    if (!fileHandles?.length) return;
    try {
      const files = await Promise.all(fileHandles.map(handle => handle.getFile()));
      const App = await waitForPdfStudio();
      App.setStatus?.(`Apertura ${files.length === 1 ? files[0].name : `${files.length} file`}...`);
      await App.handleOpenFiles(files);
      App.updateDocumentWindowTitle?.();
    } catch (error) {
      console.error("Errore apertura file dalla PWA", error);
      window.PDFStudio?.setStatus?.("Impossibile aprire il PDF richiesto");
      window.PDFStudio?.showToast?.("Impossibile aprire il PDF richiesto", "error");
    }
  }

  if ("launchQueue" in window) {
    window.launchQueue.setConsumer(launchParams => openLaunchedFiles(launchParams.files));
  }

  window.addEventListener("DOMContentLoaded", () => {
    document.getElementById("pwaInstallBtn")?.addEventListener("click", installApp);
    document.getElementById("checkUpdateBtn")?.addEventListener("click", checkForAppUpdate);
    document.getElementById("reinstallUpdateBtn")?.addEventListener("click", forceAppUpdate);
    syncVersionInfo();
    updateInstallButton();
    syncWindowControlsSafeArea();

    navigator.windowControlsOverlay?.addEventListener("geometrychange", syncWindowControlsSafeArea);
    window.addEventListener("resize", syncWindowControlsSafeArea, { passive: true });

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" })
        .then(() => completeForcedUpdate())
        .catch(error => {
          console.warn("Service worker non registrato", error);
          if (sessionStorage.getItem(FORCE_UPDATE_STATE_KEY)) {
            sessionStorage.removeItem(FORCE_UPDATE_STATE_KEY);
            setForceUpdateUi({ message: "Aggiornamento non riuscito. Riprova.", error: true });
          }
        });
    }
  });
})();
