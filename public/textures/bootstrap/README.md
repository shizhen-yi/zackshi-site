# Bootstrap texture candidates

These startup textures are used by the adventure-world progressive loader.
They do not replace the original 2K files: originals are streamed after the
world, explorer and HDR have finished startup. Mapping and byte measurements
are in `manifest.json`. Runtime state distinguishes playable startup from
full-quality readiness; failed upgrades retain the startup texture.

Regenerate from the repository root with:

```bash
python3 public/textures/bootstrap/generate.py
```

The script writes only this directory. Diffuse maps are 1024 WebP quality 85;
ARM maps are 512 WebP quality 85. Normal maps are 512 JPEG quality 90 with
4:4:4 sampling. Normal reduction decodes RGB to `[-1, 1]`, Lanczos-resizes
each vector component, normalizes every destination pixel, and encodes RGB
again. This preserves a unit-length normal field after downsampling instead
of treating encoded color as ordinary color data.

The source assets and their licenses remain the existing Poly Haven CC0
records in the parent texture/model directories:

- [Rock 01](https://polyhaven.com/a/rock_01)
- [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock)
- [Boulder 01](https://polyhaven.com/a/boulder_01)
- [Rock Face 01](https://polyhaven.com/a/rock_face_01)

The current candidate set is 1,991,987 bytes before any runtime integration.
