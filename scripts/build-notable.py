#!/usr/bin/env python3
"""
Every star with its own Wikipedia article, and every catalogued pulsar and
magnetar, as public/data/notable.json.

    python3 scripts/build-notable.py <folder of downloaded fact boxes>

The folder holds one JSON per infobox template, page title to wikitext, and
VizieR's tables of B/psr/psr (psr.tsv) and J/ApJS/212/6/table9 (magnetar.tsv). Only the
figures in the fact boxes are kept: position, distance, size, temperature, mass,
type and other names. Stars the app already has, from HYG or from the exoplanet
archive, are written as notes on those entries rather than as second copies.
"""
import json, math, os, re, sys

SRC = sys.argv[1]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'data')
load = lambda name: json.load(open(os.path.join(ROOT, name)))
MINUS = str.maketrans({'\u2212': '-', '\u2013': '-', '\u2014': '-', '\u00a0': ' ', '\u2009': ' ', '\u202f': ' '})


def strip(text):
    text = re.sub(r'<!--.*?-->', '', text, flags=re.S)
    text = re.sub(r'<ref[^>/]*/>', '', text)
    text = re.sub(r'<ref[^>]*>.*?</ref>', '', text, flags=re.S)
    return text.replace('&nbsp;', ' ').replace('&minus;', '-').replace('&thinsp;', '').replace('&ndash;', '-').translate(MINUS)


def boxes(text, prefix):
    """The parameters of every template whose name starts with `prefix`, merged."""
    params = {}
    for m in re.finditer(r'\{\{\s*' + prefix, text, flags=re.I):
        i, depth, square, start, parts = m.start() + 2, 1, 0, m.start() + 2, []
        while i < len(text) and depth:
            two = text[i:i + 2]
            if two == '{{': depth += 1; i += 2; continue
            if two == '}}':
                depth -= 1
                if not depth: parts.append(text[start:i])
                i += 2; continue
            if two == '[[': square += 1; i += 2; continue
            if two == ']]': square = max(0, square - 1); i += 2; continue
            if text[i] == '|' and depth == 1 and not square:
                parts.append(text[start:i]); start = i + 1
            i += 1
        for part in parts[1:]:
            if '=' in part:
                k, v = part.split('=', 1)
                if v.strip(): params.setdefault(k.strip().lower(), v.strip())
    return params


def plain(v):
    """Wikitext to the words a reader sees."""
    v = re.sub(r'\{\{\s*(efn|refn|r|rp|cn|citation needed|sfn|note|ref|notetag|cite)\b(?:[^{}]|\{\{(?:[^{}]|\{\{[^{}]*\}\})*\}\})*\}\}', '', v, flags=re.I)
    v = re.sub(r'\[\[(?:[^\]|]*\|)?([^\]]*)\]\]', r'\1', v)
    v = re.sub(r'<sup>.*?</sup>', '', v)
    v = re.sub(r'<[^>]+>', ' ', v)
    for _ in range(4):
        v = re.sub(r'\{\{\s*(?:nowrap|nobr|small|abbr|lang\|\w+|tooltip|hlist)\|([^{}|]*)[^{}]*\}\}', r'\1', v, flags=re.I)
    return re.sub(r"'''?|\s+", lambda m: '' if m.group()[0] == "'" else ' ', v).strip()


