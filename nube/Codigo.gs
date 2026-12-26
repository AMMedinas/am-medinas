/* AM Medinas Estudio: galerías de clientes.
   Guarda copias ligeras en la carpeta "AM Medinas Galerías" de tu Google Drive. */
const CARPETA = 'AM Medinas Galerías';
const CODIGO_ACTIVACION = '__CODIGO__';

function doGet() { return sale_({ ok: true, mensaje: 'AM Medinas Galerías lista' }); }
function doPost(e) {
  try {
    const p = JSON.parse(e.postData.contents), f = Object.prototype.hasOwnProperty.call(PUBLICAS, p.a) ? PUBLICAS[p.a] : null;
    if (f) return sale_(f(p));
    if (!Object.prototype.hasOwnProperty.call(DUENO, p.a)) return sale_({ ok: false, error: 'Acción no válida' });
    const m = dueno_(p.pin); if (m) return sale_({ ok: false, error: m });
    return sale_(DUENO[p.a](p));
  } catch (x) { return sale_({ ok: false, error: String(x && x.message || x) }); }
}
function sale_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ===== archivos ===== */
const P_ = () => PropertiesService.getScriptProperties();
function carpeta_(llave, nombre, padre) {
  const id = P_().getProperty(llave); if (id) { try { const c = DriveApp.getFolderById(id); if (!c.isTrashed()) return c; } catch (x) {} }
  const c = padre ? padre.createFolder(nombre) : DriveApp.createFolder(nombre); P_().setProperty(llave, c.getId()); return c;
}
const raiz_ = () => carpeta_('raiz', CARPETA);
const datos_ = () => carpeta_('datos', 'Datos de la app, no borrar', raiz_());
function archivo_(n) { const id = P_().getProperty('f_' + n); if (!id) return null; try { const f = DriveApp.getFileById(id); return f.isTrashed() ? null : f; } catch (x) { return null; } }
function leer_(n, def) { const f = archivo_(n); return f ? JSON.parse(f.getBlob().getDataAsString('UTF-8')) : def; }
function poner_(n, o) { const t = JSON.stringify(o), f = archivo_(n); if (f) f.setContent(t); else P_().setProperty('f_' + n, datos_().createFile(n + '.json', t, 'application/json').getId()); }
function turno_(fn) { const l = LockService.getScriptLock(); l.waitLock(25000); try { return fn(); } finally { l.releaseLock(); } }
const tx_ = (v, n) => String(v == null ? '' : v).slice(0, n);
const resp_ = (id) => Object.assign(resp0_(), leer_('respuestas', {})[id] || {});
const idOk_ = (s) => /^[\w-]{6,60}$/.test(String(s || ''));

/* ===== PIN del dueño ===== */
function huella_(t) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8)); }
function freno_(k, max) { const c = CacheService.getScriptCache(), n = +(c.get(k) || 0); return { lleno: n >= max, falla: () => c.put(k, String(n + 1), 900), limpia: () => c.remove(k) }; }
function dueno_(pin) {
  const g = P_().getProperty('pin'); if (!g) return 'SIN ACTIVAR';
  const f = freno_('fallos', 10); if (f.lleno) return 'Demasiados intentos. Espera 15 minutos.';
  if (huella_(P_().getProperty('sal') + String(pin || '')) === g) return ''; f.falla(); return 'PIN incorrecto';
}

