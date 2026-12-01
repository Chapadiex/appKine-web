/*
 * Service worker de AKINE (portal del paciente, 30/11/2026).
 *
 * Mínimo a propósito: existe para que la app sea instalable y para mostrar una página clara sin
 * conexión. NO guarda en caché nada de /api (son datos de salud) ni el bundle de la app: los
 * archivos con hash ya los cachea el navegador por HTTP, y así una versión nueva nunca queda
 * tapada por una vieja.
 */
const CACHE = 'akine-sin-conexion-v1';
const SIN_CONEXION = '/sin-conexion.html';

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll([SIN_CONEXION, '/sin-conexion.css']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((claves) => Promise.all(claves.filter((c) => c !== CACHE).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (evento) => {
  const pedido = evento.request;
  // Solo las navegaciones (abrir una pantalla). Todo lo demás, incluida la API, va directo a la red.
  if (pedido.mode !== 'navigate') {
    return;
  }
  evento.respondWith(fetch(pedido).catch(() => caches.match(SIN_CONEXION)));
});
