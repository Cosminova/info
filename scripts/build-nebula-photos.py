#!/usr/bin/env python3
"""
Turns freely licensed photographs of nebulae into the maps the app sculpts
its gas from: cropped to the object, the stars taken out (the app has its own),
the sky behind taken down to black and the frame's edge faded away.

Reads work/neb/ (the photographs and their credits, fetched from Wikimedia
Commons). Writes public/textures/nebulae/<key>.jpg and
src/engine/nebula-photos.js.
"""
import json, os, sys, zlib
import cv2
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
SIZE = 1024
OUT = 'public/textures/nebulae'

# key: source, centre x and y and half-width of the crop (all as fractions of
# the photograph's width), how the depth is made, and the turn of its axis in
# degrees anticlockwise from upright. 'sheet' is a sculpted front of gas,
# 'shell' a hollow ball, 'axis' something round about an axis.
PHOTOS = {
    'm42': ('m42', .5, .5, .5, 'sheet', 0),
    'm16': ('m16', .52, .52, .48, 'sheet', 0),
    'm17': ('m17', .52, .47, .42, 'sheet', 0),
    'm8': ('m8', .49, .35, .42, 'sheet', 0),
    'm20': ('m20', .46, .47, .48, 'sheet', 0),
    'ngc3372': ('alt/ngc3372_0', .5, .5, .5, 'sheet', 0),
    'ngc7000': ('ngc7000', .47, .36, .45, 'sheet', 0),
    'ic5070': ('alt/ic5070_2', .5, .24, .36, 'sheet', 0),
    '30dor': ('30dor', .5, .3, .4, 'sheet', 0),
    'ic1805': ('ic1805', .5, .4, .44, 'sheet', 0),
    'ic1848': ('ic1848', .5, .7, .62, 'sheet', 0),
    'ngc2024': ('ngc2024', .5, .56, .5, 'sheet', 0),
    'ngc7635': ('ngc7635', .52, .53, .5, 'sheet', 0),
    'ngc6334': ('alt/ngc6334_b3', .5, .5, .5, 'sheet', 0),
    'ngc6357': ('ngc6357', .5, .4, .44, 'sheet', 0),
    'ic4628': ('ic4628', .5, .36, .42, 'sheet', 0),
    'ngc7380': ('alt/ngc7380_b2', .5, .48, .48, 'sheet', 0),
    'ngc2174': ('alt/ngc2174_2', .5, .5, .42, 'sheet', 0),
    'ic2177': ('ic2177', .5, .5, .5, 'sheet', 0),
    'rcw49': ('rcw49', .5, .5, .48, 'sheet', 0),
    'ngc3603': ('ngc3603', .5, .5, .5, 'sheet', 0),
    'ngc604': ('ngc604', .5, .42, .46, 'sheet', 0),
    'barnard-loop': ('alt/barnard-loop_1', .56, .38, .42, 'sheet', 0),
    'ngc6888': ('ngc6888', .5, .55, .52, 'shell', 0),
    'ngc2359': ('ngc2359', .47, .66, .5, 'sheet', 0),
    'm57': ('m57', .5, .5, .5, 'axis', -60),
    'ngc7293': ('ngc7293', .5, .53, .56, 'axis', 30),
    'm27': ('m27', .5, .44, .46, 'axis', -30),
    'ngc6543': ('ngc6543', .5, .52, .52, 'axis', 15),
    'ngc6302': ('ngc6302', .52, .56, .6, 'axis', -38),
    'ngc6537': ('ngc6537', .5, .48, .5, 'axis', -45),
    'm2-9': ('m2-9', .5, .41, .5, 'axis', 90),
    'mz3': ('mz3', .47, .31, .48, 'axis', 95),
    'boomerang': ('boomerang', .5, .5, .5, 'axis', 25),
    'ngc2392': ('alt/ngc2392_b0', .5, .5, .5, 'axis', 0),
    'ngc3242': ('ngc3242', .5, .49, .52, 'axis', 35),
    'ngc7009': ('ngc7009', .5, .5, .52, 'axis', 80),
    'm97': ('alt/m97_2', .31, .39, .17, 'axis', 0),
    'm76': ('alt/m76_b2', .5, .5, .5, 'axis', 50),
    'ngc3132': ('ngc3132', .5, .47, .46, 'axis', 20),
    'ic418': ('ic418', .5, .53, .52, 'axis', 0),
    'homunculus': ('homunculus', .5, .5, .34, 'axis', 48),
    'sn1987a': ('sn1987a', .5, .42, .085, 'axis', 0),
    'm1': ('m1', .5, .5, .5, 'axis', -45),
    '3c58': ('alt/3c58_3', .5, .3, .5, 'axis', 90),
    'cas-a': ('cas-a', .49, .37, .37, 'shell', 0),
    'vela-snr': ('vela-snr', .5, .5, .5, 'sheet', 0),
    'kepler': ('alt/kepler_1', .5, .5, .5, 'shell', 0),
    'sn1006': ('sn1006', .5, .5, .5, 'shell', 0),
    'puppis-a': ('puppis-a', .4, .37, .4, 'shell', 0),
    'simeis147': ('alt/simeis147_1', .5, .42, .42, 'shell', 0),
    'rcw86': ('rcw86', .5, .4, .44, 'shell', 0),
    'w50': ('w50', .5, .3, .4, 'axis', 90),
    'ic2118': ('alt/ic2118_0', .55, .5, .5, 'sheet', 0),
    'm45-neb': ('alt/m45-neb_b0', .5, .36, .46, 'sheet', 0),
    'ngc7023': ('alt/ngc7023_b2', .47, .44, .48, 'sheet', 0),
    'm78': ('alt/m78_b0', .5, .5, .5, 'sheet', 0),
    'ngc1977': ('alt/ngc1977_2', .5, .33, .44, 'sheet', 0),
    'b33': ('b33', .5, .5, .5, 'sheet', 0),
    'ngc2237': ('alt/ngc2237_c2', 0.5, 0.5, 0.5, 'sheet', 0),
    'ic443': ('alt/ic443_c0', 0.745, 0.455, 0.18, 'shell', 0),
    'ngc1499': ('alt/ngc1499_c2', 0.5, 0.72, 0.7, 'sheet', 0),
    'ngc2264': ('ngc2264', 0.5, 0.5, 0.5, 'sheet', 0),
    'abell21': ('alt/abell21_c0', 0.5, 0.48, 0.4, 'axis', 0),
}


