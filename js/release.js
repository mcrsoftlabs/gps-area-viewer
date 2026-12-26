// web-18.6
// Load one release in dependency order, including when opened directly from disk.
(function(){
  'use strict';
  const version='web-18.6';
  const root=new URL('../',document.currentScript.src);
  const tests=document.currentScript.dataset.page==='tests';
  const status=document.getElementById('boot');
  let ready=false,changed=false;
  function message(text){
    status.hidden=false; status.textContent=text+' ';
    const button=document.createElement('button');
    button.type='button';button.textContent='Reload';button.onclick=()=>location.reload();
    status.append(button);
  }
  if('serviceWorker' in navigator && location.protocol!=='file:'){
    const previous=navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      changed=true;
      if(!ready && status.dataset.failed && !sessionStorage.getItem('gav-retry-'+version)){sessionStorage.setItem('gav-retry-'+version,'1');location.reload();}
      else if(previous && ready) message('New release available. Finish edits and save before reloading.');
    });
    navigator.serviceWorker.register(new URL('sw.js',root).href,{scope:root.href,updateViaCache:'none'})
      .then(reg=>reg.update()).catch(err=>console.warn('Offline update unavailable',err));
  }
  function load(file){
    return new Promise((ok,fail)=>{
      const s=document.createElement('script');
      s.src=new URL(file+'?v='+version,root).href;
      s.onload=ok;s.onerror=()=>fail(Error('Could not load '+file));
      document.body.append(s);
    });
  }
  (async()=>{
    if(status.dataset.version!==version) throw Error('Page version mismatch');
    for(const [name,key] of [['geo','Geo'],['survey','Survey'],['layers','Layers'],['table','Table'],['io','IO'],['work','Work'],['sheet','Sheet']]){
      await load('js/'+name+'.js');
      if(window[key]?.release!==version) throw Error('Wrong version of '+name+'.js');
    }
    if(typeof Geo.validatePolygon!=='function'||typeof Geo.coverage!=='function'||typeof Geo.coordOK!=='function')
      throw Error('Incomplete geometry library');
    if(!window.jsts?.io?.GeoJSONReader || !window.JSZip || (!tests && !window.L)) throw Error('Missing vendor library');
    window.gavReady=version;
    await load(tests?'tests/test.js':'js/app.js');
    if(!tests) await window.gavStartup;
    if(window.gavStarted!==version) throw Error('Startup failed');
    ready=true;
    status.hidden=true;
  })().catch(err=>{
    status.dataset.failed='yes';
    message(err.message+'. Check the connection and reload after the update.');
    if(changed && !sessionStorage.getItem('gav-retry-'+version)){
      sessionStorage.setItem('gav-retry-'+version,'1');location.reload();
    }
  });
})();
