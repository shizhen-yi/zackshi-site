// Star Chart art direction from the original look-development worktree.
// All draw passes, particle paths, expedition markers and sound layers run locally.
import {createMeridianArt} from "../meridian-art";
import {terrainFragment} from "../terrain-material";
import {makeHomes} from "../name";
import {heightWorld as terrainHeight, fillTerrainRows, landmarkAnchor} from "../land";
import {createLandmarkArt,VIRTUALPAD_BASE} from "../landmarks.js";
import {createWorldProps} from "../world-props.js";
import {bindSunShadow,disposeSunShadowFallback} from "../sun-shadow.js";
import {createStoneSurface} from "../stone-surface.js";
import {FINALE_SECONDS, FINALE_REST_SECONDS, finaleTrajectory} from "../finale";
import {DEFAULT_VARIANTS, NAME_VARIANTS} from "../variants";
import {createSecrets} from "../secrets";
import {playTransition} from "../transition";
import { reduce, FULL_CHARGE_SECONDS } from "../../state/machine";
import { PARTICLE_SPREAD_STEP, TRAIL_SAMPLE_STEP, QualityGovernor, settingsFor } from "../../core/quality";
import { railPose } from "../../core/rail";
import { landmarks, nearestUndiscovered } from "../../content";
import zh from "../../../messages/zh.json";
import en from "../../../messages/en.json";
export function createStarStage(root, options) {
const host=root.host;
const variants=options.variants??DEFAULT_VARIANTS;
const height=(x,z)=>terrainHeight(x,z,variants.land);
const nameMode=NAME_VARIANTS.indexOf(variants.name);
const secrets=createSecrets();
let finaleTime=0,finaleWait=0,finaleDelivered=options.finaleSeen??false;
let finaleEye=null,finaleLook=null;
let lastPose=null;
const saved=options.resume;
let departureData=saved?.departure??null;
let loadProgress=0, prepared=false, entered=saved?.entered??!options.requireEntry;
let arrival=0;
const reportLoad=value=>options.onLoadProgress?.(value);

const labels=options.locale==="zh"?zh.world:en.world;
const captions=new Map(Object.entries(en.world.stageLabels).map(([id,text])=>[text,labels.stageLabels[id]]));
const label=text=>captions.get(text)??text;
const controller=new AbortController(), signal=controller.signal;
const onKey=(type,listener)=>window.addEventListener(type,event=>{
  const target=event.composedPath()[0];
  if(event.ctrlKey||event.metaKey||event.altKey)return;
  if(target instanceof Element&&target.closest('button,a,input,textarea,select,summary,[contenteditable="true"],dialog[open]'))return;
  listener(event);
},{signal});
const onVisibility=callback=>document.addEventListener("visibilitychange",callback,{signal});
let alive=true,raf=0,frameNo=0;

// Entirely local: bespoke vector letterforms, GPU simulation, procedural terrain and audio.
const $ = id => root.getElementById(id), canvas = $('world');
const landLabels=landmarks.map(item=>{
  const el=document.createElement("button");el.type="button";el.className="land-label";el.hidden=true;
  el.dataset.landmark=item.id;
  el.textContent=options.landmarkNames?.[item.id]||item.id;
  el.addEventListener("click",()=>options.onInspect?.(item.id));
  root.appendChild(el);return {item,el};
});
if(options.locale==="zh"){
 for(const node of root.querySelectorAll('[aria-label]'))node.setAttribute('aria-label',label(node.getAttribute('aria-label')));
 for(const node of root.querySelectorAll('#prompt,#subprompt,#soundLabel,#chapterName,.center-label span,#caption span')){
   node.textContent=label(node.textContent);
 }
 const replay=root.querySelector('#replay');
 if(replay){
   const icon=replay.querySelector('svg');
   const text=labels.stageLabels.replay.replace(/\s*↗/g,'');
   replay.replaceChildren(document.createTextNode(`${text} `));
   if(icon)replay.append(icon);
 }
}
const DEBUG = Boolean(options.debug);
const gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, stencil:false, powerPreference:'high-performance'});
const fail = message => { options.onFatal(); $('fallback').style.display='grid'; if(message) $('fallbackText').textContent=message; };
if(!gl || !gl.getExtension('EXT_color_buffer_float')) { fail(); return () => {}; }
gl.getExtension('OES_texture_float_linear');
reportLoad(.08);
const mobile=matchMedia("(pointer: coarse)").matches;
const SW=mobile?256:1024, SH=mobile?256:512, COUNT=SW*SH;
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)};
const ease=x=>{x=clamp(x);return x*x*x*(x*(x*6-15)+10)};
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
let W=1,H=1,DPR=1,aspect=1,portrait=false,quality=1;
let cssWidth=1,cssHeight=1,finaleLayout={top:78,bottom:220},finalePlan={distance:1,targetY:.6};
let qualityTier=mobile?1:3;
let qualitySettings=settingsFor(qualityTier,mobile);
let drawBudget=qualitySettings.particles;
let bloomLevelCount=qualitySettings.bloomLevels;
let requestedSamples=qualitySettings.msaaSamples;
quality=qualitySettings.resolutionScale;
let breaks=0;
let state='idle',held=false,holdStart=0,charge=0,clock=0,journey=0,burst=0;
let exploreT=.08,exploreVelocity=0,nearestId=null,exploreTarget=null,focusLandmark=null;
const discovered=new Set();
let last=performance.now(),fpsFrames=0,fpsElapsed=0,fps=60,resetPending=true,contextLost=false;
let lastDrawCount=0;
let landSimulationCached=false,landCacheJourney=-1,lastSimulatedCount=0;
let finaleCachePortrait=null;
let reviewPaused=false,activePointer=null,lastAudioTick=-1,covered=false;
// The first direction study used a short-lived sonar ping to make the land
// readable. Keep those pings in the scene clock so they pause with the world
// and never become a separate UI animation.
const sonars=[];
const sonarData=new Float32Array(24);
for(const id of options.found||[])if(landmarks.some(item=>item.id===id))discovered.add(id);
const pointer={x:0,y:0,sx:0,sy:0,px:0,py:0,vx:0,vy:0,seen:false};
const vao=gl.createVertexArray();gl.bindVertexArray(vao);
const prefix='#version 300 es\nprecision highp float;\nprecision highp int;\n';
function program(vs,fs){
  const compile=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,prefix+source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const e=gl.getShaderInfoLog(s);gl.deleteShader(s);throw new Error(e)}return s};
  const v=compile(gl.VERTEX_SHADER,vs),f=compile(gl.FRAGMENT_SHADER,fs),p=gl.createProgram();gl.attachShader(p,v);gl.attachShader(p,f);gl.linkProgram(p);gl.deleteShader(v);gl.deleteShader(f);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));
  const uniforms=new Map();return{p,u(name){if(!uniforms.has(name))uniforms.set(name,gl.getUniformLocation(p,name));return uniforms.get(name)}};
}
function texture(w,h,format=gl.RGBA32F,data=null,linear=false){
  const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,format,w,h,0,gl.RGBA,format===gl.RGBA8?gl.UNSIGNED_BYTE:gl.FLOAT,data);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,linear?gl.LINEAR:gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,linear?gl.LINEAR:gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);return t;
}
function framebuffer(textures){const f=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f);textures.forEach((t,i)=>gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+i,gl.TEXTURE_2D,t,0));gl.drawBuffers(textures.map((_,i)=>gl.COLOR_ATTACHMENT0+i));if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Floating-point framebuffer is incomplete.');return f}
function bind(p,name,t,unit){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);gl.uniform1i(p.u(name),unit)}
function u1(p,n,v){gl.uniform1f(p.u(n),v)}
const quad=`out vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0.,1.);}`;
function pass(p,f,w,h){gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.viewport(0,0,w,h);gl.useProgram(p.p);gl.bindVertexArray(vao)}
const drawQuad=()=>gl.drawArrays(gl.TRIANGLES,0,3);

// Both aspect ratios share one mask texture; each particle keeps its identity.
// The same sample has a horizontal and a stacked home; resize never resamples identity.
const homeData=makeHomes(COUNT),terrainData=new Float32Array(COUNT*4);
const homeBounds=[0,2].map(offset=>{
  const min=[Infinity,Infinity],max=[-Infinity,-Infinity];
  for(let i=0;i<Math.min(COUNT,52000);i++)for(let axis=0;axis<2;axis++){
    const value=homeData[i*4+offset+axis];min[axis]=Math.min(min[axis],value);max[axis]=Math.max(max[axis],value);
  }
  return {min,max};
});
reportLoad(.18);
const homeTex=texture(SW,SH,gl.RGBA32F,homeData);
const terrainTex=texture(SW,SH,gl.RGBA32F,terrainData);
const terrainNormals=texture(SW,SH,gl.RGBA8,null,true);
const sim=Array.from({length:2},()=>{const pos=texture(SW,SH),vel=texture(SW,SH,gl.RGBA16F);return{pos,vel,f:framebuffer([pos,vel])}});
const departure=texture(SW,SH),departureF=framebuffer([departure]);let current=0;
const common=`
float hash(float p){uint x=floatBitsToUint(p+1.);x^=x>>16;x*=0x7feb352du;x^=x>>15;x*=0x846ca68bu;x^=x>>16;return float(x)/4294967296.;}
float quint(float t){t=clamp(t,0.,1.);return t*t*t*(t*(t*6.-15.)+10.);}
float delayAt(vec3 t){
  // A continuous arrival front joins the grains into ridges. Independent
  // per-row delays exposed rectangular strips when the depth mesh appeared.
  float cell=(t.z+160.)/12.,row=floor(cell);
  float ripple=mix(hash(row),hash(row+1.),smoothstep(0.,1.,fract(cell)));
  return (t.x+100.)/200.*1.5+ripple*.95;
}
float fallAt(vec3 land,float t){return clamp((t-3.45-delayAt(land))/3.15,0.,1.);}
// Let the arriving grains describe the ridges before their light settles into
// the dark exploration material. The envelope reaches zero at the same seam.
float formationLight(float t){return smoothstep(5.8,7.4,t)*(1.-smoothstep(9.2,11.5,t));}
vec3 starAt(vec3 t,float id){return vec3(t.x*1.4, t.y+26.+pow(hash(id+71.),.7)*115., (t.z+45.)*1.2);}
`;
const simulation=program(quad,`
uniform sampler2D positions,velocities,homes,terrain,depart;
uniform float dt,time,charge,travel,burst,mode,reset,portrait,screenAspect,halfHeight,ending,nameMode,assembly;
uniform vec2 mouse,velocity;
layout(location=0) out vec4 nextPosition;layout(location=1) out vec4 nextVelocity;
${common}
${finaleTrajectory}
vec3 trajectory(vec3 start,vec3 land,float id,float t){
  vec3 star=starAt(land,id);float spread=quint(t/2.8),align=quint((t-2.7)/2.);
  star.xz=mix(star.xz,land.xz,align);
  float fall=fallAt(land,t),descent=fall*fall*(3.-2.*fall);
  vec3 p=mix(start,star,spread);p.xy+=vec2(-start.y,start.x)*sin(spread*3.14159265)*.32;
  return mix(p,land,descent);
}
void main(){
  ivec2 ij=ivec2(gl_FragCoord.xy);float id=float(ij.y*${SW}+ij.x),seed=hash(id);
  vec4 ht=texelFetch(homes,ij,0),lp=texelFetch(positions,ij,0);vec3 home=vec3(mix(ht.xy,ht.zw,portrait),0.);
  vec3 p=lp.xyz,v=texelFetch(velocities,ij,0).xyz;float landed=0.;
  if(reset>.5){
    float angle=seed*6.28318;
    p=home+vec3(cos(angle),sin(angle),0.)*(.02+pow(hash(id+27.),3.)*1.3)*halfHeight;
    v=vec3(0.);
  }else if(mode<.5&&assembly<.999){
    float angle=seed*6.283185+time*(.025+seed*.035);
    vec3 cloud=vec3(cos(angle)*(1.+hash(id+39.)*1.7),sin(angle)*(.7+hash(id+17.)),hash(id+53.)*.08)*halfHeight;
    float gather=smoothstep(seed*.58,min(1.,seed*.58+.42),assembly);
    p=mix(cloud,home,gather);v=vec3(0.);
  }else if(mode>1.5){
    vec3 origin=texelFetch(depart,ij,0).xyz;
    p=finaleAt(origin,home,seed,ending);
    v=(p-finaleAt(origin,home,seed,max(0.,ending-.016)))/.016;
    landed=1.-smoothstep(0.,3.2,ending);
  }else if(mode<.5){
    // Integrate the gravity study's spring, pointer wake and inverse-square vortex
    // in screen-height units so the same gesture feels alike on phone and desktop.
    float h=min(dt,.033), grip=min(1.,charge*1.2);
    vec2 d=(mouse-p.xy)/halfHeight;
    float d2=dot(d,d);
    vec2 dv=(home.xy-p.xy)/halfHeight*(7.+seed*21.)*(1.-grip);
    if(grip>0.){
      if(nameMode<.5){
        float portraitGrip=mix(1.,.52,portrait);
        float radius=sqrt(d2)+.025;
        vec2 tangent=vec2(-d.y,d.x);
        float curl=1.0+grip*portraitGrip*.72/(radius+.28);
        // d points toward the pointer: particles outside the core need an
        // inward restoring force, otherwise a held vortex expands forever.
        // Stable particle-specific cores keep the grains spread across the
        // vortex instead of collapsing into a single overexposed orbit.
        float coreRadius=mix(.02,.52,seed)*mix(1.,.35,portrait);
        float rim=clamp(radius-coreRadius,-.16,.60);
        dv+=(tangent*curl+d*rim*1.9)*grip*portraitGrip*.58/(d2+.055);
      }else if(nameMode<1.5){
        float polarity=sign(home.x+.001);
        vec2 pole=vec2(polarity*.28,0.);
        vec2 field=vec2(d.x*1.15,d.y*.05)+pole;
        float separation=abs(home.x)+.16;
        float magneticGrip=mix(1.,.72,portrait);
        dv+=field*grip*magneticGrip*.58/(d2+.09);
        dv+=vec2(0.,sin(home.x*4.2+time*2.4)*.08)*grip*magneticGrip;
        dv+=vec2(-d.y,d.x)*polarity*grip*magneticGrip*.20/separation;
      }else{
        float radius=sqrt(d2)+.02;
        float band=floor(seed*3.)/2.;
        float orbit=.16+band*.20;
        float radial=(radius-orbit);
        float angular=.62+band*.22;
        dv+=d*radial*grip*7.2/(d2+.12);
        dv+=vec2(-d.y,d.x)*grip*angular/(radius+.18);
        dv+=vec2(cos(time*.7+band*6.28),sin(time*.7+band*6.28))*grip*.025;
      }
    }else if(d2<.12){
      float wake=exp(-d2/.022)*.9;
      dv+=(velocity*7.-d*min(length(velocity),1.)*11.)*wake;
      if(nameMode>.5&&nameMode<1.5)dv+=vec2(-d.y,d.x)*sin(home.x*5.)*wake*length(velocity)*13.;
      if(nameMode>1.5)dv+=vec2(-d.y,d.x)*wake*length(velocity)*32.;
    }
    if(burst>0.){
      v.xy-=d/(sqrt(d2)+.04)*(2.8+seed*5.5)*halfHeight*burst;
    }
    if(portrait>.5&&grip>0.){
      // A soft restoring field reserves portrait margins without clipping or
      // teleporting the particles. Damping absorbs outward vortex momentum.
      vec2 frameLimit=vec2(screenAspect*.80,.58);
      vec2 framePosition=p.xy/halfHeight;
      vec2 edge=smoothstep(frameLimit*.8,frameLimit,abs(framePosition));
      dv-=sign(framePosition)*max(abs(framePosition)-frameLimit*.86,vec2(0.))*96.*grip;
      dv-=v.xy/halfHeight*edge*8.*grip;
    }
    v.xy=(v.xy+dv*halfHeight*h)*pow(.052,h);
    v.z=0.; p+=v*h;
  }else{
    vec3 land=texelFetch(terrain,ij,0).xyz,start=texelFetch(depart,ij,0).xyz;
    float fall=fallAt(land,travel);
    // Acceleration then a soft instrument stop; no respawns or position discontinuities.
    landed=smoothstep(.94,1.,fall);
    vec3 target=trajectory(start,land,id,travel);
    v=(target-trajectory(start,land,id,max(0.,travel-.016)))/.016;p=target;
  }
  nextPosition=vec4(p,landed);nextVelocity=vec4(v,seed);
}`);

