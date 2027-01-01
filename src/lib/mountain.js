// Previsió de muntanya (Open-Meteo) per a un o més punts d'altitud coneguda:
// temperatura, sensació tèrmica, vent i ratxa, precipitació, neu i isoterma de 0 °C.
// Es fa servir en temps de build (text indexable) i al navegador (dades fresques).
import { num, dayName, dayShort, parseDay, longDate, cap } from './format.js';
import { t } from './i18n.js';

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const dir8 = (deg) => (deg == null || isNaN(deg) ? '' : DIRS[Math.round(deg / 45) % 8]);
// "Cim de la Tosa d'Alp" → "cim de la Tosa d'Alp" (els noms propis es queden igual)
export const lowerCommon = (s) => (/^(Cim|Cima|Carena|Base|Estació|Estación|Boca|Part|Parte)\s/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const r0 = (v) => (v == null || isNaN(v) ? null : Math.round(v));
const thousands = (v) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

// past: dies anteriors (per saber la neu caiguda abans d'avui)
// depth: també el gruix de neu del model (Meteocadí Neu, quan no hi ha cap sensor a prop d'una estació)
export function mountainUrl(points, days = 3, past = 0, { depth = false } = {}) {
  const p = new URLSearchParams({
    latitude: points.map((x) => x.lat).join(','),
    longitude: points.map((x) => x.lng).join(','),
    elevation: points.map((x) => x.alt).join(','),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_min,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,precipitation_sum,snowfall_sum,sunshine_duration',
    hourly: depth ? 'freezing_level_height,snow_depth' : 'freezing_level_height',
    timezone: 'Europe/Madrid',
    forecast_days: String(days),
  });
  if (past > 0) p.set('past_days', String(past));
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

// Isoterma de 0 °C del dia: mínim i màxim entre les 6 i les 21 h
function freezing(h, date) {
  if (!h?.time || !h.freezing_level_height) return null;
  const v = h.time
    .map((t, i) => [t, h.freezing_level_height[i]])
    .filter(([t, x]) => t.startsWith(date) && x != null && Number(t.slice(11, 13)) >= 6 && Number(t.slice(11, 13)) <= 21)
    .map(([, x]) => x);
  if (!v.length) return null;
  const round = (x) => Math.max(0, Math.round(x / 100) * 100);
  return { min: round(Math.min(...v)), max: round(Math.max(...v)) };
}

// Gruix de neu del model a les 9 del matí del dia, en cm (undefined si no s'ha demanat)
function depthAt9(h, date) {
  if (!h?.time || !h.snow_depth) return undefined;
  const i = h.time.indexOf(`${date}T09:00`);
  const v = i < 0 ? null : h.snow_depth[i];
  return v == null || isNaN(v) ? null : Math.max(0, Math.round(v * 100));
}

// Neu a l'altura del punt. Open-Meteo reparteix la precipitació entre pluja i neu amb la temperatura de la seva
// cel·la, que sovint és més baixa (i més calenta) que el cim: el 17 de gener de 2026 donava 10 cm a dalt d'Espot (34 mm
// amb −4 °C al cim i la isoterma a 1.850 m) i el sensor d'Espot (2.519 m) va mesurar 47 cm més en 24 hores; a Port del
// Comte, 7 cm previstos i 29 mesurats. Per sobre de la isoterma de 0 °C tota la precipitació és neu, i entre la cota
// de neu (300 m per sota) i la isoterma, una part; per sota de la cota de neu no es toca res (el 18 d'octubre de 2026,
// amb la isoterma a 2.900 m, Oriol: "la cota està molt més amunt"). La neu és la precipitació per la relació neu/aigua:
// 0,7 cm per mm a 0 °C (la d'Open-Meteo) i fins a 1 cm per mm a −5 °C o menys. També neva si al punt la màxima no
// passa de 0 °C (la isoterma surt de la cel·la del model, que no sempre lliga amb la temperatura del cim: a Guils, el
// 18 de gener, isoterma a 2.300 m i màxima de 0,2 °C a 2.080 m). Si al punt no baixa de 2 °C en tot el dia, no hi
// neva. Mai menys neu que la del model.
const clamp01 = (v) => Math.max(0, Math.min(1, v));
export function snowAt(alt, { precip, snow, frz, tmax, tmin }) {
  if (precip == null || precip < 0.1 || (frz == null && tmax == null)) return snow;
  // Per la isoterma: 0 a la cota de neu i per sota, 1 a la isoterma i per sobre. Per la màxima del punt: 1 fins a
  // −0,5 °C, 0 des d'1,5 °C. Mana la que dona més neu, i compta menys com més calenta sigui la mínima.
  const byLine = frz == null ? 0 : clamp01((alt - (frz - 300)) / 300);
  const byTemp = tmax == null ? 0 : clamp01((1.5 - tmax) / 2);
  const frac = Math.max(byLine, byTemp) * (tmin == null ? 1 : clamp01((2 - tmin) / 2));
  const t = tmax != null && tmin != null ? (tmax + tmin) / 2 : tmax ?? 0;
  const ratio = 0.7 + 0.3 * clamp01(-t / 5);
  return Math.max(snow ?? 0, Math.round(frac * ratio * precip * 100) / 100);
}
// Els dies porten la neu ja corregida (snowAt): el resum de Neu, la taula per altitud i els cims han de dir el mateix
// (l'1/1/2027, a Baqueira, el resum deia 43 cm en 3 dies i la taula de la mateixa pàgina en sumava 22)
const fixSnow = (d, alt) => ({ ...d, snow: snowAt(alt, { precip: d.precip, snow: d.snow, frz: d.frz ? (d.frz.min + d.frz.max) / 2 : null, tmax: d.max, tmin: d.min }) });

export function parseMountain(json, points) {
  const arr = Array.isArray(json) ? json : [json];
  return points.map((pt, k) => {
    const j = arr[k];
    const d = j?.daily;
    if (!d?.time) return { point: pt, days: [] };
    return {
      point: pt,
      days: d.time.map((date, i) => fixSnow({
        date,
        code: d.weather_code?.[i] ?? null,
        max: d.temperature_2m_max[i],
        min: d.temperature_2m_min[i],
        feels: d.apparent_temperature_min?.[i] ?? null,
        wind: d.wind_speed_10m_max?.[i] ?? null,
        gust: d.wind_gusts_10m_max?.[i] ?? null,
        dir: d.wind_direction_10m_dominant?.[i] ?? null,
        precip: d.precipitation_sum?.[i] ?? null,
        snow: d.snowfall_sum?.[i] ?? null,
        sun: d.sunshine_duration?.[i] != null ? d.sunshine_duration[i] / 3600 : null, // hores de sol
        frz: freezing(j.hourly, date),
        ...(j.hourly?.snow_depth ? { depth: depthAt9(j.hourly, date) } : {}),
      }, pt.alt)),
    };
  });
}

// En temps de build, la mateixa petició (p. ex. la pàgina en català i en castellà) es fa un sol cop.
// Es desa la resposta d'Open-Meteo i no el resultat: els noms dels punts (label) són de cada idioma.
const BUILD_CACHE = typeof window === 'undefined' ? new Map() : null;

export async function fetchMountain(points, days = 3, ms = 6000, past = 0) {
  const url = mountainUrl(points, days, past);
  let job = BUILD_CACHE?.get(url);
  if (!job) {
    job = fetchJson(url, ms);
    BUILD_CACHE?.set(url, job);
  }
  const json = await job;
  return json && parseMountain(json, points);
}

async function fetchJson(url, ms) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    const r = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

const dayLabel = (date, i, lang) => (i === 0 ? t(lang).today : i === 1 ? t(lang).tomorrow : cap(dayName(date, lang)));

// Taula de condicions previstes (una fila per dada, una columna per dia; un bloc per punt)
export function mountainTableHTML(data, lang = 'ca') {
  if (!data?.length || !data[0].days.length) return '';
  const L = t(lang);
  const days = data[0].days;
  const head = `<tr><th></th>${days.map((d, i) => `<th>${dayLabel(d.date, i, lang)}<small>${dayShort(d.date, lang)} ${parseDay(d.date).getUTCDate()}</small></th>`).join('')}</tr>`;
  const rows = data
    .map(({ point, days: ds }) => {
      const cell = (f) => ds.map((d) => `<td>${f(d)}</td>`).join('');
      return `<tbody>
<tr class="mt-pt"><th colspan="${ds.length + 1}">${point.label} · ${thousands(point.alt)} m</th></tr>
<tr><th>${L.mtTemp}</th>${cell((d) => `<b>${num(d.min, 0)}°</b> / <b>${num(d.max, 0)}°</b>`)}</tr>
<tr><th>${L.mtFeels}</th>${cell((d) => (d.feels == null ? '—' : `${num(d.feels, 0)}°`))}</tr>
<tr><th>${L.mtWind}</th>${cell((d) => (d.wind == null ? '—' : `${r0(d.wind)} · <b>${r0(d.gust)}</b> km/h <small>${dir8(d.dir)}</small>`))}</tr>
<tr><th>${L.mtPrecip}</th>${cell((d) => (d.precip == null ? '—' : d.precip < 0.2 ? '0' : `${num(d.precip)} mm`))}</tr>
<tr><th>${L.mtSnow}</th>${cell((d) => (d.snow == null ? '—' : d.snow < 0.5 ? '—' : `<b>${num(d.snow, 0)} cm</b>`))}</tr>
</tbody>`;
    })
    .join('');
  const frz = `<tbody><tr class="mt-frz"><th>${L.mtFrz}</th>${days.map((d) => `<td>${d.frz ? (d.frz.min === d.frz.max ? `${thousands(d.frz.min)} m` : `${thousands(d.frz.min)}–${thousands(d.frz.max)} m`) : '—'}</td>`).join('')}</tr></tbody>`;
  return `<table class="mtable"><thead>${head}</thead>${rows}${frz}</table>`;
}

// Frases per al text de la pàgina (el primer punt és el més alt)
export function mountainText(data, place, lang = 'ca') {
  if (!data?.length || !data[0].days.length) return [];
  const top = data[0];
  const es = lang === 'es';
  const DN = t(lang).dirs;
  return top.days.slice(0, 2).map((d) => {
    const when = cap(longDate(d.date, lang)); // data explícita: el text es genera al build
    const where = `${thousands(top.point.alt)} m (${lowerCommon(top.point.label)})`;
    const parts = [
      es
        ? `${when}, a ${where}: mínima de ${num(d.min, 0)} °C y máxima de ${num(d.max, 0)} °C`
        : `${when}, a ${where}: mínima de ${num(d.min, 0)} °C i màxima de ${num(d.max, 0)} °C`,
    ];
    if (d.feels != null && d.feels < d.min - 2) parts.push(es ? `con una sensación térmica de hasta ${num(d.feels, 0)} °C` : `amb una sensació tèrmica de fins a ${num(d.feels, 0)} °C`);
    if (d.gust != null) {
      // "de nord", però "d'est" i "d'oest"
      const dn = DN[dir8(d.dir)];
      const de = es ? 'del ' : /^[aeiou]/.test(dn ?? '') ? "d'" : 'de ';
      parts.push(`${es ? 'rachas' : 'ratxes'} de ${r0(d.gust)} km/h${dn ? ` ${de}${dn}` : ''}`);
    }
    let s = parts.join(', ') + '.';
    if (d.snow != null && d.snow >= 1) s += es ? ` Puede nevar: hasta ${num(d.snow, 0)} cm.` : ` Pot nevar: fins a ${num(d.snow, 0)} cm.`;
    else if (d.precip != null && d.precip >= 0.5) s += es ? ` Precipitación prevista: ${num(d.precip)} mm.` : ` Precipitació prevista: ${num(d.precip)} mm.`;
    if (d.frz) s += ` ${es ? 'Isoterma de 0 °C a unos' : 'Isoterma de 0 °C a uns'} ${thousands(Math.round((d.frz.min + d.frz.max) / 200) * 100)} m.`;
    return s;
  });
}

// Resum de tots els cims: una fila per lloc (el seu punt més alt) i una columna per dia
export function summitsTableHTML(data, places, lang = 'ca', base = '/temps/') {
  if (!data?.length || !data[0].days.length) return '';
  const L = t(lang);
  const days = data[0].days;
  const head = `<tr><th>${L.mtPlace}</th>${days.map((d, i) => `<th>${dayLabel(d.date, i, lang)}<small>${dayShort(d.date, lang)} ${parseDay(d.date).getUTCDate()}</small></th>`).join('')}</tr>`;
  const rows = data
    .map(({ point, days: ds }, k) => {
      const pl = places[k];
      const cells = ds
        .map((d) => {
          const snow = d.snow != null && d.snow >= 0.5 ? ` · <b>${num(d.snow, 0)} cm</b> ${L.mtOfSnow}` : '';
          return `<td><span class="mt-t"><b>${num(d.min, 0)}°</b> / <b>${num(d.max, 0)}°</b></span><span class="mt-w">${L.mtGust} ${r0(d.gust)} km/h ${dir8(d.dir)}${snow}</span></td>`;
        })
        .join('');
      return `<tr><th><a href="${base}${pl.slug}">${pl.name}</a><small>${thousands(point.alt)} m</small></th>${cells}</tr>`;
    })
    .join('');
  const frz = `<tr class="mt-frz"><th>${L.mtFrz}</th>${days.map((d) => `<td>${d.frz ? `${thousands(d.frz.min)}–${thousands(d.frz.max)} m` : '—'}</td>`).join('')}</tr>`;
  return `<table class="mtable mtable--sum"><thead>${head}</thead><tbody>${rows}${frz}</tbody></table>`;
}
