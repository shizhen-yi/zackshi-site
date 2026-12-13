import * as THREE from 'three';
import {inCanopySpring, PLACES, terrainHeight} from './terrain';
import {TRAIL_ROUTES,trailCurve} from './stone-trails';
import {createInstanceClusters} from './instance-clusters';
import {ARCH_PLACEMENTS, architecturalFootPositions} from './architectural-layout';
import {createTrailNeighborhood} from './trail-neighborhood';

type FieldDressing = {
  patches: Array<{x:number;z:number;radius:number}>;
  update(time: number, cameraPosition?: THREE.Vector3, temporalViewportHeight?: number): void;
  dispose(): void;
};

type Options = {
  seed?: number;
  bladeCount?: number;
  seedheadCount?: number;
  surfaceHeight?: (x:number,z:number)=>number;
  grass?: PreparedGrass;
};

export type GrassLayout = {
  matrices: Float32Array;
  colors: Float32Array;
  phases: Float32Array;
  bends: Float32Array;
  placed: number;
  patches: Array<{x:number;z:number;radius:number}>;
  randomState: number;
};

type GrassBatch = {
  matrices: Float32Array;
  colors: Float32Array;
  phases: Float32Array;
  bends: Float32Array;
  min: [number, number, number];
  max: [number, number, number];
};

export type PreparedGrass = Pick<GrassLayout, 'patches' | 'randomState'> & {batches: GrassBatch[]};

function rng(seed: number) {
  let state = seed >>> 0;
  const next = () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296);
  return Object.assign(next, {state: () => state});
}

function ground(x: number, z: number) {
  return terrainHeight(x, z) + .006;
}

function nearLandmark(x: number, z: number) {
  return PLACES.some(place => Math.hypot(x - place.x, z - place.z) < place.radius + .8);
}

const ARCH_FEET = ARCH_PLACEMENTS.flatMap(architecturalFootPositions);
function architectureWeight(x: number, z: number) {
  let nearestSquared = Infinity;
  for (const foot of ARCH_FEET) {
    const dx = (x - foot.x) / 2.25, dz = (z - foot.z) / 1.9;
    nearestSquared = Math.min(nearestSquared, dx * dx + dz * dz);
  }
  // Clear the 2.25 x 1.9m foot and feather sparse dressing beyond it.
  return THREE.MathUtils.smoothstep(Math.sqrt(nearestSquared), 1, 1.36);
}

const trailSamples = TRAIL_ROUTES.flatMap(route => trailCurve(route).getSpacedPoints(180));
const trailNeighborhood = createTrailNeighborhood(trailSamples, 4);

function pathDistance(x: number, z: number) {
  // Use the same curved routes as the visible paving; the grid keeps the
  // 26,000 placement checks local instead of scanning every route sample.
  const nearest = trailNeighborhood.nearestDelta(x, z);
  return nearest.squared === Infinity ? Infinity : Math.hypot(nearest.dx, nearest.dz);
}
function pathEdgeWeight(x: number, z: number) {
  const distance=pathDistance(x,z);
  // Keep the authored walkable core open, then feather grass back in over a
  // slightly broken shoulder. The narrower lower bound avoids a ruler edge;
  // the wider upper bound lets a few existing clumps bridge into the soil.
  return THREE.MathUtils.smoothstep(distance,.94,2.58);
}

function routeBiasedCenter(random: () => number) {
  // Most dressing belongs to the lived-in margin of a route. Sampling a
  // route tangent and offsetting its normal gives the meadow a broken rhythm
  // instead of another radial ring around the spawn point.
  if (trailSamples.length && random() < .82) {
    const index = Math.floor(random() * (trailSamples.length - 1));
    const point = trailSamples[index];
    const next = trailSamples[index + 1];
    const tx = next.x - point.x, tz = next.z - point.z;
    const length = Math.hypot(tx, tz) || 1;
    const side = random() < .5 ? -1 : 1;
    const offset = 1.2 + Math.pow(random(), .72) * 3.1;
    const along = (random() - .5) * 5.2;
    return {
      x: point.x + tx / length * along - tz / length * offset * side,
      z: point.z + tz / length * along + tx / length * offset * side,
    };
  }
  const angle = random() * Math.PI * 2;
  const radius = 4 + Math.pow(random(), .68) * 38;
  return {x: Math.cos(angle) * radius + (random() - .5) * 2, z: Math.sin(angle) * radius + (random() - .5) * 2};
}

