import {describe, expect, it} from 'vitest';
import * as THREE from 'three';
import {buildFieldDressing, prepareGrass} from '../../world/adventure/field-dressing';

describe('field dressing LOD integration', () => {
  it('switches near/far geometry without dropping or duplicating instances', () => {
    const parent = new THREE.Group();
    const options = {seed: 0x17a11, bladeCount: 8000, seedheadCount: 24};
    const grass = prepareGrass(options);
    const dressing = buildFieldDressing(parent, {...options, grass});
    const root = parent.children[0] as THREE.Group;
    const clusters = root.children.filter((child): child is THREE.InstancedMesh =>
      child instanceof THREE.InstancedMesh && child.name.startsWith('AlpineGrassCluster'));
    expect(clusters.length).toBe(grass.batches.length);
    for (const [index, mesh] of clusters.entries()) {
      const batch = grass.batches[index];
      expect(mesh.instanceMatrix.array).toBe(batch.matrices);
      expect(mesh.instanceColor?.array).toBe(batch.colors);
      expect(mesh.boundingBox?.min.toArray()).toEqual(batch.min);
      expect(mesh.boundingBox?.max.toArray()).toEqual(batch.max);
    }

    const instanceTotal = () => clusters.reduce((sum, mesh) => sum + mesh.count, 0);
    const total = instanceTotal();
    const first = clusters[0];
    const nearIndexCount = first.geometry.index!.count;
    const nearCenter = new THREE.Vector3();
    first.boundingBox!.getCenter(nearCenter);
    expect(Array.from(first.geometry.getAttribute('aBladeCross').array)).toEqual([-1,0,1,-1,0,1,-1,0,1,0]);

    dressing.update(0, new THREE.Vector3(1000, 0, 1000));
    expect(instanceTotal()).toBe(total);
    expect(clusters.every(mesh => mesh.geometry.index!.count === 9)).toBe(true);
    expect(clusters.every(mesh => mesh.geometry.getAttribute('aPhase').count === mesh.count)).toBe(true);
    expect(clusters.every(mesh => mesh.geometry.getAttribute('aBend').count === mesh.count)).toBe(true);
    expect(Array.from(first.geometry.getAttribute('aBladeCross').array)).toEqual([-1,1,-1,1,0]);

    dressing.update(1, nearCenter);
    expect(instanceTotal()).toBe(total);
    expect(first.geometry.index!.count).toBe(nearIndexCount);
    expect(first.geometry.index!.count).toBe(30);

    dressing.update(2, new THREE.Vector3(1000, 0, 1000));
    expect(instanceTotal()).toBe(total);
    expect(clusters.every(mesh => mesh.geometry.index!.count === 9)).toBe(true);

    dressing.dispose();
    expect(parent.children).toHaveLength(0);
  });
});

it('beds trail chips against the rendered slope, including steep banks', () => {
  const root = new THREE.Group();
  const surfaceHeight = (x:number,z:number) => 1.3*x-.6*z;
  const field = buildFieldDressing(new THREE.Group(), {surfaceHeight,bladeCount:80,seedheadCount:1}, root);
  const chips = root.children.find(mesh => mesh instanceof THREE.InstancedMesh &&
    mesh.geometry.type === 'IcosahedronGeometry') as THREE.InstancedMesh;
  expect(chips.count).toBeGreaterThan(0);
  const matrix=new THREE.Matrix4(),center=new THREE.Vector3(),axis=new THREE.Vector3();
  const normal=new THREE.Vector3(-1.3,1,.6).normalize();
  for(let i=0;i<chips.count;i++){
    chips.getMatrixAt(i,matrix);
    center.setFromMatrixPosition(matrix);
    expect(surfaceHeight(center.x,center.z)-center.y).toBeCloseTo(.004,4);
    expect(axis.setFromMatrixColumn(matrix,1).normalize().dot(normal)).toBeGreaterThan(.95);
  }
  field.dispose();
});
