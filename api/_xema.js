// Dades de les estacions automàtiques del Servei Meteorològic de Catalunya (XEMA), des del portal de dades obertes
// de la Generalitat (analisi.transparenciacatalunya.cat). Compartit per /api/xema (avui) i /api/xema/<període>
// (darreres 24 hores, un dia anterior o diversos dies). El prefix "_" fa que Vercel no el publiqui com a funció.
//
// Lectures de cada mitja hora, amb uns 45-75 minuts de retard; data_lectura és l'inici de cada mitja hora, en UTC.
// Codis de variable (metadades 4fb2-n3yi): 32 temperatura, 33 humitat, 30/48/46 vent a 10/6/2 m (m/s),
// 31/49/47 direcció, 50/53/56 ratxa màxima a 10/6/2 m (m/s), 35 precipitació (mm), 38 gruix de neu (cm),
// 40/42 temperatura màxima/mínima del període.
import { altOf } from './_altituds.js';

const BASE = 'https://analisi.transparenciacatalunya.cat/resource';
const HEADERS = { 'User-Agent': 'meteocadi.cat', ...(process.env.SOCRATA_APP_TOKEN ? { 'X-App-Token': process.env.SOCRATA_APP_TOKEN } : {}) };

// "2026-09-29T06:30:00" (UTC, sense zona: el format del portal)
const floating = (d) => d.toISOString().slice(0, 19);
const H = 3600e3;

export const ymdMadrid = (d = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

// Mitjanit (a Madrid) del dia ymd, en UTC. L'hora d'estiu canvia de matinada: la diferència horària de les 22 h
// UTC del dia abans és la que hi ha a mitjanit.
export function midnightOf(ymd) {
  const probe = new Date(Date.parse(`${ymd}T00:00:00Z`) - 2 * H);
  const off = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Madrid', timeZoneName: 'shortOffset' })
    .formatToParts(probe)
    .find((p) => p.type === 'timeZoneName')?.value; // "GMT+2"
  const h = Number((off || 'GMT+1').replace('GMT', '')) || 0;
  return new Date(Date.parse(`${ymd}T00:00:00Z`) - h * H);
}

// CSV del portal (primera fila, les columnes; camps entre cometes, "" dins d'un camp és una cometa) → objectes,
// com els del JSON (els valors també hi arriben com a text; un camp buit queda com a cadena buida)
export function parseCsv(text) {
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { f += '"'; i++; } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows;
  return head ? body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))) : [];
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// El portal de vegades falla uns minuts (errors 500 a la consulta en JSON, el 5/10/2026 mentre actualitzaven el conjunt
// de dades) i, mentrestant, la mateixa consulta en CSV respon. Ordre: JSON, CSV i, si tot falla, un darrer intent en JSON.
async function get(path, params) {
  const qs = new URLSearchParams(params);
  const tryOnce = async (fmt, ms) => {
    const r = await fetch(`${BASE}/${path.replace(/\.json$/, `.${fmt}`)}?${qs}`, { signal: AbortSignal.timeout(ms), headers: HEADERS });
    if (!r.ok) throw new Error(`${path} (${fmt}) HTTP ${r.status}`);
    return fmt === 'csv' ? parseCsv(await r.text()) : r.json();
  };
  let first;
  try {
    return await tryOnce('json', 9000);
  } catch (e) {
    first = e;
  }
  try {
    return await tryOnce('csv', 8000);
  } catch (e) {
    console.warn('[xema]', String(first), '·', String(e));
  }
  await wait(1500);
  return tryOnce('json', 6000);
}

