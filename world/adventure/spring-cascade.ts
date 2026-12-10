import * as THREE from 'three';
import {ARRIVAL_SPRING} from './terrain';
import {weatherForestRock, type RainforestSurfaces} from './rainforest-materials';

const source = [
  [-10.6, 11.4], [-9.8, 12.3], [-9.2, 13.1], [-8.45, 13.75],
  [-7.90, 14.50], [-7.35, 15.08], [-6.75, 15.70], [-6.48, 16.38],
] as const;

type HeightAt = (x: number, z: number) => number;

export function buildSpringCascade(height: HeightAt, clock: {value: number}, forest: RainforestSurfaces) {
  const root = new THREE.Group();
  root.name = 'ArrivalSpringCascade';
  const course = new THREE.CatmullRomCurve3(source.map(([x,z]) => new THREE.Vector3(x,0,z)));
  const length = course.getLength();
  const rows = 56, columns = 8;
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const rockMaterial = weatherForestRock(new THREE.MeshStandardMaterial({roughness:.92}),forest);
  const rock = new THREE.IcosahedronGeometry(1,2);
  const shape = rock.getAttribute('position');
  for (let i=0;i<shape.count;i++) {
    const x=shape.getX(i), y=shape.getY(i), z=shape.getZ(i);
    const fault=1+.12*Math.sin(7*x+4*y)*Math.sin(6*z-2*x);
    shape.setXYZ(i,x*fault,y*fault,z*fault);
  }
  rock.computeVertexNormals();
  const banks = new THREE.InstancedMesh(rock,rockMaterial,22);
  banks.name = 'MossyCascadeBanks';
  banks.receiveShadow = banks.castShadow = true;
  const pose = new THREE.Object3D();
  const stone = new THREE.Color();
  const dark = new THREE.Color('#5f7562'), light = new THREE.Color('#aaa08b');

  function width(t: number) {
    return .42+.26*t+.11*Math.sin(t*22)+.16*THREE.MathUtils.smoothstep(t,.72,1);
  }

  for (let row=0;row<=rows;row++) {
    const t=row/rows, p=course.getPointAt(t);
    const axis=course.getTangentAt(t);
    const center=height(p.x,p.z);
    for (let col=0;col<=columns;col++) {
      const u=col/columns, side=u*2-1;
      const d=side*width(t);
      const x=p.x-axis.z*d, z=p.z+axis.x*d;
      const bed=height(x,z);
      const lip=.047+.065*Math.sin(Math.PI*u);
      const level=Math.max(ARRIVAL_SPRING.level+.016, center+lip,bed+.038);
      positions.push(x,level,z);
      uvs.push(u,t);
      if (row && col) {
        const k=row*(columns+1)+col;
        indices.push(k-columns-2,k-1,k-columns-1,k-columns-1,k-1,k);
      }
    }
  }
  for (let i=0;i<banks.count;i++) {
    const t=(Math.floor(i/2)+.23*(i%2))/11;
    const p=course.getPointAt(t), axis=course.getTangentAt(t);
    const d=(i%2 ? -1 : 1)*(width(t)+.19+.12*Math.cos(i*6.21));
    p.x-=axis.z*d;
    p.z+=axis.x*d;
    pose.position.set(p.x,height(p.x,p.z)+.04,p.z);
    pose.rotation.set(.23*Math.sin(i*3.1),i*2.39996,.33*Math.cos(i*7.2));
    const size=.33+.32*(.5+.5*Math.sin(i*4.21));
    pose.scale.set(size*1.13,size*.62,size*.90);
    pose.updateMatrix();
    banks.setMatrixAt(i,pose.matrix);
    banks.setColorAt(i,stone.copy(dark).lerp(light,.48+.28*Math.sin(i*2.37)));
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geometry.setIndex(indices);
  const liquid = new THREE.MeshBasicMaterial({side:THREE.DoubleSide,transparent:true,depthWrite:false});
  liquid.onBeforeCompile = shader => {
    shader.uniforms.uCascadeTime = clock;
    shader.uniforms.uCascadeLength = {value:length};
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec2 vCascade;')
      .replace('#include <uv_vertex>','#include <uv_vertex>\nvCascade=uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>',`#include <common>
        varying vec2 vCascade;
        uniform float uCascadeTime;
        uniform float uCascadeLength;
      `).replace('#include <color_fragment>',`#include <color_fragment>
        float t=vCascade.y, across=vCascade.x*2.-1.;
        float lip=smoothstep(.0,.09,t)*(1.-smoothstep(.88,1.,t));
        float flow=t*uCascadeLength-uCascadeTime*2.4;
        float jets=.5+.5*sin(across*23.+sin(flow*2.6+across*10.)*.62);
        float folds=pow(.5+.5*sin(flow*11.+sin(across*13.)*1.9),2.);
        float flecks=pow(.5+.5*cos(flow*25.+across*71.),8.);
        float foam=smoothstep(.26,.95,jets*(.43+.46*folds)+flecks*.23);
        float shore=1.-smoothstep(.57,.95,abs(across+.10*sin(t*65.)));
        diffuseColor.rgb=mix(vec3(.063,.33,.287),vec3(1.08,1.37,1.25),foam);
        diffuseColor.a=lip*shore*(.55+.38*foam);
      `);
  };
  liquid.customProgramCacheKey = () => 'spring-cascade-flow';
  const water = new THREE.Mesh(geometry,liquid);
  water.name = 'ArrivalCascadeWater';
  water.renderOrder = 2;
  root.add(banks,water);
  return root;
}
