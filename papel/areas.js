/* Desperdicio reportado por las áreas que no son rotativas.
   Todas usan la misma pantalla; lo propio de cada área (equipos, causas, unidades, meta) se configura en su pestaña.
   Guarda en areas_reportes (un documento por reporte) y areas_config (uno por área). */
const AREAS = {
  prensas_planas: {l:'Prensas planas', unidades:['pliegos'], causas:['Arranque y ajuste de color','Registro fuera','Variación de tono','Repinte','Manchas o suciedad en la impresión','Atasco o doble hoja en alimentador','Cambio de placa o lavado de mantilla','Papel dañado u ondulado']},
  grapa: {l:'Grapa', unidades:['pliegos','producto terminado'], causas:['Arranque y ajuste','Grapa faltante o mal formada','Grapa fuera de posición','Pliego faltante, repetido o invertido','Refine fuera de medida','Atasco','Material dañado del proceso anterior']},
  encolado_hotmelt: {l:'Encolado hotmelt', unidades:['pliegos','producto terminado'], causas:['Arranque y ajuste','Adhesivo insuficiente o lomo despegado','Exceso de adhesivo','Forro fuera de registro','Fresado de lomo deficiente','Pliego faltante, repetido o invertido','Refine fuera de medida','Atasco','Material dañado del proceso anterior']},
  embolsadoras: {l:'Embolsadoras', unidades:['producto terminado'], causas:['Arranque y ajuste','Sello abierto o deficiente','Película rota o desalineada','Inserto faltante o doble','Ejemplar maltratado por atasco','Material dañado del proceso anterior']},
  dobladoras: {l:'Dobladoras', unidades:['pliegos'], causas:['Arranque y ajuste','Doblez fuera de registro','Arrugas en el doblez','Doble pliego','Pliego roto o marcado','Atasco','Material dañado del proceso anterior']},
};
const AR_OTRA = 'Otra (descríbela en el detalle)';
const AR_UNIDADES = ['pliegos','hojas','ejemplares','producto terminado','kg'];
let arReportes = [];          // reportes de todas las áreas, sin los eliminados
let arConfigs = {};           // área -> configuración guardada
const arEditando = {};        // área -> id del reporte que se está corrigiendo
const arDiaElegido = {};      // área -> true si la fecha la eligió la persona
const arEl = (k, id)=>document.getElementById('ar_'+k+'_'+id);
const arCfg = (k)=>({equipos:[], responsables:[], meta:'', causas:AREAS[k].causas, unidades:AREAS[k].unidades, ...(arConfigs[k]||{})});
const arNombre = (k)=>AREAS[k] ? AREAS[k].l : k;
// Un reporte puede traer pliegos sueltos y producto terminado (PT); cada merma guarda su unidad y su cantidad original.
// r.pliegosPT dice cuántos pliegos forman el producto. Cada pliego pierde
// sus malos de corrida más los PT malos: 200 del pliego 1 + 50 PT = 250 del pliego 1, y así con cada pliego.
// Ronda: lo que queda de cada pliego al terminar la orden (r.ronda = {pliego: sobrante}). No es desperdicio;
// el pliego que queda en 0 es el que se terminó. Cuadre de cada pliego, con r.recibidos = {pliego: cantidad}:
// recibidos = PT buenos + PT malos + malos en corrida + ronda; lo que falte queda sin explicar. Forma provisional hasta ver el formato de piso.
// r.medidas = {unidad: {buenas, gramos}}; buenas '' significa que no se capturó
const AR_PT = 'producto terminado', AR_TOTAL = 'pliegos en total';
const arSuma = (k)=>{ const u = arCfg(k).unidades; return u.includes('pliegos') && u.includes(AR_PT); };
// Merma en pliegos; null si es PT y no se sabe cuántos pliegos lleva
const arEnPliegos = (r, m)=> m.unidad==='pliegos' ? num(m.cant) : (m.unidad===AR_PT && num(r.pliegosPT)>0 ? num(m.cant)*num(r.pliegosPT) : null);
const arCant = (r, u)=>r.mermas.filter(m=>m.unidad===u).reduce((s,m)=>s+num(m.cant),0);
const arUnidadesDe = (r)=>[...new Set([...Object.keys(r.medidas), ...r.mermas.map(m=>m.unidad)])];
// Kg de una cantidad en la unidad u; null si no se conoce el peso
const arKg = (r, u, cant)=>{ const g = num((r.medidas[u]||{}).gramos); return u==='kg' ? cant : (g>0 ? cant*g/1000 : null); };
// % = malas ÷ (buenas + malas), solo con los reportes que capturaron buenas en esa unidad
function arPct(regs, u){
  if(u===AR_TOTAL){   // la base son los pliegos que llevan los PT buenos
    const con = regs.filter(r=>num(r.pliegosPT)>0 && (r.medidas[AR_PT]||{buenas:''}).buenas!=='');
    const mal = con.reduce((s,r)=>s+r.mermas.reduce((x,m)=>x+(arEnPliegos(r,m)||0),0),0), t = mal+con.reduce((s,r)=>s+num(r.medidas[AR_PT].buenas)*num(r.pliegosPT),0);
    return t ? mal/t*100 : null;
  }
  const con = regs.filter(r=>r.medidas[u] && r.medidas[u].buenas!==''), mal = con.reduce((s,r)=>s+arCant(r,u),0), t = mal+con.reduce((s,r)=>s+num(r.medidas[u].buenas),0);
  return t ? mal/t*100 : null;
}
const arId = (r)=>[r.area,r.fecha,r.turno,r.equipo,r.ot,r.componente].map(x=>normKey(x)||'0').join('-');
const arPuedeConfigurar = ()=>!!session && session.role==='administrador';
const arPuedeCorregir = (r)=>!!session && (session.role!=='operador' || r.usuario===session.user);
const arOpciones = (lista, sel, vacio)=>(vacio==null?'':`<option value="">${vacio}</option>`)+lista.map(v=>`<option value="${escapeHtml(v)}"${v===sel?' selected':''}>${escapeHtml(v)}</option>`).join('');
const arFmt = (n)=>(+n).toLocaleString('es-MX',{maximumFractionDigits:n<100?1:0});

// Desglose por pliego, una fila por pliego de cada OT; las OT más recientes primero
function arDesglose(regs){
  const g = {};
  [...regs].sort((x,y)=>y.fecha.localeCompare(x.fecha) || String(y.actualizado).localeCompare(x.actualizado)).forEach(r=>{
    const o = g['_'+r.ot] = g['_'+r.ot]||{ot:r.ot, n:0, pt:0, buenos:0, sueltos:{}, recibidos:{}, ronda:null}; o.n = Math.max(o.n, num(r.pliegosPT)); o.pt += arCant(r,AR_PT); o.buenos += num((r.medidas[AR_PT]||{}).buenas);
    Object.entries(r.recibidos||{}).forEach(([p,n])=>{ o.recibidos[p] = (o.recibidos[p]||0)+num(n); });
    if(!o.ronda && Object.keys(r.ronda||{}).length) o.ronda = r.ronda;   // vale la ronda más reciente de la orden
    r.mermas.filter(m=>m.unidad==='pliegos').forEach(m=>{ const p = m.pliego||'Sin número'; o.sueltos[p] = (o.sueltos[p]||0)+num(m.cant); }); });
  return Object.values(g).map(o=>{
    const nombres = [...new Set([...Array.from({length:o.n},(_,i)=>String(i+1)), ...Object.keys(o.sueltos)])];
    return {ot:o.ot, pt:o.pt, buenos:o.buenos, pliegos:nombres.map(p=>{
      const sueltos = o.sueltos[p]||0, total = sueltos+o.pt, queda = o.ronda && p in o.ronda ? o.ronda[p] : '', recibidos = p in o.recibidos ? o.recibidos[p] : '';
      return {pliego:p, sueltos, total, queda, recibidos, sinExplicar: queda==='' || recibidos==='' ? '' : recibidos-o.buenos-total-queda};
    })};
  });
}

