import * as THREE from 'three';
import {coloredSurface, mergeParts, tint} from './natural-geometry';
import {CANOPY_SPRINGS,RIVER_FORKS} from './terrain';

const riverBanks = RIVER_FORKS.map((course,index) => {
  const bank = course(index === 0 ? .963 : .901);
  return {x: bank.x + bank.width + .88, z: bank.z, rx: .58, rz: .86, count: 2};
});

function swiftGeometry() {
  const positions: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [];
  // Bury the wing roots in the shoulders, then sweep the tips aft.
  const ink = new THREE.Color('#102a32'), jade = new THREE.Color('#2f6972');
  const deep = new THREE.Color('#0b1b23'), gold = new THREE.Color('#d49a55'), paint = new THREE.Color();
  const rows = 14, columns = 5;
  for (const side of [-1, 1]) {
    const base = positions.length / 3;
    for (let row = 0; row <= rows; row += 1) {
      const span = row / rows;
      for (let column = 0; column <= columns; column += 1) {
        const chord = column / columns;
        const trailing = Math.pow(1 - span, .72) * (.36 + .018 * Math.sin(span * 31.) + (row%2 && row>4 ? .082 : 0)) + .009;
        const sweep = -.24 + .81 * Math.pow(span, 1.42) - .18 * Math.sin(span * Math.PI);
        positions.push(side * (.028 + 1.27 * span),
          .05 + .16 * span + .042 * Math.sin(Math.PI * chord) * (1 - span),
          sweep + chord * trailing);
        paint.copy(deep).lerp(jade, column===2||column===3?.77:.035);
        const bar=Math.max(0,1-13*Math.abs(span-.44-.24*chord));
        paint.lerp(gold, .58*bar+.95*THREE.MathUtils.smoothstep(span,.82,1));
        paint.toArray(colors, colors.length);
        uv.push(chord, span);
        if (row && column) {
          const k = base + row * (columns + 1) + column;
          indices.push(k - columns - 2, k - 1, k - columns - 1, k - columns - 1, k - 1, k);
        }
      }
    }
    const tail = positions.length / 3;
    positions.push(0,0,.13, side*.065,.014,.29, side*.22,-.025,.59, side*.034,0,.43);
    for (let i = 0; i < 4; i += 1) {
      (i===2 ? gold : ink).toArray(colors, colors.length);
      uv.push(0,0);
    }
    indices.push(tail, tail + 1, tail + 2, tail, tail + 2, tail + 3);
    // Paired swept plumes lie flat in flight.
    const crest=positions.length/3;
    positions.push(side*.02,.105,-.36,side*.054,.092,-.303,side*.098,.168,-.159,side*.024,.129,-.274);
    for(const tone of [deep,ink,gold,deep]){tone.toArray(colors,colors.length);uv.push(0,0);}
    indices.push(crest,crest+1,crest+3,crest+1,crest+2,crest+3);
  }
  return mergeParts([
    coloredSurface(positions, colors, uv, indices),
    tint(new THREE.SphereGeometry(1, 10, 6).scale(.078,.072,.34).translate(0,.045,-.015),'#102632'),
    // A compact shoulder/chest volume makes the wing root read into the neck
    // instead of disappearing as a flat seam behind the head.
    tint(new THREE.SphereGeometry(1, 8, 5).scale(.091,.074,.12).translate(0,.054,-.232),'#183b43'),
    tint(new THREE.SphereGeometry(1, 9, 6).scale(.061,.058,.095).translate(0,.068,-.325),'#1f484e'),
    tint(new THREE.ConeGeometry(.024,.14,8).rotateX(-Math.PI/2).translate(0,.057,-.404),'#d49a55'),
    ...[-1,1].map(side=>tint(
      new THREE.SphereGeometry(1,6,4).scale(.015,.014,.012).translate(side*.048,.087,-.352),
      '#d49a55')),
    ...[-1,1].map(side=>tint(
      new THREE.SphereGeometry(1,5,4).scale(.008,.009,.009).translate(side*.054,.088,-.359),
      '#081419')),
  ]);
}