// A depth-writing interpolant connects only samples that have actually arrived.
const MESH=mobile?256:384,meshData=new Float32Array((MESH+1)*(MESH+1)*3),indices=new Uint32Array(MESH*MESH*6);
for(let y=0;y<=MESH;y++)for(let x=0;x<=MESH;x++){const i=(y*(MESH+1)+x)*3,wx=(x/MESH-.5)*200,wz=45-y/MESH*205;meshData.set([wx,0,wz],i)}
for(let y=0;y<MESH;y++)for(let x=0;x<MESH;x++){const a=y*(MESH+1)+x,i=(y*MESH+x)*6;indices.set([a,a+1,a+MESH+1,a+1,a+MESH+2,a+MESH+1],i)}
const meshVAO=gl.createVertexArray();gl.bindVertexArray(meshVAO);const mb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,mb);gl.bufferData(gl.ARRAY_BUFFER,meshData,gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);const ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);gl.bindVertexArray(vao);
const terrainProgram=program(`
layout(location=0)in vec3 position;uniform mat4 vp;out vec3 world;out float depth;void main(){world=position;vec4 p=vp*vec4(position,1.);depth=p.w;gl_Position=p;}`,
terrainFragment(common));
const terrainDepthProgram=program(`layout(location=0)in vec3 position;uniform mat4 vp;void main(){gl_Position=vp*vec4(position,1.);}`,`void main(){}`);
const particleProgram=program(`
uniform vec4 sonar[6];uniform sampler2D positions,terrain,nameVelocity;uniform float halfHeight;uniform mat4 vp;uniform vec2 mouse;uniform float aspect,dpr,time,charge,travel,mode,nameMode,portrait,ending,assembly,entryWave,sourceCount,subsetMode,subsetAlpha,fieldExposure;
out vec3 radiance;out float arrival;${common}
void main(){
  // Every draw fetches one real simulated ID. World mode uses an integer
  // permutation; no float multiplication or cross-ID position interpolation.
  uint sourceId=uint(gl_VertexID);
  if(subsetMode>.5)sourceId=(sourceId*${PARTICLE_SPREAD_STEP}u)%uint(sourceCount);
  ivec2 ij=ivec2(int(sourceId)%${SW},int(sourceId)/${SW});
  float id=float(sourceId),seed=hash(id);
  vec4 p=texelFetch(positions,ij,0),land=texelFetch(terrain,ij,0),velocityP=texelFetch(nameVelocity,ij,0);
  vec4 clip=vp*vec4(p.xyz,1.);gl_Position=clip;
  vec2 nd=clip.xy/clip.w;vec2 d=(nd-mouse)*vec2(aspect,1.);float beam=exp(-dot(d,d)*8.5);
  vec3 silver=vec3(.66,.75,.87),gold=vec3(1.,.83,.57);
  float scatter=min(mode,1.)*smoothstep(.05,2.6,travel);if(mode>1.5)scatter=1.-smoothstep(1.,7.5,ending);float spark=pow(seed,38.);
  float speed=length(velocityP.xy)/halfHeight;
  float wake=clamp(speed*.9,0.,1.);
  vec3 ink=mix(vec3(.50,.54,.62),vec3(1.,.72,.40),wake);
  ink=mix(ink,vec3(1.,.94,.85),clamp(speed*.35-.7,0.,1.));
  // Keep a readable body of cold grains between the bright name and the land.
  // A bounded exposure lift preserves it when the governor draws fewer IDs.
  float cloud=pow(seed,8.);
  float starLight=mode<1.5?(.020+cloud*.055+spark*.42+step(.998,seed)*1.1)*fieldExposure:.007+spark*.35+step(.998,seed)*1.6;
  float brightness=mix((.55+wake*1.7)*(.72+seed*.5),starLight,scatter);
  vec3 c=mix(ink,silver,scatter);
  float fog=exp(-max(0.,clip.w-35.)*.0038);
  float point=mix(1.45+wake*.9,1.1+spark*1.1+step(.998,seed)*1.6,scatter);
  if(p.w>0.){
    // Material of the first sketch. All distances are on the ground, so a
    // returning wave and its afterimage stay on the ridge while the camera moves.
    float contour=smoothstep(.72,1.,abs(fract(land.y*.42)-.5)*2.);
    float grain=.5+.5*sin(land.x*.31+sin(land.z*.17)*2.);contour*=mix(.5,1.,grain);
    float ring=0.,memory=0.;
    for(int i=0;i<6;i++){
      vec4 pulse=sonar[i];
      if(pulse.w<=0.)continue;
      float distanceToHit=distance(land.xz,pulse.xy);
      float radius=pulse.z*17.;
      float band=(distanceToHit-radius)/(2.+pulse.z*.8);
      ring+=exp(-band*band)*pulse.w*(.55+contour);
      memory+=(1.-smoothstep(radius-12.,radius,distanceToHit))*pulse.w*pulse.w*.6*contour;
      memory+=exp(-pow((distanceToHit-(radius-10.))/18.,2.))*pulse.w*.12*contour;
    }
    float light=exp(-dot(d,d)*11.)*(.34+contour*1.5)+ring*1.25+memory;
    vec3 terrainInk=mix(vec3(.34,.47,.65),vec3(1.,.74,.42),clamp(light*1.4,0.,1.));
    terrainInk=mix(terrainInk,vec3(1.,.95,.86),clamp(light-.8,0.,1.));
    float farArrival=.28*formationLight(travel)*exp(-max(0.,clip.w-120.)*.003);
    float depthFade=max(1.-smoothstep(36.,134.,clip.w),farArrival)*smoothstep(1.,7.,clip.w);
    c=mix(c,terrainInk,p.w);
    float ambient=.038+contour*.15+smoothstep(4.,12.,land.y)*.05;
    brightness=mix(brightness,(ambient+light*1.15)*depthFade,p.w);
    // The arriving grains settle into a solid material. Keep sparse mineral
    // sparks and scanner light, rather than a permanent dotted map overlay.
    brightness*=mix(1.,step(.998,seed)*.08+ring*.09+memory*.035,smoothstep(9.3,11.5,travel)*p.w);
    point=mix(point,clamp((1.05+light*1.25)*36./max(clip.w,.1),.95,4.5),p.w);
  }
  gl_PointSize=point*dpr*mix(1.,${mobile?"1.55":"1."},p.w);arrival=p.w;
  // The study uses 52k visible grains in the letters. Reveal the rest of the
  // field continuously as the camera pulls away into the star chart.
  float visibleInk=subsetMode>.5?step(id,51999.):1.;
  float visibility=mix(visibleInk,1.,min(mode,1.)*smoothstep(0.,1.4,travel));
  if(mode>1.5){
    float arrived=smoothstep(2.,7.5,ending);
    visibility=mix(1.,visibleInk,arrived);
    c=mix(c,vec3(1.,.9,.73),arrived*.65);
    brightness=mix(brightness,.82*(.7+seed*.6),arrived);
  }
  if(mode<.5){
    float emerged=smoothstep(seed*.6,seed*.6+.15,assembly);
    brightness*=mix(.1,1.,assembly)*emerged*mix(.34,1.,smoothstep(0.,.8,entryWave));
    float wave=exp(-pow((length(p.xy)-entryWave*halfHeight*2.)/(halfHeight*.12),2.));
    brightness+=wave*.65*smoothstep(0.,.05,entryWave)*(1.-smoothstep(.65,1.,entryWave));
    // Candidate material belongs to the name, not to the journey phase.
    if(nameMode<.5){
      float chargedRim=smoothstep(.72,1.,charge)*smoothstep(.12,.42,abs(length(nd)-.34));
      c=mix(c,gold,chargedRim*.18);
      brightness+=chargedRim*.055;
    }else if(nameMode<1.5){
      float poleTint=smoothstep(-1.0,1.0,nd.x);
      c=mix(c,mix(vec3(.58,.67,.82),gold,.34),poleTint*.11);
      brightness+=smoothstep(.72,1.,charge)*(.018+abs(nd.x)*.035);
    }else{
      float ring=abs(fract(length(nd)*3.2+seed*.18)-.5)*2.;
      float ringEdge=1.-smoothstep(.72,1.,ring);
      c=mix(c,gold,ringEdge*smoothstep(.7,1.,charge)*.05);
      brightness+=ringEdge*smoothstep(.72,1.,charge)*.035;
      brightness*=mix(1.,.12,smoothstep(.62,1.,charge));
    }
    brightness*=mix(1.,.62,portrait);
  }
  radiance=c*brightness*fog*visibility*subsetAlpha;
  if(clip.w<=0.){gl_Position=vec4(2.,2.,2.,1.);radiance=vec3(0.);}
}`,
`in vec3 radiance;in float arrival;out vec4 color;void main(){vec2 d=gl_PointCoord*2.-1.;float r=dot(d,d);if(r>1.)discard;float star=exp(-r*3.8)*(1.-smoothstep(.65,1.,r));float land=1.-smoothstep(.3,1.,sqrt(r));color=vec4(radiance*mix(star,1.45*land,arrival),1.);}`);
const trailProgram=program(`
uniform sampler2D positions,velocities;uniform mat4 vp;uniform float travel,sourceCount,fieldExposure;out vec3 radiance;${common}
void main(){uint logicalId=uint(gl_VertexID/2)*${TRAIL_SAMPLE_STEP}u;uint sourceId=(logicalId*${PARTICLE_SPREAD_STEP}u)%uint(sourceCount);int id=int(sourceId);ivec2 ij=ivec2(id%${SW},id/${SW});vec3 p=texelFetch(positions,ij,0).xyz,v=texelFetch(velocities,ij,0).xyz;float seed=hash(float(id));float tail=float(gl_VertexID%2);
 vec4 head=vp*vec4(p,1.);
 // Cap projected travel as well as world length: near-camera grains must not
 // turn into screen-height streaks while the same particles pass the lens.
 float speed=length(v),lengthLimit=min(2.6,max(.05,head.w)*.014);
 p-=normalize(v+vec3(.0001))*min(speed*.035,lengthLimit)*tail;gl_Position=vp*vec4(p,1.);
 float rain=smoothstep(4.6,5.9,travel)*(1.-smoothstep(8.2,9.4,travel))*.62;float expand=smoothstep(.4,1.5,travel)*(1.-smoothstep(3.2,4.5,travel))*.28;
 radiance=mix(vec3(.45,.55,.68),vec3(.8,.68,.46),step(.86,seed))*max(rain,expand)*min(speed*.009,.22)*(1.-tail*.9)*sqrt(fieldExposure);
}`,
`in vec3 radiance;out vec4 color;void main(){color=vec4(radiance,1.);}`);

