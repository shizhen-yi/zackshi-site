export type CameraPoint = {x: number; y: number; z: number};
export type CameraSolid = {x: number; z: number; r: number; height: number; fadesInForeground?: boolean};

const EPSILON = 1e-9;
const GROUND_STEP = .2;
const HIT_MARGIN_METRES = .03;
export const CAMERA_VISIBLE_DISTANCE = 2.1;

function finitePoint(point: CameraPoint) {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

function finiteSolid(solid: CameraSolid) {
  return Number.isFinite(solid.x) && Number.isFinite(solid.z)
    && Number.isFinite(solid.r) && Number.isFinite(solid.height) && solid.r >= 0;
}

function groundUnsafeXYZ(x: number, y: number, z: number, groundHeight: (x: number, z: number) => number, clearance: number) {
  const ground = groundHeight(x, z);
  return Number.isFinite(ground) && y < ground + clearance;
}

/**
 * Returns the safe fraction along origin -> desired. A value below one means
 * the camera must stop before the first solid or terrain intersection.
 * Solids are horizontal cylinders capped by their authored height.
 */
export function cameraClearanceFraction(
  origin: CameraPoint,
  desired: CameraPoint,
  solids: readonly CameraSolid[],
  groundHeight: (x: number, z: number) => number,
  clearance = .24,
): number {
  if (!finitePoint(origin) || !finitePoint(desired) || typeof groundHeight !== 'function') return 0;
  const margin = Number.isFinite(clearance) ? Math.max(0, clearance) : .24;
  const dx = desired.x - origin.x, dy = desired.y - origin.y, dz = desired.z - origin.z;
  const pathLength = Math.hypot(dx, dy, dz);
  if (pathLength <= EPSILON) return groundUnsafeXYZ(origin.x, origin.y, origin.z, groundHeight, margin) ? 0 : 1;

  let firstHit = 1;
  const consider = (hit: number) => {
    if (!Number.isFinite(hit)) return;
    firstHit = Math.min(firstHit, Math.max(0, Math.min(1, hit)));
  };

  // Sample terrain at no more than 20 cm intervals, then binary-refine the
  // first transition. This catches narrow rises that a coarse ray sample misses.
  const groundSteps = Math.max(1, Math.ceil(pathLength / GROUND_STEP));
  let previous = 0;
  let previousUnsafe = groundUnsafeXYZ(origin.x, origin.y, origin.z, groundHeight, margin);
  if (previousUnsafe) consider(0);
  for (let step = 1; step <= groundSteps && firstHit > 0; step += 1) {
    const t = step / groundSteps;
    const unsafe = groundUnsafeXYZ(origin.x + dx * t, origin.y + dy * t, origin.z + dz * t, groundHeight, margin);
    if (unsafe && !previousUnsafe) {
      let low = previous, high = t;
      for (let i = 0; i < 14; i += 1) {
        const mid = (low + high) / 2;
        if (groundUnsafeXYZ(origin.x + dx * mid, origin.y + dy * mid, origin.z + dz * mid, groundHeight, margin)) high = mid; else low = mid;
      }
      consider(high - HIT_MARGIN_METRES / pathLength);
      break;
    }
    previous = t;
    previousUnsafe = unsafe;
  }

  for (const solid of solids) {
    if (solid.fadesInForeground || !finiteSolid(solid)) continue;
    const radius = solid.r + margin;
    const ox = origin.x - solid.x, oz = origin.z - solid.z;
    const a = dx * dx + dz * dz;
    let horizontalStart = 0, horizontalEnd = 1;
    if (a <= EPSILON) {
      if (ox * ox + oz * oz > radius * radius + EPSILON) continue;
    } else {
      const b = 2 * (ox * dx + oz * dz);
      const c = ox * ox + oz * oz - radius * radius;
      const discriminant = b * b - 4 * a * c;
      if (discriminant < -EPSILON) continue;
      const root = Math.sqrt(Math.max(0, discriminant));
      horizontalStart = Math.max(0, (-b - root) / (2 * a));
      horizontalEnd = Math.min(1, (-b + root) / (2 * a));
      if (horizontalEnd < 0 || horizontalStart > 1 || horizontalStart > horizontalEnd + EPSILON) continue;
    }

    // Intersect the horizontal cylinder interval with the portion of the ray
    // below the top cap. The first resulting point is the collision fraction.
    const top = solid.height + margin;
    let verticalStart = 0, verticalEnd = 1;
    if (Math.abs(dy) <= EPSILON) {
      if (origin.y >= top) continue;
    } else if (dy > 0) {
      verticalEnd = Math.min(1, (top - origin.y) / dy);
    } else {
      verticalStart = Math.max(0, (top - origin.y) / dy);
    }
    const hitStart = Math.max(horizontalStart, verticalStart, 0);
    const hitEnd = Math.min(horizontalEnd, verticalEnd, 1);
    if (hitStart <= hitEnd + EPSILON) consider(hitStart - HIT_MARGIN_METRES / pathLength);
  }
  return Math.max(0, Math.min(1, firstHit));
}

export type CameraBoomRecoveryOptions = {
  /** Do not spend extra ray checks while the usable boom is already visible. */
  minVisibleDistance?: number;
  /** Vertical search increment in metres. */
  liftStep?: number;
  /** Maximum additional height to try. */
  maxLift?: number;
  /** Existing fraction for the unmodified endpoint, when the caller has it. */
  baseFraction?: number;
};

/**
 * Finds a usable camera endpoint when a normal third-person boom is occluded.
 *
 * This is deliberately a pure, conservative helper: it first tries a small
 * horizontal shoulder arc, then the existing vertical and shortened-boom
 * fallback. Every endpoint is re-tested against the full ray. If the avatar
 * is itself inside a solid, the original endpoint is returned.
 */
export function recoverCameraBoom(
  origin: CameraPoint,
  desired: CameraPoint,
  solids: readonly CameraSolid[],
  groundHeight: (x: number, z: number) => number,
  clearance = .24,
  options: CameraBoomRecoveryOptions = {},
): CameraPoint {
  if (!finitePoint(origin) || !finitePoint(desired) || typeof groundHeight !== 'function') return desired;
  const minVisibleDistance = Number.isFinite(options.minVisibleDistance)
    ? Math.max(0, options.minVisibleDistance!) : CAMERA_VISIBLE_DISTANCE;
  const liftStep = Number.isFinite(options.liftStep) ? Math.max(.05, options.liftStep!) : .35;
  const maxLift = Number.isFinite(options.maxLift) ? Math.max(0, options.maxLift!) : 4.2;
  const dx = desired.x - origin.x, dy = desired.y - origin.y, dz = desired.z - origin.z;
  const baseLength = Math.hypot(dx, dy, dz);
  const suppliedFraction = options.baseFraction;
  const baseFraction = Number.isFinite(suppliedFraction)
    ? Math.max(0, Math.min(1, suppliedFraction!))
    : cameraClearanceFraction(origin, desired, solids, groundHeight, clearance);
  const baseSafeLength = baseLength * baseFraction;
  // A clear endpoint is already usable. For a blocked endpoint, compare the
  // endpoint's actual boom length rather than the hit point: a six-metre boom
  // that retracts to 0.26m is precisely the case this helper repairs.
  if ((baseLength >= minVisibleDistance && baseSafeLength >= minVisibleDistance) || maxLift <= 0) return desired;

  let best = desired;
  let bestSafeLength = baseSafeLength;
  const consider = (candidate: CameraPoint) => {
    const length = Math.hypot(candidate.x - origin.x, candidate.y - origin.y, candidate.z - origin.z);
    const safeLength = length * cameraClearanceFraction(origin, candidate, solids, groundHeight, clearance);
    if (safeLength > bestSafeLength + HIT_MARGIN_METRES) {
      best = candidate;
      bestSafeLength = safeLength;
    }
    return safeLength;
  };
  // Try small left/right shoulder arcs before changing height or shortening
  // the boom. Each candidate keeps the requested radius and uses the same
  // full analytic collision test as the original endpoint.
  const horizontalLength = Math.hypot(dx, dz);
  if (horizontalLength > EPSILON) {
    const baseAngle = Math.atan2(dz, dx);
    for (const angle of [.14, .28, .46, .68, .9, 1.12]) {
      for (const side of [-1, 1]) {
        const candidateAngle = baseAngle + angle * side;
        const candidate = {
          x: origin.x + Math.cos(candidateAngle) * horizontalLength,
          y: desired.y,
          z: origin.z + Math.sin(candidateAngle) * horizontalLength,
        };
        const candidateLength = Math.hypot(candidate.x - origin.x, candidate.y - origin.y, candidate.z - origin.z);
        const candidateFraction = cameraClearanceFraction(origin, candidate, solids, groundHeight, clearance);
        const candidateSafeLength = candidateLength * candidateFraction;
        // A shoulder candidate is only a composition alternative when it
        // preserves a materially usable boom. Otherwise leave `best` alone
        // so the established vertical/short-boom fallback remains unchanged.
        if (candidateFraction >= 1 - 1e-6 && candidateSafeLength >= minVisibleDistance) return candidate;
      }
    }
  }
  // First preserve the requested horizontal framing and search only upward.
  for (let lift = liftStep; lift <= maxLift + EPSILON; lift += liftStep) {
    if (consider({x: desired.x, y: desired.y + lift, z: desired.z}) >= minVisibleDistance) return best;
  }
  // A nearby high wall can still occlude every full-length ray. Try a small
  // set of shortened booms, from least to most intrusive, while retaining the
  // same bounded vertical search and full collision test for each candidate.
  for (const scale of [.5, .25, .1]) {
    for (let lift = 0; lift <= maxLift + EPSILON; lift += liftStep) {
      const safeLength = consider({x: origin.x + dx * scale, y: desired.y + lift, z: origin.z + dz * scale});
      if (safeLength >= minVisibleDistance) return best;
    }
  }
  return best;
}

/** A short boom at the closest clear angle, used when smoothing crosses a wall. */
export function recoverShortCameraBoom(
  pivot: CameraPoint,
  previousEye: CameraPoint,
  yaw: number,
  solids: readonly CameraSolid[],
  groundHeight: (x: number, z: number) => number,
): CameraPoint | undefined {
  const radius = CAMERA_VISIBLE_DISTANCE;
  const offset = {x: previousEye.x-pivot.x, y: previousEye.y-pivot.y, z: previousEye.z-pivot.z};
  const horizontal = Math.hypot(offset.x, offset.z);
  const azimuth = horizontal > .12 ? Math.atan2(offset.x, offset.z) : yaw;
  const elevation = Math.max(.26, Math.min(1.32, Math.atan2(offset.y, horizontal)));
  let best: CameraPoint | undefined;
  let bestScore = Infinity;
  for (const difference of [0, .24, -.24, .48, -.48, .75, -.75, 1.03, -1.03, 1.32, -1.32, 1.55, -1.55]) {
    const heading = azimuth + difference;
    const fromControl = Math.acos(Math.max(-1, Math.min(1, Math.cos(heading-yaw))));
    if (fromControl > 1.52) continue;
    for (const pitch of [elevation, .42, .70, .94, 1.16, 1.38]) {
      const reach = radius * Math.cos(pitch);
      const candidate = {
        x: pivot.x + Math.sin(heading) * reach,
        y: pivot.y + Math.sin(pitch) * radius,
        z: pivot.z + Math.cos(heading) * reach,
      };
      const change = Math.hypot(candidate.x-previousEye.x, candidate.y-previousEye.y, candidate.z-previousEye.z);
      const score = change + .42 * fromControl + .22 * pitch;
      if (score >= bestScore || cameraClearanceFraction(pivot, candidate, solids, groundHeight) < 1) continue;
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

/** Smoothly fades the avatar as a third-person camera approaches its body. */
export function cameraAvatarVisibility(distance: number): number {
  if (!Number.isFinite(distance)) return 0;
  const t = Math.max(0, Math.min(1, (distance - .85) / (CAMERA_VISIBLE_DISTANCE - .85)));
  return t * t * (3 - 2 * t);
}

/** Pick one clear side before the dragon arrives. Re-evaluating left/right
 * each frame at a pillar edge can flip the camera during the vault. */
export function perchAngle(origin: CameraPoint, yaw: number, walls: readonly CameraSolid[]) {
  for (const angle of [0, .5, -.5, 1, -1, 1.4, -1.4, 1.8, -1.8]) {
    const sin = Math.sin(yaw + angle), cos = Math.cos(yaw + angle);
    if (walls.every(wall => {
      const x = wall.x - origin.x, z = wall.z - origin.z;
      const along = Math.min(11, x * sin + z * cos);
      return along <= 0 || Math.hypot(x - along * sin, z - along * cos) > wall.r + .48;
    })) return angle;
  }
  return 0;
}
