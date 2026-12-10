import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {AdventureBloomOutputPass} from '../../world/adventure/bloom-output-pass';

function renderer(){
 return {
  toneMapping:THREE.ACESFilmicToneMapping,
  toneMappingExposure:.98,
  outputColorSpace:THREE.SRGBColorSpace,
  setRenderTarget:()=>{},
  render:()=>{},
  clear:()=>{},
  autoClearColor:true,autoClearDepth:true,autoClearStencil:true,
 } as unknown as THREE.WebGLRenderer;
}

describe('High bloom output pass',()=>{
 it('keeps the exact OutputShader tone/transfer path and updates both inputs',()=>{
  const pass=new AdventureBloomOutputPass();pass.renderToScreen=true;
  const base=new THREE.Texture(),bloom=new THREE.Texture(),r=renderer();
  pass.setBloomTexture(bloom);pass.render(r,{} as THREE.WebGLRenderTarget,{texture:base} as THREE.WebGLRenderTarget,.016,false);
  const material=pass.material as THREE.RawShaderMaterial;
  expect(pass.needsSwap).toBe(true);
  expect(material.uniforms.tDiffuse.value).toBe(base);
  expect(material.uniforms.tBloom.value).toBe(bloom);
  expect(material.uniforms.bloomEnabled.value).toBe(1);
  expect(material.uniforms.toneMappingExposure.value).toBe(.98);
  expect(material.defines).toHaveProperty('ACES_FILMIC_TONE_MAPPING');
  expect(material.defines).toHaveProperty('SRGB_TRANSFER');
  expect(material.fragmentShader).toContain('ACESFilmicToneMapping');
  expect(material.fragmentShader).toContain('sRGBTransferOETF');
  // Fail on an upstream OutputShader change instead of silently dropping
  // the bloom addition or applying it after display conversion.
  expect(material.fragmentShader).toContain('if ( bloomEnabled > 0.5 ) gl_FragColor += texture2D( tBloom, vUv );');
  expect(material.fragmentShader.indexOf('tBloom, vUv')).toBeLessThan(material.fragmentShader.indexOf('ACESFilmicToneMapping'));
  r.toneMapping=THREE.NeutralToneMapping;r.toneMappingExposure=1.2;r.outputColorSpace=THREE.LinearSRGBColorSpace;
  pass.render(r,{} as THREE.WebGLRenderTarget,{texture:base} as THREE.WebGLRenderTarget,.016,false);
  expect(material.uniforms.toneMappingExposure.value).toBe(1.2);
  expect(material.defines).toHaveProperty('NEUTRAL_TONE_MAPPING');
  expect(material.defines).not.toHaveProperty('ACES_FILMIC_TONE_MAPPING');
  expect(material.defines).not.toHaveProperty('SRGB_TRANSFER');
  pass.setBloomTexture(null);
  expect(material.uniforms.tBloom.value).toBeNull();
  expect(material.uniforms.bloomEnabled.value).toBe(0);
  pass.dispose();base.dispose();bloom.dispose();
 });

 it('requires the second reference swap after screen rendering',()=>{
  const pass=new AdventureBloomOutputPass();
  let read='single',write='msaa';
  const swap=()=>{const old=read;read=write;write=old;};
  // Scene direct pass writes current write target and swaps once first.
  swap();expect(read).toBe('msaa');expect(write).toBe('single');
  expect(pass.needsSwap).toBe(true);swap();
  expect(read).toBe('single');expect(write).toBe('msaa');
  pass.dispose();
 });
});
