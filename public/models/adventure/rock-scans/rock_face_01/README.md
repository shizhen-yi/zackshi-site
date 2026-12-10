# Rock Face 01

Photogrammetry-style natural rock formation from [Poly Haven](https://polyhaven.com/a/rock_face_01).

- Author: Dario Barresi
- License: CC0 1.0 (public domain dedication)
- Source API: https://api.polyhaven.com/info/rock_face_01
- Download API: https://api.polyhaven.com/files/rock_face_01
- Resolution: 2K JPEG PBR maps
- Geometry: 11,106 vertices / 20,174 triangles (Poly Haven source metadata)
- Downloaded: 2026-11-12

The glTF references `rock_face_01.bin` and the three files in `textures/`.
The binary is shared by Poly Haven's resolution variants; the 2K glTF and
texture URLs are recorded in `source.json`.

`rock_face_01_lod.gltf` is a runtime LOD generated from the official 2K glTF
with Blender 5.1.1's Decimate COLLAPSE modifier at ratio 0.25. It contains
5,042 triangles / 3,117 vertices and reuses the same 2K PBR JPEGs. The
original 20K source files remain beside it unchanged.

`rock_face_01_runtime.gltf` points the diffuse map to
`rock_face_01_diff_2k_runtime.webp` (quality 90, effort 6). Lossless WebP was
larger for the normal and ARM maps, so those remain JPEG at 2048×2048.
The glTF keeps the JPEG as the core source and advertises the WebP through
`EXT_texture_webp`, allowing GLTFLoader and other readers to fall back to the
JPEG when WebP is unavailable.

## Adventure world usage (RC11)

The runtime scene uses `rock_face_01_runtime.gltf` in
`world/adventure/rock-escarpments.ts`. One loaded 5,042-triangle LOD mesh is
placed as five instances in one `InstancedMesh` draw call. The authored
outcrops sit on the basin outer rim at radii 54–64 m, face inward, and embed
their lower edge using terrain samples; the verified transformed nearest
vertex is 53.56 m from the world origin, outside the 44 m playable basin. The
geometry has an asymmetric fold-down over the outer 18%/16% side bands toward
the original minimum Y minus 0.30 m, while the centre relief is retained. The
grounding pass samples 412 untouched centre-foot vertices, uses their
15th-percentile terrain offset, and applies a further 0.15 m burial; all
transformed placement samples were finite in the verification pass.

All five instances use the existing local CC0 scan and its local PBR maps under
this directory. No runtime network asset is introduced. The source and license
record remain `source.json` and this README.

The three signature landmarks are separate procedural application geometry, not
additional downloaded assets. `world/adventure/legacy-landmarks.ts` retains the
PainBomber acoustic receiver, Zhiji stepped archive, and VirtualPad duality
consoles, and adds merged physical brushed-metal detail geometry: approximately
142 slender six-sided cylinder segments / 3.4k triangles across three detail
meshes (one additional draw per landmark). Their detail material follows the
existing discovery/reveal intensity and uses the world's cold silver and muted
champagne palette.

The 2K ASTC runtime derivatives live in `public/textures/rock-gpu/escarpment-*.ktx`.
They use these same CC0 maps, preserve the glTF image row order, and include a
complete mip chain. The diffuse map is sRGB. Normals and material properties
are linear. Devices without ASTC use the runtime WebP and JPEG maps documented
above.
