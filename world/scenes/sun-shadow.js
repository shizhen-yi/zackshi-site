// Shared directional-light visibility for the static physical world. The
// depth map is built once from the same terrain and solid object geometry.
export const SUN_SHADOW_GLSL = `
// Depth comparisons need the texture result to retain its 24-bit precision.
// A sampler defaults to lowp independently of the float precision declaration.
uniform highp sampler2DShadow shadowMap;
uniform mat4 shadowVP;
uniform vec2 shadowTexel;
uniform float shadowStrength;
float directSun(vec3 position,vec3 normal){
  if(shadowStrength<=0.)return 1.;
  vec4 light=shadowVP*vec4(position+normal*.045,1.);
  vec3 q=light.xyz/light.w*.5+.5;
  if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return 1.;
  float ndl=max(dot(normal,normalize(vec3(-.55,.70,-.30))),0.);
  // Each PCF tap sees a different point on the receiver plane. Comparing all
  // nine taps with one depth creates diagonal self-shadow bands even on flat
  // metal. Carry the receiver's depth slope to each filtered sample position.
  vec3 dx=dFdx(q),dy=dFdy(q);
  float determinant=dx.x*dy.y-dx.y*dy.x;
  vec2 gradient=abs(determinant)>.0000000001?vec2(dy.y*dx.z-dx.y*dy.z,dx.x*dy.z-dy.x*dx.z)/determinant:vec2(0.);
  float bias=.00012+shadowTexel.x*(.65+.8*(1.-ndl)),visibility=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 sampleUV=q.xy+vec2(float(x),float(y))*shadowTexel;
    float receiver=q.z+dot(gradient,sampleUV-q.xy);
    visibility+=texture(shadowMap,vec3(sampleUV,receiver-bias));
  }
  return mix(1.,visibility/9.,clamp(shadowStrength,0.,1.));
}`;

const uniforms=new WeakMap(),fallbacks=new WeakMap();
export function bindSunShadow(gl,program,shadow,strength=1){
  let locations=uniforms.get(program);
  if(!locations){locations=Object.fromEntries(['shadowMap','shadowVP','shadowTexel','shadowStrength'].map(name=>[name,gl.getUniformLocation(program,name)]));uniforms.set(program,locations)}
  let map=shadow?.texture;
  if(!map){
    map=fallbacks.get(gl);
    if(!map){map=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,map);gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT16,1,1,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_SHORT,new Uint16Array([65535]));gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);fallbacks.set(gl,map)}
  }
  gl.activeTexture(gl.TEXTURE7);gl.bindTexture(gl.TEXTURE_2D,map);gl.uniform1i(locations.shadowMap,7);
  if(shadow){gl.uniformMatrix4fv(locations.shadowVP,false,shadow.matrix);gl.uniform2f(locations.shadowTexel,1/shadow.size,1/shadow.size)}
  gl.uniform1f(locations.shadowStrength,shadow?.ready?strength:0);
}
export function disposeSunShadowFallback(gl){const texture=fallbacks.get(gl);if(texture){gl.deleteTexture(texture);fallbacks.delete(gl)}}
