import * as THREE from 'three';
import {terrainHeight} from './terrain';
import {architecturalFootPositions} from './architectural-layout';

/** World-space placement of an arch whose two pillars are 7.4m apart. */
export type ArchitecturalArch = {
 x:number;
 z:number;
 rotation?:number;
};

export type ArchitecturalGroundingOptions = {
 /** Reuse the environment's dry-stone PBR material when available. */
 rockMaterial?:THREE.Material;
 seed?:number;
};

export type ArchitecturalGrounding = {
 dispose:()=>void;
};

function random(seed:number){
 let state=seed>>>0;
 return ()=>((state=Math.imul(1664525,state)+1013904223)>>>0)/4294967296;
}

/**
 * Add small, embedded masonry debris and mineral/moss contact fragments at
 * existing arch feet. All geometry is below the walking scale (<= 0.16m),
 * follows the same terrainHeight field as the playable surface, and adds no
 * collision entries. The deliberately sparse instancing keeps this at three
 * draw calls for both arches.
 */
export function addArchitecturalGrounding(
 parent:THREE.Group,
 arches:readonly ArchitecturalArch[],
 options:ArchitecturalGroundingOptions={},
):ArchitecturalGrounding {
 const rand=random(options.seed??0x4a726368);
 const ownedMaterials:THREE.Material[]=[];
 const rockMaterial=options.rockMaterial??new THREE.MeshStandardMaterial({color:'#aeb9b7',roughness:.92,metalness:.03});
 if(!options.rockMaterial)ownedMaterials.push(rockMaterial);
 // The fragments use per-instance tints. Their geometry has no vertex
 // colors, so only the instance color attribute should enter the shader.
 const fragmentMaterial=new THREE.MeshStandardMaterial({roughness:1});
 ownedMaterials.push(fragmentMaterial);

 // One shared low-poly chip shape keeps the detail readable without turning
 // each foot into a collection of tiny draw calls.
 const chipGeometry=new THREE.IcosahedronGeometry(1,1);
 chipGeometry.setAttribute('color',new THREE.Float32BufferAttribute(new Array(chipGeometry.getAttribute('position').count*3).fill(1),3));
 const soilGeometry=new THREE.CylinderGeometry(1,1.08,.06,7,1,false);
 const mossGeometry=new THREE.CylinderGeometry(1,.82,.035,7,1,false);
 const chips=new THREE.InstancedMesh(chipGeometry,rockMaterial,arches.length*16);
 const soil=new THREE.InstancedMesh(soilGeometry,fragmentMaterial,arches.length*8);
 const moss=new THREE.InstancedMesh(mossGeometry,fragmentMaterial,arches.length*8);
 chips.name='ArchitecturalGroundingChips';soil.name='ArchitecturalGroundingMineral';moss.name='ArchitecturalGroundingMoss';
 chips.castShadow=chips.receiveShadow=true;
 soil.receiveShadow=true;moss.receiveShadow=true;
 const dummy=new THREE.Object3D();
 const tint=new THREE.Color();
 const up=new THREE.Vector3(0,1,0),normal=new THREE.Vector3();
 const alignToGround=(x:number,z:number,turn:number)=>{
  const e=.16;
  normal.set(terrainHeight(x-e,z)-terrainHeight(x+e,z),2*e,terrainHeight(x,z-e)-terrainHeight(x,z+e)).normalize();
  dummy.quaternion.setFromUnitVectors(up,normal);dummy.rotateY(turn);
 };
 let chipIndex=0,soilIndex=0,mossIndex=0;

 for(const arch of arches){
  for(const pillar of architecturalFootPositions({...arch,rotation:arch.rotation??0})){
   // A broken ring of chips is intentionally biased toward the approach side;
   // no continuous dark decal or perfectly radial halo is produced.
   for(let i=0;i<8;i++){
    const a=rand()*Math.PI*2;
    const radius=1.1+rand()*.6;
    const x=pillar.x+Math.cos(a)*radius,z=pillar.z+Math.sin(a)*radius;
    // IcosahedronGeometry has a unit-radius envelope, so keep the scaled
    // vertical diameter below 0.16m rather than treating `size` as a radius.
    const size=.045+rand()*.045;
    dummy.position.set(x,terrainHeight(x,z)+.018+rand()*.012,z);
    dummy.rotation.set(rand()*.8,rand()*Math.PI*2,rand()*.8);
    dummy.scale.set(size*(.75+rand()*.55),size*(.38+rand()*.28),size*(.7+rand()*.6));
    dummy.updateMatrix();chips.setMatrixAt(chipIndex++,dummy.matrix);
   }
   for(let i=0;i<4;i++){
    const a=rand()*Math.PI*2;
    const radius=1.0+rand()*.5;
    const x=pillar.x+Math.cos(a)*radius,z=pillar.z+Math.sin(a)*radius;
    const size=.22+rand()*.2;
    // Embed the thin fragment and align it to the local slope so its edge
    // blends into the terrain instead of hovering above the downhill side.
    dummy.position.set(x,terrainHeight(x,z)+.008,z);alignToGround(x,z,rand()*Math.PI*2);dummy.scale.set(size*(.7+rand()*.55),1,size*(.55+rand()*.7));dummy.updateMatrix();
    soil.setMatrixAt(soilIndex++,dummy.matrix);soil.setColorAt(soilIndex-1,tint.setHSL(.12+rand()*.10,.17,.40+rand()*.12,THREE.SRGBColorSpace));
    const mossRadius=1.05+rand()*.45;
    const mx=pillar.x+Math.cos(a+1.4)*mossRadius,mz=pillar.z+Math.sin(a+1.4)*mossRadius;const mossSize=.14+rand()*.2;
    // Only the upper surface of this 35mm fragment emerges from the slope.
    dummy.position.set(mx,terrainHeight(mx,mz)+.003,mz);alignToGround(mx,mz,rand()*Math.PI*2);dummy.scale.set(mossSize*(.8+rand()*.5),1,mossSize*(.5+rand()*.7));dummy.updateMatrix();
    moss.setMatrixAt(mossIndex++,dummy.matrix);moss.setColorAt(mossIndex-1,tint.setHSL(.25+rand()*.08,.23,.30+rand()*.09,THREE.SRGBColorSpace));
   }
  }
 }
 chips.instanceMatrix.needsUpdate=true;soil.instanceMatrix.needsUpdate=true;moss.instanceMatrix.needsUpdate=true;
 if(soil.instanceColor)soil.instanceColor.needsUpdate=true;
 if(moss.instanceColor)moss.instanceColor.needsUpdate=true;
 parent.add(chips,soil,moss);
 return {dispose(){
  parent.remove(chips,soil,moss);chipGeometry.dispose();soilGeometry.dispose();mossGeometry.dispose();ownedMaterials.forEach(material=>material.dispose());
 }};
}

