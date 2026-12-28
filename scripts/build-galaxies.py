#!/usr/bin/env python3
"""
Every galaxy and galaxy cluster with its own Wikipedia article: common names and
missing galaxies into public/data/galaxies.json, clusters into
public/data/clusters.json. Safe to run again.

    python3 scripts/build-galaxies.py <folder of downloaded fact boxes>
"""
import importlib.util, json, math, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('notable', os.path.join(HERE, 'build-notable.py'))
N = importlib.util.module_from_spec(spec); spec.loader.exec_module(N)
SRC = sys.argv[1]
OUT = os.path.join(HERE, '..', 'public', 'data')
C, H0 = 299792.458, 70.0
CATALOGUE = re.compile(r'^(NGC|IC|UGCA?|ESO|MCG|CGCG|PGC|LEDA|Arp|Messier|M|Mrk|Markarian|VV|DDO|KUG|IRAS|2MASX|SDSS|Abell|ACO|HCG|Hickson)\b\.?\s*[-+\dJF]', re.I)


def comoving(z):
    """Megaparsecs now, in a flat universe with three tenths of it matter."""
    n = 200
    return C / H0 * sum(1 / math.sqrt(0.3 * (1 + (i + .5) * z / n) ** 3 + 0.7) for i in range(n)) * z / n


def first(v):
    m = re.search(r'[-+]?\d[\d,]*\.?\d*', v or '')
    return float(m.group().replace(',', '')) if m else None


UNIT = [(r'\bG(?:ly|igalight|iga ?light)|billion|e9 ?ly', 1e9), (r'\bM(?:ly|illion|ega ?light)|million|e6 ?ly', 1e6), (r'\bk(?:ly|ilo ?light)|thousand|e3 ?ly', 1e3)]


def distance(raw):
    """A distance in megaparsecs out of a fact box line, or None."""
    if not raw: return None
    m = re.search(r'\{\{\s*(?:convert|cvt)\s*\|\s*([\d.,]+)\s*(?:±\s*[\d.]+\s*)?(?:\|\s*(?:\+/-|±|-|to|–)\s*\|?\s*[\d.,]+\s*)*\|\s*([A-Za-z\d-]+)', raw, re.I)
    if m:
        v, u = float(m.group(1).replace(',', '')), m.group(2)
        f = {'mpc': 1, 'kpc': 1e-3, 'gpc': 1e3, 'pc': 1e-6, 'mly': .306601, 'e6ly': .306601, 'gly': 306.601, 'e9ly': 306.601, 'kly': 3.06601e-4, 'e3ly': 3.06601e-4, 'ly': 3.06601e-7}.get(u.lower())
        if f: return v * f
    v = N.plain(raw)
    m = re.search(r'([\d.,]+)[^\d()]{0,14}?(?:±\s*[\d.]+\s*)?\s*([MkG]pc|[Mm]egaparsec)', v)
    if m and m.group(1).strip('.,'):
        return float(m.group(1).strip('.,').replace(',', '')) * {'M': 1, 'm': 1, 'k': 1e-3, 'G': 1e3}[m.group(2)[0]]
    n = first(v)
    if n is None: return None
    for pattern, f in UNIT:
        if re.search(pattern, v, re.I): return n * f * 3.06601e-7
    return n * 3.06601e-7 if n > 5e4 else None


def redshift(b):
    z = first(N.plain(b.get('z') or b.get('redshift') or ''))
    if z is not None and re.search(r'km', b.get('z') or b.get('redshift') or ''): z /= C
    if z is None:
        v = first(N.plain(b.get('h_radial_v') or ''))
        z = v / C if v else None
    return z if z is not None and 0 < z < 20 else None


