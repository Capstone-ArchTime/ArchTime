"""Fades a render's cast shadow out before it reaches the picture's edge, so it never ends in a straight line.
Usage: python soften.py <dir with webp files>   (needs pillow and numpy). Run once, after render.py."""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

for path in sorted(Path(sys.argv[1]).glob("*.webp")):
    px = np.asarray(Image.open(path).convert("RGBA")).astype(np.float32)
    h, w = px.shape[:2]
    y, x = np.mgrid[0:h, 0:w]
    edge = np.minimum(np.minimum(x, w - 1 - x) / w, np.minimum(y, h - 1 - y) / h)
    fade = np.clip(edge / 0.16, 0, 1)
    fade = fade * fade * (3 - 2 * fade)
    # The shadow: see-through and near black. The object itself is opaque and is left alone.
    shadow = (px[..., 3] < 235) & (px[..., :3].max(axis=2) < 40)
    px[..., 3] = np.where(shadow, px[..., 3] * fade * 0.7, px[..., 3])
    Image.fromarray(px.round().astype(np.uint8), "RGBA").save(path, "WEBP", quality=88, method=6)
    print(path.name)
