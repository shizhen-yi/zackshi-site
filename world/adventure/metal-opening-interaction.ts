import * as THREE from 'three';
import type {IntroCue} from './intro-timeline';
import {openingRandom} from './metal-opening-effects';

const STRIKE_TIME=.25;
const STRIKE_TRAVEL=9;
const SWEEP_SPEED=340;
const SPARKS_PER_STRIKE=12;
const SPARK_CAPACITY=96;
const {clamp,damp}=THREE.MathUtils;

function makeStrikeSparks() {
  const geometry=new THREE.BufferGeometry();
  const origin=new THREE.BufferAttribute(new Float32Array(SPARK_CAPACITY*3),3).setUsage(THREE.DynamicDrawUsage);
  const momentum=new THREE.BufferAttribute(new Float32Array(SPARK_CAPACITY*3),3).setUsage(THREE.DynamicDrawUsage);
  const ageData=new THREE.BufferAttribute(new Float32Array(SPARK_CAPACITY*2),2).setUsage(THREE.DynamicDrawUsage);
  ageData.array.fill(-10);
  geometry.setAttribute('position',origin);
  geometry.setAttribute('aMomentum',momentum);
  geometry.setAttribute('aAgeData',ageData);
  const material=new THREE.ShaderMaterial({
    uniforms:{uAge:{value:0},uPixelRatio:{value:1}},
    vertexShader:`
      attribute vec3 aMomentum;
      attribute vec2 aAgeData;
      uniform float uAge,uPixelRatio;
      varying float vLife,vSeed;
      void main(){
        float t=uAge-aAgeData.x;
        vSeed=aAgeData.y;
        vLife=t/(.22+.30*vSeed);
        if(vLife<0.||vLife>=1.){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;}
        vec3 point=position+aMomentum*(1.-exp(-4.*t))*.25;
        point.y-=1.3*t*t;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
        gl_PointSize=(1.3+2.8*pow(vSeed,3.))*(1.-.46*vLife)*uPixelRatio;
      }`,
    fragmentShader:`
      varying float vLife,vSeed;
      void main(){
        float disk=1.-smoothstep(.07,.5,length(gl_PointCoord-.5));
        vec3 white=vec3(3.6,2.7,1.42);
        vec3 c=mix(white,vec3(.91,.12,.014),smoothstep(0.,.92,vLife));
        gl_FragColor=vec4(c,disk*pow(1.-vLife,1.45)*(.52+.48*vSeed));
      }`,
    transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false,
  });
  const points=new THREE.Points(geometry,material);
  points.name='MetalStrikeSparks';
  points.frustumCulled=false;
  points.visible=false;
  points.renderOrder=5;
  const random=openingRandom(0x7831f4e);
  let cursor=0,visibleUntil=-1;
  function strike(point:THREE.Vector3,normal:THREE.Vector3,age:number) {
    for(let n=0;n<SPARKS_PER_STRIKE;n++){
      const speed=.51+random()*.48;
      origin.setXYZ(cursor,point.x+normal.x*.013,point.y+normal.y*.013,point.z+normal.z*.013);
      momentum.setXYZ(cursor,normal.x*speed+(random()-.5)*3.6,
        normal.y*speed+(random()-.29)*3.6,normal.z*speed+(random()-.36)*1.7);
      ageData.setXY(cursor,age,random());
      cursor=(cursor+1)%SPARK_CAPACITY;
    }
    origin.needsUpdate=momentum.needsUpdate=ageData.needsUpdate=true;
    visibleUntil=age+.52;
  }
  return {
    points,strike,
    frame(age:number) {
      points.visible=age<=visibleUntil;
      material.uniforms.uAge.value=age;
    },
    reset(){
      cursor=0;
      visibleUntil=-1;
      points.visible=false;
      ageData.array.fill(-10);
      ageData.needsUpdate=true;
    },
    setPixelRatio(pixelRatio:number){material.uniforms.uPixelRatio.value=pixelRatio;},
    dispose(){points.removeFromParent();geometry.dispose();material.dispose();},
  };
}

