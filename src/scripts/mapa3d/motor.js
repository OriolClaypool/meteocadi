// Motor 3D del relleu de Meteocadí. WebGL2 sense llibreries.
// Coordenades: UTM 31N en metres (x est, y nord, z altitud real). L'exageració vertical és interna (EX).
// Ús: const m = await crea3d(canvas, { base: 'dades/', qualitat: 'alta' }); m.camera({...}); m.set({...}); m.start();
export const EX = 1.35;
const CORE = [387500, 4666500, 418500, 4692500], RING = [364000, 4660000, 440000, 4722000];
const O = [403000, 4679500];
// Pobles amb llum de nit: x, y, radi, intensitat
const POBLES = [[406102,4678494,430,.62],[407500,4676255,420,0.8],[415395,4677377,460,0.8],[408725,4675239,220,0.5],[389435,4676904,300,0.6],[395694,4675976,200,0.4],[402422,4673103,240,0.4],[406949,4690699,320,0.5],[408199,4691793,560,0.8],[411821,4698188,1300,1],[399304,4691694,520,0.8],[413256,4687842,500,0.5],[418952,4681666,200,0.4],[404499,4661858,1200,1]];
const CN = [1025, 833], RN = [641, 513], Q = 64;
// Zones de fora de la central: la mateixa graella de blocs (Q caselles, BW × BH metres), comptats des de la seva cantonada nord-oest
const BW = (CORE[2] - CORE[0]) / 16, BH = (CORE[3] - CORE[1]) / 13;
// Detall: cada tros de Q × Q caselles (uns 2 km) té, a part, un relleu de SD × SD intervals (uns 5 m), amb una mostra de marge per banda
const SD = 384, SM = SD + 3, ND = 97;

// ---------- matrius ----------
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const persp = (f, as, n, F) => { const t = 1 / Math.tan(f / 2); return new Float32Array([t / as, 0, 0, 0, 0, t, 0, 0, 0, 0, (F + n) / (n - F), -1, 0, 0, 2 * F * n / (n - F), 0]); };
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// Posició del sol (azimut des del nord, altura) a la zona, per a una data
export function sol(d) {
  const r = Math.PI / 180, n = d / 864e5 - 10957.5, g = (357.529 + 0.98560028 * n) * r, q = 280.459 + 0.98564736 * n;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = 23.439 * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), de = Math.asin(Math.sin(e) * Math.sin(L));
  const h = (((18.697374558 + 24.06570982441908 * n) % 24) * 15 + 1.85) * r - ra, la = 42.27 * r;
  const alt = Math.asin(Math.sin(la) * Math.sin(de) + Math.cos(la) * Math.cos(de) * Math.cos(h));
  const az = Math.atan2(-Math.sin(h), Math.tan(de) * Math.cos(la) - Math.sin(la) * Math.cos(h));
  return { az: (az / r + 360) % 360, alt: alt / r };
}

// ---------- shaders ----------
const NOISE = `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+1.),f.x),f.y);}
float fbm(vec2 p,int n){float a=.5,s=0.;for(int k=0;k<n;k++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return s;}
float cloud(vec2 p,float c,int n){float f=fbm(p,n)*.68+fbm(p*2.9+9.,n)*.32;float t=mix(.80,.27,c);return smoothstep(t,t+.24,f);}
`;
const SKY = `
uniform vec3 uSun,uSunC,uHz,uZe;uniform float uDay,uCloud,uT;
vec3 skyBase(vec3 d){float y=clamp(d.z,0.,1.);vec3 c=mix(uHz,uZe,pow(y,.5));float s=max(dot(d,uSun),0.);
 c+=uSunC*(pow(s,6.)*.10+pow(s,48.)*.25)*(1.-uCloud*.85);return c;}
`;
const VT = `#version 300 es
precision highp float;precision highp sampler2D;
uniform sampler2D uH;uniform mat4 uM;uniform vec4 uBox;uniform vec3 uC;uniform ivec2 uN;uniform float uEx;
out vec3 P;out vec2 U;
void main(){int i=gl_VertexID,s=int(uC.z);bool sk=i>=4225;int a,b;
 if(sk){int k=i-4225;int e=k/65,j=k%65;a=e==0?j:e==1?64:e==2?j:0;b=e==0?0:e==1?j:e==2?64:j;}else{a=i%65;b=i/65;}
 a=(a/s)*s;b=(b/s)*s;ivec2 g=clamp(ivec2(uC.xy)+ivec2(a,b),ivec2(0),uN-1);
 float z=texelFetch(uH,g,0).r;U=vec2(g)/vec2(uN-1);vec2 xy=vec2(mix(uBox.x,uBox.z,U.x),mix(uBox.w,uBox.y,U.y));
 P=vec3(xy,z);gl_Position=uM*vec4(xy,(sk?z-140.:z)*uEx,1);}`;
// una peça de detall: malla de 97 × 97 sobre el relleu fi del tros; uDa (0–1) la fa sortir a poc a poc des del relleu de base
const VD = `#version 300 es
precision highp float;precision highp sampler2D;
uniform sampler2D uH,uHd;uniform mat4 uM;uniform vec4 uBox,uDc;uniform vec3 uC;uniform ivec2 uN;uniform float uEx,uDa;
out vec3 P;out vec2 U;
float B(ivec2 p){return texelFetch(uH,clamp(p,ivec2(0),uN-1),0).r;}
void main(){int i=gl_VertexID,s=int(uC.z);bool sk=i>=9409;int a,b;
 if(sk){int k=i-9409;int e=k/97,j=k%97;a=e==0?j:e==1?96:e==2?j:0;b=e==0?0:e==1?j:e==2?96:j;}else{a=i%97;b=i/97;}
 ivec2 g=ivec2(uC.xy)+ivec2(a,b)*s;vec2 t=vec2(g)/384.;vec2 xy=vec2(mix(uDc.x,uDc.z,t.x),mix(uDc.w,uDc.y,t.y));
 U=vec2(xy.x-uBox.x,uBox.w-xy.y)/(uBox.zw-uBox.xy);vec2 q=U*vec2(uN-1),f=fract(q);ivec2 o=ivec2(floor(q));
 float z=mix(mix(mix(B(o),B(o+ivec2(1,0)),f.x),mix(B(o+ivec2(0,1)),B(o+1),f.x),f.y),texelFetch(uHd,g+1,0).r,uDa);
 P=vec3(xy,z);gl_Position=uM*vec4(xy,(sk?z-60.:z)*uEx,1);}`;
