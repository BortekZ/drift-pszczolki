# Fences, gates, thuja hedges, mailboxes and house numbers along the street frontage of residential plots.
# In:  data/map.json (roads, houses, paths, rail, water, trees), data/osm.json (building addresses),
#      data/feat_fences_osm.json (raw Overpass: barrier ways, gate nodes, address nodes; one request, cached)
# Out: data/feat_fences.json for src/feat/fences.js:
#   f:  [[style, kind, x, z, x, z, ...], ...]  fence pieces (kind 0 fence, 1 sliding gate, 2 wicket), polyline on the property line
#       style 0 concrete panels, 1 3D panel green, 2 3D panel anthracite, 3 wooden pickets, 4 blocks + slats, 5 chain-link,
#       6 hedge (OSM), 7 wall (OSM)
#   t:  [x, z, h, ...]           thujas (tuje) planted just inside the fence
#   mb: [x, z, yaw, style, ...]  mailboxes on the fence beside the wicket, facing the street
#   pl: [x, z, yaw, style, 'nr', ...]  house number plates
# Run: python -I tools/feat_fences.py
import json, math, os
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAT0, LON0 = 54.1735247, 18.6959942
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110540
xz = lambda lat, lon: ((lon - LON0) * KX, -(lat - LAT0) * KZ)
load = lambda f: json.load(open(os.path.join(ROOT, 'data', f), encoding='utf-8'))
M = load('map.json')
RAW = load('feat_fences_osm.json')['elements']
BASE = load('osm.json')['elements']

VERGE = 2.2   # property line = road centreline + w/2 + VERGE
STEP = 0.5    # sample spacing along the property line
FRONT = {'residential', 'living_street', 'tertiary', 'primary', 'unclassified', 'service'}
OWN27 = (64.0, 897.0)  # Łąkowa 27: hand-made in world.js with its own fence

def h01(x, z, salt=0):  # deterministic per-position random
    v = math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453
    return v - math.floor(v)

def open_ring(p):
    return p[:-2] if len(p) > 4 and p[0] == p[-2] and p[1] == p[-1] else p

def segdist(px, pz, x1, z1, x2, z2):
    dx, dz = x2 - x1, z2 - z1; l = dx * dx + dz * dz
    t = ((px - x1) * dx + (pz - z1) * dz) / l if l else 0.0
    t = 0.0 if t < 0 else 1.0 if t > 1 else t
    return math.hypot(px - x1 - dx * t, pz - z1 - dz * t)

def in_poly(x, z, p):
    c, n = False, len(p) // 2; j = n - 1
    for i in range(n):
        xi, zi, xj, zj = p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: c = not c
        j = i
    return c

class Grid:  # items registered in every cell their (padded) bbox touches -> one-cell lookups
    def __init__(s, c=20): s.c, s.d = c, {}
    def add(s, it, x1, z1, x2, z2, pad):
        c = s.c
        for ix in range(math.floor((min(x1, x2) - pad) / c), math.floor((max(x1, x2) + pad) / c) + 1):
            for iz in range(math.floor((min(z1, z2) - pad) / c), math.floor((max(z1, z2) + pad) / c) + 1):
                s.d.setdefault((ix, iz), []).append(it)
    def get(s, x, z): return s.d.get((math.floor(x / s.c), math.floor(z / s.c)), ())

# ---------- world bounds (same rule as world.js) ----------
bx = [v for b in M['buildings'] for v in b['p'][0::2]]; bz = [v for b in M['buildings'] for v in b['p'][1::2]]
MINX, MAXX, MINZ, MAXZ = min(bx) - 450, max(bx) + 450, min(bz) - 450, max(bz) + 450
inside = lambda x, z: MINX + 35 < x < MAXX - 35 and MINZ + 35 < z < MAXZ - 35