def number(v):
    """The central value of a figure however it was typeset: a val, a range, plain digits."""
    if not v: return None
    v = plain(v)
    m = re.search(r'solar radius calculator\|[^{}]*\}\}', v)
    if m:
        two = [float(x) for x in re.findall(r'\|(\d[\d.]*)', m.group())]
        return math.sqrt(two[0]) * (5772 / two[1]) ** 2 if len(two) > 1 and two[1] > 500 else None
    m = re.search(r'\{\{\s*val\s*\|([^{}]*)\}\}', v, flags=re.I)
    if m:
        args = [a.strip() for a in m.group(1).split('|')]
        first = next((a for a in args if re.match(r'^[-+]?[\d.,]+$', a)), None)
        if first is None: return None
        e = next((a.split('=')[1] for a in args if re.match(r'^e\s*=', a)), '0').strip()
        nums = [a for a in args if '=' not in a]
        value = float(first.replace(',', ''))
        if len(nums) > 2 and nums[1] in ('-', '--') and re.match(r'^[\d.,]+$', nums[2]):
            value = (value + float(nums[2].replace(',', ''))) / 2
        return value * 10 ** float(e)
    m = re.search(r'\{\{\s*(?:convert|cvt|solar mass|solar radius|solar luminosity|e)\s*\|\s*([-+]?[\d.,]+)', v, flags=re.I)
    if m: return float(m.group(1).replace(',', ''))
    v = re.sub(r'\{\{.*?\}\}', ' ', v)
    found = re.search(r'([-+]?)\s*(\d[\d,]*\.?\d*|\.\d+)(?:\s*[x\u00d7]\s*10\s*\^?\s*([-+]?\d+))?', v)
    if not found: return None
    value = float(found.group(2).replace(',', '')) * (-1 if found.group(1) == '-' else 1)
    span = re.match(r'\s*-\s*(\d[\d,]*\.?\d*)', v[found.end():])
    if span:
        top = float(span.group(1).replace(',', ''))
        if top > value: value = (value + top) / 2
    if re.match(r'\s*million', v[found.end():]): value *= 1e6
    return value * 10 ** int(found.group(3) or 0)


def angle(v, hours):
    if not v: return None
    v = plain(v)
    m = re.search(r'\{\{\s*(?:RA|DEC|HMS|DMS)\w*\s*\|([^{}]*)', v, flags=re.I)
    if m: bits = [b.strip() for b in m.group(1).split('|') if '=' not in b and b.strip()]
    else: bits = re.findall(r'[-+]?\d+(?:\.\d+)?', v)
    try: nums = [abs(float(b)) for b in bits[:3]]
    except ValueError: return None
    if not nums: return None
    value = sum(n / 60 ** i for i, n in enumerate(nums))
    if hours: value *= 15
    return -value if bits[0].startswith('-') else value


def names_of(v):
    v = plain(v or '')
    out = []
    for body in re.findall(r'\{\{\s*odlist\s*\|([^{}]*)\}\}', v, flags=re.I):
        for part in body.split('|'):
            if '=' not in part: continue
            k, x = (s.strip() for s in part.split('=', 1))
            k = re.sub(r'(?<=[A-Za-z])\d$', '', k) if k not in ('2MASS',) else k
            if not x: continue
            out.append(x if k.lower() in ('name', 'v', 'b', 'f', 'g', 'bayer', 'flamsteed') else f'{k} {x}')
    v = re.sub(r'\{\{.*?\}\}', ',', v)
    out += re.split(r'[,;\u2022\n]', v)
    return [n for n in (re.sub(r'\s+', ' ', n).strip(" '.") for n in out) if 2 < len(n) < 44]


SEQ = {'O': 0, 'B': 10, 'A': 20, 'F': 30, 'G': 40, 'K': 50, 'M': 60, 'L': 70, 'T': 80, 'Y': 90}
MAIN = [(0, 50000), (5, 42000), (9, 34000), (10, 30000), (12, 20900), (15, 15200), (18, 11400), (20, 9600), (25, 8200), (30, 7200), (35, 6400),
        (40, 5900), (45, 5700), (50, 5300), (55, 4400), (60, 3800), (65, 3000), (70, 2250), (75, 1700), (80, 1350), (85, 1050), (89, 600), (90, 450), (95, 280)]
GIANT = [(0, 42000), (10, 27000), (15, 14500), (20, 9700), (30, 7300), (40, 5450), (50, 4600), (55, 3900), (60, 3700), (65, 3370), (70, 3100)]


