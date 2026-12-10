/** A short, deterministic envelope for the one-shot landmark wake-up. */
export const LANDMARK_REACTION_DURATION = 2.2;

export type LandmarkReactionState<T extends string> = {
  initialized: boolean;
  pulses: Map<T, number>;
  previousFound: Set<T>;
  ages: Map<T, number>;
};

export function createLandmarkReactionState<T extends string>(ids: readonly T[]): LandmarkReactionState<T> {
  return {initialized: false, pulses: new Map(ids.map(id => [id, 0])), previousFound: new Set<T>(), ages: new Map()};
}

/** Advance discovery edges once. Expired ages are removed to keep this bounded. */
export function updateLandmarkReactionState<T extends string>(state: LandmarkReactionState<T>, found: ReadonlySet<string>, deltaSeconds: number) {
  const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? Math.min(deltaSeconds, .1) : 0;
  const reaction = state.pulses;
  if (!state.initialized) {
    for (const id of reaction.keys()) if (found.has(id)) state.previousFound.add(id);
    state.initialized = true;
    return reaction;
  }
  for (const id of reaction.keys()) {
    const present = found.has(id);
    if (present && !state.previousFound.has(id)) {
      state.previousFound.add(id);
      state.ages.set(id, 0);
    } else if (!present) {
      state.previousFound.delete(id);
      state.ages.delete(id);
    }
    const age = state.ages.get(id);
    if (age === undefined) {
      reaction.set(id, 0);
    } else {
      const nextAge = age + dt;
      if (nextAge >= LANDMARK_REACTION_DURATION) {
        state.ages.delete(id);
        reaction.set(id, 0);
      } else {
        state.ages.set(id, nextAge);
        reaction.set(id, landmarkReactionPulse(nextAge));
      }
    }
  }
  return reaction;
}

export function landmarkReactionPulse(age: number) {
  if (!Number.isFinite(age) || age < 0 || age >= LANDMARK_REACTION_DURATION) return 0;
  const attack = Math.min(1, age / .18);
  const release = Math.max(0, 1 - age / LANDMARK_REACTION_DURATION);
  return attack * release;
}
