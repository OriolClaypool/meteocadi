// Imatge del mapa de Catalunya per a xarxes socials (publicació 4:5, història 9:16 o horitzontal 16:9 per a X i webs),
// dibuixada en canvas.
// Només es veu Catalunya (la resta queda en blanc), amb la capa de color, les etiquetes de les estacions com al web,
// la llegenda, els crèdits de les dades i meteocadi.cat al peu. Mateix sistema visual que les imatges de /estudi.
// Dues versions: la completa (data, títol gran de dues línies, llegenda amb títol, crèdits i notes) i la neta
// (o.net: una sola línia de títol petita amb icona i hora, el mapa més gran, la llegenda dins del mapa i, al radar,
// cap llegenda; crèdits en petit). Oriol, 19/10/2026: "que no haya tanto texto", "el título ocupa mucho".
import CONTORN from '../lib/catalunya-contorn.json';
import { dayName, dayMonth, todayMadrid, hourMadrid } from '../lib/format.js';
import { drawIcon } from './icones.js';

const F = { head: "'Schibsted Grotesk Variable'", ui: "'Geist Variable'", mono: "'Geist Variable'" };
const C = { bg: '#eef3f8', land: '#ffffff', ink: '#10233b', ink2: '#44556b', mut: '#56667a', blue: '#22477a', line: '#dfe6ee' };
const STRIP = ['#22477a', '#47a838', '#be282c', '#fbbd28'];
const X0 = 64;
const X1 = 1016;

// map: caixa on s'encaixa Catalunya [x0, y0, x1, y1]; lines: màxim de línies del títol (3 si no es diu); slack: el
// que pot baixar el mapa si el títol fa més línies (la resta, el mapa es fa més petit)
const FORMATS = {
  post: { W: 1080, H: 1350, top: 58, size: 62, eyebrow: 22, map: [40, 246, 1040, 1196], credits: 1232, foot: 1300, pill: 21, dot: 6.5, sw: 44 },
  story: { W: 1080, H: 1920, top: 180, size: 92, eyebrow: 24, map: [28, 440, 1052, 1466], slack: 110, credits: 1516, foot: 1718, pill: 23, dot: 7, sw: 48 },
  // Horitzontal: text i llegenda a l'esquerra, mapa a la dreta
  wide: { W: 1600, H: 900, top: 76, size: 70, eyebrow: 20, map: [650, 26, 1574, 866], x1: 596, lines: 4, legendAt: [64, 372], credits: 700, foot: 836, pill: 20, dot: 6.5, sw: 50 },
};

const NOTES = {
  dem: "El color és una estimació entre estacions que té en compte l'altitud del terreny.",
  neu: "El color és una estimació a partir d'una vintena de sensors de neu i de l'altitud del terreny.",
  wind: "El color és una estimació entre estacions i només orientativa: el vent canvia molt d'un lloc a l'altre.",
  plain: 'El color és una estimació entre estacions.',
  radar: "El color és una estimació entre estacions ajustada amb el radar (OPERA d'EUMETNET, CC BY 4.0).",
  // Última hora (només a l'estudi): el radar del Meteocat
  'radar-meteocat': 'El color és una estimació entre estacions ajustada amb el radar del Servei Meteorològic de Catalunya.',
};

// Versió neta: head = [x, y] de la línia del títol; hs = mida del títol; x1 = amplada de la columna de text (horitzontal)
// alignY: on queda Catalunya dins la caixa quan hi sobra alçada (0 a dalt, 0,5 al mig)
const NET = {
  post: { W: 1080, H: 1350, x0: 56, head: 90, hs: 40, map: [28, 132, 1052, 1226], alignY: 0.2, credits: 1262, foot: 1306, pill: 21, dot: 6.5, sw: 40 },
  story: { W: 1080, H: 1920, x0: 64, head: 290, hs: 50, map: [24, 370, 1056, 1590], alignY: 0.3, credits: 1640, foot: 1692, pill: 23, dot: 7, sw: 44 },
  wide: { W: 1600, H: 900, x0: 64, head: 100, hs: 48, map: [600, 28, 1576, 872], x1: 548, credits: 772, foot: 836, pill: 20, dot: 6.5, sw: 40 },
};

const HAS_LS = typeof CanvasRenderingContext2D !== 'undefined' && 'letterSpacing' in CanvasRenderingContext2D.prototype;
const tracking = (ctx, px) => { if (HAS_LS) ctx.letterSpacing = `${px}px`; };
const font = (ctx, fam, size, weight = 400) => { ctx.font = `${weight} ${size}px ${F[fam]}`; };

function spaced(ctx, text, x, y, sp) {
  ctx.textAlign = 'left';
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + sp;
  }
}

function fitFont(ctx, fam, size, weight, text, maxW, min = size * 0.6) {
  let s = size;
  font(ctx, fam, s, weight);
  while (ctx.measureText(text).width > maxW && s > min) {
    s -= 2;
    font(ctx, fam, s, weight);
  }
  return s;
}

function wrapText(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const w of text.split(' ')) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > width && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

// Amplada de la data de dalt (majúscules espaiades, com spaced()) a la mida s
function spacedWidth(ctx, text, s) {
  font(ctx, 'mono', s);
  let w = 0;
  for (const ch of text) w += ctx.measureText(ch).width + s * 0.14;
  return w - s * 0.14;
}

