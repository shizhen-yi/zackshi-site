import * as THREE from 'three';
import {CANOPY_SPRINGS, springDistance} from './terrain';
import {createSpringFish} from './spring-fish';
import type {RainforestSurfaces} from './rainforest-materials';
import {LIVING_SIGNAL_VERTEX,type LivingSignal} from './living-signal';

type HeightAt = (x: number, z: number) => number;
type Spring = typeof CANOPY_SPRINGS[number];
const RIPPLE_COUNT = 4;
const PADS_PER_POOL = 9;
const BED_STONES = 30;
const RIM_STONES = 10;
const REFLECTION_STRIP_HEIGHT = 144;

function springSurface(spring: Spring, index: number, groundHeight: HeightAt, material: THREE.Material) {
  const geometry = new THREE.PlaneGeometry(spring.rx*2.32,spring.rz*2.32,44,44);
  geometry.rotateX(-Math.PI/2);
  const positions = geometry.getAttribute('position');
  const depths = new Float32Array(positions.count);
  for (let i=0;i<positions.count;i++) {
    const x = positions.getX(i)+spring.x, z = positions.getZ(i)+spring.z;
    const bed = spring.level-groundHeight(x,z);
    const bank = (1.075-springDistance(x,z,spring))*1.2;
    depths[i] = Math.min(bed,bank);
  }
  geometry.setAttribute('aSpringDepth',new THREE.BufferAttribute(depths,1));
  geometry.setAttribute('aSpringProbe',new THREE.BufferAttribute(new Float32Array(positions.count).fill(index),1));
  const surface = new THREE.Mesh(geometry,material);
  surface.name = 'SpringSurface';
  surface.position.set(spring.x,spring.level,spring.z);
  surface.receiveShadow = true;
  return surface;
}

function padGeometry() {
  const outline = new THREE.Shape();
  const count = 28;
  for (let i=0;i<=count;i++) {
    // The split exposes the curled edge of the leaf.
    const a = .24+(Math.PI*2-.48)*i/count;
    const r = .88+.075*Math.cos(a*3)+.035*Math.sin(a*9);
    const x = Math.cos(a)*r, y = Math.sin(a)*r;
    if (i===0) outline.moveTo(x,y);
    else outline.lineTo(x,y);
  }
  outline.lineTo(.27,0);
  outline.closePath();
  const geometry = new THREE.ShapeGeometry(outline);
  geometry.rotateX(-Math.PI/2);
  const xyz = geometry.getAttribute('position');
  const color = new Float32Array(xyz.count*3);
  const tint = new THREE.Color();
  const lower = new THREE.Color('#254426'), upper = new THREE.Color('#9bb240');
  for (let i=0;i<xyz.count;i++) {
    const x = xyz.getX(i), z = xyz.getZ(i);
    const r = Math.hypot(x,z);
    xyz.setY(i,.025+.087*r*r+.032*Math.sin(x*4+z*3));
    const veins = .11 + .42*(1-r) + .16*Math.cos(Math.atan2(z,x)*7);
    tint.copy(lower).lerp(upper,THREE.MathUtils.clamp(veins,0,1)).toArray(color,i*3);
  }
  geometry.setAttribute('color',new THREE.BufferAttribute(color,3));
  geometry.computeVertexNormals();
  return geometry;
}

