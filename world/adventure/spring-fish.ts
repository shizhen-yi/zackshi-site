import * as THREE from 'three';
import {CANOPY_SPRINGS} from './terrain';
import {livingCrest,type LivingSignal} from './living-signal';

function fishGeometry() {
  const positions: number[] = [], indices: number[] = [], colors: number[] = [];
  const segments = 18, sides = 12;
  const back = new THREE.Color('#526d57'), flank = new THREE.Color('#aa8058');
  const belly = new THREE.Color('#c5b784'), stripe = new THREE.Color('#5d8070');
  const tint = new THREE.Color();
  for (let i=0;i<=segments;i++) {
    const u = i/segments;
    const body = Math.max(.035,Math.sin(Math.PI*u)**.69*(.69+.48*u));
    for (let j=0;j<=sides;j++) {
      const v = j/sides, angle = v*2*Math.PI;
      const side = Math.cos(angle), upper = Math.sin(angle);
      positions.push(side*body*.112,upper*body*.096,u*.51-.29);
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
  const fin = (vertices: readonly (readonly [number,number,number])[], tone: string) => {
    const i=positions.length/3;
    for(const point of vertices){
      positions.push(...point);
      tint.set(tone).toArray(colors,colors.length);
    }
    indices.push(i,i+1,i+2,i,i+2,i+3);
  };
  fin([[0,0,-.25],[0,.115,-.51],[0,0,-.43],[0,-.10,-.51]],'#ce9561');
  fin([[0,.069,-.20],[0,.103,-.23],[0,.104,-.04],[0,.082,.01]],'#9cb776');
  for(const side of [-1,1]){
    fin([[side*.06,-.02,.05],[side*.19,-.033,-.10],[side*.16,-.045,-.18],[side*.053,-.037,-.11]],'#c99868');
    const offset = positions.length/3;
    // The dark eye is built on the forward flank, not painted on in screen space.
    for(const [y,z] of [[.035,.155],[.055,.128],[.031,.103],[.012,.132]]) {
      positions.push(.063*side,y,z);
      tint.set('#181e20').toArray(colors,colors.length);
    }
    indices.push(offset,offset+1,offset+2,offset,offset+2,offset+3);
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
    side:THREE.DoubleSide,vertexColors:true,roughness:.46,metalness:.04,emissive:'#241b12',emissiveIntensity:.2,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.uSwimTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>','#include <common>\nuniform float uSwimTime; varying vec3 vFishBody;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        float tail = 1.-smoothstep(-.51,.16,position.z);
        float beat = uSwimTime*6.2 + 12.*position.z + float(gl_InstanceID)*.71;
        transformed.x += sin(beat)*tail*tail*.112;
        vFishBody=position;
      `);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying vec3 vFishBody;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        float scaleGrid=sin(vFishBody.z*92.+sin(vFishBody.y*27.)*1.7)*sin(vFishBody.x*86.-vFishBody.z*19.);
        float scaleSheen=smoothstep(.44,.92,scaleGrid)*.055;
        diffuseColor.rgb+=vec3(.08,.07,.035)*scaleSheen;
      `);
  };
  material.customProgramCacheKey = () => 'spring-shoal-tail';
  const shoals = new THREE.Group();
  shoals.name = 'SpringShoals';
  const geometry = fishGeometry();
  const pose = new THREE.Object3D();
  const pale = new THREE.Color('#dfebbd'), red = new THREE.Color('#eb9671');
  const count = 12;
  const schools = CANOPY_SPRINGS.map(spring => {
    const school = new THREE.InstancedMesh(geometry,material,count);
    school.position.set(spring.x,spring.level,spring.z);
    school.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    school.boundingSphere = new THREE.Sphere(new THREE.Vector3(),Math.max(spring.rx,spring.rz));
    for(let i=0;i<count;i++) school.setColorAt(i,i%3?pale:red);
    shoals.add(school);
    return school;
  });
  const headings = CANOPY_SPRINGS.map(()=>Array.from({length:count},()=>({x:0,z:0,yaw:0})));
  let lastTime = 0;
  function update(time: number, player?: THREE.Vector3) {
    const turnBlend = 1-Math.exp(-13*Math.min(.08,Math.max(0,time-lastTime)));
    lastTime = time;
    for(const [index,school] of schools.entries()){
      const spring = CANOPY_SPRINGS[index];
      const distance = player?Math.hypot(player.x-spring.x,player.z-spring.z):Infinity;
      const evade = 1-THREE.MathUtils.smoothstep(distance,1.1,3.2);
      for(let i=0;i<count;i++){
        const phase = time*(.60+index*.052)+i*.34+index*2.2+.07*Math.sin(time*.96+i*1.6);
        const r = .28+.18*i/(count-1)+.043*Math.sin(time*.87+i*1.7);
        let x = Math.cos(phase)*spring.rx*r, z = Math.sin(phase)*spring.rz*r;
        // The shoal subtly parts around an approaching explorer before the
        // stronger depth response below. Keeping this in the same ellipse
        // prevents fish from crossing the rendered bank shelves.
        if (player && distance < 4.8) {
          const awayX=x+spring.x-player.x, awayZ=z+spring.z-player.z;
          const away=Math.hypot(awayX,awayZ);
          if (away>.001) {
            const parting=(1-THREE.MathUtils.smoothstep(distance,1.1,4.8))*.24;
            x+=awayX/away*parting;
            z+=awayZ/away*parting;
          }
        }
        let pushX = 0, pushZ = 0, alarm = 0;
        for(const ripple of ripples){
          if(ripple.w<=0 || time-ripple.z>2.6)continue;
          const dx=x+spring.x-ripple.x,dz=z+spring.z-ripple.y;
          const distance=Math.hypot(dx,dz);
          if(distance>2.85 || distance<.02)continue;
          const since=time-ripple.z-distance*.115;
          const response=ripple.w*THREE.MathUtils.smoothstep(since,0,.23)*
            (1-THREE.MathUtils.smoothstep(since,.62,2.14))*(1-THREE.MathUtils.smoothstep(distance,1.5,2.85));
          pushX+=dx/distance*response;pushZ+=dz/distance*response;
          alarm=Math.max(alarm,response);
        }
        if(livingSignal?.active.value){
          for(const pulse of livingSignal.pulses){
            if(pulse.z<0)continue;
            const dx=x+spring.x-pulse.x,dz=z+spring.z-pulse.y;
            const distance=Math.hypot(dx,dz);
            if(distance<.02)continue;
            const response=livingCrest(distance,pulse.z,.085)*.57;
            pushX+=dx/distance*response;pushZ+=dz/distance*response;
            alarm=Math.max(alarm,response);
          }
        }
        const responseScale=.70/Math.max(1,Math.hypot(pushX,pushZ));
        x+=pushX*responseScale;z+=pushZ*responseScale;
        const edge=Math.max(1,Math.hypot(x/spring.rx,z/spring.rz)/.64);
        x/=edge;z/=edge;
        let bed=spring.level-groundHeight(spring.x+x,spring.z+z);
        if(bed<.171){
          // The rendered basin has shelves that a radial limit cannot capture.
          const retreat=.65+.35*THREE.MathUtils.smoothstep(bed,.056,.171);
          x*=retreat;z*=retreat;
          bed=spring.level-groundHeight(spring.x+x,spring.z+z);
        }
        const depth=Math.max(.071,Math.min(.091+.010*Math.sin(phase*2+i)+evade*.025+alarm*.032,bed-.059));
        const heading=headings[index][i];
        const dx=x-heading.x,dz=z-heading.z;
        if(!turnBlend)heading.yaw=Math.atan2(-spring.rx*Math.sin(phase),spring.rz*Math.cos(phase));
        else if(dx*dx+dz*dz>1e-7){
          const error=Math.atan2(dx,dz)-heading.yaw;
          heading.yaw+=Math.atan2(Math.sin(error),Math.cos(error))*turnBlend;
        }
        heading.x=x;heading.z=z;
        pose.position.set(x,-depth,z);
        pose.rotation.set(.05*Math.sin(phase*2)-alarm*.12,heading.yaw,.10*Math.cos(phase+i));
        pose.scale.setScalar(.61+i*.029);
        pose.updateMatrix();
        school.setMatrixAt(i,pose.matrix);
      }
      school.instanceMatrix.needsUpdate = true;
    }
  }
  update(0);
  return {root:shoals,update};
}
