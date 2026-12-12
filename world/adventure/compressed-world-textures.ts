import {RGBA_ASTC_6x6_Format, RGBA_ASTC_8x8_Format, RGBA_ASTC_10x10_Format, type Texture} from 'three';

export type CompressedWorldTextures = {ground:boolean; rockScans:boolean; compact?:boolean};
const surfaceFormat = {blockSize:6, format:RGBA_ASTC_6x6_Format} as const;
const groundProperties = {blockSize:10, format:RGBA_ASTC_10x10_Format, srgb:false} as const;
const rockProperties = {blockSize:8, format:RGBA_ASTC_8x8_Format, srgb:false} as const;
type MapFormat = {
  name: string;
  srgb: boolean;
  blockSize: 6 | 8 | 10;
  format: typeof RGBA_ASTC_6x6_Format | typeof RGBA_ASTC_8x8_Format | typeof RGBA_ASTC_10x10_Format;
};
const groundTextures = new Map<string, MapFormat>([
  ['/textures/rock-01/rock_01_diff_2k.jpg', {name:'stone-color', srgb:true, ...surfaceFormat}],
  ['/textures/rock-01/rock_01_nor_gl_2k.jpg', {name:'stone-normal', srgb:false, ...surfaceFormat}],
  ['/textures/rock-01/rock_01_arm_2k.jpg', {name:'stone-properties', ...groundProperties}],
  ['/textures/alpine-ground/aerial_grass_rock_diff_2k_runtime.webp', {name:'alpine-color', srgb:true, ...surfaceFormat}],
  ['/textures/alpine-ground/aerial_grass_rock_nor_gl_2k.jpg', {name:'alpine-normal', srgb:false, ...surfaceFormat}],
  ['/textures/alpine-ground/aerial_grass_rock_arm_2k.jpg', {name:'alpine-properties', ...groundProperties}],
]);
const scanTextures = new Map<string, MapFormat>([
  ['/models/adventure/rock-scans/boulder_01/textures/boulder_01_diff_2k_runtime.webp', {name:'boulder-color', srgb:true, ...surfaceFormat}],
  ['/models/adventure/rock-scans/boulder_01/textures/boulder_01_nor_gl_2k.jpg', {name:'boulder-normal', srgb:false, ...surfaceFormat}],
  ['/models/adventure/rock-scans/boulder_01/textures/boulder_01_arm_2k.jpg', {name:'boulder-properties', ...rockProperties}],
  ['/models/adventure/rock-scans/rock_face_01/textures/rock_face_01_diff_2k_runtime.webp', {name:'escarpment-color', srgb:true, ...surfaceFormat}],
  ['/models/adventure/rock-scans/rock_face_01/textures/rock_face_01_nor_gl_2k.jpg', {name:'escarpment-normal', srgb:false, ...surfaceFormat}],
  ['/models/adventure/rock-scans/rock_face_01/textures/rock_face_01_arm_2k.jpg', {name:'escarpment-properties', ...rockProperties}],
]);
const ktxIdentifier = [0xab,0x4b,0x54,0x58,0x20,0x31,0x31,0xbb,0x0d,0x0a,0x1a,0x0a];
const textureSize = 2048;
const mipCount = 12;
const compactTextureSize = textureSize / 2;

// Color and normal maps in this format carry the packed alpha channels.
export function usesCompressedGroundMap(texture: Texture) {
  return texture.format === RGBA_ASTC_6x6_Format;
}

// Color maps are sRGB. Normal and material-property maps are linear.
type CompressedMip = {width:number; height:number; data:Uint8Array};

function readMipmaps(buffer:ArrayBuffer, start:number, width:number, {blockSize,format}:MapFormat) {
  const header = new DataView(buffer), mipmaps: CompressedMip[] = [];
  let offset = start;
  for (let side=width; side>=1; side/=2) {
    if (offset + 4 > buffer.byteLength) return;
    const bytes = header.getUint32(offset, true);
    offset += 4;
    if (bytes !== Math.ceil(side / blockSize) ** 2 * 16 || offset + bytes > buffer.byteLength) return;
    mipmaps.push({width:side, height:side, data:new Uint8Array(buffer, offset, bytes)});
    offset += bytes;
  }
  if(offset === buffer.byteLength)return {width,height:width,mipmaps,format};
}

function readCompressedMap(buffer: ArrayBuffer, entry: MapFormat) {
  const {srgb,format}=entry;
  if (buffer.byteLength < 64) return;
  const identifier = new Uint8Array(buffer, 0, 12);
  if (!ktxIdentifier.every((value, i) => identifier[i] === value)) return;
  const header = new DataView(buffer);
  const at = (offset:number) => header.getUint32(offset, true);
  const expectedFormat = format + (srgb ? 0x20 : 0);
  if (at(12) !== 0x04030201 || at(16) !== 0 || at(24) !== 0 || at(28) !== expectedFormat ||
      at(36) !== textureSize || at(40) !== textureSize || at(44) !== 0 ||
      at(48) !== 0 || at(52) !== 1 || at(56) !== mipCount) return;
  return readMipmaps(buffer,64+at(60),textureSize,entry);
}

function compactBytes(blockSize:number) {
  let bytes = 0;
  for (let width = compactTextureSize; width >= 1; width /= 2) bytes += 4 + Math.ceil(width / blockSize) ** 2 * 16;
  return bytes;
}

export async function loadCompressedWorldMap(url:string, signal:AbortSignal, onBytes:(bytes:number)=>void, enabled:CompressedWorldTextures) {
  const groundMap = enabled.ground ? groundTextures.get(url) : undefined;
  const entry = groundMap ?? (enabled.rockScans ? scanTextures.get(url) : undefined);
  if (!entry) return;
  const directory = groundMap ? 'ground-gpu' : 'rock-gpu';
  try {
    const suffixBytes = enabled.compact ? compactBytes(entry.blockSize) : 0;
    const response = await fetch(`/textures/${directory}/${entry.name}.ktx`, {
      signal, cache:'force-cache', ...(suffixBytes ? {headers:{Range:`bytes=-${suffixBytes}`}} : {}),
    });
    if (!response.ok) return;
    const buffer = await response.arrayBuffer();
    signal.throwIfAborted();
    let parsed;
    if (response.status === 206 && suffixBytes) {
      const range = response.headers.get('content-range')?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
      if(!range)return;
      const [,start,end,total]=range.map(Number);
      const contentLength = response.headers.get('content-length');
      if (start < 64 || start !== total - suffixBytes || end !== total - 1 || buffer.byteLength !== suffixBytes ||
          (contentLength !== null && Number(contentLength) !== suffixBytes)) return;
      parsed = readMipmaps(buffer,0,compactTextureSize,entry);
    } else {
      parsed = readCompressedMap(buffer, entry);
    }
    if (parsed) onBytes(buffer.byteLength);
    return parsed;
  } catch {
    signal.throwIfAborted();
    // Use the original image through the same progressive stream.
  }
}
