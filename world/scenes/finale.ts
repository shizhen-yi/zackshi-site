export const FINALE_SECONDS = 7.5;
export const FINALE_REST_SECONDS = 6;

// A rising arch keeps the ground-to-name transition in the existing particle field.
// The endpoint is the current aspect-ratio name mask, including mid-flight rotation.
export const finaleTrajectory = `
vec3 finaleAt(vec3 start, vec3 home, float seed, float seconds) {
  float delay = seed * .9;
  float t = quint((seconds - delay) / 6.6);
  vec3 p = mix(start, home, t);
  p.y += sin(t * 3.14159265) * (12. + seed * 19.);
  float orbit = sin(t * 3.14159265) * (1. - t);
  p.xz += vec2(cos(seed * 6.283 + t * 3.), sin(seed * 6.283 + t * 3.)) * orbit * 4.;
  return p;
}
`;
