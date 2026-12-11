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
  /* Cheap pre-test for join(). True only when the true geodesic distance is certainly more than `tol` metres.
     Latitude: a meridian degree is never shorter than 110574 m on WGS 84, and no path can beat that.
     Longitude: the straight 3D chord is never longer than the geodesic, and it is at least
     2 * a * cos(lat) * sin(dlon / 2), using the higher latitude of the two points. */
  function quick(a, b, tol) {
    if (Math.abs(a[0] - b[0]) * 110000 > tol) return true;
    let dl = Math.abs(a[1] - b[1]) % 360;
    if (dl > 180) dl = 360 - dl;
    return 2 * A * Math.cos(Math.max(Math.abs(a[0]), Math.abs(b[0])) * RAD) * Math.sin(dl * RAD / 2) * 0.999 > tol;
  }
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  /* Ring without the repeated last point */
  function ring(pts) { let e = pts.length; while (e > 1 && same(pts[0], pts[e - 1])) e--; return pts.slice(0, e); }


  function geodesic(pts, closed) {
    const p = GL.Geodesic.WGS84.Polygon(!closed);
    for (const q of pts) p.AddPoint(q[0], q[1]);
    const r = p.Compute(false, true);
    return { area: closed ? Math.abs(r.area) : 0, len: r.perimeter };
  }
  function sphere(pts, closed) {
    let a = 0, len = 0;
    for (let i = closed ? 0 : 1; i < pts.length; i++) {
      const p = pts[i ? i - 1 : pts.length - 1], q = pts[i];
      len += hav(p, q);
      const t = Math.tan(p[0] * RAD / 2) , u = Math.tan(q[0] * RAD / 2);
      a += 2 * Math.atan2(Math.tan((q[1] - p[1]) * RAD / 2) * (t + u), 1 + t * u);
    }
    return { area: closed ? Math.abs(a) * R * R : 0, len };
  }
  function planar(pts, closed) {
    const m = pts.map(utm43), o = m[0] || [0, 0];
    let a = 0, len = 0;
    for (let i = closed ? 0 : 1; i < m.length; i++) {
      const p = m[i ? i - 1 : m.length - 1], q = m[i];
      len += Math.hypot(q[0] - p[0], q[1] - p[1]);
      a += (p[0] - o[0]) * (q[1] - o[1]) - (q[0] - o[0]) * (p[1] - o[1]);
    }
    return { area: closed ? Math.abs(a) / 2 : 0, len };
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
    let pts = closed ? ring(t.pts) : t.pts;
    if (closed && pts.length < 3) { closed = false; pts = t.pts; } // degenerate ring: measure it as a line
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


  /* Join open tracks end to end.
     Two ends pair only if each is the other's one and only candidate within the
     tolerance. Anything else stays open and carries a `held` reason, which also
     stops the "close open paths" setting from inventing an area for it. */
  function join(tracks, tol, validate) {
    tol = Number.isFinite(+tol) ? Math.max(0, +tol) : 0;
    const open = tracks.filter(t => t.on && !t.closed && t.pts.length > 1);
    const ends = [];
    open.forEach((t, i) => ends.push({ i, e: 0, p: t.pts[0], c: [], near: Infinity }, { i, e: 1, p: t.pts[t.pts.length - 1], c: [], near: Infinity }));
    const long = open.map(t => t.pts.length > 2 && measure(t.pts, false, 'geodesic').len > 2 * tol);
    for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) {
      /* Pairs that are provably farther apart than tol skip the exact geodesic solve.
         Their spherical distance still feeds the "nearest end is ... away" message,
         but they can never become candidates or "too short" markers. */
      const x = ends[a], y = ends[b], far = quick(x.p, y.p, tol), d = far ? hav(x.p, y.p) : dist(x.p, y.p);
      if (x.i === y.i && !long[x.i] && d > 0.01) { if (!far && d <= tol) x.short = y.short = true; continue; }
      x.near = Math.min(x.near, d); y.near = Math.min(y.near, d);
      if (!far && d <= tol) { x.c.push(b); y.c.push(a); }
    }
    const mate = ends.map((x, a) => !x.short && x.c.length === 1 && ends[x.c[0]].c.length === 1 && !ends[x.c[0]].short ? x.c[0] : -1);
    const why = a => {
      const x = ends[a];
      if (x.short) return 'Too short for this gap tolerance';
      if (x.c.length > 1) return `Ambiguous: ${x.c.length} ends within ${tol} m`;
      if (x.c.length === 1) return ends[x.c[0]].short ? 'Ambiguous: the nearest end belongs to a track too short for this gap tolerance' : 'Ambiguous: the nearest end has other matches';
      return x.near < Infinity ? `Unmatched: nearest end is ${x.near < 1000 ? x.near.toFixed(1) + ' m' : (x.near / 1000).toFixed(1) + ' km'} away` : 'Unmatched: no other end to join';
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
      return { ...f, name: names.length > 3 ? `${names[0]} + ${names.length - 1} more` : names.join(' + '), pts: closed ? ring(pts) : pts, holes: [], closed, held };
    };
    const place = (chain, t) => { const first = tracks.find(q => chain.some(c => c.t === q)); chain.forEach(c => gone.add(c.t)); out.set(first, { ...t, id: first.id }); };
    const hold = (chain, held) => { res.held += chain.length; for (const c of chain) out.set(c.t, { ...c.t, held }); };
    // paths with a free end first, then pure loops
    for (const pass of [0, 1]) for (let a = 0; a < ends.length; a++) {
      if (seen.has(ends[a].i) || (!pass && mate[a] >= 0)) continue;
      const w = walk(a);
      if (w.loop) {
        const t = build(w.chain, true, null);
        if (t.pts.length < 3) hold(w.chain, 'Too few points to enclose an area');
        else if (validate && selfIntersects(t.pts)) { res.crossed++; hold(w.chain, 'Left open: the closed boundary would cross itself'); }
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
  root.Geo = { METHODS, AREA, DIST, tm, utm43, inZone43, dist, ring, measure, measureTrack, selfIntersects, join, parseCoord, dmsParts, dms, bounds };
})(typeof window !== 'undefined' ? window : globalThis);