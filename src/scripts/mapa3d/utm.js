// Coordenades del mapa 3D: UTM 31N (ETRS89), en metres. Sèrie de Krüger, prou exacta (mil·límetres) a Catalunya.
const A = 6378137, F = 1 / 298.257223563, K0 = 0.9996, LNG0 = (3 * Math.PI) / 180;
const N = F / (2 - F), R = (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const AL = [N / 2 - (2 * N ** 2) / 3 + (5 * N ** 3) / 16, (13 * N ** 2) / 48 - (3 * N ** 3) / 5, (61 * N ** 3) / 240];
const BE = [N / 2 - (2 * N ** 2) / 3 + (37 * N ** 3) / 96, N ** 2 / 48 + N ** 3 / 15, (17 * N ** 3) / 480];
const DE = [2 * N - (2 * N ** 2) / 3 - 2 * N ** 3, (7 * N ** 2) / 3 - (8 * N ** 3) / 5, (56 * N ** 3) / 15];
const C = (2 * Math.sqrt(N)) / (1 + N);

export function toUtm(lat, lng) {
  const p = (lat * Math.PI) / 180, l = (lng * Math.PI) / 180 - LNG0;
  const t = Math.sinh(Math.atanh(Math.sin(p)) - C * Math.atanh(C * Math.sin(p)));
  const xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
  let e = eta, n = xi;
  AL.forEach((a, i) => {
    const j = 2 * (i + 1);
    e += a * Math.cos(j * xi) * Math.sinh(j * eta);
    n += a * Math.sin(j * xi) * Math.cosh(j * eta);
  });
  return [500000 + K0 * R * e, K0 * R * n];
}

export function toLatLng(x, y) {
  const xi = y / (K0 * R), eta = (x - 500000) / (K0 * R);
  let a = xi, b = eta;
  BE.forEach((c, i) => {
    const j = 2 * (i + 1);
    a -= c * Math.sin(j * xi) * Math.cosh(j * eta);
    b -= c * Math.cos(j * xi) * Math.sinh(j * eta);
  });
  const chi = Math.asin(Math.sin(a) / Math.cosh(b));
  let p = chi;
  DE.forEach((d, i) => { p += d * Math.sin(2 * (i + 1) * chi); });
  return [(p * 180) / Math.PI, ((LNG0 + Math.atan2(Math.sinh(b), Math.cos(a))) * 180) / Math.PI];
}