// La data de dalt: en una línia, una mica més petita si cal; si encara no hi cap, en dues (pel punt volat que les
// deixa més iguals)
function eyebrowLayout(ctx, text, maxW, size) {
  for (let s = size; s >= size * 0.85; s--) if (spacedWidth(ctx, text, s) <= maxW) return { lines: [text], s };
  const parts = text.split(' · ');
  if (parts.length < 2) return { lines: [text], s: Math.floor((size * maxW) / spacedWidth(ctx, text, size)) };
  let best = null;
  for (let k = 1; k < parts.length; k++) {
    const lines = [parts.slice(0, k).join(' · '), parts.slice(k).join(' · ')];
    const w = Math.max(...lines.map((l) => spacedWidth(ctx, l, size)));
    if (!best || w < best.w) best = { lines, w };
  }
  return { lines: best.lines, s: Math.max(Math.round(size * 0.7), Math.min(size, Math.floor((size * maxW) / best.w))) };
}

// El títol, en parts: la primera (què) en tinta i la resta (quan, on) en color. Cada part va en una línia o, si és
// llarga, partida en dues; les de color es poden ajuntar en una sola línia. Si les parts hi caben senceres a una mida
// raonable, no se'n parteix cap. De les maneres possibles, la que fa menys línies sense que la lletra quedi gaire més
// petita que amb la millor. Partir una part per dins compta com a pitjor: poc davant d'una preposició ("del 28
// d'octubre / al 3 de novembre"), molt si la línia acaba en preposició o article ("al 3 de / novembre") o en un
// número ("al 3 / de novembre"), i entremig a qualsevol altre lloc ("de les darreres / 24 hores").
// Torna { s: mida, lines: [{ t, ink }] }
const LINKS = new Set(['a', 'al', 'als', 'de', 'del', 'dels', 'en', 'fins', 'i', 'o', 'per', 'segons', 'les', 'la', 'el', 'els']);
const cutCost = (prev, next) => {
  const w = (x) => x.toLocaleLowerCase('ca');
  if (LINKS.has(w(prev)) || /^\d+$/.test(prev)) return 0.7;
  return LINKS.has(w(next)) || /^(d|l)['’]/i.test(next) ? 0.93 : 0.82;
};
function titleLayout(ctx, parts, maxW, size, maxLines) {
  tracking(ctx, -0.035 * size);
  font(ctx, 'head', size, 800);
  const widths = new Map();
  const wOf = (t) => {
    if (!widths.has(t)) widths.set(t, ctx.measureText(t).width);
    return widths.get(t);
  };
  tracking(ctx, 0);
  const splits = (t) => {
    const w = t.split(' ');
    const out = [{ lines: [t], cost: 1 }];
    for (let k = 1; k < w.length; k++) out.push({ lines: [w.slice(0, k).join(' '), w.slice(k).join(' ')], cost: cutCost(w[k - 1], w[k]) });
    return out;
  };
  const [head = '', ...rest] = parts;
  // Les maneres d'agrupar les parts de color, sempre en ordre: [a b] o [a] [b]...
  const groupings = [];
  for (let m = 0; m < 1 << Math.max(0, rest.length - 1); m++) {
    const gs = rest.length ? [[rest[0]]] : [];
    for (let i = 1; i < rest.length; i++) (m & (1 << (i - 1)) ? gs.push([rest[i]]) : gs[gs.length - 1].push(rest[i]));
    groupings.push(gs.map((g) => g.join(' ')));
  }
  const options = [];
  for (const h of splits(head))
    for (const gs of groupings) {
      let combos = [{ lines: [], cost: 1 }];
      for (const g of gs) combos = combos.flatMap((c) => splits(g).map((sp) => ({ lines: [...c.lines, ...sp.lines], cost: c.cost * sp.cost })));
      for (const c of combos) {
        const lines = [...h.lines.map((t) => ({ t, ink: true })), ...c.lines.map((t) => ({ t, ink: false }))];
        if (lines.length > maxLines && options.length) continue;
        const s = Math.min(size, Math.floor((size * maxW) / Math.max(...lines.map((l) => wOf(l.t)))));
        options.push({ lines, s, score: s * h.cost * c.cost });
      }
    }
  const pick = (list) => {
    const best = Math.max(...list.map((x) => x.score));
    return list.filter((x) => x.score >= 0.85 * best).sort((a, b) => a.lines.length - b.lines.length || b.score - a.score)[0];
  };
  // Si les parts hi caben senceres a una mida raonable, no se'n parteix cap (com sempre)
  const whole = options.filter((x) => x.score === x.s);
  const w = whole.length ? pick(whole) : null;
  return w && w.s >= 0.65 * size ? w : pick(options);
}

// ctx pot ser el context del canvas o un Path2D (per retallar)
function roundRect(ctx, x, y, w, h, r) {
  if (ctx.beginPath) ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Llegenda de les variables per classes (o.legend.bands: la pluja): una sola barra, sense separacions, i cada número a la
// vora on comença el seu color (el color de "20" va de 20 mm fins al número següent)
function bandsBar(ctx, steps, x0, y, sw, h, ty, size) {
  ctx.save();
  roundRect(ctx, x0, y, sw * steps.length, h, 4);
  ctx.clip();
  steps.forEach((st, i) => { ctx.fillStyle = st.color; ctx.fillRect(x0 + i * sw, y, sw + 1, h); });
  ctx.restore();
  font(ctx, 'mono', size);
  ctx.fillStyle = C.ink2;
  ctx.textAlign = 'center';
  steps.forEach((st, i) => ctx.fillText(st.label, x0 + i * sw, ty));
}

async function loadFonts(f) {
  const s = 'AaÀàÈèÉéÍíÏïÒòÓóÚúÜüÇç·°−0123456789';
  try {
    await Promise.all([
      document.fonts.load(`800 ${f.size}px ${F.head}`, s),
      document.fonts.load(`800 36px ${F.head}`, s),
      document.fonts.load(`700 ${f.pill}px ${F.ui}`, s),
      document.fonts.load(`400 17px ${F.ui}`, s),
      document.fonts.load(`400 ${f.eyebrow}px ${F.mono}`, s),
    ]);
  } catch {}
}

// Rectangle que ocupa Catalunya
const CAT = (() => {
  let lng0 = 180, lng1 = -180, lat0 = 90, lat1 = -90;
  for (const poly of CONTORN.coordinates)
    for (const [x, y] of poly[0]) {
      lng0 = Math.min(lng0, x); lng1 = Math.max(lng1, x);
      lat0 = Math.min(lat0, y); lat1 = Math.max(lat1, y);
    }
  return { lng0, lng1, lat0, lat1 };
})();

// La zona de la imatge quan al web s'hi ha fet zoom (null: tot Catalunya). Tot el que es veu a la pantalla ha de sortir
// sencer (Oriol, 29/12/2026: "la Val d'Aran queda tallada"; abans la zona omplia la imatge i se'n retallaven les vores):
// - Si només s'ha mogut o ampliat una mica (encara hi ha el 80 % de l'amplada i de l'alçada), surt tot Catalunya.
// - Amb més zoom, la zona s'eixampla perquè les comarques que hi tenen el centre no quedin tallades.
// sea: quant es pot sortir de Catalunya, en graus (el radar també interessa al mar)
function zoomedView(v, comarques = null, sea = 0) {
  if (!v) return null;
  const w = { lng0: Math.max(v.lng0, CAT.lng0 - sea), lng1: Math.min(v.lng1, CAT.lng1 + sea), lat0: Math.max(v.lat0, CAT.lat0 - sea), lat1: Math.min(v.lat1, CAT.lat1 + sea) };
  if (w.lng0 >= w.lng1 || w.lat0 >= w.lat1) return null;
  const whole = () => {
    const x = Math.min(w.lng1, CAT.lng1) - Math.max(w.lng0, CAT.lng0), y = Math.min(w.lat1, CAT.lat1) - Math.max(w.lat0, CAT.lat0);
    return x >= 0.8 * (CAT.lng1 - CAT.lng0) && y >= 0.8 * (CAT.lat1 - CAT.lat0);
  };
  if (whole()) return null;
  const s = { ...w };
  for (const ft of comarques?.features || []) {
    const g = ft.geometry;
    let a = 180, b = -180, c = 90, d = -90;
    for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
      for (const [x, y] of poly[0]) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y); }
    const x = (a + b) / 2, y = (c + d) / 2;
    if (x < s.lng0 || x > s.lng1 || y < s.lat0 || y > s.lat1) continue;
    const m = 0.02;
    w.lng0 = Math.min(w.lng0, a - m); w.lng1 = Math.max(w.lng1, b + m);
    w.lat0 = Math.min(w.lat0, c - m); w.lat1 = Math.max(w.lat1, d + m);
  }
  return whole() ? null : w;
}

