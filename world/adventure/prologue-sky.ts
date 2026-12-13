// Both looks share the world dome and its depth test. The dust is evaluated in
// world direction so the camera can bank across it without dragging the sky.
export const ADVENTURE_SKY_FRAGMENT = `
varying vec3 vWorld;
uniform float uTime;
uniform float uReveal;
uniform float uCanopyFlight;
uniform float uSpray;
uniform vec3 uMist;
uniform vec2 uOpening;
uniform vec3 uSunDirection;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}

vec3 nightSky(vec3 d) {
  vec2 p = vec2(d.x, d.y);
  vec2 cellUv=(p+vec2(1.0,.18))*vec2(35.,21.);
  vec2 cell=floor(cellUv);
  float starSeed=hash(cell+vec2(31.7,9.2));
  vec3 dust=vec3(0.);
  if (starSeed>.913) {
    vec2 local=fract(cellUv)-.5;
    vec2 starOffset=vec2(hash(cell+vec2(4.1,17.6)),hash(cell+vec2(19.3,2.7)))-.5;
    float star=1.-smoothstep(.010,.065,length(local-starOffset*.68));
    float sparse=smoothstep(.913,.995,starSeed);
    dust=mix(vec3(.23,.55,.66),vec3(.88,.62,.29),hash(cell+4.2))*star*sparse*.24;
  }
  // Both atmospheric contributions are zero until the first horizon light.
  if (uOpening.y<=.42) return dust;
  // Low atmospheric scatter stays behind the lit bridge and waterfalls.
  float dawn = smoothstep(.42,.72,uOpening.y);
  float horizon = exp(-17.*abs(p.y-.035)) * exp(-2.8*(p.x+.40)*(p.x+.40));
  float planetAir=smoothstep(.46,.66,uOpening.y)*(1.-smoothstep(.69,.89,uOpening.y));
  float curve=.018+.025*cos(p.x*3.6+.46)-.052*p.x*p.x;
  float airHaze=exp(-13.*abs(p.y-curve+.028))*smoothstep(.03,.79,-d.z);
  float ridgeFirst=1.-.58*smoothstep(.51,.68,uOpening.y);
  return dust*(1.-.62*dawn)+ridgeFirst*(dawn*horizon*vec3(.044,.027,.018)
    +planetAir*vec3(.010,.021,.030)*airHaze);
}

vec3 orbitingWorld(vec3 sky,vec3 direction,vec3 center,float radius,float rings){
  float facingCos=dot(direction,center);
  if(facingCos<=.75) return sky;
  vec3 right=normalize(cross(center,vec3(0.,1.,0.)));
  vec3 up=cross(right,center);
  vec2 p=vec2(dot(direction,right),dot(direction,up))/radius;
  float facing=smoothstep(.75,.92,facingCos);
  vec2 orbit=mat2(.93,.368,-.368,.93)*p;
  float ice=0.;
  vec3 iceColor=vec3(.89,.78,.58);
  if(rings>0.){
    float radial=length(orbit*vec2(1.,4.6));
    if(radial>1.23 && radial<2.03){
      ice=smoothstep(1.23,1.28,radial)*(1.-smoothstep(1.91,2.03,radial));
      ice*=.60+.14*cos(radial*35.)+.12*cos(radial*68.);
      sky=mix(sky,iceColor,ice*facing*rings*.65);
    }
  }
  float distance=length(p);
  // The ring can extend beyond the planet. Only shade the sphere once its
  // limb contributes to the pixel.
  if(distance>=1.008) return sky;
  float limb=(1.-smoothstep(.980,1.008,distance))*facing;
  float z=sqrt(max(0.,1.-dot(p,p)));
  float sunlight=smoothstep(-.34,.78,dot(vec3(p,z),normalize(vec3(-.72,.45,.61))));
  float latitude=p.y*.942+p.x*.335+.055*n(p*4.)+.014*sin(p.x*16.);
  float band=sin(latitude*35.)*.043+sin(latitude*12.+.8)*.12+.035*sin(latitude*76.);
  vec3 sphere=mix(vec3(.20,.42,.57),vec3(1.03,.86,.66),sunlight)
    +band*mix(vec3(.26,.54,.63),vec3(.96,.69,.55),sunlight);
  sphere=mix(sphere,vec3(.67,.86,1.),smoothstep(.83,.995,distance)*(.43+.30*sunlight));
  sky=mix(sky,sphere,limb*.89);
  return mix(sky,iceColor,ice*facing*rings*smoothstep(-.018,.020,-orbit.y)*limb*.76);
}

void main(){
  vec3 d=normalize(vWorld);
  vec3 night=vec3(.0015,.0021,.0034);
  if(uOpening.x>0.) night+=nightSky(d)*uOpening.x;
  if(uReveal<=0.) { gl_FragColor=vec4(night,1.); return; }
  float h=max(d.y,0.);
  vec3 c=mix(vec3(.60,.90,.99),vec3(.048,.31,.78),pow(h,.42));
  // A pale band of humid air rests on the valley rim.
  c=mix(c,vec3(.80,.93,.97),exp(-9.*h)*.42);
  vec3 sun=normalize(uSunDirection);
  float s=max(0.,dot(d,sun));
  // Four lobes: a wide warm wash, the glow, a tight halo and the hot core.
  c+=vec3(.46,.31,.15)*pow(s,7.)+vec3(.72,.49,.23)*pow(s,22.)+vec3(.9,.7,.42)*pow(s,120.)+vec3(1.5,1.26,.88)*pow(s,900.);
  // The sun lights the approach from the west. Its low scattered light
  // continues around the valley even when the bright disc is out of frame.
  float sunward=smoothstep(-.16,.75,dot(d.xz,normalize(sun.xz)));
  float horizon=1.-smoothstep(.025,.32,abs(d.y-.035));
  c+=vec3(.28,.129,.030)*horizon*sunward;
  // The cloud veil thins above the forest, exposing the same ringed planet
  // from the opening. Its position remains fixed throughout the climb.
  if(uCanopyFlight>0.){
    vec3 air=c*vec3(.215,.55,.88)+vec3(.62,.29,.086)*horizon*(.23+.85*sunward);
    if(d.y<.42){
      // Project a broken bank of cloud around the dome without a seam.
      vec2 p=d.xz*(5.6+6.*d.y)+vec2(.005,-.002)*uTime;
      float bank=.46*n(p)+.28*n(p*2.32)+.155*n(p*5.2)+.07*n(p*12.)+.035*n(p*27.);
      float edge=bank-.15-3.15*d.y;
      float glow=1.-smoothstep(.0,.22,abs(edge-.028));
      vec3 shadow=mix(vec3(.48,.70,.84),vec3(.93,.71,.54),sunward);
      vec3 cloud=mix(shadow,vec3(1.38,1.20,.97),glow*(.54+.33*sunward));
      air=mix(air,cloud,smoothstep(-.05,.023,edge)*smoothstep(-.095,.095,d.y));
    }
    c=mix(c,air,uCanopyFlight);
  }
  // The entire dome shares one twilight above the mist. Place the
  // northern planets over the stars, and the high cloud wisps in front.
  float summit=uCanopyFlight*smoothstep(54.,68.,cameraPosition.y);
  if(summit>0.){
    float south=smoothstep(-.56,.88,d.z);
    float height=smoothstep(-.04,.65,d.y);
    float amber=max(south,.82*sunward);
    vec3 horizonLight=mix(vec3(.35,.56,.82),vec3(1.7,.83,.40),amber);
    vec3 dusk=mix(horizonLight,vec3(.036,.17,.32),smoothstep(.015,.34,d.y));
    dusk=mix(dusk,vec3(.008,.027,.104),height);
    // A continuous projection over the zenith avoids a seam at the poles.
    vec2 cell=d.xz*(305./(1.+max(0.,d.y)));
    float star=hash(floor(cell));
    dusk+=smoothstep(.978,1.,star)*height*(1.-smoothstep(0.,.39,length(fract(cell)-.5)));
    dusk+=vec3(.68,.3,.09)*pow(s,9.)+vec3(1.,.68,.3)*pow(s,140.);
    if(d.z>.18){
      vec2 uv=d.xy;
      vec2 p=uv-vec2(-.235,.267);
      float r=length(p), radius=.162;
      vec2 light=p-vec2(.144,.074);
      float glow=exp(-9.*length(light));
      dusk+=vec3(1.6,.69,.19)*glow;
      float limb=abs(r-radius);
      float halo=exp(-34.*limb);
      float craters=n(p*36.)*.32+n(p*90.)*.20;
      vec3 moon=vec3(.015,.042,.084)*(1.+craters)+vec3(.07,.14,.16)*halo;
      dusk=mix(moon,dusk,smoothstep(radius-.001,radius+.001,r));
      dusk+=vec3(1.,.66,.30)*(halo*.13+exp(-460.*limb)*(.34+glow*2.));
      dusk+=vec3(3.,1.65,.56)*glow*glow*(.64+exp(-275.*abs(light.y))*.77);
    }
    float x=d.x-.36*d.z+.28*d.y+.012*uTime;
    float fold=.39+.096*sin(x*6.)+.072*n(vec2(x*9.,.05*uTime));
    float veil=exp(-12.*abs(d.y-fold))*(.26+.74*n(vec2(x*94.,1.)));
    dusk+=vec3(.07,.45,.32)*veil*smoothstep(-.44,.38,d.x)*smoothstep(-.75,.45,d.z);
    vec2 sky=d.xz*(6.+d.y*7.)+.012*uTime;
    float vapour=n(sky)*.65+n(sky*3.9)*.35;
    float deck=smoothstep(-.015,.155,d.y-.115*vapour);
    vec3 haze=c*mix(vec3(.48,.59,.78),vec3(1.06,.74,.62),amber);
    c=mix(c,mix(haze,dusk,deck),summit);
  }
  c=orbitingWorld(c,d,normalize(vec3(.23,.38,-1.)),.166,1.);
  c=orbitingWorld(c,d,normalize(vec3(-.38,.34,-1.)),.033,0.);
  if(d.y>.018 && d.y<.96){
    vec2 uv=d.xz/max(.12,d.y)*1.2+uTime*.002;
    vec2 cloudShape=uv*vec2(.68,1.27)+vec2(.44*sin(uv.y*.61),.19*sin(uv.x*.77));
    float cloud=n(cloudShape)*.55+n(cloudShape*2.15)*.29+n(cloudShape*4.2)*.15;
    float mask=(1.-.35*uCanopyFlight)*smoothstep(.39,.65,cloud)*smoothstep(.020,.13,d.y)*(1.-smoothstep(.72,.96,d.y));
    float exposed=smoothstep(.46,.72,cloud+.085*sunward);
    vec3 cloudShade=mix(vec3(.31,.53,.70),vec3(.68,.64,.60),sunward);
    vec3 cloudLight=mix(vec3(.94,1.10,1.18),vec3(1.32,1.11,.86),sunward*(.52+.36*horizon));
    c=mix(c,mix(cloudShade,cloudLight,exposed),mask*(.73-.61*summit));
    float cloudEdge=smoothstep(.39,.55,cloud)*(1.-smoothstep(.55,.69,cloud));
    c+=mix(vec3(.047,.072,.086),vec3(.158,.107,.059),sunward)*cloudEdge*mask*(1.-.65*summit)*(1.+1.4*uCanopyFlight);
    float highWind=d.x*5.4+d.z*3.3+uTime*.008;
    float ribbon=d.y-.456-.12*sin(highWind);
    float iceFilaments=pow(.5+.5*sin(49.*ribbon+cloud*4.2),5.);
    float cirrus=smoothstep(.42,.74,cloud)*exp(-24.*abs(ribbon))*iceFilaments;
    float secondRibbon=d.y-.66-.074*cos(highWind+1.9);
    cirrus+=.55*exp(-26.*abs(secondRibbon))*pow(.5+.5*cos(61.*secondRibbon+cloud*6.),4.);
    c=mix(c,mix(vec3(.78,.92,1.04),vec3(1.13,1.05,.91),sunward),cirrus*(.62-.52*summit));
  }
  if(uSpray>0.){
    float wisp=n(d.xy*vec2(5.,9.)+vec2(uTime*.25,d.z));
    c=mix(c,uMist,uSpray*(.79+.21*wisp));
  }
  float day=uReveal;
  if(uReveal<1.){
    float altitude=smoothstep(-.09,.38,d.y);
    float acrossRidge=smoothstep(-.52,.62,d.x);
    float lead=mix(.8,-.95,altitude)-.36*acrossRidge;
    day=clamp(uReveal+lead*uReveal*(1.-uReveal),0.,1.);
    // Keep the open sky a stop behind the lit rock as the front crosses the
    // saddle. The sky catches up as the camera drops toward the canopy.
    float rockFirst=smoothstep(.66,.727,uOpening.y)*(1.-smoothstep(.813,.902,uOpening.y));
    day*=1.-.57*rockFirst;
    c*=mix(vec3(1.),vec3(.76,.89,1.),rockFirst);
    float firstLight=exp(-11.*abs(d.y-.08-.13*uReveal));
    firstLight*=1.-smoothstep(-.38,.75,d.x);
    c+=vec3(.29,.105,.028)*firstLight*4.*uReveal*(1.-uReveal);
  }
  gl_FragColor=vec4(mix(night,c,day),1.);
}`;

export const VALLEY_SUN_POSITION = [-50,34,-23] as const;
export const VALLEY_SUN_DIRECTION_GLSL =
  `normalize(vec3(${VALLEY_SUN_POSITION.map(component=>component.toFixed(1)).join(',')}))`;
