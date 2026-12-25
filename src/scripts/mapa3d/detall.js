// Detall del mapa 3D: quan t'acostes al terreny, la foto aèria de l'ICGC (25 cm per píxel) i un relleu més fi.
// La foto la demana el navegador al servei obert de l'ICGC (ortofoto vigent, CC BY 4.0), peça a peça i només del tros
// que es mira. Si el servei falla, el mapa es queda amb la imatge de base.
const WMS = 'https://geoserveis.icgc.cat/servei/catalunya/orto-territorial/wms?service=WMS&version=1.3.0&request=GetMap&layers=ortofoto_color_vigent&styles=&crs=EPSG:25831&format=image/jpeg';

// Al racó del nord-est, ja a França, l'ortofoto és en blanc
const BLANC = [415950, 4691900];

export const orto = (box, px) => (box[2] > BLANC[0] && box[3] > BLANC[1] ? null : `${WMS}&bbox=${box.map((v) => v.toFixed(2)).join(',')}&width=${px}&height=${px}`);
export const relief = (base) => (col, row) => `${base}relleu/${col}-${row}.bin`;