function routeEdgeCenter(random: () => number) {
  // Chips sit in the same broken shoulder band as the grass, not in a second
  // radial distribution around the player.
  if (trailSamples.length && random() < .9) {
    const index = Math.floor(random() * (trailSamples.length - 1));
    const point = trailSamples[index], next = trailSamples[index + 1];
    const tx = next.x - point.x, tz = next.z - point.z, length = Math.hypot(tx, tz) || 1;
    const side = random() < .5 ? -1 : 1;
    const offset = 1.2 + random() * 1.7;
    return {x: point.x - tz / length * offset * side, z: point.z + tx / length * offset * side};
  }
  return routeBiasedCenter(random);
}

// Deliberate route-side clusters give the first camera frame a readable
// foreground-to-middle-ground rhythm. These are offsets from the authored
// paving, not a new route: the same distance/keepout checks below remain the
// final authority and can reject an anchor on a slope or near a landmark.
const authoredShoulderChips = [
  // Two low foreground groups sit just outside the entry line; the remaining
  // groups pull the eye toward the mid-ground without crowding the avatar.
  {x: -2.0, z: 22.0}, {x: 2.0, z: 22.0},
  {x: -1.4, z: 16.2}, {x: 4.8, z: 14.6},
  {x: -3.0, z: -7.5}, {x: 9.2, z: -8.8},
  {x: 7.1, z: 1.7}, {x: 13.2, z: 5.0},
];

/**
 * Deterministic, renderer-free portion of the grass build.  The worker uses
 * this to do the 42k placement/height/matrix/color calculations off the main
 * thread; the main thread still owns Three materials and InstancedMesh.
 */
