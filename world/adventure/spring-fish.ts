import * as THREE from 'three';
import {CANOPY_SPRINGS} from './terrain';
import {livingCrest,type LivingSignal} from './living-signal';

function fishGeometry() {
  const positions: number[] = [], indices: number[] = [], colors: number[] = [];
  const segments = 14, sides = 9;
  // Keep the shoal warm underneath, but give the upper silhouette the same
  // ink-stone / deep-teal register as Starwing's armour.
  const back = new THREE.Color('#0c202b'), flank = new THREE.Color('#285b5d');
  const belly = new THREE.Color('#8f8660'), stripe = new THREE.Color('#3d7770');
  const tint = new THREE.Color();
  for (let i=0;i<=segments;i++) {
    const u = i/segments;
    const body = Math.max(.035,Math.sin(Math.PI*u)**.69*(.69+.48*u));
    for (let j=0;j<=sides;j++) {
      const v = j/sides, angle = v*2*Math.PI;
      const side = Math.cos(angle), upper = Math.sin(angle);
      const dorsal = Math.max(0,upper) * Math.sin(Math.PI*u) * .016;
      positions.push(side*body*.112,upper*body*.096+dorsal,u*.51-.29);
      const shine = .72+.28*Math.sin(u*18.+upper*4.)**2;
      const lateral = (1-THREE.MathUtils.smoothstep(Math.abs(upper+.09),.08,.35))*
        THREE.MathUtils.smoothstep(u,.15,.31)*(1-THREE.MathUtils.smoothstep(u,.81,.94));
      tint.copy(flank).lerp(upper>0?back:belly,Math.abs(upper)*.82)
        .lerp(stripe,lateral*.78).multiplyScalar(shine);
      tint.toArray(colors,colors.length);
      if(i && j){
        const a = (i-1)*(sides+1)+j-1, b = a+sides+1;
        indices.push(a,a+1,b,a+1,b+1,b);
      }
    }
  }
  // Each row runs from the embedded base to the swept edge of the fin.
  // A small camber lets the ridge catch the light during a turn.
  const fin=(rows: [number,number,number,number,number,number][])=>{
    for(const [i,[x,y,z,dx,dy,dz]] of rows.entries()){
      const n=positions.length/3;
      positions.push(x,y,z, (x+dx)*.5+.004, (y+dy)*.5+.006, (z+dz)*.5, dx,dy,dz);
      for(const tone of ['#263e40','#a46432','#eca954'])tint.set(tone).toArray(colors,colors.length);
      if(i)for(const v of [n,n+1])indices.push(v-3,v-2,v,v-2,v+1,v);
    }
  };
  // One continuous rayed fin. The three longer spines lean back toward the tail.
  fin([[0,.04,.112,0,.055,.112],[0,.065,.084,.002,.142,.018],
    [0,.079,.054,0,.123,.014],[0,.081,.001,0,.165,-.078],
    [0,.067,-.041,.002,.128,-.08],[0,.06,-.090,0,.143,-.172],
    [0,.054,-.126,0,.105,-.169],[0,.021,-.212,0,.046,-.209]]);
  fin([[0,.026,-.214,.003,.114,-.477],[0,.019,-.236,.016,.066,-.444],
    [0,.01,-.248,.019,.027,-.401],[0,0,-.256,.017,0,-.365],
    [0,-.012,-.248,.01,-.026,-.402],[0,-.02,-.236,0,-.062,-.449],[0,-.026,-.214,-.012,-.101,-.477]]);
  for(const s of [-1,1]){
    fin([[s*.06,-.018,.055,s*.139,-.044,-.017],[s*.06,-.025,.026,s*.171,-.045,-.062],
      [s*.06,-.03,-.04,s*.18,-.048,-.121],[s*.044,-.025,-.09,s*.085,-.042,-.135]]);
    // The iris sinks into the curved flank, with a slightly domed pupil.
    const center=positions.length/3, steps=10;
    positions.push(s*.096,.027,.128);
    tint.set('#040d13').toArray(colors,colors.length);
    for(const [r,depth,tone] of [[.012,.093,'#081118'],[.015,.091,'#ffcd6d'],
      [.02,.086,'#ae5725'],[.024,.072,'#153235']] as const){
      const ring=positions.length/3;
      for(let i=0;i<steps;i++){
        const a=i/steps*Math.PI*2, y=Math.cos(a)*r, z=Math.sin(a)*r;
        positions.push(s*(depth-z*.48-y*.33),.027+y,.128+z);
        tint.set(r<.014&&i===1?'#fffce3':tone).toArray(colors,colors.length);
        const j=ring+i,k=ring+(i+1)%steps;
        if(ring===center+1)indices.push(center,j,k);
        else indices.push(j-steps,j,k,k,k-steps,j-steps);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Small shoals stay in the deep part of each basin and draw beneath the water. */
export function createSpringFish(
  clock: {value:number}, ripples: readonly THREE.Vector4[], groundHeight: (x:number,z:number)=>number,
  livingSignal?: LivingSignal,
) {
  const material = new THREE.MeshStandardMaterial({
    side:THREE.DoubleSide,vertexColors:true,roughness:.58,metalness:.035,emissive:'#102c31',emissiveIntensity:.18,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.uSwimTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>','#include <common>\nuniform float uSwimTime; varying vec3 vFishBody;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        float tail = 1.-smoothstep(-.51,.16,position.z);
        float id=float(gl_InstanceID);
        float beat = uSwimTime*6.2 + 12.*position.z + id*.71 + 1.4*sin(uSwimTime*2.1+id);
        // A nose-down escape drives a stronger stroke without resetting its phase.
        float dive = smoothstep(.044,.10,-normalize(instanceMatrix[2].xyz).y);
        transformed.x += sin(beat)*tail*tail*(.074+.038*cos(uSwimTime*2.1+id)+.06*dive);
        vFishBody=position;
      `);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying vec3 vFishBody;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        float scaleGrid=sin(vFishBody.z*92.+sin(vFishBody.y*27.)*1.7)*sin(vFishBody.x*86.-vFishBody.z*19.);
        float scaleSheen=smoothstep(.44,.92,scaleGrid)*.055;
        diffuseColor.rgb+=vec3(.08,.07,.035)*scaleSheen;
        float dorsal=smoothstep(.035,.09,vFishBody.y)*(1.-smoothstep(.02,.12,abs(vFishBody.x)));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.055,.14,.16),dorsal*.24);
      `);
  };
  material.customProgramCacheKey = () => 'spring-shoal-tail';
  const shoals = new THREE.Group();
  shoals.name = 'SpringShoals';
  const geometry = fishGeometry();
  const pose = new THREE.Object3D();
  const pale = new THREE.Color('#dfebbd'), red = new THREE.Color('#eb9671');
  const count = 12;
  const avoidanceRadius=2.45, softRadius=.32;
  const schools = CANOPY_SPRINGS.map(spring => {
    const school = new THREE.InstancedMesh(geometry,material,count);
    school.position.set(spring.x,spring.level,spring.z);
    school.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    school.boundingSphere = new THREE.Sphere(new THREE.Vector3(),Math.max(spring.rx,spring.rz));
    for(let i=0;i<count;i++) school.setColorAt(i,i%3?pale:red);
    shoals.add(school);
    return school;
  });
  const headings = CANOPY_SPRINGS.map(()=>Array.from({length:count},()=>({x:0,z:0,yaw:0,avoidX:0,avoidZ:0})));
  let lastTime: number|undefined;
  function update(time: number, player?: THREE.Vector3) {
    const initial=lastTime===undefined;
    const dt=THREE.MathUtils.clamp(time-(lastTime??time),0,.08);
    const turnBlend = 1-Math.exp(-13*dt);
    lastTime = time;
    for(const [index,school] of schools.entries()){
      const spring = CANOPY_SPRINGS[index];
      const near=player && Math.hypot(player.x-spring.x,player.z-spring.z)<Math.max(spring.rx,spring.rz)+avoidanceRadius;
      for(let i=0;i<count;i++){
        // Offset neighbouring lanes while the group follows the same current.
        const phase = time*(.60+index*.052)+i*.405+index*2.2+.092*Math.sin(time*.96+i*.84);
        const r = .34+.083*Math.sin(i*2.4)+.047*Math.sin(time*.87+i*1.7);
        let x = Math.cos(phase)*spring.rx*r, z = Math.sin(phase)*spring.rz*r;
        // Ease each fish away from the visitor. Soften the direction under
        // a foot so crossing the centre of a fish cannot flip its offset.
        const heading=headings[index][i];
        const awayX=near?x+spring.x-player.x:0,awayZ=near?z+spring.z-player.z:0;
        const range=near?Math.hypot(awayX,awayZ,player.y-spring.level):Infinity;
        const evade=1-THREE.MathUtils.smoothstep(range,.55,2.15);
        const part=.24*(1-THREE.MathUtils.smoothstep(range,.45,avoidanceRadius))/Math.max(range,softRadius);
        heading.avoidX+=(awayX*part-heading.avoidX)*turnBlend;
        heading.avoidZ+=(awayZ*part-heading.avoidZ)*turnBlend;
        x+=heading.avoidX;z+=heading.avoidZ;
        let pushX = 0, pushZ = 0, alarm = 0;
        for(const ripple of ripples){
          if(ripple.w<=0 || time-ripple.z>2.6)continue;
          const dx=x+spring.x-ripple.x,dz=z+spring.z-ripple.y;
          const distance=Math.hypot(dx,dz);
          if(distance>2.85)continue;
          const since=time-ripple.z-distance*.115;
          const response=ripple.w*THREE.MathUtils.smoothstep(since,0,.23)*
            (1-THREE.MathUtils.smoothstep(since,.62,2.14))*(1-THREE.MathUtils.smoothstep(distance,1.5,2.85));
          const push=response/Math.max(distance,softRadius);
          pushX+=dx*push;pushZ+=dz*push;
          alarm=Math.max(alarm,response);
        }
        if(livingSignal?.active.value){
          for(const pulse of livingSignal.pulses){
            if(pulse.z<0)continue;
            const dx=x+spring.x-pulse.x,dz=z+spring.z-pulse.y;
            const distance=Math.hypot(dx,dz);
            const response=livingCrest(distance,pulse.z,.085)*.57;
            const push=response/Math.max(distance,softRadius);
            pushX+=dx*push;pushZ+=dz*push;
            alarm=Math.max(alarm,response);
          }
        }
        const responseScale=.70/Math.max(1,Math.hypot(pushX,pushZ));
        x+=pushX*responseScale;z+=pushZ*responseScale;
        const edge=Math.max(1,Math.hypot(x/spring.rx,z/spring.rz)/.64);
        x/=edge;z/=edge;
        let bed=spring.level-groundHeight(spring.x+x,spring.z+z);
        const scale=.56+i*.017;
        const clearance=scale*.276+.038;
        if(bed<clearance){
          // The rendered basin has shelves that a radial limit cannot capture.
          const retreat=1-Math.min(.44,3*(clearance-bed));
          x*=retreat;z*=retreat;
          bed=spring.level-groundHeight(spring.x+x,spring.z+z);
        }
        // Leave space for the tallest dorsal ray above and the belly below.
        const surface=scale*.173+.006;
        const dive=.014+.012*Math.sin(phase*2+i)+evade*.024+alarm*.024;
        const depth=Math.max(surface,Math.min(surface+dive,bed-.105*scale-.018));
        const dx=x-heading.x,dz=z-heading.z;
        if(initial)heading.yaw=Math.atan2(-spring.rx*Math.sin(phase),spring.rz*Math.cos(phase));
        else if(dx*dx+dz*dz>1e-7){
          const error=Math.atan2(dx,dz)-heading.yaw;
          // A passing ripple can reverse the target velocity within one frame.
          const steer=Math.atan2(Math.sin(error),Math.cos(error))*turnBlend;
          heading.yaw+=THREE.MathUtils.clamp(steer,-5.2*dt,5.2*dt);
        }
        heading.x=x;heading.z=z;
        pose.position.set(x,-depth,z);
        pose.rotation.set(.022+.022*Math.sin(phase*2)+alarm*.06,heading.yaw,.10*Math.cos(phase+i),'YXZ');
        pose.scale.setScalar(scale);
        pose.updateMatrix();
        school.setMatrixAt(i,pose.matrix);
      }
      school.instanceMatrix.needsUpdate = true;
    }
  }
  update(0);
  return {root:shoals,update};
}