// Projecció Web Mercator d'una zona (per defecte, tot Catalunya) dins la caixa, centrada i sense deformar.
// La zona sempre hi cap sencera; si les proporcions no coincideixen, al voltant se'n veu una mica més.
function projector(box, bb = CAT, alignY = 0.5) {
  const { lng0, lng1, lat0, lat1 } = bb;
  const my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const [bx0, by0, bx1, by1] = box;
  const wx = ((lng1 - lng0) * Math.PI) / 180, wy = my(lat1) - my(lat0);
  const s = Math.min((bx1 - bx0) / wx, (by1 - by0) / wy);
  const ox = bx0 + (bx1 - bx0 - wx * s) / 2, oy = by0 + (by1 - by0 - wy * s) * alignY;
  const top = my(lat1);
  const p = (lng, lat) => [ox + (((lng - lng0) * Math.PI) / 180) * s, oy + (top - my(lat)) * s];
  // De píxel a [lng, lat] (per mostrejar el vent en una graella de la imatge)
  const inv = (x, y) => [lng0 + (((x - ox) / s) * 180) / Math.PI, ((2 * Math.atan(Math.exp(top - (y - oy) / s)) - Math.PI / 2) * 180) / Math.PI];
  return { p, inv, right: ox + wx * s, bottom: oy + wy * s };
}

function ringsPath(p, polys) {
  const path = new Path2D();
  for (const poly of polys)
    for (const ring of poly) {
      ring.forEach(([x, y], i) => {
        const [px, py] = p(x, y);
        i ? path.lineTo(px, py) : path.moveTo(px, py);
      });
      path.closePath();
    }
  return path;
}

