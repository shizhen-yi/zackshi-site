import {ARCH_INLAY} from './architectural-layout';
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

export type ArchDetailPlacement = {
  x: number;
  y: number;
  z: number;
  rotation?: number;
  scale?: number;
};

type GeometryBuckets = {
  stone: THREE.BufferGeometry[];
  silver: THREE.BufferGeometry[];
  gold: THREE.BufferGeometry[];
};

const MAX_ARCHES = 4;

function archMatrix(placement: ArchDetailPlacement) {
  const scale = Number.isFinite(placement.scale) && placement.scale! > 0 ? placement.scale! : 1;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(placement.x, placement.y, placement.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, placement.rotation ?? 0, 0)),
    new THREE.Vector3(scale, scale, scale),
  );
}

function localMatrix(x: number, y: number, z: number, rotation = 0) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rotation)),
    new THREE.Vector3(1, 1, 1),
  );
}

function addPart(bucket: THREE.BufferGeometry[], geometry: THREE.BufferGeometry, placement: THREE.Matrix4, local: THREE.Matrix4) {
  geometry.applyMatrix4(placement.clone().multiply(local));
  bucket.push(geometry);
}

function addBox(bucket: THREE.BufferGeometry[], size: [number, number, number], placement: THREE.Matrix4, x: number, y: number, z: number, rotation = 0) {
  addPart(bucket, new THREE.BoxGeometry(...size), placement, localMatrix(x, y, z, rotation));
}

function curvedPlate(width: number, height: number, depth: number, pillarX: number, radius = .76, lift = 0) {
  const geometry = new THREE.BoxGeometry(width, height, depth, 8, 1, 1);
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i += 1) {
    const localX = position.getX(i);
    const radialX = pillarX + localX;
    const surface = Math.sqrt(Math.max(.01, radius * radius - radialX * radialX));
    // Subdivide across the cylinder: endpoints alone would leave the middle
    // of the plaque hidden inside the curved pillar.
    const frontOffset = (position.getZ(i) / depth + .5) * (depth + .012) - .012;
    position.setZ(i, surface + frontOffset + lift);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function addCurvedPlate(bucket: THREE.BufferGeometry[], size: [number, number, number], placement: THREE.Matrix4, pillarX: number, centerX: number, y: number, radius = .76, lift = 0) {
  addPart(bucket, curvedPlate(size[0], size[1], size[2], centerX, radius, lift), placement, localMatrix(pillarX + centerX, y, 0));
}

function merge(parts: THREE.BufferGeometry[]) {
  if (!parts.length) return undefined;
  const result = mergeGeometries(parts, false);
  parts.forEach(part => part.dispose());
  return result ?? undefined;
}

function addPlacementDetails(buckets: GeometryBuckets, placement: ArchDetailPlacement) {
  const matrix = archMatrix(placement);

  // Two shallow slate plaques sit on the approach-facing pillar faces. They
  // read as engraved surveying plates rather than a second ornamental band.
  for (const x of [-3.7, 3.7]) {
    addCurvedPlate(buckets.stone, [.62, 1.28, .055], matrix, x, 0, 3.75);
    for (const [dx, dy, width, height] of [
      [-.34, 0, .045, 1.36], [.34, 0, .045, 1.36], [0, -.68, .72, .045], [0, .68, .72, .045],
    ] as const) addCurvedPlate(buckets.silver, [width, height, .035], matrix, x, dx, 3.75 + dy);

    // The left plate is a height scale; the right is an azimuth instrument.
    const markCount = x < 0 ? 5 : 7;
    for (let mark = 0; mark < markCount; mark += 1) {
      const offset = (mark - (markCount - 1) / 2) * (x < 0 ? .22 : .16);
      if (x > 0 && Math.abs(offset) < .3) continue;
      addCurvedPlate(buckets.gold, [.24 - Math.abs(mark - (markCount - 1) / 2) * .018, .032, .016], matrix, x, 0, 3.75 + offset, .76, .055);
    }
  }

  // A single raised meridian follows the upper arch. The complete helper
  // stays below 10k triangles for its maximum of four placements.
  const curvePoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i += 1) {
    const angle = Math.PI * i / 24;
    curvePoints.push(new THREE.Vector3(Math.cos(angle) * ARCH_INLAY.crownRadius, ARCH_INLAY.crownHeight + Math.sin(angle) * ARCH_INLAY.crownRadius, ARCH_INLAY.crownFace));
  }
  // The torus centreline is R=3.7 with a .72 minor radius. At the meridian's
  // R=3.38, the visible front surface is sqrt(.72^2-.32^2) ~= .645. Place
  // the tube centre slightly inside it so its crown meets, rather than floats
  // above, the existing 16-segment voussoirs.
  const meridian = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curvePoints), 24, .035, 6, false);
  addPart(buckets.silver, meridian, matrix, new THREE.Matrix4());

  // Seven radial ticks are inset along the meridian.
  for (let i = 1; i < 8; i += 1) {
    const angle = Math.PI * i / 8;
    addBox(buckets.gold, [.18, .035, .025], matrix, Math.cos(angle) * ARCH_INLAY.crownRadius, ARCH_INLAY.crownHeight + Math.sin(angle) * ARCH_INLAY.crownRadius, ARCH_INLAY.crownFace + .015, angle);
  }
  // The measurement dial belongs inside the right-hand plaque, where a small
  // brass pin can actually be read as an instrument instead of floating in
  // the portal opening without a support.
  const dial = new THREE.TorusGeometry(.18, .018, 6, 20);
  const dialPositions = dial.getAttribute('position');
  for (let i = 0; i < dialPositions.count; i++) {
    const x = dialPositions.getX(i);
    dialPositions.setZ(i, dialPositions.getZ(i) + Math.sqrt(.76 * .76 - x * x) + .055);
  }
  dial.computeVertexNormals();
  addPart(buckets.gold, dial, matrix, localMatrix(3.7, 3.75, 0));
  addCurvedPlate(buckets.gold, [.025, .28, .016], matrix, 3.7, 0, 3.75, .76, .055);
}

