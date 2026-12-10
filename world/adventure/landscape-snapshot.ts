import type {LandscapeBuffers} from './landscape-buffers';

export type LandscapeSnapshot = {
  desktop: LandscapeBuffers;
  compact: Pick<LandscapeBuffers, 'targets' | 'summit' | 'surfaceLight'>;
};

const EMBEDDED_LANDSCAPE_FORMAT = 0x31444e4c;
const HEADER_SIZE = 8;
const arrayTypes = [Uint8Array, Uint16Array, Uint32Array, Float32Array] as const;
const align = (offset: number) => Math.ceil(offset / 4) * 4;

export function encodeLandscapeSnapshot(snapshot: LandscapeSnapshot) {
  const sections: {offset: number; bytes: Uint8Array}[] = [];
  let size = 0;
  const manifest = new TextEncoder().encode(JSON.stringify(snapshot, (_name, value: unknown) => {
    if (!ArrayBuffer.isView(value)) return value;
    const type = arrayTypes.findIndex(array => value.constructor === array);
    if (type < 0) throw new TypeError(`Unexpected landscape buffer ${value.constructor.name}`);
    const offset = size;
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    sections.push({offset, bytes});
    size = align(offset + bytes.byteLength);
    return {buffer: [type, offset, bytes.byteLength / arrayTypes[type].BYTES_PER_ELEMENT]};
  }));

  const base = align(HEADER_SIZE + manifest.byteLength);
  const snapshotBytes = new ArrayBuffer(base + size);
  const header = new DataView(snapshotBytes);
  header.setUint32(0, EMBEDDED_LANDSCAPE_FORMAT, true);
  header.setUint32(4, manifest.byteLength, true);
  const bytes = new Uint8Array(snapshotBytes);
  bytes.set(manifest, HEADER_SIZE);
  for (const section of sections) bytes.set(section.bytes, base + section.offset);
  return bytes;
}

export function decodeLandscapeSnapshot(bytes: ArrayBuffer): LandscapeSnapshot {
  const header = new DataView(bytes);
  if (header.byteLength < HEADER_SIZE || header.getUint32(0, true) !== EMBEDDED_LANDSCAPE_FORMAT) {
    throw new Error('Invalid landscape snapshot');
  }
  const manifestLength = header.getUint32(4, true);
  const base = align(HEADER_SIZE + manifestLength);
  if (base > bytes.byteLength) throw new Error('Incomplete landscape manifest');
  const manifest = new TextDecoder().decode(new Uint8Array(bytes, HEADER_SIZE, manifestLength));
  return JSON.parse(manifest, (_name, value) => {
    if (!Array.isArray(value?.buffer)) return value;
    const [tag, offset, count] = value.buffer as number[];
    const ArrayType = arrayTypes[tag];
    if (!ArrayType || !Number.isSafeInteger(offset) || offset < 0 || offset % 4 !== 0 ||
        !Number.isSafeInteger(count) || count < 0 || base + offset + count * ArrayType.BYTES_PER_ELEMENT > bytes.byteLength) {
      throw new Error('Invalid landscape buffer section');
    }
    return new ArrayType(bytes, base + offset, count);
  });
}
