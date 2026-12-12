import * as THREE from 'three';
import {BEACON_FOOTPRINTS, PLACES, terrainHeight} from './terrain';
import type {LandmarkId} from '../scenes/landmarks.js';
import {batchParts, createInstrumentKit, type InstrumentKit} from './landmark-instruments';
import type {ShrineStoneRelief} from './shrine-stone-relief';
import {buildPainbomber} from './painbomber-instrument';
import {buildZhiji} from './zhiji-instrument';
import {buildVirtualpad} from './virtualpad-instrument';
import {createLandmarkReactionState, updateLandmarkReactionState} from './landmark-reaction';

const constructors={painbomber:buildPainbomber,zhiji:buildZhiji,virtualpad:buildVirtualpad};
const ids=['painbomber','zhiji','virtualpad'] as const;
const names={painbomber:'PAINBOMBER',zhiji:'ZHIJI / 智记',virtualpad:'VIRTUALPAD'};
export const VIRTUALPAD_ENTRY_YAW=BEACON_FOOTPRINTS.virtualpad.yaw;

export function landmarkApproach(distance: number) {
  return Number.isFinite(distance) ? 1-THREE.MathUtils.smoothstep(distance,7.2,12) : 0;
}

export function buildStationInstrument(id: LandmarkId, kit: InstrumentKit) {
  const root=new THREE.Group();
  root.name='Landmark_'+id;
  kit.teal.name=id+'_SignalInlay';
  return {root, update:constructors[id](root,kit)};
}

/** The long desk uses a stadium footprint. Sample both semicircles and the
 * straight sides in world space, including the uphill side under the deck. */
export function stationFooting(id: LandmarkId, x:number, z:number) {
  const {r,depth,yaw}=BEACON_FOOTPRINTS[id], run=r-depth;
  const rim:THREE.Vector2[]=[];
  for(const side of [1,-1]){
    const start=side===1 ? -Math.PI/2 : Math.PI/2;
    for(let i=0;i<=14;i++){
      if(!run && i===14)continue;
      const a=start+Math.PI*i/14;
      rim.push(new THREE.Vector2(side*run+depth*Math.cos(a),depth*Math.sin(a)));
    }
    if(run)for(let i=1;i<9;i++)rim.push(new THREE.Vector2(side*run*(1-2*i/9),side*depth));
  }
  const c=Math.cos(yaw),s=Math.sin(yaw);
  const ground=(u:number,v:number)=>terrainHeight(x+u*c+v*s,z-u*s+v*c);
  let top=ground(0,0);
  const bottom=rim.map(p=>{
    for(let j=1;j<=8;j++)top=Math.max(top,ground(p.x*j/8,p.y*j/8));
    return ground(p.x,p.y)-.16;
  });
  return {rim,bottom,top:top+.22};
}

