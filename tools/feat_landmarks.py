# Real Pszczółki landmarks: OSM footprints / platforms / town-sign spots -> data/feat_landmarks.json (game metres).
# Inputs: data/osm.json (ways), data/map.json (roof shapes measured by tools/dsm.py), data/feat_landmarks_osm.json
# (one cached Overpass answer: traffic_sign / station nodes). Run: python -I tools/feat_landmarks.py
import json, math, os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
LAT0, LON0 = 54.1735247, 18.6959942
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110540
def xz(lat, lon): return round((lon - LON0) * KX, 2), round(-(lat - LAT0) * KZ, 2)
def P(g): return [v for q in g for v in xz(q['lat'], q['lon'])]
def load(n): return json.load(open(os.path.join(ROOT, 'data', n), encoding='utf-8'))
osm = {e['id']: e for e in load('osm.json')['elements'] if e['type'] == 'way'}
mp = load('map.json')
nodes = load('feat_landmarks_osm.json')['elements']

def open_ring(p): return p[:-2] if len(p) > 4 and p[0] == p[-2] and p[1] == p[-1] else p
def area(p):
    n = len(p) // 2
    return sum(p[i*2] * p[(i+1) % n*2+1] - p[(i+1) % n*2] * p[i*2+1] for i in range(n)) / 2
def cen(p): n = len(p) // 2; return sum(p[0::2]) / n, sum(p[1::2]) / n
def seg_dist(px, pz, x1, z1, x2, z2):
    dx, dz = x2 - x1, z2 - z1; l = dx*dx + dz*dz
    t = max(0, min(1, ((px-x1)*dx + (pz-z1)*dz) / l)) if l else 0
    cx, cz = x1 + dx*t, z1 + dz*t
    return math.hypot(px-cx, pz-cz), cx, cz
def nearest_road(x, z, street=None, types=None):
    best = None
    for r in mp['roads']:
        if r['t'] == 'track' or (street and r['n'] != street) or (types and r['t'] not in types): continue
        q = r['p']
        for i in range(0, len(q) - 3, 2):
            d, cx, cz = seg_dist(x, z, q[i], q[i+1], q[i+2], q[i+3])
            if best is None or d < best[0]:
                l = math.hypot(q[i+2]-q[i], q[i+3]-q[i+1]) or 1
                best = (d, cx, cz, (q[i+2]-q[i]) / l, (q[i+3]-q[i+1]) / l, r)
    return best

