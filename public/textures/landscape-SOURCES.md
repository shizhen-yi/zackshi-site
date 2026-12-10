# Landscape lighting asset

## Rainforest moss and loam

`rainforest/moss-loam.webp` is an original ImageGen asset, compressed to a
768 × 768 WebP for the walkable basin. It supplies only ground albedo. The
terrain shader retains the photographed mineral normals and masks out the paving.

> Use case: photorealistic-natural. Asset type: square seamless 3D game material albedo for a walkable alien rainforest. A lifelike macro orthographic straight-down scan of low dense emerald and jade moss carpeting wet dark basalt and deep brown forest loam, tiny fern sprouts and sparse bronze flecks of decomposed leaves, fine gray grit in the gaps, no objects more than 5 centimeters across. Fine organic microstructure with moss tips, pores and damp mineral grains at even scale. Even totally diffuse flat scan lighting, neither cast shadows nor specular highlights or baked directional light. Color variation mostly deep jade, blackened fern green and hints of amber in the leaf litter, never fluorescent. Texture extends edge to edge, tile seamlessly on all four boundaries, with no border, vignette, recognizable landmarks or repeated clumps. No text, no horizon, no large rocks, no water surface. Physically based material diffuse color only. Original ecosystem, no references to any franchise or artwork.

## Old-growth bark

`rainforest/old-growth-bark.webp` and `rainforest/old-growth-normal.webp` are
the diffuse and OpenGL normal channels of Rob Tuytel's CC0 scan. The original
1K JPEG files were checked against Poly Haven's listed MD5 hashes before
conversion to 864px and 768px WebP, respectively.
[Tree Bark 03](https://polyhaven.com/a/tree_bark_03) · [Asset license](https://polyhaven.com/license) · [Asset manifest](https://api.polyhaven.com/files/tree_bark_03)

## Spring reflections

`rainforest/spring-reflections.webp` contains five panoramas rendered from
the project’s rainforest scene, one for each spring in terrain order. Each
144-pixel strip stores square-root encoded linear radiance with a 2.4 range.
The probe is 12 centimetres above pool level. Moving fauna, the player and
water are excluded from the bake. Rebuild the atlas when the order or
location of the springs or their surrounding scene changes.

## Autumn Field (Pure Sky) — 1K HDR

- Local file: `landscape.hdr`
- Official asset page: https://polyhaven.com/a/autumn_field_puresky
- Official API record: https://api.polyhaven.com/files/autumn_field_puresky
- Direct official download: https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/autumn_field_puresky_1k.hdr
- Format: Radiance HDR (`file` identifies it as Radiance HDR image data)
- Size: 1,092,974 bytes (about 1.04 MiB)
- MD5: `f9a6bd6d95a55e2d677b8a84b7f53673`
- Authors listed by Poly Haven: Sergej Majboroda (original), Jarod Guest (sky edits)
- License: CC0, as shown on the asset page and Poly Haven's license page

Poly Haven states that its HDRIs are CC0 and may be used, redistributed, and
included in commercial products. This is the 1K HDR download, chosen to stay
under the requested 8 MiB budget. The Adventure runtime in `world/adventure/engine.ts` loads this asset for
image-based lighting. The visible sky remains a procedural shader; the HDR
is used as the scene environment.

`landscape-pmrem-v1.bin.gz` is the Three r184 prefiltered reflection atlas
derived from the HDR above. It keeps the original 768 × 1024 half-float
samples with lossless compression. Rebuild it after changing the HDR or
Three's prefilter with `node scripts/bake-landscape-environment.mjs`.
The source HDR remains available to the runtime as a fallback.

## Audit correction

The earlier roughness-map warning is withdrawn. Three.js's current shader reads
`texture2D(roughnessMap, uv).g` in
`node_modules/three/src/renderers/shaders/ShaderChunk/roughnessmap_fragment.glsl.js`;
the roughness map uses the green channel, not red. The environment code's direct
use of Poly Haven's ARM map therefore is not wrong on that specific channel
claim. AO and metallic channels remain separate concerns if the material later
needs them.

The character root animation is intentionally retained. The observed Hips
translation includes vertical motion and should not be deleted without testing
the resulting feet and locomotion.
