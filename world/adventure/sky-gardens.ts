import * as THREE from 'three';
import {skyGardenDawnStart} from './sky-garden-dawn';

type Crag = {
  flowering?: boolean;
  x: number; y: number; z: number; width: number; depth: number; drop: number; seed: number; spring?: 1 | 2 | 4;
};
export const crags: readonly Crag[] = [
  {x:-19,y:55,z:-122,width:16.4,depth:11.2,drop:25.5,seed:1.8,spring:2},
  {x:22,y:59,z:-127,width:17.8,depth:11.9,drop:29.6,seed:3.1,spring:4},
  {x:-64,y:61,z:-152,width:13.7,depth:8.8,drop:24.4,seed:3.8,spring:1},
  {x:74,y:65,z:-167,width:13.8,depth:9.6,drop:21.6,seed:5.1,spring:1},
  {x:-34,y:75,z:-189,width:7.9,depth:5.7,drop:13.8,seed:6.7},
  {x:47,y:79,z:-197,width:7.2,depth:5.8,drop:16.1,seed:8.2,spring:1},
  {x:-89,y:51,z:-141,width:9.4,depth:6.7,drop:18.6,seed:9.7,spring:2},
  {x:38,y:44,z:-97,width:6.9,depth:5.2,drop:13.2,seed:11.4},
  {x:60,y:69,z:-174,width:8.7,depth:6.1,drop:17.4,seed:12.8},
  {x:-45,y:57,z:-109,width:12.4,depth:10.4,drop:33.2,seed:14.7,spring:1},
  {x:65,y:50,z:-96,width:12.1,depth:8.6,drop:30.6,seed:15.8},
  {x:-78,y:71,z:-194,width:18.2,depth:13.2,drop:32.4,seed:17.3,spring:1},
  {x:-11,y:94,z:-221,width:12.5,depth:10.8,drop:28.7,seed:18.8,spring:1},
  {x:34,y:98,z:-249,width:16.8,depth:10.3,drop:35.1,seed:20.3,flowering:true},
  {x:105,y:81,z:-209,width:15.6,depth:10.1,drop:30.6,seed:22.4,spring:1},
];
export function dawnOnShelf(x: number, z: number) {
  const bridgeStart = crags[0].x, bridgeEnd = crags[1].x;
  const bridgeT = THREE.MathUtils.clamp((x - bridgeStart) / (bridgeEnd - bridgeStart), 0, 1);
  return skyGardenDawnStart(x, z, crags[6].x, bridgeStart, bridgeEnd, crags[14].x,
    saddleDepth(bridgeT), crags[13].z);
}

const shale = new THREE.Color('#42505b');
const ironstone = new THREE.Color('#9a8065');
const lichen = new THREE.Color('#658b3d');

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

const strata=[
  [.025,.22], [.49,.185], [.84,.145], [1,.096], [1.015,.038],
  [.84,-.04], [.80,-.23], [.89,-.255], [.83,-.36], [.67,-.42],
  [.69,-.57], [.55,-.60], [.53,-.75], [.36,-.81], [.26,-.89], [.001,-.92],
];

const rimLayer=3;
const saddleSegments=52, saddleStride=29;
function ringDivisions(crag: Crag) {
  return crag.z > -180 ? 48 : 32;
}