# ---------- obstacles for the property line ----------
roads = M['roads']
RG = Grid()  # road segments: (x1, z1, x2, z2, road index, clearance from the centreline)
for ri, r in enumerate(roads):
    p = r['p']; minor = r['t'] in ('service', 'track')
    clr = r['w'] / 2 + (1.0 if minor else 1.9)  # side roads: keep their verge free; driveways/tracks: just the lane + 1 m
    for i in range(0, len(p) - 3, 2):
        RG.add((p[i], p[i + 1], p[i + 2], p[i + 3], ri, clr), p[i], p[i + 1], p[i + 2], p[i + 3], clr + 0.5)
PG = Grid()  # footpaths / pavements: a pavement along the street pushes the property line back behind it
for q in M['paths']:
    for i in range(0, len(q) - 3, 2):
        RG.add((q[i], q[i + 1], q[i + 2], q[i + 3], -1, 1.5), q[i], q[i + 1], q[i + 2], q[i + 3], 2)
        PG.add((q[i], q[i + 1], q[i + 2], q[i + 3]), q[i], q[i + 1], q[i + 2], q[i + 3], 4)
def behind_pavement(x, z, tx, tz, ix, iz):  # how far to move the point inwards (ix, iz) to clear a parallel pavement
    sh = 0.0
    for x1, z1, x2, z2 in PG.get(x, z):
        dx, dz = x2 - x1, z2 - z1; l = math.hypot(dx, dz)
        if l < 0.5 or abs(dx * tx + dz * tz) / l < 0.85: continue
        t = max(0, min(1, ((x - x1) * dx + (z - z1) * dz) / (l * l))); px, pz = x1 + dx * t - x, z1 + dz * t - z
        if math.hypot(px, pz) > 3.5: continue
        sh = max(sh, px * ix + pz * iz + 1.7)
    return sh if sh <= 3.5 else 0.0
for q in M['rail']:
    for i in range(0, len(q) - 3, 2): RG.add((q[i], q[i + 1], q[i + 2], q[i + 3], -2, 4.5), q[i], q[i + 1], q[i + 2], q[i + 3], 5)
for w in M['water']:
    q = w['p']
    for i in range(0, len(q) - 3, 2): RG.add((q[i], q[i + 1], q[i + 2], q[i + 3], -3, w['w'] / 2 + 1), q[i], q[i + 1], q[i + 2], q[i + 3], w['w'] / 2 + 1.5)
# Łąkowa 27's own fence (world.js: along the road at w/2 + 1.3, -13..+13 m around the house's nearest road point)
def own27_fence():
    best = None
    for r in roads:
        if r.get('n') != 'Łąkowa': continue
        q = r['p']
        for i in range(0, len(q) - 3, 2):
            x1, z1, x2, z2 = q[i:i + 4]; dx, dz = x2 - x1, z2 - z1; l = math.hypot(dx, dz) or 1
            t = max(0, min(1, ((OWN27[0] - x1) * dx + (OWN27[1] - z1) * dz) / (l * l))); cx, cz = x1 + dx * t, z1 + dz * t
            d = math.hypot(OWN27[0] - cx, OWN27[1] - cz)
            if best is None or d < best[0]: best = (d, cx, cz, dx / l, dz / l, r['w'])
    _, cx, cz, tx, tz, w = best
    side = 1 if (OWN27[0] - cx) * -tz + (OWN27[1] - cz) * tx > 0 else -1; off = w / 2 + 1.3
    ox, oz = cx - tz * off * side, cz + tx * off * side
    return (ox - tx * 13.5, oz - tz * 13.5, ox + tx * 13.5, oz + tz * 13.5)
F27 = own27_fence()
RG.add((*F27, -4, 1.6), *F27, 2)

BLD = []
BG = Grid()
for b in M['buildings']:
    p = open_ring(b['p']); n = len(p) // 2
    if n < 3: continue
    cx, cz = sum(p[0::2]) / n, sum(p[1::2]) / n
    a = abs(sum(p[i * 2] * p[(i + 1) % n * 2 + 1] - p[(i + 1) % n * 2] * p[i * 2 + 1] for i in range(n))) / 2
    o = {'p': p, 'k': b['k'], 'c': (cx, cz), 'a': a}
    BLD.append(o); BG.add(o, min(p[0::2]), min(p[1::2]), max(p[0::2]), max(p[1::2]), 1.5)
