import * as THREE from 'three';
import {ImprovedNoise} from 'three/addons/math/ImprovedNoise.js';
import {VALLEY_SUN_DIRECTION_GLSL} from './prologue-sky';

const WORLD_SIZE = 580;
const GRID = 240;
export {GRID as MOUNTAIN_GRID};

function fbm(noise: ImprovedNoise, x: number, z: number, seed: number) {
  return noise.noise(x * .012, z * .012, seed) * .58
    + noise.noise(x * .028, z * .028, seed + 11) * .27
    + noise.noise(x * .064, z * .064, seed + 23) * .15;
}

function makeTriPlanarMaterial(parent: THREE.Group) {
  const source = parent.userData.stoneMap as THREE.Texture | undefined;
  const map = source?.clone();
  const textures = parent.userData.extraTextures as THREE.Texture[] | undefined;
  if (map) {
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    // This is a distant-only clone; keep near-ground texture anisotropy intact
    // while reducing anisotropic filtering across the broad mountain silhouette.
    map.anisotropy = Math.min(2, source?.anisotropy || 2);
    map.needsUpdate = true;
    textures?.push(map);
  }
  const parameters: THREE.MeshStandardMaterialParameters = {
    vertexColors: true,
    roughness: .98,
    metalness: .02,
    // The terrain already supplies the real geometric normal. A UV normal
    // map would stretch on the cliffs, so distant relief stays inexpensive.
  };
  if (map) parameters.map = map;
  const material = new THREE.MeshStandardMaterial(parameters);
  if (map) {
    // The environment reveal hook adds a dawn pass to this material only.
    // Keeping the marker on the material avoids another draw or shader variant
    // for the rest of the scene.
    material.userData.mountainDawnReveal = true;
    material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aMountainSnow; varying vec3 vMountainWorld; varying vec3 vMountainNormal; varying float vMountainSnow;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvMountainNormal = normalize(mat3(modelMatrix) * objectNormal);')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMountainWorld = (modelMatrix * vec4(transformed,1.0)).xyz; vMountainSnow = aMountainSnow;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vMountainWorld; varying vec3 vMountainNormal;
          varying float vMountainSnow;
          float mountainBumpHeight;
        `)
        .replace('#include <map_fragment>', `
          vec3 mountainNormal = normalize(vMountainNormal);
          vec3 mountainWeights = pow(abs(mountainNormal), vec3(4.0));
          mountainWeights /= max(dot(mountainWeights, vec3(1.0)), .0001);
          const float mountainScale = .12;
          vec3 mountainX = texture2D(map, vMountainWorld.yz * mountainScale).rgb;
          vec3 mountainY = texture2D(map, vMountainWorld.xz * mountainScale).rgb;
          vec3 mountainZ = texture2D(map, vMountainWorld.xy * mountainScale).rgb;
          vec3 mountainColor = mountainX * mountainWeights.x + mountainY * mountainWeights.y + mountainZ * mountainWeights.z;
          // Warm mineral faces follow the same key as the real valley
          // shadows. Sheltered gullies keep their cooler slate.
          float mountainShelf = smoothstep(.28,.8,mountainNormal.y);
          float sunFace = smoothstep(.08,.78,dot(mountainNormal,${VALLEY_SUN_DIRECTION_GLSL}));
          vec3 mountainMineral = mix(vec3(.87,.97,1.13),vec3(1.24,1.095,.89),sunFace*(.69+.31*mountainShelf));
          diffuseColor.rgb *= mountainColor * mountainMineral;
          float mineralGrain=dot(mountainColor,vec3(.299,.587,.114));
          float folds=.50+.50*sin(vMountainWorld.x*.152+sin(vMountainWorld.z*.16)*1.72+vMountainWorld.y*.53);
          float covered=smoothstep(.40,.93,mountainNormal.y+.24*folds-.12);
          float greenCliffs=covered*(1.-smoothstep(44.,73.,vMountainWorld.y));
          vec3 understory=mix(vec3(.027,.088,.059),vec3(.094,.237,.070),clamp(folds*.42+mineralGrain*.42+sunFace*.22,0.,1.));
          diffuseColor.rgb=mix(diffuseColor.rgb,understory*(.66+.65*mineralGrain),greenCliffs*.77);
          float seam=sin(vMountainWorld.y*2.85+vMountainWorld.x*.31+folds*1.16);
          float seams=(1.-smoothstep(.08,.32,abs(seam)))*(1.-covered);
          diffuseColor.rgb*=mix(vec3(1.),vec3(.70,.75,.73),seams*.52);
          // Residual frost is vertex-baked into sheltered breaks. Reuse the
          // already sampled rock grain so the snow stays mineral and thin,
          // rather than becoming a second full-resolution texture layer.
          vec3 frost = mix(vec3(.59,.52,.41), mountainColor * vec3(1.12,1.09,1.03), .42);
          diffuseColor.rgb = mix(diffuseColor.rgb, frost, vMountainSnow * .24);
          // Reuse the triplanar result above as a cheap height proxy. The
          // derivatives describe rock grain without another texture fetch.
          mountainBumpHeight = dot(mountainColor, vec3(.299, .587, .114));
        `)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          // Mikkelsen surface-gradient bump, with every vector in view space.
          // World units keep the grain amplitude independent of viewport size.
          vec3 mountainDx=dFdx(-vViewPosition),mountainDy=dFdy(-vViewPosition);
          vec3 mountainR1=cross(mountainDy,normal),mountainR2=cross(normal,mountainDx);
          float mountainDet=dot(mountainDx,mountainR1)*faceDirection;
          float mountainDistanceFade=1.-smoothstep(180.,280.,length(vViewPosition));
          vec2 mountainHeightD=vec2(dFdx(mountainBumpHeight),dFdy(mountainBumpHeight))*.26*mountainDistanceFade;
          vec3 mountainGradient=sign(mountainDet)*(mountainHeightD.x*mountainR1+mountainHeightD.y*mountainR2);
          if(abs(mountainDet)>1e-8)normal=normalize(abs(mountainDet)*normal-mountainGradient);
        `)
        .replace('#include <fog_fragment>', `
          #if defined(USE_FOG) && defined(FOG_EXP2)
            // More of the viewing ray crosses dense air at the foot of a
            // massif. Keep the summit's relief while the lower ranges recede.
            float basinAir = 1. - smoothstep(2., 34., vMountainWorld.y);
            float opticalDepth = fogDensity * vFogDepth;
            float air = 1. - exp(-opticalDepth * opticalDepth * mix(.35, 1.58, basinAir));
            vec2 sunBearing = normalize((${VALLEY_SUN_DIRECTION_GLSL}).xz);
            float sunrise = basinAir * smoothstep(-.14,.84,dot(normalize(vMountainWorld.xz),sunBearing));
            vec3 blueAir = fogColor * vec3(.77, .98, 1.19);
            vec3 amberAir = fogColor * vec3(1.29, 1.10, .89);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(blueAir, amberAir, sunrise * .68), air);
          #else
            #include <fog_fragment>
          #endif
        `);
    };
    material.customProgramCacheKey = () => 'distant-mountains-triplanar-forested-strata';
  }
  return material;
}