// A broken cap, a recessed band of shale and a tapered keel. The central
// shelves lean away from each other so there is sky below the stone arch.
function addCrag(surface: Surface, water: Surface, crag: Crag, index: number, roots?: Surface) {
  const divisions=ringDivisions(crag), stride=divisions+1;
  const start=surface.positions.length/3, tint=new THREE.Color();
  const lean=index===0 ? -.42 : index===1 ? .38 : .40*Math.sin(crag.seed*2.3);
  // Vary the undercut and tilt independently of the waterfall rim.
  const shelf=Math.sin(crag.seed*3.7), rake=.24*Math.cos(crag.seed*2.1);
  for (const [layer,[radius,y]] of strata.entries()) {
    const ledge=1-layer/(strata.length-1);
    const depth=Math.max(0,-y);
    for(let i=0;i<=divisions;i++){
      const angle=i/divisions*Math.PI*2, a=angle+crag.seed;
      const rib=.14*Math.cos(a*3)+.10*Math.sin(a*5)+.09*Math.sin(a*9+depth*2);
      const fracture=.086*Math.cos(a*13+depth*2.7)+.05*Math.sin(a*23+layer*.83);
      const lip=layer>=2 && layer<=5 && Math.abs(i-divisions*.25)<=divisions*.125;
      const spur=.5+.32*Math.cos(3*a+.5)+.18*Math.sin(7*a);
      const buttress=depth*(.20*shelf+.58*(spur-.5));
      const outline=lip ? radius*(.99+.16*rib-.075*Math.max(0,layer-rimLayer)) : radius*(1+rib+fracture+buttress);
      const split=.062*Math.sin(a*4+depth)+.031*Math.cos(a*11-.38*layer);
      const stoneTone=.24+.16*Math.sin(a*4+depth*4)+.18*Math.sin(a*11-depth*2.7);
      tint.copy(shale).lerp(ironstone,stoneTone).lerp(lichen,layer<5 ? .84-layer*.12 : .035);
      tint.multiplyScalar((layer===5||layer===9||layer===11 ? .62 : 1.08)+rib+fracture);
      const x=crag.x+(Math.cos(angle)*outline+lean*depth)*crag.width;
      const z=crag.z+(Math.sin(angle)*outline-.14*depth)*crag.depth;
      const fault=depth*(.17*shelf+.55*radius*(spur-.5)+rake*Math.cos(angle)*radius);
      const height=crag.y+(y+split*radius*(lip ? .15 : 1)-fault)*crag.drop;
      surface.push(x,height,z,tint,0,ledge,dawnOnShelf(x,z));
    }
    if(layer)surface.connect(start+(layer-1)*stride,start+layer*stride,stride);
  }
  // Keep the cliff face clear below each spring.
  const rim=start+rimLayer*stride+divisions/4, outlet=index<2 ? 3 : 2;
  if(roots){
    if(crag.flowering)addFlowerTree(roots,crag);
    for(let offset=-divisions/4;offset<=divisions/4;offset++){
      if((crag.spring && Math.abs(offset+outlet)<=crag.spring/2) ||
         (index<2 && Math.abs(offset-3)<=1))continue;
      const phase=crag.seed+offset*2.39;
      if(Math.cos(phase)<.12)continue;
      const length=crag.drop*(.14+.61*Math.pow(.5+.5*Math.sin(phase*5.4),2));
      addRoot(roots,surface,rim+offset,length,phase);
    }
  }
  if(crag.spring)addCascade(water,surface,rim-outlet,crag.spring,crag,1);
  if(index<2)addCascade(water,surface,rim+3,1,crag,-1);
}

