import * as THREE from 'three';
import {SOLIDS, footprintClearance, BEACON_FOOTPRINTS, PLACES, terrainHeight} from './terrain';
import {TRAIL_ROUTES, trailCurve} from './stone-trails';
import {createTrailNeighborhood} from './trail-neighborhood';

export type ForecourtCollider = {x: number; z: number; r: number; height: number};
export type LandmarkForecourtOptions = {
  stoneMap?: THREE.Texture;
  normalMap?: THREE.Texture;
};
export type LandmarkForecourts = {
  root: THREE.Group;
  colliders: ForecourtCollider[];
  metadata: ForecourtMetadata[];
  dispose(): void;
};
export type ForecourtMetadata = {
  id: Station;
  entryGapAngle: number;
  routeKeepout: number;
  landingKeepout: number;
  baseKeepout: number;
  outerRadius: number;
  triangles: number;
};

type Station = 'painbomber' | 'zhiji' | 'virtualpad';
type Builder = {positions: number[]; colors: number[]; uvs: number[]; triangles: number};
type XZ = {x: number; z: number};

// Supporting ruins share the arch's warm, weathered stone language.  The
// green is deliberately a dark patina rather than a bright painted accent;
// it should read as an embedded trace in the stone once lit by the world.
const LIMESTONE = new THREE.Color('#c7b99f');
const SHADED_STONE = new THREE.Color('#8d8472');
const PALE_STONE = new THREE.Color('#d0c2a8');
const PATINA = new THREE.Color('#4b8779');
const PLACE_BY_ID = new Map(PLACES.map(place => [place.id, place]));
const footprints = new Map(SOLIDS.map(solid=>[solid.id,solid]));
const routeSamples = TRAIL_ROUTES.flatMap(route => trailCurve(route).getSpacedPoints(150));
const routeNeighborhood = createTrailNeighborhood(routeSamples, 4);

function ground(point: XZ, offset = .028) { return terrainHeight(point.x, point.z) + offset; }

function arrivalGap(id: Station) {
  const route = id === 'painbomber' ? TRAIL_ROUTES[0] : id === 'zhiji' ? TRAIL_ROUTES[1] : TRAIL_ROUTES[2];
  const end = route[route.length - 1], previous = route[route.length - 2];
  return Math.atan2(previous[1] - end[1], previous[0] - end[0]);
}

function distanceToLandingSquared(id: Station, point: XZ) {
  const place = PLACE_BY_ID.get(id)!;
  const dx = point.x - place.x;
  const dz = point.z - (place.z + 6.5);
  return dx * dx + dz * dz;
}

function stationKeepout(id: Station) {
  return id === 'virtualpad' ? BEACON_FOOTPRINTS.virtualpad.depth + .52 : BEACON_FOOTPRINTS[id].r + .30;
}

function safePoint(id: Station, point: XZ) {
  if (footprintClearance(point.x, point.z, footprints.get(id)!) < .16) return false;
  const routeDistanceSquared = routeNeighborhood.nearestSquared(point.x, point.z);
  if (routeDistanceSquared < 1.68 * 1.68) return false;
  return distanceToLandingSquared(id, point) >= 1.42 * 1.42;
}

function pushVertex(builder: Builder, point: THREE.Vector3, color: THREE.Color, axis: number) {
  builder.positions.push(point.x, point.y, point.z);
  builder.colors.push(color.r, color.g, color.b);
  // Vertical faces need a vertical texture coordinate. Reusing the paving's
  // XZ projection collapsed wall triangles to a line and stretched the stone.
  builder.uvs.push((axis === 0 ? point.z : point.x) * .18, (axis === 1 ? point.z : point.y) * .18);
}

function addTriangle(builder: Builder, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color, outward?: THREE.Vector3) {
  const points = [a, b, c];
  if (!points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z))) return;
  // Ground sectors keep the established XZ mapping and upward winding. Walls
  // supply their outward normal so slope cannot turn a side face inside out.
  const normal = b.clone().sub(a).cross(c.clone().sub(a));
  const axes = [Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)];
  const axis = outward ? axes.indexOf(Math.max(...axes)) : 1;
  const flip = outward ? normal.dot(outward) < 0 : normal.y < 0;
  if (flip) { pushVertex(builder, a, color, axis); pushVertex(builder, c, color, axis); pushVertex(builder, b, color, axis); }
  else { pushVertex(builder, a, color, axis); pushVertex(builder, b, color, axis); pushVertex(builder, c, color, axis); }
  builder.triangles += 1;
}

