/** GPU-only integration: two RGBA32F position/velocity MRTs alternate each step.
 * CPU arrays are immutable target descriptions, never the simulated particles.
 * Target uploads/morph retargeting are infrequent; step/draw allocate no arrays
 * and perform no readback. Scene.update may change framebuffer/viewport;
 * Scene.draw uses the framebuffer/viewport already bound by createRenderer.
 */
export type ParticleTarget = "name" | "terrain";
export interface ParticleForce {
  pos: [number, number, number];
  /** Continuous radial acceleration (positive attracts), and XY circulation. */
  attract: number;
  swirl: number;
  /** Outward velocity kick, consumed once by the next positive-duration step. */
  impulse: number;
}
export interface ParticleField {
  setTargets(name: ParticleTarget, data: Float32Array): void;
  morph(to: ParticleTarget, seconds: number): void;
  setForce(f: ParticleForce): void;
  step(dt: number): void;
  draw(viewProj: Float32Array, brightness?: number): void;
  dispose(): void;
}

const FULLSCREEN = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
const SIMULATE = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D positions, velocities, origin, destination;
uniform float dt, blend, attract, swirl, impulse;
uniform vec3 forcePosition;
layout(location = 0) out vec4 nextPosition;
layout(location = 1) out vec4 nextVelocity;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  vec3 p = texelFetch(positions, cell, 0).xyz;
  vec3 v = texelFetch(velocities, cell, 0).xyz;
  vec3 target = mix(texelFetch(origin, cell, 0).xyz,
                    texelFetch(destination, cell, 0).xyz, blend);
  vec3 radial = p - forcePosition;
  float distanceSquared = dot(radial, radial);
  vec3 direction = radial / max(sqrt(distanceSquared), 0.001);
  float falloff = 1.0 / (1.0 + 4.0 * distanceSquared);
  v += (dt * (-attract * direction + swirl * vec3(-direction.y, direction.x, 0.0))
        + impulse * direction) * falloff;
  // Analytic critically damped spring: stable at the capped 1/30 s, including
  // target changes. It returns disturbed particles without an Euler overshoot.
  const float omega = 14.0;
  vec3 offset = p - target;
  vec3 term = v + omega * offset;
  float decay = exp(-omega * dt);
  nextPosition = vec4(target + (offset + term * dt) * decay, 1.0);
  nextVelocity = vec4((v - omega * term * dt) * decay, 0.0);
}`;
const POINTS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D positions;
uniform int textureWidth;
uniform mat4 viewProj;
flat out float gold;
void main() {
  ivec2 cell = ivec2(gl_VertexID % textureWidth, gl_VertexID / textureWidth);
  gl_Position = viewProj * vec4(texelFetch(positions, cell, 0).xyz, 1.0);
  gl_PointSize = 1.5;
  gold = gl_VertexID % 23 == 0 ? 1.0 : 0.0;
}`;
const COLOUR = `#version 300 es
precision highp float;
flat in float gold;
uniform float opacity;
out vec4 colour;
void main() {
  float r = length(gl_PointCoord - 0.5);
  float coverage = 1.0 - smoothstep(0.25, 0.5, r);
  colour = vec4(mix(vec3(0.61, 0.72, 0.86), vec3(0.83, 0.65, 0.38), gold), opacity * coverage);
}`;

type Program = { handle: WebGLProgram; uniforms: Record<string, WebGLUniformLocation | null> };
type State = { framebuffer: WebGLFramebuffer; position: WebGLTexture; velocity: WebGLTexture };
const readers = new WeakMap<ParticleField, () => { positions: Float32Array; velocities: Float32Array }>();

/** Explicit, synchronous diagnostic readback. Never called by the render loop.
 * Packed xyz for ALL particles, directly from the current GPU framebuffer. */
export function readParticleState(field: ParticleField) {
  const read = readers.get(field);
  if (!read) throw new Error("Particle field is disposed or not owned by this module");
  return read();
}

function required<T>(resource: T | null): T {
  if (resource === null) throw new Error("Unable to allocate a particle resource");
  return resource;
}

function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string, uniforms: string[]): Program {
  const handle = required(gl.createProgram());
  const shaders: WebGLShader[] = [];
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = required(gl.createShader(type));
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || "Particle shader failed");
      gl.attachShader(handle, shader);
    }
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(handle) || "Particle program failed");
    return { handle, uniforms: Object.fromEntries(uniforms.map((name) => [name, gl.getUniformLocation(handle, name)])) };
  } catch (error) {
    gl.deleteProgram(handle);
    throw error;
  } finally {
    shaders.forEach((shader) => gl.deleteShader(shader));
  }
}

