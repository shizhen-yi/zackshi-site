import * as THREE from 'three';
import {constrainMove} from './terrain';
import {livingCrest,type LivingSignal} from './living-signal';
import {coloredSurface, mergeParts, tint} from './natural-geometry';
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
function loft(sections: readonly Slice[], hide: Hide, rows=28, ribs=26, darkenLimb=false) {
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
      // Let the dark mantle descend at the shoulder and hip. A narrow
      // broken edge leaves the light coat on the underside of the ribs.
      const contour=sin+.32+.14*Math.cos(t*12.6+1.9)+.09*Math.sin(t*39+sin*4);
      const top=THREE.MathUtils.smoothstep(contour,-.32,.34);
      const band=THREE.MathUtils.smoothstep(Math.sin(t*37 + sin*sin*5 + .71*Math.sin(t*21)),.02,.97);
      const saddle=THREE.MathUtils.smoothstep(Math.abs(cos),.22,.77)*(1-THREE.MathUtils.smoothstep(sin,.63,.97));
      tint.copy(hide.belly).lerp(hide.back,top).lerp(hide.stripe,band*top*(.24+.64*saddle));
      if (darkenLimb) tint.lerp(hide.back,.23+.65*t);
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
  return coloredSurface(positions, colors, uv, indices);
}

function tintedOval(color: string,x: number,y: number,z: number,sx: number,sy: number,sz: number) {
  const geometry=new THREE.SphereGeometry(1,12,8).scale(sx,sy,sz).translate(x,y,z);
  return tint(geometry, color);
}

// Each scute starts under the hide. The raised spine tapers to a horn-coloured lip.
function scute(x: number, y: number, z: number, size: number, roll = 0) {
  const geometry=new THREE.SphereGeometry(1,12,9).rotateX(Math.PI/2);
  const point=geometry.attributes.position;
  const colors=new Float32Array(point.count*3);
  const tone=new THREE.Color(), edge=new THREE.Color('#e0a051');
  for(let i=0;i<point.count;i++){
    const u=point.getX(i), v=point.getY(i), t=point.getZ(i)*.5+.5;
    const width=.171*(1-.65*t);
    const rise=-.083+.199*t*t;
    // Narrow the lip and camber the base around the shoulders.
    point.setXYZ(i,u*width,rise+v*.059-.108*u*u,.397*t-.151-.05*u*u);
    tone.set(v>.65?'#273c4c':'#0b1927').lerp(edge,THREE.MathUtils.smoothstep(t,.81,.995));
    tone.multiplyScalar(v<0?.51:1).toArray(colors,3*i);
  }
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry.scale(size,size,size).rotateZ(roll).translate(x,y,z);
}

