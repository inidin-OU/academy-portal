/*
 * Academy service worker (HLD §11, offline-first PWA; what it keeps: ADR 0292).
 *  - Build assets (/_next/static, content-hashed): cache first. They hold nothing personal.
 *  - Pages, RSC payloads and API reads: from the network. A copy is kept only of what the person
 *    saved for offline use ("Save for offline" puts it into the cache, lib/offline.ts); such a
 *    copy is refreshed when the page reads it again and served when there is no connection.
 *    Nothing else of the person's lands on the device, and signing out empties the caches.
 *  - Writes are never cached; the page queues them in IndexedDB instead.
 *  - Media (signed, expiring HLS URLs) and the realtime socket pass through.
 */
const VERSION = "v2";
const PAGES = `academy-pages-${VERSION}`;
const STATIC = `academy-static-${VERSION}`;
const API = `academy-api-${VERSION}`;
// The interface language the page last told us, for the offline page; signing out empties it with the rest.
const PREFS = `academy-prefs-${VERSION}`;
const API_ORIGIN = new URL(self.location.href).searchParams.get("api") || "http://localhost:4000";

self.addEventListener("install", () => self.skipWaiting());

// Version 1 kept every API answer it saw: those caches go (ADR 0292); courses saved then are saved again.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("academy-") && ![PAGES, STATIC, API, PREFS].includes(name)) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

/**
 * From the network; the saved copy (if the person saved this for offline use) is refreshed with a
 * good answer and served when the network fails. Nothing new goes into the cache here.
 */
async function savedOnly(request, cacheName) {
  const cache = await caches.open(cacheName);
  // Vary headers (RSC state, Origin) differ between the saving and the reading request; the URL is what matters.
  const saved = () => cache.match(request, { ignoreVary: true });
  try {
    const response = await fetch(request);
    if (response.ok && (await saved())) await cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = await saved();
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

/**
 * The offline page in each interface language: the texts of `learn.offlinePage` in the message
 * catalogs (lib/sw.test.ts keeps them equal). A worker can't read those, so they are copied here.
 */
const OFFLINE_TEXTS = {
  en: { heading: "You're offline", text: "This page hasn't been saved for offline use. Courses you saved are still available from your home page.", home: "Go to your home page" },
  de: { heading: "Sie sind offline", text: "Diese Seite ist nicht für die Offline-Nutzung gespeichert. Ihre gespeicherten Kurse finden Sie weiterhin auf Ihrer Startseite.", home: "Zur Startseite" },
  fr: { heading: "Vous êtes hors ligne", text: "Cette page n'a pas été enregistrée pour une utilisation hors ligne. Les formations que vous avez enregistrées restent accessibles depuis votre page d'accueil.", home: "Aller à votre page d'accueil" },
  es: { heading: "Se encuentra sin conexión", text: "Esta página no se ha guardado para su uso sin conexión. Los cursos que ha guardado siguen estando disponibles desde su página de inicio.", home: "Ir a la página de inicio" },
  it: { heading: "È offline", text: "Questa pagina non è stata salvata per l’utilizzo offline. I corsi che ha salvato sono comunque disponibili dalla Sua pagina iniziale.", home: "Vai alla Sua pagina iniziale" },
  et: { heading: "Teil ei ole võrguühendust", text: "Seda lehte ei ole võrguühenduseta kasutamiseks salvestatud. Salvestatud kursused on endiselt saadaval Teie avalehel.", home: "Minge oma avalehele" },
};

const known = (locale) => Object.prototype.hasOwnProperty.call(OFFLINE_TEXTS, locale);
const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The language the page last told us, else the browser's preferred one, else English. */
async function offlineLocale(request) {
  try {
    const told = await (await caches.open(PREFS)).match("/locale");
    const locale = told && (await told.text());
    if (locale && known(locale)) return locale;
  } catch {}
  for (const part of (request.headers.get("accept-language") || "").split(",")) {
    const base = part.trim().split(/[-;]/)[0].toLowerCase();
    if (known(base)) return base;
  }
  return "en";
}

async function offlinePage(request) {
  const locale = await offlineLocale(request);
  const t = OFFLINE_TEXTS[locale];
  const html = `<!doctype html><html lang="${locale}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(t.heading)}</title>
<body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#334155">
<h1 style="font-size:1.25rem">${escapeHtml(t.heading)}</h1><p>${escapeHtml(t.text)}</p><p><a href="/home">${escapeHtml(t.home)}</a></p></body></html>`;
  return new Response(html, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
}

// The page tells us its interface language (components/offline-sync.tsx); only the languages above are kept.
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "locale" || typeof data.locale !== "string" || !known(data.locale)) return;
  const keep = caches.open(PREFS).then((cache) => cache.put("/locale", new Response(data.locale)));
  if (event.waitUntil) event.waitUntil(keep);
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.origin === API_ORIGIN) {
    if (!url.pathname.startsWith("/v1/") || url.pathname.startsWith("/v1/media/") || url.pathname === "/v1/realtime") return;
    // Original video files (for the editor) can be gigabytes: never into the cache.
    if (/^\/v1\/videos\/[^/]+\/source$/.test(url.pathname)) return;
    event.respondWith(savedOnly(request, API));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // The video editor is an app of its own with its own headers: leave it to the network.
  if (url.pathname === "/editor" || url.pathname.startsWith("/editor/")) return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (url.pathname.startsWith("/_next/") || url.pathname === "/sw.js") return;
  if (request.mode === "navigate") {
    event.respondWith(
      savedOnly(request, PAGES).catch(() => offlinePage(request)),
    );
    return;
  }
  // Client-side navigations fetch RSC payloads; a miss makes the router fall back to a full page load.
  if (request.headers.get("rsc") === "1" || url.searchParams.has("_rsc")) {
    event.respondWith(savedOnly(request, PAGES));
    return;
  }
  // Prefetched page HTML (Save for offline) arrives as a plain fetch.
  if (request.headers.get("accept")?.includes("text/html") || request.destination === "") {
    event.respondWith(savedOnly(request, PAGES));
  }
});
