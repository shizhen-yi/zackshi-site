export type TrailSample = {x: number; z: number};
export type TrailNeighborhood = {
  nearestDelta(x: number, z: number): {dx: number; dz: number; squared: number};
  nearestSquared(x: number, z: number): number;
};

/** Numeric two-level buckets for route samples and their 3x3 query neighborhoods. */
export function createTrailNeighborhood<T extends TrailSample>(
  samples: readonly T[],
  cellSize: number,
): TrailNeighborhood {
  if (!Number.isFinite(cellSize) || cellSize <= 0) {
    throw new Error('cellSize must be positive');
  }

  const cells = new Map<number, Map<number, T[]>>();
  const cell = (value: number) => Math.floor(value / cellSize);

  for (const sample of samples) {
    const cx = cell(sample.x);
    const cz = cell(sample.z);
    let row = cells.get(cx);
    if (!row) cells.set(cx, row = new Map());
    let bucket = row.get(cz);
    if (!bucket) row.set(cz, bucket = []);
    bucket.push(sample);
  }

  // Append occupied buckets in x/z order, matching the original nine-cell scan
  // even when two samples are at the same distance.
  const neighborhoods = new Map<number, Map<number, T[]>>();
  const ascending = (a: number, b: number) => a - b;
  for (const cx of [...cells.keys()].sort(ascending)) {
    const row = cells.get(cx)!;
    for (const cz of [...row.keys()].sort(ascending)) {
      const samplesInCell = row.get(cz)!;
      for (let x = cx - 1; x <= cx + 1; x += 1) {
        let queryRow = neighborhoods.get(x);
        if (!queryRow) neighborhoods.set(x, queryRow = new Map());
        for (let z = cz - 1; z <= cz + 1; z += 1) {
          let nearby = queryRow.get(z);
          if (!nearby) queryRow.set(z, nearby = []);
          for (const sample of samplesInCell) nearby.push(sample);
        }
      }
    }
  }

  const nearestDelta = (x: number, z: number) => {
    const nearby = neighborhoods.get(cell(x))?.get(cell(z));
    let squared = Infinity;
    let dx = 0;
    let dz = 0;
    for (const sample of nearby ?? []) {
      const sampleDx = x - sample.x;
      const sampleDz = z - sample.z;
      const distance = sampleDx * sampleDx + sampleDz * sampleDz;
      if (distance < squared) {
        squared = distance;
        dx = sampleDx;
        dz = sampleDz;
      }
    }
    return {dx, dz, squared};
  };

  return {
    nearestDelta,
    nearestSquared: (x, z) => nearestDelta(x, z).squared,
  };
}
