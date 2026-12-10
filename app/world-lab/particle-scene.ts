// Development harness only. Target generation and synchronous measurements are
// deliberately outside the runtime ParticleField and the normal render loop.
import { createParticles, readParticleState, type ParticleForce, type ParticleTarget } from "@/world/core/particles";
import { settingsFor } from "@/world/core/quality";
import type { Scene } from "@/world/core/renderer";
import messages from "@/messages/world-lab.json";

export interface ParticleLab {
  readonly count: number;
  readonly elapsed: number;
  readonly target: ParticleTarget;
  readonly targetGeneration: number;
  pause(paused: boolean): void;
  morph(to: ParticleTarget, seconds: number): void;
  setForce(force: ParticleForce): void;
  advance(frames: number, dt: number): void;
  measure(target: ParticleTarget): { samples: number; finite: boolean; meanError: number; maxError: number };
  capture(): void;
  displacement(): { finite: boolean; max: number };
  targetSignature(): { name: number; terrain: number };
}
export interface LabWorld { frame: number; particles?: ParticleLab }

function glyphPixels() {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Lab target generation requires a 2D canvas");
  context.fillStyle = "white";
  context.font = "600 100px Georgia, serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(messages.particles.name, 384, 64, 720);
  const pixels = context.getImageData(0, 0, 768, 128).data;
  const coordinates: number[] = [];
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 768; x++) {
      if (pixels[(y * 768 + x) * 4 + 3] > 100) coordinates.push(x, y);
    }
  }
  if (!coordinates.length) throw new Error("Lab name target is empty");
  return coordinates;
}

export function particleScene(gl: WebGL2RenderingContext, counter: LabWorld): Scene & { dispose(): void } {
  const mobile = window.matchMedia("(pointer: coarse)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  // Uses the renderer's existing conservative budgets. Capacity stays fixed for
  // this lab so a 524,288-particle test cannot silently pass at a lower count.
  const { particles: count } = settingsFor(mobile ? 1 : 3, mobile);
  const glyphs = glyphPixels();
  const field = createParticles(gl, count);
  const viewProj = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 1]);
  let targets = { name: new Float32Array(0), terrain: new Float32Array(0) };
  let generation = 0, elapsed = 0, paused = false;
  let target: ParticleTarget = "name";
  let capture: Float32Array | null = null;
  let lastWidth = 0, lastHeight = 0;
  const advance = (dt: number) => {
    field.step(dt);
    if (Number.isFinite(dt) && dt > 0) elapsed += Math.min(dt, 1 / 30);
  };
  const lab: ParticleLab = {
    count,
    get elapsed() { return elapsed; },
    get target() { return target; },
    get targetGeneration() { return generation; },
    pause(value) { paused = value; },
    morph(to, seconds) { field.morph(to, seconds); target = to; },
    setForce(force) { field.setForce(force); },
    advance(frames, dt) {
      if (!Number.isInteger(frames) || frames < 0 || frames > 600) throw new RangeError("Lab steps must be between 0 and 600");
      for (let i = 0; i < frames; i++) advance(dt);
    },
    measure(target) {
      const { positions, velocities } = readParticleState(field);
      const expected = targets[target];
      let sum = 0, max = 0, finite = true;
      for (let i = 0; i < count; i++) {
        const index = i * 3;
        const error = Math.hypot(positions[index] - expected[index], positions[index + 1] - expected[index + 1], positions[index + 2] - expected[index + 2]);
        finite &&= Number.isFinite(error) && Number.isFinite(velocities[index]) && Number.isFinite(velocities[index + 1]) && Number.isFinite(velocities[index + 2]);
        sum += error;
        max = Math.max(max, error);
      }
      return { samples: count, finite, meanError: sum / count, maxError: max };
    },
    capture() { capture = readParticleState(field).positions; },
    displacement() {
      if (!capture) throw new Error("Capture a baseline before measuring displacement");
      const { positions } = readParticleState(field);
      let max = 0, finite = true;
      for (let i = 0; i < count; i++) {
        const j = i * 3;
        const distance = Math.hypot(positions[j] - capture[j], positions[j + 1] - capture[j + 1], positions[j + 2] - capture[j + 2]);
        finite &&= Number.isFinite(distance);
        max = Math.max(max, distance);
      }
      return { finite, max };
    },
    targetSignature() {
      // Weighted sums are only evidence of rebuilt target data. All acceptance
      // errors above use actual GPU position and velocity readPixels results.
      const signature = (values: Float32Array) => {
        let result = 0;
        for (let i = 0; i < values.length; i++) result += values[i] * ((i % 31) + 1);
        return result;
      };
      return { name: signature(targets.name), terrain: signature(targets.terrain) };
    },
  };
  counter.particles = lab;
  return {
    resize(w, h) {
      const aspect = w / h;
      viewProj[0] = 1 / aspect;
      if (w !== lastWidth || h !== lastHeight) {
        const name = new Float32Array(count * 3), terrain = new Float32Array(count * 3);
        const span = Math.min(aspect * 0.88, 1.6);
        const columns = Math.ceil(Math.sqrt(count));
        const rows = Math.ceil(count / columns);
        for (let i = 0; i < count; i++) {
          // Repeatable low-discrepancy coverage, including subpixel glyph depth.
          const point = (i * 8191) % (glyphs.length / 2);
          const jitter = ((i * 0.61803398875) % 1) - 0.5;
          name[i * 3] = ((glyphs[point * 2] + jitter) / 384 - 1) * span;
          name[i * 3 + 1] = (64 - glyphs[point * 2 + 1] + jitter) / 384 * span;
          name[i * 3 + 2] = jitter * 0.015;
          const x = ((i % columns) / (columns - 1) - 0.5) * 2;
          const z = (Math.floor(i / columns) / (rows - 1) - 0.5) * 2;
          const ridge = Math.exp(-3 * (x * x + z * z)) * (0.6 + 0.2 * Math.sin(x * 10 + z * 6))
            + 0.12 * Math.sin(x * 8 - z * 3) * Math.cos(z * 6);
          terrain[i * 3] = x * span;
          terrain[i * 3 + 1] = -0.38 + z * 0.28 + ridge * Math.min(0.9, aspect);
          terrain[i * 3 + 2] = z * 0.6;
        }
        targets = { name, terrain };
        lastWidth = w;
        lastHeight = h;
        generation++;
      }
      // The same field survives resize/restoration. No morph() call, new clock
      // or new particle count: only target descriptions and projection change.
      field.setTargets("name", targets.name);
      field.setTargets("terrain", targets.terrain);
    },
    update(dt) { if (!paused) advance(dt); },
    draw() { field.draw(viewProj); counter.frame++; },
    dispose() { field.dispose(); capture = null; },
  };
}
