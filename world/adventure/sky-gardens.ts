import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {shelfTreeGeometry} from './mountain-water';
import {skyGardenDawnStart} from './sky-garden-dawn';
import {createForestVisibility} from './forest-visibility';

type Crag = {
  x: number; y: number; z: number; width: number; depth: number; drop: number; seed: number;
};
const crags: readonly Crag[] = [
  {x:-19,y:55,z:-122,width:16.4,depth:11.2,drop:25.5,seed:1.8},
  {x:22,y:59,z:-127,width:17.8,depth:11.9,drop:29.6,seed:3.1},
  {x:-64,y:61,z:-152,width:13.7,depth:8.8,drop:24.4,seed:3.8},
  {x:74,y:65,z:-167,width:13.8,depth:9.6,drop:21.6,seed:5.1},
  {x:-34,y:75,z:-189,width:7.9,depth:5.7,drop:13.8,seed:6.7},
  {x:47,y:79,z:-197,width:7.2,depth:5.8,drop:16.1,seed:8.2},
  {x:-89,y:51,z:-141,width:9.4,depth:6.7,drop:18.6,seed:9.7},
  {x:38,y:44,z:-97,width:6.9,depth:5.2,drop:13.2,seed:11.4},
  {x:60,y:69,z:-174,width:8.7,depth:6.1,drop:17.4,seed:12.8},
  {x:-45,y:57,z:-109,width:12.4,depth:10.4,drop:33.2,seed:14.7},
  {x:65,y:50,z:-96,width:12.1,depth:8.6,drop:30.6,seed:15.8},
  {x:-78,y:71,z:-194,width:18.2,depth:13.2,drop:32.4,seed:17.3},
  {x:-11,y:94,z:-221,width:12.5,depth:10.8,drop:28.7,seed:18.8},
  {x:34,y:98,z:-249,width:16.8,depth:10.3,drop:35.1,seed:20.3},
  {x:105,y:81,z:-209,width:15.6,depth:10.1,drop:30.6,seed:22.4},
];
export function dawnOnShelf(x: number, z: number) {
  const bridgeStart = crags[0].x, bridgeEnd = crags[1].x;
  const bridgeT = THREE.MathUtils.clamp((x - bridgeStart) / (bridgeEnd - bridgeStart), 0, 1);
  return skyGardenDawnStart(x, z, crags[6].x, bridgeStart, bridgeEnd, crags[14].x,
    saddleDepth(bridgeT), crags[13].z);
}

const shale = new THREE.Color('#425056');
const ironstone = new THREE.Color('#9a8065');
const lichen = new THREE.Color('#55713e');

/** Indexed rock and flow surfaces share the same ring topology. */
class Surface {
  positions: number[]=[];
  colors: number[]=[];
  uv: number[]=[];
  dawn: number[]=[];
  indices: number[]=[];
  push(x:number,y:number,z:number,color:THREE.Color,u:number,v:number,dawn:number) {
    this.positions.push(x,y,z);
    this.colors.push(color.r,color.g,color.b);
    this.uv.push(u,v);
    this.dawn.push(dawn);
  }
  connect(previous:number,current:number,width:number) {
    for(let i=0;i<width-1;i++){
      const a=previous+i, b=current+i;
      this.indices.push(a,a+1,b,a+1,b+1,b);
    }
  }
  geometry() {
    const result=new THREE.BufferGeometry();
    result.setAttribute('position',new THREE.Float32BufferAttribute(this.positions,3));
    result.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3));
    result.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    result.setAttribute('aDawnStart',new THREE.Float32BufferAttribute(this.dawn,1));
    result.setIndex(this.indices);
    result.computeVertexNormals();
    result.computeBoundingSphere();
    return result;
  }
}