// The atlas annotations attach to real particles; they travel with their stars.
const bitsFloat=new Float32Array(1),bitsUint=new Uint32Array(bitsFloat.buffer);
function particleHash(p){bitsFloat[0]=p+1;let x=bitsUint[0];x^=x>>>16;x=Math.imul(x,0x7feb352d);x^=x>>>15;x=Math.imul(x,0x846ca68b);x^=x>>>16;return(x>>>0)/4294967296}
const starCandidates=[];
for(let i=0;i<COUNT;i+=97){starCandidates.push([i,((i%SW)/(SW-1)-.5)*280,height(((i%SW)/(SW-1)-.5)*200,45-Math.floor(i/SW)/(SH-1)*205)+26+Math.pow(particleHash(i+71),.7)*115,(90-Math.floor(i/SW)/(SH-1)*205)*1.2])}
const asterisms=[
  [[-90,80,-40],[-75,95,-60],[-59,85,-50],[-42,105,-66]],
  [[35,125,-5],[52,113,-20],[66,123,-6],[82,106,-15],[75,92,-25]],
  [[-10,60,-70],[8,54,-85],[25,68,-92],[34,50,-80]],
  [[-90,53,15],[-75,60,5],[-61,43,12],[-49,49,2]]
];
const atlasIds=[];for(const group of asterisms){const ids=group.map(p=>{let best=0,d=Infinity;for(const s of starCandidates){const ds=(p[0]-s[1])**2+(p[1]-s[2])**2+(p[2]-s[3])**2;if(ds<d){d=ds;best=s[0]}}return best});for(let i=1;i<ids.length;i++)atlasIds.push(ids[i-1],ids[i])}
const atlasVAO=gl.createVertexArray();gl.bindVertexArray(atlasVAO);const ab=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,ab);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(atlasIds),gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,1,gl.FLOAT,false,0,0);gl.bindVertexArray(vao);
const atlasProgram=program(`layout(location=0)in float id;uniform sampler2D positions;uniform mat4 vp;uniform float dpr;void main(){int i=int(id);vec3 p=texelFetch(positions,ivec2(i%${SW},i/${SW}),0).xyz;gl_Position=vp*vec4(p,1.);gl_PointSize=7.*dpr;}`,
`uniform float travel,markers;out vec4 color;void main(){float a=smoothstep(2.,2.8,travel)*(1.-smoothstep(4.6,6.2,travel));vec3 c=vec3(.27,.32,.39)*.055;
if(markers>.5){vec2 p=abs(gl_PointCoord-.5);float cross=(1.-smoothstep(.035,.12,min(p.x,p.y)))*(1.-smoothstep(.32,.48,max(p.x,p.y)));c=vec3(.8,.68,.46)*cross*.26;}color=vec4(c*a,1.);}`);

const backdrop=program(quad,`
in vec2 uv;uniform vec2 resolution;uniform float time,travel,mode,ending,aspect,tanFov;uniform vec3 worldForward,worldRight,worldUp;out vec4 color;
float line(float d,float w){return 1.-smoothstep(w,w+1.1,abs(d));}
float skyHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float skyNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(skyHash(i),skyHash(i+vec2(1,0)),f.x),mix(skyHash(i+vec2(0,1)),skyHash(i+vec2(1,1)),f.x),f.y);}
vec3 worldSky(vec3 ray){
  float altitude=max(ray.y,0.);
  vec3 haze=vec3(.055,.085,.13);
  vec3 sky=mix(haze,vec3(.012,.028,.057),smoothstep(0.,.65,altitude));
  vec3 sun=normalize(vec3(-.55,.70,-.30));
  float facing=max(dot(ray,sun),0.);
  sky+=vec3(.20,.12,.055)*pow(facing,12.);
  sky+=vec3(.85,.57,.28)*pow(facing,600.);
  vec2 cloudPlane=ray.xz/(.18+max(ray.y,.025))*1.4+vec2(time*.0015,0.);
  float cloud=skyNoise(cloudPlane)*.56+skyNoise(cloudPlane*2.03+11.3)*.29+skyNoise(cloudPlane*4.11-8.1)*.15;
  float cloudMask=smoothstep(.49,.72,cloud)*smoothstep(.015,.15,ray.y);
  sky=mix(sky,vec3(.08,.11,.15)+vec3(.10,.065,.03)*pow(facing,4.),cloudMask*.55);
  return sky;
}
void main(){
  vec2 p=(uv-.5)*resolution;float scale=min(resolution.x,resolution.y),r=length(p),a=atan(p.y,p.x);
  float space=mode*smoothstep(1.,2.8,travel)*(1.-smoothstep(4.8,7.,travel));float intro=1.-min(mode,1.)*smoothstep(0.,2.,travel);
  vec3 c=vec3(.00035,.00046,.00068)+vec3(.0006,.0008,.0012)*exp(-dot(p/scale,p/scale)*4.);
  float ring=line(r-scale*.375,.25)*(intro*.5+space*.7);
  ring+=line(r-scale*.383,.2)*smoothstep(.95,1.,cos(a*72.))*intro*.35;
  float equator=line(p.y+p.x*.13,.2)*smoothstep(scale*.65,scale*.2,abs(p.x))*space*.35;
  float meridian=line(length(vec2(p.x*.57,p.y))-scale*.29,.2)*space*.35;
  float ticks=line(mod(p.x+scale*.025,scale*.05)-scale*.025,.2)*line(abs(p.y)-scale*.375,2.)*intro*.45;
  c+=vec3(.008,.0085,.0095)*(ring+equator+meridian+ticks);
  vec2 screen=uv*2.-1.;
  vec3 ray=normalize(worldForward+worldRight*screen.x*aspect*tanFov+worldUp*screen.y*tanFov);
  float worldMix=mode>1.5?1.-smoothstep(.2,4.,ending):min(mode,1.)*smoothstep(5.7,8.8,travel);
  c=mix(c,worldSky(ray),worldMix);
  color=vec4(c,1.);
}`);
const downsample=program(quad,`
in vec2 uv;uniform sampler2D source;uniform vec2 texel;uniform float first,etch;out vec4 color;void main(){vec3 c=texture(source,uv).rgb*.4;
c+=(texture(source,uv+texel*vec2(1,1)).rgb+texture(source,uv+texel*vec2(-1,1)).rgb+texture(source,uv+texel*vec2(1,-1)).rgb+texture(source,uv-texel).rgb)*.15;
float l=max(c.r,max(c.g,c.b));if(first>.5)c*=smoothstep(mix(.65,.25,etch),mix(1.8,1.,etch),l);color=vec4(c,1.);}`);
const blur=program(quad,`in vec2 uv;uniform sampler2D source;uniform vec2 direction;out vec4 color;void main(){vec3 c=texture(source,uv).rgb*.227027;c+=(texture(source,uv+direction*1.384615).rgb+texture(source,uv-direction*1.384615).rgb)*.316216;c+=(texture(source,uv+direction*3.230769).rgb+texture(source,uv-direction*3.230769).rgb)*.070270;color=vec4(c,1.);}`);
const instrumentBackdrop=program(quad,`
in vec2 uv;uniform sampler2D source;uniform float cover;out vec4 color;
void main(){color=vec4(mix(texture(source,uv).rgb,vec3(.0006,.0008,.0014),cover),1.);}`);
const composite=program(quad,`
in vec2 uv;uniform sampler2D scene,b0,b1,b2,b3,b4;uniform float time,etch,bloomCount;out vec4 color;
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){vec2 chroma=(uv-.5)*dot(uv-.5,uv-.5)*.001;vec3 c=vec3(texture(scene,uv+chroma).r,texture(scene,uv).g,texture(scene,uv-chroma).b);if(bloomCount>.5)c+=texture(b0,uv).rgb*.16*mix(1.,2.2,etch);if(bloomCount>1.5)c+=texture(b1,uv).rgb*.16*mix(1.,2.2,etch);if(bloomCount>2.5)c+=texture(b2,uv).rgb*.2*mix(1.,2.2,etch);if(bloomCount>3.5)c+=texture(b3,uv).rgb*.25*mix(1.,2.2,etch);if(bloomCount>4.5)c+=texture(b4,uv).rgb*.3*mix(1.,2.2,etch);
 vec2 p=uv-.5;c*=1.-dot(p,p)*.62;c=pow(aces(c*1.22),vec3(1./2.2));
 float grain=fract(52.9829189*fract(dot(gl_FragCoord.xy+floor(time*24.),vec2(.06711056,.00583715))));c+=(grain-.5)*.006;
 color=vec4(max(c,0.),1.);
}`);

