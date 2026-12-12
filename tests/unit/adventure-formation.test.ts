import {describe, expect, it} from 'vitest';
import {BufferGeometry, DoubleSide, Float32BufferAttribute, InstancedMesh, Line3, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Triangle, Vector3} from 'three';
import {sampleFormationTargets, type FormationSurface} from '../../world/adventure/environment';
import {CLIFF_LANES, FORMATION_LANES, SURFACE_LIGHT_CHANNELS, landscapeFormation} from '../../world/adventure/formation';
import {buildSkyGardens, buildSkyGardenSurfaces, dawnOnShelf, plantSkyGrove, skyPlantCount} from '../../world/adventure/sky-gardens';
import {buildFoothillTreeGeometry} from '../../world/adventure/mountain-water';
import {LOOKOUT} from '../../world/adventure/navigation';

const slope: FormationSurface = {
  // Triangle A(0,0,0), B(1,1,0), C(0,0,1): every point obeys y === x.
  positions: new Float32Array([0, 0, 0, 1, 1, 0, 0, 0, 1]),
  indices: new Uint16Array([0, 1, 2]),
  weight: .65,
};

const shelf: FormationSurface = {
  // A second known triangle, separated in x, for the pool ratio check.
  positions: new Float32Array([10, 2, 0, 11, 2, 0, 10, 2, 1]),
  indices: new Uint16Array([0, 1, 2]),
  weight: .35,
};

