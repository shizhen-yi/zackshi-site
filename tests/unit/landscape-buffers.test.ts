import * as THREE from "three";
import {describe, expect, it} from "vitest";
import {buildBasinGeometry} from "../../world/adventure/basin-geometry";
import {buildMountainGeometry} from "../../world/adventure/distant-mountains";
import {prepareGrass} from "../../world/adventure/field-dressing";
import {prepareGroundMasks} from "../../world/adventure/ground-masks";
import {prepareBasinRocks} from "../../world/adventure/basin-rock-geometry";
import {packLandscape, packVegetation, unpackLandscape} from "../../world/adventure/landscape-buffers";
import {buildSkyGardens, prepareSkyGardens} from "../../world/adventure/sky-gardens";
import {buildFoothillTreeGeometry} from "../../world/adventure/mountain-water";
import {buildGlassFanFerns,prepareGlassFanFerns} from '../../world/adventure/glass-fan-ferns';

describe("prepared landscape buffers", () => {
  it("preserves the basin geometry contract and exact PlaneGeometry parameters", () => {
    const basin = buildBasinGeometry();
    const position = basin.getAttribute("position");
    const color = basin.getAttribute("color");
    const normal = basin.getAttribute("normal");
    const index = basin.getIndex();

    expect(basin.parameters).toMatchObject({width: 180, height: 180, widthSegments: 240, heightSegments: 240});
    expect(position.count).toBe(58_081);
    expect(color.count).toBe(position.count);
    expect(normal.count).toBe(position.count);
    expect(index?.count).toBe(345_600);
    expect(index?.array).toBeInstanceOf(Uint16Array);
    expect([...position.array.slice(0, 6)]).toEqual([-90, 6.451186656951904, -90, -89.25, 6.420493125915527, -90]);
    expect([...color.array.slice(0, 3)]).toEqual([0.458353728055954, 0.5054330229759216, 0.4671127200126648]);
    expect([...normal.array.slice(0, 3)]).toEqual([0.04008648172020912, 0.9795178771018982, -0.19732670485973358]);
  });

  it("keeps a distinct lit rib on the north summit and a lower saddle alongside it", () => {
    const mountain = buildMountainGeometry();
    const vertices = mountain.getAttribute("position");
    const heightAt = (x: number, z: number) => {
      const column = Math.round((x / 580 + .5) * 240);
      const row = Math.round((z / 580 + .5) * 240);
      return vertices.getY(row * 241 + column);
    };
    const northFace = heightAt(32.4, -138.7);
    expect(northFace - heightAt(23.3, -141.1)).toBeGreaterThan(5);
    expect(heightAt(35, -162)).toBeGreaterThan(northFace);
    expect(heightAt(0, -164)).toBeLessThan(northFace);
    mountain.dispose();
  });

  it("transfers every attribute, index and formation target without changing the unpacked structure", () => {
    const basin = buildBasinGeometry();
    const mountain = buildMountainGeometry();
    const targets = new Float32Array([1, 2, 3, -4, 5, -6]);
    const surfaceLight = new Uint8Array([27, 219, 142, 83]);
    const packed = packLandscape({basin, mountain, targets, surfaceLight});
    const expectedBuffers = [
      basin.getIndex()!.array.buffer,
      ...Object.values(basin.attributes).map(attribute => attribute.array.buffer),
      mountain.getIndex()!.array.buffer,
      ...Object.values(mountain.attributes).map(attribute => attribute.array.buffer),
      targets.buffer,
      surfaceLight.buffer,
    ];
    expect(packed.transfer).toHaveLength(new Set(expectedBuffers).size);
    expect(packed.transfer).toEqual(expect.arrayContaining(expectedBuffers));

    const sourceArrays = [
      basin.getIndex()!.array,
      ...Object.values(basin.attributes).map(attribute => attribute.array),
      mountain.getIndex()!.array,
      ...Object.values(mountain.attributes).map(attribute => attribute.array),
      targets,
      surfaceLight,
    ];
    const sourceBytes = sourceArrays.map(array => new Uint8Array(array.buffer.slice(0)));
    const sourceMetadata = [
      ...Object.entries(basin.attributes).map(([name, attribute]) => ["basin", name, attribute.itemSize, attribute.normalized] as const),
      ...Object.entries(mountain.attributes).map(([name, attribute]) => ["mountain", name, attribute.itemSize, attribute.normalized] as const),
    ];
    const received = structuredClone(packed.data, {transfer: packed.transfer});
    expect(sourceArrays.every(array => array.byteLength === 0)).toBe(true);
    const receivedArrays = [
      received.basin.index,
      ...Object.values(received.basin.attributes).map(attribute => attribute.array),
      received.mountain.index,
      ...Object.values(received.mountain.attributes).map(attribute => attribute.array),
      received.targets,
      received.surfaceLight!,
    ];
    for (const [index, array] of receivedArrays.entries()) {
      const receivedBytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
      expect(receivedBytes.equals(Buffer.from(sourceBytes[index]))).toBe(true);
    }

    const unpacked = unpackLandscape(received);
    expect(unpacked.basin.parameters).toMatchObject({width: 180, height: 180, widthSegments: 240, heightSegments: 240});
    const unpackedArrays = [
      unpacked.basin.getIndex()!.array,
      ...Object.values(unpacked.basin.attributes).map(attribute => attribute.array),
      unpacked.mountain.getIndex()!.array,
      ...Object.values(unpacked.mountain.attributes).map(attribute => attribute.array),
      unpacked.targets,
      unpacked.surfaceLight!,
    ];
    for (const [index, array] of unpackedArrays.entries()) {
      const unpackedBytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
      expect(unpackedBytes.equals(Buffer.from(sourceBytes[index]))).toBe(true);
    }
    expect(Array.from(unpacked.targets)).toEqual([1, 2, 3, -4, 5, -6]);
    for (const [surface, name, itemSize, normalized] of sourceMetadata) {
      const attribute = (surface === "basin" ? unpacked.basin : unpacked.mountain).getAttribute(name);
      expect([attribute.itemSize, attribute.normalized]).toEqual([itemSize, normalized]);
    }
    expect(unpacked.basin.getIndex()!.array).toBeInstanceOf(Uint16Array);
    expect(unpacked.mountain.getIndex()!.array).toBeInstanceOf(Uint16Array);
  });

  it("transfers grass batch attributes and preserves their wind bounds", () => {
    const basin = new THREE.PlaneGeometry(2, 2, 1, 1);
    const mountain = new THREE.PlaneGeometry(4, 4, 1, 1);
    const grass = prepareGrass({seed: 0x17a11, bladeCount: 8000});
    const arrays = (batch: typeof grass.batches[number]) => [batch.matrices, batch.colors, batch.phases, batch.bends];
    const bytes = grass.batches.map(batch => arrays(batch).map(array => Buffer.from(array.buffer.slice(0))));
    const bounds = grass.batches.map(batch => [batch.min, batch.max]);
    expect(grass.batches.length).toBeGreaterThan(1);

    const packed = packLandscape({basin, mountain, targets: new Float32Array(), grass});
    const received = unpackLandscape(structuredClone(packed.data, {transfer: packed.transfer})).grass!;
    expect(grass.batches.every(batch => arrays(batch).every(array => array.byteLength === 0))).toBe(true);
    expect(received.batches.map(batch => [batch.min, batch.max])).toEqual(bounds);
    for (const [index, batch] of received.batches.entries()) {
      arrays(batch).forEach((array, attribute) => {
        expect(Buffer.from(array.buffer).equals(bytes[index][attribute])).toBe(true);
      });
    }
  });

  it("transfers grass and moisture masks without changing their texels", () => {
    const basin = new THREE.PlaneGeometry(2, 2);
    const mountain = new THREE.PlaneGeometry(4, 4);
    const groundMasks = prepareGroundMasks([{x: 3.5, z: -5.25, radius: 4}]);
    const mask = Buffer.from(groundMasks.mask);
    const weather = Buffer.from(groundMasks.weather);
    const {data, transfer} = packLandscape({basin, mountain, targets: new Float32Array(), groundMasks});
    const received = unpackLandscape(structuredClone(data, {transfer})).groundMasks!;

    expect(groundMasks.mask.byteLength).toBe(0);
    expect(groundMasks.weather.byteLength).toBe(0);
    expect(Buffer.from(received.mask).equals(mask)).toBe(true);
    expect(Buffer.from(received.weather).equals(weather)).toBe(true);
  });

  it("transfers shared vegetation storage once when the forest is built separately", () => {
    const geometry = new THREE.PlaneGeometry(1, 1);
    const {data, transfer} = packVegetation({
      patches: [
        {key: "0,0", layer: "bark", geometry},
        {key: "0,1", layer: "bark", geometry},
      ],
      colliders: [], insects: [],
    });
    const {patches} = structuredClone(data, {transfer});
    expect(geometry.getAttribute("position").array.byteLength).toBe(0);
    expect(patches[0].geometry.index).toBe(patches[1].geometry.index);
    expect(patches[0].geometry.attributes.position.array.length).toBe(12);
  });

  it("transfers vegetation meshes, wind bounds and ecosystem placement", () => {
    const basin = new THREE.PlaneGeometry(2, 2);
    const mountain = new THREE.PlaneGeometry(4, 4);
    const geometry = new THREE.PlaneGeometry(3, 2, 2, 1).translate(4, 5, 6);
    const full = geometry.getIndex()!.array;
    const fullIndexCount = full.length;
    geometry.setIndex([...full,0,3,2,3,5,2]);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    geometry.boundingSphere!.radius += .18;
    const expectedBounds = geometry.boundingSphere!.clone();
    const expectedBox = geometry.boundingBox!.clone();
    const expectedPositions = Array.from(geometry.getAttribute('position').array);
    const expectedIndices = Array.from(geometry.getIndex()!.array);
    const colliders = [{x: 4, z: 6, r: .6, height: 8}];
    const insects = [{x: 4, z: 6, y: 3, r: 1.2, phase: .9, size: .04}];
    const packed = packLandscape({basin, mountain, targets: new Float32Array(), vegetation: {
      patches: [{key: '0,0', layer: 'crowns', geometry, fullIndexCount}], colliders, insects,
    }});
    const received = unpackLandscape(structuredClone(packed.data, {transfer: packed.transfer})).vegetation!;
    expect(geometry.getAttribute('position').array.byteLength).toBe(0);
    expect(geometry.getIndex()!.array.byteLength).toBe(0);
    expect(received.colliders).toEqual(colliders);
    expect(received.insects).toEqual(insects);
    const patch = received.patches[0];
    expect(patch).toMatchObject({key: '0,0', layer: 'crowns', fullIndexCount});
    expect(patch.geometry.boundingSphere).toEqual(expectedBounds);
    expect(patch.geometry.boundingBox).toEqual(expectedBox);
    expect(Array.from(patch.geometry.getAttribute('position').array)).toEqual(expectedPositions);
    expect(Array.from(patch.geometry.getIndex()!.array)).toEqual(expectedIndices);
  });

  it("transfers the rock meshes and keeps the sampled summit", () => {
    const basin = new THREE.PlaneGeometry(2, 2);
    const mountain = new THREE.PlaneGeometry(4, 4);
    const rocks = prepareBasinRocks();
    const summit: [number, number, number] = [-64, 66, -130];
    const normals = rocks.companions.getAttribute('normal').array.slice();
    const {data, transfer} = packLandscape({basin, mountain, targets:new Float32Array(), summit, rocks});
    const received = structuredClone(data, {transfer});
    const prepared = unpackLandscape(received);
    expect(prepared.summit).toEqual(summit);
    expect(rocks.hero.getIndex()!.array.byteLength).toBe(0);
    expect(prepared.rocks!.hero.getIndex()!.array).toBe(received.rocks!.hero.index);
    expect(prepared.rocks!.companions.getAttribute('normal').array).toEqual(normals);
    expect(prepared.rocks!.companions.getAttribute('position').array).toBe(received.rocks!.companions.attributes.position.array);
  });

  it("reuses the transferred garden surfaces and keeps their dawn attributes", () => {
    const basin = new THREE.PlaneGeometry(2, 2);
    const mountain = new THREE.PlaneGeometry(4, 4);
    const skyGardens = prepareSkyGardens();
    const foothill = buildFoothillTreeGeometry();
    const arrays = (geometry: THREE.BufferGeometry) =>
      [geometry.getIndex()!, ...Object.values(geometry.attributes)].map(attribute => attribute.array);
    const originals = [skyGardens.cliffs, skyGardens.water, skyGardens.roots, foothill].map(arrays);
    const expected = originals.map(list => list.map(array => Buffer.from(array.buffer.slice(0))));
    const {data, transfer} = packLandscape({basin, mountain, targets: new Float32Array(), skyGardens, foothill});
    const received = structuredClone(data, {transfer});
    const unpacked = unpackLandscape(received);
    expect(originals.flat().every(array => array.byteLength === 0)).toBe(true);
    const garden = buildSkyGardens({value:0}, undefined, unpacked.skyGardens);
    const rock = garden.getObjectByName('SuspendedCliffs') as THREE.Mesh;
    const water = garden.getObjectByName('SkyGardenWaterfalls') as THREE.Mesh;
    const roots = garden.getObjectByName('HangingGardenRoots') as THREE.Mesh;
    expect(rock.geometry).toBe(unpacked.skyGardens!.cliffs);
    expect(water.geometry).toBe(unpacked.skyGardens!.water);
    expect(roots.geometry).toBe(unpacked.skyGardens!.roots);
    expect(rock.geometry.getAttribute('aDawnStart').array).toBe(received.skyGardens!.cliffs.attributes.aDawnStart.array);
    const rendered = [rock.geometry, water.geometry, roots.geometry, unpacked.foothill!].map(arrays);
    rendered.forEach((list, mesh) => list.forEach((array, channel) => {
      expect(Buffer.from(array.buffer).equals(expected[mesh][channel])).toBe(true);
    }));
  });

  it("transfers the original fern surfaces and installs the same outlines as the fallback", () => {
    const ground=(x:number,z:number)=>.12*x-.04*z;
    const ferns=prepareGlassFanFerns(ground);
    const {data,transfer}=packLandscape({
      basin:new THREE.PlaneGeometry(2,2), mountain:new THREE.PlaneGeometry(4,4),
      targets:new Float32Array(), ferns,
    });
    const received=structuredClone(data,{transfer});
    const prepared=unpackLandscape(received).ferns!;
    const build=(surfaces?: typeof prepared)=>{
      const ferns=buildGlassFanFerns(ground,{value:0},{value:new THREE.Vector2()},new THREE.MeshStandardMaterial(),undefined,undefined,surfaces);
      ferns.stages.forEach(stage=>stage());
      return ferns.root.children as THREE.Mesh<THREE.BufferGeometry>[];
    };
    // Compare the full typed-array views without expanding dense fern geometry
    // into individual Vitest assertions for every vertex.
    function expectSameView(actual: ArrayBufferView, expected: ArrayBufferView) {
      expect(actual.constructor).toBe(expected.constructor);
      const bytes = (view: ArrayBufferView) => Buffer.from(view.buffer, view.byteOffset, view.byteLength);
      expect(bytes(actual).equals(bytes(expected))).toBe(true);
    }
    const current=build(prepared), fallback=build();
    expect(current.map(mesh=>mesh.name)).toEqual(fallback.map(mesh=>mesh.name));
    expect(current).toHaveLength(12);
    for (const [index,mesh] of current.entries()) {
      const expected=fallback[index].geometry;
      const geometry=mesh.geometry;
      const transferred=received.ferns![Math.floor(index/2)][index%2===0?'fronds':'branches'];
      expect(geometry.index!.array).toBe(transferred.index);
      expectSameView(geometry.index!.array, expected.index!.array);
      for(const [name,attribute] of Object.entries(geometry.attributes)) {
        expect(attribute.array).toBe(transferred.attributes[name].array);
        expectSameView(attribute.array, expected.getAttribute(name).array);
      }
      if(index%2===0)expect(geometry.boundingSphere).toEqual(expected.boundingSphere);
    }
  });

  it("rejects a surface pack without an index rather than sending an unusable mesh", () => {
    const basin = new THREE.PlaneGeometry(2, 2, 1, 1);
    basin.setIndex(null);
    expect(() => packLandscape({basin, mountain: new THREE.BufferGeometry(), targets: new Float32Array()})).toThrow();
  });
});
