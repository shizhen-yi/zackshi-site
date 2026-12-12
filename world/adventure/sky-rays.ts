import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const routes = [
  {x:-1.4,z:-7.2,y:7.25,rx:11.6,rz:10.2,lift:1.63,pace:.218,start:-.62,scale:1.42,color:'#8cbdb2'},
  {x:1.8,z:-11.4,y:9.85,rx:13.2,rz:10.4,lift:1.85,pace:.189,start:2.15,scale:1.19,color:'#c7aa78'},
  {x:-6,z:-36,y:13.4,rx:22,rz:15,lift:2.3,pace:.134,start:1.6,scale:1.61,color:'#659995'},
  {x:5,z:-43,y:16.7,rx:26,rz:16,lift:2.9,pace:.111,start:3.15,scale:1.91,color:'#8cbcaf'},
  {x:12,z:-48,y:20.2,rx:24,rz:18,lift:3.0,pace:.112,start:4.4,scale:1.75,color:'#c4a974'},
  {x:-7,z:-43,y:17.7,rx:20,rz:13,lift:2.6,pace:.137,start:5.1,scale:1.61,color:'#829eb3'},
] as const;
const tau = Math.PI * 2;

function flightGeometry(positions: number[], colors: number[], uv: number[], indices: number[]) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function wings() {
  const positions: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [];
  const rows=26, columns=14, stride=columns+1, tint=new THREE.Color();
  const leading=new THREE.Color('#1d3540'), middle=new THREE.Color('#438d88'), fringe=new THREE.Color('#759f88');
  for(const side of [-1,1]){
    const first=positions.length/3;
    for(let row=0;row<=rows;row++){
      const span=row/rows;
      for(let col=0;col<=columns;col++){
        const chord=col/columns;
        const arc=Math.sin(Math.PI*span);
        const width=1.59*(1-span**1.65)+.019;
        const trailingRuffle=Math.sin(span*19)*arc*chord**6*.061;
        const x=.17+span*2.12-.22*chord**2*arc;
        const z=-.78+.73*span**2+chord*width+trailingRuffle;
        const y=.15*Math.sin(Math.PI*chord)*arc-.155*span**2-.078*chord**2*arc;
        positions.push(side*x,y,z);
        uv.push(chord,span);
        tint.copy(leading).lerp(middle,Math.sin(Math.PI*chord)**.68*(.42+.53*arc))
          .lerp(fringe,.48*THREE.MathUtils.smoothstep(chord,.62,1)*arc);
        tint.toArray(colors,colors.length);
        if(!row||!col)continue;
        const a=first+(row-1)*stride+col-1, b=a+stride;
        if(side>0)indices.push(a,a+1,b,a+1,b+1,b);
        else indices.push(a,b,a+1,a+1,b,b+1);
      }
    }
  }
  return flightGeometry(positions,colors,uv,indices);
}

