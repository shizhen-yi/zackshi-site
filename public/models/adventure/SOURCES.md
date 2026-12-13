# Adventure character candidate

## explorer.glb (source: Soldier.glb)

- Local runtime file: `public/models/adventure/explorer.glb`, repacked from the original `Soldier.glb`.
- Source: `https://github.com/mrdoob/three.js/blob/dev/examples/models/gltf/Soldier.glb`
- Raw source: `https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Soldier.glb`
- The three.js repository and example code are MIT-licensed (`LICENSE.txt`
  is kept beside the binary). The embedded character is **Vanguard by T.
  Choonyung**, supplied through Adobe Mixamo, and is covered by Mixamo's asset
  terms rather than by the three.js MIT license. The three.js example itself
  credits the model as “model from mixamo.com”.
- Source SHA-256: `dfb230fc1f942f259dd00281a1186953ad602fc5d69067ce63e24b2aa439736b`
- Source size: 2,160,468 bytes (2.06 MiB)
- Runtime SHA-256: `3a1e6e1285b75da46ea932692ca5e4d8c5ce9cfa38672aa675e3d497588253e9`
- Runtime size: 1,496,988 bytes (1.43 MiB)
- Format: glTF 2.0 binary, Blender glTF exporter 1.2.0

The runtime GLB shares identical texture coordinates across all seven UV
sets on each mesh. Joint indices and weights use tightly packed buffers.
The export shares identical animation data and omits redundant binary
layout metadata. It retains the original images, vertex positions, bone
hierarchy, and all four clips. The weights of 65 vertices are stored with
the same normalization that Three.js applied when loading the source.
The loaded attributes and animation tracks were checked against the source
in commit `5ada224` with the site's GLTFLoader.

The asset contains a skinned humanoid with a Mixamo-style skeleton. The GLB has 2
meshes (`vanguard_Mesh`, `vanguard_visor`), 49-joint body skin plus a 2-joint
visor skin, and these clips: `Idle`, `Walk`, `Run`, and `TPose`. It is suitable
for a real third-person controller prototype and is not a block/pixel character.

Adobe's official Mixamo FAQ says characters and animations may be used royalty
free in personal, commercial, and non-profit projects, including video games:
`https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html` (FAQ updated
2021-09-14). The Mixamo additional terms also prohibit using Mixamo content to
create, train, test, or improve AI/ML systems:
`https://wwwimages2.adobe.com/content/dam/cc/en/legal/servicetou/Mixamo-Addl-Terms-en_US-20210623.pdf`.

This FAQ supports embedding the character in the interactive website/game as
part of the finished experience. It does not say that the raw `Soldier.glb` may
be redistributed or resold as a standalone model or asset pack, so this project
keeps it as an application asset and will not publish it as a separate download.
Keep the attribution `Vanguard by T. Choonyung — Adobe Mixamo` with the deployed
site and keep this source record. The specific character provenance is also
documented by the three.js example page:
`https://threejs.org/examples/webgl_animation_skinning_blending.html`.

This is a practical licensed prototype asset, not a claim that it is a final AAA
hero model. For the final bar, the site should add authored expedition gear,
material tuning, contact shadows, a capsule collider, and camera/animation
polish.

## Blender inspection (2026-11-12)

Blender 5.1.1 imported the GLB successfully. The authored character meshes are
`vanguard_Mesh` (7,325 vertices) and `vanguard_visor` (109 vertices), with
materials `VanguardBodyMat` and `Vanguard_VisorMat`; Blender also reports an
import helper `Icosphere` with no material slot. The character mesh bounds are
approximately `x -0.388..0.372`, `y -0.358..0.496`, `z -0.001..1.728` in the
asset's local coordinate system, so Z is up and the feet sit near Z=0. The
armature imports at zero rotation/translation with a 0.01 scale, which is normal
for this glTF export and should be handled by the loader's model scale rather
than by editing the source file.

## Integration notes

