import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {PLACES, terrainHeight} from './terrain';
import {BEACON_CONDUIT_ARRIVAL, BEACON_STORIES, type BeaconStory} from './beacon-story';

const RETURN_BEACON_WITNESS_IDS = BEACON_STORIES.map(story=>story.id);
type ReturnBeaconWitnessId = BeaconStory['id'];

type Witness = {id: ReturnBeaconWitnessId; glow: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>; level: number};
export type ReturnBeacon = {
  group: THREE.Group;
  ring: THREE.Mesh;
  ring2: THREE.Mesh;
  light: THREE.Mesh;
  spill: THREE.PointLight;
  pulseWitness(id: ReturnBeaconWitnessId): THREE.Vector3 | undefined;
  update(time: number, dt: number, found: ReadonlySet<string>, transmitted?: boolean): void;
};

function dryStone(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = max(roughnessFactor, .78);');
  };
  material.customProgramCacheKey = () => 'dry-stone-.78';
  return material;
}

function metal(color: THREE.ColorRepresentation, roughness = .78, metalness = .58) {
  return new THREE.MeshStandardMaterial({color, roughness, metalness});
}

function radial(angle: number, radius: number, height: number) {
  return new THREE.Vector3(Math.sin(angle)*radius,height,Math.cos(angle)*radius);
}

function mastGeometry() {
  const profile = [[.94,.76],[.82,2.26],[.68,3.65],[1.34,5.03],[1.53,6.48],[.82,8.48],[.29,9.7]];
  const spine = new THREE.CatmullRomCurve3(profile.map(([radius,height])=>radial(0,radius,height)));
  const segments = 32, sides = 10;
  const geometry = new THREE.TubeGeometry(spine,segments,.28,sides);
  const position = geometry.getAttribute('position'), point = new THREE.Vector3();
  for(let row=0; row<=segments; row++){
    const t = row/segments, axis = spine.getPointAt(t);
    const taper = (1-.68*t)+.14*Math.sin(t*12);
    for(let side=0; side<=sides; side++){
      const i = row*(sides+1)+side;
      point.fromBufferAttribute(position,i).sub(axis);
      point.multiplyScalar(taper).add(axis);
      position.setXYZ(i,point.x,point.y,point.z);
    }
  }
  geometry.computeVertexNormals();
  return geometry;
}

function makeRelayConduits(angles: readonly number[]) {
  const channels = angles.map((angle,index)=>{
    const path = new THREE.CatmullRomCurve3([
      radial(angle,2.53,1.31), radial(angle+.06,2.27,.868), radial(angle+.30,1.39,.853),
      radial(angle+.44,.86,1.14), radial(angle+.67,.90,2.78), radial(angle+.88,1.24,4.54),
      radial(angle+.93,1.09,5.61), radial(angle+1.13,.40,5.90),
    ]);
    const tube = new THREE.TubeGeometry(path,38,.039,7);
    const count = tube.getAttribute('position').count;
    tube.setAttribute('relayChannel',new THREE.Float32BufferAttribute(new Float32Array(count).fill(index),1));
    return tube;
  });
  const geometry = mergeGeometries(channels);
  channels.forEach(channel=>channel.dispose());
  const trace = {value:new THREE.Vector3(-1,0,0)};
  const material = new THREE.MeshStandardMaterial({color:'#709182',roughness:.46,metalness:.45,emissive:'#559983',emissiveIntensity:.16});
  material.onBeforeCompile = shader=>{
    shader.uniforms.uBeaconTrace=trace;
    shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
      attribute float relayChannel;
      varying vec2 vBeaconTrace;
    `).replace('#include <uv_vertex>',`#include <uv_vertex>
      vBeaconTrace=vec2(relayChannel,uv.x);
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      uniform vec3 uBeaconTrace;
      varying vec2 vBeaconTrace;
    `).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      float selected=1.-step(.5,abs(vBeaconTrace.x-uBeaconTrace.x));
      float tail=uBeaconTrace.y-vBeaconTrace.y;
      float traceLight=smoothstep(-.065,-.005,tail)*(1.-smoothstep(.047,.29,tail));
      totalEmissiveRadiance+=vec3(3.9,5.8,4.2)*traceLight*selected*uBeaconTrace.z;
    `);
  };
  material.customProgramCacheKey=()=> 'beacon-conductive-traces';
  const mesh = new THREE.Mesh(geometry,material);
  mesh.name='BeaconSignalConduits';
  mesh.receiveShadow=true;
  return {mesh,trace};
}