/** Build the identity-position distant relief used by the shared particle world. */
export function buildMountainGeometry() {
  const noise = new ImprovedNoise();
  const peaks = [
    [-100, -100, 37, 42], [-42, -132, 42, 39], [35, -160, 45, 50],
    [105, -100, 34, 42], [150, -20, 40, 54], [-150, 15, 38, 49],
    [50, 150, 33, 50], [-75, 150, 36, 50],
  ];
  // Long axes keep the new relief reading as authored mountain structure,
  // rather than a repeated noise texture. Each massif gets one broad fold and
  // one offset weathered cut, both enclosed by that massif's existing falloff.
  const ridgeAngles = [-.38, .52, -.12, .71, -.64, .27, .46, -.55];
  const spurLengths = [38, 25, 49, 31, 42, 35, 26, 36];
  const spurOffsets = [-9, -6, 13, 8, -10, 12, -7, 8];
  // The sunlit rib runs downslope from the northern summit. A narrow gully
  // alongside it gives the face a distinct shadow during the landing shot.
  const summitX = 35, summitZ = -162;
  const ribDx = 17 - summitX, ribDz = -96 - summitZ;
  const ribLength = Math.hypot(ribDx, ribDz);
  const inverseRibLengthSquared = 1 / (ribLength * ribLength);
  const crossX = -ribDz / ribLength, crossZ = ribDx / ribLength;
  const positions: number[] = [];
  const indices: number[] = [];
  const geological = new Float32Array((GRID + 1) * (GRID + 1));
  const heights = new Float32Array((GRID + 1) * (GRID + 1));
  const snowCoverage = new Float32Array((GRID + 1) * (GRID + 1));
  for (let j = 0; j <= GRID; j += 1) {
    for (let i = 0; i <= GRID; i += 1) {
      const x = (i / GRID - .5) * WORLD_SIZE;
      const z = (j / GRID - .5) * WORLD_SIZE;
      const radius = Math.hypot(x, z);
      let massif = 1.5;
      for (let peakIndex = 0; peakIndex < peaks.length; peakIndex += 1) {
        const [px, pz, ph, pw] = peaks[peakIndex];
        const dx = x - px, dz = z - pz;
        const broadMassif = Math.exp(-(dx * dx + dz * dz) / (pw * pw));
        const angle = ridgeAngles[peakIndex];
        const axis = dx * Math.cos(angle) + dz * Math.sin(angle);
        const cross = -dx * Math.sin(angle) + dz * Math.cos(angle);
        // A broad asymmetric summit gives the massif a readable crown while
        // the offset spur keeps it from becoming a repeated cone silhouette.
        const summitRadius = Math.sqrt(axis * axis / (pw * pw * .28) + (cross - pw * .04) ** 2 / (pw * pw * .12));
        const summit = Math.exp(-summitRadius * 1.2) * ph * .42;
        const spur = Math.exp(-((axis + pw * .34) ** 2 / (pw * pw * .62) + (cross + pw * .18) ** 2 / (pw * pw * .075))) * ph * .14;
        massif += ph * .64 * broadMassif + summit + spur;
      }
      // Low-frequency domain warp breaks the repeated diagonal ridge field;
      // the mid-frequency term then cuts real erosion channels into it.
      const warpX = noise.noise(x * .008, z * .008, 101.2) * 18;
      const warpZ = noise.noise(x * .008, z * .008, 117.8) * 18;
      const wx = x + warpX, wz = z + warpZ;
      const ridgeA = 1 - Math.abs(noise.noise(wx * .012, wz * .019, 3.7));
      const ridgeB = 1 - Math.abs(noise.noise(wx * .027, wz * .041, 17.2));
      const ridgeC = 1 - Math.abs(noise.noise(wx * .061, wz * .083, 71.4));
      const spine = Math.pow(Math.max(0, ridgeA), 2.7) * 15
        + Math.pow(Math.max(0, ridgeB), 3.4) * 6
        + Math.pow(Math.max(0, ridgeC), 4.2) * 2.2;
      const alongRib = ((x - summitX) * ribDx + (z - summitZ) * ribDz) * inverseRibLengthSquared;
      const ribT = THREE.MathUtils.clamp(alongRib, 0, 1);
      const ribX = summitX + ribDx * ribT, ribZ = summitZ + ribDz * ribT;
      const crossRib = (x - ribX) * crossX + (z - ribZ) * crossZ;
      const taper = Math.sin(Math.PI * Math.min(1, ribT * 1.12)) ** .72;
      const sunlitRib = Math.exp(-((crossRib + 3.6) ** 2) / (10 ** 2))
        * Math.exp(-((ribT - .34) ** 2) / .52) * taper;
      const leeGully = Math.exp(-((crossRib - 5.8) ** 2) / (2.8 ** 2))
        * Math.exp(-((ribT - .46) ** 2) / .42) * taper;
      const ribHeight = sunlitRib * 8.5 - leeGully * 5.2;
      let structuralRidge = 0;
      let faultCut = 0;
      peaks.forEach(([px, pz, ph, pw], peakIndex) => {
        const dx = x - px, dz = z - pz;
        const massifEnvelope = Math.exp(-(dx * dx + dz * dz) / (pw * pw * 1.7));
        if (massifEnvelope < .025) return;
        const angle = ridgeAngles[peakIndex];
        const axis = dx * Math.cos(angle) + dz * Math.sin(angle);
        const cross = -dx * Math.sin(angle) + dz * Math.cos(angle);
        const crossWarp = noise.noise(dx * .018, dz * .018, 401 + peakIndex * 13.7) * pw * .13;
        const warpedCross = cross + crossWarp;
        const ridgeWidth = pw * .115;
        const ridgeLine = Math.exp(-((warpedCross - pw * .05) ** 2) / (ridgeWidth * ridgeWidth))
          * Math.exp(-(axis * axis) / (pw * pw * 1.15));
        const faultWidth = pw * .038;
        const faultLine = Math.exp(-((warpedCross + pw * .24) ** 2) / (faultWidth * faultWidth))
          * Math.exp(-(axis * axis) / (pw * pw * 1.35));
        structuralRidge += ridgeLine * massifEnvelope * (3.3 + ph * .075);
        faultCut += faultLine * massifEnvelope * (1.6 + ph * .034);

        // A spur forks away from the main fold and narrows into its shoulder.
        // Cut the adjacent drainage channel on the same curve.
        const branchT = THREE.MathUtils.clamp((axis+pw*.08)/spurLengths[peakIndex],0,1);
        const branchShape = Math.sin(Math.PI*branchT);
        if(branchShape<.01)return;
        const spurCross = warpedCross-pw*.05-spurOffsets[peakIndex]*branchT**.8;
        const spurWidth = pw*(.16-.09*branchT);
        const tributary = spurCross-Math.sign(spurOffsets[peakIndex])*spurWidth*.89;
        structuralRidge += Math.exp(-((spurCross/spurWidth)**2))*branchShape*massifEnvelope*ph*.105;
        faultCut += Math.exp(-((tributary/(pw*.059))**2))*branchShape*massifEnvelope*ph*.068;
      });
      const erosion = noise.noise(wx * .047, wz * .061, 211.4) * 4.2
        + noise.noise(wx * .11, wz * .13, 223.1) * 1.5;
      const gullies = fbm(noise, wx, wz, 41.5) * 2.8 + erosion;
      const rawMountain = massif + spine + gullies + ribHeight + structuralRidge - faultCut;
      // A hard ceiling flattened the added summits into mesas. A smooth knee
      // keeps every ridge's gradient while bounding the overall silhouette.
      const summitExcess = Math.max(0, rawMountain - 70);
      const mountain = Math.max(-3, Math.min(rawMountain, 70) + 20 * (1 - Math.exp(-summitExcess / 20)));
      const inner = THREE.MathUtils.smoothstep(radius, 66, 112);
      const height = THREE.MathUtils.lerp(-8.5, mountain * .78, inner);
      const index = j * (GRID + 1) + i;
      geological[index] = fbm(noise, wx * .72, wz * .72, 309.2);
      heights[index] = height;
      positions.push(x, height, z);
    }
  }
  for (let j = 0; j < GRID; j += 1) {
    for (let i = 0; i < GRID; i += 1) {
      const a = j * (GRID + 1) + i, b = a + 1, c = a + GRID + 1, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  const colors = new Float32Array(positions.length);
  const rock = new THREE.Color('#bdc3bd');
  const deepRock = new THREE.Color('#43545c');
  const weathered = new THREE.Color('#7d827b');
  const moss = new THREE.Color('#658354');
  for (let i = 0; i <= GRID; i += 1) {
    for (let j = 0; j <= GRID; j += 1) {
      const index = j * (GRID + 1) + i;
      const slope = THREE.MathUtils.smoothstep(1 - normals.getY(index), .12, .72);
      const altitude = THREE.MathUtils.smoothstep(heights[index], 8, 40);
      const geology = THREE.MathUtils.clamp(.5 + geological[index] * .5, 0, 1);
      const left=heights[j*(GRID+1)+Math.max(0,i-1)],right=heights[j*(GRID+1)+Math.min(GRID,i+1)];
      const near=heights[Math.max(0,j-1)*(GRID+1)+i],far=heights[Math.min(GRID,j+1)*(GRID+1)+i];
      // Curvature is baked once: light mineral ridges and darker weathered
      // gullies remain legible without extra fragments, maps or geometry.
      const cavity=THREE.MathUtils.smoothstep((left+right+near+far)*.25-heights[index],.02,.75);
      const ridge=THREE.MathUtils.smoothstep(heights[index]-(left+right+near+far)*.25,.03,.6);
      // Keep snow to high, sheltered cuts and broken crystalline shelves.
      // It fades before the broad summit cap, so the silhouette remains rock.
      const localAltitude = THREE.MathUtils.smoothstep(heights[index], 18, 46);
      const shelteredGully = THREE.MathUtils.smoothstep(cavity, .18, .72);
      const brokenShelf = THREE.MathUtils.smoothstep(ridge, .16, .62)
        * THREE.MathUtils.smoothstep(1 - normals.getY(index), .10, .62)
        * (.55 + geology * .45);
      snowCoverage[index] = THREE.MathUtils.clamp(localAltitude * (shelteredGully * .72 + brokenShelf * .28), 0, .86);
      const tone = deepRock.clone().lerp(rock, .22 + geology * .36 + altitude * .2 + ridge*.2);
      tone.lerp(deepRock,slope*.26);
      tone.lerp(weathered,(1-slope)*cavity*.28).multiplyScalar(1-cavity*.18);
      const x = positions[index * 3], z = positions[index * 3 + 2];
      const wetFace = THREE.MathUtils.smoothstep(-z, 62, 94) * (1 - THREE.MathUtils.smoothstep(-z, 136, 169))
        * (1 - THREE.MathUtils.smoothstep(Math.abs(x), 39, 105));
      const growth = wetFace * (1 - .62 * slope) * (.19 + .31 * geology + .32 * cavity);
      tone.lerp(moss, growth);
      colors[index * 3] = tone.r;
      colors[index * 3 + 1] = tone.g;
      colors[index * 3 + 2] = tone.b;
    }
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aMountainSnow', new THREE.Float32BufferAttribute(snowCoverage, 1));
  return geometry;
}

export function makeDistantMountains(parent: THREE.Group, geometry = buildMountainGeometry()) {
  const material = makeTriPlanarMaterial(parent);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'MountainSurface';
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

