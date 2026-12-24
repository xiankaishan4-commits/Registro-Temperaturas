(function(root){
  'use strict';
  const C=root.RTCleaningCore,P=root.RTPlan;
  const colors={done:'C6EFD9',late:'FFD7A1',missed:'FFC9C6',off:'E4E8EC',open:'FFFFFF'};
  const labels=['Diaria y turnos','Semanal','Quincenal','Mensual','Anual','Otros intervalos'];
  const date=d=>d.split('-').reverse().join('/');
  const instant=ms=>ms?new Date(ms).toLocaleString('es-ES',{hour12:false}):'';
  const clean=s=>String(s??'').replace(/[\x00-\x1f]/g,' ').trim();
  const safe=s=>/^[=+@-]/.test(clean(s))?"'"+clean(s):clean(s);
  function identity(s){
    return [s.company||'Mi empresa',s.cif&&'CIF '+s.cif,s.name,s.code&&'Tienda '+s.code,s.address,s.manager&&'Resp. '+s.manager].filter(Boolean).join(' · ');
  }
  function model(data,opt){
    const {plans,events,reviews=[]}=data.limpieza;
    const store=data.store,now=opt.now??Date.now();
    const from=opt.from||plans.reduce((a,p)=>p.effectiveFrom<a?p.effectiveFrom:a,C.date()),to=opt.to||C.date();
    if(!C.validDate(from)||!C.validDate(to)||from>to)throw Error('Selecciona fechas válidas.');
    const rows=C.rows(plans,events,{from,to},to);
    const months=[];
    for(let d=from;d<=to;){
      const key=d.slice(0,7);
      const last=new Date(Date.UTC(+key.slice(0,4),+key.slice(5,7),0)).toISOString().slice(0,10);
      const end=last<to?last:to;
      const entries=rows.filter(r=>r.date.startsWith(key));
      const checks=reviews.filter(v=>v.date>=d&&v.date<=end).sort((a,b)=>a.date.localeCompare(b.date));
      const byDay=new Map(checks.map(v=>[+v.date.slice(8),v]));
      const lines=new Map();
      for(const row of entries){
        const id=row.planId+'/'+row.slotId;
        const group=row.frequency==='interval'&&row.interval!==15?5:['daily','weekly','interval','monthly','annual'].indexOf(row.frequency);
        if(!lines.has(id))lines.set(id,{group,name:row.area+(row.kind==='daily'?' · '+row.shift:''),cells:Array(31).fill(null)});
        lines.get(id).cells[Number(row.date.slice(8))-1]=row;
      }
      const table=Array.from(lines.values()).sort((a,b)=>a.group-b.group||a.name.localeCompare(b.name,'es'));
      const header=entries.find(r=>r.completedAt&&r.storeSnapshot)?.storeSnapshot||checks[0]?.storeSnapshot||store;
      months.push({key,from:d,to:end,entries,checks,byDay,table,header});
      if(end===to)break;
      d=C.next(last);
    }
    return {from,to,store,now,rows,months,photos:opt.photos};
  }
  async function thumbnail(url){
    if(!/^data:image\/(jpeg|png|webp);base64,/i.test(url))throw Error('Fotografía no válida');
    const img=new Image(),c=document.createElement('canvas');
    try{
      img.src=url;await img.decode();
      const f=Math.min(1,360/img.naturalWidth,270/img.naturalHeight);
      c.width=Math.max(1,Math.round(img.naturalWidth*f));c.height=Math.max(1,Math.round(img.naturalHeight*f));
      const ctx=c.getContext('2d',{alpha:false});
      ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
      return {base64:c.toDataURL('image/jpeg',.8),ratio:c.width/c.height};
    }finally{img.removeAttribute('src');c.width=c.height=0;}
  }
  async function addPhoto(book,sheet,row,col,url){
    const pic=await thumbnail(url),width=Math.min(110,80*pic.ratio),height=width/pic.ratio;
    const id=book.addImage({base64:pic.base64,extension:'jpeg'});
    sheet.addImage(id,{tl:{col:col-1+.04,row:row.number-1+.05},ext:{width,height},editAs:'oneCell'});
    row.height=Math.max(68,row.height||0);
  }
  const metrics=c=>c?((c.done+c.late)+' / '+c.total):'';
  function fill(c,color){c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+color}};}
  function banner(row,color='143859'){
    row.height=23;
    row.eachCell(c=>{fill(c,color);c.font={bold:true,color:{argb:'FFFFFFFF'}};c.alignment={vertical:'middle',horizontal:'center',wrapText:true};});
  }
  async function excel(m){
    const book=new root.ExcelJS.Workbook();
    book.creator=m.store.company||'Mi empresa';
    function sheet(name,widths,heads){
      const s=book.addWorksheet(name,{views:[{state:'frozen',xSplit:1,ySplit:heads?1:4}],
        pageSetup:{orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0}});
      widths.forEach((v,i)=>s.getColumn(i+1).width=v);
      if(heads){banner(s.addRow(heads));s.autoFilter={from:{row:1,column:1},to:{row:1,column:heads.length}};}
      return s;
    }
    const summary=sheet('Resumen mensual',[43,...Array(31).fill(4.6)]);
    const detail=sheet('Registros detallados',[19,13,35,20,20,24,24,38,38,38,62,...(m.photos?[20]:[])],
      ['Fecha prevista','Hora límite','Tarea','Turno / ciclo','Estado','Persona','Realización real','Notas','Incidencia','Acción correctiva','Empresa y tienda',...(m.photos?['Foto']:[])]);
    const issues=sheet('Incidencias',[17,12,34,22,25,48,48,55],['Fecha prevista','Hora','Tarea','Persona','Estado','Incidencia','Acción correctiva','Empresa y tienda']);
    const verify=sheet('Verificación',[17,26,27,19,50,62,24],['Día','Responsable','Verificación real','Controles hechos','Observaciones','Empresa y tienda','Firma']);
    function wide(title,bg){
      const r=summary.addRow([safe(title)]);summary.mergeCells(r.number,1,r.number,32);banner(r,bg);r.height=30;
    }
    function entry(s,values){
      const row=s.addRow(values.map(safe));row.height=43;row.alignment={vertical:'middle',wrapText:true};return row;
    }
    for(const month of m.months){
      wide('REGISTRO DE LIMPIEZA · '+date(month.from)+' – '+date(month.to));
      wide(identity(month.header),'245577');
      const legend=summary.addRow(['Leyenda']);legend.height=25;
      const spans=[[1,1],[2,9],[10,17],[18,25],[26,32]];
      spans.forEach(([a,b],i)=>{
        if(b>a)summary.mergeCells(legend.number,a,legend.number,b);
        const c=legend.getCell(a),state=['done','late','missed','off','open'][i];
        c.value=P.status[state];fill(c,colors[state]);c.alignment={horizontal:'center',vertical:'middle'};
      });
      banner(summary.addRow(['Tarea / día',...Array.from({length:31},(_,i)=>String(i+1))]));
      let last=-1;
      for(const line of month.table){
        if(last!==line.group){wide(labels[line.group],'276284');last=line.group;}
        const r=summary.addRow([safe(line.name)]);r.height=28;r.getCell(1).alignment={wrapText:true,vertical:'middle'};
        line.cells.forEach((item,i)=>{
          const c=r.getCell(i+2),state=P.state(item,m.now);fill(c,colors[state]);
          c.value=item?.completedAt?'✓':state==='missed'?'!':'';
          c.alignment={horizontal:'center',vertical:'middle'};
          if(item)c.note=P.status[state]+' · '+item.plannedTime+' · '+(item.person||'')+' '+instant(item.completedAt);
        });
      }
      const line=summary.addRow(['Verificación']);
      for(const [d,check] of month.byDay){const cell=line.getCell(d+1);cell.value='✓';cell.note=check.person+' · '+instant(check.at);fill(cell,colors.done);}
      summary.addRow(['Responsable / Firma']).addPageBreak();
      for(const r of month.entries){
        const state=P.state(r,m.now),status=P.status[state],store=identity(r.storeSnapshot||month.header);
        const row=entry(detail,[date(r.date),r.plannedTime,r.area,r.kind==='daily'?r.shift:P.labels[r.frequency],status,r.person,instant(r.completedAt),r.notes,r.incident,r.action,store]);
        fill(row.getCell(5),colors[state]);
        if(r.incident||r.action||state==='missed'||state==='late'){
          const issue=entry(issues,[date(r.date),r.plannedTime,r.area,r.person,status,r.incident,r.action,store]);
          fill(issue.getCell(5),colors[state]);
        }
        if(m.photos&&r.photo)await addPhoto(book,detail,row,12,r.photo);
      }
      for(let d=month.from;d<=month.to;d=C.next(d)){
        const v=month.byDay.get(+d.slice(8));
        entry(verify,[date(d),v?.person,instant(v?.at),metrics(v?.counts),v?.notes,identity(v?.storeSnapshot||month.header),'']);
      }
    }
    return new Uint8Array(await book.xlsx.writeBuffer());
  }
  async function pdf(m,fontBytes){
    const {PDFDocument,rgb}=root.PDFLib,doc=await PDFDocument.create();
    doc.registerFontkit(root.fontkit);
    const font=await doc.embedFont(fontBytes||new Uint8Array(await (await fetch('cleaning-vendor/NotoSans-Regular.ttf')).arrayBuffer()),{subset:true});
    doc.setTitle('Registro de limpieza de la tienda');doc.setLanguage('es-ES');
    const ink=rgb(.07,.18,.28),blue=rgb(.10,.31,.48),white=rgb(1,1,1),edge=rgb(.79,.84,.88),soft=rgb(.94,.97,.99);
    const paint=Object.fromEntries(Object.entries(colors).map(([k,v])=>[k,rgb(...v.match(/../g).map(n=>parseInt(n,16)/255))]));
    let page,y;
    function rect(x,y,w,h,color,line=false){
      page.drawRectangle({x,y,width:w,height:h,color,borderWidth:line?.45:0,borderColor:edge});
    }
    function text(value,x,y,size=9,w=790,color=ink){
      const str=clean(value);if(!str)return;
      const scale=Math.min(1,w/Math.max(1,font.widthOfTextAtSize(str,size)));
      page.drawText(str,{x,y,size:size*scale,font,color});
    }
    function tick(x,y){
      const line=(a,b,c,d)=>page.drawLine({start:{x:a,y:b},end:{x:c,y:d},color:ink,thickness:1.55});
      line(x,y,x+2.6,y-2.6);line(x+2.6,y-2.6,x+8,y+4.4);
    }
    function start(month,title){
      page=doc.addPage([842,595]);
      rect(0,535,842,60,ink);
      text('REGISTRO DE LIMPIEZA DE LA TIENDA',24,566,15,480,white);
      text(title,24,546,10,470,white);
      text(date(month.from)+'   –   '+date(month.to),612,558,12,206,white);
      const s=month.header;
      text([s.company||'Mi empresa',s.cif&&'CIF '+s.cif,s.name,s.code&&'Tienda '+s.code].filter(Boolean).join('   ·   '),24,516,11,790);
      text([s.address,'Responsable: '+(s.manager||'________________')].filter(Boolean).join('   ·   '),24,500,9,790);
      rect(24,44,794,.8,edge);
      text('Responsable: ________________________________',24,24,9);
      text('Firma: ________________________________',330,24,9);
      text('Página '+doc.getPageCount(),751,24,8);
      y=485;
    }
    function calendar(month){
      start(month,'Calendario mensual por frecuencia');
      ['done','late','missed','off','open'].forEach((state,i)=>{
        rect(24+i*158,469,14,12,paint[state],true);
        text(P.status[state],44+i*158,471,8,129);
      });
      rect(24,443,794,20,blue);text('TAREA / TURNO',30,449,8,195,white);
      for(let d=1;d<=31;d++)text(String(d).padStart(2,'0'),230+(d-1)*19+4,449,8,14,white);
      y=443;
    }
    function cell(i,state,done){
      const x=229+i*19;
      rect(x,y-16,19,16,paint[state],true);
      if(done)tick(x+5,y-9);
      else if(state==='missed')text('!',x+8,y-12,10);
    }
    function longNote(month,title,label,value){
      const chars=Array.from(clean(value));
      for(let n=0;n<chars.length;n+=135){
        if(y<71)start(month,title);
        text(n?'':label,29,y-12,8,120,blue);
        text(chars.slice(n,n+135).join(''),155,y-12,8,657);y-=14;
      }
    }
    for(const month of m.months){
      calendar(month);
      let group=-1;
      for(const row of month.table){
        if(y<92){calendar(month);group=-1;}
        if(group!==row.group){group=row.group;rect(24,y-16,794,16,soft);text(labels[group],29,y-11,9,202,blue);y-=16;}
        rect(24,y-16,205,16,white,true);text(row.name,29,y-11,8,196);
        row.cells.forEach((v,i)=>cell(i,P.state(v,m.now),v?.completedAt));y-=16;
      }
      if(!month.table.length){text('No hay tareas programadas en estas fechas.',30,y-24,10);y-=42;}
      if(y<75)calendar(month);
      text('Verificación diaria',29,y-11,8,192,blue);
      for(let i=0;i<31;i++){
        const d=month.key+'-'+String(i+1).padStart(2,'0'),ok=month.byDay.has(i+1);
        cell(i,ok?'done':d<month.from||d>month.to?'off':'open',ok);
      }
      start(month,'Verificación diaria e incidencias');
      function checksHeader(){
        rect(24,y-19,794,19,blue);
        ['Día','Responsable','Verificación real','Hechas','Observaciones','Firma'].forEach((t,i)=>text(t,[31,111,284,423,486,733][i],y-13,8,128,white));
        y-=19;
      }
      checksHeader();
      for(let d=month.from;d<=month.to;d=C.next(d)){
        if(y<72){start(month,'Verificación diaria');checksHeader();}
        const v=month.byDay.get(+d.slice(8));
        rect(24,y-19,794,19,white,true);
        text(date(d),31,y-13,8,76);
        if(v){
          text(v.person,111,y-13,8,168);text(instant(v.at),284,y-13,8,132);
          text(metrics(v.counts),423,y-13,8,58);
          if(v.notes.length<=50)text(v.notes,486,y-13,8,235);
        }
        y-=19;
        if(v?.notes.length>50)longNote(month,'Verificación diaria','Observaciones',v.notes);
        if(v?.storeSnapshot&&identity(v.storeSnapshot)!==identity(month.header))longNote(month,'Verificación diaria','Ficha al verificar',identity(v.storeSnapshot));
      }
      const issues=month.entries.filter(r=>r.incident||r.action);
      if(y<121)start(month,'Incidencias y acciones correctivas');
      y-=27;text('Incidencias y acciones correctivas',24,y,11);y-=8;
      if(!issues.length)text('Sin incidencias registradas.',24,y-15);
      for(const r of issues){
        if(y<115)start(month,'Incidencias y acciones correctivas');
        y-=14;text(date(r.date)+' · '+r.plannedTime+' · '+r.area+' · '+r.person,29,y,9,785,blue);
        longNote(month,'Incidencias','Incidencia',r.incident||'—');
        longNote(month,'Incidencias','Acción correctiva',r.action||'Sin registrar');y-=6;
      }
      const done=month.entries.filter(r=>r.completedAt||r.notes||m.photos&&r.photo);
      if(!done.length)continue;
      start(month,'Registros detallados · hora prevista y realización real');
      for(const r of done){
        const shot=m.photos&&r.photo;
        const height=shot?85:35;
        if(y-height<53)start(month,'Registros detallados');
        rect(24,y-height,794,height,white,true);
        rect(24,y-height,5,height,paint[P.state(r,m.now)]);
        const width=shot?635:776;
        text(date(r.date)+'    '+r.plannedTime+'    /    '+r.area+' · '+(r.kind==='daily'?r.shift:P.labels[r.frequency]),34,y-13,9,width,blue);
        text([P.status[P.state(r,m.now)],r.person,instant(r.completedAt)].filter(Boolean).join('    ·    '),34,y-27,8,width);
        if(shot){
          const image=await doc.embedJpg((await thumbnail(shot)).base64);
          const dim=image.scaleToFit(132,75);
          page.drawImage(image,{x:745-dim.width/2,y:y-height/2-dim.height/2,...dim});
        }
        y-=height;
        if(r.notes)longNote(month,'Registros detallados','Observaciones',r.notes);
        if(r.storeSnapshot&&identity(r.storeSnapshot)!==identity(month.header))longNote(month,'Registros detallados','Ficha al registrar',identity(r.storeSnapshot));
      }
    }
    return doc.save();
  }


  root.RTMonthly={model,excel,pdf,identity,thumbnail,addPhoto};
})(typeof window!=='undefined'?window:globalThis);
