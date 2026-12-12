import * as THREE from 'three';

const TILE_COLUMNS = 24;
const TILE_ROWS = 12;

export type TerrainTileBounds = readonly {
  min: [number,number,number];
  max: [number,number,number];
  firstRow: number;
  endRow: number;
  firstColumn: number;
  endColumn: number;
}[];

/** Only the bounds go through the worker message. The canonical index stays shared. */
export function prepareTerrainTileBounds(geometry: THREE.BufferGeometry, columns: number, rows: number): TerrainTileBounds | undefined {
  const positions = geometry.getAttribute('position');
  const rowWidth = columns + 1;
  if (!positions || positions.count !== rowWidth * (rows + 1) || geometry.index?.count !== columns * rows * 6) return;
  const tiles: TerrainTileBounds[number][] = [];
  const point = new THREE.Vector3(), bounds = new THREE.Box3();
  for (let firstRow = 0; firstRow < rows; firstRow += TILE_ROWS) {
    const endRow = Math.min(rows, firstRow + TILE_ROWS);
    for (let firstColumn = 0; firstColumn < columns; firstColumn += TILE_COLUMNS) {
      const endColumn = Math.min(columns, firstColumn + TILE_COLUMNS);
      bounds.makeEmpty();
      for (let row = firstRow; row <= endRow; row++) {
        for (let column = firstColumn; column <= endColumn; column++) {
          bounds.expandByPoint(point.fromBufferAttribute(positions, row * rowWidth + column));
        }
      }
      bounds.expandByScalar(.02);
      tiles.push({min:bounds.min.toArray(),max:bounds.max.toArray(),firstRow,endRow,firstColumn,endColumn});
    }
  }
  return tiles;
}

export function createTerrainTileDraw(mesh: THREE.Mesh, columns: number, prepared: TerrainTileBounds) {
  const full = mesh.geometry;
  const source = full.index?.array;
  if (mesh.castShadow || !(source instanceof Uint16Array || source instanceof Uint32Array)) return;
  const tiles = prepared.map(tile=>({
    ...tile,
    bounds: new THREE.Box3(new THREE.Vector3(...tile.min),new THREE.Vector3(...tile.max)),
    count: (tile.endRow-tile.firstRow)*(tile.endColumn-tile.firstColumn)*6,
  }));
  const coverage = new Uint8Array(tiles.length);
  const clip = new THREE.Matrix4();
  const padding = new THREE.Matrix4().makeScale(.86,.91,1);
  const paddedClip = new THREE.Matrix4();
  const frustum = new THREE.Frustum(), paddedFrustum = new THREE.Frustum();
  let compact: THREE.BufferGeometry | undefined;
  let index: THREE.BufferAttribute | undefined;
  let visibleAtBuild = 0;

  return {
    draw(camera: THREE.Camera, draw: () => void) {
      mesh.updateWorldMatrix(true,false);
      clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
      frustum.setFromProjectionMatrix(clip,camera.coordinateSystem,camera.reversedDepth);
      let visibleCount = 0, uncovered = false;
      for (let i = 0; i < tiles.length; i++) {
        if (!frustum.intersectsBox(tiles[i].bounds)) continue;
        visibleCount += tiles[i].count;
        uncovered ||= !coverage[i];
      }
      const {start,count} = full.drawRange;
      if (!visibleCount) {
        // Keep the callback alive: it also draws the mountain and other layers.
        // Hide only this mesh for the duration, since its geometry can be shared
        // with the prepared landscape and must not inherit a zero draw range.
        const wasVisible = mesh.visible;
        mesh.visible = false;
        try { draw(); }
        finally { mesh.visible = wasVisible; }
        return;
      }
      if (visibleCount === source.length || start !== 0 || count < source.length) {
        draw();
        return;
      }
      if (!compact || !index) {
        compact = new THREE.BufferGeometry();
        for (const [name,attribute] of Object.entries(full.attributes)) compact.setAttribute(name,attribute);
        compact.boundingSphere = full.boundingSphere;
        index = new THREE.BufferAttribute(
          source instanceof Uint32Array ? new Uint32Array(source.length) : new Uint16Array(source.length),1,
        ).setUsage(THREE.DynamicDrawUsage);
        compact.setIndex(index);
      }
      if (uncovered || visibleCount < visibleAtBuild*.75) {
        paddedClip.multiplyMatrices(padding,clip);
        paddedFrustum.setFromProjectionMatrix(paddedClip,camera.coordinateSystem,camera.reversedDepth);
        let offset = 0;
        for (let i = 0; i < tiles.length; i++) {
          const {bounds,firstRow,endRow,firstColumn,endColumn} = tiles[i];
          coverage[i] = Number(paddedFrustum.intersectsBox(bounds) || frustum.intersectsBox(bounds));
          if (!coverage[i]) continue;
          for (let row = firstRow; row < endRow; row++) {
            const first = (row*columns+firstColumn)*6, end = (row*columns+endColumn)*6;
            index.array.set(source.subarray(first,end),offset);
            offset += end-first;
          }
        }
        visibleAtBuild = visibleCount;
        index.clearUpdateRanges();
        index.addUpdateRange(0,offset);
        index.needsUpdate = true;
        compact.setDrawRange(0,offset);
      }
      if (compact.drawRange.count === source.length) { draw(); return; }
      mesh.geometry = compact;
      try { draw(); }
      finally { mesh.geometry = full; }
    },
    dispose() { compact?.dispose(); },
  };
}
