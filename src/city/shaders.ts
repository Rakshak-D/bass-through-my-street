import { CELL, N, SIZE_M } from '../sim/geo';
import { HEAT, SHAKE, SLEPT } from '../heat';
import { SLEEP_LIMIT } from '../sim/loudness';

const rgb = (hex: string) => `vec3(${[1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(4)).join()})`;
const NIGHT = rgb('#1b1140');
/** The glow of a city on its own dust, where the ground meets the sky. */
const HAZE = rgb('#4a2168');
/** The same colours as `heat` in heat.ts, jumps included. */
const heat = `vec3 heat(float db){ vec3 c=${rgb(HEAT[0]![1])};
${HEAT.slice(1).map(([db, hex], i) => `c=mix(c,${rgb(hex)},${db > HEAT[i]![0] ? `clamp((db-${HEAT[i]![0]}.)/${db - HEAT[i]![0]}.,0.,1.)` : `step(${db}.,db)`});`).join('\n')}
return c; }`;
const HASH = 'float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }';
/** r, g: loudness before and now. b, a: when the last kick and this kick arrive. */
/** Whose sleep was saved, on the rows below the loudness. */
const SAVED = `float saved(float id){ vec4 h=texelFetch(uHomes,ivec2(int(id)%256,int(id)/256+textureSize(uHomes,0).y/2),0); return mix(h.r,h.g,uMix); }`;
const HOME = `uniform sampler2D uHomes; uniform float uTime,uMix,uAdd,uStill;
void home(float id,out float db,out float since,out float again){
  vec4 h=texelFetch(uHomes,ivec2(int(id)%256,int(id)/256),0); again=h.b<=uTime?1.:0.;
  db=mix(h.r,h.g,uMix)+uAdd; since=uTime-h.a; if(since<0.) since=uTime-h.b; if(since<0.){ since=99.; if(uStill<.5) db=-99.; }
  if(uStill>.5) since=.7;
}`;

