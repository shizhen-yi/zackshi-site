import * as THREE from 'three';
import {constrainMove} from './terrain';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {TerrainSampler} from './architectural-layout';

type Slice = readonly [height: number, length: number, width: number, depth: number];
type Hide = {back: THREE.Color; belly: THREE.Color; stripe: THREE.Color};
export type GrazerObstacle = {
  readonly x: number;
  readonly z: number;
  readonly r: number;
  readonly height: number;
};
const tau = Math.PI*2;
const foreLength = .435;
const shinLength = .458;

// Loft closed cross-sections along an anatomical centre line. Shared vertices
// keep the shoulder, neck and muzzle smooth under the field's raking light.
function loft(sections: readonly Slice[], hide: Hide, rows=28, ribs=26) {
  const path=new THREE.CatmullRomCurve3(sections.map(([y,z])=>new THREE.Vector3(0,y,z)));
  const positions: number[]=[], colors: number[]=[], uv: number[]=[], indices: number[]=[];
  const axis=new THREE.Vector3(1,0,0);
  const grain=new THREE.Vector3(), tint=new THREE.Color();
  for(let row=0;row<=rows;row++){
    const t=row/rows, segment=t*(sections.length-1), index=Math.min(sections.length-2,Math.floor(segment));
    const from=sections[index], to=sections[index+1];
    const width=THREE.MathUtils.lerp(from[2],to[2],segment-index);
    const depth=THREE.MathUtils.lerp(from[3],to[3],segment-index);
    const center=path.getPoint(t);
    const vertical=grain.crossVectors(path.getTangent(t),axis).normalize();
    for(let rib=0;rib<=ribs;rib++){
      const v=rib/ribs, sin=Math.sin(v*tau), cos=Math.cos(v*tau);
      const flank=.055*Math.cos(t*21+sin*4)*Math.abs(cos);
      positions.push(center.x+cos*width*(1+flank),
        center.y+vertical.y*sin*depth,center.z+vertical.z*sin*depth);
      const top=THREE.MathUtils.smoothstep(Math.abs(vertical.y)*sin,-.44,.42);
      const band=THREE.MathUtils.smoothstep(Math.sin(t*37 + sin*sin*5 + .71*Math.sin(t*21)),.02,.97);
      const saddle=THREE.MathUtils.smoothstep(Math.abs(cos),.22,.77)*(1-THREE.MathUtils.smoothstep(sin,.63,.97));
      tint.copy(hide.belly).lerp(hide.back,top).lerp(hide.stripe,band*top*(.33+.36*saddle));
      tint.toArray(colors,colors.length);
      uv.push(t,v);
      if(row&&rib){
        const a=(row-1)*(ribs+1)+rib-1,b=a+ribs+1;
        indices.push(a,a+1,b,a+1,b+1,b);
      }
    }
  }
  for(const end of [false,true]){
    const center=path.getPoint(end?1:0), hub=positions.length/3;
    positions.push(center.x,center.y,center.z);
    hide.back.toArray(colors,colors.length);
    uv.push(end?1:0,.5);
    const edge=end?rows*(ribs+1):0;
    for(let rib=0;rib<ribs;rib++){
      const a=edge+rib,b=a+1;
      indices.push(hub,end?a:b,end?b:a);
    }
  }
  return surface(positions,colors,uv,indices);
}

