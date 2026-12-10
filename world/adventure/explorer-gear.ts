import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

/** Authored expedition equipment attached to the existing Vanguard/Mixamo explorer. */
export function attachExpeditionGear(model: THREE.Group): void {
  const spine = model.getObjectByName('mixamorig:Spine2') ?? model.getObjectByName('mixamorigSpine2');
  if (!spine) return;
  model.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(model);
  const h = Math.max(bounds.max.y - bounds.min.y, 0.001);
  spine.updateWorldMatrix(true, false);
  const boneScale = new THREE.Vector3(); spine.getWorldScale(boneScale);
  const gear = new THREE.Group(); gear.name = 'ExpeditionGear';
  gear.scale.set(1 / Math.max(Math.abs(boneScale.x), .001), 1 / Math.max(Math.abs(boneScale.y), .001), 1 / Math.max(Math.abs(boneScale.z), .001));

  const bronze = new THREE.MeshStandardMaterial({color: '#867255', metalness: .72, roughness: .4, envMapIntensity:.55});
  const bronzeDark = new THREE.MeshStandardMaterial({color: '#343d39', metalness: .52, roughness: .38});
  const brushedSilver = new THREE.MeshStandardMaterial({color: '#aeb9b9', metalness: .4, roughness: .6, envMapIntensity:.34});
  const strap = new THREE.MeshStandardMaterial({color: '#48544a', metalness: .08, roughness: .88});
  const noise = new Uint8Array([112,126,118,121,109,128,116,124,125,115,130,111,119,127,113,123]);
  const fabricPixels = new Uint8Array(4 * 4 * 4); noise.forEach((value,index)=>fabricPixels.set([value,value,value,255],index * 4));
  const fabricTexture = new THREE.DataTexture(fabricPixels,4,4,THREE.RGBAFormat,THREE.UnsignedByteType);
  fabricTexture.colorSpace=THREE.NoColorSpace; fabricTexture.wrapS=fabricTexture.wrapT=THREE.RepeatWrapping; fabricTexture.repeat.set(5,9); fabricTexture.needsUpdate=true;
  const fabric = new THREE.MeshStandardMaterial({color:'#606e5f',map:fabricTexture,metalness:.06,roughness:.86,envMapIntensity:.65});

  const bake=(geometry:THREE.BufferGeometry,position?:THREE.Vector3,rotation?:THREE.Euler,scale?:THREE.Vector3)=>{
    const matrix=new THREE.Matrix4();matrix.compose(position??new THREE.Vector3(),new THREE.Quaternion().setFromEuler(rotation??new THREE.Euler()),scale??new THREE.Vector3(1,1,1));geometry.applyMatrix4(matrix);return geometry;
  };
  const merge=(parts:THREE.BufferGeometry[])=>{
    // RoundedBoxGeometry is non-indexed while the stock Three geometries used
    // for the same draw are indexed. BufferGeometryUtils rejects mixed index
    // state, so normalize every source to non-indexed before merging.
    const normalized=parts.map(part=>{
      if(!part.index)return part;
      const copy=part.toNonIndexed(); part.dispose(); return copy;
    });
    let result:THREE.BufferGeometry|null=null;
    try { result=mergeGeometries(normalized,false); }
    finally { normalized.forEach(part=>part.dispose()); }
    if(!result)throw new Error('Expedition gear geometries could not be merged');
    // Keep the source smooth normals across capsule/tube seams. Recomputing
    // them after expansion would turn every triangle into a visible facet.
    return result;
  };

  // Soft shell: curved capsule profile follows the torso instead of reading as
  // a rectangular voxel pack.
  const pack=new THREE.CapsuleGeometry(h*.085,h*.10,8,24);pack.scale(.98,1,.5);pack.translate(0,h*.005,-h*.145);
  const packMesh=new THREE.Mesh(pack,fabric);packMesh.castShadow=packMesh.receiveShadow=true;gear.add(packMesh);

  // Shoulder straps and thin seams share one low-gloss draw call.
  const strapParts:THREE.BufferGeometry[]=[];
  for(const x of [-1,1]){
    const path=new THREE.CatmullRomCurve3([new THREE.Vector3(x*h*.075,h*.13,-h*.12),new THREE.Vector3(x*h*.09,h*.055,-h*.17),new THREE.Vector3(x*h*.075,-h*.09,-h*.14)]);
    const band=new THREE.TubeGeometry(path,12,h*.012,6,false);const vertices=band.getAttribute('position');
    for(let ring=0;ring<=12;ring++)for(let side=0;side<=6;side++){const center=path.getPointAt(ring/12),index=ring*7+side;vertices.setZ(index,center.z+(vertices.getZ(index)-center.z)*.42);}band.computeVertexNormals();strapParts.push(band);
  }
  const seamPath=new THREE.CatmullRomCurve3([new THREE.Vector3(-h*.079,h*.12,-h*.133),new THREE.Vector3(-h*.095,h*.045,-h*.181),new THREE.Vector3(-h*.079,-h*.075,-h*.151)]);
  const seam=new THREE.TubeGeometry(seamPath,12,h*.0032,5,false),seamMirror=seam.clone();seamMirror.scale(-1,1,1);strapParts.push(seam,seamMirror);
  const strapMesh=new THREE.Mesh(merge(strapParts),strap);strapMesh.castShadow=strapMesh.receiveShadow=true;gear.add(strapMesh);

  // Segmented protective frame, precision ticks and four strap buckles share
  // one restrained metal draw call. The large gold capsule was intentionally
  // replaced by rails so the fabric pack remains the dominant silhouette.
  const hardParts:THREE.BufferGeometry[]=[];
  for(const x of [-h*.05,h*.05]) hardParts.push(bake(new RoundedBoxGeometry(h*.016,h*.145,h*.016,3,h*.004),new THREE.Vector3(x,h*.015,-h*.196)));
  for(const y of [h*.087,-h*.057]) hardParts.push(bake(new RoundedBoxGeometry(h*.116,h*.016,h*.016,3,h*.004),new THREE.Vector3(0,y,-h*.196)));
  hardParts.push(bake(new THREE.TorusGeometry(h*.047,h*.006,8,32),new THREE.Vector3(h*.08,h*.015,-h*.222)));
  const dialCenter=new THREE.Vector3(h*.08,h*.015,-h*.227);
  for(let i=0;i<12;i++){const angle=i/12*Math.PI*2;hardParts.push(bake(new THREE.BoxGeometry(h*.004,h*.015,h*.003),new THREE.Vector3(dialCenter.x+Math.cos(angle)*h*.036,dialCenter.y+Math.sin(angle)*h*.036,dialCenter.z),new THREE.Euler(0,0,angle-Math.PI/2),new THREE.Vector3(1,i%3===0?1:.64,1)));}
  hardParts.push(bake(new THREE.BoxGeometry(h*.004,h*.035,h*.003),new THREE.Vector3(dialCenter.x,dialCenter.y,dialCenter.z-h*.003),new THREE.Euler(0,0,-.35)));
  hardParts.push(bake(new THREE.CylinderGeometry(h*.008,h*.008,h*.009,12),dialCenter,new THREE.Euler(Math.PI/2)));
  for(const x of [-1,1])for(const y of [h*.095,-h*.055])hardParts.push(bake(new RoundedBoxGeometry(h*.035,h*.018,h*.012,2,h*.004),new THREE.Vector3(x*h*.082,y,-h*.18)));
  // Small waist catches continue the load path around the body without adding
  // another luminous prop or changing the avatar's proportions.
  for(const x of [-1,1]) hardParts.push(bake(new RoundedBoxGeometry(h*.027,h*.021,h*.014,3,h*.004),new THREE.Vector3(x*h*.086,-h*.085,h*.105)));
  // Restrained bronze meridian detail is fused into the existing hard draw.
  // It sits just above the silver plate surface (+Z in Spine2-local space),
  // giving the broad chest panel a physical datum without a luminous overlay.
  hardParts.push(bake(new THREE.TorusGeometry(h*.027,h*.0028,6,24),new THREE.Vector3(0,h*.008,h*.114)));
  hardParts.push(bake(new THREE.BoxGeometry(h*.004,h*.078,h*.003),new THREE.Vector3(0,h*.008,h*.119)));
  for(const y of [h*.047,h*.024,-h*.008,-h*.031]) hardParts.push(bake(new THREE.BoxGeometry(h*.014,h*.003,h*.003),new THREE.Vector3(0,y,h*.119)));
  const hardMesh=new THREE.Mesh(merge(hardParts),bronze);hardMesh.castShadow=hardMesh.receiveShadow=true;gear.add(hardMesh);

  // Front harness: two curved rails follow the chest and terminate at a
  // tapered, recessed expedition plate. It is physical brushed metal rather
  // than a flat emissive decal, so the silhouette remains readable while the
  // explorer walks and turns.
  const frontParts:THREE.BufferGeometry[]=[];
  for(const x of [-1,1]){
    const path=new THREE.CatmullRomCurve3([
      new THREE.Vector3(x*h*.062,h*.10,h*.090),
      new THREE.Vector3(x*h*.078,h*.035,h*.102),
      new THREE.Vector3(x*h*.066,-h*.075,h*.094),
    ]);
    frontParts.push(new THREE.TubeGeometry(path,12, h*.008, 6, false));
  }
  const chestShape=new THREE.Shape();
  chestShape.moveTo(-h*.052,h*.075); chestShape.lineTo(h*.052,h*.075);
  chestShape.lineTo(h*.064,h*.018); chestShape.lineTo(h*.038,-h*.083);
  chestShape.lineTo(0,-h*.108); chestShape.lineTo(-h*.038,-h*.083);
  chestShape.lineTo(-h*.064,h*.018); chestShape.closePath();
  const chestPlate=bake(new THREE.ExtrudeGeometry(chestShape,{depth:h*.014,bevelEnabled:true,bevelSegments:2,steps:1,bevelSize:h*.006,bevelThickness:h*.004}),new THREE.Vector3(0,h*.008,h*.100));
  frontParts.push(chestPlate);
  const frontMesh=new THREE.Mesh(merge(frontParts),brushedSilver);frontMesh.castShadow=frontMesh.receiveShadow=true;gear.add(frontMesh);

  // Recessed compass body is deliberately a separate dark layer beneath the
  // ring and pointer; it keeps the dial legible without adding a bright disc.
  const darkParts:THREE.BufferGeometry[]=[];
  darkParts.push(bake(new THREE.CylinderGeometry(h*.052,h*.052,h*.009,32),new THREE.Vector3(h*.08,h*.015,-h*.216),new THREE.Euler(Math.PI/2)));

  // Pale cable shares the recessed compass material and draw after its transform
  // is baked, preserving both authored shapes without another color pass.
  const cablePath=new THREE.CatmullRomCurve3([new THREE.Vector3(h*.028,h*.095,-h*.198),new THREE.Vector3(h*.018,h*.055,-h*.215),new THREE.Vector3(-h*.028,h*.018,-h*.198)]);
  darkParts.push(new THREE.TubeGeometry(cablePath,12,h*.007,6,false));
  const darkMesh=new THREE.Mesh(merge(darkParts),bronzeDark);darkMesh.castShadow=darkMesh.receiveShadow=true;gear.add(darkMesh);

  // The visor is an irregular 109-vertex mesh. A torus inferred from a world
  // AABB could intersect during animation, so no head/neck prop is added until
  // a bone-local contour can be measured safely.
  spine.add(gear);
}
