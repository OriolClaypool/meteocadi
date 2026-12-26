// Detall del mapa 3D: quan t'acostes al terreny, la foto aèria (20-25 cm per píxel) i un relleu més fi.
// Tot ho demana el navegador als serveis oberts de cada organisme, peça a peça i només del tros que es mira. Si un servei
// falla, el mapa es queda amb la imatge i el relleu de base.
//
// Foto: ICGC a Catalunya, IGN a França, IGN d'Espanya (PNOA) a la ratlla amb l'Aragó i Govern d'Andorra a Andorra. Relleu fi:
// el del repositori a la zona central i on s'ajunten dos països o hi ha Andorra o l'Aragó; a la resta, el model de 5 m de
// l'ICGC i l'RGE ALTI de l'IGN. D'on surt cada bloc ho diu l'índex de cada zona (public/3d/pirineu/<zona>/index.json), fet a partir del que cobreix de debò cada servei.
// Llicències: ICGC, IGN d'Espanya i Govern d'Andorra, CC BY 4.0; IGN, Licence Ouverte 2.0. Es citen al peu del mapa.
import { toLatLng } from './utm.js';

const q = '&service=WMS&version=1.3.0&request=GetMap&styles=&format=image/jpeg';
const WMS = {
  i: `https://geoserveis.icgc.cat/servei/catalunya/orto-territorial/wms?layers=ortofoto_color_vigent&crs=EPSG:25831${q}`,
  f: `https://data.geopf.fr/wms-r/wms?layers=HR.ORTHOIMAGERY.ORTHOPHOTOS&crs=EPSG:32631${q}`,
  e: `https://www.ign.es/wms-inspire/pnoa-ma?layers=OI.OrthoimageCoverage&crs=EPSG:25831${q}`,
  a: `https://sig.govern.ad/server/services/IDE/ortofotos/MapServer/WMSServer?layers=7&crs=EPSG:25831${q}`, // Orto2025
};
const RELLEU_F = 'https://data.geopf.fr/wms-r/wms?layers=ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES&crs=EPSG:32631&service=WMS&version=1.3.0&request=GetMap&styles=normal&format=image/x-bil;bits=32';
const RELLEU_I = 'https://geoserveis.icgc.cat/servei/catalunya/contextmaps-terreny-5m-rgb/wmts/13';

const foto = (font, box, px) => `${WMS[font]}&bbox=${box.map((v) => v.toFixed(2)).join(',')}&width=${px}&height=${px}`;
const CORE = [387500, 4692500], BW = 1937.5, BH = 2000; // cantonada nord-oest de la zona central i mida dels blocs (motor.js)
// D'Andorra n'hi ha una còpia pròpia de la foto a mitja distància (nivell 0, un bloc per imatge): el servidor del Govern triga de 3 a
// 15 segons per peça. Fa 1036 px amb 14 de marge, i la peça de 1024 px que demana el motor hi cau píxel sobre píxel
const ANDORRA = 'pirineu/andorra-1/', MA = 14 / 1008;
const SM = 387, DX = BW / 384, DY = BH / 384; // el relleu fi que espera el motor: 385 mostres i una més per banda

// Files d'una taula comprimides com «i18a42»: lletra i quantes vegades es repeteix («-», un bloc que és d'una altra zona)
const obre = (files) => files.map((f) => f.replace(/([a-z-])(\d+)/g, (_, c, n) => c.repeat(n)));

// Al racó del nord-est de la zona central, ja a França, la foto de l'ICGC és en blanc
const BLANC = [415950, 4691900];

