import type {PlaceId} from './terrain';

export const SONAR_SPEED = 17;
const DISCOVERY_RADIUS = 17;

export function scheduleSonarDiscoveries(
  pending: Map<PlaceId, number>,
  places: readonly {id: PlaceId; x: number; z: number}[],
  found: ReadonlySet<string>,
  x: number,
  z: number,
  now: number,
) {
  for (const place of places) {
    if (place.id === 'beacon' || found.has(place.id)) continue;
    const distance = Math.hypot(place.x - x, place.z - z);
    if (distance >= DISCOVERY_RADIUS) continue;
    const arrives = now + distance / SONAR_SPEED;
    pending.set(place.id, Math.min(arrives, pending.get(place.id) ?? Infinity));
  }
}

/** A later pulse may arrive first if the player moved toward the instrument. */
export function advanceSonarDiscoveries(pending: Map<PlaceId, number>, now: number, discover: (id: PlaceId) => void) {
  for (const [id, arrival] of pending) {
    if (arrival > now) continue;
    pending.delete(id);
    discover(id);
  }
}
