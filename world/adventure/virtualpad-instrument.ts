import * as THREE from 'three';
import {batchParts, cutSlab, inlay, shaft, stoneSector, type InstrumentKit, type InstrumentMotion} from './landmark-instruments';

type Path = ReadonlyArray<readonly [number, number]>;
const glyphs: readonly (readonly Path[])[]=[
  [[[-.62,-.42],[0,.70],[.62,-.42],[-.62,-.42]], [[-.31,-.04],[.30,-.04]], [[0,-.42],[0,-.72]]],
  [[[0,.78],[.62,.06],[0,-.70],[-.62,.06],[0,.78]], [[-.33,.06],[0,.38],[.33,.06],[0,-.25],[-.33,.06]]],
  [[[-.58,.60],[.53,.60],[.53,-.48],[-.48,-.48],[-.48,.25],[.20,.25],[.20,-.12]], [[-.2,-.48],[-.2,-.75]]],
];

function panel(path:Path,depth:number,bevel:number) {
  // Extrude an XZ outline upward, centered at local y=0.
  return cutSlab(path.map(([x,z])=>[x,-z]),depth,bevel).rotateX(-Math.PI/2);
}

function keyFace(w:number,d:number,depth:number,bevel:number) {
  const x=w/2,z=d/2,k=.16*Math.min(w,d);
  return panel([[-x+k,-z],[x-k,-z],[x,-z+k],[x,z-k],[x-k,z],[-x+k,z],[-x,z-k],[-x,-z+k]],depth,bevel);
}

function inscribe(paths:readonly Path[], scale:number, position:THREE.Vector3, onDeck:boolean, radius:number) {
  const pieces:THREE.BufferGeometry[]=[];
  const point=([x,y]:readonly [number,number])=>onDeck
    ? new THREE.Vector3(position.x+x*scale,position.y,position.z+y*scale)
    : new THREE.Vector3(position.x+x*scale,position.y+y*scale,position.z);
  for(const path of paths)for(let i=1;i<path.length;i++)pieces.push(shaft(point(path[i-1]),point(path[i]),radius,6));
  return pieces;
}

