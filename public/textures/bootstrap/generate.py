"""Generate the isolated RC20 bootstrap texture candidates.

Run from the adventure-world repository root:
    python3 public/textures/bootstrap/generate.py

Only public/textures/bootstrap is written. The source 2K files are never
modified. Normal maps are resized as vectors: RGB is decoded to [-1, 1], each
component is Lanczos-resized, every destination pixel is normalized again, and
the result is encoded back to RGB JPEG 4:4:4.
"""

from pathlib import Path

import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parents[3]
OUT = Path(__file__).resolve().parent

ASSETS = {
    "rock-01": {
        "diff": ROOT / "public/textures/rock-01/rock_01_diff_2k.jpg",
        "normal": ROOT / "public/textures/rock-01/rock_01_nor_gl_2k.jpg",
        "arm": ROOT / "public/textures/rock-01/rock_01_arm_2k.jpg",
    },
    "alpine-ground": {
        "diff": ROOT / "public/textures/alpine-ground/aerial_grass_rock_diff_2k.jpg",
        "normal": ROOT / "public/textures/alpine-ground/aerial_grass_rock_nor_gl_2k.jpg",
        "arm": ROOT / "public/textures/alpine-ground/aerial_grass_rock_arm_2k.jpg",
    },
    "boulder-01": {
        "diff": ROOT / "public/models/adventure/rock-scans/boulder_01/textures/boulder_01_diff_2k.jpg",
        "normal": ROOT / "public/models/adventure/rock-scans/boulder_01/textures/boulder_01_nor_gl_2k.jpg",
        "arm": ROOT / "public/models/adventure/rock-scans/boulder_01/textures/boulder_01_arm_2k.jpg",
    },
    "rock-face-01": {
        "diff": ROOT / "public/models/adventure/rock-scans/rock_face_01/textures/rock_face_01_diff_2k.jpg",
        "normal": ROOT / "public/models/adventure/rock-scans/rock_face_01/textures/rock_face_01_nor_gl_2k.jpg",
        "arm": ROOT / "public/models/adventure/rock-scans/rock_face_01/textures/rock_face_01_arm_2k.jpg",
    },
}


def resize_rgb(source: Path, size: tuple[int, int]) -> Image.Image:
    return Image.open(source).convert("RGB").resize(size, Image.Resampling.LANCZOS)


def resize_normal_vector(source: Path, size: tuple[int, int]) -> Image.Image:
    source_rgb = np.asarray(Image.open(source).convert("RGB"), dtype=np.float32) / 255.0
    vector = source_rgb * 2.0 - 1.0
    components = []
    for channel in range(3):
        component = Image.fromarray(vector[:, :, channel], mode="F").resize(size, Image.Resampling.LANCZOS)
        components.append(np.asarray(component, dtype=np.float32))
    resized = np.stack(components, axis=2)
    length = np.linalg.norm(resized, axis=2, keepdims=True)
    resized /= np.maximum(length, 1e-8)
    encoded = np.clip((resized * 0.5 + 0.5) * 255.0, 0.0, 255.0).round().astype(np.uint8)
    return Image.fromarray(encoded, mode="RGB")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, files in ASSETS.items():
        resize_rgb(files["diff"], (1024, 1024)).save(OUT / f"{name}_diff_1k.webp", "WEBP", quality=85, method=6)
        resize_normal_vector(files["normal"], (512, 512)).save(
            OUT / f"{name}_normal_512.jpg", "JPEG", quality=90, subsampling=0, optimize=True
        )
        resize_rgb(files["arm"], (512, 512)).save(OUT / f"{name}_arm_512.webp", "WEBP", quality=85, method=6)


if __name__ == "__main__":
    main()
