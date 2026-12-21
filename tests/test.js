(async()=>{
  if(window.gavReady!=='web-15.1'){
    const notice=document.createElement('p');
    notice.style.cssText='position:fixed;inset:0;z-index:5000;padding:8%;background:white;color:#12392e';
    notice.textContent='Outdated page. Reload with Ctrl + Shift + R to open Web v15.1.';
    document.body.append(notice);
    if('serviceWorker' in navigator && location.protocol!=='file:')
      navigator.serviceWorker.register(new URL('../sw.js',document.currentScript.src).href,{updateViaCache:'none'}).catch(console.warn);
    return;
  }
  window.gavStarted='web-15.1';
  const tests=[],test=(name,run)=>tests.push({name,run});
  const check=v=>{if(!v) throw Error('Assertion failed');};
  const near=(v,w,t=.01)=>check(Math.abs(v-w)<t);
  async function rejects(f){try{await f();}catch(e){return;}throw Error('Expected rejection');}
  const box=(x=77.1,y=8.6,w=.01,h=.01)=>[[y,x],[y,x+w],[y+h,x+w],[y+h,x]];
  const path=(pts,id=1)=>({pts,id,on:true,closed:false,holes:[],name:'Test'});
  const poly=(pts,holes=[])=>({...path(pts),closed:true,holes});
  const r=box(),h=box(77.102,8.602,.004,.004),t=poly(r), bow=[r[0],r[2],r[1],r[3]];
  const bad=[[8.6,77.1],[8.61,77.1],[8.600001,77.1]];
  const area=p=>Geo.measure(p,true,'geodesic').area;
  const net=(...ts)=>Geo.coverage(ts,'geodesic');
  test('WGS84 reference',()=>near(area(r),1217416.158327));
  test('UTM 43N reference',()=>near(Geo.measure(r,true,'utm43').area,1218059.572893));
  test('DMS',()=>near(Geo.parseCoord("8°37′07.0″N, 77°05′55.7″E")[0],8.61861111,1e-7));
  test('Valid ring with repeated closing point',()=>check(!Geo.validatePolygon([...r,r[0]])));
  test('Zero area',()=>check(Geo.validatePolygon(bad)));
  test('Duplicate vertex',()=>check(Geo.validatePolygon([...r,r[1]])));
  test('Bow tie',()=>check(Geo.validatePolygon(bow)));
  test('Auto join valid',()=>check(Geo.join(r.map((p,i)=>path([p,r[(i+1)%4]],i)),1,true).closed===1));
  test('Auto join collinear',()=>check(Geo.join([path(bad)],1,true).held===1));
  test('Ambiguous endpoints',()=>check(Geo.join(r.slice(1).map((p,i)=>path([p,r[0]],i)),1,true).held===3));
  test('Hole subtraction',()=>near(Geo.measureTrack(poly(r,[h]),true,'geodesic').area,area(r)-area(h)));
  test('Outside hole',()=>rejects(()=>Geo.measureTrack(poly(r,[box(78)]),true,'geodesic')));
  test('Hole touches border',()=>check(Geo.validatePolygon(r,[box(77.1,8.601,.003,.003)])));
  test('Overlapping holes',()=>check(Geo.validatePolygon(r,[h,box(77.103,8.603,.004,.004)])));
  test('Nested holes',()=>check(Geo.validatePolygon(r,[h,box(77.103,8.603,.001,.001)])));
  test('Touch only',()=>near(net(t,poly(box(r[1][1]))).overlap,0));
  test('Overlap',()=>near(net(t,poly(box(77.105))).overlap,area(box(77.105,8.6,.005))));
  test('Intersecting triangles',()=>near(net(poly([r[0],r[1],r[2]]),poly([r[0],r[1],r[3]])).overlap,area([r[0],r[1],[8.605,77.105]]),.05));
  test('Island in hole',()=>near(net(poly(r,[h]),poly(h)).net,area(r)));
  test('Triple counting removed',()=>near(net(t,t,t).net,area(r)));
  test('Triple overlap counted once',()=>near(net(t,t,t).overlap,area(r)));
  test('Contained polygon',()=>near(net(t,poly(h)).net,area(r)));
  test('Invalid KML export',()=>rejects(()=>IO.toKML('test',[poly(bow)],[])));
  test('Invalid SHP export',()=>rejects(()=>IO.toSHP('test',[poly(bad)],[])));
  const bytes=s=>new TextEncoder().encode(s).buffer;
  const gpx=x=>bytes('<gpx><trk>'+[77,x].map(v=>'<trkseg><trkpt lat="8.6" lon="'+v+'"/><trkpt lat="8.6" lon="'+(v+.001)+'"/></trkseg>').join('')+'</trk></gpx>');
  test('Distant GPX segments',async()=>{const a=await IO.read('a.gpx',gpx(77.1),true,20);check(a.skipped===1);near(a.tracks.reduce((n,p)=>n+Geo.measureTrack(p,false,'geodesic').len,0),220.15219);});
  test('Default merge off',async()=>check((await IO.read('a.gpx',gpx(77.00101))).tracks.length===2));
  test('Near merge flagged',async()=>check((await IO.read('a.gpx',gpx(77.00101),true,20)).links.length===1));
  test('Malformed waypoint',()=>rejects(()=>IO.read('a.gpx',bytes('<gpx><wpt lat="8x" lon="77"/></gpx>'))));
  test('Damaged archive',()=>rejects(()=>IO.read('a.kmz',bytes('PK123'))));
  test('Empty file',()=>rejects(()=>IO.read('a.gpx',bytes(''))));
  test('Bad GDB',()=>rejects(()=>IO.read('a.gdb',bytes('bad'))));
  test('KML round trip',async()=>check((await IO.read('t.kml',bytes(IO.toKML('Test',[poly(r,[h]),path(r.slice(0,3))],[])))).tracks[0].holes.length===1));
  test('Multiple KML entries',async()=>{const z=new JSZip();for(const f of ['doc.kml','other.kml']) z.file(f,IO.toKML('Test',[t],[]));check((await IO.read('a.kmz',await z.generateAsync({type:'arraybuffer'}))).tracks.length===2);});
  const state={tracks:[t],points:[]};
  test('Backup round trip',()=>check(Work.parse(Work.encode(state)).tracks.length===1));
  test('Quota keeps previous save',async()=>{let old=Work.encode(state),raw=old;const s=Work.open({getItem:()=>raw,setItem(){throw Error('full');},removeItem(){raw=null;}});
    await rejects(()=>s.save({...state,title:'Next'}));check(raw===old);});
  test('Other tab retained',async()=>{let raw=null;const s=Work.open({getItem:()=>raw,setItem:(_,v)=>raw=v});raw='changed';await rejects(()=>s.save(state));check(raw==='changed');});
  test('Invalid backup',()=>rejects(()=>Work.parse(Work.encode({...state,tracks:[poly(bow)]}))));
  test('A4 map generation',async()=>{const data=await Sheet.sketch({title:'Demo',tracks:[t],points:[],area:'121.742 ha',perim:'4.413 km',method:'WGS84',date:'Test'});check(new TextDecoder().decode(data.slice(0,5))==='%PDF-');});
  const lines=[];let failed=0;
  for(const {name,run} of tests)try{await run();lines.push('PASS  '+name);}catch(e){failed++;lines.push('FAIL  '+name+'  '+e.message);}
  const report=[(tests.length-failed)+'/'+tests.length+' passed',...lines].join('\n');
  if(document.getElementById)document.getElementById('results').textContent=report;
  else {console.log(report);if(failed)process.exitCode=1;}
})();
