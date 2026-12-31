(function(root){
  'use strict';
  // This local illustration sheet is never used as photographic evidence.
  // Stable keys are shared between the task editor and backup files. Coordinates
  // are measured from the artwork, which has slightly different row heights.
  const side=1254;
  const items=[
    ['bench','Bancada','double-0',10,51,207,211],
    ['utensils','Utensilios','double-1',257,24,387,210],
    ['bags','Soporte de bolsas','double-2',460,16,592,211],
    ['wrapper','Envasadora','double-3',638,40,828,200],
    ['mop','Suelo','double-4',848,9,1034,213],
    ['fruit','Fruta','double-5',1051,54,1246,203],
    ['register','Caja','daily-0',15,258,190,435],
    ['basket','Cesta','daily-1',223,259,406,434],
    ['cart','Carro de compra','daily-2',433,248,615,443],
    ['toilet','Aseos','daily-3',656,242,814,443],
    ['lockers','Vestuarios','daily-4',875,244,1011,441],
    ['stock','Almacén','daily-5',1062,255,1242,435],
    ['break','Sala de descanso','daily-6',15,474,204,661],
    ['aisle','Sala de ventas','daily-7',220,480,407,669],
    ['shelf','Estanterías','daily-8',441,479,602,669],
    ['bread','Expositor de pan','daily-9',636,473,816,667],
    ['trays','Bandejas','weekly-0',844,505,1035,642],
    ['slicer','Cortadora','weekly-1',1042,484,1239,668],
    ['rack','Carro bandejero','weekly-2',33,693,178,885],
    ['bin','Basuras','weekly-3',222,703,397,887],
    ['forklift','Carretilla','weekly-4',417,706,617,877],
    ['coldfloor','Suelo de cámara','weekly-5',633,747,829,872],
    ['closet','Armario de limpieza','weekly-6',849,695,1029,885],
    ['drain','Desagüe','weekly-7',1056,752,1243,880],
    ['oven','Horno','interval-0',14,915,194,1074],
    ['wall','Paredes','interval-1',224,916,399,1073],
    ['trolley','Carro de salida','interval-2',426,926,612,1078],
    ['coldroom','Cámara frigorífica','monthly-0',637,911,823,1076],
    ['freezer','Congelador','monthly-1',841,935,1035,1067],
    ['pallet','Palé','monthly-2',1052,951,1244,1057],
    ['ceiling','Techo','annual-0',9,1106,201,1240],
    ['clean','Limpieza general',null,235,1100,380,1252],
    ['sink','Lavamanos',null,428,1105,602,1249],
    ['door','Puerta de entrada',null,637,1107,825,1249],
    ['counter','Mostrador',null,843,1123,1042,1246],
    ['fridge','Nevera',null,1076,1094,1229,1250]
  ];
  const labels=new Map(items.map(([key,label])=>[key,label]));
  const presets=new Map(items.filter(t=>t[2]).map(([key,,preset])=>[preset,key]));
  const rules=[
    [/suelo.*camara|camara.*suelo/,'coldfloor'],[/camara frigor|camaras?\b/,'coldroom'],
    [/carro.*bandej|bandejer/,'rack'],[/carro.*salida|carro.*servicio/,'trolley'],
    [/bandeja/,'trays'],[/cortador|rebanador/,'slicer'],[/utensili|espatu/,'utensils'],
    [/embols|bolsa/,'bags'],[/envas|etiquetador|empaquet/,'wrapper'],
    [/bancada|encimera|mesa de trabajo/,'bench'],[/suelo|pavimento|fregona/,'mop'],
    [/techo|luminaria/,'ceiling'],[/pared|azulejo/,'wall'],[/desague|sumidero/,'drain'],
    [/lavamanos|lavabo|fregadero/,'sink'],[/aseo|bano|\bwc\b|inodoro|sanitario/,'toilet'],
    [/vestuario|taquilla/,'lockers'],[/descanso|comedor/,'break'],[/basura|residuo|papelera/,'bin'],
    [/armario/,'closet'],[/carretilla|transpal/,'forklift'],[/palet|pale\b|base.*transporte/,'pallet'],
    [/almacen|trastienda/,'stock'],[/congelador|arcon|arcones/,'freezer'],
    [/nevera|refrigerador|frigorifico/,'fridge'],[/mostrador|vitrina|charcuter|carnicer/,'counter'],
    [/entrada|puerta|cristal/,'door'],[/fruta|verdura|fruter/,'fruit'],[/horno/,'oven'],
    [/panader|expositor de pan|\bpan\b/,'bread'],[/caja|cobro|tpv/,'register'],
    [/cesta|cestillo/,'basket'],[/carro|carrito/,'cart'],[/estanter|lineal|balda/,'shelf'],
    [/sala de venta|pasillo/,'aisle']
  ];
  function resolve(task){
    if(labels.has(task.picture))return task.picture;
    if(presets.has(task.preset))return presets.get(task.preset);
    const name=String(task.area||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    return rules.find(([pattern])=>pattern.test(name))?.[1]||'clean';
  }
  const pct=n=>(100*n).toFixed(5)+'%';
  const cache=new Map();
  for(const [key,,,left,top,right,bottom] of items){
    const x=left-2,y=top-2,w=right+3-x,h=Math.min(side,bottom+3)-y;
    const edge=Math.max(w,h);
    const style=`width:${pct(w/edge)};height:${pct(h/edge)};background-size:${pct(side/w)} ${pct(side/h)};background-position:${pct(x/(side-w))} ${pct(y/(side-h))}`;
    cache.set(key,`<span aria-hidden="true" class="task-picture" data-picture="${key}"><span style="${style}"></span></span>`);
  }
  function html(task){return cache.get(resolve(task));}

  function editor(form){
    const $=id=>form.querySelector('#'+id);
    const panel=$('clPicturePanel'),options=$('clPictureOptions'),area=$('clPlanArea');
    let choice=null,preset=null;
    options.innerHTML='<button type="button" class="pic-auto" data-art="">Elegir según la tarea</button>'+
      [...labels].map(([key,label])=>`<button type="button" data-art="${key}" aria-label="${label}" title="${label}">${cache.get(key)}</button>`).join('');
    function show(){
      const task={picture:choice,preset,area:area.value};
      $('clPicturePreview').innerHTML=html(task);
      $('clPictureName').textContent=(choice?'':'Auto · ')+labels.get(resolve(task));
      for(const b of options.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.art===(choice||'')));
    }
    options.onclick=e=>{
      const button=e.target.closest('button[data-art]');
      if(!button)return;
      choice=button.dataset.art||null;
      show();panel.open=false;
      panel.querySelector('summary').focus();
    };
    area.addEventListener('input',()=>{if(!choice)show();});
    return {
      open(plan){
        preset=plan?.preset||null;
        choice=labels.has(plan?.picture)?plan.picture:null;
        panel.open=false;
        show();
      },
      value:()=>choice
    };
  }
  root.RTCleaningPictures={resolve,html,editor};
})(typeof window==='undefined'?globalThis:window);
