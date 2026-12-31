(function () {
  'use strict';

  const DB_NAME = 'ShanTemperaturasDB';
  const LEGACY_DB_NAME = 'shanfood_temperaturas_offline';
  let STORE_DEVICES = 'equipos';
  let STORE_RECORDS = 'registros';
  let CLEANING_STORES = ['limpiezaPlanes', 'limpiezaEventos'];

  const shops = window.RTStores;
  let dbInstance = null;
  let reviewStore = 'revisiones';
  function scopeStore() {
    const [ds,rs,ps,es,vs] = shops.names(shops.selected());
    STORE_DEVICES=ds; STORE_RECORDS=rs; CLEANING_STORES=[ps,es]; reviewStore=vs;
    companyName=shops.selected().company;
    renderCompanyName();
  }
  async function ensureStores(names) {
    if (names.every(n=>dbInstance.objectStoreNames.contains(n))) return;
    dbInstance.close();
    await initDatabase(names);
  }
  const storeStamp = () => ({storeId:shops.selected().id,storeSnapshot:shops.profile()});

  let devicesCache = [];
  let recordsCache = [];
  let effectiveRecords = [];
  let recordsById = new Map();
  const historyPageSize = 50;
  let temperaturePage = 0;
  let historyNeedsRender = true;
  const exportScripts = new Map();
  const timeFormatter = new Intl.DateTimeFormat('es-ES', {hour:'2-digit', minute:'2-digit'});
  const auditFormatter = new Intl.DateTimeFormat('es-ES', {
    year:'numeric', month:'numeric', day:'numeric', hour:'numeric', minute:'numeric', second:'numeric'
  });
  let currentCompressedPhoto = null;
  let showOnlyAlertsHistory = false;
  let correctionTargetId = null;
  let actionTargetId = null;
  const RecordCore = window.RTRecords;
  const DEVICE_TYPES = {REFRIGERACION: 'Refrigeración', CONGELACION: 'Congelación',
    AMBIENTE: 'Ambiente', ALIMENTOS_CALIENTES: 'Alimentos calientes', PERSONALIZADO: 'Personalizado'};
  let savingRecord = false;
  const COMPANY_KEY = 'rt_company_name_v1';
  let companyName = '';

  function validateCompanyName(value) {
    if (typeof value !== 'string') throw new Error('Nombre de empresa no válido');
    const name = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
    if (!name || name.length > 120) throw new Error('Escribe un nombre de empresa de 1 a 120 caracteres.');
    return name;
  }

  function displayCompanyName() { return companyName || 'Mi empresa'; }

  function renderCompanyName() {
    document.getElementById('companyNameDisplay').textContent = displayCompanyName();
    document.getElementById('companyNameInput').value = companyName;
    document.title = displayCompanyName() + ' — Temperaturas BETA';
  }

  function saveCompanyName(value) {
    const name = validateCompanyName(value);
    // Update the UI only after persistent storage succeeds.
    localStorage.setItem(COMPANY_KEY, name);
    companyName = name;
    renderCompanyName();
  }

  const DEFAULT_DEVICES = [
    { id: 'eq-1', nombre: 'Cámara Refrigeración 1', tipo: 'REFRIGERACION', minTemp: 0, maxTemp: 4, ubicacion: 'Almacén' },
    { id: 'eq-2', nombre: 'Mural Lácteos y Charcutería', tipo: 'REFRIGERACION', minTemp: 0, maxTemp: 5, ubicacion: 'Sala de Ventas' },
    { id: 'eq-3', nombre: 'Mural Carne y Aves', tipo: 'REFRIGERACION', minTemp: 0, maxTemp: 4, ubicacion: 'Carnicería' },
    { id: 'eq-4', nombre: 'Vitrina Bebidas y Fruta', tipo: 'REFRIGERACION', minTemp: 1, maxTemp: 6, ubicacion: 'Entrada' },
    { id: 'eq-5', nombre: 'Cámara Congelación Principal', tipo: 'CONGELACION', minTemp: -24, maxTemp: -18, ubicacion: 'Almacén' },
    { id: 'eq-6', nombre: 'Arcón Congelador Islas', tipo: 'CONGELACION', minTemp: -24, maxTemp: -18, ubicacion: 'Sala de Ventas' }
  ];

  function getTodayISO() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function formatDisplayDate(isoDate) {
    if (!isoDate) return '';
    const p = isoDate.split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : isoDate;
  }

  function formatTime(ts) {
    const d = ts ? new Date(ts) : new Date();
    return isNaN(d.getTime()) ? '' : timeFormatter.format(d);
  }

  function showSnackbar(msg) {
    const bar = document.getElementById('m3Snackbar');
    if (!bar) return;
    bar.textContent = msg;
    bar.classList.remove('hidden');
    clearTimeout(bar._timer);
    bar._timer = setTimeout(() => bar.classList.add('hidden'), 3000);
  }

  // Use a fixed database for the modern UI, not the first unrelated IndexedDB
  // reported by indexedDB.databases(). Keep the original Android DB untouched.
  async function initDatabase(names = [STORE_DEVICES,STORE_RECORDS,...CLEANING_STORES,reviewStore,shops.DIRECTORY]) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(DB_NAME);
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(new Error('Cierra las otras ventanas antes de actualizar los datos.'));
      open.onsuccess = () => {
        const current = open.result;
        const needsStores = names.some(name => !current.objectStoreNames.contains(name));
        if (!needsStores) { dbInstance = current; return resolve(current); }
        const nextVersion = current.version + 1;
        current.close();
        const upgrade = indexedDB.open(DB_NAME, nextVersion);
        upgrade.onupgradeneeded = () => {
          for (const name of names) {
            if (!upgrade.result.objectStoreNames.contains(name)) upgrade.result.createObjectStore(name, { keyPath: 'id' });
          }
        };
        upgrade.onsuccess = () => { dbInstance = upgrade.result; resolve(dbInstance); };
        upgrade.onerror = () => reject(upgrade.error);
        upgrade.onblocked = () => reject(new Error('Cierra las otras ventanas antes de actualizar los datos.'));
      };
    });
  }

  function requestResult(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('No se pueden leer los datos antiguos.'));
    });
  }

  function blobAsDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('No se puede copiar la foto antigua.'));
      reader.readAsDataURL(blob);
    });
  }

  async function legacySnapshot() {
    // Opening a non-existent legacy database only creates an empty one; it never
    // edits the existing old database or drops any of its object stores.
    const legacy = await new Promise((resolve, reject) => {
      const req = indexedDB.open(LEGACY_DB_NAME);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      const names = ['devices', 'records', 'photos', 'equipos', 'registros'].filter(n => legacy.objectStoreNames.contains(n));
      if (!names.length) return { legacyDevices: [], legacyRecords: [], legacyPhotos: [], m3Devices: [], m3Records: [] };
      const tx = legacy.transaction(names, 'readonly');
      const tasks = names.map(n => requestResult(tx.objectStore(n).getAll()));
      const result = await Promise.all(tasks);
      const grouped = Object.fromEntries(names.map((n, i) => [n, result[i]]));
      return {
        legacyDevices: grouped.devices || [], legacyRecords: grouped.records || [], legacyPhotos: grouped.photos || [],
        m3Devices: grouped.equipos || [], m3Records: grouped.registros || []
      };
    } finally { legacy.close(); }
  }

  async function migrateLegacyData() {
    const marker = 'rt_m3_legacy_migration_completed_v3';
    if (localStorage.getItem(marker) === '1') return;
    const snap = await legacySnapshot();
    const existingDevices = new Set((await dbGetAll(STORE_DEVICES)).map(d => String(d.id)));
    const existingRecords = await existingRecordIds();
    const newDevices = [];
    const newRecords = [];
    for (const d of [...snap.legacyDevices, ...snap.m3Devices]) {
      const value = normalizeDevice(d);
      if (!existingDevices.has(value.id)) { existingDevices.add(value.id); newDevices.push(value); }
    }
    const photos = new Map(snap.legacyPhotos.map(row => [String(row.id), row.blob]));
    for (const row of [...snap.legacyRecords, ...snap.m3Records]) {
      const rec = normalizeRecord(row);
      if (existingRecords.has(rec.id)) continue;
      const photo = photos.get(rec.id);
      if (!rec.foto && photo instanceof Blob) rec.foto = await blobAsDataUrl(photo);
      existingRecords.add(rec.id);
      newRecords.push(rec);
    }
    // One atomic transaction: an error cannot leave half-migrated records.
    if (newDevices.length || newRecords.length) {
      await new Promise((resolve, reject) => {
        const tx = dbInstance.transaction([STORE_DEVICES, STORE_RECORDS], 'readwrite');
        for (const d of newDevices) tx.objectStore(STORE_DEVICES).put(d);
        for (const r of newRecords) tx.objectStore(STORE_RECORDS).put(r);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('No se puede completar la migración.'));
        tx.onabort = () => reject(tx.error || new Error('Migración abortada.'));
      });
    }
    localStorage.setItem(marker, '1');
    if (newDevices.length || newRecords.length) showSnackbar(`Datos antiguos recuperados: ${newDevices.length} equipos, ${newRecords.length} registros.`);
  }

  function dbGetAll(storeName) {
    return new Promise((resolve, reject) => {
      const req = dbInstance.transaction(storeName, 'readonly').objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function existingRecordIds() {
    const request = dbInstance.transaction(STORE_RECORDS).objectStore(STORE_RECORDS).getAllKeys();
    return new Set((await requestResult(request)).map(String));
  }

  function saveDevice(item, editing) {
    return new Promise((resolve, reject) => {
      const tx = dbInstance.transaction(STORE_DEVICES, 'readwrite');
      const table = tx.objectStore(STORE_DEVICES);
      if (editing) table.put(item);
      else table.add(item);
      tx.oncomplete = () => resolve(item);
      tx.onabort = tx.onerror = () => reject(tx.error || new Error('No se pudo guardar'));
    });
  }

  function dbAddRecord(item) {
    const prior=item.supersedesId && recordsById.get(item.supersedesId);
    item={...item,...storeStamp(),storeSnapshot:prior?.storeSnapshot||shops.profile()};
    return new Promise((resolve, reject) => {
      const tx = dbInstance.transaction(STORE_RECORDS, 'readwrite');
      // add rejects a duplicate ID instead of ever replacing history.
      tx.objectStore(STORE_RECORDS).add(item);
      tx.oncomplete = () => {
        const record = normalizeRecord(item);
        const index = recordsCache.findIndex(existing => compareRecords(record, existing) < 0);
        recordsCache.splice(index < 0 ? recordsCache.length : index, 0, record);
        recordsById.set(record.id, record);
        effectiveRecords = RecordCore.effective(recordsCache);
        resolve(item);
      };
      tx.onabort = tx.onerror = () => reject(tx.error || new Error('No se pudo guardar el registro'));
    });
  }

  function dbDelete(storeName, id) {
    return new Promise((resolve, reject) => {
      const req = dbInstance.transaction(storeName, 'readwrite').objectStore(storeName).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  function normalizeDevice(raw) {
    const minT = raw.minTemp !== undefined ? Number(raw.minTemp) : (raw.min !== undefined ? Number(raw.min) : 0);
    const maxT = raw.maxTemp !== undefined ? Number(raw.maxTemp) : (raw.max !== undefined ? Number(raw.max) : 5);
    return {
      ...raw,
      id: String(raw.id || 'eq-' + shops.uid()),
      nombre: raw.nombre || raw.name || 'Equipo Frigorífico',
      tipo: raw.tipo || (maxT <= -10 ? 'CONGELACION' : 'REFRIGERACION'),
      minTemp: minT,
      maxTemp: maxT,
      ubicacion: raw.ubicacion || raw.location || '',
      activo: raw.activo !== undefined ? Boolean(raw.activo) : raw.active !== false,
      orden: raw.orden == null || raw.orden === '' ? null : Number(raw.orden)
    };
  }

  function localDateOf(value) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? getTodayISO() :
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function normalizeRecord(raw) {
    const tempRaw = raw.temperatura !== undefined ? raw.temperatura : raw.temp;
    const tempVal = raw.registroTipo === 'omitted' || tempRaw == null || tempRaw === '' ? null : Number(tempRaw);
    const ts = raw.timestamp || raw.fechaHora || Date.now();
    const dateStr = raw.fecha || raw.date || new Date(ts).toISOString().split('T')[0];
    return {
      ...raw,
      id: String(raw.id || 'rec-' + ts),
      equipoId: String(raw.equipoId || raw.deviceId || ''),
      equipoNombre: raw.equipoNombre || raw.deviceName || '',
      temperatura: tempVal,
      fecha: dateStr,
      timestamp: typeof ts === 'number' ? ts : new Date(ts).getTime(),
      foto: raw.foto || raw.photo || raw.imagen || null,
      responsable: raw.responsable || raw.operario || raw.person || '',
      observaciones: raw.observaciones || raw.notas || raw.notes || '',
      fueraDeRango: raw.fueraDeRango !== undefined ? Boolean(raw.fueraDeRango) :
        raw.outOfRange !== undefined ? Boolean(raw.outOfRange) : undefined,
      registroTipo: raw.registroTipo || 'current',
      recordedAt: Number(raw.recordedAt || raw.createdAt || raw.timestamp || Date.now()),
      supersedesId: raw.supersedesId || null,
      motivoCorreccion: raw.motivoCorreccion || '',
      slotProgramado: raw.slotProgramado || null
    };
  }

  function compareRecords(a, b) {
    return b.timestamp - a.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  }

  async function loadDevices() {
    devicesCache = (await dbGetAll(STORE_DEVICES)).map(normalizeDevice);
  }

  async function loadAllData() {
    const tx = dbInstance.transaction([STORE_DEVICES, STORE_RECORDS], 'readonly');
    const [rawDevices, rawRecords] = await Promise.all([
      requestResult(tx.objectStore(STORE_DEVICES).getAll()),
      requestResult(tx.objectStore(STORE_RECORDS).getAll())
    ]);
    devicesCache = rawDevices.map(normalizeDevice);
    recordsCache = rawRecords.map(normalizeRecord).sort(compareRecords);
    recordsById = new Map(recordsCache.map(record => [record.id, record]));
    effectiveRecords = RecordCore.effective(recordsCache);
  }

  function loadExportScript(path) {
    if (!exportScripts.has(path)) {
      exportScripts.set(path, new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = path;
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          exportScripts.delete(path);
          reject(new Error('No se pudo cargar la biblioteca de exportación.'));
        };
        document.head.appendChild(script);
      }));
    }
    return exportScripts.get(path);
  }

  function loadExportTools(kind) {
    if (kind === 'excel') return loadExportScript('vendor/exceljs.min.js');
    return Promise.all([
      loadExportScript('cleaning-vendor/pdf-lib.min.js'),
      loadExportScript('cleaning-vendor/fontkit.min.js')
    ]);
  }

  function isTempOutOfRange(device, tempValue) {
    if (!device || isNaN(tempValue)) return false;
    return tempValue < device.minTemp || tempValue > device.maxTemp;
  }

  function compressImageFile(file, maxWidth = 1024, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = e => {
        const img = new Image();
        img.onload = () => {
          let w = img.width, h = img.height;
          if (w > maxWidth) { h = Math.round((h * maxWidth) / w); w = maxWidth; }
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function escapeHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Reminder counts use the same local 09:00/21:00 shifts as the home screen.
  function getReminderSlot(now = Date.now()) {
    const t = new Date(now);
    let start = new Date(t.getFullYear(), t.getMonth(), t.getDate(), t.getHours() >= 21 ? 21 : 9);
    if (t.getHours() < 9) start.setDate(start.getDate() - 1), start.setHours(21);
    return { start: start.getTime(), label: start.getHours() === 9 ? 'mañana (09:00)' : 'noche (21:00)' };
  }

  function syncAndroidReminders(slotStart, total, pending) {
    if (!window.ReminderBridge || typeof window.ReminderBridge.sync !== 'function') return;
    try { window.ReminderBridge.sync(JSON.stringify({slotStart, total, pending})); }
    catch (error) { console.error('No se pudo sincronizar las notificaciones', error); }
  }

  // Declared date/time of actual measurement is distinct from the moment of input.
  function dateTimeLocal(ts) {
    const d = new Date(ts);
    return `${RecordCore.dateISO(ts)}T${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  }
  function toggleEntryMode() {
    const mode = document.getElementById('recordEntryMode').value;
    document.getElementById('priorMeasureFields').classList.toggle('hidden', mode !== 'late');
    document.getElementById('omissionFields').classList.toggle('hidden', mode !== 'omitted');
    document.getElementById('correctionFields').classList.toggle('hidden', mode !== 'correction');
    document.getElementById('measurementFields').classList.toggle('hidden', mode === 'omitted');
    document.getElementById('recordPhotoSection').classList.toggle('hidden', mode === 'omitted');
    const save = document.getElementById('btnSaveRecord');
    save.textContent = mode === 'omitted' ? 'GUARDAR CONTROL SIN MEDICIÓN' : mode === 'correction' ? 'GUARDAR CORRECCIÓN' : 'GUARDAR REGISTRO DE TEMPERATURA';
    updateSelectedDeviceRangeBanner();
  }
  function resetEntryMode() {
    correctionTargetId = null;
    document.getElementById('recordEntryMode').value = 'current';
    document.getElementById('recordDeviceSelect').disabled = false;
    document.getElementById('priorMeasureAt').value = dateTimeLocal(Date.now());
    document.getElementById('omittedDate').value = getTodayISO();
    document.getElementById('correctionReason').value = '';
    toggleEntryMode();
  }
  function startCorrection(id) {
    const rec = recordsById.get(id);
    if (!rec || !RecordCore.isMeasurement(rec)) return;
    correctionTargetId = rec.id;
    currentCompressedPhoto = null;
    document.getElementById('recordPhotoInput').value = '';
    document.getElementById('photoPreviewState').classList.add('hidden');
    document.getElementById('photoEmptyState').classList.remove('hidden');
    switchView('view-record');
    document.getElementById('recordEntryMode').value = 'correction';
    document.getElementById('recordDeviceSelect').value = rec.equipoId;
    document.getElementById('recordDeviceSelect').disabled = true;
    document.getElementById('recordTempInput').value = rec.temperatura;
    document.getElementById('recordEmployeeInput').value = rec.responsable || '';
    document.getElementById('recordNotesInput').value = rec.observaciones || '';
    document.getElementById('correctionDetails').textContent = `Registro original: ${formatDisplayDate(rec.fecha)} a las ${formatTime(rec.timestamp)}. Se conservará el original.`;
    toggleEntryMode();
  }
  function missedSlots(days = 7) {
    // Avoid retrospectively inventing missed controls before first app update.
    const since = shops.selected().since;
    const now = Date.now(), result = [];
    const anchor = new Date(); anchor.setHours(0,0,0,0);
    const firstDay = new Date(anchor);
    firstDay.setDate(firstDay.getDate() - days + 1);
    const activeDevices = devicesCache.filter(device => device.activo !== false);
    const satisfied = new Set();
    for (const record of effectiveRecords) {
      if (record.timestamp >= firstDay.getTime() && RecordCore.isMeasurement(record)) {
        satisfied.add(JSON.stringify([record.equipoId, RecordCore.slotKey(record.timestamp)]));
      }
    }
    for (const record of recordsCache) {
      if (record.registroTipo === 'omitted') {
        satisfied.add(JSON.stringify([record.equipoId, record.slotProgramado]));
      }
    }
    for (let offset = days-1; offset >= 0; offset--) {
      const day = new Date(anchor.getTime()); day.setDate(day.getDate()-offset);
      for (const hour of [9,21]) {
        const start = new Date(day.getFullYear(),day.getMonth(),day.getDate(),hour).getTime();
        if (start < since || now < start + 60*60*1000) continue;
        const key = RecordCore.slotKey(start);
        for (const dev of activeDevices) {
          if (Number(dev.createdAt || 0) > start) continue;
          if (!satisfied.has(JSON.stringify([dev.id, key]))) result.push({dev,key,start});
        }
      }
    }
    return result;
  }
  function renderMissedSlots() {
    const list = document.getElementById('pastMissingList');
    const entries = missedSlots().reverse();
    document.getElementById('pastMissingCount').textContent = entries.length;
    devicePages(list, entries, 'No hay controles anteriores pendientes.', item => {
      const row = document.createElement('div'); row.className = 'device-status-card';
      row.innerHTML = `<div class="device-info-col"><strong>${escapeHtml(item.dev.nombre)}</strong><div class="device-meta-line">${formatDisplayDate(RecordCore.dateISO(item.start))} · ${item.key.endsWith('/09')?'09:00':'21:00'}</div></div>`;
      const btn = document.createElement('button'); btn.type='button'; btn.className='m3-btn m3-btn-outline m3-btn-sm'; btn.textContent='Revisar';
      btn.addEventListener('click', () => { switchView('view-record'); resetEntryMode(); document.getElementById('recordDeviceSelect').value=item.dev.id; document.getElementById('recordEntryMode').value='omitted'; document.getElementById('omittedDate').value=RecordCore.dateISO(item.start); document.getElementById('omittedSlot').value=item.key.endsWith('/09')?'09':'21'; toggleEntryMode(); });
      row.appendChild(btn);
      return row;
    });
  }
  function exportFilter() {
    const from=document.getElementById('exportFromDate').value, to=document.getElementById('exportToDate').value;
    if (from && to && from > to) throw new Error('La fecha inicial es posterior a la final');
    return {deviceId:view('exportDeviceFilter').value, from, to, storeId:view('outStore').value,
      photos:view('outPhotos').checked,mode:view('outMode').value};
  }
  const view=id=>document.getElementById(id);
  async function reportSource(filter){
    const same=!filter.storeId||filter.storeId===shops.selected().id;
    const source=same?{store:shops.selected(),equipos:devicesCache,registros:recordsCache}:await shops.data(filter.storeId);
    const rows=RecordCore.exportRows(source.registros,source.equipos,filter);
    if(filter.photos===false)for(const r of rows)r.foto=null;
    return {rows,devices:source.equipos,store:source.store};
  }
  async function exportCleaning(kind){
    const status=view('shopOutStatus');
    view('shopExcel').disabled=view('shopPDF').disabled=true;
    try{
      const opt=exportFilter();
      status.textContent='Preparando el informe…';
      const source=await shops.data(opt.storeId,'cleaning');
      const m=RTMonthly.model(source,opt);
      await loadExportTools(kind);
      const bytes=await RTMonthly[kind](m);
      const ext=kind==='excel'?'xlsx':'pdf';
      const type=ext==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      await saveFile(new Blob([bytes],{type}),'Limpieza_'+m.from+'_a_'+m.to+'_'+Date.now()+'.'+ext,opt.mode);
      status.textContent=m.months.length+' mes(es) · '+m.rows.length+' controles previstos · '+(opt.mode==='share'?'Elige con quién compartir.':'Elige dónde guardarlo.');
    }catch(e){status.textContent='No se pudo exportar. '+e.message;showSnackbar(status.textContent);}
    finally{view('shopExcel').disabled=view('shopPDF').disabled=false;}
  }
  function bindOutput(){
    view('outKind').onchange=()=>{
      const clean=view('outKind').value==='clean';
      for(const node of document.querySelectorAll('.reports-pdf-card,.reports-excel-card,.reports-csv-card,.report-note'))node.classList.toggle('hidden',clean);
      view('exportDeviceFilter').closest('.m3-field').classList.toggle('hidden',clean);
      view('cleanOutputs').classList.toggle('hidden',!clean);
    };
    view('shopExcel').onclick=()=>exportCleaning('excel');
    view('shopPDF').onclick=()=>exportCleaning('pdf');
    view('outKind').onchange();
  }


  async function exportExcelReport() {
    const button=document.getElementById('btnExportExcel');
    if(button.disabled)return;
    button.disabled=true;
    try {
      const filter=exportFilter();
      const {rows,devices,store}=await reportSource(filter);
      if(!rows.length&&(!filter.from||!filter.to))return showSnackbar('Sin registros: selecciona Desde / Hasta.');
      const dates=rows.map(r=>r.fecha).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
      const from=filter.from||dates[0],to=filter.to||dates[dates.length-1];
      await loadExportTools('excel');
      const bytes=await RTExcel.build(rows,devices,{from,to,deviceId:filter.deviceId,photos:filter.photos,store,company:RTMonthly.identity(rows[0]?.storeSnapshot||store)});
      const blob=new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
      await saveFile(blob,'Registro_Temperaturas_'+from+'_a_'+to+'.xlsx',filter.mode);
      showSnackbar('Excel creado: resúmenes mensuales y detalles de las fechas elegidas.');
    }catch(e){showSnackbar('Error Excel: '+e.message);}
    finally{button.disabled=false;}
  }
  function applyExportPreset(preset) {
    const now = new Date();
    const from = document.getElementById('exportFromDate');
    const to = document.getElementById('exportToDate');
    const localDate = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    if (preset === 'all') { from.value=''; to.value=''; }
    else if (preset === 'today') { from.value=to.value=localDate(now); }
    else if (preset === 'week') {
      const earlier = new Date(now.getFullYear(),now.getMonth(),now.getDate()-6);
      from.value=localDate(earlier);to.value=localDate(now);
    } else if (preset === 'month') {
      from.value=localDate(new Date(now.getFullYear(),now.getMonth(),1));
      to.value=localDate(now);
    } else if (preset === 'previous') {
      from.value=localDate(new Date(now.getFullYear(),now.getMonth()-1,1));
      to.value=localDate(new Date(now.getFullYear(),now.getMonth(),0));
    }
    document.querySelectorAll('[data-export-preset]').forEach(b=>b.classList.toggle('selected', b.dataset.exportPreset === preset));
  }
  async function exportCSVReport() {
    try {
      const filter=exportFilter();const {rows}=await reportSource(filter);
      if (!rows.length) return showSnackbar('No hay registros en el periodo seleccionado');
      const blob = new Blob([RecordCore.csv(rows)], {type:'text/csv;charset=utf-8'});
      await saveFile(blob, `Registro_Temperaturas_${getTodayISO()}.csv`,filter.mode);
      showSnackbar('Selecciona dónde guardar el CSV para Excel.');
    } catch(e) { showSnackbar('Error CSV: ' + e.message); }
  }
  let pdfExportBusy = false;
  async function exportPDFReport(filterOverride = null) {
    if (pdfExportBusy) return showSnackbar('Ya se está preparando un informe.');
    const btn = document.getElementById('btnExportPDF');
    const quick = document.getElementById('btnQuickPDF');
    pdfExportBusy = true;
    if (btn) btn.disabled = true;
    if (quick) quick.disabled = true;
    try {
      const filter = filterOverride || exportFilter();
      const {rows,devices,store}=await reportSource(filter);
      if (!rows.length) return showSnackbar('No hay controles registrados para el periodo seleccionado.');
      const selectedDevice = devices.find(d => String(d.id) === String(filter.deviceId));
      const options = {store,company:store.company, equipoNombre:selectedDevice ? selectedDevice.nombre : 'Todos los equipos'};
      const {parts, name} = RTReports.plan(rows, filter);
      const status = document.getElementById('pdfProgress');
      status.textContent = 'Preparando ' + rows.length + ' controles…';
      await loadExportScript('cleaning-vendor/pdf-lib.min.js');
      // Keep just one PDF in JS. On Android each completed part goes straight
      // to the private export stream. Only finish() opens a single save dialog.
      async function* reports() {
        const archive = parts.length > 1 ? zipWriter() : null;
        for (const part of parts) {
          const data = await RTReports.render(part, options, count => {
            status.textContent = 'PDF ' + part.number + ' de ' + parts.length + ' · ' + count + ' de ' + part.rows.length + ' controles';
          });
          yield new Blob(archive ? archive.add({name:part.name,data}) : [data]);
        }
        if (archive) yield new Blob(archive.finish());
      }
      if (window.AndroidBridge) await nativeExport(reports(), name,filter.mode||'save');
      else {
        const blobs = [];
        for await (const blob of reports()) blobs.push(blob);
        await saveFile(new Blob(blobs, {type:parts.length > 1 ? 'application/zip' : 'application/pdf'}), name);
      }
      const message = (parts.length > 1 ? parts.length + ' PDF en un ZIP' : 'PDF preparado') + ' · ' + rows.length + ' controles. '+(filter.mode==='share'?'Selecciona cómo compartir.':'Selecciona dónde guardar el archivo.');
      status.textContent = message;
      showSnackbar(message);
    } catch(e) {
      const message = 'Error al crear el informe PDF: ' + e.message;
      document.getElementById('pdfProgress').textContent = message;
      showSnackbar(message);
    }
    finally {
      pdfExportBusy = false;
      if (btn) btn.disabled = false;
      if (quick) quick.disabled = false;
    }
  }
  function fillDeviceMenu(select, list, registration = false) {
    if (select.inventory === list) return;
    const old = select.value;
    const options = document.createDocumentFragment();
    if (!registration) options.appendChild(new Option('Todos los equipos', 'ALL'));
    let keep = false;
    for (const device of list) {
      if (registration && device.activo === false) continue;
      const label = registration
        ? device.nombre + ' (' + device.minTemp + '°C a ' + device.maxTemp + '°C)' : device.nombre;
      options.appendChild(new Option(label, device.id));
      if (String(device.id) === old) keep = true;
    }
    select.replaceChildren(options);
    if (keep) select.value = old;
    select.inventory = list;
  }
  async function refreshExportDevices(id=view('outStore').value) {
    const list=id&&id!==shops.selected().id?await shops.data(id,true):devicesCache;
    if(id!==view('outStore').value)return;
    fillDeviceMenu(view('exportDeviceFilter'), list);
  }
  async function saveFile(blob,name,mode='save') {
    if(window.AndroidBridge) await nativeExport(blob,name,mode);
    else {const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);}
  }
  function renderAll(savedId) {
    document.getElementById('currentDateBadge').textContent = formatDisplayDate(getTodayISO());
    renderHomeView();
    renderRecordFormSelectors();
    historyNeedsRender = true;
    if (document.getElementById('view-history').classList.contains('active')) renderHistoryView();
    renderManageDevicesView(savedId);
    refreshExportDevices();
    renderMissedSlots();
  }

  function renderHomeView() {
    const now = Date.now(), slot = getReminderSlot(now);
    // Effective records are newest first. A shared label must never mark two devices done.
    const latestById = new Map(), legacyByName = new Map();
    for (const r of effectiveRecords) {
      if (!RecordCore.isMeasurement(r) || r.timestamp < slot.start || r.timestamp > now) continue;
      const map = r.equipoId ? latestById : legacyByName;
      const key = r.equipoId || r.equipoNombre;
      if (!map.has(key)) map.set(key, r);
    }
    const heading = document.getElementById('reminderSlotHeading');
    if (heading) heading.textContent = `Pendientes de revisar — turno de ${slot.label}`;
    const pendingContainer = document.getElementById('pendingDevicesList');
    const checkedContainer = document.getElementById('checkedDevicesList');
    const pending = [], checked = [];
    let alertsToday = 0;
    for (const device of devicesCache) {
      if (device.activo === false) continue;
      const latest = latestById.get(device.id) || legacyByName.get(device.nombre);
      if (!latest) pending.push(device);
      else {
        const out = RecordCore.isRecordOutOfRange(latest, device);
        if (out) alertsToday++;
        checked.push({device, latest, out});
      }
    }
    const pendingCount = pending.length, checkedCount = checked.length;
    const total = pendingCount + checkedCount;
    syncAndroidReminders(slot.start, total, pendingCount);
    devicePages(pendingContainer, pending, total ? '🎉 ¡Todos los equipos han sido revisados hoy!' :
        'Añade un equipo en Ajustes.', device => {
        const card = document.createElement('div');
        card.className = 'device-status-card';
        card.innerHTML = `
          <div class="device-info-col">
            <div class="device-title-line"><span>${device.minTemp < 0 ? '❄️' : '🧊'}</span><span>${escapeHtml(device.nombre)}</span></div>
            <div class="device-meta-line">Rango: ${device.minTemp}°C a ${device.maxTemp}°C ${device.ubicacion ? '• ' + escapeHtml(device.ubicacion) : ''}</div>
          </div>
          <button type="button" class="m3-btn m3-btn-tonal m3-btn-sm">🌡️ Registrar</button>
        `;
        card.querySelector('button').addEventListener('click', () => openRecordForDevice(device.id));
        return card;
    });
    devicePages(checkedContainer, checked, 'Aún no se ha registrado ningún equipo hoy.', ({device, latest, out}) => {
        const card = document.createElement('div');
        card.className = 'device-status-card' + (out ? ' card-alert-border' : '');
        card.innerHTML = `
          <div class="device-info-col">
            <div class="device-title-line"><span>${out ? '🚨' : '✅'}</span><span>${escapeHtml(device.nombre)}</span></div>
            <div class="device-meta-line">Hora: ${formatTime(latest.timestamp)} ${latest.responsable ? '• ' + escapeHtml(latest.responsable) : ''}</div>
          </div>
          <div class="temp-display-badge ${out ? 'temp-alert' : 'temp-ok'}">${latest.temperatura.toFixed(1)} °C</div>
        `;
        card.addEventListener('click', () => openRecordForDevice(device.id));
        return card;
    });

    document.getElementById('kpiTotalDevices').textContent = total;
    document.getElementById('kpiPendingToday').textContent = pendingCount;
    document.getElementById('kpiCheckedToday').textContent = checkedCount;
    document.getElementById('kpiAlertsToday').textContent = alertsToday;
    document.getElementById('dailyProgressBadge').textContent = `${total ? Math.round((checkedCount / total) * 100) : 0}%`;
    const slots = new Set(effectiveRecords.filter(r=>RecordCore.isMeasurement(r)&&r.timestamp<=Date.now())
      .map(r=>r.equipoId+'|'+RecordCore.slotKey(r.timestamp)));
    const day=getTodayISO();
    const done=devicesCache.filter(d=>d.activo!==false).reduce((n,d)=>n+['09','21'].filter(h=>slots.has(d.id+'|'+day+'/'+h)).length,0);
    document.getElementById('temperatureDay').textContent=done+' / '+(total*2);
    document.getElementById('tempBar').value=total?done/(total*2):0;
    document.getElementById('pendingCountChip').textContent = pendingCount;
    document.getElementById('checkedCountChip').textContent = checkedCount;
  }

  function renderRecordFormSelectors() {
    fillDeviceMenu(view('recordDeviceSelect'), devicesCache, true);
    fillDeviceMenu(view('historyFilterDevice'), devicesCache);
    updateSelectedDeviceRangeBanner();
  }

  function getSelectedRecordDevice() {
    const id = document.getElementById('recordDeviceSelect').value;
    return devicesCache.find(d => d.id === id) || null;
  }

  function getEntryRangeDevice() {
    const dev = getSelectedRecordDevice();
    const original = recordsById.get(correctionTargetId);
    return dev && original ? {...dev, ...RecordCore.recordRange(original, dev), tipo: original.equipoTipo || dev.tipo} : dev;
  }

  function updateSelectedDeviceRangeBanner() {
    const dev = getEntryRangeDevice();
    document.getElementById('selectedDeviceRangeInfo').textContent = dev
      ? `${DEVICE_TYPES[dev.tipo] || dev.tipo} · Rango permitido: de ${dev.minTemp} °C a ${dev.maxTemp} °C`
      : 'No hay equipos configurados.';
    validateLiveTemperatureInput();
  }

  function validateLiveTemperatureInput() {
    const dev = getEntryRangeDevice();
    const rawVal = document.getElementById('recordTempInput').value;
    const container = document.getElementById('tempInputContainer');
    const banner = document.getElementById('tempWarningBanner');
    const notes = document.getElementById('recordNotesInput');
    const temp = RecordCore.parseTemperature(rawVal);
    const out = document.getElementById('recordEntryMode').value !== 'omitted' && dev && Number.isFinite(temp) && isTempOutOfRange(dev, temp);
    notes.required = false;
    notes.setAttribute('aria-required', 'false');
    document.getElementById('recordNotesLabel').textContent = 'Observaciones / Acción correctiva (opcional)';
    if (!dev || !Number.isFinite(temp)) {
      container.classList.remove('is-out-of-range');
      banner.classList.add('hidden');
      return;
    }
    if (out) {
      container.classList.add('is-out-of-range');
      banner.classList.remove('hidden');
      document.getElementById('tempWarningText').textContent =
        `Valor: ${temp}°C (Límite de ${dev.nombre}: ${dev.minTemp}°C a ${dev.maxTemp}°C). Se guardará el valor real. La acción correctiva es opcional y puede añadirse después desde Historial.`;
    } else {
      container.classList.remove('is-out-of-range');
      banner.classList.add('hidden');
    }
  }

  function resetHistoryPage() {
    temperaturePage = 0;
    renderHistoryView();
  }

  function renderHistoryView() {
    historyNeedsRender = false;
    const devFilter = document.getElementById('historyFilterDevice').value;
    const dateFilter = document.getElementById('historyFilterDate').value;
    const listEl = document.getElementById('historyRecordsList');
    const byId = new Map(devicesCache.map(d => [d.id, d]));
    const byName = new Map(devicesCache.map(d => [d.nombre, d]));
    const deviceFor = rec => byId.get(rec.equipoId) || byName.get(rec.equipoNombre);
    const filtered = effectiveRecords.filter(rec => {
      if (devFilter && devFilter !== 'ALL' && rec.equipoId !== devFilter) return false;
      if (dateFilter && rec.fecha !== dateFilter) return false;
      return !showOnlyAlertsHistory || RecordCore.isRecordOutOfRange(rec, deviceFor(rec));
    });

    const pages = Math.ceil(filtered.length / historyPageSize);
    temperaturePage = Math.max(0, Math.min(temperaturePage, pages - 1));
    const first = temperaturePage * historyPageSize;
    document.getElementById('historyResultsCount').textContent = filtered.length && pages > 1
      ? `${first + 1}–${Math.min(first + historyPageSize, filtered.length)} de ${filtered.length} registros`
      : `${filtered.length} registros encontrados`;
    document.getElementById('historyPager').classList.toggle('hidden', pages < 2);
    document.getElementById('historyPage').textContent = `${temperaturePage + 1} / ${pages}`;
    document.getElementById('historyPrevious').disabled = temperaturePage === 0;
    document.getElementById('historyNext').disabled = temperaturePage >= pages - 1;
    listEl.textContent = '';
    if (!filtered.length) {
      listEl.innerHTML = `<div class="empty-placeholder">No hay registros para los filtros seleccionados.</div>`;
      return;
    }

    const fragment = document.createDocumentFragment();
    filtered.slice(first, first + historyPageSize).forEach(rec => {
      const devObj = deviceFor(rec);
      const out = RecordCore.isRecordOutOfRange(rec, devObj);
      const devName = devObj ? devObj.nombre : (rec.equipoNombre || 'Equipo');
      const card = document.createElement('div');
      card.className = 'history-card' + (out ? ' history-alert' : '');
      card.innerHTML = `
        ${rec.foto ? `<img loading="lazy" decoding="async" class="history-thumb" alt="Foto" />` : `<div class="history-thumb-placeholder">🌡️</div>`}
        <div class="history-body">
          <div class="history-top-row">
            <span class="history-device-name">${escapeHtml(devName)}</span>
            <span class="temp-display-badge ${out ? 'temp-alert' : 'temp-ok'}">${RecordCore.isMeasurement(rec) ? Number(rec.temperatura).toFixed(1) + ' °C' : '—'}</span>
          </div>
          <div class="history-meta">📅 ${formatDisplayDate(rec.fecha)} • 🕒 ${RecordCore.isMeasurement(rec) ? formatTime(rec.timestamp) : 'Sin medición'} ${rec.responsable ? '• 👤 ' + escapeHtml(rec.responsable) : ''}</div>
          ${out ? '<div style="color:#ba1a1a;font-size:12px;font-weight:700;margin-top:4px;">⚠️ TEMPERATURA FUERA DE RANGO</div>' : ''}
          ${rec.observaciones ? `<div class="history-notes">📝 ${escapeHtml(rec.observaciones)}</div>` : ''}

        </div>
      `;
      const imgEl = card.querySelector('.history-thumb');
      if (imgEl) {
        imgEl.src = rec.foto;
        imgEl.addEventListener('click', () => {
          document.getElementById('photoViewerImg').src = rec.foto;
          document.getElementById('photoViewerCaption').textContent = `${devName} (${Number(rec.temperatura).toFixed(1)}°C)`;
          document.getElementById('photoViewerModal').classList.remove('hidden');
        });
      }
      if (RecordCore.isMeasurement(rec)) {
        const modify = document.createElement('button');
        modify.className = 'm3-btn m3-btn-tonal m3-btn-sm';
        modify.type = 'button'; modify.textContent = '✏️ Corregir';
        modify.addEventListener('click', () => startCorrection(rec.id));
        card.querySelector('.history-body').appendChild(modify);
        const action = document.createElement('button');
        action.className = 'm3-btn m3-btn-tonal m3-btn-sm';
        action.type = 'button'; action.textContent = 'Añadir acción correctiva';
        action.dataset.addAction = rec.id;
        action.addEventListener('click', () => {
          actionTargetId = rec.id;
          document.getElementById('actionForm').reset();
          document.getElementById('actionDetails').textContent = `${devName}: ${rec.temperatura} °C · ${formatDisplayDate(rec.fecha)} ${formatTime(rec.timestamp)}. La medición original se conserva.`;
          document.getElementById('actionModal').classList.remove('hidden');
        });
        card.querySelector('.history-body').appendChild(action);
        const audit = document.createElement('details');
        const summary = document.createElement('summary'); summary.textContent = 'Historial de auditoría';
        audit.appendChild(summary);
        audit.addEventListener('toggle', () => {
          if (!audit.open || audit.childElementCount > 1) return;
          const visited = new Set();
          let entry = rec;
          while (entry && !visited.has(entry.id)) {
            visited.add(entry.id);
            const line = document.createElement('p');
            const recorded = new Date(entry.recordedAt || entry.timestamp);
            const time = Number.isFinite(recorded.getTime()) ? auditFormatter.format(recorded) : '';
            line.textContent = `${time} · ${entry.actionRecordedBy || entry.responsable || 'Sin responsable'} · ${entry.temperatura} °C · ${entry.motivoCorreccion || 'Registro original'} · ${entry.observaciones || 'Sin acción correctiva'}`;
            audit.appendChild(line);
            entry = recordsById.get(entry.supersedesId);
          }
        });
        card.querySelector('.history-body').appendChild(audit);
      }
      fragment.appendChild(card);
    });
    listEl.appendChild(fragment);
  }

  // Keep the number of live cards small without truncating the inventory.
  const devicePageSize = 40;
  function devicePages(container, items, empty, makeRow, focusIndex = 0) {
    function show(first) {
      const fragment = document.createDocumentFragment();
      const end = Math.min(first + devicePageSize, items.length);
      for (let i = first; i < end; i++) fragment.appendChild(makeRow(items[i]));
      if (!items.length) {
        const message = document.createElement('div');
        message.className = 'empty-placeholder';
        message.textContent = empty;
        fragment.appendChild(message);
      } else if (items.length > devicePageSize) {
        const pager = document.createElement('div');
        pager.className = 'history-pager';
        const button = (label, offset) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'm3-btn m3-btn-outline m3-btn-sm';
          btn.textContent = label;
          btn.disabled = offset < 0 || offset >= items.length;
          btn.onclick = () => {
            show(offset);
            container.scrollIntoView({block:'start'});
          };
          return btn;
        };
        pager.append(button('Anterior', first - devicePageSize),
          (first + 1) + '–' + end + ' de ' + items.length, button('Siguiente', end));
        fragment.appendChild(pager);
      }
      container.replaceChildren(fragment);
    }
    show(Math.floor(Math.max(0, focusIndex) / devicePageSize) * devicePageSize);
  }

  function renderManageDevicesView(savedId) {
    const container = document.getElementById('manageDevicesList');
    const search = view('deviceSearch');
    search.classList.toggle('hidden', devicesCache.length <= devicePageSize && !search.value);
    const query = search.value.trim().toLocaleLowerCase('es');
    const matches = query ? devicesCache.filter(d =>
      (d.nombre + ' ' + d.ubicacion).toLocaleLowerCase('es').includes(query)) : devicesCache;
    view('deviceCount').textContent = (query ? matches.length + ' de ' : '') +
      devicesCache.length + (devicesCache.length === 1 ? ' equipo' : ' equipos');
    devicePages(container, matches, query ? 'No hay coincidencias.' : 'Añade el primer equipo.', dev => {
      const row = document.createElement('div');
      row.className = 'manage-device-item';
      row.innerHTML = `
        <div class="device-info-col">
          <div class="device-title-line"><span>${dev.minTemp < 0 ? '❄️' : '🧊'}</span><span>${escapeHtml(dev.nombre)}</span></div>
          <div class="device-meta-line">${escapeHtml(DEVICE_TYPES[dev.tipo] || dev.tipo)} · Rango: <strong>${dev.minTemp}°C a ${dev.maxTemp}°C</strong> ${dev.activo === false ? '• INACTIVO' : ''} ${dev.ubicacion ? '• ' + escapeHtml(dev.ubicacion) : ''}</div>
        </div>
        <div class="manage-actions">
          <button type="button" class="m3-btn m3-btn-tonal m3-btn-sm" data-edit>✏️</button>
          <button type="button" class="m3-btn m3-btn-danger-outline m3-btn-sm" data-del>🗑️</button>
        </div>
      `;
      row.querySelector('[data-edit]').addEventListener('click', () => openDeviceModal(dev));
      row.querySelector('[data-del]').addEventListener('click', async () => {
        if (recordsCache.some(r => r.equipoId === dev.id)) return showSnackbar('No se puede eliminar un equipo con historial. Desactívalo en Editar.');
        if (confirm(`¿Eliminar "${dev.nombre}"?`)) {
          await dbDelete(STORE_DEVICES, dev.id);
          await loadDevices();
          renderAll();
          showSnackbar('Equipo eliminado');
        }
      });
      return row;
    }, savedId ? matches.findIndex(d => d.id === savedId) : 0);
  }

  function switchView(targetId) {
    document.querySelectorAll('.view-section').forEach(s => s.classList.toggle('active', s.id === targetId));
    document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.target === targetId));
    if (targetId === 'view-history' && historyNeedsRender) renderHistoryView();
    window.scrollTo({top:0, behavior:'instant'});
  }

  function openRecordForDevice(deviceId) {
    resetEntryMode();
    switchView('view-record');
    if (deviceId) {
      document.getElementById('recordDeviceSelect').value = deviceId;
      updateSelectedDeviceRangeBanner();
    }
  }

  function openDeviceModal(device = null) {
    view('m3Snackbar').classList.add('hidden');
    document.getElementById('deviceModalTitle').textContent = device ? 'Editar Equipo' : 'Añadir Equipo';
    document.getElementById('deviceIdInput').value = device ? device.id : '';
    document.getElementById('deviceNameInput').value = device ? device.nombre : '';
    const types = document.getElementById('deviceTypeSelect');
    if (device && device.tipo && !Array.from(types.options).some(o => o.value === device.tipo)) {
      const option = document.createElement('option');
      option.value = device.tipo; option.textContent = device.tipo; types.appendChild(option);
    }
    types.value = device ? (device.tipo || 'PERSONALIZADO') : 'REFRIGERACION';
    document.getElementById('deviceMinTempInput').value = device ? device.minTemp : '';
    document.getElementById('deviceMaxTempInput').value = device ? device.maxTemp : '';
    document.getElementById('deviceLocationInput').value = device ? (device.ubicacion || '') : '';
    document.getElementById('deviceOrderInput').value = device && device.orden != null ? device.orden : '';
    document.getElementById('deviceActiveInput').checked = !device || device.activo !== false;
    document.getElementById('deviceModal').classList.remove('hidden');
    document.querySelector('#deviceModal .m3-modal-sheet').scrollTop = 0;
  }

  // Motor ZIP nativo JS
  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(u8) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ u8[i]) & 0xFF];
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function zipWriter() {
    const enc = new TextEncoder(), centralParts = [];
    let offset = 0;
    function add(f) {
      const nameB = enc.encode(f.name);
      const dataB = f.data instanceof Uint8Array ? f.data : enc.encode(String(f.data));
      const crc = crc32(dataB), size = dataB.length;
      const lh = new Uint8Array(30 + nameB.length), lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true); lv.setUint32(22, size, true); lv.setUint16(26, nameB.length, true);
      lh.set(nameB, 30);
      if (offset + lh.length + size > 0xffffffff || centralParts.length >= 65534)
        throw new Error('El ZIP supera el tamaño permitido. Reduce el intervalo.');

      const ch = new Uint8Array(46 + nameB.length), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, size, true); cv.setUint32(24, size, true);
      cv.setUint16(28, nameB.length, true); cv.setUint32(42, offset, true);
      ch.set(nameB, 46);
      centralParts.push(ch);
      offset += lh.length + size;
      return [lh, dataB];
    }
    function finish() {
      const cSize = centralParts.reduce((a, p) => a + p.length, 0);
      if (offset + cSize + 22 > 0xffffffff) throw new Error('El ZIP supera el tamaño permitido.');
      const eocd = new Uint8Array(22), ev = new DataView(eocd.buffer);
      ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, centralParts.length, true);
      ev.setUint16(10, centralParts.length, true); ev.setUint32(12, cSize, true); ev.setUint32(16, offset, true);
      return [...centralParts, eocd];
    }
    return {add, finish};
  }

  function createStoredZip(files) {
    const archive = zipWriter();
    return new Blob([...files.flatMap(archive.add), ...archive.finish()], {type:'application/zip'});
  }

  async function extractStoredZip(buf) {
    const bytes = new Uint8Array(buf), view = new DataView(buf), dec = new TextDecoder();
    const out = new Map(); let pos = 0, entries = 0;
    while (pos + 4 <= bytes.length && view.getUint32(pos, true) === 0x04034b50) {
      if (++entries > 45000 || pos + 30 > bytes.length) throw new Error('ZIP demasiado grande o incompleto');
      const flags = view.getUint16(pos + 6, true), method = view.getUint16(pos + 8, true);
      const crc = view.getUint32(pos + 14, true), size = view.getUint32(pos + 18, true);
      const nLen = view.getUint16(pos + 26, true), extra = view.getUint16(pos + 28, true);
      const begin = pos + 30, start = begin + nLen + extra, end = start + size;
      if (method !== 0 || (flags & 0x08)) throw new Error('ZIP no compatible: solo copias sin compresión de esta App');
      if (end > bytes.length || start < begin) throw new Error('ZIP truncado');
      const name = dec.decode(bytes.subarray(begin, begin + nLen));
      if (!name || name.includes('..') || name.startsWith('/') || out.has(name)) throw new Error('Nombre ZIP no válido o duplicado');
      const part = bytes.slice(start, end);
      if (crc32(part) !== crc) throw new Error('ZIP dañado: integridad incorrecta para ' + name);
      out.set(name, part); pos = end;
    }
    if (!out.size || pos + 4 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) throw new Error('ZIP inválido o incompleto');
    return out;
  }

  let nativeBusy = false;
  async function nativeExport(source, name, mode = 'save') {
    const bridge = window.AndroidBridge;
    if (!bridge || typeof bridge.begin !== 'function' || typeof bridge.append !== 'function' || typeof bridge.finish !== 'function') throw new Error('Interfaz de Android no disponible');
    if (nativeBusy) throw new Error('Hay otra exportación en curso.');
    nativeBusy = true;
    try {
      bridge.begin(name);
      const step = 64 * 1024;
      for await (const blob of (source instanceof Blob ? [source] : source)) {
        for (let i = 0; i < blob.size; i += step) {
          const bytes = new Uint8Array(await blob.slice(i, i + step).arrayBuffer());
          let binary = '';
          for (let j = 0; j < bytes.length; j += 8192)
            binary += String.fromCharCode(...bytes.subarray(j, j + 8192));
          bridge.append(btoa(binary));
        }
      }
      bridge.finish(mode);
    } catch (err) { bridge.cancel(); throw err; }
    finally { nativeBusy = false; }
  }

  // El formato SHANFOODSGROUP_M3 v2 y todos los datos y fotos se mantienen sin cambios.
  function backupData() {
    return {format: 'SHANFOODSGROUP_M3', version: 2, exportedAt: new Date().toISOString(),
      settings: {companyName}, equipos: devicesCache, registros: recordsCache, limpieza: window.RTCleaning ? window.RTCleaning.snapshot() : undefined};
  }
  async function exportBackupJson() {
    try {
      if (window.RTCleaning) await window.RTCleaning.refresh();
      const json = JSON.stringify(await shops.backup(backupData()));
      await saveFile(new Blob([json], {type:'application/json'}), `Temperaturas_BETA_Backup_${getTodayISO()}.json`);
      showSnackbar('Copia técnica JSON guardada. No es el informe para entregar.');
    } catch(e) { showSnackbar('Error al guardar JSON: ' + e.message); }
  }
  async function exportBackupZip(mode = 'save') {
    const statusEl = document.getElementById('backupStatusText');
    const btn = document.getElementById(mode === 'share' ? 'btnShareZip' : 'btnExportZip');
    btn.disabled = true;
    try {
      if (window.RTCleaning) await window.RTCleaning.refresh();
      const payload = JSON.stringify(await shops.backup(backupData()));
      const zipBlob = createStoredZip([
        { name: 'backup_datos.json', data: payload },
        { name: 'informe_temperaturas.csv', data: RecordCore.csv(RecordCore.exportRows(recordsCache,devicesCache)) }
      ]);
      const fileName = `Temperaturas_BETA_Backup_${getTodayISO()}.zip`;
      if (window.AndroidBridge) {
        await nativeExport(zipBlob, fileName, mode);
        statusEl.textContent = mode === 'share' ? 'Selecciona Drive u otra aplicación y comprueba que se ha subido.' :
          'Selecciona dónde guardar el archivo ZIP; verifica que esté en Archivos o Drive.';
      } else if (mode === 'share' && navigator.canShare && navigator.canShare({files:[new File([zipBlob],fileName,{type:'application/zip'})]})) {
        await navigator.share({files:[new File([zipBlob],fileName,{type:'application/zip'})]});
        statusEl.textContent = 'Copia compartida. Comprueba que se ha guardado.';
      } else {
        const href = URL.createObjectURL(zipBlob), a = document.createElement('a');
        a.href = href; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(href), 60000);
        statusEl.textContent = `Descarga solicitada: ${fileName}. Comprueba el archivo.`;
      }
    } catch (e) { statusEl.textContent = '❌ Error al exportar: ' + e.message; }
    finally { btn.disabled = false; }
  }

  function assertBackupShape(data) {
    if (!data || typeof data !== 'object') throw new Error('El contenido JSON no es válido');
    const ds = data.equipos || data.devices, rs = data.registros || data.records;
    if (!Array.isArray(ds) || !Array.isArray(rs) || rs.length > 40000) throw new Error('Datos incompletos o límites de seguridad excedidos');
    for (const d of ds) if (!d || !d.id || !(d.nombre || d.name) || !Number.isFinite(Number(d.minTemp ?? d.min)) ||
      !Number.isFinite(Number(d.maxTemp ?? d.max))) throw new Error('Equipo inválido en copia');
    for (const r of rs) if (!r || !r.id || (r.registroTipo !== 'omitted' && !Number.isFinite(Number(r.temperatura ?? r.temp))) || !(r.equipoId || r.deviceId))
      throw new Error('Registro inválido en copia');
    // Optional metadata keeps v2 backups readable by previous versions. Empty
    // names from an unconfigured app, and old backups, preserve the local name.
    let restoredCompany;
    if (data.settings && Object.prototype.hasOwnProperty.call(data.settings, 'companyName')) {
      if (data.settings.companyName !== '') restoredCompany = validateCompanyName(data.settings.companyName);
    }
    const cleaning = window.RTCleaning ? window.RTCleaning.validateBackup(data.limpieza) : {plans:[],events:[]};
    return {ds, rs, restoredCompany, cleaning};
  }

  async function importBackupFile(file) {
    const statusEl = document.getElementById('backupStatusText');
    try {
      if (file.size > 600 * 1024 * 1024) throw new Error('Archivo demasiado grande (máximo 600 MB).');
      const isJson = /\.json$/i.test(file.name);
      const files = isJson ? null : await extractStoredZip(await file.arrayBuffer());
      let records, devices, restoredCompany, cleaning;
      const payload=isJson?JSON.parse(await file.text()):files.has('backup_datos.json')?JSON.parse(new TextDecoder().decode(files.get('backup_datos.json'))):null;
      if(payload?.tiendasBeta && shops){
        if(!await shops.restore(payload,assertBackupShape))return;
        scopeStore(); await loadAllData(); await window.RTCleaning.refresh(); renderAll();
        statusEl.textContent='✅ Importación completada. Tiendas y registros existentes conservados.';
        return;
      }
      if (isJson) {
        ({ds: devices, rs: records, restoredCompany, cleaning} = assertBackupShape(payload));
      } else if (files.has('backup_datos.json')) {
        ({ds: devices, rs: records, restoredCompany, cleaning} = assertBackupShape(payload));
      } else if (files.has('registro.json')) {
        const manifest = JSON.parse(new TextDecoder().decode(files.get('registro.json')));
        ({ds: devices, rs: records, restoredCompany, cleaning} = assertBackupShape(manifest));
        records = await Promise.all(records.map(async row => {
          const photoBytes = files.get(`fotos/${row.id}.jpg`);
          if (!photoBytes) throw new Error('Foto ausente para el registro ' + row.id);
          const binary = new Blob([photoBytes], {type:'image/jpeg'});
          return {...row, foto: await blobAsDataUrl(binary)};
        }));
      } else throw new Error('Falta backup_datos.json o registro.json en la copia ZIP');
      const target = shops ? {...storeStamp(),storeSnapshot:{...shops.profile(),company:restoredCompany||companyName}} : {};
      if(shops) {
        if(companyName)restoredCompany=undefined; // Keep existing company and sibling branches unchanged.
        devices=devices.map(d=>({...d,storeId:target.storeId}));
        records=records.map(r=>({...r,...target}));
        cleaning.plans=cleaning.plans.map(r=>({...r,...target}));
        cleaning.events=cleaning.events.map(r=>({...r,...target}));
      }
      const newDevices = new Map(); const newRecords = new Map();
      for (const d of devices) { const n = normalizeDevice(d); if (newDevices.has(n.id)) throw new Error('Equipo duplicado en ZIP'); newDevices.set(n.id, n); }
      for (const r of records) { const n = normalizeRecord(r); if (newRecords.has(n.id)) throw new Error('Registro duplicado en ZIP'); newRecords.set(n.id, n); }
      const existingDevices = new Set((await dbGetAll(STORE_DEVICES)).map(d => String(d.id)));
      const existingRecords = await existingRecordIds();
      const newDs = [...newDevices.values()].filter(d => !existingDevices.has(d.id));
      const newRs = [...newRecords.values()].filter(r => !existingRecords.has(r.id));
      const cleaningAdds = [];
      if (window.RTCleaning) {
        for (const [i, rows] of [cleaning.plans, cleaning.events].entries()) {
          const existing = new Set((await dbGetAll(CLEANING_STORES[i])).map(r=>r.id));
          cleaningAdds.push(...rows.filter(r=>!existing.has(r.id)).map(row=>({store:CLEANING_STORES[i], row})));
        }
      }
      const companyNotice = (cleaningAdds.length ? `\nSe añadirán ${cleaningAdds.length} elementos de limpieza.` : '') + (restoredCompany === undefined ? '\nSe conservará el nombre de empresa actual.' :
        `\nNombre de la empresa: «${restoredCompany}» (sustituirá al actual).`);
      if (!confirm(`${shops?'Tienda de destino: '+shops.title(shops.selected())+'\n':''}Se añadirán ${newDs.length} equipos y ${newRs.length} registros NUEVOS. Los datos existentes NO se borrarán ni sobrescribirán.${companyNotice} ¿Continuar?`)) return;
      if (newDs.length || newRs.length || cleaningAdds.length) await new Promise((resolve,reject) => {
        const tx = dbInstance.transaction([STORE_DEVICES,STORE_RECORDS, ...(cleaningAdds.length ? CLEANING_STORES : [])], 'readwrite');
        for (const d of newDs) tx.objectStore(STORE_DEVICES).put(d);
        for (const r of newRs) tx.objectStore(STORE_RECORDS).put(r);
        for (const item of cleaningAdds) tx.objectStore(item.store).add(item.row);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('Error de importación'));
        tx.onabort = () => reject(tx.error || new Error('Restauración interrumpida'));
      });
      if (window.RTCleaning) await window.RTCleaning.refresh();
      if (restoredCompany !== undefined) {
        if(shops)await shops.rename(restoredCompany);
        saveCompanyName(restoredCompany);
      }
      await loadAllData(); renderAll();
      statusEl.textContent = `✅ Importación completada: ${newDs.length} equipos, ${newRs.length} registros nuevos; existentes conservados.`;
      showSnackbar('Copia importada; registros existentes conservados.');
    } catch (e) { statusEl.textContent = '❌ Error al importar: ' + e.message; }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    window.RTUpdates.init();
    bindOutput();
    document.getElementById('btnCancelAction').addEventListener('click', () => document.getElementById('actionModal').classList.add('hidden'));
    let savingAction = false;
    document.getElementById('actionForm').addEventListener('submit', async e => {
      e.preventDefault();
      if (savingAction) return;
      const base = recordsById.get(actionTargetId);
      const notes = document.getElementById('actionNotes').value.trim();
      const author = document.getElementById('actionAuthor').value.trim();
      if (!base || !notes || !author) return showSnackbar('Indica la acción y quién la añadió.');
      if (!effectiveRecords.some(r => r.id === base.id)) return showSnackbar('El registro cambió. Vuelve a abrirlo desde Historial.');
      savingAction = true;
      document.getElementById('btnSaveAction').disabled = true;
      try {
        const now = Date.now();
        await dbAddRecord({...base, id:'rec-'+now+'-'+Math.random().toString(36).slice(2,8),
          registroTipo:'correction', supersedesId:base.id, recordedAt:now,
          motivoCorreccion:'Ampliación de acción correctiva', actionRecordedBy:author,
          observaciones:[base.observaciones, notes].filter(Boolean).join('\n')});
        renderAll();
        document.getElementById('actionModal').classList.add('hidden');
        showSnackbar('Acción añadida. Medición e historial conservados.');
      } catch (error) { showSnackbar('No se pudo guardar: ' + error.message); }
      finally { savingAction = false; document.getElementById('btnSaveAction').disabled = false; }
    });
    renderCompanyName();
    for(const b of document.querySelectorAll('[data-home]')) b.onclick=()=>switchView('view-'+b.dataset.home);
    document.querySelectorAll('.nav-item').forEach(button => {
      button.addEventListener('click', () => {
        if (button.dataset.target === 'view-cleaning') window.RTCleaning.open();
        else switchView(button.dataset.target);
      });
    });
    document.getElementById('recordDeviceSelect').addEventListener('change', updateSelectedDeviceRangeBanner);
    document.getElementById('recordEntryMode').addEventListener('change', () => { correctionTargetId=null; document.getElementById('recordDeviceSelect').disabled=false; toggleEntryMode(); });
    document.getElementById('btnExportExcel').addEventListener('click', exportExcelReport);
    document.querySelectorAll('[data-export-preset]').forEach(b => b.addEventListener('click', () => applyExportPreset(b.dataset.exportPreset)));
    applyExportPreset('month');
    document.getElementById('btnExportCSV').addEventListener('click', exportCSVReport);
    document.getElementById('btnExportPDF').addEventListener('click', () => exportPDFReport());
    document.getElementById('btnQuickPDF').addEventListener('click', () => exportPDFReport({deviceId:'ALL', from:getTodayISO(), to:getTodayISO()}));
    const tempInput = document.getElementById('recordTempInput');
    tempInput.addEventListener('input', validateLiveTemperatureInput);
    document.getElementById('btnTempMinus').addEventListener('click', () => { tempInput.value = ((RecordCore.parseTemperature(tempInput.value) || 0) - 0.5).toFixed(1); validateLiveTemperatureInput(); });
    document.getElementById('btnTempPlus').addEventListener('click', () => { tempInput.value = ((RecordCore.parseTemperature(tempInput.value) || 0) + 0.5).toFixed(1); validateLiveTemperatureInput(); });
    document.getElementById('btnToggleSign').addEventListener('click', () => {
      if (!tempInput.value) { tempInput.value = '-'; return; }
      const v = RecordCore.parseTemperature(tempInput.value);
      if (!isNaN(v)) { tempInput.value = (-v).toFixed(1); validateLiveTemperatureInput(); }
    });

    const photoInput = document.getElementById('recordPhotoInput');
    document.getElementById('photoEmptyState').addEventListener('click', () => photoInput.click());
    document.getElementById('btnRetakePhoto').addEventListener('click', () => photoInput.click());
    document.getElementById('btnRemovePhoto').addEventListener('click', () => {
      currentCompressedPhoto = null; photoInput.value = '';
      document.getElementById('photoPreviewState').classList.add('hidden');
      document.getElementById('photoEmptyState').classList.remove('hidden');
    });
    photoInput.addEventListener('change', async e => {
      if (!e.target.files || !e.target.files[0]) return;
      try { currentCompressedPhoto = await compressImageFile(e.target.files[0], 1024, 0.72); }
      catch (err) { currentCompressedPhoto = null; showSnackbar('No se puede leer la foto: ' + err.message); return; }
      document.getElementById('recordPhotoPreview').src = currentCompressedPhoto;
      document.getElementById('photoEmptyState').classList.add('hidden');
      document.getElementById('photoPreviewState').classList.remove('hidden');
    });

    document.getElementById('recordForm').addEventListener('submit', async e => {
      e.preventDefault();
      if (savingRecord) return;
      savingRecord = true;
      document.getElementById('btnSaveRecord').disabled = true;
      try {
        const mode=document.getElementById('recordEntryMode').value;
        const dev=getSelectedRecordDevice();
        if(!dev) return showSnackbar('Selecciona un equipo');
        const employee=document.getElementById('recordEmployeeInput').value.trim();
        if(!employee) return showSnackbar('Indica quién realizó la medición o anotación.');
        const now=Date.now();let measuredAt=now,base=null,reason='';
        if(mode==='omitted') {
          const date=document.getElementById('omittedDate').value;
          const hour=document.getElementById('omittedSlot').value;
          reason=document.getElementById('omittedReason').value.trim();
          if(!date||!['09','21'].includes(hour)||!reason) return showSnackbar('Indica fecha, turno y motivo del control no realizado.');
          const scheduled=new Date(date+'T'+hour+':00:00').getTime();
          if(!Number.isFinite(scheduled)||scheduled>now) return showSnackbar('No se puede registrar un control futuro.');
          const key=RecordCore.slotKey(scheduled);
          if(RecordCore.slotSatisfied(recordsCache,dev.id,key)) return showSnackbar('Ya existe una medición para ese turno.');
          if(recordsCache.some(r=>r.registroTipo==='omitted'&&r.equipoId===dev.id&&r.slotProgramado===key))return showSnackbar('Este turno ya está declarado como no realizado.');
          await dbAddRecord({id:'omit-'+now+'-'+Math.random().toString(36).slice(2,8),equipoId:dev.id,equipoNombre:dev.nombre,temperatura:null,
            fecha:date,timestamp:scheduled,recordedAt:now,foto:null,responsable:document.getElementById('recordEmployeeInput').value.trim(),observaciones:reason,
            registroTipo:'omitted',slotProgramado:key,fueraDeRango:false});
        } else {
          const tempVal=RecordCore.parseTemperature(tempInput.value);
          if(!Number.isFinite(tempVal)) return showSnackbar('Introduce una temperatura válida (ej. −21,7 o +65.5).');
          if(mode==='late') {
            measuredAt=new Date(document.getElementById('priorMeasureAt').value).getTime();
            reason=document.getElementById('priorReason').value.trim();
            if(!Number.isFinite(measuredAt)||measuredAt>now||measuredAt<now-366*86400000||!reason)
              return showSnackbar('Indica la hora real de medición (máx. 1 año) y motivo del registro posterior.');
          } else if(mode==='correction') {
            base=recordsById.get(correctionTargetId);
            reason=document.getElementById('correctionReason').value.trim();
            if(!base||!RecordCore.isMeasurement(base)||!reason)return showSnackbar('Selecciona el registro y explica la corrección.');
            measuredAt=base.timestamp;
          }
          if(!currentCompressedPhoto && !(base && base.foto)) return showSnackbar('Añade una foto del termómetro antes de guardar.');
          const range = base ? RecordCore.recordRange(base, dev) : dev;
          const out=isTempOutOfRange(range,tempVal);
          const notes=document.getElementById('recordNotesInput').value.trim();
          const record={id:'rec-'+now+'-'+Math.random().toString(36).slice(2,8),equipoId:dev.id,equipoNombre:dev.nombre,temperatura:tempVal,
            fecha:RecordCore.dateISO(measuredAt),timestamp:measuredAt,recordedAt:now,
            foto:currentCompressedPhoto||(base&&base.foto)||null,
            fotoCapturadaEn:currentCompressedPhoto?now:(base&&base.fotoCapturadaEn)||null,
            responsable:employee,observaciones:notes,fueraDeRango:out,
            minTemp:range.minTemp,maxTemp:range.maxTemp,equipoTipo:base ? (base.equipoTipo || dev.tipo) : dev.tipo,
            registroTipo:mode, motivoRegistro:mode==='late'?reason:'', motivoCorreccion:mode==='correction'?reason:'',
            supersedesId:mode==='correction'?base.id:null};
          await dbAddRecord(record);
        }
        tempInput.value='';document.getElementById('recordNotesInput').value='';
        document.getElementById('priorReason').value='';document.getElementById('omittedReason').value='';
        document.getElementById('recordEmployeeInput').value='';
        currentCompressedPhoto=null;photoInput.value='';
        document.getElementById('photoPreviewState').classList.add('hidden');
        document.getElementById('photoEmptyState').classList.remove('hidden');
        resetEntryMode();renderAll();showSnackbar('Registro guardado sin borrar el historial');switchView('view-home');
      } catch (error) { showSnackbar('No se pudo guardar: ' + error.message); }
      finally { savingRecord = false; document.getElementById('btnSaveRecord').disabled = false; }
    });

    document.getElementById('historyFilterDevice').addEventListener('change', resetHistoryPage);
    document.getElementById('historyFilterDate').addEventListener('change', resetHistoryPage);
    document.getElementById('btnFilterToday').addEventListener('click', () => { document.getElementById('historyFilterDate').value = getTodayISO(); showOnlyAlertsHistory = false; resetHistoryPage(); });
    document.getElementById('btnFilterAlerts').addEventListener('click', () => { showOnlyAlertsHistory = !showOnlyAlertsHistory; resetHistoryPage(); });
    document.getElementById('btnFilterClear').addEventListener('click', () => { document.getElementById('historyFilterDevice').value = 'ALL'; document.getElementById('historyFilterDate').value = ''; showOnlyAlertsHistory = false; resetHistoryPage(); });

    for (const [id, delta] of [['historyPrevious', -1], ['historyNext', 1]]) {
      document.getElementById(id).addEventListener('click', () => {
        temperaturePage += delta;
        renderHistoryView();
        document.getElementById('historyResultsCount').scrollIntoView({block:'start'});
      });
    }

    view('deviceSearch').addEventListener('input', () => renderManageDevicesView());
    document.getElementById('btnOpenAddDevice').addEventListener('click', () => openDeviceModal(null));
    document.getElementById('btnCloseDeviceModal').addEventListener('click', () => document.getElementById('deviceModal').classList.add('hidden'));
    document.getElementById('btnCancelDeviceModal').addEventListener('click', () => document.getElementById('deviceModal').classList.add('hidden'));
    // Category is descriptive only. It never supplies or changes device limits.
    const saveButton = document.querySelector('#deviceForm button[type=submit]');
    document.getElementById('deviceForm').addEventListener('submit', async e => {
      e.preventDefault();
      if (saveButton.disabled) return;
      const minTemp=RecordCore.parseTemperature(document.getElementById('deviceMinTempInput').value);
      const maxTemp=RecordCore.parseTemperature(document.getElementById('deviceMaxTempInput').value);
      const name=document.getElementById('deviceNameInput').value.trim();
      if(!name || !Number.isFinite(minTemp) || !Number.isFinite(maxTemp) || minTemp > maxTemp)
        return showSnackbar('Indica nombre y límites válidos: mínima menor o igual que máxima.');
      const editingId = view('deviceIdInput').value;
      const previous = devicesCache.find(d => d.id === editingId);
      if (editingId && !previous) return showSnackbar('No se encuentra el equipo. Vuelve a abrir la lista.');
      saveButton.disabled = true;
      try {
        const id = editingId || 'eq-' + Date.now() + '-' + shops.uid();
        await saveDevice({
          ...previous, storeId:shops.selected().id, id,
          nombre: name,
          tipo: document.getElementById('deviceTypeSelect').value,
          minTemp, maxTemp,
          ubicacion: document.getElementById('deviceLocationInput').value.trim(),
          orden: document.getElementById('deviceOrderInput').value.trim() ? Number(document.getElementById('deviceOrderInput').value) : null,
          activo: document.getElementById('deviceActiveInput').checked,
          createdAt: previous?.createdAt || Date.now()
        }, !!editingId);
        await loadDevices();
        view('deviceSearch').value = '';
        renderAll(id);
        document.getElementById('deviceModal').classList.add('hidden');
        showSnackbar('Equipo guardado');
      } catch (error) { showSnackbar('No se pudo guardar el equipo: ' + error.message); }
      finally { saveButton.disabled = false; }
    });

    document.getElementById('btnClosePhotoViewer').addEventListener('click', () => document.getElementById('photoViewerModal').classList.add('hidden'));
    document.getElementById('btnExportJson').addEventListener('click', exportBackupJson);
    document.getElementById('btnExportZip').addEventListener('click', () => exportBackupZip('save'));
    document.getElementById('btnShareZip').addEventListener('click', () => exportBackupZip('share'));
    document.getElementById('importZipInput').addEventListener('change', async e => { if (e.target.files[0]) await importBackupFile(e.target.files[0]); e.target.value = ''; });

    try {
      await initDatabase();
      await shops.init({db:()=>dbInstance,ensure:ensureStores,notify:showSnackbar,validName:validateCompanyName,
        company:name=>{companyName=name;renderCompanyName();},changed:()=>{renderAll();window.RTCleaning.settingsChanged();},updateDevices:refreshExportDevices});
      scopeStore();
      if(shops.selected().primary)await migrateLegacyData();
      await loadAllData();
      if(!localStorage.getItem('rt_monitoring_since_v2')) localStorage.setItem('rt_monitoring_since_v2',String(Date.now()));
      resetEntryMode();
      if (window.RTCleaning) {
        try {
          await window.RTCleaning.attach({get db(){return dbInstance;},get stores(){return [...CLEANING_STORES,reviewStore];},
            showSnackbar, saveFile, getCompany:displayCompanyName, switchView, loadExportTools,compressImageFile,stamp:storeStamp,refreshHome:renderHomeView});
          document.getElementById('navCleaning').disabled = false;
        }
        catch (error) { showSnackbar('No se pudo iniciar Limpieza: ' + error.message); }
      }
    } catch (error) {
      showSnackbar('ERROR AL INICIAR: ' + error.message + '. Los datos antiguos no se han borrado.');
      console.error(error);
      return;
    }
    renderAll();
  });
})();