export function buildVirtualpad(parent: THREE.Group,kit:InstrumentKit):InstrumentMotion {
  const masonry:THREE.BufferGeometry[]=[], shadowStone:THREE.BufferGeometry[]=[], rails:THREE.BufferGeometry[]=[];
  // Broad piers taper into the tilted writing surface. The undercut between
  // them is visible from both long sides, including the eastern landing.
  const pier:Path=[[-1.22,.03],[1.16,.03],[1.08,.53],[.68,.82],[.45,1.22],[.53,1.64],
    [1.03,1.92],[1.10,2.18],[-1.20,2.18],[-1.08,1.82],[-.64,1.46],[-.52,1.01],[-.76,.64],[-1.18,.43]];
  // The console is kept narrower than the gate behind it, so the gate piers
  // stand clear of the wings instead of hiding behind a slab that reaches
  // back past them.
  const W=.82;
  for(const x of [-5.30*W,0,5.30*W]){
    masonry.push(cutSlab(pier,1.85,.095).translate(x,0,.48));
    shadowStone.push(keyFace(2.85,2.29,.20,.075).translate(x,.13,.48));
    rails.push(new THREE.CylinderGeometry(.30,.30,2.14,12).rotateX(Math.PI/2).translate(x,1.30,.48));
  }
  batchParts(parent,kit.stone,masonry,'VirtualPadPierArcade');
  batchParts(parent,kit.dark,shadowStone,'VirtualPadPierShoes');

  // A monumental gate stands behind the deck so the console reads as an altar
  // under its own portal rather than a slab lying on the grass. The piers run
  // below the datum so uneven ground never leaves them floating.
  const gateZ=2.66, pierH=4.30, gateInner=4.72, gateOuter=5.62, gateDepth=.80, pierX=5.15;
  const gateStone:THREE.BufferGeometry[]=[], gateLights:THREE.BufferGeometry[]=[];
  const gatePier:Path=[[-.62,-1.2],[.62,-1.2],[.58,0],[.50,.18],[.50,pierH-.18],[.60,pierH],[-.60,pierH],[-.50,pierH-.18],[-.50,.18],[-.58,0]];
  for(const x of [-pierX,pierX]){
    gateStone.push(cutSlab(gatePier,gateDepth,.09).translate(x,0,gateZ));
    for(const face of [-1,1]){
      const z=gateZ+face*(gateDepth/2+.09);
      gateLights.push(shaft(new THREE.Vector3(x,.50,z),new THREE.Vector3(x,pierH-.35,z),.039,6));
      for(const dx of [-.28,.28]) rails.push(new THREE.BoxGeometry(.054,pierH-.74,.034)
        .translate(x+dx,pierH*.5,z));
    }
    for(const y of [.33,pierH-.14]) rails.push(keyFace(1.35,1.06,.12,.025).translate(x,y,gateZ));
  }
  // Inlay follows the nine voussoirs on both faces, clear of the joints.
  for(let i=0;i<9;i++){
    const a0=Math.PI*i/9+.004, a1=Math.PI*(i+1)/9-.004;
    gateStone.push(stoneSector(gateInner,gateOuter,a0,a1,gateDepth,.07).rotateX(-Math.PI/2).translate(0,pierH,gateZ+gateDepth/2));
    for(const face of [-1,1]){
      const line=(r:number,w:number)=>inlay(r-w,r+w,a0+.028,a1-.028,face*(gateDepth/2+.009))
        .rotateX(-Math.PI/2).translate(0,pierH,gateZ);
      gateLights.push(line((gateInner+gateOuter)/2,.042));
      rails.push(line(gateInner+.16,.035),line(gateOuter-.16,.035));
    }
  }
  batchParts(parent,kit.bronze,rails,'VirtualPadGateAndPivots');
  batchParts(parent,kit.stone,gateStone,'VirtualPadGate');
  batchParts(parent,kit.teal,gateLights,'VirtualPadGateInlays');

  const slope=new THREE.Group(); slope.name='VirtualPadInclinedDeck';
  slope.position.set(0,2.19,.02); slope.rotation.x=-.53; parent.add(slope);
  const wing:Path=[[0,-1.91],[1.30,-1.96],[2.18,-2.39],[5.43,-2.40],[6.49,-1.99],[7.72,-.94],
    [7.80,.72],[6.92,1.60],[5.50,2.12],[2.24,2.17],[1.23,1.88],[0,1.83]];
  const stones:THREE.BufferGeometry[]=[], bed:THREE.BufferGeometry[]=[], metal:THREE.BufferGeometry[]=[], lights:THREE.BufferGeometry[]=[];
  const keyRows:THREE.BufferGeometry[][]=[[],[],[]];
  for(const side of [-1,1]){
    const outline=wing.map(([x,z])=>[side*(x*W+.048),z] as [number,number]);
    stones.push(panel(outline,.50,.085));
    bed.push(panel(outline.map(([x,z])=>[x*.984,z*.95]),.18,.055).translate(0,-.36,0));
    // A recessed bronze border frames two independent banks of keys.
    const inset:Path=[[1.38,-1.18],[2.10,-1.68],[5.33,-1.68],[6.34,-.98],[6.38,.88],[5.46,1.48],[2.08,1.48],[1.38,.96]];
    metal.push(panel(inset.map(([x,z])=>[side*x*W,z]),.06,.025).translate(0,.34,0));
    bed.push(panel(inset.map(([x,z])=>[side*W*(3.9+(x-3.9)*.94),z*.90]),.06,.035).translate(0,.39,0));
    for(let row=0;row<3;row++)for(let col=0;col<4;col++){
      const x=side*W*(2.05+col*.99),z=-1.04+row*.93;
      stones.push(keyFace(.65,.56,.11,.042).translate(x,.49,z));
      keyRows[row].push(...inscribe(glyphs[(row+col+(side>0?1:0))%3],.225,new THREE.Vector3(x,.579,z),true,.028));
    }
    const channel:Path=[[1.22,-1.80],[2.05,-2.10],[5.33,-2.10],[6.13,-1.68],[6.89,-1.05]];
    lights.push(...inscribe([channel.map(([x,z])=>[side*x*W,z])],1,new THREE.Vector3(0,.328,0),true,.047));
  }
  // Thumb-sized keys flank a large registration seal at the hinge.
  bed.push(new THREE.CylinderGeometry(.98,1.06,.13,8).translate(0,.36,0));
  metal.push(new THREE.TorusGeometry(.75,.052,6,32).rotateX(-Math.PI/2).translate(0,.438,0));
  lights.push(...inscribe(glyphs[1],.79,new THREE.Vector3(0,.455,0),true,.047));
  batchParts(slope,kit.dark,bed,'VirtualPadInsets');
  batchParts(slope,kit.stone,stones,'VirtualPadKeycapsAndWings');
  batchParts(slope,kit.bronze,metal,'VirtualPadBankFrames');
  batchParts(slope,kit.teal,lights,'VirtualPadKeyLegends');

  const keyLights=keyRows.map((row,index)=>{
    const enamel=kit.teal.clone();
    batchParts(slope,enamel,row,'VirtualPadKeyRow'+(index+1));
    return enamel;
  });
  const outline:Path=[[-.94,-.98],[-.47,-1.31],[.56,-1.19],[.99,-.67],[.92,.70],[.37,1.33],[-.69,1.18],[-1.01,.62]];
  const leaves=[[-3.48,5.29,.38,-.16,.90],[.03,5.67,.69,.07,1], [3.46,5.24,.31,.20,.86]] as const;
  const shards=leaves.map(([x,y,z,lean,size],i)=>{
    const node=new THREE.Group(); node.name='VirtualPadRuneFragment'+(i+1); node.userData.dynamicShadow=true;
    node.position.set(x,y,z); node.scale.setScalar(size); node.rotation.set(.08,(i-1)*-.17,lean); parent.add(node);
    const contour=outline.map(([u,v],j)=>[u+(j===2?.16*(i-1):0),v*(i===1?1:.90)] as [number,number]);
    batchParts(node,kit.bronze,[cutSlab(contour,.40,.085)],'VirtualPadRuneStone');
    const field=cutSlab(contour.map(([u,v])=>[u*.925,v*.925]),.032,.025);
    const marks:THREE.BufferGeometry[]=[];
    for(const face of [-1,1]){
      marks.push(...inscribe(glyphs[i],.90,new THREE.Vector3(0,0,face*.332),false,.058));
    }
    batchParts(node,kit.dark,[field.clone().translate(0,0,-.28),field.translate(0,0,.28)],'VirtualPadRuneCartouche');
    batchParts(node,kit.teal,marks,'VirtualPadRuneScript');
    return node;
  });
  let phase=0;
  return (_time,dt,approach,signal)=>{
    phase+=dt*(.62+.39*approach+.16*signal);
    // The incoming signal is read sequentially, from the wrist rest to the
    // suspended tablets; the keys keep their original input semantics.
    keyLights.forEach((ink,row)=>{
      const sweep=.5+.5*Math.sin(phase*2.4-row*1.58);
      ink.emissiveIntensity=.38+.19*sweep+approach*(.26+.40*sweep)+signal*.18;
    });
    shards.forEach((shard,i)=>{
      const wave=phase+i*1.92;
      shard.position.y=leaves[i][1]+.12*Math.sin(wave);
      shard.rotation.y=(i-1)*-.17+.12*Math.sin(wave*.83);
      shard.rotation.z=leaves[i][3]+.045*Math.cos(wave);
    });
  };
}