function setupAreas(){
  const fin = document.getElementById('tab-usuarios');
  Object.keys(AREAS).forEach(k=>{
    const s = document.createElement('section'); s.className='tab'; s.id='tab-area_'+k;
    const id = (x)=>`id="ar_${k}_${x}"`, lbl = (x,t)=>`<label for="ar_${k}_${x}">${t}</label>`;
    s.innerHTML = `
    <div class="ar-maquinas"><span ${id('maqLbl')}>Máquina:</span><div role="group" aria-labelledby="ar_${k}_maqLbl" ${id('maquinas')}></div><button type="button" class="btn secondary small" ${id('irCaptura')}>✍ Registrar desperdicio</button></div>
    <input type="hidden" ${id('filtroEquipo')}>
    <h2 class="section">📊 ${arNombre(k)}<span ${id('verMaq')}></span>: Pareto y casos por atacar</h2>
    <div class="card"><div class="desp-ctrl">
      <div>${lbl('dias','Periodo')}<select ${id('dias')}><option value="1">Un día</option><option value="7" selected>7 días</option><option value="30">30 días</option></select></div>
      <div>${lbl('dia','Termina el día')}<input type="date" ${id('dia')}></div>
      <div>${lbl('filtroTurno','Turno')}<select ${id('filtroTurno')}>${arOpciones(['1','2','3'],'','Todos')}</select></div>
      <div>${lbl('medida','Medir en')}<select ${id('medida')}></select></div>
    </div></div>
    <div ${id('aviso')}></div>
    <div class="desp-kpis" ${id('kpis')}></div>
    <div class="chart-wrap" ${id('desgloseCaja')}><h3>Desperdicio, ronda y cuadre por pliego</h3><div class="desp-ctrl"><div style="flex:0 1 260px">${lbl('otRonda','OT')}<select ${id('otRonda')}></select></div></div><div class="tablewrap"><table ${id('desglose')}></table></div></div>
    <div class="chart-wrap"><h3>Pareto por causa</h3><p class="note" ${id('paretoTxt')} style="margin:0 0 6px"></p><div ${id('pareto')}></div></div>
    <div class="chart-wrap"><h3>Casos por atacar: causa y equipo</h3><div class="tablewrap"><table ${id('casos')}></table></div></div>
    <h2 class="section">Registros del periodo</h2>
    <div class="tablewrap"><table ${id('tabla')}></table></div>
    <div class="flexend"><button type="button" class="btn secondary" ${id('excel')}>⬇ Exportar a Excel</button><button type="button" class="btn" ${id('enviar')}>⬇ Archivo para consolidar</button></div>
    <p class="note">El archivo para consolidar pasa los registros del área a otra computadora: ábrelo allá con <b>⬆ Cargar respaldo</b> y se suman sin duplicar.</p>
    <h2 class="section">✍ ${arNombre(k)}: registrar desperdicio</h2>
    <p class="note" style="margin:0 0 8px">Captura manual de Ingeniería de Procesos con los resultados de Metrics.</p>
    <form class="card" ${id('form')}>
      <div class="desp-ok" ${id('editando')} style="display:none"></div>
      <div class="grid cols-3">
        <div>${lbl('fecha','Día de producción (7:00 a 7:00)')}<input type="date" ${id('fecha')} required></div>
        <div>${lbl('turno','Turno')}<select ${id('turno')} required>${arOpciones(['1','2','3'],'','Selecciona…')}</select></div>
        <div>${lbl('equipo','Equipo')}<span ${id('equipoCaja')}></span></div>
        <div>${lbl('ot','OT / OP')}<input type="text" ${id('ot')} required></div>
        <div ${id('componenteCaja')}>${lbl('componente','Pliego o componente (opcional)')}<input type="text" ${id('componente')}></div>
        <div ${id('pliegosPTCaja')}>${lbl('pliegosPT','Pliegos que lleva el producto (con forro)')}<input type="number" min="1" max="99" step="1" ${id('pliegosPT')}></div>
        <div>${lbl('operador','Operador (opcional)')}<input type="text" ${id('operador')}></div>
      </div>
      <div class="grid cols-2" ${id('medidas')}></div>
      <div ${id('rondaCaja')}><label>Pliegos malos en la corrida (vacío = 0)</label><div ${id('ronda')}></div></div>
      <label ${id('mermasLbl')}></label>
      <div ${id('mermas')}></div>
      <button type="button" class="btn secondary small" ${id('mas')}>＋ Otra causa</button>
      <div ${id('cierreCaja')}><label>Ronda al terminar: cuántos pliegos quedaron de cada uno (no es desperdicio)</label><div ${id('cierre')}></div><p class="note">Lo recibido se captura una sola vez por orden; con ese dato la app cuadra cada pliego.</p></div>
      <p class="note">Si la orden no tuvo desperdicio, guárdala sin causas: también cuenta como registro.</p>
      <div class="flexend"><button type="button" class="btn secondary" ${id('cancelar')} style="display:none">Cancelar corrección</button><button type="submit" class="btn" ${id('guardar')}>Guardar registro</button></div>
      <div ${id('msg')} role="status"></div>
    </form>
    <details class="card" ${id('cfgCaja')} style="margin-top:12px"><summary style="cursor:pointer;font-weight:bold;color:var(--teal)">⚙ Configurar ${arNombre(k)}</summary>
      <form ${id('cfg')}>
        <div class="grid cols-2">
          <div>${lbl('cEquipos','Equipos (uno por renglón)')}<textarea rows="5" ${id('cEquipos')}></textarea></div>
          <div>${lbl('cCausas','Causas de desperdicio (una por renglón)')}<textarea rows="5" ${id('cCausas')}></textarea></div>
          <div>${lbl('cResp','Responsables para RCA (uno por renglón: Nombre · Puesto)')}<textarea rows="3" ${id('cResp')}></textarea></div>
          <div>${lbl('cUnidad','Unidad en que se cuenta')}<select ${id('cUnidad')}>${arOpciones(AR_UNIDADES)}</select>
            ${lbl('cUnidad2','Segunda unidad (opcional, se mide por separado)')}<select ${id('cUnidad2')}>${arOpciones(AR_UNIDADES,'','Ninguna')}</select>
            ${lbl('cMeta','Meta de desperdicio en % (opcional)')}<input type="number" min="0" max="100" step="any" ${id('cMeta')}></div>
        </div>
        <div class="flexend"><button type="submit" class="btn">Guardar configuración</button></div>
      </form>
      <p class="note">Si más adelante captura alguien del área en otro equipo, descarga el archivo y ábrelo allá con <b>⬆ Cargar respaldo</b>. Lleva la configuración y solo los usuarios de ${arNombre(k)}, sin datos de rotativas.</p>
      <button type="button" class="btn secondary small" ${id('preparar')}>⬇ Archivo para preparar otro equipo</button>
    </details>`;
    fin.before(s);
    const on = (x, ev, fn)=>arEl(k,x).addEventListener(ev, fn);
    on('form','submit', e=>{ e.preventDefault(); guardarReporteArea(k); });
    on('maquinas','click', e=>{ const b = e.target.closest('button'); if(b) arElegirMaquina(k, b.dataset.maquina); });
    on('irCaptura','click', ()=>arEl(k,'form').scrollIntoView({behavior:'smooth', block:'start'}));
    on('mas','click', ()=>arAgregarMerma(k));
    on('pliegosPT','input', ()=>arPintarRonda(k));
    on('mermas','input', ()=>arTotalesRonda(k));
    ['ronda','cierre','medidas'].forEach(x=>on(x,'input', ()=>arTotalesRonda(k)));
    on('cancelar','click', ()=>arLimpiar(k));
    ['dias','filtroTurno','medida','otRonda'].forEach(x=>on(x,'change', ()=>renderArea(k)));
    on('dia','change', ()=>{ arDiaElegido[k] = !!arEl(k,'dia').value; renderArea(k); });
    on('excel','click', ()=>exportArea(k));
    on('enviar','click', ()=>arArchivo('reporte_area', 'Reporte_'+k+'_'+ymdLocal(new Date())+'.json', ruta=>ruta.startsWith('areas_reportes/'), d=>d.area===k));
    on('preparar','click', ()=>arPreparar(k));
    on('cfg','submit', e=>{ e.preventDefault(); guardarConfigArea(k); });
    arAplicarConfig(k); arLimpiar(k);
  });
  const us = document.getElementById('us_area');
  us.innerHTML = '<option value="">Rotativas (ve todo según su rol)</option>'+Object.keys(AREAS).map(k=>`<option value="${k}">Solo ${arNombre(k)}</option>`).join('');
}

