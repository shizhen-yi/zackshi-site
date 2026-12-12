import * as THREE from 'three';

export type MetalContact = {strength: {value: number}; point: {value: THREE.Vector2}};

export function studioLight(renderer: THREE.WebGLRenderer) {
  const studio = new THREE.Scene();
  const enclosure = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20),
    new THREE.MeshBasicMaterial({color: 0x000000, side: THREE.BackSide}));
  studio.add(enclosure);
  const panel = (width: number, height: number, position: [number, number, number], rotation: number,
    color: string, intensity: number) => {
    const light = new THREE.Mesh(new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide}));
    light.position.set(...position);
    light.lookAt(0, 0, 0);
    light.rotateZ(rotation);
    studio.add(light);
  };
  panel(7.4, .28, [-.7, 1.31, 4.2], -.13, '#fff6dd', 11.2);
  panel(.21, 6.5, [-2.85, .4, 2.6], .29, '#fffdf5', 12);
  panel(.24, 6.3, [2.16, .31, 2.8], -.22, '#e6f3ff', 8.9);
  // Soft bounce gives the unlit parts of each face a warm, legible silhouette.
  panel(8.8, 4.6, [.55, -3.9, 2.9], .12, '#ffcf8b', .42);
  panel(3.5, 6.8, [-4.2, .1, 2.6], -.27, '#bccde3', .23);
  const generator = new THREE.PMREMGenerator(renderer);
  try {
    return generator.fromScene(studio, .006, .1, 36, {size: 256});
  } finally {
    generator.dispose();
    for (const object of studio.children) {
      const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}

export function forgeMaterial(low: boolean, height: number, contact: MetalContact, portrait: {value: number}) {
  const reveal = {value: 0}, heat = {value: 0}, time = {value: 0};
  const material = new THREE.MeshPhysicalMaterial({
    color: '#d8b26a', metalness: 1, roughness: low ? .18 : .145,
    anisotropy: low ? 0 : .4, anisotropyRotation: 0,
    clearcoat: low ? 0 : .23, clearcoatRoughness: .135, envMapIntensity: 1.13,
  });
  material.onBeforeCompile = shader => {
    // Keep the landscape program identical to the standard metal shader.
    const portraitReflection = portrait.value > .5 ? `
      // Attenuate the studio strip while retaining its brush marks.
      float strip=smoothstep(.88,1.57,peak)*face*(1.-smoothstep(.055,.58,uHeat));
      outgoingLight*=1.-strip*(.29-.047*brushing-.033*polish);
` : '';
    Object.assign(shader.uniforms, {uReveal: reveal, uHeat: heat, uForgeTime: time,
      uLetterHeight: {value: height}, uGrip: contact.strength, uGripPoint: contact.point, uPortraitTitle: portrait});
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      uniform float uHeat, uForgeTime, uLetterHeight;
      varying vec3 vForgeLocal;
      varying vec4 vForgeClip;
      varying float vForgeFacing;
    `).replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vForgeLocal = position;
      vForgeFacing = abs(normal.z);
      float tremor = sin(uForgeTime * 103. + dot(position, vec3(12.,21.,9.)));
      transformed += vec3(.44,.74,.31) * uHeat*uHeat * uLetterHeight * .006 * tremor;
    `).replace('#include <project_vertex>', `
      #include <project_vertex>
      vForgeClip = gl_Position;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      uniform float uReveal, uHeat, uForgeTime, uLetterHeight;
      uniform float uGrip, uPortraitTitle;
      uniform vec2 uGripPoint;
      varying vec3 vForgeLocal;
      varying vec4 vForgeClip;
      varying float vForgeFacing;
      float forgeHash(vec3 point) {
        return fract(sin(dot(point, vec3(127.1, 311.7, 74.7))) * 43758.5453);
      }
      float forgeNoise(vec3 point) {
        vec3 base=floor(point), f=fract(point);
        f=f*f*(3.-2.*f);
        return mix(mix(mix(forgeHash(base),forgeHash(base+vec3(1,0,0)),f.x),
                       mix(forgeHash(base+vec3(0,1,0)),forgeHash(base+vec3(1,1,0)),f.x),f.y),
                   mix(mix(forgeHash(base+vec3(0,0,1)),forgeHash(base+vec3(1,0,1)),f.x),
                       mix(forgeHash(base+vec3(0,1,1)),forgeHash(base+vec3(1,1,1)),f.x),f.y),f.z);
      }
      vec2 forgeCell(vec2 cell) {
        vec3 phase=fract(vec3(cell.xyx)*vec3(.1031,.1030,.0973));
        phase+=dot(phase,phase.yzx+33.33);
        return fract((phase.xx+phase.yz)*phase.zy);
      }
      float seamDistance(vec2 point) {
        vec2 cell=floor(point), local=fract(point);
        float first=9., second=9.;
        for(int y=-1;y<=1;y++){
          for(int x=-1;x<=1;x++){
            vec2 adjacent=vec2(float(x),float(y));
            vec2 direction=adjacent+.18+.64*forgeCell(cell+adjacent)-local;
            float d=dot(direction,direction);
            second=min(second,max(first,d));
            first=min(first,d);
          }
        }
        return second-first;
      }
      vec3 metalTemperature(float t) {
        vec3 darkRed=vec3(.0685,.0030,0.);
        vec3 orangeRed=vec3(1.,.0685,.0052);
        vec3 orangeGold=vec3(1.,.4342,.0513);
        vec3 whiteHot=vec3(1.,.8963,.6308);
        vec3 tint=mix(darkRed,orangeRed,smoothstep(.20,.50,t));
        tint=mix(tint,orangeGold,smoothstep(.50,.80,t));
        return mix(tint,whiteHot,smoothstep(.80,1.,t));
      }
    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      float weld = 0.;
      if (uReveal < .999) {
        float grain=forgeNoise(vForgeLocal*19.);
        if (grain > uReveal) discard;
        weld=(1.-smoothstep(.005,.043, uReveal-grain))*smoothstep(0.,.09,uReveal);
      }
      float grainHeight=vForgeLocal.y/uLetterHeight;
      float cut=grainHeight*mix(142.,57.,uPortraitTitle);
      // Keep the narrow marks irregular and filter them as their spacing
      // approaches one pixel. Deep grooves would split the reflection into bands.
      float wander=0.;
      float cuttingPhase=cut*6.28318+.8*sin(vForgeLocal.x*14.);
      float bandWidth=fwidth(cut);
      if(uPortraitTitle>.5){
        wander=1.40*sin(grainHeight*39.+vForgeLocal.x*22.)
          +.66*sin(grainHeight*88.-vForgeLocal.x*18.);
        cuttingPhase+=wander;
        bandWidth=fwidth(cuttingPhase)/6.28318;
      }
      float brushing=sin(cuttingPhase)*(1.-smoothstep(mix(.32,.30,uPortraitTitle),mix(.81,.72,uPortraitTitle),bandWidth));
      roughnessFactor+=mix(.033,.011,uPortraitTitle)*brushing;
      roughnessFactor += uHeat*.042;
    `).replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      float face=smoothstep(.72,.98,vForgeFacing);
      float openSeam=0.;
      totalEmissiveRadiance+=vec3(2.1,.81,.19)*weld;
      if (uHeat > .001) {
        float charge=clamp(uHeat,0.,1.);
        vec3 grain=vForgeLocal/uLetterHeight;
        vec3 origin=grain*4.9;
        float furnace=forgeNoise(origin)*.64+forgeNoise(origin*2.12+3.4)*.26+
          forgeNoise(origin*4.15-1.2)*.10;
        float level=clamp(grain.y+.5,0.,1.);
        float grazing=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),1.5);
        float spread=charge*1.18-.19-level*.98+(furnace-.5)*.32+grazing*.14;
        float visible=smoothstep(-.075,.23,spread)*smoothstep(.06,.24,charge);
        float temperature=clamp(charge-level*.40+(furnace-.47)*.26+grazing*.13,0.,1.);
        float heatLight=visible*(.27+1.22*pow(temperature,1.7))*(.59+.70*furnace);
        // The exposed faces stay gold and orange as the seams reach white heat.
        float bodyTemperature=temperature*mix(mix(.83,.80,uPortraitTitle),1.,grazing);
        vec3 radiation=metalTemperature(bodyTemperature)*heatLight*mix(.90,.72,uPortraitTitle);
        diffuseColor.rgb*=1.-visible*(.31+(.39+face*mix(.13,.21,uPortraitTitle))*temperature);
        if (charge>.60) {
          // Wider cells and edges keep the cracks readable on a short glyph.
          vec2 fracture=grain.xy*mix(9.2,5.8,uPortraitTitle)+vec2(3.71,5.18)*grain.z;
          fracture+=vec2(furnace-.5,forgeNoise(origin+4.2)-.5)*1.12;
          float gap=seamDistance(fracture);
          float antialias=clamp(fwidth(gap)*.4,0.,.035);
          float edge=1.-smoothstep(mix(.018,.033,uPortraitTitle),mix(.055,.096,uPortraitTitle)+antialias,gap);
          float shoulders=1.-smoothstep(.045,mix(.125,.185,uPortraitTitle)+antialias,gap);
          float moltenSeam=smoothstep(.60,.95,charge)*visible*smoothstep(.17,.49,furnace);
          openSeam=edge*moltenSeam;
          float coolLip=max(0.,shoulders-edge*.65)*moltenSeam;
          radiation*=1.-coolLip*mix(.46,.70,uPortraitTitle);
          diffuseColor.rgb*=1.-coolLip*.59;
          radiation+=metalTemperature(min(1.,temperature+.20))*openSeam*(.50+temperature*.92);
        }
        totalEmissiveRadiance+=radiation;
      }
      if (uGrip > .002) {
        vec2 offset=(vForgeClip.xy/vForgeClip.w-uGripPoint)*vec2(1.,.64);
        float contact=1.-smoothstep(.025,.20,length(offset));
        totalEmissiveRadiance+=vec3(.68,.24,.044)*uGrip*contact;
      }
    `).replace('#include <opaque_fragment>', `
      // Roll broad highlights off before they wash out the cut edges and seams.
      float fire=smoothstep(.08,.82,uHeat);
      float knee=mix(1.55,mix(.68,.65,uPortraitTitle)+mix(.21,.18,uPortraitTitle)*fire+.23*openSeam,face);
      float shoulder=mix(2.05,mix(.49,.46,uPortraitTitle)+.20*fire,face);
      float peak=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
      float excess=max(0.,peak-knee);
      outgoingLight*=1.-excess*excess/((shoulder+excess)*max(.001,peak));
      float polishPhase=grainHeight*mix(29.,17.,uPortraitTitle)*6.28318
        +1.45*sin(vForgeLocal.x*5.)+wander;
      float polish=sin(polishPhase);
      if(uPortraitTitle>.5)polish*=1.-smoothstep(.29,.71,fwidth(polishPhase)/6.28318);
      float glancingGrain=face*(1.-.68*uPortraitTitle)*(1.-.50*fire)*smoothstep(.72,1.38,peak);
      outgoingLight*=1.+mix(.024,.016,uPortraitTitle)*brushing+glancingGrain*(.066*brushing+.061*polish);
${portraitReflection}      float side=1.-smoothstep(.18,.79,vForgeFacing);
      float edgeReflection=.55+.45*smoothstep(-.45,.43,grainHeight+.14*vForgeLocal.z);
      outgoingLight+=vec3(.083,.042,.016)*side*edgeReflection*uPortraitTitle*(1.-.62*fire);
      // A low strip of reflected gold keeps the bases legible as the key light passes.
      float foot=1.-smoothstep(.02,.32,abs(grainHeight+.42-.09*vForgeClip.x/vForgeClip.w));
      outgoingLight+=vec3(.19,.087,.027)*foot*face*(1.-uPortraitTitle)*(1.-fire);
      #include <opaque_fragment>
    `);
  };
  material.customProgramCacheKey = () => portrait.value > .5 ? 'forged-gold-portrait-reflection' : 'forged-gold-brushed';
  return {material, reveal, heat, time};
}
