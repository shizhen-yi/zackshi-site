/**
 * Palette derived from the directions spike: sub pressure, damped metal, air.
 * No context or sound is created until unlock() is called from a user gesture.
 *
 * audio-lab.html imports a generated ESM copy of this exact module. Regenerate:
 * npx tsc world/audio/engine.ts --target es2020 --module es2022 --lib es2022,dom \
 *   --skipLibCheck --outDir /tmp/unknown-land-audio
 * cp /tmp/unknown-land-audio/engine.js public/audio-engine.js
 * The unit suite checks that the browser copy matches this source.
 */
export type Cue = "ping" | "tick" | "clunk" | "boom" | "reveal" | "button";

export interface AudioEngine {
  unlock(): Promise<boolean>;
  setMuted(m: boolean): void;
  muted(): boolean;
  setDrone(mood: "name" | "land" | "meridian"): void;
  charge(level: number): void;
  play(cue: Cue, intensity?: number): void;
}

type Mood = Parameters<AudioEngine["setDrone"]>[0];
type Layer = {
  hz: number; end?: number; gain: number; seconds: number; attack: number;
  noise?: BiquadFilterType; q?: number;
};

// Inharmonic partials suggest material; avoid scales, arpeggios and bright chirps.
const PALETTE: Record<Cue, { wet: number; layers: Layer[] }> = {
  ping: { wet: 0.36, layers: [
    { hz: 196, end: 172, gain: 0.18, seconds: 1.2, attack: 0.012 },
    { hz: 1568, end: 1558, gain: 0.019, seconds: 0.7, attack: 0.008 },
    { hz: 2352, gain: 0.006, seconds: 0.45, attack: 0.008 },
  ] },
  tick: { wet: 0.045, layers: [
    { hz: 4200, gain: 0.048, seconds: 0.045, attack: 0.003, noise: "bandpass", q: 1.5 },
    { hz: 1680, end: 1620, gain: 0.012, seconds: 0.055, attack: 0.003 },
  ] },
  clunk: { wet: 0.16, layers: [
    { hz: 1500, gain: 0.11, seconds: 0.065, attack: 0.004, noise: "bandpass", q: 1.2 },
    { hz: 92, end: 56, gain: 0.24, seconds: 0.32, attack: 0.006 },
    { hz: 740, end: 720, gain: 0.018, seconds: 0.38, attack: 0.006 },
  ] },
  boom: { wet: 0.32, layers: [
    { hz: 108, end: 30, gain: 0.36, seconds: 1.7, attack: 0.018 },
    { hz: 54, end: 28, gain: 0.1, seconds: 1.9, attack: 0.024 },
    { hz: 620, gain: 0.13, seconds: 1.25, attack: 0.012, noise: "lowpass", q: 0.65 },
  ] },
  reveal: { wet: 0.46, layers: [
    { hz: 220, gain: 0.09, seconds: 1.7, attack: 0.12 },
    { hz: 553, end: 550, gain: 0.028, seconds: 1.35, attack: 0.16 },
    { hz: 886, end: 880, gain: 0.012, seconds: 1.1, attack: 0.18 },
    { hz: 1800, gain: 0.018, seconds: 0.65, attack: 0.1, noise: "bandpass", q: 0.7 },
  ] },
  button: { wet: 0.06, layers: [
    { hz: 340, end: 295, gain: 0.075, seconds: 0.09, attack: 0.004 },
    { hz: 1200, gain: 0.035, seconds: 0.04, attack: 0.003, noise: "bandpass", q: 0.8 },
  ] },
};
const DRONES: Record<Mood, { ratio: number; gain: number; cutoff: number }> = {
  name: { ratio: 1, gain: 0.13, cutoff: 300 },
  land: { ratio: 1.335, gain: 0.075, cutoff: 620 },
  meridian: { ratio: 0.75, gain: 0.11, cutoff: 240 },
};
const ROOTS = [55, 82.4, 110.3, 164.9];
const MUTE_KEY = "zackshi.muted";
const RELEASE = 0.14;
const MAX_VOICES = 16;
const CUE_INTERVAL = 0.045;

type Voice = {
  gain: GainNode; nodes: AudioNode[];
  sources: (OscillatorNode | AudioBufferSourceNode)[]; releasing: boolean;
};
type Continuous = { voice: Voice; filter: BiquadFilterNode; tones: OscillatorNode[] };
type Graph = { mix: GainNode; output: GainNode; reverb: ConvolverNode; noise: AudioBuffer };
type Motion = { from: number; to: number; at: number; seconds: number; smooth: boolean };

