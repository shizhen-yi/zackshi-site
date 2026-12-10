import {describe, expect, it, vi} from 'vitest';
import * as THREE from 'three';
import {createInstanceClusters} from '../../world/adventure/instance-clusters';

function sourceMesh() {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const phase = new THREE.InstancedBufferAttribute(new Float32Array([10, 20, 30, 40, 50]), 1);
  const bend = new THREE.InstancedBufferAttribute(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), 2);
  geometry.setAttribute('aPhase', phase);
  geometry.setAttribute('aBend', bend);
  const material = new THREE.MeshBasicMaterial({color: '#abc'});
  const mesh = new THREE.InstancedMesh(geometry, material, 5);
  const dummy = new THREE.Object3D();
  [[-1, 1], [2, 1], [17, 1], [18, -2], [-18, -2]].forEach(([x, z], index) => {
    dummy.position.set(x, index, z); dummy.scale.setScalar(1 + index * .1); dummy.updateMatrix(); mesh.setMatrixAt(index, dummy.matrix);
    mesh.setColorAt(index, new THREE.Color(index / 10, .5, 1 - index / 10));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor!.needsUpdate = true;
  return {mesh, material};
}

describe('createInstanceClusters', () => {
  it('keeps every matrix, color, and custom instanced attribute mapped to its source index', () => {
    const {mesh, material} = sourceMesh();
    mesh.position.set(4, 2, -3); mesh.rotation.y = .4; mesh.scale.setScalar(1.25); mesh.updateMatrix();
    const result = createInstanceClusters(mesh, {cellSize: 16, maxInstances: 2, boundsPadding: .2});
    expect(result.meshes).toHaveLength(5);
    expect(result.meshes.every(cluster => cluster.geometry !== mesh.geometry && cluster.material === material && cluster.frustumCulled)).toBe(true);
    expect(result.meshes.every(cluster => cluster.position.equals(mesh.position) && cluster.quaternion.equals(mesh.quaternion) && cluster.scale.equals(mesh.scale))).toBe(true);
    const seen: number[] = [];
    for (const cluster of result.meshes) {
      const phase = cluster.geometry.getAttribute('aPhase');
      const bend = cluster.geometry.getAttribute('aBend');
      expect((phase as THREE.InstancedBufferAttribute).isInstancedBufferAttribute).toBe(true);
      expect((bend as THREE.InstancedBufferAttribute).isInstancedBufferAttribute).toBe(true);
      for (let i = 0; i < cluster.count; i += 1) {
        const m = new THREE.Matrix4(); cluster.getMatrixAt(i, m);
        const sourceIndex = [0, 1, 2, 3, 4].find(index => Math.abs(m.elements[13] - index) < 1e-6)!;
        seen.push(sourceIndex);
        expect(phase.getX(i)).toBe(10 * (sourceIndex + 1));
        expect(bend.getX(i)).toBe(1 + sourceIndex * 2);
        expect(bend.getY(i)).toBe(2 + sourceIndex * 2);
        const color = new THREE.Color(); cluster.getColorAt(i, color);
        expect(color.r).toBeCloseTo(sourceIndex / 10);
      }
      expect(cluster.boundingBox).not.toBeNull();
      expect(cluster.boundingSphere).not.toBeNull();
    }
    expect(seen.sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
  });

  it('splits a single cell at maxInstances and expands meshPerAttribute values per instance', () => {
    const {mesh} = sourceMesh();
    const aligned = new THREE.Matrix4();
    for (let index = 0; index < mesh.count; index += 1) {
      mesh.getMatrixAt(index, aligned);
      aligned.elements[12] = 0; aligned.elements[14] = 0;
      mesh.setMatrixAt(index, aligned);
    }
    mesh.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array([10, 20, 30]), 1, false, 2));
    const result = createInstanceClusters(mesh, {cellSize: 1000, maxInstances: 2, boundsPadding: 0});
    expect(result.meshes.map(cluster => cluster.count)).toEqual([2, 2, 1]);
    const phases = result.meshes.flatMap(cluster => Array.from(cluster.geometry.getAttribute('aPhase').array));
    expect(phases).toEqual([10, 10, 20, 20, 30]);
  });

  it('culls a genuinely offscreen cluster while retaining a visible boundary cluster', () => {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshBasicMaterial();
    const source = new THREE.InstancedMesh(geometry, material, 2);
    const dummy = new THREE.Object3D();
    dummy.position.set(3.4, 0, -5); dummy.updateMatrix(); source.setMatrixAt(0, dummy.matrix);
    dummy.position.set(100, 0, -5); dummy.updateMatrix(); source.setMatrixAt(1, dummy.matrix);
    const result = createInstanceClusters(source, {cellSize: 16, boundsPadding: .2});
    const camera = new THREE.PerspectiveCamera(50, 1, .1, 20); camera.lookAt(0, 0, -5); camera.updateMatrixWorld(true);
    const projectionView = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(projectionView);
    for (const cluster of result.meshes) cluster.updateMatrixWorld(true);
    const withoutWind=createInstanceClusters(source,{cellSize:16,boundsPadding:0});
    for(const cluster of withoutWind.meshes)cluster.updateMatrixWorld(true);
    expect(frustum.intersectsObject(withoutWind.meshes[0])).toBe(false);
    expect(frustum.intersectsObject(result.meshes[0])).toBe(true);
    expect(result.meshes.some(cluster => frustum.intersectsObject(cluster))).toBe(true);
    expect(result.meshes.some(cluster => !frustum.intersectsObject(cluster))).toBe(true);
  });

  it('expands culling bounds for shader motion and does not dispose shared material', () => {
    const {mesh, material} = sourceMesh();
    const disposeMaterial = vi.spyOn(material, 'dispose');
    const result = createInstanceClusters(mesh, {boundsPadding: 1});
    expect(result.meshes[0].boundingBox!.min.x).toBeLessThan(-2);
    result.dispose();
    result.dispose();
    expect(disposeMaterial).not.toHaveBeenCalled();
  });

  it('rejects morph textures instead of silently changing instance IDs', () => {
    const {mesh} = sourceMesh();
    mesh.morphTexture = new THREE.DataTexture(new Float32Array([1]), 1, 1, THREE.RedFormat, THREE.FloatType);
    expect(() => createInstanceClusters(mesh)).toThrow(/morphTexture/);
  });
});
