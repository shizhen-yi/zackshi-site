import * as THREE from 'three';
import {describe, expect, it, vi} from 'vitest';
import {ShaderChunk} from 'three';
import {installPointLightCulling} from '../../world/adventure/point-light-culling';

function compile(material: THREE.Material, fragmentShader = ShaderChunk.lights_fragment_begin) {
  const shader = {vertexShader: '', fragmentShader, uniforms: {}} as Parameters<THREE.Material['onBeforeCompile']>[0];
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader.fragmentShader;
}

describe('point light culling hook', () => {
  it('rejects out-of-range point lights before attenuation and preserves the other light loops', () => {
    const root = new THREE.Group();
    const material = new THREE.MeshStandardMaterial();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    expect(installPointLightCulling(root)).toBe(1);
    const result = compile(material);
    const pointStart = result.indexOf('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )');
    const spotStart = result.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )');
    expect(pointStart).toBeGreaterThanOrEqual(0);
    expect(spotStart).toBeGreaterThan(pointStart);
    const point = result.slice(pointStart, spotStart);
    const cutoff = 'pointLight.distance <= 0.0 || dot( pointOffset, pointOffset ) < pointLight.distance * pointLight.distance';
    expect(point).toContain(cutoff);
    expect(point.indexOf(cutoff)).toBeLessThan(point.indexOf('getPointLightInfo('));
    expect(point).toContain('if ( directLight.visible )');
    expect(point).toContain('RE_Direct( directLight');
    expect(result.slice(spotStart)).toBe(ShaderChunk.lights_fragment_begin.slice(ShaderChunk.lights_fragment_begin.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )')));
  });

  it('expands the real standard shader include while preserving the surrounding shader', () => {
    const root = new THREE.Group();
    const material = new THREE.MeshStandardMaterial();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    expect(installPointLightCulling(root)).toBe(1);
    const source = THREE.ShaderLib.standard.fragmentShader;
    const result = compile(material, source);
    expect(result).not.toContain('#include <lights_fragment_begin>');
    const pointStart = result.indexOf('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )');
    const spotStart = result.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )');
    expect(result.slice(pointStart, spotStart)).toContain('if ( directLight.visible )');
    const includeOffset = source.indexOf('#include <lights_fragment_begin>');
    expect(result.slice(0, includeOffset)).toBe(source.slice(0, includeOffset));
  });

  it('preserves an existing callback and cache key, and is idempotent', () => {
    const root = new THREE.Group();
    const material = new THREE.MeshPhysicalMaterial();
    const callback = vi.fn();
    material.onBeforeCompile = callback;
    material.customProgramCacheKey = () => 'existing-key';
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    expect(installPointLightCulling(root)).toBe(1);
    expect(installPointLightCulling(root)).toBe(0);
    expect(material.customProgramCacheKey()).toBe('existing-key-point-light-culling-v2');
    compile(material);
    expect(callback).toHaveBeenCalledOnce();
  });

  it('handles material arrays and leaves non-standard materials unchanged', () => {
    const root = new THREE.Group();
    const a = new THREE.MeshStandardMaterial(), b = new THREE.MeshBasicMaterial();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), [a, b]));
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    expect(installPointLightCulling(root)).toBe(1);
    expect(a.customProgramCacheKey()).toContain('point-light-culling-v2');
    expect(b.customProgramCacheKey()).not.toContain('point-light-culling-v2');
  });

  it('safely leaves a shader without the exact r184 point marker unchanged', () => {
    const root = new THREE.Group();
    const material = new THREE.MeshStandardMaterial();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    expect(installPointLightCulling(root)).toBe(1);
    const source = 'void main(){RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);}';
    expect(compile(material, source)).toBe(source);
  });
});
