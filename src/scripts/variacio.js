// Variació de temperatura en 24 hores de les estacions pròpies (mapa de Catalunya i rànquing de l'estudi): la lectura
// d'ara de /api/ara menys la temperatura de la mateixa hora d'ahir. /api/ara només porta les lectures d'avui: la d'ahir
// surt de l'arxiu hora a hora (/estudi-hores.json, el darrer dia desat; ta: mitjana de cada hora), interpolada entre els
// punts mitjos de les hores. Les del Meteocat ja venen calculades de /api/xema (dt, api/_xema.js).
import { todayMadrid, dayMonth } from '../lib/format.js';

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

// ---------------------------------------------------------------- la mínima i la màxima respecte del dia abans
// (Oriol, 2/1/2027: "sobretot em sembla més interessant veure la mínima"). Camps: 'tmin' i 'tmax'.
// La mínima i la màxima d'avui només es comparen quan ja s'han assolit: la mínima, amb dades fins a les 9 del matí, i la
// màxima, fins a les 16 h (les 17 a l'estiu). Mirat amb 24 dies del 2026 de la XEMA: a aquella hora, la màxima ja és la
// del dia (a menys de 0,5 °C) al 97 % de les estacions i la mínima, al 78-89 %; la resta la fan al vespre, i cap hora del
// matí no ho arregla. Al matí, comparar la màxima parcial amb la d'ahir pintaria tot Catalunya de blau.
// at: fins quan arriben les dades
export function assolida(camp, at = new Date()) {
  if (todayMadrid(at) !== todayMadrid()) return false;
  const h = Number(at.toLocaleTimeString('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23' }).slice(0, 2));
  const utc = (h - at.getUTCHours() + 24) % 24;
  return h >= (camp === 'tmin' ? 9 : 15 + utc);
}

export const NOM_CAMP = { tmin: 'mínima', tmax: 'màxima' };
export const diaAbans = (iso) => new Date(Date.parse(`${iso}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);

// Diferència en °C amb un decimal; null si falta algun dels dos valors o si passa de 25 °C (error del sensor)
export function canvi(a, b) {
  if (a == null || b == null) return null;
  const d = Math.round((a - b) * 10) / 10;
  return Math.abs(d) > 25 ? null : d;
}

// "d'avui respecte d'ahir", "d'ahir respecte del dia abans" o "del 17 al 18 d'octubre" (a: el dia; es compara amb el d'abans)
export function quinsDies(a) {
  const today = todayMadrid();
  if (a === today) return "d'avui respecte d'ahir";
  if (a === diaAbans(today)) return "d'ahir respecte del dia abans";
  const b = diaAbans(a);
  const n = (iso) => Number(iso.slice(8, 10));
  const de = [1, 11].includes(n(b)) ? "de l'" : 'del ', al = [1, 11].includes(n(a)) ? "a l'" : 'al ';
  const any = a.slice(0, 4) !== today.slice(0, 4) ? ` de ${a.slice(0, 4)}` : '';
  return `${de}${a.slice(0, 7) === b.slice(0, 7) ? n(b) : dayMonth(b)} ${al}${dayMonth(a)}${any}`;
}