/* ---------- archivo de Metrics de toda la planta: a qué área pertenece cada código de máquina ---------- */
let arMaquinas = {};   // código -> {area ('' = sin asignar, 'otra' = no se sigue), filas}
const arEsRotativa = (cod)=> cod in MAQ_MAP || ROTATIVAS.includes(mapRot(cod)) || !!rotDeNombre(cod);
// Códigos que no son rotativas en las tablas por orden del archivo, con sus renglones; nunca se descartan en silencio
function arMaquinasDelArchivo(wb){
  const n = {};
  wb.SheetNames.forEach(h=>{
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[h], {header:1, raw:true, defval:null});
    for(let f=0; f<Math.min(aoa.length,25); f++){
      const k = (aoa[f]||[]).map(normKey), c = k.includes('codrecurso') ? k.indexOf('codrecurso') : k.indexOf('maquina');
      if(c<0 || !k.some(x=>['numordem','op','ot'].includes(x))) continue;
      const enHoja = {};
      aoa.slice(f+1).forEach(x=>{ const v = String(x[c]==null?'':x[c]).trim().toUpperCase(); if(v && !['norep','maquina','codrecurso'].includes(normKey(v)) && !arEsRotativa(v)) enHoja[v]=(enHoja[v]||0)+1; });
      Object.entries(enHoja).forEach(([v,x])=>{ n[v] = Math.max(n[v]||0, x); });   // la misma tabla puede venir en dos hojas
      break;
    }
  });
  return n;
}
async function arGuardarMaquinas(n){
  const act = {...arMaquinas}; Object.entries(n).forEach(([c,f])=>{ act[c] = {area:(act[c]||{}).area||'', filas:f}; });
  await db.doc('areas_maquinas/mapa').set({codigos:act, actualizado:new Date().toISOString()});
}
function renderMaquinas(){
  const lista = Object.entries(arMaquinas).sort((x,y)=>(!!x[1].area-!!y[1].area) || x[0].localeCompare(y[0])), caja = document.getElementById('maquinasCard');
  caja.style.display = lista.length && session && ['administrador','auditor'].includes(session.role) && !session.area ? '' : 'none';
  const op = (sel)=>[['','Sin asignar'], ...Object.keys(AREAS).map(k=>[k,arNombre(k)]), ['otra','Otra área, no se sigue']].map(([v,l])=>`<option value="${v}"${v===sel?' selected':''}>${l}</option>`).join('');
  document.getElementById('tblMaquinas').innerHTML = '<thead><tr><th>Código en Metrics</th><th>Renglones en el último archivo</th><th>Área</th></tr></thead><tbody>' + lista.map(([c,m])=>`<tr><td><b>${escapeHtml(c)}</b></td><td>${arFmt(m.filas)}</td><td><select aria-label="Área de ${escapeHtml(c)}" data-maq="${escapeHtml(c)}">${op(m.area)}</select></td></tr>`).join('') + '</tbody>';
  document.querySelectorAll('#tblMaquinas [data-maq]').forEach(x=>x.addEventListener('change', ()=>{
    db.doc('areas_maquinas/mapa').set({codigos:{...arMaquinas, [x.dataset.maq]:{...arMaquinas[x.dataset.maq], area:x.value}}, actualizado:new Date().toISOString()}).catch(()=>alert('No se pudo guardar el área de la máquina.'));
  }));
}

function subscribeAreas(){
  db.doc('areas_maquinas/mapa').onSnapshot(snap=>{ arMaquinas = (snap.exists && snap.data().codigos) || {}; renderMaquinas(); }, err=>console.error(err));
  db.collection('areas_config').onSnapshot(snap=>{
    arConfigs = {}; snap.docs.forEach(d=>{ arConfigs[d.id] = d.data(); });
    Object.keys(AREAS).forEach(arAplicarConfig); renderAreas();
  }, err=>console.error(err));
  db.collection('areas_reportes').onSnapshot(snap=>{
    arReportes = snap.docs.map(d=>({id:d.id, ...d.data()})).filter(r=>!r.borrado); renderAreas();
  }, err=>console.error(err));
}

