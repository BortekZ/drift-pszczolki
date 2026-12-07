# Orthophoto (GUGiK / geoportal.gov.pl, open data) for the game area:
#  1) download WMS tiles over the world bounds (sharper near the village centre),
#  2) roof colour of every building = median of the photo pixels inside its footprint,
#  3) tree positions = dark, textured green cells on the photo.
# Usage: python tools/orto.py data/map.json data/orto   (writes tiles + data/orto/index.json, updates map.json)
import json, math, os, subprocess, sys, time
import numpy as np
from PIL import Image, ImageDraw

LAT0, LON0 = 54.1735247, 18.6959942
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110540
WMS = 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolution'
TILE = 400.0  # metres per tile
SPAWN = (49, 870)  # keep in sync with SPAWN_AT in src/world.js

mp, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
m = json.load(open(mp, encoding='utf-8'))
xs = [v for b in m['buildings'] for v in b['p'][0::2]]; zs = [v for b in m['buildings'] for v in b['p'][1::2]]
M = 450  # same margin as world.js
minX, maxX, minZ, maxZ = min(xs) - M, max(xs) + M, min(zs) - M, max(zs) + M
nx, nz = math.ceil((maxX - minX) / TILE), math.ceil((maxZ - minZ) / TILE)
jar = os.path.join(out, 'jar.txt')

def fetch(x0, z0, px, path):
    lat1, lat2 = LAT0 - (z0 + TILE) / KZ, LAT0 - z0 / KZ
    lon1, lon2 = LON0 + x0 / KX, LON0 + (x0 + TILE) / KX
    url = f'{WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=Raster&STYLES=&CRS=EPSG:4326&BBOX={lat1},{lon1},{lat2},{lon2}&WIDTH={px}&HEIGHT={px}&FORMAT=image/jpeg'
    for attempt in range(6):
        subprocess.run(['curl', '-s', '-m', '90', '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', '-c', jar, '-b', jar, '-o', path, url])
        if os.path.exists(path) and os.path.getsize(path) > 2000 and open(path, 'rb').read(2) == b'\xff\xd8': return True
        time.sleep(2 + attempt * 2)
    return False

tiles = []
for j in range(nz):
    for i in range(nx):
        x0, z0 = minX + i * TILE, minZ + j * TILE
        cx, cz = x0 + TILE / 2, z0 + TILE / 2
        # sharpest (0.2 m/px) around the village centre and the spawn on ul. Łąkowa, 0.4 m nearby, coarse far away
        px = 4096 if math.hypot(cx - SPAWN[0], cz - SPAWN[1]) < 230 else 2048 if math.hypot(cx, cz) < 520 or math.hypot(cx - SPAWN[0], cz - SPAWN[1]) < 450 else 1024 if math.hypot(cx, cz) < 1300 else 256
        name = f't_{i}_{j}.jpg'; path = os.path.join(out, name)
        if not (os.path.exists(path) and os.path.getsize(path) > 2000 and Image.open(path).width == px):
            ok = fetch(x0, z0, px, path)
            print(name, px, 'ok' if ok else 'FAIL', flush=True)
        tiles.append({'i': i, 'j': j, 'x0': x0, 'z0': z0, 'px': px, 'f': name})
json.dump({'tile': TILE, 'minX': minX, 'minZ': minZ, 'nx': nx, 'nz': nz, 'tiles': tiles,
           'credit': 'Ortofotomapa: GUGiK, geoportal.gov.pl'}, open(os.path.join(out, 'index.json'), 'w'))

# --- sampling helpers
imgs = {}
def img(t):
    # analysis always at <=1024 px so roof/tree thresholds don't depend on the download resolution
    if t['f'] not in imgs: im = Image.open(os.path.join(out, t['f'])).convert('RGB'); imgs[t['f']] = np.asarray(im.resize((1024, 1024), Image.LANCZOS) if im.width > 1024 else im).astype(np.float32)
    return imgs[t['f']]
