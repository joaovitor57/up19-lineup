/**
 * Service Worker do Universo Paralello #19 Planner.
 * Garante funcionamento 100% offline na Praia de Pratigi após o primeiro acesso.
 * Sempre que atualizar o lineup ou o código, incremente CACHE_VERSION.
 */
const CACHE_VERSION = "up19-cache-v1.5.13";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/styles.css",
  "./js/state.js",
  "./js/share-card.js",
  "./js/timeline.js",
  "./js/itinerary-gen.js",
  "./js/app.js",
  "./data/lineup.json",
  "./data/local-preview-fallback.js",
  "./assets/favicon.svg",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/apple-touch-icon.png",
  "./assets/og-cover.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      return cache.addAll(APP_SHELL);
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (k) { return k !== CACHE_VERSION; })
          .map(function (k) { return caches.delete(k); })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Stale-While-Revalidate para data/lineup.json (atualiza em segundo plano quando houver sinal)
  if (url.pathname.endsWith("/data/lineup.json")) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(function (cache) {
        return cache.match(event.request).then(function (cached) {
          const networkPromise = fetch(event.request)
            .then(function (response) {
              if (response && response.status === 200) {
                cache.put(event.request, response.clone());
              }
              return response;
            })
            .catch(function () { return cached; });
          return cached || networkPromise;
        });
      })
    );
    return;
  }

  // Cache-First para o restante do App Shell
  event.respondWith(
    caches.match(event.request).then(function (cached) {
      if (cached) return cached;
      return fetch(event.request).then(function (response) {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then(function (cache) {
            cache.put(event.request, copy);
          });
        }
        return response;
      });
    })
  );
});
