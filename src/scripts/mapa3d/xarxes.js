// Estacions d'altres xarxes al mapa 3D. De moment, les automàtiques del Servei Meteorològic de Catalunya (XEMA), de /api/xema:
// dades obertes, i per això surten al seu lloc exacte, el que en publica el mateix servei. Només hi ha la darrera lectura, amb
// 45-75 minuts de retard: el mapa n'ensenya el valor quan la línia del temps és a prop d'aquella hora.
//
// Per afegir-hi una altra xarxa (la d'Andorra, quan hi hagi permís per fer-ne servir les dades), n'hi ha prou amb una funció com
// xema() que torni les estacions amb aquests mateixos camps i la seva marca.
import { toUtm } from './utm.js';

const MITJA = 30 * 60e3; // cada lectura és de mitja hora i el portal en dona l'inici

// { estacions: [{ id, name, alt, x, y, xarxa, t, w, d, a, hr, max, min, ratxa, neu, fi }], fi, tard }
//   t °C · w vent mitjà i ratxa la més forta del dia (km/h) · d graus · a pluja des de mitjanit (mm) · neu gruix (cm)
//   fi: l'hora que acaba la lectura (ms) · tard: el portal fa més de 3 hores que no s'actualitza
export function xema(j) {
  if (!j || j.error || !j.stations?.length) throw new Error('XEMA sense dades');
  const fi = j.latest ? Date.parse(j.latest) : null, tard = j.lag == null || j.lag > 180;
  const estacions = j.stations.filter((s) => s.lat != null && s.alt != null).map((s) => {
    const [x, y] = toUtm(s.lat, s.lng), quan = s.time ? Date.parse(s.time) + MITJA : null;
    // Una estació que fa més d'una hora i mitja que calla no té valor d'ara, encara que les altres en tinguin
    const viu = !tard && quan != null && fi - quan <= 90 * 60e3, v = (q) => (viu ? q ?? null : null);
    return { id: `x:${s.id}`, name: s.name, alt: Math.round(s.alt), x, y, xarxa: 'Meteocat', fitxa: `https://www.meteo.cat/observacions/xema/dades?codi=${s.id}`, fi: quan, t: v(s.t), w: v(s.wind), d: v(s.dir), a: v(s.rinc ? null : s.rain), hr: v(s.hr), max: v(s.tmax), min: v(s.tmin), ratxa: v(s.gust), neu: v(s.snow) };
  });
  return { estacions, fi, tard };
}
