import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import ogCards from './integrations/og-cards.mjs';
import { episodes } from './src/lib/episodes.js';
import { modelsReady } from './src/lib/models.js';

const HIDDEN = /\/(estudi(\/.*)?|404|webcams|dossier)(\.html)?$/;
// La llista d'episodis és noindex mentre no n'hi ha cap
const NO_EPISODES = episodes().length === 0;
// "Quin model encerta més al Cadí?" també, mentre no hi ha prou dies de previsions (src/lib/models.js)
const NO_MODELS = !modelsReady();

// Data de l'últim canvi de debò: les pàgines amb previsió o dades del dia es refan cada nit; els episodis i els mesos
// i anys tancats ja no canvien, i les pàgines fixes van sense data (si totes diuen «avui», Google deixa de fer-ne cas).
const FIXED = /\/(sobre|contacte|avis-legal|quina-estacio-meteorologica-comprar)$/;
const BUILD = new Date();
function lastmod(url) {
  if (FIXED.test(url)) return undefined;
  const m = /\/(?:episodis|historial)\/(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(url);
  if (!m) return BUILD.toISOString();
  const [y, mo, d] = [m[1], m[2], m[3]].map((x) => (x ? Number(x) : null));
  // Un episodi pot durar uns quants dies: es dona per tancat al cap d'una setmana
  const closed = new Date(d ? Date.UTC(y, mo - 1, d + 7) : mo ? Date.UTC(y, mo, 1) : Date.UTC(y + 1, 0, 1));
  return (closed < BUILD ? closed : BUILD).toISOString();
}

export default defineConfig({
  site: 'https://www.meteocadi.cat',
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [
    ogCards(),
    sitemap({
      filter: (page) => !HIDDEN.test(page) && !(NO_EPISODES && /\/episodis$/.test(page)) && !(NO_MODELS && /\/models$/.test(page)),
      serialize: (item) => ({ ...item, lastmod: lastmod(item.url) }),
    }),
  ],
});
