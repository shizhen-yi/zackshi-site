import { expect, test, vi } from "vitest";
import { createParticles, readParticleState } from "../../world/core/particles";

// Contract/resource tests only. This records WebGL commands; it does NOT model
// shader physics. Numerical convergence belongs to the browser readback tests.
function context() {
  const canvas = new EventTarget();
  let serial = 0;
  const live = new Set<object>();
  const create = () => { const object = { id: ++serial }; live.add(object); return object; };
  const remove = (object: object) => { live.delete(object); };
  const gl = {
    canvas,
    MAX_TEXTURE_SIZE: 1, FRAMEBUFFER: 2, DRAW_FRAMEBUFFER: 3, READ_FRAMEBUFFER: 4,
    DRAW_FRAMEBUFFER_BINDING: 5, READ_FRAMEBUFFER_BINDING: 6, FRAMEBUFFER_COMPLETE: 7,
    COLOR_ATTACHMENT0: 8, COLOR_ATTACHMENT1: 9, COMPILE_STATUS: 10, LINK_STATUS: 11,
    TEXTURE0: 12, RGBA32F: 13, TRIANGLES: 14, POINTS: 15,
    getParameter: vi.fn((key: number) => key === 1 ? 4096 : null),
    getExtension: vi.fn(() => ({})), isContextLost: vi.fn(() => false),
    createProgram: vi.fn(create), createShader: vi.fn(create), createTexture: vi.fn(create),
    createFramebuffer: vi.fn(create), createVertexArray: vi.fn(create),
    deleteProgram: vi.fn(remove), deleteShader: vi.fn(remove), deleteTexture: vi.fn(remove),
    deleteFramebuffer: vi.fn(remove), deleteVertexArray: vi.fn(remove),
    shaderSource: vi.fn(), compileShader: vi.fn(), attachShader: vi.fn(), linkProgram: vi.fn(),
    getShaderParameter: vi.fn(() => true), getProgramParameter: vi.fn(() => true),
    getUniformLocation: vi.fn((_program: unknown, name: string) => name),
    checkFramebufferStatus: vi.fn(() => 7),
    bindFramebuffer: vi.fn(), framebufferTexture2D: vi.fn(), drawBuffers: vi.fn(),
    activeTexture: vi.fn(), bindTexture: vi.fn(), bindSampler: vi.fn(),
    texStorage2D: vi.fn(), texParameteri: vi.fn(), texSubImage2D: vi.fn(),
    clearBufferfv: vi.fn(), bindBuffer: vi.fn(), pixelStorei: vi.fn(),
    enable: vi.fn(), disable: vi.fn(), colorMask: vi.fn(), depthMask: vi.fn(),
    blendEquation: vi.fn(), blendFunc: vi.fn(),
    useProgram: vi.fn(), bindVertexArray: vi.fn(), viewport: vi.fn(),
    uniform1i: vi.fn(), uniform1f: vi.fn(), uniform3f: vi.fn(), uniformMatrix4fv: vi.fn(),
    drawArrays: vi.fn(),
  };
  return { gl, webgl: gl as unknown as WebGL2RenderingContext, live };
}

test("the internal dt cap and impulse consumption do not depend on renderer safety", () => {
  const { gl, webgl } = context();
  const field = createParticles(webgl, 17); // Also exercises a padded texture.
  field.setTargets("name", new Float32Array(51));
  field.setForce({ pos: [0, 0, 0], attract: 1, swirl: 2, impulse: 3 });
  for (const dt of [0, -1, NaN, Infinity]) field.step(dt);
  expect(gl.drawArrays).not.toHaveBeenCalled();
  field.step(10);
  expect(gl.uniform1f).toHaveBeenCalledWith("dt", 1 / 30);
  expect(gl.uniform1f).toHaveBeenCalledWith("impulse", 3);
  gl.uniform1f.mockClear();
  field.step(1 / 60);
  expect(gl.uniform1f).toHaveBeenCalledWith("impulse", 0);
  expect(gl.uniform1f).toHaveBeenCalledWith("attract", 1);
  expect(gl.uniform1f).toHaveBeenCalledWith("swirl", 2);
  field.dispose();
});

