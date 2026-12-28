/* Base de datos de la app guardada en este dispositivo (IndexedDB), sin Claude ni servidor.
   La primera vez carga los datos de la planta (cifrados) usando la clave que viene en el link (#k=...). */
(function(){
  const DEMO = /[?&]ejemplo\b/.test(location.search);       // link de ejemplo: base aparte, no toca los datos reales
  window.PAPEL_DEMO = DEMO;
  const NOMBRE_DB = DEMO ? 'papel_metrocolor_ejemplo' : 'papel_metrocolor', TABLA = 'docs';
  const store = new Map();            // ruta -> datos
  const subs = new Set();
  let idb = null;

  function abrirIDB(){
    return new Promise((ok, mal)=>{
      const r = indexedDB.open(NOMBRE_DB, 1);
      r.onupgradeneeded = ()=>r.result.createObjectStore(TABLA);
      r.onsuccess = ()=>ok(r.result); r.onerror = ()=>mal(r.error);
    });
  }
  function tx(modo, fn){
    return new Promise((ok, mal)=>{
      const t = idb.transaction(TABLA, modo); const os = t.objectStore(TABLA);
      const res = fn(os); t.oncomplete = ()=>ok(res && res.result); t.onerror = ()=>mal(t.error);
    });
  }
  async function cargarTodo(){
    const claves = await tx('readonly', os=>os.getAllKeys());
    const valores = await tx('readonly', os=>os.getAll());
    claves.forEach((k,i)=>store.set(k, valores[i]));
  }
  const persistir = (ruta, datos)=>tx('readwrite', os=>datos===undefined ? os.delete(ruta) : os.put(datos, ruta));

  // ---------- datos iniciales cifrados (AES-GCM + PBKDF2) ----------
  const b64 = (s)=>Uint8Array.from(atob(s), c=>c.charCodeAt(0));
  async function descifrar(paquete, clave){
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveKey']);
    const k = await crypto.subtle.deriveKey({name:'PBKDF2', salt:b64(paquete.sal), iterations:paquete.iter, hash:'SHA-256'},
                                            base, {name:'AES-GCM', length:256}, false, ['decrypt']);
    const plano = await crypto.subtle.decrypt({name:'AES-GCM', iv:b64(paquete.iv)}, k, b64(paquete.datos));
    return JSON.parse(new TextDecoder().decode(plano));
  }
  function claveDelLink(){
    const m = location.hash.match(/k=([^&]+)/);
    if(m){
      const k = decodeURIComponent(m[1]);
      try{ localStorage.setItem('papel_clave', k); }catch(e){}
      history.replaceState(null, '', location.pathname + location.search);
      return k;
    }
    try{ return localStorage.getItem('papel_clave'); }catch(e){ return null; }
  }
  async function sembrar(){
    if(DEMO){ await sembrarEjemplo(); return sembrarEjemploAreas(); }
    if(store.get('_sistema/semilla')) return;
    const clave = claveDelLink();
    // equipo de un área, o computadora que ya recibió su cuenta por archivo: entra sin los datos iniciales
    if(!clave && (store.get('_sistema/equipo_area') || [...store].some(([k,c])=>k.startsWith('cuentas/') && c.estado==='activo'))) return;
    if(!clave) throw new Error('sin clave');
    const paquete = await (await fetch('datos.cifrado.json', {cache:'no-store'})).json();
    const docs = await descifrar(paquete, clave);
    for(const [ruta, datos] of Object.entries(docs)){
      if(!store.has(ruta)){ store.set(ruta, datos); await persistir(ruta, datos); }
    }
    const marca = {cargada:new Date().toISOString(), version:paquete.version};
    store.set('_sistema/semilla', marca); await persistir('_sistema/semilla', marca);
  }

  // ---------- datos del link de ejemplo ----------
  async function sembrarEjemplo(){
    try{ sessionStorage.setItem('auditApp_session_ejemplo', JSON.stringify({user:'ejemplo'})); }catch(e){}
    if(store.get('_sistema/ejemplo_v1')) return;
    const docs = {
      'cuentas/ejemplo': {usuario:'ejemplo', nombre:'Ejemplo (Armando Medina)', rol:'administrador', estado:'activo'},
      'auditorias/ej01': {fecha:'2026-10-20', tipo:'Clasificación', rotativa:'M601', auditor:'Adrián Sánchez Ramón', hallazgo:'', origen:'Ronda semanal', createdAt:'2026-10-20T15:00:00Z'},
      'auditorias/ej02': {fecha:'2026-10-21', tipo:'Arranque', rotativa:'M601', auditor:'Adrián Sánchez Ramón', origen:'Orden 45210 · turno 2',
        hallazgo:'Arranque con 450 giros; el estándar es 250. Registro fuera en la unidad 3 (3.ª vez en el mes).',
        contencion:'Sí', detContencion:'Se paró, se ajustó el registro y se separaron 200 giros de papel malo.',
        escalamiento:'Sí', detEscalamiento:'Supervisor turno 2 · 21/10 15:40', rcaFolio:'RCA-2026-001', createdAt:'2026-10-21T21:40:00Z'},
      'auditorias/ej03': {fecha:'2026-10-28', tipo:'Sobretiro', rotativa:'Sunday 1', auditor:'Adrián Sánchez Ramón', origen:'Orden 45390',
        hallazgo:'Sobretiro de 3.5 % contra 2.5 % autorizado en la orden.', contencion:'Sí', detContencion:'Se ajustó el contador de salida al tiraje autorizado.',
        escalamiento:'No', detEscalamiento:'', createdAt:'2026-10-28T17:00:00Z'},
      'auditorias/ej04': {fecha:'2026-11-02', tipo:'Merma', rotativa:'M602', auditor:'Adrián Sánchez Ramón', origen:'Pareto de desperdicio — Doblador M602',
        hallazgo:'Doblador de la M602 con atascos repetidos: 380 giros de merma en el turno. La cuchilla de corte muestra desgaste.',
        contencion:'Sí', detContencion:'Se bajó la velocidad a 28,000 y se limpió el doblador; se separó el producto con corte irregular.',
        escalamiento:'Sí', detEscalamiento:'Mantenimiento turno 1 · 02/11 10:15', rcaFolio:'RCA-2026-002', createdAt:'2026-11-02T16:15:00Z'},
      'auditorias/ej05': {fecha:'2026-11-02', tipo:'Handoffs', rotativa:'M602', auditor:'Adrián Sánchez Ramón', origen:'Cambio de turno 1 → 2',
        hallazgo:'La bitácora de entrega no indica la bobina en uso ni el ajuste pendiente de tinta.', contencion:'', detContencion:'',
        escalamiento:'', detEscalamiento:'', createdAt:'2026-11-02T20:00:00Z'},
      'rca/RCA-2026-001': {folio:'RCA-2026-001', fecha:'2026-10-21', maquina:'M601', origen:'Arranque', categoria:'Método',
        problema:'Arranque con 450 giros; el estándar es 250. Registro fuera en la unidad 3 (3.ª vez en el mes).',
        causa:'¿Por qué 450 giros? El registro tarda en quedar. ¿Por qué? Cada operador preajusta distinto. ¿Por qué? No existe un estándar de preajuste de registro.',
        accion:'Crear hoja de preajuste de registro por unidad y capacitar a los 3 turnos.',
        responsable:'Ana Patricia Acosta · Jefa de Producción', ejecutor:'Supervisor turno 2', compromiso:'2026-10-31', cierre:'2026-10-30',
        evidencia:'4 arranques seguidos con menos de 250 giros (prom. 230) y hoja de preajuste firmada por los 3 turnos.', auditoriaId:'ej02', createdAt:'2026-10-21T22:00:00Z'},
      'rca/RCA-2026-002': {folio:'RCA-2026-002', fecha:'2026-11-02', maquina:'M602', origen:'Merma', categoria:'Máquina',
        problema:'Doblador de la M602 con atascos repetidos: 380 giros de merma en el turno. La cuchilla de corte muestra desgaste.',
        causa:'¿Por qué hay atascos? El corte sale irregular. ¿Por qué? La cuchilla está desgastada. ¿Por qué? No tiene frecuencia de cambio en el plan de mantenimiento preventivo; se cambia hasta que falla.',
        accion:'Cambiar la cuchilla y agregar su cambio al preventivo cada 1,500,000 giros, con registro de contador.',
        responsable:'Mario Bernal · Jefe de Mantenimiento', ejecutor:'Técnico mecánico turno 1', compromiso:'2026-11-09', cierre:'', evidencia:'',
        auditoriaId:'ej04', createdAt:'2026-11-02T16:30:00Z'},
    };
    for(const [ruta, datos] of Object.entries(docs)){ store.set(ruta, datos); await persistir(ruta, datos); }
    const marca = {cargada:new Date().toISOString()};
    store.set('_sistema/ejemplo_v1', marca); await persistir('_sistema/ejemplo_v1', marca);
  }

  // Reportes inventados de las áreas, solo para el link de ejemplo; las fechas son relativas a hoy
  async function sembrarEjemploAreas(){
    if(!store.get('_sistema/ejemplo_usuario')){
      for(const [ruta, d] of [['cuentas/usuario.prueba', {usuario:'usuario.prueba', nombre:'Usuario de prueba', rol:'auditor', estado:'pendiente'}], ['_sistema/ejemplo_usuario', {v:1}]]){ store.set(ruta, d); await persistir(ruta, d); }
    }
    if(store.get('_sistema/ejemplo_areas_v5')) return;
    const dia = (n)=>{ const d = new Date(Date.now()-7*3600000-n*86400000); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
    const areas = {
      prensas_planas:['pliegos', 45, ['Arranque y ajuste de color','Registro fuera','Repinte','Atasco o doble hoja en alimentador']],
      grapa:['pliegos', 40, ['Grapa faltante o mal formada','Refine fuera de medida','Arranque y ajuste','Atasco']],
      encolado_hotmelt:['pliegos', 40, ['Adhesivo insuficiente o lomo despegado','Arranque y ajuste','Forro fuera de registro','Pliego faltante, repetido o invertido']],
      embolsadoras:['producto terminado', 180, ['Sello abierto o deficiente','Película rota o desalineada','Arranque y ajuste']],
      dobladoras:['pliegos', 38, ['Doblez fuera de registro','Arranque y ajuste','Arrugas en el doblez','Atasco']],
    };
    const pt = {grapa:120, encolado_hotmelt:310};   // áreas que miden también producto terminado
    for(const [area, [unidad, gramos, causas]] of Object.entries(areas)){
      for(let i=0; i<9; i++){
        const r = {area, fecha:dia(i%6), turno:String(i%3+1), equipo:'Equipo ejemplo '+(i%2+1), ot:'EJ-'+(100+i), componente:'', operador:'Operador de ejemplo',
          medidas:{[unidad]:{buenas:area in pt ? '' : String(4000+i*650), gramos:String(gramos)}},
          mermas:causas.slice(0, 2+i%3).map((causa,j)=>({causa, unidad, cant:Math.round((190+i*13)/(j+1)), detalle:'', ...(area in pt ? {pliego:String(j+1)} : {})})),
          usuario:'ejemplo', por:'Ejemplo', creado:new Date().toISOString(), actualizado:new Date().toISOString(), ejemplo:true};
        if(area in pt){ r.pliegosPT = 6; r.ronda = {1:0, 2:120+i*10, 3:85, 4:140, 5:60+i*5, 6:95};
          const pm = 60+i*5, malos = (p)=>r.mermas.filter(m=>m.pliego===p).reduce((s,m)=>s+m.cant,0);
          r.recibidos = Object.fromEntries(Object.entries(r.ronda).map(([p,q])=>[p, 4000+i*650+pm+malos(p)+q+(p==='4'?35:0)])); r.medidas['producto terminado'] = {buenas:String(4000+i*650), gramos:String(pt[area])}; r.mermas.push({causa:causas[(i+1)%causas.length], unidad:'producto terminado', cant:60+i*5, detalle:''}); }
        const ruta = 'areas_reportes/'+[r.area,r.fecha,r.turno,r.equipo,r.ot,'0'].map(x=>x.toLowerCase().replace(/[^a-z0-9]/g,'')).join('-');
        store.set(ruta, r); await persistir(ruta, r);
      }
    }
    store.set('_sistema/ejemplo_areas_v5', true); await persistir('_sistema/ejemplo_areas_v5', true);
  }

  // ---------- interfaz tipo base de datos que usa la app ----------
  const copia = (x)=>x==null ? x : JSON.parse(JSON.stringify(x));
  const hijos = (col)=>[...store.keys()].filter(k=>k.startsWith(col+'/') && k.split('/').length===col.split('/').length+1).sort();
  const snapDoc = (ruta)=>({id:ruta.split('/').pop(), exists:store.has(ruta), data:()=>copia(store.get(ruta))});
  const snapCol = (col)=>{ const d = hijos(col).map(k=>({id:k.split('/').pop(), exists:true, data:()=>copia(store.get(k))}));
                           return {docs:d, size:d.length, empty:!d.length, forEach:(f)=>d.forEach(f)}; };
  function avisar(...rutas){
    subs.forEach(s=>{
      const toca = rutas.some(ruta=>s.tipo==='doc' ? s.ruta===ruta : ruta.startsWith(s.ruta+'/') && ruta.split('/').length===s.ruta.split('/').length+1);
      if(toca) setTimeout(()=>{ try{ s.cb(s.tipo==='doc' ? snapDoc(s.ruta) : snapCol(s.ruta)); }catch(e){ console.error(e); } }, 0);
    });
  }
  async function escribir(ruta, datos){
    const m = marcar(ruta, datos);
    if(datos===undefined) store.delete(ruta); else store.set(ruta, copia(datos));
    if(m) store.set(M+ruta, m);
    await persistir(ruta, datos===undefined ? undefined : copia(datos));
    if(m) await persistir(M+ruta, m);
    contar(ruta); avisar(ruta); marcarCambio(); aPestanas([ruta]);
    if(m) alCambiar.forEach(f=>f());
  }

  // ---------- versiones de cada registro, para compartir entre computadoras (carpeta.js) ----------
  // Marca de un registro: t = cuándo, q = quién, v = última versión vista de cada equipo, b = borrado, k = fecha por casilla, x = versión que no quedó.
  // Si una marca ya vio todo lo de la otra, es la más nueva sin depender del reloj; si no, los dos lo editaron a la vez.
  const M = '_sistema/m/', alCambiar = new Set();
  const COLECCIONES = ['auditorias','areas_config','areas_maquinas','areas_reportes','bobinas','calendario','casos_pareto','consumo_cv','desp_meta','desp_periodo','desperdicio','fallas_op','guias_op','sobreconsumo','rca'];
  const CON_AVISO = {auditorias:'Auditoría', areas_config:'Configuración de área', areas_reportes:'Reporte de área', casos_pareto:'Caso por atacar', fallas_op:'Falla operativa', guias_op:'Guía de reacción', rca:'RCA'};
  const POR_CASILLA = {'calendario/plan':'cells', 'areas_maquinas/mapa':'codigos'};
  const seComparte = (ruta)=>COLECCIONES.includes(ruta.split('/')[0]) && ruta.split('/').length===2;
  const orden = (x)=>Array.isArray(x) ? x.map(orden) : x && typeof x==='object' ? Object.fromEntries(Object.keys(x).sort().map(k=>[k, orden(x[k])])) : x;
  const texto = (x)=>x===undefined ? '' : JSON.stringify(orden(copia(x)));
  const huella = (s)=>{ let a=5381, b=52711; for(let i=0;i<s.length;i++){ const c=s.charCodeAt(i); a=(a*33)^c; b=(b*31)^c; a|=0; b|=0; } return (a>>>0).toString(36)+(b>>>0).toString(36); };
  // Un registro anterior a esta función: su versión se identifica por su contenido
  const deOrigen = new WeakMap();
  function marcaDe(ruta, d){
    if(store.has(M+ruta)) return store.get(M+ruta);
    if(!deOrigen.has(d)) deOrigen.set(d, {t:Date.parse(d.actualizado || d.editadaEl || d.cargado || d.createdAt || d.creado || d.fecha) || 0, v:{['o'+huella(texto(d))]:1}});
    return deOrigen.get(d);
  }
  const cambios = new Map();     // colección -> cuántas veces cambió, para no volver a armar lo que sigue igual
  const contar = (ruta)=>{ const c = ruta.split('/')[0]; cambios.set(c, (cambios.get(c)||0)+1); };
  function marcar(ruta, datos){
    if(!seComparte(ruta)) return null;
    const antes = store.get(ruta), hay = store.has(ruta) || store.has(M+ruta);
    if((datos ? datos.ejemplo : antes && antes.ejemplo) || texto(antes)===texto(datos)) return null;
    const p = !hay ? {t:0, v:{}} : antes ? marcaDe(ruta, antes) : store.get(M+ruta), yo = idEquipo();
    const t = Math.max(Date.now(), p.t+1, (p.v[yo]||0)+1), m = {t, q:quienSoy(), v:{...p.v, [yo]:t}};
    if(datos===undefined) m.b = 1;
    const c = POR_CASILLA[ruta];
    if(c && datos){ m.k = {...p.k}; const va = (antes||{})[c]||{}, vd = datos[c]||{}; Object.keys({...va, ...vd}).forEach(x=>{ if(texto(va[x])!==texto(vd[x])) m.k[x] = t; }); }
    return m;
  }
  function quienSoy(){ let n = ''; try{ n = localStorage.getItem('papel_quien') || ''; }catch(e){} return n || (typeof session!=='undefined' && session ? session.label : '') || 'otra computadora'; }
  const yaVio = (a, b)=>Object.entries(b.v).every(([e, n])=>(a.v[e]||0)>=n);
  const CONF = '_sistema/conflictos';
  const nombreCampo = (k)=>({accion:'acción', causa:'causa', problema:'problema', responsable:'responsable', compromiso:'compromiso', cierre:'cierre', evidencia:'evidencia', hallazgo:'hallazgo', mermas:'mermas', medidas:'cantidades'}[k] || k);
  function anotarConflicto(ruta, gana, mg, pierde, mp){
    const col = ruta.split('/')[0], lista = store.get(CONF) || [], id = ruta+'|'+mp.t+'|'+huella(texto(pierde));
    if(!CON_AVISO[col] || !pierde || lista.some(x=>x.id===id)) return;
    const dif = Object.keys({...gana, ...pierde}).filter(k=>!/^(actualizado|por|usuario|creado|createdAt)$/.test(k) && texto((gana||{})[k])!==texto(pierde[k]));
    if(!dif.length) return;
    const corto = (x)=>{ const s = x==null || x==='' ? 'vacío' : typeof x==='object' ? 'distinto' : String(x); return s.length>80 ? s.slice(0,80)+'…' : s; };
    const cuando = (m)=>(m.q || 'otra computadora')+(m.t ? ', '+new Date(m.t).toLocaleString('es-MX', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'}) : '');
    store.set(CONF, [...lista, {id, ruta, otra:pierde, titulo:CON_AVISO[col]+' '+(pierde.folio || [pierde.area && pierde.ot ? 'OT '+pierde.ot : '', pierde.tipo, pierde.rotativa, pierde.fecha].filter(Boolean).join(' · ') || ruta.split('/')[1]),
      gana:cuando(mg)+(gana ? '' : ' (lo borró)'), pierde:cuando(mp), cambios:dif.map(k=>nombreCampo(k)+': '+corto(pierde[k])).join('; ')}]);
  }
  // Une registros que vienen de otras computadoras. Cada entrada es [ruta, {m, d}].
  async function unir(lista){
    const tocadas = new Set(), antesConf = store.get(CONF);
    const poner = (ruta, d, m)=>{ if(d===undefined) store.delete(ruta); else store.set(ruta, d); store.set(M+ruta, m); contar(ruta); tocadas.add(ruta); };
    const una = (ruta, x)=>{
      if(!x || !x.m || !x.m.v || !seComparte(ruta) || (x.d && x.d.ejemplo)) return;
      const d = x.m.b ? undefined : x.d, m = x.m; if(!m.b && (!d || typeof d!=='object')) return;
      const aqui = store.get(ruta), hay = store.has(ruta) || store.has(M+ruta);
      if(aqui && aqui.ejemplo && !d) return;
      // si aquí es un registro de ejemplo y la otra persona lo corrigió, ya es un registro real
      if(!hay || (aqui && aqui.ejemplo)){ poner(ruta, d, m); return; }
      const mia = aqui ? marcaDe(ruta, aqui) : store.get(M+ruta);
      if(yaVio(mia, m)) return;
      if(yaVio(m, mia)){   // también resuelve un aviso pendiente de este registro
        const l = store.get(CONF)||[]; if(l.some(c=>c.ruta===ruta)) store.set(CONF, l.filter(c=>c.ruta!==ruta));
        if(m.x) anotarConflicto(ruta, d, m, m.x.d, m.x);
        poner(ruta, d, m); return;
      }
      // los dos lo cambiaron sin ver lo del otro
      const v = {...mia.v}; Object.entries(m.v).forEach(([e, n])=>{ v[e] = Math.max(v[e]||0, n); });
      const ta = texto(aqui), tb = texto(d);
      if(ta===tb){ poner(ruta, aqui, {...(mia.t>=m.t ? mia : m), v}); return; }
      if(ruta.startsWith('rca/') && aqui && d && aqui.createdAt && d.createdAt && aqui.createdAt!==d.createdAt){
        // mismo folio para dos RCA distintos: el primero conserva el folio y el otro recibe uno con letra
        const yoPrimero = aqui.createdAt < d.createdAt, [q, mq, o, mo] = yoPrimero ? [aqui, mia, d, m] : [d, m, aqui, mia];
        let i = 66, otra; do{ otra = ruta+'-'+String.fromCharCode(i++); }while(store.has(otra) && store.get(otra).createdAt!==o.createdAt && i<91);
        const folio = o.folio+otra.slice(ruta.length);
        poner(ruta, q, {...mq, v});
        una(otra, {d:{...o, folio}, m:mo});
        [o.auditoriaId && 'auditorias/'+o.auditoriaId, ...(o.casos||[]).map(c=>'casos_pareto/'+c)].filter(Boolean).forEach(rr=>{
          const w = store.get(rr); if(!w || w.rcaFolio!==o.folio || rr==='auditorias/'+q.auditoriaId || (q.casos||[]).some(c=>rr==='casos_pareto/'+c)) return;
          const n = {...w, rcaFolio:folio}, mn = marcar(rr, n); if(mn) poner(rr, n, mn);
        });
        return;
      }
      // un registro vivo gana sobre uno borrado; si no, gana el cambio más reciente
      const suya = !!d!==!!aqui ? !!d : m.t!==mia.t ? m.t>mia.t : tb>ta;
      const [g, mg, p, mp] = suya ? [d, m, aqui, mia] : [aqui, mia, d, m], c = POR_CASILLA[ruta];
      if(c && g && p){
        const k = {}, val = {}; Object.keys({...g[c], ...p[c]}).forEach(x=>{ const kg = (mg.k||{})[x]||0, kp = (mp.k||{})[x]||0, de = kp>kg || !(x in (g[c]||{})) && kp>=kg ? p : g; if(x in (de[c]||{})) val[x] = de[c][x]; if(Math.max(kg,kp)) k[x] = Math.max(kg,kp); });
        poner(ruta, {...g, [c]:val}, {...mg, v, k}); return;
      }
      anotarConflicto(ruta, g, mg, p, mp);
      // la versión que no quedó viaja con la marca, para que el aviso también le llegue a la otra persona
      poner(ruta, g, {...mg, v, ...(p && CON_AVISO[ruta.split('/')[0]] ? {x:{d:p, q:mp.q, t:mp.t}} : {})});
    };
    // los RCA al final, para que sus auditorías y casos ya estén aquí
    [...lista].sort((a,b)=>a[0].startsWith('rca/')-b[0].startsWith('rca/')).forEach(([ruta, x])=>una(ruta, copia(x)));
    if(store.get(CONF)!==antesConf) await persistir(CONF, store.get(CONF));
    if(!tocadas.size) return 0;
    if(idb) await tx('readwrite', os=>{ tocadas.forEach(k=>{ store.has(k) ? os.put(store.get(k), k) : os.delete(k); os.put(store.get(M+k), M+k); }); });
    avisar(...tocadas); aPestanas([...tocadas]);
    return tocadas.size;
  }
  // Otra pestaña de la misma computadora tiene su propia copia en memoria: se le pasan los cambios
  const canal = 'BroadcastChannel' in window ? new BroadcastChannel(NOMBRE_DB) : null;
  function aPestanas(rutas){ if(canal) canal.postMessage(rutas.map(k=>[k, copia(store.get(k)), copia(store.get(M+k))])); }
  if(canal) canal.onmessage = (e)=>{ e.data.forEach(([k, d, m])=>{ if(d==null) store.delete(k); else store.set(k, d); if(m) store.set(M+k, m); contar(k); }); avisar(...e.data.map(x=>x[0])); };
  window.papelSync = {
    colecciones:COLECCIONES, equipo:()=>idEquipo(), unir, alCambiar:(f)=>alCambiar.add(f),
    get listo(){ return listo; },
    version:(col)=>cambios.get(col)||0,
    exportar(col){
      const r = {}; [...store.keys()].filter(k=>k.startsWith(col+'/')).sort().forEach(k=>{ const d = store.get(k); if(!d.ejemplo) r[k] = {m:marcaDe(k, d), d}; });
      [...store.keys()].filter(k=>k.startsWith(M+col+'/')).sort().forEach(k=>{ const ruta = k.slice(M.length); if(!store.has(ruta)) r[ruta] = {m:store.get(k)}; });
      return r;
    },
    leer:(k)=>store.get('_sistema/'+k),
    async guardar(k, v){ if(v===undefined) store.delete('_sistema/'+k); else store.set('_sistema/'+k, v); await persistir('_sistema/'+k, v); },
    conflictos:()=>store.get(CONF) || [],
    async resolver(x, usarOtra){
      if(usarOtra) await escribir(x.ruta, x.otra);
      const l = (store.get(CONF)||[]).filter(y=>y.id!==x.id); store.set(CONF, l); await persistir(CONF, l);
    },
  };
  const nuevoId = ()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
  function docRef(ruta){
    return { id:ruta.split('/').pop(), path:ruta,
      get: async()=>snapDoc(ruta),
      set: (d)=>escribir(ruta, d),
      update: (d)=>escribir(ruta, {...(store.get(ruta)||{}), ...copia(d)}),
      delete: ()=>escribir(ruta, undefined),
      onSnapshot: (cb, err)=>{ const s={tipo:'doc', ruta, cb}; subs.add(s); setTimeout(()=>cb(snapDoc(ruta)),0); return ()=>subs.delete(s); },
      collection: (c)=>colRef(ruta+'/'+c) };
  }
  function colRef(ruta){
    const c = { path:ruta,
      doc: (id)=>docRef(ruta+'/'+(id||nuevoId())),
      add: async(d)=>{ const r = docRef(ruta+'/'+nuevoId()); await r.set(d); return r; },
      get: async()=>snapCol(ruta),
      onSnapshot: (cb, err)=>{ const s={tipo:'col', ruta, cb}; subs.add(s); setTimeout(()=>cb(snapCol(ruta)),0); return ()=>subs.delete(s); },
      where: ()=>c, orderBy: ()=>c, limit: ()=>c };
    return c;
  }
  const db = Object.freeze({collection:colRef, doc:docRef});

  const listo = (async()=>{
    try{
      idb = await abrirIDB(); await cargarTodo(); await sembrar();
      try{ await navigator.storage?.persist?.(); }catch(e){}
      return db;
    }catch(e){
      console.error(e);
      mostrarAviso(e.message==='sin clave'
        ? 'Abre la app con el link completo (incluye la clave) o carga tu archivo de acceso con el botón Cargar respaldo.'
        : 'No se pudieron cargar los datos de este dispositivo: '+e.message);
      return idb ? db : null;
    }
  })();

  const equipoTemporal = 'eq_t'+Math.random().toString(36).slice(2,10);   // si el navegador no deja guardar: nunca el mismo en dos computadoras
  function idEquipo(){
    try{ let id = localStorage.getItem('papel_equipo'); if(!id){ id='eq_'+nuevoId(); localStorage.setItem('papel_equipo', id); } return id; }
    catch(e){ return equipoTemporal; }
  }
  const user = Object.freeze({ id: async()=>idEquipo(), isOwner: async()=>false, canEdit: async()=>true });
  window.claude = { use: async(n)=> n==='db' ? listo : n==='user' ? user : null };

  // ---------- respaldo: descargar / restaurar todo en un archivo ----------
  function marcarCambio(){ try{ localStorage.setItem('papel_cambios', String(Date.now())); }catch(e){} }
  function descargarRespaldo(){
    const todo = {}; store.forEach((v,k)=>{ if(!k.startsWith('_sistema/')) todo[k]=v; });
    const blob = new Blob([JSON.stringify({app:'papel_metrocolor', fecha:new Date().toISOString(), docs:todo})], {type:'application/json'});
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = 'respaldo_papel_'+new Date().toISOString().slice(0,10)+'.json'; document.body.appendChild(a); a.click();
    setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 3000);
  }
  async function restaurar(archivo){
    const sinSesion = typeof session!=='undefined' && !session;
    try{
      const j = JSON.parse(await archivo.text());
      if(j.app!=='papel_metrocolor' || !j.docs) throw new Error('no es un respaldo de esta app');
      const n = Object.keys(j.docs).length;
      if(!confirm('Se cargarán '+n+' registros del respaldo (se combinan con los de este dispositivo). ¿Continuar?')) return;
      let omitidos = 0; const compartida = window.papelCarpeta && window.papelCarpeta.conectada();
      for(const [k,v] of Object.entries(j.docs)){
        const act = store.get(k);
        // un archivo viejo no pisa un reporte de área corregido después, ni una contraseña cambiada después en este equipo
        // con carpeta compartida, un respaldo agrega lo que falta y solo pisa lo que sea más antiguo que él
        if(act && compartida && seComparte(k) && texto(act)!==texto(v) && String(act.actualizado || act.createdAt || '')>=String(v.actualizado || v.createdAt || '')){ omitidos++; continue; }
        if(act && ((k.startsWith('cuentas/') && act.estado==='activo' && act.actualizado && act.actualizado > String(v.actualizado || v.creado || '')) ||
                   (k.startsWith('areas_reportes/') && String(act.actualizado) > String(v.actualizado)) ||
                   (j.tipo==='equipo_area' && k.startsWith('cuentas/') && act.estado==='activo' && v.estado!=='activo'))){ omitidos++; continue; }
        await escribir(k, v);
      }
      if(j.tipo==='equipo_area') await escribir('_sistema/equipo_area', {cargado:new Date().toISOString()});
      alert('Respaldo cargado: '+(n-omitidos)+' registros.'+(omitidos ? ' '+omitidos+' se conservaron como estaban porque aquí son más recientes.' : ''));
      if(sinSesion && Object.keys(j.docs).some(k=>k.startsWith('cuentas/'))) location.reload();   // para entrar con la cuenta recién cargada
    }catch(e){ alert('No se pudo cargar el respaldo: '+e.message); }
  }
  function mostrarAviso(t){
    const f = ()=>{ const d=document.createElement('div'); d.textContent=t;
      d.style.cssText='position:fixed;top:0;left:0;right:0;z-index:9999;background:#b3261e;color:#fff;padding:12px 16px;font:15px system-ui;text-align:center';
      document.body.appendChild(d); };
    document.body ? f() : document.addEventListener('DOMContentLoaded', f);
  }
  document.addEventListener('DOMContentLoaded', ()=>{
    const caja = document.createElement('div'); caja.id = 'botonesFlotantes';
    caja.style.cssText='position:fixed;right:12px;bottom:12px;z-index:9000;display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;max-width:calc(100vw - 24px)';
    const b = (txt, fn)=>{ const x=document.createElement('button'); x.type='button'; x.textContent=txt; x.onclick=fn;
      x.style.cssText='border:0;border-radius:20px;padding:8px 12px;font:600 13px system-ui;background:#0b5cad;color:#fff;box-shadow:0 2px 8px #0003;cursor:pointer'; return x; };
    const inp = document.createElement('input'); inp.type='file'; inp.accept='.json,application/json'; inp.style.display='none';
    inp.onchange = ()=>{ if(inp.files[0]) restaurar(inp.files[0]); inp.value=''; };
    caja.append(b('⬇ Respaldo', descargarRespaldo), b('⬆ Cargar respaldo', ()=>inp.click()), inp);
    document.body.appendChild(caja);
    const st = document.getElementById('dbStatus');
    if(st) new MutationObserver(()=>{ if(st.textContent.includes('Conectado') && !st.textContent.includes('dispositivo')) st.textContent='● Guardado en este dispositivo'; }).observe(st, {childList:true, characterData:true, subtree:true});
  });
})();
