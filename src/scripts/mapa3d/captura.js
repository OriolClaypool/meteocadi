// Mapa 3D · captures per a xarxes (/estudi/3d): el mapa es posa a la forma de la imatge i s'hi pot continuar movent, girant i
// apropant; el que es veu és el que es desa. El llenç treballa a la mida lògica de la imatge (w × h, mitja mida de la final) i la
// pantalla l'ensenya encongit. A sobre, un segon llenç hi dibuixa les etiquetes, el títol, l'escala i el peu: és el mateix dibuix
// per a la vista prèvia i per a la imatge, així no poden sortir diferents.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const UI = "'Geist Variable', system-ui, sans-serif", CAP = "'Schibsted Grotesk Variable', system-ui, sans-serif";
// dalt i baix: marges on Instagram posa el seu a sobre (com a les altres imatges de l'estudi)
export const FORMES = {
  pantalla: { nom: 'Com es veu' },
  historia: { nom: 'Història', mida: '9:16', w: 540, h: 960, dalt: 122, baix: 112 },
  post: { nom: 'Publicació', mida: '4:5', w: 540, h: 675 },
  ample: { nom: 'Horitzontal', mida: '16:9', w: 960, h: 540 },
};
const CLAU = 'meteocadi-3d-captura';

export function creaCaptura({ root, cv, labs, motor, cam, ico, dibuixa, etiquetes, text, nom, obert, brut }) {
  const sobre = document.createElement('canvas');
  sobre.className = 'm3-sobre';
  labs.before(sobre);
  const bar = document.createElement('div');
  bar.className = 'm3-capbar';
  bar.dataset.ui = 'panel';
  bar.hidden = true;
  bar.innerHTML = `<div class="m3-formes" role="group" aria-label="Forma de la imatge">${Object.entries(FORMES).map(([k, f]) => `<button type="button" data-f="${k}" aria-pressed="false"><i class="is-${k}" aria-hidden="true"></i><span>${f.nom}${f.mida ? ` <small>${f.mida}</small>` : ''}</span></button>`).join('')}</div>
<div class="m3-fes"><button type="button" data-a="desa">Descarrega</button><button type="button" data-a="envia" hidden>Comparteix</button><button type="button" data-a="tanca" aria-label="Torna al mapa">${ico('tanca')}</button></div><p role="status"></p>`;
  root.append(bar);
  const avis = bar.querySelector('p'), botons = [...bar.querySelectorAll('.m3-fes button')];
  const logo = new Image();
  logo.src = '/imatges/logo-256.png';
  logo.onload = () => brut();
  const pot = (() => { try { return !!navigator.canShare?.({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] }); } catch { return false; } })();
  bar.querySelector('[data-a=envia]').hidden = !pot;
  let forma = 'pantalla', w = 0, h = 0, s = 1, on = false, ocupat = false, llesta = null, aspecte = 1, surt = null;
  try { if (FORMES[localStorage.getItem(CLAU)]) forma = localStorage.getItem(CLAU); } catch { /* sense memòria */ }
  const mides = document.createElement('canvas').getContext('2d');

  // ---- composició: on va cada cosa ----
  const lletra = (c, px, pes, f = UI) => { c.font = `${pes} ${px}px ${f}`; };
  function linies(c, t, max) {
    const o = [];
    for (const p of t.split(' ')) { const q = o.length ? `${o[o.length - 1]} ${p}` : p; if (o.length && c.measureText(q).width <= max) o[o.length - 1] = q; else o.push(p); }
    return o;
  }
  function composa(c) {
    const f = FORMES[forma], t = text(), u = clamp(Math.min(w, h) / 540, 0.8, 1.5), m = 26 * u, W = w - 2 * m, o = { u, m, dalt: [], x1: m };
    let y = f.dalt ?? m;
    const posa = (str, px, pes, font, salt, color) => {
      if (!str) return;
      lletra(c, px * u, pes, font);
      // Si no hi cap en una línia, cada frase a la seva
      const t = str.replace(/(\d) (m|mm|km\/h|h)\b/g, '$1\u00a0$2'), parts = c.measureText(t).width > W ? t.split(/(?<=\.) /) : [t];
      for (const l of parts.flatMap((q) => linies(c, q, W))) { y += px * u * salt; o.dalt.push({ l, y: y - px * u * 0.26, px: px * u, pes, font, color }); o.x1 = Math.max(o.x1, m + c.measureText(l).width); }
    };
    posa(t.titol, 34, 750, CAP, 1.1, '#fff');
    y += 2 * u;
    posa(t.quan, 16.5, 500, UI, 1.35, '#fff');
    posa(t.frase, 16.5, 400, UI, 1.35, '#dce6f0');
    o.y1 = y;
    // Peu: la marca i l'escala a la mateixa línia, i els crèdits a sota
    lletra(c, 9.5 * u, 400);
    o.cred = linies(c, t.peu, W);
    const base = h - (f.baix ?? 18 * u);
    o.credY = o.cred.map((_, i) => base - (o.cred.length - 1 - i) * 12.5 * u);
    o.marca = base - o.cred.length * 12.5 * u - 9 * u;
    if (t.escala) {
      const n = t.escala.bands.length, bw = Math.min(32 * u, (W - 190 * u) / n);
      o.escala = { ...t.escala, bw, x: w - m - bw * n, y: o.marca - 24 * u };
    }
    o.y0 = o.marca - 34 * u;
    return o;
  }

  function rodo(c, x, y, a, b, r) { c.beginPath(); c.roundRect(x, y, a, b, r); c.fill(); }
  function etiqueta(c, { k, e, sel }, capa) {
    const x = e.x, y = e.y;
    if (k.startsWith('p:')) {
      if (capa) return;
      const t = e.b.textContent, cim = !!e.b.querySelector('svg');
      lletra(c, 13, e.b.classList.contains('is-poble') ? 400 : 500);
      const a = c.measureText(t).width, x0 = x - (a + (cim ? 13 : 0)) / 2, b = y - 5 - e.h / 2;
      c.save();
      c.shadowColor = '#0c1828'; c.shadowBlur = 5 * c.getTransform().a;
      c.fillStyle = '#fff';
      for (let i = 0; i < 2; i++) { // dues passades: l'ombra ha de fer prou contrast sobre la neu
        if (cim) { c.beginPath(); c.moveTo(x0 + 4.5, b - 4.5); c.lineTo(x0 + 9, b + 3); c.lineTo(x0, b + 3); c.fill(); }
        c.fillText(t, x0 + (cim ? 13 : 0), b + 4.5);
      }
      c.restore();
      return;
    }
    if (k === 'spot') {
      if (!capa) { c.fillStyle = '#fff'; c.fillRect(x - 1, y - 27, 2, 27); punt(c, x, y, '#fff'); return; }
      const q = e.b.querySelector('b'), g = q.querySelector('em')?.textContent || '', t = q.firstChild.textContent.trim();
      lletra(c, 15, 700); const b = g ? c.measureText(g).width + 7 : 0;
      lletra(c, 15, 600); const a = c.measureText(t).width, x0 = x - (a + b + 20) / 2;
      c.fillStyle = '#fff'; rodo(c, x0, y - 56, a + b + 20, 30, 8);
      c.fillStyle = '#0c1828'; c.fillText(t, x0 + 10, y - 35.8);
      lletra(c, 15, 700); c.fillText(g, x0 + 17 + a, y - 35.8);
      return;
    }
    const alt = e.b.classList.contains('is-x'), prop = root.classList.contains('is-near') && !alt, ph = alt ? 22 : 26, y1 = y - e.stem, color = alt ? '#ffd166' : '#fff';
    if (!capa) {
      if (prop) { const g = c.createLinearGradient(0, y1, 0, y); g.addColorStop(0, '#fff'); g.addColorStop(1, '#fff0'); c.fillStyle = g; } else c.fillStyle = color;
      c.fillRect(x - (alt ? 0.75 : 1), y1, alt ? 1.5 : 2, e.stem);
      if (!prop) punt(c, x, y, color, alt);
      return;
    }
    const n = e.b.querySelector('.n'), v = e.b.querySelector('b'), px = alt ? 12 : 13, pv = alt ? 13 : 14.5;
    const tn = n.offsetWidth ? n.textContent : '', tv = v?.offsetWidth ? v.textContent.trim() : '', fletxa = tv && v.querySelector('path')?.getAttribute('transform');
    lletra(c, px, alt ? 450 : 500); const an = tn ? c.measureText(tn).width + (alt ? 13 : 17) : 0;
    lletra(c, pv, 650); const nv = tv ? c.measureText(tv).width : 0, av = tv ? Math.max(alt ? 32 : 40, nv + (fletxa ? 17 : 0) + (alt ? 12 : 16)) : 0, x0 = x - (an + av) / 2, mig = y1 - ph / 2;
    c.save();
    c.beginPath(); c.roundRect(x0, y1 - ph, an + av, ph, 7); c.clip();
    c.fillStyle = sel ? '#fff' : alt ? 'rgb(12 24 40 / .78)' : 'rgb(12 24 40 / .9)'; c.fillRect(x0, y1 - ph, an + av, ph);
    if (tv) { c.fillStyle = v.style.background; c.fillRect(x0 + an, y1 - ph, av, ph); }
    c.restore();
    if (tn) { c.fillStyle = sel ? '#0c1828' : '#fff'; lletra(c, px, alt ? 450 : 500); c.fillText(tn, x0 + (alt ? 7 : 9), mig + px * 0.35); }
    if (tv) {
      c.fillStyle = v.style.color || '#0c1828';
      let q = x0 + an + (av - nv - (fletxa ? 17 : 0)) / 2;
      if (fletxa) {
        c.save(); c.translate(q + 6.5, mig); c.rotate((parseFloat(fletxa.slice(7)) * Math.PI) / 180); c.scale(1.08, 1.08);
        c.beginPath(); c.moveTo(0, -5.2); c.lineTo(3.6, 4); c.lineTo(0, 2); c.lineTo(-3.6, 4); c.fill(); c.restore();
        q += 17;
      }
      lletra(c, pv, 650); c.fillText(tv, q, mig + pv * 0.35);
    }
  }
  function punt(c, x, y, color, rombe) {
    c.save();
    c.translate(x, y);
    if (rombe) c.rotate(Math.PI / 4);
    for (const [r, f] of [[5.5, 'rgb(9 19 33 / .5)'], [4, color]]) { c.fillStyle = f; c.beginPath(); if (rombe) c.rect(-r, -r, 2 * r, 2 * r); else c.arc(0, 0, r, 0, 7); c.fill(); }
    c.restore();
  }

  function dibuix(c) {
    const o = composa(c), { u, m } = o;
    c.textBaseline = 'alphabetic';
    // Ombra suau a dalt i a baix, perquè el text es llegeixi també sobre la neu
    for (const [a, b] of [[0, o.y1 + 70 * u], [h, o.y0 - 60 * u]]) {
      const g = c.createLinearGradient(0, a, 0, b);
      g.addColorStop(0, 'rgb(9 19 33 / .82)'); g.addColorStop(0.55, 'rgb(9 19 33 / .46)'); g.addColorStop(1, 'rgb(9 19 33 / 0)');
      c.fillStyle = g; c.fillRect(-1, Math.min(a, b) - 1, w + 2, Math.abs(b - a) + 2);
    }
    const l = etiquetes().sort((a, b) => a.sel - b.sel);
    for (const capa of [0, 1]) for (const e of l) etiqueta(c, e, capa);
    for (const q of o.dalt) { lletra(c, q.px, q.pes, q.font); c.fillStyle = q.color; c.fillText(q.l, m, q.y); }
    const r = 24 * u;
    if (logo.naturalWidth) c.drawImage(logo, m, o.marca - 19 * u, r, r);
    lletra(c, 18 * u, 700, CAP); c.fillStyle = '#fff'; c.fillText('meteocadi.cat', m + r + 8 * u, o.marca);
    const e = o.escala;
    if (e) {
      e.bands.forEach(([, color], i) => { c.fillStyle = color; c.fillRect(e.x + i * e.bw, e.y + 6 * u, e.bw + 0.5, 9 * u); });
      c.fillStyle = '#fff'; lletra(c, 11 * u, 500);
      e.bands.forEach(([t], i) => c.fillText(t, e.x + i * e.bw, e.y + 27 * u));
      lletra(c, 10.5 * u, 400); c.textAlign = 'right'; c.fillText(e.unitat, w - m, e.y + 1 * u); c.textAlign = 'left';
    }
    c.fillStyle = 'rgb(255 255 255 / .78)'; lletra(c, 9.5 * u, 400);
    o.cred.forEach((t, i) => c.fillText(t, m, o.credY[i]));
  }

  // ---- pantalla ----
  const api = {
    // Trossos de la imatge que les etiquetes no han de tapar
    caixes() { const o = composa(mides); return [[0, 0, o.x1 + 10, o.y1 + 6], [0, o.y0, w, h]]; },
    mida,
    pinta() {
      const k = s * (devicePixelRatio || 1), W = Math.ceil(w * k), H = Math.ceil(h * k);
      if (sobre.width !== W || sobre.height !== H) { sobre.width = W; sobre.height = H; }
      const c = sobre.getContext('2d');
      c.setTransform(k, 0, 0, k, 0, 0);
      c.clearRect(0, 0, w, h);
      dibuix(c);
    },
  };
  // Una imatge més estreta que la pantalla deixaria fora mig mapa: la càmera se n'allunya una mica, i hi torna en sortir
  function enquadra(a) {
    const k = (aspecte / a) ** 0.45;
    aspecte = a;
    if (Math.abs(k - 1) > 0.03) cam.set({ dist: cam.state.dist * k });
  }
  function mida() {
    const f = FORMES[forma], W = root.clientWidth, H = root.clientHeight - bar.offsetHeight;
    [w, h] = f.w ? [f.w, f.h] : [W, H];
    enquadra(w / h);
    const p = f.w ? 14 : 0;
    s = Math.min((W - 2 * p) / w, (H - 2 * p) / h);
    for (const e of [cv, labs, sobre]) Object.assign(e.style, { width: `${w}px`, height: `${h}px`, left: `${(W - w * s) / 2}px`, top: `${(H - h * s) / 2}px`, transformOrigin: '0 0', transform: `scale(${s})` });
    motor.fixa(clamp(s * (devicePixelRatio || 1), 0.5, 2));
    for (const b of bar.querySelectorAll('[data-f]')) b.setAttribute('aria-pressed', b.dataset.f === forma);
    brut();
  }
  function obre() {
    if (on) return;
    on = true;
    bar.hidden = false;
    root.classList.add('is-cap');
    aspecte = cv.clientWidth / cv.clientHeight;
    const entrada = aspecte;
    surt = () => enquadra(entrada);
    obert(api);
    mida();
    root.focus({ preventScroll: true });
  }
  function tanca() {
    if (!on || ocupat) return;
    on = false;
    bar.hidden = true;
    avis.textContent = '';
    root.classList.remove('is-cap');
    for (const e of [cv, labs, sobre]) e.removeAttribute('style');
    motor.fixa(0);
    surt();
    obert(null);
  }

  // ---- imatge ----
  const espera = () => new Promise((r) => requestAnimationFrame(r));
  async function fes() {
    // Com a mínim 1080 píxels de costat curt, i sense passar del que el navegador pot dibuixar
    const k = Math.min(Math.max(2, 1080 / Math.min(w, h)), 3840 / Math.max(w, h));
    await document.fonts.ready;
    motor.fixa(k);
    // La foto de prop i el terreny que encara no han arribat: s'esperen una estona
    for (const t = performance.now(); ;) { dibuixa(); if (!motor.falten || performance.now() - t > 5000) break; await espera(); }
    dibuixa();
    const out = document.createElement('canvas'), c = out.getContext('2d');
    out.width = Math.round(w * k); out.height = Math.round(h * k);
    c.drawImage(cv, 0, 0, out.width, out.height);
    c.setTransform(k, 0, 0, k, 0, 0);
    dibuix(c);
    const b = await new Promise((r) => out.toBlob(r, 'image/jpeg', 0.94));
    if (!b) throw new Error('imatge');
    return new File([b], `${nom()}-${forma}.jpg`, { type: 'image/jpeg' });
  }
  async function accio(a) {
    if (ocupat) return;
    ocupat = true;
    for (const b of botons) b.disabled = true;
    avis.textContent = 'Preparant la imatge';
    let fi = '';
    try {
      const f = a === 'envia' && llesta && performance.now() - llesta.t < 15000 ? llesta.f : await fes();
      llesta = null;
      if (a === 'envia') {
        try { await navigator.share({ files: [f] }); } catch (e) {
          // Si la imatge ha trigat massa, el navegador demana un altre toc: ja la té feta
          if (e.name === 'NotAllowedError') { llesta = { f, t: performance.now() }; fi = 'Ja està feta: torna a prémer Comparteix'; } else if (e.name !== 'AbortError') throw e;
        }
      } else {
        const l = document.createElement('a'), url = URL.createObjectURL(f);
        l.href = url; l.download = f.name; l.click();
        setTimeout(() => URL.revokeObjectURL(url), 60e3);
        fi = 'Imatge descarregada';
      }
    } catch (e) { console.error('[captura 3d]', e); fi = 'No s’ha pogut fer la imatge. Torna-ho a provar'; }
    ocupat = false;
    for (const b of botons) b.disabled = false;
    avis.textContent = fi;
    mida();
  }
  bar.addEventListener('click', (e) => {
    const f = e.target.closest('[data-f]')?.dataset.f, a = e.target.closest('[data-a]')?.dataset.a;
    if (f && !ocupat) { forma = f; llesta = null; avis.textContent = ''; try { localStorage.setItem(CLAU, f); } catch { /* sense memòria */ } mida(); }
    if (a === 'tanca') tanca();
    else if (a) accio(a);
  });
  root.addEventListener('pointerdown', (e) => { if (on && !bar.contains(e.target)) { llesta = null; avis.textContent = ''; } });
  return { obre, tanca, fes, forma(f) { forma = f; mida(); } };
}
