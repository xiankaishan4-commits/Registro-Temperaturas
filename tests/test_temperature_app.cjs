// npm install --no-save playwright@1.56.1 && npx playwright install chromium
// Optional: PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH for an installed Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '../app/src/main/assets');
const version = /versionName '([^']+)'/.exec(fs.readFileSync(path.join(__dirname,'../app/build.gradle'),'utf8'))[1];
const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1sAAAAASUVORK5CYII=', 'base64');
const server = http.createServer((req,res) => {
  if (req.url === '/seed') return res.end('<html></html>');
  const file = path.resolve(root, '.' + new URL(req.url,'http://localhost').pathname);
  if (!file.startsWith(root + path.sep)) {res.writeHead(404); return res.end('<html></html>');}
  try {res.setHeader('Content-Type', file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html'); res.end(fs.readFileSync(file));}
  catch {res.writeHead(404); res.end();}
});
const waitFor = (page, fn, arg) => page.waitForFunction(fn,arg);
async function readDB(page) {
  return page.evaluate(async()=>{
    const db = await new Promise((resolve,reject)=>{const r=indexedDB.open('ShanTemperaturasDB'); r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error);});
    const data = await Promise.all(['equipos','registros'].map(s=>new Promise(resolve=>{const r=db.transaction(s).objectStore(s).getAll(); r.onsuccess=()=>resolve(r.result);}))); db.close();
    return {devices:data[0],records:data[1]};
  });
}
function assertPreserved(actual, expected) {
  for(const group of ['devices','records']) {
    assert.equal(actual[group].length,expected[group].length);
    for(const old of expected[group]) {
      const restored=actual[group].find(row=>row.id===old.id); assert(restored);
      for(const [key,value] of Object.entries(old)) if(value !== undefined) assert.deepEqual(restored[key],value,old.id+'.'+key);
    }
  }
}
async function nav(page, view) {await page.locator(`[data-target="view-${view}"]`).click();}
async function addDevice(page, name, type, min, max) {
  await nav(page,'devices'); await page.locator('#btnOpenAddDevice').click();
  await page.locator('#deviceNameInput').fill(name);
  await page.locator('#deviceMinTempInput').fill(min); await page.locator('#deviceMaxTempInput').fill(max);
  for (const category of ['AMBIENTE','ALIMENTOS_CALIENTES','PERSONALIZADO','REFRIGERACION','CONGELACION',type]) {
    await page.locator('#deviceTypeSelect').selectOption(category);
    assert.equal(await page.locator('#deviceMinTempInput').inputValue(),min);
    assert.equal(await page.locator('#deviceMaxTempInput').inputValue(),max);
  }
  await page.locator('#deviceForm button[type=submit]').click();
  await page.locator('#deviceModal').waitFor({state:'hidden'});
  return (await readDB(page)).devices.find(d=>d.nombre===name).id;
}
async function attachPhoto(page) {
  await page.locator('#recordPhotoInput').setInputFiles({name:'termometro.png',mimeType:'image/png',buffer:photo});
  await page.locator('#photoPreviewState').waitFor({state:'visible'});
}
async function save(page, count) {
  await page.locator('#btnSaveRecord').click();
  await page.locator('#view-home').waitFor({state:'visible'});
  assert.equal((await readDB(page)).records.length,count);
}
async function exportZip(page) {
  await nav(page,'devices');
  const download = page.waitForEvent('download'); await page.locator('#btnExportZip').click();
  const file = path.join(os.tmpdir(),`rt-test-${process.pid}-${Date.now()}.zip`);
  await (await download).saveAs(file); return file;
}

async function checkUpgrade(browser,base) {
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror', e=>errors.push(e.message));
  await page.addInitScript(v=>{window.UpdateBridge={getVersionName:()=>v};},version);
  await page.goto(base+'/seed');
  const plan={id:'p1',taskId:'t1',kind:'daily',area:'Horno',instructions:'Limpiar',assignee:'Ana',active:true,createdAt:1,effectiveFrom:'2026-01-01',startDate:'2026-01-01',frequency:'daily',weekday:1,monthday:31,interval:15,slots:[{id:'am',name:'Mañana',time:'09:00'}]};
  const time=Date.parse('2026-01-01T09:00:00+01:00');
  const event={id:'done:p1/2026-01-01/am',occurrenceId:'p1/2026-01-01/am',person:'Luis',notes:'Listo',status:'Realizado',recordedAt:time,completedAt:time};
  const device={id:'aht',nombre:'AHT 01',minTemp:-24,maxTemp:-18,tipo:'CONGELACION',activo:true};
  const records=[-19.2,-17.5].map((temperatura,i)=>({
    id:'reading-'+i,equipoId:'aht',responsable:'Luis',temperatura,fecha:'2026-01-01',
    timestamp:time+i*43200000,observaciones:i?'Revisado':'',fueraDeRango:i===1,
    foto:'data:image/png;base64,'+photo.toString('base64')
  }));
  // Model the four existing stores and preferences of 1.7.0, without a ZIP import.
  await page.evaluate(async rows=>{
    localStorage.setItem('rt_company_name_v1','Empresa anterior');
    localStorage.setItem('rt_update_channel','beta');
    const req=indexedDB.open('ShanTemperaturasDB',8);
    await new Promise((ok,fail)=>{
      req.onupgradeneeded=()=>{
        for(const [name,items] of Object.entries(rows)){
          const store=req.result.createObjectStore(name,{keyPath:'id'});
          for(const row of items)store.add(row);
        }
      };
      req.onsuccess=()=>{req.result.close();ok();};
      req.onerror=()=>fail(req.error);
    });
  },{equipos:[device],registros:records,limpiezaPlanes:[plan],limpiezaEventos:[event]});
  await page.goto(base+'/index.html');
  let first;
  for(let i=0;i<2;i++){
    if(i)await page.reload();
    await waitFor(page,()=>document.querySelector('#navCleaning')?.disabled===false);
    const data=await page.evaluate(()=>RTStores.data(RTStores.selected().id));
    assert.equal(data.store.primary,true);
    assert.equal(data.store.company,'Empresa anterior');
    assert.equal(await page.locator('#updateChannel').inputValue(),'beta');
    assertPreserved({devices:data.equipos,records:data.registros},{devices:[device],records});
    assert.deepEqual(data.limpieza.plans,[plan]);
    assert.deepEqual(data.limpieza.events,[event]);
    assert.deepEqual(data.limpieza.reviews,[]);
    if(i)assert.deepEqual(data,first);
    first=data;
  }
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Upgrade 1.7.0: company, two readings with photos, cleaning plan and event preserved on restart');
}

async function checkLargeInventory(browser, base) {
  const page = await browser.newPage({viewport:{width:360,height:580}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => {
    window.ReminderBridge = {sync: json => window.temperatureSnapshot = JSON.parse(json)};
  });
  await page.clock.setFixedTime(new Date('2026-12-24T11:00:00Z'));
  await page.goto(base+'/index.html');
  await waitFor(page, () => window.temperatureSnapshot?.total === 0);
  await nav(page, 'devices');
  const equipos = Array.from({length:10001}, (_,i) => ({
    id:'unit-'+String(i).padStart(5,'0'), nombre:'Equipo '+i, minTemp:0, maxTemp:5, activo:true
  }));
  const file = {name:'muchos.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({equipos,registros:[]}))};
  await page.locator('#importZipInput').setInputFiles(file);
  await waitFor(page, () => window.temperatureSnapshot?.total === 10001);
  assert.equal(await page.locator('#manageDevicesList .manage-device-item').count(),40);
  await page.locator('#manageDevicesList button').filter({hasText:'Siguiente'}).click();
  assert.match(await page.locator('.manage-device-item').first().textContent(),/Equipo 40\b/);
  await page.locator('#deviceSearch').fill('equipo 10000');
  assert.equal(await page.locator('.manage-device-item').count(),1);
  // A fixed clock exercises two creations in the same millisecond.
  const key = await addDevice(page, 'AHT extra','CONGELACION','-24','-18');
  await addDevice(page, 'AHT extra','CONGELACION','-22','-16');
  const sameName = (await readDB(page)).devices.filter(d => d.nombre === 'AHT extra');
  assert.equal(sameName.length,2);
  const second = sameName.find(d => d.id !== key).id;
  await page.reload();
  await waitFor(page, () => window.temperatureSnapshot?.total === 10003);
  assert.equal(await page.locator('#recordDeviceSelect').evaluate(el=>el.options.length),10003);
  await nav(page, 'record');
  await page.locator('#recordDeviceSelect').selectOption(key);
  await page.locator('#recordTempInput').fill('-19.2');
  await page.locator('#recordEmployeeInput').fill('Ana');
  await attachPhoto(page);
  await save(page,1);
  const state = await page.evaluate(() => window.temperatureSnapshot);
  assert.equal(state.total,10003);
  assert.equal(state.pending,10002);
  assert.ok(state.slotStart > 0 && JSON.stringify(state).length < 100);
  assert.equal(await page.locator('#kpiCheckedToday').textContent(),'1');
  assert.equal(await page.locator('#kpiPendingToday').textContent(),'10002');
  assert.equal(await page.locator('#pendingDevicesList .device-status-card').count(),40);
  const zip = await exportZip(page);
  await page.close();
  const copy = await browser.newPage();
  copy.on('pageerror', e => errors.push(e.message));
  copy.on('dialog', d => d.accept());
  await copy.goto(base+'/index.html');
  await waitFor(copy, () => !document.getElementById('navCleaning').disabled);
  await nav(copy,'devices');
  await copy.locator('#importZipInput').setInputFiles(zip);
  await waitFor(copy, () => document.querySelector('#backupStatusText').textContent.includes('Importación completada'));
  const restored = await readDB(copy);
  assert.equal(restored.devices.length,10003);
  assert.equal(restored.devices.find(d=>d.id===key).maxTemp,-18);
  assert.equal(restored.devices.find(d=>d.id===second).maxTemp,-16);
  assert.equal(restored.records[0].equipoId,key);
  assert.ok(restored.records[0].foto.startsWith('data:image/'));
  assert.deepEqual(errors,[]);
  fs.unlinkSync(zip);
  await copy.close();
  console.log('10,003 devices: JSON, paging, search, same-time adds, reload, photo, reminder counts and ZIP restore passed');
}

(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined});
  const context=await browser.newContext({viewport:{width:390,height:844}});
  await context.addInitScript(version => { window.UpdateBridge = {getVersionName:()=>version}; }, version);
  const page=await context.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  try {
    // Include the store suites in the existing Beta workflow before signing.
    for(const suite of ['test_stores.cjs','test_stores_app.cjs']){
      require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,suite)],{stdio:'inherit'});
    }
    await checkUpgrade(browser,base);
    await checkLargeInventory(browser,base);
    await page.goto(base+'/seed');
    // Existing v1.5 DB plus an older separate DB with Blob photographs.
    await page.evaluate(async(photo64)=>{
      localStorage.setItem('rt_company_name_v1','Empresa anterior 食品');
      for (const [name,version,stores] of [['ShanTemperaturasDB',7,['equipos','registros']],['shanfood_temperaturas_offline',1,['devices','records','photos']]]) {
        const db=await new Promise(resolve=>{const r=indexedDB.open(name,version); r.onupgradeneeded=()=>stores.forEach(s=>r.result.createObjectStore(s,{keyPath:'id'})); r.onsuccess=()=>resolve(r.result);});
        await new Promise((resolve,reject)=>{
          const tx=db.transaction(stores,'readwrite');
          if(name==='ShanTemperaturasDB') {
            tx.objectStore('equipos').put({id:'old-device',nombre:'Nevera antigua',minTemp:0,maxTemp:5,tipo:'REFRIGERACION'});
            tx.objectStore('registros').put({id:'old-record',equipoId:'old-device',temperatura:3.5,timestamp:Date.now()-86400000,fecha:'2026-10-01',foto:null});
          } else {
            tx.objectStore('devices').put({id:'legacy-device',name:'Equipo legado',min:-22,max:-16});
            tx.objectStore('records').put({id:'legacy-record',deviceId:'legacy-device',temp:-19,timestamp:Date.now()-86400000});
            tx.objectStore('photos').put({id:'legacy-record',blob:new Blob([Uint8Array.from(atob(photo64),c=>c.charCodeAt(0))],{type:'image/png'})});
          }
          tx.oncomplete=resolve; tx.onabort=()=>reject(tx.error);
        }); db.close();
      }
    },photo.toString('base64'));
    await page.goto(base+'/index.html');
    await waitFor(page,()=>document.querySelector('#manageDevicesList').children.length===2);
    assert.equal(await page.locator('.history-card').count(),0);
    assert.equal(await page.evaluate(()=>typeof ExcelJS),'undefined');
    let data=await readDB(page);
    assert.equal(data.records.length,2); assert(data.records.find(r=>r.id==='legacy-record').foto.startsWith('data:image/png;base64,'));
    assert.equal(await page.locator('#companyNameDisplay').textContent(),'Empresa anterior 食品');
    const aht=await addDevice(page,'AHT 01','CONGELACION','−24,5','−18');
    await addDevice(page,'Sala','AMBIENTE','+5.25','40,5');
    const hot=await addDevice(page,'Cocina','ALIMENTOS_CALIENTES','60','150');
    await addDevice(page,'Personal','PERSONALIZADO','-30','+30');
    await addDevice(page,'Nevera nueva','REFRIGERACION','0','4.5');
    // Invalid bounds must leave storage unchanged and the form open.
    await page.locator('#btnOpenAddDevice').click(); await page.locator('#deviceNameInput').fill('Inválido');
    await page.locator('#deviceMinTempInput').fill('5'); await page.locator('#deviceMaxTempInput').fill('4');
    await page.locator('#deviceForm button[type=submit]').click();
    assert.equal((await readDB(page)).devices.length,7); await page.locator('#btnCancelDeviceModal').click();
    await page.reload(); await waitFor(page,()=>document.querySelector('#manageDevicesList').children.length===7);
    const prior=new Date(); prior.setDate(prior.getDate()-1);
    const date=`${prior.getFullYear()}-${String(prior.getMonth()+1).padStart(2,'0')}-${String(prior.getDate()).padStart(2,'0')}`;
    async function late(hour,temp) {
      await nav(page,'record'); await page.locator('#recordDeviceSelect').selectOption(aht);
      await page.locator('#recordEntryMode').selectOption('late');
      await page.locator('#priorMeasureAt').fill(date+'T'+hour); await page.locator('#priorReason').fill('Transcripción de medición real');
      await page.locator('#recordTempInput').fill(temp);
    }
    await late('09:00','−19.2'); await page.locator('#recordEmployeeInput').fill('Ana');
    await page.locator('#btnSaveRecord').click();
    await waitFor(page,()=>document.querySelector('#m3Snackbar').textContent.includes('foto'));
    assert.equal((await readDB(page)).records.length,2);
    await attachPhoto(page); await page.locator('#recordEmployeeInput').fill(''); await page.locator('#btnSaveRecord').click();
    await waitFor(page,()=>document.querySelector('#m3Snackbar').textContent.includes('quién'));
    assert.equal((await readDB(page)).records.length,2);
    await page.locator('#recordEmployeeInput').fill('Ana'); await save(page,3);
    await late('21:00','-17,5'); await attachPhoto(page); await page.locator('#recordEmployeeInput').fill('Luis');
    assert.equal(await page.locator('#tempWarningBanner').isVisible(),true);
    assert.equal(await page.locator('#recordNotesInput').getAttribute('aria-required'),'false');
    assert.equal(await page.locator('#tempWarningBanner').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(186, 26, 26)');
    if(process.env.RT_SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.RT_SCREENSHOT_DIR,'temperature-alert.png'),fullPage:true});
    await save(page,4); // Abnormal measurement with no action MUST persist unchanged.
    assert.equal((await readDB(page)).records.find(r=>r.temperatura===-17.5).observaciones,'');
    data=await readDB(page); const pair=data.records.filter(r=>r.equipoId===aht);
    assert.deepEqual(pair.map(r=>r.temperatura).sort((a,b)=>a-b),[-19.2,-17.5]);
    assert(pair.every(r=>r.fecha===date && r.foto && r.responsable && r.minTemp===-24.5 && r.maxTemp===-18));
    assert.equal(new Set(pair.map(r=>r.id)).size,2);
    // Current hot reading >100 C, and current photo requirement.
    await nav(page,'record'); await page.locator('#recordEntryMode').selectOption('current'); await page.locator('#recordDeviceSelect').selectOption(hot);
    await page.locator('#recordTempInput').fill('+125.5'); await page.locator('#recordEmployeeInput').fill('Ana');
    await page.locator('#btnSaveRecord').click(); await waitFor(page,()=>document.querySelector('#m3Snackbar').textContent.includes('foto'));
    await attachPhoto(page);
    // Abort a real IndexedDB write: retain the form and allow retry.
    await page.evaluate(()=>{
      const original=IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add=function(...args) {IDBObjectStore.prototype.add=original; const r=original.apply(this,args); this.transaction.abort(); return r;};
    });
    await page.locator('#btnSaveRecord').click();
    await waitFor(page,()=>document.querySelector('#m3Snackbar').textContent.includes('No se pudo guardar'));
    assert.equal((await readDB(page)).records.length,4);
    assert.equal(await page.locator('#recordTempInput').inputValue(),'+125.5');
    await save(page,5);
    // Changing AHT's limits cannot reinterpret its saved alert or change other devices.
    await nav(page,'devices'); const row=page.locator('.manage-device-item').filter({hasText:'AHT 01'}); await row.locator('[data-edit]').click();
    await page.locator('#deviceTypeSelect').selectOption('AMBIENTE');
    assert.equal(await page.locator('#deviceMaxTempInput').inputValue(),'-18');
    await page.locator('#deviceMinTempInput').fill('-30'); await page.locator('#deviceMaxTempInput').fill('0');
    await page.locator('#deviceForm button[type=submit]').click(); await page.locator('#deviceModal').waitFor({state:'hidden'});
    assert.equal((await readDB(page)).devices.find(d=>d.id===hot).maxTemp,150);
    await nav(page,'history'); await page.locator('#historyFilterDevice').selectOption(aht);
    await waitFor(page,()=>document.querySelectorAll('.history-card').length===2);
    assert.equal(await page.locator('.history-alert').count(),1);
    // Correction uses the original measurement range, preserves original, reuses its photo.
    await page.locator('.history-alert button').filter({hasText:'Corregir'}).click();
    assert((await page.locator('#selectedDeviceRangeInfo').textContent()).includes('-18'));
    await page.locator('#recordTempInput').fill('-20'); await page.locator('#correctionReason').fill('Error de transcripción');
    await save(page,6);
    data=await readDB(page); assert.equal(data.records.filter(r=>r.equipoId===aht).length,3);
    assert.equal(data.records.find(r=>r.registroTipo==='correction').maxTemp,-18);
    // Optional action added later preserves ALL original measurement fields, and its author.
    await nav(page,'history');
    await page.locator('#historyFilterDevice').selectOption(aht);
    const beforeAction=await readDB(page);
    const corrected=beforeAction.records.find(r=>r.registroTipo==='correction');
    const correctedCard=page.locator('.history-card').filter({hasText:'-20.0 °C'});
    await correctedCard.locator('[data-add-action]').click();
    await page.locator('#actionNotes').fill('Trasladar producto y revisar el equipo');
    await page.locator('#actionAuthor').fill('Marta');
    // Failed action write retains input and the existing audit trail.
    await page.evaluate(()=>{
      const add=IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add=function(...args) {IDBObjectStore.prototype.add=add; const r=add.apply(this,args); this.transaction.abort(); return r;};
    });
    await page.locator('#btnSaveAction').click();
    await waitFor(page,()=>document.querySelector('#m3Snackbar').textContent.includes('No se pudo guardar'));
    assert.deepEqual(await readDB(page),beforeAction);
    assert.equal(await page.locator('#actionNotes').inputValue(),'Trasladar producto y revisar el equipo');
    await page.locator('#btnSaveAction').click(); await page.locator('#actionModal').waitFor({state:'hidden'});
    data=await readDB(page); assert.equal(data.records.length,7);
    assert.deepEqual(data.records.find(r=>r.id===corrected.id),corrected);
    const action=data.records.find(r=>r.actionRecordedBy==='Marta');
    for(const key of ['temperatura','foto','fotoCapturadaEn','responsable','timestamp','fecha','minTemp','maxTemp','equipoId','fueraDeRango']) assert.deepEqual(action[key],corrected[key],key);
    assert.equal(action.supersedesId,corrected.id);
    await correctedCard.locator('summary').click();
    await correctedCard.locator('details p').first().waitFor();
    assert((await correctedCard.locator('details').textContent()).includes('Marta'));
    assert((await correctedCard.locator('details').textContent()).includes('-17.5'));
    // Both sides of independent bounds, including exact boundaries, never coerce readings.
    for(const [temp,alert] of [['-31',true],['+1',true],['-30',false],['0',false]]) {
      await nav(page,'record'); await page.locator('#recordDeviceSelect').selectOption(aht);
      await page.locator('#recordTempInput').fill(temp); await attachPhoto(page); await page.locator('#recordEmployeeInput').fill('Ana');
      assert.equal(await page.locator('#tempWarningBanner').isVisible(),alert);
      await save(page,(await readDB(page)).records.length+1);
      const saved=(await readDB(page)).records.find(r=>r.temperatura===Number(temp) && r.equipoId===aht);
      assert(saved && saved.fueraDeRango===alert && saved.observaciones==='');
    }
    // Beta accepts only the main app ID's release family, ignoring the separate tiendas package.
    await nav(page,'devices');
    assert.equal(await page.locator('#appVersion').textContent(),'Versión '+version);
    assert.equal(await page.locator('#view-devices > div').last().getAttribute('id'),'appUpdateSettings');
    const endpoint='https://api.github.com/repos/xiankaishan4-commits/Registro-Temperaturas/releases?per_page=30&page=1';
    const repo='https://github.com/xiankaishan4-commits/Registro-Temperaturas';
    const betaRelease=tag=>({draft:false,prerelease:true,tag_name:tag,html_url:repo+'/releases/tag/'+tag,
      assets:[{state:'uploaded',size:50,digest:'sha256:'+'a'.repeat(64),browser_download_url:repo+'/releases/download/'+tag+'/Registro_Temperaturas_'+tag+'_Firmado.apk'}]});
    const upcoming=betaRelease('v9.8.0-beta.10');
    const wrong=[{...betaRelease('v99.0.0'),prerelease:false},betaRelease('v99.0.0-beta-tiendas.1'),{...upcoming,draft:true},{...upcoming,assets:[]}];
    let response=[...wrong,upcoming],code=200;
    await page.route(url=>url.href===endpoint,route=>route.fulfill({status:code,json:response}));
    const updatesBefore=await readDB(page);
    async function checkUpdate(text) {
      await page.locator('#btnCheckUpdates').click();
      await waitFor(page,text=>document.querySelector('#updateStatus').textContent.includes(text),text);
      assert.equal(await page.locator('#btnCheckUpdates').isEnabled(),true);
    }
    assert.equal(await page.locator('#updateChannel').inputValue(),'beta');
    assert.equal(await page.locator('#updateChannel option').count(),2);
    await checkUpdate('Nueva versión Beta disponible: '+upcoming.tag_name);
    assert.equal(await page.locator('#updateLinks a').last().getAttribute('href'),upcoming.assets[0].browser_download_url);
    response=[...wrong,betaRelease('v'+version)];await checkUpdate('No hay una actualización Beta más reciente');
    assert.equal(await page.locator('#updateLinks a').count(),0);
    response=wrong;await checkUpdate('No hay versiones Beta publicadas');
    code=403;await checkUpdate('HTTP 403');
    code=200;response={};await checkUpdate('no válida');
    await context.setOffline(true);await checkUpdate('Sin conexión');await context.setOffline(false);
    await page.evaluate(()=>{window.UpdateBridge.check=id=>window.RTUpdates.receive(id,{error:'Fallo nativo de red'});});
    await checkUpdate('Fallo nativo');
    await page.evaluate(()=>{
      window.originalTimeout=window.setTimeout;
      window.setTimeout=(fn,ms,...args)=>window.originalTimeout(fn,ms===25000?20:ms,...args);
      window.UpdateBridge.check=()=>{};
    });
    await checkUpdate('Tiempo de espera agotado');
    await page.evaluate(pages=>{
      window.setTimeout=window.originalTimeout;
      window.requestedBetaPages=[];
      window.UpdateBridge.check=(id,beta,n)=>{
        window.requestedBetaPages.push([beta,n]);
        window.RTUpdates.receive(id-1,{error:'Respuesta antigua'});
        window.RTUpdates.receive(id,{releases:pages[n-1]});
      };
    },[[...Array(29).fill(wrong[0]),betaRelease('v9.8.0-beta.9')],[...wrong,upcoming]]);
    await checkUpdate('Nueva versión Beta disponible: '+upcoming.tag_name);
    assert.deepEqual(await page.evaluate(()=>window.requestedBetaPages),[[true,1],[true,2]]);
    // A native update requires an explicit tap, a matching asset and its digest.
    await page.evaluate(()=>{
      window.UpdateBridge.install=(tag,hash)=>{ window.installArgs=[tag,hash]; };
    });
    await checkUpdate('Nueva versión Beta disponible: '+upcoming.tag_name);
    assert.equal(await page.evaluate(()=>window.installArgs),undefined);
    await page.click('#btnInstallUpdate');
    assert.deepEqual(await page.evaluate(()=>window.installArgs),[upcoming.tag_name,upcoming.assets[0].digest]);
    assert.equal(await page.isDisabled('#btnInstallUpdate'),true);
    assert.equal(await page.isDisabled('#btnCheckUpdates'),true);
    await page.evaluate(()=>RTUpdates.installStatus('Verificado',false));
    assert.equal(await page.isDisabled('#btnInstallUpdate'),false);
    await page.selectOption('#updateChannel','stable');
    assert.equal(await page.locator('#btnInstallUpdate').count(),0);
    await page.evaluate(stable=>{
      window.UpdateBridge.check=(id,beta,n)=>{window.requestedBetaPages.push([beta,n]);window.RTUpdates.receive(id,stable);};
    },{...betaRelease('v1.7.0'),prerelease:false});
    await checkUpdate('No hay una actualización oficial más reciente');
    assert.deepEqual(await page.evaluate(()=>window.requestedBetaPages.at(-1)),[false,1]);
    assert.equal(await page.locator('#btnInstallUpdate').count(),0);
    await page.selectOption('#updateChannel','beta');
    assert.deepEqual(await readDB(page),updatesBefore);

    if(process.env.RT_SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.RT_SCREENSHOT_DIR,'settings-version.png'),fullPage:true});
    // Real ZIP download, clean-profile restore, same-ID deduplication, photos, metadata.
    await nav(page,'devices'); await page.locator('#companyNameInput').fill('Empresa nueva 食品'); await page.locator('#companySettingsForm button').click();
    const zip=await exportZip(page); const original=await readDB(page);
    const clean=await browser.newContext(); const restored=await clean.newPage(); restored.on('dialog',d=>d.accept());
    await restored.goto(base+'/index.html'); await nav(restored,'devices');
    async function restore(file) {
      await restored.locator('#backupStatusText').evaluate(el=>el.textContent='');
      await restored.locator('#importZipInput').setInputFiles(file);
      await waitFor(restored,()=>document.querySelector('#backupStatusText').textContent.includes('Importación completada'));
    }
    await restore(zip); assertPreserved(await readDB(restored),original);
    const restoredSnapshot=await readDB(restored);
    assert.equal(await restored.locator('#companyNameDisplay').textContent(),'Empresa nueva 食品');
    await restore(zip); assert.deepEqual(await readDB(restored),restoredSnapshot);
    // Old JSON without settings, photos or author is accepted without inventing them.
    await restored.locator('#importZipInput').setInputFiles({name:'old.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({devices:[{id:'old-device',name:'Do not overwrite',min:99,max:100}],records:[{id:'import-old',deviceId:'old-device',temp:-21.7,timestamp:Date.now()}]}))});
    await waitFor(restored,()=>document.querySelector('#backupStatusText').textContent.includes('1 registros nuevos'));
    const merged=await readDB(restored); assert.equal(merged.records.length,original.records.length+1);
    assert.equal(merged.devices.find(d=>d.id==='old-device').nombre,'Nevera antigua');
    assert.equal(await restored.locator('#companyNameDisplay').textContent(),'Empresa nueva 食品');
    // Corrupted ZIP leaves both data and company unchanged.
    const corrupt=fs.readFileSync(zip); corrupt[60]^=1;
    await restored.locator('#importZipInput').setInputFiles({name:'bad.zip',mimeType:'application/zip',buffer:corrupt});
    await waitFor(restored,()=>document.querySelector('#backupStatusText').textContent.includes('Error'));
    assert.deepEqual(await readDB(restored),merged);
    await restored.reload(); await waitFor(restored,()=>document.querySelector('#manageDevicesList').children.length===7);
    assert.deepEqual(await readDB(restored),merged); assert.equal(await restored.locator('#companyNameDisplay').textContent(),'Empresa nueva 食品');
    // Large temperature history must stay bounded in the DOM while preserving older records.
    await page.evaluate(async () => {
      const db = await new Promise(resolve => {
        const request = indexedDB.open('ShanTemperaturasDB');
        request.onsuccess = () => resolve(request.result);
      });
      const transaction = db.transaction('registros','readwrite');
      const store = transaction.objectStore('registros');
      for (let i=0; i<55; i++) {
        store.add({id:'pagination-'+i, equipoId:'old-device', temperatura:2, fecha:'2024-01-01',
          timestamp:new Date(2024,0,1,12,0,i).getTime(), responsable:'Página '+i});
      }
      await new Promise((resolve,reject) => {
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error);
      });
      db.close();
    });
    await page.reload();
    await waitFor(page,()=>document.querySelector('#manageDevicesList').children.length===7);
    assert.equal(await page.locator('.history-card').count(),0);
    await nav(page,'history');
    await page.locator('#historyFilterDevice').selectOption('old-device');
    await page.locator('#historyFilterDate').fill('2024-01-01');
    assert.equal(await page.locator('.history-card').count(),50);
    assert.match(await page.locator('#historyResultsCount').textContent(),/1–50 de 55/);
    await page.locator('#historyNext').click();
    assert.equal(await page.locator('.history-card').count(),5);
    assert.match(await page.locator('.history-card').last().textContent(),/Página 0/);
    await page.locator('#historyPrevious').click();
    assert.equal(await page.locator('.history-card').count(),50);

    await nav(page,'reports');
    assert.equal(await page.evaluate(()=>typeof ExcelJS),'undefined');
    const workbookDownload=page.waitForEvent('download');
    await page.locator('#btnExportExcel').click();
    const workbookPath=await (await workbookDownload).path();
    assert.equal(fs.readFileSync(workbookPath).subarray(0,2).toString(),'PK');
    assert.equal(await page.evaluate(()=>typeof ExcelJS.Workbook),'function');
    await require('./check_photo_reports.cjs')(page);
    assert.deepEqual(errors,[]); fs.unlinkSync(zip); await clean.close();
    console.log('Browser: five categories, independent decimal limits, legacy migration, required fields, AHT morning/evening, red alert, correction, persistence, ZIP/JSON merge, photos and corrupt backup passed');
  } finally {await browser.close(); server.close();}
})().catch(error=>{console.error(error); server.close(); process.exitCode=1;});