const airRoutes = [
  {count:9,x:-18,y:11,z:-26,rx:13,rz:8,lift:2.5,phase:.7,pace:.34,scale:.86,color:'#b2e6ff'},
  {count:8,x:12,y:22,z:-59,rx:23,rz:11,lift:3.7,phase:2.4,pace:.23,scale:1.31,color:'#f4c6a7'},
  {count:10,x:-11,y:45,z:-103,rx:38,rz:14,lift:4.8,phase:4.1,pace:.16,scale:1.63,color:'#b6eada'},
  {count:6,x:6,y:8,z:-23,rx:17,rz:13,lift:2.1,phase:3.3,pace:.31,scale:.70,color:'#ffe0a1'},
  {count:8,x:-36,y:28,z:-65,rx:24,rz:14,lift:4.9,phase:5.7,pace:.24,scale:1.14,color:'#b6e7cb'},
  {count:9,x:18,y:72,z:-142,rx:44,rz:18,lift:7.1,phase:2.8,pace:.15,scale:1.83,color:'#e2c3ef'},
] as const;

/** Original hooked-wing river swifts travel from the lower canopy to the falls. */
export function buildRiverSwifts(parent: THREE.Group, clock: {value:number}) {
  const geometry = swiftGeometry();
  const count = airRoutes.reduce((total,route)=>total+route.count,0);
  const wingEffort = new THREE.InstancedBufferAttribute(new Float32Array(count),1);
  wingEffort.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aSwiftEffort',wingEffort);
  const material = new THREE.MeshStandardMaterial({vertexColors:true, side:THREE.DoubleSide, roughness:.71,
    emissive:'#305f70', emissiveIntensity:.07});
  material.onBeforeCompile = shader => {
    shader.uniforms.uSwiftTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>','#include <common>\nuniform float uSwiftTime; attribute float aSwiftEffort;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        float span=clamp((abs(position.x)-.23)/1.07,0.,1.);
        float phase=uSwiftTime*7.4+float(gl_InstanceID)*1.29-span*.94;
        phase+=.85*sin(uSwiftTime*1.8+float(gl_InstanceID))+.19*cos(phase);
        float glide=mix(.24,1.,smoothstep(-.26,.59,cos(uSwiftTime*.77+float(gl_InstanceID)*.31)));
        glide=mix(glide,1.,aSwiftEffort);
        float flap=sin(phase)*span*.42*glide;
        transformed.y+=sin(flap)*span*.96;
        transformed.x-=sign(position.x)*(1.-cos(flap))*span*.96;
        transformed.z+=cos(phase)*span*span*.076*glide;
      `);
  };
  material.customProgramCacheKey = () => 'hookwing-river-swift';
  const flock = new THREE.InstancedMesh(geometry, material, count);
  flock.name = 'RiverSwiftFlocks';
  flock.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flock.boundingSphere = new THREE.Sphere(new THREE.Vector3(0,34,-78),112);
  let index = 0;
  for (const route of airRoutes) {
    for (let member=0;member<route.count;member+=1) flock.setColorAt(index++,new THREE.Color(route.color));
  }
  parent.add(flock);
  const pose = new THREE.Object3D(), look = new THREE.Vector3();
  const lifts = new Float32Array(airRoutes.length);
  return (time:number,reveal:number,dt:number,player?:THREE.Vector3) => {
    let index = 0;
    for (const [routeIndex, route] of airRoutes.entries()) {
      const bank = routeIndex === 0 ? riverBanks[1] : routeIndex === 3 ? riverBanks[0] : undefined;
      const distance = bank && player && reveal >= 1 ? Math.hypot(player.x-bank.x,player.z-bank.z) : Infinity;
      const pressure = 1-THREE.MathUtils.smoothstep(distance,3,8.5);
      const previousLift = lifts[routeIndex];
      const rate=pressure>previousLift?3.4:1.25;
      const lift = THREE.MathUtils.damp(previousLift,pressure,rate,dt);
      const climbRate=(pressure-lift)*rate;
      lifts[routeIndex] = lift;
      for (let member=0;member<route.count;member+=1) {
        const age=route.phase+time*route.pace-member*.128+.044*Math.sin(time*.91+member*4.6);
        const side=(member%2?1:-1)*(.85+member*.45);
        let x=route.x+(route.rx+side)*Math.sin(age);
        let z=route.z+(route.rz+side*.44)*Math.cos(age);
        let y=route.y+route.lift*Math.sin(age*1.7)+side*.32;
        let vx=(route.rx+side)*Math.cos(age);
        let vy=route.lift*1.7*Math.cos(age*1.7);
        let vz=-(route.rz+side*.44)*Math.sin(age);
        // The nearest flock crosses above the reveal, then flows back into
        // its normal route before the camera reaches the explorer.
        const lead=routeIndex===0, returnFlock=routeIndex===4;
        const crossing=lead||returnFlock?THREE.MathUtils.smoothstep(reveal,lead?.13:.32,lead?.39:.55)*
          (1-THREE.MathUtils.smoothstep(reveal,lead?.71:.83,.99)):0;
        const direction=lead?1:-1;
        x=THREE.MathUtils.lerp(x,direction*(-28+62*reveal-member*1.7),crossing);
        y=THREE.MathUtils.lerp(y,(lead?19.3:29.8)+4.4*Math.sin(Math.PI*reveal)+side*.35,crossing);
        z=THREE.MathUtils.lerp(z,(lead?-18:-43)-16*reveal+member*1.5,crossing);
        vx=THREE.MathUtils.lerp(vx,26*direction,crossing);
        vy=THREE.MathUtils.lerp(vy,0,crossing);
        vz=THREE.MathUtils.lerp(vz,-8,crossing);
        // The two low flocks gain clearance in sequence as a walker reaches
        // their bank. The distant flocks and the opening crossing keep their routes.
        const response=THREE.MathUtils.smoothstep(lift,member*.065,.83+member*.014);
        x+=routeIndex===0?-2.7*response:1.1*response;
        y+=response*(3.4+.13*member);
        z-=2.1*response;
        pose.position.set(x,y,z);
        look.set(x-vx,y-vy-climbRate*2.4,z-vz);
        pose.lookAt(look);
        // The short ends of the ellipse demand a tighter bank.
        const curvature=(route.rx+side)*(route.rz+side*.44)/Math.max(1,vx*vx+vz*vz);
        const bankAngle=Math.atan(curvature*route.pace*1.16);
        pose.rotateZ(THREE.MathUtils.lerp(bankAngle,-.26,crossing)+.07*Math.cos(time*.79+member*.74)+.16*response);
        pose.scale.setScalar(route.scale*(.91+.15*Math.sin(member*4.3)));
        pose.updateMatrix();
        wingEffort.setX(index,response);
        flock.setMatrixAt(index++,pose.matrix);
      }
    }
    flock.instanceMatrix.needsUpdate=true;
    wingEffort.needsUpdate=true;
  };
}

/** Bank skippers wait between short hops round the pools and river mouth. */
export function buildBankSkippers(parent: THREE.Group, ground: (x:number,z:number)=>number) {
  function surface(geometry: THREE.BufferGeometry, color: string, detail = 1) {
    const skin = new Float32Array(geometry.getAttribute('position').count).fill(detail);
    geometry.setAttribute('aSkipperSkin', new THREE.BufferAttribute(skin,1));
    return tint(geometry,color);
  }
  // The eyelid wraps the iris. Its swept ridge runs back along either side
  // of the skull, leaving the throat and the front of the muzzle clear.
  const oval=(x:number,y:number,z:number,rx:number,ry:number,rz:number,color:string,
    detail=1,yaw=0,segments=8)=>surface(new THREE.SphereGeometry(1,segments,Math.round(segments*.64))
      .scale(rx,ry,rz).rotateY(yaw).translate(x,y,z),color,detail);
  const parts = [
    oval(0,.239,.026,.224,.157,.327,'#102d34',1,0,14),
    oval(0,.248,-.213,.201,.123,.19,'#1d4749',1,0,14),
    // A low dorsal keel gives the bank skipper a plated back instead of a
    // single inflated oval, while remaining part of the same joined mesh.
    oval(0,.382,-.015,.102,.026,.228,'#285b56',1,0,10),
    oval(0,.399,-.026,.052,.010,.168,'#9a6b36',0,0,8),
  ];
  for (const s of [-1,1]) {
    const shoulder=new THREE.Vector3(s*.133,.22,-.126), wrist=new THREE.Vector3(s*.177,.061,-.205);
    const forearm=wrist.clone().sub(shoulder);
    const joint=new THREE.CapsuleGeometry(.049,forearm.length()-.046,2,7);
    joint.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),forearm.normalize()));
    joint.translate(...shoulder.lerp(wrist,.5).toArray());
    parts.push(
      oval(s*.2,.177,.092,.114,.119,.197,'#23484a',1,-s*.22,10),
      oval(s*.23,.066,.136,.065,.048,.162,'#417364',1,-s*.22),
      surface(joint,'#46756b'),
      oval(s*.175,.041,-.206,.055,.023,.068,'#a87337'),
      oval(s*.105,.314,-.214,.074,.081,.138,'#132e32',1,-s*.19,10),
      oval(s*.154,.334,-.309,.032,.024,.016,'#c1843b',0,-s*.65,10),
      oval(s*.163,.335,-.321,.021,.009,.005,'#070f12',0,-s*.65),
      oval(s*.161,.341,-.324,.004,.004,.004,'#fff4cd',0,0,5),
      oval(s*.056,.291,-.38,.01,.006,.009,'#102425',0,0,5),
    );
    for(const toe of [-1,0,1]){
      parts.push(oval(s*(.174+toe*.039),.032,-.26+.014*Math.abs(toe),
        .015,.011,.062,'#e09e53',0,-s*toe*.36,6));
    }
  }
  const geometry = mergeParts(parts);
  const habitats = [...CANOPY_SPRINGS.map(habitat=>({...habitat,count:3})),...riverBanks];
  const count = habitats.reduce((total,habitat)=>total+habitat.count,0);
  const extension=new THREE.InstancedBufferAttribute(new Float32Array(count),1);
  geometry.setAttribute('aJump',extension.setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.64,metalness:0});
  material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nattribute float aSkipperSkin, aJump; varying vec4 vSkipperHide;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vSkipperHide=vec4(position,aSkipperSkin);
        float ankle=(1.-smoothstep(.05,.245,position.y))*smoothstep(-.12,.1,position.z);
        transformed.z+=aJump*ankle*.21;
        transformed.y-=aJump*ankle*.06;
      `);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying vec4 vSkipperHide;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec3 hide=vSkipperHide.xyz;
        float detail=vSkipperHide.w*(1.-smoothstep(.011,.036,length(fwidth(hide))));
        float pigment=.5;
        if(detail>0.){
          pigment=.5+.5*sin(dot(hide,vec3(48.,-23.,63.))+1.6*sin(dot(hide,vec3(72.,54.,-38.))));
          float flecks=sin(dot(hide,vec3(176.,-98.,145.)))*sin(dot(hide,vec3(-71.,203.,149.)));
          float ridge=abs(abs(hide.x)-.115+.07*hide.z+.012*sin(22.*hide.z));
          float band=(1.-smoothstep(.005,.022,ridge))*smoothstep(.302,.365,hide.y);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.54,.27,.066),band*detail);
          float keel=smoothstep(.33,.39,hide.y)*(1.-smoothstep(.06,.16,abs(hide.x))) * smoothstep(-.25,.12,hide.z);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.075,.20,.19),keel*.42*detail);
          float lip=hide.y-.232+.38*hide.x*hide.x;
          float jaw=detail*(1.-smoothstep(-.31,-.164,hide.z));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.59,.45,.21),jaw*(1.-smoothstep(-.022,0.,lip)));
          diffuseColor.rgb*=1.-.9*jaw*(1.-smoothstep(.001,.005,abs(lip)));
          diffuseColor.rgb*=1.+detail*(.28*(pigment-.5)+.106*flecks);
        }
      `)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,mix(.42,.76,pigment),detail*.78);
      `);
  };
  material.customProgramCacheKey=()=> 'riverbank-skipper-hide';
  const skippers = new THREE.InstancedMesh(geometry, material, count);
  skippers.name='RiverbankSkippers';
  skippers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  skippers.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,2,-9),42);
  parent.add(skippers);
  const pose = new THREE.Object3D();
  const reactions = Array.from({length:count},()=>({
    armed:true, offset:0, phase:0, heading:undefined as number | undefined,
    jump:undefined as {start:number; turn:number; step:number} | undefined,
  }));
  return (time:number,dt:number,player?:THREE.Vector3) => {
    let instance=0;
    for (const [index, habitat] of habitats.entries()) {
      for (let member=0;member<habitat.count;member+=1) {
        const reaction=reactions[instance];
        // Hold the last footprint through the escape and restart the normal
        // cycle at rest, so the next small hop cannot cut into the landing.
        const clock=time*(.38+.073*member)+index*.29+member*.43+.054*Math.sin(time*2.4+instance);
        const elapsed=reaction.jump?time-reaction.jump.start:0;
        if (elapsed>=.86 && reaction.jump) {
          reaction.offset+=reaction.jump.turn;
          reaction.phase=reaction.jump.step-clock;
          reaction.jump=undefined;
        }
        const cycle=reaction.jump?.step??(clock+reaction.phase);
        const part=cycle-Math.floor(cycle);
        const hop=THREE.MathUtils.clamp((part-.61)/.28,0,1);
        const step=Math.floor(cycle)+THREE.MathUtils.smoothstep(hop,0,1);
        const jumpProgress=THREE.MathUtils.clamp(elapsed/.68,0,1);
        const retreat=(reaction.jump?.turn??0)*THREE.MathUtils.smoothstep(jumpProgress,0,1);
        const angle=3.4+index*1.8+member*.82+step*.145+reaction.offset+retreat;
        const bank=1.11+.045*Math.sin(member*4.6);
        const x=habitat.x+habitat.rx*bank*Math.cos(angle);
        const z=habitat.z+habitat.rz*bank*Math.sin(angle);
        const tangentX=-habitat.rx*Math.sin(angle), tangentZ=habitat.rz*Math.cos(angle);
        if (player) {
          const awayX=x-player.x, awayZ=z-player.z;
          const distance=Math.hypot(awayX,awayZ);
          if (distance>3.55) reaction.armed=true;
          if (distance<2.45 && reaction.armed && !reaction.jump && (hop===0||hop===1)) {
            const direction=awayX*tangentX+awayZ*tangentZ<0?-1:1;
            reaction.jump={step,start:time+(direction<0?.32:.12)+.095*member,turn:direction*(index<CANOPY_SPRINGS.length?.48:1.08)};
            reaction.armed=false;
          }
        }
        const landingPhase=reaction.jump?jumpProgress:hop;
        const arc=4*landingPhase*(1-landingPhase);
        const height=(reaction.jump?.61:.29)*arc;
        const facing=Math.atan2(tangentX,tangentZ)+Math.PI+(reaction.jump && reaction.jump.turn<0?Math.PI:0);
        const previous=reaction.heading??facing;
        const angleError=Math.atan2(Math.sin(facing-previous),Math.cos(facing-previous));
        reaction.heading=previous+THREE.MathUtils.clamp(angleError*(1-Math.exp(-14*dt)),-10*dt,10*dt);
        pose.position.set(x,ground(x,z)+height,z);
        pose.rotation.set(.17*Math.sin(landingPhase*Math.PI*2),reaction.heading,0,'YXZ');
        extension.setX(instance,arc);
        const size=.72+.20*member;
        const prep=reaction.jump?(time-reaction.jump.start+.055)/.046:(part-.57)/.045;
        const land=reaction.jump?(elapsed-.73)/.055:(part-.915)/.036;
        const flex=1+.086*arc-.14*Math.exp(-prep*prep)-.11*Math.exp(-land*land);
        pose.scale.set(size/Math.sqrt(flex),size*flex,size/Math.sqrt(flex));
        pose.updateMatrix();
        skippers.setMatrixAt(instance++,pose.matrix);
      }
    }
    extension.needsUpdate=true;
    skippers.instanceMatrix.needsUpdate=true;
  };
}