function springPlants(groundHeight: HeightAt) {
  const leaves = new THREE.InstancedMesh(padGeometry(),new THREE.MeshStandardMaterial({
    vertexColors:true, side:THREE.DoubleSide, roughness:.46,
  }),CANOPY_SPRINGS.length*PADS_PER_POOL);
  leaves.name = 'SpringLeaves';
  const dummy = new THREE.Object3D();
  let count=0;
  for (const [index,spring] of CANOPY_SPRINGS.entries()) {
    const tilt = .92 + index*2.1;
    for (let i=0;i<PADS_PER_POOL;i++) {
      const angle = tilt+(i-4)*.22+.12*Math.sin(i*2.5);
      const radius = .59+.14*Math.sin(i*1.41);
      const x = spring.x+Math.cos(angle)*spring.rx*radius;
      const z = spring.z+Math.sin(angle)*spring.rz*radius;
      if (spring.level-groundHeight(x,z)<.04) continue;
      const size = .18+.10*(.5+.5*Math.sin(i*4.18+index));
      dummy.position.set(x,spring.level+.01,z);
      dummy.rotation.set(0,angle+i*1.1,0);
      dummy.scale.set(size,size,size*.78);
      dummy.updateMatrix();
      leaves.setMatrixAt(count++,dummy.matrix);
    }
  }
  leaves.count=count;
  leaves.instanceMatrix.needsUpdate=true;
  leaves.receiveShadow=true;
  return leaves;
}

function springStones(groundHeight: HeightAt) {
  const geometry = new THREE.IcosahedronGeometry(1,1);
  const mesh = new THREE.InstancedMesh(geometry,new THREE.MeshStandardMaterial({roughness:.74}),CANOPY_SPRINGS.length*(BED_STONES+RIM_STONES));
  mesh.name='SpringGravel';
  const shades = ['#797252','#5d6851','#8a806b','#495951','#655948'].map(tone=>new THREE.Color(tone));
  const pose = new THREE.Object3D();
  let count=0;
  for (const [index,spring] of CANOPY_SPRINGS.entries()) {
    for (let i=0;i<BED_STONES+RIM_STONES;i++) {
      const rim = i>=BED_STONES;
      const a=i*2.39996+index*.92;
      const radius=rim ? .73+.24*(.5+.5*Math.cos(i*3.19)) : .24+.66*Math.sqrt(i/BED_STONES);
      const x=spring.x+Math.cos(a)*spring.rx*radius, z=spring.z+Math.sin(a)*spring.rz*radius;
      const height=groundHeight(x,z), depth=spring.level-height;
      if (depth<(rim ? -.04 : .015) || springDistance(x,z,spring)>(rim ? 1 : .94)) continue;
      const varied=.5+.5*Math.sin(i*3.21+index);
      const size=rim ? .11+.14*varied : .071+.13*varied;
      pose.position.set(x,height+(rim ? -.019 : .015),z);
      pose.rotation.set(.33*Math.sin(a),a,.24*Math.cos(a));
      pose.scale.set(size,rim ? size*.43 : Math.min(size*.39,depth-.008),size*(.58+.29*Math.cos(i*2.72)));
      pose.updateMatrix();
      mesh.setMatrixAt(count,pose.matrix);
      mesh.setColorAt(count++,shades[(i+index)%shades.length]);
    }
  }
  mesh.count=count;
  mesh.instanceMatrix.needsUpdate=true;
  mesh.receiveShadow=true;
  return mesh;
}

