# OSM (data/osm.json) + data/map.json -> data/feat_leisure.json: stadium, pitches, playgrounds, parks, cemeteries,
# allotments, PORD. Game metres: x east, z south. Run: python -I tools/feat_leisure.py   (numpy only)
import json, math, os
import numpy as np
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
LAT0, LON0 = 54.1735247, 18.6959942
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110540
R1 = lambda v: round(float(v), 1)

def P(g):
    p = [v for q in g for v in (R1((q['lon'] - LON0) * KX), R1(-(q['lat'] - LAT0) * KZ))]
    if len(p) > 4 and p[:2] == p[-2:]: p = p[:-2]  # open the ring
    return p

def cen(p):
    a = np.array(p).reshape(-1, 2); return [R1(a[:, 0].mean()), R1(a[:, 1].mean())]

def inpoly(pts, p):  # vectorised even-odd test, pts (n, 2)
    a = np.array(p).reshape(-1, 2); b = np.roll(a, -1, 0); x, z = pts[:, 0:1], pts[:, 1:2]
    c = ((a[:, 1] > z) != (b[:, 1] > z)) & (x < (b[:, 0] - a[:, 0]) * (z - a[:, 1]) / (b[:, 1] - a[:, 1] + 1e-12) + a[:, 0])
    return c.sum(1) % 2 == 1

def segdist(pts, p, closed=False):  # distance from pts (n, 2) to polyline p
    a = np.array(p + (p[:2] if closed else [])).reshape(-1, 2); d = np.full(len(pts), 1e9)
    for A, B in zip(a[:-1], a[1:]):
        ab = B - A; t = np.clip(((pts - A) @ ab) / max(ab @ ab, 1e-9), 0, 1)
        d = np.minimum(d, np.hypot(*(pts - A - t[:, None] * ab).T))
    return d

def obb(p):  # minimum-area rectangle [cx, cz, angle of the long axis u, half length along u, half width]
    a = np.array(p).reshape(-1, 2); best = None
    for i in range(len(a)):
        e = a[(i + 1) % len(a)] - a[i]; ang = math.atan2(e[1], e[0])
        u, v = np.array([math.cos(ang), math.sin(ang)]), np.array([-math.sin(ang), math.cos(ang)])
        pu, pv = a @ u, a @ v; area = (pu.max() - pu.min()) * (pv.max() - pv.min())
        if best is None or area < best[0]:
            c = u * (pu.max() + pu.min()) / 2 + v * (pv.max() + pv.min()) / 2
            hu, hv = (pu.max() - pu.min()) / 2, (pv.max() - pv.min()) / 2
            if hv > hu: ang, hu, hv = ang + math.pi / 2, hv, hu
            best = (area, [R1(c[0]), R1(c[1]), round(math.atan2(math.sin(ang), math.cos(ang)), 4), R1(hu), R1(hv)])
    return best[1]

M = json.load(open(os.path.join(ROOT, 'data', 'map.json'), encoding='utf-8'))
STREETS = [r for r in M['roads'] if r['t'] not in ('track', 'raceway', 'service')]

