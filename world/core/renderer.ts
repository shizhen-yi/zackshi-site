import { createPostFX } from "./postfx";
import { QualityGovernor, settingsFor, type Tier } from "./quality";

export interface Scene {
  /** Drawing-buffer pixels, not CSS pixels. Also called after context restoration
   * (even at unchanged dimensions). Recreate invalid GPU handles here; preserve
   * logical state. The three-method contract intentionally has no restore hook. */
  resize(w: number, h: number): void;
  /** Seconds of active simulation time only. May bind GPU simulation targets. */
  update(dt: number, t: number): void;
  /** The renderer has bound/cleared the scene target. Bind your own program,
   * VAO and depth/blend state; output linear colour. Do not change the target. */
  draw(): void;
}

// A bounded wait lets mobile GPUs recover, without leaving an inert canvas forever.
const RESTORE_TIMEOUT_MS = 5_000;
const MAX_DT = 1 / 30;

export function createRenderer(canvas: HTMLCanvasElement, opts: { onFatal(): void }): {
  gl: WebGL2RenderingContext;
  setScene(s: Scene): void;
  start(): void;
  stop(): void;
} {
  let context: WebGL2RenderingContext | null;
  try {
    context = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });
  } catch (error) {
    opts.onFatal();
    throw error;
  }
  if (!context) {
    opts.onFatal();
    // The promised `gl` is non-nullable. Hosts catch creation failure after the
    // callback has selected their static view; never return a fake context.
    throw new Error("WebGL2 is unavailable");
  }
  const gl: WebGL2RenderingContext = context;

  const isMobile = window.matchMedia("(pointer: coarse)").matches
    || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  let tier: Tier = isMobile ? 1 : 3;
  let governor = new QualityGovernor(tier);
  let post: ReturnType<typeof createPostFX> | null = null;
  let scene: Scene | null = null;
  let running = false, failed = false, lost = false;
  let raf: number | null = null;
  let restoreTimer: ReturnType<typeof setTimeout> | null = null;
  let observer: ResizeObserver | null = null;
  let lastTime: number | null = null;
  let time = 0;
  let cssWidth = 1, cssHeight = 1;
  let sizeDirty = true;
  let maxDimension = 1;

  function pause() {
    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
    lastTime = null;
  }
  function clearRestoreTimer() {
    if (restoreTimer !== null) clearTimeout(restoreTimer);
    restoreTimer = null;
  }
  function measure() {
    const bounds = canvas.getBoundingClientRect();
    cssWidth = Math.max(1, bounds.width);
    cssHeight = Math.max(1, bounds.height);
    sizeDirty = true;
  }
  function resize(forceScene = false) {
    if (!post || lost) return;
    const settings = settingsFor(tier, isMobile);
    // Bound both total pixels and dimensions: oversized windows must not allocate
    // unbounded 4x HDR colour + depth. DPR is rechecked when monitors change.
    const pixelBudget = isMobile ? 1_500_000 : 4_194_304;
    const dpr = Math.min(window.devicePixelRatio || 1, settings.dprCap,
      Math.sqrt(pixelBudget / (cssWidth * cssHeight)),
      maxDimension / cssWidth, maxDimension / cssHeight);
    const w = Math.max(1, Math.floor(cssWidth * dpr));
    const h = Math.max(1, Math.floor(cssHeight * dpr));
    const changed = canvas.width !== w || canvas.height !== h;
    if (sizeDirty || changed || forceScene) {
      post.resize(w, h, settings);
      // Don't reset the drawing buffer until a complete replacement is ready.
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      if (sizeDirty || changed || forceScene) scene?.resize(w, h);
      sizeDirty = false;
    }
  }
  function initialize() {
    const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    maxDimension = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number, viewport[0], viewport[1]);
    post = createPostFX(gl);
    measure();
    resize(true);
  }
  function schedule() {
    if (running && !failed && !lost && !document.hidden && raf === null) {
      raf = requestAnimationFrame(frame);
    }
  }
  function stop() {
    running = false;
    pause();
    clearRestoreTimer();
    observer?.disconnect();
    observer = null;
    window.removeEventListener("resize", measure);
    document.removeEventListener("visibilitychange", visibilityChanged);
    canvas.removeEventListener("webglcontextlost", contextLost);
    canvas.removeEventListener("webglcontextrestored", contextRestored);
    post?.dispose();
    post = null;
  }
  function fatal() {
    if (failed) return;
    failed = true;
    stop();
    opts.onFatal();
  }
  function waitForRestore() {
    lost = true;
    pause();
    // Handles from the old context are invalid. Deletion is safe even while lost.
    post?.dispose();
    post = null;
    if (restoreTimer === null) restoreTimer = setTimeout(fatal, RESTORE_TIMEOUT_MS);
  }
  function handleFailure() {
    if (gl.isContextLost()) waitForRestore();
    else fatal();
  }
  function contextLost(event: Event) {
    event.preventDefault(); // Opt in to browser context restoration.
    if (!running || failed) return;
    waitForRestore();
  }
  function contextRestored() {
    if (!running || failed || !lost) return;
    clearRestoreTimer();
    lost = false;
    lastTime = null;
    governor = new QualityGovernor(tier);
    try {
      initialize();
      schedule();
    } catch {
      handleFailure();
    }
  }
  function visibilityChanged() {
    pause();
    governor = new QualityGovernor(tier);
    if (!document.hidden) {
      measure();
      schedule();
    }
  }
  function frame(now: number) {
    raf = null;
    if (!running || failed || lost || document.hidden) {
      lastTime = null;
      return;
    }
    if (gl.isContextLost()) {
      waitForRestore();
      return;
    }
    const frameMs = lastTime === null ? 0 : Math.max(0, now - lastTime);
    lastTime = now;
    const dt = Math.min(MAX_DT, frameMs / 1_000);
    time += dt;
    try {
      const nextTier = governor.sample(frameMs);
      if (nextTier !== tier) {
        tier = nextTier;
        sizeDirty = true;
      }
      resize();
      scene?.update(dt, time);
      // update() can run offscreen simulation. Rebind the scene target afterwards.
      post!.begin();
      scene?.draw();
      post!.render(dt, time);
      schedule();
    } catch {
      handleFailure();
    }
  }

  return {
    gl,
    setScene(s: Scene) {
      scene = s;
      if (post && !lost && !failed) {
        try { s.resize(canvas.width, canvas.height); } catch { handleFailure(); }
      }
    },
    start() {
      if (running || failed) return;
      running = true;
      lastTime = null;
      governor = new QualityGovernor(tier);
      canvas.addEventListener("webglcontextlost", contextLost);
      canvas.addEventListener("webglcontextrestored", contextRestored);
      document.addEventListener("visibilitychange", visibilityChanged);
      window.addEventListener("resize", measure);
      observer = new ResizeObserver(measure);
      observer.observe(canvas);
      lost = gl.isContextLost();
      if (lost) { waitForRestore(); return; }
      try {
        initialize();
        schedule();
      } catch {
        handleFailure();
      }
    },
    // Also releases renderer-owned resources/listeners, so React Strict Mode
    // and unmounts cannot leak loops. start() can rebuild them on the same canvas.
    // The host owns scene GPU resources and their disposal.
    stop,
  };
}
