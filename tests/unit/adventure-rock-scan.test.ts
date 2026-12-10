import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {normalizeScannedRockGeometry} from '../../world/adventure/environment';

describe('scanned rock normalization',()=>{
  it('bakes node transforms, centers the footprint, and grounds the lowest vertex',()=>{
    const source=new THREE.BoxGeometry(4,2,6);
    const node=new THREE.Matrix4().compose(
      new THREE.Vector3(7,3,-4),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(.2,.65,-.1)),
      new THREE.Vector3(1.4,.8,.7),
    );
    const normalized=normalizeScannedRockGeometry(source,node);
    normalized.computeBoundingBox();
    const bounds=normalized.boundingBox!;
    const size=bounds.getSize(new THREE.Vector3());
    const center=bounds.getCenter(new THREE.Vector3());
    expect(bounds.min.y).toBeCloseTo(0,5);
    expect(center.x).toBeCloseTo(0,5);
    expect(center.z).toBeCloseTo(0,5);
    expect(Math.max(size.x,size.z)).toBeCloseTo(2,5);
    expect(size.y).toBeGreaterThan(.1);
    source.dispose();normalized.dispose();
  });
});
