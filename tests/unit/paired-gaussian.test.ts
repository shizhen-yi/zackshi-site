import {describe, expect, it} from 'vitest';
import {gaussianSignal, pairedGaussianFragmentShader, pairedGaussianSignal, pairGaussianCoefficients} from '../../world/adventure/paired-gaussian';

describe('paired Gaussian taps', () => {
  const coefficients = (kernelRadius: number) => {
    const sigma = kernelRadius / 3;
    return Array.from({length: kernelRadius}, (_, i) => .39894 * Math.exp(-.5 * i * i / (sigma * sigma)) / sigma);
  };

  const reference = (signal: readonly number[], weights: readonly number[], position: number) => {
    const sample = (index: number) => signal[Math.max(0, Math.min(signal.length - 1, index))];
    let sum = sample(position) * weights[0];
    for (let i = 1; i < weights.length; i += 1) sum += (sample(position + i) + sample(position - i)) * weights[i];
    return sum;
  };

  it('preserves adjacent weights and uses the bilinear offset', () => {
    expect(pairGaussianCoefficients([10, 4, 2, 1])).toEqual([{offset: 1 + 2 / 6, weight: 6}, {offset: 3, weight: 1}]);
    expect(pairGaussianCoefficients([10, 4, 2, 1, .5])).toHaveLength(2);
  });

  it('matches an independent r184 convolution for every kernel and boundary', () => {
    for (const radius of [3, 5, 7, 9, 11]) {
      const weights = coefficients(radius);
      for (const signal of [[1], [0, 1], [0, .2, .8, .4, 1, .1, .6], [0, 2, -1, 4, .25, 3, -2, 1, 5, .5, -3, 2, 4, -1, 3, 0]]) {
        for (const position of [0, Math.floor((signal.length - 1) / 2), signal.length - 1]) {
          expect(pairedGaussianSignal(signal, weights, position)).toBeCloseTo(reference(signal, weights, position), 10);
          expect(gaussianSignal(signal, weights, position)).toBeCloseTo(reference(signal, weights, position), 10);
        }
      }
    }
  });

  it('keeps the center tap and fixed kernel loop', () => {
    const shader = pairedGaussianFragmentShader();
    expect(shader).toContain('gaussianCoefficients[0]');
    expect(shader).toContain('pairedWeights[PAIR_COUNT]');
    expect(shader).toContain('pairedOffsets[PAIR_COUNT]');
    expect(shader).not.toContain('w2 /');
    expect(shader).not.toContain('if (w2');
    expect(shader).toContain('texture2D(colorTexture, vUv + uvOffset)');
  });
});
