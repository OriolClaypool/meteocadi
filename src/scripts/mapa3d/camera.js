// Càmera del mapa 3D: moure's pel terreny amb el ratolí, el dit o el teclat, i vols d'un lloc a l'altre.
// La càmera mira sempre un punt del terreny (x, y) des d'una distància (dist), un rumb (az, graus des del nord) i una
// inclinació (pitch, graus per sota de l'horitzó). El motor (motor.js) només en rep la posició.
//
// Ratolí: arrossegar mou el mapa; amb el botó dret o el del mig (o Maj, o Ctrl) gira i inclina; la roda apropa cap al cursor.
// Dits: un mou el mapa; dos l'apropen i el giren, i si pugen o baixen junts, l'inclinen.
// Teclat (amb el focus al mapa): fletxes, + i -, i Maj amb les fletxes per girar i inclinar.
const RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => ((a % 360) + 360) % 360;
const turn = (a, b) => ((((b - a) % 360) + 540) % 360) - 180; // el gir més curt d'a cap a b
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

// Rectangles on pot ser el punt que es mira perquè sempre hi hagi terreny a m metres a la rodona. caixes: rectangles que es toquen
export function marges(caixes, m) {
  const eix = (k) => [...new Set(caixes.flatMap((b) => [b[k], b[k + 2]]))].sort((a, b) => a - b), X = eix(0), Y = eix(1), R = [];
  const ple = (x, y) => caixes.some((b) => x > b[0] && x < b[2] && y > b[1] && y < b[3]);
  const P = Y.slice(1).map((y, j) => X.slice(1).map((x, i) => ple((x + X[i]) / 2, (y + Y[j]) / 2)));
  for (let j = 0; j < P.length; j++) for (let i = 0; i < P[0].length; i++) {
    // Tots els rectangles plens que comencen en aquesta cantonada i no es poden allargar més cap a l'est
    let w = P[0].length;
    for (let h = j; h < P.length && P[h][i]; h++) {
      let n = i;
      while (n < w && P[h][n]) n++;
      w = n;
      R.push([X[i], Y[j], X[w], Y[h + 1]]);
    }
  }
  const dins = (a, b) => a !== b && a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
  return R.filter((a) => !R.some((b) => dins(a, b))).map((b) => [b[0] + m, b[1] + m, b[2] - m, b[3] - m]).filter((b) => b[2] > b[0] && b[3] > b[1]);
}

