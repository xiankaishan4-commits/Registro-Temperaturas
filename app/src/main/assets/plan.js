(function(root){
  'use strict';
  const C=root.RTCleaningCore;
  const detergent='Mida Foam 175 XK', glass='Cristabel', floor='Friegasuelos Pino';
  const surface='Retirar los restos. Aplicar el procedimiento de limpieza y desinfección de la sección.';
  const equipment='Retirar los restos y limpiar las superficies accesibles según el manual del equipo.';
  const floors='Recoger los residuos y fregar el pavimento según el plan de la zona.';
  const approved='Consultar la ficha vigente de la sección';
  const food='Limpieza con Mida Foam 175 XK. Para la desinfección, consultar la ficha de Mida San 311 KZ.';
  const groups=[
    ['double',[
      ['Bancada del obrador',surface,food],['Utensilios de panadería',surface,food],
      ['Soporte de embolsado',surface,food],['Envasadora y etiquetadora',equipment,approved],
      ['Suelo del obrador',floors,floor],['Zona de preparación de fruta',surface,approved]
    ]],
    ['daily',[
      ['Cajas y muebles de caja','Vaciar papeleras y repasar el mueble y las superficies de contacto.',glass],
      ['Cestas','Revisar el lote diario y retirar residuos.',detergent],
      ['Carros de compra','Retirar plásticos y residuos. Revisar asas y zona de aparcamiento.',approved],
      ['Aseos','Revisar sanitarios, lavabos, suelo y consumibles.',approved],
      ['Vestuarios','Ordenar el vestuario y repasar taquillas y suelo.',approved],
      ['Almacén','Retirar restos y revisar estanterías y suelo.',approved],
      ['Sala de descanso','Retirar residuos y repasar mesa, estantes y suelo.',approved],
      ['Sala de ventas',floors,floor],['Estanterías de venta','Revisar y limpiar el tramo asignado.',detergent],
      ['Expositor de pan','Retirar migas y repasar las superficies según el plan del horno.',approved]
    ]],
    ['weekly',[
      ['Bandejas de horno','Retirar los restos adheridos. Revisar que estén limpias y secas.',detergent],
      ['Cortadora de pan',equipment,approved],['Carros bandejeros','Retirar bandejas y limpiar guías y estructura.','Cepillo y paño húmedo'],
      ['Cuarto de basuras','Retirar los residuos y revisar paredes, suelo y recipientes.',approved],
      ['Carretilla / transpaleta',equipment,glass],['Suelo de cámaras',floors,floor],
      ['Armario de limpieza','Revisar el orden y limpiar el interior y el exterior.',glass],
      ['Desagües y sumideros','Retirar residuos y revisar rejillas y evacuación.',approved]
    ]],
    ['interval',[
      ['Horno · interior y exterior',equipment,'Desincrustante Scaler FN'],
      ['Paredes del obrador','Repasar paredes y zonas de difícil acceso según el plan del horno.',detergent],
      ['Carro de salida de producto','Retirar restos de las guías y repasar la estructura.','Cepillo y paño húmedo']
    ]],
    ['monthly',[
      ['Puertas y paredes de cámaras','Revisar juntas, tiradores y paredes según el plan de cámaras.',approved],
      ['Arcones y congeladores',equipment,approved],['Bases de transporte','Limpiar las bases y revisar las ruedas.',detergent]
    ]],
    ['annual',[['Techos','Programar la limpieza apropiada para el tipo de techo con el personal autorizado.',approved]]]
  ];
  // Short display copy for the original template only. Saved shop instructions
  // take precedence and remain available in full in the expandable panel.
  const captions=[
    ['Bancada','Retira restos y limpia la mesa'],
    ['Utensilios','Limpia los útiles de panadería'],
    ['Soporte de bolsas','Limpia la base y el soporte'],
    ['Envasadora','Repasa también la etiquetadora'],
    ['Suelo del obrador','Recoge los restos y friega'],
    ['Zona de fruta','Limpia la zona de corte'],
    ['Cajas','Repasa el mueble y vacía papeleras'],
    ['Cestas','Retira los restos del lote de hoy'],
    ['Carros','Revisa asas y aparcamiento'],
    ['Aseos','Revisa WC, lavabo y suelo'],
    ['Vestuarios','Repasa taquillas y suelo'],
    ['Almacén','Revisa estantes y suelo'],
    ['Sala de descanso','Limpia la mesa y retira residuos'],
    ['Sala de ventas','Recoge los restos y friega'],
    ['Estanterías','Limpia el tramo asignado'],
    ['Expositor de pan','Retira las migas'],
    ['Bandejas de horno','Deben quedar limpias y secas'],
    ['Cortadora de pan','Retira restos según el manual'],
    ['Carro bandejero','Limpia guías y estructura'],
    ['Cuarto de basuras','Revisa suelo, paredes y cubos'],
    ['Carretilla','Revisa también la transpaleta'],
    ['Suelo de cámaras','Recoge los restos y friega'],
    ['Armario de limpieza','Revisa el interior y el exterior'],
    ['Desagües','Revisa rejillas y sumideros'],
    ['Horno','Limpia el interior y el exterior'],
    ['Paredes del obrador','Repasa zonas de difícil acceso'],
    ['Carro de salida','Retira los restos de las guías'],
    ['Cámaras','Revisa puertas, juntas y paredes'],
    ['Congeladores','Incluye los arcones'],
    ['Bases de transporte','Limpia la base y revisa las ruedas'],
    ['Techos','Coordina con personal autorizado']
  ];
  const byPreset=new Map();
  for(const [type,items] of groups)items.forEach(([area,instructions],index)=>{
    byPreset.set(type+'-'+index,{area,instructions,caption:captions[byPreset.size]});
  });
  function brief(r){
    const original=byPreset.get(r.preset);
    if(original&&original.area===r.area&&original.instructions===r.instructions)return original.caption;
    const hint=(r.instructions||'').trim().split(/(?:[.!?] +|\n)/)[0].replace(/[.!?]$/,'');
    return [r.area,hint];
  }

  const labels={double:'Mediodía y noche',daily:'Diaria',weekly:'Semanal',interval:'Quincenal',monthly:'Mensual',annual:'Anual'};
  function templates(start,stamp,uid) {
    if(!C.validDate(start))throw Error('Indica la fecha de inicio.');
    return groups.flatMap(([type,items])=>items.map(([area,instructions,product],index)=>{
      const daily=type==='daily'||type==='double';
      const date=type==='weekly'?C.next(start,index%7):start;
      const d=new Date(date+'T00:00:00Z');
      return C.validatePlan({...stamp,id:uid(),taskId:uid(),preset:type+'-'+index,area,instructions,product,active:true,
        assignee:'',photoMode:'optional',createdAt:Date.now(),kind:daily?'daily':'periodic',effectiveFrom:start,startDate:date,
        frequency:daily?'daily':type,weekday:d.getUTCDay(),monthday:d.getUTCDate(),interval:15,time:'21:00',
        slots:type==='double'?[{id:'0',name:'Mediodía',time:'14:00'},{id:'1',name:'Noche',time:'21:00'}]:
          [{id:'0',name:'Diaria',time:'21:00'}]});
    }));
  }
  function state(r,now=Date.now()){
    if(!r)return 'off';
    if(r.completedAt)return r.completedAt>r.dueAt?'late':'done';
    return r.dueAt<now?'missed':'open';
  }
  const status={done:'A tiempo',missed:'Vencida',late:'Realizada tarde',off:'No procede',open:'Pendiente'};
  function counts(rows,now){
    const c={total:rows.length,done:0,late:0,missed:0,open:0};
    for(const row of rows)c[state(row,now)]++;
    return c;
  }
  function reminder(plans,events,store){
    // Compact recurring rules, with completion keys only. No staff data or photos.
    const today=C.date(),tomorrow=C.next(today),rules=[];
    for(const date of [today,tomorrow]){
      const chosen=C.latest(plans.filter(p=>p.effectiveFrom<=date));
      for(const p of chosen.filter(x=>x.active)){
        const slots=p.kind==='daily'?p.slots:[{id:'periodic',time:p.time||'21:00'}];
        for(const slot of slots)rules.push({key:p.id+'/'+slot.id,from:date,start:p.startDate,
          frequency:p.kind==='daily'?'daily':p.frequency,weekday:p.weekday,monthday:p.monthday,interval:p.interval,time:slot.time});
      }
    }
    const done=events.filter(e=>e.status==='Realizado'&&e.occurrenceId.includes('/'+today+'/')).map(e=>e.occurrenceId);
    return {enabled:store.notify,repeat:store.repeat,today,tomorrow,rules,done};
  }
  root.RTPlan={brief,templates,state,status,counts,labels,reminder};
})(typeof window!=='undefined'?window:globalThis);
