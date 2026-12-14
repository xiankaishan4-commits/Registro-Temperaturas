const assert = require('node:assert/strict');
const PDFLib = require('../app/src/main/assets/cleaning-vendor/pdf-lib.min.js');

// Use the real reports screen, IndexedDB, photo decoder, PDF writer and ZIP
// stream. Only the Java file picker and its chunk transport are simulated.
module.exports = async function checkPhotoReports(page) {
  await page.evaluate(async () => {
    const db = await new Promise(resolve => {
      const r = indexedDB.open('ShanTemperaturasDB');
      r.onsuccess = () => resolve(r.result);
    });
    const canvas = document.createElement('canvas');
    canvas.width = 200; canvas.height = 100;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#122941'; ctx.fillRect(0,0,200,100);
    ctx.font = '32px sans-serif'; ctx.fillStyle = 'white'; ctx.fillText('-19.2 °C',10,55);
    const foto = canvas.toDataURL('image/jpeg');
    const tx = db.transaction(['equipos','registros'],'readwrite');
    tx.objectStore('equipos').add({id:'pdf-fixture',nombre:'Informe AHT',minTemp:-24,maxTemp:-18});
    for (let i=0; i<900; ++i) {
      const timestamp = new Date(2026,10,1+Math.floor(i/30),i%2 ? 21 : 9,i%30).getTime();
      tx.objectStore('registros').add({id:'pdf-test-'+i,equipoId:'pdf-fixture',timestamp,
        temperatura:i%2 ? -17.5 : -19.2, responsable:'Persona '+i, observaciones:'Revisión',foto});
    }
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
    db.close();
  });
  await page.reload();
  await page.waitForSelector('#exportDeviceFilter option[value="pdf-fixture"]',{state:'attached'});
  await page.locator('[data-target="view-reports"]').click();
  await page.locator('#exportDeviceFilter').selectOption('pdf-fixture');
  await page.locator('#exportFromDate').fill('2026-11-01');
  await page.evaluate(() => {
    window.outputs = [];
    let file;
    window.AndroidBridge = {
      begin(name){file={name,chunks:[]};},
      append(chunk){file.chunks.push(chunk);},
      cancel(){window.outputs.push({cancelled:true});},
      finish(mode){file.mode=mode; window.outputs.push(file);}
    };
  });
  async function run(to, expected) {
    await page.locator('#exportToDate').fill(to);
    await page.locator('#btnExportPDF').click();
    await page.waitForFunction(()=>!document.getElementById('btnExportPDF').disabled, null, {timeout:90000});
    const message = await page.locator('#pdfProgress').textContent();
    assert(message.includes(expected + ' controles'),message);
    const files = await page.evaluate(()=>window.outputs.splice(0));
    assert.equal(files.length,1);
    assert.equal(files[0].mode,'save');
    return {name:files[0].name, data:Buffer.concat(files[0].chunks.map(s=>Buffer.from(s,'base64')))};
  }
  async function check(data, count) {
    const pdf = await PDFLib.PDFDocument.load(data);
    assert.equal(pdf.getPageCount(),Math.ceil(count/4));
    const photos = pdf.context.enumerateIndirectObjects().filter(([,obj]) =>
      obj.dict && String(obj.dict.get(PDFLib.PDFName.of('Filter')))==='/DCTDecode');
    assert.equal(photos.length,count);
  }
  const week = await run('2026-11-07',210);
  assert(week.name.endsWith('.pdf'));
  await check(week.data,210);
  const month = await run('2026-11-30',900);
  assert(month.name.endsWith('.zip'));
  let offset = 0;
  for (const [i,count] of [240,240,210,210].entries()) {
    const buf = month.data;
    assert.equal(buf.readUInt32LE(offset),0x04034b50);
    const size = buf.readUInt32LE(offset+18);
    const nameSize = buf.readUInt16LE(offset+26);
    const start = offset+30+nameSize;
    assert(buf.toString('utf8',offset+30,start).includes('Parte_00'+(i+1)+'_'));
    await check(buf.subarray(start,start+size),count);
    offset = start+size;
  }
  assert.equal(month.data.readUInt32LE(offset),0x02014b50);
  assert.equal(month.data.readUInt16LE(month.data.length-12),4);
  console.log('Photo reports: 210 photos in one weekly PDF, 900 in four PDFs with one ZIP save passed');
};
