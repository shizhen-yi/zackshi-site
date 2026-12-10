#!/usr/bin/env python3
"""Draw the title outlines from the source Cormorant Garamond variable font."""

import json
from pathlib import Path
import sys

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

source = TTFont(sys.argv[1])
font = instantiateVariableFont(source, {"wght": 610})
glyphs = font.getGlyphSet()
characters = font.getBestCmap()
wordmark = "ZACK SHI"
rendered = []
cursor = 0
left = bottom = float("inf")
right = top = -float("inf")

for letter in wordmark:
    glyph = glyphs[characters[ord(letter)]]
    bounds = BoundsPen(glyphs)
    glyph.draw(bounds)
    if bounds.bounds is not None:
        x0, y0, x1, y1 = bounds.bounds
        left, bottom = min(left, x0 + cursor), min(bottom, y0)
        right, top = max(right, x1 + cursor), max(top, y1)
        rendered.append((glyph, cursor))
    cursor += glyph.width + 164

scale = 1000 / (right - left)
paths = []
for glyph, x in rendered:
    pen = SVGPathPen(glyphs, ntos=lambda n: f"{n:.2f}".rstrip("0").rstrip("."))
    glyph.draw(TransformPen(pen, (scale, 0, 0, -scale, (x - left) * scale, top * scale)))
    paths.append(pen.getCommands())

target = Path(__file__).resolve().parent.parent / "world/adventure/title-wordmark-shape.json"
target.write_text(json.dumps({"width": 1000, "height": round((top - bottom) * scale, 2), "paths": paths}, indent=2) + "\n")
