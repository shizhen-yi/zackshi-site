import * as THREE from 'three';

export function collectStartupGeometry(scene: THREE.Scene): THREE.BufferGeometry[] {
  const geometries = new Set<THREE.BufferGeometry>();
  scene.traverse(object => {
    if (object instanceof THREE.Mesh && object.geometry.getAttribute('position')?.count >= 2048) {
      geometries.add(object.geometry);
    }
  });
  return [...geometries];
}

/** Upload vertex attributes through Three's scene traversal before the visible draw. */
export function createGeometryUploader(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, camera: THREE.Camera) {
  const placeholder = new THREE.BufferGeometry();
  // With no materials, traversal uploads the attributes without adding a
  // render item. The normal bake still binds each index buffer.
  const proxy = new THREE.Mesh(placeholder, []);
  proxy.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(proxy);

  return {
    upload(geometry: THREE.BufferGeometry) {
      const previous = renderer.getRenderTarget();
      const face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
      const autoClear = renderer.autoClear;
      try {
        proxy.geometry = geometry;
        renderer.autoClear = false;
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      } finally {
        proxy.geometry = placeholder;
        renderer.autoClear = autoClear;
        renderer.setRenderTarget(previous, face, level);
      }
    },
    dispose() {
      placeholder.dispose();
    },
  };
}
