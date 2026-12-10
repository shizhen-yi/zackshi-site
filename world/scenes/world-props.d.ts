export type WorldPropLandmark = [number, number, number] | {x: number; z: number};
export type WorldPropsDrawOptions = {
  eye?: [number, number, number] | number[];
  time?: number;
  reveal?: number;
  shadow?: import("./sun-shadow").SunShadow;
  stone?: import("./stone-surface").StoneSurface;
};
export type WorldProps = {
  draw(vp: Float32List | number[], options?: WorldPropsDrawOptions): void;
  drawDepth(vp: Float32List | number[]): void;
  dispose(): void;
  count: number;
};
export declare function createWorldProps(
  gl: WebGL2RenderingContext,
  options: {
    height: (x: number, z: number) => number;
    terrainResolution?: number;
    landmarks?: Record<string, WorldPropLandmark> | Map<string, WorldPropLandmark>;
  },
): WorldProps;
