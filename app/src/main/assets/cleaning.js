(function(root){
'use strict';
const C=root.RTCleaningCore;
let STORES;
let api, plans=[], events=[], selected=null, busy=false;
let schedule, firstPlannedDay, renderedDay, activePanel='clDaily', loading=false, optionsDirty=true;
let displayedRows = new Map();
const pageSize = 50;
const pageIndex = {clDaily:0, clPeriodic:0, clHistory:0};
const completionTime = new Intl.DateTimeFormat('es-ES', {
 year:'numeric', month:'numeric', day:'numeric', hour:'numeric', minute:'numeric', second:'numeric'
});
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function refresh(){
 STORES=api.stores;
 const tx = api.db.transaction(STORES, 'readonly');
 [plans, events, reviews] = await Promise.all(STORES.map(name => new Promise((resolve, reject) => {
  const request = tx.objectStore(name).getAll();
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
 })));
 schedule = null;
 optionsDirty = true;
 firstPlannedDay = plans.reduce((first, p) => p.effectiveFrom < first ? p.effectiveFrom : first, C.date());
 renderOptions();updateDay();
}

function querySchedule(){
 if (!schedule) schedule = C.prepare(plans, events);
 return schedule;
}

function snapshot(){return {schema:1,plans,events,reviews};}
function add(store,item){return new Promise((resolve,reject)=>{const tx=api.db.transaction(store,'readwrite');tx.objectStore(store).add(item);tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||Error('No se pudo guardar'));});}
const uid=()=>crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
async function open(){
 api.switchView('view-cleaning');
 if(busy)return;
 activePanel='clDaily';
 document.querySelectorAll('.cl-panel').forEach(el=>el.classList.toggle('hidden',el.id!==activePanel));
 if (loading) return;
 loading = true;
 try {
  await refresh();
 } catch (error) {
  api.showSnackbar('No se pudo cargar Limpieza: ' + error.message);
  return;
 } finally { loading = false; }
 renderPanel();
}
function filter(){return {from:$('clFrom').value,to:$('clTo').value,area:$('clAreaFilter').value,person:$('clPersonFilter').value.trim(),shift:$('clShiftFilter').value,status:$('clStatusFilter').value};}
const S=root.RTStores,P=root.RTPlan,Art=root.RTCleaningPictures;
let pictureEditor;
let reviews=[],lastReminder="";
const drafts=new Map();
const fmt=t=>completionTime.format(t);
function stamp(item){return {...item,...api.stamp()};}
function settingsChanged(){
  optionsDirty=true;
  $('worker').value='';$('verifyPerson').value='';
  renderOptions();
  updateDay();
}
function updateDay(){
  const today=C.date(),q=querySchedule(),rows=q.rows({},today),n=P.counts(rows);
  const completed=n.done+n.late;
  $('cleaningDay').textContent=completed+' / '+n.total;
  $('cleanBar').value=n.total?completed/n.total:0;
  $('shopLabel').textContent=S.title(S.selected());
  $('todaySummary').textContent=completed+' de '+n.total+' hechas · '+(n.total-completed)+' pendientes';
  $('clProgress').value=n.total?completed/n.total:0;
  $('clDailyControls').classList.toggle('hidden',!n.total);
  $('planWelcome').classList.toggle('hidden',plans.length>0);
  $('useTemplate').disabled=plans.some(p=>p.preset);
  const yesterday=C.next(today,-1);
  const prior=firstPlannedDay<=yesterday?q.count({from:firstPlannedDay,to:yesterday,status:'Pendiente'},today):0;
  $('openLate').classList.toggle('hidden',prior+n.missed===0);
  $('openLate').textContent=(prior+n.missed)+' limpiezas vencidas · Revisar';
  $('clDailyBacklog').textContent=prior?prior+' pendientes de días anteriores · Abrir historial':'';
  $('clDailyBacklog').classList.toggle('hidden',!prior);
  const v=reviews.find(x=>x.date===today);
  $('verifyResult').textContent=v?'Verificado por '+v.person+' · '+fmt(v.at)+' · '+v.notes:'Sin verificar';
  $('verifySubmit').disabled=!!v;
  if(!$('verifyPerson').value)$('verifyPerson').value=S.selected().manager;
  if(root.ReminderBridge?.cleaning){
    const json=JSON.stringify(P.reminder(plans,events,S.selected()));
    if(json!==lastReminder){root.ReminderBridge.cleaning(json);lastReminder=json;}
  }
}
function openHistory(pending=false){
  api.switchView('view-cleaning');
  $('clFrom').value=pending?firstPlannedDay:C.date().slice(0,7)+'-01';
  $('clTo').value=C.date();
  $('clStatusFilter').value=pending?'Pendiente':'';
  for(const name of ['clAreaFilter','clPersonFilter','clShiftFilter'])$(name).value='';
  pageIndex.clHistory=0;
  document.querySelector('[data-cl-tab="clHistory"]').click();
}
const compactStatus={done:'Hecha',late:'Hecha tarde',missed:'Vencida',open:'Pendiente'};
const cameraSymbol=`<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M3 6.5h4L9 4h6l2 2.5h4a1.5 1.5 0 0 1 1.5 1.5v10a2 2 0 0 1-2 2h-17a2 2 0 0 1-2-2V8A1.5 1.5 0 0 1 3 6.5Z"/><circle cx="12" cy="13" r="4"/></svg>`;
function card(r,i){
  const done=!!r.completedAt,id=esc(r.id),state=P.state(r),mode=r.photoMode;
  const shot=drafts.get(r.id)?.photo||r.photo;
  const [title,hint]=P.brief(r);
  const expanded=activePanel+'Info'+i;
  const cameraLabel=shot?'Foto añadida':mode==='required'?'Foto obligatoria':'Foto opcional';
  const date=activePanel==='clDaily'?'':r.date.split('-').reverse().join('/')+' · ';
  const detailTime=r.kind==='daily'?r.shift:P.labels[r.frequency];
  const info=done?`${esc(r.person)} · ${esc(fmt(r.completedAt))}`:r.person?'Asignada a '+esc(r.person):'';
  return `<article class="m3-card cleaning-record state-${state}">
   <div class="task-line">
    <button class="task-open" type="button" aria-expanded="false" aria-controls="${expanded}" data-task-open aria-label="${esc(r.area)} · ${date}${esc(r.plannedTime)} · ${compactStatus[state]} · Ver detalles">
      ${Art.html(r)}
      <span class="task-copy">
       <strong>${esc(title)}</strong>
       ${hint?`<span class="task-hint">${esc(hint)}</span>`:''}
       <span class="task-time">${date}${esc(r.plannedTime)} · <span class="${done?'cl-done':'cl-pending'}">${compactStatus[state]}</span></span>
       ${r.incident?'<span class="issue-text">⚠ Incidencia</span>':''}
      </span>
    </button>
    ${!done&&mode!=='off'?`<label class="photo-pick${shot?' attached':mode==='required'?' required':''}" title="${cameraLabel}">
      ${cameraSymbol}${shot?'<b>✓</b>':mode==='required'?'<b>✱</b>':''}<input type="file" accept="image/*" class="hidden-file-input" aria-label="${cameraLabel}" data-shot="${id}">
     </label>`:''}
    <label class="tick-target"><input class="tick" type="checkbox" aria-label="Completar ${esc(r.area)} · ${esc(r.shift)}" data-tick="${id}" ${done?'checked disabled':''}></label>
   </div>
   <div class="task-detail hidden" id="${expanded}">
    <strong>${esc(r.area)} · ${esc(detailTime)}</strong>
    ${info?`<p>${info}</p>`:''}
    <p>${esc(r.instructions||'Consulta el procedimiento de la tienda.')}</p>
    <p><b>Producto</b> · ${esc(r.product||'Consultar la ficha de la sección')}</p>
    ${!done&&mode!=='off'?`<p>${cameraLabel}</p>`:''}
    ${r.incident||r.action?`<p class="issue-text">${esc(r.incident)} · ${esc(r.action)}</p>`:''}
    ${r.notes?`<p>${esc(r.notes)}</p>`:''}
    ${shot?`<img alt="Foto de limpieza" loading="lazy" class="proof" data-proof="${id}">`:''}
    ${r.storeSnapshot?`<small>${esc(r.storeSnapshot.company)} · ${esc(S.title(r.storeSnapshot))}</small>`:''}
    ${done?'':`<button class="link-btn" type="button" data-complete="${id}">Incidencia / notas</button>`}
   </div>
  </article>`;
}

function proofImages(el){
  for(const img of el.querySelectorAll('[data-proof]')){
    const r=displayedRows.get(img.dataset.proof);
    const photo=drafts.get(r.id)?.photo||r.photo;
    if(/^data:image\/(?:jpeg|png|webp);base64,/i.test(photo)){
      img.src=photo;
      img.onclick=()=>{$('photoViewerImg').src=photo;$('photoViewerCaption').textContent=r.area+' · '+r.date;$('photoViewerModal').classList.remove('hidden');};
    }
  }
}
async function record(r,person,extra={}){
  if(!person.trim())throw Error('Selecciona tu nombre.');
  const now=Date.now(),status=extra.status||'Realizado',done=status==='Realizado';
  const picture=r.photoMode==='off'?null:drafts.get(r.id)?.photo||r.photo||null;
  if(done&&r.photoMode==='required'&&!picture)throw Error('Falta la fotografía obligatoria.');
  const event=C.validateEvent(stamp({id:done?'done:'+r.id:uid(),occurrenceId:r.id,person:person.trim(),
    notes:extra.notes??r.notes,incident:extra.incident??r.incident,action:extra.action??r.action,photo:picture,
    status,recordedAt:now,completedAt:done?now:null,scheduledDate:r.date,scheduledTime:r.plannedTime,dueAt:r.dueAt,area:r.area}));
  await add(STORES[1],event);
  drafts.delete(r.id);
  await refresh();
  renderPanel();
}
async function quick(r){
  if(busy||!r||r.completedAt)return;
  busy=true;
  try{
    await record(r,$('worker').value);
    api.showSnackbar('✓ '+r.area+' · guardado');
  }catch(e){api.showSnackbar('No se pudo guardar: '+e.message);renderPanel();}
  finally{busy=false;}
}
async function activate(){
  if(busy||plans.some(p=>p.preset))return;
  const start=$('presetStart').value;
  if(!C.validDate(start)||start<C.date())return api.showSnackbar('Selecciona hoy o una fecha posterior.');
  const batch=P.templates(start,api.stamp(),uid).map(p=>({...p,effectiveFrom:C.date()}));
  if(!confirm('Crear '+batch.length+' tareas desde '+start+' en '+S.title(S.selected())+' para revisar y personalizar. No se marcará ninguna como hecha.'))return;
  busy=true;
  try{
    await new Promise((resolve,reject)=>{
      const tx=api.db.transaction(STORES[0],'readwrite');
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
      for(const plan of batch)tx.objectStore(STORES[0]).add(plan);
    });
    await refresh();renderPanel();api.showSnackbar('Plan añadido. Revisa horarios, métodos y productos.');
  }catch(err){api.showSnackbar(err.message);}finally{busy=false;}
}
function bindFast(){
  $('clOnlyPending').onchange=()=>{pageIndex.clDaily=0;renderPanel();};
  $('presetStart').value=$('presetStart').min=C.date();
  $('useTemplate').onclick=activate;
  $('startTemplate').onclick=()=>document.querySelector('[data-cl-tab="clAdmin"]').click();
  $('openCleanHistory').onclick=()=>openHistory();
  $('openLate').onclick=$('clDailyBacklog').onclick=()=>openHistory(true);
  $('clEditorType').onchange=()=>{
    const kind=$('clEditorType').value;
    $('clKind').value=kind==='slots'?'daily':'periodic';
    $('clDailyFields').classList.toggle('hidden',kind!=='slots');
    $('clPeriodicFields').classList.toggle('hidden',kind==='slots');
    if(kind!=='slots'){
      $('clFrequency').value=kind==='fortnight'?'interval':kind;
      if(kind==='fortnight')$('clInterval').value='15';
    }
    for(const [key,freq] of [['clWeekday','weekly'],['clMonthday','monthly'],['clInterval','interval']])
      $(key).classList.toggle('hidden',kind!==freq);
  };
  $('clStart').onchange=()=>{
    if(!C.validDate($('clStart').value))return;
    const d=new Date($('clStart').value+'T00:00:00Z');
    $('clWeekday').value=d.getUTCDay();$('clMonthday').value=d.getUTCDate();
  };
  $('cleaningRoot').addEventListener('change',async e=>{
    const input=e.target,id=input.dataset.tick||input.dataset.shot;
    if(!id)return;
    const row=displayedRows.get(id);
    if(input.dataset.tick)input.checked=false;
    if(!row||busy)return;
    if(input.dataset.tick){
      if(!$('worker').value.trim()){($('worker').classList.contains('hidden')?$('workerPick'):$('worker')).focus();return api.showSnackbar('Selecciona tu nombre para empezar.');}
      if(row.photoMode==='required'&&!drafts.get(id)?.photo&&!row.photo){
        const shot=input.closest('article').querySelector('[data-shot]');
        shot.dataset.auto='1';shot.click();return;
      }
      return quick(row);
    }
    const auto=input.dataset.auto==='1';delete input.dataset.auto;
    if(!input.files?.length)return;
    busy=true;
    try{drafts.set(id,{photo:await api.compressImageFile(input.files[0],900,.74)});}
    catch(err){api.showSnackbar('No se pudo leer la foto.');return;}
    finally{busy=false;}
    if(auto)await quick(row);else renderPanel();
  });
  $('cleaningRoot').addEventListener('cancel',e=>{if(e.target.dataset)delete e.target.dataset.auto;},true);
  $('verifyForm').onsubmit=async e=>{
    e.preventDefault();if(busy)return;
    const person=$('verifyPerson').value.trim(),date=C.date();
    if(!person)return api.showSnackbar('Indica el responsable.');
    const counts=P.counts(querySchedule().rows({from:date,to:date},date));
    if(!confirm('Verificar el día con '+(counts.open+counts.missed)+' tareas pendientes. La revisión no completa tareas.'))return;
    busy=true;
    try{
      await add(STORES[2],stamp({id:date,date,person,at:Date.now(),notes:$('verifyNotes').value.trim(),counts}));
      await refresh();api.showSnackbar('Verificación guardada');
    }catch(err){api.showSnackbar('No se pudo verificar: '+err.message);}finally{busy=false;}
  };
}


function renderPlans(){
 const current=C.latest(plans);
 $('clPlans').innerHTML=current.filter(p=>p.active).map(p=>`<div class="m3-card"><div class="plan-line">${Art.html(p)}<div><strong>${esc(p.area)}</strong> · ${p.kind==='daily'?'Diaria':'Periódica'}</div></div><p>${esc(p.instructions)} · ${esc(p.assignee)}</p><p>${p.kind==='daily'?esc(p.slots.map(s=>s.name+' '+s.time).join(' / ')):esc({daily:'Cada día',weekly:'Cada semana',monthly:'Cada mes',annual:'Anual',interval:'Cada '+p.interval+' días'}[p.frequency])} · Inicio ${p.startDate}</p><button type="button" class="m3-btn m3-btn-outline" data-plan-edit="${esc(p.id)}">Modificar</button> <button type="button" class="m3-btn m3-btn-danger-outline" data-plan-delete="${esc(p.id)}">Desactivar</button></div>`).join('')||'<p>Añade áreas y tareas para empezar.</p>';
}

function workerOptions(reset=false){
 const pick=$('workerPick'),name=$('worker'),staff=S.people();
 if(reset)name.value='';
 pick.classList.toggle('hidden',!staff.length);
 pick.replaceChildren(new Option('Selecciona tu nombre',''),...staff.map(n=>new Option(n,n)),new Option('Escribir otro nombre…','__manual__'));
 pick.value=!name.value?'':staff.includes(name.value)?name.value:'__manual__';
 name.classList.toggle('hidden',staff.length>0&&pick.value!=='__manual__');
 pick.onchange=()=>{
   const manual=pick.value==='__manual__';
   name.value=manual?'':pick.value;
   name.classList.toggle('hidden',!manual);
   if(manual)name.focus();
 };
}
function renderOptions(){
 if (!optionsDirty) return;
 optionsDirty = false;
 workerOptions();
 const area=$('clAreaFilter').value,shift=$('clShiftFilter').value;
 $('clAreaFilter').innerHTML='<option value="">Todas las áreas</option>'+[...new Set(plans.map(p=>p.area))].sort().map(a=>`<option>${esc(a)}</option>`).join('');$('clAreaFilter').value=area;
 $('clShiftFilter').innerHTML='<option value="">Todos los turnos</option><option value="periodic">Periódica</option>'+[...new Set(plans.filter(p=>p.kind==='daily').flatMap(p=>p.slots.map(s=>s.name)))].map(s=>`<option>${esc(s)}</option>`).join('');$('clShiftFilter').value=shift;
 $('clPeople').innerHTML=[...new Set([...S.people(),...events.map(e=>e.person),...plans.map(p=>p.assignee)].filter(Boolean))].map(n=>`<option value="${esc(n)}"></option>`).join('');
}

function pager(panel){
 return `<div id="${panel}Pager" class="history-pager hidden" aria-label="Páginas de limpieza">
  <button type="button" class="m3-btn m3-btn-outline m3-btn-sm" data-cl-page="-1">Anterior</button>
  <span aria-live="polite"></span>
  <button type="button" class="m3-btn m3-btn-outline m3-btn-sm" data-cl-page="1">Siguiente</button>
 </div>`;
}

function renderRows(panel, rows, emptyMessage){
 const pages = Math.ceil(rows.length / pageSize);
 const page = pageIndex[panel] = Math.max(0, Math.min(pageIndex[panel], pages - 1));
 const first = page * pageSize;
 const visible = rows.slice(first, first + pageSize);
 displayedRows = new Map(visible.map(row => [row.id, row]));
 const list = $(panel + 'Rows');
 list.innerHTML = visible.map(card).join('') || '<p>' + emptyMessage + '</p>';
 proofImages(list);
 const navigation = $(panel + 'Pager');
 navigation.classList.toggle('hidden', pages < 2);
 navigation.querySelector('span').textContent = `${page + 1} / ${pages}`;
 navigation.firstElementChild.disabled = page === 0;
 navigation.lastElementChild.disabled = page >= pages - 1;
 return pages > 1 ? `${first + 1}–${Math.min(first + pageSize, rows.length)} de ${rows.length}` : String(rows.length);
}

function renderPanel(){
 if (loading) return;
 const today = renderedDay = C.date();
 displayedRows.clear();
 $('workerBox').classList.toggle('hidden',activePanel==='clAdmin');
 document.querySelectorAll('[data-cl-tab]').forEach(t=>t.classList.toggle('current',t.dataset.clTab===activePanel));
 try {
  if (activePanel === 'clDaily') {
   const schedule = querySchedule();
   const todayRows=schedule.rows({},today).sort((a,b)=>a.plannedTime.localeCompare(b.plannedTime));
   const rows=$('clOnlyPending').checked?todayRows.filter(r=>!r.completedAt):todayRows;
   renderRows('clDaily',rows,todayRows.length?'Todo hecho por hoy.':'No hay controles previstos para hoy.');
  } else if (activePanel === 'clPeriodic') {
   const schedule = querySchedule();
   const yesterday = C.next(today, -1);
   const prior = firstPlannedDay <= yesterday
     ? schedule.rows({kind:'periodic', status:'Pendiente', from:firstPlannedDay, to:yesterday}, today) : [];
   const rows = prior.concat(schedule.rows({kind:'periodic'}, today));
   renderRows('clPeriodic', rows, 'No hay controles periódicos pendientes ni previstos para hoy.');
  } else if (activePanel === 'clHistory') {
   renderOptions();
   const rows = querySchedule().rows(filter(), today);
   const count = renderRows('clHistory', rows, 'No hay controles en el intervalo.');
   $('clHistoryCount').textContent = count + ' controles (incluye pendientes sin registrar)';
  } else {
   renderPlans();
  }
 } catch (error) {
  if (activePanel === 'clHistory') {
   renderRows('clHistory', [], 'No se pudo mostrar el historial.');
   $('clHistoryCount').textContent = error.message;
  } else {
   if (activePanel === 'clPeriodic') renderRows('clPeriodic', [], 'Consulta Historial para elegir un intervalo.');
   api.showSnackbar(error.message);
  }
 }
}

function editPlan(p,kind){
 renderOptions();
 $('clPlanForm').reset();$('clPlanId').value=p?p.id:'';$('clKind').value=p?p.kind:kind;
 $('clPlanArea').value=p?p.area:'';$('clInstructions').value=p?p.instructions:'';$('clAssignee').value=p?p.assignee:'';
 $('clStart').value=p?p.startDate:C.date();$('clStart').min=p?'':C.date();$('clFrequency').value=p?p.frequency:'daily';$('clWeekday').value=p?p.weekday:1;$('clMonthday').value=p?p.monthday:1;$('clInterval').value=p?p.interval:15;
 $('clSlots').value=p?p.slots.map(s=>s.name+' | '+s.time).join('\n'):'Mediodía | 14:00\nNoche | 21:00';
 pictureEditor.open(p);
 $('clPhotoMode').value=p?.photoMode||'optional';
 $('clProduct').value=p?.product||'';
 $('clTime').value=p?.time||'21:00';
 $('clEditorType').value=$('clKind').value==='daily'?'slots':p?.frequency==='interval'&&p.interval===15?'fortnight':p?.frequency||'daily';
 $('clEditorType').onchange();
 $('clScheduleNotice').textContent=p?'Los cambios se aplican desde mañana. Hoy y el historial se conservan.':'El plan empieza en la fecha indicada; no se inventan controles anteriores.';
 $('clDailyFields').classList.toggle('hidden',$('clKind').value!=='daily');$('clPeriodicFields').classList.toggle('hidden',$('clKind').value!=='periodic');$('clPlanModal').classList.remove('hidden');
}
async function attach(config){
 api=config;
 $('cleaningRoot').innerHTML=`
 <div class="m3-card cl-head">
  <div class="shopbar"><b id="shopLabel"></b><button class="link-btn" id="clBack">Inicio</button></div>
  <p id="todaySummary"></p><progress id="clProgress" aria-label="Limpieza de hoy" max="1" value="0"></progress>
  <div id="workerBox"><label><select aria-label="¿Quién realiza la limpieza?" id="workerPick" class="m3-select hidden"></select><input class="m3-input" aria-label="Nombre del empleado" id="worker" list="clPeople" placeholder="Elige o escribe tu nombre" maxlength="120" autocomplete="off"></label></div>
  <div class="cl-tabs"><button class="link-btn" data-cl-tab="clDaily">Hoy</button><button class="link-btn" data-cl-tab="clPeriodic">Periódicas</button><button class="link-btn" data-cl-tab="clHistory">Historial</button><button class="link-btn" data-cl-tab="clAdmin">Plan</button></div>
 </div>
 <div id="clDaily" class="cl-panel">
  <div class="m3-card" id="planWelcome"><h3>Prepara tu plan</h3><p>Activa las 31 tareas de la plantilla o crea las tuyas.</p><button id="startTemplate" class="m3-btn m3-btn-tonal">Configurar plan</button></div>
  <button class="link-btn hidden" id="clDailyBacklog"></button><div id="clDailyControls"><label><input id="clOnlyPending" type="checkbox">Solo pendientes</label><small>Toca para ver detalles</small></div>
  <div id="clDailyRows"></div>${pager('clDaily')}
  <details class="m3-card"><summary>Verificación diaria del responsable</summary>
   <form id="verifyForm" class="beta-form"><p id="verifyResult"></p><label>Responsable<input class="m3-input" id="verifyPerson" list="clPeople" maxlength="120" required></label>
   <label>Observaciones<textarea class="m3-input" id="verifyNotes" maxlength="2000"></textarea></label>
   <button id="verifySubmit" class="m3-btn m3-btn-primary">Verificar hoy</button></form>
  </details>
 </div>
 <div id="clPeriodic" class="cl-panel hidden"><h3>Limpieza periódica · Hoy y pendientes anteriores</h3><div id="clPeriodicRows"></div>${pager('clPeriodic')}</div>
 <div id="clHistory" class="cl-panel hidden"><div class="m3-card"><h3>Historial de limpieza</h3><p>Las tareas pendientes se conservan aunque nadie las registre. Los controles futuros no se incluyen.</p>
 <div class="m3-field-row"><div class="m3-field"><label for="clFrom">Desde</label><input type="date" id="clFrom" class="m3-input"></div><div class="m3-field"><label for="clTo">Hasta</label><input type="date" id="clTo" class="m3-input"></div></div>
 <label for="clAreaFilter">Área</label><select id="clAreaFilter" class="m3-select"></select><label for="clPersonFilter">Persona</label><input id="clPersonFilter" class="m3-input" list="clPeople"><label for="clShiftFilter">Turno</label><select id="clShiftFilter" class="m3-select"></select><label for="clStatusFilter">Estado</label><select id="clStatusFilter" class="m3-select"><option value="">Todos</option><option>Realizado</option><option>Pendiente</option></select>
 <p id="clHistoryCount" role="status"></p><button id="clExcel" class="m3-btn m3-btn-primary">Exportar Excel</button> <button id="clPdf" class="m3-btn m3-btn-tonal">Exportar PDF</button><p>Los informes incluyen todos los estados del intervalo, área, persona y turno elegidos, aunque el filtro de pantalla muestre solo realizados.</p></div><div id="clHistoryRows"></div>${pager('clHistory')}</div>
 <div id="clAdmin" class="cl-panel hidden"><div class="m3-card"><h3>Plan de limpieza y desinfección</h3>
 <p>Plantilla editable con 31 tareas. Revisa horarios, métodos y productos con el plan vigente antes de usarla. Los turnos iniciales vencen a las 14:00 y 21:00. Las tareas semanales se reparten desde la fecha de inicio.</p>
 <label>Inicio de la plantilla<input class="m3-input" id="presetStart" type="date"></label><button class="m3-btn m3-btn-primary" id="useTemplate">Activar 31 tareas</button><hr><button id="clAddDaily" class="m3-btn m3-btn-primary">Añadir área diaria</button> <button id="clAddPeriodic" class="m3-btn m3-btn-tonal">Añadir tarea periódica</button><p>Modificar o eliminar cambia el plan desde mañana y conserva el historial. El último día del mes se usa si el día indicado no existe.</p></div><div id="clPlans"></div></div>
 <datalist id="clPeople"></datalist>
 <div id="clPlanModal" class="m3-modal-backdrop hidden" role="dialog" aria-modal="true" aria-label="Plan de limpieza"><div class="m3-modal-sheet"><h3>Área / tarea de limpieza</h3><form id="clPlanForm">
 <input id="clPlanId" type="hidden"><input id="clKind" type="hidden"><label for="clPlanArea">Área *</label><input id="clPlanArea" class="m3-input" maxlength="120" placeholder="Horno, Baño, Panadería…" required>
 <details id="clPicturePanel" class="pic-panel">
  <summary><span id="clPicturePreview"></span><span>Imagen de la tarea<small id="clPictureName"></small></span><b>Cambiar</b></summary>
  <div id="clPictureOptions" role="group" aria-label="Elegir ilustración"></div>
 </details>
 <label for="clInstructions">Instrucciones</label><textarea id="clInstructions" class="m3-input" maxlength="2000"></textarea><label>Producto<input class="m3-input" id="clProduct" maxlength="500"></label>
 <label>Fotografía<select class="m3-select" id="clPhotoMode"><option value="optional">Opcional</option><option value="required">Obligatoria</option><option value="off">Desactivada</option></select></label>
 <label for="clAssignee">Persona responsable</label><input id="clAssignee" class="m3-input" maxlength="120" list="clPeople">
 <label for="clStart">Fecha de inicio / referencia</label><input id="clStart" type="date" class="m3-input" required><label>Frecuencia<select class="m3-select" id="clEditorType"><option value="slots">Turnos · Mediodía / Noche</option><option value="daily">Diaria</option><option value="weekly">Semanal</option><option value="fortnight">Quincenal · cada 15 días</option><option value="monthly">Mensual</option><option value="annual">Anual · día y mes de inicio</option><option value="interval">Cada N días</option></select></label>
 <div id="clDailyFields"><label for="clSlots">Turnos (uno por línea: nombre | HH:MM · hora límite y aviso)</label><textarea id="clSlots" class="m3-input" rows="3"></textarea></div>
 <div id="clPeriodicFields"><label>Hora límite y aviso<input class="m3-input" type="time" required id="clTime" value="21:00"></label><input id="clFrequency" type="hidden">
 <select id="clWeekday" class="m3-select"><option value="1">Lunes</option><option value="2">Martes</option><option value="3">Miércoles</option><option value="4">Jueves</option><option value="5">Viernes</option><option value="6">Sábado</option><option value="0">Domingo</option></select><input aria-label="Día mensual" id="clMonthday" class="m3-input" type="number" min="1" max="31" value="1"><input aria-label="Cada N días" id="clInterval" class="m3-input" type="number" min="1" max="3650" value="15"></div>
 <p id="clScheduleNotice"></p><button type="submit" class="m3-btn m3-btn-primary">Guardar plan</button> <button type="button" data-cl-close="clPlanModal" class="m3-btn m3-btn-outline">Cancelar</button></form></div></div>
 <div id="clRecordModal" class="m3-modal-backdrop hidden" role="dialog" aria-modal="true" aria-label="Registrar limpieza"><div class="m3-modal-sheet"><div class="plan-line"><span id="clRecordPicture"></span><h3 id="clRecordTitle"></h3></div><form id="clRecordForm"><label for="clPerson">Persona *</label><input id="clPerson" class="m3-input" list="clPeople" maxlength="120" required><label for="clStatus">Estado</label><select id="clStatus" class="m3-select"><option>Realizado</option><option>Pendiente</option></select><label>Incidencia<textarea class="m3-input" id="clIncident" maxlength="2000"></textarea></label><label>Acción correctiva<textarea class="m3-input" id="clAction" maxlength="2000"></textarea></label><label for="clNotes">Notas (opcional)</label><textarea id="clNotes" class="m3-input" maxlength="2000"></textarea><p>La fecha y hora reales se registran automáticamente al confirmar. Un control atrasado mantiene su fecha prevista.</p><button type="submit" class="m3-btn m3-btn-primary">Guardar registro</button> <button type="button" data-cl-close="clRecordModal" class="m3-btn m3-btn-outline">Cancelar</button></form></div></div>`;
 pictureEditor=Art.editor($('clPlanForm'));
 $('clFrom').value=C.date().slice(0,7)+'-01';$('clTo').value=C.date();
 $('btnOpenCleaning').onclick=open;$('clBack').onclick=()=>api.switchView('view-home');
 $('cleaningRoot').addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.hasAttribute('data-task-open')){
   const show=b.getAttribute('aria-expanded')!=='true';
   b.setAttribute('aria-expanded',String(show));
   $(b.getAttribute('aria-controls')).classList.toggle('hidden',!show);
   return;
  }
  if (b.dataset.clTab) {
   activePanel = b.dataset.clTab;
   document.querySelectorAll('.cl-panel').forEach(el => el.classList.toggle('hidden', el.id !== activePanel));
   renderPanel();
  }
  if (loading) return;
  if (b.dataset.clPage) {
   pageIndex[activePanel] += Number(b.dataset.clPage);
   renderPanel();
   $(activePanel + 'Rows').scrollIntoView({block:'start'});
  }
  if(b.dataset.clClose)$(b.dataset.clClose).classList.add('hidden');
  if(b.dataset.planEdit)editPlan(plans.find(p=>p.id===b.dataset.planEdit));
  if(b.dataset.planDelete&&!busy){const p=plans.find(p=>p.id===b.dataset.planDelete);if(!confirm('¿Desactivar este plan desde mañana? Se conservarán hoy y todo el historial.'))return;busy=true;try{await add(STORES[0],{...p,...api.stamp(),id:uid(),active:false,effectiveFrom:C.next(C.date()),createdAt:Date.now()});await refresh();renderPanel();}catch(err){api.showSnackbar(err.message);}finally{busy=false;}}
  if(b.dataset.complete){const id=b.dataset.complete;selected=displayedRows.get(id);if(!selected||selected.status==='Realizado')return;
   renderOptions();
   $('clRecordForm').reset();$('clRecordPicture').innerHTML=Art.html(selected);$('clRecordTitle').textContent=selected.area+' · '+selected.date+' · '+selected.shift;$('clPerson').value=$('worker').value||selected.person;$('clIncident').value=selected.incident;$('clAction').value=selected.action;$('clNotes').value=selected.notes;$('clRecordModal').classList.remove('hidden');}
 });
 $('clAddDaily').onclick=()=>editPlan(null,'daily');$('clAddPeriodic').onclick=()=>editPlan(null,'periodic');
 $('clPlanForm').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;try{
  const old=plans.find(p=>p.id===$('clPlanId').value),today=C.date(),start=$('clStart').value;
  if(!old&&start<today)throw Error('Un plan nuevo no puede crear controles anteriores a hoy.');
  const slots=($('clKind').value==='daily'?$('clSlots').value:'Diaria | '+$('clTime').value).trim().split('\n').map((line,i)=>{const [name,time]=line.split('|').map(s=>s.trim());return {id:String(i),name,time};});
  const p=C.validatePlan({...api.stamp(),preset:old?.preset||null,picture:pictureEditor.value(),photoMode:$('clPhotoMode').value,product:$('clProduct').value.trim(),time:$('clTime').value,id:uid(),taskId:old?old.taskId:uid(),kind:$('clKind').value,area:$('clPlanArea').value.trim(),instructions:$('clInstructions').value.trim(),assignee:$('clAssignee').value.trim(),active:true,createdAt:Date.now(),effectiveFrom:old?C.next(today):today,startDate:start,frequency:$('clKind').value==='daily'?'daily':$('clFrequency').value,weekday:Number($('clWeekday').value),monthday:Number($('clMonthday').value),interval:Number($('clInterval').value),slots});
  await add(STORES[0],p);await refresh();renderPanel();$('clPlanModal').classList.add('hidden');api.showSnackbar('Plan guardado. Historial conservado.');
 }catch(err){api.showSnackbar(err.message);}finally{busy=false;}};
 $('clRecordForm').onsubmit=async e=>{e.preventDefault();if(busy||!selected)return;busy=true;try{
  await record(selected,$('clPerson').value,{status:$('clStatus').value,incident:$('clIncident').value.trim(),action:$('clAction').value.trim(),notes:$('clNotes').value.trim()});
  $('clRecordModal').classList.add('hidden');api.showSnackbar('Registro de limpieza guardado');
 }catch(err){api.showSnackbar('No se pudo guardar: '+err.message);}finally{busy=false;}};
 for(const id of ['clFrom','clTo','clAreaFilter','clPersonFilter','clShiftFilter','clStatusFilter'])$(id).oninput=()=>{pageIndex.clHistory=0;renderPanel();};
 async function exportReport(kind){if(busy||loading)return;busy=true;$('clExcel').disabled=$('clPdf').disabled=true;try{await refresh();const f={...filter(),status:''},rows=querySchedule().rows(f),options={...f,company:api.getCompany()};await api.loadExportTools(kind);const bytes=await root.RTCleaningExport[kind](rows,options);await api.saveFile(new Blob([bytes],{type:kind==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),`Limpieza_${f.from}_${f.to}.${kind==='pdf'?'pdf':'xlsx'}`);api.showSnackbar('Informe de limpieza preparado');}catch(err){api.showSnackbar('Error de exportación: '+err.message);}finally{busy=false;$('clExcel').disabled=$('clPdf').disabled=false;}}
 $('clExcel').onclick=()=>exportReport('excel');$('clPdf').onclick=()=>exportReport('pdf');
 bindFast();
 await refresh();
 setInterval(()=>{
   const now=C.date();
   if(now!==renderedDay){workerOptions(true);$('verifyNotes').value='';$('presetStart').min=now;renderedDay=now;api.refreshHome();}
   updateDay();
   if($('view-cleaning').classList.contains('active')&&activePanel==='clDaily'&&!busy&&!$('cleaningRoot').querySelector('.m3-modal-backdrop:not(.hidden)')&&!$('clDaily').querySelector('details[open],.task-open[aria-expanded=true]'))renderPanel();
 },60000);
 renderedDay=C.date();
}
root.RTCleaning={attach,refresh,settingsChanged,snapshot,validateBackup:C.validateBackup,open};
})(window);
