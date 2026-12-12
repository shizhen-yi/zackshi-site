import * as THREE from 'three';
import {terrainHeight} from './terrain';

export const TRAIL_ROUTES = [
 [[0,20],[4,8],[0,-4],[-15,-12],[-24,-17]],
 [[0,-4],[12,-13],[22,-24]],
 [[0,-4],[8,7],[24,15]],
 // A short intake connector makes the fork at (4,8) physically lead into
 // the VirtualPad approach instead of leaving the player on bare ground.
 [[4,8],[6,7.75],[8,7]],
 // Short processional spurs make the two side gates part of the walking
 // network. Every vegetation/rock keepout samples these same curves.
 [[4,8],[-2,10],[-7.2,9.7],[-8,4]],
 [[12,-13],[12,-24],[11.86,-27.41],[8,-32],[1,-31.7],[-4,-32]],
] as const;

export function trailCurve(points:readonly (readonly [number,number])[]) {
 return new THREE.CatmullRomCurve3(points.map(([x,z])=>new THREE.Vector3(x,0,z)));
}

export type TrailMountPose = {position:THREE.Vector3;quaternion:THREE.Quaternion;scale:THREE.Vector3};

const SLAB_DEPTH=.065, BEVEL_DEPTH=.012;
const SLAB_TOP=SLAB_DEPTH+BEVEL_DEPTH;
const SLAB_OUTLINE = [
  [-.51,-.27],[-.34,-.49],[-.02,-.43],[.16,-.50],[.49,-.26],
  [.39,.02],[.52,.31],[.17,.47],[-.15,.42],[-.47,.18],
] as const;

type Footprint = {x:number; z:number; halfX:number; halfZ:number; xx:number; xz:number; zx:number; zz:number};

/** Sample the authored slab placements just when a foot strikes the ground. */
export function createPavingSurface() {
  const footprints: Footprint[] = [];
  return {
    add(matrix: THREE.Matrix4) {
      const m = matrix.elements;
      const inverse = 1 / (m[0] * m[10] - m[8] * m[2]);
      footprints.push({
        x: m[12] + m[4] * SLAB_TOP, z: m[14] + m[6] * SLAB_TOP,
        halfX: .55 * (Math.abs(m[0]) + Math.abs(m[8])),
        halfZ: .55 * (Math.abs(m[2]) + Math.abs(m[10])),
        xx: m[10] * inverse, xz: -m[8] * inverse,
        zx: -m[2] * inverse, zz: m[0] * inverse,
      });
    },
    stoneAt(x: number, z: number) {
      return footprints.some(slab => {
        const dx = x - slab.x, dz = z - slab.z;
        if (Math.abs(dx) > slab.halfX || Math.abs(dz) > slab.halfZ) return false;
        const localX = dx * slab.xx + dz * slab.xz;
        // The slab rotates its extruded XY polygon onto the XZ plane.
        const localY = -(dx * slab.zx + dz * slab.zz);
        let inside = false;
        let [px, py] = SLAB_OUTLINE[SLAB_OUTLINE.length - 1];
        for (const [ex, ey] of SLAB_OUTLINE) {
          if ((ey > localY) !== (py > localY) && localX < ex + (px - ex) * (localY - ey) / (py - ey)) inside = !inside;
          px = ex;
          py = ey;
        }
        return inside;
      });
    },
  };
}

