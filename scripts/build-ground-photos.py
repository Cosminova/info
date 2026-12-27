"""
Packs eight photo-scanned grounds (Poly Haven and ambientCG, all CC0) into the
two strips ground-photos.js loads as texture arrays, one square per material:

  photo-colour.webp   the photograph
  photo-normal.webp   RG the surface normal (OpenGL, y up), B the height

Prints each photograph's mean in linear light, which the shader divides by so
that a photograph gives a world its texture and leaves it its own colour.

  python3 scripts/build-ground-photos.py /path/to/downloads
"""
import json
import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

SIZE = 1024
OUT = Path(__file__).resolve().parent.parent / 'public' / 'textures' / 'ground'
# In the order the shader numbers them.
LAYERS = ['moon_02', 'dry_ground_rocks', 'gray_rocks', 'marble_cliff_05', 'aerial_beach_01', 'Grass004', 'Snow006', 'mud_cracked_dry_03']


def polyhaven(name, kind, cache):
    path = cache / f'{name}_{kind}.jpg'
    if not path.exists():
        agent = {'User-Agent': 'cosminova-build'}
        with urllib.request.urlopen(urllib.request.Request(f'https://api.polyhaven.com/files/{name}', headers=agent)) as r:
            files = json.load(r)
        url = files[kind]['1k']['jpg']['url']
        with urllib.request.urlopen(urllib.request.Request(url, headers=agent)) as r:
            path.write_bytes(r.read())
    return Image.open(path).convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)


def layer(name, cache):
    if name in ('Grass004', 'Snow006'):
        root = cache / name
        read = lambda kind: Image.open(next(root.glob(f'*_{kind}.jpg'))).convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
        return read('Color'), read('NormalGL'), read('Displacement')
    return tuple(polyhaven(name, kind, cache) for kind in ('Diffuse', 'nor_gl', 'Displacement'))


def main(cache):
    cache = Path(cache)
    colours, normals = [], []
    for name in LAYERS:
        colour, normal, height = (np.asarray(i, dtype=np.float32) / 255 for i in layer(name, cache))
        h = height[..., 0]
        lo, hi = np.percentile(h, [1, 99])
        h = np.clip((h - lo) / max(hi - lo, 1e-3), 0, 1)
        # Broad light and dark in a photograph repeats visibly across open
        # ground, so it is evened out and only the texture is kept.
        blur = np.stack([np.asarray(Image.fromarray(np.tile(colour[..., c], (3, 3))).resize((96, 96), Image.BOX).resize((SIZE * 3, SIZE * 3), Image.BICUBIC))[SIZE:2 * SIZE, SIZE:2 * SIZE] for c in range(3)], -1)
        mean = colour.mean((0, 1))
        colour = np.clip(colour * (mean / np.maximum(blur, 0.02)) ** 0.7, 0, 1)
        linear = np.where(colour <= 0.04045, colour / 12.92, ((colour + 0.055) / 1.055) ** 2.4).mean((0, 1))
        print(f'vec3({linear[0]:.4f}, {linear[1]:.4f}, {linear[2]:.4f}), // {name}')
        colours.append(colour)
        normals.append(np.stack([normal[..., 0], normal[..., 1], h], -1))
    for name, stack, quality in (('colour', colours, 86), ('normal', normals, 90)):
        strip = Image.fromarray((np.concatenate(stack) * 255 + 0.5).astype(np.uint8))
        strip.save(OUT / f'photo-{name}.webp', quality=quality, method=6)


if __name__ == '__main__':
    main(sys.argv[1])