function body() {
  // A fleshy shoulder narrows into a long tapered tail. The top and underside
  // are painted separately, then joined at the sides and the tail.
  const profile = new THREE.CatmullRomCurve3([
    [.020,.024,-1.25],[.169,.12,-1.10],[.265,.20,-.80],[.323,.232,-.37],
    [.278,.195,.08],[.187,.139,.49],[.081,.072,.84],[.043,.041,1.23],
    [.031,.029,1.62],[.021,.021,2.06],[.006,.007,2.45],
  ].map(([width,depth,z])=>new THREE.Vector3(width,depth,z)));
  const positions: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [];
  const rows=48, ribs=22, stride=ribs+1, tint=new THREE.Color();
  const back=new THREE.Color('#315b68'), belly=new THREE.Color('#91aa98'), cheek=new THREE.Color('#c4a66e');
  for(let row=0;row<=rows;row++){
    const t=row/rows, section=profile.getPoint(t);
    const tail=THREE.MathUtils.smoothstep(section.z,.58,2.45);
    for(let rib=0;rib<=ribs;rib++){
      const turn=rib/ribs, angle=turn*tau;
      const up=Math.sin(angle), edge=Math.cos(angle);
      positions.push(edge*section.x+Math.sin(tail*2.6)*tail*.24,up*section.y-tail*.17,section.z);
      uv.push(t,turn);
      const freckles=(.5+.5*Math.sin(t*95.+angle*9))**7;
      tint.copy(belly).lerp(back,THREE.MathUtils.smoothstep(up,-.25,.40))
        .lerp(cheek,freckles*.46*(1-Math.abs(up))*(1-tail*.8));
      tint.toArray(colors,colors.length);
      if(row&&rib){
        const a=(row-1)*stride+rib-1, b=a+stride;
        indices.push(a,a+1,b,a+1,b+1,b);
      }
    }
  }
  const inner=flightGeometry(positions,colors,uv,indices);
  const details=[inner];
  for(const side of [-1,1]){
    for(const [x,y,z,rx,ry,rz,shade] of [
      [.244,.047,-.908,.044,.038,.074,'#deb889'],
      [.270,.047,-.929,.026,.028,.046,'#17242e'],
      [.289,.057,-.953,.008,.007,.009,'#e6f8df'],
    ] as const){
      const eye=new THREE.SphereGeometry(1,12,8).scale(rx,ry,rz).translate(side*x,y,z);
      const vertices=eye.getAttribute('position').count, fill=new Float32Array(vertices*3);
      tint.set(shade);
      for(let index=0;index<vertices;index++)tint.toArray(fill,index*3);
      eye.setAttribute('color',new THREE.BufferAttribute(fill,3));
      details.push(eye);
    }
  }
  const joined=mergeGeometries(details);
  details.forEach(part=>part.dispose());
  return joined;
}

function membraneMaterial() {
  const material=new THREE.MeshStandardMaterial({
    vertexColors:true,side:THREE.DoubleSide,roughness:.56,envMapIntensity:.49,
  });
  material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>', `#include <common>
      attribute vec3 aRayFlight; varying vec2 vMembrane;
      vec2 wingTurn(vec2 v,float angle){
        float c=cos(angle), s=sin(angle);
        return vec2(c*v.x-s*v.y,s*v.x+c*v.y);
      }
    `)
      .replace('#include <uv_vertex>','#include <uv_vertex>\nvMembrane=uv;')
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
        float span=uv.y, chord=uv.x, side=sign(position.x);
        float stroke=aRayFlight.x-1.74*span;
        float bend=aRayFlight.y*(.16+.79*span)*sin(stroke);
        float angle=side*(bend + aRayFlight.z*side*span);
        float pitch=side*aRayFlight.y*span*.32*cos(stroke+.64);
        objectNormal.xy=wingTurn(objectNormal.xy,angle+side*bend*.68);
        objectNormal.yz=wingTurn(objectNormal.yz,pitch*(.22+.76*chord));
      `).replace('#include <begin_vertex>',`#include <begin_vertex>
        float root=.15*side;
        transformed.xy=wingTurn(transformed.xy-vec2(root,0.),angle)+vec2(root,0.);
        transformed.y+=pitch*side*chord*chord*.41;
        transformed.z+=aRayFlight.y*span*span*.12*cos(stroke);
      `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      varying vec2 vMembrane;
    `).replace('#include <color_fragment>',`#include <color_fragment>
      float chord=vMembrane.x, span=vMembrane.y;
      float capillary=fract(span*15.+.32*sin(chord*4.-span*5.)+.62*chord);
      float vessel=1.-smoothstep(.025,.12,min(capillary,1.-capillary));
      float detail=1.-smoothstep(.03,.24,fwidth(span)*15.);
      float bars=sin(span*24.+2.*sin(chord*4.1));
      float pigment=smoothstep(.27,.95,bars)*smoothstep(.20,.89,chord);
      float edge=1.-smoothstep(.018,.16,min(chord,1.-chord));
      diffuseColor.rgb*=.83+.18*pigment+.22*vessel*detail;
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.61,1.19,.75),edge*.54);
    `).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      float transmitted=gl_FrontFacing?.072:.35;
      totalEmissiveRadiance+=diffuseColor.rgb*(transmitted + vessel*detail*.19 + edge*.11);
    `);
  };
  material.customProgramCacheKey=()=> 'canopy-ray-flexing-membrane';
  return material;
}

/** Each ray shares the two batched meshes. The flight direction, bank and
 * wing motion are driven by its trajectory, with no per-frame allocations. */
