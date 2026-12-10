import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAudio, type AudioEngine, type Cue } from "../../world/audio/engine";

type Automation = { kind: string; value: number; time: number; constant?: number };

class FakeParam {
  value = 0;
  events: Automation[] = [];
  setValueAtTime = vi.fn((value: number, time: number) => {
    this.events.push({ kind: "set", value, time });
    return this;
  });
  linearRampToValueAtTime = vi.fn((value: number, time: number) => {
    this.events.push({ kind: "linear", value, time });
    return this;
  });
  exponentialRampToValueAtTime = vi.fn((value: number, time: number) => {
    if (value <= 0) throw new Error("Exponential targets must be positive");
    this.events.push({ kind: "exponential", value, time });
    return this;
  });
  setTargetAtTime = vi.fn((value: number, time: number, constant: number) => {
    this.events.push({ kind: "target", value, time, constant });
    return this;
  });
  cancelScheduledValues = vi.fn<(time: number) => FakeParam>(() => this);
  cancelAndHoldAtTime = vi.fn<(time: number) => FakeParam>(() => this);
}

class FakeNode {
  connections = new Set<FakeNode>();
  constructor(readonly kind: string) {}
  connect = vi.fn((node: FakeNode) => {
    this.connections.add(node);
    return node;
  });
  disconnect = vi.fn(() => this.connections.clear());
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
  constructor() { super("gain"); this.gain.value = 1; }
}

class FakeSource extends FakeNode {
  type = "sine";
  frequency = new FakeParam();
  playbackRate = new FakeParam();
  buffer: FakeBuffer | null = null;
  loop = false;
  onended: (() => void) | null = null;
  start = vi.fn<(time?: number) => void>();
  stop = vi.fn<(time?: number) => void>();
}

class FakeBuffer {
  channels: Float32Array[];
  constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) {
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(channel: number) { return this.channels[channel]; }
}

class FakeContext {
  static instances: FakeContext[] = [];
  currentTime = 0;
  sampleRate = 8000;
  state: AudioContextState = "suspended";
  destination = new FakeNode("destination");
  nodes: FakeNode[] = [];
  buffers: FakeBuffer[] = [];
  resume = vi.fn(async () => { this.state = "running"; });
  close = vi.fn(async () => { this.state = "closed"; });
  constructor() { FakeContext.instances.push(this); }
  private track<T extends FakeNode>(node: T): T { this.nodes.push(node); return node; }
  createGain() { return this.track(new FakeGain()); }
  createOscillator() { return this.track(new FakeSource("oscillator")); }
  createBufferSource() { return this.track(new FakeSource("noise")); }
  createBiquadFilter() {
    return this.track(Object.assign(new FakeNode("filter"), {
      type: "lowpass", frequency: new FakeParam(), Q: new FakeParam(),
    }));
  }
  createConvolver() {
    return this.track(Object.assign(new FakeNode("convolver"), { buffer: null as FakeBuffer | null }));
  }
  createDynamicsCompressor() {
    return this.track(Object.assign(new FakeNode("limiter"), {
      threshold: new FakeParam(), knee: new FakeParam(), ratio: new FakeParam(),
      attack: new FakeParam(), release: new FakeParam(),
    }));
  }
  createWaveShaper() {
    return this.track(Object.assign(new FakeNode("shaper"), {
      curve: null as Float32Array | null, oversample: "none",
    }));
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    const buffer = new FakeBuffer(channels, length, sampleRate);
    this.buffers.push(buffer);
    return buffer;
  }
  sources() { return this.nodes.filter((node): node is FakeSource => node instanceof FakeSource); }
}

const Ctor = FakeContext as unknown as typeof AudioContext;
const cues: Cue[] = ["ping", "tick", "clunk", "boom", "reveal", "button"];

async function ready(): Promise<{ audio: AudioEngine; ctx: FakeContext }> {
  const audio = createAudio(Ctor);
  expect(await audio.unlock()).toBe(true);
  return { audio, ctx: FakeContext.instances[0] };
}

beforeEach(() => {
  FakeContext.instances = [];
  vi.stubGlobal("localStorage", undefined);
});
afterEach(() => { vi.unstubAllGlobals(); });

