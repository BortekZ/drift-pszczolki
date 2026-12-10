// Ruch na drogach: procedural Polish cars (hatchback, kombi, SUV, dostawczak), a red Ursus C-360 and a PKS bus
// driving on the RIGHT along ctx.roadnet. The Sketchfab models are 100k+ triangles each, so traffic is procedural:
// ~2-5k triangles per vehicle, drawn with 2 BatchedMeshes (paint with a per-car colour, trim with vertex colours incl.
// wheels) + instanced lamps + instanced blob shadows = 4 draw calls (+2 in the shadow pass) for all of it.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export async function init(ctx) {
  const { THREE, scene, camera } = ctx;
  const nodes = ctx.roadnet.nodes, SLOTS = 14, TARGET = ctx.LITE ? 9 : 12;
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---------------- geometry ----------------
  const C = h => new THREE.Color(h);
  const WHITE = C('#ffffff'), GLASS = C('#0b0f14'), PLAST = C('#1b1c1e'), BLACK = C('#0e0e0f'), PLATE = C('#e4e4e0'), EU = C('#1d3d9a'),
    GREY = C('#3a3c3f'), TYRE = C('#151515'), CHROME = C('#b8babd');
  function prep(g, c) { // non-indexed, no uv, flat colour attribute (BatchedMesh needs identical attributes everywhere)
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv');
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  }
  const box = (arr, w, h, l, x, y, z, c) => arr.push(prep(new THREE.BoxGeometry(w, h, l).translate(x, y, z), c));
  // a box from (u1, v1) to (u2, v2) in the side view (u = along the car, v = up), at lateral x
  function bar(arr, u1, v1, u2, v2, x, wx, t, c) {
    const du = u2 - u1, dv = v2 - v1, l = Math.hypot(du, dv);
    arr.push(prep(new THREE.BoxGeometry(wx, t, l).rotateX(Math.atan2(-dv, du)).translate(x, (v1 + v2) / 2, (u1 + u2) / 2), c));
  }
  // side-view profile [[u, v], ...] (u = +front) extruded across the width, centred on x = 0
  function ext(arr, pts, width, c, bev = 0.04) {
    const s = new THREE.Shape();
    pts.forEach(([u, v], i) => i ? s.lineTo(-u, v) : s.moveTo(-u, v));
    const g = new THREE.ExtrudeGeometry(s, { depth: width - 2 * bev, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 4 });
    g.rotateY(Math.PI / 2).translate(-(width - 2 * bev) / 2, 0, 0);
    arr.push(prep(g, c));
  }
  function wheelGeo(R, w, rim, rimDark, lugs = 0) {
    const parts = [prep(new THREE.CylinderGeometry(R, R, w, 18).rotateZ(Math.PI / 2), TYRE)];
    const r = prep(new THREE.CylinderGeometry(R * 0.62, R * 0.62, w + 0.02, 10).rotateZ(Math.PI / 2), rim), col = r.attributes.color;
    for (let t = 0; t < col.count / 3; t += 2) for (let j = 0; j < 3; j++) col.setXYZ(t * 3 + j, rimDark.r, rimDark.g, rimDark.b); // spokes: the spin shows
    parts.push(r);
    for (let k = 0; k < lugs; k++) { const a = k / lugs * Math.PI * 2; parts.push(prep(new THREE.BoxGeometry(w * 0.92, 0.07, 0.13).translate(0, R, 0).rotateX(a), TYRE)); }
    return mergeGeometries(parts);
  }
  function lampsFor(L) { // 8 lamps: head x2, tail x2, front indicators, rear indicators. kind 0 head, 1 tail, 2 left ind, 3 right ind (left = +x)
    const out = [];
    for (const sx of [1, -1]) {
      out.push([0, sx * L.hx, L.hy, L.f, ...(L.hs || [0.32, 0.1])]);
      out.push([1, sx * L.tx, L.ty, L.r, ...(L.ts || [0.26, 0.12])]);
      out.push([sx > 0 ? 2 : 3, sx * L.ifx, L.ify ?? L.hy, L.iff ?? L.f - 0.03, 0.09, 0.08]);
      out.push([sx > 0 ? 2 : 3, sx * L.irx, L.iry ?? L.ty - 0.12, L.irr ?? L.r, 0.22, 0.05]);
    }
    return out;
  }

  // passenger cars from a side profile: body (paint), greenhouse (glass), pillars + roof (paint), bumpers, plates, mirrors
  function carType(s) {
    const P = [], T = [], ra = s.R + 0.07, al = Math.asin(Math.min(1, (s.sill - s.R) / ra));
    const low = [[-s.L / 2 + 0.05, s.sill]];
    for (const uw of [-s.wb / 2 + (s.wo || 0), s.wb / 2 + (s.wo || 0)])
      for (let k = 0; k <= 8; k++) { const a = Math.PI - al - (Math.PI - 2 * al) * k / 8; low.push([uw + ra * Math.cos(a), s.R + ra * Math.sin(a)]); }
    low.push([s.L / 2 - 0.05, s.sill], ...s.body);
    ext(P, low, s.W, WHITE, 0.05);
    const g = s.glass, gw = s.W * (s.gw || 0.88);
    ext(T, g, gw, GLASS, 0.02);
    if (!s.van) {
      for (const sx of [1, -1]) {
        bar(P, g[0][0], g[0][1], g[1][0], g[1][1] + 0.02, sx * (gw / 2 + 0.005), 0.04, 0.09, WHITE); // A
        bar(P, g[2][0], g[2][1] + 0.02, g[3][0], g[3][1], sx * (gw / 2 + 0.005), 0.04, 0.16, WHITE); // C
        const ub = g[1][0] + (g[2][0] - g[1][0]) * 0.36;
        bar(P, ub, g[0][1], ub, g[1][1] + 0.02, sx * (gw / 2 + 0.005), 0.04, 0.1, WHITE); // B
        box(P, 0.2, 0.1, 0.09, sx * (s.W / 2 + 0.06), g[0][1] + 0.06, g[0][0] - 0.2, WHITE); // mirror
      }
      bar(P, g[1][0] + 0.02, g[1][1] + 0.025, g[2][0] - 0.02, g[2][1] + 0.025, 0, gw + 0.06, 0.06, WHITE); // roof skin
    } else {
      box(T, 0.03, 1.55, 0.03, 0, 1.4, -s.L / 2 - 0.03, BLACK); // rear door gap
      box(T, 0.03, 1.45, 0.03, -s.W / 2 - 0.02, 1.35, -0.2, BLACK); // sliding door gap (right side)
      for (const sx of [1, -1]) box(T, 0.06, 0.24, 0.2, sx * (s.W / 2 + 0.08), 1.55, s.glass[1][0] - 0.1, BLACK); // mirrors
    }
    const f = s.L / 2, by = s.sill + 0.1;
    box(T, s.W + 0.03, 0.17, 0.14, 0, by, f - 0.04, PLAST); box(T, s.W + 0.03, 0.17, 0.14, 0, by, -f + 0.04, PLAST); // bumpers
    box(T, s.W * 0.46, 0.11, 0.05, 0, s.lamps.hy - 0.02, s.lamps.f, PLAST); // grille
    box(T, s.W * 0.88, 0.16, s.L * 0.72, 0, s.sill - 0.03, 0, BLACK); // underbody
    for (const [z, eu, y] of [[f + 0.06, -1, by + 0.02], [-f - 0.06, 1, s.plateR || by + 0.22]]) { // outside the 0.05 body bevel
      box(T, 0.52, 0.115, 0.02, 0, y, z, PLATE); box(T, 0.05, 0.115, 0.025, eu * 0.235, y, z, EU);
    }
    const tw = s.W / 2 - s.tyre / 2 - 0.04, wg = wheelGeo(s.R, s.tyre, CHROME, GREY);
    const wheels = [[tw, -1], [-tw, -1], [tw, 1], [-tw, 1]].map(([x, a]) => ({ x, y: s.R, z: a * s.wb / 2 + (s.wo || 0), R: s.R, front: a > 0, geo: wg }));
    return { ...s, P: mergeGeometries(P), T: mergeGeometries(T), wheels, lamps: lampsFor(s.lamps) };
  }

  const TYPES = {
    hatch: carType({ L: 3.98, W: 1.72, wb: 2.47, R: 0.31, tyre: 0.2, sill: 0.34, mass: 1150,
      body: [[2.02, 0.52], [2.0, 0.76], [1.6, 0.86], [0.82, 0.96], [-1.72, 1.0], [-1.96, 0.97], [-2.02, 0.58]],
      glass: [[0.84, 0.95], [-0.04, 1.42], [-1.45, 1.44], [-1.92, 0.99]],
      lamps: { f: 2.03, hy: 0.73, hx: 0.6, r: -2.0, ty: 0.86, tx: 0.7, ifx: 0.8, irx: 0.7 } }),
    kombi: carType({ L: 4.62, W: 1.8, wb: 2.68, R: 0.32, tyre: 0.21, sill: 0.35, mass: 1400,
      body: [[2.34, 0.52], [2.31, 0.76], [1.85, 0.86], [0.98, 0.98], [-2.1, 1.02], [-2.29, 0.99], [-2.33, 0.58]],
      glass: [[1.0, 0.96], [0.08, 1.43], [-1.95, 1.45], [-2.24, 1.0]],
      lamps: { f: 2.35, hy: 0.74, hx: 0.63, r: -2.33, ty: 0.88, tx: 0.73, ifx: 0.84, irx: 0.73 } }),
    suv: carType({ L: 4.24, W: 1.82, wb: 2.6, R: 0.35, tyre: 0.22, sill: 0.44, mass: 1450,
      body: [[2.14, 0.64], [2.11, 0.88], [1.62, 1.0], [0.82, 1.1], [-1.86, 1.12], [-2.08, 1.08], [-2.14, 0.7]],
      glass: [[0.85, 1.08], [0.02, 1.57], [-1.55, 1.59], [-2.0, 1.12]],
      lamps: { f: 2.14, hy: 0.86, hx: 0.64, r: -2.12, ty: 1.0, tx: 0.74, ifx: 0.85, irx: 0.74 } }),
    van: carType({ L: 5.41, W: 2.02, wb: 3.45, R: 0.36, tyre: 0.22, sill: 0.46, mass: 2300, van: true, gw: 1.025, plateR: 0.75,
      body: [[2.75, 0.64], [2.72, 0.9], [2.35, 1.12], [1.98, 1.2], [1.38, 2.15], [1.1, 2.45], [-2.7, 2.47], [-2.73, 0.6]],
      glass: [[2.06, 1.19], [1.46, 2.13], [0.85, 2.13], [0.85, 1.22]],
      lamps: { f: 2.75, hy: 0.95, hx: 0.72, r: -2.75, ty: 1.15, tx: 0.88, ts: [0.18, 0.4], ifx: 0.92, irx: 0.88, iry: 0.85, hs: [0.36, 0.14] } }),
  };
  { // PKS bus (Autosan-like): cream body, yellow band, window band, LED destination sign
    const L = 10.6, W = 2.5, R = 0.5, P = [], T = [], sill = 0.6, ra = R + 0.07, al = Math.asin((sill - R) / ra);
    const low = [[-L / 2 + 0.05, sill]];
    for (const uw of [-2.4, 3.3]) for (let k = 0; k <= 8; k++) { const a = Math.PI - al - (Math.PI - 2 * al) * k / 8; low.push([uw + ra * Math.cos(a), R + ra * Math.sin(a)]); }
    low.push([L / 2 - 0.05, sill], [5.33, 0.95], [5.3, 2.85], [5.08, 3.05], [-5.12, 3.05], [-5.3, 2.85], [-5.33, 0.62]);
    ext(P, low, W, WHITE, 0.05);
    box(T, W + 0.04, 0.34, 10.78, 0, 1.33, 0, C('#e3a614')); // yellow band
    box(T, W + 0.03, 1.02, 9.9, 0, 2.15, -0.28, GLASS); // side windows
    for (const u of [-4.3, -2.75, -1.2, 0.35, 1.9, 3.3]) box(P, W + 0.05, 1.02, 0.12, 0, 2.15, u, WHITE); // window pillars
    box(T, 2.2, 1.4, 0.05, 0, 1.98, 5.37, GLASS); box(T, 2.0, 0.8, 0.05, 0, 2.2, -5.38, GLASS);
    box(T, 0.04, 2.15, 0.85, -W / 2 - 0.03, 1.68, 4.45, GLASS); box(T, 0.04, 2.15, 0.85, -W / 2 - 0.03, 1.68, 0.0, GLASS); // doors (right side)
    box(T, W + 0.05, 0.3, 0.16, 0, 0.75, 5.36, PLAST); box(T, W + 0.05, 0.3, 0.16, 0, 0.75, -5.36, PLAST);
    box(T, W * 0.9, 0.2, 8.5, 0, 0.52, 0.4, BLACK);
    box(T, 2.0, 0.32, 0.04, 0, 2.8, 5.37, BLACK); // sign backing
    box(P, 1.4, 0.22, 1.8, 0, 3.15, 0.8, WHITE); // roof AC
    for (const sx of [1, -1]) box(T, 0.07, 0.4, 0.1, sx * 1.36, 2.45, 5.25, BLACK);
    box(T, 0.52, 0.115, 0.02, 0, 0.98, 5.45, PLATE); box(T, 0.52, 0.115, 0.02, 0, 0.98, -5.45, PLATE);
    const wg = wheelGeo(R, 0.3, C('#9a9c9e'), GREY);
    TYPES.bus = { L, W, R, mass: 11000, P: mergeGeometries(P), T: mergeGeometries(T),
      wheels: [[1, -2.4], [-1, -2.4], [1, 3.3], [-1, 3.3]].map(([sx, z]) => ({ x: sx * 1.02, y: R, z, R, front: z > 0, geo: wg })),
      lamps: lampsFor({ f: 5.39, hy: 0.85, hx: 0.9, hs: [0.36, 0.16], r: -5.39, ty: 1.15, tx: 1.08, ts: [0.2, 0.38], ifx: 1.14, irx: 1.08, iry: 1.5 }) };
  }
  { // Ursus C-360: red hood and fenders, safety cab, big lugged rear wheels
    const P = [], T = [], RED = WHITE, DK = C('#2a2a2a');
    box(P, 0.62, 0.56, 1.55, 0, 1.22, 0.72, RED); box(T, 0.56, 0.5, 0.04, 0, 1.2, 1.51, BLACK);
    for (let k = 0; k < 4; k++) box(T, 0.5, 0.03, 0.02, 0, 1.03 + k * 0.11, 1.535, CHROME);
    box(T, 0.48, 0.4, 2.3, 0, 0.72, 0.25, DK); box(T, 1.36, 0.1, 0.12, 0, 0.38, 1.15, DK); box(T, 1.4, 0.26, 0.32, 0, 0.68, -0.8, DK);
    box(P, 0.72, 0.34, 0.36, 0, 1.38, -0.2, RED);
    for (const sx of [1, -1]) {
      box(P, 0.44, 0.05, 1.3, sx * 0.83, 1.43, -0.8, RED); box(P, 0.44, 0.48, 0.05, sx * 0.83, 1.2, -0.15, RED); box(P, 0.04, 0.55, 1.3, sx * 0.6, 1.15, -0.8, RED);
      box(T, 0.05, 1.0, 0.05, sx * 0.56, 1.95, -0.2, DK); box(T, 0.05, 1.0, 0.05, sx * 0.56, 1.95, -1.3, DK);
    }
    box(T, 1.15, 0.05, 0.95, 0, 0.98, -0.85, DK); box(T, 0.46, 0.1, 0.42, 0, 1.28, -0.98, BLACK); box(T, 0.46, 0.38, 0.08, 0, 1.5, -1.2, BLACK);
    bar(T, 0.0, 1.3, -0.42, 1.62, 0, 0.06, 0.06, DK);
    T.push(prep(new THREE.TorusGeometry(0.19, 0.025, 6, 16).rotateX(Math.atan2(-0.6, -0.8)).translate(0, 1.64, -0.44), BLACK));
    T.push(prep(new THREE.CylinderGeometry(0.045, 0.045, 0.95, 8).translate(0.2, 1.95, 1.25), BLACK));
    box(P, 1.25, 0.07, 1.3, 0, 2.47, -0.75, RED); box(T, 0.3, 0.15, 0.3, 0, 0.62, -1.38, DK);
    const rimR = C('#a3201a'), rimD = C('#6e140f');
    const rear = wheelGeo(0.68, 0.36, rimR, rimD, 16), front = wheelGeo(0.38, 0.18, rimR, rimD, 10);
    TYPES.tractor = { L: 3.1, W: 2.02, mass: 2900, P: mergeGeometries(P), T: mergeGeometries(T),
      wheels: [[0.83, -0.8, rear, 0.68], [-0.83, -0.8, rear, 0.68], [0.68, 1.15, front, 0.38], [-0.68, 1.15, front, 0.38]].map(([x, z, geo, R]) => ({ x, y: R, z, R, front: z > 0, geo })),
      lamps: lampsFor({ f: 1.55, hy: 1.32, hx: 0.24, hs: [0.15, 0.15], r: -1.47, ty: 1.38, tx: 0.92, ts: [0.1, 0.1], ifx: 0.58, ify: 1.9, iff: -0.16, irx: 0.78, iry: 1.38 }) };
  }
  const KINDS = Object.keys(TYPES);

  // ---------------- render objects ----------------
  const geos = KINDS.flatMap(k => [TYPES[k].P, TYPES[k].T, ...new Set(TYPES[k].wheels.map(w => w.geo))]);
  const vcount = gs => gs.reduce((a, g) => a + g.attributes.position.count, 0);
  const paintMat = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.45 });
  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15 });
  const paint = new THREE.BatchedMesh(SLOTS, vcount(KINDS.map(k => TYPES[k].P)), 0, paintMat);
  const trim = new THREE.BatchedMesh(SLOTS * 5, vcount(geos) - vcount(KINDS.map(k => TYPES[k].P)), 0, trimMat);
  for (const k of KINDS) {
    const t = TYPES[k];
    t.pg = paint.addGeometry(t.P); t.tg = trim.addGeometry(t.T);
    const wg = new Map(); for (const w of t.wheels) { if (!wg.has(w.geo)) wg.set(w.geo, trim.addGeometry(w.geo)); w.g = wg.get(w.geo); }
    t.tris = (t.P.attributes.position.count + t.T.attributes.position.count + t.wheels.reduce((a, w) => a + w.geo.attributes.position.count, 0)) / 3;
    t.lampM = t.lamps.map(([, x, y, z, sx, sy]) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z + Math.sign(z) * 0.04), new THREE.Quaternion(), new THREE.Vector3(sx, sy, 0.06)));
    t.nc = Math.max(2, Math.ceil(t.L / (t.W * 0.9))); // collision circles along the body
  }
  for (const m of [paint, trim]) { m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; }
  const lampMat = new THREE.MeshBasicMaterial({ toneMapped: false }); // ACES would turn bright red into orange
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lampMat, SLOTS * 8);
  lamps.frustumCulled = false;
  const blobTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 4, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(0.6, 'rgba(0,0,0,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
  })();
  const blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), SLOTS);
  blobs.frustumCulled = false; blobs.renderOrder = 1;
  const sign = (() => { // LED destination board of the bus
    const c = document.createElement('canvas'); c.width = 512; c.height = 64; const x = c.getContext('2d');
    x.fillStyle = '#080604'; x.fillRect(0, 0, 512, 64); x.fillStyle = '#ffb21c'; x.font = 'bold 40px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('PSZCZÓŁKI – GDAŃSK', 256, 34);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.26), new THREE.MeshBasicMaterial({ map: t }));
    m.matrixAutoUpdate = false; m.visible = false; return m;
  })();
  const signLocal = new THREE.Matrix4().makeTranslation(0, 2.8, 5.395);
  const root = new THREE.Group(); root.name = 'traffic';
  root.add(paint, trim, lamps, blobs, sign); scene.add(root);

  const _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _l = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(),
    _p = new THREE.Vector3(), _s = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), ZERO = new THREE.Matrix4().makeScale(0, 0, 0), _c = new THREE.Color(), _dir = new THREE.Vector3();
  const slots = [];
  for (let i = 0; i < SLOTS; i++) {
    const t = TYPES.hatch, s = { i, used: false, paint: paint.addInstance(t.pg), trim: trim.addInstance(t.tg), wheel: t.wheels.map(w => trim.addInstance(w.g)) };
    paint.setVisibleAt(s.paint, false); trim.setVisibleAt(s.trim, false); s.wheel.forEach(id => trim.setVisibleAt(id, false));
    paint.setColorAt(s.paint, WHITE);
    for (let k = 0; k < 8; k++) { lamps.setMatrixAt(i * 8 + k, ZERO); lamps.setColorAt(i * 8 + k, WHITE); }
    blobs.setMatrixAt(i, ZERO);
    slots.push(s);
  }

  // ---------------- road segments + spatial grid (spawning / re-attaching after a crash) ----------------
  const segs = [], grid = new Map(), CELL = 50, key = (ix, iz) => (ix + 2000) * 4096 + iz + 2000;
  nodes.forEach((n, a) => { for (const e of n.e) if (a < e.to) segs.push({ a, b: e.to, road: e.road, l: e.l }); });
  for (const s of segs) {
    const A = nodes[s.a], B = nodes[s.b];
    for (let ix = Math.floor(Math.min(A.x, B.x) / CELL); ix <= Math.floor(Math.max(A.x, B.x) / CELL); ix++)
      for (let iz = Math.floor(Math.min(A.z, B.z) / CELL); iz <= Math.floor(Math.max(A.z, B.z) / CELL); iz++) {
        const k = key(ix, iz); let c = grid.get(k); if (!c) grid.set(k, c = []); c.push(s);
      }
  }
  const near = { seg: null, t: 0, d: 0 };
  function nearestSeg(x, z, R) {
    near.seg = null; near.d = R;
    for (let ix = Math.floor((x - R) / CELL); ix <= Math.floor((x + R) / CELL); ix++)
      for (let iz = Math.floor((z - R) / CELL); iz <= Math.floor((z + R) / CELL); iz++) {
        const c = grid.get(key(ix, iz)); if (!c) continue;
        for (const s of c) {
          const A = nodes[s.a], B = nodes[s.b], dx = B.x - A.x, dz = B.z - A.z, l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / l2)), d = Math.hypot(A.x + dx * t - x, A.z + dz * t - z);
          if (d < near.d) { near.d = d; near.seg = s; near.t = t; }
        }
      }
    return near.seg;
  }
  function edgeRoad(a, b) { for (const e of nodes[a].e) if (e.to === b) return e.road; return nodes[a].e[0].road; }
  const laneOff = r => Math.max(1.1, r.w / 4);
  const SPEED = { primary: 14.2, primary_link: 11, tertiary: 13, unclassified: 11.5, residential: 9.5, living_street: 5.6, service: 6.5 };
  const roadV = (v, r) => Math.min(v.vtop, (SPEED[r.t] || 8) * v.mul);
  // route choice weight by road type and vehicle kind
  function typeW(kind, t) {
    if (kind === 'bus') return t === 'primary' || t === 'tertiary' || t === 'primary_link' ? 1 : t === 'unclassified' ? 0.3 : 0.02;
    if (kind === 'tractor') return t === 'unclassified' || t === 'tertiary' ? 1 : t === 'service' ? 0.05 : 0.3;
    return t === 'service' ? 0.12 : t === 'living_street' ? 0.5 : 1;
  }

  // ---------------- vehicles ----------------
  const live = [], W8 = new Float64Array(16);
  const PAINTS = [['#a9adb2', 24], ['#15171a', 17], ['#e9e9e6', 17], ['#53575c', 12], ['#1b2a4c', 10], ['#8c1414', 9], ['#1f4a2c', 5], ['#7a6a55', 3], ['#2f5f8f', 3]];
  const PTOT = PAINTS.reduce((a, p) => a + p[1], 0);
  function pickPaint() { let r = Math.random() * PTOT; for (const [c, w] of PAINTS) if ((r -= w) < 0) return c; return PAINTS[0][0]; }

  function extend(v) { // append the next node: random weighted turn, U-turn at dead ends
    const p = v.path, cur = p[p.length - 1], prev = p[p.length - 2], N = nodes[cur], P = nodes[prev];
    const ax = N.x - P.x, az = N.z - P.z, al = Math.hypot(ax, az) || 1, car = ctx.car;
    // far from the player: prefer turns towards them, so the traffic keeps circulating where the player is
    const tx = car ? car.x - N.x : 0, tz = car ? car.z - N.z : 0, tl = Math.hypot(tx, tz) || 1, pull = tl > 150 ? 1.5 : 0;
    let tot = 0;
    for (let i = 0; i < N.e.length && i < 16; i++) {
      const e = N.e[i]; if (e.to === prev) { W8[i] = 0; continue; }
      const B = nodes[e.to], c = ((B.x - N.x) * ax + (B.z - N.z) * az) / (al * (e.l || 1));
      tot += W8[i] = (0.25 + (1 + c) * (1 + c)) * typeW(v.kind, e.road.t) * (1 + pull * Math.max(0, ((B.x - N.x) * tx + (B.z - N.z) * tz) / (tl * (e.l || 1))));
    }
    let nx = prev;
    if (tot > 0) { let r = Math.random() * tot; for (let i = 0; i < N.e.length && i < 16; i++) if ((r -= W8[i]) < 0 && W8[i] > 0) { nx = N.e[i].to; break; } }
    p.push(nx);
  }
  const pt = { x: 0, z: 0 };
  function pointAt(v, s) { // lane point at arc length s from the start of segment v.i
    let i = v.i;
    for (let g = 0; g < 60; g++) {
      if (i + 1 >= v.path.length) extend(v);
      const A = nodes[v.path[i]], B = nodes[v.path[i + 1]], dx = B.x - A.x, dz = B.z - A.z, l = Math.hypot(dx, dz) || 0.01;
      if (s <= l || g === 59) {
        const off = laneOff(edgeRoad(v.path[i], v.path[i + 1])) + v.shift;
        pt.x = A.x + (dx * s - dz * off) / l; pt.z = A.z + (dz * s + dx * off) / l; return pt;
      }
      s -= l; i++;
    }
    return pt;
  }
  const segLen = (v, i) => { if (i + 1 >= v.path.length) extend(v); const A = nodes[v.path[i]], B = nodes[v.path[i + 1]]; return Math.hypot(B.x - A.x, B.z - A.z) || 0.01; };

  function attach(v, seg, t, fwdX, fwdZ) { // put v on a segment, direction closest to (fwdX, fwdZ)
    const A = nodes[seg.a], B = nodes[seg.b], same = (B.x - A.x) * fwdX + (B.z - A.z) * fwdZ >= 0;
    v.path.length = 0; v.path.push(same ? seg.a : seg.b, same ? seg.b : seg.a);
    v.i = 0; v.s = (same ? t : 1 - t) * seg.l;
  }
  function spawn(seg, t, kind) {
    const slot = slots.find(s => !s.used); if (!slot) return null;
    const T = TYPES[kind], A = nodes[seg.a], B = nodes[seg.b], car = ctx.car;
    const toward = car ? (B.x - A.x) * (car.x - A.x) + (B.z - A.z) * (car.z - A.z) > 0 : true;
    const dir = (Math.random() < 0.7) === toward ? 1 : -1; // most spawn heading towards the player
    const v = { kind, T, slot, path: [], i: 0, s: 0, shift: 0, shiftT: 0, x: 0, z: 0, yaw: 0, v: 0, acc: 0, pitch: 0, roll: 0, yawRate: 0, steer: 0, dist: 0,
      mul: kind === 'bus' || kind === 'tractor' ? 1 : rnd(0.88, 1.12), vtop: kind === 'tractor' ? 5.6 : kind === 'bus' ? 13.5 : 20, aMax: kind === 'tractor' ? 0.8 : kind === 'bus' ? 1.0 : rnd(1.8, 2.6),
      kn: 0, kvx: 0, kvz: 0, kr: 0, hz: 0, angry: false, braking: false, ind: 0, blockT: 0, honkT: 0, honkCd: 2, stuck: 0, ghost: 0, dead: false, hidden: 0,
      pitchF: rnd(0.9, 1.15), npc: { x: 0, z: 0, r: T.L / 2, vx: 0, vz: 0, kind: kind === 'bus' || kind === 'tractor' ? kind : 'car' } };
    attach(v, seg, t, (B.x - A.x) * dir, (B.z - A.z) * dir);
    const p = pointAt(v, v.s); v.x = p.x; v.z = p.z;
    const q = pointAt(v, v.s + 3); v.yaw = Math.atan2(q.x - v.x, q.z - v.z);
    v.v = Math.min(roadV(v, seg.road), 9) * 0.8;
    slot.used = true; slot.v = v;
    paint.setGeometryIdAt(slot.paint, T.pg); trim.setGeometryIdAt(slot.trim, T.tg);
    T.wheels.forEach((w, k) => { trim.setGeometryIdAt(slot.wheel[k], w.g); trim.setVisibleAt(slot.wheel[k], true); });
    paint.setVisibleAt(slot.paint, true); trim.setVisibleAt(slot.trim, true);
    paint.setColorAt(slot.paint, _c.set(kind === 'tractor' ? '#a81d17' : kind === 'bus' ? '#efe9da' : kind === 'van' ? (Math.random() < 0.6 ? '#ecece8' : pickPaint()) : pickPaint()));
    live.push(v); ctx.npcs.push(v.npc);
    return v;
  }
  function despawn(v) {
    const s = v.slot; s.used = false; s.v = null;
    paint.setVisibleAt(s.paint, false); trim.setVisibleAt(s.trim, false); s.wheel.forEach(id => trim.setVisibleAt(id, false));
    for (let k = 0; k < 8; k++) lamps.setMatrixAt(s.i * 8 + k, ZERO);
    blobs.setMatrixAt(s.i, ZERO);
    lamps.instanceMatrix.needsUpdate = blobs.instanceMatrix.needsUpdate = true;
    live.splice(live.indexOf(v), 1);
    const j = ctx.npcs.indexOf(v.npc); if (j >= 0) ctx.npcs.splice(j, 1);
  }

  function inView(x, z, margin = 0.62) {
    camera.getWorldDirection(_dir);
    const dx = x - camera.position.x, dz = z - camera.position.z, d = Math.hypot(dx, dz) || 1;
    return (dx * _dir.x + dz * _dir.z) / d > margin * Math.hypot(_dir.x, _dir.z);
  }
  function trySpawn(car, force) {
    const b = ctx.world.bounds;
    for (let t = 0; t < 10; t++) {
      const a = Math.random() * Math.PI * 2, r = rnd(125, 300), seg = nearestSeg(car.x + Math.sin(a) * r, car.z + Math.cos(a) * r, 40);
      if (!seg) continue;
      const A = nodes[seg.a], B = nodes[seg.b], tt = near.t, x = A.x + (B.x - A.x) * tt, z = A.z + (B.z - A.z) * tt, d = Math.hypot(x - car.x, z - car.z);
      if (d < 120 || d > 350 || x < b.minX + 60 || x > b.maxX - 60 || z < b.minZ + 60 || z > b.maxZ - 60) continue;
      if (!force && d < 300 && inView(x, z)) continue;
      if (seg.road.t === 'service' && Math.random() < 0.8) continue;
      if (ctx.npcs.some(n => (n.x - x) ** 2 + (n.z - z) ** 2 < 900)) continue;
      const rt = seg.road.t, hasBus = live.some(v => v.kind === 'bus'), hasTr = live.some(v => v.kind === 'tractor');
      let kind;
      if (!hasBus && (rt === 'primary' || rt === 'tertiary') && Math.random() < 0.16) kind = 'bus';
      else if (!hasTr && (rt === 'unclassified' || rt === 'tertiary' || rt === 'residential') && Math.random() < 0.14) kind = 'tractor';
      else { const q = Math.random(); kind = q < 0.36 ? 'hatch' : q < 0.66 ? 'kombi' : q < 0.86 ? 'suv' : 'van'; }
      return spawn(seg, tt, kind);
    }
    return null;
  }

  // ---------------- sounds: horns + a tyre-roar loop for passing traffic ----------------
  const voices = new Set();
  const HORN = { car: [415, 523], bus: [196, 247], tractor: [330, 330] };
  function honk(v, long) {
    const A = ctx.audio, ac = A.ctx; if (!ac || A.muted) return;
    const d = Math.hypot(v.x - camera.position.x, v.z - camera.position.z), vol = 0.2 * Math.max(0, 1 - d / 160);
    if (vol < 0.01) return;
    const t = ac.currentTime, g = ac.createGain(), lp = ac.createBiquadFilter(), beeps = long ? [[0, 0.9]] : Math.random() < 0.5 ? [[0, 0.16], [0.24, 0.2]] : [[0, 0.3]];
    lp.type = 'lowpass'; lp.frequency.value = 1700; lp.connect(g); g.connect(A.master);
    g.gain.setValueAtTime(0, t);
    for (const [a, l] of beeps) { g.gain.setTargetAtTime(vol, t + a, 0.01); g.gain.setTargetAtTime(0, t + a + l, 0.02); }
    const end = t + beeps[beeps.length - 1][0] + beeps[beeps.length - 1][1] + 0.15, f = (HORN[v.npc.kind] || HORN.car), k = v.pitchF;
    for (const fq of f) {
      const o = ac.createOscillator(); o.type = 'square'; o.frequency.value = fq * k; o.connect(lp); o.start(t); o.stop(end);
      voices.add(o); o.onended = () => { voices.delete(o); o.disconnect(); };
    }
  }
  let roar = null;
  function sounds() {
    const A = ctx.audio; if (!A.ctx) return;
    if (!roar) {
      const ac = A.ctx, buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = buf.getChannelData(0);
      let b = 0; for (let i = 0; i < d.length; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = b * 6; } // brown-ish noise
      const src = ac.createBufferSource(), lp = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = buf; src.loop = true; lp.type = 'lowpass'; lp.frequency.value = 900; g.gain.value = 0;
      src.connect(lp); lp.connect(g); g.connect(A.master); src.start(); roar = { g, lp };
    }
    let s = 0;
    for (const v of live) {
      const d = Math.hypot(v.x - camera.position.x, v.z - camera.position.z), sp = v.kn > 0 ? Math.hypot(v.kvx, v.kvz) : v.v;
      if (d < 70) s += Math.min(1, sp / 13) * (1 - d / 70) ** 2 * (v.kind === 'bus' || v.kind === 'tractor' ? 1.6 : 1);
    }
    roar.g.gain.setTargetAtTime(enabled && !A.muted ? Math.min(0.5, s * 0.45) : 0, A.ctx.currentTime, 0.1);
  }

  // ---------------- driving ----------------
  let time = 0, enabled = true;
  function drive(v, dt, car) {
    const n = v.npc;
    if (v.kn > 0 || v.dead) { // knocked: sliding and spinning, tyres scrubbing
      v.kn -= dt;
      const sp = Math.hypot(v.kvx, v.kvz), ns = Math.max(0, sp - 7 * dt), k = sp > 0 ? ns / sp : 0;
      v.kvx *= k; v.kvz *= k; v.kr *= Math.exp(-2.2 * dt);
      const ox = v.x, oz = v.z;
      v.x += v.kvx * dt; v.z += v.kvz * dt; v.yaw += v.kr * dt;
      if (ctx.world.inBuilding(v.x, v.z)) { v.x = ox; v.z = oz; v.kvx *= -0.2; v.kvz *= -0.2; } // don't slide through houses v.dist += (v.kvx * Math.sin(v.yaw) + v.kvz * Math.cos(v.yaw)) * dt;
      v.braking = true; v.v = 0; v.pitch *= 0.9; v.roll *= 0.9;
      n.x = v.x; n.z = v.z; n.vx = v.kvx; n.vz = v.kvz;
      if (v.kn <= 0 && !v.dead && ns < 0.4 && Math.abs(v.kr) < 0.3) { // recover: back onto the nearest lane
        const seg = nearestSeg(v.x, v.z, 30);
        if (!seg) { v.dead = true; return; }
        attach(v, seg, near.t, Math.sin(v.yaw), Math.cos(v.yaw)); v.hz = 2.5; v.shift = 0;
        if (v.angry) { v.angry = false; honk(v, true); }
      }
      return;
    }
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), rx = -fz, rz = fx;
    // progress along the route (arc length), gently pulled to the projection on the current segment
    v.s += v.v * dt;
    for (let g = 0; g < 20; g++) { const l = segLen(v, v.i); if (v.s < l) break; v.s -= l; v.i++; }
    {
      const A = nodes[v.path[v.i]], B = nodes[v.path[v.i + 1]], dx = B.x - A.x, dz = B.z - A.z, l = Math.hypot(dx, dz) || 0.01;
      const sp = ((v.x - A.x) * dx + (v.z - A.z) * dz) / l, lat = Math.abs(((v.x - A.x) * dz - (v.z - A.z) * dx) / l);
      if (sp > 0 && sp < l && lat < 5) v.s += (sp - v.s) * Math.min(1, dt * 1.5);
    }
    if (v.i > 24) { v.path.copyWithin(0, v.i); v.path.length -= v.i; v.i = 0; }
    // overtaking shift (a parked / crashed obstacle): drive in the opposite lane for a while
    const road = edgeRoad(v.path[v.i], v.path[v.i + 1]), off = laneOff(road);
    if (v.shiftT > 0) v.shiftT -= dt;
    v.shift += ((v.shiftT > 0 ? -2 * off : 0) - v.shift) * Math.min(1, dt * 1.2);
    // steering: pure pursuit on a look-ahead point
    const L = Math.max(4.5, Math.min(13, 3.5 + v.v * 0.6)), p = pointAt(v, v.s + L);
    const dx = p.x - v.x, dz = p.z - v.z, lz = dx * fx + dz * fz, lx = dx * rx + dz * rz;
    const rMin = v.kind === 'bus' ? 9 : v.kind === 'tractor' ? 4 : 5.2;
    const kc = Math.max(-1 / rMin, Math.min(1 / rMin, 2 * lx / (lx * lx + lz * lz || 1)));
    // speed: road limit, corners and junctions ahead, the next road's limit
    let lim = roadV(v, road), d = segLen(v, v.i) - v.s, ind = 0;
    for (let k = v.i + 1; k < v.i + 14 && d < 70; k++) {
      if (k + 1 >= v.path.length) extend(v);
      const a = nodes[v.path[k - 1]], b = nodes[v.path[k]], c = nodes[v.path[k + 1]];
      const d1x = b.x - a.x, d1z = b.z - a.z, d2x = c.x - b.x, d2z = c.z - b.z, l1 = Math.hypot(d1x, d1z) || 0.01, l2 = Math.hypot(d2x, d2z) || 0.01;
      const th = v.path[k + 1] === v.path[k - 1] ? Math.PI : Math.acos(Math.max(-1, Math.min(1, (d1x * d2x + d1z * d2z) / (l1 * l2))));
      let vc = th < 0.12 ? 99 : 2.8 + 11 * (1 - th / Math.PI) ** 2.2;
      if (b.e.length >= 3) vc = Math.min(vc, 9.5);
      const nr = edgeRoad(v.path[k], v.path[k + 1]);
      lim = Math.min(lim, Math.sqrt(vc * vc + 4.4 * Math.max(0, d - 2)), Math.sqrt(roadV(v, nr) ** 2 + 4 * d));
      if (!ind && d < 38 && ((b.e.length >= 3 && th > 0.5) || th > 2.5)) ind = th > 2.5 ? 2 : (d1x * d2z - d1z * d2x > 0 ? 3 : 2);
      d += l2;
    }
    v.ind = ind;
    // keep distance to whatever is ahead in our lane (other AI from any module, the player)
    let blockV = 99, blocker = null, blockSp = 0;
    const halfW = v.T.W / 2;
    const look = (o, r, ovx, ovz, w) => {
      const ox = o.x - v.x, oz = o.z - v.z, along = ox * fx + oz * fz;
      if (along <= 0 || along > 45) return;
      if (Math.abs(ox * rx + oz * rz) > halfW + w) return;
      const ov = Math.max(0, ovx * fx + ovz * fz), g = along - v.T.L / 2 - r - 2.5 - 0.8 * v.v; // ~0.8 s time gap
      const allowed = Math.max(0, ov + (g > 0 ? Math.sqrt(5 * g) : 2 * g)); // brake to a stop at ~2.5 m (2.5 m/s² profile)
      if (allowed < blockV) { blockV = allowed; blocker = o; blockSp = Math.hypot(ovx, ovz); }
    };
    if (v.ghost > 0) v.ghost -= dt;
    else for (const o of ctx.npcs) if (o !== n) look(o, Math.min(o.r, 6), o.vx, o.vz, 0.95);
    const pw = (ctx.carModel?.width || 1.85) / 2;
    look(car, (ctx.carModel?.length || 4.5) / 2, car.vx, car.vz, pw);
    lim = Math.min(lim, blockV);
    // blocked by something standing still: honk at the player, then drive around it; give up on AI deadlocks
    if (blocker && v.v < 0.5 && blockSp < 0.4) {
      v.blockT += dt;
      if (blocker === car && ctx.mode === 'drive' && (v.honkCd -= dt) < 0 && v.blockT > 1.2) { honk(v, false); v.honkCd = rnd(3, 6); }
      if (v.blockT > 5 && v.shiftT <= 0 && v.kind !== 'bus') v.shiftT = 7;
      if (v.blockT > 16 && blocker !== car) { v.ghost = 4; v.blockT = 0; }
    } else { v.blockT = Math.max(0, v.blockT - dt); v.honkCd = Math.max(v.honkCd, 0.6); }
    // longitudinal
    const v0 = v.v;
    if (lim > v.v) v.v = Math.min(lim, v.v + v.aMax * dt * (v.v < 3 ? 1.2 : 1));
    else v.v = Math.max(lim, v.v - Math.min(7.5, 1.5 + (v.v - lim) * 2.5) * dt);
    v.braking = v.v < v0 - 0.4 * dt || v.v < 0.3;
    v.acc += ((v.v - v0) / dt - v.acc) * Math.min(1, dt * 6);
    v.yawRate = -kc * v.v;
    v.yaw += v.yawRate * dt;
    v.x += Math.sin(v.yaw) * v.v * dt; v.z += Math.cos(v.yaw) * v.v * dt; v.dist += v.v * dt;
    v.steer += (Math.atan(kc * 2.6) * -1 * (v.v > 0.05 ? 1 : 0) + (v.v > 0.05 ? 0 : v.steer) - v.steer) * Math.min(1, dt * 8);
    v.pitch += (THREE.MathUtils.clamp(-v.acc * 0.007, -0.03, 0.03) - v.pitch) * Math.min(1, dt * 5);
    v.roll += (THREE.MathUtils.clamp(v.yawRate * v.v * 0.006, -0.04, 0.04) - v.roll) * Math.min(1, dt * 5);
    n.x = v.x; n.z = v.z; n.vx = fx * v.v; n.vz = fz * v.v;
    v.stuck = v.v < 0.2 ? v.stuck + dt : 0;
  }

  // player <-> AI: circles along both bodies, mass-weighted impulse, the AI spins out
  function collide(car) {
    const PL = ctx.carModel?.length || 4.5, PW = ctx.carModel?.width || 1.85, pr = PW / 2, pfx = Math.sin(car.yaw), pfz = Math.cos(car.yaw);
    for (const v of live) {
      const T = v.T, lim = (PL + T.L) / 2 + 0.5;
      if ((car.x - v.x) ** 2 + (car.z - v.z) ** 2 > lim * lim) continue;
      const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), ra = T.W / 2;
      let pen = 0, nx = 0, nz = 0, cx = 0, cz = 0;
      for (let a = 0; a < T.nc; a++) {
        const oa = -T.L / 2 + ra + (T.L - 2 * ra) * a / (T.nc - 1), ax = v.x + fx * oa, az = v.z + fz * oa;
        for (let b = 0; b < 3; b++) {
          const ob = -PL / 2 + pr + (PL - 2 * pr) * b / 2, dx = car.x + pfx * ob - ax, dz = car.z + pfz * ob - az, d2 = dx * dx + dz * dz, rr = ra + pr;
          if (d2 < rr * rr) { const d = Math.sqrt(d2) || 0.001; if (rr - d > pen) { pen = rr - d; nx = dx / d; nz = dz / d; cx = ax + nx * ra; cz = az + nz * ra; } }
        }
      }
      if (!pen) continue;
      v.x -= nx * pen; v.z -= nz * pen; // only the AI is moved out: the player is never teleported
      let avx = v.kn > 0 ? v.kvx : fx * v.v, avz = v.kn > 0 ? v.kvz : fz * v.v;
      const rel = (car.vx - avx) * nx + (car.vz - avz) * nz;
      if (rel >= 0) continue;
      const mP = (car.cfg.kg || 1400) * (car.tune?.mass || 1), mA = T.mass, j = -1.3 * rel / (1 / mP + 1 / mA);
      car.vx += j / mP * nx; car.vz += j / mP * nz;
      const ix = -j * nx, iz = -j * nz, I = mA * (T.L * T.L + T.W * T.W) / 12;
      avx += ix / mA; avz += iz / mA;
      const dw = ((cz - v.z) * ix - (cx - v.x) * iz) / I * 1.6;
      if (j / mA > 0.35 || v.kn > 0) {
        if (v.kn <= 0) v.kr = 0;
        v.kn = Math.max(v.kn, 1.6 + Math.min(2.5, j / mA * 0.4)); v.kvx = avx; v.kvz = avz; v.kr = THREE.MathUtils.clamp(v.kr + dw, -8, 8); v.hz = 7; v.v = 0;
        if (-rel > 3) v.angry = true;
      } else v.v = Math.max(0, avx * fx + avz * fz);
      if (-rel > 1.2 && ctx.audio.hit && !ctx.audio.muted) ctx.audio.hit(-rel);
    }
  }

  // ---------------- drawing ----------------
  const LC = { headOff: new THREE.Color(0.5, 0.5, 0.48), headOn: new THREE.Color(1, 1, 0.9), tailOff: new THREE.Color(0.2, 0.012, 0.01), tailNight: new THREE.Color(0.6, 0.02, 0.01),
    brake: new THREE.Color(1, 0.03, 0.02), indOff: new THREE.Color(0.3, 0.12, 0.02), indOn: new THREE.Color(1, 0.5, 0.02) };
  let busV = null;
  function place(v, night, blink) {
    const T = v.T, s = v.slot;
    _e.set(v.pitch, v.yaw, v.roll, 'YXZ'); _q.setFromEuler(_e); _p.set(v.x, 0.03, v.z); _m.compose(_p, _q, ONE);
    paint.setMatrixAt(s.paint, _m); trim.setMatrixAt(s.trim, _m);
    for (let k = 0; k < 4; k++) {
      const w = T.wheels[k];
      _e.set((v.dist / w.R) % (Math.PI * 2), w.front ? v.steer : 0, 0, 'YXZ'); _q.setFromEuler(_e); _p.set(w.x, w.y, w.z);
      _l.compose(_p, _q, ONE); trim.setMatrixAt(s.wheel[k], _w.multiplyMatrices(_m, _l));
    }
    const hazard = v.hz > 0 || v.kn > 0;
    for (let k = 0; k < 8; k++) {
      const kind = T.lamps[k][0];
      lamps.setMatrixAt(s.i * 8 + k, _w.multiplyMatrices(_m, T.lampM[k]));
      const c = kind === 0 ? (night ? LC.headOn : LC.headOff) : kind === 1 ? (v.braking ? LC.brake : night ? LC.tailNight : LC.tailOff)
        : blink && (hazard || v.ind === kind) ? LC.indOn : LC.indOff;
      lamps.setColorAt(s.i * 8 + k, c);
    }
    _q.setFromAxisAngle(_dir.set(0, 1, 0), v.yaw); _p.set(v.x, 0.065, v.z); _s.set(T.W * 1.45, 1, T.L * 1.18);
    blobs.setMatrixAt(s.i, _w.compose(_p, _q, _s));
    if (v.kind === 'bus') { busV = v; sign.matrix.multiplyMatrices(_m, signLocal); sign.matrixWorldNeedsUpdate = true; }
  }

  function update(dt) {
    const car = ctx.car; if (!car || !enabled) return;
    dt = Math.min(dt, 0.05); time += dt;
    if (!ctx.pause && dt > 0) {
      for (const v of live) { if (v.hz > 0) v.hz -= dt; drive(v, dt, car); }
      collide(car);
      // despawn far / lost vehicles, spawn new ones on the ring around the player
      for (let i = live.length - 1; i >= 0; i--) {
        const v = live[i], d = Math.hypot(v.x - car.x, v.z - car.z);
        const vis = d < 420 && inView(v.x, v.z, 0.5);
        v.hidden = vis ? 0 : v.hidden + dt;
        if (d > 520 || (d > 350 && !vis) || ((v.dead || v.stuck > 30) && v.hidden > 2)) despawn(v);
      }
      if (live.length < TARGET) trySpawn(car, false);
    }
    const night = ctx.sun.y < 0.08, blink = (time % 0.7) < 0.36;
    busV = null;
    for (const v of live) place(v, night, blink);
    sign.visible = !!busV;
    lamps.instanceMatrix.needsUpdate = true; lamps.instanceColor.needsUpdate = true; blobs.instanceMatrix.needsUpdate = true;
    sounds();
  }

  function fill() { const car = ctx.car; if (!car) return; for (let k = 0; k < TARGET * 3 && live.length < TARGET; k++) trySpawn(car, k > TARGET * 2); }
  fill();
  ctx.on('car', () => { if (enabled && !live.length) fill(); });

  return {
    update,
    setEnabled(on) {
      enabled = on; root.visible = on;
      if (!on) {
        while (live.length) despawn(live[0]);
        sign.visible = false;
        for (const o of voices) { try { o.stop(); } catch (e) { /* already stopped */ } }
        voices.clear();
        if (roar && ctx.audio.ctx) roar.g.gain.setTargetAtTime(0, ctx.audio.ctx.currentTime, 0.05);
      } else fill();
    },
    _dbg: { live, TYPES, slots, paint, trim, lamps, pointAt, spawn: (kind, x, z) => { const s = nearestSeg(x, z, 60); return s && spawn(s, near.t, kind); }, despawn },
  };
}