let targets=[],sceneTarget,msF,msColor,msDepth,bloom=[],samples=0;
// A resolved HDR world frame survives the instrument's separate animation.
// It is refreshed only on opening or resize, never by advancing the world.
let dialBackdrop=null,dialBackdropDirty=false;
const supported=Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES));
const depthSupported=Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,gl.SAMPLES));
samples=Math.max(0,...supported.filter(s=>s<=4&&depthSupported.includes(s)));
function target(w,h){const t=texture(w,h,gl.RGBA16F,null,true),f=framebuffer([t]);const o={t,f,w,h};targets.push(o);return o}
function resize(force=false){
  const {width:innerWidth,height:innerHeight}=canvas.getBoundingClientRect();
  aspect=innerWidth/innerHeight;portrait=aspect<=1.05;
  cssWidth=innerWidth;cssHeight=innerHeight;updateFinalePlan();
  DPR=Math.min(devicePixelRatio||1,qualitySettings.dprCap,Math.sqrt(1900000/(innerWidth*innerHeight)))*qualitySettings.resolutionScale;
  const w=Math.max(2,Math.round(innerWidth*DPR)),h=Math.max(2,Math.round(innerHeight*DPR));if(!force&&w===W&&h===H)return;
  W=w;H=h;canvas.width=W;canvas.height=H;
  dialBackdropDirty=true;
  targets.forEach(t=>{gl.deleteTexture(t.t);gl.deleteFramebuffer(t.f)});targets=[];
  if(msF){gl.deleteFramebuffer(msF);gl.deleteRenderbuffer(msColor);gl.deleteRenderbuffer(msDepth)}
  sceneTarget=target(W,H);msF=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,msF);
  const candidates=requestedSamples?[requestedSamples,2].filter((value,index,array)=>array.indexOf(value)===index):[0];
  samples=Math.max(0,...candidates.filter(s=>supported.includes(s)&&depthSupported.includes(s)));
  msColor=gl.createRenderbuffer();gl.bindRenderbuffer(gl.RENDERBUFFER,msColor);gl.renderbufferStorageMultisample(gl.RENDERBUFFER,samples,gl.RGBA16F,W,H);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,msColor);
  msDepth=gl.createRenderbuffer();gl.bindRenderbuffer(gl.RENDERBUFFER,msDepth);gl.renderbufferStorageMultisample(gl.RENDERBUFFER,samples,gl.DEPTH_COMPONENT24,W,H);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,msDepth);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Multisample framebuffer is incomplete.');
  bloom=Array.from({length:bloomLevelCount},(_,i)=>{const bw=Math.max(2,W>>(i+1)),bh=Math.max(2,H>>(i+1));return[target(bw,bh),target(bw,bh)]});
}
const normalize=a=>{const l=Math.hypot(...a)||1;return a.map(v=>v/l)},cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function cameraMatrix(eye,at){const z=normalize(eye.map((x,i)=>x-at[i])),x=normalize(cross([0,1,0],z)),y=cross(z,x);return[x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1]}
function multiply(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)o[c*4+r]+=a[k*4+r]*b[c*4+k];return o}
const FOV=40*Math.PI/180;
function initialDistance(){return (portrait?5.2:8)/(Math.tan(FOV/2)*aspect)}
function railCamera(t,lookX=0,lookY=0){
  const pose=railPose(t,{x:lookX,y:lookY});
  const dx=pose.target[0]-pose.eye[0], dz=pose.target[2]-pose.eye[2], length=Math.hypot(dx,dz);
  const eye=[pose.eye[0]*.34-10,14.5+(pose.eye[1]-8)*.22+lookY*.9,pose.eye[2]*.36-46];
  const at=[eye[0]+dx/length*45,eye[1]-12+lookY*2.4,eye[2]+dz/length*45];
  return {eye,at};
}
const landmarkFootings={};
const landmarkPoints=new Map(landmarks.map(item=>{
  const {x,z,tangentX,tangentZ}=landmarkAnchor(item.id);
  let y=height(x,z)+2.3;
  const ground=(lx,lz)=>height(x+lx*tangentZ+lz*tangentX,z-lx*tangentX+lz*tangentZ);
  if(item.id==='virtualpad'){
    const {centers,halfWidth,halfDepth}=VIRTUALPAD_BASE;
    const left=Math.min(...centers)-halfWidth,right=Math.max(...centers)+halfWidth;
    // The bridge belongs above its two banks, not at the canyon-floor anchor.
    // Sample the deck footprint once; supports retain each bank's own height.
    let bank=-Infinity;
    for(let ix=0;ix<=40;ix++)for(let iz=0;iz<=8;iz++){
      bank=Math.max(bank,ground(left+(right-left)*ix/40,-halfDepth+halfDepth*2*iz/8));
    }
    y=bank+.45;
    landmarkFootings[item.id]=centers.flatMap(cx=>[-halfWidth,halfWidth].flatMap(dx=>[-halfDepth,halfDepth].map(lz=>[cx+dx,ground(cx+dx,lz)+.08-y,lz])));
  }
  if(item.id!=='virtualpad'){
    const corners=item.id==='zhiji'?[[-2.45,-1.42],[2.45,-1.42],[-2.45,1.42],[2.45,1.42]]:Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4)*.92,Math.sin(i*Math.PI/4)*.92]);
    landmarkFootings[item.id]=corners.map(([lx,lz])=>[lx,ground(lx,lz)-y-.12,lz]);
  }
  return [item.id,[x,y,z]];
}));
const landmarkPoint=id=>landmarkPoints.get(id);
const landmarkOrientations=Object.fromEntries(landmarks.map(item=>{
  const {tangentX,tangentZ}=landmarkAnchor(item.id);
  // Local Z follows the site's terrain relief; local X spans its banks.
  return [item.id,Math.atan2(tangentX,tangentZ)];
}));
const landmarkArt=createLandmarkArt(gl,{anchors:Object.fromEntries(landmarkPoints),orientations:landmarkOrientations,footings:landmarkFootings});
const worldProps=createWorldProps(gl,{height,landmarks:landmarkPoints,terrainResolution:MESH});
const stoneSurface=createStoneSurface(gl);
const shadowSize=mobile?1024:1536,shadowTexture=gl.createTexture(),shadowFramebuffer=gl.createFramebuffer();
gl.bindTexture(gl.TEXTURE_2D,shadowTexture);gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,shadowSize,shadowSize,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
gl.bindFramebuffer(gl.FRAMEBUFFER,shadowFramebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,shadowTexture,0);gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Sun shadow depth framebuffer is incomplete.');
gl.bindFramebuffer(gl.FRAMEBUFFER,null);
const sunDirection=normalize([-.55,.70,-.30]),sunCenter=[0,0,-55],sunEye=sunCenter.map((v,i)=>v+sunDirection[i]*180);
const sunProjection=[1/155,0,0,0,0,1/155,0,0,0,0,-2/399.9,0,0,0,-400.1/399.9,1];
const sunShadow={texture:shadowTexture,size:shadowSize,matrix:multiply(sunProjection,cameraMatrix(sunEye,sunCenter)),ready:false};
let shadowRenders=0;
function prepareSunShadow(){
  // All casters are static. Keep the map independent of camera, viewport and
  // dynamic quality changes, so exploration adds no shadow rendering passes.
  gl.bindFramebuffer(gl.FRAMEBUFFER,shadowFramebuffer);gl.viewport(0,0,shadowSize,shadowSize);
  gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.depthMask(true);gl.colorMask(false,false,false,false);gl.clearDepth(1);gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.useProgram(terrainDepthProgram.p);gl.bindVertexArray(meshVAO);gl.uniformMatrix4fv(terrainDepthProgram.u('vp'),false,sunShadow.matrix);gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_INT,0);
  worldProps.drawDepth(sunShadow.matrix);landmarkArt.drawDepth(sunShadow.matrix);
  gl.colorMask(true,true,true,true);gl.bindVertexArray(vao);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.disable(gl.DEPTH_TEST);sunShadow.ready=true;shadowRenders++;
}
const visibleLandmarks=[];
function projectPoint(point,m){const x=point[0],y=point[1],z=point[2],w=m[3]*x+m[7]*y+m[11]*z+m[15];return[(m[0]*x+m[4]*y+m[8]*z+m[12])/w,(m[1]*x+m[5]*y+m[9]*z+m[13])/w,w]}
function landPointFromPointer(){
  const {eye,at}=finalExplorationPose(exploreT,pointer.sx,pointer.sy);
  const f=normalize(at.map((v,i)=>v-eye[i])),right=normalize(cross(f,[0,1,0])),up=cross(right,f),tan=Math.tan(FOV/2);
  const dir=normalize(f.map((v,i)=>v+right[i]*pointer.x*tan*aspect+up[i]*pointer.y*tan));
  const clearance=t=>eye[1]+dir[1]*t-height(eye[0]+dir[0]*t,eye[2]+dir[2]*t);
  let hit=65;
  for(let t=1;t<145;t+=1.3){
    if(clearance(t)>0)continue;
    let lo=Math.max(0,t-1.3),hi=t;
    for(let i=0;i<7;i++){const mid=(lo+hi)/2;if(clearance(mid)>0)lo=mid;else hi=mid}
    hit=(lo+hi)/2;break;
  }
  return [eye[0]+dir[0]*hit,eye[2]+dir[2]*hit];
}
function nearestApproachLandmark(t){
  return landmarks.reduce((best,item)=>{
    const distance=Math.abs(((item.railT-t+1.5)%1)-.5);
    return !best||distance<best.distance?{item,distance}:best;
  },null)?.item??null;
}
// Shared by the normal loop and direct flyTo: one camera gesture contract,
// rather than a special effect that only appears after a destination click.
function applyLandmarkApproach(rail,item,frame,approach){
  if(!item||frame<=0)return;
  // Spatial proximity owns the gesture amplitude; transition approach only
  // fades it in. At the marker the authored composition remains visible, while
  // leaving its frame returns smoothly to the unmodified rail.
  const gesture=frame*clamp(approach,0,1);
  const dx=rail.at[0]-rail.eye[0],dz=rail.at[2]-rail.eye[2],length=Math.hypot(dx,dz)||1;
  const side=[-dz/length,dx/length];
  if(item.id==='painbomber'){
    rail.eye[1]-=gesture*2.4;rail.at[1]+=gesture*1.8;
  }else if(item.id==='zhiji'){
    rail.eye[1]+=gesture*3.2;rail.at[1]+=gesture*1.4;
    rail.eye[0]+=side[0]*gesture*6.5;rail.eye[2]+=side[1]*gesture*6.5;
  }else{
    rail.eye[0]+=side[0]*gesture*7.5;rail.eye[2]+=side[1]*gesture*7.5;
    // Traverse the canyon from the side while keeping the spanning bridge
    // centered. Offsetting the gaze too crops its first deck in portrait.
    rail.eye[1]+=gesture*1.2;
  }
  // All three gestures alter xz. Clamp after the alteration, not before it.
  rail.eye[1]=Math.max(rail.eye[1],height(rail.eye[0],rail.eye[2])+3.4);
}
function finalExplorationPose(t,lookX,lookY,journeyValue=journey,forcedFocus){
  const rail=railCamera(t,lookX,lookY),item=(forcedFocus===undefined?focusLandmark:forcedFocus)??nearestApproachLandmark(t);
  rail.eye[1]-=2.8;
  let frame=0;
  if(item){
    const anchor=landmarkPoint(item.id),separation=Math.abs(((item.railT-t+1.5)%1)-.5);
    frame=(1-smooth(.002,.055,separation))*.90;
    rail.at=rail.at.map((value,i)=>mix(value,anchor[i],frame));
    // Approach the architecture as part of the continuous rail. Keep the
    // portrait distance so the bridge's full span remains inside its narrow FOV.
    const proximity=frame*(portrait?0:.31);
    rail.eye[0]=mix(rail.eye[0],anchor[0],proximity);rail.eye[2]=mix(rail.eye[2],anchor[2],proximity);
    applyLandmarkApproach(rail,item,frame,ease((journeyValue-7.3)/4.2));
  }
  rail.eye[1]=Math.max(rail.eye[1],height(rail.eye[0],rail.eye[2])+3.4);
  return {eye:rail.eye,at:rail.at,item,frame};
}
function updateFinalePlan(){
  const height=Math.max(1,cssHeight),width=Math.max(1,cssWidth);
  const top=Math.min(finaleLayout.top,height*.35),bottom=Math.max(top+24,height-finaleLayout.bottom);
  const bounds=homeBounds[portrait?1:0],nameHeight=bounds.max[1]-bounds.min[1];
  const nameWidth=bounds.max[0]-bounds.min[0];
  const pixelsPerWorld=Math.min((bottom-top)*.88/nameHeight,(width-32)/nameWidth);
  const distance=Math.max(initialDistance(),height/(2*Math.tan(FOV/2)*Math.max(.01,pixelsPerWorld)));
  const worldPerPixel=2*distance*Math.tan(FOV/2)/height;
  const centerY=(bounds.min[1]+bounds.max[1])/2;
  finalePlan={distance,targetY:centerY-((height/2)-(top+bottom)/2)*worldPerPixel};
}
function view(){
  const back=ease(journey/3.8),sink=ease((journey-3.8)/7.7),flight=state==='transit'||state==='land';
  // Follow the falling field with the gaze before the eye descends into it.
  // Sharing sink's slower timing leaves the view aimed above the arriving ridge.
  const gaze=ease((journey-3.8)/4.7);
  let eye=[0,.6,initialDistance()],at=[0,.6,0];
  if(flight){const far=portrait?280:207;eye=[mix(0,7,sink),mix(mix(.6,96,back),17,sink),mix(mix(initialDistance(),far,back),55,sink)];at=[0,mix(mix(.6,87,back),5.5,gaze),mix(0,-34,sink)];
    eye[0]+=pointer.sx*1.3*sink;eye[1]+=pointer.sy*.6*sink;at[0]+=pointer.sx*2.5*sink;
    if(journey>7.3){
      const approach=ease((journey-7.3)/4.2);
      const rail=finalExplorationPose(exploreT,pointer.sx,pointer.sy);
      eye=eye.map((v,i)=>mix(v,rail.eye[i],approach));
      at=at.map((v,i)=>mix(v,rail.at[i],approach));
    }
  }
  if(state==='finale'){
    // Follow the mean staggered ascent instead of looking through empty ground.
    const t=ease((finaleTime-.45)/6.6), arch=Math.sin(t*Math.PI);
    // Reserve the measured contact band in the shell; convert its screen-space
    // center to world units so every viewport keeps the original word shape.
    eye=finaleEye.map((value,i)=>mix(value,[0,finalePlan.targetY,finalePlan.distance][i],t));
    at=finaleLook.map((value,i)=>mix(value,[0,finalePlan.targetY,0][i],t));
    const outward=normalize(eye.map((value,i)=>value-at[i]));
    eye=eye.map((value,i)=>value+outward[i]*arch*34);
    eye[1]+=arch*21.5;at[1]+=arch*21.5;
  }
  lastPose={eye:[...eye],at:[...at]};
  const f=1/Math.tan(FOV/2),near=.3,far=650,p=[f/aspect,0,0,0,0,f,0,0,0,0,(far+near)/(near-far),-1,0,0,2*far*near/(near-far),0];return multiply(p,cameraMatrix(eye,at));
}
function discover(id){
  if(discovered.has(id))return;
  discovered.add(id);options.onDiscover?.(id);tone(660,990,.65,.027);
}
function updateLandLabels(vp){
  visibleLandmarks.length=0;
  const viewport=root.host?.getBoundingClientRect?.()||canvas.getBoundingClientRect();
  const vw=Math.max(1,viewport.width),vh=Math.max(1,viewport.height),padding=14,gap=12;
  const projectBounds=(item)=>{
    const bounds=landmarkArt.getBounds(item.id),anchor=landmarkPoint(item.id);
    if(!bounds||!anchor)return null;
    const points=[];
    // The caption belongs to the control decks. The terrain footings below
    // them remain in the geometry bounds, but must not drag the title downhill.
    const labelMinY=item.id==='virtualpad'?Math.max(0,bounds.min[1]):bounds.min[1];
    for(const x of [bounds.min[0],bounds.max[0]])for(const y of [labelMinY,bounds.max[1]])for(const z of [bounds.min[2],bounds.max[2]]){
      const p=projectPoint([anchor[0]+x,anchor[1]+y,anchor[2]+z],vp);
      if(p[2]>0)points.push(p);
    }
    if(!points.length)return null;
    return {minX:Math.min(...points.map(p=>p[0])),maxX:Math.max(...points.map(p=>p[0])),minY:Math.min(...points.map(p=>p[1])),maxY:Math.max(...points.map(p=>p[1])),depth:Math.min(...points.map(p=>p[2]))};
  };
  for(const {item,el} of landLabels){
    if(state!=='land'){el.hidden=true;continue}
    const point=landmarkPoint(item.id),p=projectPoint(point,vp);
    const visible=p[2]>2&&p[2]<82&&Math.abs(p[0])<.88&&Math.abs(p[1])<.84;
    if(visible&&!discovered.has(item.id)){
      const lit=pointer.seen&&Math.hypot((p[0]-pointer.sx)*aspect,p[1]-pointer.sy)<.32;
      const echoed=sonars.some(q=>Math.abs(Math.hypot(point[0]-q.x,point[2]-q.y)-q.age*17)<4.3);
      if(lit||echoed)discover(item.id);
    }
    const shown=visible&&discovered.has(item.id);
    if(shown)visibleLandmarks.push(item.id);
    el.hidden=!shown;
    if(shown){
      const box=projectBounds(item);
      if(!box){el.style.left=(p[0]*50+50)+'%';el.style.top=(50-p[1]*50)+'%';continue}
      const labelW=Math.max(72,el.offsetWidth||((el.textContent||'').length*8+32));
      const labelH=Math.max(32,el.offsetHeight||38);
      const art={left:(box.minX*.5+.5)*vw,right:(box.maxX*.5+.5)*vw,top:(.5-box.maxY*.5)*vh,bottom:(.5-box.minY*.5)*vh};
      const centerX=(art.left+art.right)/2,centerY=(art.top+art.bottom)/2;
      const candidates=portrait
        ? [['left',art.left-gap-labelW,centerY-labelH/2],['right',art.right+gap,centerY-labelH/2],['above',centerX-labelW/2,art.top-gap-labelH],['below',centerX-labelW/2,art.bottom+gap]]
        : [['right',art.right+gap,centerY-labelH/2],['left',art.left-gap-labelW,centerY-labelH/2],['above',centerX-labelW/2,art.top-gap-labelH],['below',centerX-labelW/2,art.bottom+gap]];
      const fits=([,left,top])=>left>=padding&&top>=padding&&left+labelW<=vw-padding&&top+labelH<=vh-padding;
      const selected=candidates.find(fits)||candidates[0];
      const left=clamp(selected[1],padding,vw-padding-labelW),top=clamp(selected[2],padding,vh-padding-labelH);
      el.dataset.placement=selected[0];
      el.style.left=left+'px';el.style.top=top+'px';el.style.transform='none';
    }
  }
}

