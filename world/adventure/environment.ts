import {arrivalTerrainIndex} from './arrival-terrain-index';
import {runDetailStages} from './detail-stages';
import {createTrailNeighborhood} from './trail-neighborhood';
import type {GroundMasks} from './ground-masks';
import {landscapeFormation, SURFACE_LIGHT_CHANNELS, type FormationTargets} from './formation';
export {sampleFormationTargets, type FormationSurface} from './formation';
import type {PreparedLandscape} from './landscape-buffers';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {applyAlpineGround} from './alpine-ground';
import {applyArchitecturalStone, dressedPillarGeometry} from './architectural-stone';
import {createDeferredShrineStoneRelief, type ShrineStoneRelief} from './shrine-stone-relief';
import {buildFieldDressing, prepareGrass} from './field-dressing';
import {buildUnderstory} from './understory';
import {buildAlienBiome} from './alien-biome';
import {loadRainforestSurfaces,weatherForestRock,type RainforestSurfaces} from './rainforest-materials';
import {canopyArrivalLight,canopyWorldPosition,springArrivalLight,skyRockArrivalLight,skyWaterArrivalLight} from './rainforest-arrival-light';
import {SKYGARDEN_DAWN} from './sky-garden-dawn';
import {buildArchDetails} from './arch-details';
import {addArchitecturalGrounding} from './architectural-grounding';
import {ARCH_GROUP_SCALE, ARCH_INLAY, ARCH_PLACEMENTS, architecturalBaseY, architecturalFootPositions, architecturalPillarColliders, architecturalFoundationColliders} from './architectural-layout';
import {makeDistantMountains, MOUNTAIN_GRID} from './distant-mountains';
import {mountainSampler} from './mountain-water';
import {createTerrainDrawRange} from './terrain-draw-range';
import {createTerrainTileDraw} from './terrain-draw-tiles';
import {buildSkyGardenSurfaces} from './sky-gardens';
import {buildRockEscarpments} from './rock-escarpments';
import {createTrailWayfinder, WAYFINDER_POSITION} from './trail-wayfinder';
import {createTrailGuidance, TRAIL_GUIDE_DISTANCE_ATTRIBUTE, TRAIL_REPLY_DISTANCE_ATTRIBUTE, type TrailReplyDestination} from './trail-guidance';
import {createTrailInlays, TRAIL_SELECTED_ATTRIBUTE} from './trail-inlays';
import {SONAR_MAX_PULSES} from './sonar-pulses';
import {createLivingSignal} from './living-signal';
import {buildStoneTrail,createPavingSurface,TRAIL_ROUTES,trailCurve} from './stone-trails';
import {prepareBasinRocks, type BasinRockGeometry} from './basin-rock-geometry';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {prepareLegacyLandmarks} from './legacy-landmarks';
import {buildLandmarkForecourts} from './landmark-forecourts';
import {createSurveyLight} from './survey-light';
import { PLACES, terrainHeight, type Point } from './terrain';
import {createBasinHeightSampler} from './basin-height';
import textureManifest from '../../public/textures/bootstrap/manifest.json';
import type {CompressedWorldTextures} from './compressed-world-textures';
import {createProgressiveTextures,type LoadBootstrapTexture,type RegisterTexture,type TextureStreamingSnapshot} from './progressive-textures';
import {buildBasinGeometry} from './basin-geometry';
import {VALLEY_SUN_DIRECTION_GLSL} from './prologue-sky';
import {createReturnBeacon} from './return-beacon';
import {catchReturnWave,createReturnBroadcast} from './return-broadcast';
import type {BeaconStory} from './beacon-story';
import type {TextureAlphaPacker, TextureAlphaProgress} from './pack-texture-alpha';

type EnvironmentTextureSnapshot = TextureStreamingSnapshot & {startupDegraded:boolean;fullQualityReady:boolean};
import type {GrazerObstacle} from "./canopy-grazer";

type EnvironmentOptions = {wildlifeObstacles?:readonly GrazerObstacle[];pulseData?:THREE.Vector4[];progressiveTextures?:boolean;preferBitmap?:boolean;compressedTextures?:CompressedWorldTextures;prepared?:PreparedLandscape;skipUnusedMetalLighting?:boolean;onTextureStreaming?:(snapshot:EnvironmentTextureSnapshot)=>void};

type Environment = {
  prepareView(camera: THREE.Camera, adaptDetail: boolean, arrivalRasterHeight?: number): void;
  drawVisibleTerrain(camera: THREE.Camera, draw: () => void, view: 'explore'|'arrival'|'tiled-arrival'): void;
  update(time: number, dt: number, found: Set<string>, cameraPosition?: THREE.Vector3, playerPosition?: THREE.Vector3, returnLit?:boolean, temporalViewportHeight?:number): TrailReplyDestination | undefined;
  sendTrailReply(target: TrailReplyDestination, from?: Point): void;
  clearTrailReply(): void;
  pulseBeaconWitness(id: BeaconStory['id']): THREE.Vector3 | undefined;
  sendReturnSignal(): void;
  clearReturnSignal(): void;
  prepareGroundChannels(renderer:THREE.WebGLRenderer, packer:TextureAlphaPacker): TextureAlphaProgress;
  formationTargets(count: number): FormationTargets;
  surfaceHeight(x:number,z:number):number;
  mountainHeight(x:number,z:number):number;
  stoneUnderfoot(x:number,z:number):boolean;
  waterFootfall(foot: THREE.Vector3, time: number): 'spring' | 'river' | undefined;
  basinGeometry:THREE.PlaneGeometry;
  dispose(): void;
  ready: Promise<void>;
  loadShrineRelief(): void;
  startFullQuality(): Promise<TextureStreamingSnapshot>;
  degraded(): boolean;
  setReveal(amount:number, travel?:number): void;
  registerExplorerMaterial(material:THREE.Material): void;
  setCameraSightline(depth: number, mode: 'inspect' | 'travel'): void;
  setExplorerSightline(camera?: THREE.Camera, explorer?: THREE.Vector3, amount?: number): void;
  setSurveyLight(point:THREE.Vector3|undefined,amount:number,focus?:string):void;
  surveySurfaces():THREE.Mesh[];
  colliders: Array<{ x: number; z: number; r: number; height:number }>;
};

const SILVER = new THREE.Color('#b9c2c4');
const GOLD = new THREE.Color('#c6a46a');

// The directional PCF disk has five fixed points. Rotate that disk once per
// pixel instead of evaluating a separate sine and cosine for every tap.
// Keep Three's radius, per-pixel angle, depth comparisons, and fallbacks.
function rotateDirectionalShadowDisk(source: string) {
  const screenAngle = 'float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;';
  const sample = /vogelDiskSample\( ([0-4]), 5, phi \) \* radius/g;
  const taps = [...source.matchAll(sample)];
  // Leave an unfamiliar shader intact when updating Three.
  if (!source.includes(screenAngle) || taps.length !== 5 || taps.some((tap, index) => Number(tap[1]) !== index)) return source;
  return source.replace(screenAngle, `
    float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
    float diskCos = cos(phi) * radius;
    float diskSin = sin(phi) * radius;
    mat2 rotateShadowDisk = mat2(diskCos, diskSin, -diskSin, diskCos);
  `).replace(sample, (_match, tap) => {
    const index = Number(tap);
    const distance = Math.sqrt((index + .5) / 5);
    const angle = index * 2.399963229728653;
    return `(rotateShadowDisk * vec2(${(distance * Math.cos(angle)).toFixed(9)},${(distance * Math.sin(angle)).toFixed(9)}))`;
  });
}
const DIRECTIONAL_SHADOW_FRAGMENT = rotateDirectionalShadowDisk(THREE.ShaderChunk.shadowmap_pars_fragment);
const METALLIC_SCATTER = /^([ \t]*)(computeMultiscattering(?:Iridescence)?\( geometryNormal, geometryViewDir, material\.diffuseColor,[^\n]+\);)$/gm;
const PHYSICAL_LIGHTS = THREE.ShaderChunk.lights_physical_pars_fragment;
const DIELECTRIC_LIGHTS = [...PHYSICAL_LIGHTS.matchAll(METALLIC_SCATTER)].length === 2
  ? 'uniform bool uSkipUnusedMetalLighting;\n'+PHYSICAL_LIGHTS.replace(METALLIC_SCATTER,
      '$1if ( !uSkipUnusedMetalLighting || material.metalness != 0.0 ) {\n$1\t$2\n$1}')
  : PHYSICAL_LIGHTS;

