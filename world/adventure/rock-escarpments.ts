import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {terrainHeight} from './terrain';
import type {RegisterTexture} from './progressive-textures';

type RegisterMaterial = (material: THREE.Material) => void;
type Escarpments = {dispose(): void};

const MODEL_URL = '/models/adventure/rock-scans/rock_face_01/rock_face_01_runtime.gltf';
const PLACEMENTS = [
  {radius: 56, angle: -2.55, scale: 1.7, tilt: -.045, roll: -.035},
  {radius: 62, angle: -1.55, scale: 2.15, tilt: .035, roll: .02},
  {radius: 54, angle: -.42, scale: 1.55, tilt: -.025, roll: .045},
  {radius: 64, angle: .88, scale: 2.35, tilt: .055, roll: -.03},
  {radius: 58, angle: 2.28, scale: 1.85, tilt: -.04, roll: .035},
];

function disposeLoaded(root: THREE.Object3D) {
  root.traverse(node => {
    const drawable = node as THREE.Mesh;
    if (!drawable.isMesh) return;
    drawable.geometry.dispose();
    const materials = Array.isArray(drawable.material) ? drawable.material : [drawable.material];
    materials.forEach(material => {
      const textured = material as THREE.Material & {map?: THREE.Texture; normalMap?: THREE.Texture; roughnessMap?: THREE.Texture; metalnessMap?: THREE.Texture; aoMap?: THREE.Texture};
      [textured.map, textured.normalMap, textured.roughnessMap, textured.metalnessMap, textured.aoMap].forEach(texture => texture?.dispose());
      material.dispose();
    });
  });
}

function cloneMaterial(source: THREE.Material, parent: THREE.Group) {
  const material = source.clone() as THREE.MeshStandardMaterial;
  const textures = parent.userData.extraTextures as THREE.Texture[] | undefined;
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const) {
    const texture = material[key];
    if (!texture) continue;
    const clone = texture.clone();
    clone.needsUpdate = true;
    material[key] = clone;
    textures?.push(clone);
  }
  material.color.set('#aab4b4');
  material.roughness = .88;
  material.metalness = .01;
  material.envMapIntensity = .24;
  return material;
}

