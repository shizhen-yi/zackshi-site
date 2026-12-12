import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {createWayfinderSights} from './wayfinder-sights';
import {SONAR_SPEED} from './sonar-discovery';
import {SONAR_PULSE_LIFETIME} from './sonar-pulses';
import { nextObjective } from './navigation';
import { TRAIL_ROUTES, trailCurve } from './stone-trails';
import { terrainHeight } from './terrain';

type PlayerPoint = {x: number; z: number};

const UP = new THREE.Vector3(0, 1, 0);

const ROUTE = trailCurve(TRAIL_ROUTES[0]);
const FIRST_APPROACH = 7.7 / ROUTE.getLength();
const ROUTE_POINT = ROUTE.getPointAt(FIRST_APPROACH);
const ROUTE_TANGENT = ROUTE.getTangentAt(FIRST_APPROACH).normalize();
const RIGHT_SHOULDER = new THREE.Vector3(-ROUTE_TANGENT.z, 0, ROUTE_TANGENT.x).normalize();
export const WAYFINDER_POSITION = ROUTE_POINT.clone().addScaledVector(RIGHT_SHOULDER, 2.65);
const DIAL_TILT = THREE.MathUtils.degToRad(37);

// The meridian, graduated scales and lathe marks are cut in the local plane of
// the metal. Screen derivatives fade the finest cuts smoothly at a distance.
function makeDialFace(reply: {value: number}) {
  const material=new THREE.MeshStandardMaterial({color:'#465455',roughness:.41,metalness:.64});
  material.onBeforeCompile=shader=>{
    shader.uniforms.uWayfinderReply=reply;
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec2 vDial;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvDial=position.xz;');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying vec2 vDial;\nuniform float uWayfinderReply;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        float r=length(vDial);
        float aa=max(.001,fwidth(r));
        float rings=min(min(abs(r-.35),abs(r-.49)),abs(r-.62));
        float engrave=1.-smoothstep(.001,.002+aa,rings);
        float angle=atan(vDial.x,vDial.y+.00001);
        float graduation=abs(sin(48.*angle))*r/48.;
        float ticks=(1.-smoothstep(.001,.003+aa,graduation))*smoothstep(.53,.56,r)*(1.-smoothstep(.61,.62,r));
        float axis=min(abs(vDial.x),abs(vDial.y));
        float crosshair=(1.-smoothstep(.002,.005+aa,axis))*smoothstep(.13,.19,r)*(1.-smoothstep(.31,.34,r));
        vec3 brass=vec3(.52,.34,.15);
        diffuseColor.rgb=mix(diffuseColor.rgb,brass,max(crosshair,max(engrave,ticks))*.85);
        float lathe=cos(r*1100.+.4*sin(angle*7.))*(1.-smoothstep(.001,.005,aa));
        diffuseColor.rgb*=1.+lathe*.075;
      `).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance+=vec3(.18,.63,.52)*uWayfinderReply*max(engrave*.32,ticks);
      `);
  };
  material.customProgramCacheKey=()=>'wayfinder-engraved-face-v2';
  return material;
}