function buildSkirt(root:THREE.Group,kit:InstrumentKit, footing:ReturnType<typeof stationFooting>) {
  const {rim,bottom,top}=footing, vertices:number[]=[];
  function tri(a:THREE.Vector3,b:THREE.Vector3,c:THREE.Vector3){for(const p of [a,b,c])vertices.push(p.x,p.y,p.z);}
  const pt=(p:THREE.Vector2,y:number,inset=0)=>new THREE.Vector3(p.x*(1-inset),y,p.y*(1-inset));
  // Battered outer wall, continuous cap and a narrow bevel along its lip.
  for(let i=0;i<rim.length;i++){
    const j=(i+1)%rim.length, p=rim[i], q=rim[j];
    const a=pt(p,bottom[i]-top),b=pt(q,bottom[j]-top),c=pt(p,-.08),d=pt(q,-.08);
    const e=pt(p,0,.018), f=pt(q,0,.018);
    tri(a,c,d); tri(a,d,b); tri(c,e,f); tri(c,f,d); tri(e,new THREE.Vector3(),f);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  batchParts(root,kit.dark,[geometry],'TerrainSkirt');
}

function addLabel(root: THREE.Group, text: string, height: number) {
  const canvas=document.createElement('canvas'); canvas.width=512; canvas.height=96;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('Cannot create landmark label');
  ctx.font='600 28px Arial'; ctx.letterSpacing='4px'; ctx.fillStyle='rgba(232,214,174,.92)'; ctx.fillText(text,20,58);
  const texture=new THREE.CanvasTexture(canvas); texture.colorSpace=THREE.SRGBColorSpace;
  const material=new THREE.SpriteMaterial({map:texture,transparent:true,depthWrite:false,opacity:.06});
  const sprite=new THREE.Sprite(material);
  sprite.scale.set(4.2,.78,1); sprite.position.y=height; root.add(sprite);
  return material;
}

export function prepareLegacyLandmarks(parent: THREE.Group) {
  const root=new THREE.Group(); root.name='LegacyLandmarks';
  const map=(parent.userData.stoneMap as THREE.Texture).clone();
  const normal=(parent.userData.stoneNormal as THREE.Texture).clone();
  for(const texture of [map,normal]){
    texture.repeat.set(.48,.48); parent.userData.extraTextures.push(texture);
  }
  const stations=PLACES.filter(place=>place.id!=='beacon').map(place=>{
    const id=place.id as LandmarkId;
    let visual: {kit:InstrumentKit;label:THREE.SpriteMaterial;model:ReturnType<typeof buildStationInstrument>} | undefined;
    let energy=0;
    return {
      id,
      build(){
        const footing=stationFooting(id,place.x,place.z), kit=createInstrumentKit(footing.top,map,normal,parent.userData.shrineRelief as ShrineStoneRelief | undefined);
        const model=buildStationInstrument(id,kit);
        model.root.position.set(place.x,footing.top,place.z); model.root.rotation.y=BEACON_FOOTPRINTS[id].yaw;
        buildSkirt(model.root,kit,footing);
        const label=addLabel(model.root,names[id],BEACON_FOOTPRINTS[id].height+.25);
        visual={kit,model,label}; root.add(model.root);
      },
      animate(time:number,dt:number,target:number,reaction:number,player?:THREE.Vector3){
        if(!visual)return;
        const distance=player ? Math.hypot(player.x-place.x,player.z-place.z) : Infinity;
        const approach=landmarkApproach(distance);
        energy=THREE.MathUtils.damp(energy,target,4.2,dt);
        const signal=Math.max(reaction,energy*.6);
        visual.kit.teal.emissiveIntensity=.49+.39*approach+.28*energy+.37*reaction;
        visual.label.opacity=Math.min(.90,.06+.72*energy+.16*reaction+.07*approach);
        visual.model.update(time,dt,approach,signal);
      }
    };
  });
  const reactions=createLandmarkReactionState<LandmarkId>(ids);
  let lastTime:number|undefined;
  return {
    root, stages:stations.map(station=>station.build),
    update(time:number,found:Set<string>,focus?:string,player?:THREE.Vector3,receiver?:{target?:string;strength:number}){
      const dt=lastTime===undefined ? 1/60 : THREE.MathUtils.clamp(time-lastTime,0,.1); lastTime=time;
      const pulses=updateLandmarkReactionState(reactions,found,dt);
      for(const station of stations){
        const id=station.id, reply=receiver?.target===id ? receiver.strength : 0;
        station.animate(time,dt,found.has(id)?1:focus===id?.72:0,Math.max(pulses.get(id)??0,reply),player);
      }
    },
    dispose(){
      const materials=new Set<THREE.Material>();
      root.traverse(object=>{
        if(object instanceof THREE.Mesh || object instanceof THREE.Sprite){
          if(object instanceof THREE.Mesh)object.geometry.dispose();
          if(object instanceof THREE.Sprite)object.material.map?.dispose();
          for(const material of Array.isArray(object.material)?object.material:[object.material])materials.add(material);
        }
      });
      materials.forEach(material=>material.dispose());
      root.removeFromParent();
    }
  };
}

export function buildLegacyLandmarks(parent: THREE.Group) {
  const landmarks=prepareLegacyLandmarks(parent); parent.add(landmarks.root);
  for(const stage of landmarks.stages)stage();
  return landmarks;
}
