import {SUN_SHADOW_GLSL} from "./sun-shadow";
import {STONE_SURFACE_GLSL} from "./stone-shading";
// Shared fragment material for the physical terrain pass.  The mesh remains
// the existing particle/terrain contract; elevation is read from the same
// RGBA32F terrain texture so shading and arriving grains cannot disagree.
export function terrainFragment(common) {
  return `
in vec3 world;
in float depth;
uniform vec2 mouse;
uniform vec2 resolution;
uniform float aspect,travel,time;
uniform vec4 sonar[6];
uniform sampler2D terrainNormals;
uniform vec3 eye;
out vec4 color;
${common}
${SUN_SHADOW_GLSL}
${STONE_SURFACE_GLSL}

float rockValue(vec2 p){
  vec2 cell=floor(p),f=smoothstep(vec2(0.),vec2(1.),fract(p));
  float a=hash(cell.x+cell.y*157.31),b=hash(cell.x+1.+cell.y*157.31);
  float c=hash(cell.x+(cell.y+1.)*157.31),d=hash(cell.x+1.+(cell.y+1.)*157.31);
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}

void main(){
  float groundAge=travel-(3.45+delayAt(world)+3.15);
  if(groundAge<0.)discard;

  float groundY=world.y;
  vec2 terrainUv=clamp(vec2((world.x+100.)/200.,(45.-world.z)/205.),vec2(0.),vec2(1.));
  vec3 normal=normalize(texture(terrainNormals,terrainUv).rgb*2.-1.);
  if(normal.y<.05)normal=normalize(vec3(normal.x,.05,normal.z));
  vec3 geometricNormal=normal;
  StoneSurface stone=sampleStoneSurface(world,normal,.28);
  normal=stone.normal;
  float materialMacro=rockValue(world.xz*.045),materialRegion=rockValue(world.xz*.115);

  vec3 sunDir=normalize(vec3(-.55,.70,-.30));
  float diffuse=max(dot(normal,sunDir),0.);
  float ambient=.22+.22*normal.y;
  float shadow=directSun(world,geometricNormal);

  vec3 viewDir=normalize(eye-world);
  float rim=pow(1.-max(dot(normal,viewDir),0.),2.2);
  float spec=pow(max(dot(reflect(-sunDir,normal),viewDir),0.),24.)*.03*(1.-stone.roughness*.8);
  float macro=materialMacro,region=materialRegion;
  float strataPhase=groundY*.19+world.x*.013+world.z*.009+region*1.4;
  float strataWave=.5+.5*sin(strataPhase*6.283);
  float strataAA=max(fwidth(strataPhase)*3.14,.035);
  float strataBand=smoothstep(.32-strataAA,.68+strataAA,strataWave);
  float slope=1.-clamp(geometricNormal.y,0.,1.);
  vec3 deepRock=mix(vec3(.033,.041,.052),vec3(.075,.082,.088),macro*.72+region*.20);
  vec3 ledgeRock=mix(vec3(.090,.098,.103),vec3(.145,.135,.112),strataBand*.34+region*.18);
  vec3 rock=mix(deepRock,ledgeRock,smoothstep(.18,.82,slope)*(.22+.48*strataBand));
  // Keep the geological macro colour while real pores and erosion come from
  // the scan; material microdetail is mip-filtered, not a threshold pattern.
  vec3 scanned=stone.color*mix(vec3(.56,.61,.67),vec3(.73,.69,.60),region*.45);
  rock=mix(rock,scanned*(.88+.22*macro),stoneStrength*.82);
  vec3 lit=rock*(ambient*stone.occlusion+diffuse*shadow*.95)+rock*vec3(.12,.065,.018)*diffuse*shadow+vec3(.55,.62,.70)*spec;
  lit+=vec3(.12,.19,.28)*rim*.18;

  float beam=exp(-dot((gl_FragCoord.xy/resolution*2.-1.-mouse)*vec2(aspect,1.),(gl_FragCoord.xy/resolution*2.-1.-mouse)*vec2(aspect,1.))*7.);
  float sonarLight=0.,sonarContour=0.;
  for(int i=0;i<6;i++){
    vec4 q=sonar[i];
    if(q.w<=0.)continue;
    float radius=q.z*17.;
    float ring=exp(-pow((distance(world.xz,q.xy)-radius)/2.4,2.))*q.w;
    float halo=exp(-pow((distance(world.xz,q.xy)-radius)/9.,2.))*q.w*.18;
    sonarLight+=ring+halo;
    sonarContour+=exp(-pow((fract(groundY*.22)-.5)/.18,2.))*ring;
  }
  // Contours are a sonar after-image only; the idle scene is a material, not a
  // permanent cartographic grid.
  lit+=vec3(.72,.78,.84)*sonarContour*.42;
  lit+=vec3(.78,.60,.34)*(beam*.008+sonarLight*.42);
  lit+=vec3(.45,.55,.68)*formationLight(travel)*smoothstep(0.,.32,groundAge)*.08;

  vec3 fadeBase=vec3(.055,.085,.13)+rock*.05;
  lit=mix(fadeBase,lit,smoothstep(0.,.32,groundAge));

  float fog=1.-exp(-max(depth,0.)*.0055);
  vec3 sky=vec3(.055,.085,.13);
  lit=mix(lit,sky,clamp(fog,0.,.82));
  float surfaceAlpha=smoothstep(9.05,10.65,travel)*smoothstep(0.,.32,groundAge);
  color=vec4(max(lit,vec3(0.)),surfaceAlpha);
}`;
}