function unit(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function buildGraph(ctx: AudioContext): Graph {
  const mix = ctx.createGain();
  const highpass = ctx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = 24;
  highpass.Q.value = 0.5;
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 6500;
  lowpass.Q.value = 0.5;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.knee.value = 4;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.18;
  // A smooth safety ceiling also catches transients during compressor attack.
  const ceiling = ctx.createWaveShaper();
  ceiling.curve = Float32Array.from({ length: 4097 }, (_, i) => {
    const x = i / 2048 - 1;
    return Math.abs(x) <= 0.5 ? x : Math.sign(x) * (0.5 + 0.25 * Math.tanh((Math.abs(x) - 0.5) / 0.25));
  });
  const output = ctx.createGain();
  output.gain.value = 0;
  mix.connect(highpass).connect(lowpass).connect(limiter).connect(ceiling).connect(output).connect(ctx.destination);

  const reverb = ctx.createConvolver();
  const impulse = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * 2.6), ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    let damped = 0;
    for (let i = 0; i < data.length; i++) {
      damped = damped * 0.65 + (Math.random() * 2 - 1) * 0.35;
      data[i] = damped * Math.min(1, i / (ctx.sampleRate * 0.012)) * Math.pow(1 - i / data.length, 3.2);
    }
  }
  reverb.buffer = impulse;
  const returnGain = ctx.createGain();
  returnGain.gain.value = 0.28;
  reverb.connect(returnGain).connect(mix);
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return { mix, output, reverb, noise };
}

