// Regenerate the original mono metal-contact recording used by the title.
import {mkdirSync, writeFileSync} from 'node:fs';

const rate = 24_000;
const samples = new Float32Array(rate * 3.2);
let seed = 0x5a6b44;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 0x100000000;
};

for (let cluster = 0; cluster < 41; cluster++) {
  const start = (cluster + random() * .7) / 41 * samples.length;
  const heft = .13 + .45 * random() ** 2;
  const contacts = 2 + Math.floor(random() * 5);
  for (let grain = 0; grain < contacts; grain++) {
    const first = Math.floor(start + random() * .047 * rate);
    const fundamental = 620 + 650 * random();
    const decay = .006 + .013 * random();
    const gain = heft * (.32 + .68 * random());
    const step = 2 * Math.PI * fundamental / rate;
    // Each contact excites two damped modes in the metal.
    const damping = Math.exp(-1 / (rate * decay));
    const feedback = damping * damping;
    const bodyPole = 2 * damping * Math.cos(step);
    const edgePole = 2 * damping * Math.cos(2.71 * step);
    let body = 0, lastBody = -Math.sin(step) / damping;
    let edge = 0, lastEdge = -Math.sin(2.71 * step) / damping;
    let index = first % samples.length;
    const length = Math.ceil(decay * 7 * rate);
    for (let i = 0; i < length; i++) {
      samples[index] += gain * Math.min(1, i / (rate * .0016)) * (body + .34 * edge);
      if (++index === samples.length) index = 0;
      const nextBody = bodyPole * body - feedback * lastBody;
      const nextEdge = edgePole * edge - feedback * lastEdge;
      lastBody = body; body = nextBody;
      lastEdge = edge; edge = nextEdge;
    }
  }
}
let peak = 0;
for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
for (let i = 0; i < samples.length; i++) samples[i] *= .82 / peak;

const wav = Buffer.alloc(44 + samples.length * 2);
wav.write('RIFF', 0);
wav.writeUInt32LE(wav.length - 8, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(rate, 24);
wav.writeUInt32LE(rate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(samples.length * 2, 40);
for (let i = 0; i < samples.length; i++) wav.writeInt16LE(Math.round(samples[i] * 32767), 44 + i * 2);
const dir = new URL('../public/audio/adventure/', import.meta.url);
mkdirSync(dir, {recursive: true});
writeFileSync(new URL('grain-contact.wav', dir), wav);