/* ---------- formulario ---------- */
function arAplicarConfig(k){
  const c = arCfg(k);
  const antes = arEl(k,'equipo') ? arEl(k,'equipo').value : '';
  arEl(k,'equipoCaja').innerHTML = c.equipos.length
    ? `<select id="ar_${k}_equipo" required>${arOpciones([...new Set([...c.equipos, ...(antes?[antes]:[])])], antes, 'Selecciona…')}</select>`
    : `<input type="text" id="ar_${k}_equipo" required placeholder="Escribe el equipo" value="${escapeHtml(antes)}">`;
  arPintarMedidas(k);
  const m = arEl(k,'medida').value, suma = arSuma(k);
  arEl(k,'medida').innerHTML = arOpciones([...new Set([...(suma?[AR_TOTAL]:[]), ...c.unidades, 'kg'])], m);
  arEl(k,'componenteCaja').style.display = suma ? 'none' : '';
  arEl(k,'pliegosPTCaja').style.display = arEl(k,'rondaCaja').style.display = arEl(k,'cierreCaja').style.display = arEl(k,'desgloseCaja').style.display = suma ? '' : 'none';
  arEl(k,'pliegosPT').required = suma;
  arEl(k,'mermasLbl').textContent = suma ? 'Producto terminado (PT) malo: se suma a cada pliego del producto' : 'Desperdicio por causa';
  // conserva las causas ya escritas en el formulario
  arPintarMermas(k, arLeerMermas(k));
  arEl(k,'cEquipos').value = c.equipos.join('\n'); arEl(k,'cCausas').value = c.causas.join('\n'); arEl(k,'cResp').value = c.responsables.join('\n');
  arEl(k,'cUnidad').value = c.unidades[0]; arEl(k,'cUnidad2').value = c.unidades[1]||''; arEl(k,'cMeta').value = c.meta;
}
// Unidades del formulario: las del área y, al corregir, también las del reporte
function arUnidadesForm(k){ const r = arReportes.find(x=>x.id===arEditando[k]); return [...new Set([...arCfg(k).unidades, ...(r?arUnidadesDe(r):[])])]; }
const arUnidadesMerma = (k)=>arUnidadesForm(k).filter(u=>!(arSuma(k) && u==='pliegos'));   // los pliegos se capturan uno por uno
function arPintarMedidas(k, valores){
  const v = valores || arLeerMedidas(k), us = arUnidadesForm(k);
  arEl(k,'medidas').innerHTML = us.map((u,i)=>{ const x = v[u]||{buenas:'',gramos:''}, n = `ar_${k}_`, sinBuenas = u==='pliegos' && us.includes(AR_PT);
    return `<div data-u="${escapeHtml(u)}"><div class="grid cols-2">
      ${sinBuenas?'':`<div><label for="${n}buenas${i}">${u==='kg'?'Kg buenos':`Cantidad buena: ${escapeHtml(u)}`}</label><input type="number" min="0" step="any" id="${n}buenas${i}" data-c="buenas" required value="${escapeHtml(x.buenas)}"></div>`}
      ${u==='kg'?'':`<div><label for="${n}gramos${i}">Gramos por pieza: ${escapeHtml(u)} (opcional, para kg)</label><input type="number" min="0" step="any" id="${n}gramos${i}" data-c="gramos" value="${escapeHtml(x.gramos)}"></div>`}</div></div>`; }).join('');
}
function arLeerMedidas(k){
  const o = {}; arEl(k,'medidas').querySelectorAll('[data-u]').forEach(d=>{ const val = (c)=>{ const e = d.querySelector(`[data-c=${c}]`); return e ? e.value : ''; }; o[d.dataset.u] = {buenas:val('buenas'), gramos:val('gramos')}; });
  return o;
}
// Reparte las mermas en el formulario: pliegos arriba, lo demás en renglones de causa
function arPintarMermas(k, mermas, cierre){
  const ronda = arSuma(k) ? mermas.filter(m=>m.unidad==='pliegos') : [], otras = mermas.filter(m=>!ronda.includes(m));
  arEl(k,'mermas').innerHTML=''; (otras.length?otras:[{}]).forEach(m=>arAgregarMerma(k,m));
  arPintarRonda(k, ronda, cierre);
}
function arPintarRonda(k, mermas, cierre){
  if(!arSuma(k)) return;
  const caja = arEl(k,'ronda'), n = Math.min(99, Math.floor(num(arEl(k,'pliegosPT').value))), filas = mermas || arLeerRonda(k), fin = cierre || arLeerCierre(k);
  caja.innerHTML = n>0 || filas.length ? '' : '<p class="note">Escribe cuántos pliegos lleva el producto para capturar cada uno.</p>';
  const nombres = [...new Set([...Array.from({length:n},(_,i)=>String(i+1)), ...filas.map(m=>m.pliego||'Sin número')])];
  nombres.forEach(p=>{ const suyas = filas.filter(m=>(m.pliego||'Sin número')===p); (suyas.length?suyas:[{}]).forEach((m,i)=>arFilaRonda(k,p,m,i>0)); });
  arEl(k,'cierre').innerHTML = (nombres.length ? '<div class="ar-cierre note"><span></span><span>Recibidos (opcional)</span><span>Quedaron</span><span data-t></span></div>' : '') + [...new Set([...nombres, ...Object.keys(fin.ronda), ...Object.keys(fin.recibidos)])].map(p=>{ const e = escapeHtml(p);
    return `<div class="ar-cierre" data-p="${e}"><b>Pliego ${e}</b><input type="number" min="0" step="any" data-r aria-label="Recibidos del pliego ${e}" placeholder="Recibidos" value="${escapeHtml(fin.recibidos[p]??'')}"><input type="number" min="0" step="any" data-s aria-label="Quedaron del pliego ${e}" placeholder="Quedaron" value="${escapeHtml(fin.ronda[p]??'')}"><span data-t></span></div>`; }).join('');
  arTotalesRonda(k);
}
function arFilaRonda(k, p, m, extra, despues){
  const causas = [...arCfg(k).causas, AR_OTRA]; if(m.causa && !causas.includes(m.causa)) causas.push(m.causa);
  const d = document.createElement('div'); d.className='ar-ronda'; d.dataset.p = p; const e = escapeHtml(p);
  d.innerHTML = `<b>${extra?'':'Pliego '+e}</b><input type="number" min="0" step="any" aria-label="Malos del pliego ${e}" placeholder="Malos" value="${escapeHtml(m.cant??'')}"><select aria-label="Causa del pliego ${e}">${arOpciones(causas, m.causa, 'Causa…')}</select><input type="text" aria-label="Detalle del pliego ${e}" placeholder="Detalle (opcional)" value="${escapeHtml(m.detalle||'')}"><span data-t></span><button type="button" class="btn small ${extra?'danger':'secondary'}" title="${extra?'Quitar causa':'Otra causa para este pliego'}" aria-label="${extra?'Quitar causa':'Otra causa para el pliego '+e}">${extra?'✕':'＋'}</button>`;
  d.querySelector('button').addEventListener('click', ()=>{ if(extra) d.remove(); else arFilaRonda(k, p, {}, true, d); arTotalesRonda(k); });
  if(despues) despues.after(d); else arEl(k,'ronda').appendChild(d);
}
function arLeerCierre(k){
  const o = {ronda:{}, recibidos:{}};
  arEl(k,'cierre').querySelectorAll('.ar-cierre[data-p]').forEach(d=>{ const q = d.querySelector('[data-s]').value, c = d.querySelector('[data-r]').value; if(q!=='') o.ronda[d.dataset.p] = num(q); if(c!=='') o.recibidos[d.dataset.p] = num(c); });
  return o;
}
const arTxtCuadre = (n)=> n===0 ? 'Cuadra' : n>0 ? `Faltan ${arFmt(n)} sin explicar` : `Sobran ${arFmt(-n)} contra lo recibido`;
function arLeerRonda(k){
  return [...arEl(k,'ronda').querySelectorAll('.ar-ronda')].map(d=>{ const [n,t] = d.querySelectorAll('input'); return {causa:d.querySelector('select').value, unidad:'pliegos', cant:n.value, detalle:t.value.trim(), pliego:d.dataset.p}; })
    .filter(m=>m.causa || num(m.cant) || m.detalle);
}
// Total de cada pliego mientras se captura: malos de corrida + PT
function arTotalesRonda(k){
  if(!arSuma(k)) return;
  const pt = arLeerMermas(k).filter(m=>m.unidad===AR_PT).reduce((s,m)=>s+num(m.cant),0), suma = {}, filas = [...arEl(k,'ronda').querySelectorAll('.ar-ronda')];
  filas.forEach(d=>{ suma[d.dataset.p] = (suma[d.dataset.p]||0)+num(d.querySelector('input').value); });
  const visto = new Set(); filas.forEach(d=>{ const p = d.dataset.p; d.querySelector('[data-t]').textContent = visto.has(p) ? '' : `+ ${arFmt(pt)} PT = ${arFmt(suma[p]+pt)}`; visto.add(p); });
  const buenos = arEl(k,'medidas').querySelector(`[data-u="${AR_PT}"] [data-c=buenas]`), pb = buenos ? num(buenos.value) : 0, {ronda, recibidos} = arLeerCierre(k);
  arEl(k,'cierre').querySelectorAll('.ar-cierre[data-p]').forEach(d=>{ const p = d.dataset.p; d.querySelector('[data-t]').textContent = p in ronda && p in recibidos ? arTxtCuadre(recibidos[p]-pb-pt-(suma[p]||0)-ronda[p]) : (ronda[p]===0 ? 'Se terminó' : ''); });
}
function arAgregarMerma(k, m={}){
  const causas = [...arCfg(k).causas, AR_OTRA]; if(m.causa && !causas.includes(m.causa)) causas.push(m.causa);
  const us = arUnidadesMerma(k), d = document.createElement('div'); d.className='ar-merma'+(us.length>1?' dos':'');
  d.innerHTML = `<select aria-label="Causa">${arOpciones(causas, m.causa, 'Causa…')}</select>${us.length>1?`<select aria-label="Unidad" data-mu>${arOpciones(us, m.unidad, 'Unidad…')}</select>`:''}<input type="number" min="0" step="any" aria-label="Cantidad" placeholder="Cantidad" value="${escapeHtml(m.cant??'')}"><input type="text" aria-label="Detalle" placeholder="Detalle: qué se vio (opcional)" value="${escapeHtml(m.detalle||'')}"><button type="button" class="btn danger small" aria-label="Quitar causa">✕</button>`;
  d.querySelector('button').addEventListener('click', ()=>{ d.remove(); if(!arEl(k,'mermas').children.length) arAgregarMerma(k); arTotalesRonda(k); });
  arEl(k,'mermas').appendChild(d);
}
function arLeerMermas(k){
  return arLeerRonda(k).concat([...arEl(k,'mermas').children].map(d=>{ const [n,t]=d.querySelectorAll('input'), mu=d.querySelector('[data-mu]'); return {causa:d.querySelector('select').value, unidad:mu?mu.value:arUnidadesMerma(k)[0], cant:n.value, detalle:t.value.trim()}; })
    .filter(m=>m.causa || m.cant || m.detalle));
}
function arHoyProduccion(){ return ymdLocal(new Date(Date.now()-7*3600000)); }
function arLimpiar(k, conservar){
  delete arEditando[k];
  // tras guardar se conservan día, turno, equipo y operador: lo normal es reportar varias órdenes seguidas
  if(!conservar){ arEl(k,'fecha').value = arHoyProduccion(); arEl(k,'turno').value=''; arEl(k,'equipo').value=''; arEl(k,'operador').value = session && session.role==='operador' ? session.label : ''; }
  ['ot','componente','pliegosPT'].forEach(x=>arEl(k,x).value='');
  arPintarMedidas(k, {});
  arPintarMermas(k, [], {ronda:{}, recibidos:{}});
  arEl(k,'editando').style.display = arEl(k,'cancelar').style.display = 'none';
  arEl(k,'guardar').textContent = 'Guardar registro';
  arEl(k,'msg').innerHTML='';
}
const arTexto = (r)=>arUnidadesDe(r).filter(u=>arCant(r,u)).map(u=>`${arFmt(arCant(r,u))} ${escapeHtml(u)}`).join(' y ') || 'sin desperdicio';
async function guardarReporteArea(k){
  const msg = (t, c='desp-err')=>{ arEl(k,'msg').innerHTML = `<div class="${c}">${t}</div>`; };
  const v = (x)=>arEl(k,x).value.trim(), previo = arReportes.find(r=>r.id===arEditando[k]);
  if(!db){ msg('Sin base de datos en este dispositivo. Recarga la página.'); return; }
  const mermas = arLeerMermas(k);
  if(mermas.some(m=>!m.causa || !(num(m.cant)>0))){ msg('Cada cantidad mala necesita su causa, y cada causa su cantidad.'); return; }
  if(mermas.some(m=>!m.unidad)){ msg('Indica la unidad de cada renglón de desperdicio.'); return; }
  if(arSuma(k)){
    if(!(num(v('pliegosPT'))>0)){ msg('Indica cuántos pliegos lleva el producto.'); return; }
    if(mermas.some(m=>m.unidad==='pliegos' && !(num(m.pliego)<=num(v('pliegosPT'))))){ msg('Hay malos en un pliego que el producto no lleva. Revisa cuántos pliegos lleva.'); return; }
  }
  if(mermas.some(m=>m.causa===AR_OTRA && !m.detalle)){ msg('Describe en el detalle la causa marcada como Otra.'); return; }
  if(!v('equipo') || !v('ot')){ msg('Escribe equipo y OT.'); return; }
  const ahora = new Date().toISOString();
  const rec = {area:k, fecha:v('fecha'), turno:v('turno'), equipo:v('equipo'), ot:v('ot'), componente:v('componente'), operador:v('operador'),
    medidas:arLeerMedidas(k), pliegosPT:arSuma(k) ? num(v('pliegosPT')) : '', ...(arSuma(k) ? arLeerCierre(k) : {}), mermas:mermas.map(m=>({...m, cant:num(m.cant)})),
    usuario:previo ? previo.usuario : session.user, por:session.label, creado:previo ? previo.creado : ahora, actualizado:ahora};
  const id = arId(rec), choque = arReportes.find(r=>r.id===id && r.id!==arEditando[k]);
  if(choque && !arPuedeCorregir(choque)){ msg(`Esa orden ya la registró ${escapeHtml(choque.por)} para este turno y equipo. Pide a tu supervisor que la corrija.`); return; }
  if(choque && !confirm(`Ya hay un reporte de la OT ${rec.ot} en ${rec.equipo}, turno ${rec.turno}, ese día. ¿Reemplazarlo con lo que escribiste?`)) return;
  try{
    await db.doc('areas_reportes/'+id).set(rec);
    if(previo && previo.id!==id) await arBorrar(previo);
    arLimpiar(k, true);
    msg(`✓ OT ${escapeHtml(rec.ot)} guardada: ${arTexto(rec)}${arSuma(k) && mermas.length ? `. ${arDesglose([rec])[0].pliegos.slice(0,3).map(p=>`Pliego ${escapeHtml(p.pliego)}: ${arFmt(p.total)}`).join(', ')}${num(rec.pliegosPT)>3?'…':''}` : ''}.`, 'desp-ok');
  }catch(err){ msg('No se pudo guardar: '+escapeHtml(err && err.message ? err.message : err)); }
}
// Se marca como eliminado, no se borra, para que también se quite al consolidar en otro equipo
function arBorrar(r){ const {id, ...d} = r; return db.doc('areas_reportes/'+id).set({...d, borrado:true, actualizado:new Date().toISOString()}); }
function arEditar(id){
  const r = arReportes.find(x=>x.id===id); if(!r) return; const k = r.area;
  arLimpiar(k); arEditando[k] = id; arPintarMedidas(k, r.medidas);
  if(arEl(k,'equipo').tagName==='SELECT' && ![...arEl(k,'equipo').options].some(o=>o.value===r.equipo)) arEl(k,'equipo').add(new Option(r.equipo, r.equipo));
  ['fecha','turno','equipo','ot','componente','pliegosPT','operador'].forEach(x=>{ arEl(k,x).value = r[x]??''; });
  arPintarMermas(k, r.mermas, {ronda:r.ronda||{}, recibidos:r.recibidos||{}});
  arEl(k,'editando').textContent = `Corrigiendo la OT ${r.ot} del ${fmtDate(r.fecha)}.`;
  arEl(k,'editando').style.display = arEl(k,'cancelar').style.display = '';
  arEl(k,'guardar').textContent = 'Guardar corrección';
  arEl(k,'form').scrollIntoView({behavior:'smooth', block:'start'});
}

