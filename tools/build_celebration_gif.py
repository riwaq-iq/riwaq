#!/usr/bin/env python3
"""Build an animated GIF from numbered PNG/JPG frames for Riwaq celebrations.

Usage on Windows:
  py -m pip install pillow
  py tools/build_celebration_gif.py --input animation-frames --output riwaq-birthday.gif --duration 120 --width 900

Put equally-sized frame images in the input folder. Files are sorted by filename.
"""
from __future__ import annotations

import argparse
from pathlib import Path
from PIL import Image, ImageOps

SUPPORTED = {".png", ".jpg", ".jpeg", ".webp"}


def main() -> int:
    parser = argparse.ArgumentParser(description="Convert image frames into an optimized looping GIF.")
    parser.add_argument("--input", type=Path, required=True, help="Folder containing ordered frame images")
    parser.add_argument("--output", type=Path, default=Path("riwaq-celebration.gif"))
    parser.add_argument("--duration", type=int, default=120, help="Milliseconds per frame (default: 120)")
    parser.add_argument("--width", type=int, default=900, help="Maximum output width (default: 900)")
    parser.add_argument("--loop", type=int, default=0, help="0 means loop forever")
    args = parser.parse_args()

    if args.duration < 40 or args.duration > 5000:
        parser.error("--duration must be between 40 and 5000 milliseconds")
    if args.width < 160 or args.width > 2400:
        parser.error("--width must be between 160 and 2400 pixels")
    if not args.input.is_dir():
        parser.error(f"Input folder does not exist: {args.input}")

    files = sorted(path for path in args.input.iterdir() if path.suffix.lower() in SUPPORTED)
    if len(files) < 2:
        parser.error("Add at least two PNG, JPG, or WEBP frames to the input folder")

    frames: list[Image.Image] = []
    target_size = None
    for path in files:
        with Image.open(path) as source:
            frame = ImageOps.exif_transpose(source).convert("RGBA")
            if target_size is None:
                ratio = min(1.0, args.width / frame.width)
                target_size = (max(1, round(frame.width * ratio)), max(1, round(frame.height * ratio)))
            frame = frame.resize(target_size, Image.Resampling.LANCZOS)
            # GIF transparency is represented through a reserved palette index.
            background = Image.new("RGBA", frame.size, (16, 18, 34, 255))
            background.alpha_composite(frame)
            frames.append(background.convert("RGB").quantize(colors=255, method=Image.Quantize.FASTOCTREE))

    args.output.parent.mkdir(parents=True, exist_ok=True)
    frames[0].save(
        args.output,
        save_all=True,
        append_images=frames[1:],
        duration=args.duration,
        loop=args.loop,
        optimize=True,
        disposal=2,
    )
    print(f"Created {args.output} ({len(frames)} frames)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
