import type {AdventureFrame} from './types';

type TrackedFrame = Omit<AdventureFrame, 'fps'>;

/**
 * Returns whether a frame changes any value consumed by the Adventure HUD.
 * `fps` is deliberately excluded: it is debug telemetry and changing it must
 * not cause a React render of the map, compass, or nearby prompt.
 */
export function adventureFrameChanged(previous: TrackedFrame|undefined, next: AdventureFrame) {
  if (!previous) return true;
  return previous.x !== next.x || previous.z !== next.z || previous.heading !== next.heading
    || previous.nearest !== next.nearest || previous.distance !== next.distance
    || previous.journey !== next.journey || previous.moving !== next.moving || previous.mode !== next.mode;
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
      previous = {...frame};
      onFrame(frame);
      return true;
    },
    reset() { previous = undefined; },
  };
}
