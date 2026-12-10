/**
 * Decision: use native WebGL2, not three.js. Task 3 consumes the raw context;
 * explicit framebuffer/texture ownership gives it direct control of float
 * ping-pong simulation without reconciling a second renderer's state cache.
 * No new dependency is needed. Scene colours are linear; only the final pass
 * tone maps and encodes sRGB. The spike is a look reference, not a resource model.
 */
import type { QualitySettings } from "./quality";

const VERTEX = `#version 300 es
precision highp float;
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
const PREFILTER = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 colour;
uniform sampler2D source;
uniform vec2 texel;
uniform float threshold;
void main() {
  vec3 c = (texture(source, uv + texel * vec2(-1,-1)).rgb
          + texture(source, uv + texel * vec2( 1,-1)).rgb
          + texture(source, uv + texel * vec2(-1, 1)).rgb
          + texture(source, uv + texel * vec2( 1, 1)).rgb) * 0.25;
  float brightness = max(c.r, max(c.g, c.b));
  float knee = 0.3;
  float soft = clamp(brightness - threshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee);
  float contribution = max(brightness - threshold, soft) / max(brightness, 0.00001);
  colour = vec4(c * (threshold > 0.0 ? contribution : 1.0), 1.0);
}`;
const BLUR = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 colour;
uniform sampler2D source;
uniform vec2 direction;
void main() {
  vec3 c = texture(source, uv).rgb * 0.2270270270;
  c += (texture(source, uv + direction * 1.3846153846).rgb
      + texture(source, uv - direction * 1.3846153846).rgb) * 0.3162162162;
  c += (texture(source, uv + direction * 3.2307692308).rgb
      + texture(source, uv - direction * 3.2307692308).rgb) * 0.0702702703;
  colour = vec4(c, 1.0);
}`;
const COMPOSITE = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 colour;
uniform sampler2D source, bloom0, bloom1, bloom2;
uniform vec2 resolution;
uniform float time, bloomMix;
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
vec3 srgb(vec3 x) {
  return mix(1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, 12.92 * x,
             lessThanEqual(x, vec3(0.0031308)));
}
void main() {
  vec2 p = uv - 0.5;
  float r = dot(p, p);
  // Subpixel at the edges, independent of framebuffer resolution.
  vec2 aberration = p * r * 1.2 / resolution;
  vec3 c = vec3(texture(source, uv + aberration).r,
                texture(source, uv).g, texture(source, uv - aberration).b);
  c += bloomMix * (texture(bloom0, uv).rgb * 0.20
                + texture(bloom1, uv).rgb * 0.16
                + texture(bloom2, uv).rgb * 0.12);
  c *= 1.0 - 0.55 * r;
  c = srgb(aces(c * 1.1));
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + mod(time, 100.0) * 31.0,
                                          vec2(0.06711056, 0.00583715)))) - 0.5;
  colour = vec4(clamp(c + grain / 255.0, 0.0, 1.0), 1.0);
}`;

type Program = { handle: WebGLProgram; uniforms: Map<string, WebGLUniformLocation | null> };
type Target = { framebuffer: WebGLFramebuffer; texture: WebGLTexture; w: number; h: number };

function required<T>(value: T | null): T {
  if (value === null) throw new Error("Unable to allocate a WebGL resource");
  return value;
}

function program(gl: WebGL2RenderingContext, fragment: string): Program {
  const shaders: WebGLShader[] = [];
  const handle = required(gl.createProgram());
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = required(gl.createShader(type));
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(shader) || "Post-processing shader compilation failed");
      }
      gl.attachShader(handle, shader);
    }
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(handle) || "Post-processing program link failed");
    }
    return { handle, uniforms: new Map() };
  } catch (error) {
    gl.deleteProgram(handle);
    throw error;
  } finally {
    for (const shader of shaders) gl.deleteShader(shader);
  }
}