def morph(raw):
    v = N.plain(raw or '').replace('′', "'").strip()
    m = re.search(r"\b(?:S[AB]{0,2}|I[AB]?|E|cD|dE|dSph|dI|Irr|BCG)(?:[\(\w\)'+\-:/^~]*)", v)
    if m and m.group():
        t = re.sub(r'\([rsRSnul\'\d]*\)', '', m.group()).replace("'", '').strip('/:')
        if t in ('cD', 'BCG'): return 'E'
        if t.startswith('dSph'): return 'Sph'
        if t.startswith('Sy'): return 'Sb'
        return t[:6]
    low = v.lower()
    for word, t in (('elliptical', 'E'), ('lenticular', 'S0'), ('barred', 'SBb'), ('spiral', 'Sb'), ('irregular', 'Irr'), ('ring', 'S0'), ('merg', 'Sm'), ('qso', 'E'), ('quasar', 'E'), ('radio', 'E')):
        if word in low: return t
    return None


def ident(name):
    """One spelling for a catalogue number: NGC 0628, ngc628 and N628."""
    n = re.sub(r'\s+', ' ', name.strip())
    m = re.match(r'^(New General Catalogue|NGC|IC|UGCA?|PGC|LEDA|Arp|Messier|M|MCG|ESO|CGCG|DDO|Mrk|Markarian|Mkn)[ .-]*0*(\S.*)$', n, re.I)
    if not m: return n.lower()
    k = {'new general catalogue': 'ngc', 'leda': 'pgc', 'm': 'messier', 'markarian': 'mrk', 'mkn': 'mrk'}.get(m.group(1).lower(), m.group(1).lower())
    return k + ' ' + re.sub(r'\b0+(?=\d)', '', m.group(2)).lower().replace(' ', '')


def aliases(b, page):
    out = []
    for raw in (b.get('names'), b.get('other_names'), b.get('name')):
        for part in re.split(r'[,;\n•·]|<br ?/?>', N.plain((raw or '').replace('<br />', ',').replace('<br/>', ',').replace('<br>', ','))):
            part = part.strip(" '*.\"")
            if 2 < len(part) < 38 and re.search(r'[A-Za-z]', part) and '{' not in part and '=' not in part and not part.startswith(('and ', 'http')): out.append(part)
    title = re.sub(r'\s*\([^)]*\)$', '', page)
    return list(dict.fromkeys([title, *out]))


def place(b):
    ra, dec = N.angle(b.get('ra', ''), True), N.angle(b.get('dec', ''), False)
    return (ra, dec) if ra is not None and dec is not None else None


def apart(a, b):
    r = math.radians
    c = math.sin(r(a[1])) * math.sin(r(b[1])) + math.cos(r(a[1])) * math.cos(r(b[1])) * math.cos(r(a[0] - b[0]))
    return math.degrees(math.acos(max(-1, min(1, c))))


# Names people know them by, where the article is filed under something else.
KNOWN = {'NGC 5194': 'Whirlpool Galaxy', 'NGC 5195': 'Whirlpool Companion', 'NGC 628': 'Phantom Galaxy', 'NGC 6946': 'Fireworks Galaxy', 'IC 342': 'Hidden Galaxy',
         'NGC 4631': 'Whale Galaxy', 'NGC 4676 A': 'Mice Galaxies (north)', 'NGC 4676 B': 'Mice Galaxies (south)', 'NGC 4736': "Cat's Eye Galaxy"}


REDSHIFT = {'Abell 2256': .0581, 'Abell 2065': .0726}
CHIEF = {'M81 Group': 'Messier 81', 'M101 Group': 'Messier 101', 'M51 Group': 'NGC 5194', 'M74 Group': 'NGC 628', 'IC 342/Maffei Group': 'IC 342', 'Sculptor Group': 'NGC 253', 'Leo Triplet': 'NGC 3628', 'Centaurus A/M83 Group': 'Centaurus A', 'Dorado Group': 'NGC 1553', "Markarian's Chain": 'NGC 4406'}


