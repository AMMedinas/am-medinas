/* Desperdicio reportado por las áreas que no son rotativas.
   Todas usan la misma pantalla; lo propio de cada área (equipos, causas, unidad, meta) se configura en su pestaña.
   Guarda en areas_reportes (un documento por reporte) y areas_config (uno por área). */
const AREAS = {
  prensas_planas: {l:'Prensas planas', unidad:'pliegos', causas:['Arranque y ajuste de color','Registro fuera','Variación de tono','Repinte','Manchas o suciedad en la impresión','Atasco o doble hoja en alimentador','Cambio de placa o lavado de mantilla','Papel dañado u ondulado']},
  grapa: {l:'Grapa', unidad:'ejemplares', causas:['Arranque y ajuste','Grapa faltante o mal formada','Grapa fuera de posición','Pliego faltante, repetido o invertido','Refine fuera de medida','Atasco','Material dañado del proceso anterior']},
  encolado_hotmelt: {l:'Encolado hotmelt', unidad:'ejemplares', causas:['Arranque y ajuste','Adhesivo insuficiente o lomo despegado','Exceso de adhesivo','Forro fuera de registro','Fresado de lomo deficiente','Pliego faltante, repetido o invertido','Refine fuera de medida','Atasco','Material dañado del proceso anterior']},
  embolsadoras: {l:'Embolsadoras', unidad:'ejemplares', causas:['Arranque y ajuste','Sello abierto o deficiente','Película rota o desalineada','Inserto faltante o doble','Ejemplar maltratado por atasco','Material dañado del proceso anterior']},
  dobladoras: {l:'Dobladoras', unidad:'pliegos', causas:['Arranque y ajuste','Doblez fuera de registro','Arrugas en el doblez','Doble pliego','Pliego roto o marcado','Atasco','Material dañado del proceso anterior']},
};
const AR_OTRA = 'Otra (descríbela en el detalle)';
const AR_UNIDADES = ['pliegos','hojas','ejemplares','kg'];
let arReportes = [];          // reportes de todas las áreas, sin los eliminados
let arConfigs = {};           // área -> configuración guardada
const arEditando = {};        // área -> id del reporte que se está corrigiendo
const arDiaElegido = {};      // área -> true si la fecha la eligió la persona
const arEl = (k, id)=>document.getElementById('ar_'+k+'_'+id);
const arCfg = (k)=>({equipos:[], responsables:[], meta:'', causas:AREAS[k].causas, unidad:AREAS[k].unidad, ...(arConfigs[k]||{})});
const arNombre = (k)=>AREAS[k] ? AREAS[k].l : k;
const arCant = (r)=>(r.mermas||[]).reduce((s,m)=>s+num(m.cant),0);
// Kg de una cantidad del reporte; null si no se conoce el peso
const arKg = (r, cant)=> r.unidad==='kg' ? cant : (num(r.gramos)>0 ? cant*num(r.gramos)/1000 : null);
const arId = (r)=>[r.area,r.fecha,r.turno,r.equipo,r.ot,r.componente].map(x=>normKey(x)||'0').join('-');
const arPuedeConfigurar = ()=>!!session && session.role==='administrador';
const arPuedeCorregir = (r)=>!!session && (session.role!=='operador' || r.usuario===session.user);
const arOpciones = (lista, sel, vacio)=>(vacio==null?'':`<option value="">${vacio}</option>`)+lista.map(v=>`<option value="${escapeHtml(v)}"${v===sel?' selected':''}>${escapeHtml(v)}</option>`).join('');
const arFmt = (n)=>(+n).toLocaleString('es-MX',{maximumFractionDigits:n<100?1:0});