export const HOMES_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aSide; layout(location=2) in vec3 aMeta;
uniform mat4 uView; uniform float uPick,uHover,uRise,uUp;
${HOME}
${SAVED}
${heat}
out vec3 vColour; out vec4 vWall; flat out vec4 vHome; out float vFar; out vec2 vSpot;
void main(){
  float db=-99., since=99., again=0.; vec3 p=aPos;
  if(aMeta.x>=0.) home(aMeta.x,db,since,again);
  float chosen=abs(aMeta.x-uPick)<.5&&aMeta.x>=0.?1.:0., over=abs(aMeta.x-uHover)<.5&&aMeta.x>=0.?1.:0.;
  float loud=smoothstep(44.,86.,db);
  // Bass lands: the building jumps, squashes and settles.
  float hop=since<.62?loud*exp(-since*7.)*sin(since*34.):0.;
  // Not the roof you are standing on, or it would hide the show.
  hop*=1.-chosen*uUp;
  // Nobody under the line gets a light. Just over it a few windows stay dark.
  float awake=aMeta.x>=0.?step(${SLEEP_LIMIT}.,db)*mix(.7,1.,smoothstep(${SLEEP_LIMIT}.,63.,db))*max(again,smoothstep(0.,.03,since)):0.;
  p.z=(p.z+clamp(p.z*hop*.42,-1.4,3.2))*uRise;
  if(aSide.z>1.5) p.z+=max(0.,hop)*3.2;
  vec3 c=aMeta.x>=0.?heat(db):${rgb('#271c56')};
  // The kick lands as light, never as another colour: a colour says how loud it is in there. Afterwards the glow fades until the next one.
  float felt=smoothstep(40.,75.,db);
  if(aMeta.x>=0.) c*=1.+felt*(.55*exp(-since*18.)-.24*smoothstep(1.,2.6,since));
  // Woken a moment ago, asleep now: the colour of sleep.
  float calm=aMeta.x>=0.?saved(aMeta.x):0.;
  c=mix(c,${rgb(SLEPT)}*(1.+.25*loud),calm*.86);
  float light=dot(normalize(vec3(aSide.xy,.001)),normalize(vec2(-.45,.9)).xyy*vec3(1,1,0));
  if(aSide.z<.5) c*=.62+.22*light+.10*smoothstep(0.,14.,aPos.z);
  else if(aSide.z<1.5) c*=1.02+(aMeta.z-.5)*.14;
  else c=mix(vec3(.07,.05,.16),c,.18)*(aSide.x==0.&&aSide.y==0.?1.9:1.1+.6*light);
  c=mix(c,vec3(1.),max(chosen*(aSide.z<.5?.10:.42),over*(aSide.z<.5?.14:.50)));
  vColour=c; vWall=vec4(aMeta.y,aPos.z,aSide.z,aMeta.z); vHome=vec4(awake,loud,aMeta.xz); vFar=length(aPos.xy); vSpot=aPos.xy;
  gl_Position=uView*vec4(p,1.);
}`;

export const HOMES_FS = `#version 300 es
precision highp float;
in vec3 vColour; in vec4 vWall; flat in vec4 vHome; in float vFar; in vec2 vSpot; uniform float uClock,uDetail,uHaze; out vec4 o;
${HASH}
void main(){
  vec3 c=vColour;
  if(vWall.z<.5){
    vec2 g=vec2(vWall.x/2.7,(vWall.y-.3)/3.), f=fract(g), cell=floor(g);
    float blur=fwidth(g.x)+fwidth(g.y), clear=1.-smoothstep(.45,1.3,blur);
    vec2 e=vec2(fwidth(g.x),fwidth(g.y))*.7+.01;
    float pane=smoothstep(.24-e.x,.24+e.x,f.x)*(1.-smoothstep(.76-e.x,.76+e.x,f.x))*smoothstep(.26-e.y,.26+e.y,f.y)*(1.-smoothstep(.78-e.y,.78+e.y,f.y))*step(.2,vWall.y);
    float seed=vHome.w, down=vWall.z*1000.-vWall.y, near=uDetail*(1.-smoothstep(.10,.42,blur));
    // Shops on the ground floor of some buildings, shut for the night.
    float shop=step(.62,hash(vec2(seed*517.,3.)))*step(vWall.y,3.1)*step(6.,vWall.z*1000.);
    pane*=step((cell.y+.78)*3.+.6,vWall.z*1000.)*(1.-shop);
    float r=hash(cell+vHome.w*vec2(371.,113.));
    // A few night owls anyway. Everyone else is up once the bass gets in.
    float lit=step(r,vHome.z<0.?.05:mix(.05,.92,vHome.x));
    float tv=step(.95,hash(cell+seed*71.))*uDetail;
    vec3 lamp=mix(mix(vec3(1.,.86,.50),vec3(1.,.74,.40),hash(cell*1.7+seed)),vec3(.55,.74,1.)*(.8+.2*sin(uClock*9.+r*40.)*sin(uClock*5.3+r*17.)),tv);
    vec3 glass=mix(c*.55,lamp,lit);
    // Darker where the wall meets the street, a pale lip where it meets the sky.
    vec3 wall=c*mix(.70,1.,smoothstep(0.,6.,vWall.y));
    wall*=1.+.16*(1.-smoothstep(.35,.45+fwidth(down),down))*clear;
    wall*=1.-.13*near*(1.-smoothstep(.03,.05+e.y,min(f.y,1.-f.y)));
    c=mix(wall,glass,pane*clear)+vec3(1.,.8,.45)*vHome.x*(1.-clear)*.10;
    if(near>0.){
      // A cross bar in each window, and balconies on some columns of flats.
      c=mix(c,c*.55,near*pane*(1.-smoothstep(.012,.02+e.x,abs(f.x-.5))));
      float deck=step(.68,hash(vec2(cell.x,seed*93.)))*step(3.,vWall.y)*step((cell.y+.78)*3.+.6,vWall.z*1000.)*(1.-shop);
      float rail=deck*step(.12,f.x)*step(f.x,.88)*step(f.y,.36);
      float bars=.55+.45*step(.5,fract(f.x*9.));
      c=mix(c,wall*(f.y>.31?1.55:f.y<.07?1.30:mix(1.,.72,bars)),rail*near);
      c*=1.-.30*deck*near*step(.12,f.x)*step(f.x,.88)*smoothstep(.93,1.,f.y);
      // Rolled shutters under a painted board.
      vec3 paint=.55+.45*cos(6.283*(hash(vec2(floor(g.x*.5),seed))+vec3(.02,.36,.62)));
      float board=step(2.35,vWall.y), edge=step(.04,fract(g.x*.5))*step(fract(g.x*.5),.96);
      vec3 shut=wall*(.62+.16*step(.5,fract(vWall.y*4.5)));
      c=mix(c,mix(shut,mix(c,paint,.34)*(.8+.5*vHome.x),board)*mix(.6,1.,edge),shop*near);
    }
  }
  else if(vWall.z<1.5&&uDetail>.5){
    // Roofs: old rain stains, and a slab grid close up.
    vec2 q=vSpot*.22; vec2 a=floor(q), b=fract(q); b=b*b*(3.-2.*b);
    float n=mix(mix(hash(a),hash(a+vec2(1,0)),b.x),mix(hash(a+vec2(0,1)),hash(a+vec2(1,1)),b.x),b.y);
    float px=fwidth(vSpot.x)+fwidth(vSpot.y); vec2 t=abs(fract(vSpot/2.4)-.5);
    c*=1.+(n-.5)*.15*(1.-smoothstep(1.2,3.,px));
    c*=1.-.09*step(.485,max(t.x,t.y))*(1.-smoothstep(.10,.30,px));
  }
  float fog=smoothstep(330.,540.,vFar); c=mix(c,mix(${NIGHT},${HAZE},uHaze),fog*.88);
  o=vec4(c,1.);
}`;

export const GROUND_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec4 aRoad;
uniform mat4 uView; out vec4 vRoad; out vec2 vAt; flat out float vKind;
void main(){ vRoad=aRoad; vAt=aPos.xy; vKind=aPos.z; gl_Position=uView*vec4(aPos.xy,0.,1.); }`;