function addSafeGroundTriangle(builder: Builder, id: Station, a: XZ, b: XZ, c: XZ, color: THREE.Color, offset = .028) {
  if (!safePoint(id, a) || !safePoint(id, b) || !safePoint(id, c)) return;
  addTriangle(builder,
    new THREE.Vector3(a.x, ground(a, offset), a.z),
    new THREE.Vector3(b.x, ground(b, offset), b.z),
    new THREE.Vector3(c.x, ground(c, offset), c.z), color);
}

function addGroundQuad(builder: Builder, id: Station, points: [XZ, XZ, XZ, XZ], color: THREE.Color, offset = .028) {
  // Terrain relief changes noticeably over a metre outside the flattened
  // landmark pads. Bilinear subdivision keeps the paving seated on the same
  // sampled field instead of letting a broad page or ring chord bridge it.
  const lerp = (a: XZ, b: XZ, t: number): XZ => ({x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t});
  const at = (u: number, v: number) => lerp(lerp(points[0], points[1], u), lerp(points[3], points[2], u), v);
  for (let y = 0; y < 3; y += 1) for (let x = 0; x < 3; x += 1) {
    const p00 = at(x / 3, y / 3), p10 = at((x + 1) / 3, y / 3), p11 = at((x + 1) / 3, (y + 1) / 3), p01 = at(x / 3, (y + 1) / 3);
    addSafeGroundTriangle(builder, id, p00, p10, p11, color, offset);
    addSafeGroundTriangle(builder, id, p00, p11, p01, color, offset);
  }
}

function localPoint(cx: number, cz: number, x: number, z: number, angle = 0): XZ {
  return {x: cx + x * Math.cos(angle) - z * Math.sin(angle), z: cz + x * Math.sin(angle) + z * Math.cos(angle)};
}

function addRing(builder: Builder, id: Station, inner: number, outer: number, start: number, end: number, steps: number, colors: THREE.Color[], offset = .028) {
  for (let radial = 0; radial < 3; radial += 1) {
    const r0 = inner + (outer - inner) * radial / 3, r1 = inner + (outer - inner) * (radial + 1) / 3;
    for (let i = 0; i < steps; i += 1) {
      const a0 = start + (end - start) * i / steps, a1 = start + (end - start) * (i + 1) / steps;
      const place = PLACE_BY_ID.get(id)!;
      const p0 = {x: place.x + Math.cos(a0) * r0, z: place.z + Math.sin(a0) * r0};
      const p1 = {x: place.x + Math.cos(a1) * r0, z: place.z + Math.sin(a1) * r0};
      const p2 = {x: place.x + Math.cos(a1) * r1, z: place.z + Math.sin(a1) * r1};
      const p3 = {x: place.x + Math.cos(a0) * r1, z: place.z + Math.sin(a0) * r1};
      addGroundQuad(builder, id, [p0, p1, p2, p3], colors[(i + radial) % colors.length], offset);
    }
  }
}

function addWall(builder: Builder, colliders: ForecourtCollider[], id: Station, center: XZ, length: number, depth: number, height: number, angle: number, color: THREE.Color) {
  const corners = [localPoint(center.x, center.z, -length / 2, -depth / 2, angle), localPoint(center.x, center.z, length / 2, -depth / 2, angle), localPoint(center.x, center.z, length / 2, depth / 2, angle), localPoint(center.x, center.z, -length / 2, depth / 2, angle)];
  if (!corners.every(point => safePoint(id, point))) return;
  const halfWidth = length / 2, halfDepth = depth / 2;
  const corner = Math.min(.085, depth * .22), bevel = Math.min(.055, depth * .15, height * .12);
  const outline = [
    [-halfWidth + corner, -halfDepth], [halfWidth - corner, -halfDepth],
    [halfWidth, -halfDepth + corner], [halfWidth, halfDepth - corner],
    [halfWidth - corner, halfDepth], [-halfWidth + corner, halfDepth],
    [-halfWidth, halfDepth - corner], [-halfWidth, -halfDepth + corner],
  ];
  const outer = outline.map(([x, z]) => localPoint(center.x, center.z, x, z, angle));
  const inner = outline.map(([x, z]) => localPoint(center.x, center.z, x * (1 - bevel / halfWidth), z * (1 - bevel / halfDepth), angle));
  const topY = ground(center) + height;
  // Buried feet follow the terrain; the dressed cap stays level. All bevels
  // remain inside the old footprint and the existing collider's top plane.
  const bottom = outer.map(point => new THREE.Vector3(point.x, terrainHeight(point.x, point.z) - .035, point.z));
  const shoulder = outer.map(point => new THREE.Vector3(point.x, topY - bevel, point.z));
  const cap = inner.map(point => new THREE.Vector3(point.x, topY, point.z));
  const capCenter = new THREE.Vector3(center.x, topY, center.z);
  const edgeColor = color.clone().lerp(PALE_STONE, .2);
  for (let i = 0; i < outer.length; i += 1) {
    const next = (i + 1) % outer.length;
    const outward = new THREE.Vector3((outer[i].x + outer[next].x) / 2 - center.x, 0, (outer[i].z + outer[next].z) / 2 - center.z).normalize();
    addTriangle(builder, bottom[i], shoulder[next], bottom[next], color, outward);
    addTriangle(builder, bottom[i], shoulder[i], shoulder[next], color, outward);
    const rimNormal = outward.clone(); rimNormal.y = 1;
    addTriangle(builder, shoulder[i], cap[i], cap[next], edgeColor, rimNormal);
    addTriangle(builder, shoulder[i], cap[next], shoulder[next], edgeColor, rimNormal);
    addTriangle(builder, capCenter, cap[i], cap[next], color);
  }
  colliders.push({x: center.x, z: center.z, r: Math.hypot(length, depth) * .5 + .08, height: ground(center) + height});
}

