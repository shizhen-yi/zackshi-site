import * as THREE from 'three';
import {inCanopySpring, PLACES, terrainHeight} from './terrain';
import {TRAIL_ROUTES, trailCurve} from './stone-trails';
import {ARCH_PLACEMENTS, architecturalFootPositions} from './architectural-layout';

export type Understory = {root: THREE.Group; dispose(): void};
type Placement = {x: number; z: number; scale: number; yaw: number; tone: number};
type MeshData = {positions: number[]; colors: number[]; indices: number[]};

const UP = new THREE.Vector3(0, 1, 0);
const ARCH_FEET = ARCH_PLACEMENTS.flatMap(architecturalFootPositions);
const TRAIL_SAMPLES = TRAIL_ROUTES.map(route => trailCurve(route).getSpacedPoints(120));

function rng(seed: number) {
  let state = seed >>> 0;
  return () => ((state = Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
}

function addVertex(data: MeshData, point: THREE.Vector3, color: THREE.Color) {
  data.positions.push(point.x, point.y, point.z); data.colors.push(color.r, color.g, color.b);
  return data.positions.length / 3 - 1;
}

function addTriangle(data: MeshData, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color) {
  data.indices.push(addVertex(data, a, color), addVertex(data, b, color), addVertex(data, c, color));
}

function addRosetteLeaf(data: MeshData, angle: number, length: number, width: number, shade: number) {
  const radial = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
  const side = new THREE.Vector3(-radial.z, 0, radial.x);
  const pigment = new THREE.Color('#3c694b').lerp(new THREE.Color('#95ac62'), shade);
  const point = new THREE.Vector3(), tone = new THREE.Color();
  const bend = Math.sin(angle*1.46), roll = Math.cos(angle*1.72);
  const rows = 12, columns = 4, stride = columns+1;
  const start = data.positions.length/3;
  for (let row = 0; row <= rows; row++) {
    const t = row/rows, arch = Math.sin(Math.PI*t);
    const halfWidth = width*Math.max(.008,arch**(.78+.15*bend))*(1.16-.36*t);
    for (let column = 0; column <= columns; column++) {
      const u = column/columns*2-1;
      const edge = u*halfWidth*(1+.10*Math.sin(t*16+u*1.4+angle));
      const curl = halfWidth*(.38*u*u+.30*roll*u)*Math.sin(t*Math.PI*.89);
      point.copy(radial).multiplyScalar(length*(.85*t+.10*t*t))
        .addScaledVector(side,edge+length*.12*bend*t*t);
      point.y = length*(.43*Math.sin(t*Math.PI*.88)+.12*t)-curl;
      tone.copy(pigment).multiplyScalar(.61+.38*t+.14*arch*(1-Math.abs(u))+.10*u*bend);
      addVertex(data,point,tone);
      if (row === 0 || column === 0) continue;
      const a = start+(row-1)*stride+column-1, b = a+stride;
      data.indices.push(a,b,a+1,a+1,b,b+1);
    }
  }
}

function addStemSegment(data: MeshData, a: THREE.Vector3, b: THREE.Vector3, width: number, color: THREE.Color) {
  const tangent = b.clone().sub(a).normalize(), side = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize().multiplyScalar(width);
  addTriangle(data, a.clone().add(side), b.clone().add(side), a.clone().sub(side), color);
  addTriangle(data, a.clone().sub(side), b.clone().add(side), b.clone().sub(side), color);
}

function addLanceolate(data: MeshData, base: THREE.Vector3, direction: THREE.Vector3, length: number, width: number, color: THREE.Color) {
  const dir = direction.clone().normalize(), side = new THREE.Vector3(-dir.z, .16, dir.x).normalize().multiplyScalar(width);
  const mid = base.clone().add(dir.clone().multiplyScalar(length * .52)), tip = base.clone().add(dir.clone().multiplyScalar(length));
  addTriangle(data, base, mid.clone().add(side), tip, color); addTriangle(data, base, tip, mid.clone().sub(side), color);
}

function addFernFrond(data: MeshData, angle: number, length: number, shade: number, phase: number) {
  const radial = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)), lateral = new THREE.Vector3(-radial.z, 0, radial.x), up = new THREE.Vector3(0, 1, 0);
  const stemColor = new THREE.Color('#728466').lerp(new THREE.Color('#a0aa86'), shade), leafColor = stemColor.clone().multiplyScalar(.93);
  const points: THREE.Vector3[] = [], segments = 8;
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    points.push(radial.clone().multiplyScalar(.09 + length * (.48 * t + .12 * t * t)).add(up.clone().multiplyScalar(length * .78 * Math.sin(t * Math.PI * .68))).add(lateral.clone().multiplyScalar(Math.sin(phase + t * 2.2) * .07 * t)));
    if (i > 0) addStemSegment(data, points[i - 1], points[i], .007 * (1 - t * .6), stemColor);
  }
  for (let i = 1; i <= 12; i += 1) {
    const t = .15 + (i - 1) * .072, index = Math.min(segments - 1, Math.floor(t * segments)), local = t * segments - index;
    const base = points[index].clone().lerp(points[index + 1], local), tangent = points[index + 1].clone().sub(points[index]).normalize();
    const outward = radial.clone().multiplyScalar(.18).add(lateral.clone().multiplyScalar(.9)), leafLength = length * (.23 - i * .015);
    addLanceolate(data, base, outward.clone().add(tangent.clone().multiplyScalar(.35)), leafLength, .025 * (1 - t * .5), leafColor);
    addLanceolate(data, base, outward.clone().multiplyScalar(-1).add(tangent.clone().multiplyScalar(.35)), leafLength, .025 * (1 - t * .5), leafColor);
  }
}