// The three acceptance cases from Task 4, using the actual exported API.
test("a denied constructor makes unlock false and every method a silent no-op", async () => {
  const denied = vi.fn(function () { throw new Error("Audio disabled"); });
  const audio = createAudio(denied as unknown as typeof AudioContext);
  expect(await audio.unlock()).toBe(false);
  expect(() => {
    audio.setDrone("name"); audio.setDrone("land"); audio.setDrone("meridian");
    audio.charge(0.5); audio.charge(0);
    cues.forEach((cue) => audio.play(cue));
    audio.setMuted(true); audio.setMuted(false); audio.muted();
  }).not.toThrow();
});

test.each(cues)("100 %s calls within 30 ms emit at most three complete cues", async (cue) => {
  const { audio, ctx } = await ready();
  audio.play(cue);
  const layersPerCue = ctx.sources().length;
  expect(layersPerCue).toBeGreaterThan(0);
  for (let i = 1; i < 100; i++) {
    ctx.currentTime = i * 0.0003;
    audio.play(cue);
  }
  expect(ctx.sources().length).toBeLessThanOrEqual(3 * layersPerCue);
  ctx.currentTime = 1;
  const before = ctx.sources().length;
  audio.play(cue);
  expect(ctx.sources().length).toBe(before + layersPerCue);
});

test("play creates no nodes after setMuted(true)", async () => {
  const { audio, ctx } = await ready();
  audio.setMuted(true);
  const count = ctx.nodes.length;
  cues.forEach((cue) => audio.play(cue));
  expect(audio.muted()).toBe(true);
  expect(ctx.nodes).toHaveLength(count);
});

test("construction and pre-unlock controls are lazy, including on the server", async () => {
  const audio = createAudio(Ctor);
  audio.play("ping"); audio.charge(1); audio.setDrone("land"); audio.setMuted(true);
  expect(FakeContext.instances).toHaveLength(0);
  vi.stubGlobal("AudioContext", undefined);
  expect(await createAudio().unlock()).toBe(false);
});

test("concurrent unlocks share one context and resume; later calls are idempotent", async () => {
  const audio = createAudio(Ctor);
  expect(await Promise.all([audio.unlock(), audio.unlock(), audio.unlock()])).toEqual([true, true, true]);
  expect(FakeContext.instances).toHaveLength(1);
  const ctx = FakeContext.instances[0];
  const count = ctx.nodes.length;
  expect(await audio.unlock()).toBe(true);
  expect(ctx.nodes).toHaveLength(count);
  expect(ctx.resume).toHaveBeenCalledTimes(1);
});

test("a rejected resume is caught and a later user gesture can retry", async () => {
  class RejectedContext extends FakeContext {
    resume = vi.fn().mockRejectedValueOnce(new Error("Gesture required")).mockImplementation(async () => {
      this.state = "running";
    });
  }
  const audio = createAudio(RejectedContext as unknown as typeof AudioContext);
  expect(await audio.unlock()).toBe(false);
  const ctx = FakeContext.instances[0];
  expect(() => { audio.play("boom"); audio.charge(1); }).not.toThrow();
  expect(ctx.sources()).toHaveLength(0);
  expect(await audio.unlock()).toBe(true);
  expect(FakeContext.instances).toHaveLength(1);
});

test("a suspended or closed context does not queue stale cue or charge nodes", async () => {
  const { audio, ctx } = await ready();
  const count = ctx.nodes.length;
  for (const state of ["suspended", "closed"] as const) {
    ctx.state = state;
    audio.play("boom"); audio.charge(1); audio.setDrone("name");
    expect(ctx.nodes).toHaveLength(count);
  }
});

test("mute preference survives storage denial and is remembered when storage works", () => {
  const storage = { getItem: vi.fn(() => null as string | null), setItem: vi.fn<(key: string, value: string) => void>() };
  vi.stubGlobal("localStorage", storage);
  createAudio(Ctor).setMuted(true);
  expect(storage.setItem).toHaveBeenCalledTimes(1);
  storage.getItem.mockReturnValue(storage.setItem.mock.calls[0][1]);
  expect(createAudio(Ctor).muted()).toBe(true);
  storage.getItem.mockImplementation(() => { throw new Error("Denied"); });
  storage.setItem.mockImplementation(() => { throw new Error("Denied"); });
  const audio = createAudio(Ctor);
  expect(() => audio.setMuted(true)).not.toThrow();
  expect(audio.muted()).toBe(true);
});

