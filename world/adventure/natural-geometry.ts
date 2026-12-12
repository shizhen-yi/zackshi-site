import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

/** Use the same attributes on sculpted surfaces and tinted primitives so
 * they can share one draw call when assembled. */
export function coloredSurface(positions: number[], colors: number[], uv: number[], indices: number[]) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function tint(geometry: THREE.BufferGeometry, color: string) {
  const rgb = new THREE.Color(color);
  const colors = new Float32Array(geometry.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** Takes ownership of the temporary parts. */
export function mergeParts(parts: THREE.BufferGeometry[]) {
  try {
    return mergeGeometries(parts);
  } finally {
    for (const part of parts) part.dispose();
  }
}
