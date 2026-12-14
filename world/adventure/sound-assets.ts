import summit from './recordings/twin-falls.mp3';
import cues from './recordings/recorded-cues.mp3';
import wind from './recordings/recorded-wind.mp3';
import forest from './recordings/recorded-rainforest.mp3';
import falls from './recordings/recorded-cascades.wav';
import spring from './recordings/recorded-spring-steps.wav';
import pool from './recordings/recorded-spring-pool.wav';
import fallsOpus from './recordings/recorded-cascades.ogg';
import poolOpus from './recordings/recorded-spring-pool.ogg';

const recordings = {summit, cues, wind, forest, falls, spring, pool, fallsOpus, poolOpus} as const;

type Recording = keyof typeof recordings;
const requests = new Map<Recording, Promise<ArrayBuffer>>();

/** Share the download begun by the entry gesture with the mixer. */
export function recordedSound(name: Recording) {
  const started = requests.get(name);
  if (started) return started;
  const inFlight = fetch(recordings[name]).then(response => {
    if (!response.ok) throw new Error('Adventure recording unavailable');
    return response.arrayBuffer();
  }).catch(error => {
    requests.delete(name);
    throw error;
  });
  requests.set(name, inFlight);
  return inFlight;
}
