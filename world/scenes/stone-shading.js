// Three planar samples of a locally hosted CC0 rock scan. UVs and tangent
// frames use the same handedness, so steep faces retain correct normal light.
export const STONE_SURFACE_GLSL = `
uniform sampler2D stoneAlbedo;
uniform sampler2D stoneNormal;
uniform sampler2D stoneArm;
uniform float stoneStrength;
struct StoneSurface {vec3 color;vec3 normal;float occlusion;float roughness;};
StoneSurface sampleStoneSurface(vec3 position,vec3 baseNormal,float scale){
  vec3 n=normalize(baseNormal),s=mix(vec3(-1.),vec3(1.),step(vec3(0.),n));
  vec3 weights=pow(abs(n),vec3(4.));weights/=max(dot(weights,vec3(1.)),.0001);
  vec2 ux=vec2(-position.z*s.x,position.y)*scale;
  vec2 uy=vec2(position.x,-position.z*s.y)*scale;
  vec2 uz=vec2(position.x*s.z,position.y)*scale;
  vec3 albedo=texture(stoneAlbedo,ux).rgb*weights.x+texture(stoneAlbedo,uy).rgb*weights.y+texture(stoneAlbedo,uz).rgb*weights.z;
  vec3 nx=texture(stoneNormal,ux).xyz*2.-1.,ny=texture(stoneNormal,uy).xyz*2.-1.,nz=texture(stoneNormal,uz).xyz*2.-1.;
  // Blend tangent slopes onto the existing geometric normal. A flat normal
  // map must leave that normal unchanged, including at triplanar boundaries.
  vec3 detail=vec3(0.,nx.y,-s.x*nx.x)*weights.x+vec3(ny.x,0.,-s.y*ny.y)*weights.y+vec3(s.z*nz.x,nz.y,0.)*weights.z;
  detail-=n*dot(n,detail);
  vec3 arm=texture(stoneArm,ux).rgb*weights.x+texture(stoneArm,uy).rgb*weights.y+texture(stoneArm,uz).rgb*weights.z;
  StoneSurface stone;
  stone.color=albedo;
  stone.normal=normalize(n+detail*.7*stoneStrength);
  stone.occlusion=mix(1.,clamp(arm.r,.3,1.),stoneStrength);
  stone.roughness=mix(.85,clamp(arm.g,.5,1.),stoneStrength);
  return stone;
}`;