export function buildSkyRays(parent: THREE.Group, clock: {value:number}) {
  const wingGeometry=wings();
  const flight=new THREE.InstancedBufferAttribute(new Float32Array(routes.length*3),3);
  flight.setUsage(THREE.DynamicDrawUsage);
  wingGeometry.setAttribute('aRayFlight',flight);
  const membrane=new THREE.InstancedMesh(wingGeometry,membraneMaterial(),routes.length);
  membrane.name='SkyRayWings';
  const skin=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.49,envMapIntensity:.42});
  skin.onBeforeCompile=shader=>{
    shader.uniforms.uRayTime=clock;
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform float uRayTime;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        float tail=smoothstep(.64,2.45,position.z);
        transformed.x+=sin(uRayTime*2.25-position.z*2.3+float(gl_InstanceID)*1.17)*tail*.28;
      `);
  };
  skin.customProgramCacheKey=()=> 'canopy-ray-tapered-tail';
  const rays=new THREE.InstancedMesh(body(),skin,routes.length);
  rays.name='SkyRayBodies';
  const flock=new THREE.Group();
  flock.name='CanopyRayFlock';
  flock.add(membrane,rays);
  for(const mesh of [membrane,rays]){
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // All six paths stay in this volume, including the coast away from the finale.
    mesh.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,14,-28),78);
  }
  for(const [index,route] of routes.entries())membrane.setColorAt(index,new THREE.Color(route.color));
  parent.add(flock);
  const pose=new THREE.Object3D(), look=new THREE.Vector3();
  let clearance=0;
  const thermal=routes.map(()=>0);
  return (time: number, dt: number, exploring: boolean, visitor?:THREE.Vector3) => {
    const previous=clearance;
    clearance=THREE.MathUtils.damp(clearance,exploring?0:1,1.55,dt);
    const drift=dt>0?(clearance-previous)/dt:0;
    for(const [index,route] of routes.entries()){
      const phase=route.start+time*route.pace, sn=Math.sin(phase), cs=Math.cos(phase);
      const nearby=index<2, escape=nearby?27+index*3:0;
      const wave=phase*1.73+index*.71;
      const x=route.x+route.rx*sn+clearance*escape;
      const z=route.z+route.rz*cs-clearance*(nearby?7:0);
      // Rays in the upper flock ride the same updraft as the explorer.
      // Leave an open lane below the saddle and pitch into the actual climb.
      const before=thermal[index];
      const lift=visitor && index>=2 ? THREE.MathUtils.smoothstep(visitor.y,14,31)*
        (1-THREE.MathUtils.smoothstep(Math.hypot(visitor.x-x,visitor.z-z),14,48)) : 0;
      thermal[index]=THREE.MathUtils.damp(before,lift*Math.max(0,(visitor?.y??0)-route.y-6),.86,dt);
      const y=route.y+route.lift*Math.sin(wave)+thermal[index];
      const vx=route.rx*cs*route.pace+drift*escape;
      const vz=-route.rz*sn*route.pace-drift*(nearby?7:0);
      const vy=route.lift*Math.cos(wave)*route.pace*1.73+(dt>0?(thermal[index]-before)/dt:0);
      const lateral=vx*(-route.rz*cs*route.pace**2)-vz*(-route.rx*sn*route.pace**2);
      const bank=THREE.MathUtils.clamp(Math.atan2(lateral,(vx*vx+vz*vz)*1.15),-.62,.62);
      pose.position.set(x,y,z);
      // The nose is on local -Z, while Object3D.lookAt points local +Z.
      look.set(x-vx,y-vy*.82,z-vz);
      pose.lookAt(look);
      pose.rotateZ(bank);
      pose.scale.setScalar(route.scale);
      pose.updateMatrix();
      const poweredStroke=THREE.MathUtils.smoothstep(Math.cos(time*.51+index*2.1),-.36,.52);
      const flap=THREE.MathUtils.lerp(.092,.53,poweredStroke)*(.85+.15*Math.cos(phase));
      flight.setXYZ(index,time*(2.39+index*.08)+index*1.51,flap,bank*.32);
      membrane.setMatrixAt(index,pose.matrix);
      rays.setMatrixAt(index,pose.matrix);
    }
    flight.needsUpdate=true;
    membrane.instanceMatrix.needsUpdate=rays.instanceMatrix.needsUpdate=true;
  };
}