export function generateGrassLayout(options: Pick<Options, 'seed'|'bladeCount'> = {}): GrassLayout {
  const seed = options.seed ?? 0x4a91e7c3;
  const random = rng(seed);
  const layoutRandom = rng(seed ^ 0x7f4a7c15);
  const leafRandom = rng(seed ^ 0x22baf103);
  const bladeCount = Math.min(48000, Math.max(8000, options.bladeCount ?? 42000));
  const matrices = new Float32Array(bladeCount * 16);
  const colors = new Float32Array(bladeCount * 3);
  const phases = new Float32Array(bladeCount);
  const bends = new Float32Array(bladeCount);
  const patches:Array<{x:number;z:number;radius:number}> = [];
  const dummy = new THREE.Object3D();
  const chipColor = new THREE.Color();
  let placed = 0;
  const clumpCount = 210;
  const bladesPerClump = Math.ceil(bladeCount / clumpCount);
  const spawnAnchors = [
    {x:-6.6,z:24.7}, {x:5.8,z:24.1}, {x:-4.8,z:21.4}, {x:6.9,z:21.2},
    {x:-7.2,z:27.0}, {x:7.4,z:26.4}, {x:-3.7,z:26.1}, {x:4.1,z:27.2},
  ];
  for (let clump = 0; clump < clumpCount && placed < bladeCount; clump += 1) {
    let center:{x:number;z:number}|undefined;
    if (clump < spawnAnchors.length) {
      const anchor = spawnAnchors[clump], edgeWeight = pathEdgeWeight(anchor.x, anchor.z);
      if (Math.hypot(anchor.x, anchor.z) <= 42.5 && !nearLandmark(anchor.x, anchor.z) && architectureWeight(anchor.x, anchor.z) > 0 && edgeWeight > 0) center = anchor;
    }
    for (let retry = 0; retry < 42 && !center; retry += 1) {
      const candidate = routeBiasedCenter(layoutRandom);
      const edgeWeight = pathEdgeWeight(candidate.x, candidate.z);
      const structureWeight = architectureWeight(candidate.x, candidate.z);
      if (Math.hypot(candidate.x, candidate.z) > 42.5 || nearLandmark(candidate.x, candidate.z) || structureWeight <= 0 || (structureWeight < 1 && layoutRandom() > structureWeight) || edgeWeight <= 0 || (edgeWeight < 1 && layoutRandom() > edgeWeight)) continue;
      center = candidate;
    }
    if (!center) continue;
    const {x:cx,z:cz}=center;
    const clumpRadius = 1.45 + random() * 1.55;
    patches.push({x:cx,z:cz,radius:clumpRadius});
    let accepted = 0;
    for (let tuft = 0; tuft < 90 && accepted < bladesPerClump && placed < bladeCount; tuft += 1) {
      const baseAngle = random() * Math.PI * 2;
      const baseRadius = (.16 + Math.pow(random(),.62) * .84) * clumpRadius * .92;
      const baseX = cx + Math.cos(baseAngle) * baseRadius, baseZ = cz + Math.sin(baseAngle) * baseRadius;
      const phase = random() * Math.PI * 2;
      const leaves = Math.min(8, bladesPerClump - accepted, 4 + Math.floor(random() * 5));
      const heightBand = random();
      const tuftTone = random();
      let leaf = 0, leafAttempts = 0;
      while (leaf < leaves && leafAttempts < leaves * 10 && placed < bladeCount) {
        leafAttempts += 1;
        const spreadAngle = random() * Math.PI * 2;
        const spread = .025 + Math.pow(random(), .7) * .16;
        const x = baseX + Math.cos(spreadAngle) * spread, z = baseZ + Math.sin(spreadAngle) * spread;
        const bladeEdge=pathEdgeWeight(x,z);
        const structureWeight = architectureWeight(x, z);
        if (Math.hypot(x, z) > 43 || nearLandmark(x, z) || inCanopySpring(x,z,.81) || structureWeight <= 0 || (structureWeight < 1 && random() > structureWeight) || bladeEdge<=0) continue;
        const height = bladeEdge < .42 ? .095 + random() * .105 : heightBand < .3 ? .12 + random() * .13 : heightBand < .78 ? .25 + random() * .18 : .44 + random() * .22;
        const scale = height * (.89 + random() * .22) * (.46 + bladeEdge*.54);
        const width = random() < .28 ? 1.6 + random() * .6 : 1.0 + random() * .45;
        dummy.position.set(x, ground(x, z), z);
        dummy.rotation.set((random() - .5) * .28, spreadAngle + (random() - .5) * .55, (random() - .5) * .42);
        dummy.scale.set(scale * width, scale, scale * (.78 + random() * .42));
        dummy.updateMatrix();
        matrices.set(dummy.matrix.elements, placed * 16);
        const edgeTone = bladeEdge < .42 ? .05 : 0;
        chipColor.setHSL(.228 + tuftTone * .081 + random() * .016, .34 + random() * .20, .34 + tuftTone * .16 + edgeTone);
        chipColor.toArray(colors, placed * 3);
        phases[placed] = phase;
        bends[placed] = leafRandom() < .2 ? -.25 - leafRandom() * .45 : .15 + leafRandom() * 1.15;
        placed += 1; accepted += 1; leaf += 1;
      }
    }
  }
  return {matrices, colors, phases, bends, placed, patches, randomState: random.state()};
}

