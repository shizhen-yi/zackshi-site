import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {TerrainSampler} from './architectural-layout';
import {catchReturnWave,type ReturnWave} from './return-broadcast';
import {LIVING_SIGNAL_VERTEX,type LivingSignal} from './living-signal';

type Fern = {x: number; z: number; scale: number; heading: number; phase: number};

// Stock the far and side banks, leaving the walkable side of each spring open.
const colonies: readonly (readonly Fern[])[] = [
  [
    {x:10.94,z:13.2,scale:1.02,heading:2.39,phase:.7},
    {x:10.78,z:17.88,scale:1.49,heading:2.81,phase:1.8},
    {x:9.92,z:19.32,scale:.82,heading:2.58,phase:4.0},
    {x:8.9,z:18.66,scale:1.08,heading:1.7,phase:.6},
    {x:9.0,z:10.92,scale:.96,heading:2.59,phase:4.3},
    {x:6.25,z:11.0,scale:1.12,heading:1.94,phase:3.5},
    {x:5.27,z:18.01,scale:.79,heading:2.55,phase:2.5},
  ],
  [
    {x:-11.65,z:-2.7,scale:1.22,heading:.11,phase:1.45},
    {x:-10.48,z:-4.72,scale:1.39,heading:.61,phase:4.0},
    {x:-6.27,z:-5.0,scale:1.04,heading:.94,phase:3.5},
    {x:-9.38,z:.96,scale:.79,heading:.11,phase:2.71},
  ],
  [
    {x:-18.3,z:-28.8,scale:1.44,heading:.54,phase:2.1},
    {x:-16.2,z:-29.31,scale:1.10,heading:.96,phase:4.3},
    {x:-11.43,z:-27.32,scale:1.29,heading:1.65,phase:1.6},
    {x:-10.75,z:-24.09,scale:.92,heading:1.31,phase:4.6},
  ],
  [
    {x:-8.42,z:15.64,scale:.84,heading:.62,phase:4.7},
    {x:-7.79,z:14.65,scale:.57,heading:.72,phase:1.2},
    {x:-6.63,z:13.97,scale:.83,heading:.91,phase:3.8},
    {x:-7.32,z:20.54,scale:.74,heading:5.59,phase:2.7},
    {x:-6.44,z:21.13,scale:.62,heading:5.39,phase:.9},
  ],
  [
    {x:-9.5,z:-31.4,scale:1.27,heading:.72,phase:2.6},
    {x:-8.25,z:-30.64,scale:.84,heading:1.26,phase:1.0},
    {x:-11.12,z:-32.81,scale:1.18,heading:.87,phase:4.8},
    {x:-9.86,z:-35.93,scale:.91,heading:1.54,phase:2.7},
  ],
  [
    {x:3.04,z:-35.1,scale:1.02,heading:1.54,phase:3.6},
    {x:6.56,z:-34.48,scale:.82,heading:3.11,phase:1.6},
    {x:12.06,z:-35.12,scale:1.25,heading:2.42,phase:5.7},
    {x:12.89,z:-37.24,scale:1.03,heading:2.89,phase:1.3},
  ],
];

const segments = 28;
const rings = 9;
const stemColor = new THREE.Color('#657056');
const baseColor = new THREE.Color('#3f7059');
const jadeColor = new THREE.Color('#57816a');
const limeColor = new THREE.Color('#849866');
const rimColor = new THREE.Color('#b39b70');

function stalk(root: THREE.Vector3, top: THREE.Vector3, scale: number) {
  const elbow = root.clone().lerp(top,.54);
  elbow.y -= .19*scale;
  const path = new THREE.CatmullRomCurve3([root,elbow,top]);
  const geometry = new THREE.TubeGeometry(path,10,.028*scale,6,false);
  const colors = new Float32Array(geometry.getAttribute('position').count*3);
  for(let i=0;i<colors.length;i+=3)stemColor.toArray(colors,i);
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  return geometry;
}

