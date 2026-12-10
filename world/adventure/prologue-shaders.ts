import {ARRIVAL_TRAIL_SAMPLES} from './arrival-trail';
import {ARCH_INLAY} from './architectural-layout';
import {CLIFF_LANES,FORMATION_LANES} from './formation';
import {RELEASE_TIMING} from './intro-timeline';
import {SKYGARDEN_DAWN} from './sky-garden-dawn';

/**
 * The original gravity study used a float-texture simulation in
 * world/scenes/star-art/star-stage.js (see its `trajectory`, `fallAt` and
 * `starAt` helpers).  This shared-renderer version keeps the same authored
 * phases and per-particle identity in a single Points draw. On supported
 * desktops the name reads the integrated gravity state from the same renderer.
 */
export const PROLOGUE_VERTEX = `
attribute vec3 aName;
attribute vec2 aEngraving;
attribute vec2 aPortrait;
attribute vec3 aTerrain;
attribute vec2 aSurfaceLight;
attribute float aSeed;
uniform float uMode;
uniform float uAspect;
uniform float uCharge;
uniform float uBurst;
uniform float uProgress;
uniform float uFade;
uniform vec2 uPointer;
uniform vec2 uContact;
uniform vec2 uGravityCenter;
uniform vec2 uDragVelocity;
uniform float uDragEnergy;
uniform float uHoldTime;
uniform float uHalfHeight;
uniform float uTime;
uniform float uHover;
uniform float uGravityField;
uniform sampler2D uNameDisplacement;
uniform sampler2D uNameVelocity;
uniform float uNameDynamics;
uniform float uNameLayout;
uniform float uReleaseSeconds;
uniform int uMetalReleaseCount;
uniform sampler2D uMetalPositions;
uniform sampler2D uMetalNormals;
uniform vec3 uMetalKick;
uniform vec3 uMetalBlast;
uniform float uHandoffGain;
uniform float uPointScale;
uniform float uFieldGain;
uniform float uArrivalRaster;
uniform bool uDawnGrainFastPath;
uniform float uNamePixelRatio;
uniform float uLoading;
uniform float uFormation;
uniform float uFinaleProgress;
uniform float uFinaleScale;
uniform vec3 uFinaleAnchor;
uniform mat4 uGateTransform;
uniform vec3 uOpeningSummit;
uniform vec3 uArrivalTrail[${ARRIVAL_TRAIL_SAMPLES}];
uniform float uArrivalHead;
uniform vec3 uReleaseAnchor;
uniform float uRelease;
uniform float uReleaseCarry;
uniform float uUnmappedFlight;
uniform float uEntry;
uniform float uCompass;
varying float vEnergy;
varying float vLand;
varying float vFade;
varying float vLight;
varying float vRibbon;
varying float vEntryLight;
varying float vRainforest;
varying vec4 vSurface;
varying vec2 vCut;
varying vec4 vFineGrain;
varying vec3 vBlast;

float quint(float t){t=clamp(t,0.,1.);return t*t*t*(t*(t*6.-15.)+10.);}
float hash(float p){return fract(sin(p*127.1)*43758.5453);}
${SKYGARDEN_DAWN}

// The bevel comes from the cut of the source glyph. The reflection is
// evaluated at the projected position so it follows each fold past the light.
vec4 chartGrain(vec4 clip, vec2 home, float weight, float grain, float greeting, float glimmer, float freed){
  vec2 fromLight=(clip.xy/max(clip.w,.001)-uContact)*vec2(uAspect,1.);
  float distance2=dot(fromLight,fromLight);
  float contactHold=uMode<.5?1.:1.-smoothstep(.045,.36,uReleaseSeconds);
  float charged=uCharge*contactHold;
  float beam=exp(-distance2*8.5);
  float crossing=charged*exp(-distance2*67.);
  float bevel=1.-aEngraving.x;
  float key=bevel*max(0.,aEngraving.y);
  float grazing=smoothstep(-.66,1.48,home.y-.6+home.x*.10);
  float face=.43+.25*grazing+bevel*(.30+.83*max(0.,aEngraving.y));
  float glint=smoothstep(.982,.9998,grain)*(.16+.84*grazing);
  float radiance=.125*(.66+.56*grain)*face+.15*glint;
  radiance+=.14*charged*(.10+.35*beam)+.12*charged*beam*key;
  radiance*=1.-.69*crossing;
  float separated=smoothstep(.055,.44,uReleaseSeconds)*(1.-smoothstep(.75,1.20,uReleaseSeconds));
  radiance*=1.-.23*separated;
  radiance+=.062*separated*smoothstep(.91,.998,grain);
  radiance+=.055*greeting+.17*glimmer;
  float gold=clamp(.35+.42*key+charged*(.23+.23*beam)+.22*greeting+.16*glimmer+.20*glint,0.,1.);
  // Orbiters pick up a cooler reflection as they pass behind the lettering.
  float dust=smoothstep(.09,.82,freed)*contactHold;
  float sparkle=smoothstep(.965,.9995,grain);
  radiance=mix(radiance,.054+.085*grain+.24*sparkle+.12*glimmer,dust);
  gold=mix(gold,.12+.74*smoothstep(.12,.89,grain),dust*.93);
  return vec4(weight,radiance,gold,glimmer);
}

vec3 bezier(vec3 a,vec3 b,vec3 c,vec3 d,float t){
  vec3 ab=mix(a,b,t), bc=mix(b,c,t), cd=mix(c,d,t);
  return mix(mix(ab,bc,t),mix(bc,cd,t),t);
}

const float terrainSettleEnd=.78;
const float skySurfaceEnd=.86;

float terrainDelay(){
  return clamp(aTerrain.x+230.,0.,460.)/460.*.09+hash(aSeed+8.)*.05;
}

float terrainFall(float travel, float delay){
  float start=.34+delay;
  return quint((travel-start)/max(.001,terrainSettleEnd-start));
}

float starWindow(float travel){
  return smoothstep(.05,.24,travel)*(1.-smoothstep(.58,.82,travel));
}

float transitGain(float travel){
  return mix(1.,mix(3.4,1.7,smoothstep(.30,.82,travel)),smoothstep(.02,.22,travel));
}

float fieldLight(float travel,float sparkle,float inStars){
  return mix(1.,2.2,smoothstep(.05,.25,travel))*(1.+sparkle*5.*inStars)+smoothstep(.72,.84,travel)*3.;
}

float rainforestTint(float travel){
  float horizon=smoothstep(.50,.69,travel)*(1.-smoothstep(.78,.95,travel));
  return horizon*(.12+.58*(1.-smoothstep(19.,64.,aTerrain.y)));
}

float ridgeGrainFade(float travel){
  float ridgeDawn=smoothstep(.535,.611,travel)*(1.-smoothstep(.734,.811,travel));
  return 1.-.88*ridgeDawn;
}

void scaleArrivalRaster(){
  // Match the grain footprint on screen and compensate for the one-pixel limit.
  if(uArrivalRaster>0.&&uArrivalRaster<1.){
    float footprint=gl_PointSize*uArrivalRaster;
    gl_PointSize=max(1.,footprint);
    vLight*=min(1.,footprint*footprint);
  }
}

void applySkyGardenDawn(bool waterGrain, float travel){
  // Rock grains and water inherit the vertex timing of their solid surfaces.
  float settle=smoothstep(.45,.57,travel);
  float age=waterGrain?gardenFallAge(aSurfaceLight.y,aSurfaceLight.x,travel)
                      :gardenRockAge(aSurfaceLight.y,aSurfaceLight.x,travel);
  float crest=gardenDawnCrest(age);
  float wake=gardenDawnWake(age);
  float lit=smoothstep(-.018,.052,age);
  float ledge=gardenLedge(aSurfaceLight.x);
  float rim=waterGrain?0.:ledge*gardenRim(age);
  float front=crest*(waterGrain?1.:mix(.095,1.,ledge));
  float spill=waterGrain?smoothstep(.76,.97,aSurfaceLight.x):1.;
  float glow=waterGrain?.025+.44*lit+10.6*front+2.1*wake:.045+.59*lit+8.4*front+2.2*rim+1.28*wake;
  float warmEdge=clamp((front+.45*rim+.24*wake)*spill,0.,1.);
  vLight=mix(vLight,glow,settle);
  vEnergy=mix(vEnergy,.07+.86*warmEdge,settle);
  vEntryLight=mix(vEntryLight,.74*warmEdge,settle);
  vRainforest=mix(vRainforest,waterGrain?(.67+.32*max(wake,front))*(1.-.91*spill):.09*wake,settle);
  vRibbon=mix(vRibbon,.035+.35*front,settle);
  gl_PointSize+=settle*(waterGrain?.17:.22)*front;
  vFade*=1.-smoothstep(waterGrain?.752:.717,waterGrain?skySurfaceEnd:.835,travel);
}

void drawDawnGrain(float grain, bool skyGrain, bool waterGrain){
  float travel=uProgress;
  float fall=terrainFall(travel,terrainDelay());
  vec3 position=aTerrain;
  if(!skyGrain){
    vec3 relief=aTerrain;
    relief.xz*=1.08;
    relief.y+=10.5*(1.-smoothstep(.26,.66,travel));
    relief.y+=sin(aTerrain.x*.075+aTerrain.z*.035+aSeed*6.283185)*1.15*(1.-.55);
    position=mix(relief,aTerrain,fall);
    position.y+=sin(fall*3.14159265)*(1.0+hash(aSeed+13.)*2.8);
  }
  float sparkle=pow(hash(aSeed+23.),64.);
  float inStars=starWindow(travel);
  vec4 mv=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*mv;
  gl_PointSize=clamp(uPointScale*(1.05+grain*.55+.35)/max(.2,-mv.z)+sparkle*3.*inStars,1.35,3.);
  vEnergy=.12+sparkle*.5+uBurst*.18;
  vLand=fall;
  vFade=uFade;
  vLight=fieldLight(travel,sparkle,inStars)*transitGain(travel);
  vRibbon=0.;
  vEntryLight=0.;
  vRainforest=rainforestTint(travel);
  vSurface=vec4(0.);
  vCut=vec2(1.,0.);
  vFineGrain=vec4(0.);
  if(skyGrain)applySkyGardenDawn(waterGrain,travel);
  else vFade*=ridgeGrainFade(travel);
  vLight*=uFieldGain;
  scaleArrivalRaster();
}

void drawSettledGround(float grain){
  // Ordinary points have reached the terrain and use a round footprint.
  // Keep the full shader for particles bright enough to carry an optical ray.
  float travel=uProgress;
  float sparkle=pow(hash(aSeed+23.),64.);
  float inStars=starWindow(travel);
  vec4 mv=modelViewMatrix*vec4(aTerrain,1.);
  gl_Position=projectionMatrix*mv;
  gl_PointSize=clamp(uPointScale*(1.05+grain*.55+.35)/max(.2,-mv.z)+sparkle*3.0*inStars,1.35,3.);
  vEnergy=.12+sparkle*.5+uBurst*.18;
  vLand=1.;
  vFade=uFade*ridgeGrainFade(travel);
  vLight=fieldLight(travel,sparkle,inStars)*transitGain(travel)*uFieldGain;
  vRibbon=0.;
  vEntryLight=0.;
  vRainforest=rainforestTint(travel);
  vSurface=vec4(0.);
  vCut=vec2(1.,0.);
  vFineGrain=vec4(0.);
  scaleArrivalRaster();
}

void main(){
  vRainforest=0.;
  vBlast=vec3(0.);
  bool inTransit=uMode>=.5&&uMode<1.5;
  int terrainLane=gl_VertexID%${FORMATION_LANES};
  bool cliffGrain=inTransit&&terrainLane<${CLIFF_LANES};
  bool waterGrain=inTransit&&terrainLane==${CLIFF_LANES};
  bool skyGrain=cliffGrain||waterGrain;
  if(skyGrain&&uProgress>=skySurfaceEnd){
    gl_Position=vec4(2.,0.,0.,1.);
    gl_PointSize=1.;
    return;
  }
  bool forgedDeparture=inTransit && uMetalReleaseCount > 0;
  const float handoffStart=${RELEASE_TIMING.handoffStart.toFixed(2)};
  const float handoffEnd=${RELEASE_TIMING.handoffEnd.toFixed(2)};
  float blastAge=uMetalBlast.x;
  float handoff=forgedDeparture?smoothstep(handoffStart,handoffEnd,blastAge):1.;
  bool visibleChip=gl_VertexID<uMetalReleaseCount;
  if(handoff==0.&&!visibleChip){
    gl_Position=vec4(2.,0.,0.,1.);
    gl_PointSize=1.;
    return;
  }
  vec3 forgedSurface=vec3(0.), forgeVelocity=vec3(0.), burstPosition=vec3(0.);
  float streakPixels=0.;
  vec2 streakDirection=vec2(1.,0.);
  if(forgedDeparture){
    int index=(gl_VertexID*127+19)%uMetalReleaseCount;
    ivec2 texel=ivec2(index%256,index/256);
    forgedSurface=texelFetch(uMetalPositions,texel,0).xyz;
    vec3 normal=texelFetch(uMetalNormals,texel,0).xyz;
    vec3 radial=normalize(vec3(forgedSurface.x,(forgedSurface.y-.6)*2.4,0.)+vec3(.01,0.,0.));
    float grain=hash(aSeed+19.), phaseSeed=hash(aSeed+89.);
    vec3 flightRadial=normalize(vec3(forgedSurface.xy,0.)+vec3(.01,0.,0.));
    forgeVelocity=(normal*mix(1.8,5.5,grain)+flightRadial*mix(.8,4.5,phaseSeed))
      *mix(.31,1.45,smoothstep(.54,.985,phaseSeed));
    if(visibleChip&&handoff<1.){
      float t=uMetalBlast.y, vigor=uMetalBlast.z;
      float chipSeed=hash(aSeed+133.);
      float hotSpark=step(.80,chipSeed);
      float curl=smoothstep(.38,.68,chipSeed)*(1.-hotSpark)*step(.90,vigor);
      float spray=hash(aSeed+197.);
      float drag=exp(-2.45*t);
      vec3 lateral=vec3(hash(aSeed+97.)-.5,hash(aSeed+113.)-.48,hash(aSeed+63.)-.5);
      vec3 velocity=(radial*(mix(2.9,7.9,spray)*(1.-.38*curl)+hotSpark*mix(12.,29.,grain))
        +normal*mix(1.2,4.2,phaseSeed)+lateral*(4.8+hotSpark*9.5))*vigor;
      velocity+=uMetalKick*mix(.40,1.3,phaseSeed);
      // Let the cooler chips start to curl after the first outward impulse.
      float turnTime=max(0.,t-.055);
      vec3 turn=vec3(-radial.y,radial.x*.72,0.)*mix(5.6,10.6,phaseSeed)*curl;
      burstPosition=forgedSurface+velocity*((1.-drag)/2.45)
        +turn*(turnTime*turnTime)-vec3(0.,1.20*t*t,0.);
      vec4 clip=projectionMatrix*modelViewMatrix*vec4(burstPosition,1.);
      vec3 travelVelocity=velocity*drag+2.*turn*turnTime-vec3(0.,2.4*t,0.);
      vec4 ahead=projectionMatrix*modelViewMatrix*vec4(burstPosition+travelVelocity*.016,1.);
      vec2 velocityScreen=ahead.xy/max(.01,ahead.w)-clip.xy/max(.01,clip.w);
      velocityScreen*=vec2(uAspect,1.);
      streakDirection=normalize(velocityScreen+vec2(.000001,0.));
      streakPixels=clamp(length(velocityScreen)*uPointScale*20.,0.,28.)*mix(.42,1.,hotSpark);
      vBlast=vec3(1.-handoff, chipSeed, min(11.,streakPixels*.51));
      if(handoff==0.){
        gl_Position=clip;
        gl_PointSize=(mix(1.15,1.9,grain)+streakPixels)*uNamePixelRatio;
        vCut=streakDirection;
        return;
      }
    }
  }
  float signature=inTransit&&!skyGrain?step(5.85,aName.x)*step(.70,hash(aSeed+97.)):0.;
  if(signature>.5&&uProgress>=.642&&uReleaseSeconds>=1.12){
    gl_Position=vec4(2.,0.,0.,1.);
    gl_PointSize=1.;
    return;
  }
  float grain=hash(aSeed+19.);
  // By .60 the star blend, name carry and ribbon have reached their endpoints.
  // Gate grains and the outbound signature still follow their scripted paths.
  // Bright flecks keep their optical rays from the held name.
  if(uDawnGrainFastPath&&inTransit&&uProgress>=.60&&uProgress<skySurfaceEnd
    &&uReleaseSeconds>=1.12&&uReleaseCarry==0.&&uMetalReleaseCount==0&&grain<.85
    &&signature==0.&&(skyGrain||aSeed<.975)){
    drawDawnGrain(grain,skyGrain,waterGrain);
    return;
  }
  if(inTransit&&uProgress>=terrainSettleEnd&&!skyGrain&&aSeed<.975&&grain<.85
    &&uReleaseSeconds>=1.12&&uReleaseCarry==0.&&uMetalReleaseCount==0){
    drawSettledGround(grain);
    return;
  }
  float portrait=step(uAspect,.88);
  vec2 home=mix(aName.xy,aPortrait,portrait);
  home*=mix(min(1.,uAspect/1.35),min(1.,uAspect/.85),portrait);
  vec3 name=vec3(home,0.);
  vec2 pointer=vec2(uPointer.x*uHalfHeight*uAspect,uPointer.y*uHalfHeight+.6);
  if(uNameDynamics>0.) pointer=uGravityCenter;
  vec2 delta=name.xy-pointer;
  float radius=max(.035,length(delta));
  vec2 tangent=vec2(-delta.y,delta.x)/radius;
  float wake=exp(-radius*radius*.024)*uCharge;
  // The heavier grains keep the letterpress impression. Lighter filings
  // shear off in three inclined currents, each with a distinct orbital speed.
  // Rotate the radius itself: interpolating two opposite points collapses
  // their path into a white knot at the pointer every half-turn.
  float dragLane=hash(aSeed+83.);
  float loose=smoothstep(.65,.71,dragLane);
  float stream=floor(hash(aSeed+101.)*3.);
  float turn=uHoldTime*.94;
  float focusField=uGravityField*smoothstep(.12,.98,uCharge)*(1.-smoothstep(1.5,5.1,radius));
  float lifted=loose*smoothstep(.035,.87,uCharge)*smoothstep(.035,.43,exp(-radius*radius*.030));
  lifted=max(lifted,focusField*mix(.58,1.,dragLane));
  float orbitAngle=atan(delta.y,delta.x+.00001);
  float thread=hash(aSeed+92.);
  float phaseSeed=hash(aSeed+89.);
  float reach=pow(phaseSeed,.87);
  float startArc=2.094395*stream-2.38*reach+.39*(thread-.5);
  float offset=startArc-orbitAngle;
  float entryArc=atan(sin(offset),cos(offset));
  float phase=orbitAngle+lifted*(entryArc+turn);
  float warp=sin(phase*2.-stream*.85);
  float orbitRadius=1.56+4.72*reach+.16*warp;
  float spine=thread-.5;
  float orbitWidth=.025+.26*pow(abs(spine)*2.,3.);
  float innerOrbit=max(.22,radius*.31)+phaseSeed*.42+warp*.09;
  float orbitTarget=mix(orbitRadius+spine*orbitWidth,innerOrbit,focusField*.85);
  float r=mix(radius,orbitTarget,lifted);
  float cp=cos(phase),sp=sin(phase);
  vec2 ellipse=r*vec2(cp,sp*mix(1.,.53+.09*reach,lifted));
  float tilt=(.51-.33*stream+.13*sin(turn*.52))*lifted;
  name.xy=pointer+mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*ellipse;
  name.z+=lifted*(r*sp*.29+.24*warp);
  float nearFace=smoothstep(-.74,.78,sp);
  float flare=smoothstep(.79,1.,cos(phase-.75-.45*stream));
  name.xy+=tangent*exp(-radius*radius*.45)*uHover*.12*sin(uTime*3.+aSeed*8.);
  // The near few grains overshoot the pointer, while the fine middle layer
  // follows each turn and the body of the lettering stays in place.
  float dragNear=(1.-smoothstep(.22,4.8,radius));
  float dragBand=exp(-radius*radius*.035)*uDragEnergy;
  float dragLag=mix(.38,1.55,dragLane);
  float dragStreak=step(.84,hash(aSeed+97.));
  float dragWake=dragBand*(.16+.84*dragNear);
  name.xy+=uDragVelocity*dragLag*dragWake*(.035+loose*(.21+.71*phaseSeed));
  name.z+=dragWake*loose*(phaseSeed-.5)*(.62+.62*dragStreak);
  float scatter=uGravityField*uDragEnergy*(1.-uCharge)*exp(-radius*radius*.27);
  name.xy+=scatter*(delta/radius*(.42+.61*grain)+uDragVelocity*.18);
  name.z+=scatter*(grain-.48)*.53;
  name.xy+=delta/radius*uBurst*exp(-radius*.16)*(1.1+hash(aSeed)*1.6);
  float freed=smoothstep(.10,.64,lifted);
  vec2 grainHeading=vec2(0.);
  float contactStreak=0.;
  float releaseStreak=0.;
  if(uNameDynamics>0. && (uMode<.5 || (uMode<1.5 && uProgress<.56))){
    ivec2 coord=ivec2(gl_VertexID%1024,gl_VertexID/1024);
    float layoutPortrait=step(uNameLayout,.88);
    vec2 layoutHome=mix(aName.xy,aPortrait,layoutPortrait)
      *mix(min(1.,uNameLayout/1.35),min(1.,uNameLayout/.85),layoutPortrait);
    vec4 orbitState=texelFetch(uNameDisplacement,coord,0);
    vec3 displacement=orbitState.xyz;
    if(uMode>.5 || (uCharge>.08 && thread>.88)){
      vec3 velocity=texelFetch(uNameVelocity,coord,0).xyz;
      grainHeading=(modelViewMatrix*vec4(velocity,0.)).xy;
      float grainSpeed=length(grainHeading);
      contactStreak=smoothstep(.88,.994,thread)*smoothstep(.75,3.6,grainSpeed)
        *smoothstep(.10,.65,uCharge)*(1.-smoothstep(2.2,4.2,radius));
      if(uMode>.5){
        // The last simulated velocity continues into the expanding star field.
        float coast=(1.-exp(-5.2*uReleaseSeconds))/5.2;
        displacement+=velocity*coast;
        // A few filings leave the cut first. The body of the letter follows
        // its last velocity before it opens into the same star trajectories.
        float looseFilings=smoothstep(.74,.96,thread);
        float chipDelay=mix(.092,.023,looseFilings)+.031*smoothstep(1.,5.,radius);
        float scatterTime=max(0.,uReleaseSeconds-chipDelay);
        float fray=(1.-exp(-3.5*scatterTime))*(1.-exp(-10.*scatterTime));
        float angle=phaseSeed*6.283185;
        float distance=mix(.17+.48*thread,1.76,looseFilings);
        vec2 chip=vec2(cos(angle),sin(angle))*distance+delta/radius*.24;
        displacement+=vec3(chip,(grain-.5)*mix(.45,1.6,looseFilings))*fray;
        releaseStreak=smoothstep(.04,.18,uReleaseSeconds)*(1.-smoothstep(.52,1.2,uReleaseSeconds))
          *smoothstep(.86,.995,thread)*smoothstep(.6,3.4,grainSpeed);
      }
    }
    name=mix(name,vec3(layoutHome,0.)+displacement,uNameDynamics);
    // The body of a stroke remains dense as it bends. Only a few filings
    // take on detached-grain shading as they separate from their neighbors.
    float detached=smoothstep(.91,.995,thread)*smoothstep(.24,1.2,length(displacement));
    freed=mix(freed,max(detached,orbitState.w*.89),uNameDynamics);
  }

  // A few grains leave their strokes and describe the engraved lip of a dial.
  // Its near edge rises towards the lens, with short radial notches on the rim.
  float compassLight=0.;
  if((uMode<.5 || uReleaseCarry>0.) && uCompass>0. && radius<5.4 && hash(aSeed+117.)>.98){
    float localPull=1.-smoothstep(2.2,5.4,radius);
    float lane=hash(aSeed+119.);
    float angle=mix(-.84,4.55,lane);
    float notch=pow(max(0.,cos(angle*30.)),12.);
    float rim=1.57+.09*hash(aSeed+121.)-.32*notch*hash(aSeed+125.);
    vec2 circle=vec2(cos(angle),sin(angle))*rim;
    vec3 raised=vec3(pointer+vec2(circle.x-.15*circle.y,.30+.22*circle.x+.63*circle.y),
                     .55+.69*circle.y);
    float lift=uCompass*localPull;
    name=mix(name,raised,lift);
    name.z+=.52*sin(3.14159*lift);
    compassLight=lift*(.48+.52*notch);
  }

  // A narrow directional wake makes the held name feel pulled through a
  // field. It vanishes exactly at zero charge, preserving the first frame.
  vec2 chargeAxis=normalize(vec2(.94,.34)+uPointer*.025);
  vec2 chargeSide=vec2(-chargeAxis.y,chargeAxis.x);
  float ribbonDistance=abs(dot(delta,chargeSide));
  float ribbonAlong=dot(delta,chargeAxis);
  float chargeRibbon=exp(-ribbonDistance*ribbonDistance*.72)
    *smoothstep(-9.,-2.,ribbonAlong)*(1.-smoothstep(2.,13.,ribbonAlong))
    *smoothstep(.08,.34,uCharge)*uCharge
    *mix(1.,1.-smoothstep(1.8,4.4,radius),uNameDynamics);
  name.xy+=(1.-uGravityField)*(chargeAxis*(chargeRibbon*.14*sin(uTime*5.2+aSeed*18.))
    +chargeSide*(chargeRibbon*.20));

  // The activation travels from the brass dial below the word through its
  // grains. Touch and hold remain live while this short reflection passes.
  float entryGlint=0.;
  float grazingLight=0.;
  if((uMode<.5 || uReleaseCarry>0.) && uEntry<1.){
    float distanceToDial=length(home-vec2(-1.6,-6.));
    float crest=(distanceToDial-mix(2.,16.,uEntry))/1.12;
    entryGlint=exp(-crest*crest)*smoothstep(0.,.12,uEntry)*(1.-smoothstep(.7,1.,uEntry))*(1.-uCharge);
    name.z+=.22*entryGlint;
    // A single warm edge travels through the real letter grains as the title
    // wakes. It is directional and brief, so it reads as grazing light rather
    // than a decorative overlay or a permanent gameplay effect.
    float sweepCenter=mix(-13.,13.,smoothstep(0.,.92,uEntry));
    float sweepDelta=(home.x-sweepCenter)/2.25;
    float sweep=exp(-(sweepDelta*sweepDelta));
    float lowerEdge=1.-smoothstep(-.45,1.4,home.y);
    grazingLight=sweep*(.22+.78*lowerEdge)*smoothstep(.02,.16,uEntry)*(1.-smoothstep(.76,1.,uEntry))*(1.-uCharge*.3);
  }
  if (forgedDeparture) {
    // The old tidal paths now leave from the actual metal surface. Once
    // those paths have reached their star targets, their motion is identical.
    name=forgedSurface+forgeVelocity*(.43*(1.-exp(-3.3*uReleaseSeconds)));
  }
  float travel=uProgress;
  vec3 flight=name;
  float fall=0.;
  float gateGrain=0., gateArrival=0., gateEmber=0., runoff=0., runoffFade=1.;
  float signatureLight=0.;
  float starWeight=0.,starWarmth=0.,starExposure=1.,beacon=0.;
  if(inTransit){
    float spread=hash(aSeed+5.)-.5;
    float depth=hash(aSeed+6.)-.5;
    // The terrain relief blend ends at .52, and the latest gate grain binds at
    // .703. Once both mixes are complete, no grain is using the star path.
    bool needsStarPath=travel<.71;
    vec3 star=vec3(0.), departing=vec3(0.);
    if(needsStarPath){
      // Most grains follow two tidal arms. A looser halo gives the camera a
      // foreground to pass through as the dense, inclined disc turns away.
      float radial=pow(hash(aSeed+3.),.67);
      float branch=hash(aSeed+4.);
      float core=1.-step(.17,branch);
      float halo=step(.68,branch);
      float ringRadius=radial*mix(58.,16.,core);
      float twist=radial*3.9-.86;
      // Select the stream on the same side as this grain's eventual ridge.
      // This keeps nearby trajectories together during the change in scale.
      float arm=uUnmappedFlight>.5?step(hash(aSeed+63.),.5):step(dot(aTerrain.xz,vec2(cos(twist),sin(twist))),0.);
      float spiral=twist+arm*(2.88+.36*radial)+.21*sin(radial*11.+arm*3.);
      float angle=spiral+spread*(.54+radial*.98)+depth*.17*sin(radial*26.);
      float landAngle=uUnmappedFlight>.5?(hash(aSeed+64.)*6.283185-3.141592):atan(aTerrain.z,aTerrain.x+.00001);
      angle=mix(angle,landAngle+spread*1.25,max(halo,core));
      angle+=.24*smoothstep(.08,.36,travel);
      vec2 disc=ringRadius*vec2(cos(angle),sin(angle));
      float thickness=depth*(3.+5.5*radial+halo*(12.+12.*radial)+core*7.);
      star=vec3(disc.x,31.+disc.y*.53-disc.x*.22+thickness,disc.y*.79+thickness*.34);
      // The ring opens into two readable long-exposure arms during the first
      // half-beat. The existing seed chooses each particle's lane and depth.
      // Two trailing arms twist out from the word's single nucleus. Distance
      // along the arm sets its depth, so the near lip crosses the camera first.
      float lane=step(.56,hash(aSeed+41.));
      float radius=radial*mix(70.,61.,lane);
      float curl=.98-2.95*radial+lane*3.14159;
      float strand=hash(aSeed+44.)-.5;
      // Clouds divide around a dust lane. Dense ridges share a wavelength
      // along each arm, then fray into wider gauze towards its outer end.
      float shelf=step(0.,strand);
      float grainsAcross=sign(strand)*pow(abs(strand)*2.,2.8);
      curl+=(shelf-.5)*(.097+.073*sin(radial*10.+lane))
        +grainsAcross*(.14+.29*radial)+.095*sin(radial*14.+lane);
      vec2 discArm=radius*vec2(cos(curl),sin(curl));
      starWeight=smoothstep(.07,.23,travel)*(1.-smoothstep(.38,.56,travel));
      float dustCut=smoothstep(.046,.31,abs(strand));
      float cloudKnot=.5+.5*sin(radial*24.+lane*2.6+.8*sin(radial*9.));
      starWarmth=clamp(.09+.63*(1.-smoothstep(.05,.82,radial))+.22*shelf*cloudKnot,0.,1.);
      starExposure=mix(.12,.55+.76*cloudKnot,dustCut);
      beacon=smoothstep(.986,.9998,grain)*(.20+.80*cloudKnot*cloudKnot);
      float fringe=sin(radial*30.+lane+strand*4.)*radial;
      vec2 projected=vec2(discArm.x,discArm.y*.49+depth*(.9+radial*4.)+fringe);
      vec2 tideXY=vec2(.957*projected.x-.290*projected.y,.290*projected.x+.957*projected.y);
      vec3 tide=vec3(tideXY.x,30.+tideXY.y,discArm.y*.74+3.1*depth);
      // Keep the inner glow and the loose foreground halo three-dimensional.
      float tideOpen=smoothstep(.07,.19,travel)*(1.-smoothstep(.41,.56,travel));
      star=mix(star,tide,tideOpen*(1.-core)*(1.-.88*step(.91,branch)));
      // A peripheral stream curls past the lens and rejoins the far arm.
      // Depth and thickness vary along it, so its parallax survives a still frame.
      if(branch>.927){
        float u=2.*radial-1.;
        float pass=smoothstep(.16,.43,travel);
        float width=.32+1.9*u*u;
        vec3 lip=vec3(4.+u*47.+pass*9.,
          28.+10.*u-9.*u*u+width*(spread+depth)+.6*sin(u*8.),
          43.-36.*u*u-pass*18.+width*depth*2.);
        star=mix(star,lip,smoothstep(.11,.26,travel)*(1.-smoothstep(.38,.55,travel)));
      }
      // Release the left and right strokes a fraction of a beat apart. Each
      // stream bends out of the word and continues into its own arm.
      float peel=.052*(1.-smoothstep(-7.,7.,home.x));
      float starMix=quint((travel-peel)/(.24-peel));
      flight=mix(name,star,starMix);
      if(uGravityField>.5&&uNameDynamics<=0.&&travel<.16){
        float glide=travel*12.*(1.-quint(travel/.16));
        vec2 spin=vec2(-sp,.48*cp)*r*(.60+.16*stream);
        vec2 drift=spin*lifted+uDragVelocity*(.28+.72*lifted)*uDragEnergy;
        float carried=forgedDeparture?mix(.13,1.,smoothstep(.30,1.18,uReleaseSeconds)):1.;
        flight.xy+=carried*glide*(drift+(name.xy-pointer)*.44*lifted);
        flight.z+=carried*glide*lifted*r*cp*.48;
      }
      flight.xy+=sin(starMix*3.14159)*vec2(-disc.y*.22,disc.x*.16);
      departing=flight;
    }
    float delay=terrainDelay();
    float ridgeStart=.23+delay*.72;
    float ridge=quint((travel-ridgeStart)/max(.001,.52-ridgeStart));
    vec3 relief=aTerrain;
    if(!skyGrain){
      relief.xz*=1.08;
      relief.y+=10.5*(1.-smoothstep(.26,.66,travel));
      relief.y+=sin(aTerrain.x*.075+aTerrain.z*.035+aSeed*6.283185)*1.15*(1.-ridge*.55);
    }
    flight=needsStarPath?mix(flight,relief,ridge):relief;
    fall=terrainFall(travel,delay);
    flight=mix(flight,aTerrain,fall);
    if(!skyGrain)flight.y+=sin(fall*3.14159265)*(1.0+hash(aSeed+13.)*2.8);
    // A small strand leaves the near tidal arm before it falls. Its head
    // writes the instrument onto the actual hillside. The same grains that
    // made the name come to rest on the physical bronze and silver inlays.
    gateGrain=skyGrain?0.:step(.975,aSeed);
    if(gateGrain>.5){
      float laneId=hash(aSeed+51.);
      float crown=step(.48,laneId);
      float along=hash(aSeed+53.);
      float angle=mix(4.15-along*6.283185,3.141593*(1.-along),crown);
      float radius=mix(${ARCH_INLAY.ringRadius},${ARCH_INLAY.crownRadius},crown);
      float height=mix(${ARCH_INLAY.ringHeight},${ARCH_INLAY.crownHeight},crown);
      float depth=mix(.085,${ARCH_INLAY.crownFace + .045},crown);
      vec3 metal=(uGateTransform*vec4(radius*cos(angle),height+radius*sin(angle),depth,1.)).xyz;
      float arrive=.56+.115*along+.028*crown;
      float bind=quint((travel-.31)/(arrive-.31));
      if(needsStarPath){
        vec3 bend=vec3(16.+star.x*.24,24.+star.y*.19,-15.+star.z*.19);
        flight=mix(mix(departing,bend,bind),mix(bend,metal,bind),bind);
      }else flight=metal;
      gateArrival=smoothstep(.43,arrive,travel);
      gateEmber=gateArrival*(1.-smoothstep(.018,.123,travel-arrive));
      // A few grains spill down the jamb before grazing the surveyed paving.
      // The other grains stay on the arch: its silhouette survives the handoff.
      if(uArrivalHead>-.31 && hash(aSeed+64.)>.62){
        float lag=.20*pow(hash(aSeed+67.),1.45);
        float course=uArrivalHead-lag;
        runoff=smoothstep(-.30,-.035,course);
        vec3 foot=uArrivalTrail[0];
        vec3 jamb=(uGateTransform*vec4(sign(cos(angle))*3.7,.32,.56,1.)).xyz;
        float drain=smoothstep(-.30,0.,course);
        vec3 stream=bezier(metal,mix(metal,jamb,.76),jamb,foot,drain);
        if(course>=0.){
          float sampleAt=clamp(course,0.,1.)*${(ARRIVAL_TRAIL_SAMPLES-1).toFixed(1)};
          int link=int(min(floor(sampleAt),${(ARRIVAL_TRAIL_SAMPLES-2).toFixed(1)}));
          vec3 a=uArrivalTrail[link], b=uArrivalTrail[link+1];
          vec2 side=normalize(vec2(b.z-a.z,a.x-b.x)+vec2(.00001,0.));
          stream=mix(a,b,sampleAt-float(link));
          // The narrow head opens into a broken, lower-energy wake on the stone.
          float openWake=smoothstep(0.,.09,course);
          stream.xz+=side*(spread*.70+.075*sin(course*48.+depth*5.))*openWake;
          stream.y+=(depth*.12+.10*sin(aSeed*156.+course*18.))*openWake;
        }
        flight=mix(flight,stream,runoff);
        runoffFade=(1.-smoothstep(.97,1.06,course))*(1.-smoothstep(.978,1.,travel));
        gateEmber=max(gateEmber,runoff*(1.-lag*3.));
      }
    }

    // Only grains of the wordmark's final stroke make this comet. Staggering
    // their travel leaves a tapered wake along one continuous world-space arc.
    if(signature>.5){
      float lag=hash(aSeed+53.);
      float clock=travel-.076*lag;
      vec3 turn=vec3(19.,37.,-9.);
      float ascent=smoothstep(0.,.255,clock);
      vec3 outbound=bezier(name, name+vec3(8.,3.,1.), vec3(34.,42.,7.), turn, ascent);
      float descent=smoothstep(.22,.52,clock);
      vec3 inbound=bezier(turn,vec3(7.,42.,-24.),uOpeningSummit+vec3(15.,12.,38.),uOpeningSummit,descent);
      flight=mix(outbound,inbound,smoothstep(.22,.255,clock));
      // The first released grains cross the near lens as a physical filament.
      // They are the same final-stroke grains that continue into the comet.
      if(uRelease>0.){
        // Stagger grains along the curve by their existing comet lag. A fine
        // shoulder of light crosses the foreground while the word stays legible.
        vec3 closePass=uReleaseAnchor+vec3(-2.1,3.45,-2.85);
        vec3 filament=bezier(name,name+vec3(5.,1.,3.),
          closePass+vec3(4.4,1.35,.4),closePass,quint(clock/.092));
        filament.xy+=vec2(spread,depth)*(.025+.14*lag);
        flight=mix(flight,filament,uRelease);
      }
      float width=(.18+.8*lag)*smoothstep(.01,.17,clock)*(1.-smoothstep(.40,.52,clock));
      flight.xy+=width*vec2(spread,depth);
      signatureLight=smoothstep(.006,.08,clock)*(1.-smoothstep(.49,.55,clock))*(1.-.70*lag);
    }
  }

  if (vBlast.x>0.) flight=mix(burstPosition,flight,handoff);

  vec3 formingName=name;
  float crest=0., grainLight=1.;
  if((uMode<.5 || (uMode>2.5 && uMode<3.5)) && uFormation<1.){
    // Neighbouring letter strokes share a lane along the curved sheet.
    // Its silver leading edge warms as it reaches each letter in turn.
    float letter=clamp((home.x+6.9)/13.8,0.,1.);
    float lane=hash(aSeed+61.);
    float along=mix(letter,lane,.21);
    float edge=hash(aSeed+71.)-.5;
    float turn=along*5.7-1.1;
    float width=.12+.56*sin(along*3.141593);
    vec3 ribbon=vec3(mix(-11.,10.,along),
                      -2.1+along*1.9+1.85*sin(turn)+edge*width,
                      -3.6+3.8*along+1.35*cos(turn)+edge*1.7);
    float settle=quint((uFormation-.47*letter-.06*lane)/.47);
    formingName=mix(ribbon,name,settle);
    formingName.y+=sin(3.141593*settle)*(.22+.52*lane);
    float front=(along-mix(-.02,1.08,uFormation))/.078;
    crest=exp(-front*front)*(1.-smoothstep(.78,1.,uFormation));
    grainLight=mix(.13+.22*lane+.64*crest,1.,settle);
  }
  float finale=quint(uFinaleProgress);
  // Finish with the same name against the ridge, framed clear of the
  // journal on the wider desktop view.
  vec2 finaleHome=aName.xy*uFinaleScale;
  vec3 finaleTarget=vec3(uFinaleAnchor.x+finaleHome.x,uFinaleAnchor.y+finaleHome.y-.6,uFinaleAnchor.z);
  vec3 finalePosition=mix(aTerrain,finaleTarget,finale);
  finalePosition.y+=sin(finale*3.14159265)*(1.8+hash(aSeed+37.)*3.8);

  vec3 position=uMode<.5?formingName:(uMode<1.5?flight:(uMode<2.5?aTerrain:(uMode<3.5?formingName:finalePosition)));
  vec4 mv=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*mv;
  float chartPoint=1.05*uNamePixelRatio;
  float nameWeight=uGravityField*(1.-portrait)*smoothstep(.74,.98,uFormation);
  float glimmer=max(contactStreak,releaseStreak);
  float litPoint=chartPoint*(.86+.38*grain+1.2*smoothstep(.987,.9999,grain)+1.15*glimmer);
  if(uMode<.5 && nameWeight>=1.){
    vFineGrain=chartGrain(gl_Position,home,1.,grain,grazingLight,glimmer,freed);
    vCut=glimmer>0.?normalize(grainHeading):vec2(1.,0.);
    vFade=uFade;
    gl_PointSize=litPoint;
    return;
  }
  float speed=uMode<1.5?(uMode<.5?uCharge*.55:1.):(uMode<2.5?.18:(uMode<3.5?.18:.65));
  if(uMode>=.5&&uMode<1.5) speed=mix(speed,uCharge*.55,uReleaseCarry);
  float sparkle=pow(hash(aSeed+23.),64.);
  float activeProgress=uMode<3.5?uProgress:uFinaleProgress;
  float inStars=starWindow(activeProgress);
  float transitPointMin=(uMode>=.5&&uMode<1.5)?mix(1.35,.8,uReleaseCarry):.8;
  gl_PointSize=clamp(uPointScale*(1.05+grain*.55+speed*.35)/max(.2,-mv.z)+sparkle*3.0*inStars,transitPointMin,3.);
  if(uMode>=.5&&uMode<1.5){
    float nearDust=(1.-smoothstep(4.,25.,-mv.z))*smoothstep(.09,.20,travel)*(1.-smoothstep(.42,.56,travel));
    gl_PointSize+=nearDust*(1.+2.4*sparkle);
  }
  // Keep the stellar volume silver-led; only sparse sparkle particles pick up
  // a restrained gold accent. The name/loading/finale palettes stay intact.
  vEnergy=(uMode>=.5&&uMode<1.5)?.12+sparkle*.5+uBurst*.18:speed+uBurst*.65;
  vLand=uMode<1.5?fall:(uMode<3.5?0.:uFinaleProgress);vFade=uFade;
  vRibbon=0.;
  vEntryLight=max(max(grazingLight,crest),compassLight);
  vEnergy+=crest*.40;
  if(uMode<.5) vRibbon=chargeRibbon+.68*entryGlint+compassLight
    +dragBand*.32*step(.84,hash(aSeed+97.));
  if(uMode>=.5&&uMode<1.5){
    float armWindow=smoothstep(.07,.18,travel)*(1.-smoothstep(.43,.58,travel));
    float sparkThread=smoothstep(.965,.999,hash(aSeed+43.));
    vRibbon=armWindow*(.18+.82*sparkThread);
    vRibbon=mix(vRibbon,chargeRibbon+.68*entryGlint+compassLight,uReleaseCarry);

  }
  float legacyLight=fieldLight(uProgress,sparkle,inStars);
  float nameLight=1.+uCharge*mix(.55,.38,uNameDynamics)+.72*entryGlint;
  vLight=uMode<.5?nameLight+dragBand*.38*step(.84,hash(aSeed+97.)):(uMode<1.5?legacyLight*transitGain(uProgress):(uMode<2.5?legacyLight:(uMode<3.5?mix(1.,1.12,uLoading):mix(1.,2.2,smoothstep(.05,.25,uFinaleProgress)))));
  if(uMode>3.5){
    // Tight framing packs more particles into each pixel. Preserve the
    // letter edges as the grain field settles, especially on narrow windows.
    float spread=uFinaleScale/1.4;
    vLight*=mix(1.,max(.38,spread*spread),smoothstep(.67,1.,uFinaleProgress));
  }
  // Release switches uMode to transit immediately. Keep the charged name's
  // energy for a short, eased crossfade so the first star-field frame is
  // optically continuous; positions, camera and the 12s transit clock stay
  // exactly on their existing authored phases.
  if(uMode>=.5&&uMode<1.5){
    vEnergy=mix(vEnergy,.55+uBurst*.65,uReleaseCarry);
    vLight=mix(vLight,nameLight,uReleaseCarry);
  }
  float onName=(uMode<.5 || (uMode>2.5 && uMode<3.5))?1.:
    (uMode<1.5?uReleaseCarry:0.);
  float relief=onName*smoothstep(.34,.96,uFormation)*(1.-portrait);
  float cursorLight=0.;
  float contactHalo=0.;
  float contactDensity=0.;
  if(relief>0. && uGravityField>.5 && uCharge>0.){
    // The light follows input immediately. The metal grains keep their
    // simulated lag, so the highlight can travel across their edges.
    vec2 cursorDelta=(gl_Position.xy/gl_Position.w-uContact)*vec2(uAspect,1.)*uHalfHeight;
    float contactDistance2=dot(cursorDelta,cursorDelta);
    // Retain the held highlight on the first release frame, then let its
    // energy leave with the grains before the distant stars brighten.
    float contactCarry=uMode<.5?1.:1.-smoothstep(.035,.44,uReleaseSeconds);
    cursorLight=uCharge*contactCarry*exp(-contactDistance2*4.2);
    contactHalo=uCharge*contactCarry*exp(-contactDistance2*1.65);
    contactDensity=uCharge*contactCarry*exp(-contactDistance2*.85);
  }
  float edge=1.-aEngraving.x;
  float key=max(0.,aEngraving.y),shade=max(0.,-aEngraving.y);
  // A broad reflection describes the face; only the bevel and a few turning
  // flakes catch the hot light. Local scratches follow the cut of the letters.
  float brush=.5+.5*sin(home.y*41.+home.x*2.4+.4*sin(home.x*4.));
  float glancing=.5+.5*cos(home.x*.72+home.y*1.16-.3-uCharge*.48);
  float face=mix(.16+.33*glancing,.94+.13*glancing,uGravityField)+.07*brush;
  float bevelLight=mix(.08+.21*(1.-shade)+2.3*key,.71+.15*(1.-shade)+.82*key,uGravityField);
  float bevel=mix(face,bevelLight,edge);
  float fleck=pow(grain,11.);
  float freeLight=.085+.21*nearFace+.60*flare+fleck*(.37+.80*nearFace);
  // As the spring packs the name into the lens, overlapping grains already
  // brighten it. Reduce each grain's emission there so the strokes stay visible.
  float packing=uNameDynamics*uCharge*exp(-radius*radius*.065);
  float contactSpecular=mix(edge*key,fleck*flare,freed);
  float contactLight=(.05*contactHalo+(.19+.58*contactSpecular)*cursorLight)*(1.-.50*packing);
  float faceExposure=1.-.28*cursorLight*(1.-.70*contactSpecular);
  float letterLight=mix(bevel,freeLight,freed)*(1.-.65*packing)*faceExposure;
  // Keep individual reflected grains visible where the light overlaps.
  float contactExposure=1.-.82*cursorLight*(1.-.72*smoothstep(.94,.998,grain));
  // Most grains share the same few screen pixels where the strokes cross.
  // Lower their combined contribution while retaining individual flecks.
  float overlapExposure=1.-contactDensity*mix(.49,.14,smoothstep(.89,.997,grain));
  // Reduce the hottest overlap where the folds converge, preserving the
  // surrounding contact light and the occasional specular grain.
  float coreOverlap=smoothstep(.73,.98,contactDensity);
  float specularGrain=smoothstep(.95,.999,grain);
  float coreExposure=1.-coreOverlap*mix(.34,.085,specularGrain);
  vLight*=mix(1.,(letterLight+contactLight)*contactExposure*overlapExposure*coreExposure,relief);
  // On the face, overlap the same grains at equal integrated radiance.
  // It closes the salt-and-pepper holes without softening the cut perimeter.
  // Reduce that overlap inside the vortex so the turning grains stay distinct.
  float faceFootprint=mix(1.,mix(1.45+1.35*aEngraving.x,1.35+1.03*aEngraving.x,uGravityField),
    relief*(1.-freed)*(1.-.63*packing));
  gl_PointSize*=faceFootprint;
  vLight/=faceFootprint*faceFootprint;
  float glint=freed*fleck*flare;
  float streak=relief*freed*(.30+.70*nearFace)*(.20+.80*fleck);
  vec2 heading=vec2(-sp,.42*cp);
  float tangentAngle=atan(heading.y,heading.x)+tilt;
  vCut=vec2(cos(tangentAngle),sin(tangentAngle));
  float movingGrain=max(contactStreak*onName,releaseStreak);
  if(movingGrain>0.){
    vec2 outgoing=normalize(grainHeading);
    if(dot(vCut,outgoing)<0.) outgoing=-outgoing;
    vCut=normalize(mix(vCut,outgoing,movingGrain));
  }
  float warmth=mix(.19+.66*edge*key,.18+.72*nearFace*flare,freed);
  vSurface=vec4(relief,mix(warmth,.79,.19*contactHalo+.56*cursorLight),max(streak,.70*movingGrain),max(glint,(.10+.25*contactSpecular)*cursorLight));
  gl_PointSize+=(streak*(1.2+glint*4.)+movingGrain*2.1)*mix(1.,.72,coreOverlap);
  vLight*=1.+.30*movingGrain;
  if(starWeight>0.){
    float distant=smoothstep(22.,115.,-mv.z);
    vSurface=mix(vSurface,vec4(.91,starWarmth,0.,beacon),starWeight);
    vLight*=mix(1.,starExposure*(.96-.36*distant),starWeight);
    // A handful of bright stars have a resolved optical core. Far dust is
    // quieter so that a close pass has a visible change in speed and scale.
    gl_PointSize+=starWeight*beacon*mix(11.,3.,distant);
    vLight*=1.+starWeight*beacon*1.5;
  }
  gl_PointSize+=.60*compassLight;
  vLight*=grainLight*(1.+2.2*compassLight);
  if(uMode>=.5&&uMode<1.5){
    vRainforest=rainforestTint(travel)*(1.-max(gateGrain,signature));
    if(skyGrain&&travel>.36)applySkyGardenDawn(waterGrain,travel);
    if(!skyGrain && gateGrain<.5 && signature<.5){
      vFade*=ridgeGrainFade(travel);
    }
    if(gateGrain>.5){
      // Let the stone gate reveal its own outline. Light these grains again
      // only after they leave the metalwork and spill onto the path.
      float departingGlow=1.-smoothstep(.355,.46,travel);
      float trailGlow=smoothstep(.8,1.,runoff);
      vFade*=max(departingGlow,trailGlow);
      vEnergy=mix(vEnergy,1.08,gateArrival);
      vRibbon=mix(vRibbon,.15+.62*gateEmber,gateArrival);
      // Taper the point cores when many grains share one metal edge.
      vLight=mix(vLight,1.18+1.45*gateEmber,gateArrival);
      vLight+=1.55*runoff*gateEmber;
      vFade*=mix(1.-smoothstep(.72,.89,travel),runoffFade,runoff);
    }
    if(signature>.5){
      float lit=smoothstep(.015,.09,travel);
      vRibbon=mix(vRibbon,.36+.56*signatureLight,lit);
      vEnergy=mix(vEnergy,.95,lit);
      vLight=mix(vLight,.60+2.0*signatureLight,lit);
      vFade*=1.-smoothstep(.495,.565,travel-.076*hash(aSeed+53.));
    }
  }

  float nameCarry=uMode<.5?1.:uMode<1.5?1.-smoothstep(.32,1.12,uReleaseSeconds):0.;
  if(forgedDeparture) nameCarry*=smoothstep(.32,1.05,uReleaseSeconds);
  vFineGrain=vec4(0.);
  if(nameWeight*nameCarry>0.){
    vFineGrain=chartGrain(gl_Position,home,nameWeight*nameCarry,grain,grazingLight,glimmer,freed);
    gl_PointSize=mix(gl_PointSize,litPoint,vFineGrain.x);
  }
  vLight*=uFieldGain;
  if(handoff<1.){
    if(!visibleChip){vFade*=handoff*uHandoffGain;vFineGrain.y*=handoff;}
    else{
      float point=(1.35+streakPixels)*uNamePixelRatio;
      gl_PointSize=mix(gl_PointSize,point,vBlast.x);
      // A point streak reads the same in either direction along the axis.
      vec2 aligned=dot(vCut,streakDirection)<0.?-streakDirection:streakDirection;
      vCut=normalize(mix(vCut,aligned,vBlast.x));
    }
  }
  if(inTransit)scaleArrivalRaster();
}`;

