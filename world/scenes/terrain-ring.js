// A continuous rectangular annulus around the particle terrain. Every ring
// uses one ordered perimeter, so corners and neighbouring sectors share the
// exact same vertices. The inner perimeter matches the central mesh sampling.
const distances=Array.from({length:29},(_,i)=>350*Math.pow(i/28,1.5));
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};

export function buildTerrainRing(height,resolution=384){
  const cells=Math.max(4,Math.floor(resolution)),perimeter=cells*4,rings=[];
  const elevation=(x,z)=>{
    const distance=Math.hypot(Math.max(Math.abs(x)-100,0),Math.max(z-45,-160-z,0));
    // Broad distant shoulders rise out of the same geological field. This
    // remains real geometry, including silhouettes and sun occlusion.
    const ridges=Math.sin(x*.017+Math.sin(z*.012)*1.1)*10+Math.cos(z*.021-x*.009)*7;
    return height(x,z)-.025+smooth(18,270,distance)*(30+ridges);
  };
  for(const distance of distances){
    const x0=-100-distance,x1=100+distance,z0=-160-distance,z1=45+distance,ring=[];
    for(let side=0;side<4;side++)for(let i=0;i<cells;i++){
      const t=i/cells;
      const x=side===0?x0+(x1-x0)*t:side===1?x1:side===2?x1-(x1-x0)*t:x0;
      const z=side===0?z1:side===1?z1-(z1-z0)*t:side===2?z0:z0+(z1-z0)*t;
      ring.push([x,elevation(x,z),z,0,0,0,.075,.082,.09,-1]);
    }
    rings.push(ring);
  }
  // Area-weighted normals describe the triangles that are actually rendered.
  // Analytic high-frequency slopes on a coarse distant mesh looked like long
  // creases even when the triangle boundaries themselves were watertight.
  const faces=[];
  for(let layer=0;layer<rings.length-1;layer++)for(let i=0;i<perimeter;i++){
    const j=(i+1)%perimeter,a=rings[layer][i],b=rings[layer][j],c=rings[layer+1][i],d=rings[layer+1][j];
    for(const face of [[a,c,b],[b,c,d]]){
      const [p,q,r]=face,ab=[q[0]-p[0],q[1]-p[1],q[2]-p[2]],ac=[r[0]-p[0],r[1]-p[1],r[2]-p[2]];
      const normal=[ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]];
      for(const vertex of face)for(let axis=0;axis<3;axis++)vertex[axis+3]+=normal[axis];
      faces.push(face);
    }
  }
  for(const ring of rings)for(const vertex of ring){const inverse=1/Math.hypot(...vertex.slice(3,6));for(let axis=3;axis<6;axis++)vertex[axis]*=inverse;}
  // Match the central height field at the only material boundary.
  for(const vertex of rings[0]){
    const [x,,z]=vertex,dx=(height(x+.4,z)-height(x-.4,z))/.8,dz=(height(x,z+.4)-height(x,z-.4))/.8,inverse=1/Math.hypot(dx,1,dz);
    vertex[3]=-dx*inverse;vertex[4]=inverse;vertex[5]=-dz*inverse;
  }
  const result=new Float32Array(faces.length*3*10);let offset=0;
  for(const face of faces)for(const vertex of face){result.set(vertex,offset);offset+=10;}
  return result;
}