export const GROUND_FS = `#version 300 es
precision highp float;
in vec4 vRoad; in vec2 vAt; flat in float vKind; uniform float uClock,uHaze; out vec4 o;
void main(){
  float far=length(vAt), a=1.; vec3 c=${rgb('#271a58')};
  if(vKind<.5) c=${rgb('#291c5c')};
  else if(vKind<1.5) c=${rgb('#1d2f5e')};
  else if(vKind<2.5) c=${rgb('#17418a')}+.03*sin(vAt.x*.35+uClock*.8+sin(vAt.y*.22+uClock*.5)*2.);
  else {
    float w=abs(vRoad.z), v=vRoad.y, soft=fwidth(v)+.05;
    a=1.-smoothstep(w*.5-soft,w*.5,abs(v));
    c=vKind<3.5?${rgb('#33276e')}:vKind<4.5?${rgb('#453488')}:${rgb('#3a2c74')};
    if(vKind>4.5) c=mix(c,${rgb('#6b58b0')},step(.55,fract(vRoad.x*.5)));
    else if(vRoad.z>5.){
      float u=vRoad.x, fine=1.-smoothstep(.25,1.1,fwidth(u)+fwidth(v));
      if(vKind>3.5) c=mix(c,${rgb('#8f7fd0')},(1.-smoothstep(.10,.22+soft*.5,abs(v)))*step(.5,fract(u/9.))*.6*fine);
      // Street lamps on alternate sides.
      float n=floor(u/27.), s=mod(n,2.)*2.-1.; vec2 l=vec2((fract(u/27.)-.5)*27.,v-s*w*.42);
      c+=vec3(1.,.66,.28)*exp(-dot(l,l)*.030)*.24+vec3(1.,.85,.6)*exp(-dot(l,l)*2.2)*.8;
    }
  }
  c=mix(c,${HAZE},uHaze*.8*smoothstep(260.,900.,far)); a*=1.-smoothstep(620.,980.,far); o=vec4(c*a,a);
}`;

export const FLAT_VS = `#version 300 es
precision highp float;
uniform mat4 uView; uniform float uHalf; out vec2 vUv; out vec2 vAt;
void main(){ vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1&1); vUv=c; vAt=(c*2.-1.)*uHalf*vec2(1.,-1.); gl_Position=uView*vec4(vAt,.02,1.); }`;

