// Cars: Sketchfab models (normalised, wheels cut out of the mesh) + tyre-model drift physics.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Triangles grouped into islands (welded by position) for one non-indexed geometry.
function islands(g) {
  const a = g.attributes.position, n = a.count, keys = new Map(), vid = new Int32Array(n);
  for (let i = 0; i < n; i++) { const k = Math.round(a.getX(i) * 4000) + ',' + Math.round(a.getY(i) * 4000) + ',' + Math.round(a.getZ(i) * 4000); let id = keys.get(k); if (id === undefined) { id = keys.size; keys.set(k, id); } vid[i] = id; }
  const par = Array.from({ length: keys.size }, (_, i) => i), find = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (let t = 0; t < n / 3; t++) for (let j = 1; j < 3; j++) { const r = find(vid[t * 3 + j]), r0 = find(vid[t * 3]); if (r !== r0) par[r] = r0; }
  const out = new Map();
  for (let t = 0; t < n / 3; t++) {
    const r = find(vid[t * 3]); let c = out.get(r); if (!c) out.set(r, c = { tris: [], box: new THREE.Box3() });
    c.tris.push(t); for (let j = 0; j < 3; j++) c.box.expandByPoint(new THREE.Vector3(a.getX(t * 3 + j), a.getY(t * 3 + j), a.getZ(t * 3 + j)));
  }
  return [...out.values()];
}
function dropTris(g, drop) { // returns a copy of non-indexed g without the given triangle set
  const n = g.attributes.position.count / 3, keep = []; for (let t = 0; t < n; t++) if (!drop.has(t)) keep.push(t);
  const out = new THREE.BufferGeometry();
  for (const name in g.attributes) {
    const s = g.attributes[name], k = s.itemSize, arr = new Float32Array(keep.length * 3 * k);
    keep.forEach((t, i) => { for (let j = 0; j < 3; j++) for (let c = 0; c < k; c++) arr[(i * 3 + j) * k + c] = s.getComponent(t * 3 + j, c); });
    out.setAttribute(name, new THREE.BufferAttribute(arr, k));
  }
  return out;
}
// The only downloadable Tipo hatch is the 2021 facelift ("FIAT" letters on the grille). The user's car is 2016-2020:
// remove the letter islands from the front grille and mount a copy of the round tailgate badge instead.
function preFaceliftTipo(info) {
  const front = info.length / 2, rear = -info.length / 2, badge = [];
  let grilleZ = -1e9;
  for (const mesh of [...info.body.children]) {
    const g = mesh.geometry; g.computeBoundingBox(); const b = g.boundingBox, c = b.getCenter(new THREE.Vector3());
    if (mesh.material.name === 'chrome' && c.z > front - 0.4 && c.y > 0.55 && c.y < 0.8 && Math.abs(c.x) < 0.1) {
      const drop = new Set();
      for (const isl of islands(g)) {
        const s = isl.box.getSize(new THREE.Vector3()), ic = isl.box.getCenter(new THREE.Vector3());
        if (s.x < 0.12 && s.y < 0.09 && Math.abs(ic.x) < 0.24) { isl.tris.forEach(t => drop.add(t)); grilleZ = Math.max(grilleZ, isl.box.max.z); }
      }
      if (drop.size) mesh.geometry = dropTris(g, drop);
    }
    if (c.z < rear + 0.3 && Math.abs(c.x) < 0.03 && b.max.x - b.min.x < 0.12 && b.max.y - b.min.y < 0.12 && c.y > 0.8) badge.push(mesh);
  }
  if (grilleZ < -1e8 || !badge.length) return;
  const bb = new THREE.Box3(); badge.forEach(m => bb.union(m.geometry.boundingBox));
  const bc = bb.getCenter(new THREE.Vector3());
  for (const m of badge) {
    const g = m.geometry.clone();
    g.translate(-bc.x, -bc.y, -bc.z); g.rotateY(Math.PI); g.scale(1.25, 1.25, 1.25); g.translate(0, 0.66, grilleZ + 0.005);
    info.body.add(new THREE.Mesh(g, m.material));
  }
}