def building(wid, street=None, name=None):
    e = osm[wid]; p = open_ring(P(e['geometry']))
    if area(p) > 0: p = [v for i in range(len(p)//2 - 1, -1, -1) for v in (p[i*2], p[i*2+1])]  # same winding as world.js
    cx, cz = cen(p)
    mb = min(mp['buildings'], key=lambda b: math.hypot(cen(open_ring(b['p']))[0]-cx, cen(open_ring(b['p']))[1]-cz))
    assert math.hypot(cen(open_ring(mb['p']))[0]-cx, cen(open_ring(mb['p']))[1]-cz) < 1, wid
    street = street or e['tags'].get('addr:street')
    rd = nearest_road(cx, cz, street) or nearest_road(cx, cz)
    # wall facing that road: outward side looks at the road, middle closest to it (same rule as world.js)
    n = len(p) // 2; sgn = 1 if area(p) > 0 else -1; wall = None
    for i in range(n):
        j = (i + 1) % n; x1, z1, x2, z2 = p[i*2], p[i*2+1], p[j*2], p[j*2+1]; l = math.hypot(x2-x1, z2-z1)
        if l < 2: continue
        nx, nz = sgn * (z2-z1) / l, -sgn * (x2-x1) / l; mx, mz = (x1+x2) / 2, (z1+z2) / 2
        if nx * (rd[1]-mx) + nz * (rd[2]-mz) <= 0: continue
        d = math.hypot(rd[1]-mx, rd[2]-mz)
        if wall is None or d < wall[0]: wall = (d, [round(v, 2) for v in (x1, z1, x2, z2, nx, nz)])
    return {'id': wid, 'name': name or e['tags'].get('name', ''), 'p': p, 'roof': mb.get('roof'), 'h': mb['h'],
            'c': [round(cx, 2), round(cz, 2)], 'wall': wall[1], 'road': [round(rd[1], 2), round(rd[2], 2), round(rd[5]['w'], 1)]}

out = {'b': {}, 'platforms': [], 'signs': []}
for key, wid, street in [('church', 177797732, 'Kościelna'), ('church2', 177797730, None), ('chapel', 695509102, None),
                         ('station', 224521619, None), ('bikes', 1083490044, None), ('townhall', 177801706, None),
                         ('osp', 224675071, None), ('police', 790909813, None), ('school', 158841653, None),
                         ('kinder', 1028804437, None), ('post', 224521618, None), ('bartnik', 177797784, 'Tczewska'),
                         ('lawenda', 247282654, None)]:
    out['b'][key] = building(wid, street)

# platforms: polygon ring + the edge lines along the tracks. 392270037 is the Skowarcz halt (its stop nodes say so).
for wid, name, town in [(385962704, 'peron 1', 'Pszczółki'), (385962705, 'peron 2', 'Pszczółki'), (392270037, 'peron 2', 'Skowarcz')]:
    p = open_ring(P(osm[wid]['geometry']))
    out['platforms'].append({'name': name, 'town': town, 'p': p})

# town signs: real traffic_sign nodes (city_limit Pszczółki, PL:D-42/D-43) grouped per spot, + the east Pomorska exit
spots = []
d_road = lambda x, z: nearest_road(x, z, types=('primary', 'secondary', 'tertiary', 'unclassified'))[0]
other = [xz(e['lat'], e['lon']) for e in nodes if e.get('tags', {}).get('traffic_sign') == 'city_limit' and e['tags'].get('name') != 'Pszczółki']
for e in nodes:
    t = e.get('tags', {})
    ok = (t.get('traffic_sign') == 'city_limit' and t.get('name') == 'Pszczółki') or t.get('traffic_sign') in ('PL:D-42', 'PL:D-43')
    if not ok: continue
    x, z = xz(e['lat'], e['lon'])
    # unnamed D-42/D-43 next to another village's name sign belong to that village (Rębielcz on Główna)
    if t.get('name') != 'Pszczółki' and any(math.hypot(o[0]-x, o[1]-z) < 100 for o in other): continue
    if d_road(x, z) > 30: continue  # off the map (snaps to a road end) or not on a main road
    if not any(math.hypot(s[0]-x, s[1]-z) < 40 for s in spots): spots.append((x, z))
spots.append((1440.0, 46.0))  # Pomorska east: houses end at ~x 1400 (no sign in OSM)
NEXT = {'Skowarcz': (-860, -747)}  # the Skowarcz sign stands on the same spot
for x, z in spots:
    d, rx, rz, tx, tz, r = nearest_road(x, z, types=('primary', 'secondary', 'tertiary', 'unclassified'))
    if tx * (0 - rx) + tz * (100 - rz) < 0: tx, tz = -tx, -tz  # inward = towards the village centre (Pomorska / church)
    nxt = next((k for k, v in NEXT.items() if math.hypot(v[0]-x, v[1]-z) < 60), None)
    out['signs'].append({'x': round(rx, 2), 'z': round(rz, 2), 'tx': round(tx, 4), 'tz': round(tz, 4), 'w': r['w'], 'road': r['n'], 'next': nxt})

for e in nodes:
    if e.get('tags', {}).get('railway') == 'station': out['stationNode'] = list(xz(e['lat'], e['lon']))
json.dump(out, open(os.path.join(ROOT, 'data', 'feat_landmarks.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print({k: (len(v) if isinstance(v, (list, dict)) else v) for k, v in out.items()})
for s in out['signs']: print('sign', s)
for k, b in out['b'].items(): print(k, b['c'], 'wall', b['wall'], 'road', b['road'], b['roof'][:3] if b['roof'] else b['h'])
