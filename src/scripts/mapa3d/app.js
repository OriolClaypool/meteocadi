// Mapa 3D interactiu (/mapa/3d): el relleu del motor (motor.js) amb les estacions de la xarxa, les capes de color i el
// temps hora a hora. Aquí hi ha la pantalla i el que hi passa; la càmera és a camera.js, les dades a hores.js i els
// camps de color i de vent a camps.js.
//
// Les estacions surten en un lloc aproximat (src/lib/mapa3d-llocs.json): l'Oriol no vol que se sàpiga on són exactament.
// Les del Servei Meteorològic de Catalunya (xarxes.js) surten al lloc que en publica el servei, amb una altra marca.
import { crea3d } from './motor.js';
import { fonts } from './detall.js';
import { createCamera, marges } from './camera.js';
import { at, local } from './hores.js';
import { altGrid, reach, tempAt, freezing, paintTemp, paintGust, paintRain, windField } from './camps.js';
import { fieldColor, inkOn, rainClasses } from '../../lib/escales.js';
import { num, dirLabel, dayName, dayShort, dayMonth } from '../../lib/format.js';
import { noSave } from '../sense-desar.js';
import { xema } from './xarxes.js';
import { creaCaptura } from './captura.js';

const H = 3600e3;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mil = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, '.');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const de = (n) => (/^[aeiouàèéíòóú]/i.test(n) ? `d’${n}` : `de ${n}`);
const a_ = (n) => (/^La /.test(n) ? `a la ${n.slice(3)}` : /^(Coll|Refugi|Túnel|Cim)/.test(n) ? `al ${n}` : n === 'Pedraforca' ? 'al Pedraforca' : `a ${n}`);

const ICO = {
  temp: 'M14 4v10.5a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z',
  vent: 'M12.8 19.6A2 2 0 1 0 14 16H2M17.5 8a2.5 2.5 0 1 1 2 4H2M9.8 4.4A2 2 0 1 1 11 8H2',
  pluja: 'M12 3.5c3.2 4.1 5.5 7.1 5.5 10a5.5 5.5 0 0 1-11 0c0-2.9 2.3-5.9 5.5-10z',
  neu: 'M2 12h20M12 2v20M20 16l-4-4 4-4M4 8l4 4-4 4M16 4l-4 4-4-4M8 20l4-4 4 4',
  relleu: 'm3 19 6-11 4 6.5 2.5-4L21 19Z',
  play: 'M8 5.5v13l10.5-6.5z', pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  captura: 'M4 8h3.2L9 5.5h6L16.8 8H20v11H4zM12 16.6a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8z', esq: 'm14 6-6 6 6 6', dre: 'm10 6 6 6-6 6',
  volta: 'M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5',
  mes: 'M12 5v14M5 12h14', menys: 'M5 12h14', tanca: 'M6 6l12 12M18 6 6 18', amunt: 'm6 15 6-6 6 6', avall: 'm6 9 6 6 6-6', dalt: 'M4 17 12 21l8-4-8-4zM12 3v7M9 7l3 3 3-3',
};
const ico = (k, fill) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"'}><path d="${ICO[k]}"/></svg>`;

const LAYERS = [
  { key: 'relleu', name: 'Relleu' }, // la vista d'entrada (Oriol, 24/12/2026)
  { key: 'temp', name: 'Temperatura' },
  { key: 'vent', name: 'Vent' },
  { key: 'pluja', name: 'Pluja' },
  { key: 'neu', name: 'Neu' },
];

