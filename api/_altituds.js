// Altitud (m) de les estacions operatives de la XEMA. Fixades aquí perquè el portal de dades obertes les pot servir
// malament: el 28/12/2026 (actualització de les 21:44) va perdre la coma decimal i totes van passar a valer deu vegades
// més (la Tosa d'Alp, 24.780 m en lloc de 2.478). El mapa de temperatura, que es corregeix amb l'altitud, pintava el
// Pirineu com si fos a desenes de graus sota zero. Comprovades amb el relleu de public/dem-catalunya.json.
const ALT = {
  C6: 264, C7: 429, C8: 556, C9: 241, CC: 627, CD: 849, CE: 318, CG: 1405, CI: 853, CJ: 568, CL: 347, CP: 689,
  CQ: 594, CR: 872, CT: 824, CW: 446, CY: 816, D1: 404, D2: 343, D3: 255, D4: 23, D5: 410, D6: 198, D7: 51,
  D8: 517, D9: 59, DB: 180, DF: 30, DG: 1971, DI: 414, DJ: 178, DK: 2, DL: 1, DN: 151, DO: 14, DP: 1096,
  DQ: 286, H1: 333, J5: 159, KE: 436, KP: 42, KX: 164, M6: 736, MQ: 402, MR: 503, MS: 940, MV: 845, MW: 549,
  U2: 3, U3: 257, U4: 507, U6: 30, U7: 53, U9: 64, UA: 94, UB: 15, UE: 4, UF: 573, UH: 547, UI: 1388,
  UJ: 709, UK: 164, UM: 507, UN: 178, UO: 97, UP: 81, UQ: 462, US: 25, UU: 3, UW: 1, UX: 211, UY: 577,
  V1: 239, V4: 683, V5: 777, V8: 224, VA: 258, VB: 34, VC: 77, VD: 430, VH: 260, VK: 286, VM: 223, VO: 786,
  VP: 660, VQ: 113, VS: 2245, VU: 429, VV: 530, VX: 1030, VY: 239, VZ: 84, W1: 5, W4: 240, W5: 491, W8: 437,
  W9: 461, WA: 444, WB: 268, WC: 260, WG: 301, WI: 350, WJ: 143, WK: 269, WL: 414, WM: 1169, WN: 918, WO: 185,
  WP: 325, WQ: 1571, WR: 301, WS: 956, WT: 3, WU: 42, WV: 787, WW: 287, WX: 669, WZ: 18, X1: 358, X3: 371,
  X4: 33, X5: 1056, X6: 366, X7: 215, X8: 82, X9: 177, XA: 783, XB: 585, XC: 146, XD: 687, XE: 6, XF: 259,
  XG: 118, XH: 677, XI: 246, XJ: 72, XK: 1666, XL: 7, XM: 231, XN: 89, XO: 500, XP: 351, XQ: 474, XR: 927,
  XS: 165, XT: 692, XU: 150, XV: 157, XX: 292, XY: 125, Y4: 1161, Y5: 152, Y6: 317, Y7: 3, YA: 1214, YB: 435,
  YC: 508, YD: 283, YE: 512, YF: 43, YG: 955, YH: 748, YJ: 170, YK: 314, YL: 171, YM: 211, YN: 1029, YO: 155,
  YP: 35, YQ: 5, YR: 32, YS: 35, YT: 1691, YU: 927, YV: 88, YX: 403, YY: 2, Z1: 2262, Z2: 2537, Z3: 2229,
  Z5: 2398, Z6: 2226, Z7: 2519, Z9: 2145, ZB: 2451, ZC: 2413, ZD: 2478, ZE: 2288,
};

// Una estació que no és a la llista (nova): la del portal, si és creïble. meta: totes les files del portal, per saber si
// l'escala està trencada (la mediana real és d'uns 400 m; amb l'error, d'uns 4.000)
const num = (v) => (v == null || v === '' || !isFinite(Number(v)) ? null : Number(v));
export function altOf(s, meta = []) {
  const known = ALT[s.codi_estacio];
  if (known != null) return known;
  const all = meta.map((m) => num(m.altitud)).filter((v) => v != null).sort((a, b) => a - b);
  const scale = all.length >= 20 && all[all.length >> 1] > 1500 ? 10 : 1;
  const v = num(s.altitud);
  return v == null || v / scale > 3150 || v < 0 ? null : Math.round(v / scale);
}
