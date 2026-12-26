// Camps de color i de vent del mapa 3D, calculats al navegador amb les estacions de la xarxa i l'altitud del terreny.
// Temperatura: una recta segons l'altitud (la d'aquella hora) i, a sobre, el que s'aparta cada estació, amb el pes
// segons la distància i, sobretot, la diferència d'altitud (100 m de desnivell compten com 5 km): així l'aire fred de
// les fondalades es queda a baix i no puja pels vessants. Validació deixant fora cada estació, 1.892 hores del 5/10 al
// 23/12/2026: 0,99 °C d'error mitjà (1,15 amb la recta sola i 1,16 sense comptar el desnivell).
import { ramp, SCALES, rainClasses } from '../../lib/escales.js';

const KZ = 0.05; // km horitzontals per metre de desnivell
const S2 = 9; // km²

export function profile(pts) {
  const n = pts.length;
  if (n < 3) return null;
  const mz = pts.reduce((a, p) => a + p.alt, 0) / n, mv = pts.reduce((a, p) => a + p.v, 0) / n;
  let a = 0, b = 0;
  for (const p of pts) { a += (p.alt - mz) ** 2; b += (p.alt - mz) * (p.v - mv); }
  const k = a ? Math.max(-0.0098, Math.min(0.003, b / a)) : -0.0065;
  return (z) => mv + k * (z - mz);
}

// Funció (x, y, z) → valor. pts: [{ x, y, alt, v }]
export function tempAt(pts) {
  const f = profile(pts);
  if (!f) return null;
  const q = pts.map((p) => ({ x: p.x / 1000, y: p.y / 1000, z: p.alt, r: p.v - f(p.alt) }));
  return (x, y, z) => {
    let sw = 0, sv = 0;
    x /= 1000; y /= 1000;
    for (const p of q) {
      const dz = KZ * (p.z - z), d = (p.x - x) ** 2 + (p.y - y) ** 2 + dz * dz + S2, w = 1 / (d * Math.sqrt(d));
      sw += w; sv += w * p.r;
    }
    return f(z) + sv / sw;
  };
}

// La cota de 0 °C que surt de les estacions: on el perfil de temperatura (a la mitjana de la zona) creua el zero.
// Més amunt de l'estació més alta s'allarga amb 6,5 °C per quilòmetre.
export function freezing(pts) {
  if (pts.length < 4) return null;
  const s = [...pts].sort((a, b) => a.alt - b.alt), top = s.slice(-3);
  const g = tempAt(pts), cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const zt = s[s.length - 1].alt;
  let prev = null;
  // De dalt cap avall: l'última vegada que l'aire passa a estar per sobre de zero (les inversions no compten)
  for (let z = zt; z >= 600; z -= 25) {
    const v = g(cx, cy, z);
    if (v > 0) return prev == null ? Math.min(4500, zt + v / 0.0065) : z + 25 * (v / (v - prev));
    prev = v;
  }
  return top.length ? 600 : null;
}

// Graella d'altituds de la zona per pintar-hi els camps: es fa una sola vegada (−1 on encara no se sap)
export function altGrid(motor, bbox, w, h) {
  const z = new Float32Array(w * h), [x0, y0, x1, y1] = bbox;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) z[j * w + i] = motor.altitude(x0 + ((i + 0.5) / w) * (x1 - x0), y1 - ((j + 0.5) / h) * (y1 - y0)) ?? -1;
  return { z, w, h, bbox };
}

// Fora de l'abast de les estacions el color s'esvaeix: no hi ha dades que l'aguantin
function fade(pts, x, y, near, far) {
  let m = Infinity;
  for (const p of pts) m = Math.min(m, (p.x - x) ** 2 + (p.y - y) ** 2);
  const d = (Math.sqrt(m) - near) / (far - near);
  return d <= 0 ? 1 : d >= 1 ? 0 : 1 - d * d * (3 - 2 * d);
}
export function reach(grid, pts, near = 5000, far = 9500) {
  const { w, h, bbox: [x0, y0, x1, y1] } = grid, a = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const e = Math.min(i, j, w - 1 - i, h - 1 - j) / 12;
    a[j * w + i] = grid.z[j * w + i] < 0 ? 0 : fade(pts, x0 + ((i + 0.5) / w) * (x1 - x0), y1 - ((j + 0.5) / h) * (y1 - y0), near, far) * Math.min(1, e);
  }
  return a;
}

const LUT = {};
function lut(key, lo, hi) {
  const id = `${key}${lo}${hi}`;
  if (LUT[id]) return LUT[id];
  const t = new Uint8Array(1024 * 3), { stops, step } = SCALES[key];
  for (let i = 0; i < 1024; i++) { const c = ramp(stops, lo + ((hi - lo) * i) / 1023, step); t[i * 3] = c[1]; t[i * 3 + 1] = c[2]; t[i * 3 + 2] = c[3]; }
  return (LUT[id] = t);
}