def interp(table, x):
    if x <= table[0][0]: return table[0][1]
    for (a, ta), (b, tb) in zip(table, table[1:]):
        if x <= b: return ta + (tb - ta) * (x - a) / (b - a)
    return table[-1][1]


def kind_of(spect, words):
    """What sort of thing it is, for the search list and for how it is drawn."""
    s, w = spect or '', words.lower()
    if re.search(r'rogue planet|free-floating|planetary-mass object', w): return 'Rogue planet'
    if re.search(r'magnetar', w): return 'Magnetar'
    if re.search(r'pulsar|neutron star', w) and not re.search(r'binary', w): return 'Pulsar'
    if re.match(r'^\s*D[ABOQZC]', s) or 'white dwarf' in w: return 'White dwarf'
    if re.match(r'^\s*(?:sd|esd|usd|d)?[LTY]\s*\d', s) or 'brown dwarf' in w: return 'Brown dwarf'
    if re.match(r'^\s*(?:\[?W[NCOR]|WR)', s) or 'wolf' in w: return 'Wolf\u2013Rayet star'
    if 'luminous blue' in w or 'lbv' in w: return 'Luminous blue variable'
    if re.search(r'yellow hyper', w): return 'Yellow hypergiant'
    if re.search(r'red super|red hyper', w): return 'Red supergiant'
    if re.match(r'^\s*(?:C\d|C-|C,|C$|N\d|R\d|SC)', s) or 'carbon star' in w: return 'Carbon star'
    if re.search(r'herbig|t tauri|fu ori|pre-main|protostar', w): return 'Newborn star'
    if re.search(r'cepheid|\bdcep|cep\(', w): return 'Cepheid variable'
    if re.search(r'rr lyr', w): return 'RR Lyrae variable'
    if re.search(r'\bmira\b', w): return 'Mira variable'
    if re.search(r'nova', w): return 'Nova'
    if re.search(r'subdwarf', w) or re.match(r'^\s*sd', s): return 'Subdwarf'
    if re.search(r'x-ray binary|hmxb|lmxb', w): return 'X-ray binary'
    return None


def temperature(spect, kind):
    s = spect or ''
    m = re.match(r'^\W*W([NCO])[A-Z]*\s*(\d+)', s)
    if m: return {'N': 95000, 'C': 100000, 'O': 200000}[m.group(1)] - int(m.group(2)) * (6500 if m.group(1) == 'N' else 6000)
    if kind == 'White dwarf':
        m = re.search(r'D[A-Z]+\s*(\d+\.?\d*)', s)
        return 50400 / max(float(m.group(1)), 1) if m else 11000
    if kind == 'Carbon star': return 2800
    if kind in ('Pulsar', 'Magnetar'): return 1e6
    m = re.search(r'(?:^|[^A-Za-z]|sd|esd|usd|d|k|g)([OBAFGKMLTYS])\s*(\d\.?\d*)?', s)
    if not m: return None
    if m.group(1) == 'S': return 3000
    x = SEQ[m.group(1)] + float(m.group(2) or 5)
    big = re.search(r'I(?!V)', s[m.end():])
    return interp(GIANT if big else MAIN, x)


def guess_radius(spect, kind, teff):
    if kind == 'White dwarf': return 0.012
    if kind in ('Pulsar', 'Magnetar'): return 1.7e-5
    if kind in ('Brown dwarf', 'Rogue planet'): return 0.1
    s = spect or ''
    if kind == 'Red supergiant': return 550
    if kind == 'Carbon star': return 300
    if kind == 'Mira variable': return 350
    if kind == 'Luminous blue variable': return 120
    if kind == 'Wolf\u2013Rayet star': return 4
    if re.search(r'Ia|Iab|Ib|(?<!I)I(?![IV])', s): return 60 if teff > 7000 else 180
    if re.search(r'III|II', s): return 5 if teff > 7000 else 14 if teff > 4200 else 60
    if re.search(r'IV', s): return 2.4
    return max(0.1, min((teff / 5772) ** 1.6, 12))


