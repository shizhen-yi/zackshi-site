export type PairedGaussianTap = {offset: number; weight: number};

export function pairGaussianCoefficients(coefficients: readonly number[]): PairedGaussianTap[] {
  const taps: PairedGaussianTap[] = [];
  for (let i = 1; i < coefficients.length; i += 2) {
    const first = coefficients[i], second = coefficients[i + 1];
    if (second === undefined) { taps.push({offset: i, weight: first}); continue; }
    const weight = first + second;
    taps.push({offset: i + second / weight, weight});
  }
  return taps;
}

export function pairedGaussianFragmentShader(): string {
  return `
    #include <common>
    varying vec2 vUv;
    uniform sampler2D colorTexture;
    uniform vec2 invSize;
    uniform vec2 direction;
    uniform float gaussianCoefficients[KERNEL_RADIUS];
    uniform float pairedWeights[PAIR_COUNT];
    uniform float pairedOffsets[PAIR_COUNT];
    void main() {
      float weightSum = gaussianCoefficients[0];
      vec3 diffuseSum = texture2D(colorTexture, vUv).rgb * weightSum;
      for (int i = 0; i < PAIR_COUNT; i++) {
        float weight = pairedWeights[i];
        float offset = pairedOffsets[i];
        vec2 uvOffset = direction * invSize * offset;
        diffuseSum += (texture2D(colorTexture, vUv + uvOffset).rgb + texture2D(colorTexture, vUv - uvOffset).rgb) * weight;
      }
      gl_FragColor = vec4(diffuseSum, 1.0);
    }`;
}

function linearSample(signal: readonly number[], x: number) {
  const clamped = Math.max(0, Math.min(signal.length - 1, x));
  const low = Math.floor(clamped), high = Math.min(signal.length - 1, low + 1), fraction = clamped - low;
  return signal[low] * (1 - fraction) + signal[high] * fraction;
}

export function pairedGaussianSignal(signal: readonly number[], coefficients: readonly number[], position: number): number {
  let result = linearSample(signal, position) * coefficients[0];
  for (const tap of pairGaussianCoefficients(coefficients)) result += (linearSample(signal, position + tap.offset) + linearSample(signal, position - tap.offset)) * tap.weight;
  return result;
}

export function gaussianSignal(signal: readonly number[], coefficients: readonly number[], position: number): number {
  let result = linearSample(signal, position) * coefficients[0];
  for (let i = 1; i < coefficients.length; i += 1) result += (linearSample(signal, position + i) + linearSample(signal, position - i)) * coefficients[i];
  return result;
}
