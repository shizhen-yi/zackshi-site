export type SurveyPoint = {x: number; y: number; z: number};
export type SurveyRayOptions = {maxDistance?: number; step?: number};

const DEFAULT_MAX_DISTANCE = 80;
const DEFAULT_STEP = .6;
const MAX_DISTANCE = 256;
const MAX_SAMPLES = 4096;
const BISECTION_STEPS = 10;
const EPSILON = 1e-9;

function finitePoint(point: SurveyPoint) {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

/**
 * Finds the first terrain crossing along a normalized ray. The origin must
 * begin above finite terrain; invalid terrain samples are skipped and never
 * allowed to leak NaN into the returned point.
 */
export function intersectSurveyTerrain(
  origin: SurveyPoint,
  direction: SurveyPoint,
  height: (x: number, z: number) => number,
  options: SurveyRayOptions = {},
): SurveyPoint & {distance: number} | undefined {
  if (!finitePoint(origin) || !finitePoint(direction) || typeof height !== 'function') return undefined;
  const directionLength = Math.hypot(direction.x, direction.y, direction.z);
  if (!Number.isFinite(directionLength) || directionLength <= EPSILON) return undefined;

  const requestedDistance = Number.isFinite(options.maxDistance) ? options.maxDistance! : DEFAULT_MAX_DISTANCE;
  const requestedStep = Number.isFinite(options.step) ? options.step! : DEFAULT_STEP;
  if (requestedDistance <= 0 || requestedStep <= 0) return undefined;
  const maxDistance = Math.min(MAX_DISTANCE, requestedDistance);
  const step = Math.max(.01, requestedStep);
  const dx = direction.x / directionLength, dy = direction.y / directionLength, dz = direction.z / directionLength;
  const sampleTerrain = (x: number, z: number): number | undefined => {
    try {
      const value = height(x, z);
      return Number.isFinite(value) ? value : undefined;
    } catch {
      return undefined;
    }
  };
  const startTerrain = sampleTerrain(origin.x, origin.z);
  if (startTerrain === undefined || origin.y <= startTerrain + EPSILON) return undefined;

  const pointAt = (distance: number): SurveyPoint => ({
    x: origin.x + dx * distance,
    y: origin.y + dy * distance,
    z: origin.z + dz * distance,
  });
  const signedClearance = (distance: number): number | undefined => {
    const point = pointAt(distance);
    const terrain = sampleTerrain(point.x, point.z);
    return terrain === undefined ? undefined : point.y - terrain;
  };

  const samples = Math.min(MAX_SAMPLES, Math.max(1, Math.ceil(maxDistance / step)));
  const interval = maxDistance / samples;
  let previousDistance = 0;
  let previousClearance = origin.y - startTerrain;
  for (let index = 1; index <= samples; index += 1) {
    const distance = index * interval;
    const currentClearance = signedClearance(distance);
    if (currentClearance === undefined) {
      previousDistance = distance;
      previousClearance = Number.NaN;
      continue;
    }
    if (Number.isFinite(previousClearance) && previousClearance > 0 && currentClearance <= 0) {
      let low = previousDistance;
      let high = distance;
      for (let iteration = 0; iteration < BISECTION_STEPS; iteration += 1) {
        const mid = (low + high) / 2;
        const midClearance = signedClearance(mid);
        if (midClearance === undefined || midClearance > 0) low = mid;
        else high = mid;
      }
      const result = pointAt((low + high) / 2);
      if (finitePoint(result)) return {...result, distance: (low + high) / 2};
      return undefined;
    }
    previousDistance = distance;
    previousClearance = currentClearance;
  }
  return undefined;
}