# Where a fact box is missing a figure, or the page a name people would look for.
FIXES = {
    'Stephenson 2 DFK 1': {'n': 'Stephenson 2-18', 'a': ['Stephenson 2 DFK 1', 'St2-18', 'RSGC2-18']},
    'KY Cygni': {'r': 1032}, 'CW Leonis': {'r': 560, 't': 2300, 'd': 95}, 'WISE J2209+2711': {'r': 0.095},
    'V1400 Centauri': {'a': ['J1407', '1SWASP J140747.93-394542.6', 'V1400 Cen', 'Mamajek\'s Object']},
    'Earendel (astronomical object)': {'n': 'Earendel', 'a': ['WHL0137-LS'], 'd': 8.6e9}, 'Hercules X-1': {'d': 6100}, 'RX J1856.5\u22123754': {'d': 123},
    'SAX J1808.4\u22123658': {'d': 3500}, 'HM Cancri': {'d': 5000}, 'V4641 Sagittarii': {'d': 6200}, 'Icarus (star)': {'d': 4.3e9}, 'MACS J1149 Lensed Star 1': {'d': 4.3e9}, 'Mothra (star)': {'d': 5.4e9}, 'HV 2112': {'d': 60000}, 'GX 339\u22124': {'d': 9000}, 'WR 102c': {'d': 8000},
}


# Adrift with no star, and too light to have been one: planets, whatever their class letter.
ROGUES = re.compile(r'0855|J?2149|0136|J1119|J1935|J2244|1109|Cha 110|1107|OTS 44|J318|J1147|J0830|OGLE-20\d\d-BLG-(?:1928|0551)|S Ori 70|J1407b')


def tsv(name):
    """A VizieR table as rows of stripped cells, past its three header lines."""
    path = os.path.join(SRC, name)
    if not os.path.exists(path): return []
    lines = [l.rstrip('\n') for l in open(path) if l.strip() and l[0] != '#']
    head = lines[0].split('\t')
    return [dict(zip(head, (c.strip() for c in l.split('\t')))) for l in lines[3:]]


def neutron_stars(pages):
    """Every pulsar and magnetar with a distance, under the name people know it by."""
    out, minus = [], lambda n: n.replace('-', '\u2212')
    for m in tsv('magnetar.tsv'):
        if m['Dist']:
            out.append({'n': minus(m['Name'].rstrip('*').strip()), 'ra': float(m['_RAJ2000']), 'dec': float(m['_DEJ2000']), 'd': float(m['Dist']) * 1000, 'p': float(m['Per'] or 7), 'k': 'magnetar'})
    for p in tsv('psr.tsv'):
        if not p['Dist'] or not p['RA2000'] or not p['P0'] or float(p['Dist']) <= 0: continue
        ra, dec, period = float(p['RA2000']), float(p['DE2000']), float(p['P0'])
        if any(abs(o['ra'] - ra) < 0.003 and abs(o['dec'] - dec) < 0.003 and o['k'] == 'magnetar' for o in out): continue
        name, j = p['Name'], p['PSRJ']
        row = {'n': minus('PSR ' + name), 'ra': round(ra, 5), 'dec': round(dec, 5), 'd': float(p['Dist']) * 1000, 'p': rounded(period, 5), 'k': 'millisecond' if period < 0.03 else 'pulsar'}
        if j != name: row['a'] = [minus('PSR ' + j)]
        out.append(row)
    # The few that only have an article.
    known = {re.sub(r'^PSR\s*|\s', '', n.replace('\u2212', '-')).upper() for o in out for n in [o['n'], *o.get('a', [])]}
    for page in pages:
        if any(re.sub(r'^PSR\s*|\s', '', n.replace('\u2212', '-')).upper() in known for n in [page['n'], *page.get('a', [])]): continue
        if any(abs(o['ra'] - page['ra']) < 0.02 and abs(o['dec'] - page['dec']) < 0.02 for o in out): page['taken'] = True; continue
        page['taken'] = True
        out.append({**{k: page[k] for k in ('n', 'ra', 'dec', 'd', 'a') if k in page}, 'p': 2, 'k': 'magnetar' if page['k'] == 'Magnetar' else 'pulsar' if page['n'].startswith('PSR') else 'isolated'})
    # A pulsar with a name of its own goes by that.
    bare = lambda n: re.sub(r'^PSR\s*|\s', '', n.replace('\u2212', '-')).upper()
    by_name = {bare(n): o for o in out for n in [o['n'], *o.get('a', [])]}
    for page in pages:
        for n in [page['n'], *page.get('a', [])]:
            found = by_name.get(bare(n))
            if not found: continue
            if found['n'] != page['n']: found['a'] = [found['n'], *found.get('a', [])]; found['n'] = page['n']
            page['taken'] = True
            break
    return out


