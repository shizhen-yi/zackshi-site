import type {PlaneGeometry} from 'three';

// The paving sits just above the rendered soil.
export const BASIN_INSET = .025;

export function createWalkingHeight(surface: (x:number, z:number) => number) {
  return (x:number, z:number) => surface(x,z) + BASIN_INSET;
}

/** Sample the two actual rendered triangles in a basin grid cell, in world XZ. */
export function createBasinHeightSampler(geometry: PlaneGeometry) {
  const {width, height, widthSegments, heightSegments} = geometry.parameters;
  const positions = geometry.getAttribute('position');
  const stride = widthSegments + 1;
  return (x: number, z: number): number => {
    if (Math.abs(x) > width / 2 || Math.abs(z) > height / 2) return NaN;
    const u = (x / width + .5) * widthSegments;
    const v = (z / height + .5) * heightSegments;
    const column = Math.min(Math.floor(u), widthSegments - 1);
    const row = Math.min(Math.floor(v), heightSegments - 1);
    const index = row * stride + column;
    const dx = u - column, dz = v - row;
    const right = positions.getY(index + 1), below = positions.getY(index + stride);
    if (dx + dz <= 1) {
      return positions.getY(index) * (1 - dx - dz) + right * dx + below * dz;
    }
    return right * (1 - dz) + below * (1 - dx) + positions.getY(index + stride + 1) * (dx + dz - 1);
  };
}
