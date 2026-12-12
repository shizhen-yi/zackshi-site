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
type Scenery<G> = {
  mountain: G;
  targets: Float32Array;
  summit?: Point;
  surfaceLight?: Uint8Array;
  grass?: PreparedGrass;
  groundMasks?: GroundMasks;
  vegetation?: PreparedVegetation<G>;
  skyGardens?: PreparedSkyGardens<G>;
  foothill?: G;
  rocks?: BasinRockGeometry<G>;
  ferns?: PreparedFernColony<G>[];
  drawStrips?: {basin?: TerrainDrawStrips; mountain?: TerrainDrawStrips};
  drawTileBounds?: {basin?: TerrainTileBounds; mountain?: TerrainTileBounds};
};
export type PreparedLandscape = Scenery<BufferGeometry> & {basin: PlaneGeometry};
export type LandscapeBuffers = Scenery<SurfaceBuffers> & {
  basin: SurfaceBuffers;
  basinParameters: PlaneGeometry['parameters'];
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

function mapVegetation<A, B>(vegetation: PreparedVegetation<A>, convert: (surface: A) => B): PreparedVegetation<B> {
  return {
    ...vegetation,
    patches: vegetation.patches.map(patch => ({...patch, geometry: convert(patch.geometry)})),
  };
}

// Packing in the worker and restoring on the main thread share the same surface list.
function mapScenery<A, B>(scene: Scenery<A>, convert: (surface: A) => B): Scenery<B> {
  const {mountain, vegetation, skyGardens, ferns, foothill, rocks, ...fields} = scene;
  return {
    mountain: convert(mountain),
    ...fields,
    vegetation: vegetation && mapVegetation(vegetation, convert),
    skyGardens: skyGardens && {
      cliffs: convert(skyGardens.cliffs), water: convert(skyGardens.water), roots: convert(skyGardens.roots),
    },
    ferns: ferns?.map(({fronds, branches}) => ({fronds: convert(fronds), branches: convert(branches)})),
    foothill: foothill && convert(foothill),
    rocks: rocks && {hero: convert(rocks.hero), companions: convert(rocks.companions)},
  };
}

// Walk only the plain packed data. Views can share storage, which must transfer once.
function message<T>(data: T) {
  const buffers = new Set<ArrayBuffer>();
  function collect(value: unknown) {
    if (ArrayBuffer.isView(value)) {
      if (value.buffer instanceof ArrayBuffer) buffers.add(value.buffer);
    } else if (value && typeof value === 'object') {
      for (const field of Object.values(value)) collect(field);
    }
  }
  collect(data);
  return {data, transfer: [...buffers]};
}

export function packVegetation(vegetation: PreparedVegetation) {
  return message(mapVegetation(vegetation, packSurface));
}

export function packLandscape({basin, ...scene}: PreparedLandscape) {
  return message<LandscapeBuffers>({
    basin: packSurface(basin), basinParameters: basin.parameters, ...mapScenery(scene, packSurface),
  });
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

export function unpackLandscape({basin: surface, basinParameters, ...scene}: LandscapeBuffers): PreparedLandscape {
  // Keep the plane's grid dimensions without rebuilding its 58,081 vertices.
  const basin = new PlaneGeometry();
  Object.assign(basin.parameters, basinParameters);
  attachSurface(basin, surface);
  return {basin, ...mapScenery(scene, unpackSurface)};
}