// El mapa: Catalunya (o la zona del zoom), la capa de color o el radar, les comarques, el contorn, el vent i les
// etiquetes de les estacions. win: la caixa on es dibuixa; windowed: dins una finestra arrodonida (el radar o amb zoom)
function drawBody(ctx, o, f, win, windowed, view) {
  const { p, inv, right, bottom } = projector(win, view || CAT, windowed ? 0.5 : f.alignY ?? 0.5);
  const land = ringsPath(p, CONTORN.coordinates);
  const frame = new Path2D();
  if (windowed) {
    roundRect(frame, win[0], win[1], win[2] - win[0], win[3] - win[1], 22);
    ctx.save();
    ctx.fillStyle = '#e4eaf1';
    ctx.fill(frame);
    ctx.clip(frame);
  }
  ctx.save();
  ctx.shadowColor = 'rgba(16, 35, 59, 0.16)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = C.land;
  ctx.fill(land, 'evenodd');
  ctx.restore();

  // Radar (o una altra capa en píxels): per sobre de la terra i del mar, dins la finestra; píxels nítids si s'amplia
  if (o.raster) {
    const b = o.raster.bounds;
    const [ax, ay] = p(b.lng0, b.lat1);
    const [cx, cy] = p(b.lng1, b.lat0);
    ctx.save();
    ctx.globalAlpha = o.raster.alpha ?? 1;
    ctx.imageSmoothingEnabled = !o.raster.crisp;
    ctx.drawImage(o.raster.canvas, ax, ay, cx - ax, cy - ay);
    ctx.restore();
  }

  if (o.field) {
    const b = o.field.bounds;
    const [ax, ay] = p(b.lng0, b.lat1);
    const [cx, cy] = p(b.lng1, b.lat0);
    ctx.save();
    ctx.clip(land, 'evenodd');
    ctx.globalAlpha = o.field.alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(o.field.canvas, ax, ay, cx - ax, cy - ay);
    ctx.restore();
  }

  if (o.comarques?.features) {
    ctx.save();
    ctx.clip(land, 'evenodd');
    ctx.strokeStyle = 'rgba(16, 35, 59, 0.3)';
    ctx.lineWidth = 1.2;
    ctx.lineJoin = 'round';
    for (const ft of o.comarques.features) ctx.stroke(ringsPath(p, ft.geometry.coordinates));
    ctx.restore();
  }
  ctx.strokeStyle = C.ink;
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'round';
  ctx.stroke(land);
  ctx.globalAlpha = 1;
  // Vent: línies de convergència, fletxes del model en una graella i fletxes mesurades a les estacions
  if (o.conv || o.arrows || o.windObs) {
    ctx.save();
    if (!windowed) { ctx.beginPath(); ctx.rect(win[0], win[1], win[2] - win[0], win[3] - win[1]); ctx.clip(); }
    if (o.conv) {
      ctx.setLineDash([12, 8]);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const ln of o.conv)
        for (const [color, extra] of [['rgba(255,255,255,0.85)', 3.6], [C.ink, 0]]) {
          ctx.strokeStyle = color;
          ctx.lineWidth = ln.w * 1.5 + extra;
          ctx.beginPath();
          for (const path of ln.paths)
            path.forEach(([la, lo], n) => {
              const [x, y] = p(lo, la);
              n ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
            });
          ctx.stroke();
        }
      ctx.setLineDash([]);
    }
    if (o.arrows) {
      const S = f.arrow || 46;
      for (let y = win[1] + S / 2; y < win[3]; y += S)
        for (let x = win[0] + S / 2; x < win[2]; x += S) {
          const [lng, lat] = inv(x, y);
          const w = o.arrows.sample(lat, lng);
          if (!w) continue;
          const ms = Math.hypot(w[0], w[1]);
          if (ms < 0.3) continue;
          windArrow(ctx, x, y, w[0], -w[1], o.arrows.len(ms, S * 0.8) * 1.2, 'rgba(16,35,59,0.75)');
        }
    }
    for (const a of o.windObs || []) {
      const [x, y] = p(a.lng, a.lat);
      if (x < win[0] || x > win[2] || y < win[1] || y > win[3]) continue;
      const rad = (a.dir * Math.PI) / 180, dx = -Math.sin(rad), dy = Math.cos(rad);
      const len = Math.max(30, Math.min(56, 10 + a.ms * 3));
      windArrow(ctx, x + (dx * len) / 2, y + (dy * len) / 2, dx, dy, len, '#c2410c');
    }
    ctx.restore();
  }
  if (windowed) {
    ctx.restore();
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 2;
    ctx.stroke(frame);
  }
  // Fora de la finestra no es dibuixa cap estació
  const inBox = (x, y) => x > win[0] + 6 && x < win[2] - 6 && y > win[1] + 6 && y < win[3] - 6;

  // ---- estacions: etiqueta si hi cap, i si no un punt (mateix criteri que al web)
  font(ctx, 'ui', f.pill, 700);
  tracking(ctx, -0.01 * f.pill);
  const ph = Math.round(f.pill * 1.5);
  const pad = Math.round(f.pill * 0.48);
  const placed = [];
  const pills = [];
  const dots = [];
  for (const st of o.stations) {
    const [x, y] = p(st.lng, st.lat);
    if (!inBox(x, y)) continue;
    const w = Math.ceil(ctx.measureText(st.text).width) + 2 * pad;
    // Amb zoom, l'etiqueta ha de cabre sencera dins la finestra (si no, com a molt hi surt el punt)
    const cut = windowed && (x - w / 2 < win[0] + 4 || x + w / 2 > win[2] - 4 || y - ph / 2 < win[1] + 4 || y + ph / 2 > win[3] - 4);
    if (cut) { if (!o.hideOverlap) dots.push({ ...st, x, y }); continue; }
    const g = o.hideOverlap ? 6 : 2;
    const box = [x - w / 2 - g, y - ph / 2 - g, x + w / 2 + g, y + ph / 2 + g];
    const hit = placed.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]));
    if (hit && o.hideOverlap) continue;
    if (hit) dots.push({ ...st, x, y });
    else { placed.push(box); pills.push({ ...st, x, y, w }); }
  }
  for (const d of dots) {
    ctx.beginPath();
    ctx.arc(d.x, d.y, f.dot, 0, Math.PI * 2);
    ctx.fillStyle = d.bg;
    ctx.fill();
    ctx.lineWidth = d.mc ? 2.5 : 2;
    ctx.strokeStyle = d.mc ? C.ink : '#ffffff';
    ctx.stroke();
  }
  // Primer les menys prioritàries: les de Meteocadí queden per sobre
  for (const q of [...pills].reverse()) {
    const x0 = q.x - q.w / 2, y0 = q.y - ph / 2;
    ctx.globalAlpha = q.dim ? 0.72 : 1; // valors zero (radar), més discrets
    ctx.save();
    ctx.shadowColor = 'rgba(16, 35, 59, 0.3)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 1.5;
    roundRect(ctx, x0, y0, q.w, ph, ph / 2);
    ctx.fillStyle = q.bg;
    ctx.fill();
    ctx.restore();
    roundRect(ctx, x0, y0, q.w, ph, ph / 2);
    if (q.mc) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = C.ink;
      ctx.stroke();
    } else if (o.field || o.raster) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.stroke();
    }
    ctx.fillStyle = q.fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(q.text, q.x, q.y + 1);
  }
  ctx.globalAlpha = 1;
  tracking(ctx, 0);
  return { right, bottom };
}