def near_bld(x, z, clr):
    for b in BG.get(x, z):
        p = b['p']
        if in_poly(x, z, p): return True
        n = len(p) // 2
        for i in range(n):
            j = (i + 1) % n
            if segdist(x, z, p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1]) < clr: return True
    return False

TG = Grid(10)
for i in range(0, len(M['trees']), 2): x, z = M['trees'][i], M['trees'][i + 1]; TG.add((x, z), x, z, x, z, 1)

# ---------- OSM barriers (real fences / hedges / walls) and gate nodes ----------
osm_bar, osm_gates = [], []
for e in RAW:
    t = e.get('tags', {})
    if e['type'] == 'way' and t.get('barrier') in ('fence', 'hedge', 'wall', 'retaining_wall') and e.get('geometry'):
        if t.get('landuse') or t.get('leisure'): continue  # cemetery / sports-ground outlines: other features own those sites
        st = 6 if t['barrier'] == 'hedge' else 7 if 'wall' in t['barrier'] else 0 if t.get('fence_type') == 'concrete' else 1 if t.get('fence_type') == 'railing' else 5
        osm_bar.append((st, [v for q in e['geometry'] for v in xz(q['lat'], q['lon'])]))
    elif e['type'] == 'node' and t.get('barrier') in ('gate', 'wicket_gate'):
        osm_gates.append(xz(e['lat'], e['lon']))
for _, p in osm_bar:
    for i in range(0, len(p) - 3, 2): RG.add((p[i], p[i + 1], p[i + 2], p[i + 3], -5, 2.0), p[i], p[i + 1], p[i + 2], p[i + 3], 2.5)

# ---------- addresses ----------
addr = []
for e in BASE + RAW:
    t = e.get('tags', {})
    if 'addr:housenumber' not in t: continue
    st = t.get('addr:street') or t.get('addr:place', '')
    if e.get('geometry'): g = e['geometry']; x, z = xz(sum(q['lat'] for q in g) / len(g), sum(q['lon'] for q in g) / len(g))
    elif 'lat' in e: x, z = xz(e['lat'], e['lon'])
    else: continue
    addr.append((x, z, st, t['addr:housenumber'].strip()))
AG = Grid(25)
for a in addr: AG.add(a, a[0], a[1], a[0], a[1], 25)
def house_number(x, z, street):
    best, bd = None, 1e9
    for a in AG.get(x, z):
        d = math.hypot(a[0] - x, a[1] - z) + (0 if a[2] == street else 8)
        if d < bd: bd, best = d, a
    return best[3] if best and bd < 22 and len(best[3]) <= 6 else None

# ---------- road polylines as arrays ----------
SEG = []  # all road segments for the nearest-road search
for ri, r in enumerate(roads):
    p = r['p']
    for i in range(0, len(p) - 3, 2): SEG.append((p[i], p[i + 1], p[i + 2], p[i + 3], ri))
SEG = np.array(SEG); SA, SB, SR = SEG[:, 0:2], SEG[:, 2:4], SEG[:, 4].astype(int)
SD = SB - SA; SL2 = np.maximum((SD ** 2).sum(1), 1e-9)
def dist_to_segs(pts):  # (n, 2) -> (n, S)
    t = np.clip(((pts[:, None, :] - SA[None]) * SD[None]).sum(2) / SL2[None], 0, 1)
    return np.hypot(*(pts[:, None, :] - SA[None] - SD[None] * t[..., None]).transpose(2, 0, 1))