function rng(seed: number) {
  let n = seed >>> 0;
  return () => ((n = Math.imul(1664525, n) + 1013904223) >>> 0) / 4294967296;
}

function ground(x: number, z: number, lift = 0.03) {
  return terrainHeight(x, z) + lift;
}

function mat(color: THREE.ColorRepresentation, roughness = 0.78, metalness = 0.12) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

/** Dry stone keeps broad, soft highlights even in the scanned ARM's smooth patches. */
function dryStone(material: THREE.MeshStandardMaterial, minimum = .78) {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>\nroughnessFactor = max(roughnessFactor, ${minimum.toFixed(2)});`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // Rainforest weathering: moss settles on the upward faces of every
        // stone, and the sheltered undersides stay dark and damp.
        vec3 stoneUp=normalize((vec4(normal,0.)*viewMatrix).xyz);
        vec3 stoneWorld=cameraPosition-transpose(mat3(viewMatrix))*vViewPosition;
        float stonePatch=.5+.5*sin(stoneWorld.x*2.3+sin(stoneWorld.z*1.7)*1.4)*cos(stoneWorld.z*2.9+stoneWorld.y*1.3);
        // Let the underlying mineral grain take over before the small
        // repeating tufts become a grid across the entire mountainside.
        float stoneMoss=smoothstep(.42,.88,stoneUp.y)*smoothstep(.30,.74,stonePatch)*.40;
        stoneMoss*=1.-smoothstep(18.,49.,vViewPosition.z);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.082,.132,.060),stoneMoss);
        diffuseColor.rgb*=1.-.15*smoothstep(.25,.85,-stoneUp.y);`);
  };
  material.customProgramCacheKey = () => `dry-stone-${minimum}-moss`;
  return material;
}

/** Bake a loaded scan's node transform, center its footprint, and put its
 * lowest vertex on y=0 before it is reused by an InstancedMesh. */
export function normalizeScannedRockGeometry(source: THREE.BufferGeometry, nodeMatrix = new THREE.Matrix4()) {
  const geometry = source.clone();
  geometry.applyMatrix4(nodeMatrix);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const horizontal = Math.max(size.x, size.z, .001);
  geometry.translate(-center.x, -bounds.min.y, -center.z);
  geometry.scale(2 / horizontal, 2 / horizontal, 2 / horizontal);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function disposeObject(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    geometries.add(mesh.geometry);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(material);
    }
  });
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
}

function makeTerrain(parent: THREE.Group, textures: THREE.Texture[], loadTexture: LoadBootstrapTexture, patches:readonly {x:number;z:number;radius:number}[],forest:RainforestSurfaces,clock:{value:number},registerTexture:RegisterTexture,preparedGeometry?:THREE.PlaneGeometry,preparedMasks?:GroundMasks) {
  const geometry = preparedGeometry ?? buildBasinGeometry();
  const albedo = loadTexture('/textures/rock-01/rock_01_diff_2k.jpg');
  const normal = loadTexture('/textures/rock-01/rock_01_nor_gl_2k.jpg');
  const arm = loadTexture('/textures/rock-01/rock_01_arm_2k.jpg');
  registerTexture(albedo,'/textures/rock-01/rock_01_diff_2k.jpg');
  registerTexture(normal,'/textures/rock-01/rock_01_nor_gl_2k.jpg');
  registerTexture(arm,'/textures/rock-01/rock_01_arm_2k.jpg');
  for (const texture of [albedo, normal, arm]) { texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(56, 56); texture.anisotropy=8; textures.push(texture); }
  albedo.colorSpace = THREE.SRGBColorSpace; parent.userData.stoneMap=albedo;parent.userData.stoneNormal=normal;parent.userData.stoneArm=arm;
  normal.colorSpace = THREE.NoColorSpace;
  arm.colorSpace = THREE.NoColorSpace;
  // The basin covers most of the screen at grazing angles. Keep its color
  // sampler sharp, while avoiding long filter taps on micro-normal detail.
  // Other stone meshes still share the original normal sampler.
  const basinNormal = normal.clone();
  basinNormal.anisotropy = 2;
  textures.push(basinNormal);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, map: albedo, normalMap: basinNormal, roughnessMap: arm, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(.82, .82) });
  dryStone(material,.84);
  const prepareGroundChannels=applyAlpineGround(material,patches,loadTexture,textures,forest,clock,registerTexture,preparedMasks);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'BasinSurface';
  mesh.receiveShadow = true;
  parent.add(mesh);
  return {surfaceHeight:createBasinHeightSampler(geometry),basinGeometry:geometry,prepareGroundChannels,mesh};
}

