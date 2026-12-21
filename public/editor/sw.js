const CACHE_NAME = "pdf-studio-3.31.1-pwa-81";
const APP_SHELL = [
  "./",
  "./style.css", "./comments.css", "./js/annotations/22_comment_layout.js",
  "./manifest.webmanifest",
  "./icons/app-icon.svg",
  "./icons/app-icon-192.png",
  "./icons/app-icon-512.png",
  "./icons/app-icon-maskable-512.png",
  "./icons/tools/rotate-counterclockwise.svg",
  "./icons/tools/rotate-clockwise.svg",
  "./vendor/pdf.min.js",
  "./vendor/pdf.worker.min.js",
  "./vendor/pdf-lib.min.js",
  "./js/pdf/07a_pdf_native_objects_worker.js",
  "./js/pdf/07_pdf_native_objects_engine.js",
  "./vendor/fontkit.umd.min.js",
  "./vendor/jszip.min.js",
  "./fonts/xavier-mono-regular.ttf",
  "./fonts/handy-regular.ttf"
];

async function precacheApp() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(APP_SHELL.map(url => new Request(url, { cache: "reload" })));

  const indexResponse = await fetch("./", { cache: "no-store" });
  const indexHtml = await indexResponse.text();
  const baseUrl = new URL("./", self.location.href);
  const referencedAssets = [...indexHtml.matchAll(/\b(?:src|href)="([^"]+)"/g)]
    .map(match => new URL(match[1], baseUrl))
    .filter(url => url.origin === self.location.origin)
    .map(url => url.href);

  await cache.addAll(
    [...new Set(referencedAssets)].map(url => new Request(url, { cache: "reload" }))
  );
  await self.skipWaiting();
}

self.addEventListener("install", event => {
  event.waitUntil(precacheApp());
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME && key.startsWith("pdf-studio-")).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request, url));
    return;
  }

  event.respondWith(handleAsset(request, url));
});

async function handleNavigation(request, url) {
  const cache = await caches.open(CACHE_NAME);
  const canonicalUrl = new URL("./", self.location.href);
  const isLegacyStartUrl = url.pathname.endsWith("/editor/index.html");

  try {
    const response = await fetch(isLegacyStartUrl ? canonicalUrl.href : request, url.searchParams.has("app-reload") ? { cache: "reload" } : undefined);
    if (response.ok && !response.redirected) {
      await cache.put(canonicalUrl.href, response.clone());
    }
    return response;
  } catch (error) {
    const fallback = await cache.match(canonicalUrl.href) || await cache.match("./");
    if (fallback) return fallback;
    throw error;
  }
}

async function handleAsset(request, url) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok && !response.redirected) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    throw new Error(`Risorsa offline non disponibile: ${url.pathname}`, { cause: error });
  }
}
