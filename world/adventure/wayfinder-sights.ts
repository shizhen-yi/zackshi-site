import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

export type WayfinderSights = {
  setOpening(amount: number, response?: number): void;
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * A small fold-out sight carried by the existing compass needle. The two
 * apertures are beveled extrusions with a real hole through which the dial
 * remains visible. All motion stays inside the needle group, so the
 * sight inherits the needle bearing without adding a second navigation cue.
 */
export function createWayfinderSights(needleRoot: THREE.Group, brassMaterial: THREE.Material): WayfinderSights {
  const brass = brassMaterial.clone();
  brass.name = 'WayfinderSightBrass';
  const darkBrass = brassMaterial.clone();
  darkBrass.name = 'WayfinderSightHinge';
  if (darkBrass instanceof THREE.MeshStandardMaterial) {
    darkBrass.color.multiplyScalar(.58);
    darkBrass.roughness = .5;
  }

  const warmGlass = new THREE.MeshStandardMaterial({
    color: '#d7b66f', emissive: '#a06b2a', emissiveIntensity: .12,
    roughness: .24, metalness: .42, flatShading: true,
  });
  const coldGlass = new THREE.MeshStandardMaterial({
    color: '#91c4c6', emissive: '#315b63', emissiveIntensity: .16,
    roughness: .18, metalness: .35, flatShading: true,
  });

  const root = new THREE.Group();
  root.name = 'WayfinderSights';
  root.position.y = .018;
  needleRoot.add(root);

  const frame = (name: string, z: number, scale: number, material: THREE.Material) => {
    const width = .22 * scale, height = .37 * scale;
    const cut = (halfWidth: number, halfHeight: number, corner: number) => [
      [-halfWidth + corner, -halfHeight], [halfWidth - corner, -halfHeight],
      [halfWidth, -halfHeight + corner], [halfWidth, halfHeight - corner],
      [halfWidth - corner, halfHeight], [-halfWidth + corner, halfHeight],
      [-halfWidth, halfHeight - corner], [-halfWidth, -halfHeight + corner],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const aperture = new THREE.Shape(cut(width / 2, height / 2, .032 * scale));
    aperture.holes.push(new THREE.Path(cut(width * .22, height * .27, .018 * scale)));
    const geometry = new THREE.ExtrudeGeometry(aperture, {
      depth: .038 * scale, bevelEnabled: true, bevelSegments: 1,
      bevelSize: .009 * scale, bevelThickness: .006 * scale, steps: 1,
    });
    geometry.translate(0, height / 2 + .02 * scale, -.019 * scale);
    const hinge = new THREE.Group();
    hinge.name = name;
    hinge.position.set(0, .23, z);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `${name}Frame`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    hinge.add(mesh);
    root.add(hinge);
    return hinge;
  };

  const near = frame('WayfinderFrontSight', .29, 1, brass);
  const far = frame('WayfinderRearSight', -.29, .74, darkBrass);

  const glass = (name: string, hinge: THREE.Group, scale: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(.095 * scale, 0), material);
    mesh.name = name;
    // The prism sits in the upper rail, leaving the aperture centre clear.
    mesh.position.set(0, .30 * scale, .025 * scale);
    mesh.scale.set(.62, 1.35, .22);
    mesh.castShadow = true;
    hinge.add(mesh);
    return mesh;
  };
  glass('WayfinderWarmSightGlass', near, 1, warmGlass);
  glass('WayfinderColdSightGlass', far, .74, coldGlass);

  // The flared spindle seats on the existing hub (.077 m above the needle).
  // Its shoulder, rail, engraved divisions and two axles share one solid draw.
  const spindle = new THREE.LatheGeometry([
    [.10,.063], [.10,.094], [.066,.110], [.05,.166], [.05,.207], [.071,.224], [.071,.246],
  ].map(([radius, y]) => new THREE.Vector2(radius, y)), 24);
  const stationary: THREE.BufferGeometry[] = [spindle, new THREE.BoxGeometry(.065,.040,.63).translate(0,.242,0)];
  for (const [z, width] of [[-.20, .073], [-.10, .058], [0, .085], [.10, .058], [.20, .073]]) {
    stationary.push(new THREE.BoxGeometry(width, .008, .012).translate(0,.264,z));
  }
  for (const z of [-.29, .29]) {
    const axle = new THREE.CylinderGeometry(.042, .042, .24, 16);
    stationary.push(axle.rotateZ(Math.PI/2).translate(0,.23,z));
  }
  const bridge = new THREE.Mesh(mergeGeometries(stationary)!, darkBrass);
  stationary.forEach(part => part.dispose());
  bridge.name = 'WayfinderSightMechanicalBridge';
  bridge.castShadow = true;
  bridge.receiveShadow = true;
  root.add(bridge);

  const setOpening = (amount: number, response = 0) => {
    const opening = clamp01(amount);
    const signal = clamp01(response);
    // Frames fold flat over the dial at zero and stand above it at one.
    const fold = THREE.MathUtils.lerp(-Math.PI / 2, 0, opening);
    near.rotation.x = fold;
    far.rotation.x = fold;
    warmGlass.emissiveIntensity = .08 + signal * 1.1;
    coldGlass.emissiveIntensity = .10 + signal * 1.32;
  };

  setOpening(0, 0);
  return {setOpening};
}
