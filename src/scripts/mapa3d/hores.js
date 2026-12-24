// Les dades del mapa 3D al llarg del temps. Tot acaba en la mateixa forma, una llista d'hores:
//   { t: mil·lisegons, st: { ID: { t, g, w, d, r, a } }, fz, cl, sn }
// Per estació: t temperatura (°C), g ratxa i w vent mitjà (km/h), d direcció (graus), r pluja de l'hora (mm) i a pluja
// acumulada des de mitjanit (mm). fz: cota de 0 °C (m), cl: núvols (0-1) i sn: cota de neu (m), només a la previsió.
const H = 3600e3;
const ok = (v) => (v == null || Number.isNaN(v) ? null : v);

// Mitjanit (hora de Madrid) d'un dia 'AAAA-MM-DD'
export function midnight(day) {
  const u = Date.parse(`${day}T00:00:00Z`);
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23' }).format(u));
  return u - h * H;
}
const HM = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function local(t) {
  const p = Object.fromEntries(HM.formatToParts(t).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, h: Number(p.hour), m: Number(p.minute) };
}

function accumulate(frames, ids) {
  const sum = {}, last = {};
  for (const f of frames) {
    const { day } = local(f.t - 1);
    for (const id of ids) {
      const s = f.st[id];
      if (!s) continue;
      if (last[id] !== day) { sum[id] = 0; last[id] = day; }
      if (s.r != null) sum[id] += s.r;
      if (s.a == null) s.a = s.r == null ? null : Math.round(sum[id] * 10) / 10;
    }
  }
  return frames;
}

// Un dia arxivat, hora a hora (/mapa/3d/dies/AAAA-MM-DD.json): { date, s: { ID: { t: [24], g, w, d, r } } }.
// El valor de les 13 h és el de la mitjana entre les 13 i les 14: es posa al mig, a dos quarts.
export function fromDay(j) {
  const t0 = midnight(j.date), out = [];
  for (let h = 0; h < 24; h++) {
    const st = {};
    for (const [id, v] of Object.entries(j.s)) {
      const s = { t: ok(v.t?.[h]), g: ok(v.g?.[h]), w: ok(v.w?.[h]), d: ok(v.d?.[h]), r: ok(v.r?.[h]) };
      if (Object.values(s).some((x) => x != null)) st[id] = s;
    }
    out.push({ t: t0 + (h + 0.5) * H, st });
  }
  return accumulate(out, Object.keys(j.s)).filter((f) => Object.keys(f.st).length);
}

// La resposta de /api/ara: la sèrie d'avui cada quart d'hora, agrupada per hores, i la darrera lectura
export function fromAra(j, now = Date.now()) {
  const slots = new Map();
  const put = (t, id, v) => {
    if (!slots.has(t)) slots.set(t, { t, st: {} });
    slots.get(t).st[id] = { ...slots.get(t).st[id], ...v };
  };
  for (const [id, d] of Object.entries(j?.stations || {})) {
    if (!d || d.down) continue;
    const s = d.series;
    if (s?.t?.length) {
      const by = new Map();
      s.t.forEach((e, i) => { const k = Math.floor((e * 1000) / H); (by.get(k) || by.set(k, []).get(k)).push(i); });
      let before = 0;
      for (const [k, ix] of [...by].sort((a, b) => a[0] - b[0])) {
        const get = (a) => ix.map((i) => a?.[i]).filter((v) => v != null);
        const mean = (a) => { const v = get(a); return v.length ? v.reduce((n, x) => n + x, 0) / v.length : null; };
        const day = get(s.rainDay), acc = day.length ? day[day.length - 1] : null;
        // Direcció: la de la sèrie si l'API la porta
        let dir = null;
        const ds = get(s.dir);
        if (ds.length) dir = (Math.atan2(ds.reduce((n, x) => n + Math.sin((x * Math.PI) / 180), 0), ds.reduce((n, x) => n + Math.cos((x * Math.PI) / 180), 0)) * 180) / Math.PI;
        const g = get(s.gust);
        put((k + 0.5) * H, id, { t: mean(s.temp), g: g.length ? Math.max(...g) : null, w: mean(s.wind), d: dir == null ? null : (dir + 360) % 360, r: acc == null ? null : Math.max(0, Math.round((acc - before) * 10) / 10), a: acc });
        if (acc != null) before = acc;
      }
    }
    if (!d.stale) put(now, id, { t: ok(d.temp), g: ok(d.gust), w: ok(d.wind), d: ok(d.dir), a: ok(d.rain), r: null, live: true });
  }
  return [...slots.values()].filter((f) => f.t <= now).sort((a, b) => a.t - b.t);
}

