import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {MOUNTAIN_STREAMS,RIVER_FORKS,riverBankDistance} from './terrain';
import {createForestVisibility} from './forest-visibility';

type Clock = {value: number};
type Stream = typeof MOUNTAIN_STREAMS[number];
type SampleHeight = (x: number, z: number) => number;
type Spray = {x: number; y: number; z: number; width: number; seed: number};
type WaterCourse = (t:number)=>{x:number;z:number;width:number};
const RIVER_RIPPLE_COUNT = 4;
const RIVER_RIPPLE_LIFE = 1.45;
type RiverRipples = { drops: {value: THREE.Vector4[]}; until: Clock };

function mountainSampler(geometry: THREE.BufferGeometry): SampleHeight {
  const vertices = geometry.getAttribute('position');
  const rows = Math.round(Math.sqrt(vertices.count));
  const initial = vertices.getX(0);
  const pitch = vertices.getX(1) - initial;
  return (x, z) => {
    const column = (x - initial) / pitch, row = (z - initial) / pitch;
    const i = Math.floor(column), j = Math.floor(row);
    const u = column - i, v = row - j, k = j * rows + i;
    const a = vertices.getY(k), b = vertices.getY(k + 1);
    const c = vertices.getY(k + rows), d = vertices.getY(k + rows + 1);
    // Use the same diagonal as the visible rock, including steep ledges.
    return u + v <= 1 ? a * (1 - u - v) + b * u + c * v
      : b * (1 - v) + c * (1 - u) + d * (u + v - 1);
  };
}

function waterfallAt([river, x0, z0, x1, z1, spread]: Stream, t: number) {
  // Two broad bends and a finer cross-current keep distant falls from reading
  // as perfectly straight white bars while retaining their authored mouths.
  const bend = Math.sin(Math.PI * t) * (3.9 * Math.sin(river * .73 + .8) + 3.7 * Math.sin(9*t+river));
  const cross = Math.sin(t * 7.6 + river) * 1.35;
  const x = THREE.MathUtils.lerp(x0, x1, t) + bend + cross;
  const z = THREE.MathUtils.lerp(z0, z1, t) + Math.sin(Math.PI * t) * Math.sin(river + .7) * 1.1;
  const crown = THREE.MathUtils.smoothstep(t, .14, .47);
  const fan = THREE.MathUtils.smoothstep(t, .61, .98);
  const width = spread * (.42 + crown * .34 + fan * .84 + Math.sin(t * 22 + river) * .12);
  return {x, z, width};
}