/* ---------- configuración ---------- */
async function guardarConfigArea(k){
  const lineas = (x)=>[...new Set(arEl(k,x).value.split('\n').map(s=>s.trim()).filter(Boolean))];
  const causas = lineas('cCausas'); if(!causas.length){ alert('Deja al menos una causa.'); return; }
  if(!db){ alert('Sin base de datos en este dispositivo. Recarga la página.'); return; }
  try{
    await db.doc('areas_config/'+k).set({equipos:lineas('cEquipos'), causas, responsables:lineas('cResp'), unidades:[...new Set([arEl(k,'cUnidad').value, arEl(k,'cUnidad2').value].filter(Boolean))], meta:arEl(k,'cMeta').value, actualizado:new Date().toISOString()});
    alert('Configuración de '+arNombre(k)+' guardada.');
  }catch(err){ alert('No se pudo guardar la configuración.'); }
}

/* ---------- Pareto, casos y reportes ---------- */
function arRegistros(k){
  const a = arEl(k,'dia').value, de = addDays(a, 1-(+arEl(k,'dias').value)), eq = arEl(k,'filtroEquipo').value, tu = arEl(k,'filtroTurno').value;
  return {de, a, regs:arReportes.filter(r=>r.area===k && r.fecha>=de && r.fecha<=a && (!eq || r.equipo===eq) && (!tu || r.turno===tu))};
}
// Último RCA abierto desde esta causa y equipo
const arRca = (k, causa, equipo)=>rcaCases.filter(r=>r.areaCaso && r.areaCaso.area===k && r.areaCaso.causa===causa && r.areaCaso.equipo===equipo)
  .sort((x,y)=>(!!x.cierre-!!y.cierre) || String(y.createdAt).localeCompare(x.createdAt))[0];
