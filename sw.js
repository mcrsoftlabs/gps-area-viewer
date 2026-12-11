/* Keeps the app itself available offline. Map tiles are not stored, in line with tile providers' policies. */
// Bump this on every release. Activate deletes older gav-web-* caches, and the page shows "new version" when it changes.
const CACHE = 'gav-web-11';
// './' is the page itself. index.html is left out on purpose: it would be a second copy of the same page
// and can come back as a redirected response, which browsers refuse to use for a navigation.
const FILES = ['./', 'app.css', 'manifest.webmanifest', 'js/geo.js', 'js/io.js', 'js/sheet.js', 'js/app.js', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'vendor/geographiclib.js', 'vendor/jszip.js', 'vendor/archivo.woff2', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];
// Folder the app lives in, e.g. '/' or '/gav/'. Only navigations to this folder or its index.html are the app page.
const ROOT = new URL('./', location).pathname;
self.addEventListener('install', e => e.waitUntil(
  // cache:'reload' skips the browser's HTTP cache, so a new release never precaches stale copies of its own files.
  caches.open(CACHE).then(c => c.addAll(FILES.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())
    .catch(err => { console.error('SW install failed:', err); throw err; })
));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('gav-web-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin) return;
  // Only the app page (/, /index.html, /?x=1) shares one cache entry, './'.
  // Any other address typed into the bar (/icons/icon.svg, /manifest.webmanifest) is cached and served as itself.
  const shell = req.mode === 'navigate' && (u.pathname === ROOT || u.pathname === ROOT + 'index.html');
  const key = shell ? './' : req;
  // Answer from the cache at once, refresh it in the background. no-cache makes the refresh revalidate with the server.
  const fresh = fetch(req, { cache: 'no-cache' }).then(r => {
    // Only a plain 200 is stored: not 404s, errors, partial (206) or redirected responses.
    if (r.status === 200 && !r.redirected) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy))); }
    return r;
  });
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith(caches.match(key, { ignoreSearch: true }).then(hit => hit || fresh));
});