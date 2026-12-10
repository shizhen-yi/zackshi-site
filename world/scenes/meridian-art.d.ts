export type MeridianVariant = "engraved" | "armillary" | "vernier";
export type MeridianArtArgs = {
  gl: WebGL2RenderingContext;
  prog: (vertex: string, fragment: string) => {p: WebGLProgram; u: (name: string) => WebGLUniformLocation | null};
  mul: (a: number[], b: number[]) => number[];
  look: (eye: number[], target: number[], up?: number[]) => number[];
  viewportAspect: () => number;
  M: {x: number; y: number};
  SND: {tick: () => void; clunk: () => void};
  variant?: MeridianVariant;
};
export type MeridianArt = {
  enter: () => void;
  leave: () => void;
  update: (dt: number, elapsed: number) => void;
  draw: (render?: {
    width?: number;
    height?: number;
    screenTransform?: {x?: number; y?: number; scale?: number; opacity?: number};
  }) => void;
  down: () => void;
  revealSecret: () => void;
  readonly secretReveal: number;
  readonly secretUniform: number;
  dispose: () => void;
};
export function createMeridianArt(args: MeridianArtArgs): MeridianArt;
