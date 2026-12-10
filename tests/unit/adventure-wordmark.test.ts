import {createHash} from 'node:crypto';
import {describe, expect, it} from 'vitest';
import {fillWordmarkHomes} from '../../world/adventure/wordmark';
import outlines from '../../world/adventure/wordmark-outline.json';

describe('baked expedition wordmark', () => {
  // The title instrument's serif outline and the original stacked outline, with the
  // same particle depth and the same seed order in both.
  it.each([
    [65536, '9af1a12eca3c64c7f754485352c48091ffe843679cdb72aa91b65fad312b2c16',
      'a72cde47e0fcbd369579ef1d096d13a80cadc02ea6c3df735d51cef506fc3064'],
    [163840, '02b832a7da0689a6bc8ce5e0c803821e94e641567cd8b4e4b9933dd4172a3b54',
      '75f7d9423012259d58b97ca2ae4bec016c791d7d00d409f3f8510131b9017a2c'],
  ] as const)('places all %i particles in the authored wide and stacked homes', (count, digest, stackedDigest) => {
    const positions = new Float32Array(count * 3).fill(.03125);
    const portraits = new Float32Array(count * 2);
    fillWordmarkHomes(positions, portraits);
    const interleaved = new Float32Array(count * 4);
    let depthPreserved = true;
    for (let i = 0; i < count; i++) {
      interleaved[i * 4] = positions[i * 3];
      interleaved[i * 4 + 1] = positions[i * 3 + 1];
      interleaved[i * 4 + 2] = portraits[i * 2];
      interleaved[i * 4 + 3] = portraits[i * 2 + 1];
      if (positions[i * 3 + 2] !== .03125) depthPreserved = false;
    }
    expect(depthPreserved).toBe(true);
    expect(createHash('sha256').update(new Uint8Array(interleaved.buffer)).digest('hex')).toBe(digest);
    expect(createHash('sha256').update(new Uint8Array(portraits.buffer)).digest('hex')).toBe(stackedDigest);
  });

  it('can bake stable edge distance and key-light projection without changing homes', () => {
    const positions = new Float32Array(4096 * 3).fill(.03125);
    const portraits = new Float32Array(4096 * 2);
    const engraving = new Float32Array(4096 * 2);
    fillWordmarkHomes(positions, portraits, engraving);
    expect(engraving.some(value => value !== 0)).toBe(true);
    expect(Array.from(engraving).every(value => Number.isFinite(value) && value >= -1 && value <= 1)).toBe(true);
    expect(Array.from(engraving).filter((_, index) => index % 2 === 0).some(value => value > 0 && value < 1)).toBe(true);
    expect(positions[2]).toBe(.03125);
  });

  it('maps known outline edges to zero bevel and outward key-light normals', () => {
    const count = 163840;
    const positions = new Float32Array(count * 3);
    const portraits = new Float32Array(count * 2);
    const engraving = new Float32Array(count * 2);
    fillWordmarkHomes(positions, portraits, engraving);
    const mask = new Uint8Array(outlines.horizontal.width * outlines.horizontal.height);
    for (const row of outlines.horizontal.rows) {
      for (let run = 1; run < row.length; run += 2) {
        mask.fill(1, row[0] * outlines.horizontal.width + row[run], row[0] * outlines.horizontal.width + row[run] + row[run + 1]);
      }
    }
    const covered = (x: number, y: number) => x >= 0 && y >= 0 && x < outlines.horizontal.width && y < outlines.horizontal.height && mask[y * outlines.horizontal.width + x] === 1;
    let edgeCount = 0, deepInterior = 0, rightEdge = 0, leftEdge = 0;
    for (let i = 0; i < count; i += 1) {
      const x = Math.round(((positions[i * 3] / 8 + 1) * .5) * outlines.horizontal.width);
      const y = Math.round((1 - (positions[i * 3 + 1] - .6) / 4.5) * .5 * outlines.horizontal.height);
      if (!covered(x, y)) continue;
      const index = i * 2;
      const rightOutside = !covered(x + 1, y), leftOutside = !covered(x - 1, y);
      const topOutside = !covered(x, y - 1), bottomOutside = !covered(x, y + 1);
      const edge = rightOutside || leftOutside || topOutside || bottomOutside;
      if (edge) {
        edgeCount += 1;
        expect(engraving[index]).toBe(0);
      } else if (engraving[index] > .95) {
        deepInterior += 1;
      }
      if (rightOutside && covered(x - 1, y) && covered(x, y - 1) && covered(x, y + 1) && engraving[index + 1] > .1) rightEdge += 1;
      if (leftOutside && covered(x + 1, y) && covered(x, y - 1) && covered(x, y + 1) && engraving[index + 1] < -.1) leftEdge += 1;
    }
    expect(edgeCount).toBeGreaterThan(100);
    expect(deepInterior).toBeGreaterThan(100);
    expect(rightEdge).toBeGreaterThan(10);
    expect(leftEdge).toBeGreaterThan(10);
  });

  it('rejects an engraving buffer with a different particle count', () => {
    expect(() => fillWordmarkHomes(new Float32Array(3), new Float32Array(2), new Float32Array(4))).toThrow(/Engraving/);
  });
});
