// The project format remains web-15. Only release assets change here.
const VERSION = 'web-18.6';
const SCOPE = self.registration.scope;
const CACHE = 'gpsarea-' + VERSION + '-' + new URL(SCOPE).pathname;
const pages = ['./','tests/index.html'];
const sources = ['app.css','js/survey.js','js/worker.js','js/layers.js','js/table.js','js/release.js','js/geo.js','js/io.js','js/work.js','js/sheet.js','js/app.js','tests/test.js'];
const assets = ['icons/icon-16.png','icons/icon-32.png','vendor/NotoSansMalayalam-Regular.ttf','vendor/NotoSansMalayalam-Bold.ttf','vendor/jsts.js','vendor/sax.js','icons/icon-180.png','manifest.webmanifest','vendor/leaflet/leaflet.js','vendor/leaflet/leaflet.css','vendor/geographiclib.js','vendor/jszip.js','vendor/archivo.woff2','icons/icon.svg','icons/icon-192.png','icons/icon-512.png'];
const path = name => new URL(name,SCOPE).href;
const versioned = name => path(name)+'?v='+VERSION;
const keys = new Set([...pages.map(path),...assets.map(path),...sources.map(versioned)]);
async function install(){
  // Verify all code and both documents before making the new cache active.
  const items=await Promise.all([...pages,...sources,...assets].map(async name=>{
    const key=sources.includes(name)?versioned(name):path(name);
    const url=pages.includes(name)?versioned(name):key;
    const response=await fetch(url,{cache:'no-store'});
    if(response.status!==200 || response.redirected) throw Error('Missing asset '+name);
    if(pages.includes(name)||name.endsWith('.js') && sources.includes(name)){
      const text=await response.clone().text();
      if(!text.includes(VERSION)) throw Error('Stale release file '+name);
    }
    return [key,response];
  }));
  const cache=await caches.open(CACHE);
  await Promise.all(items.map(([key,response])=>cache.put(key,response)));
  await self.skipWaiting();
}
self.addEventListener('install',e=>e.waitUntil(install()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys()){
    if(key===CACHE) continue;
    const legacy=/^(gpsarea-web-|gav-web-)\d+(\.\d+)?$/.test(key);
    if((legacy && await (await caches.open(key)).match(SCOPE)) ||
      (key.startsWith('gpsarea-web-') && key.endsWith('-'+new URL(SCOPE).pathname))) await caches.delete(key);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET') return;
  const u=new URL(e.request.url);
  if(!u.href.startsWith(SCOPE)) return;
  let key=u.href;
  if(e.request.mode==='navigate'){
    u.search='';
    if([SCOPE,path('index.html')].includes(u.href)) key=SCOPE;
    if([path('tests/'),path('tests/index.html')].includes(u.href)) key=path('tests/index.html');
  }
  // Older, still-open v15 pages can request the unversioned scripts.
  if(!u.search && sources.some(n=>path(n)===key)) key+='?v='+VERSION;
  if(u.search==='?v='+VERSION && assets.some(n=>path(n)===key.split('?')[0])) key=key.split('?')[0];
  if(!keys.has(key)) return;
  e.respondWith(caches.open(CACHE).then(c=>c.match(key)).then(hit=>hit||fetch(e.request,{cache:'no-store'})));
});
