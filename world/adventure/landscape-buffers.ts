import {Box3, BufferAttribute, BufferGeometry, PlaneGeometry, Sphere, Vector3, type TypedArray} from 'three';
import type {BasinRockGeometry} from './basin-rock-geometry';
import type {PreparedVegetation} from './alien-biome';
import type {PreparedGrass} from './field-dressing';
import type {GroundMasks} from './ground-masks';
import type {PreparedSkyGardens} from './sky-gardens';
import type {PreparedFernColony} from './glass-fan-ferns';
import type {TerrainDrawStrips} from './terrain-draw-range';
import type {TerrainTileBounds} from './terrain-draw-tiles';

type Point = [number, number, number];

type SurfaceBuffers = {
  attributes: Record<string, {array: TypedArray; size: number; normalized: boolean}>;
  index: TypedArray;
  sphere: {center: Point; radius: number};
  bounds?: {min: Point; max: Point};
};
export type PreparedLandscape = {
  basin: PlaneGeometry;
  mountain: BufferGeometry;
  targets: Float32Array;
  summit?: Point;
  surfaceLight?: Uint8Array;
  grass?: PreparedGrass;
  groundMasks?: GroundMasks;
  vegetation?: PreparedVegetation;
  skyGardens?: PreparedSkyGardens;
  foothill?: BufferGeometry;
  rocks?: BasinRockGeometry;
  ferns?: PreparedFernColony[];
  drawStrips?: {basin?: TerrainDrawStrips; mountain?: TerrainDrawStrips};
  drawTileBounds?: {basin?: TerrainTileBounds; mountain?: TerrainTileBounds};
};
export type LandscapeBuffers = {
  basin: SurfaceBuffers;
  basinParameters: PlaneGeometry['parameters'];
  mountain: SurfaceBuffers;
  targets: Float32Array;
  summit?: Point;
  surfaceLight?: Uint8Array;
  grass?: PreparedGrass;
  groundMasks?: GroundMasks;
  vegetation?: PreparedVegetation<SurfaceBuffers>;
  skyGardens?: PreparedSkyGardens<SurfaceBuffers>;
  foothill?: SurfaceBuffers;
  rocks?: BasinRockGeometry<SurfaceBuffers>;
  ferns?: PreparedFernColony<SurfaceBuffers>[];
  drawStrips?: PreparedLandscape['drawStrips'];
  drawTileBounds?: PreparedLandscape['drawTileBounds'];
};

function packSurface(geometry: BufferGeometry): SurfaceBuffers {
  const attributes: SurfaceBuffers['attributes'] = {};
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    attributes[name] = {array: attribute.array, size: attribute.itemSize, normalized: attribute.normalized};
  }
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const {center, radius} = geometry.boundingSphere!;
  const box = geometry.boundingBox;
  const bounds = box ? {min:box.min.toArray(), max:box.max.toArray()} : undefined;
  return {attributes, index: geometry.getIndex()!.array, sphere: {center: center.toArray(), radius}, bounds};
}

export function packVegetation(vegetation: PreparedVegetation) {
  return {
    ...vegetation,
    patches: vegetation.patches.map(patch => ({...patch, geometry: packSurface(patch.geometry)})),
  };
}

export function collectSurfaceBuffers(surfaces: SurfaceBuffers[], transfer: Set<ArrayBuffer>) {
  for (const surface of surfaces) {
    for (const array of [surface.index, ...Object.values(surface.attributes).map(a => a.array)]) {
      if (array.buffer instanceof ArrayBuffer) transfer.add(array.buffer);
    }
  }
}

