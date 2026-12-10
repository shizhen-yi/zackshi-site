import type {PlaceId, Point} from "./terrain";

export type TrailPoint = readonly [number, number];
type Destination = Point & {id: PlaceId};
type Node = {point: TrailPoint; neighbors: Map<number, number>};

// Stop on the forecourt where E works, clear of the solid instrument body.
const ARRIVAL_DISTANCE = 7;

/** Follow the shortest connected stretches of paving to an interaction point. */
export function createTrailNavigation(trails: readonly (readonly TrailPoint[])[]) {
  const nodes: Node[] = [];
  const indices = new Map<string, number>();
  for (const trail of trails) {
    let previous: Node | undefined;
    let previousIndex = -1;
    for (const point of trail) {
      const key = point.join(",");
      let index = indices.get(key);
      if (index === undefined) {
        index = nodes.length;
        nodes.push({point, neighbors: new Map()});
        indices.set(key, index);
      }
      const node = nodes[index];
      if (previous && index !== previousIndex) {
        const distance = Math.hypot(point[0] - previous.point[0], point[1] - previous.point[1]);
        node.neighbors.set(previousIndex, distance);
        previous.neighbors.set(index, distance);
      }
      previous = node;
      previousIndex = index;
    }
  }
  // The four instruments are stationary. Solve each destination only once.
  const cache = new Map<PlaceId, {next: number[]; distances: number[]}>();
  function toDestination(target: Destination) {
    const cached = cache.get(target.id);
    if (cached) return cached;
    const next = nodes.map(() => -1);
    const distances = nodes.map(({point: [x,z]}) =>
      Math.hypot(x - target.x, z - target.z) <= ARRIVAL_DISTANCE ? 0 : Infinity);
    const settled = new Set<number>();
    while (true) {
      let best = -1, shortest = Infinity;
      for (let i = 0; i < nodes.length; i++) {
        if (!settled.has(i) && distances[i] < shortest) { best = i; shortest = distances[i]; }
      }
      if (best < 0) break;
      settled.add(best);
      for (const [neighbor, span] of nodes[best].neighbors) {
        const cost = shortest + span;
        if (cost < distances[neighbor]) {
          distances[neighbor] = cost;
          next[neighbor] = best;
        }
      }
    }
    const plan = {next, distances};
    cache.set(target.id, plan);
    return plan;
  }
  return (player: Point, target: Destination): TrailPoint[] => {
    if (Math.hypot(target.x - player.x, target.z - player.z) <= ARRIVAL_DISTANCE) return [];
    const plan = toDestination(target);
    let closest = Infinity, index = -1;
    for (let i = 0; i < nodes.length; i++) {
      if (!Number.isFinite(plan.distances[i])) continue;
      const [x,z] = nodes[i].point;
      const squared = (x - player.x) ** 2 + (z - player.z) ** 2;
      if (squared < closest) { closest = squared; index = i; }
    }
    const path: TrailPoint[] = [];
    while (index >= 0) {
      path.push(nodes[index].point);
      index = plan.next[index];
    }
    return path;
  };
}
