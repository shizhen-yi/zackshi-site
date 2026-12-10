import {IcosahedronGeometry, type BufferGeometry} from 'three';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';

export type BasinRockGeometry<T = BufferGeometry> = {hero: T; companions: T};

export function prepareBasinRocks(): BasinRockGeometry {
  return {hero: rockGeometry(4), companions: rockGeometry(3)};
}

function rockGeometry(detail: number) {
  const sphere = new IcosahedronGeometry(1, detail);
  sphere.deleteAttribute('normal');
  const geometry = mergeVertices(sphere);
  const positions = geometry.getAttribute('position');
  for (let index = 0; index < positions.count; index++) {
    const x = positions.getX(index), y = positions.getY(index), z = positions.getZ(index);
    const shape = 1 + .12 * Math.sin(x * 9.2 + y * 4.1) * Math.cos(z * 7.1)
      + .055 * Math.sin(x * 23 + z * 16 + y * 11);
    positions.setXYZ(index, x * shape, y * shape, z * shape);
  }
  geometry.computeVertexNormals();
  return geometry;
}
