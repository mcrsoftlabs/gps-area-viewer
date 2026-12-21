// web-17.2 · first worksheet, decimal WGS84 coordinates
(function(root){
  'use strict';
  const header=['Name','Latitude','Longitude','Type','Group','Ring','Vertex'];
  const bad=m=>{throw Error(m);};
  function rows(tracks,points){
    const out=[header];
    for(const w of points)out.push([w.name,...w.p,'Point','','','']);
    tracks.forEach((t,i)=>[t.pts,...(t.holes||[])].forEach((r,j)=>r.forEach(([lat,lon],k)=>
      out.push([t.name,lat,lon,t.closed?'Polygon':'Track',i+1,j,k+1]))));
    return out;
  }
  function csv(data){
    const quote=v=>typeof v==='number'?v:'"'+String(v).replace(/^(?=\s*[=+@\-])/,"'").replaceAll('"','""')+'"';
    return '\uFEFF'+data.map(row=>row.map(quote).join(',')).join('\r\n');
  }
  function parse(s){
    const out=[];let row=[],field='',quoted=false;
    s=s.replace(/^\uFEFF/,'');
    const sep=s.split(/[\r\n]/,1)[0].includes('\t')?'\t':s.split(/[\r\n]/,1)[0].includes(';')?';':',';
    for(let i=0;i<=s.length;i++){
      const c=s[i]??'\n';
      if(c==='"'){
        if(quoted&&s[i+1]==='"'){field+='"';i++;}else quoted=!quoted;
      }else if(!quoted&&(c===sep||c==='\r'||c==='\n')){
        row.push(field.trim());field='';
        if(c!==sep){if(row.some(Boolean))out.push(row);row=[];}
      }else field+=c;
    }
    if(quoted)bad('Unclosed CSV field');
    return out;
  }
  function convert(data){
    const h=(data[0]||[]).map(x=>String(x).trim().toLowerCase().replace(/[ _-]/g,''));
    const col=(...keys)=>h.findIndex(k=>keys.includes(k));
    const la=col('latitude','lat','അക്ഷാംശം'),lo=col('longitude','long','lon','lng','രേഖാംശം'),nm=col('name','label','pointname','പേര്');
    if(la<0||lo<0)bad('First row needs Latitude and Longitude columns in decimal degrees.');
    const groups=new Map(),points=[],tracks=[];
    for(let i=1;i<data.length;i++){
      const r=data[i];if(!r.some(x=>String(x??'').trim()))continue;
      const val=j=>String(r[j]??'').trim(),num=j=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(val(j))?Number(val(j)):NaN;
      const p=[num(la),num(lo)],name=val(nm),kind=val(col('type')).toLowerCase()||'point';
      if(!Geo.coordOK(p))bad('Invalid coordinates at row '+(i+1));
      if(['point','waypoint','wpt'].includes(kind)){points.push({p,name:name||'Point '+i});continue;}
      if(!['track','polygon'].includes(kind))bad('Unknown geometry at row '+(i+1));
      const group=val(col('group'))||name||'1',ring=Number(val(col('ring')));
      if(!Number.isSafeInteger(ring)||ring<0||ring>10000||kind==='track'&&ring)bad('Invalid ring at row '+(i+1));
      if(!groups.has(group))groups.set(group,{name:name||kind+' '+group,closed:kind==='polygon',rings:new Map()});
      const t=groups.get(group);
      if(t.closed!==(kind==='polygon'))bad('Mixed geometry in group '+group);
      if(!t.rings.has(ring))t.rings.set(ring,[]);
      t.rings.get(ring).push(p);
    }
    for(const {name,closed,rings} of groups.values()){
      const pts=rings.get(0);rings.delete(0);
      if(!pts||pts.length<(closed?3:2))bad('Missing vertices for '+name);
      tracks.push({name,closed,pts:closed?Geo.ring(pts):pts,holes:[...rings.values()].map(Geo.ring)});
    }
    if(!tracks.length&&!points.length)bad('No coordinate rows.');
    Geo.assertValid(tracks);return {tracks,points,links:[],warnings:[]};
  }
  const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  function xlsx(data){
    if(data.length>1048576)bad('Too many spreadsheet rows.');
    const z=new JSZip(),xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const file=(name,s)=>z.file(name,xml+s);
    const edge=(type,target)=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>';
    file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
    file('_rels/.rels',edge('officeDocument','xl/workbook.xml'));
    file('xl/_rels/workbook.xml.rels',edge('worksheet','worksheets/sheet1.xml'));
    file('xl/workbook.xml','<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="Coordinates" sheetId="1" r:id="rId1"/></sheets></workbook>');
    const escape=s=>String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const body=data.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((x,j)=>'<c r="'+String.fromCharCode(65+j)+(i+1)+'"'+(typeof x==='number'?'><v>'+x+'</v>':' t="inlineStr"><is><t>'+escape(x)+'</t></is>')+'</c>').join('')+'</row>').join('');
    file('xl/worksheets/sheet1.xml','<worksheet xmlns="'+main+'"><cols><col min="1" max="1" width="35" customWidth="1"/><col min="2" max="7" width="20" customWidth="1"/></cols><sheetData>'+body+'</sheetData></worksheet>');
    return z.generateAsync({type:'uint8array',compression:'DEFLATE'});
  }
  async function read(buf){
    const z=await JSZip.loadAsync(buf),budget={left:32*1024*1024};
    const all=(n,t)=>Array.from(n.getElementsByTagNameNS('*',t));
    async function doc(name){
      const entry=z.file('xl/'+name+(name.endsWith('.rels')?'':'.xml'));
      if(!entry)bad('Missing Excel sheet or workbook component.');
      const s=new TextDecoder().decode(await IO.extract(entry,budget));
      if(/<!DOCTYPE|<!ENTITY/i.test(s))bad('Invalid worksheet XML');
      const d=new DOMParser().parseFromString(s,'application/xml');
      if(d.getElementsByTagName('parsererror').length)bad('Invalid Excel file');
      return d;
    }
    const text=n=>all(n,'t').map(t=>t.textContent).join('');
    const shared=z.file('xl/sharedStrings.xml')?all(await doc('sharedStrings'),'si').map(text):[];
    const sheet=all(await doc('workbook'),'sheet')[0],id=sheet?.getAttribute('r:id');
    const target=all(await doc('_rels/workbook.xml.rels'),'Relationship').find(x=>x.getAttribute('Id')===id)?.getAttribute('Target');
    const path=target?.replace(/^\/xl\//,'').replace(/\.xml$/,'');
    if(!/^worksheets\/[\w-]+$/.test(path))bad('Choose a workbook with a regular first worksheet.');
    return all(await doc(path),'row').map(r=>{
      const values=[];
      for(const cell of all(r,'c')){
        const type=cell.getAttribute('t'),raw=all(cell,'v')[0]?.textContent??'';
        const letters=cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
        const i=letters?[...letters].reduce((v,x)=>v*26+x.charCodeAt(0)-64,0)-1:values.length;
        if(i>16383)bad('Invalid column');
        values[i]=type==='s'?shared[Number(raw)]:type==='inlineStr'?text(cell):raw;
      }
      return values;
    }).filter(r=>r.some(Boolean));
  }
  root.Table={release:'web-17.2',rows,csv,parse,convert,xlsx,read};
})(globalThis);
