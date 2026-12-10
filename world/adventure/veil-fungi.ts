import * as THREE from 'three';
import {LIVING_SIGNAL_VERTEX,type LivingSignal} from './living-signal';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {architecturalFootPositions, ARCH_PLACEMENTS} from './architectural-layout';
import {TRAIL_ROUTES, trailCurve} from './stone-trails';
import {inCanopySpring, PLACES, SPAWN} from './terrain';

const colonies = [
  [-6.1, 12.2, 1.28], [-8.5, 14.9, .76], [-8.3, 11.8, .56],
  [7.4, 22.8, 1.07], [6.2, 22.1, .52], [9.4, 20.8, .73],
  [10.1, 16.4, .88], [11.3, 16.6, .53], [11.6, 18.3, .62],
  [-7.1, .3, .90], [-9.3, .8, .65], [-9.6, -3.8, 1.13],
  [-12.3, -21.3, 1.05], [-13.7, -22.6, .55], [-12.1, -23.3, .68],
  [13.9, -30.1, 1.13], [15.2, -28.6, .73],
] as const;
const crownCenter = new THREE.Vector3(.50, 3.1, .05);
const tau = Math.PI * 2;

// A single folded surface joins the cap and gills at the rim. The paired
// radial profiles give the outer skin a real backlit edge at grazing angles.
function capGeometry() {
  const rows = 30, segments = 72, stride = segments + 1;
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const profile = j / rows;
    const top = profile < .5;
    const radial = top ? profile * 2 : (1 - profile) * 2;
    for (let i = 0; i <= segments; i++) {
      const u = i / segments, a = u * tau;
      const lobe = .091 * Math.cos(a * 5 + .2) + .032 * Math.cos(a * 9 - .6) + .113 * Math.sin(a * 2);
      const radius = 1.38 * Math.max(.004, radial) * (1 + lobe * radial);
      const rim = radial ** 3.4 * (.136 * Math.sin(a * 5 + .43) + .072 * Math.sin(a * 9 - .6));
      const collar = Math.sin(Math.PI * radial);
      const gills = .045 * collar * Math.cos(18*a+.74*Math.sin(radial*6+a*7)+.32*Math.sin(a*13+radial*13));
      const lift = top ? (.53+.12*radial*Math.cos(a+.4))*(1-radial**1.44) : -.23*collar-gills;
      positions.push(crownCenter.x + radius * Math.cos(a), crownCenter.y + lift + rim + .16 * radial * Math.cos(a + .7),
        crownCenter.z + .83 * radius * Math.sin(a));
      uv.push(u, profile);
      if (i && j) {
        const v = (j - 1) * stride + i - 1;
        indices.push(v, v + 1, v + stride, v + 1, v + stride + 1, v + stride);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const normals = geo.getAttribute('normal');
  for (let j = 0; j <= rows; j++) {
    const left = j * stride, right = left + segments;
    const n = new THREE.Vector3().fromBufferAttribute(normals, left)
      .add(new THREE.Vector3().fromBufferAttribute(normals, right)).normalize();
    normals.setXYZ(left, n.x, n.y, n.z);
    normals.setXYZ(right, n.x, n.y, n.z);
  }
  return geo;
}

function tissueGeometry() {
  const makeTube = (points: THREE.Vector3[], thickness: number, segments: number) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), segments, thickness, 6, false);
  const tissue = [makeTube([
    new THREE.Vector3(0, -.28, 0), new THREE.Vector3(-.22, .71, -.14),
    new THREE.Vector3(-.11, 1.82, .11), new THREE.Vector3(.29, 2.75, .09), crownCenter,
  ], .141, 18)];
  for (let i = 0; i < 15; i++) {
    const a = i * 2.39996, extent = .84 + .23 * Math.sin(i * 2.41);
    const x = crownCenter.x + Math.cos(a) * extent, z = crownCenter.z + .82 * Math.sin(a) * extent;
    const y = crownCenter.y - .10 + .10 * Math.sin(a * 5);
    const drop = .30 + .65 * (.5 + .5 * Math.sin(i * 5.58));
    tissue.push(makeTube([new THREE.Vector3(x, y, z), new THREE.Vector3(x + .06, y - drop * .48, z),
      new THREE.Vector3(x - .15 * Math.cos(a), y - drop, z - .13 * Math.sin(a))], .013 + .006 * Math.sin(i), 8));
  }
  const geometry = mergeGeometries(tissue);
  tissue.forEach(part => part.dispose());
  return geometry;
}

