import {Vector2, Vector3} from 'three';
import type {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import type {OutputPass} from 'three/addons/postprocessing/OutputPass.js';

// Grade the display-referred colour once, after tone mapping and optional FXAA.
// A standalone pass would make OutputPass write over the previous HDR frame
// during temporal resolve, and reconstruct the image at the input resolution.
export function installDisplayGrade(fxaa: ShaderPass, ...outputs: OutputPass[]) {
  const grade = {strength: 1};
  const size = new Vector2();
  for (const pass of [...outputs, fxaa]) {
    const material = pass.material;
    const params = new Vector3();
    material.uniforms.uGrade = {value: params};
    material.onBeforeRender = renderer => {
      if (pass !== fxaa && fxaa.enabled) {
        params.z = 0;
        return;
      }
      renderer.getDrawingBufferSize(size);
      params.set(size.x / Math.max(1, size.y), performance.now() / 1000, grade.strength);
    };
    material.fragmentShader = material.fragmentShader.replace(/void\s+main\s*\(/, 'void renderDisplay(') + displayGrade;
  }
  return grade;
}

const displayGrade = /* glsl */ `
uniform vec3 uGrade;
void main() {
	renderDisplay();
	float strength = uGrade.z;
	if (strength == 0.) return;
	vec4 texel = gl_FragColor;
	vec3 c = texel.rgb;

	// Gentle S-curve: deepen the shadows, keep the highlights from clipping.
	c = mix( c, c * c * ( 3. - 2. * c ), .2 * strength );

	float luma = dot( c, vec3( .2126, .7152, .0722 ) );
	// Split toning: cool air in the shadows, low sun in the highlights.
	float shadow = ( 1. - luma ) * ( 1. - luma );
	float highlight = luma * luma;
	c += strength * ( shadow * vec3( - .012, .002, .024 ) + highlight * vec3( .022, .008, - .02 ) );
	// A touch of saturation so the grade does not read as washed out.
	c = mix( vec3( luma ), c, 1. + .07 * strength );

	// Vignette, aspect corrected so it stays circular on wide screens.
	vec2 q = vUv - .5;
	q.x *= mix( 1., uGrade.x, .78 );
	float vignette = 1. - smoothstep( .3, .98, length( q ) );
	c *= mix( 1., mix( .74, 1., vignette ), strength );

	// Fine grain, animated so it never reads as a static overlay.
	float grain = fract( sin( dot( gl_FragCoord.xy + uGrade.y * 61.7, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
	c += ( grain - .5 ) * .016 * strength;

	gl_FragColor = vec4( clamp( c, 0., 1. ), texel.a );
}
`;
