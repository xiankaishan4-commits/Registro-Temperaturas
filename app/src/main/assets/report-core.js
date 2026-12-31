(function (root) {
  'use strict';
  const DAY = 86400000;
  function day(iso) {
    // Use UTC for arithmetic on local calendar labels, including DST boundaries.
    const ms = Date.parse(iso + 'T00:00:00Z');
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== iso)
      throw new Error('Fecha de registro no válida: ' + iso);
    return ms / DAY;
  }
  const iso = n => new Date(n * DAY).toISOString().slice(0, 10);
  const display = date => date.split('-').reverse().join('/');

  function plan(rows, filter = {}) {
    if (!rows.length) throw new Error('No hay registros para el informe');
    const ordered = [...rows].sort((a,b) => a.fecha.localeCompare(b.fecha));
    const first = day(filter.from || ordered[0].fecha);
    const last = day(filter.to || ordered[ordered.length - 1].fecha);
    const days = last - first + 1;
    if (days < 1) throw new Error('Intervalo no válido');
    // Keep small reports together. For large ones, share spare days among the
    // first weeks, so even the last part covers at least seven calendar days.
    const count = rows.length <= 180 ? 1 : Math.max(1, Math.floor(days / 7));
    const length = Math.floor(days / count), extra = days % count;
    const groups = new Map();
    for (const row of ordered) {
      const offset = day(row.fecha) - first;
      if (offset < 0 || offset >= days) throw new Error('Registro fuera del intervalo');
      const index = offset < extra * (length + 1)
        ? Math.floor(offset / (length + 1)) : Math.floor((offset - extra) / length);
      if (!groups.has(index)) {
        const start = first + index * length + Math.min(index, extra);
        groups.set(index, {from:iso(start), to:iso(start + length - 1 + (index < extra ? 1 : 0)), rows:[]});
      }
      groups.get(index).rows.push(row);
    }
    const parts = Array.from(groups.values());
    parts.forEach((part, i) => {
      part.number = i + 1;
      part.total = parts.length;
      const number = parts.length > 1 ? 'Parte_' + String(i+1).padStart(3,'0') + '_' : '';
      part.name = 'Informe_Temperaturas_' + number + part.from + '_a_' + part.to + '.pdf';
    });
    return {parts, name:parts.length === 1 ? parts[0].name :
      'Informes_PDF_' + iso(first) + '_a_' + iso(last) + '.zip'};
  }

  // Decode a single photo at a time. Only the print-size JPEG goes into the
  // report. Never write the thumbnail back to the record or backup.
  async function photo(doc, url) {
    if (!/^data:image\/(?:jpeg|png|webp);base64,/i.test(url))
      throw new Error('Formato de fotografía no compatible');
    const image = new Image();
    const canvas = document.createElement('canvas');
    try {
      image.src = url;
      await image.decode();
      const scale = Math.min(1, 504 / image.naturalWidth, 396 / image.naturalHeight);
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const ctx = canvas.getContext('2d', {alpha:false});
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      return await doc.embedJpg(canvas.toDataURL('image/jpeg', 0.84));
    } finally {
      image.removeAttribute('src');
      canvas.width = canvas.height = 0;
    }
  }

  async function render(part, options = {}, progress = () => {}) {
    const {PDFDocument, StandardFonts, rgb} = root.PDFLib;
    const doc = await PDFDocument.create();
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const company = (options.company || '').trim().slice(0,120) || 'Mi empresa';
    const rows = part.rows;
    const photos = rows.filter(r => r.foto).length;
    const period = display(part.from) + ' – ' + display(part.to);
    doc.setTitle('Registro de temperaturas · ' + period);
    doc.setAuthor(company);
    doc.setLanguage('es-ES');
    const navy = rgb(.07,.18,.30), muted = rgb(.28,.36,.44), white = rgb(1,1,1);
    const blue = rgb(.03,.32,.64), red = rgb(.74,.12,.11), light = rgb(.94,.96,.98);
    const clean = s => String(s ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
    let page;
    // Keep Latin text selectable. Let Android's fonts render names outside
    // WinAnsi (e.g. Chinese) as high-resolution labels instead of losing them.
    const labels = new Map();
    async function text(value, x, y, size, width, color=navy, font=regular) {
      const s = clean(value);
      if (!s) return;
      let w;
      try { w = font.widthOfTextAtSize(s, size); }
      catch (_) {
        const key = JSON.stringify([s, size, color, font === bold]);
        if (!labels.has(key)) {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          const style = (font === bold ? 'bold ' : '') + (size*3) + 'px sans-serif';
          ctx.font = style;
          canvas.width = Math.ceil(ctx.measureText(s).width) + 6;
          canvas.height = Math.ceil(size*4.5);
          ctx.font = style;
          ctx.fillStyle = 'rgb(' + [color.red,color.green,color.blue].map(v=>Math.round(v*255)).join(',') + ')';
          ctx.fillText(s, 2, size*3.3);
          labels.set(key, await doc.embedPng(canvas.toDataURL('image/png')));
          canvas.width = canvas.height = 0;
        }
        const label = labels.get(key);
        const ratio = Math.min(1/3, width / label.width);
        page.drawImage(label, {x,y:y-size*.4,width:label.width*ratio,height:label.height*ratio});
        return;
      }
      page.drawText(s, {x,y,font,size:Math.min(size, size*width/Math.max(1,w)),color});
    }
    const pages=[];
    for(const row of rows){
      const site=row.storeSnapshot||options.store;
      const label=site?root.RTMonthly.identity(site):company;
      const key=row.fecha.slice(0,7)+'|'+label;
      const prev=pages[pages.length-1];
      if(!prev||prev.key!==key||prev.count===4)pages.push({key,label,count:1});
      else prev.count++;
    }
    let num=0,cell=0;
    for (let i=0; i<rows.length; ++i) {
      if(!cell){
        page=doc.addPage([842,595]);
        page.drawRectangle({x:0,y:531,width:842,height:64,color:navy});
        await text(pages[num].label,24,572,11,790,white,bold);
        await text('REGISTRO DE TEMPERATURAS',24,545,16,480,white,bold);
        if(part.total>1)await text('Parte '+part.number+' de '+part.total,681,547,11,130,white,bold);
        await text(period,24,509,11,184,navy,bold);
        await text('Equipo: '+(options.equipoNombre||'Todos los equipos'),216,509,10,337,muted);
        await text(rows.length+' controles   /   '+photos+' fotografías',576,509,10,235,muted);
        await text('Responsable / Firma: __________________________________',24,20,9,355,muted);
        await text('Página '+(num+1)+' de '+pages.length,697,20,9,115,muted);
      }
      const row=rows[i],top=492-Math.floor(cell/2)*227,x=24+(cell%2)*403;
      if(++cell===pages[num].count){cell=0;num++;}
      page.drawRectangle({x,y:top-216,width:391,height:216,color:light});
      await text('N.º '+(i+1)+'   /   '+display(row.fecha)+'   '+(row.hora||'Sin medición'),x+11,top-23,10,361,blue,bold);
      await text(row.equipo||'Equipo sin nombre',x+11,top-50,13,216,navy,bold);
      const measured = row.temperatura !== '' && row.temperatura != null;
      const t = Number(String(row.temperatura).replace(',','.'));
      const alert = measured && ((row.minTemp != null && t < row.minTemp) || (row.maxTemp != null && t > row.maxTemp));
      await text(measured ? row.temperatura + ' °C' + (alert ? '    Fuera de rango' : '') : 'Sin medición',
        x+11,top-77,13,215,alert || !measured ? red : navy,bold);
      await text('Responsable: ' + (row.responsable || '—'),x+11,top-100,10,215);
      const notes = clean(row.observaciones);
      if (notes) {
        const chars = Array.from('Obs.: ' + notes);
        const line = Math.max(41,Math.ceil(chars.length/6));
        for (let n=0; n*line < chars.length; n++)
          await text(chars.slice(n*line,(n+1)*line).join(''),x+11,top-120-n*14,9,216,muted);
      }
      if (row.foto) {
        let picture;
        try { picture = await photo(doc, row.foto); }
        catch (_) { throw new Error('Foto ilegible · ' + row.equipo + ' · ' + display(row.fecha) + ' ' + row.hora); }
        const {width,height} = picture.scaleToFit(145,164);
        page.drawImage(picture,{x:x+307-width/2,y:top-117-height/2,width,height});
      } else {
        await text('Sin fotografía',x+263,top-118,10,106,muted);
      }
      if (i % 8 === 0 || i+1 === rows.length) progress(i+1);
    }
    return doc.save();
  }
  root.RTReports = {plan, render};
})(typeof window !== 'undefined' ? window : globalThis);