def project(ri, x, z):  # -> (s along road, signed lateral offset (+ = left of travel), segment index)
    p = roads[ri]['p']; best = None; s0 = 0.0
    for i in range(0, len(p) - 3, 2):
        x1, z1, x2, z2 = p[i:i + 4]; dx, dz = x2 - x1, z2 - z1; l = math.hypot(dx, dz)
        if l < 1e-6: continue
        t = max(0, min(1, ((x - x1) * dx + (z - z1) * dz) / (l * l))); d = math.hypot(x - x1 - dx * t, z - z1 - dz * t)
        if best is None or d < best[0]: best = (d, s0 + t * l, ((x - x1) * -dz + (z - z1) * dx) / l)
        s0 += l
    return best[1], best[2]

def road_len(ri):
    p = roads[ri]['p']; return sum(math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) for i in range(0, len(p) - 3, 2))

# ---------- assign houses (and commercial/public buildings, which block the frontage) to their road side ----------
groups = {}   # (ri, side) -> {'h': [...], 'block': [(a, b)]}
for b in BLD:
    if b['k'] == 's': continue
    cx, cz = b['c']
    if not inside(cx, cz) or math.hypot(cx - OWN27[0], cz - OWN27[1]) < 15: continue
    pts = np.array(list(zip(b['p'][0::2], b['p'][1::2])) + [b['c']])
    near = dist_to_segs(pts).min(0)
    best = {}
    for d, ri in zip(near, SR):
        if d < best.get(ri, 1e9): best[ri] = d
    cand = sorted((d, ri) for ri, d in best.items() if roads[ri]['t'] in FRONT and d <= 30)
    main = [c for c in cand if roads[c[1]]['t'] != 'service']
    pick = main[0] if main else cand[0] if cand and cand[0][0] <= 25 else None
    if not pick: continue
    d, ri = pick
    ss = []; side = 0
    for i in range(0, len(b['p']), 2):
        s, lat = project(ri, b['p'][i], b['p'][i + 1]); ss.append(s)
    side = 1 if project(ri, cx, cz)[1] > 0 else -1
    a, e = min(ss), max(ss)
    if e - a < 1.0: continue  # beyond the road's end
    g = groups.setdefault((ri, side), {'h': [], 'block': []})
    if b['k'] == 'a': g['block'].append((a - 2, e + 2))
    else: g['h'].append({'a': a, 'b': e, 'd': d, 'c': b['c'], 'area': b['a']})

# ---------- plots: frontage intervals along each road side ----------
def plots_for(key, g):
    L = road_len(key[0]); plots = []
    for h in sorted(g['h'], key=lambda h: h['d']):
        for pl in plots:
            ov = min(pl['b'], h['b']) - max(pl['a'], h['a'])
            if ov > 0.4 * min(pl['b'] - pl['a'], h['b'] - h['a']):  # outbuilding behind / beside the same house
                pl['a'], pl['b'] = min(pl['a'], h['a']), max(pl['b'], h['b'])
                if h['area'] > pl['anchor']['area'] and h['d'] < pl['anchor']['d'] + 12: pl['anchor'] = h
                break
        else: plots.append({'a': h['a'], 'b': h['b'], 'anchor': h})
    plots.sort(key=lambda p: p['a'])
    for p in plots:
        m = 5 + 4 * h01(*p['anchor']['c'], 1)
        p['ea'], p['eb'] = max(0, p['a'] - m), min(L, p['b'] + m)
    for p, q in zip(plots, plots[1:]):
        if p['eb'] > q['ea'] or q['ea'] - p['eb'] < 14:  # overlapping or a gap narrower than a plot: split in the middle, fences meet
            mid = (p['b'] + q['a']) / 2 if p['b'] < q['a'] else (q['a'] + p['b']) / 2
            p['eb'] = q['ea'] = mid
    return [p for p in plots if p['eb'] - p['ea'] > 3]

