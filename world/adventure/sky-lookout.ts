import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {applyArchitecturalStone,dressedPillarGeometry} from './architectural-stone';
import type {ShrineStoneRelief} from './shrine-stone-relief';
import {LOOKOUT,LOOKOUT_PILLARS} from './navigation';

/** Two opaque batches share the valley's carved stone, with raised brass inlay. */
export function createSkyLookout(relief?:ShrineStoneRelief){
  const {rx,rz}=LOOKOUT, stone:THREE.BufferGeometry[]=[], metal:THREE.BufferGeometry[]=[];
  const add=(geometry:THREE.BufferGeometry,hex:string,parts=stone)=>{
    const color=new THREE.Color(hex),count=geometry.getAttribute('position').count;
    const values=new Float32Array(count*3);
    for(let i=0;i<count;i++)color.toArray(values,i*3);
    geometry.setAttribute('color',new THREE.BufferAttribute(values,3));
    parts.push(geometry.index?geometry.toNonIndexed():geometry);
  };
  const gold='#d4a357',jade='#619e8c',slate='#31464a';
  const hoop=(r:number,width:number,h:number,color:string)=>{
    add(new THREE.RingGeometry(r-width,r,96).scale(rx,rz,1).rotateX(-Math.PI/2).translate(0,h,0),color,metal);
  };
  const profile=(pairs:number[][],sides:number)=>{
    const base=pairs[0][1];
    return dressedPillarGeometry(pairs.map(([x,y])=>new THREE.Vector2(x,y-base)),sides).translate(0,base,0);
  };
  // The foot sinks into the saddle while the terrace clears its tallest shrubs.
  add(profile([[.68,-8],[.77,-3],[.82,-2.8],[.83,-1.5],[.98,-.85],[1,-.75],[.98,-.4],[1,-.32],[1,-.04],[.97,0],[0,0]],64).scale(rx,1,rz),slate);
  for(let i=0;i<40;i++){
    const a=i*Math.PI/20,major=i%5===0;
    add(new THREE.RingGeometry(.879,1,4,1,a+.005,Math.PI/20-.01)
      .scale(rx,rz,1).rotateX(-Math.PI/2).translate(0,.085,0),i%2?'#6e827d':'#597371');
    const mark=new THREE.BoxGeometry(major?.007:.003,.014,major?.116:.062);
    add(mark.translate(0,0,major?.785:.815).rotateY(a).scale(rx,1,rz)
      .translate(0,.024,0),major?gold:jade,metal);
  }
  hoop(.948,.007,.11,gold);hoop(.85,.014,.022,gold);hoop(.709,.006,.022,jade);hoop(.42,.008,.024,gold);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4,length=i%2?1.38:2.42;
    const kite=new THREE.Shape();
    kite.moveTo(-.27,.6);kite.lineTo(0,length);kite.lineTo(.27,.6);kite.lineTo(0,.36);
    add(new THREE.ShapeGeometry(kite).rotateX(-Math.PI/2).rotateY(a).translate(0,.045,0),i%2?jade:gold,metal);
  }
  for(const pillar of LOOKOUT_PILLARS){
    const x=pillar.x-LOOKOUT.x,z=pillar.z-LOOKOUT.z;
    add(profile([[pillar.r,-.4],[pillar.r,.23],[.34,.33],[.28,1.4],[.44,1.52],[.44,1.67],[0,1.67]],8).translate(x,0,z),'#51686b');
    for(const y of [.35,1.43])add(new THREE.CylinderGeometry(.362,.362,.088,8).translate(x,y,z),gold,metal);
    add(new THREE.OctahedronGeometry(.26).scale(1,1.9,1).translate(x,1.98,z),'#89fcdc',metal);
  }
  const masonry=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.87});
  applyArchitecturalStone(masonry,LOOKOUT.y-1,relief,{tileScale:.19,albedoMix:.43,grooveGlow:.12});
  const group=new THREE.Group();
  group.position.set(LOOKOUT.x,LOOKOUT.y,LOOKOUT.z);
  group.add(new THREE.Mesh(mergeGeometries(stone),masonry),
    new THREE.Mesh(mergeGeometries(metal),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.48,metalness:.48})));
  return group;
}