export function createAudio(ctor?: typeof AudioContext): AudioEngine {
  let ctx: AudioContext | undefined;
  let graph: Graph | undefined;
  let pending: Promise<boolean> | undefined;
  let isMuted = false;
  try { isMuted = globalThis.localStorage?.getItem(MUTE_KEY) === "1"; } catch { /* Private browsing. */ }
  let mood: Mood | undefined;
  let drone: Continuous | undefined;
  let charging: Continuous | undefined;
  const voices = new Set<Voice>();
  const lastCue = new Map<Cue, number>();
  const motions = new WeakMap<AudioParam, Motion>();

  // Track the value of OUR automation at interruption time, including mid-ramp.
  // This also works on browsers without cancelAndHoldAtTime. Reading .value and
  // cancelling a ramp alone can jump back to its start and click.
  function move(param: AudioParam, to: number, seconds: number, smooth = true) {
    const now = ctx!.currentTime;
    const previous = motions.get(param);
    let from = param.value;
    if (previous) {
      const elapsed = Math.max(0, now - previous.at) / previous.seconds;
      const fraction = previous.smooth ? 1 - Math.exp(-elapsed) : Math.min(1, elapsed);
      from = previous.from + (previous.to - previous.from) * fraction;
    }
    param.cancelScheduledValues(now);
    param.setValueAtTime(from, now);
    if (smooth) param.setTargetAtTime(to, now, seconds);
    else param.linearRampToValueAtTime(to, now + seconds);
    motions.set(param, { from, to, at: now, seconds, smooth });
  }

  function available() { return !!graph && ctx?.state === "running" && !isMuted; }

  function voice(wet: number, initialGain: number): Voice {
    const gain = ctx!.createGain();
    gain.gain.value = initialGain;
    const send = ctx!.createGain();
    send.gain.value = wet;
    gain.connect(graph!.mix);
    gain.connect(send).connect(graph!.reverb);
    const result: Voice = { gain, nodes: [gain, send], sources: [], releasing: false };
    voices.add(result);
    return result;
  }

  function attach(v: Voice, source: OscillatorNode | AudioBufferSourceNode) {
    v.sources.push(source);
    v.nodes.push(source);
    source.onended = () => {
      source.onended = null;
      v.sources.splice(v.sources.indexOf(source), 1);
      source.disconnect();
      if (!v.sources.length) {
        v.nodes.forEach((node) => node.disconnect());
        voices.delete(v);
      }
    };
  }

  function release(v: Voice) {
    if (v.releasing) return;
    v.releasing = true;
    move(v.gain.gain, 0, RELEASE, false);
    for (const source of v.sources) source.stop(ctx!.currentTime + RELEASE + 0.01);
  }

  function continuous(roots: number[], wet: number, cutoff: number): Continuous {
    const v = voice(wet, 0);
    const filter = ctx!.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    filter.Q.value = 0.65;
    filter.connect(v.gain);
    v.nodes.push(filter);
    const tones = roots.map((hz, i) => {
      const source = ctx!.createOscillator();
      source.type = i === 0 ? "triangle" : "sine";
      source.frequency.value = hz;
      const balance = ctx!.createGain();
      balance.gain.value = [0.5, 0.24, 0.14, 0.08][i];
      source.connect(balance).connect(filter);
      v.nodes.push(balance);
      attach(v, source);
      source.start(ctx!.currentTime);
      return source;
    });
    return { voice: v, filter, tones };
  }

  function setDrone(next: Mood) {
    mood = next;
    if (!available()) return;
    if (!drone) {
      if (voices.size >= MAX_VOICES) return;
      drone = continuous(ROOTS, 0.22, DRONES[next].cutoff);
    }
    const preset = DRONES[next];
    drone.tones.forEach((tone, i) => move(tone.frequency, ROOTS[i] * preset.ratio, 1.2));
    move(drone.filter.frequency, preset.cutoff, 1);
    move(drone.voice.gain.gain, preset.gain, 0.8);
  }

  function charge(level: number) {
    const amount = unit(level);
    if (!amount) {
      if (charging) release(charging.voice);
      charging = undefined;
      return;
    }
    if (!available()) return;
    if (!charging) {
      if (voices.size >= MAX_VOICES) return;
      charging = continuous([41, 41.6, 82], 0.16, 180);
    }
    // Continuous pitch/brightness/pressure, with no oscillator retriggers.
    charging.tones.forEach((tone, i) => move(tone.frequency, [41, 41.6, 82][i] * (1 + amount), 0.07));
    move(charging.filter.frequency, 180 + 1050 * amount * amount, 0.09);
    move(charging.voice.gain.gain, 0.025 + amount * 0.21, 0.06);
  }

  function play(cue: Cue, intensity = 1) {
    const amount = unit(intensity);
    if (!available() || amount < 0.00001 || voices.size >= MAX_VOICES) return;
    const now = ctx!.currentTime;
    if (now - (lastCue.get(cue) ?? -Infinity) < CUE_INTERVAL) return;
    lastCue.set(cue, now);
    const preset = PALETTE[cue];
    const v = voice(preset.wet, 1);
    for (const layer of preset.layers) {
      const start = now;
      const end = start + layer.seconds;
      const envelope = ctx!.createGain();
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(layer.gain * amount, start + layer.attack);
      envelope.gain.exponentialRampToValueAtTime(Math.min(0.00001, layer.gain * amount), end);
      envelope.gain.linearRampToValueAtTime(0, end + 0.02);
      envelope.connect(v.gain);
      v.nodes.push(envelope);
      let source: OscillatorNode | AudioBufferSourceNode;
      if (layer.noise) {
        const noise = ctx!.createBufferSource();
        noise.buffer = graph!.noise;
        noise.loop = true;
        const filter = ctx!.createBiquadFilter();
        filter.type = layer.noise;
        filter.frequency.value = layer.hz;
        filter.Q.value = layer.q ?? 0.7;
        noise.connect(filter).connect(envelope);
        v.nodes.push(filter);
        source = noise;
      } else {
        const tone = ctx!.createOscillator();
        tone.type = "sine";
        tone.frequency.setValueAtTime(layer.hz, start);
        tone.frequency.exponentialRampToValueAtTime(layer.end ?? layer.hz, end);
        tone.connect(envelope);
        source = tone;
      }
      attach(v, source);
      source.start(start);
      source.stop(end + 0.03);
    }
  }

  function setMuted(m: boolean) {
    isMuted = m;
    try { globalThis.localStorage?.setItem(MUTE_KEY, m ? "1" : "0"); } catch { /* Keep in memory. */ }
    if (!graph || !ctx || ctx.state === "closed") return;
    move(graph.output.gain, m ? 0 : 0.5, 0.045, false);
    if (m) {
      for (const v of voices) release(v);
      charging = undefined;
      drone = undefined;
    } else if (mood) setDrone(mood);
  }

  function unlock(): Promise<boolean> {
    if (pending) return pending;
    if (graph && ctx?.state === "running") return Promise.resolve(true);
    pending = (async () => {
      try {
        if (!ctx || ctx.state === "closed") {
          const Constructor = ctor ?? globalThis.AudioContext;
          if (!Constructor) return false;
          ctx = new Constructor();
          graph = undefined;
          voices.clear(); lastCue.clear(); drone = undefined; charging = undefined;
        }
        if (ctx.state !== "running") await ctx.resume();
        if (ctx.state !== "running") return false;
        if (!graph) {
          try { graph = buildGraph(ctx); }
          catch {
            void ctx.close().catch(() => {});
            ctx = undefined;
            return false;
          }
        }
        move(graph.output.gain, isMuted ? 0 : 0.5, 0.045, false);
        if (mood) setDrone(mood);
        return true;
      } catch { return false; }
    })().finally(() => { pending = undefined; });
    return pending;
  }

  return { unlock, setMuted, muted: () => isMuted, setDrone, charge, play };
}