# ---------- offset polyline (mitred) ----------
def offset_line(ri, side):
    r = roads[ri]; p = r['p']; n = len(p) // 2; off = r['w'] / 2 + VERGE; out = []
    for i in range(n):
        x, z = p[i * 2], p[i * 2 + 1]
        ax, az = (x - p[i * 2 - 2], z - p[i * 2 - 1]) if i > 0 else (p[2] - x, p[3] - z)
        bx_, bz_ = (p[i * 2 + 2] - x, p[i * 2 + 3] - z) if i < n - 1 else (ax, az)
        la, lb = math.hypot(ax, az) or 1, math.hypot(bx_, bz_) or 1
        nx, nz = -(az / la + bz_ / lb), ax / la + bx_ / lb; nl = math.hypot(nx, nz) or 1; nx, nz = nx / nl, nz / nl
        cos = max(0.5, (nx * -az + nz * ax) / la)
        # left normal of travel (-dz, dx) = lateral sign +1
        out.append((x + nx * off / cos * side, z + nz * off / cos * side))
    return out

def sample_line(pts):  # -> [(x, z, tx, tz)] every STEP metres
    res = []; carry = 0.0
    for (x1, z1), (x2, z2) in zip(pts, pts[1:]):
        dx, dz = x2 - x1, z2 - z1; l = math.hypot(dx, dz)
        if l < 1e-6: continue
        u = carry
        while u <= l: res.append((x1 + dx * u / l, z1 + dz * u / l, dx / l, dz / l)); u += STEP
        carry = u - l
    return res

def valid(x, z, ri):
    if not inside(x, z): return False
    own = roads[ri]['w'] / 2 + VERGE - 0.3
    for x1, z1, x2, z2, rj, clr in RG.get(x, z):
        lim = own if rj == ri else clr
        if segdist(x, z, x1, z1, x2, z2) < lim: return False
    if near_bld(x, z, 0.6): return False
    for tx, tz in TG.get(x, z):
        if math.hypot(tx - x, tz - z) < 0.55: return False
    return True

def pick_style(c, ri, rural):
    u = h01(*c, 2)
    if rural: return 5 if u < 0.45 else 0 if u < 0.7 else 1 if u < 0.85 else 3
    return 0 if u < 0.24 else 1 if u < 0.37 else 2 if u < 0.52 else 3 if u < 0.68 else 4 if u < 0.83 else 5

pieces, thujas, mailboxes, plates = [], [], [], []
def emit(style, kind, pts):
    if len(pts) < 2: return
    pieces.append((style, kind, simplify(pts)))

def simplify(pts, tol=0.12):  # Douglas-Peucker
    if len(pts) < 3: return pts
    x1, z1 = pts[0]; x2, z2 = pts[-1]; dm, im = 0, 0
    for i in range(1, len(pts) - 1):
        d = segdist(pts[i][0], pts[i][1], x1, z1, x2, z2)
        if d > dm: dm, im = d, i
    if dm <= tol: return [pts[0], pts[-1]]
    return simplify(pts[:im + 1], tol)[:-1] + simplify(pts[im:], tol)

