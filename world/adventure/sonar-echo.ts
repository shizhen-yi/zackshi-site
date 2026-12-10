/** State for the delayed answer to the three-pulse valley rhythm. */
export type SonarEchoState = {
  pendingSeconds: number;
  age: number;
  centerX: number;
  centerZ: number;
};

export const SONAR_ECHO_INACTIVE = Number.POSITIVE_INFINITY;
export const SONAR_ECHO_DELAY = .52;
export const SONAR_ECHO_DURATION = 1.65;

export function createSonarEcho(): SonarEchoState {
  return {pendingSeconds: -1, age: SONAR_ECHO_INACTIVE, centerX: 0, centerZ: 0};
}

/** Queue one answer at a fixed world position, replacing an older pending answer. */
export function scheduleSonarEcho(state: SonarEchoState, centerX: number, centerZ: number, delay = SONAR_ECHO_DELAY) {
  state.pendingSeconds = Math.max(0, Number.isFinite(delay) ? delay : SONAR_ECHO_DELAY);
  state.age = SONAR_ECHO_INACTIVE;
  state.centerX = centerX;
  state.centerZ = centerZ;
}

/** Advance only while the world is running. Returns true on the single activation frame. */
export function advanceSonarEcho(state: SonarEchoState, deltaSeconds: number): boolean {
  const delta = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
  let activated = false;
  if (state.pendingSeconds >= 0) {
    state.pendingSeconds -= delta;
    if (state.pendingSeconds <= 0) {
      state.pendingSeconds = -1;
      state.age = 0;
      activated = true;
    }
  } else if (state.age !== SONAR_ECHO_INACTIVE) {
    state.age += delta;
    if (state.age >= SONAR_ECHO_DURATION) state.age = SONAR_ECHO_INACTIVE;
  }
  return activated;
}

export function resetSonarEcho(state: SonarEchoState) {
  state.pendingSeconds = -1;
  state.age = SONAR_ECHO_INACTIVE;
}

export function sonarEchoOpacity(state: SonarEchoState) {
  return state.age === SONAR_ECHO_INACTIVE ? 0 : Math.max(0, 1 - state.age / SONAR_ECHO_DURATION) * .36;
}

export function sonarEchoRadius(state: SonarEchoState) {
  return state.age === SONAR_ECHO_INACTIVE ? 0 : (SONAR_ECHO_DURATION - state.age) * 12;
}
