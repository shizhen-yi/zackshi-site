import {expect, it, vi} from 'vitest';
import {FOOTSTEP_TRIM, scheduleRecordedCue, SOUND_CLIPS} from '../../world/adventure/sound-clips';

it.each([0, .024])('aligns the dry cue when the decoded MP3 starts %.3f seconds late', padding => {
  const rate = 24000;
  const signal = new Float32Array(rate * 25);
  const attack = Math.round((SOUND_CLIPS.stone1[0] + .003 + padding) * rate);
  signal.fill(.5, attack, attack + 144);
  const buffer: AudioBuffer = {
    sampleRate: rate, length: signal.length, duration: 25, numberOfChannels: 1,
    getChannelData: () => signal, copyFromChannel: vi.fn(), copyToChannel: vi.fn(),
  };
  const start = vi.fn();
  const destination = {} as AudioNode;
  const pan = {pan: {value: 0}, connect: vi.fn()};
  const gain = {gain: {setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn()}, connect: () => pan};
  const source = {start, playbackRate: {value: 1}, connect: () => gain};
  const context = {
    currentTime: 1,
    createBufferSource: () => source,
    createGain: () => gain,
    createStereoPanner: () => pan,
  } as unknown as BaseAudioContext;

  scheduleRecordedCue(context, destination, buffer, {clip: 'earth1', level: .1, trimStart: FOOTSTEP_TRIM.earth1}, 1);
  expect(start).toHaveBeenCalledOnce();
  const [when, offset, duration] = start.mock.calls[0];
  expect(when).toBe(1);
  expect(offset).toBeCloseTo(22.226833 + padding, 7);
  expect(offset + duration).toBeCloseTo(22.216833 + .442542 + padding, 7);

  scheduleRecordedCue(context, destination, buffer, {clip: 'spring1', level: .1, trimStart: FOOTSTEP_TRIM.spring1}, 1);
  expect(start.mock.calls[1][1]).toBeCloseTo(.072, 7);
});