// Zona central i, amb l'índex de cada zona (que pot arribar més tard), la resta. imatge() i relleu() són els que demana el motor.
export function fonts(base) {
  const zones = [];
  const nostra = (col, fila) => col >= 0 && col < 16 && fila >= 0 && fila < 13; // la zona central
  const zona = (col, fila) => zones.find(({ zona: [c, r, w, h], relleu: t }) => col >= c && col < c + w && fila >= r && fila < r + h && t[fila - r][col - c] !== '-');
  const llegeix = async (url, signal) => { const r = await fetch(url, { signal }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r; };

  // ---- foto ----
  async function andorra([x0, y0, x1, y1], px, col, fila, signal) {
    const im = await createImageBitmap(await (await llegeix(`${base}${ANDORRA}${col}_${fila}.webp`, signal)).blob(), { colorSpaceConversion: 'none' });
    const cv = document.createElement('canvas'), x = cv.getContext('2d'), kx = im.width / (BW * (1 + 2 * MA)), ky = im.height / (BH * (1 + 2 * MA));
    cv.width = cv.height = px; x.imageSmoothingQuality = 'high';
    x.drawImage(im, (x0 - CORE[0] - (col - MA) * BW) * kx, (CORE[1] - (fila - MA) * BH - y1) * ky, (x1 - x0) * kx, (y1 - y0) * ky, 0, 0, px, px);
    im.close();
    return createImageBitmap(cv);
  }
  async function imatge(box, px, nivell, col, fila, signal) {
    const b = 2 ** nivell, t = zona(Math.floor(col / b), Math.floor(fila / b)), k = 4 >> nivell;
    if (!t) return box[2] > BLANC[0] && box[3] > BLANC[1] ? null : foto('i', box, px);
    const f = t.foto, c0 = col * k - t.zona[0] * 4, r0 = fila * k - t.zona[1] * 4, cel = new Map(); // quines caselles (484 × 500 m) surten de cada foto
    for (let r = 0; r < k; r++) for (let c = 0; c < k; c++) { const q = f[r0 + r][c0 + c]; cel.set(q, [...(cel.get(q) || []), [c, r]]); }
    if (!nivell && cel.has('a')) try { return await andorra(box, px, col, fila, signal); } catch (e) { if (signal.aborted) throw e; /* es demana al servidor */ }
    if (cel.size === 1) return foto([...cel.keys()][0], box, px);
    // La peça agafa dos o tres països: es demana cada foto i se'n fa una de sola
    const im = await Promise.all([...cel.keys()].map(async (q) => {
      const b = await (await llegeix(foto(q, box, px), signal)).blob();
      if (!/^image/.test(b.type)) throw new Error('imatge');
      return createImageBitmap(b, { colorSpaceConversion: 'none' });
    }));
    const cv = document.createElement('canvas'), x = cv.getContext('2d'), p = (i) => Math.round((i * px) / k);
    cv.width = cv.height = px;
    [...cel.values()].forEach((l, i) => { for (const [c, r] of l) x.drawImage(im[i], p(c), p(r), p(c + 1) - p(c), p(r + 1) - p(r), p(c), p(r), p(c + 1) - p(c), p(r + 1) - p(r)); im[i].close(); });
    return createImageBitmap(cv);
  }

  // ---- relleu fi ----
  const cau = new Map(); // darreres tessel·les del relleu de l'ICGC
  function tessella(x, y) {
    const k = `${x}/${y}`;
    let t = cau.get(k);
    if (t) { cau.delete(k); cau.set(k, t); return t; }
    t = llegeix(`${RELLEU_I}/${x}/${y}.png`).then((r) => r.arrayBuffer()).then(altitudsPng);
    t.catch(() => cau.delete(k));
    cau.set(k, t);
    if (cau.size > 10) cau.delete(cau.keys().next().value);
    return t;
  }
  async function catalunya(col, fila) {
    // Els píxels de cada mostra (Web Mercator, tessel·les de 512), exactes cada 32 mostres i interpolats entremig
    const N = 13, U = new Float64Array(N * N), V = new Float64Array(N * N), M = 2 ** 13 * 512;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const [lat, lng] = toLatLng(CORE[0] + col * BW + (i * 32.5 - 1) * DX, CORE[1] - fila * BH - (j * 32.5 - 1) * DY), s = Math.sin((lat * Math.PI) / 180);
      U[j * N + i] = (0.5 + lng / 360) * M - 0.5; V[j * N + i] = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * M - 0.5;
    }
    const x0 = Math.floor(Math.min(...U) / 512), x1 = Math.floor((Math.max(...U) + 1) / 512), y0 = Math.floor(Math.min(...V) / 512), y1 = Math.floor((Math.max(...V) + 1) / 512), w = x1 - x0 + 1, T = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) T.push(tessella(x, y));
    const t = await Promise.all(T), z = new Float32Array(SM * SM), at = (x, y) => t[((y >> 9) - y0) * w + (x >> 9) - x0][(y & 511) * 512 + (x & 511)];
    for (let j = 0; j < SM; j++) for (let i = 0; i < SM; i++) {
      const a = i / 32.5, b = j / 32.5, p = Math.min(N - 2, a | 0), r = Math.min(N - 2, b | 0), f = a - p, g = b - r, k = r * N + p;
      const m = (A) => (A[k] * (1 - f) + A[k + 1] * f) * (1 - g) + (A[k + N] * (1 - f) + A[k + N + 1] * f) * g, u = m(U), v = m(V), x = Math.floor(u), y = Math.floor(v), s = u - x, q = v - y;
      z[j * SM + i] = (at(x, y) * (1 - s) + at(x + 1, y) * s) * (1 - q) + (at(x, y + 1) * (1 - s) + at(x + 1, y + 1) * s) * q;
    }
    if (z.some((v) => !(v > 0))) throw new Error('relleu buit');
    return z;
  }
  async function franca(col, fila) {
    // Es demana a 10 m (150 KB per bloc) i es torna a 5 m, suavitzat: el servei dona el valor més proper, sense mitjana
    const n = 196, x = CORE[0] + col * BW - 3 * DX, y = CORE[1] - fila * BH + 3 * DY;
    const b = await (await llegeix(`${RELLEU_F}&bbox=${[x - DX, y - (2 * n - 1) * DY, x + (2 * n - 1) * DX, y + DY].map((v) => v.toFixed(3)).join(',')}&width=${n}&height=${n}`)).arrayBuffer();
    if (b.byteLength !== n * n * 4) throw new Error('relleu');
    const h = new Float32Array(b), z = new Float32Array(SM * SM);
    if (h.some((v) => !(v > 0 && v < 4000))) throw new Error('relleu buit');
    const s = new Float32Array(n * n), P = (i, j) => Math.max(0, Math.min(n - 1, j)) * n + Math.max(0, Math.min(n - 1, i));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) s[j * n + i] = 0.76 * h[j * n + i] + 0.06 * (h[P(i - 1, j)] + h[P(i + 1, j)] + h[P(i, j - 1)] + h[P(i, j + 1)]);
    for (let j = 0; j < SM; j++) for (let i = 0; i < SM; i++) {
      const u = (i + 2) / 2, v = (j + 2) / 2, a = u | 0, c = v | 0, f = u - a, g = v - c, k = c * n + a;
      z[j * SM + i] = (s[k] * (1 - f) + s[k + 1] * f) * (1 - g) + (s[k + n] * (1 - f) + s[k + n + 1] * f) * g;
    }
    return z;
  }
  function relleu(col, fila) {
    if (nostra(col, fila)) return `${base}relleu/${col}-${fila}.bin`;
    const t = zona(col, fila), k = t?.relleu[fila - t.zona[1]][col - t.zona[0]];
    return k === 'p' ? `${t.url}relleu/${col}_${fila}.bin` : k === 'c' ? catalunya(col, fila) : k === 'f' ? franca(col, fila) : null;
  }

  return { imatge, relleu, amplia(index, url) { zones.push({ zona: index.zona, foto: obre(index.foto), relleu: obre(index.relleu), url }); } };
}

