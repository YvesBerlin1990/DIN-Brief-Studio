const CACHE_VERSION = "2026-11-09-14";
const APP_CACHE = `din-brief-studio-app-${CACHE_VERSION}`;
const RUNTIME_CACHE = `din-brief-studio-runtime-${CACHE_VERSION}`;
const APP_SHELL = [
  "/",
  "/index.html",
  "/styles.css",
  "/ui-2026.css",
  "/studio.css",
  "/application-shell.css",
  "/writing-workspace.css",
  "/library-view.js",
  "/templates-ui.js",
  "/templates-page.css",
  "/letter-templates.js",
  "/text-tools.css",
  "/recovery.css",
  "/document-extras.css",
  "/document-assets.js",
  "/asset-storage.js",
  "/document-extras.js",
  "/addresses-filing.css",
  "/address-editor.css",
  "/address-tools.js",
  "/address-ui.js",
  "/document-filing.js",
  "/filing-ui.js",
  "/account-sync.css",
  "/cloud-config.js",
  "/cloud-auth.js",
  "/cloud-transport.js",
  "/sync-data.js",
  "/sync-manager.js",
  "/account-ui.js",
  "/pagination.css",
  "/letter-pagination.js",
  "/paginated-preview.js",
  "/template-fields.js",
  "/letter-text.js",
  "/text-fonts.js",
  "/text-editor.js",
  "/spelling.js",
  "/vendor/prosemirror.js",
  "/vendor/spelling-worker.js",
  "/assets/dictionaries/de.aff",
  "/assets/dictionaries/de.dic",
  "/workspace-storage.js",
  "/document-library.js",
  "/pwa-bootstrap.js",
  "/auth-ui.js",
  "/auth-client.js",
  "/app.js",
  "/account-storage.js",
  "/letter-layout.js",
  "/pdf-export.js",
  "/docx-export.js",
  "/manifest.webmanifest",
  "/favicon.svg",
  "/app-icon-192.png",
  "/app-icon-512.png",
  "/assets/fonts/fraunces-600.ttf",
  "/assets/fonts/fraunces-700.ttf",
  "/assets/fonts/source-sans-3-400.ttf",
  "/assets/fonts/source-sans-3-600.ttf",
  "/assets/fonts/source-sans-3-700.ttf",
  "/assets/fonts/source-sans-3-400-italic.ttf",
  "/assets/fonts/source-sans-3-600-italic.ttf",
  "/assets/fonts/source-serif-4-400.ttf",
  "/assets/fonts/source-serif-4-600.ttf",
  "/assets/fonts/source-serif-4-400-italic.ttf",
  "/assets/fonts/source-serif-4-600-italic.ttf",
  "/vendor/pdf-lib-1.17.1.min.js",
  "/vendor/fontkit-1.1.1.umd.min.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("din-brief-studio-") && ![APP_CACHE, RUNTIME_CACHE].includes(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
    return;
  }

  if (url.origin === self.location.origin) {
    if (["script", "style", "worker"].includes(request.destination)) {
      event.respondWith(networkFirstAsset(request));
      return;
    }
    event.respondWith(cacheFirst(request, APP_CACHE));
    return;
  }

});

async function networkFirstPage(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(APP_CACHE);
      await cache.put("/index.html", response.clone());
    }
    return response;
  } catch {
    return (await caches.match("/index.html", { ignoreSearch: true })) || Response.error();
  }
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request, { ignoreSearch: true });
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok || response.type === "opaque") {
    const cache = await caches.open(cacheName);
    await cache.put(request, response.clone());
  }
  return response;
}

async function networkFirstAsset(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(APP_CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return (await caches.match(request)) || (await caches.match(request, { ignoreSearch: true })) || Response.error();
  }
}