// Previsió d'Open-Meteo als punts de les estacions, a la seva altitud: les hores des d'ara fins d'aquí a dos dies
export function forecastUrl(stations, days = 3) {
  const p = new URLSearchParams({
    latitude: stations.map((s) => s.lat).join(','),
    longitude: stations.map((s) => s.lng).join(','),
    elevation: stations.map((s) => s.alt).join(','),
    hourly: 'temperature_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation,cloud_cover,freezing_level_height',
    timezone: 'UTC', forecast_days: String(days),
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}
export function fromForecast(json, stations, from = Date.now(), hours = 48) {
  const list = Array.isArray(json) ? json : [json], out = new Map();
  list.forEach((j, k) => {
    const h = j?.hourly, id = stations[k]?.id;
    if (!h?.time || !id) return;
    h.time.forEach((iso, i) => {
      const t = Date.parse(`${iso}:00Z`);
      if (t <= from || t > from + hours * H) return;
      if (!out.has(t)) out.set(t, { t, st: {}, fc: true, _c: [], _z: [] });
      const f = out.get(t);
      f.st[id] = { t: ok(h.temperature_2m[i]), g: ok(h.wind_gusts_10m[i]), w: ok(h.wind_speed_10m[i]), d: ok(h.wind_direction_10m[i]), r: ok(h.precipitation[i]) };
      if (h.cloud_cover?.[i] != null) f._c.push(h.cloud_cover[i]);
      if (h.freezing_level_height?.[i] != null) f._z.push(h.freezing_level_height[i]);
    });
  });
  const avg = (a) => (a.length ? a.reduce((n, x) => n + x, 0) / a.length : null);
  const fr = [...out.values()].sort((a, b) => a.t - b.t).map(({ _c, _z, ...f }) => ({ ...f, cl: _c.length ? avg(_c) / 100 : null, fz: avg(_z) }));
  return accumulate(fr, stations.map((s) => s.id));
}

// Valors a qualsevol moment, entre dues hores. Les hores mesurades i les previstes no es barregen per estació: si una
// estació no té dades en una de les dues, val l'altra (com a molt a dues hores de distància).
export function at(frames, t) {
  if (!frames.length) return null;
  let i = frames.findIndex((f) => f.t > t);
  if (i < 0) i = frames.length;
  const a = frames[Math.max(0, i - 1)], b = frames[Math.min(frames.length - 1, i)];
  const k = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
  const mix = (p, q) => (p == null ? (b.t - t <= 2 * H ? q ?? null : null) : q == null ? (t - a.t <= 2 * H ? p : null) : p + (q - p) * k);
  const st = {};
  for (const id of new Set([...Object.keys(a.st), ...Object.keys(b.st)])) {
    const p = a.st[id] || {}, q = b.st[id] || {};
    let d = null;
    if (p.d != null && q.d != null) d = (p.d + (((((q.d - p.d) % 360) + 540) % 360) - 180) * k + 360) % 360;
    else d = p.d ?? q.d ?? null;
    st[id] = { t: mix(p.t, q.t), g: mix(p.g, q.g), w: mix(p.w, q.w), d, r: mix(p.r, q.r), a: q.a != null && p.a != null && q.a < p.a ? (k < 0.5 ? p.a : q.a) : mix(p.a, q.a) };
  }
  return { t, st, fc: k < 0.5 ? !!a.fc : !!b.fc, fz: mix(a.fz, b.fz), cl: mix(a.cl, b.cl) };
}
