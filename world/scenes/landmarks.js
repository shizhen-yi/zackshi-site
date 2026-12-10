import {SUN_SHADOW_GLSL,bindSunShadow} from "./sun-shadow.js";
// Small GPU landmark instruments for the Unknown Land terrain.
// All geometry is authored in local metres and translated by the exact rail
// anchors supplied by the caller. No bitmap or DOM art is used here.
const IDS = ["painbomber", "zhiji", "virtualpad"];
const FALLBACK = {painbomber:[0,0,0], zhiji:[0,0,0], virtualpad:[0,0,0]};
export const VIRTUALPAD_BASE = {centers:[-4.2,4.2],halfWidth:1.38,halfDepth:1};

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, `#version 300 es\nprecision highp float;\n${source}`);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || "Landmark shader failed");
  return shader;
}
function makeProgram(gl) {
  const vs = compile(gl, gl.VERTEX_SHADER, `
    // One instance is one authored segment.  The six vertices below expand it
    // in clip space, so the line keeps a stable physical-pixel footprint even
    // when MSAA is unavailable.
    layout(location=0) in vec3 pointA;
    layout(location=1) in vec3 pointB;
    layout(location=2) in vec3 tint;
    uniform mat4 vp;
    uniform vec3 anchor;
    uniform float scale;
    uniform float yaw;
    uniform float time;
    uniform vec2 renderSize;
    uniform float halfWidth;
    out vec3 color;
    out float edgeDistance;
    flat out int valid;
    vec3 orient(vec3 point){
      float c=cos(yaw),s=sin(yaw);
      return vec3(point.x*c+point.z*s,point.y,-point.x*s+point.z*c);
    }
    void main(){
      vec4 ca=vp*vec4(orient(pointA)*scale+anchor,1.0);
      vec4 cb=vp*vec4(orient(pointB)*scale+anchor,1.0);
      // Dropping a segment that is behind the eye avoids NaN/giant quads at
      // the near plane.  Normal authored lines remain fully depth-tested.
      valid=(ca.w>0.001&&cb.w>0.001&&ca.z>=-ca.w&&cb.z>=-cb.w)?1:0;
      if(valid==0){gl_Position=vec4(2.,2.,2.,1.);color=tint;edgeDistance=2.;return;}
      vec2 pa=ca.xy/ca.w,pb=cb.xy/cb.w;
      vec2 px=(pb-pa)*renderSize*.5;
      float len=length(px);
      if(len<=.001){valid=0;gl_Position=vec4(2.,2.,2.,1.);color=tint;edgeDistance=2.;return;}
      vec2 normal=vec2(-px.y,px.x)/len;
      int corner=gl_VertexID;
      float t=(corner==0||corner==3||corner==5)?0.:1.;
      float side=(corner==0||corner==1||corner==3)?-1.:1.;
      vec4 base=mix(ca,cb,t);
      // Leave a full physical pixel outside the core so the analytic
      // coverage reaches zero before the quad itself ends.
      base.xy+=normal*((halfWidth+1.)*2./renderSize)*side*base.w;
      gl_Position=base;
      float pulse=.94+.06*sin(time*3.0+mix(pointA.y,pointB.y,t)*1.7);
      color=tint*pulse;
      // Carry clip-space distance; multiplying by gl_FragCoord.w in the
      // fragment stage restores a perspective-linear pixel distance.
      edgeDistance=side*(halfWidth+1.)*base.w;
    }`);
  const fs = compile(gl, gl.FRAGMENT_SHADER, `
    in vec3 color;
    in float edgeDistance;
    flat in int valid;
    uniform float gain;
    uniform float halfWidth;
    out vec4 outColor;
    void main(){
      if(valid==0)discard;
      float pixelDistance=abs(edgeDistance*gl_FragCoord.w);
      float coverage=1.-smoothstep(max(0.,halfWidth-.5),halfWidth+.5,pixelDistance);
      if(coverage<=0.)discard;
      outColor=vec4(color*gain*coverage,1.0);
    }`);
  const program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
  gl.deleteShader(vs);gl.deleteShader(fs);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||"Landmark program failed");
  return program;
}
function makeSolidProgram(gl) {
  const vs = compile(gl, gl.VERTEX_SHADER, `
    layout(location=0) in vec3 position;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec3 albedo;
    layout(location=3) in float emissive;
    uniform mat4 vp;
    uniform vec3 anchor;
    uniform float yaw;
    out vec3 worldPosition;
    out vec3 worldNormal;
    out vec3 baseColor;
    out float lightBand;
    out vec3 localPosition;
    vec3 orient(vec3 p){float c=cos(yaw),s=sin(yaw);return vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c);}
    void main(){
      vec3 local=orient(position);
      worldPosition=local+anchor;
      worldNormal=normalize(orient(normal));
      baseColor=albedo;
      lightBand=emissive;
      localPosition=position;
      gl_Position=vp*vec4(worldPosition,1.0);
    }`);
  const fs = compile(gl, gl.FRAGMENT_SHADER, `
    in vec3 worldPosition;
    in vec3 worldNormal;
    in vec3 baseColor;
    in float lightBand;
    in vec3 localPosition;
    uniform vec3 eye;
    uniform float gain;
    uniform float opacity;
    ${SUN_SHADOW_GLSL}
    uniform float time;
    out vec4 outColor;
    void main(){
      vec3 n=normalize(worldNormal);
      vec3 lightDir=normalize(vec3(-.55,.70,-.30));
      vec3 viewDir=normalize(eye-worldPosition);
      float visibility=directSun(worldPosition,n);
      float diffuse=.25+.68*max(dot(n,lightDir),0.)*visibility;
      float rim=pow(1.-max(dot(n,viewDir),0.),2.)*.16;
      vec3 halfVector=normalize(lightDir+viewDir);
      float roughSpec=pow(max(dot(n,halfVector),0.),18.)*.16*visibility;
      float bevelNormal=smoothstep(.08,.24,abs(n.y))*(1.-smoothstep(.72,.92,abs(n.y)));
      float edgeWear=bevelNormal*.055;
      float platformMask=step(abs(localPosition.y-.42),.035)+step(abs(localPosition.y-.44),.035)+step(abs(localPosition.y-1.14),.035)+step(abs(localPosition.y-1.16),.035)+step(abs(localPosition.y-1.89),.04)+step(abs(localPosition.y-2.61),.04);
      float seamCoordinate=abs(fract(localPosition.x*.22)-.5);
      float seamWidth=fwidth(localPosition.x*.22)*1.8+.008;
      float panelSeam=step(.72,abs(n.y))*(1.-smoothstep(0.,seamWidth,seamCoordinate))*clamp(platformMask,0.,1.);
      float surfaceVariation=.97+.03*sin(dot(localPosition,vec3(1.7,2.1,.9)));
      float pulse=.88+.12*sin(time*2.7+worldPosition.y*1.9);
      float luminance=dot(baseColor,vec3(.30,.54,.16));
      vec3 anodized=mix(vec3(luminance*.62,luminance*.76,luminance*.86),baseColor*.62,.28);
      vec3 champagne=vec3(.42,.30,.14);
      float warmMaterial=smoothstep(.035,.16,baseColor.r-baseColor.b);
      vec3 material=mix(anodized,champagne,warmMaterial*.88);
      vec3 color=material*(diffuse+rim+roughSpec+edgeWear)*surfaceVariation;
      vec3 reflected=reflect(-viewDir,n);
      vec3 environment=mix(vec3(.075,.11,.16),vec3(.25,.27,.25),smoothstep(-.25,.75,reflected.y));
      float environmentMix=.045+.09*pow(1.-max(dot(n,viewDir),0.),2.);
      color=mix(color,environment,environmentMix);
      color-=material*panelSeam*.12;
      color+=champagne*lightBand*(.12+.1*pulse);
      float fog=smoothstep(38.,95.,length(eye-worldPosition));
      color=mix(color,vec3(.055,.085,.13),fog);
      outColor=vec4(color*gain,opacity);
    }`);
  const program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
  gl.deleteShader(vs);gl.deleteShader(fs);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||"Solid landmark program failed");
  return program;
}
function makeDepthProgram(gl){
  const vs=compile(gl,gl.VERTEX_SHADER,`
    layout(location=0) in vec3 position;
    uniform mat4 vp;uniform vec3 anchor;uniform float yaw;
    vec3 orient(vec3 p){float c=cos(yaw),s=sin(yaw);return vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c);}
    void main(){gl_Position=vp*vec4(orient(position)+anchor,1.);}
  `);
  const fs=compile(gl,gl.FRAGMENT_SHADER,`void main(){}`);
  const program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||"Landmark depth program failed");
  return program;
}
function line(list,a,b,c){list.push(...a,...c,...b,...c)}
function ring(list,r,y,n=64,cx=0,c=[.76,.82,.88]){if(Array.isArray(cx)){c=cx;cx=0}for(let i=0;i<n;i++){const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2;line(list,[cx+Math.cos(a)*r,y,Math.sin(a)*r],[cx+Math.cos(b)*r,y,Math.sin(b)*r],c)}}
function boxAt(list,w,d,y,c=[.75,.8,.86],cx=0,cz=0){const q=[[-w+cx,y,-d+cz],[w+cx,y,-d+cz],[w+cx,y,d+cz],[-w+cx,y,d+cz],[-w+cx,y,-d+cz]];for(let i=0;i<4;i++)line(list,q[i],q[i+1],c)}
function vertical(list,x,z,y0,y1,c){line(list,[x,y0,z],[x,y1,z],c)}
function frame(list,w,d,y0,y1,c,cx=0,cz=0){boxAt(list,w,d,y0,c,cx,cz);boxAt(list,w,d,y1,c,cx,cz);for(const [x,z] of [[-w,-d],[w,-d],[w,d],[-w,d]])vertical(list,x+cx,z+cz,y0,y1,c)}
function arc(list,r,y,start,end,n,c,cx=0,cz=0){for(let i=0;i<n;i++){const a=start+(end-start)*i/n,b=start+(end-start)*(i+1)/n;line(list,[cx+Math.cos(a)*r,y,cz+Math.sin(a)*r],[cx+Math.cos(b)*r,y,cz+Math.sin(b)*r],c)}}
function crossbar(list,x,y,z,w,c){line(list,[x-w,y,z],[x+w,y,z],c);line(list,[x,y-w,z],[x,y+w,z],c)}
function orientedGeometryBounds(data,yaw,stride=6){
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],c=Math.cos(yaw),s=Math.sin(yaw);
  for(let i=0;i<data.length;i+=stride){const x=data[i],y=data[i+1],z=data[i+2],point=[x*c+z*s,y,-x*s+z*c];for(let axis=0;axis<3;axis++){min[axis]=Math.min(min[axis],point[axis]);max[axis]=Math.max(max[axis],point[axis])}}
  return {min,max};
}
function mergeBounds(a,b){return {min:a.min.map((value,i)=>Math.min(value,b.min[i])),max:a.max.map((value,i)=>Math.max(value,b.max[i]))}}
function solidTri(list,a,b,c,color,emissive=0,interior=[0,0,0]){
  const ab=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],ac=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];
  const n=[ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]],centroid=[(a[0]+b[0]+c[0])/3,(a[1]+b[1]+c[1])/3,(a[2]+b[2]+c[2])/3],outward=[centroid[0]-interior[0],centroid[1]-interior[1],centroid[2]-interior[2]];
  // Keep triangle winding and the authored normal in agreement. The original
  // uncullled renderer hid reversed faces; Three's FrontSide material exposes
  // the underside when only the normal is flipped.
  if(n[0]*outward[0]+n[1]*outward[1]+n[2]*outward[2]<0){n[0]*=-1;n[1]*=-1;n[2]*=-1;[b,c]=[c,b]}
  const l=Math.hypot(...n)||1;
  for(const p of [a,b,c])list.push(...p,n[0]/l,n[1]/l,n[2]/l,...color,emissive);
}
function solidBox(list,cx,cy,cz,halfX,halfY,halfZ,color,emissive=0){
  const x0=cx-halfX,x1=cx+halfX,y0=cy-halfY,y1=cy+halfY,z0=cz-halfZ,z1=cz+halfZ;
  const v=[
    [[x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1]],
    [[x0,y0,z1],[x1,y0,z1],[x1,y0,z0],[x0,y0,z0]],
    [[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],
    [[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],
    [[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],
    [[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],
  ];
  for(const q of v){solidTri(list,q[0],q[1],q[2],color,emissive,[cx,cy,cz]);solidTri(list,q[0],q[2],q[3],color,emissive,[cx,cy,cz])}
}
function solidChamferBox(list,cx,cy,cz,halfX,halfY,halfZ,bevel,color,emissive=0){
  const b=Math.min(bevel,halfX*.42,halfY*.42,halfZ*.42),xRing=(scale)=>{const hx=halfX*scale,hz=halfZ*scale,c=Math.min(b,hx*.42,hz*.42);return [[-hx+c,-hz], [hx-c,-hz], [hx,-hz+c], [hx,hz-c], [hx-c,hz],[-hx+c,hz],[-hx,hz-c],[-hx,-hz+c]].map(([x,z])=>[cx+x,0,cz+z])};
  const inset=Math.max(.01,1-b/Math.max(halfX,halfZ)),rings=[
    solidRing(xRing(inset),cy-halfY),solidRing(xRing(1),cy-halfY+b),solidRing(xRing(1),cy+halfY-b),solidRing(xRing(inset),cy+halfY)
  ];
  for(let layer=0;layer<3;layer++)for(let i=0;i<8;i++){const j=(i+1)%8,a=rings[layer][i],b0=rings[layer][j],c=rings[layer+1][j],d=rings[layer+1][i];solidTri(list,a,b0,c,color,emissive,[cx,cy,cz]);solidTri(list,a,c,d,color,emissive,[cx,cy,cz])}
  const bottom=[cx,cy-halfY,cz],top=[cx,cy+halfY,cz];for(let i=0;i<8;i++){const j=(i+1)%8;solidTri(list,bottom,rings[0][i],rings[0][j],color,emissive,[cx,cy,cz]);solidTri(list,top,rings[3][j],rings[3][i],color,emissive,[cx,cy,cz])}
  function solidRing(ring,y){return ring.map(point=>[point[0],y,point[2]])}
}
function solidCylinder(list,cx,cy,cz,r,halfY,n,color,emissive=0){
  for(let i=0;i<n;i++){
    const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2;
    const p0=[cx+Math.cos(a)*r,cy-halfY,cz+Math.sin(a)*r],p1=[cx+Math.cos(b)*r,cy-halfY,cz+Math.sin(b)*r];
    const p2=[p1[0],cy+halfY,p1[2]],p3=[p0[0],cy+halfY,p0[2]];
    solidTri(list,p0,p1,p2,color,emissive,[cx,cy,cz]);solidTri(list,p0,p2,p3,color,emissive,[cx,cy,cz]);
    solidTri(list,[cx,cy-halfY,cz],p1,p0,color,emissive,[cx,cy,cz]);solidTri(list,[cx,cy+halfY,cz],p3,p2,color,emissive,[cx,cy,cz]);
  }
}
function solidBeam(list,a,b,r,color,emissive=0){
  const dir=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],length=Math.hypot(...dir)||1;for(let i=0;i<3;i++)dir[i]/=length;
  const ref=Math.abs(dir[1])>.9?[1,0,0]:[0,1,0],side=[dir[1]*ref[2]-dir[2]*ref[1],dir[2]*ref[0]-dir[0]*ref[2],dir[0]*ref[1]-dir[1]*ref[0]],sl=Math.hypot(...side)||1;for(let i=0;i<3;i++)side[i]/=sl;
  const other=[side[1]*dir[2]-side[2]*dir[1],side[2]*dir[0]-side[0]*dir[2],side[0]*dir[1]-side[1]*dir[0]],point=(base,s,d)=>[base[0]+side[0]*s+other[0]*d,base[1]+side[1]*s+other[1]*d,base[2]+side[2]*s+other[2]*d];
  const v=[point(a,-r,-r),point(a,r,-r),point(a,r,r),point(a,-r,r),point(b,-r,-r),point(b,r,-r),point(b,r,r),point(b,-r,r)];
  const interior=[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
  for(const q of [[v[0],v[1],v[2],v[3]],[v[4],v[7],v[6],v[5]],[v[0],v[4],v[5],v[1]],[v[1],v[5],v[6],v[2]],[v[2],v[6],v[7],v[3]],[v[3],v[7],v[4],v[0]]]){solidTri(list,q[0],q[1],q[2],color,emissive,interior);solidTri(list,q[0],q[2],q[3],color,emissive,interior)}
}
function validateSolidNormals(){
  const check=(data,interior)=>{for(let i=0;i<data.length;i+=30){const c=[(data[i]+data[i+10]+data[i+20])/3,(data[i+1]+data[i+11]+data[i+21])/3,(data[i+2]+data[i+12]+data[i+22])/3],n=[data[i+3],data[i+4],data[i+5]],l=Math.hypot(...n)||1;if(n[0]*(c[0]-interior[0])+n[1]*(c[1]-interior[1])+n[2]*(c[2]-interior[2])<=.0001||Math.abs(l-1)>.001)throw new Error("Invalid landmark solid normal")}};
  const box=[];solidBox(box,0,0,0,.8,.6,.5,[.1,.1,.1]);check(box,[0,0,0]);
  const cylinder=[];solidCylinder(cylinder,0,0,0,.7,.6,16,[.1,.1,.1]);check(cylinder,[0,0,0]);
  const beam=[];solidBeam(beam,[-1,-.2,.3],[1,.8,-.4],.12,[.1,.1,.1]);check(beam,[0,.3,-.05]);
}
validateSolidNormals();
export function buildSolidGeometry(kind,footings=[]){
  const out=[],stone=[.09,.16,.22],stoneLight=[.14,.22,.29],copper=[.27,.16,.07],dark=[.045,.07,.095],lamp=[.12,.19,.24];
  if(kind==="painbomber"){
    const ground=Math.min(-2.3,...(footings||[]).map(p=>p[1]));
    solidCylinder(out,0,(ground+.08)/2,0,.92,(.08-ground)/2,20,dark);
    solidCylinder(out,0,.1,0,3.62,.045,32,stoneLight,.05);
    solidCylinder(out,0,.2,0,3.5,.16,32,stone);
    solidCylinder(out,0,.43,0,2.72,.19,28,stoneLight);
    solidCylinder(out,0,.76,0,1.72,.22,24,stone);
    solidCylinder(out,0,1.03,0,.68,.27,20,copper,.55);
    solidBox(out,0,1.58,0,.16,.62,.16,dark);
    solidCylinder(out,0,2.22,0,.5,.08,20,lamp,.85);
    solidCylinder(out,0,2.34,0,.62,.045,20,dark,.15);
    solidBox(out,0,.37,-1.74,1.15,.09,.06,dark,.05);
    solidBox(out,0,.37,1.74,1.15,.09,.06,dark,.05);
    for(let i=0;i<8;i++){const a=i/8*Math.PI*2;solidBox(out,Math.cos(a)*.7,1.56,Math.sin(a)*.7,.055,.055,.055,copper,.35)}
  }else if(kind==="zhiji"){
    const piers=Array.isArray(footings)&&footings.length?footings:[[-2.65,-2.3,-1.45],[-2.65,-2.3,1.45],[2.15,-2.3,-1.45],[2.15,-2.3,1.45]];
    for(const footing of piers){
      const x=Number(footing[0])||0,floor=Math.min(Number.isFinite(footing[1])?footing[1]:-2.3,.02),shaftBottom=Math.min(floor+.14,.02),z=Number(footing[2])||0;
      solidChamferBox(out,x,floor+.08,z,.58,.08,.58,.07,stoneLight,.03);
      solidChamferBox(out,x,(shaftBottom+.10)/2,z,.32,(.10-shaftBottom)/2,.32,.06,dark,.02);
      solidChamferBox(out,x,.14,z,.46,.05,.46,.06,stoneLight,.05);
    }
    solidChamferBox(out,-.25,.13,.2,3.28,.045,1.86,.05,stoneLight,.04);
    solidChamferBox(out,-.25,.3,.2,3.2,.14,1.8,.07,stone);
    solidChamferBox(out,.38,1.0,0,2.55,.16,1.42,.07,stoneLight);
    solidChamferBox(out,-.28,1.72,-.12,1.92,.17,1.05,.07,stone);
    solidBox(out,-.28,1.50,-.12,1.98,.045,1.1,stoneLight,.04);
    solidBox(out,.12,2.43,.08,1.28,.18,.72,copper,.25);
    solidBox(out,.12,2.20,.08,1.34,.045,.78,stoneLight,.06);
    // Offset terraces are carried by short paired columns in their shared
    // footprints; the platforms remain staggered instead of floating from a
    // single central spine.
    for(const [x,z] of [[-1.6,-1.0],[-1.6,1.0],[2.1,-1.0],[2.1,1.0]])solidBeam(out,[x,.44,z],[x,.70,z],.1,dark,.08);
    for(const [x,z] of [[-1.4,-.72],[-1.4,.72],[1.0,-.72],[1.0,.72]])solidBeam(out,[x,1.16,z],[x,1.41,z],.095,dark,.1);
    for(const [x,z] of [[-.8,-.45],[-.8,.45],[.75,-.45],[.75,.45]])solidBeam(out,[x,1.75,z],[x,2.10,z],.09,stoneLight,.12);
    solidBox(out,0,1.9,0,.22,1.85,.2,dark);
    solidBox(out,.28,1.72,0,.08,1.48,.08,lamp,.7);
    solidBox(out,-.8,2.95,.08,.92,.08,.58,stoneLight,.2);
  }else{
    for(const x of VIRTUALPAD_BASE.centers){
      solidChamferBox(out,x,.3,0,VIRTUALPAD_BASE.halfWidth,.12,VIRTUALPAD_BASE.halfDepth,.06,stone);
      solidChamferBox(out,x,.78,0,.94,.36,.62,.07,stoneLight);
      solidBox(out,x,.52,-.65,.72,.08,.05,dark,.05);
      solidBox(out,x,1.22,0,.72,.08,.5,copper,.35);
      solidBox(out,x,1.72,0,.12,.5,.12,dark);
      solidCylinder(out,x,2.25,0,.5,.08,20,lamp,.85);
      solidBox(out,x,2.34,.0,.58,.045,.58,dark,.16);
    }
    solidBox(out,0,.38,0,4.2,.1,.78,stoneLight);
    solidBox(out,0,.72,-.82,4.2,.09,.08,copper,.35);
    solidBox(out,0,.72,.82,4.2,.09,.08,copper,.35);
    const bays=7,step=(VIRTUALPAD_BASE.centers[1]-VIRTUALPAD_BASE.centers[0])/bays;
    for(let i=0;i<=bays;i++){
      const x=VIRTUALPAD_BASE.centers[0]+i*step;
      solidBeam(out,[x,.3,-.82],[x,1.,-.82],.07,copper,.18);solidBeam(out,[x,.3,.82],[x,1.,.82],.07,copper,.18);
      if(i<bays){const next=x+step;solidBeam(out,[x,.3,-.82],[next,1.,-.82],.065,copper,.2);solidBeam(out,[x,1.,.82],[next,.3,.82],.065,copper,.2)}
    }
    for(const footing of footings||[]){const [x,groundY,z]=footing;solidBeam(out,[x,groundY,z],[x,.18,z],.085,dark,.02)}
  }
  return new Float32Array(out);
}
export function buildGeometry(kind,footings=[]){
  const out=[];
  if(kind==="painbomber"){
    // A shallow acoustic basin with a real stepped receiver: the rising dish
    // and central mast make the object read as an instrument, not a flat logo.
    ring(out,3.55,.08,72,[.54,.62,.72]);ring(out,2.75,.28,64,[.88,.68,.4]);ring(out,1.75,.62,56,[.7,.78,.86]);ring(out,.72,.94,44,[1,.74,.42]);
    for(let i=0;i<16;i++){const a=i/16*Math.PI*2;const ca=Math.cos(a),sa=Math.sin(a);line(out,[ca*3.52,.08,sa*3.52],[ca*2.72,.28,sa*2.72],[.78,.84,.9]);line(out,[ca*2.72,.28,sa*2.72],[ca*1.72,.62,sa*1.72],[.94,.7,.42]);}
    frame(out,.72,.52,.12,.66,[.72,.8,.88]);
    vertical(out,0,0,.8,2.35,[1,.74,.42]);ring(out,.5,2.2,36,[1,.76,.46]);crossbar(out,0,1.72,.0,.26,[.92,.86,.7]);
    for(let i=0;i<8;i++){const a=i/8*Math.PI*2;line(out,[Math.cos(a)*.45,2.2,Math.sin(a)*.45],[Math.cos(a)*.82,1.0,Math.sin(a)*.82],[.8,.84,.9])}
    arc(out,3.8,.1,-.78,.78,24,[1,.74,.42]);
  }else if(kind==="zhiji"){
    // Memory as three offset reading terraces held by one unmistakable spine.
    boxAt(out,3.2,1.8,.16,[.62,.72,.84],-.25,.2);boxAt(out,2.55,1.42,.86,[.9,.78,.52],.38,.0);boxAt(out,1.92,1.05,1.58,[.7,.8,.9],-.28,-.12);boxAt(out,1.28,.72,2.28,[1,.7,.34],.12,.08);
    for(const [x,z] of [[-2.9,-1.5],[2.4,-1.5],[-2.9,1.5],[2.4,1.5]])vertical(out,x,z,.16,2.15,[.72,.8,.9]);
    vertical(out,0,0,.1,3.55,[1,.74,.42]);vertical(out,.24,0,.1,3.15,[.84,.86,.86]);
    for(let level=0;level<4;level++){const y=.28+level*.64,w=2.55-level*.42,offset=(level%2? .38:-.25);line(out,[-w+offset,y,-1.82],[w+offset,y,-1.82],[.96,.7,.4]);line(out,[-w+offset,y,1.82],[w+offset,y,1.82],[.72,.8,.9]);}
    line(out,[-1.7,.3,-1.84],[1.0,2.4,-1.84],[.92,.72,.44]);line(out,[1.7,.3,1.84],[-1.0,2.4,1.84],[.92,.72,.44]);
    arc(out,1.15,3.15,Math.PI*.12,Math.PI*.88,22,[1,.74,.42],.12,.08);
  }else{
    // Two symmetric control decks with raised consoles and a readable truss
    // bridge between them; the open center is intentional negative space.
    for(const x of VIRTUALPAD_BASE.centers){
      boxAt(out,VIRTUALPAD_BASE.halfWidth,VIRTUALPAD_BASE.halfDepth,.18,[.68,.78,.9],x,0);frame(out,.94,.62,.42,1.12,[.92,.72,.42],x,0);
      vertical(out,x,0,.18,2.05,[1,.72,.36]);ring(out,.52,2.06,32,x,[.82,.86,.94]);
      line(out,[x-.72,1.16,0],[x+.72,1.16,0],[1,.78,.46]);
    }
    for(const y of [.3,1.0])for(const z of [-.82,.82])line(out,[VIRTUALPAD_BASE.centers[0],y,z],[VIRTUALPAD_BASE.centers[1],y,z],[.82,.86,.9]);
    const bays=7,step=(VIRTUALPAD_BASE.centers[1]-VIRTUALPAD_BASE.centers[0])/bays;
    for(let i=0;i<bays;i++){
      const x=VIRTUALPAD_BASE.centers[0]+i*step,next=x+step,front=i%2?-.82:.82,back=-front;
      line(out,[x,.3,front],[next,1.0,front],[1,.72,.38]);
      line(out,[x,1.0,back],[next,.3,back],[1,.72,.38]);
    }
    for(let i=0;i<=bays;i++){const x=VIRTUALPAD_BASE.centers[0]+i*step;vertical(out,x,-.82,.3,1.0,[.9,.7,.42]);vertical(out,x,.82,.3,1.0,[.9,.7,.42]);if(i%2===0)line(out,[x,1.,-.82],[x,1.,.82],[.68,.76,.84]);}
    // The bridge is deliberately allowed to span uneven canyon walls.  The
    // caller supplies each console corner's local ground height relative to
    // the raised anchor; keep the resulting supports dim so they read as
    // structural contact rather than a second illuminated sculpture.
    for(const footing of footings||[]){
      const [x,groundY,z]=footing;
      line(out,[x,groundY,z],[x,.18,z],[.025,.035,.05]);
    }
  }
  return new Float32Array(out);
}
function segmentGeometry(data){
  // Authored data is endpoint/color interleaved for readability.  The AA
  // pass stores one instance as A.xyz, B.xyz, tint.rgb.
  const out=new Float32Array((data.length/12)*9);
  for(let i=0,j=0;i<data.length;i+=12){
    out[j++]=data[i];out[j++]=data[i+1];out[j++]=data[i+2];
    out[j++]=data[i+6];out[j++]=data[i+7];out[j++]=data[i+8];
    out[j++]=data[i+3];out[j++]=data[i+4];out[j++]=data[i+5];
  }
  return out;
}
function set(list,id){return list instanceof Set?list.has(id):Array.isArray(list)?list.includes(id):false}

export function createLandmarkArt(gl,{anchors={},orientations:orientationOptions={},footings={}}={}){
  const program=makeProgram(gl),solidProgram=makeSolidProgram(gl),depthProgram=makeDepthProgram(gl), vao=gl.createVertexArray(),solidVao=gl.createVertexArray(), buffers=new Map(),solidBuffers=new Map(), bounds=new Map(), locations={
    vp:gl.getUniformLocation(program,"vp"),anchor:gl.getUniformLocation(program,"anchor"),scale:gl.getUniformLocation(program,"scale"),yaw:gl.getUniformLocation(program,"yaw"),time:gl.getUniformLocation(program,"time"),gain:gl.getUniformLocation(program,"gain"),renderSize:gl.getUniformLocation(program,"renderSize"),halfWidth:gl.getUniformLocation(program,"halfWidth")
  };
  const solidLocations={vp:gl.getUniformLocation(solidProgram,"vp"),anchor:gl.getUniformLocation(solidProgram,"anchor"),yaw:gl.getUniformLocation(solidProgram,"yaw"),eye:gl.getUniformLocation(solidProgram,"eye"),time:gl.getUniformLocation(solidProgram,"time"),gain:gl.getUniformLocation(solidProgram,"gain"),opacity:gl.getUniformLocation(solidProgram,"opacity")};
  const depthLocations={vp:gl.getUniformLocation(depthProgram,"vp"),anchor:gl.getUniformLocation(depthProgram,"anchor"),yaw:gl.getUniformLocation(depthProgram,"yaw")};
  const state={...FALLBACK,...anchors}, orientations={...Object.fromEntries(IDS.map(id=>[id,0])),...orientationOptions};
  gl.bindVertexArray(vao);
  for(const id of IDS){const buffer=gl.createBuffer(),authored=buildGeometry(id,id==="virtualpad"?footings.virtualpad:undefined),data=segmentGeometry(authored),solid=buildSolidGeometry(id,footings[id]);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.enableVertexAttribArray(1);gl.enableVertexAttribArray(2);buffers.set(id,{buffer,count:data.length/9});const solidBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,solidBuffer);gl.bufferData(gl.ARRAY_BUFFER,solid,gl.STATIC_DRAW);solidBuffers.set(id,{buffer:solidBuffer,count:solid.length/10});bounds.set(id,mergeBounds(orientedGeometryBounds(authored,orientations[id]||0),orientedGeometryBounds(solid,orientations[id]||0,10)))}
  gl.bindVertexArray(null);
  gl.bindVertexArray(solidVao);for(const id of IDS){const item=solidBuffers.get(id);gl.bindBuffer(gl.ARRAY_BUFFER,item.buffer);gl.enableVertexAttribArray(0);gl.enableVertexAttribArray(1);gl.enableVertexAttribArray(2);gl.enableVertexAttribArray(3);gl.vertexAttribPointer(0,3,gl.FLOAT,false,40,0);gl.vertexAttribPointer(1,3,gl.FLOAT,false,40,12);gl.vertexAttribPointer(2,3,gl.FLOAT,false,40,24);gl.vertexAttribPointer(3,1,gl.FLOAT,false,40,36)}gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,null);
  function setAnchors(next){for(const id of IDS)if(next?.[id])state[id]=next[id]}
  function draw(vp,opts={}){
    // State contract: the caller owns the next pass' program/VAO/depth setup.
    // We leave a neutral VAO/array-buffer binding and blending disabled, so
    // this hot path needs no synchronous getParameter/isEnabled queries.
    const width=Math.max(1,Number(opts.width)||gl.drawingBufferWidth||1),height=Math.max(1,Number(opts.height)||gl.drawingBufferHeight||1);
    const reveal=Math.max(0,Math.min(1,Number.isFinite(opts.reveal)?opts.reveal:1));if(reveal<=0)return;
    const eye=Array.isArray(opts.eye)&&opts.eye.length>=3?opts.eye:[0,12,18];
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.depthMask(true);if(reveal<1){gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)}else gl.disable(gl.BLEND);gl.useProgram(solidProgram);gl.bindVertexArray(solidVao);gl.uniformMatrix4fv(solidLocations.vp,false,vp);gl.uniform3fv(solidLocations.eye,eye);gl.uniform1f(solidLocations.time,opts.time||0);gl.uniform1f(solidLocations.opacity,reveal);bindSunShadow(gl,solidProgram,opts.shadow,reveal);
    for(const id of IDS){const anchor=state[id]||FALLBACK[id],found=set(opts.found,id),item=solidBuffers.get(id);gl.uniform3fv(solidLocations.anchor,anchor);gl.uniform1f(solidLocations.yaw,orientations[id]||0);gl.uniform1f(solidLocations.gain,found?1:.8);gl.bindBuffer(gl.ARRAY_BUFFER,item.buffer);gl.vertexAttribPointer(0,3,gl.FLOAT,false,40,0);gl.vertexAttribPointer(1,3,gl.FLOAT,false,40,12);gl.vertexAttribPointer(2,3,gl.FLOAT,false,40,24);gl.vertexAttribPointer(3,1,gl.FLOAT,false,40,36);gl.drawArrays(gl.TRIANGLES,0,item.count)}
    gl.depthMask(false);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.useProgram(program);gl.bindVertexArray(vao);gl.uniformMatrix4fv(locations.vp,false,vp);gl.uniform1f(locations.time,opts.time||0);gl.uniform2f(locations.renderSize,width,height);gl.uniform1f(locations.halfWidth,.55);
    for(const id of IDS){if(opts.visible&&!set(opts.visible,id))continue;const anchor=state[id]||FALLBACK[id],found=set(opts.found,id),item=buffers.get(id);gl.uniform3fv(locations.anchor,anchor);gl.uniform1f(locations.scale,1);gl.uniform1f(locations.yaw,orientations[id]||0);gl.uniform1f(locations.gain,(found ? .2 : .06)*reveal);gl.bindBuffer(gl.ARRAY_BUFFER,item.buffer);gl.vertexAttribPointer(0,3,gl.FLOAT,false,36,0);gl.vertexAttribDivisor(0,1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,36,12);gl.vertexAttribDivisor(1,1);gl.vertexAttribPointer(2,3,gl.FLOAT,false,36,24);gl.vertexAttribDivisor(2,1);gl.drawArraysInstanced(gl.TRIANGLES,0,6,item.count)}
    gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,null);gl.disable(gl.BLEND);gl.depthMask(true);gl.disable(gl.DEPTH_TEST);
  }
  function drawDepth(vp){
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.depthMask(true);gl.disable(gl.BLEND);gl.useProgram(depthProgram);gl.bindVertexArray(solidVao);gl.uniformMatrix4fv(depthLocations.vp,false,vp);
    for(const id of IDS){const anchor=state[id]||FALLBACK[id],item=solidBuffers.get(id);gl.uniform3fv(depthLocations.anchor,anchor);gl.uniform1f(depthLocations.yaw,orientations[id]||0);gl.bindBuffer(gl.ARRAY_BUFFER,item.buffer);gl.vertexAttribPointer(0,3,gl.FLOAT,false,40,0);gl.drawArrays(gl.TRIANGLES,0,item.count)}
    gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,null);
  }
  function getBounds(id){return bounds.get(id)||null}
  function dispose(){for(const item of buffers.values())gl.deleteBuffer(item.buffer);for(const item of solidBuffers.values())gl.deleteBuffer(item.buffer);gl.deleteVertexArray(vao);gl.deleteVertexArray(solidVao);gl.deleteProgram(program);gl.deleteProgram(solidProgram);gl.deleteProgram(depthProgram)}
  return {draw,drawDepth,setAnchors,getBounds,dispose};
}
