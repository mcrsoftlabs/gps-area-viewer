/* Keeps the app itself available offline. Map tiles are not stored, in line with tile providers' policies. */
// This origin (mcrsoftlabs.github.io) is shared with other apps. Everything here is limited to this app:
// its own cache prefix, its own scope folder, and cache.match on its own cache only (never the global caches.match).
const PREFIX = 'gpsarea-';
// Bump this on every release. Activate deletes older caches of this app, and the page shows "new version" when it changes.
const VERSION = 'web-14';
const CACHE = PREFIX + VERSION;
// Cache name used by earlier releases of this app (gav-web-4 to gav-web-13). Cleaned up once, then never created again.
const LEGACY = 'gav-web-';
// './' is the page itself. index.html is left out on purpose: it would be a second copy of the same page
// and can come back as a redirected response, which browsers refuse to use for a navigation.
const FILES = ['./', 'app.css', 'manifest.webmanifest', 'js/geo.js', 'js/io.js', 'js/sheet.js', 'js/app.js', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'vendor/geographiclib.js', 'vendor/jszip.js', 'vendor/archivo.woff2', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];
// Folder this service worker controls, e.g. '/gps-area-viewer/'. Requests outside it belong to other apps and are ignored.
const SCOPE_PATH = new URL(self.registration.scope).pathname;
self.addEventListener('install', e => e.waitUntil(
  // cache:'reload' skips the browser's HTTP cache, so a new release never precaches stale copies of its own files.
  caches.open(CACHE).then(c => c.addAll(FILES.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())
    .catch(err => { console.error('SW install failed:', err); throw err; })
));
// Deletes only this app's old caches. Caches of other apps on the same origin (for example fueltrack-*) are never touched.
self.addEventListener('activate', e => e.waitUntil(
  caches.keys()
    .then(k => Promise.all(k.filter(n => (n.startsWith(PREFIX) || n.startsWith(LEGACY)) && n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  // Same origin only, and only inside this app's folder.
  if (req.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(SCOPE_PATH)) return;
  // Only the app page (/gps-area-viewer/, /gps-area-viewer/index.html, with or without ?x=1) shares one cache entry, './'.
  // Any other address typed into the bar (icons/icon.svg, manifest.webmanifest) is cached and served as itself.
  const shell = req.mode === 'navigate' && (u.pathname === SCOPE_PATH || u.pathname === SCOPE_PATH + 'index.html');
  const key = shell ? './' : req;
  // Answer from the cache at once, refresh it in the background. no-cache makes the refresh revalidate with the server.
  const fresh = fetch(req, { cache: 'no-cache' }).then(r => {
    // Only a plain 200 is stored: not 404s, errors, partial (206) or redirected responses.
    if (r.status === 200 && !r.redirected) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy))); }
    return r;
  });
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith(caches.open(CACHE).then(c => c.match(key, { ignoreSearch: true })).then(hit => hit || fresh));
});