/** Broken mineral paving follows the authored routes, with eroded gravel edges. */
export function buildStoneTrail(parent:THREE.Group,points:THREE.Vector3[],width=2.2,lightSlabs?:(material:THREE.Material)=>void,registerSlab?:(matrix:THREE.Matrix4)=>void):TrailMountPose[] {
 const curve=new THREE.CatmullRomCurve3(points),length=curve.getLength();
 const steps=Math.ceil(length*2),positions:number[]=[],uv:number[]=[],coords:number[]=[],colors:number[]=[];
 const slate=new THREE.Color('#7f8b87'),limestone=new THREE.Color('#aab2a9');
 for(let i=0;i<steps;i++){
  for(let across=0;across<4;across++){
   for(const [station,edge] of [[i,across],[i,across+1],[i+1,across+1],[i,across],[i+1,across+1],[i+1,across]]){
    const t=station/steps,p=curve.getPointAt(t),tangent=curve.getTangentAt(t),side=edge/2-1;
    const jitter=1+.1*Math.sin(t*length*1.7)+.06*Math.cos(t*length*3.1);
    const x=p.x-tangent.z*side*width*.5*jitter,z=p.z+tangent.x*side*width*.5*jitter;
    positions.push(x,terrainHeight(x,z)+.024,z);uv.push(x,z);coords.push(side,t*length);
    const tone=limestone.clone().lerp(slate,.28+Math.abs(side)*.38+.12*Math.sin(x*3.4+z*2.1));
    colors.push(tone.r,tone.g,tone.b);
   }
  }
 }
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
 geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
 geometry.setAttribute('pathCoord',new THREE.Float32BufferAttribute(coords,2));
 geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geometry.computeVertexNormals();
 const textures=parent.userData.extraTextures as THREE.Texture[];
 const maps=['stoneMap','stoneNormal','stoneArm'].map(key=>{
  const texture=(parent.userData[key] as THREE.Texture).clone();texture.repeat.set(.7,.7);textures.push(texture);return texture;
 });
 const material=new THREE.MeshStandardMaterial({vertexColors:true,map:maps[0],normalMap:maps[1],roughnessMap:maps[2],roughness:1,metalness:0,normalScale:new THREE.Vector2(.45,.45)});
 material.onBeforeCompile=shader=>{
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute vec2 pathCoord; varying vec2 vPathCoord; varying vec3 vTrailWorld;').replace('#include <begin_vertex>','#include <begin_vertex>\nvPathCoord = pathCoord;\nvTrailWorld = (modelMatrix * vec4(transformed, 1.)).xyz;');
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 vPathCoord; varying vec3 vTrailWorld;').replace('#include <alphatest_fragment>',`// Low-frequency world-space weathering keeps the edge coherent while
   // signed x prevents mirrored chips on both sides of the route.
   float edge=abs(vPathCoord.x);
   float grainA=sin(vTrailWorld.x*.62 + sin(vTrailWorld.z*.21)*1.7);
   float grainB=sin(vTrailWorld.z*.37 + sin(vTrailWorld.x*.16)*2.3);
   float edgeNoise=.5 + grainA*.25 + grainB*.25;
   float chipBoundary=mix(.74,.98,edgeNoise);
   float chipCoverage=1.-smoothstep(chipBoundary-.16,chipBoundary+.04,edge);
   diffuseColor.a*=chipCoverage;
   #include <alphatest_fragment>
  `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=max(roughnessFactor,.92);');
 };
 material.alphaTest=.35;
 material.customProgramCacheKey=()=> 'weathered-trail-v1';
 const gravel=new THREE.Mesh(geometry,material);gravel.receiveShadow=true;parent.add(gravel);

 // One shared fractured master keeps this route at one slab draw call. The
 // per-instance aVariant deformation below creates four chipped silhouettes
 // without duplicating geometry or adding draw calls.
 const outline=new THREE.Shape(SLAB_OUTLINE.map(([x,y])=>new THREE.Vector2(x,y)));
 outline.closePath();
 const slabGeometry=new THREE.ExtrudeGeometry(outline,{depth:SLAB_DEPTH,bevelEnabled:true,bevelSegments:1,steps:1,bevelSize:.024,bevelThickness:BEVEL_DEPTH});
 slabGeometry.rotateX(-Math.PI/2);
 const slabMaterial=new THREE.MeshStandardMaterial({color:'#d8dcd1',map:maps[0],normalMap:maps[1],roughnessMap:maps[2],normalScale:new THREE.Vector2(.42,.42),roughness:1,metalness:0,envMapIntensity:.4});
 slabMaterial.onBeforeCompile=shader=>{
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute float aVariant; attribute float aWeather; attribute float aRoughness; varying float vSlabWeather; varying float vSlabRoughness;').replace('#include <begin_vertex>',`#include <begin_vertex>
   vSlabWeather=aWeather; vSlabRoughness=aRoughness;
   float chipWave=sin(aVariant*2.17+transformed.x*8.5+transformed.z*5.7);
   transformed.x+=chipWave*.018*(1.-smoothstep(.01,.12,abs(transformed.y)));
   transformed.z+=cos(aVariant*1.63+transformed.x*6.2)*.014*(1.-smoothstep(.01,.12,abs(transformed.y)));`);
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying float vSlabWeather; varying float vSlabRoughness;').replace('#include <map_fragment>',`#include <map_fragment>
   // The same worn set contains blue-grey seams and pale exposed faces.
   // Retain the scan's grain and let the mineral tone vary from slab to slab.
   vec3 slabMineral=mix(vec3(.92,1.015,1.10),vec3(1.29,1.17,1.04),vSlabWeather);
   diffuseColor.rgb*=slabMineral;
  `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=max(.84,min(1.,roughnessFactor+(vSlabRoughness-.5)*.16));');
 };
 slabMaterial.customProgramCacheKey=()=> 'dry-fractured-stone-v4-face-light';
 lightSlabs?.(slabMaterial);
 // A worn three-stone course gives the eye a continuous route. Breaks stay
 // at the shoulders, while the final approach tightens into a forecourt.
 const rows=Math.floor(length/.94),count=rows*3;
 const variant=new Float32Array(count);
 const weather=new Float32Array(count),roughness=new Float32Array(count);
 const variantAttribute=new THREE.InstancedBufferAttribute(variant,1);
 slabGeometry.setAttribute('aVariant',variantAttribute);slabGeometry.setAttribute('aWeather',new THREE.InstancedBufferAttribute(weather,1));slabGeometry.setAttribute('aRoughness',new THREE.InstancedBufferAttribute(roughness,1));
 const slabs=new THREE.InstancedMesh(slabGeometry,slabMaterial,count),dummy=new THREE.Object3D();
 const tint=new THREE.Color(),mounts:TrailMountPose[]=[];let used=0;
 let seed=Math.round((points[points.length-1].x+80)*9817);const random=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
 const derivedWeather=(index:number)=>{let value=(Math.imul(index+1,374761393)^Math.round(length*8191))>>>0;value=Math.imul(value^(value>>>13),1274126177)>>>0;return value/4294967296;};
 for(let i=0;i<count;i++){
  const row=Math.floor(i/3),column=i%3;
  const approach=THREE.MathUtils.smoothstep(row/rows,.72,.97);
  if(random()<(column===1?.12:.30)*(1-approach*.72))continue;
  const t=Math.min(.999,Math.max(0,(row+.5+(random()-.5)*.24)/rows)),p=curve.getPointAt(t),tangent=curve.getTangentAt(t);
  const lateral=(column-1)*width*.29+(random()-.5)*.12;
  const x=p.x-tangent.z*lateral,z=p.z+tangent.x*lateral;
  const slopeX=(terrainHeight(x+.2,z)-terrainHeight(x-.2,z))/.4,slopeZ=(terrainHeight(x,z+.2)-terrainHeight(x,z-.2))/.4;
  const embed=.018+random()*.035;
  dummy.position.set(x,terrainHeight(x,z)+.008-embed,z);
  dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(-slopeX,1,-slopeZ).normalize());
  dummy.rotateY(Math.atan2(tangent.x,tangent.z)+(random()-.5)*.32);
  dummy.scale.set(width*(.25+random()*.09),.62+random()*.45,.72+random()*.30);
  const marked=column===1&&row%3===0;
  // Keep the full relief above the gravel by thickening the marked stone
  // from its buried base. The bevel and the mark share the same tilted plane.
  if(marked)dummy.scale.y=Math.max(dummy.scale.y,(embed+.056)*Math.hypot(1,slopeX,slopeZ)/SLAB_TOP);
  dummy.updateMatrix();slabs.setMatrixAt(used,dummy.matrix);
  registerSlab?.(dummy.matrix);
  if(marked){
   const position=new THREE.Vector3(0,SLAB_TOP,0).applyMatrix4(dummy.matrix);
   mounts.push({position,quaternion:dummy.quaternion.clone(),scale:dummy.scale.clone()});
  }
  variant[used]=Math.floor(random()*4);
  // Consume the authored tint draws in the original order so the added
  // attributes cannot shift any later slab position or rotation.
  const tintHue=random(),tintSaturation=random(),tintLightness=random();
  weather[used]=derivedWeather(used);roughness[used]=.28+derivedWeather(used+count)*.66;
  tint.setHSL(.11+tintHue*.035,.045+tintSaturation*.055,.60+weather[used]*.15+tintLightness*.05);slabs.setColorAt(used,tint);used++;
 }
 slabs.count=used;slabs.castShadow=true;slabs.receiveShadow=true;parent.add(slabs);
 variantAttribute.needsUpdate=true;
 return mounts;
}