export const PROLOGUE_FRAGMENT = `
uniform vec3 uMetalBlast;
varying float vEnergy;
varying float vLand;
varying float vFade;
varying float vLight;
varying float vRibbon;
varying float vEntryLight;
varying float vRainforest;
varying vec4 vSurface;
varying vec2 vCut;
varying vec4 vFineGrain;
varying vec3 vBlast;
void main(){
  vec2 p=gl_PointCoord-.5;
  vec3 hotChip=vec3(0.);
  if(vBlast.x>0.){
    float age=uMetalBlast.x;
    float chipSeed=vBlast.y;
    float spark=step(.80,chipSeed);
    vec2 axis=vec2(vCut.x,-vCut.y);
    vec2 across=vec2(-axis.y,axis.x);
    vec2 chip=vec2(dot(p,axis),dot(p,across)*(1.+vBlast.z));
    float radius=4.*dot(chip,chip);
    float taper=(1.-smoothstep(.5,1.,radius))*exp(-radius*mix(5.1,3.7,spark));
    vec3 white=vec3(1.,.92,.71);
    vec3 gold=vec3(1.,.49,.118);
    vec3 orange=vec3(1.,.155,.018);
    vec3 red=vec3(.50,.037,.007);
    float cooling=age*mix(1.22,.82,spark);
    vec3 tint=mix(white,gold,smoothstep(.024,.31,cooling));
    tint=mix(tint,orange,smoothstep(.21,.70,cooling));
    tint=mix(tint,red,smoothstep(.58,1.21,cooling));
    float heat=mix(.77,4.5,spark)*exp(-age*mix(2.12,1.35,spark));
    float fade=1.-smoothstep(1.03,1.36,age);
    // Some cooling chips carry the silver-blue of the oncoming star field.
    float coolChip=smoothstep(.38,.68,chipSeed)*(1.-spark);
    float carry=smoothstep(.36,.74,age)*(1.-smoothstep(1.07,1.36,age))*coolChip;
    vec3 silver=vec3(.39,.66,.73);
    hotChip=(taper*tint*heat*fade+silver*1.65*carry*exp(-radius*2.95)
      *(1.-smoothstep(.68,1.,radius)))*uMetalBlast.z;
    if(vBlast.x>=1.){
      if(radius>=1.)discard;
      gl_FragColor=vec4(hotChip,1.);
      return;
    }
  }
  float pinRadius=0., fineCore=0.;
  vec3 grainTint=vec3(0.);
  if(vFineGrain.x>0.){
    pinRadius=4.*dot(p,p);
    if(vFineGrain.w>0.){
      vec2 direction=vec2(vCut.x,-vCut.y);
      vec2 normal=vec2(-direction.y,direction.x);
      float across=dot(p,normal)*(1.+1.15*vFineGrain.w);
      float along=dot(p,direction);
      pinRadius=4.*(along*along+across*across);
    }
    grainTint=mix(vec3(.49,.70,.73),vec3(1.,.84,.52),vFineGrain.z);
    fineCore=exp(-pinRadius*3.8)*(1.-smoothstep(.65,1.,pinRadius))*vFineGrain.y*vFade;
    if(vFineGrain.x>=1.){
      if(pinRadius>1.)discard;
      gl_FragColor=vec4(grainTint,fineCore);
      return;
    }
  }
  vec2 along=vec2(vCut.x,-vCut.y);
  vec2 across=vec2(-along.y,along.x);
  float stretch=1.+2.8*vSurface.z*(1.-vFineGrain.x);
  float r=4.*(dot(p,along)*dot(p,along)+pow(abs(dot(p,across))*stretch,2.));
  if(r>1. && (vFineGrain.x<=0. || pinRadius>1.)&&vBlast.x<=0.)discard;
  float core=exp(-r*3.8);
  float optical=vSurface.w;
  if(optical>.18){
    vec2 q=abs(vec2(dot(p,along),dot(p,across)));
    float ray=exp(-70.*q.x-5.*q.y)+.68*exp(-46.*q.y-8.*q.x);
    core=mix(core,exp(-r*18.)+.78*ray,optical);
  }
  vec3 silver=vec3(.55,.78,.82);
  vec3 gold=vec3(1.,.77,.46);
  vec3 warmEdge=vec3(1.0,.60,.28);
  vec3 color=mix(mix(silver,gold,clamp(vEnergy*.72+vRibbon*.24,0.,1.)),warmEdge,vEntryLight*.72);
  vec3 reflected=mix(vec3(.25,.57,.63),vec3(1.,.72,.40),vSurface.y);
  reflected=mix(reflected,vec3(1.,.94,.78),clamp(vSurface.w+.48*vEntryLight,0.,1.));
  color=mix(color,reflected,vSurface.x);
  color=mix(color,vec3(.36,.82,.66),vRainforest);
  float alpha=(1.-smoothstep(.72,1.,r))*(.025+core*.08+vRibbon*(.028+core*.06)+vEntryLight*(.014+core*.055))*vFade*vLight;
  vec4 engraved=vec4(color*(.72+core*1.15+vLand*.12),alpha);
  if(vBlast.x>0.){
    gl_FragColor=vec4(mix(engraved.rgb*engraved.a,hotChip,vBlast.x),1.);
    return;
  }
  // Additive blending consumes source alpha. Interpolate the two
  // contributions in linear light, with each already weighted by alpha.
  gl_FragColor=vFineGrain.x>0.
    ? vec4(mix(engraved.rgb*engraved.a,grainTint*fineCore,vFineGrain.x),1.)
    : engraved;
}`;

// The field uses only these built-ins. Supplying them explicitly keeps the
// unlit program independent of the scene's point lights and shadow state.
export const UNLIT_PROLOGUE_VERTEX = `
precision highp float;
precision highp int;
precision highp sampler2D;
#define attribute in
#define varying out
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
${PROLOGUE_VERTEX}`;

export const UNLIT_PROLOGUE_FRAGMENT = `
precision highp float;
precision highp int;
#define varying in
layout(location = 0) out highp vec4 pc_fragColor;
#define gl_FragColor pc_fragColor
${PROLOGUE_FRAGMENT}`;
