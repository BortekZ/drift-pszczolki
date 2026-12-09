// Road graph for AI drivers (traffic, police...). OSM ways share their junction nodes, so equal points
// (after the 0.1 m rounding in tools/osm2map.py) are the same graph node.
export function buildRoadNet(roads, skip = ['track', 'raceway']) {
  const nodes = [], idx = new Map();
  const node = (x, z) => {
    const k = Math.round(x * 10) + ',' + Math.round(z * 10);
    let i = idx.get(k);
    if (i === undefined) { i = nodes.length; idx.set(k, i); nodes.push({ x, z, e: [] }); }
    return i;
  };
  for (const r of roads) {
    if (skip.includes(r.t)) continue;
    const p = r.p; let a = node(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) {
      const b = node(p[i], p[i + 1]);
      if (a !== b) { const l = Math.hypot(nodes[b].x - nodes[a].x, nodes[b].z - nodes[a].z); nodes[a].e.push({ to: b, l, road: r }); nodes[b].e.push({ to: a, l, road: r }); }
      a = b;
    }
  }
  const nearest = (x, z) => {
    let best = -1, bd = Infinity;
    for (let i = 0; i < nodes.length; i++) { const n = nodes[i], d = (n.x - x) ** 2 + (n.z - z) ** 2; if (n.e.length && d < bd) { bd = d; best = i; } }
    return best;
  };
  // A* -> array of node indices from `from` to `to`, or null if not connected
  const path = (from, to) => {
    const g = new Map([[from, 0]]), prev = new Map(), done = new Set(), T = nodes[to];
    const h = i => Math.hypot(nodes[i].x - T.x, nodes[i].z - T.z);
    const heap = [[h(from), from]];
    const push = it => { heap.push(it); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } }
      return top;
    };
    while (heap.length) {
      const [, a] = pop();
      if (a === to) { const out = [to]; let c = to; while (c !== from) { c = prev.get(c); out.push(c); } return out.reverse(); }
      if (done.has(a)) continue; done.add(a);
      for (const e of nodes[a].e) {
        const ng = g.get(a) + e.l;
        if (ng < (g.get(e.to) ?? Infinity)) { g.set(e.to, ng); prev.set(e.to, a); push([ng + h(e.to), e.to]); }
      }
    }
    return null;
  };
  return { nodes, nearest, path };
}
