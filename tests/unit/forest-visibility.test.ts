import * as THREE from 'three';
import {expect, test} from 'vitest';
import {createForestVisibility} from '../../world/adventure/forest-visibility';

test('compacts conservative bounds for either camera and restores the original tree data', () => {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshBasicMaterial(),3);
  mesh.position.x = 20;
  const placement = new THREE.Object3D();
  const localX = [-12, .3, 12];
  const tint = [new THREE.Color('#c95e59'), new THREE.Color('#b5cd7c'), new THREE.Color('#62a887')];
  for (const [index, x] of localX.entries()) {
    placement.position.set(x, .1, -8);
    placement.rotation.y = index * .2;
    placement.scale.set(1.5, 1.8, 1.1);
    placement.updateMatrix();
    mesh.setMatrixAt(index, placement.matrix);
    mesh.setColorAt(index, tint[index]);
  }
  mesh.updateMatrixWorld(true);
  const selectVisible = createForestVisibility(mesh);
  const camera = new THREE.PerspectiveCamera(42,1,.1,40);
  const matrix = new THREE.Matrix4(), color = new THREE.Color();
  for (const index of [2, 0, 1, 2]) {
    camera.position.x = 20 + localX[index];
    camera.updateMatrixWorld(true);
    selectVisible(camera);
    expect(mesh.count).toBe(1);
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[12]).toBeCloseTo(localX[index]);
    mesh.getColorAt(0, color);
    expect(color.g).toBeCloseTo(tint[index].g, 5);
  }
  expect(mesh.instanceMatrix.updateRanges.every(range => range.start === 0 && range.count === 16)).toBe(true);
});

test('switches distant tree instances without changing their planting or leaking arrival detail', () => {
  const material = new THREE.MeshBasicMaterial();
  const near = new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),material,2);
  const distant = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(),material,2);
  const original = new THREE.Matrix4().makeTranslation(0,0,-80);
  const tint = new THREE.Color('#486a42');
  near.setMatrixAt(0,new THREE.Matrix4().makeTranslation(0,0,-8));
  near.setMatrixAt(1,original);
  near.setColorAt(0,new THREE.Color('#93ad72'));
  near.setColorAt(1,tint);
  const selectVisible=createForestVisibility(near,distant);
  const camera=new THREE.PerspectiveCamera(42,1,.1,100);
  camera.updateMatrixWorld(true);
  selectVisible(camera,540);
  expect([near.count,distant.count,distant.visible]).toEqual([1,1,true]);
  const matrix=new THREE.Matrix4(),color=new THREE.Color();
  distant.getMatrixAt(0,matrix);
  distant.getColorAt(0,color);
  expect(matrix.elements).toEqual(original.elements);
  expect(color.g).toBeCloseTo(tint.g,6);
  selectVisible(camera);
  expect([near.count,distant.count,distant.visible]).toEqual([2,0,false]);
  near.getMatrixAt(1,matrix);
  near.getColorAt(1,color);
  expect(matrix.elements).toEqual(original.elements);
  expect(color.g).toBeCloseTo(tint.g,6);
});
