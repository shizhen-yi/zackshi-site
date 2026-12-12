import {expect, it} from 'vitest';
import {prepareAlienVegetation} from '../../world/adventure/alien-biome';

it('draws distant rainforest patches from a shorter valid range of the same vertex buffer', () => {
  const {patches} = prepareAlienVegetation(() => 0);
  const layers = new Set<string>();
  for (const {layer, geometry, fullIndexCount} of patches) {
    if (!fullIndexCount) continue;
    layers.add(layer);
    const far = geometry.getIndex()!.array.subarray(fullIndexCount);
    expect(geometry.drawRange).toEqual({start: 0, count: fullIndexCount});
    expect(far.length).toBeGreaterThan(0);
    expect(far.length % 3).toBe(0);
    expect(far.length).toBeLessThan(fullIndexCount);
    const count = geometry.getAttribute('position').count;
    expect(far.every(index => index < count)).toBe(true);
    geometry.dispose();
  }
  expect(layers).toEqual(new Set(['crowns', 'blossoms', 'bark']));
});
