import * as THREE from 'three';
import {CLIFF_LANES,FORMATION_LANES} from './formation';

const GRID=32;
const GLYPH_END=.642;
const SKY_END=.86;

/** Conservative bounds on settled land particles. Keep flight-path exceptions and original index order. */
export class ArrivalPointVisibility {
 private readonly cells: {key:number; bounds:THREE.Box3}[]=[];
 private readonly membership: Uint16Array;
 private readonly active=new Uint8Array(GRID*GRID);
 private readonly wanted=new Uint8Array(GRID*GRID);
 private readonly index:THREE.BufferAttribute;
 private readonly compact=new THREE.BufferGeometry();
 private readonly clip=new THREE.Matrix4();
 private readonly padded=new THREE.Matrix4();
 private readonly guard=new THREE.Matrix4().makeScale(.975,.975,1);
 private readonly extra=new THREE.Matrix4().makeScale(.76,.76,1);
 private readonly frustum=new THREE.Frustum();
 private readonly reserve=new THREE.Frustum();
 private valid=false;
 private afterSky=false;
 private length=0;
 private oldCellCount=0;
 constructor(private readonly geometry:THREE.BufferGeometry,positions:THREE.BufferAttribute){
  this.membership=new Uint16Array(positions.count);
  const boxes:THREE.Box3[]=[];
  const point=new THREE.Vector3();
  const whole=new THREE.Box3().setFromBufferAttribute(positions);
  const width=Math.max(1,whole.max.x-whole.min.x),depth=Math.max(1,whole.max.z-whole.min.z);
  for(let i=0;i<positions.count;i++){
   point.fromBufferAttribute(positions,i);
   const x=Math.min(GRID-1,Math.floor((point.x-whole.min.x)*GRID/width));
   const z=Math.min(GRID-1,Math.floor((point.z-whole.min.z)*GRID/depth));
   const key=x+z*GRID;
   const bounds=boxes[key]??(boxes[key]=new THREE.Box3());
   bounds.expandByPoint(point);
   this.membership[i]=key;
  }
  for(let key=0;key<boxes.length;key++){
   const bounds=boxes[key];if(!bounds)continue;
   // The settling trajectory mixes the target and its 1.08× horizontal relief.
   // Elevation includes the wave, residual lift and per-grain arc. The signature
   // has already ended and the gate stream is explicitly retained below.
   bounds.min.x=Math.min(bounds.min.x,1.08*bounds.min.x)-.02;
   bounds.max.x=Math.max(bounds.max.x,1.08*bounds.max.x)+.02;
   bounds.min.z=Math.min(bounds.min.z,1.08*bounds.min.z)-.02;
   bounds.max.z=Math.max(bounds.max.z,1.08*bounds.max.z)+.02;
   bounds.min.y-=1.2;bounds.max.y+=6;
   this.cells.push({key,bounds});
  }
  this.index=new THREE.BufferAttribute(new Uint32Array(positions.count),1).setUsage(THREE.DynamicDrawUsage);
  this.compact.setIndex(this.index);
  for(const name of Object.keys(geometry.attributes))this.compact.setAttribute(name,geometry.getAttribute(name));
 }
 draw(point:THREE.Points,camera:THREE.Camera,draw:()=>void){
  const geometry=point.geometry,uniforms=(point.material as THREE.ShaderMaterial).uniforms;
  const travel=uniforms.uProgress.value;
  if(geometry!==this.geometry || geometry.drawRange.start!==0 || geometry.drawRange.count===0 ||
     uniforms.uMode.value!==1 || travel<GLYPH_END || uniforms.uReleaseSeconds.value<1.12 ||
     uniforms.uReleaseCarry.value!==0 || uniforms.uMetalReleaseCount.value!==0 || !geometry.getAttribute('aSeed')){
   draw();return;
  }
  camera.updateWorldMatrix(true,false);point.updateWorldMatrix(true,false);
  this.clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(point.matrixWorld);
  this.frustum.setFromProjectionMatrix(this.padded.multiplyMatrices(this.guard,this.clip),camera.coordinateSystem,camera.reversedDepth);
  let dirty=!this.valid || (travel>=SKY_END)!==this.afterSky,cellCount=0;
  for(const {key,bounds} of this.cells){
   const seen=this.frustum.intersectsBox(bounds);this.wanted[key]=Number(seen);
   if(seen){cellCount++;if(!this.active[key])dirty=true;}
  }
  if(dirty || cellCount<this.oldCellCount*.72){
   this.reserve.setFromProjectionMatrix(this.padded.multiplyMatrices(this.extra,this.clip),camera.coordinateSystem,camera.reversedDepth);
   for(const {key,bounds} of this.cells)this.active[key]=Number(this.wanted[key]||this.reserve.intersectsBox(bounds));
   const seeds=geometry.getAttribute('aSeed');let offset=0;
   const afterSky=travel>=SKY_END;
   for(let i=0;i<this.membership.length;i++){
    if(afterSky && i%FORMATION_LANES<=CLIFF_LANES)continue;
    if(this.active[this.membership[i]] || seeds.getX(i)>=.975)this.index.array[offset++]=i;
   }
   this.length=offset;this.valid=true;this.afterSky=afterSky;this.oldCellCount=cellCount;
   this.index.clearUpdateRanges();this.index.addUpdateRange(0,offset);this.index.needsUpdate=true;
  }
  let lo=0,hi=this.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(this.index.array[mid]<geometry.drawRange.count)lo=mid+1;else hi=mid;}
  this.compact.setDrawRange(0,lo);point.geometry=this.compact;
  try{draw();}finally{point.geometry=geometry;}
 }
 dispose(){this.compact.dispose();}
}
