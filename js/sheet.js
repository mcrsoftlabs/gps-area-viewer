/* Draws the printable sketch map and the shareable map image on a canvas. */
(function () {
  'use strict';
  const G = window.Geo, FONT = 'Archivo,"Noto Sans Malayalam",system-ui,sans-serif';
  const colour=t=>/^#[0-9a-f]{6}$/i.test(t.color)?t.color:t.closed?KEY:OPEN;
  const pattern=(t,k=1)=>t.pattern==='dash'?[3*k,2*k]:t.pattern==='dot'?[.6*k,1.5*k]:[];
  const width=t=>[2,4,6,8].includes(t.width)?t.width:4;
  const INK = '#0c2b23', KEY = '#c4005f', OPEN = '#b36b00';
  const nice = (x, steps) => { const p = 10 ** Math.floor(Math.log10(x)); return (steps.find(s => s * p >= x * 0.9999) || 10) * p; };
  /* Split by grapheme where the browser can, so a Malayalam conjunct or emoji is never cut in half. */
  const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  const chars = s => seg ? Array.from(seg.segment(s), x => x.segment) : [...s];
  function fitText(c, s, w) { if (c.measureText(s).width <= w) return s; const a = chars(s); while (a.length && c.measureText(a.join('') + '\u2026').width > w) a.pop(); return a.join('') + '\u2026'; }
  function line(c, pts, close) { pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); if (close) c.closePath(); }
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const blob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('This device ran out of memory for the image.')), type, q));
  /* The canvas uses weights 500, 600 and 700, and each loads separately. Drawing before they are ready falls back to a system font. */
  async function loadFonts() { try { await Promise.all([400,700].map(w=>document.fonts.load(w+' 20px "Noto Sans Malayalam"','മലയാളം')));await Promise.all([500, 600, 700].map(w => document.fonts.load(`${w} 20px Archivo`))); } catch (e) { /* draw with whatever is available */ } }


  /* Names dodge the frame and each other; one that has no room is left off. */
  function labels(c, pts, size, box, halo) {
    const used = []; c.font = `600 ${size}px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    for (const [x, y, s] of pts) {
      const t = fitText(c, s, (box[2] - box[0]) * 0.3), w = c.measureText(t).width, g = size * 0.75, h = size * 1.2;
      const spot = [[x + g, y], [x - g - w, y], [x - w / 2, y - size * 1.2], [x - w / 2, y + size * 1.2]].find(([a, b]) => a > box[0] && a + w < box[2] && b - h / 2 > box[1] && b + h / 2 < box[3] && !used.some(u => a < u[2] && a + w > u[0] && b - h / 2 < u[3] && b + h / 2 > u[1]));
      if (!spot) continue;
      used.push([spot[0], spot[1] - h / 2, spot[0] + w, spot[1] + h / 2]);
      c.lineWidth = size * 0.32; c.strokeStyle = halo; c.strokeText(t, spot[0], spot[1]); c.fillStyle = INK; c.fillText(t, spot[0], spot[1]);
    }
  }


  /* d: {title, tracks:[{name,pts,holes,closed,virtual,value}], points, names, area, perim, openLen, method, date}
     names: false hides waypoint names; anything else shows them. */
  async function sketch(d) {
    G.assertValid(d.tracks);
    d={...d,tracks:d.tracks.slice().reverse()};
    await loadFonts();
    const B = G.bounds(d.tracks.map(t => t.pts).concat([d.points.map(w => w.p)])), lon0 = (B.w + B.e) / 2, pr = p => G.tm(p[0], p[1], lon0, 1);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const P = d.tracks.map(t => [t.pts, ...(t.holes || [])].map(r => r.map(pr))), W = d.points.map(w => pr(w.p));
    for (const r of P.flat().concat([W])) for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const [short,long]=d.paper==='A3'?[297,420]:[210,297];
    const fitS = (w, h) => Math.max((x1 - x0) / (w - 58), (y1 - y0) / (h - 116)), land = d.orientation==='landscape'||(d.orientation!=='portrait'&&fitS(long,short)<fitS(short,long)*.95), pw = land ? long : short, ph = land ? short : long, u = 240 / 25.4; // px per mm
    const c = canvas(Math.round(pw * u), Math.round(ph * u)), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.scale(u, u);
    const f = { x: 18, y: 30, w: pw - 32, h: ph - 30 - 60 };
    // Round map scale, so a ruler works on the printed sheet
    const need = Math.max((x1 - x0) / (f.w - 26), (y1 - y0) / (f.h - 26), 0.1) * 1000, S = Number(d.scale)||nice(need, [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10]), k = 1000 / S;
    if(!Number.isFinite(S)||S<need)throw Error('Map will not fit. Use best fit or a scale denominator of at least '+Math.ceil(need)+'.');
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, X = p => [f.x + f.w / 2 + (p[0] - cx) * k, f.y + f.h / 2 - (p[1] - cy) * k];


    g.fillStyle = INK; g.textBaseline = 'alphabetic'; g.font = `700 8px ${FONT}`; g.fillText(fitText(g, `Sketch Map: ${d.title}`, pw - 32), 18, 19);
    g.font='500 3.3px '+FONT;
    g.fillText(fitText(g,[d.note,d.author&&'Prepared by '+d.author].filter(Boolean).join('   ·   '),pw-32),18,24);


    // Graticule. Its extent is widened by 5% so the lines always reach the frame despite the rough metres-per-degree figures.
    const mLat = 110900, mLon = 111320 * Math.cos((B.s + B.n) / 2 * Math.PI / 180), latC = (B.s + B.n) / 2;
    const steps = [0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 18000, 36000, 72000];
    const st = (span, m) => steps.find(s => span / k / m * 3600 / s <= 5) || 72000;
    const sx = st(f.w, mLon), sy = st(f.h, mLat), hw = f.w / k / mLon / 2 * 1.05, hh = f.h / k / mLat / 2 * 1.05, lonC = lon0;
    g.save(); g.beginPath(); g.rect(f.x, f.y, f.w, f.h); g.clip(); g.strokeStyle = '#b9cfc4'; g.lineWidth = 0.18;
    const vx = [], hy = [];
    for (let i = Math.ceil((lonC - hw) * 3600 / sx); i * sx / 3600 <= lonC + hw; i++) { const l = i * sx / 3600, a = X(pr([latC - hh, l])), b = X(pr([latC + hh, l])); g.beginPath(); line(g, [a, b]); g.stroke(); vx.push([(a[0] + b[0]) / 2, l]); }
    for (let i = Math.ceil((latC - hh) * 3600 / sy); i * sy / 3600 <= latC + hh; i++) { const l = i * sy / 3600, a = X(pr([l, lonC - hw])), b = X(pr([l, lonC + hw])); g.beginPath(); line(g, [a, X(pr([l, lonC])), b]); g.stroke(); hy.push([X(pr([l, lonC]))[1], l]); }


    // Geometry
    g.lineJoin = g.lineCap = 'round';
    d.tracks.forEach((t, i) => {
      const r = P[i].map(q => q.map(X));
      if (t.closed || t.virtual) { g.beginPath(); r.forEach(q => line(g, q, true)); g.fillStyle = colour(t)+'1c'; g.fill('evenodd'); }
      g.strokeStyle=colour(t);g.setLineDash(pattern(t));g.lineWidth=width(t)*.15; g.beginPath(); r.forEach(q => line(g, q, t.closed)); g.stroke();g.setLineDash([]);
      if (t.virtual) { g.setLineDash([1.6, 1.4]); g.strokeStyle = KEY; g.beginPath(); line(g, [r[0][r[0].length - 1], r[0][0]]); g.stroke(); g.setLineDash([]); }
    });
    const wp = W.map(X); g.fillStyle = INK;
    for (const p of wp) { g.beginPath(); line(g, [[p[0], p[1] - 1.3], [p[0] + 1.2, p[1] + 0.9], [p[0] - 1.2, p[1] + 0.9]], true); g.fill(); }
    const annotations=d.names===false?[]:wp.map((p,i)=>[p[0],p[1],d.points[i].name]);
    if(d.labels)d.tracks.forEach((t,i)=>{
      const ring=P[i][0],anchor=t.closed?ring.reduce((a,p)=>[a[0]+p[0]/ring.length,a[1]+p[1]/ring.length],[0,0]):ring[Math.floor(ring.length/2)];
      annotations.push([...X(anchor),t.value+' · '+t.name]);
    });
    labels(g,annotations,3, [f.x + 1, f.y + 1, f.x + f.w - 1, f.y + f.h - 1], '#fff');
    g.restore();
    g.strokeStyle = INK; g.lineWidth = 0.4; g.strokeRect(f.x, f.y, f.w, f.h); g.lineWidth = 0.2; g.strokeRect(f.x - 1.2, f.y - 1.2, f.w + 2.4, f.h + 2.4);
    g.fillStyle = INK; g.font = `500 2.6px ${FONT}`; g.textAlign = 'center'; const dp = s => s < 1 ? 1 : 0;
    for (const [x, l] of vx) if (x > f.x + 9 && x < f.x + f.w - 9) g.fillText(G.dms(l, false, dp(sx)), x, f.y - 2.4);
    for (const [y, l] of hy) if (y > f.y + 10 && y < f.y + f.h - 10) { g.save(); g.translate(f.x - 2.4, y); g.rotate(-Math.PI / 2); g.fillText(G.dms(l, true, dp(sy)), 0, 0); g.restore(); }


    // Footer: figures, boundaries, scale and north
    const y = f.y + f.h + 9, colR = pw - 14 - 62, rows = d.tracks.filter(t => t.closed || t.virtual);
    // Figures must stop before the boundary table (or before the scale column when there is no table)
    const mid = 74, table = rows.length > 1 && colR - mid > 24, avail = (table ? mid - 4 : colR - 6) - 18;
    g.textAlign = 'left'; let yy = y;
    const pair = (a, b, size) => {
      g.font = `500 3px ${FONT}`; g.fillText(a, 18, yy); yy += size + 0.6;
      g.font = `700 ${size}px ${FONT}`; const w = g.measureText(b).width, fs = w > avail ? Math.max(3.2, size * avail / w) : size;
      g.font = `700 ${fs}px ${FONT}`; g.fillText(fitText(g, b, avail), 18, yy); yy += 5.4;
    };
    if (rows.length) { pair(d.multi?'Net area':'Area', d.area, 7); pair(d.multi?'Sum of perimeters':'Perimeter', d.perim, 4.6); }
    if (d.openLen) pair('Open path length', d.openLen, 4.6);
    yy = y; g.font = `500 3px ${FONT}`;
    if (table) {
      g.fillText('Boundaries', mid, yy); yy += 4.6; const show = rows.length > 6 ? 5 : rows.length;
      for (const t of rows.slice(0, show)) { const w = colR - mid - 6; g.textAlign = 'right'; const vw = g.measureText(t.value).width; g.fillText(t.value, mid + w, yy); g.textAlign = 'left'; g.fillText(fitText(g, t.name, w - vw - 3), mid, yy); yy += 4.4; }
      if (show < rows.length) g.fillText(`and ${rows.length - show} more`, mid, yy);
    }
    const bar = nice(38 / k / 2.2, [1, 2, 5, 10]) , bw = bar * k;
    g.font = `500 3px ${FONT}`; g.fillText(`Scale 1:${S.toLocaleString('en-IN')} on ${d.paper||'A4'}`, colR, y);
    for (let i = 0; i < 2; i++) { g.lineWidth = 0.25; g.strokeRect(colR + i * bw / 2, y + 2.6, bw / 2, 1.8); if (!i) g.fillRect(colR, y + 2.6, bw / 2, 1.8); }
    g.fillText('0', colR, y + 8.2); g.fillText(bar >= 1000 ? `${bar / 1000} km` : `${bar} m`, colR + bw + 1.4, y + 4.4);
    let ly = y + 14;
    const key = (col, s, dash) => { g.strokeStyle = col; g.lineWidth = 0.7; g.setLineDash(dash || []); g.beginPath(); line(g, [[colR, ly - 1], [colR + 8, ly - 1]]); g.stroke(); g.setLineDash([]); g.fillText(s, colR + 10.5, ly); ly += 4.6; };
    const styles=[...new Map(d.tracks.map(t=>[colour(t)+t.pattern+t.closed,t])).values()];
    for(const t of styles.slice(0,2))key(colour(t),fitText(g,(t.closed?'Area · ':'Line · ')+t.name,34),pattern(t));
    if(styles.length>2){g.fillText('+'+(styles.length-2)+' more styles',colR,ly);ly+=4.6;}
    if (d.tracks.some(t => t.virtual)) key(KEY, 'Assumed closing line', [1.6, 1.4]);
    if (d.points.length) { g.beginPath(); line(g, [[colR + 4, ly - 2.3], [colR + 5.2, ly - 0.1], [colR + 2.8, ly - 0.1]], true); g.fill(); g.fillText('GPS point', colR + 10.5, ly); }
    const nx = pw - 20, ny = y + 3; g.strokeStyle = INK; g.lineWidth = 0.35; // north arrow
    g.beginPath(); line(g, [[nx, ny + 2], [nx + 4.2, ny + 17], [nx, ny + 13.4]], true); g.fill(); g.beginPath(); line(g, [[nx, ny + 2], [nx - 4.2, ny + 17], [nx, ny + 13.4]], true); g.stroke();
    g.font = `700 5px ${FONT}`; g.textAlign = 'center'; g.fillText('N', nx, ny);
    g.textAlign = 'left'; g.font = `400 2.6px ${FONT}`; g.fillStyle = '#476459';
    if(d.multi) g.fillText('Individual sum '+d.gross+'   ·   Overlap '+d.overlap,18,ph-18,pw-36);
    g.fillText(`${d.method}. WGS 84. ${d.date}.`, 18, ph - 14);
    g.fillText('Made with GPS Area Viewer. Preliminary sketch from GPS data, not a certified boundary survey.', 18, ph - 10);
    // Read the size first: releasing the canvas below sets it to 0
    const cw = c.width, ch = c.height; let jpg;
    try { jpg = new Uint8Array(await (await blob(c, 'image/jpeg', 0.93)).arrayBuffer()); }
    finally { c.width = c.height = 0; } // hand the bitmap memory back at once; it matters on phones
    return IO.toPDF(jpg, cw, ch, land, `Sketch Map: ${d.title}`, d.paper);
  }


  /* layer: {url, sub, max, credit}. Returns {blob, tiles, partial}.
     tiles: false if no background tile loaded. partial: true if some, but not all, tiles failed. */
  async function image(d, layer) {
    G.assertValid(d.tracks);
    d={...d,tracks:d.tracks.slice().reverse()};
    await loadFonts();
    const W = 1600, H = 1200, bar = 110, B = G.bounds(d.tracks.map(t => t.pts).concat([d.points.map(w => w.p)]));
    const mx = (p, z) => { const s = 256 * 2 ** z, q = Math.sin(p[0] * Math.PI / 180); return [(p[1] + 180) / 360 * s, (0.5 - Math.log((1 + q) / (1 - q)) / (4 * Math.PI)) * s]; };
    let z = Math.min(layer.max, 17);
    for (; z > 1; z--) { const a = mx([B.n, B.w], z), b = mx([B.s, B.e], z); if (b[0] - a[0] < W * 0.8 && b[1] - a[1] < (H - bar) * 0.8) break; }
    const a = mx([B.n, B.w], z), b = mx([B.s, B.e], z), ox = (a[0] + b[0]) / 2 - W / 2, oy = (a[1] + b[1]) / 2 - (H - bar) / 2 - bar, X = p => { const q = mx(p, z); return [q[0] - ox, q[1] - oy]; };
    const c = canvas(W, H), g = c.getContext('2d'); g.fillStyle = '#dfeae4'; g.fillRect(0, 0, W, H);
    const jobs = [], N = 2 ** z; let good = 0;
    for (let ty = Math.max(0, Math.floor((oy + bar) / 256)); ty * 256 < oy + H && ty < N; ty++) for (let tx = Math.floor(ox / 256); tx * 256 < ox + W; tx++) jobs.push(new Promise(ok => {
      const i = new Image(); i.crossOrigin = 'anonymous';
      const stop = () => { i.onload = i.onerror = null; }; // a late tile must not draw or count after we gave up on it
      const end = setTimeout(() => { stop(); i.src = ''; ok(); }, 9000);
      i.onload = () => { stop(); clearTimeout(end); g.drawImage(i, Math.round(tx * 256 - ox), Math.round(ty * 256 - oy)); good++; ok(); };
      i.onerror = () => { stop(); clearTimeout(end); ok(); };
      i.src = L.Util.template(layer.url, { s: (layer.sub || 'a')[Math.abs(tx + ty) % (layer.sub || 'a').length], z, x: ((tx % N) + N) % N, y: ty });
    }));
    await Promise.all(jobs);
    g.lineJoin = g.lineCap = 'round';
    for (const t of d.tracks) {
      const r = [t.pts, ...(t.holes || [])].map(q => q.map(X));
      if (t.closed || t.virtual) { g.beginPath(); r.forEach(q => line(g, q, true)); g.fillStyle = 'rgba(214,0,106,.2)'; g.fill('evenodd'); }
      g.beginPath(); r.forEach(q => line(g, q, t.closed)); g.lineWidth = 9; g.strokeStyle = t.closed ? '#fff' : '#26180a'; g.stroke(); g.lineWidth = 5; g.strokeStyle=colour(t);g.lineWidth=width(t)*1.25;g.setLineDash(pattern(t,5));g.stroke();g.setLineDash([]);
      if (t.virtual) { g.setLineDash([14, 12]); g.strokeStyle = '#fff'; g.beginPath(); line(g, [r[0][r[0].length - 1], r[0][0]]); g.stroke(); g.setLineDash([]); }
    }
    const wp = d.points.map(w => X(w.p));
    for (const p of wp) { g.beginPath(); g.arc(p[0], p[1], 8, 0, 7); g.fillStyle = INK; g.fill(); g.lineWidth = 3.5; g.strokeStyle = '#fff'; g.stroke(); }
    if (d.names !== false) labels(g, wp.map((p, i) => [p[0], p[1], d.points[i].name]), 24, [8, bar + 8, W - 8, H - 34], '#fff');
    g.fillStyle = INK; g.fillRect(0, 0, W, bar); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'right'; g.font = `600 30px ${FONT}`;
    const v = d.tracks.some(t => t.closed || t.virtual) ? (d.multi ? 'Net '+d.area+'   Edge sum '+d.perim : `${d.area}   ${d.perim}`) : d.openLen || '', vw = g.measureText(v).width; g.fillText(v, W - 36, bar / 2);
    g.textAlign = 'left'; g.font = `700 42px ${FONT}`; g.fillText(fitText(g, d.title, W - vw - 120), 36, bar / 2);
    if (good) { g.font = `500 17px ${FONT}`; const w = g.measureText(layer.credit).width; g.fillStyle = 'rgba(255,255,255,.88)'; g.fillRect(W - w - 20, H - 28, w + 20, 28); g.fillStyle = INK; g.fillText(layer.credit, W - w - 10, H - 13); }
    let out;
    try { out = await blob(c, 'image/png'); }
    finally { c.width = c.height = 0; } // release the 1600x1200 bitmap straight after encoding
    return { blob: out, tiles: good > 0, partial: good > 0 && good < jobs.length };
  }
  window.Sheet = { release:'web-18.6', sketch, image };
})();