// o: { format, title: [què, quan i on...] (en parts: vegeu titleLayout), accent, today, when: Date, stations: [{ lat, lng, mc, text, bg, fg }] (per prioritat),
//      hideOverlap (les que no hi caben no surten, en lloc de sortir com a punt),
//      comarques (GeoJSON), field: { canvas, bounds, alpha, note } | null, legend: { title, bands (per classes: una sola barra), steps: [{ color, label }] },
//      view: { lat0, lat1, lng0, lng1 } (la zona que es veu al web; si s'hi ha fet zoom, la imatge mostra aquesta zona) }
export async function renderMapImage(o) {
  if (o.net) return renderNet(o);
  const f = FORMATS[o.format] || FORMATS.post;
  await loadFonts(f);
  const cv = document.createElement('canvas');
  cv.width = f.W;
  cv.height = f.H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, f.W, f.H);

  // ---- capçalera: data i hora, i el títol (la primera part en tinta i la resta en color), repartit en les línies que
  // calguin perquè no es talli (Oriol, 25/11/2026: el de les darreres 24 hores sortia tallat a la història)
  const day = todayMadrid(o.when);
  const hour = hourMadrid(o.when);
  // o.eyebrow: capçalera pròpia (darreres 24 hores, un dia anterior)
  const eyebrow = o.eyebrow || `${dayName(day)} ${dayMonth(day)} · ${o.today ? 'fins a les' : 'a les'} ${hour}`.toLocaleUpperCase('ca');
  const TX1 = f.x1 ?? X1;
  const eb = eyebrowLayout(ctx, eyebrow, TX1 - X0, f.eyebrow);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  font(ctx, 'mono', eb.s);
  ctx.fillStyle = C.blue;
  eb.lines.forEach((l, i) => spaced(ctx, l, X0, f.top + 15 + i * eb.s * 1.5, eb.s * 0.14));
  const ebY = f.top + 15 + (eb.lines.length - 1) * eb.s * 1.5;
  const tl = titleLayout(ctx, (o.title || []).filter(Boolean), TX1 - X0, f.size, f.lines ?? 3);
  tracking(ctx, -0.035 * tl.s);
  font(ctx, 'head', tl.s, 800);
  // La mateixa separació entre la data i el dalt de les lletres del títol, sigui quina sigui la mida
  const y1 = ebY + 0.45 * f.size + 0.36 * tl.s;
  tl.lines.forEach((l, i) => {
    ctx.fillStyle = l.ink ? C.ink : o.accent || C.blue;
    ctx.fillText(l.t, X0, y1 + i * 0.98 * tl.s);
  });
  tracking(ctx, 0);
  // Quant ha crescut la capçalera respecte de la de sempre (una línia de data i dues de títol a la mida completa).
  // Si ha crescut, el mapa baixa (a la història, aprofitant l'espai lliure de sota) o es fa una mica més petit; a
  // l'horitzontal, la llegenda baixa
  const grow = Math.max(0, Math.round(y1 + (tl.lines.length - 1) * 0.98 * tl.s + 0.5 * tl.s - (f.top + 15 + 0.81 * f.size + 1.48 * f.size)));
  const shift = f.legendAt ? 0 : Math.min(grow, f.slack ?? 0);
  const box = f.legendAt ? f.map : [f.map[0], f.map[1] + grow, f.map[2], f.map[3] + shift];
  const legendAt = f.legendAt && [f.legendAt[0], f.legendAt[1] + grow];
  const creditsY = f.credits + shift;

  // ---- Catalunya (o la zona on s'ha fet zoom al web: llavors el mapa és una finestra retallada i la llegenda va a sota)
  // windowed: el mapa sempre dins una finestra amb la llegenda a sota (imatges del radar)
  const view = zoomedView(o.view, o.comarques, o.raster ? 0.4 : 0);
  const windowed = !!view || !!o.windowed;
  const LG_H = 116;
  const win = windowed && !f.legendAt ? [box[0], box[1], box[2], box[3] - LG_H - 28] : box;
  const { right, bottom } = drawBody(ctx, o, f, win, windowed, view);

  // ---- llegenda, al mar (cantonada de baix a la dreta de Catalunya), o sota la finestra
  const bar = o.legend.bar; // { colors, ticks: [text] }: barra contínua (radar)
  const steps = o.legend.steps || [];
  const gap = 5, lp = 20;
  const bands = !!o.legend.bands && steps.length > 1;
  const bsw = bands ? Math.min(f.sw, Math.floor(560 / steps.length)) : 0;
  const bw = bar ? Math.min(560, (f.x1 ?? X1) - X0) : bands ? steps.length * bsw + 2 * lp : steps.length * f.sw + (steps.length - 1) * gap + 2 * lp;
  const bh = 116;
  const [bx, by] = legendAt ?? (windowed ? [X0, win[3] + 28] : [Math.round(right - bw), Math.round(bottom - bh)]);
  ctx.save();
  ctx.shadowColor = 'rgba(16, 35, 59, 0.12)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 4;
  roundRect(ctx, bx, by, bw, bh, 14);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
  roundRect(ctx, bx, by, bw, bh, 14);
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textBaseline = 'middle';
  font(ctx, 'mono', 15);
  ctx.fillStyle = C.mut;
  spaced(ctx, o.legend.title.toLocaleUpperCase('ca'), bx + lp, by + 30, 1.2);
  if (bar) {
    const n = bar.colors.length, iw = (bw - 2 * lp) / n;
    ctx.save();
    roundRect(ctx, bx + lp, by + 52, bw - 2 * lp, 16, 4);
    ctx.clip();
    bar.colors.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(bx + lp + i * iw, by + 52, iw + 1, 16); });
    ctx.restore();
    roundRect(ctx, bx + lp, by + 52, bw - 2 * lp, 16, 4);
    ctx.strokeStyle = 'rgba(16,35,59,0.12)';
    ctx.lineWidth = 1;
    ctx.stroke();
    font(ctx, 'ui', 15);
    ctx.fillStyle = C.ink2;
    bar.ticks.forEach((t, i) => {
      ctx.textAlign = i === 0 ? 'left' : i === bar.ticks.length - 1 ? 'right' : 'center';
      const x = bx + lp + ((bw - 2 * lp) * i) / (bar.ticks.length - 1);
      ctx.fillText(t, x, by + 88);
    });
  }
  if (bands) bandsBar(ctx, steps, bx + lp, by + 52, bsw, 16, by + 88, 15);
  else steps.forEach((st, i) => {
    const x = bx + lp + i * (f.sw + gap);
    roundRect(ctx, x, by + 52, f.sw, 16, 4);
    ctx.fillStyle = st.color;
    ctx.fill();
    font(ctx, 'mono', 15);
    ctx.fillStyle = C.ink2;
    ctx.textAlign = 'center';
    ctx.fillText(st.label, x + f.sw / 2, by + 88);
  });

  // ---- crèdits i peu
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.mut;
  const credit = o.credit || 'Dades: Servei Meteorològic de Catalunya (XEMA, dades obertes de la Generalitat) i xarxa Meteocadí. Límits comarcals: ICGC.';
  const note = o.note ?? (o.field ? NOTES[o.field.note] || NOTES.plain : '');
  if (f.x1) {
    // Columna estreta: el text es parteix en línies
    font(ctx, 'ui', 18);
    const blocks = [credit, note].filter(Boolean).map((t) => wrapText(ctx, t, TX1 - X0));
    const height = blocks.reduce((n, b) => n + b.length * 26 + 8, 0);
    let cy = Math.min(creditsY, f.foot - 52 - height + 26);
    for (const lines of blocks) {
      for (const line of lines) { ctx.fillText(line, X0, cy); cy += 26; }
      cy += 8;
    }
  } else {
    fitFont(ctx, 'ui', 17, 400, credit, X1 - X0, 13);
    ctx.fillText(credit, X0, creditsY);
    if (note) {
      fitFont(ctx, 'ui', 17, 400, note, X1 - X0, 13);
      ctx.fillText(note, X0, creditsY + 26);
    }
  }
  tracking(ctx, -0.36);
  font(ctx, 'head', 36, 800);
  ctx.fillStyle = C.ink;
  ctx.fillText('meteocadi.cat', X0, f.foot);
  tracking(ctx, 0);
  const sw = f.W / 4;
  STRIP.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fillRect(i * sw, f.H - 8, sw + 1, 8);
  });
  return cv;
}