// Smooth envelopes everywhere, including mute, replay, blur, and visibility changes.
const audio={ctx:null,muted:false,master:null,chargeGain:null,droneGain:null,osc:[],wind:null,windGain:null,wet:null};
try{audio.muted=localStorage.getItem('atlas-muted')==='1'}catch{}
function ramp(param,value,tau=.08){if(!audio.ctx||!param)return;param.setTargetAtTime(value,audio.ctx.currentTime,tau)}
function updateSoundUI(){const on=!!audio.ctx&&!audio.muted;$('sound').setAttribute('aria-pressed',String(on));$('sound').setAttribute('aria-label',on?label("Mute sound"):label("Enable sound"));$('soundLabel').textContent=on?label("SOUND ON"):audio.ctx?label("SOUND OFF"):label("SOUND")}
function startAudio(){
  if(audio.ctx){if(audio.ctx.state==='suspended')audio.ctx.resume().catch(()=>{});return}
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
  let ctx;try{ctx=new AC();}catch{return;}audio.ctx=ctx;const master=ctx.createGain();master.gain.value=0;audio.master=master;
  const compressor=ctx.createDynamicsCompressor();compressor.threshold.value=-14;compressor.knee.value=14;compressor.ratio.value=5;master.connect(compressor);compressor.connect(ctx.destination);
  const rev=ctx.createConvolver(),ir=ctx.createBuffer(2,ctx.sampleRate*2,ctx.sampleRate);for(let ch=0;ch<2;ch++){const d=ir.getChannelData(ch);for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.exp(-i/(ctx.sampleRate*.38))*Math.min(1,i/1800)*.28}rev.buffer=ir;const wet=ctx.createGain();wet.gain.value=.25;rev.connect(wet);wet.connect(master);audio.wet=rev;
  audio.droneGain=ctx.createGain();audio.droneGain.gain.value=0;audio.droneGain.connect(master);
  [36.7,55,73.5].forEach((f,i)=>{const o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';o.frequency.value=f;g.gain.value=[.65,.25,.11][i];o.connect(g);g.connect(audio.droneGain);o.start()});
  audio.chargeGain=ctx.createGain();audio.chargeGain.gain.value=0;audio.chargeGain.connect(master);audio.chargeGain.connect(rev);
  [1,1.501,2.003].forEach((ratio,i)=>{const o=ctx.createOscillator(),g=ctx.createGain();o.type=i===0?'triangle':'sine';o.frequency.value=58*ratio;g.gain.value=[.45,.13,.055][i];o.connect(g);g.connect(audio.chargeGain);o.start();audio.osc.push({o,ratio})});
  const buffer=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate),d=buffer.getChannelData(0);let b=0;for(let i=0;i<d.length;i++){b=(b+.025*(Math.random()*2-1))/1.025;d[i]=b*3.5}
  const src=ctx.createBufferSource();src.buffer=buffer;src.loop=true;const filter=ctx.createBiquadFilter();filter.type='bandpass';filter.frequency.value=700;filter.Q.value=.6;audio.wind=filter;audio.windGain=ctx.createGain();audio.windGain.gain.value=0;src.connect(filter);filter.connect(audio.windGain);audio.windGain.connect(master);src.start();
  ramp(master.gain,audio.muted?0:.65,.2);ramp(audio.droneGain.gain,.038,.8);updateSoundUI();
}
const toneHistory=new Map();
let activeTones=0,lastUiCue=-Infinity;
function tone(freq,end,duration,gain,attack=.025){
  if(!audio.ctx||audio.muted||activeTones>=48)return;
  const ctx=audio.ctx,t=ctx.currentTime,key=freq+":"+end;
  const recent=(toneHistory.get(key)||[]).filter(at=>t-at<.03);
  if(recent.length>=3)return;
  recent.push(t);toneHistory.set(key,recent);activeTones++;
  const o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';
  o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(end,t+duration);
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(gain,t+attack);g.gain.exponentialRampToValueAtTime(.00001,t+duration);
  o.connect(g);g.connect(audio.master);g.connect(audio.wet);o.start(t);o.stop(t+duration+.12);
  o.onended=()=>{activeTones--;o.disconnect();g.disconnect()};
}
function soundUpdate(){if(!audio.ctx)return;const flying=state==='transit';ramp(audio.chargeGain.gain,held?.12*charge:0,.09);audio.osc.forEach(({o,ratio})=>ramp(o.frequency,(58+charge*138)*ratio,.12));ramp(audio.wind.frequency,700+charge*2100,.2);ramp(audio.windGain.gain,held?charge*.065:flying?.022*(1-smooth(2,7,journey)):0,.25);ramp(audio.droneGain.gain,state==='land'?.07:flying?.045:.038,.8);
  if(flying&&journey>4.2&&journey<8.8){const tick=Math.floor((journey-4.2)/.58);if(tick!==lastAudioTick){lastAudioTick=tick;tone([880,1174.66,1320,1760][tick%4],878,.7,.009,.018)}}
}
function setState(s){if(state===s)return;if(s!=='land')landSimulationCached=false;state=s;host.dataset.state=s;if(s==='land'){nearestId=null;options.onNearest?.(null)}options.onState(s);if(s==='land'||s==='idle'){finishTransition?.();finishTransition=undefined;}
  const chapters={idle:['01',label("GRAVITY")],charging:['01',label("GRAVITY")],charged:['01',label("GRAVITY")],transit:['02',label("SIDEREAL")],land:['03',label("UNKNOWN LAND")],finale:['04',labels.finale.title]};const c=chapters[s];$('chapterNumber').textContent=c[0];$('chapterName').textContent=c[1];
  if(s==='idle'){$('prompt').textContent=label("HOLD TO OPEN THE ATLAS");$('subprompt').textContent=label("Move through the letters. Leave a trace.")}
  if(s==='charging'){$('prompt').textContent=label("GATHERING THE STARS");$('subprompt').textContent=label("Keep holding.")}
  if(s==='charged'){$('prompt').textContent=label("RELEASE TO PLOT A WORLD");$('subprompt').textContent=label("The atlas is ready.")}
  if(s==='finale'){$('prompt').textContent=labels.finale.title;$('subprompt').textContent='';}
  if(s==='land'){$('prompt').textContent=labels.land;$('subprompt').textContent=mobile?labels.exploreTouch:labels.exploreMouse;}
}
function beginCharge(){if(!prepared||!entered||loadProgress<.999||held||!['idle','charging','charged'].includes(state)||contextLost||covered||dialVisible)return;startAudio();held=true;holdStart=performance.now();charge=0;setState('charging')}
function snapshotDeparture(){gl.bindFramebuffer(gl.READ_FRAMEBUFFER,sim[current].f);gl.readBuffer(gl.COLOR_ATTACHMENT0);departureData=new Float32Array(COUNT*4);gl.readPixels(0,0,SW,SH,gl.RGBA,gl.FLOAT,departureData);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,departureF);gl.blitFramebuffer(0,0,SW,SH,0,0,SW,SH,gl.COLOR_BUFFER_BIT,gl.NEAREST);gl.bindFramebuffer(gl.FRAMEBUFFER,null)}
let finishTransition;
function endCharge(cancel=false){if(!held)return;const full=!cancel&&reduce({phase:'name',breaks:0},{type:'RELEASE',charge:(performance.now()-holdStart)/1000}).phase==='transition';held=false;
  if(full){void playTransition({
    snapshotDeparture,
    startDescent(){journey=0;setState('transit');tone(92,30,3.8,.23,.045);tone(1174.66,1170,2.8,.025,.035);},
    finished: new Promise(resolve => {finishTransition=resolve;})
  });}
  else{
    burst=cancel?0:.27+charge*.73;setState('idle');
    if(!cancel){
      breaks++;
      const reply=labels.breaks[String(breaks)];
      if(reply) $('subprompt').textContent=reply;
      tone(165,72,.7,.065,.018);
    }
  }charge=0;
}
function replay(){finaleTime=0;finaleWait=0;held=false;charge=0;journey=0;burst=0;exploreT=.08;exploreVelocity=0;exploreTarget=null;focusLandmark=null;sonars.length=0;resetPending=true;landSimulationCached=false;landCacheJourney=-1;lastAudioTick=-1;reviewPaused=false;setState('idle');options.onFinaleLeave?.();$('cursor').querySelector('.meter').style.strokeDashoffset='188.496';if(audio.ctx){ramp(audio.chargeGain.gain,0,.08);ramp(audio.windGain.gain,0,.12)}}
function updatePointer(e){const {width:innerWidth,height:innerHeight}=canvas.getBoundingClientRect();pointer.x=e.clientX/innerWidth*2-1;pointer.y=1-e.clientY/innerHeight*2;pointer.seen=true;$('cursor').style.transform=`translate(${e.clientX}px,${e.clientY}px)`;$('cursor').style.opacity='1'}
let touchY=0,touchAnchorY=0,didSlide=false;
function ping(){
  startAudio();
  const [x,y]=landPointFromPointer();
  if(secrets.tap(x,y,clock)){
    $('subprompt').textContent=labels.secrets.echo;
    tone(196,392,2.1,.085);tone(294,588,1.9,.06);tone(392,784,2.4,.04);
    sonars.unshift({x,y,age:-.3},{x,y,age:-.65});
  }
  sonars.unshift({x,y,age:0});sonars.length=Math.min(sonars.length,6);
  tone(196,98,1.8,.16,.02);tone(1568,1560,1.2,.025,.02);
}
canvas.addEventListener('pointermove',e=>{
  updatePointer(e);
  if(state!=='land'||e.pointerId!==activePointer||e.pointerType!=='touch')return;
  if(Math.abs(e.clientY-touchAnchorY)>6)didSlide=true;
  if(didSlide){focusLandmark=null;exploreTarget=null;exploreVelocity=0;exploreT=(exploreT+(touchY-e.clientY)/host.clientHeight*.27+1)%1;}
  touchY=e.clientY;
});
canvas.addEventListener('wheel',e=>{
  if(state!=='land')return;e.preventDefault();focusLandmark=null;exploreTarget=null;
  exploreVelocity=clamp(exploreVelocity+e.deltaY*.00042,-.18,.18);
},{passive:false});
canvas.addEventListener('pointerdown',e=>{
  if(activePointer!==null||e.button>0)return;
  e.preventDefault();activePointer=e.pointerId;updatePointer(e);
  try{canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId)}catch{}
  if(state==='land'){touchY=touchAnchorY=e.clientY;didSlide=false;}else beginCharge();
});
canvas.addEventListener('pointerup',e=>{
  if(e.pointerId!==activePointer)return;
  if(state==='land'){if(!didSlide)ping();}else endCharge();
  activePointer=null;if(e.pointerType==='touch')$('cursor').style.opacity='0';
});
canvas.addEventListener('pointercancel',e=>{if(e.pointerId!==activePointer)return;endCharge(true);activePointer=null;$('cursor').style.opacity='0'});
canvas.addEventListener('lostpointercapture',()=>{if(activePointer!==null){endCharge(true);activePointer=null}});
canvas.addEventListener('pointerleave',()=>{if(!held)$('cursor').style.opacity='0'});
canvas.addEventListener('contextmenu',e=>e.preventDefault());
onKey('keydown',e=>{if(e.target instanceof HTMLButtonElement)return;
  if(state==='land'&&['ArrowUp','ArrowDown','KeyW','KeyS','Space'].includes(e.code)){
    e.preventDefault();if(e.code==='Space'){if(!e.repeat)ping()}else{focusLandmark=null;exploreTarget=null;exploreVelocity=['ArrowUp','KeyW'].includes(e.code)?.12:-.12;}return;
  }
  if(e.code==='Space'){e.preventDefault();if(!e.repeat)beginCharge()}if(e.code==='KeyR'&&!e.repeat)replay();if(e.code==='KeyM'&&!e.repeat)$('sound').click()});
