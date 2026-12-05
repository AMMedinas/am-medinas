/* Service worker mínimo de Cabina 360 · AM Medinas.
   Solo hace que Android permita instalar el ícono; no guarda nada en caché,
   así siempre se abre la versión más reciente. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
