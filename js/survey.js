// web-18.7 • Local parcel analysis. Coordinates in application order [lat, lon].
(function(root){
  'use strict';
  const G=root.Geo,fail=message=>{throw Error(message);};
  function shape(t,project){
    const coords=pts=>pts.map(project);
    if(t.p)return {type:'Point',coordinates:project(t.p)};
    if(!t.closed)return {type:'LineString',coordinates:coords(t.pts)};
    G.assertValid([t]);
    return {type:'Polygon',coordinates:[t.pts,...(t.holes||[])].map(raw=>{
      const r=G.ring(raw);return coords([...r,r[0]]);
    })};
  }
  const read=g=>new jsts.io.GeoJSONReader().read(g);
  function parts(geometry,convert){
    if(geometry.isEmpty())return [];
    function visit(g){
      if(g.type==='GeometryCollection')return g.geometries.flatMap(visit);
      const polygons=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];
      return polygons.map(rings=>{
        const [pts,...holes]=rings.map(r=>G.ring(r.map(convert)));
        return {closed:true,pts,holes};
      });
    }
    const out=visit(new jsts.io.GeoJSONWriter().write(geometry));
    G.assertValid(out);
    return out;
  }
  // Local azimuthal equidistant projection around the layer centre.
  function buffer(t,metres){
    if(!Number.isFinite(metres)||!metres||Math.abs(metres)>50000||(!t.closed&&metres<0))
      fail('Use a positive distance up to 50 km. Only polygons allow inward buffers.');
    const bb=G.bounds([t.p?[t.p]:t.pts]),lat=(bb.s+bb.n)/2,lon=(bb.w+bb.e)/2;
    const gl=(root.geodesic||root.GeographicLib).Geodesic.WGS84;
    function xy([y,x]){
      const r=gl.Inverse(lat,lon,y,x),a=r.azi1*Math.PI/180;
      if(r.s12>100000)fail('Choose a local layer within 100 km of its centre.');
      return [r.s12*Math.sin(a),r.s12*Math.cos(a)];
    }
    function ll([x,y]){
      const r=gl.Direct(lat,lon,Math.atan2(x,y)*180/Math.PI,Math.hypot(x,y));
      return [r.lat2,r.lon2];
    }
    const out=parts(read(shape(t,xy)).buffer(metres,32),ll);
    if(!out.length)fail('The inward buffer removes the whole polygon. Reduce the distance.');
    return out;
  }
  const swap=([a,b])=>[b,a];
  function parcel(t,target,side,method='geodesic'){
    if(!t.closed||!['west','east','north','south'].includes(side))fail('Choose a polygon and a starting side.');
    const total=G.measureTrack(t,true,method).area;
    if(!Number.isFinite(target)||target<=0||target>=total)fail('Target must be above zero and smaller than the selected area.');
    const geom=read(shape(t,swap)),box=G.bounds([t.pts]);
    const vertical=side==='west'||side==='east',low=side==='west'||side==='south';
    const lo=vertical?box.w:box.s,hi=vertical?box.e:box.n;
    const tolerance=Math.min(.01,target*.0001,(total-target)*.0001);
    let left=lo,right=hi;
    for(let step=0;step<52;step++){
      const mid=(left+right)/2;
      let {w,e,s,n}=box;w-=.01;e+=.01;s-=.01;n+=.01;
      if(vertical){if(low)e=mid;else w=mid;}else if(low)n=mid;else s=mid;
      const mask=read({type:'Polygon',coordinates:[[[w,s],[e,s],[e,n],[w,n],[w,s]]]});
      const selected=parts(geom.intersection(mask),swap);
      const value=selected.reduce((sum,x)=>sum+G.measureTrack(x,true,method).area,0);
      if(Math.abs(value-target)<=tolerance&&selected.length){
        const rest=parts(geom.difference(mask),swap);
        if(!rest.length)fail('No remainder. Reduce the requested area.');
        return selected.map(x=>({...x,group:'Target'})).concat(rest.map(x=>({...x,group:'Remainder'})));
      }
      if((value<target)===low)left=mid;else right=mid;
    }
    fail('Cannot reach this target reliably. Try a different side or parcel.');
  }
  function profile(t){
    if(!Array.isArray(t.elevations)||t.elevations.length!==t.pts.length)return null;
    let distance=0,up=0,down=0,min=Infinity,max=-Infinity,count=0;
    const samples=t.pts.map((p,i)=>{
      if(i)distance+=G.dist(t.pts[i-1],p);
      const h=t.elevations[i],prev=t.elevations[i-1];
      if(!Number.isFinite(h))return [distance,null];
      min=Math.min(min,h);max=Math.max(max,h);count++;
      if(Number.isFinite(prev)){up+=Math.max(0,h-prev);down+=Math.max(0,prev-h);}
      return [distance,h];
    });
    return count>=2&&distance>0?{samples,distance,up,down,min,max,count}:null;
  }
  root.Survey={release:'web-18.7',buffer,parcel,profile};
})(globalThis);
