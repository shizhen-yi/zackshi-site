import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {SONAR_COOLDOWN} from './sonar-pulses';

type Parts = THREE.BufferGeometry[];

// Profiles are in thousandths of the explorer's height, measured from Spine2.
function lathe(profile:[number,number][],segments=24){
  return new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)),segments);
}

function tint(parts:Parts,shape:THREE.BufferGeometry,color:number){
  const {r,g,b}=new THREE.Color(color);
  // Bake recess shadows and mottled patina into the indexed surface.
  const {position:p,normal:n}=shape.attributes;
  const colors=new Float32Array(p.count*3);
  for(let i=0;i<p.count;i++){
    const grain=Math.sin(p.getX(i)*1.79+p.getY(i)*.31+p.getZ(i)*.46);
    const shade=(.69+.35*n.getY(i)+.21*grain)*(p.getY(i)<-95?.53:1);
    colors[3*i]=r*shade;colors[3*i+1]=g*shade;colors[3*i+2]=b*shade;
  }
  shape.deleteAttribute('uv');
  shape.setAttribute('color',new THREE.BufferAttribute(colors,3));
  parts.push(shape);
}

export function attachExpeditionGear(model:THREE.Group){
  const spine=model.getObjectByName('mixamorig:Spine2')??model.getObjectByName('mixamorigSpine2');
  if(!spine)return;
  model.updateWorldMatrix(true,true);
  const height=new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).y;
  const gear=new THREE.Group();
  gear.name='ExpeditionGear';
  const scale=spine.getWorldScale(new THREE.Vector3());
  const size=(axis:number)=>Math.max(height,.001)/1000/Math.max(Math.abs(axis),.001);
  gear.scale.set(size(scale.x),size(scale.y),size(scale.z));
  spine.add(gear);

  const hide:Parts=[],brass:Parts=[],light:Parts=[];
  function mount(name:string,parts:Parts,metalness:number,roughness:number){
    const shape=mergeGeometries(parts);
    if(!shape)throw new Error('Could not merge '+name);
    const material=new THREE.MeshStandardMaterial({vertexColors:true,metalness,roughness});
    const mesh=new THREE.Mesh(shape,material);
    mesh.name=name;
    mesh.castShadow=mesh.receiveShadow=true;
    gear.add(mesh);
    return mesh;
  }

  // Taper the case below the ribs. Twin leather loops fasten a rolled map
  // to the top seam, clear of the collar even when the rider leans forward.
  const halfPi=Math.PI/2;
  const leather=0x391f15,gold=0xc38842,bronze=0x743c1b,ink=0x020911;
  const bag=lathe([[0,-120],[37,-113],[66,-93],[86,-63],[94,-14],[96,23],[88,55],[63,73],[0,75]]);
  tint(hide,bag.scale(1,1,.60).translate(0,0,-121),0x08252d);
  const roll=(x:number,r:number,width:number)=>new THREE.CylinderGeometry(r,r,width,14).rotateZ(halfPi).translate(x,89,-133);
  tint(hide,roll(0,27,204),0x7b2516);
  for(const s of [-1,1]){
    tint(hide,roll(s*64,30,24),leather);
    tint(brass,roll(s*95,27.7,6),gold);
    tint(brass,roll(s*103,20,4),bronze);
    tint(hide,roll(s*105,13,3),ink);
    tint(brass,roll(s*64,30.8,4),bronze);
    const seam=new THREE.CatmullRomCurve3([
      new THREE.Vector3(s*64,74,-153),new THREE.Vector3(s*79,37,-149),
      new THREE.Vector3(s*72,-56,-144),new THREE.Vector3(s*40,-86,-147)
    ]);
    tint(hide,new THREE.TubeGeometry(seam,9,9,6),leather);
    tint(brass,new THREE.TubeGeometry(seam,9,2,5).translate(0,0,-9),gold);
  }

  const toe=lathe([[0,-123],[35,-117],[70,-95],[77,-82],[77,-79],[0,-79]]);
  tint(hide,toe.scale(1,1,.66).translate(0,0,-120),leather);
  tint(brass,new THREE.TorusGeometry(76,3,5,24).rotateX(halfPi).scale(1,1,.66).translate(0,-81,-120),bronze);

  // The compass sits on a stepped bezel, with a dark recess between the rims.
  const dial=(r:number,d:number)=>new THREE.CylinderGeometry(r,r,d,32).rotateX(halfPi);
  const ring=(r:number,t:number,z:number)=>new THREE.TorusGeometry(r,t,5,28).translate(0,-11,z);
  tint(hide,dial(79,28).translate(0,-11,-168),ink);
  tint(brass,ring(73,6,-182),bronze);
  tint(brass,ring(70,3,-188),gold);
  tint(hide,dial(57,6).translate(0,-11,-184),0x0b4241);
  tint(brass,ring(52,2,-188),gold);
  for(let i=0;i<24;i++){
    const tick=new THREE.BoxGeometry(3,i%3?5:12,4).translate(0,60,-183);
    tint(brass,tick.rotateZ(i*Math.PI/12).translate(0,-11,0),gold);
  }
  tint(hide,dial(41,6).translate(0,-11,-187),ink);
  const point=(r:number,length:number)=>lathe([[0,-length],[r,0],[0,length]],4).scale(1,1,.62);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4;
    tint(brass,point(i%2?5:10,i%2?16:25).translate(0,i%2?19:25,0)
      .rotateZ(a).translate(0,-11,-193),i%2?bronze:gold);
  }
  tint(brass,ring(19,4,-198),leather);
  tint(brass,point(9,13).translate(0,-96,-165),gold);
  tint(light,ring(42,3,-190),0x03665c);
  tint(light,point(17,21).translate(0,-11,-201),0x15a094);

  // Each new discovery reveals one inset. Keep all three and the central
  // crystal in one indexed draw, including when progress is restored or reset.
  const core=light.reduce((n,piece)=>n+piece.index!.count,0);
  for(const angle of [-.89,0,.89]){
    const jewel=(size:number,z:number)=>point(size,1.28*size).translate(0,69,0).rotateZ(angle).translate(0,-11,z);
    tint(brass,jewel(17,-192),gold);
    tint(hide,jewel(13,-197),ink);
    tint(light,jewel(10,-201),0xffcf46);
  }
  mount('FieldCase',hide,.08,.84);
  mount('Astrolabe',brass,.58,.42);
  const lens=mount('SignalCrystal',light,.12,.22);
  lens.material.emissive.set(0x26ffd3);
  const step=(lens.geometry.index!.count-core)/3;
  lens.geometry.setDrawRange(0,core);
  return (discoveries:number,scanAge:number)=>{
    lens.geometry.setDrawRange(0,core+step*discoveries);
    lens.material.emissiveIntensity=.035+2.6*(1-THREE.MathUtils.smootherstep(scanAge,0,SONAR_COOLDOWN));
  };
}