def tile_of(x, z):
    i, j = int((x - minX) // TILE), int((z - minZ) // TILE)
    if 0 <= i < nx and 0 <= j < nz: return tiles[j * nx + i]

# --- roof colours
done = 0
for b in m['buildings']:
    p = b['p']; cx = sum(p[0::2]) / (len(p) / 2); cz = sum(p[1::2]) / (len(p) / 2)
    t = tile_of(cx, cz)
    if not t: continue
    a = img(t); s = a.shape[0] / TILE
    poly = [((p[k] - t['x0']) * s, (p[k + 1] - t['z0']) * s) for k in range(0, len(p), 2)]
    mask = Image.new('L', (a.shape[0], a.shape[0])); ImageDraw.Draw(mask).polygon(poly, fill=1)
    mk = np.asarray(mask).astype(bool)
    if mk.sum() < 4: continue
    px = a[mk]
    lum = px.mean(1); keep = px[(lum > np.percentile(lum, 25)) & (lum < np.percentile(lum, 92))]  # drop shadowed side & glare
    if len(keep) < 3: keep = px
    c = np.median(keep, 0)
    b['rc'] = '#%02x%02x%02x' % tuple(int(v) for v in c); done += 1
print('roof colours', done, '/', len(m['buildings']))

# --- trees vs bushes: dark, green, textured 4 m cells. A tree crown is a solid blob; hedges, fences with
# shrubs and dark lawns are thin or isolated -> those become low bushes instead of trees.
trees, bushes = [], []
for t in tiles:
    a = img(t); n = a.shape[0]; s = n / TILE; cell = max(2, int(round(4 * s)))
    h = (n // cell) * cell
    blk = a[:h, :h].reshape(h // cell, cell, h // cell, cell, 3)
    mean = blk.mean((1, 3)); std = blk.std((1, 3)).mean(-1)
    R, G, B = mean[..., 0], mean[..., 1], mean[..., 2]
    lum = (R + G + B) / 3
    canopy = (G > R + 4) & (G > B + 6) & (lum < 95) & (lum > 25) & (std > (10 if n > 300 else 6))
    pad = np.pad(canopy, 1).astype(np.int8)
    nb = sum(pad[1 + dj:pad.shape[0] - 1 + dj, 1 + di:pad.shape[1] - 1 + di] for dj in (-1, 0, 1) for di in (-1, 0, 1)) - canopy
    blob = canopy & (nb >= 5)  # interior of a crown cluster
    rng = np.random.default_rng(t['i'] * 1000 + t['j'])
    jj, ii = np.nonzero(blob)
    for j, i in zip(jj, ii):
        if (i + j) % 2 or rng.random() < 0.3: continue  # ~1 tree per 8 m inside a canopy
        trees += [round(t['x0'] + (i + rng.random()) * cell / s, 1), round(t['z0'] + (j + rng.random()) * cell / s, 1)]
    jj, ii = np.nonzero(canopy & ~blob)
    for j, i in zip(jj, ii):
        if rng.random() < 0.5: continue
        bushes += [round(t['x0'] + (i + rng.random()) * cell / s, 1), round(t['z0'] + (j + rng.random()) * cell / s, 1)]
print('trees', len(trees) // 2, 'bushes', len(bushes) // 2)
m['bushes'] = bushes

# --- road surface from the photo: asphalt is dark grey, gravel/dirt roads are light and warm (beige)
def px_at(x, z):
    t = tile_of(x, z)
    if not t: return None
    a = img(t); s = a.shape[0] / TILE; i, j = int((x - t['x0']) * s), int((z - t['z0']) * s)
    return a[min(j, a.shape[0] - 1), min(i, a.shape[1] - 1)] if 0 <= i and 0 <= j else None
nG = 0
for r in m['roads']:
    if r['t'] in ('primary', 'secondary', 'tertiary', 'track'): continue
    p, samp = r['p'], []
    for k in range(0, len(p) - 2, 2):
        L = math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1])
        for f in np.linspace(0, 1, max(2, int(L / 3))):
            c = px_at(p[k] + (p[k + 2] - p[k]) * f, p[k + 1] + (p[k + 3] - p[k + 1]) * f)
            if c is not None: samp.append(c)
    if len(samp) < 5: continue
    R, G, B = np.median(np.array(samp), 0)
    if (R + G + B) / 3 > 140 and R > B + 12: r['s'] = 'gravel'; nG += 1
    else: r.pop('s', None)
print('gravel roads', nG, '/', len(m['roads']))
m['trees'] = trees
m['ortho'] = True
json.dump(m, open(mp, 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
