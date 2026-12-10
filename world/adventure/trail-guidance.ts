import type {InstancedBufferAttribute} from "three";
import {surveyedTrails} from "./trail-chart-data";
import {createTrailNavigation} from "./trail-navigation";
import {nextObjective} from "./navigation";
import type {PlaceId, Point} from "./terrain";

/** Give the brass on the currently mapped course a different patina.
 * The marks keep their physical poses. Only the actual wave makes them flash. */
export const TRAIL_GUIDE_DISTANCE_ATTRIBUTE = 'aTrailGuideDistance';
export const TRAIL_REPLY_DISTANCE_ATTRIBUTE = 'aTrailReplyDistance';
export const TRAIL_GUIDE_LIMIT = 20;
export type TrailReplyDestination = Point & {id: PlaceId};

function nearestCourseDistance(point: Point, route: readonly (readonly [number, number])[], tolerance = 1.35) {
  let bestOffset = Infinity;
  let along = Infinity;
  let travelled = 0;
  for (let i = 1; i < route.length; i++) {
    const [ax, az] = route[i - 1], [bx, bz] = route[i];
    const dx = bx - ax, dz = bz - az;
    const length = Math.hypot(dx, dz);
    if (length < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((point.x - ax) * dx + (point.z - az) * dz) / (length * length)));
    const distance = Math.hypot(point.x - (ax + dx * t), point.z - (az + dz * t));
    if (distance <= tolerance && distance < bestOffset) {
      bestOffset = distance;
      along = travelled + length * t;
    }
    travelled += length;
  }
  return along;
}

export function createTrailGuidance(
  anchors: readonly {position: Point}[],
  selected: InstancedBufferAttribute,
  guideDistance?: InstancedBufferAttribute,
  wayfinder?: Point,
) {
  const routeTo = createTrailNavigation(surveyedTrails);
  const byVertex = new Map(surveyedTrails.flat().map(point => {
    const marks: number[] = [];
    for (let i = 0; i < anchors.length; i++) {
      const p = anchors[i].position;
      if ((p.x - point[0]) ** 2 + (p.z - point[1]) ** 2 <= 1.15 ** 2) marks.push(i);
    }
    return [point, marks] as const;
  }));
  const selectedMarks = new Uint8Array(anchors.length);
  let lastX = Infinity, lastZ = Infinity, lastTarget: PlaceId | undefined;
  function writeDistances(target: TrailReplyDestination, attribute: InstancedBufferAttribute, limit: number, from = wayfinder) {
    const route = from ? routeTo(from, target) : [];
    const origin = from && route.length > 1 ? nearestCourseDistance(from, route, Infinity) : 0;
    for (let i = 0; i < anchors.length; i++) {
      const span = nearestCourseDistance(anchors[i].position, route) - origin;
      attribute.setX(i, span >= 0 && span <= limit && Number.isFinite(span) ? span : -1);
    }
    attribute.needsUpdate = true;
    if (route.length < 2) return undefined;
    const [x,z] = route[route.length-1];
    return Math.max(0, nearestCourseDistance({x,z},route)-origin);
  }
  function update(player: Point, found: ReadonlySet<string>) {
    const target = nextObjective(player, found);
    const targetChanged = target.id !== lastTarget;
    if (target.id === lastTarget && (player.x-lastX)**2 + (player.z-lastZ)**2 < 1) return;
    lastTarget = target.id;
    lastX = player.x;
    lastZ = player.z;
    selectedMarks.fill(0);
    const route = routeTo(player,target);
    for (const vertex of route) {
      for (const index of byVertex.get(vertex)!) selectedMarks[index] = 1;
    }
    if (guideDistance && targetChanged) writeDistances(target,guideDistance,TRAIL_GUIDE_LIMIT);
    let changed = false;
    for (let i = 0; i < selectedMarks.length; i++) {
      if (selected.getX(i) !== selectedMarks[i]) {
        selected.setX(i,selectedMarks[i]);
        changed = true;
      }
    }
    if (changed) selected.needsUpdate = true;
  }
  // A reply stays on the course marked at the moment the compass answered.
  // Player movement and target changes may still update the ordinary guidance.
  return Object.assign(update, {
    writeReply: (target: TrailReplyDestination, attribute: InstancedBufferAttribute, from?: Point) =>
      writeDistances(target,attribute,Infinity,from),
  });
}