test("each layered cue has a zero attack, exact-zero release, finite stop, and disconnects", async () => {
  const { audio, ctx } = await ready();
  const base = ctx.nodes.length;
  cues.forEach((cue) => audio.play(cue));
  expect(ctx.sources().length).toBeGreaterThanOrEqual(cues.length * 2);
  for (const source of ctx.sources()) {
    expect(source.start).toHaveBeenCalledTimes(1);
    expect(source.stop).toHaveBeenCalledTimes(1);
    expect(source.stop.mock.calls[0][0]).toBeGreaterThan(0);
  }
  const envelopes = ctx.nodes.slice(base).filter((node): node is FakeGain =>
    node instanceof FakeGain && node.gain.events.some((event) => event.kind === "exponential"));
  expect(envelopes.length).toBeGreaterThanOrEqual(cues.length * 2);
  for (const node of envelopes) {
    expect(node.gain.events[0]).toMatchObject({ kind: "set", value: 0 });
    expect(node.gain.events.at(-1)).toMatchObject({ kind: "linear", value: 0 });
  }
  ctx.sources().forEach((source) => source.onended?.());
  for (const node of ctx.nodes.slice(base)) expect(node.disconnect).toHaveBeenCalled();
});

test("charge reuses its layers, rises smoothly with level, and stops only after fading", async () => {
  const { audio, ctx } = await ready();
  audio.charge(0.1);
  const sources = ctx.sources();
  const count = ctx.nodes.length;
  expect(sources.length).toBeGreaterThanOrEqual(2);
  for (let i = 2; i <= 10; i++) {
    ctx.currentTime += 0.016;
    audio.charge(i / 10);
  }
  expect(ctx.nodes).toHaveLength(count);
  for (const source of sources) {
    const pitches = source.frequency.events.filter((event) => event.kind === "target");
    expect(pitches.length).toBeGreaterThan(1);
    expect(pitches.at(-1)!.value).toBeGreaterThan(pitches[0].value);
    expect(source.stop).not.toHaveBeenCalled();
  }
  audio.charge(0);
  const release = ctx.nodes.filter((node): node is FakeGain => node instanceof FakeGain)
    .flatMap((node) => node.gain.events).filter((event) => event.kind === "linear" && event.value === 0);
  expect(release.some((event) => event.time > ctx.currentTime)).toBe(true);
  for (const source of sources) expect(source.stop.mock.calls[0][0]).toBeGreaterThan(ctx.currentTime);
  audio.charge(0);
  for (const source of sources) expect(source.stop).toHaveBeenCalledTimes(1);
  sources.forEach((source) => source.onended?.());
  audio.charge(0.5);
  expect(ctx.sources().length).toBeGreaterThan(sources.length);
});

test("drone mood changes reuse a quiet continuous voice instead of stacking oscillators", async () => {
  const { audio, ctx } = await ready();
  audio.setDrone("name");
  const count = ctx.nodes.length;
  expect(ctx.sources().length).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < 100; i++) {
    ctx.currentTime += 0.02;
    audio.setDrone(i % 2 ? "land" : "meridian");
  }
  expect(ctx.nodes).toHaveLength(count);
  ctx.sources().forEach((source) => {
    expect(source.start).toHaveBeenCalledTimes(1);
    expect(source.frequency.setTargetAtTime).toHaveBeenCalled();
  });
});

test("mute releases continuous voices and ramps the master; muted controls allocate nothing", async () => {
  const { audio, ctx } = await ready();
  audio.setDrone("land"); audio.charge(1);
  ctx.currentTime = 0.2;
  audio.setMuted(true);
  const count = ctx.nodes.length;
  for (const source of ctx.sources()) expect(source.stop.mock.calls[0][0]).toBeGreaterThan(ctx.currentTime);
  audio.charge(1); audio.setDrone("meridian"); audio.play("reveal");
  expect(ctx.nodes).toHaveLength(count);
  const output = ctx.nodes.find((node) => node.connections.has(ctx.destination)) as FakeGain;
  expect(output.gain.events.at(-1)?.value).toBe(0);
  expect(output.gain.events.at(-1)?.kind).not.toBe("set");
});

