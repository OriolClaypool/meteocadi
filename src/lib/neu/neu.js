// Meteocadí Neu (/neu): lògica i peces HTML compartides entre el build i el navegador.
// Previsió: /api/neu (totes les estacions, dia a dia, amb 5 dies enrere) i /api/neu/<estació> (hora a hora, avui i
// demà). Neu mesurada: /api/neu/mesurada (sensors de gruix de neu de la XEMA).
// Els grups tenen el format de ski.js ({ resort, top: { days }, base: { days } }) per reaprofitar-ne la valoració
// del dia (rateDay) i el tipus de dia (dayVerdict).
// season: fora de temporada (inSeason de ski.js: abans que obri la primera estació) no es valora el dia d'esquí.
// En temporada, una estació que encara no ha obert (temporada.js) no té nota: surt "Tancada" i quan obre.
// En temporada, cada estació i dia té una nota de 0 a 10 (nota.js: neu, temps per esquiar, accés i, quan n'hi hagi
// dades, pistes obertes), que ordena el rànquing, pinta el mapa i tria el millor dia.
import { rateDay, dayVerdict as skiVerdict } from '../ski.js';
import { num, parseDay, cap } from '../format.js';
import { wmoText } from '../wmo.js';
import { depthToday, sensorsFor, notaFmt, partLevel, allNew, notaFor } from './nota.js';
import { isOpen, obertures, REVISAT, temporadaFor } from './temporada.js';
import { CA } from './textos.js';