# Boxes laid over a photograph, as fractions of the crop: left, top, right, bottom.
INSETS = {'puppis-a': [(.46, .6, 1, 1)]}


def credits():
    """Every fetched photograph's file name, author and licence, by source."""
    out = dict(json.load(open('work/neb/list.json')))
    for name, tag in (('alt.json', ''), ('alt2.json', 'b'), ('alt3.json', 'c')):
        if os.path.exists(f'work/neb/{name}'):
            for key, found in json.load(open(f'work/neb/{name}')).items():
                for i, one in enumerate(found):
                    out[f'alt/{key}_{tag}{i}'] = one
    return out


def load(source, cx, cy, half):
    im = np.asarray(Image.open(f'work/neb/{source}.img').convert('RGB'))
    w = im.shape[1]
    side = int(round(2 * half * w))
    x0, y0 = int(round((cx - half) * w)), int(round((cy - half) * w))
    pad = side
    big = cv2.copyMakeBorder(im, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=0)
    crop = big[y0 + pad:y0 + pad + side, x0 + pad:x0 + pad + side]
    inside = np.zeros(im.shape[:2], np.uint8) + 255
    inside = cv2.copyMakeBorder(inside, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=0)[y0 + pad:y0 + pad + side, x0 + pad:x0 + pad + side]
    for a, b, c, d in INSETS.get(source, []):
        cut = [int(v * side) for v in (a, b, c, d)]
        crop[cut[1]:cut[3], cut[0]:cut[2]] = 0
        inside[cut[1]:cut[3], cut[0]:cut[2]] = 0
    how = cv2.INTER_AREA if side > SIZE else cv2.INTER_CUBIC
    return cv2.resize(crop, (SIZE, SIZE), interpolation=how), cv2.resize(inside, (SIZE, SIZE), interpolation=cv2.INTER_AREA)


def without_stars(im, core=0.0):
    """
    Takes the stars down to the gas behind them. The small ones by clipping
    whatever is narrower than a few pixels, which leaves no patches however
    many there are; the few big ones, round and far above what is around them,
    are cut out whole and filled in from their edges.
    """
    out = im.astype(np.float32)
    keep = np.zeros((SIZE, SIZE, 1), np.float32)
    if core:
        yy, xx = np.mgrid[0:SIZE, 0:SIZE]
        keep[np.hypot(xx - SIZE / 2, yy - SIZE / 2) < core * SIZE / 2] = 1

    lum = im.max(axis=2)
    mask = np.zeros(lum.shape, np.uint8)
    for size, over in ((25, 70), (45, 80), (75, 90)):
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))
        peak = (cv2.morphologyEx(lum, cv2.MORPH_TOPHAT, kernel) > over).astype(np.uint8)
        n, labels, stats, _ = cv2.connectedComponentsWithStats(peak, connectivity=8)
        w, h, area = stats[:, 2], stats[:, 3], stats[:, 4]
        long_, short = np.maximum(w, h), np.minimum(w, h)
        star = (long_ <= 1.35 * short + 1) & (area > 0.55 * w * h) & (long_ <= size) & (short > 6)
        star[0] = False
        grow = 4 + size // 6
        mask |= cv2.dilate(star[labels].astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (grow * 2 + 1, grow * 2 + 1)))
    mask[keep[..., 0] > 0] = 0
    if mask.mean() < 0.12:
        out = cv2.inpaint(im, mask, 5, cv2.INPAINT_TELEA).astype(np.float32)

    for size, over in ((5, 5), (9, 8), (15, 14), (23, 24)):
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))
        lum = out.max(axis=2)
        behind = cv2.GaussianBlur(cv2.morphologyEx(lum, cv2.MORPH_OPEN, kernel), (0, 0), size / 5)
        scale = np.minimum(1, (behind + over) / np.maximum(lum, 1))[..., None]
        out = out * (scale + (1 - scale) * keep)
    return out, mask


