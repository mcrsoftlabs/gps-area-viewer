/* File reading (GPX, KML, KMZ, Garmin GDB) and data export (KML, KMZ, Shapefile). */
(function (root) {
  'use strict';
  const Geo = root.Geo, Zip = () => root.JSZip;
  
  const heights=new WeakMap();
  function elevated(p,h){if(Number.isFinite(h)&&Math.abs(h)<1e6) heights.set(p,h);return p;}
  const closedLine = p => p.length > 3 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1];
  const all = (el, tag) => [...el.getElementsByTagNameNS('*', tag)];
  const child = (el, tag) => [...el.children].find(c => c.localName === tag);
  const text = (el, tag) => { const c = child(el, tag); return c ? c.textContent.trim() : ''; };
  function xml(str) {
    if(/<!DOCTYPE|<!ENTITY/i.test(str)) throw Error('XML declarations with DTDs are unsupported');
    // Drop the byte-order mark and control characters, which XML 1.0 forbids and some devices write.
    str = str.replace(/^\uFEFF/, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
    const parse = s => { const d = new DOMParser().parseFromString(s, 'application/xml'); return d.getElementsByTagName('parsererror').length ? null : d; };
    // A bare "&" (as in <name>Fish & Game</name>) is not valid XML. Escape every "&" that does not start a real entity.
    const amp = s => s.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/g, '&amp;');
    // Some devices write prefixes they never declare. Retry without prefixes.
    const bare = s => s.replace(/<(\/?)[\w.-]+:([\w.-]+)/g, '<$1$2').replace(/\s[\w.-]+:[\w.-]+\s*=\s*("[^"]*"|'[^']*')/g, '');
    const d = parse(str) || parse(amp(str)) || parse(bare(str)) || parse(bare(amp(str)));
    if (!d) throw new Error('The file is damaged or is not valid XML.');
    return d;
  }
  function decode(buf) {
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
    const m = /^[^>]*encoding=["']([\w-]+)["']/.exec(new TextDecoder('latin1').decode(b.subarray(0, 200)));
    try { return new TextDecoder(m ? m[1] : 'utf-8').decode(b); } catch (e) { return new TextDecoder().decode(b); }
  }
  /* One source track holding several segments: one path if merging, else one each */
  const MAX=64*1024*1024;
  const num=s=>typeof s==='string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s.trim()) ? Number(s) : NaN;
  function checked(p){ if(!Geo.coordOK(p)) throw Error('Missing or invalid GPS coordinates'); return p; }
  function segs(out,name,list,options){
    const groups=[], connectors=new Map();
    let separated=false;
    for(const raw of list){
      const pts=raw.map(checked).filter((p,i,a)=>!i||p[0]!==a[i-1][0]||p[1]!==a[i-1][1]);
      if(pts.length<2 && out.warnings){
        separated=true;
        if(pts.length) out.points.push({name:name+' (single point)',p:pts[0]});
        out.warnings.push(pts.length?'Single point saved as waypoint':'Empty segment skipped');
        continue;
      }
      if(pts.length<2) throw Error(name+': a segment needs two distinct points');
      const prev=separated?null:groups[groups.length-1]; separated=false;
      if(options.merge && prev && !closedLine(prev) && !closedLine(pts)){
        const gap=Geo.dist(prev[prev.length-1],pts[0]);
        if(gap<=options.tol){
          if(gap>0) {
            const link=[prev[prev.length-1],pts[0]];
            options.links.push(link);
            if(!connectors.has(prev)) connectors.set(prev,[]);
            connectors.get(prev).push(link);
          }
          for(let i=gap===0?1:0;i<pts.length;i++) prev.push(pts[i]);
          continue;
        }
        options.skipped++;
      }
      groups.push(pts);
    }
    groups.forEach((pts,i)=>{
      let closed=closedLine(pts),held=null;
      if(closed && out.warnings){
        const error=Geo.validatePolygon(pts);
        if(error){closed=false;held='Line only: '+error;out.warnings.push(held);}
      }
      out.tracks.push({name:groups.length>1?name+' ('+(i+1)+')':name,pts:closed?Geo.ring(pts):pts,links:connectors.get(pts)||[],holes:[],closed,held});
    });
  }
  // Stop inflating at the actual byte limit, even if a ZIP header is wrong.
  function extract(entry,budget){
    return new Promise((resolve,reject)=>{
      const chunks=[], stream=entry.internalStream('uint8array');
      stream.on('data',chunk=>{
        budget.left-=chunk.length;
        if(budget.left<0){stream.pause();reject(Error('KMZ expands beyond 32 MiB'));return;}
        chunks.push(chunk);
      }).on('error',reject).on('end',async()=>{
        try{resolve(await new Blob(chunks).arrayBuffer());}catch(e){reject(e);}
      }).resume();
    });
  }
  function gpx(doc, merge) {
    const out = { tracks: [], points: [], warnings:[] };
    const pt = e => elevated([num(e.getAttribute('lat')), num(e.getAttribute('lon'))],num(text(e,'ele')));
    all(doc, 'wpt').forEach((w, i) => { const p = checked(pt(w)); out.points.push({ name: text(w, 'name') || `Point ${i + 1}`, p }); });
    all(doc, 'trk').forEach((t, i) => segs(out, text(t, 'name') || `Track ${i + 1}`, all(t, 'trkseg').map(s => all(s, 'trkpt').map(pt)), merge));
    all(doc, 'rte').forEach((t, i) => segs(out, text(t, 'name') || `Route ${i + 1}`, [all(t, 'rtept').map(pt)], merge));
    return out;
  }
  function kml(doc, merge) {
    const out = { tracks: [], points: [] };
    const coords = el => { const c = all(el, 'coordinates')[0]; return c ? c.textContent.trim().replace(/\s*,\s*/g, ',').split(/\s+/).map(s => { const v = s.split(','); if(v.length<2 || v.length>3) throw Error('Malformed coordinate tuple'); return elevated([num(v[1]), num(v[0])],num(v[2])); }).map(checked) : []; };
    all(doc, 'Placemark').forEach((pm, i) => {
      const name = text(pm, 'name') || `Placemark ${i + 1}`, polys = all(pm, 'Polygon');
      polys.forEach((g, j) => {
        if(all(g,'outerBoundaryIs').length!==1 || all(all(g,'outerBoundaryIs')[0],'LinearRing').length!==1 || all(g,'innerBoundaryIs').some(h=>all(h,'LinearRing').length!==1)) throw Error(name+': invalid ring structure');
        const o = all(g, 'outerBoundaryIs')[0], pts = o ? Geo.ring(coords(o)) : [];
        if(pts.length<3) throw Error(name+': invalid boundary');
        out.tracks.push({ name: polys.length > 1 ? `${name} (${j + 1})` : name, pts, closed: true, holes: all(g, 'innerBoundaryIs').flatMap(h => all(h, 'LinearRing')).map(h => Geo.ring(coords(h))) });
      });
      all(pm, 'LinearRing').filter(r => !/BoundaryIs$/.test(r.parentNode.localName)).forEach(r => { const pts = Geo.ring(coords(r)); if(pts.length<3) throw Error(name+': invalid boundary');
        out.tracks.push({ name, pts, holes: [], closed: true }); });
      const gx = all(pm, 'Track').map(t => all(t, 'coord').map(c => { const v = c.textContent.trim().split(/\s+/); return elevated([num(v[1]), num(v[0])],num(v[2])); }));
      segs(out, name, all(pm, 'LineString').map(coords).concat(gx), merge);
      all(pm, 'Point').forEach(g => { const values=coords(g); if(values.length!==1) throw Error('Expected a single coordinate'); const p = checked(values[0]); if (p) out.points.push({ name, p }); });
    });
    return out;
  }
  /* Garmin MapSource / BaseCamp database: length-prefixed records after a signature. */
  // Each record is bounded separately. Never search for a guessed next record
  // inside a damaged payload, or connect points across a missing route leg.
  function gdb(buf, options) {
    if(!options || typeof options!=='object') options={merge:false,links:[],skipped:0};
    const b=new Uint8Array(buf),view=new DataView(buf),out={tracks:[],points:[],warnings:[]};
    if(b.length<11 || String.fromCharCode(...b.subarray(0,6))!=='MsRcf\0')
      throw Error('Expected a Garmin MapSource or BaseCamp GDB file');
    let pos=6,version=0,decoder;
    const references=new Map(),routes=[];
    function reader(start,end) {
      let i=start;
      function take(n){ if(n<0 || n>end-i) throw Error('incomplete record'); const old=i; i+=n; return old; }
      const byte=()=>b[take(1)],int=()=>view.getInt32(take(4),true);
      function count(size){const n=int();if(n<0 || n>Math.floor((end-i)/size)) throw Error('invalid count');return n;}
      function text(){
        const from=i;
        while(i<end && b[i]) i++;
        take(1);
        return decoder.decode(b.subarray(from,i-1));
      }
      const point=()=>checked([int()*180/2147483648,int()*180/2147483648]);
      function optional(n){const flag=byte();if(flag===1){const at=take(n);if(n===8)return view.getFloat64(at,true);}else if(flag!==0) throw Error('unknown field flag');}
      function bounds(){if(byte()===0) for(let j=0;j<2;j++){take(8);optional(8);}}
      return {byte,int,count,text,point,optional,bounds,take,offset:()=>i};
    }
    function waypoint(c){
      const name=c.text(),kind=c.int(); c.text(); c.take(22);
      const p=c.point();
      const prior=references.get(name);
      if(!references.has(name)) references.set(name,p);
      else if(!prior || prior[0]!==p[0] || prior[1]!==p[1]) references.set(name,null);
      if(kind>=0 && kind<8) out.points.push({name:name||'Point',p});
    }
    function track(c){
      const name=c.text()||'Track'; c.take(5);
      const n=c.count(12),pts=[];
      for(let j=0;j<n;j++){
        pts.push(elevated(c.point(),c.optional(8)));
        for(const bytes of [4,8,8]) c.optional(bytes);
      }
      segs(out,name,[pts],options);
    }
    function route(c){
      const name=c.text()||'Route';c.byte();c.bounds();
      const n=c.count(46),pts=[];
      for(let j=0;j<n;j++){
        const ref=c.text();c.int();c.text();c.take(22);
        if(c.byte()) c.take(version===3?16:8);
        c.take(18);
        const links=c.count(9);
        for(let k=0;k<links;k++){pts.push(c.point());c.optional(8);}
        c.bounds();
        if(!links){
          const p=references.get(ref);
          if(!p) throw Error('missing or ambiguous waypoint');
          pts.push(p);
        }
        c.take([0,0,8,10][version]);
      }
      segs(out,'Route · '+name,[pts],options);
    }
    function readRecord(type,start,end,fn){
      try {fn(reader(start,end));}
      catch(e){out.warnings.push(type+' at byte '+start+' skipped ('+e.message+')');}
    }
    while(pos+5<=b.length){
      const len=view.getInt32(pos,true),type=String.fromCharCode(b[pos+4]),start=pos+5,end=start+len;
      if(type==='V'){pos=b.length;break;}
      if(len<0 || end>b.length) break;
      pos=end;
      if(type==='D'){
        version=b[start]-106;
        if(!len || ![1,2,3].includes(version)) throw Error('Unsupported Garmin GDB version');
        decoder=new TextDecoder(version===3?'utf-8':'windows-1252');
      }else if(!version) throw Error('Missing Garmin version header');
      else if(type==='A'){
        const label=reader(pos,b.length);
        label.text();pos=label.offset();
      }else if(type==='W') readRecord('Waypoint',start,end,waypoint);
      else if(type==='T') readRecord('Track',start,end,track);
      else if(type==='R') routes.push([start,end]);
    }
    if(pos!==b.length) out.warnings.push('Truncated GDB at byte '+pos);
    for(const [start,end] of routes) readRecord('Route',start,end,route);
    if(!out.tracks.length && !out.points.length && out.warnings.length) throw Error(out.warnings[0]);
    return out;
  }
  async function read(name, buf, enabled=false,tol=20) {
    if(!buf.byteLength || buf.byteLength>MAX) throw Error('Choose a non-empty file up to 64 MiB');
    const merge={merge:enabled===true,tol:Number.isFinite(tol)?Math.max(0,Math.min(tol,5000)):0,links:[],skipped:0};
    const ext = name.split('.').pop().toLowerCase(), b = new Uint8Array(buf);
    if(ext==='xlsx'||ext==='csv')return root.Table.convert(ext==='xlsx'?await root.Table.read(buf):root.Table.parse(decode(buf)));
    if(!/^(gpx|kml|kmz|gdb|xml)$/.test(ext)) throw Error('Unsupported file extension');
    if((ext==='kmz')!==(b[0]===80 && b[1]===75)) throw Error('File content does not match KMZ extension');
    if(ext!=='gdb' && b[0]===77 && b[1]===115 && b[2]===82) throw Error('Use the .gdb extension');
    let r;
    if (b[0] === 0x4d && b[1] === 0x73 && b[2] === 0x52 || ext === 'gdb') r = gdb(buf, merge);
    else if (b[0] === 0x50 && b[1] === 0x4b) {
      if (!Zip()) throw new Error('JSZip is not loaded. Check vendor/jszip.js.');
      let z; try { z = await Zip().loadAsync(buf); } catch (e) { throw new Error('The KMZ file is damaged and cannot be opened.'); }
      // Ignore the resource-fork copies that macOS adds (__MACOSX/ and ._ files). They are not real KML.
      const f = Object.values(z.files).filter(f => !f.dir && /\.kml$/i.test(f.name) && !/(^|\/)(__MACOSX\/|\._)/.test(f.name));
      if (!f.length) throw new Error('There is no KML inside this archive.');
      r = { tracks: [], points: [] };
      if(f.length>128 || Object.keys(z.files).length>2048) throw Error('Too many files inside KMZ');
      const budget={left:32*1024*1024};
      for(const x of f){
        const d=xml(decode(await extract(x,budget)));
        if(d.documentElement.localName!=='kml') throw Error('Invalid embedded KML');
        const k=kml(d,merge);
        for(const t of k.tracks) r.tracks.push(t);
        for(const w of k.points) r.points.push(w);
      }
    } else {
      if (!/^(gpx|kml|xml)$/.test(ext) && b[0] !== 0x3c && b[0] !== 0xef) throw new Error('Use a GPX, KML, KMZ or Garmin GDB file.');
      const d = xml(decode(buf)), tag = d.documentElement.localName.toLowerCase();
      if (!['gpx','kml'].includes(tag) || (ext!=='xml' && ext!==tag)) throw new Error('Use a GPX, KML, KMZ or Garmin GDB file.');
      r = tag === 'gpx' ? gpx(d, merge) : kml(d, merge);
    }
    if (!r.tracks.length && !r.points.length) throw new Error('No tracks, boundaries or points were found in it.');
    Geo.assertValid(r.tracks);
    for(const t of r.tracks){
      const h=t.pts.map(p=>heights.get(p)??null);
      if(h.some(Number.isFinite))t.elevations=h;
    }
    r.skipped=merge.skipped;
    r.links=merge.links;
    return r;
  }
  // Strip characters XML 1.0 cannot hold (control characters and the U+FFFE/U+FFFF noncharacters), then escape markup.
  const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\uFFFE\uFFFF]/g, '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  function toKML(title, tracks, points) {
    Geo.assertValid(tracks);
    // toFixed then trim zeros: String(+x) would turn tiny values such as 1e-7 into exponent notation, which KML readers reject.
    const f = x => x.toFixed(8).replace(/\.?0+$/, '').replace(/^-0$/, '0');
    const c = (p,h) => `${f(p[1])},${f(p[0])}${Number.isFinite(h)?','+f(h):''}`;
    const rg = (r,heights) => `<LinearRing><coordinates>${r.concat([r[0]]).map((p,i)=>c(p,heights?.[i%r.length])).join(' ')}</coordinates></LinearRing>`;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(title)}</name>
<Style id="b"><LineStyle><color>ff6a00d6</color><width>3</width></LineStyle><PolyStyle><color>336a00d6</color></PolyStyle></Style>
<Style id="o"><LineStyle><color>ff00d4ff</color><width>3</width></LineStyle></Style>
${tracks.map(t => `<Placemark><name>${esc(t.name)}</name><styleUrl>#${t.closed ? 'b' : 'o'}</styleUrl>${t.closed
      ? `<Polygon><tessellate>1</tessellate><outerBoundaryIs>${rg(Geo.ring(t.pts),t.elevations)}</outerBoundaryIs>${(t.holes || []).map(h => `<innerBoundaryIs>${rg(Geo.ring(h))}</innerBoundaryIs>`).join('')}</Polygon>`
      : `<LineString><tessellate>1</tessellate><coordinates>${t.pts.map((p,i)=>c(p,t.elevations?.[i])).join(' ')}</coordinates></LineString>`}</Placemark>`).join('\n')}
${points.map(w => `<Placemark><name>${esc(w.name)}</name><Point><coordinates>${c(w.p)}</coordinates></Point></Placemark>`).join('\n')}
</Document></kml>`;
  }
  const toKMZ = (title, t, p) => { const z = new (Zip())(); z.file('doc.kml', toKML(title, t, p)); return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }); };
  const PRJ = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
  function clip(s, n) { const e = new TextEncoder(); let u = e.encode(s); while (u.length > n) { s = [...s].slice(0, -1).join(''); u = e.encode(s); } return u; }
  function dbf(fields, rows) {
    const rl = 1 + fields.reduce((a, f) => a + f[2], 0), hl = 33 + 32 * fields.length, b = new Uint8Array(hl + rl * rows.length + 1).fill(32), v = new DataView(b.buffer), d = new Date();
    b.fill(0, 0, hl); b[0] = 3; b[1] = d.getFullYear() - 1900; b[2] = d.getMonth() + 1; b[3] = d.getDate();
    v.setUint32(4, rows.length, true); v.setUint16(8, hl, true); v.setUint16(10, rl, true);
    fields.forEach((f, i) => { const o = 32 + 32 * i; b.set(clip(f[0], 10), o); b[o + 11] = f[1].charCodeAt(0); b[o + 16] = f[2]; b[o + 17] = f[3]; });
    b[hl - 1] = 13;
    // A numeric field that is not a finite number is written as blanks (a null value in DBF).
    rows.forEach((r, i) => { let o = hl + rl * i + 1; fields.forEach((f, j) => { const s = f[1] === 'N' ? (Number.isFinite(r[j]) ? r[j].toFixed(f[3]).padStart(f[2]) : '') : r[j]; b.set(clip(s, f[2]), o); o += f[2]; }); });
    b[b.length - 1] = 26;
    return b;
  }
  /* shapes: type 1 -> [lat,lon]; types 3 and 5 -> list of parts */
  function shp(type, shapes) {
    const size = shapes.map(s => type === 1 ? 20 : 44 + 4 * s.length + 16 * s.reduce((a, p) => a + p.length, 0));
    const main = new DataView(new ArrayBuffer(100 + size.reduce((a, s) => a + s + 8, 0))), idx = new DataView(new ArrayBuffer(100 + 8 * shapes.length));
    const B = Geo.bounds(type === 1 ? [shapes] : shapes.flat()), box = (v, o, q) => [q.w, q.s, q.e, q.n].forEach((x, i) => v.setFloat64(o + 8 * i, x, true));
    for (const v of [main, idx]) { v.setInt32(0, 9994); v.setInt32(24, v.byteLength / 2); v.setInt32(28, 1000, true); v.setInt32(32, type, true); box(v, 36, B); }
    let o = 100;
    shapes.forEach((s, i) => {
      idx.setInt32(100 + 8 * i, o / 2); idx.setInt32(104 + 8 * i, size[i] / 2);
      main.setInt32(o, i + 1); main.setInt32(o + 4, size[i] / 2); o += 8; main.setInt32(o, type, true);
      if (type === 1) { main.setFloat64(o + 4, s[1], true); main.setFloat64(o + 12, s[0], true); }
      else {
        box(main, o + 4, Geo.bounds(s)); main.setInt32(o + 36, s.length, true); main.setInt32(o + 40, s.reduce((a, p) => a + p.length, 0), true);
        let k = 0, q = o + 44 + 4 * s.length;
        s.forEach((p, j) => { main.setInt32(o + 44 + 4 * j, k, true); k += p.length; for (const c of p) { main.setFloat64(q, c[1], true); main.setFloat64(q + 8, c[0], true); q += 16; } });
      }
      o += size[i];
    });
    return [new Uint8Array(main.buffer), new Uint8Array(idx.buffer)];
  }
  /* Esri polygons: outer ring clockwise, enclaves anticlockwise, first point repeated */
  function wind(r, cw) {
    let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += (p[1] - r[0][1]) * (q[0] - r[0][0]) - (q[1] - r[0][1]) * (p[0] - r[0][0]); }
    const s = (a < 0) === cw ? r.slice() : r.slice().reverse(); s.push(s[0]); return s;
  }
  function toSHP(title, tracks, points, method) {
    Geo.assertValid(tracks);
    const z = new (Zip())(), name = ['NAME', 'C', 120, 0];
    // File names inside the zip: remove characters that are illegal on Windows or in zip paths.
    const base = String(title).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'GPS_Area_Viewer';
    const add = (suffix, type, shapes, fields, rows) => {
      if (!shapes.length) return;
      const [a, b] = shp(type, shapes), f = `${base} ${suffix}`;
      z.file(f + '.shp', a); z.file(f + '.shx', b); z.file(f + '.dbf', dbf(fields, rows)); z.file(f + '.prj', PRJ); z.file(f + '.cpg', 'UTF-8');
    };
    const pg = tracks.filter(t => t.closed), ln = tracks.filter(t => !t.closed), m = t => Geo.measureTrack(t, t.closed, method);
    add('boundaries', 5, pg.map(t => [wind(Geo.ring(t.pts), true), ...(t.holes || []).map(h => wind(Geo.ring(h), false))]), [name, ['AREA_HA', 'N', 18, 4], ['PERIM_M', 'N', 18, 2]], pg.map(t => { const q = m(t); return [t.name, q.area / 1e4, q.len]; }));
    add('paths', 3, ln.map(t => [t.pts]), [name, ['LENGTH_M', 'N', 18, 2]], ln.map(t => [t.name, m(t).len]));
    add('points', 1, points.map(w => w.p), [name], points.map(w => [w.name]));
    return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }
  /* A one-page A4 PDF around a JPEG. Drawing the sheet as an image keeps Malayalam
     and other scripts correct without embedding fonts. */
  function toPDF(jpeg, w, h, landscape, title, paper='A4') {
    const e = new TextEncoder(), parts = [], at = []; let len = 0;
    const put = x => { const u = typeof x === 'string' ? e.encode(x) : x; parts.push(u); len += u.length; };
    const obj = (i, f) => { at[i] = len; put(`${i} 0 obj\n`); f(); put('\nendobj\n'); };
    const page=paper==='A3'?[841.89,1190.55]:[595.28,841.89];
    const [W, H] = landscape ? page.reverse() : page, c = `q ${W} 0 0 ${H} 0 0 cm /I Do Q`;
    const hex = 'FEFF' + [...Array(title.length).keys()].map(i => title.charCodeAt(i).toString(16).padStart(4, '0')).join('');
    put('%PDF-1.4\n');
    obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>'));
    obj(2, () => put('<</Type/Pages/Kids[3 0 R]/Count 1>>'));
    obj(3, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Contents 4 0 R/Resources<</XObject<</I 5 0 R>>>>>>`));
    obj(4, () => put(`<</Length ${c.length}>>stream\n${c}\nendstream`));
    obj(5, () => { put(`<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>stream\n`); put(jpeg); put('\nendstream'); });
    obj(6, () => put(`<</Title<${hex}>/Creator(GPS Area Viewer)>>`));
    const x = len;
    put(`xref\n0 7\n0000000000 65535 f \n${[1, 2, 3, 4, 5, 6].map(i => String(at[i]).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 7/Root 1 0 R/Info 6 0 R>>\nstartxref\n${x}\n%%EOF`);
    const out = new Uint8Array(len); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  root.IO = { release:'web-18.1', MAX, extract, read, gdb, toKML, toKMZ, toSHP, toPDF };
})(typeof window !== 'undefined' ? window : globalThis);