function makeRocks(parent: THREE.Group, textures: THREE.Texture[], manager:THREE.LoadingManager, forest:RainforestSurfaces, registerRevealMaterial:(material:THREE.Material)=>void,registerTexture:RegisterTexture,prepared?:BasinRockGeometry) {
 const rand=rng(0x8e31a11);
 // Six medium outcrops lead the eye through the entry valley. The remaining
 // scans anchor the horizon; small companion rocks give each shelf a foot.
 const shoulders=[[-8.7,13.4,1.9],[13,0,2.3],[-18,-6,2.2],[6.7,19.6,1.15],[29,-9,2.15],[-27,14,2.3]];
 const routePoints=TRAIL_ROUTES.flatMap(route=>trailCurve(route).getSpacedPoints(160));
 // The largest accepted scale is 6 and its route clearance is 9.1m.
 // A cell wider than that makes the existing 3×3 query conservative.
 const routeNeighborhood=createTrailNeighborhood(routePoints,10);
 const archFeet=ARCH_PLACEMENTS.flatMap(architecturalFootPositions);
 const maps=['stoneMap','stoneNormal','stoneArm'].map(key=>{
  const texture=(parent.userData[key] as THREE.Texture).clone();
  texture.repeat.set(1.8,1.8);textures.push(texture);return texture;
 });
 const material=dryStone(new THREE.MeshStandardMaterial({color:SILVER,map:maps[0],normalMap:maps[1],roughnessMap:maps[2],roughness:1,metalness:0,normalScale:new THREE.Vector2(.9,.9)}));
 weatherForestRock(material,forest);
 const geometry=prepared ?? prepareBasinRocks();
 const hero=new THREE.InstancedMesh(geometry.hero,material,16);
 const small=new THREE.InstancedMesh(geometry.companions,material,60);
 hero.name='ScannedRockOutcrops';small.name='BasinRocks';
 const dummy=new THREE.Object3D(),colliders:Array<{x:number,z:number,r:number,height:number}>=[];
 const heroAnchors:Array<{x:number;z:number;collider?:{x:number;z:number;r:number;height:number}}|undefined>=[];
 const commitRock=(index:number,x:number,z:number,scale:number)=>{
  dummy.position.set(x,ground(x,z,scale*.24),z);dummy.rotation.set(rand()*.5,rand()*6.28,rand()*.4);dummy.scale.set(scale*(1+rand()*.6),scale*.65,scale*(.6+rand()*.5));dummy.updateMatrix();
  if(index<16){dummy.rotation.set(0,Math.atan2(-x,-z),0);dummy.updateMatrix();hero.setMatrixAt(index,dummy.matrix);}else small.setMatrixAt(index-16,dummy.matrix);
  if(scale>.6){const collider={x,z,r:Math.max(dummy.scale.x,dummy.scale.z)*.78,height:ground(x,z,scale*.89)};colliders.push(collider);if(index<16)heroAnchors[index]={x,z,collider};}
 };
 const forbidden=(x:number,z:number,scale:number)=>PLACES.some(p=>Math.hypot(x-p.x,z-p.z)<p.radius+3)
  ||Math.hypot(x,z-20)<5||Math.abs(x)<5&&z<20&&z>-37
  ||archFeet.some(p=>Math.hypot(x-p.x,z-p.z)<scale*1.6+1.5)
  ||routeNeighborhood.nearestSquared(x,z)<(scale*1.3+1.3)**2;
 for(let i=0;i<76;i++){
  const authored=i<shoulders.length?shoulders[i]:undefined;
  if(authored){rand();rand();commitRock(i,authored[0],authored[1],authored[2]);continue;}
  let accepted=false;
  // Keep procedural placement bounded. Under future route/landmark edits this
  // preserves the fixed 16+60 instance layout instead of hanging loading.
  for(let attempt=0;attempt<256&&!accepted;attempt++){
   const angle=rand()*Math.PI*2,radius=i<16?38+rand()*11:8+rand()*32;
   const anchor=i>=16&&i<34?shoulders[Math.floor((i-16)/3)]:undefined;
   const offset=anchor?2.8+rand()*2:0;
   const x=anchor?anchor[0]+Math.cos(angle)*offset:Math.cos(angle)*radius;
   const z=anchor?anchor[1]+Math.sin(angle)*offset:Math.sin(angle)*radius;
   const scale=i<16?2.5+rand()*3.5:.35+rand()*1.1;
   if(forbidden(x,z,scale))continue;
   commitRock(i,x,z,scale);accepted=true;
  }
  if(!accepted){
   // Outer-ring fallbacks are outside the authored route basin and keep the
   // instance count stable even if future exclusion zones become dense.
   const angle=(i*2.3999632297)% (Math.PI*2),x=Math.cos(angle)*40,z=Math.sin(angle)*40;
   commitRock(i,x,z,i<16?3.2:.8);
  }
 }
 for(const mesh of [hero,small]){mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);}
 // The hero scan is a closed-volume Poly Haven boulder; small silhouettes
 // remain procedural so the high-detail asset is limited to 16 landmarks.
 new GLTFLoader(manager).load('/models/adventure/rock-scans/boulder_01/boulder_01_runtime.gltf',gltf=>{
  let source:THREE.Mesh|undefined;gltf.scene.traverse(object=>{if(!source&&object instanceof THREE.Mesh)source=object;});
  if(!source)return;
  const scanned=source as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
  const scanMaterial=scanned.material;
  const scanTextures=[...new Set([scanMaterial.map,scanMaterial.normalMap,scanMaterial.roughnessMap,scanMaterial.metalnessMap].filter((t):t is THREE.Texture=>!!t))];
  if(parent.userData.disposed){scanned.geometry.dispose();scanMaterial.dispose();scanTextures.forEach(t=>t.dispose());return;}
  const scanBase='/models/adventure/rock-scans/boulder_01/textures/boulder_01';
  if(scanMaterial.map)registerTexture(scanMaterial.map,`${scanBase}_diff_2k_runtime.webp`);
  if(scanMaterial.normalMap)registerTexture(scanMaterial.normalMap,`${scanBase}_nor_gl_2k.jpg`);
  for(const texture of [scanMaterial.roughnessMap,scanMaterial.metalnessMap])if(texture)registerTexture(texture,`${scanBase}_arm_2k.jpg`);
  gltf.scene.updateWorldMatrix(true,true);
  const geometry=normalizeScannedRockGeometry(scanned.geometry,scanned.matrixWorld);
  const scanBounds=geometry.boundingBox!,scanSize=scanBounds.getSize(new THREE.Vector3());
  // The normalized boulder is bottom-grounded. Reapply each hero instance's
  // rotation/scale while moving its origin to the analytic ground so the
  // closed scan and its collider share the same physical envelope.
  for(let index=0;index<hero.count;index++){
   const anchor=heroAnchors[index];if(!anchor)continue;
   const matrix=new THREE.Matrix4().fromArray(hero.instanceMatrix.array,index*16);
   const scaleY=new THREE.Vector3().setFromMatrixScale(matrix).y;
   // Bury the uneven lower quarter into the shelf: grounding only the lowest
   // scan vertex leaves the rest of an asymmetric boulder visibly suspended.
   const baseY=ground(anchor.x,anchor.z,-scanSize.y*scaleY*.24);
   matrix.setPosition(anchor.x,baseY,anchor.z);hero.setMatrixAt(index,matrix);
   if(anchor.collider){const scale=new THREE.Vector3().setFromMatrixScale(matrix);anchor.collider.r=Math.hypot(scanSize.x,scanSize.z)*Math.max(scale.x,scale.z)*.5*.92;anchor.collider.height=baseY+scanSize.y*scaleY;}
  }
  hero.instanceMatrix.needsUpdate=true;
  scanMaterial.color.set('#c1cecf');scanMaterial.roughness=.9;scanMaterial.metalness=0;scanMaterial.normalScale.set(.85,.85);scanMaterial.aoMap=scanMaterial.roughnessMap;scanMaterial.aoMapIntensity=.55;
  weatherForestRock(dryStone(scanMaterial,.78),forest);
  for(const texture of scanTextures){texture.anisotropy=8;textures.push(texture);}
  scanned.geometry.dispose();hero.geometry.dispose();hero.geometry=geometry;hero.material=scanMaterial;registerRevealMaterial?.(scanMaterial);hero.computeBoundingSphere();
 },undefined,()=>{ /* LoadingManager records the fallback; disposal aborts stay quiet. */ });
 return colliders;
}

