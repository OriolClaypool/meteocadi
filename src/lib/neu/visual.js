// Meteocadí Neu en un cop d'ull (27/12/2026, l'Oriol: "mucho más visual y fácil de entender… que se entienda muy
// rápido"). Les mateixes peces a /neu, a la fitxa de cada estació i a "El temps a <estació d'esquí>":
// - respostes: quanta neu hi ha, si nevarà i quin dia hi va millor (tres caselles)
// - setmana: els 7 dies en un sol gràfic (cel, barra de neu nova, màxima, ratxes fortes i nota)
// - tauler: totes les estacions per 7 dies, pintades per la nota o per la neu nova
// Funcionen igual al build i al navegador. Els estils són a src/styles/neu-visual.css (classe .nvv).
import { neuFor } from './neu.js';
import { notaFmt } from './nota.js';
import { isOpen, teArtificial } from './temporada.js';
import { num, dayShort } from '../format.js';

const VENT = 50; // km/h de ratxa a partir dels quals surt a la setmana
const ICONA = { snow: 'partly-cloudy-day-snow', snowtop: 'partly-cloudy-day-snow', rain: 'overcast-day-rain', sun: 'clear-day', part: 'partly-cloudy-day', cloud: 'overcast-day', fog: 'fog' };

const cache = new Map();
export function visualFor(tx) {
  if (cache.has(tx)) return cache.get(tx);
  const N = neuFor(tx);
  const V = tx.vs;
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cm = (d) => Math.max(0, Math.round(d?.snow ?? 0));
  const dia = (iso) => Number(iso.slice(8));
  const curt = (iso) => dayShort(iso, tx.lang);

  // El cel del dia: amb vent fort (dayVerdict diu "wind"), el que fa el sol, perquè les ratxes ja surten a part
  function cel(g, i) {
    const v = N.dayVerdict(g, i);
    if (!v) return '';
    const sun = v.T.sun ?? 0;
    const k = v.kind === 'wind' ? (sun >= 6 ? 'sun' : sun >= 3 ? 'part' : 'cloud') : v.kind;
    return `<img src="/imatges/icones/${ICONA[k] ?? 'cloudy'}.svg" alt="${esc(tx.kindText[k] ?? '')}" width="34" height="34" decoding="async">`;
  }

  // Gruix en xifres: el del sensor, tal qual; l'estimat, de 5 en 5
  const gruix = (depth) => (depth == null ? null : depth.src === 'sensor' ? Math.round(depth.cm) : Math.round(depth.cm / 5) * 5);

  const casella = (k, v, s, extra = '', cls = '') => `<div class="nvv-r${cls}"><dt>${k}</dt><dd><b>${v}</b><span>${s}</span></dd>${extra}</div>`;
  const badge = (n) => `<i class="nvv-n nvv-n--${n.level}">${notaFmt(n.v)}</i>`;
  const cmHTML = (v) => `${v}<small> cm</small>`;

  // Estaca de neu: el gruix sobre una escala de 0 a 2 m
  function estaca(v) {
    const p = Math.max(v >= 3 ? 4 : 0, Math.min(100, v / 2));
    return `<span class="nvv-stake" aria-hidden="true"><i style="height:${p}%"></i></span>`;
  }

  // Quin dia nevarà més dels 3 pròxims, o el primer dels 7 que neva
  function neva(g, i0) {
    const ds = g.top.days.slice(i0, i0 + 7);
    const tot = ds.slice(0, 3).reduce((a, d) => a + Math.max(0, d.snow ?? 0), 0);
    if (Math.round(tot) >= 1) {
      const k = ds.slice(0, 3).reduce((b, d, j) => ((d.snow ?? 0) > (ds[b].snow ?? 0) ? j : b), 0);
      return { cm: Math.round(tot), k, dw: N.dayWord(ds[k].date, k) };
    }
    const k = ds.findIndex((d) => (d.snow ?? 0) >= 1);
    return { cm: 0, k, dw: k >= 0 ? N.dayWord(ds[k].date, k) : null };
  }

  // Les tres respostes d'una estació
  function respostesHTML(g, { today, depth = null, notes = null, season = true, millor = true }) {
    if (!g) return '';
    const i0 = N.todayIdx(g.top.days, today);
    const out = [];
    const v = gruix(depth);
    if (v != null) out.push(v < 3 ? (teArtificial(g.resort.slug, today) ? casella(V.hiHa, V.art, V.artS, '', ' is-txt') : casella(V.hiHa, V.gens, V.menor, '', ' is-txt')) : casella(V.hiHa, cmHTML(v), V.estimat, estaca(v), ' has-stake'));
    const s = neva(g, i0);
    out.push(s.cm ? casella(V.caura, cmHTML(s.cm), V.en3(s.dw)) : casella(V.caura, V.noFins, s.dw ? V.fins(s.dw) : V.no7, '', ' is-txt'));
    const ns = (notes ?? []).map((n, k) => ({ n, k })).filter((x) => x.n?.v != null);
    if (!millor) return `<dl class="nvv-rs">${out.join('')}</dl>`;
    if (ns.length) {
      const b = ns.reduce((a, x) => (x.n.v > a.n.v ? x : a));
      out.push(b.n.level >= 3
        ? casella(V.millor, N.dayLabel(b.n.date, b.k), b.n.label.toLowerCase(), `<span class="nvv-r__n">${badge(b.n)}</span>`, ' is-txt')
        : casella(V.millor, V.capDia, V.capDiaS, '', ' is-txt'));
    } else if (!season || !isOpen(g.resort, today)) out.push(casella(V.millor, V.fora, g.resort.obre && g.resort.obre > today ? esc(tx.obreCurt(tx.elDia(g.resort.obre))) : '', '', ' is-txt'));
    return `<dl class="nvv-rs">${out.join('')}</dl>`;
  }

  // Les tres respostes de totes les estacions (/neu): on anar, on nevarà més i el millor dia
  function resumHTML(groups, { today, notes = null, k = 0, type = 'totes' }) {
    if (!groups?.length) return '';
    const out = [];
    const link = (r) => `<a href="${tx.base}${r.slug}">${esc(r.short ?? r.name)}</a>`;
    const f = N.resortFilter('totes', type);
    if (notes) {
      const top = groups.filter((g) => f(g.resort)).map((g) => ({ g, n: notes[g.resort.slug]?.[k] })).filter((x) => x.n?.v != null).sort((a, b) => b.n.v - a.n.v || (b.n.cm ?? 0) - (a.n.cm ?? 0))[0];
      if (top) out.push(casella(k ? V.onDema : V.onAvui, link(top.g.resort), top.n.label.toLowerCase(), `<span class="nvv-r__n">${badge(top.n)}</span>`, ' is-txt'));
    }
    const m = N.mostSnow(groups.filter((g) => f(g.resort)), today, 3);
    if (m?.top && Math.round(m.top.cm) >= 1) out.push(casella(V.onMes, link(m.top.g.resort), V.d3, `<span class="nvv-r__n"><i class="nvv-n" style="background:${N.snowFill(m.top.cm)};color:${N.snowInk(m.top.cm)}">${Math.round(m.top.cm)} cm</i></span>`, ' is-txt'));
    else if (m) out.push(casella(V.caura, V.noFins, V.d3, '', ' is-txt'));
    const b = notes ? N.bestDayNota(groups, notes, today, f) : null;
    if (b) out.push(casella(V.onMillor, N.dayLabel(b.date, b.k), link(b.g.resort), `<span class="nvv-r__n">${badge(b.n)}</span>`, ' is-txt'));
    return `<dl class="nvv-rs">${out.join('')}</dl>`;
  }

  // La setmana d'una estació: una columna per dia. sel: el dia triat (null: només per mirar, sense botons)
  function setmanaHTML(g, { today, sel = null, season = true, notes = null, peu = true }) {
    if (!g) return '';
    const i0 = N.todayIdx(g.top.days, today);
    const ds = g.top.days.slice(i0, i0 + 7);
    const max = Math.max(20, ...ds.map((d) => d.snow ?? 0));
    const vent = ds.some((d) => (d.gust ?? 0) >= VENT);
    let hasNota = false;
    const cols = ds.map((d, k) => {
      const c = cm(d);
      const n = season ? notes?.[k] : null;
      const shut = season && (n?.closed || !isOpen(g.resort, d.date));
      if (n?.v != null) hasNota = true;
      const kind = N.dayVerdict(g, i0 + k)?.kind;
      const wet = kind === 'rain' || kind === 'snowtop';
      const aria = [N.dayLabel(d.date, k), kind ? tx.kindText[kind].toLowerCase() : '', tx.dayCm('', c).trim(), `${num(d.max, 0)} °C`, (d.gust ?? 0) >= VENT ? `${Math.round(d.gust)} km/h` : '', n?.v != null ? V.nota(notaFmt(n.v)) : shut ? tx.tancada.toLowerCase() : ''].filter(Boolean).join(', ');
      const inner = `<span class="nvv-w__d"><b>${k === 0 ? tx.Avui : curt(d.date)}</b>${dia(d.date)}</span>${cel(g, i0 + k)}`
        + `<span class="nvv-w__bar">${c >= 1 ? `<em>${c}<small> cm</small></em><i style="height:${Math.max(5, Math.round((c / max) * 52))}px;background:${N.snowFill(c)}"></i>` : `<i class="is-zero${wet ? ' is-wet' : ''}"></i>`}</span>`
        + `<span class="nvv-w__t">${num(d.max, 0)}°</span>`
        + (vent ? `<span class="nvv-w__g${(d.gust ?? 0) >= 70 ? ' is-hi' : ''}">${(d.gust ?? 0) >= VENT ? `${N.icon('wind', 12)}${Math.round(d.gust)}` : ''}</span>` : '')
        + (n?.v != null ? `<span class="nvv-n nvv-n--${n.level}">${notaFmt(n.v)}</span>` : shut ? `<span class="nvv-n nvv-n--x">–</span>` : '');
      return sel == null
        ? `<li class="nvv-w__c" aria-label="${esc(aria)}">${inner}</li>`
        : `<li><button type="button" class="nvv-w__c${k === sel ? ' is-sel' : ''}" data-k="${k}" aria-pressed="${k === sel}" aria-label="${esc(aria)}">${inner}</button></li>`;
    });
    return `<ol class="nvv-w">${cols.join('')}</ol>${peu ? `<p class="nvv-peu">${hasNota ? V.peuSet : V.peuSetNo}</p>` : ''}`;
  }

  // El dia triat a la fitxa: el títol, una frase del perquè i cinc dades amb la icona
  function diaHTML(g, { today, k = 0, notes = null, season = true }) {
    const i = N.todayIdx(g.top.days, today) + k;
    const T = g.top.days[i];
    if (!T) return '';
    const B = g.base?.days?.[i] ?? T;
    const n = season ? notes?.[k] : null;
    const { line } = N.dayLines(g, i);
    const t = (d) => `${num(d.min, 0)} / ${num(d.max, 0)}°`;
    const st = season && isOpen(g.resort, T.date) && (n?.cm ?? 0) >= 15 ? N.snowType(g, i) : null;
    const fet = [
      [V.cim, t(T)], [V.baseL, t(B)],
      [V.vent, T.gust != null ? `${Math.round(T.gust)} km/h` : null, (T.gust ?? 0) >= 60],
      [V.cota, line != null ? `${N.thousands(line)} m` : null],
      [V.neuT, st?.t ?? null],
    ].filter(([, v]) => v != null);
    return `<div class="nvv-dia"><div class="nvv-dia__h"><div><p class="nvv-dia__k">${esc(tx.verd.eb(k, T.date))}</p><h2 class="nvv-dia__t">${esc(N.dayTitle(g, i))}</h2></div>${n?.v != null ? N.notaBadge(n, { big: true }) : ''}</div>`
      + (n?.why ? `<p class="nvv-dia__w">${esc(n.why)}</p>` : '')
      + `<dl class="nvv-dia__f">${fet.map(([a, b, hi]) => `<div${hi ? ' class="is-hi"' : ''}><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl></div>`;
  }

  // El tauler: una fila per estació i una columna per dia. mode 'nota' (en temporada) o 'neu' (neu nova)
  // depths: { slug: depthToday } · k: el dia que ordena la llista
  function taulerHTML(groups, { today, mode = 'nota', k = 0, zone = 'totes', type = 'totes', notes = null, depths = {} }) {
    if (!groups?.length) return '';
    if (mode === 'nota' && !notes) mode = 'neu';
    const i0 = N.todayIdx(groups[0].top.days, today);
    const ds = groups[0].top.days.slice(i0, i0 + 7);
    const f = N.resortFilter(zone, type);
    const rows = groups.filter((g) => f(g.resort)).map((g) => ({ g, ns: notes?.[g.resort.slug] ?? [], v: gruix(depths[g.resort.slug]), sn: g.top.days.slice(i0, i0 + 7) }));
    if (!rows.length) return `<p class="nvv-none">${tx.noZone}</p>`;
    const sum = (r) => r.sn.reduce((a, d) => a + (d.snow ?? 0), 0);
    rows.sort((a, b) => (mode === 'nota' ? (b.ns[k]?.v ?? -1) - (a.ns[k]?.v ?? -1) : cm(b.sn[k]) - cm(a.sn[k]) || sum(b) - sum(a)) || (b.v ?? 0) - (a.v ?? 0) || a.g.resort.name.localeCompare(b.g.resort.name, 'ca'));
    const wk = (iso) => [0, 6].includes(new Date(`${iso}T12:00:00Z`).getUTCDay());
    const head = ds.map((d, j) => `<th scope="col" class="${j === k ? 'is-sel' : ''}${wk(d.date) ? ' is-wk' : ''}"><button type="button" data-k="${j}" aria-pressed="${j === k}" aria-label="${esc(V.ordena(N.dayWord(d.date, j)))}"><b>${j === 0 ? tx.Avui : curt(d.date)}</b>${dia(d.date)}</button></th>`).join('');
    const nom = (g, v) => `<a href="${tx.base}${g.resort.slug}">${esc(g.resort.short ?? g.resort.name)}${v != null ? `<small>${v < 3 ? (teArtificial(g.resort.slug, today) ? V.artC : V.gens) : V.terra(v)}</small>` : ''}</a>`;
    const body = rows.map(({ g, ns, v, sn }) => {
      // Tancada tota la setmana: una sola casella amb el perquè
      if (mode === 'nota' && ns.length && ns.every((n) => n.closed)) return `<tr><th scope="row">${nom(g, v)}</th><td colspan="7"><span class="nvv-c nvv-n--x is-shut">${esc(ns[0].short ?? tx.tancada)}</span></td></tr>`;
      const cells = sn.map((d, j) => {
        let inner;
        if (mode === 'nota') {
          const n = ns[j];
          inner = n?.v != null ? `<span class="nvv-c nvv-n--${n.level}" title="${esc(n.why)}">${notaFmt(n.v)}</span>` : `<span class="nvv-c nvv-n--x" title="${tx.tancada}">–</span>`;
        } else {
          const c = cm(d);
          inner = c >= 1 ? `<span class="nvv-c" style="background:${N.snowFill(c)};color:${N.snowInk(c)}">${c}</span>` : '<span class="nvv-c is-zero">0</span>';
        }
        return `<td class="${j === k ? 'is-sel' : ''}">${inner}</td>`;
      }).join('');
      return `<tr><th scope="row">${nom(g, v)}</th>${cells}</tr>`;
    }).join('');
    return `<table class="nvv-t"><caption>${V.tauler}</caption><thead><tr><th scope="col"><span>${V.est}</span></th>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }

  // Els sensors de neu a prop, en barres sobre la mateixa escala
  function sensorsBarres(sensors) {
    if (!sensors?.length) return '';
    const max = Math.max(100, ...sensors.map((s) => s.now));
    return `<ul class="nvv-s">${sensors.map((s) => `<li><p><b>${esc(s.name)}</b> <span>${tx.sen.meta(s.alt, Math.round(s.km))}</span></p><div><i style="width:${Math.max(1, Math.round((s.now / max) * 62))}%;background:${N.depthFill(s.now) ?? '#dce3ec'}"></i><b>${s.now}<small> cm</small></b>${(s.d24 ?? 0) >= 1 ? `<span>+${tx.sen.d24(s.d24)}</span>` : ''}</div></li>`).join('')}</ul>`;
  }

  const out = { respostesHTML, resumHTML, setmanaHTML, diaHTML, taulerHTML, sensorsBarres, gruix };
  cache.set(tx, out);
  return out;
}
