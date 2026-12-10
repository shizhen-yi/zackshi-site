import {SUN_SHADOW_GLSL,bindSunShadow} from "./sun-shadow.js";
import {buildTerrainRing} from "./terrain-ring.js";
import {STONE_SURFACE_GLSL} from "./stone-shading.js";
// Deterministic, low-poly environmental matter for the Unknown Land terrain.
// Rocks are authored in world space after sampling the caller's terrain height;
// no texture or external asset is needed.
function compile(gl,type,source){
  const shader=gl.createShader(type);gl.shaderSource(shader,`#version 300 es\nprecision highp float;\n${source}`);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader)||"World props shader failed");
  return shader;
}
function makeProgram(gl){
  const vs=compile(gl,gl.VERTEX_SHADER,`
    layout(location=0) in vec3 position;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec3 albedo;
    layout(location=3) in float seed;
    uniform mat4 vp;uniform float reveal;
    out vec3 worldPosition;out vec3 worldNormal;out vec3 baseColor;out float rockSeed;
    void main(){worldPosition=position;worldNormal=normal;baseColor=albedo;rockSeed=seed;gl_Position=vp*vec4(position,1.);}
  `);
  const fs=compile(gl,gl.FRAGMENT_SHADER,`
    in vec3 worldPosition;in vec3 worldNormal;in vec3 baseColor;in float rockSeed;
    uniform vec3 eye;uniform float time;uniform float reveal;out vec4 outColor;
    ${SUN_SHADOW_GLSL}
    ${STONE_SURFACE_GLSL}
    void main(){
      if(reveal<.02)discard;
      vec3 geometricNormal=normalize(worldNormal),detailNormal=geometricNormal,l=normalize(vec3(-.55,.70,-.30)),v=normalize(eye-worldPosition);
      vec3 material=baseColor;float stoneOcclusion=1.;float stoneRoughness=.85;
      if(rockSeed>=0.){
        StoneSurface stone=sampleStoneSurface(worldPosition,geometricNormal,.36);
        float baseLuminance=max(dot(baseColor,vec3(.30,.54,.16)),.025);
        float relative=clamp(baseLuminance/.20,.68,1.2);
        material=stone.color*vec3(.65,.68,.72)*relative;
        detailNormal=stone.normal;stoneOcclusion=stone.occlusion;stoneRoughness=stone.roughness;
      }
      float visibility=directSun(worldPosition,geometricNormal),ndl=max(dot(detailNormal,l),0.);
      float diffuse=.22+.68*ndl*visibility*stoneOcclusion,rim=pow(1.-max(dot(geometricNormal,v),0.),2.)*.08;
      float roughSpec=pow(max(dot(detailNormal,normalize(l+v)),0.),mix(10.,24.,stoneRoughness))*.04;
      vec3 color=material*(diffuse+rim+roughSpec)+material*vec3(.11,.058,.015)*ndl*visibility;
      float fog=min(.94,1.-exp(-length(eye-worldPosition)*.0045));
      color=mix(color,vec3(.055,.085,.13),fog);
      outColor=vec4(color,clamp(reveal*1.35,0.,1.));
    }
  `);
  const program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||"World props program failed");
  return program;
}
function makeDepthProgram(gl){
  const vs=compile(gl,gl.VERTEX_SHADER,`
    layout(location=0) in vec3 position;
    uniform mat4 vp;
    void main(){gl_Position=vp*vec4(position,1.);}
  `);
  const fs=compile(gl,gl.FRAGMENT_SHADER,`
    layout(location=0) out vec4 depthOnly;
    void main(){depthOnly=vec4(0.);}
  `);
  const program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||"World props depth program failed");
  return program;
}
function normal(a,b,c){const ab=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],ac=[c[0]-a[0],c[1]-a[1],c[2]-a[2]],n=[ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]],l=Math.hypot(...n)||1;return n.map(v=>v/l)}
function tri(out,a,b,c,color,seed,interior=[0,0,0]){const n=normal(a,b,c),centroid=[(a[0]+b[0]+c[0])/3,(a[1]+b[1]+c[1])/3,(a[2]+b[2]+c[2])/3];if(n[0]*(centroid[0]-interior[0])+n[1]*(centroid[1]-interior[1])+n[2]*(centroid[2]-interior[2])<0){n[0]*=-1;n[1]*=-1;n[2]*=-1}for(const p of [a,b,c])out.push(...p,...n,...color,seed)}
function rock(out,x,z,h,r,sides,seed,ground){
  const rings=[],topRadius=.55+.15*(.5+.5*Math.sin(seed*31.7)),levels=[0,.2,.43,.7,1],radii=[1.06,1.12,.98,.8,topRadius],offsetX=[0,.18*Math.sin(seed*5.1),-.16*Math.cos(seed*4.7),.11*Math.sin(seed*7.3),.03*Math.cos(seed*9.1)],offsetZ=[0,.15*Math.cos(seed*3.7),-.12*Math.sin(seed*6.2),.13*Math.cos(seed*8.4),-.04*Math.sin(seed*10.2)];
  for(let layer=0;layer<levels.length;layer++){
    const ring=[];for(let i=0;i<sides;i++){const a=i/sides*Math.PI*2,noise=.86+.16*Math.sin(seed*19+i*2.17+layer*.83),jitter=layer===0?0:h*.045*Math.sin(seed*11.3+i*1.91+layer*.7);ring.push([x+Math.cos(a)*r*radii[layer]*noise+offsetX[layer]*r,ground+h*levels[layer]+jitter,z+Math.sin(a)*r*radii[layer]*noise+offsetZ[layer]*r])}rings.push(ring);
  }
  const base=.16+.035*(.5+.5*Math.sin(seed*13.1)),palette=[[base,base+.015,base+.025],[base+.025,base+.02,base+.01],[base+.045,base+.03,base+.015],[base-.018,base-.006,base+.006]];
  const interior=[x,ground+h*.45,z];
  for(let layer=0;layer<rings.length-1;layer++)for(let i=0;i<sides;i++){const j=(i+1)%sides,baseColor=palette[(i+layer)%palette.length],c=layer===0?baseColor.map(v=>v*.55):baseColor,a=rings[layer][i],b=rings[layer][j],d=rings[layer+1][j],e=rings[layer+1][i];tri(out,a,b,d,c,seed,interior);tri(out,a,d,e,c.map(v=>v*.92),seed,interior)}
  const top=rings[rings.length-1][0];for(let i=1;i<sides-1;i++)tri(out,top,rings[rings.length-1][i],rings[rings.length-1][i+1],[.28,.25,.2],seed,interior);
}
function landmarkXZ(value){if(Array.isArray(value))return [Number(value[0])||0,Number(value[2])||0];if(value&&typeof value==='object')return [Number(value.x)||0,Number(value.z)||0];return null}
function rng(seed){let s=seed>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}}
export function createWorldProps(gl,{height,landmarks={},terrainResolution=384}={}){
  const sampleHeight=typeof height==='function'?height:()=>0,landmarkValues=landmarks instanceof Map?[...landmarks.values()]:Object.values(landmarks),occupied=landmarkValues.map(landmarkXZ).filter(Boolean),random=rng(0x5f3759df),vertices=[];
  const addRock=(x,z,h,r,sides,seed)=>{
    const footprint=[[x,z],[x-r*.72,z-r*.72],[x+r*.72,z-r*.72],[x-r*.72,z+r*.72],[x+r*.72,z+r*.72]]
      .map(([px,pz])=>Number(sampleHeight(px,pz))).filter(Number.isFinite);
    rock(vertices,x,z,h,r,sides,seed,(footprint.length?Math.min(...footprint):0)-.1);
  };
  let made=0,attempts=0;
  while(made<220&&attempts++<5000){
    const near=random()<.65,x=(random()-.5)*(random()<.58?82:188),z=near?-80+random()*120:-150+random()*70;
    if(occupied.some(([lx,lz])=>Math.hypot(x-lx,z-lz)<6))continue;
    const tall=random()<.13,h=tall?2.2+random()*2.6:.72+random()*.82,r=tall?.62+random()*.9:.72+random()*.82,sides=7+Math.floor(random()*5);
    addRock(x,z,h,r,sides,random());made++;
  }
  // Three sparse scale groups sit to the side and behind each beacon. Their
  // route-relative placement leaves the approach side open for the building,
  // labels and camera, while giving the otherwise smooth valley a foreground
  // size reference. The positions are deterministic and sampled to the same
  // terrain function as the ordinary scatter.
  for(let i=0;i<occupied.length;i++){
    const [x,z]=occupied[i],prev=occupied[(i+occupied.length-1)%occupied.length],next=occupied[(i+1)%occupied.length];
    const tx=next[0]-prev[0],tz=next[1]-prev[1],tl=Math.hypot(tx,tz)||1;
    const forward=[tx/tl,tz/tl],back=[-forward[0],-forward[1]],sideSign=i%2===0?1:-1,side=[-forward[1]*sideSign,forward[0]*sideSign];
    const place=(sideDist,backDist,h,r,sides,seed)=>addRock(x+side[0]*sideDist+back[0]*backDist,z+side[1]*sideDist+back[1]*backDist,h,r,sides,seed);
    place(11,6,4.8,1.65,9,0x4100+i*17);
    place(15,9,2.45,1.08,8,0x5200+i*23);
    place(9,13,1.45,.78,7,0x6300+i*31);
  }
  for(const value of buildTerrainRing(sampleHeight,terrainResolution))vertices.push(value);
  const data=new Float32Array(vertices),program=makeProgram(gl),depthProgram=makeDepthProgram(gl),vao=gl.createVertexArray(),buffer=gl.createBuffer(),locations={vp:gl.getUniformLocation(program,"vp"),eye:gl.getUniformLocation(program,"eye"),time:gl.getUniformLocation(program,"time"),reveal:gl.getUniformLocation(program,"reveal")},depthLocation={vp:gl.getUniformLocation(depthProgram,"vp")};
  gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.enableVertexAttribArray(1);gl.enableVertexAttribArray(2);gl.enableVertexAttribArray(3);gl.vertexAttribPointer(0,3,gl.FLOAT,false,40,0);gl.vertexAttribPointer(1,3,gl.FLOAT,false,40,12);gl.vertexAttribPointer(2,3,gl.FLOAT,false,40,24);gl.vertexAttribPointer(3,1,gl.FLOAT,false,40,36);gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,null);
  function draw(vp,opts={}){const eye=Array.isArray(opts.eye)&&opts.eye.length>=3?opts.eye:[0,12,18],reveal=Math.max(0,Math.min(1,Number.isFinite(opts.reveal)?opts.reveal:1));if(reveal<=0)return;gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.depthMask(true);if(reveal<1){gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)}else gl.disable(gl.BLEND);gl.useProgram(program);opts.stone?.bind(program);gl.bindVertexArray(vao);gl.uniformMatrix4fv(locations.vp,false,vp);gl.uniform3fv(locations.eye,eye);gl.uniform1f(locations.time,opts.time||0);gl.uniform1f(locations.reveal,reveal);bindSunShadow(gl,program,opts.shadow,reveal);gl.drawArrays(gl.TRIANGLES,0,data.length/10);gl.bindVertexArray(null);gl.useProgram(null);gl.depthMask(true);gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST)}
  function drawDepth(vp){gl.useProgram(depthProgram);gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.vertexAttribPointer(0,3,gl.FLOAT,false,40,0);gl.uniformMatrix4fv(depthLocation.vp,false,vp);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.depthMask(true);gl.colorMask(false,false,false,false);gl.drawArrays(gl.TRIANGLES,0,data.length/10);gl.colorMask(true,true,true,true);gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,null);gl.useProgram(null)}
  function dispose(){gl.deleteBuffer(buffer);gl.deleteVertexArray(vao);gl.deleteProgram(program);gl.deleteProgram(depthProgram)}
  return {draw,drawDepth,dispose,count:made};
}
