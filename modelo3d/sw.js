/* Modelo 3D con Dron: guarda la app para usarla sin internet. Con internet siempre abre la versión más nueva. */
const C='modelo3d-v1',A=['./','app.webmanifest','icono-192.png','icono-512.png','app.js','splat.js','visor/jspdf.js','visor/visor.js','visor/vista.html'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(A)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('modelo3d-')&&x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||!u.pathname.includes('/modelo3d/'))return;
e.respondWith(fetch(e.request).then(r=>{if(r.ok&&r.status===200){const k=r.clone();caches.open(C).then(c=>c.put(e.request,k))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('./'))))});