export function buildVeilFungi(
  height: (x: number, z: number) => number, clock: {value:number}, livingSignal?: LivingSignal,
) {
  const root = new THREE.Group();
  root.name = 'VeilFungi';
  const capMaterial = new THREE.MeshStandardMaterial({roughness: .48, side: THREE.DoubleSide});
  capMaterial.onBeforeCompile = shader => {
    shader.uniforms.uFungalTime = clock;
    if(livingSignal)Object.assign(shader.uniforms,livingSignal.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec2 vVeil; varying float vColonyPhase;
        ${livingSignal?`varying vec2 vLivingVeil; ${LIVING_SIGNAL_VERTEX}`:''}
      `).replace('#include <uv_vertex>', `#include <uv_vertex>
        vVeil=uv; vColonyPhase=instanceMatrix[3].x*.97+instanceMatrix[3].z*.43;
        ${livingSignal?`
          vec2 colony=(modelMatrix*instanceMatrix[3]).xz;
          vLivingVeil=livingSignalAt(colony,.12+(1.-abs(2.*uv.y-1.))*.16);
        `:''}
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uFungalTime; varying vec2 vVeil; varying float vColonyPhase;
        ${livingSignal?'varying vec2 vLivingVeil;':''}
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float angle=vVeil.x*6.2831853;
        float profile=vVeil.y, under=smoothstep(.474,.527,profile);
        float radial=1.-abs(2.*profile-1.);
        float crease=angle*18.+.74*sin(radial*6.+angle*7.)+.32*sin(angle*13.+radial*13.);
        float ribs=pow(.5+.5*cos(crease),6.);
        float flecks=.5+.5*sin(angle*47.+radial*105.)*sin(angle*71.-radial*87.);
        float tip=smoothstep(.64,.99,radial);
        vec3 skin=mix(vec3(.28,.235,.25),vec3(.67,.48,.37),tip);
        skin*=.76+.14*sin(angle*5.)+.22*flecks+.13*ribs;
        vec3 gill=mix(vec3(.16,.27,.28),vec3(.49,.64,.57),.34+tip*.31+ribs*.25);
        diffuseColor.rgb*=mix(skin,gill,under);
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float pulse=.86+.14*sin(uFungalTime*.72+vColonyPhase-radial*4.6);
        float frequencyFade=1.-smoothstep(.22,1.6,fwidth(crease));
        totalEmissiveRadiance+=vec3(.17,.42,.38)*ribs*frequencyFade*under*tip*pulse*.28;
        ${livingSignal?`
          float gills=.14+.18*tip+.95*ribs*frequencyFade*under;
          totalEmissiveRadiance+=vec3(.35,.62,.54)*vLivingVeil.x*gills
            +vec3(.25,.38,.34)*vLivingVeil.y*ribs*frequencyFade*under*.12;
        `:''}
      `);
  };
  capMaterial.customProgramCacheKey = () => livingSignal?'rainforest-veil-gills-signal':'rainforest-veil-gills';
  const caps = new THREE.InstancedMesh(capGeometry(), capMaterial, colonies.length);
  const stems = new THREE.InstancedMesh(tissueGeometry(),
    new THREE.MeshStandardMaterial({color:'#636c65', roughness:.78}), colonies.length);
  const paths = TRAIL_ROUTES.flatMap(route => trailCurve(route).getSpacedPoints(80));
  const feet = ARCH_PLACEMENTS.flatMap(architecturalFootPositions);
  const pose = new THREE.Object3D(), tint = new THREE.Color();
  const colliders: {x: number; z: number; r: number; height: number}[] = [];
  for (const [i, [x, z, size]] of colonies.entries()) {
    if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 4 || inCanopySpring(x, z, 1.03)) continue;
    if (PLACES.some(place => Math.hypot(x - place.x, z - place.z) < place.radius + size)) continue;
    if (feet.some(foot => Math.hypot(x - foot.x, z - foot.z) < 2.45)) continue;
    if (paths.some(point => Math.hypot(x - point.x, z - point.z) < 1.85 + size * .75)) continue;
    const y = height(x, z);
    pose.position.set(x, y, z);
    pose.rotation.y = i * 2.39996;
    pose.scale.set(size, size, size);
    pose.updateMatrix();
    const index = colliders.length;
    caps.setMatrixAt(index, pose.matrix);
    stems.setMatrixAt(index, pose.matrix);
    caps.setColorAt(index, tint.set(i < 3 ? '#b49a9f' : i < 9 ? '#b7b2a0' : '#c3a27e'));
    colliders.push({x, z, r: .24 * size, height: y + 2.25 * size});
  }
  caps.count = stems.count = colliders.length;
  caps.receiveShadow = stems.receiveShadow = true;
  caps.castShadow = true;
  root.add(caps, stems);
  return {root, colliders};
}
