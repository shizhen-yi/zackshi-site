import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {attachExpeditionGear} from '../../world/adventure/explorer-gear';
import {SONAR_COOLDOWN} from '../../world/adventure/sonar-pulses';

function explorer(name:string){
  const model=new THREE.Group();
  const spine=new THREE.Bone();spine.name=name;model.add(spine);
  const update=attachExpeditionGear(model)!;
  const pack=spine.getObjectByName('ExpeditionGear')!;
  return {pack,update};
}

describe('expedition gear',()=>{
  it('keeps the entire harness in three indexed draws',()=>{
    const {pack}=explorer('mixamorig:Spine2');
    expect(pack.children).toHaveLength(3);
    let indices=0;
    for(const {geometry} of pack.children as THREE.Mesh[]){
      indices+=geometry.index!.count;
      const {position,normal,color}=geometry.attributes;
      expect(normal.count).toBe(position.count);
      expect(color.count).toBe(position.count);
    }
    expect(indices/3).toBeLessThan(4500);
  });

  it('restores and clears three inlays independently of the scan cooldown',()=>{
    const {pack,update}=explorer('mixamorigSpine2');
    const lens=pack.getObjectByName('SignalCrystal') as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
    const {geometry,material}=lens;
    const empty=geometry.drawRange.count,full=geometry.index!.count;
    expect(empty).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(empty);
    for(const count of [0,1,2,3,0,2]){
      update(count,Infinity);
      const idle=material.emissiveIntensity;
      expect(geometry.drawRange.count).toBe(empty+(full-empty)*count/3);
      update(count,SONAR_COOLDOWN/2);
      expect(material.emissiveIntensity).toBeGreaterThan(idle);
      update(count,SONAR_COOLDOWN);
      expect(material.emissiveIntensity).toBe(idle);
      expect(geometry.drawRange.count).toBe(empty+(full-empty)*count/3);
    }
  });
});
