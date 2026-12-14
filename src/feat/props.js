// Rozwalane rekwizyty: kosze na śmieci przy domach (segregacja), pachołki na torze PORD, dwa miejsca robót drogowych,
// bele siana i kostki słomy na polach, palety i stosy opon przy gospodarstwach i zakładach.
// Every prop is a small rigid body (position, velocity, quaternion, angular velocity) that sleeps at home until the car
// hits it; ground contact = impulses at a few contact points per shape (bounce, friction, rolling bales). One InstancedMesh
// per prop type: instances near the camera are written every 0.5 s, awake ones every frame. Knocked props go back home
// 90 s later when the player is > 80 m away.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const OWN27 = [64, 897];           // Łąkowa 27: the player's house, nothing of ours goes near it
const HIVE = [605, 439];           // bees.js giant skep on the field
const ROADWORKS = [['Łąkowa', 95, 330], ['Kościelna', 300, -47]]; // [road name, seed x, z]: snapped to the road at init
const G = 9.81, CELL = 8;

export async function init(ctx) {
  const { THREE, scene, world, map } = ctx;
  const fences = await fetch('data/feat_fences.json', { cache: 'no-store' }).then(r => r.json()).catch(() => null); // gates: keep driveways free
  const h01 = (x, z, s = 0) => { const v = Math.sin(x * 12.9898 + z * 78.233 + s * 37.719) * 43758.5453; return v - Math.floor(v); };

  // ---------------- texture atlas 1024 x 512 ----------------
  const AW = 1024, AH = 512, cv = document.createElement('canvas'); cv.width = AW; cv.height = AH;
  const g = cv.getContext('2d');
  const RG = {
    grain: [0, 0, 128, 128], lab: [128, 0, 128, 128], stripes: [768, 0, 256, 64], wood: [768, 64, 256, 64],
    a14: [0, 128, 256, 256], plate: [256, 128, 256, 64], tread: [256, 192, 256, 64], dirt: [256, 256, 256, 128],
    straw: [512, 128, 256, 256], spiral: [768, 128, 256, 256], wrap: [0, 384, 512, 128], wrapEnd: [512, 384, 128, 128], kostka: [640, 384, 384, 128],
  };
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const speck = ([x, y, w, h], base, amp, n, sz = 2) => {
    if (base) { g.fillStyle = base; g.fillRect(x, y, w, h); }
    for (let i = 0; i < n; i++) { const v = (rnd() - 0.5) * amp; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(x + rnd() * w, y + rnd() * h, 1 + rnd() * sz, 1 + rnd() * sz); }
  };
  const clip = ([x, y, w, h], fn) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); fn(x, y, w, h); g.restore(); };
  speck(RG.grain, '#f4f4f4', 0.12, 1500);
  // bin stickers: 5 cells of 128 px
  const BINS = [ // [type id, body colour, sticker lines]
    ['zmieszane', '#2a2c2e', ['ZMIESZANE']], ['metale', '#e2bb12', ['METALE', 'I TWORZYWA', 'SZTUCZNE']],
    ['papier', '#1d5cb0', ['PAPIER']], ['szklo', '#2c8236', ['SZKŁO']], ['bio', '#6a4325', ['BIO']],
  ];
  BINS.forEach(([, col, lines], i) => clip([128 + i * 128, 0, 128, 128], (x, y, w, h) => {
    g.fillStyle = '#f3f3ef'; g.fillRect(x, y, w, h); g.fillStyle = col; g.fillRect(x, y, w, 14); g.fillRect(x, y + h - 14, w, 14);
    g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((t, k) => { let fs = 30; g.font = `bold ${fs}px sans-serif`; while (g.measureText(t).width > w - 12) g.font = `bold ${--fs}px sans-serif`; g.fillText(t, x + w / 2, y + h / 2 + (k - (lines.length - 1) / 2) * 28); });
  }));
  clip(RG.stripes, (x, y, w, h) => { g.fillStyle = '#f2f2f2'; g.fillRect(x, y, w, h); g.fillStyle = '#d11f26'; for (let k = -2; k < 9; k++) { g.beginPath(); g.moveTo(x + k * 40, y + h); g.lineTo(x + k * 40 + 20, y + h); g.lineTo(x + k * 40 + 20 + h, y); g.lineTo(x + k * 40 + h, y); g.fill(); } speck([x, y, w, h], null, 0.1, 300); });
  clip(RG.wood, (x, y, w, h) => { g.fillStyle = '#c8a06a'; g.fillRect(x, y, w, h); for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(90,55,20,${rnd() * 0.3})`; g.fillRect(x, y + rnd() * h, w, 1); } speck([x, y, w, h], null, 0.15, 400); });
  clip(RG.a14, (x, y, w, h) => { // A-14 „roboty drogowe”: yellow triangle, red border, worker with a shovel
    g.fillStyle = '#9aa0a6'; g.fillRect(x, y, w, h);
    const tri = (m, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(x + 8 + m * 1.73, y + 240 - m); g.lineTo(x + 248 - m * 1.73, y + 240 - m); g.lineTo(x + 128, y + 32 + m * 2); g.closePath(); g.fill(); };
    tri(0, '#f4f4f4'); tri(5, '#cf1f25'); tri(24, '#f6c400');
    g.fillStyle = '#111'; g.strokeStyle = '#111'; g.lineCap = 'round';
    g.beginPath(); g.arc(x + 112, y + 118, 10, 0, 7); g.fill();                                  // head
    g.lineWidth = 14; g.beginPath(); g.moveTo(x + 116, y + 134); g.lineTo(x + 132, y + 178); g.stroke(); // torso
    g.lineWidth = 9; g.beginPath(); g.moveTo(x + 132, y + 178); g.lineTo(x + 118, y + 214); g.moveTo(x + 132, y + 178); g.lineTo(x + 150, y + 212); g.stroke(); // legs
    g.beginPath(); g.moveTo(x + 120, y + 146); g.lineTo(x + 98, y + 168); g.stroke();             // arm
    g.lineWidth = 5; g.beginPath(); g.moveTo(x + 84, y + 140); g.lineTo(x + 104, y + 196); g.stroke(); // shovel handle
    g.beginPath(); g.moveTo(x + 96, y + 192); g.lineTo(x + 112, y + 186); g.lineTo(x + 116, y + 206); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(x + 150, y + 214); g.quadraticCurveTo(x + 178, y + 168, x + 196, y + 214); g.fill(); // pile of earth
  });
  clip(RG.plate, (x, y, w, h) => { g.fillStyle = '#111'; g.fillRect(x, y, w, h); g.fillStyle = '#f4f4f4'; g.fillRect(x + 5, y + 5, w - 10, h - 10); g.fillStyle = '#111'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ROBOTY DROGOWE', x + w / 2, y + h / 2 + 1); });
  clip(RG.tread, (x, y, w, h) => { g.fillStyle = '#1b1b1b'; g.fillRect(x, y, w, h); g.fillStyle = '#2b2b2b'; for (let i = 0; i < 32; i++) { g.fillRect(x + i * 8, y + 6, 5, 22); g.fillRect(x + i * 8 + 4, y + 36, 5, 22); } speck([x, y, w, h], null, 0.08, 300); });
  speck(RG.dirt, '#5b4431', 0.3, 5000, 3); clip(RG.dirt, (x, y, w, h) => { for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(${150 + rnd() * 60},${140 + rnd() * 50},${120 + rnd() * 40},0.7)`; g.beginPath(); g.arc(x + rnd() * w, y + rnd() * h, 1 + rnd() * 3, 0, 7); g.fill(); } });
  const strawLines = (r, base, n, vertical) => clip(r, (x, y, w, h) => {
    g.fillStyle = base; g.fillRect(x, y, w, h);
    for (let i = 0; i < n; i++) { const c = rnd() < 0.5 ? `rgba(255,236,170,${0.3 + rnd() * 0.4})` : `rgba(110,80,30,${0.2 + rnd() * 0.3})`; g.strokeStyle = c; g.lineWidth = 1 + rnd() * 1.5; const px = x + rnd() * w, py = y + rnd() * h, l = 10 + rnd() * 30, a = (vertical ? Math.PI / 2 : 0) + (rnd() - 0.5) * 0.6; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); g.stroke(); }
  });
  strawLines(RG.straw, '#cfae5f', 2600, false);
  clip(RG.spiral, (x, y, w, h) => { strawLines([x, y, w, h], '#c9a755', 1500, false); g.strokeStyle = 'rgba(95,65,25,0.55)'; g.lineWidth = 3; g.beginPath(); for (let a = 0; a < 40; a += 0.05) { const rr = a * 3; g.lineTo(x + w / 2 + Math.cos(a) * rr, y + h / 2 + Math.sin(a) * rr); } g.stroke(); });
  clip(RG.wrap, (x, y, w, h) => { g.fillStyle = '#eef0ea'; g.fillRect(x, y, w, h); for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '120,125,115'},${0.15 + rnd() * 0.25})`; g.lineWidth = 1 + rnd() * 3; const px = x + rnd() * w; g.beginPath(); g.moveTo(px, y); g.lineTo(px + (rnd() - 0.5) * 60, y + h); g.stroke(); } g.fillStyle = 'rgba(0,0,0,0.12)'; for (let k = 0; k < 5; k++) g.fillRect(x + k * 102 + 20, y, 3, h); });
  clip(RG.wrapEnd, (x, y, w, h) => { g.fillStyle = '#e9ebe5'; g.fillRect(x, y, w, h); for (let i = 0; i < 60; i++) { const a = rnd() * 7; g.strokeStyle = `rgba(110,115,105,${0.1 + rnd() * 0.25})`; g.lineWidth = 1 + rnd() * 2; g.beginPath(); g.moveTo(x + w / 2 + Math.cos(a) * 6, y + h / 2 + Math.sin(a) * 6); g.lineTo(x + w / 2 + Math.cos(a) * 64, y + h / 2 + Math.sin(a) * 64); g.stroke(); } });
  clip(RG.kostka, (x, y, w, h) => { strawLines([x, y, w, h], '#d4b466', 2200, true); g.fillStyle = 'rgba(60,40,15,0.6)'; g.fillRect(x, y + h * 0.3, w, 3); g.fillRect(x, y + h * 0.68, w, 3); });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const matShiny = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.5 });
  const matMatte = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.95 });

  // ---------------- geometry: parts in the ground frame (y = 0 at the base), uv into an atlas region, flat colour ----------------
  const P = (geo, reg, hex = '#ffffff') => {
    const gg = geo.index ? geo.toNonIndexed() : geo, uv = gg.attributes.uv, n = uv.count, [rx, ry, rw, rh] = reg || RG.grain;
    for (let i = 0; i < n; i++) uv.setXY(i, (rx + uv.getX(i) * rw) / AW, 1 - (ry + (1 - uv.getY(i)) * rh) / AH);
    const c = new THREE.Color(hex), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    gg.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return gg;
  };
  const Box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const Cyl = (rt, rb, h, seg, open) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  const tri = (ax, ay, bx, by, cx, cy, zz, uvs, back) => { // flat triangle facing +z (or -z)
    const geo = new THREE.BufferGeometry(), pos = back ? [bx, by, zz, ax, ay, zz, cx, cy, zz] : [ax, ay, zz, bx, by, zz, cx, cy, zz];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, back ? -1 : 1, 0, 0, back ? -1 : 1, 0, 0, back ? -1 : 1], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(back ? [uvs[2], uvs[3], uvs[0], uvs[1], uvs[4], uvs[5]] : uvs, 2));
    return geo;
  };
  const build = (parts, com) => mergeGeometries(parts).translate(0, -com, 0);
  const boxPts = (sx, y0, y1, sz) => { const a = []; for (const y of [y0, y1]) for (const x of [-sx, sx]) for (const z of [-sz, sz]) a.push(x, y, z); return a; };
  const rimPts = (axis, half, r, n, extra = []) => { // two rings of n points (axis 'x' = lying cylinder, 'y' = standing)
    const a = [];
    for (const s of [-half, half]) for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2, u = Math.cos(t) * r, v = Math.sin(t) * r; if (axis === 'x') a.push(s, u, v); else a.push(u, s, v); }
    return a.concat(extra);
  };

  function binGeo(col, li) { // 240 l wheelie bin, front (sticker) +z, wheels and handle at the back
    const body = Box(0.52, 0.95, 0.62, 0, 0.525, 0), p = body.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.5) { p.setX(i, p.getX(i) * 1.1); p.setZ(i, p.getZ(i) * 1.1); } // tapered tub
    const lab = new THREE.PlaneGeometry(0.3, 0.3).translate(0, 0.62, 0.333);
    const L = RG.lab, labReg = [L[0] + li * 128, L[1], 128, 128];
    const parts = [P(body, null, col), P(Box(0.6, 0.05, 0.74, 0, 1.03, 0.02), null, col), P(Box(0.62, 0.03, 0.05, 0, 1.0, 0.37), null, col),
      P(Cyl(0.02, 0.02, 0.5, 6).rotateZ(Math.PI / 2).translate(0, 0.98, -0.39), null, col), P(lab, labReg)];
    for (const s of [-1, 1]) parts.push(P(Cyl(0.1, 0.1, 0.06, 10).rotateZ(Math.PI / 2).translate(s * 0.27, 0.1, -0.31), RG.tread, '#ffffff'));
    parts.push(P(Cyl(0.015, 0.015, 0.6, 5).rotateZ(Math.PI / 2).translate(0, 0.1, -0.31), null, '#333333'));
    return build(parts, 0.5);
  }
  function coneGeo() { // 70 cm pachołek: black base, orange with two white reflective bands
    const parts = [P(Box(0.38, 0.04, 0.38, 0, 0.02, 0), null, '#151515')];
    const R = y => 0.16 - (y - 0.04) * 0.19, bands = [[0.04, 0.3, '#ff5a0a'], [0.3, 0.38, '#f4f4f4'], [0.38, 0.47, '#ff5a0a'], [0.47, 0.53, '#f4f4f4'], [0.53, 0.66, '#ff5a0a']];
    for (const [y0, y1, c] of bands) parts.push(P(Cyl(R(y1), R(y0), y1 - y0, 14, true).translate(0, (y0 + y1) / 2, 0), null, c));
    parts.push(P(Cyl(0.0, R(0.66), 0.05, 14, true).translate(0, 0.685, 0), null, '#ff5a0a'));
    return build(parts, 0.17);
  }
  function barrierGeo() { // zapora drogowa: red-white plank on two A-frame legs
    const parts = [P(Box(1.5, 0.25, 0.04, 0, 0.92, 0), RG.stripes)];
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) parts.push(P(Box(0.05, 1.05, 0.05, 0, 0, 0).rotateX(t * 0.3).translate(s * 0.62, 0.52, t * 0.15), null, '#d9d9d9'));
      parts.push(P(Box(0.08, 0.05, 0.66, s * 0.62, 0.025, 0), null, '#202020'));
    }
    return build(parts, 0.55);
  }
  function signGeo() { // portable A-14 on a cross base with a „ROBOTY DROGOWE” plate
    const a = RG.a14, U = (px, py) => [(a[0] + px) / AW, 1 - (a[1] + py) / AH];
    const parts = [P(Cyl(0.025, 0.025, 1.95, 6).translate(0, 0.975, -0.03), null, '#9a9ea3'),
      P(Box(0.9, 0.07, 0.12, 0, 0.035, 0), null, '#1c1c1c'), P(Box(0.12, 0.07, 0.9, 0, 0.035, 0), null, '#1c1c1c'),
      P(Box(0.4, 0.12, 0.28, 0, 0.13, 0), RG.dirt, '#cfc29a'), // sandbag
      // the triangle's uvs are already in atlas space: P() maps them again, so pass the identity region
      P(tri(-0.45, 1.22, 0.45, 1.22, 0, 2.0, 0.0, [...U(8, 240), ...U(248, 240), ...U(128, 32)]), [0, 0, AW, AH]),
      P(tri(-0.45, 1.22, 0.45, 1.22, 0, 2.0, -0.012, [0, 0, 1, 0, 0.5, 1], true), null, '#8d9196'),
      P(new THREE.PlaneGeometry(0.72, 0.18).translate(0, 1.08, 0), RG.plate), P(new THREE.PlaneGeometry(0.72, 0.18).rotateY(Math.PI).translate(0, 1.08, -0.012), null, '#8d9196')];
    return build(parts, 0.6);
  }
  function baleGeo(wrapped) { // round bale lying on its side, axis = local x, r 0.65, length 1.2
    const side = Cyl(0.65, 0.65, 1.2, 20, true).rotateZ(Math.PI / 2).translate(0, 0.65, 0);
    const parts = [P(side, wrapped ? RG.wrap : RG.straw, wrapped ? '#ffffff' : '#ffffff')];
    for (const s of [-1, 1]) parts.push(P(new THREE.CircleGeometry(0.65, 20).rotateY(s * Math.PI / 2).translate(s * 0.6, 0.65, 0), wrapped ? RG.wrapEnd : RG.spiral));
    return build(parts, 0.65);
  }
  const kostkaGeo = () => build([P(Box(0.9, 0.4, 0.48, 0, 0.2, 0), RG.kostka)], 0.2);
  function palletGeo() { // 3 stacked euro pallets 1.2 x 0.8 x 0.144
    const parts = [];
    for (let k = 0; k < 3; k++) {
      const y = k * 0.144, sh = (k % 2 ? '#d4b48a' : '#ffffff');
      for (let i = 0; i < 5; i++) parts.push(P(Box(1.2, 0.022, i % 2 ? 0.1 : 0.145, 0, y + 0.133, -0.3275 + i * 0.16375), RG.wood, sh));
      for (const z of [-0.35, 0, 0.35]) {
        parts.push(P(Box(1.2, 0.022, 0.1, 0, y + 0.1, z), RG.wood, sh), P(Box(1.2, 0.022, 0.1, 0, y + 0.011, z), RG.wood, sh));
        for (const x of [-0.55, 0, 0.55]) parts.push(P(Box(0.1, 0.078, 0.1, x, y + 0.061, z), RG.wood, '#b89a72'));
      }
    }
    return build(parts, 0.216);
  }
  function tyresGeo() { // 4 stacked old tyres
    const parts = [];
    for (let k = 0; k < 4; k++) {
      const y = k * 0.24 + 0.12;
      parts.push(P(Cyl(0.33, 0.33, 0.22, 16, true).translate(0, y, 0), RG.tread), P(Cyl(0.21, 0.21, 0.22, 12, true).scale(-1, 1, 1).translate(0, y, 0), null, '#151515'));
      for (const s of [-1, 1]) parts.push(P(new THREE.RingGeometry(0.21, 0.33, 16).rotateX(-s * Math.PI / 2).translate(0, y + s * 0.11, 0), null, '#1e1e1e'));
    }
    return build(parts, 0.48);
  }

  // ---------------- prop types ----------------
  // dims = full extents (for the inertia), com = centre of mass above the base, r = radius for the car test,
  // br = bounding radius around the com, cp = contact points (com frame), e = bounce, mu = friction, wd = angular damping on the ground
  const types = [];
  function type(o) {
    const [sx, sy, sz] = o.dims, m = o.mass, cp = o.cp.map((v, i) => i % 3 === 1 ? v - o.com : v);
    const T = { e: 0.3, mu: 0.6, wd: 1.5, lift: 0.3, R: 220, mat: matShiny, ...o, cp, list: [], mesh: null,
      iI: [12 / (m * (sy * sy + sz * sz)), 12 / (m * (sx * sx + sz * sz)), 12 / (m * (sx * sx + sy * sy))] };
    if (o.iIx) T.iI[0] = o.iIx;
    types.push(T); return T;
  }
  const binT = BINS.map(([id, col], i) => type({ id: 'bin_' + id, geo: binGeo(col, i), dims: [0.6, 1.07, 0.74], com: 0.5, mass: 14, r: 0.4, br: 0.75,
    cp: boxPts(0.29, 0, 1.06, 0.37), pts: 40, snd: 'plastic', lift: 0.35 }));
  const coneT = type({ id: 'cone', geo: coneGeo(), dims: [0.38, 0.7, 0.38], com: 0.17, mass: 3.5, r: 0.2, br: 0.55, cp: [-0.19, 0, -0.19, 0.19, 0, -0.19, -0.19, 0, 0.19, 0.19, 0, 0.19, 0, 0.71, 0], pts: 25, snd: 'plastic', lift: 0.3, e: 0.35, mu: 0.7 });
  const barT = type({ id: 'barrier', geo: barrierGeo(), dims: [1.5, 1.05, 0.66], com: 0.55, mass: 9, r: 0.55, br: 0.9, cp: [...boxPts(0.66, 0, 0, 0.33), -0.75, 1.05, 0, 0.75, 1.05, 0, -0.75, 0.8, 0, 0.75, 0.8, 0], pts: 30, snd: 'plastic', lift: 0.4 });
  const signT = type({ id: 'sign', geo: signGeo(), dims: [0.9, 2.0, 0.9], com: 0.6, mass: 12, r: 0.4, br: 1.45, cp: [...boxPts(0.45, 0, 0, 0.45), -0.45, 1.22, 0, 0.45, 1.22, 0, 0, 2.0, 0], pts: 60, snd: 'plastic', lift: 0.3 });
  const baleW = type({ id: 'bale_wrap', geo: baleGeo(true), dims: [1.2, 1.3, 1.3], com: 0.65, mass: 450, r: 0.68, br: 0.9, cp: rimPts('x', 0.6, 0.65, 10).map((v, i) => i % 3 === 1 ? v + 0.65 : v), pts: 100, snd: 'soft', lift: 0.08, wd: 0.35, e: 0.15, mu: 0.8, R: 450, iIx: 2 / (450 * 0.65 * 0.65) });
  const baleS = type({ id: 'bale_straw', geo: baleGeo(false), dims: [1.2, 1.3, 1.3], com: 0.65, mass: 250, r: 0.68, br: 0.9, cp: baleW.cp.map((v, i) => i % 3 === 1 ? v + 0.65 : v), pts: 80, snd: 'soft', lift: 0.1, wd: 0.35, e: 0.15, mu: 0.8, R: 450, mat: matMatte, iIx: 2 / (250 * 0.65 * 0.65) });
  const kostT = type({ id: 'kostka', geo: kostkaGeo(), dims: [0.9, 0.4, 0.48], com: 0.2, mass: 18, r: 0.42, br: 0.55, cp: boxPts(0.45, 0, 0.4, 0.24), pts: 30, snd: 'soft', lift: 0.4, mu: 0.8, R: 300, mat: matMatte });
  const palT = type({ id: 'pallets', geo: palletGeo(), dims: [1.2, 0.432, 0.8], com: 0.216, mass: 66, r: 0.55, br: 0.8, cp: boxPts(0.6, 0, 0.432, 0.4), pts: 50, snd: 'wood', lift: 0.25, R: 250, mat: matMatte });
  const tyreT = type({ id: 'tyres', geo: tyresGeo(), dims: [0.66, 0.96, 0.66], com: 0.48, mass: 36, r: 0.34, br: 0.65, cp: rimPts('y', 0.48, 0.33, 8).map((v, i) => i % 3 === 1 ? v + 0.48 : v), pts: 50, snd: 'rubber', lift: 0.3, e: 0.45, R: 250, mat: matMatte });

  // ---------------- bodies ----------------
  const grid = new Map(), moved = [], awake = [];
  const gkey = (x, z) => (Math.floor(x / CELL) + 2000) * 4000 + Math.floor(z / CELL) + 2000;
  const _e = new THREE.Euler();
  function add(T, x, z, yaw, tilt = 0) {
    const q = new THREE.Quaternion().setFromEuler(_e.set(0, yaw, tilt, 'YXZ'));
    const gy = world.heightAt?.(x, z) || 0; // raised pavement: 8 cm kerb
    const b = { T, hx: x, hz: z, hy: T.com + gy, hgy: gy, gy, px: x, pz: z, hq: q.clone(), x, y: T.com + gy, z, q, v: new THREE.Vector3(), w: new THREE.Vector3(), awake: false, sleepT: 0, knocked: false, kT: 0, slot: -1, ai: -1, mi: -1 };
    T.list.push(b);
    const k = gkey(x, z); let c = grid.get(k); if (!c) grid.set(k, c = []); c.push(b);
    return b;
  }
  const near = (x, z, r, pts) => { for (let i = 0; i < pts.length; i += 2) if ((pts[i] - x) ** 2 + (pts[i + 1] - z) ** 2 < r * r) return true; return false; };
  const occupied = []; // x, z of everything placed (spacing)
  const ok = (x, z, minRoad, gap = 0.8) => world.inside(x, z) && !world.inBuilding(x, z) && !near(x, z, gap, occupied) && (world.roadAt(x, z)?.d ?? 99) > minRoad
    && Math.hypot(x - OWN27[0], z - OWN27[1]) > 22 && Math.hypot(x - HIVE[0], z - HIVE[1]) > 12;
  const put = (T, x, z, yaw, tilt) => { occupied.push(x, z); return add(T, x, z, yaw, tilt); };
  const inPoly = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  const bbox = p => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); } return [a, b, c, d]; };
  const lampPts = []; for (let i = 0; i < world.lamps.length; i += 3) lampPts.push(world.lamps[i], world.lamps[i + 1]);
  // walk every road segment at a spacing: fn(x, z, ux, uz, road) for points along the centreline
  const walk = (roads, step, fn) => { for (const r of roads) { const p = r.p; let acc = step / 2; for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz); if (l < 0.01) continue; for (; acc < l; acc += step) fn(p[i] + dx / l * acc, p[i + 1] + dz / l * acc, dx / l, dz / l, r); acc -= l; } } };

  // --- waste bins in the verge in front of houses ---
  {
    const FRONT = { residential: 1, living_street: 1, tertiary: 1, primary: 1, unclassified: 1 };
    const roads = map.roads.filter(r => FRONT[r.t]).map(r => ({ r, bb: bbox(r.p) }));
    const gates = [], wickets = [];
    if (fences) for (const f of fences.f) if (f[1]) { const x1 = f[2], z1 = f[3], x2 = f[f.length - 2], z2 = f[f.length - 1]; (f[1] === 1 ? gates : wickets).push((x1 + x2) / 2, (z1 + z2) / 2, Math.hypot(x2 - x1, z2 - z1) / 2); }
    const nearGate = (x, z) => { for (let i = 0; i < gates.length; i += 3) if (Math.hypot(gates[i] - x, gates[i + 1] - z) < gates[i + 2] + 1.0) return true; for (let i = 0; i < wickets.length; i += 3) if (Math.hypot(wickets[i] - x, wickets[i + 1] - z) < 1.0) return true; return false; };
    const houses = map.buildings.filter(b => b.k === 'h').map(b => { const p = b.p; let x = 0, z = 0, n = 0; for (let i = 0; i + 2 < p.length; i += 2) { x += p[i]; z += p[i + 1]; n++; } return [x / n, z / n]; })
      .sort((a, b) => h01(a[0], a[1], 3) - h01(b[0], b[1], 3));
    let total = 0;
    for (const [cx, cz] of houses) {
      if (total >= 540) break;
      let best = null, bd = 1e9;
      for (const { r, bb } of roads) {
        if (cx < bb[0] - 45 || cx > bb[1] + 45 || cz < bb[2] - 45 || cz > bb[3] + 45) continue;
        const p = r.p;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l2 = dx * dx + dz * dz; if (l2 < 16) continue;
          const t = Math.max(0, Math.min(1, ((cx - p[i]) * dx + (cz - p[i + 1]) * dz) / l2)), px = p[i] + dx * t, pz = p[i + 1] + dz * t, d = Math.hypot(cx - px, cz - pz) - r.w / 2;
          if (d < bd) { bd = d; best = { r, px, pz, ux: dx / Math.sqrt(l2), uz: dz / Math.sqrt(l2) }; }
        }
      }
      if (!best || bd > 30 || bd < 3) continue;
      const { r, px, pz, ux, uz } = best;
      let nx = -uz, nz = ux; if ((cx - px) * nx + (cz - pz) * nz < 0) { nx = -nx; nz = -nz; }
      const h = h01(cx, cz, 1), n = 1 + (h < 0.55) + (h < 0.18), side = h01(cx, cz, 2) < 0.5 ? -1 : 1;
      const off = r.w / 2 + 0.6 + h01(cx, cz, 4) * 0.8, along = side * (1.5 + h01(cx, cz, 5) * 3);
      const yaw = Math.atan2(-nx, -nz); // sticker faces the street
      const kinds = [0, 1, 2 + Math.floor(h01(cx, cz, 6) * 3)];
      for (let k = 0; k < n; k++) {
        const a = along + side * k * 0.72, x = px + ux * a + nx * off, z = pz + uz * a + nz * off;
        if (!ok(x, z, 0.35, 0.65) || near(x, z, 0.9, lampPts) || nearGate(x, z)) break;
        const rr = world.roadAt(x, z); if (rr && rr.road !== r && rr.d < 1.5) break; // corner of a side street
        put(binT[kinds[k]], x, z, yaw + (h01(x, z, 7) - 0.5) * 0.35); total++;
      }
    }
  }

  // --- PORD (ul. Żuławska 5): slalom cones along the drift track, cone gates and tyre walls on the karting loop ---
  const raceways = map.roads.filter(r => r.t === 'raceway').sort((a, b) => a.p[0] - b.p[0]);
  if (raceways[0]) { let k = 0; walk([raceways[0]], 11, (x, z, ux, uz) => { const s = k++ % 2 ? 1.3 : -1.3; put(coneT, x - uz * s, z + ux * s, h01(x, z) * 6); }); }
  if (raceways[1]) {
    const r = raceways[1], pts = []; walk([r], 4, (x, z, ux, uz) => pts.push([x, z, ux, uz]));
    for (let i = 0; i < pts.length; i++) {
      const [x, z, ux, uz] = pts[i], [, , vx, vz] = pts[(i + 3) % pts.length], turn = ux * vz - uz * vx;
      if (Math.abs(turn) > 0.35 && i % 2 === 0) { const s = Math.sign(turn) * (r.w / 2 + 0.9); put(tyreT, x - uz * s, z + ux * s, i); } // outside of the bend
      else if (Math.abs(turn) < 0.12 && i % 6 === 0) for (const s of [-1, 1]) put(coneT, x - uz * s * (r.w / 2 - 0.3), z + ux * s * (r.w / 2 - 0.3), i);
    }
  }
  if (raceways[0]) ctx.mapMarkers.push({ x: 1030, z: -620, color: '#ff7a1a', label: 'PORD: slalom między pachołkami' });

  // --- road works: verge dug up, barriers along the kerb, cones, A-14 sign 18 m before ---
  const dirtParts = [];
  for (const [name, sx, sz] of ROADWORKS) {
    let best = null, bd = 1e9;
    for (const r of map.roads) if (r.n === name) for (let i = 0; i + 3 < r.p.length; i += 2) {
      const p = r.p, dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l2 = dx * dx + dz * dz; if (l2 < 1) continue;
      const t = Math.max(0, Math.min(1, ((sx - p[i]) * dx + (sz - p[i + 1]) * dz) / l2)), px = p[i] + dx * t, pz = p[i + 1] + dz * t, d = Math.hypot(sx - px, sz - pz);
      if (d < bd) { bd = d; best = { r, px, pz, ux: dx / Math.sqrt(l2), uz: dz / Math.sqrt(l2) }; }
    }
    if (!best) continue;
    const { r, px, pz, ux, uz } = best, nx = -uz, nz = ux; // n = right-hand side of the travel direction u
    const at = (a, o) => [px + ux * a + nx * o, pz + uz * a + nz * o], along = Math.atan2(-uz, ux), e0 = r.w / 2;
    for (const a of [-3, -1.5, 0, 1.5, 3].map(v => v * 1.0)) { const [x, z] = at(a, e0 + 0.15); put(barT, x, z, along); }
    for (const a of [-3.9, 3.9]) { const [x, z] = at(a, e0 + 1.0); put(barT, x, z, along + Math.PI / 2); }
    for (const a of [-11, -8, -5.2]) { const [x, z] = at(a, e0 - 0.35 - (a + 11) * 0.04); put(coneT, x, z, a); }
    { const [x, z] = at(-18, e0 + 0.9); put(signT, x, z, Math.atan2(-ux, -uz)); }
    { const [x, z] = at(4.6, e0 + 0.8); put(coneT, x, z, 1); }
    const [dx, dz] = at(0, e0 + 1.1), [mx, mz] = at(1.6, e0 + 1.2);
    dirtParts.push(P(new THREE.PlaneGeometry(6.6, 1.7).rotateX(-Math.PI / 2).rotateY(along).translate(dx, 0.06, dz), RG.dirt),
      P(new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.0, 0.5, 0.6).rotateY(along).translate(mx, 0.02, mz), RG.dirt, '#bfae96'));
    world.addCircle(mx, mz, 0.6);
    ctx.mapMarkers.push({ x: dx, z: dz, color: '#ff9d00', label: 'Roboty drogowe, ul. ' + name });
  }
  if (dirtParts.length) { const m = new THREE.Mesh(mergeGeometries(dirtParts), matMatte); m.receiveShadow = true; scene.add(m); }

  // --- hay: rows of round bales (wrapped / straw) and small straw cubes on farmland beside roads ---
  {
    const farms = map.areas.filter(a => a.t === 'farmland' || a.t === 'meadow').map(a => ({ p: a.p, bb: bbox(a.p) }));
    const farmAt = (x, z) => farms.some(f => x > f.bb[0] && x < f.bb[1] && z > f.bb[2] && z < f.bb[3] && inPoly(x, z, f.p));
    const clusters = []; let nRound = 0, nKost = 0;
    walk(map.roads.filter(r => r.t !== 'raceway' && r.t !== 'service'), 40, (x0, z0, ux, uz, r) => {
      for (const sd of [-1, 1]) {
        const hh = h01(x0, z0, sd + 9); if (hh > 0.3) continue;
        const off = sd * (r.w / 2 + 8 + h01(x0, z0, sd + 11) * 16), x = x0 - uz * off, z = z0 + ux * off;
        if (near(x, z, 70, clusters) || !farmAt(x, z) || !ok(x, z, 5, 3)) continue;
        clusters.push(x, z);
        const kind = hh < 0.13 ? 0 : hh < 0.22 ? 1 : 2, yaw = Math.atan2(ux, uz) + (h01(x, z, 12) - 0.5) * 0.4, ax = Math.sin(yaw), az = Math.cos(yaw);
        if (kind === 0 && nRound < 190) { // wrapped rounds stored in a row, end to end with small gaps (local x = along the row)
          const n = 3 + Math.floor(h01(x, z, 13) * 5);
          for (let k = 0; k < n; k++) { const a = k * 1.45 + h01(x, z, k) * 0.15, bx = x + az * a, bz = z - ax * a; if (farmAt(bx, bz) && ok(bx, bz, 4, 1.2)) { put(baleW, bx, bz, yaw + (h01(bx, bz) - 0.5) * 0.12); nRound++; } }
        } else if (kind === 1 && nRound < 190) { // straw rounds left where the baler dropped them: scattered over the field
          const n = 3 + Math.floor(h01(x, z, 13) * 4);
          for (let k = 0; k < n; k++) {
            const a = (k - n / 2) * 9 + (h01(x, z, k + 30) - 0.5) * 5, o = (h01(x, z, k + 40) - 0.5) * 14, bx = x + az * a + ax * o, bz = z - ax * a + az * o;
            if (farmAt(bx, bz) && ok(bx, bz, 4, 2)) { put(baleS, bx, bz, h01(bx, bz) * 6.28); nRound++; }
          }
        } else if (kind === 2 && nKost < 90) { // small cubes in two loose rows
          const n = 4 + Math.floor(h01(x, z, 14) * 5);
          for (let k = 0; k < n; k++) { const row = k % 2, col = k >> 1, bx = x + az * col * 1.0 + ax * row * 0.6, bz = z - ax * col * 1.0 + az * row * 0.6; if (farmAt(bx, bz) && ok(bx, bz, 4, 0.4)) { put(kostT, bx, bz, yaw + (h01(bx, bz) - 0.5) * 0.3); nKost++; } }
        }
      }
    });
  }

  // --- pallets and tyre stacks in farmyards and industrial yards next to roads ---
  {
    const yards = map.areas.filter(a => a.t === 'farmyard' || a.t === 'industrial').map(a => ({ p: a.p, bb: bbox(a.p) }));
    const yardAt = (x, z) => yards.some(f => x > f.bb[0] && x < f.bb[1] && z > f.bb[2] && z < f.bb[3] && inPoly(x, z, f.p));
    const clear = (x, z) => !world.inBuilding(x + 1.3, z) && !world.inBuilding(x - 1.3, z) && !world.inBuilding(x, z + 1.3) && !world.inBuilding(x, z - 1.3);
    const spots = []; let nP = 0, nT = 0;
    walk(map.roads.filter(r => r.t !== 'raceway'), 18, (x0, z0, ux, uz, r) => {
      for (const sd of [-1, 1]) {
        const hh = h01(x0, z0, sd + 21); if (hh > 0.45) continue;
        const off = sd * (r.w / 2 + 3 + h01(x0, z0, sd + 23) * 8), x = x0 - uz * off, z = z0 + ux * off;
        if (near(x, z, 15, spots) || !yardAt(x, z) || !clear(x, z) || !ok(x, z, 2, 2)) continue;
        spots.push(x, z);
        const yaw = Math.atan2(ux, uz), n = 1 + Math.floor(h01(x, z, 24) * 3);
        for (let k = 0; k < n; k++) {
          const bx = x + Math.cos(yaw) * k * 1.4, bz = z - Math.sin(yaw) * k * 1.4;
          if (!yardAt(bx, bz) || !clear(bx, bz) || !ok(bx, bz, 2, 0.9)) break;
          if (hh < 0.25 && nP < 60) { put(palT, bx, bz, yaw + (h01(bx, bz) - 0.5) * 0.3); nP++; } else if (nT < 50) { put(tyreT, bx, bz, 0); nT++; }
        }
      }
    });
  }

  // ---------------- meshes ----------------
  const m4 = new THREE.Matrix4(), _p = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
  for (const T of types) {
    const mesh = new THREE.InstancedMesh(T.geo, T.mat, Math.max(1, T.list.length));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.count = 0; mesh.visible = false;
    T.mesh = mesh; T.dirty = false; scene.add(mesh);
  }
  const write = b => { m4.compose(_p.set(b.x, b.y, b.z), b.q, ONE); m4.toArray(b.T.mesh.instanceMatrix.array, b.slot * 16); b.T.dirty = true; };
  let refT = 0; const lastCam = new THREE.Vector3(1e9, 0, 0);
  function refresh() { // (re)fill each type's instance list with what is near the camera
    const c = ctx.camera.position, f = ctx.quality === 'low' ? 0.7 : 1;
    lastCam.copy(c);
    for (const T of types) {
      const R2 = (T.R * f) ** 2; let k = 0;
      for (const b of T.list) { if ((b.x - c.x) ** 2 + (b.z - c.z) ** 2 < R2) { b.slot = k++; write(b); } else b.slot = -1; }
      T.mesh.count = k; T.mesh.visible = k > 0; T.mesh.instanceMatrix.needsUpdate = true; T.dirty = false;
    }
  }

  // ---------------- rigid body physics ----------------
  const _r = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _qi = new THREE.Quaternion(), _dq = new THREE.Quaternion();
  const invI = (b, v) => { _qi.copy(b.q).invert(); v.applyQuaternion(_qi); v.x *= b.T.iI[0]; v.y *= b.T.iI[1]; v.z *= b.T.iI[2]; return v.applyQuaternion(b.q); };
  const impulse = (b, rx, ry, rz, jx, jy, jz) => {
    const im = 1 / b.T.mass; b.v.x += jx * im; b.v.y += jy * im; b.v.z += jz * im;
    b.w.add(invI(b, _a.set(rx, ry, rz).cross(_b.set(jx, jy, jz))));
  };
  const effMass = (b, rx, ry, rz, nx, ny, nz) => { // 1/m + n . ((I^-1 (r x n)) x r)
    invI(b, _a.set(rx, ry, rz).cross(_b.set(nx, ny, nz))).cross(_b.set(rx, ry, rz));
    return 1 / b.T.mass + _a.x * nx + _a.y * ny + _a.z * nz;
  };
  function wake(b) { if (!b.awake) { b.awake = true; b.sleepT = 0; b.ai = awake.length; awake.push(b); } }
  function sleep(b) { b.awake = false; b.v.set(0, 0, 0); b.w.set(0, 0, 0); const last = awake.pop(); if (last !== b) { awake[b.ai] = last; last.ai = b.ai; } b.ai = -1; }
  function step(b, h) {
    const T = b.T, v = b.v, w = b.w;
    v.y -= G * h; v.multiplyScalar(1 - 0.05 * h);
    b.x += v.x * h; b.y += v.y * h; b.z += v.z * h;
    _dq.set(w.x * h * 0.5, w.y * h * 0.5, w.z * h * 0.5, 0).multiply(b.q);
    b.q.set(b.q.x + _dq.x, b.q.y + _dq.y, b.q.z + _dq.z, b.q.w + _dq.w).normalize();
    if (b.y > T.br + b.gy) { b.sleepT = 0; return; }
    let minY = 0, touch = false, hard = 0;
    const cp = T.cp;
    for (let i = 0; i < cp.length; i += 3) {
      _r.set(cp[i], cp[i + 1], cp[i + 2]).applyQuaternion(b.q);
      const py = b.y + _r.y - b.gy; if (py >= 0) continue;
      touch = true; if (py < minY) minY = py;
      const rx = _r.x, ry = _r.y, rz = _r.z, vy = v.y + w.z * rx - w.x * rz;
      if (vy >= 0) continue;
      hard = Math.max(hard, -vy);
      const jn = -(1 + (vy < -1.5 ? T.e : 0)) * vy / effMass(b, rx, ry, rz, 0, 1, 0);
      impulse(b, rx, ry, rz, 0, jn, 0);
      const tvx = v.x + w.y * rz - w.z * ry, tvz = v.z + w.x * ry - w.y * rx, ts = Math.hypot(tvx, tvz);
      if (ts < 1e-4) continue;
      const tx = tvx / ts, tz = tvz / ts, jt = Math.min(ts / effMass(b, rx, ry, rz, tx, 0, tz), T.mu * jn);
      impulse(b, rx, ry, rz, -tx * jt, 0, -tz * jt);
    }
    if (minY < 0) b.y -= minY;
    if (touch) w.multiplyScalar(Math.max(0, 1 - T.wd * h));
    if (hard > 2.5) sound(T.snd, hard * 0.5, b.x, b.z);
    if (touch && v.lengthSq() < 0.04 && w.lengthSq() < 0.08) { if ((b.sleepT += h) > 0.5) sleep(b); } else b.sleepT = 0;
  }

  // ---------------- sounds (WebAudio, procedural) ----------------
  let noiseBuf = null, sndT = 0, sndN = 0;
  function sound(kind, v, x, z) {
    const A = ctx.audio; if (!A.ctx || A.muted || !A.master) return;
    if (t - sndT > 0.12) { sndT = t; sndN = 0; } if (++sndN > 3) return;
    const c = ctx.camera.position, vol = Math.min(1, v / 10) / (1 + Math.hypot(x - c.x, z - c.z) / 12); if (vol < 0.03) return;
    const ac = A.ctx, now = ac.currentTime;
    if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.5 | 0, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const [ft, f0, q, dur, oT, o0, o1] = { // filter type, freq, Q, duration, osc type, osc start / end Hz
      plastic: ['bandpass', 650 + Math.random() * 500, 1.4, 0.13, 'triangle', 190, 70],
      soft: ['lowpass', 320, 0.7, 0.3, 'sine', 80, 40],
      wood: ['bandpass', 1500 + Math.random() * 600, 3, 0.09, 'triangle', 260, 120],
      rubber: ['lowpass', 260, 1, 0.25, 'sine', 120, 45],
    }[kind];
    const n = ac.createBufferSource(), f = ac.createBiquadFilter(), gn = ac.createGain(), o = ac.createOscillator(), go = ac.createGain();
    n.buffer = noiseBuf; f.type = ft; f.frequency.value = f0; f.Q.value = q;
    gn.gain.setValueAtTime(vol * 0.9, now); gn.gain.exponentialRampToValueAtTime(0.001, now + dur);
    o.type = oT; o.frequency.setValueAtTime(o0, now); o.frequency.exponentialRampToValueAtTime(o1, now + dur);
    go.gain.setValueAtTime(vol * 0.7, now); go.gain.exponentialRampToValueAtTime(0.001, now + dur * 1.2);
    n.connect(f); f.connect(gn); gn.connect(A.master); o.connect(go); go.connect(A.master);
    n.start(now, Math.random() * 0.3); n.stop(now + dur); o.start(now); o.stop(now + dur * 1.2);
  }

  // ---------------- car hits ----------------
  let t = 0, combo = 1, lastSmash = -9, pend = 0, pendCombo = 1, lastFlash = -9;
  function hit(b, car, s, co, hl, hw) {
    const T = b.T; if (b.y - b.gy - T.br > 1.25) return;
    const dx = b.x - car.x, dz = b.z - car.z, lz = dx * s + dz * co, lx = dx * co - dz * s;
    const px = hw + T.r - Math.abs(lx), pz = hl + T.r - Math.abs(lz);
    if (px <= 0 || pz <= 0) return;
    let nx, nz, pen;
    if (px < pz) { const sg = lx < 0 ? -1 : 1; nx = co * sg; nz = -s * sg; pen = px; } else { const sg = lz < 0 ? -1 : 1; nx = s * sg; nz = co * sg; pen = pz; }
    const cvx = car.vx + car.r * dz, cvz = car.vz - car.r * dx, rvx = cvx - b.v.x, rvz = cvz - b.v.z, vrel = rvx * nx + rvz * nz;
    b.x += nx * pen; b.z += nz * pen; wake(b);
    if (vrel < 0.5) return; // just leaning on it
    const mc = car.cfg.kg * (car.tune?.mass ?? 1), mb = T.mass, J = (1 + T.e + 0.05) * vrel / (1 / mb + 1 / mc), dv = J / mb;
    const tvx = rvx - nx * vrel, tvz = rvz - nz * vrel; // sideways scrape carries it along a little
    b.v.x += nx * dv + tvx * 0.25; b.v.z += nz * dv + tvz * 0.25; b.v.y += dv * T.lift + Math.min(1.5, vrel * 0.05);
    // the bumper is low: hitting below the centre of mass tips it over, plus some random spin for the light ones
    _r.set(-nx * T.r, Math.max(-T.com, 0.45 - b.y), -nz * T.r);
    b.w.add(invI(b, _a.copy(_r).cross(_b.set(nx * J, 0, nz * J))));
    const sp = Math.min(8, dv * T.lift * 0.6); b.w.x += (Math.random() - 0.5) * sp; b.w.y += (Math.random() - 0.5) * sp; b.w.z += (Math.random() - 0.5) * sp;
    car.vx -= nx * J / mc; car.vz -= nz * J / mc;
    sound(T.snd, vrel, b.x, b.z);
    b.kT = t;
    if (!b.knocked) {
      b.knocked = true; b.mi = moved.length; moved.push(b);
      combo = t - lastSmash < 2.5 ? Math.min(3, combo + 1) : 1; lastSmash = t; // small combo: x1, x1.5, x2
      pend += Math.round(T.pts * (1 + (combo - 1) * 0.5)); pendCombo = combo;
    }
  }
  function home(b) {
    if (b.awake) sleep(b);
    b.x = b.hx; b.y = b.hy; b.z = b.hz; b.gy = b.hgy; b.q.copy(b.hq); b.knocked = false;
    const last = moved.pop(); if (last !== b) { moved[b.mi] = last; last.mi = b.mi; } b.mi = -1;
    if (b.slot >= 0) write(b);
  }

  let respT = 0, perfT = 0, perfN = 0;
  const stats = { get bodies() { return types.reduce((s, T) => s + T.list.length, 0); }, get awake() { return awake.length; }, get moved() { return moved.length; },
    counts: () => Object.fromEntries(types.map(T => [T.id, T.list.length])), get ms() { return perfN ? perfT / perfN : 0; }, resetPerf() { perfT = perfN = 0; } };
  refresh();
  return {
    stats, types, home,
    update(dt) {
      if (ctx.pause) return;
      const t0 = performance.now();
      t += dt;
      const car = ctx.car, cm = ctx.carModel;
      if (car && cm && ctx.mode === 'drive') {
        const s = Math.sin(car.yaw), co = Math.cos(car.yaw), hl = cm.length / 2, hw = cm.width / 2;
        const ix = Math.floor(car.x / CELL), iz = Math.floor(car.z / CELL);
        for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) {
          const cell = grid.get((ix + a + 2000) * 4000 + iz + c + 2000);
          if (cell) for (const b of cell) if (!b.knocked) hit(b, car, s, co, hl, hw);
        }
        for (let i = 0; i < moved.length; i++) { const b = moved[i]; if (Math.abs(b.x - car.x) < 6 && Math.abs(b.z - car.z) < 6) hit(b, car, s, co, hl, hw); }
      }
      if (awake.length) {
        const n = Math.min(5, Math.ceil(dt / 0.01)), h = dt / n;
        for (const b of awake) { b.px = b.x; b.pz = b.z; b.gy = world.heightAt?.(b.x, b.z) || 0; }
        for (let k = 0; k < n; k++) for (let i = awake.length - 1; i >= 0; i--) step(awake[i], h);
        for (const b of awake) {
          // flew into a house: bounce off the wall (back to last frame's spot, horizontal speed reversed and damped)
          if (b.y < 12 && world.inBuilding(b.x, b.z) && !world.inBuilding(b.px, b.pz)) { b.x = b.px; b.z = b.pz; b.v.x *= -0.3; b.v.z *= -0.3; b.w.multiplyScalar(0.5); sound(b.T.snd, 6, b.x, b.z); }
          if (b.slot >= 0) write(b);
        }
      }
      if ((refT -= dt) < 0 || ctx.camera.position.distanceToSquared(lastCam) > 400) { refT = 0.5; refresh(); }
      for (const T of types) if (T.dirty) { T.mesh.instanceMatrix.needsUpdate = true; T.dirty = false; }
      if ((respT -= dt) < 0 && car) {
        respT = 1;
        for (let i = moved.length - 1; i >= 0; i--) { const b = moved[i]; if (t - b.kT > 90 && Math.hypot(b.hx - car.x, b.hz - car.z) > 80 && Math.hypot(b.x - car.x, b.z - car.z) > 80) home(b); }
      }
      if (pend && t - lastFlash > 0.35) { ctx.addPoints(pend, `ROZWALONE! +${pend}` + (pendCombo > 1 ? `  x${1 + (pendCombo - 1) * 0.5}`.replace('.', ',') : ''), '#ffb347'); pend = 0; lastFlash = t; }
      perfT += performance.now() - t0; perfN++;
    },
  };
}
