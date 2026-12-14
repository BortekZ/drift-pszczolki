// Policja: 3 fotoradary (Gdańska, Tczewska, Pomorska) z zestawem znaków B-33 "50" + D-51 + tabliczka, mandaty wg taryfikatora
// 2022 (suma zł / pkt karnych w localStorage 'psz_mandaty'), pościg radiowozu z posterunku przy Lipowej 4A, czasem patrol.
// Procedural police kombi (silver + blue "POLICJA" band, blue light bar), WebAudio siren. Draw calls: cameras + signs 2,
// per police car 3 (body, trim, livery) + shared wheels / lamps 2. One PointLight: camera flash or the blinking light bar.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const LIMIT = 50, TRIGGER = 60, SAVE = 'psz_mandaty';
// [min km/h over the limit, zł, penalty points] - taryfikator from 17.09.2022
const TARIFF = [[71, 2500, 15], [61, 2000, 14], [51, 1500, 13], [41, 1000, 11], [31, 800, 9], [26, 400, 7], [21, 300, 5], [16, 200, 3], [11, 100, 2]];
export const fineFor = over => TARIFF.find(t => over >= t[0]) || null;
// camera spots (game metres): DK91 Gdańska by the Orlen, DK91 Tczewska, Pomorska in front of the Urząd Gminy
const SPOTS = [[-523, -392, 'Gdańska'], [314, 364, 'Tczewska'], [310, 104, 'Pomorska']];
const STATION = [-256, 113]; // Lipowa in front of Posterunek Policji (Lipowa 4A)

