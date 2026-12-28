/* Carpeta compartida: varias computadoras ven la misma información usando una carpeta sincronizada (OneDrive, Google Drive, red).
   Cada computadora escribe solo sus propios archivos, uno por colección, y lee los de las demás. conexion.js decide qué versión
   de cada registro queda. Las cuentas y contraseñas no salen del dispositivo. */
(function(){
  // la versión de ejemplo usa sus propias subcarpetas: lo inventado nunca se mezcla con lo real
  const DATOS = window.PAPEL_DEMO ? 'PRUEBA datos' : 'Datos de la app', EXCEL = window.PAPEL_DEMO ? 'PRUEBA Excel' : 'Excel de Metrics', CADA = 15000;
  const S = window.papelSync, soporta = 'showDirectoryPicker' in window;
  let raiz = null, datos = null, estado = 'sin', detalle = '', ultimaVez = 0, corriendo = false, repetir = false, reloj = null, espera = null;
  const leidos = new Map();      // archivo -> fecha y tamaño ya leídos
  const publicado = new Map();   // archivo -> contenido que ya está en la carpeta
  const revisado = new Map();    // colección -> versión que ya se comparó con la carpeta
  let equipos = {};              // equipo -> {quien, fecha}
  const quien = ()=>{ try{ return localStorage.getItem('papel_quien') || ''; }catch(e){ return ''; } };
  const hora = (t)=>new Date(t).toLocaleString('es-MX', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});
  const esc = (s)=>String(s==null?'':s).replace(/[&<>"']/g, c=>'&#'+c.charCodeAt(0)+';');
  const miArchivo = (col)=>`${S.equipo()}__${col}.json`;

  // ---------- un ciclo: leer lo de todos, unir y publicar lo propio ----------
  async function leer(){
    const nuevos = [], vistos = new Set(), listos = [];
    for await (const h of datos.values()){
      if(h.kind!=='file' || !/^eq_.*\.json$/.test(h.name)) continue;
      vistos.add(h.name);
      try{
        const f = await h.getFile(), marca = f.lastModified+'|'+f.size;
        if(leidos.get(h.name)===marca) continue;
        const j = JSON.parse(await f.text());
        if(j.app!=='papel_metrocolor' || j.tipo!=='compartido' || !j.docs) continue;
        listos.push([h.name, marca]);
        if(j.equipo===S.equipo()) publicado.set(h.name, JSON.stringify(j.docs));
        if(j.equipo!==S.equipo() && !(equipos[j.equipo] && equipos[j.equipo].fecha>j.fecha)) equipos[j.equipo] = {quien:j.quien, fecha:j.fecha};
        Object.entries(j.docs).forEach(([ruta, x])=>nuevos.push([ruta, x]));
      }catch(e){ console.warn('Se leerá después:', h.name, e.message); }   // la nube aún lo está copiando
    }
    if(nuevos.length) await S.unir(nuevos);
    listos.forEach(([n, m])=>leidos.set(n, m));
    return vistos;
  }
  async function publicar(vistos){
    for(const col of S.colecciones){
      const nombre = miArchivo(col), version = S.version(col);
      if(!vistos.has(nombre)) publicado.delete(nombre);
      else if(revisado.get(col)===version) continue;
      const texto = JSON.stringify(S.exportar(col));
      if(texto==='{}' || publicado.get(nombre)===texto){ revisado.set(col, version); continue; }
      const h = await datos.getFileHandle(nombre, {create:true}), w = await h.createWritable();
      await w.write(`{"app":"papel_metrocolor","tipo":"compartido","equipo":${JSON.stringify(S.equipo())},"quien":${JSON.stringify(quien())},"fecha":${JSON.stringify(new Date().toISOString())},"docs":${texto}}`);
      await w.close();
      const f = await h.getFile(); leidos.set(nombre, f.lastModified+'|'+f.size);
      publicado.set(nombre, texto); revisado.set(col, version);
    }
  }
  async function ciclo(){
    if(!datos || estado==='permiso') return;
    if(corriendo){ repetir = true; return; }
    corriendo = true;
    const hacer = async()=>{ await publicar(await leer()); ultimaVez = Date.now(); poner('activa'); };
    try{
      if(navigator.locks) await navigator.locks.request('papel_carpeta', hacer); else await hacer();
    }catch(e){
      console.error(e);
      if(e.name==='NotAllowedError') poner('permiso');
      else if(e.name==='NotFoundError') poner('error', 'No se encuentra la carpeta. Revisa que siga en su lugar y que la nube esté sincronizando.');
      else poner('error', 'No se pudo leer o escribir en la carpeta. Se vuelve a intentar solo. ('+e.message+')');
    }finally{ corriendo = false; if(repetir){ repetir = false; pronto(); } }
  }
  function pronto(){ clearTimeout(espera); espera = setTimeout(ciclo, 1500); }

  async function abrir(h){
    raiz = h; datos = await h.getDirectoryHandle(DATOS, {create:true});
    leidos.clear(); publicado.clear(); revisado.clear(); equipos = {}; poner('activa'); clearInterval(reloj); reloj = setInterval(ciclo, CADA);
    await ciclo();
  }
  async function conectar(){
    if(window.self!==window.top){ alert('La carpeta compartida no se puede abrir dentro de esta vista previa.'); return; }
    let h; try{ h = await window.showDirectoryPicker({id:'papel', mode:'readwrite'}); }
    catch(e){ if(e.name!=='AbortError') alert('No se pudo abrir la carpeta: '+e.message); return; }
    if(/^(PRUEBA datos|PRUEBA Excel|Datos de la app|Excel de Metrics)$/.test(h.name)){ alert('Elegiste una subcarpeta de la app. Elige la carpeta principal, la que contiene a "'+h.name+'".'); return; }
    try{ await S.guardar('carpeta', h); }catch(e){ console.warn('La carpeta no quedó recordada:', e.message); }
    try{ await abrir(h); }catch(e){ console.error(e); poner(e.name==='NotAllowedError' ? 'permiso' : 'error', 'No se pudo usar la carpeta: '+e.message); }
  }
  async function reconectar(){
    try{ if(await raiz.requestPermission({mode:'readwrite'})==='granted') await abrir(raiz); }
    catch(e){ console.error(e); poner('error', 'No se pudo abrir la carpeta: '+e.message); }
  }
  async function desconectar(){
    if(!confirm('¿Dejar de usar la carpeta compartida en esta computadora? Tus registros se quedan aquí y en la carpeta.')) return;
    clearInterval(reloj); clearTimeout(espera); raiz = datos = null; await S.guardar('carpeta', undefined); poner('sin');
  }
  // Copia del Excel cargado, para que quede en la carpeta de donde salieron los datos
  async function guardarExcel(f){
    if(!raiz || estado!=='activa') return false;
    const d = await raiz.getDirectoryHandle(EXCEL, {create:true}), n = new Date();
    const dia = n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0');
    const h = await d.getFileHandle(dia+' '+f.name.replace(/[\\/:*?"<>|]/g,'_'), {create:true}), w = await h.createWritable();
    await w.write(f); await w.close(); return true;
  }

  // ---------- botón y ventana ----------
  const boton = document.createElement('button'), aviso = document.createElement('div');
  aviso.id = 'avisoCarpeta'; aviso.setAttribute('role','alert'); aviso.append(document.createElement('span'), document.createElement('button'));
  aviso.lastChild.type = 'button'; aviso.lastChild.className = 'btn small';
  aviso.lastChild.addEventListener('click', ()=>estado==='permiso' ? reconectar() : ventana());
  function poner(e, d){ estado = e; detalle = d || ''; pintar(); }
  function pintar(){
    const n = S.conflictos().length;
    boton.textContent = '📁 '+({sin:'Carpeta', permiso:'Reconectar carpeta', error:'Carpeta: revisar'}[estado] || (n ? 'Carpeta: '+n+' por revisar' : 'Carpeta al día'));
    boton.style.background = estado==='activa' && !n ? '#1c6b3a' : estado==='sin' ? '#0b5cad' : '#9a5b00';
    const st = document.getElementById('dbStatus');
    if(st && estado==='activa') st.textContent = '● Información compartida · '+hora(ultimaVez || Date.now());
    else if(st && estado==='permiso') st.textContent = '● Solo en este dispositivo: falta reconectar la carpeta';
    aviso.style.display = estado==='permiso' || estado==='error' ? 'flex' : 'none';
    aviso.firstChild.textContent = estado==='permiso' ? 'No estás viendo los cambios de los demás. El navegador pide reconectar la carpeta compartida.' : 'No estás viendo los cambios de los demás. '+detalle;
    aviso.lastChild.textContent = estado==='permiso' ? 'Reconectar' : 'Revisar';
    if(document.querySelector('.modal-bg.open #carpetaVentana') && !document.querySelector('#carpetaVentana input:focus')) ventana();
  }
  function ventana(){
    const c = S.conflictos(), eq = Object.values(equipos).sort((a,b)=>b.fecha.localeCompare(a.fecha));
    const nombre = quien() || (typeof session!=='undefined' && session ? session.label : '');
    let h = '<div id="carpetaVentana"><h3>Carpeta compartida</h3>';
    if(!soporta) h += '<p>Este navegador no puede usar carpetas. Abre la app en una computadora con Chrome o Edge.</p>';
    else if(estado==='sin') h += '<p>Elige la carpeta de la nube que ya está sincronizada en esta computadora. Todos los que elijan la misma carpeta verán la misma información.</p>'+
      '<p class="note">Se comparten auditorías, RCA, casos, calendario, fallas, áreas y datos de Metrics. Los usuarios y contraseñas no.</p>';
    else if(estado==='permiso') h += '<p>El navegador pide confirmar otra vez el permiso para la carpeta. Si aparece la opción <b>Permitir en cada visita</b>, elígela para que ya no pregunte.</p>';
    else h += `<p>Carpeta: <b>${esc(raiz && raiz.name)}</b><br>Última revisión: ${ultimaVez ? hora(ultimaVez) : 'en curso'}</p>`+(estado==='error' ? `<div class="desp-err">${esc(detalle)}</div>` : '')+
      `<p class="note">${eq.length ? 'Otras computadoras: '+eq.map(x=>`<b>${esc(x.quien||'sin nombre')}</b>, último cambio ${hora(x.fecha)}`).join('; ') : 'Todavía no hay otra computadora conectada a esta carpeta.'}</p>`;
    if(soporta) h += `<label for="cp_quien">Quién usa esta computadora</label><input type="text" id="cp_quien" value="${esc(nombre)}">`;
    if(c.length) h += '<h4>Editados por los dos a la vez</h4><p class="note">Quedó una versión y aquí está la otra. Decide si la cambias.</p>'+c.map((x,i)=>
      `<div class="alert-item" style="display:block"><b>${esc(x.titulo)}</b><br>Quedó: ${esc(x.gana)}<br>La otra: ${esc(x.pierde)}<br><span class="note">Diferencias en la otra: ${esc(x.cambios)}</span>`+
      `<div class="flexend"><button type="button" class="btn secondary small" data-usar="${i}">Usar la otra</button> <button type="button" class="btn small" data-dejar="${i}">Dejar como está</button></div></div>`).join('');
    if(soporta) h += '<div class="flexend">'+(estado==='sin' ? '<button type="button" class="btn" id="cp_conectar">Elegir carpeta</button>' :
      '<button type="button" class="btn secondary" id="cp_quitar">Desconectar</button>'+(estado==='permiso' ? '<button type="button" class="btn" id="cp_permiso">Reconectar</button>' : '<button type="button" class="btn" id="cp_ahora">Revisar ahora</button>'))+'</div>';
    document.getElementById('modalBody').innerHTML = h+'</div>';
    document.getElementById('modalBg').classList.add('open');
    const al = (id, fn)=>{ const x = document.getElementById(id); if(x) x.addEventListener('click', fn); };
    const guardarQuien = ()=>{ try{ localStorage.setItem('papel_quien', document.getElementById('cp_quien').value.trim()); }catch(e){} };
    al('cp_conectar', ()=>{ guardarQuien(); conectar(); }); al('cp_permiso', reconectar); al('cp_quitar', desconectar); al('cp_ahora', ciclo);
    const q = document.getElementById('cp_quien'); if(q) q.addEventListener('change', guardarQuien);
    document.querySelectorAll('#carpetaVentana [data-usar]').forEach(b=>b.addEventListener('click', ()=>S.resolver(c[+b.dataset.usar], true).then(pintar)));
    document.querySelectorAll('#carpetaVentana [data-dejar]').forEach(b=>b.addEventListener('click', ()=>S.resolver(c[+b.dataset.dejar], false).then(pintar)));
  }

  window.papelCarpeta = {guardarExcel, conectada:()=>!!raiz};
  document.addEventListener('DOMContentLoaded', async()=>{
    boton.type = 'button'; boton.id = 'btnCarpeta'; boton.className = 'btn-flotante';
    boton.addEventListener('click', ()=>{
      if(typeof session==='undefined' || !session){ alert('Primero inicia sesión.'); return; }
      if(session.area || !['administrador','auditor'].includes(session.role)){ alert('La carpeta compartida la conecta el administrador o el auditor.'); return; }
      ventana();
    });
    document.getElementById('botonesFlotantes').prepend(boton); document.getElementById('appRoot').prepend(aviso); pintar();
    if(!soporta || !(await S.listo)) return;
    S.alCambiar(()=>{ if(datos) pronto(); });
    document.addEventListener('visibilitychange', ()=>{ if(!document.hidden && datos) ciclo(); });
    const h = S.leer('carpeta'); if(!h || !h.queryPermission) return;
    raiz = h;
    try{ if(await h.queryPermission({mode:'readwrite'})==='granted') await abrir(h); else poner('permiso'); }
    catch(e){ console.error(e); poner('error', 'No se encuentra la carpeta. Revisa que siga en su lugar.'); }
  });
})();
