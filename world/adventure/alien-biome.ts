import * as THREE from 'three';
import {createExplorerSightline} from './explorer-sightline';
import {ARCH_PLACEMENTS, architecturalFootPositions} from './architectural-layout';
import {TRAIL_ROUTES, trailCurve} from './stone-trails';
import {createTrailNeighborhood} from './trail-neighborhood';
import {buildMountainWater} from './mountain-water';
import {buildCanopySprings} from './canopy-springs';
import {buildSpringCascade} from './spring-cascade';
import {buildSkyGardens,prepareSkyGardens} from './sky-gardens';
import {buildGlassFanFerns} from './glass-fan-ferns';
import {createCanopyGrazers,type GrazerObstacle} from './canopy-grazer';
import {buildForestLight,forestBounceFragment,forestBounceVertex} from './forest-light';
import {buildVeilFungi} from './veil-fungi';
import {buildSkyRays} from './sky-rays';
import {buildBankSkippers,buildRiverSwifts} from './river-wildlife';
import {makeBarkMaterial,type RainforestSurfaces} from './rainforest-materials';
import {catchReturnWave,type ReturnWave} from './return-broadcast';
import type {LivingSignal} from './living-signal';
import type {PreparedLandscape} from './landscape-buffers';
import {ARRIVAL_SPRING, inCanopySpring, NORTH_LAGOON, PLACES, RAINFOREST_GROVES, riverBankDistance, SPAWN, springDistance} from './terrain';

type HeightAt = (x: number, z: number) => number;
const TAU = Math.PI * 2;
// A damp moss palette keeps the rainforest coherent while retaining warm
// flower accents for navigation and scale.
const leaves = ['#35634a', '#4d7650', '#71815a', '#87936a', '#3d6f60', '#527b63'].map(tone => new THREE.Color(tone));
const petals = ['#b77d62', '#9f6e80', '#8c7f9d', '#789b98', '#b08d60'];

const vegetationLayers = ['bark', 'crowns', 'blossoms'] as const;
type VegetationLayer = typeof vegetationLayers[number];
type CanopyPatch = Record<VegetationLayer, Surface>;

export type PreparedVegetation<Geometry = THREE.BufferGeometry> = {
  patches: {key: string; layer: VegetationLayer; geometry: Geometry; fullIndexCount?: number}[];
  colliders: {x: number; z: number; r: number; height: number}[];
  insects: {x: number; z: number; y: number; r: number; phase: number; size: number}[];
};


