(function(root){
  'use strict';
  const DIRECTORY='tiendas', BASE=['equipos','registros','limpiezaPlanes','limpiezaEventos','revisiones'];
  const KEY='rt_default_store_beta';
  const $=id=>document.getElementById(id);
  const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  const fields=['company','cif','name','code','address','manager'];
  let api, stores=[], current;
  const names=s=>BASE.map(n=>s.primary?n:n+'_'+s.id);
  const profile=()=>Object.fromEntries(['id','companyId',...fields].map(k=>[k,current[k]]));
  const title=s=>[s.code,s.name].filter(Boolean).join(' · ') || 'Mi tienda';
  const find=id=>stores.find(s=>s.id===id);
  const selected=()=>current;
  const people=()=>current.people||[];
  const validId=s=>typeof s==='string' && /^[a-f0-9]{32}$/.test(s);
  function validate(s) {
    if(!s||!validId(s.id)||!validId(s.companyId)||!fields.every(k=>typeof s[k]==='string'&&s[k].length<=160)||
       !Array.isArray(s.people)||s.people.some(n=>typeof n!=='string'||n.length>120)||!Number.isFinite(s.since)||
       !Number.isInteger(s.repeat)||s.repeat<5||s.repeat>720||typeof s.notify!=='boolean')throw Error('Datos de tienda no válidos');
    return s;
  }
  function fresh(primary=false){
    return {id:uid(),companyId:uid(),primary,company:'',cif:'',code:'',name:'',address:'',manager:'',people:[],since:Date.now(),notify:false,repeat:30};
  }
  function atomic(tables,write){
    return new Promise((resolve,reject)=>{
      const tx=api.db().transaction([...new Set(tables)],'readwrite');
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error||Error('No se pudo guardar la tienda'));
      try{write(tx);}catch(e){tx.abort();reject(e);}
    });
  }
  const read=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  async function init(config){
    api=config;
    stores=await read(api.db().transaction(DIRECTORY).objectStore(DIRECTORY).getAll());
    if(!stores.length){
      const first=fresh(true);
      first.company=localStorage.getItem('rt_company_name_v1')||'';
      first.since=Number(localStorage.getItem('rt_monitoring_since_v2'))||Date.now();
      await atomic([DIRECTORY],tx=>tx.objectStore(DIRECTORY).add(first));
      stores=[first];
    }
    current=find(localStorage.getItem(KEY))||stores.find(s=>s.primary)||stores[0];
    localStorage.setItem(KEY,current.id);
    bind();render();
  }
  function choose(id){
    if(!find(id))throw Error('Selecciona una tienda');
    localStorage.setItem(KEY,id);
    location.reload();
  }
  function options(el,items,value){
    el.replaceChildren(...items.map(([id,label])=>new Option(label,id)));
    if(items.some(([id])=>id===value))el.value=value;
  }
  function picker(prefix,preferred=current){
    const c=$(prefix+'Company'),s=$(prefix+'Store');
    const companies=new Map(stores.map(p=>[p.companyId,p.company||'Mi empresa']));
    options(c,[...companies],preferred.companyId);
    function fill(){
      options(s,stores.filter(p=>p.companyId===c.value).map(p=>[p.id,title(p)]),preferred.id);
      if(prefix==='out')api.updateDevices(s.value);
    }
    c.onchange=fill;fill();
  }
  function form(store){
    for(const k of fields)$(k==='company'?'companyNameInput':'shop_'+k).value=store[k];
    $('shop_people').value=store.people.join('\n');
    $('shop_notify').checked=store.notify;
    $('shop_repeat').value=store.repeat;
  }
  function render(){
    picker('active');picker('out');form(current);
    $('homeShop').textContent=title(current);
    if($('shopLabel'))$('shopLabel').textContent=title(current);
    $('storeMode').value='edit';
    $('storeSubmit').textContent='Guardar cambios';
    $('staffNames').replaceChildren(...people().map(n=>new Option(n,n)));
  }
  async function save(values){
    const next=stores.map(p=>p.id===values.id?values:p.companyId===values.companyId?
      {...p,company:values.company,cif:values.cif}:p);
    if(!find(values.id)){
      await api.ensure(names(values));
      next.push(values);
    }
    await atomic([DIRECTORY],tx=>{for(const s of next)tx.objectStore(DIRECTORY).put(validate(s));});
    stores=next;current=find(current.id);
  }
  async function rename(name){
    if(current.company!==name)await save({...current,company:name});
    render();
  }
  function bind(){
    $('useStore').onclick=()=>choose($('activeStore').value);
    $('storeMode').onchange=()=>{
      const mode=$('storeMode').value;
      form(mode==='edit'?current:mode==='branch'?{...fresh(),company:current.company,cif:current.cif}:fresh());
      $('storeSubmit').textContent=mode==='edit'?'Guardar cambios':'Crear y usar esta tienda';
    };
    $('companySettingsForm').onsubmit=async e=>{
      e.preventDefault();
      const btn=$('storeSubmit');
      if(btn.disabled)return;
      btn.disabled=true;
      try{
        const mode=$('storeMode').value;
        const s=mode==='edit'?{...current}:fresh();
        if(mode==='branch')s.companyId=current.companyId;
        for(const k of fields)s[k]=$(k==='company'?'companyNameInput':'shop_'+k).value.trim();
        s.company=api.validName(s.company);
        if(mode!=='edit'&&!s.name)throw Error('Escribe el nombre comercial de la nueva tienda.');
        if(s.code&&stores.some(t=>t.id!==s.id&&t.companyId===s.companyId&&t.code===s.code))throw Error('El código de tienda ya existe en esta empresa.');
        s.people=[...new Set($('shop_people').value.split(/[\n,;]/).map(v=>v.trim()).filter(Boolean))];
        s.notify=$('shop_notify').checked;
        s.repeat=Number($('shop_repeat').value);
        await save(validate(s));
        if(mode!=='edit'){choose(s.id);return;}
        api.company(s.company);render();api.changed();api.notify('Configuración guardada');
      }catch(err){api.notify(err.message);}
      finally{btn.disabled=false;}
    };
    $('outStore').onchange=()=>api.updateDevices($('outStore').value);
  }
  async function data(id,onlyDevices=false){
    const s=find(id);
    if(!s)throw Error('Selecciona una tienda');
    const n=names(s);
    const tx=api.db().transaction(onlyDevices===true?[n[0]]:n);
    if(onlyDevices===true)return read(tx.objectStore(n[0]).getAll());
    const [equipos,registros,plans,events,reviews]=await Promise.all(n.map((k,i)=>onlyDevices==='cleaning'&&i<2?[]:read(tx.objectStore(k).getAll())));
    return {store:s,equipos,registros,limpieza:{schema:1,plans,events,reviews}};
  }
  async function backup(base){
    const other=[];
    for(const s of stores)if(s.id!==current.id)other.push(await data(s.id));
    return {...base,tiendasBeta:{schema:1,active:current,other}};
  }
  // Validate every store and all IDs before adding anything. Restore in one
  // transaction, reusing the unnamed legacy tables only on a pristine device.
  async function restore(payload,check){
    const bundle=payload.tiendasBeta;
    if(bundle.schema!==1||!Array.isArray(bundle.other))throw Error('Directorio de tiendas no válido');
    const packs=[{...payload,store:bundle.active},...bundle.other];
    const ids=new Set();
    const local=await data(current.id);
    const empty=stores.length===1&&!current.name&&!current.company&&!current.code&&!current.people.length&&
      !local.equipos.length&&!local.registros.length&&!local.limpieza.plans.length&&!local.limpieza.events.length&&!local.limpieza.reviews.length;
    const pending=[];
    for(const [index,pack] of packs.entries()){
      const incoming=validate(pack.store);
      if(ids.has(incoming.id))throw Error('Tienda repetida');
      ids.add(incoming.id);
      const old=empty?null:find(incoming.id);
      const store=old||{...incoming,primary:empty&&index===0};
      const {ds,rs,cleaning}=check(pack);
      const sets=[ds,rs,cleaning.plans,cleaning.events,cleaning.reviews||[]];
      for(const rows of sets){
        const keys=new Set();
        for(const row of rows){
          if(!row.id||keys.has(row.id)||row.storeId&&row.storeId!==store.id)throw Error('Registro repetido o tienda incorrecta');
          keys.add(row.id);
        }
      }
      pending.push({store,sets,old,tables:names(store)});
    }
    if(!confirm('Restaurar '+packs.length+' tienda(s) de la copia BETA. Se conservarán las fichas y registros locales existentes.'))return false;
    await api.ensure(pending.flatMap(p=>p.tables));
    await atomic([DIRECTORY,...pending.flatMap(p=>p.tables)],tx=>{
      const dir=tx.objectStore(DIRECTORY);
      if(empty)dir.delete(current.id);
      for(const p of pending){
        if(!p.old)dir.add(p.store);
        p.tables.forEach((name,i)=>{
          const table=tx.objectStore(name);
          const req=table.getAllKeys();
          req.onsuccess=()=>{
            const exists=new Set(req.result);
            for(const row of p.sets[i])if(!exists.has(row.id))table.add(row);
          };
        });
      }
    });
    stores=await read(api.db().transaction(DIRECTORY).objectStore(DIRECTORY).getAll());
    current=find(empty?bundle.active.id:current.id);localStorage.setItem(KEY,current.id);
    api.company(current.company);render();
    return true;
  }
  root.RTStores={DIRECTORY,init,profile,people,selected,title,names,data,backup,restore,rename,uid};
})(window);