// ---------------------------------------------------------------- versió neta
// o.net: true · o.short: { title: [què, quan] (el quan, en color), icon } · o.creditNet: crèdits curts ·
// o.legend: null, sense llegenda
async function renderNet(o) {
  const f = NET[o.format] || NET.post;
  await loadFonts({ size: f.hs, pill: f.pill, eyebrow: 15 });
  const cv = document.createElement('canvas');
  cv.width = f.W;
  cv.height = f.H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, f.W, f.H);
  const colR = f.x1 ?? f.W - f.x0;
  const accent = o.accent || C.blue;

  // ---- títol: icona, què i quan (en color) en una línia; a l'horitzontal, si no hi cap, en dues
  const nt = o.short || {};
  const [t1, t2 = ''] = nt.title || [(o.title || []).join(' '), ''];
  const iconS = Math.round(f.hs * 0.92);
  const tx = f.x0 + iconS + Math.round(f.hs * 0.42);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  tracking(ctx, -0.02 * f.hs);
  let s = f.hs;
  font(ctx, 'head', s, 800);
  const wOf = () => ctx.measureText(t1).width + ctx.measureText(t2).width;
  const two = !!f.x1 && wOf() > colR - tx;
  if (two) { while (Math.max(ctx.measureText(t1).width, ctx.measureText(t2.trim()).width) > colR - tx && s > f.hs * 0.7) font(ctx, 'head', --s, 800); }
  else { while (wOf() > colR - tx && s > f.hs * 0.7) font(ctx, 'head', --s, 800); }
  // La icona, dins d'un cercle suau del mateix color
  const cy = f.head - s * 0.36;
  ctx.save();
  ctx.globalAlpha = 0.13;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(f.x0 + iconS / 2, cy, iconS * 0.72, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const is = iconS * 0.92;
  drawIcon(ctx, nt.icon || 'temp', f.x0 + iconS / 2 - is / 2, cy - is / 2, is, accent);
  ctx.fillStyle = C.ink;
  ctx.fillText(t1, tx, f.head);
  ctx.fillStyle = accent;
  if (two) ctx.fillText(t2.trim(), tx, f.head + s * 1.12);
  else ctx.fillText(t2, tx + ctx.measureText(t1).width, f.head);
  tracking(ctx, 0);

  // ---- el mapa, gran (el radar, dins la seva finestra, que ocupa tota la caixa)
  const view = zoomedView(o.view, o.comarques, o.raster ? 0.4 : 0);
  const windowed = !!view || !!o.windowed;
  const win = f.map;
  const { right, bottom } = drawBody(ctx, o, f, win, windowed, view);

  // ---- llegenda compacta dins del mapa: la unitat i les franges (al mar o a la cantonada de la finestra)
  const steps = o.legend?.steps || [];
  if (steps.length) {
    const unit = o.legend.unit ?? o.legend.title.match(/\(([^)]+)\)\s*$/)?.[1] ?? '';
    const bands = !!o.legend.bands && steps.length > 1;
    const lp = 14, gap = bands ? 0 : 4, bh = 62;
    font(ctx, 'mono', 15);
    const uw = unit ? Math.ceil(ctx.measureText(unit).width) + (bands ? 20 : 12) : 0;
    const sw = Math.min(f.sw, Math.floor(((win[2] - win[0]) * 0.62 - 2 * lp - uw) / steps.length) - gap);
    const bw = 2 * lp + uw + steps.length * (sw + gap) - gap;
    const bx = Math.round((windowed ? win[2] - 18 : right) - bw);
    const by = Math.round((windowed ? win[3] - 18 : bottom) - bh);
    ctx.save();
    ctx.shadowColor = 'rgba(16, 35, 59, 0.12)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 3;
    roundRect(ctx, bx, by, bw, bh, 12);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
    roundRect(ctx, bx, by, bw, bh, 12);
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.textBaseline = 'middle';
    if (unit) {
      font(ctx, 'mono', 15);
      ctx.fillStyle = C.mut;
      ctx.textAlign = 'left';
      ctx.fillText(unit, bx + lp, by + 21);
    }
    if (bands) bandsBar(ctx, steps, bx + lp + uw, by + 14, sw, 16, by + 46, sw < 34 ? 13 : 14);
    else steps.forEach((st, i) => {
      const x = bx + lp + uw + i * (sw + gap);
      roundRect(ctx, x, by + 14, sw, 14, 4);
      ctx.fillStyle = st.color;
      ctx.fill();
      font(ctx, 'mono', sw < 34 ? 13 : 14);
      ctx.fillStyle = C.ink2;
      ctx.textAlign = 'center';
      ctx.fillText(st.label, x + sw / 2, by + 44);
    });
  }

  // ---- crèdits en petit i meteocadi.cat
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.mut;
  font(ctx, 'ui', 15);
  const credit = o.creditNet || 'Dades: Servei Meteorològic de Catalunya (XEMA, dades obertes de la Generalitat) i xarxa Meteocadí. Límits: ICGC.';
  const lines = wrapText(ctx, credit, colR - f.x0);
  lines.forEach((l, i) => ctx.fillText(l, f.x0, f.credits - (lines.length - 1 - i) * 21));
  tracking(ctx, -0.3);
  font(ctx, 'head', 30, 800);
  ctx.fillStyle = C.ink;
  ctx.fillText('meteocadi.cat', f.x0, f.foot);
  tracking(ctx, 0);
  const sw4 = f.W / 4;
  STRIP.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fillRect(i * sw4, f.H - 8, sw4 + 1, 8);
  });
  return cv;
}

