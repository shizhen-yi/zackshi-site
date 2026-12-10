import type {AdventureFrame} from './types';

type TrackedFrame = Pick<AdventureFrame, 'x'|'z'|'heading'|'nearest'|'distance'|'moving'|'mode'>;

/**
 * Returns whether a frame changes any value consumed by the Adventure HUD.
 * `fps` is deliberately excluded: it is debug telemetry and changing it must
 * not cause a React render of the map, compass, or nearby prompt.
 */
export function adventureFrameChanged(previous: TrackedFrame|undefined, next: AdventureFrame) {
  if (!previous) return true;
  return previous.x !== next.x || previous.z !== next.z || previous.heading !== next.heading
    || previous.nearest !== next.nearest || previous.distance !== next.distance
    || previous.moving !== next.moving || previous.mode !== next.mode;
}

/**
 * Deduplicates high-frequency engine notifications while preserving the full
 * original frame (including the latest debug fps) when a visible state changes.
 */
export function createAdventureFrameNotifier(onFrame: (frame: AdventureFrame) => void) {
  let previous: TrackedFrame|undefined;
  return {
    notify(frame: AdventureFrame) {
      if (!adventureFrameChanged(previous, frame)) return false;
      previous = {x: frame.x, z: frame.z, heading: frame.heading, nearest: frame.nearest, distance: frame.distance, moving: frame.moving, mode: frame.mode};
      onFrame(frame);
      return true;
    },
    reset() { previous = undefined; },
  };
}
