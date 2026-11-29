/* GROUPE DISCIPLINE : service worker (installation sur l'écran d'accueil + notifications) */
const VERSION = "gd-1";
const COQUILLE = ["./", "./index.html", "./style.css", "./app.js", "./config.js", "./manifest.webmanifest", "./icone-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(COQUILLE)).catch(() => null));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((cles) => Promise.all(cles.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Réseau d'abord (toujours la dernière version), la copie seulement si pas de connexion.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((rep) => {
        const copie = rep.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copie)).catch(() => null);
        return rep;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("./index.html"))),
  );
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { titre: "Groupe Discipline", corps: e.data ? e.data.text() : "" }; }
  const urgent = d.tag === "verif" || d.tag === "rappel-reveil";
  e.waitUntil(
    self.registration.showNotification(d.titre || "Groupe Discipline", {
      body: d.corps || "",
      tag: d.tag || undefined,
      renotify: !!d.tag,
      requireInteraction: urgent,
      vibrate: urgent ? [300, 120, 300, 120, 300] : [150],
      icon: "icone-192.png",
      badge: "icone-192.png",
      data: { url: d.url || "./" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const cible = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((fenetres) => {
      for (const f of fenetres) {
        if ("focus" in f) {
          f.postMessage({ type: "aller", url: cible });
          return f.focus();
        }
      }
      return self.clients.openWindow(cible);
    }),
  );
});
