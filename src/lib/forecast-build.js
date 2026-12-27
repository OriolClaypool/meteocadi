// Previsió d'Open-Meteo en temps de build: el text, els 7 dies i el meteograma de 48 h surten ja a l'HTML.
// Google no pot demanar-la des del navegador (el robots.txt d'api.open-meteo.com ho prohibeix a tots els robots).
// Si falla la xarxa, retorna null i la pàgina la carrega igualment al navegador.

const cache = new Map();

// Les variables del navegador (src/scripts/forecast.js) i la ratxa del dia, per al text
export function forecastUrl({ lat, lng, alt }) {
  const p = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lng),
    elevation: String(alt),
    hourly: 'temperature_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max',
    timezone: 'Europe/Madrid',
    forecast_days: '7',
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

async function get(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(String(r.status));
  const j = await r.json();
  return j?.daily?.time && j?.hourly?.time ? j : null;
}

// Resposta sencera (hores i dies): una sola petició per lloc, compartida per les pàgines en català i en castellà
export function rawForecast(place) {
  const url = forecastUrl(place);
  if (!cache.has(url)) cache.set(url, get(url).catch(() => get(url)).catch(() => null));
  return cache.get(url);
}

export async function dailyForecast(place, days = 7) {
  const d = (await rawForecast(place))?.daily;
  if (!d) return null;
  return d.time.slice(0, days).map((date, i) => ({
    date,
    code: d.weather_code[i],
    max: d.temperature_2m_max[i],
    min: d.temperature_2m_min[i],
    rain: d.precipitation_sum[i],
    prob: d.precipitation_probability_max?.[i] ?? null,
    wind: d.wind_speed_10m_max[i],
    gust: d.wind_gusts_10m_max?.[i] ?? null,
  }));
}
