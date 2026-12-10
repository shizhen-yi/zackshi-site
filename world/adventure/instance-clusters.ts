import * as THREE from 'three';

export type InstanceClusterOptions = {
  /** XZ cell width used for spatial batches. */
  cellSize?: number;
  /** Upper bound on instances in one batch. */
  maxInstances?: number;
  /** Extra local-space bound for vertex shader motion (metres). */
  boundsPadding?: number;
};

export type InstanceClusterSet = {
  meshes: THREE.InstancedMesh[];
  /** Releases only geometry/instance buffers created by this helper. */
  dispose(): void;
};

type InstancedAttribute = THREE.InstancedBufferAttribute & {meshPerAttribute?: number; gpuType?: number};

const matrix = new THREE.Matrix4();

function finitePositive(value: number | undefined, fallback: number) {
  return Number.isFinite(value) && value! > 0 ? value! : fallback;
}

function copyInstancedAttribute(source: InstancedAttribute, indices: readonly number[]) {
  const itemSize = source.itemSize;
  const meshPerAttribute = Math.max(1, Math.floor(source.meshPerAttribute ?? 1));
  const array = source.array;
  const copied = new (array.constructor as {new(length: number): typeof array})(indices.length * itemSize);
  for (let output = 0; output < indices.length; output += 1) {
    const sourceIndex = Math.floor(indices[output] / meshPerAttribute);
    const sourceOffset = sourceIndex * itemSize;
    const outputOffset = output * itemSize;
    for (let component = 0; component < itemSize; component += 1) copied[outputOffset + component] = array[sourceOffset + component];
  }
  const result = new THREE.InstancedBufferAttribute(copied, itemSize, source.normalized);
  result.setUsage(source.usage);
  result.gpuType = source.gpuType;
  return result;
}

function setBounds(mesh: THREE.InstancedMesh, padding: number) {
  mesh.computeBoundingBox();
  if (padding > 0 && mesh.boundingBox) {
    // Wind culling uses the expanded box. Computing a sphere from every
    // instance first would discard that entire pass on each grass patch.
    mesh.boundingSphere = mesh.boundingBox.expandByScalar(padding).getBoundingSphere(new THREE.Sphere());
  } else {
    mesh.computeBoundingSphere();
  }
}

/**
 * Splits an InstancedMesh into XZ-local batches without changing instance data.
 * The source remains caller-owned; returned meshes share its material but own
 * cloned geometry and copied per-instance attributes.
 */
export function createInstanceClusters(source: THREE.InstancedMesh, options: InstanceClusterOptions = {}): InstanceClusterSet {
  if (!source?.isInstancedMesh) throw new TypeError('createInstanceClusters requires an InstancedMesh');
  if (source.morphTexture) throw new Error('createInstanceClusters does not remap InstancedMesh.morphTexture');
  const cellSize = finitePositive(options.cellSize, 16);
  const maxInstances = Math.max(1, Math.floor(finitePositive(options.maxInstances, 4096)));
  const padding = Number.isFinite(options.boundsPadding) ? Math.max(0, options.boundsPadding!) : .12;
  const total = Math.min(source.count, source.instanceMatrix.count);
  const cells = new Map<string, number[]>();
  for (let index = 0; index < total; index += 1) {
    source.getMatrixAt(index, matrix);
    const cx = Math.floor(matrix.elements[12] / cellSize);
    const cz = Math.floor(matrix.elements[14] / cellSize);
    const key = `${cx},${cz}`;
    const indices = cells.get(key);
    if (indices) indices.push(index); else cells.set(key, [index]);
  }

  // Clone the blade once without its per-meadow arrays. Each cell below
  // receives just the phase/bend values for the leaves it contains.
  const template = source.geometry.clone();
  const perInstance = Object.entries(source.geometry.attributes)
    .filter(([,attribute]) => (attribute as InstancedAttribute).isInstancedBufferAttribute);
  for (const [name] of perInstance) template.deleteAttribute(name);
  const meshes: THREE.InstancedMesh[] = [];
  for (const indices of cells.values()) {
    for (let start = 0; start < indices.length; start += maxInstances) {
      const selected = indices.slice(start, start + maxInstances);
      const geometry = template.clone();
      for (const [name, attribute] of perInstance) {
        geometry.setAttribute(name, copyInstancedAttribute(attribute as InstancedAttribute, selected));
      }
      const mesh = new THREE.InstancedMesh(geometry, source.material, selected.length);
      mesh.name = `${source.name || 'InstancedMesh'}Cluster${meshes.length}`;
      mesh.up.copy(source.up);
      mesh.position.copy(source.position);
      mesh.quaternion.copy(source.quaternion);
      mesh.scale.copy(source.scale);
      mesh.matrixAutoUpdate = source.matrixAutoUpdate;
      mesh.matrix.copy(source.matrix);
      mesh.matrixWorld.copy(source.matrixWorld);
      mesh.matrixWorldNeedsUpdate = true;
      mesh.castShadow = source.castShadow;
      mesh.receiveShadow = source.receiveShadow;
      mesh.frustumCulled = true;
      mesh.renderOrder = source.renderOrder;
      mesh.visible = source.visible;
      mesh.layers.mask = source.layers.mask;
      for (let output = 0; output < selected.length; output += 1) {
        source.getMatrixAt(selected[output], matrix);
        mesh.setMatrixAt(output, matrix);
      }
      mesh.instanceMatrix.setUsage(source.instanceMatrix.usage);
      mesh.instanceMatrix.needsUpdate = true;
      if (source.instanceColor) {
        mesh.instanceColor = copyInstancedAttribute(source.instanceColor as InstancedAttribute, selected);
        mesh.instanceColor.needsUpdate = true;
      }
      setBounds(mesh, padding);
      meshes.push(mesh);
    }
  }

  template.dispose();
  let disposed = false;
  return {
    meshes,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const mesh of meshes) {
        // InstancedMesh.dispose() releases instanceMatrix/instanceColor GPU
        // attributes through WebGLObjects' dispose listener. Geometry remains
        // separately owned by this helper and is released immediately after.
        mesh.dispose();
        mesh.geometry.dispose();
      }
    },
  };
}
