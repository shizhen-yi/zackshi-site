/** One-shot acoustic signatures for the three authored works. */
export type LandmarkSoundId = "painbomber" | "zhiji" | "virtualpad";
export type XZ = {x: number; z: number};

type SoundSource = LandmarkSoundId | 'wayfinder' | 'trail-receiver';

export type LandmarkEcho = Readonly<{
  id: SoundSource;
  /** Stereo position in the listener's right-vector space: -1 left, +1 right. */
  pan: number;
  /** Distance-attenuated event level in the stable [0, 1] range. */
  level: number;
}>;

function finite(value: number, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Resolve one landmark event into listener-relative stereo and a material
 * recording. `cameraRightXZ` points toward the listener's right side.
 */
export function landmarkEcho(
  id: SoundSource,
  listenerXZ: XZ,
  sourceXZ: XZ,
  cameraRightXZ: XZ,
): LandmarkEcho {
  const dx = finite(sourceXZ.x) - finite(listenerXZ.x);
  const dz = finite(sourceXZ.z) - finite(listenerXZ.z);
  const distance = Math.hypot(dx, dz);
  const rightX = finite(cameraRightXZ.x);
  const rightZ = finite(cameraRightXZ.z);
  const rightLength = Math.hypot(rightX, rightZ);
  const pan = distance > 1e-6 && rightLength > 1e-6
    ? clamp((dx * rightX + dz * rightZ) / (distance * rightLength), -1, 1)
    : 0;
  // A gentle near-field curve keeps the event audible at the authored arrival
  // distance while preventing a landmark from dominating the whole basin.
  const level = clamp(.92 / (1 + distance * .055), 0, 1);
  return {id, pan: finite(pan), level: finite(level)};
}
