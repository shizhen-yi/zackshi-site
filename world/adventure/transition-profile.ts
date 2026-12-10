export type TransitionProfileRecord = {
  /** Time since the previous frame; not the duration of this frame's render. */
  intervalMs: number;
  /** Synchronous update/scene CPU time for this frame. */
  updateMs: number;
  /** Synchronous render submission CPU time for this frame. */
  renderMs: number;
  /** Optional CPU time spent preparing the shadow cache. */
  shadowMs?: number;
  /** Optional CPU time spent copying the recording canvas. */
  captureMs?: number;
  mode: string;
  phase: string;
  progress: number;
  reveal: number;
  recording: boolean;
};

export type TransitionPhaseStats = {
  frames: number;
  maxIntervalMs: number;
  maxUpdateMs: number;
  maxRenderMs: number;
  maxShadowMs: number;
  maxCaptureMs: number;
};

export type TransitionSlowFrame = TransitionProfileRecord & {atMs: number};

export type TransitionPhaseChange = {
  atMs: number;
  from: string | null;
  to: string;
  mode: string;
};

export type TransitionProfileSnapshot = {
  frames: number;
  phases: Record<string, TransitionPhaseStats>;
  slowFrames: TransitionSlowFrame[];
  phaseChanges: TransitionPhaseChange[];
};

const SLOW_FRAME_MS = 80;
const MAX_SLOW_FRAMES = 64;
const MAX_PHASE_CHANGES = 64;

function finiteMs(value: number) {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function finiteProgress(value: number) {
  return Number.isFinite(value) ? value : 0;
}

/**
 * Bounded, debug-only transition timing collector. `intervalMs` is the gap
 * from the preceding frame, while `renderMs` is CPU time spent submitting the
 * current frame; they are intentionally recorded as separate values.
 */
export function createTransitionProfile(options: {now?: () => number} = {}) {
  const now = options.now ?? (() => performance.now());
  const phaseStats = new Map<string, TransitionPhaseStats>();
  const slowFrames: TransitionSlowFrame[] = [];
  const phaseChanges: TransitionPhaseChange[] = [];
  let frames = 0;
  let previousPhase: string | null = null;

  const record = (input: TransitionProfileRecord) => {
    const intervalMs = finiteMs(input.intervalMs);
    const updateMs = finiteMs(input.updateMs);
    const renderMs = finiteMs(input.renderMs);
    const shadowMs = finiteMs(input.shadowMs ?? 0);
    const captureMs = finiteMs(input.captureMs ?? 0);
    const phase = input.phase || 'unknown';
    const mode = input.mode || 'unknown';
    const stats = phaseStats.get(phase) ?? {frames: 0, maxIntervalMs: 0, maxUpdateMs: 0, maxRenderMs: 0, maxShadowMs: 0, maxCaptureMs: 0};
    stats.frames += 1;
    stats.maxIntervalMs = Math.max(stats.maxIntervalMs, intervalMs);
    stats.maxUpdateMs = Math.max(stats.maxUpdateMs, updateMs);
    stats.maxRenderMs = Math.max(stats.maxRenderMs, renderMs);
    stats.maxShadowMs = Math.max(stats.maxShadowMs, shadowMs);
    stats.maxCaptureMs = Math.max(stats.maxCaptureMs, captureMs);
    phaseStats.set(phase, stats);
    frames += 1;

    if (phase !== previousPhase) {
      phaseChanges.push({atMs: now(), from: previousPhase, to: phase, mode});
      if (phaseChanges.length > MAX_PHASE_CHANGES) phaseChanges.shift();
      previousPhase = phase;
    }
    if (intervalMs > SLOW_FRAME_MS || updateMs > SLOW_FRAME_MS || renderMs > SLOW_FRAME_MS || shadowMs > SLOW_FRAME_MS || captureMs > SLOW_FRAME_MS) {
      slowFrames.push({
        ...input,
        atMs: now(),
        intervalMs,
        updateMs,
        renderMs,
        shadowMs,
        captureMs,
        mode,
        phase,
        progress: finiteProgress(input.progress),
        reveal: finiteProgress(input.reveal),
        recording: Boolean(input.recording),
      });
      if (slowFrames.length > MAX_SLOW_FRAMES) slowFrames.shift();
    }
  };

  const snapshot = (): TransitionProfileSnapshot => ({
    frames,
    phases: Object.fromEntries([...phaseStats].map(([phase, stats]) => [phase, {...stats}])),
    slowFrames: slowFrames.map(frame => ({...frame})),
    phaseChanges: phaseChanges.map(change => ({...change})),
  });

  const reset = () => {
    frames = 0;
    phaseStats.clear();
    slowFrames.length = 0;
    phaseChanges.length = 0;
    previousPhase = null;
  };

  return {record, snapshot, reset};
}