function makeArch(parent: THREE.Group, at: THREE.Vector3, rotation = 0, scale = 1) {
  const group = new THREE.Group(); group.position.copy(at); group.rotation.y = rotation; group.scale.setScalar(scale*ARCH_GROUP_SCALE);
  const tex = (parent.userData.stoneMap as THREE.Texture).clone();
  tex.repeat.set(1.7,3.8);
  parent.userData.extraTextures.push(tex);
  const normal = (parent.userData.stoneNormal as THREE.Texture|undefined)?.clone();
  if (normal) {
    normal.repeat.copy(tex.repeat);
    parent.userData.extraTextures.push(normal);
  }
  // The arch is weathered masonry with a warm mineral base. Keep the scan
  // detail visible and reserve the cool tone for the recessed technology.
  const stone = new THREE.MeshStandardMaterial({
    color:'#cbbda4', map:tex, normalMap:normal, normalScale:new THREE.Vector2(1.3,1.3),
    roughness:.84, metalness:.02, envMapIntensity:.95, vertexColors:true,
    // The valley sun sits behind the arches, so the face the player usually
    // sees is in shade. A faint warm self-term stands in for bounced ground
    // light and keeps the masonry courses readable instead of collapsing to
    // a black silhouette with glowing lines.
    emissive:'#2c251d', emissiveIntensity:.5,
  });
  const trim = new THREE.MeshStandardMaterial({
    color:'#786347', vertexColors:true, metalness:.68, roughness:.44, envMapIntensity:.5,
  });
  const glow = new THREE.MeshStandardMaterial({
    color:'#20443f', emissive:'#43aa99', emissiveIntensity:.55, roughness:.62, vertexColors:true,
  });
  applyArchitecturalStone(stone, at.y, parent.userData.shrineRelief as ShrineStoneRelief | undefined, {
    tileScale: 0.36,
    albedoMix: 0.44,
    grooveGlow: 0.16,
  });
  const whiteColors=(geometry:THREE.BufferGeometry)=>{const count=geometry.getAttribute('position').count;geometry.setAttribute('color',new THREE.Float32BufferAttribute(new Array(count*3).fill(1),3));return geometry;};
  // Seven chamfered stone courses create real recessed joints instead of a
  // smooth black pipe, while keeping the original 8.4m pillar envelope.
  const pillarProfile=[new THREE.Vector2(.9,0),new THREE.Vector2(.82,.12),new THREE.Vector2(.76,.24)];
  for(let course=1;course<7;course++){const y=course*1.2;pillarProfile.push(new THREE.Vector2(.76,y-.09),new THREE.Vector2(.69,y-.025),new THREE.Vector2(.69,y+.025),new THREE.Vector2(.76,y+.09));}
  pillarProfile.push(new THREE.Vector2(.76,8.16),new THREE.Vector2(.82,8.29),new THREE.Vector2(.9,8.4));
  const pillarFaces=14;
  const pillarGeometry=whiteColors(dressedPillarGeometry(pillarProfile,pillarFaces));
  const pillars=new THREE.InstancedMesh(pillarGeometry,stone,2),pillarDummy=new THREE.Object3D();
  for(let i=0;i<2;i++){pillarDummy.position.set(i?3.7:-3.7,0,0);pillarDummy.updateMatrix();pillars.setMatrixAt(i,pillarDummy.matrix);}pillars.castShadow=pillars.receiveShadow=true;
  // The two pillar feet straddle sloping terrain. Extend each foundation's
  // lower stone skirt down to its own sampled ground, while retaining the
  // level top and the authored arch silhouette.
  const bases=new THREE.Group();bases.name='ArchGroundedFoundations';
  for(const side of [-1,1]){
    const baseGeo=whiteColors(new RoundedBoxGeometry(2.25,.42,1.9,3,.1));
    const vertices=baseGeo.getAttribute('position') as THREE.BufferAttribute;
    const colors=baseGeo.getAttribute('color') as THREE.BufferAttribute;
    for(let i=0;i<vertices.count;i++){
      const localX=vertices.getX(i)+side*3.7,localZ=vertices.getZ(i);
      const x=at.x+(localX*Math.cos(rotation)+localZ*Math.sin(rotation))*scale*1.3;
      const z=at.z+(-localX*Math.sin(rotation)+localZ*Math.cos(rotation))*scale*1.3;
      const skirt=THREE.MathUtils.clamp((.12-vertices.getY(i))/.33,0,1);
      const depth=Math.max(0,(at.y+.01*scale*1.3-terrainHeight(x,z)+.035)/(scale*1.3));
      vertices.setY(i,vertices.getY(i)-depth*skirt);
      colors.setXYZ(i,1-skirt*.28,1-skirt*.23,1-skirt*.25);
    }
    baseGeo.computeVertexNormals();baseGeo.computeBoundingSphere();
    const base=new THREE.Mesh(baseGeo,stone);base.position.set(side*3.7,.22,0);
    base.castShadow=base.receiveShadow=true;bases.add(base);
  }
  const collarGeo=whiteColors(new THREE.TorusGeometry(.84,.105,8,24)),collars=new THREE.InstancedMesh(collarGeo,trim,4),collarDummy=new THREE.Object3D();
  const oxidized=[new THREE.Color('#e2d3aa'),new THREE.Color('#97b3aa'),new THREE.Color('#fff1c8'),new THREE.Color('#bcc1af')];
  for(let side=0;side<2;side++)for(let band=0;band<2;band++){const index=side*2+band;collarDummy.position.set(side?3.7:-3.7,band?7.72:.62,0);collarDummy.rotation.x=Math.PI/2;collarDummy.updateMatrix();collars.setMatrixAt(index,collarDummy.matrix);collars.setColorAt(index,oxidized[index]);}collars.instanceColor!.needsUpdate=true;collars.castShadow=collars.receiveShadow=true;
  // Bend a closed, bevelled stone into each radial joint. Keep the crown at
  // the pillar spacing, with a flat face under the existing silver inlay.
  const blockCount = 21, radius = 3.7, step = Math.PI / blockCount;
  const width = 1.44, length = radius * step - .026, depth = 1.29;
  const block = new RoundedBoxGeometry(width, length, depth, 2, .093);
  const position = block.getAttribute('position'), normalAttr = block.getAttribute('normal');
  const uv = block.getAttribute('uv');
  for (const face of block.groups) {
    // Match the grain scale on the column, including along the soffit.
    const axis = Math.floor((face.materialIndex ?? 0) / 2);
    const faceWidth = axis === 0 ? depth : width;
    const faceHeight = axis === 1 ? depth : length;
    for (let i = face.start; i < face.start + face.count; i++) {
      const r = radius + position.getX(i), angle = step / 2 + position.getY(i) / radius;
      const c = Math.cos(angle), s = Math.sin(angle);
      position.setXYZ(i, r*c, r*s, position.getZ(i));
      const radial = normalAttr.getX(i), tangent = normalAttr.getY(i) * radius / r;
      const z = normalAttr.getZ(i), magnitude = Math.hypot(radial,tangent,z);
      normalAttr.setXYZ(i, (radial*c-tangent*s)/magnitude, (radial*s+tangent*c)/magnitude, z/magnitude);
      uv.setXY(i, uv.getX(i)*faceWidth/4.8, uv.getY(i)*faceHeight/8.4);
    }
  }
  const archBlocks = new THREE.InstancedMesh(whiteColors(block),stone,blockCount);
  const archDummy = new THREE.Object3D();
  const stoneTints = ['#f5f0e7','#e6e0d4','#fcf6e9','#ecebe1'].map(tint => new THREE.Color(tint));
  archDummy.position.set(0,8.25,0);
  for (let i = 0; i < blockCount; i++) {
    archDummy.rotation.z = i*step;
    archDummy.updateMatrix();
    archBlocks.setMatrixAt(i,archDummy.matrix);
    archBlocks.setColorAt(i,stoneTints[i % stoneTints.length]);
  }
  archBlocks.instanceColor!.needsUpdate = true;
  const portal = new THREE.Mesh(whiteColors(new THREE.TorusGeometry(ARCH_INLAY.ringRadius, 0.08, 8, 64)), trim); portal.position.set(0, ARCH_INLAY.ringHeight, 0); portal.rotation.x = 0;
  const marks = new THREE.InstancedMesh(whiteColors(new THREE.BoxGeometry(0.06, 0.42, 0.08)), trim, 24); const dummy = new THREE.Object3D();
  for (let i = 0; i < 24; i += 1) { const angle = i / 24 * Math.PI * 2; dummy.position.set(Math.cos(angle) * 2.92, 4.7 + Math.sin(angle) * 2.92, 0.03); dummy.rotation.z = angle; dummy.updateMatrix(); marks.setMatrixAt(i, dummy.matrix); marks.setColorAt(i,oxidized[i%oxidized.length]); }
  marks.instanceColor!.needsUpdate=true;
  // Ancient circuitry: lit traces climb each pillar, two concentric rings hang
  // inside the portal, and a core floats above the crown.
  const traceDepth = .02;
  const traces = new THREE.InstancedMesh(whiteColors(new THREE.BoxGeometry(.052,1,traceDepth)),glow,24);
  const tracePose = new THREE.Object3D();
  // Seat the strokes on the two stone faces nearest the approach. Only
  // the front 3 mm emerge, and neither stroke spans a recessed mortar joint.
  const traceRadius = .76 * Math.cos(Math.PI/pillarFaces) - traceDepth/2 + .003;
  for (const [side, pillarX] of [-3.7,3.7].entries()) {
    for (let i=0; i<12; i++) {
      const short = i%2 === 1;
      const bearing = (short ? 1 : -1)*Math.PI/pillarFaces;
      const courseY = (1 + Math.floor(i/2))*1.2;
      tracePose.rotation.y = bearing;
      tracePose.scale.y = short ? .23 : .52;
      tracePose.position.set(pillarX+traceRadius*Math.sin(bearing),courseY+(short ? .78 : .42),traceRadius*Math.cos(bearing));
      tracePose.updateMatrix();
      traces.setMatrixAt(side*12+i,tracePose.matrix);
    }
  }
  const innerRings=[.82,.64].map((k,index)=>{const ring=new THREE.Mesh(whiteColors(new THREE.TorusGeometry(ARCH_INLAY.ringRadius*k,.035,8,48)),index?glow:trim);ring.position.set(0,ARCH_INLAY.ringHeight,0);ring.rotation.z=index?.6:0;return ring;});
  const core=new THREE.Mesh(whiteColors(new THREE.OctahedronGeometry(.46,0)),glow);core.position.set(0,13.5,0);core.scale.set(1,1.6,1);
  [pillars, archBlocks, portal, marks, bases, collars, traces, ...innerRings, core].forEach((m) => { m.castShadow = true; m.receiveShadow = true; group.add(m); });
  const ribGeo=whiteColors(new THREE.TorusGeometry(.765,.026,6,32)),rings=new THREE.InstancedMesh(ribGeo,trim,4),d=new THREE.Object3D();
 for(let side=0;side<2;side++)for(let i=0;i<2;i++){const index=side*2+i;d.position.set(side?3.7:-3.7,2.32+i*2.4,0);d.rotation.x=Math.PI/2;d.updateMatrix();rings.setMatrixAt(index,d.matrix);rings.setColorAt(index,oxidized[(i+side)%oxidized.length]);}rings.instanceColor!.needsUpdate=true;group.add(rings);
 parent.add(group);return stone;
}