function saddleHeight(t: number) {
  return THREE.MathUtils.lerp(crags[0].y,crags[1].y,t) + 1.8 + Math.sin(Math.PI*t)*6.7;
}
function saddleDepth(t:number) {
  return THREE.MathUtils.lerp(crags[0].z,crags[1].z,t)+3.6*Math.sin(Math.PI*t);
}
function addSaddle(surface: Surface, roots?: Surface) {
  const stride=saddleStride, segments=saddleSegments, start=surface.positions.length/3, tint=new THREE.Color();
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
        y+Math.cos(theta)*(2.28+5.45*(1-rise))*fringe+(.30*Math.sin(t*41+theta*4)+.24*Math.sin(t*83))*rise,
        edgeZ,tint,0,.35+.65*moss,dawnOnShelf(x,edgeZ));
    }
    if(row)surface.connect(start+(row-1)*stride,start+row*stride,stride);
    if(roots && row>10 && row<43 && Math.sin(row*1.75)>.12){
      addRoot(roots,surface,start+row*stride+7,2.9+8.3*Math.pow(Math.sin(row*1.23),4),row);
    }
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
    `).replace('#include <fog_vertex>',`#include <fog_vertex>
      #ifdef USE_FOG
        float above=smoothstep(36.,82.,cameraPosition.y);
        vFogDepth*=1.+above*smoothstep(37.,150.,vFogDepth)*(1.-smoothstep(.06,.94,vSkyLedge));
      #endif
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      varying vec3 vSkyRock; varying vec3 vSkyNormal; varying float vSkyLedge; varying float vDawnStart;
      ${scan?'uniform sampler2D uSkyStone;':''}
    `).replace('#include <color_fragment>',`#include <color_fragment>
      vec3 r=vSkyRock;
      vec3 face=normalize(vSkyNormal);
      float fold=sin(.24*r.x+.18*r.y)*.64+sin(.52*r.z-.19*r.x)*.36;
      float grain=.16;
      ${scan?`
      vec3 weight=pow(abs(face),vec3(4.));
      weight/=max(.001,dot(weight,vec3(1.)));
      vec3 p=r*vec3(.067,.106,.067);
      vec3 stone=texture2D(uSkyStone,p.yz).rgb*weight.x
                +texture2D(uSkyStone,p.xz).rgb*weight.y
                +texture2D(uSkyStone,p.xy).rgb*weight.z;
      grain=dot(stone,vec3(.25,.6,.15));
      diffuseColor.rgb*=.13+stone*5.4;`:''}
      // Broken bedding runs through the scan. Let the green creep down
      // into damp joints, but keep the undersides cool and mineral.
      float seam=r.y*.81+.22*r.x+1.29*fold+grain*8.4;
      float layer=mix(smoothstep(.04,.57,abs(sin(seam))),.8,smoothstep(.2,1.,fwidth(seam)));
      float oxide=smoothstep(-.5,.76,fold+.42*cos(r.z*.32+r.y*.61));
      vec3 pigment=mix(vec3(.57,.84,1.03),vec3(1.56,1.15,.76),oxide);
      diffuseColor.rgb*=pigment*mix(.79,1.,layer);
      float moss=smoothstep(.62,.92,vSkyLedge+.12*face.y+.18*fold+grain*.54);
      vec3 patina=mix(vec3(.012,.045,.039),vec3(.111,.217,.049),smoothstep(.19,.66,grain+.24*face.y+.21*fold));
      diffuseColor.rgb=mix(diffuseColor.rgb,patina*(.24+grain*4.4),moss*.89);
    `).replace('#include <normal_fragment_begin>',`#include <normal_fragment_begin>
      // Recover fine relief from the same three samples at the screen's resolution.
      vec3 dx=-dFdx(vViewPosition), dy=-dFdy(vViewPosition);
      vec3 cut=cross(dx,dy);
      vec3 slope=cross(dFdx(grain)*dy-dFdy(grain)*dx,normal);
      normal=normalize(mix(normal,normalize(cut),.34)-.36*slope/max(.001,length(cut)));
    `);
  };
  material.customProgramCacheKey=()=>scan?'sky-crag-scan-v3':'sky-crag-v3';
  material.userData.rainforestArrival='sky-rock';
  return material;
}

// Share the foothill forest's geometry, materials and screen-space detail.
const crowns=3, understory=19, bridgePalms=12;
export const skyPlantCount={trees:crags.length*crowns,palms:crags.length*understory+bridgePalms};
export function plantSkyGrove(cliffs:THREE.BufferGeometry, trees:THREE.InstancedMesh, palms:THREE.InstancedMesh) {
  const pose=new THREE.Object3D(), tint=new THREE.Color();
  const sun=new THREE.Color('#faba76'), shade=new THREE.Color('#589793');
  const moss=new THREE.Color('#7e993f'), forest=new THREE.Color('#1a533d');
  function plant(base:THREE.Vector3,size:number,phase:number,tree=false){
    const target=tree ? trees : palms;
    pose.position.copy(base);
    pose.rotation.set(.13*Math.sin(phase),phase,.14*Math.cos(phase));
    pose.scale.set(size,size*(.89+.20*Math.sin(phase*3)),size*.93);
    pose.updateMatrix();
    target.setMatrixAt(target.count,pose.matrix);
    const warm=.5+.5*Math.cos(phase*4);
    target.setColorAt(target.count++,tint.copy(tree?shade:forest).lerp(tree?sun:moss,warm));
  }
  // Root each tree on a radial edge of the actual canopy surface. The
  // prepared mesh is also available when loading from the offline snapshot.
  const rock=cliffs.getAttribute('position');
  const base=new THREE.Vector3(), outer=new THREE.Vector3();
  let start=0;
  for(const [n,crag] of crags.entries()){
    const divisions=ringDivisions(crag), stride=divisions+1;
    for(let i=0;i<crowns+understory;i++){
      // Turn the eastern crown away from the edge of the landing terrace.
      const a=i*2.39996+crag.seed+(n===1&&i===0 ? .92 : 0), hero=i<crowns;
      const column=Math.round((a/(Math.PI*2)%1)*divisions);
      const fringe=i>=crowns+6;
      const at=start+(hero ? 0 : fringe ? 2*stride : stride)+column;
      base.fromBufferAttribute(rock,at).lerp(outer.fromBufferAttribute(rock,at+stride),
        hero ? .70+.24*Math.sin(a) : .48+.42*Math.cos(a*3.7));
      const size=hero
        ? Math.min(crag.width*.58,5.6+1.84*Math.sin(i*7.9+crag.seed))
        : Math.min(crag.width*.28,(fringe ? 2.24 : 3.27)+1.10*Math.sin(a*3.7));
      plant(base,crag.flowering&&hero?size*.48:size,a,hero);
    }
    start+=stride*strata.length;
  }
  for(let i=0;i<bridgePalms;i++){
    const row=Math.round((i+.5)/bridgePalms*saddleSegments);
    base.fromBufferAttribute(rock,start+row*saddleStride+(i%2 ? 1 : saddleStride-2));
    plant(base,1.16+.72*Math.sin(i*7),i*2.39);
  }
}

// Triangular strands anchored to the outer seam. Thicker moss at the
// overhang tapers to fine twisted roots, all in the same opaque batch.
function addRoot(roots: Surface, rock: Surface, at: number, length: number, phase: number) {
  const start=roots.positions.length/3, color=new THREE.Color();
  const [x,y,z]=rock.positions.slice(3*at,3*at+3);
  for(let row=0;row<=7;row++){
    const t=row/7, twist=phase+t*4;
    const radius=(.21+.065*Math.cos(phase*3))*(1-t*.84)+(.32+.22*Math.sin(phase))*(1-t)**5;
    const drift=t*(1.05*Math.sin(twist)+1.12*Math.sin(phase*2));
    for(let side=0;side<4;side++){
      const a=side*2*Math.PI/3+.33*twist;
      color.setRGB(.072,.157,.045).multiplyScalar((1.35-.93*t)*(.86+.28*Math.cos(a)));
      roots.push(x+drift+Math.cos(a)*radius,y-length*t,
        z+.18+t*.63+Math.sin(a)*radius,color,phase,t,rock.dawn[at]);
    }
    if(row)roots.connect(start+(row-1)*4,start+row*4,4);
  }
  // Reuse the stem’s phase and bend at each leaf attachment.
  for(let row=0;row<6;row++){
    const sprout=start+row*4+(row%3), base=roots.positions.length/3;
    const [u,v,w]=roots.positions.slice(3*sprout,3*sprout+3);
    const span=(1-.14*row)*(.92+.46*Math.cos(phase*7+row));
    const dir=row%2 ? -span : span, t=row/7;
    color.setRGB(.044,.14,.066);
    roots.push(u,v,w,color,phase,t,rock.dawn[at]);
    color.setRGB(.12,.26,.054);
    roots.push(u+dir*.53,v+.28*span,w+.32*span,color,phase,t,rock.dawn[at]);
    roots.push(u+dir*.39,v-.47*span,w+.26*span,color,phase,t+.04,rock.dawn[at]);
    color.setRGB(.05,.18,.081);
    roots.push(u+dir,v-.96*span,w+.46*span,color,phase,t+.12,rock.dawn[at]);
    const a=base+(row%2?1:2), b=base+(row%2?2:1);
    roots.indices.push(base,a,b,b,a,base+3);
  }
}

// A single wind-trained crown on the last shelf. Bark stays rigid, while
// the blossom tips inherit the existing hanging roots' breeze and draw call.
function addFlowerTree(batch:Surface, shelf:Crag) {
  const base=new THREE.Vector3(shelf.x,shelf.y+.2*shelf.drop,shelf.z);
  const dawn=dawnOnShelf(base.x,base.z), tint=new THREE.Color();
  const bark=new THREE.Color('#49303c'), heart=new THREE.Color('#a45739');
  const copper=new THREE.Color('#db421e'), gold=new THREE.Color('#ffb84b');
  const point=new THREE.Vector3();
  function branch(path:number[][],width:number) {
    const curve=new THREE.CatmullRomCurve3(path.map(([x,y,z])=>new THREE.Vector3(x,y,z).add(base)));
    const steps=path.length*2, frames=curve.computeFrenetFrames(steps,false);
    const start=batch.positions.length/3;
    for(let i=0;i<=steps;i++){
      const t=i/steps, centre=curve.getPointAt(t);
      for(let j=0;j<=7;j++){
        const a=j*Math.PI*2/7+t, grain=Math.cos(3*a-t);
        const r=width*(1-.94*t**.7)*(1+.19*grain);
        point.copy(centre).addScaledVector(frames.normals[i],r*Math.cos(a)).addScaledVector(frames.binormals[i],r*Math.sin(a));
        batch.push(point.x,point.y,point.z,tint.copy(bark).lerp(heart,.46+.4*grain),0,0,dawn);
      }
      if(i)batch.connect(start+8*(i-1),start+8*i,8);
    }
  }
  branch([[0,-2,0],[-1,3,0],[2,7,1],[3,11,0],[10,16,-1],[14,20,0]],3.2);
  for(const [n,[x,y,z,size]] of [
    [-10,10,1,6],[-5,14,-2,7],[2,17,2,6],[10,20,-1,8],[19,18,0,6],[14,13,3,7],[7,10,5,4],
  ].entries()){
    const high=y>15;
    branch([high?[3,10,0]:[1,6,.7],[x*.62,y-5,z*.6],[x-1,y-2,z],[x,y,z]],high?1.1:.92);
    // Layer broken fans of blossom along the limbs, with long trailing edges.
    const radii=[.01,.34,.55,.08];
    for(let k=0;k<9;k++){
      const phase=n*9+k, a=k*2.4, reach=size*Math.sqrt(k/9);
      const cx=base.x+x+Math.cos(a)*reach, cz=base.z+z+Math.sin(a)*reach;
      const cy=base.y+y+.86*Math.sin(phase*4)-k*.24;
      const start=batch.positions.length/3;
      for(let row=0;row<4;row++){
        for(let j=0;j<=12;j++){
          const angle=j*Math.PI/6+phase, fray=.5+.5*Math.cos(5*angle+phase);
          const r=size*radii[row]*(.73+.46*fray);
          const trail=row===2&&fray>.82?.5+.5*Math.sin(a+angle):0;
          tint.copy(copper).lerp(gold,(.28+.67*fray)*(1-row*.32)).multiplyScalar(1.48-.34*row);
          batch.push(cx+Math.cos(angle)*r,cy+size*(.22-.13*row)-trail,cz+Math.sin(angle)*r,tint,phase,.17+trail*.29,dawn);
        }
        if(row)batch.connect(start+(row-1)*13,start+row*13,13);
      }
      // Grow narrow tassels from the actual rim, sharing its wind phase
      // at the stem. A few longer strands break up the underside.
      for(let j=0;j<12;j++){
        const rim=start+26+j, angle=j*Math.PI/6+phase;
        const length=.68+.54*Math.cos(angle*7)+3.9*Math.max(0,Math.sin(angle*3+phase))**12;
        const sway=batch.uv[2*rim+1], tip=batch.positions.length/3;
        point.fromArray(batch.positions,3*rim);
        for(const side of [-1,1]){
          tint.copy(copper).lerp(gold,.44+.4*Math.cos(angle*4+side)).multiplyScalar(1.75);
          batch.push(point.x+.47*Math.cos(angle)+side*.24,point.y-.28*length,point.z+.48*Math.sin(angle)-side*.17,tint,phase,sway+.08,dawn);
        }
        batch.push(point.x+.85*Math.cos(angle)+.43,point.y-length,point.z+.86*Math.sin(angle),gold,phase,sway+.14*length,dawn);
        batch.indices.push(rim,tip,tip+1,tip+1,tip,tip+2);
      }
    }
  }
}

function addCascade(surface: Surface, rock: Surface, centre: number, edges: number, crag: Crag, side: number) {
  const stride=edges*4+1, rows=22, start=surface.positions.length/3;
  const fall=crag.drop*(side>0?1.83:1.27), lip=new THREE.Vector3(), next=new THREE.Vector3();
  const color=new THREE.Color(), light=edges===4 ? .84 : edges===2 ? .67 : .46;
  for(let row=0;row<=rows;row++){
    // Equal intervals of time: vertical speed grows after leaving the lip.
    const t=row/rows, drop=t*t;
    const drift=side*(.7*t+2.2*drop)+drop*.68*Math.sin(7*t+crag.seed);
    for(let col=0;col<stride;col++){
      const u=col/(stride-1), sample=centre+Math.floor(edges/2)-col/4;
      const at=Math.floor(sample)*3;
      lip.fromArray(rock.positions,at).lerp(next.fromArray(rock.positions,at+3),sample%1);
      const spread=(u-.5)*(-.22*t*edges+drop*(3.8+edges));
      const foam=(.75+.22*Math.sin(u*9+crag.seed))*(1-drop);
      color.setRGB(.26+.56*foam,.64+.33*foam,.73+.26*foam).multiplyScalar(light);
      surface.push(lip.x+drift+spread,lip.y-drop*fall,lip.z+t*(6.8-2.5*t),color,u,1-drop,dawnOnShelf(lip.x,lip.z));
    }
    if(row)surface.connect(start+(row-1)*stride,start+row*stride,stride);
  }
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
        float travel=sqrt(max(t,.0001));
        float lane=x+.028*sin(t*13.+x*6.)+.021*sin(x*21.+t*5.);
        float stream=1.-smoothstep(.20,.49,abs(lane-.5));
        float flow=travel*45.-uSkyFallTime*5.8+sin(x*17.);
        float veils=.5+.5*sin(lane*56.+sin(lane*19.)+sin(flow)*.43);
        float fringe=.5+.5*sin(lane*127.+2.*sin(lane*33.)+sin(flow*1.7)*.62);
        float threads=mix(.5,fringe,1.-smoothstep(.008,.04,fwidth(lane)));
        float ropes=.5+.5*cos(lane*15.-.4+1.2*sin(lane*4.));
        float whitewater=smoothstep(.45,.89,.24*veils+.51*ropes+.18*sin(flow)+.23);
        float spray=.5+.5*sin(flow*.56+lane*13.+2.6*sin(flow*.29-lane*7.));
        float mist=smoothstep(.19,.86,t)*(1.-smoothstep(.12,.50,abs(x-.5)))*(.37+.63*spray);
        float lip=1.-smoothstep(.0,.056,t);
        float tail=1.-smoothstep(.43+.23*ropes,.95,t+.1*spray);
        diffuseColor.rgb*=vec3(.63,1.,1.15)+whitewater*vec3(1.13,.67,.48)+lip*vec3(.54,.48,.39);
        diffuseColor.a*=tail*(stream*(.09+.19*ropes+.21*veils+.22*whitewater+.26*threads+.22*lip)+.54*mist);
      `);
  };
  material.forceSinglePass=true;
  material.customProgramCacheKey=()=> 'sky-garden-spillway-v2';
  material.userData.rainforestArrival='sky-water';
  const result=new THREE.Mesh(geometry,material);
  result.name='SkyGardenWaterfalls';
  return result;
}

