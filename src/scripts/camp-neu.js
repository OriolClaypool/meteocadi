// Capa de color de la neu (gruix i neu nova en 24 hores) del mapa de Catalunya.
// Només una vintena d'estacions de la XEMA mesuren la neu, gairebé totes al Pirineu, i amb la interpolació de les altres
// variables (camp.js) la neu d'un cim a 2.300 m omplia les valls del costat. Aquí:
// 1. Amb les mateixes estacions s'ajusta com creix la neu amb l'altitud: res per sota d'una cota (h0) i, d'allà fins a
//    TOP (2.000 m), en proporció; més amunt no creix més (als cims el vent se l'emporta).
// 2. De cada estació alta en surt la neu que li tocaria a TOP (sense passar gaire de la mitjana, si és més avall), i això és el que s'interpola (pes 1 / (d² + S²)), amb la
//    mitjana de totes com una estació més a SH km: lluny de qualsevol sensor mana la mitjana.
// 3. A cada píxel es torna a baixar a l'altitud del terreny (public/dem-neu.png, uns 400 m), i a prop de cada estació se
//    suma el que li falta (o li sobra) perquè el color quadri amb l'etiqueta.
// Res no passa del màxim mesurat, i a més de MAX_KM de qualsevol sensor no es pinta.
// Validació deixant fora cada estació (hiverns 2024-25, 2025-26 i desembre del 2026): gruix, 94 dies, error mitjà de
// 21,5 cm (41 amb la interpolació de les altres variables); a les estacions de menys de 1.500 m, 1 cm (52); a les altes,
// 30,5 cm (36). Neu nova, 52 dies amb nevada: 4,8 cm (6,4).
import { FB, FW, FH, HI, FIELD, rowLat, colLng, toPx, paintClasses } from './camp.js';

const TOP = 2000;
const S2 = 2 * 2;
const SH = 25;
const MAX_KM = 35;
const DEM_SCALE = 2; // dem-neu.png: la graella del camp × 2, en trams de 12,5 m (0 fora de Catalunya)
const DEM_STEP = 12.5;

const share = (z, h0) => Math.max(0, Math.min(1, (z - h0) / (TOP - h0)));
const km2 = (la1, lo1, la2, lo2) => {
  const dx = (lo2 - lo1) * 111.32 * Math.cos((la1 * Math.PI) / 180), dy = (la2 - la1) * 111.32;
  return dx * dx + dy * dy;
};

export async function loadDemNeu() {
  const img = new Image();
  img.src = '/dem-neu.png';
  await img.decode();
  const cv = document.createElement('canvas');
  cv.width = img.naturalWidth;
  cv.height = img.naturalHeight;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.drawImage(img, 0, 0);
  const d = c.getImageData(0, 0, cv.width, cv.height).data;
  if (cv.width !== FW * DEM_SCALE || cv.height !== FH * DEM_SCALE) throw new Error('dem-neu.png: mida inesperada');
  const z = new Float32Array(cv.width * cv.height);
  for (let i = 0; i < z.length; i++) z[i] = d[i * 4] * DEM_STEP;
  return z;
}

// Cota a partir de la qual hi ha neu (h0) i neu mitjana a TOP (k), per mínims quadrats
export function snowTrend(pts) {
  let best = null;
  for (let h0 = 0; h0 <= TOP - 200; h0 += 50) {
    let xx = 0, xv = 0;
    for (const p of pts) { const x = share(p.alt, h0); xx += x * x; xv += x * p.v; }
    if (xx < 1e-9) continue;
    const k = xv / xx;
    let e = 0;
    for (const p of pts) e += (p.v - k * share(p.alt, h0)) ** 2;
    if (!best || e < best.e) best = { e, h0, k };
  }
  return best;
}

// Sensors que no quadren: 0 cm per sobre de 1.800 m quan 3 estacions altes o més, a menys de 40 km, en tenen 20 cm o
// més de mediana (vent o sensor avariat; no es pot saber quin dels dos). L'etiqueta hi és, però no compta per al color.
export function oddSensors(list) {
  const high = list.filter((s) => s.alt >= 1800 && s.snow != null);
  return new Set(high.filter((s) => {
    if (s.snow > 0) return false;
    const near = high.filter((o) => o !== s && km2(s.lat, s.lng, o.lat, o.lng) < 1600).map((o) => o.snow).sort((a, b) => a - b);
    return near.length >= 3 && near[Math.floor(near.length / 2)] >= 20;
  }).map((s) => s.id));
}

