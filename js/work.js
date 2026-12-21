/* A single atomic replacement keeps the last successful save on quota errors.
   Refuse stale writes from other tabs. Portable backups include hidden tracks. */
(function(root){
  const key='gav-work';
  function parse(raw){
    if(raw===null) return null;
    const o=JSON.parse(raw);
    if(!o || !Array.isArray(o.tracks) || !Array.isArray(o.points)) throw Error('Invalid project');
    for(const w of o.points) if(!w || !root.Geo.coordOK(w.p)) throw Error('Invalid saved point');
    for(const t of o.tracks){
      if(!t || !Array.isArray(t.pts) || t.pts.length<2 || !t.pts.every(root.Geo.coordOK) ||
        typeof t.closed!=='boolean' || (t.holes!==undefined && !Array.isArray(t.holes)))
        throw Error('Invalid saved track');
      if(t.links!==undefined && (!Array.isArray(t.links) || t.links.some(pair=>!Array.isArray(pair)||pair.length!==2||!pair.every(root.Geo.coordOK)))) throw Error('Invalid connecting line');
      if(t.closed) root.Geo.assertValid([t]);
      else if(t.holes?.length) throw Error('Open path with holes');
    }
    return o;
  }
  function encode(s){return JSON.stringify({...s,view:undefined,version:'web-15'});}
  function open(storage){
    let last=storage.getItem(key);
    const data=parse(last);
    return {data,save(s){
      const raw=encode(s);
      if(raw===last) return;
      if(storage.getItem(key)!==last) throw Error('Project changed in another tab');
      storage.setItem(key,raw);
      last=raw;
    }};
  }
  root.Work={ release:'web-15.1',open,parse,encode};
})(typeof window==='undefined'?globalThis:window);
