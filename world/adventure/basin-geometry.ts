import * as THREE from 'three';
import {ImprovedNoise} from 'three/addons/math/ImprovedNoise.js';
import {BASIN_INSET} from './basin-height';
import {terrainHeight} from './terrain';

export function buildBasinGrid() {
  const geometry = new THREE.PlaneGeometry(180, 180, 240, 240);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, terrainHeight(pos.getX(i), pos.getZ(i)) - BASIN_INSET);
  }
  return geometry;
}

export function buildBasinGeometry() {
  const geometry = buildBasinGrid();
  const pos = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const colors = new Float32Array(pos.count * 3);
  const a = new THREE.Color('#9caaa9');
  const b = new THREE.Color('#d2d4c7');
  const color = new THREE.Color();
  const shale = new THREE.Color('#526474'), ochre = new THREE.Color('#b4a683');
  const geologyNoise = new ImprovedNoise();
  const stride = geometry.parameters.widthSegments + 1;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const geology = geologyNoise.noise(x * 0.026, z * 0.026, 11.7) * 0.56
      + geologyNoise.noise(x * 0.071, z * 0.071, 29.3) * 0.29
      + geologyNoise.noise(x * 0.19, z * 0.19, 53.1) * 0.15;
    const radius = Math.hypot(x,z);
    if (radius > 50 && radius < 86) {
      // Unroll the steep inner wall into the existing rock UVs. Extend
      // them over the back slope so the normal map never folds over.
      const stretch = 10 * THREE.MathUtils.smoothstep(radius,51,61)
        * (1 - THREE.MathUtils.smoothstep(radius,65,86)) / (radius * 180);
      uv.setXY(i,uv.getX(i)+x*stretch,uv.getY(i)-z*stretch);
      const bed = geologyNoise.noise(x*.19,z*.19,pos.getY(i)*.44);
      color.copy(shale).lerp(ochre,THREE.MathUtils.clamp(.33 + geology + .8*bed,0,1));
      // Bake recesses between the ribs into the same vertex colors.
      const neighbours = pos.getY(i-1) + pos.getY(i+1) + pos.getY(i-stride) + pos.getY(i+stride);
      const bevel = pos.getY(i) - neighbours * .25;
      color.multiplyScalar(.42 + 1.06 * THREE.MathUtils.smoothstep(bevel,-.5,.55));
    } else {
      const slope = Math.min(1, Math.abs(terrainHeight(x + 0.4, z) - terrainHeight(x - 0.4, z)) * 0.6);
      color.copy(a).lerp(b, Math.max(0, Math.min(1, 0.42 + slope * 0.35 + geology * 0.85))
        + (Math.sin(x * 1.7 + z * 0.8) + 1) * 0.012);
    }
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