const FT = `#version 300 es
precision highp float;precision highp sampler2D;
in vec3 P;in vec2 U;out vec4 o;
uniform sampler2D uA,uNo,uK,uSh,uF,uR,uSm;uniform vec3 uCam;uniform vec4 uBox,uFb,uCore;uniform vec2 uTx;uniform float uEx,uRing,uHaze,uFo,uRo,uFz,uFzA,uSl,uSm1,uSc,uFresh,uExp,uFzF,uQ,uCe;
uniform sampler2D uD,uDn,uOc;uniform vec4 uDb,uDc,uOq;uniform vec2 uDl;uniform float uDa,uVora,uMx;
uniform vec4 uAr[24];uniform vec4 uAc[24];uniform int uAn;uniform vec4 uTw[14];uniform float uNit;
${NOISE}${SKY}
bool ple(vec2 p){ivec2 b=ivec2(floor(vec2(p.x-uOq.x,uOq.y-p.y)/uOq.zw));ivec2 n=textureSize(uOc,0);return b.x>=0&&b.y>=0&&b.x<n.x&&b.y<n.y&&texelFetch(uOc,b,0).r>.5;}
void main(){
 if(uRing>.5&&P.x>uCore.x+40.&&P.x<uCore.z-40.&&P.y>uCore.y+40.&&P.y<uCore.w-40.)discard;
 // a sota dels trossos de fora de la zona central, que ja dibuixen el seu terreny; i els que acaben d'arribar surten de mica en mica
 if(uRing>.5&&uOq.z>0.&&ple(P.xy+40.)&&ple(P.xy-40.)&&ple(P.xy+vec2(40,-40))&&ple(P.xy+vec2(-40,40)))discard;
 if(uMx<1.&&h21(floor(gl_FragCoord.xy)*.37)>=uMx)discard;
 vec3 v=uCam-vec3(P.xy,P.z*uEx);float D=length(v);v/=D;
 vec3 c=texture(uA,U).rgb;vec3 n=texture(uNo,U).rgb*2.-1.;
 // peça de detall: la foto aèria, amb el to general de la imatge de base, i el pendent del relleu fi
 if(uDa>0.){vec2 w=(P.xy-uDb.xy)/(uDb.zw-uDb.xy);w.y=1.-w.y;vec4 dq=texture(uD,w),lq=textureLod(uD,w,uDl.x);vec3 d=dq.rgb,lo=lq.rgb/max(lq.a,.05);d=(lo+(d-lo)*.88)*mix(vec3(1),clamp((textureLod(uA,U,uDl.y).rgb+.03)/(lo+.03),.5,1.9),.85);c=mix(c,d,uDa*dq.a);
  vec2 e=(P.xy-uDc.xy)/(uDc.zw-uDc.xy);e.y=1.-e.y;n=mix(n,texture(uDn,(e*384.+.5)/385.).rgb*2.-1.,uDa);}
 float lr=dot(c,vec3(.3,.59,.11));n.xy*=uEx;
 // detall fi: relleu de la pròpia imatge i textura de bosc, només de prop
 float near=(1.-smoothstep(1500.,9000.,D))*(1.-.9*uDa);
 vec2 tx=uTx;float gx=dot(texture(uA,U+vec2(tx.x,0)).rgb-texture(uA,U-vec2(tx.x,0)).rgb,vec3(.33)),gy=dot(texture(uA,U-vec2(0,tx.y)).rgb-texture(uA,U+vec2(0,tx.y)).rgb,vec3(.33));
 n.xy-=vec2(gx,gy)*.55*(1.-uRing)*(1.-uDa);
 float wood=smoothstep(.02,.10,c.g-max(c.r,c.b)*.94)*smoothstep(.42,.22,lr);
 if(near>.01&&uQ>.5){float a=vn(P.xy/7.)-.5,b=vn(P.xy/2.6+3.)-.5;float t=(a*.8+b*.5)*near;c*=1.+t*mix(.22,.62,wood);n.xy+=vec2(vn(P.xy/9.)-.5,vn(P.xy/9.+40.)-.5)*near*mix(.10,.5,wood);}
 n=normalize(n);
 vec3 al=pow(c,vec3(2.35));al=mix(vec3(dot(al,vec3(.3,.59,.11))),al,1.12);
 vec2 k=texture(uK,U).rg;float ao=k.r;
 // neu: la del satèl·lit, o per sobre d'una cota, i la nova que va caient
 float wob=(fbm(P.xy/420.,4)-.5)*210.;
 float real=smoothstep(.30,.62,k.g+(vn(P.xy/38.)-.5)*.18);
 if(uDa>0.)real=mix(real,smoothstep(.41,.50,k.g+(vn(P.xy/38.)-.5)*.16+(vn(P.xy/8.)-.5)*.16+(lr-.45)*.22),uDa);
 float cota=smoothstep(-70.,110.,P.z-uSl+wob)*smoothstep(.52,.80,n.z+(vn(P.xy/24.)-.5)*.12)*(1.-wood*.45);
 // de prop, les copes dels arbres i les escletxes treuen el cap per sobre de la neu
 float copes=uDa*smoothstep(.36,.12,lr+(vn(P.xy/5.)-.5)*.08);cota*=1.-copes*.7;
 float sn=clamp(real*(1.-abs(uSm1))+cota*uSc,0.,1.);
 // neu nova: més avall als obacs, a clapes a la vora, poca a les parets i mig tapada pel bosc
 if(uFresh>0.){float pt=vn(P.xy/64.)*.5+vn(P.xy/23.)*.3+vn(P.xy/9.)*.2;float cv=smoothstep(-150.,230.,P.z-uSl+wob+n.y*260.)*1.32*min(1.,uFresh*1.25)-.08;
  float f=smoothstep(pt-.13,pt+.13,cv)*smoothstep(.36,.66,n.z+(vn(P.xy/40.)-.5)*.30+(vn(P.xy/12.)-.5)*.16)*mix(1.,.30+.45*vn(P.xy/13.),wood)*(1.-copes*.6);sn=max(sn,f*min(1.,uFresh*1.6));}
 al=mix(al,vec3(.60,.64,.70)*(.80+.55*smoothstep(.05,.55,lr)),sn);
 // camps de color (temperatura, pluja, gruix de neu)
 float sheen=mix(1.,.55+lr*1.5,.75);
 if(uRo>0.){vec4 r=texture(uR,vec2((P.z-400.)/2600.,.5));al=mix(al,pow(r.rgb,vec3(2.2))*sheen,r.a*uRo);}
 if(uFo>0.){vec2 f=(P.xy-uFb.xy)/(uFb.zw-uFb.xy);if(f.x>0.&&f.y>0.&&f.x<1.&&f.y<1.){vec4 r=texture(uF,vec2(f.x,1.-f.y));if(r.a>0.)al=mix(al,pow(r.rgb/max(r.a,.001),vec3(2.2))*sheen,r.a*uFo);}}
 float sh=texture(uSh,U).r;
 float cs=1.-.55*uCloud*(1.-uCloud*.75)*cloud((P.xy+uSun.xy/max(uSun.z,.12)*2500.)/5200.+vec2(uT*.0035,0),uCloud,4);
 float dl=max(dot(n,uSun),0.)*sh*cs;
 vec3 amb=mix(uHz,uZe,.55)*(.62+.38*n.z)*ao;
 vec3 col=al*(uSunC*dl*(1.-uCloud*.72)+amb*(.72+uCloud*.62)+uSunC*.045*ao);
 for(int i=0;i<uAn;i++){float d=distance(P.xy,uAr[i].xy)/uAr[i].z;if(d<1.1){float a=uAc[i].a*(smoothstep(1.,.9,d)*.45+smoothstep(.06,0.,abs(d-.95))*.9);col=mix(col,uAc[i].rgb*(.35+.65*uDay),a);}}
 if(uNit>.02){for(int i=0;i<14;i++){float d=distance(P.xy,uTw[i].xy)/uTw[i].z;if(d<3.){vec2 g=P.xy/19.;vec2 id=floor(g);float s=h21(id+float(i)),q=1.-smoothstep(.12,.5,length(fract(g)-.5));col+=uNit*uTw[i].w*(vec3(1.5,.92,.42)*q*step(s,.34*(1.-d))*1.6+vec3(.20,.11,.04)*exp(-d*d*2.2));}}}
 // línia de 0 °C
 float fw=fwidth(P.z);
 if(uFzA>0.){float q=P.z-uFz,l=1.-smoothstep(uFzF,uFzF+1.1,abs(q)/max(fw,.05));col=mix(col,vec3(1.05),l*uFzA*(1.-smoothstep(26000.,42000.,D))*(1.-smoothstep(45.,110.,fw)));}
 // aire
 float hk=1./2600.,dz=(P.z*uEx-uCam.z);float fg=exp(-max(uCam.z-900.,0.)*hk);float qz=dz*hk;fg*=abs(qz)<.001?1.:(1.-exp(-qz))/qz;float hz=1.-exp(-pow(D*fg/uHaze,1.15));
 if(uRing>.5){vec2 e=min(P.xy-uBox.xy,uBox.zw-P.xy);hz=max(hz,uVora*(1.-smoothstep(0.,7000.,min(e.x,e.y))));}
 vec3 dir=-v;vec3 fc=mix(uHz,skyBase(normalize(vec3(dir.xy,max(dir.z,0.)+.03))),.6);
 if(uCe>0.){float w=(fbm(P.xy/1500.+vec2(uT*.02,0),4)-.5)*620.;col=mix(col,mix(uHz,uZe,.35)*.92,smoothstep(-190.,230.,P.z-uCe+w)*.93);}
 col=mix(col,fc,hz);
 col*=uExp;col=(col*(2.51*col+.03))/(col*(2.43*col+.59)+.14);
 o=vec4(pow(clamp(col,0.,1.),vec3(1./2.2)),1);}`;
const VS = `#version 300 es
out vec2 q;void main(){q=vec2(gl_VertexID%2,gl_VertexID/2)*4.-1.;gl_Position=vec4(q,1,1);}`;
const FS = `#version 300 es
precision highp float;in vec2 q;out vec4 o;uniform mat3 uR;uniform vec2 uTan;uniform float uExp;
${NOISE}${SKY}
void main(){vec3 d=normalize(uR*vec3(q*uTan,-1.));vec3 c=skyBase(d);
 if(d.z>.002){vec2 p=d.xy/(d.z+.045)*1.15+vec2(uT*.0035,0);float k=cloud(p,uCloud,6),t=cloud(p+uSun.xy*.10,uCloud,4);
  vec3 lit=mix(uHz*1.05+uSunC*.16,uSunC*.36+uZe*.8,.45),dk=mix(uHz,uZe,.35)*.62;vec3 cc=mix(lit,dk,mix(t,.55+.35*(t-.5),smoothstep(.8,1.,uCloud))*(.35+.5*uCloud));
  k=mix(k,1.,smoothstep(.85,1.,uCloud)*.8);c=mix(c,cc,k*smoothstep(.0,.14,d.z)*.94);}
 float st=(1.-uDay)*(1.-uCloud);if(st>.35&&d.z>.03){vec2 e=d.xy/(d.z+.4)*150.;vec2 g=floor(e);float s=h21(g);c+=vec3(.8,.9,1.)*step(.985,s)*(1.-smoothstep(.05,.32,length(fract(e)-.5)))*(st-.35)*.42*h21(g+3.)*smoothstep(.03,.25,d.z);}
 c*=uExp;c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);o=vec4(pow(clamp(c,0.,1.),vec3(1./2.2)),1);}`;
// ombres: es marxa pel relleu cap al sol, fins que el raig passa per sobre del cim més alt (l'Aneto, 3.404 m)
const FSH = `#version 300 es
precision highp float;precision highp sampler2D;in vec2 q;out vec4 o;uniform sampler2D uH;uniform vec2 uCell;uniform vec3 uSun;uniform ivec2 uN;uniform float uEx;
uniform sampler2D uH2,uH3;uniform vec4 uB1,uB2,uB3;uniform ivec2 uN2,uN3;uniform float uFb;
float Hr(sampler2D h,vec4 b,ivec2 n,vec2 p){vec2 u=vec2(p.x-b.x,b.w-p.y)/(b.zw-b.xy);if(u.x<0.||u.y<0.||u.x>1.||u.y>1.)return -1e4;u*=vec2(n-1);vec2 f=fract(u);ivec2 i=ivec2(floor(u)),m=n-1;return mix(mix(texelFetch(h,min(i,m),0).r,texelFetch(h,min(i+ivec2(1,0),m),0).r,f.x),mix(texelFetch(h,min(i+ivec2(0,1),m),0).r,texelFetch(h,min(i+1,m),0).r,f.x),f.y);}
// fora del tros: l'entorn i, més enllà, l'horitzó (si ja hi és)
float H2(vec2 g){vec2 p=vec2(mix(uB1.x,uB1.z,g.x/float(uN.x-1)),mix(uB1.w,uB1.y,g.y/float(uN.y-1)));float r=Hr(uH2,uB2,uN2,p);return r<-9e3&&uFb>1.5?Hr(uH3,uB3,uN3,p):r;}
float H(vec2 g){vec2 f=fract(g);ivec2 i=ivec2(floor(g)),m=uN-1;return mix(mix(texelFetch(uH,clamp(i,ivec2(0),m),0).r,texelFetch(uH,clamp(i+ivec2(1,0),ivec2(0),m),0).r,f.x),mix(texelFetch(uH,clamp(i+ivec2(0,1),ivec2(0),m),0).r,texelFetch(uH,clamp(i+1,ivec2(0),m),0).r,f.x),f.y);}
void main(){vec2 u=q*.5+.5;vec2 g=u*vec2(uN-1);float z=H(g)*uEx+6.;float l=length(uSun.xy);vec2 d=uSun.xy/l;float sl=uSun.z/l;float s=1.;float t=uCell.x*.9;
 for(int i=0;i<70;i++){if(z+sl*t>3420.*uEx+.0175*t+6.)break;vec2 p=g+vec2(d.x,-d.y)*t/uCell;if(p.x<0.||p.y<0.||p.x>float(uN.x-1)||p.y>float(uN.y-1)){if(uFb<.5)break;float r=z+sl*t-H2(p)*uEx;s=min(s,.5+r/(t*.035+12.));if(s<=0.)break;t*=1.09;t+=uCell.x*.35;continue;}float r=z+sl*t-H(p)*uEx;s=min(s,.5+r/(t*.035+4.));if(s<=0.)break;t*=1.065;t+=uCell.x*.35;}
 o=vec4(clamp(s,0.,1.));}`;
