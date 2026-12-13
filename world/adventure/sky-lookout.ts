import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {applyArchitecturalStone,dressedPillarGeometry} from './architectural-stone';
import {applyShrineStoneRelief,type ShrineStoneRelief} from './shrine-stone-relief';
import {LOOKOUT,LOOKOUT_PILLARS} from './navigation';
import {createCloudSea} from './cloud-sea';
import type {Point} from './terrain';

/** The only moving piece is the needle, sighted from the centre of the dial. */
export function createSkyLookout(relief?:ShrineStoneRelief,mountainHeight?:(x:number,z:number)=>number){
  const {rx,rz}=LOOKOUT, stone:THREE.BufferGeometry[]=[], metal:THREE.BufferGeometry[]=[], hand:THREE.BufferGeometry[]=[];
  // Leave the rider a clear touchdown at the centre of the bridge.
  const dialX=-1.95;
  const add=(geometry:THREE.BufferGeometry,hex:string,parts=stone)=>{
    const color=new THREE.Color(hex),count=geometry.getAttribute('position').count;
    const values=new Float32Array(count*3);
    for(let i=0;i<count;i++)color.toArray(values,i*3);
    geometry.setAttribute('color',new THREE.BufferAttribute(values,3));
    parts.push(geometry.index?geometry.toNonIndexed():geometry);
  };
  const gold='#e1aa50',ivory='#fff0ae',jade='#83ffdf',bronze='#187873',slate='#132f36';
  const hoop=(r:number,width:number,h:number,color:string,dial=false)=>{
    add(new THREE.RingGeometry(r-width,r,96).scale(dial?1:rx,dial?1:rz,1).rotateX(-Math.PI/2).translate(dial?dialX:0,h,0),color,metal);
  };
  const profile=(pairs:number[][],sides:number)=>{
    const base=pairs[0][1];
    return dressedPillarGeometry(pairs.map(([x,y])=>new THREE.Vector2(x,y-base)),sides).translate(0,base,0);
  };
  // The foot sinks into the saddle while the terrace clears its tallest shrubs.
  add(profile([[.68,-8],[.77,-3],[.82,-2.8],[.83,-1.5],[.98,-.85],[1,-.75],[.98,-.4],[1,-.32],[1,-.04],[.97,0],[0,0]],64).scale(rx,1,rz),slate);
  // Three swept vanes brace each end of the bridge. Their tips only
  // rise above the floor beyond the usable width of the terrace.
  for(const side of [-1,1])for(let i=0;i<3;i++){
    const length=12-i*1.7, rise=4.15-i*.44;
    const vane=(trim:boolean)=>{
      const blade=new THREE.CylinderGeometry(.025,1,1,6,8,true).rotateZ(-Math.PI/2);
      const v=blade.getAttribute('position');
      for(let k=0;k<v.count;k++){
        const t=v.getX(k)+.5;
        const y=-1.28-i*1.36+rise*t*t*t;
        const edge=trim?.58*(1-t):0;
        v.setXYZ(k,6+t*length,y+edge+v.getY(k)*(trim?.14:.69),v.getZ(k)*(trim?.39:.92));
      }
      blade.computeVertexNormals();
      add(blade.rotateY(side>0?0:Math.PI),trim?gold:bronze,metal);
    };
    vane(false);vane(true);
  }
  for(const [y,r] of [[-.71,.991],[-2.76,.824]]){
    add(new THREE.CylinderGeometry(r,r,.112,64,1,true).scale(rx,1,rz).translate(0,y,0),gold,metal);
  }
  for(const side of [-1,1]){
    const y=-2.04,z=side*4.2;
    add(new THREE.CylinderGeometry(1.23,1.23,.86,8).rotateX(Math.PI/2).translate(0,y,z),slate,metal);
    add(new THREE.TorusGeometry(1,.084,5,32).translate(0,y,z+side*.44),gold,metal);
    add(new THREE.OctahedronGeometry(.71).scale(.72,1.22,.55).translate(0,y,z+side*.49),jade,metal);
  }
  for(let i=0;i<48;i++){
    const a=i*Math.PI/24,major=i%6===0;
    add(new THREE.RingGeometry(.88,1,3,1,a+.003,Math.PI/24-.006)
      .scale(rx,rz,1).rotateX(-Math.PI/2).translate(0,.07,0),i%2?'#5e736f':'#435857');
    add(new THREE.PlaneGeometry(.029,i%3?.072:.134).rotateX(-Math.PI/2).translate(0,0,2.5)
      .rotateY(a).translate(dialX,.018,0),gold,metal);
    const length=major?.14:.058;
    add(new THREE.PlaneGeometry(major?.008:.003,length).rotateX(-Math.PI/2).translate(0,0,.84-length/2)
      .rotateY(a).scale(rx,1,rz).translate(0,.018,0),major?ivory:gold,metal);
  }
  hoop(.95,.007,.082,gold);hoop(.853,.012,.014,gold);hoop(.705,.004,.012,bronze);
  // The outer marks follow the oval. Keep the dial circular so an angle
  // on the ground matches a bearing on the atlas, even on its long axis.
  add(new THREE.CylinderGeometry(2.85,2.91,.056,48).translate(dialX,-.017,0),'#244147',metal);
  hoop(2.82,.052,.016,gold,true);hoop(2.63,.026,.016,ivory,true);
  hoop(2.24,.016,.016,bronze,true);hoop(.56,.066,.021,gold,true);
  const facet=(a:number,base:number,length:number,width:number,h:number,light:string,dark:string,parts=metal)=>{
    for(const side of [-1,1]){
      const face=new THREE.Shape();
      face.moveTo(0,base);face.lineTo(side*width,base-.18);face.lineTo(0,length);
      add(new THREE.ShapeGeometry(face).rotateX(-Math.PI/2).rotateY(a).translate(parts===hand?0:dialX,h,0),side<0?dark:light,parts);
    }
  };
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8,major=i%4===0;
    facet(a,.93,major?2.56:i%2?1.42:2.01,major?.24:.145,.019,major?'#73c0ae':'#58857a',major?bronze:'#2c5954');
  }
  // Green diamond at the north rim, gold needle to the next station.
  add(new THREE.OctahedronGeometry(.23).scale(1,.28,1.92).translate(0,.1,-3.7),jade,metal);
  facet(0,.34,1.45,.17,.037,'#c2905b','#845828',hand);
  facet(Math.PI,.42,3.22,.316,.036,'#fff5c9','#d5802b',hand);
  add(new THREE.CylinderGeometry(.32,.40,.052,16).translate(dialX,.042,0),slate,metal);
  add(new THREE.CylinderGeometry(.13,.21,.034,8).translate(dialX,.08,0),jade,metal);
  for(const pillar of LOOKOUT_PILLARS){
    const x=pillar.x-LOOKOUT.x,z=pillar.z-LOOKOUT.z,h=pillar.height-LOOKOUT.y;
    add(profile([[pillar.r,-.6],[pillar.r,.12],[.44,.23],[.39,.24],[0,.24]],8).translate(x,0,z),slate);
    add(new THREE.CylinderGeometry(.45,.47,.05,8).translate(x,.227,z),gold,metal);
    add(new THREE.CylinderGeometry(.16,.35,h-.25,8).translate(x,(h+.25)/2,z),jade,metal);
  }
  const masonry=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.87});
  applyArchitecturalStone(masonry,LOOKOUT.y-1,relief,{tileScale:.16,albedoMix:.27,grooveGlow:.07});
  const group=new THREE.Group();
  group.position.set(LOOKOUT.x,LOOKOUT.y,LOOKOUT.z);
  const alloy=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.65,metalness:.24});
  if(relief)applyShrineStoneRelief(alloy,relief,{tileScale:.16,albedoMix:.074,grooveGlow:0});
  const needle=new THREE.Mesh(mergeGeometries(hand),alloy);
  needle.name='LookoutNeedle';
  needle.position.x=dialX;
  group.add(new THREE.Mesh(mergeGeometries(stone),masonry),new THREE.Mesh(mergeGeometries(metal),alloy),needle);
  const clouds=createCloudSea(mountainHeight);
  clouds.position.copy(group.position).negate();
  group.add(clouds);
  return {group,clouds,aim(target:Point){needle.rotation.y=Math.atan2(target.x-LOOKOUT.x-dialX,target.z-LOOKOUT.z);}};
}
