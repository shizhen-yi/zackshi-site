import {describe, expect, it, vi} from 'vitest';
import {createTextureAlphaPacker, type AlphaCopy} from '../../world/adventure/pack-texture-alpha';

function fixture(framebufferStatus = 7) {
  let serial = 0;
  const make = (kind: string) => ({kind, id: ++serial});
  const gl = {
    DRAW_FRAMEBUFFER: 1,
    FRAMEBUFFER: 1,
    DRAW_FRAMEBUFFER_BINDING: 2,
    CURRENT_PROGRAM: 3,
    VERTEX_ARRAY_BINDING: 4,
    ACTIVE_TEXTURE: 5,
    VIEWPORT: 6,
    COLOR_WRITEMASK: 7,
    TEXTURE_BINDING_2D: 8,
    SAMPLER_BINDING: 9,
    TEXTURE0: 100,
    TEXTURE_2D: 101,
    FRAMEBUFFER_COMPLETE: 7,
    COLOR_ATTACHMENT0: 102,
    VERTEX_SHADER: 103,
    FRAGMENT_SHADER: 104,
    COMPILE_STATUS: 105,
    LINK_STATUS: 106,
    TRIANGLES: 107,
    BLEND: 108,
    CULL_FACE: 109,
    DEPTH_TEST: 110,
    DITHER: 111,
    RASTERIZER_DISCARD: 112,
    SAMPLE_ALPHA_TO_COVERAGE: 113,
    SAMPLE_COVERAGE: 114,
    SCISSOR_TEST: 115,
    STENCIL_TEST: 116,
    createShader: vi.fn((kind: number) => make(`shader-${kind}`)),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => true),
    deleteShader: vi.fn(),
    createProgram: vi.fn(() => make('program')),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn<(program: unknown, parameter: number) => boolean>(() => true),
    getExtension: vi.fn((): {COMPLETION_STATUS_KHR: number} | null => null),
    deleteProgram: vi.fn(),
    createFramebuffer: vi.fn(() => make('framebuffer')),
    createVertexArray: vi.fn(() => make('vao')),
    deleteFramebuffer: vi.fn(),
    deleteVertexArray: vi.fn(),
    isContextLost: vi.fn(() => false),
    isEnabled: vi.fn((cap: number) => cap === 108 || cap === 115),
    getParameter: vi.fn((key: number) => ({
      2: 'previous-draw-framebuffer',
      3: 'previous-program',
      4: 'previous-vao',
      5: 103,
      6: new Int32Array([2, 3, 640, 480]),
      7: [true, false, true, false],
      8: 'previous-texture',
      9: 'previous-sampler',
    }[key])),
    activeTexture: vi.fn(),
    bindTexture: vi.fn(),
    bindSampler: vi.fn(),
    useProgram: vi.fn(),
    bindVertexArray: vi.fn(),
    bindFramebuffer: vi.fn(),
    framebufferTexture2D: vi.fn(),
    checkFramebufferStatus: vi.fn(() => framebufferStatus),
    viewport: vi.fn(),
    uniform1i: vi.fn(),
    colorMask: vi.fn(),
    enable: vi.fn(),
    disable: vi.fn(),
    getUniformLocation: vi.fn((_program: unknown, name: string) => name),
    drawArrays: vi.fn(),
  };
  return {gl, webgl: gl as unknown as WebGL2RenderingContext};
}

function copies(): AlphaCopy[] {
  return [
    {source: {id: 'source-a'} as unknown as WebGLTexture, target: {id: 'target-a'} as unknown as WebGLTexture, width: 4, height: 2, channel: 0},
    {source: {id: 'source-b'} as unknown as WebGLTexture, target: {id: 'target-b'} as unknown as WebGLTexture, width: 8, height: 4, channel: 1},
  ];
}