function diamondPrism() {
  // Facets meet along a polished spine. A darker counterweight distinguishes
  // north from south even when the player reads the instrument from behind.
  const tip=[0,.012,.56],left=[-.073,.012,-.035],tail=[0,.012,-.34],right=[.073,.012,-.035],spine=[0,.085,-.035];
  const positions:number[]=[],colors:number[]=[];
  for(const [a,b,tint] of [[tip,left,'#ffe3a6'],[right,tip,'#c8a56b'],[left,tail,'#728d92'],[tail,right,'#526465']] as const){
    positions.push(...a,...spine,...b);
    const color=new THREE.Color(tint);
    for(let n=0;n<3;n++)colors.push(color.r,color.g,color.b);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Physical route marker beside the first playable trail segment. */
export function createTrailWayfinder(parent: THREE.Group, sonar: readonly THREE.Vector4[] = [], attachSightline?: (material: THREE.Material) => void) {
  const root = new THREE.Group();
  root.name = 'TrailWayfinder';
  const groundY = terrainHeight(WAYFINDER_POSITION.x, WAYFINDER_POSITION.z);
  const e = .18;
  const normal=new THREE.Vector3(
    terrainHeight(WAYFINDER_POSITION.x - e, WAYFINDER_POSITION.z) - terrainHeight(WAYFINDER_POSITION.x + e, WAYFINDER_POSITION.z),
    2 * e,
    terrainHeight(WAYFINDER_POSITION.x, WAYFINDER_POSITION.z - e) - terrainHeight(WAYFINDER_POSITION.x, WAYFINDER_POSITION.z + e),
  ).normalize();
  root.position.set(WAYFINDER_POSITION.x, groundY + .01, WAYFINDER_POSITION.z);

  const stoneMaterial=new THREE.MeshStandardMaterial({color:'#d4d1c4',roughness:.84,metalness:.025,
    map:parent.userData.stoneMap??null,normalMap:parent.userData.stoneNormal??null,normalScale:new THREE.Vector2(.62,.62)});
  const stone = new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape([
    new THREE.Vector2(-.84, -.5), new THREE.Vector2(-.66, -.69), new THREE.Vector2(.66, -.69),
    new THREE.Vector2(.87, -.43), new THREE.Vector2(.8, .42), new THREE.Vector2(.58, .61),
    new THREE.Vector2(-.62, .59), new THREE.Vector2(-.87, .34),
  ]), {depth: .72, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: .07, bevelThickness: .055}), stoneMaterial);
  // The shared basin textures repeat 56 times across a whole valley. Map one
  // metre of cut stone to roughly a texture tile, keeping the HD stream shared.
  const uv=stone.geometry.getAttribute('uv');
  const repeat=stoneMaterial.map?.repeat;
  for(let i=0;i<uv.count;i++)uv.setXY(i,.78*uv.getX(i)/(repeat?.x||1),.78*uv.getY(i)/(repeat?.y||1));
  stone.name = 'WayfinderSurveyStone';
  stone.rotation.x = -Math.PI / 2;
  stone.position.y = -.12;
  stone.castShadow = true;
  stone.receiveShadow = true;
  const stoneBase = new THREE.Group();
  stoneBase.name = 'WayfinderTiltedStoneBase';
  stoneBase.quaternion.setFromUnitVectors(UP, normal);
  root.add(stoneBase);
  stoneBase.add(stone);

  const ledgeMaterial = new THREE.MeshStandardMaterial({color:'#39484a',roughness:.63,metalness:.34,envMapIntensity:.48});
  // A transverse pivot carries the inclined housing. The brackets share the
  // footplate's material and are baked into the same static geometry.
  const mountParts:THREE.BufferGeometry[]=[new THREE.CylinderGeometry(.53,.62,.115,32)];
  const axle=new THREE.CylinderGeometry(.070,.070,1.02,20);
  axle.rotateZ(Math.PI/2);axle.translate(0,.29,-.045);mountParts.push(axle);
  for(const side of [-1,1]){
    const bracket=new THREE.CylinderGeometry(.09,.13,.34,12);
    bracket.translate(side*.465,.16,-.045);mountParts.push(bracket);
  }
  const mountGeometry=mergeGeometries(mountParts)!;
  mountParts.forEach(part=>part.dispose());
  const ledge = new THREE.Mesh(mountGeometry, ledgeMaterial);
  ledge.name = 'WayfinderMetalLedge';
  ledge.position.y = .62;
  ledge.castShadow = true;
  ledge.receiveShadow = true;
  root.add(ledge);

  const dial = new THREE.Group();
  dial.name = 'WayfinderDial';
  dial.position.y = 1.03;
  dial.rotation.x = DIAL_TILT;
  root.add(dial);
  const brass=new THREE.MeshStandardMaterial({color:'#a68b61',roughness:.38,metalness:.72});
  const profile=[[.10,-.33],[.36,-.27],[.61,-.18],[.70,-.12],[.74,-.055],[.725,-.030],[.75,-.012],[.752,.015],[.73,.04],[.69,.04],[.675,.018]];
  const housing=new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r,h])=>new THREE.Vector2(r,h)),72),brass);
  housing.name='WayfinderBezel';housing.castShadow=true;housing.receiveShadow=true;dial.add(housing);
  const reply={value:0};
  const face=new THREE.Mesh(new THREE.CylinderGeometry(.684,.68,.055,72),makeDialFace(reply));
  face.name='WayfinderDialFace';face.receiveShadow=true;dial.add(face);
  const ticks=new THREE.InstancedMesh(new THREE.BoxGeometry(.023,.014,.062),brass,24);
  ticks.name='WayfinderEngravedScale';
  const tickPose = new THREE.Object3D();
  for (let i = 0; i < 24; i += 1) {
    const angle = i / 24 * Math.PI * 2;
    tickPose.position.set(Math.sin(angle) * .58, .038, Math.cos(angle) * .58);
    tickPose.rotation.y = angle;
    tickPose.scale.set(i%6===0?1.5:1,1,i%6===0?1.65:1);
    tickPose.updateMatrix();
    ticks.setMatrixAt(i, tickPose.matrix);
  }
  ticks.instanceMatrix.needsUpdate = true;
  dial.add(ticks);

  const needleMaterial = new THREE.MeshStandardMaterial({vertexColors:true,emissive:'#694a25',emissiveIntensity:.46,roughness:.29,metalness:.62,side:THREE.DoubleSide});
  const needleRoot = new THREE.Group();
  needleRoot.name = 'WayfinderNeedle';
  // The hinged sights turn with the bearing and open as the valley is revealed.
  needleRoot.userData.dynamicShadow = true;
  needleRoot.position.y = .055;
  dial.add(needleRoot);
  const needle = new THREE.Mesh(diamondPrism(), needleMaterial);
  needle.name = 'WayfinderNeedleHead';
  needle.receiveShadow = true;
  needleRoot.add(needle);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(.064,.09,.059,24), brass);
  hub.name = 'WayfinderNeedleHub';
  hub.position.y = .077;
  hub.receiveShadow = true;
  needleRoot.add(hub);
  const sights = createWayfinderSights(needleRoot, brass);
  // Keep the instrument solid underfoot. At shoulder height let its face
  // dissolve along the sightline instead of swinging the camera around it.
  if(attachSightline){
    const materials=new Set<THREE.Material>();
    root.traverse(child=>{if(child instanceof THREE.Mesh)materials.add(child.material);});
    materials.forEach(attachSightline);
  }
  parent.add(root);

  let bearing = 0;
  let initialized = false;
  return {
    root,
    collider: {x: WAYFINDER_POSITION.x, z: WAYFINDER_POSITION.z, r: 1.28, height: groundY + 1.89, fadesInForeground: !!attachSightline},
    update(player: PlayerPoint, found: Set<string>, dt: number, reveal = 1) {
      const objective = nextObjective(player, found);
      const dx = objective.x - WAYFINDER_POSITION.x;
      const dz = objective.z - WAYFINDER_POSITION.z;
      const desired = Math.atan2(dx, dz / Math.cos(DIAL_TILT));
      if (!initialized) {
        bearing = desired;
        initialized = true;
      } else {
        const error=desired-bearing;
        const delta=Math.atan2(Math.sin(error),Math.cos(error));
        bearing += delta * (1 - Math.exp(-10 * Math.max(0, dt)));
      }
      needleRoot.rotation.y = bearing;
      // The real valley reveal raises the sights. Their brief second movement
      // begins only when the player's expanding survey wave reaches the hinge.
      let echo = 0;
      for (const pulse of sonar) {
        if (pulse.z < 0) continue;
        const arrival = Math.hypot(pulse.x - WAYFINDER_POSITION.x, pulse.y - WAYFINDER_POSITION.z) / SONAR_SPEED;
        const since = pulse.z - arrival;
        if (arrival >= SONAR_PULSE_LIFETIME || since < 0 || since > 1.35) continue;
        const rise = THREE.MathUtils.smoothstep(since, 0, .16);
        const tail = 1 - THREE.MathUtils.smoothstep(since, .30, 1.35);
        echo = Math.max(echo, rise * tail);
      }
      const daylight = THREE.MathUtils.smoothstep(reveal, .45, .98);
      reply.value=daylight*echo;
      needleMaterial.emissiveIntensity=.46+1.35*reply.value;
      sights.setOpening(daylight * (.53 + .47 * echo), reply.value);
    },
  };
}