function surface(positions: number[],colors: number[],uv: number[],indices: number[]) {
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function tintedOval(color: string,x: number,y: number,z: number,sx: number,sy: number,sz: number) {
  const geometry=new THREE.SphereGeometry(1,16,10).scale(sx,sy,sz).translate(x,y,z);
  const tint=new THREE.Color(color);
  const colors=new Float32Array(geometry.attributes.position.count*3);
  for(let i=0;i<colors.length;i+=3)tint.toArray(colors,i);
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  return geometry;
}

function crest(flank: number, slant: number, lift: number, baseY: number, startZ: number, hide: Hide) {
  const positions: number[]=[],colors: number[]=[],uv: number[]=[],indices: number[]=[];
  const tint=new THREE.Color(), rim=new THREE.Color('#a5ad73');
  const rows=9,ribs=12;
  for(let row=0;row<=rows;row++){
    const t=row/rows;
    for(let rib=0;rib<=ribs;rib++){
      const u=rib/ribs, fold=Math.cos(u*4*tau-t*2);
      const span=(.095+Math.sin(Math.PI*t)*.19)*(1-.7*t)*(u-.46);
      const x=flank*(.126 + slant*(.88*t+.12*t*t)+span*.92);
      const y=baseY+lift*Math.sin(t*Math.PI*.71)+span*.51 + fold*.018*t;
      const z=startZ+.19*t+span + .08*u*t;
      positions.push(x,y,z);
      tint.copy(hide.back).lerp(hide.stripe,.25+.16*fold)
        .lerp(rim,(t*.45+u*.29)*(1-.13*fold));
      tint.toArray(colors,colors.length);
      uv.push(u,t);
      if(row&&rib){
        const a=(row-1)*(ribs+1)+rib-1,b=a+ribs+1;
        indices.push(a,a+1,b,a+1,b+1,b);
      }
    }
  }
  return surface(positions,colors,uv,indices);
}

function combine(parts: THREE.BufferGeometry[]) {
  const result=mergeGeometries(parts);
  parts.forEach(geometry=>geometry.dispose());
  return result;
}

function grazerMaterial() {
  const material=new THREE.MeshStandardMaterial({
    vertexColors:true,side:THREE.DoubleSide,roughness:.64,envMapIntensity:.38,
  });
  material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vHide;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvHide=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vHide;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        float nap=vHide.z*113.+vHide.x*43.+vHide.y*69.;
        float detail=1.-smoothstep(.30,1.36,fwidth(nap));
        float fiber=sin(nap+2.1*sin(vHide.z*38.-vHide.y*41.))*detail;
        float fleck=sin(vHide.z*58.+vHide.x*19.)*sin(vHide.y*83.-vHide.z*24.+vHide.x*35.);
        float undercoat=.5+.5*sin(vHide.z*11.-vHide.y*16.+2.*sin(vHide.x*19.+vHide.z*8.));
        float hideRelief=(.6*fiber+.4*fleck*detail)*.00115;
        diffuseColor.rgb*=.81+.17*undercoat+.06*fiber+.054*fleck*detail;
        diffuseColor.rgb*=mix(vec3(.93,1.,1.01),vec3(1.11,1.04,.88),undercoat);
      `).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=.66+.14*undercoat-.055*fiber;
      `).replace('#include <normal_fragment_begin>',`#include <normal_fragment_begin>
        vec3 hideDx=dFdx(-vViewPosition),hideDy=dFdy(-vViewPosition);
        vec3 hideR1=cross(hideDy,normal),hideR2=cross(normal,hideDx);
        float hideDet=dot(hideDx,hideR1)*faceDirection;
        vec3 hideGradient=sign(hideDet)*(dFdx(hideRelief)*hideR1+dFdy(hideRelief)*hideR2);
        if(abs(hideDet)>1e-8)normal=normalize(abs(hideDet)*normal-hideGradient);
      `).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        // The same cool sky rim as the explorer, so the herd sits in the
        // same air as the canopy instead of reading as a separate layer.
        float grazerRim=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),3.);
        totalEmissiveRadiance+=vec3(.37,.57,.58)*grazerRim*.12;
      `);
  };
  material.customProgramCacheKey=()=> 'canopy-grazer-layered-hide';
  return material;
}

function shortestTurn(from: number,to: number) {
  return Math.atan2(Math.sin(to-from),Math.cos(to-from));
}

export function createCanopyGrazers(
  parent: THREE.Group,
  height: TerrainSampler,
  obstacles: readonly GrazerObstacle[] = [],
) {
  const hideMaterial=grazerMaterial();
  const eyeMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.15,envMapIntensity:.62});
  const faceDetailMaterial=new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:.72,envMapIntensity:.34,
  });
  const eyes=combine([-1,1].flatMap(side=>[
    tintedOval('#171c19',side*.021,.020,-.569,.008,.006,.006),
    tintedOval('#263630',side*.131,.073,-.235,.026,.036,.050),
    tintedOval('#af975c',side*.152,.074,-.245,.009,.025,.033),
    tintedOval('#172628',side*.160,.075,-.251,.006,.021,.012),
    tintedOval('#dedec6',side*.164,.082,-.255,.002,.005,.004),
  ]));
  const habitats=[
    {x:-4.8,z:13.0,scale:1.22,veins:'#213c34',backs:'#3f6554'},
    {x:12.6,z:2.8,scale:1.31,veins:'#45392f',backs:'#5b6846'},
    {x:-12,z:-16.9,scale:1.4,veins:'#243e47',backs:'#3c625f'},
    {x:13.2,z:-34.7,scale:.92,veins:'#433c57',backs:'#6b8a67'},
  ];
  const herd=habitats.map(({x,z,scale,veins,backs},i)=>{
    const animal=new THREE.Group();
    animal.name='CanopyGrazer';
    animal.scale.setScalar(scale);
    animal.userData.dynamicShadow=true;
    animal.userData.shadowEnvelope={min:[-.78,-.19,-1.76],max:[.78,1.94,1.46]};
    const hide={back:new THREE.Color(backs),belly:new THREE.Color('#968567'),stripe:new THREE.Color(veins)};
    const body=new THREE.Mesh(loft([
      [1.19,-.87,.104,.111],[1.18,-.72,.161,.168],[1.135,-.53,.232,.235],
      [1.055,-.31,.331,.296],[.982,.02,.318,.270],[1.012,.30,.283,.238],
      [1.07,.51,.254,.216],[1.078,.63,.165,.155],[1.058,.70,.064,.07],
    ],hide,46,38),hideMaterial);
    body.name='GrazerBody';
    body.castShadow=body.receiveShadow=true;
    animal.add(body);

    const head=new THREE.Group();
    head.name='GrazerHead';
    head.position.set(0,1.175,-.72);
    const skull=loft([
      [-.020,-.518,.012,.025],[-.013,-.483,.082,.049],[.012,-.367,.103,.065],
      [.048,-.249,.138,.111],[.057,-.129,.146,.123],[.039,.026,.14,.122],
      [.012,.18,.118,.099],[.00,.242,.049,.044],
    ],hide,42,34);
    const jaw=loft([
      [-.042,-.48,.049,.037],[-.055,-.39,.088,.054],[-.056,-.29,.122,.069],
      [-.039,-.18,.119,.065],[-.016,-.07,.078,.043],
    ],hide,18,24);
    const face=[skull,jaw];
    for(const side of [-1,1]){
      face.push(
        crest(side,.37,.35,.112,-.079,hide),
        crest(side,.15,.16,.095,-.175,hide),
        tintedOval('#293d33',side*.064,.019,-.466,.013,.009,.022),
        tintedOval('#4d6050',side*.112,.091,-.242,.029,.017,.074),
      );
    }
    const muzzle=new THREE.Mesh(combine(face),hideMaterial);
    muzzle.castShadow=muzzle.receiveShadow=true;
    // A broad muzzle pad, small nose, and raised ears give the silhouette a
    // believable grazing-animal profile instead of a painted-on face.
    const ears=[-1,1].map(side=>{
      const ear=new THREE.ConeGeometry(.073,.19,8,2);
      ear.rotateZ(side*-.29);
      ear.translate(side*.132,.175,.075);
      const colors=new Float32Array(ear.attributes.position.count*3);
      new THREE.Color('#5b7159').toArray(colors,0);
      for(let i=3;i<colors.length;i+=3)colors.set(colors.subarray(0,3),i);
      ear.setAttribute('color',new THREE.BufferAttribute(colors,3));
      return ear;
    });
    const faceDetails=combine([
      tintedOval('#b39a78',0,.005,-.505,.074,.049,.050),
      tintedOval('#4b4138',0,.015,-.548,.043,.028,.027),
      ...ears,
    ]);
    head.add(muzzle,new THREE.Mesh(faceDetails,faceDetailMaterial),new THREE.Mesh(eyes,eyeMaterial));
    animal.add(head);

    const tail=new THREE.Mesh(loft([
      [0,-.04,.10,.085],[.016,.14,.103,.080],[.035,.32,.076,.062],[.024,.51,.045,.039],[-.012,.72,.006,.006],
    ],hide,26,22),hideMaterial);
    tail.position.set(0,1.058,.61);
    animal.add(tail);

    const tendon={back:hide.back.clone().multiplyScalar(.84),belly:hide.back.clone().lerp(hide.belly,.47),stripe:hide.stripe};
    // The legs share the shape and hide palette of their animal. Each mesh
    // still has its own pose and contact state for the walking animation.
    const upperLeg=loft([
      [.12,0,.068,.084],[.025,0,.134,.140],[-.124,.005,.108,.118],
      [-.28,.015,.071,.078],[-foreLength-.027,0,.055,.051],
    ],hide,32,30);
    const lowerLeg=combine([loft([
      [.043,0,.050,.052],[-.061,.007,.055,.052],[-.27,.021,.041,.041],
      [-shinLength+.060,-.028,.054,.060],[-shinLength+.017,-.039,.055,.071],
    ],tendon,30,28),tintedOval('#2c3b32',0,-shinLength+.033,-.042,.072,.036,.096)]);
    // The four copies of each limb share geometry and material. Their local
    // joint transforms still come from the planted-foot solver below.
    const legBatch=(geometry: THREE.BufferGeometry,name:string)=>{
      const batch=new THREE.InstancedMesh(geometry,hideMaterial,4);
      batch.name=name;
      batch.receiveShadow=true;
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // All rotations and stretch are bounded by the limb lengths about the hips.
      batch.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,.64,0),1.45);
      animal.add(batch);
      return batch;
    };
    const thighs=legBatch(upperLeg,'GrazerThighs'),shins=legBatch(lowerLeg,'GrazerShins');
    const legs=[-.35,.37].flatMap((hipZ,front)=>[-1,1].map((side,index)=>{
      const upper=new THREE.Object3D();
      const lower=new THREE.Object3D();
      upper.name='GrazerUpperLeg';
      lower.name='GrazerLowerLeg';
      upper.position.set(side*(front===0?.224:.209),.835,hipZ);
      animal.add(upper,lower);
      return {upper,lower,phase:(front===0?.72:0)+index*.5, front:front===0,
        foot:new THREE.Vector3(),from:new THREE.Vector3(),goal:new THREE.Vector3(),swing:1,step:0,placed:false};
    }));
    parent.add(animal);
    const angle=i*1.34,heading=Math.atan2(-Math.cos(angle)*1.40,Math.sin(angle)*1.14);
    return {animal,body,head,tail,legs,thighs,shins,x,z,scale,angle,heading,
      attention:0,motion:1,alert:false,gait:i*.37,lastTime:0,groundedY:undefined as number|undefined,
      fleeX:0,fleeZ:0};
  });

  const down=new THREE.Vector3(0,-1,0);
  const target=new THREE.Vector3(),axis=new THREE.Vector3(),bendAxis=new THREE.Vector3();
  const knee=new THREE.Vector3(),bone=new THREE.Vector3();
  const setContact=(point:THREE.Vector3,x:number,z:number)=>point.set(x,height(x,z)+.016,z);
  const obstaclePush=new THREE.Vector2();
  const resolveObstacles=(x:number,z:number,scale:number,heading:number,seed:number)=>{
    let px=x,pz=z;
    obstaclePush.set(0,0);
    const facingX=Math.sin(heading), facingZ=Math.cos(heading);
    // Multiple passes handle touching ruins and make the spawn points safe as
    // soon as the shared allSolids array is populated.
    for(let pass=0;pass<3;pass++){
      let moved=false;
      for(const obstacle of obstacles){
        if(obstacle.height<=.01)continue;
        const dx=px-obstacle.x,dz=pz-obstacle.z;
        const reach=obstacle.r+scale*1.02;
        if(Math.abs(dx)>=reach||Math.abs(dz)>=reach)continue;
        const distance=Math.hypot(dx,dz);
        if(distance>=reach)continue;
        const direction=seed*2.17+pass;
        const nx=distance>.0001?dx/distance:Math.sin(direction);
        const nz=distance>.0001?dz/distance:Math.cos(direction);
        const alignment=nx*facingX+nz*facingZ;
        const clearance=obstacle.r+scale*(.41+.60*alignment*alignment);
        if(distance<clearance){
          const push=clearance-Math.max(distance,.001)+.018;
          px+=nx*push;pz+=nz*push;
          obstaclePush.x+=nx*push;obstaclePush.y+=nz*push;
          moved=true;
        }
      }
      if(!moved)break;
    }
    return {x:px,z:pz};
  };

  return function update(time: number,player?: THREE.Vector3) {
    for(const grazer of herd){
      const {animal,body,head,tail,legs,scale}=grazer;
      const dt=Math.min(.05,Math.max(0,time-grazer.lastTime));
      grazer.lastTime=time;
      const distance=player?Math.hypot(player.x-animal.position.x,player.z-animal.position.z):Infinity;
      grazer.alert=distance<(grazer.alert?4.8:3.65);
      grazer.attention=THREE.MathUtils.damp(grazer.attention,grazer.alert?1:0,5.2,dt);
      const browsing=.72+.28*Math.cos(time*.71+grazer.x);
      grazer.motion=THREE.MathUtils.damp(grazer.motion,grazer.alert?0:browsing,4.8,dt);
      // A startled grazer gives ground instead of freezing in place. The
      // offset is deliberately short-lived so the authored habitat remains
      // stable after the player has passed.
      const fleeLength=grazer.alert?Math.max(0,2.1-distance)*.62:0;
      const fleeX=player&&distance<4.8?(animal.position.x-player.x)/Math.max(distance,.001)*fleeLength:0;
      const fleeZ=player&&distance<4.8?(animal.position.z-player.z)/Math.max(distance,.001)*fleeLength:0;
      grazer.fleeX=THREE.MathUtils.damp(grazer.fleeX,fleeX,6.4,dt);
      grazer.fleeZ=THREE.MathUtils.damp(grazer.fleeZ,fleeZ,6.4,dt);
      grazer.angle+=dt*.36*grazer.motion;
      grazer.gait+=dt*.92*grazer.motion;

      const t=grazer.angle;
      const herdPoint=constrainMove(grazer.x+Math.sin(t)*1.40+grazer.fleeX,grazer.z+Math.cos(t)*1.14+grazer.fleeZ,scale*1.9);
      const safePoint=resolveObstacles(herdPoint.x,herdPoint.z,scale,grazer.heading,grazer.x+grazer.z);
      const x=safePoint.x,z=safePoint.z;
      const forward=Math.atan2(
        -Math.cos(t)*1.40-obstaclePush.y,
        Math.sin(t)*1.40+obstaclePush.x,
      );
      const observing=player?Math.atan2(x-player.x,z-player.z):forward;
      grazer.heading+=shortestTurn(grazer.heading,forward)*(1-Math.exp(-dt*5))*grazer.motion;
      animal.rotation.y=grazer.heading;
      animal.userData.behavior=grazer.alert?'alert':'forage';
      // Subtle rib-cage breathing keeps an idle animal alive while leaving
      // the authored silhouette and planted feet intact.
      const breath=1+.012*Math.sin(time*1.72+grazer.x*1.7+grazer.z*.43)*(grazer.alert?.45:1);
      body.scale.set(1,breath,1);
      head.rotation.x=THREE.MathUtils.lerp(-.20-.27*Math.sin(time*.94+t)**2,.135,grazer.attention);
      const glance=THREE.MathUtils.clamp(shortestTurn(grazer.heading,observing),-.69,.69);
      head.rotation.y=(1-grazer.attention)*.12*Math.sin(time*.83+t)+glance*grazer.attention;
      head.rotation.z=-head.rotation.y*.095;
      tail.rotation.y=.18*Math.sin(grazer.gait*tau*.73+t)*grazer.motion+.045*Math.sin(time*1.72+t);
      const sin=Math.sin(grazer.heading),cos=Math.cos(grazer.heading);

      let lowest=Infinity;
      for(const leg of legs){
        const hip=leg.upper.position;
        const phase=grazer.gait+leg.phase;
        const step=phase-Math.floor(phase);
        const landingZ=hip.z-.227;
        const landingX=x+(hip.x*cos+landingZ*sin)*scale;
        const landingWorldZ=z+(-hip.x*sin+landingZ*cos)*scale;
        if(!leg.placed){
          const startZ=hip.z-.11+step*.24;
          setContact(leg.foot,x+(hip.x*cos+startZ*sin)*scale,z+(-hip.x*sin+startZ*cos)*scale);
          leg.placed=true;
        }else if(step<leg.step&&grazer.motion>.17){
          leg.from.copy(leg.foot);
          setContact(leg.goal,landingX,landingWorldZ);
          leg.swing=0;
        }
        leg.step=step;
        if(leg.swing<1){
          leg.swing=Math.min(1,leg.swing+dt/.36);
          const approach=THREE.MathUtils.smoothstep(leg.swing,0,1);
          leg.foot.lerpVectors(leg.from,leg.goal,approach);
          leg.foot.y=Math.max(leg.foot.y,height(leg.foot.x,leg.foot.z)+.016)+
            Math.sin(leg.swing*Math.PI)*.105*scale;
        }
        lowest=Math.min(lowest,leg.foot.y);
      }

      const ground=height(x,z);
      const settled=ground+THREE.MathUtils.clamp((lowest-ground+.115)*.63,-.17,0);
      grazer.groundedY=THREE.MathUtils.damp(grazer.groundedY??settled,settled,12,dt);
      const y=grazer.groundedY;
      animal.position.set(x,y,z);
      for(const [index,{upper,lower,front,foot}] of legs.entries()){
        const ox=foot.x-x,oz=foot.z-z;
        const hip=upper.position;
        target.set((ox*cos-oz*sin)/scale,(foot.y-y)/scale,(ox*sin+oz*cos)/scale);
        axis.subVectors(target,hip);
        const span=axis.length(), reach=THREE.MathUtils.clamp(span,.12,foreLength+shinLength-.007);
        axis.multiplyScalar(1/Math.max(span,.0001));
        const mid=(foreLength*foreLength-shinLength*shinLength+reach*reach)/(2*reach);
        const bend=Math.sqrt(Math.max(0,foreLength*foreLength-mid*mid));
        bendAxis.set(0,0,front?-1:1).addScaledVector(axis,(front?1:-1)*axis.z).normalize();
        knee.copy(hip).addScaledVector(axis,mid).addScaledVector(bendAxis,bend);
        upper.quaternion.setFromUnitVectors(down,bone.subVectors(knee,hip).normalize());
        lower.position.copy(knee);
        bone.subVectors(target,knee);
        const spanBelow=bone.length();
        lower.quaternion.setFromUnitVectors(down,bone.multiplyScalar(1/Math.max(.0001,spanBelow)));
        lower.scale.y=THREE.MathUtils.clamp(spanBelow/shinLength,.88,1.09);
        upper.updateMatrix();lower.updateMatrix();
        grazer.thighs.setMatrixAt(index,upper.matrix);
        grazer.shins.setMatrixAt(index,lower.matrix);
      }
      grazer.thighs.instanceMatrix.needsUpdate=true;
      grazer.shins.instanceMatrix.needsUpdate=true;
    }
  };
}