function makeSteps(parent: THREE.Group, from: THREE.Vector3, to: THREE.Vector3, count = 7, baseWidth = 3.8) {
  const group = new THREE.Group();
  const dx = to.x - from.x, dz = to.z - from.z;
  const len = Math.hypot(dx, dz) || 1;
  const tx = dx / len, tz = dz / len;
  const stoneTex=(parent.userData.stoneMap as THREE.Texture).clone();stoneTex.repeat.set(.42,.42);parent.userData.extraTextures.push(stoneTex);
  const stoneNormal=(parent.userData.stoneNormal as THREE.Texture|undefined)?.clone();if(stoneNormal){stoneNormal.repeat.set(.42,.42);parent.userData.extraTextures.push(stoneNormal);}
  const stone = new THREE.MeshStandardMaterial({color:'#b5bfb7',map:stoneTex,normalMap:stoneNormal,normalScale:new THREE.Vector2(.8,.8),roughness:.95,metalness:.04});
  applyArchitecturalStone(
    stone,
    Math.min(terrainHeight(from.x,from.z),terrainHeight(to.x,to.z))-.3,
    parent.userData.shrineRelief as ShrineStoneRelief | undefined,
    {tileScale: 0.45, albedoMix: 0.32, grooveGlow: 0.08},
  );
  const edgeMaterial=mat(GOLD, 0.42, 0.62);
  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count;
    const x = from.x + dx * t, z = from.z + dz * t;
    const width = baseWidth - i * 0.05;
    const step = new THREE.Mesh(new RoundedBoxGeometry(width, 0.12, len / count -.08,2,.04), stone);
    step.position.set(x, ground(x, z, 0.055), z);
    step.rotation.y = Math.atan2(dx, dz);
    // Broad paving follows the terrain under every vertex. Center-only
    // placement leaves the downhill corners floating above the new shelves.
    const conform=(mesh:THREE.Mesh)=>{
      const vertices=mesh.geometry.getAttribute('position');
      const c=Math.cos(mesh.rotation.y),sn=Math.sin(mesh.rotation.y);
      const centerGround=terrainHeight(mesh.position.x,mesh.position.z);
      for(let v=0;v<vertices.count;v++){
        const lx=vertices.getX(v),lz=vertices.getZ(v);
        const wx=mesh.position.x+lx*c+lz*sn,wz=mesh.position.z-lx*sn+lz*c;
        vertices.setY(v,vertices.getY(v)+terrainHeight(wx,wz)-centerGround);
      }
      vertices.needsUpdate=true;mesh.geometry.computeVertexNormals();
    };
    conform(step);
    step.castShadow = true; step.receiveShadow = true; group.add(step);
    // A thin gold edge catches the sunset and makes each riser legible.
    const edge = new THREE.Mesh(new THREE.BoxGeometry(width * 0.94, 0.035, 0.045), edgeMaterial);
    edge.position.set(x + tx * (len / count) * 0.47, ground(x + tx * (len / count) * 0.47, z + tz * (len / count) * 0.47, 0.105), z + tz * (len / count) * 0.47);
    edge.rotation.y = step.rotation.y; conform(edge); group.add(edge);
  }
  parent.add(group);
}

function makePathLights(parent: THREE.Group) {
  const points=[[-7,5],[-4,-1],[5,-7],[13,-17],[14,4],[20,10]];
  const gold=mat('#99865f',.61,.63),casing=mat('#394b49',.72,.42);
  const glow=new THREE.MeshStandardMaterial({color:'#d6bb88',emissive:'#d1a96a',emissiveIntensity:.58,roughness:.46,metalness:.12});
  const lampGeometry=new THREE.SphereGeometry(.125,16,12);
  lampGeometry.setAttribute('aLampEnergy',new THREE.InstancedBufferAttribute(new Float32Array(points.map(([,z])=>THREE.MathUtils.mapLinear(z,-17,10,1.1,.55))),1));
  glow.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute float aLampEnergy; varying float vLampEnergy;').replace('#include <begin_vertex>','#include <begin_vertex>\nvLampEnergy=aLampEnergy;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying float vLampEnergy;').replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance*=vLampEnergy;');
  };
  glow.customProgramCacheKey=()=> 'path-lantern-energy-v1';
  const posts=new THREE.InstancedMesh(new THREE.CylinderGeometry(.065,.115,1.62,16),gold,points.length);
  const sockets=new THREE.InstancedMesh(new THREE.CylinderGeometry(.17,.13,.2,20),casing,points.length);
  const lamps=new THREE.InstancedMesh(lampGeometry,glow,points.length);
  const hoods=new THREE.InstancedMesh(new THREE.CylinderGeometry(.09,.21,.1,24),gold,points.length);
  const d=new THREE.Object3D(),tone=new THREE.Color();
  points.forEach(([x,z],i)=>{
    const y=ground(x,z);d.position.set(x,y+.81,z);d.updateMatrix();posts.setMatrixAt(i,d.matrix);
    posts.setColorAt(i,tone.set(i%2?'#b5b09b':'#8e9a83'));
    d.position.y=y+1.57;d.updateMatrix();sockets.setMatrixAt(i,d.matrix);
    d.position.y=y+1.74;d.scale.set(1,.9,1);d.updateMatrix();lamps.setMatrixAt(i,d.matrix);
    d.position.y=y+1.9;d.scale.set(1,1,1);d.updateMatrix();hoods.setMatrixAt(i,d.matrix);
    // Short, shadowless local pools keep the small lamps subordinate to the
    // return beacon and illuminate actual grass/stone without a glow decal.
    if(i===1||i===2||i===3){
      const pool=new THREE.PointLight('#dfbc7c',3.2,4.5,2);
      pool.name='PathLanternSpill';pool.position.set(x,y+1.68,z);parent.add(pool);
    }
  });
  [posts,sockets,lamps,hoods].forEach(mesh=>{mesh.name='PathLantern';mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);});
}

