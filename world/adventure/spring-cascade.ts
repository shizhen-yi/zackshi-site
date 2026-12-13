import * as THREE from 'three';
import {ARRIVAL_SPRING} from './terrain';
import {weatherForestRock, type RainforestSurfaces} from './rainforest-materials';

const source = [
  [-10.6, 11.4], [-9.8, 12.3], [-9.2, 13.1], [-8.45, 13.75],
  [-7.90, 14.50], [-7.35, 15.08], [-6.75, 15.70], [-6.48, 16.38],
] as const;

type HeightAt = (x: number, z: number) => number;

export function buildSpringCascade(height: HeightAt, clock: {value: number}, forest: RainforestSurfaces, stoneMap?: THREE.Texture) {
  const root = new THREE.Group();
  root.name = 'ArrivalSpringCascade';
  const course = new THREE.CatmullRomCurve3(source.map(([x,z]) => new THREE.Vector3(x,0,z)));
  const length = course.getLength();
  const rows = 56, columns = 8;
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const rockMaterial = weatherForestRock(new THREE.MeshStandardMaterial({roughness:.92,map:stoneMap??null}),forest);
  const rock = new THREE.IcosahedronGeometry(1,2);
  // Share the basin's scan. Its repeat spans the entire terrain.
  if(stoneMap){
    const uv=rock.getAttribute('uv');
    for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)/stoneMap.repeat.x,uv.getY(i)/stoneMap.repeat.y);
  }
  const shape = rock.getAttribute('position');
  for (let i=0;i<shape.count;i++) {
    const x=shape.getX(i), y=shape.getY(i), z=shape.getZ(i);
    const fault=1+.12*Math.sin(7*x+4*y)*Math.sin(6*z-2*x);
    shape.setXYZ(i,x*fault,y*fault,z*fault);
  }
  rock.computeVertexNormals();
  // Soften the facets on the water-worn stones without adding triangles.
  const normals=rock.getAttribute('normal'), n=new THREE.Vector3(), radial=new THREE.Vector3();
  for(let i=0;i<shape.count;i++){
    n.fromBufferAttribute(normals,i).lerp(radial.fromBufferAttribute(shape,i).normalize(),.76).normalize();
    normals.setXYZ(i,n.x,n.y,n.z);
  }
  const banks = new THREE.InstancedMesh(rock,rockMaterial,22);
  banks.name = 'MossyCascadeBanks';
  banks.receiveShadow = banks.castShadow = true;
  const pose = new THREE.Object3D();
  const stone = new THREE.Color();
  const dark = new THREE.Color('#8c9d95'), light = new THREE.Color('#c1bda9');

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
        float streamGrain(vec2 p){
          vec2 cell=floor(p), f=fract(p);
          f=f*f*(3.-2.*f);
          vec4 h=fract((cell.x+cell.y*113.+vec4(0.,1.,113.,114.))*.1031);
          h*=h+33.33;
          h=fract(h*(h+h));
          return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
        }
      `).replace('#include <color_fragment>',`#include <color_fragment>
        float t=vCascade.y, across=vCascade.x*2.-1.;
        float lip=smoothstep(.0,.09,t)*(1.-smoothstep(.88,1.,t));
        // Stretch the current on the slope, then break it into slower,
        // wider eddies where the channel meets the level spring.
        float pool=smoothstep(.68,.86,t);
        float shift=uCascadeTime*1.85;
        float along=t*uCascadeLength+.85*pool;
        vec2 p=vec2(across*3.8,along-shift);
        float bend=streamGrain(p+vec2(0.,shift*.41))-.5;
        vec2 lane=vec2(across+bend*.24,along-shift);
        float streak=streamGrain(lane*vec2(10.,1.9));
        float spray=streamGrain(vec2(lane.x*32.,(along-shift*.72)*8.));
        float impact=pool*(1.-smoothstep(.82,.98,t));
        float foam=smoothstep(.53,.89,mix(streak,spray,.42+.26*pool)+.14*impact);
        float shore=1.-smoothstep(.52,.98,abs(across+.17*bend));
        vec3 current=mix(vec3(.022,.133,.121),vec3(.18,.45,.38),streak);
        diffuseColor.rgb=mix(current,vec3(.80,.99,.92),foam);
        diffuseColor.a=lip*shore*(.53+.41*foam-.19*pool);
      `);
  };
  liquid.customProgramCacheKey = () => 'spring-cascade-flow';
  const water = new THREE.Mesh(geometry,liquid);
  water.name = 'ArrivalCascadeWater';
  water.renderOrder = 2;
  root.add(banks,water);
  return root;
}
