// Życie wsi: bociany na gniazdach i w locie, Burek goniący auto, Pan Zdzisław na rowerze z chlebem, kury i gęsi w zagrodach,
// wrony i gołębie zrywające się do lotu, krowy na pastwisku (z wanną zamiast koryta), koty na płotach, babcie na ławkach.
// Low-poly vertex-coloured parts merged per kind into InstancedMeshes (one draw call each), only what is within FAR of the camera
// is drawn. Dogs, cats and benches sit at real gates / wickets / block posts from data/feat_fences.json (the fences module's data).
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const FAR = 200, FAR_HI = 320; // culling: ground creatures / tall nests and flying storks
const PASTURE = [150, 768, 212, 812]; // x0, z0, x1, z1: farmland south of the dead-end road east of ul. Łąkowa (seen from the spawn)

export async function init(ctx) {
  const { THREE, scene, camera, world } = ctx;
  const map = world.map, V3 = THREE.Vector3, PI = Math.PI, TAU = PI * 2;
  let seed = 90210; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rr = (a, b) => a + rnd() * (b - a);
  const roadD = (x, z) => { const r = world.roadAt(x, z); return r ? r.d : 99; };
  const clearOf = (x, z, c) => { if (world.inBuilding(x, z)) return false; for (let a = 0; a < 6.2; a += 1.05) if (world.inBuilding(x + Math.cos(a) * c, z + Math.sin(a) * c)) return false; return true; };
  const placed = [[64, 897]]; // static things put down so far (Łąkowa 27 first: hands off)
  const apart = (x, z, d) => placed.every(p => (p[0] - x) ** 2 + (p[1] - z) ** 2 > d * d);
  const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

  // ---------------- geometry kit: scaled / rotated / moved / painted low-poly parts ----------------
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new V3(), _s = new V3(), _c = new THREE.Color(), UPV = new V3(0, 1, 0);
  function P(geo, col, p = [0, 0, 0], r, s = [1, 1, 1]) {
    if (!r) r = [0, 0, 0]; // callers pass 0 for 'no rotation'
    geo.applyMatrix4(_m.compose(_p.fromArray(p), _q.setFromEuler(_e.set(r[0], r[1], r[2])), _s.fromArray(s)));
    if (col !== null) {
      geo.deleteAttribute('uv'); _c.set(col);
      const n = geo.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b; }
      geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    return geo;
  }
  const sph = (r, col, p, s, rot) => P(new THREE.SphereGeometry(r, 8, 6), col, p, rot, s);
  const box = (w, h, d, col, p, rot) => P(new THREE.BoxGeometry(w, h, d), col, p, rot);
  const cyl = (r1, r2, h, col, p, rot, seg = 7) => P(new THREE.CylinderGeometry(r1, r2, h, seg), col, p, rot);
  const cone = (r, h, col, p, rot, seg = 6) => P(new THREE.ConeGeometry(r, h, seg), col, p, rot);
  const _a = new V3(), _b = new V3();
  function tube(a, b, r, col, seg = 6) { // cylinder from point a to point b
    const g = new THREE.CylinderGeometry(r, r, 1, seg); _a.fromArray(a); _b.fromArray(b).sub(_a); const l = _b.length();
    g.applyMatrix4(_m.compose(_p.copy(_a).addScaledVector(_b, 0.5), _q.setFromUnitVectors(UPV, _b.normalize()), _s.set(1, l, 1)));
    return P(g, col);
  }
  const merge = parts => { const g = mergeGeometries(parts); if (!g) throw new Error('life: merge failed'); return g; };
  const matVC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
  const matWing = matVC.clone(); matWing.side = THREE.DoubleSide;

  // instanced pools, refilled every frame with only what is near the camera
  const pools = [];
  function pool(geo, max, { mat = matVC, shadow = true, tint = false } = {}) {
    const m = new THREE.InstancedMesh(geo, mat, max); m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true;
    if (tint) m.setColorAt(0, _c.set('#fff'));
    m.count = 0; scene.add(m); pools.push(m); return m;
  }
  const put = (m, mat4, col) => { const i = m.count; if (i >= m.instanceMatrix.count) return; m.setMatrixAt(i, mat4); if (col) m.setColorAt(i, col); m.count = i + 1; };
  const _ey = new THREE.Euler(0, 0, 0, 'YXZ'), _qy = new THREE.Quaternion(), _py = new V3(), _sy = new V3();
  // model matrix: models face +z; pitch > 0 = nose down
  const M = (out, x, y, z, yaw, pitch = 0, roll = 0, s = 1) => out.compose(_py.set(x, y, z), _qy.setFromEuler(_ey.set(pitch, yaw, roll)), _sy.set(s, s, s));
  const mB = new THREE.Matrix4(), mL = new THREE.Matrix4(), mW = new THREE.Matrix4(), _el = new THREE.Euler(), _ql = new THREE.Quaternion(), _pl = new V3(), ONE = new V3(1, 1, 1);
  const child = (m, parent, x, y, z, rx, ry, rz, col) => put(m, mW.multiplyMatrices(parent, mL.compose(_pl.set(x, y, z), _ql.setFromEuler(_el.set(rx, ry, rz)), ONE)), col);

  // ---------------- sound (WebAudio synthesis, panned and faded by distance from the camera) ----------------
  const A = ctx.audio; let noiseBuf = null;
  function sOut(x, z, range, vol) {
    const ac = A.ctx; if (!ac || !A.master || A.muted || ctx.mode !== 'drive') return null;
    const cp = camera.position, d = Math.hypot(x - cp.x, z - cp.z); if (d > range) return null;
    if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const ch = noiseBuf.getChannelData(0); for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1; }
    const e = camera.matrixWorld.elements, pan = ac.createStereoPanner(), g = ac.createGain();
    pan.pan.value = d > 0.5 ? Math.max(-1, Math.min(1, ((x - cp.x) * e[0] + (z - cp.z) * e[2]) / d)) * 0.8 : 0;
    g.gain.value = vol * (1 - d / range) ** 2; g.connect(pan); pan.connect(A.master);
    setTimeout(() => { g.disconnect(); pan.disconnect(); }, 5000);
    return { ac, g, t: ac.currentTime + 0.01 };
  }
  function env(o, t, dur, vol, atk = 0.008) {
    const g = o.ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(o.g); return g;
  }
  function filt(o, type, f, Q, to) { const b = o.ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; b.connect(to); return b; }
  function tone(o, type, f0, f1, t, dur, vol, bpF, Q = 1, atk) {
    const s = o.ac.createOscillator(); s.type = type; s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(f1, t + dur);
    s.connect(filt(o, 'bandpass', bpF, Q, env(o, t, dur, vol, atk))); s.start(t); s.stop(t + dur + 0.05);
  }
  function hiss(o, t, dur, vol, bpF, Q = 1) {
    const s = o.ac.createBufferSource(); s.buffer = noiseBuf;
    s.connect(filt(o, 'bandpass', bpF, Q, env(o, t, dur, vol, 0.004))); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  const SND = {
    bark(x, z) { const o = sOut(x, z, 110, 1.1); if (!o) return; const f = rr(0.9, 1.1); tone(o, 'sawtooth', 520 * f, 210 * f, o.t, 0.15, 0.55, 850, 1.1); hiss(o, o.t, 0.07, 0.35, 1500, 1.2); },
    clatter(x, z) { const o = sOut(x, z, 160, 0.9); if (!o) return; for (let i = 0; i < 16; i++) { hiss(o, o.t + i * 0.07, 0.022, 0.6, 2300, 3); tone(o, 'square', 420, 380, o.t + i * 0.07, 0.025, 0.12, 700, 2); } },
    honk(x, z) { const o = sOut(x, z, 90, 0.8); if (!o) return; for (let k = 0; k < 2; k++) tone(o, 'sawtooth', 430, 340, o.t + k * 0.24, 0.18, 0.45, 1100, 2); },
    caw(x, z) { const o = sOut(x, z, 130, 0.8); if (!o) return; for (let k = 0; k < 3; k++) { const t = o.t + k * 0.32 + rr(0, 0.08); tone(o, 'sawtooth', 780, 540, t, 0.22, 0.45, 1300, 3); hiss(o, t, 0.2, 0.12, 1600, 2); } },
    flutter(x, z) { const o = sOut(x, z, 70, 0.8); if (!o) return; for (let k = 0; k < 10; k++) hiss(o, o.t + k * 0.055 + rr(0, 0.03), 0.05, 0.4, 900, 0.8); },
    moo(x, z) { const o = sOut(x, z, 140, 1.0); if (!o) return; const f = rr(0.9, 1.15); tone(o, 'sawtooth', 120 * f, 96 * f, o.t, 1.4, 0.6, 420, 1.4, 0.25); tone(o, 'sawtooth', 121 * f, 97 * f, o.t, 1.4, 0.4, 900, 3, 0.3); },
    bell(x, z) { const o = sOut(x, z, 70, 0.7); if (!o) return; for (let k = 0; k < 2; k++) { tone(o, 'sine', 2480, 2470, o.t + k * 0.2, 0.7, 0.35, 2480, 1); tone(o, 'sine', 3910, 3900, o.t + k * 0.2, 0.45, 0.15, 3910, 1); } },
    cluck(x, z) { const o = sOut(x, z, 70, 0.7); if (!o) return; for (let k = 0; k < 5; k++) tone(o, 'square', rr(700, 1000), rr(1300, 1700), o.t + k * 0.09 + rr(0, 0.05), 0.08, 0.22, 1500, 2); },
  };

  // ---------------- placement data: real gates, wickets and block posts from the fences data ----------------
  let fen = null;
  try { fen = await fetch('data/feat_fences.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null); } catch { /* no fences data: no dogs, cats or benches */ }
  const VILLAGE_RD = new Set(['residential', 'living_street', 'unclassified', 'tertiary']);
  function frontage(kind, style) { // fence pieces facing a village road -> [{x, z, nx, nz (towards the road), ax, az (along), x1, z1}]
    const out = [];
    if (!fen) return out;
    for (const pc of fen.f) {
      if (pc[1] !== kind || (style !== undefined && pc[0] !== style)) continue;
      const n = pc.length, x1 = pc[2], z1 = pc[3], x2 = pc[n - 2], z2 = pc[n - 1], l = Math.hypot(x2 - x1, z2 - z1); if (l < 0.5) continue;
      const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2, r = world.roadAt(mx, mz);
      if (!r || r.d > 4.5 || r.d < 0.5 || !VILLAGE_RD.has(r.road.t)) continue;
      const ax = (x2 - x1) / l, az = (z2 - z1) / l; let nx = -az, nz = ax;
      if (roadD(mx + nx * 2, mz + nz * 2) > roadD(mx - nx * 2, mz - nz * 2)) { nx = -nx; nz = -nz; }
      // a post inside the first segment (bay 2.6 m, as fences.js lays block posts): end posts may be shared with a thinner neighbour fence
      const l1 = Math.hypot(pc[4] - x1, pc[5] - z1), nb = Math.round(l1 / 2.6);
      out.push({ x: mx, z: mz, nx, nz, ax, az, x1, z1, px: nb >= 2 ? x1 + (pc[4] - x1) / nb : null, pz: nb >= 2 ? z1 + (pc[5] - z1) / nb : null });
    }
    return out;
  }
  function pick(cands, n, spacing, hero, ok = () => true) { // hero first, then spread around the village centre
    const res = [], d2 = (c, x, z) => (c.x - x) ** 2 + (c.z - z) ** 2;
    const take = c => { res.push(c); placed.push([c.x, c.z]); };
    if (hero) { const h = cands.filter(c => ok(c) && apart(c.x, c.z, 30)).sort((a, b) => d2(a, ...hero) - d2(b, ...hero))[0]; if (h && d2(h, ...hero) < 80 * 80) take(h); }
    for (const c of cands.slice().sort((a, b) => d2(a, 0, 250) - d2(b, 0, 250))) {
      if (res.length >= n) break;
      if (res.every(r => d2(c, r.x, r.z) > spacing * spacing) && apart(c.x, c.z, 30) && ok(c)) take(c);
    }
    return res;
  }

  // ======================================================================================================
  // BOCIANY: nests on concrete poles by the fields, storks clattering on them, a few gliding in circles
  // ======================================================================================================
  const WHITE = '#f3f1ea', BLACK = '#18181b', RED = '#d6452b', ORANGE = '#f08a1c', YELLOW = '#e8b52a';
  const nestCands = [];
  for (const a of map.areas) {
    if (a.t !== 'farmland' && a.t !== 'meadow' && a.t !== 'grassland') continue;
    const p = a.p;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      for (let t = 0; t < l; t += 25) {
        const x = p[i] + (p[i + 2] - p[i]) * t / l, z = p[i + 1] + (p[i + 3] - p[i + 1]) * t / l;
        if (Math.abs(x) > 1500 || Math.abs(z) > 1500) continue;
        const d = roadD(x, z); if (d > 4 && d < 30 && clearOf(x, z, 4)) nestCands.push({ x, z, d });
      }
    }
  }
  const nests = pick(nestCands.filter(c => c.d < 14), ctx.LITE ? 5 : 7, 300, [232, 772]);
  const crowSpots = pick(nestCands.filter(c => c.d > 8), 3, 220, [110, 650]);
  const NEST_Y = 8.9;
  const nestGeo = (() => {
    const parts = [cyl(0.11, 0.17, NEST_Y - 0.35, '#a9a79f', [0, (NEST_Y - 0.35) / 2, 0]), box(1.3, 0.08, 1.3, '#5b5952', [0, NEST_Y - 0.3, 0]),
      cyl(0.9, 0.62, 0.5, '#6e5533', [0, NEST_Y - 0.05, 0], 0, 10), cyl(0.68, 0.68, 0.06, '#47361f', [0, NEST_Y + 0.18, 0], 0, 10)];
    for (let i = 0; i < 14; i++) { const a = i / 14 * TAU; parts.push(box(0.04, 0.04, rr(0.6, 1.0), i % 2 ? '#7a6140' : '#5e4a2e', [Math.cos(a) * 0.78, NEST_Y + rr(-0.1, 0.15), Math.sin(a) * 0.78], [rr(-0.4, 0.4), -a + PI / 2 + rr(-0.5, 0.5), 0])); }
    return merge(parts);
  })();
  const storkBodyGeo = merge([
    sph(0.2, WHITE, [0, 0.78, 0], [0.85, 0.8, 1.5]), sph(0.19, BLACK, [0, 0.76, -0.12], [0.98, 0.62, 1.35]),
    cone(0.09, 0.25, WHITE, [0, 0.76, -0.42], [-PI / 2 - 0.25, 0, 0]),
    cyl(0.018, 0.016, 0.6, RED, [0.06, 0.3, 0.02], 0, 5), cyl(0.018, 0.016, 0.6, RED, [-0.06, 0.3, 0.02], 0, 5),
  ]);
  const storkHeadGeo = merge([ // pivot = base of the neck
    tube([0, 0, 0], [0, 0.32, 0.08], 0.045, WHITE), sph(0.07, WHITE, [0, 0.36, 0.1]), cone(0.03, 0.3, RED, [0, 0.35, 0.28], [PI / 2, 0, 0]),
    sph(0.014, BLACK, [0.05, 0.38, 0.14]), sph(0.014, BLACK, [-0.05, 0.38, 0.14]),
  ]);
  const flyBodyGeo = merge([
    sph(0.2, WHITE, [0, 0, 0], [0.8, 0.72, 1.6]), tube([0, 0.02, 0.25], [0, 0.05, 0.62], 0.04, WHITE), sph(0.07, WHITE, [0, 0.05, 0.66], [1, 1, 1.2]),
    cone(0.028, 0.32, RED, [0, 0.04, 0.86], [PI / 2, 0, 0]), cone(0.08, 0.2, WHITE, [0, 0, -0.38], [-PI / 2, 0, 0]),
    cyl(0.015, 0.012, 0.55, RED, [0.04, -0.03, -0.58], [PI / 2, 0, 0], 4), cyl(0.015, 0.012, 0.55, RED, [-0.04, -0.03, -0.58], [PI / 2, 0, 0], 4),
  ]);
  const flyWingGeo = merge([box(0.55, 0.035, 0.36, WHITE, [0.3, 0, 0]), box(0.55, 0.03, 0.32, BLACK, [0.82, 0, -0.03]), box(0.15, 0.02, 0.2, BLACK, [1.12, 0, -0.06])]);
  const pNest = pool(nestGeo, nests.length), pStork = pool(storkBodyGeo, nests.length * 2), pStorkHead = pool(storkHeadGeo, nests.length * 2);
  const pFly = pool(flyBodyGeo, 6, { shadow: false }), pFlyWing = pool(flyWingGeo, 12, { mat: matWing, shadow: false });
  const storks = [], flyers = [];
  nests.forEach((n, i) => {
    n.yaw = rr(0, TAU); world.addCircle(n.x, n.z, 0.25);
    const two = i % 3 !== 2;
    for (let k = 0; k < (two ? 2 : 1); k++) storks.push({ n, ox: two ? (k ? 0.28 : -0.28) : 0, yaw: n.yaw + (k ? PI * 0.8 : 0) + rr(-0.3, 0.3), clack: 0, next: rr(3, 15), preen: rr(0, 10) });
    if (flyers.length < (ctx.LITE ? 3 : 5) && i % 2 === 0) for (let k = 0; k < (i === 0 ? 2 : 1); k++)
      flyers.push({ cx: n.x + rr(-30, 30), cz: n.z + rr(-30, 30), R: rr(30, 55), y: rr(28, 42), a: rr(0, TAU), w: (rnd() < 0.5 ? -1 : 1) * 9.5, ph: rr(0, 10) });
  });

  // ======================================================================================================
  // BUREK: a dog at a garden gate that chases passing cars along the road, barking, then trots back home
  // ======================================================================================================
  const BROWN = '#8a5a2b', TAN = '#cf9f62', DARK = '#3b2414';
  const dogGeo = merge([
    sph(0.2, BROWN, [0, 0.45, 0], [0.8, 0.85, 1.6]), sph(0.15, TAN, [0, 0.42, 0.18], [0.9, 0.95, 1]),
    sph(0.14, BROWN, [0, 0.66, 0.36], [1, 0.95, 1.1]), box(0.12, 0.1, 0.17, TAN, [0, 0.61, 0.5]), sph(0.035, DARK, [0, 0.645, 0.585]),
    box(0.05, 0.15, 0.09, DARK, [0.1, 0.73, 0.33], [0, 0, 0.45]), box(0.05, 0.15, 0.09, DARK, [-0.1, 0.73, 0.33], [0, 0, -0.45]),
    sph(0.022, '#111111', [0.06, 0.7, 0.47]), sph(0.022, '#111111', [-0.06, 0.7, 0.47]),
    tube([0, 0.5, -0.3], [0, 0.74, -0.44], 0.032, BROWN), sph(0.04, TAN, [0, 0.75, -0.45]),
    cyl(0.11, 0.12, 0.05, RED, [0, 0.57, 0.27], [0.7, 0, 0], 8),
  ]);
  const dogLegGeo = merge([cyl(0.045, 0.035, 0.34, BROWN, [0, -0.17, 0], 0, 5), sph(0.045, TAN, [0, -0.34, 0.02])]);
  const dogSpots = pick(frontage(1), ctx.LITE ? 5 : 7, 220, [56, 805]);
  const pDog = pool(dogGeo, dogSpots.length), pDogLeg = pool(dogLegGeo, dogSpots.length * 4);
  const TR = 200;
  const dogs = dogSpots.map(g => {
    const hx = g.x + g.nx * 1.1, hz = g.z + g.nz * 1.1, hyaw = Math.atan2(g.nx, g.nz);
    const d = { hx, hz, hyaw, x: hx, z: hz, yaw: hyaw, st: 0, t: 0, cool: 0, bark: rr(1, 3), jerk: 0, ph: rr(0, 6), spd: 0,
      tx: new Float32Array(TR), tz: new Float32Array(TR), tl: new Float32Array(TR), n: 0, s: 0, seg: 0, npc: { x: hx, z: hz, r: 0.5, vx: 0, vz: 0, kind: 'dog' } };
    ctx.npcs.push(d.npc); return d;
  });
  function trailPush(d, x, z) { if (d.n >= d.tx.length) return false; const i = d.n; d.tx[i] = x; d.tz[i] = z; d.tl[i] = i ? d.tl[i - 1] + Math.hypot(x - d.tx[i - 1], z - d.tz[i - 1]) : 0; d.n++; return true; }
  function trailAt(d, s) { // position at arc length s along the trail -> d.x, d.z (segment pointer walks both ways)
    while (d.seg < d.n - 2 && d.tl[d.seg + 1] < s) d.seg++;
    while (d.seg > 0 && d.tl[d.seg] > s) d.seg--;
    const i = d.seg, j = Math.min(i + 1, d.n - 1), l = d.tl[j] - d.tl[i], f = l > 1e-6 ? Math.max(0, Math.min(1, (s - d.tl[i]) / l)) : 0;
    d.x = d.tx[i] + (d.tx[j] - d.tx[i]) * f; d.z = d.tz[i] + (d.tz[j] - d.tz[i]) * f;
  }

  // ======================================================================================================
  // PAN ZDZISŁAW: pedals between the shops on his old bike with a bag of bread; hit him and he lands in the ditch
  // ======================================================================================================
  const JACKET = '#6d6a55', SKIN = '#e5b393', FRAME = '#2f6a4a';
  const bikeGeo = merge([
    P(new THREE.TorusGeometry(0.31, 0.025, 5, 14), '#1c1c1c', [0, 0.33, -0.52], [0, PI / 2, 0]), P(new THREE.TorusGeometry(0.31, 0.025, 5, 14), '#1c1c1c', [0, 0.33, 0.52], [0, PI / 2, 0]),
    tube([0, 0.33, -0.52], [0, 0.33, 0.05], 0.02, FRAME), tube([0, 0.33, 0.05], [0, 0.9, -0.15], 0.025, FRAME), tube([0, 0.9, -0.15], [0, 0.33, -0.52], 0.02, FRAME),
    tube([0, 0.33, 0.05], [0, 0.88, 0.4], 0.025, FRAME), tube([0, 0.88, 0.4], [0, 0.33, 0.52], 0.022, '#9a9a9a'), tube([0, 0.88, 0.4], [0, 1.02, 0.38], 0.022, '#9a9a9a'),
    tube([-0.26, 1.02, 0.34], [0.26, 1.02, 0.34], 0.018, '#9a9a9a'), box(0.16, 0.05, 0.25, '#2a2018', [0, 0.93, -0.16]),
    box(0.3, 0.06, 0.6, '#3a3a3a', [0, 0.62, -0.42]), // mudguard + rack
    box(0.34, 0.24, 0.26, '#a87a3e', [0, 0.84, 0.62]), // wicker basket
    box(0.26, 0.2, 0.16, '#d9c39a', [0, 1.0, 0.62]), cyl(0.045, 0.04, 0.5, '#c98b3c', [0.05, 1.12, 0.6], [0.4, 0, -0.5], 7), // bread bag + baguette
    sph(0.1, '#b0743a', [-0.06, 1.08, 0.64], [1, 0.7, 1.2]), // loaf of rye
    // Pan Zdzisław: torso, arms to the bars, head, flat cap, moustache
    tube([0, 0.95, -0.14], [0, 1.45, 0.02], 0.16, JACKET, 8), sph(0.17, JACKET, [0, 1.42, 0.02], [1.15, 0.6, 0.85]),
    tube([0.2, 1.42, 0.04], [0.24, 1.04, 0.34], 0.045, JACKET), tube([-0.2, 1.42, 0.04], [-0.24, 1.04, 0.34], 0.045, JACKET),
    sph(0.045, SKIN, [0.24, 1.03, 0.35]), sph(0.045, SKIN, [-0.24, 1.03, 0.35]),
    cyl(0.05, 0.06, 0.08, SKIN, [0, 1.55, 0.04]), sph(0.11, SKIN, [0, 1.66, 0.06], [1, 1.1, 1]), sph(0.03, '#d98c7a', [0, 1.65, 0.17]),
    box(0.14, 0.03, 0.04, '#9c9590', [0, 1.61, 0.155]), cyl(0.125, 0.12, 0.07, '#4a4038', [0, 1.75, 0.04], 0, 9), box(0.18, 0.02, 0.1, '#4a4038', [0, 1.725, 0.16], [0.15, 0, 0]),
    sph(0.016, '#222', [0.04, 1.69, 0.155]), sph(0.016, '#222', [-0.04, 1.69, 0.155]),
  ]);
  const legGeo = merge([cyl(0.06, 0.05, 1, '#3d404b', [0, 0.5, 0], 0, 6)]);
  const cyc = new THREE.Group(); cyc.rotation.order = 'YXZ';
  const cycBody = new THREE.Mesh(bikeGeo, matVC); cycBody.castShadow = true;
  const cycLegs = new THREE.InstancedMesh(legGeo, matVC, 4); cycLegs.castShadow = true; cycLegs.frustumCulled = false;
  cyc.add(cycBody, cycLegs); scene.add(cyc);
  const C = { st: 0, x: 0, z: 0, y: 0, yaw: 0, spd: 0, ph: 0, t: 0, vx: 0, vy: 0, vz: 0, pitch: 0, roll: 0, bell: 0, node: -1,
    tx: new Float32Array(4000), tz: new Float32Array(4000), tl: new Float32Array(4000), n: 0, s: 0, seg: 0, npc: { x: 0, z: 0, r: 0.8, vx: 0, vz: 0, kind: 'bike' } };
  ctx.npcs.push(C.npc);
  const net = ctx.roadnet;
  // errands: piekarnia/Żabka, Biedronka, kościół, poczta, Koydo, Lewiatan side of Pomorska, ul. Łąkowa, OSP
  const DEST = [[175, 60], [-168, -40], [136, -10], [260, -40], [-42, 41], [420, 90], [49, 720], [-239, 85], [-100, 400]].map(([x, z]) => net.nearest(x, z)).filter(i => i >= 0);
  function edgeRoad(a, b) { for (const e of net.nodes[a].e) if (e.to === b) return e.road; return null; }
  function route(from) {
    for (let k = 0; k < 8; k++) {
      const to = DEST[(rnd() * DEST.length) | 0]; if (to === from) continue;
      const path = net.path(from, to); if (!path || path.length < 2 || path.length > C.tx.length) continue;
      C.n = 0; C.seg = 0; C.s = 0;
      for (let i = 0; i < path.length; i++) { // ride on the right-hand side of the lane
        const a = net.nodes[path[Math.max(0, i - 1)]], b = net.nodes[path[Math.min(path.length - 1, i + 1)]], o = net.nodes[path[i]];
        let fx = b.x - a.x, fz = b.z - a.z; const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
        const r = edgeRoad(path[Math.max(0, i - 1)], path[Math.max(1, i)]) || edgeRoad(path[i], path[Math.min(path.length - 1, i + 1)]), off = r ? Math.max(0.8, r.w / 2 - 0.7) : 1.5;
        trailPush(C, o.x - fz * off, o.z + fx * off);
      }
      C.node = to; return true;
    }
    return false;
  }
  function spawnCyclist() { // somewhere out of sight on one of his errands
    const cp = camera.position; let best = DEST[0], bd = -1;
    for (const i of DEST) { const n = net.nodes[i], d = Math.hypot(n.x - cp.x, n.z - cp.z); if (d > 150 && d < 700 && rnd() > 0.3 && d > bd) { bd = d; best = i; } }
    if (!route(best)) route(DEST[0]);
    trailAt(C, 0); C.st = 0; C.spd = 0; C.y = 0; C.pitch = C.roll = 0;
    C.yaw = Math.atan2(C.tx[1] - C.tx[0], C.tz[1] - C.tz[0]);
  }
  // start near the spawn so the player meets him early: ul. Łąkowa heading north
  C.node = net.nearest(49, 800); if (!route(C.node)) spawnCyclist(); else { trailAt(C, 0); C.yaw = Math.atan2(C.tx[1] - C.tx[0], C.tz[1] - C.tz[0]); }
  const legA = new V3(), legB = new V3(), legK = new V3(), legD = new V3(), legM = new THREE.Matrix4(), legS = new V3(), legQ = new THREE.Quaternion();
  function legSeg(i, A, B) { legD.subVectors(B, A); const l = legD.length(); legQ.setFromUnitVectors(UPV, legD.divideScalar(l)); cycLegs.setMatrixAt(i, legM.compose(A, legQ, legS.set(1, l, 1))); }
  function pedal(ph) { // 2-bone IK in the bike's side plane: hip on the saddle, foot on the pedal
    for (let k = 0; k < 2; k++) {
      const side = k ? -0.11 : 0.11, a = ph + k * PI, L1 = 0.46, L2 = 0.46;
      legA.set(side, 0.95, -0.13); legB.set(side * 1.1, 0.33 + Math.sin(a) * 0.17, 0.05 + Math.cos(a) * 0.17);
      const dy = legB.y - legA.y, dz = legB.z - legA.z, d = Math.min(L1 + L2 - 0.01, Math.hypot(dy, dz)), uy = dy / d, uz = dz / d;
      const al = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - al * al));
      legK.set(side, legA.y + uy * al + uz * h, legA.z + uz * al - uy * h); // knee bends forward
      legSeg(k * 2, legA, legK); legSeg(k * 2 + 1, legK, legB);
    }
    cycLegs.instanceMatrix.needsUpdate = true;
  }
  pedal(0);

  // ======================================================================================================
  // FARMYARD: hens and geese; hens scatter from the car, geese charge it hissing
  // ======================================================================================================
  const henGeo = merge([
    sph(0.15, '#ffffff', [0, 0.3, 0], [0.85, 0.85, 1.15]), cone(0.08, 0.2, '#ffffff', [0, 0.4, -0.17], [-0.8, 0, 0]),
    sph(0.07, '#ffffff', [0, 0.48, 0.13]), box(0.025, 0.07, 0.09, '#e02a20', [0, 0.56, 0.13]), sph(0.025, '#e02a20', [0, 0.43, 0.19]),
    cone(0.025, 0.07, YELLOW, [0, 0.48, 0.215], [PI / 2, 0, 0], 4), sph(0.012, '#111', [0.045, 0.5, 0.16]), sph(0.012, '#111', [-0.045, 0.5, 0.16]),
    cyl(0.012, 0.012, 0.17, YELLOW, [0.04, 0.085, 0], 0, 4), cyl(0.012, 0.012, 0.17, YELLOW, [-0.04, 0.085, 0], 0, 4),
  ]);
  const gooseGeo = merge([
    sph(0.2, '#ffffff', [0, 0.38, -0.02], [0.85, 0.8, 1.35]), sph(0.15, '#e6e4de', [0, 0.42, -0.08], [1.25, 0.55, 1.2]),
    tube([0, 0.45, 0.18], [0, 0.8, 0.26], 0.05, '#ffffff'), sph(0.07, '#ffffff', [0, 0.82, 0.3], [0.9, 0.9, 1.25]),
    cone(0.035, 0.13, ORANGE, [0, 0.8, 0.42], [PI / 2, 0, 0], 5), sph(0.015, '#111', [0.05, 0.84, 0.33]), sph(0.015, '#111', [-0.05, 0.84, 0.33]),
    cone(0.08, 0.15, '#ffffff', [0, 0.42, -0.3], [-1.0, 0, 0]), cyl(0.02, 0.02, 0.24, ORANGE, [0.06, 0.12, 0], 0, 4), cyl(0.02, 0.02, 0.24, ORANGE, [-0.06, 0.12, 0], 0, 4),
  ]);
  const HEN_COL = ['#ffffff', '#b8693a', '#a5562c', '#3a3433', '#e6d3a8'].map(c => new THREE.Color(c));
  function spotNear(x, z, maxR, ok) { // spiral search for a free spot
    for (let r = 0; r <= maxR; r += 3) for (let a = 0; a < TAU; a += r ? 3 / r : TAU) { const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (ok(px, pz)) return [px, pz]; }
    return null;
  }
  const yardOk = (x, z) => clearOf(x, z, 6) && roadD(x, z) > 3 && apart(x, z, 25);
  const yards = [];
  for (const c of [[204, 742], ...map.areas.filter(a => a.t === 'farmyard').map(a => { let x = 0, z = 0; const n = a.p.length / 2; for (let i = 0; i < a.p.length; i += 2) { x += a.p[i]; z += a.p[i + 1]; } return [x / n, z / n]; })]) {
    const s = spotNear(c[0], c[1], 45, yardOk); if (s) { yards.push(s); placed.push(s); }
  }
  const hens = [], geese = [];
  yards.forEach((y, yi) => {
    const nH = ctx.LITE ? 7 : 11, nG = yi % 2 === 0 ? 5 : 0;
    for (let i = 0; i < nH + nG; i++) {
      let x = y[0], z = y[1]; for (let k = 0; k < 10; k++) { const a = rr(0, TAU), r = rr(0, 5); if (clearOf(y[0] + Math.cos(a) * r, y[1] + Math.sin(a) * r, 0.5)) { x = y[0] + Math.cos(a) * r; z = y[1] + Math.sin(a) * r; break; } }
      const b = { hx: y[0], hz: y[1], x, z, y: 0, vy: 0, yaw: rr(0, TAU), vx: 0, vz: 0, panic: 0, walk: rr(0, 3), ph: rr(0, 10), spin: 0, col: HEN_COL[(rnd() * HEN_COL.length) | 0], goose: i >= nH, charge: 0 };
      (b.goose ? geese : hens).push(b);
    }
  });
  const pHen = pool(henGeo, Math.max(1, hens.length), { tint: true }), pGoose = pool(gooseGeo, Math.max(1, geese.length));
  const yardSnd = yards.map(() => 0);

  // ======================================================================================================
  // WRONY I GOŁĘBIE: flocks on fields (crows) and by the church / station (pigeons) that take off when you come
  // ======================================================================================================
  const birdGeo = merge([
    sph(0.09, '#ffffff', [0, 0.1, 0], [0.85, 0.85, 1.5]), sph(0.055, '#ffffff', [0, 0.17, 0.11]), cone(0.018, 0.06, '#3a3a3a', [0, 0.165, 0.18], [PI / 2, 0, 0], 4),
    box(0.08, 0.015, 0.13, '#d8d8d8', [0, 0.11, -0.18], [0.2, 0, 0]),
  ]);
  const birdWingGeo = merge([box(0.24, 0.012, 0.12, '#cfcfcf', [0.12, 0, 0]), box(0.1, 0.01, 0.09, '#9a9a9a', [0.28, 0, -0.01])]);
  const CROW = new THREE.Color('#28282e'), PIGEON = new THREE.Color('#8f98a8');
  const pigeonSpot = (x, z) => spotNear(x, z, 60, (px, pz) => clearOf(px, pz, 5) && roadD(px, pz) > 0.5 && roadD(px, pz) < 6 && apart(px, pz, 20));
  const flocks = [];
  for (const s of crowSpots) flocks.push({ x: s.x, z: s.z, crow: true });
  for (const [x, z] of [[136, 15], [405, -20]]) { const s = pigeonSpot(x, z); if (s) { placed.push(s); flocks.push({ x: s[0], z: s[1], crow: false }); } }
  const flock = flocks.map(f => {
    const n = f.crow ? (ctx.LITE ? 8 : 12) : (ctx.LITE ? 7 : 10), birds = [];
    for (let i = 0; i < n; i++) { const a = rr(0, TAU), r = rr(0.5, f.crow ? 7 : 4), hx = f.x + Math.cos(a) * r, hz = f.z + Math.sin(a) * r; birds.push({ hx, hz, x: hx, y: 0, z: hz, vx: 0, vy: 0, vz: 0, yaw: rr(0, TAU), ph: rr(0, 10), R: rr(8, 16), alt: rr(12, 20), o: rr(0, TAU) }); }
    return { ...f, birds, st: 0, t: 0, col: f.crow ? CROW : PIGEON };
  });
  const nBirds = flock.reduce((s, f) => s + f.birds.length, 0);
  const pBird = pool(birdGeo, Math.max(1, nBirds), { tint: true, shadow: false }), pBirdWing = pool(birdWingGeo, Math.max(2, nBirds * 2), { mat: matWing, tint: true, shadow: false });

  // ======================================================================================================
  // KROWY: black-and-white cows on a fenced pasture (with an old bathtub as a trough) + wrapped hay bales
  // ======================================================================================================
  const cowTex = (() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#f2efe8'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#141414';
    for (let i = 0; i < 11; i++) { // Holstein patches: blobs of overlapping circles
      const cx = rr(20, 360), cy = rr(15, 240), R = rr(18, 42);
      for (let k = 0; k < 7; k++) { g.beginPath(); g.arc(cx + rr(-R, R) * 0.8, cy + rr(-R, R) * 0.6, R * rr(0.45, 0.8), 0, TAU); g.fill(); }
    }
    g.clearRect(384, 0, 128, 256);
    [['#f2efe8', 384], ['#e7a1a0', 416], ['#141414', 448], ['#d8c9a3', 480]].forEach(([col, x]) => { g.fillStyle = col; g.fillRect(x, 0, 32, 256); });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  })();
  const U = { white: 0.81, pink: 0.875, black: 0.94, horn: 0.97 };
  const uvP = (geo, sc = 0.75) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * sc); return geo; };
  const uvC = (geo, u) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, u, 0.5); return geo; };
  const T3 = (geo, p, r, s) => P(geo, null, p, r, s);
  const cowGeo = mergeGeometries([
    uvP(T3(new THREE.CapsuleGeometry(0.42, 0.95, 3, 9), [0, 1.05, 0], [PI / 2, 0, 0], [1, 1, 1.08])),
    ...[[0.24, 0.52], [-0.24, 0.52], [0.24, -0.5], [-0.24, -0.5]].flatMap(([x, z]) => [uvC(T3(new THREE.CylinderGeometry(0.085, 0.07, 0.8, 6), [x, 0.45, z]), U.white), uvC(T3(new THREE.CylinderGeometry(0.08, 0.085, 0.1, 6), [x, 0.05, z]), U.black)]),
    uvC(T3(new THREE.SphereGeometry(0.16, 8, 6), [0, 0.68, -0.32], 0, [1.1, 0.7, 1]), U.pink),
    uvC(T3(new THREE.CylinderGeometry(0.025, 0.02, 0.75, 4), [0, 1.02, -0.98], [0.12, 0, 0]), U.black), uvC(T3(new THREE.SphereGeometry(0.06, 5, 4), [0, 0.64, -1.03], 0, [1, 1.6, 1]), U.black),
  ]);
  const cowHeadGeo = mergeGeometries([ // pivot = neck
    uvP(T3(new THREE.BoxGeometry(0.3, 0.32, 0.5), [0, -0.02, 0.28], [0.35, 0, 0])), uvC(T3(new THREE.BoxGeometry(0.3, 0.2, 0.16), [0, -0.17, 0.52], [0.35, 0, 0]), U.pink),
    uvC(T3(new THREE.BoxGeometry(0.18, 0.08, 0.06), [0.2, 0.1, 0.16], [0, 0, -0.3]), U.black), uvC(T3(new THREE.BoxGeometry(0.18, 0.08, 0.06), [-0.2, 0.1, 0.16], [0, 0, 0.3]), U.black),
    uvC(T3(new THREE.ConeGeometry(0.03, 0.12, 5), [0.1, 0.2, 0.14], [0, 0, -0.5]), U.horn), uvC(T3(new THREE.ConeGeometry(0.03, 0.12, 5), [-0.1, 0.2, 0.14], [0, 0, 0.5]), U.horn),
  ]);
  if (!cowGeo || !cowHeadGeo) throw new Error('life: cow merge failed');
  const cowMat = new THREE.MeshStandardMaterial({ map: cowTex, roughness: 0.8 });
  const [PX0, PZ0, PX1, PZ1] = PASTURE, pcx = (PX0 + PX1) / 2, pcz = (PZ0 + PZ1) / 2;
  let pastureOk = true; // the village may change: skip the pasture if a building or road crept into it
  for (let x = PX0; x <= PX1 && pastureOk; x += 2) for (let z = PZ0; z <= PZ1; z += 2) if (world.inBuilding(x, z) || roadD(x, z) < 0.3) { pastureOk = false; break; }
  const cows = [], TUB = [PX1 - 6, PZ0 + 5];
  let pPasture = null;
  if (pastureOk) {
    placed.push([pcx, pcz]);
    const W = '#7d6343', parts = [];
    const side = (x1, z1, x2, z2) => {
      const l = Math.hypot(x2 - x1, z2 - z1), n = Math.ceil(l / 2.6), yaw = Math.atan2(x2 - x1, z2 - z1);
      for (let i = 0; i <= n; i++) parts.push(box(0.12, 1.35, 0.12, i % 3 ? W : '#6a5236', [x1 + (x2 - x1) * i / n, 0.6, z1 + (z2 - z1) * i / n], [0, rr(-0.2, 0.2), rr(-0.04, 0.04)]));
      for (const y of [0.55, 1.05]) parts.push(box(0.04, 0.11, l, '#8b7050', [(x1 + x2) / 2, y, (z1 + z2) / 2], [0, yaw, 0]));
      world.addSeg(x1, z1, x2, z2);
    };
    side(PX0, PZ0, PX1, PZ0); side(PX1, PZ0, PX1, PZ1); side(PX1, PZ1, PX0, PZ1); side(PX0, PZ1, PX0, PZ0);
    // the bathtub trough (wanna) on bricks
    const [tx, tz] = TUB;
    parts.push(box(1.7, 0.5, 0.78, '#f4f4f0', [tx, 0.45, tz]), box(1.5, 0.04, 0.6, '#3c5a6a', [tx, 0.67, tz]), box(0.2, 0.2, 0.7, '#9a4a32', [tx - 0.7, 0.1, tz]), box(0.2, 0.2, 0.7, '#9a4a32', [tx + 0.7, 0.1, tz]));
    // round bales wrapped in white foil just outside the pasture
    for (let i = 0; i < 4; i++) { const bx = PX1 + 4 + (i % 2) * 1.5, bz = PZ0 + 8 + i * 1.6; if (roadD(bx, bz) > 1 && !world.inBuilding(bx, bz)) { parts.push(cyl(0.65, 0.65, 1.2, i === 3 ? '#e9e6df' : '#f3f2ee', [bx, 0.65, bz], [0, 0, PI / 2], 12)); world.addCircle(bx, bz, 0.7); } }
    pPasture = new THREE.Mesh(merge(parts), matVC); pPasture.castShadow = pPasture.receiveShadow = true; scene.add(pPasture);
    world.addCircle(tx - 0.5, tz, 0.45); world.addCircle(tx + 0.5, tz, 0.45);
    for (let i = 0; i < (ctx.LITE ? 5 : 7); i++) cows.push({ x: rr(PX0 + 4, PX1 - 4), z: rr(PZ0 + 4, PZ1 - 4), yaw: rr(0, TAU), tx: 0, tz: 0, st: 0, t: rr(2, 12), hp: 0.9, hy: 0, moo: rr(5, 30), sw: rr(0, 6) });
  }
  const pCow = pool(cowGeo, Math.max(1, cows.length), { mat: cowMat }), pCowHead = pool(cowHeadGeo, Math.max(1, cows.length), { mat: cowMat });

  // ======================================================================================================
  // KOTY: cats sitting on block-and-slat fence posts (and one on the pasture fence), tail swishing
  // ======================================================================================================
  const catGeo = merge([
    sph(0.11, '#ffffff', [0, 0.14, 0], [1, 1.25, 1.1]), sph(0.1, '#ffffff', [0, 0.08, -0.04], [1.25, 0.8, 1.15]), sph(0.075, '#ffffff', [0, 0.31, 0.04]),
    cone(0.03, 0.07, '#ffffff', [0.042, 0.38, 0.03], [0, 0, -0.25], 4), cone(0.03, 0.07, '#ffffff', [-0.042, 0.38, 0.03], [0, 0, 0.25], 4),
    sph(0.014, '#c9e04a', [0.028, 0.32, 0.105]), sph(0.014, '#c9e04a', [-0.028, 0.32, 0.105]), sph(0.011, '#e58a8a', [0, 0.3, 0.115]),
    sph(0.03, '#ffffff', [0.04, 0.02, 0.08]), sph(0.03, '#ffffff', [-0.04, 0.02, 0.08]),
  ]);
  const catTailGeo = merge([tube([0, 0, 0], [0, 0.12, -0.1], 0.02, '#ffffff', 4), tube([0, 0.12, -0.1], [0, 0.26, -0.08], 0.018, '#ffffff', 4)]);
  const CAT_COL = ['#e08838', '#2a2a2e', '#8c8a86', '#efe9df'].map(c => new THREE.Color(c));
  const cats = pick(frontage(0, 4).filter(c => c.px !== null), ctx.LITE ? 2 : 3, 300, [-120, 860]).map((c, i) => ({ x: c.px - c.nx * 0.02, z: c.pz - c.nz * 0.02, y: 1.62, yaw: Math.atan2(c.nx, c.nz), hy: 0, col: CAT_COL[i % 4], ph: rr(0, 9), arch: 0 }));
  if (pastureOk) cats.push({ x: PX0, z: PZ0, y: 1.27, yaw: PI, hy: 0, col: CAT_COL[3], ph: 2, arch: 0 }); // on the corner post, watching the road
  const pCat = pool(catGeo, Math.max(1, cats.length), { tint: true }), pCatTail = pool(catTailGeo, Math.max(1, cats.length), { tint: true, shadow: false });

  // ======================================================================================================
  // BABCIE: grannies on benches by their wickets; they wave at polite drivers and shake a fist at drifters
  // ======================================================================================================
  const DRESS = '#2c3e66', CARDI = '#7d4b52', SCARF = '#c23b3b', WOOD = '#8a6a44';
  const babGeo = merge([
    box(1.5, 0.06, 0.42, WOOD, [0, 0.45, 0]), box(1.5, 0.12, 0.04, WOOD, [0, 0.68, -0.2], [-0.12, 0, 0]), box(1.5, 0.12, 0.04, WOOD, [0, 0.86, -0.22], [-0.12, 0, 0]),
    box(0.1, 0.45, 0.4, '#8f8d88', [0.62, 0.225, -0.02]), box(0.1, 0.45, 0.4, '#8f8d88', [-0.62, 0.225, -0.02]),
    sph(0.2, DRESS, [-0.25, 0.56, -0.02], [1.1, 0.65, 1.2]), box(0.34, 0.13, 0.42, DRESS, [-0.25, 0.53, 0.15]),
    cyl(0.05, 0.045, 0.44, '#6b5545', [-0.33, 0.25, 0.34], 0, 6), cyl(0.05, 0.045, 0.44, '#6b5545', [-0.17, 0.25, 0.34], 0, 6),
    box(0.1, 0.07, 0.17, '#222222', [-0.33, 0.035, 0.39]), box(0.1, 0.07, 0.17, '#222222', [-0.17, 0.035, 0.39]),
    sph(0.19, CARDI, [-0.25, 0.83, -0.04], [1, 1.25, 0.85]), tube([-0.42, 0.97, -0.04], [-0.33, 0.62, 0.2], 0.05, CARDI), sph(0.042, SKIN, [-0.31, 0.6, 0.22]),
    sph(0.11, SKIN, [-0.25, 1.14, 0]), sph(0.118, SCARF, [-0.25, 1.17, -0.035]), sph(0.032, SCARF, [-0.25, 1.03, 0.07]),
    box(0.13, 0.03, 0.012, '#333333', [-0.25, 1.15, 0.105]), sph(0.02, '#dba184', [-0.25, 1.12, 0.11]),
    tube([0.12, 0.0, 0.38], [0.02, 0.86, 0.12], 0.016, '#4a3020'), box(0.24, 0.17, 0.09, '#3a2a20', [0.32, 0.565, -0.06]),
  ]);
  const babArmGeo = merge([tube([0, 0, 0], [0, -0.4, 0], 0.05, CARDI), sph(0.045, SKIN, [0, -0.44, 0])]); // pivot = right shoulder
  const benchOk = c => { const x = c.x + c.nx * 1.0 + c.ax * 1.8, z = c.z + c.nz * 1.0 + c.az * 1.8; return roadD(x, z) > 0.5 && clearOf(x, z, 0.8); };
  const babs = pick(frontage(2), 3, 300, [44, 780], benchOk).map(c => {
    const x = c.x + c.nx * 1.0 + c.ax * 1.8, z = c.z + c.nz * 1.0 + c.az * 1.8, yaw = Math.atan2(c.nx, c.nz);
    world.addCircle(x + Math.cos(yaw) * 0.45, z - Math.sin(yaw) * 0.45, 0.35); world.addCircle(x - Math.cos(yaw) * 0.45, z + Math.sin(yaw) * 0.45, 0.35);
    return { x, z, yaw, mood: 0, t: 0, a: 0.6, bubble: null, bt: 0 };
  });
  const pBab = pool(babGeo, Math.max(1, babs.length)), pBabArm = pool(babArmGeo, Math.max(1, babs.length));
  const bubbleTex = txt => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 160; const g = c.getContext('2d');
    g.fillStyle = '#fffdf6'; g.strokeStyle = '#222'; g.lineWidth = 6;
    g.beginPath(); g.roundRect(8, 8, 496, 112, 40); g.moveTo(230, 118); g.lineTo(256, 154); g.lineTo(280, 118); g.fill(); g.stroke();
    g.fillStyle = '#fffdf6'; g.fillRect(234, 112, 44, 10);
    g.fillStyle = '#1a1a1a'; g.font = '900 54px "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 256, 66, 470);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  const ANGRY = ['Łobuzie!', 'Ja ci dam!', 'Policję wezwę!', 'Zwolnij, smarkaczu!', 'Powiem twojej matce!', 'Za moich czasów…!'].map(bubbleTex);
  const NICE = ['Dzień dobry!', 'Szerokiej drogi!', 'Jaki ładny samochód!'].map(bubbleTex);
  for (const b of babs) { b.bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: NICE[0], transparent: true, depthWrite: false })); b.bubble.scale.set(2.4, 0.75, 1); b.bubble.visible = false; b.bubble.renderOrder = 3; scene.add(b.bubble); }

  // ---------------- events ----------------
  let hornT = -9, T = 0;
  ctx.on('reset', () => { for (const d of dogs) if (d.st === 1) { d.st = 2; d.t = 0; } });

  // ---------------- per frame ----------------
  const col = new THREE.Color();
  function update(dt0) {
    const car = ctx.car; if (!car) return;
    const dt = ctx.pause ? 0 : Math.min(dt0, 0.05); T += dt;
    const cam = camera.position, live = ctx.mode === 'drive' && !ctx.pause, cs = Math.sin(car.yaw), cc = Math.cos(car.yaw);
    const honk = T - hornT < 0.6, drifting = ctx.drift.active && car.speed > 8;
    for (const m of pools) m.count = 0;
    const nearCam = (x, z, r = FAR) => (x - cam.x) ** 2 + (z - cam.z) ** 2 < r * r;
    const carD2 = (x, z) => (x - car.x) ** 2 + (z - car.z) ** 2;
    // distance from a point to the car's centre line (the car collides as circles along it, like car.js)
    const carHalf = car.model.length / 2 - car.model.width / 2;
    const carLineD = (x, z) => { const o = Math.max(-carHalf, Math.min(carHalf, (x - car.x) * cs + (z - car.z) * cc)); return Math.hypot(x - car.x - cs * o, z - car.z - cc * o) - car.model.width / 2; };

    // ---- storks ----
    for (const n of nests) if (nearCam(n.x, n.z, FAR_HI)) put(pNest, M(mB, n.x, 0, n.z, n.yaw));
    for (const s of storks) {
      const n = s.n;
      if ((s.next -= dt) < 0 || (honk && s.clack <= 0 && carD2(n.x, n.z) < 80 * 80)) { s.clack = 1.8; s.next = rr(10, 25); if (s.ox <= 0) SND.clatter(n.x, n.z); }
      if (!nearCam(n.x, n.z, FAR_HI)) { s.clack = Math.max(0, s.clack - dt); continue; }
      s.clack = Math.max(0, s.clack - dt);
      const ox = Math.cos(n.yaw) * s.ox, oz = -Math.sin(n.yaw) * s.ox;
      M(mB, n.x + ox, NEST_Y - 0.08, n.z + oz, s.yaw, 0, 0, 1.25); put(pStork, mB);
      const k = Math.min(1, s.clack * 3, (1.8 - s.clack) * 6), pr = Math.max(0, Math.sin(T * 0.4 + s.preen)) ** 8; // clatter: head thrown back; preening: head down
      child(pStorkHead, mB, 0, 0.88, 0.2, -1.35 * k + Math.sin(T * 40) * 0.12 * k + pr * 1.1 + Math.sin(T * 1.3 + s.preen) * 0.06, Math.sin(T * 0.7 + s.preen) * 0.4 * (1 - k), 0);
    }
    for (const f of flyers) {
      f.a += f.w / f.R * dt; f.ph += dt;
      const x = f.cx + Math.cos(f.a) * f.R, z = f.cz + Math.sin(f.a) * f.R, y = f.y + Math.sin(T * 0.3 + f.ph) * 3;
      if (!nearCam(x, z, FAR_HI + 100)) continue;
      const yaw = Math.atan2(-Math.sin(f.a) * Math.sign(f.w), Math.cos(f.a) * Math.sign(f.w)), cyc2 = f.ph % 9; // flap for 3 s, glide for 6 s
      const flap = cyc2 < 3 ? Math.sin(f.ph * 2 * TAU) * 0.55 : 0.08;
      M(mB, x, y, z, yaw, -0.05, -0.28 * Math.sign(f.w), 1.2); put(pFly, mB);
      child(pFlyWing, mB, 0.12, 0.05, 0.05, 0, 0, flap); child(pFlyWing, mB, -0.12, 0.05, 0.05, 0, 0, PI - flap);
    }

    // ---- dogs ----
    for (const d of dogs) {
      const px = d.x, pz = d.z, dh2 = carD2(d.hx, d.hz);
      if (d.st === 0) {
        d.cool -= dt; d.spd = 0;
        if (live && d.cool <= 0 && dh2 < 16 * 16 && car.speed > 4) {
          d.st = 1; d.t = 0; d.n = 0; d.seg = 0; d.s = 0; trailPush(d, d.hx, d.hz); trailPush(d, car.x, car.z);
          ctx.flash('BUREK GONI!', '#ffb347'); SND.bark(d.x, d.z); d.jerk = 1;
        } else if (live && dh2 < 40 * 40 && (d.bark -= dt) < 0) { SND.bark(d.x, d.z); d.bark = rr(1.2, 3); d.jerk = 1; }
      } else if (d.st === 1) {
        d.t += dt;
        const lx = d.tx[d.n - 1], lz = d.tz[d.n - 1], cm = Math.hypot(car.x - lx, car.z - lz);
        if (cm > 25 || (cm > 1.5 && !trailPush(d, car.x, car.z))) { d.st = 2; d.t = 0; }
        const gap = d.tl[d.n - 1] - d.s + Math.hypot(car.x - d.tx[d.n - 1], car.z - d.tz[d.n - 1]);
        d.spd += (Math.max(0, Math.min(16, (gap - 3.2) * 3)) - d.spd) * (1 - Math.exp(-dt * 4));
        d.s = Math.min(d.s + d.spd * dt, d.tl[d.n - 1]); trailAt(d, d.s);
        if ((d.bark -= dt) < 0) { SND.bark(d.x, d.z); d.bark = rr(0.35, 0.8); d.jerk = 1; }
        if (d.s > 150 || d.t > 16 || gap > 60) { d.st = 2; d.t = 0; }
      } else if (d.st === 2) { // stops, barks after the car, then turns home
        d.t += dt; d.spd *= Math.exp(-dt * 5); d.s = Math.min(d.s + d.spd * dt, d.tl[d.n - 1]); trailAt(d, d.s);
        if ((d.bark -= dt) < 0) { SND.bark(d.x, d.z); d.bark = rr(0.4, 0.7); d.jerk = 1; }
        if (d.t > 1.8) d.st = 3;
      } else { // trots back along its own trail
        d.spd = 3.8; d.s -= d.spd * dt;
        if (d.s <= 0) { d.st = 0; d.cool = 25; d.x = d.hx; d.z = d.hz; d.spd = 0; } else trailAt(d, d.s);
      }
      const mx = d.x - px, mz = d.z - pz, mv = Math.hypot(mx, mz);
      const want = mv > 1e-3 ? Math.atan2(mx, mz) : d.st === 0 ? (dh2 < 40 * 40 && live ? Math.atan2(car.x - d.x, car.z - d.z) : d.hyaw) : d.st === 2 ? Math.atan2(car.x - d.x, car.z - d.z) : d.yaw;
      d.yaw += angDiff(want, d.yaw) * (1 - Math.exp(-dt * (d.st ? 10 : 4)));
      d.npc.x = d.x; d.npc.z = d.z; d.npc.vx = dt ? mx / dt : 0; d.npc.vz = dt ? mz / dt : 0;
      d.jerk = Math.max(0, d.jerk - dt * 6);
      if (!nearCam(d.x, d.z)) continue;
      const sp = d.spd; d.ph += dt * (sp > 0.3 ? (sp > 6 ? 2.2 + sp * 0.12 : 2.6) * TAU : 0);
      if (d.st === 0 || sp < 0.3) { // sitting (or standing after a chase)
        const sit = d.st === 0;
        M(mB, d.x, 0, d.z, d.yaw, sit ? -0.5 - d.jerk * 0.15 : -d.jerk * 0.15); put(pDog, mB);
        for (const [hx, hz] of [[0.09, 0.2], [-0.09, 0.2]]) child(pDogLeg, mB, hx, 0.42, hz, sit ? 0.5 : 0, 0, 0);
        for (const [hx, hz] of [[0.09, -0.2], [-0.09, -0.2]]) child(pDogLeg, mB, hx, 0.42, hz, sit ? -1.05 : 0, 0, 0);
      } else if (sp > 6) { // gallop
        const ph = d.ph; M(mB, d.x, Math.abs(Math.sin(ph)) * 0.08, d.z, d.yaw, Math.sin(ph) * 0.12); put(pDog, mB);
        child(pDogLeg, mB, 0.09, 0.42, 0.2, Math.sin(ph) * 0.9, 0, 0); child(pDogLeg, mB, -0.09, 0.42, 0.2, Math.sin(ph + 0.3) * 0.9, 0, 0);
        child(pDogLeg, mB, 0.09, 0.42, -0.2, Math.sin(ph + 2.4) * 0.9, 0, 0); child(pDogLeg, mB, -0.09, 0.42, -0.2, Math.sin(ph + 2.7) * 0.9, 0, 0);
      } else { // trot: diagonal pairs
        const s1 = Math.sin(d.ph) * 0.5; M(mB, d.x, Math.abs(Math.sin(d.ph)) * 0.03, d.z, d.yaw); put(pDog, mB);
        child(pDogLeg, mB, 0.09, 0.42, 0.2, s1, 0, 0); child(pDogLeg, mB, -0.09, 0.42, -0.2, s1, 0, 0);
        child(pDogLeg, mB, -0.09, 0.42, 0.2, -s1, 0, 0); child(pDogLeg, mB, 0.09, 0.42, -0.2, -s1, 0, 0);
      }
    }

    // ---- Pan Zdzisław ----
    {
      const px = C.x, pz = C.z;
      if (C.st === 0) {
        const fx = Math.sin(C.yaw), fz = Math.cos(C.yaw);
        let want = 4.3, blocked = false;
        const ahead = (x, z, r) => { const rx = x - C.x, rz = z - C.z, along = rx * fx + rz * fz; return along > 0.5 && along < 7 + r && Math.abs(rx * fz - rz * fx) < 1.4 + r; };
        if (ahead(car.x, car.z, car.model.length / 2)) blocked = true;
        else for (const o of ctx.npcs) if (o !== C.npc && o.kind !== 'dog' && ahead(o.x, o.z, Math.min(o.r, 4))) { blocked = true; break; }
        if (blocked) { want = 0; if (live && (C.bell -= dt) < 0 && carD2(C.x, C.z) < 15 * 15) { SND.bell(C.x, C.z); C.bell = 2; } }
        C.spd += (want - C.spd) * (1 - Math.exp(-dt * (blocked ? 5 : 1.2)));
        C.s += C.spd * dt;
        if (C.s >= C.tl[C.n - 1]) { if (!route(C.node)) spawnCyclist(); }
        trailAt(C, C.s);
        const mx = C.x - px, mz = C.z - pz, mv = Math.hypot(mx, mz);
        if (mv > 1e-4) { const dy = angDiff(Math.atan2(mx, mz), C.yaw); C.yaw += dy * (1 - Math.exp(-dt * 5)); C.roll += (-dy * 2 - C.roll) * (1 - Math.exp(-dt * 4)); }
        C.ph += dt * C.spd * 1.25;
        C.npc.vx = dt ? mx / dt : 0; C.npc.vz = dt ? mz / dt : 0;
        // hit by the player
        const rvx = car.vx - C.npc.vx, rvz = car.vz - C.npc.vz;
        if (live && carLineD(C.x, C.z) < 0.45 && Math.hypot(rvx, rvz) > 3) {
          C.st = 1; C.t = 0;
          const r = world.roadAt(C.x, C.z), np = world.nearestRoad(C.x, C.z);
          let nx = C.x - (np ? np.x : C.x), nz = C.z - (np ? np.z : C.z); const nl = Math.hypot(nx, nz);
          if (nl < 0.3) { nx = Math.cos(car.yaw); nz = -Math.sin(car.yaw); } else { nx /= nl; nz /= nl; }
          const off = (r ? r.road.w / 2 : 3) + 2.8, gx = (np ? np.x : C.x) + nx * off, gz = (np ? np.z : C.z) + nz * off; // the ditch beside the road
          C.vx = (gx - C.x) / 1.0 + car.vx * 0.12; C.vz = (gz - C.z) / 1.0 + car.vz * 0.12; C.vy = 4.9;
          car.vx *= 0.93; car.vz *= 0.93;
          ctx.audio.hit?.(5); SND.bell(C.x, C.z);
          ctx.addPoints(-500, 'PAN ZDZISŁAW W ROWIE!  −500', '#ff6a5a');
          C.npc.vx = C.npc.vz = 0;
        }
      } else if (C.st === 1) { // flying head over heels into the ditch
        C.t += dt; C.x += C.vx * dt; C.z += C.vz * dt; C.vy -= 9.8 * dt; C.y += C.vy * dt; C.pitch += dt * 9; C.roll += dt * 2;
        if (C.y <= -0.35 && C.t > 0.3) { C.st = 2; C.t = 0; C.y = -0.35; C.pitch = PI * 0.93; C.roll = 0.25; } // legs up out of the ditch
      } else if (C.st === 2) {
        C.t += dt;
        if (C.t > 4 && C.t < 5 && Math.floor(C.t * 8) !== Math.floor((C.t - dt) * 8) && Math.floor(C.t * 8) % 2) C.pitch = PI * 0.93 + 0.06; else if (C.t > 4) C.pitch = PI * 0.93; // kicks his legs
        if ((C.t > 14 && !nearCam(C.x, C.z, 90)) || C.t > 45) spawnCyclist();
      }
      C.npc.x = C.x; C.npc.z = C.z;
      cyc.visible = nearCam(C.x, C.z);
      if (cyc.visible) { // tumbles about his belly, not the ground point: upside down = head in the ditch, wheels up
        cyc.position.set(C.x, C.y + (C.st ? 0.8 * (1 - Math.cos(C.pitch)) : 0), C.z);
        cyc.rotation.set(C.st ? C.pitch : 0, C.yaw, C.st ? C.roll : C.roll + Math.sin(T * 1.7) * 0.03);
        if (C.st === 0) pedal(C.ph);
      }
    }

    // ---- hens and geese ----
    yards.forEach((y, yi) => { yardSnd[yi] -= dt; });
    for (const list of [hens, geese]) for (const b of list) {
      if (!nearCam(b.hx, b.hz, FAR + 40)) continue;
      const dc2 = carD2(b.x, b.z), yi = 0;
      if (b.y > 0 || b.vy > 0) { // launched by the car: cartoon arc, then lands and runs
        b.x += b.vx * dt; b.z += b.vz * dt; b.vy -= 14 * dt; b.y += b.vy * dt; b.spin += dt * 12;
        if (b.y <= 0) { b.y = 0; b.vy = 0; b.spin = 0; b.panic = 1.5; if (world.inBuilding(b.x, b.z)) { b.x = b.hx; b.z = b.hz; } }
      } else {
        if (live && car.speed > 3 && carLineD(b.x, b.z) < 0.25) { // thump: feathers fly, bird is fine
          b.vy = 7; b.vx = car.vx * 0.5 + (b.x - car.x) * 2; b.vz = car.vz * 0.5 + (b.z - car.z) * 2; b.y = 0.01;
          for (let k = 0; k < 4; k++) ctx.smoke.emit(b.x, 0.5, b.z, rr(-2, 2), rr(-2, 2), 0.35);
          SND.cluck(b.x, b.z); continue;
        }
        const scare = live && ((dc2 < 13 * 13 && car.speed > 2) || (honk && dc2 < 30 * 30));
        if (b.goose && live && dc2 < 16 * 16 && car.speed < 6 && !scare) { b.charge = 1; } // geese go for slow cars
        if (scare && b.panic <= 0 && !(b.goose && b.charge > 0)) {
          const a = Math.atan2(b.x - car.x, b.z - car.z) + rr(-0.7, 0.7), s = b.goose ? 3 : rr(4, 5.5);
          b.vx = Math.sin(a) * s; b.vz = Math.cos(a) * s; b.panic = rr(1.4, 2.4);
          if (yardSnd[0] < 0) { (b.goose ? SND.honk : SND.cluck)(b.x, b.z); yardSnd[0] = 1.5; }
        }
        let sx = 0, sz = 0;
        if (b.goose && b.charge > 0) {
          b.charge -= dt * 0.4; const a = Math.atan2(car.x - b.x, car.z - b.z);
          if (dc2 > 3 * 3 && Math.hypot(b.x - b.hx, b.z - b.hz) < 22) { sx = Math.sin(a) * 2.6; sz = Math.cos(a) * 2.6; }
          b.yaw += angDiff(a, b.yaw) * (1 - Math.exp(-dt * 6));
          if (yardSnd[0] < 0 && live) { SND.honk(b.x, b.z); yardSnd[0] = rr(1, 2); }
        } else if (b.panic > 0) { b.panic -= dt; sx = b.vx; sz = b.vz; }
        else if ((b.walk -= dt) < 0) { // peck around, drift back home
          b.walk = rr(1, 4); const hd = Math.hypot(b.hx - b.x, b.hz - b.z), a = hd > 6 ? Math.atan2(b.hx - b.x, b.hz - b.z) + rr(-0.5, 0.5) : rr(0, TAU);
          b.vx = Math.sin(a) * 0.45; b.vz = Math.cos(a) * 0.45; if (rnd() < 0.4) b.vx = b.vz = 0;
        } else { sx = b.vx; sz = b.vz; }
        const nx = b.x + sx * dt, nz = b.z + sz * dt;
        if (Math.hypot(nx - b.hx, nz - b.hz) < 24 && !world.inBuilding(nx, nz)) { b.x = nx; b.z = nz; } else { b.vx = -b.vx; b.vz = -b.vz; b.panic = Math.min(b.panic, 0.3); }
        if (sx || sz) b.yaw += angDiff(Math.atan2(sx, sz), b.yaw) * (1 - Math.exp(-dt * 8));
      }
      if (!nearCam(b.x, b.z)) continue;
      b.ph += dt;
      const run = b.panic > 0 || b.charge > 0, peck = !run && b.vx === 0 ? Math.max(0, Math.sin(b.ph * 3 + b.hx)) ** 4 * 0.7 : 0;
      M(mB, b.x, b.y + (run ? Math.abs(Math.sin(b.ph * 16)) * 0.08 : 0), b.z, b.yaw, (b.goose && b.charge > 0 ? 0.25 : peck) - b.spin, run ? Math.sin(b.ph * 16) * 0.15 : 0, b.goose ? 1.1 : 1.15);
      if (b.goose) put(pGoose, mB); else put(pHen, mB, b.col);
    }

    // ---- crows & pigeons ----
    for (const f of flock) {
      const near = nearCam(f.x, f.z, FAR + 60);
      if (!near && f.st) { f.st = 0; for (const b of f.birds) { b.x = b.hx; b.z = b.hz; b.y = 0; b.vx = b.vy = b.vz = 0; } }
      if (!near) continue;
      const dc2 = carD2(f.x, f.z), R = f.crow ? 45 : 22;
      if (f.st !== 1 && live && ((dc2 < R * R && car.speed > 1.5) || (honk && dc2 < 70 * 70))) {
        f.st = 1; f.t = 0; (f.crow ? SND.caw : SND.flutter)(f.x, f.z);
        for (const b of f.birds) { const a = Math.atan2(b.x - car.x, b.z - car.z) + rr(-0.6, 0.6); b.vx = Math.sin(a) * rr(3, 5); b.vz = Math.cos(a) * rr(3, 5); b.vy = rr(4, 6.5); }
      } else if (f.st === 1 && (f.t += dt) > 16 && dc2 > 60 * 60) f.st = 2;
      let down = 0;
      for (let i = 0; i < f.birds.length; i++) {
        const b = f.birds[i];
        if (f.st === 0) { b.ph += dt; if (Math.sin(b.ph * 0.7 + i) > 0.97) b.yaw += dt * 3; }
        else {
          let tx, ty, tz;
          if (f.st === 1) { const a = T * 0.45 + b.o; tx = f.x + Math.cos(a) * b.R; tz = f.z + Math.sin(a) * b.R; ty = b.alt + Math.sin(T + i) * 1.5; }
          else { tx = b.hx; tz = b.hz; ty = 0; }
          const k = f.st === 2 ? 1.6 : 1.1;
          b.vx += ((tx - b.x) * k * 0.5 - b.vx * 0.9) * dt * 2; b.vy += ((ty - b.y) * k * 0.6 - b.vy * 1.2) * dt * 2; b.vz += ((tz - b.z) * k * 0.5 - b.vz * 0.9) * dt * 2;
          const sp = Math.hypot(b.vx, b.vz), mx = Math.max(1, f.st === 2 ? 6 : 9); if (sp > mx) { b.vx *= mx / sp; b.vz *= mx / sp; }
          b.x += b.vx * dt; b.y = Math.max(0, b.y + b.vy * dt); b.z += b.vz * dt;
          if (sp > 0.3) b.yaw = Math.atan2(b.vx, b.vz);
          b.ph += dt;
          if (f.st === 2 && Math.hypot(b.x - b.hx, b.z - b.hz) < 0.4 && b.y < 0.15) { b.x = b.hx; b.z = b.hz; b.y = 0; b.vx = b.vy = b.vz = 0; down++; }
        }
        if (!nearCam(b.x, b.z)) continue;
        const air = b.y > 0.05, pk = air ? 0 : Math.max(0, Math.sin(b.ph * 4 + i * 1.7)) ** 6 * 0.6;
        M(mB, b.x, b.y, b.z, b.yaw, air ? -0.1 : pk, 0, f.crow ? 1.25 : 1); put(pBird, mB, f.col);
        const w = air ? Math.sin(b.ph * 22 + i) * 0.8 : -0.15; // folded on the ground
        child(pBirdWing, mB, 0.05, 0.14, 0.02, 0, air ? 0 : -0.25, air ? w : -0.1, f.col); child(pBirdWing, mB, -0.05, 0.14, 0.02, 0, air ? 0 : 0.25, PI - (air ? w : -0.1), f.col);
      }
      if (f.st === 2 && down === f.birds.length) f.st = 0;
    }

    // ---- cows ----
    if (cows.length && nearCam(pcx, pcz, FAR + 60)) {
      const carIn = car.x > PX0 - 25 && car.x < PX1 + 25 && car.z > PZ0 - 25 && car.z < PZ1 + 25;
      for (const c of cows) {
        const dc2 = carD2(c.x, c.z);
        if ((c.moo -= dt) < 0 || (live && c.moo < 25 && (honk || drifting) && dc2 < 60 * 60)) { c.moo = rr(25, 50); SND.moo(c.x, c.z); }
        if (c.st === 0) { if ((c.t -= dt) < 0) { c.st = 1; c.tx = rr(PX0 + 3, PX1 - 3); c.tz = rr(PZ0 + 3, PZ1 - 3); } }
        else {
          const dx = c.tx - c.x, dz = c.tz - c.z, l = Math.hypot(dx, dz);
          if (l < 0.4) { c.st = 0; c.t = rr(6, 18); } else {
            const a = Math.atan2(dx, dz); c.yaw += angDiff(a, c.yaw) * (1 - Math.exp(-dt * 1.5));
            if (Math.abs(angDiff(a, c.yaw)) < 0.5) { c.x += Math.sin(c.yaw) * 0.45 * dt; c.z += Math.cos(c.yaw) * 0.45 * dt; }
          }
        }
        for (const o of cows) if (o !== c) { const dx = c.x - o.x, dz = c.z - o.z, d = Math.hypot(dx, dz); if (d < 2.6 && d > 1e-3) { c.x += dx / d * (2.6 - d) * 0.5; c.z += dz / d * (2.6 - d) * 0.5; } }
        c.x = Math.max(PX0 + 1.4, Math.min(PX1 - 1.4, c.x)); c.z = Math.max(PZ0 + 1.4, Math.min(PZ1 - 1.4, c.z));
        // head: grazing, or staring at the car
        const look = carIn && dc2 < 35 * 35, rel = angDiff(Math.atan2(car.x - c.x, car.z - c.z), c.yaw);
        c.hp += ((look ? -0.1 : c.st === 0 ? 1.0 + Math.sin(T * 2 + c.sw) * 0.08 : 0.2) - c.hp) * (1 - Math.exp(-dt * 2));
        c.hy += ((look ? Math.max(-0.9, Math.min(0.9, rel)) : 0) - c.hy) * (1 - Math.exp(-dt * 2));
        if (!nearCam(c.x, c.z)) continue;
        M(mB, c.x, 0, c.z, c.yaw, 0, Math.sin(T * 0.9 + c.sw) * 0.015); put(pCow, mB);
        child(pCowHead, mB, 0, 1.28, 0.78, c.hp, c.hy, 0);
      }
    }

    // ---- cats ----
    for (const k of cats) {
      if (!nearCam(k.x, k.z)) continue;
      const dc2 = carD2(k.x, k.z), watch = dc2 < 30 * 30;
      k.hy += ((watch ? angDiff(Math.atan2(car.x - k.x, car.z - k.z), k.yaw) * 0.6 : 0) - k.hy) * (1 - Math.exp(-dt * 3));
      k.arch += ((dc2 < 9 * 9 && car.speed > 8 ? 1 : 0) - k.arch) * (1 - Math.exp(-dt * 8)); // fluffs up when a car roars past
      M(mB, k.x, k.y, k.z, k.yaw + k.hy, 0, 0, 1 + k.arch * 0.18); put(pCat, mB, k.col);
      child(pCatTail, mB, 0, 0.06, -0.12, 0.2 + k.arch * 0.6, 0, Math.sin(T * (watch ? 4 : 1.5) + k.ph) * 0.5, k.col);
    }

    // ---- babcie ----
    for (const b of babs) {
      const dc2 = carD2(b.x, b.z);
      if (live && (drifting || car.speed > 22 || honk) && dc2 < 40 * 40 && b.mood !== 2) { b.mood = 2; b.t = 5; b.bt = 3; b.bubble.material.map = ANGRY[(rnd() * ANGRY.length) | 0]; b.bubble.visible = true; }
      else if (live && b.mood === 0 && dc2 < 28 * 28 && car.speed < 14 && car.speed > 1) { b.mood = 1; b.t = 3.5; if (rnd() < 0.5) { b.bt = 2.5; b.bubble.material.map = NICE[(rnd() * NICE.length) | 0]; b.bubble.visible = true; } }
      if (b.mood && (b.t -= dt) < 0) b.mood = dc2 < 28 * 28 ? -1 : 0; // -1: waved already, wait till the car leaves
      if (b.mood === -1 && dc2 > 40 * 40) b.mood = 0;
      if (b.bubble.visible && (b.bt -= dt) < 0) b.bubble.visible = false;
      if (!nearCam(b.x, b.z)) { b.bubble.visible = false; continue; }
      M(mB, b.x, 0, b.z, b.yaw); put(pBab, mB);
      let rx = -0.75, rz = 0.1; // hand resting on the lap
      if (b.mood === 1) { rx = -0.2; rz = 2.5 + Math.sin(T * 9) * 0.35; } // wave
      else if (b.mood === 2) { rx = -2.3 + Math.sin(T * 24) * 0.22; rz = 0.15; } // shake the fist
      b.a += (rx - b.a) * (1 - Math.exp(-dt * 10));
      child(pBabArm, mB, -0.08, 0.97, -0.04, b.a, 0, b.mood === 1 ? rz : 0.1);
      if (b.bubble.visible) b.bubble.position.set(b.x - Math.cos(b.yaw) * 0.25, 2.05, b.z + Math.sin(b.yaw) * 0.25);
    }

    for (const m of pools) if (m.count) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }

  function key(code, down) { if (down && code === 'KeyH' && ctx.mode === 'drive') hornT = T; }

  return { update, key, _dbg: { nests, storks, flyers, dogs, C, hens, geese, flock, cows, cats, babs, yards, pools, PASTURE, pastureOk } };
}
