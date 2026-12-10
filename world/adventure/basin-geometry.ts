import * as THREE from 'three';
import {ImprovedNoise} from 'three/addons/math/ImprovedNoise.js';
import {terrainHeight} from './terrain';

export function buildBasinGeometry() {
  const geometry = new THREE.PlaneGeometry(180, 180, 240, 240);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const a = new THREE.Color('#9caaa9');
  const b = new THREE.Color('#d2d4c7');
  const color = new THREE.Color();
  const geologyNoise = new ImprovedNoise();
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z) - 0.025);
    const slope = Math.min(1, Math.abs(terrainHeight(x + 0.4, z) - terrainHeight(x - 0.4, z)) * 0.6);
    const geology = geologyNoise.noise(x * 0.026, z * 0.026, 11.7) * 0.56
      + geologyNoise.noise(x * 0.071, z * 0.071, 29.3) * 0.29
      + geologyNoise.noise(x * 0.19, z * 0.19, 53.1) * 0.15;
    color.copy(a).lerp(b, Math.max(0, Math.min(1, 0.42 + slope * 0.35 + geology * 0.85))
      + (Math.sin(x * 1.7 + z * 0.8) + 1) * 0.012);
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