// len = real length in metres; flip = model's nose points to -Z after auto-orientation.
export const CARS = [
  { id: 'm4_comp', name: 'BMW M4 Competition', sub: 'G82 · 2021', file: 'cars/m4_comp.glb', len: 4.79, hp: 510, nm: 650, kg: 1725, red: 7200, by: 'Ricy', lic: 'CC BY-NC 4.0', uid: 'd3f07b471d9f4a2c9a2acf79d88a3645' },
  { id: 'm4_g82_adro', name: 'BMW M4 Adro', sub: 'G82 widebody', file: 'cars/m4_g82_adro.glb', len: 4.85, hp: 560, nm: 700, kg: 1700, red: 7200, by: 'vecarz', lic: 'CC BY 4.0', uid: 'bdea1df6c22e4efd9b01a52034789fd7' },
  { id: 'm3_e92', name: 'BMW M3 E92', sub: 'V8 · stance', file: 'cars/m3_e92_stance.glb', len: 4.62, hp: 420, nm: 420, kg: 1580, red: 8300, by: 'Black Snow', lic: 'CC BY 4.0', uid: 'c35a14d811b042d792a6da69381f7f80' },
  { id: 'm3_e46', name: 'BMW M3 E46 GTR', sub: 'street', file: 'cars/m3_e46_gtr.glb', len: 4.49, hp: 400, nm: 420, kg: 1420, red: 8000, by: 'ALEX.KA', lic: 'CC BY-NC 4.0', uid: '7f060f9d44b74c34a5184399a6cfc6d7' },
  { id: 'lexus', name: 'Lexus IS300', sub: 'XE10 · 2JZ turbo', file: 'cars/lexus_is300.glb', len: 4.4, flip: true, hp: 450, nm: 560, kg: 1430, red: 7000, by: 'BlackHorn860', lic: 'Sketchfab Free Standard', uid: '281a547f226543d680e4f27ae0304278' },
  { id: 'supra', name: 'Toyota Supra', sub: 'A80 · 1993', file: 'cars/supra_a80.glb', len: 4.52, hp: 600, nm: 720, kg: 1510, red: 7000, by: 'Lexyc16', lic: 'CC BY-NC 4.0', uid: 'dd897d7823784bc5893c183c1328e8cb' },
  { id: 'tipo', name: 'Fiat Tipo', sub: 'hatchback · czarny', file: 'cars/fiat_tipo_hatch.glb', len: 4.37, hp: 95, nm: 127, kg: 1230, red: 6500, cyl: 4, paint: ['#0b0c0e', 'body'],
    mats: { glass: 'glass', d_glass: 'glass', r_glass: 'glass', o_glass: 'glass', milk_glass: 'light', white_led: 'light', black: 'black', black_matt: 'black', black_shiny: 'gloss', tire_mat1: 'tire', interior: 'black', chrome: 'chrome', silver: 'silver', silver_d: 'silver', coper: 'silver', brakes1: 'silver', taillight: 'red', plate: 'white', material: 'black' },
    fix: preFaceliftTipo, by: 'Nieve5677', lic: 'CC BY 4.0', uid: '081d8260be844b8d90d45a9c87e05b05' },
  { id: 'polo', name: 'VW Polo', sub: '6C 1.2 TSI · biały', file: 'cars/vw_polo.glb', len: 3.97, flip: true, hp: 90, nm: 160, kg: 1110, red: 6200, cyl: 4, paint: ['#f1f1ee', 'primary', 'primary.001'], by: 'BHP3D', lic: 'CC BY 4.0', uid: 'bab77902c638427bb85e68b6762a481f' },
  { id: 'troc', name: 'VW T-Roc', sub: '1.5 TSI · 2022', file: 'cars/vw_troc.glb', len: 4.24, hp: 150, nm: 250, kg: 1360, red: 6200, cyl: 4, paint: ['#141b2b', 'body', 'body_b'],
    mats: { glass: 'glass', d_glass: 'glass', r_glass: 'glass', glass_bump1: 'glass', glass_bump2: 'glass', d_glass_0: 'glass', lights_glass: 'glass', black: 'black', black_matt: 'black', black_shiny: 'gloss', tire_mat3: 'tire', interior: 'black', chrome: 'chrome', chrome_bump: 'chrome', silver: 'silver', silver_d: 'silver', brakes1: 'silver', d_red: 'red', r_lights: 'red', lights: 'light', logo: 'chrome', plate: 'white', material: 'black', material_22: 'black' },
    by: 'Nieve5677', lic: 'CC BY 4.0', uid: '017bc0c8e99242cb8b3aa18d1a0f77e6' },
  { id: 'sharan', name: 'VW Sharan', sub: '7M 1.9 TDI · 2006 (bryła Alhambry 7M)', file: 'cars/vw_sharan.glb', len: 4.63, hp: 115, nm: 285, kg: 1720, red: 4600, cyl: 4, paint: ['#0b0c0e', 'body'], by: 'BloxBloger', lic: 'CC BY-NC 4.0', uid: '84760bbdd8394d00808821bbc3ee98a1' },
  { id: 's15', name: 'Nissan Silvia S15', sub: 'LBWK Super Silhouette', file: 'cars/silvia_s15_lb.glb', len: 4.45, hp: 430, nm: 480, kg: 1260, red: 8000, by: 'kevin (ケビン)', lic: 'CC BY 4.0', uid: 'faa3ea6d43f14cec93eda98963bf9a5f' },
].filter(c => c.lic !== 'Sketchfab Free Standard' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)); // that licence forbids putting the model file online
export const OVERRIDES = JSON.parse(localStorage.getItem('psz_car_fix') || '{}'); // { id: {flip, rotY} } set from the garage

const loader = new GLTFLoader();
const cache = {};