Use `GLTFLoader` and `AnimationMixer`. Select `Idle` at rest, cross-fade to
`Walk` or `Run` while the controller has non-zero velocity, and rotate the
character toward the camera-relative movement vector. Keep the model upright
with its root at the terrain contact plane; inspect its bounding box after load.

## Authored expedition attachment (RC3, 2026-11-12)

The application now attaches a custom rounded expedition pack, curved straps,
a bronze meridian dial with instanced graduation marks, and fine tubing to
`mixamorig:Spine2`. These are procedural Three.js meshes in
`world/adventure/explorer-gear.ts`; they do not replace or modify the licensed
base character. Model anatomy remains the Vanguard asset, rather than an
independently sculpted AAA hero. Geometry uses measured GLB bone transforms and
compensates the bone's ~0.01 world scale once at the attachment group. The
pack uses capsule surfaces and a small grayscale woven detail texture.

Body and visor receive separate roughness/metalness settings and anisotropic
texture sampling. Walking attachment was checked in the browser; no claim of
cloth simulation, facial animation or hand-authored jump animation is made.

## RC12 authored front harness measurement (2026-11-13)

The front harness added in `world/adventure/explorer-gear.ts` is a single
brushed-silver draw: two 12-segment, six-sided tube rails plus one beveled
extruded chest plate. The constructed geometry is **368 triangles / 422 source
vertices**. A bronze torus, center rib, and four calibration ticks add exactly
**348 triangles**, merged into the existing bronze hard-parts draw. Its one
silver color draw is offset by merging the existing compass base and cable into
their shared `bronzeDark` draw, so the complete gear remains at
**5 color draws** (RC12 color-draw delta **0**); cast shadows add one shadow-map
pass when enabled. The two waist catches remain merged into the existing bronze
draw.

The GLB was parsed with `GLTFLoader` and normalized with the same runtime target
height of 1.87 m. Raw height is 1.832203 m; the normalization factor is
1.020629, and Spine2's resulting world scale is 0.0102063. The visor and the
Spine2 basis confirm that the character-facing side is world negative Z after
the bone transform; therefore the rails/plate's Spine2-local +Z placement is
intentional rather than a guessed world-axis offset. CPU sampling of 8 evenly
spaced times in each `Idle` (1.967 s), `Walk` (1.033 s), and `Run` (0.700 s)
clip found nearest-vertex distances of 0.9–99.0 mm as a coarse screen only; this
is not a signed surface distance and does not by itself prove contact or lack
of penetration. A CPU ray from the chest-plate outward shell toward the body
intersects the fully skinned body triangle mesh at 29.0–32.6 mm across all 24
Idle/Walk/Run samples. This supports the chest-center depth, but browser
front/side visual QA remains required. The machine-readable run is recorded at
`outputs/adventure-world/explorer-gear-rc12-measurement.json`.

## starwing.glb

Starwing is an original armored dragon for Emerald Star Valley, modeled
and rigged in Blender 5.1. The projected texture on the scales and wing
membranes comes from the original ImageGen dragon concept. The deployed
GLB has 23 joints, two skinned primitives, 16,668 triangles and one
embedded WebP texture. A shared joint draws the eyelids over fixed irises.
The lids, cheek plates and fangs share the vertex-coloured material.
Signed 16-bit normals (`KHR_mesh_quantization`) keep the model under
530 KiB without reducing position precision. It has no baked clips.

The first desktop summon loads the model. `world/adventure/starwing.ts`
samples the ground under each paw once per summon and drives the legs,
wings, jaw, head and tail during takeoff and flight, while
`world/adventure/riding-pose.ts` poses the explorer separately.
The illustrated cover `public/images/adventure/starwing-valley.webp`
was created with ImageGen using the design and rendered model as references.
The About panel and text edition share its full-resolution AVIF rendition
(`starwing-valley.avif`, 1672 × 941). It was encoded by the Next.js image
optimizer at quality 75. Both views fall back to the WebP above.