export function createMetalInteraction(
  scene:THREE.Scene, camera:THREE.PerspectiveCamera, host:HTMLElement, group:THREE.Group,
  letters:readonly {mesh:THREE.Mesh; height:number}[], reduced:boolean, cue:(event:IntroCue)=>void,
) {
  const meshes=letters.map(letter=>letter.mesh);
  const springs=letters.map(()=>({rotation:0,rotationSpeed:0,sweptAt:-Infinity,pressure:0}));
  const rays=new THREE.Raycaster();
  const intersections:THREE.Intersection[]=[];
  const pointer=new THREE.Vector2();
  const previous=new THREE.Vector2();
  const origin=new THREE.Vector2();
  const strikeNormal=new THREE.Vector3();
  const localStrike=new THREE.Vector3();
  const localGrip=new THREE.Vector3();
  const projectedGrip=new THREE.Vector3();
  const lightTarget=new THREE.Vector3();
  const lightPlane=new THREE.Plane(new THREE.Vector3(0,0,1),-2.02);
  const light=new THREE.PointLight('#f9dfa9',0,3.9,2);
  light.name='MetalPointerLight';
  scene.add(light);
  const sparks=reduced?undefined:makeStrikeSparks();
  if(sparks)scene.add(sparks.points);
  let age=0,pointerSeen=false,previousAt=-Infinity,moveSpeed=0,dirty=false;
  let pressedAt=-Infinity,pressedLetter=-1,pressedTravel=0,lastSweptLetter=-1;

  const distance=(a:THREE.Vector2,b:THREE.Vector2)=>Math.hypot(
    (a.x-b.x)*host.clientWidth*.5,(a.y-b.y)*host.clientHeight*.5);
  function hit(at:THREE.Vector2) {
    group.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    rays.setFromCamera(at,camera);
    intersections.length=0;
    return rays.intersectObjects(meshes,false,intersections)[0];
  }
  function move(at:THREE.Vector2,allowSweep:boolean) {
    const now=performance.now();
    const elapsed=(now-previousAt)/1000;
    if(pointerSeen&&allowSweep&&elapsed>0&&elapsed<=.085){
      moveSpeed=distance(previous,at)/Math.max(elapsed,.008);
      dirty=true;
    } else {
      moveSpeed=0;
      lastSweptLetter=-1;
      dirty=false;
    }
    if(pressedLetter>=0) pressedTravel=Math.max(pressedTravel,distance(at,origin));
    previous.copy(at);
    previousAt=now;
    pointer.copy(at);
    pointerSeen=true;
  }
  function press(at:THREE.Vector2){
    move(at,false);
    const pressed=hit(at);
    pressedLetter=pressed?meshes.indexOf(pressed.object as THREE.Mesh):-1;
    if(pressed)pressed.object.worldToLocal(localGrip.copy(pressed.point));
    pressedAt=performance.now();
    pressedTravel=0;
    origin.copy(at);
  }
  function tap(at:THREE.Vector2){
    const letter=pressedLetter;
    pressedLetter=-1;
    const seconds=(performance.now()-pressedAt)/1000;
    if(letter<0||seconds>STRIKE_TIME||Math.max(pressedTravel,distance(at,origin))>STRIKE_TRAVEL)return false;
    const contact=hit(at);
    if(contact?.object!==meshes[letter])return false;
    const velocity=clamp(1-seconds*.98,.73,1);
    contact.object.worldToLocal(localStrike.copy(contact.point));
    strikeNormal.copy(contact.normal??contact.face?.normal??lightPlane.normal)
      .transformDirection(contact.object.matrixWorld);
    strike(letter,contact.point,strikeNormal,localStrike.x,velocity,at.x);
    return true;
  }
  function strike(letter:number,point:THREE.Vector3,normal:THREE.Vector3,side:number,velocity:number,pan:number){
    const state=springs[letter];
    const direction=side<0?-1:1;
    state.rotationSpeed=clamp(state.rotationSpeed+direction*3.52*velocity,-3.56,3.56);
    sparks?.strike(point,normal,age);
    cue({kind:'metal-note',letter,velocity,pan,sweep:false});
  }
  function update(time:number,dt:number,ready:boolean){
    age=time;
    const follow=ready&&pointerSeen;
    light.intensity=damp(light.intensity,follow?.63:0,22,dt);
    if(follow){
      camera.updateMatrixWorld();
      rays.setFromCamera(pointer,camera);
      if(rays.ray.intersectPlane(lightPlane,lightTarget))light.position.copy(lightTarget);
    }
    if(follow&&dirty){
      const crossing=hit(pointer);
      const letter=crossing?meshes.indexOf(crossing.object as THREE.Mesh):-1;
      if(letter!==lastSweptLetter&&letter>=0&&moveSpeed>=SWEEP_SPEED){
        const velocity=clamp(moveSpeed/2100,.18,.55);
        springs[letter].sweptAt=age;
        cue({kind:'metal-note',letter,velocity,pan:pointer.x,sweep:true});
      }
      lastSweptLetter=letter;
    }
    dirty=false;
    sparks?.frame(time);
  }
  function pose(index:number,dt:number){
    if(reduced)return 0;
    const state=springs[index];
    const decay=Math.exp(-4.65*dt),sine=Math.sin(19*dt),cosine=Math.cos(19*dt);
    const tangent=(state.rotationSpeed+4.65*state.rotation)/19;
    const next=decay*(state.rotation*cosine+tangent*sine);
    state.rotationSpeed=decay*19*(-state.rotation*sine+tangent*cosine)-4.65*next;
    state.rotation=clamp(next,-.1396,.1396);
    meshes[index].rotation.y=state.rotation;
    const held=index===pressedLetter;
    state.pressure=damp(state.pressure,held?1:0,held?26:15,dt);
    const strikeAge=age-state.sweptAt;
    const dip=strikeAge<.24 ? -letters[index].height*.052*Math.sin(Math.PI*strikeAge/.24) : 0;
    return dip-letters[index].height*.029*state.pressure;
  }
  return {
    move,press,tap,update,pose,
    projectGrip(target:THREE.Vector2){
      if(pressedLetter<0)return;
      camera.updateMatrixWorld();
      meshes[pressedLetter].localToWorld(projectedGrip.copy(localGrip)).project(camera);
      target.set(projectedGrip.x,projectedGrip.y);
    },
    previewStrike(letter:number,pan:number){
      const mesh=meshes[letter];
      group.updateMatrixWorld(true);
      mesh.localToWorld(localStrike.set(-letters[letter].height*.12,letters[letter].height*.48,.22*letters[letter].height));
      strikeNormal.set(0,0,1).transformDirection(mesh.matrixWorld);
      strike(letter,localStrike,strikeNormal,-1,.92,pan);
    },
    cancel(){pressedLetter=-1;},
    leave(){dirty=pointerSeen=false;lastSweptLetter=-1;previousAt=-Infinity;},
    reset(){
      dirty=pointerSeen=false;
      pressedLetter=lastSweptLetter=-1;
      previousAt=-Infinity;
      light.intensity=0;
      springs.forEach(state=>{state.rotation=state.rotationSpeed=state.pressure=0;state.sweptAt=-Infinity;});
      sparks?.reset();
    },
    setPixelRatio(ratio:number){sparks?.setPixelRatio(ratio);},
    dispose(){light.removeFromParent();sparks?.dispose();},
  };
}
