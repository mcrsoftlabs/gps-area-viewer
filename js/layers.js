// web-18.7 • Overlay local survey boundaries using a planar edge arrangement.
(function(root){
  'use strict';
  const G=root.Geo;
  const fail=m=>{throw Error(m);};
  const cross=(a,b)=>a[0]*b[1]-a[1]*b[0], sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
  const at=(a,d,t)=>[a[0]+t*d[0],a[1]+t*d[1]];
  function area(r){
    let v=0;
    for(let i=1;i<r.length-1;i++)v+=cross(sub(r[i],r[0]),sub(r[i+1],r[0]));
    return v/2;
  }
  function inside(p,r){
    let yes=false;
    for(let i=0,j=r.length-1;i<r.length;j=i++){
      const a=r[i],b=r[j];
      if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<a[0]+(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1]))yes=!yes;
    }
    return yes;
  }
  const key=p=>p.map(x=>Math.round(x*1e10)).join(',');
  function edges(t){
    const out=[];
    [t.pts,...(t.holes||[])].forEach((raw,i)=>{
      const r=G.ring(raw);
      if((area(r)>0)!==(i===0))r.reverse();
      r.forEach((p,j)=>{
        const q=r[(j+1)%r.length],d=sub(q,p);
        out.push({p,q,d,axis:Math.abs(d[0])>Math.abs(d[1])?0:1,cuts:[0,1]});
      });
    });
    return out;
  }
  function intersect(a,b){
    const v=sub(b.p,a.p),den=cross(a.d,b.d),eps=1e-10;
    if(Math.abs(den)>1e-14*Math.hypot(...a.d)*Math.hypot(...b.d)){
      const u=cross(v,b.d)/den,w=cross(v,a.d)/den;
      if(u>=-eps&&u<=1+eps&&w>=-eps&&w<=1+eps){
        a.cuts.push(Math.max(0,Math.min(1,u)));b.cuts.push(Math.max(0,Math.min(1,w)));
      }
    }else if(Math.abs(cross(v,a.d))<1e-12*Math.hypot(...a.d)){
      for(const [x,y] of [[a,b],[b,a]])for(const p of [y.p,y.q]){
        const i=x.axis,t=(p[i]-x.p[i])/x.d[i];
        if(t>0&&t<1)x.cuts.push(t);
      }
    }
  }
  function assemble(lines){
    const starts=new Map(),loops=[];
    for(const e of lines){
      const k=key(e.p);if(!starts.has(k))starts.set(k,[]);
      starts.get(k).push(e);
    }
    for(const first of lines){
      if(first.used)continue;
      let e=first;const r=[];
      while(true){
        e.used=true;r.push(e.p);
        if(key(e.q)===key(first.p))break;
        const opts=(starts.get(key(e.q))||[]).filter(x=>!x.used);
        if(!opts.length)fail('Could not close the result safely. Check nearly coincident vertices.');
        const back=sub(e.p,e.q),angle=x=>{
          const d=sub(x.q,x.p);return (2*Math.PI-Math.atan2(cross(back,d),back[0]*d[0]+back[1]*d[1]))%(2*Math.PI);
        };
        e=opts.sort((x,y)=>angle(x)-angle(y))[0];
      }
      if(r.length<3||Math.abs(area(r))<1e-18)fail('Result is too narrow to resolve.');
      loops.push(r);
    }
    const parts=loops.filter(r=>area(r)>0).map(pts=>({pts,closed:true,holes:[]}));
    for(const h of loops.filter(r=>area(r)<0)){
      const host=parts.filter(t=>inside(h[0],t.pts)).sort((a,b)=>area(a.pts)-area(b.pts))[0];
      if(!host)fail('Unresolved inner boundary.');
      host.holes.push(h);
    }
    G.assertValid(parts);
    return parts;
  }
  function clip(a,b,op){
    const rules={union:(x,y)=>x||y,intersection:(x,y)=>x&&y,difference:(x,y)=>x&&!y};
    const rule=rules[op];
    if(!rule||!a.closed||!b.closed)fail('Choose two closed polygons.');
    G.assertValid([a,b]);
    const sets=[edges(a),edges(b)];
    if(sets[0].length*sets[1].length>12000000)fail('Too many edges. Use smaller layers.');
    for(const e of sets[0])for(const f of sets[1])intersect(e,f);
    // Coincident subedges share a record. Each oriented ring has land on its left.
    const segments=new Map();
    sets.forEach((set,i)=>set.forEach(({p,d,cuts})=>{
      cuts.sort((x,y)=>x-y);
      for(let j=1;j<cuts.length;j++){
        const x=at(p,d,cuts[j-1]),y=at(p,d,cuts[j]),u=key(x),v=key(y);
        if(u===v)continue;
        const id=u<v?u+';'+v:v+';'+u;
        if(!segments.has(id))segments.set(id,{p:x,q:y,sides:[]});
        const e=segments.get(id);e.sides[i]=key(e.p)===u;
      }
    }));
    const lines=[];
    for(const {p,q,sides} of segments.values()){
      const m=at(p,sub(q,p),.5),left=[],right=[];
      [a,b].forEach((t,i)=>{
        if(i in sides){left[i]=sides[i];right[i]=!sides[i];}
        else left[i]=right[i]=inside(m,t.pts)&&!(t.holes||[]).some(h=>inside(m,h));
      });
      const l=rule(...left),r=rule(...right);
      if(l!==r)lines.push(l?{p,q}:{p:q,q:p});
    }
    return assemble(lines);
  }
  function split(t,p,q){
    const d=sub(q,p),len=Math.hypot(...d);
    if(!t.closed||len<1e-10)fail('Choose two different points on the cutting line.');
    const u=d.map(x=>x/len),v=[-u[1],u[0]];
    let size=0;
    for(const x of t.pts)size=Math.max(size,Math.hypot(...sub(x,p)));
    size=size*1.1+.00001;
    const a=at(p,u,-size),b=at(p,u,size);
    const halves=[1,-1].map(sign=>clip(t,{closed:true,holes:[],pts:[a,b,at(b,v,sign*size),at(a,v,sign*size)]},'intersection'));
    if(halves.some(h=>!h.length))fail('The line must cross the polygon interior.');
    return halves.flat();
  }
  function divide(t,i){
    if(t.closed||!Number.isInteger(i)||i<1||i>=t.pts.length-1)fail('Choose an interior vertex.');
    return [t.pts.slice(0,i+1),t.pts.slice(i)].map(pts=>({pts,closed:false,holes:[],
      links:(t.links||[]).filter(pair=>pair.every(p=>pts.some(q=>key(p)===key(q))))}));
  }
  function merge(a,b,tol){
    if(a.closed||b.closed)fail('Select two open tracks.');
    const matches=[];
    for(const x of [false,true])for(const y of [false,true]){
      const p=a.pts.at(x?0:-1),q=b.pts.at(y?-1:0);
      if(G.dist(p,q)<=tol)matches.push([x,y,p,q]);
    }
    if(matches.length!==1)fail('Need exactly one matching pair of ends. Check gap tolerance.');
    const [x,y,p,q]=matches[0],same=G.dist(p,q)===0;
    const pts=(x?a.pts.slice().reverse():a.pts).concat((y?b.pts.slice().reverse():b.pts).slice(same?1:0));
    return {pts,closed:false,holes:[],links:[...(a.links||[]),...(b.links||[]),...(same?[]:[[p,q]])]};
  }
  root.Layers={release:'web-18.7',clip,split,divide,merge};
})(globalThis);
