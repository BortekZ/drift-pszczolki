# Shops, fuel stations, car parks, bus stops for src/feat/shops.js.
# In:  data/osm.json (buildings), data/feat_shops_osm.json (one Overpass fetch: bus stops, parking, shops, lockers), data/map.json
# Out: data/feat_shops.json (game metres, x east / z south)
# Usage: python -I tools/feat_shops.py
import json, math, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAT0, LON0 = 54.1735247, 18.6959942
KX = 111320 * math.cos(math.radians(LAT0))
xz = lambda p: ((p['lon'] - LON0) * KX, -(p['lat'] - LAT0) * 110540)
load = lambda f: json.load(open(os.path.join(ROOT, 'data', f), encoding='utf8'))
r1 = lambda v: round(v, 1)

osm = load('osm.json')['elements'] + load('feat_shops_osm.json')['elements']
ways = {e['id']: e for e in osm if e['type'] == 'way'}
nodes = {e['id']: e for e in osm if e['type'] == 'node'}
M = load('map.json')

def ring(e): return [c for p in e['geometry'] for c in xz(p)]
def centroid(p):
    n = len(p) // 2
    return sum(p[0::2]) / n, sum(p[1::2]) / n
def open_ring(p): return p[:-2] if len(p) > 4 and p[0] == p[-2] and p[1] == p[-1] else p
def in_poly(x, z, p):
    c, n = False, len(p) // 2
    j = n - 1
    for i in range(n):
        xi, zi, xj, zj = p[i*2], p[i*2+1], p[j*2], p[j*2+1]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: c = not c
        j = i
    return c

BC = [(centroid(open_ring(b['p'])), b) for b in M['buildings']]
def bld_of_way(wid):
    cx, cz = centroid(open_ring(ring(ways[wid])))
    (bx, bz), b = min(BC, key=lambda t: math.hypot(t[0][0] - cx, t[0][1] - cz))
    assert math.hypot(bx - cx, bz - cz) < 5, wid
    return b
def bld_at(x, z):
    for _, b in BC:
        if in_poly(x, z, open_ring(b['p'])): return b
def eave(b): return b['roof'][1] if b.get('roof') and len(b['roof']) == 9 else b['h']

# shop -> fascia style (src/feat/shops.js STYLES); text is the real name, colours brand-like, no logos
WAY_SHOPS = [
    (177388004, 'Biedronka', 'biedronka'), (177797783, 'Żabka', 'zabka'), (224519594, 'Lewiatan', 'lewiatan'),
    (177797729, 'Zet Delikatesy', 'zet'), (225156950, 'Zet', 'zet'), (177797749, 'Koydo', 'koydo'),
    (177797745, 'Piekarnia Jędruś', 'jedrus'), (177797751, 'Apteka Dbam o Zdrowie', 'apteka'),
    (224675054, 'Bar Słoneczny', 'bar'), (790909811, 'Myjnia samoobsługowa', 'myjnia'),
    (177789704, 'ORLEN', 'orlen'), (699216217, 'ORLEN', 'orlen'),
]
NODE_SHOPS = [
    (2339609435, 'Piekarnia Pszczółka', 'bakery'), (2317568854, 'Palcem Czesane', 'fryzjer'),
    (12241787491, 'Oko-Pasja', 'optyk'), (12241787493, 'Pepco', 'pepco'), (12241787494, 'Rossmann', 'rossmann'),
    (13384308332, 'Lidl', 'lidl'), (14305358301, 'Sklep wielobranżowy', 'generic'), (2317568821, 'Sklep spożywczy', 'generic'),
]
shops = []
for wid, name, style in WAY_SHOPS:
    b = bld_of_way(wid)
    shops.append({'n': name, 's': style, 'p': [r1(v) for v in open_ring(b['p'])], 'h': r1(eave(b)), 'way': wid})