// Load, orient (nose +Z, wheels on y=0), scale to real length, cut 4 wheels out of the meshes.
export async function loadCarModel(cfg, envMap) {
  if (cache[cfg.id]) return cache[cfg.id];
  const gltf = await loader.loadAsync(cfg.file);
  const root = gltf.scene; root.updateMatrixWorld(true);
  // repaint: cfg.paint = [colour, ...paint material names]; cfg.mats = name -> preset for untextured models
  const PRESET = {
    glass: { color: '#0a0d10', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.55 }, black: { color: '#0d0d0e', roughness: 0.7, metalness: 0 },
    gloss: { color: '#050505', roughness: 0.15, metalness: 0 }, tire: { color: '#141414', roughness: 0.9, metalness: 0 }, chrome: { color: '#d8d8d8', roughness: 0.08, metalness: 1 },
    silver: { color: '#a7a9ac', roughness: 0.3, metalness: 0.9 }, red: { color: '#9b0d0d', roughness: 0.2, metalness: 0, emissive: '#300000' },
    light: { color: '#ffffff', roughness: 0.05, metalness: 0.2, emissive: '#555555' }, white: { color: '#eeeeee', roughness: 0.5, metalness: 0 },
  };
  root.traverse(o => {
    if (!o.isMesh) return;
    for (const mt of Array.isArray(o.material) ? o.material : [o.material]) {
      if (cfg.paint && cfg.paint.includes(mt.name)) { mt.color.set(cfg.paint[0]); mt.map = null; mt.metalness = 0.6; mt.roughness = 0.25; if ('clearcoat' in mt) mt.clearcoat = 1; mt.needsUpdate = true; }
      const pr = cfg.mats && PRESET[cfg.mats[mt.name]];
      if (pr) { for (const [k, v] of Object.entries(pr)) { if (k === 'color' || k === 'emissive') mt[k].set(v); else mt[k] = v; } mt.needsUpdate = true; }
    }
  });
  // gather triangles in model space (drop flat ground/shadow planes)
  const parts = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    g.computeBoundingBox();
    const s = g.boundingBox.getSize(new THREE.Vector3());
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    parts.push({ g, mat: mats[0], ext: Math.max(s.x, s.z), foot: s.x * s.z, flat: s.y < 0.01 * Math.max(s.x, s.z) });
  });
  // when the paint material is known, the painted body defines the car: drop anything not inside it
  if (cfg.paint) {
    const ref = new THREE.Box3();
    parts.forEach(p => { if (cfg.paint.includes(p.mat && p.mat.name)) ref.union(p.g.boundingBox); });
    if (!ref.isEmpty()) {
      const rs = ref.getSize(new THREE.Vector3()); ref.expandByVector(rs.clone().multiplyScalar(0.06)).expandByScalar(0.0001);
      const c = new THREE.Vector3();
      for (let i = parts.length - 1; i >= 0; i--) { const b = parts[i].g.boundingBox; if (!ref.containsPoint(b.getCenter(c)) || b.max.x - b.min.x > rs.x * 1.15 || b.max.z - b.min.z > rs.z * 1.15) parts.splice(i, 1); }
    }
  }
  // drop showroom backdrops (may be several meshes): the top group whose extent jumps >1.8x above the rest
  const ex = parts.map(p => p.ext).sort((a, b) => b - a);
  let cut = Infinity;
  for (let i = 1; i < Math.min(ex.length, 1 + Math.ceil(ex.length * 0.25)); i++) if (ex[i - 1] > 1.8 * ex[i]) { cut = ex[i] * 1.8; break; }
  const bodyFoot = Math.max(...parts.filter(p => p.ext <= cut).map(p => p.foot));
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    if (p.ext > cut || (p.flat && p.foot > 0.3 * bodyFoot)) parts.splice(i, 1);
  }
  const box = new THREE.Box3(); parts.forEach(p => box.union(p.g.boundingBox));
  const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const fix = OVERRIDES[cfg.id] || {};
  const m = new THREE.Matrix4().makeTranslation(-ctr.x, -box.min.y, -ctr.z);
  let rotY = size.x > size.z ? Math.PI / 2 : 0;
  if (cfg.flip) rotY += Math.PI;
  if (fix.flip) rotY += Math.PI;
  const scale = cfg.len / Math.max(size.x, size.z);
  m.premultiply(new THREE.Matrix4().makeRotationY(rotY)).premultiply(new THREE.Matrix4().makeScale(scale, scale, scale));
  parts.forEach(p => { p.g.applyMatrix4(m); p.g.computeBoundingBox(); });
  const B = new THREE.Box3(); parts.forEach(p => B.union(p.g.boundingBox));
  const width = B.max.x - B.min.x, length = B.max.z - B.min.z, height = B.max.y;

  // wheel detection: lowest-point profile along the car, per side, in the outer third of the width.
  // A tyre shows up as a circular dip; skirts/bumpers sit between/outside the axles.
  const BIN = 0.015, nb = Math.ceil(length / BIN) + 2, prof = [new Float32Array(nb).fill(1e9), new Float32Array(nb).fill(1e9)];
  const each = fn => { for (const p of parts) { const a = p.g.attributes.position; for (let i = 0; i < a.count; i++) fn(a.getX(i), a.getY(i), a.getZ(i)); } };
  each((x, y, z) => { if (Math.abs(x) < width * 0.22) return; const b = Math.floor((z - B.min.z) / BIN), s = x > 0 ? 1 : 0; if (y < prof[s][b]) prof[s][b] = y; });
  for (const pr of prof) { // fill empty bins (sparse meshes) by linear interpolation
    let last = -1;
    for (let b = 0; b < nb; b++) if (pr[b] < 1e8) { if (last >= 0) for (let k = last + 1; k < b; k++) pr[k] = pr[last] + (pr[b] - pr[last]) * (k - last) / (b - last); last = b; }
  }
  const zOf = b => B.min.z + (b + 0.5) * BIN;
  let ok = true;
  const wheels = [0, 1, 2, 3].map(k => {
    const s = k & 1, front = k >= 2, pr = prof[s];
    let b0 = -1, y0 = 1e9;
    for (let b = 0; b < nb; b++) { const z = zOf(b), f = Math.abs(z) / length; if ((z > 0) === front && f > 0.12 && f < 0.42 && pr[b] < y0) { y0 = pr[b]; b0 = b; } }
    if (b0 < 0) { ok = false; return { k, cz: (front ? 1 : -1) * length * 0.3, y0: 0, R: 0.33, front, left: !!s }; }
    // chord of the tyre outline at height h above its lowest point: centre = chord midpoint, R = (c^2 + h^2) / 2h
    const chord = h => {
      let a = b0, b = b0;
      while (a > 0 && pr[a - 1] < y0 + h) a--;
      while (b < nb - 1 && pr[b + 1] < y0 + h) b++;
      const ia = a > 0 ? (y0 + h - pr[a]) / ((pr[a - 1] - pr[a]) || 1) : 0, ib = b < nb - 1 ? (y0 + h - pr[b]) / ((pr[b + 1] - pr[b]) || 1) : 0;
      const za = zOf(a) - Math.max(0, Math.min(1, ia)) * BIN, zb = zOf(b) + Math.max(0, Math.min(1, ib)) * BIN;
      return [(za + zb) / 2, (zb - za) / 2];
    };
    const [z1, c1] = chord(0.1), [z2, c2] = chord(0.2);
    const cz = (z1 + z2) / 2, R1 = (c1 * c1 + 0.01) / 0.2, R2 = (c2 * c2 + 0.04) / 0.4;
    const R = Math.abs(R1 - R2) < 0.06 ? (R1 + R2) / 2 : Math.min(R1, R2);
    return { k, cz, y0, R, front, left: !!s };
  });
  const ground = wheels.reduce((a, w) => a + w.y0, 0) / 4;
  parts.forEach(p => p.g.translate(0, -ground, 0));

  // connected components (welded by position): tyres are almost always separate mesh islands
  const comps = [];
  for (const p of parts) {
    const a = p.g.attributes.position, n = a.count, keys = new Map(), vid = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const k = ((Math.round(a.getX(i) * 2000) + 16384) * 32768 + (Math.round(a.getY(i) * 2000) + 16384)) * 32768 + (Math.round(a.getZ(i) * 2000) + 16384);
      let id = keys.get(k); if (id === undefined) { id = keys.size; keys.set(k, id); } vid[i] = id;
    }
    const par = new Int32Array(keys.size); for (let i = 0; i < par.length; i++) par[i] = i;
    const find = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    for (let t = 0; t < n / 3; t++) { const r0 = find(vid[t * 3]); for (let j = 1; j < 3; j++) { const r = find(vid[t * 3 + j]); if (r !== r0) par[r] = r0; } }
    const map = new Map(); p.triComp = new Int32Array(n / 3);
    for (let t = 0; t < n / 3; t++) {
      const r = find(vid[t * 3]); let c = map.get(r);
      if (!c) { c = { idx: comps.length, part: p, x1: 1e9, x2: -1e9, y1: 1e9, y2: -1e9, z1: 1e9, z2: -1e9, wheel: -1 }; map.set(r, c); comps.push(c); }
      p.triComp[t] = c.idx;
      for (let j = 0; j < 3; j++) { const x = a.getX(t * 3 + j), y = a.getY(t * 3 + j), z = a.getZ(t * 3 + j); c.x1 = Math.min(c.x1, x); c.x2 = Math.max(c.x2, x); c.y1 = Math.min(c.y1, y); c.y2 = Math.max(c.y2, y); c.z1 = Math.min(c.z1, z); c.z2 = Math.max(c.z2, z); }
    }
  }
  // tyre = round island touching the ground near each wheel guess; it gives the exact hub and radius
  for (const w of wheels) {
    let best = null;
    for (const c of comps) {
      const dy = c.y2 - c.y1, dz = c.z2 - c.z1, dx = c.x2 - c.x1, cx = (c.x1 + c.x2) / 2, cz = (c.z1 + c.z2) / 2;
      if (dy < 0.44 || dy > 1.0 || Math.abs(dz / dy - 1) > 0.15 || dx > 0.6 * dy || c.y1 > 0.12) continue;
      if ((cx > 0) !== w.left || Math.abs(cx) < width * 0.2 || Math.abs(cz - w.cz) > 0.4) continue;
      if (!best || dy > best.y2 - best.y1) best = c;
    }
    if (best) {
      w.tyre = best; w.cz = (best.z1 + best.z2) / 2; w.cy = (best.y1 + best.y2) / 2; w.Rw = ((best.y2 - best.y1) + (best.z2 - best.z1)) / 4;
      w.xo = w.left ? best.x2 : best.x1; w.xi = w.left ? best.x1 : best.x2;
      // some models come with the front wheels already steered: the tyre's long axis in x-z gives that angle
      const a = best.part.g.attributes.position, tc = best.part.triComp; let n = 0, mx = 0, mz = 0, sxx = 0, szz = 0, sxz = 0;
      for (let k = 0; k < tc.length; k++) if (tc[k] === best.idx) for (let j = 0; j < 3; j++) { const x = a.getX(k * 3 + j), z = a.getZ(k * 3 + j); n++; mx += x; mz += z; sxx += x * x; szz += z * z; sxz += x * z; }
      mx /= n; mz /= n; sxx = sxx / n - mx * mx; szz = szz / n - mz * mz; sxz = sxz / n - mx * mz;
      const toe = 0.5 * Math.atan2(2 * sxz, szz - sxx);
      w.toe = Math.abs(toe) > 0.03 ? toe : 0;
    } else { // fallback: chord estimate + triangle carving
      w.Rw = THREE.MathUtils.clamp(w.R, 0.29, 0.37); w.cy = w.y0 - ground + w.Rw;
      let x1 = 1e9, x2 = -1e9;
      each((x, y, z) => { if ((x > 0) === w.left && Math.abs(x) > width * 0.22 && Math.abs(z - w.cz) < w.Rw * 0.5 && y < w.Rw * 0.35) { x1 = Math.min(x1, x); x2 = Math.max(x2, x); } });
      if (x1 > x2) { ok = false; x1 = x2 = (w.left ? 1 : -1) * width * 0.4; }
      w.xo = w.left ? x2 : x1; w.xi = w.left ? x1 : x2;
    }
  }
  // a pre-steered axle has its hubs swung fore/aft around the kingpins: put both back on the axle line
  for (const [l, r] of [[wheels[2], wheels[3]], [wheels[0], wheels[1]]]) if ((l.toe || r.toe) && l.tyre && r.tyre) l.czStraight = r.czStraight = (l.cz + r.cz) / 2;
  // islands inside a found tyre (rim, spokes, nuts, discs) spin with it
  wheels.forEach((w, i) => {
    if (!w.tyre) return;
    const t = w.tyre, inner = 0.15, outer = 0.08; // brake discs sit inboard; deep-dish rims (M4 Adro) poke a few cm past the tyre face
    const xa = Math.min(t.x1, t.x2) - (w.left ? inner : outer), xb = Math.max(t.x1, t.x2) + (w.left ? outer : inner);
    for (const c of comps) {
      if (c.wheel >= 0) continue;
      if (!(c.x1 > xa && c.x2 < xb && c.y1 > t.y1 - 0.02 && c.y2 < t.y2 + 0.02 && c.z1 > t.z1 - 0.02 && c.z2 < t.z2 + 0.02)) continue;
      // the box test passes arch liners/flares in the box corners: every vertex must also lie inside the tyre circle
      const a = c.part.g.attributes.position, tc = c.part.triComp, lim = (w.Rw * 1.03) ** 2; let inside = true;
      for (let k = 0; k < tc.length && inside; k++) if (tc[k] === c.idx) for (let j = 0; j < 3; j++) { const v = k * 3 + j; if ((a.getY(v) - w.cy) ** 2 + (a.getZ(v) - w.cz) ** 2 > lim) { inside = false; break; } }
      if (inside) c.wheel = i;
    }
  });
  let R = THREE.MathUtils.clamp(wheels.reduce((a, w) => a + w.Rw, 0) / 4, 0.28, 0.42);
  const wheelbase = (wheels[2].cz + wheels[3].cz - wheels[0].cz - wheels[1].cz) / 2;
  if (wheelbase < 2.1 || wheelbase > 3.3 || Math.abs(wheels[2].cz - wheels[3].cz) > 0.1 || Math.abs(wheels[0].cz - wheels[1].cz) > 0.1) ok = false;

  const car = new THREE.Group(), body = new THREE.Group(); car.add(body);
  { // soft contact shadow (sun shadows alone leave the car looking like it floats)
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    const gr = x.createRadialGradient(64, 64, 10, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.25, length * 1.15), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.08; car.add(sh);
  }
  const wheelObjs = wheels.map(w => {
    const steer = new THREE.Group(), spin = new THREE.Group();
    const cx = (w.xo + w.xi) / 2;
    steer.position.set(cx, w.cy, w.czStraight ?? w.cz); steer.add(spin); car.add(steer);
    return { ...w, cx, steer, spin };
  });
  const v = new THREE.Vector3();
  for (const p of parts) {
    const a = p.g.attributes.position, n = a.count / 3;
    const keep = [], wsets = wheelObjs.map(() => []);
    for (let t = 0; t < n; t++) {
      let mx = 0, my = 0, mz = 0;
      for (let j = 0; j < 3; j++) { mx += a.getX(t * 3 + j); my += a.getY(t * 3 + j); mz += a.getZ(t * 3 + j); }
      mx /= 3; my /= 3; mz /= 3;
      let hit = comps[p.triComp[t]].wheel;
      if (ok && hit < 0) wheelObjs.forEach((w, i) => {
        if (w.tyre) return; // found tyres take whole islands only
        const xa = Math.min(w.xo, w.xi) - 0.03, xb = Math.max(w.xo, w.xi) + 0.03;
        if (mx > xa && mx < xb && Math.hypot(my - w.cy, mz - w.cz) < w.Rw * 1.04) hit = i;
      });
      if (!ok) hit = -1;
      (hit < 0 ? keep : wsets[hit]).push(t);
    }
    const sub = (tris, off, toe = 0) => {
      if (!tris.length) return null;
      const g = new THREE.BufferGeometry();
      for (const name in p.g.attributes) {
        const src = p.g.attributes[name], isz = src.itemSize, arr = new Float32Array(tris.length * 3 * isz);
        tris.forEach((t, i) => { for (let j = 0; j < 3; j++) for (let c = 0; c < isz; c++) arr[(i * 3 + j) * isz + c] = src.getComponent(t * 3 + j, c); });
        g.setAttribute(name, new THREE.BufferAttribute(arr, isz));
      }
      if (off) g.translate(-off.x, -off.y, -off.z);
      if (off && toe) g.rotateY(-toe); // straighten a pre-steered wheel so it spins about the real axle
      return g;
    };
    const mat = p.mat;
    if (mat && 'envMapIntensity' in mat) { mat.envMap = envMap; mat.envMapIntensity = 1.2; }
    const kg = sub(keep); if (kg) { const mesh = new THREE.Mesh(kg, mat); mesh.castShadow = true; body.add(mesh); }
    wsets.forEach((tris, i) => {
      const w = wheelObjs[i], g = sub(tris, v.set(w.cx, w.cy, w.cz), w.toe || 0);
      if (g) { const mesh = new THREE.Mesh(g, mat); mesh.castShadow = true; w.spin.add(mesh); }
    });
  }
  const info = { group: car, body, wheels: wheelObjs, R, width, length, height, wheelbase: ok ? wheelbase : length * 0.6, track: ok ? Math.abs(wheelObjs[1].cx - wheelObjs[0].cx) : width * 0.85, wheelsOk: ok, front: wheels[2].cz, rear: wheels[0].cz };
  if (cfg.fix) cfg.fix(info);
  cache[cfg.id] = info;
  return info;
}