// segments (vent, pluja i neu): cintes d'amplada constant en píxels
const VW = `#version 300 es
precision highp float;layout(location=0)in vec4 a;layout(location=1)in vec4 b;uniform mat4 uM;uniform vec2 uPx;uniform float uEx,uW;out float A;out float S;
void main(){vec4 p=uM*vec4(a.xy,a.z*uEx,1),r=uM*vec4(b.xy,b.z*uEx,1);vec2 d=normalize((r.xy/r.w-p.xy/p.w)/uPx+1e-6);vec2 n=vec2(-d.y,d.x);int i=gl_VertexID;float e=i>1?1.:0.;S=(i%2==0?-1.:1.);
 vec4 s=e>.5?r:p;A=e>.5?b.w:a.w;s.xy+=n*S*uW*uPx*s.w;gl_Position=(p.w<20.||r.w<20.)?vec4(2,2,2,1):s;}`;
const FW = `#version 300 es
precision highp float;in float A;in float S;out vec4 o;uniform vec4 uCol;void main(){o=vec4(uCol.rgb,1)*uCol.a*A*(1.-S*S*.75);}`;
// línia de colors enganxada al terreny (una ruta)
const VL = `#version 300 es
precision highp float;layout(location=0)in vec4 a;layout(location=1)in vec4 b;layout(location=2)in vec3 ca;layout(location=3)in vec3 cb;uniform mat4 uM;uniform vec2 uPx;uniform float uEx,uW,uF;out vec3 C;out float S;out float A;
void main(){vec4 p=uM*vec4(a.xy,a.z*uEx,1),r=uM*vec4(b.xy,b.z*uEx,1);vec2 d=normalize((r.xy/r.w-p.xy/p.w)/uPx+1e-6);vec2 n=vec2(-d.y,d.x);int i=gl_VertexID;float e=i>1?1.:0.;S=(i%2==0?-1.:1.);C=e>.5?cb:ca;
 float t=e>.5?b.w:a.w;A=1.-smoothstep(uF,uF+.004,t);vec4 s=e>.5?r:p;s.xy+=(n*S+d*(e*2.-1.)*.35)*uW*uPx*s.w;s.z-=s.w*.0006;gl_Position=(p.w<20.||r.w<20.)?vec4(2,2,2,1):s;}`;
const FL = `#version 300 es
precision highp float;in vec3 C;in float S;in float A;out vec4 o;uniform float uAl;void main(){float v=abs(S),q=1.-smoothstep(.72,1.,v);vec3 c=mix(C,vec3(1),smoothstep(.42,.56,v));o=vec4(c,1)*q*A*uAl;}`;
const VR = `#version 300 es
precision highp float;layout(location=0)in vec4 s;uniform mat4 uM;uniform vec3 uCam,uVel;uniform vec2 uPx;uniform float uT,uBoxS,uSlv,uEx,uLen;out float A;out float S;out float K;
void main(){vec3 B=vec3(uBoxS,uBoxS,uBoxS*.8);
 float q0=s.w;vec3 p=s.xyz*B;float snowy=0.;
 vec3 vr=uVel*(.85+.3*q0);vec3 vs=vec3(uVel.xy*.55,uVel.z*.13);
 vec3 pr=mod(p+vr*uT-uCam+B*.5,B)-B*.5+uCam;snowy=smoothstep(-90.,90.,pr.z/uEx-uSlv+(q0-.5)*120.);
 vec3 w=pr,ve=vr;if(snowy>.5){w=mod(p+vs*uT+vec3(sin(uT*1.3+q0*40.),cos(uT*1.1+q0*30.),0)*uBoxS*.004-uCam+B*.5,B)-B*.5+uCam;ve=vs*.35;}
 int i=gl_VertexID;float e=i>1?1.:0.;S=i%2==0?-1.:1.;K=e;
 vec3 t=w-normalize(ve)*uLen*(snowy>.5?.10:1.);vec4 a=uM*vec4(w,1),b=uM*vec4(t,1);
 vec2 d=normalize((b.xy/b.w-a.xy/a.w)/uPx+1e-6);vec2 n=vec2(-d.y,d.x);vec4 r=e>.5?b:a;float D=length(w-uCam);
 float px=snowy>.5?clamp(uBoxS*1.3/D*2.2,1.3,5.):clamp(uBoxS*.5/D,.7,1.5);
 if(snowy>.5){r=a;r.xy+=(d*(e*2.-1.)+n*S)*px*uPx*r.w;}else r.xy+=n*S*px*uPx*r.w;
 A=(1.-smoothstep(uBoxS*.34,uBoxS*.5,D))*smoothstep(uBoxS*.02,uBoxS*.06,D)*(snowy>.5?.95:.55);K=snowy>.5?K*2.-1.:9.;
 gl_Position=(a.w<8.||b.w<8.)?vec4(2,2,2,1):r;}`;
const FR = `#version 300 es
precision highp float;in float A;in float S;in float K;out vec4 o;uniform vec4 uCol;void main(){float f=K>5.?1.-S*S*.8:smoothstep(1.,.35,length(vec2(S,K)));o=vec4(uCol.rgb,1)*uCol.a*A*f;}`;

// cortina de pluja llunyana: ratlles fines a la pantalla
const FC = `#version 300 es
precision highp float;in vec2 q;out vec4 o;uniform float uT,uA,uIn,uAs,uB;${NOISE}
void main(){float s=0.;for(int i=0;i<3;i++){float k=float(i),z=1.+k*.8;vec2 p=vec2((q.x*uAs+q.y*uIn)*70.*z+k*17.,q.y*1.6*z+uT*(5.2-k));float n=vn(p)*vn(p*vec2(.23,.6)+31.);s+=smoothstep(.24,.72,n)/(1.+k*.5);}
 float m=mix(.55,1.,vn(vec2(q.x*2.+uT*.05,1.)));float a=s*uA*m;o=vec4(vec3(uB)*a,a);}`;

async function inflate(buf) { return new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); }
// Altituds: files codificades en diferències (Int16, metres/2 → 0,5 m), comprimides
async function altituds(buf, n) { const b = await inflate(buf), l = n[0] * n[1], o = new Float32Array(l), r = new Int16Array(l); for (let i = 0; i < l; i++) r[i] = b[i] | (b[i + l] << 8);
  for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) { const i = y * n[0] + x; r[i] += x ? r[i - 1] : y ? r[i - n[0]] : 0; o[i] = r[i] / 2; } return o; }
// Relleu fi d'un tros (SM × SM): diferències amb el pla dels tres veïns, en quarts de metre, i la primera altitud al davant
async function fi(buf) { const b = await inflate(buf), l = SM * SM, o = new Float32Array(l), r = new Int32Array(l); for (let y = 0, i = 0; y < SM; y++) for (let x = 0; x < SM; x++, i++) { r[i] = ((b[i] | (b[i + l] << 8)) << 16 >> 16) + (y ? (x ? r[i - 1] + r[i - SM] - r[i - SM - 1] : r[i - SM]) : x ? r[i - 1] : 0); o[i] = r[i] / 4; } return o; }

