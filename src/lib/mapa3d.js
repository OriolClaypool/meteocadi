// Dades del mapa 3D (/mapa/3d) que es preparen en compilar: les estacions amb la ubicació aproximada, els llocs i els
// dies que es poden tornar a veure hora a hora.
import fs from 'node:fs';
import path from 'node:path';
import { loadDays, suspicious } from './archive.js';
import { dayShort, dayMonthShort } from './format.js';

const ROOT = path.resolve(process.env.DADES_DIR || 'dades');
const file = (day) => path.join(ROOT, day.slice(0, 4), 'hores', `${day}.json`);
const r1 = (v) => (v == null || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 10) / 10);

export function hourlyDays() {
  const out = [];
  if (!fs.existsSync(ROOT)) return out;
  for (const y of fs.readdirSync(ROOT)) {
    const dir = path.join(ROOT, y, 'hores');
    if (!/^\d{4}$/.test(y) || !fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) if (/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) out.push(f.slice(0, 10));
  }
  return out.sort();
}

// Un dia hora a hora, amb les columnes sempre de 24 valors i el control de qualitat de l'arxiu aplicat: si aquell dia
// una variable d'una estació es va descartar, no hi surt.
export function dayData(day) {
  const j = JSON.parse(fs.readFileSync(file(day), 'utf8'));
  const d = loadDays().find((x) => x.date === day);
  const susp = d ? suspicious(d) : new Set();
  const s = {};
  for (const [id, v] of Object.entries(j.stations || {})) {
    const q = d?.stations?.[id];
    if (!v?.h?.length || !q) continue;
    const col = (k, use) => {
      const a = new Array(24).fill(null);
      if (use && Array.isArray(v[k])) v.h.forEach((h, i) => { if (h >= 0 && h < 24) a[h] = r1(v[k][i]); });
      return a;
    };
    const temp = q.tempHigh != null && q.tempLow != null && !susp.has(id), wind = q.windgustHigh != null;
    s[id] = { t: col('tempAvg', temp), g: col('windgustHigh', wind), w: col('windspeedAvg', wind), d: col('winddirAvg', wind), r: col('rain', q.precipTotal != null) };
  }
  return { date: day, s };
}

// Els dies que s'ofereixen: ahir i els darrers dies amb pluja, neu o vent forts (un de cada, com a molt quatre en total)
export function pickDays(max = 4) {
  const days = hourlyDays();
  if (!days.length) return [];
  const last = days[days.length - 1], byDate = new Map(loadDays().map((d) => [d.date, d]));
  const label = (d) => `${dayShort(d)} ${dayMonthShort(d)}`;
  const out = [{ date: last, name: 'Ahir', sub: label(last) }];
  const info = days.slice(0, -1).reverse().map((date) => {
    const st = Object.values(byDate.get(date)?.stations || {});
    const v = (k) => st.map((s) => s[k]).filter((x) => x != null).sort((a, b) => b - a);
    const rain = v('precipTotal'), gust = v('windgustHigh'), high = v('tempAvg').reverse();
    return { date, rain: rain[Math.floor(rain.length / 2)] ?? 0, gust: gust[2] ?? 0, cold: high[1] ?? 99 };
  });
  const best = (f, score) => info.filter(f).sort((a, b) => score(b) - score(a))[0];
  for (const [name, layer, d] of [
    ['Nevada', 'neu', best((x) => x.rain >= 3 && x.cold <= 1.5, (x) => x.rain)],
    ['Ventada', 'vent', best((x) => x.gust >= 60, (x) => x.gust)],
    ['Pluja', 'pluja', best((x) => x.rain >= 10 && x.cold > 1.5, (x) => x.rain)],
  ]) if (d && !out.some((o) => o.date === d.date) && out.length < max) out.push({ date: d.date, name, sub: label(d.date), layer });
  return out;
}