function addPage(builder: Builder, id: Station, center: XZ, width: number, depth: number, angle: number, color: THREE.Color) {
  const points: [XZ, XZ, XZ, XZ] = [
    localPoint(center.x, center.z, -width / 2, -depth / 2, angle),
    localPoint(center.x, center.z, width / 2, -depth / 2, angle),
    localPoint(center.x, center.z, width / 2, depth / 2, angle),
    localPoint(center.x, center.z, -width / 2, depth / 2, angle),
  ];
  addGroundQuad(builder, id, points, color);
  // A narrow, grounded perimeter makes the page read as a solid architectural
  // slab while keeping the paving itself within the terrain tolerance.
  const edge = .055;
  for (let i = 0; i < 4; i += 1) {
    const a = points[i], b = points[(i + 1) % 4];
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len * edge, nz = dx / len * edge;
    addGroundQuad(builder, id, [
      {x: a.x + nx, z: a.z + nz}, {x: b.x + nx, z: b.z + nz},
      {x: b.x - nx, z: b.z - nz}, {x: a.x - nx, z: a.z - nz},
    ], PALE_STONE, .034);
  }
}

function buildStation(id: Station, builder: Builder, colliders: ForecourtCollider[]) {
  const place = PLACE_BY_ID.get(id)!;
  const gap = arrivalGap(id), gapHalf = id === 'virtualpad' ? .46 : .38;
  // The entrance is a true negative-space wedge aligned with the final route
  // tangent, not a decorative cut pasted over the existing path.
  const sectors = [[gap + gapHalf, gap + Math.PI * 2 - gapHalf]] as const;
  if (id === 'painbomber') {
    addRing(builder, id, 5.86, 7.70, sectors[0][0], sectors[0][1], 48, [LIMESTONE, LIMESTONE.clone().multiplyScalar(.94), LIMESTONE.clone().multiplyScalar(1.04)]);
    addRing(builder, id, 6.66, 6.70, sectors[0][0], sectors[0][1], 32, [PATINA], .034);
    for (let i = 0; i < 10; i += 1) {
      const angle = sectors[0][0] + (sectors[0][1] - sectors[0][0]) * (i + .5) / 10;
      const a = {x: place.x + Math.cos(angle) * 5.95, z: place.z + Math.sin(angle) * 5.95};
      const b = {x: place.x + Math.cos(angle) * 7.52, z: place.z + Math.sin(angle) * 7.52};
      const tx = -Math.sin(angle)*.028, tz = Math.cos(angle)*.028;
      addGroundQuad(builder,id,[{x:a.x-tx,z:a.z-tz},{x:a.x+tx,z:a.z+tz},
        {x:b.x+tx,z:b.z+tz},{x:b.x-tx,z:b.z-tz}],i%3===0?PATINA:PALE_STONE,.034);
    }
    const back = gap + Math.PI;
    addWall(builder, colliders, id, {x: place.x + Math.cos(back) * 6.90, z: place.z + Math.sin(back) * 6.90}, 2.5, .42, .56, back + Math.PI / 2, SHADED_STONE);
    addWall(builder, colliders, id, {x: place.x + Math.cos(back + .72) * 7.15, z: place.z + Math.sin(back + .72) * 7.15}, 1.55, .34, .46, back + .72 + Math.PI / 2, LIMESTONE);
  } else if (id === 'zhiji') {
    const side = gap + Math.PI * .5;
    const pages = [
      [side, 5.66, 1.02, 2.25, .92, -.10],
      [side + .18, 6.14, -.82, 2.55, 1.00, .07],
      [side - .12, 5.78, .68, 2.08, 1.02, -.16],
      [side + .26, 6.04, -.92, 1.62, .76, .12],
    ] as const;
    for (const [angle, radius, lateral, width, depth, yaw] of pages) {
      const center = {x: place.x + Math.cos(angle) * radius + Math.cos(angle + Math.PI / 2) * lateral, z: place.z + Math.sin(angle) * radius + Math.sin(angle + Math.PI / 2) * lateral};
      addPage(builder, id, center, width, depth, angle + yaw, [LIMESTONE, PALE_STONE, SHADED_STONE][Math.round(radius) % 3]);
    }
    const back = gap + Math.PI;
    addWall(builder, colliders, id, {x: place.x + Math.cos(back) * 6.2, z: place.z + Math.sin(back) * 6.2}, 3.35, .38, .62, back + Math.PI / 2, SHADED_STONE);
    addWall(builder, colliders, id, {x: place.x + Math.cos(back + .78) * 6.45, z: place.z + Math.sin(back + .78) * 6.45}, 1.72, .34, .45, back + .78 + Math.PI / 2, LIMESTONE);
  } else {
    // Two narrow aprons flank the console's reader side, perpendicular to
    // its long axis. Leave the centre open for the original approach trail.
    const yaw=BEACON_FOOTPRINTS.virtualpad.yaw;
    for (const side of [-1,1]) {
      const center=localPoint(place.x,place.z,side*4.08,-4.72,-yaw);
      addPage(builder,id,center,2.10,.83,-yaw,side<0?LIMESTONE:PALE_STONE);
      const rail=localPoint(place.x,place.z,side*4.48,4.62,-yaw);
      addWall(builder,colliders,id,rail,1.42,.30,.40,-yaw,SHADED_STONE);
    }
  }
}

