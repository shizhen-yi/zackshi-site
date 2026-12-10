export const EXPLORE_TAP_MAX_DISTANCE = 8;
const MAX_DURATION_MS = 650;

export function beginExplorePointer(x: number, y: number, startedAt: number) {
  return {startX: x, startY: y, startedAt, maxDistance: 0};
}

export type ExplorePointerGesture = ReturnType<typeof beginExplorePointer>;

// The furthest point from the press counts even if the pointer later returns.
export function moveExplorePointer(gesture: ExplorePointerGesture, x: number, y: number) {
  const distance = Math.hypot(x - gesture.startX, y - gesture.startY);
  gesture.maxDistance = Math.max(gesture.maxDistance, distance);
}

export function endExplorePointer(gesture: ExplorePointerGesture, x: number, y: number, endedAt: number) {
  moveExplorePointer(gesture, x, y);
  return gesture.maxDistance <= EXPLORE_TAP_MAX_DISTANCE && endedAt - gesture.startedAt <= MAX_DURATION_MS;
}