function cragOutline(angle: number, seed: number, stratum: number) {
  const a=angle+seed;
  const cleft=.16*Math.sin(a*7-.45*stratum)+.105*Math.cos(a*13+.58*stratum)
    +.045*Math.sin(a*23+stratum*1.7);
  return 1+.19*Math.cos(a*3)+.13*Math.sin(a*5)+cleft;
}
function addCrag(surface: Surface, crag: Crag) {
  const strata=[
    [.022,.220,0,0], [.41,.173,-.018,.03], [.75,.142,-.035,.06], [.98,.088,-.004,.06],
    [1.02,.002,.02,.025], [.86,-.15,.06,-.015], [.93,-.29,.11,-.053],
    [.82,-.44,.06,-.063], [.74,-.59,.19,-.08], [.65,-.72,.28,-.16],
    [.56,-.89,.23,-.19], [.45,-1.03,.25,-.12], [.34,-1.12,.22,-.09],
  ];
  const divisions=crag.z > -180 ? 48 : 32, stride=divisions+1;
  const start=surface.positions.length/3, tint=new THREE.Color();
  for (const [layer,[radius,y,xOffset,zOffset]] of strata.entries()) {
    // The local ledge coordinate follows each crag, including the distant
    // shelves that sit above every vertex of the foreground rock.
    const ledge=1-layer/(strata.length-1);
    for(let i=0;i<=divisions;i++){
      const a=i/divisions*Math.PI*2;
      const outline=cragOutline(a,crag.seed,layer);
      const split=.082*Math.sin(a*6+.24*layer+crag.seed)+.049*Math.cos(a*17-.28*layer);
      const stoneTone=.34+.19*Math.sin(a*4+layer*.89)+.14*Math.sin(a*11-layer*.27);
      tint.copy(shale).lerp(ironstone,stoneTone).lerp(lichen,layer<5?.77-layer*.112:.045);
      tint.multiplyScalar(.89+.13*Math.cos(a*6+layer*.75));
      const x=crag.x+(Math.cos(a)*radius*outline+xOffset)*crag.width;
      const z=crag.z+(Math.sin(a)*radius*outline+zOffset)*crag.depth;
      surface.push(
        x,crag.y+(y+split*radius)*crag.drop,z,tint,0,ledge,dawnOnShelf(x,z),
      );
    }
    if(layer)surface.connect(start+(layer-1)*stride,start+layer*stride,stride);
  }
}

function saddleHeight(t: number) {
  return THREE.MathUtils.lerp(crags[0].y,crags[1].y,t) + 2.1 + Math.sin(Math.PI*t)*5.4;
}
function saddleDepth(t:number) {
  return THREE.MathUtils.lerp(crags[0].z,crags[1].z,t)+3.6*Math.sin(Math.PI*t);
}
function addSaddle(surface: Surface) {
  const stride=29, segments=52, start=surface.positions.length/3, tint=new THREE.Color();
  for(let row=0;row<=segments;row++){
    const t=row/segments, rise=Math.sin(t*Math.PI);
    const x=crags[0].x+(crags[1].x-crags[0].x)*t;
    const y=saddleHeight(t), z=saddleDepth(t);
    for(let col=0;col<stride;col++){
      const theta=col/(stride-1)*Math.PI*2;
      const fringe=1+.13*Math.sin(theta*5+t*11)+.09*Math.sin(theta*13-t*14);
      const shelf=Math.cos(theta);
      const moss=THREE.MathUtils.smoothstep(shelf,-.18,.94);
      tint.copy(shale).lerp(ironstone,.20+.26*(.5+.5*Math.cos(theta*6+t*18))).lerp(lichen,moss*.79);
      const edgeZ=z+Math.sin(theta)*(3.52+1.10*Math.cos(t*9))*fringe;
      surface.push(x,
        y+Math.cos(theta)*(1.72+2.71*(1-rise))*fringe+.23*Math.sin(t*41+theta*4)*rise,
        edgeZ,tint,0,.35+.65*moss,dawnOnShelf(x,edgeZ));
    }
    if(row)surface.connect(start+(row-1)*stride,start+row*stride,stride);
  }
}

