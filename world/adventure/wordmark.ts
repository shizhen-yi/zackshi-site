import outlines from './wordmark-outline.json';

// Each scanline begins with y, followed by (x, length) pairs. Visiting covered
// pixels in paint order preserves the original seeded particle distribution.
function glyphCoordinates(mask: typeof outlines.horizontal, xScale: number, yScale: number) {
  const coordinates = new Float32Array(mask.coveredPixels * 2);
  let offset = 0;
  for (const row of mask.rows) {
    const y = (1 - row[0] / mask.height * 2) * yScale + .6;
    for (let run = 1; run < row.length; run += 2) {
      const end = row[run] + row[run + 1];
      for (let column = row[run]; column < end; column++) {
        coordinates[offset++] = (column / mask.width * 2 - 1) * xScale;
        coordinates[offset++] = y;
      }
    }
  }
  return coordinates;
}

/**
 * Bake a small, stable material cue for each covered glyph pixel.  The first
 * channel is a normalized inside distance (the bevel width is eight pixels),
 * while the second is the signed projection of the local edge normal onto a
 * soft up/right key light.  This is deliberately computed from the source
 * mask, not from the seeded particle positions, so the old distribution and
 * depth remain byte-for-byte stable.
 */
function glyphEngraving(mask: typeof outlines.horizontal): Float32Array {
  const width = mask.width;
  let minX = width, minY = mask.height, maxX = 0, maxY = 0;
  for (const row of mask.rows) {
    const y = row[0];
    for (let run = 1; run < row.length; run += 2) {
      const start = row[run];
      const end = start + row[run + 1];
      minX = Math.min(minX, start);
      maxX = Math.max(maxX, end - 1);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  // An empty one-pixel border is part of the distance field, including where
  // the top or baseline of a letter coincides with the exact bounds.
  minX--; minY--;
  const cropWidth = maxX - minX + 2;
  const cropHeight = maxY - minY + 2;
  const size = cropWidth * cropHeight;
  const covered = new Uint8Array(size);
  for (const row of mask.rows) {
    const y = row[0] - minY;
    for (let run = 1; run < row.length; run += 2) {
      covered.fill(1, y * cropWidth + row[run] - minX, y * cropWidth + row[run] - minX + row[run + 1]);
    }
  }
  // A two-pass chamfer distance is enough for a sub-pixel bevel cue and keeps
  // startup work linear in the baked mask rather than per particle.
  const distance = new Uint16Array(size);
  for (let index = 0; index < size; index += 1) if (covered[index]) distance[index] = 0xffff;
  for (let y = 0; y < cropHeight; y += 1) {
    for (let x = 0; x < cropWidth; x += 1) {
      const index = y * cropWidth + x;
      if (!covered[index]) continue;
      let value = distance[index];
      if (x) value = Math.min(value, distance[index - 1] + 3);
      if (y) value = Math.min(value, distance[index - cropWidth] + 3);
      if (x && y) value = Math.min(value, distance[index - cropWidth - 1] + 4);
      if (x + 1 < cropWidth && y) value = Math.min(value, distance[index - cropWidth + 1] + 4);
      distance[index] = value;
    }
  }
  for (let y = cropHeight - 1; y >= 0; y -= 1) {
    for (let x = cropWidth - 1; x >= 0; x -= 1) {
      const index = y * cropWidth + x;
      if (!covered[index]) continue;
      let value = distance[index];
      if (x + 1 < cropWidth) value = Math.min(value, distance[index + 1] + 3);
      if (y + 1 < cropHeight) value = Math.min(value, distance[index + cropWidth] + 3);
      if (x + 1 < cropWidth && y + 1 < cropHeight) value = Math.min(value, distance[index + cropWidth + 1] + 4);
      if (x && y + 1 < cropHeight) value = Math.min(value, distance[index + cropWidth - 1] + 4);
      distance[index] = value;
    }
  }
  const result = new Float32Array(mask.coveredPixels * 2);
  const lightX = .34;
  const lightY = -.94; // image-space y grows downward; light comes from above.
  let offset = 0;
  for (const row of mask.rows) {
    const y = row[0] - minY;
    for (let run = 1; run < row.length; run += 2) {
      const start = row[run] - minX;
      const end = start + row[run + 1];
      for (let x = start; x < end; x += 1) {
        const index = y * cropWidth + x;
        const inside = Math.min(1, Math.max(0, distance[index] - 3) / 24);
        const left = x ? distance[index - 1] : 0;
        const right = x + 1 < cropWidth ? distance[index + 1] : 0;
        const up = y ? distance[index - cropWidth] : 0;
        const down = y + 1 < cropHeight ? distance[index + cropWidth] : 0;
        // Distance rises toward the interior; negate its gradient for the
        // outward bevel normal used by the key-light projection.
        const nx = left - right;
        const ny = up - down;
        const length = Math.hypot(nx, ny);
        result[offset++] = inside;
        result[offset++] = length > 0 ? Math.max(-1, Math.min(1, (nx * lightX + ny * lightY) / length)) : 0;
      }
    }
  }
  return result;
}

/** Populate the two GPU attributes directly. The Z coordinate of each particle
 * already contains its seeded depth and must survive the name preparation. */
export function fillWordmarkHomes(positions: Float32Array, portraits: Float32Array, engraving?: Float32Array, fineGrains = false) {
  const {horizontal, vertical} = outlines;
  const wide = glyphCoordinates(horizontal, 8, 4.5);
  const tall = glyphCoordinates(vertical, 5.2, 5.2);
  const wideEngraving = engraving ? glyphEngraving(horizontal) : undefined;
  if (engraving && engraving.length !== positions.length / 3 * 2) throw new Error('Engraving requires two values per particle');
  let seed = 61723;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  for (let p = 0, t = 0; p < positions.length; p += 3, t += 2) {
    const h = Math.floor(random() * horizontal.coveredPixels) * 2;
    const v = Math.floor(random() * vertical.coveredPixels) * 2;
    positions[p] = wide[h];
    positions[p + 1] = wide[h + 1];
    if (fineGrains) {
      // Scatter repeated samples within a covered pixel to keep the turning
      // name from revealing the baked sampling grid.
      positions[p] += (random() - .5) * 16 / horizontal.width;
      positions[p + 1] += (random() - .5) * 9 / horizontal.height;
    }
    portraits[t] = tall[v];
    portraits[t + 1] = tall[v + 1];
    if (engraving && wideEngraving) {
      engraving[(p / 3) * 2] = wideEngraving[h];
      engraving[(p / 3) * 2 + 1] = wideEngraving[h + 1];
    }
  }
}

export type WordmarkBuffers = {
  names: Float32Array;
  portraits: Float32Array;
  engraving: Float32Array;
  seeds: Float32Array;
  fineGrains: boolean;
};

export function buildWordmarkBuffers(count: number, fineGrains: boolean): WordmarkBuffers {
  const names = new Float32Array(count * 3);
  const portraits = new Float32Array(count * 2);
  const engraving = new Float32Array(count * 2);
  const seeds = new Float32Array(count);
  let seed = 61723;
  const random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  for (let i = 0; i < count; i++) {
    names[i * 3 + 2] = (random() - .5) * .12;
    seeds[i] = random();
  }
  fillWordmarkHomes(names, portraits, engraving, fineGrains);
  return {names, portraits, engraving, seeds, fineGrains};
}