export function paintTemp(img, grid, mask, pts) {
  const g = tempAt(pts);
  if (!g) return false;
  const { z, w, h, bbox: [x0, y0, x1, y1] } = grid, d = img.data, L = lut('t', -20, 45);
  for (let j = 0, k = 0; j < h; j++) {
    const y = y1 - ((j + 0.5) / h) * (y1 - y0);
    for (let i = 0; i < w; i++, k++) {
      if (mask[k] <= 0) { d[k * 4 + 3] = 0; continue; }
      const v = g(x0 + ((i + 0.5) / w) * (x1 - x0), y, z[k]), q = Math.max(0, Math.min(1023, Math.round(((v + 20) / 65) * 1023))) * 3;
      d[k * 4] = L[q]; d[k * 4 + 1] = L[q + 1]; d[k * 4 + 2] = L[q + 2]; d[k * 4 + 3] = 255 * mask[k];
    }
  }
  return true;
}

// Ratxes: el mateix pes per desnivell que la temperatura, sense recta (el vent no canvia de manera regular amb l'altitud)
export function paintGust(img, grid, mask, pts) {
  if (pts.length < 3) return false;
  const { z, w, h, bbox: [x0, y0, x1, y1] } = grid, d = img.data, L = lut('gust', 0, 110);
  const q = pts.map((p) => ({ x: p.x / 1000, y: p.y / 1000, z: p.alt, v: p.v }));
  for (let j = 0, k = 0; j < h; j++) {
    const y = (y1 - ((j + 0.5) / h) * (y1 - y0)) / 1000;
    for (let i = 0; i < w; i++, k++) {
      if (mask[k] <= 0) { d[k * 4 + 3] = 0; continue; }
      const x = (x0 + ((i + 0.5) / w) * (x1 - x0)) / 1000;
      let sw = 0, sv = 0;
      for (const p of q) { const dz = KZ * (p.z - z[k]), e = (p.x - x) ** 2 + (p.y - y) ** 2 + dz * dz + S2, c = 1 / (e * Math.sqrt(e)); sw += c; sv += c * p.v; }
      const c = Math.max(0, Math.min(1023, Math.round((sv / sw / 110) * 1023))) * 3;
      d[k * 4] = L[c]; d[k * 4 + 1] = L[c + 1]; d[k * 4 + 2] = L[c + 2]; d[k * 4 + 3] = 255 * mask[k];
    }
  }
  return true;
}

// Pluja acumulada, amb les classes i els colors dels altres mapes: s'interpola log(1 + mm) amb la distància
export function paintRain(img, grid, mask, pts, max) {
  const { w, h, bbox: [x0, y0, x1, y1] } = grid, d = img.data, { floor } = rainClasses(max), { stops } = SCALES.rain;
  const q = pts.map((p) => ({ x: p.x / 1000, y: p.y / 1000, l: Math.log1p(Math.max(0, p.v)) }));
  if (q.length < 3) return false;
  for (let j = 0, k = 0; j < h; j++) {
    const y = (y1 - ((j + 0.5) / h) * (y1 - y0)) / 1000;
    for (let i = 0; i < w; i++, k++) {
      if (mask[k] <= 0) { d[k * 4 + 3] = 0; continue; }
      const x = (x0 + ((i + 0.5) / w) * (x1 - x0)) / 1000;
      let sw = 0, sv = 0;
      for (const p of q) { const c = 1 / ((p.x - x) ** 2 + (p.y - y) ** 2 + 4) ** 1.25; sw += c; sv += c * p.l; }
      const mm = Math.expm1(sv / sw);
      if (mm < floor) { d[k * 4 + 3] = 0; continue; }
      const c = ramp(stops, mm, true);
      d[k * 4] = c[1]; d[k * 4 + 1] = c[2]; d[k * 4 + 2] = c[3]; d[k * 4 + 3] = 255 * mask[k];
    }
  }
  return true;
}

// Vent (km/h cap a l'est i cap al nord) en una graella grossa, amb el mateix pes per desnivell que la temperatura: les
// carenes segueixen les estacions altes i les valls, les baixes. pts: [{ x, y, alt, w (km/h), d (graus) }]
export function windField(grid, pts, n = 48) {
  const { bbox: [x0, y0, x1, y1] } = grid, m = Math.round((n * (y1 - y0)) / (x1 - x0));
  const u = new Float32Array(n * m), v = new Float32Array(n * m);
  const q = pts.map((p) => { const s = p.w, a = (p.d * Math.PI) / 180; return { x: p.x / 1000, y: p.y / 1000, z: p.alt, u: -s * Math.sin(a), v: -s * Math.cos(a), s }; });
  if (!q.length) return null;
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const fx = (i + 0.5) / n, fy = (j + 0.5) / m;
    const z = grid.z[Math.floor(fy * grid.h) * grid.w + Math.floor(fx * grid.w)], x = (x0 + fx * (x1 - x0)) / 1000, y = (y1 - fy * (y1 - y0)) / 1000;
    let sw = 0, a = 0, b = 0, s = 0;
    for (const p of q) { const dz = KZ * (p.z - z), d = (p.x - x) ** 2 + (p.y - y) ** 2 + dz * dz + S2, c = 1 / (d * Math.sqrt(d)); sw += c; a += c * p.u; b += c * p.v; s += c * p.s; }
    // La direcció és la de la suma; la força, la mitjana (si no, dues estacions oposades s'anul·larien)
    const l = Math.hypot(a, b) || 1;
    u[j * n + i] = ((a / l) * s) / sw; v[j * n + i] = ((b / l) * s) / sw;
  }
  return { u, v, w: n, h: m, bbox: grid.bbox };
}
