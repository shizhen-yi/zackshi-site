/** Shared, renderer-independent layout facts for the decorative arches. */

export type ArchitecturalArchPlacement = {
  x: number;
  z: number;
  rotation: number;
  scale?: number;
};

export type ArchitecturalFoot = {
  x: number;
  z: number;
  side: -1 | 1;
};

export type ArchitecturalPillarCollider = ArchitecturalFoot & {
  r: number;
  height: number;
  baseY: number;
};

export type TerrainSampler = (x: number, z: number) => number;
export type XZ = {x: number; z: number};
export type Route = readonly (readonly [number, number])[];
export type LayoutKeepout = XZ & {radius: number; id?: string};

export const ARCH_PLACEMENTS = [
  {x: -8, z: 4, rotation: -.2, scale: .84},
  {x: 8, z: -32, rotation: .7, scale: .62},
] as const satisfies readonly ArchitecturalArchPlacement[];

// The brass ring and the silver seam are surveyed in the arch's local space.
export const ARCH_INLAY = {
  ringRadius: 2.8, ringHeight: 4.7,
  crownRadius: 3.38, crownHeight: 8.25, crownFace: .635,
} as const;

export const ARCH_PILLAR_HALF_SPAN = 3.7;
export const ARCH_FOUNDATION_HALF_WIDTH = 1.125;
export const ARCH_FOUNDATION_HALF_DEPTH = .95;
export const ARCH_PILLAR_RADIUS = .92;
export const ARCH_HEIGHT = 8.4;
export const ARCH_BASE_OFFSET = .03;
// makeArch applies this authored group scale to the complete masonry asset.
// Keep collision and placement math in the same world-space envelope; using
// only placement.scale leaves the rendered feet and skirts 30% farther out.
export const ARCH_GROUP_SCALE = 1.3;

function placementScale(placement: ArchitecturalArchPlacement) {
  const authored = Number.isFinite(placement.scale) && placement.scale! > 0 ? placement.scale! : 1;
  return authored * ARCH_GROUP_SCALE;
}

function localToWorld(placement: ArchitecturalArchPlacement, x: number, z: number): XZ {
  const c = Math.cos(placement.rotation), s = Math.sin(placement.rotation);
  return {x: placement.x + x * c + z * s, z: placement.z - x * s + z * c};
}

/** Return the two pillar centres using the same positive-Y rotation as Three. */
export function architecturalFootPositions(placement: ArchitecturalArchPlacement): ArchitecturalFoot[] {
  const scale = placementScale(placement);
  return ([-1, 1] as const).map(side => {
    const point = localToWorld(placement, side * ARCH_PILLAR_HALF_SPAN * scale, 0);
    return {...point, side};
  });
}

/**
 * The group has one level baseY. Sample each foundation centre and its four
 * corners so the uphill foot is not buried when the terrain gains a slope.
 */
export function architecturalBaseY(
  placement: ArchitecturalArchPlacement,
  terrainHeight: TerrainSampler,
  offset = ARCH_BASE_OFFSET,
): number {
  const scale = placementScale(placement);
  let highest = -Infinity;
  for (const foot of architecturalFootPositions(placement)) {
    for (const x of [-ARCH_FOUNDATION_HALF_WIDTH, 0, ARCH_FOUNDATION_HALF_WIDTH]) {
      for (const z of [-ARCH_FOUNDATION_HALF_DEPTH, 0, ARCH_FOUNDATION_HALF_DEPTH]) {
        const sample = localToWorld(placement, (foot.side * ARCH_PILLAR_HALF_SPAN + x) * scale, z * scale);
        highest = Math.max(highest, terrainHeight(sample.x, sample.z));
      }
    }
  }
  return highest + offset;
}

/** Both pillars share the group top; only their skirts follow local ground. */
export function architecturalPillarColliders(
  placement: ArchitecturalArchPlacement,
  terrainHeight: TerrainSampler,
): ArchitecturalPillarCollider[] {
  const scale = placementScale(placement);
  const baseY = architecturalBaseY(placement, terrainHeight);
  return architecturalFootPositions(placement).map(foot => ({
    ...foot,
    r: ARCH_PILLAR_RADIUS * scale,
    baseY,
    height: baseY + ARCH_HEIGHT * scale,
  }));
}

/** Low foundation skirts are wider than the columns, and may stand above
 * the downhill ground. Keep their solid footprint separate from the tall
 * pillar so both walking and camera collision match the rendered masonry. */
export function architecturalFoundationColliders(
  placement: ArchitecturalArchPlacement,
  terrainHeight: TerrainSampler,
): ArchitecturalPillarCollider[] {
  const scale = placementScale(placement);
  const baseY = architecturalBaseY(placement, terrainHeight);
  return architecturalFootPositions(placement).map(foot => ({
    ...foot,
    r: Math.hypot(ARCH_FOUNDATION_HALF_WIDTH, ARCH_FOUNDATION_HALF_DEPTH) * scale,
    baseY,
    height: baseY + .43 * scale,
  }));
}

function distanceToSegment(point: XZ, a: readonly [number, number], b: readonly [number, number]): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared === 0) return Math.hypot(point.x - a[0], point.z - a[1]);
  const t = Math.max(0, Math.min(1, ((point.x - a[0]) * dx + (point.z - a[1]) * dz) / lengthSquared));
  return Math.hypot(point.x - (a[0] + t * dx), point.z - (a[1] + t * dz));
}

function distanceToRoutes(point: XZ, routes: readonly Route[]): number {
  let nearest = Infinity;
  for (const route of routes) {
    for (let i = 1; i < route.length; i += 1) nearest = Math.min(nearest, distanceToSegment(point, route[i - 1], route[i]));
  }
  return nearest;
}

export type ArchitecturalLayoutConflict = {
  arch: number;
  foot: -1 | 1;
  kind: 'route' | 'keepout';
  id?: string;
  distance: number;
  required: number;
};

/**
 * Geometry-only safety check used by tests and integration code. It does not
 * import terrain, routes, or project data, avoiding a dependency cycle.
 */
export function findArchitecturalLayoutConflicts(
  placements: readonly ArchitecturalArchPlacement[],
  options: {
    routes?: readonly Route[];
    keepouts?: readonly LayoutKeepout[];
    playerRadius?: number;
  } = {},
): ArchitecturalLayoutConflict[] {
  const playerRadius = options.playerRadius ?? .42;
  const conflicts: ArchitecturalLayoutConflict[] = [];
  placements.forEach((placement, arch) => {
    const scale = placementScale(placement);
    const required = Math.hypot(ARCH_FOUNDATION_HALF_WIDTH * scale, ARCH_FOUNDATION_HALF_DEPTH * scale) + playerRadius;
    for (const foot of architecturalFootPositions(placement)) {
      if (options.routes) {
        const distance = distanceToRoutes(foot, options.routes);
        if (distance < required) conflicts.push({arch, foot: foot.side, kind: 'route', distance, required});
      }
      for (const keepout of options.keepouts ?? []) {
        const distance = Math.hypot(foot.x - keepout.x, foot.z - keepout.z);
        const keepoutRequired = keepout.radius + required;
        if (distance < keepoutRequired) conflicts.push({arch, foot: foot.side, kind: 'keepout', id: keepout.id, distance, required: keepoutRequired});
      }
    }
  });
  return conflicts;
}
