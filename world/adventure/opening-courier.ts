import * as THREE from 'three';
import {INTRO_TIMING} from './intro-timeline';

export const FLYBY_START = INTRO_TIMING.warpExit;
export const FLYBY_DURATION = INTRO_TIMING.flybyDuration;
const FOLLOW_SECONDS = .61;
const SAMPLE_INTERVAL = 1 / 56;
const HISTORY_SIZE = Math.ceil(FOLLOW_SECONDS / SAMPLE_INTERVAL) + 1;
const MAX_BANK = THREE.MathUtils.degToRad(35);
const {clamp, smoothstep} = THREE.MathUtils;

function panel(outline: ReadonlyArray<readonly [number, number]>, depth: number, lift: number, bevel: number) {
  const shape = new THREE.Shape();
  shape.moveTo(...outline[0]);
  for (const corner of outline.slice(1)) shape.lineTo(...corner);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1,
  });
  return geometry.rotateX(Math.PI / 2).translate(0, lift + depth * .5, 0);
}

function exhaustTexture() {
  const size = 32;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const radius = Math.hypot((x+.5)*2/size-1,(y+.5)*2/size-1);
      const glow = (.77 * Math.exp(-radius*radius*19) + .23 * Math.exp(-radius*radius*4)) *
        (1-smoothstep(radius,.60,1));
      pixels.set([255,255,255,Math.round(glow*255)],(y*size+x)*4);
    }
  }
  const texture = new THREE.DataTexture(pixels,size,size);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createOpeningCourier(path: THREE.CatmullRomCurve3, letterHeight: number, low: boolean) {
  const group = new THREE.Group();
  group.name = 'OpeningFlyby';
  const rig = new THREE.Group();
  rig.name = 'OpeningCourier';
  // A low cold fill keeps the shadowed surfaces readable between studio highlights.
  const hull = new THREE.MeshPhysicalMaterial({color:'#35424a',metalness:.90,roughness:.34,envMapIntensity:1.46,
    emissive:'#354b5a',emissiveIntensity:.32});
  const alloy = new THREE.MeshPhysicalMaterial({color:'#58656c',metalness:.86,roughness:.39,envMapIntensity:1.39,
    emissive:'#3b4a52',emissiveIntensity:.31});
  const canopy = new THREE.MeshPhysicalMaterial({color:'#294553',metalness:.84,roughness:.24,envMapIntensity:1.26,
    emissive:'#263c50',emissiveIntensity:.24});
  const body = new THREE.Mesh(panel([
    [-.085,.036],[-.148,.14],[-.174,.36],[-.107,.63],[0,.895],
    [.107,.63],[.174,.36],[.148,.14],[.085,.036],
  ],.137,0,.025),hull);
  body.name = 'CourierHull';
  const wing = panel([[-.12,.17],[-.433,.104],[-.353,.31],[-.15,.56]],.046,-.027,.013);
  const left = new THREE.Mesh(wing,alloy);
  left.rotation.z = .08;
  const right = new THREE.Mesh(wing,alloy);
  right.scale.x = -1;
  right.rotation.z = -.08;
  const cockpit = new THREE.Mesh(panel([
    [-.061,.30],[-.077,.45],[-.051,.60],[0,.726],[.051,.60],[.077,.45],[.061,.30],
  ],.041,.087,.012),canopy);
  const housing = new THREE.Mesh(new THREE.CylinderGeometry(.094,.113,.125,10)
    .rotateX(Math.PI/2).translate(0,0,.094),hull);
  const nozzle = new THREE.Mesh(new THREE.TorusGeometry(.060,.013,5,12),alloy);
  nozzle.position.z = .021;
  const coreMaterial = new THREE.MeshBasicMaterial({color:new THREE.Color('#ffd794').multiplyScalar(1.38)});
  const core = new THREE.Mesh(new THREE.CircleGeometry(.055,14),coreMaterial);
  core.rotation.y = Math.PI;
  core.position.z = .018;
  const texture = exhaustTexture();
  const flare = new THREE.Sprite(new THREE.SpriteMaterial({
    map:texture, color:new THREE.Color('#ffdfaa').multiplyScalar(1.35),
    blending:THREE.AdditiveBlending, depthWrite:false, toneMapped:false, transparent:true,
  }));
  flare.position.z = -.019;
  flare.renderOrder = 4;
  rig.add(body,left,right,cockpit,housing,nozzle,core,flare);
  const light = low ? undefined : new THREE.PointLight('#ffb86e',0,2,2);
  if (light) {
    light.name = 'CourierEngineLight';
    light.position.z = -.06;
    rig.add(light);
  }
  group.add(rig);

  const rows = HISTORY_SIZE + 1;
  const positions = new THREE.BufferAttribute(new Float32Array(rows*6),3).setUsage(THREE.DynamicDrawUsage);
  const falloff = new THREE.BufferAttribute(new Float32Array(rows*2),1).setUsage(THREE.DynamicDrawUsage);
  const across = new Float32Array(rows*2);
  const indices:number[] = [];
  for (let row = 0; row < rows; row++) {
    const i = row*2;
    across[i] = -1;
    across[i+1] = 1;
    if (row > 0) indices.push(i-2,i-1,i,i-1,i+1,i);
  }
  const strip = new THREE.BufferGeometry();
  strip.setAttribute('position',positions);
  strip.setAttribute('aFalloff',falloff);
  strip.setAttribute('aAcross',new THREE.BufferAttribute(across,1));
  strip.setIndex(indices);
  const ribbon = new THREE.Mesh(strip,new THREE.ShaderMaterial({
    vertexShader:`
      attribute float aFalloff, aAcross;
      varying float vFalloff, vAcross;
      void main(){
        vFalloff=aFalloff;
        vAcross=aAcross;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying float vFalloff, vAcross;
      void main(){
        float core=exp(-vAcross*vAcross*8.);
        float feather=pow(max(0.,1.-abs(vAcross)),1.6);
        vec3 gold=mix(vec3(1.16,.51,.125),vec3(1.98,1.60,1.03),vFalloff*core);
        gl_FragColor=vec4(gold,vFalloff*(.16*core+.21*feather));
      }`,
    transparent:true, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide,
  }));
  ribbon.name = 'CourierWakeRibbon';
  ribbon.frustumCulled = false;
  ribbon.renderOrder = 2;
  group.add(ribbon);

  const history = Array.from({length:HISTORY_SIZE},()=>new THREE.Vector3());
  const times = new Float32Array(HISTORY_SIZE);
  const head = new THREE.Vector3(), direction = new THREE.Vector3(), nextDirection = new THREE.Vector3();
  const heading = new THREE.Vector3(), cross = new THREE.Vector3(), edge = new THREE.Vector3();
  let cursor = 0, samples = 0, nextSample = 0;

  function reset() {
    cursor = samples = nextSample = 0;
    rig.visible = ribbon.visible = false;
    strip.setDrawRange(0,0);
  }
  function update(age: number, layoutScale: number) {
    const elapsed = age-FLYBY_START;
    rig.visible = elapsed >= 0 && elapsed < FLYBY_DURATION;
    ribbon.visible = elapsed >= SAMPLE_INTERVAL && elapsed < FLYBY_DURATION+FOLLOW_SECONDS;
    if (!rig.visible && !ribbon.visible) return;
    const newest = Math.min(elapsed,FLYBY_DURATION);
    const progress = newest/FLYBY_DURATION;
    path.getPointAt(progress,head);
    path.getTangentAt(progress,direction);
    if (rig.visible) {
      path.getTangentAt(Math.min(progress+.06,1),nextDirection);
      const turn = cross.crossVectors(direction,nextDirection).z;
      const bank = clamp(.52-turn*2.6,.20,MAX_BANK);
      rig.position.copy(head).multiplyScalar(layoutScale);
      rig.lookAt(heading.copy(rig.position).add(direction));
      rig.rotateZ(bank);
      const scale = layoutScale*letterHeight*.835;
      rig.scale.setScalar(scale);
      const exitFlash=smoothstep(progress,.91,.967)*(1-smoothstep(progress,.967,1));
      const drive=.9+.10*Math.sin(age*33)+.61*exitFlash;
      flare.scale.setScalar(.144*drive);
      flare.material.opacity = .68+.12*drive;
      if (light) {
        light.distance = scale*2.8;
        light.intensity = scale*scale*drive*2.0;
      }
    }
    while (nextSample <= newest) {
      path.getPointAt(nextSample/FLYBY_DURATION,history[cursor]);
      times[cursor] = nextSample;
      cursor = (cursor+1)%HISTORY_SIZE;
      samples = Math.min(samples+1,HISTORY_SIZE);
      nextSample += SAMPLE_INTERVAL;
    }
    if (!ribbon.visible) return rig.visible ? rig.position : undefined;
    ribbon.scale.setScalar(layoutScale);
    let previous = head;
    for (let row = 0; row <= samples; row++) {
      const index = (cursor+HISTORY_SIZE-row)%HISTORY_SIZE;
      const center = row === 0 ? head : history[index];
      const born = row === 0 ? newest : times[index];
      const remaining = 1-clamp((elapsed-born)/FOLLOW_SECONDS,0,1);
      const halfWidth = letterHeight*(.004+.040*remaining);
      edge.set(center.y-previous.y,previous.x-center.x,0);
      if (edge.lengthSq() < .000001) edge.set(-direction.y,direction.x,0);
      edge.normalize().multiplyScalar(halfWidth);
      positions.setXYZ(row*2,center.x+edge.x,center.y+edge.y,center.z);
      positions.setXYZ(row*2+1,center.x-edge.x,center.y-edge.y,center.z);
      const alpha = remaining*remaining;
      falloff.setX(row*2,alpha);
      falloff.setX(row*2+1,alpha);
      previous = center;
    }
    strip.setDrawRange(0,samples*6);
    positions.needsUpdate = falloff.needsUpdate = true;
    return rig.visible ? rig.position : undefined;
  }
  function dispose() {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    group.traverse(node=>{
      if (node instanceof THREE.Mesh) {
        geometries.add(node.geometry);
        materials.add(node.material);
      }
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    flare.material.dispose();
    texture.dispose();
  }
  reset();
  return {group,update,reset,dispose,nozzlePosition:(target:THREE.Vector3)=>nozzle.getWorldPosition(target)};
}