export function createParticles(gl: WebGL2RenderingContext, count: number): ParticleField {
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError("Particle count must be a positive integer");
  const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  if (count > maxSize * maxSize) throw new RangeError("Particle count exceeds the texture size limit");
  const width = Math.min(maxSize, 2 ** Math.ceil(Math.log2(Math.sqrt(count))));
  const height = Math.ceil(count / width);
  const length = width * height * 4;
  const targets: Partial<Record<ParticleTarget, Float32Array>> = {};
  let origin = new Float32Array(length);
  let target: ParticleTarget = "name";
  let elapsed = 0, duration = 0, initialized = false, disposed = false;
  let force: ParticleForce = { pos: [0, 0, 0], attract: 0, swirl: 0, impulse: 0 };
  let current = 0;
  const blend = () => {
    const t = duration === 0 ? 1 : Math.min(1, elapsed / duration);
    return t * t * (3 - 2 * t);
  };
  const mixedTarget = () => {
    const result = new Float32Array(length);
    const to = targets[target];
    const amount = blend();
    for (let i = 0; i < length; i++) result[i] = origin[i] + ((to?.[i] ?? 0) - origin[i]) * amount;
    return result;
  };
  const assertLive = () => {
    if (disposed) throw new Error("Particle field is disposed");
  };
  const resetState = () => {
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.disable(gl.SAMPLE_COVERAGE);
    gl.colorMask(true, true, true, true);
  };
  const unbindTextures = () => {
    for (let i = 0; i < 4; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.activeTexture(gl.TEXTURE0);
  };
  const upload = (texture: WebGLTexture, data: Float32Array) => {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.FLOAT, data);
    gl.bindTexture(gl.TEXTURE_2D, null);
  };

  function allocate() {
    // Float renderability is essential to simulation; an RGBA8 fallback would
    // silently quantize positions/velocities. Let the host select static mode.
    if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("Float particle render targets are unavailable");
    const previousDraw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const previousRead = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const textures: WebGLTexture[] = [], framebuffers: WebGLFramebuffer[] = [], programs: Program[] = [];
    let vao: WebGLVertexArrayObject | null = null;
    const dispose = () => {
      textures.forEach((texture) => gl.deleteTexture(texture));
      framebuffers.forEach((framebuffer) => gl.deleteFramebuffer(framebuffer));
      programs.forEach((program) => gl.deleteProgram(program.handle));
      gl.deleteVertexArray(vao);
    };
    const texture = () => {
      const texture = required(gl.createTexture());
      textures.push(texture);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return texture;
    };
    try {
      const simulation = compile(gl, FULLSCREEN, SIMULATE,
        ["positions", "velocities", "origin", "destination", "dt", "blend", "forcePosition", "attract", "swirl", "impulse"]);
      programs.push(simulation);
      const points = compile(gl, POINTS, COLOUR, ["positions", "textureWidth", "viewProj", "opacity"]);
      programs.push(points);
      vao = required(gl.createVertexArray());
      const states: State[] = [];
      const seed = mixedTarget();
      const zero = new Float32Array(4);
      resetState();
      for (let i = 0; i < 2; i++) {
        const position = texture(), velocity = texture();
        const framebuffer = required(gl.createFramebuffer());
        framebuffers.push(framebuffer);
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, position, 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, velocity, 0);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("Incomplete particle framebuffer");
        upload(position, seed);
        gl.clearBufferfv(gl.COLOR, 1, zero);
        states.push({ framebuffer, position, velocity });
      }
      const name = texture(), terrain = texture(), source = texture();
      upload(name, targets.name ?? origin);
      upload(terrain, targets.terrain ?? origin);
      upload(source, origin);
      current = 0;
      return { simulation, points, vao, states, name, terrain, source, dispose };
    } catch (error) {
      dispose();
      throw error;
    } finally {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, previousDraw);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previousRead);
      unbindTextures();
    }
  }
  let gpu: ReturnType<typeof allocate> | null = null;
  const ensure = () => {
    assertLive();
    if (gl.isContextLost()) throw new Error("Particle context is lost");
    if (!gpu) gpu = allocate();
    return gpu;
  };
  const contextLost = () => {
    gpu?.dispose();
    gpu = null;
    // The GPU state no longer exists. Reconstruct the current target blend on
    // restore, retaining the destination and morph clock (not replaying intro).
  };
  const sample = (program: Program, name: string, texture: WebGLTexture, unit: number) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindSampler(unit, null);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(program.uniforms[name], unit);
  };
  // Fail at construction, so a host can select fallback before starting its RAF.
  ensure();
  gl.canvas.addEventListener("webglcontextlost", contextLost);

  const field: ParticleField = {
    setTargets(name, data) {
      assertLive();
      if (name !== "name" && name !== "terrain") throw new TypeError("Unknown particle target");
      if (data.length !== count * 3) throw new RangeError("Targets must contain exactly count * 3 xyz values");
      const packed = new Float32Array(length);
      for (let i = 0; i < count; i++) {
        for (let axis = 0; axis < 3; axis++) {
          const value = data[i * 3 + axis];
          if (!Number.isFinite(value)) throw new TypeError("Particle targets must be finite");
          packed[i * 4 + axis] = value;
        }
      }
      targets[name] = packed;
      if (!initialized) {
        origin = packed.slice();
        target = name;
        initialized = true;
        const resources = ensure();
        upload(resources.source, origin);
        for (const state of resources.states) upload(state.position, packed);
      }
      upload(ensure()[name], packed);
    },
    morph(to, seconds) {
      assertLive();
      if (!targets[to]) throw new Error("Set the destination targets before morphing");
      if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError("Morph duration must be finite and non-negative");
      // Snapshot the current *target*, not simulated positions. Retargeting in
      // mid-flight preserves particle position/velocity and the spring's input.
      origin = mixedTarget();
      target = to;
      elapsed = 0;
      duration = seconds;
      upload(ensure().source, origin);
    },
    setForce(f) {
      assertLive();
      if (f.pos.length !== 3 || ![...f.pos, f.attract, f.swirl, f.impulse].every(Number.isFinite)) {
        throw new TypeError("Particle force must contain finite xyz and strengths");
      }
      // Bound external input before it reaches a float shader. A repeated input
      // replaces the pending impulse; it cannot accumulate an unbounded queue.
      const bound = (n: number) => Math.max(-100, Math.min(100, n));
      force = { pos: [...f.pos], attract: bound(f.attract), swirl: bound(f.swirl), impulse: bound(f.impulse) };
    },
    step(dt) {
      assertLive();
      if (!initialized || !Number.isFinite(dt) || dt <= 0) return;
      const seconds = Math.min(dt, 1 / 30);
      const resources = ensure();
      elapsed = Math.min(duration, elapsed + seconds);
      const from = resources.states[current], to = resources.states[1 - current];
      resetState();
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.framebuffer);
      gl.viewport(0, 0, width, height);
      gl.useProgram(resources.simulation.handle);
      gl.bindVertexArray(resources.vao);
      sample(resources.simulation, "positions", from.position, 0);
      sample(resources.simulation, "velocities", from.velocity, 1);
      sample(resources.simulation, "origin", resources.source, 2);
      sample(resources.simulation, "destination", resources[target], 3);
      const uniforms = resources.simulation.uniforms;
      gl.uniform1f(uniforms.dt, seconds);
      gl.uniform1f(uniforms.blend, blend());
      gl.uniform3f(uniforms.forcePosition, force.pos[0], force.pos[1], force.pos[2]);
      gl.uniform1f(uniforms.attract, force.attract);
      gl.uniform1f(uniforms.swirl, force.swirl);
      gl.uniform1f(uniforms.impulse, force.impulse);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      force.impulse = 0;
      current = 1 - current;
      unbindTextures(); // No attachment remains sampled by the next pass.
    },
    draw(viewProj, brightness = 1) {
      assertLive();
      if (!initialized) return;
      if (viewProj.length !== 16) throw new RangeError("viewProj must contain 16 values");
      const resources = ensure();
      resetState();
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      gl.useProgram(resources.points.handle);
      gl.bindVertexArray(resources.vao);
      sample(resources.points, "positions", resources.states[current].position, 0);
      gl.uniform1i(resources.points.uniforms.textureWidth, width);
      gl.uniformMatrix4fv(resources.points.uniforms.viewProj, false, viewProj);
      gl.uniform1f(resources.points.uniforms.opacity, Math.min(0.65, 28_000 / count)*brightness);
      gl.drawArrays(gl.POINTS, 0, count);
      unbindTextures();
      gl.depthMask(true);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      gl.canvas.removeEventListener("webglcontextlost", contextLost);
      gpu?.dispose();
      gpu = null;
      delete targets.name;
      delete targets.terrain;
      origin = new Float32Array(0);
      readers.delete(field);
    },
  };
  readers.set(field, () => {
    const resources = ensure();
    const previous = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const buffer = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null;
    const pack = [gl.PACK_ALIGNMENT, gl.PACK_ROW_LENGTH, gl.PACK_SKIP_PIXELS, gl.PACK_SKIP_ROWS];
    const saved = pack.map((parameter) => gl.getParameter(parameter) as number);
    try {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      pack.forEach((parameter, index) => gl.pixelStorei(parameter, index === 0 ? 4 : 0));
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, resources.states[current].framebuffer);
      const read = (attachment: number) => {
        gl.readBuffer(attachment);
        const rgba = new Float32Array(length), xyz = new Float32Array(count * 3);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, rgba);
        for (let i = 0; i < count; i++) {
          xyz[i * 3] = rgba[i * 4];
          xyz[i * 3 + 1] = rgba[i * 4 + 1];
          xyz[i * 3 + 2] = rgba[i * 4 + 2];
        }
        return xyz;
      };
      return { positions: read(gl.COLOR_ATTACHMENT0), velocities: read(gl.COLOR_ATTACHMENT1) };
    } finally {
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previous);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      pack.forEach((parameter, index) => gl.pixelStorei(parameter, saved[index]));
    }
  });
  return field;
}
