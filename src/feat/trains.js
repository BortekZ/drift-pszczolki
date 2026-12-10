// Kolej: linia nr 9 Gdańsk – Tczew przez Pszczółki. Podkłady + sieć trakcyjna wzdłuż obu torów głównych, pociągi
// (EN57 „kibel”, Polregio w barwach czerwono-biało-czarnych, towarowy ET22 + 20 wagonów) z postojem na peronach,
// przejazdy kolejowe z półrogatkami, sygnalizacją i dzwonkiem, dźwięki (syrena, stukot kół), zderzenie z pociągiem.
// Every train car / wagon type is ONE InstancedMesh (body + glass groups), so a whole freight train costs ~4 draw calls.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const RAIL_Y = 0.22;           // rail top above the ground (world.js rail boxes)
const WIRE_Y = 5.6;            // contact wire height
const JOINT = 25;              // rail length for the clatter rhythm
const STATIONS = [[362.2, -113.4], [373.8, -126.8], [-812, -1168]]; // platform centres (peron 1, peron 2 Pszczółki, Skowarcz)
const LINE9 = [[372.5, -112.9], [375.9, -116.8]]; // a point on each line-9 main track at Pszczółki station (seeds)

export async function init(ctx) {
  const { THREE, scene, world, camera } = ctx, map = world.map;
  const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
  const _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
  const ROT_PI = new THREE.Matrix4().makeRotationY(Math.PI), TAIL_M = new THREE.Matrix4(), ZAX = new THREE.Vector3(0, 0, 1);
  const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[(Math.random() * a.length) | 0];

  // ================= main line: chain map.rail pieces from the station outwards, straightest continuation wins =================
  const R = map.rail;
  const rev = p => { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); return q; };
  function project(p, x, z) { // -> [distance, arc position]
    let bd = 1e9, bs = 0, acc = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], dx = p[i + 2] - ax, dz = p[i + 3] - az, l2 = dx * dx + dz * dz, l = Math.sqrt(l2);
      let t = l2 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(ax + dx * t - x, az + dz * t - z); if (d < bd) { bd = d; bs = acc + t * l; }
      acc += l;
    }
    return [bd, bs];
  }
  function chainFrom(x, z) {
    let seed = null, bd = 12;
    for (const r of R) { const d = project(r, x, z)[0]; if (d < bd) { bd = d; seed = r; } }
    if (!seed) return null;
    const used = new Set([seed]); let pts = seed.slice();
    for (let pass = 0; pass < 2; pass++) {
      for (let guard = 0; guard < 60; guard++) {
        const n = pts.length, ex = pts[n - 2], ez = pts[n - 1], dl = Math.hypot(ex - pts[n - 4], ez - pts[n - 3]) || 1;
        const dx = (ex - pts[n - 4]) / dl, dz = (ez - pts[n - 3]) / dl;
        let best = null, ba = 0.3; // < 17°: crossovers and branches leave at a sharper angle than the main line continues
        for (const r of R) {
          if (used.has(r) || r.length < 4) continue;
          const q = Math.hypot(r[0] - ex, r[1] - ez) < 1.5 ? r : Math.hypot(r[r.length - 2] - ex, r[r.length - 1] - ez) < 1.5 ? rev(r) : null;
          if (!q) continue;
          const ql = Math.hypot(q[2] - q[0], q[3] - q[1]) || 1, ang = Math.acos(Math.max(-1, Math.min(1, (dx * (q[2] - q[0]) + dz * (q[3] - q[1])) / ql)));
          if (ang < ba) { ba = ang; best = [r, q]; }
        }
        if (!best) break;
        used.add(best[0]); for (let i = 2; i < best[1].length; i++) pts.push(best[1][i]);
      }
      pts = rev(pts);
    }
    // longest run inside the playable map
    const b = world.bounds, M = 40, ins = (x, z) => x > b.minX + M && x < b.maxX - M && z > b.minZ + M && z < b.maxZ - M;
    let runs = [], cur = [];
    for (let i = 0; i < pts.length; i += 2) {
      if (i && Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]) < 0.05) continue;
      if (ins(pts[i], pts[i + 1])) cur.push(pts[i], pts[i + 1]); else { if (cur.length >= 4) runs.push(cur); cur = []; }
    }
    if (cur.length >= 4) runs.push(cur);
    return runs.map(mkTrack).sort((a, c) => c.L - a.L)[0] || null;
  }
  function mkTrack(p) {
    const n = p.length / 2, S = new Float64Array(n);
    for (let i = 1; i < n; i++) S[i] = S[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
    return { p, S, n, L: S[n - 1], dir: 1, stops: [], horns: [] };
  }
  function at(T, s, o) { // point + unit tangent at arc position s
    const S = T.S, p = T.p; s = s < 0 ? 0 : s > T.L ? T.L : s;
    let lo = 0, hi = T.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
    const l = S[hi] - S[lo] || 1, t = (s - S[lo]) / l, i = lo * 2;
    o.tx = (p[i + 2] - p[i]) / l; o.tz = (p[i + 3] - p[i + 1]) / l; o.x = p[i] + (p[i + 2] - p[i]) * t; o.z = p[i + 1] + (p[i + 3] - p[i + 1]) * t;
    return o;
  }
  const tracks = LINE9.map(([x, z]) => chainFrom(x, z)).filter(Boolean);
  if (tracks.length === 2 && tracks[0].p === tracks[1].p) tracks.pop();
  if (!tracks.length) { console.warn('[trains] main line not found'); return {}; }
  const P1 = { x: 0, z: 0, tx: 0, tz: 0 }, P2 = { x: 0, z: 0, tx: 0, tz: 0 };
  // right-hand running: on each track trains go the way that keeps the other track on their left
  tracks.forEach((T, k) => {
    const O = tracks[1 - k]; if (!O) return;
    at(T, T.L / 2, P1); const [, so] = project(O.p, P1.x, P1.z); at(O, so, P2);
    T.dir = (P2.x - P1.x) * -P1.tz + (P2.z - P1.z) * P1.tx > 0 ? -1 : 1;
  });
  for (const T of tracks) for (const [x, z] of STATIONS) { const [d, s] = project(T.p, x, z); if (d < 7.5) { T.stops.push(s); T.horns.push(s); } }
  const trackDist = (x, z) => Math.min(...tracks.map(T => project(T.p, x, z)[0]));

  // ================= geometry builder: boxes / cylinders with vertex colours, merged; glass goes to a second group =================
  function paint(g, col) {
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv');
    const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
  }
  function Builder() {
    const body = [], glass = [];
    return {
      box(w, h, l, x, y, z, col, rx = 0, isGlass = false) { const g = new THREE.BoxGeometry(w, h, l); if (rx) g.rotateX(rx); g.translate(x, y, z); (isGlass ? glass : body).push(paint(g, col)); },
      glass(w, h, l, x, y, z, rx = 0) { this.box(w, h, l, x, y, z, '#ffffff', rx, true); },
      cyl(r, len, x, y, z, col, axis = 'y', seg = 10, r2 = r) {
        const g = new THREE.CylinderGeometry(r2, r, len, seg);
        if (axis === 'x') g.rotateZ(Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2);
        g.translate(x, y, z); body.push(paint(g, col));
      },
      beam(x1, y1, z1, x2, y2, z2, t, col) {
        _v.set(x2 - x1, y2 - y1, z2 - z1); const L = _v.length(), g = new THREE.BoxGeometry(t, t, L);
        g.applyQuaternion(_q.setFromUnitVectors(ZAX, _v.normalize())); g.translate((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2); body.push(paint(g, col));
      },
      add(g, col) { body.push(paint(g, col)); },
      build() { const b = mergeGeometries(body); return glass.length ? mergeGeometries([b, mergeGeometries(glass)], true) : b; },
    };
  }
  const DARK = '#2a2b2d', METAL = '#6f7174', WHEEL = '#3b3835';
  function bogie(K, z, n = 2, sp = 2.5, wr = 0.46) {
    K.box(2.2, 0.36, sp * (n - 1) + 1.3, 0, 0.66, z, DARK);
    for (let i = 0; i < n; i++) {
      const az = z + (i - (n - 1) / 2) * sp;
      for (const sx of [-0.72, 0.72]) K.cyl(wr, 0.13, sx, wr, az, WHEEL, 'x', 14);
      for (const sx of [-1.05, 1.05]) K.box(0.18, 0.3, 0.5, sx, 0.62, az, '#4a4b4d'); // axle boxes
    }
  }
  function buffers(K, z, sgn, beam = DARK, y = 1.05) {
    K.box(2.7, 0.32, 0.2, 0, y, z, beam);
    for (const sx of [-0.88, 0.88]) { K.cyl(0.09, 0.4, sx, y, z + sgn * 0.3, DARK, 'z', 8); K.cyl(0.2, 0.06, sx, y, z + sgn * 0.5, METAL, 'z', 12); }
    K.box(0.25, 0.22, 0.5, 0, y - 0.05, z + sgn * 0.3, DARK); // coupler
  }
  function panto(K, z, yb) { // single-arm pantograph reaching the contact wire
    const H = WIRE_Y - RAIL_Y - 0.03, y0 = yb + 0.4, kz = z + 0.75, ky = y0 + (H - y0) * 0.45;
    for (const sx of [-0.45, 0.45]) for (const sz of [-0.5, 0.5]) K.cyl(0.07, 0.3, sx, yb + 0.15, z + sz, '#c8c0aa', 'y', 8);
    K.box(1.2, 0.08, 1.4, 0, yb + 0.33, z, DARK);
    for (const sx of [-0.25, 0.25]) K.beam(sx, y0, z - 0.8, 0, ky, kz, 0.06, METAL);
    K.beam(0, ky, kz, 0, H - 0.08, z - 0.45, 0.05, METAL);
    K.box(1.9, 0.05, 0.28, 0, H, z - 0.45, '#5a5650');
    for (const sx of [-1.02, 1.02]) K.beam(sx * 0.93, H, z - 0.45, sx, H - 0.2, z - 0.45, 0.04, '#5a5650');
  }

  // ---- EN57 (classic yellow-blue) ----
  function en57(cab, pant) {
    const K = Builder(), L = 20.7, h = L / 2, NAVY = '#1f3a7a', CREAM = '#e6c24a', ROOF = '#8b8d8e', DOOR = '#d2ac3c';
    bogie(K, 7.4); bogie(K, -7.4);
    K.box(2.6, 0.35, L - 1.2, 0, 1.0, 0, DARK);
    for (const z of [-3.6, 0.3, 3.9]) K.box(2.1, 0.45, 2.3, 0, 0.82, z, '#3a3c3e');
    K.box(2.88, 1.0, L - 0.5, 0, 1.6, 0, NAVY);
    K.box(2.88, 1.3, L - 0.5, 0, 2.75, 0, CREAM);
    K.box(2.62, 0.34, L - 0.6, 0, 3.57, 0, ROOF); K.box(2.0, 0.12, L - 1.2, 0, 3.8, 0, ROOF);
    const doors = [h - 3.6, -(h - 3.6)];
    for (const z of doors) { K.box(2.92, 2.25, 1.3, 0, 2.15, z, DOOR); K.glass(2.94, 0.8, 0.42, 0, 2.8, z - 0.3); K.glass(2.94, 0.8, 0.42, 0, 2.8, z + 0.3); }
    for (let z = -(h - 1.4); z < h - 1.3; z += 1.6) {
      if (doors.some(d => Math.abs(z - d) < 1.35) || (cab && z > h - 2.4)) continue;
      K.glass(2.92, 0.78, 1.2, 0, 2.82, z);
    }
    if (cab) {
      const f = h - 0.25;
      for (const sx of [-0.6, 0.6]) K.glass(1.0, 0.8, 0.08, sx, 2.85, f);
      K.glass(2.92, 0.6, 0.6, 0, 2.88, h - 1.3);              // cab side windows
      K.box(2.9, 0.12, 0.05, 0, 2.35, f + 0.01, CREAM);       // front sill
      buffers(K, h - 0.1, 1, '#a8231c');
      for (const sx of [-0.85, 0.85]) K.box(0.36, 0.3, 0.06, sx, 1.45, f + 0.01, DARK); // lamp housings
      K.box(0.36, 0.26, 0.06, 0, 3.3, f + 0.01, DARK);
    } else { K.box(1.3, 2.3, 0.4, 0, 2.25, h - 0.1, '#1c1c1c'); buffers(K, h - 0.1, 1); }
    K.box(1.3, 2.3, 0.4, 0, 2.25, -(h - 0.1), '#1c1c1c'); buffers(K, -(h - 0.1), -1);
    if (pant) panto(K, 3, 3.92);
    const nose = h - 0.2;
    return { geo: K.build(), L, bog: 7.4, ax: [8.65, 6.15, -6.15, -8.65], head: [[-0.85, 1.45, nose], [0.85, 1.45, nose], [0, 3.3, nose]], tail: [[-0.85, 1.45, nose], [0.85, 1.45, nose]] };
  }
  // ---- modern regional EMU in Polregio red-white-black ----
  function elf(cab, pant) {
    const K = Builder(), L = 20, h = L / 2, WH = '#e9ebec', BL = '#1b1c1e', RED = '#c4122f', GR = '#b9bec2';
    bogie(K, 7.0, 2, 2.4, 0.42); bogie(K, -7.0, 2, 2.4, 0.42);
    const z0 = -(h - 0.2), z1 = cab ? h - 1.6 : h - 0.2, bl = z1 - z0, bz = (z0 + z1) / 2;
    K.box(2.84, 0.5, bl, 0, 0.85, bz, BL);
    K.box(2.84, 2.35, bl, 0, 2.27, bz, WH);
    K.box(2.86, 0.22, bl, 0, 1.25, bz, RED);
    K.glass(2.88, 0.95, bl - 1.2, 0, 2.4, bz);
    K.box(2.6, 0.45, bl, 0, 3.66, bz, GR);
    K.box(1.7, 0.36, 3.0, 0, 4.06, bz - 3.5, GR); K.box(1.7, 0.36, 2.4, 0, 4.06, bz + 4, GR);
    for (const z of cab ? [bz - 3.5, bz + 4.6] : [-4.6, 4.6]) { K.box(2.9, 2.3, 1.4, 0, 2.1, z, RED); K.glass(2.92, 1.1, 0.5, 0, 2.35, z - 0.3); K.glass(2.92, 1.1, 0.5, 0, 2.35, z + 0.3); }
    if (cab) { // sloped nose: side profile extruded across the width
      const s = new THREE.Shape([[0, 0.6], [1.6, 0.6], [1.6, 1.95], [0.2, 3.45], [0, 3.45]].map(([a, b]) => new THREE.Vector2(a, b)));
      const g = new THREE.ExtrudeGeometry(s, { depth: 2.84, bevelEnabled: false });
      g.rotateY(-Math.PI / 2); g.translate(1.42, 0, h - 1.6); K.add(g, RED);
      K.glass(2.5, 1.9, 0.06, 0, 2.72, h - 0.86, -0.75);
      K.box(2.86, 0.16, 1.2, 0, 1.25, h - 0.9, BL);
      for (const sx of [-0.85, 0.85]) K.box(0.4, 0.18, 0.05, sx, 1.5, h + 0.005, '#f4f4f4');
    } else K.box(1.4, 2.3, 0.4, 0, 2.2, h - 0.1, BL);
    K.box(1.4, 2.3, 0.4, 0, 2.2, -(h - 0.1), BL);
    if (pant) panto(K, -2.5, 3.88);
    return { geo: K.build(), L, bog: 7.0, ax: [8.2, 5.8, -5.8, -8.2], head: [[-0.85, 1.5, h + 0.02], [0.85, 1.5, h + 0.02], [0, 3.3, h - 1.2]], tail: [[-0.85, 1.5, h + 0.02], [0.85, 1.5, h + 0.02]] };
  }
  // ---- ET22 "byk" freight locomotive ----
  function et22() {
    const K = Builder(), L = 19.2, h = L / 2, RED = '#ad2a22', GB = '#5c6064', WH = '#e8e8e8';
    for (const z of [5.7, -5.7]) bogie(K, z, 3, 2.05, 0.6);
    K.box(2.9, 0.4, L - 0.5, 0, 1.15, 0, DARK);
    K.box(2.98, 0.55, L - 0.6, 0, 1.6, 0, GB);
    K.box(3.0, 0.08, L - 0.6, 0, 1.9, 0, WH);
    K.box(2.98, 1.92, L - 0.6, 0, 2.9, 0, RED);
    K.box(2.7, 0.3, L - 1.4, 0, 4.0, 0, GB);
    K.box(1.4, 0.3, 4.5, 0, 4.25, 0, METAL);
    for (let z = -5.2; z <= 5.2; z += 1.3) K.box(3.0, 0.85, 1.0, 0, 3.05, z, '#3d3e40'); // machine-room grilles
    for (const sg of [1, -1]) {
      const f = sg * (h - 0.3);
      for (const sx of [-0.62, 0.62]) K.glass(1.05, 0.7, 0.08, sx, 2.85, f);
      K.glass(3.0, 0.6, 0.6, 0, 2.95, sg * (h - 1.2));
      buffers(K, sg * (h - 0.1), sg, '#1d1d1d', 1.1);
      K.box(2.9, 0.2, 0.05, 0, 1.35, f + sg * 0.01, '#e6b400');
      panto(K, sg * 4.1, 4.15);
    }
    const nose = h - 0.26;
    return { geo: K.build(), L, bog: 5.7, ax: [7.75, 5.7, 3.65, -3.65, -5.7, -7.75], head: [[-0.85, 1.6, nose], [0.85, 1.6, nose], [0, 3.45, nose]], tail: [[-0.85, 1.6, nose], [0.85, 1.6, nose]] };
  }
  // ---- wagons: white base colour, tinted per instance ----
  const wagonTail = h => [[-0.85, 1.45, h + 0.02], [0.85, 1.45, h + 0.02]];
  function tank() {
    const K = Builder(), L = 12.6, h = L / 2, W = '#f2f2f2';
    bogie(K, 4.3, 2, 1.8, 0.42); bogie(K, -4.3, 2, 1.8, 0.42);
    K.box(2.6, 0.3, L - 0.4, 0, 1.05, 0, DARK);
    K.cyl(1.45, 10.4, 0, 2.6, 0, W, 'z', 20);
    for (const sg of [1, -1]) { K.cyl(1.25, 0.3, 0, 2.6, sg * 5.35, W, 'z', 20); K.cyl(0.7, 0.15, 0, 2.6, sg * 5.55, W, 'z', 14); buffers(K, sg * (h - 0.1), sg); }
    K.cyl(0.42, 0.45, 0, 4.15, 0, W, 'y', 12); K.box(1.1, 0.05, 2.2, 0, 4.05, 0, '#3a3a3a');
    K.box(2.95, 0.12, 0.3, 0, 1.5, 0, '#e3b21a'); // hazard band
    return { geo: K.build(), L, bog: 4.3, ax: [5.2, 3.4, -3.4, -5.2], tail: wagonTail(h), tint: ['#232323', '#2e2e30', '#8b8f93', '#d9d9d2', '#4a5a6a'] };
  }
  function hopper() {
    const K = Builder(), L = 14.0, h = L / 2, W = '#f0f0f0';
    bogie(K, 4.85, 2, 1.8, 0.42); bogie(K, -4.85, 2, 1.8, 0.42);
    K.box(2.8, 0.3, L - 0.4, 0, 1.15, 0, DARK);
    for (const sx of [-1.4, 1.4]) { K.box(0.1, 2.0, L - 0.6, sx, 2.3, 0, W); K.box(0.18, 0.12, L - 0.5, sx, 3.32, 0, '#c8c8c8'); }
    for (const sg of [1, -1]) { K.box(2.9, 2.0, 0.1, 0, 2.3, sg * (h - 0.35), W); buffers(K, sg * (h - 0.1), sg); }
    for (let z = -h + 1.2; z < h - 0.8; z += 1.55) for (const sx of [-1.48, 1.48]) K.box(0.08, 2.0, 0.12, sx, 2.3, z, '#bdbdbd');
    K.box(2.7, 0.4, L - 0.9, 0, 3.05, 0, '#141414');
    for (const z of [-4, -1, 2.5, 5]) K.box(1.6, 0.35, 2.2, 0, 3.3, z, '#191919', 0.2);
    return { geo: K.build(), L, bog: 4.85, ax: [5.75, 3.95, -3.95, -5.75], tail: wagonTail(h), tint: ['#8a4a2e', '#6b3a28', '#5b5f3a', '#7a4f35', '#5d6266'] };
  }
  function flat() {
    const K = Builder(), L = 19.6, h = L / 2, W = '#f0f0f0';
    bogie(K, 7.2, 2, 1.8, 0.42); bogie(K, -7.2, 2, 1.8, 0.42);
    K.box(2.6, 0.35, L - 0.3, 0, 1.15, 0, '#3a3b3d');
    K.box(2.44, 2.59, 12.19, 0, 2.63, 3.4, W);
    K.box(2.44, 2.59, 6.06, 0, 2.63, -6.0, '#d6d6d6');
    for (const z of [3.4 - 6.1, 3.4 + 6.1, -6 - 3.03, -6 + 3.03]) K.box(2.47, 2.62, 0.06, 0, 2.63, z, '#a9a9a9');
    for (const sg of [1, -1]) buffers(K, sg * (h - 0.1), sg);
    return { geo: K.build(), L, bog: 7.2, ax: [8.1, 6.3, -6.3, -8.1], tail: wagonTail(h), tint: ['#3b7fb5', '#b03a2e', '#2f7d4a', '#9ea3a7', '#d0782c', '#e3e3e0', '#1f4e8c'] };
  }

  // ---- instanced meshes, one per car type ----
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 });
  const wagonMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.15 });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#1a2228', roughness: 0.08, metalness: 0.5, emissive: '#ffdca0', emissiveIntensity: 0 });
  const KINDS = {};
  function addKind(name, spec, cap, mat) {
    const mesh = new THREE.InstancedMesh(spec.geo, spec.geo.groups.length ? [mat, glassMat] : mat, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (spec.tint) { spec.tint = spec.tint.map(c => new THREE.Color(c)); mesh.setColorAt(0, spec.tint[0]); }
    mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh); KINDS[name] = { ...spec, mesh, n: 0, name };
  }
  addKind('en57c', en57(true, false), 4, bodyMat); addKind('en57m', en57(false, true), 2, bodyMat);
  addKind('elfc', elf(true, false), 4, bodyMat); addKind('elfm', elf(false, true), 2, bodyMat);
  addKind('et22', et22(), 2, bodyMat);
  addKind('tank', tank(), 24, wagonMat); addKind('hopper', hopper(), 24, wagonMat); addKind('flat', flat(), 20, wagonMat);

  // lamps (one InstancedMesh for every head/tail lamp: white or red per instance) + additive glow sprites
  const LAMP_CAP = 24, lamps = new THREE.InstancedMesh(new THREE.CircleGeometry(0.13, 14), new THREE.MeshBasicMaterial({ toneMapped: false }), LAMP_CAP);
  lamps.instanceMatrix.setUsage(THREE.DynamicDrawUsage); lamps.frustumCulled = false; lamps.count = 0;
  const WHITE_L = new THREE.Color(1, 0.96, 0.85), RED_L = new THREE.Color(1, 0.06, 0.03), RED_OFF = new THREE.Color(0.16, 0.02, 0.02);
  lamps.setColorAt(0, WHITE_L); scene.add(lamps);
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
  })();
  const GLOW_N = 64, glowPos = new Float32Array(GLOW_N * 3), glowCol = new Float32Array(GLOW_N * 3), glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3).setUsage(THREE.DynamicDrawUsage));
  glowGeo.setAttribute('color', new THREE.BufferAttribute(glowCol, 3).setUsage(THREE.DynamicDrawUsage));
  const glowMat = new THREE.PointsMaterial({ size: 1.2, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const glow = new THREE.Points(glowGeo, glowMat); glow.frustumCulled = false; scene.add(glow);
  let nGlow = 0;
  const addGlow = (v, c, k = 1) => { if (nGlow >= GLOW_N) return; glowPos[nGlow * 3] = v.x; glowPos[nGlow * 3 + 1] = v.y; glowPos[nGlow * 3 + 2] = v.z; glowCol[nGlow * 3] = c.r * k; glowCol[nGlow * 3 + 1] = c.g * k; glowCol[nGlow * 3 + 2] = c.b * k; nGlow++; };

  // ================= track furniture: concrete sleepers (instanced, 180 m chunks, culled) + catenary =================
  const chunks = [];
  {
    const sg = new THREE.BoxGeometry(2.5, 0.12, 0.24); sg.translate(0, 0.12, 0);
    const sm = new THREE.MeshStandardMaterial({ color: '#a29d93', roughness: 0.95 });
    for (const T of tracks) for (let s0 = 0; s0 < T.L; s0 += 180) {
      const list = [];
      for (let s = s0; s < Math.min(T.L, s0 + 180); s += 0.6) { at(T, s, P1); const r = world.roadAt(P1.x, P1.z); if (r && r.d < 0.6) continue; list.push(P1.x, P1.z, Math.atan2(P1.tx, P1.tz)); }
      if (!list.length) continue;
      const im = new THREE.InstancedMesh(sg, sm, list.length / 3);
      for (let i = 0; i < list.length; i += 3) im.setMatrixAt(i / 3, _m.compose(_p.set(list[i], 0, list[i + 1]), _q.setFromAxisAngle(UP, list[i + 2]), ONE));
      im.computeBoundingSphere(); im.receiveShadow = true; scene.add(im);
      chunks.push({ m: im, x: im.boundingSphere.center.x, z: im.boundingSphere.center.z, r: im.boundingSphere.radius });
    }
  }
  // catenary: a mast every 60 m on the outer side of each track (instanced) + contact/messenger wires and droppers (merged)
  {
    const K = Builder(), OFF = 3.1, MC = '#8d9093';
    K.box(0.24, 8.0, 0.24, 0, 4.0, 0, MC); K.box(0.36, 0.3, 0.36, 0, 0.15, 0, '#9a968e');
    K.beam(0, 7.05, 0, OFF + 0.4, 7.05, 0, 0.09, MC); K.beam(0, 6.0, 0, OFF + 0.2, 6.3, 0, 0.07, MC); K.beam(0, 6.6, 0, OFF * 0.6, 7.05, 0, 0.05, MC);
    K.cyl(0.07, 0.5, 0.25, 7.05, 0, '#b7a98f', 'x', 8); K.cyl(0.07, 0.5, 0.25, 6.03, 0, '#b7a98f', 'x', 8);
    K.beam(OFF, 7.0, 0, OFF, WIRE_Y, 0, 0.03, '#3d3a36');
    const mastGeo = K.build(), masts = [];
    const W = Builder(), wc = '#3b3632';
    for (let k = 0; k < tracks.length; k++) {
      const T = tracks[k], O = tracks[1 - k];
      let px = 0, pz = 0, first = true;
      for (let s = 10; s < T.L - 5; s += 12) {
        at(T, s, P1);
        if (!first) { W.beam(px, WIRE_Y, pz, P1.x, WIRE_Y, P1.z, 0.03, wc); W.beam(px, 6.9, pz, P1.x, 6.9, P1.z, 0.03, wc); W.beam(P1.x, 6.9, P1.z, P1.x, WIRE_Y, P1.z, 0.02, wc); }
        px = P1.x; pz = P1.z; first = false;
        if (Math.round(s - 10) % 60) continue;
        let side = 1; // outer side = away from the other track
        if (O) { const [, so] = project(O.p, P1.x, P1.z); at(O, so, P2); side = (P2.x - P1.x) * -P1.tz + (P2.z - P1.z) * P1.tx > 0 ? -1 : 1; }
        const nx = -P1.tz * side, nz = P1.tx * side, mx = P1.x + nx * OFF, mz = P1.z + nz * OFF;
        const r = world.roadAt(mx, mz); if ((r && r.d < 1) || world.inBuilding(mx, mz)) continue;
        masts.push(mx, mz, Math.atan2(nz, -nx)); world.addCircle(mx, mz, 0.2); // local +x points back to the track
      }
    }
    const mi = new THREE.InstancedMesh(mastGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 }), masts.length / 3);
    for (let i = 0; i < masts.length; i += 3) mi.setMatrixAt(i / 3, _m.compose(_p.set(masts[i], 0, masts[i + 1]), _q.setFromAxisAngle(UP, masts[i + 2]), ONE));
    mi.computeBoundingSphere(); mi.castShadow = true; scene.add(mi);
    scene.add(new THREE.Mesh(W.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 })));
  }

  // ================= level crossings: every road that crosses a main track =================
  const crossings = [];
  {
    function inter(ax, az, bx, bz, cx, cz, dx, dz) { // -> [t, u] on both segments or null
      const rx = bx - ax, rz = bz - az, sx = dx - cx, sz = dz - cz, den = rx * sz - rz * sx; if (Math.abs(den) < 1e-9) return null;
      const t = ((cx - ax) * sz - (cz - az) * sx) / den, u = ((cx - ax) * rz - (cz - az) * rx) / den;
      return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
    }
    function hitsOf(road, line, S) { // road x polyline -> [{a: arc along road, s: arc along line, x, z, tx, tz (line tangent)}]
      const out = [], p = road.p; let ra = 0;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const rl = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
        const x0 = Math.min(p[i], p[i + 2]), x1 = Math.max(p[i], p[i + 2]), z0 = Math.min(p[i + 1], p[i + 3]), z1 = Math.max(p[i + 1], p[i + 3]);
        let la = 0;
        for (let j = 0; j + 3 < line.length; j += 2) {
          const ll = Math.hypot(line[j + 2] - line[j], line[j + 3] - line[j + 1]);
          if (!(Math.max(line[j], line[j + 2]) < x0 || Math.min(line[j], line[j + 2]) > x1 || Math.max(line[j + 1], line[j + 3]) < z0 || Math.min(line[j + 1], line[j + 3]) > z1)) {
            const h = inter(p[i], p[i + 1], p[i + 2], p[i + 3], line[j], line[j + 1], line[j + 2], line[j + 3]);
            if (h) out.push({ a: ra + h[0] * rl, s: (S ? la : 0) + h[1] * ll, x: p[i] + (p[i + 2] - p[i]) * h[0], z: p[i + 1] + (p[i + 3] - p[i + 1]) * h[0], tx: (line[j + 2] - line[j]) / ll, tz: (line[j + 3] - line[j + 1]) / ll });
          }
          la += ll;
        }
        ra += rl;
      }
      return out;
    }
    function roadPt(road, a, o) { // point + tangent at arc a along a road
      const p = road.p; let acc = 0;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
        if (acc + l >= a || i + 4 >= p.length - 1) { const t = Math.max(0, Math.min(1.2, (a - acc) / (l || 1))); o.x = p[i] + (p[i + 2] - p[i]) * t; o.z = p[i + 1] + (p[i + 3] - p[i + 1]) * t; o.tx = (p[i + 2] - p[i]) / (l || 1); o.tz = (p[i + 3] - p[i + 1]) / (l || 1); return o; }
        acc += l;
      }
      return o;
    }
    const panelGeos = [];
    for (const road of map.roads) {
      if (road.t === 'track' || road.t === 'service') continue;
      const hs = []; tracks.forEach((T, k) => { for (const h of hitsOf(road, T.p, true)) { h.k = k; hs.push(h); } });
      if (!hs.length) continue;
      hs.sort((a, b) => a.a - b.a);
      const groups = []; for (const h of hs) { const g = groups[groups.length - 1]; if (g && h.a - g[g.length - 1].a < 40) g.push(h); else groups.push([h]); }
      for (const g of groups) {
        let a0 = g[0].a, a1 = g[g.length - 1].a; const all = [];
        for (const line of R) for (const h of hitsOf(road, line, false)) if (h.a > a0 - 40 && h.a < a1 + 40) { all.push(h); a0 = Math.min(a0, h.a); a1 = Math.max(a1, h.a); }
        const X = { s: [null, null], warn: false, t: 0, ang: 1.45, bellT: 0, posts: [], bars: [], x: 0, z: 0, w: road.w, name: road.n };
        for (const h of g) X.s[h.k] ??= h.s;
        X.x = g[0].x; X.z = g[0].z;
        for (const h of all) { // rubber panels between and around the rails
          const sin = Math.abs(h.tx * roadPt(road, h.a, P2).tz - h.tz * P2.tx) || 1;
          const pg = new THREE.BoxGeometry(2.7, 0.17, Math.min(20, (road.w + 0.6) / Math.max(0.35, sin)));
          pg.rotateY(Math.atan2(h.tx, h.tz)); pg.translate(h.x, 0.125, h.z); panelGeos.push(paint(pg, '#2f3134'));
        }
        // one approach per side: barrier post on the right of the incoming lane, signal-only post on the left
        for (const [a, sg] of [[a0 - 5.5, 1], [a1 + 5.5, -1]]) {
          roadPt(road, a, P1);
          const fx = P1.tx * sg, fz = P1.tz * sg, rx = -fz, rz = fx, off = road.w / 2 + 1.0, face = Math.atan2(-fx, -fz);
          const bx = P1.x + rx * off, bz = P1.z + rz * off, lx = P1.x - rx * off, lz = P1.z - rz * off;
          X.posts.push([bx, bz, face], [lx, lz, face]);
          world.addCircle(bx, bz, 0.15); world.addCircle(lx, lz, 0.15);
          const len = off - 0.3, tx = bx - rx * len, tz = bz - rz * len;
          const seg = world.addSeg(bx, bz, tx, tz); // lowered-arm collision: collapsed to a point while the barrier is up
          const bar = { x: bx, z: bz, ux: -rx, uz: -rz, len, seg, full: [bx, bz, tx, tz], npc: { x: bx - rx * len * 0.55, z: bz - rz * len * 0.55, r: 1.6, vx: 0, vz: 0, kind: 'barrier' }, inNpcs: false };
          seg[2] = bx; seg[3] = bz; X.bars.push(bar);
        }
        crossings.push(X);
        ctx.mapMarkers.push({ x: X.x, z: X.z, color: '#ff3b30', label: 'Przejazd kolejowy' + (road.n ? ' (ul. ' + road.n + ')' : '') });
      }
    }
    if (panelGeos.length) { const pm = new THREE.Mesh(mergeGeometries(panelGeos), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })); pm.receiveShadow = true; scene.add(pm); }
    // horn points: crossings ahead on that track
    for (const X of crossings) X.s.forEach((s, k) => { if (s != null) tracks[k].horns.push(s); });
  }
  // crossing hardware: posts (St Andrew's cross, lamp plate, bell, barrier drive) static; arms + lamps dynamic
  const nPosts = crossings.reduce((n, X) => n + X.posts.length, 0), nBars = crossings.reduce((n, X) => n + X.bars.length, 0);
  let postMesh = null, armMesh = null, xLamps = null;
  if (nPosts) {
    const K = Builder(), RD = '#c8102e', WT = '#f2f2f2';
    K.cyl(0.07, 3.6, 0, 1.8, 0, '#9a9da0', 'y', 10);
    K.box(0.42, 0.9, 0.36, 0, 0.45, -0.05, '#d6d6d2');
    K.box(1.05, 0.48, 0.05, 0, 2.3, 0, '#151515');
    for (const sx of [-0.3, 0.3]) { K.box(0.34, 0.04, 0.2, sx, 2.48, 0.11, '#151515'); K.cyl(0.15, 0.04, sx, 2.3, 0.02, '#202020', 'z', 14); }
    for (const sgn of [1, -1]) for (let i = 0; i < 5; i++) {
      const g = new THREE.BoxGeometry(0.236, 0.17, 0.03); g.translate(-0.47 + i * 0.236, 0, 0); g.rotateZ(sgn * Math.PI / 4); g.translate(0, 3.05, 0.06 + (sgn > 0 ? 0 : 0.01));
      K.add(g, i % 2 ? WT : RD);
    }
    K.cyl(0.14, 0.12, 0, 3.66, 0, '#1d1d1d', 'y', 12);
    postMesh = new THREE.InstancedMesh(K.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 }), nPosts);
    xLamps = new THREE.InstancedMesh(new THREE.CircleGeometry(0.11, 14), new THREE.MeshBasicMaterial({ toneMapped: false }), nPosts * 2);
    let i = 0;
    for (const X of crossings) for (const [x, z, r] of X.posts) {
      _q.setFromAxisAngle(UP, r); _m.compose(_p.set(x, 0, z), _q, ONE); postMesh.setMatrixAt(i, _m);
      for (const [j, sx] of [[0, -0.3], [1, 0.3]]) { _t.makeTranslation(sx, 2.3, 0.05); xLamps.setMatrixAt(i * 2 + j, TAIL_M.multiplyMatrices(_m, _t)); xLamps.setColorAt(i * 2 + j, RED_OFF); }
      i++;
    }
    postMesh.computeBoundingSphere(); postMesh.castShadow = true; scene.add(postMesh);
    xLamps.computeBoundingSphere(); scene.add(xLamps);
    const A = Builder();
    for (let k = 0; k < 8; k++) A.box(0.5, 0.1, 0.07, 0.25 + k * 0.5, 0, 0, k % 2 ? WT : RD);
    A.box(0.5, 0.22, 0.22, -0.3, 0, 0, '#303030');
    armMesh = new THREE.InstancedMesh(A.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }), nBars);
    armMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); armMesh.frustumCulled = false; armMesh.castShadow = true; scene.add(armMesh);
  }

  // ================= sound (WebAudio, created after the first key press) =================
  let snd = null;
  function S() {
    const A = ctx.audio; if (!A.ctx) return null; if (snd) return snd;
    const ac = A.ctx, bus = ac.createGain(); bus.connect(A.master);
    const nb = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = nb.getChannelData(0);
    for (let i = 0, b = 0; i < d.length; i++) { b = b * 0.6 + (Math.random() * 2 - 1) * 0.4; d[i] = b; }
    const clickF = ac.createBiquadFilter(); clickF.type = 'bandpass'; clickF.frequency.value = 650; clickF.Q.value = 0.7; clickF.connect(bus);
    const rum = [0, 1].map(() => {
      const s = ac.createBufferSource(); s.buffer = nb; s.loop = true;
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 200;
      const g = ac.createGain(); g.gain.value = 0; const p = ac.createStereoPanner();
      s.connect(f); f.connect(g); g.connect(p); p.connect(bus); s.start(0, Math.random() * 1.5); return { g, p, f };
    });
    return (snd = { ac, bus, nb, clickF, rum });
  }
  const att = (d, ref) => ref / (ref + d);
  const _cr = new THREE.Vector3();
  const panOf = (x, z) => { const dx = x - camera.position.x, dz = z - camera.position.z, l = Math.hypot(dx, dz) || 1; return Math.max(-0.85, Math.min(0.85, (dx * _cr.x + dz * _cr.z) / l)); };
  const distCam = (x, z) => Math.hypot(x - camera.position.x, z - camera.position.z);
  function voice(pan) { const s = snd, g = s.ac.createGain(), p = s.ac.createStereoPanner(); p.pan.value = pan; g.gain.value = 0; g.connect(p); p.connect(s.bus); return g; }
  function click(x, z, k) {
    const s = snd, t = s.ac.currentTime + 0.02, gv = k * att(distCam(x, z), 12); if (gv < 0.004) return;
    const src = s.ac.createBufferSource(), g = s.ac.createGain(), p = s.ac.createStereoPanner();
    src.buffer = s.nb; src.playbackRate.value = rnd(0.7, 1.1); p.pan.value = panOf(x, z);
    g.gain.setValueAtTime(gv, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(g); g.connect(p); p.connect(s.clickF); src.start(t, Math.random() * 1.8, 0.1);
  }
  function tone(freqs, type, t0, dur, gain, pan, lp = 2400, atk = 0.04, rel = 0.15) {
    const s = snd, g = voice(pan), f = s.ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.connect(g);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + atk); g.gain.setValueAtTime(gain, t0 + dur); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur + rel);
    for (const fq of freqs) { const o = s.ac.createOscillator(); o.type = type; o.frequency.value = fq; o.connect(f); o.start(t0); o.stop(t0 + dur + rel + 0.05); }
  }
  function horn(x, z, low) { // two-tone: high then low
    if (!S() || ctx.audio.muted) return; const d = distCam(x, z); if (d > 2500) return;
    const g = 0.32 * att(d, 120), p = panOf(x, z), t = snd.ac.currentTime + 0.03, [a, b] = low ? [370, 311] : [660, 554];
    tone([a, a * 1.004, a * 2], 'sawtooth', t, 0.5, g, p, 1800); tone([b, b * 1.004, b * 2], 'sawtooth', t + 0.6, 0.85, g, p, 1800);
  }
  function bell(x, z) {
    const d = distCam(x, z), g = 0.16 * att(d, 25); if (g < 0.004) return;
    const t = snd.ac.currentTime + 0.02, p = panOf(x, z);
    tone([1250], 'sine', t, 0.01, g, p, 8000, 0.003, 0.35); tone([3150], 'sine', t, 0.01, g * 0.4, p, 8000, 0.003, 0.18);
  }
  function chime(x, z, close) {
    if (!S() || ctx.audio.muted) return; const d = distCam(x, z), g = 0.14 * att(d, 30); if (g < 0.004) return;
    const t = snd.ac.currentTime + 0.02, p = panOf(x, z);
    if (close) for (let i = 0; i < 4; i++) tone([1046], 'square', t + i * 0.32, 0.12, g * 0.5, p, 2500, 0.005, 0.04);
    else { tone([784], 'sine', t, 0.25, g, p, 6000, 0.01, 0.6); tone([622], 'sine', t + 0.45, 0.25, g, p, 6000, 0.01, 0.9); }
  }
  function crashSound(v) {
    ctx.audio.hit?.(30); if (!S() || ctx.audio.muted) return;
    const s = snd, t = s.ac.currentTime + 0.01, src = s.ac.createBufferSource(), f = s.ac.createBiquadFilter(), g = s.ac.createGain();
    src.buffer = s.nb; f.type = 'lowpass'; f.frequency.setValueAtTime(2500, t); f.frequency.exponentialRampToValueAtTime(200, t + 1.0);
    g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.2); src.connect(f); f.connect(g); g.connect(s.bus); src.start(t); src.stop(t + 1.3);
    tone([55, 82], 'triangle', t, 0.2, 0.5, 0, 400, 0.005, 0.5);
  }

  // ================= trains =================
  const trains = [];
  const TYPES = {
    en57: { cars: ['en57c', 'en57m', 'en57c'], v: [100, 120], pass: true, name: 'EN57' },
    elf: { cars: ['elfc', 'elfm', 'elfc'], v: [120, 140], pass: true, name: 'Polregio' },
    freight: { v: [95, 110], name: 'towarowy' },
  };
  function spawn(type, k, s0) {
    const T = tracks[k], ty = TYPES[type]; if (!T || !ty) return null;
    let names = ty.cars;
    if (!names) { const w = pick(['tank', 'hopper', 'flat', 'mix']), n = w === 'flat' ? 16 : 20; names = ['et22']; for (let i = 0; i < n; i++) names.push(w === 'mix' ? pick(['tank', 'hopper', 'flat']) : w); }
    const blockTint = {}; // one wagon family keeps similar colours, with an odd one out now and then
    let off = 0;
    const cars = names.map((n, i) => {
      const K = KINDS[n]; const c = { K, off: off + K.L / 2, flip: !!ty.pass && i === names.length - 1, m: new THREE.Matrix4(), x: 1e6, z: 1e6, yaw: 0, vx: 0, vz: 0, vis: false, col: null, npc: { x: 1e6, z: 1e6, r: K.L / 2, vx: 0, vz: 0, kind: 'train' } };
      if (K.tint) { blockTint[n] ??= pick(K.tint); c.col = Math.random() < 0.25 ? pick(K.tint) : blockTint[n]; }
      off += K.L; return c;
    });
    const v = rnd(ty.v[0], ty.v[1]) / 3.6, dir = T.dir, L = off;
    const s = s0 ?? (dir > 0 ? 0 : T.L);
    const tr = { type, k, T, dir, s, sPrev: s, v, vmax: v, L, cars, pass: !!ty.pass, state: 'run', dwell: 0, low: type === 'freight', horned: new Set(), slot: [0, 1].find(i => !trains.some(t => t.slot === i)) ?? 0, dNear: 1e9, near: 0, nx: 0, nz: 0, chimed: false };
    tr.stops = tr.pass ? T.stops.map(st => st + dir * L / 2).filter(st => (st - s) * dir > 5).sort((a, b) => (a - b) * dir) : [];
    for (const c of cars) ctx.npcs.push(c.npc);
    trains.push(tr); place(tr);
    return tr;
  }
  function remove(tr) {
    for (const c of tr.cars) { const j = ctx.npcs.indexOf(c.npc); if (j >= 0) ctx.npcs.splice(j, 1); }
    trains.splice(trains.indexOf(tr), 1);
    if (snd) snd.rum[tr.slot].g.gain.setTargetAtTime(0, snd.ac.currentTime, 0.3);
  }
  function move(tr, dt) {
    if (tr.state === 'dwell') {
      tr.dwell -= dt;
      if (tr.dwell < 3 && !tr.chimed) { tr.chimed = true; chime(tr.cars[1].x, tr.cars[1].z, true); }
      if (tr.dwell <= 0) { tr.state = 'run'; tr.stops.shift(); if (distCam(tr.cars[0].x, tr.cars[0].z) < 1500) horn(tr.cars[0].x, tr.cars[0].z, tr.low); }
      return;
    }
    let target = tr.vmax;
    const st = tr.stops[0];
    if (st != null) {
      const d = (st - tr.s) * tr.dir;
      target = Math.min(target, Math.sqrt(2 * 0.9 * Math.max(0, d)) + 0.3);
      if (d < 0.5) { tr.s = st; tr.v = 0; tr.state = 'dwell'; tr.dwell = 20; tr.chimed = false; chime(tr.cars[1].x, tr.cars[1].z, false); return; }
    }
    tr.v += Math.max(-1.1 * dt, Math.min(0.6 * dt, target - tr.v));
    tr.s += tr.dir * tr.v * dt;
    for (const hp of tr.T.horns) { // horn before crossings and the station
      const d = (hp - tr.s) * tr.dir;
      if (d > 0 && d < Math.max(250, tr.v * 10) && !tr.horned.has(hp)) { tr.horned.add(hp); horn(tr.cars[0].x, tr.cars[0].z, tr.low); }
    }
  }
  function place(tr) {
    const T = tr.T; tr.dNear = 1e9;
    for (let i = 0; i < tr.cars.length; i++) {
      const c = tr.cars[i], K = c.K, sc = tr.s - tr.dir * c.off;
      c.vis = sc > K.L / 2 && sc < T.L - K.L / 2;
      if (!c.vis) { c.npc.x = c.npc.z = 1e6; continue; }
      at(T, sc + K.bog, P1); at(T, sc - K.bog, P2);
      const dx = P1.x - P2.x, dz = P1.z - P2.z, l = Math.hypot(dx, dz) || 1;
      c.x = (P1.x + P2.x) / 2; c.z = (P1.z + P2.z) / 2;
      c.yaw = Math.atan2(dx, dz) + (tr.dir < 0 ? Math.PI : 0);
      c.vx = dx / l * tr.v * tr.dir; c.vz = dz / l * tr.v * tr.dir;
      c.npc.x = c.x; c.npc.z = c.z; c.npc.vx = c.vx; c.npc.vz = c.vz;
      c.m.compose(_p.set(c.x, RAIL_Y, c.z), _q.setFromAxisAngle(UP, c.yaw + (c.flip ? Math.PI : 0)), ONE);
      const d = Math.max(0, distCam(c.x, c.z) - K.L / 2); if (d < tr.dNear) { tr.dNear = d; tr.near = i; tr.nx = c.x; tr.nz = c.z; }
    }
  }
  function draw(night) {
    for (const n in KINDS) KINDS[n].n = 0;
    let nl = 0; nGlow = 0;
    const lampAt = (c, base, list, col) => {
      for (const [x, y, z] of list) {
        if (nl >= LAMP_CAP) break;
        _m.multiplyMatrices(base, _t.makeTranslation(x, y, z)); lamps.setMatrixAt(nl, _m); lamps.setColorAt(nl, col); nl++;
        addGlow(_v.set(x, y, z + 0.3).applyMatrix4(base), col, 0.55 + night * 0.45);
      }
    };
    for (const tr of trains) {
      for (const c of tr.cars) {
        if (!c.vis) continue; const K = c.K;
        if (K.n >= K.mesh.instanceMatrix.count) continue;
        K.mesh.setMatrixAt(K.n, c.m); if (c.col) K.mesh.setColorAt(K.n, c.col); K.n++;
      }
      const h = tr.cars[0], t = tr.cars[tr.cars.length - 1];
      if (h.vis && h.K.head) lampAt(h, h.m, h.K.head, WHITE_L);
      if (t.vis && t.K.tail) lampAt(t, t.flip ? t.m : TAIL_M.multiplyMatrices(t.m, ROT_PI), t.K.tail, RED_L);
    }
    for (const n in KINDS) { const K = KINDS[n]; K.mesh.count = K.n; K.mesh.visible = K.n > 0; K.mesh.instanceMatrix.needsUpdate = true; if (K.mesh.instanceColor) K.mesh.instanceColor.needsUpdate = true; }
    lamps.count = nl; lamps.visible = nl > 0; lamps.instanceMatrix.needsUpdate = true; if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  }

  // ================= player collision =================
  let crashT = 0; const OFFS = [0, 0, 0];
  function collide() {
    const car = ctx.car; if (!car || ctx.mode !== 'drive' || crashT > 0) return;
    const r = car.model.width / 2 * 0.95, half = car.model.length / 2 - r; OFFS[0] = -half; OFFS[2] = half;
    const sn = Math.sin(car.yaw), cs = Math.cos(car.yaw);
    for (const tr of trains) for (const c of tr.cars) {
      if (!c.vis) continue; const hl = c.K.L / 2, hw = 1.5;
      if ((car.x - c.x) ** 2 + (car.z - c.z) ** 2 > (hl + 4) ** 2) continue;
      const s = Math.sin(c.yaw), co = Math.cos(c.yaw);
      for (const o of OFFS) {
        const dx = car.x + sn * o - c.x, dz = car.z + cs * o - c.z, lz = dx * s + dz * co, lx = dx * co - dz * s;
        const ex = lx - Math.max(-hw, Math.min(hw, lx)), ez = lz - Math.max(-hl, Math.min(hl, lz)), d = Math.hypot(ex, ez);
        if (d >= r) continue;
        if (tr.v > 2) { crash(tr, c, lx >= 0 ? 1 : -1); return; }
        let nlx, nlz, pen; // standing train: solid wall
        if (d > 1e-4) { nlx = ex / d; nlz = ez / d; pen = r - d; } else if (hw - Math.abs(lx) < hl - Math.abs(lz)) { nlx = Math.sign(lx) || 1; nlz = 0; pen = hw + r - Math.abs(lx); } else { nlx = 0; nlz = Math.sign(lz) || 1; pen = hl + r - Math.abs(lz); }
        const nx = nlx * co + nlz * s, nz = -nlx * s + nlz * co;
        car.x += nx * pen; car.z += nz * pen;
        const vn = car.vx * nx + car.vz * nz;
        if (vn < 0) { car.vx -= vn * nx * 1.3; car.vz -= vn * nz * 1.3; if (vn < -4) ctx.audio.hit?.(-vn); }
      }
    }
  }
  function crash(tr, c, side) {
    const car = ctx.car, s = Math.sin(c.yaw), co = Math.cos(c.yaw);
    car.vx = c.vx * 1.15 + co * side * 13; car.vz = c.vz * 1.15 - s * side * 13; car.r = (Math.random() < 0.5 ? -1 : 1) * rnd(6, 9);
    ctx.flash('ZMIAŻDŻONY PRZEZ POCIĄG!', '#ff3b30');
    Object.assign(ctx.drift, { score: 0, combo: 1, t: 0, idle: 0, active: false });
    for (let i = 0; i < 14; i++) ctx.smoke.emit(car.x + rnd(-1, 1), 0.5 + Math.random(), car.z + rnd(-1, 1), c.vx * 0.3 + rnd(-3, 3), c.vz * 0.3 + rnd(-3, 3), 1);
    crashSound(tr.v); crashT = 2;
  }
  function safeReset() {
    const car = ctx.car; if (!car) return;
    for (const rad of [0, 20, 40, 70, 110]) for (let a = 0; a < 8; a++) {
      const p = world.nearestRoad(car.x + Math.cos(a * Math.PI / 4) * rad, car.z + Math.sin(a * Math.PI / 4) * rad);
      if (p && trackDist(p.x, p.z) > 14) { car.reset(p.x, p.z, p.yaw); return; }
    }
    car.reset(world.spawn.x, world.spawn.z, world.spawn.yaw);
  }

  // ================= crossings =================
  function crossingsUpdate(dt, time, night) {
    let bi = 0, li = 0, ring = null, rd = 350;
    for (const X of crossings) {
      let warn = false;
      for (const tr of trains) { const sx = X.s[tr.k]; if (sx == null) continue; const d = (sx - tr.s) * tr.dir; if (d > -(tr.L + 12) && d < 40 + tr.v * 25) warn = true; }
      X.warn = warn; X.t = warn ? X.t + dt : 0;
      const down = warn && X.t > 3;
      X.ang = down ? Math.max(0, X.ang - dt * 1.45 / 6) : Math.min(1.45, X.ang + dt * 1.45 / 5);
      const lit = warn || X.ang < 1.44, ph = (time % 1) < 0.5;
      if (lit) { const d = distCam(X.x, X.z); if (d < rd) { rd = d; ring = X; } }
      for (const b of X.bars) {
        const closed = X.ang < 0.25;
        b.seg[2] = closed ? b.full[2] : b.x; b.seg[3] = closed ? b.full[3] : b.z;
        if (X.ang < 0.7 && !b.inNpcs) { ctx.npcs.push(b.npc); b.inNpcs = true; } else if (X.ang >= 0.7 && b.inNpcs) { const j = ctx.npcs.indexOf(b.npc); if (j >= 0) ctx.npcs.splice(j, 1); b.inNpcs = false; }
        if (armMesh) {
          _q.setFromAxisAngle(UP, Math.atan2(-b.uz, b.ux)).multiply(_q2.setFromAxisAngle(ZAX, X.ang));
          armMesh.setMatrixAt(bi++, _m.compose(_p.set(b.x, 1.0, b.z), _q, _s.set(b.len / 4, 1, 1)));
        }
      }
      for (const [x, z, r] of X.posts) for (let j = 0; j < 2; j++) {
        const on = lit && (j === 0) === ph;
        xLamps.setColorAt(li, on ? RED_L : RED_OFF);
        if (on) { const c = Math.cos(r), s = Math.sin(r), lx = j ? 0.3 : -0.3; addGlow(_v.set(x + c * lx + s * 0.3, 2.3, z - s * lx + c * 0.3), RED_L, 0.8 + night * 0.2); }
        li++;
      }
    }
    if (armMesh) armMesh.instanceMatrix.needsUpdate = true;
    if (xLamps?.instanceColor) xLamps.instanceColor.needsUpdate = true;
    if (ring && snd && !ctx.audio.muted && (ring.bellT -= dt) <= 0) { ring.bellT = 0.42; bell(ring.x, ring.z); }
  }

  // ================= frame =================
  let time = 0, spawnT = 6, nextType = 0;
  function update(dt) {
    time += dt;
    const night = Math.min(1, Math.max(0, (0.12 - ctx.sun.y) / 0.22));
    glassMat.emissiveIntensity = night * 0.75;
    glowMat.size = 0.9 + night * 1.6;
    if (!ctx.pause) {
      if ((spawnT -= dt) <= 0 && trains.length < 2) {
        const free = tracks.map((_, k) => k).filter(k => !trains.some(t => t.k === k));
        if (free.length) { const order = ['en57', 'freight', 'elf', 'en57', 'elf', 'freight']; spawn(order[nextType++ % order.length], pick(free)); spawnT = rnd(60, 120); } else spawnT = 8;
      }
      for (let i = trains.length - 1; i >= 0; i--) {
        const tr = trains[i]; tr.sPrev = tr.s; move(tr, dt);
        const tail = tr.s - tr.dir * tr.L;
        if ((tr.dir > 0 && tail > tr.T.L + 5) || (tr.dir < 0 && tail < -5)) remove(tr);
      }
    }
    for (const tr of trains) place(tr);
    draw(night);
    crossingsUpdate(ctx.pause ? 0 : dt, time, night);
    glowGeo.setDrawRange(0, nGlow); glowGeo.attributes.position.needsUpdate = true; glowGeo.attributes.color.needsUpdate = true;
    if (!ctx.pause) {
      collide();
      if (crashT > 0 && (crashT -= dt) <= 0) safeReset();
    }
  }
  function afterCamera() {
    const cx = camera.position.x, cz = camera.position.z;
    for (const c of chunks) c.m.visible = (c.x - cx) ** 2 + (c.z - cz) ** 2 < (430 + c.r) ** 2;
    if (!S()) return;
    const ac = snd.ac, now = ac.currentTime;
    _cr.setFromMatrixColumn(camera.matrixWorld, 0);
    snd.bus.gain.setTargetAtTime(ctx.audio.muted ? 0 : 1, now, 0.05);
    let clicks = 0;
    for (const tr of trains) {
      const R0 = snd.rum[tr.slot], k = Math.min(1, tr.v / 30);
      R0.g.gain.setTargetAtTime(0.5 * Math.pow(k, 0.8) * att(tr.dNear, 30) * (tr.low ? 1.3 : 1), now, 0.15);
      R0.f.frequency.setTargetAtTime(120 + tr.v * 7, now, 0.2); R0.p.pan.setTargetAtTime(panOf(tr.nx, tr.nz), now, 0.1);
      if (tr.dNear > 160 || tr.v < 1 || ctx.pause) continue;
      for (let i = Math.max(0, tr.near - 3); i <= Math.min(tr.cars.length - 1, tr.near + 3); i++) {
        const c = tr.cars[i]; if (!c.vis) continue;
        for (const a of c.K.ax) { // an axle passing a rail joint: "ta-dam"
          const o = c.off - (c.flip ? -a : a), s1 = tr.s - tr.dir * o, s0 = tr.sPrev - tr.dir * o;
          if (Math.floor(s1 / JOINT) !== Math.floor(s0 / JOINT) && clicks++ < 14) {
            const f = (c.flip ? -a : a); click(c.x + Math.sin(c.yaw) * f, c.z + Math.cos(c.yaw) * f, 0.55 * Math.min(1, tr.v / 12) * (tr.low ? 1.2 : 1));
          }
        }
      }
    }
  }

  return {
    update, afterCamera,
    // debug / test helpers
    trains, tracks, crossings, spawn: (type = 'en57', k = 0, s) => spawn(type, k, s),
  };
}
