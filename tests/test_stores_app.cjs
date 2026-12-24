const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os');
const {chromium}=require('playwright');const root=path.resolve(__dirname,'../app/src/main/assets');
const server=http.createServer((req,res)=>{const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)){res.writeHead(404);return res.end();}try{res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.ttf')?'font/ttf':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));}catch{res.writeHead(404);res.end();}});
const {execFileSync}=require('node:child_process');
const errors=[];
const ready=page=>page.waitForSelector('#navCleaning:not([disabled])');
const settings=page=>page.click('[data-target="view-devices"]');
const current=page=>page.evaluate(()=>RTStores.selected());
const read=(page,id)=>page.evaluate(id=>RTStores.data(id),id);
async function open(browser,url){
  const page=await browser.newPage({viewport:{width:360,height:800}});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
  page.on('dialog',d=>d.accept());
  await page.addInitScript(()=>{window.ReminderBridge={cleaning:s=>window.reminders=JSON.parse(s)};});
  await page.goto(url);
  await ready(page);
  return page;
}
async function reloadAction(page,btn){
  await Promise.all([page.waitForEvent('load'),page.click(btn)]);
  await ready(page);
}
async function restore(page,file){
  await page.evaluate(()=>document.querySelector('#backupStatusText').textContent='');
  await page.setInputFiles('#importZipInput',file);
  await page.waitForFunction(()=>/Importación completada|Error/.test(document.querySelector('#backupStatusText').textContent));
  assert.match(await page.textContent('#backupStatusText'),/Importación completada/);
}
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url=`http://127.0.0.1:${server.address().port}/index.html`;
  const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'shops-'));
  let p;
  try{
    p=await open(browser,url);
    await settings(p);
    const legacy={equipos:[{id:'dev',nombre:'Nevera 1',minTemp:0,maxTemp:6}],
      registros:[{id:'historical',equipoId:'dev',temperatura:4,timestamp:Date.now(),responsable:'Luis'}],
      settings:{companyName:'Empresa inicial'}};
    const old=path.join(dir,'stable.zip');
    execFileSync('python3',['-c',`import zipfile,sys
with zipfile.ZipFile(sys.argv[1],"w") as z: z.writestr("backup_datos.json",sys.stdin.buffer.read())`,old],{input:JSON.stringify(legacy)});
    await restore(p,old);
    assert.equal((await current(p)).company,'Empresa inicial');
    await p.fill('#shop_name','Tienda A');
    await p.fill('#shop_people','Ana\nLuis');
    await p.fill('#shop_manager','Sara');
    await p.check('#shop_notify');
    await p.click('#storeSubmit');
    await p.waitForFunction(()=>RTStores.selected().name==='Tienda A');
    const a=await current(p);
    await p.click('[data-target="view-home"]');
    await p.click('#btnOpenCleaning');
    await p.click('#startTemplate');
    await p.click('#useTemplate');
    await p.waitForFunction(()=>document.querySelectorAll('#clPlans [data-plan-edit]').length===31);
    await p.click('#clAddPeriodic');
    await p.fill('#clPlanArea','Con foto obligatoria');
    await p.selectOption('#clPhotoMode','required');
    await p.click('#clPlanForm button[type=submit]');
    await p.waitForSelector('#clPlanModal',{state:'hidden'});
    await p.click('[data-cl-tab="clDaily"]');
    assert.equal((await read(p,a.id)).limpieza.events.length,0);
    await p.selectOption('#workerPick','Ana');
    await p.locator('#clDailyRows [data-tick]').first().click();
    await p.waitForSelector('#clDailyRows .cl-done');
    const row=p.locator('#clDailyRows article').filter({hasText:'Con foto obligatoria'});
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),row.locator('[data-tick]').click()]);
    assert.equal((await read(p,a.id)).limpieza.events.length,1);
    const photo=await p.evaluate(()=>document.createElement('canvas').toDataURL('image/png').split(',')[1]);
    await chooser.setFiles({name:'prueba.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')});
    await row.locator('.cl-done').waitFor();
    assert.equal(await p.evaluate(()=>window.reminders.done.length),2);
    await p.click('#clDaily details.m3-card > summary');
    await p.fill('#verifyPerson','Sara');
    await p.click('#verifySubmit');
    await p.waitForFunction(()=>document.querySelector('#verifyResult').textContent.includes('Sara'));
    const snapshot=await read(p,a.id);
    assert.equal(snapshot.limpieza.events.length,2);
    assert.equal(snapshot.limpieza.reviews.length,1);
    assert(snapshot.limpieza.events.some(e=>e.photo?.startsWith('data:image/')));
    assert(snapshot.limpieza.events.every(e=>e.person==='Ana'&&e.storeId===a.id&&e.storeSnapshot.name==='Tienda A'&&e.completedAt>0));
    await settings(p);
    await p.fill('#shop_name','Nueva A');
    await p.click('#storeSubmit');
    await p.waitForFunction(()=>RTStores.selected().name==='Nueva A');
    await p.selectOption('#storeMode','branch');
    await p.fill('#shop_name','Tienda B');
    await p.fill('#shop_people','Berta');
    await reloadAction(p,'#storeSubmit');
    const b=await current(p);
    assert.notEqual(b.id,a.id);assert.equal(b.companyId,a.companyId);
    assert.deepEqual(b.people,['Berta']);
    const branch=await read(p,b.id);
    assert.equal(branch.equipos.length+branch.registros.length+branch.limpieza.plans.length,0);
    await settings(p);
    await p.selectOption('#storeMode','new');
    await p.fill('#companyNameInput','Segunda empresa');
    await p.fill('#shop_name','Tienda C');
    await reloadAction(p,'#storeSubmit');
    const c=await current(p);
    assert.notEqual(c.companyId,b.companyId);
    await p.click('[data-home="reports"]');
    await p.selectOption('#outCompany',a.companyId);
    await p.selectOption('#outStore',a.id);
    await p.selectOption('#outKind','clean');
    await p.click('[data-export-preset="today"]');
    for(const btn of ['#shopExcel','#shopPDF']){
      const [d]=await Promise.all([p.waitForEvent('download'),p.click(btn)]);
      assert(fs.statSync(await d.path()).size>500);
      if(btn==='#shopExcel'){
        const E=require(root+'/vendor/exceljs.min.js'),book=new E.Workbook();
        await book.xlsx.load(fs.readFileSync(await d.path()));
        assert.equal(book.worksheets.length,4);
        assert(book.worksheets.some(s=>s.getImages().length>0));
      }
    }
    await settings(p);
    await p.selectOption('#activeCompany',a.companyId);
    await p.selectOption('#activeStore',b.id);
    await reloadAction(p,'#useStore');
    assert.equal((await current(p)).id,b.id);
    await settings(p);
    const [download]=await Promise.all([p.waitForEvent('download'),p.click('#btnExportZip')]);
    const zip=path.join(dir,'all.zip');await download.saveAs(zip);
    p=await open(browser,url);
    await settings(p);
    await restore(p,zip);await restore(p,zip);
    assert.equal((await current(p)).id,b.id);
    assert.equal((await read(p,c.id)).store.company,'Segunda empresa');
    const copy=await read(p,a.id);
    assert.equal(copy.store.name,'Nueva A');
    assert.deepEqual(copy.limpieza,snapshot.limpieza);
    assert.equal(copy.registros[0].storeId,a.id);
    assert.equal(copy.registros[0].temperatura,4);
    assert.equal((await read(p,b.id)).registros.length,0);
    assert.deepEqual(errors,[]);
    console.log('Stores browser: stable ZIP, 2 companies, 3 shops, one tap, mandatory photo, review, pending reminders, PDF/XLSX, snapshots and full restore passed');
  }catch(e){
    if(p)console.error(await p.evaluate(()=>['m3Snackbar','shopOutStatus','backupStatusText'].map(id=>document.getElementById(id)?.textContent)));
    throw e;
  }finally{await browser.close();server.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
