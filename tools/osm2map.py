# OSM Overpass JSON -> compact map.json in metres (x east, z south), origin = Pszczółki centre.
import json, math, sys
LAT0, LON0 = 54.1735247, 18.6959942
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110540
def P(g): return [v for q in g for v in (round((q['lon'] - LON0) * KX, 1), round(-(q['lat'] - LAT0) * KZ, 1))]
W = {'primary': 8, 'primary_link': 6, 'secondary': 7.5, 'tertiary': 6.5, 'unclassified': 5.5, 'residential': 5.5, 'living_street': 4.5,
     'service': 3.5, 'track': 3, 'raceway': 6}
SMALL = {'garage', 'garages', 'shed', 'roof', 'carport', 'hut', 'kiosk', 'service', 'greenhouse'}
d = json.load(open(sys.argv[1], encoding='utf-8'))['elements']
out = {'roads': [], 'paths': [], 'buildings': [], 'areas': [], 'rail': [], 'water': [], 'trees': []}
for e in d:
    t = e.get('tags', {})
    if e['type'] == 'node':
        out['trees'] += P([e]); continue
    g = e.get('geometry')
    if not g: continue
    p = P(g)
    if 'building' in t:
        b = t['building']
        lv = t.get('building:levels')
        try: lv = float(lv.split(';')[0])
        except Exception: lv = None
        if 'height' in t:
            try: h = float(t['height'].replace('m', '').strip())
            except Exception: h = None
        else: h = None
        kind = 's' if b in SMALL else ('a' if b in ('apartments', 'commercial', 'retail', 'industrial', 'warehouse', 'school', 'church', 'public') else 'h')
        if h is None: h = (lv * 3 + 0.5) if lv else {'s': 2.8, 'a': 9, 'h': 3.5}[kind]
        out['buildings'].append({'p': p, 'h': round(h, 1), 'k': kind, 'r': t.get('roof:shape', '')})
    elif 'highway' in t:
        hw = t['highway']
        if hw in W: out['roads'].append({'t': hw, 'w': W[hw], 'n': t.get('name', ''), 'p': p})
        elif hw in ('footway', 'path', 'cycleway', 'steps', 'pedestrian'): out['paths'].append(p)
    elif 'railway' in t:
        if t['railway'] in ('rail', 'light_rail', 'disused', 'abandoned') and g[0] != g[-1]: out['rail'].append(p)
    elif 'waterway' in t:
        out['water'].append({'w': 3 if t['waterway'] in ('river', 'canal') else 1.5, 'p': p})
    else:
        k = t.get('landuse') or t.get('natural') or t.get('leisure')
        if k == 'tree_row': out['trees'] += p; continue
        if g[0]['lat'] == g[-1]['lat'] and g[0]['lon'] == g[-1]['lon']: out['areas'].append({'t': k, 'p': p})
json.dump(out, open(sys.argv[2], 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
xs = [v for r in out['roads'] for v in r['p'][0::2]]; zs = [v for r in out['roads'] for v in r['p'][1::2]]
print({k: len(v) for k, v in out.items()}, 'x', min(xs), max(xs), 'z', min(zs), max(zs))