function makeRosetteGeometry() {
  const data: MeshData = {positions: [], colors: [], indices: []};
  for (let i = 0; i < 10; i += 1) addRosetteLeaf(data, i * 2.39996, .42 + (i % 4) * .065, .075, .2 + (i % 4) * .18);
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(data.colors, 3)); geometry.setIndex(data.indices); geometry.computeVertexNormals(); return geometry;
}

function makeFernGeometry() {
  const data: MeshData = {positions: [], colors: [], indices: []};
  for (let i = 0; i < 4; i += 1) addFernFrond(data, i / 4 * Math.PI * 2 + .18, .88 + (i % 2) * .1, .18 + i * .14, i * 1.7);
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(data.colors, 3)); geometry.setIndex(data.indices); geometry.computeVertexNormals(); return geometry;
}

function pathDistance(x: number, z: number) {
  let nearest = Infinity;
  for (const route of TRAIL_SAMPLES) for (const point of route) nearest = Math.min(nearest, Math.hypot(x - point.x, z - point.z));
  return nearest;
}

function nearKeepout(x: number, z: number) {
  if (inCanopySpring(x,z) || PLACES.some(place => Math.hypot(x - place.x, z - place.z) < place.radius + 1.25)) return true;
  return ARCH_FEET.some(foot => Math.hypot(x - foot.x, z - foot.z) < 2.15);
}

function candidateFromTrail(random: () => number) {
  const route = TRAIL_SAMPLES[Math.floor(random() * TRAIL_SAMPLES.length)], index = Math.min(route.length - 2, Math.floor(random() * (route.length - 1)));
  const point = route[index], next = route[index + 1], tangent = next.clone().sub(point).normalize(), side = random() < .5 ? -1 : 1;
  const offset = 2.25 + random() * 2.15, along = (random() - .5) * 2.4;
  return {x: point.x + tangent.x * along - tangent.z * offset * side, z: point.z + tangent.z * along + tangent.x * offset * side};
}