class Surface {
  positions: number[] = [];
  colors: number[] = [];
  uv: number[] = [];
  indices: number[] = [];
  seams: [number,number][] = [];
  readonly distantIndices?: number[];
  constructor(distant = false) {
    if (distant) this.distantIndices = [];
  }
  vertex(point: THREE.Vector3, color: THREE.Color, u = 0, v = 0) {
    const i = this.positions.length / 3;
    this.positions.push(point.x, point.y, point.z);
    this.colors.push(color.r, color.g, color.b);
    this.uv.push(u, v);
    return i;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.indices.push(a, b, c, b, d, c);
  }
  fixedFaces(...indices: number[]) {
    this.indices.push(...indices);
    this.distantIndices?.push(...indices);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    // Write both detail levels once. Normals are computed from the original
    // faces, so append the distant indices only after that pass.
    const far = this.distantIndices && this.distantIndices.length < this.indices.length ? this.distantIndices : undefined;
    const total = this.indices.length + (far?.length ?? 0);
    const Type = this.positions.length / 3 >= 65535 ? Uint32Array : Uint16Array;
    const indices = new Type(total);
    indices.set(this.indices);
    g.setIndex(new THREE.BufferAttribute(indices.subarray(0, this.indices.length), 1));
    g.computeVertexNormals();
    // Tube UVs need duplicate vertices at the wrap seam. Share their shading
    // normals so the separation stays invisible on old-growth trunks.
    const normal = g.getAttribute('normal');
    const smoothed = new THREE.Vector3(), other = new THREE.Vector3();
    for (const [first,last] of this.seams) {
      smoothed.fromBufferAttribute(normal,first).add(other.fromBufferAttribute(normal,last)).normalize();
      normal.setXYZ(first,smoothed.x,smoothed.y,smoothed.z);
      normal.setXYZ(last,smoothed.x,smoothed.y,smoothed.z);
    }
    if (far?.length) {
      indices.set(far, this.indices.length);
      g.setIndex(new THREE.BufferAttribute(indices,1));
      g.setDrawRange(0, this.indices.length);
    }
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const broadLeafProfile = [-1, -.87, -.47, -.09, 0, .09, .47, .87, 1];
const leafProfile = [-1, -.5, 0, .5, 1];

function leaf(mesh: Surface, root: THREE.Vector3, angle: number, length: number, width: number, lift: number, fall: number, color: THREE.Color, rows = 12) {
  const start = mesh.positions.length / 3;
  // Only the broad blades on the camera side of the arrival beds need
  // both skins. Smaller blades keep their original silhouette and LOD.
  const fleshy = width > .115 && width > length*.13 && root.y < 2 && root.z > SPAWN.z-1.7
    && Math.hypot(root.x-SPAWN.x, root.z-SPAWN.z) < 9.5;
  const profile = fleshy ? broadLeafProfile : leafProfile;
  const columns = profile.length - 1;
  if (fleshy) rows = Math.max(rows,12);
  const along = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
  const across = new THREE.Vector3(-along.z, 0, along.x);
  const tint = new THREE.Color();
  const bend = Math.sin(root.x*3.32 + root.z*.79 + angle*7);
  const twist = Math.cos(root.x*.79 - root.z*1.84 + angle*4.1);
  const point = new THREE.Vector3();
  const pigment = .91+.08*Math.sin(root.x*.87+root.z*.42+angle*3);
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    const fullness = Math.sin(Math.PI*t) ** (.69 + .24*bend);
    const spread = Math.max(.008,fullness*(1.13-.29*t+.19*twist*(.5-t)));
    const shoulder = .12*Math.sin(t*10.6+angle) + .10*twist;
    const roll = .27*twist*Math.sin(t*4.2+bend) + .085*Math.sin(t*18+angle);
    for (let column = 0; column <= columns; column++) {
      const side = profile[column], u = (side+1)*.5;
      const lip = Math.cos(t*29+bend+side*1.7)*.054;
      const sweep = (.32*bend+.17*twist*t)*t*t + side*spread*(1+side*shoulder+lip);
      const p = point.copy(root).addScaledVector(along, length * t).addScaledVector(across, width*sweep);
      const curl = side*spread*roll;
      // Give wide leaves a stronger centre ridge so the foreground reads as
      // folded tissue with a lit rim instead of a flat colour card.
      const cupping = side*side*spread*(.52-.28*t+.14*bend);
      const ridge = (1-Math.abs(side))*spread*(.29-.08*t+.045*bend);
      p.y += Math.sin(t*Math.PI*.91)*lift - t*t*fall + width*(curl-cupping+ridge);
      if (fleshy) {
        const flank = Math.abs(side);
        const midrib = Math.max(0,1-flank/.14);
        const scallop = Math.sin(14*t+twist*2+side*.7);
        const rolledMargin = flank**4*(.19+.23*scallop);
        const secondaryRib = .06*Math.cos(26*t-3*flank+side*.45)*(1-midrib)*(1-flank);
        p.y += width*spread*(.25*midrib - .28*flank + .31*side*(t-.3)*twist + rolledMargin + secondaryRib);
      }
      tint.copy(color).multiplyScalar(pigment*(.52+.56*t+.13*(1-Math.abs(side))+.12*side*bend));
      mesh.vertex(p,tint,u,t);
    }
    if (row > 0) for (let column = 0; column < columns; column++) {
      const a = start + (row - 1) * (columns + 1) + column;
      const b = a + columns + 1;
      mesh.quad(a, a + 1, b, b + 1);
    }
  }
  // Retain the outline of large leaves. Small distant blades only need
  // alternate ribs to carry their curve, including the exact tip.
  const distant = mesh.distantIndices, middle = columns / 2;
  const stride = length < 1.35 && rows >= 6 ? 2 : 1;
  if (distant) for (let row = 0; row < rows; row += stride) {
    const a = start + row * (columns + 1), b = start + Math.min(row+stride, rows) * (columns+1);
    distant.push(a,a+middle,b,a+middle,b+middle,b, a+middle,a+columns,b+middle,a+columns,b+columns,b+middle);
  }
  if (!fleshy) return;

  // The underside meets the upper skin at the perimeter. Across the
  // midrib they separate, so a grazing view still shows a solid blade.
  const lower: number[] = [];
  const p = new THREE.Vector3();
  for (let row=0; row<=rows; row++) {
    const fullness = Math.sin(Math.PI*row/rows);
    for (let column=0; column<=columns; column++) {
      const i = row*profile.length+column, top = start+i;
      if (row===0 || row===rows || column===0 || column===columns) {
        lower.push(top);
      } else {
        const flank = Math.abs(profile[column]);
        p.fromArray(mesh.positions,top*3);
        p.y -= width*fullness*(.075+.19*Math.max(0,1-flank/.47))*(1-flank**3);
        tint.fromArray(mesh.colors,top*3).multiplyScalar(.83);
        lower.push(mesh.vertex(p,tint,(profile[column]+1)*.5,row/rows));
      }
      if (row && column) {
        const a = i-profile.length-1;
        mesh.quad(lower[a],lower[a+profile.length],lower[a+1],lower[i]);
      }
    }
  }
}

function stem(mesh: Surface, path: THREE.CatmullRomCurve3, base: number, tip: number, color: THREE.Color) {
  const start = mesh.positions.length / 3;
  const tint = new THREE.Color();
  const broad = base > .28;
  const length = path.getLength();
  const steps = broad ? THREE.MathUtils.clamp(Math.ceil(length*1.4),16,34) : 9;
  const sides = base > .8 ? 22 : broad ? 14 : 8;
  const wraps = Math.max(1, Math.round(TAU*(base*.71+tip*.29)));
  const barkOffset = path.points[0].x*.41+path.points[0].z*.19;
  const point = new THREE.Vector3();
  const frames = path.computeFrenetFrames(steps,false);
  for (let row = 0; row <= steps; row++) {
    const t = row / steps, p = path.getPointAt(t);
    for (let rib = 0; rib <= sides; rib++) {
      const u = rib / sides;
      const angle = u * TAU;
      const channels = .12*Math.cos(angle*5+t*3) + .087*Math.sin(angle*9-t*7);
      const flare = broad ? 1 + .24*(1-t)**7*(1+.6*Math.cos(angle*4)) : 1;
      const radius = THREE.MathUtils.lerp(base, tip, t ** .64) * (1 + channels) * flare;
      point.copy(p).addScaledVector(frames.normals[row], radius * Math.cos(angle))
        .addScaledVector(frames.binormals[row], radius * Math.sin(angle));
      mesh.vertex(point,tint.copy(color).multiplyScalar(.87+.11*Math.cos(angle*5+t*3)+.18*t),
        u*wraps+barkOffset,t*length*.94+barkOffset);
      if (row && rib) {
        const a = start + (row - 1) * (sides + 1) + rib - 1, b = a + sides + 1;
        mesh.quad(a, a + 1, b, b + 1);
      }
    }
    const first = start + row*(sides+1);
    mesh.seams.push([first,first+sides]);
  }
  // Reuse the full tube's normals and UV seam for the distant branch.
  // Keep the full circumference for the old-growth silhouettes.
  const stride = broad ? 1 : 2;
  if (mesh.distantIndices) for (let row=0; row<steps; row+=2) {
    const a=start+row*(sides+1), b=start+Math.min(row+2,steps)*(sides+1);
    for(let i=0; i<sides; i+=stride) {
      mesh.distantIndices.push(a+i,a+i+stride,b+i,a+i+stride,b+i+stride,b+i);
    }
  }
}

// Each cup uses an irregular, split rim, an iridescent throat and an upturned lip.
// These are solid world-space flowers with the same shadows and depth as the canopy.
function trumpet(mesh: Surface, origin: THREE.Vector3, angle: number, size: number, hanging: boolean, rim: THREE.Color) {
  const rows = 12, sides = size>.43?42:30, start = mesh.positions.length / 3;
  const throat = new THREE.Color(hanging ? '#587f72' : '#b27e69');
  const heart = new THREE.Color(hanging ? '#304c43' : '#554044');
  const tone = new THREE.Color();
  const p = new THREE.Vector3();
  for (let row = 0; row <= rows; row++) {
    const t = row/rows;
    for (let side = 0; side <= sides; side++) {
      const a = side/sides*TAU;
      const lobes = Math.cos(a*5);
      const lip = t**6;
      const radius = size*(.06+.24*t+.68*t**2.75+lip*.18*lobes)*(1+.083*Math.sin(a*3+angle));
      const y = size*(.82*t-.31*t**4+lip*(.19*lobes+.077*Math.cos(a*7)+.024*Math.sin(a*17.)));
      const x = Math.cos(a+angle)*radius, z = Math.sin(a+angle)*radius;
      p.set(origin.x+x+.25*t*size*Math.cos(angle),origin.y+(hanging?-y:y)+x*.21,origin.z+z);
      const vein = .89+.11*Math.cos(a*25 + 3.4*t)+.08*lobes*t;
      tone.copy(heart).lerp(throat,THREE.MathUtils.smoothstep(t,.04,.40))
        .lerp(rim,THREE.MathUtils.smoothstep(t,.31,.84)).multiplyScalar(vein);
      mesh.vertex(p,tone,side/sides,t);
      if (!row || !side) continue;
      const k = start+(row-1)*(sides+1)+side-1;
      mesh.quad(k,k+1,k+sides+1,k+sides+2);
    }
  }
  // Keep the full lobed lip and the ring of highlight below it. The deep
  // bowl still retains every angular sample and its original vertex normals.
  const distant = mesh.distantIndices;
  const rings = [0,2,4,6,8,9,10,11,12];
  if (distant) for (let ring = 1; ring < rings.length; ring++) {
    const a = start + rings[ring-1] * (sides+1);
    const b = start + rings[ring] * (sides+1);
    for (let side=0; side<sides; side++) {
      distant.push(a+side,a+side+1,b+side,a+side+1,b+side+1,b+side);
    }
  }
}

function fronds(mesh: Surface, origin: THREE.Vector3, phase: number, size: number, color: THREE.Color) {
  const ridge = color.clone().multiplyScalar(1.15), edge = color.clone().multiplyScalar(.72);
  for (let f=0; f<5; f++) {
    const a = phase+f*2.39996;
    const axis = new THREE.Vector3(Math.cos(a),0,Math.sin(a));
    const along = (t: number) => origin.clone().addScaledVector(axis,size*t)
      .add(new THREE.Vector3(0,size*(.60*Math.sin(t*Math.PI*.83)+.11*t),0));
    leaf(mesh,origin,a,size,.041*size,size*.63,.03*size,color,7);
    for (let i=1; i<=7; i++) {
      const t = i/8.3, tip = along(t);
      const length = size*(.37-.26*t);
      for (const side of [-1,1]) {
        const heading = a+side*(1.14-.32*t);
        const wing = new THREE.Vector3(Math.cos(heading),0,Math.sin(heading));
        const across = new THREE.Vector3(-wing.z,0,wing.x);
        const mid = tip.clone().addScaledVector(wing,length*.46).add(new THREE.Vector3(0,length*.12,0));
        const a0 = mesh.vertex(tip,color,.5,0);
        const a1 = mesh.vertex(mid.clone().addScaledVector(across,length*.16),edge,0,.46);
        const a2 = mesh.vertex(mid.clone().add(new THREE.Vector3(0,length*.055,0)),ridge,.5,.46);
        const a3 = mesh.vertex(mid.clone().addScaledVector(across,-length*.16),edge,1,.46);
        const a4 = mesh.vertex(tip.clone().addScaledVector(wing,length),color,.5,1);
        mesh.fixedFaces(a0,a1,a2,a0,a2,a3,a1,a4,a2,a2,a4,a3);
      }
    }
  }
}

// Large evergreen crowns are built around asymmetric, arching limbs. The
// outer fans face the sky, with smaller overlapping leaves under each limb.
function addEmergentTree(
  patch: CanopyPatch, root: THREE.Vector3, h: number, lean: number,
  height: HeightAt, clear: (x: number, z: number, margin: number) => boolean, random: () => number,
) {
  const {bark, crowns, blossoms} = patch;
  const wood = new THREE.Color('#a29378');
  const vine = new THREE.Color('#839659');
  const bud = new THREE.Color('#8da38b');
  const trunk = new THREE.CatmullRomCurve3([
    root.clone().add(new THREE.Vector3(0,-.25,0)),
    root.clone().add(new THREE.Vector3(-lean*.17,h*.28,-1.1)),
    root.clone().add(new THREE.Vector3(lean*.51,h*.60,-1.8)),
    root.clone().add(new THREE.Vector3(lean,h,-.6)),
  ]);
  stem(bark,trunk,h*.105,h*.012,wood);
  // The oldest tree at the arrival spring has two low buttresses. Their
  // ends share the wet-bank terrain so they disappear gradually into the soil.
  if (root.x === -12.9 && root.z === 19.8) {
    for (const [x,z] of [[-8.8,17.3],[-9.3,23.9]]) {
      const buttress = [
        trunk.getPoint(.15),
        new THREE.Vector3((root.x+x)*.5,height((root.x+x)*.5,(root.z+z)*.5)+.43,(root.z+z)*.5),
        new THREE.Vector3(x,height(x,z)-.18,z),
      ];
      stem(bark,new THREE.CatmullRomCurve3(buttress),.90,.069,wood);
    }
  }
  for (let i=0;i<8;i++) {
    const angle = i*2.39996+root.x*.29;
    const reach = h*(.18+.13*random());
    const dx = Math.cos(angle)*reach, dz = Math.sin(angle)*reach;
    const end = new THREE.Vector3(root.x+dx,0,root.z+dz);
    if (!clear(end.x,end.z,.42)) continue;
    end.y = height(end.x,end.z)-.14;
    const joint = root.clone().add(new THREE.Vector3(dx*.43,h*.067,dz*.43));
    stem(bark,new THREE.CatmullRomCurve3([trunk.getPoint(.26),joint,end]),h*.057,.056,wood);
    fronds(crowns,joint,angle,1.2+random(),leaves[i%leaves.length]);
  }
  for (let b=0;b<11;b++) {
    const angle = b*2.39996+root.z*.31+random()*.38;
    const axis = new THREE.Vector3(Math.cos(angle),0,Math.sin(angle));
    const across = new THREE.Vector3(-axis.z,0,axis.x);
    const at = trunk.getPoint(.43+.050*b);
    const reach = h*(.40+.24*random())*(1-b*.040);
    const bend = at.clone().addScaledVector(axis,reach*.48).add(new THREE.Vector3(0,-h*.04,0));
    const end = at.clone().addScaledVector(axis,reach).add(new THREE.Vector3(0,h*(.10+.07*random()),0));
    const limb = new THREE.CatmullRomCurve3([at,bend,end]);
    stem(bark,limb,h*(.045-b*.0025),.048,wood);
    for (let fan=0;fan<4;fan++) {
      const side = fan%2 ? -1 : 1;
      const junction = limb.getPoint(.44+.16*fan);
      const fork = junction.clone().addScaledVector(axis,reach*.20)
        .addScaledVector(across,reach*side*(.25+.12*random())).add(new THREE.Vector3(0,.42+random(),0));
      stem(bark,new THREE.CatmullRomCurve3([junction,junction.clone().lerp(fork,.55),fork]),h*.012,.017,wood);
      for (let f=0;f<8;f++) {
        const length = h*(.064+.102*random());
        leaf(crowns,fork.clone().lerp(junction,f*.045),angle+side*(.37+f*.43),length,length*(.16+.075*random()),
          length*(.16+.33*random()),length*(.13+.30*random()),leaves[(b+fan+f)%leaves.length],8);
      }
      if (b>6 || fan%2===0) continue;
      const length = h*(.14+.12*random());
      const tip = fork.clone().addScaledVector(across,.3*side).add(new THREE.Vector3(.17,-length,.2));
      const hanging = new THREE.CatmullRomCurve3([fork,fork.clone().lerp(tip,.4).addScaledVector(axis,-.33),tip]);
      stem(bark,hanging,.061,.010,vine);
      for (let i=0;i<10;i++) {
        const length = .28+.34*random();
        leaf(crowns,hanging.getPoint(.10+i*.091),angle+i*2.39996,length,length*.30,.075,length*.53,leaves[(i+b)%leaves.length],5);
      }
      if (fan===3) trumpet(blossoms,tip,angle,.30+.14*random(),true,bud);
    }
  }
}

function addFloweringTree(
  patch: CanopyPatch, root: THREE.Vector3, size: number, heading: number, height: HeightAt,
) {
  const {bark, crowns, blossoms} = patch;
  const wood = new THREE.Color('#beb098');
  const jade = new THREE.Color('#4f8061');
  const fern = new THREE.Color('#879765');
  const rose = new THREE.Color('#ad7c82');
  const gold = new THREE.Color('#c3a172');
  const axis = new THREE.Vector3(Math.cos(heading),0,Math.sin(heading));
  const up = new THREE.Vector3(0,1,0);
  const crown = root.clone().addScaledVector(axis,size*.23).addScaledVector(up,size);
  const trunk = new THREE.CatmullRomCurve3([
    root.clone().addScaledVector(up,-.2),
    root.clone().addScaledVector(axis,-size*.09).addScaledVector(up,size*.31),
    root.clone().addScaledVector(axis,size*.03).addScaledVector(up,size*.62),
    crown,
  ]);
  stem(bark,trunk,size*.085,size*.015,wood);
  for (let i=0;i<5;i++) {
    const angle=heading+i*2.39996;
    const x=root.x+size*.23*Math.cos(angle), z=root.z+size*.23*Math.sin(angle);
    const foot=new THREE.Vector3(x,height(x,z)-.16,z);
    const knee=trunk.getPoint(.16).lerp(foot,.55).addScaledVector(up,.35);
    stem(bark,new THREE.CatmullRomCurve3([trunk.getPoint(.26),knee,foot]),size*.034,.034,wood);
  }
  for (let i=0;i<9;i++) {
    const angle=heading+i*2.39996;
    const direction=new THREE.Vector3(Math.cos(angle),0,Math.sin(angle));
    const start=trunk.getPoint(.46+i*.055);
    const reach=size*(.37+.11*Math.sin(i*4.62));
    const bend=start.clone().addScaledVector(direction,reach*.52).addScaledVector(up,size*.14);
    const tip=bend.clone().addScaledVector(direction,reach*.48).addScaledVector(up,-size*(.10+.045*Math.sin(i)));
    const branch=new THREE.CatmullRomCurve3([start,bend,tip]);
    stem(bark,branch,size*(.028-i*.0017),.027,wood);
    // Narrow fans expose layers of blossom and sky between the old branches.
    for (let j=0;j<12;j++) {
      const root=branch.getPoint(.35+(j%6)*.124);
      const length=size*(.115+.065*Math.cos(j*3.11+i));
      leaf(crowns,root,angle+(j-6)*.46,length,length*.16,length*.23,length*.37,j%3===0?fern:jade,7);
    }
    for (let j=0;j<3;j++) {
      const anchor=branch.getPoint(.53+j*.206);
      const end=anchor.clone().addScaledVector(direction,.42+.17*j).addScaledVector(up,-size*(.27+.07*Math.cos(i*3.18+j*2.71)));
      end.y=Math.max(end.y,height(end.x,end.z)+2.06);
      const hanging=new THREE.CatmullRomCurve3([anchor,anchor.clone().lerp(end,.42).addScaledVector(direction,.36),end]);
      stem(bark,hanging,.030,.008,wood);
      for (let k=0;k<10;k++) {
        const t=(k+.65)/10.25, from=hanging.getPoint(t);
        const length=(.40+.19*Math.sin(i+j+k*3.21))*(1-.52*t);
        const direction=angle+k*2.39996;
        const pigment=(i+j+k)%5===0?gold:rose;
        leaf(blossoms,from,direction,length,length*.38,.055,length*.79,pigment,5);
        if (k%3===0) leaf(crowns,from,direction+1.8,length*1.3,length*.26,.069,length*.62,jade,5);
      }
      if ((i+j)%3===0) trumpet(blossoms,end,angle,.31,true,j%2===0?rose:gold);
    }
  }
}

function buildPollinators(count: number, clock: {value:number}) {
  const surface = new Surface();
  const amber = new THREE.Color('#ffc060'), jade = new THREE.Color('#55bca8');
  const ink = new THREE.Color('#4f6266'), edge = new THREE.Color('#ddd17e');
  const pose = new THREE.Vector3();
  for (const side of [-1,1]) {
    for (const [offset,width,length,color] of [[-.05,.96,.95,amber],[-.44,.75,.69,jade]] as const) {
      const base = surface.positions.length/3;
      for (let row=0;row<6;row++) {
        const t = row/5;
        const wing = Math.max(.034,Math.sin(Math.PI*t)**.72);
        for(let col=0;col<=4;col++){
          const across = col/4-.5;
          pose.set(side*t*width,wing*.11+across*.13,offset-.21*t+across*wing*length);
          surface.vertex(pose,col%4===0?edge:col===2&&row<3?ink:color,col/4,t);
          if(row&&col){
            const a=base+(row-1)*5+col-1;
            surface.quad(a,a+1,a+5,a+6);
          }
        }
      }
    }
  }
  stem(surface,new THREE.CatmullRomCurve3([
    new THREE.Vector3(0,0,-.56), new THREE.Vector3(0,-.037,-.20), new THREE.Vector3(0,.023,.29),
  ]),.059,.074,ink);
  const material = new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.58});
  material.onBeforeCompile = shader => {
    shader.uniforms.uWingTime=clock;
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nuniform float uWingTime;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        float id=float(gl_InstanceID);
        float beat = sin(uWingTime*15.+id*.91+1.6*sin(uWingTime*2.7+id))*.96+.28;
        transformed.y += abs(position.x)*sin(beat);
        transformed.x *= cos(beat);
      `);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb*.22;
      `);
  };
  material.customProgramCacheKey = () => 'rainforest-pollinator-wings';
  const insects = new THREE.InstancedMesh(surface.geometry(),material,count);
  insects.name = 'PollinatorSwarm';
  insects.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  insects.frustumCulled = false;
  return insects;
}

