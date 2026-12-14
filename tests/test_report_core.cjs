const assert = require('node:assert/strict');
const path = require('node:path');
const dir = path.join(__dirname, '../app/src/main/assets');
global.PDFLib = require(dir + '/cleaning-vendor/pdf-lib.min.js');
require(dir + '/report-core.js');
const R = global.RTReports;
const day = 86400000;
function samples(start, days, daily) {
  return Array.from({length:days*daily}, (_,id) => ({
    id, fecha:new Date(Date.parse(start) + day*Math.floor(id/daily)).toISOString().slice(0,10),
    hora:id%2 ? '21:00' : '09:00', equipo:'AHT 01', responsable:'García',
    temperatura:id%2 ? '-17,5' : '-19,2', minTemp:-24, maxTemp:-18, observaciones:''
  }));
}
const nov = samples('2026-11-01',30,30);
const single = R.plan(nov.slice(0,210));
assert.equal(single.parts.length,1);
assert.equal(single.parts[0].rows.length,210);
assert.equal(single.name,'Informe_Temperaturas_2026-11-01_a_2026-11-07.pdf');
assert.equal(R.plan(nov.slice(0,181)).parts.length,1);
assert.equal(R.plan(samples('2026-11-01',30,6)).parts.length,1);
const month = R.plan(nov);
assert.equal(month.name,'Informes_PDF_2026-11-01_a_2026-11-30.zip');
assert.deepEqual(month.parts.map(p=>[p.from,p.to,p.rows.length]),[
  ['2026-11-01','2026-11-08',240],['2026-11-09','2026-11-16',240],
  ['2026-11-17','2026-11-23',210],['2026-11-24','2026-11-30',210]]);
assert.equal(new Set(month.parts.map(p=>p.name)).size,4);
for (const start of ['2024-02-20','2026-03-25','2026-10-19','2026-12-21']) {
  for (const days of [1,6,7,8,12,13,14,15,20,21,22,28,29,30,31,42,65,123]) {
    const rows = samples(start,days,Math.max(4,Math.ceil(181/days)));
    const {parts} = R.plan(rows);
    assert.equal(parts.length,Math.max(1,Math.floor(days/7)));
    assert.deepEqual(parts.flatMap(p=>p.rows.map(r=>r.id)),rows.map(r=>r.id));
    for (const p of parts) {
      assert((Date.parse(p.to)-Date.parse(p.from))/day+1>=Math.min(days,7));
      assert(p.rows.every(r=>r.fecha>=p.from && r.fecha<=p.to));
    }
  }
}
const sparse=R.plan(nov.slice(-210), {from:'2026-11-01',to:'2026-11-30'});
assert.equal(sparse.parts.length,1);
assert.equal(sparse.parts[0].from,'2026-11-24');
assert.throws(()=>R.plan([]),/No hay/);
assert.throws(()=>R.plan([{fecha:'2026-02-30'}]),/Fecha/);
assert.throws(()=>R.plan(nov,{to:'2026-11-28'}),/fuera/);
(async()=>{
  const pdf = await R.render(single.parts[0], {company:'Alimentos García'});
  const doc = await PDFLib.PDFDocument.load(pdf);
  assert.equal(doc.getPageCount(),53);
  assert.equal(doc.getAuthor(),'Alimentos García');
  assert.match(doc.getTitle(),/01\/11\/2026.+07\/11\/2026/);
  const omitted = {...nov[0],temperatura:'',hora:'',foto:null,observaciones:'Sin medición'};
  const one = R.plan([omitted]).parts[0];
  const empty = await PDFLib.PDFDocument.load(await R.render(one));
  assert.equal(empty.getAuthor(),'Mi empresa');
  assert.equal(empty.getPageCount(),1);
  assert.equal(omitted.hora,'');
  await assert.rejects(R.render({...one,rows:[{...omitted,foto:'data:text/html;base64,SGVsbG8='}]}),/Foto ilegible/);
  console.log('Temperature PDF: 210 rows in one document, 900 in four parts, date boundaries, metadata, omissions and invalid photo passed');
})().catch(err=>{console.error(err);process.exitCode=1;});
