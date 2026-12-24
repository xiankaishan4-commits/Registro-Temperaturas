(function(root){
'use strict';
const DAY=86400000;
function date(ms=Date.now()){const d=new Date(ms);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function validDate(s){return typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s+'T00:00:00Z')) && new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
function day(s){if(!validDate(s))throw Error('Fecha no válida');return Date.parse(s+'T00:00:00Z')/DAY;}
function next(s,n=1){return new Date((day(s)+n)*DAY).toISOString().slice(0,10);}
function text(s,max,required=false){if(typeof s!=='string'||s.length>max||(required&&!s.trim()))throw Error('Texto de limpieza no válido');}
function validatePlan(p){
 if(!p||typeof p!=='object')throw Error('Plan no válido');
 for(const key of ['id','taskId'])text(p[key],100,true);
 text(p.area,120,true);text(p.instructions,2000);text(p.assignee,120);
 if(!['daily','periodic'].includes(p.kind)||typeof p.active!=='boolean'||!validDate(p.effectiveFrom)||!validDate(p.startDate)||!Number.isFinite(p.createdAt)||p.createdAt<=0)throw Error('Plan de limpieza no válido');
 if(!['daily','weekly','monthly','interval','annual'].includes(p.frequency))throw Error('Frecuencia no válida');
 if(!Number.isInteger(p.weekday)||p.weekday<0||p.weekday>6||!Number.isInteger(p.monthday)||p.monthday<1||p.monthday>31||!Number.isInteger(p.interval)||p.interval<1||p.interval>3650)throw Error('Frecuencia fuera de rango');
 if(!Array.isArray(p.slots)||!p.slots.length||p.slots.length>12)throw Error('Indica de 1 a 12 turnos');
 const ids=new Set(); for(const s of p.slots){text(s.id,40,true);text(s.name,60,true);if(ids.has(s.id)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time))throw Error('Turno no válido');ids.add(s.id);}
 if(p.picture!=null&&(typeof p.picture!=='string'||!/^[a-z]{1,32}$/.test(p.picture)))throw Error('Ilustración no válida');
 if(p.product!==undefined)text(p.product,500);
 if(p.photoMode!==undefined&&!['off','optional','required'].includes(p.photoMode))throw Error('Modo de foto no válido');
 if(p.time!==undefined&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time))throw Error('Hora no válida');
 return p;
}
function validateEvent(e){
 if(!e||typeof e!=='object')throw Error('Registro de limpieza no válido');
 for(const key of ['id','occurrenceId'])text(e[key],400,true);
 text(e.person,120,true);text(e.notes,2000);
 if(!['Realizado','Pendiente'].includes(e.status)||!Number.isFinite(e.recordedAt)||e.recordedAt<=0||
   (e.status==='Realizado' ? e.completedAt!==e.recordedAt : e.completedAt!==null))throw Error('Hora/estado de limpieza no válido');
 for(const field of ['incident','action'])if(e[field]!==undefined)text(e[field],2000);
 if(e.photo!=null&&(typeof e.photo!=='string'||!/^data:image\/(jpeg|png|webp);base64,/i.test(e.photo)))throw Error('Fotografía de limpieza no válida');
 return e;
}
function validateBackup(data){
 if(data===undefined)return {schema:1,plans:[],events:[]};
 if(!data||data.schema!==1||!Array.isArray(data.plans)||!Array.isArray(data.events)||data.plans.length>10000||data.events.length>100000)throw Error('Copia de limpieza no válida');
 for(const [rows,check] of [[data.plans,validatePlan],[data.events,validateEvent]]){const ids=new Set();for(const row of rows){check(row);if(ids.has(row.id))throw Error('ID duplicado en limpieza');ids.add(row.id);}}
 if(data.reviews!==undefined){
  if(!Array.isArray(data.reviews))throw Error('Verificaciones no válidas');
  const ids=new Set();
  for(const v of data.reviews){
   if(!v||!validDate(v.date)||v.id!==v.date||ids.has(v.id)||!Number.isFinite(v.at)||v.at<=0)throw Error('Verificación no válida');
   text(v.person,120,true);text(v.notes,2000);ids.add(v.id);
  }
 }
 return data;
}
function due(p,iso){
 if(iso<p.startDate)return false;
 const d=new Date(iso+'T00:00:00Z');
 if(p.kind==='daily'||p.frequency==='daily')return true;
 if(p.frequency==='annual')return iso.slice(5,7)===p.startDate.slice(5,7)&&d.getUTCDate()===Math.min(Number(p.startDate.slice(8)),new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate());
 if(p.frequency==='weekly')return d.getUTCDay()===p.weekday;
 if(p.frequency==='monthly')return d.getUTCDate()===Math.min(p.monthday,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate());
 return (day(iso)-day(p.startDate))%p.interval===0;
}
function revisions(plans){
 const groups=new Map();for(const p of plans){if(!groups.has(p.taskId))groups.set(p.taskId,[]);groups.get(p.taskId).push(p);}
 for(const group of groups.values())group.sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom)||a.createdAt-b.createdAt||a.id.localeCompare(b.id));
 return groups;
}
function latest(plans){return [...revisions(plans).values()].map(g=>g[g.length-1]);}
const areaCollator = new Intl.Collator('es');
const periodicSlot = {id:'periodic', name:'Periódica', time:'21:00'};