/**
 * Add a compact, geometric astronomical instrument layer to authored arches.
 * The helper owns three merged drawables (stone, silver, champagne gold),
 * accepts up to four placements, and leaves all collision geometry untouched.
 */
export function buildArchDetails(parent: THREE.Object3D, placements: readonly ArchDetailPlacement[]) {
  const group = new THREE.Group();
  group.name = 'ArchInstrumentDetails';
  const buckets: GeometryBuckets = {stone: [], silver: [], gold: []};
  placements.slice(0, MAX_ARCHES).forEach(placement => addPlacementDetails(buckets, placement));

  const stoneGeometry = merge(buckets.stone);
  const silverGeometry = merge(buckets.silver);
  const goldGeometry = merge(buckets.gold);
  // These are shallow, embedded survey details on the accepted arch. Keep
  // the plaque bodies in the same warm ancient stone family as the arch and
  // reserve the teal glow for the narrow calibration marks only.
  const materials = [
    new THREE.MeshStandardMaterial({color: '#b5a890', roughness: .9, metalness: .03, envMapIntensity: .28}),
    new THREE.MeshStandardMaterial({color: '#777668', roughness: .7, metalness: .12, envMapIntensity: .26}),
    new THREE.MeshStandardMaterial({color: '#2f7067', emissive: '#43aa99', emissiveIntensity: .18, roughness: .58, metalness: .22, envMapIntensity: .28}),
  ];
  const geometries = [stoneGeometry, silverGeometry, goldGeometry];
  geometries.forEach((geometry, index) => {
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, materials[index]);
    mesh.name = ['ArchInsetPlaques', 'ArchMeridian', 'ArchCalibrationMarks'][index];
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  });
  parent.add(group);

  return {
    group,
    dispose() {
      group.removeFromParent();
      group.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
      });
      materials.forEach(material => material.dispose());
    },
  };
}
