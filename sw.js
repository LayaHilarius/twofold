// Offline support: caches the app shell and the Firebase SDK.
// Your data is NOT cached here — Firestore keeps its own (encrypted) offline copy.
// Bump VERSION whenever you deploy changes so phones pick up the new files.
const VERSION = 'twofold-v27';
const SHELL = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/app.js', './js/crypto.js', './js/store.js', './js/config.js', './js/faceid.js', './js/ocr.js', './js/ocr-parse.js',
  './icons/icon-192.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // Firebase SDK files are versioned in the URL, so cache-first is safe.
  if (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return res;
    })));
    return;
  }

  if (url.origin !== self.location.origin) return; // never touch Firestore/Auth traffic

  // App shell: network first (so updates arrive), fall back to cache when offline.
  // cache: 'no-cache' asks the server every time, so a new version shows up on the next open
  // instead of up to 10 minutes later (GitHub Pages lets browsers keep files for 10 min).
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then((hit) => hit || caches.match('./index.html')))
  );
});