test("morphs and target replacement never upload over simulated positions", () => {
  const { gl, webgl } = context();
  const field = createParticles(webgl, 17);
  field.setTargets("name", new Float32Array(51));
  field.setTargets("terrain", new Float32Array(51).fill(1));
  const calls = gl.texSubImage2D.mock.calls.length;
  field.morph("terrain", 1);
  field.step(1 / 30);
  field.morph("name", 2); // Mid-flight interruption keeps current state/velocity.
  field.setTargets("name", new Float32Array(51).fill(2));
  expect(gl.texSubImage2D.mock.calls.length - calls).toBe(3); // source, source, target only
  field.dispose();
});

test("draw uses the renderer target and has no GPU readback or resource allocation", () => {
  const { gl, webgl } = context();
  const field = createParticles(webgl, 524_288);
  field.setTargets("name", new Float32Array(524_288 * 3));
  gl.bindFramebuffer.mockClear();
  const created = gl.createTexture.mock.calls.length;
  const viewProj = new Float32Array(16);
  field.draw(viewProj);
  expect(gl.bindFramebuffer).not.toHaveBeenCalled();
  expect(gl.drawArrays).toHaveBeenCalledWith(gl.POINTS, 0, 524_288);
  expect(gl.uniformMatrix4fv).toHaveBeenCalledWith("viewProj", false, viewProj);
  expect(gl.createTexture.mock.calls.length).toBe(created);
  field.dispose();
});

test("invalid data is rejected before it can poison a GPU texture", () => {
  const { gl, webgl } = context();
  for (const count of [0, -1, 1.5, NaN, Infinity, 4096 * 4096 + 1]) {
    expect(() => createParticles(webgl, count)).toThrow();
  }
  const field = createParticles(webgl, 1);
  const uploads = gl.texSubImage2D.mock.calls.length;
  expect(() => field.setTargets("name", new Float32Array(2))).toThrow();
  expect(() => field.setTargets("name", new Float32Array([NaN, 0, 0]))).toThrow();
  expect(gl.texSubImage2D.mock.calls.length).toBe(uploads);
  expect(() => field.morph("terrain", 1)).toThrow();
  field.setTargets("name", new Float32Array(3));
  for (const duration of [-1, NaN, Infinity]) expect(() => field.morph("name", duration)).toThrow();
  expect(() => field.setForce({ pos: [0, NaN, 0], attract: 0, swirl: 0, impulse: 0 })).toThrow();
  field.dispose();
});

test("missing float support and incomplete FBOs fail cleanly instead of quantizing simulation", () => {
  const unsupported = context();
  unsupported.gl.getExtension.mockReturnValue(null as unknown as object);
  expect(() => createParticles(unsupported.webgl, 17)).toThrow(/Float/);
  expect(unsupported.live.size).toBe(0);
  const incomplete = context();
  incomplete.gl.checkFramebufferStatus.mockReturnValue(0);
  expect(() => createParticles(incomplete.webgl, 17)).toThrow(/framebuffer/);
  expect(incomplete.live.size).toBe(0);
});

test("loss rebuilds GPU resources while preserving destination and morph progress", () => {
  const { gl, webgl, live } = context();
  const field = createParticles(webgl, 17);
  field.setTargets("name", new Float32Array(51));
  field.setTargets("terrain", new Float32Array(51).fill(1));
  field.morph("terrain", 2);
  field.step(1 / 30);
  const resourceCount = live.size;
  gl.canvas.dispatchEvent(new Event("webglcontextlost"));
  expect(live.size).toBe(0);
  gl.uniform1f.mockClear();
  field.setTargets("terrain", new Float32Array(51).fill(2));
  field.step(1 / 30);
  const t = (2 / 30) / 2;
  expect(gl.uniform1f).toHaveBeenCalledWith("blend", t * t * (3 - 2 * t));
  expect(live.size).toBe(resourceCount);
  field.dispose();
  expect(live.size).toBe(0);
});

test("disposal is idempotent and removes the context listener and diagnostic reader", () => {
  const { gl, webgl, live } = context();
  const removeListener = vi.spyOn(gl.canvas, "removeEventListener");
  const field = createParticles(webgl, 1);
  field.dispose();
  field.dispose();
  expect(live.size).toBe(0);
  expect(removeListener).toHaveBeenCalledTimes(1);
  expect(() => field.step(1 / 60)).toThrow(/disposed/);
  expect(() => readParticleState(field)).toThrow(/disposed/);
});