export function prepareAlienVegetation(height: HeightAt): PreparedVegetation {
  let state = 0x8b2921;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  // The largest trail exclusion radius is 3.5 m, inside one 4 m cell.
  const route = createTrailNeighborhood(TRAIL_ROUTES.flatMap(section => trailCurve(section).getSpacedPoints(100)), 4);
  const feet = ARCH_PLACEMENTS.flatMap(architecturalFootPositions);
  const openGround = (x: number, z: number, margin: number) =>
    Math.hypot(x,z-20) > 3.2 + margin &&
    !inCanopySpring(x,z) &&
    riverBankDistance(x,z)>margin+.6 &&
    PLACES.every(place => Math.hypot(x-place.x,z-place.z) > place.radius + margin) &&
    feet.every(foot => Math.hypot(x-foot.x,z-foot.z) > 2 + margin) &&
    route.nearestSquared(x,z) > (1.45 + margin) ** 2;
  const patches = new Map<string, CanopyPatch>();
  function vegetationAt(x: number, z: number) {
    const key = `${Math.floor(x / 12)},${Math.floor(z / 12)}`;
    let patch = patches.get(key);
    if (!patch) {
      patch = {bark: new Surface(true), crowns: new Surface(true), blossoms: new Surface(true)};
      patches.set(key, patch);
    }
    return patch;
  }
  const dark = new THREE.Color('#827b68');
  const moss = new THREE.Color('#7f9168');
  const jade = new THREE.Color('#4f8061');
  const lemon = new THREE.Color('#879765');
  const lanternColor = new THREE.Color('#7b9e93');
  const orchid = new THREE.Color('#9f7f91');
  const coral = new THREE.Color('#b27e69');
  const anchors = [
    [-13,14,10.4], [12,11,11], [-19,5,10.2], [20,-6,12.8], [-17,-4,11.5], [13,-17,9.5],
    [-11,-22,8.6], [28,5,8], [-29,5,8.8], [-23,-29,10.2], [14,-35,9.7], [-26,23,9.2], [21,26,9.8],
    [-38,-22,12.1], [37,-18,11.8], [-20,-42,10.3], [17,-47,9.7], [-37,8,9.4], [38,16,10.2],
    [-29,-43,11.3], [32,-36,12], [-34,35,9], [12,38,7.5],
    [-17,-10,12.3], [-36,-11,9.4], [32,-14,11.8], [-6.6,-23,10.8],
    [-24,0,13.4], [24,-5,12.8], [2,-42,12], [-7,-42,9.1],
  ];
  const colliders: PreparedVegetation['colliders'] = [];
  for (const [x,z,h] of anchors) {
    if (!openGround(x,z,1.5)) continue;
    const {bark, crowns, blossoms} = vegetationAt(x,z);
    const y = height(x,z);
    const base = new THREE.Vector3(x,y-.18,z);
    const oldGrowth = (x === -13 && z === 14) || (x === 12 && z === 11) || (x === -24 && z === 0) || (x === 20 && z === -6);
    const leanX = (random()-.5) * h * .52, leanZ = (random()-.5) * h * .34;
    const crown = new THREE.Vector3(x+leanX, y+h*(oldGrowth?1.24:1), z+leanZ);
    const trunk = new THREE.CatmullRomCurve3([
      base,new THREE.Vector3(x+leanX*.08,y+h*.28,z+leanZ*.18),
      new THREE.Vector3(x+leanX*.67-.7,y+h*.63,z+leanZ*.55),crown,
    ]);
    stem(bark,trunk,h*(oldGrowth?.104:.072),h*.016,dark);
    for (let r=0; r<(oldGrowth?6:3); r++) {
      const a = r*2.39996+.18*z;
      const reach = h*(oldGrowth?.29:.16)*(.74+random()*.42);
      const dx = Math.cos(a)*reach, dz = Math.sin(a)*reach;
      if (!openGround(x+dx,z+dz,.12)) continue;
      const edge = new THREE.Vector3(x+dx,height(x+dx,z+dz)-.12,z+dz);
      const shoulder = new THREE.Vector3(x+dx*.57,height(x+dx*.57,z+dz*.57)+.28,z+dz*.57);
      stem(bark,new THREE.CatmullRomCurve3([trunk.getPoint(.23),shoulder,edge]),h*.037,.032,dark);
      if (oldGrowth) fronds(crowns,shoulder.clone().add(new THREE.Vector3(0,-.14,0)),a,.76,r%2?jade:lemon);
    }
    for (let branch = 0; branch < 7; branch++) {
      const angle = branch * 2.39996 + random() * .59;
      const at = trunk.getPoint(.50+branch*.065);
      const span = h*(.19+random()*.19)*(oldGrowth?1.35:1);
      const tip = at.clone().add(new THREE.Vector3(Math.cos(angle), .28+random()*.19, Math.sin(angle)).multiplyScalar(span));
      const limb = new THREE.CatmullRomCurve3([at,at.clone().lerp(tip,.48).add(new THREE.Vector3(0,-.42,.17)),tip]);
      stem(bark,limb,h*.035,h*.005,dark);
      if (oldGrowth || branch%3 === 0) {
        for (let v=0;v<(oldGrowth?3:1);v++) {
          const attachment = limb.getPoint(.48+.19*v);
          const lower = attachment.clone().add(new THREE.Vector3(.32*Math.cos(angle+v),-h*(.15+.12*random()),.35*Math.sin(angle+v)));
          const hanging=new THREE.CatmullRomCurve3([attachment,attachment.clone().lerp(lower,.35).add(new THREE.Vector3(-.2,0,.22)),lower]);
          stem(bark,hanging,.059,.012,moss);
          for(let j=0;j<5;j++){
            const start=hanging.getPoint(.20+j*.14), size=.35+.13*Math.sin(j+angle);
            leaf(crowns,start,angle+j*2.39996,size,size*.22,.17,size*.48,j%2?jade:lemon,6);
          }
          if (oldGrowth && v!==1) trumpet(blossoms,lower,angle+v,.28+.20*random(),true,lanternColor);
        }
      }
      for (let f = 0; f < 16; f++) {
        const spread = angle+(f-8)*.28;
        const size = h*(.155+random()*.195);
        const origin = limb.getPoint(.55+.45*(f%5)/4);
        leaf(crowns,origin,spread,size,size*(.10+random()*.087),size*.22,size*(.19+random()*.27),leaves[(branch+f)%leaves.length],9);
      }
    }
    // An old, low bough over the landing shelf makes the hanging flowers
    // visible from the walking camera while leaving headroom on the path.
    if (x===12 && z===11) {
      const hook = new THREE.CatmullRomCurve3([
        trunk.getPoint(.39),new THREE.Vector3(10.0,y+6.3,9.6),
        new THREE.Vector3(7.4,y+6.5,8.05),new THREE.Vector3(5.0,y+5.8,7.3),
      ]);
      stem(bark,hook,.36,.044,dark);
      for (let j=0;j<7;j++) {
        const anchor=hook.getPoint(.28+j*.103);
        const tip=anchor.clone().add(new THREE.Vector3(-.24,-(1.45+1.27*Math.sin(j*2.4)**2),.30*Math.sin(j)));
        const vine=new THREE.CatmullRomCurve3([anchor,anchor.clone().lerp(tip,.6).add(new THREE.Vector3(.12,.04,-.10)),tip]);
        stem(bark,vine,.038,.009,moss);
        trumpet(blossoms,tip,j*2.4,.39+.10*Math.sin(j),true,lanternColor);
        for(let k=1;k<=4;k++){
          const stemAt=vine.getPoint(.34+k*.13);
          leaf(crowns,stemAt,j*.84+k*2.4,.26+.08*k,.087,.11,.17,k%2?jade:lemon,6);
        }
        for (let k=0;k<3;k++) leaf(crowns,anchor,j*.92+k*2.4,1.17,.17,.34,.43,k%2?jade:lemon,8);
      }
    }
    if (Math.hypot(x,z)<44) colliders.push({x,z,r:h*.065,height:y+h*.77});
  }
  for (const [cx, cz, radius] of RAINFOREST_GROVES) {
    const {bark, crowns, blossoms} = vegetationAt(cx,cz);
    const arrivalGrove = Math.hypot(cx-SPAWN.x,cz-SPAWN.z)<9;
    for (let i = 0; i < 15; i++) {
      const angle = random() * TAU, spread = radius * Math.sqrt(random());
      const x = cx + Math.cos(angle) * spread, z = cz + Math.sin(angle) * spread;
      if (!openGround(x,z,.16)) continue;
      const y = height(x,z);
      const origin = new THREE.Vector3(x,y+.12,z);
      const length = .65 + random() * 1.36;
      if (i%3 === 1) {
        fronds(crowns,origin,angle,length*(arrivalGrove?.68:.91),i%2?lemon:jade);
      } else for (let frond = 0; frond < 5; frond++) {
        const direction = angle + frond * 2.39996;
        const spread = length*(.59+.24*random()+frond*.05)*(arrivalGrove?.68:1);
        const width = spread*(.15+.07*random())*(arrivalGrove?.78:1);
        const lift = spread*(.48+.24*random());
        const fall = spread*(arrivalGrove?.18:.33);
        leaf(crowns,origin,direction,spread,width,lift,fall,leaves[(i+frond)%leaves.length],9);
      }
      if (i % 3 !== 0) continue;
      const flower = origin.clone().add(new THREE.Vector3(.13,.34+random()*.80,0));
      stem(bark,new THREE.CatmullRomCurve3([origin,origin.clone().lerp(flower,.52),flower]),.038,.013,dark);
      const tint = THREE.MathUtils.euclideanModulo(i+Math.floor(cz),petals.length);
      trumpet(blossoms,flower,angle,.21+random()*.24,false,new THREE.Color(petals[tint]));
    }
  }

  // Flower colonies use the approach shoulders and the exposed gaps between
  // stations. The same route / foundation exclusions keep them off interaction pads.
  const colonies = [
    [-3.7,18.3,1.4], [4.9,16.3,1.8], [-8.8,11,1.9], [8.7,11.7,1.35], [-7.4,-3.3,2.5],
    [13,2,2.2], [-16,-8.1,2.5], [17,-17.8,1.75], [-11,-30.5,2.6], [11.2,-31.3,2.4],
    [-28.6,-8.8,3], [32,-12,2.55], [21,-3,3.4], [2.2,-22.6,3.2], [-6.2,-22.5,2.8],
  ];
  for (const [cx,cz,r] of colonies) {
    const {bark,crowns,blossoms} = vegetationAt(cx,cz);
    const arrivalBank = Math.hypot(cx-SPAWN.x,cz-SPAWN.z)<10;
    for (let i=0;i<14;i++) {
      const a = i*2.39996, radius = r*Math.sqrt((i+.4)/14);
      const x = cx+Math.cos(a)*radius, z = cz+Math.sin(a)*radius;
      if (!openGround(x,z,.22)) continue;
      const base = new THREE.Vector3(x,height(x,z)+.045,z);
      const size = (.34+random()*.46)*(arrivalBank ? .76 : 1);
      if (i%2) {
        fronds(crowns,base,a,size*1.22,i%4===1?jade:lemon);
        continue;
      }
      const top = base.clone().add(new THREE.Vector3(Math.cos(a)*size*.34,.30+size*.64,Math.sin(a)*size*.34));
      stem(bark,new THREE.CatmullRomCurve3([base,base.clone().lerp(top,.50).add(new THREE.Vector3(.10,0,.07)),top]),size*.090,size*.027,moss);
      trumpet(blossoms,top,a,size,false,cx<0?orchid:coral);
      for (let j=0;j<3;j++) leaf(crowns,base,a+j*2.39996,size*1.21,size*.22,size*.62,size*.15,j%2?jade:lemon,7);
    }
  }
  const emergentTrees = [
    [-12.9,19.8,22.5,3.5], [16.4,14.1,25.2,-3.7],
    [-19.6,-4.4,26,3.4], [17.1,-12.4,20.7,1.8],
    [-8.3,-34.1,18.1,-4.0], [33.9,-5.8,23.4,-2.3],
  ] as const;
  for (const [x,z,h,lean] of emergentTrees) {
    if (!openGround(x,z,2.05)) continue;
    const y = height(x,z);
    addEmergentTree(vegetationAt(x,z),new THREE.Vector3(x,y,z),h,lean,height,openGround,random);
    colliders.push({x,z,r:h*.108,height:y+h*.70});
  }

  // Low mats fill the gaps between the flower beds and soften the bare
  // shoulders. Small lobes use fewer segments than the taller plants.
  const mats = [...RAINFOREST_GROVES,
    [-2.8,22.9,1.6], [3.3,21.5,1.6], [-4.8,13.4,2.2], [1.9,13.2,1.75],
    [-5,4.4,1.7], [9.6,4.9,2.0], [-11.3,-2.8,2.2], [5.2,-11,2.6],
    [-13.6,-22.5,3.2], [14.8,-28.5,3.4], [-32.1,-15.4,2.7], [30.8,17.5,3.2],
  ] as const;
  for (const [cx,cz,r] of mats) {
    const {crowns} = vegetationAt(cx,cz);
    for (let i=0;i<47;i++) {
      const angle = i*2.39996+random()*.37;
      const radius = Math.sqrt((i+random())/47)*r*1.50;
      const x = cx+Math.cos(angle)*radius, z = cz+Math.sin(angle)*radius;
      if (!openGround(x,z,-.36)) continue;
      const base = new THREE.Vector3(x,height(x,z)+.012,z);
      const length = .20+.44*random()**1.4;
      const tone = leaves[(i+Math.round(Math.abs(cx)))%leaves.length];
      const arrivalBank = Math.hypot(x-SPAWN.x,z-SPAWN.z)<10;
      for (let l=0;l<3;l++) {
        // Keep authored placement and random sequence, but open the entry
        // sightline with narrower near-spawn leaves.
        const size = length*(.67+.53*random())*(arrivalBank ? .72 : 1);
        // Wide leaves can fill the foreground when the camera settles
        // behind the traveler. Give these room for a continuous curl.
        const detail = arrivalBank && size > .32;
        leaf(crowns,base,angle+l*2.39996,size,size*.24,size*(.27+.48*random()),size*.25,tone,detail?9:3);
      }
    }
  }

  const riparianTrees = [
    {x:-10.1,z:16.1,height:8.45,heading:.30}, {x:-12.7,z:-39.7,height:10.8,heading:.78},
    {x:12.5,z:-40.45,height:9.4,heading:2.61},
  ];
  for (const tree of riparianTrees) {
    const {x,z,height:size,heading}=tree;
    if (!openGround(x,z,.45)) continue;
    const y=height(x,z);
    addFloweringTree(vegetationAt(x,z),new THREE.Vector3(x,y,z),size,heading,height);
    colliders.push({x,z,r:size*.105,height:y+size*.76});
  }

  // Stretch staggered planting around the edges where dry ground meets water.
  const pearl = new THREE.Color('#cfad7f'), pink = new THREE.Color('#ad7c82');
  const waterLeaf = new THREE.Color('#4f8061'), youngLeaf = new THREE.Color('#879765');
  for (const [bank,spring] of [ARRIVAL_SPRING,NORTH_LAGOON].entries()) {
    for (let i=0;i<44;i++) {
      const angle=(i+.24*Math.sin(i*2.82))/44*TAU;
      const radius=1.22+.23*Math.sin(i*1.55)+.18*Math.cos(i*.53+bank);
      const x=spring.x+Math.cos(angle)*spring.rx*radius;
      const z=spring.z+Math.sin(angle)*spring.rz*radius;
      if (springDistance(x,z,spring)<.95 || !openGround(x,z,-.30)) continue;
      const {bark,crowns,blossoms}=vegetationAt(x,z);
      const soil=new THREE.Vector3(x,height(x,z)+.02,z);
      const size=(.66+.37*Math.cos(i*4.31)+.16*Math.sin(i*.83))*(bank===1?1.33:1);
      for (let j=0;j<5;j++) {
        const length=size*(.76+.11*j);
        leaf(crowns,soil,angle+j*2.39996,length,length*.22,length*(.51+.14*Math.cos(j*2.6)),length*.18,
          j%2===0?waterLeaf:youngLeaf,8);
      }
      if (i%3===0) {
        const top=soil.clone().add(new THREE.Vector3(size*.17,size*.87,size*.18));
        stem(bark,new THREE.CatmullRomCurve3([soil,soil.clone().lerp(top,.46),top]),size*.042,size*.013,moss);
        trumpet(blossoms,top,angle,size*.45,false,i%2===0?pearl:pink);
      }
    }
  }

  const meadowBanks = [[-8.4,-30.25,3.3], [-11.4,-35.12,3.6], [2.2,-35.6,2.5]] as const;
  for (const [bed,[cx,cz,spread]] of meadowBanks.entries()) {
    for (let i=0;i<26;i++) {
      const angle=2.39996*i+bed, radius=spread*Math.sqrt((i+.2)/26);
      const x=cx+Math.cos(angle)*radius, z=cz+Math.sin(angle)*radius;
      if (!openGround(x,z,-.39)) continue;
      const {crowns,blossoms}=vegetationAt(x,z);
      const root=new THREE.Vector3(x,height(x,z)+.015,z);
      const size=.48+.39*Math.sin(i*3.27+bed)**2;
      for (let l=0;l<5;l++) {
        leaf(crowns,root,angle+l*2.39996,size,size*.18,size*(.38+.04*l),size*.26,l%2?waterLeaf:lemon,6);
      }
      if (i%3===0) {
        const base=root.clone().add(new THREE.Vector3(.12,size*.42,.07));
        for (let k=0;k<5;k++) {
          leaf(blossoms,base,angle+k*TAU/5,size*.47,size*.085,size*.19,size*.13,k===0?pearl:pink,6);
        }
      }
    }
  }

  // Build up from the thin wet-bank leaves to tall, broken fern silhouettes
  // under the far trees. Leave gaps where the sun can still reach the slope.
  const lagoonThickets = [
    [1.9,-43.4,2.7], [5.4,-44.8,3.4], [9.7,-43.2,2.6],
    [13.7,-43.6,3.5], [16.6,-39.8,2.6], [19.3,-45.5,3.1],
    [.5,-47.1,3.0], [7.3,-49.3,3.7], [15.4,-47.8,3.5],
  ] as const;
  const forestGreen = new THREE.Color('#4e7652');
  const fernGreen = new THREE.Color('#6f895c');
  const newGrowth = new THREE.Color('#9aa56d');
  for (const [bed,[cx,cz,spread]] of lagoonThickets.entries()) {
    const farSlope = cz < -46;
    const plants = farSlope ? 17 : 24;
    for (let i=0;i<plants;i++) {
      const angle=i*2.39996+bed*.73+.19*Math.sin(i*1.9);
      const radius=spread*Math.sqrt((i+.24)/plants);
      const x=cx+Math.cos(angle)*radius, z=cz+Math.sin(angle)*radius;
      if (!openGround(x,z,.18)) continue;
      const {crowns}=vegetationAt(x,z);
      const root=new THREE.Vector3(x,height(x,z)+.04,z);
      const size=.29+.68*(1-i/plants)**.62+.18*Math.sin(i*3.17+bed)**2;
      const tone = !farSlope && i%7===0 ? newGrowth : i%3===0 ? fernGreen : forestGreen;
      if (i<9 && i%4===0) {
        fronds(crowns,root,angle,size*1.65,tone);
        continue;
      }
      for (let blade=0;blade<4;blade++) {
        const length=size*(.79+.31*Math.sin(angle+blade*1.7)**2);
        leaf(crowns,root,angle+blade*2.4,length,length*.15,length*(.44+blade*.08),length*.24,tone,6);
      }
    }
  }

  const surfaces: PreparedVegetation['patches'] = [];
  for (const [key, patch] of patches) {
    for (const layer of vegetationLayers) {
      const surface = patch[layer];
      if (!surface.indices.length) continue;
      const geometry = surface.geometry();
      // Include the leaf shader's maximum wind displacement in visibility checks.
      if (layer === 'crowns') geometry.boundingSphere!.radius += .18;
      const fullIndexCount = geometry.drawRange.count < geometry.index!.count ? geometry.drawRange.count : undefined;
      surfaces.push({key, layer, geometry, fullIndexCount});
    }
  }

  const insects = Array.from({length: 72}, (_, i) => {
    const [x,z,r] = RAINFOREST_GROVES[i % RAINFOREST_GROVES.length];
    return {x,z,y:height(x,z),r:r*(.3+random()*.55),phase:random()*TAU,size:.023+random()*.031};
  });
  return {patches: surfaces, colliders, insects};
}