onKey('keyup',e=>{if(e.code==='Space'){e.preventDefault();endCharge()}});
window.addEventListener('blur',()=>{if(held)endCharge(true);activePointer=null},{signal});
$('replay').addEventListener('click',replay);
$('sound').addEventListener('click',()=>{const existed=!!audio.ctx;startAudio();audio.muted=existed?!audio.muted:false;if(audio.master)ramp(audio.master.gain,audio.muted?0:.65,.06);try{localStorage.setItem('atlas-muted',audio.muted?'1':'0')}catch{}updateSoundUI()});
let suspendTimer;
onVisibility(()=>{last=performance.now();if(document.hidden){if(held)endCharge(true);if(audio.ctx){ramp(audio.master.gain,0,.025);suspendTimer=setTimeout(()=>{if(document.hidden)audio.ctx.suspend().catch(()=>{})},140)}}else{clearTimeout(suspendTimer);if(audio.ctx){audio.ctx.resume().catch(()=>{});ramp(audio.master.gain,audio.muted?0:.65,.16)}}});
canvas.addEventListener('webglcontextlost',e=>{
  if(!alive)return;e.preventDefault();contextLost=true;
  if(held)endCharge(true);
  if(audio.master)ramp(audio.master.gain,0,.05);
  options.onContextLost?.({
    state,journey,clock,breaks,exploreT,focusId:focusLandmark?.id??null,
    exploreTarget,found:[...discovered],finaleTime,finaleWait,finaleDelivered,
    finaleEye,finaleLook,departure:departureData,dialVisible,covered,audioStarted:!!audio.ctx,entered
  });
});
canvas.addEventListener('webglcontextrestored',()=>{if(alive)options.onContextRestored?.();},{signal});
const observer=new ResizeObserver(resize);observer.observe(host);

