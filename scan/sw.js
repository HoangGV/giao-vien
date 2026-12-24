// Offline support. The app is stored on the first visit; the big optional readers are stored when first used.
const V = 'scanner-b0e3fdb048';
const BIG = 'scanner-readers-1';
const SHELL = ['./', 'style.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/logo.svg',
  'fonts/be-vietnam-pro-vietnamese-500-normal.woff2', 'fonts/be-vietnam-pro-vietnamese-800-normal.woff2', 'fonts/figtree-latin-ext-wght-normal.woff2', 'fonts/figtree-latin-wght-normal.woff2', 'fonts/fraunces-latin-ext-wght-normal.woff2', 'fonts/fraunces-latin-wght-normal.woff2', 'fonts/fraunces-vietnamese-wght-normal.woff2',
  'core/detect.js', 'core/filters.js', 'core/geometry.js', 'core/kind.js', 'core/locate.js', 'core/marks.js', 'core/sharp.js', 'core/warp.js',
  'js/app.js', 'js/camera.js', 'js/crop.js', 'js/db.js', 'js/decode.js', 'js/export.worker.js', 'js/markup.js', 'js/ocr.js', 'js/store.js', 'js/terms.js', 'js/ui.js', 'js/worker.js'];
// The corner model is part of the app, but a slow line must not hold up the first visit.
const CORE = ['vendor/ort/ort.wasm.min.mjs', 'vendor/ort/ort-wasm-simd-threaded.mjs', 'vendor/ort/ort-wasm-simd-threaded.wasm', 'vendor/model/page-corners.onnx'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('scanner-') && k !== V && k !== BIG).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  const big = u.pathname.includes('/vendor/');
  e.respondWith((async () => {
    const c = await caches.open(big ? BIG : V), root = new URL(self.registration.scope).pathname,
      key = [root, root + 'index.html'].includes(u.pathname) ? './' : e.request;
    const hit = await c.match(key, { ignoreSearch: true });
    if (hit) return hit;
    const r = await fetch(e.request);
    if (r.ok && r.status === 200 && !r.redirected) c.put(key, r.clone()).catch(() => {});
    return r;
  })());
});
self.addEventListener('message', e => { if (e.data === 'stock') e.waitUntil((async () => { const c = await caches.open(BIG); for (const u of CORE) if (!await c.match(u)) await c.add(u).catch(() => {}); })()); });
