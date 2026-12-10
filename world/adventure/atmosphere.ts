import * as THREE from "three";
import {VALLEY_SUN_DIRECTION_GLSL} from "./prologue-sky";

let installed = false;

/**
 * Height- and sun-aware aerial perspective for every stock three material.
 *
 * three's fog chunks are patched once, before any program compiles, so the
 * basin gathers haze while the high shelves keep their relief and the air
 * warms toward the sun. `scene.fog` still supplies fogColor / fogDensity, so
 * the existing FogExp2 tuning and the distant-mountains override (which reads
 * vFogDepth / fogDensity / fogColor) keep working unchanged.
 */
export function installValleyAtmosphere() {
  if (installed) return;
  installed = true;
  // ?air=0 keeps the stock three fog for side-by-side comparison.
  if (typeof location !== "undefined" && new URLSearchParams(location.search).get("air") === "0") return;

  THREE.ShaderChunk.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
	varying float vFogDepth;
	varying vec3 vFogWorld;
#endif`;

  THREE.ShaderChunk.fog_vertex = /* glsl */`
#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	vFogWorld = cameraPosition + transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif`;

  THREE.ShaderChunk.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vFogWorld;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
	vec3 valleyAirColor( vec3 base, vec3 ray ) {
		float towardSun = pow( max( dot( ray, ${VALLEY_SUN_DIRECTION_GLSL} ), 0. ), 5. );
		return mix( base * vec3( .84, .98, 1.14 ), base * vec3( 1.27, 1.09, .89 ), towardSun * .7 );
	}
#endif`;

  THREE.ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
	#ifdef FOG_EXP2
		vec3 airRay = vFogWorld - cameraPosition;
		// Dense air pools in the basin; the high shelves keep their relief.
		float airHeight = 1. - smoothstep( 4., 46., vFogWorld.y );
		float airDensity = fogDensity * mix( .55, 1.38, airHeight );
		float airOptical = airDensity * vFogDepth;
		float airAmount = 1. - exp( - airOptical * airOptical );
		gl_FragColor.rgb = mix( gl_FragColor.rgb, valleyAirColor( fogColor, normalize( airRay ) ), airAmount );
	#else
		float airAmount = smoothstep( fogNear, fogFar, vFogDepth );
		gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, airAmount );
	#endif
#endif`;
}