function prepare(plans, events) {
 const groups = revisions(plans);
 const eventMap = new Map();
 for (const event of events) {
  const old = eventMap.get(event.occurrenceId);
  if (!old || (old.status !== 'Realizado' && (event.status === 'Realizado' || event.recordedAt > old.recordedAt)) ||
     (old.status === event.status && event.recordedAt === old.recordedAt && event.id > old.id)) {
   eventMap.set(event.occurrenceId, event);
  }
 }

 function visit(filter, today, keep) {
  const from = filter.from || today, to = filter.to || today;
  if (!validDate(from) || !validDate(to) || from > to) throw Error('Selecciona un intervalo de fechas válido');
  const rangeStart = day(from), rangeEnd = day(to < today ? to : today);
  const personFilter = filter.person && filter.person.toLocaleLowerCase('es');
  for (const group of groups.values()) {
   for (let i = 0; i < group.length; i++) {
    const plan = group[i];
    if (!plan.active || (filter.kind && filter.kind !== plan.kind) || (filter.area && filter.area !== plan.area)) continue;
    const start = day(plan.startDate);
    const end = i + 1 < group.length ? Math.min(rangeEnd, day(group[i + 1].effectiveFrom) - 1) : rangeEnd;
    const begin = Math.max(rangeStart, day(plan.effectiveFrom), start);
    const slots = (plan.kind === 'daily' ? plan.slots : [{...periodicSlot,time:plan.time||periodicSlot.time}]).filter(slot =>
      !filter.shift || filter.shift === (plan.kind === 'periodic' ? 'periodic' : slot.name));
    if (!slots.length) continue;

    for (let n = begin; n <= end; n++) {
     const iso = new Date(n * DAY).toISOString().slice(0, 10);
     if (plan.kind === 'periodic' && (plan.frequency === 'interval' ? (n - start) % plan.interval !== 0 : !due(plan, iso))) continue;
     for (const slot of slots) {
      const id = plan.id + '/' + iso + '/' + slot.id;
      const event = eventMap.get(id);
      const status = event ? event.status : 'Pendiente';
      if (filter.status && filter.status !== status) continue;
      const person = event ? event.person : plan.assignee;
      if (personFilter && !person.toLocaleLowerCase('es').includes(personFilter)) continue;
      keep(plan, slot, iso, id, event, status, person);
     }
    }
   }
  }
 }

 return {
  count(filter = {}, today = date()) {
   let count = 0;
   visit(filter, today, () => { count++; });
   return count;
  },
  rows(filter = {}, today = date()) {
   const result = [];
   visit(filter, today, (plan, slot, iso, id, event, status, person) => {
    if (result.length >= 50000) throw Error('Más de 50.000 controles. Selecciona un intervalo menor.');
    result.push({
     id, taskId:plan.taskId, planId:plan.id, area:plan.area, instructions:plan.instructions,
     picture:plan.picture||null,preset:plan.preset||null,
     date:iso, shift:slot.name, kind:plan.kind, plannedTime:slot.time, status, person,
     slotId:slot.id,frequency:plan.kind==='daily'?'daily':plan.frequency,interval:plan.interval,
     dueAt:new Date(iso+'T'+slot.time+':59.999').getTime(),
     photoMode:plan.photoMode||'optional',product:plan.product||'',photo:event?.photo||null,
     incident:event?.incident||'',action:event?.action||'',storeSnapshot:event?.storeSnapshot||plan.storeSnapshot,
     notes:event ? event.notes : '', completedAt:event ? event.completedAt : null, recordedAt:event ? event.recordedAt : null
    });
   });
   return result.sort((a,b) => a.date.localeCompare(b.date) || areaCollator.compare(a.area,b.area) ||
     a.plannedTime.localeCompare(b.plannedTime) || a.id.localeCompare(b.id));
  }
 };
}

function rows(plans, events, filter, today) {
 return prepare(plans, events).rows(filter, today);
}

root.RTCleaningCore={date,validDate,next,day,validatePlan,validateEvent,validateBackup,due,latest,rows,prepare};
})(typeof window!=='undefined'?window:globalThis);