function rockMaterial(scan?: THREE.Texture) {
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.94});
  material.onBeforeCompile=shader=>{
    if(scan)shader.uniforms.uSkyStone={value:scan};
    shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
      attribute float aDawnStart;
      varying vec3 vSkyRock; varying vec3 vSkyNormal; varying float vSkyLedge; varying float vDawnStart;
    `).replace('#include <begin_vertex>',`#include <begin_vertex>
      vSkyRock=position; vSkyNormal=normal; vSkyLedge=uv.y; vDawnStart=aDawnStart;
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      varying vec3 vSkyRock; varying vec3 vSkyNormal; varying float vSkyLedge; varying float vDawnStart;
      ${scan?'uniform sampler2D uSkyStone;':''}
    `).replace('#include <color_fragment>',`#include <color_fragment>
      vec3 r=vSkyRock;
      float seam=r.y*2.4+r.x*.32+.77*sin(r.x*.58)+.6*cos(r.z*.78+r.x*.23);
      float layer=smoothstep(.05,.25,abs(sin(seam)));
      float oxide=.5+.5*sin(seam*.42+r.z*.37);
      vec3 pigment=mix(vec3(.64,.80,.87),vec3(1.31,1.05,.75),oxide);
      diffuseColor.rgb*=pigment*(.74+.26*layer);
      ${scan?`
      vec3 weight=pow(abs(normalize(vSkyNormal)),vec3(4.));
      weight/=max(.001,dot(weight,vec3(1.)));
      vec3 scanColor=texture2D(uSkyStone,r.yz*.23).rgb*weight.x
                   +texture2D(uSkyStone,r.xz*.23).rgb*weight.y
                   +texture2D(uSkyStone,r.xy*.23).rgb*weight.z;
      diffuseColor.rgb*=mix(vec3(.67),scanColor*1.86,.62);`:''}
    `);
  };
  material.customProgramCacheKey=()=>scan?'sky-crag-lichen-scan-ledge':'sky-crag-lichen-ledge';
  material.userData.rainforestArrival='sky-rock';
  return material;
}

function makeGrove() {
  const planting=new THREE.InstancedMesh(shelfTreeGeometry(),new THREE.MeshStandardMaterial({
    vertexColors:true,side:THREE.DoubleSide,roughness:.88,emissive:'#173421',emissiveIntensity:.09,
  }),crags.length*15+12);
  planting.name='SkyGardenCanopy';
  const pose=new THREE.Object3D(), tint=new THREE.Color();
  const moss=new THREE.Color('#586e2d'), forest=new THREE.Color('#193f32');
  let index=0;
  function plant(x:number,y:number,z:number,size:number,phase:number){
    pose.position.set(x,y,z);
    pose.rotation.set(.13*Math.sin(phase),phase,.14*Math.cos(phase));
    pose.scale.set(size,size*(.8+.20*Math.sin(phase*3)),size*.93);
    pose.updateMatrix();
    planting.setMatrixAt(index,pose.matrix);
    planting.setColorAt(index++,tint.copy(forest).lerp(moss,.14+.62*(.5+.5*Math.cos(phase*4))));
  }
  for(const [n,crag] of crags.entries())for(let i=0;i<15;i++){
    const a=i*2.39996+crag.seed;
    // A few tall crowns establish a broken skyline. Smaller edge trees fill
    // the rim without turning every island into one uniformly scaled blob.
    const radial=Math.sqrt((i+.7)/15), radius=radial*(i%4===0?.92:.76);
    const hero=i<3;
    const size=hero
      ? Math.min(crag.width*.54, (n<2?6.2:4.7) + 1.32*Math.sin(i*9+crag.seed))
      : (n<2?1.67:1.28)+.54*Math.sin(i*9+crag.seed);
    const crownLift=hero ? .71+.26*Math.sin(a*2.1) : .10+.08*Math.sin(a*3.7);
    plant(crag.x+Math.cos(a)*crag.width*radius,
      crag.y+crag.drop*(.195-.11*radius)+crownLift,
      crag.z+Math.sin(a)*crag.depth*radius,size,a);
  }
  for(let i=0;i<12;i++){
    const t=(i+.5)/12;
    plant(crags[0].x+(crags[1].x-crags[0].x)*t,saddleHeight(t)+1.66+.22*Math.sin(i*2.7),
      saddleDepth(t)+1.12*Math.sin(i*1.7),1.16+.72*Math.sin(i*7),i*2.39);
  }
  planting.instanceMatrix.needsUpdate=true;
  return planting;
}

function buildHangingGardenGeometry() {
  const sections:THREE.BufferGeometry[]=[];
  for(const crag of crags)for(let i=0;i<9;i++){
    const a=.18+i*2.39996+crag.seed;
    const x=crag.x+Math.cos(a)*crag.width*.79;
    const y=crag.y+crag.drop*.13;
    const z=crag.z+Math.sin(a)*crag.depth*.82;
    const length=crag.drop*(.37+.38*(.5+.5*Math.sin(a*7)));
    const radius=.082+length*.012;
    const points=[
      new THREE.Vector3(x,y,z),
      new THREE.Vector3(x+.26*Math.cos(a),y-length*.24,z+.24*Math.sin(a)),
      new THREE.Vector3(x+.71*Math.sin(a*3)+.22*Math.cos(a*5),y-length*.67,z+.23+.18*Math.sin(a*4)),
      new THREE.Vector3(x+1.24*Math.sin(a*3.9)+.34*Math.cos(a*2.1),y-length,z+.96*Math.sin(a)),
    ];
    sections.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),10,radius,4,false));
  }
  const joined=mergeGeometries(sections);
  sections.forEach(section=>section.dispose());
  return joined;
}

function fallingWaterGeometry() {
  const surface=new Surface(), color=new THREE.Color();
  for(const [i,crag] of crags.entries())for(const side of [-1,1]){
    if(i>1 && side<0)continue;
    const x=crag.x+side*crag.width*.42, z=crag.z+crag.depth*.82;
    const origin=crag.y+crag.drop*.097, fall=crag.drop*(side>0?1.84:1.43);
    for(const direction of [0,Math.PI*.43]){
      const width=crag.width*(side>0?(i===1?.29:.19):.085);
      const stride=6, start=surface.positions.length/3;
      // Every point down a water strand inherits the timing at its lip.
      const lipLight=Array.from({length:stride},(_,col)=>{
        const lip=(col/(stride-1)-.5)*width*.65;
        return dawnOnShelf(x+Math.cos(direction)*lip,z+Math.sin(direction)*lip);
      });
      for(let row=0;row<=28;row++){
        const t=row/28;
        const bend=t*(1.75*t-.28)*side+.27*t*Math.sin(9*t+crag.seed);
        const spread=width*(.65+.29*Math.sin(Math.PI*t)+.84*t*t);
        for(let col=0;col<stride;col++){
          const u=col/(stride-1), ribbon=(u-.5)*spread;
          color.setRGB(.39+.54*(1-t),.69+.27*(1-t),.69+.26*(1-t));
          const across=Math.cos(direction)*ribbon;
          surface.push(x+bend+across,origin-fall*t,
            z+Math.min(t*13,2.2)+t*.98+Math.sin(direction)*ribbon,color,u,1-t,lipLight[col]);
        }
        if(row)surface.connect(start+(row-1)*stride,start+row*stride,stride);
      }
    }
  }
  return surface.geometry();
}

function fallingWater(geometry: THREE.BufferGeometry, clock: {value:number}) {
  const material=new THREE.MeshBasicMaterial({
    vertexColors:true,transparent:true,depthWrite:false,side:THREE.DoubleSide,
  });
  material.onBeforeCompile=shader=>{
    shader.uniforms.uSkyFallTime=clock;
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute float aDawnStart; varying vec2 vSkyFall; varying float vDawnStart;')
      .replace('#include <uv_vertex>','#include <uv_vertex>\nvSkyFall=uv; vDawnStart=aDawnStart;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform float uSkyFallTime; varying vec2 vSkyFall; varying float vDawnStart;')
      .replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
        float t=1.-vSkyFall.y, x=vSkyFall.x;
        float feathers=1.-smoothstep(.19,.49,abs(x-.5+.062*sin(t*14.)));
        float tail=1.-smoothstep(.76,1.,t);
        float rivulets=.5+.5*sin(x*43.+sin(t*8.)+.8*sin(x*18.));
        float flow=t*54.-uSkyFallTime*8.+sin(x*20.);
        float ribbons=.57+.21*rivulets+.16*sin(flow)+.06*sin(flow*1.98);
        float whitewater=smoothstep(.47,.83,ribbons)*feathers*tail;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.87,1.16,1.10),whitewater*.65);
        diffuseColor.a*=feathers*tail*ribbons;
      `);
  };
  material.customProgramCacheKey=()=> 'sky-garden-showered-streams';
  material.userData.rainforestArrival='sky-water';
  const result=new THREE.Mesh(geometry,material);
  result.name='SkyGardenWaterfalls';
  return result;
}

