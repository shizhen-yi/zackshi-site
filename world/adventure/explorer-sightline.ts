import {Vector3, Vector4, type Camera, type Material} from 'three';

/** Clear foreground vegetation for the explorer or the active exhibit. */
export function createExplorerSightline() {
  const segment = {value: new Vector4()};
  // Walking depth and opacity in xy, lens cut-off in z (negative in transit). The views are exclusive.
  const visibility = {value: new Vector3()};
  const lower = new Vector3(), upper = new Vector3();

  function update(camera?: Camera, explorer?: Vector3, amount = 1) {
    if (!camera || !explorer || amount <= 0) {
      visibility.value.set(0, 0, 0);
      return;
    }
    lower.copy(explorer).y += .40;
    upper.copy(explorer).y += 1.62;
    lower.applyMatrix4(camera.matrixWorldInverse);
    upper.applyMatrix4(camera.matrixWorldInverse);
    const depth = -(lower.z + upper.z) * .5;
    if (depth < 2.1 || lower.z >= 0 || upper.z >= 0) {
      visibility.value.set(0, 0, 0);
      return;
    }
    // Compare fragments where their sight rays reach the explorer's depth.
    // That makes the clearance independent of camera zoom and render scale.
    const lowerScale = -depth / lower.z, upperScale = -depth / upper.z;
    segment.value.set(lower.x * lowerScale, lower.y * lowerScale, upper.x * upperScale, upper.y * upperScale);
    visibility.value.set(depth, amount, 0);
  }

  function focus(depth: number, mode: 'inspect' | 'travel') {
    visibility.value.set(0, 0, mode === 'inspect' ? depth : -depth);
  }

  function attach(material: Material, inspectionOnly: boolean) {
    const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.onBeforeCompile = function(shader, renderer) {
      compile.call(this, shader, renderer);
      shader.uniforms.uExplorerSegment = segment;
      shader.uniforms.uExplorerVisibility = visibility;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <opaque_fragment>', `
          if (uExplorerVisibility.z > 0.) {
            float offset = abs(vViewPosition.z - uExplorerVisibility.z);
            outgoingLight = mix(outgoingLight, vec3(.016,.060,.059), .72*smoothstep(.75,9.,offset));
          }
          #include <opaque_fragment>`)
        .replace('#include <common>', `#include <common>
          uniform vec4 uExplorerSegment;
          uniform vec3 uExplorerVisibility;
          float sightlineNoise() {
            return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
          }
        `)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          float explorerDepth = uExplorerVisibility.x;
          float plantDepth = vViewPosition.z;
          if (uExplorerVisibility.z < 0.) {
            // Ease past the foreground without slicing a hard circle into the canopy.
            float distanceToLens = length(vViewPosition * vec3(2.,2.,1.)) / -uExplorerVisibility.z;
            if (sightlineNoise() < 1. - smoothstep(.83,1.08,distanceToLens)) discard;
          } else if (uExplorerVisibility.z > 0.) {
            // Keep a fringe of leaves at the outer edge of the lens.
            float rim = smoothstep(.33,.50,length(vViewPosition.xy)/max(plantDepth,.01));
            if (plantDepth < uExplorerVisibility.z * (1.-.52*rim)) discard;
          }
          if (${!inspectionOnly} && plantDepth < explorerDepth - .20 && plantDepth > .02) {
            vec2 onExplorer = -vViewPosition.xy * (explorerDepth / plantDepth);
            vec2 alongBody = uExplorerSegment.zw - uExplorerSegment.xy;
            vec2 fromLegs = onExplorer - uExplorerSegment.xy;
            float along = clamp(dot(fromLegs, alongBody) / max(.01, dot(alongBody, alongBody)), 0., 1.);
            float radius = length(fromLegs - along * alongBody);
            float core = mix(.28,.40,along);
            float edge = mix(.59,.77,along);
            float foreground = 1. - smoothstep(explorerDepth - .54, explorerDepth - .20, plantDepth);
            float fade = (1. - smoothstep(core, edge, radius)) * foreground * uExplorerVisibility.y;
            // Dither the edge in the existing opaque pass. This keeps the
            // leaf depth and shadows without drawing sorted transparent plants.
            // A leaf touching the lens should reveal the trail and its forks.
            fade=max(fade,(1.-smoothstep(.65,1.86,plantDepth))*uExplorerVisibility.y);
            if (sightlineNoise() < fade) discard;
          }
        `);
    };
    material.customProgramCacheKey = () => `${key}-explorer-sightline-${inspectionOnly}`;
  }

  return {
    attach: (material: Material) => attach(material, false),
    attachForInspection: (material: Material) => attach(material, true),
    update, focus,
  };
}
