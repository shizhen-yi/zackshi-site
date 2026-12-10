import {describe, expect, it} from 'vitest';
import {loadingPercent} from '../../components/adventure/loading-readout';

describe('loading readout', () => {
  it('rounds real progress and clamps transient loader values', () => {
    expect(loadingPercent(0)).toBe(0);
    expect(loadingPercent(.846)).toBe(85);
    expect(loadingPercent(1.4)).toBe(99);
    expect(loadingPercent(.999)).toBe(99);
    expect(loadingPercent(.2, true)).toBe(100);
    expect(loadingPercent(-.2)).toBe(0);
    expect(loadingPercent(Number.NaN)).toBe(0);
  });
});