for nid, name, style in NODE_SHOPS:
    x, z = xz(nodes[nid]); b = bld_at(x, z)
    if not b:  # node just outside its building: take the nearest footprint
        (bx, bz), b = min(BC, key=lambda t: math.hypot(t[0][0] - x, t[0][1] - z))
        if math.hypot(bx - x, bz - z) > 25: continue
    shops.append({'n': name, 's': style, 'p': [r1(v) for v in open_ring(b['p'])], 'h': r1(eave(b)), 'at': [r1(x), r1(z)]})

# car parks (amenity=parking areas); the supermarkets get a trolley shelter on theirs
SUPER = {177388010: 'Biedronka', 224522357: 'Lewiatan', 177388009: 'Zet Delikatesy', 1305525759: 'Zet', 865764836: 'Lidl'}
parks = []
for e in ways.values():
    t = e.get('tags', {})
    if t.get('amenity') != 'parking' or e['geometry'][0] != e['geometry'][-1]: continue
    p = open_ring(ring(e)); cx, cz = centroid(p)
    if abs(cx) > 1400 or abs(cz) > 1400: continue
    surf = 'pavers' if t.get('surface') in ('paving_stones', 'grass_paver', 'sett') else 'asphalt'
    parks.append({'p': [r1(v) for v in p], 'surf': surf, 'shop': SUPER.get(e['id'], ''), 'id': e['id']})

# Orlen: station shop + canopies (OSM building=roof, which map.json keeps as a solid small building)
fuel = []
for wid, addr in ((177789704, 'Gdańska 32'), (699216217, 'Tczewska 22')):
    sx, sz = centroid(open_ring(ring(ways[wid])))
    canopies = []
    for e in ways.values():
        t = e.get('tags', {})
        if t.get('building') != 'roof': continue
        p = open_ring(ring(e)); cx, cz = centroid(p)
        if math.hypot(cx - sx, cz - sz) > 60: continue
        b = bld_of_way(e['id'])
        # lane direction: the covered driveway under it, else the long side
        lane = None
        for d in ways.values():
            dt = d.get('tags', {})
            if dt.get('highway') == 'service' and dt.get('covered') == 'yes':
                q = ring(d)
                for i in range(0, len(q) - 2, 2):
                    mx, mz = (q[i] + q[i+2]) / 2, (q[i+1] + q[i+3]) / 2
                    if in_poly(mx, mz, p):
                        l = math.hypot(q[i+2] - q[i], q[i+3] - q[i+1]) or 1
                        lane = [round((q[i+2] - q[i]) / l, 4), round((q[i+3] - q[i+1]) / l, 4)]
        canopies.append({'p': [r1(v) for v in open_ring(b['p'])], 'h': r1(eave(b)), 'lane': lane, 'glass': t.get('roof:material') == 'glass'})
    fuel.append({'addr': addr, 'c': [r1(sx), r1(sz)], 'canopies': canopies})

stops = []
for e in nodes.values():
    t = e.get('tags', {})
    if t.get('highway') != 'bus_stop': continue
    x, z = xz(e)
    if abs(x) > 1400 or abs(z) > 1400: continue
    name = t.get('name', '')
    if name.startswith('linia'): name = ''
    sh = t.get('shelter') != 'no'  # untagged village stops usually have a shelter
    stops.append({'x': r1(x), 'z': r1(z), 'n': name, 'sh': sh, 'b': t.get('bench', 'yes' if sh else 'no') == 'yes'})
lockers = [{'x': r1(xz(e)[0]), 'z': r1(xz(e)[1]), 'ref': e['tags'].get('ref', '')} for e in nodes.values()
           if e.get('tags', {}).get('amenity') == 'parcel_locker' and max(map(abs, xz(e))) < 1400]

out = {'shops': shops, 'parks': parks, 'fuel': fuel, 'stops': stops, 'lockers': lockers}
json.dump(out, open(os.path.join(ROOT, 'data', 'feat_shops.json'), 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
print({k: len(v) for k, v in out.items()}, [len(f['canopies']) for f in fuel], [c['lane'] for f in fuel for c in f['canopies']])
