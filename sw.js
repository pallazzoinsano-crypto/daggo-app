const CACHE = 'daggo-app-v100';
const APP_SHELL = [
  '/pdv.html', '/pdv.css', '/pdv.js', '/pwa-update.js',
  '/ia.css', '/ia.js', '/assets/daggo-ia.svg',
  '/erp.html', '/erp.css', '/erp.js', '/brasil-mapa.js',
  '/entregador.html', '/entregador.css', '/entregador.js',
  '/vendor/leaflet/leaflet.js', '/vendor/leaflet/leaflet.css',
  '/vendor/leaflet/images/layers.png', '/vendor/leaflet/images/layers-2x.png',
  '/vendor/leaflet/images/marker-icon.png', '/vendor/leaflet/images/marker-icon-2x.png',
  '/vendor/leaflet/images/marker-shadow.png',
  '/icon.svg',
  '/assets/material-icons-outlined.woff2',
  '/manifest.webmanifest',
  '/manifest-pdv.webmanifest', '/manifest-erp.webmanifest', '/manifest-entregador.webmanifest',
  '/icons/daggo-orange-192.png', '/icons/daggo-orange-512.png',
  '/icons/daggo-orange-maskable-512.png', '/icons/daggo-orange-apple-180.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Um arquivo opcional ausente não pode impedir a instalação inteira do PWA.
    await Promise.allSettled(APP_SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' }))));
    await self.skipWaiting();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;

  // Dados da API não entram no cache do service worker.
  // PDV e Entregador guardam seus dados offline no armazenamento do próprio app.
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(event.request, { cache: 'no-cache' });
      if (response && response.ok && url.origin === self.location.origin) {
        const cache = await caches.open(CACHE);
        await cache.put(event.request, response.clone()).catch(() => {});
      }
      return response;
    } catch {
      const cached = await caches.match(event.request, { ignoreSearch: true });
      if (cached) return cached;
      if (event.request.mode === 'navigate') {
        return caches.match(url.pathname, { ignoreSearch: true });
      }
      throw new Error('Offline e arquivo não encontrado no cache.');
    }
  })());
});