def rounded(v, digits=4):
    return None if v is None else float(f'{v:.{digits}g}')


def unit(ra, dec):
    a, d = math.radians(ra), math.radians(dec)
    return math.cos(d) * math.cos(a), math.cos(d) * math.sin(a), math.sin(d)


def main():
    pages = json.load(open(os.path.join(SRC, 'Starbox_begin.json')))
    named = {s['hip']: s for s in load('starnames.json') if s.get('hip')}
    hosts = load('exoplanets.json')['systems']
    host_dirs = [(unit(h['ra'], h['dec']), h) for h in hosts if h.get('ra') is not None]
    norm = lambda n: re.sub(r'[^a-z0-9+]', '', n.lower().replace('\u2212', '-'))
    host_by_name = {norm(h['host']): h for h in hosts}
    out, lost, seen = [], [], set()
    for title, raw in pages.items():
        text = strip(raw)
        p = boxes(text, 'Starbox')
        ra, dec = angle(p.get('ra') or p.get('ra1'), True), angle(p.get('dec') or p.get('dec1'), False)
        if ra is None or dec is None: lost.append((title, 'position')); continue
        plx = number(p.get('parallax'))
        ly, pc = number(p.get('dist_ly')), number(p.get('dist_pc'))
        if pc and re.search(r'kpc', p['dist_pc']): pc *= 1000
        if pc and re.search(r'Mpc', p['dist_pc']): pc *= 1e6
        far = lambda key: {'thousand': 1e3, 'million': 1e6, 'billion': 1e9}.get((re.search(r'thousand|million|billion', p.get(key, '')) or [None])[0], 1)
        if pc and pc < 1e5: pc *= far('dist_pc')
        if ly and ly < 1e5: ly *= far('dist_ly') * (1000 if re.search('kly', p['dist_ly']) else 1)
        dist = pc or (ly / 3.26156 if ly else None) or (1000 / plx if plx and plx > 0.05 else None)
        spect = plain(p.get('class', ''))
        spect = re.sub(r'\{\{\s*val\s*\|(?:p=)?([^{}|]*)\|?([^{}|]*)[^{}]*\}\}', r'\1\2', spect)
        spect = re.sub(r'\{\{.*?\}\}', '', spect).strip()
        spect = re.sub(r'^(?:A:|Aa?:|primary:)\s*', '', spect)[:28].strip(' ,;/(')
        words = plain(' '.join((p.get('type', ''), p.get('variable', ''))))
        lead = re.split(r'\n==', text[text.rfind('{{Starbox'):], maxsplit=1)[0]
        sentence = re.search(r"'''.{0,900}", lead, flags=re.S)
        first = plain(sentence.group())[:420] if sentence else ''
        kind = kind_of(spect, words + ' ' + (first[:260] if not words else ''))
        teff = number(p.get('temperature') or p.get('temperature1'))
        if teff and teff < 200: teff = teff * 1000 if teff > 1.5 else None
        teff = teff or temperature(spect, kind)
        lum = number(p.get('luminosity') or p.get('luminosity_bolometric') or p.get('luminosity_visual'))
        radius = number(p.get('radius') or p.get('radius1'))
        measured = bool(radius)
        mass = number(p.get('mass') or p.get('mass1'))
        if mass is None and number(p.get('mass_mj')): mass = number(p.get('mass_mj')) / 1047.6
        mag = number(p.get('appmag_v') or p.get('appmag_1_v'))
        fix = FIXES.get(title, {})
        dist, radius, teff = fix.get('d', dist), fix.get('r', radius), fix.get('t', teff)
        if not dist: lost.append((title, 'distance')); continue
        if not teff: teff = 5500
        if not radius and lum and kind not in ('Pulsar', 'Magnetar'):
            radius = math.sqrt(max(lum, 1e-9)) * (5772 / teff) ** 2
        if not radius: radius = guess_radius(spect, kind, teff)
        if kind in ('Pulsar', 'Magnetar'): radius, teff = 1.7e-5, 1e6
        # A brown dwarf's is often given against Jupiter's instead of the Sun's.
        if kind in ('Brown dwarf', 'Rogue planet') and radius > 0.35: radius = 0.1 * min(radius, 2) if radius < 5 else 0.1
        if kind in ('Pulsar', 'Magnetar') and re.match(r'^[OBAFGKM]\d', spect or ''): kind = 'X-ray binary'; radius = guess_radius(spect, None, temperature(spect, None)); teff = temperature(spect, None)
        if kind == 'Brown dwarf' and ROGUES.search(title) and (mass or 0) < 0.0135: kind = 'Rogue planet'
        if kind == 'Rogue planet' and (mass or 0) > 0.0145: kind = 'Brown dwarf'
        if kind in ('Brown dwarf', 'Rogue planet') and not 0.07 < radius < 0.3: radius = 0.1
        if not kind and radius > 350 and teff < 4500: kind = 'Red supergiant' if (mass or 9) > 7 else 'Red giant'
        if not 1e-6 < radius < 3000 or not 100 < teff < 3e6: lost.append((title, f'odd {radius} {teff}')); continue
        names = names_of(p.get('names'))
        hip = next((int(m.group(1)) for n in names for m in [re.match(r'^HIP\s*(\d+)', n)] if m), None)
        keep = [n for n in names if n != title and not re.search(r'[{}|=]', n) and not re.match(r'^(?:GSC|2MASS|SAO|TYC|IRAS|WISE|PPM|CCDM|WDS|AAVSO|LTT|NLTT|UCAC|ADS|BD|CD|CPD|Gaia|DENIS|FK5|GC|LFT|LHS|LP|G |TIC|GCRV|SDSS|HR|HD|HIP|[-+\d])', n)][:5]
        hd = next((n for n in names if n.startswith('HD ')), None)
        if hd and hd != title: keep.append(hd)
        row = {'n': fix.get('n', title.replace(' (star)', '')), 'ra': round(ra, 5), 'dec': round(dec, 5), 'd': rounded(dist, 5), 'r': rounded(radius), 't': round(teff), 'm': rounded(mass) if mass and mass < 400 else None,
               's': spect or None, 'k': kind, 'v': mag if mag is not None and -30 < mag < 40 else None, 'a': keep or None, 'x': None if measured else 1}
        if 'a' in fix: row['a'] = fix['a']
        t2, r2, m2 = (number(p.get(k + '2')) for k in ('temperature', 'radius', 'mass'))
        if m2 is None and number(p.get('mass_mj2')): m2 = number(p.get('mass_mj2')) / 1047.6
        if t2 and t2 > 300 and (r2 or m2):
            # How far apart: the axis in au, or from the period and the masses.
            axis = re.search(r'([\d.]+)\s*(?:\[\[)?(?:au|astronomical unit)', plain(p.get('axis_unitless', '')) , flags=re.I)
            au = float(axis.group(1)) if axis else None
            years = number(p.get('period')) or ((number(p.get('period_unitless')) or 0) / (365.25 if re.search('day', p.get('period_unitless', '')) else 1)) or None
            if not au and years: au = (years ** 2 * ((mass or 1) + (m2 or 1))) ** (1 / 3)
            arc = number(p.get('axis'))
            if not au and arc: au = arc * dist
            r2 = r2 or max(0.1, min(m2 ** 0.8, 20))
            if au and au * 215 > (radius + r2) * 0.9:
                row['b'] = {k: v for k, v in dict(t=round(t2), r=rounded(r2), m=rounded(m2 or r2 ** 1.25), au=rounded(au)).items()}
        here = unit(ra, dec)
        host = next((h for n in [title, *names] for h in [host_by_name.get(norm(n))] if h), None)
        if not host:
            for direction, h in host_dirs:
                if sum(a * b for a, b in zip(here, direction)) > math.cos(math.radians(20 / 3600)): host = h; break
        if hip in named: row['i'] = named[hip]['i']
        if host: row['h'] = host['host']
        if row['n'] in seen: continue
        seen.add(row['n'])
        out.append({k: v for k, v in row.items() if v is not None})
    # The second star of a pair is drawn with the first, not again on its own.
    by_name = {r['n']: r for r in out}
    for r in [r for r in out if re.search(r' [BC]$', r['n']) and 'i' not in r and 'h' not in r]:
        first = by_name.get(r['n'][:-2]) or by_name.get(r['n'][:-1] + 'A')
        if not first: continue
        if r['n'].endswith('B'):
            first.setdefault('b', {'t': r['t'], 'r': r['r'], 'm': r.get('m', 0.6), 'au': 60})
            first['b']['n'] = r['n']
        first.setdefault('a', []).append(r['n'])
        out.remove(r)
    # An article on a pair is about the bright one, whatever its partner is.
    for r in out:
        if (r.get('k') == 'White dwarf' and r['r'] > 0.1) or (r.get('k') == 'Subdwarf' and not re.match(r'^\s*(?:sd|esd|usd)', r.get('s') or '')):
            r.pop('k')
        elif r.get('k') == 'Subdwarf': r['k'] = 'Hot subdwarf' if r['t'] > 15000 else 'Red dwarf' if r['t'] < 3950 else 'Subdwarf'
    out = [r for r in out if not (r['n'].startswith('PSR ') and r['r'] > 1)]
    # Two rogue planets whose articles carry a planet's fact box, with no position in it.
    out += [
        {'n': 'CFBDSIR 2149\u22120403', 'ra': 327.4467, 'dec': -4.0525, 'd': 54.6, 'r': 0.11, 't': 700, 'm': 0.0076, 's': 'T7', 'k': 'Rogue planet', 'a': ['CFBDSIR J214947.2-040308.9']},
        {'n': 'OGLE-2016-BLG-1928', 'ra': 270.3815, 'dec': -29.1295, 'd': 8000, 'r': 0.0092, 't': 260, 'm': 1e-6, 'k': 'Rogue planet', 'a': ['OGLE-2016-BLG-1928L'], 'x': 1},
    ]
    out.sort(key=lambda r: r['n'])
    neutron = neutron_stars([r for r in out if r.get('k') in ('Pulsar', 'Magnetar')])
    out = [r for r in out if not r.pop('taken', False)]
    json.dump({'source': 'Figures from the fact boxes of English Wikipedia (CC BY-SA 4.0); ATNF pulsar catalogue; McGill magnetar catalogue', 'stars': out, 'neutron': neutron},
              open(os.path.join(ROOT, 'notable.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    return out, neutron, lost


if __name__ == '__main__':
    out, neutron, lost = main()
    print(len(neutron), 'neutron stars,', len(out), 'stars,', sum('i' in r for r in out), 'in HYG,', sum('h' in r for r in out), 'planet hosts,', len(lost), 'left out')
