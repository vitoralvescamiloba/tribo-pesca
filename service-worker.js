// Service worker: deixa o app abrir sem internet (as capturas ficam na fila offline).
// Nunca guarda respostas do Supabase (dados e fotos privadas) nem do clima.
const CACHE = 'tribo-pesca-v10';
const SHELL = ['./', './index.html', './styles.css', './config.js', './app.js', './api.js', './ui.js', './offline.js', './celebrate.js', './astro.js', './stats.js', './export.js', './card.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './favicon.png'];
const CDN = ['cdn.jsdelivr.net', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if (!same && !CDN.includes(url.hostname)) return; // Supabase, clima e mapas: sempre pela rede
  // Rede primeiro (pega atualizações); se falhar, usa a cópia guardada.
  e.respondWith(
    (same ? fetch(req.url, { cache: 'no-cache' }) : fetch(req)).then((res) => { // no-cache: sempre confere com o servidor, sem esperar o cache HTTP de 10 min do GitHub
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: same }).then((r) => r || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())))
  );
});