test("invalid intensities allocate nothing and all scheduled values remain finite", async () => {
  const { audio, ctx } = await ready();
  const count = ctx.nodes.length;
  for (const value of [0, -1, NaN, Infinity, -Infinity]) {
    audio.play("boom", value); audio.charge(value);
  }
  expect(ctx.nodes).toHaveLength(count);
  audio.play("boom", Number.MIN_VALUE);
  expect(ctx.nodes).toHaveLength(count);
  audio.play("boom", 1000); audio.charge(1000);
  for (const node of ctx.nodes) {
    for (const value of Object.values(node)) {
      if (value instanceof FakeParam) {
        for (const event of value.events) {
          expect(Number.isFinite(event.value)).toBe(true);
          expect(Number.isFinite(event.time)).toBe(true);
        }
      }
    }
  }
});

test("a generated stereo reverb and a limiter sit on every source path to the output", async () => {
  const { audio, ctx } = await ready();
  const reverb = ctx.nodes.find((node) => node.kind === "convolver") as FakeNode & { buffer: FakeBuffer };
  expect(reverb.buffer.numberOfChannels).toBe(2);
  const [left, right] = reverb.buffer.channels;
  expect(left.some((sample) => sample !== 0)).toBe(true);
  expect(left).not.toEqual(right);
  expect(Math.abs(left[0])).toBe(0);
  expect(Math.abs(left.at(-1)!)).toBeLessThan(0.0001);
  const limiter = ctx.nodes.find((node) => node.kind === "limiter") as FakeNode & { ratio: FakeParam };
  expect(limiter.ratio.value).toBeGreaterThanOrEqual(12);
  cues.forEach((cue) => audio.play(cue));
  audio.setDrone("name"); audio.charge(1);
  const reaches = (node: FakeNode, target: FakeNode, blocked?: FakeNode): boolean =>
    node === blocked ? false : node === target || [...node.connections].some((next) => reaches(next, target, blocked));
  expect(reaches(reverb, ctx.destination, limiter)).toBe(false);
  for (const source of ctx.sources()) {
    expect(reaches(source, reverb)).toBe(true);
    expect(reaches(source, ctx.destination)).toBe(true);
    expect(reaches(source, ctx.destination, limiter)).toBe(false);
  }
});

test("an interrupted gain ramp starts from its current value, even without cancelAndHoldAtTime", async () => {
  const { audio, ctx } = await ready();
  audio.charge(0.5);
  const node = ctx.nodes.find((node): node is FakeGain => node instanceof FakeGain &&
    node.gain.events.some((event) => event.kind === "target" && event.value > 0))!;
  const initial = node.gain.events[0].value;
  const target = node.gain.events.at(-1)!;
  ctx.currentTime = 0.03;
  const expected = target.value + (initial - target.value) * Math.exp(-0.03 / target.constant!);
  audio.charge(0);
  const releaseStart = node.gain.events.at(-2)!;
  expect(releaseStart).toMatchObject({ kind: "set", time: 0.03 });
  expect(releaseStart.value).toBeCloseTo(expected, 8);
  expect(node.gain.cancelAndHoldAtTime).not.toHaveBeenCalled();
});

test("rapid charge restarts and mixed cues have a finite voice budget until sources end", async () => {
  const { audio, ctx } = await ready();
  for (let i = 0; i < 100; i++) {
    ctx.currentTime += 0.001;
    audio.charge(1); audio.charge(0); audio.play(cues[i % cues.length]);
  }
  const count = ctx.nodes.length;
  for (let i = 0; i < 100; i++) {
    ctx.currentTime += 0.001;
    audio.charge(1); audio.charge(0); audio.play(cues[i % cues.length]);
  }
  expect(ctx.nodes).toHaveLength(count);
  ctx.sources().forEach((source) => source.onended?.());
  ctx.currentTime += 1;
  audio.play("ping");
  expect(ctx.nodes.length).toBeGreaterThan(count);
});

test("graph creation failure closes partial resources and returns false", async () => {
  class BrokenGraph extends FakeContext {
    createConvolver(): ReturnType<FakeContext["createConvolver"]> { throw new Error("Unavailable"); }
  }
  const audio = createAudio(BrokenGraph as unknown as typeof AudioContext);
  expect(await audio.unlock()).toBe(false);
  expect(FakeContext.instances[0].close).toHaveBeenCalledTimes(1);
  expect(() => { audio.play("ping"); audio.charge(1); audio.setMuted(true); }).not.toThrow();
});

test("the lab browser module is generated from the exact production engine", () => {
  const source = readFileSync(new URL("../../world/audio/engine.ts", import.meta.url), "utf8");
  const generated = readFileSync(new URL("../../public/audio-engine.js", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2022 },
  }).outputText;
  expect(generated).toBe(compiled);
});