// root: on es munta. opts: { base, stations, places, views: [{ name, view, zona }] (dreceres a cada zona; sense view, la d'entrada), sets: [{ key, name, sub, load() → { frames, stations?, now?,
// snow? } }], zones: [url] (més terreny, a trossos: una carpeta per zona), altres() → resposta de /api/xema (estacions del Meteocat), start: { set, layer }, href(station), captura: cert si s'hi poden fer imatges (només a l'estudi) }
export async function mount(root, opts) {
  const { base = '/3d/', stations, places = [], sets, href } = opts;
  root.classList.add('m3');
  root.innerHTML = `
<canvas class="m3-cv"></canvas>
<div class="m3-labs"></div>
<div class="m3-top" data-ui="panel"><div class="m3-h"><h1>${esc(opts.title || 'El Cadí-Moixeró en 3D')}</h1><p class="m3-say" aria-live="polite"></p><div class="m3-fil"><div class="m3-vs" role="group" aria-label="Zones" hidden></div><button type="button" class="m3-key" aria-pressed="true" hidden></button></div></div>
<div class="m3-lay" role="group" aria-label="Capa">${LAYERS.map((l) => `<button type="button" data-l="${l.key}" aria-pressed="false">${ico(l.key)}<span>${l.name}</span></button>`).join('')}</div></div>
<div class="m3-dreta"><div class="m3-gira" data-ui="panel" role="group" aria-label="Gira i inclina la càmera">
<button type="button" data-g="0 1" aria-label="Mira-ho de més amunt">${ico('amunt')}</button><button type="button" data-g="-1 0" aria-label="Gira cap a l’esquerra">${ico('esq')}</button>
<button type="button" class="m3-comp" data-t="nord" aria-label="Orienta el mapa al nord"><svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true"><g><path d="M20 6l5 14H15z" fill="#ff6b57"/><path d="M20 34l5-14H15z" fill="#c9d5e3"/></g></svg></button>
<button type="button" data-g="1 0" aria-label="Gira cap a la dreta">${ico('dre')}</button><button type="button" data-g="0 -1" aria-label="Mira-ho de més avall">${ico('avall')}</button></div>
<div class="m3-tools" data-ui="panel"><button type="button" data-t="mes" aria-label="Apropa">${ico('mes')}</button><button type="button" data-t="menys" aria-label="Allunya">${ico('menys')}</button>
<button type="button" data-t="dalt" aria-label="Mira-ho des de dalt" aria-pressed="false">${ico('dalt')}</button><button type="button" data-t="volta" aria-label="Fes la volta per les estacions" aria-pressed="false">${ico('volta')}</button>${opts.captura ? `<button type="button" data-t="captura" aria-label="Fes una captura del que es veu">${ico('captura')}</button>` : ''}</div></div>
<div class="m3-leg" data-ui="panel" hidden></div>
<aside class="m3-card" data-ui="panel" hidden></aside>
<div class="m3-time" data-ui="panel"><button type="button" class="m3-play" aria-label="Reprodueix les hores">${ico('play', 1)}</button>
<div class="m3-now"><b></b><span></span></div><div class="m3-sets" role="group" aria-label="Dia"></div>
<div class="m3-track"><svg aria-hidden="true"></svg><input type="range" min="0" max="1" step="1" aria-label="Hora"></div></div>
<span class="m3-mark" aria-hidden="true">meteocadi.cat</span>
<div class="m3-load"><p>Carregant el relleu</p><div><i></i></div></div>`;
  const $ = (s) => root.querySelector(s);
  const cv = $('.m3-cv'), labs = $('.m3-labs'), card = $('.m3-card'), leg = $('.m3-leg'), say = $('.m3-say'), key = $('.m3-key'), zv = $('.m3-vs');
  if (opts.capture) cv.dataset.captura = '1';

  // ---- motor ----
  const small = Math.min(screen.width, screen.height) < 720 || matchMedia('(pointer: coarse)').matches;
  let motor = null;
  try {
    motor = await crea3d(cv, { base, fitxers: opts.files, qualitat: opts.quality || (small ? 'baixa' : 'alta'), progres: (f) => { $('.m3-load i').style.width = `${Math.round(f * 100)}%`; } });
  } catch (e) { console.error(e); }
  if (!motor) {
    $('.m3-load').innerHTML = '<p>Aquest navegador no pot dibuixar el mapa en 3D.</p>';
    return null;
  }

  const BB = motor.CORE, GW = small ? 200 : 310, GH = Math.round((GW * (BB[3] - BB[1])) / (BB[2] - BB[0]));
  const grid = altGrid(motor, BB, GW, GH);
  const mask = reach(grid, stations);
  const fc = document.createElement('canvas');
  fc.width = GW; fc.height = GH;
  const fx = fc.getContext('2d'), img = fx.createImageData(GW, GH);

  let set = null, cur = null, T = 0, layer = opts.start?.layer || 'relleu', sel = null, spot = null, playing = false, tour = 0, cap = null;
  let cota = 1600, snowMode = 'real', dirty = true, fieldAt = -1;
  let X = null, xs = [], xOn = true, xMal = false, caixes = [BB], G2 = null; // les altres xarxes i la graella gran per pintar-les
  const list = () => set?.stations || stations;
  const place = (s) => cur?.st?.[s.id] || {};

  noSave(root);

  // ---- càmera ----
  let quiet = false; // encara no s'ha mogut res: el mapa d'entrada no ha de demanar terreny de fora
  const cam = createCamera(root, motor, {
    bounds: [BB[0] + 1500, BB[1] + 1500, BB[2] - 1500, BB[3] - 1500],
    start: opts.view || (root.clientWidth < root.clientHeight ? { x: 399200, y: 4679600, az: 296, pitch: 28, dist: 27500 } : { x: 402500, y: 4678800, az: 350, pitch: 19, dist: 21500 }),
    minDist: 700, maxDist: 52000,
    onMove: (c) => {
      dirty = true;
      quiet = false;
      root.classList.toggle('is-near', c.dist < 6000); // de prop, amb la foto aèria al detall, l'etiqueta no assenyala cap punt
      motor.set({ haze: clamp(c.dist / 8500, 1, 7) });
      $('.m3-comp g').setAttribute('transform', `rotate(${-c.az} 20 20)`);
      $('[data-t=dalt]').setAttribute('aria-pressed', c.pitch > 70);
    },
    onUser: () => stopTour(),
    onTap: tap,
  });

  quiet = true;

  // De prop, la foto aèria i el relleu fi. Qui té activat l'estalvi de dades es queda amb la imatge de base
  const estalvi = !!navigator.connection?.saveData, F = fonts(base);
  if (!estalvi) motor.detall({ imatge: F.imatge, relleu: F.relleu, ...opts.detail, canvi: () => { dirty = true; } });
  // La resta del Pirineu: cada zona té una carpeta i un índex (1 KB) que arriben amb el mapa ja dibuixat. Els trossos de terreny
  // els demana el motor quan s'hi mira. Si una zona no arriba, hi són les altres; si no n'arriba cap, queda el mapa d'abans.
  let vistes = [];
  async function amplia() {
    const l = (await Promise.all(opts.zones.map((url) => fetch(`${base}${url}index.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((z) => ({ ...z, url })).catch((e) => console.warn('zona', url, e))))).filter(Boolean);
    const lluny = l.filter((z) => z.horitzo).pop(); // l'horitzó, comú a totes: el de la darrera carpeta que en porti
    if (!lluny) return;
    for (const z of l) F.amplia(z, base + z.url);
    const trossos = l.flatMap((z) => z.trossos.map(([c, r, w, h]) => ({ c, r, w, h, d: z.url })));
    motor.zones({ trossos, horitzo: { ...lluny.horitzo, d: lluny.url }, url: (n) => base + n, atura: () => quiet, lleuger: estalvi, canvi: () => { dirty = true; } });
    caixes = [BB, ...trossos.map((t) => [BB[0] + t.c * 1937.5, BB[3] - (t.r + t.h) * 2000, BB[0] + (t.c + t.w) * 1937.5, BB[3] - t.r * 2000])];
    cam.bounds(marges(caixes, 1500));
    posaAltres();
    vistes = (opts.views || []).filter((v) => !v.zona || l.some((z) => z.url === v.zona));
    zv.innerHTML = vistes.map((v, i) => `<button type="button" data-v="${i}">${esc(v.name)}</button>`).join('');
    zv.hidden = !zv.innerHTML;
  }
  zv.addEventListener('click', (e) => {
    const v = vistes[e.target.closest('[data-v]')?.dataset.v];
    if (!v) return;
    stopTour();
    clearSpot();
    if (sel) select(null);
    cam.to(v.view ? { ...v.view, dist: v.view.dist * (root.clientWidth < root.clientHeight ? 1.25 : 1) } : home);
  });

  // ---- etiquetes ----
  const els = new Map();
  function label(key, html, cls) {
    let e = els.get(key);
    if (!e) {
      const b = document.createElement(cls.includes('is-st') ? 'button' : 'span');
      if (b.type) b.type = 'button';
      b.className = `m3-lab ${cls}`;
      b.dataset.k = key;
      labs.append(b);
      e = { b, w: 0, h: 0, lv: 0, html: null };
      els.set(key, e);
    }
    if (e.html !== html) { e.html = html; b_(e).innerHTML = html; e.w = 0; }
    return e;
  }
  const b_ = (e) => e.b;
  const VAL = {
    temp: (d) => (d.t == null ? null : [`${num(d.t)}°`, fieldColor('t', d.t)]),
    vent: (d) => (d.g == null ? null : [`${d.d == null || d.g < 2 ? '' : `<svg viewBox="0 0 12 12" width="13" height="13" aria-hidden="true"><path transform="rotate(${Math.round(d.d + 180)} 6 6)" d="M6 .8 9.6 10 6 8 2.4 10z" fill="currentColor"/></svg>`}${Math.round(d.g)}`, fieldColor('gust', d.g)]),
    pluja: (d) => (d.a == null ? (d.t != null && d.t <= 0.5 && wet() ? ['neu', '#cfe0ff'] : null) : [`${num(d.a)}`, d.a >= 0.1 ? fieldColor('rain', d.a) : '#c9d5e3']),
    neu: (d, s) => [`${mil(s.alt)} m`, s.alt >= snowLine() ? '#ffffff' : '#c9d5e3'],
    relleu: (d, s) => [`${mil(s.alt)} m`, '#c9d5e3'],
  };
  const wet = () => { const v = list().map((s) => place(s).r).filter((x) => x != null); return v.length && v.reduce((a, b) => a + b, 0) / v.length > 0.1; };
  function texts() {
    for (const s of list()) {
      const v = VAL[layer](place(s), s), ink = v ? inkOn(v[1]) : '';
      const e = label(s.id, `<span class="n">${esc(s.name)}</span>${v ? `<b style="background:${v[1]};color:${ink}">${v[0]}</b>` : ''}<i></i>`, 'is-st');
      e.b.classList.toggle('is-off', !v);
      e.b.setAttribute('aria-label', `${s.name}, ${mil(s.alt)} metres`);
    }
  }
  // Les altres xarxes: el mateix, però la marca és un rombe i l'etiqueta és més discreta. En directe, el valor de la darrera
  // lectura; si la línia del temps és lluny d'aquella hora, només el lloc i l'altitud.
  const xViu = () => xOn && !!X?.fi && !X.tard && !!set?.live && T >= X.fi - H && T <= Math.max(X.fi + H, set.now || 0) + 5 * 60e3;
  const XVAL = {
    temp: VAL.temp,
    vent: (d) => VAL.vent({ g: d.w, d: d.d }),
    pluja: (d) => (d.a == null ? null : VAL.pluja(d)),
    neu: (d, s) => (d.neu == null ? VAL.neu(d, s) : [`${Math.round(d.neu)} cm`, d.neu >= 1 ? '#ffffff' : '#c9d5e3']),
    relleu: VAL.relleu,
  };
  const xList = () => (xOn && (layer === 'relleu' || layer === 'neu' || xViu()) ? xs : []);
  function xTexts() {
    const viu = xViu();
    for (const s of xList()) {
      const v = XVAL[layer](viu ? s : {}, s), e = label(s.id, `<span class="n">${esc(s.name)}</span>${v ? `<b style="background:${v[1]};color:${inkOn(v[1])}">${v[0]}</b>` : ''}<i></i>`, 'is-st is-x');
      e.nul = !v;
      e.b.setAttribute('aria-label', `${s.name}, estació del ${s.xarxa}, ${mil(s.alt)} metres`);
    }
    key.hidden = !X && !xMal;
    const hm = (t) => { const { h, m } = local(t); return `${h}.${String(m).padStart(2, '0')} h`; };
    const ll = (t) => `<span class="ll">${t}</span>`; // al mòbil, sense aquestes paraules
    const q = xMal ? `${ll(', ara')} sense dades` : X?.tard ? ` sense dades${X.fi ? ll(` des de les ${hm(X.fi)}`) : ''}` : viu ? `${ll(`, ${layer === 'vent' ? 'vent mitjà' : 'lectura'} de les`)} ${hm(X.fi)}` : '';
    const h = `<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 1 11 6 6 11 1 6Z" fill="${xOn && !xMal ? '#ffd166' : 'none'}" stroke="#ffd166" stroke-width="1.5"/></svg><span>${ll('Estacions del ')}Meteocat${q}</span>`;
    if (key.dataset.h !== h) { key.dataset.h = h; key.innerHTML = h; }
  }
  function posaAltres() {
    xs = (X?.estacions || []).filter((s) => caixes.some((b) => s.x > b[0] - 1000 && s.x < b[2] + 1000 && s.y > b[1] - 1000 && s.y < b[3] + 1000));
    G2 = null;
    if (sel && String(sel).startsWith('x:') && !xs.some((s) => s.id === sel)) sel = null;
    if (cur) scene();
  }
  let xAt = 0;
  async function altres() {
    if (!opts.altres || Date.now() - xAt < 10 * 60e3) return;
    xAt = Date.now();
    try { X = xema(await opts.altres()); xMal = false; } catch (e) { console.warn('xema', e); xMal = !X; xAt = Date.now() - 9 * 60e3; }
    posaAltres();
  }
  key.addEventListener('click', () => {
    xOn = !xOn;
    key.setAttribute('aria-pressed', xOn);
    if (!xOn && String(sel).startsWith('x:')) select(null);
    else scene();
  });

  for (const p of places) label(`p:${p.name}`, `${p.alt && p.kind !== 'poble' ? `<svg viewBox="0 0 10 9" width="9" height="8" aria-hidden="true"><path d="M5 .5 9.7 8.5H.3z" fill="currentColor"/></svg>` : ''}${esc(p.name)}`, `is-pl is-${p.kind}`);
  const net = (n) => n.toLowerCase().replace(/’/g, "'").replace(/^(els?|la|les) |^l'/, '');
  function layout() {
    const W = cv.clientWidth, Ht = cv.clientHeight, c = cam.state, boxes = [];
    const peuCap = cap?.caixes(), top = 4, bot = peuCap ? peuCap[1][1] - 34 : Ht; // a les captures, cap estació a sobre del peu
    root.classList.toggle('is-far', c.dist > (cap ? 44000 : W < 720 ? 15000 : 34000));
    // Res no queda a sota dels plafons
    const o = cv.getBoundingClientRect();
    for (const q of [leg, card, $('.m3-gira'), $('.m3-tools'), $('.m3-lay'), $('.m3-h h1'), say, key, zv]) if (!q.hidden) { const b = q.getBoundingClientRect(); if (b.width) boxes.push([b.left - o.left, b.top - o.top, b.right - o.left, b.bottom - o.top]); }
    if (cap) boxes.push(...peuCap);
    const dins = (x0, x1) => !cap || (x0 > 6 && x1 < W - 6); // a les captures, cap etiqueta tallada per la vora
    const free = (x0, y0, x1, y1) => dins(x0, x1) && !boxes.some((b) => x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]);
    const alive = new Set([...list(), ...xList()].map((s) => s.id));
    const ull = (s) => { const p = motor.project(s.x, s.y, null); return p.visible ? p : { ...p, visible: motor.project(s.x, s.y, motor.altitude(s.x, s.y) + 60).visible }; }; // una roca petita no amaga l'estació
    const st = list().map((s) => ({ s, k: s.id, p: ull(s) }));
    st.sort((a, b) => (b.k === sel) - (a.k === sel) || (b.s.group === 'alta') - (a.s.group === 'alta') || a.p.dist - b.p.dist);
    for (const [k, e] of els) if (!k.startsWith('p:') && !alive.has(k)) e.b.style.display = 'none';
    const posa = (k, p, base) => {
      const e = els.get(k);
      if (!e) return;
      const on = !(cap && e.b.classList.contains('is-off')) && (p.visible || k === sel) && p.davant !== false && p.sx > -40 && p.sx < W + 40 && p.sy > top && p.sy < bot + 30;
      e.b.style.display = on ? '' : 'none';
      if (!on) return;
      e.b.classList.toggle('is-sel', k === sel);
      if (!e.w || e.sel !== (k === sel) || e.far !== root.classList.contains('is-far')) {
        e.sel = k === sel; e.b.classList.remove('is-dot'); e.w = e.b.offsetWidth; e.h = e.b.offsetHeight; e.far = root.classList.contains('is-far'); }
      let ok = -1;
      for (const lv of [e.lv, 0, 1, 2, 3, 4]) {
        const y = p.sy - base - lv * (e.h + 4);
        if (y - e.h > top && free(p.sx - e.w / 2 - 2, y - e.h - 1, p.sx + e.w / 2 + 2, y + 1)) { ok = lv; break; }
      }
      const dot = ok < 0;
      e.b.classList.toggle('is-dot', dot);
      e.lv = dot ? 0 : ok;
      const stem = dot ? 0 : base + ok * (e.h + 4);
      e.x = p.sx; e.y = p.sy; e.stem = stem;
      e.b.style.setProperty('--s', `${stem}px`);
      e.b.style.transform = `translate(${p.sx.toFixed(1)}px,${(p.sy - stem).toFixed(1)}px) translate(-50%,-100%)`;
      if (!dot) boxes.push([p.sx - e.w / 2, p.sy - stem - e.h, p.sx + e.w / 2, p.sy - stem]);
      boxes.push([p.sx - 5, p.sy - 8, p.sx + 5, p.sy + 2]);
    };
    for (const { k, p } of st) posa(k, p, 30);
    // Les altres xarxes, on deixen lloc les nostres i sense tapar-ne cap
    const dits = new Set(); // noms ja escrits: el poble de la mateixa estació no cal repetir-lo
    for (const { k, p, n } of xList().map((s) => ({ k: s.id, n: s.name, p: ull(s) })).sort((a, b) => (b.k === sel) - (a.k === sel) || a.p.dist - b.p.dist)) {
      const e = els.get(k);
      if (k !== sel && (e?.nul || !free(p.sx - 5, p.sy - 5, p.sx + 5, p.sy + 5))) { e.b.style.display = 'none'; continue; }
      posa(k, p, 20);
      if (e && !e.b.style.display && !e.b.classList.contains('is-dot')) dits.add(net(n));
    }
    const far = c.dist;
    for (const q of places) {
      const e = els.get(`p:${q.name}`), p = motor.project(q.x, q.y, null);
      let on = p.visible && p.davant !== false && !dits.has(net(q.name)) && p.dist < (q.rank === 1 ? 70000 : q.rank === 2 ? 26000 : 13000) && p.sx > 0 && p.sx < W && p.sy > top + 14 && p.sy < bot;
      if (on) {
        e.b.style.display = '';
        if (!e.w) { e.w = e.b.offsetWidth; e.h = e.b.offsetHeight; }
        on = free(p.sx - e.w / 2 - 4, p.sy - e.h - 6, p.sx + e.w / 2 + 4, p.sy - 2);
      }
      e.b.style.display = on ? '' : 'none';
      if (!on) continue;
      e.x = p.sx; e.y = p.sy;
      e.b.style.transform = `translate(${p.sx.toFixed(1)}px,${(p.sy - 5).toFixed(1)}px) translate(-50%,-100%)`;
      boxes.push([p.sx - e.w / 2, p.sy - e.h - 5, p.sx + e.w / 2, p.sy - 5]);
    }
    if (spot) {
      const e = els.get('spot'), p = motor.project(spot.x, spot.y, spot.z);
      if (e) { e.x = p.sx; e.y = p.sy; e.b.style.display = p.visible ? '' : 'none'; e.b.style.transform = `translate(${p.sx.toFixed(1)}px,${p.sy.toFixed(1)}px) translate(-50%,-100%)`; }
    }
    return far;
  }

  // ---- capes ----
  const temps = () => list().filter((s) => place(s).t != null).map((s) => ({ x: s.x, y: s.y, alt: s.alt, v: place(s).t }));
  // Cota de neu: la que ha triat qui mira, la de la previsió o, si plou, on les estacions marquen 1 °C
  function snowLine() {
    if (layer === 'neu' && snowMode === 'cota') return cota;
    if (cur?.sn != null) return cur.sn;
    const p = temps();
    return p.length < 4 ? 1800 : freezing(p.map((q) => ({ ...q, v: q.v - 1 }))) ?? 1800;
  }
  const maxOf = (k) => { let m = null; for (const s of list()) { const v = place(s)[k]; if (v != null && (!m || v > m.v)) m = { s, v }; } return m; };
  const minOf = (k) => { let m = null; for (const s of list()) { const v = place(s)[k]; if (v != null && (!m || v < m.v)) m = { s, v }; } return m; };

  // El sol de cada hora. Amb el relleu i les capes de color, de nit no es veuria res: la llum no baixa de la d'un matí d'hivern i
  // només s'enfosqueix una mica.
  function light() {
    const s = motor.sol(new Date(cur.t));
    if (layer === 'vent') return { sol: s, exposure: 1 };
    return { sol: { az: 180 + 55 * Math.sin(((s.az - 180) * Math.PI) / 180), alt: Math.max(20, s.alt) }, exposure: 0.8 + 0.2 * clamp((s.alt + 6) / 12, 0, 1) };
  }

  // Fora de l'abast de les nostres estacions, la temperatura i la pluja es pinten amb les del Meteocat, en una graella més gran
  // amb el mateix detall. Dins del nostre abast manen les nostres, que són d'ara mateix. La graella fa sempre 62 × 56 km i va
  // on es mira: així no pesa més amb cada zona nova.
  const G2X = 62000, G2Y = 56000;
  const fora = (s) => stations.every((q) => Math.hypot(q.x - s.x, q.y - s.y) > 9500);
  const calG2 = () => caixes.length > 1 && !playing && xViu() && (layer === 'temp' || layer === 'pluja');
  const terreny = () => { const c = motor.carregats; return c ? c.trossos + (c.horitzo ? 100 : 0) : 0; };
  function finestra() {
    const c = cam.state, on = (v, k, m) => Math.max(Math.min(...caixes.map((b) => b[k])), Math.min(Math.max(...caixes.map((b) => b[k + 2])) - m, Math.round((v - m / 2) / 8000) * 8000));
    const x = on(c.x, 0, G2X), y = on(c.y, 1, G2Y);
    return [x, y, x + G2X, y + G2Y];
  }
  // Ja no serveix si es mira prou lluny d'on es va fer o si, fora de l'entorn (on no se'n sap l'altitud), ha arribat terreny nou
  function vella() {
    const { on: b, t, terra } = G2, c = cam.state, R = motor.RING;
    if (Math.max(Math.abs(c.x - (b[0] + b[2]) / 2), Math.abs(c.y - (b[1] + b[3]) / 2)) > 9000 && finestra().some((v, i) => v !== b[i])) return true;
    return (b[0] < R[0] || b[1] < R[1] || b[2] > R[2] || b[3] > R[3]) && terra !== terreny() && performance.now() - t > 1200;
  }
  function ampliat() {
    if (!calG2()) return null;
    if (G2 && vella()) G2 = null;
    if (!G2) {
      // Mentre no hi ha l'horitzó, només fins on arriba l'entorn
      const on = finestra(), R = motor.RING, b = motor.carregats?.horitzo ? on : on.map((v, i) => (i < 2 ? Math.max(v, R[i] + 100) : Math.min(v, R[i] - 100)));
      if (b[2] - b[0] < 5000 || b[3] - b[1] < 5000) return null;
      const w = Math.round((GW * (b[2] - b[0])) / (BB[2] - BB[0])), h = Math.round((GH * (b[3] - b[1])) / (BB[3] - BB[1]));
      const lluny = xs.filter((s) => s.x > b[0] - 1e4 && s.x < b[2] + 1e4 && s.y > b[1] - 1e4 && s.y < b[3] + 1e4 && fora(s));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d'), grid = altGrid(motor, b, w, h);
      G2 = { lluny, grid, c, x, img: x.createImageData(w, h), mask: reach(grid, [...stations, ...lluny]), bbox: b, on, t: performance.now(), terra: terreny() };
    }
    return G2.lluny.length ? G2 : null;
  }

  function scene() {
    if (!cur) return;
    const p = temps(), fz = cur.fz ?? (p.length ? freezing(p) : null);
    const rs = list().map((s) => place(s).r).filter((v) => v != null), rain = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 0;
    const acc = list().map((s) => place(s).a).filter((v) => v != null).sort((a, b) => a - b), mm = acc.length ? acc[Math.floor(acc.length / 2)] : 0;
    const cloud = Math.max(cur.cl ?? 0.2, rain > 0.05 ? 0.92 : 0), line = snowLine();
    const w = list().filter((s) => place(s).w != null && place(s).d != null).map((s) => ({ x: s.x, y: s.y, alt: s.alt, w: layer === 'vent' ? Math.max(place(s).w, (place(s).g || 0) * 0.6) : place(s).w, d: place(s).d }));
    motor.set({
      ...light(),
      clouds: layer === 'temp' || layer === 'pluja' ? Math.min(cloud, 0.55) : cloud,
      freezing: layer === 'temp' && fz != null && fz > 750 && fz < 2640 ? fz : null,
      rain: rain > 0.05 ? clamp(0.18 + rain / 5, 0, 1) : 0,
      snowLine: line,
      snowMode: layer === 'neu' ? snowMode : set.snow || 'real',
      snowfall: 0,
      fresca: layer === 'neu' && snowMode === 'cota' ? 0 : clamp(mm / 5, 0, 1) * (line < 2600 ? 1 : 0),
      wind: w.length && (layer === 'vent' || rain > 0.05) ? windField(grid, w) : null,
    });
    // Camp de color
    let on = false;
    const g2 = ampliat();
    if (g2 && layer === 'temp') on = paintTemp(g2.img, g2.grid, g2.mask, [...p, ...g2.lluny.filter((s) => s.t != null).map((s) => ({ x: s.x, y: s.y, alt: s.alt, v: s.t }))]);
    else if (layer === 'temp') on = paintTemp(img, grid, mask, p);
    else if (layer === 'vent') on = paintGust(img, grid, mask, list().filter((s) => place(s).g != null).map((s) => ({ x: s.x, y: s.y, alt: s.alt, v: place(s).g })));
    else if (layer === 'pluja') {
      const q = [...list().filter((s) => place(s).a != null).map((s) => ({ x: s.x, y: s.y, v: place(s).a })), ...(g2 ? g2.lluny.filter((s) => s.a != null).map((s) => ({ x: s.x, y: s.y, v: s.a })) : [])], mx = Math.max(0, ...q.map((x) => x.v));
      on = mx >= 0.1 && (g2 ? paintRain(g2.img, g2.grid, g2.mask, q, mx) : paintRain(img, grid, mask, q, mx));
    }
    if (on) { if (g2) g2.x.putImageData(g2.img, 0, 0); else fx.putImageData(img, 0, 0); motor.field({ source: g2 ? g2.c : fc, bbox: g2 ? g2.bbox : BB, opacity: { temp: 0.5, vent: 0.34, pluja: 0.6 }[layer] }); } else motor.field(null);
    texts();
    xTexts();
    speak(fz);
    if (sel || spot) fillCard();
    legend(p, fz);
    dirty = true;
  }

  function speak(fz) {
    let s = '';
    if (layer === 'temp') {
      const a = maxOf('t'), b = minOf('t');
      // Inversió tèrmica: una estació de la vall, més freda que les de dalt
      const lo = list().filter((q) => q.alt < 1000 && place(q).t != null).sort((p, q) => place(p).t - place(q).t)[0], up = list().filter((q) => q.alt > 1500 && place(q).t != null).sort((p, q) => place(q).t - place(p).t)[0];
      if (lo && up && place(up).t - place(lo).t >= 1.5) s = `Inversió tèrmica: ${num(place(lo).t, 0)}° ${a_(lo.name)} i ${num(place(up).t, 0)}° ${a_(up.name)}`;
      else if (a) s = `${num(a.v, 0)}° ${a_(a.s.name)} i ${num(b.v, 0)}° ${a_(b.s.name)}${fz != null && fz > 750 && fz < 2640 ? `. Zero graus a ${mil(Math.round(fz / 50) * 50)} m` : ''}`;
    } else if (layer === 'vent') { const a = maxOf('g'); if (a) s = a.v < 8 ? 'Vent en calma a tota la xarxa' : `Ratxa més forta: ${Math.round(a.v)} km/h ${a_(a.s.name)}`; }
    else if (layer === 'pluja') { const a = maxOf('a'); s = !a || a.v < 0.1 ? 'Sense pluja a cap estació' : `${num(a.v)} mm ${cur.fc || set.fc ? 'previstos' : ''} des de mitjanit ${a_(a.s.name)}`.replace('  ', ' '); if (set.fc && (!a || a.v < 0.1)) s = 'Cap pluja prevista'; }
    else if (layer === 'neu') s = snowMode === 'cota' ? `Així es veuria amb neu a partir de ${mil(cota)} m` : wet() && snowLine() < 2500 ? `Neva a partir d’uns ${mil(Math.round(snowLine() / 100) * 100)} m, segons la temperatura` : opts.snowNote || '';
    else s = (set.snow === 'cap' ? '' : opts.reliefNote) || '';
    if (say.textContent !== s) say.textContent = s;
  }

  // ---- llegenda ----
  // Temperatura a l'altitud z segons les estacions d'alçada semblant: una recta local, que segueix també les inversions
  function smooth(p, z) {
    let w = 0, a = 0, b = 0, aa = 0, ab = 0;
    for (const q of p) { const e = (q.alt - z) / 420, k = Math.exp(-e * e) + 1e-3, h = q.alt - z; w += k; a += k * h; b += k * q.v; aa += k * h * h; ab += k * h * q.v; }
    const d = w * aa - a * a;
    return d > 1 ? (aa * b - a * ab) / d : b / w;
  }
  let legKey = '';
  // Colors i valors de la capa que es mira: [[text, color]…]
  function escala() {
    if (layer === 'pluja') {
      const mx = Math.max(0, ...list().map((s) => place(s).a ?? 0), ...(ampliat()?.lluny || []).map((s) => s.a ?? 0));
      return { bands: rainClasses(mx).steps.map((v) => [String(v).replace('.', ','), fieldColor('rain', v)]), unitat: 'mm' };
    }
    if (layer === 'vent') return { bands: [0, 10, 20, 30, 40, 55, 70, 90].map((v) => [String(v), fieldColor('gust', v)]), unitat: 'km/h' };
    if (layer !== 'temp') return null;
    const v = [...temps().map((q) => q.v), ...(xViu() ? xs.map((s) => s.t).filter((t) => t != null) : [])];
    if (!v.length) return null;
    const pas = [2, 3, 4, 5, 10].find((p) => Math.ceil(Math.max(...v) / p) - Math.floor(Math.min(...v) / p) <= 7) || 10, a = Math.floor(Math.min(...v) / pas), b = Math.max(a + 1, Math.ceil(Math.max(...v) / pas));
    return { bands: Array.from({ length: b - a + 1 }, (_, i) => [num((a + i) * pas, 0), fieldColor('t', (a + i) * pas)]), unitat: '°C' };
  }
  function legend(p, fz) {
    leg.hidden = layer === 'relleu';
    if (layer === 'temp') {
      // Perfil: temperatura de cada estació segons l'altitud
      const W = small ? 148 : 208, Ht = small ? 128 : 176, y = (z) => Ht - 20 - ((z - 700) / 1850) * (Ht - 34), v = p.map((q) => q.v);
      if (!v.length) { leg.hidden = true; return; }
      const lo = Math.floor(Math.min(...v, 0) - 1), hi = Math.ceil(Math.max(...v, 0) + 1), x = (t) => 54 + ((t - lo) / (hi - lo)) * (W - 68);
      const f = [];
      const zs = p.map((q) => q.alt);
      if (p.length > 2) for (let z = Math.min(...zs), top = Math.max(...zs); z <= top; z += 50) f.push(`${x(smooth(p, z)).toFixed(1)} ${y(z).toFixed(1)}`);
      leg.innerHTML = `<svg viewBox="0 0 ${W} ${Ht}" width="${W}" height="${Ht}" role="img" aria-label="Temperatura de cada estació segons l’altitud">${[1000, 1500, 2000, 2500].map((z) => `<path d="M54 ${y(z)}H${W - 6}" stroke="#ffffff22"/><text x="${z === 2500 ? 48 : 36}" y="${y(z) + 4}" text-anchor="end">${mil(z)}${z === 2500 ? ' m' : ''}</text>`).join('')}
<path d="M${x(0)} 8V${Ht - 18}" stroke="#ffffff8c" stroke-dasharray="3 3"/><text x="${x(0)}" y="${Ht - 4}" text-anchor="middle">0°</text>${[lo, hi].filter((t) => Math.abs(x(t) - x(0)) > 26).map((t) => `<text x="${x(t)}" y="${Ht - 4}" text-anchor="middle">${num(t, 0)}°</text>`).join('')}
${f.length ? `<path d="M${f.join('L')}" fill="none" stroke="#fff" stroke-width="1.6" opacity=".55"/>` : ''}${list().filter((s) => place(s).t != null).map((s) => `<circle cx="${x(place(s).t).toFixed(1)}" cy="${y(s.alt).toFixed(1)}" r="${s.id === sel ? 6.5 : 4.5}" fill="${fieldColor('t', place(s).t)}" stroke="#fff" stroke-width="${s.id === sel ? 2.4 : 1.3}"/>`).join('')}</svg>`;
      legKey = 'temp';
      return;
    }
    if (layer === 'neu') {
      if (legKey === 'neu') return;
      legKey = 'neu';
      leg.innerHTML = `<div class="m3-seg" role="group" aria-label="Neu"><button type="button" data-n="real" aria-pressed="${snowMode === 'real'}">Satèl·lit</button><button type="button" data-n="cota" aria-pressed="${snowMode === 'cota'}">Prova una cota</button></div>
<label${snowMode === 'cota' ? '' : ' hidden'}><span>Cota de neu <b>${mil(cota)} m</b></span><input type="range" id="m3cota" min="700" max="2500" step="50" value="${cota}"></label>`;
      return;
    }
    if (layer === 'pluja') {
      const { bands } = escala();
      const k = `pluja${bands.length}`;
      if (legKey === k) return;
      legKey = k;
      leg.innerHTML = `<div class="m3-bar">${bands.map((b) => `<span style="--c:${b[1]}">${b[0]}</span>`).join('')}</div><small>mm</small>`;
    } else if (layer === 'vent') {
      if (legKey === 'vent') return;
      legKey = 'vent';
      leg.innerHTML = `<div class="m3-bar">${escala().bands.map((b) => `<span style="--c:${b[1]}">${b[0]}</span>`).join('')}</div><small>km/h, ratxa</small>`;
    }
  }
  leg.addEventListener('click', (e) => {
    const n = e.target.closest('[data-n]')?.dataset.n;
    if (!n) return;
    snowMode = n;
    legKey = '';
    scene();
  });
  leg.addEventListener('input', (e) => {
    if (e.target.id !== 'm3cota') return;
    cota = Number(e.target.value);
    leg.querySelector('label b').textContent = `${mil(cota)} m`;
    scene();
  });

  // ---- fitxa ----
  const byAlt = () => [...list()].sort((a, b) => a.alt - b.alt);
  function chart(id) {
    const key = layer === 'vent' ? 'g' : layer === 'pluja' ? 'a' : 't', W = 268, Ht = 92;
    const v = set.frames.map((f) => [f.t, f.st[id]?.[key]]).filter((q) => q[1] != null);
    if (v.length < 2) return '';
    const t0 = set.frames[0].t, t1 = set.frames[set.frames.length - 1].t;
    let lo = Math.min(...v.map((q) => q[1])), hi = Math.max(...v.map((q) => q[1]));
    if (key !== 't') { lo = 0; hi = Math.max(hi, key === 'g' ? 20 : 2); } else if (hi - lo < 4) { lo -= 2; hi += 2; }
    const x = (t) => 4 + ((t - t0) / (t1 - t0)) * (W - 8), y = (q) => 18 + (1 - (q - lo) / (hi - lo)) * (Ht - 40);
    const d = v.map((q, i) => `${i ? 'L' : 'M'}${x(q[0]).toFixed(1)} ${y(q[1]).toFixed(1)}`).join('');
    const mx = v.reduce((a, q) => (q[1] > a[1] ? q : a)), mn = v.reduce((a, q) => (q[1] < a[1] ? q : a));
    const c = place({ id })[key], u = key === 't' ? '°' : '', fmt = (q) => (key === 'g' ? Math.round(q) : num(q)) + u;
    const tag = (q, dy) => `<text x="${clamp(x(q[0]), 16, W - 18)}" y="${y(q[1]) + dy}" text-anchor="middle">${fmt(q[1])}</text>`;
    return `<svg class="m3-ch" viewBox="0 0 ${W} ${Ht}" role="img" aria-label="${key === 't' ? 'Temperatura' : key === 'g' ? 'Ratxes' : 'Pluja acumulada'} hora a hora">${key === 't' && lo < 0 && hi > 0 ? `<path d="M4 ${y(0)}H${W - 4}" stroke="#ffffff55" stroke-dasharray="3 3"/>` : ''}${key !== 't' ? `<path d="${d}L${x(v[v.length - 1][0])} ${Ht - 12}L${x(v[0][0])} ${Ht - 12}Z" fill="#3db8ff" opacity=".22"/>` : ''}<path d="${d}" fill="none" stroke="${key === 't' ? '#fff' : '#7fd0ff'}" stroke-width="2" stroke-linejoin="round"/>${tag(mx, -6)}${key === 't' ? tag(mn, 14) : ''}<path d="M${x(cur.t)} 6V${Ht - 8}" stroke="#ffffff70"/>${c == null ? '' : `<circle cx="${x(cur.t)}" cy="${y(c)}" r="4.5" fill="#3db8ff" stroke="#fff" stroke-width="2"/>`}</svg>`;
  }
  function fillCard() {
    if (spot) {
      const l = xViu() ? xs.filter((s) => s.t != null && fora(s)) : [], p = [...temps(), ...l.map((s) => ({ x: s.x, y: s.y, alt: s.alt, v: s.t }))], g = p.length > 3 ? tempAt(p) : null, near = [...list(), ...l].sort((a, b) => Math.hypot(a.x - spot.x, a.y - spot.y) - Math.hypot(b.x - spot.x, b.y - spot.y))[0];
      const t = g && Math.hypot(near.x - spot.x, near.y - spot.y) < 9500 ? g(spot.x, spot.y, spot.z) : null;
      const e = label('spot', `<b>${mil(spot.z)} m${t == null ? '' : ` <em>${num(t, 0)}°</em>`}</b><i></i>`, 'is-spot');
      e.b.style.display = '';
      card.hidden = true;
      return;
    }
    const x = xs.find((q) => q.id === sel);
    if (x) { fitxaX(x); return; }
    const s = list().find((q) => q.id === sel);
    if (!s) return;
    const d = place(s), o = byAlt(), i = o.indexOf(s);
    const row = (n, v, u) => `<div><dt>${n}</dt><dd>${v == null ? '–' : v}<small>${v == null ? '' : u}</small></dd></div>`;
    const none = d.t == null && d.g == null && d.a == null;
    card.innerHTML = `<header><div><h2>${esc(s.name)}</h2><p>${mil(s.alt)} m</p></div><button type="button" data-c="x" aria-label="Tanca">${ico('tanca')}</button></header>
${none ? '<p class="m3-off">Sense dades en aquesta hora</p>' : `<strong style="color:${d.t == null ? '#fff' : ''}">${d.t == null ? '–' : `${num(d.t)}°`}</strong><dl>${row('Ratxa', d.g == null ? null : Math.round(d.g), ` km/h${d.g >= 2 && d.d != null ? ` ${dirLabel(d.d)}` : ''}`)}${row('Pluja', d.a == null ? null : num(d.a), ' mm')}</dl>${chart(s.id)}`}
<footer><button type="button" data-c="up"${i < o.length - 1 ? '' : ' disabled'}>${ico('amunt')}<span>Més amunt</span></button><button type="button" data-c="down"${i > 0 ? '' : ' disabled'}>${ico('avall')}<span>Més avall</span></button>${href && list() === stations ? `<a href="${esc(href(s))}"${/^http/.test(href(s)) ? ' target="_blank" rel="noopener"' : ''}>Obre l’estació</a>` : ''}</footer>`;
    card.hidden = false;
  }
  function fitxaX(s) {
    const viu = xViu(), d = viu ? s : {}, { h, m } = s.fi ? local(s.fi) : {}, none = d.t == null && d.w == null && d.a == null;
    const row = (n, v, u) => (v == null ? '' : `<div><dt>${n}</dt><dd>${v}<small>${u}</small></dd></div>`);
    card.innerHTML = `<header><div><h2>${esc(s.name)}</h2><p>${mil(s.alt)} m</p></div><button type="button" data-c="x" aria-label="Tanca">${ico('tanca')}</button></header>
${none ? `<p class="m3-off">${viu || !set?.live || !X?.fi ? 'Sense dades en aquesta hora. Del Meteocat només hi ha la darrera lectura' : 'Ara no n’arriben dades'}</p>` : `<strong>${d.t == null ? '–' : `${num(d.t)}°`}</strong><p class="m3-lec">Servei Meteorològic de Catalunya, lectura de les ${h}.${String(m).padStart(2, '0')} h</p><dl>${row('Vent mitjà', d.w == null ? null : Math.round(d.w), ` km/h${d.w >= 2 && d.d != null ? ` ${dirLabel(d.d)}` : ''}`)}${row('Ratxa del dia', d.ratxa == null ? null : Math.round(d.ratxa), ' km/h')}${row('Pluja', d.a == null ? null : num(d.a), ' mm')}${row('Humitat', d.hr == null ? null : Math.round(d.hr), ' %')}${row('Màxima', d.max == null ? null : num(d.max), '°')}${row('Mínima', d.min == null ? null : num(d.min), '°')}${d.neu >= 1 ? row('Neu a terra', Math.round(d.neu), ' cm') : ''}</dl>`}
<footer><a href="${esc(s.fitxa)}" target="_blank" rel="noopener">Obre-la al Meteocat</a></footer>`;
    card.hidden = false;
  }
  function select(id, { move = true } = {}) {
    clearSpot();
    sel = id;
    root.classList.toggle('has-card', !!id);
    if (!id) { card.hidden = true; scene(); return Promise.resolve(); }
    const s = list().find((q) => q.id === id) || xs.find((q) => q.id === id);
    if (!s) { sel = null; card.hidden = true; root.classList.remove('has-card'); scene(); return Promise.resolve(); }
    scene();
    if (!move) return Promise.resolve();
    // Es mira l'estació des de la vall, amb la muntanya al darrere
    const c = cam.state, d = clamp(c.dist, 3600, 8000);
    return cam.to({ x: s.x, y: s.y, dist: small ? d * 1.25 : d, pitch: clamp(c.pitch, 17, 32) });
  }
  function clearSpot() { spot = null; const e = els.get('spot'); if (e) { e.b.remove(); els.delete('spot'); } }
  function tap(x, y, hit) {
    const k = hit?.closest?.('.m3-lab')?.dataset.k;
    if (k && !k.startsWith('p:') && k !== 'spot') { select(k, { move: !cap }); return; }
    const p = motor.pick(x, y);
    if (sel) { sel = null; card.hidden = true; root.classList.remove('has-card'); }
    clearSpot();
    if (p) { spot = p; fillCard(); }
    scene();
  }
  labs.addEventListener('click', (e) => { const k = e.target.closest('.is-st')?.dataset.k; if (k && e.detail === 0) select(k); });
  card.addEventListener('click', (e) => {
    const c = e.target.closest('[data-c]')?.dataset.c;
    if (!c) return;
    stopTour();
    if (c === 'x') { select(null); return; }
    const o = byAlt(), i = o.findIndex((s) => s.id === sel) + (c === 'up' ? 1 : -1);
    if (o[i]) select(o[i].id);
  });

  // ---- volta per les estacions, de la vall al cim ----
  function stopTour() { if (tour) { tour = 0; $('[data-t=volta]').setAttribute('aria-pressed', 'false'); cam.stop(); } }
  async function startTour() {
    const id = ++startTour.n;
    tour = id;
    $('[data-t=volta]').setAttribute('aria-pressed', 'true');
    let az = cam.state.az;
    for (const s of byAlt().filter((q) => !(set.stations ? false : /baga-(nord|sud)/.test(q.slug)))) {
      if (tour !== id) return;
      clearSpot();
      sel = s.id;
      root.classList.add('has-card');
      scene();
      az += 38;
      const ok = await cam.to({ x: s.x, y: s.y, az, pitch: 20, dist: small ? 9000 : 7000 });
      if (!ok || tour !== id) return;
      cam.orbit(5);
      await new Promise((r) => setTimeout(r, still ? 2500 : 4200));
    }
    if (tour === id) { stopTour(); select(null); cam.to(home); }
  }
  startTour.n = 0;
  const home = cam.state;

  // ---- temps ----
  const track = $('.m3-track svg'), range = $('.m3-track input'), now = $('.m3-now');
  const span = () => [set.frames[0].t - H / 2, set.frames[set.frames.length - 1].t + H / 2];
  function drawTrack() {
    if (!set) return;
    const W = track.clientWidth || 600, Ht = 46, [a, b] = span(), x = (t) => ((t - a) / (b - a)) * W;
    const key = layer === 'vent' ? 'g' : layer === 'pluja' ? 'r' : 't';
    let o = '';
    // Nit
    for (let t = Math.floor(a / H) * H; t < b; t += H) if (motor.sol(new Date(t + H / 2)).alt < -0.8) o += `<rect x="${Math.max(0, x(t)).toFixed(1)}" width="${(x(t + H) - Math.max(0, x(t)) + 0.5).toFixed(1)}" y="0" height="30" fill="#ffffff" opacity=".05"/>`;
    // Forma de la variable al llarg del dia: la mitjana de la xarxa (la ratxa, la més forta)
    const v = set.frames.map((f) => { const q = Object.values(f.st).map((s) => s[key]).filter((z) => z != null); return [f.t, q.length ? (key === 'g' ? Math.max(...q) : q.reduce((n, z) => n + z, 0) / q.length) : null]; }).filter((q) => q[1] != null);
    if (v.length > 1) {
      let lo = key === 't' ? Math.min(...v.map((q) => q[1])) : 0, hi = Math.max(...v.map((q) => q[1]), key === 'g' ? 30 : key === 'r' ? 1 : -99);
      if (hi - lo < 3 && key === 't') { lo -= 1.5; hi += 1.5; }
      const y = (q) => 27 - ((q - lo) / (hi - lo)) * 23;
      if (key === 't') o += `<path d="${v.map((q, i) => `${i ? 'L' : 'M'}${x(q[0]).toFixed(1)} ${y(q[1]).toFixed(1)}`).join('')}" fill="none" stroke="#fff" stroke-width="1.6" opacity=".7" stroke-linejoin="round"/>`;
      else { const w = Math.max(1.5, (W / v.length) * 0.62); for (const q of v) if (q[1] > 0.02) o += `<rect x="${(x(q[0]) - w / 2).toFixed(1)}" width="${w.toFixed(1)}" y="${y(q[1]).toFixed(1)}" height="${(30 - y(q[1])).toFixed(1)}" fill="${fieldColor(key === 'g' ? 'gust' : 'rain', key === 'g' ? q[1] : Math.max(0.1, q[1]))}" rx="1"/>`; }
    }
    const hrs = (b - a) / H, step = hrs / W > 0.09 ? 12 : hrs / W > 0.045 ? 6 : hrs / W > 0.028 ? 3 : 2;
    for (let t = Math.ceil(a / H) * H; t <= b; t += H) {
      const { h, day } = local(t);
      if (h === 0 && x(t) > 30) o += `<path d="M${x(t)} 0V30" stroke="#ffffff50"/>`;
      if (h % step === 0 && x(t) > 6 && x(t) < W - 6) o += `<text x="${x(t).toFixed(1)}" y="44" text-anchor="middle">${h === 0 && hrs > 26 ? dayShort(day) : h}</text>`;
    }
    if (set.now) o += `<path d="M${x(set.now)} 0V30" stroke="#3db8ff" stroke-width="2"/>`;
    track.setAttribute('viewBox', `0 0 ${W} ${Ht}`);
    track.innerHTML = `${o}<g class="m3-cur"><path d="M0 0V30" stroke="#fff" stroke-width="2"/><circle cy="30" r="6" fill="#fff"/></g>`;
    cursor();
  }
  function cursor() {
    const [a, b] = span(), W = track.clientWidth || 600, g = track.querySelector('.m3-cur');
    g?.setAttribute('transform', `translate(${clamp(((T - a) / (b - a)) * W, 1, W - 1)} 0)`);
    const { day, h, m } = local(T), n = dayName(day);
    now.firstChild.textContent = `${set.fc || set.now ? `${n[0].toUpperCase()}${n.slice(1)}, ` : ''}${h}.${String(Math.floor(m / 10) * 10).padStart(2, '0')} h`;
    now.lastChild.textContent = set.now && Math.abs(T - set.now) < 12 * 60e3 ? 'Ara' : cur?.fc || set.fc ? 'Previsió' : `Mesurat, ${set.sub || ''}`.replace(/, $/, '');
    if (document.activeElement !== range || playing) range.value = String(Math.round((T - a) / 60e3));
    range.setAttribute('aria-valuetext', `${n}, ${h} h`);
  }
  function go(t, force) {
    const [a, b] = span();
    T = clamp(t, a, b);
    cur = at(set.frames, T);
    cursor();
    if (force || Math.abs(T - fieldAt) >= 6 * 60e3 || !playing) { fieldAt = T; scene(); }
  }
  range.addEventListener('input', () => { play(false); go(span()[0] + Number(range.value) * 60e3); });
  function play(on) {
    if (on === playing) return;
    playing = on;
    const b = $('.m3-play');
    b.innerHTML = ico(on ? 'pause' : 'play', 1);
    b.setAttribute('aria-label', on ? 'Atura' : 'Reprodueix les hores');
    if (on && T >= span()[1] - 60e3) go(span()[0], true);
    if (!on && set) go(T, true);
  }
  $('.m3-play').addEventListener('click', () => play(!playing));

  const setsEl = $('.m3-sets');
  setsEl.innerHTML = sets.map((s) => `<button type="button" data-s="${esc(s.key)}" aria-pressed="false"><b>${esc(s.name)}</b>${s.sub ? `<span>${esc(s.sub)}</span>` : ''}</button>`).join('');
  const cache = new Map();
  function peak(k) {
    if (!k) return null;
    const key = k === 'vent' ? 'g' : 'r', best = { v: 0, t: null };
    for (const f of set.frames) {
      if (motor.sol(new Date(f.t)).alt < 3) continue; // de dia, que s'hi vegi
      const q = Object.values(f.st).map((s) => s[key]).filter((v) => v != null), v = q.length ? (key === 'g' ? Math.max(...q) : q.reduce((n, x) => n + x, 0) / q.length) : 0;
      if (v > best.v) { best.v = v; best.t = f.t; }
    }
    return best.t;
  }
  async function use(key, t) {
    const def = sets.find((s) => s.key === key);
    if (!def) return;
    play(false);
    for (const b of setsEl.children) b.setAttribute('aria-pressed', b.dataset.s === key);
    let d = cache.get(key);
    if (def.live && (X || xMal)) altres();
    if (!d) {
      try { d = await def.load(); } catch (e) { console.error(e); }
      if (!d?.frames?.length) { now.firstChild.textContent = 'Sense dades'; now.lastChild.textContent = 'Torna-ho a provar d’aquí a una estona'; for (const b of setsEl.children) b.setAttribute('aria-pressed', b.dataset.s === set?.key); return; }
      if (def.keep !== false) cache.set(key, d);
    }
    set = { ...def, ...d };
    if (sel && !list().some((s) => s.id === sel) && !xs.some((s) => s.id === sel)) { sel = null; card.hidden = true; root.classList.remove('has-card'); }
    const [a, b] = span();
    range.max = String(Math.round((b - a) / 60e3));
    legKey = '';
    // Una ventada o una nevada s'obren a la seva capa i a l'hora més forta
    if (def.layer && t == null) mark(def.layer);
    go(t ?? d.at ?? set.now ?? peak(def.layer) ?? a + 13 * H, true);
    drawTrack();
  }
  setsEl.addEventListener('click', (e) => { const k = e.target.closest('[data-s]')?.dataset.s; if (k) use(k); });

  function mark(k) {
    layer = k;
    legKey = '';
    root.dataset.layer = k;
    for (const e of els.values()) e.w = 0;
    for (const b of root.querySelectorAll('[data-l]')) b.setAttribute('aria-pressed', b.dataset.l === k);
  }
  function setLayer(k) {
    mark(k);
    if (set) { scene(); drawTrack(); }
  }
  $('.m3-lay').addEventListener('click', (e) => { const k = e.target.closest('[data-l]')?.dataset.l; if (k) setLayer(k); });
  $('.m3-tools').addEventListener('click', (e) => {
    const t = e.target.closest('[data-t]')?.dataset.t;
    if (!t) return;
    if (t === 'volta') { if (tour) stopTour(); else startTour(); return; }
    stopTour();
    if (t === 'captura') captura.obre();
    else if (t === 'mes') cam.zoomBy(0.62);
    else if (t === 'menys') cam.zoomBy(1.6);
    else if (t === 'dalt') cam.to(cam.state.pitch > 70 ? { pitch: 24 } : { pitch: 86, dist: Math.max(cam.state.dist, 26000) }, 900);
  });
  // Comandament de girar i inclinar: mentre es prem, la càmera es mou; amb un toc curt, un pas
  const gira = $('.m3-gira');
  let gt = null;
  const passa = (a, p) => cam.turnBy(a * 22.5, p * 9);
  gira.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-g]');
    if (!b || e.button) return;
    const [a, p] = b.dataset.g.split(' ').map(Number);
    stopTour();
    b.setPointerCapture(e.pointerId);
    gt = { a, p, t: performance.now(), az: cam.state.az, pitch: cam.state.pitch };
    cam.gira(a * 48, p * 26);
  });
  const deixa = () => {
    if (!gt) return;
    const g = gt, c = cam.state;
    gt = null;
    cam.stop();
    if (performance.now() - g.t < 220) cam.to({ az: g.az + g.a * 22.5, pitch: clamp(g.pitch + g.p * 9, 6, 88), x: c.x, y: c.y }, 380);
  };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) gira.addEventListener(t, deixa);
  gira.addEventListener('click', (e) => {
    if (e.target.closest('[data-t=nord]')) { stopTour(); cam.to({ az: 0 }, 600); return; }
    const b = e.target.closest('[data-g]');
    if (b && e.detail === 0) passa(...b.dataset.g.split(' ').map(Number)); // amb el teclat
  });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') {
    if (cap) { captura.tanca(); return; }
    stopTour(); if (sel || spot) { clearSpot(); select(null); } } });

  // ---- bucle: només dibuixa quan alguna cosa es mou ----
  let last = 0, seen = true;
  new IntersectionObserver((e) => { seen = e[0].isIntersecting; }).observe(root);
  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (!seen || document.hidden) { last = t; return; }
    const dt = Math.min(0.06, (t - last) / 1000 || 0);
    const st = motor.estat, live = !still && (st.wind || st.rain > 0);
    if (playing) {
      const [a, b] = span();
      go(T + dt * (b - a > 30 * H ? 2.4 : 1.5) * H);
      if (T >= b) play(false);
    }
    if (G2 && !cam.busy && calG2() && vella()) scene();
    if (!dirty && !live && !playing) { last = t; return; }
    dirty = false;
    last = t;
    motor.render(live ? dt : 0);
    layout();
    cap?.pinta();
  }
  let raf = 0;
  const mida = () => { if (cap) { cap.mida(); return; } root.style.setProperty('--tb', `${$('.m3-time').offsetHeight}px`); motor.resize(); for (const e of els.values()) e.w = 0; drawTrack(); dirty = true; };
  new ResizeObserver(mida).observe(root);

  // ---- captures: la imatge per a xarxes del que es veu (només a l'estudi) ----
  const TITOL = { temp: 'Temperatura', vent: 'Ratxes de vent', pluja: 'Pluja acumulada', neu: 'Neu' };
  function peu() {
    const c = cam.state, lluny = !(c.x > BB[0] && c.x < BB[2] && c.y > BB[1] && c.y < BB[3]) || c.dist > 26000, fc = cur?.fc || set.fc, temps = layer !== 'relleu' && layer !== 'neu';
    return `Terreny: ICGC${lluny ? ', IGN i Govern d’Andorra (CC BY 4.0), IGN-F' : ' (CC BY 4.0)'} i Copernicus${xList().length && xViu() ? '. Dades: Meteocadí i Meteocat' : ''}${temps && fc ? '. Previsió: Open-Meteo' : ''}`;
  }
  const captura = opts.captura && creaCaptura({
    root, cv, labs, motor, cam, ico,
    dibuixa: () => { motor.render(0); layout(); },
    etiquetes: () => [...els].filter(([, e]) => e.b.style.display !== 'none' && !e.b.classList.contains('is-dot')).map(([k, e]) => ({ k, e, sel: k === sel })),
    text() {
      const { day, h, m } = local(T), n = dayName(day), quan = `${n[0].toUpperCase()}${n.slice(1)} ${dayMonth(day)}, ${h}.${String(Math.floor(m / 10) * 10).padStart(2, '0')} h`;
      const fix = layer === 'relleu' || layer === 'neu', nostra = list().some((s) => { const e = els.get(s.id); return e && e.b.style.display !== 'none'; });
      return { titol: TITOL[layer] || opts.title, quan: fix ? '' : `${quan}${cur?.fc || set.fc ? ', previsió' : ''}`, frase: fix || nostra ? say.textContent : '', escala: escala(), peu: peu() };
    },
    nom() { const { day, h, m } = local(T); return `meteocadi-3d-${layer}-${day}-${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}`; },
    obert(c) { stopTour(); play(false); cap = c; for (const e of els.values()) e.w = 0; if (!c) mida(); dirty = true; },
    brut: () => { dirty = true; },
  });

  setLayer(layer);
  await use(opts.start?.set || sets[0].key, opts.start?.t);
  for (const s of sets) if (!set) await use(s.key); // si no arriben les dades d'ara, el dia desat més nou
  $('.m3-load').remove();
  const zona = Promise.all([opts.zones && amplia().catch((e) => console.warn('zona', e)), altres()]);
  if (!opts.manual) raf = requestAnimationFrame(frame);
  return { motor, cam, zona, captura, use, setLayer, select, go, play, tap, home, draw(dt = 0) { motor.render(dt); layout(); }, get state() { return { set: set?.key, layer, T, sel }; }, get span() { return span(); }, snow(mode, c) { snowMode = mode; if (c) cota = c; legKey = ''; scene(); } };
}