export function createReturnBeacon(parent: THREE.Group): ReturnBeacon {
  const p = PLACES[3], group = new THREE.Group();
  group.name = 'ReturnBeacon';
  group.position.set(p.x, terrainHeight(p.x, p.z), p.z);

  const dormant = new THREE.Color('#4f6c61'), awakened = new THREE.Color('#c6a46a'), coldCore = new THREE.Color('#527b76'), warmCore = new THREE.Color('#fff1c9'), offGlow = new THREE.Color('#161c1a');
  const bronze = metal(dormant), stoneMap = (parent.userData.stoneMap as THREE.Texture).clone();
  const stoneNormal = (parent.userData.stoneNormal as THREE.Texture).clone();
  for (const texture of [stoneMap, stoneNormal]) { texture.repeat.set(2.4, .42); parent.userData.extraTextures.push(texture); }
  const foundation = dryStone(new THREE.MeshStandardMaterial({color: '#a7b0ac', map: stoneMap, normalMap: stoneNormal, normalScale: new THREE.Vector2(.8, .8), roughness: .94, metalness: .02}));
  const profile = [[0, 0], [4.02, 0], [4.18, .06], [4.2, .16], [4.17, .23], [3.98, .26], [3.94, .32], [3.83, .34], [3.78, .43], [3.78, .59], [3.72, .66], [3.53, .7], [3.5, .8], [0, .8]].map(([r, y]) => new THREE.Vector2(r, y));
  const base = new THREE.Mesh(new THREE.LatheGeometry(profile, 96), foundation); base.name = 'BeaconStonePlinth';
  const baseNormal = base.geometry.getAttribute('normal'), basePosition = base.geometry.getAttribute('position');
  const baseUv = base.geometry.getAttribute('uv');
  for(let i=0;i<baseUv.count;i++){
    if(baseNormal.getY(i)>.72)baseUv.setXY(i,basePosition.getX(i)*.36,basePosition.getZ(i)*2.06);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4.6, .24, 18, 96), bronze); ring.position.y = 6.7;
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(3.65, .13, 14, 80), bronze); ring2.position.y = 6.7; ring2.rotation.z = .42;
  const lensProfile = [[0,-1.24],[.46,-.74],[.71,.18],[.65,.59],[.28,1.01],[0,1.23]].map(([r,y])=>new THREE.Vector2(r,y));
  const lightMaterial = new THREE.MeshStandardMaterial({color: coldCore, emissive: '#284b47', emissiveIntensity: .25, roughness: .31, metalness: .18, flatShading: true});
  const light = new THREE.Mesh(new THREE.LatheGeometry(lensProfile,7),lightMaterial);
  light.name='BeaconPrism';
  light.position.y=5.9;
  for (const moving of [ring, ring2, light]) moving.userData.dynamicShadow = true;
  [base, ring, ring2, light].forEach(mesh => { mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); });
  const ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(.045, .28, .1), bronze, 120), d = new THREE.Object3D(), patina = new THREE.Color();
  const masts = new THREE.InstancedMesh(mastGeometry(),bronze,3);
  masts.name='BeaconSplitMast';
  for(let i=0; i<3; i++){
    d.rotation.y=.96+i*Math.PI*2/3;d.updateMatrix();masts.setMatrixAt(i,d.matrix);
  }
  masts.castShadow=masts.receiveShadow=true;
  group.add(masts);
  d.rotation.set(0,0,0);
  for (let i = 0; i < 120; i += 1) { const a = i / 120 * Math.PI * 2; d.position.set(Math.cos(a) * 4.25, 6.7 + Math.sin(a) * 4.25, .04); d.rotation.z = a - Math.PI / 2; d.scale.set(1, i % 5 === 0 ? 1.8 : 1, 1); d.updateMatrix(); ticks.setMatrixAt(i, d.matrix); ticks.setColorAt(i, patina.set(i % 7 === 0 ? '#596761' : '#7b8178')); }
  group.add(ticks);
  const glassMaterial = new THREE.MeshStandardMaterial({color: '#687775', emissive: '#263a3b', emissiveIntensity: .04, roughness: .5});
  const glassRing = new THREE.Mesh(new THREE.TorusGeometry(4.05, .018, 6, 128), glassMaterial); glassRing.position.y = 6.7; group.add(glassRing);
  const back = new THREE.Mesh(new THREE.TorusGeometry(3.35, .05, 8, 96), bronze); back.position.y = 6.7; back.rotation.y = .5; group.add(back);
  const ribs = new THREE.InstancedMesh(new THREE.TorusGeometry(.85,.022,6,48),bronze,3);
  for (let i=0; i<3; i++){
    d.position.set(0,5.9,0);d.rotation.set(.12,i*Math.PI/3,.16);d.scale.set(1,1.51,1);d.updateMatrix();ribs.setMatrixAt(i,d.matrix);
  }
  group.add(ribs);
  const footTrim = new THREE.InstancedMesh(new THREE.TorusGeometry(1, .014, 6, 96), bronze, 3);
  [3.42, 3.66, 4.08].forEach((radius, i) => { d.position.set(0, [.805, .67, .24][i], 0); d.rotation.set(Math.PI / 2, 0, 0); d.scale.set(radius, radius, 1); d.updateMatrix(); footTrim.setMatrixAt(i, d.matrix); }); group.add(footTrim);

  const witnessHousing = metal('#4b6b61',.67,.51), bezelMaterial=metal('#a98554',.52,.54);
  const housingGeometry = new RoundedBoxGeometry(.65,.90,.25,2,.073);
  const bezelGeometry = new RoundedBoxGeometry(.30,.62,.06,2,.024);
  const glowGeometry = new THREE.BoxGeometry(.155,.49,.04);
  const angles=RETURN_BEACON_WITNESS_IDS.map((_,i)=>(i-1)*.78);
  const conduits=makeRelayConduits(angles);
  group.add(conduits.mesh);
  const witnesses: Witness[] = [];
  for (let i = 0; i < RETURN_BEACON_WITNESS_IDS.length; i += 1) {
    const angle = angles[i], holder = new THREE.Group();
    holder.name = `BeaconWitness_${RETURN_BEACON_WITNESS_IDS[i]}`;
    holder.position.set(Math.sin(angle) * 2.6, .94, Math.cos(angle) * 2.6); holder.rotation.y = angle;
    const housing = new THREE.Mesh(housingGeometry,witnessHousing);housing.position.y=.42;
    housing.castShadow=housing.receiveShadow=true;
    const bezel = new THREE.Mesh(bezelGeometry,bezelMaterial);bezel.position.set(0,.45,.124);
    const witnessGlow = new THREE.MeshStandardMaterial({color: '#52635a', emissive: '#171f1b', emissiveIntensity: .02, roughness: .32, metalness: .28});
    const glow = new THREE.Mesh(glowGeometry,witnessGlow);glow.position.set(0,.45,.163);
    glow.name = `BeaconContact_${RETURN_BEACON_WITNESS_IDS[i]}`;
    holder.add(housing,glow,bezel);group.add(holder);witnesses.push({id: RETURN_BEACON_WITNESS_IDS[i],glow,level:0});
  }
  const spill = new THREE.PointLight('#ffd29a', 6, 19, 2); spill.position.set(0, 4.8, 0); group.add(spill);
  parent.add(group);

  let energy = 0;
  const relaySource = new THREE.Vector3();
  let relay: {id: ReturnBeaconWitnessId; age: number} | undefined;
  return {
    group, ring, ring2, light, spill,
    pulseWitness(id) {
      relay = {id, age: 0};
      return witnesses.find(witness => witness.id === id)?.glow.getWorldPosition(relaySource);
    },
    update(time, dt, found, transmitted = false) {
      const step = Math.min(dt, .1);
      const complete = RETURN_BEACON_WITNESS_IDS.every(id => found.has(id));
      if (relay) {
        relay.age += step;
        if (!complete || relay.age >= .82) relay = undefined;
      }
      const strike = relay ? THREE.MathUtils.smoothstep(relay.age, 0, .11) *
        (1 - THREE.MathUtils.smoothstep(relay.age, .18, .82)) : 0;
      if(relay){
        const travel=THREE.MathUtils.smoothstep(relay.age,0,BEACON_CONDUIT_ARRIVAL*1.25);
        conduits.trace.value.set(RETURN_BEACON_WITNESS_IDS.indexOf(relay.id),travel*1.16,
          THREE.MathUtils.smoothstep(relay.age,0,.065)*(1-THREE.MathUtils.smoothstep(relay.age,.56,.82)));
      }else{
        conduits.trace.value.set(-1,0,0);
      }
      const lit = complete && transmitted;
      group.userData.returnLit = lit;
      energy = THREE.MathUtils.damp(energy, lit ? 1 : 0, 4.4, step);
      bronze.color.lerpColors(dormant, awakened, energy);
      ring.rotation.z = time * .05 + (1 - energy) * .16;
      ring2.rotation.y = Math.sin(time * .2) * .3 + energy * .34;
      ring2.rotation.z = THREE.MathUtils.damp(ring2.rotation.z, energy * .02, 5, step);
      ring.scale.setScalar(.94 + energy * .06); ring2.scale.setScalar(.9 + energy * .1);
      light.scale.setScalar(1 + Math.sin(time * 2) * (.012 + energy * .023));
      light.rotation.y=.11+time*.068;
      lightMaterial.emissive.copy(coldCore).lerp(warmCore,energy);
      lightMaterial.emissiveIntensity=.14+energy*1.16+conduits.trace.value.z*THREE.MathUtils.smoothstep(conduits.trace.value.y,.83,1.0)*.42;
      lightMaterial.color.lerpColors(coldCore,warmCore,energy);
      glassMaterial.emissiveIntensity = .04 + energy * .95 + strike * 1.4;
      spill.intensity = (6 + energy * 174) * (1 + Math.sin(time * .8) * .025 * energy + strike * .13);
      for (const witness of witnesses) {
        witness.level = THREE.MathUtils.damp(witness.level, found.has(witness.id) ? 1 : 0, 7, step);
        witness.glow.material.emissiveIntensity = .02 + witness.level * 1.6 + (witness.id === relay?.id ? strike * 5.4 : 0);
        witness.glow.material.emissive.copy(offGlow).lerp(awakened, witness.level);
      }
    },
  };
}