/* ===== galerías ===== */
function gal_(id) { return idOk_(id) ? leer_('galerias', []).find((g) => g.id === id) : null; }
function abierta_(p) {
  const g = gal_(p.g); if (!g || g.borrada || !g.publicada) throw new Error('Esta galería no está disponible.');
  if (g.vence && g.vence < Utilities.formatDate(new Date(), 'America/Mexico_City', 'yyyy-MM-dd')) throw new Error('Esta galería ya venció.');
  if (g.clave) { const f = freno_('c_' + g.id, 25); if (f.lleno) throw new Error('Demasiados intentos. Espera 15 minutos.'); if (String(p.clave || '').trim().toLowerCase() !== String(g.clave).trim().toLowerCase()) { if (p.clave) f.falla(); throw new Error('CLAVE'); } }
  return g;
}
const resp0_ = () => ({ sel: null, visitas: 0, eventos: [], invitados: [], resenas: [] });
function anota_(id, fn) { return turno_(() => { const T = leer_('respuestas', {}), r = Object.assign(resp0_(), T[id] || {}); const x = fn(r); r.eventos = r.eventos.slice(-200); T[id] = r; poner_('respuestas', T); return x; }); }
function avisa_(g, llave, asunto, texto) {
  const c = CacheService.getScriptCache(), k = 'av_' + llave + g.id; if (llave && c.get(k)) return; if (llave) c.put(k, '1', 21600);
  try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), asunto, texto + '\n\nGalería: ' + g.titulo + '\nAM Medinas Estudio'); } catch (x) {}
}
const ahora_ = () => new Date().toISOString();

const PUBLICAS = {
  activar(p) {
    const f = freno_('activa', 10); if (f.lleno) return { ok: false, error: 'Demasiados intentos. Espera 15 minutos.' };
    if (P_().getProperty('pin')) return { ok: false, error: 'La nube ya está activada.' };
    if (String(p.codigo || '') !== CODIGO_ACTIVACION) { f.falla(); return { ok: false, error: 'El enlace de activación no es correcto.' }; }
    if (!/^\d{4,12}$/.test(String(p.pin || ''))) return { ok: false, error: 'El PIN no es válido.' };
    return turno_(() => { const s = Utilities.getUuid(); P_().setProperties({ sal: s, pin: huella_(s + p.pin) }); datos_(); return { ok: true }; });
  },
  sitio() { const e = leer_('estado', null), d = e && e.d || {}; return { ok: true, sitio: d.sitio || null, paquetes: d.paquetes || null, resenas: (d.resenas || []).filter((r) => r.pub).map((r) => ({ cliente: r.cliente, est: r.est, texto: r.texto })) }; },
  ver(p) {
    const g = abierta_(p), nueva = !p.repite;
    const r = nueva ? anota_(g.id, (r) => { r.visitas++; r.eventos.push({ f: ahora_(), t: 'Abrió la galería', q: tx_(p.nombre, 80) }); return r; }) : resp_(g.id);
    if (nueva) avisa_(g, 'abre', 'Abrieron la galería ' + g.titulo, 'Tu cliente ya abrió su galería.');
    return { ok: true, g: { id: g.id, titulo: g.titulo, fecha: g.fecha, portada: g.portada, diseno: g.diseno, acento: g.acento, sets: g.sets || [], video: g.video, originales: g.originales, max: g.max, elegir: g.elegir, descarga: !g.descarga ? 'no' : g.pinDescarga ? 'pin' : 'si', invitados: !!g.invitados, musica: g.musica || '', vence: g.vence, mensaje: g.mensaje }, fotos: leer_('g_' + g.id, []), sel: r.sel };
  },
  marcar(p) {
    const g = abierta_(p); if (!g.elegir) return { ok: false, error: 'Esta galería no tiene selección.' };
    const hay = {}; leer_('g_' + g.id, []).forEach((f) => { hay[f.id] = 1; });
    const ids = (Array.isArray(p.sel) ? p.sel : []).filter((x, i, a) => hay[x] && a.indexOf(x) === i), notas = {}; Object.keys(p.notas || {}).slice(0, 500).forEach((k) => { if (hay[k] && p.notas[k]) notas[k] = tx_(p.notas[k], 400); });
    anota_(g.id, (r) => { r.sel = { ids: ids, notas: notas, nota: tx_(p.nota, 2000), nombre: tx_(p.nombre, 80), f: ahora_(), enviada: !!p.enviar || !!(r.sel && r.sel.enviada) }; if (p.enviar) r.eventos.push({ f: ahora_(), t: 'Envió su selección de ' + ids.length + (ids.length === 1 ? ' foto' : ' fotos'), q: tx_(p.nombre, 80) }); });
    if (p.enviar) avisa_(g, '', 'Selección recibida: ' + g.titulo, 'Tu cliente eligió ' + ids.length + ' fotos.'); return { ok: true, n: ids.length };
  },
  permiso(p) { const g = abierta_(p); if (!g.descarga) return { ok: false, error: 'Las descargas están apagadas.' }; const f = freno_('d_' + g.id, 15); if (f.lleno) return { ok: false, error: 'Demasiados intentos. Espera 15 minutos.' }; if (g.pinDescarga && String(p.pinDescarga || '').trim() !== String(g.pinDescarga)) { f.falla(); return { ok: false, error: 'Ese PIN no es correcto.' }; } return { ok: true }; },
  evento(p) { const g = abierta_(p), t = p.t === 'todo' ? 'Descargó toda la galería' : p.t === 'foto' ? 'Descargó una foto' : p.t === 'video' ? 'Abrió el video' : ''; if (!t) return { ok: false, error: 'Evento no válido' }; anota_(g.id, (r) => { r.eventos.push({ f: ahora_(), t: t, q: tx_(p.nombre, 80) }); }); if (p.t === 'todo') avisa_(g, 'baja', 'Descargaron la galería ' + g.titulo, 'Tu cliente descargó sus fotos.'); return { ok: true }; },
  img(p) { const g = abierta_(p); if (p.id !== g.musica && !leer_('g_' + g.id, []).some((f) => f.id === p.id)) return { ok: false, error: 'Archivo no encontrado' }; const b = DriveApp.getFileById(p.id).getBlob(); return { ok: true, tipo: b.getContentType(), b64: Utilities.base64Encode(b.getBytes()) }; },
  invitado(p) { const g = abierta_(p), n = tx_(p.nombre, 80).trim(), c = tx_(p.correo, 120).trim().toLowerCase(); if (!n || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) return { ok: false, error: 'Escribe tu nombre y un correo válido.' }; anota_(g.id, (r) => { r.invitados = r.invitados.filter((x) => x.correo !== c).slice(-1999); r.invitados.push({ nombre: n, correo: c, acepta: !!p.acepta, f: ahora_() }); }); return { ok: true }; },
  resena(p) { const g = abierta_(p), t = tx_(p.texto, 1200).trim(); if (!t) return { ok: false, error: 'Escribe tu reseña.' }; anota_(g.id, (r) => { r.resenas = r.resenas.slice(-49); r.resenas.push({ id: Utilities.getUuid(), cliente: tx_(p.nombre, 80), est: Math.min(5, Math.max(1, +p.est || 5)), texto: t, publicar: !!p.publicar, f: ahora_() }); r.eventos.push({ f: ahora_(), t: 'Dejó una reseña', q: tx_(p.nombre, 80) }); }); avisa_(g, '', 'Reseña nueva: ' + g.titulo, t); return { ok: true }; },
};