export const BASE_FS = `#version 300 es
precision highp float; in vec2 vAt; uniform float uHaze; out vec4 o;
void main(){ float far=length(vAt), a=max(1.-smoothstep(500.,980.,far),uHaze); vec3 c=mix(${rgb('#231650')},${HAZE},uHaze*smoothstep(200.,1100.,far)); o=vec4(c*a,a); }`;

export const WAVES_FS = `#version 300 es
precision highp float; in vec2 vUv; in vec2 vAt; uniform sampler2D uPicture; uniform float uGlow; out vec4 o;
void main(){ vec4 p=texture(uPicture,vUv); o=vec4(p.rgb*1.05,p.a*.92)*uGlow; }`;

/** The same waves standing up from the road, seen from somebody's roof. No mesh is stored: the grid is counted out. */
export const SWELL_VS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform mat4 uView; uniform sampler2D uPicture,uState; uniform float uRelief,uLoud,uPhase; uniform vec2 uMiddle,uSource; uniform int uGrid;
out vec4 vGlow; out float vHigh;
float level(vec2 cell){
  // Nine cells blended by a smooth curve, so the surface bends between them instead of stepping.
  ivec2 q=clamp(ivec2(cell),ivec2(1),ivec2(${N - 2})); vec2 f=clamp(cell-vec2(q),0.,1.);
  vec3 wx=vec3(.5*(1.-f.x)*(1.-f.x),.5+f.x*(1.-f.x),.5*f.x*f.x), wy=vec3(.5*(1.-f.y)*(1.-f.y),.5+f.y*(1.-f.y),.5*f.y*f.y);
  float p=0.;
  for(int j=-1;j<2;j++) for(int i=-1;i<2;i++){ vec2 s=texelFetch(uState,q+ivec2(i,j),0).rg; p+=mix(s.g,s.r,uPhase)*wx[i+1]*wy[j+1]; }
  return p*1.9*sqrt(1.+length(cell-uSource)*${(CELL * 0.55).toFixed(3)});
}
void main(){
  vec2 g=vec2(gl_VertexID%(uGrid+1),gl_VertexID/(uGrid+1))/float(uGrid)*2.-1.;
  vec2 at=uMiddle+g*120.;
  vec2 cell=vec2(at.x,-at.y)/${CELL}+${N / 2}.;
  float p=level(cell), rim=1.-smoothstep(.75,1.,max(abs(g.x),abs(g.y)));
  // Low around the speaker, or the first swell would swallow it.
  vHigh=clamp(abs(p),0.,1.2)*rim*smoothstep(1.5,8.,length(cell-uSource)*${CELL});
  vGlow=texture(uPicture,cell/${N}.)*rim*uRelief;
  gl_Position=uView*vec4(at,.05+vHigh*3.6*uRelief*uLoud,1.);
}`;
export const SWELL_FS = `#version 300 es
precision highp float; in vec4 vGlow; in float vHigh; out vec4 o;
void main(){
  // Deep pink in the trough, marigold on the way up, a pale lip only at the very top.
  vec3 c=mix(vec3(.55,.06,.42),vec3(.98,.17,.48),smoothstep(.02,.30,vHigh));
  c=mix(c,vec3(1.,.50,.20),smoothstep(.28,.62,vHigh));
  c=mix(c,vec3(1.,.74,.26),smoothstep(.58,.95,vHigh));
  c=mix(c,vec3(1.,.93,.74),smoothstep(1.0,1.2,vHigh));
  float a=clamp(vGlow.a*(.10+.86*smoothstep(.03,.55,vHigh)),0.,.94); o=vec4(c*a,a);
}`;

export const SIGNS_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aPos; layout(location=1) in vec4 aUv;
uniform mat4 uView; uniform vec2 uRight; out vec2 vUv;
void main(){
  vec2 d=vec2(cos(aUv.z),sin(aUv.z)); float flip=dot(d,uRight)<0.?-1.:1.; vec2 l=aPos.zw*flip;
  vUv=aUv.xy; gl_Position=uView*vec4(aPos.xy+d*l.x+vec2(-d.y,d.x)*l.y,.03,1.);
}`;
export const SIGNS_FS = `#version 300 es
precision highp float; in vec2 vUv; uniform sampler2D uSigns; out vec4 o;
void main(){ float a=texture(uSigns,vUv).a*.72; o=vec4(vec3(.80,.73,1.)*a,a); }`;