const arPuedeRca = ()=>pdPuedeRca() && !session.area;

function renderAreas(){ if(!session) return; Object.keys(AREAS).forEach(renderArea); renderResumenAreas(); renderMaquinas(); }
// Pestañas de máquina: las configuradas y las que ya tengan reportes; el número son sus registros del periodo
function arPintarMaquinas(k, c, propios){
  const lista = [...new Set([...c.equipos, ...propios.map(r=>r.equipo)])], sel = arEl(k,'filtroEquipo');
  if(sel.value && !lista.includes(sel.value)) sel.value = '';
  const elegida = sel.value; sel.value = '';
  const todos = arRegistros(k).regs; sel.value = elegida;
  const foco = document.activeElement && document.activeElement.closest('#ar_'+k+'_maquinas') ? document.activeElement.dataset.maquina : null;
  arEl(k,'maquinas').innerHTML = ['', ...lista].map(m=>`<button type="button" class="${m===elegida?'active':''}" aria-pressed="${m===elegida}" data-maquina="${escapeHtml(m)}">${m?escapeHtml(m):'Todas'} <small>${todos.filter(r=>!m || r.equipo===m).length}</small></button>`).join('') +
    (lista.length ? '' : `<span class="note">Falta la lista de máquinas.${arPuedeConfigurar()?' Agrégala en ⚙ Configurar.':''}</span>`);
  arEl(k,'verMaq').textContent = elegida ? ' · '+elegida : '';
  if(foco!=null) [...arEl(k,'maquinas').querySelectorAll('button')].filter(b=>b.dataset.maquina===foco).forEach(b=>b.focus());
}
function arElegirMaquina(k, m){
  arEl(k,'filtroEquipo').value = m;
  // al registrar, la máquina ya viene elegida
  if(!arEditando[k] && (!m || arCfg(k).equipos.includes(m))) arEl(k,'equipo').value = m;
  renderArea(k);
}