/** The real basin and submerged stones remain visible through the spring. */
export function buildCanopySprings(
  clock: {value: number}, groundHeight: HeightAt,
  forest?: Pick<RainforestSurfaces,'springReflections'|'springReflectionReady'>,
  livingSignal?: LivingSignal,
) {
  const root = new THREE.Group();
  root.name = 'CanopySprings';
  const ripples = Array.from({length:RIPPLE_COUNT},()=>new THREE.Vector4(0,0,-10,0));
  const fish = createSpringFish(clock,ripples,groundHeight,livingSignal);
  let rippleIndex=0;
  const material = new THREE.MeshStandardMaterial({
    color:'#308e86', roughness:.34, envMapIntensity:.34, transparent:true, depthWrite:false,
  });
  material.userData.rainforestArrival='spring';
  material.onBeforeCompile = shader => {
    shader.uniforms.uSpringTime=clock;
    shader.uniforms.uSpringRipples={value:ripples};
    shader.uniforms.uSpringReflections={value:forest?.springReflections??null};
    shader.uniforms.uSpringReflectionReady=forest?.springReflectionReady??{value:0};
    if(livingSignal)Object.assign(shader.uniforms,livingSignal.uniforms);
    shader.vertexShader=shader.vertexShader.replace('#include <common>', `#include <common>
      attribute float aSpringDepth;
      attribute float aSpringProbe;
      varying float vSpringDepth;
      varying vec3 vSpringWorld;
      varying vec4 vSpringProbe;
      ${livingSignal?`varying vec2 vSpringSignal; ${LIVING_SIGNAL_VERTEX}`:''}
    `).replace('#include <begin_vertex>', `#include <begin_vertex>
      vSpringDepth=aSpringDepth;
      vSpringWorld=(modelMatrix*vec4(position,1.)).xyz;
      vSpringProbe=vec4(modelMatrix[3].xyz+vec3(0.,.12,0.),aSpringProbe);
      ${livingSignal?'vSpringSignal=livingSignalAt(vSpringWorld.xz,.015);':''}
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>', `#include <common>
      varying float vSpringDepth;
      varying vec3 vSpringWorld;
      varying vec4 vSpringProbe;
      ${livingSignal?'varying vec2 vSpringSignal;':''}
      uniform sampler2D uSpringReflections;
      uniform float uSpringReflectionReady;
      uniform float uSpringTime;
      uniform vec4 uSpringRipples[${RIPPLE_COUNT}];
    `).replace('#include <map_fragment>', `#include <map_fragment>
      // Feather the intersection with the rendered shore over two centimetres.
      if(vSpringDepth<=.001) discard;
      vec2 p=vSpringWorld.xz;
      float t=uSpringTime;
      float swell=dot(p,vec2(2.7,1.51))-t*1.34;
      float crossWave=dot(p,vec2(-1.34,3.41))+t*1.1;
      vec2 slopes=vec2(.026,.018)*cos(swell)+vec2(-.012,.028)*cos(crossWave);
      slopes+=vec2(.011,-.014)*cos(dot(p,vec2(8.2,-11.2))+t*2.2);
      float crests=0.;
      for(int i=0;i<${RIPPLE_COUNT};i++){
        vec4 drop=uSpringRipples[i];
        float age=t-drop.z;
        if(age>=0. && age<1.85 && drop.w>0.){
          vec2 offset=p-drop.xy;
          float radius=length(offset);
          float lag=radius-age*1.18;
          float strength=drop.w*(1.-smoothstep(.48,1.85,age))*exp(-abs(lag)*11.);
          slopes+=offset/max(radius,.035)*sin(lag*31.)*strength*.115;
          crests+=strength*pow(.5+.5*cos(lag*29.),4.);
        }
      }
      vec3 waterNormal=normalize(vec3(slopes.x,1.,slopes.y));
      vec3 sight=normalize(cameraPosition-vSpringWorld);
      float facing=clamp(dot(waterNormal,sight),0.,1.);
      float grazing=1.-facing;
      float fresnel=.029+.77*pow(grazing,3.85);
      float meters=min(vSpringDepth,.31);
      float absorption=1.-exp(-meters*(1.68+1.62*grazing));
      float shoreline=smoothstep(.002,.038,vSpringDepth);
      diffuseColor.rgb=mix(vec3(.029,.246,.202),vec3(.009,.151,.162),absorption);
      diffuseColor.a=shoreline*clamp(.13+.47*absorption+.63*fresnel+.10*crests,0.,.75);
    `).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal=normalize(mat3(viewMatrix)*waterNormal);
    `).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.directSpecular*=mix(.06,.24,grazing);
      reflectedLight.indirectSpecular*=.42;
    `).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      vec3 reflected=reflect(-sight,waterNormal);
      vec3 reflection;
      if(uSpringReflectionReady>.5){
        // Correct for the displacement between the sample and the pool's
        // reflection probe on a roughly ten metre shoreline.
        vec3 offset=vSpringWorld-vSpringProbe.xyz;
        float projection=dot(offset,reflected);
        float distanceToBank=sqrt(max(0.,100.+projection*projection-dot(offset,offset)))-projection;
        vec3 direction=normalize(offset+reflected*distanceToBank);
        float azimuth=atan(direction.x,direction.z)*.159154943+.5;
        float elevation=asin(clamp(direction.y,-1.,1.));
        float bankV=clamp((elevation+.087266463)/1.658062789,0.,1.);
        float row=(vSpringProbe.w*${REFLECTION_STRIP_HEIGHT.toFixed(1)}+1.+bankV*${(REFLECTION_STRIP_HEIGHT-2).toFixed(1)})/${(REFLECTION_STRIP_HEIGHT*CANOPY_SPRINGS.length).toFixed(1)};
        vec3 encoded=texture2D(uSpringReflections,vec2(azimuth,row)).rgb;
        reflection=encoded*encoded*2.4;
      }else{
        float branches=.5+.5*sin(reflected.x*12.+sin(reflected.z*9.)*1.35);
        float sky=smoothstep(-.065,.36,reflected.y+.085*branches);
        // Canopy under the horizon, open sky above it, and a warm band where
        // the low sun skims the valley rim.
        vec3 canopyTint=mix(vec3(.028,.132,.114),vec3(.055,.212,.176),branches);
        vec3 skyTint=mix(vec3(.56,.80,.84),vec3(.19,.45,.74),smoothstep(.10,.75,reflected.y));
        float sunward=clamp(dot(normalize(reflected.xz+1e-4),normalize(vec2(-50.,-23.))),0.,1.);
        skyTint=mix(skyTint,vec3(1.06,.86,.62),pow(sunward,3.)*(1.-smoothstep(0.,.55,reflected.y))*.55);
        reflection=mix(canopyTint,skyTint,sky);
      }
      // The low sun skims the surface; the glint only lands where the ripples
      // tilt the water toward it.
      float sunGlint=pow(max(dot(reflected,normalize(vec3(-50.,34.,-23.))),0.),190.);
      totalEmissiveRadiance+=vec3(1.30,1.10,.80)*sunGlint*.9;
      float shimmer=smoothstep(.73,.97,sin(swell*3.7+1.91*sin(crossWave)))
        *smoothstep(-.28,.59,sin(.94*crossWave+swell*.16));
      float rim=1.-smoothstep(.017,.075,vSpringDepth);
      float edge=(.23+.77*shimmer)*rim;
      float reflectedEnergy=fresnel*(.97+.23*shimmer)/max(.28,diffuseColor.a);
      totalEmissiveRadiance+=reflection*reflectedEnergy
        +vec3(.23,.53,.45)*(crests*.66+edge*.48);
      ${livingSignal?`
        float waterSignal=vSpringSignal.x*(.22+.32*shimmer+.28*rim);
        totalEmissiveRadiance+=vec3(.06,.86,.76)*waterSignal
          +vec3(.04,.33,.24)*vSpringSignal.y*rim*.27;
      `:''}
    `);
  };
  material.customProgramCacheKey = () => livingSignal?'clear-spring-local-reflection-signal':'clear-spring-local-reflection';
  root.add(...CANOPY_SPRINGS.map((spring,index)=>springSurface(spring,index,groundHeight,material)),springStones(groundHeight),springPlants(groundHeight),fish.root);
  function footfall(x: number, z: number, at: number) {
    const spring = CANOPY_SPRINGS.find(p=>springDistance(x,z,p)<1);
    if (!spring) return false;
    const depth = spring.level-groundHeight(x,z);
    if (depth<=.027) return false;
    ripples[rippleIndex].set(x,z,at,THREE.MathUtils.smoothstep(depth,.025,.14));
    rippleIndex = (rippleIndex+1)%RIPPLE_COUNT;
    return true;
  }
  return {root,footfall,update:fish.update};
}
