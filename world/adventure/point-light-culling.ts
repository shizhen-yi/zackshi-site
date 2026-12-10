import * as THREE from 'three';

const POINT_BLOCK_START = '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )';
const SPOT_BLOCK_START = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )';
const DIRECT_CALL = /([ \t]*)RE_Direct\(\s*directLight,\s*geometryPosition,\s*geometryNormal,\s*geometryViewDir,\s*geometryClearcoatNormal,\s*material,\s*reflectedLight\s*\);/;
const POINT_LOOP = /(pointLight = pointLights\[ i \];)([\s\S]*?)(\n\t}\n\t#pragma unroll_loop_end)/;
const installed = new WeakSet<THREE.Material>();

function guardPointDirect(shaderSource: string): string | undefined {
  const start = shaderSource.indexOf(POINT_BLOCK_START);
  if (start < 0) return undefined;
  const end = shaderSource.indexOf(SPOT_BLOCK_START, start + POINT_BLOCK_START.length);
  if (end < 0) return undefined;
  const pointBlock = shaderSource.slice(start, end);
  const match = pointBlock.match(DIRECT_CALL);
  if (!match || pointBlock.includes('point-light-culling-v2')) return undefined;
  const indent = match[1];
  const guarded = `${indent}if ( directLight.visible ) {\n${indent}\t${match[0].slice(indent.length)}\n${indent}}`;
  // r184's finite-distance attenuation is zero at and beyond the cutoff.
  // Leave unbounded lights and all contributing samples on Three's path.
  const ranged = pointBlock.replace(DIRECT_CALL, guarded).replace(POINT_LOOP, `$1
    // point-light-culling-v2
    {
      vec3 pointOffset = pointLight.position - geometryPosition;
      if ( pointLight.distance <= 0.0 || dot( pointOffset, pointOffset ) < pointLight.distance * pointLight.distance ) {
        $2
      }
    }$3`);
  return `${shaderSource.slice(0, start)}${ranged}${shaderSource.slice(end)}`;
}

function guardShaderFragment(fragmentShader: string): string | undefined {
  const include = '#include <lights_fragment_begin>';
  if (fragmentShader.includes(include)) {
    const guardedChunk = guardPointDirect(THREE.ShaderChunk.lights_fragment_begin);
    if (guardedChunk === undefined) return undefined;
    return fragmentShader.replace(include, guardedChunk);
  }
  return guardPointDirect(fragmentShader);
}

function installMaterial(material: THREE.Material): boolean {
  if (!(material instanceof THREE.MeshStandardMaterial) || installed.has(material)) return false;
  installed.add(material);
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    const fragment = guardShaderFragment(shader.fragmentShader);
    if (fragment !== undefined) shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `${previousKey}-point-light-culling-v2`;
  material.needsUpdate = true;
  return true;
}

/** Skip out-of-range and zero-contribution point lights on Standard/Physical materials. */
export function installPointLightCulling(root: THREE.Object3D): number {
  let count = 0;
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) if (installMaterial(material)) count += 1;
  });
  return count;
}