function renderArea(k){
  const c = arCfg(k), propios = arReportes.filter(r=>r.area===k);
  arEl(k,'cfgCaja').style.display = arPuedeConfigurar() ? '' : 'none';
  if(!arDiaElegido[k]) arEl(k,'dia').value = propios.map(r=>r.fecha).sort().pop() || arHoyProduccion();
  arPintarMaquinas(k, c, propios);
  const {de, a, regs} = arRegistros(k), suma = arSuma(k), medida = arEl(k,'medida').value, enKg = medida==='kg', enTotal = medida===AR_TOTAL, u = enTotal ? 'pliegos' : medida, unidades = [...new Set(regs.flatMap(r=>arUnidadesDe(r)))];
  // desperdicio en la medida elegida; en kg entran las dos unidades porque ya son comparables
  const medir = (r, m)=> enKg ? arKg(r, m.unidad, num(m.cant)) : enTotal ? arEnPliegos(r, m) : (m.unidad===u ? num(m.cant) : 0);
  const sinPeso = enKg ? regs.filter(r=>r.mermas.some(m=>medir(r,m)==null)).length : 0;
  const otras = unidades.filter(x=>!c.unidades.includes(x));
  const sinN = suma ? regs.filter(r=>arCant(r,AR_PT)>0 && !(num(r.pliegosPT)>0)).length : 0;
  const avisos = [];
  if(!arConfigs[k]) avisos.push('Las causas son una <b>propuesta por validar</b> y falta la lista de equipos.'+(arPuedeConfigurar()?' Ajústalas en <b>⚙ Configurar</b>, al final de esta pestaña.':''));
  if(sinPeso) avisos.push(`<b>${sinPeso} reporte(s) con desperdicio sin peso por pieza</b> no se suman completos en kg.`);
  if(sinN) avisos.push(`<b>${sinN} reporte(s) con PT malo no dicen cuántos pliegos lleva el producto</b> y su PT no entra en el total. Agrégalo con Corregir.`);
  if(otras.length) avisos.push(`Hay reportes capturados en ${escapeHtml(otras.join(' y '))}, que ya no es unidad del área y no se suma aquí.`);
  arEl(k,'aviso').innerHTML = avisos.map(t=>`<div class="desp-warn">${t}</div>`).join('');

  const porCausa = {}, cruz = {};
  let mal = 0;
  regs.forEach(r=>r.mermas.forEach(m=>{ const n = medir(r,m); if(!n) return; mal += n;
    porCausa[m.causa] = (porCausa[m.causa]||0)+n;
    const q = m.causa+'|'+r.equipo; (cruz[q] = cruz[q]||{causa:m.causa, equipo:r.equipo, n:0, ids:new Set(), detalles:[]}).n += n; cruz[q].ids.add(r.id); if(m.detalle) cruz[q].detalles.push(m.detalle); }));
  const meta = c.meta==='' ? null : num(c.meta), eqs = new Set(regs.map(r=>r.equipo));
  const kpi=(l,v,col)=>`<div class="desp-kpi"><div class="v" style="${col?'color:'+col:''}">${v}</div><div class="l">${l}</div></div>`;
  const colorPct = (p)=> p==null||meta==null?'':(p>meta?'#BF1F1F':'#2E7D46'), txtMeta = meta!=null?` · meta ${meta}%`:'';
  const cant = (x)=>regs.reduce((s,r)=>s+arCant(r,x),0), fin = (arEl(k,'filtroEquipo').value ? '' : kpi('Equipos con registro', c.equipos.length?`${c.equipos.filter(e=>eqs.has(e)).length} de ${c.equipos.length}`:eqs.size)) + kpi('Registros', regs.length);
  if(suma){
    const total = regs.reduce((s,r)=>s+r.mermas.reduce((x,m)=>x+(arEnPliegos(r,m)||0),0),0), p = arPct(regs,AR_TOTAL);
    arEl(k,'kpis').innerHTML = kpi('Pliegos malos en la corrida', arFmt(cant('pliegos'))) + kpi('Piezas de PT malas', arFmt(cant(AR_PT))) +
      kpi('Suma de todos los pliegos', arFmt(total)) + kpi('% de desperdicio en pliegos (malos ÷ buenos + malos)'+txtMeta, p==null?'—':p.toFixed(2)+'%', colorPct(p)) + fin;
  } else arEl(k,'kpis').innerHTML = c.unidades.map(x=>{ const p = arPct(regs,x);
    return kpi('Desperdicio en '+escapeHtml(x), arFmt(cant(x))) + kpi(`% en ${escapeHtml(x)} (malas ÷ buenas + malas)`+txtMeta, p==null?'—':p.toFixed(2)+'%', colorPct(p)); }).join('') + fin;
  if(suma){
    const ots = arDesglose(regs), previa = arEl(k,'otRonda').value, o = ots.find(x=>x.ot===previa) || ots[0];
    arEl(k,'otRonda').innerHTML = o ? arOpciones(ots.map(x=>x.ot), o.ot) : '<option value="">Sin reportes</option>';
    arEl(k,'desglose').innerHTML = `<thead><tr><th>Pliego</th><th>Malos en la corrida</th><th>+ PT malo</th><th>= Desperdicio del pliego</th><th>Ronda: quedaron</th><th>PT bueno</th><th>Recibidos</th><th>Cuadre</th></tr></thead><tbody>` + (o ? o.pliegos.map(f=>`<tr><td>Pliego ${escapeHtml(f.pliego)}</td><td>${arFmt(f.sueltos)}</td><td>${arFmt(o.pt)}</td><td><b>${arFmt(f.total)}</b></td><td>${f.queda===''?'—':f.queda===0?'0 · <b>se terminó</b>':arFmt(f.queda)}</td><td>${arFmt(o.buenos)}</td><td>${f.recibidos===''?'—':arFmt(f.recibidos)}</td><td${f.sinExplicar?' style="color:#BF1F1F;font-weight:bold"':''}>${f.sinExplicar===''?'—':arTxtCuadre(f.sinExplicar)}</td></tr>`).join('') : '<tr><td colspan="8" style="text-align:center;color:var(--muted)">Sin reportes en este periodo</td></tr>') + '</tbody>' +
      (o ? `<tfoot><tr><td colspan="3" class="note">Suma de todos los pliegos</td><td class="note">${arFmt(o.pliegos.reduce((s,f)=>s+f.total,0))}</td><td colspan="4" class="note">Recibidos = PT bueno + PT malo + malos en la corrida + ronda</td></tr></tfoot>` : '');
  }
  const otraCon = !mal && !enTotal && c.unidades.find(x=>x!==u && regs.some(r=>arCant(r,x)>0));
  const barras = Object.entries(porCausa).map(([label,count])=>({label:label===AR_OTRA?'Otra':label, count})).sort((x,y)=>y.count-x.count);
  arEl(k,'paretoTxt').textContent = (de===a ? fmtDate(a) : `Del ${fmtDate(de)} al ${fmtDate(a)}`) + (mal ? `. Empieza por ${barras[0].label.toLowerCase()}: ${arFmt(barras[0].count)} ${u}, ${(barras[0].count/mal*100).toFixed(0)}% del desperdicio.` : otraCon ? `. Sin desperdicio en ${u}, pero sí en ${otraCon}: cámbialo en Medir en.` : '. Sin desperdicio reportado.');
  arEl(k,'pareto').innerHTML = paretoSVGn(barras);

  const casos = Object.values(cruz).sort((x,y)=>y.n-x.n).slice(0,10);
  arEl(k,'casos').innerHTML = `<thead><tr><th>#</th><th>Causa</th><th>Equipo</th><th>${escapeHtml(u)}</th><th>% del total</th><th>Órdenes</th><th>RCA, acción y responsable</th></tr></thead><tbody>` + (casos.map((x,i)=>{
    const r = arRca(k, x.causa, x.equipo);
    const seg = r ? `${pdEstadoPill(estadoAvanceRca(r))} <b>${escapeHtml(r.folio)}</b><br><span class="note">${escapeHtml(r.accion||'Sin acción')} · ${escapeHtml(r.responsable||'Sin responsable')}${r.compromiso?' · '+fmtDate(r.compromiso):''}</span> ` : '';
    return `<tr${i<3?' style="font-weight:bold"':''}><td>${i+1}</td><td>${escapeHtml(x.causa)}</td><td>${escapeHtml(x.equipo)}</td><td>${arFmt(x.n)}</td><td>${(x.n/mal*100).toFixed(0)}%</td><td>${x.ids.size}</td><td>${seg}${(!r || r.cierre) ? (arPuedeRca()?`<button class="btn small" type="button" data-arrca="${i}">Abrir RCA</button>`:(r?'':'Sin RCA')) : ''}</td></tr>`; }).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--muted)">Sin desperdicio en este periodo</td></tr>') + '</tbody>';
  arEl(k,'casos').querySelectorAll('[data-arrca]').forEach(b=>b.addEventListener('click', ()=>rcaDesdeArea(k, casos[+b.dataset.arrca], u)));

  arEl(k,'tabla').innerHTML = `<thead><tr><th>Día</th><th>Turno</th><th>Equipo</th><th>OT</th><th>Operador</th><th>Buenas</th><th>Desperdicio</th><th>Causas</th><th></th></tr></thead><tbody>` + ([...regs].sort((x,y)=>y.fecha.localeCompare(x.fecha) || String(y.actualizado).localeCompare(x.actualizado)).map(r=>{
    const linea = (f)=>arUnidadesDe(r).map(f).filter(Boolean).join('<br>'), una = arUnidadesDe(r).length<2;
    return `<tr><td>${fmtDate(r.fecha)}</td><td>${escapeHtml(r.turno)}</td><td>${escapeHtml(r.equipo)}</td><td>${escapeHtml(r.ot)}${r.componente?'<br><span class="note">'+escapeHtml(r.componente)+'</span>':''}</td><td>${escapeHtml(r.operador)}</td><td>${linea(x=>(r.medidas[x]||{buenas:''}).buenas!=='' && `${arFmt(r.medidas[x].buenas)} ${escapeHtml(x)}`)}</td><td>${linea(x=>{ const n = arCant(r,x), kg = x==='kg' ? null : arKg(r,x,n); return `${arFmt(n)} ${escapeHtml(x)}${kg!=null?` <span class="note">(${arFmt(kg)} kg)</span>`:''}`; })}</td><td>${r.mermas.map(m=>`${escapeHtml(m.causa)}: ${arFmt(m.cant)}${m.pliego?' del pliego '+escapeHtml(m.pliego):una?'':' '+escapeHtml(m.unidad)}${m.detalle?' <span class="note">'+escapeHtml(m.detalle)+'</span>':''}`).join('<br>')||'Sin desperdicio'}</td><td style="white-space:nowrap">${arPuedeCorregir(r)?`<button class="btn secondary small" type="button" data-ared="${escapeHtml(r.id)}">Corregir</button> <button class="btn danger small" type="button" data-ardel="${escapeHtml(r.id)}">Eliminar</button>`:''}</td></tr>`; }).join('') || '<tr><td colspan="9" style="text-align:center;color:var(--muted)">Sin reportes en este periodo</td></tr>') + '</tbody>';
  arEl(k,'tabla').querySelectorAll('[data-ared]').forEach(b=>b.addEventListener('click', ()=>arEditar(b.dataset.ared)));
  arEl(k,'tabla').querySelectorAll('[data-ardel]').forEach(b=>b.addEventListener('click', async ()=>{ const r = arReportes.find(x=>x.id===b.dataset.ardel); if(r && confirm(`¿Eliminar el reporte de la OT ${r.ot}?`)) try{ await arBorrar(r); if(arEditando[k]===r.id) arLimpiar(k); }catch(e){ alert('No se pudo eliminar.'); } }));
}

// Comparativo en Resumen: últimos 7 días de producción de cada área
function renderResumenAreas(){
  const a = arHoyProduccion(), de = addDays(a,-6), medir = (r,m,u)=> u===AR_TOTAL ? arEnPliegos(r,m) : (m.unidad===u ? num(m.cant) : 0);
  document.getElementById('resumenAreas').innerHTML = `<thead><tr><th>Área</th><th>Reportes</th><th>Unidad</th><th>Desperdicio</th><th>%</th><th>Causa mayor</th><th>Último reporte</th></tr></thead><tbody>` + Object.keys(AREAS).map(k=>{
    const us = arSuma(k) ? [AR_TOTAL] : arCfg(k).unidades, propios = arReportes.filter(r=>r.area===k), regs = propios.filter(r=>r.fecha>=de && r.fecha<=a), ult = propios.map(r=>r.fecha).sort().pop();
    return us.map((u,i)=>{
      const g = {}; regs.forEach(r=>r.mermas.forEach(m=>{ const n = medir(r,m,u); if(n) g[m.causa]=(g[m.causa]||0)+n; }));
      const top = Object.entries(g).sort((x,y)=>y[1]-x[1])[0], p = arPct(regs,u), junta = (t)=> i ? '' : `<td rowspan="${us.length}">${t}</td>`;
      return `<tr>${junta(`<b>${arNombre(k)}</b>`)}${junta(regs.length)}<td>${escapeHtml(u)}</td><td>${regs.length?arFmt(Object.values(g).reduce((s,n)=>s+n,0)):'—'}</td><td>${p==null?'—':p.toFixed(2)+'%'}</td><td>${top?escapeHtml(top[0]):'—'}</td>${junta(ult?fmtDate(ult):'Sin reportes')}</tr>`; }).join(''); }).join('') + '</tbody>';
}

