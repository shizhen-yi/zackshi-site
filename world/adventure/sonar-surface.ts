import {SONAR_SPEED} from './sonar-discovery';
import {SONAR_MEMORY_AFTERGLOW, SONAR_PULSE_LIFETIME} from './sonar-pulses';

const maxRadius = SONAR_SPEED * SONAR_PULSE_LIFETIME;

// Inputs are in world metres. A constant-width ink line on the screen keeps
// contours legible on slopes. Near-flat and subpixel bands fade away.
export const SONAR_SURFACE_FRAGMENT = `
  float sonarInkLine(float height, float period, float width, float footprint) {
    float dist = abs(fract(height / period + .5) - .5) * period;
    float line = 1. - smoothstep(width * footprint, (width + 1.) * footprint, dist);
    return line * (1. - smoothstep(.19 * period, .46 * period, footprint));
  }
  float sonarContourInk(float height) {
    float footprint = fwidth(height);
    float slope = smoothstep(.00012, .0012, footprint);
    float minor = sonarInkLine(height, .48, .55, footprint) * .60;
    float major = sonarInkLine(height, 1.92, 1.2, footprint);
    return slope * max(minor, major);
  }
  float sonarMemoryAt(float age, float distanceMetres) {
    float sinceCrest = age - distanceMetres / ${SONAR_SPEED.toFixed(1)};
    if (sinceCrest < 0. || sinceCrest >= ${SONAR_MEMORY_AFTERGLOW} || distanceMetres >= ${maxRadius}) return 0.;
    float fade = 1. - smoothstep(0., ${SONAR_MEMORY_AFTERGLOW}, sinceCrest);
    float attenuation = 1. - smoothstep(0., ${maxRadius}, distanceMetres);
    return fade * attenuation * .72;
  }
`;