// Altituds d'una tessel·la PNG de l'ICGC (RGB: −10000 + valor × 0,1 m). Es llegeix a mà i no amb un canvas perquè alguns
// navegadors (Brave, Firefox amb la protecció activada) hi canvien una mica els colors, i aquí un color és una altitud.
async function altitudsPng(buf) {
  const d = new DataView(buf), b = new Uint8Array(buf), idat = [];
  let w = 0, h = 0, n = 0;
  for (let p = 8; p < b.length;) {
    const len = d.getUint32(p), tipus = String.fromCharCode(...b.subarray(p + 4, p + 8));
    if (tipus === 'IHDR') { w = d.getUint32(p + 8); h = d.getUint32(p + 12); n = { 2: 3, 6: 4 }[b[p + 17]]; if (b[p + 16] !== 8 || !n || b[p + 20]) throw new Error('png'); }
    else if (tipus === 'IDAT') idat.push(b.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const r = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const f = w * n, z = new Float32Array(w * h);
  let up = new Uint8Array(f);
  for (let y = 0, p = 0; y < h; y++) {
    const t = r[p++], l = r.subarray(p, p + f);
    p += f;
    for (let i = 0; i < f; i++) {
      const a = i >= n ? l[i - n] : 0, u = up[i];
      if (t === 1) l[i] += a;
      else if (t === 2) l[i] += u;
      else if (t === 3) l[i] += (a + u) >> 1;
      else if (t === 4) { const c = i >= n ? up[i - n] : 0, g = a + u - c, pa = Math.abs(g - a), pb = Math.abs(g - u), pc = Math.abs(g - c); l[i] += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
    }
    for (let x = 0; x < w; x++) z[y * w + x] = -10000 + (l[x * n] * 65536 + l[x * n + 1] * 256 + l[x * n + 2]) * 0.1;
    up = l;
  }
  return z;
}