function buildPlacements(count: number, seed: number, anchors: Array<{x: number; z: number}>, radius: number) {
  const random = rng(seed), placements: Placement[] = []; let attempts = 0, anchorIndex = 0;
  while (placements.length < count && attempts < count * 100) {
    attempts += 1; const center = anchorIndex < anchors.length ? anchors[anchorIndex++] : candidateFromTrail(random);
    if (Math.hypot(center.x, center.z) > 41.5 || nearKeepout(center.x, center.z) || pathDistance(center.x, center.z) < 1.7 + radius || placements.some(plant => Math.hypot(center.x - plant.x, center.z - plant.z) < 1.05)) continue;
    placements.push({x: center.x, z: center.z, scale: .82 + random() * .34, yaw: random() * Math.PI * 2, tone: random()});
  }
  return placements;
}

function normalAt(x: number, z: number) {
  const e = .16;
  return new THREE.Vector3(terrainHeight(x - e, z) - terrainHeight(x + e, z), e * 2, terrainHeight(x, z - e) - terrainHeight(x, z + e)).normalize();
}

function instancePlants(parent: THREE.Group, name: string, geometry: THREE.BufferGeometry, placements: Placement[], palette: THREE.Color[]) {
  const material = new THREE.MeshStandardMaterial({vertexColors: true, roughness: .91, metalness: .01, side: THREE.DoubleSide});
  const mesh = new THREE.InstancedMesh(geometry, material, placements.length); mesh.name = name; const dummy = new THREE.Object3D();
  for (let i = 0; i < placements.length; i += 1) {
    const placement = placements[i]; dummy.position.set(placement.x, terrainHeight(placement.x, placement.z) + .012, placement.z);
    dummy.quaternion.setFromUnitVectors(UP, normalAt(placement.x, placement.z)); dummy.rotateY(placement.yaw); dummy.scale.setScalar(placement.scale); dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix); mesh.setColorAt(i, palette[Math.min(palette.length - 1, Math.floor(placement.tone * palette.length))]);
  }
  mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
}

/** Low, opaque rosette and fern understory for trail margins; two draws only. */
export function buildUnderstory(parent: THREE.Object3D): Understory {
  const root = new THREE.Group(); root.name = 'Understory'; parent.add(root);
  const anchors = [
    // A few authored shoulders establish near/mid-ground scale from the
    // actual spawn sightline. They sit beside, rather than on, the paving;
    // buildPlacements still applies the shared route and landmark keepouts.
    {x: -3.3, z: 22.5}, {x: -2.65, z: 21.35}, {x: -1.4, z: 16.2}, {x: 4.8, z: 14.6},
    {x: -3.0, z: -7.5}, {x: 2.7, z: 20.8}, {x: 9.2, z: -8.8},
    {x: -4.8, z: 25.2}, {x: 5.2, z: 24.6}, {x: -5.5, z: 21.8}, {x: 6.0, z: 21.4},
    {x: -4.6, z: 17.4}, {x: 6.2, z: 16.6}, {x: -3.9, z: 13.2}, {x: 7.1, z: 12.7},
  ];
  const rosettes = buildPlacements(23, 0x6a31f29, anchors.slice(0, 5), .93), ferns = buildPlacements(22, 0x92be4d1, anchors.slice(5), .84);
  // Geometry already contains leaf albedo; instance tint is a restrained
  // variation, not a second dark albedo multiplied into near-black foliage.
  const rosettePalette = ['#d1dcce', '#e3e5cf', '#c6d3c6', '#dde0d2'].map(color => new THREE.Color(color));
  const fernPalette = ['#c8d7cd', '#d9dfca', '#ccd5c7', '#d9e1d5'].map(color => new THREE.Color(color));
  const meshes = [instancePlants(root, 'Understory_RosetteBroadleaf', makeRosetteGeometry(), rosettes, rosettePalette), instancePlants(root, 'Understory_FernFronds', makeFernGeometry(), ferns, fernPalette)];
  return {root, dispose() {for (const mesh of meshes) {mesh.dispose(); mesh.geometry.dispose(); const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]; materials.forEach(material => material.dispose());} parent.remove(root);}};
}