function makeRuins(parent: THREE.Group) {
  const stone = mat('#756e60', .84, .02), trim = mat('#ad7b44', .42, .55), dark = mat('#454944', .96, .03);
  const scan=(parent.userData.stoneMap as THREE.Texture).clone();
  scan.repeat.set(1.1,1.4);
  stone.map=scan;
  parent.userData.extraTextures.push(scan);
  applyArchitecturalStone(stone,0);
  const fragments = [[-34, -30, 4.4], [-31, -31, 2.6], [31, -7, 3.3], [34, -3, 2.2], [-14, 29, 2.8]];
  const profile=[[.66,0],[.66,.16],[.54,.21],[.50,.72],[.50,.85],[.64,.89],[.64,.98],[.57,1],[0,1]];
  const pillar=new THREE.InstancedMesh(dressedPillarGeometry(profile.map(([r,h])=>new THREE.Vector2(r,h)),10),stone,fragments.length);
  const base=new THREE.InstancedMesh(new RoundedBoxGeometry(1.55,.34,1.55,1,.1),dark,fragments.length);
  const cap=new THREE.InstancedMesh(new THREE.TorusGeometry(.622,.045,6,16),trim,fragments.length);
  const band=new THREE.InstancedMesh(new THREE.TorusGeometry(.492,.035,6,16),trim,fragments.length);
  const d=new THREE.Object3D();
  fragments.forEach(([x,z,h],i)=>{
    const y=ground(x,z);
    d.rotation.set(0,(x+z)*.07,0);
    d.position.set(x,y+.17,z); d.updateMatrix(); base.setMatrixAt(i,d.matrix);
    d.position.y=y; d.scale.y=h; d.updateMatrix(); pillar.setMatrixAt(i,d.matrix);
    d.scale.y=1; d.rotation.set(Math.PI/2,0,0);
    d.position.y=y+h*.93; d.updateMatrix(); cap.setMatrixAt(i,d.matrix);
    d.position.y=y+h*.72; d.updateMatrix(); band.setMatrixAt(i,d.matrix);
  });
  [pillar,base,cap,band].forEach(mesh=>{mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);});
}

