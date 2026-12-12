#!/usr/bin/env python3
"""
Nano Banana 3 Phase 4 & Phase 5 Asset Ingestion, Alpha Keying,
Seamless-Tiling Verification & OpenGL Normal-Map Synthesis Pipeline.

Usage:
  python3 scripts/process-nb3-assets.py --status
  python3 scripts/process-nb3-assets.py [--only phase4|phase5] [--dry-run] [--no-fix-seams]
  python3 scripts/process-nb3-assets.py --test-normal <albedo_path> <out_normal_webp>
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
INCOMING = ROOT / "incoming"
ADV_DIR = ROOT / "public/images/adventure"
RAINFOREST_DIR = ROOT / "public/textures/rainforest"
MANIFEST_PATH = ADV_DIR / "nb3-asset-manifest.json"
EXTS = (".png", ".webp", ".jpg", ".jpeg")


def find_incoming(stem: str) -> Path | None:
    for ext in EXTS:
        candidate = INCOMING / f"{stem}{ext}"
        if candidate.is_file():
            return candidate
    return None


def has_native_transparency(im: Image.Image) -> bool:
    if im.mode != "RGBA":
        return False
    alpha = np.asarray(im.getchannel("A"), dtype=np.uint8)
    transparent_ratio = float((alpha < 128).mean())
    return 0.05 < transparent_ratio < 0.98


def key_black_circular_seal(im: Image.Image, target_size: int = 512) -> Image.Image:
    """Extract a centered circular bronze seal from a pure-black backdrop (or preserve native alpha)."""
    if has_native_transparency(im):
        rgba = np.asarray(im.convert("RGBA"))
        alpha = rgba[:, :, 3]
        ys, xs = np.where(alpha > 32)
        if len(xs) > 0:
            x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
            bw, bh = x1 - x0 + 1, y1 - y0 + 1
            side = int(round(max(bw, bh) * 1.05))
            crop = im.convert("RGBA").crop((x0, y0, x1 + 1, y1 + 1))
            canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
            canvas.paste(crop, ((side - bw) // 2, (side - bh) // 2))
            return canvas.resize((target_size, target_size), Image.Resampling.LANCZOS)
        return im.convert("RGBA").resize((target_size, target_size), Image.Resampling.LANCZOS)

    arr = np.asarray(im.convert("RGB"), dtype=np.float32)
    H, W, _ = arr.shape
    luma = 0.2126 * arr[:, :, 0] + 0.7152 * arr[:, :, 1] + 0.0722 * arr[:, :, 2]
    maxc = arr.max(axis=2)

    is_black = (luma < 11.0) & (maxc < 15.0)
    labeled, _ = ndimage.label(is_black)
    corners = {labeled[0, 0], labeled[0, W - 1], labeled[H - 1, 0], labeled[H - 1, W - 1]} - {0}
    bg_mask = np.isin(labeled, list(corners))

    fg_raw = ~bg_mask
    fg_lab, fg_num = ndimage.label(fg_raw)
    if fg_num > 0:
        fg_sizes = ndimage.sum(fg_raw, fg_lab, range(fg_num + 1))
        main_fg = fg_lab == int(np.argmax(fg_sizes[1:]) + 1)
    else:
        main_fg = fg_raw
    bg_mask = ~main_fg

    rim = ndimage.binary_dilation(bg_mask, iterations=2) & (~bg_mask)
    alpha = np.where(bg_mask, 0.0, 255.0)
    rim_a = np.clip((maxc - 7.0) / 36.0, 0.0, 1.0) * 255.0
    alpha = np.where(rim & (maxc < 43.0), rim_a, alpha)

    ys, xs = np.where(main_fg)
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
    bw, bh = x1 - x0 + 1, y1 - y0 + 1
    side = int(round(max(bw, bh) * 1.05))
    rgb = np.where((alpha < 2)[:, :, None], 0, arr)
    rgba = np.dstack([rgb.astype(np.uint8), alpha.astype(np.uint8)])
    crop = Image.fromarray(rgba).crop((x0, y0, x1 + 1, y1 + 1))
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(crop, ((side - bw) // 2, (side - bh) // 2))
    return canvas.resize((target_size, target_size), Image.Resampling.LANCZOS)


def key_white_parallax_layer(im: Image.Image, target_wh: tuple[int, int] = (1920, 1080)) -> Image.Image:
    """Preserve native RGBA alpha if present, else key uniform #FFFFFF backdrop with matte decontamination."""
    if has_native_transparency(im):
        return im.convert("RGBA").resize(target_wh, Image.Resampling.LANCZOS)

    arr = np.asarray(im.convert("RGB"), dtype=np.float32)
    H, W, _ = arr.shape
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    mn = np.minimum(np.minimum(r, g), b)
    sat = np.maximum(np.maximum(r, g), b) - mn
    dist_white = np.sqrt((255.0 - r) ** 2 + (255.0 - g) ** 2 + (255.0 - b) ** 2)

    is_white = (mn > 234.0) & (sat < 16.0)
    labeled, num = ndimage.label(is_white)
    # Remove white regions touching image borders or large open cutouts (> 40 px)
    sizes = ndimage.sum(is_white, labeled, range(num + 1))
    border_labels = (
        set(labeled[0, :].tolist())
        | set(labeled[H - 1, :].tolist())
        | set(labeled[:, 0].tolist())
        | set(labeled[:, W - 1].tolist())
    ) - {0}
    bg_mask = np.isin(labeled, list(border_labels)) | (sizes[labeled] >= 40)

    rim = ndimage.binary_dilation(bg_mask, iterations=2) & (~bg_mask)
    alpha = np.where(bg_mask, 0.0, 255.0)
    rim_a = np.clip((dist_white - 10.0) / 88.0, 0.0, 1.0) * 255.0
    alpha = np.where(rim & (dist_white < 98.0), rim_a, alpha)

    # Decontaminate white fringe on semi-transparent anti-aliased edge pixels
    a_norm = np.clip(alpha / 255.0, 0.06, 1.0)
    decontam = np.clip((arr - (1.0 - a_norm[:, :, None]) * 255.0) / a_norm[:, :, None], 0.0, 255.0)
    rgb = np.where((rim & (alpha > 0) & (alpha < 254))[:, :, None], decontam, arr)
    rgb = np.where((alpha < 2)[:, :, None], 0.0, rgb)

    rgba = np.dstack([rgb.astype(np.uint8), alpha.astype(np.uint8)])
    return Image.fromarray(rgba).resize(target_wh, Image.Resampling.LANCZOS)


