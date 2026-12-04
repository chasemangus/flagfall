#!/usr/bin/env python3
"""Make a texture photo tile seamlessly (edge cross-fade with a half-offset copy) and save it as webp.
Usage: python3 tools/tileable.py <in.png> <out.webp> [size]"""
import sys
import numpy as np
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
size = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
im = np.asarray(Image.open(src).convert('RGB').resize((size, size), Image.LANCZOS)).astype(np.float32)
h, w, _ = im.shape
sh = np.roll(np.roll(im, h // 2, 0), w // 2, 1)
y = np.minimum(np.arange(h), h - 1 - np.arange(h)) / (h / 2)
x = np.minimum(np.arange(w), w - 1 - np.arange(w)) / (w / 2)
wgt = np.clip(np.minimum.outer(y, x) * 3.0, 0, 1)[..., None]
Image.fromarray((im * wgt + sh * (1 - wgt)).clip(0, 255).astype(np.uint8)).save(dst, 'WEBP', quality=80, method=6)
