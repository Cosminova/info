#!/usr/bin/env python3
"""
The oldest light, as public/textures/cmb.jpg: NASA's nine-year WMAP temperature
map (LAMBDA, wmap_ilc_9yr_v5.fits), turned into the app's own axes.

    python3 scripts/build-cmb.py work/cmb/ilc.fits
"""
import os, sys
import numpy as np
from PIL import Image

raw = open(sys.argv[1], 'rb').read()
at, heads = 0, []
while len(heads) < 2:
    end, cards = at, []
    while True:
        block = raw[end:end + 2880].decode('ascii'); end += 2880
        cards += [block[i:i + 80] for i in range(0, 2880, 80)]
        if any(c.startswith('END ') for c in cards): break
    heads.append({c[:8].strip(): c[10:].split('/')[0].strip(" '") for c in cards if c[8:10] == '= '})
    at = end
h = heads[1]
print({k: h[k] for k in ('NSIDE', 'ORDERING', 'NAXIS1', 'NAXIS2', 'TTYPE1', 'TUNIT1') if k in h})
width, rows = int(h['NAXIS1']), int(h['NAXIS2'])
table = np.frombuffer(raw, '>f4', count=width // 4 * rows, offset=at).reshape(rows, -1)
nside = 512
sky = table[:, 0].astype(float)
assert len(sky) == 12 * nside * nside and h['ORDERING'].startswith('NEST')


def spread(v):
    v = v.astype(np.int64)
    for s, m in ((8, 0x00FF00FF), (4, 0x0F0F0F0F), (2, 0x33333333), (1, 0x55555555)): v = (v | v << s) & m
    return v


def nest(z, phi):
    """HEALPix's nested pixel for a direction (Gorski and others, 2005)."""
    za, tt = np.abs(z), np.mod(phi, 2 * np.pi) / (np.pi / 2)
    t1, t2 = nside * (.5 + tt), nside * z * .75
    jp, jm = np.floor(t1 - t2).astype(int), np.floor(t1 + t2).astype(int)
    ifp, ifm = jp // nside, jm // nside
    face = np.where(ifp == ifm, ifp % 4 + 4, np.where(ifp < ifm, ifp % 4, ifm % 4 + 8))
    ix, iy = jm % nside, nside - jp % nside - 1
    ntt = np.minimum(tt.astype(int), 3); tp = tt - ntt
    tmp = nside * np.sqrt(3 * (1 - za))
    p, m = np.minimum((tp * tmp).astype(int), nside - 1), np.minimum(((1 - tp) * tmp).astype(int), nside - 1)
    polar = za > 2 / 3
    face = np.where(polar, np.where(z > 0, ntt, ntt + 8), face)
    ix = np.where(polar, np.where(z > 0, nside - m - 1, p), ix)
    iy = np.where(polar, np.where(z > 0, nside - p - 1, m), iy)
    return face * nside * nside + spread(ix) + 2 * spread(iy)


W, H = 2048, 1024
lon, colat = np.meshgrid((np.arange(W) + .5) / W * 2 * np.pi, (np.arange(H) + .5) / H * np.pi)
ecl = np.stack([np.sin(colat) * np.cos(lon), np.sin(colat) * np.sin(lon), np.cos(colat)])
e = np.radians(23.4392911)
equ = np.array([[1, 0, 0], [0, np.cos(e), -np.sin(e)], [0, np.sin(e), np.cos(e)]]) @ ecl.reshape(3, -1)
gal = np.array([[-.0548755604, -.8734370902, -.4838350155], [.4941094279, -.4448296300, .7469822445], [-.8676661490, -.1980763734, .4559837762]]) @ equ
t = sky[nest(np.clip(gal[2], -1, 1), np.arctan2(gal[1], gal[0]))].reshape(H, W)
print('spread, mK:', t.std())
x = np.clip(t / .22 * .5 + .5, 0, 1)
stops = [(0, (4, 14, 92)), (.2, (14, 74, 190)), (.4, (120, 190, 232)), (.52, (244, 236, 205)), (.66, (250, 178, 72)), (.82, (222, 74, 22)), (1, (112, 10, 10))]
rgb = np.stack([np.interp(x, [s[0] for s in stops], [s[1][k] for s in stops]) for k in range(3)], -1)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'textures', 'cmb.jpg')
Image.fromarray(rgb.astype(np.uint8)).save(out, quality=86)
print(os.path.getsize(out) // 1024, 'KB')
