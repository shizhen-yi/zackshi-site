import {fetchGzip} from './fetch-gzip';
import * as THREE from 'three';

/** Geometry streams use the original vertex layout. The footprint and height sampler keep the full mesh. */
export function arrivalTerrainIndex(mesh:THREE.Mesh,asset:'basin'|'mountain',indexCount:number) {
 const source=mesh.geometry;
 let compact:THREE.BufferGeometry|undefined, disposed=false;
 async function load(){
  const index=source.getIndex();
  if(!index||index.count!==345600||source.getAttribute('position').count!==58081)return;
  try{
   const data=await fetchGzip('/adventure-terrain-lod/'+asset+'.delta.gz');
   if(disposed||data.byteLength!==indexCount*2)return;
   // Adjacent triangle corners reuse nearby vertices. Sum their deltas modulo 2^16.
   const indices=new Uint16Array(data);
   for(let i=0,vertex=0;i<indices.length;i++){
    vertex=(vertex+indices[i])&0xffff;
    if(vertex>=58081)return;
    indices[i]=vertex;
   }
   const geometry=new THREE.BufferGeometry();
   for(const name of Object.keys(source.attributes))geometry.setAttribute(name,source.getAttribute(name));
   geometry.setIndex(new THREE.BufferAttribute(indices,1));
   geometry.boundingSphere=source.boundingSphere;
   geometry.boundingBox=source.boundingBox;
   compact=geometry;
  }catch{ /* Optional streaming detail. The complete original remains available. */ }
 }
 return {
  load,
  draw(render:()=>void){
   if(!compact){render();return;}
   const previous=mesh.geometry;
   mesh.geometry=compact;
   try{render();}finally{mesh.geometry=previous;}
  },
  dispose(){disposed=true;compact?.dispose();}
 };
}