export async function crea3d(canvas, { base = '', fitxers = null, qualitat = 'alta', progres = null } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: qualitat !== 'baixa', alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!canvas.dataset.captura });
  if (!gl) return null;
  const QL = { alta: { t: 'alta', dpr: 2, lod: 1, seg: 900 }, mitjana: { t: 'alta', dpr: 1.5, lod: 1.6, seg: 600 }, baixa: { t: 'mitjana', dpr: 1.5, lod: 2.4, seg: 340 } }[qualitat] || {};
  let fixa = 0; const dpr = () => fixa || Math.min(devicePixelRatio || 1, QL.dpr); // píxels de la imatge per píxel CSS
  const url = (n) => (fitxers && fitxers[n]) || base + n; let fets = 0;
  const get = async (n) => { const f = fitxers && (await fitxers[n]); let b = f; if (!(f instanceof Blob)) { const r = await fetch(url(n)); if (!r.ok) throw new Error(n); b = await r.blob(); } fets++; if (progres) progres(fets / 6); return b; };
  const bmp = async (n) => createImageBitmap(await get(n), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const [iA, iB, iK, iKb, hC, hR] = await Promise.all([bmp(`terra-${QL.t}.webp`), bmp('entorn.webp'), bmp('mascara.webp'), bmp('mascara-entorn.webp'), get('alt.bin').then((b) => b.arrayBuffer()).then((b) => altituds(b, CN)), get('alt-entorn.bin').then((b) => b.arrayBuffer()).then((b) => altituds(b, RN))]);

  const sh = (t, s) => { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); if (!gl.getShaderParameter(q, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(q) + s.slice(0, 200)); return q; };
  const prog = (v, f) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const k = gl.getActiveUniform(p, i).name; u[k.replace('[0]', '')] = gl.getUniformLocation(p, k); } return { p, u }; };
  const pT = prog(VT, FT), pD = prog(VD, FT), pS = prog(VS, FS), pSh = prog(VS, FSH), pW = prog(VW, FW), pR = prog(VR, FR), pC = prog(VS, FC), pL = prog(VL, FL);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const tex = (src, { mip = false, f = gl.LINEAR } = {}) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); src(); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : f); if (mip) { gl.generateMipmap(gl.TEXTURE_2D); if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); } return t; };
  const maxT = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const im = (b) => tex(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, b), { mip: true });
  const hT = (h, n) => tex(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, n[0], n[1], 0, gl.RED, gl.FLOAT, h), { f: gl.NEAREST });
  const nT = (h, n, b) => { const [w, l] = n, dx = (b[2] - b[0]) / (w - 1), dy = (b[3] - b[1]) / (l - 1), o = new Uint8Array(w * l * 4); for (let y = 0; y < l; y++) for (let x = 0; x < w; x++) { const i = y * w + x, a = h[y * w + Math.max(0, x - 1)], c = h[y * w + Math.min(w - 1, x + 1)], d = h[Math.max(0, y - 1) * w + x], e = h[Math.min(l - 1, y + 1) * w + x]; const nx = (a - c) / ((x && x < w - 1 ? 2 : 1) * dx), ny = (e - d) / ((y && y < l - 1 ? 2 : 1) * dy), q = Math.hypot(nx, ny, 1); o[i * 4] = (nx / q * .5 + .5) * 255; o[i * 4 + 1] = (ny / q * .5 + .5) * 255; o[i * 4 + 2] = (1 / q * .5 + .5) * 255; o[i * 4 + 3] = 255; } return tex(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, l, 0, gl.RGBA, gl.UNSIGNED_BYTE, o), { mip: true }); };
  const mk = (h, n, b, a, k, ring, gi = 0, gj = 0) => { const s = tex(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, n[0], n[1], 0, gl.RED, gl.UNSIGNED_BYTE, null)), fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const box = [b[0] - O[0], b[1] - O[1], b[2] - O[0], b[3] - O[1]], ch = []; const cx = (b[2] - b[0]) / (n[0] - 1), cy = (b[3] - b[1]) / (n[1] - 1);
    for (let j = 0; j < n[1] - 1; j += Q) for (let i = 0; i < n[0] - 1; i += Q) { let lo = 9e9, hi = -9e9; for (let y = j; y <= Math.min(n[1] - 1, j + Q); y += 2) for (let x = i; x <= Math.min(n[0] - 1, i + Q); x += 2) { const z = h[y * n[0] + x]; if (z < lo) lo = z; if (z > hi) hi = z; } const x0 = box[0] + i * cx, y1 = box[3] - j * cy; ch.push({ i, j, gi: gi + i / Q, gj: gj + j / Q, a: [x0, y1 - Q * cy, (lo - 140) * EX], b: [x0 + Q * cx, y1, hi * EX] }); }
    const g = { h, n, b, box, cx, cy, ch, ring, idx: ch.slice(), nx: (n[0] - 1) / Q, f: 1, sV: -1, hT: hT(h, n), nT: nT(h, n, b), aT: a, kT: k, sT: s, fb, tx: null }; for (const c of ch) c.g = g; return g; };
  const aC = im(iA), aR = im(iB);
  const core = mk(hC, CN, CORE, aC, im(iK), 0), ring = mk(hR, RN, RING, aR, im(iKb), 1);
  core.tx = [1 / iA.width, 1 / iA.height]; ring.tx = [1 / iB.width, 1 / iB.height]; for (const g of [core, ring]) g.mpp = (g.b[2] - g.b[0]) * g.tx[0];
  // índexs per nivell de detall (pas 1, 2, 4, 8) amb faldó
  const IDX = [1, 2, 4, 8].map((s) => { const a = [], v = (x, y) => y * 65 + x; for (let y = 0; y < 64; y += s) for (let x = 0; x < 64; x += s) a.push(v(x, y), v(x, y + s), v(x + s, y), v(x + s, y), v(x, y + s), v(x + s, y + s));
    for (let e = 0; e < 4; e++) for (let k = 0; k < 64; k += s) { const g = (q) => e === 0 ? v(q, 0) : e === 1 ? v(64, q) : e === 2 ? v(q, 64) : v(0, q), z = (q) => 4225 + e * 65 + q; a.push(g(k), g(k + s), z(k), z(k), g(k + s), z(k + s)); }
    const b = gl.createBuffer(); gl.bindVertexArray(null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(a), gl.STATIC_DRAW); return { b, n: a.length }; });
  const iD = (() => { const N = ND - 1, a = [], v = (x, y) => y * ND + x; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) a.push(v(x, y), v(x, y + 1), v(x + 1, y), v(x + 1, y), v(x, y + 1), v(x + 1, y + 1));
    for (let e = 0; e < 4; e++) for (let k = 0; k < N; k++) { const g = (q) => e === 0 ? v(q, 0) : e === 1 ? v(N, q) : e === 2 ? v(q, N) : v(0, q), z = (q) => ND * ND + e * ND + q; a.push(g(k), g(k + 1), z(k), z(k), g(k + 1), z(k + 1)); }
    const b = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(a), gl.STATIC_DRAW); return { b, n: a.length }; })();
  const vao0 = gl.createVertexArray();
  // vent
  const segB = gl.createBuffer(), vW = gl.createVertexArray(), SN = 10; gl.bindVertexArray(vW); gl.bindBuffer(gl.ARRAY_BUFFER, segB); gl.bufferData(gl.ARRAY_BUFFER, QL.seg * SN * 32, gl.DYNAMIC_DRAW); for (const l of [0, 1]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 32, l * 16); gl.vertexAttribDivisor(l, 1); }
  const segA = new Float32Array(QL.seg * SN * 8); let parts = [];
  const RN0 = qualitat === 'baixa' ? 4500 : 12000, rB = gl.createBuffer(), vR = gl.createVertexArray(), rA = new Float32Array(RN0 * 4).map(Math.random); gl.bindVertexArray(vR); gl.bindBuffer(gl.ARRAY_BUFFER, rB); gl.bufferData(gl.ARRAY_BUFFER, rA, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(0, 1); gl.bindVertexArray(null);
  const lB = gl.createBuffer(), vL = gl.createVertexArray(); let lin = null; gl.bindVertexArray(vL); gl.bindBuffer(gl.ARRAY_BUFFER, lB); [[0, 4, 0], [1, 4, 16], [2, 3, 32], [3, 3, 44]].forEach(([l, n, of]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 56, of); gl.vertexAttribDivisor(l, 1); }); gl.bindVertexArray(null);
  const blank = () => tex(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)));
  const fT = blank(), rT = blank(), oT = blank();

  // ---------- estat ----------
  const st = { sol: { az: 180, alt: 24 }, freezing: null, snowLine: 1800, snowMode: 'real', snowfall: 0, fresca: 0, sostre: 0, cotaFlocs: null, cintes: true, rain: 0, wind: null, clouds: 0.2, haze: 1, exposure: 1 };
  const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let cam = { x: 406500, y: 4680000, z: null, az: 0, pitch: 14, dist: 9000, fov: 42 }, V = null, field = null, ramp = null, ars = [], cbs = [], raf = 0, last = 0, T = 0, det = null, zon = null, hor = null, shOK = false, shV = 0, W = 1, H = 1, dead = false;
  const altG = (g, x, y) => { const fx = (x - g.b[0]) / g.cx, fy = (g.b[3] - y) / g.cy; if (fx < 0 || fy < 0 || fx >= g.n[0] - 1 || fy >= g.n[1] - 1) return null; const i = fx | 0, j = fy | 0;
    if (det && !g.ring) { const c = g.idx[(j >> 6) * g.nx + (i >> 6)]; if (c.zs) { const p = (fx - c.i) * 6 + 1, q = (fy - c.j) * 6 + 1, u = p | 0, v = q | 0, r = v * SM + u, s = p - u, t = q - v, z = c.zs; return (z[r] * (1 - s) + z[r + 1] * s) * (1 - t) + (z[r + SM] * (1 - s) + z[r + SM + 1] * s) * t; } }
    const a = fx - i, b = fy - j, k = j * g.n[0] + i, h = g.h; return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + g.n[0]] * (1 - a) + h[k + g.n[0] + 1] * a) * b; };
  // El tros carregat on cau un punt de fora de la zona central
  const trosA = (x, y) => { if (!zon) return null; const c = Math.floor((x - CORE[0]) / BW) - zon.o[0], r = Math.floor((CORE[3] - y) / BH) - zon.o[1]; return c < 0 || r < 0 || c >= zon.w || r >= zon.h ? null : zon.ocu[r * zon.w + c]; };
  const alt = (x, y) => { let z = altG(core, x, y); if (z != null) return z; const g = trosA(x, y); if (g && (z = altG(g, x, y)) != null) return z; return altG(ring, x, y) ?? (hor?.g ? altG(hor.g, x, y) : null); };
  const altS = (x, y) => { let g = ring; if (hor?.g && (x < g.b[0] + 500 || x > g.b[2] - 500 || y < g.b[1] + 500 || y > g.b[3] - 500)) g = hor.g; const fx = (x - g.b[0]) / g.cx, fy = (g.b[3] - y) / g.cy; if (fx < 1 || fy < 1 || fx >= g.n[0] - 3 || fy >= g.n[1] - 3) return null; const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, s = (p, q) => { const k = q * g.n[0] + p; return Math.max(g.h[k], (g.h[k - 1] + g.h[k + 1] + g.h[k - g.n[0]] + g.h[k + g.n[0]]) / 4); }; return (s(i, j) * (1 - a) + s(i + 1, j) * a) * (1 - b) + (s(i, j + 1) * (1 - a) + s(i + 1, j + 1) * a) * b; };
  function view() {
    const r = Math.PI / 180, tz = (cam.z ?? alt(cam.x, cam.y) ?? 800) * EX, a = cam.az * r, p = clamp(cam.pitch, 1, 89) * r, h = Math.cos(p) * cam.dist;
    const t = [cam.x - O[0], cam.y - O[1], tz]; const e = [t[0] - Math.sin(a) * h, t[1] - Math.cos(a) * h, tz + Math.sin(p) * cam.dist];
    const g = alt(e[0] + O[0], e[1] + O[1]); if (g != null && e[2] < (g + 70) * EX) e[2] = (g + 70) * EX;
    const f = norm([t[0] - e[0], t[1] - e[1], t[2] - e[2]]), s = norm(cross(f, [0, 0, 1])), u = cross(s, f);
    const as = W / H, fv = cam.fov * r, near = clamp(cam.dist * 0.02, 12, 400), P = persp(fv, as, near, 130000);
    const M = new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -dot(s, e), -dot(u, e), dot(f, e), 1]);
    V = { e, f, s, u, m: mul(P, M), tan: [Math.tan(fv / 2) * as, Math.tan(fv / 2)], as };
  }
  function resize() { const d = dpr(), w = Math.max(2, Math.round(canvas.clientWidth * d)), h = Math.max(2, Math.round(canvas.clientHeight * d)); if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; } W = w; H = h; view(); }
  const llum = () => { const a = st.sol.alt, day = clamp((a + 6) / 14, 0, 1), low = clamp(1 - a / 22, 0, 1), up = clamp(a / 3 + .2, 0, 1); const m = (x, y, t) => x.map((q, i) => q + (y[i] - q) * t); const c = st.clouds;
    const sun = m([3.0, 2.8, 2.5], [3.3, 1.95, 1.05], low * low).map((x) => x * up * (1 - c * .55));
    let ze = m([.045, .135, .40], [.12, .19, .38], low), hz = m([.33, .52, .80], [.86, .66, .52], low * low * .8); const g = [.42, .47, .54]; ze = m(ze, g.map((x) => x * .82), c * .8); hz = m(hz, [.62, .67, .73], c * .8); const pl = 1 - .42 * clamp(st.rain, 0, 1) * (st.snowLine > 1500 ? 1 : .35); ze = ze.map((x) => x * pl); hz = hz.map((x) => x * pl);
    const nz = [.006, .011, .030], nh = [.022, .034, .066]; const ll = clamp((-a - 4) / 6, 0, 1); if (ll) for (let i = 0; i < 3; i++) sun[i] += [.034, .046, .078][i] * ll * (1 - c * .6); return { day, sun, ze: m(nz, ze, day), hz: m(nh, hz, day) }; };
  const sunV = () => { const r = Math.PI / 180, nit = st.sol.alt < -4, a = (nit ? 118 : st.sol.az) * r, h = (nit ? 38 : Math.max(st.sol.alt, 1.2)) * r; return [Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), Math.sin(h)]; };
  function ombres(L = [core, ring]) { const s = sunV(); gl.useProgram(pSh.p); gl.bindVertexArray(vao0); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.uniform3fv(pSh.u.uSun, s); gl.uniform1f(pSh.u.uEx, EX); gl.uniform1i(pSh.u.uH, 0); gl.uniform4fv(pSh.u.uB2, ring.box); gl.uniform2i(pSh.u.uN2, ...ring.n); const hg = hor?.g; bind(1, pSh.u.uH2, ring.hT); bind(2, pSh.u.uH3, (hg || ring).hT); if (hg) { gl.uniform4fv(pSh.u.uB3, hg.box); gl.uniform2i(pSh.u.uN3, ...hg.n); } gl.activeTexture(gl.TEXTURE0);
    for (const g of L) { g.sV = shV; gl.uniform1f(pSh.u.uFb, g.ring ? 0 : hg ? 2 : 1); gl.uniform4fv(pSh.u.uB1, g.box); gl.bindFramebuffer(gl.FRAMEBUFFER, g.fb); gl.viewport(0, 0, g.n[0], g.n[1]); gl.bindTexture(gl.TEXTURE_2D, g.hT); gl.uniform2f(pSh.u.uCell, g.cx, g.cy); gl.uniform2i(pSh.u.uN, g.n[0], g.n[1]); gl.drawArrays(gl.TRIANGLES, 0, 3); } gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
  const bind = (u, l, t) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(l, u); };
  const skyU = (p, L, s) => { gl.uniform3fv(p.u.uSun, s); gl.uniform3fv(p.u.uSunC, L.sun); gl.uniform3fv(p.u.uHz, L.hz); gl.uniform3fv(p.u.uZe, L.ze); gl.uniform1f(p.u.uDay, L.day); gl.uniform1f(p.u.uCloud, st.clouds); gl.uniform1f(p.u.uT, T); };
  function wind(x, y) { const w = st.wind; if (!w) return null; if (w.u) { const [a, b, c, d] = w.bbox, i = clamp(Math.round((x - a) / (c - a) * (w.w - 1)), 0, w.w - 1), j = clamp(Math.round((d - y) / (d - b) * (w.h - 1)), 0, w.h - 1), k = j * w.w + i; return [w.u[k], w.v[k]]; } const r = w.dir * Math.PI / 180; return [-Math.sin(r) * w.speed, -Math.cos(r) * w.speed]; }
  function vent(dt) {
    if (!st.wind || st.cintes === false) return 0; const R = clamp(cam.dist * .95, 1200, 26000), gx = cam.x + Math.sin(cam.az * Math.PI / 180) * R * .25, gy = cam.y + Math.cos(cam.az * Math.PI / 180) * R * .25; const v0 = wind(cam.x, cam.y), sp = Math.hypot(...v0); const n = Math.round(clamp(.25 + sp / 55, 0, 1) * QL.seg); let k = 0;
    while (parts.length < n) parts.push({ l: 0 }); parts.length = n;
    for (const p of parts) { if (p.l <= 0 || Math.abs(p.x - gx) > R * 1.6 || Math.abs(p.y - gy) > R * 1.6) { p.x = gx + (Math.random() - .5) * 2 * R; p.y = gy + (Math.random() - .5) * 2 * R; p.m = p.l = 1.2 + Math.random() * 2.2; p.o = 25 + Math.random() * 90; p.t = null; }
      const w = wind(p.x, p.y), s = R / 9000 * 13; p.l -= dt; p.x += w[0] * s * dt * 1.6; p.y += w[1] * s * dt * 1.6; const A = Math.sin(Math.PI * clamp(p.l / p.m, 0, 1)); const L = (4 + Math.hypot(...w) * .6) * R / 9000 * 5, q = Math.hypot(...w) || 1; let a = null; const Z = []; for (let i = 0; i <= SN; i++) { const z = altS(p.x - w[0] / q * L * i, p.y - w[1] / q * L * i); if (z == null) break; Z.push(z); }
      // el vent no baixa a cada torrent: s'allisa l'altura de la cinta
      const Z0 = Z.slice(); for (let s = 0; s < 4; s++) for (let i = 1; i < Z.length - 1; i++) Z[i] = (Z[i - 1] + 2 * Z[i] + Z[i + 1]) / 4;
      for (let i = 0; i < Z.length; i++) { const x = p.x - w[0] / q * L * i, y = p.y - w[1] / q * L * i, z = Math.max(Z[i], Z0[i] - 20); const b = [x - O[0], y - O[1], z + p.o * R / 9000 + 12, A * (1 - i / SN)]; if (a) { segA.set(a, k * 8); segA.set(b, k * 8 + 4); k++; } a = b; } }
    gl.bindBuffer(gl.ARRAY_BUFFER, segB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, segA, 0, k * 8); return k; }
  // ---------- detall ----------
  // Arbre de peces: la de nivell 0 és tot un tros (uns 2 km), i cada nivell la parteix en quatre. Totes tenen una imatge de px × px.
  // Es demanen només les que es veuen i on la imatge de base ja no dona més de si, i es dibuixen quan han arribat.
  const fora = (pl, a, b) => pl.some((p) => p[0] * (p[0] > 0 ? b[0] : a[0]) + p[1] * (p[1] > 0 ? b[1] : a[1]) + p[2] * (p[2] > 0 ? b[2] : a[2]) + p[3] < 0);
  const lluny = (a, b) => Math.hypot(Math.max(a[0] - V.e[0], 0, V.e[0] - b[0]), Math.max(a[1] - V.e[1], 0, V.e[1] - b[1]), Math.max(0, V.e[2] - b[2]));
  const pesa = (c, l, i, j) => { const s = 1 << l, w = (c.b[0] - c.a[0]) / s, h = (c.b[1] - c.a[1]) / s, x = c.a[0] + i * w, y = c.b[1] - (j + 1) * h; return { c, l, i, j, a: [x, y, c.a[2]], b: [x + w, y + h, c.b[2] + 60], st: 0, t: null, us: 0, fills: null }; };
  const porta = async (q, signal) => { q = await q; if (q instanceof Blob || q instanceof ImageBitmap) return q; const r = await fetch(q, { signal }); if (!r.ok) throw new Error(r.status); return r.blob(); };
  // Relleu fi d'un tros. Si no n'hi ha, el de base, interpolat
  async function relleuFi(c) {
    let z = null;
    try { const q = await det.relleu?.(c.gi, c.gj); if (q) z = q instanceof Float32Array ? q : await fi(await (await porta(q)).arrayBuffer()); } catch { /* es queda el de base */ }
    if (dead || !det || c.g.mort) return;
    if (!z) { z = new Float32Array(SM * SM); const g = c.g, H = (x, y) => g.h[clamp(y, 0, g.n[1] - 1) * g.n[0] + clamp(x, 0, g.n[0] - 1)]; for (let y = 0; y < SM; y++) for (let x = 0; x < SM; x++) { const p = c.i + (x - 1) / 6, q = c.j + (y - 1) / 6, i = Math.floor(p), j = Math.floor(q), a = p - i, b = q - j; z[y * SM + x] = (H(i, j) * (1 - a) + H(i + 1, j) * a) * (1 - b) + (H(i, j + 1) * (1 - a) + H(i + 1, j + 1) * a) * b; } }
    const n = SD + 1, o = new Uint8Array(n * n * 4), dx = core.cx / 3, dy = core.cy / 3;
    for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++, k += 4) { const i = (y + 1) * SM + x + 1, nx = (z[i - 1] - z[i + 1]) / dx, ny = (z[i + SM] - z[i - SM]) / dy, q = .5 / Math.sqrt(nx * nx + ny * ny + 1); o[k] = (nx * q + .5) * 255; o[k + 1] = (ny * q + .5) * 255; o[k + 2] = (q + .5) * 255; o[k + 3] = 255; }
    c.zT = hT(z, [SM, SM]); c.nT = tex(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, o), { mip: true }); c.zs = z;
  }
  async function demana(p) {
    const D = det, m = 8 / (D.px - 16), w = (p.b[0] - p.a[0]) * m, h = (p.b[1] - p.a[1]) * m; p.cx = [p.a[0] - w, p.a[1] - h, p.b[0] + w, p.b[1] + h]; p.st = 1; p.ac = new AbortController(); D.vol++;
    try {
      const u = await D.imatge([p.cx[0] + O[0], p.cx[1] + O[1], p.cx[2] + O[0], p.cx[3] + O[1]], D.px, p.l, (p.c.gi << p.l) + p.i, (p.c.gj << p.l) + p.j, p.ac.signal); if (!u) { p.st = -1; p.t1 = Infinity; D.vol--; return; }
      const im = porta(u, p.ac.signal); im.catch(() => {});
      await (p.c.zp ||= relleuFi(p.c)); const b = await im; if (b instanceof Blob && !/^image/.test(b.type)) throw new Error('imatge');
      p.im = b instanceof ImageBitmap ? b : await createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); p.st = 2; D.mal = 0; if (p.c.g.mort) { p.im.close(); p.im = null; p.st = 0; }
    } catch (e) { if (p.ac.signal.aborted) p.st = 0; else { p.st = -1; p.t1 = performance.now(); D.mal++; } }
    D.vol--; if (det === D && !dead) D.canvi?.();
  }
  // Tria què es dibuixa: Map de tros → peces. Les que falten es demanen, primer les de més a prop
  function tria(pl) {
    const D = det, now = performance.now(), dib = new Map(), vol = [], q = 2 * V.tan[1] / H * Math.max(1, dpr() / 1.5); D.im++; let puja = 1, mou = false, pen = 0;
    const llesta = (p) => { if (p.st === 2 && puja > 0) { puja--; p.t = im(p.im); p.im.close(); p.im = null; p.st = 3; p.t0 = now; D.tex.push(p); } if (p.st === 2) { mou = true; pen++; } return p.st === 3; };
    const baixa = (p, out) => { p.us = D.im; const d = lluny(p.a, p.b); if (!llesta(p)) { if (p.st < 2) vol.push([d + p.l * 400, p]); return false; }
      if (p.l < D.nivells - 1 && (p.b[0] - p.a[0]) / D.px > d * q * 1.6) { p.fills ||= [0, 1, 2, 3].map((k) => pesa(p.c, p.l + 1, p.i * 2 + (k & 1), p.j * 2 + (k >> 1))); const v = p.fills.filter((f) => !fora(pl, f.a, f.b)), r = []; if (v.map((f) => baixa(f, r)).every(Boolean)) { out.push(...r); return true; } }
      const f = clamp((now - p.t0) / 450, 0, 1); p.f = p.l ? 1 : f; if (f < 1) mou = true; out.push(p); return true; };
    for (const c of D.tros) { if (fora(pl, c.a, [c.b[0], c.b[1], c.b[2] + 60])) continue; const d = lluny(c.a, c.b); if (c.g.mpp < d * q * 1.1 || d > D.abast || c.g.f < 1) continue; c.us = D.im; const r = []; if (baixa(c.arrel ||= pesa(c, 0, 0, 0), r)) dib.set(c, r); }
    const vull = new Set(vol.map((v) => v[1])); for (const p of D.cua) if (p.st === 1 && !vull.has(p)) { if (now - p.vist > 700) p.ac.abort(); } else p.vist = now; D.cua = D.cua.filter((p) => p.st === 1);
    vol.sort((a, b) => a[0] - b[0]); // Si el servidor falla, es torna a provar al cap de mig minut, i de una en una
    for (const [, p] of vol) { if (D.vol >= (D.mal > 2 ? 1 : D.alhora)) break; if (p.st === -1 && now - p.t1 > 3e4) p.st = 0; if (p.st === 0) { p.vist = now; D.cua.push(p); demana(p); } } D.falten = pen + vol.filter((v) => v[1].st >= 0).length;
    if (D.tex.length > D.max) { D.tex.sort((a, b) => a.us - b.us); while (D.tex.length > D.max && D.tex[0].us < D.im) { const p = D.tex.shift(); gl.deleteTexture(p.t); p.t = null; p.st = 0; } }
    // Els relleus dels trossos que fa estona que no es miren també es buiden, amb tot el que en penja
    const ple = D.tros.filter((c) => c.zs); if (ple.length > D.trossos) { ple.sort((a, b) => a.us - b.us); for (const c of ple.slice(0, ple.length - D.trossos)) { if (c.us === D.im || D.cua.some((p) => p.c === c)) continue; D.tex = D.tex.filter((p) => p.c !== c || gl.deleteTexture(p.t)); gl.deleteTexture(c.zT); gl.deleteTexture(c.nT); c.zs = c.zp = c.zT = c.nT = c.arrel = null; } }
    if (mou) D.canvi?.(); return dib;
  }
  // ---------- zones de fora de la central ----------
  // Fins que un tros no fa falta, hi ha l'entorn (40 m per píxel); llavors se'n demanen el relleu de 30 m, la imatge i la màscara,
  // primer dels més propers. L'horitzó (tot el Pirineu, més groller) es demana amb el primer tros. Si res falla, es queda el que hi havia.
  async function porten(noms) { const [h, a, k] = await Promise.all(noms.map(async (n) => { const r = await fetch(n); if (!r.ok) throw new Error(n); return r.blob(); })), o = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }; return Promise.all([h.arrayBuffer(), createImageBitmap(a, o), createImageBitmap(k, o)]); }
  // Quins blocs tenen terreny propi: allà no es dibuixa l'entorn. La zona central també hi és, perquè no en quedi una ratlla a la unió.
  const CENTRE = { c: 0, r: 0, w: Math.round((CORE[2] - CORE[0]) / BW), h: Math.round((CORE[3] - CORE[1]) / BH), g: null };
  function ocupa() { zon.ocu.fill(null); const o = new Uint8Array(zon.w * zon.h); for (const t of [CENTRE, ...zon.tros]) if (t.g || t === CENTRE) for (let r = 0; r < t.h; r++) for (let c = 0; c < t.w; c++) { const k = (t.r - zon.o[1] + r) * zon.w + t.c - zon.o[0] + c; zon.ocu[k] = t.g; if (t === CENTRE || t.g.f >= 1) o[k] = 255; }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, oT); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, zon.w, zon.h, 0, gl.RED, gl.UNSIGNED_BYTE, o); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); }
  function llenca(g) { g.mort = true; for (const k of ['hT', 'nT', 'aT', 'kT', 'sT']) gl.deleteTexture(g[k]); gl.deleteFramebuffer(g.fb); if (!det) return; for (const p of det.cua) if (p.c.g === g) p.ac.abort(); det.tex = det.tex.filter((p) => p.c.g !== g || gl.deleteTexture(p.t)); for (const c of g.ch) if (c.zT) { gl.deleteTexture(c.zT); gl.deleteTexture(c.nT); } det.tros = det.tros.filter((c) => c.g !== g); }
  async function carrega(t, noms, n, b, ring) {
    t.st = 1; const Z = zon; Z.vol++;
    try { const [h, a, k] = await porten(noms); if (dead || zon !== Z) return; const z = await altituds(h, n); if (dead || zon !== Z) return;
      const g = mk(z, n, b, im(a), im(k), ring, t.c, t.r); g.tx = [1 / a.width, 1 / a.height]; g.mpp = (b[2] - b[0]) * g.tx[0]; a.close(); k.close(); g.f = 0; g.t0 = performance.now(); t.g = g; t.st = 3; if (!ring) { ocupa(); if (det) det.tros.push(...g.idx); } else for (const q of Z.tros) if (q.g && q.g.sV > 0) q.g.sV = 0;
    } catch { t.st = -1; t.t1 = performance.now(); } finally { Z.vol--; if (zon === Z && !dead) Z.canvi?.(); }
  }
  // De lluny, un tros arriba amb la imatge petita; quan s'hi acosten, la gran la substitueix
  async function afina(t, nom) {
    const Z = zon, g = t.g; t.t1 = performance.now(); Z.vol++;
    try { const r = await fetch(nom); if (!r.ok) throw new Error(nom); const a = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); if (dead || zon !== Z || g.mort) return; gl.deleteTexture(g.aT); g.aT = im(a); g.tx = [1 / a.width, 1 / a.height]; g.mpp = (g.b[2] - g.b[0]) * g.tx[0]; a.close(); t.k = 'a'; } catch { /* es queda la petita, i es torna a provar d'aquí a mig minut */ }
    finally { Z.vol--; if (zon === Z && !dead) Z.canvi?.(); }
  }
  function zones(pl) {
    const Z = zon, now = performance.now(), q = 2 * V.tan[1] / H * Math.max(1, dpr() / 1.5), vull = []; Z.im++; let mou = false, ple = false;
    // Si es mira la zona central, només els que serien borrosos de debò: el que hi ha al fons no val prou per fer-lo baixar
    const k2 = cam.x > CORE[0] && cam.x < CORE[2] && cam.y > CORE[1] && cam.y < CORE[3] ? 2.8 : 1.4;
    const u = (n) => Z.url(n), k = Z.lleuger || QL.t !== 'alta' ? 'm' : 'a', grossa = (d) => d * q * 1.1 < 15.2; // la imatge petita té 15,2 m per píxel: més a prop, cal la gran
    for (const t of [...Z.tros, hor]) { if (t.st === -1 && now - t.t1 > 3e4) t.st = 0; if (t.g && t.g.f < 1) { t.g.f = still ? 1 : clamp((now - t.g.t0) / 500, 0, 1); mou = true; if (t.g.f >= 1) ple = true; } }
    if (ple) ocupa();
    if (!Z.atura?.()) for (const t of Z.tros) { if (fora(pl, t.a, t.b)) continue; const d = lluny(t.a, t.b); if (ring.mpp < d * q * k2 || d > 45000) continue; t.us = Z.im; if (t.st < 3 || (t.k === 'm' && k === 'a' && grossa(d))) vull.push([d, t]); }
    vull.sort((a, b) => a[0] - b[0]); for (const [d, t] of vull) { if (Z.vol >= 2) break; const n = `${t.d || ''}${t.c}_${t.r}`; if (t.st === 3) { if (!(now - t.t1 < 3e4)) afina(t, u(`${n}-a.webp`)); } else if (t.st === 0) carrega(t, [u(`${n}.bin`), u(`${n}-${t.k = grossa(d) ? k : 'm'}.webp`), u(`${n}-k.webp`)], [t.w * Q + 1, t.h * Q + 1], [CORE[0] + t.c * BW, CORE[3] - (t.r + t.h) * BH, CORE[0] + (t.c + t.w) * BW, CORE[3] - t.r * BH], 0); }
    if (hor.st === 0 && Z.vol < 2 && Z.tros.some((t) => t.g)) carrega(hor, ['horitzo.bin', `horitzo-${k}.webp`, 'horitzo-k.webp'].map((n) => u((hor.d || '') + n)), hor.n, hor.box, 1);
    // Els trossos que fa més estona que no es miren deixen lloc als nous
    const c = Z.tros.filter((t) => t.g); if (c.length > Z.max) { c.sort((a, b) => a.us - b.us); let n = c.length - Z.max; for (const t of c) { if (!n || t.us === Z.im) break; llenca(t.g); t.g = null; t.st = 0; n--; ple = true; } if (ple) ocupa(); }
    Z.falten = Z.vol + vull.filter((v) => v[1].st >= 0 && v[1].st < 3).length; if (mou) Z.canvi?.();
    const v = Z.tros.filter((t) => t.g && !fora(pl, t.a, t.b)).map((t) => t.g); if (hor.g) v.push(hor.g);
    // Les ombres dels trossos que es veuen, de dos en dos perquè no hi hagi cap estrebada quan es mou el sol
    const o = v.filter((g) => g.sV !== shV); if (o.length) { const nous = o.filter((g) => g.sV < 0), ara = [...nous, ...o.filter((g) => g.sV >= 0).slice(0, 2)]; ombres(ara); if (ara.length < o.length) Z.canvi?.(); }
    return v;
  }
  const plans = (m) => { const o = []; for (const [i, s] of [[0, 1], [0, -1], [1, 1], [1, -1]]) o.push([m[3] + s * m[i], m[7] + s * m[4 + i], m[11] + s * m[8 + i], m[15] + s * m[12 + i]]); return o; };
  function render(dt = 0) {
    if (dead) return; if (!V) resize(); T += dt; if (st.snowfall) st.fresca = clamp(st.fresca + dt * st.snowfall * .02, 0, 1);
    if (!shOK) { shV++; shOK = true; ombres(); } const L = llum(), s = sunV(), exp = (.80 + (1 - L.day) * 1.5 + st.clouds * .12) * st.exposure;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    // cel
    gl.disable(gl.DEPTH_TEST); gl.useProgram(pS.p); gl.bindVertexArray(vao0); skyU(pS, L, s); gl.uniform1f(pS.u.uExp, exp); gl.uniform2f(pS.u.uTan, ...V.tan); gl.uniformMatrix3fv(pS.u.uR, false, [...V.s, ...V.u, -V.f[0], -V.f[1], -V.f[2]]); gl.drawArrays(gl.TRIANGLES, 0, 3);
    // relleu
    gl.enable(gl.DEPTH_TEST); const pl = plans(V.m), mes = zon ? zones(pl) : [], dib = det && tria(pl), hg = hor?.g;
    if (mes.length) gl.enable(gl.DEPTH_TEST), gl.bindFramebuffer(gl.FRAMEBUFFER, null), gl.viewport(0, 0, W, H);
    const terra = (p) => { gl.useProgram(p.p); const u = p.u; skyU(p, L, s); gl.uniformMatrix4fv(u.uM, false, V.m); gl.uniform1f(u.uEx, EX); gl.uniform3fv(u.uCam, V.e); gl.uniform1f(u.uExp, exp); gl.uniform1f(u.uQ, qualitat === 'baixa' ? 0 : 1);
    gl.uniform1f(u.uHaze, (27000 - st.clouds * 5000) * st.haze / (1 + st.rain * .45)); gl.uniform4f(u.uCore, CORE[0] - O[0], CORE[1] - O[1], CORE[2] - O[0], CORE[3] - O[1]);
    gl.uniform1f(u.uFz, st.freezing ?? 0); gl.uniform1f(u.uFzA, st.freezing == null ? 0 : .42 + .5 * L.day); gl.uniform1f(u.uFzF, .7 * dpr()); gl.uniform1f(u.uSl, st.snowLine); gl.uniform1f(u.uSm1, st.snowMode === 'real' ? 0 : 1); gl.uniform1f(u.uSc, st.snowMode === 'cota' ? 1 : 0); gl.uniform1f(u.uFresh, st.fresca); gl.uniform1f(u.uCe, st.sostre || 0);
    gl.uniform1f(u.uFo, field ? field.opacity : 0); if (field) gl.uniform4f(u.uFb, field.b[0] - O[0], field.b[1] - O[1], field.b[2] - O[0], field.b[3] - O[1]); gl.uniform1f(u.uRo, ramp || 0);
    gl.uniform1i(u.uAn, ars.length); gl.uniform1f(u.uNit, clamp(1 - L.day * 1.6, 0, 1)); gl.uniform4fv(u.uTw, POBLES.flatMap((q) => [q[0] - O[0], q[1] - O[1], q[2], q[3]])); if (ars.length) { gl.uniform4fv(u.uAr, ars.flatMap((a) => [a.x - O[0], a.y - O[1], a.r, 0])); gl.uniform4fv(u.uAc, ars.flatMap((a) => [...a.color, a.alpha])); }
    bind(4, u.uF, fT); bind(5, u.uR, rT); bind(10, u.uOc, oT); if (zon) gl.uniform4f(u.uOq, CORE[0] - O[0] + zon.o[0] * BW, CORE[3] - O[1] - zon.o[1] * BH, BW, BH); else gl.uniform4f(u.uOq, 0, 0, 0, 0); gl.uniform1f(u.uMx, 1); return u; };
    const malla = (u, g) => { bind(0, u.uH, g.hT); bind(1, u.uA, g.aT); bind(2, u.uNo, g.nT); bind(3, u.uK, g.kT); bind(6, u.uSh, g.sT); gl.uniform1f(u.uRing, g.ring); gl.uniform4fv(u.uBox, g.box); gl.uniform2i(u.uN, ...g.n); gl.uniform2f(u.uTx, ...g.tx); if (g.ring) { gl.uniform1f(u.uVora, g === ring && hg ? 1 - hg.f : 1); const b = g === ring ? CORE : RING; gl.uniform4f(u.uCore, b[0] - O[0], b[1] - O[1], b[2] - O[0], b[3] - O[1]); } gl.uniform1f(u.uMx, g.f); };
    if (dib?.size) { const u = terra(pD), k = core.cx * Q; let ga = null; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, iD.b);
      for (const [c, ps] of mes.length ? [...dib].sort((a, b) => (a[0].g === core ? 0 : 1 + mes.indexOf(a[0].g)) - (b[0].g === core ? 0 : 1 + mes.indexOf(b[0].g))) : dib) { if (c.g !== ga) malla(u, ga = c.g); bind(7, u.uDn, c.nT); bind(8, u.uHd, c.zT); gl.uniform4f(u.uDc, c.a[0], c.a[1], c.b[0], c.b[1]);
        for (const p of ps) { const e = SD >> p.l; bind(9, u.uD, p.t); gl.uniform4fv(u.uDb, p.cx); gl.uniform1f(u.uDa, p.f); gl.uniform2f(u.uDl, Math.log2(90 / (k / (1 << p.l) / det.px)), Math.log2(90 / ga.mpp)); gl.uniform3f(u.uC, p.i * e, p.j * e, e / (ND - 1)); gl.drawElements(gl.TRIANGLES, iD.n, gl.UNSIGNED_SHORT, 0); } } }
    const u = terra(pT);
    for (const g of [core, ...mes.filter((g) => !g.ring), ring, ...(hg ? [hg] : [])]) { malla(u, g);
      const dq = (c) => Math.hypot((c.a[0] + c.b[0]) / 2 - V.e[0], (c.a[1] + c.b[1]) / 2 - V.e[1]); g.ch.sort((a, b) => dq(a) - dq(b));
      for (const c of g.ch) { if (dib?.has(c) || fora(pl, c.a, c.b)) continue;
        const d = Math.hypot(Math.max(c.a[0] - V.e[0], 0, V.e[0] - c.b[0]), Math.max(c.a[1] - V.e[1], 0, V.e[1] - c.b[1]), Math.max(0, V.e[2] - c.b[2])) * QL.lod / (g === hg ? 7.4 : g.ring ? 3.6 : 1) * (cam.fov / 42); const l = d < 6500 ? 0 : d < 15000 ? 1 : d < 34000 ? 2 : 3;
        gl.uniform3f(u.uC, c.i, c.j, 1 << l); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, IDX[l].b); gl.drawElements(gl.TRIANGLES, IDX[l].n, gl.UNSIGNED_SHORT, 0); } }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); const px = [2 / W, 2 / H], dp = dpr();
    if (lin) { gl.useProgram(pL.p); gl.bindVertexArray(vL); gl.uniformMatrix4fv(pL.u.uM, false, V.m); gl.uniform1f(pL.u.uEx, EX); gl.uniform2f(pL.u.uPx, ...px); gl.uniform1f(pL.u.uW, lin.width * dp); gl.uniform1f(pL.u.uF, lin.fins); for (const [t, a] of [[0, lin.amagat], [1, 1]]) { t ? gl.enable(gl.DEPTH_TEST) : gl.disable(gl.DEPTH_TEST); gl.uniform1f(pL.u.uAl, a * lin.alpha); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lin.n); } gl.enable(gl.DEPTH_TEST); }
    const k = vent(dt); if (k) { gl.useProgram(pW.p); gl.bindVertexArray(vW); gl.uniformMatrix4fv(pW.u.uM, false, V.m); gl.uniform1f(pW.u.uEx, EX); gl.uniform2f(pW.u.uPx, ...px); gl.uniform1f(pW.u.uW, .85 * dp); gl.uniform4f(pW.u.uCol, 1, 1, 1, .72 * (.45 + .55 * L.day)); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, k); }
    if (st.rain > 0) { gl.useProgram(pR.p); gl.bindVertexArray(vR); const q = pR.u; gl.uniformMatrix4fv(q.uM, false, V.m); gl.uniform3fv(q.uCam, V.e); gl.uniform2f(q.uPx, px[0] * dp * .5, px[1] * dp * .5); gl.uniform1f(q.uEx, EX); gl.uniform1f(q.uT, T); gl.uniform1f(q.uSlv, st.cotaFlocs ?? st.snowLine); const w = wind(cam.x, cam.y) || [0, 0], b = .7 + .3 * L.day; gl.uniform4f(q.uCol, .86 * b, .91 * b, .97 * b, 1);
      for (const [B, f] of [[700, .3], [2600, .7]]) { const sc = B / 700, n = Math.round(RN0 * f * clamp(st.rain, 0, 1)); gl.uniform1f(q.uBoxS, B); gl.uniform1f(q.uLen, 15 * sc); gl.uniform3f(q.uVel, w[0] * 1.6 * sc, w[1] * 1.6 * sc, -190 * sc); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); } }
    if (st.rain > 0) { const a = st.rain * clamp(((st.cotaFlocs ?? st.snowLine) - V.e[2] / EX + 300) / 500, 0, 1) * .34; if (a > .01) { gl.disable(gl.DEPTH_TEST); gl.useProgram(pC.p); gl.bindVertexArray(vao0); const w = wind(cam.x, cam.y) || [0, 0], az = cam.az * Math.PI / 180; gl.uniform1f(pC.u.uT, T); gl.uniform1f(pC.u.uA, a); gl.uniform1f(pC.u.uAs, V.as); gl.uniform1f(pC.u.uB, .35 + .55 * L.day); gl.uniform1f(pC.u.uIn, clamp((w[0] * Math.cos(az) - w[1] * Math.sin(az)) / 90, -.6, .6) + .05); gl.drawArrays(gl.TRIANGLES, 0, 3); } }
    gl.depthMask(true); gl.bindVertexArray(null); for (const f of cbs) f(m);
  }
  function project(x, y, z = null) { if (!V) resize(); const zz = z ?? alt(x, y) ?? 0, a = x - O[0], b = y - O[1], c = zz * EX, M = V.m, w = M[3] * a + M[7] * b + M[11] * c + M[15]; const r = { sx: (M[0] * a + M[4] * b + M[8] * c + M[12]) / w, sy: (M[1] * a + M[5] * b + M[9] * c + M[13]) / w }; const d = [a - V.e[0], b - V.e[1], c - V.e[2]], D = Math.hypot(...d); let vis = w > 0;
    if (vis) { const n = Math.min(260, Math.ceil(D / 45)); for (let i = 1; i < n; i++) { const t = i / n; if (D * (1 - t) < 70) break; const h = alt(V.e[0] + d[0] * t + O[0], V.e[1] + d[1] * t + O[1]); if (h != null && h * EX > V.e[2] + d[2] * t + 14) { vis = false; break; } } }
    return { sx: (r.sx * .5 + .5) * canvas.clientWidth, sy: (.5 - r.sy * .5) * canvas.clientHeight, visible: vis, davant: w > 0, dist: D }; }
  function pick(px, py) { if (!V) resize(); const a = (px / canvas.clientWidth * 2 - 1) * V.tan[0], b = (1 - py / canvas.clientHeight * 2) * V.tan[1], d = norm([0, 1, 2].map((i) => V.f[i] + V.s[i] * a + V.u[i] * b)); let t = 20, pt = 0; for (let i = 0; i < 900 && t < 110000; i++) { const x = V.e[0] + d[0] * t, y = V.e[1] + d[1] * t, z = V.e[2] + d[2] * t, h = alt(x + O[0], y + O[1]); if (h != null && z < h * EX) { let lo = pt, hi = t; for (let k = 0; k < 14; k++) { const q = (lo + hi) / 2, g = alt(V.e[0] + d[0] * q + O[0], V.e[1] + d[1] * q + O[1]); if (g != null && V.e[2] + d[2] * q < g * EX) hi = q; else lo = q; } const X = V.e[0] + d[0] * hi + O[0], Y = V.e[1] + d[1] * hi + O[1]; return { x: X, y: Y, z: alt(X, Y) }; } pt = t; t += Math.max(18, h == null ? 60 : (z - h * EX) * .35); } return null; }
  const rgb = (c) => typeof c === 'string' ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) : c;
  const loop = (t) => { if (dead) return; raf = requestAnimationFrame(loop); const dt = last ? Math.min(.06, (t - last) / 1000) : 0; last = t; render(dt); };
  const m = {
    canvas, gl, EX, CORE, RING, get estat() { return { ...st }; }, get cam() { return { ...cam }; }, altitude: alt, project, pick, resize, sol,
    camera(c) { cam = { ...cam, ...c }; view(); return m; },
    set(o) { for (const k in o) { if (k === 'hour') { const d = o.hour instanceof Date ? o.hour : new Date(o.hour); st.sol = sol(d); shOK = false; } else if (k === 'sol') { st.sol = o.sol; shOK = false; } else st[k] = o[k]; } if ('snowfall' in o && !o.snowfall && !('fresca' in o)) st.fresca = 0; return m; },
    field(f) { if (!f) { field = null; return m; } field = { b: f.bbox, opacity: f.opacity ?? .7 }; if (f.source) { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, fT); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f.source); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); } return m; },
    // color segons l'altitud: stops = [[altitud, '#rrggbb' o [r,g,b], alfa?], …]
    ramp(r) { if (!r) { ramp = 0; return m; } const o = new Uint8Array(256 * 4), S = r.stops.map((s) => [s[0], rgb(s[1]), s[2] ?? 1]); for (let i = 0; i < 256; i++) { const z = 400 + 2600 * i / 255; let k = 0; while (k < S.length - 2 && z > S[k + 1][0]) k++; const a = S[k], b = S[Math.min(k + 1, S.length - 1)], f = clamp((z - a[0]) / ((b[0] - a[0]) || 1), 0, 1); for (let c = 0; c < 3; c++) o[i * 4 + c] = 255 * (a[1][c] + (b[1][c] - a[1][c]) * f); o[i * 4 + 3] = 255 * (a[2] + (b[2] - a[2]) * f); } gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, rT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, o); ramp = r.opacity ?? .6; return m; },
    areas(a) { ars = (a || []).slice(0, 24).map((q) => ({ ...q, color: rgb(q.color || '#ffffff'), alpha: q.alpha ?? .8 })); return m; },
    // ruta sobre el terreny: pts = [[x, y], …], colors = un color per punt; fins = tros dibuixat (0–1)
    linia(l) { if (!l) { lin = null; return m; } if (l.pts) { const n = l.pts.length - 1, o = new Float32Array(n * 14), q = l.pts.map((p, i) => [p[0] - O[0], p[1] - O[1], (p[2] ?? alt(p[0], p[1]) ?? 0) + 9, i / n]); for (let i = 0; i < n; i++) { o.set(q[i], i * 14); o.set(q[i + 1], i * 14 + 4); o.set(rgb(l.colors[i]), i * 14 + 8); o.set(rgb(l.colors[i + 1]), i * 14 + 11); } gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, lB); gl.bufferData(gl.ARRAY_BUFFER, o, gl.DYNAMIC_DRAW); lin = { n, width: 3, alpha: 1, fins: 1, amagat: .22 }; } if (lin) for (const k of ['width', 'alpha', 'fins', 'amagat']) if (k in l) lin[k] = l[k]; return m; },
    onFrame(f) { cbs.push(f); return () => { cbs = cbs.filter((x) => x !== f); }; },
    // avança la simulació (vent, pluja) n passos sense dibuixar: per a proves i imatges fixes
    avanca(n = 40, dt = .05) { if (!V) resize(); for (let i = 0; i < n; i++) { T += dt; vent(dt); } return m; },
    // resolució màxima (píxels de pantalla per píxel CSS): per abaixar-la si l'aparell va just
    resolucio(d) { QL.dpr = d; resize(); return m; },
    // resolució exacta, sigui quina sigui la pantalla: per a les captures. fixa(0) torna a la de sempre
    fixa(d) { fixa = d; resize(); return m; },
    // Imatge i relleu més fins de prop. imatge(caixa UTM, px, nivell, col, fila) i relleu(col, fila) tornen un URL, un Blob o una promesa;
    // canvi() avisa que cal tornar a dibuixar. detall(null) ho treu
    detall(o) { if (det) { for (const p of det.cua) p.ac.abort(); for (const p of det.tex) gl.deleteTexture(p.t); for (const c of det.tros) { if (c.zT) { gl.deleteTexture(c.zT); gl.deleteTexture(c.nT); } c.zs = c.zp = c.zT = c.nT = c.arrel = null; } } det = null;
      if (o) { const tros = core.idx.slice(); for (const t of zon?.tros || []) if (t.g) tros.push(...t.g.idx); const fluix = qualitat === 'baixa'; det = { px: fluix ? 640 : 1024, nivells: 3, max: fluix ? 26 : 48, trossos: fluix ? 16 : 40, alhora: fluix ? 4 : 6, abast: 10000, ...o, tros, tex: [], cua: [], vol: 0, mal: 0, im: 0, falten: 0 }; } return m; },
    // Zones de fora de la central. trossos: [{ c, r, w, h, d }] en blocs (d, la carpeta); url(nom) → adreça; horitzo: { n, box, d }; canvi() avisa que cal tornar a
    // dibuixar; atura(), si torna cert, no en demana cap de nou; lleuger: les imatges petites
    zones(o) { if (zon || !o) return m; const tot = [...o.trossos, CENTRE], c0 = Math.min(...tot.map((t) => t.c)), r0 = Math.min(...tot.map((t) => t.r)), w = Math.max(...tot.map((t) => t.c + t.w)) - c0, h = Math.max(...tot.map((t) => t.r + t.h)) - r0;
      const X = CORE[0] - O[0], Y = CORE[3] - O[1]; zon = { ...o, o: [c0, r0], w, h, ocu: new Array(w * h).fill(null), vol: 0, im: 0, falten: 0, max: qualitat === 'baixa' ? 4 : 8, tros: o.trossos.map((t) => ({ ...t, st: 0, g: null, us: 0, a: [X + t.c * BW, Y - (t.r + t.h) * BH, 300 * EX], b: [X + (t.c + t.w) * BW, Y - t.r * BH, 3200 * EX] })) };
      hor = { ...o.horitzo, st: 0, g: null, c: 0, r: 0 }; ocupa(); return m; },
    get carregats() { return zon ? { trossos: zon.tros.filter((t) => t.g).length, horitzo: !!hor.g, peces: det?.tex.length || 0, relleus: det?.tros.filter((c) => c.zs).length || 0 } : null; },
    get falten() { return (det ? det.falten + det.vol : 0) + (zon ? zon.falten : 0); },
    render, start() { if (!raf) { last = 0; raf = requestAnimationFrame(loop); } return m; }, stop() { cancelAnimationFrame(raf); raf = 0; return m; },
    dispose() { dead = true; m.stop(); gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
  resize(); return m;
}