export function createCamera(el, motor, { bounds, start, fov = 38, minDist = 1500, maxDist = 60000, onMove, onTap, onUser } = {}) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cam = { az: 0, pitch: 25, dist: 20000, ...start };
  let rects = typeof bounds[0] === 'number' ? [bounds] : bounds; // on pot ser el punt que es mira: un o més rectangles que es toquen
  const EX = motor.EX || 1; // exageració vertical del motor
  let z = motor.altitude(cam.x, cam.y) || 0;
  let fly = null, spin = 0, tilt = 0, vel = null, raf = 0, last = 0;

  // La càmera no travessa mai el terreny: si hi queda massa a prop, s'aixeca
  function apply() {
    if (!rects.some((r) => cam.x >= r[0] && cam.x <= r[2] && cam.y >= r[1] && cam.y <= r[3])) {
      const [x, y] = rects.map((r) => [clamp(cam.x, r[0], r[2]), clamp(cam.y, r[1], r[3])]).sort((a, b) => Math.hypot(a[0] - cam.x, a[1] - cam.y) - Math.hypot(b[0] - cam.x, b[1] - cam.y))[0];
      cam.x = x; cam.y = y;
    }
    cam.dist = clamp(cam.dist, minDist, maxDist);
    cam.az = wrap(cam.az);
    cam.pitch = clamp(cam.pitch, 6, 88);
    let pitch = cam.pitch;
    for (let k = 0; k < 24; k++) {
      const h = Math.cos(pitch * RAD) * cam.dist, a = cam.az * RAD;
      const cx = cam.x - Math.sin(a) * h, cy = cam.y - Math.cos(a) * h;
      let low = -Infinity;
      for (const f of [1, 0.85, 0.7]) {
        const g = motor.altitude(cam.x + (cx - cam.x) * f, cam.y + (cy - cam.y) * f);
        if (g != null) low = Math.max(low, (g + clamp(cam.dist * 0.08, 75, 120) - z) * EX - Math.sin(pitch * RAD) * cam.dist * f);
      }
      if (low <= 0) break;
      pitch += 1.5;
    }
    motor.camera({ x: cam.x, y: cam.y, z, az: cam.az, pitch: Math.min(88, pitch), dist: cam.dist, fov });
    onMove?.(cam);
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    let more = false;
    if (pinched) pinch();
    if (fly) {
      const t = clamp((now - fly.t0) / fly.ms, 0, 1), k = ease(t);
      cam.x = fly.a.x + (fly.b.x - fly.a.x) * k;
      cam.y = fly.a.y + (fly.b.y - fly.a.y) * k;
      cam.az = fly.a.az + turn(fly.a.az, fly.b.az) * k;
      cam.pitch = fly.a.pitch + (fly.b.pitch - fly.a.pitch) * k;
      cam.dist = Math.exp(Math.log(fly.a.dist) + Math.log(fly.b.dist / fly.a.dist) * k) + fly.lift * Math.sin(Math.PI * k);
      if (t >= 1) { const done = fly.done; fly = null; done?.(true); } else more = true;
    } else if (spin || tilt) {
      cam.az += spin * dt;
      cam.pitch = clamp(cam.pitch + tilt * dt, 6, 88);
      more = true;
    } else if (vel) {
      const f = Math.exp(-dt * 5);
      cam.x += vel[0] * dt; cam.y += vel[1] * dt; cam.az += vel[2] * dt;
      vel = vel.map((v) => v * f);
      if (Math.hypot(vel[0], vel[1]) > cam.dist * 0.004 || Math.abs(vel[2]) > 0.4) more = true;
      else vel = null;
    }
    // L'altura del punt que es mira segueix el terreny a poc a poc, perquè la vista no faci salts a les carenes
    const g = motor.altitude(cam.x, cam.y);
    if (g != null) {
      z += (g - z) * (1 - Math.exp(-dt * 6));
      if (Math.abs(g - z) > 2) more = true;
    }
    apply();
    if (more) tick();
  }
  function tick() {
    if (raf) return;
    if (!last || performance.now() - last > 100) last = performance.now() - 16;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    if (fly) { const done = fly.done; fly = null; done?.(false); }
    spin = tilt = 0;
    vel = null;
  }
  const user = () => { stop(); onUser?.(); };

  // Metres de terreny per píxel al centre de la vista
  const mpp = () => (2 * Math.tan((fov * RAD) / 2) * cam.dist) / Math.max(1, motor.canvas.clientHeight);
  // Quan s'arrossega, el tros de terreny que s'ha agafat segueix el cursor: si és lluny, un píxel hi fa més metres
  let grab = null;
  function hold([sx, sy]) {
    const p = motor.pick(sx, sy), h = Math.cos(cam.pitch * RAD) * cam.dist, a = cam.az * RAD;
    grab = null;
    if (!p) return;
    const flat = Math.hypot(p.x - (cam.x - Math.sin(a) * h), p.y - (cam.y - Math.cos(a) * h)), dz = (z - p.z) * EX + Math.sin(cam.pitch * RAD) * cam.dist, d = Math.hypot(flat, dz);
    grab = { k: clamp(d / cam.dist, 0.4, 1.7), sin: dz / d };
  }
  function pan(dx, dy) {
    const m = mpp() * (grab?.k ?? 1), a = cam.az * RAD, up = (dy * m) / Math.max(0.28, grab?.sin ?? Math.sin(cam.pitch * RAD)), side = -dx * m;
    cam.x += side * Math.cos(a) + up * Math.sin(a);
    cam.y += -side * Math.sin(a) + up * Math.cos(a);
    return [side * Math.cos(a) + up * Math.sin(a), -side * Math.sin(a) + up * Math.cos(a)];
  }
  // Apropa o allunya mantenint sota el cursor el mateix punt del terreny
  function zoom(f, sx, sy) {
    const d = clamp(cam.dist * f, minDist, maxDist), k = 1 - d / cam.dist;
    if (sx != null) {
      const p = motor.pick(sx, sy);
      if (p && Math.hypot(p.x - cam.x, p.y - cam.y) < cam.dist * 1.6) { cam.x += (p.x - cam.x) * k; cam.y += (p.y - cam.y) * k; }
    }
    cam.dist = d;
  }

  // ---- ratolí i dits ----
  const pts = new Map();
  let hit = null, mode = '', moved = 0, down = null, two = null, pinched = false, trail = [];
  // Punt del llenç, encara que es vegi a una altra mida (mode de captura)
  const at = (e) => { const c = motor.canvas, r = c.getBoundingClientRect(), k = c.clientWidth / r.width || 1; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; };
  const pair = () => {
    const [a, b] = [...pts.values()];
    return { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]), a: Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD };
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('[data-ui]')) return;
    hit = e.target;
    try { el.setPointerCapture(e.pointerId); } catch { /* un punter que ja no hi és */ }
    pts.set(e.pointerId, at(e));
    user();
    trail = [];
    if (pts.size === 1) {
      mode = e.button === 2 || e.button === 1 || e.shiftKey || e.ctrlKey || e.metaKey ? 'turn' : 'pan';
      moved = 0;
      down = { t: performance.now(), p: at(e), button: e.button };
      if (mode === 'pan') hold(down.p);
    } else if (pts.size === 2) {
      mode = 'two';
      grab = null;
      two = { ...pair(), tilt: null, y: [...pts.values()].map((f) => f[1]) };
      moved = 99;
    }
    el.dataset.drag = mode;
  });
  el.addEventListener('pointermove', (e) => {
    const p0 = pts.get(e.pointerId);
    if (!p0) return;
    const p = at(e), dx = p[0] - p0[0], dy = p[1] - p0[1];
    pts.set(e.pointerId, p);
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved < 5) return;
    if (mode === 'pan') trail.push([performance.now(), ...pan(dx, dy), 0]);
    else if (mode === 'turn') {
      cam.az += dx * 0.32;
      cam.pitch += dy * 0.22;
      trail.push([performance.now(), 0, 0, dx * 0.32]);
    } else if (mode === 'two') pinched = true; // es mira un cop per imatge, amb els dos dits ja al seu lloc
    tick();
  });
  function pinch() {
    pinched = false;
    if (mode !== 'two' || pts.size !== 2) return;
    const q = pair(), da = turn(two.a, q.a), k = q.d / two.d, my = q.cy - two.cy;
    // Els dos dits avall o amunt, sense obrir-se ni girar: inclinen la vista
    if (two.tilt == null) {
      const [u, v] = [...pts.values()].map((f, i) => f[1] - two.y[i]);
      if (u * v > 0 && Math.min(Math.abs(u), Math.abs(v)) > 7 && Math.abs(k - 1) < 0.12) two.tilt = true;
      else if (Math.abs(k - 1) > 0.07 || Math.abs(da) > 7 || Math.abs(q.cx - two.cx) > 12) two.tilt = false;
      else return;
    }
    if (two.tilt) cam.pitch += my * 0.25;
    else {
      zoom(1 / k, q.cx, q.cy);
      cam.az -= da;
      pan(q.cx - two.cx, my);
    }
    two = { ...q, tilt: two.tilt };
  }
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size === 1) { mode = 'pan'; trail = []; hold([...pts.values()][0]); return; }
    if (pts.size) return;
    el.dataset.drag = '';
    if (e.type !== 'pointercancel' && moved < 5 && down?.button === 0 && performance.now() - down.t < 600) onTap?.(...down.p, hit);
    // Inèrcia: la velocitat dels darrers 80 ms
    const now = performance.now(), rec = trail.filter((q) => now - q[0] < 80);
    if (!still && moved >= 5 && rec.length > 1) {
      const s = Math.max(0.016, (now - rec[0][0]) / 1000);
      vel = [1, 2, 3].map((i) => rec.reduce((n, q) => n + q[i], 0) / s);
      tick();
    }
    mode = '';
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('wheel', (e) => {
    if (e.target.closest('[data-ui]')) return;
    e.preventDefault();
    user();
    const d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    zoom(Math.exp(clamp(d, -240, 240) * (e.ctrlKey ? 0.008 : 0.0016)), ...at(e));
    tick();
  }, { passive: false });
  el.addEventListener('dblclick', (e) => {
    if (e.target.closest('[data-ui]')) return;
    const p = motor.pick(...at(e));
    if (p) to({ x: p.x, y: p.y, dist: cam.dist * 0.5 }, 700);
  });
  el.addEventListener('keydown', (e) => {
    if (e.target !== el) return;
    const s = 60, k = e.key;
    grab = null;
    if (e.shiftKey && k.startsWith('Arrow')) { user(); if (k === 'ArrowLeft') cam.az -= 10; else if (k === 'ArrowRight') cam.az += 10; else cam.pitch += k === 'ArrowUp' ? 5 : -5; }
    else if (k === 'ArrowLeft') { user(); pan(s, 0); }
    else if (k === 'ArrowRight') { user(); pan(-s, 0); }
    else if (k === 'ArrowUp') { user(); pan(0, s); }
    else if (k === 'ArrowDown') { user(); pan(0, -s); }
    else if (k === '+' || k === '=') { user(); zoom(0.8); }
    else if (k === '-') { user(); zoom(1.25); }
    else return;
    e.preventDefault();
    tick();
  });

  // Vol fins a una altra vista. Com més lluny, més s'enlaira pel camí. Resol cert si hi arriba i fals si s'interromp.
  function to(v, ms) {
    stop();
    const b = { ...cam, ...v };
    b.dist = clamp(b.dist, minDist, maxDist);
    const far = Math.hypot(b.x - cam.x, b.y - cam.y), sw = Math.abs(turn(cam.az, b.az));
    if (still) { Object.assign(cam, b); z = motor.altitude(b.x, b.y) ?? z; apply(); return Promise.resolve(true); }
    return new Promise((done) => {
      fly = { t0: performance.now(), ms: ms ?? clamp(900 + far * 0.09 + sw * 6, 900, 3600), a: { ...cam }, b, lift: Math.max(0, far * 0.55 - Math.max(cam.dist, b.dist) * 0.35), done };
      tick();
    });
  }

  z = motor.altitude(cam.x, cam.y) || 0;
  apply();
  return {
    get state() { return { ...cam }; },
    get busy() { return !!(fly || spin || tilt || pts.size); },
    to, stop, apply,
    bounds(r) { rects = r; },
    set(v) { stop(); Object.assign(cam, v); z = motor.altitude(cam.x, cam.y) ?? z; apply(); },
    zoomBy(f) { return to({ dist: cam.dist * f }, 350); },
    turnBy(da, dp = 0) { return to({ az: cam.az + da, pitch: clamp(cam.pitch + dp, 6, 88) }, 450); },
    // Gira a poc a poc al voltant del punt que es mira (graus per segon)
    // El mateix, però ho mana qui mira (comandament de girar): també inclina, i encara que demani menys moviment
    gira(az, pitch) { stop(); spin = az; tilt = pitch; tick(); },
    orbit(speed) { stop(); spin = still ? 0 : speed; tick(); },
  };
}
