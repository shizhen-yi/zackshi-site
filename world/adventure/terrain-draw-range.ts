import * as THREE from 'three';

const ROWS_PER_STRIP = 12;

export type TerrainDrawStrips = readonly {
  min: [number,number,number];
  max: [number,number,number];
  first: number;
  end: number;
}[];

export function prepareTerrainDrawStrips(geometry: THREE.BufferGeometry, columns: number, rows: number): TerrainDrawStrips | undefined {
  const positions = geometry.getAttribute('position');
  const rowWidth = columns + 1;
  const indicesPerRow = columns * 6;
  if (positions.count !== rowWidth * (rows + 1) || geometry.index?.count !== indicesPerRow * rows) return;

  const strips: TerrainDrawStrips[number][] = [];
  const point = new THREE.Vector3();
  for (let first = 0; first < rows; first += ROWS_PER_STRIP) {
    const end = Math.min(rows, first + ROWS_PER_STRIP);
    const bounds = new THREE.Box3();
    for (let vertex = first * rowWidth; vertex < (end + 1) * rowWidth; vertex++) {
      bounds.expandByPoint(point.fromBufferAttribute(positions, vertex));
    }
    // Leave a small margin at the GPU clipping planes.
    bounds.expandByScalar(.02);
    strips.push({min:bounds.min.toArray(),max:bounds.max.toArray(),first:first*indicesPerRow,end:end*indicesPerRow});
  }
  return strips;
}

/** Select one contiguous draw range from the original row-major heightfield. */
export function createTerrainDrawRange(mesh: THREE.Mesh, columns: number, rows: number, prepared?: TerrainDrawStrips) {
  const geometry = mesh.geometry;
  const data = prepared ?? prepareTerrainDrawStrips(geometry,columns,rows);
  if (!data) return;
  const strips = data.map(({min,max,first,end})=>({
    bounds:new THREE.Box3(new THREE.Vector3(...min),new THREE.Vector3(...max)),first,end,
  }));
  const clipFromTerrain = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  return (camera: THREE.Camera, draw: () => void) => {
    mesh.updateWorldMatrix(true, false);
    clipFromTerrain.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(clipFromTerrain, camera.coordinateSystem, camera.reversedDepth);
    let first = Infinity, end = -Infinity;
    for (const strip of strips) {
      if (!frustum.intersectsBox(strip.bounds)) continue;
      first = Math.min(first, strip.first);
      end = Math.max(end, strip.end);
    }
    const {start, count} = geometry.drawRange;
    const visibleStart = Math.max(start, first);
    const visibleCount = Math.max(0, Math.min(start + count, end) - visibleStart);
    geometry.setDrawRange(visibleCount ? visibleStart : start, visibleCount);
    try { draw(); }
    finally { geometry.setDrawRange(start, count); }
  };
}
