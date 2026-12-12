import {describe, expect, it} from 'vitest';
import * as THREE from 'three';
import {buildStationInstrument,stationFooting,VIRTUALPAD_ENTRY_YAW} from '../../world/adventure/legacy-landmarks';
import {createInstrumentKit,inlay} from '../../world/adventure/landmark-instruments';
import {footprintClearance, SOLIDS, terrainHeight} from '../../world/adventure/terrain';

describe('landmark instrument bodies', () => {
  it('encloses the actual moving vertices and beds the full skirt in local terrain', () => {
    const v=new THREE.Vector3(), materials=new Set<THREE.Material>();
    let triangles=0, draws=0;
    for(const solid of SOLIDS){
      if(solid.id==='beacon')continue;
      const footing=stationFooting(solid.id,solid.x,solid.z);
      const {root,update}=buildStationInstrument(solid.id,createInstrumentKit(footing.top));
      root.position.set(solid.x,footing.top,solid.z); root.rotation.y=solid.yaw;
      root.updateMatrixWorld(true);
      for(let i=0;i<footing.rim.length;i++){
        const p=footing.rim[i];
        v.set(p.x,0,p.y).applyMatrix4(root.matrixWorld);
        expect(v.y-terrainHeight(v.x,v.z)).toBeGreaterThan(.18);
        expect(footing.bottom[i]).toBeLessThan(terrainHeight(v.x,v.z)-.1);
      }
      const meshes:THREE.Mesh[]=[];
      root.traverse(node=>{
        if(!(node instanceof THREE.Mesh))return;
        meshes.push(node); materials.add(node.material); draws++;
        triangles+=(node.geometry.index?.count??node.geometry.attributes.position.count)/3;
      });
      let outer=-Infinity,highest=-Infinity;
      for(let frame=0;frame<76;frame++){
        update(frame*.1,.1,1,frame%2);
        if(frame%15!==0)continue;
        root.updateMatrixWorld(true);
        for(const mesh of meshes){
          const pos=mesh.geometry.attributes.position;
          for(let i=0;i<pos.count;i++){
            v.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld);
            outer=Math.max(outer,footprintClearance(v.x,v.z,solid));
            highest=Math.max(highest,v.y);
          }
        }
      }
      expect(outer,solid.id+' footprint').toBeLessThanOrEqual(.0001);
      expect(highest-terrainHeight(solid.x,solid.z),solid.id+' height').toBeLessThanOrEqual(solid.height);
      meshes.forEach(mesh=>mesh.geometry.dispose());
    }
    materials.forEach(material=>material.dispose());
    expect(triangles).toBeLessThanOrEqual(35000);
    expect(draws).toBeLessThanOrEqual(60);
  });

  it('shows both sides of a rotating inlay at the same angle without buried faces', () => {
    const angle=.37, x=3*Math.cos(angle), z=3*Math.sin(angle);
    for (const side of [-1,1]) {
      const strip=inlay(2.9,3.1,.22,.52,.20*side);
      const mesh=new THREE.Mesh(strip,new THREE.MeshBasicMaterial());
      const ray=new THREE.Raycaster(new THREE.Vector3(x,side,z),new THREE.Vector3(0,-side,0));
      expect(ray.intersectObject(mesh)[0]?.distance).toBeCloseTo(.8);
      expect(strip.getAttribute('position').count).toBeLessThanOrEqual(8);
      mesh.material.dispose();
      strip.dispose();
    }
  });

  it('turns the engraved key faces toward the southwest entry', () => {
    const front=new THREE.Vector3(0,0,-1).applyAxisAngle(new THREE.Vector3(0,1,0),VIRTUALPAD_ENTRY_YAW);
    expect(front.x).toBeLessThan(-.65);
    expect(front.z).toBeLessThan(-.50);
  });
});