function makeMesh(builder: Builder, map?: THREE.Texture, normalMap?: THREE.Texture) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(builder.positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(builder.colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(builder.uvs, 2));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    color: '#ffffff', vertexColors: true,
    normalScale: new THREE.Vector2(.34, .34), roughness: .86, metalness: .12, envMapIntensity: .42,
  });
  if (map) material.map = map;
  if (normalMap) material.normalMap = normalMap;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

export function buildLandmarkForecourts(parent: THREE.Object3D, options: LandmarkForecourtOptions = {}): LandmarkForecourts {
  const root = new THREE.Group(); root.name = 'LandmarkForecourts'; parent.add(root);
  const sourceMap = options.stoneMap ?? parent.userData.stoneMap as THREE.Texture | undefined;
  const sourceNormal = options.normalMap ?? parent.userData.stoneNormal as THREE.Texture | undefined;
  // Terrain textures are intentionally tiled very densely for the distant
  // ground. Forecourts use their own .42 repeat, matching the architectural
  // stone modules, while retaining the same source assets and cache.
  const map = sourceMap?.clone();
  const normalMap = sourceNormal?.clone();
  if (map) map.repeat.set(.42, .42);
  if (normalMap) normalMap.repeat.set(.42, .42);
  const textureRegistry = parent.userData.extraTextures as THREE.Texture[] | undefined;
  const registeredTextures = [map, normalMap].filter((texture): texture is THREE.Texture => Boolean(texture));
  registeredTextures.forEach(texture => textureRegistry?.push(texture));
  const colliders: ForecourtCollider[] = [], meshes: THREE.Mesh[] = [], metadata: ForecourtMetadata[] = [];
  for (const id of ['painbomber', 'zhiji', 'virtualpad'] as const) {
    const builder: Builder = {positions: [], colors: [], uvs: [], triangles: 0};
    buildStation(id, builder, colliders);
    if (builder.positions.length) { const mesh = makeMesh(builder, map, normalMap); mesh.name = `${id}_Forecourt`; root.add(mesh); meshes.push(mesh); }
    metadata.push({id, entryGapAngle: arrivalGap(id), routeKeepout: 1.68, landingKeepout: 1.42, baseKeepout: stationKeepout(id), outerRadius: id === 'painbomber' ? 7.70 : id === 'zhiji' ? 7.65 : 7.55, triangles: builder.triangles});
  }
  root.userData.forecourtMetadata = metadata;
  return {
    root,
    colliders,
    metadata,
    dispose() {
      for (const mesh of meshes) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); }
      if (!textureRegistry) registeredTextures.forEach(texture => texture.dispose());
      root.removeFromParent();
    },
  };
}