/** The same rock, saddle and waterfall triangles are sampled during the opening. */
export function buildSkyGardenSurfaces(roots?: Surface) {
  const surface=new Surface(), water=new Surface();
  crags.forEach((crag,index)=>addCrag(surface,water,crag,index,roots));
  addSaddle(surface,roots);
  return {cliffs:surface.geometry(), water:water.geometry()};
}

export type PreparedSkyGardens<Geometry = THREE.BufferGeometry> = {
  cliffs: Geometry;
  water: Geometry;
  roots: Geometry;
};

export function prepareSkyGardens(): PreparedSkyGardens {
  const roots=new Surface();
  return {...buildSkyGardenSurfaces(roots), roots:roots.geometry()};
}

/** Suspended geology sits above the northern rim and shares the scene light. */
export function buildSkyGardens(clock:{value:number},scan?:THREE.Texture,prepared = prepareSkyGardens()) {
  const root=new THREE.Group(); root.name='SkyGardens';
  const {cliffs,water,roots}=prepared;
  const rock=new THREE.Mesh(cliffs,rockMaterial(scan));
  rock.name='SuspendedCliffs';
  const vines=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.96,side:THREE.DoubleSide});
  vines.onBeforeCompile=shader=>{
    shader.uniforms.uBreeze=clock;
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform float uBreeze;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        float breeze=uBreeze*1.24+uv.x+.9*uv.y;
        transformed.xz+=vec2(.47*sin(breeze),.26*cos(breeze*1.3))*uv.y*uv.y;
      `);
  };
  vines.customProgramCacheKey=()=> 'hanging-garden-breeze';
  const hangingRoots=new THREE.Mesh(roots,vines);
  hangingRoots.name='HangingGardenRoots';
  root.add(rock,hangingRoots,fallingWater(water,clock));
  return root;
}