// ---------------- physics ----------------
const G = 9.81;
const GEARS = [3.55, 2.2, 1.55, 1.2, 0.98, 0.8], FINAL = 3.73, REV = 3.4;
const SURF = { asphalt: { mu: 1.08, drag: 0 }, gravel: { mu: 0.72, drag: 120 }, grass: { mu: 0.62, drag: 260 } };
// normalised combined-slip curve: rises to 1 at s=1, settles to ~0.8 when sliding
const KP = 0.09, AP = Math.tan(THREE.MathUtils.degToRad(7.5)); // peak longitudinal slip ratio, peak slip angle
const DRIFT_DAMP = 1.8; // drift-mode slide-rate damping (1/s)
const FUN = 1.6; // arcade power boost: real figures felt sluggish on a keyboard
const curve = s => s < 1 ? Math.sin(s * Math.PI / 2) : 0.8 + 0.2 * Math.exp(-(s - 1) * 1.6);

export class Car {
  constructor(cfg, model) {
    this.cfg = cfg; this.model = model;
    this.m = cfg.kg; this.L = model.wheelbase; this.T = model.track; this.R = model.R;
    this.a = this.L * 0.49; this.b = this.L - this.a; this.h = 0.48;
    this.I = this.m * (model.length ** 2 + model.width ** 2) / 12 * 0.78;
    this.lock = THREE.MathUtils.degToRad(48);
    this.tune = { power: 1, grip: 1, steer: 1, brake: 1, mass: 1 }; // garage upgrades (multipliers, read live)
    this.env = { grip: 1 }; // weather
    this.reset(0, 0, 0);
  }
  reset(x, z, yaw) {
    Object.assign(this, { x, z, yaw, vx: 0, vz: 0, r: 0, steer: 0, gear: 1, rpm: 900, shiftT: 0, wF: [0, 0], wR: 0, ax: 0, ay: 0, slip: [0, 0, 0, 0], spinA: [0, 0, 0, 0], reverse: false, hitV: 0, skR: 0, driftT: 0, vhPrev: undefined });
    this.surf = ['asphalt', 'asphalt', 'asphalt', 'asphalt'];
  }
  torque(rpm) { const t = rpm / this.cfg.red; return this.cfg.nm * FUN * Math.max(0.35, (0.55 + 0.9 * t - 0.75 * t * t) / 0.82); }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get fwd() { return Math.sin(this.yaw) * this.vx + Math.cos(this.yaw) * this.vz; }
  get lat() { return Math.cos(this.yaw) * this.vx - Math.sin(this.yaw) * this.vz; }
  get driftAngle() { const s = this.speed; return s < 3 ? 0 : Math.atan2(this.lat, Math.abs(this.fwd)); }

