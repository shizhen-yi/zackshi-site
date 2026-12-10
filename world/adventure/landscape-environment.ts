import * as THREE from 'three';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';

const PREFILTERED_URL = '/textures/landscape-pmrem-v1.bin.gz';
const HEADER_BYTES = 12;
const ATLAS_MAGIC = 0x504d5231; // PMR1
const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

async function loadPrefiltered(signal: AbortSignal) {
  const response = await fetch(PREFILTERED_URL, {signal});
  if (!response.ok || !response.body) throw new Error('The environment atlas is unavailable');
  const body = response.body.pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(body).arrayBuffer();
  signal.throwIfAborted();
  const header = new DataView(buffer);
  const width = header.getUint16(4, true), height = header.getUint16(6, true);
  if (header.getUint32(0) !== ATLAS_MAGIC || header.getUint16(8, true) !== Number(THREE.REVISION) ||
      header.getUint16(10, true) !== 1 ||
      width !== 768 || height !== 1024 || buffer.byteLength !== HEADER_BYTES + width * height * 8) {
    throw new Error('The environment atlas does not match this renderer');
  }
  const pixelCount = width * height;
  const data = new Uint8Array(buffer, HEADER_BYTES);
  const pixels = new Uint16Array(pixelCount * 4);
  // Undo the byte separation and row predictor from the atlas bake.
  for (let channel = 0; channel < 4; channel++) {
    const low = channel * pixelCount, high = (channel + 4) * pixelCount;
    for (let pixel = 0; pixel < pixelCount; pixel++) {
      const position = pixel * 4 + channel;
      const above = pixel < width ? 0 : pixels[position - width * 4];
      pixels[position] = above + (data[low + pixel] | data[high + pixel] << 8);
    }
  }
  const texture = new THREE.DataTexture(pixels,width,height,THREE.RGBAFormat,THREE.HalfFloatType);
  texture.name = 'LandscapePMREM';
  texture.mapping = THREE.CubeUVReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export async function loadLandscapeEnvironment(manager: THREE.LoadingManager, signal: AbortSignal, usePrepared: boolean) {
  if (usePrepared && littleEndian && typeof DecompressionStream !== 'undefined') {
    try {
      return await loadPrefiltered(signal);
    } catch {
      signal.throwIfAborted();
    }
  }
  const texture = await new HDRLoader(manager).loadAsync('/textures/landscape.hdr');
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}