const n = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));
// Límits físics (com els de la xarxa pròpia, src/lib/qc.js): fora d'aquí és un error del sensor
const lim = (v, a, b) => (v == null || v < a || v > b ? null : v);
const kmh = (ms) => (ms == null ? null : Math.round(ms * 3.6 * 10) / 10);
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
// Textos que venen de fora i es pinten a la pàgina: sense < > " (per si mai hi arribés codi HTML)
const plain = (s) => (s == null ? s : String(s).replace(/[<>"]/g, ''));
// "la Tosa d'Alp (2.478 m)" → "La Tosa d'Alp"
const cleanName = (s) => {
  const t = plain(String(s || '').replace(/\s*\(\d[\d.]* m\)/g, '')).trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
};
// Final d'una lectura (data_lectura n'és l'inici)
const endOf = (dl) => new Date(Date.parse(`${dl.slice(0, 19)}Z`) + 30 * 60e3);

const meta = () =>
  get('yqwd-vj5e.json', {
    $select: 'codi_estacio,nom_estacio,latitud,longitud,altitud,nom_comarca,nom_municipi',
    $where: "nom_estat_ema='Operativa'",
    $limit: '1000',
  });

// Darreres 3 hores: el valor actual de cada variable
const latestRows = (now) =>
  get('nzvn-apee.json', {
    $select: 'codi_estacio,codi_variable,data_lectura,valor_lectura',
    $where: `data_lectura>='${floating(new Date(now.getTime() - 3 * H))}' AND codi_variable in('32','33','30','31','46','47','48','49','38','35')`,
    $order: 'data_lectura DESC',
    $limit: '20000',
  });

// Temperatura de fa 24 hores: les lectures que corresponen a les de les darreres 3 hores (latestRows), un dia abans. És un
// complement (la variació en 24 hores): si la consulta falla o triga massa, la resposta surt igual, sense dt.
const prevRows = (now) =>
  Promise.race([
    get('nzvn-apee.json', {
      $select: 'codi_estacio,data_lectura,valor_lectura',
      $where: `data_lectura>='${floating(new Date(now.getTime() - 27.5 * H))}' AND data_lectura<='${floating(new Date(now.getTime() - 23.5 * H))}' AND codi_variable='32'`,
      $limit: '5000',
    }),
    wait(9000).then(() => []),
  ]).catch(() => []);

// Lectura més nova del portal (data_lectura, en UTC) o null. Serveix per saber fins on arriben les dades quan el
// portal s'atura: el 8/10/2026, a migdia, la lectura més nova encara era la de la 1:00 (hora local) de la matinada.
const newestRow = () =>
  get('nzvn-apee.json', { $select: 'max(data_lectura) as m' })
    .then((r) => r?.[0]?.m || null)
    .catch(() => null);
const H3 = 3 * H;

// Màxima, mínima, pluja i ratxa de cada estació entre start (inclòs) i end (exclòs, o fins ara), amb el nombre de
// lectures (nn) per saber si hi falten dades
const aggRows = (start, end) =>
  get('nzvn-apee.json', {
    $select: 'codi_estacio,codi_variable,max(valor_lectura) as mx,min(valor_lectura) as mn,sum(valor_lectura) as sm,count(valor_lectura) as nn',
    $where: `data_lectura>='${floating(start)}'${end ? ` AND data_lectura<'${floating(end)}'` : ''} AND codi_variable in('40','42','35','50','53','56')`,
    $group: 'codi_estacio,codi_variable',
    $limit: '5000',
  });

// Diversos dies (de from a to, dates AAAA-MM-DD, fins avui inclòs): una consulta agregada per dia (la del període
// sencer, al portal, triga molt més que la suma de les diàries) i es combinen: pluja total, màxima i mínima del
// període i ratxa màxima. inc / rinc: estacions amb més d'un 10 % de lectures de temperatura / pluja que falten.
export async function xemaRange(from, to, now = new Date()) {
  const days = [];
  for (let d = from; d <= to; d = ymdMadrid(new Date(Date.parse(`${d}T12:00:00Z`) + 24 * H))) days.push(d);
  // Si arriba fins avui i el portal va endarrerit (més de 3 hores sense lectures), avui acaba a la lectura més nova:
  // si no, totes les estacions sortirien amb dades incompletes
  const newest = to >= ymdMadrid(now) ? await newestRow() : null;
  const dataEnd = newest && now.getTime() - endOf(newest).getTime() > H3 ? endOf(newest) : now;
  const spans = days
    .map((d) => {
      const start = midnightOf(d);
      const end = new Date(Math.min(midnightOf(ymdMadrid(new Date(start.getTime() + 36 * H))).getTime(), dataEnd.getTime()));
      return { start, end };
    })
    .filter((x) => x.end > x.start);
  // Com a molt 6 consultes alhora, per no saturar el portal
  const results = new Array(spans.length);
  let next = 0;
  const worker = async () => {
    while (next < spans.length) {
      const i = next++;
      results[i] = await aggRows(spans[i].start, spans[i].end);
    }
  };
  const [stationsMeta] = await Promise.all([meta(), ...Array.from({ length: Math.min(6, spans.length) }, worker)]);
  const acc = {};
  for (const rows of results) {
    const day = {};
    for (const row of rows) (day[row.codi_estacio] ||= {})[row.codi_variable] = row;
    for (const [id, v] of Object.entries(day)) {
      const a = (acc[id] ||= { tmax: null, tmin: null, rain: null, gust: null, n40: 0, n35: 0 });
      const mx = n(v['40']?.mx), mn = n(v['42']?.mn), sm = n(v['35']?.sm);
      const g = n((v['50'] || v['53'] || v['56'])?.mx);
      if (mx != null) a.tmax = a.tmax == null ? mx : Math.max(a.tmax, mx);
      if (mn != null) a.tmin = a.tmin == null ? mn : Math.min(a.tmin, mn);
      if (sm != null) a.rain = (a.rain || 0) + sm;
      if (g != null) a.gust = a.gust == null ? g : Math.max(a.gust, g);
      a.n40 += n(v['40']?.nn) || 0;
      a.n35 += n(v['35']?.nn) || 0;
    }
  }
  const expected = spans.reduce((t, x) => t + Math.round((x.end - x.start) / (30 * 60e3)), 0);
  const start = spans[0]?.start || midnightOf(from);
  const end = spans[spans.length - 1]?.end || now;
  const stations = stationsMeta
    .map((s) => {
      const a = acc[s.codi_estacio];
      if (!a) return null;
      return {
        id: s.codi_estacio,
        name: cleanName(s.nom_estacio),
        lat: n(s.latitud),
        lng: n(s.longitud),
        alt: altOf(s, stationsMeta),
        com: plain(s.nom_comarca),
        mun: plain(s.nom_municipi),
        t: null, time: null, hr: null, wind: null, dir: null, snow: null, rain1h: null,
        tmax: lim(a.tmax, -40, 48),
        tmin: lim(a.tmin, -40, 48),
        rain: lim(r1(a.rain), 0, 3000),
        gust: lim(kmh(a.gust), 0, 250),
        ...(a.n40 && a.n40 < expected * 0.9 ? { inc: true } : {}),
        ...(a.rain != null && a.n35 < expected * 0.9 ? { rinc: true } : {}),
      };
    })
    .filter((s) => s && s.lat != null && s.lng != null && (s.tmax != null || s.rain != null || s.gust != null));
  return {
    updated: now.toISOString(),
    latest: end.toISOString(),
    // Minuts de retard de les dades (només si el període arriba fins ara)
    lag: newest ? Math.max(0, Math.round((now.getTime() - end.getTime()) / 60e3)) : null,
    period: { kind: 'range', from, to, start: start.toISOString(), end: end.toISOString() },
    source: 'Servei Meteorològic de Catalunya (XEMA) · Dades obertes de la Generalitat de Catalunya',
    stations,
  };
}

// period: { kind: 'today' | '24h' | 'day', date? }. Retorna { updated, latest, period, source, stations }.
// Per a un dia anterior no hi ha valors actuals (temperatura, vent, humitat, neu): només els del dia sencer.
export async function xemaData(period, now = new Date()) {
  let start, end = null, stationsMeta, latest = [], today, prev = [];
  const live = period.kind !== 'day';
  if (period.kind === 'day') {
    start = midnightOf(period.date);
    end = midnightOf(ymdMadrid(new Date(start.getTime() + 36 * H)));
    [stationsMeta, today] = await Promise.all([meta(), aggRows(start, end)]);
  } else if (period.kind === 'today') {
    start = midnightOf(ymdMadrid(now));
    [stationsMeta, latest, today, prev] = await Promise.all([meta(), latestRows(now), aggRows(start, null), prevRows(now)]);
  } else {
    // Darreres 24 hores: les 48 mitges hores que acaben a la lectura més nova
    [stationsMeta, latest, prev] = await Promise.all([meta(), latestRows(now), prevRows(now)]);
  }
  let newest = null;
  for (const row of latest) if (!newest || row.data_lectura > newest) newest = row.data_lectura;
  // Sense cap lectura a les darreres 3 hores (el portal s'ha aturat): fins on arriben les dades. Els valors d'ara
  // queden buits; latest i lag diuen des de quan no se n'actualitza cap (el mapa ho explica i no en pinta res)
  if (live && !newest) newest = await newestRow();
  const lastEnd = newest ? endOf(newest) : null;
  if (period.kind === '24h') {
    start = new Date((lastEnd || now).getTime() - 24 * H);
    today = await aggRows(start, null);
  }

  // Darrera lectura de cada variable a cada estació (les files ja venen de la més nova a la més antiga)
  const last = {};
  for (const row of latest) {
    const k = `${row.codi_estacio}|${row.codi_variable}`;
    if (!last[k]) last[k] = { v: n(row.valor_lectura), t: row.data_lectura };
  }
  // Temperatura exactament 24 hores abans de la darrera lectura de cada estació; si falta aquella mitja hora, la mitjana
  // de l'anterior i la següent (cal que hi siguin totes dues)
  const before = {};
  for (const row of prev) before[`${row.codi_estacio}|${row.data_lectura.slice(0, 19)}`] = lim(n(row.valor_lectura), -40, 48);
  const t24Of = (id, dl) => {
    const at = (min) => before[`${id}|${floating(new Date(Date.parse(`${dl.slice(0, 19)}Z`) - 24 * H + min * 60e3))}`] ?? null;
    if (at(0) != null) return at(0);
    const a = at(-30), b = at(30);
    return a != null && b != null ? r1((a + b) / 2) : null;
  };
  // Pluja de la darrera hora amb dades: les dues lectures semihoràries més noves de cada estació. r1hEnd: el final de
  // l'hora que sumen, si les dues lectures són seguides (el període "Última hora" del mapa de l'estudi només fa servir les
  // estacions que acaben a la mateixa hora)
  const r35 = {}, r35t = {};
  for (const row of latest) {
    if (row.codi_variable !== '35') continue;
    const l = (r35[row.codi_estacio] ||= []);
    if (l.length < 2 && n(row.valor_lectura) != null) {
      l.push(n(row.valor_lectura));
      (r35t[row.codi_estacio] ||= []).push(row.data_lectura);
    }
  }
  const r1hEnd = (id) => {
    const t = r35t[id];
    if (t?.length !== 2) return null;
    const a = endOf(t[0]), b = endOf(t[1]);
    return a.getTime() - b.getTime() === 30 * 60e3 ? a.toISOString() : null;
  };
  const agg = {};
  for (const row of today) agg[`${row.codi_estacio}|${row.codi_variable}`] = row;
  const L = (id, ...codes) => {
    for (const c of codes) if (last[`${id}|${c}`]?.v != null) return last[`${id}|${c}`];
    return null;
  };
  const A = (id, field, ...codes) => {
    for (const c of codes) {
      const v = n(agg[`${id}|${c}`]?.[field]);
      if (v != null) return v;
    }
    return null;
  };

  // Lectures semihoràries que hi hauria d'haver al període. Si a una estació li'n falten més de 4 (2 hores) de
  // temperatura, la màxima i la mínima poden no ser les reals: es marca amb inc (com les "susp" de la xarxa pròpia)
  const until = live ? lastEnd || now : end;
  const expected = Math.round((until.getTime() - start.getTime()) / (30 * 60e3));
  const incomplete = (id, code = '40') => {
    const nn = n(agg[`${id}|${code}`]?.nn);
    return nn != null && nn < expected - 4;
  };

  const stations = stationsMeta
    .map((s) => {
      const id = s.codi_estacio;
      const t = L(id, '32');
      const temp = lim(t?.v ?? null, -40, 48);
      const t24 = temp != null ? t24Of(id, t.t) : null;
      const wind = L(id, '30', '48', '46');
      const dir = L(id, '31', '49', '47');
      return {
        id,
        name: cleanName(s.nom_estacio),
        lat: n(s.latitud),
        lng: n(s.longitud),
        alt: altOf(s, stationsMeta),
        com: plain(s.nom_comarca),
        mun: plain(s.nom_municipi),
        t: temp,
        time: t ? `${t.t.slice(0, 19)}Z` : null,
        // Temperatura de fa 24 hores i variació (més de 25 °C d'un dia a l'altre és un error del sensor)
        t24,
        dt: t24 != null ? lim(r1(temp - t24), -25, 25) : null,
        hr: lim(L(id, '33')?.v ?? null, 1, 100),
        wind: lim(kmh(wind?.v ?? null), 0, 200),
        dir: dir?.v ?? null,
        snow: lim(L(id, '38')?.v ?? null, 0, 1000),
        tmax: lim(A(id, 'mx', '40'), -40, 48),
        tmin: lim(A(id, 'mn', '42'), -40, 48),
        rain: lim(r1(A(id, 'sm', '35')), 0, 1000),
        rain1h: r35[id]?.length ? r1(r35[id].reduce((a, b) => a + b, 0)) : null,
        r1hEnd: r1hEnd(id),
        gust: lim(kmh(A(id, 'mx', '50', '53', '56')), 0, 250),
        ...(incomplete(id) ? { inc: true } : {}),
        // Pluja amb més de 2 hores sense lectures: el total quedaria curt
        ...(incomplete(id, '35') ? { rinc: true } : {}),
      };
    })
    .filter((s) => s.lat != null && s.lng != null && (live ? s.t != null || s.rain != null || s.wind != null : s.tmax != null || s.rain != null || s.gust != null));

  return {
    updated: now.toISOString(),
    // Fins on arriben les dades: la darrera lectura (avui, 24 h) o el final del dia
    latest: live ? (lastEnd ? lastEnd.toISOString() : null) : end.toISOString(),
    // Minuts des de la darrera lectura (avui, 24 h). Normal: 45-75; més de 3 hores vol dir que el portal va endarrerit
    lag: live && lastEnd ? Math.max(0, Math.round((now.getTime() - lastEnd.getTime()) / 60e3)) : null,
    period: { kind: period.kind, ...(period.date ? { date: period.date } : {}), start: start.toISOString(), end: (live ? lastEnd : end)?.toISOString() ?? null },
    source: 'Servei Meteorològic de Catalunya (XEMA) · Dades obertes de la Generalitat de Catalunya',
    stations,
  };
}

// Per a les altres funcions que llegeixen la XEMA (la neu mesurada de Meteocadí Neu, api/_neu-mesurada.js)
export { get as socrata, meta as xemaMeta, cleanName, floating };