export const ZZZ_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec2 aWho;
uniform mat4 uView; uniform float uClock,uPixel,uDetail;
${HOME}
flat out float vFace; out float vAlpha;
void main(){
  float db,since,again; home(aWho.x,db,since,again);
  float up=step(${SLEEP_LIMIT}.,db)*(since<90.?1.:0.);
  float phase=fract(uClock*.22+aWho.y*7.), rise=uStill>.5?.4:phase;
  vec3 p=aPos; float size;
  if(up>.5){
    vFace=db>=${SHAKE}.?2.:1.; vAlpha=step(fract(aWho.y*13.7),uDetail>.5?.62:.55);
    p.z+=4.5+(uStill>.5?0.:abs(sin(uClock*5.+aWho.y*20.))*1.6); size=7.4;
  } else {
    vFace=0.; vAlpha=step(fract(aWho.y*13.7),.13)*smoothstep(0.,.2,rise)*(1.-smoothstep(.65,1.,rise))*.85;
    p.z+=2.+rise*11.; p.x+=sin(rise*7.+aWho.y*30.)*1.6; size=3.4+rise*3.;
  }
  gl_Position=uView*vec4(p,1.);
  gl_PointSize=clamp(size*uPixel/gl_Position.w,0.,64.);
  if(vAlpha<.01) gl_Position=vec4(2.,2.,2.,1.);
}`;
export const ZZZ_FS = `#version 300 es
precision highp float; flat in float vFace; in float vAlpha; uniform sampler2D uFaces; out vec4 o;
void main(){ o=texture(uFaces,vec2((gl_PointCoord.x+vFace)/3.,gl_PointCoord.y))*vAlpha; if(o.a<.02) discard; }`;

export const SPRITES_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec2 aShift; layout(location=2) in vec3 aUv;
uniform mat4 uView; uniform vec2 uScreen; out vec3 vUv;
void main(){ vUv=aUv; gl_Position=uView*vec4(aPos,1.); gl_Position.xy+=aShift*2./uScreen*gl_Position.w; }`;
export const SPRITES_FS = `#version 300 es
precision highp float; in vec3 vUv; uniform sampler2D uSheet; out vec4 o;
void main(){ o=texture(uSheet,vUv.xy)*vUv.z; }`;