describe('createTextureAlphaPacker', () => {
  it('draws one texture per advance, preserves each mip, and writes alpha only', () => {
    const {gl, webgl} = fixture();
    const packer = createTextureAlphaPacker(webgl)!;
    const inputs = copies();
    expect(gl.getShaderParameter).not.toHaveBeenCalled();
    expect(gl.getProgramParameter).not.toHaveBeenCalled();
    expect(packer.advance(inputs)).toBe('pending');
    expect(gl.drawArrays).toHaveBeenCalledTimes(3);
    expect(gl.deleteProgram).not.toHaveBeenCalled();
    expect(packer.advance(inputs)).toBe('packed');
    expect(packer.advance(inputs)).toBe('packed');
    packer.dispose();
    packer.dispose();

    expect(gl.drawArrays).toHaveBeenCalledTimes(7);
    expect(gl.framebufferTexture2D.mock.calls.map(call => call[4])).toEqual([0, 1, 2, 0, 1, 2, 3]);
    expect(gl.viewport.mock.calls.filter(call => call[0] === 0)).toEqual([
      [0, 0, 4, 2], [0, 0, 2, 1], [0, 0, 1, 1],
      [0, 0, 8, 4], [0, 0, 4, 2], [0, 0, 2, 1], [0, 0, 1, 1],
    ]);
    expect(gl.uniform1i.mock.calls.filter(call => call[0] === 'uPackChannel').map(call => call[1])).toEqual([0, 1]);
    expect(gl.uniform1i.mock.calls.filter(call => call[0] === 'uPackMip').map(call => call[1])).toEqual([0, 1, 2, 0, 1, 2, 3]);
    expect(gl.colorMask).toHaveBeenCalledWith(false, false, false, true);
    expect(gl.colorMask).toHaveBeenLastCalledWith(true, false, true, false);

    const fragment = gl.shaderSource.mock.calls.find(call => call[1].includes('uPackMip'))?.[1] as string;
    expect(fragment).toContain('texelFetch(uPackSource, texel, uPackMip)');
    expect(fragment).toContain('uPackChannel == 0 ? sampleValue.r : sampleValue.g');
    expect(fragment).toContain('outColor = vec4(0.0, 0.0, 0.0, channelValue)');
    expect(gl.disable).toHaveBeenCalledWith(gl.BLEND);
    expect(gl.disable).toHaveBeenCalledWith(gl.SCISSOR_TEST);
    expect(gl.enable).toHaveBeenCalledWith(gl.BLEND);
    expect(gl.enable).toHaveBeenCalledWith(gl.SCISSOR_TEST);
    expect(gl.bindFramebuffer).toHaveBeenLastCalledWith(gl.DRAW_FRAMEBUFFER, 'previous-draw-framebuffer');
    expect(gl.bindVertexArray).toHaveBeenLastCalledWith('previous-vao');
    expect(gl.useProgram).toHaveBeenLastCalledWith('previous-program');
    expect(gl.bindTexture).toHaveBeenLastCalledWith(gl.TEXTURE_2D, 'previous-texture');
    expect(gl.bindSampler).toHaveBeenLastCalledWith(0, 'previous-sampler');
    expect(gl.activeTexture).toHaveBeenLastCalledWith(103);
    expect(gl.viewport).toHaveBeenLastCalledWith(2, 3, 640, 480);
    expect(gl.deleteFramebuffer).toHaveBeenCalledTimes(1);
    expect(gl.deleteVertexArray).toHaveBeenCalledTimes(1);
    expect(gl.deleteProgram).toHaveBeenCalledTimes(1);
    expect(gl.deleteShader).toHaveBeenCalledTimes(2);
  });

  it('returns early for an incomplete framebuffer while restoring state and deleting resources', () => {
    const {gl, webgl} = fixture(0);
    const packer = createTextureAlphaPacker(webgl)!;
    expect(packer.advance(copies())).toBe('original');
    packer.dispose();
    expect(gl.drawArrays).not.toHaveBeenCalled();
    expect(gl.framebufferTexture2D).toHaveBeenCalledTimes(1);
    expect(gl.bindFramebuffer).toHaveBeenLastCalledWith(gl.DRAW_FRAMEBUFFER, 'previous-draw-framebuffer');
    expect(gl.bindVertexArray).toHaveBeenLastCalledWith('previous-vao');
    expect(gl.useProgram).toHaveBeenLastCalledWith('previous-program');
    expect(gl.colorMask).toHaveBeenLastCalledWith(true, false, true, false);
    expect(gl.deleteFramebuffer).toHaveBeenCalledTimes(1);
    expect(gl.deleteVertexArray).toHaveBeenCalledTimes(1);
    expect(gl.deleteProgram).toHaveBeenCalledTimes(1);
  });

  it('polls the completion flag without waiting for an unfinished link', () => {
    const {gl, webgl} = fixture();
    gl.getExtension.mockReturnValue({COMPLETION_STATUS_KHR: 400});
    gl.getProgramParameter.mockImplementation((_program, parameter) => parameter !== 400);
    const packer = createTextureAlphaPacker(webgl)!;
    const inputs = copies();
    expect(packer.advance(inputs)).toBe('pending');
    expect(gl.getProgramParameter.mock.calls.map(call => call[1])).toEqual([400]);
    expect(gl.drawArrays).not.toHaveBeenCalled();
    gl.getProgramParameter.mockReturnValue(true);
    expect(packer.advance(inputs)).toBe('pending');
    expect(gl.drawArrays).toHaveBeenCalledTimes(3);
    expect(packer.advance(inputs)).toBe('packed');
    packer.dispose();
  });

  it('restarts on replacement handles before publishing the pack', () => {
    const {gl, webgl} = fixture();
    const packer = createTextureAlphaPacker(webgl)!;
    const inputs = copies();
    expect(packer.advance(inputs)).toBe('pending');
    const replaced = [{...inputs[0], target: copies()[0].target}, inputs[1]];
    expect(packer.advance(replaced)).toBe('pending');
    expect(gl.drawArrays).toHaveBeenCalledTimes(6);
    expect(packer.advance(replaced)).toBe('packed');
    packer.dispose();
  });
});