export function packLandscape({basin, mountain, targets, summit, surfaceLight, grass, groundMasks, vegetation, skyGardens, foothill, rocks, ferns, drawStrips, drawTileBounds}: PreparedLandscape) {
  const data: LandscapeBuffers = {basin: packSurface(basin), basinParameters: basin.parameters, mountain: packSurface(mountain), targets, summit, surfaceLight, grass, groundMasks, drawStrips, drawTileBounds};
  if (vegetation) data.vegetation = packVegetation(vegetation);
  const transfer = new Set<ArrayBuffer>();
  const surfaces = [data.basin, data.mountain, ...(data.vegetation?.patches.map(patch => patch.geometry) ?? [])];
  if (skyGardens) {
    data.skyGardens = {
      cliffs:packSurface(skyGardens.cliffs), water:packSurface(skyGardens.water), roots:packSurface(skyGardens.roots),
    };
    surfaces.push(...Object.values(data.skyGardens));
  }
  if (ferns) {
    data.ferns = ferns.map(({fronds,branches})=>({fronds:packSurface(fronds),branches:packSurface(branches)}));
    for (const {fronds,branches} of data.ferns) surfaces.push(fronds,branches);
  }
  if (foothill) {
    data.foothill = packSurface(foothill);
    surfaces.push(data.foothill);
  }
  if (rocks) {
    data.rocks = {hero:packSurface(rocks.hero), companions:packSurface(rocks.companions)};
    surfaces.push(data.rocks.hero, data.rocks.companions);
  }
  collectSurfaceBuffers(surfaces, transfer);
  if (targets.buffer instanceof ArrayBuffer) transfer.add(targets.buffer);
  if (surfaceLight?.buffer instanceof ArrayBuffer) transfer.add(surfaceLight.buffer);
  for (const batch of grass?.batches ?? []) {
    for (const array of [batch.matrices, batch.colors, batch.phases, batch.bends]) {
      if (array.buffer instanceof ArrayBuffer) transfer.add(array.buffer);
    }
  }
  if (groundMasks) {
    transfer.add(groundMasks.mask.buffer);
    transfer.add(groundMasks.weather.buffer);
  }
  return {data, transfer: [...transfer]};
}

function attachSurface(geometry: BufferGeometry, surface: SurfaceBuffers) {
  for (const [name, {array, size, normalized}] of Object.entries(surface.attributes)) {
    geometry.setAttribute(name, new BufferAttribute(array, size, normalized));
  }
  geometry.setIndex(new BufferAttribute(surface.index, 1));
  geometry.boundingSphere = new Sphere(new Vector3(...surface.sphere.center), surface.sphere.radius);
  if (surface.bounds) {
    geometry.boundingBox = new Box3(new Vector3(...surface.bounds.min), new Vector3(...surface.bounds.max));
  }
}

function unpackSurface(surface: SurfaceBuffers) {
  const geometry = new BufferGeometry();
  attachSurface(geometry, surface);
  return geometry;
}

export function unpackLandscape(data: LandscapeBuffers): PreparedLandscape {
  // Keep the plane's grid dimensions for ground sampling without generating its
  // 58,081 vertices again. The received buffers already own the complete mesh.
  const basin = new PlaneGeometry();
  Object.assign(basin.parameters, data.basinParameters);
  attachSurface(basin, data.basin);
  const mountain = unpackSurface(data.mountain);
  const vegetation = data.vegetation && {
    ...data.vegetation,
    patches: data.vegetation.patches.map(patch => ({...patch, geometry:unpackSurface(patch.geometry)})),
  };
  const skyGardens = data.skyGardens && {
    cliffs:unpackSurface(data.skyGardens.cliffs), water:unpackSurface(data.skyGardens.water),
    roots:unpackSurface(data.skyGardens.roots),
  };
  const foothill = data.foothill && unpackSurface(data.foothill);
  const rocks = data.rocks && {
    hero:unpackSurface(data.rocks.hero), companions:unpackSurface(data.rocks.companions),
  };
  const ferns = data.ferns?.map(({fronds,branches})=>({fronds:unpackSurface(fronds),branches:unpackSurface(branches)}));
  return {basin, mountain, targets: data.targets, summit:data.summit, surfaceLight: data.surfaceLight, grass: data.grass,
    groundMasks: data.groundMasks, vegetation, skyGardens, foothill, rocks, ferns, drawStrips:data.drawStrips, drawTileBounds:data.drawTileBounds};
}
