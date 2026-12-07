# Real building heights and roof shapes from GUGiK's airborne-laser surface model (NMPT / DSM, 0.5 m grid, open data).
# For every building: ground level from the ring around it, then fit flat / gable (2 directions) / hip roofs to the
# DSM samples inside the footprint and keep the best -> b['roof'] = [type, eave height, ridge height].
# Buildings newer than the laser scan show only ground inside -> left without 'roof' (the game falls back to a generic house).
# Usage: python -I tools/dsm.py data/map.json <cache dir>
import json, math, os, subprocess, sys, time
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(__file__))
from puwg import to2180

LAT0, LON0 = 54.1735247, 18.6959942
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110540
WCS = 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/NMPT/GRID1/WCS/DigitalSurfaceModel'
CELL, RES = 250.0, 0.5

mp, cache = sys.argv[1], sys.argv[2]
os.makedirs(cache, exist_ok=True)
jar = os.path.join(cache, 'jar.txt')
m = json.load(open(mp, encoding='utf-8'))

# game metres (x east, z south) -> PUWG 1992: affine fit (error < 2 cm over the village)
def en(x, z): return to2180(LAT0 - z / KZ, LON0 + x / KX)
o, ex, ez = np.array(en(0, 0)), np.array(en(1000, 0)), np.array(en(0, 1000))
AX, AZ = (ex - o) / 1000, (ez - o) / 1000
def to_en(x, z): return o[0] + AX[0] * x + AZ[0] * z, o[1] + AX[1] * x + AZ[1] * z

def fetch(e1, n1, e2, n2, path):
    url = f'{WCS}?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=DSM_PL-EVRF2007-NH&FORMAT=image/x-aaigrid&SUBSET=y({n1:.0f},{n2:.0f})&SUBSET=x({e1:.0f},{e2:.0f})'
    for attempt in range(6):
        r = subprocess.run(['curl', '-s', '-m', '120', '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', '-c', jar, '-b', jar, url], capture_output=True)
        txt = r.stdout.decode('latin1')
        if 'ncols' in txt:
            body = txt[txt.index('ncols'):]; body = body[:body.index('\n--wcs')] if '\n--wcs' in body else body
            lines = body.split('\n'); hdr = {}; start = 0
            while lines[start].split() and lines[start].split()[0][0].isalpha():  # 5 or 6 header lines
                k, v = lines[start].split()[:2]; hdr[k.lower()] = float(v); start += 1
            a = np.array(' '.join(lines[start:]).split(), dtype=np.float32).reshape(int(hdr['nrows']), int(hdr['ncols']))
            if 'nodata_value' in hdr: a[a == hdr['nodata_value']] = np.nan
            np.savez_compressed(path, a=a, e0=hdr['xllcorner'], n0=hdr['yllcorner'] + hdr['nrows'] * hdr['cellsize'], cs=hdr['cellsize'])
            return True
        time.sleep(2 + attempt * 3)
    return False

# --- download the DSM for every 250 m cell that holds buildings
cells = {}
for bi, b in enumerate(m['buildings']):
    p = b['p']; cx, cz = sum(p[0::2]) / (len(p) / 2), sum(p[1::2]) / (len(p) / 2)
    cells.setdefault((math.floor(cx / CELL), math.floor(cz / CELL)), []).append(bi)
print('cells', len(cells), flush=True)
grids = {}
SPAWN = (49, 870)  # ul. Łąkowa first, so it can be checked while the rest downloads
RMAX = float(sys.argv[3]) if len(sys.argv) > 3 else 1e9  # optional: only cells this close to the spawn
order = sorted(cells, key=lambda c: math.hypot((c[0] + 0.5) * CELL - SPAWN[0], (c[1] + 0.5) * CELL - SPAWN[1]))
order = [c for c in order if math.hypot((c[0] + 0.5) * CELL - SPAWN[0], (c[1] + 0.5) * CELL - SPAWN[1]) < RMAX]
for k, (i, j) in enumerate(order):
    path = os.path.join(cache, f'c_{i}_{j}.npz')
    if not os.path.exists(path):
        xs = [i * CELL - 25, (i + 1) * CELL + 25]; zs = [j * CELL - 25, (j + 1) * CELL + 25]  # margin: buildings poke out of their cell
        cor = [to_en(x, z) for x in xs for z in zs]
        ok = fetch(min(c[0] for c in cor), min(c[1] for c in cor), max(c[0] for c in cor), max(c[1] for c in cor), path)
        if not ok: print('FAIL', i, j, flush=True); continue
        if k % 10 == 0: print('downloaded', k + 1, '/', len(order), flush=True)
    d = np.load(path); grids[(i, j)] = (d['a'], float(d['e0']), float(d['n0']), float(d['cs']))

def sample(g, xs, zs):  # bilinear DSM height at game points
    a, e0, n0, cs = g
    e, n = to_en(xs, zs); c = (e - e0) / cs - 0.5; r = (n0 - n) / cs - 0.5
    c0 = np.clip(np.floor(c).astype(int), 0, a.shape[1] - 2); r0 = np.clip(np.floor(r).astype(int), 0, a.shape[0] - 2)
    fc, fr = np.clip(c - c0, 0, 1), np.clip(r - r0, 0, 1)
    return (a[r0, c0] * (1 - fc) * (1 - fr) + a[r0, c0 + 1] * fc * (1 - fr) + a[r0 + 1, c0] * (1 - fc) * fr + a[r0 + 1, c0 + 1] * fc * fr)

