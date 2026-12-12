import * as THREE from 'three';
import {batchParts, cutSlab, inlay, shaft, stoneSector, type InstrumentKit, type InstrumentMotion} from './landmark-instruments';

const TAU=2*Math.PI;
const v=(x:number,y:number,z:number)=>new THREE.Vector3(x,y,z);

export function buildZhiji(parent: THREE.Group, kit: InstrumentKit): InstrumentMotion {
  const masonry:THREE.BufferGeometry[]=[], sandstone:THREE.BufferGeometry[]=[], brass:THREE.BufferGeometry[]=[];
  for(let i=0;i<16;i++){
    const a=TAU*i/16;
    masonry.push(stoneSector(2.53,4.82,a+.007,a+TAU/16-.007,.42,.08));
    brass.push(inlay(4.29,4.35,a+.04,a+TAU/16-.04,.427));
  }
  sandstone.push(new THREE.CylinderGeometry(2.7,3.38,.54,16).translate(0,.27,0));
  // Three buttresses rise to the fixed azimuth table. The air between their
  // pointed arches makes the upper instrument read separately from the drum.
  const foot=[[.7,.43],[4.0,.39],[3.73,.85],[3.22,1.08],[3.04,1.38],[3.20,2.38],
    [3.83,2.65],[3.78,2.91],[2.32,2.83],[2.16,2.26],[1.90,1.86],[.96,1.45]] as const;
  for(let i=0;i<3;i++){
    const yaw=i*TAU/3+.30;
    masonry.push(cutSlab(foot,.95,.095).rotateY(yaw));
    brass.push(new THREE.CylinderGeometry(.25,.25,1.19,12).rotateX(Math.PI/2).translate(2.84,2.37,0).rotateY(yaw));
  }
  sandstone.push(new THREE.CylinderGeometry(.69,1.40,2.25,14).translate(0,1.55,0));
  // A single split meridian at the back carries the zenith sight. Its narrow
  // copper rail is offset from the broad horizontal discs in the foreground.
  const spine=[[-3.98,2.84],[-4.29,3.58],[-4.12,4.84],[-3.54,6.16],
    [-2.55,7.27],[-1.39,8.00],[-.56,8.30]] as const;
  for(const side of [-1,1]){
    const joints=spine.map(([x,y],i)=>{
      const a=spine[Math.max(0,i-1)], b=spine[Math.min(spine.length-1,i+1)];
      const normal=new THREE.Vector2(a[1]-b[1],b[0]-a[0]).normalize();
      const width=.26-i*.017;
      return [new THREE.Vector2(side*(x+normal.x*width),y+normal.y*width),
        new THREE.Vector2(side*(x-normal.x*width),y-normal.y*width)];
    });
    for(let i=1;i<joints.length;i++){
      const [a,b]=joints[i-1], [d,c]=joints[i];
      // Leave a hairline at each joint after applying the bevel.
      const corners=[a.clone().lerp(d,.036),b.clone().lerp(c,.036),c.clone().lerp(b,.036),d.clone().lerp(a,.036)];
      masonry.push(cutSlab(corners.map(p=>[p.x,p.y]),.44,.032).translate(0,0,-.58));
      for(const z of [-.832,-.328]){
        const from=a.clone().lerp(b,.50), to=d.clone().lerp(c,.50);
        const lo=from.clone().lerp(to,.20), hi=from.clone().lerp(to,.80);
        brass.push(shaft(v(lo.x,lo.y,z),v(hi.x,hi.y,z),.043,6));
      }
    }
    brass.push(shaft(v(side*.62,8.23,-.58),v(side*.47,8.34,0),.07));
  }
  // The sight and its two reticles stay on the beam axis.
  brass.push(new THREE.TorusGeometry(.52,.062,6,32).translate(0,8.34,0),
    new THREE.TorusGeometry(.27,.043,6,24).translate(0,8.34,0),
    new THREE.CylinderGeometry(.42,.88,1.34,12).translate(0,2.39,0));
  for(let i=0;i<8;i++){
    const x=Math.cos(i*TAU/8), y=Math.sin(i*TAU/8);
    brass.push(shaft(v(.27*x,8.34+.27*y,0),v(.59*x,8.34+.59*y,0),.027,6));
  }
  batchParts(parent,kit.stone,masonry,'ZhijiMeridianMasonry');
  batchParts(parent,kit.dark,sandstone,'ZhijiPedestal');
  batchParts(parent,kit.bronze,brass,'ZhijiZenithSight');

  const disks:{rotor:THREE.Group; rate:number}[]=[];
  function dial(name:string,r:number,y:number,tilt:number,rate:number,sectors:number){
    const mount=new THREE.Group(), rotor=new THREE.Group(); mount.position.y=y; mount.rotation.z=tilt;
    rotor.name=name; rotor.userData.dynamicShadow=true; mount.add(rotor); parent.add(mount);
    const rim:THREE.BufferGeometry[]=[], calibration:THREE.BufferGeometry[]=[], indices:THREE.BufferGeometry[]=[];
    for(let i=0;i<sectors;i++){
      const a=i*TAU/sectors;
      rim.push(stoneSector(r-.64,r,a+.009,a+TAU/sectors-.009,.36,.06));
      calibration.push(inlay(r-.56,r-.525,a+.050,a+TAU/sectors-.050,.366));
      for(let j=0;j<3;j++){
        const theta=a+(j+.35)*TAU/(3*sectors), len=j===0?.46:.20;
        const tick=new THREE.BoxGeometry(len,.018,j===0?.072:.038)
          .translate(r-.07-len/2,.37,0).rotateY(-theta);
        (i%3===0 && j===0 ? indices : calibration).push(tick);
      }
      if(i%3===0) indices.push(inlay(r-.18,r-.128,a+.10,a+TAU/sectors-.055,.368));
    }
    for(let i=0;i<3;i++){
      const a=i*TAU/3+.27;
      calibration.push(shaft(v(0,.12,0),v(Math.cos(a)*(r-.55),.12,Math.sin(a)*(r-.55)),.065));
    }
    calibration.push(new THREE.CylinderGeometry(.34,.40,.23,16).translate(0,.14,0));
    indices.push(inlay(.23,.28,0,TAU,.262));
    batchParts(rotor,kit.stone,rim,name+'Ring');
    batchParts(rotor,kit.bronze,calibration,name+'Scale');
    batchParts(rotor,kit.teal,indices,name+'Cardinals');
    disks.push({rotor,rate});
  }
  dial('ZhijiHorizon',4.10,2.90,.035,.056,18);
  dial('ZhijiEcliptic',3.10,4.10,-.22,-.085,15);
  dial('ZhijiLunarDial',1.82,5.78,.17,.12,12);

  // An alidade sweeps a pointed index over the inscribed horizon scale.
  const pointer=new THREE.Group(); pointer.name='ZhijiAlidade'; pointer.position.y=3.41;
  pointer.rotation.y=.53; pointer.userData.dynamicShadow=true; parent.add(pointer);
  const blade=cutSlab([[-1.28,-.13],[-.92,-.23],[.36,-.115],[3.45,-.085],[4.02,0],
    [3.45,.085],[.36,.115],[-.92,.23],[-1.28,.13]],.095,.032).rotateX(-Math.PI/2);
  batchParts(pointer,kit.bronze,[blade,
    new THREE.CylinderGeometry(.28,.34,.19,12).translate(0,.045,0)],'ZhijiIndexArm');
  batchParts(pointer,kit.teal,[shaft(v(2.92,.071,0),v(3.67,.071,0),.036,6)],'ZhijiIndexLine');
  // The opaque foot collimates the ray. A translucent, tapered shell and
  // vertex alpha let its upper tip dissolve above the physical sight.
  const glow=new THREE.MeshBasicMaterial({color:'#8affe5',vertexColors:true,transparent:true,depthWrite:false,toneMapped:true});
  const beam = (lower:number,upper:number,alpha:number)=>{
    const geo=new THREE.CylinderGeometry(upper,lower,6.20,20,6,true);
    geo.translate(0,6.22,0);
    const pos=geo.getAttribute('position'),rgba=new Float32Array(pos.count*4);
    for(let i=0;i<pos.count;i++){
      const fade=1-THREE.MathUtils.smoothstep(pos.getY(i),7.8,9.31);
      rgba.set([.68,1,.93,alpha*fade],4*i);
    }
    geo.setAttribute('color',new THREE.Float32BufferAttribute(rgba,4));
    return geo;
  };
  const column=batchParts(parent,glow,[beam(.049,.022,.97),beam(.28,.13,.15)],'ZhijiLightColumn');
  column.castShadow=false; column.receiveShadow=false; column.renderOrder=2;
  return (time,dt,approach,signal)=>{
    for(const disk of disks) disk.rotor.rotation.y+=dt*disk.rate*(1+.6*approach+.18*signal);
    pointer.rotation.y-=dt*(.049+.045*approach);
    glow.opacity=.68+approach*.17+signal*.08+.04*Math.sin(time*.93);
  };
}
