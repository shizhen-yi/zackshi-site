import * as THREE from 'three';

function isTexture(value: unknown): value is THREE.Texture {
  return Boolean(value && typeof value === 'object' && (value as {isTexture?: boolean}).isTexture === true);
}

function hasImage(texture: THREE.Texture) {
  const image = texture.image;
  if (Array.isArray(image)) return image.length > 0 && image.some(Boolean);
  return Boolean(image);
}

function addTexture(value: unknown, result: THREE.Texture[], seen: Set<THREE.Texture>) {
  if (!isTexture(value) || value.isRenderTargetTexture === true || !hasImage(value) || seen.has(value)) return;
  seen.add(value);
  result.push(value);
}

function collectUniformValue(value: unknown, result: THREE.Texture[], seen: Set<THREE.Texture>) {
  if (Array.isArray(value)) {
    for (const item of value) collectUniformValue(item, result, seen);
    return;
  }
  addTexture(value, result, seen);
}

function collectMaterial(material: THREE.Material, result: THREE.Texture[], seen: Set<THREE.Texture>) {
  // Texture-bearing material fields are enumerable in Three, including maps
  // added by custom material subclasses. Do not recurse into arbitrary
  // objects: uniforms are handled explicitly below and Texture.source would
  // otherwise make the traversal needlessly broad.
  for (const value of Object.values(material)) addTexture(value, result, seen);
  const uniforms = (material as THREE.ShaderMaterial).uniforms;
  if (uniforms) for (const uniform of Object.values(uniforms)) collectUniformValue(uniform?.value, result, seen);
}

function collectUserTextures(userData: Record<string, unknown>, result: THREE.Texture[], seen: Set<THREE.Texture>) {
  const extraTextures = userData.extraTextures;
  if (Array.isArray(extraTextures)) for (const texture of extraTextures) addTexture(texture, result, seen);
}

/**
 * Collect already decoded textures that may be uploaded before the first
 * interactive frame. This is deliberately observational: no Source, sampler,
 * repeat, color space, or visibility state is changed.
 */
export function collectStartupTextures(scene: THREE.Scene): THREE.Texture[] {
  const result: THREE.Texture[] = [];
  const seen = new Set<THREE.Texture>();
  scene.traverse(object => {
    collectUserTextures(object.userData as Record<string, unknown>, result, seen);
    const drawable = object as THREE.Mesh | THREE.Line | THREE.Points | THREE.Sprite;
    const material = drawable.material;
    if (Array.isArray(material)) for (const item of material) collectMaterial(item, result, seen);
    else if (material) collectMaterial(material, result, seen);
  });
  collectUserTextures(scene.userData as Record<string, unknown>, result, seen);
  addTexture(scene.environment, result, seen);
  addTexture(scene.background, result, seen);
  return result;
}
