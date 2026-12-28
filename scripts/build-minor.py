"""
The small bodies of the Solar System, from JPL's Small-Body Database.

    python3 scripts/build-minor.py work/jpl work/cat

Writes public/data/minor.json, the bodies that can be searched for and visited
(every comet with a name of its own; every named asteroid that is large, comes
near the Earth, lies past Jupiter or has an article), and public/data/belt.bin,
the orbits of the brightest nineteen thousand, which draw the belts themselves.
"""
import json, re, struct, sys

JPL, CAT = sys.argv[1], sys.argv[2]
FAR = {'TNO', 'CEN', 'TJN', 'AMO', 'APO', 'ATE', 'IEO', 'HYA'}


def table(name):
    d = json.load(open(f'{JPL}/{name}.json'))
    return [dict(zip(d['fields'], row)) for row in d['data']]


def num(value, digits=None):
    try: v = float(value)
    except (TypeError, ValueError): return None
    return round(v, digits) if digits is not None else v


def orbit(r):
    """[q AU, e, i, node, peri, Tp JD]; perihelion form serves ellipse and hyperbola alike."""
    q, e = num(r['q'], 6), num(r['e'], 7)
    tp = num(r['tp'], 3)
    if None in (q, e, tp): return None
    return [q, e, num(r['i'], 4), num(r['om'], 4), num(r['w'], 4), tp]


def extent(text):
    parts = [num(p) for p in re.split(r'\s*x\s*', text or '')]
    return parts if len(parts) in (2, 3) and all(parts) else None


def common(r):
    out = {'c': r['class'], 'o': orbit(r)}
    for key, field, digits in (('D', 'diameter', 3), ('al', 'albedo', 3), ('P', 'rot_per', 3)):
        v = num(r[field], digits)
        if v: out[key] = v
    if extent(r['extent']): out['x'] = extent(r['extent'])
    sp = r.get('spec_B') or r.get('spec_T')
    if sp: out['s'] = sp
    return out


wiki = set()
for title in json.load(open(f'{CAT}/Infobox_planet.json')):
    m = re.match(r'^\(?(\d+)\)? ', title)
    if m: wiki.add(m.group(1))

asteroids = []
for r in table('named'):
    if r['pdes'] in ('1', '4', '134340') : continue
    h = num(r['H'], 2)
    if not (r['pdes'] in wiki or r['class'] in FAR or (h is not None and h < 12.5)): continue
    o = common(r)
    if not o['o']: continue
    o.update(n=r['name'], p=r['pdes'])
    if h is not None: o['H'] = h
    asteroids.append(o)
known = {a['p'] for a in asteroids}
big = 0
for r in table('comets'):
    pass

comets, seen = [], set()
for r in table('comets'):
    full = ' '.join(r['full_name'].split())
    name = r['name']
    # Thousands of slivers that fell into the Sun, all called SOHO, and the
    # pieces of comets that broke up.
    if not name or name.upper().startswith(('SOHO', 'STEREO', 'SOLWIND', 'SMM')) or re.search(r'-[A-Z]{1,2}\b', r['pdes']): continue
    o = common(r)
    if not o['o'] or full in seen: continue
    seen.add(full)
    label = full if '/' in full else f"{r['pdes']}/{name}"
    o.update(n=label, p=r['pdes'])
    m1 = num(r['M1'], 1)
    if m1 is not None: o['M'] = m1
    if num(r['K1']): o['K'] = num(r['K1'], 1)
    comets.append(o)

fixed = {r['pdes']: common(r) | {'n': r['name']} for r in table('named') if r['pdes'] in ('1', '4', '134340')}
json.dump({'source': 'NASA/JPL Small-Body Database', 'fixed': {'ceres': fixed['1'], 'vesta': fixed['4'], 'pluto': fixed['134340']}, 'asteroids': asteroids, 'comets': comets},
          open('public/data/minor.json', 'w'), separators=(',', ':'), ensure_ascii=False)

# The belts: a, e, i, node, peri, mean anomaly at J2000, H.
KIND = {'TNO': 2, 'CEN': 2, 'TJN': 1}
with open('public/data/belt.bin', 'wb') as f:
    n = 0
    for r in table('bright'):
        a, e, h = num(r['a']), num(r['e']), num(r['H'])
        if not a or a < 0 or a > 1500 or e >= 0.97 or h is None or not num(r['ma']): continue
        daily = 0.9856076686 / a ** 1.5
        m = (num(r['ma']) + (2451545.0 - num(r['epoch'])) * daily) % 360
        f.write(struct.pack('<8f', a, e, *(num(r[k]) * 0.017453292519943295 for k in ('i', 'om', 'w')), m * 0.017453292519943295, h, KIND.get(r['class'], 0)))
        n += 1
print(len(asteroids), 'asteroids', len(comets), 'comets', n, 'in the belts')
