// Estudi · lògica de la pàgina /estudi (editor de la previsió, tria de dia i descàrrega de la imatge).
// La part de la previsió manté el funcionament de l'eina anterior: enganxar el text dels tres apartats,
// copiar-lo, esborrany desat al dispositiu i repartiment en diverses imatges si el text és massa llarg.
import { STATIONS, shortName } from '../../lib/stations.js';
import { todayMadrid, hourMadrid, dayMonth, parseDay } from '../../lib/format.js';
import { archiveFor } from '../arxiu-dades.js';
import { loadHours, variacio24, assolida, canvi, diaAbans, quinsDies, NOM_CAMP } from '../variacio.js';
import { periodRows } from './periode.js';
import {
  loadFonts, loadIcons, drawResum, drawRanking, drawRankingWide, drawNeu, drawPrevisioTauler, WIDE, POST, drawPrevisio, layoutPrevisio, rankSentence, isVar as esVar, varCamp, capFirst, WEATHER, PHENOMENA,
} from './draw.js';
import { NEU, lleugera } from '../../lib/neu/estacions.js';
import { groupsOf, mostSnow, snowFill, depthFill, usefulSensors, thousands } from '../../lib/neu/neu.js';
import { obertures, isOpen, diaLlarg, diaMes, elDia, falten, TEMPORADA, REVISAT } from '../../lib/neu/temporada.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
const K_TAB = 'meteocadi-estudi-tab';
const K_NEU = 'meteocadi-estudi-neu';
const K_NEU_SP = 'meteocadi-estudi-neu-sponsor';
const K_NET = 'meteocadi-estudi-xarxa';
const K_FMT = 'meteocadi-estudi-format';
const K_PV = 'meteocadi-estudi-previsio-v1';