function setupAreas(){
  const fin = document.getElementById('tab-usuarios');
  Object.keys(AREAS).forEach(k=>{
    const s = document.createElement('section'); s.className='tab'; s.id='tab-area_'+k;
    const id = (x)=>`id="ar_${k}_${x}"`, lbl = (x,t)=>`<label for="ar_${k}_${x}">${t}</label>`;
    s.innerHTML = `
    <h2 class="section">✍ ${arNombre(k)}: reportar desperdicio</h2>
    <form class="card" ${id('form')}>
      <div class="desp-ok" ${id('editando')} style="display:none"></div>
      <div class="grid cols-3">
        <div>${lbl('fecha','Día de producción (7:00 a 7:00)')}<input type="date" ${id('fecha')} required></div>
        <div>${lbl('turno','Turno')}<select ${id('turno')} required>${arOpciones(['1','2','3'],'','Selecciona…')}</select></div>
        <div>${lbl('equipo','Equipo')}<span ${id('equipoCaja')}></span></div>
        <div>${lbl('ot','OT / OP')}<input type="text" ${id('ot')} required></div>
        <div>${lbl('componente','Pliego o componente (opcional)')}<input type="text" ${id('componente')}></div>
        <div>${lbl('operador','Operador')}<input type="text" ${id('operador')} required></div>
        <div><label for="ar_${k}_buenas" ${id('buenasLbl')}></label><input type="number" min="0" step="any" ${id('buenas')} required></div>
        <div ${id('gramosCaja')}><label for="ar_${k}_gramos" ${id('gramosLbl')}></label><input type="number" min="0" step="any" ${id('gramos')}></div>
      </div>
      <label ${id('mermasLbl')}></label>
      <div ${id('mermas')}></div>
      <button type="button" class="btn secondary small" ${id('mas')}>＋ Otra causa</button>
      <p class="note">Si la orden no tuvo desperdicio, guarda el reporte sin causas: también cuenta como registro.</p>
      <div class="flexend"><button type="button" class="btn secondary" ${id('cancelar')} style="display:none">Cancelar corrección</button><button type="submit" class="btn" ${id('guardar')}>Guardar reporte</button></div>
      <div ${id('msg')} role="status"></div>
    </form>
    <h2 class="section">📊 ${arNombre(k)}: Pareto y casos por atacar</h2>
    <div class="card"><div class="desp-ctrl">
      <div>${lbl('dias','Periodo')}<select ${id('dias')}><option value="1">Un día</option><option value="7" selected>7 días</option><option value="30">30 días</option></select></div>
      <div>${lbl('dia','Termina el día')}<input type="date" ${id('dia')}></div>
      <div>${lbl('filtroEquipo','Equipo')}<select ${id('filtroEquipo')}></select></div>
      <div>${lbl('filtroTurno','Turno')}<select ${id('filtroTurno')}>${arOpciones(['1','2','3'],'','Todos')}</select></div>
      <div>${lbl('medida','Medir en')}<select ${id('medida')}></select></div>
    </div></div>
    <div ${id('aviso')}></div>
    <div class="desp-kpis" ${id('kpis')}></div>
    <div class="chart-wrap"><h3>Pareto por causa</h3><p class="note" ${id('paretoTxt')} style="margin:0 0 6px"></p><div ${id('pareto')}></div></div>
    <div class="chart-wrap"><h3>Casos por atacar: causa y equipo</h3><div class="tablewrap"><table ${id('casos')}></table></div></div>
    <h2 class="section">Reportes del periodo</h2>
    <div class="tablewrap"><table ${id('tabla')}></table></div>
    <div class="flexend"><button type="button" class="btn secondary" ${id('excel')}>⬇ Exportar a Excel</button><button type="button" class="btn" ${id('enviar')}>⬇ Archivo para consolidar</button></div>
    <p class="note">El archivo para consolidar trae todos los reportes del área guardados en este equipo. El administrador lo abre con <b>⬆ Cargar respaldo</b> y se suma sin duplicar.</p>
    <details class="card" ${id('cfgCaja')} style="margin-top:12px"><summary style="cursor:pointer;font-weight:bold;color:var(--teal)">⚙ Configurar ${arNombre(k)}</summary>
      <form ${id('cfg')}>
        <div class="grid cols-2">
          <div>${lbl('cEquipos','Equipos (uno por renglón)')}<textarea rows="5" ${id('cEquipos')}></textarea></div>
          <div>${lbl('cCausas','Causas de desperdicio (una por renglón)')}<textarea rows="5" ${id('cCausas')}></textarea></div>
          <div>${lbl('cResp','Responsables para RCA (uno por renglón: Nombre · Puesto)')}<textarea rows="3" ${id('cResp')}></textarea></div>
          <div>${lbl('cUnidad','Unidad en que se cuenta')}<select ${id('cUnidad')}>${arOpciones(AR_UNIDADES)}</select>
            ${lbl('cMeta','Meta de desperdicio en % (opcional)')}<input type="number" min="0" max="100" step="any" ${id('cMeta')}></div>
        </div>
        <div class="flexend"><button type="submit" class="btn">Guardar configuración</button></div>
      </form>
      <p class="note">Para que otra computadora o tableta capture esta área, descarga el archivo y ábrelo allá con <b>⬆ Cargar respaldo</b>. Lleva la configuración y solo los usuarios de ${arNombre(k)}, sin datos de rotativas.</p>
      <button type="button" class="btn secondary small" ${id('preparar')}>⬇ Archivo para preparar otro equipo</button>
    </details>`;
    fin.before(s);
    const on = (x, ev, fn)=>arEl(k,x).addEventListener(ev, fn);
    on('form','submit', e=>{ e.preventDefault(); guardarReporteArea(k); });
    on('mas','click', ()=>arAgregarMerma(k));
    on('cancelar','click', ()=>arLimpiar(k));
    ['dias','filtroEquipo','filtroTurno','medida'].forEach(x=>on(x,'change', ()=>renderArea(k)));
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

function subscribeAreas(){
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
  const c = arCfg(k), u = c.unidad;
  const antes = arEl(k,'equipo') ? arEl(k,'equipo').value : '';
  arEl(k,'equipoCaja').innerHTML = c.equipos.length
    ? `<select id="ar_${k}_equipo" required>${arOpciones([...new Set([...c.equipos, ...(antes?[antes]:[])])], antes, 'Selecciona…')}</select>`
    : `<input type="text" id="ar_${k}_equipo" required placeholder="Escribe el equipo" value="${escapeHtml(antes)}">`;
  arEl(k,'buenasLbl').textContent = u==='kg' ? 'Kg buenos' : `Cantidad buena (${u})`;
  arEl(k,'gramosLbl').textContent = `Peso de cada pieza en gramos (opcional, convierte ${u} a kg)`;
  arEl(k,'gramosCaja').style.display = u==='kg' ? 'none' : '';
  arEl(k,'mermasLbl').textContent = `Desperdicio por causa (${u})`;
  const m = arEl(k,'medida').value;
  arEl(k,'medida').innerHTML = arOpciones(u==='kg' ? ['kg'] : [u,'kg'], m);
  // conserva las causas ya escritas en el formulario
  const filas = arLeerMermas(k); arEl(k,'mermas').innerHTML=''; (filas.length?filas:[{}]).forEach(f=>arAgregarMerma(k,f));
  arEl(k,'cEquipos').value = c.equipos.join('\n'); arEl(k,'cCausas').value = c.causas.join('\n'); arEl(k,'cResp').value = c.responsables.join('\n');
  arEl(k,'cUnidad').value = u; arEl(k,'cMeta').value = c.meta;
}
function arAgregarMerma(k, m={}){
  const causas = [...arCfg(k).causas, AR_OTRA]; if(m.causa && !causas.includes(m.causa)) causas.push(m.causa);
  const d = document.createElement('div'); d.className='ar-merma';
  d.innerHTML = `<select aria-label="Causa">${arOpciones(causas, m.causa, 'Causa…')}</select><input type="number" min="0" step="any" aria-label="Cantidad" placeholder="Cantidad" value="${escapeHtml(m.cant??'')}"><input type="text" aria-label="Detalle" placeholder="Detalle: qué se vio (opcional)" value="${escapeHtml(m.detalle||'')}"><button type="button" class="btn danger small" aria-label="Quitar causa">✕</button>`;
  d.querySelector('button').addEventListener('click', ()=>{ d.remove(); if(!arEl(k,'mermas').children.length) arAgregarMerma(k); });
  arEl(k,'mermas').appendChild(d);
}
function arLeerMermas(k){
  return [...arEl(k,'mermas').children].map(d=>{ const [c,n,t]=d.querySelectorAll('select,input'); return {causa:c.value, cant:n.value, detalle:t.value.trim()}; })
    .filter(m=>m.causa || m.cant || m.detalle);
}
function arHoyProduccion(){ return ymdLocal(new Date(Date.now()-7*3600000)); }
function arLimpiar(k, conservar){
  delete arEditando[k];
  // tras guardar se conservan día, turno, equipo y operador: lo normal es reportar varias órdenes seguidas
  if(!conservar){ arEl(k,'fecha').value = arHoyProduccion(); arEl(k,'turno').value=''; arEl(k,'equipo').value=''; arEl(k,'operador').value = session && session.role==='operador' ? session.label : ''; }
  ['ot','componente','buenas','gramos'].forEach(x=>arEl(k,x).value='');
  arEl(k,'mermas').innerHTML=''; arAgregarMerma(k);
  arEl(k,'editando').style.display = arEl(k,'cancelar').style.display = 'none';
  arEl(k,'guardar').textContent = 'Guardar reporte';
  arEl(k,'msg').innerHTML='';
}
async function guardarReporteArea(k){
  const msg = (t, c='desp-err')=>{ arEl(k,'msg').innerHTML = `<div class="${c}">${t}</div>`; };
  const v = (x)=>arEl(k,x).value.trim(), c = arCfg(k), previo = arReportes.find(r=>r.id===arEditando[k]);
  if(!db){ msg('Sin base de datos en este dispositivo. Recarga la página.'); return; }
  const mermas = arLeerMermas(k);
  if(mermas.some(m=>!m.causa || !(num(m.cant)>0))){ msg('Cada renglón de desperdicio necesita causa y cantidad mayor a cero.'); return; }
  if(mermas.some(m=>m.causa===AR_OTRA && !m.detalle)){ msg('Describe en el detalle la causa marcada como Otra.'); return; }
  if(!v('equipo') || !v('ot') || !v('operador')){ msg('Escribe equipo, OT y operador.'); return; }
  const ahora = new Date().toISOString();
  const rec = {area:k, fecha:v('fecha'), turno:v('turno'), equipo:v('equipo'), ot:v('ot'), componente:v('componente'), operador:v('operador'),
    unidad:previo ? previo.unidad : c.unidad, buenas:num(v('buenas')), gramos:c.unidad==='kg' ? '' : v('gramos'), mermas:mermas.map(m=>({...m, cant:num(m.cant)})),
    usuario:previo ? previo.usuario : session.user, por:session.label, creado:previo ? previo.creado : ahora, actualizado:ahora};
  const id = arId(rec), choque = arReportes.find(r=>r.id===id && r.id!==arEditando[k]);
  if(choque && !arPuedeCorregir(choque)){ msg(`Esa orden ya la reportó ${escapeHtml(choque.por)} para este turno y equipo. Pide a tu supervisor que la corrija.`); return; }
  if(choque && !confirm(`Ya hay un reporte de la OT ${rec.ot} en ${rec.equipo}, turno ${rec.turno}, ese día. ¿Reemplazarlo con lo que escribiste?`)) return;
  try{
    await db.doc('areas_reportes/'+id).set(rec);
    if(previo && previo.id!==id) await arBorrar(previo);
    arLimpiar(k, true);
    msg(`✓ OT ${escapeHtml(rec.ot)} guardada: ${arFmt(arCant(rec))} ${rec.unidad} de desperdicio.`, 'desp-ok');
  }catch(err){ msg('No se pudo guardar: '+escapeHtml(err && err.message ? err.message : err)); }
}
// Se marca como eliminado, no se borra, para que también se quite al consolidar en otro equipo
function arBorrar(r){ const {id, ...d} = r; return db.doc('areas_reportes/'+id).set({...d, borrado:true, actualizado:new Date().toISOString()}); }
function arEditar(id){
  const r = arReportes.find(x=>x.id===id); if(!r) return; const k = r.area;
  arLimpiar(k); arEditando[k] = id;
  if(arEl(k,'equipo').tagName==='SELECT' && ![...arEl(k,'equipo').options].some(o=>o.value===r.equipo)) arEl(k,'equipo').add(new Option(r.equipo, r.equipo));
  ['fecha','turno','equipo','ot','componente','operador','buenas','gramos'].forEach(x=>{ arEl(k,x).value = r[x]??''; });
  arEl(k,'mermas').innerHTML=''; (r.mermas.length?r.mermas:[{}]).forEach(m=>arAgregarMerma(k,m));
  arEl(k,'editando').textContent = `Corrigiendo la OT ${r.ot} del ${fmtDate(r.fecha)}, capturada en ${r.unidad}.`;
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
    await db.doc('areas_config/'+k).set({equipos:lineas('cEquipos'), causas, responsables:lineas('cResp'), unidad:arEl(k,'cUnidad').value, meta:arEl(k,'cMeta').value, actualizado:new Date().toISOString()});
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

function renderAreas(){ if(!session) return; Object.keys(AREAS).forEach(renderArea); renderResumenAreas(); }
function renderArea(k){
  const c = arCfg(k), propios = arReportes.filter(r=>r.area===k);
  arEl(k,'cfgCaja').style.display = arPuedeConfigurar() ? '' : 'none';
  if(!arDiaElegido[k]) arEl(k,'dia').value = propios.map(r=>r.fecha).sort().pop() || arHoyProduccion();
  const eqSel = arEl(k,'filtroEquipo').value;
  arEl(k,'filtroEquipo').innerHTML = arOpciones([...new Set([...c.equipos, ...propios.map(r=>r.equipo)])].sort(), eqSel, 'Todos');
  const {de, a, regs} = arRegistros(k), enKg = arEl(k,'medida').value==='kg', u = enKg ? 'kg' : c.unidad;
  // cantidad en la medida elegida; null si el reporte no se puede expresar así
  const medir = (r, cant)=> enKg ? arKg(r, cant) : (r.unidad===c.unidad ? cant : null);
  const sirven = regs.filter(r=>medir(r,1)!=null), fuera = regs.length-sirven.length;
  const avisos = [];
  if(!arConfigs[k]) avisos.push('Las causas son una <b>propuesta por validar</b> y falta la lista de equipos.'+(arPuedeConfigurar()?' Ajústalas en <b>⚙ Configurar</b>, al final de esta pestaña.':''));
  if(fuera) avisos.push(enKg ? `<b>${fuera} reporte(s) sin peso por pieza</b> no se suman en kg.` : `<b>${fuera} reporte(s) capturados en otra unidad</b> no se suman aquí.`);
  arEl(k,'aviso').innerHTML = avisos.map(t=>`<div class="desp-warn">${t}</div>`).join('');

  const porCausa = {}, cruz = {};
  let mal = 0, buenas = 0;
  sirven.forEach(r=>{ buenas += medir(r, num(r.buenas)); r.mermas.forEach(m=>{ const n = medir(r, num(m.cant)); mal += n;
    porCausa[m.causa] = (porCausa[m.causa]||0)+n;
    const q = m.causa+'|'+r.equipo; (cruz[q] = cruz[q]||{causa:m.causa, equipo:r.equipo, n:0, ids:new Set(), detalles:[]}).n += n; cruz[q].ids.add(r.id); if(m.detalle) cruz[q].detalles.push(m.detalle); }); });
  const p = mal+buenas ? mal/(mal+buenas)*100 : null, meta = c.meta==='' ? null : num(c.meta), eqs = new Set(regs.map(r=>r.equipo));
  const kpi=(l,v,col)=>`<div class="desp-kpi"><div class="v" style="${col?'color:'+col:''}">${v}</div><div class="l">${l}</div></div>`;
  arEl(k,'kpis').innerHTML = kpi('Desperdicio', `${arFmt(mal)} ${u}`) +
    kpi('% de desperdicio (malas ÷ buenas + malas)'+(meta!=null?` · meta ${meta}%`:''), p==null?'—':p.toFixed(2)+'%', p==null||meta==null?'':(p>meta?'#BF1F1F':'#2E7D46')) +
    kpi(c.equipos.length?'Equipos que reportaron':'Equipos con reporte', c.equipos.length?`${c.equipos.filter(e=>eqs.has(e)).length} de ${c.equipos.length}`:eqs.size) + kpi('Reportes', regs.length);
  const barras = Object.entries(porCausa).map(([label,count])=>({label:label===AR_OTRA?'Otra':label, count})).sort((x,y)=>y.count-x.count);
  arEl(k,'paretoTxt').textContent = (de===a ? fmtDate(a) : `Del ${fmtDate(de)} al ${fmtDate(a)}`) + (mal ? `. Empieza por ${barras[0].label.toLowerCase()}: ${arFmt(barras[0].count)} ${u}, ${(barras[0].count/mal*100).toFixed(0)}% del desperdicio.` : '. Sin desperdicio reportado.');
  arEl(k,'pareto').innerHTML = paretoSVGn(barras);

  const casos = Object.values(cruz).sort((x,y)=>y.n-x.n).slice(0,10);
  arEl(k,'casos').innerHTML = `<thead><tr><th>#</th><th>Causa</th><th>Equipo</th><th>${escapeHtml(u)}</th><th>% del total</th><th>Órdenes</th><th>RCA, acción y responsable</th></tr></thead><tbody>` + (casos.map((x,i)=>{
    const r = arRca(k, x.causa, x.equipo);
    const seg = r ? `${pdEstadoPill(estadoAvanceRca(r))} <b>${escapeHtml(r.folio)}</b><br><span class="note">${escapeHtml(r.accion||'Sin acción')} · ${escapeHtml(r.responsable||'Sin responsable')}${r.compromiso?' · '+fmtDate(r.compromiso):''}</span> ` : '';
    return `<tr${i<3?' style="font-weight:bold"':''}><td>${i+1}</td><td>${escapeHtml(x.causa)}</td><td>${escapeHtml(x.equipo)}</td><td>${arFmt(x.n)}</td><td>${(x.n/mal*100).toFixed(0)}%</td><td>${x.ids.size}</td><td>${seg}${(!r || r.cierre) ? (arPuedeRca()?`<button class="btn small" type="button" data-arrca="${i}">Abrir RCA</button>`:(r?'':'Sin RCA')) : ''}</td></tr>`; }).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--muted)">Sin desperdicio en este periodo</td></tr>') + '</tbody>';
  arEl(k,'casos').querySelectorAll('[data-arrca]').forEach(b=>b.addEventListener('click', ()=>rcaDesdeArea(k, casos[+b.dataset.arrca], u)));

  arEl(k,'tabla').innerHTML = `<thead><tr><th>Día</th><th>Turno</th><th>Equipo</th><th>OT</th><th>Operador</th><th>Buenas</th><th>Desperdicio</th><th>Causas</th><th></th></tr></thead><tbody>` + ([...regs].sort((x,y)=>y.fecha.localeCompare(x.fecha) || String(y.actualizado).localeCompare(x.actualizado)).map(r=>{
    const kg = r.unidad==='kg' ? null : arKg(r, arCant(r));
    return `<tr><td>${fmtDate(r.fecha)}</td><td>${escapeHtml(r.turno)}</td><td>${escapeHtml(r.equipo)}</td><td>${escapeHtml(r.ot)}${r.componente?'<br><span class="note">'+escapeHtml(r.componente)+'</span>':''}</td><td>${escapeHtml(r.operador)}</td><td>${arFmt(r.buenas)}</td><td>${arFmt(arCant(r))} ${escapeHtml(r.unidad)}${kg!=null?`<br><span class="note">${arFmt(kg)} kg</span>`:''}</td><td>${r.mermas.map(m=>`${escapeHtml(m.causa)}: ${arFmt(m.cant)}${m.detalle?' <span class="note">'+escapeHtml(m.detalle)+'</span>':''}`).join('<br>')||'Sin desperdicio'}</td><td style="white-space:nowrap">${arPuedeCorregir(r)?`<button class="btn secondary small" type="button" data-ared="${escapeHtml(r.id)}">Corregir</button> <button class="btn danger small" type="button" data-ardel="${escapeHtml(r.id)}">Eliminar</button>`:''}</td></tr>`; }).join('') || '<tr><td colspan="9" style="text-align:center;color:var(--muted)">Sin reportes en este periodo</td></tr>') + '</tbody>';
  arEl(k,'tabla').querySelectorAll('[data-ared]').forEach(b=>b.addEventListener('click', ()=>arEditar(b.dataset.ared)));
  arEl(k,'tabla').querySelectorAll('[data-ardel]').forEach(b=>b.addEventListener('click', async ()=>{ const r = arReportes.find(x=>x.id===b.dataset.ardel); if(r && confirm(`¿Eliminar el reporte de la OT ${r.ot}?`)) try{ await arBorrar(r); if(arEditando[k]===r.id) arLimpiar(k); }catch(e){ alert('No se pudo eliminar.'); } }));
}

// Comparativo en Resumen: últimos 7 días de producción de cada área
function renderResumenAreas(){
  const a = arHoyProduccion(), de = addDays(a,-6);
  document.getElementById('resumenAreas').innerHTML = `<thead><tr><th>Área</th><th>Reportes</th><th>Desperdicio</th><th>%</th><th>kg</th><th>Causa mayor</th><th>Último reporte</th></tr></thead><tbody>` + Object.keys(AREAS).map(k=>{
    const c = arCfg(k), propios = arReportes.filter(r=>r.area===k), regs = propios.filter(r=>r.fecha>=de && r.fecha<=a), mismos = regs.filter(r=>r.unidad===c.unidad);
    const mal = mismos.reduce((s,r)=>s+arCant(r),0), bien = mismos.reduce((s,r)=>s+num(r.buenas),0), conKg = regs.filter(r=>arKg(r,1)!=null), g = {};
    mismos.forEach(r=>r.mermas.forEach(m=>{ g[m.causa]=(g[m.causa]||0)+num(m.cant); }));
    const top = Object.entries(g).sort((x,y)=>y[1]-x[1])[0], ult = propios.map(r=>r.fecha).sort().pop();
    return `<tr><td><b>${arNombre(k)}</b></td><td>${regs.length}</td><td>${mismos.length?arFmt(mal)+' '+escapeHtml(c.unidad):'—'}</td><td>${mal+bien?(mal/(mal+bien)*100).toFixed(2)+'%':'—'}</td><td>${conKg.length?arFmt(conKg.reduce((s,r)=>s+arKg(r,arCant(r)),0))+(conKg.length<regs.length?` <span class="note">(${conKg.length} de ${regs.length} reportes con peso)</span>`:''):'—'}</td><td>${top?escapeHtml(top[0]):'—'}</td><td>${ult?fmtDate(ult):'Sin reportes'}</td></tr>`; }).join('') + '</tbody>';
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
  const {de, a, regs} = arRegistros(k);
  if(!regs.length){ alert('No hay reportes en este periodo.'); return; }
  const det = [['Día de producción','Turno','Equipo','OT','Componente','Operador','Causa','Detalle','Desperdicio','Unidad','Peso por pieza (g)','Desperdicio kg']];
  const rep = [['Día de producción','Turno','Equipo','OT','Componente','Operador','Unidad','Buenas','Desperdicio','% desperdicio','Capturó']];
  const ord = [...regs].sort((x,y)=>x.fecha.localeCompare(y.fecha)); let fila = 1;
  ord.forEach(r=>{
    r.mermas.forEach(m=>{ fila++; const kg = arKg(r, m.cant); det.push([r.fecha,r.turno,r.equipo,r.ot,r.componente,r.operador,m.causa,m.detalle,m.cant,r.unidad, r.gramos===''?'':num(r.gramos), kg==null?'':{t:'n', v:kg, f:r.unidad==='kg'?`I${fila}`:`I${fila}*K${fila}/1000`}]); });
    const n = rep.length+1, m = arCant(r), t = m+r.buenas;
    rep.push([r.fecha,r.turno,r.equipo,r.ot,r.componente,r.operador,r.unidad,r.buenas,m,{t:'n', v:t?m/t:0, f:`IFERROR(I${n}/(H${n}+I${n}),0)`, z:'0.00%'},r.por]);
  });
  const g = {}; ord.forEach(r=>r.mermas.forEach(m=>{ const q = m.causa+'|'+r.unidad; (g[q]=g[q]||{c:m.causa,u:r.unidad,n:0,kg:0}).n += m.cant; g[q].kg += arKg(r,m.cant)||0; }));
  const par = [['Causa','Unidad','Desperdicio','% del total de la unidad','Desperdicio kg']], lis = Object.values(g).sort((x,y)=>y.n-x.n), R = (c)=>`Detalle!$${c}$2:$${c}$${Math.max(fila,2)}`;
  lis.forEach((x,i)=>{ const n=i+2, tot = lis.filter(y=>y.u===x.u).reduce((s,y)=>s+y.n,0);
    par.push([x.c, x.u, {t:'n', v:x.n, f:`SUMIFS(${R('I')},${R('G')},A${n},${R('J')},B${n})`}, {t:'n', v:x.n/tot, f:`C${n}/SUMIF($B$2:$B$${lis.length+1},B${n},$C$2:$C$${lis.length+1})`, z:'0.0%'}, {t:'n', v:x.kg, f:`SUMIFS(${R('L')},${R('G')},A${n},${R('J')},B${n})`}]); });
  const wb = XLSX.utils.book_new(), add = (n,filas,w)=>{ const ws = XLSX.utils.aoa_to_sheet(filas); ws['!cols']=w.map(x=>({wch:x})); XLSX.utils.book_append_sheet(wb, ws, n); };
  add('Pareto', par, [44,12,14,22,16]); add('Reportes', rep, [17,8,20,14,16,24,12,12,13,14,24]); add('Detalle', det, [17,8,20,14,16,24,40,40,13,12,18,16]);
  await offerDownload(`Desperdicio_${k}_${de}_a_${a}.xlsx`, new Blob([XLSX.write(wb,{bookType:'xlsx',type:'array'})], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
}