def gate(p, prefer=None):  # boundary point nearest a street (optionally a named one) + outward normal [x, z, nx, nz]
    a = np.array(p).reshape(-1, 2); pts = []
    for A, B in zip(a, np.roll(a, -1, 0)):
        n = max(1, int(np.hypot(*(B - A)) // 1.0))
        for k in range(n): pts.append(A + (B - A) * (k + 0.5) / n)
    pts = np.array(pts); c = a.mean(0); d = np.full(len(pts), 1e9)
    near = lambda q: np.hypot(*(np.array(q).reshape(-1, 2) - c).T).min() < 800
    roads = [r for r in STREETS if (not prefer or r.get('n') == prefer) and near(r['p'])] or [r for r in STREETS if near(r['p'])]
    for r in roads: d = np.minimum(d, segdist(pts, r['p']) - r['w'] / 2)
    k = int(np.argmin(d)); g = pts[k]
    # edge normal at the gate, flipped to point out of the polygon
    i = min(range(len(a)), key=lambda i: segdist(g[None], list(a[i]) + list(a[(i + 1) % len(a)]))[0])
    e = a[(i + 1) % len(a)] - a[i]; n = np.array([e[1], -e[0]]) / (np.hypot(*e) or 1)
    if inpoly((g + n * 0.5)[None], p)[0]: n = -n
    return [R1(g[0]), R1(g[1]), round(float(n[0]), 3), round(float(n[1]), 3), R1(d[k])]

els = json.load(open(os.path.join(ROOT, 'data', 'osm.json'), encoding='utf-8'))['elements']
ways = {e['id']: e for e in els if e['type'] == 'way' and e.get('geometry')}
STADIUM_PITCH, STADIUM_TRACK, DRESSING, PORD = 865765029, 865765028, 678501527, 361609526
out = {'stadium': {'pitch': P(ways[STADIUM_PITCH]['geometry']), 'track': P(ways[STADIUM_TRACK]['geometry']),
                   'dressing': cen(P(ways[DRESSING]['geometry'])), 'name': 'Stadion im. 500-lecia Pszczółek',
                   'trackName': ways[STADIUM_TRACK]['tags'].get('name', '')},
       'pitches': [], 'playgrounds': [], 'parks': [], 'cemeteries': [], 'allotments': [], 'recreation': [], 'pord': None}
for i, e in ways.items():
    t = e.get('tags', {})
    if e['geometry'][0] != e['geometry'][-1]: continue  # areas only
    p = P(e['geometry'])
    if t.get('leisure') == 'pitch' and i != STADIUM_PITCH: out['pitches'].append({'sport': t.get('sport', 'multi'), 'p': p, 'obb': obb(p)})
    elif t.get('leisure') == 'playground': out['playgrounds'].append({'p': p, 'obb': obb(p)})
    elif t.get('leisure') == 'park': out['parks'].append({'n': t.get('name', ''), 'p': p, 'gate': gate(p)})
    elif t.get('landuse') == 'cemetery':
        out['cemeteries'].append({'n': t.get('name', ''), 'street': t.get('addr:street', ''), 'p': p, 'obb': obb(p), 'gate': gate(p, t.get('addr:street'))})
    elif t.get('landuse') == 'allotments': out['allotments'].append({'p': p, 'obb': obb(p), 'gate': gate(p)})
    elif t.get('landuse') == 'recreation_ground': out['recreation'].append({'p': p})

# PORD: outline, karting track (asphalt raceway), skid pad (round closed service way), entrance from ul. Żuławska
pord = {'p': P(ways[PORD]['geometry']), 'name': 'PORD Pszczółki'}
for i, e in ways.items():
    t = e.get('tags', {})
    if t.get('highway') == 'raceway' and t.get('surface') == 'asphalt': pord['track'] = P(e['geometry'])
    if t.get('highway') == 'service' and e['geometry'][0] == e['geometry'][-1]:
        p = P(e['geometry']); c = cen(p)
        r = [math.hypot(p[k] - c[0], p[k + 1] - c[1]) for k in range(0, len(p), 2)]
        m = sum(r) / len(r)
        if len(r) > 8 and max(r) - min(r) < 0.15 * m and 10 < m < 40 and math.hypot(c[0] - 970, c[1] + 505) < 300:
            pord['pad'] = [c[0], c[1], R1(m)]
pord['gate'] = gate(pord['p'], 'Żuławska')

# second painted drift circle: the open spot inside PORD farthest from roads, buildings and the fence
PP = np.array(pord['p']).reshape(-1, 2)
g = np.array([(x, z) for x in np.arange(PP[:, 0].min(), PP[:, 0].max(), 2) for z in np.arange(PP[:, 1].min(), PP[:, 1].max(), 2)])
g = g[inpoly(g, pord['p'])]
c = segdist(g, pord['p'], True)
near = lambda p: np.hypot(*(np.array(p).reshape(-1, 2) - PP.mean(0)).T).min() < 500
for r in M['roads']:
    if near(r['p']): c = np.minimum(c, segdist(g, r['p']) - (r['w'] / 2 + 1))
for b in M['buildings']:
    if near(b['p']): c = np.minimum(c, segdist(g, b['p'], True))
px, pz, pr = pord['pad']
c[np.hypot(g[:, 0] - px, g[:, 1] - pz) < pr + 25] = 0  # not the skid pad itself
k = int(np.argmax(c)); pord['pad2'] = [R1(g[k][0]), R1(g[k][1]), R1(min(c[k] - 2, 24))]
out['pord'] = pord

# self-checks
assert len(out['stadium']['pitch']) == 8 and len(out['stadium']['track']) > 16, 'stadium missing'
assert 'pad' in pord and len(pord['track']) > 100, 'PORD pad/track missing'
assert pord['pad2'][2] > 12, 'no room for the second drift pad'
assert len(out['cemeteries']) == 2 and all(c['gate'][4] < 40 for c in out['cemeteries']), 'cemetery gates too far from a street'
assert inpoly(np.array([[0.0, 0.0], [1.0, 1.0]]), [-1, -1, 2, -1, 2, 2, -1, 2]).all() and not inpoly(np.array([[5.0, 5.0]]), [0, 0, 1, 0, 1, 1]).any()
json.dump(out, open(os.path.join(ROOT, 'data', 'feat_leisure.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
print({k: (len(v) if isinstance(v, list) else 'ok') for k, v in out.items()}, 'pad', pord['pad'], 'pad2', pord['pad2'], 'gate', pord['gate'])
for c in out['cemeteries']: print(c['n'], c['obb'], c['gate'])
for c in out['parks'] + out['allotments']: print(c.get('n', 'ROD'), c['gate'])
for c in out['pitches'] + out['playgrounds']: print(c.get('sport', 'plac'), c['obb'])
