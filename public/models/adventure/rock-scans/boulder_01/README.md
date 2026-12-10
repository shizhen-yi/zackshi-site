# Boulder 01 (runtime LOD)

Source: [Poly Haven Boulder 01](https://polyhaven.com/a/boulder_01)
License: CC0, verified on the official [Poly Haven license page](https://polyhaven.com/license).
Author: Rico Cilliers.

The official 2K glTF and 2K JPEG maps are retained in this folder. The runtime
LOD was produced with Blender 5.1.1 from the official glTF: exact duplicate
vertices were welded at `1e-5`, then a Collapse Decimate pass was applied with
ratio `0.04`, followed by a `0.45` budget pass. The resulting closed-volume
mesh is 2,644 polygons / approximately 2,644 triangles, with UVs and normals
preserved. The original `boulder_01_2k.gltf` and source binary are untouched.

Official API records 123,976 source tris and dimensions 1272.68 x 1830.73 x
1003.89 mm. Runtime files use 2K diffuse, GL normal, and ARM maps; combined
runtime LOD binary plus runtime diffuse and original normal/ARM maps is
8,310,037 bytes. The runtime diffuse is a same-resolution 2048x2048 WebP at
quality 90; the original JPEG diffuse remains intact for fallback/source use.

The 2K ASTC runtime derivatives live in `public/textures/rock-gpu/boulder-*.ktx`.
They use these same CC0 maps, preserve the glTF image row order, and include a
complete mip chain. The diffuse map is sRGB. Normals and material properties
are linear. Devices without ASTC use the runtime WebP and JPEG maps documented
above.
