// Shops, Orlen fuel stations, car parks and bus stops (data: data/feat_shops.json from tools/feat_shops.py).
// Everything is merged into one mesh per material (~10 draw calls for the whole village); signs share one canvas atlas.
// Shop windows, signs and canopy lights glow when the sun goes down (whoever moves ctx.sun: the atmosphere module).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PRICES = [['Pb95', '5,89'], ['ON', '6,05'], ['LPG', '2,79']]; // zł/l
const STYLE = { // fascia text colours (text only, no logos): bg, fg, accent stripe, big = supermarket-size sign
  biedronka: ['#d9001b', '#ffffff', '#ffd400', 1], zabka: ['#0b8a3a', '#ffffff', '#b8d334', 0], lewiatan: ['#006b35', '#ffd200', '#e30613', 1],
  zet: ['#1d3f8f', '#ffffff', '#e30613', 1], koydo: ['#00539f', '#ffffff', '#f7c600', 1], jedrus: ['#6b3e1f', '#f6deb0', '#d9a75a', 0],
  apteka: ['#ffffff', '#0a8f3c', '#0a8f3c', 0], bar: ['#f6b300', '#7a1d00', '#c0392b', 0], myjnia: ['#0067b1', '#ffffff', '#7fc8f8', 0],
  orlen: ['#d2001e', '#ffffff', '#ffffff', 1], bakery: ['#8a5a2b', '#ffffff', '#e2b56b', 0], fryzjer: ['#262626', '#f3c6d8', '#f3c6d8', 0],
  optyk: ['#ffffff', '#1d4f91', '#1d4f91', 0], pepco: ['#ffffff', '#1b3a8c', '#1b3a8c', 1], rossmann: ['#c8102e', '#ffffff', '#ffffff', 1],
  lidl: ['#0050aa', '#ffe000', '#e60a14', 1], generic: ['#ece6d8', '#333333', '#8a8a8a', 0],
};
const UPPER = { orlen: 1, myjnia: 1 };