function addDays(iso, n) {
  const d = parseDay(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// "del 25 de setembre" / "de l'1 d'octubre"
function delDia(iso) {
  const n = Number(iso.slice(8));
  return n === 1 || n === 11 ? `de l'${dayMonth(iso)}` : `del ${dayMonth(iso)}`;
}

// "del 28 al 30 de setembre", "del 28 de setembre al 3 d'octubre", "de l'1 a l'11 d'octubre"
function delAl(a, b) {
  if (a === b) return delDia(a);
  const n = Number(b.slice(8));
  const al = n === 1 || n === 11 ? "a l'" : 'al ';
  const ya = a.slice(0, 4) !== b.slice(0, 4) ? ` de ${a.slice(0, 4)}` : '';
  return a.slice(0, 7) === b.slice(0, 7)
    ? `${delDia(a).replace(/ d(e |')\S+$/, '')} ${al}${dayMonth(b)}`
    : `${delDia(a)}${ya} ${al}${dayMonth(b)}`;
}
const spanDays = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 864e5) + 1;
// Diversos dies: com a molt 31 (el mateix límit que /api/xema/AAAA-MM-DD..AAAA-MM-DD)
const MAX_RANGE = 31;

export async function startEstudi() {
  const canvas = $('poster');
  const ctx = canvas.getContext('2d');
  const root = document.querySelector('.st');
  let icons = {};
  let ready = false;
  // La plantilla: la de l'enllaç (/estudi#resum, des del mapa) o la darrera que s'ha fet servir
  const TPLS = ['previsio', 'resum', 'ranquing', 'neu'];
  const fromHash = location.hash.slice(1);
  let tpl = TPLS.includes(fromHash) ? fromHash : TPLS.includes(store.get(K_TAB)) ? store.get(K_TAB) : 'previsio';
  if (fromHash) history.replaceState(null, '', location.pathname);
  let page = 0;
  let pvLayout = null;
  let toastTimer;
  let undoState = null;

  const toast = (msg, undo = false) => {
    clearTimeout(toastTimer);
    $('toast').hidden = false;
    $('toast').querySelector('span').textContent = msg;
    $('undo').hidden = !undo;
    toastTimer = setTimeout(() => ($('toast').hidden = true), undo ? 9000 : 3500);
  };

  // ------------------------------------------------------------------ previsió: estat
  const emptyDay = () => ({ headline: '', text: '', mode: 'summary', weather: '', morning: '', afternoon: '', alert: 'none', alertType: 'pluja' });
  const demo = (date) => ({
    date,
    sample: true,
    days: [
      { ...emptyDay(), headline: 'Núvols i algun plugim.', text: 'Matí amb núvols i clarianes. A la tarda es tancarà més i pot caure algun plugim feble, sobretot a la zona del Cadí.', mode: 'split', morning: 'solnuvol', afternoon: 'solpluja' },
      { ...emptyDay(), headline: 'Dia de pluja.', text: 'Pluja durant bona part del dia, més intensa a la tarda i a la muntanya, on es poden superar els 10 mm. Vent de sud fort a les carenes.', weather: 'pluja' },
    ],
    summary: 'Dimecres millora, amb més estones de sol. Cap al cap de setmana tornen els ruixats a la muntanya.',
  });
  let checkedOn = todayMadrid();
  let pv = demo(checkedOn);
  const saved = store.get(K_PV);
  if (saved?.state?.days?.length === 2) {
    const s = saved.state;
    pv = {
      // Si l'esborrany és d'un altre dia, la data passa a la d'avui
      date: saved.checkedOn === checkedOn && /^\d{4}-\d{2}-\d{2}$/.test(s.date) ? s.date : checkedOn,
      sample: !!s.sample,
      summary: String(s.summary || ''),
      days: s.days.map((d) => {
        const a = { ...emptyDay(), ...d };
        for (const k of ['weather', 'morning', 'afternoon']) if (!WEATHER[a[k]]) a[k] = '';
        if (!['groc', 'taronja', 'vermell'].includes(a.alert)) a.alert = 'none';
        if (!PHENOMENA[a.alertType]) a.alertType = 'pluja';
        a.mode = a.mode === 'split' ? 'split' : 'summary';
        a.headline = String(a.headline || '');
        a.text = String(a.text || '');
        return a;
      }),
    };
  }
  let curDay = 0;
  let slot = 'morning';
  let saveTimer;
  const persist = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      $('saveStatus').textContent = store.set(K_PV, { state: pv, checkedOn }) ? 'Esborrany desat en aquest dispositiu' : '';
    }, 300);
  };

  // La data de la previsió és la d'avui i canvia sola a mitjanit
  let midnightTimer;
  const refreshDate = () => {
    const today = todayMadrid();
    if (today !== checkedOn) {
      checkedOn = today;
      pv.date = today;
      $('pvDate').value = today;
      persist();
      draw();
    }
    clearTimeout(midnightTimer);
    const now = new Date();
    midnightTimer = setTimeout(refreshDate, Math.max(1000, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 1000));
  };
  window.addEventListener('focus', refreshDate);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refreshDate());

  // ------------------------------------------------------------------ dades: arxiu i directe
  let archive = null;
  let live = null;
  let liveAt = 0;
  let choice = 'ahir';
  // Període del rànquing de diversos dies (per defecte, els darrers 7 dies fins avui)
  let range = { from: addDays(todayMadrid(), -6), to: todayMadrid() };
  let rankVar = 'max';
  // Format del rànquing: 'story' (1080 × 1920), 'post' (1080 × 1350, 4:5) o 'wide' (1600 × 900, per a X). Es recorda.
  let rankFmt = ['story', 'post', 'wide'].includes(store.get(K_FMT)) ? store.get(K_FMT) : 'story';
  // Estil de la imatge del rànquing: 'net' (per defecte: títol d'una línia, sense frase ni escala) o 'complet'. El
  // mateix que trien les imatges dels mapes i del radar (mc-img-estil, text pla).
  let rankSty = 'net';
  try { rankSty = localStorage.getItem('mc-img-estil') === 'complet' ? 'complet' : 'net'; } catch {}
  // Rànquing de la xarxa pròpia ('mc') o de les estacions del Meteocat de tot Catalunya ('cat')
  let rankNet = store.get(K_NET) === 'cat' ? 'cat' : 'mc';
  let sentence = { key: '', text: '', edited: false };
  const NOTES = {
    mc: "Les dades de cada dia es desen cada matí cap a les 6. Les estacions amb el dia incomplet no entren als extrems ni al rànquing de temperatures.",
    cat: "Estacions automàtiques del Servei Meteorològic de Catalunya (XEMA), de les dades obertes de la Generalitat, amb uns 45-75 minuts de retard. Surten les 10 primeres; les que tenen més de 2 hores sense dades no entren al rànquing de temperatures.",
  };
  const catMode = () => tpl === 'ranquing' && rankNet === 'cat';
  // Temperatura d'ara: només amb les dades d'avui (la darrera lectura)
  const isAra = () => rankVar === 'ara' || rankVar === 'arafred' || (isVar() && !varCamp(rankVar));
  // Variació: 'puja' (primer on més ha pujat) o 'baixa', de la temperatura d'ara o, amb "min" o "max" al final, de la
  // mínima o la màxima respecte de la del dia abans (rankCmp)
  const isVar = () => esVar(rankVar);
  let rankCmp = 'ara';
  // "20:30" → "a les 20:30"; "01:05" → "a la 1:05"
  const aLaHora = (t) => { const h = t.replace(/^0(?=\d)/, ''); return h.startsWith('1:') ? `a la ${h}` : `a les ${h}`; };
  let rankOrder = 'calor';

  // Arxiu de les estacions pròpies: els darrers dies i, si cal un dia més antic, el seu any (src/scripts/arxiu-dades.js)
  async function getArchive(date) {
    const a = await archiveFor(date || addDays(todayMadrid(), -1));
    if (!a) throw new Error('arxiu');
    const first = !archive;
    archive = a;
    if (first) syncNet();
    return a;
  }

  async function getLive() {
    if (live && Date.now() - liveAt < 5 * 60 * 1000) return live;
    const r = await fetch('/api/ara');
    if (!r.ok) throw new Error('directe');
    live = await r.json();
    liveAt = Date.now();
    return live;
  }

  // Estacions del Meteocat (/api/xema): les d'avui i les de les darreres 24 h es tornen a demanar al cap de 5 minuts;
  // els dies tancats ja no canvien
  const xcache = new Map();
  async function getXema(url, liveData) {
    const c = xcache.get(url);
    if (c && (!liveData || Date.now() - c.at < 5 * 60 * 1000)) return c.j;
    const r = await fetch(url);
    if (!r.ok) throw new Error('xema');
    const j = await r.json();
    if (j.error) throw new Error('xema');
    xcache.set(url, { at: Date.now(), j });
    return j;
  }

  // Diversos dies a les estacions del Meteocat: pluja total, màxima més alta, mínima més baixa i ratxa més forta
  async function xemaRangeData() {
    const today = todayMadrid();
    const { from, to } = range;
    const j = await getXema(`/api/xema/${from}..${to}`, to === today);
    const rows = (j.stations || []).map((s) => ({
      id: s.id, name: s.name, alt: s.alt ?? 0, com: s.com, max: s.tmax, min: s.tmin, gust: s.gust, rain: s.rinc ? null : s.rain, susp: !!s.inc,
    }));
    const time = to === today && j.latest ? hourMadrid(new Date(j.latest)) : '';
    let note = `${spanDays(from, to)} dies: pluja total, la màxima més alta, la mínima més baixa i la ratxa més forta del període.${time ? ` Fins a les ${time}.` : ''} Les estacions amb massa lectures que falten no entren a la pluja ni a les temperatures.`;
    if (j.stale) note += " Ara el portal de Meteocat no respon: són les darreres dades bones.";
    if (j.lag > 180) note += ` Atenció: el portal de dades obertes va endarrerit i avui només arriba fins a les ${time}.`;
    return { date: to, from, to, kind: 'range', time, rows: [...rows, ...(await mcRows(() => mcRangeData()))], note, net: 'cat' };
  }

  // Rànquing de Catalunya (17/11/2026, l'Oriol: "haurien d'incloure les estacions de Meteocadí"): les estacions de la
  // xarxa Meteocadí entren amb les del Meteocat, amb la comarca i "Meteocadí" a sota del nom. Si l'arxiu o el directe
  // no arriben, el rànquing surt només amb les del Meteocat.
  async function mcRows(get, date = null) {
    try {
      const d = await get();
      if (date && d.date !== date) return []; // l'arxiu encara no té aquest dia: no es barregen dies diferents
      const com = Object.fromEntries(STATIONS.map((s) => [s.id, `${s.comarca} · Meteocadí`]));
      return (d.rows || []).map((r) => ({ ...r, com: com[r.id] || 'Meteocadí', mc: true }));
    } catch {
      return [];
    }
  }

  // Diversos dies a la xarxa pròpia: els dies de l'arxiu i, si el període arriba a avui, el d'avui en directe. A una
  // estació li pot faltar fins a un 10 % dels dies (i avui): hi surt amb una nota ("falta 1 dia"). Vegeu periode.js.
  async function rangeData() {
    if (catMode()) return xemaRangeData();
    return mcRangeData();
  }
  async function mcRangeData() {
    const today = todayMadrid();
    const { from, to } = range;
    const a = await archiveFor(from, to < today ? to : addDays(today, -1));
    if (a && !archive) { archive = a; syncNet(); }
    const byDate = new Map((a?.days || []).map((d) => [d.date, d]));
    const lv = to === today ? await getLive() : null;
    const dates = [];
    for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
    const rows = periodRows({ stations: STATIONS, dates, today, byDate, live: lv, name: shortName });
    const time = to === today && lv?.updated ? hourMadrid(new Date(lv.updated)) : '';
    const note = `${dates.length} dies: pluja total, la màxima més alta, la mínima més baixa i la ratxa més forta del període.${time ? ` Avui, fins a les ${time}.` : ''} Si a una estació li falta algun dia, hi surt marcada i el seu total pot quedar curt; si li'n falta més d'un 10 %, no hi surt.`;
    return { date: to, from, to, kind: 'range', time, rows, note };
  }

  async function xemaData() {
    const today = todayMadrid();
    const yest = addDays(today, -1);
    let kind, date, url;
    if (choice === 'avui') [kind, date, url] = ['avui', today, '/api/xema'];
    else if (choice === '24h') [kind, date, url] = ['24h', today, '/api/xema/24h'];
    else {
      date = choice === 'ahir' ? yest : $('otherDate').value || yest;
      if (date > yest) date = yest;
      [kind, url] = [date === yest ? 'ahir' : 'dia', `/api/xema/${date}`];
    }
    const j = await getXema(url, kind === 'avui' || kind === '24h');
    // Temperatura d'ara: la darrera lectura de cada estació (amb el portal endarrerit no n'hi ha)
    const rows = (j.stations || []).map((s) => ({
      id: s.id, name: s.name, alt: s.alt ?? 0, com: s.com, t: kind === 'avui' && !(j.lag > 180) ? s.t ?? null : null, dt: kind === 'avui' && !(j.lag > 180) ? s.dt ?? null : null, max: s.tmax, min: s.tmin, gust: s.gust, rain: s.rinc ? null : s.rain, susp: !!s.inc,
    }));
    let time = '', note = '';
    if (kind !== 'ahir' && kind !== 'dia' && j.latest) {
      const end = new Date(j.latest);
      time = hourMadrid(end);
      // Les 24 hores acaben avui (o a mitjanit, és a dir, ahir)
      date = todayMadrid(new Date(end.getTime() - 60e3));
      note = kind === '24h'
        ? `Les 24 hores que acaben a les ${time}, la darrera lectura del Meteocat.`
        : `Dades del Meteocat fins a les ${time}. S'actualitzen cada mitja hora.`;
      if (j.stale) note += " Ara el portal de Meteocat no respon: són les darreres dades bones.";
      if (j.lag > 180) note += ` Atenció: el portal de dades obertes va endarrerit (${Math.round(j.lag / 60)} hores sense dades noves).`;
    }
    // Les pròpies: el mateix dia (per a les darreres 24 hores no n'hi ha: només el Meteocat)
    const own = kind === '24h' ? [] : await mcRows(() => mcDayData(kind === 'avui' ? 'avui' : 'altre', date), date);
    return { date, kind, time, rows: [...rows, ...own], note, net: 'cat' };
  }

  // Retorna { date, kind, time, rows, note }
  async function dayData() {
    if (choice === 'range' && tpl === 'ranquing') return rangeData();
    const d = catMode() ? await xemaData() : await mcDayData(choice, choice === 'altre' ? $('otherDate').value : null);
    return tpl === 'ranquing' && varCamp(rankVar) ? withPrev(d) : d;
  }

  // Variació de la mínima i la màxima: s'hi afegeixen les del dia abans (dmin i dmax; sense les dels dies incomplets)
  async function withPrev(d) {
    const camp = varCamp(rankVar);
    const prev = diaAbans(d.date);
    const own = async () => (await mcDayData('altre', prev).then((p) => (p.date === prev ? p.rows : []))) || [];
    const before = catMode()
      ? [...((await getXema(`/api/xema/${prev}`, prev >= diaAbans(todayMadrid()))).stations || []).map((s) => ({ id: s.id, max: s.tmax, min: s.tmin, susp: !!s.inc })), ...(await own().catch(() => []))]
      : await own();
    const by = new Map(before.filter((r) => !r.susp).map((r) => [r.id, r]));
    const rows = d.rows.map((r) => {
      const b = r.susp ? null : by.get(r.id);
      return { ...r, dmin: b ? canvi(r.min, b.min) : null, dmax: b ? canvi(r.max, b.max) : null };
    });
    let note = `${d.note ? `${d.note} ` : ''}Es compara amb el dia abans, de mitjanit a mitjanit.`;
    if (d.kind === 'avui' && !assolida(camp, dataEnd(d))) note += ` Atenció: la ${NOM_CAMP[camp]} d'avui encara no s'ha assolit${camp === 'tmax' ? ' (espera a la tarda o tria "Ahir")' : ''}.`;
    return { ...d, rows: rows.some((r) => r[camp === 'tmin' ? 'dmin' : 'dmax'] != null) ? rows : [], note };
  }
  // Fins quan arriben les dades d'avui: l'hora de la darrera lectura (time, "HH:MM")
  const dataEnd = (d) => {
    const now = new Date();
    if (!d.time) return now;
    const min = (t) => Number(t.slice(0, -3)) * 60 + Number(t.slice(-2));
    return new Date(now.getTime() - ((min(hourMadrid(now)) - min(d.time) + 1440) % 1440) * 60e3);
  };

  // Les estacions pròpies d'un dia (ahir, avui en directe o un altre dia de l'arxiu)
  async function mcDayData(choice, other) {
    const today = todayMadrid();
    const yest = addDays(today, -1);
    if (choice === 'avui') {
      const [j, hrs] = await Promise.all([getLive(), loadHours()]);
      const rows = [];
      for (const s of STATIONS) {
        const v = j.stations?.[s.id];
        if (!v || v.stale || (v.max == null && v.min == null && v.temp == null)) continue;
        rows.push({ id: s.id, name: shortName(s), alt: s.alt, t: v.temp ?? null, dt: variacio24(hrs, s.id, v).dt, max: v.max, min: v.min, gust: v.gustMax, rain: v.rain, susp: false });
      }
      const time = hourMadrid(new Date(j.updated));
      return { date: today, kind: 'avui', time, rows, note: `Dades en directe de les ${time}. S'actualitzen cada 15 minuts.` };
    }
    let want = choice === 'ahir' ? yest : other || yest;
    const a = await getArchive(want);
    let day = a.days.find((d) => d.date === want);
    let note = '';
    if (!day) {
      day = a.days[a.days.length - 1];
      note = choice === 'ahir'
        ? `Les dades d'ahir encara no s'han desat (arriben cap a les 6 del matí). Mostro l'últim dia disponible.`
        : "D'aquest dia no hi ha dades. Mostro l'últim dia disponible.";
    }
    if (!day) return { date: want, kind: 'dia', rows: [], note: "Encara no hi ha cap dia a l'arxiu." };
    const rows = [];
    for (const s of STATIONS) {
      const v = day.s[s.id];
      if (!v) continue;
      rows.push({ id: s.id, name: shortName(s), alt: s.alt, max: v[0], min: v[1], gust: v[2], rain: v[3], susp: day.susp.includes(s.id) });
    }
    return { date: day.date, kind: day.date === yest ? 'ahir' : 'dia', rows, note };
  }

  // ------------------------------------------------------------------ dibuix
  let drawSeq = 0;
  let lastData = null;
  // Mida del canvas segons la plantilla i el format
  function size() {
    const f = tpl === 'ranquing' ? rankFmt : tpl === 'neu' ? neuFmt : 'story';
    const [w, h] = f === 'wide' ? [WIDE.W, WIDE.H] : f === 'post' ? [POST.W, POST.H] : [1080, 1920];
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    canvas.parentElement.classList.toggle('is-wide', f === 'wide');
    canvas.parentElement.classList.toggle('is-post', f === 'post');
    const el = document.querySelector('.st-size');
    if (el) el.textContent = `${w} × ${h} px · PNG`;
  }
  async function draw() {
    if (!ready) return;
    size();
    const seq = ++drawSeq;
    $('status').textContent = '';
    $('pageControls').hidden = true;
    if (tpl === 'previsio') {
      pvLayout = layoutPrevisio(ctx, pv);
      page = Math.min(page, pvLayout.pages.length - 1);
      // Estil Tauler (16/11/2026): una sola imatge, la lletra s'ajusta al text. La versió en diverses imatges
      // (drawPrevisio) només queda per si el text no hi cap ni amb la lletra més petita.
      if (pvLayout.pages.length === 1 || !pvLayout.error) { pvLayout = { ...pvLayout, pages: [pvLayout.pages.flat()] }; page = 0; drawPrevisioTauler(ctx, pv, icons); }
      else drawPrevisio(ctx, pv, icons, pvLayout, page);
      const n = pvLayout.pages.length;
      $('pageControls').hidden = n < 2;
      $('pageNumber').textContent = `${page + 1} / ${n}`;
      $('prevPage').disabled = page === 0;
      $('nextPage').disabled = page === n - 1;
      $('status').textContent = pvLayout.error || (n > 1 ? `El text no hi cap en una imatge: surt en ${n}. Descarrega-les una a una.` : pv.sample ? 'Text de mostra: escriu la previsió del dia.' : '');
      $('download').disabled = !!pvLayout.error;
      return;
    }
    if (tpl === 'neu') {
      let n;
      try {
        n = await neuData();
      } catch {
        if (seq !== drawSeq) return;
        $('status').textContent = "No s'ha pogut carregar la previsió de neu. Torna-ho a provar d'aquí a una estona.";
        $('download').disabled = true;
        return;
      }
      if (seq !== drawSeq) return;
      drawNeu(ctx, n);
      $('neuNote').textContent = n.note || '';
      $('download').disabled = false;
      lastData = { date: todayMadrid() };
      return;
    }
    let d;
    try {
      d = await dayData();
    } catch {
      if (seq !== drawSeq) return;
      $('status').textContent = catMode()
        ? "No s'han pogut carregar les dades del Meteocat. Torna-ho a provar d'aquí a una estona."
        : choice === 'avui' ? "No s'han pogut carregar les dades en directe." : "No s'ha pogut carregar l'arxiu de dades.";
      $('download').disabled = true;
      return;
    }
    if (seq !== drawSeq) return;
    $('dayNote').textContent = d.note || '';
    if (!d.rows.length) {
      $('status').textContent = 'No hi ha dades per a aquest dia.';
      $('download').disabled = true;
      return;
    }
    $('download').disabled = false;
    if (tpl === 'resum') {
      drawResum(ctx, d);
    } else {
      const net = d.net || 'mc';
      const key = `${d.kind === 'range' ? `${d.from}..${d.to}` : d.date}|${rankVar}|${d.kind}|${net}`;
      if (sentence.key !== key) sentence = { key, text: rankSentence(d.rows, rankVar, net), edited: false };
      if ($('sentence').value !== sentence.text) $('sentence').value = sentence.text;
      // Variació: a la completa, l'hora va a la línia de la data (el títol no hi cabria)
      const camp = varCamp(rankVar);
      const when = camp ? (rankSty === 'net' ? quinsDies(d.date) : d.kind === 'avui' ? "respecte d'ahir" : 'respecte del dia abans') : isVar() && d.time ? (rankSty === 'net' ? `respecte d'ahir ${aLaHora(d.time)}` : 'en 24 hores') : isAra() && d.time ? aLaHora(d.time) : d.kind === 'ahir' ? "d'ahir" : d.kind === 'avui' ? "d'avui" : d.kind === '24h' ? 'de les darreres 24 h' : d.kind === 'range' ? delAl(d.from, d.to) : delDia(d.date);
      (rankFmt === 'wide' ? drawRankingWide : drawRanking)(ctx, { date: d.date, from: d.from, to: d.to, days: d.kind === 'range' ? spanDays(d.from, d.to) : 1, when, variable: rankVar, rows: d.rows, sentence: sentence.text, net, kind: d.kind, time: d.time, fmt: rankFmt, clean: rankSty === 'net' });
    }
    lastData = d;
  }

  // ------------------------------------------------------------------ neu
  // Parte del matí (gruix mesurat als sensors d'alta muntanya), neu prevista a 3 o 7 dies, o dates d'obertura
  let neuKind = ['parte', 'n3', 'n7', 'ob'].includes(store.get(K_NEU)) ? store.get(K_NEU) : 'n3';
  let neuFmt = 'story';
  let neuFc = null;
  let neuMe = null;
  let neuLead = '';
  let neuSponsor = String(store.get(K_NEU_SP) || '');
  if ($('neuSponsor')) $('neuSponsor').value = neuSponsor;
  const iLlista = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} i ${a[a.length - 1]}` : a[0] || '');
  const majus = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  async function neuData() {
    const today = todayMadrid();
    const lite = NEU.map(lleugera);
    const sponsor = neuSponsor.trim();
    if (neuKind === 'ob') {
      const gs = obertures(lite, today);
      return {
        kind: 'obertures', fmt: neuFmt, sponsor,
        caption: [`TEMPORADA ${TEMPORADA}`, ' · DATES ANUNCIADES PER LES ESTACIONS'],
        groups: gs.map((g) => ({ date: g.date, title: g.date ? majus(diaLlarg(g.date)) : 'Sense data anunciada', when: g.date ? falten(g.date, today) : '', names: iLlista(g.items.map((r) => r.short || r.name)) })),
        credit: `Dates anunciades per les estacions, si la neu ho permet. Revisades ${elDia(REVISAT)}.`,
        note: gs.length ? '' : 'Ja no queda cap estació amb data per obrir.',
      };
    }
    if (neuKind === 'parte') {
      if (!neuMe) {
        const r = await fetch('/api/neu/mesurada');
        if (!r.ok) throw new Error('neu');
        const j = await r.json();
        if (j.error) throw new Error('neu');
        neuMe = j;
      }
      const sens = usefulSensors(lite, neuMe.stations || []).filter((s) => s.now != null && s.alt >= 1500);
      const rows = [...sens]
        .sort((a, b) => Math.round(b.now) - Math.round(a.now) || Math.round(b.d24 ?? 0) - Math.round(a.d24 ?? 0) || b.alt - a.alt)
        .slice(0, 10)
        .map((s) => {
          const d24 = s.d24 != null ? Math.round(s.d24) : null;
          const delta = d24 == null || d24 === 0 ? '' : d24 > 0 ? `+${d24} cm en 24 h` : `${d24} cm en 24 h`;
          return {
            name: s.name.split(' - ')[0],
            sub: `${thousands(s.alt)} m`,
            delta,
            deltaUp: (d24 ?? 0) > 0,
            cm: s.now,
            color: depthFill(Math.max(1, s.now)),
          };
        });
      const newest = sens.map((s) => s.time).filter(Boolean).sort().pop();
      const hTxt = newest ? hourMadrid(new Date(newest)) : '';
      return {
        kind: 'parte', fmt: neuFmt, sponsor, lead: neuLead,
        when: ` ${delDia(today)}`,
        caption: ['SENSORS METEOCAT (> 1.500 M)', hTxt ? ` · LECTURA DE LES ${hTxt}` : ` · ${diaMes(today).toLocaleUpperCase('ca')}`],
        rows,
        credit: 'Dades: Servei Meteorològic de Catalunya (XEMA), dades obertes de la Generalitat de Catalunya.',
        note: rows.some((r) => Math.round(r.cm) > 0) ? '' : 'Cap sensor d’alta muntanya marca gruix de neu ara mateix.',
      };
    }
    if (!neuFc) {
      const r = await fetch('/api/neu');
      if (!r.ok) throw new Error('neu');
      neuFc = await r.json();
    }
    const days = neuKind === 'n7' ? 7 : 3;
    const groups = groupsOf(lite, neuFc);
    if (!groups) throw new Error('neu');
    const ms = mostSnow(groups, today, days);
    const rows = [...ms.all]
      .sort((a, b) => Math.round(b.cm) - Math.round(a.cm) || b.g.resort.top - a.g.resort.top)
      .slice(0, 10)
      .map(({ g, cm }) => {
        const r = g.resort;
        return { name: r.name, sub: `${r.zone} · ${thousands(r.top)} m${!isOpen(r, today) && r.obre ? ` · obre ${elDia(r.obre)}` : ''}`, cm, color: snowFill(Math.max(1, cm)) };
      });
    const end = ms.end || today;
    return {
      kind: 'nevada', fmt: neuFmt, days, sponsor,
      caption: ['PREVISIÓ AL CIM DE CADA ESTACIÓ', ` · DEL ${diaMes(today).toLocaleUpperCase('ca')} AL ${diaMes(end).toLocaleUpperCase('ca')}`],
      rows,
      credit: 'Previsió: Open-Meteo. Neu nova prevista al cim de cada estació d\'esquí.',
      note: rows.some((r) => Math.round(r.cm) > 0) ? '' : "El model no preveu neu nova a cap estació en aquests dies: potser val més la imatge de les obertures.",
    };
  }
  document.querySelectorAll('[data-nkind]').forEach((b) =>
    b.addEventListener('click', () => {
      neuKind = b.dataset.nkind;
      store.set(K_NEU, neuKind);
      paintNeu();
      draw();
    }),
  );
  document.querySelectorAll('[data-nfmt]').forEach((b) =>
    b.addEventListener('click', () => {
      neuFmt = b.dataset.nfmt;
      paintNeu();
      draw();
    }),
  );
  $('neuLead')?.addEventListener('input', (e) => { neuLead = e.target.value; draw(); });
  $('neuSponsor')?.addEventListener('input', (e) => {
    neuSponsor = e.target.value;
    store.set(K_NEU_SP, neuSponsor);
    draw();
  });
  function paintNeu() {
    document.querySelectorAll('[data-nkind]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.nkind === neuKind)));
    document.querySelectorAll('[data-nfmt]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.nfmt === neuFmt)));
    if ($('neuLeadField')) $('neuLeadField').hidden = neuKind !== 'parte';
  }
  paintNeu();

  // ------------------------------------------------------------------ plantilles i vista
  function syncTpl() {
    document.querySelectorAll('[data-tpl]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tpl === tpl)));
    document.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = !p.dataset.panel.split(' ').includes(tpl)));
    $('saveStatus').hidden = tpl !== 'previsio';
    page = 0;
    syncNet();
  }

  // Xarxa del rànquing: "24 hores" només hi és amb les estacions del Meteocat (de les nostres només hi ha dies
  // sencers a l'arxiu i el d'avui des de mitjanit). Les dates possibles també canvien.
  function syncNet() {
    const cat = catMode();
    document.querySelectorAll('[data-net]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.net === rankNet)));
    const b24 = document.querySelector('[data-choice="24h"]');
    b24.hidden = !cat;
    // Amb quatre botons, "Avui fins ara" no hi cap en una línia
    document.querySelector('[data-choice="avui"]').textContent = cat || tpl === 'ranquing' ? 'Avui' : 'Avui fins ara';
    if (!cat && choice === '24h') {
      choice = 'avui';
      document.querySelectorAll('[data-choice]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.choice === choice)));
    }
    // Diversos dies: només al rànquing (el resum és d'un sol dia)
    const bRange = document.querySelector('[data-choice="range"]');
    bRange.hidden = tpl !== 'ranquing';
    if (tpl !== 'ranquing' && choice === 'range') {
      choice = 'ahir';
      document.querySelectorAll('[data-choice]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.choice === choice)));
    }
    $('rangeBox').hidden = choice !== 'range';
    $('dataNote').textContent = NOTES[cat ? 'cat' : 'mc'];
    $('dataTitle').textContent = tpl === 'resum' ? 'Resum del dia' : cat ? 'Rànquing de Catalunya' : 'Rànquing';
    const od = $('otherDate');
    if (cat) {
      od.min = '2010-01-01';
      od.max = addDays(todayMadrid(), -1);
    } else if (archive?.days?.length) {
      od.min = archive.first || archive.days[0].date;
      od.max = archive.days[archive.days.length - 1].date;
    } else {
      od.removeAttribute('min');
      od.removeAttribute('max');
    }
  }
  document.querySelectorAll('[data-net]').forEach((b) =>
    b.addEventListener('click', () => {
      rankNet = b.dataset.net;
      store.set(K_NET, rankNet);
      syncNet();
      draw();
    }),
  );
  document.querySelectorAll('[data-tpl]').forEach((b) =>
    b.addEventListener('click', () => {
      tpl = b.dataset.tpl;
      store.set(K_TAB, tpl);
      syncTpl();
      draw();
    }),
  );
  document.querySelectorAll('[data-view]').forEach((b) =>
    b.addEventListener('click', () => {
      root.classList.toggle('is-preview', b.dataset.view === 'preview');
      document.querySelectorAll('[data-view]').forEach((x) => x.classList.toggle('on', x === b));
    }),
  );

  // ------------------------------------------------------------------ editor de la previsió
  function syncEditor() {
    const summary = curDay === 2;
    $('dayPanel').hidden = summary;
    $('summaryPanel').hidden = !summary;
    document.querySelectorAll('[data-day]').forEach((b) => b.setAttribute('aria-selected', String(+b.dataset.day === curDay)));
    $('pvDate').value = pv.date;
    $('summary').value = pv.summary;
    if (summary) return;
    const d = pv.days[curDay];
    $('headline').value = d.headline;
    $('forecast').value = d.text;
    $('textCount').textContent = `${d.text.length} car.`;
    $('modeSummary').setAttribute('aria-pressed', String(d.mode === 'summary'));
    $('modeSplit').setAttribute('aria-pressed', String(d.mode === 'split'));
    $('slotChooser').hidden = d.mode !== 'split';
    document.querySelectorAll('[data-slot]').forEach((b) => b.classList.toggle('on', b.dataset.slot === slot));
    $('alertLevel').value = d.alert;
    $('alertType').value = d.alertType;
    $('alertType').hidden = d.alert === 'none';
    syncWeather();
  }
  function syncWeather() {
    const d = pv.days[curDay];
    if (!d) return;
    const sel = d.mode === 'split' ? d[slot] : d.weather;
    document.querySelectorAll('[data-weather]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.weather === sel)));
  }
  const update = (real = false) => {
    if (real) pv.sample = false;
    draw();
    persist();
  };

  document.querySelectorAll('[data-day]').forEach((b) =>
    b.addEventListener('click', () => {
      curDay = +b.dataset.day;
      slot = 'morning';
      syncEditor();
      if (pvLayout) {
        const p = pvLayout.pages.findIndex((items) => items.some((i) => (curDay === 2 ? i.type === 'summary' : i.type === 'day' && i.index === curDay)));
        if (p >= 0 && p !== page) { page = p; draw(); }
      }
    }),
  );
  for (const [id, prop] of [['headline', 'headline'], ['forecast', 'text']]) {
    $(id).addEventListener('input', (e) => {
      pv.days[curDay][prop] = e.target.value;
      $('textCount').textContent = `${pv.days[curDay].text.length} car.`;
      update(true);
    });
  }
  $('summary').addEventListener('input', (e) => { pv.summary = e.target.value; update(true); });
  // En sortir del camp, la majúscula inicial també queda al text de l'editor (la imatge ja la posa sempre)
  for (const id of ['headline', 'forecast', 'summary']) {
    $(id).addEventListener('change', (e) => {
      const v = capFirst(e.target.value);
      if (v === e.target.value) return;
      e.target.value = v;
      if (id === 'summary') pv.summary = v;
      else pv.days[curDay][id === 'forecast' ? 'text' : 'headline'] = v;
      persist();
    });
  }
  $('pvDate').addEventListener('change', (e) => {
    if (e.target.value) { pv.date = e.target.value; update(); } else $('pvDate').value = pv.date;
  });
  $('modeSummary').addEventListener('click', () => { pv.days[curDay].mode = 'summary'; syncEditor(); update(); });
  $('modeSplit').addEventListener('click', () => { pv.days[curDay].mode = 'split'; syncEditor(); update(); });
  document.querySelectorAll('[data-slot]').forEach((b) => b.addEventListener('click', () => { slot = b.dataset.slot; syncEditor(); }));
  document.querySelectorAll('[data-weather]').forEach((b) =>
    b.addEventListener('click', () => {
      const d = pv.days[curDay];
      const prop = d.mode === 'split' ? slot : 'weather';
      d[prop] = d[prop] === b.dataset.weather ? '' : b.dataset.weather;
      syncWeather();
      update();
    }),
  );
  $('alertLevel').addEventListener('change', (e) => { pv.days[curDay].alert = e.target.value; $('alertType').hidden = e.target.value === 'none'; update(); });
  $('alertType').addEventListener('change', (e) => { pv.days[curDay].alertType = e.target.value; update(); });
  $('prevPage').addEventListener('click', () => { page = Math.max(0, page - 1); draw(); });
  $('nextPage').addEventListener('click', () => { page += 1; draw(); });

  $('newForecast').addEventListener('click', () => {
    undoState = structuredClone(pv);
    pv = { date: todayMadrid(), sample: false, days: [emptyDay(), emptyDay()], summary: '' };
    curDay = 0;
    page = 0;
    syncEditor();
    update();
    toast("Previsió nova. Pots recuperar l'anterior.", true);
  });
  $('undo').addEventListener('click', () => {
    if (!undoState) return;
    pv = undoState;
    undoState = null;
    syncEditor();
    update();
    toast('Previsió anterior recuperada.');
  });

  // Enganxar el text sencer i repartir-lo en Avui / Demà / Pròxims dies
  function parseForecast(text) {
    const parts = { avui: [], dema: [], proxims: [] };
    let active = null;
    const found = new Set();
    for (const line of text.replace(/\r/g, '').split('\n')) {
      const norm = line.replace(/[*_#]/g, '').trim();
      const m = norm.match(/^(?:[^\p{L}\p{N}]*)(Avui|Demà|Pròxims dies)(?=\s|:|$)\s*[:\-–—]?\s*(.*)$/iu);
      if (m) {
        const t = m[1].toLowerCase();
        active = t === 'avui' ? 'avui' : t === 'demà' ? 'dema' : 'proxims';
        found.add(active);
        if (m[2]) parts[active].push(m[2]);
      } else if (active) parts[active].push(line);
    }
    if (!found.has('avui') || !found.has('dema')) return null;
    const txt = (k) => capFirst(parts[k].join('\n').trim());
    return { avui: txt('avui'), dema: txt('dema'), proxims: txt('proxims') };
  }
  $('pasteOpen').addEventListener('click', () => { $('pasteError').textContent = ''; $('pasteDialog').showModal(); });
  $('pasteApply').addEventListener('click', () => {
    const p = parseForecast($('pasteText').value);
    if (!p) {
      $('pasteError').textContent = 'No he trobat els apartats «Avui» i «Demà». Escriu cada títol en una línia pròpia.';
      return;
    }
    undoState = structuredClone(pv);
    if (pv.sample) pv.days = [emptyDay(), emptyDay()];
    pv.days[0].text = p.avui;
    pv.days[1].text = p.dema;
    pv.days.forEach((d) => (d.headline = ''));
    pv.summary = p.proxims;
    pv.sample = false;
    syncEditor();
    update();
    $('pasteDialog').close();
    toast('Text repartit. Revisa els símbols de cada dia.', true);
  });

  // Copiar la previsió en text (per acompanyar la publicació)
  const EMOJI = { sol: '☀️', solnuvol: '🌤️', solpluja: '🌦️', nuvol: '☁️', pluja: '🌧️', tempesta: '⛈️', neu: '🌨️', boira: '🌫️', vent: '💨' };
  let withEmoji = false;
  function copyContent() {
    const pieces = pv.days.map((d, i) => {
      const e = withEmoji ? (d.mode === 'split' ? `${EMOJI[d.morning] || ''} ${EMOJI[d.afternoon] || ''}`.trim() : EMOJI[d.weather] || '') : '';
      return `${i ? 'Demà' : 'Avui'}${e ? ` ${e}` : ''}\n${[d.headline, d.text].filter(Boolean).map(capFirst).join('\n')}`;
    });
    if (pv.summary.trim()) pieces.push(`Pròxims dies${withEmoji ? ' 🗓️' : ''}\n${capFirst(pv.summary)}`);
    $('copyText').value = pieces.join('\n\n');
    $('copyPlain').setAttribute('aria-pressed', String(!withEmoji));
    $('copyEmoji').setAttribute('aria-pressed', String(withEmoji));
  }
  $('copyOpen').addEventListener('click', () => { copyContent(); $('copyDialog').showModal(); });
  $('copyPlain').addEventListener('click', () => { withEmoji = false; copyContent(); });
  $('copyEmoji').addEventListener('click', () => { withEmoji = true; copyContent(); });
  $('copyButton').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('copyText').value);
      toast('Previsió copiada.');
      $('copyDialog').close();
    } catch {
      $('copyText').select();
      toast('Selecciona el text i copia-ho.');
    }
  });

  // ------------------------------------------------------------------ resum i rànquing: controls
  document.querySelectorAll('[data-choice]').forEach((b) =>
    b.addEventListener('click', () => {
      choice = b.dataset.choice;
      document.querySelectorAll('[data-choice]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      // La variació d'un altre dia és la de la mínima o la màxima; de 24 hores o de diversos dies no n'hi ha
      if (isVar() && (choice === 'ahir' || choice === 'altre')) { if (rankCmp === 'ara') rankCmp = 'min'; rankVar = byOrder('variacio'); syncVar(); }
      else if ((choice !== 'avui' && isAra()) || (isVar() && choice !== 'avui')) { rankVar = 'max'; syncVar(); }
      $('otherDate').hidden = choice !== 'altre';
      if (choice === 'altre' && !$('otherDate').value) $('otherDate').value = addDays(todayMadrid(), -2);
      $('rangeBox').hidden = choice !== 'range';
      if (choice === 'range') syncRange();
      draw();
    }),
  );
  $('otherDate').addEventListener('change', () => draw());

  // Període de diversos dies: dues dates (com a molt 31 dies, fins avui) i dreceres de 3, 7 i 30 dies fins avui
  function syncRange() {
    const today = todayMadrid();
    const first = catMode() ? '2010-01-01' : archive?.first || '2025-06-01';
    if (range.to > today) range.to = today;
    if (range.from > range.to) range.from = range.to;
    if (spanDays(range.from, range.to) > MAX_RANGE) range.from = addDays(range.to, -(MAX_RANGE - 1));
    if (range.from < first) range.from = first;
    for (const id of ['rangeFrom', 'rangeTo']) { $(id).min = first; $(id).max = today; }
    $('rangeFrom').value = range.from;
    $('rangeTo').value = range.to;
  }
  $('rangeFrom').addEventListener('change', () => {
    if (!$('rangeFrom').value) return;
    range.from = $('rangeFrom').value;
    // Si el període passa de 31 dies, s'escurça pel final
    if (spanDays(range.from, range.to) > MAX_RANGE) range.to = addDays(range.from, MAX_RANGE - 1);
    if (range.to < range.from) range.to = range.from;
    syncRange();
    draw();
  });
  $('rangeTo').addEventListener('change', () => {
    if (!$('rangeTo').value) return;
    range.to = $('rangeTo').value;
    syncRange();
    draw();
  });
  document.querySelectorAll('[data-range]').forEach((b) =>
    b.addEventListener('click', () => {
      const today = todayMadrid();
      range = { from: addDays(today, -(Number(b.dataset.range) - 1)), to: today };
      syncRange();
      draw();
    }),
  );
  // Variable del rànquing. "Temp. ara" i "Variació 24 h" són de la darrera lectura: passen el dia a "Avui" i hi surt l'ordre (de més calor a
  // més fred o al revés); triar un altre dia torna a les màximes
  function setChoice(c) {
    choice = c;
    document.querySelectorAll('[data-choice]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.choice === choice)));
    $('otherDate').hidden = choice !== 'altre';
    $('rangeBox').hidden = choice !== 'range';
  }
  // La temperatura d'ara i la variació tenen dos ordres (rankOrder)
  const byOrder = (v) => (v === 'ara' ? (rankOrder === 'fred' ? 'arafred' : 'ara') : v === 'variacio' ? (rankOrder === 'fred' ? 'baixa' : 'puja') + (rankCmp === 'ara' ? '' : rankCmp) : v);
  function syncVar() {
    const ara = isAra();
    const group = isVar() ? 'variacio' : ara ? 'ara' : rankVar;
    document.querySelectorAll('[data-var]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.var === group)));
    $('rankOrder').hidden = !ara && !isVar();
    $('rankCmp').hidden = !isVar();
    document.querySelectorAll('[data-cmp]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.cmp === rankCmp)));
    document.querySelectorAll('[data-order]').forEach((x) => {
      x.setAttribute('aria-pressed', String(x.dataset.order === rankOrder));
      const hot = x.dataset.order === 'calor';
      x.textContent = isVar() ? (hot ? 'Més pujada primer' : 'Més baixada primer') : hot ? 'Més calor primer' : 'Més fred primer';
    });
  }
  document.querySelectorAll('[data-var]').forEach((b) =>
    b.addEventListener('click', () => {
      rankVar = byOrder(b.dataset.var);
      if (isAra() && choice !== 'avui') setChoice('avui');
      else if (isVar()) cmpChoice();
      syncVar();
      draw();
    }),
  );
  // La mínima i la màxima es comparen per dies: amb 24 hores o diversos dies triats, o si la d'avui encara no s'ha
  // assolit, el dia passa a avui o a ahir (les dades del Meteocat porten prop d'una hora de retard)
  function cmpChoice() {
    const ok = assolida(varCamp(rankVar), new Date(Date.now() - (catMode() ? 60 : 5) * 60e3));
    if (choice === '24h' || choice === 'range' || (choice === 'avui' && !ok)) setChoice(ok ? 'avui' : 'ahir');
  }
  document.querySelectorAll('[data-cmp]').forEach((b) =>
    b.addEventListener('click', () => {
      const was = rankCmp;
      rankCmp = b.dataset.cmp;
      rankVar = byOrder('variacio');
      if (rankCmp === 'ara') setChoice('avui');
      else { if (was === 'ara') setChoice('avui'); cmpChoice(); }
      syncVar();
      draw();
    }),
  );
  document.querySelectorAll('[data-order]').forEach((b) =>
    b.addEventListener('click', () => {
      rankOrder = b.dataset.order;
      rankVar = byOrder(isVar() ? 'variacio' : 'ara');
      syncVar();
      draw();
    }),
  );
  document.querySelectorAll('[data-fmt]').forEach((b) =>
    b.addEventListener('click', () => {
      rankFmt = b.dataset.fmt;
      store.set(K_FMT, rankFmt);
      document.querySelectorAll('[data-fmt]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      draw();
    }),
  );
  // Estil: la frase només surt a la versió completa
  const paintSty = () => {
    document.querySelectorAll('[data-sty]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.sty === rankSty)));
    $('sentenceField').hidden = rankSty === 'net';
  };
  document.querySelectorAll('[data-sty]').forEach((b) =>
    b.addEventListener('click', () => {
      rankSty = b.dataset.sty === 'complet' ? 'complet' : 'net';
      try { localStorage.setItem('mc-img-estil', rankSty); } catch {}
      paintSty();
      draw();
    }),
  );
  paintSty();
  $('sentence').addEventListener('input', (e) => { sentence.text = e.target.value; sentence.edited = true; draw(); });
  $('sentenceReset').addEventListener('click', () => { sentence.key = ''; draw(); });

  // ------------------------------------------------------------------ exportar
  function fileName() {
    const n = (d) => d.replaceAll('-', '');
    if (tpl === 'previsio') return `meteocadi-previsio-${n(pv.date)}${pvLayout?.pages.length > 1 ? `-${page + 1}` : ''}.png`;
    const date = lastData?.date || todayMadrid();
    if (tpl === 'resum') return `meteocadi-resum-${n(date)}.png`;
    if (tpl === 'neu') return `meteocadi-neu-${neuKind === 'parte' ? 'parte' : neuKind === 'ob' ? 'obertures' : neuKind === 'n7' ? '7dies' : '3dies'}-${n(date)}${neuFmt === 'post' ? '-4x5' : ''}.png`;
    const cat = lastData?.net === 'cat';
    if (lastData?.kind === 'range') return `meteocadi-ranquing-${cat ? 'catalunya-' : ''}${rankVar}-${n(lastData.from)}-${n(lastData.to)}${lastData.time ? `-${lastData.time.replace(':', '')}` : ''}${rankFmt === 'wide' ? '-horitzontal' : rankFmt === 'post' ? '-4x5' : ''}.png`;
    return `meteocadi-ranquing-${cat ? 'catalunya-' : ''}${rankVar}-${n(date)}${cat && lastData.kind === '24h' ? `-24h-${lastData.time.replace(':', '')}` : (isAra() || isVar()) && lastData.time ? `-${lastData.time.replace(':', '')}` : ''}${rankFmt === 'wide' ? '-horitzontal' : rankFmt === 'post' ? '-4x5' : ''}.png`;
  }
  async function blob() {
    await document.fonts.ready;
    refreshDate();
    await draw();
    return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('png'))), 'image/png'));
  }
  $('download').addEventListener('click', async () => {
    const btn = $('download');
    btn.disabled = true;
    try {
      const b = await blob();
      const url = URL.createObjectURL(b);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName();
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 20000);
      toast('Imatge descarregada.');
    } catch {
      toast("No s'ha pogut generar la imatge. Torna-ho a provar.");
    } finally {
      btn.disabled = false;
    }
  });
  // Compartir directament (mòbil): obre el menú del sistema per enviar-la a Instagram, X…
  try {
    const probe = new File([new Blob(['x'], { type: 'image/png' })], 'x.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [probe] })) $('share').hidden = false;
  } catch { /* sense suport */ }
  $('share').addEventListener('click', async () => {
    try {
      const b = await blob();
      await navigator.share({ files: [new File([b], fileName(), { type: 'image/png' })] });
    } catch (e) {
      if (e?.name !== 'AbortError') toast("No s'ha pogut compartir. Descarrega-la.");
    }
  });

  // ------------------------------------------------------------------ inici
  syncTpl();
  syncEditor();
  document.querySelectorAll('[data-fmt]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.fmt === rankFmt)));
  $('pvDate').value = pv.date;
  refreshDate();
  try {
    [icons] = await Promise.all([loadIcons(), loadFonts()]);
  } catch {
    /* es dibuixa igualment amb les lletres del sistema */
  }
  ready = true;
  $('download').disabled = false;
  draw();
}