  // inp: {throttle, brake, steer(-1..1, +left), handbrake}
  step(dt, inp, world) {
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
    let u = sn * this.vx + cs * this.vz, v = cs * this.vx - sn * this.vz; // local: forward, left
    const spd = Math.hypot(u, v);
    const tn = this.tune, kPow = tn.power ?? 1, kBrk = tn.brake ?? 1, kSt = tn.steer ?? 1, kMu = (tn.grip ?? 1) * (this.env.grip ?? 1);
    const m = this.m * (tn.mass ?? 1), Iz = this.I * (tn.mass ?? 1);

    // reverse / gear logic for brake key: only when (nearly) stopped, not in a slow-forward big-angle slide
    if (inp.brake > 0 && spd < 1.5 && u < 0.8 && !this.reverse && inp.throttle === 0) this.reverse = true;
    if (this.reverse && (inp.throttle > 0 || u > 1.5)) this.reverse = false;
    // arcade: the brake pedal wins over the throttle while rolling forward (W+S = brake, no drive torque)
    const brakeWins = !this.reverse && inp.brake > 0 && u > 0.5;
    const thr = this.reverse ? inp.brake : brakeWins ? 0 : inp.throttle;
    const brk = this.reverse ? (u < -0.5 ? inp.throttle : 0) : inp.brake;

    // steering: input + automatic counter-steer toward the front axle's travel direction
    const vfx = v + this.r * this.a, align = spd > 2 ? Math.atan2(vfx, Math.max(Math.abs(u), 0.5)) * Math.sign(u || 1) : 0;
    // input adds a slip angle on top of the counter-steer: big lock when slow, ~14° beyond the travel line at speed
    const lock = this.lock * kSt, inputLock = Math.max(Math.max(0.14, 0.3 - spd * 0.004) * kSt, lock * (1 - spd / 15)); // less extra lock at speed: full A/D at 80+ no longer spins
    const target = THREE.MathUtils.clamp(align + inp.steer * inputLock, -lock, lock);
    const rate = Math.abs(inp.steer) > 0.05 ? 7 : 10;
    this.steer += THREE.MathUtils.clamp(target - this.steer, -rate * dt, rate * dt);
    const d = this.steer;

    // engine & gearbox (automatic)
    const ratio = (this.reverse ? -REV : GEARS[this.gear - 1]) * FINAL;
    const wheelRpm = Math.abs(this.wR * ratio) * 60 / (2 * Math.PI);
    const roadRpm = Math.max(wheelRpm, Math.abs(u / this.R * ratio) * 60 / (2 * Math.PI)); // locked/handbraked wheels must not force a downshift
    if (!this.reverse && this.shiftT <= 0) {
      const groundRpm = Math.abs(u / this.R * ratio) * 60 / (2 * Math.PI);
      // upshift only if the next gear still has revs at road speed (no 1<->2 hunting on wheelspin)
      if (wheelRpm > this.cfg.red * 0.94 && this.gear < GEARS.length && thr > 0.1 && groundRpm * GEARS[this.gear] / GEARS[this.gear - 1] > this.cfg.red * 0.6) { this.gear++; this.shiftT = 0.18; }
      else if (this.gear > 1 && Math.abs(v) < spd * 0.35 + 1 && roadRpm * GEARS[this.gear - 2] / GEARS[this.gear - 1] < this.cfg.red * 0.82 && roadRpm < this.cfg.red * 0.5) { this.gear--; this.shiftT = 0.12; }
    }
    this.shiftT -= dt;
    const clutchRpm = 900 + thr * 3600 * (1 - Math.min(1, wheelRpm / 2500)); // launch: clutch slips
    const rpm = Math.max(900, wheelRpm, this.gear === 1 || this.reverse ? clutchRpm : 0);
    this.rpm += (rpm - this.rpm) * Math.min(1, dt * 18);
    let Te = 0;
    if (this.shiftT > 0) Te = 0;
    else if (wheelRpm > this.cfg.red) Te = -this.cfg.nm * 0.2; // limiter
    else Te = thr > 0 ? this.torque(this.rpm) * thr * kPow : -this.cfg.nm * 0.12 * (this.rpm / this.cfg.red);
    if (wheelRpm < 50 && thr === 0) Te = 0;
    let Tdrive = Te * ratio * 0.88;
    // light traction control: straight & no steering -> keep wheelspin small; steering/handbrake/sliding lets it loose
    // steering alone must not break the rear loose (W+A just turns); handbrake or an existing >17° slide lets it drift
    // drift mode starts with the handbrake and ends once the car is straight again for 0.6 s
    const slide = Math.abs(Math.atan2(v, Math.abs(u) + 0.5));
    if ((inp.handbrake && spd > 4) || (slide > 0.3 && spd > 8)) this.driftT = 0.6; // handbrake or a real power slide
    else if (slide < 0.14 || spd < 4) this.driftT = (this.driftT || 0) - dt;
    const loose = inp.handbrake ? 1 : this.driftT > 0 ? Math.min(1, Math.max(0, slide - 0.15) * 4 + 0.3) : 0;
    // grip mode keeps rear wheelspin under the peak so the tyres still have side grip left for cornering
    if (loose > 0) { const skTarget = 1.2 + loose * 6; this.tcK = 1; if (Te > 0 && this.skR > skTarget) Tdrive *= THREE.MathUtils.clamp(1 - (this.skR - skTarget) * 0.35, 0.2, 1); }
    else if (Te > 0) { // integrating TC: cuts torque until the rear stops spinning past ~0.7 of peak slip
      this.tcK = THREE.MathUtils.clamp((this.tcK ?? 1) + ((this.skMin ?? 0) > 0.7 ? -dt * 10 * (this.skMin - 0.7) : dt * 2.5), 0.05, 1);
      Tdrive *= this.tcK;
    }

    // loads with weight transfer (uses last step's accelerations)
    const h = this.h, L = this.L, T = this.T;
    const Ff = m * G * this.b / L - m * this.ax * h / L, Fr = m * G * this.a / L + m * this.ax * h / L;
    const latT = m * this.ay * h / T; // +ay = left accel -> load on right wheels
    const Fz = [Fr / 2 + latT * 0.55, Fr / 2 - latT * 0.55, Ff / 2 + latT * 0.45, Ff / 2 - latT * 0.45].map(f => Math.max(80, f)); // RR, RL, FR, FL
    const pos = [[-T / 2, -this.b], [T / 2, -this.b], [-T / 2, this.a], [T / 2, this.a]]; // [x(left+), z(fwd)]

    let Fx = 0, Fzl = 0, Tq = 0, rearFx = 0, rearK = 0, skSum = 0, skMin = 1e9, rearWu = 0, rearDen = 0, rearSa = 0;
    for (let i = 0; i < 4; i++) {
      const [px, pz] = pos[i], front = i >= 2;
      const wvx = v + this.r * pz, wvz = u - this.r * px; // wheel velocity in car frame (left, fwd)
      const td = Math.tan(d), dl = front ? Math.atan(L * td / Math.max(0.3, L - px * td)) : 0, sd = Math.sin(dl), cd = Math.cos(dl); // Ackermann: inner wheel turns more
      const wu = wvx * sd + wvz * cd, wv = wvx * cd - wvz * sd; // along wheel / sideways
      const surf = SURF[this.surf[i]] || SURF.asphalt;
      const w = front ? this.wF[i - 2] : this.wR;
      const den = Math.max(Math.abs(wu), 3);
      const kappa = (w * this.R - wu) / den;
      const tanA = wv / den;
      const sk = kappa / KP, sa = tanA / AP, s = Math.hypot(sk, sa);
      const mu = kMu * surf.mu * Fz[i] * (i < 2 ? (this.driftT > 0 || inp.handbrake ? 1.0 : 1.15) : 1.04); // grip mode: stable rear; drift mode (after handbrake): loose rear
      // force direction uses capped wheelspin so a spinning rear still holds a share of side grip (drift stays controllable)
      const skc = THREE.MathUtils.clamp(sk, -2.5, 2.5), sc = Math.hypot(skc, sa);
      let fx = 0, fy = 0;
      if (s > 1e-4) { const F = mu * curve(s); fx = F * skc / sc; fy = -F * sa / sc; }
      if (brk > 0 && fx * wu < 0) fx *= 1 + (kBrk - 1) * 0.5; // brake upgrade (arcade): braking is grip-limited, so the upgrade adds braking grip
      this.slip[i] = s;
      // dFx/d(omega), for the implicit wheel-speed update below
      const kw = mu * (Math.PI / 2) * Math.max(0.15, Math.cos(Math.min(s, 1) * Math.PI / 2)) / KP * this.R / den;
      // back to car frame
      const cfx = fx * sd + fy * cd, cfz = fx * cd - fy * sd;
      Fx += cfx; Fzl += cfz;
      Tq += pz * cfx - px * cfz;
      if (front) {
        // free-rolling front wheel: implicit tyre feedback (stable), then brakes (cannot reverse the wheel)
        const Iw = 1.4, tb = brk * 2600 * kBrk;
        let wn = this.wF[i - 2] - dt / Iw * fx * this.R / (1 + dt * this.R * kw / Iw);
        wn = this.brakeWheel(wn, tb / Iw * dt, wu, den, sa);
        this.wF[i - 2] = wn;
      } else { rearFx += fx; rearK += kw; skSum += sk; skMin = Math.min(skMin, sk); rearWu += wu / 2; rearDen += den / 2; rearSa = Math.max(rearSa, Math.abs(sa)); }
    }
    // rear axle (locked diff) driven by engine
    {
      const Ieff = 2.4 + 0.25 * ratio * ratio * (this.shiftT > 0 ? 0 : 1);
      let wn = this.wR + dt / Ieff * (Tdrive - rearFx * this.R) / (1 + dt * this.R * rearK / Ieff);
      if (inp.handbrake) wn -= Math.sign(wn) * Math.min(Math.abs(wn), 6000 / Ieff * dt); // handbrake locks, no ABS
      wn = this.brakeWheel(wn, brk * 1600 * 2 * kBrk / Ieff * dt, rearWu, rearDen, rearSa);
      this.wR = wn;
      this.skR = skSum / 2; this.skMin = skMin; // locked axle in a turn: one wheel always slips a bit, only both slipping is wheelspin
    }
    // resistances
    const drag = 0.43 * spd, roll = 14 + (SURF[this.surf[0]].drag + SURF[this.surf[2]].drag) / 2;
    if (spd > 0.01) { Fx -= v / spd * (drag * spd + roll * Math.min(1, spd)); Fzl -= u / spd * (drag * spd + roll * Math.min(1, spd)); }
    // integrate in world frame
    const wfx = sn * Fzl + cs * Fx, wfz = cs * Fzl - sn * Fx;
    this.vx += wfx / m * dt; this.vz += wfz / m * dt;
    if (this.driftT > 0 && thr > 0 && spd > 5) { // drift momentum (Drift Hunters feel): on throttle the slide keeps its speed
      const k = G * 0.09 * thr * dt / spd; this.vx += this.vx * k; this.vz += this.vz * k;
    }
    // drift assist (keyboard-friendly, like Drift Hunters): past ~35° of slide, pull the nose back toward travel
    if (spd > 5 && u > 0) {
      const beta = Math.atan2(v, u), lim = 0.85, ex = Math.abs(beta) - lim; // allow ~50° before pulling back
      if (ex > 0) Tq += Math.sign(beta) * ex * 12 * Iz; // beta>0: travelling left of the nose -> yaw left
    }
    // drift mode: damp how fast the slide angle changes, so the nose follows the travel line smoothly instead of swinging
    const vh = Math.atan2(this.vx, this.vz);
    if (this.driftT > 0 && spd > 5 && this.vhPrev !== undefined) Tq -= (this.r - Math.atan2(Math.sin(vh - this.vhPrev), Math.cos(vh - this.vhPrev)) / dt) * DRIFT_DAMP * Iz;
    this.vhPrev = vh;
    this.r += Tq / Iz * dt;
    if (spd < 0.3 && thr === 0) { this.r *= 0.9; this.vx *= 0.96; this.vz *= 0.96; }
    this.yaw += this.r * dt;
    this.x += this.vx * dt; this.z += this.vz * dt;
    const k = Math.min(1, dt * 8);
    this.ax += (Fzl / m - this.ax) * k; this.ay += (Fx / m - this.ay) * k;
    for (let i = 0; i < 4; i++) this.spinA[i] += (i < 2 ? this.wR : this.wF[i - 2]) * dt;
    this.collide(world);
  }

