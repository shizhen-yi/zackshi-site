import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {attachExpeditionGear} from '../../world/adventure/explorer-gear';

describe('expedition gear geometry',()=>{
  it('merges the authored gear groups within the five-draw budget',()=>{
    const model=new THREE.Group();
    const spine=new THREE.Bone(); spine.name='mixamorig:Spine2'; model.add(spine);

    expect(()=>attachExpeditionGear(model)).not.toThrow();
    const gear=spine.getObjectByName('ExpeditionGear');
    expect(gear).toBeDefined();
    expect(gear?.children.filter(child=>child instanceof THREE.Mesh)).toHaveLength(5);
    for(const child of gear?.children??[]){
      expect((child as THREE.Mesh).geometry).toBeInstanceOf(THREE.BufferGeometry);
      expect((child as THREE.Mesh).geometry.getAttribute('position')).toBeDefined();
      expect((child as THREE.Mesh).geometry.getAttribute('normal')).toBeDefined();
    }
  });
});