def grade(im, inside, mode, seed):
    """The sky to black, and the edges of the frame let go raggedly."""
    im = im.astype(np.float32) / 255
    linear = im ** 2.2
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    r = np.hypot(xx - SIZE / 2, yy - SIZE / 2) / (SIZE / 2)
    seen = (r < 1) & (inside > 250)
    floor = np.percentile(linear[seen], 6 if mode == 'sheet' else 12, axis=0)
    linear = np.maximum(linear - floor, 0)
    rng = np.random.default_rng(seed)
    rough = sum(cv2.resize(rng.random((n, n)).astype(np.float32), (SIZE, SIZE), interpolation=cv2.INTER_CUBIC) * a for n, a in ((5, .5), (11, .3), (23, .2)))
    lum = cv2.GaussianBlur(linear.max(axis=2), (0, 0), 24)
    # Bright gas holds on further out than the haze behind it.
    hold = np.clip(lum / (np.percentile(lum[seen], 92) + 1e-6), 0, 1)
    edge = (.52 if mode == 'sheet' else .92) + (rough - .5) * (.75 if mode == 'sheet' else .06) + hold * (.36 if mode == 'sheet' else .1)
    fade = np.clip((edge + .1 - r) / (.36 if mode == 'sheet' else .1), 0, 1)
    fade = fade * fade * (3 - 2 * fade)
    near = np.clip(cv2.distanceTransform((inside > 250).astype(np.uint8), cv2.DIST_L2, 5) / 90, 0, 1) if (inside < 250).any() else 1
    linear *= (fade * near)[..., None]
    # All of them as bright as each other: the app sets how bright each is.
    top = np.percentile(linear.max(axis=2)[seen], 99)
    linear = np.clip(linear * .85 / max(top, 1e-4), 0, 1)
    return (linear ** (1 / 2.2) * 255).round().astype(np.uint8)


KEEP_CORE = {'homunculus': .5, 'sn1987a': 1, 'boomerang': .3, 'm2-9': .3, 'mz3': .3, 'ngc6302': .15, 'ic418': .9, 'ngc2392': .5, 'cas-a': 1, 'kepler': 1, 'sn1006': 1, 'puppis-a': 1, '3c58': 1, 'm1': .7, 'ngc6543': .6}


def main():
    os.makedirs(OUT, exist_ok=True)
    known = credits()
    only = set(sys.argv[1:])
    rows = []
    for key, (source, cx, cy, half, mode, turn) in PHOTOS.items():
        if not os.path.exists(f'work/neb/{source}.img'):
            print('missing', key, source)
            continue
        c = known[source]
        by = ' '.join((c.get('by') or '').replace('&amp;', '&').split())
        rows.append((key, mode, turn, by[:240], c.get('lic') or ''))
        if only and key not in only:
            continue
        im, inside = load(source, cx, cy, half)
        clean, _ = without_stars(im, KEEP_CORE.get(key, 0))
        Image.fromarray(grade(clean, inside, mode, zlib.crc32(key.encode()))).save(f'{OUT}/{key}.jpg', quality=84, optimize=True, progressive=True)
    with open('src/engine/nebula-photos.js', 'w') as f:
        f.write('/**\n * The photographs the famous nebulae are sculpted from, written by\n * scripts/build-nebula-photos.py: how each gets its depth, the turn of its axis\n * in degrees, who took it and its licence. All from Wikimedia Commons.\n */\n')
        f.write('export const NEBULA_PHOTOS = {\n')
        for key, mode, turn, by, lic in rows:
            f.write(f'  {json.dumps(key)}: {{ mode: {json.dumps(mode)}, turn: {turn}, by: {json.dumps(by, ensure_ascii=False)}, licence: {json.dumps(lic)} }},\n')
        f.write('};\n')
    print(len(rows), 'photographs')


if __name__ == '__main__':
    main()