function frond(fern: Fern, origin: THREE.Vector3, heading: number, size: number, phase: number) {
  const positions: number[] = [], uv: number[] = [], colors: number[] = [];
  const baseXZ: number[] = [], indices: number[] = [];
  const tint = new THREE.Color();
  const thickness: number[] = [];
  const fullBlade=fern.z>10;
  const sin = Math.sin(heading), cos = Math.cos(heading);
  for(let row=0;row<=rings;row++){
    const t=row/rings;
    for(let column=0;column<=segments;column++){
      const u=column/segments, across=2*u-1;
      const angle=across*(1.14+.08*Math.cos(phase)) + .12*t*t*Math.sin(phase);
      const rib=Math.cos(across*37.7+.3*Math.sin(phase));
      const rim=1+.035*rib+.075*Math.sin(across*4.0+phase)-.16*across*across;
      const fold=(1-across*across)*(.08+.065*rib)+across*across*.12*Math.sin(5*t+phase);
      const reach=(.035+.965*t)*THREE.MathUtils.lerp(1,rim,t*t);
      const lateral=Math.sin(angle)*reach*size*.78;
      const height=Math.cos(angle)*reach*size;
      const depth=(.34*t*t + fold*t + .21*across*across*t)*size;
      if(fullBlade)thickness.push(size*.082*THREE.MathUtils.smoothstep(t,0,.24)*(1-t**5)*(1-across*across)*(.73+.27*rib));
      positions.push(origin.x+lateral*sin+depth*cos,origin.y+height,origin.z-lateral*cos+depth*sin);
      uv.push(u,t);
      baseXZ.push(fern.x,fern.z);
      tint.copy(baseColor).lerp(phase%2>1?limeColor:jadeColor,.34+.39*t+.16*rib)
        .lerp(rimColor,.50*THREE.MathUtils.smoothstep(t,.76,1)*( .59+.41*rib ));
      tint.toArray(colors,colors.length);
      if(row&&column){
        const a=(row-1)*(segments+1)+column-1, b=a+segments+1;
        indices.push(a,b,a+1,a+1,b,b+1);
      }
    }
  }
  if(fullBlade){
    const topCount=positions.length/3;
    const topFaces=indices.length;
    // The underside meets the upper surface around the fan, away from the
    // veins where the tissue is thickest. Keep separate normals at the rim.
    for(let i=0;i<topCount;i++){
      positions.push(positions[i*3]-thickness[i]*cos,positions[i*3+1],positions[i*3+2]-thickness[i]*sin);
      uv.push(uv[i*2],uv[i*2+1]);
      baseXZ.push(fern.x,fern.z);
      tint.fromArray(colors,i*3).multiplyScalar(.88).toArray(colors,colors.length);
    }
    for(let i=0;i<topFaces;i+=3)indices.push(indices[i]+topCount,indices[i+2]+topCount,indices[i+1]+topCount);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('fernRoot',new THREE.Float32BufferAttribute(baseXZ,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export type PreparedFernColony<Geometry = THREE.BufferGeometry> = {fronds: Geometry; branches: Geometry};

function prepareFernColony(colony: readonly Fern[], height: TerrainSampler): PreparedFernColony {
  const blades: THREE.BufferGeometry[] = [], stems: THREE.BufferGeometry[] = [];
  for(const fern of colony){
    const {x,z,scale,heading,phase}=fern;
    const origin = new THREE.Vector3(x,height(x,z)-.10,z);
    for(let i=0;i<4;i++){
      const spread=i-1.5;
      const size=scale*(.8 + .21*Math.sin(phase+i*1.42));
      const azimuth=heading+spread*.53;
      const lift=scale*(.63+.30*Math.sin(i*1.49+phase));
      const reach=scale*(.17+.31*(Math.abs(spread)/1.5));
      const branch=origin.clone().add(new THREE.Vector3(Math.cos(azimuth)*reach,lift,Math.sin(azimuth)*reach));
      blades.push(frond(fern,branch,azimuth,size,phase+i*.8));
      stems.push(stalk(origin,branch,scale));
    }
  }
  const fronds=mergeGeometries(blades), branches=mergeGeometries(stems);
  blades.forEach(geometry=>geometry.dispose());
  stems.forEach(geometry=>geometry.dispose());
  // Include shader sway and the visitor reaction in the frustum bounds.
  fronds.computeBoundingSphere();
  fronds.boundingSphere!.radius+=.42;
  return {fronds,branches};
}

export function prepareGlassFanFerns(height: TerrainSampler) {
  return colonies.map(colony=>prepareFernColony(colony,height));
}

export function buildGlassFanFerns(
  height: TerrainSampler,
  clock: {value:number},
  visitor: {value:THREE.Vector2},
  bark: THREE.Material,
  returnWave?: ReturnWave,
  livingSignal?: LivingSignal,
  prepared?: readonly PreparedFernColony[],
) {
  const root = new THREE.Group();
  root.name = 'GlassFanFerns';
  const surface = new THREE.MeshStandardMaterial({
    vertexColors:true, side:THREE.DoubleSide, roughness:.46, envMapIntensity:.38,
  });
  surface.userData.rainforestArrival='canopy';
  const fernLights=THREE.ShaderChunk.lights_fragment_begin.replace(
    /(getDirectionalLightInfo\( directionalLight, directLight \);[\s\S]*?)(RE_Direct\()/,
    `$1
    {
      float backlight=1.-smoothstep(-.85,.21,dot(geometryNormal,directLight.direction));
      vec3 transmitted=diffuseColor.rgb*vec3(1.35,1.12,.63);
      reflectedLight.directDiffuse+=BRDF_Lambert(transmitted)*directLight.color*backlight*fernTransmission;
    }
    $2`,
  );
  surface.onBeforeCompile = shader => {
    shader.uniforms.uFernTime=clock;
    shader.uniforms.uFernVisitor=visitor;
    if(livingSignal)Object.assign(shader.uniforms,livingSignal.uniforms);
    shader.vertexShader=shader.vertexShader.replace('#include <common>', `#include <common>
      attribute vec2 fernRoot;
      uniform float uFernTime;
      uniform vec2 uFernVisitor;
      varying vec2 vFern;
      ${livingSignal?`varying vec2 vLivingFern; ${LIVING_SIGNAL_VERTEX}`:''}
    `).replace('#include <uv_vertex>', '#include <uv_vertex>\nvFern=uv;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vec2 away=fernRoot-uFernVisitor;
        float distanceToVisitor=length(away);
        float bend=(1.-smoothstep(.6,2.75,distanceToVisitor))*.29;
        float tip=uv.y*uv.y;
        transformed.xz += (away/max(.25,distanceToVisitor))*bend*tip;
        transformed.x += sin(uFernTime*1.27+fernRoot.x*.52+fernRoot.y*.51+uv.x*4.)*.075*tip;
        transformed.y -= bend*.29*tip;
        ${livingSignal?'vLivingFern=livingSignalAt(fernRoot,.035+uv.y*.19);':''}
      `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vFern;
      ${livingSignal?'varying vec2 vLivingFern;':''}
    `)
      .replace('#include <color_fragment>',`#include <color_fragment>
        float ribPhase=fract((vFern.x*12.+.033*sin(vFern.y*10.)));
        float rib=(1.-smoothstep(.036,.125,min(ribPhase,1.-ribPhase)))*smoothstep(.14,.58,vFern.y);
        float bands=1.-smoothstep(.08,.34,fwidth(vFern.x)*12.);
        float rim=smoothstep(.78,1.,vFern.y);
        float fanEdge=smoothstep(.65,1.,abs(vFern.x*2.-1.))*vFern.y;
        float thinTissue=max(rim,fanEdge);
        float grain=.5+.5*sin(vFern.x*47.+3.*sin(vFern.y*17.))*sin(vFern.y*29.+vFern.x*28.);
        float fernTransmission=(.14+.62*thinTissue)*(1.-.65*rib*bands);
        diffuseColor.rgb*=.84+.19*grain+.26*rib*bands;
        diffuseColor.rgb*=vec3(1.+.16*thinTissue,1.+.11*thinTissue,1.-.10*thinTissue);
      `).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=mix(.45,.63,grain)+.08*rib*bands;
      `).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        totalEmissiveRadiance+=diffuseColor.rgb*(.035+.065*thinTissue+.035*rib*bands);
        ${livingSignal?`
          float veins=.14+.74*rib*bands+.36*rim;
          totalEmissiveRadiance+=vec3(.16,1.40,1.01)*vLivingFern.x*veins
            +vec3(.10,.48,.31)*vLivingFern.y*(.11+.39*rib*bands);
        `:''}
      `).replace('#include <lights_fragment_begin>',fernLights);
  };
  surface.customProgramCacheKey = () => livingSignal?'glass-fan-fern-tissue-signal':'glass-fan-fern-tissue';
  if(returnWave)catchReturnWave(surface,returnWave,.66);
  const stages=colonies.map((colony,index)=>()=>{
    const {fronds,branches} = prepared?.[index] ?? prepareFernColony(colony,height);
    const leafMesh=new THREE.Mesh(fronds,surface), stemMesh=new THREE.Mesh(branches,bark);
    leafMesh.name=`GlassFanFronds ${index+1}`;
    stemMesh.name=`GlassFanStems ${index+1}`;
    leafMesh.receiveShadow=stemMesh.receiveShadow=true;
    root.add(leafMesh,stemMesh);
  });
  return {root,stages};
}
