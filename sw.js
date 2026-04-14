// ============================================================
// SERVICE WORKER — sw.js
// Permite funcionalidad offline y caché de assets para la PWA
// ============================================================

const NOMBRE_CACHE    = 'kanban-planner-v1';
const ARCHIVOS_CACHE  = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json',
  'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@300;400;500;600&display=swap',
  'https://cdn.jsdelivr.net/npm/sortablejs@1.15.2/Sortable.min.js',
];

// Instalación: pre-cachear todos los assets estáticos
self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches.open(NOMBRE_CACHE).then((cache) => {
      return cache.addAll(ARCHIVOS_CACHE);
    })
  );
  self.skipWaiting();
});

// Activación: limpiar caches antiguas
self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys().then((nombresCache) => {
      return Promise.all(
        nombresCache
          .filter(nombre => nombre !== NOMBRE_CACHE)
          .map(nombre => caches.delete(nombre))
      );
    })
  );
  self.clients.claim();
});

// Fetch: estrategia "Network first, Cache fallback"
// Para el API de GAS: solo red (no cachear datos dinámicos)
// Para assets estáticos: caché primero
self.addEventListener('fetch', (evento) => {
  const url = new URL(evento.request.url);

  // Las peticiones al GAS no se cachean (datos dinámicos)
  if (url.hostname.includes('script.google.com')) {
    evento.respondWith(fetch(evento.request).catch(() => {
      return new Response(
        JSON.stringify({ error: 'Sin conexión al servidor' }),
        { headers: { 'Content-Type': 'application/json' } }
      );
    }));
    return;
  }

  // Assets estáticos: Cache first, Network fallback
  evento.respondWith(
    caches.match(evento.request).then((respuestaCacheada) => {
      return respuestaCacheada || fetch(evento.request).then((respuestaRed) => {
        // Guardar en caché solo respuestas válidas
        if (respuestaRed && respuestaRed.status === 200 && respuestaRed.type === 'basic') {
          const copiaRespuesta = respuestaRed.clone();
          caches.open(NOMBRE_CACHE).then(cache => cache.put(evento.request, copiaRespuesta));
        }
        return respuestaRed;
      }).catch(() => {
        // Fallback para páginas HTML
        if (evento.request.headers.get('accept')?.includes('text/html')) {
          return caches.match('./index.html');
        }
      });
    })
  );
});