// pts: [{ lat, lng, alt, v }]. Retorna { raw, web, alpha } com computeField, o null si no n'hi ha prou estacions altes.
export function computeSnow(pts, key, { mask, maskHi, dem, alpha = null, relief = null }) {
  const cfg = FIELD[key];
  if (!cfg || !mask || !dem || pts.length < 8 || pts.filter((p) => p.alt >= 1800).length < 5) return null;
  const max = Math.max(...pts.map((p) => p.v));
  const trend = max > 0 ? snowTrend(pts) : { h0: 0, k: 0 };
  const { h0, k } = trend;
  const ref = pts.filter((p) => share(p.alt, h0) >= 0.3).map((p) => ({ ...p, i: Math.min(p.v / share(p.alt, h0), Math.max(p.v, 1.3 * k)) }));
  const w0 = 1 / (SH * SH + S2);
  const index = (lat, lng) => {
    let sw = w0, sv = w0 * k;
    for (const p of ref) { const w = 1 / (km2(lat, lng, p.lat, p.lng) + S2); sw += w; sv += w * p.i; }
    return sv / sw;
  };
  // El que falta o sobra a cada estació: s'esvaeix en uns 8 km i no baixa a les valls de més avall
  const rest = pts.map((p) => ({ ...p, r: p.v - Math.min(max, index(p.lat, p.lng) * share(p.alt, h0)) })).filter((p) => Math.abs(p.r) >= 0.5);

  // A la graella del camp: la neu a TOP (I; NaN on no es calcula)
  const I = new Float32Array(FW * FH).fill(NaN);
  for (let y = 0; y < FH; y++) {
    const lat = rowLat(y);
    for (let x = 0; x < FW; x++) {
      const i = y * FW + x;
      if (!(mask[i] || mask[i - 3] || mask[i + 3] || mask[i - 3 * FW] || mask[i + 3 * FW])) continue;
      const lng = colLng(x);
      if (pts.some((p) => km2(lat, lng, p.lat, p.lng) <= MAX_KM * MAX_KM)) I[i] = index(lat, lng);
    }
  }
  const bilinear = (g, w, h, x, y) => {
    const c = Math.max(0, Math.min(w - 2, Math.floor(x))), r = Math.max(0, Math.min(h - 2, Math.floor(y)));
    const tx = Math.max(0, Math.min(1, x - c)), ty = Math.max(0, Math.min(1, y - r)), i = r * w + c;
    return (g[i] * (1 - tx) + g[i + 1] * tx) * (1 - ty) + (g[i + w] * (1 - tx) + g[i + w + 1] * tx) * ty;
  };
  // Les correccions, en píxels de la capa (HI × la graella)
  const kmPx = ((FB.lng1 - FB.lng0) / (FW * HI)) * 111.32 * Math.cos((42.4 * Math.PI) / 180);
  const spots = rest.map((p) => { const [x, y] = toPx(p.lng, p.lat); return { x: x * HI, y: y * HI, alt: p.alt, r: p.r }; });
  const reach = 12 / kmPx, s2 = 2 * (4 / kmPx) ** 2;
  const at = (ox, oy) => {
    const gx = (ox + 0.5) / HI - 0.5, gy = (oy + 0.5) / HI - 0.5;
    const v = bilinear(I, FW, FH, gx, gy);
    if (v !== v) return NaN;
    const z = bilinear(dem, FW * DEM_SCALE, FH * DEM_SCALE, ((ox + 0.5) / HI) * DEM_SCALE - 0.5, ((oy + 0.5) / HI) * DEM_SCALE - 0.5);
    let d = v * share(z, h0);
    for (const p of spots) {
      const dx = ox - p.x, dy = oy - p.y;
      if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
      d += p.r * Math.exp(-(dx * dx + dy * dy) / s2) * Math.max(0, Math.min(1, (z - p.alt + 250) / 150));
    }
    return Math.min(max, Math.max(0, d));
  };
  return { ...paintClasses(null, cfg, mask, maskHi, alpha ?? cfg.alpha, { at, relief }), alpha: cfg.alpha, h0, k };
}