function targets(gl: WebGL2RenderingContext, w: number, h: number, format: number, samples: number, bloom: boolean) {
  const textures: WebGLTexture[] = [];
  const framebuffers: WebGLFramebuffer[] = [];
  const renderbuffers: WebGLRenderbuffer[] = [];
  const dispose = () => {
    textures.forEach((t) => gl.deleteTexture(t));
    framebuffers.forEach((f) => gl.deleteFramebuffer(f));
    renderbuffers.forEach((r) => gl.deleteRenderbuffer(r));
  };
  const framebuffer = () => {
    const f = required(gl.createFramebuffer());
    framebuffers.push(f);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    return f;
  };
  const check = () => {
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error("Incomplete post-processing framebuffer");
    }
  };
  const attachment = (point: number, internalFormat: number, count: number) => {
    const r = required(gl.createRenderbuffer());
    renderbuffers.push(r);
    gl.bindRenderbuffer(gl.RENDERBUFFER, r);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, count, internalFormat, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, point, gl.RENDERBUFFER, r);
  };
  const target = (width: number, height: number): Target => {
    const t = required(gl.createTexture());
    textures.push(t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const f = framebuffer();
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    check();
    return { framebuffer: f, texture: t, w: width, h: height };
  };
  try {
    const scene = target(w, h);
    const draw = samples > 0 ? framebuffer() : scene.framebuffer;
    if (samples > 0) attachment(gl.COLOR_ATTACHMENT0, format, samples);
    attachment(gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24, samples);
    check();
    const levels: [Target, Target][] = [];
    if (bloom) {
      for (const divisor of [4, 8, 16]) {
        const bw = Math.max(1, Math.floor(w / divisor));
        const bh = Math.max(1, Math.floor(h / divisor));
        levels.push([target(bw, bh), target(bw, bh)]);
      }
    }
    return { scene, draw, levels, samples, dispose };
  } catch (error) {
    dispose();
    throw error;
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
}

export function createPostFX(gl: WebGL2RenderingContext) {
  const programs: Program[] = [];
  let vao: WebGLVertexArrayObject | null = null;
  let resources: ReturnType<typeof targets> | null = null;
  let width = 0, height = 0;
  let wantsBloom = false, wantsMSAA = false, bloomMix = 0;
  const floatSupported = !!gl.getExtension("EXT_color_buffer_float");
  // RGBA16F is linearly filterable in WebGL2; RGBA32F would need an extension.
  const formats = floatSupported ? [gl.RGBA16F, gl.RGBA8] : [gl.RGBA8];
  const dispose = () => {
    resources?.dispose();
    resources = null;
    programs.forEach((p) => gl.deleteProgram(p.handle));
    gl.deleteVertexArray(vao);
  };
  try {
    for (const source of [PREFILTER, BLUR, COMPOSITE]) programs.push(program(gl, source));
    vao = required(gl.createVertexArray());
  } catch (error) {
    dispose();
    throw error;
  }
  const [prefilter, blur, composite] = programs;
  const uniform = (p: Program, name: string) => {
    if (!p.uniforms.has(name)) p.uniforms.set(name, gl.getUniformLocation(p.handle, name));
    return p.uniforms.get(name)!;
  };
  const texture = (p: Program, name: string, t: WebGLTexture, unit: number) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindSampler(unit, null);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(uniform(p, name), unit);
  };
  const pass = (p: Program, target: Target | null) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
    gl.viewport(0, 0, target?.w ?? width, target?.h ?? height);
    gl.useProgram(p.handle);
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
    gl.depthMask(true);
  };

  return {
    resize(w: number, h: number, settings: QualitySettings) {
      wantsBloom = settings.bloom;
      const needsBloom = wantsBloom || bloomMix > 0;
      if (resources && w === width && h === height && settings.msaa === wantsMSAA
          && (!needsBloom || resources.levels.length > 0)) return;
      let replacement: ReturnType<typeof targets> | null = null;
      for (const format of formats) {
        // MAX_SAMPLES alone is insufficient: colour and depth must both support
        // the chosen count. Prefer 4x, then 2x, then a single-sample target.
        const colourSamples = Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) as Int32Array);
        const depthSamples = Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, gl.SAMPLES) as Int32Array);
        const count = settings.msaa ? [4, 2].find((n) => colourSamples.includes(n) && depthSamples.includes(n)) ?? 0 : 0;
        for (const samples of count ? [count, 0] : [0]) {
          try {
            replacement = targets(gl, w, h, format, samples, needsBloom);
            break;
          } catch (error) {
            if (gl.isContextLost()) throw error;
          }
        }
        if (replacement) break;
      }
      if (!replacement) throw new Error("No usable post-processing render target");
      // Allocate and validate the entire new chain before releasing the old one.
      resources?.dispose();
      resources = replacement;
      width = w;
      height = h;
      wantsMSAA = settings.msaa;
    },
    begin() {
      if (!resources) throw new Error("Post-processing targets have not been sized");
      resetState();
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, resources.draw);
      gl.viewport(0, 0, width, height);
      gl.clearColor(0.0006, 0.0008, 0.0014, 1);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    },
    render(dt: number, time: number) {
      if (!resources) return;
      resetState();
      gl.bindVertexArray(vao);
      if (resources.samples > 0) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, resources.draw);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resources.scene.framebuffer);
        gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }
      bloomMix = wantsBloom ? Math.min(1, bloomMix + dt / 0.4) : Math.max(0, bloomMix - dt / 0.4);
      if (bloomMix > 0) {
        let source = resources.scene;
        for (const [a, b] of resources.levels) {
          pass(prefilter, a);
          texture(prefilter, "source", source.texture, 0);
          gl.uniform2f(uniform(prefilter, "texel"), 1 / source.w, 1 / source.h);
          gl.uniform1f(uniform(prefilter, "threshold"), source === resources.scene ? 0.65 : 0);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          pass(blur, b);
          texture(blur, "source", a.texture, 0);
          gl.uniform2f(uniform(blur, "direction"), 1 / a.w, 0);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          pass(blur, a);
          texture(blur, "source", b.texture, 0);
          gl.uniform2f(uniform(blur, "direction"), 0, 1 / a.h);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          source = a;
        }
      }
      pass(composite, null);
      texture(composite, "source", resources.scene.texture, 0);
      for (let i = 0; i < 3; i++) {
        texture(composite, `bloom${i}`, resources.levels[i]?.[0].texture ?? resources.scene.texture, i + 1);
      }
      gl.uniform2f(uniform(composite, "resolution"), width, height);
      gl.uniform1f(uniform(composite, "time"), time);
      gl.uniform1f(uniform(composite, "bloomMix"), bloomMix);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // Leave no sampled render target attached to a texture unit for the next
      // scene/simulation pass. Scene.draw owns its program, VAO and render state.
      for (let i = 0; i < 4; i++) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(null);
      gl.useProgram(null);
    },
    dispose,
  };
}
