export type LandmarkId = "painbomber" | "zhiji" | "virtualpad";
export type LandmarkAnchor = [number, number, number];
export type LandmarkFooting = [number, number, number];
export declare const VIRTUALPAD_BASE: {
  centers: readonly [number, number];
  halfWidth: number;
  halfDepth: number;
};
export declare function buildSolidGeometry(kind: LandmarkId, footings?: LandmarkFooting[]): Float32Array;
export declare function buildGeometry(kind: LandmarkId, footings?: LandmarkFooting[]): Float32Array;
export type LandmarkArtState = {
  time: number;
  /** Drawing-buffer pixels used by the screen-space AA expansion. */
  width?: number;
  height?: number;
  eye?: [number, number, number] | number[];
  reveal?: number;
  shadow?: import("./sun-shadow").SunShadow;
  visible?: Iterable<LandmarkId> | LandmarkId[];
  found?: Iterable<LandmarkId> | LandmarkId[];
};
export type LandmarkArt = {
  draw(vp: Float32List | number[], state: LandmarkArtState): void;
  drawDepth(vp: Float32List | number[]): void;
  setAnchors(anchors: Partial<Record<LandmarkId, LandmarkAnchor>>): void;
  getBounds(id: LandmarkId): {min: LandmarkAnchor; max: LandmarkAnchor} | null;
  dispose(): void;
};

// Runtime implementation lives in landmarks.js so the existing native scene
// can consume it without introducing a second shader pipeline in TS.
export declare function createLandmarkArt(
  gl: WebGL2RenderingContext,
  options?: {
    anchors?: Partial<Record<LandmarkId, LandmarkAnchor>>;
    orientations?: Partial<Record<LandmarkId, number>>;
    footings?: Partial<Record<LandmarkId, LandmarkFooting[]>>;
  },
): LandmarkArt;
