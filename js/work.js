/* A single atomic replacement keeps the last successful save on quota errors.
   Refuse stale writes from other tabs. Portable backups include hidden tracks. */
(function(root){
  const key='gav-work';
  function parse(raw){
    if(raw===null) return null;
    const o=typeof raw==='string'?JSON.parse(raw):raw;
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
  function history(limit=30){
    const past=[],future=[];
    return {
      past,future,
      push(v){past.push(v);if(past.length>limit) past.shift();future.length=0;},
      step(v,redo=false){
        const from=redo?future:past, to=redo?past:future;
        if(!from.length)return;
        to.push(v);return from.pop();
      }
    };
  }
  function connect(name='gps-area-viewer-v16'){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open(name,1);
      req.onupgradeneeded=()=>{
        for(const table of ['draft','names','projects']) req.result.createObjectStore(table);
      };
      req.onerror=()=>reject(req.error);
      req.onblocked=()=>reject(Error('Close other GPS tabs and reload'));
      req.onsuccess=()=>{
        const db=req.result;
        db.onversionchange=()=>db.close();
        function tx(tables,mode,run){
          return new Promise((done,fail)=>{
            const tr=db.transaction(tables,mode);
            let result,problem;
            tr.oncomplete=()=>done(result);
            tr.onabort=()=>fail(problem||tr.error||Error('Storage interrupted'));
            const stop=e=>{problem=e;tr.abort();};
            try{run(k=>tr.objectStore(k),value=>{result=value;},stop);}
            catch(e){stop(e);}
          });
        }
        function read(table,key){
          return tx([table],'readonly',(get,set)=>{
            const r=key===undefined?get(table).getAll():get(table).get(key);
            r.onsuccess=()=>set(r.result);
          });
        }
        let revision=0, queue=Promise.resolve();
        function save(state){
          const write=()=>tx(['draft'],'readwrite',(get,set,abort)=>{
            const d=get('draft'),r=d.get('revision');
            r.onsuccess=()=>{
              if((r.result||0)!==revision)return abort(Error('Project changed in another tab. Download a backup before reloading'));
              try{d.put(state,'current');d.put(revision+1,'revision');}
              catch(e){abort(e);}
            };
          }).then(()=>{revision++;});
          queue=queue.then(write,write);
          return queue;
        }
        function change(name,expected,state){
          if(!name.trim()||name.length>100) throw Error('Enter a project name of 1–100 characters');
          return tx(['names','projects'],'readwrite',(get,set,abort)=>{
            const names=get('names'),projects=get('projects'),r=names.get(name);
            r.onsuccess=()=>{
              if(r.result?.id!==expected)return abort(Error('Saved projects changed. Reopen Projects.'));
              try{
                if(!state){projects.delete(name);names.delete(name);return;}
                projects.put(state,name);
                names.put({name,time:Date.now(),id:Date.now()+'-'+Math.random(),
                  tracks:state.tracks.length,points:state.points.length},name);
              }catch(e){abort(e);}
            };
          });
        }
        tx(['draft'],'readonly',(get,set)=>{
          const d=get('draft'),r=d.get('revision'),v=d.get('current');
          r.onsuccess=()=>{revision=r.result||0;};
          v.onsuccess=()=>set(v.result);
        }).then(data=>resolve({data,save,change,list:()=>read('names'),load:k=>read('projects',k),close:()=>db.close()}),reject);
      };
    });
  }
  root.Work={release:'web-17.3',open,parse,encode,history,connect};
})(typeof window==='undefined'?globalThis:window);
