import * as THREE from 'three';

/** Geometry streams use the original vertex layout. The footprint and height sampler keep the full mesh. */
export function arrivalTerrainIndex(mesh:THREE.Mesh,asset:string,indexCount:number) {
 const source=mesh.geometry;
 let compact:THREE.BufferGeometry|undefined, disposed=false;
 async function load(){
  const index=source.getIndex();
  if(!index||index.count!==345600||source.getAttribute('position').count!==58081)return;
  try{
   const response=await fetch('/adventure-terrain-lod/'+asset+'.u16');
   if(!response.ok)return;
   const data=await response.arrayBuffer();
   if(disposed||data.byteLength!==indexCount*2)return;
   const indices=new Uint16Array(data);
   for(const i of indices)if(i>=58081)return;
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
