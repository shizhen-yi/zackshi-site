import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';

const WIDTH = 1024;

// The lookdev Star Chart pass integrated position and velocity before drawing
// the wordmark. Store displacements here so half floats still resolve the
// engraved edges as the grains settle close to their home coordinates.
const SIMULATE = `
uniform sampler2D uHomes;
uniform sampler2D uDisplacement;
uniform sampler2D uVelocity;
uniform vec2 uCenter;
uniform vec2 uDrag;
uniform float uAspect;
uniform float uCharge;
uniform float uHold;
uniform vec4 uSpring;
uniform float uKick;
uniform bool uReset;
layout(location = 0) out vec4 nextDisplacement;
layout(location = 1) out vec4 nextVelocity;

void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  vec4 homes = texelFetch(uHomes, id, 0);
  float portrait = step(uAspect, .88);
  vec2 home = mix(homes.xy, homes.zw, portrait)
    * mix(min(1., uAspect / 1.35), min(1., uAspect / .85), portrait);
  vec3 displacement = uReset ? vec3(0.) : texelFetch(uDisplacement, id, 0).xyz;
  vec3 velocity = uReset ? vec3(0.) : texelFetch(uVelocity, id, 0).xyz;
  vec2 offset = home - uCenter;
  float grain = fract(sin(dot(vec2(id), vec2(12.9898, 78.233))) * 43758.5453);
  // Star Chart's lettering was wider in world units. Convert the radius
  // before applying its clockwise twist and falloff to the engraved name.
  const float atlasScale = .66;
  float atlasRadius = length(offset) / atlasScale;
  float grip = uCharge * exp(-atlasRadius * atlasRadius / 85.);
  // Most grains preserve the cut of the letters. The outer filings feed
  // three revolving spiral arms whose angular speed is independent of charge.
  float coreAngle = uCharge * (.062 + .10 * sin(atlasRadius * .64 - uHold * 1.33));
  float cosine = cos(coreAngle), sine = sin(coreAngle);
  vec2 core = mat2(cosine, sine, -sine, cosine) * offset * (1. - .075 * uCharge);
  float siphon = step(.64, grain) * smoothstep(.09, .92, uCharge);
  float lane = floor(fract(grain * 119.17) * 3.);
  float distanceInArm = fract(grain * 89.41);
  float spread = fract(grain * 147.47) - .5;
  float reach = pow(distanceInArm, .87);
  float phase = lane * 2.094395 + uHold * .94 - reach * 2.38
    + spread * (.34 + .23 * reach) + .10 * sin(uHold * 1.16 + lane + reach * 3.);
  float radius = 1.56 + reach * 4.72 + spread * .51 + .12 * sin(phase * 3.);
  vec2 orbit = radius * vec2(cos(phase), sin(phase) * (.53 + .09 * reach));
  float slant = -.19 + .14 * sin(uHold * .44);
  orbit = mat2(cos(slant), sin(slant), -sin(slant), cos(slant)) * orbit;
  float depth = mix(uCharge * .12 * sin(coreAngle + grain * 6.283185),
    (-.34 + .29 * radius) * sin(phase) + spread * .36, siphon);
  vec3 target = vec3(mix((core - offset) * grip, orbit - offset, siphon), depth);

  vec2 fromCursor = offset + displacement.xy;
  float distanceToCursor = max(.035, length(fromCursor));
  vec2 outward = fromCursor / distanceToCursor;
  float influence = exp(-distanceToCursor * distanceToCursor * .21);
  float dragSpeed = min(length(uDrag), 2.4);
  // Pointer force shifts the spring's equilibrium for this frame.
  float scrape = influence * dragSpeed * (1. - .58 * uCharge);
  target += vec3(outward * 8. + uDrag * 4.,3. * sin(grain * 6.283185)) * (scrape/uSpring.x);
  velocity += vec3(outward * mix(3., 10., grain), (grain - .5) * 4.)
    * uKick * exp(-distanceToCursor * .25);
  // Exact underdamped spring step for this frame's target, so long frames
  // do not ask the GPU to simulate half a million grains a second time.
  vec3 relative = displacement - target;
  nextDisplacement = vec4(target + relative*uSpring.y + velocity*uSpring.z, siphon);
  nextVelocity = vec4(velocity*uSpring.w - relative*(uSpring.x*uSpring.z), 0.);
}
`;

export function createNameGravity(renderer: THREE.WebGLRenderer, names: Float32Array, portraits: Float32Array) {
  const height = Math.ceil(portraits.length / (2 * WIDTH));
  const packed = new Float32Array(WIDTH * height * 4);
  for (let i = 0; i < portraits.length / 2; i++) {
    packed[4 * i] = names[3 * i];
    packed[4 * i + 1] = names[3 * i + 1];
    packed[4 * i + 2] = portraits[2 * i];
    packed[4 * i + 3] = portraits[2 * i + 1];
  }
  const homes = new THREE.DataTexture(packed, WIDTH, height, THREE.RGBAFormat, THREE.FloatType);
  homes.needsUpdate = true;
  const options = {count: 2, type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false,
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter};
  const targets = [new THREE.WebGLRenderTarget(WIDTH, height, options), new THREE.WebGLRenderTarget(WIDTH, height, options)];
  const uniforms = {
    uHomes: {value: homes},
    uDisplacement: {value: targets[0].textures[0]}, uVelocity: {value: targets[0].textures[1]},
    uCenter: {value: new THREE.Vector2()}, uDrag: {value: new THREE.Vector2()},
    uAspect: {value: 1}, uCharge: {value: 0}, uHold: {value: 0},
    uSpring: {value: new THREE.Vector4()}, uKick: {value: 0}, uReset: {value: true},
  };
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: SIMULATE,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
  });
  const quad = new FullScreenQuad(material);
  let current = 0;
  let reset = true;

  return {
    reset() { reset = true; },
    advance(dt: number, aspect: number, center: THREE.Vector2, drag: THREE.Vector2,
      charge: number, hold: number, kick: number) {
      const previous = renderer.getRenderTarget();
      const face = renderer.getActiveCubeFace();
      const level = renderer.getActiveMipmapLevel();
      const autoClear = renderer.autoClear;
      uniforms.uAspect.value = aspect;
      uniforms.uCenter.value.copy(center);
      uniforms.uDrag.value.copy(drag);
      uniforms.uCharge.value = charge;
      uniforms.uHold.value = hold;
      const stiffness=100-28*charge, damping=6.5;
      const frequency=Math.sqrt(stiffness-damping*damping);
      const decay=Math.exp(-damping*dt);
      const sine=decay*Math.sin(frequency*dt)/frequency;
      const cosine=decay*Math.cos(frequency*dt);
      uniforms.uSpring.value.set(stiffness,cosine+damping*sine,sine,cosine-damping*sine);
      const next = 1 - current;
      try {
        renderer.autoClear = false;
        uniforms.uReset.value = reset;
        uniforms.uDisplacement.value = targets[current].textures[0];
        uniforms.uVelocity.value = targets[current].textures[1];
        uniforms.uKick.value = kick;
        renderer.setRenderTarget(targets[next]);
        quad.render(renderer);
        current = next;
        reset = false;
      } finally {
        renderer.setRenderTarget(previous, face, level);
        renderer.autoClear = autoClear;
      }
      return targets[current].textures;
    },
    dispose() {
      homes.dispose();
      for (const target of targets) target.dispose();
      material.dispose();
      quad.dispose();
    },
  };
}
