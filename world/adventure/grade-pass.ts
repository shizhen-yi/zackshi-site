/**
 * Final look pass: runs after tone mapping, bloom and anti-aliasing, so it
 * only shapes the display-referred image. Split toning (cool shadows, warm
 * highlights), a restrained contrast curve, a soft vignette and fine grain —
 * no colour-space conversion, no extra texture reads.
 */
export const GradeShader = {
  name: "AdventureGradeShader",
  uniforms: {
    tDiffuse: {value: null},
    uResolution: {value: null},
    uTime: {value: 0},
    uStrength: {value: 1},
  },
  vertexShader: /* glsl */`
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. );
}`,
  fragmentShader: /* glsl */`
uniform sampler2D tDiffuse;
uniform vec2 uResolution;
uniform float uTime;
uniform float uStrength;
varying vec2 vUv;
void main() {
	vec4 texel = texture2D( tDiffuse, vUv );
	vec3 c = texel.rgb;

	// Gentle S-curve: deepen the shadows, keep the highlights from clipping.
	c = mix( c, c * c * ( 3. - 2. * c ), .2 * uStrength );

	float luma = dot( c, vec3( .2126, .7152, .0722 ) );
	// Split toning: cool air in the shadows, low sun in the highlights.
	float shadow = ( 1. - luma ) * ( 1. - luma );
	float highlight = luma * luma;
	c += uStrength * ( shadow * vec3( - .012, .002, .024 ) + highlight * vec3( .022, .008, - .02 ) );
	// A touch of saturation so the grade does not read as washed out.
	c = mix( vec3( luma ), c, 1. + .07 * uStrength );

	// Vignette, aspect corrected so it stays circular on wide screens.
	vec2 q = vUv - .5;
	q.x *= mix( 1., uResolution.x / max( uResolution.y, 1. ), .78 );
	float vignette = smoothstep( .98, .3, length( q ) );
	c *= mix( 1., mix( .74, 1., vignette ), uStrength );

	// Fine grain, animated so it never reads as a static overlay.
	float grain = fract( sin( dot( gl_FragCoord.xy + uTime * 61.7, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
	c += ( grain - .5 ) * .016 * uStrength;

	gl_FragColor = vec4( clamp( c, 0., 1. ), texel.a );
}`,
};
