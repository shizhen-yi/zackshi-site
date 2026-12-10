import * as THREE from 'three';
import type {AdventureBloomOutputPass} from './bloom-output-pass';

/** The other Composer target carries the previous raw HDR frame and its depth. */
export class NativeTemporalResolve {
 private previousTarget: THREE.WebGLRenderTarget | undefined;
 private previousWidth = 0;
 private previousHeight = 0;
 private previousStationary = false;
 private previousProjection = new THREE.Matrix4();
 private currentProjection = new THREE.Matrix4();
 private clipToPrevious = new THREE.Matrix4();
 private original = new THREE.Matrix4();
 private originalInverse = new THREE.Matrix4();
 private sample = 0;
 private resolutions = 0;
 private steadyResolutions = 0;

 reset() {
  this.previousTarget = undefined;
  this.sample = 0;
 }

 render(camera: THREE.PerspectiveCamera, current: THREE.WebGLRenderTarget, previous: THREE.WebGLRenderTarget,
   output: AdventureBloomOutputPass, draw: () => void, active: boolean, stationary: boolean) {
  if (!active) {
   this.reset();
   output.setTemporalFrame(null, null, null, null);
   draw();
   return;
  }

  this.original.copy(camera.projectionMatrix);
  this.originalInverse.copy(camera.projectionMatrixInverse);
  camera.updateMatrixWorld(true);
  const jitter = this.sample % 2 === 0 ? .25 : -.25;
  camera.projectionMatrix.elements[8] += 2 * jitter / current.width;
  camera.projectionMatrix.elements[9] -= 2 * jitter / current.height;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  // Keep both raw coverage positions centered on the display pixel. The
  // history transform follows the camera, without canceling the alternating
  // subpixel sample. On a still camera the two positions average in place.
  this.currentProjection.multiplyMatrices(this.original, camera.matrixWorldInverse);

  const sameDimensions = current.width === this.previousWidth && current.height === this.previousHeight;
  if (previous === this.previousTarget && sameDimensions && previous.depthTexture && current.depthTexture) {
   this.clipToPrevious.multiplyMatrices(camera.matrixWorld, this.originalInverse);
   this.clipToPrevious.premultiply(this.previousProjection);
   const steady = stationary && this.previousStationary && this.currentProjection.elements.every((value,index) =>
    Math.abs(value-this.previousProjection.elements[index])<.00004);
   output.setTemporalFrame(previous.texture, previous.depthTexture, current.depthTexture, this.clipToPrevious, steady);
   this.resolutions += 1;
   if(steady)this.steadyResolutions += 1;
  } else {
   output.setTemporalFrame(null, null, null, null);
  }

  try {
   draw();
   this.previousTarget = current;
   this.previousWidth = current.width;
   this.previousHeight = current.height;
   this.previousStationary = stationary;
   this.previousProjection.copy(this.currentProjection);
   this.sample += 1;
  } finally {
   camera.projectionMatrix.copy(this.original);
   camera.projectionMatrixInverse.copy(this.originalInverse);
  }
 }

 snapshot() { return {historyReady: Boolean(this.previousTarget), sequence: this.sample, resolvedFrames: this.resolutions,steadyFrames:this.steadyResolutions}; }
}
