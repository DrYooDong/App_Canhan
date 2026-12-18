// ==============================================================================
// SERVICE WORKER - MEDWARD PRO (OFFLINE ASSETS CACHING)
// ==============================================================================

const CACHE_NAME = 'medward-pro-cache-v59';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './index.css',
  './manifest.json',
  './css/main.css',
  './css/mobile.css',
  './css/print.css',
  './js/xlsx.full.min.js',
  './js/config.js',
  './js/cls_parser.js',
  './js/supabase_service.js',
  './js/pattern_lock.js',
  './js/auth.js',
  './js/patient_service.js',
  './js/handover_service.js',
  './js/clinical_hub.js',
  './js/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('⚡ Caching core medical app assets...');
      return cache.addAll(ASSETS_TO_CACHE);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            console.log('🧹 Clearing old cache:', key);
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Network-First Strategy: Luôn lấy code mới nhất khi online, chỉ dùng cache khi offline
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  // Không can thiệp các request API hoặc dịch vụ ngoài (Supabase Cloud, CDN...)
  if (!event.request.url.startsWith(self.location.origin)) return;

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(event.request).then((cachedResponse) => {
          if (cachedResponse) return cachedResponse;
          return caches.match('./index.html');
        });
      })
  );
});