export async function init(ctx) {
  const { scene, world } = ctx, T0 = performance.now();
  const D = await fetch('data/feat_shops.json', { cache: 'no-store' }).then(r => r.json());
  const T1 = performance.now();

  // ---------- atlas (1024 x 1024, shelf-packed) ----------
  const AW = 1024, cv = document.createElement('canvas'); cv.width = cv.height = AW;
  const g = cv.getContext('2d');
  let sx = 0, sy = 0, rowH = 0;
  const slot = (w, h, draw) => {
    w = Math.min(AW, Math.ceil(w)); if (sx + w > AW) { sx = 0; sy += rowH + 2; rowH = 0; }
    if (sy + h > AW) return white; // shortcut: an overflowing label shows blank; grow the atlas if names get added
    g.save(); g.translate(sx, sy); g.beginPath(); g.rect(0, 0, w, h); g.clip(); draw(g, w, h); g.restore();
    const s = { u0: (sx + 0.5) / AW, u1: (sx + w - 0.5) / AW, v0: 1 - (sy + h - 0.5) / AW, v1: 1 - (sy + 0.5) / AW, a: w / h };
    sx += w + 2; rowH = Math.max(rowH, h); return s;
  };
  const font = (px, it) => `${it ? 'italic ' : ''}bold ${px}px Arial, Helvetica, sans-serif`;
  const textSlot = (text, [bg, fg, ac], { h = 96, cross = false, it = false } = {}) => {
    g.font = font(h * 0.62, it); const tw = g.measureText(text).width, cw = cross ? h : 0;
    return slot(tw + h * 0.8 + cw, h, (c, w) => {
      c.fillStyle = bg; c.fillRect(0, 0, w, h);
      c.fillStyle = ac; c.fillRect(0, h - h * 0.1, w, h * 0.1);
      if (cross) { c.fillStyle = '#0a8f3c'; const u = h * 0.18, m = h * 0.5 - 4; c.fillRect(h * 0.4 + m * 0 - u / 2 + h * 0.1, h * 0.15, u, h * 0.62); c.fillRect(h * 0.19, h * 0.46 - u / 2, h * 0.62, u); }
      c.font = font(h * 0.62, it); c.fillStyle = fg; c.textBaseline = 'middle'; c.textAlign = 'center';
      c.fillText(text, cw + (w - cw) / 2, h * 0.47);
    });
  };
  const white = slot(8, 8, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); });
  const orlenSlot = textSlot('ORLEN', STYLE.orlen, { h: 128 });
  const priceSlot = slot(192, 250, (c, w, h) => {
    c.fillStyle = '#16181b'; c.fillRect(0, 0, w, h);
    c.font = font(20); c.fillStyle = '#c9ccd1'; c.textBaseline = 'middle'; c.textAlign = 'right'; c.fillText('zł/l', w - 14, 20);
    PRICES.forEach(([n, p], i) => {
      const y = 40 + i * 70; c.fillStyle = '#2a2d31'; c.fillRect(8, y, w - 16, 60);
      c.font = font(26); c.fillStyle = '#ffffff'; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillText(n, 16, y + 30);
      c.font = font(36); c.fillStyle = '#ffb21a'; c.textAlign = 'right'; c.fillText(p, w - 14, y + 30);
    });
  });
  const pumpSlot = slot(160, 128, (c, w, h) => {
    c.fillStyle = '#e8e8e8'; c.fillRect(0, 0, w, h); c.fillStyle = '#121416'; c.fillRect(14, 12, w - 28, 54);
    c.font = font(30); c.fillStyle = '#7dff8a'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('0,00 zł', w / 2, 40);
    c.font = font(22); c.fillStyle = '#d2001e'; c.fillText('Pb95 · ON', w / 2, 96);
  });
  const d15 = slot(96, 96, (c, w, h) => { // D-15 "przystanek autobusowy": blue square, white field, bus
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); c.fillStyle = '#1f5fbf'; c.fillRect(3, 3, w - 6, h - 6);
    c.fillStyle = '#ffffff'; c.fillRect(16, 16, w - 32, h - 32); c.fillStyle = '#111';
    c.fillRect(26, 32, 44, 26); c.fillStyle = '#fff'; c.fillRect(30, 36, 10, 9); c.fillRect(43, 36, 10, 9); c.fillRect(56, 36, 10, 9);
    c.fillStyle = '#111'; c.beginPath(); c.arc(34, 61, 5, 0, 7); c.arc(62, 61, 5, 0, 7); c.fill();
  });
  const ttSlot = slot(120, 160, (c, w, h) => { // timetable
    c.fillStyle = '#fbfbf5'; c.fillRect(0, 0, w, h); c.fillStyle = '#f2c500'; c.fillRect(0, 0, w, 26);
    c.font = font(14); c.fillStyle = '#111'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ROZKŁAD JAZDY', w / 2, 13);
    c.font = font(11); c.textAlign = 'left';
    for (let i = 0; i < 9; i++) { c.fillStyle = '#222'; c.fillText(`${5 + i * 2}`.padStart(2, '0'), 8, 40 + i * 13); c.fillStyle = '#555'; c.fillText(['05 35', '15 45', '20', '10 50', '30', '05 40', '15', '25 55', '10'][i], 34, 40 + i * 13); }
  });
  const lockerSlot = textSlot('PACZKOMAT', ['#ffcd00', '#1d1d1b', '#1d1d1b'], { h: 64 });
  const stopNames = new Map();
  const stopSlot = n => { if (!stopNames.has(n)) stopNames.set(n, textSlot(n, ['#163a7a', '#ffffff', '#f2c500'], { h: 44 })); return stopNames.get(n); };
  const shopSlots = D.shops.map(s => textSlot(UPPER[s.s] ? s.n.toUpperCase() : s.n, STYLE[s.s] || STYLE.generic, { h: 72, cross: s.s === 'apteka', it: s.s === 'biedronka' || s.s === 'zabka' }));
  const crossSlot = slot(64, 64, (c, w, h) => { c.fillStyle = '#0a8f3c'; c.fillRect(0, 0, w, h); c.fillStyle = '#7dff9c'; c.fillRect(24, 8, 16, 48); c.fillRect(8, 24, 48, 16); });
  const atlas = new THREE.CanvasTexture(cv); atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 4;

  // ---------- geometry collector ----------
  const P = { solid: [], metal: [], glass: [], win: [], sign: [], paint: [], lot: [], pav: [], ceil: [], conc: [], glow: [] };
  const COLORED = { solid: 1, metal: 1 };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  // local frame: +z = facing direction (yaw: forward = (sin yaw, cos yaw)), +x = (cos yaw, -sin yaw)
  const put = (grp, geo, x, y, z, yaw = 0, color = '#ffffff', tilt = 0) => {
    let gg = geo.index ? geo.toNonIndexed() : geo;
    if (tilt) gg.rotateX(tilt);
    m4.compose(v3.set(x, y, z), q.setFromAxisAngle(UP, yaw), one); gg.applyMatrix4(m4);
    if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2));
    if (COLORED[grp]) {
      col.set(color); const n = gg.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
      gg.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    P[grp].push(gg); return gg;
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const face = (s, w, h) => { // plane facing +z showing atlas slot s
    const pg = new THREE.PlaneGeometry(w, h), uv = pg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? s.u1 : s.u0, uv.getY(i) ? s.v1 : s.v0);
    return pg;
  };
  const winGeo = (w, h, y0) => { // shop glass: interior texture at 3 m per tile horizontally, 2.4 m tall
    const pg = new THREE.PlaneGeometry(w, h), uv = pg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 3 + (w * 7.3 % 1) /* shelves differ per window */, (y0 + uv.getY(i) * h) / 2.4);
    return pg;
  };
  const twoFaces = (s, w, h, d, x, y, z, yaw) => { put('sign', face(s, w, h), x + Math.sin(yaw) * d, y, z + Math.cos(yaw) * d, yaw); put('sign', face(s, w, h), x - Math.sin(yaw) * d, y, z - Math.cos(yaw) * d, yaw + Math.PI); };
  const flatPoly = (grp, p, y, down = false, uvScale = 0.25) => { // horizontal polygon (x, z ring)
    const pts = []; for (let i = 0; i < p.length; i += 2) pts.push(new THREE.Vector2(p[i], p[i + 1]));
    const tris = THREE.ShapeUtils.triangulateShape(pts, []), pos = [], uv = [], nor = [];
    for (const t of tris) {
      let [a, b, c] = t; const cr = (pts[b].x - pts[a].x) * (pts[c].y - pts[a].y) - (pts[b].y - pts[a].y) * (pts[c].x - pts[a].x);
      if ((cr > 0) !== down) [b, c] = [c, b]; // up-facing triangles wind clockwise in x-z seen from above
      for (const k of [a, b, c]) { pos.push(pts[k].x, y, pts[k].y); uv.push(pts[k].x * uvScale, pts[k].y * uvScale); nor.push(0, down ? -1 : 1, 0); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    P[grp].push(geo);
  };
  const stripe = (grp, x1, z1, x2, z2, w, y) => { // flat painted line
    const dx = x2 - x1, dz = z2 - z1, l = Math.hypot(dx, dz); if (l < 0.05) return;
    put(grp, new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), (x1 + x2) / 2, y, (z1 + z2) / 2, Math.atan2(dx, dz));
  };

  // ---------- polygon helpers ----------
  const inPoly = (x, z, p) => { let c = false; for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) { const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  const centroid = p => { let x = 0, z = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { x += p[i] / n; z += p[i + 1] / n; } return [x, z]; };
  const edges = p => { const out = [], n = p.length / 2; for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[j * 2], z2 = p[j * 2 + 1], l = Math.hypot(x2 - x1, z2 - z1); if (l < 0.3) continue;
    let nx = (z2 - z1) / l, nz = -(x2 - x1) / l; const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
    if (inPoly(mx + nx * 0.3, mz + nz * 0.3, p)) { nx = -nx; nz = -nz; }
    out.push({ x1, z1, x2, z2, l, nx, nz, mx, mz, tx: (x2 - x1) / l, tz: (z2 - z1) / l });
  } return out; };
  const roadD = (x, z) => { const r = world.roadAt(x, z); return r ? r.d : 99; };
  const free = (x, z) => world.inside(x, z) && !world.inBuilding(x, z) && roadD(x, z) > 0.3;
  const obstacle = (x, z, r) => world.addCircle(x, z, r);
  const panelSeg = (x1, z1, x2, z2) => world.addSeg(x1, z1, x2, z2);

  // ---------- shop fronts ----------
  const parkOf = {}; for (const pk of D.parks) if (pk.shop) parkOf[pk.shop] = pk;
  const entrances = {}, signs = [];
  D.shops.forEach((s, si) => {
    const [cx, cz] = centroid(s.p); if (!world.inside(cx, cz)) return;
    const st = STYLE[s.s] || STYLE.generic, E = edges(s.p), pk = parkOf[s.n];
    const tgt = s.at || (pk && centroid(pk.p));
    let best = null, bs = 1e9;
    for (const e of E) {
      if (e.l < (st[3] ? 4 : 2.5)) continue;
      const rd = roadD(e.mx + e.nx * 4, e.mz + e.nz * 4);
      let sc = rd;
      if (tgt) {
        const t = Math.max(0, Math.min(e.l, (tgt[0] - e.x1) * e.tx + (tgt[1] - e.z1) * e.tz));
        sc = Math.hypot(tgt[0] - e.x1 - e.tx * t, tgt[1] - e.z1 - e.tz * t) + (s.at ? 0.3 : 0.05) * rd;
        if (!s.at && (tgt[0] - e.mx) * e.nx + (tgt[1] - e.mz) * e.nz < 0) sc += 50;
      }
      if (sc < bs) { bs = sc; best = e; }
    }
    if (!best) return;
    const e = best, yaw = Math.atan2(e.nx, e.nz), sl = shopSlots[si];
    let along = e.l / 2; // sign centre measured from (x1, z1)
    if (s.at) along = Math.max(1.5, Math.min(e.l - 1.5, (s.at[0] - e.x1) * e.tx + (s.at[1] - e.z1) * e.tz));
    let Hs = s.s === 'myjnia' ? 0.46 : st[3] ? 1.15 : 0.8, Ws = Hs * sl.a;
    const room = Math.min(e.l * 0.9, 2 * Math.min(along, e.l - along) - 0.2);
    if (Ws > room) { Ws = room; Hs = Math.max(0.42, Ws / sl.a); Ws = Hs * sl.a; }
    const yc = s.s === 'myjnia' ? s.h - 0.3 : Math.max(2.45 + Hs / 2, Math.min(3.0 + Hs / 2, s.h - 0.15 - Hs / 2));
    const at = (a, out) => [e.x1 + e.tx * a + e.nx * out, e.z1 + e.tz * a + e.nz * out];
    let [x, z] = at(along, 0.1);
    put('solid', box(Ws + 0.16, Hs + 0.16, 0.2), x, yc, z, yaw, st[0]);
    [x, z] = at(along, 0.205); put('sign', face(sl, Ws, Hs), x, yc, z, yaw);
    if (s.s === 'apteka') { // green cross lightbox sticking out of the wall
      const a = Math.min(e.l - 0.5, along + Ws / 2 + 0.7); [x, z] = at(a, 0.55);
      put('solid', box(0.08, 0.1, 0.5), ...at(a, 0.25).flatMap((v, i) => i ? [yc, v] : [v]), yaw);
      put('solid', box(0.08, 0.7, 0.7), x, yc, z, yaw + Math.PI / 2, '#0a8f3c');
      twoFaces(crossSlot, 0.66, 0.66, 0.045, x, yc, z, yaw + Math.PI / 2);
    }
    entrances[s.n] = at(along, 2); signs.push([s.n, +x.toFixed(1), +z.toFixed(1), +yaw.toFixed(2), +Ws.toFixed(1), +Hs.toFixed(2), +yc.toFixed(2)]);
    if (s.s === 'myjnia') return;
    // glass door + shop windows under the sign, aluminium frames
    const half = Math.min(along, e.l - along) - 0.4, gw = Math.min(half, st[3] ? Ws / 2 + 2 : Math.max(1.6, Ws / 2));
    const dw = st[3] ? 2.0 : 1.1, F = '#3c4146';
    [x, z] = at(along, 0.05); put('win', winGeo(dw, 2.25, 0), x, 1.125, z, yaw);
    for (const sgn of [-1, 1]) {
      const a0 = along + sgn * (dw / 2 + 0.12), a1 = along + sgn * gw, w = Math.abs(a1 - a0);
      [x, z] = at(along + sgn * dw / 2, 0.08); put('metal', box(0.09, 2.35, 0.08), x, 1.175, z, yaw, F);
      if (w < 0.5) continue;
      [x, z] = at((a0 + a1) / 2, 0.05); put('win', winGeo(w, 1.75, 0.575), x, 1.45, z, yaw);
      [x, z] = at(a1, 0.08); put('metal', box(0.09, 2.0, 0.08), x, 1.45, z, yaw, F);
      for (let k = 1; k * 1.6 < w - 0.3; k++) { [x, z] = at(a0 + sgn * k * 1.6, 0.08); put('metal', box(0.06, 1.75, 0.06), x, 1.45, z, yaw, F); }
      [x, z] = at((a0 + a1) / 2, 0.08); put('metal', box(w, 0.08, 0.08), x, 0.58, z, yaw, F); put('metal', box(w, 0.08, 0.08), x, 2.32, z, yaw, F);
    }
    [x, z] = at(along, 0.08); put('metal', box(dw + 0.2, 0.12, 0.1), x, 2.3, z, yaw, F);
    // brand-coloured band over the whole glass front (under the sign), with the accent stripe below it
    [x, z] = at(along, 0.1); put('solid', box(2 * gw + 0.3, 0.34, 0.14), x, 2.55, z, yaw, st[0]);
    if (st[2] !== st[0]) put('solid', box(2 * gw + 0.32, 0.06, 0.16), x, 2.38, z, yaw, st[2]);
    { // paved apron in front of the shop (roads at 0.04 draw over it where they meet)
      const a0 = Math.max(0, along - gw - 0.6), a1 = Math.min(e.l, along + gw + 0.6), ap = [...at(a0, 0), ...at(a1, 0), ...at(a1, 2.6), ...at(a0, 2.6)];
      let ok = true; for (let i = 4; i < 8; i += 2) if (world.inBuilding(ap[i], ap[i + 1]) || roadD(ap[i], ap[i + 1]) < -0.5) ok = false;
      if (ok) flatPoly('pav', ap, 0.028);
    }
    flatPoly('glow', [...at(along - gw, 0.1), ...at(along + gw, 0.1), ...at(along + gw * 0.8, 2.4), ...at(along - gw * 0.8, 2.4)], 0.046); // window light spilling onto the pavement at night
  });

  // ---------- car parks: surface, painted bays, trolley shelters ----------
  const shelters = [];
  const trolleyShelter = (x, z, yaw, handle) => { // open steel shelter, trolleys nested inside
    const L = 3.6, Dp = 1.6, H = 2.1;
    for (const a of [-L / 2, L / 2]) for (const b of [-Dp / 2, Dp / 2]) put('metal', new THREE.CylinderGeometry(0.04, 0.04, H, 8), x + Math.cos(yaw) * a + Math.sin(yaw) * b, H / 2, z - Math.sin(yaw) * a + Math.cos(yaw) * b, 0, '#8d9399');
    put('solid', box(L + 0.3, 0.06, Dp + 0.3), x, H + 0.03, z, yaw, '#5b6066', -0.06);
    put('glass', new THREE.PlaneGeometry(L, 1.0), x - Math.sin(yaw) * Dp / 2, 1.1, z - Math.cos(yaw) * Dp / 2, yaw);
    for (const a of [-L / 2, L / 2]) put('glass', new THREE.PlaneGeometry(Dp, 1.0), x + Math.cos(yaw) * a, 1.1, z - Math.sin(yaw) * a, yaw + Math.PI / 2);
    for (let i = 0; i < 6; i++) { // trolleys: wire basket (metal box), handle, frame
      const a = -L / 2 + 0.6 + i * 0.36, tx = x + Math.cos(yaw) * a, tz = z - Math.sin(yaw) * a, ty = yaw + Math.PI / 2;
      put('metal', box(0.52, 0.42, 0.85), tx, 0.72, tz, ty, '#b9bec4');
      put('solid', box(0.5, 0.05, 0.05), tx - Math.sin(ty) * 0.48, 1.0, tz - Math.cos(ty) * 0.48, ty, handle);
      put('metal', box(0.4, 0.04, 0.7), tx, 0.2, tz, ty, '#9aa0a6');
    }
    panelSeg(x - Math.sin(yaw) * Dp / 2 + Math.cos(yaw) * L / 2, z - Math.cos(yaw) * Dp / 2 - Math.sin(yaw) * L / 2, x - Math.sin(yaw) * Dp / 2 - Math.cos(yaw) * L / 2, z - Math.cos(yaw) * Dp / 2 + Math.sin(yaw) * L / 2);
    for (const a of [-L / 2, 0, L / 2]) obstacle(x + Math.cos(yaw) * a, z - Math.sin(yaw) * a, 0.85);
    shelters.push([x, z]);
  };
  const HANDLE = { Biedronka: '#d9001b', Lewiatan: '#006b35', 'Zet Delikatesy': '#1d3f8f', Zet: '#1d3f8f', Lidl: '#0050aa' };
  let bays = 0;
  for (const pk of D.parks) {
    const p = pk.p, [cx, cz] = centroid(p); if (!world.inside(cx, cz)) continue;
    flatPoly(pk.surf === 'pavers' ? 'pav' : 'lot', p, 0.022);
    // axis = longest edge
    const E = edges(p); let ax = E[0]; for (const e of E) if (e.l > ax.l) ax = e;
    const ux = ax.tx, uz = ax.tz, vx = -uz, vz = ux;
    let u1 = 1e9, u2 = -1e9, v1 = 1e9, v2 = -1e9;
    for (let i = 0; i < p.length; i += 2) { const u = p[i] * ux + p[i + 1] * uz, v = p[i] * vx + p[i + 1] * vz; u1 = Math.min(u1, u); u2 = Math.max(u2, u); v1 = Math.min(v1, v); v2 = Math.max(v2, v); }
    const W = (u, v) => [u * ux + v * vx, u * uz + v * vz];
    const okPt = (x, z) => inPoly(x, z, p) && !world.inBuilding(x, z) && roadD(x, z) > 0.1 && !shelters.some(s => Math.hypot(s[0] - x, s[1] - z) < 3.2);
    if (pk.shop && HANDLE[pk.shop]) { // trolley shelter near the shop entrance, fully inside the car park
      const en = entrances[pk.shop]; let bestS = null, bd = 1e9;
      if (en) for (let u = u1 + 2.5; u < u2 - 2.5; u += 1) for (let v = v1 + 1.5; v < v2 - 1.5; v += 1) {
        const [x, z] = W(u, v), d = Math.hypot(x - en[0], z - en[1]); if (d < 4 || d > bd) continue;
        let ok = true; for (const [a, b] of [[-2.2, -1.1], [2.2, -1.1], [2.2, 1.1], [-2.2, 1.1], [0, 0]]) { const [px, pz] = W(u + a, v + b); if (!inPoly(px, pz, p) || world.inBuilding(px, pz) || roadD(px, pz) < 0.5) { ok = false; break; } }
        if (ok) { bd = d; bestS = [x, z]; }
      }
      if (bestS) trolleyShelter(bestS[0], bestS[1], Math.atan2(vx, vz), HANDLE[pk.shop]);
    }
    if (v2 - v1 < 5.5 || u2 - u1 < 5) continue;
    // rows of 2.5 x 5 m bays: row | aisle | row row | aisle | row ...
    const rows = []; let v = v1 + 0.4, k = 0;
    while (v + 5 <= v2 - 0.2) { rows.push([v, v + 5, k % 2 ? 1 : -1]); v += 5; v += k % 2 ? 0 : 6; k++; }
    for (const [a, b, back] of rows) {
      const kept = [];
      for (let u = u1 + 0.6, i = 0; u <= u2 - 0.6; u += 2.5, i++) {
        const [xa, za] = W(u, a), [xb, zb] = W(u, b);
        if (okPt(xa, za) && okPt(xb, zb) && okPt((xa + xb) / 2, (za + zb) / 2)) { stripe('paint', xa, za, xb, zb, 0.12, 0.03); kept[i] = u; } // separator
      }
      const bv = back > 0 ? b : a;
      for (let i = 0; i + 1 < kept.length; i++) if (kept[i] != null && kept[i + 1] != null) { const [x1, z1] = W(kept[i], bv), [x2, z2] = W(kept[i + 1], bv); stripe('paint', x1, z1, x2, z2, 0.12, 0.031); bays++; }
    }
  }

  // ---------- Orlen: canopies over the pumps, islands, price pylon ----------
  // The map keeps each OSM building=roof canopy as a solid block: squash its walls up to the roof and drop their collision.
  // only shadow-casting world meshes = buildings (ground decals share the footprint vertices)
  const meshes = []; scene.traverse(o => { if (o.isMesh && !o.isInstancedMesh && o.castShadow && o.geometry?.attributes?.position && o.parent === scene) meshes.push(o); });
  // Lifting is queued and done in one pass over the world meshes (liftWalls), keyed by footprint vertex on a 0.1 m grid.
  const lift = new Map(), vkey = (x, z) => (Math.round(x * 10) + 50000) * 100000 + Math.round(z * 10) + 50000;
  let lx1 = 1e9, lx2 = -1e9, lz1 = 1e9, lz2 = -1e9;
  const canopyFix = (cp, h) => {
    let x1 = 1e9, x2 = -1e9, z1 = 1e9, z2 = -1e9; for (let i = 0; i < cp.length; i += 2) { x1 = Math.min(x1, cp[i]); x2 = Math.max(x2, cp[i]); z1 = Math.min(z1, cp[i + 1]); z2 = Math.max(z2, cp[i + 1]); }
    for (let i = 0; i < cp.length; i += 2) { const k = vkey(cp[i], cp[i + 1]); lift.set(k, Math.max(lift.get(k) || 0, h - 0.3)); }
    lx1 = Math.min(lx1, x1); lx2 = Math.max(lx2, x2); lz1 = Math.min(lz1, z1); lz2 = Math.max(lz2, z2);
    const isV = (x, z) => { for (let i = 0; i < cp.length; i += 2) if (Math.abs(cp[i] - x) < 0.08 && Math.abs(cp[i + 1] - z) < 0.08) return true; return false; };
    const { segs } = world.obstacles((x1 + x2) / 2, (z1 + z2) / 2, Math.max(x2 - x1, z2 - z1));
    let segsOff = 0;
    for (const s of segs) if (isV(s[0], s[1]) && isV(s[2], s[3])) { s[0] = s[2] = 1e7; s[1] = 1e7; s[3] = 1e7 + 1; segsOff++; }
    return segsOff;
  };
  const liftWalls = () => {
    let moved = 0;
    for (const m of meshes) {
      const pa = m.geometry.attributes.position, bb = m.geometry.boundingBox || (m.geometry.computeBoundingBox(), m.geometry.boundingBox);
      if (!lift.size || bb.max.x < lx1 - 1 || bb.min.x > lx2 + 1 || bb.max.z < lz1 - 1 || bb.min.z > lz2 + 1) continue;
      let hit = false;
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i); if (x < lx1 - 0.2 || x > lx2 + 0.2) continue;
        const z = pa.getZ(i); if (z < lz1 - 0.2 || z > lz2 + 0.2) continue;
        const t = lift.get(vkey(x, z)); if (t !== undefined && pa.getY(i) < t) { pa.setY(i, t); hit = true; moved++; }
      }
      if (hit) { pa.needsUpdate = true; m.geometry.computeBoundingSphere(); }
    }
    return moved;
  };
  const fixStats = []; let fixMs = 0;
  // self-service car wash: the map has it as a closed box, open it into bays you can drive through
  for (const s of D.shops) {
    if (s.s !== 'myjnia' || !world.inside(...centroid(s.p))) continue;
    const p = s.p, h = s.h, top = h - 0.6, E = edges(s.p); let ax = E[0]; for (const e of E) if (e.l > ax.l) ax = e;
    fixStats.push(canopyFix(p, top + 0.3));
    let u1 = 1e9, u2 = -1e9, v1 = 1e9, v2 = -1e9;
    for (let i = 0; i < p.length; i += 2) { const u = p[i] * ax.tx + p[i + 1] * ax.tz, v = p[i] * ax.nx + p[i + 1] * ax.nz; u1 = Math.min(u1, u); u2 = Math.max(u2, u); v1 = Math.min(v1, v); v2 = Math.max(v2, v); }
    const W = (u, v) => [u * ax.tx + v * ax.nx, u * ax.tz + v * ax.nz], yawD = Math.atan2(ax.nx, ax.nz), dep = v2 - v1, vm = (v1 + v2) / 2;
    for (const e of E) { const yaw = Math.atan2(e.nx, e.nz); // blue fascia + white stripe all round
      put('solid', box(e.l + 0.1, 0.6, 0.1), e.mx + e.nx * 0.05, h - 0.3, e.mz + e.nz * 0.05, yaw, '#0067b1');
      put('solid', box(e.l + 0.12, 0.07, 0.12), e.mx + e.nx * 0.05, top + 0.02, e.mz + e.nz * 0.05, yaw, '#ffffff'); }
    flatPoly('conc', p, 0.023); flatPoly('ceil', p, top + 0.05, true); flatPoly('glow', p, 0.045);
    const n = Math.max(1, Math.round((u2 - u1) / 4.4));
    for (let i = 0; i <= n; i++) { // dividing walls (the end ones close the short sides), each with a lance unit
      const u = u1 + 0.1 + (u2 - u1 - 0.2) * i / n, [x, z] = W(u, vm);
      put('solid', box(dep - 0.2, top, 0.2), x, top / 2, z, yawD + Math.PI / 2, i % n ? '#e9eef2' : '#cfd8df');
      const [ax1, az1] = W(u, v1 + 0.15), [ax2, az2] = W(u, v2 - 0.15); world.addSeg(ax1, az1, ax2, az2);
      for (const side of i === 0 ? [1] : i === n ? [-1] : [-1, 1]) {
        const [bx, bz] = W(u + side * 0.2, vm);
        put('solid', box(0.62, 0.95, 0.22), bx, 1.25, bz, yawD + Math.PI / 2, '#0067b1');
        put('sign', face(white, 0.3, 0.16), bx + ax.tx * side * 0.115, 1.45, bz + ax.tz * side * 0.115, Math.atan2(ax.tx * side, ax.tz * side));
        put('metal', new THREE.CylinderGeometry(0.02, 0.02, 0.9, 6), bx + ax.tx * side * 0.15, 0.5, bz + ax.tz * side * 0.15, 0, '#2a2a2a');
      }
      if (i < n) { const [gx, gz] = W(u + (u2 - u1) / n / 2, vm); put('solid', box(dep * 0.6, 0.03, 0.35), gx, 0.035, gz, yawD + Math.PI / 2, '#3a3d40'); } // drain grate
    }
  }
  const pillar = (x, z, top) => { put('solid', box(0.42, 1.0, 0.42), x, 0.5, z, 0, '#d2001e'); put('solid', box(0.4, top - 1, 0.4), x, 1 + (top - 1) / 2, z, 0, '#eeeeee'); obstacle(x, z, 0.32); };
  // map.json keeps every canopy as a building, so world.inBuilding is true under it: ignore canopy footprints here
  const allCanopies = D.fuel.flatMap(f => f.canopies.map(c => c.p));
  const solidAt = (x, z) => world.inBuilding(x, z) && !allCanopies.some(p => inPoly(x, z, p));
  const islandStats = [];
  for (const f of D.fuel) {
    if (!world.inside(f.c[0], f.c[1])) continue;
    { // concrete forecourt: convex hull of the shop + nearby canopies, grown by 3.5 m (roads at y 0.04 draw over it)
      const pts = []; const shop = D.shops.find(s => s.s === 'orlen' && Math.hypot(centroid(s.p)[0] - f.c[0], centroid(s.p)[1] - f.c[1]) < 5);
      for (const p of [shop?.p || [], ...f.canopies.filter(c => Math.hypot(centroid(c.p)[0] - f.c[0], centroid(c.p)[1] - f.c[1]) < 30).map(c => c.p)]) for (let i = 0; i < p.length; i += 2) pts.push([p[i], p[i + 1]]);
      const hull = convexHull(pts), [hx, hz] = centroid(hull.flat());
      flatPoly('conc', hull.flatMap(([x, z]) => { const d = Math.hypot(x - hx, z - hz) || 1; return [x + (x - hx) / d * 3.5, z + (z - hz) / d * 3.5]; }), 0.021);
    }
    for (const c of f.canopies) {
      const p = c.p, h = c.h, E = edges(p), under = h - 0.95, [ccx, ccz] = centroid(p);
      fixStats.push(canopyFix(p, h));
      // fascia: red band, white stripe, ORLEN lettering on the long sides; lit ceiling underneath
      for (const e of E) {
        const yaw = Math.atan2(e.nx, e.nz), x = e.mx + e.nx * 0.04, z = e.mz + e.nz * 0.04;
        put('solid', box(e.l + 0.08, 1.0, 0.08), x, h - 0.45, z, yaw, c.glass ? '#e9e9e9' : '#d2001e');
        put('solid', box(e.l + 0.1, 0.12, 0.1), x, h - 0.78, z, yaw, '#ffffff');
        if (!c.glass && e.l > 9) put('sign', face(orlenSlot, 0.62 * orlenSlot.a, 0.62), x + e.nx * 0.05, h - 0.4, z + e.nz * 0.05, yaw);
      }
      flatPoly('ceil', p, under, true); flatPoly('glow', p, 0.045); // pool of light on the forecourt at night
      // islands across the driving lanes: concrete kerb, pillar, two pumps
      const lane = c.lane || f.canopies.find(o => o.lane)?.lane; // a canopy without its own driveway shares the station's lane direction
      let lx, lz; if (lane) [lx, lz] = lane; else { let ln = E[0]; for (const e of E) if (e.l > ln.l) ln = e; lx = ln.nx; lz = ln.nz; }
      const axx = -lz, axz = lx; let a1 = 1e9, a2 = -1e9, l1 = 1e9, l2 = -1e9;
      for (let i = 0; i < p.length; i += 2) { const a = p[i] * axx + p[i + 1] * axz, l = p[i] * lx + p[i + 1] * lz; a1 = Math.min(a1, a); a2 = Math.max(a2, a); l1 = Math.min(l1, l); l2 = Math.max(l2, l); }
      const n = c.glass || (a2 - a1) * (l2 - l1) < 40 ? 0 : Math.max(1, Math.floor((a2 - a1 - 1) / 6.5)), yawL = Math.atan2(lx, lz);
      let islands = 0;
      const rows = l2 - l1 > 14 ? [l1 + (l2 - l1) * 0.27, l1 + (l2 - l1) * 0.73] : [(l1 + l2) / 2]; // deep canopies: two rows of islands
      for (const lm of rows) for (let k = 0; k < n; k++) {
        const a = (a1 + a2) / 2 + (k - (n - 1) / 2) * 6.5, x = a * axx + lm * lx, z = a * axz + lm * lz;
        if (!inPoly(x, z, p) || !inPoly(x + lx * 2.2, z + lz * 2.2, p) || !inPoly(x - lx * 2.2, z - lz * 2.2, p) || solidAt(x + lx * 2.5, z + lz * 2.5) || solidAt(x - lx * 2.5, z - lz * 2.5)) continue;
        islands++;
        put('solid', box(1.2, 0.18, 5.2), x, 0.09, z, yawL, '#b4b2ab');
        put('solid', box(1.26, 0.06, 5.26), x, 0.2, z, yawL, '#f2c500');
        pillar(x, z, under);
        for (const s of [-1.6, 1.6]) {
          const px = x + lx * s, pz = z + lz * s;
          put('solid', box(0.5, 1.7, 0.95), px, 1.03, pz, yawL, '#f4f4f4');
          put('solid', box(0.55, 0.32, 1.0), px, 2.0, pz, yawL, '#d2001e');
          twoFaces(pumpSlot, 0.62, 0.5, 0.26, px, 1.45, pz, yawL + Math.PI / 2);
          for (const t of [-1, 1]) put('solid', box(0.12, 0.35, 0.16), px + axx * t * 0.3, 0.95, pz + axz * t * 0.3, yawL, '#1e1e1e'); // nozzles
          obstacle(px, pz, 0.6);
        }
      }
      if (!islands && !c.glass) { // pillars at the corners
        for (let i = 0; i < p.length; i += 2) { const dx = ccx - p[i], dz = ccz - p[i + 1], l = Math.hypot(dx, dz) || 1; const x = p[i] + dx / l * 0.5, z = p[i + 1] + dz / l * 0.5; if (inPoly(x, z, p) && !solidAt(x, z)) pillar(x, z, under); }
      }
      islandStats.push(islands);
    }
    // price pylon at the road edge, perpendicular to the road
    const nr = roadsNear(f.c[0], f.c[1]);
    if (nr && nr.d < 80) {
      const tx = nr.tx, tz = nr.tz; let nx = -tz, nz = tx;
      if ((f.c[0] - nr.x) * nx + (f.c[1] - nr.z) * nz < 0) { nx = -nx; nz = -nz; }
      const w = nr.w;
      const inCanopy = (x, z) => f.canopies.some(c => inPoly(x, z, c.p));
      for (const s of [0, 12, -12, 20, -20, 28, -28]) {
        const x = nr.x + tx * s + nx * (w / 2 + 2.6), z = nr.z + tz * s + nz * (w / 2 + 2.6);
        if (!free(x, z) || inCanopy(x, z) || roadD(x, z) < 1.2) continue;
        const yaw = Math.atan2(tx, tz);
        put('solid', box(1.8, 0.5, 0.6), x, 0.25, z, yaw, '#9a9a96');
        put('solid', box(1.5, 6.4, 0.4), x, 3.7, z, yaw, '#f4f4f4');
        put('solid', box(1.54, 1.3, 0.42), x, 6.3, z, yaw, '#d2001e');
        twoFaces(orlenSlot, 1.4, 1.4 / orlenSlot.a, 0.215, x, 6.3, z, yaw);
        twoFaces(priceSlot, 1.3, 1.3 / priceSlot.a, 0.205, x, 3.9, z, yaw);
        obstacle(x, z, 0.85);
        ctx.mapMarkers.push({ x, z, color: '#d2001e', label: 'Orlen, ' + f.addr });
        break;
      }
    }
  }

  { const t = performance.now(); fixStats.push(liftWalls()); fixMs = performance.now() - t; }

  // ---------- bus stops: shelter (wiata), D-15 sign, bench, timetable, bin ----------
  function roadsNear(x, z) { // nearest centreline point on a drivable (not service) road
    let best = null, bd = 1e9;
    for (const r of ctx.map.roads) { if (r.t === 'track' || r.t === 'service' || r.t === 'raceway') continue; const p = r.p;
      for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / l2)), cx = p[i] + dx * t, cz = p[i + 1] + dz * t, d = Math.hypot(x - cx, z - cz); if (d < bd) { bd = d; const l = Math.sqrt(l2); best = { x: cx, z: cz, tx: dx / l, tz: dz / l, w: r.w, d }; } } }
    return best;
  }
  let nStops = 0; const stopDbg = [];
  for (const s of D.stops) {
    if (!world.inside(s.x, s.z)) continue;
    const r = roadsNear(s.x, s.z); if (!r || r.d > 25) continue;
    let nx = -r.tz, nz = r.tx; if ((s.x - r.x) * nx + (s.z - r.z) * nz < 0) { nx = -nx; nz = -nz; }
    const yaw = Math.atan2(-nx, -nz); // faces the road
    const L = 3.6, Dp = 1.4;
    // slide along the kerb (up to 8 m) until the shelter fits between the road, driveways and buildings
    // (world.roadAt counts the road as w/2 + 0.8 wide, so everything sits 0.2 m further out than the nominal offsets)
    const fits = sh => {
      for (const [a, o] of [[-L / 2, 0.8], [L / 2, 0.8], [-L / 2, 0.8 + Dp], [L / 2, 0.8 + Dp], [0, 0.8 + Dp], [L / 2 + 0.6, 1.2]]) { const [px, pz] = at0(sh + a, o + 0.2); if (solidAt(px, pz) || roadD(px, pz) < 0.1) return false; }
      const [px, pz] = at0(sh - L / 2 - 0.9, 0.65); return !solidAt(px, pz);
    };
    const at0 = (a, off) => [r.x + r.tx * a + nx * (r.w / 2 + off), r.z + r.tz * a + nz * (r.w / 2 + off)];
    let shift = 0, shelter = s.sh;
    if (shelter) { shelter = false; for (const sh of [0, 2, -2, 4, -4, 6, -6, 8, -8]) if (fits(sh)) { shift = sh; shelter = true; break; } }
    const at = (a, off) => at0(a + shift, off + 0.2);
    let [x, z] = at(0, 0.8 + Dp / 2);
    stopDbg.push([s.n, s.sh, shelter, shift]);
    nStops++;
    { const [px, pz] = at(0, 1.5); put('pav', new THREE.PlaneGeometry(6.4, 2.6).rotateX(-Math.PI / 2), px, 0.035, pz, yaw); }
    // unnamed in OSM: name it the way the local stops are named ("Pszczółki Gdańska" = village + street)
    const rn = world.roadName(s.x, s.z), name = s.n || (rn ? 'Pszczółki ' + rn : 'Pszczółki');
    if (shelter) {
      const back = (a, o) => at(a, 0.8 + Dp - o);
      for (const a of [-L / 2, L / 2]) for (const o of [0.05, Dp - 0.05]) { const [px, pz] = at(a, 0.8 + o); put('metal', box(0.07, 2.45, 0.07), px, 1.225, pz, yaw, '#5d6166'); }
      put('solid', box(L + 0.3, 0.1, Dp + 0.3), x, 2.5, z, yaw, '#4a4e53');
      { const [px, pz] = at(0, 0.62); put('solid', box(L + 0.3, 0.3, 0.06), px, 2.38, pz, yaw, '#163a7a'); put('sign', face(stopSlot(name), Math.min(L, 0.26 * stopSlot(name).a), 0.26), px - nx * 0.035, 2.38, pz - nz * 0.035, yaw); }
      { const [px, pz] = back(0, 0.04); put('glass', new THREE.PlaneGeometry(L - 0.1, 2.05), px, 1.25, pz, yaw); put('metal', box(L, 0.06, 0.05), px, 0.22, pz, yaw, '#5d6166'); }
      for (const a of [-L / 2, L / 2]) { const [px, pz] = at(a, 0.8 + Dp / 2 + 0.1); put('glass', new THREE.PlaneGeometry(Dp - 0.3, 2.05), px, 1.25, pz, yaw + Math.PI / 2); }
      // bench along the back wall
      { const [px, pz] = back(0, 0.35); put('solid', box(2.2, 0.06, 0.4), px, 0.47, pz, yaw, '#8b5a2b'); put('solid', box(2.2, 0.35, 0.05), ...back(0, 0.12).flatMap((v, i) => i ? [0.72, v] : [v]), yaw, '#8b5a2b');
        for (const a of [-0.9, 0.9]) { const [qx, qz] = back(a, 0.35); put('metal', box(0.06, 0.45, 0.35), qx, 0.22, qz, yaw, '#5d6166'); } }
      { const [px, pz] = back(-L / 2 + 0.45, 0.06); put('solid', box(0.62, 0.84, 0.03), px, 1.55, pz, yaw, '#cfcfcf'); put('sign', face(ttSlot, 0.54, 0.72), px + Math.sin(yaw) * 0.02, 1.55, pz + Math.cos(yaw) * 0.02, yaw); }
      { const [b1x, b1z] = back(-L / 2, 0), [b2x, b2z] = back(L / 2, 0), [f1x, f1z] = at(-L / 2, 0.85), [f2x, f2z] = at(L / 2, 0.85);
        panelSeg(b1x, b1z, b2x, b2z); panelSeg(b1x, b1z, f1x, f1z); panelSeg(b2x, b2z, f2x, f2z); }
    } else if (s.b) {
      const [px, pz] = at(0.5, 1.4); put('solid', box(1.8, 0.06, 0.4), px, 0.47, pz, yaw, '#8b5a2b'); put('metal', box(1.6, 0.42, 0.3), px, 0.22, pz, yaw, '#5d6166'); obstacle(px, pz, 0.7);
    }
    // D-15 sign on a pole at the kerb end, both sides, with the stop name plate below
    { const [px, pz] = at(-L / 2 - 0.9, 0.45); put('metal', new THREE.CylinderGeometry(0.04, 0.04, 2.9, 8), px, 1.45, pz, 0, '#8d9399');
      put('solid', box(0.62, 0.62, 0.04), px, 2.55, pz, yaw + Math.PI / 2, '#dddddd'); twoFaces(d15, 0.6, 0.6, 0.025, px, 2.55, pz, yaw + Math.PI / 2);
      const ns = stopSlot(name), w = Math.min(1.3, 0.16 * ns.a); put('solid', box(w + 0.04, 0.2, 0.03), px, 2.12, pz, yaw + Math.PI / 2, '#163a7a'); twoFaces(ns, w, 0.16, 0.02, px, 2.12, pz, yaw + Math.PI / 2);
      if (!shelter) { put('solid', box(0.46, 0.6, 0.03), px - nx * 0.06, 1.55, pz - nz * 0.06, yaw, '#cfcfcf'); put('sign', face(ttSlot, 0.4, 0.53), px - nx * 0.08, 1.55, pz - nz * 0.08, yaw); } // timetable on the pole
      obstacle(px, pz, 0.1); }
    { const [px, pz] = at(L / 2 + 0.6, 1.2); put('solid', new THREE.CylinderGeometry(0.22, 0.2, 0.7, 12), px, 0.35, pz, 0, '#2f5b3a'); put('solid', new THREE.CylinderGeometry(0.24, 0.24, 0.06, 12), px, 0.72, pz, 0, '#202020'); obstacle(px, pz, 0.25); }
  }

  // ---------- parcel lockers ----------
  for (const l of D.lockers) {
    if (!world.inside(l.x, l.z)) continue;
    const r = roadsNear(l.x, l.z); let x = l.x, z = l.z, yaw = 0;
    if (r) { let nx = -r.tz, nz = r.tx; if ((x - r.x) * nx + (z - r.z) * nz < 0) { nx = -nx; nz = -nz; } yaw = Math.atan2(-nx, -nz); if (r.d < r.w / 2 + 1.5) { x = r.x + nx * (r.w / 2 + 1.5); z = r.z + nz * (r.w / 2 + 1.5); } }
    if (world.inBuilding(x, z)) continue;
    put('solid', box(2.4, 1.95, 0.62), x, 0.975, z, yaw, '#ffcd00');
    put('solid', box(2.5, 0.08, 0.7), x, 1.99, z, yaw, '#1d1d1b');
    put('win', new THREE.PlaneGeometry(0.34, 0.24), x + Math.sin(yaw) * 0.315 + Math.cos(yaw) * 0.6, 1.25, z + Math.cos(yaw) * 0.315 - Math.sin(yaw) * 0.6, yaw);
    put('sign', face(lockerSlot, 0.3 * lockerSlot.a, 0.3), x + Math.sin(yaw) * 0.315 - Math.cos(yaw) * 0.25, 1.7, z + Math.cos(yaw) * 0.315 + Math.sin(yaw) * 0.25, yaw);
    for (const a of [-0.7, 0.7]) obstacle(x + Math.cos(yaw) * a, z - Math.sin(yaw) * a, 0.45);
  }

  // ---------- materials + meshes ----------
  const asphalt = canvasTex(256, (c, s) => { c.fillStyle = '#4b4d50'; c.fillRect(0, 0, s, s); for (let i = 0; i < 9000; i++) { const v = 55 + Math.random() * 50 | 0; c.fillStyle = `rgba(${v},${v},${v + 3},0.5)`; c.fillRect(Math.random() * s, Math.random() * s, 2, 2); } });
  const pavers = canvasTex(256, (c, s) => { c.fillStyle = '#6d6a66'; c.fillRect(0, 0, s, s); const n = 8, k = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = 130 + Math.random() * 35 | 0; c.fillStyle = `rgb(${v},${v - 4},${v - 10})`; c.fillRect(i * k + 1.5, j * k + 1.5, k * (i % 2 ? 1 : 1) - 3, k / 2 - 3); c.fillRect(i * k + 1.5, j * k + k / 2 + 1.5, k - 3, k / 2 - 3); } });
  pavers.repeat.set(0.5, 0.5); // 8 stones per 4 m
  const concrete = canvasTex(256, (c, s) => { c.fillStyle = '#9d9b96'; c.fillRect(0, 0, s, s); // 2 x 2 slabs per 4 m tile, cut joints
    for (let i = 0; i < 5000; i++) { const v = 140 + Math.random() * 40 | 0; c.fillStyle = `rgba(${v},${v},${v - 4},0.35)`; c.fillRect(Math.random() * s, Math.random() * s, 2, 2); }
    c.fillStyle = '#6f6d69'; for (const k of [0, s / 2]) { c.fillRect(k, 0, 2, s); c.fillRect(0, k, s, 2); } });
  const interior = canvasTex(256, (c, s) => { // lit shop interior seen through the glass (u: 3 m per tile, v: 0..2.4 m)
    const gr = c.createLinearGradient(0, 0, 0, s); gr.addColorStop(0, '#f4efe2'); gr.addColorStop(0.15, '#8f8a80'); gr.addColorStop(1, '#3a3834'); c.fillStyle = gr; c.fillRect(0, 0, s, s);
    c.fillStyle = '#fffbe8'; for (let x = 10; x < s; x += 64) c.fillRect(x, 6, 44, 6); // ceiling lights
    for (let x = 0; x < s; x += 128) { // shelf units with products
      c.fillStyle = '#d8d6d0'; c.fillRect(x + 8, 70, 112, 150);
      for (let y = 78; y < 210; y += 28) { for (let k = x + 12; k < x + 116; k += 7) { c.fillStyle = `hsl(${Math.random() * 360 | 0},${50 + Math.random() * 40 | 0}%,${40 + Math.random() * 25 | 0}%)`; c.fillRect(k, y, 6, 20); } c.fillStyle = '#9a9890'; c.fillRect(x + 8, y + 20, 112, 3); }
    }
    c.fillStyle = 'rgba(255,255,255,0.08)'; c.beginPath(); c.moveTo(0, s); c.lineTo(s * 0.35, 0); c.lineTo(s * 0.55, 0); c.lineTo(s * 0.2, s); c.fill(); // glass sheen
  });
  interior.wrapT = THREE.ClampToEdgeWrapping;
  const M = {
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.7 }),
    glass: new THREE.MeshStandardMaterial({ color: '#cfe3ea', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
    win: new THREE.MeshStandardMaterial({ map: interior, color: '#7d8a92', roughness: 0.06, metalness: 0.35, emissiveMap: interior, emissive: '#ffe2b8', emissiveIntensity: 0.18 }),
    sign: new THREE.MeshStandardMaterial({ map: atlas, emissiveMap: atlas, emissive: '#ffffff', emissiveIntensity: 0.12, roughness: 0.45 }),
    paint: new THREE.MeshStandardMaterial({ color: '#e8e8e2', roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    lot: new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    pav: new THREE.MeshStandardMaterial({ map: pavers, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    ceil: new THREE.MeshStandardMaterial({ color: '#f1f1ee', roughness: 0.8, emissive: '#fff6e8', emissiveIntensity: 0 }),
    glow: new THREE.MeshBasicMaterial({ color: '#ffe2b0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    conc: new THREE.MeshStandardMaterial({ map: concrete, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  };
  const root = new THREE.Group(); root.name = 'feat-shops';
  let tris = 0;
  for (const k in P) {
    if (!P[k].length) continue;
    const geo = mergeGeometries(P[k]); if (!geo) { console.warn('[shops] merge failed', k); continue; }
    for (const gg of P[k]) gg.dispose();
    const m = new THREE.Mesh(geo, M[k]); m.name = 'shops-' + k;
    m.receiveShadow = k !== 'glow'; m.castShadow = k === 'solid' || k === 'metal' || k === 'sign';
    if (k === 'glass') m.renderOrder = 2;
    tris += geo.attributes.position.count / 3; root.add(m);
  }
  scene.add(root);
  const glowMesh = root.getObjectByName('shops-glow'); if (glowMesh) glowMesh.visible = false;

  // big-map markers for the named shops
  const MCOL = { biedronka: '#d9001b', zabka: '#0b8a3a', lewiatan: '#006b35', apteka: '#0a8f3c', lidl: '#0050aa', rossmann: '#c8102e' };
  for (const s of D.shops) if (s.s !== 'orlen' && s.s !== 'generic' && s.s !== 'myjnia') { const [x, z] = s.at || centroid(s.p); ctx.mapMarkers.push({ x, z, color: MCOL[s.s] || '#ffb21a', label: s.n }); }

  window.__shops = { signs, tris, bays, stops: nStops, stopDbg, islands: islandStats, fix: fixStats, atlasUsed: sy + rowH, initMs: Math.round(performance.now() - T0), buildMs: Math.round(performance.now() - T1), fixMs };
  let night = -1, worldNight = 0, hooked = false;
  return {
    update() {
      if (!hooked && typeof world.setNight === 'function') { // the world may get a night switch later (atmosphere drives it): follow it too
        hooked = true; const f = world.setNight; world.setNight = function (v) { worldNight = +v || 0; return f.apply(this, arguments); };
      }
      // dusk -> night by the height of the sun the sky draws (at night ctx.sun is the moon: the shadow light follows it)
      const sp = ctx.sky?.material?.uniforms?.sunPosition?.value, sy = sp ? sp.y / (sp.length() || 1) : ctx.sun.y;
      const n = Math.max(worldNight, Math.min(1, Math.max(0, (0.12 - sy) / 0.22)));
      if (Math.abs(n - night) < 0.01) return;
      night = n; M.win.emissiveIntensity = 0.18 + n * 0.9; M.sign.emissiveIntensity = 0.12 + n * 0.85; M.ceil.emissiveIntensity = n * 1.1; M.glow.opacity = n * 0.28; if (glowMesh) glowMesh.visible = n > 0.02;
    },
  };

  function convexHull(pts) { // monotone chain, [[x, z], ...] -> hull ring
    pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
    for (const p of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function canvasTex(s, draw) {
    const c = document.createElement('canvas'); c.width = c.height = s; draw(c.getContext('2d'), s);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
}
