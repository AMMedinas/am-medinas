/* Edición de fotos de AM Medinas Estudio. Todo ocurre en este equipo.
   0. Corrige la foto completa: color de la luz, falta o exceso de luz y contraste.
   1. Encuentra rostros.  2. Mide luz y tono en cada uno.
   3. Corrige solo la piel de esa persona: amarillo, rojo, quemado y falta de luz. */
(function () {
  'use strict';
  const RAD = Math.PI / 180, META = 128 * RAD, MARGEN = 5 * RAD;          // línea natural de la piel, igual para todos los tonos de piel
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const med = (L, q) => { L.sort((a, b) => a - b); return L[Math.min(L.length - 1, Math.floor(L.length * q))]; };
  let listo = null;
  function cargar() {
    return listo || (listo = (async () => {
      if (!window.faceapi) await new Promise((ok, mal) => { const s = document.createElement('script'); s.src = 'rostros/face-api.js'; s.onload = ok; s.onerror = () => mal(new Error('No se pudo cargar el retoque de piel. Revisa tu internet.')); document.head.append(s); });
      await faceapi.nets.tinyFaceDetector.loadFromUri('rostros');
    })().catch((e) => { listo = null; throw e; }));
  }
  async function rostros(cv) {
    const k = Math.min(1, 1280 / Math.max(cv.width, cv.height)), c = document.createElement('canvas'); c.width = Math.round(cv.width * k); c.height = Math.round(cv.height * k);
    c.getContext('2d').drawImage(cv, 0, 0, c.width, c.height);
    let L = []; for (const n of [416, 800]) L.push(...await faceapi.detectAllFaces(c, new faceapi.TinyFaceDetectorOptions({ inputSize: n, scoreThreshold: .45 })));
    L = L.map((d) => ({ x: d.box.x / k, y: d.box.y / k, w: d.box.width / k, h: d.box.height / k, s: d.score })).sort((a, b) => b.s - a.s);
    const R = []; for (const f of L) if (!R.some((g) => { const w = Math.min(f.x + f.w, g.x + g.w) - Math.max(f.x, g.x), h = Math.min(f.y + f.h, g.y + g.h) - Math.max(f.y, g.y); return w > 0 && h > 0 && w * h > .35 * Math.min(f.w * f.h, g.w * g.h); })) R.push(f);
    return R;
  }
  function medir(d, W, H, f) {
    const x0 = Math.max(0, Math.round(f.x + f.w * .2)), x1 = Math.min(W, Math.round(f.x + f.w * .8)), y0 = Math.max(0, Math.round(f.y + f.h * .3)), y1 = Math.min(H, Math.round(f.y + f.h * .85)), p = Math.max(1, Math.round((x1 - x0) / 60)), Y = [], A = [], S = []; let n = 0;
    for (let y = y0; y < y1; y += p) for (let x = x0; x < x1; x += p) { const i = (y * W + x) * 4, r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, l = .299 * r + .587 * g + .114 * b, cb = .564 * (b - l), cr = .713 * (r - l), a = Math.atan2(cr, cb), m = Math.hypot(cb, cr); n++; Y.push(l); if (a > 90 * RAD && a < 168 * RAD && m > .03 * l + .008 && l < .97) { A.push(a); S.push(m / Math.max(.05, l)); } }
    if (!n) return null;
    const color = A.length > n * .3, luz = med(Y, .5), p95 = med(Y, .95), p85 = med(Y, .85), ang = color ? med(A, .5) : META, sat = color ? med(S, .5) : .17;
    const dif = META - ang;
    return { ...f, color, luz, p95, p85, ang, sat, giro: color && Math.abs(dif) > MARGEN ? dif - Math.sign(dif) * MARGEN : 0,
      baja: color && sat > .27 ? (.27 + (sat - .27) * .25) / sat : 1,
      // una piel oscura bien iluminada tiene brillos altos: esa no se aclara. Solo si también faltan los brillos.
      sube: luz < .46 ? Math.min(1.1, (.46 / Math.max(.08, luz) - 1) * .75) * (1 - sm(.48, .74, p95)) : 0, quema: sm(.76, .93, p85) };
  }
  const zona = (dx, dy) => { const r = dx * dx + dy * dy; return r >= 1 ? 0 : 1 - sm(.35, 1, Math.sqrt(r)); };

  /* foto completa: los rostros sirven de guía para el color y la luz */
  const aLin = (v) => Math.pow(v, 2.2), aGam = (v) => Math.pow(v, 1 / 2.2);
  function completa(cv, o, caras) {
    const W = cv.width, H = cv.height, x = cv.getContext('2d'), I = x.getImageData(0, 0, W, H), d = I.data, paso = Math.max(1, Math.floor(Math.sqrt(W * H / 60000)));
    let R = 0, G = 0, B = 0; const Y = []; const LR = [];
    for (let y = 0; y < H; y += paso) for (let X = 0; X < W; X += paso) { const q = (y * W + X) * 4, r = d[q] / 255, g = d[q + 1] / 255, b = d[q + 2] / 255, l = .299 * r + .587 * g + .114 * b; Y.push(l); if (Math.max(r, g, b) < .98 && l > .06) { const c = Math.max(r, g, b) - Math.min(r, g, b), w = Math.exp(-c * c / .06); R += w * aLin(r) ** 3; G += w * aLin(g) ** 3; B += w * aLin(b) ** 3; } }
    let t0 = 0, m0 = 0; if (G > 0 && R > 0 && B > 0) { const a = Math.log(R / G) / 3, b = Math.log(B / G) / 3; t0 = Math.max(-.5, Math.min(.5, (b - a) / 2)); m0 = Math.max(-.25, Math.min(.25, (a + b) / 2)); }
    const piel = caras.map((f) => ({ f, m: medir(d, W, H, f) })).filter((z) => z.m);
    // color medio de cada rostro
    for (const { f, m } of piel) if (m.color) { let a = 0, b = 0, c = 0, n = 0; const p = Math.max(1, Math.round(f.w / 40)); for (let y = Math.max(0, Math.round(f.y + f.h * .35)); y < Math.min(H, f.y + f.h * .8); y += p) for (let X = Math.max(0, Math.round(f.x + f.w * .25)); X < Math.min(W, f.x + f.w * .75); X += p) { const q = (y * W + X) * 4; if (Math.max(d[q], d[q + 1], d[q + 2]) > 250) continue; a += aLin(d[q] / 255); b += aLin(d[q + 1] / 255); c += aLin(d[q + 2] / 255); n++; } if (n > 20) LR.push([a / n, b / n, c / n, Math.sqrt(f.w * f.h)]); }
    let t = t0 * .55, m = m0 * .55;                                      // t: amarillo contra azul, m: magenta contra verde
    if (LR.length) {
      const tw = LR.reduce((a, c) => a + c[3], 0); let mejor = 1e9; const ta = t, ma = m;
      for (let i = -13; i <= 13; i++) for (let j = -7; j <= 7; j++) { const a = i * .05, b = j * .04, gr = Math.exp(a - b), gb = Math.exp(-a - b); let e = ((a - ta) / .45) ** 2 + ((b - ma) / .22) ** 2;
        for (const c of LR) { const r = aGam(c[0] * gr), g = aGam(c[1]), z = aGam(c[2] * gb), l = .299 * r + .587 * g + .114 * z, cb = .564 * (z - l), cr = .713 * (r - l), an = Math.abs(Math.atan2(cr, cb) - META) / RAD, st = Math.hypot(cb, cr) / l; e += c[3] / tw * (2.2 * (Math.max(0, an - 4) / 10) ** 2 + (Math.max(0, st - .27) / .1) ** 2 + (Math.max(0, .1 - st) / .05) ** 2); }
        if (e < mejor) { mejor = e; t = a; m = b; } }
    }
    let gr = Math.exp(t - m), gg = 1, gb = Math.exp(-t - m); { const n = .299 * gr + .587 * gg + .114 * gb; gr /= n; gg /= n; gb /= n; }
    // luz: una curva que aclara u oscurece sin quemar los blancos
    const cur = (de, a) => { const L = aLin(Math.max(.04, de)), T = aLin(a); return T * (1 - L) / (L * (1 - T)); }; let lz = 1;
    if (piel.length) { const w = piel.reduce((a, z) => a + z.f.w * z.f.h, 0), pr = (k) => piel.reduce((a, z) => a + z.m[k] * z.f.w * z.f.h, 0) / w, luz = pr('luz'), p95 = pr('p95'), p85 = pr('p85'); if (luz < .5) lz = 1 + (Math.min(6, cur(luz, .52)) - 1) * (1 - sm(.55, .8, p95)); else if (p85 > .8) lz = 1 + (Math.max(.45, cur(luz, .66)) - 1) * sm(.8, .92, p85); if (luz >= .5 && lz > 1) lz = 1; }
    else { const md = med(Y, .5), hi = med(Y, .97); if (md < .4) lz = 1 + (Math.min(2.6, cur(md, .42)) - 1) * (1 - .6 * sm(.7, .98, hi)); else if (md > .66) lz = Math.max(.6, cur(md, .6)); }
    if (lz > 1) lz = 1 + (lz - 1) * o.luz;
    const lut = [gr, gg, gb, 1].map((g) => { const T = new Float32Array(256); for (let i = 0; i < 256; i++) { const L = aLin(i / 255) * g; let v = aGam(Math.min(1, L * lz / (1 + L * (lz - 1)))); v += o.con * (v * v * (3 - 2 * v) - v) * 2; T[i] = v * 255; } return T; });
    // un blanco quemado no tiene color: se queda blanco en vez de pintarse
    for (let q = 0; q < d.length; q += 4) { const mn = Math.min(d[q], d[q + 1], d[q + 2]), bl = mn > 236 ? (mn - 236) / 19 : 0; const kl = sm(228, 255, Math.max(d[q], d[q + 1], d[q + 2])), S = lut[3]; let r = lut[0][d[q]], g = lut[1][d[q + 1]], b = lut[2][d[q + 2]]; if (kl) { r += (S[d[q]] - r) * kl; g += (S[d[q + 1]] - g) * kl; b += (S[d[q + 2]] - b) * kl; } if (bl) { const mx = Math.max(r, g, b); r += (mx - r) * bl; g += (mx - g) * bl; b += (mx - b) * bl; }
      const l = .299 * r + .587 * g + .114 * b, f = o.bn ? 0 : 1 + o.col * (1 - (Math.max(r, g, b) - Math.min(r, g, b)) / 255); d[q] = l + (r - l) * f + (o.bn ? 0 : o.cal); d[q + 1] = l + (g - l) * f + (o.bn ? 0 : o.cal * .25); d[q + 2] = l + (b - l) * f - (o.bn ? 0 : o.cal); }
    x.putImageData(I, 0, 0); return { t, m, lz };
  }
  /* o: {luz, con, col, cal, bn} o null para no tocar la foto completa; modo: retoque de piel */
  async function foto(cv, o, modo) {
    let caras = [], falla = ''; const quiere = modo && modo !== 'no'; if (!o && !quiere) return { n: 0 };
    try { await cargar(); caras = await rostros(cv); } catch (e) { falla = e.message || 'No se pudo cargar el retoque de piel.'; }
    const aj = o ? completa(cv, o, caras) : null, r = quiere && caras.length ? await retocar(cv, modo, o && o.bn, caras) : { n: 0 };
    return { n: caras.length, M: r.M, aj, falla };
  }

  async function retocar(cv, modo, bn, caras) {
    const F = modo === 'fuerte' ? 1 : .8, alisa = modo === 'natural' ? 0 : modo === 'suave' ? .5 : .65, W = cv.width, H = cv.height, x = cv.getContext('2d'), I = x.getImageData(0, 0, W, H), d = I.data;
    const M = caras.map((f) => medir(d, W, H, f)).filter(Boolean); if (!M.length) return { n: 0 };
    // mapa chico con los ajustes de cada persona; se mezclan donde dos personas están juntas
    const e = Math.max(1, Math.max(W, H) / 400), gw = Math.ceil(W / e) + 2, gh = Math.ceil(H / e) + 2, N = 9, G = new Float32Array(gw * gh * N), P = new Float32Array(gw * gh), T = new Float32Array(gw * gh);
    const lum = new Float32Array(gw * gh); for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const X = Math.min(W - 1, Math.round(i * e)), Y = Math.min(H - 1, Math.round(j * e)), q = (Y * W + X) * 4; lum[j * gw + i] = (.299 * d[q] + .587 * d[q + 1] + .114 * d[q + 2]) / 255; }
    for (const m of M) {
      const cx = m.x + m.w / 2, cy = m.y + m.h * .45, i0 = Math.max(0, Math.floor((cx - m.w * 2.6) / e)), i1 = Math.min(gw - 1, Math.ceil((cx + m.w * 2.6) / e)), ov = (X, Y) => zona(X / (m.w * .47), Y / (m.h * .6)), j0 = Math.max(0, Math.floor((cy - m.h * 1.6) / e)), j1 = Math.min(gh - 1, Math.ceil((cy + m.h * 6) / e));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const X = i * e - cx, Y = j * e - cy, cara = zona(X / (m.w * .95), Y / (m.h * 1.05)), cuerpo = zona(X / (m.w * 2.5), (Y - m.h * 2.2) / (m.h * 3.6)), luz = Math.max(zona(X / (m.w * 1.6), Y / (m.h * 1.6)), cuerpo * .7), w = Math.max(cara, cuerpo * .9), z = Math.max(w, luz); if (!z) continue;
        const k = j * gw + i, o = k * N, v = w + 1e-4; P[k] += v; T[k] = Math.max(T[k], w);
        G[o] += v * Math.cos(m.ang); G[o + 1] += v * Math.sin(m.ang); G[o + 2] += v * m.giro; G[o + 3] += v * m.baja; G[o + 4] = Math.max(G[o + 4], luz * m.sube); G[o + 5] = Math.max(G[o + 5], w * m.quema); G[o + 6] = Math.max(G[o + 6], ov(X, Y) * (m.color || m.quema > .4 ? 1 : 0) * sm(.74, .9, lum[k])); G[o + 7] += v * (m.color ? 1 : 0); G[o + 8] += v * Math.min(.24, Math.max(.13, m.sat * m.baja));
      }
    }
    for (let k = 0; k < P.length; k++) if (P[k]) for (const c of [0, 1, 2, 3, 7, 8]) G[k * N + c] /= P[k];
    const v = new Float32Array(N);
    for (let y = 0; y < H; y++) {
      const gy = y / e, j = Math.floor(gy), fy = gy - j;
      for (let X = 0; X < W; X++) {
        const gx = X / e, i = Math.floor(gx), k = j * gw + i, a = P[k], b = P[k + 1], c = P[k + gw], f = P[k + gw + 1]; if (!(a || b || c || f)) continue;
        const fx = gx - i, wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wc = (1 - fx) * fy, wf = fx * fy, col = wa * (a ? 1 : 0) + wb * (b ? 1 : 0) + wc * (c ? 1 : 0) + wf * (f ? 1 : 0); if (col <= 0) continue;
        for (let n = 0; n < N; n++) { const s = wa * G[k * N + n] + wb * G[(k + 1) * N + n] + wc * G[(k + gw) * N + n] + wf * G[(k + gw + 1) * N + n]; v[n] = n === 4 || n === 5 || n === 6 ? s : s / col; }
        const t = wa * T[k] + wb * T[k + 1] + wc * T[k + gw] + wf * T[k + gw + 1], q = (y * W + X) * 4;
        const r = d[q] / 255, g = d[q + 1] / 255, bl = d[q + 2] / 255; let l = .299 * r + .587 * g + .114 * bl, cb = .564 * (bl - l), cr = .713 * (r - l); const l0 = l;
        const u = cb * v[0] + cr * v[1], s = cr * v[0] - cb * v[1], ra = u > .004 ? s / u / .42 : 9, sk = 1 / (1 + ra * ra * ra * ra) * sm(.02, .075, u / Math.max(.06, l)), piel = t * sk * v[7];
        if (piel > .01) {                                             // tono: gira hacia la línea natural y empareja manchas
          const p = Math.min(1, piel * 1.25) * F, an = v[2] * p, co = Math.cos(an), si = Math.sin(an), s2 = s * (1 - .3 * p), u2 = u, x1 = u2 * v[0] - s2 * v[1], y1 = u2 * v[1] + s2 * v[0], z = 1 - (1 - v[3]) * p; cb = (x1 * co - y1 * si) * z; cr = (x1 * si + y1 * co) * z;
        }
        if (v[4] > .004) { const p = v[4] * F * (.7 + .3 * piel); l = l * (1 + p * Math.pow(1 - l, 1.3)); }      // falta de luz
        const br = v[6] * sm(.8, .97, l0), qu = Math.max(v[5] * Math.max(piel, br), br * .45);
        if (qu > .004 && l > .62) l = .62 + (l - .62) * (1 - .4 * qu * F);                       // zonas quemadas
        const re = l0 > .02 ? Math.min(1.9, l / l0) : 1; cb *= re; cr *= re;
        if (br > .004) { const p = br * F * .5, mg = v[8] * l; cb += (Math.cos(META) * mg - cb) * p; cr += (Math.sin(META) * mg - cr) * p; }
        if (bn) cb = cr = 0;
        const R = l + cr / .713, B = l + cb / .564; d[q] = R * 255; d[q + 2] = B * 255; d[q + 1] = (l - .299 * R - .114 * B) / .587 * 255;
      }
    }
    x.putImageData(I, 0, 0);
    if (alisa) for (const m of M) {                                     // suaviza manchas chicas; ojos, cejas y labios conservan su detalle
      const x0 = Math.max(0, Math.floor(m.x - m.w * .1)), y0 = Math.max(0, Math.floor(m.y - m.h * .25)), w = Math.min(W, Math.ceil(m.x + m.w * 1.1)) - x0, h = Math.min(H, Math.ceil(m.y + m.h * 1.1)) - y0, z = m.w / 26; if (w < 24 || h < 24 || z < 1.2) continue;
      const a = document.createElement('canvas'), b = document.createElement('canvas'), A = a.getContext('2d'), B = b.getContext('2d', { willReadFrequently: true }); a.width = Math.max(4, Math.round(w / z)); a.height = Math.max(4, Math.round(h / z)); b.width = w; b.height = h;
      A.imageSmoothingQuality = B.imageSmoothingQuality = 'high'; A.drawImage(cv, x0, y0, w, h, 0, 0, a.width, a.height); B.drawImage(a, 0, 0, w, h);
      const O = x.getImageData(x0, y0, w, h), o = O.data, S = B.getImageData(0, 0, w, h).data, cx = m.x + m.w / 2 - x0, cy = m.y + m.h * .45 - y0;
      for (let y = 0; y < h; y++) for (let X = 0; X < w; X++) { const p = zona((X - cx) / (m.w * .68), (y - cy) / (m.h * .75)); if (!p) continue; const q = (y * w + X) * 4, df = (.299 * (o[q] - S[q]) + .587 * (o[q + 1] - S[q + 1]) + .114 * (o[q + 2] - S[q + 2])) / 13, c = alisa * p / (1 + df * df * df * df); o[q] += (S[q] - o[q]) * c; o[q + 1] += (S[q + 1] - o[q + 1]) * c; o[q + 2] += (S[q + 2] - o[q + 2]) * c; }
      x.putImageData(O, x0, y0);
    }
    return { n: M.length, M };
  }
  window.Piel = { foto, cargar };
})();