# Not galaxies of their own: star clouds, streams and clusters inside others.
NOT_ONE = {'Large Sagittarius Star Cloud', 'NGC 371', 'Pisces Overdensity', 'Cloud-9', 'LEDA 677373'}
# One galaxy under a second name in the source catalogues.
TWICE = {'NGC0055', 'ESO 356-4', 'IC1613', 'UGC 10822', 'UGCA086'}
# The Milky Way's smallest neighbours, whose boxes give distances in ways no
# pattern reads: kiloparsecs, from the papers the articles cite.
NEIGHBOURS = {'Draco II': 21.5, 'Ursa Major III': 10, 'Coma Berenices': 42, 'Virgo I': 91, 'Canes Venatici II': 160, 'Leo IV': 154, 'Carina III': 27.8, 'Triangulum II': 28.4,
              'Reticulum II': 31.6, 'Grus II': 55, 'Aquarius IV': 109, 'Cetus III': 251, 'Antlia II': 130, 'Crater 2': 117.5, 'Boötes III': 46, 'Boötes I': 66, 'Bedin I': 8700, 'Eridanus II': 370}


def likely_size(mag, d):
    """How wide a galaxy of this brightness usually is, in kiloparsecs."""
    return max(.15, min(60, 30 * 10 ** (-.17 * (mag - 5 * math.log10(d * 1e5) + 20.9))))


