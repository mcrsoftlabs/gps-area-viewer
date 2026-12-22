window.gavStartup=(async function () {
  'use strict';
  if(window.gavReady!=='web-18.2'){
    const notice=document.createElement('p');
    notice.style.cssText='position:fixed;inset:0;z-index:5000;padding:8%;background:white;color:#12392e';
    notice.textContent='Outdated page. Reload with Ctrl + Shift + R to open Web v18.2.';
    document.body.append(notice);
    if('serviceWorker' in navigator && location.protocol!=='file:')
      navigator.serviceWorker.register(new URL('../sw.js',document.currentScript.src).href,{updateViaCache:'none'}).catch(console.warn);
    return;
  }
  const G = window.Geo, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
  const icon = id => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#i-' + id); s.setAttribute('aria-hidden', 'true'); s.append(u); return s; };
  const small = matchMedia('(max-width:820px) and (min-height:481px),(max-width:559px)');
  const local = location.protocol === 'file:';
  /* ---------- State ---------- */
  const S = { tracks: [], points: [], title: '', view: null, set: { method: 'geodesic', ua: 'ha', ud: 'km', tol: 20, validate: true, merge: false, close: false, names: true, labels:false,grid:false, layer: 'sat', tab: 'tracks' } };
  const timeline=Work.history(),past=timeline.past; let seq = 1, openRow = null, saveFailed = false;
  // pen: the drawing or vertex edit in progress (autosaved). picked: ids of ticked points, in tick order (never saved).
  let pen = null; const picked = new Set();
  /* Anything read back from localStorage is untrusted: rebuild it field by field. */
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const okPt = p => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
  const okRing = r => Array.isArray(r) && r.length >= 3 && r.every(okPt);
  const goodView = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) && Math.abs(v[0]) <= 90 && v[2] >= 0 && v[2] <= 21;
  function sane(o) {
    const s = o.set && typeof o.set === 'object' ? o.set : {}, set = { ...S.set };
    if (own(G.METHODS, s.method)) set.method = s.method;
    if (own(G.AREA, s.ua)) set.ua = s.ua;
    if (own(G.DIST, s.ud)) set.ud = s.ud;
    if (Number.isFinite(s.tol) && s.tol > 0 && s.tol <= 5000) set.tol = s.tol;
    for (const k of ['merge', 'close', 'names', 'labels', 'grid']) if (typeof s[k] === 'boolean') set[k] = s[k];
    if(o.version!=='web-15') set.merge=false;
    if (typeof s.layer === 'string') set.layer = s.layer; // checked against LAYERS below
    if (typeof s.tab === 'string') set.tab = s.tab;       // checked against TABS below
    const tracks = (Array.isArray(o.tracks) ? o.tracks : [])
      .filter(t => t && typeof t === 'object' && Array.isArray(t.pts) && t.pts.length >= 2 && t.pts.every(okPt))
      .map(t => ({ ...t, id: seq++, name: String(t.name || 'Track'), src: typeof t.src === 'string' ? t.src : '', on: t.on !== false, held: typeof t.held === 'string' && t.held ? t.held : null, closed: t.closed === true, holes: (Array.isArray(t.holes) ? t.holes : []).filter(okRing) }));
    const points = (Array.isArray(o.points) ? o.points : [])
      .filter(w => w && typeof w === 'object' && okPt(w.p))
      .map(w => ({ ...w, id: seq++, name: String(w.name || 'Point'), p: w.p }));
    return { tracks, points, set, project:typeof o.project==="string"?o.project:"", view: goodView(o.view) ? o.view : null, title: typeof o.title === 'string' ? o.title : '' };
  }
  let store,loadError='';
  $('#recover').onclick=()=>{
    const stored=database?.data?JSON.stringify(database.data):localStorage.getItem('gav-work');
    if(!stored) return;
    const a=el('a',{href:URL.createObjectURL(new Blob([stored],{type:'application/json'})),download:'GPS-previous-save.json'});
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  };
  let database,legacyRaw,restored,legacy=false;
  try {
    try{database=await Work.connect();}catch(e){console.warn('IndexedDB unavailable',e);}
    if(database){
      store=database;
      restored=database.data?Work.parse(database.data):Work.parse(legacyRaw=localStorage.getItem('gav-work'));
      legacy=!!restored&&!database.data;
    }else{
      store=Work.open(localStorage);restored=store.data;
    }
    if(restored)Object.assign(S,sane(restored));
  }catch(e){
    store=null;
    loadError='Cannot safely restore saved work. '+e.message;
    try{$('#recover').hidden=!database?.data&&!localStorage.getItem('gav-work');}catch{}
  }
  try { const v = JSON.parse(localStorage.getItem('gav-view') || 'null'); if (goodView(v)) S.view = v; } catch {}
  let timer,dirty=false,serial=0,pending=0;
  const save=()=>{
    if(!window.gavStarted&&store&&!legacy){
      $('#saveState').textContent=!database?'Local fallback':restored?'Saved locally':'Local storage';
      return;
    }
    dirty=true;serial++;
    $('#saveState').textContent='Saving…';
    clearTimeout(timer);timer=setTimeout(saveNow,220);
  };
  let vt; const saveView = () => { clearTimeout(vt); vt = setTimeout(writeView, 300); };
  function writeView(){try{if(S.view)localStorage.setItem('gav-view',JSON.stringify(S.view));}catch{}}
  function snapshot(){
    const drawing=pen && (pen.mode==='edit'?pen.log.length:pen.pts.length)?
      {mode:pen.mode,index:S.tracks.indexOf(pen.original),pts:pen.pts.slice(),log:pen.log.slice()}:null;
    return {...S,set:{...S.set},version:'web-15',drawing};
  }
  async function saveNow(){
    if(!dirty)return;
    const ticket=serial;
    clearTimeout(timer);dirty=false;pending++;
    try{
      if(!store)throw Error(loadError);
      await store.save(snapshot());
      if(legacy){
        try{if(localStorage.getItem('gav-work')===legacyRaw)localStorage.removeItem('gav-work');}catch{}
        legacy=false;
      }
      if(ticket!==serial)return;
      saveFailed=false;$('#unsaved').hidden=true;
      $('#saveState').textContent=database?'Saved locally':'Local fallback';
    }catch(e){
      saveFailed=true;$('#unsaved').hidden=false;
      $('#saveState').textContent='Unsaved';
      $('#saveReason').textContent=(e.name==='QuotaExceededError'?'Storage full':e.message)+'. Previous save retained. Download a backup.';
    }finally{pending--;}
  }
  $('#backup').onclick=()=>{
    const file=new Blob([Work.encode(S)],{type:'application/json'});
    const a=el('a',{href:URL.createObjectURL(file),download:'GPS-Area-Viewer.web18.json'});
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  };
  $('#projectSave').onclick=$('#backup').onclick;
  addEventListener('beforeunload',e=>{
    if(dirty||pending||saveFailed){saveNow();e.preventDefault();e.returnValue=true;}
  });
  const flush=()=>{writeView();saveNow();};
  addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flush();});
  const current=()=>({tracks:S.tracks,points:S.points,title:S.title,project:S.project});
  function snap(){timeline.push(current());$('#redo').disabled=true;}
  function undo(redo=false){
    if(pen)return redo?penRedo():penUndo();
    const p=timeline.step(current(),redo);
    if(p){Object.assign(S,p);render();toast(redo?'Redone':'Undone');}
  }
  function buttons(){
    $('#undo').disabled=pen?!(pen.mode==='edit'?pen.log.length:pen.pts.length):!past.length;
    $('#redo').disabled=!(pen?pen.future:timeline.future).length;
    $('#mapName').textContent=S.project||S.title||'Working map';
    $('#mapName').title=$('#mapName').textContent;
  }
  let tt; function toast(msg, canUndo) {
    const t = $('#toast'); t.firstElementChild.textContent = msg; t.lastElementChild.hidden = !canUndo; t.classList.add('on');
    const lv = $('#live'); if (lv) { lv.textContent = ''; setTimeout(() => { lv.textContent = msg; }, 60); }
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), canUndo || msg.length > 60 ? 7000 : 3500);
  }
  $('#toast button').onclick = () => { undo(); };
  /* ---------- Measuring ---------- */
  const cache=new WeakMap(), issues=new WeakMap();
  function issue(t){
    if(!issues.has(t)) issues.set(t,G.validatePolygon(t.pts,t.holes));
    return issues.get(t);
  }
  const wants=t=>S.set.close && !t.closed && !t.held && t.pts.length>2;
  const virtual=t=>wants(t) && !issue(t), shut=t=>t.closed || virtual(t);
  function m(t) {
    const k = S.set.method + shut(t); let c = cache.get(t); if (!c) cache.set(t, c = {});
    return c[k] || (c[k] = G.measureTrack(t, shut(t), S.set.method));
  }
  const fmt = (v, [, u, k]) => { v /= k; const d = /^(m|m\u00B2|ft|ft\u00B2|cents)$/.test(u) ? (v < 1000 ? 1 : 0) : u === 'km\u00B2' ? 4 : 3; return v.toLocaleString('en-IN', { minimumFractionDigits: v ? Math.min(d, v >= 1000 ? 2 : d) : 0, maximumFractionDigits: v >= 1000 ? Math.min(d, 2) : d }); };
  const fa = v => `${fmt(v, G.AREA[S.set.ua])} ${G.AREA[S.set.ua][1]}`, fd = v => `${fmt(v, G.DIST[S.set.ud])} ${G.DIST[S.set.ud][1]}`;
  const plural = (n, s, p) => `${n} ${n === 1 ? s : p || s + 's'}`;
  function totals() {
    const on = S.tracks.filter(t => t.on), b = on.filter(shut), o = on.filter(t => !shut(t)), sum = (l, k) => l.reduce((a, t) => a + m(t)[k], 0);
    const gross=sum(b,'area'), perim=sum(b,'len'), open=sum(o,'len');
    let stats={gross,net:gross,overlap:0,excess:0}, error='';
    if(b.length>1){
      try {
        if(!lastStats || lastStats.method!==S.set.method || lastStats.b.length!==b.length || b.some((t,i)=>t!==lastStats.b[i]))
          lastStats={b,method:S.set.method,stats:G.coverage(b,S.set.method)};
        if(lastStats.error)throw Error(lastStats.error);
        stats=lastStats.stats;
      } catch(e){error=e.message;}
    }
    return {on,b,o,area:stats.net,perim,open,...stats,error};
  }
  let lastStats;
  /* ---------- Map ---------- */
  const esri = n => `https://server.arcgisonline.com/ArcGIS/rest/services/${n}/MapServer/tile/{z}/{y}/{x}`;
  const osmLink = '\u00A9 <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
  const LAYERS = {
    sat: { url: esri('World_Imagery'), max: 18, credit: 'Imagery: Esri, Maxar, Earthstar Geographics', html: 'Imagery: Esri, Maxar, Earthstar Geographics' },
    osm: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, credit: '\u00A9 OpenStreetMap contributors', html: osmLink, dim: 1 },
    topo: { url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', sub: 'abc', max: 17, credit: '\u00A9 OpenStreetMap contributors, SRTM. Style \u00A9 OpenTopoMap (CC-BY-SA)', html: osmLink + ', SRTM. Style \u00A9 <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)', dim: 1 }
  };
  // OpenStreetMap refuses tiles to pages opened straight from disk, which send no referrer.
  if (local) {
    $('[data-layer="osm"]').textContent='Esri Streets';
    LAYERS.osm = { url: esri('World_Street_Map'), max: 18, credit: 'Map: Esri and contributors', html: 'Map: Esri and contributors', dim: 1 };
    LAYERS.topo = { url: esri('World_Topo_Map'), max: 18, credit: 'Map: Esri and contributors', html: 'Map: Esri and contributors', dim: 1 };
  }
  if (!own(LAYERS, S.set.layer)) S.set.layer = 'sat';
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const map = L.map('map', { zoomControl: false, preferCanvas: true, zoomAnimation: !calm, fadeAnimation: !calm, maxZoom: 21 });
  L.control.scale({imperial:false,position:'bottomleft'}).addTo(map);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
  const Tools = L.Control.extend({ options: { position: 'topright' }, onAdd() {
    const d = L.DomUtil.create('div', 'leaflet-bar');
    for (const [label, id, fn] of [['Fit everything on the map', 'fit', () => fit()], ['Show my location', 'me', () => here(p => ping(p, 'You are here'))]]) {
      const a = el('a', { href: '#', title: label }, icon(id)); a.setAttribute('role', 'button'); a.setAttribute('aria-label', label);
      L.DomEvent.on(a, 'click', L.DomEvent.stop).on(a, 'click', fn);
      a.addEventListener('keydown', e => { if (e.key === ' ') { e.preventDefault(); fn(); } }); // role=button must also answer to Space
      d.append(a);
    }
    L.DomEvent.disableClickPropagation(d); return d;
  } });
  map.addControl(new Tools()); L.control.zoom({ position: 'topright' }).addTo(map);
  // Keep the last regular base in project data. Google is opt-in for this page only.
  const host=$('#googleBase'),picker=$('#googlePicker'),field=$('#googleKey');
  let googleMap=null,active=false,epoch=0,loading=false,broken=false;
  const configured=document.querySelector('meta[name="google-maps-key"]')?.content.trim();
  function pressed(id){
    $$('.layers button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.layer===id));
  }
  function stopGoogle(){
    ++epoch;active=false;host.hidden=true;$('#frame').classList.remove('usingGoogle');
    $('#googleButton').textContent='Google Maps';
  }
  function camera(){
    const c=map.getCenter().wrap();
    return {center:{lat:c.lat,lng:c.lng},zoom:map.getZoom(),heading:0,tilt:0};
  }
  function syncGoogle(){
    if(!active)return;
    googleMap.moveCamera(camera());
    host.style.visibility=googleMap.getZoom()===map.getZoom()?'visible':'hidden';
  }
  map.on('move resize zoomend',syncGoogle);
  function googleError(){
    broken=true;loading=false;
    if(active)setLayer(S.set.layer);
    $('#googleUse').disabled=true;
    $('#googleStatus').textContent='Google Maps could not load. Check your key, billing and allowed websites, then reload to retry.';
    if(!picker.open)toast($('#googleStatus').textContent);
  }
  function showGoogle(ticket){
    if(ticket!==epoch||broken||!picker.open)return;
    const style=$('#googleStyle').value;
    try{
      host.hidden=false;
      if(!googleMap){
        googleMap=new google.maps.Map(host,{...camera(),mapTypeId:style,
          disableDefaultUI:true,clickableIcons:false,keyboardShortcuts:false,
          gestureHandling:'none',isFractionalZoomEnabled:false,renderingType:'RASTER'});
        googleMap.addListener('idle',()=>{
          if(active&&googleMap.getZoom()!==map.getZoom()){
            setLayer(S.set.layer);toast('Google Maps cannot display this zoom. Zoom out and retry.');
          }
        });
      }else googleMap.setMapTypeId(style);
      if(base){base.remove();base=null;}
      active=true;$('#frame').classList.add('usingGoogle');$('#tilemsg').hidden=true;
      pressed('google');$('#googleButton').textContent='Google '+$('#googleStyle').selectedOptions[0].textContent;
      syncGoogle();picker.close();
    }catch{setLayer(S.set.layer);googleError();}
  }
  function updateLink(){
    const {center,zoom}=camera();
    const query=new URLSearchParams({api:'1',map_action:'map',center:center.lat.toFixed(6)+','+center.lng.toFixed(6),
      zoom:String(Math.max(0,Math.min(21,zoom))),basemap:$('#googleStyle').value==='hybrid'?'satellite':$('#googleStyle').value});
    $('#googleLink').href='https://www.google.com/maps/@?'+query;
  }
  $('#googleStyle').onchange=updateLink;
  // Reference is a separate Google-owned document. Never send the GPS project.
  const reference=$('#reference'),refButton=$('#googleButton');
  let refView,refTimer;
  function renderReference(){
    clearTimeout(refTimer);
    const {center,zoom}=refView;
    const point=[center.lat,center.lng].map(n=>n.toFixed(6)).join(',');
    const z=String(Math.min(21,Math.max(1,Math.round(zoom))));
    const iframe=document.createElement('iframe');
    iframe.title='Google Maps reference';
    iframe.referrerPolicy='strict-origin-when-cross-origin';
    iframe.allowFullscreen=true;
    const note=$('#refNote');
    note.textContent='Loading Google Maps…';
    const warn=()=>{note.textContent='Map missing? Check your connection or choose Open externally.';};
    refTimer=setTimeout(warn,14000);
    iframe.onload=()=>{
      if(!iframe.isConnected)return;
      clearTimeout(refTimer);
      note.textContent='Reference only. Edit tracks on the main map.';
    };
    iframe.onerror=warn;
    iframe.src='https://www.google.com/maps?'+new URLSearchParams({q:point,z,output:'embed'});
    $('#refLocation').textContent='Requested centre · '+point.replace(',',', ');
    $('#refLink').href='https://www.google.com/maps/@?'+new URLSearchParams({api:'1',map_action:'map',center:point,zoom:z});
    if(/QtWebEngine/i.test(navigator.userAgent))$('#refLink').target='_self';
    $('#refCanvas').replaceChildren(iframe);
  }
  function closeReference(){
    clearTimeout(refTimer);
    $('#refCanvas').replaceChildren();
    reference.hidden=true;document.body.classList.remove('comparing');
    refButton.setAttribute('aria-expanded','false');refButton.focus({preventScroll:true});
  }
  function matchReference(){refView=camera();renderReference();}
  refButton.onclick=()=>{
    if(!reference.hidden)return closeReference();
    refView=camera();
    reference.hidden=false;document.body.classList.add('comparing');
    refButton.setAttribute('aria-expanded','true');
    renderReference();$('#refClose').focus({preventScroll:true});
  };
  $('#refClose').onclick=closeReference;
  $('#refSync').onclick=matchReference;
  $('#refRetry').onclick=renderReference;
  $('#refAdvanced').onclick=()=>{
    closeReference();
    updateLink();
    if(/QtWebEngine/i.test(navigator.userAgent))$('#googleLink').target='_self';
    $('#keyLabel').hidden=!!configured||!!window.google?.maps?.Map;
    picker.showModal();
  };
  picker.onclose=()=>{field.value='';};
  $('#googleCancel').onclick=()=>picker.close();
  $('#googleForm').onsubmit=e=>{
    e.preventDefault();
    if(loading||broken)return;
    const ticket=++epoch;
    if(window.google?.maps?.Map)return showGoogle(ticket);
    const key=configured||field.value.trim();
    if(!key){$('#googleStatus').textContent='Enter a Maps JavaScript API key or open this view in Google Maps.';field.focus();return;}
    field.value='';loading=true;$('#googleUse').disabled=true;
    $('#googleStatus').textContent='Connecting to Google Maps…';
    const script=document.createElement('script');
    const timer=setTimeout(()=>{if(loading)googleError();},20000);
    window.gm_authFailure=googleError;
    window.gavMapReady=()=>{
      clearTimeout(timer);loading=false;
      if(broken)return;
      $('#googleUse').disabled=false;$('#googleStatus').textContent='';
      $('#keyLabel').hidden=true;showGoogle(ticket);
    };
    script.onerror=googleError;
    script.src='https://maps.googleapis.com/maps/api/js?'+new URLSearchParams({key,callback:'gavMapReady',loading:'async',v:'quarterly'});
    document.head.append(script);
  };
  let base; function setLayer(id) {
    stopGoogle();
    if(!own(LAYERS,id))id='sat';
    S.set.layer = id; const l = LAYERS[id]; if (base) base.remove();
    let good = 0, bad = 0; $('#tilemsg').hidden = true;
    base = L.tileLayer(l.url, { subdomains: l.sub || 'abc', maxNativeZoom: l.max, maxZoom: 21, attribution: l.html, crossOrigin: 'anonymous', className: l.dim ? 'dimtiles' : '' })
      .on('tileload', () => { good++; $('#tilemsg').hidden = true; }).on('tileerror', () => { if (++bad > 3 && !good) $('#tilemsg').hidden = false; }).addTo(map);
    pressed(id);save();
  }
  $$('.layers button:not(#googleButton)').forEach(b => b.onclick = () => setLayer(b.dataset.layer));
  if (S.view) map.setView(S.view.slice(0, 2), S.view[2]); else map.setView([10.2, 76.6], 7);
  const shapes = L.featureGroup().addTo(map), marks = L.featureGroup().addTo(map); let pin;
  function fit(list) {
    const b = G.bounds(list || S.tracks.map(t => t.pts).concat([S.points.map(w => w.p)]));
    if (b) map.fitBounds([[b.s, b.w], [b.n, b.e]], { paddingTopLeft: [24, Math.min(60, map.getSize().y * .14)], paddingBottomRight: [60, Math.min(34, map.getSize().y * .1)], maxZoom: 18, animate: !calm }); else if (!list) toast('Nothing to show yet. Import a file first.');
  }
  function ping(p, label) {
    if (pin) pin.remove();
    pin = L.circleMarker(p, { radius: 10, color: '#fff', weight: 4, fillColor: '#007cc2', fillOpacity: 1 }).addTo(map).bindTooltip(el('span', { textContent: label }), { permanent: true, direction: 'top', offset: [0, -10], className: 'wp' });
    map.setView(p, Math.max(map.getZoom(), 16), { animate: !calm });
  }
  function here(done) {
    if (!navigator.geolocation || !isSecureContext) return toast('Location needs the app to be opened from an https address.');
    toast('Finding your location\u2026');
    navigator.geolocation.getCurrentPosition(g => { toast(`Location found, accurate to about ${Math.round(g.coords.accuracy)} m`); done([g.coords.latitude, g.coords.longitude]); },
      e => toast(e.code === 1 ? 'Location is blocked. Allow it for this page in your browser settings.' : 'Your location could not be found. Try again with a clear view of the sky.'), { enableHighAccuracy: true, timeout: 20000 });
  }
  function draw() {
    shapes.clearLayers(); marks.clearLayers();
    for (const t of S.tracks.slice().reverse()) {
      // A track whose vertices are being edited is shown by the edit preview instead.
      if (!t.on || (pen && pen.id === t.id)) continue;
      // While drawing or editing, a tap on an existing shape only places or removes a point.
      const style=lineStyle(t);
      const pick = () => { if (pen||cutting) return; resetFilters();trackLimit=Math.max(trackLimit,S.tracks.indexOf(t)+1);openRow = t.id; tab('tracks', true); renderTracks(); const r = $(`[data-id="${t.id}"]`); if (r) r.scrollIntoView({ block: 'nearest' }); };
      if (shut(t)) L.polygon([t.pts, ...t.holes], { stroke: false, fillColor: style.color, fillOpacity: .2 }).on('click', pick).addTo(shapes);
      const lines = t.closed ? [t.pts, ...t.holes].map(r => r.concat([r[0]])) : [t.pts];
      L.polyline(lines, { color: t.closed ? '#fff' : '#26180a', weight: style.weight+3,dashArray:style.dashArray, opacity: .9 }).on('click', pick).addTo(shapes);
      const stroke=L.polyline(lines,{...style,interactive:false}).addTo(shapes);
      if(S.set.labels)stroke.bindTooltip(el('span',{textContent:t.name+' · '+(shut(t)?fa(m(t).area)+' / ':'')+fd(m(t).len)}),{permanent:true,direction:'center',className:'wp metric'});
      if(Array.isArray(t.links) && t.links.length) L.polyline(t.links,{color:'#007cc2',dashArray:'5 5',weight:4,interactive:false}).addTo(shapes);
      if (!t.closed) {
        if (virtual(t)) L.polyline([t.pts[t.pts.length - 1], t.pts[0]], { color: '#fff', weight: 3.5, dashArray: '7 8', interactive: false }).addTo(shapes);
        for (const p of [t.pts[0], t.pts[t.pts.length - 1]]) L.circleMarker(p, { radius: 6, color: '#26180a', weight: 2.5, fillColor: '#ffd400', fillOpacity: 1, interactive: false }).addTo(shapes);
      }
    }
    const editing=pen?.mode==='edit';
    if(editing)pen.markers=new Map();
    for(const w of S.points){
      const marker=L.circleMarker(w.p,{radius:6,color:'#fff',weight:2.5,fillColor:'#0c2b23',fillOpacity:1,interactive:!editing||!S.set.names})
        .bindTooltip(el('span',{textContent:w.name}),{permanent:S.set.names&&S.points.length<=250,direction:'right',offset:[8,0],className:'wp'}).addTo(marks);
      if(editing)pen.markers.set(w.id,marker);
    }
    if(editing)syncMarkers();
  }
  function syncMarkers(){
    pen.activeLinks=G.editLinks(pen.baseLinks,pen.log);
    pen.positions=new Map();
    for(const [i,link] of pen.activeLinks)if(link.moved)pen.positions.set(link.id,pen.pts[i]);
    for(const w of S.points)if(pen.linkedIds.has(w.id)){
      pen.markers.get(w.id)?.setLatLng(pen.positions.get(w.id)||w.p);
    }
  }
  /* The neatline: alternating bars and DMS labels that follow the map */
  function neat() {
    const c = $('#neat'), F = $('#frame'), W = F.clientWidth, H = F.clientHeight, r = Math.min(devicePixelRatio || 1, 3), cs = getComputedStyle(F), v = n => parseFloat(cs.getPropertyValue(n)), t = v('--t'), l = v('--l'), b = v('--b');
    if (c.width !== Math.round(W * r) || c.height !== Math.round(H * r)) { c.width = Math.round(W * r); c.height = Math.round(H * r); }
    const g = c.getContext('2d'), ink = getComputedStyle(document.body).color, bar = 4; g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H);
    g.fillStyle = g.strokeStyle = ink; g.lineWidth = 1; g.font = '550 12px Archivo,sans-serif'; g.textAlign = 'center';
    const s = map.getSize(); if (!s.x || !s.y) return;
    const A = map.containerPointToLatLng([0, 0]), Z = map.containerPointToLatLng([s.x, s.y]), steps = [.1, .2, .5, 1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200, 18000, 36000, 72000, 108000];
    const pick = (span, px) => steps.find(q => q / 3600 / span * px >= 96) || 108000, text = (q, lat, st) => st >= 3600 ? `${Math.abs(Math.round(q))}\u00B0${lat ? q < 0 ? 'S' : 'N' : q < 0 ? 'W' : 'E'}` : G.dms(q, lat, st < 1 ? 1 : 0);
    const run = (from, to, px, lat, pos) => {
      const st = pick(Math.abs(to - from), px), half = st / 2;
      for (let i = Math.floor(Math.min(from, to) * 3600 / half); i * half / 3600 < Math.max(from, to); i++) {
        const q = i * half / 3600, a = Math.max(0, Math.min(px, pos(q))), e = Math.max(0, Math.min(px, pos(q + half / 3600)));
        if (i % 2 === 0) { if (lat) { g.fillRect(l - bar - 1, t + Math.min(a, e), bar, Math.abs(e - a)); g.fillRect(l + s.x + 1, t + Math.min(a, e), bar, Math.abs(e - a)); } else { g.fillRect(l + a, t - bar - 1, e - a, bar); g.fillRect(l + a, t + s.y + 1, e - a, bar); }
          const at = pos(q);
          if(S.set.grid&&at>0&&at<px){
            g.save();g.beginPath();g.moveTo(l+(lat?0:at),t+(lat?at:0));g.lineTo(l+(lat?s.x:at),t+(lat?at:s.y));
            g.strokeStyle='rgba(255,255,255,.65)';g.lineWidth=2;g.stroke();g.strokeStyle='#143d4b';g.lineWidth=.8;g.setLineDash([4,4]);g.stroke();g.restore();
          } if (at > 36 && at < px - 36) { if (!lat) g.fillText(text(q, false, st), l + at, t - 9); else if (l > 15) { g.save(); g.translate(l - 9, t + at); g.rotate(-Math.PI / 2); g.fillText(text(q, true, st), 0, 0); g.restore(); } } }
      }
    };
    run(A.lng, Z.lng, s.x, false, q => map.latLngToContainerPoint([A.lat, q]).x);
    run(Math.max(-85, Z.lat), Math.min(85, A.lat), s.y, true, q => map.latLngToContainerPoint([Math.max(-85, Math.min(85, q)), A.lng]).y);
    g.strokeRect(l - bar - 1.5, t - bar - 1.5, s.x + 2 * bar + 3, s.y + 2 * bar + 3); g.strokeRect(l - .5, t - .5, s.x + 1, s.y + 1);
  }
  let raf; const neatSoon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(neat); };
  map.on('move zoomend resize', neatSoon).on('moveend', () => { const c = map.getCenter(); S.view = [c.lat, c.lng, map.getZoom()]; saveView(); });
  const ro = new ResizeObserver(() => { map.invalidateSize({ animate: false, pan: true }); neatSoon(); }); ro.observe($('#map'));
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => setTheme());
  if (document.fonts) document.fonts.ready.then(neatSoon);
  // The first checked layer in list order is the base for Difference.
  let cutting=null;
  const lineStyle=t=>({
    color:/^#[0-9a-f]{6}$/i.test(t.color)?t.color:(t.closed?'#d6006a':'#ffd400'),
    weight:[2,4,6,8].includes(t.width)?t.width:4,
    dashArray:t.pattern==='dash'?'12 8':t.pattern==='dot'?'2 8':null
  });
  function reorder(id,index){
    if(pen||cutting)return toast('Finish editing first.');
    const from=S.tracks.findIndex(t=>t.id===id);
    if(from<0||from===index||index<0||index>=S.tracks.length)return;
    snap();const list=S.tracks.slice();list.splice(index,0,list.splice(from,1)[0]);
    S.tracks=list;render();
  }
  function layerControls(r,t,open){
    const head=r.firstElementChild,handle=el('button',{className:'grasp',title:'Drag layer or click to expand',textContent:'⠿',draggable:true});
    handle.style.borderColor=lineStyle(t).color;
    handle.onclick=()=>head.querySelector('.nm').click();
    handle.ondragstart=e=>{e.dataTransfer.setData('application/x-gav-layer',String(t.id));e.dataTransfer.effectAllowed='move';};
    head.prepend(handle);
    r.ondragover=e=>{if([...e.dataTransfer.types].includes('application/x-gav-layer')){e.preventDefault();r.classList.add('target');}};
    r.ondragleave=()=>r.classList.remove('target');
    r.ondrop=e=>{
      r.classList.remove('target');
      const id=Number(e.dataTransfer.getData('application/x-gav-layer'));
      if(id){e.preventDefault();reorder(id,S.tracks.findIndex(x=>x.id===t.id));}
    };
    if(!open)return;
    r.append(el('div',{className:'duo'},
      el('button',{className:'btn',textContent:'Select only',onclick:()=>isolate([t])}),
      el('button',{className:'btn',textContent:'Elevation profile',onclick:()=>plot(t)})));
    const change=patch=>{
      if(pen||cutting)return toast('Finish editing first.');
      snap();S.tracks=S.tracks.map(x=>x.id===t.id?{...x,...patch}:x);render();
    };
    const selector=(title,key,items,value)=>{
      const s=el('select',{title,className:'text',onchange:e=>change({[key]:key==='width'?+e.target.value:e.target.value})});
      s.setAttribute('aria-label',title);
      for(const [v,label] of items)s.append(el('option',{value:v,textContent:label}));
      s.value=value;return s;
    };
    const move=(n,label)=>el('button',{className:'btn',textContent:label,onclick:()=>reorder(t.id,S.tracks.findIndex(x=>x.id===t.id)+n)});
    r.append(el('div',{className:'layerEdit'},
      el('input',{type:'color',title:'Line colour',value:lineStyle(t).color,onchange:e=>change({color:e.target.value})}),
      selector('Pattern','pattern',[['solid','Solid'],['dash','Dashed'],['dot','Dotted']],t.pattern||'solid'),
      selector('Width','width',[2,4,6,8].map(n=>[n,n+' px']),lineStyle(t).weight),
      move(-1,'↑ Up'),move(1,'↓ Down')));
  }
  function publish(inputs,parts,name){
    if(!parts.length)return toast('The result has no area. Original layers unchanged.');
    if(inputs.some(t=>!S.tracks.includes(t)))return toast('Selection changed. Please try again.');
    const src=[...new Set(inputs.map(t=>t.src).filter(Boolean))].join(' · ');
    const result=parts.map((part,i)=>({...part,src,on:true,id:seq++,held:null,color:part.group==='Remainder'?'#bf5976':'#008a78',name:(part.group?part.group+' · ':'')+name+(parts.length>1?' '+(i+1):'')}));
    G.assertValid(result);
    snap();S.tracks=result.concat(S.tracks.map(t=>inputs.includes(t)?{...t,on:false}:t));
    resetFilters();openRow=null;render();fit(result.map(t=>t.pts));body.scrollTop=0;
    toast('Created '+plural(result.length,'layer')+(inputs.length?'. Originals switched off.':'. Original point retained.'),true);
  }
  function cancelCut(){
    cutting=null;$('#cutHint').hidden=true;sketch.clearLayers();
    map.doubleClickZoom.enable();$('#map').classList.remove('drawing');
  }
  async function overlay(op,a,b,p,q){
    const signal=begin('Calculating boundaries');bar.removeAttribute('value');
    try{
      const parts=await execute({kind:'overlay',op,a,b,p,q},signal,()=>{});
      if(!signal.aborted)publish(b?[a,b]:[a],parts,op[0].toUpperCase()+op.slice(1)+' · '+a.name);
    }catch(e){toast(signal.aborted?'Cancelled':e.message);}
    finally{finish();}
  }
  function cutPoint(e){
    const x=e.latlng.wrap(),q=[x.lat,x.lng];
    if(!cutting.p){
      cutting.p=q;L.circleMarker(q,{radius:6,color:'#008a78',fillOpacity:1,interactive:false}).addTo(sketch);
      $('#cutText').textContent='Tap the second point. The line extends in both directions.';return;
    }
    const {a,p}=cutting;cancelCut();overlay('split',a,null,p,q);
  }
  $('#stopCut').onclick=cancelCut;
  $('#operationType').onchange=()=>{
    const op=$('#operationType').value;
    $('#targetRow').hidden=op!=='target';$('#bufferRow').hidden=op!=='buffer';
    $('#vertexRow').hidden=op!=='divide';
    $('#opTip').textContent={
      target:'Check one polygon. The cut starts from the chosen side. A target can have several pieces.',
      buffer:'Check one track or polygon. Negative metres shrink a polygon. For a point, expand it in Points.',
      divide:'Select one open track. The split vertex belongs to both pieces.',
      merge:'Select two open tracks with one matching pair of ends within gap tolerance.',
      split:'Select one polygon, then tap two points to define a straight cutting line.',
      union:'Select two polygons to combine their areas.',
      intersection:'Select two polygons to retain only shared land.',
      difference:'The second checked polygon is subtracted from the first in list order.'
    }[op];
  };
  $('#operate').onclick=()=>{
    if(pen||task||cutting)return toast('Finish the current operation first.');
    const op=$('#operationType').value,selected=S.tracks.filter(t=>t.on),[a,b]=selected;
    const n=['divide','split','target','buffer'].includes(op)?1:2;
    if(selected.length!==n)return toast('Check exactly '+plural(n,'layer')+'.');
    try{
      if(op==='target'||op==='buffer')return survey(op,a);
      if(op==='divide')return publish([a],Layers.divide(a,Number($('#vertex').value)-1),'Split · '+a.name);
      if(op==='merge')return publish([a,b],[Layers.merge(a,b,S.set.tol)],a.name+' + '+b.name);
      if(!a.closed||b&&!b.closed)return toast('Choose closed polygons.');
      if(op==='split'){
        cutting={a};$('#cutHint').hidden=false;$('#cutText').textContent='Tap the first point of the cutting line.';
        map.doubleClickZoom.disable();$('#map').classList.add('drawing');if(small.matches)height(0);fit([a.pts]);return;
      }
      overlay(op,a,b);
    }catch(e){toast(e.message);}
  };
  /* ---------- Rendering ---------- */
  function renderRead() {
    const t = totals(), line = !t.b.length && t.o.length, a = fmt(t.area, G.AREA[S.set.ua]);
    const held = t.o.filter(x => x.held).length, st = $('#status'); st.textContent = '';
    $('#areaLabel').textContent=t.b.length>1?'Net area':'Area';
    $('#area').textContent = t.error?'—':a;
    $('#coverage').hidden=t.b.length<2;
    $('#coverage').textContent=t.error || ('Individual sum '+fa(t.gross)+' · Overlap '+fa(t.overlap)+' · Net '+fa(t.net)+' · Total edge length '+fd(t.perim)+(t.excess>t.overlap+0.001?' · Repeated area removed '+fa(t.excess):'')); $('#perim').textContent = fmt(line ? t.open : t.perim, G.DIST[S.set.ud]); $('#plabel').textContent = line ? 'Distance' : t.b.length>1?'Edge sum':'Perimeter';
    const n = Math.max(a.length, 5); $('#read').style.setProperty('--fs', Math.floor(500 / n) + 'px'); $('#read').style.setProperty('--fsm', Math.floor(300 / n) + 'px');
    if (!S.tracks.length) st.textContent = S.points.length ? plural(S.points.length, 'point') : 'No tracks yet';
    else if (!t.on.length) st.textContent = 'No tracks selected';
    else st.textContent = [t.b.length && plural(t.b.length, 'boundary', 'boundaries'), t.o.length && plural(t.o.length, 'open path') + (line ? '' : ` (${fd(t.open)})`)].filter(Boolean).join(', ') + (held ? ', ' : '. ');
    const warn = held ? `${held} not joined` : S.set.method === 'utm43' && t.on.some(x => { const b = G.bounds([x.pts]); return b.w < 72 || b.e > 78 || b.s < 0; }) ? 'Some data is outside UTM zone 43N.' : '';
    if(t.error || t.overlap>0) st.append(el('b',{textContent:t.error || 'Overlap detected. Net area shown.'}));
    if(t.o.some(x=>wants(x)&&issue(x))) st.append(el('b',{textContent:' Invalid closure kept open.'}));
    if (warn) st.append(el('b', { textContent: warn }));
  }
  function row(kind, o, right, sub, warn, extra) {
    const open = openRow === o.id, head = el('button', { className: 'nm', type: 'button' }, el('span', { textContent: o.name }), el('em', { textContent: right }), icon('chev'), sub ? el('small', { textContent: sub, className: warn ? 'w' : '' }) : null);
    if(o.src)head.append(el('small',{className:'source',textContent:'Source · '+o.src}));
    head.setAttribute('aria-expanded', open); head.onclick = () => { openRow = open ? null : o.id; renderLists(); const b = $(`[data-id="${o.id}"] .nm`); if (b) b.focus({ preventScroll: true }); };
    const r = el('div', { className: 'it' + (o.on === false ? ' off' : '') }, el('div', {}, extra, head)); r.dataset.id = o.id;
    if (open) {
      const name = el('input', { className: 'text', name: 'name', value: o.name }); name.setAttribute('aria-label', 'Name');
      // Renaming updates the row in place. A full render() here would replace the Zoom/Remove buttons
      // between mousedown and mouseup, and the first click on them would be lost.
      name.onchange = () => {
        const v = name.value.trim();
        if (v && v !== o.name) {
          snap(); const id = o.id; o = { ...o, name: v }; S[kind] = S[kind].map(x => x.id === id ? o : x);
          head.firstChild.textContent = v; const cb = r.querySelector('.tick input'); if (cb) cb.setAttribute('aria-label', `${kind === 'points' ? 'Select' : 'Include'} ${v}`);
          draw(); $('#undo').disabled = false; save();
        }
      };
      r.append(el('div', { className: 'more' }, name, el('div', { className: 'row' },
        el('button', { className: 'btn', textContent: 'Zoom to', onclick: () => fit(kind === 'tracks' ? [o.pts] : [[o.p]]) }),
        kind === 'tracks' ? el('button', { className: 'btn', textContent: 'Edit vertices', onclick: () => penStart('edit', o) }) : null,
        el('button', { className: 'btn danger', textContent: 'Remove', onclick: () => { snap(); S[kind] = S[kind].filter(x => x.id !== o.id); render(); toast(`Removed ${o.name}`, true); } }))));
    }
    if(open&&kind==='points')r.append(el('button',{className:'btn wide',textContent:'Buffer around point',onclick:()=>{
      const raw=prompt('Radius in metres','50');if(raw!==null)survey('buffer',o,Number(raw));
    }}));
    if(kind==='tracks')layerControls(r,o,open);
    return r;
  }
  let trackLimit=100,pointLimit=100;
  function more(box,total,limit,load){
    if(total>limit)box.append(el('button',{className:'btn',textContent:'Show more · '+limit+' of '+total,onclick:load}));
  }
  async function survey(op,a,radius){
    if(task||pen||cutting)return toast('Finish the active operation first.');
    const buffer=op==='buffer',side=$('#side').value;
    const value=buffer?(radius??Number($('#radius').value)):Number($('#targetArea').value)*G.AREA[$('#targetUnit').value][2];
    const signal=begin(buffer?'Building buffer':'Measuring parcels');bar.removeAttribute('value');
    try{
      const parts=await execute({kind:'survey',op,a,value,side},signal,()=>{});
      if(!signal.aborted){
        publish(a.p?[]:[a],parts,(buffer?'Buffer '+value+' m · ':side+' · ')+a.name);
        if(a.p)tab('tracks',true);
      }
    }catch(e){toast(signal.aborted?'Cancelled':e.message);}
    finally{finish();}
  }
  function plot(t){
    const data=Survey.profile(t);
    if(!data)return toast('At least two recorded elevations are required. Import a track with heights.');
    const {samples,distance,min,max,up,down,count}=data;
    $('#profileName').textContent=t.name;
    $('#stats').textContent='Range '+min.toFixed(1)+' – '+max.toFixed(1)+' m · Ascent '+up.toFixed(1)+' m · Descent '+down.toFixed(1)+' m · '+count+'/'+samples.length+' heights';
    const ctx=$('#graph').getContext('2d');
    ctx.fillStyle='#f3f9f6';ctx.fillRect(0,0,1040,380);
    ctx.font='24px sans-serif';ctx.fillStyle='#143d34';ctx.strokeStyle='#b5cdc4';
    for(let i=0;i<=4;i++){
      const y=40+i*70;
      ctx.fillText((max-(max-min)*i/4).toFixed(1),6,y+8);
      ctx.beginPath();ctx.moveTo(135,y);ctx.lineTo(999,y);ctx.stroke();
      if(max===min)break;
    }
    ctx.fillText('0 m',130,361);ctx.textAlign='right';ctx.fillText(fd(distance),999,361);ctx.textAlign='left';
    ctx.beginPath();ctx.strokeStyle=ctx.fillStyle='#007362';ctx.lineWidth=4;
    let connected=false;
    for(const [d,h] of samples){
      if(h===null){connected=false;continue;}
      const x=135+864*d/distance,y=40+280*(max-h)/(max-min||1);
      if(connected)ctx.lineTo(x,y);else ctx.moveTo(x,y);
      ctx.fillRect(x-2,y-2,4,4);connected=true;
    }
    ctx.stroke();$('#profile').showModal();
  }
  const sourceName=t=>t.src||'Drawn layers';
  function resetFilters(){
    for(const id of ['geometry','findLayer','sourceFilter'])$('#'+id).value='';
  }
  function isolate(list){
    if(!list.length||pen||cutting||task)return;
    const ids=new Set(list.map(t=>t.id));
    snap();S.tracks=S.tracks.map(t=>({...t,on:ids.has(t.id)}));render();
  }
  function filterLayers(){
    const source=$('#sourceFilter'),prev=source.value,kind=$('#geometry').value,q=$('#findLayer').value.trim().toLowerCase();
    const groups=new Map();
    for(const t of S.tracks){
      const name=sourceName(t);
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name).push(t);
    }
    const sources=new Set(groups.keys());
    $('#sources').replaceChildren();
    $('#groups').hidden=sources.size<2;
    if($('#groups').open)for(const [name,items] of groups){
      const n=items.filter(t=>t.on).length;
      const box=el('input',{type:'checkbox',checked:n===items.length,indeterminate:n>0&&n<items.length});
      box.onchange=()=>{
        if(pen||cutting||task){renderTracks();return;}
        snap();S.tracks=S.tracks.map(t=>sourceName(t)===name?{...t,on:box.checked}:t);render();
      };
      $('#sources').append(el('label',{},box,el('span',{textContent:name+' ('+n+'/'+items.length+')'})));
    }
    source.replaceChildren(new Option('All sources',''));
    for(const s of sources)source.add(new Option(s,s));
    if(sources.has(prev))source.value=prev;
    const matches=S.tracks.filter(t=>(!source.value||sourceName(t)===source.value)&&
      (!kind||kind===(t.closed?'poly':'line'))&&t.name.toLowerCase().includes(q));
    $('#manager').hidden=!S.tracks.length;
    $('#layerCount').textContent=matches.length+' of '+S.tracks.length+' listed · '+S.tracks.filter(t=>t.on).length+' checked';
    $('#onlyMatches').disabled=$('#zoomMatches').disabled=!matches.length;
    $('#onlyMatches').onclick=()=>isolate(matches);
    $('#zoomMatches').onclick=()=>fit(matches.map(t=>t.pts));
    return matches;
  }
  $('#groups').ontoggle=renderTracks;
  for(const name of ['geometry','findLayer','sourceFilter'])$('#'+name).oninput=()=>{trackLimit=100;renderTracks();};

  function renderTracks() {
    const box = $('#tracks'); box.textContent = '';
    if (!S.tracks.length) box.append(el('p', { className: 'none', textContent: 'Imported tracks and boundaries appear here.' }));
    const filtered=filterLayers();
    for (const t of filtered.slice(0,trackLimit)) {
      const c = el('input', { type: 'checkbox', name: 'include', checked: t.on }); c.setAttribute('aria-label', `Include ${t.name}`);
      c.onchange = () => { snap(); S.tracks = S.tracks.map(x => x.id === t.id ? { ...x, on: c.checked } : x); render(); const n = $(`[data-id="${t.id}"] input`); if (n) n.focus({ preventScroll: true }); };
      const v = m(t), bad = wants(t) && issue(t);
      const sub = t.held || (bad ? 'Kept open: '+issue(t) : shut(t) ? `${virtual(t) ? 'Closed with a straight line' : 'Boundary'}, ${fd(v.len)} around${t.holes.length ? `, ${plural(t.holes.length, 'enclave')} removed` : ''}` : `Open path, ${t.pts.length.toLocaleString('en-IN')} points`);
      box.append(row('tracks', t, shut(t) ? fa(v.area) : fd(v.len), sub, t.held || bad, el('label', { className: 'tick' }, c)));
    }
    more(box,filtered.length,trackLimit,()=>{trackLimit+=100;renderTracks();});
    $('#trackbar').hidden = !S.tracks.length; const any = S.tracks.some(t => t.on); $('#all').textContent = any ? 'Select none' : 'Select all'; $('#rmsel').disabled = !any;
    $('#join').disabled = !S.tracks.some(t => t.on && !t.closed);
  }
  function renderPoints() {
    const box = $('#points'); box.textContent = '';
    const ids = new Set(S.points.map(w => w.id)); for (const id of picked) if (!ids.has(id)) picked.delete(id); // forget points that are gone
    for (const w of S.points.slice(0,pointLimit)) {
      const c = el('input', { type: 'checkbox', name: 'pick', checked: picked.has(w.id) }); c.setAttribute('aria-label', `Select ${w.name}`);
      // Ticking only updates the button bar. Re-rendering the list here would steal focus from the checkbox.
      c.onchange = () => { if (c.checked) picked.add(w.id); else picked.delete(w.id); pointBar(); };
      box.append(row('points', w, '', `${G.dms(w.p[0], true)}, ${G.dms(w.p[1], false)}`, false, el('label', { className: 'tick' }, c)));
    }
    more(box,S.points.length,pointLimit,()=>{pointLimit+=100;renderPoints();});
    pointBar();
  }
  function pointBar() {
    const n = picked.size;
    $('#pointbar').hidden = !S.points.length;
    $('#pall').textContent = n && n === S.points.length ? 'Select none' : 'Select all';
    $('#prm').disabled = !n; $('#ptrack').disabled = n < 2; $('#ring').disabled = n < 3;
  }
  const FORMATS = [['pdf', 'PDF sketch map'], ['png', 'Map image'], ['kml', 'KML'], ['kmz', 'KMZ'], ['shp', 'Shapefile (zipped)'],['xlsx','Excel coordinates'],['csv','CSV coordinates']];
  const canShare = (() => { try { return matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.png', { type: 'image/png' })] }); } catch (e) { return false; } })();
  for (const [id, label] of FORMATS) {
    const go = share => async e => { const b = e.currentTarget; b.disabled = true; try { await output(id, share); } catch (x) { toast(x.message || 'The export did not finish. Try again.'); } b.disabled = !has(); };
    const sv = el('button', { className: 'btn', textContent: 'Save', onclick: go(false) }); sv.setAttribute('aria-label', `Save ${label}`);
    const sh = canShare && /pdf|png/.test(id) ? el('button', { className: 'btn', textContent: 'Share', onclick: go(true) }) : null; if (sh) sh.setAttribute('aria-label', `Share ${label}`);
    $('#formats').append(el('div', { className: 'fmt' }, el('span', { textContent: label }), sh, sv));
  }
  const has = () => S.points.length > 0 || S.tracks.some(t => t.on), title = () => S.title.trim() || 'GPS_Area_Viewer';
  // render() calls this on every change whichever tab is open, so #clear (now in the header) always follows the data.
  function renderExport() {
    $$('#formats button').forEach(b => b.disabled = !has()); if (document.activeElement !== $('#title')) $('#title').value = title();
    $('#clear').hidden = !S.tracks.length && !S.points.length;
  }
  function renderLists() { renderTracks(); renderPoints(); }
  // The empty-state card stays hidden while drawing, because it would sit over the middle of the map.
  function showEmpty() { $('#empty').hidden = S.tracks.length + S.points.length > 0 || dismissed || !!pen; }
  function render() { renderRead(); renderLists(); renderExport(); draw(); showEmpty(); buttons(); save(); }
  let dismissed = false;
  // The x on the empty-state card. Not saved, so the card returns on the next visit. Guarded so an old index.html cannot break the script.
  const xe = $('#xempty');
  if (xe) xe.onclick = () => { dismissed = true; showEmpty(); $('#import').focus({ preventScroll: true }); };
  const shelf=$('#projects'),report=msg=>{$('#shelfMessage').textContent=msg;};
  let copies=[];
  async function refreshProjects(){
    copies=database?await database.list():[];
    const list=$('#savedList');
    list.replaceChildren();
    if(!copies.length)list.append(el('p',{className:'hint',textContent:'No named copies yet.'}));
    const action=(text,fn)=>el('button',{className:'btn',textContent:text,onclick:()=>protect(fn)});
    for(const entry of copies.sort((a,b)=>b.time-a.time)){
      const {name,time,tracks,points,id}=entry;
      list.append(el('article',{},el('strong',{textContent:name}),
        el('small',{textContent:new Date(time).toLocaleString()+' · '+plural(tracks,'track')+' · '+plural(points,'point')}),
        el('div',{className:'shelf'},
          action('Open',async()=>{
            const data=await database.load(name);
            if(!data)throw Error('Copy no longer exists');
            switchProject(sane(Work.parse(data)),name);
          }),
          action('Replace',()=>keep(name)),
          action('Delete',async()=>{
            if(!confirm('Delete the saved copy “'+name+'”?'))return;
            await database.change(name,id,null);
            await refreshProjects();report('Deleted saved copy.');
          }))));
    }
  }
  async function protect(fn){
    if(shelf.getAttribute('aria-busy')==='true')return;
    shelf.setAttribute('aria-busy','true');
    try{await fn();}catch(e){report(e.message);}
    finally{shelf.removeAttribute('aria-busy');}
  }
  function switchProject(data,name){
    if((S.tracks.length||S.points.length)&&!confirm('Replace the working map and its undo history? Save a copy first if you need it later.'))return;
    Object.assign(S,data,{project:name});
    if(pin){pin.remove();pin=null;}
    past.length=timeline.future.length=0;
    resetFilters();neatSoon();openRow=null;picked.clear();dismissed=false;
    $('#importDetails').textContent='';$('#importWarnings').hidden=true;
    for(const k of ['merge','close','names','labels','grid'])$('#'+k).checked=S.set[k];
    for(const k of ['ua','ud','tol'])$('#'+k).value=S.set[k];
    for(const i of $$('#methods input'))i.checked=i.value===S.set.method;
    setLayer(S.set.layer);tab(TABS.includes(S.set.tab)?S.set.tab:'tracks',true);
    if(goodView(S.view))map.setView(S.view.slice(0,2),S.view[2],{animate:false});
    else if(S.tracks.length||S.points.length)fit();
    shelf.close();render();saveNow();toast(name?'Opened '+name:'New working map');
  }
  async function keep(name){
    const found=copies.find(x=>x.name===name);
    if(found&&!confirm('Replace saved copy “'+name+'” with the working map?'))return;
    await database.change(name,found?.id,{...snapshot(),project:name});
    S.project=name;buttons();save();await refreshProjects();report('Saved “'+name+'”.');
  }
  $('#manage').onclick=()=>{
    if(pen||cutting)return toast('Finish or cancel drawing first.');
    $('#savedList').replaceChildren();copies=[];
    $('#projectName').value=(S.project||S.title||'').slice(0,100);
    $('#keep').disabled=!database;
    report(database?'':'IndexedDB unavailable. Download a backup instead.');
    shelf.showModal();protect(refreshProjects);
  };
  $('#keep').onclick=()=>protect(()=>keep($('#projectName').value.trim()));
  $('#closeProjects').onclick=()=>shelf.close();
  $('#portable').onclick=$('#backup').onclick;
  $('#newProject').onclick=()=>switchProject({tracks:[],points:[],title:''},'');
  const job=$('#job'),bar=job.querySelector('progress');
  let task=null;
  const aborted=()=>new DOMException('Cancelled','AbortError');
  function begin(label){
    task=new AbortController();
    $('#operation').textContent=label;$('#jobName').textContent='';
    bar.value=0;job.showModal();
    return task.signal;
  }
  function finish(){job.close();task=null;}
  $('#abort').onclick=()=>task?.abort();
  job.oncancel=e=>{e.preventDefault();task?.abort();};
  async function execute(q,signal,progress){
    if(signal.aborted)throw aborted();
    q={...q,method:S.set.method,close:S.set.close,tol:S.set.tol,merge:S.set.merge};
    let worker;
    if(!local&&window.Worker){
      try{worker=new Worker(new URL('js/worker.js?v=web-18.2',document.baseURI));}catch{}
    }
    if(!worker){
      $('#operation').textContent='Local processing · cancel between steps';
      await new Promise(ok=>setTimeout(ok,40));
      if(signal.aborted)throw aborted();
      if(q.kind==='survey')return q.op==='buffer'?Survey.buffer(q.a,q.value):Survey.parcel(q.a,q.value,q.side,q.method);
      if(q.kind==='overlay')return q.op==='split'?Layers.split(q.a,q.p,q.q):Layers.clip(q.a,q.b,q.op);
      if(q.kind==='coverage')return {stats:G.coverage(q.tracks,q.method)};
      const result=q.kind==='join'?G.join(q.tracks,q.tol,true):q.kind==='backup'?Work.parse(await q.file.text()):
        await IO.read(q.file.name,await q.file.arrayBuffer(),q.merge,q.tol);
      if(signal.aborted)throw aborted();
      return result;
    }
    let stop;
    try{
      return await new Promise((ok,no)=>{
        stop=()=>no(aborted());
        signal.addEventListener('abort',stop,{once:true});
        worker.onerror=e=>no(Error(e.message||'Worker could not start. Reload the app.'));
        worker.onmessageerror=()=>no(Error('Cannot read worker result'));
        worker.onmessage=({data})=>{
          if(data.error)no(Error(data.error));
          else if(data.result)ok(data.result);
          else progress(data.progress);
        };
        worker.postMessage(q);
      });
    }finally{worker.terminate();signal.removeEventListener('abort',stop);}
  }
  function prepared(t,info){
    if(info){
      cache.set(t,{[info.key]:info.value});
      if(info.error!==undefined)issues.set(t,info.error);
    }
    return t;
  }
  async function load(files){
    if(cutting)return toast("Cancel the cutting line first.");
    if(!files.length||task||shelf.open||$('#dlg').open)return;
    if(pen)return toast('Finish or cancel editing before importing.');
    const signal=begin('Importing GPS data');
    try{await batch(files,signal);}
    catch(e){toast(signal.aborted?'Import cancelled. Map unchanged.':e.message);}
    finally{finish();}
  }

  async function analyze(tracks,signal){
    const b=tracks.filter(t=>t.on&&shut(t));
    if(b.length<2||local||!window.Worker)return;
    $('#operation').textContent='Measuring overlap';
    bar.removeAttribute('value');
    const result=await execute({kind:'coverage',tracks:b},signal,()=>{});
    if(signal.aborted)throw aborted();
    lastStats={b,method:S.set.method,...result};
  }
  function add(r, src, next) {
    r.tracks.forEach((t,i)=>next.tracks.push(prepared({id:seq++,src,on:true,held:null,...t,holes:t.holes||[]},r.measured?.[i])));
    r.points.forEach(w=>next.points.push({id:seq++,src,...w}));
    if (!next.title) next.title = src.replace(/\.[^.]+$/,'');
  }
  async function batch(files,signal) {
    if(files.reduce((n,f)=>n+f.size,0)>256*1024*1024)throw Error('Choose up to 256 MiB at a time.');
    const got = [], fail = [], notices=[];
    if(files.some(f=>/\.json$/i.test(f.name))){
      try {
        if(files.length!==1 || files[0].size>256*1024*1024) throw Error('Open one project backup up to 256 MiB');
        $('#jobName').textContent=files[0].name;
        const o=await execute({kind:'backup',file:files[0]},signal,v=>bar.value=v);
        if(signal.aborted)throw aborted();
        if(o.version!=='web-15') throw Error('Choose a compatible GPS Area Viewer backup');
        if(!confirm('Replace current tracks and points with this backup? You can undo this.')) return;
        const data=sane(o);snap();S.tracks=data.tracks;S.points=data.points;S.title=data.title;render();fit();toast('Project data restored',true);
       } catch(e){if(signal.aborted)throw e;toast(e.message);}
      return;
    }
    for(const [index,f] of files.entries()) try{
      $('#jobName').textContent=(index+1)+' / '+files.length+' · '+f.name;
      bar.value=index/files.length;
      if(f.size>IO.MAX) throw Error('File exceeds 64 MiB');
      const r=await execute({kind:'import',file:f},signal,v=>bar.value=Math.max(bar.value,(index+v)/files.length));
      if(signal.aborted)throw aborted();
      if(r.skipped) notices.push(r.skipped+' gaps beyond tolerance kept separate');
      if(r.links.length) notices.push(r.links.length+' estimated links shown dashed blue');
      if(r.warnings?.length) notices.push(f.name+' · '+r.warnings.length+' import message(s): '+r.warnings.slice(0,2).join('; '));
      got.push([r,f.name]);
    }catch(e){if(signal.aborted)throw e;fail.push(f.name+': '+e.message);}
    bar.value=1;
    fail.push(...notices);
    if(fail.length) {
      $('#importWarnings').hidden=false;
      $('#importWarnings').open=true;
      $('#importDetails').textContent=[...fail,$('#importDetails').textContent].filter(Boolean).join('\n').slice(0,4000);
    }
    if (got.length) {
      const next={tracks:S.tracks.slice(),points:S.points.slice(),title:S.title};
      got.forEach(([r,name])=>add(r,name,next));
      await analyze(next.tracks,signal);
      if(signal.aborted)throw aborted();
      resetFilters();snap();Object.assign(S,next);render(); fit(got.flatMap(([r]) => r.tracks.map(t => t.pts).concat([r.points.map(w => w.p)]))); }
    const nt = got.reduce((a, [r]) => a + r.tracks.length, 0), np = got.reduce((a, [r]) => a + r.points.length, 0);
    const ok = `Imported ${[nt && plural(nt, 'track'), np && plural(np, 'point')].filter(Boolean).join(' and ')}`;
    toast(fail.length ? (got.length ? ok + '. ' : '') + fail.join(' ') : ok, got.length > 0);
  }
  $('#import').onclick = $('#import2').onclick = () => $('#file').click();
  $('#file').onchange = e => { const f = [...e.target.files]; e.target.value = ''; load(f); };
  let depth = 0; const files = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  addEventListener('dragenter', e => { if (files(e)) { depth++; $('#drop').hidden = false; } });
  addEventListener('dragleave', e => { if (files(e) && --depth <= 0) { depth = 0; $('#drop').hidden = true; } });
  addEventListener('dragover', e => { if (files(e)) e.preventDefault(); });
  addEventListener('drop', e => { if (files(e)) { e.preventDefault(); depth = 0; $('#drop').hidden = true; load([...e.dataTransfer.files]); } });
  /* ---------- Tools ---------- */
  $('#undo').onclick=()=>undo();$('#redo').onclick=()=>undo(true);
  addEventListener('keydown', e => {
    if(document.querySelector('dialog[open]'))return;
    if(!reference.hidden&&e.key==='Escape'){e.preventDefault();closeReference();return;}
    if(cutting&&e.key==='Escape'){cancelCut();return;}
    // While drawing: Escape cancels, Enter (with nothing focused) finishes, and Ctrl+Z removes the last point instead of undoing the project.
    if (pen && !/INPUT|SELECT/.test(e.target.tagName) && !$('#dlg').open) {
      if (e.key === 'Escape') { e.preventDefault(); penCancel(); return; }
      if (e.key === 'Enter' && e.target === document.body) { e.preventDefault(); penFinish(); return; }
    }
    const key=e.key?.toLowerCase();
    if((e.ctrlKey||e.metaKey)&&['y','z'].includes(key)&&!/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)){
      e.preventDefault();undo(key==='y'||e.shiftKey);
    }
  });
  $('#all').onclick = () => { snap(); const on = !S.tracks.some(t => t.on); S.tracks = S.tracks.map(t => ({ ...t, on })); render(); };
  $('#rmsel').onclick = () => { const n = S.tracks.filter(t => t.on).length; snap(); S.tracks = S.tracks.filter(t => !t.on); render(); toast(`Removed ${plural(n, 'track')}`, true); };
  $('#clear').onclick = () => { if(cutting)cancelCut(); $('#importDetails').textContent=''; $('#importWarnings').hidden=true; if(pen) penCancel(); snap(); Object.assign(S, { tracks: [], points: [], title: '',project:'' }); if (pin) { pin.remove(); pin = null; } dismissed = false; render(); saveNow(); toast('Working map cleared', true); };
  $('#tol').onchange = e => { const v = Number(e.target.value.replace(',', '.')); if (v > 0 && v <= 5000) S.set.tol = v; else toast('Enter a gap tolerance between 0 and 5,000 metres.'); e.target.value = S.set.tol; save(); };
  $('#join').onclick = async () => {
    if(pen||task||cutting)return toast('Finish the current operation first.');
    const signal=begin('Joining selected tracks');
    let r;
    try{
      bar.removeAttribute('value');
      r=await execute({kind:'join',tracks:S.tracks},signal,v=>bar.value=v);
      if(signal.aborted)throw aborted();
      r.tracks.forEach((t,i)=>prepared(t,r.measured?.[i]));
      await analyze(r.tracks,signal);
      if(signal.aborted)throw aborted();
    }catch(e){return toast(signal.aborted?'Join cancelled. Map unchanged.':e.message);}
    finally{finish();}
    if (!r.open) return toast('Select at least one open path with two or more points to join.');
    // Only the single selected, reciprocally matched loop may offer a trim.
    const selected=r.tracks.filter(t=>t.on&&!t.closed);
    if(r.crossed===1&&r.open===1&&selected.length===1){
      const original=selected[0],repair=G.endCrossing(original,S.set.tol);
      if(repair){
        const part={closed:true,pts:repair.pts,holes:[]};
        const value=G.measureTrack(part,true,'geodesic');
        const message=[
          'The first and last segments of “'+original.name+'” cross.',
          'Intersection (lat, lon)  '+repair.point.map(x=>x.toFixed(8)).join(', '),
          'Trim '+repair.start.toFixed(2)+' m from the start and '+repair.end.toFixed(2)+' m from the end?',
          'WGS84 estimate  '+fa(value.area)+' · '+fd(value.len),
          'OK creates a polygon copy and switches off the original. Cancel keeps the recorded path open.'
        ].join('\n\n');
        if(confirm(message)){
          const source=S.tracks.find(t=>t.id===original.id);
          if(source)return publish([source],[part],original.name+' · Trimmed boundary');
        }
        return toast('Original path kept open. No points changed.');
      }
    }
    snap(); S.tracks = r.tracks; render(); body.scrollTop = 0;
    const say = [r.closed && `Closed ${plural(r.closed, 'boundary', 'boundaries')}`, r.joined && `Joined ${plural(r.joined, 'longer open path')}`, r.held && `${plural(r.held, 'path')} left open`].filter(Boolean).join('. ');
    toast(say + '.' + (r.crossed ? ' Invalid boundaries were left open.' : ''), true);
  };
  for (const k of ['merge', 'close', 'names', 'labels', 'grid']) { const i = $('#' + k); i.checked = S.set[k]; i.onchange = () => { S.set[k] = i.checked; render();neatSoon(); }; }
  $('#tol').value = S.set.tol;
  // Units only change the numbers on screen, so skip the map redraw.
  for (const [id, src] of [['ua', G.AREA], ['ud', G.DIST]]) { const s = $('#' + id); for (const k in src) s.append(el('option', { value: k, textContent: src[k][1], title: src[k][0] })); s.value = S.set[id]; s.onchange = () => { S.set[id] = s.value; renderRead(); renderLists(); renderExport(); if(S.set.labels)draw();save(); }; }
  for (const k in G.METHODS) { const i = el('input', { type: 'radio', name: 'method', value: k, checked: S.set.method === k, onchange: () => { S.set.method = k; render(); } }); $('#methods').append(el('label', { className: 'opt' }, i, el('span', { textContent: G.METHODS[k].name }, el('small', { textContent: G.METHODS[k].note })))); }
  const boxes = a => $$(`.dms[data-axis=${a}] input`), hem = a => $(`.dms[data-axis=${a}] .hem`);
  const HEM = { N: 'north', S: 'south', E: 'east', W: 'west' }, setHem = (b, h) => { b.textContent = h; b.setAttribute('aria-label', 'Hemisphere: ' + HEM[h]); };
  // Give every DMS box a name (lat-deg, lat-min, lat-sec, lon-deg, ...), so browsers do not flag them as unnamed form fields.
  ['lat', 'lon'].forEach(a => boxes(a).forEach((b, j) => { if (!b.name) b.name = `${a}-${['deg', 'min', 'sec'][j]}`; }));
  const msg = (s, err) => { $('#cmsg').textContent = s; $('#cmsg').classList.toggle('err', !!err); };
  function fill(p) { ['lat', 'lon'].forEach((a, i) => { const d = G.dmsParts(p[i], 2); boxes(a).forEach((b, j) => b.value = j === 2 ? +d[2].toFixed(2) : d[j]); setHem(hem(a), i ? p[1] < 0 ? 'W' : 'E' : p[0] < 0 ? 'S' : 'N'); }); msg('You can paste a full coordinate into any box.'); }
  function coord() {
    // toFixed keeps tiny values like 1e-7 from turning into exponent notation that the parser cannot read.
    const part = a => { const v = boxes(a).map(b => b.value.trim().replace(',', '.')); if (!v[0]) return null; if (v.some(x => x && !/^\d+(\.\d*)?$|^\.\d+$/.test(x))) return null; return v.map(x => (+x || 0).toFixed(10)).join(' ') + ' ' + hem(a).textContent; };
    const a = part('lat'), b = part('lon'), p = a && b && G.parseCoord(`${a} ${b}`);
    if (!p) msg(a && b ? 'Check the values: minutes and seconds go up to 59, latitude to 90, longitude to 180.' : 'Enter degrees for both latitude and longitude, using numbers only.', true); else msg('You can paste a full coordinate into any box.');
    return p;
  }
  $$('.hem').forEach(b => b.onclick = () => setHem(b, { N: 'S', S: 'N', E: 'W', W: 'E' }[b.textContent]));
  $$('.dms input').forEach(i => i.addEventListener('paste', e => { const s = (e.clipboardData || { getData: () => '' }).getData('text').trim(); if (/^\d*[.,]?\d*$/.test(s)) return; e.preventDefault(); const p = G.parseCoord(s); if (p) fill(p); else msg('That isn\u2019t a coordinate. Try 8\u00B037\'07.0"N, 77\u00B005\'55.7"E', true); }));
  // Default names count up from the highest "Point N" in use, so removing a point never causes a repeat.
  const nextPoint = () => Math.max(S.points.length, ...S.points.map(w => +((/^Point (\d+)$/.exec(w.name) || [])[1]) || 0)) + 1;
  $('#coord').onsubmit = e => {
    e.preventDefault(); const p = coord(); if (!p) return; snap(); const name = $('#pname').value.trim() || `Point ${nextPoint()}`;
    S.points = S.points.concat([{ id: seq++, name, p }]); if (pin) { pin.remove(); pin = null; } $('#pname').value = ''; $$('.dms input').forEach(b => b.value = ''); render(); map.setView(p, Math.max(map.getZoom(), 14), { animate: !calm }); toast(`Added ${name}`, true);
  };
  $('#find').onclick = () => { const p = coord(); if (p) { dismissed = true; $('#empty').hidden = true; ping(p, $('#pname').value.trim() || 'Temporary point'); } };
  $('#here').onclick = () => here(fill);
  /* ---------- Selecting and joining points ---------- */
  // Ticked points, in the order they were ticked ("Select all" gives list order).
  const chosen=()=>{const byId=new Map(S.points.map(w=>[w.id,w]));return [...picked].map(id=>byId.get(id)).filter(Boolean);};
  function joinPoints(closed) {
    const list = chosen(), need = closed ? 3 : 2;
    if (list.length < need) return toast(`Tick at least ${need} points to make ${closed ? 'a boundary' : 'a track'}.`);
    const problem=closed && G.validatePolygon(list.map(w=>w.p));
    if(problem) return toast(problem);
    snap(); S.tracks = S.tracks.concat([{ id: seq++, name: closed ? 'Boundary from points' : 'Track from points', src:[...new Set(list.map(w=>w.src).filter(Boolean))].join(' · '), on: true, held: null, closed, holes: [], pts: closed ? G.ring(list.map(w=>w.p.slice())) : list.map(w=>w.p.slice()) }]);
    picked.clear(); tab('tracks', true); render(); toast(`Made ${closed ? 'a boundary' : 'a track'} from ${plural(list.length, 'point')}, joined in the order you ticked them`, true);
  }
  $('#pall').onclick = () => { if (picked.size && picked.size === S.points.length) picked.clear(); else S.points.forEach(w => picked.add(w.id)); renderPoints(); };
  $('#prm').onclick = () => {
    const n = S.points.filter(w => picked.has(w.id)).length; if (!n) return;
    snap(); S.points = S.points.filter(w => !picked.has(w.id)); picked.clear(); render(); toast(`Removed ${plural(n, 'point')}`, true);
  };
  $('#ptrack').onclick = () => joinPoints(false);
  $('#ring').onclick = () => joinPoints(true);
  /* ---------- Drawing and vertex editing ---------- */
  // One "pen" covers three jobs: drawing a track, drawing a polygon, and editing the vertices of an existing track.
  // pen = { mode: 'track' | 'polygon' | 'edit', pts: [[lat, lng], ...], up,
  //   edit only: id, closed, log: [{ k: 'mv' | 'del' | 'ins', i, p }] (newest last), sel (selected vertex or -1),
  //              show (indices of the dots on screen), dots (index -> marker), line / edge / fill (preview layers),
  //              linked waypoint markers and staged positions }
  const BLUE = '#007cc2', sketch = L.featureGroup().addTo(map), rubber = L.polyline([], { color: BLUE, weight: 2.5, dashArray: '4 6', interactive: false });
  const coarse = matchMedia('(pointer:coarse)').matches, GAP = coarse ? 18 : 10; // minimum screen distance between two edit dots
  const nextNum = base => S.tracks.reduce((n,t)=>Math.max(n,+((new RegExp('^' + base + ' (\\d+)$').exec(t.name) || [])[1]) || 0),0) + 1;
  const dotStyle = on => ({ radius: on ? 11 : 8, color: BLUE, weight: 2.5, fillColor: on ? BLUE : '#fff', fillOpacity: 1, interactive: false });
  const ring = () => pen.closed && pen.pts.length > 2 ? pen.pts.concat([pen.pts[0]]) : pen.pts;
  let gesture = null, lastTap = null;
  function penBar() {
    const n = pen.pts.length, edit = pen.mode === 'edit', poly = pen.mode === 'polygon', ms = shutp => G.measureTrack({ pts: pen.pts, holes: [] }, shutp, S.set.method); let s;
    if (edit) {
      s = plural(n, 'point') + (pen.show.length < n ? `, ${pen.show.length} shown` : '') + '. '
        + (coarse ? 'Tap a point to select it. Drag the selected point to move it, or double-tap it to remove it. Double-tap the line to add a point.' : 'Drag a point to move it. Double-click a point to remove it. Double-click the line to add a point.')
        + (pen.positions.size?' Linked waypoints moving: '+pen.positions.size+'.':'')
        + (pen.log.length ? ` ${plural(pen.log.length, 'change')} so far.` : '');
    }
    else if (!n) s = 'Tap the map to place the first point.';
    else if (poly) { if (n < 3) s = `${plural(n, 'point')}. A polygon needs at least 3.`; else if(G.validatePolygon(pen.pts)) s=G.validatePolygon(pen.pts); else { const v = ms(true); s = `${plural(n, 'point')}, ${fa(v.area)}, ${fd(v.len)} around`; } }
    else s = n < 2 ? '1 point. Tap again to continue the line.' : `${plural(n, 'point')}, ${fd(ms(false).len)}`;
    $('#drawmsg').textContent = s; $('.seg').hidden = edit;
    for (const [id, on] of [['#mtrack', pen.mode === 'track'], ['#mpoly', poly], ['#dtrack', pen.mode === 'track'], ['#dpoly', poly]]) $(id).setAttribute('aria-pressed', on);
    $('#dundo').textContent = edit ? 'Undo edit' : 'Undo point';
    $('#dundo').disabled = edit ? !pen.log.length : !n;
    $('#dfinish').disabled = edit ? !pen.log.length : n < (poly ? 3 : 2);
  }
  // Edit preview. The dots are thinned (at least GAP px apart, only those in view) so a 2,500-point track stays light,
  // and they are not interactive: the pointer handlers below do their own hit test on this same list.
  function editRender() {
    const pts = pen.pts, vb = map.getBounds().pad(.1);
    pen.fill = pen.closed ? L.polygon(pts, { stroke: false, fillColor: BLUE, fillOpacity: .18, interactive: false }).addTo(sketch) : null;
    pen.edge = L.polyline(ring(), { smoothFactor:0, color: '#fff', weight: 7, opacity: .9, interactive: false }).addTo(sketch);
    pen.line = L.polyline(ring(), { smoothFactor:0, color: BLUE, weight: 3.5, interactive: false }).addTo(sketch);
    pen.show = []; pen.dots = new Map(); let last = null;
    pts.forEach((p, i) => {
      if (i !== pen.sel && !vb.contains(p)) return;
      const c = map.latLngToContainerPoint(p);
      if (i !== pen.sel && last && Math.abs(c.x - last.x) + Math.abs(c.y - last.y) < GAP) return;
      last = c; pen.show.push(i); pen.dots.set(i, L.circleMarker(p, dotStyle(i === pen.sel)).addTo(sketch));
    });
    syncMarkers();penBar();
  }
  function penRender() {
    sketch.clearLayers(); rubber.setLatLngs([]);
    if (!pen) return;
    buttons();save();
    if (pen.mode === 'edit') return editRender();
    const { pts, mode } = pen, poly = mode === 'polygon', path = poly && pts.length > 2 ? pts.concat([pts[0]]) : pts;
    if (poly && pts.length > 2) L.polygon(pts, { stroke: false, fillColor: BLUE, fillOpacity: .18, interactive: false }).addTo(sketch);
    L.polyline(path, { color: '#fff', weight: 7, opacity: .9, interactive: false }).addTo(sketch);
    L.polyline(path, { color: BLUE, weight: 3.5, interactive: false }).addTo(sketch);
    pts.forEach((p, i) => (i===pts.length-1||i%Math.max(1,Math.ceil(pts.length/200))===0)&&L.circleMarker(p, { radius: poly && i === 0 ? 8 : 5, color: BLUE, weight: 2.5, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(sketch));
    rubber.addTo(sketch); penBar();
  }
  function penStart(mode, t) {
    if(cutting)return toast('Finish the active operation first.');
    if (pen) {
      if (pen.mode === 'edit' || mode === 'edit') return toast('Finish or cancel the current edit first.');
      pen.mode = mode; return penRender(); // switching between track and polygon keeps the points
    }
    pen = { mode, pts: [], id: null, closed: false, future:[], log: [], sel: -1, show: [], dots: new Map(), line: null, edge: null, fill: null, up: isUp() };
    lastTap = null;
    if (mode === 'edit') { pen.original=t; pen.baseLinks=G.vertexLinks(t,S.points); pen.linkedIds=new Set(pen.baseLinks.values()); pen.id = t.id; pen.pts = t.pts.map(p => p.slice()); pen.closed = t.closed; }
    map.doubleClickZoom.disable(); $('#map').classList.add('drawing'); $('#drawbar').hidden = false; showEmpty(); draw();
    if (small.matches) height(0); // give the map the whole screen while drawing
    if (mode === 'edit') setTimeout(() => { if (pen) fit([t.pts]); }, 260);
    penRender();
  }
  function penStop() {
    if (!pen) return; gestureEnd(false); const up = pen.up; pen = null;buttons();save();
    sketch.clearLayers(); rubber.setLatLngs([]); map.doubleClickZoom.enable(); $('#map').classList.remove('drawing'); $('#drawbar').hidden = true;
    ['#dtrack', '#dpoly'].forEach(s => $(s).setAttribute('aria-pressed', 'false'));
    showEmpty(); draw();
    if (up && small.matches && !isUp()) height(OPEN_H);
  }
  function penCancel() { if (!pen) return; const edit = pen.mode === 'edit'; penStop(); toast(edit ? 'Edit cancelled' : 'Drawing cancelled'); }
  function penUndo() {
    if (!pen) return;
    lastTap=null;
    if (gesture) return gestureEnd(true); // a vertex is mid-drag: undo just puts it back
    if (pen.mode === 'edit') {
      const r = pen.log.pop(); if (!r) return;
      pen.future.push({...r,next:pen.pts[r.i]});
      if (r.k === 'mv') pen.pts[r.i] = r.p;
      else if (r.k === 'ins') pen.pts.splice(r.i, 1);
      else pen.pts.splice(r.i, 0, r.p); // 'del'
      pen.sel = -1;
    } else if(pen.pts.length) pen.future.push(pen.pts.pop());
    penRender();
  }
  function penRedo(){
    if(!pen||gesture||!pen.future.length)return;
    lastTap=null;const r=pen.future.pop();
    if(pen.mode!=='edit')pen.pts.push(r);
    else{
      if(r.k==='mv')pen.pts[r.i]=r.next;
      else if(r.k==='ins')pen.pts.splice(r.i,0,r.p);
      else pen.pts.splice(r.i,1);
      pen.log.push({k:r.k,i:r.i,p:r.p});pen.sel=-1;
    }
    penRender();
  }
  function penRemove(i) {
    const min = pen.closed ? 3 : 2;
    if (pen.pts.length <= min) return toast(`${pen.closed ? 'A boundary' : 'A track'} needs at least ${min} points.`);
    pen.future.length=0;pen.log.push({ k: 'del', i, p: pen.pts.splice(i, 1)[0] }); pen.sel = -1; penRender();
  }
  function penFinish() {
    if (!pen) return; gestureEnd(true); const { mode, pts } = pen, poly = mode === 'polygon';
    if (mode === 'edit') {
      const id = pen.id;
      if (!S.tracks.some(t => t.id === id)) { penStop(); return toast('That track is no longer in the list, so nothing was changed.'); }
      if (!pen.log.length) { penStop(); return toast('No changes were made.'); }
      const old=S.tracks.find(t=>t.id===id);
      if(old!==pen.original) return toast('Track changed. Cancel and reopen the edit.');
      const problem=old.closed && G.validatePolygon(pts,old.holes);
      if(problem) return toast(problem);
      const what = editSummary();
      snap();
      S.points=S.points.map(w=>pen.positions.has(w.id)?{...w,p:pen.positions.get(w.id).slice()}:w);
      S.tracks = S.tracks.map(t => t.id === id ? { ...t, elevations:undefined, pts:t.closed?G.ring(pts):pts, links:[] } : t); penStop(); render();
      return toast(`Edited the track: ${what}`, true);
    }
    if (pts.length < (poly ? 3 : 2)) return toast(poly ? 'A polygon needs at least 3 points.' : 'A track needs at least 2 points.');
    if(poly && G.validatePolygon(pts)) return toast(G.validatePolygon(pts));
    const base = poly ? 'Drawn polygon' : 'Drawn track', name = `${base} ${nextNum(base)}`;
    snap(); S.tracks = S.tracks.concat([{ id: seq++, name, src: '', on: true, held: null, closed: poly, holes: [], pts:poly?G.ring(pts):pts }]);
    penStop(); tab('tracks', true); render(); toast(`Added ${name}`, true);
  }
  map.on('click', e => { if(cutting)return cutPoint(e);if (!pen) return; if (pen.mode === 'edit') return; const p = e.latlng.wrap(); pen.future.length=0;pen.pts.push([p.lat, p.lng]); penRender(); });
  // Rubber band from the last point to the pointer (mouse only; touch has no hover).
  map.on('mousemove', e => { if (pen && pen.mode !== 'edit' && pen.pts.length) rubber.setLatLngs([pen.pts[pen.pts.length - 1], e.latlng]); });
  map.on('mouseout', () => rubber.setLatLngs([]));
  // After a pan or zoom, the set of dots that fit on screen changes.
  map.on('moveend', () => { if (pen && pen.mode === 'edit' && !(gesture && gesture.active)) penRender(); });
  $('#dtrack').onclick = $('#mtrack').onclick = () => penStart('track');
  $('#dpoly').onclick = $('#mpoly').onclick = () => penStart('polygon');
  $('#dundo').onclick = penUndo; $('#dfinish').onclick = penFinish; $('#dcancel').onclick = penCancel;
  /* Vertex gestures (edit mode only). Pointer events on the map container, so mouse, touch and pen behave the same.
     Mouse: press on a dot and drag to move it. Touch: tap a dot to select it, then drag the selected one; any other touch pans the map.
     Click or tap alone never deletes. A second click or tap on the same dot within 400 ms does. */
  const mapEl = map.getContainer(), at = e => map.mouseEventToContainerPoint(e);
  function nearest(c, r) {
    let best = -1, d = r * r;
    for (const i of pen.show) { const q = map.latLngToContainerPoint(pen.pts[i]), k = (q.x - c.x) ** 2 + (q.y - c.y) ** 2; if (k <= d) { d = k; best = i; } }
    return best;
  }
  function applyMove() {

    const g = gesture; if (!g) return; g.raf = 0; if (!g.next) return;
    const ll = map.containerPointToLatLng(g.next.add(g.off)).wrap(); g.next = null;
    pen.pts[g.i] = [Math.max(-85, Math.min(85, ll.lat)), ll.lng];
    const r = ring(); pen.line.setLatLngs(r); pen.edge.setLatLngs(r); if (pen.fill) pen.fill.setLatLngs(pen.pts);
    const link=pen.activeLinks.get(g.i);
    if(link)pen.markers.get(link.id)?.setLatLng(pen.pts[g.i]);
    const d = pen.dots.get(g.i); if (d) d.setLatLng(pen.pts[g.i]);
  }
  // Ends the current gesture. revert = true puts a half-dragged vertex back where it was.
  function gestureEnd(revert) {
    const g = gesture; if (!g) return; gesture = null; cancelAnimationFrame(g.raf);
    if (g.grab) { map.dragging.enable(); try { mapEl.releasePointerCapture(g.id); } catch (x) { /* already released */ } }
    if (revert && g.active && pen) { pen.pts[g.i] = g.from; penRender(); }
  }
  function editTap(g,c){
    if(nearest(c,g.touchy?22:10)!==g.i){lastTap=null;return;}
    const hit=g.i<0?G.segmentHit(pen.pts.map(p=>map.latLngToContainerPoint(p)),pen.closed,c,g.touchy?18:12):null;
    if(g.i<0&&!hit){lastTap=null;return;}
    const next={target:g.i>=0?'v'+g.i:'s'+hit.j,type:g.type,x:c.x,y:c.y,time:Date.now()};
    const twice=G.doubleHit(lastTap,next);
    lastTap=twice?null:next;
    if(g.i>=0){
      if(twice)return penRemove(g.i);
      pen.sel=g.i;penRender();return;
    }
    if(!twice)return;
    if(hit.vertex!==null){
      pen.sel=hit.vertex;penRender();return;
    }
    // Interpolate the original coordinates, avoiding pixel-rounding drift.
    const a=pen.pts[hit.j],b=pen.pts[hit.k];
    const ll=a.map((v,i)=>v+(b[i]-v)*hit.t);
    penInsert(hit.j+1,ll);
  }
  map.on('movestart',()=>{lastTap=null;});
  mapEl.addEventListener('pointerdown', e => {
    if (!pen || pen.mode !== 'edit' || e.target.closest('.leaflet-control')) return;
    if (gesture) { lastTap=null;const same = e.pointerId === gesture.id; gestureEnd(true); if (!same) return; } // a second finger cancels a drag
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const touchy = e.pointerType !== 'mouse', c = at(e), i = nearest(c, touchy ? 22 : 10);
    gesture = { id: e.pointerId, type:e.pointerType, c, i, touchy, grab: i >= 0 && (!touchy || i === pen.sel), moved: false, active: false, off: null, from: null, next: null, raf: 0 };
    if (gesture.grab) {
      const q = map.latLngToContainerPoint(pen.pts[i]); gesture.off = L.point(q.x - c.x, q.y - c.y);
      // Pause map panning before Leaflet's own mousedown/touchstart listeners run, so this drag moves the vertex and not the map.
      map.dragging.disable(); try { mapEl.setPointerCapture(e.pointerId); } catch (x) { /* not capturable */ } e.preventDefault();
    }
  }, true);
  mapEl.addEventListener('pointermove', e => {
    const g = gesture; if (!g || e.pointerId !== g.id) return; const c = at(e);
    if (!g.moved && Math.hypot(c.x - g.c.x, c.y - g.c.y) > (g.touchy ? 8 : 4)) { lastTap=null; g.moved = true; if (g.grab) { g.active = true; g.from = pen.pts[g.i]; } }
    if (g.active) { g.next = c; if (!g.raf) g.raf = requestAnimationFrame(applyMove); }
  });
  mapEl.addEventListener('pointerup', e => {
    const g = gesture; if (!g || e.pointerId !== g.id) return;
    if (g.active) { cancelAnimationFrame(g.raf); g.next = at(e); applyMove(); gestureEnd(false); pen.future.length=0;pen.log.push({ k: 'mv', i: g.i, p: g.from }); pen.sel = g.i; penRender(); return; }
    gestureEnd(false);
    const c=at(e);
    if(g.moved||g.c.distanceTo(c)>(g.touchy?8:4)){lastTap=null;return;}
    editTap(g,c);
  });
  mapEl.addEventListener('pointercancel', e => { lastTap=null; if (gesture && e.pointerId === gesture.id) gestureEnd(true); });
  // i is the index the new vertex will have. Selecting it makes it draggable straight away.
  function penInsert(i, p) {
    pen.pts.splice(i, 0, p.slice()); pen.future.length=0;pen.log.push({ k: 'ins', i, p: p.slice() });
    pen.sel = i; lastTap = null; penRender();
  }
  // "2 moves, 1 removal, 3 insertions" for the Finish toast. Call before penStop() clears pen.
  function editSummary() {
    const c = { mv: 0, del: 0, ins: 0 }, parts = [];
    pen.log.forEach(r => { c[r.k]++; });
    if (c.mv) parts.push(plural(c.mv, 'move'));
    if (c.del) parts.push(plural(c.del, 'removal'));
    if (c.ins) parts.push(plural(c.ins, 'insertion'));
    return parts.join(', ');
  }
  /* ---------- Export ---------- */
  $('#title').oninput = e => { S.title = e.target.value; buttons();save(); };
  async function output(id, share, hint = '') {
    const t = totals(), tr = t.on, name = title(), file = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 100);
    if(pen) throw Error('Finish or cancel drawing before exporting');
    G.assertValid(tr);
    if(t.error && ['pdf','png'].includes(id)) throw Error(t.error);
    const d = () => ({ title: name, paper:$('#paper').value,scale:$('#mapScale').value,orientation:$('#orientation').value,author:$('#author').value.trim(),note:$('#surveyNote').value.trim(),labels:$('#pdfLabels').checked, multi:t.b.length>1, overlap:fa(t.overlap), gross:fa(t.gross), points: S.points, names: S.set.names, area: fa(t.area), perim: fd(t.perim), openLen: t.o.length ? fd(t.open) : '', method: G.METHODS[S.set.method].name, date: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }), tracks: tr.map(x => ({ ...x, virtual: virtual(x), value: shut(x)?fa(m(x).area):fd(m(x).len) })) });
    let data, ext = id, type, note = '';
    if (id === 'pdf') { data = await Sheet.sketch(d()); type = 'application/pdf'; }
    else if (id === 'png') {
      if(active)throw Error('Switch to OpenStreetMap, Esri Satellite or Terrain for PNG export. PDF sketches are available here.');
      toast('Making the map image\u2026'); const r = await Sheet.image(d(), LAYERS[S.set.layer]); data = r.blob; type = 'image/png';
      if (!r.tiles) note = ' without a map background, which could not be loaded';
      else if (r.partial) note = ', but some map tiles did not load, so the background has gaps';
    }
    else if(id==='csv'||id==='xlsx'){
      const rows=Table.rows(tr,S.points);
      data=id==='csv'?Table.csv(rows):await Table.xlsx(rows);
      type=id==='csv'?'text/csv;charset=utf-8':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    }
    else if (id === 'kml') { data = IO.toKML(name, tr, S.points); type = 'application/vnd.google-earth.kml+xml'; }
    else if (id === 'kmz') { data = await IO.toKMZ(name, tr, S.points); type = 'application/vnd.google-earth.kmz'; }
    else { data = await IO.toSHP(file, tr, S.points, S.set.method); type = 'application/zip'; ext = 'zip'; }
    const f = new File([data], `${file}.${ext}`, { type });
    if (share) { try { await navigator.share({ files: [f], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = el('a', { href: URL.createObjectURL(f), download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast(`Saved ${f.name}${note}${hint}`);
  }
  /* ---------- Panel, tabs, theme ---------- */
  const panel = $('#panel'), body = $('#body'), TABS = ['tracks', 'measure', 'points', 'export'];
  // Open height of the bottom sheet. Browsers without dvh get the vh version.
  const OPEN_H = window.CSS && CSS.supports && CSS.supports('height', '1dvh') ? 'clamp(150px,100dvh - 400px,34dvh)' : 'clamp(150px,100vh - 400px,34vh)';
  const height = h => { panel.style.setProperty('--h', typeof h === 'number' ? h + 'px' : h); const up = h !== 0; body.inert = !up && small.matches; $('#grip').setAttribute('aria-expanded', up); };
  small.addEventListener('change', () => height(OPEN_H));
  const isUp = () => body.offsetHeight > 20;
  function tab(id, openPanel) {
    S.set.tab = id; for (const t of TABS) { const b = $('#t-' + t), on = t === id; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $('#p-' + t).hidden = !on; }
    if (openPanel && !isUp()) height(OPEN_H); save();
  }
  TABS.forEach((t, i) => { const b = $('#t-' + t);
    b.onclick = () => { if (small.matches && S.set.tab === t && isUp()) height(0); else { if (S.set.tab !== t) body.scrollTop = 0; tab(t, true); } };
    b.onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: 3 }[e.key]; if (d) { const n = TABS[(i + d) % 4]; tab(n, true); $('#t-' + n).focus(); } }; });
  const grip = $('#grip'); let drag = null;
  grip.onpointerdown = e => { drag = { y: e.clientY, h: body.offsetHeight, moved: false }; grip.setPointerCapture(e.pointerId); };
  grip.onpointermove = e => { if (!drag) return; const dy = drag.y - e.clientY; if (Math.abs(dy) > 5) drag.moved = true; if (drag.moved) { panel.classList.add('drag'); height(Math.max(1, Math.min(innerHeight * .62, drag.h + dy))); } };
  grip.onpointerup = grip.onpointercancel = () => { panel.classList.remove('drag'); if (drag && drag.moved) { const h = body.offsetHeight; if (h < 90) height(0); grip.dataset.skip = '1'; setTimeout(() => delete grip.dataset.skip, 50); } drag = null; };
  grip.onclick = () => { if (!grip.dataset.skip) height(isUp() ? 0 : OPEN_H); };
  const root = document.documentElement;
  function setTheme(next) {
    // Only 'light' and 'dark' are real overrides; anything else (a stale or edited value) means 'auto'.
    const cur = root.dataset.theme, now = cur === 'light' || cur === 'dark' ? cur : 'auto', t = next ? { auto: 'light', light: 'dark', dark: 'auto' }[now] : now;
    if (t === 'auto') delete root.dataset.theme; else root.dataset.theme = t;
    try { if (t === 'auto') localStorage.removeItem('gav-theme'); else localStorage.setItem('gav-theme', t); } catch (e) { /* not kept */ }
    const b = $('#theme'), s = { auto: 'Theme: match device', light: 'Theme: light', dark: 'Theme: dark' }[t]; b.querySelector('use').setAttribute('href', '#i-' + t); b.title = s; b.setAttribute('aria-label', s);
    const bg = getComputedStyle(document.body).backgroundColor; $$('meta[name=theme-color]').forEach(m => { m.content = bg; }); neatSoon(); if (next) toast(s);
  }
  $('#theme').onclick = () => setTheme(true);
  $('#about').onclick = () => { const d = $('#dlg'); if (!d.open) d.showModal(); };
  setTheme(); setLayer(S.set.layer); tab(TABS.includes(S.set.tab) ? S.set.tab : 'tracks'); if (!S.tracks.length && !S.points.length && small.matches) height(0);
  render();
  const d=restored?.drawing;
  if(d&&Array.isArray(d.pts)&&d.pts.every(G.coordOK)&&['edit','polygon','track'].includes(d.mode)&&
     (d.mode!=='edit'||(S.tracks[d.index]&&Array.isArray(d.log)&&d.pts.length>=2))){
    penStart(d.mode,S.tracks[d.index]);pen.pts=d.pts;pen.log=d.log||[];penRender();toast('Recovered unfinished drawing');
  }else if(restored&&(S.tracks.length||S.points.length))toast('Recovered working map');
  window.gavStarted='web-18.2';
})();
