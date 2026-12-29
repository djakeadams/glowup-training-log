// Minimal offline cache so the app opens in the gym with no signal. Bump CACHE to force an update.
const CACHE = "gu-training-v3";
const FILES = ["./", "./index.html", "./app.js", "./manifest.webmanifest", "./data/program_v3.json", "./data/program_v4.json", "./icon.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => { e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request))); });