function render(dt){
  const flight=state==='transit'||state==='land',mode=state==='finale'?2:flight?1:0;
  const dist=initialDistance(),half=dist*Math.tan(FOV/2),mx=pointer.x*half*aspect,my=pointer.y*half+.6;
  lastSimulatedCount=0;
  const useLandCache=state==='land'&&journey===landCacheJourney&&prepared&&!resetPending&&landSimulationCached;
  if(state!=='finale'||finaleTime<FINALE_SECONDS)finaleCachePortrait=null;
  const useFinaleCache=state==='finale'&&finaleTime===FINALE_SECONDS&&finaleCachePortrait===portrait&&prepared&&!resetPending;
  gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST);
  if(!useLandCache&&!useFinaleCache){
    const next=1-current;
    pass(simulation,sim[next].f,SW,SH);bind(simulation,'positions',sim[current].pos,0);bind(simulation,'velocities',sim[current].vel,1);bind(simulation,'homes',homeTex,2);bind(simulation,'terrain',terrainTex,3);bind(simulation,'depart',departure,4);
    [['assembly',loadProgress],['ending',finaleTime],['nameMode',nameMode],['dt',dt],['time',clock],['charge',charge],['travel',journey],['mode',mode],['halfHeight',half],['burst',burst],['reset',resetPending?1:0],['portrait',portrait?1:0],['screenAspect',aspect]].forEach(([n,v])=>u1(simulation,n,v));
    gl.uniform2f(simulation.u('mouse'),mx,my);gl.uniform2f(simulation.u('velocity'),pointer.vx*aspect,pointer.vy);drawQuad();current=next;burst=0;resetPending=false;lastSimulatedCount=COUNT;
    if(state==='land'&&journey===11.5&&prepared){landSimulationCached=true;landCacheJourney=journey;}
    // The analytic finale has reached exactly the same homes every frame.
    // Keep its GPU result; an orientation change recomputes the other mask.
    if(state==='finale'&&finaleTime===FINALE_SECONDS&&prepared)finaleCachePortrait=portrait;
  }
  const vp=view();
  updateLandLabels(vp);
  pass(backdrop,msF,W,H);gl.clearDepth(1);gl.clear(gl.DEPTH_BUFFER_BIT);gl.uniform2f(backdrop.u('resolution'),W,H);u1(backdrop,'time',clock);u1(backdrop,'travel',journey);u1(backdrop,'mode',mode);u1(backdrop,'ending',finaleTime);u1(backdrop,'aspect',aspect);u1(backdrop,'tanFov',Math.tan(FOV/2));
  const forward=normalize(lastPose.at.map((v,i)=>v-lastPose.eye[i])),right=normalize(cross(forward,[0,1,0])),up=cross(right,forward);
  gl.uniform3fv(backdrop.u('worldForward'),forward);gl.uniform3fv(backdrop.u('worldRight'),right);gl.uniform3fv(backdrop.u('worldUp'),up);drawQuad();
  sonarData.fill(0);
  sonars.forEach((q,i)=>sonarData.set([q.x,q.y,q.age,q.age<0?0:Math.max(0,1-q.age/5.5)],i*4));
  if(flight&&journey>9.05){gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.depthMask(true);gl.useProgram(terrainProgram.p);gl.bindVertexArray(meshVAO);gl.uniformMatrix4fv(terrainProgram.u('vp'),false,vp);gl.uniform2f(terrainProgram.u('mouse'),pointer.sx,pointer.sy);gl.uniform2f(terrainProgram.u('resolution'),W,H);u1(terrainProgram,'aspect',aspect);u1(terrainProgram,'travel',journey);u1(terrainProgram,'time',clock);
    gl.uniform4fv(terrainProgram.u('sonar[0]'),sonarData);bind(terrainProgram,'terrainNormals',terrainNormals,1);gl.uniform3fv(terrainProgram.u('eye'),lastPose.eye);bindSunShadow(gl,terrainProgram.p,sunShadow,smooth(9.7,11.2,journey));stoneSurface.bind(terrainProgram.p);
    gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_INT,0)}
  gl.bindVertexArray(vao);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.depthMask(false);
  gl.useProgram(particleProgram.p);gl.uniform4fv(particleProgram.u('sonar[0]'),sonarData);bind(particleProgram,'positions',sim[current].pos,0);bind(particleProgram,'terrain',terrainTex,1);bind(particleProgram,'nameVelocity',sim[current].vel,2);u1(particleProgram,'halfHeight',half);gl.uniformMatrix4fv(particleProgram.u('vp'),false,vp);gl.uniform2f(particleProgram.u('mouse'),pointer.sx,pointer.sy);
  const fieldExposure=Math.min(3,Math.sqrt(COUNT/drawBudget));
  [['portrait',portrait?1:0],['nameMode',nameMode],['assembly',loadProgress],['entryWave',arrival],['ending',finaleTime],['aspect',aspect],['dpr',DPR],['time',clock],['charge',charge],['travel',journey],['mode',mode],['sourceCount',COUNT],['fieldExposure',fieldExposure]].forEach(([n,v])=>u1(particleProgram,n,v));// The hidden letter grains still simulate and retain their identities.
  // The solid terrain carries the settled world. Preserve every simulation ID,
  // but stop spending fill rate drawing hundreds of thousands of dark grains.
  const nameCount=Math.min(drawBudget,52000),worldCount=mode===1?Math.round(mix(drawBudget,Math.min(drawBudget,8192),smooth(9.2,11.5,journey))):drawBudget;
  const crossfade=mode===1?smooth(0,2.4,journey):mode>1.5?1-smooth(FINALE_SECONDS-2,FINALE_SECONDS,finaleTime):0;
  const drawSubset=(count,world,alpha)=>{if(count<=0||alpha<=0)return;u1(particleProgram,'subsetMode',world?1:0);u1(particleProgram,'subsetAlpha',alpha);gl.drawArrays(gl.POINTS,0,count);lastDrawCount+=count};
  lastDrawCount=0;
  if(mode<.5)drawSubset(nameCount,false,1);
  else if(mode===1&&crossfade<1){drawSubset(nameCount,false,1-crossfade);drawSubset(worldCount,true,crossfade)}
  else if(mode>1.5&&crossfade>0){drawSubset(worldCount,true,crossfade);drawSubset(nameCount,false,1-crossfade)}
  else {const stableWorld=!(mode>1.5&&finaleTime>=FINALE_SECONDS);drawSubset(stableWorld?worldCount:nameCount,stableWorld,1);}
  if(flight&&journey<10.5){gl.useProgram(trailProgram.p);bind(trailProgram,'positions',sim[current].pos,0);bind(trailProgram,'velocities',sim[current].vel,1);gl.uniformMatrix4fv(trailProgram.u('vp'),false,vp);u1(trailProgram,'travel',journey);u1(trailProgram,'sourceCount',COUNT);u1(trailProgram,'fieldExposure',fieldExposure);gl.drawArrays(gl.LINES,0,Math.max(2,Math.floor(drawBudget/128)*2))}
  if(flight&&journey>2.&&journey<6.2){gl.useProgram(atlasProgram.p);gl.bindVertexArray(atlasVAO);bind(atlasProgram,'positions',sim[current].pos,0);gl.uniformMatrix4fv(atlasProgram.u('vp'),false,vp);u1(atlasProgram,'dpr',DPR);u1(atlasProgram,'travel',journey);u1(atlasProgram,'markers',0);gl.drawArrays(gl.LINES,0,atlasIds.length);u1(atlasProgram,'markers',1);gl.drawArrays(gl.POINTS,0,atlasIds.length);gl.bindVertexArray(vao)}
  if(flight&&journey>9.1){
    const reveal=smooth(9.7,11.2,journey);
    worldProps.draw(vp,{time:clock,eye:lastPose.eye,reveal,shadow:sunShadow,stone:stoneSurface});
    landmarkArt.draw(vp,{time:clock,width:W,height:H,eye:lastPose.eye,visible:visibleLandmarks,found:discovered,reveal,shadow:sunShadow});
  }
  gl.bindVertexArray(vao);
  gl.depthMask(true);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
  finishImage();
}
function finishImage(instrumentMix=0){
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER,msF);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,sceneTarget.f);gl.blitFramebuffer(0,0,W,H,0,0,W,H,gl.COLOR_BUFFER_BIT,gl.NEAREST);
  const etch=mix(state!=='transit'?1:smooth(8,11.5,journey),1,instrumentMix);
  let src=sceneTarget;
  bloom.forEach(([a,b],i)=>{pass(downsample,a.f,a.w,a.h);bind(downsample,'source',src.t,0);gl.uniform2f(downsample.u('texel'),1/src.w,1/src.h);u1(downsample,'first',i===0?1:0);u1(downsample,'etch',etch);drawQuad();pass(blur,b.f,b.w,b.h);bind(blur,'source',a.t,0);gl.uniform2f(blur.u('direction'),1/a.w,0);drawQuad();pass(blur,a.f,a.w,a.h);bind(blur,'source',b.t,0);gl.uniform2f(blur.u('direction'),0,1/a.h);drawQuad();src=a});
  pass(composite,null,W,H);bind(composite,'scene',sceneTarget.t,0);for(let i=0;i<5;i++)bind(composite,'b'+i,sceneTarget.t,i+1);bloom.forEach(([a],i)=>bind(composite,'b'+i,a.t,i+1));u1(composite,'time',clock);u1(composite,'etch',etch);u1(composite,'bloomCount',bloomLevelCount);drawQuad();
}
function advance(dt,now){
  if(entered)arrival=Math.min(1,arrival+dt/1.25);
  if(!reviewPaused){clock+=dt;if(state==='transit'){journey+=dt;if(journey>=11.5){journey=11.5;setState('land')}}}
  if(!reviewPaused&&state==='land'){
    if(exploreTarget!==null){
      const delta=((exploreTarget-exploreT+1.5)%1)-.5;
      exploreT+=delta*(1-Math.exp(-dt*1.45));
      if(Math.abs(delta)<.0009){
        exploreT=exploreTarget;
        const destination=landmarks.find(item=>item.railT===exploreTarget);
        if(destination){
          discover(destination.id);
          const anchor=landmarkPoint(destination.id);
          sonars.push({x:anchor[0],y:anchor[2],age:0});if(sonars.length>6)sonars.shift();
        }
        exploreTarget=null;
      }
    }else{
      exploreVelocity*=Math.exp(-dt*3.1);
      exploreT+=exploreVelocity*dt;
    }
    exploreT=(exploreT+1)%1;
    for(const item of landmarks){
      const d=Math.abs(exploreT-item.railT);
      if(exploreTarget===item.railT&&Math.min(d,1-d)<.018)discover(item.id);
    }
    const nearest=nearestUndiscovered(exploreT,discovered,landmarks)?.id||null;if(nearest!==nearestId){nearestId=nearest;options.onNearest?.(nearest)}
  }
  if(!reviewPaused&&state==='land'&&!finaleDelivered&&discovered.size===landmarks.length&&exploreTarget===null){
    finaleWait+=dt;
    if(finaleWait>=FINALE_REST_SECONDS)startFinale();
  }
  if(!reviewPaused&&state==='finale'){
    finaleTime=Math.min(FINALE_SECONDS,finaleTime+dt);
    if(finaleTime>=FINALE_SECONDS&&!finaleDelivered){
      finaleDelivered=true;options.onFinaleReady?.();
    }
  }
  if(entered&&state==='idle'&&clock>12&&breaks===0)$('subprompt').textContent=labels.waitHint;
  if(held){charge=clamp((now-holdStart)/(1000*FULL_CHARGE_SECONDS));if(charge>=1&&state!=='charged'){setState('charged');tone(784,784,1.15,.032,.03);tone(1176,1176,.9,.012,.03)}}
  sonars.forEach(q=>q.age+=dt);for(let i=sonars.length-1;i>=0;i--)if(sonars[i].age>5.5)sonars.splice(i,1);
  pointer.vx=mix(pointer.vx,clamp((pointer.x-pointer.px)/Math.max(dt,.008),-5,5),1-Math.exp(-dt*14));pointer.vy=mix(pointer.vy,clamp((pointer.y-pointer.py)/Math.max(dt,.008),-5,5),1-Math.exp(-dt*14));pointer.px=pointer.x;pointer.py=pointer.y;
  pointer.sx=mix(pointer.sx,pointer.x,1-Math.exp(-dt*5));pointer.sy=mix(pointer.sy,pointer.y,1-Math.exp(-dt*5));
  $('cursor').querySelector('.meter').style.strokeDashoffset=String(188.496*(1-charge));
  render(dt);soundUpdate();
}
function startFinale(){
  if(state!=='land'||discovered.size<landmarks.length)return;
  if(reduce({phase:'land',breaks},{type:'ALL_FOUND'}).phase!=='finale')return;
  view();finaleEye=[...lastPose.eye];finaleLook=[...lastPose.at];
  snapshotDeparture();finaleTime=0;finaleDelivered=false;setState('finale');
  tone(146.83,293.66,5.5,.06,.8);tone(220,440,6,.04,1);
}
let dial=null,dialVisible=false,dialClock=0,dialClosing=0,dialFlight=0;
let dialTransitionStart=0,dialCloseFrom=1;
let dialDock={right:86,top:40,diameter:44};
const needleTarget={x:0,y:1};
function releaseDialBackdrop(){
  if(dialBackdrop){gl.deleteTexture(dialBackdrop.t);gl.deleteFramebuffer(dialBackdrop.f);dialBackdrop=null;}
}
function captureDialBackdrop(){
  // Reproject the paused world after a viewport/quality resize. render(0)
  // does not advance its clock, rail, sonar or particle integration step.
  if(dialBackdropDirty)render(0);
  if(!dialBackdrop||dialBackdrop.w!==W||dialBackdrop.h!==H){
    releaseDialBackdrop();
    const t=texture(W,H,gl.RGBA16F,null,true);
    dialBackdrop={t,f:framebuffer([t]),w:W,h:H};
  }
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER,sceneTarget.f);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,dialBackdrop.f);
  gl.blitFramebuffer(0,0,W,H,0,0,W,H,gl.COLOR_BUFFER_BIT,gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);dialBackdropDirty=false;
}
function gearNoise(seconds, gain, frequency, resonance) {
  if(!audio.ctx||audio.muted)return;
  const ctx=audio.ctx;
  const noise=ctx.createBuffer(1, Math.ceil(ctx.sampleRate*seconds),ctx.sampleRate);
  const channel=noise.getChannelData(0);
  for(let i=0;i<channel.length;i++)channel[i]=(2*Math.random()-1)*Math.exp(-5*i/channel.length);
  const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),env=ctx.createGain();
  src.buffer=noise;filter.type="bandpass";filter.frequency.value=frequency;filter.Q.value=resonance;env.gain.value=gain;
  src.connect(filter);filter.connect(env);env.connect(audio.master);env.connect(audio.wet);
  src.onended=()=>{src.disconnect();filter.disconnect();env.disconnect()};src.start();
}
function setInstrument(open,origin){
  last=performance.now();
  if(origin&&Number.isFinite(origin.x+origin.y+origin.diameter)){
    const rect=canvas.getBoundingClientRect();
    dialDock={right:rect.right-origin.x,top:origin.y-rect.top,diameter:Math.max(1,origin.diameter)};
  }
  if(!open){if(dialVisible&&!dialClosing){dialClosing=.7;dialCloseFrom=dialFlight;dialTransitionStart=last;dial?.leave();gearNoise(.055,.13,1400,2.8);}return;}
  if(dialVisible&&!dialClosing)return;
  // Finish the lazy GPU setup before diverting the running world's frame loop.
  if(!dial)dial=createMeridianArt({
    gl,prog:program,mul:multiply,look:cameraMatrix,viewportAspect:()=>aspect,M:needleTarget,variant:variants.meridian,
    SND:{tick(){gearNoise(.016,.2,5200,6)},clunk(){gearNoise(.05,.35,1900,3);tone(92,44,.3,.3);tone(740,720,.5,.022)}}
  });
  captureDialBackdrop();
  dialClosing=0;dialFlight=0;dialTransitionStart=last;dialVisible=true;host.setAttribute("data-instrument","");
  if(held)endCharge(true);
  startAudio();
  // Keep a very low world drone under the full-screen dial as a continuity
  // choice; unfinished charge and wind must stop so metal cues stay legible.
  // soundUpdate is paused during drawInstrument; the next world frame restores
  // the state-dependent bed after the dial closes.
  ramp(audio.droneGain?.gain,.015,.14);ramp(audio.chargeGain?.gain,0,.08);ramp(audio.windGain?.gain,0,.08);
  secrets.resetDial();dial.enter();dial.down();
}
function drawInstrument(dt){
  if(dialBackdropDirty||!dialBackdrop)captureDialBackdrop();
  lastDrawCount=0;lastSimulatedCount=0;
  dialClock+=dt;dial.update(dt,dialClock);
  const elapsed=Math.max(0,(performance.now()-dialTransitionStart)/1000);
  if(dialClosing){
    dialClosing=Math.max(0,.7-elapsed);dialFlight=dialCloseFrom*(1-ease(elapsed/.7));
    if(!dialClosing){dialVisible=false;dialFlight=0;host.removeAttribute("data-instrument");releaseDialBackdrop();render(0);return;}
  }else dialFlight=ease(elapsed/.9);
  const cover=smooth(.08,.9,dialFlight);
  gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
  pass(instrumentBackdrop,msF,W,H);bind(instrumentBackdrop,'source',dialBackdrop.t,0);u1(instrumentBackdrop,'cover',cover);drawQuad();
  const dockX=1-2*dialDock.right/Math.max(1,cssWidth),dockY=1-2*dialDock.top/Math.max(1,cssHeight);
  const miniature=clamp(dialDock.diameter/(Math.min(cssWidth,cssHeight)*.86),.02,.4);
  const instrumentScale=mix(miniature,1,dialFlight);
  dial.draw({width:W,height:H,screenTransform:{
    x:dockX*(1-dialFlight),y:dockY*(1-dialFlight),
    // Dense engraved lines must not become a white flare while packed into
    // the small dock. The full-size instrument retains its original radiance.
    scale:instrumentScale,opacity:smooth(0,.1,dialFlight)*Math.sqrt(instrumentScale)
  }});finishImage(dialFlight);
}
const initialQualityTier=mobile?1:3;
const qualityGovernors=new Map();
let activeQualityBucket='name';
qualityGovernors.set(activeQualityBucket,new QualityGovernor(initialQualityTier,qualitySettings.targetFps));
function qualityBucket(){return dialVisible?'instrument':state==='finale'?'finale':state==='land'?'land':state==='idle'||state==='charging'||state==='charged'?'name':'world'}
function governorFor(bucket){
  let governor=qualityGovernors.get(bucket);
  if(!governor){governor=new QualityGovernor(bucket==='land'?initialQualityTier:qualityTier,qualitySettings.targetFps);qualityGovernors.set(bucket,governor)}
  return governor;
}
let poorSeconds=0;
function recordFps(raw){
  fpsFrames++;fpsElapsed+=raw;
  if(fpsElapsed>1){
    fps=fpsFrames/fpsElapsed;fpsFrames=0;fpsElapsed=0;
    if(DEBUG)$('debug').textContent=`${fps.toFixed(1)} FPS · ${lastDrawCount.toLocaleString()} DRAW · ${lastSimulatedCount.toLocaleString()} SIM\n${samples}× MSAA · ${bloomLevelCount} BLOOM LEVELS · TIER ${qualityTier}\n${dialVisible?'INSTRUMENT':state.toUpperCase()} · ${journey.toFixed(2)} s`;
  }
}
function frame(now){
  raf=requestAnimationFrame(frame);if(document.hidden||contextLost){last=now;return}
  if(covered&&!dialVisible){last=now;return}
  frameNo++;
  const raw=Math.max(0,(now-last)/1000),dt=Math.min(raw,.05);last=now;
  const bucket=qualityBucket();
  if(bucket!==activeQualityBucket){activeQualityBucket=bucket;const next=governorFor(bucket);if(next.currentTier!==qualityTier){qualityTier=next.currentTier;qualitySettings=settingsFor(qualityTier,mobile);drawBudget=qualitySettings.particles;bloomLevelCount=qualitySettings.bloomLevels;requestedSamples=qualitySettings.msaaSamples;quality=qualitySettings.resolutionScale;resize(true)}}
  const tier=prepared?governorFor(activeQualityBucket).sample(raw*1000):initialQualityTier;
  poorSeconds=tier===0&&raw>.08?poorSeconds+Math.min(raw,.25):Math.max(0,poorSeconds-dt*2);
  if(poorSeconds>8){options.onFatal();return;}
  if(tier!==qualityTier){
    qualityTier=tier;
    qualitySettings=settingsFor(qualityTier,mobile);
    drawBudget=qualitySettings.particles;
    bloomLevelCount=qualitySettings.bloomLevels;
    requestedSamples=qualitySettings.msaaSamples;
    quality=qualitySettings.resolutionScale;
    resize(true);
  }
  if(dialVisible){drawInstrument(dt);recordFps(raw);return;}
  advance(dt,now);
  recordFps(raw);
}
const stage={charge:beginCharge,release:()=>endCharge(),replay,
  get state(){return state},get progress(){return charge},get time(){return journey},get particles(){return COUNT},get fps(){return fps},get samples(){return samples},
  get breaks(){return breaks},get ending(){return finaleTime},
 get diagnostics(){return{variants,qualityTier,qualityScale:quality,particleBudget:drawBudget,resolutionScale:qualitySettings.resolutionScale,targetFps:qualitySettings.targetFps,width:W,height:H,particles:lastDrawCount,drawBudget,simulatedParticles:COUNT,lastSimulatedCount,cachedLand:landSimulationCached&&state==='land'&&journey===landCacheJourney&&prepared&&!resetPending,samples,bloomLevels:bloomLevelCount,audioVoices:activeTones,loadProgress,prepared,entered,instrument:dialVisible,instrumentClosing:dialClosing,instrumentFlight:DEBUG?dialFlight:undefined,instrumentBackdrop:DEBUG&&dialBackdrop?{width:dialBackdrop.w,height:dialBackdrop.h}:undefined,sunShadow:DEBUG?{ready:sunShadow.ready,size:shadowSize,renders:shadowRenders}:undefined,stoneTextureReady:DEBUG?stoneSurface.loaded:undefined,qualityBucket:DEBUG?activeQualityBucket:undefined,qualityTiers:DEBUG?Object.fromEntries([...qualityGovernors].map(([bucket,governor])=>[bucket,governor.currentTier])):undefined,secretReveal:dial?.secretReveal??0,secretUniform:DEBUG?(dial?.secretUniform??0):undefined,secretRotation:DEBUG?secrets.rotation:undefined,secretTurnShown:DEBUG?secrets.turnShown:undefined,audio:audio.ctx?.state||'not-started',muted:audio.muted,renderer:gl.getParameter(gl.RENDERER),reducedMotion:reduced}},
};
// The shell can cover the canvas while opening an inspect panel. These hooks
// keep one visible world and provide a small, explicit bridge for navigation.
options.onControls?.({
  enter(){
    if(!prepared||loadProgress<.999)return;
    entered=true;arrival=0;host.removeAttribute('data-arriving');
    startAudio();tone(293.66,440,1.2,.045,.08);tone(880,1174.66,1.7,.016,.18);
    canvas.focus({preventScroll:true});
  },
  setLoadProgress(value){loadProgress=clamp(value);},
  cue(kind){
    if(!entered||!prepared)return;
    const cueAt=performance.now();if(kind==='hover'&&cueAt-lastUiCue<65)return;lastUiCue=cueAt;
    if(kind==='hover'){gearNoise(.012,.025,4400,4);}
    else {startAudio();gearNoise(.025,.07,kind==='back'?1300:2400,3);tone(kind==='back'?220:440,kind==='back'?165:660,.13,.008,.012);}
  },
  startFinale,
  setInstrument,
  pointInstrument(x,y){
    needleTarget.x=x;needleTarget.y=y;
    if(secrets.turn(Math.atan2(y,x*aspect))){
      options.onSecret?.(labels.secrets.turn);
      tone(523.25,1046.5,2,.035);dial.revealSecret();dial.down();
    }
  },
  aimInstrument(angle){needleTarget.x=Math.cos(angle)/aspect;needleTarget.y=Math.sin(angle);},
  strikeInstrument(){dial?.down();},
  setCovered(value){covered=Boolean(value);if(!covered)last=performance.now();if(audio.master)ramp(audio.master.gain,audio.muted||(covered&&!dialVisible)?0:.65,.14)},
  setFinaleLayout(layout){finaleLayout={top:Math.max(0,layout.top),bottom:Math.max(0,layout.bottom)};updateFinalePlan();},
  skipToLand(){finaleWait=0;finaleTime=0;options.onFinaleLeave?.();journey=11.5;resetPending=false;landSimulationCached=false;landCacheJourney=-1;setState('land');render(1/60)},
  flyTo(id){options.onFinaleLeave?.();finaleWait=0;finaleTime=0;const item=landmarks.find(x=>x.id===id);if(!item)return;journey=11.5;resetPending=false;landSimulationCached=false;landCacheJourney=-1;setState('land');exploreVelocity=0;focusLandmark=item;exploreTarget=item.railT;render(1/60)},
});
if(DEBUG){$('debug').style.display='block';Object.assign(stage,{pause(){reviewPaused=true},resume(){reviewPaused=false;last=performance.now()},seek(seconds){if(state!=='transit'&&state!=='land')throw new Error('Release a full charge before seeking.');journey=clamp(seconds,0,11.5);landSimulationCached=false;landCacheJourney=-1;reviewPaused=true;setState(journey>=11.5?'land':'transit');render(1/60)},readParticle(id=0){const a=new Float32Array(4);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,sim[current].f);gl.readBuffer(gl.COLOR_ATTACHMENT0);gl.readPixels(id%SW,Math.floor(id/SW),1,1,gl.RGBA,gl.FLOAT,a);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);return Array.from(a)},survey(){return {rail:exploreT,nearest:nearestId,found:[...discovered],sonars:sonars.map(q=>({...q}))}}})}
if(DEBUG){Object.assign(stage,{
  capture(){render(1/60);return canvas.toDataURL('image/png')},graphicsError(){return gl.getError()},
  nameBounds(){
    const count=Math.min(drawBudget,52000),rows=Math.ceil(count/SW),a=new Float32Array(SW*rows*4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,sim[current].f);gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0,0,SW,rows,gl.RGBA,gl.FLOAT,a);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
    const vp=view(),min=[Infinity,Infinity],max=[-Infinity,-Infinity];let finite=0,outside=0;
    for(let i=0;i<count;i++){
      const j=i*4,p=projectPoint([a[j],a[j+1],a[j+2]],vp);
      if(!Number.isFinite(p[0]+p[1]+p[2]))continue;
      finite++;if(Math.abs(p[0])>1||Math.abs(p[1])>1||p[2]<=0)outside++;
      for(let axis=0;axis<2;axis++){min[axis]=Math.min(min[axis],p[axis]);max[axis]=Math.max(max[axis],p[axis]);}
    }
    return{count,finite,outside,min,max};
  },
  advance(seconds){const count=Math.ceil(Math.max(0,seconds)*60);for(let i=0;i<count;i++)advance(1/60,performance.now());last=performance.now()},
  validate(){const a=new Float32Array(COUNT*4);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,sim[current].f);gl.readBuffer(gl.COLOR_ATTACHMENT0);gl.readPixels(0,0,SW,SH,gl.RGBA,gl.FLOAT,a);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);let finite=0,arrived=0,maxError=0;for(let i=0;i<COUNT;i++){const j=i*4;if(Number.isFinite(a[j]+a[j+1]+a[j+2]))finite++;if(a[j+3]===1)arrived++;const t=state==='land'?[terrainData[j],terrainData[j+1],terrainData[j+2]]:[homeData[j+(portrait?2:0)],homeData[j+(portrait?3:1)],0];maxError=Math.max(maxError,Math.hypot(a[j]-t[0],a[j+1]-t[1],a[j+2]-t[2]))}return{finite,arrived,maxError}},
});onKey('keydown',e=>{if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement)return;const times=[.8,2.2,4.4,6.3,7.6,9,11.5];const n=Number(e.key);if(n>=1&&n<=7&&(state==='transit'||state==='land'))stage.seek(times[n-1]);if(e.code==='KeyP'){reviewPaused=!reviewPaused;last=performance.now()}if(e.code==='KeyD')$('debug').style.visibility=$('debug').style.visibility==='hidden'?'visible':'hidden'})}
updateSoundUI();resize();
options.onState('loading');
host.toggleAttribute('data-arriving',!entered);
function restoreSaved(){
if(saved){
  state='idle';journey=saved.journey;clock=saved.clock;breaks=saved.breaks;
  exploreT=saved.exploreT;exploreTarget=saved.exploreTarget;
  focusLandmark=landmarks.find(item=>item.id===saved.focusId)??null;
  discovered.clear();saved.found.forEach(id=>discovered.add(id));
  finaleTime=saved.finaleTime;finaleWait=saved.finaleWait;finaleDelivered=saved.finaleDelivered;
  finaleEye=saved.finaleEye;finaleLook=saved.finaleLook;covered=saved.covered;
  if(departureData){gl.bindTexture(gl.TEXTURE_2D,departure);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,SW,SH,gl.RGBA,gl.FLOAT,departureData);}
  resetPending=saved.state==='idle';
  setState(saved.state);
  if(saved.audioStarted){startAudio();if(audio.master&&covered&&!saved.dialVisible)ramp(audio.master.gain,0,.01);}
  if(saved.dialVisible)setInstrument(true);
}
}
render(1/60);raf=requestAnimationFrame(frame);
if(DEBUG){
  const debug={get frame(){return frameNo;},get phase(){return state==='transit'?'transition':state==='land'?'land':state==='finale'?'finale':'name';},
    dispatch(event){
      if(event.type==='ALL_FOUND')startFinale();
      if(event.type==='RELEASE'&&['idle','charging','charged'].includes(state)){beginCharge();holdStart=performance.now()-Math.max(0,event.charge)*1000;endCharge();}
    },sampleApproach(){
      const assess=forcedFocus=>{let minimum=Infinity,worst=null,seam=0;
        const sample=(t,lx,ly)=>finalExplorationPose(t,lx,ly,11.5,forcedFocus);
        for(let i=0;i<2000;i++)for(const lx of [-1,0,1])for(const ly of [-1,0,1]){const t=i/2000,p=sample(t,lx,ly),clearance=p.eye[1]-height(p.eye[0],p.eye[2]);if(clearance<minimum){minimum=clearance;worst={t,lx,ly}}}
        for(const lx of [-1,0,1])for(const ly of [-1,0,1]){const a=sample(0,lx,ly),b=sample(1,lx,ly);seam=Math.max(seam,Math.hypot(a.eye[0]-b.eye[0],a.eye[1]-b.eye[1],a.eye[2]-b.eye[2],a.at[0]-b.at[0],a.at[1]-b.at[1],a.at[2]-b.at[2]))}
        return {minimum,worst,seam};};
      return {normal:assess(null),painbomber:assess(landmarks.find(item=>item.id==='painbomber')),zhiji:assess(landmarks.find(item=>item.id==='zhiji')),virtualpad:assess(landmarks.find(item=>item.id==='virtualpad'))};
    },stage};
  window.__world=debug;
}
reportLoad(.32);
void (async()=>{
  const yieldFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  await yieldFrame();
  for(let row=0;row<SH;row+=24){
    if(!alive||contextLost)return;
    fillTerrainRows(terrainData,SW,SH,row,Math.min(SH,row+24),variants.land,true);
    reportLoad(.32+.48*Math.min(SH,row+24)/SH);
    await yieldFrame();
  }
  if(!alive||contextLost)return;
  gl.bindTexture(gl.TEXTURE_2D,terrainTex);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,SW,SH,gl.RGBA,gl.FLOAT,terrainData);
  // Derive continuous lighting from the exact height field once. RGBA8 has
  // portable linear filtering, unlike the floating-point simulation texture.
  const normalData=new Uint8Array(SW*SH*4),stepX=200/(SW-1),stepZ=205/(SH-1);
  for(let y=0;y<SH;y++)for(let x=0;x<SW;x++){
    const left=Math.max(0,x-1),right=Math.min(SW-1,x+1),above=Math.max(0,y-1),below=Math.min(SH-1,y+1);
    const dx=(terrainData[(y*SW+right)*4+1]-terrainData[(y*SW+left)*4+1])/((right-left)*stepX);
    // Increasing texture rows run toward negative world Z.
    const dz=(terrainData[(above*SW+x)*4+1]-terrainData[(below*SW+x)*4+1])/((below-above)*stepZ);
    const inverse=1/Math.hypot(dx,1,dz),i=(y*SW+x)*4;
    normalData[i]=Math.round((-dx*inverse*.5+.5)*255);normalData[i+1]=Math.round((inverse*.5+.5)*255);normalData[i+2]=Math.round((-dz*inverse*.5+.5)*255);normalData[i+3]=255;
  }
  gl.bindTexture(gl.TEXTURE_2D,terrainNormals);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,SW,SH,gl.RGBA,gl.UNSIGNED_BYTE,normalData);
  for(let y=0;y<=MESH;y++)for(let x=0;x<=MESH;x++){
    const i=(y*(MESH+1)+x)*3;meshData[i+1]=height(meshData[i],meshData[i+2])-.025;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER,mb);gl.bufferSubData(gl.ARRAY_BUFFER,0,meshData);
  prepareSunShadow();
  reportLoad(.92);await stoneSurface.ready;await yieldFrame();
  if(!alive||contextLost)return;
  prepared=true;
  if(options.skipIntro){journey=11.5;resetPending=false;entered=true;setState('land');}
  else options.onState('idle');
  restoreSaved();
  reportLoad(1);options.onReady?.();
})().catch(error=>{if(alive){console.error('Terrain preparation failed',error);options.onFatal();}});
return () => {
  finishTransition?.();alive=false;controller.abort();observer.disconnect();cancelAnimationFrame(raf);clearTimeout(suspendTimer);
  dial?.dispose();landmarkArt.dispose();worldProps.dispose();stoneSurface.dispose();releaseDialBackdrop();disposeSunShadowFallback(gl);
  if(audio.ctx)void audio.ctx.close().catch(()=>{});
  for(const target of sim){gl.deleteTexture(target.pos);gl.deleteTexture(target.vel);gl.deleteFramebuffer(target.f);}
  for(const item of targets){gl.deleteTexture(item.t);gl.deleteFramebuffer(item.f);}
  for(const tex of [homeTex,terrainTex,terrainNormals,departure,shadowTexture])gl.deleteTexture(tex);
  for(const buffer of [mb,ib,ab])gl.deleteBuffer(buffer);
  for(const vertexArray of [vao,meshVAO,atlasVAO])gl.deleteVertexArray(vertexArray);
  for(const shader of [simulation,terrainProgram,terrainDepthProgram,particleProgram,trailProgram,atlasProgram,backdrop,instrumentBackdrop,downsample,blur,composite])gl.deleteProgram(shader.p);
  gl.deleteFramebuffer(departureF);gl.deleteFramebuffer(msF);gl.deleteFramebuffer(shadowFramebuffer);
  gl.deleteRenderbuffer(msColor);gl.deleteRenderbuffer(msDepth);
  if(DEBUG&&window.__world?.stage===stage)delete window.__world;
  root.replaceChildren();
};

}