export function buildAlienBiome(
  parent: THREE.Group,
  height: HeightAt,
  mountain: THREE.BufferGeometry,
  forest: RainforestSurfaces,
  prepared?: Pick<PreparedLandscape,'vegetation'|'skyGardens'|'foothill'|'ferns'>,
  returnWave?: ReturnWave,
  livingSignal?: LivingSignal,
  obstacles: readonly GrazerObstacle[] = [],
) {
  const root = new THREE.Group();
  root.name = 'LivingBasin';
  parent.add(root);
  const {patches, colliders, insects} = prepared?.vegetation ?? prepareAlienVegetation(height);
  const woodMaterial = makeBarkMaterial(forest.bark,forest.barkNormal);
  const leafMaterial = new THREE.MeshStandardMaterial({vertexColors:true, side:THREE.DoubleSide, roughness:.47, envMapIntensity:.38});
  leafMaterial.userData.rainforestArrival='canopy';
  const flowerMaterial = new THREE.MeshStandardMaterial({vertexColors:true, side:THREE.DoubleSide, roughness:.46, envMapIntensity:.5});
  const clock = {value:0};
  const fernVisitor = {value:new THREE.Vector2(1000,1000)};
  // Reuse the directional light's shadowed color so translucent tissue
  // responds to the same sun and canopy occlusion as the rest of the scene.
  const canopyLights = THREE.ShaderChunk.lights_fragment_begin.replace(
    /(getDirectionalLightInfo\( directionalLight, directLight \);[\s\S]*?)(RE_Direct\()/,
    `$1
    {
      float cosine=dot(geometryNormal,directLight.direction);
      float backlight=1.-smoothstep(-.84,.12,cosine);
      vec3 transmitted=diffuseColor.rgb*vec3(1.24,1.10,.58);
      reflectedLight.directDiffuse+=BRDF_Lambert(transmitted)*directLight.color*backlight*leafTransmission;
    }
    $2`,
  );
  leafMaterial.onBeforeCompile = shader => {
    shader.uniforms.uCanopyTime = clock;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      uniform float uCanopyTime; varying vec3 vLeaf;
      ${forestBounceVertex}
    `)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vec3 leafWorld=(modelMatrix*vec4(position,1.)).xyz;
        float nearBank=1.-smoothstep(7.,10.,length(leafWorld.xz-vec2(${SPAWN.x.toFixed(1)},${SPAWN.z.toFixed(1)})));
        vLeaf=vec3(uv,nearBank*(1.-smoothstep(1.6,2.8,leafWorld.y)));
      `)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float breeze = sin(uCanopyTime * 1.15 + position.x * .23 + position.z * .17);
        transformed.x += breeze * .14 * smoothstep(.2, 5., position.y);
        transformed.z += cos(uCanopyTime * .68 + position.z * .31) * .09;
        vForestBounce=forestBounceAt(leafWorld);
      `);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        varying vec3 vLeaf;
        ${forestBounceFragment}
      `)
      .replace('#include <color_fragment>',`#include <color_fragment>
        float side=abs(vLeaf.x-.5)*2.;
        float tip=smoothstep(.64,1.,vLeaf.y);
        float rib=(1.-smoothstep(.012,.052-.025*tip+.029*vLeaf.z,side))*(1.-tip);
        float flank=step(.5,vLeaf.x);
        float spacing=(vLeaf.y*8.7+vLeaf.y*vLeaf.y*2.8)*mix(1.,.71,vLeaf.z)+flank*.27;
        float bandAA=fwidth(spacing);
        float bands=1.-smoothstep(.07,.32,bandAA);
        float veins=0.;
        float fibers=0.;
        // The existing footprint filter already removes these frequencies
        // on far leaves. Skip their evaluation once both have faded to zero.
        if(bands>0.){
          float veinPhase=fract(spacing-side*(.54+.38*side+.48*vLeaf.z));
          veins=(1.-smoothstep(.022,.105+bandAA*.5,min(veinPhase,1.-veinPhase)))
            *smoothstep(.04,.19,side)*(1.-smoothstep(.69,.99,side))*bands;
          fibers=sin(vLeaf.x*96.+vLeaf.y*57.)*sin(vLeaf.x*79.-vLeaf.y*91.);
        }
        float mottling=.5+.5*sin(vLeaf.x*15.+2.3*sin(vLeaf.y*13.))*sin(vLeaf.y*24.-vLeaf.x*11.);
        float thinMargin=smoothstep(.58,1.,side)*smoothstep(.08,.34,vLeaf.y);
        float leafTransmission=(.19+.38*thinMargin+.075*tip)*(1.-.69*rib-.34*veins);
        leafTransmission+=vLeaf.z*(1.08*thinMargin+.21*tip)*(1.-.78*rib-.65*veins);
        diffuseColor.rgb*=.76+.35*mottling+mix(.10,.025,vLeaf.z)*fibers*bands;
        diffuseColor.rgb*=mix(vec3(1.-.12*thinMargin),vec3(1.)+vec3(.92,.38,-.12)*thinMargin,vLeaf.z);
        diffuseColor.rgb*=vec3(1.)+vec3(.65,.46,.05)*((.64+.73*vLeaf.z)*rib+(.47+.74*vLeaf.z)*veins);
      `).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor=mix(.45,.70,mottling)+.11*rib+.07*veins+.06*thinMargin;
      `).replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        irradiance += forestBounce() * ( .58 + .53 * leafTransmission );
      `).replace('#include <lights_fragment_begin>',canopyLights);
  };
  leafMaterial.customProgramCacheKey = () => 'sunlit-canopy-leaf-tissue-bounce-v3';
  flowerMaterial.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPetal;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvPetal=uv;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPetal;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float radial=vPetal.x*6.283185;
        float fold=.5+.5*cos(radial*5.);
        float stripe=pow(.5+.5*cos(radial*37.+.7*cos(vPetal.y*13.+radial*7.)),10.);
        float fibers=1.-smoothstep(.06,.25,fwidth(vPetal.x)*37.);
        float pigment=sin(radial*17.+15.*vPetal.y)*sin(radial*29.-31.*vPetal.y);
        diffuseColor.rgb *= .82+fold*.26+pigment*.105*fibers;
        diffuseColor.rgb = mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.31,1.17,.91),stripe*fibers*.42);
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rim=smoothstep(.85,1.,vPetal.y);
        float filament=pow(.5+.5*cos(vPetal.x*125.6637+vPetal.y*2.),12.);
        float throat=smoothstep(.13,.38,vPetal.y)*(1.-smoothstep(.58,.75,vPetal.y));
        // Flowers stay readable from reflected light. Only a restrained warm
        // rim and throat glint remain, so the forest does not turn into a
        // bright pink-white field.
        totalEmissiveRadiance+=diffuseColor.rgb*(.025+rim*.09+filament*throat*.16);
      `);
  };
  flowerMaterial.customProgramCacheKey = () => 'iridescent-trumpet-petals';
  if(returnWave){
    catchReturnWave(leafMaterial,returnWave,.64);
    catchReturnWave(flowerMaterial,returnWave,.40);
  }
  const sightline = createExplorerSightline();
  sightline.attachForInspection(woodMaterial);
  sightline.attach(leafMaterial);
  sightline.attach(flowerMaterial);
  const wood = new THREE.Group(), canopy = new THREE.Group(), flowers = new THREE.Group();
  wood.name = 'AlienTrunks';
  canopy.name = 'AlienCanopy';
  flowers.name = 'AlienFlowers';
  root.add(wood,canopy,flowers);
  const layers = {
    bark: {material: woodMaterial, group: wood, shadow: true},
    crowns: {material: leafMaterial, group: canopy, shadow: true},
    blossoms: {material: flowerMaterial, group: flowers, shadow: false},
  };
  const detailRanges: {
    geometry: THREE.BufferGeometry;
    bounds: THREE.Box3;
    fullCount: number;
    farCount: number;
    distant: boolean;
  }[] = [];
  for (const {key, layer, geometry, fullIndexCount} of patches) {
    const {material, group, shadow} = layers[layer];
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `${group.name} ${key}`;
    mesh.receiveShadow = mesh.castShadow = shadow;
    if (fullIndexCount !== undefined) {
      geometry.setDrawRange(0,fullIndexCount);
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const bounds = geometry.boundingBox!.clone();
      if (layer === 'crowns') bounds.expandByScalar(.18);
      const range = {
        geometry,bounds,fullCount:fullIndexCount,
        farCount:geometry.getIndex()!.count-fullIndexCount,distant:false,
      };
      detailRanges.push(range);
      if (shadow) {
        mesh.onBeforeShadow=()=>geometry.setDrawRange(0,range.fullCount);
        mesh.onAfterShadow=()=>{
          if (range.distant) geometry.setDrawRange(range.fullCount,range.farCount);
        };
      }
    }
    group.add(mesh);
  }

  let springs: ReturnType<typeof buildCanopySprings> | undefined;
  let rivers: ReturnType<typeof buildMountainWater> | undefined;
  let skyGardens = prepared?.skyGardens;
  let wildlife: ((time: number, player: THREE.Vector3 | undefined, dt: number, reveal: number) => void) | undefined;
  const biomeColliders = [...colliders];
  const ferns = buildGlassFanFerns(height,clock,fernVisitor,woodMaterial,returnWave,livingSignal,prepared?.ferns);
  sightline.attach(ferns.surface);
  let updateRays: ReturnType<typeof buildSkyRays>;
  let updateSwifts: ReturnType<typeof buildRiverSwifts>;
  let updateSkippers: ReturnType<typeof buildBankSkippers>;
  let updateGrazers: ReturnType<typeof createCanopyGrazers>;
  // Install the large procedural groups on separate preparation frames in
  // the original scene order. Exploration still waits for every group.
  const stages = [
    () => {
      skyGardens ??= prepareSkyGardens();
      rivers = buildMountainWater(mountain,clock,height,prepared?.foothill,skyGardens.cliffs);
      sightline.attachForInspection(rivers.canopyMaterial);
      root.add(rivers.root);
    },
    () => {
      springs = buildCanopySprings(clock,height,forest,livingSignal);
      root.add(springs.root);
    },
    () => root.add(buildSkyGardens(clock,parent.userData.stoneMap as THREE.Texture|undefined,skyGardens)),
    () => root.add(ferns.root),
    ...ferns.stages,
    () => root.add(buildForestLight(height,clock)),
    () => root.add(buildSpringCascade(height,clock,forest,parent.userData.stoneMap)),
    () => {
      const fungi = buildVeilFungi(height,clock,livingSignal);
      biomeColliders.push(...fungi.colliders);
      root.add(fungi.root);
    },
    () => { updateRays = buildSkyRays(root,clock); },
    () => { updateSwifts = buildRiverSwifts(root,clock); },
    () => { updateSkippers = buildBankSkippers(root,height); },
    () => { updateGrazers = createCanopyGrazers(root,height,obstacles,livingSignal); },
    () => {
      const pollinators = buildPollinators(insects.length,clock);
      root.add(pollinators);
      wildlife = (time, player, dt, reveal) => {
        updateRays(time,dt,Boolean(player),player);
        const wildlifeVisitor = reveal >= 1 ? player : undefined;
        updateSwifts(time,reveal,dt,wildlifeVisitor);
        updateSkippers(time,dt,wildlifeVisitor);
        updateGrazers(time,player);
        updatePollinators(pollinators,time,dt,wildlifeVisitor);
      };
    },
  ];
  // Route a few of the existing butterflies down the first path. No extra
  // instances or draw pass. Once the signal is found they stay by the flowers.
  const path=new THREE.CatmullRomCurve3([
    [-3.4,17],[1.4,15],[3.9,9.4],[6,7.75],[9,7.4],[15,10]
  ].map(([x,z])=>new THREE.Vector3(x,height(x,z)+1.12,z)));
  const desktop=typeof matchMedia==='function'&&matchMedia('(min-width: 801px) and (pointer: fine)').matches;
  // Fold away before changing routes. The returning
  // butterflies then unfold among flowers instead of popping across the valley.
  let guide=-1, flightTime=0;
  const guideYaw=new Float32Array(9);
  const dummy = new THREE.Object3D();
  function updatePollinators(pollinators: THREE.InstancedMesh, time: number, dt:number, visitor?:THREE.Vector3) {
    insects.forEach(({x,y,z,r,phase,size},i)=>{
      const t = time*(.52+(i%5)*.057)+phase+.27*Math.sin(time*1.41+phase);
      const bend = Math.sin(t*2+phase);
      dummy.position.set(x+Math.cos(t)*r,y+.65+(bend+1)*.46,z+Math.sin(t)*r);
      let yaw=-t;
      if(i<guideYaw.length)size*=THREE.MathUtils.smootherstep(Math.abs(guide),.08,1);
      if(guide>0&&i<guideYaw.length){
        const u=((flightTime+i*.31)%11)/11;
        path.getPoint(u,dummy.position);
        dummy.position.x+=.57*bend;
        dummy.position.z+=.44*Math.sin(phase+t*3);
        dummy.position.y+=.45*Math.sin(phase+time*3.8);
        // Face along the guide path, including the weave around the flowers.
        const matrix=pollinators.instanceMatrix.array, base=i*16;
        const dx=dummy.position.x-matrix[base+12],dz=dummy.position.z-matrix[base+14];
        const delta=Math.atan2(dx,dz)-guideYaw[i];
        if(dx*dx+dz*dz>1e-9&&dt>0)guideYaw[i]+=Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-14*dt));
        yaw=guideYaw[i];
        size*=1.72*THREE.MathUtils.smootherstep(Math.min(u,1-u),0,.06);
      }
      if(visitor){
        const distance=dummy.position.distanceTo(visitor);
        const rise=1-THREE.MathUtils.smoothstep(distance,1.3,3.6);
        dummy.position.y+=rise*(1.4+.37*Math.sin(t*7));
      }
      dummy.rotation.set(-.28*Math.cos(2*t+phase),yaw,.36*bend,'YXZ');
      dummy.scale.setScalar(Math.max(.00001,size*3.05));
      dummy.updateMatrix();
      pollinators.setMatrixAt(i,dummy.matrix);
    });
    pollinators.instanceMatrix.needsUpdate = true;
  }
  function update(time: number, player?: THREE.Vector3, dt=0, reveal=1, firstFork=false) {
    if (!parent.visible) return;
    const guiding=desktop&&firstFork&&reveal>=1;
    guide=THREE.MathUtils.clamp(guide+(guiding?dt:-dt)*3,-1,1);
    if(guide>0)flightTime+=dt;
    clock.value = time;
    livingSignal?.update();
    springs?.update(time,player);
    if(player)fernVisitor.value.set(player.x,player.z);
    else fernVisitor.value.set(1000,1000);
    wildlife?.(time,player,dt,reveal);
  }

  const eye = new THREE.Vector3();
  return {
    update, stages, colliders: biomeColliders, sightline,
    prepareView(camera: THREE.Camera, adaptDetail: boolean, arrivalRasterHeight?: number) {
      rivers?.prepareView(camera,arrivalRasterHeight);
      eye.setFromMatrixPosition(camera.matrixWorld);
      root.worldToLocal(eye);
      const zoom = Math.max(1, camera.projectionMatrix.elements[5] / 2.1);
      for (const range of detailRanges) {
        const limit = (range.distant ? 15 : 19) * zoom;
        const distant = adaptDetail && range.bounds.distanceToPoint(eye) > limit;
        if (range.distant === distant) continue;
        range.distant = distant;
        range.geometry.setDrawRange(distant ? range.fullCount : 0, distant ? range.farCount : range.fullCount);
      }
    },
    waterFootfall(foot: THREE.Vector3, time: number) {
      if (springs?.footfall(foot.x, foot.z, time)) return 'spring';
      if (rivers?.footfall(foot, time)) return 'river';
    },
  };
}