def measure_seam_error(arr: np.ndarray) -> tuple[float, float]:
    """Return (horizontal_seam_mae, vertical_seam_mae) across opposite wrapping edges (0..255)."""
    h_err = float(np.abs(arr[:, 0, :] - arr[:, -1, :]).mean())
    v_err = float(np.abs(arr[0, :, :] - arr[-1, :, :]).mean())
    return h_err, v_err


def ensure_seamless(im: Image.Image, target_size: int = 1024, fix_seams: bool = True) -> tuple[Image.Image, dict]:
    """Resize to square PBR tile and optionally feather any visible wrap seam using toroidal diamond blend."""
    sq = im.convert("RGB").resize((target_size, target_size), Image.Resampling.LANCZOS)
    arr = np.asarray(sq, dtype=np.float32)
    h_before, v_before = measure_seam_error(arr)
    fixed = False

    if fix_seams and max(h_before, v_before) > 14.0:
        # Toroidal half-shift blended with a smooth raised-cosine center mask removes wrap discontinuities.
        shifted = np.roll(np.roll(arr, target_size // 2, axis=0), target_size // 2, axis=1)
        t = np.linspace(0.0, 1.0, target_size, dtype=np.float32)
        wx = 0.5 - 0.5 * np.cos(2.0 * np.pi * t)  # 0 at edges, 1 at center
        wy = 0.5 - 0.5 * np.cos(2.0 * np.pi * t)
        # Keep original intact across most of the center, crossfade near edges (band ~18%)
        mask_x = np.clip(wx * 2.4, 0.0, 1.0)
        mask_y = np.clip(wy * 2.4, 0.0, 1.0)
        weight = (mask_y[:, None] * mask_x[None, :])[:, :, None]
        arr = arr * weight + shifted * (1.0 - weight)
        fixed = True

    h_after, v_after = measure_seam_error(arr)
    out = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    return out, {
        "seam_before": [round(h_before, 2), round(v_before, 2)],
        "seam_after": [round(h_after, 2), round(v_after, 2)],
        "auto_blended": fixed,
    }


def height_to_normal_opengl(albedo_im: Image.Image, strength: float = 2.6) -> tuple[Image.Image, dict]:
    """
    Synthesize a seamless OpenGL-convention (Y+) tangent-space normal map from a tileable albedo.
    Uses periodic wrap convolution so normal gradients tile without edge seams in Three.js.
    """
    arr = np.asarray(albedo_im.convert("RGB"), dtype=np.float32) / 255.0
    luma = 0.2126 * arr[:, :, 0] + 0.7152 * arr[:, :, 1] + 0.0722 * arr[:, :, 2]

    # Multi-scale detail height field (micro grain + medium ridges + macro masonry/bark form)
    micro = ndimage.gaussian_filter(luma, sigma=0.8, mode="wrap")
    medium = ndimage.gaussian_filter(luma, sigma=2.5, mode="wrap")
    macro = ndimage.gaussian_filter(luma, sigma=6.0, mode="wrap")
    height = 0.45 * micro + 0.35 * medium + 0.20 * macro

    # Periodic Sobel derivatives
    gx = ndimage.sobel(height, axis=1, mode="wrap") / 8.0
    gy = ndimage.sobel(height, axis=0, mode="wrap") / 8.0

    # OpenGL tangent space: +X right, +Y up (note image row increases downward, so +gy = up slope!)
    nx = -gx * strength
    ny = gy * strength
    nz = np.ones_like(height)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len

    normal_rgb = np.stack([(nx * 0.5 + 0.5), (ny * 0.5 + 0.5), (nz * 0.5 + 0.5)], axis=-1)
    normal_u8 = np.clip(normal_rgb * 255.0, 0, 255).astype(np.uint8)
    out = Image.fromarray(normal_u8)
    return out, {
        "mean_nz": round(float(nz.mean()), 4),
        "min_nz": round(float(nz.min()), 4),
        "strength": strength,
    }


def load_manifest() -> dict:
    if MANIFEST_PATH.is_file():
        return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    return {"phase4": {}, "phase5": {}}


def save_manifest(data: dict) -> None:
    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def print_status() -> None:
    slots = [
        ("phase4", "traveler-seal", "traveler-seal", ADV_DIR / "traveler-seal.webp"),
        ("phase4", "finale-beacon-awakened", "finale-beacon-awakened", ADV_DIR / "finale-beacon-awakened.webp"),
        ("phase4", "text-hero-far", "text-hero-far", ADV_DIR / "text-hero-far.webp"),
        ("phase4", "text-hero-mid", "text-hero-mid", ADV_DIR / "text-hero-mid.webp"),
        ("phase4", "text-hero-near", "text-hero-near", ADV_DIR / "text-hero-near.webp"),
        ("phase5", "moss-loam", "moss-loam-stylized", RAINFOREST_DIR / "moss-loam.webp"),
        ("phase5", "old-growth-bark", "old-growth-bark-stylized", RAINFOREST_DIR / "old-growth-bark.webp"),
        ("phase5", "shrine-stone-carved", "shrine-stone-carved", RAINFOREST_DIR / "shrine-stone-carved.webp"),
    ]
    manifest = load_manifest()
    print("=== Nano Banana 3 Phase 4 & Phase 5 Asset Status ===")
    for phase, key, stem, target in slots:
        inc = find_incoming(stem)
        m_status = manifest.get(phase, {}).get(key, {}).get("status", "unknown")
        inc_label = inc.name if inc else "(missing in incoming/)"
        tgt_kb = f"{target.stat().st_size / 1024:.1f} KB" if target.is_file() else "not created"
        print(f"  [{phase}] {key:22s} | manifest={m_status:11s} | incoming={inc_label:30s} | target={tgt_kb}")


def process_all(only: str | None, dry_run: bool, fix_seams: bool) -> int:
    manifest = load_manifest()
    processed = 0

    if only in (None, "phase4"):
        # 1. Traveler seal (512x512 RGBA)
        src = find_incoming("traveler-seal")
        if src:
            out_path = ADV_DIR / "traveler-seal.webp"
            im = key_black_circular_seal(Image.open(src), 512)
            alpha_cov = float((np.asarray(im.getchannel("A")) > 128).mean())
            print(f"[phase4] traveler-seal <- {src.name} | 512x512 RGBA | opaque={alpha_cov:.1%}")
            if not dry_run:
                im.save(out_path, format="WEBP", quality=92, method=6)
                manifest.setdefault("phase4", {})["traveler-seal"] = {
                    "target": str(out_path.relative_to(ROOT)),
                    "source": src.name,
                    "status": "final",
                    "size_kb": round(out_path.stat().st_size / 1024, 1),
                }
            processed += 1

        # 2 & 3. Opaque 1920x1080 plates
        for key in ("finale-beacon-awakened", "text-hero-far"):
            src = find_incoming(key)
            if src:
                out_path = ADV_DIR / f"{key}.webp"
                im = Image.open(src).convert("RGB").resize((1920, 1080), Image.Resampling.LANCZOS)
                print(f"[phase4] {key} <- {src.name} | 1920x1080 RGB")
                if not dry_run:
                    im.save(out_path, format="WEBP", quality=86, method=6)
                    manifest.setdefault("phase4", {})[key] = {
                        "target": str(out_path.relative_to(ROOT)),
                        "source": src.name,
                        "status": "final",
                        "size_kb": round(out_path.stat().st_size / 1024, 1),
                    }
                processed += 1

        # 4 & 5. Transparent 1920x1080 parallax layers
        for key in ("text-hero-mid", "text-hero-near"):
            src = find_incoming(key)
            if src:
                out_path = ADV_DIR / f"{key}.webp"
                im = key_white_parallax_layer(Image.open(src), (1920, 1080))
                alpha_cov = float((np.asarray(im.getchannel("A")) > 128).mean())
                print(f"[phase4] {key} <- {src.name} | 1920x1080 RGBA | opaque={alpha_cov:.1%}")
                if not dry_run:
                    im.save(out_path, format="WEBP", quality=90, method=6)
                    manifest.setdefault("phase4", {})[key] = {
                        "target": str(out_path.relative_to(ROOT)),
                        "source": src.name,
                        "status": "final",
                        "size_kb": round(out_path.stat().st_size / 1024, 1),
                    }
                processed += 1

    if only in (None, "phase5"):
        p5_specs = [
            ("moss-loam", "moss-loam-stylized", "moss-loam.webp", None, 0.0),
            ("old-growth-bark", "old-growth-bark-stylized", "old-growth-bark.webp", "old-growth-normal.webp", 2.8),
            ("shrine-stone-carved", "shrine-stone-carved", "shrine-stone-carved.webp", "shrine-stone-normal.webp", 2.4),
        ]
        for key, stem, albedo_name, normal_name, strength in p5_specs:
            src = find_incoming(stem)
            if not src:
                continue
            tile, seam_info = ensure_seamless(Image.open(src), 1024, fix_seams=fix_seams)
            albedo_path = RAINFOREST_DIR / albedo_name
            print(f"[phase5] {key} <- {src.name} | 1024x1024 | seam={seam_info}")
            entry: dict = {
                "target": str(albedo_path.relative_to(ROOT)),
                "source": src.name,
                "status": "final",
                "seam": seam_info,
            }
            if not dry_run:
                tile.save(albedo_path, format="WEBP", quality=88, method=6)
                entry["size_kb"] = round(albedo_path.stat().st_size / 1024, 1)

            if normal_name:
                normal_im, norm_info = height_to_normal_opengl(tile, strength=strength)
                normal_path = RAINFOREST_DIR / normal_name
                print(f"         normal -> {normal_name} | {norm_info}")
                entry["normal"] = str(normal_path.relative_to(ROOT))
                entry["normal_stats"] = norm_info
                if not dry_run:
                    normal_im.save(normal_path, format="WEBP", quality=92, method=6)
                    entry["normal_size_kb"] = round(normal_path.stat().st_size / 1024, 1)

            if not dry_run:
                manifest.setdefault("phase5", {})[key] = entry
            processed += 1

    if processed == 0:
        print("No matching incoming files found in incoming/. Run with --status to see expected filenames.")
    elif not dry_run:
        save_manifest(manifest)
        print(f"Updated manifest: {MANIFEST_PATH}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Process Nano Banana 3 Phase 4 & 5 visual assets.")
    parser.add_argument("--status", action="store_true", help="Show pending vs ready assets in incoming/")
    parser.add_argument("--only", choices=["phase4", "phase5"], help="Process only one phase")
    parser.add_argument("--dry-run", action="store_true", help="Validate and inspect without writing outputs")
    parser.add_argument("--no-fix-seams", action="store_true", help="Disable automatic toroidal seam feathering")
    parser.add_argument("--test-normal", nargs=2, metavar=("SRC", "OUT"), help="Self-test OpenGL normal map synthesis")
    args = parser.parse_args()

    if args.test_normal:
        src_p, out_p = Path(args.test_normal[0]), Path(args.test_normal[1])
        tile, seam_info = ensure_seamless(Image.open(src_p), 1024, fix_seams=not args.no_fix_seams)
        normal_im, norm_info = height_to_normal_opengl(tile, strength=2.6)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        normal_im.save(out_p, format="WEBP", quality=92, method=6)
        print(f"TEST_NORMAL OK: {out_p} ({out_p.stat().st_size/1024:.1f} KB) | seam={seam_info} | normal={norm_info}")
        return 0

    if args.status:
        print_status()
        return 0

    return process_all(args.only, args.dry_run, not args.no_fix_seams)


if __name__ == "__main__":
    sys.exit(main())
