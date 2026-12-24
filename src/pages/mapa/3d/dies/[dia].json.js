// Un dia arxivat hora a hora per al mapa 3D (/mapa/3d/dies/AAAA-MM-DD.json): només els dies que s'hi ofereixen.
import { dayData, pickDays } from '../../../../lib/mapa3d.js';

export function getStaticPaths() {
  return pickDays().map((d) => ({ params: { dia: d.date } }));
}

export function GET({ params }) {
  return new Response(JSON.stringify(dayData(params.dia)), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