def poly_mask(p, x0, z0, step, w, h, grow=0.0):
    im = Image.new('L', (w, h)); d = ImageDraw.Draw(im)
    d.polygon([((p[k] - x0) / step, (p[k + 1] - z0) / step) for k in range(0, len(p), 2)], fill=1)
    a = np.asarray(im).astype(bool)
    r = int(round(abs(grow) / step))
    if r:  # morphological grow (+) / shrink (-)
        f = Image.fromarray(a.astype(np.uint8) * 255)
        from PIL import ImageFilter
        f = f.filter(ImageFilter.MaxFilter(2 * r + 1) if grow > 0 else ImageFilter.MinFilter(2 * r + 1))
        a = np.asarray(f) > 127
    return a

# --- roof fit per building
STEP = 0.5
stats = {}
for (i, j), ids in cells.items():
    g = grids.get((i, j))
    if g is None: continue
    for bi in ids:
        b = m['buildings'][bi]; b.pop('roof', None); p = b['p']
        n = len(p) // 2
        # frame = longest edge direction (same rule as the game)
        best, ax, az = 0, 1, 0
        for k in range(n):
            q = (k + 1) % n; dx, dz = p[q * 2] - p[k * 2], p[q * 2 + 1] - p[k * 2 + 1]; l = math.hypot(dx, dz)
            if l > best: best, ax, az = l, dx / l, dz / l
        A = [p[k * 2] * ax + p[k * 2 + 1] * az for k in range(n)]; C = [-p[k * 2] * az + p[k * 2 + 1] * ax for k in range(n)]
        am, cm, L, W = (min(A) + max(A)) / 2, (min(C) + max(C)) / 2, (max(A) - min(A)) / 2, (max(C) - min(C)) / 2
        if L < 1.2 or W < 1.2: continue
        x0, z0 = min(p[0::2]) - 6, min(p[1::2]) - 6; w, h = int((max(p[0::2]) + 6 - x0) / STEP) + 1, int((max(p[1::2]) + 6 - z0) / STEP) + 1
        inner = poly_mask(p, x0, z0, STEP, w, h, -0.6)
        if inner.sum() < 6: inner = poly_mask(p, x0, z0, STEP, w, h)
        ring = poly_mask(p, x0, z0, STEP, w, h, 4.0) & ~poly_mask(p, x0, z0, STEP, w, h, 1.5)
        jj, ii = np.nonzero(inner); X, Z = x0 + ii * STEP, z0 + jj * STEP
        hz = sample(g, X, Z); rj, ri = np.nonzero(ring); gz = sample(g, x0 + ri * STEP, z0 + rj * STEP)
        ok = np.isfinite(hz); hz, X, Z = hz[ok], X[ok], Z[ok]
        gz = gz[np.isfinite(gz)]
        if len(hz) < 6 or len(gz) < 6: continue
        ground = float(np.percentile(gz, 15)); rel = hz - ground
        if np.median(rel) < 2.0: stats['new'] = stats.get('new', 0) + 1; continue  # not in the scan (built later)
        rel = np.clip(rel, 0, None)
        u = X * ax + Z * az - am; v = -X * az + Z * ax - cm
        au, av = np.abs(u), np.abs(v)
        models = {'flat': np.zeros_like(u), 'gA': np.clip(av / W, 0, 1), 'gC': np.clip(au / L, 0, 1)}
        if L >= W: models['hA'] = np.clip(np.maximum(av / W, (au - (L - W)) / W), 0, 1)
        else: models['hC'] = np.clip(np.maximum(au / L, (av - (W - L)) / L), 0, 1)
        fits = {}
        for name, s in models.items():
            if name == 'flat': hr = float(np.median(rel)); he = hr; res = float(np.sqrt(np.mean((rel - hr) ** 2)))
            else:
                M = np.vstack([np.ones_like(s), s]).T
                (a0, b0), *_ = np.linalg.lstsq(M, rel, rcond=None)
                hr, he = a0, a0 + b0
                res = float(np.sqrt(np.mean((rel - (a0 + b0 * s)) ** 2)))
                if not (hr - he > 0.8 and he > 1.6): continue  # not a real pitched roof
            fits[name] = (res, he, hr)
        name = min(fits, key=lambda k: fits[k][0] * (1.0 if k == 'flat' else 1.12))  # a pitched roof must clearly beat flat
        res, he, hr = fits[name]
        he, hr = float(np.clip(he, 2.2, 40)), float(np.clip(hr, 2.2, 45))
        # roof = [type, eave h, ridge h, frame axis x, axis z, centre along axis, centre across, half length, half width]
        b['roof'] = [name, round(he, 2), round(hr, 2), round(ax, 5), round(az, 5), round(am, 2), round(cm, 2), round(L, 2), round(W, 2)]
        stats[name] = stats.get(name, 0) + 1
print('roofs', stats, flush=True)
json.dump(m, open(mp, 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
