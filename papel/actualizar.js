/* Aviso de versión nueva. Al publicar el sitio, construir.js pone la huella del código en <meta name="version-app"> y en
   version.json; si la publicada es distinta de la que está abierta, aparece el botón Actualizar app. */
(function(){
  const meta = document.querySelector('meta[name="version-app"]'), mia = meta ? meta.content : '';
  let nueva = '', ultima = 0;
  const boton = document.createElement('button');
  async function buscar(){
    if(!mia) return false;
    ultima = Date.now();
    const r = await fetch('version.json?t='+ultima, {cache:'no-store'});
    if(!r.ok) throw new Error('HTTP '+r.status);
    const j = await r.json();
    nueva = j.version && j.version!==mia ? j.version : '';
    boton.style.display = nueva ? '' : 'none';
    return !!nueva;
  }
  const callado = ()=>buscar().catch(e=>console.warn('No se pudo revisar si hay versión nueva:', e.message));
  async function actualizar(){
    if(!confirm('Hay una versión nueva de la app. La página se va a recargar y tus registros guardados no cambian. Si estás a medio capturar algo, guárdalo primero. ¿Actualizar ahora?')) return;
    boton.disabled = true; boton.textContent = 'Actualizando…';
    try{
      const pagina = location.pathname + location.search;
      const html = await (await fetch(pagina, {cache:'reload'})).text();   // reemplaza la copia que guardó el navegador
      if(!html.includes(nueva)){ alert('La versión nueva todavía se está publicando. Inténtalo de nuevo en unos minutos.'); return; }
      location.reload();
    }catch(e){ alert('No se pudo actualizar. Revisa tu conexión a internet e inténtalo de nuevo.'); }
    finally{ boton.disabled = false; boton.textContent = '🔄 Actualizar app'; }
  }
  document.addEventListener('DOMContentLoaded', ()=>{
    boton.type = 'button'; boton.id = 'btnActualizar'; boton.className = 'btn-flotante'; boton.textContent = '🔄 Actualizar app';
    boton.style.cssText = 'background:#9a5b00;display:none'; boton.addEventListener('click', actualizar);
    document.getElementById('botonesFlotantes').prepend(boton);
    document.getElementById('versionApp').textContent = mia ? 'Versión del '+meta.dataset.fecha : 'Versión de prueba';
    document.getElementById('btnBuscarVersion').addEventListener('click', async()=>{
      if(!mia){ alert('Esta es una copia de prueba y no se actualiza sola. En la app real, este botón busca la versión más reciente.'); return; }
      try{ if(await buscar()) actualizar(); else alert('Ya tienes la versión más reciente.'); }
      catch(e){ alert('No se pudo revisar. Revisa tu conexión a internet.'); }
    });
    if(!mia) return;
    callado(); setInterval(callado, 15*60000);
    document.addEventListener('visibilitychange', ()=>{ if(!document.hidden && Date.now()-ultima>5*60000) callado(); });
  });
})();