const DUENO = {
  entrar() { return { ok: true, estado: leer_('estado', null), galerias: DUENO.galerias().galerias, espacio: { usado: DriveApp.getStorageUsed(), total: DriveApp.getStorageLimit() } }; },
  galerias() { const T = leer_('respuestas', {}); return { ok: true, galerias: leer_('galerias', []).map((g) => Object.assign({}, g, { r: Object.assign(resp0_(), T[g.id] || {}) })) }; },
  estado(p) { return turno_(() => { const v = leer_('estado', null); if (v && v.rev !== p.rev) return { ok: false, error: 'CAMBIO', estado: v }; const n = { rev: (p.rev || 0) + 1, d: p.d }; poner_('estado', n); return { ok: true, rev: n.rev }; }); },
  guardarGal(p) { return turno_(() => { const L = leer_('galerias', []), c = p.g || {}; if (!idOk_(c.id)) return { ok: false, error: 'Galería no válida' }; delete c.r; const i = L.findIndex((g) => g.id === c.id); if (i < 0) { c.creada = ahora_(); c.n = 0; c.carpeta = raiz_().createFolder(tx_(c.titulo, 100) || 'Galería').getId(); L.push(c); poner_('g_' + c.id, []); } else { L[i] = Object.assign(L[i], c, { carpeta: L[i].carpeta, n: L[i].n }); } poner_('galerias', L); return { ok: true, g: L[i < 0 ? L.length - 1 : i] }; }); },
  fotos(p) { return { ok: true, fotos: leer_('g_' + p.g, []) }; },
  subir(p) {
    const g = gal_(p.g); if (!g) return { ok: false, error: 'Galería no encontrada' }; if (!/^(image\/jpeg|audio\/(mpeg|mp4|x-m4a|aac))$/.test(p.tipo)) return { ok: false, error: 'Tipo de archivo no permitido' };
    const f = DriveApp.getFolderById(g.carpeta).createFile(Utilities.newBlob(Utilities.base64Decode(p.b64), p.tipo, tx_(p.nombre, 150))); let pub = true;
    if (p.tipo === 'image/jpeg') { try { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (x) { pub = false; } }
    return turno_(() => { const L = leer_('galerias', []), G = L.find((x) => x.id === g.id); if (p.tipo !== 'image/jpeg') { if (G.musica) try { DriveApp.getFileById(G.musica).setTrashed(true); } catch (x) {} G.musica = f.getId(); G.musicaNombre = tx_(p.nombre, 150); poner_('galerias', L); return { ok: true, id: G.musica }; }
      const F = leer_('g_' + g.id, []), o = { id: f.getId(), n: tx_(p.nombre, 150), w: +p.w || 3, h: +p.h || 2, s: tx_(p.set, 60) }; if (!pub) o.x = 1; F.push(o); poner_('g_' + g.id, F); G.n = F.length; if (!G.portada) G.portada = o.id; poner_('galerias', L); return { ok: true, foto: o, portada: G.portada }; });
  },
  ordenar(p) { return turno_(() => { const F = leer_('g_' + p.g, []), M = {}; F.forEach((f) => { M[f.id] = f; }); const N = []; (p.fotos || []).forEach((x) => { const f = M[x.id]; if (f) { f.s = tx_(x.s, 60); N.push(f); delete M[x.id]; } }); Object.keys(M).forEach((k) => N.push(M[k])); poner_('g_' + p.g, N); return { ok: true }; }); },
  borrarFotos(p) { return turno_(() => { const q = {}; (p.ids || []).forEach((x) => { q[x] = 1; }); const F = leer_('g_' + p.g, []), N = F.filter((f) => !q[f.id]); F.forEach((f) => { if (q[f.id]) try { DriveApp.getFileById(f.id).setTrashed(true); } catch (x) {} }); poner_('g_' + p.g, N); const L = leer_('galerias', []), G = L.find((x) => x.id === p.g); G.n = N.length; if (q[G.portada]) G.portada = N[0] ? N[0].id : ''; poner_('galerias', L); return { ok: true, portada: G.portada }; }); },
  quitarMusica(p) { return turno_(() => { const L = leer_('galerias', []), G = L.find((x) => x.id === p.g); if (G && G.musica) { try { DriveApp.getFileById(G.musica).setTrashed(true); } catch (x) {} G.musica = ''; G.musicaNombre = ''; poner_('galerias', L); } return { ok: true }; }); },
  imgDueno(p) { if (!leer_('g_' + p.g, []).some((f) => f.id === p.id)) return { ok: false, error: 'Archivo no encontrado' }; const b = DriveApp.getFileById(p.id).getBlob(); return { ok: true, tipo: b.getContentType(), b64: Utilities.base64Encode(b.getBytes()) }; },
  eliminar(p) { return turno_(() => { const L = leer_('galerias', []), i = L.findIndex((g) => g.id === p.g); if (i < 0 || !L[i].borrada) return { ok: false, error: 'Primero manda la galería a la papelera' }; try { DriveApp.getFolderById(L[i].carpeta).setTrashed(true); } catch (x) {} const f = archivo_('g_' + p.g); if (f) f.setTrashed(true); P_().deleteProperty('f_g_' + p.g); const T = leer_('respuestas', {}); delete T[p.g]; poner_('respuestas', T); L.splice(i, 1); poner_('galerias', L); return { ok: true }; }); },
};

/* Se ejecuta una sola vez al instalar, para dar los permisos. */
function instalar() { datos_(); MailApp.getRemainingDailyQuota(); return 'Lista'; }