// Fletxa de vent (cap on bufa) amb un contorn blanc perquè es vegi sobre el radar
function windArrow(ctx, x, y, dx, dy, len, color) {
  const m = Math.hypot(dx, dy) || 1;
  const ux = dx / m, uy = dy / m;
  const x0 = x - (ux * len) / 2, y0 = y - (uy * len) / 2, x1 = x + (ux * len) / 2, y1 = y + (uy * len) / 2;
  const hl = Math.min(9, len * 0.42);
  const draw = () => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.moveTo(x1 - ux * hl - uy * hl * 0.55, y1 - uy * hl + ux * hl * 0.55);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1 - ux * hl + uy * hl * 0.55, y1 - uy * hl - ux * hl * 0.55);
    ctx.stroke();
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 4;
  draw();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.9;
  draw();
}

const RADAR_VARS = { rain1h: "pluja de l'última hora (mm)", rain: "pluja d'avui (mm)", gust: "ratxa màxima d'avui (km/h)", t: 'temperatura (°C)' };

// Imatge del radar (estudi): el radar (OPERA), les estacions i el vent, amb els crèdits de cada font.
// snap: el que retorna startRadar().snapshot() + format
export async function renderRadarImage(snap) {
  const { PAL } = await import('./radar-pal.js');
  const snow = snap.prod === 'plujaneu';
  const src = snap.source === 'meteocat' ? 'Servei Meteorològic de Catalunya' : 'EUMETNET OPERA (CC BY 4.0)';
  // Versió neta: "Radar de precipitació a les 15:30" en petit, sense data ni llegenda d'intensitat, i la font en petit
  // on hi havia la llegenda
  if (snap.net) {
    const what = [];
    if (snap.stations?.length && RADAR_VARS[snap.stVar]) what.push(`Xifres: ${RADAR_VARS[snap.stVar]}.`);
    if (snap.wind && snap.windRun) what.push(`Fletxes: ${snap.windRun.kind === 'gust' ? 'ratxes' : 'vent'} del model.`);
    return renderMapImage({
      format: snap.format,
      net: true,
      short: { title: [snow ? 'Pluja, aiguaneu o neu' : 'Radar de precipitació', ` a les ${hourMadrid(snap.when)}`], icon: 'radar' },
      title: [],
      accent: '#1d4ed8',
      when: snap.when,
      stations: snap.stations || [],
      hideOverlap: true,
      comarques: snap.comarques,
      raster: snap.raster,
      arrows: snap.wind,
      windObs: snap.windObs,
      conv: snap.conv,
      view: snap.view,
      windowed: true,
      legend: null,
      creditNet: `${what.join(' ')}${what.length ? ' ' : ''}Radar: ${src}.${snap.wind || snap.conv ? ` Vent: Météo-France (${snap.windRun?.model || 'AROME'}).` : ''} Estacions: XEMA i xarxa Meteocadí.`,
    });
  }
  const notes = [];
  if (snap.stations?.length && RADAR_VARS[snap.stVar]) notes.push(`Etiquetes: ${RADAR_VARS[snap.stVar]}.`);
  if (snap.wind && snap.windRun) notes.push(`Fletxes: ${snap.windRun.kind === 'gust' ? 'ratxes' : 'vent'} del model a les ${hourMadrid(new Date(snap.windRun.valid))}.`);
  if (snap.windObs) notes.push('En taronja: vent mesurat.');
  if (snap.conv) notes.push('Discontínua: convergència.');
  return renderMapImage({
    format: snap.format,
    title: snow ? ['Pluja, aiguaneu o neu', 'segons el radar'] : ['Radar de', 'precipitació'],
    accent: '#1d4ed8',
    today: false,
    when: snap.when,
    stations: snap.stations || [],
    hideOverlap: true,
    comarques: snap.comarques,
    raster: snap.raster,
    arrows: snap.wind,
    windObs: snap.windObs,
    conv: snap.conv,
    view: snap.view,
    windowed: true,
    legend: snow
      ? { title: 'Tipus de precipitació', bar: { colors: PAL.plujaneu, ticks: ['Pluja', 'Aiguaneu', 'Neu'] } }
      : { title: 'Intensitat de la precipitació', bar: { colors: PAL[snap.pal] || PAL.meteocat, ticks: ['Feble', 'Moderada', 'Forta', 'Calamarsa'] } },
    credit: `Radar: ${src}.${snap.wind || snap.conv ? ` Vent: model ${snap.windRun?.model || 'AROME'} de Météo-France.` : ''} Estacions: XEMA i xarxa Meteocadí. Límits: ICGC.`,
    note: notes.join(' '),
  });
}
