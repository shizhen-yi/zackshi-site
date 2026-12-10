import {describe, expect, it} from 'vitest';
import * as THREE from 'three';
import {AdventureBloomOutputPass} from '../../world/adventure/bloom-output-pass';
import {NativeTemporalResolve} from '../../world/adventure/native-temporal-resolve';

function fixture() {
 const resolve = new NativeTemporalResolve();
 const output = new AdventureBloomOutputPass();
 const target = () => new THREE.WebGLRenderTarget(2880, 1800, {depthTexture: new THREE.DepthTexture(2880, 1800)});
 const first = target();
 const second = target();
 const camera = new THREE.PerspectiveCamera(52, 1.6, .12, 1300);
 camera.position.set(4, 3, 24);
 camera.lookAt(0, 2, 8);
 return {resolve, output, first, second, camera};
}

describe('native temporal exploration', () => {
 it('reprojects an unjittered screen position and restores the camera after drawing', () => {
  const {resolve,output,first,second,camera}=fixture();
  const unjittered=camera.projectionMatrix.clone();
  const past=new THREE.Matrix4();
  resolve.render(camera,first,second,output,()=>{
   expect(camera.projectionMatrix.equals(unjittered)).toBe(false);
   past.multiplyMatrices(unjittered,camera.matrixWorldInverse);
  },true,true);
  expect(camera.projectionMatrix.equals(unjittered)).toBe(true);

  camera.position.x+=.32;
  camera.lookAt(.1,2,8);
  resolve.render(camera,second,first,output,()=>{
   const uniforms=output.material.uniforms;
   expect(uniforms.previousColor.value).toBe(first.texture);
   expect(uniforms.previousDepth.value).toBe(first.depthTexture);
   expect(uniforms.currentDepth.value).toBe(second.depthTexture);
   expect(uniforms.steadyCoverage.value).toBe(false);
   const world=new THREE.Vector4(2,3,9,1);
   const now=new THREE.Matrix4().multiplyMatrices(unjittered,camera.matrixWorldInverse);
   const actual=world.clone().applyMatrix4(now).applyMatrix4(uniforms.clipToPrevious.value);
   const expected=world.clone().applyMatrix4(past);
   actual.toArray().forEach((value,index)=>expect(value).toBeCloseTo(expected.toArray()[index],10));
  },true,true);
  expect(camera.projectionMatrix.equals(unjittered)).toBe(true);
 });

 it('averages a stationary pair and drops history on resize and inactive frames', () => {
  const {resolve,output,first,second,camera}=fixture();
  const use=(current:THREE.WebGLRenderTarget,previous:THREE.WebGLRenderTarget,active=true)=>
   resolve.render(camera,current,previous,output,()=>{},active,true);
  use(first,second);
  expect(output.material.uniforms.useTemporal.value).toBe(false);
  use(second,first);
  expect(output.material.uniforms.steadyCoverage.value).toBe(true);
  first.setSize(1440,900);
  second.setSize(1440,900);
  use(first,second);
  expect(output.material.uniforms.useTemporal.value).toBe(false);
  use(second,first);
  expect(output.material.uniforms.steadyCoverage.value).toBe(true);
  use(first,second,false);
  expect(resolve.snapshot().historyReady).toBe(false);
  expect(output.material.uniforms.useTemporal.value).toBe(false);
  expect(output.material.uniforms.steadyCoverage.value).toBe(false);
 });
});