function buildWaterSurface(height: SampleHeight, clock: Clock, bank: boolean, courses: readonly WaterCourse[], ripples?: RiverRipples) {
  const positions: number[] = [], indices: number[] = [], uv: number[] = [], rapids: number[] = [];
  const columns = 9, length = 80;
  for (const course of courses) {
    const first = positions.length / 3;
    for (let row = 0; row <= length; row++) {
      const t = row / length;
      const {x, z, width} = course(t);
      const left = course(Math.max(0, t - .018));
      const right = course(Math.min(1, t + .018));
      const drop = height(left.x, left.z) - height(right.x, right.z);
      const strength = THREE.MathUtils.smoothstep(drop, .18, 3.8);
      for (let col = 0; col < columns; col++) {
        const u = col / (columns - 1);
        const edge = x + (2 * u - 1) * width * (bank ? 2 : 1);
        const swell = .12 * Math.sin(Math.PI * u) * strength;
        positions.push(edge, height(edge, z) + (bank ? .20 : .42 + swell), z);
        uv.push(u, t);
        rapids.push(strength);
        if (row && col) {
          const k = first + row * columns + col;
          indices.push(k - columns - 1, k - 1, k - columns, k - columns, k - 1, k);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('aRapids', new THREE.Float32BufferAttribute(rapids, 1));
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({side: THREE.DoubleSide, transparent: true, depthWrite: false});
  material.onBeforeCompile = shader => {
    shader.uniforms.uStreamTime = clock;
    if (ripples) {
      shader.uniforms.uRiverFootfalls = ripples.drops;
      shader.uniforms.uRiverRipplesUntil = ripples.until;
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWaterUv; varying float vRapids; varying vec3 vWaterWorld; attribute float aRapids;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvWaterUv = uv; vRapids = aRapids; vWaterWorld = (modelMatrix * vec4(position, 1.)).xyz;');
    if (ripples) shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRiverPoint;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRiverPoint = (modelMatrix * vec4(position, 1.)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vWaterUv; varying float vRapids; varying vec3 vWaterWorld; uniform float uStreamTime;
        ${ripples ? `varying vec2 vRiverPoint;
        uniform vec4 uRiverFootfalls[${RIVER_RIPPLE_COUNT}];
        uniform float uRiverRipplesUntil;` : ''}
      `)
      .replace('#include <color_fragment>', bank ? `#include <color_fragment>
        float lip = smoothstep(0., .15, vWaterUv.y) * (1. - smoothstep(.87, 1., vWaterUv.y));
        float brokenEdge = .9 + .10 * sin(vWaterUv.y * 46. + vWaterUv.x * 11.);
        float wet = pow(max(0., 1. - abs(2. * vWaterUv.x - 1.)), 1.25);
        diffuseColor.rgb = vec3(.035, .112, .102);
        diffuseColor.a *= lip * brokenEdge * wet * .66;
      ` : `#include <color_fragment>
        float t = vWaterUv.y, u = vWaterUv.x;
        float lip = smoothstep(${ripples ? '0., .045' : '.07, .31'}, t) * (1. - smoothstep(.921, 1., t));
        float channel = abs(2. * u - 1.);
        float swing = sin(t * 23. + uStreamTime * .48) * .054 + sin(t * 51.) * .025;
        float wideVein = 1. - smoothstep(.04, .24, abs(u - .33 - swing));
        float narrowVein = 1. - smoothstep(.015, .13, abs(u - .71 + swing*.77));
        float flow = t * 20. - uStreamTime * (4.1 + vRapids * 2.);
        float filament = .5 + .5 * sin((u + swing) * 72. + sin(flow * .62));
        float sheet = .5 + .5 * sin(flow + sin(u * 19. + flow * .35) * 1.52);
        float falling = (wideVein*.88+narrowVein*.63) * (.52 + .48*vRapids);
        float bubbles = smoothstep(.68,.94,sheet*filament) * vRapids;
        float foam = clamp(falling * (.37+.31*sheet+.17*filament) + bubbles*.31 + .12*smoothstep(.7,.94,t), 0.,1.);
        ${ripples ? `
        if (uStreamTime < uRiverRipplesUntil) {
          float contactFoam = 0.;
          for (int i = 0; i < ${RIVER_RIPPLE_COUNT}; i++) {
            vec4 footfall = uRiverFootfalls[i];
            float age = uStreamTime - footfall.z;
            if (age >= 0. && age < ${RIVER_RIPPLE_LIFE} && footfall.w > 0.) {
              vec2 offset = vRiverPoint - footfall.xy - vec2(0., .57 * age);
              float ring = abs(length(offset) - (.045 + .94 * age));
              float crest = 1. - smoothstep(.026, .098, ring);
              contactFoam += crest * footfall.w * (1. - smoothstep(.16, ${RIVER_RIPPLE_LIFE}, age));
            }
          }
          foam = clamp(foam + .58 * contactFoam, 0., 1.);
        }
        ` : ''}
        // The streams are unlit, so the surface has to carry its own sky. A
        // grazing view picks up the bright valley air; looking down shows the
        // dark, deep channel under the foam.
        vec3 waterSight=normalize(cameraPosition-vWaterWorld);
        float waterGrazing=1.-clamp(waterSight.y,0.,1.);
        float waterFresnel=.05+.60*pow(waterGrazing,3.2);
        vec3 waterBody=mix(vec3(.036,.22,.205),vec3(.018,.13,.165),smoothstep(0.,1.,channel));
        vec3 waterSky=mix(vec3(.42,.71,.78),vec3(.86,.92,.86),pow(waterGrazing,1.6));
        diffuseColor.rgb=mix(waterBody,waterSky,waterFresnel);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.94,1.19,1.12),foam);
        diffuseColor.a *= lip * (1. - smoothstep(.70,.995,channel)) * (.67+.32*foam);
      `);
  };
  material.customProgramCacheKey = () => bank ? 'mountain-wet-rock' : ripples ? 'river-contact-ribbons' : 'mountain-cascade-ribbons';
  const surface = new THREE.Mesh(geometry, material);
  surface.name = bank ? 'WetWatercourseBanks' : 'MountainStreams';
  surface.renderOrder = bank ? 1 : 2;
  return surface;
}

function buildSpray(height: SampleHeight, clock: Clock) {
  const spray: Spray[] = [];
  const tiers = [.43, .71, .89];
  for (const stream of MOUNTAIN_STREAMS) {
    for (const [tier, t] of tiers.entries()) {
      const anchor = waterfallAt(stream, t);
      for (let i = 0; i < 7; i++) {
        const seed = stream[0] * 3.49 + tier * 1.97 + i * 1.625;
        const x = anchor.x + Math.sin(seed * 3.13) * anchor.width * (1.16 + tier * .22);
        const z = anchor.z + 1.1 + Math.cos(seed * 2.7) * 2.4;
        spray.push({x, z, y: height(x, z) + .7 + .57 * i, width: anchor.width * (1.03 + tier * .22), seed});
      }
    }
  }
  const geometry = new THREE.PlaneGeometry(2, 2);
  geometry.setAttribute('aSpraySeed', new THREE.InstancedBufferAttribute(Float32Array.from(spray, puff => puff.seed), 1));
  const material = new THREE.MeshBasicMaterial({transparent: true, depthWrite: false, color: '#d1f4e2'});
  material.onBeforeCompile = shader => {
    shader.uniforms.uSprayTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSpraySeed; varying vec2 vSprayUv; varying float vSprayAge; varying float vSpraySeed; uniform float uSprayTime;')
      .replace('#include <project_vertex>', `
        vSprayUv = position.xy;
        vSpraySeed = aSpraySeed;
        float age = fract(uSprayTime * (.17 + .03 * sin(aSpraySeed)) + aSpraySeed * .38);
        vSprayAge = age;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0.,0.,0.,1.);
        vec2 size = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        mvPosition.xy += position.xy * size * (.72 + age*.55);
        mvPosition.xy += vec2(sin(aSpraySeed*3.2) * age * size.x * .84, age * size.y * 1.46);
        gl_Position = projectionMatrix * mvPosition;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSprayUv; varying float vSprayAge; varying float vSpraySeed;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 q = vSprayUv;
        q.y += .15*sin(q.x*5.+vSpraySeed) + .09*cos(q.y*7.-vSpraySeed);
        float shape = max(0.,1.-dot(q,q));
        float fibers = .69+.19*sin(q.x*11.+q.y*7.+vSpraySeed)+.12*cos(q.x*7.-q.y*12.);
        float fade = smoothstep(0.,.20,vSprayAge)*(1.-smoothstep(.42,1.,vSprayAge));
        diffuseColor.a *= shape*shape * fibers * fade * .25;
      `);
  };
  material.customProgramCacheKey = () => 'waterfall-spray-volume';
  const mist = new THREE.InstancedMesh(geometry, material, spray.length);
  const point = new THREE.Object3D();
  spray.forEach((puff, i) => {
    point.position.set(puff.x, puff.y, puff.z);
    point.scale.set(puff.width, puff.width * .47, 1);
    point.updateMatrix();
    mist.setMatrixAt(i, point.matrix);
  });
  mist.computeBoundingSphere();
  mist.boundingSphere!.radius += 12;
  mist.name = 'WaterfallSpray';
  mist.renderOrder = 3;
  return mist;
}

export function shelfTreeGeometry(distant = false) {
  const positions: number[] = [], indices: number[] = [], colors: number[] = [], uv: number[] = [];
  const add = (x: number, y: number, z: number, r: number, g: number, b: number) => {
    positions.push(x, y, z);
    colors.push(r, g, b);
  };
  for (let side = 0; side < 6; side++) {
    const angle = side * Math.PI / 3;
    const x = Math.cos(angle), z = Math.sin(angle);
    add(x * .125, -.21, z * .125, .27, .28, .23);
    add(x * .05 + .09, 1.17, z * .05, .36, .40, .31);
    uv.push(-1,0,-1,0);
    const next = (side + 1) % 6 * 2, root = side * 2;
    indices.push(root, next, root + 1, next, next + 1, root + 1);
  }
  for (let branch = 0; branch < (distant ? 7 : 13); branch++) {
    const root = positions.length / 3;
    const angle = branch * 2.39996 + .19 * Math.sin(branch * 3.1), x = Math.cos(angle), z = Math.sin(angle);
    const short = branch >= 8;
    const reach = (short ? .62 : 1.08) + .18 * Math.sin(branch * 5.54) + .06 * Math.sin(branch * 11.7);
    const rise = (short ? 1.27 : 1.10) + .11 * Math.cos(branch * 2.37);
    for (let row = 0; row <= (distant ? 2 : 4); row++) {
      const t = row / (distant ? 2 : 4);
      const width = Math.sin(Math.PI * t) * (short ? .24 : .29);
      const arch = .24 * Math.sin(Math.PI * t) - t * t * (short ? .33 : .53);
      for (let col = 0; col < 3; col++) {
        const spread = (col - 1) * width;
        const stem = reach * t;
        const light = .65 + .25 * t + .11 * (col === 1 ? 1 : 0);
        uv.push(col*.5,t);
        add(.09 + x * stem - z * spread, rise + arch - Math.abs(spread) * .44,
          z * stem + x * spread, light * .93, light, light * .86);
        if (row && col) {
          const k = root + row * 3 + col;
          indices.push(k - 4, k - 1, k - 3, k - 3, k - 1, k);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildFoothillTreeGeometry(distant = false) {
  const parts: THREE.BufferGeometry[] = [];
  const color = new THREE.Color();
  const bark = new THREE.Color('#6a5543'), cambium = new THREE.Color('#907b5c');
  const shadow = new THREE.Color('#24583d'), leaf = new THREE.Color('#589651'), shoot = new THREE.Color('#8ab55c');
  function wood(path: THREE.Curve<THREE.Vector3>, rings: number, sides: number, base: number, end: number) {
    if (distant) {
      rings = Math.ceil(rings / 2);
      sides = Math.ceil(sides / 2);
    }
    const geometry = new THREE.TubeGeometry(path,rings,1,sides,false);
    // Negative U distinguishes the wood from the blades in the shared draw.
    geometry.getAttribute('uv').array.fill(-1);
    const vertices = geometry.getAttribute('position');
    const shades = new Float32Array(vertices.count*3);
    const radial = new THREE.Vector3();
    for (let row=0;row<=rings;row++) {
      const t = row/rings;
      const center = path.getPointAt(t);
      const radius = THREE.MathUtils.lerp(base,end,t**.71);
      for (let column=0;column<=sides;column++) {
        const i = row*(sides+1)+column;
        const angle = column/sides*Math.PI*2;
        const grain = Math.cos(3*angle+t*.78)*.61 + Math.cos(7*angle-t*1.58)*.39;
        const contour = radius*(1+.20*grain+.24*(1-t)**7);
        radial.fromBufferAttribute(vertices,i).sub(center).multiplyScalar(contour).add(center);
        vertices.setXYZ(i,radial.x,radial.y,radial.z);
        color.copy(bark).lerp(cambium,.41+.36*grain).multiplyScalar(.83+.23*t)
          .toArray(shades,i*3);
      }
    }
    geometry.setAttribute('color',new THREE.BufferAttribute(shades,3));
    parts.push(geometry);
  }

  const trunk = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-.09,-.33,.01),new THREE.Vector3(-.12,.34,-.035),
    new THREE.Vector3(.06,.89,-.12),new THREE.Vector3(.17,1.50,.07),
  ]);
  wood(trunk,16,11,.114,.018);
  for (let i=0;i<5;i++) {
    const angle = i*2.39996;
    const foot = new THREE.Vector3(Math.cos(angle)*.31,-.19,Math.sin(angle)*.29);
    const head = trunk.getPoint(.265-(i%2)*.016);
    const knee = head.clone().lerp(foot,.54).add(new THREE.Vector3(0,-.068,0));
    wood(new THREE.CatmullRomCurve3([head,knee,foot]),7,6,.051,.009);
  }
  for(let branch=0;branch<7;branch++) {
    const angle = branch*2.39996;
    const height = .72+branch*.139;
    const reach = .62-branch*.059+.11*Math.sin(2.9*branch);
    const x = .12+Math.cos(angle)*reach, z = Math.sin(angle)*reach;
    const tip = new THREE.Vector3(x,height,z);
    const fork = trunk.getPoint(.50+branch*.061);
    const bend = fork.clone().lerp(tip,.54).add(new THREE.Vector3(0,-.065,.019));
    wood(new THREE.CatmullRomCurve3([fork,bend,tip]),7,6,.046*(1.-branch*.081),.009);
    const positions: number[] = [], shades: number[] = [], uv: number[] = [], indices: number[] = [];
    for(let i=0;i<13;i++){
      const a = angle+i*2.39996+.19*Math.sin(i*5.73+branch);
      const dx = Math.cos(a), dz = Math.sin(a);
      const length = .39+.26*Math.sin(i*4.13+branch)**2;
      const start = i<8?.02:.19;
      const lift = .12+.11*Math.sin(i*3.7+branch)**2;
      const bend = Math.cos(i*3.31+branch*2.4);
      const droop = .06+.15*Math.sin(i*4.7)**2;
      const leafWidth = .075+.104*Math.cos(i*7.2)**2;
      const base = positions.length/3;
      const rows = distant ? 2 : 4;
      for(let row=0;row<=rows;row++){
        const t=row/rows;
        const reach=start+length*t;
        const arc=Math.sin(Math.PI*t);
        const width=leafWidth*Math.max(.025,arc**(.67+.18*bend))*(1.20-.43*t);
        for(let edge=-1;edge<=1;edge++){
          const side=bend*.11*t*t+edge*width*(1+.16*Math.sin(row*5.3+edge));
          const fold=width*(.24*Math.abs(edge)+.26*edge*bend)*arc;
          positions.push(x+dx*reach-dz*side,height+.11*i/13+arc*lift-t*t*droop-fold,z+dz*reach+dx*side);
          color.copy(shadow).lerp(leaf,.32+.64*t).lerp(shoot,i%4===0?.32:.05).multiplyScalar(edge===0?1.09:.84)
            .toArray(shades,shades.length);
          uv.push((edge+1)*.5,t);
          if(row&&edge>-1){
            const k=base+row*3+edge+1;
            indices.push(k-4,k-1,k-3,k-3,k-1,k);
          }
        }
      }
    }
    const crown = new THREE.BufferGeometry();
    crown.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    crown.setAttribute('color',new THREE.Float32BufferAttribute(shades,3));
    crown.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    crown.setIndex(indices);
    crown.computeVertexNormals();
    parts.push(crown);
  }
  const tree = mergeGeometries(parts);
  parts.forEach(part=>part.dispose());
  return tree;
}

function buildCliffCanopy(height: SampleHeight, basinHeight: SampleHeight, forestGeometry: THREE.BufferGeometry) {
  const material = new THREE.MeshStandardMaterial({roughness: .89, side: THREE.DoubleSide, vertexColors: true});
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCanopyWorld; varying vec3 vCanopyNormal; varying vec2 vBlade;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvCanopyNormal=normalize(mat3(modelMatrix*instanceMatrix)*objectNormal);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlade=uv; vCanopyWorld=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCanopyWorld; varying vec3 vCanopyNormal; varying vec2 vBlade;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float crownLight=smoothstep(-.16,.78,vCanopyNormal.y);
        float leafBreak=.5+.5*sin(vCanopyWorld.x*1.17+vCanopyWorld.z*1.83+sin(vCanopyWorld.y*.71));
        vec3 coolLeaf=mix(vec3(.012,.041,.033),vec3(.073,.21,.11),leafBreak);
        vec3 sunLeaf=mix(coolLeaf,vec3(.33,.49,.13),crownLight*leafBreak*.42);
        float side=abs(vBlade.x-.5)*2.;
        float vein=vBlade.y*10.-side*(.60+.49*side);
        float detail=1.-smoothstep(.12,.54,fwidth(vein));
        if(vBlade.x>=0.){
          float midrib=(1.-smoothstep(.015,.083,side))*(1.-vBlade.y);
          float blades=.5+.5*sin(6.283*vein);
          float mottle=.5+.5*sin(vBlade.x*21.+sin(vBlade.y*12.))*sin(vBlade.y*27.-side*9.);
          diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.67,.95,1.27),sunLeaf,.24)*(.42+.51*leafBreak);
          diffuseColor.rgb*=.94+.15*mottle+detail*(.27*mottle+.32*blades-.31);
          diffuseColor.rgb+=vec3(.086,.114,.032)*detail*midrib;
        }else diffuseColor.rgb*=.51+.25*leafBreak;
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor=mix(.72,.94,1.-crownLight*.55);
      `);
  };
  material.customProgramCacheKey = () => 'waterfall-canopy-blades';
  const geometry = shelfTreeGeometry();
  const distantGeometry = shelfTreeGeometry(true);
  const cliffSamples = [61,61,32,32,16,16,16], rimSamples = 176;
  const capacity = rimSamples + 2*cliffSamples.reduce((total,count)=>total+count,0);
  const canopy = new THREE.InstancedMesh(geometry,material,capacity);
  const distantCanopy = new THREE.InstancedMesh(distantGeometry,material,capacity);
  distantCanopy.name = 'DistantWaterfallCliffCanopy';
  distantCanopy.count = 0;
  distantCanopy.frustumCulled = false;
  const point = new THREE.Object3D();
  const palette = ['#264939', '#2a5b43', '#396b48', '#205a46', '#446f3e'].map(color => new THREE.Color(color));
  const color = new THREE.Color();
  let seed = 0x3c66a3, seen = 0;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const plant = (tint: THREE.Color) => {
    point.updateMatrix();
    canopy.setMatrixAt(seen, point.matrix);
    canopy.setColorAt(seen++, tint);
  };
  for (const stream of MOUNTAIN_STREAMS) {
    for (const side of [-1, 1]) {
      const samples=cliffSamples[stream[0]];
      for (let index = 0; index < samples; index++) {
        const t = .17 + .76 * random() ** .62;
        const center = waterfallAt(stream, t);
        const spread = center.width * 1.8 + 3.5 + random() ** .9 * (18. + 9. * Math.sin(t * 6 + side));
        const x = center.x + side * spread;
        const z = center.z + (random() - .5) * 12.;
        const y = height(x, z);
        if (y < 6) continue;
        const slope = Math.max(Math.abs(height(x + 1, z) - y), Math.abs(height(x, z + 1) - y));
        if (slope > 1.75) continue;
        const size = (1.36 + 2.68 * random() ** 1.52) * (1 - .29 * THREE.MathUtils.smoothstep(y, 24, 45));
        point.position.set(x, y - .04, z);
        point.rotation.set(.12 * Math.sin(index), random() * Math.PI * 2, -.13 * Math.cos(index));
        point.scale.set(size, size * (.68 + random() * .38), size * (.79 + random() * .29));
        plant(color.copy(palette[Math.floor(random() * palette.length)]).multiplyScalar(.78 + random() * .39));
      }
    }
  }
  // Reuse the waterfall canopy on exposed ledges, leaving the falls open.
  for (let i=0;i<rimSamples;i++) {
    const angle = (i+random())/rimSamples*2*Math.PI;
    const radius = 56 + 12*random();
    const x = Math.cos(angle)*radius, z = Math.sin(angle)*radius;
    if (riverBankDistance(x,z)<1) continue;
    const y = basinHeight(x,z), size = 1.1+2.6*random()**2;
    point.position.set(x,y-.14,z);
    point.rotation.set(.15*Math.sin(i),angle*6,.21*Math.cos(i));
    point.scale.set(size*1.35,size*.95,size*1.16);
    plant(color.copy(palette[i%palette.length]).multiplyScalar(.9+random()*.61));
  }
  canopy.count = seen;
  canopy.name = 'WaterfallCliffCanopy';

  const slopeForest = new THREE.Group();
  slopeForest.name = 'FoothillForest';
  const slopes = ['#739e8d','#9cb86c','#aeb692','#78a594','#c5cd98'].map(tint=>new THREE.Color(tint));
  const sectorCount = 8, samplesPerSector = 42;
  const trees = new THREE.InstancedMesh(forestGeometry,material,sectorCount*samplesPerSector);
  trees.name = 'FoothillTrees';
  let placed = 0;
  for (let sector=0;sector<sectorCount;sector++) {
    for (let i=0;i<samplesPerSector;i++) {
      const angle = (sector+random())/sectorCount*2*Math.PI;
      const radius = 47+random()**1.33*65;
      const x = Math.cos(angle)*radius, z = Math.sin(angle)*radius;
      const basin = basinHeight(x,z);
      const y = Math.max(height(x,z),Number.isFinite(basin)?basin:-Infinity);
      const drift = Math.sin(.27*x+.2*z)*Math.cos(.16*z);
      if (drift < -.53 || y>32 || riverBankDistance(x,z)<1.9 || MOUNTAIN_STREAMS.some(stream => {
        const t = (z-stream[2])/(stream[4]-stream[2]);
        return t>=0 && t<=1 && Math.abs(x-waterfallAt(stream,t).x)<4.0;
      })) continue;
      const scale = 2.6+4.2*random()**1.84;
      point.position.set(x,y-.21,z);
      point.rotation.set(.07*Math.sin(i),random()*2*Math.PI,.12*Math.cos(i));
      point.scale.set(scale*(.86+random()*.34),scale*(.93+random()*.36),scale*(.76+random()*.37));
      point.updateMatrix();
      trees.setMatrixAt(placed,point.matrix);
      trees.setColorAt(placed++,color.copy(slopes[i%slopes.length]).multiplyScalar(.82+random()*.45));
    }
  }
  trees.count = placed;
  const distantTrees = new THREE.InstancedMesh(buildFoothillTreeGeometry(true), material, placed);
  distantTrees.name = 'DistantFoothillTrees';
  distantTrees.count = 0;
  distantTrees.frustumCulled = false; // Shares the conservative bounds and selection of FoothillTrees.
  slopeForest.add(trees,distantTrees,canopy,distantCanopy);
  const visibleTrees = createForestVisibility(trees,distantTrees);
  const visibleCliffs = createForestVisibility(canopy,distantCanopy);
  return {root:slopeForest, material, prepareView(camera:THREE.Camera, arrivalRasterHeight=0) {
    visibleTrees(camera,arrivalRasterHeight);
    visibleCliffs(camera,arrivalRasterHeight);
  }};
}

export function buildMountainWater(
  ground: THREE.BufferGeometry, clock: Clock, basinHeight: SampleHeight,
  foothill = buildFoothillTreeGeometry(),
) {
  const height = mountainSampler(ground);
  const falls = new THREE.Group();
  falls.name = 'NorthernWaterfalls';
  const courses=MOUNTAIN_STREAMS.map(stream=>(t:number)=>waterfallAt(stream,t));
  const forkHeight=(x:number,z:number)=>Math.max(height(x,z),basinHeight(x,z));
  const ripples: RiverRipples = {
    drops: {value: Array.from({length: RIVER_RIPPLE_COUNT}, () => new THREE.Vector4(0, 0, -10, 0))},
    until: {value: -10},
  };
  let nextRipple = 0;
  // Both branches share a single draw for the flow and one for the wet banks.
  const fork=buildWaterSurface(forkHeight,clock,false,RIVER_FORKS,ripples);
  const banks=buildWaterSurface(forkHeight,clock,true,RIVER_FORKS);
  fork.name='NorthForkRiver';banks.name='NorthForkBanks';
  const forest = buildCliffCanopy(height,basinHeight,foothill);
  falls.add(forest.root,buildWaterSurface(height,clock,true,courses),
    buildWaterSurface(height,clock,false,courses),buildSpray(height,clock),banks,fork);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, .68);
  const hits: THREE.Intersection[] = [];
  function footfall(foot: THREE.Vector3, time: number) {
    if (riverBankDistance(foot.x, foot.z) > .08) return false;
    // Use the same two triangles drawn at this position and reject water
    // beneath a raised foot or the nearly transparent end and edge of a ribbon.
    fork.updateWorldMatrix(true, false);
    ray.ray.origin.set(foot.x, foot.y + .62, foot.z);
    hits.length = 0;
    const hit = ray.intersectObject(fork, false, hits)[0];
    const uv = hit?.uv;
    if (!uv || uv.y < .014 || uv.y > .975 || Math.abs(2 * uv.x - 1) > .936) return false;
    const strength = THREE.MathUtils.lerp(.54, 1, THREE.MathUtils.smoothstep(hit.point.y - foot.y, 0, .33));
    ripples.drops.value[nextRipple].set(foot.x, foot.z, time, strength);
    ripples.until.value = time + RIVER_RIPPLE_LIFE;
    nextRipple = (nextRipple + 1) % RIVER_RIPPLE_COUNT;
    return true;
  }
  return {root: falls, footfall, prepareView:forest.prepareView, canopyMaterial:forest.material};
}
