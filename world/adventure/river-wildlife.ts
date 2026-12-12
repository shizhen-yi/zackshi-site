import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {CANOPY_SPRINGS,RIVER_FORKS} from './terrain';

const riverBanks = RIVER_FORKS.map((course,index) => {
  const bank = course(index === 0 ? .963 : .901);
  return {x: bank.x + bank.width + .88, z: bank.z, rx: .58, rz: .86, count: 2};
});

function tint(geometry: THREE.BufferGeometry, color: string) {
  const rgb = new THREE.Color(color), count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let index = 0; index < count; index += 1) rgb.toArray(colors, index * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function join(parts: THREE.BufferGeometry[]) {
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return geometry;
}

function swiftGeometry() {
  const positions: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [];
  // The river swifts keep their clear, light-catching wings, but their body
  // and leading wing bones now sit in Starwing's ink-stone / dark-cyan range.
  const ink = new THREE.Color('#19353f'), jade = new THREE.Color('#4d9499');
  const gold = new THREE.Color('#d99a59'), paint = new THREE.Color();
  const rows = 12, columns = 4;
  for (const side of [-1, 1]) {
    const base = positions.length / 3;
    for (let row = 0; row <= rows; row += 1) {
      const span = row / rows;
      for (let column = 0; column <= columns; column += 1) {
        const chord = column / columns;
        const trailing = Math.pow(1 - span, .68) * (.42 + .02 * Math.sin(span * 31.)) + .025;
        const sweep = -.26 + .71 * span * span - .12 * Math.sin(span * Math.PI);
        positions.push(side * (.08 + 1.12 * span),
          .14 * Math.sin(span * Math.PI) - .12 * span + .085 * Math.sin(Math.PI * chord) * (1 - span),
          sweep + chord * trailing);
        paint.copy(ink).lerp(jade, Math.sin(Math.PI * span) * (.42 + .45 * chord));
        paint.lerp(gold, .82 * THREE.MathUtils.smoothstep(span, .77, 1) * (.22 + .78 * chord));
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
    for (let i = 0; i < 4; i += 1) {ink.toArray(colors, colors.length); uv.push(0,0);}
    indices.push(tail, tail + 1, tail + 2, tail, tail + 2, tail + 3);
  }
  const wings = new THREE.BufferGeometry();
  wings.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  wings.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  wings.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  wings.setIndex(indices);
  wings.computeVertexNormals();
  return join([
    wings,
    tint(new THREE.SphereGeometry(1, 12, 7).scale(.103,.102,.35).translate(0,.027,-.036),'#326781'),
    tint(new THREE.SphereGeometry(1, 10, 7).scale(.078,.079,.11).translate(0,.068,-.308),'#528f9f'),
    tint(new THREE.ConeGeometry(.033,.16,8).rotateX(-Math.PI/2).translate(0,.049,-.414),'#d9956f'),
    ...[-1,1].map(side=>tint(
      new THREE.SphereGeometry(1,8,5).scale(.024,.023,.018).translate(side*.067,.089,-.348),
      '#d59a5f')),
    ...[-1,1].map(side=>tint(
      new THREE.SphereGeometry(1,7,5).scale(.013,.014,.014).translate(side*.085,.089,-.355),
      '#111d20')),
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
  const material = new THREE.MeshStandardMaterial({vertexColors:true, side:THREE.DoubleSide, roughness:.63,
    emissive:'#305f70', emissiveIntensity:.07});
  material.onBeforeCompile = shader => {
    shader.uniforms.uSwiftTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>','#include <common>\nuniform float uSwiftTime; attribute float aSwiftEffort;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        float span=clamp((abs(position.x)-.23)/.97,0.,1.);
        float phase=uSwiftTime*7.4+float(gl_InstanceID)*1.29-span*.73;
        float glide=mix(.24,1.,smoothstep(-.26,.59,cos(uSwiftTime*.77+float(gl_InstanceID)*.31)));
        glide=mix(glide,1.,aSwiftEffort);
        transformed.y+=sin(phase)*span*span*.29*glide;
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
      const lift = THREE.MathUtils.damp(previousLift,pressure,pressure>previousLift?3.4:1.25,dt);
      lifts[routeIndex] = lift;
      for (let member=0;member<route.count;member+=1) {
        const age=route.phase+time*route.pace-member*.128+.044*Math.sin(time*.91+member*4.6);
        const side=(member%2?1:-1)*(.85+member*.45);
        let x=route.x+(route.rx+side)*Math.sin(age);
        let z=route.z+(route.rz+side*.44)*Math.cos(age);
        let y=route.y+route.lift*Math.sin(age*1.7)+side*.32;
        let vx=(route.rx+side)*Math.cos(age);
        let vy=route.lift*1.28*Math.cos(age*1.7);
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
        look.set(x-vx,y-vy-(lift-previousLift)*27,z-vz);
        pose.lookAt(look);
        pose.rotateZ(-.26+.15*Math.sin(age*1.7)+.08*Math.cos(time*.79+member*.74)-.21*response);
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
  const parts = [
    // A low, dark shell and teal throat preserve the skipper's small round
    // silhouette while echoing the dragon's plated back.
    surface(new THREE.SphereGeometry(1, 16, 10).scale(.224,.142,.33).translate(0,.27,.025),'#1d3d42'),
    surface(new THREE.SphereGeometry(1, 14, 9).scale(.183,.102,.148).translate(0,.26,-.244),'#397579'),
  ];
  for (const side of [-1, 1]) {
    const shoulder=new THREE.Vector3(side*.136,.235,-.126);
    const wrist=new THREE.Vector3(side*.175,.068,-.204);
    const forearm=wrist.clone().sub(shoulder);
    const joint=new THREE.CapsuleGeometry(.049,forearm.length()-.046,3,8);
    joint.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),forearm.normalize()));
    joint.translate(...shoulder.lerp(wrist,.5).toArray());
    parts.push(
      surface(new THREE.SphereGeometry(1,12,7).scale(.107,.117,.20).translate(side*.216,.195,.10),'#2b5b5b'),
      surface(joint,'#4d8277'),
      surface(new THREE.SphereGeometry(1,9,6).scale(.056,.022,.069).translate(side*.173,.047,-.201),'#b67e47'),
      surface(new THREE.SphereGeometry(1,9,6).scale(.064,.048,.161).translate(side*.244,.074,.139),'#366660'),
      surface(new THREE.ConeGeometry(.027,.105,5).rotateX(-Math.PI/2).translate(side*.173,.055,-.254),'#d59a5f'),
      surface(new THREE.ConeGeometry(.021,.083,5).rotateX(-Math.PI/2).translate(side*.138,.053,-.247),'#d59a5f'),
      surface(new THREE.ConeGeometry(.021,.083,5).rotateX(-Math.PI/2).translate(side*.208,.053,-.247),'#d59a5f'),
      surface(new THREE.SphereGeometry(1,10,7).scale(.031,.037,.024).translate(side*.122,.337,-.284),'#f0b36a',0),
      surface(new THREE.SphereGeometry(1,8,6).scale(.02,.025,.021).translate(side*.137,.344,-.298),'#141f22',0),
    );
  }
  const geometry = join(parts);
  const material = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.58,metalness:.015});
  material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nattribute float aSkipperSkin; varying vec4 vSkipperHide;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvSkipperHide=vec4(position,aSkipperSkin);');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying vec4 vSkipperHide;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec3 hide=vSkipperHide.xyz;
        float detail=vSkipperHide.w*(1.-smoothstep(.011,.036,length(fwidth(hide))));
        float pigment=.5;
        if(detail>0.){
          pigment=.5+.5*sin(dot(hide,vec3(48.,-23.,63.))+1.6*sin(dot(hide,vec3(72.,54.,-38.))));
          float flecks=sin(dot(hide,vec3(176.,-98.,145.)))*sin(dot(hide,vec3(-71.,203.,149.)));
          float stripe=(1.-smoothstep(.011,.047,abs(hide.x+.021*sin(31.*hide.z))))*smoothstep(.27,.41,hide.y);
          float dorsal=smoothstep(.30,.39,hide.y)*(1.-smoothstep(.035,.14,abs(hide.x)));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.06,.15,.16),dorsal*.42);
          diffuseColor.rgb*=1.+detail*(.26*(pigment-.5)+.086*flecks+.18*stripe);
        }
      `)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,mix(.42,.76,pigment),detail*.78);
      `);
  };
  material.customProgramCacheKey=()=> 'riverbank-skipper-hide';
  const habitats = [...CANOPY_SPRINGS.map(habitat=>({...habitat,count:3})),...riverBanks];
  const count = habitats.reduce((total,habitat)=>total+habitat.count,0);
  const skippers = new THREE.InstancedMesh(geometry, material, count);
  skippers.name='RiverbankSkippers';
  skippers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  skippers.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,2,-9),42);
  parent.add(skippers);
  const pose = new THREE.Object3D();
  const reactions = Array.from({length:count},()=>({
    armed:true, offset:0, heading:undefined as number | undefined,
    jump:undefined as {start:number; turn:number} | undefined,
  }));
  return (time:number,dt:number,player?:THREE.Vector3) => {
    let instance=0;
    for (const [index, habitat] of habitats.entries()) {
      for (let member=0;member<habitat.count;member+=1) {
        const reaction=reactions[instance];
        const cycle=time*(.38+.073*member)+index*.29+member*.43;
        const part=cycle-Math.floor(cycle);
        const hop=THREE.MathUtils.clamp((part-.61)/.28,0,1);
        const step=Math.floor(cycle)+THREE.MathUtils.smoothstep(hop,0,1);
        const jumpProgress=reaction.jump?THREE.MathUtils.clamp((time-reaction.jump.start)/.68,0,1):0;
        if (jumpProgress===1 && reaction.jump) {
          reaction.offset+=reaction.jump.turn;
          reaction.jump=undefined;
        }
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
          if (distance<2.45 && reaction.armed && !reaction.jump) {
            const direction=awayX*tangentX+awayZ*tangentZ<0?-1:1;
            reaction.jump={start:time+.12+.095*member,turn:direction*(index<CANOPY_SPRINGS.length?.48:1.08)};
            reaction.armed=false;
          }
        }
        const naturalLift=.29*Math.sin(Math.PI*hop);
        const startledLift = reaction.jump ? .61 * Math.sin(Math.PI * jumpProgress) : 0;
        const landingPhase=startledLift>naturalLift?jumpProgress:hop;
        const height=Math.max(naturalLift,startledLift);
        const facing=Math.atan2(tangentX,tangentZ)+Math.PI+(reaction.jump && reaction.jump.turn<0?Math.PI:0);
        const previous=reaction.heading??facing;
        const angleError=Math.atan2(Math.sin(facing-previous),Math.cos(facing-previous));
        reaction.heading=previous+angleError*(1-Math.exp(-14*dt));
        pose.position.set(x,ground(x,z)+height,z);
        pose.rotation.set(-.17*Math.sin(landingPhase*Math.PI*2),reaction.heading,0);
        pose.scale.setScalar(.72+.20*member);
        pose.updateMatrix();
        skippers.setMatrixAt(instance++,pose.matrix);
      }
    }
    skippers.instanceMatrix.needsUpdate=true;
  };
}