describe('formation target sampler', () => {
  it('returns points inside a sloped triangle and on its plane', () => {
    const points = sampleFormationTargets([slope], 200, 11);
    expect(points.length).toBe(600);
    for (let i = 0; i < points.length; i += 3) {
      const x = points[i], y = points[i + 1], z = points[i + 2];
      expect(x).toBeGreaterThanOrEqual(-1e-6);
      expect(x).toBeLessThanOrEqual(1 + 1e-6);
      expect(z).toBeGreaterThanOrEqual(-1e-6);
      expect(z).toBeLessThanOrEqual(1 + 1e-6);
      expect(x + z).toBeLessThanOrEqual(1 + 1e-6);
      expect(y).toBeCloseTo(x, 5);
    }
  });

  it('is deterministic and honors relative surface weights', () => {
    const first = sampleFormationTargets([slope, shelf], 1000, 0x1234);
    const second = sampleFormationTargets([slope, shelf], 1000, 0x1234);
    expect(Array.from(first)).toEqual(Array.from(second));
    let shelfPoints = 0;
    for (let i = 0; i < first.length; i += 3) if (first[i] >= 9) shelfPoints += 1;
    const ratio = shelfPoints / 1000;
    expect(ratio).toBeGreaterThan(.28);
    expect(ratio).toBeLessThan(.42);
  });

  it('handles zero, negative, fractional and missing surfaces safely', () => {
    expect(sampleFormationTargets([slope], 0)).toHaveLength(0);
    expect(sampleFormationTargets([slope], -4)).toHaveLength(0);
    expect(sampleFormationTargets([slope], 2.9)).toHaveLength(6);
    expect(sampleFormationTargets([], 10)).toHaveLength(30);
    expect(sampleFormationTargets([{...slope, weight: 0}], 10)).toEqual(new Float32Array(30));
    expect(sampleFormationTargets([slope], Number.POSITIVE_INFINITY)).toHaveLength(0);
    expect(sampleFormationTargets([slope], Number.NaN)).toHaveLength(0);
  });

  it('interleaves exact floating rock and waterfall samples before draw-range reduction', () => {
    const terrain = new BufferGeometry();
    terrain.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
    terrain.setIndex([0, 1, 2]);
    const sky = buildSkyGardens({value:0});
    // Read the geometry used by the rendered cliffs and falls, including the bridge.
    const cliffs = sky.getObjectByName('SuspendedCliffs'), water = sky.getObjectByName('SkyGardenWaterfalls');
    if (!(cliffs instanceof Mesh) || !(water instanceof Mesh)) throw new Error('Missing Sky Gardens surfaces');
    const surfaces = {cliffs:cliffs.geometry, water:water.geometry};
    const count = FORMATION_LANES * 2 + CLIFF_LANES + 1;
    const {positions:targets,surfaceLight} = landscapeFormation(terrain, terrain, surfaces, count);
    const particle = new Vector3(), nearest = new Vector3(), barycentric = new Vector3(), triangle = new Triangle();
    const onSurface = (geometry: BufferGeometry, index: number) => {
      particle.fromArray(targets, index * 3);
      const positions = geometry.getAttribute('position'), indices = geometry.getIndex()!;
      for (let i = 0; i < indices.count; i += 3) {
        triangle.a.fromBufferAttribute(positions, indices.getX(i));
        triangle.b.fromBufferAttribute(positions, indices.getX(i + 1));
        triangle.c.fromBufferAttribute(positions, indices.getX(i + 2));
        if (triangle.closestPointToPoint(particle, nearest).distanceToSquared(particle) >= 1e-8) continue;
        const uv = geometry.getAttribute('uv');
        const start = geometry.getAttribute('aDawnStart');
        const slot = index * SURFACE_LIGHT_CHANNELS;
        if (!uv || !start) return surfaceLight[slot] === 0 && surfaceLight[slot + 1] === 0;
        if (!triangle.getBarycoord(particle, barycentric)) continue;
        const level = uv.getY(indices.getX(i)) * barycentric.x
          + uv.getY(indices.getX(i + 1)) * barycentric.y
          + uv.getY(indices.getX(i + 2)) * barycentric.z;
        const dawn = start.getX(indices.getX(i)) * barycentric.x
          + start.getX(indices.getX(i + 1)) * barycentric.y
          + start.getX(indices.getX(i + 2)) * barycentric.z;
        if (Math.abs(level - surfaceLight[slot] / 255) <= .002
          && Math.abs(dawn - surfaceLight[slot + 1] / 255) <= .002) return true;
      }
      return false;
    };
    for (let index = 0; index < count; index++) {
      const lane = index % FORMATION_LANES;
      const geometry = lane < CLIFF_LANES ? surfaces.cliffs : lane === CLIFF_LANES ? surfaces.water : terrain;
      expect(onSurface(geometry, index)).toBe(true);
    }
  });

  it('anchors each spillway to the rock and accelerates the falling water', () => {
    const {cliffs, water}=buildSkyGardenSurfaces();
    const rock=cliffs.getAttribute('position'), indices=cliffs.getIndex()!;
    const points=water.getAttribute('position'), uv=water.getAttribute('uv');
    const wall=new Mesh(cliffs,new MeshBasicMaterial({side:DoubleSide}));
    const ray=new Raycaster(), from=new Vector3(), to=new Vector3();
    const edge=new Line3(), lip=new Vector3(), nearest=new Vector3();
    function onRockEdge() {
      for(let i=0;i<indices.count;i++){
        edge.start.fromBufferAttribute(rock,indices.getX(i));
        edge.end.fromBufferAttribute(rock,indices.getX(i%3===2?i-2:i+1));
        edge.closestPointToPoint(lip,true,nearest);
        if(nearest.distanceToSquared(lip)<1e-9)return true;
      }
      return false;
    }
    let strands=0, step=0;
    for(let i=0;i<points.count;i++){
      if(uv.getY(i)===1){
        lip.fromBufferAttribute(points,i);
        expect(onRockEdge()).toBe(true);
        strands++;
        if(uv.getX(i)===.5){
          from.copy(lip);
          step=0;
        }
      }else if(uv.getX(i)===.5){
        // A firmly attached lip can still pour through a lower overhang.
        to.fromBufferAttribute(points,i);
        const drop=from.y-to.y;
        expect(drop).toBeGreaterThan(step);
        step=drop;
        ray.near=.0001;
        ray.far=from.distanceTo(to);
        ray.ray.origin.copy(from);
        ray.ray.direction.subVectors(to,from).normalize();
        expect(ray.intersectObject(wall,false)).toHaveLength(0);
        from.copy(to);
      }
    }
    expect(strands).toBeGreaterThan(0);
  });

  it('carries dawn across the current saddle and down each waterfall from its lip', () => {
    const sky = buildSkyGardens({value:0});
    const cliffs = sky.getObjectByName('SuspendedCliffs'), water = sky.getObjectByName('SkyGardenWaterfalls');
    if (!(cliffs instanceof Mesh) || !(water instanceof Mesh)) throw new Error('Missing Sky Gardens surfaces');
    const rockPosition = cliffs.geometry.getAttribute('position');
    const rockDawn = cliffs.geometry.getAttribute('aDawnStart');
    let maxRockError = 0;
    for (let i = 0; i < rockPosition.count; i++) {
      const expected = dawnOnShelf(rockPosition.getX(i), rockPosition.getZ(i));
      maxRockError = Math.max(maxRockError, Math.abs(rockDawn.getX(i) - expected));
    }
    expect(maxRockError).toBeLessThan(1e-6);

    const flow = water.geometry.getAttribute('uv');
    const waterPosition = water.geometry.getAttribute('position');
    const waterDawn = water.geometry.getAttribute('aDawnStart');
    const lipTimes = new Map<number, number>();
    let maxWaterError = 0;
    for (let i = 0; i < flow.count; i++) {
      const u = flow.getX(i);
      if (flow.getY(i) === 1) {
        lipTimes.set(u, dawnOnShelf(waterPosition.getX(i), waterPosition.getZ(i)));
      }
      maxWaterError = Math.max(maxWaterError, Math.abs(waterDawn.getX(i) - lipTimes.get(u)!));
    }
    expect(maxWaterError).toBeLessThan(1e-6);
    const westCliff = dawnOnShelf(-64, -152);
    const westShoulder = dawnOnShelf(-19, -122);
    const saddle = dawnOnShelf(1.5, -120.9);
    const eastShoulder = dawnOnShelf(22, -127);
    const eastCliff = dawnOnShelf(74, -167);
    const rear = dawnOnShelf(34, -249);
    expect(westShoulder - westCliff).toBeGreaterThan(.02);
    expect(saddle - westShoulder).toBeGreaterThan(.15);
    expect(eastShoulder - saddle).toBeGreaterThan(.15);
    expect(eastCliff - eastShoulder).toBeGreaterThan(.18);
    expect(rear).toBeGreaterThan(eastCliff);
    expect(rear).toBeLessThan(1);
  });

  it('keeps near and distant sky-garden crowns outside the lookout airspace', () => {
    const {cliffs,water}=buildSkyGardenSurfaces();
    const material=new MeshBasicMaterial();
    const nearGeometry=buildFoothillTreeGeometry();
    const distantGeometry=buildFoothillTreeGeometry(true);
    const trees=new InstancedMesh(nearGeometry,material,skyPlantCount.trees);
    const palms=new InstancedMesh(nearGeometry,material,skyPlantCount.palms);
    trees.count=0;palms.count=0;
    plantSkyGrove(cliffs,trees,palms);
    const matrix=new Matrix4(),world=new Vector3();
    let minimum=Infinity;
    for(const geometry of [nearGeometry,distantGeometry]){
      const positions=geometry.getAttribute('position');
      for(let instance=0;instance<trees.count;instance++){
        trees.getMatrixAt(instance,matrix);
        for(let vertex=0;vertex<positions.count;vertex++){
          world.fromBufferAttribute(positions,vertex).applyMatrix4(matrix);
          if(world.y<LOOKOUT.y-.4)continue;
          const dx=(world.x-LOOKOUT.x)/(LOOKOUT.rx+.5),dz=(world.z-LOOKOUT.z)/(LOOKOUT.rz+.5);
          minimum=Math.min(minimum,Math.hypot(dx,dz));
        }
      }
    }
    trees.dispose();palms.dispose();material.dispose();
    for(const geometry of [cliffs,water,nearGeometry,distantGeometry])geometry.dispose();
    expect(trees.count).toBe(skyPlantCount.trees);
    expect(minimum).toBeGreaterThanOrEqual(1);
  });

  it('records a representative 115k-triangle / 160k-target run', () => {
    const triangleCount = 115_000;
    const positions = new Float32Array(triangleCount * 9);
    const indices = new Uint32Array(triangleCount * 3);
    for (let i = 0; i < triangleCount; i += 1) {
      const vertex = i * 3, offset = i * 9;
      positions.set([0, 0, 0, 1, 0, 0, 0, 0, 1], offset);
      indices.set([vertex, vertex + 1, vertex + 2], i * 3);
    }
    const started = performance.now();
    const points = sampleFormationTargets([{positions, indices, weight: 1}], 160_000, 0x7ac1);
    const elapsed = performance.now() - started;
    console.info(`[formation-bench] 115k triangles -> 160k targets: ${elapsed.toFixed(1)}ms`);
    expect(points).toHaveLength(480_000);
  });
});

