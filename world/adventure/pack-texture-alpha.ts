// Ground photo maps share UVs and mip dimensions with surface properties.
// Their unused alpha carries those values with the photo sampler at render time.
export type AlphaCopy = {
  target: WebGLTexture;
  source: WebGLTexture;
  width: number;
  height: number;
  channel: 0 | 1;
};

const VERTEX_SOURCE = `#version 300 es
void main() {
  vec2 p = gl_VertexID == 1 ? vec2(3.0, -1.0) :
           gl_VertexID == 2 ? vec2(-1.0, 3.0) : vec2(-1.0, -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAGMENT_SOURCE = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uPackSource;
uniform int uPackMip;
uniform int uPackChannel;
out vec4 outColor;
void main() {
  ivec2 texel = ivec2(gl_FragCoord.xy);
  vec4 sampleValue = texelFetch(uPackSource, texel, uPackMip);
  float channelValue = uPackChannel == 0 ? sampleValue.r : sampleValue.g;
  outColor = vec4(0.0, 0.0, 0.0, channelValue);
}`;

function queueShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

function queueProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vertex = queueShader(gl, gl.VERTEX_SHADER, VERTEX_SOURCE);
  const fragment = queueShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SOURCE);
  if (!vertex || !fragment) {
    if (vertex) gl.deleteShader(vertex);
    if (fragment) gl.deleteShader(fragment);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    return null;
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  return program;
}

function drawTextureAlpha(gl: WebGL2RenderingContext, copy: AlphaCopy, resources: {
  program: WebGLProgram; framebuffer: WebGLFramebuffer; vao: WebGLVertexArrayObject;
  source: WebGLUniformLocation; mip: WebGLUniformLocation; channel: WebGLUniformLocation;
}) {
  const {program, framebuffer, vao, source, mip, channel} = resources;
  // Restore precisely the state touched between composer frames so Three's
  // cached bindings continue to describe the context.
  const drawTarget = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
  const originalProgram = gl.getParameter(gl.CURRENT_PROGRAM);
  const originalVao = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
  const originalUnit = gl.getParameter(gl.ACTIVE_TEXTURE);
  const viewport: Int32Array = gl.getParameter(gl.VIEWPORT);
  const mask: boolean[] = gl.getParameter(gl.COLOR_WRITEMASK);
  gl.activeTexture(gl.TEXTURE0);
  const originalTexture = gl.getParameter(gl.TEXTURE_BINDING_2D);
  const originalSampler = gl.getParameter(gl.SAMPLER_BINDING);
  const caps = [gl.BLEND, gl.CULL_FACE, gl.DEPTH_TEST, gl.DITHER, gl.RASTERIZER_DISCARD,
    gl.SAMPLE_ALPHA_TO_COVERAGE, gl.SAMPLE_COVERAGE, gl.SCISSOR_TEST, gl.STENCIL_TEST];
  const enabled = caps.filter(cap => gl.isEnabled(cap));
  try {
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
    gl.bindSampler(0, null);
    gl.colorMask(false, false, false, true);
    for (const cap of enabled) gl.disable(cap);
    gl.uniform1i(source, 0);
    gl.bindTexture(gl.TEXTURE_2D, copy.source);
    gl.uniform1i(channel, copy.channel);
    const levels = 1 + Math.floor(Math.log2(Math.max(copy.width, copy.height)));
    for (let level = 0; level < levels; level++) {
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, copy.target, level);
      if (gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false;
      gl.viewport(0, 0, Math.max(1, copy.width >> level), Math.max(1, copy.height >> level));
      gl.uniform1i(mip, level);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    return !gl.isContextLost();
  } finally {
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawTarget);
    gl.bindVertexArray(originalVao);
    gl.useProgram(originalProgram);
    gl.bindTexture(gl.TEXTURE_2D, originalTexture);
    gl.bindSampler(0, originalSampler);
    gl.activeTexture(originalUnit);
    gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
    gl.colorMask(mask[0], mask[1], mask[2], mask[3]);
    for (const cap of enabled) gl.enable(cap);
  }
}

export type TextureAlphaPacker = NonNullable<ReturnType<typeof createTextureAlphaPacker>>;
export type TextureAlphaProgress = 'pending' | 'packed' | 'original';

/** Queue the link while full-size textures stream, then copy one texture per frame. */
export function createTextureAlphaPacker(context: WebGLRenderingContext | WebGL2RenderingContext) {
  if (!('createVertexArray' in context) || context.isContextLost()) return undefined;
  const gl = context;
  const program = queueProgram(gl);
  if (!program) return undefined;
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const framebuffer = gl.createFramebuffer();
  const vao = gl.createVertexArray();
  if (!framebuffer || !vao) {
    gl.deleteFramebuffer(framebuffer);
    gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
    return undefined;
  }

  let uniforms: {source: WebGLUniformLocation; mip: WebGLUniformLocation; channel: WebGLUniformLocation} | undefined;
  let next = 0;
  let disposed = false;
  let prepared: readonly AlphaCopy[] | undefined;
  function dispose() {
    if (disposed) return;
    disposed = true;
    gl.deleteFramebuffer(framebuffer);
    gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
  }

  return {
    advance(copies: readonly AlphaCopy[]): TextureAlphaProgress {
      if (disposed || gl.isContextLost() || !copies.length || copies.some(copy => copy.source === copy.target)) return 'original';
      if (!uniforms) {
        if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return 'pending';
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return 'original';
        const source = gl.getUniformLocation(program, 'uPackSource');
        const mip = gl.getUniformLocation(program, 'uPackMip');
        const channel = gl.getUniformLocation(program, 'uPackChannel');
        if (!source || !mip || !channel) return 'original';
        uniforms = {source, mip, channel};
      }
      // A replaced renderer allocation loses previously written alpha. Start
      // again on the current handles before the material uses any packed data.
      if (!prepared || prepared.length !== copies.length || !prepared.every((prior, index) => {
        const copy = copies[index];
        return copy.target === prior.target && copy.source === prior.source && copy.channel === prior.channel
          && copy.width === prior.width && copy.height === prior.height;
      })) {
        prepared = copies;
        next = 0;
      }
      if (next === copies.length) return 'packed';
      if (!drawTextureAlpha(gl, copies[next], {program, framebuffer, vao, ...uniforms})) return 'original';
      next++;
      return next === copies.length ? 'packed' : 'pending';
    },
    dispose,
  };
}