export function buildEnvironment(scene: THREE.Scene,onProgress?:(value:number)=>void,observeLoading?:(manager:THREE.LoadingManager)=>void,options:EnvironmentOptions={}): Environment {
  const root = new THREE.Group(); root.name = 'AdventureEnvironment'; scene.add(root);
  const textures: THREE.Texture[] = []; root.userData.extraTextures=textures;
  const survey=createSurveyLight();
  let surveyFocus:string|undefined;
  let surveyMeshes:THREE.Mesh[]|undefined;
  const isSurveySurface=(object:THREE.Object3D):object is THREE.Mesh=>{
    if(!(object instanceof THREE.Mesh)||object.name==='MountainSurface')return false;
    for(let parent:THREE.Object3D|null=object;parent&&parent!==root;parent=parent.parent){
      // The survey looks through decorative greenery to the ground and ruins.
      // Overhead boughs must not turn a click into an airborne pulse.
      if(parent.name==='LivingBasin'||parent.name==='Understory'||parent.name==='FieldDressing'||parent.name==='AlpineGrass')return false;
    }
    if(object instanceof THREE.InstancedMesh&&object.count>64)return false;
    const materials=Array.isArray(object.material)?object.material:[object.material];
    return materials.some(material=>material instanceof THREE.MeshStandardMaterial&&!material.transparent&&!material.alphaTest);
  };
  const registerSurveySurface=(object:THREE.Object3D)=>{
    if(!isSurveySurface(object))return;
    for(const material of (Array.isArray(object.material)?object.material:[object.material]))survey.attach(material);
  };
  const surveySurfaces=()=>{
    if(!surveyMeshes){
      surveyMeshes=[];
      root.traverse(object=>{
        if(isSurveySurface(object)&&object.name!=='BasinSurface')surveyMeshes!.push(object);
      });
    }
    return surveyMeshes;
  };
  let resolveAssets:()=>void=()=>{}; const assetsReady=new Promise<void>(resolve=>{resolveAssets=resolve;});
  let degraded=false;
  const reveal={value:1},landTravel={value:1},revealedMaterials=new WeakSet<THREE.Material>();let revealPrepared=false;
  const skipUnusedMetalLighting={value:options.skipUnusedMetalLighting!==false};
  const registerRevealMaterial=(material:THREE.Material, explorer=false)=>{
    if(revealedMaterials.has(material))return;
    revealedMaterials.add(material);
    const previous=material.onBeforeCompile,cacheKey=material.customProgramCacheKey();
    material.onBeforeCompile=(shader,renderer)=>{
      previous.call(material,shader,renderer);shader.uniforms.uLandReveal=reveal;
      if(shader.fragmentShader.includes('#include <lights_physical_pars_fragment>')){
        // Both branches use the original light model. For a zero metalness
        // fragment, the metallic indirect result has zero weight in the mix.
        shader.uniforms.uSkipUnusedMetalLighting=skipUnusedMetalLighting;
        shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_pars_fragment>',DIELECTRIC_LIGHTS);
      }
      // The same dawn reaches the walking surface and the explorer. Copper
      // and fabric respond through their own BRDF and actual shadowed sun.
      if (explorer && material instanceof THREE.MeshStandardMaterial) {
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          // Recover dark cloth with the same sky and ground colours as the terrain.
          #if NUM_HEMI_LIGHTS > 0
            outgoingLight += sqrt(diffuseColor.rgb) * .16 * getHemisphereLightIrradiance(hemisphereLights[0], normal);
          #endif
          if (uLandReveal < 1.) {
            outgoingLight += (reflectedLight.directDiffuse + reflectedLight.directSpecular)
              * vec3(.32,.12,.025) * (1.-uLandReveal);
          }
          #include <opaque_fragment>`);
      }
      const arrival = material.userData.rainforestArrival;
      const skyDawn = arrival==='sky-rock'||arrival==='sky-water';
      if(skyDawn)shader.uniforms.uLandTravel=landTravel;
      if(arrival==='canopy')shader.vertexShader=canopyWorldPosition(shader.vertexShader);
      const surfaceReveal = material.userData.mountainDawnReveal ? `
        if(uLandReveal<1.){
          vec3 sunDir=${VALLEY_SUN_DIRECTION_GLSL};
          float shelf=smoothstep(4.,50.,vMountainWorld.y);
          float lit=smoothstep(-.24,.76,dot(normalize(vMountainNormal),sunDir));
          float sweep=smoothstep(-130.,100.,vMountainWorld.x);
          float firstLight=.44-.37*shelf+.085*sweep;
          float localReveal=smoothstep(firstLight,firstLight+.52,uLandReveal);
          float rim=shelf*lit*(1.-smoothstep(.52,1.,uLandReveal));
          vec3 tint=mix(vec3(.62,.74,.91),vec3(1.46,1.08,.74),lit);
          // One restrained dawn beat ties the descending land to the actual
          // ridge: a narrow warm band travels across the mountain silhouette,
          // catching only high, sun-facing shelves before it disappears into
          // the ordinary explored material. No extra pass or texture sample.
          float dawnCenter=mix(-150.,125.,uLandReveal);
          float dawnBand=1.-smoothstep(0.,24.,abs(vMountainWorld.x-dawnCenter));
          float dawnCatch=smoothstep(10.,44.,vMountainWorld.y)*smoothstep(.12,.86,lit);
          float dawnPulse=smoothstep(.015,.18,uLandReveal)*(1.-smoothstep(.72,.98,uLandReveal));
          vec3 dawnWarm=vec3(1.28,.38,.09)*dawnBand*dawnCatch*dawnPulse*.16;
          // The unlit valley still sees the open sky. Its aerial perspective
          // joins the foreground haze while the direct light reaches each shelf.
          float shade=uLandReveal*(1.-localReveal);
          vec3 skylight=vec3(.15,.20,.24)*shade;
          gl_FragColor.rgb=gl_FragColor.rgb*(localReveal+.40*shade)*mix(vec3(1.),tint,1.-uLandReveal)
                         +skylight+vec3(.19,.083,.029)*rim*localReveal+dawnWarm;
        }` : arrival==='canopy' ? canopyArrivalLight
          : arrival==='spring' ? springArrivalLight
          : arrival==='sky-rock' ? skyRockArrivalLight
          : arrival==='sky-water' ? skyWaterArrivalLight
          : 'gl_FragColor.rgb *= uLandReveal;';
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uLandReveal;
          ${arrival==='canopy'?'varying vec3 vDawnCanopy;':''}
          ${skyDawn?`uniform float uLandTravel;\n${SKYGARDEN_DAWN}`:''}`)
        .replace('#include <shadowmap_pars_fragment>', DIRECTIONAL_SHADOW_FRAGMENT)
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${surfaceReveal}`);

    };
    material.customProgramCacheKey=()=> explorer ? `${cacheKey}-explorer-dawn-v2` : `${cacheKey}-land-formation-v6-${material.userData.rainforestArrival??'base'}`;material.needsUpdate=true;
  };
  const setReveal=(amount:number,travel=1)=>{
    reveal.value=THREE.MathUtils.clamp(amount,0,1);
    landTravel.value=travel;
    root.visible=amount>0;
    if(revealPrepared)return;revealPrepared=true;
    root.traverse(object=>{
      registerSurveySurface(object);
      const drawable=object as THREE.Mesh;if(!drawable.material)return;
      for(const material of (Array.isArray(drawable.material)?drawable.material:[drawable.material])){
        registerRevealMaterial(material);
      }
    });
  };
  const finishMaterials=()=>{
    if(root.userData.disposed)return;
    surveyMeshes=undefined;
    textures.forEach(t=>{if(t.image)t.needsUpdate=true;});
    // Failed maps must be removed so a network failure still leaves a usable
    // lit material, instead of an incomplete black GPU texture.
    root.traverse(object=>{if(!(object instanceof THREE.Mesh))return;for(const material of (Array.isArray(object.material)?object.material:[object.material])){
      if(!(material instanceof THREE.MeshStandardMaterial))continue;
      for(const key of ['map','normalMap','roughnessMap','aoMap'] as const){if(material[key]&&!material[key]!.image){material[key]=null;material.needsUpdate=true;degraded=true;}}
    }});
    // A late GLTF callback can replace an instanced material after the first
    // reveal pass. Catch any such material once, before world.ready resolves;
    // this is intentionally not part of the per-frame reveal path.
    if(revealPrepared)root.traverse(object=>{
      registerSurveySurface(object);
      const drawable=object as THREE.Mesh;if(!drawable.material)return;
      for(const material of (Array.isArray(drawable.material)?drawable.material:[drawable.material]))registerRevealMaterial(material);
    });
  };
  const manager=new THREE.LoadingManager(resolveAssets);
  manager.onError=()=>{degraded=true;};
  manager.onProgress=(_url,loaded,total)=>onProgress?.(Math.min(.95,loaded/Math.max(1,total)));
  observeLoading?.(manager);
  // Early textures can arrive before the staged GLTF requests even start.
  // Hold the LoadingManager open until both rock loaders have been registered.
  const bootstrapAssets = 'embedded:world-bootstrap';
  manager.itemStart(bootstrapAssets);
  const {onTextureStreaming}=options;
  const publishTextures=onTextureStreaming && ((snapshot:TextureStreamingSnapshot)=>onTextureStreaming({
    ...snapshot,startupDegraded:degraded,
    fullQualityReady:!degraded&&snapshot.state==='full'&&snapshot.completed===textureManifest.textures.length,
  }));
  const textureStream=createProgressiveTextures(manager,textureManifest.textures,{enabled:options.progressiveTextures,preferBitmap:options.preferBitmap,compressedTextures:options.compressedTextures,onChange:publishTextures});
  publishTextures?.(textureStream.snapshot());
  const grass = options.prepared?.grass ?? prepareGrass();
  const dressingRoot = new THREE.Group();
  dressingRoot.name = 'FieldDressing';
  root.add(dressingRoot);
  let dressing: ReturnType<typeof buildFieldDressing> | undefined;
  const forest=loadRainforestSurfaces(textureStream.loadBootstrap,textures);
  const shrineRelief=createDeferredShrineStoneRelief(textures);
  root.userData.shrineRelief=shrineRelief;
  const groundTime={value:0};
  const {surfaceHeight,basinGeometry,prepareGroundChannels,mesh:basinMesh}=makeTerrain(root, textures,textureStream.loadBootstrap,grass.patches,forest,groundTime,textureStream.register,options.prepared?.basin,options.prepared?.groundMasks);
  const mountain=makeDistantMountains(root,options.prepared?.mountain);
  const basinDrawRange=createTerrainDrawRange(basinMesh,basinGeometry.parameters.widthSegments,basinGeometry.parameters.heightSegments,options.prepared?.drawStrips?.basin);
  const mountainDrawRange=createTerrainDrawRange(mountain,MOUNTAIN_GRID,MOUNTAIN_GRID,options.prepared?.drawStrips?.mountain);
  const basinFlight=arrivalTerrainIndex(basinMesh,'basin',145152);
  const mountainFlight=arrivalTerrainIndex(mountain,'mountain',103680);
  if(typeof window!=='undefined' && !matchMedia('(pointer: coarse)').matches){
    void basinFlight.load();void mountainFlight.load();
  }
  const tileBounds=options.prepared?.drawTileBounds;
  const basinTiles=tileBounds?.basin&&createTerrainTileDraw(basinMesh,basinGeometry.parameters.widthSegments,tileBounds.basin);
  const mountainTiles=tileBounds?.mountain&&createTerrainTileDraw(mountain,MOUNTAIN_GRID,tileBounds.mountain);
  let escarpments: ReturnType<typeof buildRockEscarpments> | undefined;
  const colliders: ReturnType<typeof makeRocks> = [];
  const waves = options.pulseData ?? Array.from({length:SONAR_MAX_PULSES}, () => new THREE.Vector4(0,0,-1,0));
  const livingSignal=createLivingSignal(waves);
  const broadcast=createReturnBroadcast();
  let biome: ReturnType<typeof buildAlienBiome> | undefined;

  const construction = new AbortController();
  const arches = ARCH_PLACEMENTS.map(arch => ({...arch, y: architecturalBaseY(arch, terrainHeight)}));
  let guideTrail: ReturnType<typeof createTrailGuidance> | undefined;
  const trailReply = {value:new THREE.Vector2(-1,0)};
  const receiver: {target?:TrailReplyDestination['id'];strength:number} = {strength:0};
  const replySpeed = 7.2;
  let replyDistances: THREE.InstancedBufferAttribute | undefined;
  let travellingReply: {target:TrailReplyDestination; distance:number; elapsed:number; arrival:number} | undefined;
  function sendTrailReply(target:TrailReplyDestination, from?:Point) {
    if (!replyDistances || travellingReply) return;
    const distance = guideTrail?.writeReply(target,replyDistances,from);
    if (distance === undefined) return;
    travellingReply = {target,distance,elapsed:0,arrival:distance/replySpeed+.32};
    receiver.target = target.id;
  }
  function clearTrailReply() {
    travellingReply = undefined;
    trailReply.value.set(-1,0);
    receiver.target = undefined;
    receiver.strength = 0;
  }
  function advanceTrailReply(dt:number) {
    if (!travellingReply) return;
    const reply = travellingReply;
    const previous = reply.elapsed;
    reply.elapsed += dt;
    const head = (reply.elapsed-.10)*replySpeed;
    const onTrail = THREE.MathUtils.smoothstep(reply.elapsed,.10,.29) *
      (1-THREE.MathUtils.smoothstep(head,reply.distance+.5,reply.distance+3.5));
    trailReply.value.set(head,onTrail);
    const atStation = reply.elapsed-reply.arrival;
    receiver.strength = THREE.MathUtils.smoothstep(atStation,0,.22) *
      (1-THREE.MathUtils.smoothstep(atStation,.58,2.50));
    if (atStation>=2.50) clearTrailReply();
    if (previous<reply.arrival && reply.elapsed>=reply.arrival) return reply.target;
  }
  let wayfinder: ReturnType<typeof createTrailWayfinder> | undefined;
  const landmarks = prepareLegacyLandmarks(root);
  let landmarksReady = false;
  let beacon: ReturnType<typeof createReturnBeacon> | undefined;
  let grounding: ReturnType<typeof addArchitecturalGrounding> | undefined;
  let understory: ReturnType<typeof buildUnderstory> | undefined;
  let archDetails: ReturnType<typeof buildArchDetails> | undefined;
  let forecourts: ReturnType<typeof buildLandmarkForecourts> | undefined;

  // Keep the same parent, materials, layout and construction order as the
  // synchronous valley. Only terrain and its formation targets are needed for
  // the wordmark. Exploration and shader warm-up wait for all details.
  const paving = createPavingSurface();
  const mounts: ReturnType<typeof buildStoneTrail> = [];
  const detailsReady = (async () => {
    const {signal} = construction;
    try {
      await runDetailStages([
        () => { escarpments = buildRockEscarpments(root,manager,registerRevealMaterial,textureStream.register); },
        () => { colliders.push(...makeRocks(root,textures,manager,forest,registerRevealMaterial,textureStream.register,options.prepared?.rocks)); },
      ], signal);
    } finally {
      manager.itemEnd(bootstrapAssets);
    }
    await runDetailStages([
      () => { biome = buildAlienBiome(root,surfaceHeight,mountain.geometry,forest,options.prepared,broadcast.wave,livingSignal,options.wildlifeObstacles??colliders); },
    ], signal);
    const installedBiome = biome;
    if (!installedBiome) return;
    await runDetailStages([
      () => { dressing = buildFieldDressing(root, {grass,surfaceHeight}, dressingRoot); },
      ...installedBiome.stages,
      () => { colliders.push(...installedBiome.colliders); },
      () => { makePathLights(root); makeRuins(root); },
      ...TRAIL_ROUTES.map((route,i)=>()=>{
        mounts.push(...buildStoneTrail(root,trailCurve(route).points,i===0?2.35:2.15,survey.attach,paving.add));
      }),
      () => {
        const inlays = createTrailInlays(root, mounts, waves, WAYFINDER_POSITION, trailReply);
        catchReturnWave(inlays.material as THREE.MeshStandardMaterial,broadcast.wave,1.35);
        replyDistances = inlays.geometry.getAttribute(TRAIL_REPLY_DISTANCE_ATTRIBUTE) as THREE.InstancedBufferAttribute;
        guideTrail = createTrailGuidance(mounts,
          inlays.geometry.getAttribute(TRAIL_SELECTED_ATTRIBUTE) as THREE.InstancedBufferAttribute,
          inlays.geometry.getAttribute(TRAIL_GUIDE_DISTANCE_ATTRIBUTE) as THREE.InstancedBufferAttribute, WAYFINDER_POSITION);
      },
      () => {
        const stones = arches.map(arch => makeArch(root, new THREE.Vector3(arch.x,arch.y,arch.z), arch.rotation,arch.scale));
        grounding = addArchitecturalGrounding(root, arches, {rockMaterial: stones[0]});
      },
      () => { understory = buildUnderstory(root); },
      () => {
        archDetails = buildArchDetails(root, arches);
        makeSteps(root,new THREE.Vector3(-7.2,0,9.7),new THREE.Vector3(-8,0,4),6);
        makeSteps(root,new THREE.Vector3(11.86,0,-27.41),new THREE.Vector3(8,0,-32),5,2.6);
        wayfinder = createTrailWayfinder(root, waves, biome?.sightline.attach);
        colliders.push(wayfinder.collider);
      },
      () => {
        forecourts = buildLandmarkForecourts(root);
        colliders.push(...forecourts.colliders);
      },
      () => root.add(landmarks.root),
      ...landmarks.stages,
      () => {
        landmarksReady = true;
        beacon = createReturnBeacon(root);
        beacon.group.add(broadcast.ribbon);
        colliders.push(
          { x: -34, z: -30, r: .65,height:ground(-34,-30,4.4) }, { x: -31, z: -31, r: .65,height:ground(-31,-31,2.6) },
          { x: 31, z: -7, r: .65,height:ground(31,-7,3.3) }, { x: 34, z: -3, r: .65,height:ground(34,-3,2.2) }, { x: -14, z: 29, r: .65,height:ground(-14,29,2.8) },
        );
        colliders.push(...ARCH_PLACEMENTS.flatMap(arch=>architecturalPillarColliders(arch,terrainHeight)));
        colliders.push(...ARCH_PLACEMENTS.flatMap(arch=>architecturalFoundationColliders(arch,terrainHeight)));
      },
    ], signal);
  })();
  const ready = Promise.all([assetsReady, detailsReady]).then(finishMaterials);
  function formationTargets(count: number) {
    const prepared = options.prepared;
    if (prepared?.targets.length === count * 3 && prepared.surfaceLight?.length === count * SURFACE_LIGHT_CHANNELS) {
      return {positions: prepared.targets, surfaceLight: prepared.surfaceLight, summit:prepared.summit};
    }
    const sky = prepared?.skyGardens ?? buildSkyGardenSurfaces();
    const targets = landscapeFormation(basinGeometry, mountain.geometry, sky, count);
    if (!prepared?.skyGardens) {
      sky.cliffs.dispose();
      sky.water.dispose();
    }
    return targets;
  }
  const loadShrineRelief=()=>shrineRelief.load(()=>Boolean(root.userData.disposed));
  return {ready,surfaceHeight,stoneUnderfoot:paving.stoneAt,basinGeometry,prepareGroundChannels,registerExplorerMaterial:material=>registerRevealMaterial(material,true),
    loadShrineRelief,mountainHeight:mountainSampler(mountain.geometry),
    startFullQuality:()=>ready.then(()=>textureStream.start(textures)).then(snapshot=>{loadShrineRelief();return snapshot;}),
    setReveal,setSurveyLight(point,amount,focus){survey.set(point,amount);surveyFocus=point&&amount>.12?focus:undefined;},surveySurfaces,formationTargets,degraded:()=>degraded,
    drawVisibleTerrain(camera,draw,view){
      camera.updateWorldMatrix(true,false);
      // The cinematic aerial indices only cover the authored approach.
      if(view!=='explore'&&camera.position.y>12){
        basinFlight.draw(()=>mountainFlight.draw(draw));
        return;
      }
      const tiles=view!=='arrival';
      if(tiles&&basinTiles&&mountainTiles)basinTiles.draw(camera,()=>mountainTiles.draw(camera,draw));
      else if(!tiles&&basinDrawRange&&mountainDrawRange)basinDrawRange(camera,()=>mountainDrawRange(camera,draw));
      else draw();
    },
    prepareView(camera,adaptDetail,arrivalRasterHeight){if(root.visible)biome?.prepareView(camera,adaptDetail,arrivalRasterHeight);},
    setCameraSightline(depth,mode){biome?.sightline.focus(depth,mode);},
    setExplorerSightline(camera,explorer,amount){biome?.sightline.update(camera,explorer,amount);},
    sendTrailReply,clearTrailReply,waterFootfall(foot,time){return biome?.waterFootfall(foot,time);},pulseBeaconWitness:id=>beacon?.pulseWitness(id),sendReturnSignal:broadcast.send,clearReturnSignal:broadcast.clear,
    update(time,dt,found,cameraPosition,playerPosition,returnLit,temporalViewportHeight){
      groundTime.value=time;
      const answered = advanceTrailReply(dt);
      if (playerPosition) {
        wayfinder?.update(playerPosition,found,dt,reveal.value);
        guideTrail?.(playerPosition,found);
      }
      dressing?.update(time,cameraPosition,temporalViewportHeight);
      biome?.update(time,playerPosition,dt,reveal.value,!found.size);
      if(landmarksReady)landmarks.update(time,found,surveyFocus,playerPosition,receiver);
      beacon?.update(time,dt,found,returnLit);
      broadcast.update(dt);
      return answered;
    },
    colliders,dispose(){root.userData.disposed=true;construction.abort();textureStream.dispose();manager.abort();escarpments?.dispose();dressing?.dispose();grounding?.dispose();understory?.dispose();archDetails?.dispose();forecourts?.dispose();landmarks.dispose();basinTiles?.dispose();mountainTiles?.dispose();basinFlight.dispose();mountainFlight.dispose();disposeObject(root);textures.forEach(t=>t.dispose());scene.remove(root);}};
}
