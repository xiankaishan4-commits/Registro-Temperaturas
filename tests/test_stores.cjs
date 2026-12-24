const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const dir=path.resolve(__dirname,'../app/src/main/assets');
global.ExcelJS=require(dir+'/vendor/exceljs.min.js');
global.PDFLib=require(dir+'/cleaning-vendor/pdf-lib.min.js');
global.fontkit=require(dir+'/cleaning-vendor/fontkit.min.js');
for(const f of ['cleaning-core','plan','monthly','updates'])require(dir+'/'+f+'.js');
const C=RTCleaningCore,P=RTPlan,M=RTMonthly;
let seq=0;
const store={name:'Tienda 01',code:'001',company:'Ejemplo SL',manager:'Ana',address:'Calle Uno',cif:'TEST',repeat:30,notify:true};
const stamp={storeId:'sample',storeSnapshot:store};
const plans=P.templates('2026-12-01',stamp,()=>String(++seq));
assert.equal(plans.length,31);
assert.equal(plans.filter(p=>p.slots.length===2).length,6);
assert.equal(plans.filter(p=>p.frequency==='weekly').length,8);
const fort=plans.find(p=>p.frequency==='interval');
for(const [d,expect] of [['2026-12-16',true],['2026-12-31',true],['2027-01-01',false],['2027-01-15',true]])assert.equal(C.due(fort,d),expect);
const annual={...plans.at(-1),startDate:'2024-02-29'};
assert(C.due(annual,'2025-02-28'));assert(!C.due(annual,'2025-03-01'));assert(C.due(annual,'2028-02-29'));
const from='2026-12-01',to='2027-01-09',now=new Date('2026-12-01T16:00:00').getTime();
const today=C.rows(plans,[],{from,to:from},from);
require(dir+'/cleaning-pictures.js');
const Art=RTCleaningPictures;
assert.equal(new Set(plans.map(Art.resolve)).size,31);
for(const p of plans){
  assert.notEqual(Art.resolve(p),'clean',p.area);
  const [title,hint]=P.brief(p);
  assert(title&&hint&&title.length<=24&&hint.length<=37,p.area);
  assert.deepEqual(P.brief({...p,area:'Ejemplo',instructions:'Texto propio.'}),['Ejemplo','Texto propio']);
  assert.equal(Art.resolve(p),Art.resolve({area:'Renombrada',preset:p.preset}));
  assert.equal(Art.resolve(p),Art.resolve({area:p.area}),p.area);
}
for(const [area,picture] of [['Horno 2','oven'],['Baño personal','toilet'],['Aseos','toilet'],['Carro de compra','cart'],['Lavamanos','sink'],['Pendiente clasificar','clean']]){
  assert.equal(Art.resolve({area}),picture);
}
const custom={...plans[0],picture:'door'};
const prior=C.rows([plans[0]],[],{from,to:from},from)[0];
assert.equal(Art.resolve(prior),'bench');
const restored=C.validateBackup(JSON.parse(JSON.stringify({schema:1,plans:[custom],events:[]})));
assert.equal(Art.resolve(C.rows(restored.plans,[],{from,to:from},from)[0]),'door');
assert.throws(()=>C.validatePlan({...custom,picture:'../x'}));
assert(!Art.html({area:'<script>',picture:'"bad'}).includes('bad'));
assert(!Art.html(custom).includes('data-proof'));
console.log('All 31 plan illustrations, older plans, automatic label matches, custom choice and backup passed');

const am=today.filter(r=>r.shift==='Mediodía'),pm=today.filter(r=>r.shift==='Noche');
assert.equal(am.length,6);assert.equal(pm.length,6);
const events=am.slice(0,2).map((r,i)=>{
  const t=r.dueAt+(i?60000:-1000);
  return {...stamp,id:'done:'+r.id,occurrenceId:r.id,status:'Realizado',recordedAt:t,completedAt:t,person:'Ana',notes:'',incident:i?'Pérdida de agua':'',action:i?'Reparado':''};
});
const reviews=[{...stamp,id:from,date:from,at:now,person:'Ana',notes:'Revisado',counts:P.counts(today,now)}];
const limpieza=C.validateBackup({schema:1,plans,events,reviews});
const model=M.model({store,limpieza},{from,to,now,photos:false});
assert.equal(model.months.length,2);
assert.equal(model.months[0].table.length,37);
assert.equal(model.months[1].checks.length,0);
assert.deepEqual(am.slice(0,3).map(r=>P.state(model.rows.find(t=>t.id===r.id),now)),['done','late','missed']);
assert.equal(P.state(pm[0],now),'open');assert.equal(P.state(null,now),'off');
assert.equal(model.rows.filter(r=>r.completedAt).length,2);
assert.equal(P.reminder(plans,events,store).rules.length,74);
assert.equal(JSON.stringify(P.reminder(plans,events,store)).includes('Ana'),false);
for(const wrong of ['v2.0.0','v2.0.0-beta.3','v1.7.0-beta.4']){
  assert.throws(()=>RTUpdates.releaseInfo({tag_name:wrong,prerelease:true,draft:false,html_url:'https://github.com/xiankaishan4-commits/Registro-Temperaturas/releases/tag/'+wrong},'1.8.0-beta-tiendas.1',true));
}
(async()=>{
  const bytes=await M.excel(model);
  const x=new ExcelJS.Workbook();await x.xlsx.load(bytes);
  assert.deepEqual(x.worksheets.map(s=>s.name),['Resumen mensual','Registros detallados','Incidencias','Verificación']);
  assert.equal(x.worksheets[1].rowCount,model.rows.length+1);
  assert.equal(x.worksheets[3].rowCount,41);
  assert(x.worksheets[2].getColumn(7).values.includes('Reparado'));
  const colors=new Set();
  x.worksheets[0].eachRow(row=>row.eachCell({includeEmpty:true},c=>colors.add(c.fill?.fgColor?.argb)));
  for(const hex of ['FFC6EFD9','FFFFD7A1','FFFFC9C6','FFE4E8EC','FFFFFFFF'])assert(colors.has(hex),hex);
  const pdf=await M.pdf(model,new Uint8Array(fs.readFileSync(dir+'/cleaning-vendor/NotoSans-Regular.ttf')));
  const doc=await PDFLib.PDFDocument.load(pdf);
  assert(doc.getPageCount()>=5);
  assert(doc.getPages().every(page=>page.getWidth()===842&&page.getHeight()===595));
  if(process.env.RT_PREVIEW){
    fs.writeFileSync(process.env.RT_PREVIEW+'.pdf',pdf);
    fs.writeFileSync(process.env.RT_PREVIEW+'.xlsx',bytes);
  }
  console.log('31 tasks, 37 rows, calendar & leap years, late/early completions, no fabricated events, verified landscape PDF and four-sheet Excel');
})().catch(err=>{console.error(err);process.exitCode=1;});
