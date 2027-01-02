// Construye el sitio OFUSCADO en una carpeta de salida.
// - Copia todo tal cual (media, APK, wasm, librerías…).
// - Ofusca SOLO los <script> en línea (JS) de los .html, sin renombrar globales.
// - Omite carpetas frágiles (convertidor: usa workers/WASM/COOP).
// Uso: node construir.js <carpetaSitio>
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const JO = require('javascript-obfuscator');

const OMITIR_DIRS = ['convertidor', 'modelo3d'];   // se sirven tal cual (modelo3d: visor 3D que no funciona ofuscado)
const OPCIONES = {
  compact: true,
  controlFlowFlattening: false,
  deadCodeInjection: false,
  selfDefending: false,
  renameGlobals: false,            // CRÍTICO: no romper onclick="..." ni variables globales entre bloques
  identifierNamesGenerator: 'hexadecimal',
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.75,
  numbersToExpressions: true,
  simplify: true,
  transformObjectKeys: false,
  unicodeEscapeSequence: false,
};

function tipoEsJS(attrs) {
  const m = /type\s*=\s*["']?([^"'\s>]+)/i.exec(attrs);
  if (!m) return true;
  return ['text/javascript', 'application/javascript', 'module', 'text/ecmascript'].includes(m[1].toLowerCase());
}

function ofuscarHtml(html, rel) {
  let n = 0, saltados = 0;
  const out = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (full, attrs, code) => {
    if (/\bsrc\s*=/i.test(attrs)) return full;
    if (!tipoEsJS(attrs)) return full;
    if (!code.trim()) return full;
    try {
      let ofus = JO.obfuscate(code, OPCIONES).getObfuscatedCode();
      // 1) Evita que una secuencia </script dentro del código cierre la etiqueta
      //    antes de tiempo (equivalente en JS, pero ya no rompe el HTML).
      ofus = ofus.replace(/<\/(script)/gi, '<\\/$1');
      // 2) Valida la sintaxis; si no es válido, se deja el original de ese bloque.
      const esModulo = /type\s*=\s*["']?module/i.test(attrs);
      if (!esModulo) new vm.Script(ofus);   // lanza si hay error de sintaxis
      n++;
      return `<script${attrs}>${ofus}</script>`;
    } catch (e) {
      saltados++;
      console.error(`  ⚠ ${rel}: bloque sin ofuscar, se dejó el original (${e.message.split('\n')[0]})`);
      return full;   // ante la duda, se deja el original
    }
  });
  return { out, n, saltados };
}

function recorrer(dir, raiz) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    const rel = path.relative(raiz, abs);
    if (ent.isDirectory()) {
      if (OMITIR_DIRS.includes(ent.name)) { console.error(`  (omitida la carpeta ${rel})`); continue; }
      recorrer(abs, raiz);
    } else if (/\.html?$/i.test(ent.name)) {
      const html = fs.readFileSync(abs, 'utf8');
      const { out, n, saltados } = ofuscarHtml(html, rel);
      fs.writeFileSync(abs, out);
      console.error(`  ${rel}: ${n} bloque(s) ofuscado(s)${saltados ? ', ' + saltados + ' saltado(s)' : ''}`);
    }
  }
}

// Sella papel/ con la huella de su código: la app compara su versión con version.json y ofrece actualizarse.
// La huella solo cambia cuando cambia el código de esa carpeta.
function sellarPapel(sitio) {
  const dir = path.join(sitio, 'papel'), index = path.join(dir, 'index.html');
  if (!fs.existsSync(index)) return;
  const h = crypto.createHash('sha1');
  fs.readdirSync(dir).filter(f => /\.(html|js)$/.test(f)).sort().forEach(f => h.update(f).update(fs.readFileSync(path.join(dir, f))));
  const version = h.digest('hex').slice(0, 12);
  const fecha = new Date().toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', year: 'numeric' });
  const html = fs.readFileSync(index, 'utf8')
    .replace('<title>', `<meta name="version-app" content="${version}" data-fecha="${fecha}">\n<title>`)
    .replace(/<script src="([\w.-]+\.js)">/g, `<script src="$1?v=${version}">`);
  fs.writeFileSync(index, html);
  fs.writeFileSync(path.join(dir, 'version.json'), JSON.stringify({ version, fecha }));
  console.error(`  papel: versión ${version}`);
}

const sitio = process.argv[2];
if (!sitio) { console.error('falta la carpeta del sitio'); process.exit(1); }
console.error('Ofuscando sitio en', sitio);
sellarPapel(sitio);
recorrer(sitio, sitio);
console.error('Listo.');
