// El mapa 3D amb tot el que porta al web: el fan servir /mapa/3d i, amb les captures, /estudi/3d.
import './mapa3d.css';
import { mount } from './app.js';
import { fromDay, fromAra, fromForecast, forecastUrl } from './hores.js';
import llocs from '../../lib/mapa3d-llocs.json';

const stations = llocs.stations;
const json = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));

// Avui: el que han mesurat les estacions fins ara i, a partir d'aquí, la previsió
async function live() {
  const [ara, fc] = await Promise.all([json('/api/ara').catch(() => null), json(forecastUrl(stations)).catch(() => null)]);
  const now = Date.now(), past = ara ? fromAra(ara, now) : [], next = fc ? fromForecast(fc, stations, now, 48) : [];
  return { frames: [...past, ...next], now: past.length ? now : null, at: past.length ? now : next[0]?.t };
}

export function munta(el, extra = {}) {
  const days = JSON.parse(el.dataset.days || '[]'); // pickDays() de src/lib/mapa3d.js
  const wanted = new URLSearchParams(location.search).get('capa') || '';
  // La neu del satèl·lit és del 14 de desembre: els dies de la tardor surten sense (snow: 'cap')
  return mount(el, {
    base: '/3d/', stations, places: llocs.places,
    href: (s) => `/estacions/${s.slug}`,
    snowNote: 'Neu vista pel satèl·lit el 14 de desembre del 2026',
    reliefNote: 'Vista de satèl·lit, amb la neu del 14 de desembre',
    title: 'El Cadí i el Pirineu en 3D',
    // El terreny de fora de la zona central, a trossos: una carpeta per zona a public/3d/. La primera i la darrera porten també
    // l'horitzó de tot el Pirineu (mana la darrera): se'n pot treure qualsevol mentre en quedi una de les dues. Si en canvien els fitxers, carpeta nova: es guarden 7 dies
    zones: ['pirineu/1/', 'pirineu/ripolles-1/', 'pirineu/alt-urgell-1/', 'pirineu/pallars-sobira-1/', 'pirineu/pallars-jussa-1/', 'pirineu/ribagorca-1/', 'pirineu/aran-1/'],
    views: [
      { name: 'Cadí' },
      { name: 'Cerdanya', view: { x: 405500, y: 4697500, az: 20, pitch: 26, dist: 19000 } },
      { name: 'Andorra', view: { x: 380500, y: 4708500, az: 345, pitch: 30, dist: 19000 } },
      { name: 'Ripollès', zona: 'pirineu/ripolles-1/', view: { x: 439000, y: 4688000, az: 20, pitch: 30, dist: 21000 } },
      { name: 'Alt Urgell', zona: 'pirineu/alt-urgell-1/', view: { x: 366500, y: 4682000, az: 10, pitch: 27, dist: 20000 } },
      { name: 'Pallars Sobirà', zona: 'pirineu/pallars-sobira-1/', view: { x: 348500, y: 4709500, az: 345, pitch: 28, dist: 21000 } },
      { name: 'Pallars Jussà', zona: 'pirineu/pallars-jussa-1/', view: { x: 330500, y: 4676500, az: 10, pitch: 28, dist: 20000 } },
      { name: 'Alta Ribagorça', zona: 'pirineu/ribagorca-1/', view: { x: 325500, y: 4712500, az: 10, pitch: 28, dist: 19000 } },
      { name: 'Val d’Aran', zona: 'pirineu/aran-1/', view: { x: 317500, y: 4728500, az: 215, pitch: 25, dist: 19000 } },
    ],
    altres: () => json('/api/xema'),
    sets: [
      { key: 'ara', name: 'Ara', sub: 'i dos dies més', keep: false, live: true, load: live },
      ...days.map((d) => ({ key: d.date, name: d.name, sub: d.sub, layer: d.layer, snow: d.date < '2026-12-01' ? 'cap' : 'real', load: async () => ({ frames: fromDay(await json(`/mapa/3d/dies/${d.date}.json`)) }) })),
    ],
    start: { layer: ['temp', 'vent', 'pluja', 'neu'].includes(wanted) ? wanted : 'relleu' },
    // __mapa3d: per a les proves
    ...extra,
  }).then((a) => { window.__mapa3d = a; return a; });
}