def main():
    path = os.path.join(OUT, 'galaxies.json')
    data = json.load(open(path))
    rows = [g for g in data['galaxies'] if not g.get('w') and g['id'] not in TWICE]
    for g in rows:
        g.pop('aka', None)
        if 'd0' in g: g['d'] = g.pop('d0')
        if g.pop('wn', None): g.pop('name', None)
    index = {}
    for g in rows:
        index.setdefault(ident(g['id']), g)
        if g.get('name'): index.setdefault(ident(g['name']), g)
    grid = {}
    for g in rows: grid.setdefault((int(g['ra'] // 1), int((g['dec'] + 90) // 1)), []).append(g)

    def near(at, limit):
        best = None
        cos = max(.05, math.cos(math.radians(at[1])))
        span = int(math.ceil(limit / cos)) + 1 if limit / cos > 1 else 1
        for i in range(-span, span + 1):
            for j in (-1, 0, 1):
                for g in grid.get(((int(at[0] // 1) + i) % 360, int((at[1] + 90) // 1) + j), ()):
                    d = apart(at, (g['ra'], g['dec']))
                    if d < limit and (best is None or d < best[0]): best = (d, g)
        return best and best[1]

    pages = dict(json.load(open(os.path.join(SRC, 'Infobox_galaxy.json'))))
    added, named, skipped = [], 0, []
    for page, text in pages.items():
        b = N.boxes(N.strip(text), r'Infobox galaxy(?! cluster)')
        if page.startswith(('User', 'Template', 'Draft', 'Wikipedia', 'List')) or page == 'Milky Way' or page in NOT_ONE: continue
        at = place(b)
        names = aliases(b, page)
        ids = [ident(n) for n in names]
        d = distance(b.get('dist_ly')) or None
        z = redshift(b)
        if z and z > .02 and (d is None or d > 1.35 * comoving(z) or d < .75 * comoving(z)): d = comoving(z)
        elif d is None and z: d = max(comoving(z), .5)
        elif d and z and z > .003 and not .3 < d / comoving(z) < 3: d = comoving(z)
        known = NEIGHBOURS.get(re.sub(r'\s*\([^)]*\)$| Dwarf$', '', page))
        if known: d = known / 1000
        if at and at[0] >= 360: at = None
        found = next((index[i] for i in ids if i in index), None)
        if not found and at:
            size = first(N.plain(b.get('size_v') or '')) or .5
            hit = near(at, .7 if d and d < .3 else min(.02, max(.004, size / 60 * .3)))
            if hit and (d is None or .5 < hit['d'] / d < 2): found = hit
        title = names[0]
        common = title if not CATALOGUE.match(title) or re.match(r'Messier', title) else next((n for n in names if re.search(r'\bGalax(y|ies)\b', n) and not CATALOGUE.match(n) and len(n) > 8 and not re.search(r'[\[\]\d:]', n)), None)
        others = [n for n in names if not re.match(r'(2MAS|SDSS|WISE|IRAS|CGCG|MCG|LEDA|6dF|AGC|NVSS|KUG|ZW)', n, re.I)]
        if found:
            if common and not found.get('name') and common.lower() != found['id'].lower(): found['name'], found['wn'] = common, 1; named += 1
            seen = {ident(found['id']), ident(found.get('name') or '')}
            extra = [n for n in others if ident(n) not in seen][:5]
            if extra: found['aka'] = extra
            for i in ids: index.setdefault(i, found)
            continue
        if not at or not d: skipped.append(page); continue
        size = re.findall(r'\d+\.?\d*', N.plain(b.get('size_v') or '').replace('′', "'"))
        raw = N.plain(b.get('size_v') or '')
        maj = float(size[0]) / 60 if size else None
        mnr = float(size[1]) / 60 if len(size) > 1 else None
        if maj and '°' in raw: maj, mnr = maj * 60, mnr and mnr * 60
        elif maj and re.search(r"''|″|\"|arcsec", raw) and not re.search(r"(?<!')'(?!')", raw): maj, mnr = maj / 60, mnr and mnr / 60
        apart_mpc = d / (1 + z) if z and z > .1 else d
        kpc = maj and math.radians(maj) * apart_mpc * 1000
        mag = first(N.plain(b.get('appmag_v') or b.get('appmag_b') or b.get('appmag_g') or ''))
        # Nobody has missed a galaxy brighter than M33 next door.
        if mag is None or mag < -23.8 + 5 * math.log10(d * 1e5) - 3 or (d < 5 and mag < 7): mag = (-6 if d < .5 else -10 if d < 5 else -13 if d < 8 else -20.4) + 5 * math.log10(d * 1e5)
        usual = likely_size(mag, d)
        if not maj or not .1 < kpc < 260 or not .12 < kpc / usual < 6:
            across = distance(b.get('size'))
            kpc = across * 1000 if across and .12 < across * 1000 / usual < 6 else usual
        # The size it would show if space had not grown on the way: the app draws it where it is now.
        maj2 = math.degrees(kpc / 1000 / d)
        ratio = min(1, max(.15, mnr / maj)) if maj and mnr and mnr <= maj * 1.01 else .7
        g = {'id': title, 'ra': round(at[0], 5), 'dec': round(at[1], 5), 'd': N.rounded(d, 5), 'dm': 'z' if z and z > .02 else 'ri', 'mag': round(mag, 2),
             'aMaj': N.rounded(maj2, 4), 'aMin': N.rounded(maj2 * ratio, 4), 'morph': morph(b.get('type')) or ('E' if z and z > .3 else 'Sph' if d < .5 else 'Sb'), 'p': N.unit(*at), 'w': 1}
        if common and common != title: g['name'] = common
        if z: g['z'] = z
        extra = [n for n in others if ident(n) not in (ident(title), ident(common or ''))][:5]
        if extra: g['aka'] = extra
        if any(ident(x['id']) == ident(title) for x in added): continue
        added.append(g)
        for i in ids: index.setdefault(i, g)
    for id_, name in KNOWN.items():
        g = index.get(ident(id_))
        if g and name != id_ and g.get('name') != name: g['name'], g['wn'] = name, 1
        elif not g: print('still missing', id_)
    everyone = rows + added
    gather(everyone, clusters(index))
    data['galaxies'] = everyone
    line = 'Wikipedia fact boxes: common names, and galaxies the surveys above leave out'
    if line not in data['sources']: data['sources'].append(line)
    json.dump(data, open(path, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(pages), 'articles;', named, 'named;', len(added), 'added;', len(skipped), 'without a place:', skipped[:40])


def clusters(index):
    pages = dict(json.load(open(os.path.join(SRC, 'Infobox_galaxy_cluster.json'))))
    out, missing = [], []
    for page, text in pages.items():
        b = N.boxes(N.strip(text), r'(?:Infobox )?galaxy cluster')
        if page in ('Local Volume', 'Local Sheet', 'Local Group') or page.startswith(('User', 'Draft', 'List')): continue
        at, z = place(b), redshift(b)
        d = distance(b.get('distance') or b.get('dist_ly'))
        if d and d < 2: d = None
        if z and z > .02 and (d is None or not .75 < d / comoving(z) < 1.35): d = comoving(z)
        elif d is None and z: d = comoving(z)
        if page in REDSHIFT: d = comoving(REDSHIFT[page])
        if not at or not d:
            # A group is where its brightest galaxy is.
            chief = next((index[i] for i in map(ident, re.findall(r'(?:NGC|IC|Messier|M|UGC) ?\d+|Centaurus A', N.plain(b.get('brightest_member') or '') + ' ' + page + ' ' + CHIEF.get(page, ''))) if i in index), None)
            if chief: at, d = at or (chief['ra'], chief['dec']), d or chief['d']
        if not at or not d: missing.append(page); continue
        low = page.lower()
        vast = any(w in low for w in ('supercluster', 'wall', 'complex', 'cloud', 'strand', 'laniakea'))
        small = any(w in low for w in ('group', 'quintet', 'sextet', 'septet', 'quartet', 'triplet', 'hcg', 'hickson', 'arp', 'chain', 'ngc'))
        members = first(N.plain(b.get('member_no') or ''))
        rich = first(N.plain(b.get('richness') or ''))
        n = 0 if vast else int(min(members or 8, 40)) if small else int(min(180, max(60, members or [90, 60, 90, 120, 150, 180][int(rich or 0) if rich and rich < 6 else 0])))
        across = distance(b.get('major_axis_mpc') or '') or first(N.plain(b.get('major_axis_mpc') or ''))
        radius = max(8, min(200, across / 2 if across else 25)) if vast else .11 if small and any(w in low for w in ('quintet', 'sextet', 'septet', 'quartet', 'triplet', 'hcg', 'hickson', 'arp')) and page not in ('Leo Triplet', 'Grus Quartet') else .35 if small else 1.6
        names = aliases(b, page)
        out.append({'id': names[0], 'k': 'supercluster' if vast else 'group' if small else 'cluster', 'ra': round(at[0], 4), 'dec': round(at[1], 4), 'd': N.rounded(d, 5), 'r': round(radius, 2), 'n': n,
                    **({'z': z} if z else {}), **({'m': N.plain(b.get('member_no'))[:40]} if b.get('member_no') else {}), 'aka': names[1:6], 'p': N.unit(*at)})
    out.sort(key=lambda c: c['d'])
    json.dump({'source': 'Wikipedia fact boxes', 'clusters': out}, open(os.path.join(OUT, 'clusters.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(out), 'clusters; no place:', missing)

    return out


def gather(galaxies, places):
    """
    A galaxy's speed inside its cluster passes for distance in its redshift, and
    draws every cluster out into a needle pointing at us. Members go back to the
    cluster's own distance, spread as deep as the cluster is wide.
    """
    import random
    moved = 0
    for c in sorted((c for c in places if c['k'] != 'supercluster'), key=lambda c: c['k'] == 'cluster'):
        reach = math.degrees(math.atan(c['r'] * 1.1 / c['d']))
        depth = max(.15 * c['d'], 3 if c['k'] == 'cluster' else .8)
        lean = max(.05, math.cos(math.radians(c['dec'])))
        for g in galaxies:
            if 'd0' in g or abs(g['dec'] - c['dec']) > reach or abs(g['d'] - c['d']) > depth: continue
            if abs((g['ra'] - c['ra'] + 180) % 360 - 180) * lean > reach * 1.5: continue
            off = apart((g['ra'], g['dec']), (c['ra'], c['dec']))
            if off > reach: continue
            rng = random.Random(g['id'])
            g['d0'], moved = g['d'], moved + 1
            tight = .25 if c['k'] == 'group' and c['n'] <= 8 else 1
            g['d'] = N.rounded(c['d'] + rng.gauss(0, .4) * tight * max(.06, off / reach) * c['r'], 6)
    print(moved, 'members gathered')


main()
