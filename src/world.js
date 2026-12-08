// Pszczółki built from OpenStreetMap (data/map.json, metres: x east, z south).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CELL = 20;
let seed = 12345;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function canvasTex(size, draw, repeat = true, srgb = true) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}
function noise(g, s, base, amp, n = 12000, sz = 2) {
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  for (let i = 0; i < n; i++) {
    const v = (Math.random() - 0.5) * amp;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    g.fillRect(Math.random() * s, Math.random() * s, sz * Math.random() + 1, sz * Math.random() + 1);
  }
}

const area = p => { let a = 0; for (let i = 0, n = p.length / 2; i < n; i++) { const j = (i + 1) % n; a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; } return a / 2; };
function inPoly(x, z, p) {
  let c = false;
  for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) {
    const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function openRing(p) { // drop the closing duplicate point of OSM rings
  const n = p.length;
  return (n > 4 && p[0] === p[n - 2] && p[1] === p[n - 1]) ? p.slice(0, n - 2) : p;
}
function segDist(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1, dz = z2 - z1, l = dx * dx + dz * dz;
  let t = l ? ((px - x1) * dx + (pz - z1) * dz) / l : 0; t = Math.max(0, Math.min(1, t));
  const cx = x1 + dx * t, cz = z1 + dz * t;
  return [Math.hypot(px - cx, pz - cz), cx, cz];
}

// Ribbon along a polyline. uvMode 'world' = planar UV (seamless overlaps), 'len' = u across / v along.
function ribbon(p, w, y, uvMode, uvScale, out) {
  const n = p.length / 2; if (n < 2) return;
  const base = out.pos.length / 3; let len = 0;
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], z = p[i * 2 + 1];
    const ax = i > 0 ? x - p[i * 2 - 2] : p[i * 2 + 2] - x, az = i > 0 ? z - p[i * 2 - 1] : p[i * 2 + 3] - z;
    const bx = i < n - 1 ? p[i * 2 + 2] - x : ax, bz = i < n - 1 ? p[i * 2 + 3] - z : az;
    const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
    let nx = -(az / la + bz / lb), nz = (ax / la + bx / lb);
    const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
    const cos = Math.max(0.5, (nx * -az + nz * ax) / la); // miter, capped at 2x
    const h = w / 2 / cos;
    if (i > 0) len += Math.hypot(x - p[i * 2 - 2], z - p[i * 2 - 1]);
    const lx = x + nx * h, lz = z + nz * h, rx = x - nx * h, rz = z - nz * h;
    out.pos.push(lx, y, lz, rx, y, rz);
    if (uvMode === 'world') out.uv.push(lx / uvScale, lz / uvScale, rx / uvScale, rz / uvScale);
    else out.uv.push(0, len / uvScale, 1, len / uvScale);
    if (i < n - 1) { const a = base + i * 2; out.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
}
function disc(x, z, r, y, uvScale, out) {
  const base = out.pos.length / 3, seg = 12;
  out.pos.push(x, y, z); out.uv.push(x / uvScale, z / uvScale);
  for (let i = 0; i <= seg; i++) {
    const a = i / seg * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    out.pos.push(px, y, pz); out.uv.push(px / uvScale, pz / uvScale);
    if (i) out.idx.push(base, base + i + 1, base + i);
  }
}
function toGeo(o) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2));
  if (o.col) g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
  g.setIndex(o.idx); g.computeVertexNormals();
  return g;
}
const buf = (col) => ({ pos: [], uv: [], idx: [], col: col ? [] : null });
export function buildWorld(scene, map, ortho) {
  seed = 12345;
  // ---------- bounds ----------
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const b of map.buildings) for (let i = 0; i < b.p.length; i += 2) {
    minX = Math.min(minX, b.p[i]); maxX = Math.max(maxX, b.p[i]); minZ = Math.min(minZ, b.p[i + 1]); maxZ = Math.max(maxZ, b.p[i + 1]);
  }
  const M = 450; minX -= M; maxX += M; minZ -= M; maxZ += M;
  const W = maxX - minX, H = maxZ - minZ;
  const inside = (x, z) => x > minX && x < maxX && z > minZ && z < maxZ;
  const clip = p => { // keep runs of points inside bounds
    const runs = []; let cur = [];
    for (let i = 0; i < p.length; i += 2) {
      if (inside(p[i], p[i + 1])) cur.push(p[i], p[i + 1]); else { if (cur.length >= 4) runs.push(cur); cur = []; }
    }
    if (cur.length >= 4) runs.push(cur);
    return runs;
  };

  // ---------- spatial grid ----------
  const grid = new Map();
  const key = (ix, iz) => ix * 100003 + iz;
  const cell = (ix, iz) => { const k = key(ix, iz); let c = grid.get(k); if (!c) grid.set(k, c = { segs: [], circ: [], roads: [], bld: [] }); return c; };
  const forBox = (x1, z1, x2, z2, fn) => {
    for (let ix = Math.floor(Math.min(x1, x2) / CELL); ix <= Math.floor(Math.max(x1, x2) / CELL); ix++)
      for (let iz = Math.floor(Math.min(z1, z2) / CELL); iz <= Math.floor(Math.max(z1, z2) / CELL); iz++) fn(cell(ix, iz));
  };
  const near = (x, z) => grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));

  // ---------- ground texture painted from landuse ----------
  const COL = {
    farmland: '#9d9658', grass: '#5f8d36', meadow: '#6f9244', residential: '#5c873a', industrial: '#7b7a72', retail: '#85837b',
    commercial: '#85837b', cemetery: '#4f6b36', forest: '#3b5628', wood: '#3b5628', orchard: '#5e7d3a', allotments: '#6b7e3e',
    water: '#3d5866', wetland: '#5a7045', scrub: '#56693a', farmyard: '#857c5c', railway: '#6b6556', brownfield: '#837a5f',
    quarry: '#968b74', recreation_ground: '#6c9147', park: '#668b42', pitch: '#5f8f3f', garden: '#5c8a38', playground: '#8c8466',
    grassland: '#71913f', religious: '#6f8a48', sports_centre: '#6b8c48', heath: '#7a8a50'
  };
  const order = ['farmland', 'meadow', 'grassland', 'heath', 'farmyard', 'residential', 'industrial', 'commercial', 'retail', 'brownfield', 'quarry', 'railway',
    'allotments', 'orchard', 'cemetery', 'religious', 'grass', 'recreation_ground', 'park', 'garden', 'sports_centre', 'pitch', 'playground', 'scrub', 'forest', 'wood', 'wetland', 'water'];
  const areas = map.areas.filter(a => COL[a.t]).sort((a, b) => order.indexOf(a.t) - order.indexOf(b.t));
  // painted landuse map: only needed without the aerial photo (which replaces it). The farmland stripe angles still
  // draw from rnd(), so skipping the painting leaves the rest of the village exactly as it was.
  let groundTex = null;
  if (ortho) { for (const a of areas) if (a.t === 'farmland') rnd(); }
  else {
    const S = 4096, sx = S / W;
    const gc = document.createElement('canvas'); gc.width = S; gc.height = Math.round(S * H / W);
    const sy = gc.height / H;
    const g = gc.getContext('2d');
    g.fillStyle = '#6f8a40'; g.fillRect(0, 0, gc.width, gc.height);
    const tc = (x, z) => [(x - minX) * sx, (z - minZ) * sy];
    for (const a of areas) {
      g.beginPath();
      for (let i = 0; i < a.p.length; i += 2) { const [cx, cy] = tc(a.p[i], a.p[i + 1]); i ? g.lineTo(cx, cy) : g.moveTo(cx, cy); }
      g.closePath(); g.fillStyle = COL[a.t]; g.fill();
      if (a.t === 'farmland') { // plough stripes
        g.save(); g.clip(); g.strokeStyle = 'rgba(60,50,20,0.13)'; g.lineWidth = 2;
        const ang = rnd() * Math.PI, [cx, cy] = tc(a.p[0], a.p[1]);
        for (let d = -900; d < 900; d += 5) { g.beginPath(); g.moveTo(cx + Math.cos(ang) * -900 - Math.sin(ang) * d, cy + Math.sin(ang) * -900 + Math.cos(ang) * d); g.lineTo(cx + Math.cos(ang) * 900 - Math.sin(ang) * d, cy + Math.sin(ang) * 900 + Math.cos(ang) * d); g.stroke(); }
        g.restore();
      }
    }
    g.lineCap = 'round'; g.lineJoin = 'round';
    const strokeLine = (p, w, col) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) { const [cx, cy] = tc(p[i], p[i + 1]); i ? g.lineTo(cx, cy) : g.moveTo(cx, cy); } g.strokeStyle = col; g.lineWidth = w * sx; g.stroke(); };
    for (const w of map.water) strokeLine(w.p, w.w + 2, '#3d5866');
    for (const r of map.rail) strokeLine(r, 5, '#6b6252');
    for (const r of map.roads) strokeLine(r.p, r.w + 2.5, '#6e6a5c');
    for (const b of map.buildings) { // darker soil around houses
      g.beginPath(); for (let i = 0; i < b.p.length; i += 2) { const [cx, cy] = tc(b.p[i], b.p[i + 1]); i ? g.lineTo(cx, cy) : g.moveTo(cx, cy); }
      g.fillStyle = 'rgba(40,40,30,0.55)'; g.fill();
    }
    groundTex = new THREE.CanvasTexture(gc); groundTex.colorSpace = THREE.SRGBColorSpace; groundTex.anisotropy = 16;
  }
  const detail = canvasTex(256, (c, s) => {
    noise(c, s, '#9e9e9e', 0.35, 9000, 2);
    for (let i = 0; i < 2500; i++) { c.strokeStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.25})`; c.beginPath(); const x = Math.random() * s, y = Math.random() * s; c.moveTo(x, y); c.lineTo(x + (Math.random() - 0.5) * 3, y - 2 - Math.random() * 4); c.stroke(); }
  }, true, false);
  const groundMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 });
  groundMat.onBeforeCompile = sh => {
    sh.uniforms.detail = { value: detail };
    sh.fragmentShader = 'uniform sampler2D detail;\n' + sh.fragmentShader.replace('#include <map_fragment>',
      `#include <map_fragment>\n diffuseColor.rgb *= texture2D(detail, vMapUv * vec2(${(W / 3).toFixed(1)}, ${(H / 3).toFixed(1)})).r * 1.6;\n diffuseColor.rgb *= mix(0.85, 1.1, texture2D(detail, vMapUv * vec2(${(W / 41).toFixed(1)}, ${(H / 41).toFixed(1)})).r);`);
  };
  if (ortho) { // real aerial photo (GUGiK orthophoto) in 400 m tiles; fine noise only adds grain up close
    const loader = new THREE.TextureLoader();
    const tileGeo = new THREE.PlaneGeometry(ortho.tile, ortho.tile).rotateX(-Math.PI / 2);
    for (const t of ortho.tiles) {
      const tex = loader.load('data/orto/' + t.f); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 16; t.tex = tex; // shared with the photo-textured roofs
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 });
      mat.onBeforeCompile = sh => {
        sh.uniforms.detail = { value: detail };
        sh.fragmentShader = 'uniform sampler2D detail;\n' + sh.fragmentShader.replace('#include <map_fragment>',
          '#include <map_fragment>\n diffuseColor.rgb *= mix(0.86, 1.14, texture2D(detail, vMapUv * 130.0).r) * mix(0.82, 1.12, texture2D(detail, vMapUv * 900.0).g) * 0.8;');
      };
      const mesh = new THREE.Mesh(tileGeo, mat);
      mesh.position.set(t.x0 + ortho.tile / 2, 0, t.z0 + ortho.tile / 2); mesh.receiveShadow = true;
      scene.add(mesh);
    }
  } else {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H), groundMat);
    ground.rotation.x = -Math.PI / 2; ground.position.set(minX + W / 2, 0, minZ + H / 2); ground.receiveShadow = true;
    scene.add(ground);
  }
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), new THREE.MeshStandardMaterial({ color: '#7d8a4c', roughness: 1 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.05; scene.add(outer);

  // ---------- roads ----------
  const asphalt = canvasTex(512, (c, s) => {
    noise(c, s, '#4b4b4d', 0.22, 30000, 2);
    for (let i = 0; i < 25; i++) { c.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; c.beginPath(); c.ellipse(Math.random() * s, Math.random() * s, 20 + Math.random() * 60, 10 + Math.random() * 30, Math.random() * 3, 0, 7); c.fill(); }
    c.strokeStyle = 'rgba(20,20,20,0.5)'; c.lineWidth = 1.5;
    for (let i = 0; i < 6; i++) { c.beginPath(); let x = Math.random() * s, y = Math.random() * s; c.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.5) * 40; c.lineTo(x, y); } c.stroke(); }
  });
  const gravel = canvasTex(256, (c, s) => noise(c, s, '#7d7563', 0.35, 14000, 2));
  const paving = canvasTex(256, (c, s) => {
    noise(c, s, '#8f8b84', 0.15, 6000, 2); c.strokeStyle = 'rgba(40,40,40,0.35)'; c.lineWidth = 2;
    for (let i = 0; i <= s; i += 32) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, s); c.stroke(); c.beginPath(); c.moveTo(0, i); c.lineTo(s, i); c.stroke(); }
  });
  const dash = canvasTex(64, (c, s) => { c.clearRect(0, 0, s, s); c.fillStyle = '#e8e6dc'; c.fillRect(8, 0, 48, s * 0.38); }, true);
  const solid = canvasTex(16, (c, s) => { c.fillStyle = '#e8e6dc'; c.fillRect(0, 0, s, s); });
  const roadB = buf(), shoulderB = buf(), trackB = buf(), pathB = buf(), dashB = buf(), edgeB = buf();
  const roadInfo = [];
  map.roads.forEach((r, ri) => {
    for (const p of clip(r.p)) {
      const gravelly = r.t === 'track' || r.s === 'gravel'; // s: surface seen on the aerial photo
      ribbon(p, r.w, gravelly ? 0.025 : 0.04, 'world', 6, gravelly ? trackB : roadB);
      if (!gravelly) {
        ribbon(p, r.w + 1.6, 0.02, 'world', 4, shoulderB);
        disc(p[0], p[1], r.w / 2, 0.04, 6, roadB); disc(p[p.length - 2], p[p.length - 1], r.w / 2, 0.04, 6, roadB);
      }
      if (r.t === 'primary' || r.t === 'tertiary' || r.t === 'secondary') {
        ribbon(p, 0.14, 0.055, 'len', 9, dashB);
        if (r.t === 'primary') for (const s of [1, -1]) {
          const off = []; // offset polyline for edge lines
          for (let i = 0; i < p.length; i += 2) {
            const j = Math.min(i + 2, p.length - 2), k = Math.max(i - 2, 0);
            const dx = p[j] - p[k], dz = p[j + 1] - p[k + 1], l = Math.hypot(dx, dz) || 1;
            off.push(p[i] - dz / l * s * (r.w / 2 - 0.35), p[i + 1] + dx / l * s * (r.w / 2 - 0.35));
          }
          ribbon(off, 0.12, 0.055, 'len', 1, edgeB);
        }
      }
      for (let i = 0; i + 3 < p.length; i += 2) {
        const seg = [p[i], p[i + 1], p[i + 2], p[i + 3], r.w / 2 + (gravelly ? 0.5 : 0.8), ri];
        forBox(p[i] - r.w, p[i + 1] - r.w, p[i + 2] + r.w, p[i + 3] + r.w, c => c.roads.push(seg));
      }
    }
    roadInfo.push(r);
  });
  for (const p of map.paths) for (const q of clip(p)) ribbon(q, 1.8, 0.03, 'world', 3, pathB);
  const addMesh = (b, mat, shadow = false) => { if (!b.pos.length) return; const m = new THREE.Mesh(toGeo(b), mat); m.receiveShadow = true; m.castShadow = shadow; scene.add(m); return m; };
  const roadMat = new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  addMesh(shoulderB, new THREE.MeshStandardMaterial({ map: gravel, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  addMesh(roadB, roadMat);
  addMesh(trackB, new THREE.MeshStandardMaterial({ map: gravel, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  addMesh(pathB, new THREE.MeshStandardMaterial({ map: paving, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  const markMat = { roughness: 0.7, transparent: true, alphaTest: 0.3, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 };
  addMesh(dashB, new THREE.MeshStandardMaterial({ map: dash, ...markMat }));
  addMesh(edgeB, new THREE.MeshStandardMaterial({ map: solid, ...markMat }));

  // water ribbons + railway
  const waterB = buf();
  for (const w of map.water) for (const p of clip(w.p)) ribbon(p, w.w, 0.03, 'world', 8, waterB);
  addMesh(waterB, new THREE.MeshStandardMaterial({ color: '#2f4650', roughness: 0.15, metalness: 0.1 }));
  const ballastB = buf(), railGeos = [];
  for (const r of map.rail) for (const p of clip(r)) {
    ribbon(p, 3.4, 0.06, 'world', 3, ballastB);
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz); if (l < 0.5) continue;
      for (const s of [-0.72, 0.72]) {
        const bg = new THREE.BoxGeometry(0.08, 0.16, l);
        bg.rotateY(Math.atan2(dx, dz)); bg.translate((p[i] + p[i + 2]) / 2 - dz / l * s, 0.14, (p[i + 1] + p[i + 3]) / 2 + dx / l * s);
        railGeos.push(bg);
      }
    }
  }
  addMesh(ballastB, new THREE.MeshStandardMaterial({ map: gravel, color: '#9a9184', roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  if (railGeos.length) scene.add(new THREE.Mesh(mergeGeometries(railGeos), new THREE.MeshStandardMaterial({ color: '#6b625a', metalness: 0.7, roughness: 0.4 })));

  // ---------- buildings ----------
  // facade texture = one window bay x one floor (3.2 m x 3 m). Colour map + "mask" map (R: 1 = wall gets the
  // building's tint, 0 = window keeps its own colour; G: roughness so glass reflects the sky).
  const FW = 512;
  const bay = (c, mask, big, frame = '#f4f4f2') => {
    const s = FW, wx = big ? 0.2 : 0.29, ww = big ? 0.6 : 0.42, wy = big ? 0.22 : 0.24, wh = big ? 0.5 : 0.46;
    const X = wx * s, Y = wy * s, W = ww * s, H = wh * s;
    if (mask) { c.fillStyle = 'rgb(255,235,0)'; c.fillRect(0, 0, s, s); } else noise(c, s, '#ffffff', 0.1, 7000, 2);
    // lintel + sill
    c.fillStyle = mask ? 'rgb(255,190,0)' : '#ffffff'; c.fillRect(X - 14, Y - 16, W + 28, 12);
    c.fillStyle = mask ? 'rgb(0,150,0)' : '#d9d6d0'; c.fillRect(X - 18, Y + H + 2, W + 36, 14);
    c.fillStyle = mask ? 'rgb(0,120,0)' : '#808080'; c.fillRect(X - 18, Y + H + 14, W + 36, 4);
    // frame
    c.fillStyle = mask ? 'rgb(0,140,0)' : frame; c.fillRect(X, Y, W, H);
    // glass
    const f = 10;
    if (mask) { c.fillStyle = 'rgb(0,18,0)'; c.fillRect(X + f, Y + f, W - 2 * f, H - 2 * f); }
    else {
      const g = c.createLinearGradient(X, Y, X + W * 0.3, Y + H); g.addColorStop(0, '#5d6b78'); g.addColorStop(0.45, '#20262d'); g.addColorStop(1, '#2c333b');
      c.fillStyle = g; c.fillRect(X + f, Y + f, W - 2 * f, H - 2 * f);
      c.fillStyle = 'rgba(230,225,210,0.55)'; c.fillRect(X + f + 4, Y + f, W * 0.16, H - 2 * f); // half-drawn curtain
    }
    // mullions
    c.fillStyle = mask ? 'rgb(0,140,0)' : frame; c.fillRect(X + W / 2 - 5, Y, 10, H); if (!big) c.fillRect(X, Y + H * 0.3, W, 8);
  };
  const mkTex = (draw, srgb) => { const t = canvasTex(FW, draw, true, srgb); return t; };
  const facadeHouse = mkTex((c) => bay(c, false, false), true), maskHouse = mkTex((c) => bay(c, true, false), false);
  const facadeWood = mkTex((c) => bay(c, false, false, '#6e4a30'), true); // wood-look (brown) window frames
  const facadeBlock = mkTex((c) => bay(c, false, true), true), maskBlock = mkTex((c) => bay(c, true, true), false);
  const plaster = canvasTex(256, (c, s) => noise(c, s, '#ffffff', 0.14, 6000, 2));
  const tiles = canvasTex(512, (c, s) => { // curved clay tiles, 8 rows x 12 columns per texture (= 2.4 m x 2.4 m)
    c.fillStyle = '#6a6a6a'; c.fillRect(0, 0, s, s);
    const rw = s / 8, cw = s / 12;
    for (let r = 0; r < 8; r++) for (let k = 0; k < 13; k++) {
      const x = k * cw - (r % 2 ? cw / 2 : 0), y = r * rw, v = 0.8 + Math.random() * 0.2;
      const g = c.createLinearGradient(x, 0, x + cw, 0);
      g.addColorStop(0, `rgb(${120 * v | 0},${120 * v | 0},${120 * v | 0})`); g.addColorStop(0.45, `rgb(${215 * v | 0},${215 * v | 0},${215 * v | 0})`); g.addColorStop(1, `rgb(${110 * v | 0},${110 * v | 0},${110 * v | 0})`);
      c.fillStyle = g; c.fillRect(x + 1, y, cw - 2, rw - 4);
      c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(x, y + rw - 6, cw, 6);
    }
    for (let i = 0; i < 600; i++) { c.fillStyle = `rgba(40,50,20,${Math.random() * 0.12})`; c.fillRect(Math.random() * s, Math.random() * s, 6, 4); } // moss
  });
  const WALL = ['#ece6da', '#e0d5c2', '#f3efe7', '#dccdb0', '#cdb898', '#e6ddca', '#d2c9bb', '#ebe2d0', '#bfae96', '#d8d2c6', '#c9d0d4', '#e3d3b8', '#d9c7a3'].map(c => new THREE.Color(c));
  const BRICK = new THREE.Color('#a05a42');
  const ROOF = ['#80402f', '#6a3328', '#45474a', '#74493a', '#50545a', '#8f4c34', '#38393b', '#7a3a2a'].map(c => new THREE.Color(c));
  const PLINTH = new THREE.Color('#8d8a84'), FASCIA = new THREE.Color('#3a3a3c');
  const woodB = buf(true), detailB = buf(true), houseB = buf(true), blockB = buf(true), plainB = buf(true), roofB = buf(true), flatB = buf(true);
  const quad = (o, a, b, c, d, uva, uvb, uvc, uvd, col) => {
    const base = o.pos.length / 3;
    o.pos.push(...a, ...b, ...c, ...d); o.uv.push(...uva, ...uvb, ...uvc, ...uvd);
    for (let i = 0; i < 4; i++) o.col.push(col.r, col.g, col.b);
    o.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const tri = (o, a, b, c, uva, uvb, uvc, col) => {
    const base = o.pos.length / 3;
    o.pos.push(...a, ...b, ...c); o.uv.push(...uva, ...uvb, ...uvc);
    for (let i = 0; i < 3; i++) o.col.push(col.r, col.g, col.b);
    o.idx.push(base, base + 1, base + 2);
  };
  const box = (o, cx, cz, w, d, y0, y1, ang, col) => { // vertical box (chimney)
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const P = (a, b, y) => [cx + ca * a - sa * b, y, cz + sa * a + ca * b];
    const c = [[-w, -d], [w, -d], [w, d], [-w, d]];
    for (let i = 0; i < 4; i++) { const [a1, b1] = c[i], [a2, b2] = c[(i + 1) % 4]; quad(o, P(a1, b1, y0), P(a2, b2, y0), P(a2, b2, y1), P(a1, b1, y1), [0, 0], [1, 0], [1, 1], [0, 1], col); }
    quad(o, P(-w, -d, y1), P(-w, d, y1), P(w, d, y1), P(w, -d, y1), [0, 0], [0, 1], [1, 1], [1, 0], col.clone().multiplyScalar(0.4));
  };
  // ---------- buildings measured by the airborne laser scan (tools/dsm.py) ----------
  // b.roof = [type, eave h, ridge h, axis x, axis z, centre along, centre across, half length L, half width W].
  // The roof is split into planar faces (half-plane clipping of the footprint), walls rise exactly to the roof line,
  // and the roof is textured with the aerial photo itself, so tiles, skylights and solar panels are the real ones.
  const roofPhoto = new Map(); // ortho tile -> buffer
  const tileAt = (x, z) => { if (!ortho) return null; const i = Math.floor((x - ortho.minX) / ortho.tile), j = Math.floor((z - ortho.minZ) / ortho.tile); return i >= 0 && j >= 0 && i < ortho.nx && j < ortho.nz ? ortho.tiles[j * ortho.nx + i] : null; };
  const clipHalf = (poly, [a, b, c]) => { // Sutherland-Hodgman: keep a*u + b*v + c >= 0
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const P = poly[i], Q = poly[(i + 1) % poly.length], fp = a * P[0] + b * P[1] + c, fq = a * Q[0] + b * Q[1] + c;
      if (fp >= 0) out.push(P);
      if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
    }
    return out;
  };
  const realHouse = (b, p, n, tgt, wc, small) => {
    const [t, he, hr, ax, az, am, cm, L, W] = b.roof, pitch = hr - he;
    const U = (x, z) => x * ax + z * az - am, V = (x, z) => -x * az + z * ax - cm;
    const X = (u, v) => (u + am) * ax - (v + cm) * az, Z = (u, v) => (u + am) * az + (v + cm) * ax;
    const dA = Math.max(0, L - W), dC = Math.max(0, W - L);
    const S = { flat: () => 0, gA: (u, v) => Math.abs(v) / W, gC: (u, v) => Math.abs(u) / L,
      hA: (u, v) => Math.max(Math.abs(v) / W, (Math.abs(u) - dA) / W), hC: (u, v) => Math.max(Math.abs(u) / L, (Math.abs(v) - dC) / L) }[t];
    const H = (u, v) => hr - pitch * Math.min(1.2, Math.max(0, S(u, v))); // past 1 = the overhang, slopes on below the eave
    // face regions and the kink lines walls must be split at
    let faces, kinks;
    if (t === 'flat') { faces = [[]]; kinks = []; }
    else if (t === 'gA') { faces = [[[0, 1, 0]], [[0, -1, 0]]]; kinks = [[0, 1, 0]]; }
    else if (t === 'gC') { faces = [[[1, 0, 0]], [[-1, 0, 0]]]; kinks = [[1, 0, 0]]; }
    else if (t === 'hA') { const d = dA; faces = [1, -1].flatMap(s => [[[0, s, 0], [-1, s, d], [1, s, d]], [[s, -1, -d], [s, 1, -d]]]); kinks = [[0, 1, 0], [-1, 1, d], [1, 1, d], [-1, -1, d], [1, -1, d]]; }
    else { const d = dC; faces = [1, -1].flatMap(s => [[[s, 0, 0], [s, -1, d], [s, 1, d]], [[-1, s, -d], [1, s, -d]]]); kinks = [[1, 0, 0], [1, -1, d], [1, 1, d], [-1, -1, d], [-1, 1, d]]; }
    // roof (photo-textured, from the tile under the building centre)
    let cx = 0, cz = 0; for (let i = 0; i < n; i++) { cx += p[i * 2] / n; cz += p[i * 2 + 1] / n; }
    const tile = tileAt(cx, cz);
    if (!roofPhoto.has(tile)) roofPhoto.set(tile, buf(true));
    const rb = roofPhoto.get(tile), T = ortho ? ortho.tile : 1;
    const uvOf = (x, z) => tile ? [(x - tile.x0) / T, 1 - (z - tile.z0) / T] : [x / 4, z / 4];
    const white = new THREE.Color(1, 1, 1);
    // roof outline = footprint pushed out by the eave overhang (pitched roofs only), mitred at the corners
    const OH = t === 'flat' ? 0 : 0.5, sgn = area(p) > 0 ? 1 : -1, ro = [];
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, c = (i + 1) % n, x = p[i * 2], z = p[i * 2 + 1];
      let e1x = x - p[a * 2], e1z = z - p[a * 2 + 1], e2x = p[c * 2] - x, e2z = p[c * 2 + 1] - z;
      const l1 = Math.hypot(e1x, e1z) || 1, l2 = Math.hypot(e2x, e2z) || 1; e1x /= l1; e1z /= l1; e2x /= l2; e2z /= l2;
      let nx = sgn * (e1z + e2z), nz = -sgn * (e1x + e2x); const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
      const k = Math.min(2.5, 1 / Math.max(0.4, nx * sgn * e1z - nz * sgn * e1x)); // miter length
      ro.push(x + nx * OH * k, z + nz * OH * k);
    }
    const fp = []; for (let i = 0; i < n; i++) fp.push([U(ro[i * 2], ro[i * 2 + 1]), V(ro[i * 2], ro[i * 2 + 1])]);
    if (OH) for (let i = 0; i < n; i++) { // fascia board along the roof edge
      const j = (i + 1) % n, [ua, va] = fp[i], [ub, vb] = fp[j], xa = ro[i * 2], za = ro[i * 2 + 1], xb = ro[j * 2], zb = ro[j * 2 + 1];
      const ha = H(ua, va), hb = H(ub, vb);
      quad(plainB, [xa, ha - 0.2, za], [xb, hb - 0.2, zb], [xb, hb + 0.02, zb], [xa, ha + 0.02, za], [0, 0], [1, 0], [1, 0.1], [0, 0.1], FASCIA);
    }
    for (const hp of faces) {
      let poly = fp; for (const h of hp) { poly = clipHalf(poly, h); if (poly.length < 3) break; }
      if (poly.length < 3) continue;
      const pts = poly.map(([u, v]) => new THREE.Vector2(u, v));
      for (const [i0, i1, i2] of THREE.ShapeUtils.triangulateShape(pts, [])) {
        const P3 = i => { const [u, v] = poly[i], x = X(u, v), z = Z(u, v); return [x, H(u, v) + 0.02, z]; };
        let A = P3(i0), B = P3(i1), C = P3(i2);
        const ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
        if (ny < 0) [B, C] = [C, B];
        tri(rb, A, B, C, uvOf(A[0], A[2]), uvOf(B[0], B[2]), uvOf(C[0], C[2]), white);
      }
    }
    // walls up to the roof line, split where the roof bends; windows snapped to whole bays per wall
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[j * 2], z2 = p[j * 2 + 1], l = Math.hypot(x2 - x1, z2 - z1);
      if (l < 0.01) continue;
      const u1 = U(x1, z1), v1 = V(x1, z1), u2 = U(x2, z2), v2 = V(x2, z2), ts = [0, 1];
      for (const [a, bb, c] of kinks) { const f1 = a * u1 + bb * v1 + c, f2 = a * u2 + bb * v2 + c; if ((f1 > 0) !== (f2 > 0) && Math.abs(f1 - f2) > 1e-9) ts.push(f1 / (f1 - f2)); }
      ts.sort((a, b2) => a - b2);
      const bays = small ? l / 3 : l < 2.4 ? 0.2 : Math.max(1, Math.round(l / 3.2));
      for (let k = 0; k + 1 < ts.length; k++) {
        const ta = ts[k], tb = ts[k + 1]; if (tb - ta < 1e-6) continue;
        const xa = x1 + (x2 - x1) * ta, za = z1 + (z2 - z1) * ta, xb = x1 + (x2 - x1) * tb, zb = z1 + (z2 - z1) * tb;
        const ha = H(u1 + (u2 - u1) * ta, v1 + (v2 - v1) * ta), hb = H(u1 + (u2 - u1) * tb, v1 + (v2 - v1) * tb);
        quad(tgt, [xa, 0, za], [xb, 0, zb], [xb, hb, zb], [xa, ha, za], [bays * ta, 0], [bays * tb, 0], [bays * tb, hb / 3], [bays * ta, ha / 3], wc);
      }
      if (!small) { const nx = -(z2 - z1) / l * 0.04, nz = (x2 - x1) / l * 0.04; quad(plainB, [x1 + nx, 0, z1 + nz], [x2 + nx, 0, z2 + nz], [x2 + nx, 0.5, z2 + nz], [x1 + nx, 0.5, z1 + nz], [0, 0], [l / 2, 0], [l / 2, 0.25], [0, 0.25], PLINTH); }
      const seg = [x1, z1, x2, z2]; forBox(x1, z1, x2, z2, c => c.segs.push(seg));
    }
  };
  // ---------- hand-made houses, recreated from the player's own photos ----------
  // at = building centre (game metres). Details go on the wall facing the nearest road; fractions run from the
  // left end of that wall as seen from the road. fence = along the road edge, metres either side of the house.
  const HOUSES = [
    { name: 'Łąkowa 27', at: [64, 897], wall: '#d8d5cd', wood: true, street: 'Łąkowa', garage: 0.24, door: 0.7, porthole: 0.52, portico: true, fence: [-13, 13], gate: true },
  ];
  const custom = []; let doorSpot = null; // where the person from the player's photo stands
  let bi = 0;
  for (const b of map.buildings) {
    let p = openRing(b.p); const n = p.length / 2; if (n < 3) continue;
    if (!inside(p[0], p[1])) continue;
    if (area(p) > 0) { const q = []; for (let i = n - 1; i >= 0; i--) q.push(p[i * 2], p[i * 2 + 1]); p = q; }
    const id = bi++, small = b.k === 's', block = b.k === 'a';
    const brick = !small && rnd() < 0.12;
    let wc = brick ? BRICK : WALL[(rnd() * WALL.length) | 0];
    let tgt = small ? plainB : block ? blockB : houseB;
    { let cx = 0, cz = 0; for (let i = 0; i < n; i++) { cx += p[i * 2] / n; cz += p[i * 2 + 1] / n; }
      const ov = HOUSES.find(h => Math.hypot(h.at[0] - cx, h.at[1] - cz) < 6);
      if (ov) { wc = new THREE.Color(ov.wall); if (ov.wood) tgt = woodB; custom.push({ ov, p, n, cx, cz, b }); } }
    if (b.roof && b.roof.length === 9) {
      realHouse(b, p, n, tgt, wc, small);
      let x1 = 1e9, x2 = -1e9, z1 = 1e9, z2 = -1e9; for (let i = 0; i < n; i++) { x1 = Math.min(x1, p[i * 2]); x2 = Math.max(x2, p[i * 2]); z1 = Math.min(z1, p[i * 2 + 1]); z2 = Math.max(z2, p[i * 2 + 1]); }
      const bref = { p, id }; forBox(x1, z1, x2, z2, c => c.bld.push(bref));
      continue;
    }
    let h = b.h; if (!small && b.k === 'h' && h < 4) h = rnd() < 0.5 ? 3.2 : 5.9; // 1 floor or house with attic
    let bx1 = 1e9, bx2 = -1e9, bz1 = 1e9, bz2 = -1e9;
    for (let i = 0; i < n; i++) { bx1 = Math.min(bx1, p[i * 2]); bx2 = Math.max(bx2, p[i * 2]); bz1 = Math.min(bz1, p[i * 2 + 1]); bz2 = Math.max(bz2, p[i * 2 + 1]); }
    // roof type
    let best = 0, ax = 1, az = 0;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, dx = p[j * 2] - p[i * 2], dz = p[j * 2 + 1] - p[i * 2 + 1], l = Math.hypot(dx, dz); if (l > best) { best = l; ax = dx / l; az = dz / l; } }
    let a1 = 1e9, a2 = -1e9, c1 = 1e9, c2 = -1e9;
    for (let i = 0; i < n; i++) { const x = p[i * 2], z = p[i * 2 + 1], a = x * ax + z * az, c = -x * az + z * ax; a1 = Math.min(a1, a); a2 = Math.max(a2, a); c1 = Math.min(c1, c); c2 = Math.max(c2, c); }
    const rectish = Math.abs(area(p)) / ((a2 - a1) * (c2 - c1)) > 0.86;
    const pitched = rectish && !block && (b.r === '' || b.r === 'gabled' || b.r === 'hipped') && (c2 - c1) < 16;
    const parapet = pitched ? 0 : 0.45;
    // walls: windows snapped to whole bays per wall, so none is cut at a corner
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[j * 2], z2 = p[j * 2 + 1], l = Math.hypot(x2 - x1, z2 - z1);
      if (l < 0.01) continue; // duplicate OSM node
      const top = h + parapet;
      if (small) quad(tgt, [x1, 0, z1], [x2, 0, z2], [x2, top, z2], [x1, top, z1], [0, 0], [l / 3, 0], [l / 3, top / 3], [0, top / 3], wc);
      else {
        const bays = l < 2.4 ? 0 : Math.max(1, Math.round(l / 3.2));
        const u1 = bays ? bays : 0.2;
        quad(tgt, [x1, 0, z1], [x2, 0, z2], [x2, top, z2], [x1, top, z1], [0, 0], [u1, 0], [u1, top / 3], [0, top / 3], wc);
        const nx = -(z2 - z1) / l * 0.04, nz = (x2 - x1) / l * 0.04; // plinth, slightly proud of the wall
        quad(plainB, [x1 + nx, 0, z1 + nz], [x2 + nx, 0, z2 + nz], [x2 + nx, 0.5, z2 + nz], [x1 + nx, 0.5, z1 + nz], [0, 0], [l / 2, 0], [l / 2, 0.25], [0, 0.25], PLINTH);
      }
      const seg = [x1, z1, x2, z2];
      forBox(x1, z1, x2, z2, c => c.segs.push(seg));
    }
    const bref = { p, id };
    forBox(bx1, bz1, bx2, bz2, c => c.bld.push(bref));
    // roof colour measured on the aerial photo (brightened: the tile texture darkens it)
    const rc = b.rc ? new THREE.Color(b.rc).multiplyScalar(1.3) : ROOF[(rnd() * ROOF.length) | 0];
    if (pitched) {
      let L = (a2 - a1) / 2, Wd = (c2 - c1) / 2;
      const am = (a1 + a2) / 2, cm = (c1 + c2) / 2, cx = am * ax - cm * az, cz = am * az + cm * ax;
      let ux = ax, uz = az; // ridge axis = long side
      if (Wd > L) { [L, Wd] = [Wd, L]; ux = -az; uz = ax; }
      const vx = -uz, vz = ux, o = 0.5, pitch = small ? 0.35 : 0.8;
      const rh = Math.min(5.5, Wd * pitch);
      const P = (sa, sb, y) => [cx + ux * sa + vx * sb, y, cz + uz * sa + vz * sb];
      const e = h - o * pitch, slope = Math.hypot(Wd + o, rh + o * pitch);
      const hip = !small && rnd() < 0.45 && L > Wd * 1.05;
      const r = hip ? Math.max(0, L - Wd) : L + o; // half-length of the ridge
      const T = 2.4;
      for (const s of [1, -1]) { // long slopes (trapezoids for hip roofs)
        const A = P(-(L + o), s * (Wd + o), e), B = P(L + o, s * (Wd + o), e), C = P(r, 0, h + rh), D = P(-r, 0, h + rh);
        const uA = 0, uB = 2 * (L + o) / T, uC = (L + o + r) / T, uD = (L + o - r) / T;
        if (s > 0) quad(roofB, A, D, C, B, [uA, 0], [uD, slope / T], [uC, slope / T], [uB, 0], rc);
        else quad(roofB, A, B, C, D, [uA, 0], [uB, 0], [uC, slope / T], [uD, slope / T], rc);
      }
      for (const s of [1, -1]) {
        if (hip) { // end triangles of the hip
          const A = P(s * (L + o), -(Wd + o), e), B = P(s * (L + o), Wd + o, e), C = P(s * r, 0, h + rh), sl = Math.hypot(L + o - r, rh + o * pitch);
          if (s > 0) tri(roofB, A, C, B, [0, 0], [(Wd + o) / T, sl / T], [2 * (Wd + o) / T, 0], rc);
          else tri(roofB, A, B, C, [0, 0], [2 * (Wd + o) / T, 0], [(Wd + o) / T, sl / T], rc);
        } else { // gable wall, one window bay centred
          const A = P(s * L, -Wd, h), B = P(s * L, Wd, h), C = P(s * L, 0, h + rh), uw = Wd / 3.2;
          if (s > 0) tri(tgt, A, C, B, [0.5 - uw, h / 3], [0.5, (h + rh) / 3], [0.5 + uw, h / 3], wc);
          else tri(tgt, A, B, C, [0.5 - uw, h / 3], [0.5 + uw, h / 3], [0.5, (h + rh) / 3], wc);
        }
      }
      if (!small && rnd() < 0.8) { // chimney near the ridge
        const t = (rnd() - 0.5) * r * 1.2, [chx, , chz] = P(t, (rnd() - 0.5) * 0.8, 0);
        box(plainB, chx, chz, 0.28, 0.28, h + rh * 0.6, h + rh + 0.9, Math.atan2(uz, ux), rnd() < 0.6 ? BRICK : new THREE.Color('#b9b3a8'));
      }
    } else {
      const pts = []; for (let i = 0; i < n; i++) pts.push(new THREE.Vector2(p[i * 2], p[i * 2 + 1]));
      const tris = THREE.ShapeUtils.triangulateShape(pts, []);
      const fc = b.rc ? new THREE.Color(b.rc).multiplyScalar(1.1) : block ? new THREE.Color('#5d5f63') : rc.clone().lerp(new THREE.Color('#5d5f63'), 0.5);
      for (const [i0, i1, i2] of tris) {
        const A = [p[i0 * 2], h, p[i0 * 2 + 1]], B = [p[i1 * 2], h, p[i1 * 2 + 1]], C = [p[i2 * 2], h, p[i2 * 2 + 1]];
        const ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
        if (ny >= 0) tri(flatB, A, B, C, [A[0] / 4, A[2] / 4], [B[0] / 4, B[2] / 4], [C[0] / 4, C[2] / 4], fc);
        else tri(flatB, A, C, B, [A[0] / 4, A[2] / 4], [C[0] / 4, C[2] / 4], [B[0] / 4, B[2] / 4], fc);
      }
    }
  }
  // facade material: tint only the wall (mask R), glass keeps its colour and is glossy (mask G = roughness)
  const facadeMat = (map, mask) => {
    const m = new THREE.MeshStandardMaterial({ map, roughnessMap: mask, roughness: 1, metalness: 0, vertexColors: true });
    m.onBeforeCompile = sh => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>',
        'diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, texture2D(roughnessMap, vRoughnessMapUv).r);');
    };
    return m;
  };
  addMesh(houseB, facadeMat(facadeHouse, maskHouse), true);
  addMesh(woodB, facadeMat(facadeWood, maskHouse), true);
  if (custom.length) buildCustom();
  function buildCustom() {
    const tex = (w, h, draw, alpha) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (alpha) t.premultiplyAlpha = false; return t; };
    const garageT = tex(256, 256, (g, w, h) => { // brown sectional door, wood look, 4 panels
      g.fillStyle = '#6f4529'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${40 + Math.random() * 60},${20 + Math.random() * 30},10,0.25)`; g.fillRect(0, Math.random() * h, w, 1); }
      g.fillStyle = 'rgba(0,0,0,0.45)'; for (let i = 1; i < 4; i++) g.fillRect(0, i * h / 4 - 2, w, 4);
      g.strokeStyle = '#d8d5cd'; g.lineWidth = 8; g.strokeRect(0, 0, w, h);
    });
    const doorT = tex(128, 256, (g, w, h) => { // wooden door + glass sidelight on the right
      g.fillStyle = '#d8d5cd'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#7a4c2c'; g.fillRect(6, 6, w * 0.68, h - 6);
      for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(30,15,5,${Math.random() * 0.25})`; g.fillRect(6 + Math.random() * w * 0.68, 6, 1, h); }
      g.fillStyle = '#2b3138'; g.fillRect(w * 0.76, 10, w * 0.2, h - 14);
      g.fillStyle = '#c9c9c9'; g.fillRect(w * 0.6, h * 0.5, 4, 26);
    });
    const blockT = tex(256, 128, (g, w, h) => { // split-face graphite concrete blocks
      g.fillStyle = '#5d5d5c'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 3000; i++) { const v = 70 + Math.random() * 40; g.fillStyle = `rgb(${v},${v},${v - 2})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
      g.fillStyle = 'rgba(30,30,30,0.8)';
      for (let r = 0; r < 4; r++) { g.fillRect(0, r * h / 4, w, 3); for (let k = 0; k < 3; k++) g.fillRect((k + (r % 2) * 0.5) * w / 2.5, r * h / 4, 3, h / 4); }
    });
    const slatT = tex(64, 256, (g, w, h) => { // horizontal anthracite slats with gaps (see-through)
      g.clearRect(0, 0, w, h);
      for (let y = 0; y < h; y += 32) { g.fillStyle = '#3d4044'; g.fillRect(0, y, w, 22); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, y, w, 2); }
    }, true);
    slatT.wrapS = slatT.wrapT = THREE.RepeatWrapping; blockT.wrapS = blockT.wrapT = THREE.RepeatWrapping;
    const mats = {
      garage: new THREE.MeshStandardMaterial({ map: garageT, roughness: 0.6 }), door: new THREE.MeshStandardMaterial({ map: doorT, roughness: 0.5 }),
      block: new THREE.MeshStandardMaterial({ map: blockT, roughness: 0.95 }), slats: new THREE.MeshStandardMaterial({ map: slatT, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.4 }),
      white: new THREE.MeshStandardMaterial({ color: '#e9e7e2', roughness: 0.7 }), dark: new THREE.MeshStandardMaterial({ color: '#2f3134', roughness: 0.6 }),
      glass: new THREE.MeshStandardMaterial({ color: '#1d242b', roughness: 0.05, metalness: 0.3 }),
    };
    const put = (geo, mat, x, y, z, rotY) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = rotY; m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
    const boxUV = (w, h, d, ru, rv) => { const g = new THREE.BoxGeometry(w, h, d); if (ru) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * rv); } return g; };
    for (const { ov, p, n, cx, cz } of custom) {
      // nearest road point
      let best = null, bd = 1e9;
      for (const r of map.roads) { if (ov.street && r.n !== ov.street) continue; const q = r.p; for (let i = 0; i + 3 < q.length; i += 2) { const [d, x, z] = segDist(cx, cz, q[i], q[i + 1], q[i + 2], q[i + 3]); if (d < bd) { bd = d; const l = Math.hypot(q[i + 2] - q[i], q[i + 3] - q[i + 1]) || 1; best = { x, z, tx: (q[i + 2] - q[i]) / l, tz: (q[i + 3] - q[i + 1]) / l, w: r.w }; } } }
      if (!best) continue;
      // wall facing it: edge whose outward side looks at the road and whose middle is closest
      const sgn = area(p) > 0 ? 1 : -1; let wall = null, wd = 1e9;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[j * 2], z2 = p[j * 2 + 1], l = Math.hypot(x2 - x1, z2 - z1); if (l < 2) continue;
        const nx = sgn * (z2 - z1) / l, nz = -sgn * (x2 - x1) / l, mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
        if (nx * (best.x - mx) + nz * (best.z - mz) <= 0) continue;
        const d = Math.hypot(best.x - mx, best.z - mz); if (d < wd) { wd = d; wall = { mx, mz, nx, nz, l }; }
      }
      if (!wall) continue;
      const { mx, mz, nx, nz, l } = wall, lx = -nz, lz = nx; // viewer's left along the wall when facing the house from the road
      const rot = Math.atan2(nx, nz), at = (f, out) => [mx + lx * (l / 2 - f * l) + nx * out, mz + lz * (l / 2 - f * l) + nz * out];
      if (ov.garage != null) { const [x, z] = at(ov.garage, 0.04); put(new THREE.PlaneGeometry(2.6, 2.3), mats.garage, x, 1.15, z, rot); }
      if (ov.door != null) {
        const [x, z] = at(ov.door, 0.04); put(new THREE.PlaneGeometry(1.4, 2.25), mats.door, x, 1.125, z, rot);
        if (!doorSpot) { const [sx, sz] = at(ov.door, 2.6); doorSpot = [sx, sz, rot]; }
        if (ov.portico) { // two white columns and a small dark roof over the entrance
          for (const s of [-1, 1]) { const [px, pz] = at(ov.door + s * 1.05 / l, 1.4); put(new THREE.CylinderGeometry(0.14, 0.16, 2.75, 12), mats.white, px, 1.375, pz, 0); }
          const [rx, rz] = at(ov.door, 0.75); put(new THREE.BoxGeometry(2.7, 0.18, 1.6), mats.dark, rx, 2.84, rz, rot);
          put(new THREE.BoxGeometry(2.5, 0.12, 1.45), mats.white, rx, 2.72, rz, rot);
        }
      }
      if (ov.porthole != null) { const [x, z] = at(ov.porthole, 0.05); put(new THREE.CircleGeometry(0.3, 24), mats.glass, x, 1.55, z, rot); put(new THREE.RingGeometry(0.3, 0.38, 24), mats.white, x + nx * 0.005, 1.55, z + nz * 0.005, rot); }
      if (ov.fence) { // along the road edge, on the house side: block posts + slat panels on a block base, solid for the car
        const side = Math.sign((cx - best.x) * -best.tz + (cz - best.z) * best.tx) || 1, off = best.w / 2 + 1.3;
        const ox = best.x - best.tz * off * side, oz = best.z + best.tx * off * side, frot = Math.atan2(best.tx, best.tz) + Math.PI / 2;
        const P = s => [ox + best.tx * s, oz + best.tz * s], SP = 2.6;
        // gate: the fence bay in front of the garage (where the driveway meets the road)
        let gateS = null;
        if (ov.gate && ov.garage != null) { const [gx, gz] = at(ov.garage, 0); gateS = (gx - ox) * best.tx + (gz - oz) * best.tz; }
        for (let s = ov.fence[0]; s <= ov.fence[1] + 1e-6; s += SP) {
          const [px, pz] = P(s); put(boxUV(0.38, 1.6, 0.38, 0.4, 1.6), mats.block, px, 0.8, pz, frot);
          if (s + SP > ov.fence[1] + 1e-6) break;
          const [qx, qz] = P(s + SP / 2);
          if (gateS != null && Math.abs(s + SP / 2 - gateS) < SP / 2) put(boxUV(SP - 0.38, 1.5, 0.05, 1, 1.3), mats.slats, qx, 0.8, qz, frot); // sliding gate, no block base
          else { put(boxUV(SP - 0.38, 0.32, 0.3, 1, 0.32), mats.block, qx, 0.16, qz, frot); put(boxUV(SP - 0.38, 1.18, 0.04, 1, 1), mats.slats, qx, 0.92, qz, frot); }
          const [x1, z1] = P(s), [x2, z2] = P(s + SP), seg = [x1, z1, x2, z2]; forBox(x1, z1, x2, z2, c => c.segs.push(seg));
        }
      }
    }
  }
  addMesh(blockB, facadeMat(facadeBlock, maskBlock), true);
  addMesh(plainB, new THREE.MeshStandardMaterial({ map: plaster, vertexColors: true, roughness: 0.95 }), true);
  addMesh(roofB, new THREE.MeshStandardMaterial({ map: tiles, vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), true);
  addMesh(flatB, new THREE.MeshStandardMaterial({ map: plaster, vertexColors: true, roughness: 0.95 }), true);
  for (const [tile, rb] of roofPhoto) // the photo already holds sunlight: slightly darker so it isn't lit twice
    addMesh(rb, new THREE.MeshStandardMaterial({ map: tile ? tile.tex : tiles, color: new THREE.Color(0.86, 0.86, 0.86), roughness: 0.8, side: THREE.DoubleSide }), true);

  // ---------- query helpers ----------
  const roadAt = (x, z) => { // -> [roadIndex, dist-to-edge<0 inside] nearest
    const c = near(x, z); if (!c) return null;
    let best = null, bd = 1e9;
    for (const s of c.roads) { const d = segDist(x, z, s[0], s[1], s[2], s[3])[0] - s[4]; if (d < bd) { bd = d; best = s; } }
    return best ? { road: roadInfo[best[5]], d: bd } : null;
  };
  const inBuilding = (x, z) => { const c = near(x, z); return c && c.bld.some(b => inPoly(x, z, b.p)); };

  // ---------- trees & lamps ----------
  const trees = [];
  const tryTree = (x, z, minRoad = 2) => {
    if (!inside(x, z) || inBuilding(x, z)) return;
    const r = roadAt(x, z); if (r && r.d < minRoad) return;
    trees.push(x, z);
  };
  for (let i = 0; i < map.trees.length; i += 2) tryTree(map.trees[i], map.trees[i + 1], 0.5);
  if (!map.ortho) for (const a of map.areas) {
    const dens = { forest: 1 / 30, wood: 1 / 30, residential: 1 / 260, orchard: 1 / 40, cemetery: 1 / 90, park: 1 / 80, scrub: 1 / 60, allotments: 1 / 150, garden: 1 / 120 }[a.t];
    if (!dens) continue;
    const p = openRing(a.p); let x1 = 1e9, x2 = -1e9, z1 = 1e9, z2 = -1e9;
    for (let i = 0; i < p.length; i += 2) { x1 = Math.min(x1, p[i]); x2 = Math.max(x2, p[i]); z1 = Math.min(z1, p[i + 1]); z2 = Math.max(z2, p[i + 1]); }
    const cnt = Math.min(2500, Math.abs(area(p)) * dens);
    for (let k = 0; k < cnt; k++) { const x = x1 + rnd() * (x2 - x1), z = z1 + rnd() * (z2 - z1); if (inPoly(x, z, p)) tryTree(x, z); }
  }
  if (!map.ortho) for (const r of map.roads) if (r.t !== 'service' && r.t !== 'track') { // roadside trees, the Polish village classic
    const p = r.p;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz);
      for (let t = rnd() * 14; t < l; t += 11 + rnd() * 16) {
        if (rnd() < 0.45) continue;
        const s = rnd() < 0.5 ? 1 : -1, off = r.w / 2 + 3 + rnd() * 3;
        tryTree(p[i] + dx / l * t - dz / l * s * off, p[i + 1] + dz / l * t + dx / l * s * off, 2.5);
      }
    }
  }
  const MAXT = 14000; // performance cap: thin evenly
  if (trees.length / 2 > MAXT) { const k = trees.length / 2 / MAXT, t2 = []; for (let i = 0; i < MAXT; i++) { const j = Math.floor(i * k) * 2; t2.push(trees[j], trees[j + 1]); } trees.length = 0; trees.push(...t2); }
  const nT = trees.length / 2;
  // crown = ~44 leaf cards (alpha-tested quads) in an ellipsoid, normals pointing out from the centre -> soft, round shading
  const leafTex = canvasTex(256, (c, s) => {
    c.clearRect(0, 0, s, s);
    for (let i = 0; i < 170; i++) {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * s * 0.42, x = s / 2 + Math.cos(a) * r, y = s / 2 + Math.sin(a) * r;
      const v = 150 + Math.random() * 105 | 0;
      c.save(); c.translate(x, y); c.rotate(Math.random() * 6.283);
      c.fillStyle = `rgb(${v * 0.82 | 0},${v},${v * 0.6 | 0})`;
      c.beginPath(); c.ellipse(0, 0, 11 + Math.random() * 6, 5 + Math.random() * 3, 0, 0, 6.283); c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-10, 0); c.lineTo(10, 0); c.stroke();
      c.restore();
    }
  }, false, true);
  const cards = [];
  for (let k = 0; k < 44; k++) {
    const g = new THREE.PlaneGeometry(1.5, 1.5);
    g.rotateX(Math.random() * 6.283); g.rotateY(Math.random() * 6.283); g.rotateZ(Math.random() * 6.283);
    const u = Math.random(), v = Math.random(), th = 6.283 * u, ph = Math.acos(2 * v - 1), r = 0.62 * Math.cbrt(Math.random()) + 0.18;
    const cx = Math.sin(ph) * Math.cos(th) * r, cy = Math.cos(ph) * r * 0.85, cz = Math.sin(ph) * Math.sin(th) * r;
    g.translate(cx, cy, cz);
    const pos = g.attributes.position, nor = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) { const n = new THREE.Vector3(pos.getX(i), pos.getY(i) * 1.2, pos.getZ(i)).normalize(); nor.setXYZ(i, n.x, n.y, n.z); }
    cards.push(g);
  }
  const crown = mergeGeometries(cards);
  const crownMat = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
  // Instanced vegetation/lamps cut into 300 m chunks: each chunk is frustum-culled on its own (also by the sun's small
  // shadow box), and chunks past maxD from the camera are hidden by updateLOD (a 1 m bush 800 m away is under a pixel).
  const VCH = 300, lod = [];
  const instanced = (geo, mat, list, shadow, recv, maxD) => { // list: [x, z, matrix, colour or null]
    const groups = new Map();
    for (const it of list) { const k = Math.floor(it[0] / VCH) * 100003 + Math.floor(it[1] / VCH); let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(it); }
    for (const g of groups.values()) {
      const im = new THREE.InstancedMesh(geo, mat, g.length); let cx = 0, cz = 0;
      g.forEach((it, i) => { im.setMatrixAt(i, it[2]); if (it[3]) im.setColorAt(i, it[3]); cx += it[0] / g.length; cz += it[1] / g.length; });
      im.castShadow = shadow; im.receiveShadow = recv; scene.add(im);
      if (maxD) lod.push({ m: im, x: cx, z: cz, d2: (maxD + VCH) ** 2 });
    }
  };
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1, 6).translate(0, 0.5, 0), trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3b2c', roughness: 1 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), col = new THREE.Color();
  const GREENS = ['#4f7034', '#5b7d38', '#678a3a', '#446631', '#6f8a40', '#557535', '#7a8f45'];
  const trunkL = [], crownL = [];
  for (let i = 0; i < nT; i++) {
    const x = trees[i * 2], z = trees[i * 2 + 1], hgt = 6 + rnd() * 9, rad = 2.4 + rnd() * 2.8;
    m4.compose(ps.set(x, 0, z), q.identity(), sc.set(1 + hgt / 20, hgt * 0.5, 1 + hgt / 20)); trunkL.push([x, z, m4.clone(), null]);
    col.set(GREENS[(rnd() * GREENS.length) | 0]);
    for (let k = 0; k < 2; k++) {
      q.setFromAxisAngle(ps.set(0, 1, 0), rnd() * 6.28);
      const r2 = rad * (k ? 0.72 : 1);
      m4.compose(ps.set(x + (k ? (rnd() - 0.5) * 1.5 : 0), hgt * (k ? 0.85 : 0.6), z + (k ? (rnd() - 0.5) * 1.5 : 0)), q, sc.set(r2, r2 * 1.1, r2));
      crownL.push([x, z, m4.clone(), col.clone().multiplyScalar(0.85 + rnd() * 0.3)]);
    }
    const circ = [x, z, 0.35];
    forBox(x - 1, z - 1, x + 1, z + 1, c => c.circ.push(circ));
  }
  instanced(crown, crownMat, crownL, true, true, 2500);
  instanced(trunkGeo, trunkMat, trunkL, true, false, 1500);
  // bushes / hedges from the photo: low leaf clumps, no trunk, no collision (you can't see them as trees)
  const bush = [], BB = map.bushes || [];
  for (let i = 0; i < BB.length; i += 2) { const x = BB[i], z = BB[i + 1]; if (!inside(x, z) || inBuilding(x, z)) continue; const r = roadAt(x, z); if (r && r.d < 0.8) continue; bush.push(x, z); }
  const nB = Math.min(bush.length / 2, 12000), bushL = [];
  for (let i = 0; i < nB; i++) {
    const j = Math.floor(i * bush.length / 2 / nB) * 2, x = bush[j], z = bush[j + 1], rad = 0.9 + rnd() * 0.8, hgt = 0.7 + rnd() * 0.9;
    q.setFromAxisAngle(ps.set(0, 1, 0), rnd() * 6.28);
    m4.compose(ps.set(x, hgt * 0.55, z), q, sc.set(rad, hgt * 0.6, rad));
    bushL.push([x, z, m4.clone(), col.set(GREENS[(rnd() * GREENS.length) | 0]).multiplyScalar(0.75 + rnd() * 0.25).clone()]);
  }
  instanced(crown, crownMat, bushL, true, true, 800);

  const lamps = [];
  for (const r of map.roads) if (r.t === 'primary' || r.t === 'tertiary' || r.t === 'residential') {
    for (const p of clip(r.p)) for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz);
      for (let t = 10; t < l; t += r.t === 'residential' ? 45 : 35) {
        const off = r.w / 2 + 1.4, x = p[i] + dx / l * t - dz / l * off, z = p[i + 1] + dz / l * t + dx / l * off;
        if (!inBuilding(x, z)) lamps.push(x, z, Math.atan2(dz, dx));
      }
    }
  }
  const nL = lamps.length / 3;
  const poleG = mergeGeometries([new THREE.CylinderGeometry(0.07, 0.11, 7.5, 6).translate(0, 3.75, 0), new THREE.BoxGeometry(0.08, 0.08, 1.6).translate(0, 7.4, -0.8), new THREE.BoxGeometry(0.3, 0.12, 0.6).translate(0, 7.35, -1.5)]);
  const poleL = [];
  for (let i = 0; i < nL; i++) {
    const x = lamps[i * 3], z = lamps[i * 3 + 1];
    q.setFromAxisAngle(ps.set(0, 1, 0), -lamps[i * 3 + 2]);
    m4.compose(ps.set(x, 0, z), q, sc.set(1, 1, 1)); poleL.push([x, z, m4.clone(), null]);
    const circ = [x, z, 0.15]; forBox(x - 1, z - 1, x + 1, z + 1, c => c.circ.push(circ));
  }
  instanced(poleG, new THREE.MeshStandardMaterial({ color: '#8d9196', metalness: 0.6, roughness: 0.45 }), poleL, true, false, 1200);

  // ---------- spawn: ul. Łąkowa between no. 30 and 34 (player's choice), facing north ----------
  const SPAWN_AT = [49, 870];
  let spawn = { x: 0, z: 0, yaw: 0 }, sd = 1e9;
  for (const r of map.roads) if (r.t !== 'track') {
    const p = r.p;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [d, cx, cz] = segDist(SPAWN_AT[0], SPAWN_AT[1], p[i], p[i + 1], p[i + 2], p[i + 3]);
      if (d < sd) { sd = d; spawn = { x: cx, z: cz, yaw: Math.atan2(p[i + 2] - p[i], p[i + 3] - p[i + 1]) }; }
    }
  }
  if (Math.cos(spawn.yaw) > 0) spawn.yaw += Math.PI; // face north (-z), towards the village

  // ---------- minimap ----------
  const MM = 2; // metres per pixel
  const mm = document.createElement('canvas'); mm.width = Math.ceil(W / MM); mm.height = Math.ceil(H / MM);
  const mg = mm.getContext('2d');
  mg.fillStyle = '#1d2418'; mg.fillRect(0, 0, mm.width, mm.height);
  const mpath = (p, close) => { mg.beginPath(); for (let i = 0; i < p.length; i += 2) { const x = (p[i] - minX) / MM, y = (p[i + 1] - minZ) / MM; i ? mg.lineTo(x, y) : mg.moveTo(x, y); } if (close) mg.closePath(); };
  for (const a of areas) if (a.t === 'forest' || a.t === 'wood' || a.t === 'water') { mpath(a.p, true); mg.fillStyle = a.t === 'water' ? '#2c4a5c' : '#1a3016'; mg.fill(); }
  mg.fillStyle = '#4a4d52'; for (const b of map.buildings) { mpath(b.p, true); mg.fill(); }
  mg.lineCap = mg.lineJoin = 'round';
  for (const r of map.roads) { mpath(r.p); mg.strokeStyle = r.t === 'primary' ? '#f0c060' : r.t === 'track' ? '#6b6352' : '#d8d8d8'; mg.lineWidth = Math.max(2, r.w / MM); mg.stroke(); }
  for (const r of map.rail) { mpath(r); mg.strokeStyle = '#8a7f9a'; mg.lineWidth = 1.5; mg.setLineDash([4, 3]); mg.stroke(); mg.setLineDash([]); }

  const obsCache = { v: null };
  return {
    bounds: { minX, maxX, minZ, maxZ }, spawn, doorSpot, minimap: { canvas: mm, scale: MM, minX, minZ },
    surface(x, z) { const r = roadAt(x, z); if (!r || r.d > 0) return 'grass'; return r.road.t === 'track' || r.road.s === 'gravel' ? 'gravel' : 'asphalt'; },
    roadName(x, z) { const r = roadAt(x, z); return r && r.d < 12 ? r.road.n : ''; },
    nearestRoad(x, z) { // for car reset
      let best = null, bd = 1e9;
      for (const r of map.roads) { if (r.t === 'track') continue; const p = r.p; for (let i = 0; i + 3 < p.length; i += 2) { const [d, cx, cz] = segDist(x, z, p[i], p[i + 1], p[i + 2], p[i + 3]); if (d < bd) { bd = d; best = { x: cx, z: cz, yaw: Math.atan2(p[i + 2] - p[i], p[i + 3] - p[i + 1]) }; } } }
      return best;
    },
    // collision candidates around (x,z): wall segments and round obstacles
    obstacles(x, z, r) { // called 240x a second: the result is reused while the query covers the same grid cells
      const ix1 = Math.floor((x - r) / CELL), ix2 = Math.floor((x + r) / CELL), iz1 = Math.floor((z - r) / CELL), iz2 = Math.floor((z + r) / CELL);
      const o = obsCache;
      if (o.v && o.ix1 === ix1 && o.ix2 === ix2 && o.iz1 === iz1 && o.iz2 === iz2) return o.v;
      const segs = new Set(), circ = new Set();
      forBoxRead(x - r, z - r, x + r, z + r, c => { c.segs.forEach(s => segs.add(s)); c.circ.forEach(s => circ.add(s)); });
      Object.assign(o, { ix1, ix2, iz1, iz2, v: { segs, circ } });
      return o.v;
    },
    updateLOD(x, z) { for (const o of lod) o.m.visible = (o.x - x) ** 2 + (o.z - z) ** 2 < o.d2; },
    counts: { buildings: bi, trees: nT, lamps: nL }
  };
  function forBoxRead(x1, z1, x2, z2, fn) {
    for (let ix = Math.floor(x1 / CELL); ix <= Math.floor(x2 / CELL); ix++)
      for (let iz = Math.floor(z1 / CELL); iz <= Math.floor(z2 / CELL); iz++) { const c = grid.get(key(ix, iz)); if (c) fn(c); }
  }
}