  // footbrake: slow wheel speed wn by up to dw; ABS keeps a rolling wheel near peak slip instead of locking it.
  // No ABS in a slide (|sa| > 1.5): a locked wheel scrubs a sideways slide fastest.
  brakeWheel(wn, dw, wu, den, sa) {
    if (dw <= 0) return wn;
    const b = wn - Math.sign(wn) * Math.min(Math.abs(wn), dw);
    if (Math.abs(sa) > 1.5 || Math.abs(wu) < 3) return b;
    const lim = (wu - Math.sign(wu) * KP * 0.9 * den) / this.R;
    return wu > 0 ? Math.max(b, Math.min(wn, lim)) : Math.min(b, Math.max(wn, lim));
  }

  collide(world) {
    if (!world) return;
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), m = this.m * (this.tune.mass ?? 1), Iz = this.I * (this.tune.mass ?? 1);
    const len = this.model.length, wd = this.model.width, r = wd / 2 * 0.95;
    const offs = [-(len / 2 - r), 0, len / 2 - r];
    const { segs, circ } = world.obstacles(this.x, this.z, len);
    this.hitV = 0;
    for (const o of offs) {
      let cx = this.x + sn * o, cz = this.z + cs * o;
      const solve = (nx, nz, pen, px, pz) => {
        this.x += nx * pen; this.z += nz * pen; cx += nx * pen; cz += nz * pen;
        const rx = px - this.x, rz = pz - this.z;
        const c = rz * nx - rx * nz; // (p x n)_y
        const vpx = this.vx + this.r * rz, vpz = this.vz - this.r * rx;
        const vn = vpx * nx + vpz * nz;
        if (vn >= 0) return;
        const j = -(1.25 * vn) / (1 / m + c * c / Iz);
        this.vx += j * nx / m; this.vz += j * nz / m; this.r += c * j / Iz;
        const tx = -nz, tz = nx, vt = vpx * tx + vpz * tz, jt = THREE.MathUtils.clamp(-vt * m * 0.5, -0.3 * j, 0.3 * j);
        this.vx += jt * tx / m; this.vz += jt * tz / m;
        this.hitV = Math.max(this.hitV, -vn);
      };
      for (const s of segs) {
        const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz || 1;
        let t = ((cx - s[0]) * dx + (cz - s[1]) * dz) / l2; t = Math.max(0, Math.min(1, t));
        const px = s[0] + dx * t, pz = s[1] + dz * t, ddx = cx - px, ddz = cz - pz, dist = Math.hypot(ddx, ddz);
        if (dist < r && dist > 1e-6) solve(ddx / dist, ddz / dist, r - dist, px, pz);
      }
      for (const c of circ) {
        const ddx = cx - c[0], ddz = cz - c[1], dist = Math.hypot(ddx, ddz);
        if (dist < r + c[2] && dist > 1e-6) solve(ddx / dist, ddz / dist, r + c[2] - dist, c[0] + ddx / dist * c[2], c[1] + ddz / dist * c[2]);
      }
    }
  }

  sync() { // physics -> visuals
    const md = this.model;
    md.group.position.set(this.x, 0.045, this.z); // road surface sits 4 cm above the terrain
    md.group.rotation.y = this.yaw;
    md.body.rotation.z = THREE.MathUtils.clamp(-this.ay * 0.006, -0.05, 0.05);
    md.body.rotation.x = THREE.MathUtils.clamp(-this.ax * 0.005, -0.035, 0.035);
    for (const w of md.wheels) {
      const i = w.front ? (w.left ? 3 : 2) : (w.left ? 1 : 0);
      const td = Math.tan(this.steer), px = (w.left ? 1 : -1) * this.T / 2;
      w.steer.rotation.y = w.front ? Math.atan(this.L * td / Math.max(0.3, this.L - px * td)) : 0;
      w.spin.rotation.x = this.spinA[i];
    }
  }
  wheelWorld(i) { // contact point of wheel i (0 RR,1 RL,2 FR,3 FL)
    const cache = this.wheelOf || (this.wheelOf = []), wh = cache[i] || (cache[i] = this.model.wheels.find(w => (w.front ? (w.left ? 3 : 2) : (w.left ? 1 : 0)) === i));
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
    return [this.x + cs * wh.cx + sn * wh.cz, this.z - sn * wh.cx + cs * wh.cz];
  }
}