export async function init(ctx) {
  const { THREE, scene, camera } = ctx;
  const world = ctx.world, rn = ctx.roadnet, nodes = rn.nodes;
  const root = new THREE.Group(); root.name = 'police'; scene.add(root);
  const C = h => new THREE.Color(h);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = THREE.MathUtils.clamp;

  // ---------------- geometry helpers (non-indexed + vertex colours, so everything merges) ----------------
  function prep(g, c) {
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv');
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  }
  const box = (arr, w, h, l, x, y, z, c) => arr.push(prep(new THREE.BoxGeometry(w, h, l).translate(x, y, z), c));
  const xform = (g, x, z, yaw) => g.rotateY(yaw).translate(x, 0, z);

  // ---------------- road segment grid ----------------
  const segs = [], grid = new Map(), CELL = 50, gkey = (ix, iz) => (ix + 2000) * 4096 + iz + 2000;
  nodes.forEach((n, a) => { for (const e of n.e) if (a < e.to) segs.push({ a, b: e.to, road: e.road, l: e.l }); });
  for (const s of segs) {
    const A = nodes[s.a], B = nodes[s.b];
    for (let ix = Math.floor(Math.min(A.x, B.x) / CELL); ix <= Math.floor(Math.max(A.x, B.x) / CELL); ix++)
      for (let iz = Math.floor(Math.min(A.z, B.z) / CELL); iz <= Math.floor(Math.max(A.z, B.z) / CELL); iz++) {
        const k = gkey(ix, iz); let c = grid.get(k); if (!c) grid.set(k, c = []); c.push(s);
      }
  }
  const near = { seg: null, t: 0, d: 0 };
  function nearestSeg(x, z, R, skipService) {
    near.seg = null; near.d = R;
    for (let ix = Math.floor((x - R) / CELL); ix <= Math.floor((x + R) / CELL); ix++)
      for (let iz = Math.floor((z - R) / CELL); iz <= Math.floor((z + R) / CELL); iz++) {
        const c = grid.get(gkey(ix, iz)); if (!c) continue;
        for (const s of c) {
          if (skipService && s.road.t === 'service') continue;
          const A = nodes[s.a], B = nodes[s.b], dx = B.x - A.x, dz = B.z - A.z, l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / l2)), d = Math.hypot(A.x + dx * t - x, A.z + dz * t - z);
          if (d < near.d) { near.d = d; near.seg = s; near.t = t; }
        }
      }
    return near.seg;
  }
  // line of sight: no building footprint between the two points (sampled every 4 m)
  function los(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.floor(d / 4);
    for (let k = 1; k < n; k++) { const t = k / n; if (world.inBuilding(ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
    return true;
  }
  const frustum = new THREE.Frustum(), _m = new THREE.Matrix4(), _v = new THREE.Vector3();
  function seen(x, z) { // could the player see this spot right now?
    const d = Math.hypot(x - camera.position.x, z - camera.position.z);
    if (d < 45) return true;
    return d < 450 && frustum.containsPoint(_v.set(x, 1.2, z)) && los(camera.position.x, camera.position.z, x, z);
  }

  // ---------------- speed cameras + signs ----------------
  const signTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
    g.clearRect(0, 0, 512, 512);
    // B-33 "50": white disc, red ring
    g.fillStyle = '#d4141c'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(128, 128, 94, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#111'; g.font = 'bold 112px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('50', 128, 136);
    // D-51: blue square, white field, black camera pictogram
    g.fillStyle = '#ffffff'; g.fillRect(260, 4, 248, 248);
    g.fillStyle = '#1b4fa8'; g.fillRect(268, 12, 232, 232);
    g.fillStyle = '#ffffff'; g.fillRect(298, 42, 172, 172);
    g.fillStyle = '#111';
    g.fillRect(318, 92, 112, 70); g.fillRect(430, 104, 18, 46); // body, lens hood
    g.fillRect(364, 162, 18, 30); g.fillRect(336, 190, 74, 10); // mount
    g.fillStyle = '#fff'; g.beginPath(); g.arc(356, 127, 20, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#111'; g.beginPath(); g.arc(356, 127, 11, 0, Math.PI * 2); g.fill();
    // T plate "KONTROLA PRĘDKOŚCI"
    g.fillStyle = '#111'; g.fillRect(0, 280, 512, 120); g.fillStyle = '#fff'; g.fillRect(6, 286, 500, 108);
    g.fillStyle = '#111'; g.font = 'bold 52px Arial, sans-serif'; g.fillText('KONTROLA', 256, 316); g.fillText('PRĘDKOŚCI', 256, 368);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  })();
  function face(w, h, u0, v0, u1, v1) { // plane facing +z with a sub-rectangle of the 512 px atlas (v from the top)
    const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? u1 / 512 : u0 / 512, uv.getY(i) ? 1 - v0 / 512 : 1 - v1 / 512);
    return g;
  }
  const GREY = C('#8e9296'), DARK = C('#24272a'), YEL = C('#f0c419'), CONC = C('#a5a49c'), BACK = C('#7b7f84'), GLASS = C('#0d1216'), LENS = C('#1a2a3a');
  const camParts = [], signParts = [], cams = [], obst = [], signs = [];
  // walk `dist` m along the road graph from the point at fraction t of segment a->b, heading to b (straightest / same street)
  function walk(a, b, t, dist, name) {
    let A = nodes[a], B = nodes[b], l = Math.hypot(B.x - A.x, B.z - A.z) || 0.01, s = t * l + dist, road = null;
    for (let g = 0; g < 40 && s > l; g++) {
      let best = null, bc = -9;
      for (const e of nodes[b].e) {
        if (e.to === a) continue;
        const N = nodes[e.to], c = ((N.x - B.x) * (B.x - A.x) + (N.z - B.z) * (B.z - A.z)) / ((e.l || 0.01) * l) + (e.road.n === name ? 2 : 0);
        if (c > bc) { bc = c; best = e; }
      }
      if (!best) { s = l; break; }
      s -= l; a = b; b = best.to; A = B; B = nodes[b]; l = best.l || 0.01; road = best.road;
    }
    const ux = (B.x - A.x) / l, uz = (B.z - A.z) / l;
    return { x: A.x + ux * s, z: A.z + uz * s, ux, uz, road };
  }
  const free = (x, z, margin) => { const r = world.roadAt(x, z); return (!r || r.d > margin) && !world.inBuilding(x, z); };
  for (const [sx, sz, name] of SPOTS) {
    const seg = nearestSeg(sx, sz, 40); if (!seg) continue;
    const A = nodes[seg.a], B = nodes[seg.b], l = seg.l || 1, ux = (B.x - A.x) / l, uz = (B.z - A.z) / l, w = seg.road.w;
    const cx = A.x + ux * l * near.t, cz = A.z + uz * l * near.t;
    // mast on the verge, on whichever side is free
    let mx = 0, mz = 0;
    for (const side of [1, -1]) { mx = cx - uz * side * (w / 2 + 1.6); mz = cz + ux * side * (w / 2 + 1.6); if (free(mx, mz, 0.4)) break; }
    const yaw = Math.atan2(ux, uz), P = [];
    box(P, 0.6, 0.3, 0.6, 0, 0.15, 0, CONC);
    P.push(prep(new THREE.CylinderGeometry(0.09, 0.12, 3.75, 10).translate(0, 2.1, 0), GREY));
    box(P, 0.52, 0.74, 1.06, 0, 4.25, 0, YEL); box(P, 0.58, 0.05, 1.14, 0, 4.64, 0, GREY);
    for (const e of [1, -1]) {
      box(P, 0.34, 0.26, 0.03, 0, 4.36, e * 0.535, LENS); box(P, 0.36, 0.13, 0.05, 0, 4.0, e * 0.535, GLASS);
      box(P, 0.44, 0.04, 0.16, 0, 4.52, e * 0.6, GREY); // sun visor
    }
    for (const p of P) camParts.push(xform(p, mx, mz, yaw));
    obst.push(world.addCircle(mx, mz, 0.35));
    // sign set ~150 m before the camera for both directions, on the right-hand verge, facing the oncoming driver
    for (const [a, b, t] of [[seg.a, seg.b, near.t], [seg.b, seg.a, 1 - near.t]]) {
      let p = null;
      for (const dd of [150, 140, 160, 130, 170, 120, 180, 110, 190]) {
        const q = walk(a, b, t, dd, name), ww = (q.road || seg.road).w, ox = q.x + q.uz * (ww / 2 + 1.3), oz = q.z - q.ux * (ww / 2 + 1.3);
        if (free(ox, oz, 0.2)) { p = { x: ox, z: oz, yaw: Math.atan2(q.ux, q.uz) }; break; }
      }
      if (!p) continue;
      signs.push(p);
      const S = [prep(new THREE.CylinderGeometry(0.035, 0.035, 3.15, 6).translate(0, 1.575, 0), GREY),
        prep(new THREE.CylinderGeometry(0.3, 0.3, 0.015, 20).rotateX(Math.PI / 2).translate(0, 2.8, 0.03), BACK),
        prep(new THREE.BoxGeometry(0.62, 0.62, 0.015).translate(0, 2.13, 0.03), BACK), prep(new THREE.BoxGeometry(0.62, 0.16, 0.015).translate(0, 1.74, 0.03), BACK)];
      for (const g of S) camParts.push(xform(g, p.x, p.z, p.yaw));
      for (const g of [face(0.6, 0.6, 2, 2, 254, 254).translate(0, 2.8, 0.04), face(0.6, 0.6, 260, 4, 508, 252).translate(0, 2.13, 0.04),
        face(0.6, 0.15, 0, 280, 512, 400).translate(0, 1.74, 0.04)]) signParts.push(xform(g, p.x, p.z, p.yaw));
      obst.push(world.addCircle(p.x, p.z, 0.08));
    }
    cams.push({ x: cx, z: cz, ux, uz, mx, mz, name, prev: 0, cd: 0 });
  }
  const camMesh = new THREE.Mesh(mergeGeometries(camParts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 }));
  const signMesh = new THREE.Mesh(mergeGeometries(signParts), new THREE.MeshStandardMaterial({ map: signTex, alphaTest: 0.5, roughness: 0.5 }));
  camMesh.castShadow = signMesh.castShadow = true; camMesh.receiveShadow = true;
  root.add(camMesh, signMesh);
  const obstR = obst.map(o => o[2]);
  const camMarkers = cams.map(c => ({ x: c.mx, z: c.mz, color: '#ffd200', label: 'Fotoradar (ul. ' + c.name + ')' }));

  // ---------------- police car (kombi like the Polish police Kia Ceed SW / Skoda Octavia) ----------------
  function ext(arr, pts, width, c, bev = 0.04) {
    const s = new THREE.Shape();
    pts.forEach(([u, v], i) => i ? s.lineTo(-u, v) : s.moveTo(-u, v));
    const g = new THREE.ExtrudeGeometry(s, { depth: width - 2 * bev, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 4 });
    g.rotateY(Math.PI / 2).translate(-(width - 2 * bev) / 2, 0, 0);
    arr.push(prep(g, c));
  }
  function bar(arr, u1, v1, u2, v2, x, wx, t, c) {
    const du = u2 - u1, dv = v2 - v1, l = Math.hypot(du, dv);
    arr.push(prep(new THREE.BoxGeometry(wx, t, l).rotateX(Math.atan2(-dv, du)).translate(x, (v1 + v2) / 2, (u1 + u2) / 2), c));
  }
  const S = { L: 4.62, W: 1.8, wb: 2.68, R: 0.32, tyre: 0.21, sill: 0.35,
    body: [[2.34, 0.52], [2.31, 0.76], [1.85, 0.86], [0.98, 0.98], [-2.1, 1.02], [-2.29, 0.99], [-2.33, 0.58]],
    glass: [[1.0, 0.96], [0.08, 1.43], [-1.95, 1.45], [-2.24, 1.0]] };
  const SILVER = C('#c5c9ce'), PLAST = C('#1d1e20'), BLACK = C('#0e0e0f'), PLATE = C('#e4e4e0'), EU = C('#1d3d9a'), TYRE = C('#151515'), RIM = C('#b8babd'), RIMD = C('#3a3c3f');
  const carP = [], carT = [];
  {
    const ra = S.R + 0.07, al = Math.asin((S.sill - S.R) / ra), low = [[-S.L / 2 + 0.05, S.sill]];
    for (const uw of [-S.wb / 2, S.wb / 2]) for (let k = 0; k <= 8; k++) { const a = Math.PI - al - (Math.PI - 2 * al) * k / 8; low.push([uw + ra * Math.cos(a), S.R + ra * Math.sin(a)]); }
    low.push([S.L / 2 - 0.05, S.sill], ...S.body);
    ext(carP, low, S.W, SILVER, 0.05);
    const g = S.glass, gw = S.W * 0.88;
    ext(carT, g, gw, C('#0b0f14'), 0.02);
    for (const sx of [1, -1]) {
      bar(carP, g[0][0], g[0][1], g[1][0], g[1][1] + 0.02, sx * (gw / 2 + 0.005), 0.04, 0.09, SILVER);
      bar(carP, g[2][0], g[2][1] + 0.02, g[3][0], g[3][1], sx * (gw / 2 + 0.005), 0.04, 0.16, SILVER);
      const ub = g[1][0] + (g[2][0] - g[1][0]) * 0.36;
      bar(carP, ub, g[0][1], ub, g[1][1] + 0.02, sx * (gw / 2 + 0.005), 0.04, 0.1, SILVER);
      box(carT, 0.2, 0.1, 0.09, sx * (S.W / 2 + 0.06), g[0][1] + 0.06, g[0][0] - 0.2, PLAST);
      box(carT, 0.05, 0.03, 1.9, sx * 0.62, 1.49, -0.95, BLACK); // roof rails
    }
    bar(carP, g[1][0] + 0.02, g[1][1] + 0.025, g[2][0] - 0.02, g[2][1] + 0.025, 0, gw + 0.06, 0.06, SILVER);
    const f = S.L / 2, by = S.sill + 0.1;
    box(carT, S.W + 0.03, 0.17, 0.14, 0, by, f - 0.04, PLAST); box(carT, S.W + 0.03, 0.17, 0.14, 0, by, -f + 0.04, PLAST);
    box(carT, S.W * 0.46, 0.11, 0.05, 0, 0.72, 2.35, PLAST); box(carT, S.W * 0.88, 0.16, S.L * 0.72, 0, S.sill - 0.03, 0, BLACK);
    for (const [z, eu, y] of [[f + 0.06, -1, by + 0.02], [-f - 0.06, 1, by + 0.22]]) { box(carT, 0.52, 0.115, 0.02, 0, y, z, PLATE); box(carT, 0.05, 0.115, 0.025, eu * 0.235, y, z, EU); }
    box(carT, 1.24, 0.07, 0.34, 0, 1.5, -0.35, BLACK); // light bar base
    box(carT, 0.2, 0.1, 0.36, 0, 1.6, -0.35, PLAST); // centre speaker
  }
  const liveryTex = (() => { // 1024 px: side band (top 72 px) + bonnet "POLICJA" (512 x 360 block)
    const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d');
    g.fillStyle = '#c5c9ce'; g.fillRect(0, 0, 1024, 1024);
    g.fillStyle = '#163c96'; g.fillRect(0, 0, 1024, 72); g.fillStyle = '#ffffff'; g.fillRect(0, 4, 1024, 5); g.fillRect(0, 63, 1024, 5);
    g.font = 'bold 56px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('POLICJA', 512, 38);
    g.fillStyle = '#163c96'; g.font = 'bold 120px Arial, sans-serif';
    g.save(); g.translate(256, 300); g.scale(0.8, 1); g.fillText('POLICJA', 0, 0); g.restore();
    g.fillRect(16, 360, 480, 14);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  })();
  const liveryGeo = (() => {
    const uvRect = (g, u0, v0, u1, v1, flip) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const x = uv.getX(i) ? 1 : 0, y = uv.getY(i); uv.setXY(i, ((flip ? 1 - x : x) ? u1 : u0) / 1024, 1 - (y ? v0 : v1) / 1024); } return g; };
    const parts = [];
    for (const sx of [1, -1]) parts.push(uvRect(new THREE.PlaneGeometry(3.25, 0.21), 0, 0, 1024, 72).rotateY(sx * Math.PI / 2).translate(sx * (S.W / 2 + 0.006), 0.815, -0.625));
    const a = Math.atan2(0.12, 0.87);
    parts.push(uvRect(new THREE.PlaneGeometry(1.1, 0.78), 0, 180, 512, 400).rotateX(-Math.PI / 2).rotateX(a).translate(0, 0.982, 1.42));
    return mergeGeometries(parts);
  })();
  const wheelGeo = (() => {
    const parts = [prep(new THREE.CylinderGeometry(S.R, S.R, S.tyre, 18).rotateZ(Math.PI / 2), TYRE)];
    const r = prep(new THREE.CylinderGeometry(S.R * 0.62, S.R * 0.62, S.tyre + 0.02, 10).rotateZ(Math.PI / 2), RIM), col = r.attributes.color;
    for (let t = 0; t < col.count / 3; t += 2) for (let j = 0; j < 3; j++) col.setXYZ(t * 3 + j, RIMD.r, RIMD.g, RIMD.b);
    parts.push(r); return mergeGeometries(parts);
  })();
  const bodyGeo = mergeGeometries(carP), trimGeo = mergeGeometries(carT);
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.5 });
  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.15 });
  const liveryMat = new THREE.MeshStandardMaterial({ map: liveryTex, roughness: 0.35, metalness: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const MAXU = 2, WHEELS = [[0.69, -1.34, false], [-0.69, -1.34, false], [0.69, 1.34, true], [-0.69, 1.34, true]];
  const wheels = new THREE.InstancedMesh(wheelGeo, trimMat, MAXU * 4); wheels.frustumCulled = false; wheels.castShadow = true;
  // lamps: 0,1 light bar (left / right half), 2,3 headlights, 4,5 tail lights
  const LAMPS = [[0.29, 1.6, -0.35, 0.5, 0.13, 0.28], [-0.29, 1.6, -0.35, 0.5, 0.13, 0.28], [0.63, 0.74, 2.36, 0.32, 0.1, 0.05], [-0.63, 0.74, 2.36, 0.32, 0.1, 0.05],
    [0.73, 0.88, -2.36, 0.26, 0.12, 0.05], [-0.73, 0.88, -2.36, 0.26, 0.12, 0.05]];
  const lampM = LAMPS.map(([x, y, z, sx, sy, sz]) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz)));
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), MAXU * 6); lamps.frustumCulled = false;
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), WHITE = C('#ffffff');
  for (let i = 0; i < MAXU * 6; i++) { lamps.setMatrixAt(i, ZERO); lamps.setColorAt(i, WHITE); }
  for (let i = 0; i < MAXU * 4; i++) wheels.setMatrixAt(i, ZERO);
  root.add(wheels, lamps);
  const LC = { blueOn: new THREE.Color(0.15, 0.35, 1.0), blueOff: new THREE.Color(0.04, 0.07, 0.22), headOn: new THREE.Color(1, 1, 0.9), headOff: new THREE.Color(0.5, 0.5, 0.48),
    tail: new THREE.Color(0.25, 0.015, 0.01), brake: new THREE.Color(1, 0.03, 0.02) };
  const beacon = new THREE.PointLight('#2f5cff', 0, 32, 2); root.add(beacon);

  const units = [];
  for (let k = 0; k < MAXU; k++) {
    const g = new THREE.Group(), b = new THREE.Mesh(bodyGeo, bodyMat), t = new THREE.Mesh(trimGeo, trimMat), l = new THREE.Mesh(liveryGeo, liveryMat);
    b.castShadow = t.castShadow = true; b.receiveShadow = t.receiveShadow = l.receiveShadow = true;
    g.add(b, t, l); g.visible = false; root.add(g);
    units.push({ k, g, on: false, mode: 'patrol', path: [], i: 0, s: 0, x: 0, z: 0, yaw: 0, v: 0, yawRate: 0, steer: 0, spin: 0, slip: 0, roll: 0, pitch: 0, acc: 0,
      shift: 0, shiftT: 0, d: 0, los: false, losT: 0, planT: 0, direct: false, blockT: 0, stuckT: 0, hidden: 0, life: 0, stopT: 0, braking: false, smokeAcc: 0,
      npc: { x: 0, z: 0, r: 2.3, vx: 0, vz: 0, kind: 'police' }, marker: { x: 0, z: 0, color: '#2f6bff', label: 'Radiowóz policji' } });
  }

  // ---------------- path following (arc length along node path, like the traffic module) ----------------
  const laneOff = r => Math.max(1.1, r.w / 4);
  function edgeRoad(a, b) { for (const e of nodes[a].e) if (e.to === b) return e.road; return nodes[a].e[0].road; }
  const W8 = new Float64Array(16);
  function extendRandom(u) { // patrol: weighted random turn, drifting towards the player
    const p = u.path, cur = p[p.length - 1], prev = p[p.length - 2], N = nodes[cur], P = nodes[prev], car = ctx.car;
    const ax = N.x - P.x, az = N.z - P.z, al = Math.hypot(ax, az) || 1;
    const tx = car.x - N.x, tz = car.z - N.z, tl = Math.hypot(tx, tz) || 1, pull = u.leave ? -0.8 : tl > 120 ? 1.5 : 0;
    let tot = 0;
    for (let i = 0; i < N.e.length && i < 16; i++) {
      const e = N.e[i]; if (e.to === prev) { W8[i] = 0; continue; }
      const B = nodes[e.to], c = ((B.x - N.x) * ax + (B.z - N.z) * az) / (al * (e.l || 1));
      tot += W8[i] = (0.25 + (1 + c) * (1 + c)) * (e.road.t === 'service' ? 0.1 : 1) * Math.max(0.05, 1 + pull * ((B.x - N.x) * tx + (B.z - N.z) * tz) / (tl * (e.l || 1)));
    }
    let nx = prev;
    if (tot > 0) { let r = Math.random() * tot; for (let i = 0; i < N.e.length && i < 16; i++) if ((r -= W8[i]) < 0 && W8[i] > 0) { nx = N.e[i].to; break; } }
    p.push(nx);
  }
  const canExtend = u => u.mode !== 'chase';
  const segLen = (u, i) => { const A = nodes[u.path[i]], B = nodes[u.path[i + 1]]; return Math.hypot(B.x - A.x, B.z - A.z) || 0.01; };
  const pt = { x: 0, z: 0, end: false };
  function pointAt(u, s) {
    let i = u.i;
    for (let g = 0; g < 80; g++) {
      if (i + 1 >= u.path.length) {
        if (!canExtend(u)) { const N = nodes[u.path[u.path.length - 1]]; pt.x = N.x; pt.z = N.z; pt.end = true; return pt; }
        extendRandom(u);
      }
      const A = nodes[u.path[i]], B = nodes[u.path[i + 1]], dx = B.x - A.x, dz = B.z - A.z, l = Math.hypot(dx, dz) || 0.01;
      if (s <= l) {
        const off = (u.mode === 'chase' ? 0 : laneOff(edgeRoad(u.path[i], u.path[i + 1]))) + u.shift;
        pt.x = A.x + (dx * s - dz * off) / l; pt.z = A.z + (dz * s + dx * off) / l; pt.end = false; return pt;
      }
      s -= l; i++;
    }
    pt.end = true; return pt;
  }
  function attach(u, seg, t, fx, fz) { // put u on a segment, direction closest to (fx, fz)
    const A = nodes[seg.a], B = nodes[seg.b], same = (B.x - A.x) * fx + (B.z - A.z) * fz >= 0;
    u.path.length = 0; u.path.push(same ? seg.a : seg.b, same ? seg.b : seg.a);
    u.i = 0; u.s = (same ? t : 1 - t) * seg.l;
  }
  function replan(u) { // chase: A* from the node ahead to the node the player is heading to
    const car = ctx.car;
    if (u.i + 1 >= u.path.length || Math.hypot(u.x - pointAt(u, u.s).x, u.z - pt.z) > 25) {
      const seg = nearestSeg(u.x, u.z, 120); if (!seg) return;
      attach(u, seg, near.t, Math.sin(u.yaw), Math.cos(u.yaw));
    } else if (u.i > 0) { u.path.splice(0, u.i); u.i = 0; }
    const ps = nearestSeg(car.x, car.z, 80); if (!ps) return;
    const PA = nodes[ps.a], PB = nodes[ps.b], goal = (PB.x - PA.x) * car.vx + (PB.z - PA.z) * car.vz >= 0 ? ps.b : ps.a;
    const a = u.path[0], b = u.path[1], p = rn.path(b, goal);
    if (!p) return;
    if (p.length > 1 && p[1] === a) { // the way is behind: turn around on this segment
      const l = segLen(u, 0); u.path.length = 0; u.path.push(b, ...p.slice(1)); u.s = Math.max(0, l - u.s);
    } else { u.path.length = 2; for (let k = 1; k < p.length; k++) u.path.push(p[k]); }
    if (u.path.length === 2 && goal !== b) u.path.push(goal);
  }
  function cornerLimit(u, range, aLat) {
    let lim = 99, d = segLen(u, u.i) - u.s;
    for (let k = u.i + 1; k < u.i + 16 && d < range; k++) {
      if (k + 1 >= u.path.length) { if (!canExtend(u)) break; extendRandom(u); }
      const a = nodes[u.path[k - 1]], b = nodes[u.path[k]], c = nodes[u.path[k + 1]];
      const d1x = b.x - a.x, d1z = b.z - a.z, d2x = c.x - b.x, d2z = c.z - b.z, l1 = Math.hypot(d1x, d1z) || 0.01, l2 = Math.hypot(d2x, d2z) || 0.01;
      const th = u.path[k + 1] === u.path[k - 1] ? Math.PI : Math.acos(clamp((d1x * d2x + d1z * d2z) / (l1 * l2), -1, 1));
      if (th > 0.1) { const vc = Math.sqrt(aLat * 11 / th); lim = Math.min(lim, Math.sqrt(vc * vc + 2 * 7 * Math.max(0, d - 3))); }
      d += l2;
    }
    return lim;
  }

  // ---------------- spawning ----------------
  let liveCount = 0;
  function activate(u, mode, seg, t, fx, fz) {
    u.on = true; u.mode = mode; u.leave = false; u.g.visible = true;
    attach(u, seg, t, fx, fz);
    const p = pointAt(u, u.s); u.x = p.x; u.z = p.z;
    const q = pointAt(u, u.s + 3); u.yaw = Math.atan2(q.x - u.x, q.z - u.z);
    Object.assign(u, { v: mode === 'chase' ? 6 : 5, yawRate: 0, steer: 0, slip: 0, shift: 0, shiftT: 0, direct: false, blockT: 0, stuckT: 0, hidden: 0, life: 0, planT: 0, losT: 0, los: false, stopT: 0 });
    u.npc.x = u.x; u.npc.z = u.z; ctx.npcs.push(u.npc);
    u.marker.x = u.x; u.marker.z = u.z; ctx.mapMarkers.push(u.marker);
    liveCount++;
    if (mode === 'chase') replan(u);
    return u;
  }
  function deactivate(u) {
    if (!u.on) return;
    u.on = false; u.g.visible = false; liveCount--;
    for (let k = 0; k < 4; k++) wheels.setMatrixAt(u.k * 4 + k, ZERO);
    for (let k = 0; k < 6; k++) lamps.setMatrixAt(u.k * 6 + k, ZERO);
    wheels.instanceMatrix.needsUpdate = lamps.instanceMatrix.needsUpdate = true;
    let j = ctx.npcs.indexOf(u.npc); if (j >= 0) ctx.npcs.splice(j, 1);
    j = ctx.mapMarkers.indexOf(u.marker); if (j >= 0) ctx.mapMarkers.splice(j, 1);
  }
  function spawn(mode, fromStation) {
    const u = units.find(u => !u.on); if (!u) return null;
    const car = ctx.car;
    if (fromStation) {
      const d = Math.hypot(STATION[0] - car.x, STATION[1] - car.z), seg = nearestSeg(STATION[0], STATION[1], 30);
      if (seg && d > 110 && d < 700 && !seen(STATION[0], STATION[1])) {
        activate(u, mode, seg, near.t, car.x - STATION[0], car.z - STATION[1]);
        note('Radiowóz wyjeżdża z posterunku na Lipowej!', 3);
        return u;
      }
    }
    for (let tr = 0; tr < 40; tr++) { // a road out of the player's sight, 140-280 m away
      const a = Math.random() * Math.PI * 2, r = rnd(140, 280), seg = nearestSeg(car.x + Math.sin(a) * r, car.z + Math.cos(a) * r, 40, true);
      if (!seg) continue;
      const A = nodes[seg.a], B = nodes[seg.b], x = A.x + (B.x - A.x) * near.t, z = A.z + (B.z - A.z) * near.t, d = Math.hypot(x - car.x, z - car.z);
      const b = world.bounds;
      if (d < 120 || d > 330 || x < b.minX + 60 || x > b.maxX - 60 || z < b.minZ + 60 || z > b.maxZ - 60) continue;
      if ((tr < 30 && seen(x, z)) || ctx.npcs.some(n => (n.x - x) ** 2 + (n.z - z) ** 2 < 400)) continue;
      return activate(u, mode, seg, near.t, car.x - x, car.z - z);
    }
    return null;
  }

  // ---------------- driving ----------------
  const RMIN = 5.2;
  function drive(u, dt, car) {
    const chasing = u.mode === 'chase';
    let fx = Math.sin(u.yaw), fz = Math.cos(u.yaw);
    const dx = car.x - u.x, dz = car.z - u.z, d = Math.hypot(dx, dz);
    u.d = d; u.life += dt;
    if ((u.losT -= dt) <= 0) { u.losT = 0.2 + Math.random() * 0.05; u.los = d < 470 && los(u.x, u.z, car.x, car.z); }
    if (u.blockT > 0) u.blockT -= dt;
    let tx, tz, lim;
    if (u.mode === 'stop') { // pulled over behind the player after the arrest
      lim = 0; tx = u.x + fx * 10; tz = u.z + fz * 10;
      if ((u.stopT -= dt) <= 0) { u.mode = 'patrol'; u.leave = true; replanFromHere(u); }
    } else {
      const wantDirect = chasing && d < 60 && u.los && u.blockT <= 0;
      if (u.direct && !wantDirect) { u.direct = false; replan(u); u.planT = 1; }
      u.direct = wantDirect;
      if (chasing && !u.direct && (u.planT -= dt) <= 0) { u.planT = d < 300 ? 1 : 2; replan(u); }
      if (u.direct) {
        const lead = clamp(d / 30, 0.15, 0.8);
        tx = car.x + car.vx * lead; tz = car.z + car.vz * lead;
        lim = d > 120 ? 40 : 33;
        if (car.speed < 4) lim = Math.min(lim, Math.sqrt(12 * Math.max(0, d - 5.5)) + car.speed); // pull up behind a stopped player
      } else {
        u.s += u.v * dt;
        for (let g = 0; g < 20; g++) {
          if (u.i + 1 >= u.path.length - (canExtend(u) ? 0 : 1)) { if (canExtend(u)) extendRandom(u); else break; }
          const l = segLen(u, u.i); if (u.s < l) break; u.s -= l; u.i++;
        }
        if (u.i + 1 < u.path.length) { // pull the arc length to our projection on the segment
          const A = nodes[u.path[u.i]], B = nodes[u.path[u.i + 1]], ex = B.x - A.x, ez = B.z - A.z, l = Math.hypot(ex, ez) || 0.01;
          const sp = ((u.x - A.x) * ex + (u.z - A.z) * ez) / l, lat = Math.abs(((u.x - A.x) * ez - (u.z - A.z) * ex) / l);
          if (sp > 0 && sp < l && lat < 6) u.s += (sp - u.s) * Math.min(1, dt * 1.5);
        }
        if (u.i > 24 && canExtend(u)) { u.path.copyWithin(0, u.i); u.path.length -= u.i; u.i = 0; }
        const L = Math.max(4.5, Math.min(16, 3.5 + u.v * 0.45)), p = pointAt(u, u.s + L);
        tx = p.x; tz = p.z;
        if (chasing) {
          lim = Math.min(d > 250 ? 42 : 34, cornerLimit(u, 130, 9));
          if (p.end) { tx = car.x; tz = car.z; }
        } else {
          const r = u.i + 1 < u.path.length ? edgeRoad(u.path[u.i], u.path[u.i + 1]) : null;
          lim = Math.min(r && r.t === 'primary' ? 14 : r && (r.t === 'service' || r.t === 'living_street') ? 6.5 : 11, cornerLimit(u, 70, 3.2));
        }
      }
    }
    // something ahead (other AI, the player on a patrol): slow down; a chasing car swings out to overtake
    const rx = -fz, rz = fx;
    let block = 99;
    for (let n = 0; n <= ctx.npcs.length; n++) {
      const o = n < ctx.npcs.length ? ctx.npcs[n] : null;
      if (o === u.npc) continue;
      if (!o && chasing) break; // the player is the target, not an obstacle
      const ox = (o ? o.x : car.x) - u.x, oz = (o ? o.z : car.z) - u.z, along = ox * fx + oz * fz;
      if (along <= 0 || along > 35 || Math.abs(ox * rx + oz * rz) > 2.3) continue;
      const ov = Math.max(0, o ? o.vx * fx + o.vz * fz : car.vx * fx + car.vz * fz), gap = along - 2.3 - (o ? Math.min(o.r, 6) : 2.3) - 2;
      block = Math.min(block, ov + (gap > 0 ? Math.sqrt(6 * gap) : 0));
    }
    if (block < lim) { if (chasing || (u.leave && u.v < 1.5)) { u.shiftT = 2.5; lim = Math.min(lim, block + (chasing ? 8 : 2.5)); } else lim = block; } // chase / leaving: swing out and pass
    if (u.shiftT > 0) u.shiftT -= dt;
    u.shift += ((u.shiftT > 0 ? -3 : 0) - u.shift) * Math.min(1, dt * 1.5);
    // steering: pure pursuit, limited by turning circle and grip
    const ax = tx - u.x, az = tz - u.z, lz = ax * fx + az * fz, lx = ax * rx + az * rz;
    let kc = clamp(2 * lx / (lx * lx + lz * lz || 1), -1 / RMIN, 1 / RMIN);
    if (lz < 0 && Math.abs(lx) < 2) kc = lx >= 0 ? 1 / RMIN : -1 / RMIN; // target behind: full lock
    const aLat = chasing ? 11 : 4;
    if (u.v * u.v * Math.abs(kc) > aLat) lim = Math.min(lim, Math.sqrt(aLat / Math.abs(kc)));
    const v0 = u.v, acc = chasing ? 6.5 : 2.2;
    if (lim > u.v) u.v = Math.min(lim, u.v + acc * dt); else u.v = Math.max(lim, u.v - (chasing ? 10 : 6) * dt);
    u.braking = u.v < v0 - 0.5 * dt;
    u.acc += ((u.v - v0) / dt - u.acc) * Math.min(1, dt * 6);
    u.yawRate = -kc * u.v;
    const nyaw = u.yaw + u.yawRate * dt, nx = u.x + Math.sin(nyaw) * u.v * dt, nz = u.z + Math.cos(nyaw) * u.v * dt;
    if (world.inBuilding(nx + Math.sin(nyaw) * 2.4, nz + Math.cos(nyaw) * 2.4) || world.inBuilding(nx, nz)) { u.v = 0; u.blockT = 3; } // never through houses
    else { u.yaw = nyaw; u.x = nx; u.z = nz; }
    fx = Math.sin(u.yaw); fz = Math.cos(u.yaw);
    u.spin += u.v * dt / S.R;
    u.steer += (-Math.atan(kc * 2.68) - u.steer) * Math.min(1, dt * 8);
    u.slip += (clamp(-u.yawRate * u.v * 0.012, -0.4, 0.4) * (chasing ? 1 : 0.2) - u.slip) * Math.min(1, dt * 4); // chase cars hang the tail out
    u.pitch += (clamp(-u.acc * 0.006, -0.035, 0.035) - u.pitch) * Math.min(1, dt * 5);
    u.roll += (clamp(u.yawRate * u.v * 0.005, -0.05, 0.05) - u.roll) * Math.min(1, dt * 5);
    u.npc.x = u.marker.x = u.x; u.npc.z = u.marker.z = u.z; u.npc.vx = fx * u.v; u.npc.vz = fz * u.v;
    u.stuckT = u.v < 0.5 && u.mode !== 'stop' && !(chasing && d < 12) ? u.stuckT + dt : 0;
    if (Math.abs(u.slip) > 0.15 && u.v > 8) { // tyre smoke from a sliding chase car
      u.smokeAcc += dt * 18 * Math.abs(u.slip);
      while (u.smokeAcc > 1) { u.smokeAcc--; const sd = Math.random() < 0.5 ? 0.7 : -0.7; ctx.smoke.emit(u.x - fx * 1.34 + fz * sd, 0.3, u.z - fz * 1.34 - fx * sd, u.npc.vx, u.npc.vz, Math.min(1, Math.abs(u.slip) * 2)); }
    }
  }
  function replanFromHere(u) { const seg = nearestSeg(u.x, u.z, 60); if (seg) attach(u, seg, near.t, Math.sin(u.yaw), Math.cos(u.yaw)); }

  // player <-> police: circles along both bodies, impulse pushes the player (the player is never moved directly)
  function collide(car, u) {
    const PL = ctx.carModel?.length || 4.5, PW = ctx.carModel?.width || 1.85, pr = PW / 2, ra = S.W / 2;
    if ((car.x - u.x) ** 2 + (car.z - u.z) ** 2 > ((PL + S.L) / 2 + 0.5) ** 2) return 0;
    const pfx = Math.sin(car.yaw), pfz = Math.cos(car.yaw), fx = Math.sin(u.yaw), fz = Math.cos(u.yaw);
    let pen = 0, nx = 0, nz = 0;
    for (let a = 0; a < 3; a++) {
      const oa = -S.L / 2 + ra + (S.L - 2 * ra) * a / 2, ax = u.x + fx * oa, az = u.z + fz * oa;
      for (let b = 0; b < 3; b++) {
        const ob = -PL / 2 + pr + (PL - 2 * pr) * b / 2, dx = car.x + pfx * ob - ax, dz = car.z + pfz * ob - az, d2 = dx * dx + dz * dz, rr = ra + pr;
        if (d2 < rr * rr) { const d = Math.sqrt(d2) || 0.001; if (rr - d > pen) { pen = rr - d; nx = dx / d; nz = dz / d; } }
      }
    }
    if (!pen) return 0;
    u.x -= nx * pen; u.z -= nz * pen;
    const avx = fx * u.v, avz = fz * u.v, rel = (car.vx - avx) * nx + (car.vz - avz) * nz;
    if (rel >= 0) return 0;
    const mP = (car.cfg.kg || 1400) * (car.tune?.mass || 1), mA = 1550, j = -1.35 * rel / (1 / mP + 1 / mA);
    car.vx += j / mP * nx; car.vz += j / mP * nz;
    u.v = Math.max(0, (avx - j / mA * nx) * fx + (avz - j / mA * nz) * fz);
    if (-rel > 1.2 && ctx.audio.hit && !ctx.audio.muted) ctx.audio.hit(-rel);
    return -rel;
  }

  // ---------------- drawing ----------------
  const _w = new THREE.Matrix4(), _l = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
  function place(u, night, blinkA) {
    const g = u.g;
    g.position.set(u.x, 0.03, u.z); g.rotation.set(u.pitch, u.yaw + u.slip, u.roll, 'YXZ'); g.updateMatrix(); g.updateMatrixWorld(true);
    const M = g.matrixWorld;
    for (let k = 0; k < 4; k++) {
      const [x, z, front] = WHEELS[k];
      _e.set(u.spin % (Math.PI * 2), front ? u.steer : 0, 0, 'YXZ'); _q.setFromEuler(_e); _p.set(x, S.R, z);
      wheels.setMatrixAt(u.k * 4 + k, _w.multiplyMatrices(M, _l.compose(_p, _q, ONE)));
    }
    const lit = u.mode === 'chase' || u.mode === 'stop';
    for (let k = 0; k < 6; k++) {
      lamps.setMatrixAt(u.k * 6 + k, _w.multiplyMatrices(M, lampM[k]));
      lamps.setColorAt(u.k * 6 + k, k < 2 ? (lit && (k === 0) === blinkA ? LC.blueOn : LC.blueOff) : k < 4 ? (night || lit ? LC.headOn : LC.headOff) : (u.braking || u.v < 0.3 ? LC.brake : LC.tail));
    }
  }

  // ---------------- sounds ----------------
  let siren = null, sirenPh = 0, noiseBuf = null;
  function sirenStep(dt, d, want) {
    const A = ctx.audio, ac = A.ctx; if (!ac) return;
    if (!siren) {
      if (!want) return;
      const o1 = ac.createOscillator(), o2 = ac.createOscillator(), lp = ac.createBiquadFilter(), g = ac.createGain();
      o1.type = 'sawtooth'; o2.type = 'square'; lp.type = 'lowpass'; lp.frequency.value = 2600; g.gain.value = 0;
      o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(A.master); o1.start(); o2.start();
      siren = { o1, o2, g };
    }
    const t = ac.currentTime, yelp = d < 45;
    sirenPh += dt / (yelp ? 0.34 : 3.8);
    const f = yelp ? 720 + 900 * (sirenPh % 1) : 640 + 760 * (0.5 - 0.5 * Math.cos(sirenPh * Math.PI * 2));
    siren.o1.frequency.setTargetAtTime(f, t, 0.012); siren.o2.frequency.setTargetAtTime(f * 1.004, t, 0.012);
    siren.g.gain.setTargetAtTime(want && !A.muted ? 0.012 + 0.16 * Math.max(0, 1 - d / 650) ** 2 : 0, t, 0.08);
  }
  function sirenStop() {
    if (!siren) return;
    const t = ctx.audio.ctx.currentTime; siren.g.gain.setTargetAtTime(0, t, 0.03);
    siren.o1.stop(t + 0.3); siren.o2.stop(t + 0.3); siren = null;
  }
  function shutter() {
    const A = ctx.audio, ac = A.ctx; if (!ac || A.muted) return;
    if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.06, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3; }
    const t = ac.currentTime, hp = ac.createBiquadFilter(), g = ac.createGain();
    hp.type = 'highpass'; hp.frequency.value = 1800; g.gain.value = 0.55; hp.connect(g); g.connect(A.master);
    for (const dt of [0, 0.085]) { const s = ac.createBufferSource(); s.buffer = noiseBuf; s.connect(hp); s.start(t + dt); }
    const o = ac.createOscillator(), og = ac.createGain(); o.frequency.value = 2900; og.gain.setValueAtTime(0.06, t + 0.15); og.gain.setTargetAtTime(0, t + 0.3, 0.02);
    o.connect(og); og.connect(A.master); o.start(t + 0.15); o.stop(t + 0.45);
    setTimeout(() => { hp.disconnect(); g.disconnect(); og.disconnect(); }, 800);
  }

  // ---------------- HUD ----------------
  ctx.css(`
    #pol { position: absolute; right: 26px; top: 64px; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; font-size: 13px; text-shadow: 0 1px 4px #000; }
    #pol .pf b { color: #ffd36a; } #pol .pf.bad b { color: #ff6a5a; }
    #pol .pc { font-size: 17px; font-weight: 900; font-style: italic; padding: 3px 12px; border-radius: 8px; background: #1d4fd6; animation: polblink .5s steps(1) infinite; }
    @keyframes polblink { 50% { background: #d61d2a; } }
    #pol .pt { width: 260px; background: #f3f0e4; color: #1b1b1b; text-shadow: none; border-radius: 6px; padding: 8px 12px 9px; text-align: left; line-height: 1.35;
      border-top: 6px solid #163c96; box-shadow: 0 6px 18px rgba(0,0,0,.5); transform-origin: top right; animation: poltk .45s cubic-bezier(.2,1.6,.4,1); }
    #pol .pt h4 { margin: 0 0 3px; font-size: 13px; letter-spacing: 2px; color: #163c96; } #pol .pt b { font-size: 17px; color: #b3121a; } #pol .pt i { font-size: 12px; opacity: .8; }
    @keyframes poltk { 0% { transform: scale(.3) rotate(-8deg); opacity: 0; } 100% { transform: none; opacity: 1; } }
    #polflash { position: fixed; inset: 0; background: #fff; opacity: 0; pointer-events: none; z-index: 7; }
  `);
  const hudEl = document.createElement('div'); hudEl.id = 'pol';
  hudEl.innerHTML = '<div class="pf"></div><div class="pc" style="display:none"></div><div class="pt" style="display:none"></div>';
  ctx.hud.appendChild(hudEl);
  const [finesEl, chaseEl, ticketEl] = hudEl.children;
  const flashEl = document.createElement('div'); flashEl.id = 'polflash'; document.body.appendChild(flashEl);
  let fines = { zl: 0, pkt: 0, n: 0 };
  try { fines = { ...fines, ...JSON.parse(localStorage.getItem(SAVE) || '{}') }; } catch { /* corrupt save: start fresh */ }
  function showFines() {
    finesEl.style.display = fines.n ? '' : 'none';
    finesEl.className = 'pf' + (fines.pkt >= 24 ? ' bad' : '');
    finesEl.innerHTML = `Mandaty: <b>${fines.zl.toLocaleString('pl-PL')} zł</b> · <b>${fines.pkt}</b> pkt karnych` + (fines.pkt >= 24 ? '<br>Ponad 24 pkt – prawko do oddania!' : '');
  }
  showFines();
  let ticketT = 0, chaseTxt = '';
  function ticket(title, money, lines) {
    ticketEl.innerHTML = `<h4>${title}</h4>${lines[0]}<br><b>${money}</b>${lines.slice(1).map(l => '<br><i>' + l + '</i>').join('')}`;
    ticketEl.style.display = 'none'; void ticketEl.offsetWidth; ticketEl.style.display = ''; ticketT = 7;
  }
  function addFine(zl, pkt) { fines.zl += zl; fines.pkt += pkt; fines.n++; localStorage.setItem(SAVE, JSON.stringify(fines)); showFines(); }
  let notes = [];
  function note(text, delay = 0) { notes.push([delay, text]); notes.sort((a, b) => a[0] - b[0]); }
  const JOKES = ['Uśmiech wyszedł ładnie – zdjęcie przyjdzie pocztą.', 'Gmina Pszczółki dziękuje za wsparcie budżetu.', 'Zdjęcie do albumu rodzinnego gratis.',
    'Mama dostanie list z CANARD-u.', 'Fotoradar pozdrawia i życzy miłego dnia.'];
  const STOPS = ['Dmuchamy w alkomat… 0,00 ‰. Brawo.', 'Panie kierowco, dokąd tak pędzimy?', 'Dokumenty do kontroli, poproszę.', 'Pościg nagrany – będzie hit na TikToku posterunku.'];
  const pick = a => a[(Math.random() * a.length) | 0];

  // ---------------- chase logic ----------------
  let enabled = true, chase = null, flashT = 0, flashAt = null, patrolT = rnd(25, 45), time = 0;
  function startChase(reason) {
    if (chase) return;
    chase = { t: 0, lost: 0, caught: 0, seen: false, backup: false, spawnT: 0 };
    let any = false;
    for (const u of units) if (u.on && !u.leave && u.mode === 'patrol' && u.d < 400) { u.mode = 'chase'; u.direct = false; replan(u); any = true; }
    if (!any) spawn('chase', true) || spawn('chase', false);
    note(reason, 1.5);
  }
  function endChase() {
    for (const u of units) if (u.on && u.mode === 'chase') { u.mode = 'patrol'; u.leave = true; u.direct = false; replanFromHere(u); }
    chase = null;
  }
  function chaseStep(dt, car) {
    chase.t += dt;
    let minD = 1e9, anyLos = false, n = 0;
    for (const u of units) if (u.on && u.mode === 'chase') { n++; minD = Math.min(minD, u.d); anyLos ||= u.los; }
    if (!n) { if ((chase.spawnT -= dt) <= 0) { chase.spawnT = 1; spawn('chase', false); } if (chase.t > 45) escaped(); return; }
    if (anyLos && minD < 450) { chase.seen = true; chase.lost = 0; }
    else if (chase.seen) chase.lost += dt;
    if ((chase.seen && (minD > 450 || chase.lost >= 12)) || (!chase.seen && chase.t > 45)) return escaped();
    if (minD < 6 && car.speed * 3.6 < 10) { if ((chase.caught += dt) >= 3) return caught(); } else chase.caught = 0;
    if (!chase.backup && chase.t > 20 && n < MAXU) { chase.backup = true; if (spawn('chase', false)) note('Wezwano wsparcie!'); }
  }
  function escaped() {
    ctx.addPoints(3000, 'UCIECZKA PRZED POLICJĄ!', '#4fd2ff');
    const car = ctx.car; ctx.fireworks.show(car.x + Math.sin(car.yaw) * 30, car.z + Math.cos(car.yaw) * 30, 3); ctx.audio.boom?.();
    endChase();
  }
  function caught() {
    ctx.flash('ZATRZYMANY! Mandat 500 zł', '#ff5a4f');
    addFine(500, 0);
    ticket('KONTROLA DROGOWA', '500 zł', ['Niezatrzymanie się do kontroli', pick(STOPS)]);
    for (const u of units) if (u.on && u.mode === 'chase') { u.mode = 'stop'; u.stopT = 4; u.direct = false; }
    chase = null;
  }
  function speedCameras(car, dt) {
    const kmh = Math.round(car.speed * 3.6);
    for (const c of cams) {
      const rx = car.x - c.x, rz = car.z - c.z, s = rx * c.ux + rz * c.uz, lat = Math.abs(rx * c.uz - rz * c.ux);
      if (c.cd > 0) c.cd -= dt;
      if (lat < 14 && Math.abs(s) < 25 && c.prev && Math.sign(s) !== Math.sign(c.prev) && kmh > TRIGGER && c.cd <= 0) {
        c.cd = 3;
        const [, zl, pkt] = fineFor(kmh - LIMIT);
        ctx.flash(`FOTORADAR! ${kmh} km/h`, '#ffffff');
        flashT = 0.16; flashAt = c; shutter();
        flashEl.style.transition = 'none'; flashEl.style.opacity = 0.85; void flashEl.offsetWidth; flashEl.style.transition = 'opacity .55s ease-out'; flashEl.style.opacity = 0;
        addFine(zl, pkt);
        const lines = [`Przekroczenie prędkości o ${kmh - LIMIT} km/h`];
        if (kmh - LIMIT > 50) lines.push('+ zatrzymanie prawa jazdy na 3 miesiące');
        lines.push(Math.random() < 0.4 ? `Za to byłoby ${Math.round(zl / 3.5)} pączków z piekarni Jędruś.` : pick(JOKES));
        ticket('FOTORADAR · ul. ' + c.name, `MANDAT: ${zl.toLocaleString('pl-PL')} zł, ${pkt} pkt karnych`, lines);
        startChase('POLICJA RUSZA W POŚCIG!');
      }
      c.prev = s;
    }
  }

  // ---------------- main update ----------------
  let px = 0, pz = 0;
  function update(dt) {
    const car = ctx.car; if (!car || !enabled) return;
    dt = Math.min(dt, 0.05);
    const active = ctx.mode === 'drive' && !ctx.pause && dt > 0;
    if (active) {
      time += dt;
      frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const jump = Math.hypot(car.x - px, car.z - pz) > 15; // a reset / teleport is not a pass through the camera
      if (jump) for (const c of cams) c.prev = 0;
      else speedCameras(car, dt);
      px = car.x; pz = car.z;
      for (const u of units) if (u.on) {
        drive(u, dt, car);
        const hit = collide(car, u);
        if (hit > 4 && u.mode === 'patrol' && !u.leave && !chase) startChase('Staranowałeś radiowóz! POŚCIG!');
        // a patrol that sees the player flying past starts a chase
        if (!chase && u.mode === 'patrol' && !u.leave && u.d < 50 && u.los && car.speed * 3.6 > 85) startChase('POLICJA CIĘ WIDZI! POŚCIG!');
        const vis = u.d < 60 || (u.d < 450 && frustum.containsPoint(_v.set(u.x, 1, u.z)));
        u.hidden = vis ? 0 : u.hidden + dt;
        if (u.mode !== 'chase' && (u.d > 520 || (u.d > 300 && u.hidden > 4) || (u.leave && u.d > 90 && u.hidden > 3))) deactivate(u);
        else if (u.stuckT > 6 && u.hidden > 1) { const m = u.mode; deactivate(u); if (m === 'chase') spawn('chase', false); }
      }
      if (chase) chaseStep(dt, car);
      else if (!liveCount && (patrolT -= dt) <= 0) { patrolT = rnd(45, 100); spawn('patrol', false); }
      for (const nt of notes) nt[0] -= dt;
      while (notes.length && notes[0][0] <= 0) ctx.flash(notes.shift()[1], '#6fa8ff');
    }
    // light: camera flash, else the blinking light bar of the nearest chasing car
    const blinkA = (time % 0.5) < 0.25, strobe = (time % 0.25) < 0.08;
    if (flashT > 0) { flashT -= dt; beacon.color.set('#ffffff'); beacon.intensity = 2500; beacon.distance = 70; beacon.position.set(flashAt.mx, 4.3, flashAt.mz); }
    else {
      let best = null; for (const u of units) if (u.on && (u.mode === 'chase' || u.mode === 'stop') && (!best || u.d < best.d)) best = u;
      if (best && best.d < 150) { beacon.color.set('#2f5cff'); beacon.distance = 32; beacon.intensity = strobe ? 70 : 12; beacon.position.set(best.x, 2.3, best.z); }
      else beacon.intensity = 0;
    }
    const night = ctx.sun.y < 0.08;
    for (const u of units) if (u.on) place(u, night, blinkA);
    wheels.instanceMatrix.needsUpdate = lamps.instanceMatrix.needsUpdate = lamps.instanceColor.needsUpdate = true;
    let sd = 1e9; for (const u of units) if (u.on && u.mode === 'chase') sd = Math.min(sd, u.d);
    sirenStep(dt, sd, active && !!chase && sd < 700);
    // HUD
    let txt = '';
    if (chase) {
      txt = chase.caught > 0 ? `ZATRZYMANIE… ${Math.ceil(3 - chase.caught)}` : !chase.seen ? `POŚCIG! Radiowóz jedzie${sd < 1e8 ? ': ' + Math.round(sd) + ' m' : '…'}`
        : chase.lost > 0 ? `ZGUBIŁEŚ ICH… ${Math.ceil(12 - chase.lost)} s` : `POŚCIG! ${Math.round(sd)} m`;
    }
    if (txt !== chaseTxt) { chaseTxt = txt; chaseEl.textContent = txt; chaseEl.style.display = txt ? '' : 'none'; }
    if (ticketT > 0 && (ticketT -= dt) <= 0) ticketEl.style.display = 'none';
  }

  // police + cameras on the round minimap (drawn over it right after the frame)
  const mmc = document.getElementById('mm'), mmx = mmc?.getContext('2d');
  function afterRender() {
    const car = ctx.car; if (!enabled || !mmx || ctx.mode !== 'drive' || mmc.classList.contains('hide')) return;
    const W = mmc.width, k = 1.6 / world.minimap.scale, a = Math.PI + car.yaw, ca = Math.cos(a), sa = Math.sin(a), R = W / 2 - 5;
    const dot = (x, z, r, col) => {
      const dx = (x - car.x) * k, dz = (z - car.z) * k, X = dx * ca - dz * sa, Y = dx * sa + dz * ca;
      if (X * X + Y * Y > R * R) return;
      mmx.fillStyle = col; mmx.beginPath(); mmx.arc(W / 2 + X, W / 2 + Y, r, 0, Math.PI * 2); mmx.fill(); mmx.stroke();
    };
    mmx.lineWidth = 1.5; mmx.strokeStyle = '#000';
    for (const c of cams) dot(c.mx, c.mz, 4, '#ffd200');
    for (const u of units) if (u.on) dot(u.x, u.z, 5, u.mode === 'chase' ? ((time % 0.5) < 0.25 ? '#2f6bff' : '#ff3b30') : '#9fb8ff');
  }

  function setEnabled(on) {
    enabled = on; root.visible = on; hudEl.style.display = on ? '' : 'none';
    obst.forEach((o, i) => { o[2] = on ? obstR[i] : 0; });
    for (const m of camMarkers) { const j = ctx.mapMarkers.indexOf(m); if (on && j < 0) ctx.mapMarkers.push(m); if (!on && j >= 0) ctx.mapMarkers.splice(j, 1); }
    if (!on) {
      chase = null; notes = []; ticketT = 0; ticketEl.style.display = 'none'; flashT = 0; beacon.intensity = 0;
      flashEl.style.transition = 'none'; flashEl.style.opacity = 0;
      for (const u of units) deactivate(u);
      sirenStop(); chaseTxt = ''; chaseEl.style.display = 'none';
    } else { patrolT = rnd(25, 45); px = ctx.car?.x ?? 0; pz = ctx.car?.z ?? 0; for (const c of cams) c.prev = 0; }
  }
  setEnabled(true);

  return {
    update, afterRender, setEnabled,
    _dbg: { cams, signs, units, startChase, spawn, get chase() { return chase; }, get siren() { return siren; }, fines: () => fines, deactivate, caught, escaped },
  };
}
