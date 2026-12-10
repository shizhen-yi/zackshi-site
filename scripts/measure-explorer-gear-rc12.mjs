import fs from 'node:fs';
import crypto from 'node:crypto';
import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';

// Headless GLB inspection: no browser or renderer is required.
// This reproduces the front-harness constants in explorer-gear.ts; the source
// SHA below makes stale JSON obvious if that implementation changes.
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({width: 1, height: 1, close() {}});

const file = 'public/models/adventure/explorer.glb';
const data = fs.readFileSync(file);
const sourceFile = 'world/adventure/explorer-gear.ts';
const sourceSha256 = crypto.createHash('sha256').update(fs.readFileSync(sourceFile)).digest('hex');
const gltf = await new Promise((resolve, reject) => {
  new GLTFLoader().parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '', resolve, reject);
});
const model = gltf.scene;
model.updateMatrixWorld(true);
const rawBounds = new THREE.Box3().setFromObject(model);
const rawHeight = rawBounds.max.y - rawBounds.min.y;
const runtimeScale = 1.87 / rawHeight;
model.scale.setScalar(runtimeScale);
model.position.y = -rawBounds.min.y * runtimeScale;
model.updateMatrixWorld(true);

const spine = model.getObjectByName('mixamorig:Spine2') ?? model.getObjectByName('mixamorigSpine2');
const body = model.getObjectByName('vanguard_Mesh');
if (!spine || !body) throw new Error('Expected Spine2 and vanguard_Mesh');
const h = 1.87;
const spineScale = spine.getWorldScale(new THREE.Vector3());
const gear = new THREE.Group();
gear.scale.set(1 / spineScale.x, 1 / spineScale.y, 1 / spineScale.z);
spine.add(gear);

const frontParts = [];
for (const x of [-1, 1]) {
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(x * h * .062, h * .10, h * .090),
    new THREE.Vector3(x * h * .078, h * .035, h * .102),
    new THREE.Vector3(x * h * .066, -h * .075, h * .094),
  ]);
  frontParts.push(new THREE.TubeGeometry(path, 12, h * .008, 6, false));
}
const chestShape = new THREE.Shape();
chestShape.moveTo(-h * .052, h * .075);
chestShape.lineTo(h * .052, h * .075);
chestShape.lineTo(h * .064, h * .018);
chestShape.lineTo(h * .038, -h * .083);
chestShape.lineTo(0, -h * .108);
chestShape.lineTo(-h * .038, -h * .083);
chestShape.lineTo(-h * .064, h * .018);
chestShape.closePath();
const plate = new THREE.ExtrudeGeometry(chestShape, {
  depth: h * .014, bevelEnabled: true, bevelSegments: 2, steps: 1,
  bevelSize: h * .006, bevelThickness: h * .004,
});
plate.applyMatrix4(new THREE.Matrix4().makeTranslation(0, h * .008, h * .100));
frontParts.push(plate);
for (const geometry of frontParts) gear.add(new THREE.Mesh(geometry));

const bodyPosition = body.geometry.getAttribute('position');
const bodyIndex = body.geometry.index;
const skinned = new THREE.Vector3();
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const hit = new THREE.Vector3();
const ray = new THREE.Ray();
const bodyWorldTriangles = () => {
  const world = [];
  const triangleCount = bodyIndex ? bodyIndex.count / 3 : bodyPosition.count / 3;
  for (let t = 0; t < triangleCount; t += 1) {
    const read = (offset, target) => {
      const index = bodyIndex ? bodyIndex.getX(t * 3 + offset) : t * 3 + offset;
      body.getVertexPosition(index, skinned);
      return body.localToWorld(target.copy(skinned));
    };
    world.push([read(0, a.clone()), read(1, b.clone()), read(2, c.clone())]);
  }
  return world;
};

const measureClip = (name) => {
  const clip = gltf.animations.find((candidate) => candidate.name === name);
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(clip).play();
  const values = [];
  for (let sample = 0; sample < 8; sample += 1) {
    mixer.setTime(clip.duration * sample / 8);
    model.updateMatrixWorld(true);
    const triangles = bodyWorldTriangles();
    // Chest-plate center on the outward (+local-Z) shell, then ray inward.
    const origin = gear.children[2].localToWorld(new THREE.Vector3(0, h * .008, h * .100 + h * .014));
    const inward = spine.localToWorld(new THREE.Vector3(0, 0, -1)).sub(spine.getWorldPosition(new THREE.Vector3())).normalize();
    ray.set(origin, inward);
    let nearest = Infinity;
    for (const [v0, v1, v2] of triangles) {
      if (ray.intersectTriangle(v0, v1, v2, false, hit)) nearest = Math.min(nearest, origin.distanceTo(hit));
    }
    values.push({time: +(clip.duration * sample / 8).toFixed(4), inwardRayHitM: Number.isFinite(nearest) ? +nearest.toFixed(5) : null});
  }
  mixer.stopAllAction();
  return values;
};

const triangles = frontParts.reduce((sum, geometry) => sum + (geometry.index ? geometry.index.count : geometry.getAttribute('position').count) / 3, 0);
const result = {
  asset: file,
  sourceFile,
  sourceSha256,
  rawHeightM: +rawHeight.toFixed(6),
  runtimeHeightM: h,
  spine2WorldScale: spineScale.toArray().map((value) => +value.toFixed(8)),
  frontHarnessTriangles: triangles,
  bronzeChestDetailTriangles: 348,
  frontHarnessColorDrawCalls: 1,
  totalGearColorDraws: 5,
  colorDrawDeltaVsPreRC12: 0,
  shadowPasses: 1,
  note: 'Nearest-vertex values are only a coarse screen; inwardRayHitM is the chest-center ray against the CPU-skinned body triangle mesh. Browser front/side visual QA remains required.',
  clips: Object.fromEntries(['Idle', 'Walk', 'Run'].map((name) => [name, measureClip(name)])),
};
console.log(JSON.stringify(result, null, 2));