stats = {'plots': 0, 'gates': 0}
for key, g in groups.items():
    ri, side = key; r = roads[ri]
    plots = plots_for(key, g)
    if not plots: continue
    smp = sample_line(offset_line(ri, side))
    # road coordinate of each sample, the plot it falls in, validity
    S = []
    for x, z, tx, tz in smp:
        sh = behind_pavement(x, z, tx, tz, -tz * side, tx * side)
        x, z = x - tz * side * sh, z + tx * side * sh
        s, lat = project(ri, x, z)
        pl = None
        if lat * side > 0 and not any(a <= s <= b for a, b in g['block']):
            for p in plots:
                if p['ea'] <= s <= p['eb']: pl = p; break
        S.append((x, z, tx, tz, s, pl if pl and valid(x, z, ri) else None))
    # runs of consecutive valid samples inside one plot
    for p in plots:
        idx = [i for i, smpl in enumerate(S) if smpl[5] is p]
        if not idx: continue
        runs, cur = [], [idx[0]]
        for i in idx[1:]:
            if i == cur[-1] + 1: cur.append(i)
            else: runs.append(cur); cur = [i]
        runs.append(cur)
        # glue to the previous plot's run so neighbouring fences meet without a gap
        runs = [([ru[0] - 1] if ru[0] > 0 and S[ru[0] - 1][5] is not None else []) + ru for ru in runs]
        runs = [ru for ru in runs if len(ru) >= 5]  # >= 2 m
        if not runs: continue
        stats['plots'] += 1
        an = p['anchor']; c = an['c']
        rural = r['t'] in ('unclassified', 'service') or an['d'] > 20 or r.get('s') == 'gravel' and h01(*c, 3) < 0.5
        style = pick_style(c, ri, rural)
        # gate (4 m) + wicket (1 m) next to it, at one end of the house front; real OSM gate if one is near
        want = None
        for gx, gz in osm_gates:
            gs, gl = project(ri, gx, gz)
            if p['ea'] <= gs <= p['eb'] and abs(abs(gl) - (r['w'] / 2 + VERGE)) < 5 and gl * side > 0: want = gs; break
        dirn = 1 if h01(*c, 4) < 0.5 else -1
        if want is None: want = (an['b'] - 2.5) if dirn > 0 else (an['a'] + 2.5)
        hc = (an['a'] + an['b']) / 2
        gate = None
        for k in sorted(range(-16, 17), key=abs):
            for ru in runs:
                # gate spans samples j..j+8, wicket j+8..j+10 (towards the house centre) or j-2..j (other way)
                for n, i in enumerate(ru):
                    if abs(S[i][4] - (want + k * STEP)) > STEP / 2: continue
                    wk = 1 if S[i][4] < hc else -1
                    j0 = n - 4
                    span = (j0, j0 + 10) if wk > 0 else (j0 - 2, j0 + 8)
                    if span[0] >= 1 and span[1] <= len(ru) - 2: gate = (ru, j0, wk)
                    break
                if gate: break
            if gate: break
        for ru in runs:
            if gate and gate[0] is ru:
                _, j0, wk = gate
                P = [S[i][:2] for i in ru]
                if wk > 0:
                    emit(style, 0, P[:j0 + 1]); emit(style, 1, P[j0:j0 + 9]); emit(style, 2, P[j0 + 8:j0 + 11]); emit(style, 0, P[j0 + 10:])
                    wa, wb = j0 + 8, j0 + 10
                else:
                    emit(style, 0, P[:j0 - 1]); emit(style, 2, P[j0 - 2:j0 + 1]); emit(style, 1, P[j0:j0 + 9]); emit(style, 0, P[j0 + 8:])
                    wa, wb = j0, j0 - 2
                stats['gates'] += 1
                # mailbox + number plate on the fence just past the wicket, facing the street
                ex, ez = P[wb]; ox, oz = P[min(len(P) - 1, max(0, wb + (2 if wb > wa else -2)))]
                dx, dz = ox - ex, oz - ez; l = math.hypot(dx, dz) or 1; dx, dz = dx / l, dz / l  # along the fence, away from the wicket
                tx, tz = S[ru[wb]][2], S[ru[wb]][3]; rnx, rnz = tz * side, -tx * side
                yaw = math.atan2(rnx, rnz)
                if h01(*c, 5) < 0.75: mailboxes.append((ex + dx * 0.45 + rnx * 0.12, ez + dz * 0.45 + rnz * 0.12, yaw, style))
                nr = house_number(*c, r.get('n', ''))
                if nr: plates.append((ex + dx * 1.05 + rnx * 0.07, ez + dz * 1.05 + rnz * 0.07, yaw, style, nr))
            else: emit(style, 0, [S[i][:2] for i in ru])
        # thujas just inside the fence on some plots
        if style != 4 and h01(*c, 6) < (0.45 if style in (1, 2, 5) else 0.25):
            gate_pts = [] if not gate else [S[gate[0][k]][:2] for k in range(max(0, gate[1] - 3), min(len(gate[0]), gate[1] + 12))]
            for ru in runs:
                for i in ru[1:-1:2] if h01(*c, 7) < 0.5 else ru[1:-1:3]:
                    x, z, tx, tz = S[i][:4]; ix, iz = -tz * side, tx * side  # inward = away from the road
                    px, pz = x + ix * 0.6, z + iz * 0.6
                    if any(math.hypot(px - gx, pz - gz) < 1.6 for gx, gz in gate_pts): continue
                    if near_bld(px, pz, 0.8) or not valid(px, pz, ri): continue
                    thujas.append((px, pz, 1.7 + 1.1 * h01(px, pz, 8)))