// Tot el que fa text, per idioma (textos.js): neuFor(CA) és el català, el que s'exporta a sota amb els noms de sempre
const cache = new Map();
export function neuFor(tx) {
  if (cache.has(tx)) return cache.get(tx);
  const { notesOf, NOTA_LABEL, partTxt, depthSource, depthTxt } = notaFor(tx);
  const { diaLlarg, falten, diaMes } = temporadaFor(tx);
  const dayName = tx.dayName, dayShort = tx.dayShort, wmoText = tx.wmo;

  const thousands = (v) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const r100 = (v) => Math.round(v / 100) * 100;
  // "de 10 km/h", però "d'11 km/h" i "d'1 cm" (u i onze comencen amb vocal)
  const de = tx.de;
  // Unitats enganxades al número (que no quedin soles a la línia següent)
  const u = (v, unit) => `${v}\u00A0${unit}`;
  // "a les 9:40", però "a la 1:05"
  const aLes = tx.aLes;

  // ------------------------------------------------------------------ escales i etiquetes

  // Escala de la neu nova (cm), la mateixa a tot arreu: barres, taules i mapa
  const SNOW = [[50, '#4B2FB0', '#FFFFFF'], [30, '#2156C9', '#FFFFFF'], [20, '#3B82E6', '#FFFFFF'], [10, '#6FAEF5', '#0E1C2F'], [5, '#A9D2FF', '#0E1C2F'], [1, '#D6EBFF', '#0E1C2F']];
  // Gruix de neu a terra (cm): els mateixos colors, amb llindars més alts
  const DEPTH = [[150, '#4B2FB0', '#FFFFFF'], [100, '#2156C9', '#FFFFFF'], [50, '#3B82E6', '#FFFFFF'], [20, '#6FAEF5', '#0E1C2F'], [5, '#A9D2FF', '#0E1C2F'], [1, '#D6EBFF', '#0E1C2F']];
  const fillOf = (S) => (cm) => (cm == null ? null : S.find(([v]) => cm >= v)?.[1] ?? null);
  const inkOf = (S) => (cm) => (cm == null ? '#0E1C2F' : S.find(([v]) => cm >= v)?.[2] ?? '#0E1C2F');
  const snowFill = fillOf(SNOW);
  const snowInk = inkOf(SNOW);
  const depthFill = fillOf(DEPTH);
  const depthInk = inkOf(DEPTH);

  // Llegenda de l'escala (neu nova o gruix)
  function scaleHTML(kind = 'snow') {
    const S = [...(kind === 'depth' ? DEPTH : SNOW)].reverse();
    return `<div class="nv-scale" aria-hidden="true"><b>cm</b>${S.map(([v, c], j) => `<span><i style="background:${c}"></i>${v}${j === S.length - 1 ? '+' : ''}</span>`).join('')}</div>`;
  }

  // Dia d'esquí (rateDay de ski.js: 4 molt bo … 1 dolent)
  const LEVEL = tx.level;
  const pill = (level, extra = '') => (LEVEL[level] ? `<span class="nv-pill nv-pill--${LEVEL[level][1]}${extra}"><i></i>${LEVEL[level][0]}</span>` : '');

  const dayLabel = (iso, k) => (k === 0 ? tx.Avui : k === 1 ? tx.Dema : cap(dayName(iso)));
  const dayWord = (iso, k) => (k === 0 ? tx.avui : k === 1 ? tx.dema : dayName(iso));
  const list = tx.list;

  // Direcció del vent, com a la resta del web (mountain.js): "de nord-oest", "d'oest"
  const dirFrom = tx.dirFrom;

  // Icones (traç, com les de la resta del web)
  const P = {
    flake: '<path d="M2 12h20M12 2v20M20 16l-4-4 4-4M4 8l4 4-4 4M16 4l-4 4-4-4M8 20l4-4 4 4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    wind: '<path d="M12.8 19.6A2 2 0 1 0 14 16H2"/><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2"/><path d="M9.8 4.4A2 2 0 1 1 11 8H2"/>',
    snow: '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M8 15h.01M8 19h.01M12 17h.01M12 21h.01M16 15h.01M16 19h.01"/>',
    rain: '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 14v6M8 14v6M12 16v6"/>',
    fog: '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 17H7M17 21H9"/>',
    cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
    part: '<path d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41M15.947 12.65a4 4 0 0 0-5.925-4.128"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"/>',
    ext: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    next: '<path d="m9 18 6-6-6-6"/>',
    cam: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  };
  const icon = (name, size = 20, cls = '') =>
    `<svg class="nv-ic${cls ? ` ${cls}` : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] ?? ''}</svg>`;
  const KIND_TEXT = tx.kindText;
  // Tipus de dia de ski.js, però amb precipitació feble (menys de 3 cm de neu a dalt i 3 mm) mana el cel: un dia de sol
  // amb 2 cm de neu a primera hora no és un "dia de nevada" (el 18 de gener de 2026 a Baqueira deia "neu a dalt i pluja
  // a baix" per 2 cm i 1 mm, en un dia de sol). light: hi ha alguna precipitació feble.
  function dayVerdict(g, i) {
    const v = skiVerdict(g, i);
    if (!v) return v;
    const p = Math.max(v.T.precip ?? 0, v.B.precip ?? 0);
    if ((v.kind === 'snow' || v.kind === 'snowtop' || v.kind === 'rain') && v.cm < 3 && p < 3) {
      const T = v.T;
      const kind = v.windy ? 'wind' : T.code === 45 || T.code === 48 ? 'fog' : (T.sun ?? 0) >= 6 ? 'sun' : (T.sun ?? 0) >= 3 ? 'part' : 'cloud';
      return { ...v, kind, light: p >= 0.5 };
    }
    return v;
  }

  // ------------------------------------------------------------------ nota (0 a 10)

  // Notes dels 7 dies de cada estació: { slug: [nota de k = 0 … 6] }
  // stations: sensors (/api/neu/mesurada); transit: incidències de /api/transit?neu (cada una amb les estacions afectades)
  // Sense cap nota (sense gruix enlloc: ni sensors ni el del model, p. ex. una resposta antiga de /api/neu), null: les
  // llistes tornen a la valoració del temps
  function allNotes(groups, today, { stations = null, transit = null, pistes = null } = {}) {
    const out = {};
    let any = false;
    for (const g of groups ?? []) {
      const slug = g.resort.slug;
      const tr = transit ? transit.filter((it) => it.resorts?.includes(slug)) : null;
      out[slug] = notesOf(g, today, { stations, transit: tr, pistes: pistes?.[slug] ?? null });
      any ||= out[slug].some((n) => n?.v != null);
    }
    return any ? out : null;
  }

  // Insígnia de la nota: la xifra sobre el color del nivell (4 molt bo … 1 dolent, 0 sense neu o tancada)
  function notaBadge(n, { big = false, label = true } = {}) {
    if (!n || n.v == null) return '';
    return `<span class="nv-nota nv-nota--${n.level}${big ? ' is-big' : ''}" title="${esc(tx.notaTitle(notaFmt(n.v), n.label))}"><b>${notaFmt(n.v)}</b>${label ? `<small>${esc(n.label)}</small>` : ''}</span>`;
  }

  // Llegenda de la nota (mapa i fitxa)
  const NOTA_LEGEND = `<p class="nv-nlg" aria-label="${tx.notaLegendAria}">${tx.notaRanges.map(([l, t]) => `<span><i class="nv-nota--${l}"></i><b>${NOTA_LABEL[l]}</b> ${t}</span>`).join('')}</p>`;

  // ------------------------------------------------------------------ dades

  // fc: resposta de /api/neu; resorts: llista lleugera (estacions.js, lleugera)
  function groupsOf(resorts, fc) {
    if (!fc?.resorts) return null;
    const out = resorts
      .map((r) => {
        const x = fc.resorts[r.slug];
        return x?.top?.length ? { resort: r, top: { days: x.top }, base: { days: x.base?.length ? x.base : x.top } } : null;
      })
      .filter(Boolean);
    return out.length ? out : null;
  }

  const todayIdx = (days, today) => {
    const i = (days ?? []).findIndex((d) => d.date >= today);
    return i < 0 ? 0 : i;
  };
  const snowSum = (days, from, n) => (days ?? []).slice(Math.max(0, from), Math.max(0, from + n)).reduce((a, d) => a + Math.max(0, d?.snow ?? 0), 0);
  // Neu nova dels n dies abans del dia i. Els dies que ja han passat, la mesurada al sensor del costat si la fitxa l'ha
  // posat al grup (g.nou: { data: cm }, de setMeasured); si no, la del model. Abans les frases del dia deien la del
  // model ("12 cm de neu nova") al costat de la mesurada (9 cm en 5 dies): el 15/11/2026, a Boí Taüll, tres xifres.
  function prevSnow(g, i, n = 2) {
    let cm = 0;
    for (let j = Math.max(0, i - n); j < i; j++) {
      const d = g.top.days[j];
      if (!d) continue;
      const m = g.nou?.[d.date];
      cm += Math.max(0, m != null ? m : d.snow ?? 0);
    }
    return cm;
  }
  // La fitxa hi posa la neu nova mesurada cada dia al sensor més proper (sensors: nearSensors de l'estació)
  function setMeasured(g, sensors) {
    const s = sensors?.[0];
    g.nou = s?.days?.length ? Object.fromEntries(s.days.filter((d) => d.nou != null).map((d) => [d.date, d.nou])) : null;
    return g;
  }
  const frzOf = (d) => (d?.frz ? (d.frz.min + d.frz.max) / 2 : null);
  // Cota de neu: uns 300 m per sota de la isoterma de 0 °C (com a ski.js)
  const lineOf = (d) => (frzOf(d) == null ? null : Math.max(0, r100(frzOf(d) - 300)));

  // Millor dia per esquiar segons la nota: el dia amb la millor estació (i, si s'empaten, amb més estacions
  // bones); filter: quines estacions compten (p. ex. només les d'esquí alpí)
  function bestDayNota(groups, notes, today, filter = () => true) {
    if (!groups?.length || !notes) return null;
    const gs = groups.filter((g) => filter(g.resort));
    if (!gs.length) return null;
    const days0 = groups[0].top.days;
    const i0 = todayIdx(days0, today);
    let best = null;
    for (let k = 0; k < 7; k++) {
      const rs = gs.map((g) => ({ g, n: notes[g.resort.slug]?.[k] })).filter((x) => x.n?.v != null);
      if (!rs.length) continue;
      rs.sort((a, b) => b.n.v - a.n.v || (b.n.cm ?? 0) - (a.n.cm ?? 0));
      const top = rs[0];
      const good = rs.filter((x) => x.n.level >= 3).length;
      const score = top.n.v + 0.05 * good;
      if (!best || score > best.score) best = { k, i: i0 + k, date: days0[i0 + k]?.date, g: top.g, n: top.n, same: rs.filter((x) => x.n.level === top.n.level).length, score };
    }
    return best && best.n.level >= 3 ? best : null;
  }

  // On nevarà més en n dies (a partir d'avui, al cim)
  function mostSnow(groups, today, n = 3) {
    if (!groups?.length) return null;
    const i0 = todayIdx(groups[0].top.days, today);
    const all = groups.map((g) => ({ g, cm: snowSum(g.top.days, i0, n) })).sort((a, b) => b.cm - a.cm);
    return { all, top: all[0], i0, end: groups[0].top.days[i0 + n - 1]?.date ?? null };
  }

  // El parte del dia, en paraules: { title, accent, sub }
  function parte(groups, today) {
    if (!groups?.length) return null;
    const days0 = groups[0].top.days;
    const i0 = todayIdx(days0, today);
    const out = { title: '', accent: '', sub: '' };
    const per = [0, 1, 2].map((k) => groups.filter((g) => (g.top.days[i0 + k]?.snow ?? 0) >= 1));
    const snowK = per.map((x, k) => (x.length ? k : -1)).filter((k) => k >= 0);
    const tot = groups.map((g) => ({ g, cm: snowSum(g.top.days, i0, 3) })).sort((a, b) => b.cm - a.cm);
    const dw = (k) => dayWord(days0[i0 + k].date, k);
    if (snowK.length && tot[0].cm >= 1) {
      const max = tot[0].cm;
      const what = tx.pt.what(max);
      const kf = snowK[0], kl = snowK[snowK.length - 1];
      const when = kf === kl ? tx.pt.on(dw(kf)) : kf === 0 ? tx.pt.fins(dw(kl)) : tx.pt.deA(dw(kf), dw(kl));
      const zones = [...new Set(tot.filter((x) => x.cm >= Math.max(1, max * 0.5)).map((x) => tx.zoneA(x.g.resort)))].slice(0, 2);
      out.title = tx.pt.title(what, when, list(zones));
      const lines = snowK.flatMap((k) => per[k].map((g) => lineOf(g.top.days[i0 + k]))).filter((v) => v != null);
      out.sub = tx.pt.sub(num(max, 0), lines.length ? thousands(Math.min(...lines)) : null);
    } else {
      // Sense neu en 3 dies: fins quan, i a quina altura és la isoterma
      const next = [3, 4, 5, 6].find((k) => days0[i0 + k] && groups.some((g) => (g.top.days[i0 + k]?.snow ?? 0) >= 1));
      out.title = next != null ? tx.pt.noSnowUntil(dw(next)) : tx.pt.noSnowWeek;
      const frs = [0, 1, 2].map((k) => frzOf(days0[i0 + k])).filter((v) => v != null);
      if (frs.length) out.sub = tx.pt.iso(thousands(r100(Math.min(...frs))), thousands(r100(Math.max(...frs))));
    }
    const windy = [0, 1, 2].filter((k) => days0[i0 + k] && groups.filter((g) => (g.top.days[i0 + k]?.gust ?? 0) >= 70).length >= Math.max(2, groups.length * 0.3));
    if (windy.length) out.sub += ` ${tx.pt.windy(list(windy.map(dw)))}`;
    // Cap de setmana: el tipus de dia més repetit dissabte i diumenge
    const wk = [];
    for (let k = 0; k < 7; k++) {
      const d = days0[i0 + k];
      if (!d) break;
      const wd = parseDay(d.date).getUTCDay();
      if (wd === 6 || wd === 0) wk.push(i0 + k);
    }
    if (wk.length) {
      const count = {};
      for (const i of wk) for (const g of groups) {
        const v = dayVerdict(g, i);
        if (!v) continue;
        const kk = v.kind === 'snowtop' ? 'snow' : v.kind === 'fog' ? 'cloud' : v.kind;
        count[kk] = (count[kk] ?? 0) + 1;
      }
      const dom = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0];
      const WK = tx.pt.weekend;
      out.accent = WK[dom] ?? '';
    }
    out.sub = out.sub.trim();
    return out;
  }

  // ------------------------------------------------------------------ obertures (temporada.js)

  // Abans que obri la primera estació, una frase per a dalt de tot: "Les estacions encara són tancades: la primera,
  // Baqueira Beret, obre el dissabte 28 de novembre." ('' si ja n'hi ha alguna d'oberta o no hi ha dates)
  function preText(resorts, today) {
    if (!resorts?.length || resorts.some((r) => isOpen(r, today))) return '';
    const obs = obertures(resorts, today).filter((o) => o.date);
    if (!obs.length) return '';
    const first = obs[0];
    const noms = list(first.items.slice(0, 2).map((r) => r.name));
    return tx.ob.pre(first.items.length, noms, diaLlarg(first.date));
  }

  // Targeta "Quan obren": un grup per dia i, al final, les que no tenen data ('' quan ja no en queda cap per obrir)
  function openingsHTML(resorts, today, base = tx.base) {
    const obs = obertures(resorts, today);
    if (!obs.length) return '';
    const link = (r) => `<a href="${base}${r.slug}">${esc(r.name)}</a>`;
    const rows = obs.map((o) => {
      const names = list(o.items.map(link));
      if (!o.date) {
        const notes = o.items.filter((r) => tx.obreNota(r)).map((r) => `${esc(r.name)}: ${esc(tx.obreNota(r).replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase()))}`);
        return `<li class="nv-ob__r"><p class="nv-ob__d"><b>${tx.ob.sense}</b></p><p class="nv-ob__n">${names}</p><p class="nv-ob__s">${tx.ob.solen}${notes.length ? ` ${notes.join('. ')}.` : ''}</p></li>`;
      }
      return `<li class="nv-ob__r"><p class="nv-ob__d"><b>${cap(diaLlarg(o.date))}</b><span>${falten(o.date, today)}</span></p><p class="nv-ob__n">${names}</p></li>`;
    });
    return `<div class="nv-card nv-ob"><ul class="nv-ob__l">${rows.join('')}</ul><p class="nv-ob__f">${tx.ob.foot(diaMes(REVISAT))}</p></div>`;
  }

  // ------------------------------------------------------------------ neu mesurada (sensors de la XEMA)

  const R = 6371;
  function distKm(a, b, c, d) {
    const toR = (x) => (x * Math.PI) / 180;
    const dl = toR(c - a), dn = toR(d - b);
    const h = Math.sin(dl / 2) ** 2 + Math.cos(toR(a)) * Math.cos(toR(c)) * Math.sin(dn / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // Sensors a menys de 35 km del cim i com a molt 300 m per sota de la base de l'estació, del més proper al més llunyà
  function nearSensors(resort, stations, n = 2) {
    if (!stations?.length) return [];
    const { lat, lng } = resort.points[0];
    return stations
      .filter((s) => s.now != null && s.alt != null && s.alt >= resort.base - 300)
      .map((s) => ({ ...s, km: distKm(lat, lng, s.lat, s.lng) }))
      .filter((s) => s.km <= 35)
      .sort((a, b) => a.km - b.km)
      .slice(0, n);
  }

  // Sensors que serveixen per a alguna estació (la regla de nearSensors: a 35 km o menys i com a molt 300 m per sota de
  // la base): els que no, com el Puig Sesolles al Montseny, no surten a /neu
  function usefulSensors(resorts, stations) {
    if (!stations?.length) return stations ?? [];
    return stations.filter((s) => (resorts ?? []).some((r) => nearSensors(r, [s], 1).length));
  }

  // Sense neu enlloc, una sola frase amb la previsió (null si hi ha neu a terra a alguna estació)
  function noSnowText(groups, today, stations = null) {
    if (!groups?.length) return null;
    const i0 = todayIdx(groups[0].top.days, today);
    if (groups.some((g) => (depthToday(g, i0, sensorsFor(g.resort, stations))?.cm ?? 0) >= 3)) return null;
    const k = [0, 1, 2, 3, 4, 5, 6].find((x) => groups.some((g) => (g.top.days[i0 + x]?.snow ?? 0) >= 1));
    if (k == null) return tx.noSnowNone;
    const day = groups[0].top.days[i0 + k];
    const sn = (g) => g.top.days[i0 + k]?.snow ?? 0;
    const max = Math.max(...groups.map(sn));
    const names = groups.filter((g) => sn(g) >= Math.max(1, max * 0.5)).sort((a, b) => sn(b) - sn(a)).slice(0, 2).map((g) => g.resort.short ?? g.resort.name);
    return tx.noSnowFirst(dayWord(day.date, k), list(names));
  }

  // La frase de la franja de la portada: sense neu enlloc, la primera nevada prevista; si no, el parte del dia
  // Abans que obri la primera estació, el segon tros diu quan obre ("Sense neu nova fins dimecres. La primera estació,
  // Baqueira Beret, obre el dissabte 28 de novembre.") en lloc de la isoterma
  function neuSentence(groups, today, stations = null) {
    const nos = noSnowText(groups, today, stations);
    if (nos) return nos;
    const pt = parte(groups, today);
    if (!pt) return '';
    const rs = groups.map((g) => g.resort);
    const first = rs.some((r) => isOpen(r, today)) ? null : obertures(rs, today).find((o) => o.date);
    const pre = first ? (first.items.length === 1 ? tx.ob.first(first.items[0].name, diaLlarg(first.date)) : tx.ob.firsts(diaLlarg(first.date))) : '';
    return `${pt.title} ${pre || pt.sub}`.trim();
  }

  // Parte signat (src/data/parte-neu.json: { text, signa, data }): només si té 4 dies o menys; si no, null
  function parteSignat(p, today) {
    const text = tx.parteText(p), signa = tx.parteSigna(p);
    if (!text || !p?.data) return null;
    const age = (parseDay(today).getTime() - parseDay(p.data).getTime()) / 864e5;
    return age >= -1 && age <= 4 ? { text: String(text), signa: signa ? String(signa) : '' } : null;
  }

  // La neu caiguda els n dies abans d'avui: mesurada al sensor més proper o, si no n'hi ha, la del model
  function pastSnow(g, sensors, today, n) {
    const s = sensors?.[0];
    const days = [];
    const d0 = parseDay(today);
    for (let k = n; k >= 1; k--) days.push(new Date(d0.getTime() - k * 864e5).toISOString().slice(0, 10));
    if (s?.days?.length) {
      const by = Object.fromEntries(s.days.map((d) => [d.date, d.nou]));
      if (days.some((d) => by[d] != null)) return { src: 'mesurada', where: s.name, vals: days.map((d) => ({ date: d, cm: by[d] ?? null })) };
    }
    const by = Object.fromEntries((g?.top?.days ?? []).map((d) => [d.date, d.snow]));
    return { src: 'estimada', where: null, vals: days.map((d) => ({ date: d, cm: by[d] ?? null })) };
  }

  // ------------------------------------------------------------------ mapa

  // Neu prevista al cim de cada estació en n dies, a partir d'avui
  function mapItems(groups, today, n) {
    if (!groups?.length) return [];
    const i0 = todayIdx(groups[0].top.days, today);
    return groups.map((g) => ({ slug: g.resort.slug, name: g.resort.short ?? g.resort.name, lat: g.resort.lat, lng: g.resort.lng, cm: Math.round(snowSum(g.top.days, i0, n)) }));
  }
  // Gruix mesurat als sensors (estacions de més de 1.500 m amb dada recent)
  const sensorItems = (stations) =>
    (stations ?? []).filter((s) => s.now != null && s.alt >= 1500).map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, alt: s.alt, cm: s.now }));

  // Nota de cada estació el dia k (capa "Nota" del mapa)
  function notaItems(groups, notes, k, filter = () => true) {
    return (groups ?? []).filter((g) => filter(g.resort)).map((g) => {
      const n = notes?.[g.resort.slug]?.[k];
      return { slug: g.resort.slug, name: g.resort.short ?? g.resort.name, lat: g.resort.lat, lng: g.resort.lng, nota: n?.v ?? null, level: n?.level ?? null, label: n?.label ?? '', ...(n?.closed ? { closed: true, short: n.short } : {}) };
    });
  }

  // Punt a la posició exacta i, al costat, l'etiqueta (xifra i nom); el mapa decideix el costat i què hi cap
  // Capes: neu prevista (cm), gruix (depth) o nota (it.nota, el color del nivell)
  function pinHTML(it, { base = tx.base, depth = false } = {}) {
    if (it.nota !== undefined) {
      // Encara tancada: el punt gris i el nom (sense xifra)
      if (it.closed) return `<span class="nv-pin is-closed"><i class="nv-pin__dot nv-nota--x"></i><a class="nv-pin__lab" href="${base}${it.slug}" aria-label="${esc(tx.pin.closed(it.name, it.short))}"><span>${esc(it.name)}</span></a></span>`;
      const has = it.nota != null;
      const v = has ? notaFmt(it.nota) : '…';
      const inner = `${has ? `<b class="nv-nota--${it.level}">${v}</b>` : ''}<span>${esc(it.name)}</span>`;
      return `<span class="nv-pin"><i class="nv-pin__dot nv-nota--${has ? it.level : 'x'}"></i><a class="nv-pin__lab" href="${base}${it.slug}" aria-label="${esc(tx.pin.nota(it.name, v, it.label))}">${inner}</a></span>`;
    }
    const fill = (depth ? depthFill : snowFill)(it.cm) ?? '#FFFFFF';
    const ink = (depth ? depthInk : snowInk)(it.cm);
    const v = it.cm == null ? '…' : String(it.cm);
    const inner = `${it.cm == null ? '' : `<b style="--bg:${fill};--fg:${ink}">${v}</b>`}<span>${esc(it.name)}</span>`;
    const lab = it.slug
      ? `<a class="nv-pin__lab" href="${base}${it.slug}" aria-label="${esc(`${it.name}: ${v} cm`)}">${inner}</a>`
      : `<span class="nv-pin__lab" title="${esc(tx.pin.sensor(it.name, it.alt, v))}">${inner}</span>`;
    return `<span class="nv-pin${it.slug ? '' : ' is-sensor'}"><i class="nv-pin__dot" style="background:${fill}"></i>${lab}</span>`;
  }

  // ------------------------------------------------------------------ portada

  // Filtre de la llista i el mapa: zona (totes, cat, and) i tipus d'esquí (alpi, fons o totes)
  const resortFilter = (zone = 'totes', type = 'totes') => (r) => (zone === 'totes' || r.country === zone) && (type === 'totes' || r.type === type);

  // ------------------------------------------------------------------ fitxa d'una estació

  // Perfil de l'estació, de la base al cim, amb la isoterma de 0 °C i la cota de neu del dia
  // cover: 'snow' (tota l'estació amb neu), 'bare' (sense neu) o null (es dedueix de la cota de neu)
  function profileSVG(resort, { frz = null, line = null, cover = null, snowing = false, now = null } = {}) {
    const W = 358, H = 210;
    const lows = [resort.base, frz, line].filter((v) => v != null);
    const lo = Math.max(Math.min(...lows) - 250, resort.base - 1200);
    const hi = Math.min(Math.max(resort.top, frz ?? resort.top) + 220, resort.top + 900);
    const y = (a) => +Math.max(30, Math.min(205, 198 - ((a - lo) / (hi - lo)) * 158)).toFixed(1);
    const yb = y(resort.base), yt = y(resort.top), d = yb - yt;
    const y0 = Math.min(206, yb + 38);
    const m = `M0,${H}L0,${y0}C30,${(y0 - 10).toFixed(1)} 45,${(yb + 6).toFixed(1)} 70,${yb}L112,${(yb - 0.06 * d).toFixed(1)}C150,${(yb - 0.2 * d).toFixed(1)} 190,${(yb - 0.5 * d).toFixed(1)} 232,${(yt + 0.29 * d).toFixed(1)}L290,${yt}L322,${(yt + 0.14 * d).toFixed(1)}C336,${(yt + 0.25 * d).toFixed(1)} 346,${(yt + 0.4 * d).toFixed(1)} 358,${(yt + 0.47 * d).toFixed(1)}L358,${H}Z`;
    const face = `M290,${yt}L322,${(yt + 0.14 * d).toFixed(1)}C336,${(yt + 0.25 * d).toFixed(1)} 346,${(yt + 0.4 * d).toFixed(1)} 358,${(yt + 0.47 * d).toFixed(1)}L358,${H}L292,${H}L262,${yb}Z`;
    const id = `mt-${resort.slug}`;
    const bare = cover === 'bare' && line == null;
    const lab = tx.prof.aria(thousands(resort.base), thousands(resort.top), frz != null ? thousands(r100(frz)) : null, line != null ? thousands(line) : null);
    const out = [`<svg class="nv-prof" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(lab)}"><defs><clipPath id="${id}"><path d="${m}"/></clipPath></defs>`];
    if (snowing) out.push(`<g fill="#FFFFFF" opacity="0.45">${[[24, 24], [52, 54], [96, 22], [122, 66], [160, 50], [332, 14], [346, 44], [20, 132], [84, 74], [190, 66]].filter(([, yy]) => yy < yt + 0.2 * d || yy < 80).map(([x, yy]) => `<circle cx="${x}" cy="${yy}" r="1.5"/>`).join('')}</g>`);
    out.push(`<path d="${m}" fill="${bare ? '#5E7468' : '#EAF2FB'}"/>`);
    out.push(`<path d="${face}" fill="${bare ? '#4E6359' : '#CFDFF0'}" clip-path="url(#${id})"/>`);
    if (line != null && !bare) {
      const yl = y(line);
      out.push(`<rect x="0" y="${yl}" width="${W}" height="${(H - yl).toFixed(1)}" fill="#46625A" clip-path="url(#${id})"/>`);
    }
    const pills = [];
    if (frz != null) {
      const yf = y(frz);
      out.push(`<path d="M0 ${yf}H${W}" stroke="#FFB65C" stroke-width="1.5" stroke-dasharray="5 4"/>`);
      pills.push({ yy: yf, w: tx.prof.wFrz, t: tx.prof.frz(thousands(r100(frz))), c: '#FFB65C' });
    }
    if (line != null) {
      const yl = y(line);
      out.push(`<path d="M0 ${yl}H${W}" stroke="#2F7DD8" stroke-width="1.5" stroke-dasharray="2 3"/>`);
      const t = line >= resort.top ? tx.prof.rainTop : line > resort.base ? tx.prof.snowAbove(thousands(line)) : tx.prof.snowTo(thousands(line));
      pills.push({ yy: yl, w: tx.prof.wLine, t, c: '#8FD3FF' });
    }
    pills.sort((a, b) => a.yy - b.yy);
    const wb = Math.round(now?.base?.wind ?? 0), gt = Math.round(now?.top?.gust ?? 0);
    const tb = now?.base?.temp != null ? tx.prof.baseNow(num(now.base.temp, 0), wb) : '';
    const tt = now?.top?.temp != null ? tx.prof.topNow(num(now.top.temp, 0), gt) : '';
    // L'etiqueta del cim (acaba a x = 280) i les pastilles de la dreta: si una pastilla queda a la seva altura,
    // l'etiqueta es posa a l'esquerra de la pastilla (el 15/11/2026, a la Molina, "Cim · 2.536 m" quedava sota
    // "0 °C a 2.800 m")
    const labTop = yt - (tt ? 33 : 21), labBot = yt - 2;
    let labX = 280;
    let prev = -99;
    for (const p of pills) {
      let top = Math.max(2, Math.min(H - 23, p.yy - 10.5));
      if (top < prev + 24) top = prev + 24;
      prev = top;
      if (top < labBot && top + 21 > labTop) labX = Math.min(labX, W - 4 - p.w - 8);
      out.push(`<rect x="${W - 4 - p.w}" y="${top.toFixed(1)}" width="${p.w}" height="21" rx="10.5" fill="#0B1A2C"/><text x="${W - 4 - p.w / 2}" y="${(top + 14.5).toFixed(1)}" text-anchor="middle" class="nv-prof__pill" fill="${p.c}">${esc(p.t)}</text>`);
    }
    out.push(`<circle cx="70" cy="${yb}" r="4.5" fill="#0B1A2C" stroke="#FFFFFF" stroke-width="2"/><circle cx="290" cy="${yt}" r="4.5" fill="#0B1A2C" stroke="#FFFFFF" stroke-width="2"/>`);
    out.push(`<text x="10" y="${(yb - 34).toFixed(1)}" class="nv-prof__lab">${tx.prof.base(thousands(resort.base))}</text>`);
    if (tb) out.push(`<text x="10" y="${(yb - 19).toFixed(1)}" class="nv-prof__sub">${tb}</text>`);
    out.push(`<text x="${labX}" y="${(yt - (tt ? 21 : 9)).toFixed(1)}" text-anchor="end" class="nv-prof__lab">${tx.prof.cim(thousands(resort.top))}</text>`);
    if (tt) out.push(`<text x="${labX}" y="${(yt - 6).toFixed(1)}" text-anchor="end" class="nv-prof__sub">${tt}</text>`);
    out.push('</svg>');
    return out.join('');
  }

  // Dades del dia per a l'estat del perfil: isoterma i cota de neu (només si hi ha precipitació)
  function dayLines(g, i) {
    const T = g?.top?.days?.[i];
    if (!T) return { frz: null, line: null };
    const B = g.base?.days?.[i] ?? T;
    const p = Math.max(T.precip ?? 0, B.precip ?? 0);
    return { frz: frzOf(T), line: p >= 1 ? lineOf(T) : null };
  }

  // Títol i text del dia en una estació
  function dayTitle(g, i) {
    const v = dayVerdict(g, i);
    if (!v) return '';
    const r = rateDay(g.top, g.base, i);
    const fog = v.kind === 'fog' || r?.why?.includes('fog');
    const D = tx.dt;
    const extra = [fog && v.kind !== 'fog' ? D.fogX : '', v.windy && v.kind !== 'wind' ? D.windX : ''].filter(Boolean);
    const T = {
      snow: D.snow,
      snowtop: D.snowtop,
      rain: v.line != null && v.line >= v.tAlt ? D.rainTop : D.rain,
      wind: D.wind,
      sun: prevSnow(g, i) >= 10 ? D.sunNew : D.sun,
      part: D.part,
      cloud: D.cloud,
      fog: D.fog,
    }[v.kind];
    return `${T}${extra.length ? D.amb(list(extra)) : ''}`;
  }

  function dayText(g, i) {
    const v = dayVerdict(g, i);
    if (!v) return '';
    const parts = [];
    const gu = Math.round(v.T.gust ?? 0);
    const X = tx.dx;
    if (v.kind === 'snow') parts.push(X.snow(v.cm >= 1 ? num(v.cm, 0) : null, v.line != null ? thousands(v.line) : null));
    else if (v.kind === 'snowtop') parts.push(X.snowtop(num(v.cm, 0), thousands(v.line)));
    else if (v.kind === 'rain') parts.push(v.line != null && v.line >= v.tAlt ? X.rainTop(thousands(v.line)) : X.rain);
    else if (v.kind === 'wind') parts.push(X.wind(gu));
    else if (v.kind === 'sun') {
      const prev = prevSnow(g, i);
      parts.push(X.sun((v.T.sun ?? 0) >= 8, prev >= 5 ? num(prev, 0) : null));
    } else if (v.kind === 'fog') parts.push(X.fog);
    else if (v.kind === 'cloud') parts.push(v.light ? X.cloudLight : X.cloud);
    else parts.push(`${KIND_TEXT[v.kind]}.`);
    if (v.light) parts.push(v.cm >= 0.5 ? X.lightSnow : X.lightRain);
    if (v.windy && v.kind !== 'wind') parts.push(X.gusts(gu));
    parts.push(X.temps(v.T.min, v.T.max, v.B.min, v.B.max));
    return parts.join(' ');
  }

  // Tipus de neu probable d'un dia (regles senzilles a partir de la previsió; orientatiu)
  function snowType(g, i) {
    const T = g.top.days[i], B = g.base?.days?.[i] ?? T;
    if (!T) return null;
    const prev = prevSnow(g, i);
    const rainBefore = [i - 2, i - 1].some((j) => {
      const b = g.base?.days?.[j];
      return b && (b.precip ?? 0) >= 1 && (b.snow ?? 0) < (b.precip ?? 0) * 0.4;
    });
    const S = tx.st;
    if ((T.snow ?? 0) >= 5) return { ...S.nova };
    if (prev >= 10 && (T.max ?? 0) <= 0) return S.pols(de(prev), u(num(prev, 0), 'cm'));
    if (prev >= 10) return S.pesant(u(num(prev, 0), 'cm'));
    if (prev >= 3) return S.capa(u(num(prev, 0), 'cm'), (T.max ?? 0) > 2);
    if (rainBefore && (T.min ?? 0) <= -2) return { ...S.dura };
    if ((B.max ?? 0) >= 6 && (T.min ?? 0) <= 0) return { ...S.primavera };
    return { ...S.compactada };
  }

  // Hora a hora d'un dia (de les 8 a les 18 h, cada 2 hores), a partir de /api/neu/<estació>
  // Cada columna són dues hores: la neu i la pluja se sumen, la ratxa és la màxima i la visibilitat, la mínima
  function hoursOf(hourly, date, from = 8, to = 18) {
    const all = (hourly?.hours ?? []).filter((h) => h.t.startsWith(date));
    const at = (H) => all.find((h) => Number(h.t.slice(11, 13)) === H);
    const out = [];
    for (let H = from; H <= to; H += 2) {
      const a = at(H), b = at(H + 1);
      if (!a) continue;
      const both = [a, b].filter(Boolean);
      const sum = (side, k) => both.reduce((s, h) => s + (h[side]?.[k] ?? 0), 0);
      const mx = (side, k) => Math.max(...both.map((h) => h[side]?.[k] ?? -Infinity));
      const mn = (side, k) => Math.min(...both.map((h) => h[side]?.[k] ?? Infinity));
      const fin = (v) => (Number.isFinite(v) ? v : null);
      const side = (s) => (a[s] ? { temp: a[s].temp, code: a[s].code, wind: a[s].wind, snow: sum(s, 'snow'), precip: sum(s, 'precip'), gust: fin(mx(s, 'gust')), vis: fin(mn(s, 'vis')) } : null);
      out.push({ t: a.t, top: side('top'), base: side('base') });
    }
    return out;
  }

  // Quin dia es mostra hora a hora: avui o, a partir de les 17 h, demà
  function hoursDay(hourly, today, hour) {
    const days = [...new Set((hourly?.hours ?? []).map((h) => h.t.slice(0, 10)))];
    const next = days.find((d) => d > today);
    return hour >= 17 && next ? { date: next, word: tx.Dema } : { date: today, word: tx.Avui };
  }

  function hoursHTML(hourly, date) {
    const hs = hoursOf(hourly, date).filter((h) => h.top);
    if (hs.length < 3) return '';
    const icn = (h) => {
      const T = h.top;
      if ((T.vis != null && T.vis < 1000) || T.code === 45 || T.code === 48) return icon('fog', 22);
      if ((T.snow ?? 0) > 0.05) return icon('snow', 22);
      if ((T.precip ?? 0) > 0.1) return icon('rain', 22, 'is-rain');
      if (T.code != null && T.code <= 1) return icon('sun', 22, 'is-sun');
      if (T.code === 2) return icon('part', 22);
      return icon('cloud', 22);
    };
    const cell = (v, cls = '') => `<span class="nv-hh__c${cls ? ` ${cls}` : ''}" role="cell">${v}</span>`;
    const rows = [
      ['', hs.map((h) => cell(`${Number(h.t.slice(11, 13))} h`, 'is-h'))],
      [tx.hh.cel, hs.map((h) => cell(icn(h), 'is-ic'))],
      [tx.hh.neuCim, hs.map((h) => cell((h.top.snow ?? 0) >= 0.5 ? num(h.top.snow, 0) : (h.top.snow ?? 0) > 0.05 ? '&lt;1' : '—', (h.top.snow ?? 0) > 0.05 ? 'is-snow' : 'is-dim'))],
      [tx.hh.tCim, hs.map((h) => cell(`${num(h.top.temp, 0)}°`))],
      [tx.hh.tBase, hs.map((h) => cell(h.base ? `${num(h.base.temp, 0)}°` : '—'))],
      [tx.hh.ratxesCim, hs.map((h) => cell(h.top.gust == null ? '—' : String(Math.round(h.top.gust)), (h.top.gust ?? 0) >= 55 ? 'nv-hi' : ''))],
      [tx.hh.boiraCim, hs.map((h) => cell(h.top.vis != null && h.top.vis < 1000 ? `<i class="nv-fog" title="${tx.hh.boira}"></i>` : h.top.vis != null && h.top.vis < 3000 ? `<i class="nv-fog is-light" title="${tx.hh.boirina}"></i>` : '', 'is-fog'))],
    ];
    // Sense boira o sense neu en tot el dia, la fila no surt
    if (!hs.some((h) => h.top.vis != null && h.top.vis < 3000)) rows.splice(6, 1);
    if (!hs.some((h) => (h.top.snow ?? 0) > 0.05)) rows.splice(2, 1);
    const notes = [];
    const fogH = hs.filter((h) => h.top.vis != null && h.top.vis < 1000).map((h) => Number(h.t.slice(11, 13)));
    if (fogH.length) notes.push(`<p class="nv-note">${icon('fog', 18)}${tx.hh.fog(fogH.length === hs.length, fogH[0], fogH[fogH.length - 1] + 2)}</p>`);
    const windH = hs.filter((h) => (h.top.gust ?? 0) >= 60);
    if (windH.length) {
      const mx = Math.max(...windH.map((h) => h.top.gust));
      notes.push(`<p class="nv-note nv-note--wind">${icon('wind', 18)}${tx.hh.wind(Math.round(mx), windH.length === hs.length, Number(windH[0].t.slice(11, 13)), Number(windH[windH.length - 1].t.slice(11, 13)) + 2)}</p>`);
    }
    return `<div class="nv-card nv-hh"><div class="nv-hh__g" role="table" aria-label="${tx.hh.aria}" style="grid-template-columns:74px repeat(${hs.length},minmax(0,1fr))">${rows
      .map(([lab, cs]) => `<span class="nv-hh__l" role="rowheader">${lab}</span>${cs.join('')}`)
      .join('')}</div>${notes.length ? `<div class="nv-notes">${notes.join('')}</div>` : ''}</div>`;
  }

  // Hora actual (o la més propera) per a la capçalera de la fitxa
  function nowHour(hourly) {
    const hs = hourly?.hours ?? [];
    if (!hs.length) return null;
    const now = Date.now();
    let best = null, bd = Infinity;
    for (const h of hs) {
      const t = Date.parse(h.iso);
      const dd = Math.abs(t - now);
      if (dd < bd) { bd = dd; best = h; }
    }
    return bd <= 3 * 3600e3 ? best : null;
  }


  const out = { thousands, de, aLes, snowFill, snowInk, depthFill, depthInk, scaleHTML, LEVEL, pill, dayLabel, dayWord, dirFrom, icon, dayVerdict, allNotes, notaBadge, NOTA_LEGEND, groupsOf, todayIdx, snowSum, prevSnow, setMeasured, bestDayNota, mostSnow, parte, preText, openingsHTML, distKm, nearSensors, usefulSensors, noSnowText, neuSentence, parteSignat, pastSnow, mapItems, sensorItems, notaItems, pinHTML, resortFilter, profileSVG, dayLines, dayTitle, dayText, snowType, hoursOf, hoursDay, hoursHTML, nowHour };
  cache.set(tx, out);
  return out;
}

export const { thousands, de, aLes, snowFill, snowInk, depthFill, depthInk, scaleHTML, LEVEL, pill, dayLabel, dayWord, dirFrom, icon, dayVerdict, allNotes, notaBadge, NOTA_LEGEND, groupsOf, todayIdx, snowSum, prevSnow, setMeasured, bestDayNota, mostSnow, parte, preText, openingsHTML, distKm, nearSensors, usefulSensors, noSnowText, neuSentence, parteSignat, pastSnow, mapItems, sensorItems, notaItems, pinHTML, resortFilter, profileSVG, dayLines, dayTitle, dayText, snowType, hoursOf, hoursDay, hoursHTML, nowHour } = neuFor(CA);

export { wmoText };
