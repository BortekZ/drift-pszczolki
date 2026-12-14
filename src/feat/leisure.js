// Sport, parki, cmentarze, ogródki działkowe i PORD (data/feat_leisure.json from tools/feat_leisure.py).
// Every place is baked into a few merged meshes (one per material) and distance-culled as a whole.
// Extras: a giant football on the Stadion im. 500-lecia (goals count on the POTOK PSZCZÓŁKI scoreboard),
// the PORD skid pads are painted asphalt (drift practice, no scoring zone), grave candles (znicze) glow and flicker at night.
export async function init(ctx) {
  const { THREE, scene, world } = ctx;
  const D = await fetch('data/feat_leisure.json', { cache: 'no-store' }).then(r => r.json());
  const T0 = performance.now();
  let seed = 9173; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const pick = a => a[(rnd() * a.length) | 0], TAU = Math.PI * 2;
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _n3 = new THREE.Matrix3(), _c = new THREE.Color(), _c2 = new THREE.Color();

  // ---------------- polygon helpers ----------------
  const inPoly = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
  const segD = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - ax - dx * t, z - az - dz * t); };
  const edgeD = (x, z, p) => { let d = 1e9; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) d = Math.min(d, segD(x, z, p[j], p[j + 1], p[i], p[i + 1])); return d; };
  const area = p => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return a / 2; };
  const offsetRing = (p, d) => { // d > 0 = inward (mitred)
    const n = p.length / 2, s = area(p) > 0 ? 1 : -1, out = [];
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      let e1x = p[i * 2] - p[a * 2], e1z = p[i * 2 + 1] - p[a * 2 + 1], e2x = p[b * 2] - p[i * 2], e2z = p[b * 2 + 1] - p[i * 2 + 1];
      const l1 = Math.hypot(e1x, e1z) || 1, l2 = Math.hypot(e2x, e2z) || 1;
      const n1x = -e1z / l1 * s, n1z = e1x / l1 * s, n2x = -e2z / l2 * s, n2z = e2x / l2 * s, k = d / Math.max(0.3, 1 + n1x * n2x + n1z * n2z);
      out.push(p[i * 2] + (n1x + n2x) * k, p[i * 2 + 1] + (n1z + n2z) * k);
    }
    return out;
  };
  const roadD = (x, z) => { const r = world.roadAt(x, z); return r ? r.d : 99; };
  const blocked = (x, z, m = 0.8) => world.inBuilding(x, z) || roadD(x, z) < m;
  // map trees (from the aerial photo) in a 4 m hash: graves and benches keep clear of real trunks
  const TH = new Map(), tk = (x, z) => Math.floor(x / 4) * 100003 + Math.floor(z / 4);
  for (let i = 0; i < ctx.map.trees.length; i += 2) { const k = tk(ctx.map.trees[i], ctx.map.trees[i + 1]); (TH.get(k) || TH.set(k, []).get(k)).push(ctx.map.trees[i], ctx.map.trees[i + 1]); }
  const nearTree = (x, z, r) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const t = TH.get(tk(x + a * 4, z + b * 4)); if (t) for (let i = 0; i < t.length; i += 2) if (Math.hypot(t[i] - x, t[i + 1] - z) < r) return true; } return false; };
  // local frame of a rectangle: +u along angle ang, +v = u turned 90°; yaw (car convention) of +u
  const frame = (cx, cz, ang) => { const ux = Math.cos(ang), uz = Math.sin(ang); return { cx, cz, ux, uz, yaw: Math.atan2(ux, uz), w: (u, v) => [cx + u * ux - v * uz, cz + u * uz + v * ux], l: (x, z) => [(x - cx) * ux + (z - cz) * uz, -(x - cx) * uz + (z - cz) * ux] }; };

  // ---------------- textures ----------------
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
  const tex = (c, repeat = true, srgb = true) => { const t = new THREE.CanvasTexture(c); if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const noiseTex = (() => { const [c, g] = canvas(256, 256); g.fillStyle = '#e0e0e0'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 14000; i++) { const v = 170 + rnd() * 85 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2, 1 + rnd() * 2); } return tex(c); })();
  const alphaTex = (w, h, draw) => { const [c, g] = canvas(w, h); g.clearRect(0, 0, w, h); g.fillStyle = g.strokeStyle = '#fff'; draw(g, w, h); return tex(c); };
  const netTex = alphaTex(64, 64, (g, w) => { g.lineWidth = 2.5; for (const o of [0, 32]) { g.fillRect(o, 0, 2.5, w); g.fillRect(0, o, w, 2.5); } });                 // square net, 2 cells per tile
  const chainTex = alphaTex(64, 64, g => { g.lineWidth = 2.2; g.beginPath(); g.moveTo(0, 32); g.lineTo(32, 0); g.lineTo(64, 32); g.lineTo(32, 64); g.closePath(); g.stroke(); }); // diamond chain-link
  const barsTex = alphaTex(32, 256, (g, w, h) => { g.fillRect(12, 18, 7, h - 30); g.fillRect(0, 34, w, 6); g.fillRect(0, h - 26, w, 6); g.beginPath(); g.moveTo(9, 20); g.lineTo(15.5, 0); g.lineTo(22, 20); g.fill(); });
  const haloTex = (() => { const [c, g] = canvas(64, 64), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return tex(c, false); })();
  // signs: one 1024² atlas, shelf-packed
  const [signC, sg] = canvas(1024, 1024); let shX = 0, shY = 0, shH = 0;
  const region = (w, h, draw) => {
    if (shX + w > 1024) { shX = 0; shY += shH + 2; shH = 0; }
    const x = shX, y = shY; shX += w + 2; shH = Math.max(shH, h);
    sg.save(); sg.beginPath(); sg.rect(x, y, w, h); sg.clip(); sg.translate(x, y); draw(sg, w, h); sg.restore();
    return [x / 1024, 1 - (y + h) / 1024, (x + w) / 1024, 1 - y / 1024];
  };
  const board = (bg, fg, lines, border) => (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    if (border) { g.strokeStyle = border; g.lineWidth = 4; g.strokeRect(4, 4, w - 8, h - 8); }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [txt, size, y, col] of lines) { g.font = `bold ${size}px Arial, Helvetica, sans-serif`; if (col) g.fillStyle = col; g.fillText(txt, w / 2, h * y, w - 16); }
  };
  const SG = {
    stadium: region(1024, 72, board('#0f2a5c', '#ffd21a', [['STADION IM. 500-LECIA PSZCZÓŁEK', 46, 0.54]])),
    cem: region(512, 64, board('#1b1b1b', '#e9d9a0', [['CMENTARZ PARAFIALNY', 38, 0.54]])),
    lipowy: region(320, 80, board('#3d5a2a', '#f4f0e0', [['PARK LIPOWY', 40, 0.54]], '#e8dcb0')),
    brzozowy: region(320, 80, board('#3d5a2a', '#f4f0e0', [['PARK BRZOZOWY', 36, 0.54]], '#e8dcb0')),
    rod: region(512, 96, board('#2f5d34', '#ffffff', [['ROD „Pszczółka”', 40, 0.36], ['Rodzinne Ogrody Działkowe', 26, 0.74]], '#f2e6a0')),
    pord: region(512, 176, board('#1546a0', '#ffffff', [['PORD', 78, 0.3], ['Ośrodek Doskonalenia Techniki Jazdy', 27, 0.64], ['Pszczółki · ul. Żuławska 5', 22, 0.86, '#ffd21a']], '#ffffff')),
    plyta: region(320, 64, board('#ffffff', '#c8102e', [['PŁYTA POŚLIZGOWA', 32, 0.55]], '#c8102e')),
    meta: region(256, 64, (g, w, h) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#fff'; g.fillRect(i * 16, j * 16, 16, 16); } g.fillStyle = 'rgba(200,16,46,0.92)'; g.fillRect(36, 10, 184, 44); g.fillStyle = '#fff'; g.font = 'bold 30px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('START / META', 128, 33); }),
    drift: region(320, 96, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#ffffff'; g.font = 'bold 84px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DRIFT', w / 2, h / 2 + 4); }),
    potok: region(256, 64, board('#ffd21a', '#111111', [['POTOK PSZCZÓŁKI', 30, 0.55]])),
  };
  const signTex = tex(signC, false);
  // flags: 3 rows (Polska, PORD, chequered)
  const flagTex = (() => {
    const [c, g] = canvas(256, 384);
    g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#dc143c'; g.fillRect(0, 64, 256, 64);
    g.fillStyle = '#1546a0'; g.fillRect(0, 128, 256, 128); g.fillStyle = '#fff'; g.font = 'bold 64px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('PORD', 128, 194);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f4'; g.fillRect(i * 32, 256 + j * 32, 32, 32); }
    return tex(c, false);
  })();

  // ---------------- materials ----------------
  const GU = { uT: { value: 0 }, uN: { value: 0 } };
  const alphaMat = map => new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.35 });
  const MAT = {
    matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }),
    gloss: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.75 }),
    ground: new THREE.MeshStandardMaterial({ vertexColors: true, map: noiseTex, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    wet: new THREE.MeshStandardMaterial({ vertexColors: true, map: noiseTex, roughness: 0.22, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    halo: new THREE.MeshBasicMaterial({ vertexColors: true, map: haloTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }),
    net: alphaMat(netTex), chain: alphaMat(chainTex), bars: alphaMat(barsTex),
    sign: new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.5, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    flag: new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.8 }),
  };
  MAT.glow.onBeforeCompile = sh => { // candles (fl >= 0 = flicker phase) and lamps (fl < 0): dim by day, bright at night
    Object.assign(sh.uniforms, GU);
    sh.vertexShader = 'attribute float fl;\nuniform float uT, uN;\n' + sh.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      vColor.rgb *= fl < 0.0 ? mix(0.22, 1.9, uN) : mix(0.62, 1.5, uN) * (1.0 + uN * 0.3 * sin(uT * 9.0 + fl * 50.0) * sin(uT * 3.7 + fl * 23.0));`);
  };
  MAT.flag.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, GU);
    sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed += objectNormal * sin(uT * 5.5 - uv.x * 7.0 + position.y * 0.7) * 0.16 * uv.x;`);
  };

  // ---------------- mesh baking: buckets per (place, material) ----------------
  const buckets = new Map(); let PL = null;
  const place = (id, x, z, far = 600) => (PL = { id, x, z, far });
  const B = mat => { const k = PL.id + '|' + mat; let b = buckets.get(k); if (!b) buckets.set(k, b = { place: PL, mat, pos: [], nor: [], col: [], uv: [], fl: [], idx: [] }); return b; };
  const flatGeo = g => { g = g.toNonIndexed(); g.computeVertexNormals(); return g; };
  const G = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl6: new THREE.CylinderGeometry(0.5, 0.5, 1, 6), cyl8: new THREE.CylinderGeometry(0.5, 0.5, 1, 8), cyl12: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
    taper: new THREE.CylinderGeometry(0.25, 0.5, 1, 8), cone: new THREE.CylinderGeometry(0, 0.5, 1, 7), ico: new THREE.IcosahedronGeometry(0.5, 0),
    tyre: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
    gable: flatGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 3).rotateX(-Math.PI / 2).translate(0, 0.25, 0).scale(1 / 0.866, 1 / 0.75, 1)),
    tunnel: new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2),
    ring: new THREE.TorusGeometry(0.5, 0.03, 4, 14).rotateX(Math.PI / 2),
    flagQ: new THREE.PlaneGeometry(1, 1, 8, 1).translate(0.5, 0, 0),
    jar: (() => { // candle glass: hexagonal prism with a top (no bottom), 16 triangles
      const pos = [], nor = [], n = 6;
      for (let k = 0; k < n; k++) {
        const a0 = k / n * TAU, a1 = (k + 1) / n * TAU, x0 = Math.sin(a0) / 2, z0 = Math.cos(a0) / 2, x1 = Math.sin(a1) / 2, z1 = Math.cos(a1) / 2;
        pos.push(x0, 0, z0, x1, 0, z1, x1, 1, z1, x0, 0, z0, x1, 1, z1, x0, 1, z0);
        for (const [x, z] of [[x0, z0], [x1, z1], [x1, z1], [x0, z0], [x1, z1], [x0, z0]]) nor.push(x * 2, 0, z * 2);
        if (k > 0 && k < n - 1) { pos.push(0, 1, 0.5, x0, 1, z0, x1, 1, z1); nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2)); return g;
    })(),
  };
  // bake template g with transform into bucket; capCol = colour for upward faces (candle lids); uvT = [su, sv, ou, ov]
  function bake(mat, g, col, x, y, z, sx, sy, sz, yaw = 0, pitch = 0, roll = 0, fl = -1, capCol = null, uvT = null) {
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ')), _s.set(sx, sy, sz));
    _n3.getNormalMatrix(_m);
    const b = B(mat), P = g.attributes.position.array, N = g.attributes.normal.array, UV = g.attributes.uv.array, I = g.index ? g.index.array : null, e = _m.elements, n = _n3.elements, base = b.pos.length / 3;
    _c.set(col); if (capCol) _c2.set(capCol);
    for (let i = 0, k = 0; i < P.length; i += 3, k += 2) {
      const px = P[i], py = P[i + 1], pz = P[i + 2], nx = N[i], ny = N[i + 1], nz = N[i + 2];
      b.pos.push(e[0] * px + e[4] * py + e[8] * pz + e[12], e[1] * px + e[5] * py + e[9] * pz + e[13], e[2] * px + e[6] * py + e[10] * pz + e[14]);
      const ax = n[0] * nx + n[3] * ny + n[6] * nz, ay = n[1] * nx + n[4] * ny + n[7] * nz, az = n[2] * nx + n[5] * ny + n[8] * nz, l = Math.hypot(ax, ay, az) || 1;
      b.nor.push(ax / l, ay / l, az / l);
      const c = capCol && ny > 0.9 ? _c2 : _c; b.col.push(c.r, c.g, c.b);
      b.uv.push(uvT ? UV[k] * uvT[0] + uvT[2] : UV[k], uvT ? UV[k + 1] * uvT[1] + uvT[3] : UV[k + 1]); b.fl.push(fl);
    }
    if (I) for (let i = 0; i < I.length; i++) b.idx.push(base + I[i]); else for (let i = 0; i < P.length / 3; i++) b.idx.push(base + i);
  }
  // box with its base on y0: centre (x, z), size w (local x) × h × d (local z, = forward of yaw)
  const box = (mat, col, x, y0, z, w, h, d, yaw = 0, pitch = 0) => bake(mat, G.box, col, x, y0 + h / 2, z, w, h, d, yaw, pitch);
  const post = (mat, col, x, z, r, h, y0 = 0, g = G.cyl8) => bake(mat, g, col, x, y0 + h / 2, z, r * 2, h, r * 2);
  // bar between two 3D points (square section)
  const bar = (mat, col, a, b, t = 0.06) => { const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz); bake(mat, G.box, col, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, t, t, l, Math.atan2(dx, dz), -Math.asin(dy / (l || 1))); };
  function quad(mat, A, Bq, C, Dq, col, uv = [0, 0, 1, 0, 1, 1, 0, 1], fl = -1) { // A B C D around; horizontal quads are turned to face up
    const ux = Bq[0] - A[0], uy = Bq[1] - A[1], uz = Bq[2] - A[2], vx = Dq[0] - A[0], vy = Dq[1] - A[1], vz = Dq[2] - A[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const flip = ny < -0.5, b = B(mat), base = b.pos.length / 3; if (flip) { nx = -nx; ny = -ny; nz = -nz; }
    _c.set(col);
    const pts = [A, Bq, C, Dq];
    for (let k = 0; k < 4; k++) { const P = pts[k]; b.pos.push(P[0], P[1], P[2]); b.nor.push(nx, ny, nz); b.col.push(_c.r, _c.g, _c.b); b.uv.push(uv[k * 2], uv[k * 2 + 1]); b.fl.push(fl); }
    if (flip) b.idx.push(base, base + 2, base + 1, base, base + 3, base + 2); else b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const flat = (mat, a, b, c, d, y, col) => quad(mat, [a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], [d[0], y, d[1]], col);
  function poly(mat, ring, y, col, holes = []) { // filled polygon (triangulated), facing up
    const V = r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(new THREE.Vector2(r[i], r[i + 1])); return o; };
    const c = V(ring), hs = holes.map(V), all = c.concat(...hs), faces = THREE.ShapeUtils.triangulateShape(c, hs);
    const b = B(mat), base = b.pos.length / 3; _c.set(col);
    for (const v of all) { b.pos.push(v.x, y, v.y); b.nor.push(0, 1, 0); b.col.push(_c.r, _c.g, _c.b); b.uv.push(0, 0); b.fl.push(-1); }
    for (const [i, j, k] of faces) {
      const up = (all[j].y - all[i].y) * (all[k].x - all[i].x) - (all[j].x - all[i].x) * (all[k].y - all[i].y) > 0;
      if (up) b.idx.push(base + i, base + j, base + k); else b.idx.push(base + i, base + k, base + j);
    }
  }
  // flat ribbon along a polyline (mitred); col = colour or (segment index) => colour
  function ribbon(mat, p, w, y, col, closed = false) {
    const n = p.length / 2, L = [], R = [];
    for (let i = 0; i < n; i++) {
      const a = closed ? (i + n - 1) % n : Math.max(0, i - 1), b = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
      const d1x = p[i * 2] - p[a * 2], d1z = p[i * 2 + 1] - p[a * 2 + 1], d2x = p[b * 2] - p[i * 2], d2z = p[b * 2 + 1] - p[i * 2 + 1];
      const l1 = Math.hypot(d1x, d1z) || 1, l2 = Math.hypot(d2x, d2z) || 1;
      let nx = -(d1z / l1 + d2z / l2), nz = d1x / l1 + d2x / l2; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
      const dot = (-d2z / l2) * nx + (d2x / l2) * nz, k = w / 2 / Math.max(0.5, Math.abs(dot) || 1);
      L.push([p[i * 2] + nx * k, p[i * 2 + 1] + nz * k]); R.push([p[i * 2] - nx * k, p[i * 2 + 1] - nz * k]);
    }
    for (let i = 0; i < (closed ? n : n - 1); i++) { const j = (i + 1) % n; flat(mat, L[i], L[j], R[j], R[i], y, typeof col === 'function' ? col(i) : col); }
  }
  // polyline resampled into pieces of ~len metres (for kerbs / dashed lines)
  const resample = (p, len, closed = false) => {
    const q = closed ? p.concat(p.slice(0, 2)) : p, o = [q[0], q[1]]; let carry = 0;
    for (let i = 0; i + 3 < q.length; i += 2) {
      const dx = q[i + 2] - q[i], dz = q[i + 3] - q[i + 1], l = Math.hypot(dx, dz);
      let t = len - carry; for (; t < l; t += len) o.push(q[i] + dx * t / l, q[i + 1] + dz * t / l);
      carry = l - (t - len);
    }
    o.push(q[q.length - 2], q[q.length - 1]); return o;
  };
  const circlePts = (cx, cz, r, n = 64, a0 = 0, a1 = TAU) => { const o = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; o.push(cx + Math.cos(a) * r, cz + Math.sin(a) * r); } return o; };
  const ringPaint = (cx, cz, r, w, y, col, n = 72) => ribbon('paint', circlePts(cx, cz, r, n).slice(0, -2), w, y, col, true);
  const disc = (mat, cx, cz, r, y, col, n = 48) => poly(mat, circlePts(cx, cz, r, n).slice(0, -2), y, col);
  // sign quad facing direction yaw, bottom at y0, with a board behind it
  function sign(rg, x, y0, z, yaw, w, h, backing = '#2a2a2a') {
    const rx = Math.cos(yaw), rz = -Math.sin(yaw), nx = Math.sin(yaw), nz = Math.cos(yaw), o = 0.03;
    quad('sign', [x - rx * w / 2 + nx * o, y0, z - rz * w / 2 + nz * o], [x + rx * w / 2 + nx * o, y0, z + rz * w / 2 + nz * o], [x + rx * w / 2 + nx * o, y0 + h, z + rz * w / 2 + nz * o], [x - rx * w / 2 + nx * o, y0 + h, z - rz * w / 2 + nz * o], '#ffffff', [rg[0], rg[1], rg[2], rg[1], rg[2], rg[3], rg[0], rg[3]]);
    if (backing) box('matte', backing, x - nx * 0.02, y0 - 0.05, z - nz * 0.02, w + 0.1, h + 0.1, 0.08, yaw);
  }
  // vertical alpha-textured panel between two ground points (nets, chain-link, bars); tile = metres per texture repeat
  const panel = (mat, col, ax, az, bx, bz, y0, y1, tile, tileV = tile) => { const l = Math.hypot(bx - ax, bz - az); quad(mat, [ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], col, [0, 0, l / tile, 0, l / tile, (y1 - y0) / tileV, 0, (y1 - y0) / tileV]); };
  const segs = []; // collision segments, registered at the end
  // fence along a polyline; leaves gaps where streets cross and where `gaps` ([x, z, half width]) are
  function fence(p, closed, o) {
    const { mat = 'chain', col = '#2f5a37', h = 2, tile = 0.12, every = 2.5, postCol = col, postR = 0.035, gaps = [], solid = true } = o;
    const q = resample(p, every, closed);
    let run = null;
    const flush = () => { if (run && run.length >= 4) for (let i = 0; i + 3 < run.length; i += 2) segs.push(run[i], run[i + 1], run[i + 2], run[i + 3]); run = null; };
    for (let i = 0; i + 3 < q.length; i += 2) {
      const ax = q[i], az = q[i + 1], bx = q[i + 2], bz = q[i + 3], mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (Math.hypot(bx - ax, bz - az) < 0.05) continue;
      const gap = gaps.some(g => Math.hypot(mx - g[0], mz - g[1]) < g[2]) || roadD(mx, mz) < 0.6 || world.inBuilding(mx, mz);
      if (gap) { flush(); continue; }
      if (o.wall) { o.wall(ax, az, bx, bz); } else panel(mat, col, ax, az, bx, bz, o.y0 || 0, h, tile);
      if (o.postFn) o.postFn(ax, az, bx, bz); else post('metal', postCol, ax, az, postR, h + 0.05);
      if (solid) { if (!run) run = [ax, az]; run.push(bx, bz); }
    }
    flush();
  }

  // ---------------- small furniture ----------------
  function bench(x, z, yaw) { // park bench: concrete legs, wooden slats, backrest; faces yaw
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    for (const s of [-0.75, 0.75]) box('matte', '#8a8780', x + rx * s - fx * 0.05, 0, z + rz * s - fz * 0.05, 0.12, 0.45, 0.55, yaw);
    for (let k = 0; k < 3; k++) box('matte', '#8a5a34', x + fx * (0.15 - k * 0.15), 0.45, z + fz * (0.15 - k * 0.15), 1.8, 0.04, 0.12, yaw);
    for (let k = 0; k < 2; k++) box('matte', '#8a5a34', x - fx * (0.3 + k * 0.03), 0.62 + k * 0.17, z - fz * (0.3 + k * 0.03), 1.8, 0.12, 0.04, yaw, -0.2);
    segs.push(x - rx * 0.9, z - rz * 0.9, x + rx * 0.9, z + rz * 0.9);
  }
  function bin(x, z) { post('metal', '#2e4a30', x, z, 0.04, 0.8); bake('metal', G.cyl8, '#3b5a3a', x, 0.62, z, 0.42, 0.5, 0.42); world.addCircle(x, z, 0.25); }
  function parkLamp(x, z) { // black lantern lamp
    post('metal', '#1e1e1e', x, z, 0.06, 3.6); bake('metal', G.cone, '#1e1e1e', x, 4.05, z, 0.55, 0.25, 0.55);
    bake('glow', G.cyl6, '#fff0c8', x, 3.8, z, 0.34, 0.36, 0.34, 0, 0, 0, -1);
    world.addCircle(x, z, 0.12); lampPts.push(x, z);
  }
  const lampPts = [];
  const GRANITE = ['#1d1d20', '#2a2a2e', '#36353a', '#4a4642', '#5a3832', '#6e6a66', '#8b8680', '#3c4048', '#2d2420', '#7a6e64'];
  const CANDLE = ['#d0101a', '#d0101a', '#d0101a', '#c8101e', '#ff8a10', '#ffb020', '#e8c63a', '#f2efe4', '#1f9a3a', '#7a2aa8', '#2a5ad0'];
  const FLOWER = ['#f2d22a', '#f4f0e6', '#b0203a', '#8a3aa8', '#e86a1a', '#e2507a'];
  function candle(x, y, z, k = 1) { // znicz: coloured glass + gold lid, flickers at night
    const col = pick(CANDLE), h = (0.12 + rnd() * 0.14) * k, r = (0.045 + rnd() * 0.03) * k;
    bake('glow', G.jar, col, x, y, z, r * 2, h, r * 2, rnd() * 3, 0, 0, rnd(), '#b08a30');
    return col;
  }

  // ======================================================================================
  // STADION IM. 500-LECIA PSZCZÓŁEK (+ bieżnia), Potok Pszczółki
  // ======================================================================================
  const S = D.stadium, sp = S.pitch;
  const st = (() => {
    const e0 = Math.hypot(sp[2] - sp[0], sp[3] - sp[1]), e1 = Math.hypot(sp[4] - sp[2], sp[5] - sp[3]);
    const cx = (sp[0] + sp[2] + sp[4] + sp[6]) / 4, cz = (sp[1] + sp[3] + sp[5] + sp[7]) / 4;
    const long = e1 > e0 ? [sp[4] - sp[2], sp[5] - sp[3]] : [sp[2] - sp[0], sp[3] - sp[1]];
    const F = frame(cx, cz, Math.atan2(long[1], long[0]));
    let Ut = 0, Vt = 0; for (let i = 0; i < S.track.length; i += 2) { const [u, v] = F.l(S.track[i], S.track[i + 1]); Ut = Math.max(Ut, Math.abs(u)); Vt = Math.max(Vt, Math.abs(v)); }
    const [, dv] = F.l(...S.dressing);
    return { F, L: Math.max(e0, e1), W: Math.min(e0, e1), Ut, Vt, sv: dv < 0 ? -1 : 1 };
  })();
  function footballPitch(F, L, W, y, full) { // mowing stripes + FIFA-style markings scaled to the pitch
    const n = 12, m = 2.5;
    for (let i = 0; i < n; i++) { const u0 = -L / 2 - m + (L + 2 * m) * i / n, u1 = u0 + (L + 2 * m) / n; flat('ground', F.w(u0, -W / 2 - m), F.w(u1, -W / 2 - m), F.w(u1, W / 2 + m), F.w(u0, W / 2 + m), y, i % 2 ? '#4d8a32' : '#5c9c3d'); }
    const ly = y + 0.008, lw = 0.12, white = '#f2f2ee', line = pts => ribbon('paint', pts.flatMap(([u, v]) => F.w(u, v)), lw, ly, white);
    const box2 = (u0, u1, v) => line([[u0, -v], [u1, -v], [u1, v], [u0, v]]);
    ribbon('paint', [[-L / 2, -W / 2], [L / 2, -W / 2], [L / 2, W / 2], [-L / 2, W / 2]].flatMap(([u, v]) => F.w(u, v)), lw, ly, white, true);
    line([[0, -W / 2], [0, W / 2]]);
    const k = full ? 1 : Math.min(1, W / 50), cr = 9.15 * k;
    ribbon('paint', circlePts(0, 0, cr, 56).slice(0, -2).reduce((o, _, i, a) => i % 2 ? o : o.concat(F.w(a[i], a[i + 1])), []), lw, ly, white, true);
    for (const s of [-1, 1]) {
      const pa = 16.5 * k, pw = Math.min(20.16 * k, W / 2 - 3), ga = 5.5 * k, gw = Math.min(9.16 * k, pw - 2), spot = 11 * k;
      box2(s * L / 2, s * (L / 2 - pa), pw); box2(s * L / 2, s * (L / 2 - ga), gw);
      disc('paint', ...F.w(s * (L / 2 - spot), 0), 0.13, ly, white, 10);
      const arc = []; for (let i = 0; i <= 40; i++) { const a = -Math.PI / 2 + Math.PI * i / 40, u = s * (L / 2 - spot) - s * Math.cos(a) * cr, v = Math.sin(a) * cr; if (s * u < L / 2 - pa - 0.02) arc.push(...F.w(u, v)); }
      if (arc.length >= 4) ribbon('paint', arc, lw, ly, white);
      for (const t of [-1, 1]) { const c = []; for (let i = 0; i <= 8; i++) { const a = Math.PI / 2 * i / 8; c.push(...F.w(s * (L / 2 - Math.sin(a)), t * (W / 2 - Math.cos(a)))); } ribbon('paint', c, lw, ly, white); }
    }
    disc('paint', ...F.w(0, 0), 0.15, ly, white, 10);
  }
  function goal(F, s, HL, gw, gh, dep, postCol = '#f6f6f2') { // posts + crossbar + sloped net; s = which end
    const P = (u, v, y) => { const [x, z] = F.w(s * u, v); return [x, y, z]; };
    for (const v of [-gw, gw]) { const [x, , z] = P(HL, v, 0); post('gloss', postCol, x, z, 0.06, gh); world.addCircle(x, z, 0.12); }
    bar('gloss', postCol, P(HL, -gw, gh), P(HL, gw, gh), 0.12);
    const net = '#e8e8e8', back = HL + dep, top = HL + dep * 0.45;
    quad('net', P(back, -gw, 0), P(back, gw, 0), P(top, gw, gh), P(top, -gw, gh), net, [0, 0, gw * 2 / 0.24, 0, gw * 2 / 0.24, gh / 0.24, 0, gh / 0.24]);
    quad('net', P(HL, -gw, gh), P(HL, gw, gh), P(top, gw, gh), P(top, -gw, gh), net, [0, 0, gw * 2 / 0.24, 0, gw * 2 / 0.24, dep / 0.24, 0, dep / 0.24]);
    for (const v of [-gw, gw]) quad('net', P(HL, v, 0), P(back, v, 0), P(top, v, gh), P(HL, v, gh), net, [0, 0, dep / 0.24, 0, dep / 0.24, gh / 0.24, 0, gh / 0.24]);
    bar('metal', '#bfc3c6', P(back, -gw, 0.03), P(back, gw, 0.03), 0.05);
    for (const v of [-gw, gw]) { bar('metal', '#bfc3c6', P(HL, v, 0.03), P(back, v, 0.03), 0.05); bar('metal', '#bfc3c6', P(back, v, 0), P(top, v, gh), 0.04); }
    const a = P(HL, -gw, 0), b = P(back, -gw, 0), c = P(back, gw, 0), d = P(HL, gw, 0);
    segs.push(a[0], a[2], b[0], b[2], b[0], b[2], c[0], c[2], c[0], c[2], d[0], d[2]);
  }
  {
    const { F, L, W, Ut, Vt, sv } = st; place('stadium', F.cx, F.cz, 1100);
    footballPitch(F, L, W, 0.03, true);
    for (const s of [-1, 1]) goal(F, s, L / 2, 3.66, 2.44, 2.0);
    // corner flags
    for (const s of [-1, 1]) for (const t of [-1, 1]) { const [x, z] = F.w(s * L / 2, t * W / 2); post('gloss', '#f4f4f0', x, z, 0.02, 1.5); quad('matte', [x, 1.5, z], [x + 0.35, 1.5, z + 0.1], [x + 0.35, 1.2, z + 0.1], [x, 1.2, z], '#ffd21a'); }
    // tartan track: outer = OSM ring, inner 6.4 m in; lane lines
    const outer = S.track, inner = offsetRing(outer, 6.4);
    poly('ground', outer, 0.028, '#a1432e', [inner]);
    for (let k = 0; k <= 5; k++) ribbon('paint', offsetRing(outer, 0.15 + k * 1.22), 0.05, 0.037, '#f0ece4', true);
    // grandstand on the dressing-room side: 6 concrete tiers, bee-striped yellow/black seats, roof
    const v0 = sv * (Vt + 1.8), SL = 30, tiers = 6, td = 0.85, tr = 0.42, yawIn = sv > 0 ? F.yaw + Math.PI / 2 : F.yaw - Math.PI / 2; // seats face the pitch
    for (let k = 0; k < tiers; k++) {
      const v = v0 + sv * (td * k + td / 2), [x, z] = F.w(0, v);
      box('matte', k % 2 ? '#a9a59d' : '#b3afa6', x, 0, z, SL, tr * (k + 1), td, yawIn);
      for (let i = 0; i < SL / 0.5 - 1; i++) {
        const u = -SL / 2 + 0.5 + i * 0.5, [sx, sz] = F.w(u, v + sv * 0.05), [bx, bz] = F.w(u, v + sv * 0.27), y = tr * (k + 1);
        const c = (Math.floor(i / 5) + k) % 2 ? '#141414' : '#f2c200';
        box('gloss', c, sx, y + 0.3, sz, 0.42, 0.05, 0.38, yawIn); box('gloss', c, bx, y + 0.33, bz, 0.42, 0.36, 0.05, yawIn);
        box('metal', '#555', sx, y, sz, 0.08, 0.3, 0.2, yawIn);
      }
    }
    const back = v0 + sv * td * tiers, rearH = tr * tiers;
    for (const u of [-SL / 2, -SL / 6, SL / 6, SL / 2]) { const [x, z] = F.w(u, back + sv * 0.2); post('metal', '#9aa0a6', x, z, 0.1, rearH + 3.3); world.addCircle(x, z, 0.2); }
    { const [x, z] = F.w(0, v0 + sv * td * tiers / 2 - sv * 0.4); box('metal', '#c3c8cc', x, rearH + 2.6, z, SL + 1.2, 0.1, td * tiers + 2, yawIn, -0.12 * 1); }
    { const [x, z] = F.w(0, v0 - sv * 1.35); sign(SG.stadium, x, rearH + 1.65, z, yawIn, 15, 1.05, '#0f2a5c'); }
    for (let i = 0; i <= 12; i++) { const [x, z] = F.w(-SL / 2 + i * SL / 12, v0 - sv * 0.1); post('metal', '#d0d4d8', x, z, 0.025, 1.1); }
    bar('metal', '#d0d4d8', [...F.w(-SL / 2, v0 - sv * 0.1)].flatMap((c, i) => i ? [1.1, c] : [c]), [...F.w(SL / 2, v0 - sv * 0.1)].flatMap((c, i) => i ? [1.1, c] : [c]), 0.05);
    { const c = [F.w(-SL / 2, v0), F.w(SL / 2, v0), F.w(SL / 2, back), F.w(-SL / 2, back)]; for (let i = 0; i < 4; i++) segs.push(...c[i], ...c[(i + 1) % 4]); }
    // dugouts (ławki rezerwowych) between the touchline and the track on the stand side
    for (const u of [-7, 7]) {
      const [x, z] = F.w(u, sv * (W / 2 + 2.6)), [bx, bz] = F.w(u, sv * (W / 2 + 3.3));
      box('gloss', '#2a6fb0', bx, 0, bz, 5, 2.1, 0.08, yawIn); box('gloss', '#9fc3e0', x, 2.05, z, 5, 0.06, 1.5, yawIn);
      for (const e of [-2.5, 2.5]) { const [ex, ez] = F.w(u + e, sv * (W / 2 + 2.6)); box('gloss', '#9fc3e0', ex, 0, ez, 0.06, 2.1, 1.5, yawIn); }
      const [sx, sz] = F.w(u, sv * (W / 2 + 3.0)); box('gloss', '#f2c200', sx, 0.42, sz, 4.6, 0.06, 0.45, yawIn);
      const c = [F.w(u - 2.5, sv * (W / 2 + 1.85)), F.w(u + 2.5, sv * (W / 2 + 1.85)), F.w(u + 2.5, sv * (W / 2 + 3.35)), F.w(u - 2.5, sv * (W / 2 + 3.35))];
      for (let i = 1; i < 4; i++) segs.push(...c[i - 1], ...c[i]);
    }
    // floodlight masts (maszty oświetleniowe) at the four corners outside the track
    for (const s of [-1, 1]) for (const t of [-1, 1]) {
      const [x, z] = F.w(s * (L / 2 - 4), t * (Vt + 5)), H = 22, yaw = Math.atan2(F.cx - x, F.cz - z);
      bake('metal', G.taper, '#a9aeb3', x, H / 2, z, 0.7, H, 0.7); world.addCircle(x, z, 0.45);
      bake('metal', G.box, '#7d8288', x + Math.sin(yaw) * 0.3, H + 0.9, z + Math.cos(yaw) * 0.3, 3.4, 2.2, 0.25, yaw, 0.35);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
        const ox = (i - 1.5) * 0.8, oy = (j - 0.5) * 1.0, rx = Math.cos(yaw), rz = -Math.sin(yaw);
        bake('glow', G.box, '#fff6e0', x + rx * ox + Math.sin(yaw) * (0.45 + oy * 0.34), H + 0.9 + oy * 0.94, z + rz * ox + Math.cos(yaw) * (0.45 + oy * 0.34), 0.62, 0.42, 0.08, yaw, 0.35, 0, -1);
      }
    }
    // ball-catch nets (piłkochwyty) behind both ends
    for (const s of [-1, 1]) {
      const u = s * (Ut + 2.5), hw = 22, H = 7;
      for (let v = -hw; v <= hw; v += 5.5) { const [x, z] = F.w(u, v); post('metal', '#3d5a40', x, z, 0.06, H); }
      const [ax, az] = F.w(u, -hw), [bx, bz] = F.w(u, hw);
      panel('net', '#25452a', ax, az, bx, bz, 0, H, 0.24); bar('metal', '#3d5a40', [ax, H, az], [bx, H, bz], 0.04);
      segs.push(ax, az, bx, bz);
    }
    // scoreboard on the far side, facing the stand
    { const [x, z] = F.w(0, -sv * (Vt + 3.5)), yaw = Math.atan2(F.cx - x, F.cz - z), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      for (const s of [-2.6, 2.6]) { post('metal', '#62676d', x + rx * s, z + rz * s, 0.12, 4.2); world.addCircle(x + rx * s, z + rz * s, 0.2); }
      box('matte', '#1a1a1a', x, 3.0, z, 7.2, 3.6, 0.3, yaw);
      st.board = { x: x + Math.sin(yaw) * 0.16, z: z + Math.cos(yaw) * 0.16, yaw }; }
  }

  // ======================================================================================
  // OTHER PITCHES: Orlik-style multi courts, school football pitch, athletics
  // ======================================================================================
  D.pitches.forEach((P, i) => {
    const [cx, cz, ang, hu, hv] = P.obb, F = frame(cx, cz, ang), L = hu * 2, W = hv * 2;
    place('pitch' + i, cx, cz, 650);
    if (P.sport === 'soccer') {
      footballPitch(F, L - 3, W - 3, 0.03, false);
      for (const s of [-1, 1]) goal(F, s, L / 2 - 1.5, 2.5, 2.0, 1.4);
      for (const s of [-1, 1]) { const u = s * (L / 2 + 1); const [ax, az] = F.w(u, -hv + 2), [bx, bz] = F.w(u, hv - 2); fence([ax, az, bx, bz], false, { mat: 'net', col: '#25452a', h: 5, tile: 0.24, every: 4, postCol: '#3d5a40', postR: 0.05 }); }
      return;
    }
    if (P.sport === 'athletics') { // tartan with sprint lanes and a long-jump sand pit
      flat('ground', F.w(-hu, -hv), F.w(hu, -hv), F.w(hu, hv), F.w(-hu, hv), 0.03, '#a1432e');
      for (let k = 0; k <= 6; k++) { const v = hv - 1 - k * 1.22; ribbon('paint', [...F.w(-hu + 2, v), ...F.w(hu - 2, v)], 0.05, 0.037, '#f0ece4'); }
      for (const u of [-hu + 4, hu - 6]) ribbon('paint', [...F.w(u, hv - 1), ...F.w(u, hv - 1 - 6 * 1.22)], 0.08, 0.037, '#f0ece4');
      const pu = hu - 6, pv = -hv + 4;
      flat('ground', F.w(pu - 4, pv - 1.5), F.w(pu + 4, pv - 1.5), F.w(pu + 4, pv + 1.5), F.w(pu - 4, pv + 1.5), 0.035, '#d9c58c');
      for (const [a, b] of [[[-4, -1.5], [4, -1.5]], [[4, -1.5], [4, 1.5]], [[4, 1.5], [-4, 1.5]], [[-4, 1.5], [-4, -1.5]]]) { const A = F.w(pu + a[0], pv + a[1]), Bq = F.w(pu + b[0], pv + b[1]); box('matte', '#8a6a44', (A[0] + Bq[0]) / 2, 0, (A[1] + Bq[1]) / 2, 0.12, 0.12, Math.hypot(Bq[0] - A[0], Bq[1] - A[1]), Math.atan2(Bq[0] - A[0], Bq[1] - A[1])); }
      return;
    }
    // multi: red PU surround, blue court, white lines, handball goals, basketball hoops, 4 m wire fence (Orlik)
    flat('ground', F.w(-hu, -hv), F.w(hu, -hv), F.w(hu, hv), F.w(-hu, hv), 0.03, '#9c3e2e');
    const cu = hu - 1.5, cv = hv - 1.5;
    flat('ground', F.w(-cu, -cv), F.w(cu, -cv), F.w(cu, cv), F.w(-cu, cv), 0.034, '#2f6f8f');
    const ly = 0.042, white = '#f2f2ee';
    ribbon('paint', [[-cu, -cv], [cu, -cv], [cu, cv], [-cu, cv]].flatMap(([u, v]) => F.w(u, v)), 0.08, ly, white, true);
    ribbon('paint', [...F.w(0, -cv), ...F.w(0, cv)], 0.08, ly, white);
    ribbon('paint', circlePts(0, 0, Math.min(3, cv * 0.4), 40).slice(0, -2).reduce((o, _, i, a) => i % 2 ? o : o.concat(F.w(a[i], a[i + 1])), []), 0.08, ly, white, true);
    const ar = Math.min(6, cv - 0.5);
    for (const s of [-1, 1]) {
      const pts = []; for (let i = 0; i <= 32; i++) { const a = -Math.PI / 2 + Math.PI * i / 32; pts.push(...F.w(s * (cu - Math.cos(a) * ar), Math.sin(a) * ar)); }
      ribbon('paint', pts, 0.08, ly, '#f2d22a');
      goal(F, s, cu, 1.5, 2.0, 1.0, '#d8262a');
      // basketball hoop on the long side, facing across the court
      for (const t of [-1, 1]) {
        if (W < 14) continue;
        const [x, z] = F.w(s * cu * 0.5, t * (cv + 0.9)), yaw = Math.atan2(...F.w(s * cu * 0.5, 0).map((c, k) => c - [x, z][k]));
        post('metal', '#30343a', x, z, 0.07, 3.3); world.addCircle(x, z, 0.15);
        const fx = Math.sin(yaw), fz = Math.cos(yaw);
        box('gloss', '#f4f4f4', x + fx * 0.9, 2.9, z + fz * 0.9, 1.8, 1.05, 0.04, yaw); box('matte', '#d8262a', x + fx * 0.93, 3.05, z + fz * 0.93, 0.59, 0.45, 0.01, yaw);
        bar('metal', '#30343a', [x, 3.25, z], [x + fx * 0.9, 3.25, z + fz * 0.9], 0.06);
        bake('metal', G.ring, '#e0601a', x + fx * 1.15, 3.05, z + fz * 1.15, 0.46, 1, 0.46);
      }
    }
    const fr = [...F.w(-hu - 0.6, -hv - 0.6), ...F.w(hu + 0.6, -hv - 0.6), ...F.w(hu + 0.6, hv + 0.6), ...F.w(-hu - 0.6, hv + 0.6)];
    fence(fr, true, { mat: 'chain', col: '#2c5a34', h: 4, tile: 0.1, every: 2.6, postCol: '#2c5a34', postR: 0.04, gaps: [[...F.w(0, hv + 0.6), 1.1]] });
  });

  // ======================================================================================
  // PLAYGROUNDS (place zabaw): swings, slide, climbing frame, sandpit, seesaw, benches
  // ======================================================================================
  const PG = ['#d8322a', '#f2c230', '#2f6fd0', '#38a04a', '#ee7a1a'];
  const kit = {
    swing(F, u, v) { // two A-frames, top bar, two seats on chains
      const c = pick(PG), H = 2.3, half = 1.6;
      for (const s of [-1, 1]) for (const t of [-1, 1]) { const [ax, az] = F.w(u + s * half, v + t * 0.9), [tx, tz] = F.w(u + s * half, v); bar('metal', c, [ax, 0, az], [tx, H, tz], 0.07); }
      const [ax, az] = F.w(u - half, v), [bx, bz] = F.w(u + half, v); bar('metal', c, [ax, H, az], [bx, H, bz], 0.08);
      for (const s of [-0.7, 0.7]) { const [x, z] = F.w(u + s, v); for (const e of [-0.2, 0.2]) { const [cx, cz] = F.w(u + s + e, v); bar('metal', '#9a9a9a', [cx, H, cz], [cx, 0.45, cz], 0.015); } box('gloss', pick(PG), x, 0.42, z, 0.18, 0.04, 0.45, F.yaw); }
      world.addCircle(...F.w(u - half, v), 0.6); world.addCircle(...F.w(u + half, v), 0.6);
    },
    slide(F, u, v) { // tower, ladder, roof, chute
      const c = pick(PG), [x, z] = F.w(u - 0.8, v), h = 1.5;
      for (const s of [-0.6, 0.6]) for (const t of [-0.6, 0.6]) { const [px, pz] = F.w(u - 0.8 + s, v + t); post('matte', '#9b6a3c', px, pz, 0.06, 2.6); }
      box('matte', '#9b6a3c', x, h, z, 1.3, 0.08, 1.3, F.yaw);
      bake('gloss', G.cone, c, x, 2.9, z, 2.0, 0.7, 2.0, F.yaw + Math.PI / 4);
      for (let k = 0; k < 5; k++) { const [lx, lz] = F.w(u - 1.6, v); box('matte', '#9b6a3c', lx, 0.3 * k + 0.25, lz, 0.6, 0.05, 0.12, F.yaw); }
      const [mx, mz] = F.w(u + 0.65, v), len = 3.2, ang = Math.asin((h - 0.25) / len);
      box('gloss', pick(PG.filter(p => p !== c)), mx, (h + 0.25) / 2 - 0.05, mz, 0.62, 0.06, len * Math.cos(ang) + 0.1, F.yaw, ang);
      for (const s of [-0.31, 0.31]) { const [ex, ez] = F.w(u + 0.65, v + s); box('gloss', '#e4e4e4', ex, (h + 0.25) / 2 + 0.07, ez, 0.04, 0.16, len * Math.cos(ang), F.yaw, ang); }
      world.addCircle(x, z, 1.0); world.addCircle(mx, mz, 0.7);
    },
    climb(F, u, v) { // cube climbing frame (drabinki)
      const c = pick(PG), s = 1.0, H = 2.0;
      const P = (a, b, y) => { const [x, z] = F.w(u + a, v + b); return [x, y, z]; };
      for (const a of [-s, s]) for (const b of [-s, s]) bar('metal', c, P(a, b, 0), P(a, b, H), 0.06);
      for (let y = 0.5; y <= H + 0.01; y += 0.5) for (const [a0, b0, a1, b1] of [[-s, -s, s, -s], [s, -s, s, s], [s, s, -s, s], [-s, s, -s, -s]]) bar('metal', y === H ? c : '#c9c9c9', P(a0, b0, y), P(a1, b1, y), 0.035);
      world.addCircle(...F.w(u, v), 1.2);
    },
    sand(F, u, v) { // sandpit with a wooden frame
      const s = 1.4; flat('ground', F.w(u - s, v - s), F.w(u + s, v - s), F.w(u + s, v + s), F.w(u - s, v + s), 0.06, '#dcc690');
      for (const [a, b, l, yo] of [[0, -s, 2 * s, 0], [0, s, 2 * s, 0], [-s, 0, 2 * s, 1], [s, 0, 2 * s, 1]]) { const [x, z] = F.w(u + a, v + b); box('matte', '#a8784a', x, 0, z, 0.16, 0.25, l + 0.16, F.yaw + yo * Math.PI / 2); }
      bake('gloss', G.ico, '#e8402a', ...(([x, z]) => [x, 0.12, z])(F.w(u + 0.4, v - 0.3)), 0.25, 0.25, 0.25);
    },
    seesaw(F, u, v) {
      const [x, z] = F.w(u, v); box('metal', pick(PG), x, 0, z, 0.25, 0.5, 0.25, F.yaw);
      box('gloss', pick(PG), x, 0.42, z, 0.3, 0.06, 3.2, F.yaw, 0.18);
      for (const s of [-1.4, 1.4]) { const [hx, hz] = F.w(u + s, v); post('metal', '#333', hx, hz, 0.02, 0.25, 0.5 + s * 0.12); }
      world.addCircle(x, z, 0.5);
    },
  };
  D.playgrounds.forEach((P, i) => {
    const [cx, cz, ang, hu, hv] = P.obb, F = frame(cx, cz, ang); place('play' + i, cx, cz, 450);
    poly('ground', offsetRing(P.p, 0.2), 0.03, '#cdb88a');
    const order = ['swing', 'slide', 'climb', 'sand', 'seesaw'], cell = 4.6, rows = hv > 4.6 ? [-hv / 2, hv / 2] : [0];
    let k = 0;
    for (const v of rows) for (let u = -hu + cell / 2 + 0.3; u <= hu - cell / 2 + 0.3; u += cell) { const [x, z] = F.w(u, v); if (inPoly(x, z, P.p)) kit[order[k++ % order.length]](F, u, v); }
    if (k === 0) kit.swing(F, 0, 0);
    const [bx, bz] = F.w(0, -hv + 0.6); if (!blocked(bx, bz)) bench(bx, bz, F.yaw - Math.PI / 2);
  });

  // ======================================================================================
  // PARKS + recreation ground: benches, bins and lantern lamps along the paths, name boards
  // ======================================================================================
  [...D.parks, ...D.recreation.map(r => ({ n: '', p: r.p }))].forEach((P, i) => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let k = 0; k < P.p.length; k += 2) { x0 = Math.min(x0, P.p[k]); x1 = Math.max(x1, P.p[k]); z0 = Math.min(z0, P.p[k + 1]); z1 = Math.max(z1, P.p[k + 1]); }
    place('park' + i, (x0 + x1) / 2, (z0 + z1) / 2, 450);
    let placed = 0, dB = 6, dL = 12, side = 1;
    const along = (q, benchEvery, lampEvery, off) => {
      for (let k = 0; k + 3 < q.length; k += 2) {
        const dx = q[k + 2] - q[k], dz = q[k + 3] - q[k + 1], l = Math.hypot(dx, dz); if (l < 0.01) continue;
        const tx = dx / l, tz = dz / l;
        for (let t = 0; t < l; t += 1) {
          dB -= 1; dL -= 1;
          const mx = q[k] + tx * t, mz = q[k + 1] + tz * t;
          if (!inPoly(mx, mz, P.p)) continue;
          if (dB <= 0) {
            const bx = mx - tz * side * off, bz = mz + tx * side * off;
            if (!blocked(bx, bz, 1) && !nearTree(bx, bz, 1.6)) { bench(bx, bz, Math.atan2(tz * side, -tx * side)); placed++; if (placed % 2) { const ex = bx + tx * 1.4, ez = bz + tz * 1.4; if (!blocked(ex, ez, 1)) bin(ex, ez); } dB = benchEvery; side = -side; }
          }
          if (dL <= 0 && lampEvery) { const lx = mx + tz * side * (off - 0.2), lz = mz - tx * side * (off - 0.2); if (!blocked(lx, lz, 1) && !nearTree(lx, lz, 1)) { parkLamp(lx, lz); dL = lampEvery; } }
        }
      }
    };
    for (const q of ctx.map.paths) {
      let inside = false; for (let k = 0; k < q.length && !inside; k += 2) inside = inPoly(q[k], q[k + 1], P.p);
      if (inside) along(q, 24, 28, 1.6);
      // the namesake young trees along the paths: lime trees (lipy) in Park Lipowy, birches (brzozy) in Park Brzozowy
      const birch = P.n === 'Park Brzozowy'; if (!inside || !(birch || P.n === 'Park Lipowy')) continue;
      const tq = resample(q, 11);
      for (let k = 2, s = 1; k + 1 < tq.length; k += 2, s = -s) {
        const dx = tq[k] - tq[k - 2], dz = tq[k + 1] - tq[k - 1], l = Math.hypot(dx, dz) || 1, x = tq[k] - dz / l * s * 3.6, z = tq[k + 1] + dx / l * s * 3.6;
        if (!inPoly(x, z, P.p) || blocked(x, z, 1.5) || nearTree(x, z, 3)) continue;
        const h = 4.5 + rnd() * 2.5;
        post('matte', birch ? '#e8e4da' : '#5a4632', x, z, birch ? 0.09 : 0.11, h * 0.55, 0, G.cyl6);
        if (birch) for (let b = 0; b < 3; b++) box('matte', '#262422', x, 0.5 + b * 0.7 + rnd() * 0.3, z, 0.19, 0.07, 0.19, rnd() * 3);
        bake('matte', G.ico, birch ? '#7fa04a' : '#4f7a32', x, h * 0.62, z, birch ? 1.9 : 3.0, birch ? h * 0.7 : h * 0.55, birch ? 1.9 : 3.0, rnd() * 3);
        world.addCircle(x, z, 0.2);
      }
    }
    if (!placed) along(offsetRing(P.p, 3).concat(offsetRing(P.p, 3).slice(0, 2)), 14, 0, 0); // no paths: benches round the edge, facing in
    const rg = P.n === 'Park Lipowy' ? SG.lipowy : P.n === 'Park Brzozowy' ? SG.brzozowy : null;
    if (rg && P.gate) {
      const [gx, gz, nx, nz] = P.gate, x = gx - nx * 1.5, z = gz - nz * 1.5, yaw = Math.atan2(nx, nz), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      for (const s of [-1.1, 1.1]) { post('matte', '#5a3c22', x + rx * s, z + rz * s, 0.07, 2.2); world.addCircle(x + rx * s, z + rz * s, 0.12); }
      sign(rg, x, 1.25, z, yaw, 2.2, 0.55, '#5a3c22');
      ctx.mapMarkers.push({ x: gx, z: gz, color: '#4caf50', label: P.n });
    }
  });

  // ======================================================================================
  // CEMETERIES: alleys, rows of graves, znicze, thujas, wall with brick pillars, gate, big cross
  // ======================================================================================
  const halo = [];
  D.cemeteries.forEach((C, ci) => {
    const [cx, cz, ang, hu, hv] = C.obb, F = frame(cx, cz, ang), [gx, gz, gnx, gnz] = C.gate;
    place('cem' + ci, cx, cz, 520);
    const [gu, gv] = F.l(gx - gnx * 7, gz - gnz * 7); // just inside the gate: the cross and the entrance path
    const ok = (x, z, m) => inPoly(x, z, C.p) && edgeD(x, z, C.p) > m;
    // alleys: main along u, cross alleys every 32 m, path from the gate
    const crossU = []; for (let u = -hu + 26; u < hu - 12; u += 32) crossU.push(u);
    const alley = (pts, w, col) => { let run = []; const q = resample(pts, 2); for (let k = 0; k < q.length; k += 2) { if (ok(q[k], q[k + 1], 1.2)) run.push(q[k], q[k + 1]); else { if (run.length >= 4) ribbon('ground', run, w, 0.035, col); run = []; } } if (run.length >= 4) ribbon('ground', run, w, 0.035, col); };
    alley([...F.w(-hu, 0), ...F.w(hu, 0)], 3.2, '#a39d92');
    for (const u of crossU) alley([...F.w(u, -hv), ...F.w(u, hv)], 2.2, '#9a9282');
    const gIn = F.w(gu, gv), gOut = [gx - gnx * 0.5, gz - gnz * 0.5];
    ribbon('ground', [...gOut, ...gIn, ...F.w(gu, 0)], 3, 0.036, '#a39d92');
    const clearOf = (u, v, w) => Math.abs(v) < 2.4 || crossU.some(c => Math.abs(u - c) < 1.6 + w / 2) || (Math.abs(u - gu) < 2.2 + w / 2 && Math.sign(v) === Math.sign(gv) && Math.abs(v) < Math.abs(gv) + 2) || Math.hypot(u - gu, v - gv) < 7;
    // graves
    const gateD = Math.hypot(hu, hv) * 2;
    let graves = 0, candles = 0;
    for (const s of [-1, 1]) for (let k = 0; ; k++) {
      const vFoot = 2.5 + k * 3.4; if (vFoot > hv) break;
      const v = s * (vFoot + 1.05), yaw = s > 0 ? F.yaw - Math.PI / 2 : F.yaw + Math.PI / 2; // grave forward = foot -> head
      let run = null;
      const endRun = () => { if (run) { const a = F.w(run[0], s * vFoot), b = F.w(run[1], s * vFoot), c = F.w(run[0], s * (vFoot + 2.1)), d = F.w(run[1], s * (vFoot + 2.1)); segs.push(...a, ...b, ...c, ...d); run = null; } };
      for (let u = -hu + 1; u < hu - 1;) {
        const w = rnd() < 0.22 ? 2.0 : 1.05, uc = u + w / 2; u += w + 0.55;
        const [x, z] = F.w(uc, v), fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
        const corners = [[-w / 2, -1.05], [w / 2, -1.05], [w / 2, 1.05], [-w / 2, 1.05]];
        if (clearOf(uc, v, w) || !corners.every(([a, b]) => ok(x + rx * a + fx * b, z + rz * a + fz * b, 1.6)) || nearTree(x, z, 1.8) || blocked(x, z, 1.5)) { endRun(); continue; }
        const occ = ci === 0 ? 0.94 : 0.95 - 0.55 * Math.min(1, Math.hypot(x - gx, z - gz) / gateD); // the new cemetery fills up from the gate
        if (rnd() > occ) { endRun(); continue; }
        run = run ? [run[0], uc + w / 2] : [uc - w / 2, uc + w / 2];
        graves++;
        const L = (a, b) => [x + rx * a + fx * b, z + rz * a + fz * b];
        const type = rnd(), candleSpots = [];
        if (type < 0.68) { // polished granite: base, cover slab, headstone (+ cross / plaque)
          const c = pick(GRANITE), c2 = rnd() < 0.5 ? c : pick(GRANITE);
          box('gloss', c, x, 0, z, w, 0.22, 2.0, yaw);
          box('gloss', c2, ...(([a, b]) => [a, 0.22, b])(L(0, -0.1)), w - 0.1, 0.06, 1.7, yaw);
          const hh = 0.7 + rnd() * 0.45, [hx, hz] = L(0, 0.93);
          box('gloss', c2, hx, 0.22, hz, w * 0.9, hh, 0.12, yaw);
          if (rnd() < 0.45) { box('gloss', c2, hx, 0.22 + hh, hz, 0.08, 0.42, 0.08, yaw); box('gloss', c2, hx, 0.22 + hh + 0.24, hz, 0.3, 0.07, 0.08, yaw); }
          const [px, pz] = L(0, 0.86); box('metal', '#c9a44a', px, 0.22 + hh * 0.45, pz, Math.min(0.5, w * 0.5), hh * 0.35, 0.012, yaw);
          for (let n = 1 + Math.floor(rnd() * 3.4); n > 0; n--) candleSpots.push(L((rnd() - 0.5) * (w - 0.3), 0.45 + rnd() * 0.35), 0.28);
          if (rnd() < 0.3) candleSpots.push(L((rnd() - 0.5) * (w - 0.3), -0.75), 0.28);
          if (rnd() < 0.55) { const [fx2, fz2] = L((rnd() - 0.5) * (w - 0.4), 0.05 + rnd() * 0.3), r = 0.3 + rnd() * 0.15; bake('matte', G.ico, pick(FLOWER), fx2, 0.3 + r * 0.25, fz2, r, r * 0.6, r); }
        } else if (type < 0.92) { // older: terrazzo curb, ivy or soil inside, concrete stone or an iron cross
          const c = pick(['#b5b0a6', '#9c968c', '#a8a194', '#8f8a80']);
          for (const a of [-1, 1]) { box('matte', c, ...L(a * (w / 2 - 0.06), 0), 0.12, 0.2, 2.0, yaw); box('matte', c, ...L(0, a * 0.94), w, 0.2, 0.12, yaw); }
          box('matte', rnd() < 0.5 ? '#3c5a2c' : '#5a4a34', x, 0, z, w - 0.22, 0.16, 1.76, yaw);
          const [hx, hz] = L(0, 0.95);
          if (rnd() < 0.55) { bake('metal', G.box, '#1c1c1c', hx, 0.65, hz, 0.06, 1.3, 0.06, yaw); bake('metal', G.box, '#1c1c1c', hx, 1.0, hz, 0.55, 0.06, 0.06, yaw); }
          else box('matte', c, hx, 0.2, hz, w * 0.8, 0.6 + rnd() * 0.3, 0.14, yaw);
          for (let n = Math.floor(rnd() * 2.6); n > 0; n--) candleSpots.push(L((rnd() - 0.5) * (w - 0.4), 0.55 + rnd() * 0.25), 0.2);
        } else { // fresh grave: soil mound, wooden cross, wreaths and lots of candles
          box('matte', '#5a4330', x, 0, z, w - 0.1, 0.3, 1.9, yaw);
          const [hx, hz] = L(0, 0.9); box('matte', '#6a4a2c', hx, 0, hz, 0.09, 1.5, 0.09, yaw); box('matte', '#6a4a2c', hx, 1.1, hz, 0.6, 0.09, 0.09, yaw);
          for (let n = 0; n < 5; n++) { const [wx, wz] = L((rnd() - 0.5) * (w - 0.2), -0.7 + n * 0.32); const r = 0.45 + rnd() * 0.2; bake('matte', G.ico, pick(FLOWER), wx, 0.33, wz, r, 0.22, r, rnd() * 3); }
          for (let n = 4 + Math.floor(rnd() * 5); n > 0; n--) candleSpots.push(L((rnd() - 0.5) * (w - 0.2), 0.3 + rnd() * 0.5), 0.3);
        }
        for (let n = 0; n < candleSpots.length; n += 2) { const col = candle(candleSpots[n][0], candleSpots[n + 1], candleSpots[n][1]); candles++; if (n === 0) halo.push(candleSpots[n][0], candleSpots[n + 1] + 0.02, candleSpots[n][1], col); }
        if (rnd() < 0.1) { const [tx, tz] = L((w / 2 + 0.25) * (rnd() < 0.5 ? -1 : 1), 0.8), h = 1.5 + rnd() * 1.4; bake('matte', G.cone, rnd() < 0.5 ? '#2c4a28' : '#36552e', tx, h / 2, tz, 0.75, h, 0.75, rnd() * 3); }
      }
      endRun();
    }
    // tall thujas/spruces along the wall
    const tq = resample(offsetRing(C.p, 1.1).concat(offsetRing(C.p, 1.1).slice(0, 2)), 9);
    for (let k = 0; k + 1 < tq.length; k += 2) { if (Math.hypot(tq[k] - gx, tq[k + 1] - gz) < 6 || nearTree(tq[k], tq[k + 1], 2) || blocked(tq[k], tq[k + 1], 1)) continue; const h = 3.5 + rnd() * 3; bake('matte', G.cone, rnd() < 0.5 ? '#25402a' : '#2f4d2c', tq[k], h / 2, tq[k + 1], 1.4, h, 1.4, rnd() * 3); }
    // wall: low concrete base + iron bars between brick pillars; gate with an arch and the parish sign
    fence(offsetRing(C.p, 0.3), true, {
      every: 3, h: 1.75, gaps: [[gx, gz, 2.4]],
      wall: (ax, az, bx, bz) => { const l = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az); box('matte', '#a39e94', (ax + bx) / 2, 0, (az + bz) / 2, 0.26, 0.45, l, yaw); panel('bars', '#1b1b1b', ax, az, bx, bz, 0.45, 1.75, 0.15, 1.3); },
      postFn: (ax, az) => { box('matte', '#8d4b36', ax, 0, az, 0.44, 1.95, 0.44); box('matte', '#b3ada2', ax, 1.95, az, 0.54, 0.08, 0.54); },
    });
    { const rx = -gnz, rz = gnx, yaw = Math.atan2(gnx, gnz), W2 = 2.2;
      for (const s of [-1, 1]) { const px = gx + rx * s * (W2 + 0.3), pz = gz + rz * s * (W2 + 0.3); box('matte', '#8d4b36', px, 0, pz, 0.6, 2.6, 0.6, yaw); box('matte', '#b3ada2', px, 2.6, pz, 0.7, 0.1, 0.7, yaw); world.addCircle(px, pz, 0.4); }
      bar('metal', '#1b1b1b', [gx - rx * W2, 3.3, gz - rz * W2], [gx + rx * W2, 3.3, gz + rz * W2], 0.1);
      for (const s of [-1, 1]) bar('metal', '#1b1b1b', [gx + rx * s * W2, 2.6, gz + rz * s * W2], [gx + rx * s * W2, 3.3, gz + rz * s * W2], 0.08);
      bake('metal', G.box, '#c9a44a', gx, 3.75, gz, 0.07, 0.8, 0.07, yaw); bake('metal', G.box, '#c9a44a', gx, 3.9, gz, 0.4, 0.07, 0.07, yaw);
      sign(SG.cem, gx + gnx * 0.06, 2.7, gz + gnz * 0.06, yaw, 3.6, 0.45, null);
      panel('bars', '#1b1b1b', gx - rx * W2, gz - rz * W2, gx + rx * W2, gz + rz * W2, 0.05, 1.9, 0.15, 1.85); // closed gate wings
      segs.push(gx - rx * W2, gz - rz * W2, gx + rx * W2, gz + rz * W2);
      // big cross inside the gate, with candles at its foot
      const [kx, kz] = gIn; box('gloss', '#5a5650', kx, 0, kz, 1.3, 0.5, 1.3, yaw); box('matte', '#4a3020', kx, 0.5, kz, 0.24, 5, 0.24, yaw); box('matte', '#4a3020', kx, 3.8, kz, 2.2, 0.24, 0.24, yaw);
      world.addCircle(kx, kz, 0.8);
      for (let n = 0; n < 14; n++) { const a = rnd() * TAU, r = 0.35 + rnd() * 0.25; const col = candle(kx + Math.cos(a) * r, 0.5, kz + Math.sin(a) * r, 1.2); if (n % 4 === 0) halo.push(kx + Math.cos(a) * r, 0.52, kz + Math.sin(a) * r, col); }
      // green waste container + bench by the gate
      const [cx2, cz2] = [kx + rx * 4.5, kz + rz * 4.5]; if (ok(cx2, cz2, 1)) { box('matte', '#2f6b3a', cx2, 0, cz2, 1.6, 1.25, 1.0, yaw); world.addCircle(cx2, cz2, 0.9); }
      const [bx, bz] = [kx - rx * 4.5, kz - rz * 4.5]; if (ok(bx, bz, 1)) bench(bx, bz, yaw + Math.PI);
    }
    ctx.mapMarkers.push({ x: cx, z: cz, color: '#d0101a', label: ci === 0 ? 'Stary cmentarz' : 'Nowy cmentarz' });
    (st.cem ||= []).push({ graves, candles });
  });
  // night glow on the slabs under the candles (one additive quad per grave)
  for (let i = 0; i < halo.length; i += 4) {
    const x = halo[i], y = halo[i + 1], z = halo[i + 2], s = 0.75;
    place('halo' + Math.round(x / 400) + '_' + Math.round(z / 400), x, z, 420);
    quad('halo', [x - s, y, z - s], [x + s, y, z - s], [x + s, y, z + s], [x - s, y, z + s], halo[i + 3]);
  }

  // ======================================================================================
  // ALLOTMENTS (ROD): alleys, plots with sheds, polytunnels, beds, low fences
  // ======================================================================================
  D.allotments.forEach((A, ai) => {
    const [cx, cz, ang, hu, hv] = A.obb, F = frame(cx, cz, ang), [gx, gz, gnx, gnz] = A.gate;
    place('rod' + ai, cx, cz, 500);
    const ok = (x, z, m) => inPoly(x, z, A.p) && edgeD(x, z, A.p) > m;
    const SHED = ['#5d7a4a', '#7a5236', '#d9cfb0', '#5d7fa3', '#e8e4dc', '#c98f8f', '#8a9a5a', '#a0522d'];
    for (let va = -48; va <= 48; va += 48) {
      if (Math.abs(va) > hv - 6) continue;
      const q = resample([...F.w(-hu, va), ...F.w(hu, va)], 2); let run = [];
      for (let k = 0; k < q.length; k += 2) { if (ok(q[k], q[k + 1], 1)) run.push(q[k], q[k + 1]); else { if (run.length >= 4) ribbon('ground', run, 3.5, 0.035, '#9a8f78'); run = []; } }
      if (run.length >= 4) ribbon('ground', run, 3.5, 0.035, '#9a8f78');
      for (const s of [-1, 1]) for (let u = -hu + 2; u + 14 < hu; u += 14.5) {
        const v0 = va + s * 2.2, v1 = va + s * 22.2, uc = u + 7;
        const cs = [F.w(u, v0), F.w(u + 14, v0), F.w(u + 14, v1), F.w(u, v1)];
        if (!cs.every(([x, z]) => ok(x, z, 0.5)) || cs.some(([x, z]) => blocked(x, z, 0.5)) || Math.hypot(...F.w(uc, (v0 + v1) / 2).map((c, k) => c - [gx, gz][k])) < 12) continue;
        if (rnd() < 0.06) continue; // abandoned plot
        // fences: front (with a wicket gap) and one side
        const [f0x, f0z] = cs[0], [f1x, f1z] = cs[1], [mx, mz] = F.w(uc, v0), [m0x, m0z] = F.w(uc - 0.6, v0), [m1x, m1z] = F.w(uc + 0.6, v0);
        panel('chain', '#3a5a3a', f0x, f0z, m0x, m0z, 0, 1.2, 0.1); panel('chain', '#3a5a3a', m1x, m1z, f1x, f1z, 0, 1.2, 0.1);
        panel('chain', '#3a5a3a', ...cs[0], ...cs[3], 0, 1.0, 0.1);
        for (const [px, pz] of [cs[0], cs[1], [m0x, m0z], [m1x, m1z], cs[3]]) post('metal', '#3a5a3a', px, pz, 0.03, 1.25);
        segs.push(f0x, f0z, m0x, m0z, m1x, m1z, f1x, f1z);
        // shed (altana) at the back, polytunnel / beds in front
        const sw = 2.4 + rnd() * 1.6, sd = 2.2 + rnd() * 1.0, sh = 2.1 + rnd() * 0.4, [sx, sz] = F.w(uc + (rnd() - 0.5) * 6, v1 - s * (sd / 2 + 1)), yaw = s > 0 ? F.yaw - Math.PI / 2 : F.yaw + Math.PI / 2;
        if (!nearTree(sx, sz, 2)) {
          const wc = pick(SHED); box('matte', wc, sx, 0, sz, sw, sh, sd, yaw + Math.PI);
          bake('matte', G.gable, rnd() < 0.5 ? '#3d3d3d' : '#8a3a2c', sx, sh, sz, sw + 0.4, 0.9, sd + 0.4, yaw + Math.PI / 2);
          const fx = -Math.sin(yaw), fz = -Math.cos(yaw); box('matte', '#3a2a1a', sx + fx * (sd / 2 + 0.01), 0, sz + fz * (sd / 2 + 0.01), 0.8, 1.85, 0.03, yaw);
          box('gloss', '#3a5068', sx + fx * (sd / 2 + 0.01) + Math.cos(yaw) * sw * 0.28, 1.0, sz + fz * (sd / 2 + 0.01) - Math.sin(yaw) * sw * 0.28, 0.6, 0.5, 0.03, yaw);
          world.addCircle(sx, sz, Math.max(sw, sd) / 2);
        }
        if (rnd() < 0.3) { const [tx, tz] = F.w(uc + (rnd() - 0.5) * 4, (v0 + v1) / 2 - s * 1); bake('gloss', G.tunnel, '#e6ecee', tx, 0, tz, 3, 2.2, 6, F.yaw); world.addCircle(tx, tz, 1.5); }
        for (let b = 0; b < 3; b++) { const bu = u + 2 + b * 3.6, bv0 = v0 + s * 1.5, bv1 = v0 + s * (6 + rnd() * 4); flat('ground', F.w(bu, bv0), F.w(bu + 2.4, bv0), F.w(bu + 2.4, bv1), F.w(bu, bv1), 0.04, '#5a4330'); if (rnd() < 0.7) for (let r = 0; r < 3; r++) ribbon('paint', [...F.w(bu + 0.4 + r * 0.8, bv0 + s * 0.3), ...F.w(bu + 0.4 + r * 0.8, bv1 - s * 0.3)], 0.3, 0.05, rnd() < 0.5 ? '#4a7a2c' : '#5e8c34'); }
      }
    }
    fence(offsetRing(A.p, 0.4), true, { mat: 'chain', col: '#3a5a3a', h: 1.6, tile: 0.1, every: 3, postCol: '#3a5a3a', postR: 0.04, gaps: [[gx, gz, 2.5]] });
    const yaw = Math.atan2(gnx, gnz), rx = Math.cos(yaw), rz = -Math.sin(yaw), x = gx - gnx * 0.3 + rx * 3.4, z = gz - gnz * 0.3 + rz * 3.4;
    for (const s of [-1.3, 1.3]) { post('matte', '#5a3c22', x + rx * s, z + rz * s, 0.07, 2.4); world.addCircle(x + rx * s, z + rz * s, 0.12); }
    sign(SG.rod, x, 1.4, z, yaw, 2.6, 0.5, '#5a3c22');
    ctx.mapMarkers.push({ x: cx, z: cz, color: '#7cb342', label: 'Ogródki działkowe' });
  });

  // ======================================================================================
  // PORD — Ośrodek Doskonalenia Techniki Jazdy: skid pads, kerbs, tyre walls, start line, flags, sign
  // ======================================================================================
  const pads = [];
  {
    const Pd = D.pord, [px, pz, pr] = Pd.pad, [qx, qz, qr] = Pd.pad2;
    place('pord', px, pz, 900);
    // skid pad: polished wet asphalt inside the ring road, circles, sprinklers, kerbs round the outside
    disc('wet', px, pz, pr - 1.6, 0.045, '#2b2d30', 72);
    for (const [r, c] of [[6, '#f2d22a'], [12, '#f2f2ee'], [18, '#f2f2ee']]) ringPaint(px, pz, r, 0.18, 0.055, c);
    for (let a = 0; a < 12; a++) { const x = px + Math.cos(a / 12 * TAU) * (pr - 2.2), z = pz + Math.sin(a / 12 * TAU) * (pr - 2.2); box('metal', '#8c9196', x, 0.04, z, 0.12, 0.06, 0.12); }
    const kerbRing = (x, z, r) => ribbon('paint', circlePts(x, z, r, Math.round(TAU * r / 1.2)).slice(0, -2), 1.0, 0.06, i => i % 2 ? '#f4f4f4' : '#d0101a', true);
    kerbRing(px, pz, pr + 2.4);
    pads.push([px, pz, pr - 1.6, pr + 3]);
    // second pad: big painted drift circle
    disc('ground', qx, qz, qr + 2, 0.045, '#47484b', 72);
    ringPaint(qx, qz, qr - 4, 0.35, 0.055, '#f2f2ee', 96);
    ribbon('paint', circlePts(qx, qz, qr - 10, 64).slice(0, -2), 0.25, 0.055, i => i % 4 < 2 ? '#f2d22a' : '#47484b', true);
    kerbRing(qx, qz, qr + 1.6);
    { const w = 7, h = 2.1, c = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([a, b]) => [qx + a, 0.058, qz - b]), rg = SG.drift; quad('sign', c[0], c[1], c[2], c[3], '#ffffff', [rg[0], rg[1], rg[2], rg[1], rg[2], rg[3], rg[0], rg[3]]); }
    pads.push([qx, qz, qr + 2, qr + 4]);
    { const sx = px + pr + 4.5, sz = pz; post('metal', '#9aa0a6', sx, sz, 0.05, 2.3); sign(SG.plyta, sx, 2.3, sz, Math.atan2(px - sx, pz - sz), 1.9, 0.38, '#c8102e'); world.addCircle(sx, sz, 0.12); }
    // karting track: red-white kerbs inside tight bends, tyre stacks outside the tightest ones
    const T = Pd.track, n = T.length / 2, w = 6;
    const turn = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i + n - 2) % n, b = (i + 2) % n, h1 = Math.atan2(T[i * 2 + 1] - T[a * 2 + 1], T[i * 2] - T[a * 2]), h2 = Math.atan2(T[b * 2 + 1] - T[i * 2 + 1], T[b * 2] - T[i * 2]);
      let d = h2 - h1; d = Math.atan2(Math.sin(d), Math.cos(d));
      const len = Math.hypot(T[i * 2] - T[a * 2], T[i * 2 + 1] - T[a * 2 + 1]) + Math.hypot(T[b * 2] - T[i * 2], T[b * 2 + 1] - T[i * 2 + 1]);
      turn[i] = d / Math.max(len, 0.1); // curvature 1/m, + = turning left (towards +normal)
    }
    const off = (i, d) => { const a = (i + n - 1) % n, b = (i + 1) % n, dx = T[b * 2] - T[a * 2], dz = T[b * 2 + 1] - T[a * 2 + 1], l = Math.hypot(dx, dz) || 1; return [T[i * 2] - dz / l * d, T[i * 2 + 1] + dx / l * d]; };
    let tyres = 0, kerbs = 0;
    for (const want of [1, -1]) { // runs of bends turning one way: kerb inside, tyres outside
      let run = [];
      const flush = () => {
        if (run.length >= 3) {
          const inside = run.flatMap(i => off(i, want * (w / 2 + 0.55))); // + offset = the side the bend turns to
          const pieces = resample(inside, 1.1); ribbon('paint', pieces, 0.95, 0.065, k => k % 2 ? '#f4f4f4' : '#d0101a'); kerbs++;
          if (run.some(i => Math.abs(turn[i]) > 1 / 34)) { // the tighter bends (OSM: R ~ 25-35 m)
            const out = resample(run.flatMap(i => off(i, -want * (w / 2 + 3.2))), 0.78); let prev = null;
            for (let k = 0; k < out.length; k += 2) {
              const x = out[k], z = out[k + 1];
              if (roadD(x, z) < 1.2 || !inPoly(x, z, Pd.p) || world.inBuilding(x, z)) { prev = null; continue; }
              const white = tyres % 7 === 3;
              for (let t = 0; t < 3; t++) bake('matte', G.tyre, white && t === 2 ? '#e8e8e8' : '#141414', x, 0.13 + t * 0.25, z, 0.62, 0.24, 0.62, rnd() * 3);
              tyres++;
              if (prev) segs.push(prev[0], prev[1], x, z); else world.addCircle(x, z, 0.35);
              prev = [x, z];
            }
          }
        }
        run = [];
      };
      for (let k = 0; k < n + 1; k++) { const i = k % n; if (turn[i] * want > 1 / 60) run.push(i); else flush(); }
      flush();
    }
    // start / finish: chequered line + gantry
    { const [ax, az] = off(0, -w / 2), [bx, bz] = off(0, w / 2), dx = (bx - ax) / 12, dz = (bz - az) / 12, nx = T[2] - T[0], nz = T[3] - T[1], nl = Math.hypot(nx, nz), tx = nx / nl * 0.5, tz = nz / nl * 0.5;
      for (let i = 0; i < 12; i++) for (let j = 0; j < 2; j++) { const x0 = ax + dx * i + tx * j, z0 = az + dz * i + tz * j; flat('paint', [x0, z0], [x0 + dx, z0 + dz], [x0 + dx + tx, z0 + dz + tz], [x0 + tx, z0 + tz], 0.066, (i + j) % 2 ? '#111111' : '#f4f4f4'); }
      const [gx0, gz0] = off(0, -(w / 2 + 1)), [gx1, gz1] = off(0, w / 2 + 1), yaw = Math.atan2(nx, nz);
      if (roadD(gx0, gz0) > -0.2 && roadD(gx1, gz1) > -0.2) {
        for (const [x, z] of [[gx0, gz0], [gx1, gz1]]) { post('metal', '#c8cdd2', x, z, 0.1, 5.2); world.addCircle(x, z, 0.2); }
        bar('metal', '#c8cdd2', [gx0, 5.0, gz0], [gx1, 5.0, gz1], 0.25);
        sign(SG.meta, (gx0 + gx1) / 2, 4.2, (gz0 + gz1) / 2, yaw + Math.PI, 3.6, 0.9, '#222');
        sign(SG.meta, (gx0 + gx1) / 2, 4.2, (gz0 + gz1) / 2, yaw, 3.6, 0.9, null);
      }
    }
    // entrance from ul. Żuławska: big sign and a row of flags
    { const [gx, gz, gnx, gnz] = Pd.gate, yaw = Math.atan2(gnx, gnz), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      // the gate area is mostly asphalt: find, going inwards, the first row where the sign + 5 flag poles fit off the roads
      const at = (d, l) => [gx - gnx * d + rx * l, gz - gnz * d + rz * l], free = (d, l) => !blocked(...at(d, l), 1);
      let sd = -1, fl = 6;
      for (let d = 2; d <= 16 && sd < 0; d += 1) for (const l of [6, 9, 12, -6, -9, -12]) if ([-3, 0, 3].every(e => free(d, l + e))) { sd = d; fl = l; break; }
      if (sd >= 0) { const [sx, sz] = at(sd, fl); for (const s of [-2.4, 2.4]) { post('metal', '#9aa0a6', sx + rx * s, sz + rz * s, 0.1, 4.2); world.addCircle(sx + rx * s, sz + rz * s, 0.2); } sign(SG.pord, sx, 2.2, sz, yaw, 5.8, 2.0, '#1546a0'); }
      const fs = Math.sign(fl); let fd = -1; st.pord = { sign: sd };
      for (let d = Math.max(3, sd); d <= 20 && fd < 0; d += 1) { let ok = true; for (let k = 0; k < 5; k++) ok = ok && free(d, fs * (fs * fl + 5 + k * 2.6)); if (ok) fd = d; }
      st.pord.flags = fd;
      for (let k = 0; k < 5 && fd >= 0; k++) {
        const [fx, fz] = at(fd, fs * (fs * fl + 5 + k * 2.6));
        post('metal', '#eef0f2', fx, fz, 0.05, 8); world.addCircle(fx, fz, 0.12);
        const row = [0, 1, 2, 1, 0][k]; bake('flag', G.flagQ, '#ffffff', fx, 7.3, fz, 1.8, 1.1, 1, yaw + Math.PI / 2, 0, 0, -1, null, [1, 1 / 3, 0, (2 - row) / 3]);
      }
    }
    ctx.mapMarkers.push({ x: 970, z: -505, color: '#1546a0', label: 'PORD – tor' });
    st.pord = { tyres, kerbs, ...st.pord };
  }
  ctx.mapMarkers.push({ x: st.F.cx, z: st.F.cz, color: '#f2c200', label: 'Stadion' });

  // ---------------- PORD pads count as asphalt (the car's grip/tyre-smoke look at world.surface) ----------------
  const surf0 = world.surface;
  world.surface = (x, z) => { for (const p of pads) { const dx = x - p[0], dz = z - p[1]; if (dx * dx + dz * dz < p[2] * p[2]) return 'asphalt'; } return surf0(x, z); };

  // ---------------- scoreboard (own material: it is redrawn and glows) ----------------
  const [sbC, sbG] = canvas(512, 256), sbTex = tex(sbC, false);
  const score = { home: +(localStorage.getItem('psz_gole') || 0), away: 0, min: -1 };
  function drawBoard() {
    const g = sbG, d = new Date(); score.min = d.getMinutes();
    g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, 512, 256); g.strokeStyle = '#ffd21a'; g.lineWidth = 6; g.strokeRect(5, 5, 502, 246);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffd21a'; g.font = 'bold 40px Arial, sans-serif'; g.fillText('POTOK PSZCZÓŁKI', 256, 38);
    g.fillStyle = '#f4f4f4'; g.font = 'bold 26px Arial, sans-serif'; g.fillText('POTOK', 100, 90); g.fillText('GOŚCIE', 412, 90);
    g.fillStyle = '#ff9a1a'; g.font = 'bold 110px "Courier New", monospace'; g.fillText(String(score.home % 100), 100, 172); g.fillText(String(score.away), 412, 172); g.fillText(':', 256, 166);
    g.fillStyle = '#7dff6a'; g.font = 'bold 30px "Courier New", monospace'; g.fillText(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, 256, 226);
    sbTex.needsUpdate = true;
  }
  drawBoard();
  MAT.score = new THREE.MeshStandardMaterial({ map: sbTex, emissiveMap: sbTex, emissive: '#ffffff', emissiveIntensity: 0.55, roughness: 0.5 });
  { const { x, z, yaw } = st.board, rx = Math.cos(yaw), rz = -Math.sin(yaw), w = 6.8, y0 = 3.2, h = 3.2;
    PL = [...buckets.values()].find(b => b.place.id === 'stadium').place;
    quad('score', [x - rx * w / 2, y0, z - rz * w / 2], [x + rx * w / 2, y0, z + rz * w / 2], [x + rx * w / 2, y0 + h, z + rz * w / 2], [x - rx * w / 2, y0 + h, z - rz * w / 2], '#ffffff'); }

  // ---------------- build meshes ----------------
  for (let i = 0; i < segs.length; i += 4) world.addSeg(segs[i], segs[i + 1], segs[i + 2], segs[i + 3]);
  const meshes = [], SHADOW = { matte: 1, gloss: 1, metal: 1, net: 1, chain: 1, bars: 1 };
  let tris = 0;
  for (const b of buckets.values()) {
    if (!b.idx.length) continue;
    const geo = new THREE.BufferGeometry(), nv = b.pos.length / 3;
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(b.nor, v => Math.round(v * 127)), 3, true));
    geo.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(b.col, v => Math.round(Math.min(1, v) * 255)), 3, true));
    if (b.mat === 'ground' || b.mat === 'wet') { const uv = new Float32Array(nv * 2); for (let i = 0; i < nv; i++) { uv[i * 2] = b.pos[i * 3] / 3; uv[i * 2 + 1] = b.pos[i * 3 + 2] / 3; } geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
    else if (MAT[b.mat].map) geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    if (b.mat === 'glow') geo.setAttribute('fl', new THREE.Float32BufferAttribute(b.fl, 1));
    geo.setIndex(nv > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, MAT[b.mat]);
    m.castShadow = !!SHADOW[b.mat]; m.receiveShadow = b.mat !== 'glow' && b.mat !== 'halo'; m.matrixAutoUpdate = false; m.name = 'leisure:' + b.place.id + ':' + b.mat;
    if (b.mat === 'halo') m.renderOrder = 2;
    m.userData.far = b.place.far; scene.add(m); meshes.push(m); tris += b.idx.length / 3;
  }

  // ======================================================================================
  // THE BALL: a giant football on the stadium pitch (push it with the car, score goals)
  // ======================================================================================
  const R = 0.75, ballTex = (() => { // equirectangular: black pentagon patches round the 12 icosahedron vertices
    const [c, g] = canvas(512, 256), img = g.createImageData(512, 256), V = [], t = (1 + Math.sqrt(5)) / 2;
    for (const [a, b] of [[-1, t], [1, t], [-1, -t], [1, -t]]) V.push([a, b, 0], [0, a, b], [b, 0, a]);
    V.forEach(v => { const l = Math.hypot(...v); v[0] /= l; v[1] /= l; v[2] /= l; });
    for (let y = 0; y < 256; y++) for (let x = 0; x < 512; x++) {
      const th = (x / 512) * TAU, ph = (y / 256) * Math.PI, d = [-Math.cos(th) * Math.sin(ph), Math.cos(ph), Math.sin(th) * Math.sin(ph)];
      let best = 0; for (const v of V) best = Math.max(best, v[0] * d[0] + v[1] * d[1] + v[2] * d[2]);
      const k = (y * 512 + x) * 4, black = best > 0.93, seam = best > 0.75 && best < 0.765;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = black ? 22 : seam ? 150 : 244; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0); return tex(c, false);
  })();
  const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(R, 28, 18), new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.42 }));
  ballMesh.castShadow = ballMesh.receiveShadow = true; ballMesh.name = 'leisure:ball'; scene.add(ballMesh);
  const ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, net: 0, t: 0, goals: 0 };
  const respawn = () => { Object.assign(ball, { x: st.F.cx, y: R + 4, z: st.F.cz, vx: 0, vy: 0, vz: 0, net: 0, t: 0 }); };
  respawn();
  const _ax = new THREE.Vector3(), _bq = new THREE.Quaternion();
  let kickCool = 0;
  function sfx(kind, k = 1) { // synthetic kick thump / crowd cheer
    const a = ctx.audio; if (!a?.ctx || a.muted) return;
    const ac = a.ctx, t = ac.currentTime, g = ac.createGain(); g.connect(a.master);
    if (kind === 'kick') {
      const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.12);
      g.gain.setValueAtTime(Math.min(0.5, 0.12 * k), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.connect(g); o.start(t); o.stop(t + 0.2);
    } else {
      const nb = ac.createBuffer(1, ac.sampleRate * 2.6, ac.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const s = ac.createBufferSource(), f = ac.createBiquadFilter(); s.buffer = nb; f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.6;
      g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.35); g.gain.exponentialRampToValueAtTime(0.001, t + 2.5); s.connect(f); f.connect(g); s.start(t);
    }
  }
  function ballStep(h) {
    const car = ctx.car, F = st.F, HL = st.L / 2, GW = 3.66, GH = 2.44, DEP = 2.0;
    ball.vy -= 9.81 * h; ball.x += ball.vx * h; ball.y += ball.vy * h; ball.z += ball.vz * h;
    if (ball.y < R) { ball.y = R; ball.vy = ball.vy < -1.2 ? -ball.vy * 0.55 : 0; const f = Math.max(0, 1 - 0.55 * h); ball.vx *= f; ball.vz *= f; }
    const air = 1 - 0.03 * h; ball.vx *= air; ball.vz *= air;
    // car = oriented box
    if (car && ball.y < 1.5 + R) {
      const sn = Math.sin(car.yaw), cs = Math.cos(car.yaw), dx = ball.x - car.x, dz = ball.z - car.z;
      const lf = dx * sn + dz * cs, lr = dx * cs - dz * sn, hl = car.model.length / 2, hw = car.model.width / 2;
      const cf = Math.max(-hl, Math.min(hl, lf)), cr = Math.max(-hw, Math.min(hw, lr));
      const qx = car.x + sn * cf + cs * cr, qz = car.z + cs * cf - sn * cr;
      let nx = ball.x - qx, nz = ball.z - qz, d = Math.hypot(nx, nz);
      if (d < R) {
        if (d < 1e-4) { nx = dx; nz = dz; d = Math.hypot(nx, nz) || 1; }
        nx /= d; nz /= d;
        ball.x = qx + nx * R; ball.z = qz + nz * R;
        const rx = qx - car.x, rz = qz - car.z, cvx = car.vx + car.r * rz, cvz = car.vz - car.r * rx;
        const vn = (ball.vx - cvx) * nx + (ball.vz - cvz) * nz;
        if (vn < 0) {
          ball.vx -= 1.6 * vn * nx; ball.vz -= 1.6 * vn * nz; ball.vy += -vn * 0.32;
          car.vx += vn * nx * 0.015; car.vz += vn * nz * 0.015;
          if (kickCool <= 0 && -vn > 1.5) { sfx('kick', -vn / 3); kickCool = 0.25; }
        }
      }
    }
    // pitch-local frame for goals and the stadium bounds
    let u = (ball.x - F.cx) * F.ux + (ball.z - F.cz) * F.uz, v = -(ball.x - F.cx) * F.uz + (ball.z - F.cz) * F.ux;
    let vu = ball.vx * F.ux + ball.vz * F.uz, vv = -ball.vx * F.uz + ball.vz * F.ux;
    const s = u < 0 ? -1 : 1; let a = u * s, va = vu * s;
    if (ball.net) { // in the net: soft walls, slow down
      if (a > HL + DEP - R) { a = HL + DEP - R; va = -Math.abs(va) * 0.2; }
      if (Math.abs(v) > GW - R) { v = Math.sign(v) * (GW - R); vv *= -0.2; }
      if (ball.y > GH - R) { ball.y = GH - R; ball.vy = -Math.abs(ball.vy) * 0.2; }
      va *= 0.985; vv *= 0.985;
    } else {
      if (a > HL + R && Math.abs(v) < GW && ball.y < GH) { // GOAL
        ball.net = s; ball.t = 3; score.home++; localStorage.setItem('psz_gole', score.home); drawBoard();
        ctx.addPoints(500, `GOOOL! POTOK ${score.home} : ${score.away}  +500`, '#ffd21a');
        const [fx, fz] = F.w(s * (HL + 6), 0); ctx.fireworks?.show(fx, fz, 4); ctx.audio?.boom?.(); sfx('cheer'); ball.goals++;
      } else if (a > HL - R && a < HL + DEP + R && ball.y < GH + R) {
        const inMouth = Math.abs(v) < GW && a < HL + R;
        if (!inMouth && Math.abs(v) < GW + R) { // hit the side or back net from outside
          const ds = GW + R - Math.abs(v), db = HL + DEP + R - a;
          if (ds < db) { v = Math.sign(v) * (GW + R); vv = Math.sign(v) * Math.abs(vv) * 0.3; } else { a = HL + DEP + R; va = Math.abs(va) * 0.3; }
        }
      }
      for (const t of [-1, 1]) { // posts
        const pu = HL, pv = t * GW, du = a - pu, dv = v - pv, dd = Math.hypot(du, dv);
        if (dd < R + 0.06 && ball.y < GH + R && dd > 1e-4) { const nu = du / dd, nv = dv / dd, vn = va * nu + vv * nv; a = pu + nu * (R + 0.06); v = pv + nv * (R + 0.06); if (vn < 0) { va -= 1.7 * vn * nu; vv -= 1.7 * vn * nv; } }
      }
    }
    // stadium bounds: catch nets at the ends, track edge on the sides
    const AU = st.Ut + 2.5 - R, AV = st.Vt + 1;
    if (a > AU) { a = AU; va = -Math.abs(va) * 0.35; }
    if (Math.abs(v) > AV) { v = Math.sign(v) * AV; vv = -Math.sign(v) * Math.abs(vv) * 0.4; }
    u = a * s; vu = va * s;
    ball.x = F.cx + u * F.ux - v * F.uz; ball.z = F.cz + u * F.uz + v * F.ux;
    ball.vx = vu * F.ux - vv * F.uz; ball.vz = vu * F.uz + vv * F.ux;
  }

  // ---------------- per frame ----------------
  let tick = 0, night = -1, upd = 0, updN = 0, boardT = 0;
  const cp = ctx.camera.position;
  window.__leisure = { meshes, tris, ball, score, pads, segs: segs.length / 4, initMs: Math.round(performance.now() - T0), st, get updMs() { return updN ? upd / updN : 0; } };
  return {
    update(dt) {
      const t0 = performance.now();
      GU.uT.value += dt;
      if (tick++ % 10 === 0) {
        for (const m of meshes) { const bs = m.geometry.boundingSphere; m.visible = Math.hypot(bs.center.x - cp.x, bs.center.z - cp.z) - bs.radius < m.userData.far; }
        const sp = ctx.sky?.material?.uniforms?.sunPosition?.value, sy = sp ? sp.y / (sp.length() || 1) : ctx.sun.y;
        const n = Math.min(1, Math.max(0, (0.12 - sy) / 0.22));
        if (Math.abs(n - night) > 0.01) { night = n; GU.uN.value = n; MAT.halo.opacity = n * 0.9; MAT.halo.visible = n > 0.02; MAT.score.emissiveIntensity = 0.55 + n * 0.9; }
        if ((boardT += dt * 10) > 5) { boardT = 0; if (new Date().getMinutes() !== score.min) drawBoard(); }
      }
      if (!ctx.car || ctx.pause) return;
      // ball: simulate near the stadium or while it moves
      const nearSt = Math.hypot(ctx.car.x - st.F.cx, ctx.car.z - st.F.cz) < 250;
      if (nearSt || Math.abs(ball.vx) + Math.abs(ball.vz) + Math.abs(ball.vy) > 0.05) {
        kickCool -= dt; const n = 4; for (let i = 0; i < n; i++) ballStep(Math.min(dt, 0.05) / n);
        if (ball.net && (ball.t -= dt) <= 0) respawn();
        const sp = Math.hypot(ball.vx, ball.vz);
        if (sp > 0.01 && ball.y < R + 0.05) { _ax.set(ball.vz, 0, -ball.vx).divideScalar(sp); _bq.setFromAxisAngle(_ax, sp * dt / R); ballMesh.quaternion.premultiply(_bq); }
      }
      ballMesh.position.set(ball.x, ball.y, ball.z);
      ballMesh.visible = nearSt || Math.hypot(cp.x - ball.x, cp.z - ball.z) < 600;
      upd += performance.now() - t0; updN++;
    },
  };
}
