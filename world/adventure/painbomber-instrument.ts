import * as THREE from 'three';
import {batchParts, cutSlab, inlay, stoneSector, type InstrumentKit, type InstrumentMotion} from './landmark-instruments';

const TAU = Math.PI * 2;

/** An oblique fault continues across all seven faces. The cut faces and the
 * thin exposed mineral bed use the signal material, the mantle stays jade. */
function fracturedCore(parent: THREE.Group, signal: THREE.Material) {
  const mineral = new THREE.MeshStandardMaterial({color: '#176354', emissive: '#062d27',
    emissiveIntensity: .45, roughness: .17, metalness: .33, flatShading: true, vertexColors: true});
  // Fine, oblique growth bands continue across the facets in crystal space.
  // Their density changes near each fault instead of following the light.
  mineral.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vMineral, vEye;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvMineral=position; vEye=-(modelViewMatrix*vec4(position,1.)).xyz*mat3(modelViewMatrix);');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vMineral, vEye;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        float strata=vMineral.y*.78-vMineral.x*.50+.12*vMineral.z;
        float bands=.5+.5*sin(strata*31.+.7*sin(strata*17.));
        float inclusion=smoothstep(.90,.995,bands)*(.4+.6*sin(vMineral.y*1.8)*sin(vMineral.y*1.8));
        diffuseColor.rgb*=mix(vec3(.60,.77,.82),vec3(1.09,1.09,.97),smoothstep(-1.7,1.0,strata));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.05,.25,.19),inclusion*.42);`)
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        // Light leaks out of the fractured core: strongest where a facet turns
        // away from the eye and around the fault cut, so the crystal reads as
        // translucent jade lit from within rather than a painted solid.
        float graze=pow(1.-abs(dot(normalize(normal),normalize(vViewPosition))),2.2);
        // Refract towards a second faceted heart in object space.
        vec3 n=normalize(cross(dFdx(vMineral),dFdy(vMineral)));
        vec3 ray=refract(-normalize(vEye),n,.66);
        vec3 heart=vMineral+ray*max(0.,dot(-vMineral,ray));
        float cut=abs(heart.x)+.43*abs(heart.y)+abs(heart.z);
        float vein=abs(fract((cut+.33*heart.y)*1.84)-.5);
        float fire=exp(-cut*3.8)+.18*(1.-smoothstep(.01,.046,vein));
        float fault=exp(-abs(vMineral.y-vMineral.x*.62-vMineral.z*.12-.24)*4.);
        totalEmissiveRadiance+=vec3(.03,.84,.52)*(fire+.46*fault)+vec3(.51,1.,.94)*graze;`);
  };
  mineral.customProgramCacheKey=()=> 'fractured-jade-heart-v2';
  const shell: number[] = [], colors: number[] = [], light: number[] = [];
  const facets = [.62,.94,.74,1,.69,.88,.74];
  const section = (height: number, radius: number, tilt: number, dx=0) =>
    facets.map((_,i)=>{
      const a=i*TAU/7+.24;
      const x=Math.cos(a)*radius, z=Math.sin(a)*radius*.85;
      return new THREE.Vector3(x+dx,height+tilt*x+.12*z+.06*Math.sin(3*a)*radius,z);
    });
  function band(a: THREE.Vector3[], b: THREE.Vector3[], glow=false) {
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length;
      for(const p of [a[i],b[i],b[j],a[i],b[j],a[j]]){
        (glow?light:shell).push(p.x,p.y,p.z);
        if(!glow)colors.push(facets[i],facets[i],facets[i]);
      }
    }
  }
  const girdle=section(-.84,1.12,.23), cut=section(.12,1.08,.62);
  band(section(-2.55,.025,0,-.20),girdle);
  band(girdle,cut);
  band(cut,section(.16,.96,.62),true);
  band(section(.16,.96,.62),section(.31,.97,.62,.04),true);
  const shoulder=section(.37,1.09,.62,.06), crown=section(1.40,.89,-.17,.09);
  band(section(.31,.97,.62,.04),shoulder,true);
  band(shoulder,crown);
  band(crown,section(2.70,.018,0,.32));
  // A smaller twinned prism emerges obliquely from the lower crystal. Its
  // chipped shoulder exposes another cut at a different angle.
  const twin=(h:number,r:number,tilt=0)=>section(h,r,tilt).map(p=>{
    const height=p.y;
    return p.applyAxisAngle(new THREE.Vector3(0,0,1),-.38)
      .add(new THREE.Vector3(.84,-.55,.32+.04*height));
  });
  band(twin(-1.02,.06),twin(-.44,.42));
  band(twin(-.44,.42),twin(.79,.36,-.28));
  band(twin(.79,.36,-.28),twin(.84,.33,-.28),true);
  band(twin(.84,.33,-.28),twin(1.55,.009));
  const shellGeo=new THREE.BufferGeometry();
  shellGeo.setAttribute('position',new THREE.Float32BufferAttribute(shell,3));
  shellGeo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  const seamGeo=new THREE.BufferGeometry();
  seamGeo.setAttribute('position',new THREE.Float32BufferAttribute(light,3));
  batchParts(parent,mineral,[shellGeo],'PainbomberJadeFacets');
  batchParts(parent,signal,[seamGeo],'PainbomberExposedFault');
}

