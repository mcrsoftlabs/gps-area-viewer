(async()=>{
  if(window.gavReady!=='web-18.2'){
    const notice=document.createElement('p');
    notice.style.cssText='position:fixed;inset:0;z-index:5000;padding:8%;background:white;color:#12392e';
    notice.textContent='Outdated page. Reload with Ctrl + Shift + R to open Web v18.2.';
    document.body.append(notice);
    if('serviceWorker' in navigator && location.protocol!=='file:')
      navigator.serviceWorker.register(new URL('../sw.js',document.currentScript.src).href,{updateViaCache:'none'}).catch(console.warn);
    return;
  }
  window.gavStarted='web-18.2';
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
  const readGPX=body=>IO.read('Test.GPX',bytes('<gpx xmlns="http://www.topografix.com/GPX/1/1">'+body+'</gpx>'));
  const wp='<wpt lat="8.621" lon="77.152"><name>Water Authority</name></wpt>';
  test('GPX named waypoint',async()=>{const data=await readGPX(wp);check(data.points[0].name==='Water Authority');near(data.points[0].p[0],8.621,1e-9);});
  test('GPX mixed waypoint and track',async()=>{const data=await readGPX(wp+'<trk><trkseg><trkpt lat="8" lon="77"/><trkpt lat="8.1" lon="77"/></trkseg></trk>');check(data.tracks.length===1&&data.points.length===1);});
  test('GPX empty segment',async()=>check((await readGPX(wp+'<trk><trkseg/></trk>')).points.length===1));
  test('GPX single point segment',async()=>check((await readGPX('<trk><trkseg><trkpt lat="8" lon="77"/></trkseg></trk>')).points.length===1));
  test('GPX route',async()=>check((await readGPX('<rte><rtept lat="8" lon="77"/><rtept lat="8.1" lon="77"/></rte>')).tracks.length===1));
  test('GPX crossing stays line',async()=>{
    const d=await readGPX('<trk><trkseg>'+[...bow,bow[0]].map(p=>'<trkpt lat="'+p[0]+'" lon="'+p[1]+'"/>').join('')+'</trkseg></trk>');
    check(!d.tracks[0].closed && d.tracks[0].held);
  });
  // Minimal, synthetic Garmin records aimed at parser boundaries.
  const ascii=s=>Array.from(new TextEncoder().encode(s+'\0'));
  const int=n=>[n&255,n>>>8&255,n>>>16&255,n>>>24&255];
  const zero=n=>Array(n).fill(0), xy=(lat,lon)=>[lat,lon].flatMap(v=>int(Math.round(v*2147483648/180)));
  const rec=(kind,data)=>[...int(data.length),kind.charCodeAt(0),...data];
  const database=(v,...records)=>new Uint8Array([...ascii('MsRcf'),...rec('D',[106+v,0]),...rec('A',[0,0]),...ascii(v===3?'BaseCamp':'MapSource'),...records.flat(),...rec('V',[1,0])]).buffer;
  const way=(id,lat)=>rec('W',[...ascii(id),...int(0),0,...zero(22),...xy(lat,77)]);
  const track=rec('T',[...ascii('Path'),...zero(5),...int(2),...xy(8,77),1,...zero(8),1,...int(1),0,1,...zero(8),...xy(8.1,77),...zero(4)]);
  for(const v of [1,2,3]) test('Garmin v'+v+' track and waypoint',async()=>{
    const d=await IO.read('T.gdb',database(v,way('Camp',8),track));
    check(d.tracks.length===1 && d.points[0].name==='Camp');near(d.tracks[0].pts[1][0],8.1,1e-6);
  });
  test('Garmin isolated bad record',async()=>{
    const d=await IO.read('T.gdb',database(3,rec('T',[1]),track));
    check(d.tracks.length===1&&d.warnings.length===1);
  });
  test('Garmin no spurious points from truncated record',()=>rejects(()=>IO.read('T.gdb',database(2,rec('W',[1])))));
  test('Garmin saved route and named references',async()=>{
    const step=id=>[...ascii(id),...int(0),0,...zero(22),0,...zero(18),...int(0),1,...zero(10)];
    const route=rec('R',[...ascii('R'),0,1,...int(2),...step('A'),...step('B')]);
    const d=await IO.read('T.gdb',database(3,route,way('A',8),way('B',9)));
    check(d.tracks.length===1&&d.tracks[0].pts.length===2);
  });
  test('Undo and redo',()=>{
    const h=Work.history();h.push(1);h.push(2);
    check(h.step(3)===2&&h.step(2)===1&&h.step(1,true)===2&&h.step(2,true)===3);
  });
  test('Edit clears redo',()=>{
    const h=Work.history();h.push(1);h.step(2);h.push(3);check(h.step(4,true)===undefined);
  });
  test('Bounded undo',()=>{
    const h=Work.history(2);[1,2,3].forEach(i=>h.push(i));check(h.past.length===2&&h.past[0]===2);
  });
  test('Backup retains source filenames',()=>{
    const src='Water Authority.gpx',data=Work.parse(Work.encode({tracks:[{...t,src}],points:[{p:r[0],src}]}));
    check(data.tracks[0].src===src&&data.points[0].src===src);
  });
  test('Joint sources retained',()=>{
    const a={...path([[8,77],[8,78]]),src:'A.gpx'},b={...path([[8,78],[8,79]],2),src:'B.gdb'};
    check(Geo.join([a,b],1,true).tracks[0].src==='A.gpx · B.gdb');
  });
  test('Index across longitude wrap',()=>check(Geo.join([path([[0,179],[0,179.99999]]),path([[0,-179.99999],[0,-179]],2)],5,true).joined===1));
  test('Index near pole',()=>check(Geo.join([path([[89,0],[89.99999,0]]),path([[89.99999,180],[89,180]],2)],5,true).joined===1));
  test('Sparse track index',()=>{
    const many=Array.from({length:1500},(_,i)=>path([[8,70+i*.005],[8.002,70+i*.005]],i));
    check(Geo.join(many,2,true).held===many.length);
  });
  test('Oversized GPS input refused',()=>rejects(()=>IO.read('big.gpx',{byteLength:IO.MAX+1})));
  test('Drawing recovery data',()=>{
    const drawing={mode:'polygon',pts:r,log:[]};check(Work.parse({...state,drawing}).drawing.pts.length===4);
  });
  if(typeof indexedDB!=='undefined'){
    const isolated=fn=>async()=>{
      const name='gav-test-'+Date.now()+'-'+Math.random(),db=await Work.connect(name);
      try{await fn(db,name);}finally{db.close();indexedDB.deleteDatabase(name);}
    };
    test('Draft survives reopen',isolated(async(db,name)=>{
      await db.save(state);
      const second=await Work.connect(name);
      try{check(Work.parse(second.data).tracks.length===1);}finally{second.close();}
    }));
    test('Two named copies and delete',isolated(async db=>{
      await db.change('A',undefined,state);await db.change('B',undefined,{tracks:[],points:[]});
      const items=await db.list();check(items.length===2);
      await db.change('B',items.find(x=>x.name==='B').id,null);
      check((await db.list()).length===1&&(await db.load('A')).tracks.length===1);
    }));
    test('Stale project overwrite rejected',isolated(async db=>{
      await db.change('A',undefined,state);await rejects(()=>db.change('A',undefined,state));
    }));
    test('Stale draft write rejected',isolated(async(db,name)=>{
      const second=await Work.connect(name);
      try{await db.save(state);await rejects(()=>second.save(state));}finally{second.close();}
    }));
  }
  if(typeof Worker!=='undefined'&&location.protocol!=='file:'){
    const runWorker=q=>new Promise((ok,no)=>{
      const w=new Worker('../js/worker.js?v=web-18.2');
      const timeout=setTimeout(()=>finish(Error('Worker timeout')),15000);
      function finish(e,result){clearTimeout(timeout);w.terminate();if(e)no(e);else ok(result);}
      w.onerror=e=>finish(Error(e.message));
      w.onmessage=({data})=>{if(data.error)finish(Error(data.error));else if(data.result)finish(null,data.result);};
      w.postMessage({...q,method:'geodesic',tol:5});
    });
    test('Worker GPX and measurement',async()=>{
      const file=new File(['<gpx><rte><name>A &amp; B</name><rtept lat="8" lon="77"/><rtept lat="9" lon="77"/></rte></gpx>'],'demo.gpx');
      const data=await runWorker({kind:'import',file});
      check(data.tracks[0].name==='A & B'&&data.measured[0].value.len>100000);
    });
    test('Worker GPX height',async()=>{
      const file=new File(['<gpx><trk><trkseg><trkpt lat="8" lon="77"><ele>15</ele></trkpt><trkpt lat="8.01" lon="77"><ele>13</ele></trkpt></trkseg></trk></gpx>'],'height.gpx');
      const data=await runWorker({kind:'import',file});check(Survey.profile(data.tracks[0]).down===2);
    });
    test('Worker target area',async()=>near(area18((await runWorker({kind:'survey',op:'target',a:square,value:100000,side:'west'}))[0]),100000,.011));
    test('Worker buffer',async()=>check((await runWorker({kind:'survey',op:'buffer',a:square,value:50})).length===1));
    test('Worker Excel import',async()=>{
      const raw=await Table.xlsx(Table.rows([],[{name:'പേപ്പാറ',p:r[0]}]));
      const data=await runWorker({kind:'import',file:new File([raw],'demo.xlsx')});
      check(data.points[0].name==='പേപ്പാറ');
    });
    test('Worker polygon overlay',async()=>{
      const data=await runWorker({kind:'overlay',a:t,b:t,op:'union'});
      check(data.length===1);
    });
    test('Worker join',async()=>{
      const data=await runWorker({kind:'join',tracks:[path(r.concat([r[0]]))]});
      check(data.closed===1&&data.measured[0].value.area>0);
    });
  }
  const A=poly(box(77,8,.02,.02)),B=poly(box(77.01,8,.02,.02));
  const fieldArea=items=>items.reduce((sum,x)=>sum+Geo.measureTrack(x,true,'geodesic').area,0);
  const overlay=(op,x=A,y=B)=>Layers.clip(x,y,op);
  test('Union removes shared edge',()=>near(fieldArea(overlay('union')),area(box(77,8,.03,.02)),1));
  test('Intersection parcel',()=>near(fieldArea(overlay('intersection')),area(box(77.01,8,.01,.02)),1));
  test('Difference in list order',()=>check(Geo.bounds([overlay('difference')[0].pts]).e===77.01));
  test('Enclosed difference creates hole',()=>check(overlay('difference',A,poly(box(77.005,8.005,.005,.005)))[0].holes.length===1));
  test('Identical boundary difference',()=>check(!overlay('difference',A,A).length));
  test('Opposite winding',()=>check(overlay('intersection',A,poly(A.pts.slice().reverse())).length===1));
  test('Separate union keeps both parcels',()=>check(overlay('union',A,poly(box(77.1,8))).length===2));
  test('Touch only has no common area',()=>check(!overlay('intersection',A,poly(box(77.02,8))).length));
  test('Point contact keeps two rings',()=>check(overlay('union',A,poly(box(77.02,8.02))).length===2));
  test('Split across a parcel',()=>check(Layers.split(A,[8.01,77],[8.01,77.01]).length===2));
  test('Split crossing a hole',()=>check(Layers.split(poly(A.pts,[box(77.005,8.005)]),[8.01,77],[8.01,77.01]).length===2));
  test('Missed cut rejected',()=>rejects(()=>Layers.split(A,[9,77],[9,78])));
  test('Track split shares vertex',()=>{const [a,b]=Layers.divide(path(r),2);check(a.pts.at(-1)===b.pts[0]&&b.pts.length===2);});
  test('Endpoint split refused',()=>rejects(()=>Layers.divide(path(r),0)));
  test('Track merge reverses when needed',()=>check(Layers.merge(path(r.slice(0,2)),path([r[2],r[1]]),5).pts.length===3));
  test('Distant manual merge rejected',()=>rejects(()=>Layers.merge(path(r.slice(0,2)),path(r.slice(2)),5)));
  test('Malayalam CSV quoted fields',()=>{const name='പേപ്പാറ, "A"';check(Table.convert(Table.parse(Table.csv(Table.rows([],[{name,p:r[0]}])))).points[0].name===name);});
  test('CSV polygon with hole',()=>check(Table.convert(Table.parse(Table.csv(Table.rows([poly(r,[h])],[])))).tracks[0].holes.length===1));
  test('CSV rejects missing longitude',()=>rejects(()=>Table.convert(Table.parse('Lat,Lon\n8,\n'))));
  test('CSV formula escape',()=>check(Table.csv([['=1+1']]).includes("'=1+1")));
  test('Excel coordinate workbook',async()=>{
    const data=await Table.xlsx(Table.rows([A],[{name:'പേപ്പാറ',p:r[0]}]));
    const result=await IO.read('sample.xlsx',data.buffer);
    check(result.points[0].name==='പേപ്പാറ'&&result.tracks[0].closed);
  });
  test('Styles retained in project backup',()=>check(Work.parse(Work.encode({tracks:[{...t,color:'#009988',pattern:'dash'}],points:[]})).tracks[0].pattern==='dash'));
  test('Landscape PDF with survey note',async()=>{
    const data=await Sheet.sketch({title:'പേപ്പാറ',orientation:'landscape',labels:true,note:'Survey',author:'MCR',tracks:[{...A,value:'1 ha',pattern:'dash'}],points:[],area:'1 ha',perim:'1 km',method:'WGS84',date:'Test'});
    check(data.length>5000);
  });
  const over=path([[8.000003,77],[7.999,77],[7.999,77.001],[8,77.001],[8,76.999997]]);
  test('Overshoot stays open until confirmed',()=>{const j=Geo.join([over],20,true);check(j.crossed===1&&!j.tracks[0].closed);});
  test('Short crossing gives validated copy',()=>{
    const before=JSON.stringify(over),fix=Geo.endCrossing(over,20);
    check(fix&&fix.start<1&&fix.end<1&&!Geo.validatePolygon(fix.pts)&&JSON.stringify(over)===before);
    near(fix.point[0],8,1e-10);near(fix.point[1],77,1e-10);
  });
  test('No crossing suggestion outside tolerance',()=>check(!Geo.endCrossing(over,.1)));
  test('Long overshoot remains open',()=>check(!Geo.endCrossing(path([[8.00003,77],...over.pts.slice(1)]),20)));
  test('No trim for estimated connectors',()=>check(!Geo.endCrossing({...over,links:[[r[0],r[1]]]},20)));
  test('Internal crossing still rejected',()=>check(!Geo.endCrossing(path([over.pts[0],over.pts[1],[7.9999,77.0008],[7.9991,77.0008],[7.9999,77.0002],...over.pts.slice(2)]),20)));
  const click={type:'mouse',time:1000,x:80,y:40,target:'s3'};
  test('Single click cannot insert',()=>check(!Geo.doubleHit(null,click)));
  test('Double click on same segment',()=>check(Geo.doubleHit(click,{...click,time:1250,x:83})));
  test('Double tap on touch',()=>check(Geo.doubleHit({...click,type:'touch'},{...click,time:1190,type:'touch',y:50})));
  test('Slow or distant clicks ignored',()=>check(!Geo.doubleHit(click,{...click,time:1550})&&!Geo.doubleHit(click,{...click,x:120})));
  test('Segment and vertex never form a pair',()=>check(!Geo.doubleHit(click,{...click,target:'v3'})));
  test('Touch and mouse cannot combine',()=>check(!Geo.doubleHit(click,{...click,type:'touch'})));
  const source={src:'survey.gdb',pts:[[8,77],[8,77.001],[8.001,77.001]]};
  const nearby={src:source.src,id:20,p:[8.000008,77.001]};
  test('One nearby waypoint follows vertex',()=>check(Geo.vertexLinks(source,[nearby]).get(1)===20));
  test('Different source stays put',()=>check(!Geo.vertexLinks(source,[{...nearby,src:'other.gdb'}]).size));
  test('Distant waypoint stays put',()=>check(!Geo.vertexLinks(source,[{...nearby,p:[8.0001,77.001]}]).size));
  test('Two nearby waypoint candidates stay put',()=>check(!Geo.vertexLinks(source,[nearby,{...nearby,id:21}]).size));
  test('Waypoint near two vertices stays put',()=>check(!Geo.vertexLinks({...source,pts:[...source.pts,nearby.p]},[nearby]).size));
  test('Insertion shifts link without moving marker',()=>{
    const links=Geo.editLinks(new Map([[1,20]]),[{k:'ins',i:0}]);
    check(!links.has(1)&&links.get(2).id===20&&!links.get(2).moved);
  });
  test('Moved waypoint survives undo and redo by log replay',()=>{
    const base=new Map([[1,20]]),log=[{k:'del',i:0},{k:'mv',i:0}];
    check(Geo.editLinks(base,log).get(0).moved&&!Geo.editLinks(base,log.slice(0,1)).get(0).moved&&Geo.editLinks(base,log).get(0).id===20);
  });
  test('Deleting vertex releases its marker',()=>check(!Geo.editLinks(new Map([[1,20]]),[{k:'mv',i:1},{k:'del',i:1}]).size));
  const pixel173=(x,y)=>({x,y}),span=[pixel173(-500,100),pixel173(1500,100)];
  test('Insert with both endpoints offscreen',()=>{
    const hit=Geo.segmentHit(span,false,pixel173(500,102),12);
    check(hit.j===0&&hit.k===1&&hit.vertex===null&&hit.t===.5);
  });
  test('One endpoint outside screen',()=>check(Geo.segmentHit([pixel173(20,10),pixel173(20,2500)],false,pixel173(20,100),12).vertex===null));
  test('Closing edge retains insertion index',()=>{
    const hit=Geo.segmentHit([pixel173(-500,0),pixel173(0,600),pixel173(500,0)],true,pixel173(0,1),12);
    check(hit.j===2&&hit.k===0&&hit.vertex===null);
  });
  test('Open track has no closing edge',()=>check(!Geo.segmentHit([pixel173(-500,0),pixel173(0,600),pixel173(500,0)],false,pixel173(0,1),12)));
  test('Hidden endpoint cannot be duplicated',()=>check(Geo.segmentHit(span,false,pixel173(-499,100),12).vertex===0));
  test('Outside click tolerance ignored',()=>check(!Geo.segmentHit(span,false,pixel173(500,120),12)));
  test('Dense layer preserves actual vertex order',()=>{
    const pts=Array.from({length:2695},(_,i)=>pixel173((i-1200)*100,0));
    const hit=Geo.segmentHit(pts,false,pixel173(50,6),18);
    check(hit.j===1200&&hit.k===1201&&hit.vertex===null);
  });
  const square=poly(box(77,8,.01,.01)),area18=x=>Geo.measureTrack(x,true,'geodesic').area;
  for(const side of ['west','east','north','south'])test('Target from '+side,()=>{
    const [a,b]=Survey.parcel(square,200000,side);
    near(area18(a),200000,.011);near(area18(a)+area18(b),area18(square),.1);
    const x=Geo.bounds([a.pts]),y=Geo.bounds([b.pts]);
    check(({west:x.e===y.w,east:x.w===y.e,south:x.n===y.s,north:x.s===y.n})[side]);
  });
  test('Parcel with enclave',()=>{
    const p=poly(square.pts,[box(77.004,8.004,.002,.002)]);
    const [a,b]=Survey.parcel(p,area18(p)/2,'west');near(area18(a),area18(b),.1);
  });
  test('Impossible target rejected',()=>rejects(()=>Survey.parcel(square,area18(square),'west')));
  test('Point buffer radius',()=>{for(const p of Survey.buffer({p:[8,77]},100)[0].pts)near(Geo.dist([8,77],p),100);});
  test('Line buffer',()=>check(area18(Survey.buffer({pts:square.pts.slice(0,2)},10)[0])>21000));
  test('Outward buffer',()=>check(area18(Survey.buffer(square,50)[0])>area18(square)));
  test('Inward buffer',()=>check(area18(Survey.buffer(square,-50)[0])<area18(square)));
  test('Vanishing buffer',()=>rejects(()=>Survey.buffer(square,-2000)));
  test('Negative point radius',()=>rejects(()=>Survey.buffer({p:[8,77]},-5)));
  test('No invented elevation',()=>check(Survey.profile(square)===null));
  test('Elevation gaps',()=>{const p=Survey.profile({...square,elevations:[12,10,null,50]});check(p.up===0&&p.down===2&&p.count===3);});
  test('KML altitude',async()=>{
    const doc='<kml><Placemark><LineString><coordinates>77,8,42 77,8.01,51</coordinates></LineString></Placemark></kml>';
    const data=await IO.read('line.kml',new TextEncoder().encode(doc).buffer,false,0);
    check(Survey.profile(data.tracks[0]).up===9);
  });
  const paper18={title:'Survey',tracks:[t],points:[],area:'121 ha',perim:'4 km',method:'WGS84',date:'Test',paper:'A3',orientation:'landscape'};
  test('A3 fixed scale sheet',async()=>check(new TextDecoder().decode(await Sheet.sketch({...paper18,scale:25000})).includes('1190.55 841.89')));
  test('Reject cropped scale',()=>rejects(()=>Sheet.sketch({...paper18,scale:10})));
  test('KML height round trip with gap',async()=>{
    const line={name:'Ridge',closed:false,pts:square.pts,elevations:[0,-2,null,10]};
    const out=await IO.read('demo.kml',new TextEncoder().encode(IO.toKML('Height',[line],[])).buffer,false,0);
    check(JSON.stringify(out.tracks[0].elevations)===JSON.stringify(line.elevations));
  });
  test('KML export without artificial heights',async()=>{
    const out=await IO.read('demo.kml',new TextEncoder().encode(IO.toKML('Outline',[square],[])).buffer,false,0);
    check(!out.tracks[0].elevations);
  });
  const lines=[];let failed=0;
  for(const {name,run} of tests)try{await run();lines.push('PASS  '+name);}catch(e){failed++;lines.push('FAIL  '+name+'  '+e.message);}
  const report=[(tests.length-failed)+'/'+tests.length+' passed',...lines].join('\n');
  if(document.getElementById)document.getElementById('results').textContent=report;
  else {console.log(report);if(failed)process.exitCode=1;}
})();