function horn(side: number, hide: Hide) {
  const path=[
    new THREE.Vector3(side*.060,.098,-.138),
    new THREE.Vector3(side*.082,.181,-.149),
    new THREE.Vector3(side*.124,.264,-.137),
    new THREE.Vector3(side*.205,.353,-.065),
    new THREE.Vector3(side*.293,.403,.070),
    new THREE.Vector3(side*.371,.426,.209),
    new THREE.Vector3(side*.423,.415,.353),
    new THREE.Vector3(side*.449,.435,.46),
  ];
  const radii=[.090,.104,.09,.073,.057,.041,.022,.002], rings=12;
  const positions:number[]=[], colors:number[]=[], uv:number[]=[], indices:number[]=[];
  const tint=new THREE.Color(), base=new THREE.Color('#101a1b'), rim=new THREE.Color('#e8ad54');
  for(let row=0;row<path.length;row++){
    const tangent=new THREE.Vector3().subVectors(path[Math.min(path.length-1,row+1)],path[Math.max(0,row-1)]).normalize();
    const ref=new THREE.Vector3(1,0,0);
    const b1=new THREE.Vector3().crossVectors(tangent,ref).normalize();
    const b2=new THREE.Vector3().crossVectors(tangent,b1).normalize();
    for(let rib=0;rib<rings;rib++){
      const a=rib/rings*tau, c=Math.cos(a), s=Math.sin(a);
      positions.push(path[row].x+(b1.x*c+b2.x*s)*radii[row],path[row].y+(b1.y*c+b2.y*s)*radii[row],path[row].z+(b1.z*c+b2.z*s)*radii[row]);
      const u=row/(path.length-1);
      tint.copy(base).lerp(hide.back,.28+u*.22)
        .lerp(hide.stripe,.12+.18*u).lerp(rim,THREE.MathUtils.smoothstep(u,.52,1));
      tint.multiplyScalar(.83+.17*Math.cos(a*4));
      tint.toArray(colors,colors.length); uv.push(rib/rings,row/(path.length-1));
      if(row){const a0=(row-1)*rings+rib,b=(row-1)*rings+(rib+1)%rings,c0=row*rings+rib,d=row*rings+(rib+1)%rings;indices.push(a0,b,c0,b,d,c0);}
    }
  }
  const start=positions.length/3; positions.push(path[0].x,path[0].y,path[0].z); hide.back.toArray(colors,colors.length); uv.push(.5,0);
  const end=positions.length/3; positions.push(path[path.length-1].x,path[path.length-1].y,path[path.length-1].z); rim.toArray(colors,colors.length); uv.push(.5,1);
  for(let rib=0;rib<rings;rib++){indices.push(start,(rib+1)%rings,rib);const e=(path.length-1)*rings;indices.push(end,e+rib,e+(rib+1)%rings);}
  return coloredSurface(positions, colors, uv, indices);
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
        float hideRelief=(.6*fiber+.4*fleck*detail)*.00052;
        diffuseColor.rgb*=.81+.17*undercoat+.06*fiber+.054*fleck*detail;
        diffuseColor.rgb*=mix(vec3(.93,1.,1.01),vec3(1.11,1.04,.88),undercoat);
        float backArmor=smoothstep(1.03,1.28,vHide.y);
        float scaleGlint=.5+.5*sin(vHide.z*31.+vHide.x*9.+sin(vHide.y*17.));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.009,.017,.026),backArmor*.13);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.075,.31,.30),scaleGlint*.016*backArmor);
      `).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=.66+.14*undercoat-.055*fiber;
      `).replace('#include <normal_fragment_begin>',`#include <normal_fragment_begin>
        vec3 hideDx=dFdx(-vViewPosition),hideDy=dFdy(-vViewPosition);
        vec3 hideR1=cross(hideDy,normal),hideR2=cross(normal,hideDx);
        float hideDet=dot(hideDx,hideR1)*faceDirection;
        vec3 hideGradient=sign(hideDet)*(dFdx(hideRelief)*hideR1+dFdy(hideRelief)*hideR2);
        if(abs(hideDet)>1e-8)normal=normalize(abs(hideDet)*normal-hideGradient);
      `).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        #if NUM_HEMI_LIGHTS > 0
          totalEmissiveRadiance+=sqrt(diffuseColor.rgb)*.10*getHemisphereLightIrradiance(hemisphereLights[0],normal);
        #endif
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
  signal?: LivingSignal,
) {
  const hideMaterial=grazerMaterial();
  const eyeMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.15,envMapIntensity:.62});
  const faceDetailMaterial=new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:.72,envMapIntensity:.34,
  });
  const eyes=mergeParts([-1,1].flatMap(side=>[
    tintedOval('#263630',side*.137,.067,-.247,.029,.037,.051),
    tintedOval('#af975c',side*.159,.068,-.254,.009,.025,.033),
    tintedOval('#172628',side*.167,.069,-.26,.006,.021,.012),
    tintedOval('#dedec6',side*.171,.076,-.264,.002,.005,.004),
  ]));
  // A cupped inner surface and a narrow tip, shared by both ears of the herd.
  const earShape=new THREE.SphereGeometry(1,12,10).rotateX(Math.PI/2);
  const pinna=earShape.attributes.position;
  const lining=new THREE.Color('#ac7554'),edge=new THREE.Color('#345654'),tone=new THREE.Color();
  const earColors=new Float32Array(pinna.count*3);
  for(let i=0;i<pinna.count;i++){
    const x=pinna.getX(i),y=pinna.getY(i),z=pinna.getZ(i);
    const cup=THREE.MathUtils.smoothstep(y,.22,1);
    pinna.setXYZ(i,.073*x*(1-.48*z),.032*y-.041*cup+.035*z*z,.16*z+.115);
    tone.copy(edge).lerp(lining,cup).toArray(earColors,3*i);
  }
  earShape.setAttribute('color',new THREE.BufferAttribute(earColors,3));
  earShape.computeVertexNormals();
  const ear=new THREE.Object3D();
  const habitats=[
    {x:-4.8,z:13.0,scale:1.22,veins:'#194b55',backs:'#273641'},
    {x:12.6,z:2.8,scale:1.31,veins:'#1b5960',backs:'#2c3b43'},
    {x:-12,z:-16.9,scale:1.4,veins:'#164653',backs:'#26353e'},
    {x:13.2,z:-34.7,scale:.92,veins:'#225b5d',backs:'#303c43'},
  ];
  const herd=habitats.map(({x,z,scale,veins,backs},i)=>{
    const animal=new THREE.Group();
    animal.name='CanopyGrazer';
    animal.scale.setScalar(scale);
    animal.userData.dynamicShadow=true;
    animal.userData.shadowEnvelope={min:[-.78,-.19,-1.76],max:[.78,1.94,1.46]};
    const hide={back:new THREE.Color(backs),belly:new THREE.Color('#a4967b'),stripe:new THREE.Color(veins)};
    const torso=loft([
      [1.19,-.74,.088,.079],[1.19,-.62,.173,.159],[1.15,-.48,.263,.24],
      [1.047,-.31,.353,.351],[1.006,-.10,.365,.322],[1.00,.125,.288,.257],
      [1.028,.295,.307,.284],[1.04,.465,.282,.263],[1.052,.598,.188,.188],[1.045,.69,.064,.07],
    ],hide,44,36);
    // Sweep the shoulder scales down the ribcage. All plates share the body's draw.
    const body=new THREE.Mesh(mergeParts([
      torso,
      scute(0,1.355,-.455,.96),scute(0,1.358,-.28,1.1),
      scute(0,1.302,-.077,1.04),scute(0,1.265,.106,.87),
      scute(0,1.295,.265,.75),scute(0,1.285,.4,.63),
      ...[-1,1].flatMap(side=>[
        scute(side*.208,1.285,-.34,1.16,-side*.76),
        scute(side*.23,1.233,-.167,1.08,-side*.85),
        scute(side*.338,1.125,-.267,1.04,-side*1.3),
        scute(side*.187,1.186,.014,.83,-side*.89),
      ]),
    ]),hideMaterial);
    body.name='GrazerBody';
    body.castShadow=body.receiveShadow=true;
    animal.add(body);

    const head=new THREE.Group();
    head.name='GrazerHead';
    head.position.set(0,1.175,-.72);
    const skull=loft([
      [-.020,-.518,.012,.025],[-.013,-.483,.082,.049],[.012,-.367,.103,.065],
      [.048,-.249,.15,.119],[.057,-.129,.177,.152],[.039,.026,.156,.144],
      [.012,.18,.118,.099],[.00,.242,.049,.044],
    ],hide,42,34);
    const jaw=loft([
      [-.042,-.48,.049,.037],[-.055,-.39,.088,.054],[-.056,-.29,.122,.069],
      [-.039,-.18,.119,.065],[-.016,-.07,.078,.043],
    ],hide,18,24);
    const face=[skull,jaw];
    for(const side of [-1,1]){
      face.push(
        horn(side,hide),
        tintedOval('#0b1514',side*.039,.027,-.549,.012,.008,.008),
        tintedOval('#293d33',side*.064,.019,-.466,.013,.009,.022),
        tintedOval('#16272f',side*.092,.141,-.181,.074,.037,.136),
      );
    }
    face.push(
      tintedOval('#4b4035',0,.001,-.484,.084,.057,.055),
      tintedOval('#1a292a',0,.017,-.518,.078,.04,.037),
    );
    const muzzle=new THREE.Mesh(mergeParts(face),hideMaterial);
    muzzle.castShadow=muzzle.receiveShadow=true;
    const ears=new THREE.InstancedMesh(earShape,faceDetailMaterial,2);
    ears.name='GrazerEars';
    const gaze=new THREE.Mesh(eyes,eyeMaterial);
    gaze.name='GrazerEyes';
    head.add(muzzle,ears,gaze);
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
      [.208,0,.071,.088],[.095,0,.142,.167],[-.042,0,.155,.165],[-.172,.005,.126,.131],
      [-.306,.009,.083,.093],[-foreLength,0,.075,.074],[-foreLength-.038,0,.051,.049],
    ],hide,27,24,true);
    const lowerLeg=mergeParts([loft([
      [.037,0,.056,.057],[-.045,.007,.077,.074],[-.137,.017,.07,.075],[-.27,.014,.047,.05],
      [-shinLength+.060,-.028,.065,.069],[-shinLength+.017,-.039,.067,.080],
    ],tendon,25,22,true),
      tintedOval('#4b5048',0,0,0,.076,.076,.076),
      tintedOval('#172a2b',0,-shinLength+.031,-.044,.091,.060,.124),
      tintedOval('#1e2e2d',0,-shinLength+.018,-.106,.078,.047,.077)]);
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
      return {upper,lower,diagonal:front===index?0:1,phase:(front===0?.72:0)+index*.5, front:front===0,
        foot:new THREE.Vector3(),from:new THREE.Vector3(),goal:new THREE.Vector3(),swing:1,duration:.36,step:0,placed:false};
    }));
    parent.add(animal);
    const angle=i*1.34,heading=Math.atan2(-Math.cos(angle)*1.40,Math.sin(angle)*1.14);
    return {animal,body,head,tail,ears,gaze,legs,thighs,shins,x,z,scale,angle,heading,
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
      const {animal,body,head,tail,ears,gaze,legs,scale}=grazer;
      const dt=Math.min(.05,Math.max(0,time-grazer.lastTime));
      grazer.lastTime=time;
      const distance=player?Math.hypot(player.x-animal.position.x,player.z-animal.position.z):Infinity;
      grazer.alert=distance<(grazer.alert?4.8:3.65);
      // Turn toward the strongest passing wave. Only a close visitor can
      // interrupt this glance and make the animal back away.
      let interest=grazer.alert?1:0;
      let observing=grazer.alert&&player
        ? Math.atan2(animal.position.x-player.x,animal.position.z-player.z) : grazer.heading;
      if(!grazer.alert&&signal?.active.value){
        for(const pulse of signal.pulses){
          if(pulse.z<0)continue;
          const dx=animal.position.x-pulse.x,dz=animal.position.z-pulse.y;
          const radius=Math.hypot(dx,dz);
          const strength=livingCrest(radius,pulse.z,.09);
          if(strength<=interest)continue;
          interest=strength;
          observing=radius<.1?grazer.heading:Math.atan2(dx,dz);
        }
      }
      const response=interest>grazer.attention?9:3.5;
      grazer.attention=THREE.MathUtils.damp(grazer.attention,interest,response,dt);
      const browse=time*.71+grazer.x+.47*Math.sin(time*.49+grazer.z);
      const browsing=.43+.57*THREE.MathUtils.smoothstep(Math.cos(browse),-.94,.24);
      grazer.motion=THREE.MathUtils.damp(grazer.motion,browsing*(1-interest),4.8,dt);
      // A startled grazer gives ground instead of freezing in place. The
      // offset is deliberately short-lived so the authored habitat remains
      // stable after the player has passed.
      const fleeLength=grazer.alert?Math.max(0,2.1-distance)*.62:0;
      const fleeX=player&&distance<4.8?(animal.position.x-player.x)/Math.max(distance,.001)*fleeLength:0;
      const fleeZ=player&&distance<4.8?(animal.position.z-player.z)/Math.max(distance,.001)*fleeLength:0;
      // Give the hooves time to catch up, even when a visitor arrives at a sprint.
      const gap=Math.hypot(fleeX-grazer.fleeX,fleeZ-grazer.fleeZ);
      const responseRate=Math.min(6.4,.95*scale/Math.max(.01,gap));
      grazer.fleeX=THREE.MathUtils.damp(grazer.fleeX,fleeX,responseRate,dt);
      grazer.fleeZ=THREE.MathUtils.damp(grazer.fleeZ,fleeZ,responseRate,dt);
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
      grazer.heading+=shortestTurn(grazer.heading,forward)*(1-Math.exp(-dt*5))*grazer.motion;
      animal.rotation.y=grazer.heading;
      animal.userData.behavior=grazer.alert?'alert':interest>0?'listen':'forage';
      // Subtle rib-cage breathing keeps an idle animal alive while leaving
      // the authored silhouette and planted feet intact.
      const breath=1+.012*Math.sin(time*1.72+grazer.x*1.7+grazer.z*.43)*(grazer.alert?.45:1);
      const stride=grazer.gait*tau;
      const sway=.029*Math.sin(stride)*grazer.motion;
      const lift=.016*Math.sin(stride*2-.4)*grazer.motion;
      body.scale.set(1,breath,1);
      body.position.set(sway,lift,0);
      head.position.set(sway,1.175+lift+.018*Math.sin(stride*2-1.2)*grazer.motion,-.72);
      tail.position.set(-sway,1.058+lift,.61);
      const dip=-.25-.28*(1-browsing)-.078*Math.sin(time*1.46+t);
      head.rotation.x=THREE.MathUtils.lerp(dip,.16,grazer.attention);
      const glance=THREE.MathUtils.clamp(shortestTurn(grazer.heading,observing),-.69,.69);
      const look=THREE.MathUtils.lerp(.12*Math.sin(time*.83+t),glance,interest);
      head.rotation.y=THREE.MathUtils.damp(head.rotation.y,look,response,dt);
      head.rotation.z=-head.rotation.y*.095;
      // Tilt from each ear root, turning the nearer ear towards the sound.
      for(let i=0;i<2;i++){
        const side=2*i-1;
        const twitch=THREE.MathUtils.smoothstep(Math.sin(time*2.14+grazer.x+side*1.7),.91,1);
        ear.position.set(side*.114,.128,-.07);
        ear.rotation.set(-.18-.45*grazer.attention-.34*twitch,side*(.93+.48*grazer.attention)-head.rotation.y*.5,-side*.88,'YXZ');
        ear.updateMatrix();
        ears.setMatrixAt(i,ear.matrix);
      }
      ears.instanceMatrix.needsUpdate=true;
      const blink=(time+Math.abs(grazer.z))%(4.8+.04*grazer.x);
      gaze.scale.y=1-.97*(THREE.MathUtils.smoothstep(blink,0,.09)-THREE.MathUtils.smoothstep(blink,.12,.27));
      gaze.position.y=.067*(1-gaze.scale.y);
      const flick=THREE.MathUtils.smoothstep(Math.cos(browse*.81),.67,1);
      tail.rotation.y=.18*Math.sin(stride*.73+t)*grazer.motion+(.045+.38*flick)*Math.sin(time*4.7+t);
      const sin=Math.sin(grazer.heading),cos=Math.cos(grazer.heading);

      // On a sidestep, alternate diagonal support pairs. Finish the last
      // correction even after the animal has stopped to look at the visitor.
      const correcting=gap>.015||grazer.alert;
      let pair=-1;
      if(correcting&&legs.every(leg=>leg.placed&&leg.swing===1)){
        let worst=.19*scale;
        for(const leg of legs){
          const {x:hx,z:hz}=leg.upper.position;
          const miss=Math.hypot(x+(hx*cos+hz*sin)*scale-leg.foot.x,z+(-hx*sin+hz*cos)*scale-leg.foot.z);
          if(miss>worst){worst=miss;pair=leg.diagonal;}
        }
      }
      let lowest=Infinity;
      for(const leg of legs){
        const hip=leg.upper.position;
        const phase=grazer.gait+leg.phase;
        const step=phase-Math.floor(phase);
        const landingZ=correcting?hip.z:hip.z-.227;
        const landingX=x+(hip.x*cos+landingZ*sin)*scale;
        const landingWorldZ=z+(-hip.x*sin+landingZ*cos)*scale;
        if(!leg.placed){
          const startZ=hip.z-.11+step*.24;
          setContact(leg.foot,x+(hip.x*cos+startZ*sin)*scale,z+(-hip.x*sin+startZ*cos)*scale);
          leg.placed=true;
        }else if(correcting?pair===leg.diagonal:leg.swing===1&&step<leg.step&&grazer.motion>.17){
          leg.from.copy(leg.foot);
          leg.duration=correcting?.18:.36;
          setContact(leg.goal,landingX,landingWorldZ);
          leg.swing=0;
        }
        leg.step=step;
        if(leg.swing<1){
          leg.swing=Math.min(1,leg.swing+dt/leg.duration);
          const approach=THREE.MathUtils.smootherstep(leg.swing,0,1);
          leg.foot.lerpVectors(leg.from,leg.goal,approach);
          leg.foot.y=Math.max(leg.foot.y,height(leg.foot.x,leg.foot.z)+.016)+
            Math.sin(leg.swing*Math.PI)**2*.105*scale;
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
