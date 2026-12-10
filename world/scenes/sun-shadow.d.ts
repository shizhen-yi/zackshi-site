export declare const SUN_SHADOW_GLSL: string;
export interface SunShadow {texture: WebGLTexture; matrix: Float32List; size: number; ready: boolean}
export declare function bindSunShadow(gl: WebGL2RenderingContext, program: WebGLProgram, shadow?: SunShadow, strength?: number): void;
export declare function disposeSunShadowFallback(gl: WebGL2RenderingContext): void;
