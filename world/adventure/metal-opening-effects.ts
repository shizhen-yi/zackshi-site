import * as THREE from 'three';
import {FLYBY_DURATION, FLYBY_START} from './opening-courier';

export function openingRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function makeWarpStars(count: number) {
  const random = openingRandom(0x8573d91);
  const distantRandom = openingRandom(0xa91e37b);
  const distantEnd = count * 9;
  const total = distantEnd + (count > 500 ? 8 : 4);
  const quad = new THREE.PlaneGeometry(2, 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  const catalogue = new Float32Array(total * 4);
  const layer = new Float32Array(total);
  for (let index = 0; index < count; index++) {
    const power = random();
    catalogue.set([(random() * 2 - 1) * 1.12, (random() * 2 - 1) * 1.12, power, random()], index * 4);
  }
  for (let index = count; index < distantEnd; index++) {
    const x = distantRandom() * 2.36 - 1.18;
    const spread = distantRandom() + distantRandom() + distantRandom() - 1.5;
    const flank = index % 5 < 2;
    const offset = flank ? .14 + spread * .29 : spread * .20;
    const power = .46 + .51 * distantRandom() ** (flank ? 2.4 : 1.45);
    catalogue.set([x,offset,power,distantRandom()],index*4);
    layer[index] = 1;
  }
  for (let index = distantEnd; index < total; index++) {
    const lane = index - distantEnd;
    const height = (lane % 2 === 0 ? -.53 : .57) + (distantRandom()-.5) * .24;
    catalogue.set([lane,height,.79+distantRandom()*.21,distantRandom()],index*4);
    layer[index] = 2;
  }
  geometry.setAttribute('aStar', new THREE.InstancedBufferAttribute(catalogue, 4));
  geometry.setAttribute('aLayer', new THREE.InstancedBufferAttribute(layer, 1));
  geometry.instanceCount = total;
  const material = new THREE.ShaderMaterial({
    uniforms: {uAge: {value: 0}, uWarp: {value: 0}, uBelt: {value: 0}, uViewport: {value: new THREE.Vector2(1440, 900)},
      uParallax: {value: new THREE.Vector2()}},
    vertexShader: `
      attribute vec4 aStar;
      attribute float aLayer;
      uniform float uAge, uWarp, uBelt;
      uniform vec2 uViewport, uParallax;
      varying vec2 vQuad;
      varying float vIntensity, vTint, vWarp, vNear;
      float beltHeight(float x) {
        return .32+.40*x-.095*x*x+.085*sin(x*4.6);
      }
      void main() {
        float seed = aStar.w;
        float opacity = 1.;
        vec2 anchor;
        vNear = 0.;
        if(aLayer > 1.5) {
          float start = 2.85+aStar.x*1.86;
          float t = mod(uAge-start,18.+seed*4.)/(5.9+seed*1.55);
          if(uAge < start || t >= 1.) {
            gl_Position = vec4(2.,2.,.9999,1.);
            return;
          }
          float direction = aStar.y < 0. ? 1. : -1.;
          anchor = vec2(direction*mix(-1.12,1.12,t),aStar.y+.094*sin(t*3.14159)+(t-.5)*.14);
          anchor += uParallax*1.36;
          opacity = smoothstep(.0,.16,t)*(1.-smoothstep(.79,1.,t));
          vNear = 1.;
        } else if(aLayer > .5) {
          if(uBelt < .001) {
            gl_Position = vec4(2.,2.,.9999,1.);
            return;
          }
          float x = mod(aStar.x+(.043+.014*seed)*uAge+1.18,2.36)-1.18;
          float knots = .77+.23*cos(x*9.2+sin(x*4.)*.8-uAge*.34);
          float edge = smoothstep(-1.18,-.99,x)*(1.-smoothstep(.99,1.18,x));
          anchor = vec2(x,beltHeight(x)+aStar.y+.014*sin(x*7.+uAge*.55+seed*3.));
          anchor += uParallax*(.21+.13*seed);
          opacity = uBelt*edge*knots;
        } else {
          float depth = .28+.72*aStar.z*aStar.z;
          vec2 velocity = vec2(.018+.009*sin(seed*31.),-.010+.008*cos(seed*56.));
          vec2 meander = vec2(sin(uAge*.52+seed*39.),cos(uAge*.39+seed*41.))*.008;
          anchor = mod(aStar.xy+(velocity*uAge+meander+uParallax)*depth+1.14,2.28)-1.14;
        }
        vec2 radial = (anchor - vec2(-.07, .09)) * uViewport;
        float radius = length(radial);
        vec2 axis = normalize(radial + vec2(.001, 0.));
        vec2 across = vec2(-axis.y, axis.x);
        float brightness = pow(aStar.z, 4.);
        float phase = uAge * (.85+seed*2.35) + seed*75.;
        float gleam = pow(max(0.,sin(phase)),12.) * (.24+.76*pow(brightness,1.6));
        float scintillation = .81+.22*sin(phase)+.10*sin(phase*1.77+4.*seed);
        float width = mix(.45, 1.45, brightness) * (1. + uWarp*.56 + gleam*.35);
        if(aLayer > .5 && aLayer < 1.5) width *= 1.07;
        if(vNear > .5) width = mix(3.5,5.4,seed)*(1.+gleam*.12);
        float lengthPx = width + uWarp * (22. + radius * mix(.055, .39, aStar.w));
        vec2 tip = anchor + radial / uViewport * uWarp * .42;
        float rest = 1.-smoothstep(.0,.05,uWarp);
        vec2 point = tip + (axis * (position.x-1.+rest) * lengthPx + across * position.y * width) * 2. / uViewport;
        vQuad = position.xy;
        vIntensity = mix(.10,.88,brightness) * (scintillation+gleam*.68) * (1.+uWarp*2.5);
        vIntensity *= opacity;
        if(vNear > .5) vIntensity = opacity*(.82+.34*scintillation+.38*gleam);
        vTint = aStar.w;
        vWarp = uWarp;
        gl_Position = vec4(point, .9999, 1.);
      }`,
    fragmentShader: `
      varying vec2 vQuad;
      varying float vIntensity, vTint, vWarp, vNear;
      void main() {
        float point = 1.-smoothstep(.05, 1., length(vQuad));
        float ray = (1.-smoothstep(.03, 1., abs(vQuad.y))) * pow(smoothstep(-1., 1., vQuad.x), .65);
        float alpha = mix(point, ray, smoothstep(.005,.22,vWarp));
        vec3 color = mix(vec3(.49,.68,1.), vec3(1.,.88,.69), smoothstep(.15,.83,vTint));
        if(vNear > .5) {
          float distance = length(vQuad);
          alpha = .16*point+.84*(1.-smoothstep(.08,.44,distance));
          color = mix(color,vec3(1.,.96,.85),.52);
        }
        color += vec3(vQuad.y,0.,-vQuad.y) * vWarp * .18;
        gl_FragColor = vec4(color * vIntensity, alpha);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const stars = new THREE.Mesh(geometry, material);
  stars.frustumCulled = false;
  stars.renderOrder = -20;
  stars.name = 'WarpStars';
  return stars;
}

export type OpeningSample = {point: THREE.Vector3; normal: THREE.Vector3; letter: number};

export function makeForgeParticles(path: THREE.CatmullRomCurve3, samples: OpeningSample[], letterCenters: number[],
  tailCount: number, emberCount: number, letterHeight: number) {
  const size = samples.length + tailCount + emberCount;
  const from = new Float32Array(size * 3);
  const to = new Float32Array(size * 3);
  const timing = new Float32Array(size * 4);
  const emission = new Float32Array(size);
  const random = openingRandom(0x84ad981);
  const source = new THREE.Vector3();
  const divisions = 128;
  const wake = path.getSpacedPoints(divisions);
  const passes = letterCenters.map(x=>{
    const point = wake.findIndex(position=>position.x >= x);
    return point < 0 ? 1 : point/divisions;
  });
  for (const [index, item] of samples.entries()) {
    // Each letter draws from the wake the engine just laid below it.
    const progress = THREE.MathUtils.clamp(passes[item.letter]-.047+(random()-.5)*.10,0,1);
    const birth = FLYBY_START+progress*FLYBY_DURATION;
    const begin = Math.max(birth+.055,1.83+item.letter*.12+.045*random());
    path.getPointAt(progress,source);
    source.y += (random()-.5)*.074;
    source.z += (random()-.5)*.135;
    source.toArray(from, index * 3);
    item.point.toArray(to, index * 3);
    emission[index] = birth;
    timing.set([begin,.48+.30*random(),random(),0],index*4);
  }
  const embers=samples.filter(({point,normal})=>point.y>letterHeight*.10 && (normal.y>.12 || normal.z>.55));
  for (let index = samples.length; index < size; index++) {
    if (index < samples.length + tailCount) {
      const progress = random();
      path.getPointAt(progress,source);
      const radius = .022+random()**3*.19;
      source.y += (random() - .5) * radius;
      source.z += (random() - .5) * radius;
      source.toArray(from, index * 3);
      timing.set([FLYBY_START+progress*FLYBY_DURATION,.23+random()*.48,random(),1],index*4);
    } else {
      const item = embers[Math.floor(random()*embers.length)] ?? samples[Math.floor(random()*samples.length)];
      item.point.toArray(from, index * 3);
      timing.set([random(), .42+random()*.62, random(), 2], index * 4);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(from, 3));
  geometry.setAttribute('aTarget', new THREE.BufferAttribute(to, 3));
  geometry.setAttribute('aTiming', new THREE.BufferAttribute(timing, 4));
  geometry.setAttribute('aEmission',new THREE.BufferAttribute(emission,1));
  const material = new THREE.ShaderMaterial({
    uniforms: {uAge: {value: 0}, uHeat: {value: 0}, uDpr: {value: 1}, uPathScale: {value:1},
      uWordMatrix: {value: new THREE.Matrix4()}, uEmberWind: {value: new THREE.Vector2()}},
    vertexShader: `
      attribute vec3 aTarget;
      attribute vec4 aTiming;
      attribute float aEmission;
      uniform float uAge, uHeat, uDpr, uPathScale;
      uniform mat4 uWordMatrix;
      uniform vec2 uEmberWind;
      varying float vAlpha, vHeat, vEmber;
      void main() {
        float t = (uAge - aTiming.x) / aTiming.y;
        float seed = aTiming.z;
        vec3 point = position*uPathScale;
        float pixels = mix(.64, 2.8, pow(seed, 5.));
        vHeat = 1.-clamp(t, 0., 1.);
        vEmber = 0.;
        vAlpha = smoothstep(0.,.14,t) * (1.-smoothstep(.29,1.18,t));
        if (aTiming.w < .5) {
          float p = clamp(t, 0., 1.);
          float move = 1.-pow(1.-p, 3.);
          float sinceBirth = max(0.,uAge-aEmission);
          vec3 drift = vec3(-.51,(seed-.45)*.42,sin(seed*43.)*.32)*min(sinceBirth,.34);
          point = mix(point+drift*uPathScale,(uWordMatrix*vec4(aTarget,1.)).xyz,move);
          point += sin(p*3.14159265)*vec3(.13*sin(seed*62.+p*5.),.24*sin(seed*32.+p*6.),.18*cos(seed*48.+p*8.));
          vAlpha = smoothstep(aEmission,aEmission+.075,uAge)*(1.-smoothstep(.80,1.40,t))*(.15+.71*pow(seed,2.));
        } else if (aTiming.w > 1.5) {
          t = fract(uAge*(.75+seed*.39)+aTiming.x)*1.6;
          point = (uWordMatrix*vec4(position,1.)).xyz;
          float height=(1.-exp(-2.18*t))*(.45+aTiming.y*.93);
          point += vec3((seed-.5)*t*.48 + sin(t*5.+seed*90.)*.11*t,height,.10+.23*t*sin(seed*134.));
          point += vec3(uEmberWind*t*(.40+.30*seed),0.);
          float awake=smoothstep(.28+.61*seed,.39+.61*seed,uHeat);
          vAlpha = awake*smoothstep(0.,.087,t)*(1.-smoothstep(.32,aTiming.y,t))*(.58+.39*seed);
          vHeat = 1.-clamp(t/aTiming.y,0.,1.);
          vEmber = 1.;
          pixels = mix(.75,3.6,pow(seed,3.))*(.55+.45*vHeat);
        } else {
          point += vec3(-.56,(seed-.5)*.52,sin(seed*55.)*.29)*max(0.,t)*uPathScale;
        }
        gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
        gl_PointSize=max(1.,pixels*uDpr);
      }`,
    fragmentShader: `
      varying float vAlpha, vHeat, vEmber;
      void main() {
        if(vAlpha<.001) discard;
        float r=length(gl_PointCoord*2.-1.);
        float circle=(1.-smoothstep(.09,1.,r));
        vec3 color=mix(vec3(1.26,.59,.15),vec3(2.1,1.79,1.16),vHeat);
        if(vEmber>.5){
          color=mix(vec3(.20,.015,.003),vec3(1.52,.23,.025),smoothstep(.05,.55,vHeat));
          color=mix(color,vec3(3.55,2.38,1.24),smoothstep(.5,1.,vHeat));
        }
        gl_FragColor=vec4(color,circle*vAlpha);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const particles = new THREE.Points(geometry, material);
  particles.frustumCulled = false;
  particles.name = 'ForgeTrail';
  particles.renderOrder = 3;
  return particles;
}