export function buildPainbomber(parent: THREE.Group, kit: InstrumentKit): InstrumentMotion {
  const foot: THREE.BufferGeometry[] = [], claws: THREE.BufferGeometry[]=[], bearings: THREE.BufferGeometry[]=[];
  const channels:THREE.BufferGeometry[]=[];
  for(let i=0;i<12;i++){
    const a=i*TAU/12;
    foot.push(stoneSector(2.42,5.36,a+.009,a+TAU/12-.009,.48,.09));
    if(i%4!==1){
      bearings.push(inlay(4.72,4.91,a+.033,a+TAU/12-.033,.486));
      channels.push(inlay(4.785,4.84,a+.073,a+TAU/12-.073,.493));
    }
  }
  foot.push(new THREE.CylinderGeometry(2.65,3.24,.65,12).translate(0,.33,0));
  batchParts(parent,kit.dark,foot,'PainbomberFooting');
  for(let i=0;i<3;i++){
    const a=i*TAU/3+.31;
    // Deep haunch, recessed throat and a split upper jaw cast a forked shadow.
    const profile = [[1.45,.48],[4.75,.36],[4.54,.90],[3.92,1.16],[3.53,2.26],
      [3.54,3.46],[3.30,3.84],[3.04,3.66],[2.96,2.72],[2.49,2.05],[1.76,1.62]] as const;
    claws.push(cutSlab(profile,.73,.12).rotateY(-a));
    bearings.push(new THREE.CylinderGeometry(.34,.34,1.05,12).rotateX(Math.PI/2).translate(3.27,3.44,0).rotateY(-a));
    for(const side of [-1,1]){
      bearings.push(new THREE.TorusGeometry(.245,.044,6,16).translate(3.27,3.44,side*.535).rotateY(-a));
      channels.push(new THREE.CylinderGeometry(.105,.105,.024,6).rotateX(Math.PI/2).translate(3.27,3.44,side*.542).rotateY(-a));
    }
  }
  batchParts(parent,kit.stone,claws,'PainbomberStoneJaws');
  batchParts(parent,kit.bronze,bearings,'PainbomberAxlePins');

  batchParts(parent,kit.teal,channels,'PainbomberBearingChannels');

  const rings: {part: THREE.Group; speed: number}[]=[];
  function gimbal(name:string,r:number,tilt:number,azimuth:number,count:number,speed:number){
    const mount=new THREE.Group(), rotor=new THREE.Group();
    mount.position.y=6.02; mount.rotation.order='YXZ'; mount.rotation.set(tilt,azimuth,0,'YXZ');
    rotor.name=name; rotor.userData.dynamicShadow=true; mount.add(rotor); parent.add(mount);
    const blocks:THREE.BufferGeometry[]=[], traces:THREE.BufferGeometry[]=[], pins:THREE.BufferGeometry[]=[];
    for(let i=0;i<count;i++){
      const a=TAU*i/count, b=TAU*(i+1)/count, lock=i%4===0;
      const width=lock?.31:.245, h=lock?.46:.36;
      blocks.push(stoneSector(r-width,r+width,a+.011,b-.011,h,.065).translate(0,-h/2,0));
      // Shallow turquoise channels on both cheeks, interrupted at each radial joint.
      for(const side of [-1,1]){
        const y=side*(h/2+.006);
        pins.push(inlay(r-width+.078,r-width+.11,a+.033,b-.033,y),
          inlay(r+width-.11,r+width-.078,a+.033,b-.033,y));
        const joint=lock?.086:.032;
        traces.push(inlay(r-.032,r+.032,a+joint,b-joint,y));
        if(lock) for (const angle of [a+.060,b-.060])
          pins.push(inlay(r-.198,r+.198,angle-.014,angle+.014,y+side*.006));
      }
    }
    batchParts(rotor,kit.stone,blocks,name+'Voussoirs');
    batchParts(rotor,kit.teal,traces,name+'Channels');
    batchParts(rotor,kit.bronze,pins,name+'Keys');
    rings.push({part:rotor,speed});
  }
  gimbal('PainbomberOuterRing',3.92,1.37,.26,20,.095);
  gimbal('PainbomberMiddleRing',3.13,.91,-1.10,16,-.14);
  gimbal('PainbomberInnerRing',2.34,.51,.76,12,.20);
  const crystal=new THREE.Group(); crystal.name='PainbomberFracturedCrystal';
  crystal.userData.dynamicShadow=true; parent.add(crystal);
  const fissure=kit.teal.clone(); fissure.color.set('#287a67'); fissure.emissive.set('#63f2ca');
  fracturedCore(crystal,fissure);
  return (time,dt,approach,signal)=>{
    const wake=1+.57*approach+.20*signal;
    for(const ring of rings) ring.part.rotation.y+=dt*ring.speed*wake;
    crystal.position.y=6.03+Math.sin(time*.78)*.09;
    crystal.rotation.y+=dt*.09*wake;
    fissure.emissiveIntensity=.65+.24*Math.sin(time*1.13)+.50*approach+.24*signal;
  };
}
