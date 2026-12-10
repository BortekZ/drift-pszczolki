// Płoty, bramy, furtki, tuje, skrzynki na listy i numery domów wzdłuż ulic (data/feat_fences.json from tools/feat_fences.py).
// Everything shares ONE canvas atlas + ONE material and is merged into 160 m chunks: one draw call per visible chunk.
const CH = 160, FAR = 430; // chunk size, hide chunks farther than this from the camera (fog covers it)

export async function init(ctx) {
  const { THREE, scene, world } = ctx;
  const data = await fetch('data/feat_fences.json', { cache: 'no-store' }).then(r => r.json());

  // ---------------- texture atlas (1024 x 1024) ----------------
  const A = 1024, cv = document.createElement('canvas'); cv.width = cv.height = A;
  const g = cv.getContext('2d');
  const RG = { // [x, y, w, h] px
    conc: [0, 0, 256, 256], mesh: [256, 0, 512, 256], pick: [768, 0, 256, 256],
    slat: [0, 256, 256, 256], chain: [256, 256, 512, 256], bbase: [768, 256, 256, 64], bpost: [768, 320, 64, 192],
    cplain: [832, 320, 96, 96], wood: [928, 320, 96, 96], white: [832, 416, 96, 96], mailf: [928, 416, 96, 96],
    gate: [0, 512, 512, 256], wicket: [512, 512, 128, 256], foli: [640, 512, 256, 256],
  };
  const GLYPHS = '0123456789ABCDEFGH/', GW = 40, GH = 64, GY = 768; // number-plate glyph cells; last two = plate ends
  const rand = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const noise = (x, y, w, h, base, amp, n) => {
    if (base) { g.fillStyle = base; g.fillRect(x, y, w, h); }
    for (let i = 0; i < n; i++) { const v = (rand() - 0.5) * amp; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(x + rand() * w, y + rand() * h, 1 + rand() * 2, 1 + rand() * 2); }
  };
  const clipTo = ([x, y, w, h], fn) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); fn(x, y, w, h); g.restore(); };
  // classic prefabricated concrete fence bay: 3 slabs (openwork top, "stone" middle, "brick" bottom)
  clipTo(RG.conc, (x, y, w, h) => {
    noise(x, y, w, h, '#b4afa5', 0.22, 2500);
    const sh = h / 3;
    for (let r = 0; r < 4; r++) for (let k = 0; k < 7; k++) { // bricks
      const bx = x + k * 40 - (r % 2) * 20 + 2, by = y + 2 * sh + r * sh / 4 + 2;
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(bx, by, 36, 3); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(bx, by + sh / 4 - 6, 36, 3); g.fillRect(bx + 34, by, 3, sh / 4 - 4);
    }
    for (let i = 0; i < 22; i++) { // stones
      const cx = x + rand() * w, cy = y + sh + 8 + rand() * (sh - 16), rx = 10 + rand() * 14, ry = 6 + rand() * 8;
      g.fillStyle = `rgba(0,0,0,${0.1 + rand() * 0.1})`; g.beginPath(); g.ellipse(cx + 2, cy + 2, rx, ry, rand(), 0, 7); g.fill();
      g.fillStyle = `rgba(255,255,255,${0.08 + rand() * 0.12})`; g.beginPath(); g.ellipse(cx, cy, rx, ry, rand(), 0, 7); g.fill();
    }
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(x, y + sh - 2, w, 4); g.fillRect(x, y + 2 * sh - 2, w, 4);
    g.fillStyle = 'rgba(255,255,255,0.3)'; g.fillRect(x, y + sh + 2, w, 2); g.fillRect(x, y + 2 * sh + 2, w, 2);
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; // openwork arches in the top slab (opaque fill = full cut)
    for (let k = 0; k < 6; k++) { const ax = x + 12 + k * 41.5, ay = y + 16; g.beginPath(); g.moveTo(ax, ay + 56); g.lineTo(ax, ay + 16); g.arc(ax + 15, ay + 16, 15, Math.PI, 0); g.lineTo(ax + 30, ay + 56); g.fill(); }
    g.globalCompositeOperation = 'source-over';
  });
  // 3D welded wire panel: vertical wires with spiky tops, horizontal wires, two V-folds (tinted green / anthracite)
  clipTo(RG.mesh, (x, y, w, h) => {
    g.clearRect(x, y, w, h);
    g.fillStyle = '#e6e6e6'; for (let i = 3; i < w; i += 10) g.fillRect(x + i, y, 2.6, h);
    for (const fy of [14, 66, 118, 170, 222, h - 3]) { g.fillStyle = '#d8d8d8'; g.fillRect(x, y + fy, w, 2.6); }
    for (const fy of [80, 182]) { g.fillStyle = '#ffffff'; g.fillRect(x, y + fy, w, 3); g.fillStyle = '#9a9a9a'; g.fillRect(x, y + fy + 6, w, 3); }
  });
  // wooden pickets with pointed tops on two rails
  clipTo(RG.pick, (x, y, w, h) => {
    g.clearRect(x, y, w, h);
    g.fillStyle = '#b8a487'; g.fillRect(x, y + 50, w, 12); g.fillRect(x, y + 196, w, 12);
    for (let i = 0; i < 17; i++) {
      const px = x + 2 + i * 15.1, v = 200 + rand() * 40 | 0;
      g.fillStyle = `rgb(${v},${v - 18},${v - 45})`; g.beginPath(); g.moveTo(px, y + 14); g.lineTo(px + 5.5, y + 3); g.lineTo(px + 11, y + 14); g.lineTo(px + 11, y + h); g.lineTo(px, y + h); g.fill();
      for (let k = 0; k < 6; k++) { g.fillStyle = 'rgba(80,50,20,0.18)'; g.fillRect(px + 1 + rand() * 9, y + 10, 1, h); }
    }
  });
  // horizontal slats (modern fence, see-through gaps)
  clipTo(RG.slat, (x, y, w, h) => { g.clearRect(x, y, w, h); for (let k = 0; k < 8; k++) { const sy = y + 3 + k * 32; g.fillStyle = '#c8c8c8'; g.fillRect(x, sy, w, 22); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x, sy, w, 2); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, sy + 20, w, 2); } });
  // chain-link (siatka): diamond mesh + tension wires
  clipTo(RG.chain, (x, y, w, h) => {
    g.clearRect(x, y, w, h); g.strokeStyle = '#e4e4e4'; g.lineWidth = 1.7;
    for (let d = -h; d < w + h; d += 12) { g.beginPath(); g.moveTo(x + d, y); g.lineTo(x + d + h, y + h); g.moveTo(x + d, y + h); g.lineTo(x + d + h, y); g.stroke(); }
    g.fillStyle = '#d0d0d0'; g.fillRect(x, y + 2, w, 2.5); g.fillRect(x, y + h - 5, w, 2.5);
  });
  // split-face concrete blocks: base row and post column
  const blocks = ([x, y, w, h], cols, rows) => clipTo([x, y, w, h], () => {
    noise(x, y, w, h, '#bdbdbb', 0.4, (w * h) / 6);
    g.fillStyle = 'rgba(25,25,25,0.75)';
    for (let r = 0; r <= rows; r++) { g.fillRect(x, y + r * h / rows - 1.5, w, 3); for (let k = 0; k <= cols; k++) g.fillRect(x + (k + (r % 2) * 0.5) * w / cols - 1.5, y + r * h / rows, 3, h / rows); }
  });
  blocks(RG.bbase, 6, 1); blocks(RG.bpost, 1, 8);
  noise(...RG.cplain, '#a9a59c', 0.25, 900);
  clipTo(RG.wood, (x, y, w, h) => { g.fillStyle = '#c9b08a'; g.fillRect(x, y, w, h); for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(70,40,15,${rand() * 0.25})`; g.fillRect(x + rand() * w, y, 1, h); } });
  noise(...RG.white, '#e8e8e8', 0.12, 500);
  clipTo(RG.mailf, (x, y, w, h) => { // mailbox front: slot + LISTY
    noise(x, y, w, h, '#e8e8e8', 0.1, 300);
    g.fillStyle = '#151515'; g.fillRect(x + 14, y + 22, w - 28, 9);
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.font = 'bold 15px Arial'; g.textAlign = 'center'; g.fillText('LISTY', x + w / 2, y + 60);
    g.fillStyle = '#777'; g.fillRect(x + w / 2 - 5, y + 74, 10, 10);
  });
  const bars = ([x, y, w, h], handle) => clipTo([x, y, w, h], () => { // sliding gate / wicket: frame + vertical bars
    g.clearRect(x, y, w, h); g.fillStyle = '#d6d6d6';
    g.fillRect(x, y, w, 10); g.fillRect(x, y + h - 10, w, 10); g.fillRect(x, y, 10, h); g.fillRect(x + w - 10, y, 10, h); g.fillRect(x, y + h * 0.55, w, 7);
    for (let i = 22; i < w - 12; i += 16) g.fillRect(x + i, y, 5, h);
    g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x, y, w, 2);
    if (handle) { g.fillStyle = '#202020'; g.fillRect(x + w - 26, y + h * 0.42, 8, 26); }
  });
  bars(RG.gate); bars(RG.wicket, true);
  clipTo(RG.foli, (x, y, w, h) => { // thuja foliage: fine scale-like sprays
    g.fillStyle = '#9a9a9a'; g.fillRect(x, y, w, h);
    for (let i = 0; i < 2600; i++) { const v = 90 + rand() * 165 | 0; g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 1 + rand() * 2; const px = x + rand() * w, py = y + rand() * h; g.beginPath(); g.moveTo(px, py); g.lineTo(px + (rand() - 0.5) * 8, py - 3 - rand() * 6); g.stroke(); }
  });
  for (let i = 0; i < GLYPHS.length + 2; i++) { // blue plate, white digits (the Polish "tabliczka" with the house number)
    const x = i * GW, y = GY;
    g.fillStyle = '#1d4c9c'; g.fillRect(x, y, GW, GH);
    g.fillStyle = '#f2f2f2'; g.fillRect(x, y + 4, GW, 4); g.fillRect(x, y + GH - 8, GW, 4);
    if (i === GLYPHS.length) g.fillRect(x + GW - 8, y + 4, 4, GH - 8); // right end of a plate
    if (i === GLYPHS.length + 1) g.fillRect(x + 4, y + 4, 4, GH - 8);  // left end
    if (i < GLYPHS.length) { g.font = 'bold 44px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(GLYPHS[i], x + GW / 2, y + GH / 2 + 2); }
  }
  const atlas = new THREE.CanvasTexture(cv);
  atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 8;
  const R = (name) => { const [x, y, w, h] = RG[name]; return [(x + 1) / A, 1 - (y + h - 1) / A, (x + w - 1) / A, 1 - (y + 1) / A]; }; // [u0, v0, u1, v1]
  const glyphUV = i => [(i * GW + 1) / A, 1 - (GY + GH - 1) / A, ((i + 1) * GW - 1) / A, 1 - (GY + 1) / A];
  const U = Object.fromEntries(Object.keys(RG).map(k => [k, R(k)]));

  // ---------------- geometry builders ----------------
  const chunks = new Map();
  const B = (x, z) => { const k = Math.floor(x / CH) * 1000 + Math.floor(z / CH); let b = chunks.get(k); if (!b) chunks.set(k, b = { pos: [], nor: [], uv: [], col: [], idx: [], cx: (Math.floor(x / CH) + 0.5) * CH, cz: (Math.floor(z / CH) + 0.5) * CH }); return b; };
  const C = new THREE.Color();
  // vertical quad from (x1,z1) to (x2,z2); r = uv rect, u range inside it
  const quad = (b, x1, z1, x2, z2, y0, y1, r, c, ua = 0, ub = 1) => {
    const n = b.pos.length / 3, dx = x2 - x1, dz = z2 - z1, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
    const u0 = r[0] + (r[2] - r[0]) * ua, u1 = r[0] + (r[2] - r[0]) * ub;
    b.pos.push(x1, y0, z1, x2, y0, z2, x2, y1, z2, x1, y1, z1);
    for (let i = 0; i < 4; i++) { b.nor.push(nx, 0, nz); b.col.push(c.r, c.g, c.b); }
    b.uv.push(u0, r[1], u1, r[1], u1, r[3], u0, r[3]);
    b.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  // box centred on (x,z), long axis along (ax,az): length L, depth D; 4 sides + top
  const box = (b, x, z, ax, az, L, D, y0, y1, r, c, rTop = r) => {
    const px = -az, pz = ax, hl = L / 2, hd = D / 2;
    const P = [[-hl, -hd], [hl, -hd], [hl, hd], [-hl, hd]].map(([a, d]) => [x + ax * a + px * d, z + az * a + pz * d]);
    for (let i = 0; i < 4; i++) { const [x1, z1] = P[i], [x2, z2] = P[(i + 1) % 4]; quad(b, x2, z2, x1, z1, y0, y1, r, c); }
    const n = b.pos.length / 3;
    for (const [qx, qz] of P) { b.pos.push(qx, y1, qz); b.nor.push(0, 1, 0); b.col.push(c.r, c.g, c.b); }
    b.uv.push(rTop[0], rTop[1], rTop[2], rTop[1], rTop[2], rTop[3], rTop[0], rTop[3]);
    b.idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
  };
  const posts = new Set(), postKey = (x, z) => Math.round(x * 10) + ',' + Math.round(z * 10);
  const post = (b, x, z, ax, az, w, h, r, c) => { const k = postKey(x, z); if (posts.has(k)) return; posts.add(k); box(b, x, z, ax, az, w, w, 0, h, r, c); };

  // per-plot colour variation (deterministic from position)
  const hash = (x, z, s) => { const v = Math.sin(x * 12.9898 + z * 78.233 + s * 37.719) * 43758.5453; return v - Math.floor(v); };
  const col = (hex, x, z, j = 0.08) => C.set(hex).multiplyScalar(1 - j + 2 * j * hash(x, z, 9)).clone();
  const PANEL = { 1: '#2f5c3c', 2: '#3b3e42' }, WOODS = ['#a8754a', '#6e4a2e', '#e4e0d6', '#8a6a4a', '#5f6e4c'];
  const SLATS = ['#45484d', '#8a5a36', '#3a3c40'], BLOCKS = ['#8c8c8a', '#c9b99a', '#6f6f6e'], CHAINC = ['#5f7d4a', '#b9bdc0'];
  // style -> {h: panel top, bay, post width, post height}
  const STY = {
    0: { h: 1.5, bay: 2.0, pw: 0.12, ph: 1.62 }, 1: { h: 1.45, bay: 2.5, pw: 0.06, ph: 1.52 }, 2: { h: 1.45, bay: 2.5, pw: 0.06, ph: 1.52 },
    3: { h: 1.25, bay: 2.2, pw: 0.09, ph: 1.32 }, 4: { h: 1.5, bay: 2.6, pw: 0.38, ph: 1.62 }, 5: { h: 1.5, bay: 3.0, pw: 0.05, ph: 1.58 },
    6: { h: 1.4, bay: 3.0 }, 7: { h: 1.8, bay: 4.0 },
  };
  const look = (st, x, z) => { // colours of one plot
    const h = hash(x, z, 3), pick = a => a[(h * a.length) | 0];
    if (st === 0) return { panel: col('#f4f1ea', x, z), post: col('#d8d4cc', x, z), gate: col('#34373b', x, z) };
    if (st === 1 || st === 2) return { panel: col(PANEL[st], x, z), post: col(PANEL[st], x, z), base: col('#bdb8ae', x, z), gate: col(PANEL[st], x, z) };
    if (st === 3) { const w = pick(WOODS); return { panel: col(w, x, z), post: col(w, x, z, 0.04).multiplyScalar(0.85), gate: col(w, x, z) }; }
    if (st === 4) { const s = pick(SLATS); return { panel: col(s, x, z), post: col(pick(BLOCKS), x, z), base: null, gate: col(s, x, z) }; }
    if (st === 5) { const c = pick(CHAINC); return { panel: col(c, x, z), post: col(c, x, z).multiplyScalar(0.8), gate: col(c, x, z).multiplyScalar(0.8) }; }
    return { panel: col(st === 6 ? '#3f6a32' : '#8c8a86', x, z, 0.1) };
  };

  // ---------------- fences, gates, wickets ----------------
  const segs = [];
  const pieces = data.f.slice().sort((a, b) => b[1] - a[1]); // gates & wickets first: their sturdier posts win
  for (const pc of pieces) {
    const st = pc[0], kind = pc[1], p = pc.slice(2), S = STY[st], L = look(st, p[0], p[1]);
    const b = B(p[0], p[1]);
    for (let i = 0; i + 3 < p.length; i += 2) segs.push(p[i], p[i + 1], p[i + 2], p[i + 3]);
    if (kind) { // sliding gate / wicket: one straight leaf between two posts
      const x1 = p[0], z1 = p[1], x2 = p[p.length - 2], z2 = p[p.length - 1], l = Math.hypot(x2 - x1, z2 - z1) || 1, ax = (x2 - x1) / l, az = (z2 - z1) / l;
      const r = st === 3 ? U.pick : st === 4 ? U.slat : kind === 1 ? U.gate : U.wicket;
      const h = Math.min(S.h, 1.45);
      quad(b, x1, z1, x2, z2, 0.06, h, r, L.gate, 0, st === 3 || st === 4 ? Math.min(1, l / S.bay) : 1);
      if (kind === 1) box(b, (x1 + x2) / 2, (z1 + z2) / 2, ax, az, l, 0.05, 0.02, 0.06, U.white, C.set('#303236').clone()); // guide rail
      for (const [x, z] of [[x1, z1], [x2, z2]]) {
        if (st === 4) post(b, x, z, ax, az, 0.38, 1.62, U.bpost, L.post);
        else post(b, x, z, ax, az, st === 3 ? 0.12 : 0.1, h + 0.12, st === 3 ? U.wood : U.white, st === 0 ? L.gate : L.post);
      }
      continue;
    }
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3], l = Math.hypot(x2 - x1, z2 - z1);
      if (l < 0.05) continue;
      const ax = (x2 - x1) / l, az = (z2 - z1) / l;
      if (st >= 6) { // hedge / wall: solid boxes
        const n = Math.max(1, Math.round(l / S.bay));
        for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; box(b, x1 + (x2 - x1) * t, z1 + (z2 - z1) * t, ax, az, l / n + (st === 6 ? 0.3 : 0.02), st === 6 ? 0.8 : 0.3, 0, S.h, st === 6 ? U.foli : U.cplain, L.panel); }
        continue;
      }
      const n = Math.max(1, Math.round(l / S.bay));
      for (let k = 0; k < n; k++) {
        const ta = k / n, tb = (k + 1) / n, xa = x1 + (x2 - x1) * ta, za = z1 + (z2 - z1) * ta, xb = x1 + (x2 - x1) * tb, zb = z1 + (z2 - z1) * tb;
        const bl = l / n, mx = (xa + xb) / 2, mz = (za + zb) / 2;
        if (st === 0) quad(b, xa, za, xb, zb, 0, S.h, U.conc, L.panel);
        else if (st === 1 || st === 2) { box(b, mx, mz, ax, az, bl, 0.05, 0, 0.22, U.cplain, L.base, U.cplain); quad(b, xa, za, xb, zb, 0.22, S.h, U.mesh, L.panel, 0, Math.min(1, bl / 2.5)); }
        else if (st === 3) quad(b, xa, za, xb, zb, 0.05, S.h, U.pick, L.panel, 0, Math.min(1, bl / S.bay));
        else if (st === 4) { box(b, mx, mz, ax, az, bl, 0.3, 0, 0.32, U.bbase, L.post, U.cplain); quad(b, xa, za, xb, zb, 0.32, S.h, U.slat, L.panel); }
        else if (st === 5) quad(b, xa, za, xb, zb, 0, S.h, U.chain, L.panel, 0, Math.min(1, bl / S.bay));
        const pr = st === 0 ? U.cplain : st === 3 ? U.wood : st === 4 ? U.bpost : U.white;
        post(b, xa, za, ax, az, S.pw, S.ph, pr, L.post);
        if (k === n - 1 && i + 4 >= p.length - 1) post(b, xb, zb, ax, az, S.pw, S.ph, pr, L.post);
      }
    }
  }

  // ---------------- thujas (tuje): narrow cones, 6 sides x 4 rings ----------------
  const PROF = [[1, 0], [1, 0.28], [0.74, 0.62], [0.32, 0.88], [0, 1]], SIDES = 6, fu = U.foli;
  const t = data.t;
  for (let i = 0; i < t.length; i += 3) {
    const x = t[i], z = t[i + 1], h = t[i + 2], rad = 0.3 + 0.08 * hash(x, z, 1), rot = hash(x, z, 2) * 6.28, b = B(x, z);
    const c = C.set('#3b6a2c').multiplyScalar(0.75 + 0.45 * hash(x, z, 4)), base = b.pos.length / 3;
    for (let k = 0; k < PROF.length; k++) {
      const [pr, py] = PROF[k], nr = k < PROF.length - 1 ? PROF[k + 1] : PROF[k], dr = pr - nr[0], dy = (nr[1] - py) || 0.1;
      for (let s = 0; s <= SIDES; s++) {
        const a = rot + s / SIDES * 6.2832, ca = Math.cos(a), sa = Math.sin(a);
        b.pos.push(x + ca * rad * pr, h * py, z + sa * rad * pr);
        const ny = dr * rad / (dy * h) + 0.25, nl = Math.hypot(1, ny); b.nor.push(ca / nl, ny / nl, sa / nl);
        b.col.push(c.r, c.g, c.b);
        b.uv.push(fu[0] + (fu[2] - fu[0]) * s / SIDES, fu[1] + (fu[3] - fu[1]) * py);
      }
    }
    for (let k = 0; k < PROF.length - 1; k++) for (let s = 0; s < SIDES; s++) {
      const a = base + k * (SIDES + 1) + s, d = a + SIDES + 1;
      b.idx.push(a, d, a + 1, a + 1, d, d + 1);
    }
  }

  // ---------------- mailboxes ----------------
  const MAILC = ['#2b2d30', '#1f4a2e', '#5e3520', '#9aa0a6', '#7d1f1f', '#2b2d30'];
  const m = data.mb;
  for (let i = 0; i < m.length; i += 4) {
    const x = m[i], z = m[i + 1], yaw = m[i + 2], st = m[i + 3], nx = Math.sin(yaw), nz = Math.cos(yaw), b = B(x, z);
    const c = C.set(MAILC[(hash(x, z, 5) * MAILC.length) | 0]).clone(), y0 = Math.min(STY[st].h, 1.45) - 0.55;
    box(b, x, z, nz, -nx, 0.36, 0.16, y0, y0 + 0.42, U.white, c);
    quad(b, x - nz * 0.18 + nx * 0.081, z + nx * 0.18 + nz * 0.081, x + nz * 0.18 + nx * 0.081, z - nx * 0.18 + nz * 0.081, y0, y0 + 0.42, U.mailf, c); // front faces the street
    box(b, x + nx * 0.01, z + nz * 0.01, nz, -nx, 0.4, 0.2, y0 + 0.42, y0 + 0.45, U.white, c.clone().multiplyScalar(0.7));
  }

  // ---------------- house number plates: [end][glyphs...][end] side by side (no overlap -> no z-fighting) ----------------
  const pl = data.pl;
  for (let i = 0; i < pl.length; i += 5) {
    const x = pl[i], z = pl[i + 1], yaw = pl[i + 2], st = pl[i + 3], txt = String(pl[i + 4]).toUpperCase().replace(/[^0-9A-H/]/g, '');
    if (!txt) continue;
    const nx = Math.sin(yaw), nz = Math.cos(yaw), rx = nz, rz = -nx, b = B(x, z); // (rx, rz) = reading direction seen from the street
    const cw = 0.075, ew = 0.025, W = txt.length * cw + 2 * ew, y0 = Math.min(STY[st].h, 1.45) - 0.42, y1 = y0 + 0.13;
    let u = -W / 2; const white = C.set('#ffffff').clone();
    const cell = (w, uv) => { const xa = x + rx * u, za = z + rz * u; u += w; quad(b, xa, za, x + rx * u, z + rz * u, y0, y1, uv, white); };
    cell(ew, glyphUV(GLYPHS.length + 1));
    for (const ch of txt) cell(cw, glyphUV(GLYPHS.indexOf(ch)));
    cell(ew, glyphUV(GLYPHS.length));
  }

  // ---------------- meshes ----------------
  const mat = new THREE.MeshStandardMaterial({ map: atlas, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, metalness: 0.05 });
  const meshes = [];
  for (const b of chunks.values()) {
    if (!b.idx.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    // compact normals / colours (8-bit, normalized): ~40% less GPU memory for ~600k vertices
    geo.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(b.nor, v => Math.round(v * 127)), 3, true));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(b.col, v => Math.round(Math.min(1, v) * 255)), 3, true));
    geo.setIndex(b.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.name = 'fences';
    mesh.userData.c = [b.cx, b.cz];
    scene.add(mesh); meshes.push(mesh);
  }
  // collision: fences, gates and hedges are solid
  for (let i = 0; i < segs.length; i += 4) world.addSeg(segs[i], segs[i + 1], segs[i + 2], segs[i + 3]);

  let tick = 0;
  return {
    meshes, // for tests
    update() { // distance cull (cheap: ~100 chunks, every 10th frame)
      if (tick++ % 10) return;
      const cp = ctx.camera.position;
      for (const m of meshes) m.visible = Math.hypot(m.userData.c[0] - cp.x, m.userData.c[1] - cp.z) < FAR + CH * 0.71;
    },
  };
}
