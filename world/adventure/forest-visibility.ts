import * as THREE from 'three';

/** Pack camera-visible trees from an immutable planting pattern by detail. */
export function createForestVisibility(mesh: THREE.InstancedMesh, distant?: THREE.InstancedMesh) {
  const matrices = mesh.instanceMatrix;
  const colors = mesh.instanceColor;
  const originalMatrices = matrices.array.slice(0, mesh.count * 16);
  const originalColors = colors?.array.slice(0, mesh.count * 3);
  const matrix = new THREE.Matrix4();
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  mesh.computeBoundingSphere();
  const treeBounds = Array.from({length:mesh.count}, (_, index) =>
    mesh.geometry.boundingSphere!.clone().applyMatrix4(matrix.fromArray(originalMatrices,index*16)));
  const view = new THREE.Matrix4();
  const lastView = new THREE.Matrix4();
  let previousHeight = -1;
  const frustum = new THREE.Frustum();
  if (distant && colors) distant.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(distant.instanceMatrix.count * 3), 3);
  const makeBatch = (target:THREE.InstancedMesh, initialized:boolean) => {
    target.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    target.instanceColor?.setUsage(THREE.DynamicDrawUsage);
    return {
      target, sources:Array.from({length:treeBounds.length}, (_, index) => initialized ? index : -1),
      count:0, first:treeBounds.length, last:-1,
    };
  };
  const nearBatch = makeBatch(mesh,true);
  const distantBatch = distant ? makeBatch(distant,false) : undefined;
  const batches = distantBatch ? [nearBatch,distantBatch] : [nearBatch];
  const distantDetail = new Uint8Array(treeBounds.length);

  return (camera: THREE.Camera, arrivalRasterHeight=0) => {
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    if (arrivalRasterHeight === previousHeight && view.equals(lastView)) return;
    previousHeight = arrivalRasterHeight;
    lastView.copy(view);
    frustum.setFromProjectionMatrix(view, camera.coordinateSystem, camera.reversedDepth);
    for (const batch of batches) {
      batch.count = 0;
      batch.first = treeBounds.length;
      batch.last = -1;
    }
    const clip = view.elements;
    const projection = camera.projectionMatrix.elements;
    const aspect = Math.abs(projection[5]/projection[0]);
    const radiusScale = Math.max(Math.hypot(clip[0],clip[4],clip[8]) * aspect,
      Math.hypot(clip[1],clip[5],clip[9]));
    const depthScale = Math.hypot(clip[3],clip[7],clip[11]);
    for (let index = 0; index < treeBounds.length; index++) {
      const {center,radius} = treeBounds[index];
      if (!frustum.intersectsSphere(treeBounds[index])) continue;
      let batch = nearBatch;
      if (distantBatch && arrivalRasterHeight > 0) {
        const nearDepth=clip[3]*center.x+clip[7]*center.y+clip[11]*center.z+clip[15]-radius*depthScale;
        const diameter=radiusScale*radius*arrivalRasterHeight/Math.max(.001,nearDepth);
        const small=diameter < (distantDetail[index] ? 164 : 148);
        distantDetail[index]=Number(small);
        if (small) batch = distantBatch;
      }
      const slot=batch.count++;
      if (batch.sources[slot] === index) continue;
      batch.sources[slot]=index;
      batch.target.instanceMatrix.array.set(originalMatrices.subarray(index*16,index*16+16), slot*16);
      if (originalColors) batch.target.instanceColor?.array.set(originalColors.subarray(index*3,index*3+3), slot*3);
      batch.first = Math.min(slot,batch.first);
      batch.last = slot;
    }
    for (const {target,count,first,last} of batches) {
      target.count = count;
      if (target === distant) target.visible = count > 0;
      if (last < first) continue;
      const changed = last - first + 1;
      target.instanceMatrix.addUpdateRange(first * 16, changed * 16);
      target.instanceMatrix.needsUpdate = true;
      if (target.instanceColor) {
        target.instanceColor.addUpdateRange(first * 3, changed * 3);
        target.instanceColor.needsUpdate = true;
      }
    }
  };
}