# ---------- OSM barriers, clipped off roads and buildings ----------
for st, p in osm_bar:
    pts = sample_line(list(zip(p[0::2], p[1::2])))
    cur = []
    for x, z, tx, tz in pts + [(p[-2], p[-1], 0, 0)]:
        # OSM barriers are drawn a bit loosely: one running along a road on its verge goes back to the property line,
        # one crossing a road (or the verge at an angle) is cut there
        for s in RG.get(x, z):
            if s[4] < 0: continue
            x1, z1, x2, z2 = s[:4]; dx, dz = x2 - x1, z2 - z1; l = math.hypot(dx, dz)
            if l < 1e-6: continue
            pl = roads[s[4]]['w'] / 2 + VERGE; d = segdist(x, z, x1, z1, x2, z2)
            if d >= pl - 0.2: continue
            lat = ((x - x1) * -dz + (z - z1) * dx) / l
            if abs(tx * dx + tz * dz) / l < 0.85 or d < roads[s[4]]['w'] / 2 or abs(lat) < d - 0.5: x = 1e9; break  # crossing / on the road / past the road's end
            k = (pl - abs(lat)) * (1 if lat > 0 else -1); x, z = x - dz / l * k, z + dx / l * k
        ok = inside(x, z) and not near_bld(x, z, 0.3) and all(segdist(x, z, *s[:4]) >= (roads[s[4]]['w'] / 2 + 1.6) for s in RG.get(x, z) if s[4] >= 0)
        if ok: cur.append((x, z))
        else:
            if len(cur) >= 3: pieces.append((st, 0, simplify(cur)))
            cur = []
    if len(cur) >= 3: pieces.append((st, 0, simplify(cur)))

R1 = lambda v: round(v, 2)
out = {
    'f': [[st, k] + [R1(v) for q in pts for v in q] for st, k, pts in pieces],
    't': [R1(v) if i % 3 < 2 else round(v, 1) for i, v in enumerate(v for t in thujas for v in t)],
    'mb': [v for m in mailboxes for v in (R1(m[0]), R1(m[1]), round(m[2], 3), m[3])],
    'pl': [v for m in plates for v in (R1(m[0]), R1(m[1]), round(m[2], 3), m[3], m[4])],
}
json.dump(out, open(os.path.join(ROOT, 'data', 'feat_fences.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)

# self-check: nothing on a road surface, inside a house or on Łąkowa 27's fence
for st, k, pts in pieces:
    for x, z in pts:
        assert not any(in_poly(x, z, b['p']) for b in BG.get(x, z)), (x, z)
        if st < 6: assert segdist(x, z, *F27) > 1.2, (x, z)
        for s in RG.get(x, z):
            if s[4] >= 0: assert segdist(x, z, *s[:4]) > roads[s[4]]['w'] / 2 + 0.95, (x, z, roads[s[4]].get('n'))
total = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for _, _, pts in pieces for a, b in zip(pts, pts[1:]))
print('plots', stats['plots'], 'gates', stats['gates'], 'pieces', len(pieces), 'fence km', round(total / 1000, 2),
      'thujas', len(thujas), 'mailboxes', len(mailboxes), 'plates', len(plates), 'osm barriers', len(osm_bar),
      'styles', {s: sum(1 for p in pieces if p[0] == s) for s in range(8)})
