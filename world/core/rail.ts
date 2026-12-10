export type Vec3 = [number, number, number];

// Equal time per span: long straights cruise; shorter spans ease into landmarks.
// +Y is up. The closed Catmull–Rom curve shares tangents at every join.
const points: Vec3[] = [
  [-120, 8, 60], // Return to the western valley, low and facing into the next pass.
  [-80, 8, 20], // Long low pass across the valley floor.
  [-35, 8, -15], // Hold altitude as PainBomber comes into view.
  [5, 10, -35], // Begin the wide approach turn.
  [35, 12, -50], // PainBomber, t = 4/18: a slow, shallow turn toward the landmark.
  [60, 18, -75], // Leave the approach and start climbing the ridge.
  [85, 35, -110], // Rise over the ridge's near face.
  [125, 44, -135], // Crest: open the view before the descent.
  [165, 35, -125], // Broad shoulder turning toward Zhiji.
  [185, 26, -95], // Zhiji, t = 9/18: slow turn around the ridge shoulder.
  [180, 16, -60], // Descend gently into the eastern plain.
  [160, 9, -15], // Start the second long low pass.
  [125, 8, 30], // Skim the plain with a steady heading.
  [85, 8, 70], // Approach VirtualPad across the lowland.
  [45, 10, 100], // VirtualPad, t = 14/18: start the broad, slow homeward turn.
  [5, 12, 115], // Continue the turn without a camera cut.
  [-45, 10, 120], // Settle back toward the valley floor.
  [-95, 8, 100], // Curve into the opening low pass across the wrap point.
];

function clampLook(value: number): number {
  return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
}

export function railPose(
  t: number,
  look: { x: number; y: number },
): { eye: Vec3; target: Vec3 } {
  const wrapped = Number.isFinite(t) ? ((t % 1) + 1) % 1 : 0;
  const scaled = wrapped * points.length;
  const index = Math.floor(scaled);
  const u = scaled - index;
  const p0 = points[(index + points.length - 1) % points.length];
  const p1 = points[index];
  const p2 = points[(index + 1) % points.length];
  const p3 = points[(index + 2) % points.length];
  const eye: Vec3 = [0, 0, 0];
  const tangent: Vec3 = [0, 0, 0];

  for (let axis = 0; axis < 3; axis++) {
    const a = 2 * p1[axis];
    const b = p2[axis] - p0[axis];
    const c = 2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis];
    const d = -p0[axis] + 3 * p1[axis] - 3 * p2[axis] + p3[axis];
    eye[axis] = 0.5 * (a + u * (b + u * (c + u * d)));
    tangent[axis] = 0.5 * (b + u * (2 * c + 3 * u * d));
  }

  const length = Math.hypot(...tangent);
  const forward: Vec3 = [tangent[0] / length, tangent[1] / length, tangent[2] / length];
  // A local horizontal right vector keeps pointer movement consistent on turns.
  const horizontal = Math.hypot(forward[0], forward[2]);
  const right: Vec3 = [-forward[2] / horizontal, 0, forward[0] / horizontal];
  const up: Vec3 = [
    -right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1],
  ];
  // Normalized pointer/touch input: at most ~9° yaw and ~6° pitch.
  // Look changes orientation only, preserving the authored flight and focus distance.
  const yaw = clampLook(look.x) * 0.16;
  const pitch = clampLook(look.y) * 0.1;
  const ahead = Math.cos(yaw) * Math.cos(pitch);
  const sideways = Math.sin(yaw) * Math.cos(pitch);
  const vertical = Math.sin(pitch);
  const target: Vec3 = [0, 0, 0];
  for (let axis = 0; axis < 3; axis++) {
    target[axis] = eye[axis] + 18 * (
      ahead * forward[axis] + sideways * right[axis] + vertical * up[axis]
    );
  }

  return { eye, target };
}
