import {describe, expect, it, vi} from 'vitest';
import * as THREE from 'three';
import {createTextureUploadQueue} from '../../world/adventure/texture-upload-queue';

function texture(name: string) {
  const value = new THREE.Texture({name, width: 2, height: 2} as never);
  value.name = name;
  return value;
}

describe('texture upload queue', () => {
  it('tracks texture and shared Source versions and uploads changed clones', () => {
    const base = texture('base');
    const clone = base.clone();
    const initTexture = vi.fn();
    const queue = createTextureUploadQueue({initTexture}, [base, clone]);
    queue.markPrepared();
    expect(queue.snapshot()).toMatchObject({count: 0, pending: 0});

    base.needsUpdate = true;
    expect(queue.snapshot().pending).toBe(2);
    queue.flush(0);
    expect(initTexture).toHaveBeenCalledTimes(1);
    expect(queue.snapshot()).toMatchObject({count: 1, pending: 1});
    queue.flush(0);
    expect(initTexture).toHaveBeenCalledTimes(2);
    expect(queue.snapshot()).toMatchObject({count: 2, pending: 0});
    expect(base.source).toBe(clone.source);
  });

  it('respects a time budget after making at least one attempt', () => {
    const first = texture('first'), second = texture('second');
    const clock = vi.fn(() => 0);
    const initTexture = vi.fn();
    const queue = createTextureUploadQueue({initTexture}, [first, second], clock);
    queue.markPrepared(); first.needsUpdate = true; second.needsUpdate = true;
    queue.flush(4);
    expect(initTexture).toHaveBeenCalledTimes(2);
    clock.mockImplementationOnce(() => 0).mockImplementationOnce(() => 9).mockImplementation(() => 9);
    first.needsUpdate = true; second.needsUpdate = true;
    queue.flush(4);
    expect(initTexture).toHaveBeenCalledTimes(3);
    expect(queue.snapshot().pending).toBe(1);
  });

  it('keeps a failed texture pending and propagates the original error', () => {
    const value = texture('error');
    const error = new Error('init failed');
    const initTexture = vi.fn(() => { throw error; });
    const queue = createTextureUploadQueue({initTexture}, [value]);
    queue.markPrepared(); value.needsUpdate = true;
    expect(() => queue.flush()).toThrow(error);
    expect(queue.snapshot()).toMatchObject({count: 0, pending: 1});
  });

  it('stops after dispose and makes dispose idempotent', () => {
    const value = texture('disposed');
    const initTexture = vi.fn();
    const queue = createTextureUploadQueue({initTexture}, [value]);
    queue.markPrepared(); value.needsUpdate = true;
    queue.dispose(); queue.dispose(); queue.flush();
    expect(initTexture).not.toHaveBeenCalled();
    expect(queue.snapshot()).toMatchObject({count: 0, pending: 0});
  });
});
