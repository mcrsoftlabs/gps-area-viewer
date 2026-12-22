/* Measurement, joining and coordinate parsing. No DOM access.
   A point is [lat, lon] in WGS 84 degrees.
   A track is {id, name, src, pts, holes, closed, on, held}. Tracks are never mutated. */
(function (root) {
  'use strict';
  const GL = root.geodesic || root.GeographicLib || (typeof require === 'function' && require('../vendor/geographiclib.js'));
  if (!GL || !GL.Geodesic || !GL.Geodesic.WGS84) throw new Error('GeographicLib is not loaded. Check vendor/geographiclib.js.');
  const RAD = Math.PI / 180, A = 6378137, F = 1 / 298.257223563;
  /* Spherical methods use the WGS 84 equatorial radius, as Google's geometry library does. */
  const R = 6378137;


  const METHODS = {
    geodesic: { name: 'WGS 84 Geodesic (Google Earth)', note: 'Measures on the WGS 84 ellipsoid. The best choice for most work.' },
    utm43: { name: 'UTM Zone 43N (Planar)', note: 'Flat-grid measurement in EPSG:32643, for data between 72\u00B0 E and 78\u00B0 E.' },
    sphere: { name: 'Spherical 2D (Approximate)', note: 'Treats the Earth as a sphere. Expect area to differ by up to about 0.7%.' },
    hybrid: { name: 'Google Earth Hybrid', note: 'Spherical area with geodesic perimeter.' }
  };
  const AREA = { ha: ['Hectares', 'ha', 1e4], ac: ['Acres', 'ac', 4046.8564224], cent: ['Cents', 'cents', 40.468564224], m2: ['Square metres', 'm\u00B2', 1], km2: ['Square kilometres', 'km\u00B2', 1e6], ft2: ['Square feet', 'ft\u00B2', 0.09290304] };
  const DIST = { km: ['Kilometres', 'km', 1000], m: ['Metres', 'm', 1], mi: ['Miles', 'mi', 1609.344], ft: ['Feet', 'ft', 0.3048] };


  /* Transverse Mercator, Kruger series to n^4 */
  const n = F / (2 - F), n2 = n * n, n3 = n2 * n, n4 = n3 * n, E = 2 * Math.sqrt(n) / (1 + n);
  const AA = A / (1 + n) * (1 + n2 / 4 + n4 / 64);
  const AL = [n / 2 - 2 / 3 * n2 + 5 / 16 * n3 + 41 / 180 * n4, 13 / 48 * n2 - 3 / 5 * n3 + 557 / 1440 * n4, 61 / 240 * n3 - 103 / 140 * n4, 49561 / 161280 * n4];
  function tm(lat, lon, lon0, k) {
    const s = Math.sin(lat * RAD), l = (lon - lon0) * RAD;
    const t = Math.sinh(Math.atanh(s) - E * Math.atanh(E * s));
    const xi = Math.atan2(t, Math.cos(l)), et = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
    let x = et, y = xi;
    for (let j = 1; j <= 4; j++) {
      x += AL[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * et);
      y += AL[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * et);
    }
    return [k * AA * x, k * AA * y];
  }
  const utm43 = p => { const q = tm(p[0], p[1], 75, 0.9996); return [q[0] + 500000, q[1]]; };
  /* True if a point lies inside UTM zone 43 north (72 to 78 degrees E, equator to 84 N). */
  const inZone43 = p => !!p && p[1] >= 72 && p[1] <= 78 && p[0] >= 0 && p[0] <= 84;


  const dist = (a, b) => GL.Geodesic.WGS84.Inverse(a[0], a[1], b[0], b[1], GL.Geodesic.DISTANCE).s12;
  function hav(a, b) {
    const s = Math.sin((b[0] - a[0]) * RAD / 2), t = Math.sin((b[1] - a[1]) * RAD / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s * s + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * t * t)));
  }
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  /* Ring without the repeated last point */
  function ring(pts) { let e = pts.length; while (e > 1 && same(pts[0], pts[e - 1])) e--; return pts.slice(0, e); }


  function geodesic(pts, closed, signed=false) {
    const p = GL.Geodesic.WGS84.Polygon(!closed);
    for (const q of pts) p.AddPoint(q[0], q[1]);
    const r = p.Compute(false, true);
    return { area: closed ? (signed?r.area:Math.abs(r.area)) : 0, len: r.perimeter };
  }
  function sphere(pts, closed, signed=false) {
    let a = 0, len = 0;
    for (let i = closed ? 0 : 1; i < pts.length; i++) {
      const p = pts[i ? i - 1 : pts.length - 1], q = pts[i];
      len += hav(p, q);
      const t = Math.tan(p[0] * RAD / 2) , u = Math.tan(q[0] * RAD / 2);
      a += 2 * Math.atan2(Math.tan((q[1] - p[1]) * RAD / 2) * (t + u), 1 + t * u);
    }
    return { area: closed ? (signed?-a:Math.abs(a)) * R * R : 0, len };
  }
  function planar(pts, closed, signed=false) {
    const m = pts.map(utm43), o = m[0] || [0, 0];
    let a = 0, len = 0;
    for (let i = closed ? 0 : 1; i < m.length; i++) {
      const p = m[i ? i - 1 : m.length - 1], q = m[i];
      len += Math.hypot(q[0] - p[0], q[1] - p[1]);
      a += (p[0] - o[0]) * (q[1] - o[1]) - (q[0] - o[0]) * (p[1] - o[1]);
    }
    return { area: closed ? (signed?a:Math.abs(a)) / 2 : 0, len };
  }
  function measure(pts, closed, method) {
    if (!Object.prototype.hasOwnProperty.call(METHODS, method)) method = 'geodesic';
    if (pts.length < 2) return { area: 0, len: 0 };
    if (closed && pts.length < 3) closed = false; // fewer than 3 points cannot enclose an area
    if (method === 'utm43') return planar(pts, closed);
    if (method === 'sphere') return sphere(pts, closed);
    const g = geodesic(pts, closed);
    if (method === 'hybrid') g.area = sphere(pts, closed).area;
    return g;
  }
  /* Enclaves are subtracted from area and their edges added to the perimeter. */
  function measureTrack(t, closed, method) {
    if(closed) assertValid([{...t,closed:true}]);
    let pts = closed ? ring(t.pts) : t.pts;

    const m = measure(pts, closed, method);
    if (closed) {
      for (const h of t.holes || []) {
        const r = ring(h);
        if (r.length < 3) continue;
        const k = measure(r, true, method);
        m.area -= k.area; m.len += k.len;
      }
      m.area = Math.max(0, m.area);
    }
    return m;
  }


  /* True if any two non-adjacent edges of the ring cross or touch. */
  function selfIntersects(pts) {
    const r = ring(pts).filter((p, i, a) => !i || !same(p, a[i - 1])), N = r.length;
    if (N < 4) return false;
    const c = Math.cos(r[0][0] * RAD), P = r.map(p => [(p[1] - r[0][1]) * c, p[0] - r[0][0]]);
    const seg = P.map((p, i) => { const q = P[(i + 1) % N]; return { i, p, q, a: Math.min(p[0], q[0]), b: Math.max(p[0], q[0]), c: Math.min(p[1], q[1]), d: Math.max(p[1], q[1]) }; }).sort((x, y) => x.a - y.a);
    const o = (p, q, s) => Math.sign((q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]));
    const on = (p, q, s) => Math.min(p[0], q[0]) <= s[0] && s[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= s[1] && s[1] <= Math.max(p[1], q[1]);
    for (let i = 0; i < N; i++) {
      const s = seg[i];
      for (let j = i + 1; j < N && seg[j].a <= s.b; j++) {
        const t = seg[j];
        if (t.c > s.d || t.d < s.c) continue;
        const g = Math.abs(s.i - t.i);
        if (g === 1 || g === N - 1) continue;
        const a = o(s.p, s.q, t.p), b = o(s.p, s.q, t.q), d = o(t.p, t.q, s.p), e = o(t.p, t.q, s.q);
        if (a !== b && d !== e) return true;
        if ((!a && on(s.p, s.q, t.p)) || (!b && on(s.p, s.q, t.q)) || (!d && on(t.p, t.q, s.p)) || (!e && on(t.p, t.q, s.q))) return true;
      }
    }
    return false;
  }


  // Local WGS84 topology. Work with differences to retain small parcel precision.
  const coordOK = p => Array.isArray(p) && p.length === 2 &&
    p.every(Number.isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
  const cross = (a,b,p) => (b[1]-a[1])*(p[0]-a[0]) - (b[0]-a[0])*(p[1]-a[1]);
  const orient = (a,b,p) => {
    const d = cross(a,b,p);
    return Math.abs(d) <= 1e-13 * (Math.abs(b[1]-a[1])+Math.abs(b[0]-a[0])) ? 0 : Math.sign(d);
  };
  function inside(p,r) {
    let yes=false;
    for(let i=0,j=r.length-1;i<r.length;j=i++) {
      const a=r[i],b=r[j];
      if ((a[0]>p[0]) !== (b[0]>p[0]) &&
          p[1] < a[1]+(p[0]-a[0])*(b[1]-a[1])/(b[0]-a[0])) yes=!yes;
    }
    return yes;
  }
  function ringsMeet(rings) {
    const edges=[];
    rings.forEach((r,k)=>r.forEach((a,i)=>{
      const b=r[(i+1)%r.length];
      edges.push({a,b,i,k,l:Math.min(a[1],b[1]),h:Math.max(a[1],b[1]),s:Math.min(a[0],b[0]),n:Math.max(a[0],b[0])});
    }));
    edges.sort((a,b)=>a.l-b.l);
    for(let i=0;i<edges.length;i++){
      const e=edges[i];
      for(let j=i+1;j<edges.length && edges[j].l<=e.h;j++){
        const f=edges[j];
        if(f.s>e.n || e.s>f.n) continue;
        const gap=Math.abs(e.i-f.i);
        if(e.k===f.k && (gap===1 || gap===rings[e.k].length-1)) continue;
        if(orient(e.a,e.b,f.a)*orient(e.a,e.b,f.b)<=0 &&
           orient(f.a,f.b,e.a)*orient(f.a,f.b,e.b)<=0) return true;
      }
    }
    return false;
  }
  function validatePolygon(pts,holes=[]) {
    if(!Array.isArray(holes)) return 'Invalid hole list';
    const rings=[];
    for(const raw of [pts,...holes]) {
      if(!Array.isArray(raw) || !raw.every(coordOK)) return 'Invalid coordinates';
      const r=ring(raw), n=r.length;
      if(n<3) return 'At least three distinct points required';
      const seen=new Set();
      let twice=0;
      for(let i=0;i<n;i++){
        const a=r[(i+n-1)%n],b=r[i],c=r[(i+1)%n];
        const key=b.join(',');
        if(seen.has(key)) return 'Duplicate vertex';
        seen.add(key);
        if(Math.abs(a[1]-b[1])>180) return 'Split boundaries at the date line';
        if(!orient(a,b,c) && (a[0]-b[0])*(c[0]-b[0])+(a[1]-b[1])*(c[1]-b[1])>0)
          return 'Overlapping or collinear edges';
        twice+=cross(r[0],b,c);
      }
      if(Math.abs(twice)<1e-16) return 'Zero area or crossing edges';
      rings.push(r);
    }
    if(ringsMeet(rings)) return 'Edges cross or touch';
    for(let i=1;i<rings.length;i++) {
      if(!inside(rings[i][0],rings[0])) return 'Hole outside boundary';
      for(let j=1;j<i;j++) if(inside(rings[i][0],rings[j])||inside(rings[j][0],rings[i]))
        return 'Nested or overlapping holes';
    }
    return '';
  }
  function assertValid(tracks) {
    for(const t of tracks) if(t.closed || t.virtual) {
      const error=validatePolygon(t.pts,t.holes);
      if(error) throw Error(t.name + ': ' + error);
    }
  }

  // Divide at vertices and crossings. Within a slab the vertical order is
  // fixed. Even/odd membership handles holes regardless of winding.
  function coverage(tracks,method) {
    assertValid(tracks);
    const areas=tracks.map(t=>measureTrack(t,true,method).area);
    const gross=areas.reduce((a,b)=>a+b,0);
    let overlap=0, excess=0;
    // Sweep sorted extents so distant parcels never enter the edge analysis.
    const boxes=tracks.map((t,id)=>({...bounds([t.pts]),id})).sort((a,b)=>a.w-b.w);
    const candidates=new Set();
    for(let i=0;i<boxes.length;i++){
      const a=boxes[i];
      for(let j=i+1;j<boxes.length&&boxes[j].w<a.e;j++){
        const b=boxes[j];
        if(a.s<b.n&&a.n>b.s){candidates.add(a.id);candidates.add(b.id);}
      }
    }
    const cuts=new Set(), edges=[];
    tracks.forEach((t,id)=>{
      if(!candidates.has(id))return;
      for(const raw of [t.pts,...(t.holes||[])]) {
        const r=ring(raw);
        r.forEach((p,i)=>{
          const q=r[(i+1)%r.length]; cuts.add(p[1]);
          if(p[1]===q[1]) return;
          const [a,b]=p[1]<q[1]?[p,q]:[q,p];
          edges.push({id,l:a[1],h:b[1],y:x=>a[0]+(b[0]-a[0])*((x-a[1])/(b[1]-a[1]))});
        });
      }
    });
    edges.sort((a,b)=>a.l-b.l);
    let budget=5000000;
    for(let i=0;i<edges.length;i++){
      const a=edges[i];
      for(let j=i+1;j<edges.length && edges[j].l<a.h;j++){
        if(--budget<0) throw Error('Select fewer boundaries to analyse overlap');
        const b=edges[j]; if(a.id===b.id) continue;
        const l=b.l,h=Math.min(a.h,b.h), u=a.y(l)-b.y(l),v=a.y(h)-b.y(h);
        if(u*v<0) cuts.add(l+(h-l)*u/(u-v));
      }
    }
    const xs=[...cuts].sort((a,b)=>a-b);
    // Remove artificial vertices introduced by slab cuts along the same edge.
    // For geodesic edges a straight line in longitude/latitude has curvature.
    const metric=method==='utm43'?planar:method==='sphere'||method==='hybrid'?sphere:geodesic;
    function correction(e,start,end,side,count) {
      const last=e[side];
      if(!last || last.x!==start[1] || last.count!==count){
        e[side]={start,x:end[1],count};
        return 0;
      }
      last.x=end[1];
      return metric([last.start,end,start],true,true).area;
    }
    let active=[], next=0;
    for(let i=1;i<xs.length;i++){
      const l=xs[i-1],h=xs[i],x=(l+h)/2;
      active=active.filter(e=>e.h>l);
      while(next<edges.length && edges[next].l<=l) active.push(edges[next++]);
      if((budget-=active.length)<0) throw Error('Select fewer boundaries to analyse overlap');
      active.sort((a,b)=>a.y(x)-b.y(x));
      const members=new Set();
      for(let j=0;j<active.length;j++){
        const a=active[j],b=active[j+1];
        if(!members.delete(a.id)) members.add(a.id);
        if(members.size<2 || !b || b.y(x)-a.y(x)<1e-13) continue;
        const cell=[[a.y(l),l],[a.y(h),h],[b.y(h),h],[b.y(l),l]];
        const count=members.size-1;
        const area=metric(cell,true,true).area;
        overlap+=area+correction(a,cell[0],cell[1],'floor',1)-correction(b,cell[3],cell[2],'roof',1);
        excess+=count*(area+correction(a,cell[0],cell[1],'lower',count)-correction(b,cell[3],cell[2],'upper',count));
      }
      if(members.size) throw Error('Cannot resolve boundary intersections');
    }
    const net=Math.max(areas.reduce((m,a)=>Math.max(m,a),0),gross-excess);
    if(!Number.isFinite(net)) throw Error('Change calculation method');
    return {gross,overlap:Math.min(net,overlap),net,excess:gross-net};
  }

  /* Join open tracks end to end.
     Two ends pair only if each is the other's one and only candidate within the
     tolerance. Anything else stays open and carries a `held` reason, which also
     stops the "close open paths" setting from inventing an area for it. */
  // Spatial hash of unit-sphere chords. 6,300 km is below either WGS84
  // curvature radius, so eligible ends are in the same or adjacent cells
  // even across the date line or at the poles. Confirm by geodesic distance.
  function* neighbors(ends,tol){
    const cells=new Map(), scale=6300000/Math.max(.01,tol);
    for(let i=0;i<ends.length;i++){
      const [lat,lon]=ends[i].p, a=lat*RAD,b=lon*RAD,r=Math.cos(a)*scale;
      const x=Math.floor(r*Math.cos(b)),y=Math.floor(r*Math.sin(b)),z=Math.floor(scale*Math.sin(a));
      for(let u=x-1;u<=x+1;u++) for(let v=y-1;v<=y+1;v++) for(let w=z-1;w<=z+1;w++){
        const group=cells.get(u+','+v+','+w);
        if(group) for(const j of group) yield [j,i];
      }
      const key=x+','+y+','+z;
      if(!cells.has(key)) cells.set(key,[]);
      cells.get(key).push(i);
    }
  }
  // A short overshoot can leave the first and last legs crossing each other.
  // Only suggest a new ring. Never change the recorded track during matching.
  function endCrossing(track,tol){
    const pts=track.pts;
    if(!track.on||track.closed||pts.length<4||track.links?.length||track.holes?.length||
       !Number.isFinite(tol)||tol<=0||!pts.every(coordOK))return null;
    const [a,b]=pts,[c,d]=pts.slice(-2);
    if(dist(a,d)>tol||Math.abs(a[1]-b[1])>180||Math.abs(c[1]-d[1])>180)return null;
    if(orient(a,b,c)*orient(a,b,d)!==-1||orient(c,d,a)*orient(c,d,b)!==-1)return null;
    const k=cross(c,d,a)/(cross(c,d,a)-cross(c,d,b));
    const point=a.map((v,i)=>v+k*(b[i]-v));
    const start=dist(a,point),end=dist(point,d),limit=Math.min(1,tol);
    if(!(start>0&&end>0&&start<=limit&&end<=limit))return null;
    const ringPts=[point,...pts.slice(1,-1)];
    if(validatePolygon(ringPts)||validatePolygon(ringPts.map(p=>p.map(v=>+v.toFixed(8)))))return null;
    return {pts:ringPts,point,start,end};
  }
  function join(tracks, tol, validate) {
    tol = Number.isFinite(+tol) ? Math.max(0, +tol) : 0;
    const open = tracks.filter(t => t.on && !t.closed && t.pts.length > 1);
    const ends = [];
    open.forEach((t, i) => ends.push({ i, e: 0, p: t.pts[0], c: [], count: 0 }, { i, e: 1, p: t.pts[t.pts.length - 1], c: [], count: 0 }));
    const long = open.map(t => t.pts.length > 2 && measure(t.pts, false, 'geodesic').len > 2 * tol);
    for(const [a,b] of neighbors(ends,tol)){
      const x=ends[a], y=ends[b], d=dist(x.p,y.p);
      if(d>tol) continue;
      if(x.i===y.i && !long[x.i] && d>.01){x.short=y.short=true;continue;}
      if(!x.count++) x.c[0]=b;
      if(!y.count++) y.c[0]=a;
    }
    const mate = ends.map((x, a) => !x.short && x.count === 1 && ends[x.c[0]].count === 1 && !ends[x.c[0]].short ? x.c[0] : -1);
    const why = a => {
      const x = ends[a];
      if (x.short) return 'Too short for this gap tolerance';
      if (x.count > 1) return `Ambiguous: ${x.count} ends within ${tol} m`;
      if (x.count === 1) return ends[x.c[0]].short ? 'Ambiguous: the nearest end belongs to a track too short for this gap tolerance' : 'Ambiguous: the nearest end has other matches';
      return 'Unmatched: no other end within '+tol+' m';
    };
    const seen = new Set(), out = new Map(), gone = new Set(), res = { closed: 0, joined: 0, held: 0, crossed: 0 };
    const walk = start => { // start: index of the end we enter from
      const chain = []; let a = start;
      for (;;) {
        const x = ends[a]; chain.push({ t: open[x.i], rev: x.e === 1 }); seen.add(x.i);
        const exit = a ^ 1, m = mate[exit];
        if (m < 0) return { chain, loop: false, exit };
        if (m === start) return { chain, loop: true };
        a = m;
      }
    };
    const build = (chain, closed, held) => {
      const pts = [];
      for (const { t, rev } of chain) for (const p of rev ? t.pts.slice().reverse() : t.pts) if (!pts.length || !same(pts[pts.length - 1], p)) pts.push(p);
      const f = chain[0].t, names = [...new Set(chain.map(c => c.t.name))];
      return { ...f, elevations:undefined, src:[...new Set(chain.map(c=>c.t.src).filter(Boolean))].join(" · "), links:chain.flatMap(c=>c.t.links||[]), name: names.length > 3 ? `${names[0]} + ${names.length - 1} more` : names.join(' + '), pts: closed ? ring(pts) : pts, holes: [], closed, held };
    };
    const order=new Map(tracks.map((t,i)=>[t,i]));
    const place = (chain, t) => { const first = chain.reduce((q,c)=>order.get(c.t)<order.get(q)?c.t:q,chain[0].t); chain.forEach(c => gone.add(c.t)); out.set(first, { ...t, id: first.id }); };
    const hold = (chain, held) => { res.held += chain.length; for (const c of chain) out.set(c.t, { ...c.t, held }); };
    // paths with a free end first, then pure loops
    for (const pass of [0, 1]) for (let a = 0; a < ends.length; a++) {
      if (seen.has(ends[a].i) || (!pass && mate[a] >= 0)) continue;
      const w = walk(a);
      if (w.loop) {
        const t = build(w.chain, true, null);
        if (t.pts.length < 3) hold(w.chain, 'Too few points to enclose an area');
        else if (validatePolygon(t.pts)) { res.crossed++; hold(w.chain, 'Left open: ' + validatePolygon(t.pts)); }
        else { place(w.chain, t); res.closed++; }
      } else {
        const r = [why(a), why(w.exit)], held = r.find(s => /^Amb|^Too/.test(s)) || r[0];
        if (w.chain.length > 1) { place(w.chain, build(w.chain, false, held)); res.joined++; res.held++; }
        else hold(w.chain, held);
      }
    }
    res.tracks = tracks.filter(t => out.has(t) || !gone.has(t)).map(t => out.get(t) || t);
    res.open = open.length;
    return res;
  }


  /* Coordinates: DMS, degrees and minutes, or decimal, with or without N/S/E/W. */
  function parseCoord(text) {
    const s = String(text).toUpperCase().replace(/[\u2212\u2013\u2014]/g, '-').replace(/(\d),(\d)/g, '$1, $2');
    const num = s.match(/-?(?:\d+(?:\.\d*)?|\.\d+)/g), hem = s.match(/[NSEW]/g) || [];
    if (!num || num.length % 2 || num.length > 6 || /[A-Z]/.test(s.replace(/[NSEW]/g, ''))) return null;
    if (hem.length !== 0 && hem.length !== 2) return null;
    const k = num.length / 2;
    const val = (a, h) => {
      const v = a.map(Number);
      if (v.slice(1).some(x => x < 0 || x >= 60)) return NaN;
      if (h && a[0][0] === '-') return NaN;
      return (Math.abs(v[0]) + (v[1] || 0) / 60 + (v[2] || 0) / 3600) * (a[0][0] === '-' || h === 'S' || h === 'W' ? -1 : 1);
    };
    let lat = val(num.slice(0, k), hem[0]), lon = val(num.slice(k), hem[1]);
    if (hem.length) {
      const ns = h => h === 'N' || h === 'S';
      if (ns(hem[0]) === ns(hem[1])) return null;
      if (!ns(hem[0])) [lat, lon] = [lon, lat];
    }
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
  }
  function dmsParts(v, dp) {
    const f = 10 ** dp, t = Math.round(Math.abs(v) * 3600 * f);
    return [Math.floor(t / 3600 / f), Math.floor(t / 60 / f) % 60, (t % (60 * f)) / f];
  }
  function dms(v, isLat, dp = 1) {
    const [d, m, s] = dmsParts(v, dp);
    return `${d}\u00B0${String(m).padStart(2, '0')}'${s.toFixed(dp).padStart(dp ? dp + 3 : 2, '0')}"${isLat ? (v < 0 ? 'S' : 'N') : v < 0 ? 'W' : 'E'}`;
  }
  function bounds(list) {
    let s = 90, w = 180, n = -90, e = -180, any = false;
    for (const pts of list) for (const p of pts) { any = true; if (p[0] < s) s = p[0]; if (p[0] > n) n = p[0]; if (p[1] < w) w = p[1]; if (p[1] > e) e = p[1]; }
    return any ? { s, w, n, e } : null;
  }
  // Bind to original vertices once. Never reassign a waypoint while dragging
  // across another survey point. Grid coordinates are unit-sphere chords.
  function vertexLinks(track,points){
    const cells=new Map(),hits=new Map(),matches=new Map();
    const grid=([lat,lon])=>{
      const a=lat*RAD,b=lon*RAD,k=6300000/3,r=k*Math.cos(a);
      return [Math.floor(r*Math.cos(b)),Math.floor(r*Math.sin(b)),Math.floor(k*Math.sin(a))];
    };
    for(const w of points){
      if((track.src||'')!==(w.src||''))continue;
      const key=grid(w.p).join(',');
      if(!cells.has(key))cells.set(key,[]);
      cells.get(key).push(w);
    }
    if(!cells.size)return matches;
    track.pts.forEach((p,i)=>{
      const [x,y,z]=grid(p);
      for(let a=x-1;a<=x+1;a++)for(let b=y-1;b<=y+1;b++)for(let c=z-1;c<=z+1;c++){
        const group=cells.get(a+','+b+','+c);if(!group)continue;
        for(const w of group){
          if(track.src?dist(p,w.p)>3:!same(p,w.p))continue;
          hits.set(w.id,(hits.get(w.id)||0)+1);
          matches.set(i,matches.has(i)?null:w.id);
        }
      }
    });
    for(const [i,id] of matches)if(id==null||hits.get(id)!==1)matches.delete(i);
    return matches;
  }
  // Replay only indices, keeping the original waypoint position until a move.
  // Also works for a drawing restored after a page reload.
  function editLinks(original,log){
    const links=new Map();
    for(const [i,id] of original)links.set(i,{id,moved:false});
    for(const {k,i} of log){
      if(k==='mv'){const link=links.get(i);if(link)link.moved=true;continue;}
      if(k!=='del'&&k!=='ins')continue;
      const shifted=[];
      for(const [j,v] of links)if(j>=i){
        links.delete(j);
        if(k==='ins'||j!==i)shifted.push([j+(k==='ins'?1:-1),v]);
      }
      for(const [j,v] of shifted)links.set(j,v);
    }
    return links;
  }
  function doubleHit(prev,next){
    return !!prev&&prev.target===next.target&&prev.type===next.type&&next.time>=prev.time&&
      next.time-prev.time<400&&Math.hypot(prev.x-next.x,prev.y-next.y)<=(next.type==='mouse'?6:16);
  }
  // Hit-test actual edges, including those spanning the viewport. Marker
  // thinning is a drawing optimisation and must never change vertex indices.
  function segmentHit(points,closed,c,radius){
    const n=points.length,limit=closed?n:n-1;
    let best=null,d2=radius*radius;
    for(let j=0;j<limit;j++){
      const k=(j+1)%n,a=points[j],b=points[k];
      const dx=b.x-a.x,dy=b.y-a.y,len2=dx*dx+dy*dy;
      if(!len2)continue;
      const t=Math.max(0,Math.min(1,((c.x-a.x)*dx+(c.y-a.y)*dy)/len2));
      const err=(a.x+t*dx-c.x)**2+(a.y+t*dy-c.y)**2;
      if(err>d2)continue;
      // Reveal a hidden endpoint instead of creating a duplicate on top of it.
      const vertex=Math.min(t,1-t)**2*len2<=4?(t<=.5?j:k):null;
      best={j,k,t,vertex};d2=err;
    }
    return best;
  }
  root.Geo = { segmentHit, vertexLinks, editLinks, doubleHit, release:'web-18.4', endCrossing, coverage, coordOK, validatePolygon, assertValid, METHODS, AREA, DIST, tm, utm43, inZone43, dist, ring, measure, measureTrack, selfIntersects, join, parseCoord, dmsParts, dms, bounds };
})(typeof window !== 'undefined' ? window : globalThis);