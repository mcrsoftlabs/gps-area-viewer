// web-18.6 · Dedicated, disposable worker. No project storage or network uploads.
self.window=self;
importScripts('../vendor/geographiclib.js','../vendor/jszip.js','../vendor/sax.js','../vendor/jsts.js',
  'geo.js?v=web-18.6','survey.js?v=web-18.6','layers.js?v=web-18.6','table.js?v=web-18.6','io.js?v=web-18.6','work.js?v=web-18.6');
if([Geo,IO,Work,Layers,Table,Survey].some(x=>x.release!=='web-18.6')) throw Error('Worker version mismatch');

// Keep just the nodes used by IO, skipping timestamps and extensions.
class Element {
  constructor(name,parent,attrs){
    this.localName=name;
    this.parentNode=parent;
    this.children=[];
    this.textContent='';
    if(attrs){this.attrs=attrs;}
  }
  getAttribute(k){return this.attrs?.[k];}
  getElementsByTagNameNS(_,tag){
    const list=[];
    function walk(node){
      for(const c of node.children){
        if(c.localName===tag) list.push(c);
        if(c.children.length) walk(c);
      }
    }
    walk(this);
    return list;
  }
  getElementsByTagName(tag){return this.getElementsByTagNameNS('*',tag);}
}
const keep=new Set('ele sheet Relationship row c v t si wpt name trk trkseg trkpt rte rtept Placemark Polygon outerBoundaryIs innerBoundaryIs LinearRing coordinates Track coord LineString Point'.split(' '));
self.DOMParser=class {
  parseFromString(s){
    const parser=sax.parser(true,{strictEntities:true}), doc=new Element('#document'),stack=[doc];
    let n=0;
    parser.onopentag=({name,attributes})=>{
      if(stack.length>128 || ++n>4000000) throw RangeError('XML too complex. Split the file.');
      const tag=name.split(':').pop(), parent=stack.at(-1);
      if(stack.length===1 && doc.children.length) throw Error('Multiple roots');
      if(stack.length===1 || keep.has(tag)){
        const c=new Element(tag,parent,attributes);
        parent.children.push(c);stack.push(c);
      }else stack.push(parent);
    };
    parser.onclosetag=()=>stack.pop();
    parser.ontext=parser.oncdata=text=>{
      const e=stack.at(-1);
      if(e.localName==='ele'||e.localName==='t'||e.localName==='v'||e.localName==='name'||e.localName==='coordinates'||e.localName==='coord') e.textContent+=text;
    };
    try{
      for(let i=0;i<s.length;i+=65536){
        parser.write(s.slice(i,i+65536));
        if(i%1048576===0) postMessage({progress:.12+.57*i/s.length});
      }
      parser.close();
      if(!doc.children.length) throw Error('Missing root');
      doc.documentElement=doc.children[0];
      return doc;
    }catch(e){
      if(e instanceof RangeError) throw e;
      return {getElementsByTagName:()=>[true]};
    }
  }
};
self.onmessage=async({data:q})=>{
  try{
    let result;
    if(q.kind==='survey'){postMessage({result:q.op==='buffer'?Survey.buffer(q.a,q.value):Survey.parcel(q.a,q.value,q.side,q.method)});return;}
    if(q.kind==='overlay'){postMessage({result:q.op==='split'?Layers.split(q.a,q.p,q.q):Layers.clip(q.a,q.b,q.op)});return;}
    if(q.kind==='coverage'){
      try{postMessage({result:{stats:Geo.coverage(q.tracks,q.method)}});}
      catch(e){postMessage({result:{error:e.message}});}
      return;
    }
    if(q.kind==='join') result=Geo.join(q.tracks,q.tol,true);
    else if(q.kind==='backup') result=Work.parse(await q.file.text());
    else if(q.kind==='import'){
      const buf=await q.file.arrayBuffer();
      postMessage({progress:.12});
      result=await IO.read(q.file.name,buf,q.merge,q.tol);
    }else throw Error('Unknown operation');
    if(q.kind!=='backup'){
      const measured=[];
      for(const t of result.tracks){
        if(measured.length%100===0) postMessage({progress:.72+.25*measured.length/result.tracks.length});
        const check=q.close&&!t.closed&&!t.held&&t.pts.length>2;
        const error=check?Geo.validatePolygon(t.pts,t.holes):undefined;
        const closed=t.closed||!!(check&&!error);
        measured.push({error,key:q.method+closed,value:Geo.measureTrack(t,closed,q.method)});
      }
      result.measured=measured;
    }
    postMessage({result});
  }catch(e){postMessage({error:e.message||String(e)});}
};