/** Load and place authored escarpments on the outer basin rim. */
export function buildRockEscarpments(parent: THREE.Group, manager: THREE.LoadingManager, registerRevealMaterial?: RegisterMaterial,registerTexture?:RegisterTexture): Escarpments {
  const root = new THREE.Group();
  root.name = 'RockEscarpments';
  parent.add(root);
  let disposed = false;
  let generated: THREE.InstancedMesh | undefined;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (generated) {
      generated.geometry.dispose();
      const materials = Array.isArray(generated.material) ? generated.material : [generated.material];
      materials.forEach(material => material.dispose());
      generated = undefined;
    }
    parent.remove(root);
  };

  new GLTFLoader(manager).load(MODEL_URL, gltf => {
    if (disposed || parent.userData.disposed) {
      disposeLoaded(gltf.scene);
      return;
    }
    let source: THREE.Mesh | undefined;
    gltf.scene.updateWorldMatrix(true, true);
    gltf.scene.traverse(object => { if (!source && object instanceof THREE.Mesh) source = object; });
    if (!source) { disposeLoaded(gltf.scene); return; }
    const geometry = source.geometry.clone();
    geometry.applyMatrix4(source.matrixWorld);
    geometry.computeBoundingBox();
    const sourceBounds = geometry.boundingBox!;
    const sourceCenterX = (sourceBounds.min.x + sourceBounds.max.x) * .5;
    const sourceCenterZ = (sourceBounds.min.z + sourceBounds.max.z) * .5;
    const position = geometry.getAttribute('position');
    const width = Math.max(.001, sourceBounds.max.x - sourceBounds.min.x);
    const height = Math.max(.001, sourceBounds.max.y - sourceBounds.min.y);
    const footingVertices: number[] = [];
    for (let vertex = 0; vertex < position.count; vertex += 1) {
      const x = position.getX(vertex), y = position.getY(vertex), z = position.getZ(vertex);
      const depth = THREE.MathUtils.clamp((y - sourceBounds.min.y) / height, 0, 1);
      // The scan's lower edge narrows to a point. Widen only the buried
      // lower third so the silhouette reads as a weathered shelf rather than
      // an inverted cone, while preserving the authored crown relief.
      const lowerLift = 1 + (1 - depth) * (1 - depth) * .38;
      position.setX(vertex, sourceCenterX + (x - sourceCenterX) * lowerLift);
      position.setZ(vertex, sourceCenterZ + (z - sourceCenterZ) * lowerLift);
      const across = (x - sourceBounds.min.x) / width;
      if (y <= sourceBounds.min.y + height * .15 && across > .18 && across < .82) footingVertices.push(vertex);
      const leftEdge = 1 - THREE.MathUtils.smoothstep(across, 0, .18);
      const rightEdge = THREE.MathUtils.smoothstep(across, .84, 1);
      const edge = Math.max(leftEdge, rightEdge);
      if (edge <= 0) continue;
      // Fold the scan's rectangular cut faces down into a buried shoulder.
      // The centre keeps its scanned relief; edge UVs remain attached.
      const buriedEdge = sourceBounds.min.y - .3 - .06 * Math.sin(z * 4.7 + x * 1.8);
      position.setY(vertex, THREE.MathUtils.lerp(y, buriedEdge, edge));
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const sourceMaterial = Array.isArray(source.material) ? source.material[0] : source.material;
    const material = cloneMaterial(sourceMaterial, parent);
    const previousCompile = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      previousCompile(shader, renderer);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vEscarpmentWorld; varying vec3 vEscarpmentNormal;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvEscarpmentNormal=normalize(mat3(modelMatrix)*objectNormal);')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEscarpmentWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vEscarpmentWorld; varying vec3 vEscarpmentNormal;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float shelfBand=.5+.5*sin(vEscarpmentWorld.y*1.35+vEscarpmentWorld.x*.13+sin(vEscarpmentWorld.z*.17));
          float damp=smoothstep(.10,.76,vEscarpmentNormal.y)*(.64+.36*shelfBand);
          vec3 mineral=mix(vec3(.48,.57,.57),vec3(.78,.69,.48),smoothstep(.08,.82,dot(normalize(vEscarpmentNormal),vec3(-.34,.81,-.29))));
          diffuseColor.rgb*=mineral;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.25,.13),damp*.24);
          diffuseColor.rgb*=.90+.10*sin(vEscarpmentWorld.y*4.1+vEscarpmentWorld.x*.41);
        `);
    };
    material.customProgramCacheKey = () => 'rock-escarpment-shelf-weathering-v2';
    const base='/models/adventure/rock-scans/rock_face_01/textures/rock_face_01';
    if(material.map)registerTexture?.(material.map,`${base}_diff_2k_runtime.webp`);
    if(material.normalMap)registerTexture?.(material.normalMap,`${base}_nor_gl_2k.jpg`);
    for(const texture of [material.roughnessMap,material.metalnessMap,material.aoMap])if(texture)registerTexture?.(texture,`${base}_arm_2k.jpg`);
    disposeLoaded(gltf.scene);

    const mesh = new THREE.InstancedMesh(geometry, material, PLACEMENTS.length);
    mesh.name = 'RockEscarpmentInstances';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const sample = new THREE.Vector3();
    let minimumRadialDistance = Infinity;
    for (let i = 0; i < PLACEMENTS.length; i += 1) {
      const placement = PLACEMENTS[i];
      const x = Math.cos(placement.angle) * placement.radius;
      const z = Math.sin(placement.angle) * placement.radius;
      const yaw = Math.atan2(-x, -z);
      const scale = placement.scale;
      dummy.position.set(x, 0, z);
      dummy.rotation.set(placement.tilt, yaw, placement.roll);
      dummy.scale.set(scale * (1 + (i % 2) * .06), scale, scale * (1 - (i % 3) * .045));
      dummy.updateMatrix();
      const offsets: number[] = [];
      // Ground from the untouched centre foot, so folded side faces cannot
      // lift the whole escarpment back above the surrounding terrain.
      for (const vertex of footingVertices) {
        sample.fromBufferAttribute(position, vertex).applyMatrix4(dummy.matrix);
        offsets.push(terrainHeight(sample.x, sample.z) - sample.y);
      }
      offsets.sort((a, b) => a - b);
      const terrainOffset = (offsets[Math.floor((offsets.length - 1) * .15)] ?? 0) - .15;
      dummy.position.y = terrainOffset;
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      for (let vertex = 0; vertex < position.count; vertex += 1) {
        sample.fromBufferAttribute(position, vertex).applyMatrix4(dummy.matrix);
        minimumRadialDistance = Math.min(minimumRadialDistance, Math.hypot(sample.x, sample.z));
      }
    }
    if (minimumRadialDistance < 44.5) console.warn(`[RockEscarpments] nearest transformed vertex is ${minimumRadialDistance.toFixed(2)}m from origin`);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    registerRevealMaterial?.(material);
    root.add(mesh);
    generated = mesh;
  }, undefined, () => {
    // The basin remains usable when the optional authored asset fails.
  });

  return {dispose};
}
