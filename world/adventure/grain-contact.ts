import filings from './recordings/recorded-filings.wav';

export function createGrainContact(context: AudioContext, output: AudioNode) {
  let buffer: AudioBuffer | undefined;
  let loading = false, disposed = false, retryAfter = 0;
  const abort = new AbortController();

  async function load() {
    loading = true;
    try {
      const response = await fetch(filings, {signal: abort.signal});
      if (!response.ok) throw new Error('Grain contact unavailable');
      const samples = await context.decodeAudioData(await response.arrayBuffer());
      if (!disposed) buffer = samples;
    } catch {
      retryAfter = context.currentTime + 5;
    } finally {
      loading = false;
    }
  }

  function start(samples: AudioBuffer, heldSeconds: number) {
    const source = context.createBufferSource();
    const rumbleCut = context.createBiquadFilter();
    const filter = context.createBiquadFilter();
    const fader = context.createGain();
    const pan = context.createStereoPanner();
    source.buffer = samples;
    source.loop = true;
    rumbleCut.type = 'highpass';
    rumbleCut.frequency.value = 420;
    rumbleCut.Q.value = Math.SQRT1_2;
    filter.type = 'lowpass';
    filter.frequency.value = 1500;
    filter.Q.value = .6;
    fader.gain.value = 0;
    source.connect(rumbleCut).connect(filter).connect(fader).connect(pan).connect(output);
    source.onended = () => {
      source.disconnect();
      rumbleCut.disconnect();
      filter.disconnect();
      fader.disconnect();
      pan.disconnect();
    };
    source.start(0, heldSeconds % samples.duration);
    return {source, filter, fader, pan};
  }

  let voice: ReturnType<typeof start> | undefined;
  let nextUpdate = 0;
  function release() {
    const ending = voice;
    if (!ending) return;
    voice = undefined;
    nextUpdate = 0;
    const now = context.currentTime;
    ending.fader.gain.setTargetAtTime(0, now, .012);
    ending.source.stop(now + .09);
  }

  return {
    follow(heldSeconds: number, x: number, drag: number) {
      const now = context.currentTime;
      if (disposed || now < nextUpdate) return;
      nextUpdate = now + 1 / 24;
      if (!buffer) {
        if (!loading && now >= retryAfter) void load();
        return;
      }
      voice ??= start(buffer, heldSeconds);
      // Follow the speed of the middle visible orbit. Passing in front of the
      // lettering brings out a little more edge, even with the pointer still.
      const phase = heldSeconds * .76;
      const near = .5 + .5 * Math.cos(phase);
      const pressure = Math.min(1, heldSeconds / .85);
      // Give the recorded filings room to move without drowning out the air.
      voice.fader.gain.setTargetAtTime(pressure * (.16 + .11 * near + .30 * drag), now, .06);
      voice.filter.frequency.setTargetAtTime(1350 + 820 * near + 1650 * drag, now, .07);
      voice.source.playbackRate.setTargetAtTime(.77 + .10 * near + .37 * drag, now, .065);
      // Keep the orbit audible at rest without letting it counteract a drag.
      const orbitWidth = .13 * (1 - .55 * Math.abs(x));
      voice.pan.pan.setTargetAtTime(.87 * x + orbitWidth * Math.sin(phase), now, .085);
    },
    release,
    dispose() {
      disposed = true;
      abort.abort();
      release();
      buffer = undefined;
    },
  };
}
