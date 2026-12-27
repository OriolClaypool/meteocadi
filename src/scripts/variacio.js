// Variació de temperatura en 24 hores de les estacions pròpies (mapa de Catalunya i rànquing de l'estudi): la lectura
// d'ara de /api/ara menys la temperatura de la mateixa hora d'ahir. /api/ara només porta les lectures d'avui: la d'ahir
// surt de l'arxiu hora a hora (/estudi-hores.json, el darrer dia desat; ta: mitjana de cada hora), interpolada entre els
// punts mitjos de les hores. Les del Meteocat ja venen calculades de /api/xema (dt, api/_xema.js).
import { todayMadrid } from '../lib/format.js';

let cache = null;
export async function loadHours() {
  if (cache && cache.at > Date.now() - 30 * 60e3) return cache.j;
  const j = await fetch('/estudi-hores.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (j) cache = { j, at: Date.now() };
  return j;
}

// Temperatura de l'estació id a l'instant ms, o null si l'arxiu no porta aquell dia (abans de les 6 del matí, quan ahir
// encara no s'ha desat) o hi falten les hores del voltant
export function tempAt(hrs, id, ms) {
  const v = hrs?.s?.[id];
  const at = new Date(ms);
  if (!v?.ta || !hrs.date || hrs.date !== todayMadrid(at)) return null;
  const [h, m] = at.toLocaleTimeString('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number);
  const T = (k) => { const i = v.h.indexOf(k); return i < 0 ? null : v.ta[i] ?? null; };
  // Primera i darrera mitja hora del dia: l'hora veïna és d'un altre dia, i val la mitjana de l'hora
  const x = Math.max(0, Math.min(23, h + m / 60 - 0.5));
  const a = Math.floor(x), f = x - a;
  const ta = T(a), tb = f ? T(a + 1) : ta;
  return ta == null || tb == null ? null : ta + f * (tb - ta);
}

// d: l'estació a /api/ara. { t24, dt } en °C, amb un decimal; null si no es pot calcular
export function variacio24(hrs, id, d) {
  if (d?.temp == null || !d.epoch) return { t24: null, dt: null };
  const before = tempAt(hrs, id, d.epoch * 1000 - 24 * 3600e3);
  if (before == null) return { t24: null, dt: null };
  const r1 = (x) => Math.round(x * 10) / 10;
  return { t24: r1(before), dt: r1(d.temp - before) };
}
