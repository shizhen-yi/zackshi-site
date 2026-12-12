import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

export type InstrumentMotion = (time: number, dt: number, approach: number, signal: number) => void;
export type InstrumentKit = Record<'stone' | 'dark' | 'bronze' | 'teal', THREE.MeshStandardMaterial>;

export function createInstrumentKit(ground: number, map?: THREE.Texture, normalMap?: THREE.Texture): InstrumentKit {
  // The grain belongs to each moving piece. Only the damp line is fixed to the valley.
  function masonry(color:string) {
    const material = new THREE.MeshStandardMaterial({color, map: map ?? null, normalMap: normalMap ?? null,
      roughness:.74, emissive:'#141b19', emissiveIntensity:.49});
    material.onBeforeCompile=shader=>{
      shader.uniforms.uFooting={value:ground};
      shader.vertexShader=shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uFooting;
          varying vec2 vChisel;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float bevel = 1. - smoothstep(.04,.23,abs(abs(normal.y)-.707));
          vChisel=vec2((modelMatrix*vec4(position,1.)).y-uFooting,bevel);`);
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vChisel;')
        .replace('#include <map_fragment>', `
          #ifdef USE_MAP
            vec3 rock=texture2D(map,vMapUv).rgb;
            float grain=smoothstep(.055,.28,rock.g);
            float damp=1.-smoothstep(.22,.97,vChisel.x+1.4*(grain-.5));
            vec3 stone=diffuseColor.rgb*(.21+1.12*grain);
            stone*=mix(vec3(1.),vec3(.48,.70,.38),damp);
            diffuseColor.rgb=stone+vChisel.y*(.018+.088*grain)*vec3(1.,.84,.56)*(1.-.58*damp);
          #endif`);
    };
    material.customProgramCacheKey=()=>'instrument-cut-stone-v2';
    return material;
  }
  return {
    stone:masonry('#61625a'), dark:masonry('#464e4b'),
    bronze:new THREE.MeshStandardMaterial({color:'#ab8357',metalness:.60,roughness:.31,emissive:'#291c10'}),
    teal:new THREE.MeshStandardMaterial({color:'#10302d',emissive:'#46ceb6',emissiveIntensity:.62,roughness:.46}),
  };
}

// Flush inlay needs only its exposed face. A positive height faces up.
export function inlay(inner:number, outer:number, start:number, end:number, y:number) {
  const span=end-start;
  return new THREE.RingGeometry(inner,outer,Math.ceil(span/.13),1,y>0?-end:start,span)
    .rotateX(y>0?-Math.PI/2:Math.PI/2).translate(0,y,0);
}

/** An annular voussoir, bevelled on the bed, crown and exposed ends. */
export function stoneSector(inner: number, outer: number, start: number, end: number, height: number, bevel = .055) {
  const edge = Math.min(bevel, (outer - inner) / 4, height / 3, inner * (end - start) / 5);
  const steps = Math.max(2, Math.ceil((end - start) / .16));
  const outline = (inset: number, y: number) => {
    const row: THREE.Vector3[] = [];
    for (const radius of [outer - inset, inner + inset]) {
      for (let i = 0; i <= steps; i++) {
        const u = radius === outer - inset ? i / steps : 1 - i / steps;
        const a = THREE.MathUtils.lerp(start + inset / radius, end - inset / radius, u);
        row.push(new THREE.Vector3(radius * Math.cos(a), y, radius * Math.sin(a)));
      }
    }
    return row;
  };
  const levels = [outline(edge, 0), outline(0, edge), outline(0, height - edge), outline(edge, height)];
  const vertices: number[] = [];
  const quad = (a: THREE.Vector3,b: THREE.Vector3,c: THREE.Vector3,d: THREE.Vector3) => {
    for (const v of [a,b,c,a,c,d]) vertices.push(v.x,v.y,v.z);
  };
  for (let j=0; j<3; j++) {
    const low=levels[j], high=levels[j+1];
    for (let i=0; i<low.length; i++) {
      const k=(i+1)%low.length;
      quad(low[i],high[i],high[k],low[k]);
    }
  }
  for (let i=0; i<steps; i++) {
    const bottom=levels[0], top=levels[3], k=top.length-1-i;
    quad(top[i],top[k],top[k-1],top[i+1]);
    quad(bottom[i],bottom[i+1],bottom[k-1],bottom[k]);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices,3));
  g.computeVertexNormals();
  return g;
}

/** One draw per material and moving assembly. Author UVs in metres on each
 * face so narrow bevels and broad blocks share the same stone grain. */
export function batchParts(parent: THREE.Object3D, material: THREE.Material, parts: THREE.BufferGeometry[], name: string) {
  const triangles=parts.map(source=>{
    const g=source.index ? source.toNonIndexed() : source;
    if (source!==g) source.dispose();
    if (!g.hasAttribute('normal')) g.computeVertexNormals();
    const pos=g.getAttribute('position'), normal=g.getAttribute('normal');
    const uv=new Float32Array(pos.count*2);
    for (let i=0;i<pos.count;i+=3) {
      const ax=Math.abs(normal.getX(i)), ay=Math.abs(normal.getY(i)), az=Math.abs(normal.getZ(i));
      for (let j=i;j<i+3;j++) {
        uv[2*j]=ax>ay && ax>az ? pos.getZ(j) : pos.getX(j);
        uv[2*j+1]=ay>=ax && ay>=az ? pos.getZ(j) : pos.getY(j);
      }
    }
    g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    return g;
  });
  const geometry = mergeGeometries(triangles, false);
  triangles.forEach(g=>g.dispose());
  if (!geometry) throw new Error('Could not batch '+name);
  const mesh=new THREE.Mesh(geometry, material);
  mesh.name=name;
  mesh.castShadow=true; mesh.receiveShadow=true;
  parent.add(mesh);
  return mesh;
}

/** A cut slab in the XY plane, centered on its thickness. */
export function cutSlab(outline: ReadonlyArray<readonly [number, number]>, depth: number, bevel: number) {
  const shape = new THREE.Shape(outline.map(([x,y])=>new THREE.Vector2(x,y)));
  return new THREE.ExtrudeGeometry(shape, {depth, bevelEnabled: bevel>0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1})
    .translate(0,0,-depth/2);
}

/** Straight stone inlay or metal shaft between two surveyed endpoints. */
export function shaft(a: THREE.Vector3, b: THREE.Vector3, radius: number, ends = 8) {
  const axis = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(radius,radius,axis.length(),ends);
  return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis.normalize()))
    .translate((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);
}