function rcaDesdeArea(k, x, u){
  limpiarFormRca();
  document.getElementById('formRca').dataset.areaCaso = JSON.stringify({area:k, causa:x.causa, equipo:x.equipo});
  const set = (id,v)=>{ document.getElementById(id).value = v || ''; };
  const maq = arNombre(k)+' · '+x.equipo; arAsegurarOpcion('rf_maquina', maq);
  arCfg(k).responsables.forEach(r=>arAsegurarOpcion('rf_responsable', r));
  set('rf_folio', siguienteFolio()); set('rf_fecha', ymdLocal(new Date())); set('rf_maquina', maq); set('rf_origen', 'Merma');
  set('rf_problema', `${x.causa} en ${maq}: ${arFmt(x.n)} ${u} de desperdicio en ${x.ids.size} orden(es)`);
  set('rf_causa', [...new Set(x.detalles)].join('\n'));
  const v = document.getElementById('rf_vinculo'); v.style.display='block';
  v.innerHTML = `🔗 Viene del Pareto de <b>${arNombre(k)}</b>. Completa los 5 porqués, la acción, el responsable y la fecha compromiso.`;
  irARca();
}
function arAsegurarOpcion(id, v){ const s = document.getElementById(id); if(v && ![...s.options].some(o=>o.value===v)) s.add(new Option(v, v)); }

/* ---------- archivos ---------- */
async function arArchivo(tipo, nombre, siRuta, siDato, extra={}){
  const docs = {...extra};
  for(const col of ['areas_reportes','areas_config','cuentas']){ const s = await db.collection(col).get(); s.docs.forEach(d=>{ const ruta = col+'/'+d.id; if(siRuta(ruta) && siDato(d.data())) docs[ruta] = d.data(); }); }
  await offerDownload(nombre, new Blob([JSON.stringify({app:'papel_metrocolor', tipo, fecha:new Date().toISOString(), docs})], {type:'application/json'}));
}
async function arPreparar(k){
  if(!Object.values(cuentas).some(c=>c.area===k)){ alert('Primero registra en Usuarios a las personas de '+arNombre(k)+' con el área "Solo '+arNombre(k)+'".'); return; }
  const {...cfg} = arCfg(k);
  await arArchivo('equipo_area', 'Preparar_equipo_'+k+'.json', ruta=>ruta.startsWith('cuentas/'), d=>d.area===k, {['areas_config/'+k]:cfg});
}
async function exportArea(k){
  const {de, a, regs} = arRegistros(k), suma = arSuma(k);
  if(!regs.length){ alert('No hay reportes en este periodo.'); return; }
  const det = [['Día de producción','Turno','Equipo','OT','Componente','Operador','Causa','Detalle','Desperdicio','Unidad','Peso por pieza (g)','Desperdicio kg','Pliego','Pliegos del producto','Total en pliegos']];
  const rep = [['Día de producción','Turno','Equipo','OT','Componente','Operador','Unidad','Buenas','Desperdicio','% desperdicio','Capturó']];
  const ord = [...regs].sort((x,y)=>x.fecha.localeCompare(y.fecha)); let fila = 1;
  ord.forEach(r=>{
    r.mermas.forEach(m=>{ fila++; const kg = arKg(r, m.unidad, m.cant), g = (r.medidas[m.unidad]||{}).gramos; det.push([r.fecha,r.turno,r.equipo,r.ot,r.componente,r.operador,m.causa,m.detalle,m.cant,m.unidad, g?num(g):'', kg==null?'':{t:'n', v:kg, f:m.unidad==='kg'?`I${fila}`:`I${fila}*K${fila}/1000`}, m.pliego||'', r.pliegosPT||'', suma && arEnPliegos(r,m)!=null ? {t:'n', v:arEnPliegos(r,m), f:m.unidad===AR_PT?`I${fila}*N${fila}`:`I${fila}`} : '']); });
    arUnidadesDe(r).forEach(u=>{ const n = rep.length+1, m = arCant(r,u), x = (r.medidas[u]||{buenas:''}).buenas, t = m+num(x);
      rep.push([r.fecha,r.turno,r.equipo,r.ot,r.componente,r.operador,u,x===''?'':num(x),m,x==='' || !t?'':{t:'n', v:m/t, f:`IFERROR(I${n}/(H${n}+I${n}),0)`, z:'0.00%'},r.por]); });
  });
  const g = {}; ord.forEach(r=>r.mermas.forEach(m=>{ const q = m.causa+'|'+m.unidad; (g[q]=g[q]||{c:m.causa,u:m.unidad,n:0,kg:0}).n += m.cant; g[q].kg += arKg(r,m.unidad,m.cant)||0; }));
  const par = [['Causa','Unidad','Desperdicio','% del total de la unidad','Desperdicio kg']], lis = Object.values(g).sort((x,y)=>x.u.localeCompare(y.u) || y.n-x.n), R = (c)=>`Detalle!$${c}$2:$${c}$${Math.max(fila,2)}`;
  lis.forEach((x,i)=>{ const n=i+2, tot = lis.filter(y=>y.u===x.u).reduce((s,y)=>s+y.n,0);
    par.push([x.c, x.u, {t:'n', v:x.n, f:`SUMIFS(${R('I')},${R('G')},A${n},${R('J')},B${n})`}, {t:'n', v:x.n/tot, f:`C${n}/SUMIF($B$2:$B$${lis.length+1},B${n},$C$2:$C$${lis.length+1})`, z:'0.0%'}, {t:'n', v:x.kg, f:`SUMIFS(${R('L')},${R('G')},A${n},${R('J')},B${n})`}]); });
  const wb = XLSX.utils.book_new(), add = (n,filas,w)=>{ const ws = XLSX.utils.aoa_to_sheet(filas); ws['!cols']=w.map(x=>({wch:x})); XLSX.utils.book_append_sheet(wb, ws, n); };
  if(suma){
    const t = {}; ord.forEach(r=>r.mermas.forEach(m=>{ t[m.causa]=(t[m.causa]||0)+(arEnPliegos(r,m)||0); }));
    const l = Object.entries(t).sort((x,y)=>y[1]-x[1]), suman = l.reduce((s,x)=>s+x[1],0);
    add('Pareto en pliegos', [['Causa','Pliegos (corrida + PT)','% del total']].concat(l.map(([c,n],i)=>[c, {t:'n', v:n, f:`SUMIFS(${R('O')},${R('G')},A${i+2})`}, {t:'n', v:suman?n/suman:0, f:`IFERROR(B${i+2}/SUM($B$2:$B$${l.length+1}),0)`, z:'0.0%'}])), [44,24,14]);
const f = arDesglose(ord).flatMap(o=>o.pliegos.map(x=>[o.ot, x.pliego, x.sueltos, o.pt, x.total, x.queda, o.buenos, x.recibidos, x.sinExplicar]));
    add('Ronda por pliego', [['OT','Pliego','Malos en la corrida','PT malo','Desperdicio del pliego','Ronda: quedaron','PT bueno','Recibidos','Sin explicar']].concat(f.map((x,i)=>[...x.slice(0,4), {t:'n', v:x[4], f:`C${i+2}+D${i+2}`}, x[5], x[6], x[7], x[8]==='' ? '' : {t:'n', v:x[8], f:`H${i+2}-G${i+2}-E${i+2}-F${i+2}`}])), [16,12,20,12,24,18,12,12,14]);
  }
  add(suma ? 'Pareto por unidad' : 'Pareto', par, [44,18,14,22,16]); add('Reportes', rep, [17,8,20,14,16,24,12,12,13,14,24]); add('Detalle', det, [17,8,20,14,16,24,40,40,13,18,18,16,10,14,16]);
  await offerDownload(`Desperdicio_${k}_${de}_a_${a}.xlsx`, new Blob([XLSX.write(wb,{bookType:'xlsx',type:'array'})], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
}
