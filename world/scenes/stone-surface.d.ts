export interface StoneSurface {
  readonly ready: Promise<boolean>;
  readonly loaded: boolean;
  bind(program: WebGLProgram): void;
  dispose(): void;
}

export declare function createStoneSurface(gl: WebGL2RenderingContext): StoneSurface;