/** Traffic and the speaker: real little models, lit like the houses. */
const INSTANCES = `layout(location=3) in vec4 iPlace; layout(location=4) in vec4 iShape; layout(location=5) in vec4 iLook;`;
export const SOLID_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aSide; layout(location=2) in float aPart;
${INSTANCES}
uniform mat4 uView; out vec3 vSide; out vec2 vHigh; flat out vec4 vLook; flat out float vPart; flat out float vSeed; out float vFar;
void main(){
  vec3 p=aPos;
  // Cones pump along the way they face.
  if(aPart>7.5&&aPart<9.5) p.x+=sign(aSide.x)*iLook.y*.055;
  p.xy*=iShape.x; p.z*=iShape.y;
  float cr=cos(iShape.w), sr=sin(iShape.w); p.yz=vec2(p.y*cr-p.z*sr,p.y*sr+p.z*cr);
  float c=cos(iPlace.w), s=sin(iPlace.w);
  vSide=vec3(aSide.x*c-aSide.y*s,aSide.x*s+aSide.y*c,aSide.z);
  vec3 at=vec3(iPlace.xy+vec2(p.x*c-p.y*s,p.x*s+p.y*c),iPlace.z+p.z);
  vHigh=vec2(aPos.z,iLook.w); vLook=iLook; vPart=aPart; vSeed=iShape.z; vFar=length(at.xy);
  gl_Position=uView*vec4(at,1.);
}`;
export const SOLID_FS = `#version 300 es
precision highp float; in vec3 vSide; in vec2 vHigh; flat in vec4 vLook; flat in float vPart,vSeed; in float vFar; uniform float uGhost; out vec4 o;
vec3 paint(float s){ return s<.30?vec3(.86,.84,.95):s<.48?vec3(.62,.60,.74):s<.62?vec3(.74,.16,.26):s<.76?vec3(.20,.33,.72):s<.88?vec3(.28,.24,.40):vec3(.95,.62,.18); }
void main(){
  vec3 n=normalize(vSide);
  float light=.50+.26*max(0.,n.z)+.24*dot(n,normalize(vec3(-.42,.62,.5)));
  int k=int(vPart+.5); vec3 c; float glow=0.;
  if(k==0) c=paint(vSeed);
  else if(k==1) c=vec3(.10,.09,.24)+.22*max(0.,n.z);
  else if(k==2) c=vec3(.07,.05,.14);
  else if(k==3){ c=vec3(1.,.94,.76)*(1.+vLook.x*.6); glow=vLook.w>.5||vLook.x>.5?1.:.35; }
  else if(k==4){ c=vec3(1.,.13,.22); glow=vLook.w>.5?1.:.45; }
  else if(k==5){ c=mix(vec3(.55,.26,.08),vec3(1.,.62,.10)*1.3,vLook.x); glow=vLook.x; }
  else if(k==6) c=${rgb('#ffb31f')}*(.80+.28*clamp(vHigh.x,0.,1.));
  else if(k==7) c=vec3(.13,.09,.27);
  else if(k==8){ c=vec3(.25,.18,.48)+vec3(.55,.10,.34)*vLook.y; }
  else if(k==9){ c=${rgb('#fb2a7b')}*(1.+vLook.y*.7); glow=.75; }
  else if(k==10) c=vec3(.12,.50,.30);
  else if(k==11) c=vec3(1.,.76,.16);
  else if(k==12) c=mix(vec3(.18,.36,.80),vec3(.80,.20,.30),step(.6,vSeed));
  else if(k==13){ c=mix(vec3(.16,.12,.30),vec3(1.,.84,.52),vLook.w>.5?.55:.12); glow=vLook.w>.5?.45:0.; }
  else c=paint(fract(vSeed*7.3));
  if(k>=6&&k<=9) light=mix(light,1.,.45);
  c*=mix(light*1.15,1.,glow);
  c=mix(c,${NIGHT},smoothstep(330.,540.,vFar)*.8*(1.-glow*.5));
  float a=vLook.z*(1.-uGhost*.62); o=vec4(c*a,a);
}`;
/** What each one throws on the road: a shadow, headlight beams, a red smear behind. */
export const BEAM_VS = `#version 300 es
precision highp float;
${INSTANCES}
uniform mat4 uView; uniform vec4 uReach; out vec2 vAt; flat out vec4 vLook; flat out vec4 vShape;
void main(){
  vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1&1); vAt=vec2(mix(-uReach.x,uReach.y,q.x),(q.y*2.-1.)*uReach.z)*iShape.x;
  float c=cos(iPlace.w), s=sin(iPlace.w); vLook=iLook; vShape=vec4(iShape.x,iPlace.z,iShape.yz);
  gl_Position=uView*vec4(iPlace.xy+vec2(vAt.x*c-vAt.y*s,vAt.x*s+vAt.y*c),.04,1.);
}`;
export const BEAM_FS = `#version 300 es
precision highp float; in vec2 vAt; flat in vec4 vLook; flat in vec4 vShape; uniform vec4 uReach; uniform vec2 uFoot; out vec4 o;
void main(){
  vec2 p=vAt/max(vShape.x,.01); float lift=clamp(1.-vShape.y/(8.*vShape.x),.25,1.);
  float shade=.62*lift*(1.-smoothstep(.55,1.25,length(p/uFoot)));
  vec3 c=vec3(0.);
  if(uReach.w>.5&&vLook.w>.5){
    float x=p.x-uFoot.x*.8, y=abs(p.y)-uFoot.y*.45;
    if(x>0.) c+=vec3(1.,.90,.66)*exp(-x*.16)*exp(-y*y/(.25+x*x*.035))*(.85+vLook.x*.6)*smoothstep(uReach.y,uReach.y*.6,p.x);
    c+=vec3(1.,.10,.20)*exp(-dot(p+vec2(uFoot.x*1.05,0.),p+vec2(uFoot.x*1.05,0.))*.40)*.75;
  }
  if(uReach.w>.5) c+=vec3(1.,.55,.08)*vLook.x*(1.-vLook.w)*exp(-dot(p,p)*.10)*.55;
  if(uReach.w<.5) c+=vec3(.98,.17,.48)*vLook.y*(1.-smoothstep(.6,2.6,length(p/uFoot)))*.55;
  o=vec4(c,shade)*vLook.z;
}`;

export const HALF = SIZE_M / 2;

/**
 * Where the bass is sent, and where people dance. The outline is the pair's real pattern in open air
 * at 63 Hz: a circle while the boxes stand together, a heart once they are aimed.
 */
export const AIM_FS = `#version 300 es
precision highp float; in vec2 vAt; uniform vec4 uAim,uFloor; uniform vec2 uFace; uniform float uTurned,uClock,uBass,uStill,uOver,uPixel; out vec4 o;
${HASH}
void main(){
  vec4 c=vec4(0.);
  if(uAim.w>.003){
    vec2 d=vAt-uAim.xy; float r=length(d), along=dot(d,uFace)/max(r,.01);
    float heart=abs(sin(${((2 * Math.PI * 63 * 1.4) / 343 / 2).toFixed(4)}*(1.+along))), R=uAim.z*mix(1.,heart,uTurned);
    float w=uPixel*mix(3.,2.2,uOver), edge=exp(-pow((r-R)/w,2.))+.5*exp(-pow((r-R)/(w*5.),2.)), in_=smoothstep(R,R*.55,r)*step(.5,R);
    // Rings roll outwards, but only where the bass really goes.
    float ring=pow(.5+.5*sin(r*.42-uClock*7.),6.)*(1.-uStill)*in_*smoothstep(2.,14.,r);
    vec3 warm=mix(vec3(.98,.17,.48),vec3(1.,.72,.16),clamp(r/max(R,1.),0.,1.));
    float strong=.45+.55*uTurned, a=clamp(mix(edge*.7+in_*.2+ring*.3,edge*.95+in_*.10+ring*.26,uOver)*strong,0.,1.)*uAim.w;
    c=vec4(mix(warm,vec3(1.,.93,.78),edge*edge*.5*uOver)*a,a*.85);
    // Behind the pair: the hush, in the colour of sleep.
    float hush=uTurned*smoothstep(-.35,-.95,along)*smoothstep(uAim.z*.95,0.,r)*smoothstep(1.5,5.,r)*uAim.w*(1.-uOver*.45);
    // Two waves meet there and leave almost nothing: faint rings that flicker out.
    hush*=.72+.5*pow(.5+.5*sin(r*.55-uClock*5.),8.)*(1.-uStill);
    c+=vec4(vec3(.42,.80,.95)*hush*.5,hush*.42)*(1.-c.a);
  }
  if(uFloor.w>.003){
    vec2 d=vAt-uFloor.xy; float r=length(d), tile=uFloor.z/2.6; mat2 m=mat2(.8,.6,-.6,.8); vec2 q=m*d/tile, id=floor(q), f=abs(fract(q)-.5);
    float on=hash(id+floor(uClock*(1.-uStill)*2.4)*7.), gap=smoothstep(.49,.43,max(f.x,f.y)), disc=smoothstep(uFloor.z,uFloor.z-tile*.12,r);
    vec3 lit=on<.34?vec3(1.,.70,.12):on<.62?vec3(.98,.17,.48):on<.8?vec3(1.,.95,.86):vec3(.42,.20,.62);
    float a=disc*uFloor.w, rim=smoothstep(tile*.34,0.,abs(r-uFloor.z))*uFloor.w;
    vec4 t=vec4(lit*gap*(.62+.38*uBass)*a,a*.95); t=mix(t,vec4(1.,.78,.35,1.)*rim,rim);
    c=t+c*(1.-t.a);
  }
  o=c;
}`;