/** The same rock, saddle and waterfall triangles are sampled during the opening. */
export function buildSkyGardenSurfaces() {
  const surface=new Surface();
  crags.forEach(crag=>addCrag(surface,crag));
  addSaddle(surface);
  return {cliffs:surface.geometry(), water:fallingWaterGeometry()};
}

export type PreparedSkyGardens<Geometry = THREE.BufferGeometry> = {
  cliffs: Geometry;
  water: Geometry;
  roots: Geometry;
};

export function prepareSkyGardens(): PreparedSkyGardens {
  return {...buildSkyGardenSurfaces(), roots:buildHangingGardenGeometry()};
}

/** Suspended geology sits outside the playable basin and shares the scene light. */
export function buildSkyGardens(clock:{value:number},scan?:THREE.Texture,prepared = prepareSkyGardens()) {
  const root=new THREE.Group(); root.name='SkyGardens';
  const {cliffs,water,roots}=prepared;
  const rock=new THREE.Mesh(cliffs,rockMaterial(scan));
  rock.name='SuspendedCliffs';
  const hangingRoots=new THREE.Mesh(roots,new THREE.MeshStandardMaterial({color:'#354b28',roughness:.96}));
  hangingRoots.name='HangingGardenRoots';
  const planting=makeGrove();
  root.add(rock,planting,hangingRoots,fallingWater(water,clock));
  return Object.assign(root,{prepareView:createForestVisibility(planting)});
}
