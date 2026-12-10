import type * as THREE from 'three';

export type TextureUploadRenderer = {initTexture(texture: THREE.Texture): void};
export type TextureUploadClock = () => number;
export type TextureUploadSnapshot = {
  count: number;
  maxUploadMs: number;
  pending: number;
};

type VersionRecord = {textureVersion: number; sourceVersion: number};

/**
 * Spreads post-bootstrap texture uploads over frames without changing any
 * Texture sampler or Source data. Source versions are tracked separately so
 * a replacement shared by clones invalidates every live sampler once.
 */
export function createTextureUploadQueue(
  renderer: TextureUploadRenderer,
  textures: readonly THREE.Texture[],
  now: TextureUploadClock = () => performance.now(),
) {
  const tracked = [...new Set(textures)];
  const prepared = new Map<THREE.Texture, VersionRecord>();
  let disposed = false;
  let count = 0;
  let maxUploadMs = 0;

  const current = (texture: THREE.Texture): VersionRecord => ({
    textureVersion: texture.version,
    sourceVersion: texture.source.version,
  });
  const changed = (texture: THREE.Texture) => {
    const record = prepared.get(texture);
    const version = current(texture);
    return !record || record.textureVersion !== version.textureVersion || record.sourceVersion !== version.sourceVersion;
  };
  const pendingTextures = () => tracked.filter(changed);

  return {
    markPrepared() {
      if (disposed) return;
      prepared.clear();
      for (const texture of tracked) prepared.set(texture, current(texture));
    },
    flush(budgetMs = 4) {
      if (disposed) return;
      const budget = Number.isFinite(budgetMs) ? Math.max(0, budgetMs) : 0;
      const started = now();
      let uploaded = 0;
      for (const texture of pendingTextures()) {
        // Always process one pending texture, even when the measured budget is
        // already exhausted; otherwise a zero/very small budget can starve the
        // queue forever on a busy frame.
        if (uploaded > 0 && now() - started >= budget) break;
        const before = now();
        renderer.initTexture(texture);
        const after = now();
        prepared.set(texture, current(texture));
        count += 1;
        uploaded += 1;
        maxUploadMs = Math.max(maxUploadMs, Math.max(0, after - before));
      }
    },
    snapshot(): TextureUploadSnapshot {
      return {count, maxUploadMs, pending: disposed ? 0 : pendingTextures().length};
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      prepared.clear();
    },
  };
}
