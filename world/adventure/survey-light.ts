import * as THREE from 'three';

/** A local optical survey pool. Shared uniforms add no global light or pass. */
export function createSurveyLight() {
  const center = {value: new THREE.Vector3()};
  const strength = {value: 0};
  const radius = {value: 2.7};
  const registered = new WeakSet<THREE.Material>();

  function attach(material: THREE.Material) {
    if (!(material instanceof THREE.MeshStandardMaterial) || registered.has(material)) return;
    registered.add(material);
    const previous = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      previous.call(material, shader, renderer);
      Object.assign(shader.uniforms, {uSurveyCenter: center, uSurveyStrength: strength, uSurveyRadius: radius});
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSurveyWorld;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 surveyPosition = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            surveyPosition = instanceMatrix * surveyPosition;
          #endif
          vSurveyWorld = (modelMatrix * surveyPosition).xyz;
        `);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vSurveyWorld;
          uniform vec3 uSurveyCenter;
          uniform float uSurveyStrength;
          uniform float uSurveyRadius;
        `)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          if (uSurveyStrength > .001) {
            vec3 surveyDelta = (vSurveyWorld - uSurveyCenter) / uSurveyRadius;
            float surveyPool = max(0., 1. - dot(surveyDelta, surveyDelta));
            surveyPool *= surveyPool;
            float surveyFacing = .25 + .75 * max(0., dot(normal, normalize(vViewPosition)));
            reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.45, 1.20, .82)
              * surveyPool * surveyFacing * uSurveyStrength;
          }
        `);
    };
    material.customProgramCacheKey = () => `${key}-optical-survey-v1`;
    material.needsUpdate = true;
  }

  return {attach, center, strength, set(point: THREE.Vector3 | undefined, amount: number) {
    if (point) center.value.copy(point);
    strength.value = point && Number.isFinite(amount) ? THREE.MathUtils.clamp(amount, 0, 2.4) : 0;
  }};
}