function makeBladeGeometry(folded=true) {
  // A folded leaf catches light on two planes. Taper to a single point instead
  // of a chopped ribbon, and keep the basal third dark where leaves overlap.
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const cross: number[] = [];
  if(folded)for (let i = 0; i < 3; i += 1) {
    const t = i / 3, bend = t * t * .12;
    const width = .019 * (1 - t * .68);
    positions.push(bend-width,t,0, bend,t,width*.48, bend+width,t,0);
    const tone = .42 + t * .46;
    for(let side=0;side<3;side++)colors.push(tone*.94,tone,tone*.75);
    cross.push(-1,0,1);
  }
  if(folded){
   positions.push(.22,1,0);colors.push(.91,.88,.65);cross.push(0);
   for (let i = 0; i < 2; i += 1) {
    const a=i*3;
    indices.push(a,a+3,a+1,a+1,a+3,a+4,a+1,a+4,a+2,a+2,a+4,a+5);
   }
   indices.push(6,9,7,7,9,8);
  }else{
   // At a distance the fold is subpixel; keep the same root, curve and tip.
   for(const t of [0,.5]){
    const bend=t*t*.12,width=.019*(1-t*.68),tone=.42+t*.46;
    positions.push(bend-width,t,0,bend+width,t,0);
    for(let side=0;side<2;side++)colors.push(tone*.94,tone,tone*.75);
      cross.push(-1,1);
   }
   positions.push(.22,1,0);colors.push(.91,.88,.65);cross.push(0);
   indices.push(0,2,1,1,2,3,2,4,3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aBladeCross', new THREE.Float32BufferAttribute(cross, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeWindMaterial(uniforms: {uTime: {value: number}; uGrassViewport: {value: number}}, alpha = 1) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    color: '#e2e4cf',
    emissive: '#627364', emissiveIntensity: .02,
    roughness: .91,
    metalness: .01,
    side: THREE.DoubleSide,
    transparent: alpha < 1,
    opacity: alpha,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uGrassViewport = uniforms.uGrassViewport;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nattribute float aPhase;\nattribute float aBend;\nattribute float aBladeCross;\nuniform float uTime;\nuniform float uGrassViewport;\nvarying float vBladeCross;\n',
    ).replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float wind = sin(uTime * 1.15 + aPhase + instanceMatrix[3].x * .13 + instanceMatrix[3].z * .09);
      float flex = position.y * position.y;
      transformed.x += flex * (aBend * .38 + wind * .085);
      transformed.y -= flex * position.y * abs(aBend) * .18;
      transformed.z += flex * (sin(aPhase) * .13 + cos(uTime * .82 + aPhase * 1.7) * .06);
      vBladeCross = aBladeCross;
      if (uGrassViewport > 0.) {
        // A sliver can fall between both jitter positions. Give only
        // near-subpixel blades a little more screen coverage.
        float halfWidth = .019 * (1. - .68 * position.y);
        vec3 across = mat3(modelViewMatrix) * instanceMatrix[0].xyz;
        float distance = -(modelViewMatrix * instanceMatrix * vec4(transformed,1.)).z;
        float widthPixels = halfWidth * uGrassViewport * projectionMatrix[1][1] *
          length(across.xy) / max(.12,distance);
        transformed.x += aBladeCross * halfWidth * .42 * (1. - smoothstep(.65,1.9,widthPixels));
      }`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>', '#include <common>\nuniform float uGrassViewport;\nvarying float vBladeCross;\n',
    ).replace('#include <opaque_fragment>', `
      if (uGrassViewport > 0.) {
        float thin = smoothstep(.85,2.7,fwidth(vBladeCross));
        outgoingLight *= 1. - .32 * thin;
      }
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `field-dressing-coverage-${alpha}`;
  return material;
}

/** Build the spatial batches and wind bounds without a WebGL renderer. */
export function prepareGrass(options: Pick<Options, 'seed' | 'bladeCount'> = {}): PreparedGrass {
  const {matrices, colors, phases, bends, placed, patches, randomState} = generateGrassLayout(options);
  const geometry = makeBladeGeometry();
  const material = new THREE.MeshBasicMaterial();
  const blades = new THREE.InstancedMesh(geometry, material, 0);
  blades.count = placed;
  blades.instanceMatrix = new THREE.InstancedBufferAttribute(matrices, 16);
  blades.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
  geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  geometry.setAttribute('aBend', new THREE.InstancedBufferAttribute(bends, 1));

  // Keep the existing XZ partition and culling bounds. The folded blade
  // can move up to 1m in the shader, so its bounds include a 1.2m margin.
  const clusters = createInstanceClusters(blades, {cellSize: 14, maxInstances: 5000, boundsPadding: 1.2});
  const batches: GrassBatch[] = clusters.meshes.map(mesh => ({
    matrices: mesh.instanceMatrix.array as Float32Array,
    colors: mesh.instanceColor!.array as Float32Array,
    phases: mesh.geometry.getAttribute('aPhase').array as Float32Array,
    bends: mesh.geometry.getAttribute('aBend').array as Float32Array,
    min: mesh.boundingBox!.min.toArray(),
    max: mesh.boundingBox!.max.toArray(),
  }));
  clusters.dispose();
  blades.dispose();
  geometry.dispose();
  material.dispose();
  return {batches, patches, randomState};
}

export function buildFieldDressing(parent: THREE.Object3D, options: Options = {}, root = new THREE.Group()): FieldDressing {
  const seed = options.seed ?? 0x4a91e7c3;
  // Keep the authored layout independent from leaf/tuft detail calls. A
  // future shape tweak must not make the first camera frame go bare again.
  const debrisRandom = rng(seed ^ 0x2c1b3d49);
  const uniforms = {uTime: {value: 0}, uGrassViewport: {value: 0}};
  root.name = 'FieldDressing';
  const meshes: THREE.Object3D[] = [];
  const {batches, patches, randomState} = options.grass ?? prepareGrass(options);
  const random = rng(randomState);
  const dummy = new THREE.Object3D();
  const nearBlade = makeBladeGeometry();
  const lowBlade = makeBladeGeometry(false);
  function bladeForBatch(template: THREE.BufferGeometry) {
    const blade = new THREE.BufferGeometry();
    // Only the per-instance wind attributes vary between batches. The two
    // blade shapes and their shared attributes are immutable until disposal.
    blade.setIndex(template.getIndex());
    for (const [name, attribute] of Object.entries(template.attributes)) {
      blade.setAttribute(name, attribute);
    }
    return blade;
  }
  const windMaterial = makeWindMaterial(uniforms);
  const grassLods = batches.map((batch, index) => {
    const near = bladeForBatch(nearBlade), far = bladeForBatch(lowBlade);
    const phases = new THREE.InstancedBufferAttribute(batch.phases, 1);
    const bends = new THREE.InstancedBufferAttribute(batch.bends, 1);
    for (const geometry of [near, far]) {
      geometry.setAttribute('aPhase', phases);
      geometry.setAttribute('aBend', bends);
    }
    const mesh = new THREE.InstancedMesh(near, windMaterial, 0);
    mesh.name = `AlpineGrassCluster${index}`;
    mesh.count = batch.phases.length;
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(batch.matrices, 16);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(batch.colors, 3);
    mesh.boundingBox = new THREE.Box3(new THREE.Vector3(...batch.min), new THREE.Vector3(...batch.max));
    mesh.boundingSphere = mesh.boundingBox.getBoundingSphere(new THREE.Sphere());
    mesh.receiveShadow = true;
    // Draw opaque terrain and architecture before the individual blades.
    mesh.renderOrder = 100;
    root.add(mesh);
    meshes.push(mesh);
    return {mesh, near, far, distant: false};
  });
  nearBlade.dispose();
  lowBlade.dispose();

  const seedheadCount = Math.min(90, Math.max(24, options.seedheadCount ?? 66));
  const stemGeometry = new THREE.CylinderGeometry(.012, .018, .52, 5);
  // Seed grass stays static so its head never appears to detach from a moving
  // stem; the fine blades provide the continuous wind motion.
  const stemMaterial = new THREE.MeshStandardMaterial({color: '#7b8065', roughness: .9, metalness: .01});
  const seedheads = new THREE.InstancedMesh(stemGeometry, stemMaterial, seedheadCount);
  const headGeometry = new THREE.SphereGeometry(.045, 6, 4);
  const headMaterial = new THREE.MeshStandardMaterial({color: '#9b9a78', roughness: .86, metalness: .02});
  const heads = new THREE.InstancedMesh(headGeometry, headMaterial, seedheadCount);
  let seeds = 0;
  let attempts = 0;
  while (seeds < seedheadCount && attempts < seedheadCount * 12) {
    attempts += 1;
    const center = routeEdgeCenter(debrisRandom);
    const x = center.x, z = center.z;
    const edgeWeight=pathEdgeWeight(x,z);
    const structureWeight = architectureWeight(x, z);
    if (Math.hypot(x, z) > 41 || nearLandmark(x, z) || structureWeight <= 0 || (structureWeight < 1 && debrisRandom() > structureWeight) || edgeWeight<=0 || (edgeWeight<1 && debrisRandom()>edgeWeight) || Math.abs(x) < 4 && z > -1) continue;
    const y = ground(x, z);
    dummy.position.set(x, y + .25, z);
    dummy.rotation.set((random() - .5) * .08, random() * Math.PI * 2, (random() - .5) * .08);
    dummy.scale.setScalar((.7 + random() * .7) * (.52 + edgeWeight*.48));
    dummy.updateMatrix();
    seedheads.setMatrixAt(seeds, dummy.matrix);
    dummy.position.y += .27 * dummy.scale.y;
    dummy.updateMatrix();
    heads.setMatrixAt(seeds, dummy.matrix);
    seeds += 1;
  }
  seedheads.count = seeds;
  heads.count = seeds;
  seedheads.receiveShadow = true;
  heads.receiveShadow = true;
  seedheads.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  seedheads.computeBoundingSphere();heads.computeBoundingSphere();
  root.add(seedheads, heads);
  meshes.push(seedheads, heads);

  // Low pebble clusters catch the warm edge light and break up the broad terrain
  // without introducing another large landmark or a voxel-like silhouette.
  const pebbleGeometry = new THREE.IcosahedronGeometry(.085, 1);
  const chipPositions=pebbleGeometry.getAttribute('position');
  for(let i=0;i<chipPositions.count;i++){
    const x=chipPositions.getX(i),y=chipPositions.getY(i),z=chipPositions.getZ(i);
    const fracture=1+.16*Math.sin(x*87+z*42)*Math.cos(y*71);
    chipPositions.setXYZ(i,x*fracture,y*(.72+.2*Math.sin(z*58)),z*fracture);
  }
  pebbleGeometry.computeVertexNormals();
  const pebbleMaterial = new THREE.MeshStandardMaterial({color: '#919784', roughness: 1, metalness: 0,envMapIntensity:.3});
  const pebbles = new THREE.InstancedMesh(pebbleGeometry, pebbleMaterial, 420);
  const chipColor=new THREE.Color();
  const sample=options.surfaceHeight??terrainHeight;
  const up=new THREE.Vector3(0,1,0), normal=new THREE.Vector3(), tilt=new THREE.Quaternion();
  let pebbleIndex = 0;
  let authoredAnchorIndex = 0, authoredAnchorPlaced = 0, authoredAnchorAttempts = 0;
  const chipsPerAnchor = 8, maxAttemptsPerAnchor = 20;
  attempts = 0;
  while (pebbleIndex < 420 && attempts < 420 * 15) {
    attempts += 1;
    let anchor = authoredShoulderChips[authoredAnchorIndex];
    if (anchor && (authoredAnchorPlaced >= chipsPerAnchor || authoredAnchorAttempts >= maxAttemptsPerAnchor)) {
      // A bad slope/keepout must not stall the complete scatter pass. Move on
      // and let this iteration fall back to the original route distribution.
      authoredAnchorIndex += 1;
      authoredAnchorPlaced = 0;
      authoredAnchorAttempts = 0;
      anchor = authoredShoulderChips[authoredAnchorIndex];
    }
    if (anchor) authoredAnchorAttempts += 1;
    const source = anchor ?? routeEdgeCenter(debrisRandom);
    // Keep authored groups loose: a handful of chips around a shoulder reads
    // as eroded ground, while a row of equally spaced stones reads as debug
    // geometry. The small jitter also preserves a stable, deterministic look.
    const x = source.x + (anchor ? (debrisRandom() - .5) * 1.15 : 0);
    const z = source.z + (anchor ? (debrisRandom() - .5) * 1.15 : 0);
    const edgeDistance=pathDistance(x,z);
    const structureWeight = architectureWeight(x, z);
    // Chips live beside the walkable core, not in a second regimented line
    // down its centre or across the whole field.
    if (nearLandmark(x, z) || structureWeight <= 0 || (structureWeight < 1 && debrisRandom() > structureWeight) || edgeDistance < .72 || edgeDistance > 2.6 || Math.hypot(x, z) > 42) continue;
    // Set the broad face against the bank, with the lower half in the soil.
    const y=sample(x,z);
    normal.set(y-sample(x+.1,z),.1,y-sample(x,z+.1)).normalize();
    dummy.position.set(x,y-.004,z);
    dummy.rotation.set((random()-.5)*.42, random()*Math.PI*2, (random()-.5)*.42, 'YXZ');
    dummy.quaternion.premultiply(tilt.setFromUnitVectors(up,normal));
    const size = pebbleIndex % 5 === 0 ? .72 + random() * 1.1 : .2 + random() * .62;
    dummy.scale.set(size * (.8 + random() * .9), size * (.25 + random() * .45), size*(.5+random()*.7));
    dummy.updateMatrix();
    pebbles.setMatrixAt(pebbleIndex, dummy.matrix);
    chipColor.setHSL(.1+random()*.09,.045+random()*.08,.29+random()*.3);
    pebbles.setColorAt(pebbleIndex++,chipColor);
    if (anchor) authoredAnchorPlaced += 1;
  }
  pebbles.count = pebbleIndex;
  pebbles.instanceMatrix.needsUpdate = true;
  if(pebbles.instanceColor)pebbles.instanceColor.needsUpdate=true;
  pebbles.computeBoundingSphere();
  root.add(pebbles);
  meshes.push(pebbles);
  if (root.parent !== parent) parent.add(root);

  return {
    patches,
    update(time,cameraPosition,temporalViewportHeight=0) {
      uniforms.uTime.value = time;
      uniforms.uGrassViewport.value = temporalViewportHeight;
      if(cameraPosition)for(const lod of grassLods){
        const distance=lod.mesh.boundingBox!.distanceToPoint(cameraPosition);
        // Hysteresis prevents flicker at the threshold. Instance positions,
        // colours and wind phases stay identical when switching geometry.
        if(lod.distant?distance<15:distance>19){
          lod.distant=!lod.distant;
          lod.mesh.geometry=lod.distant?lod.far:lod.near;
        }
      }
    },
    dispose() {
      parent.remove(root);
      const geometries = new Set<THREE.BufferGeometry>();
      for(const lod of grassLods){geometries.add(lod.near);geometries.add(lod.far);}
      const materials = new Set<THREE.Material>();
      root.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        if (node instanceof THREE.InstancedMesh) node.dispose();
        geometries.add(node.geometry);
        for (const material of (Array.isArray(node.material) ? node.material : [node.material])) materials.add(material);
      });
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
      void meshes;
    },
  };
}
