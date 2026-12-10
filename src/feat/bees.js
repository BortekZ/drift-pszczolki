// Złote pszczółki: 40 golden bees hidden at real spots of Pszczółki (collectibles, persisted in localStorage 'psz_bees'),
// a HUD counter + compass, and a giant straw skep (ul) on a field whose swarm chases you for 15 s when you crash into it.
// Draw calls: bees 2 (body+head merged, wings), glow 1, beams 1, sparks 1, hive 4, swarm 1.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// [name, x, z]: spots checked offline in the game: not in a building, >= 3 m from walls, no obstacle within 3 m,
// and reachable by car from a road (grid flood fill around buildings / fences / shop props). Order = save ids, never reorder.
const BEES = [
  ['ul. Łąkowa', 54, 800], ['ul. Łąkowa, środek', 85.6, 442.1], ['Kościół', 138, -60.5], ['Park przy kościele', 107.5, -4],
  ['Dworzec PKP', 395, -28], ['Koniec peronu 1', 445, -50], ['Urząd Gminy', 261.5, 100], ['Żabka', 170, 60],
  ['Koydo', -42, 55], ['Biedronka', -144, -28], ['OSP Pszczółki', -228, 95], ['Posterunek Policji', -286.5, 95],
  ['Szkoła Podstawowa', -686, 186], ['Przedszkole „Pszczółka Maja”', -621, 235], ['Stadion', -595.2, -76.9], ['PORD – tor', 970, -505],
  ['Orlen, Gdańska', -674.9, -641.8], ['Orlen, Tczewska', 518.2, 773.2], ['Przejazd kolejowy', 613, 86], ['Przejazd w Skowarczu', -884, -1272],
  ['Poczta', 267, -50], ['Hotel Bartnik', 179.5, 140], ['Lawendowy Dwór', -835, -700], ['ul. Miodowa', -1053, 195.4],
  ['ul. Nektarowa', -1290, 248], ['ul. Bartnicka', -1046, 71], ['ul. Przy Wiatraku', 708, 564], ['ul. Mennonicka', 474, 353],
  ['Stare Wierzby', 1471, 1100], ['ul. Widokowa', -1357, -51], ['ul. Polna', -1429, -832], ['ul. Rajska', 1003, -1285],
  ['ul. Cicha', 480, 1614], ['Nad Bielawą', -841, 971], ['Żwirownia', 180, -995], ['Pole za Boczną', 964, 223],
  ['Za stodołą', -565, 170], ['Stodoła na polu', 122, -445], ['Zagroda', -1683, 108], ['Sad', 1053, 1017],
];
const HIVE = [605, 439], HR = 3.0; // giant skep on the farmland between Mennonicka and Przy Wiatraku
const GOLD = '#ffd23a';

export async function init(ctx) {
  const { THREE, scene, camera, world } = ctx;
  const N = BEES.length, V3 = THREE.Vector3;
  for (const b of BEES) if (world.inBuilding(b[1], b[2])) { const r = world.nearestRoad(b[1], b[2]); if (r) { b[1] = r.x; b[2] = r.z; } } // safety net if the village changes

  // ---------------- state ----------------
  const done = new Uint8Array(N); let count = 0;
  try { for (const i of JSON.parse(localStorage.getItem('psz_bees') || '[]')) if (i >= 0 && i < N && !done[i]) { done[i] = 1; count++; } } catch { /* corrupt save: start fresh */ }
  const marker = i => ctx.mapMarkers.push({ x: BEES[i][1], z: BEES[i][2], color: GOLD, label: 'Pszczółka: ' + BEES[i][0] });
  for (let i = 0; i < N; i++) if (done[i]) marker(i); // only collected bees ever appear on the map
  const save = () => { const a = []; for (let i = 0; i < N; i++) if (done[i]) a.push(i); localStorage.setItem('psz_bees', JSON.stringify(a)); };

  const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };

  // ---------------- bee mesh (instanced) ----------------
  // stripes along the body: canvas top = uv.y 1 = head end
  const stripes = canvas(16, 256, (g, w, h) => {
    const B = [[0, .27, '#2a1d08'], [.27, .41, '#ffc21a'], [.41, .52, '#17110a'], [.52, .66, '#ffc21a'], [.66, .76, '#17110a'], [.76, .88, '#ffc21a'], [.88, 1, '#17110a']];
    for (const [a, b, c] of B) { g.fillStyle = c; g.fillRect(0, a * h, w, (b - a) * h + 1); }
  });
  const darkUV = g => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.04); return g; }; // tail band = black
  const body = new THREE.SphereGeometry(0.34, 22, 14); body.rotateX(Math.PI / 2); body.scale(0.95, 0.88, 1.5);
  const head = darkUV(new THREE.SphereGeometry(0.22, 14, 10)); head.translate(0, 0.05, 0.62);
  const sting = darkUV(new THREE.ConeGeometry(0.06, 0.22, 8)); sting.rotateX(-Math.PI / 2); sting.translate(0, 0, -0.6);
  const ant = s => { const g = darkUV(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 5)); g.translate(0, 0.21, 0); g.rotateX(0.75); g.rotateZ(s * 0.35); g.translate(s * 0.08, 0.18, 0.72); return g; };
  const eye = s => { const g = darkUV(new THREE.SphereGeometry(0.075, 8, 6)); g.translate(s * 0.15, 0.1, 0.72); return g; };
  const beeGeo = mergeGeometries([body, head, sting, ant(1), ant(-1), eye(1), eye(-1)]);
  const beeMat = new THREE.MeshStandardMaterial({ map: stripes, emissiveMap: stripes, emissive: '#ffae00', emissiveIntensity: 0.45, metalness: 0.45, roughness: 0.32 });
  const bees = new THREE.InstancedMesh(beeGeo, beeMat, N); bees.castShadow = true; bees.frustumCulled = false; bees.count = 0;
  const ws = new THREE.Shape(); ws.absellipse(0.4, 0, 0.42, 0.18, 0, Math.PI * 2);
  const wingGeo = new THREE.ShapeGeometry(ws, 10); wingGeo.rotateX(-Math.PI / 2); wingGeo.rotateY(0.4);
  const wingMat = new THREE.MeshStandardMaterial({ color: '#eaf6ff', transparent: true, opacity: 0.5, roughness: 0.15, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false });
  const wings = new THREE.InstancedMesh(wingGeo, wingMat, N * 2); wings.frustumCulled = false; wings.count = 0;

  // ---------------- glow (points, visible from ~150 m) and light beams (within 60 m) ----------------
  const glowTex = canvas(64, 64, (g, w) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,240,180,.85)'); r.addColorStop(0.45, 'rgba(255,190,40,.3)'); r.addColorStop(1, 'rgba(255,160,0,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
  const gPos = new Float32Array(N * 3), gCol = new Float32Array(N * 3);
  BEES.forEach((b, i) => gPos.set([b[1], 1.4, b[2]], i * 3));
  const glowGeo = new THREE.BufferGeometry(); glowGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3)); glowGeo.setAttribute('color', new THREE.BufferAttribute(gCol, 3));
  const glow = new THREE.Points(glowGeo, new THREE.PointsMaterial({ size: 6.5, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.frustumCulled = false; glow.renderOrder = 2;
  const beamTex = canvas(4, 128, (g, w, h) => { const r = g.createLinearGradient(0, 0, 0, h); r.addColorStop(0, '#000'); r.addColorStop(0.7, '#555'); r.addColorStop(1, '#fff'); g.fillStyle = r; g.fillRect(0, 0, w, h); });
  const beamGeo = new THREE.CylinderGeometry(0.28, 0.28, 28, 10, 1, true); beamGeo.translate(0, 14, 0);
  const beams = new THREE.InstancedMesh(beamGeo, new THREE.MeshBasicMaterial({ alphaMap: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), N);
  beams.frustumCulled = false; beams.count = 0; beams.setColorAt(0, new THREE.Color()); beams.renderOrder = 2;

  // ---------------- pickup sparks ----------------
  const SP = 90, sPos = new Float32Array(SP * 3), sCol = new Float32Array(SP * 3), sVel = new Float32Array(SP * 3), sLife = new Float32Array(SP);
  const sparkGeo = new THREE.BufferGeometry(); sparkGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3)); sparkGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: 0.45, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparks.frustumCulled = false; sparks.visible = false;
  let sparkT = 0;
  function burst(x, y, z) {
    for (let j = 0; j < SP; j++) {
      const a = Math.random() * 6.283, u = Math.random() * 2 - 1, s = 3 + Math.random() * 5, q = Math.sqrt(1 - u * u);
      sPos[j * 3] = x; sPos[j * 3 + 1] = y; sPos[j * 3 + 2] = z;
      sVel[j * 3] = Math.cos(a) * q * s; sVel[j * 3 + 1] = Math.abs(u) * s + 2; sVel[j * 3 + 2] = Math.sin(a) * q * s;
      sLife[j] = 0.8 + Math.random() * 0.7;
    }
    sparkT = 1.6; sparks.visible = true;
  }

  // ---------------- giant hive (ul) ----------------
  const [HX, HZ] = HIVE, road = world.nearestRoad(HX, HZ), hYaw = road ? Math.atan2(road.x - HX, road.z - HZ) : 0;
  const hive = new THREE.Group(); hive.position.set(HX, 0, HZ); hive.rotation.y = hYaw;
  const straw = canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#c8a050'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) { const y = Math.random() * h, x = Math.random() * w, l = 10 + Math.random() * 40; g.strokeStyle = `hsla(${38 + Math.random() * 10},${50 + Math.random() * 25}%,${35 + Math.random() * 35}%,.8)`; g.lineWidth = 1 + Math.random() * 1.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (Math.random() - 0.5) * 3); g.stroke(); }
    for (let r = 0; r < 8; r++) { g.fillStyle = 'rgba(70,45,10,.45)'; g.fillRect(0, r * 32 + 28, w, 4); } // binding between coils
  });
  straw.wrapS = straw.wrapT = THREE.RepeatWrapping; straw.repeat.set(6, 3);
  const prof = []; // classic skep: straight-ish sides, dome top, coil bulges
  for (let i = 0; i <= 48; i++) { const t = i / 48, y = 0.45 + t * 4.3; prof.push(new THREE.Vector2(Math.max(0.001, 2.45 * Math.pow(1 - Math.pow(t, 2.6), 0.55) + 0.07 * Math.abs(Math.sin(t * Math.PI * 12))), y)); }
  const skep = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), new THREE.MeshStandardMaterial({ map: straw, roughness: 0.95, color: '#e0c890' }));
  const board = new THREE.CylinderGeometry(2.9, 3.0, 0.45, 28); board.translate(0, 0.225, 0);
  const post = new THREE.BoxGeometry(0.14, 2.2, 0.14); post.translate(3.7, 1.1, 2.2);
  const signB = new THREE.BoxGeometry(1.9, 0.95, 0.08); signB.translate(3.7, 2.05, 2.2);
  const wood = new THREE.Mesh(mergeGeometries([board, post, signB]), new THREE.MeshStandardMaterial({ color: '#6b4a2c', roughness: 0.9 }));
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.5, 16, 0, Math.PI), new THREE.MeshStandardMaterial({ color: '#0d0905', roughness: 1 }));
  hole.position.set(0, 0.46, 2.46); hole.rotation.x = -0.12;
  const signTex = canvas(512, 256, (g, w, h) => {
    g.fillStyle = '#f2d24a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#1a1206'; g.lineWidth = 14; g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#1a1206'; g.textAlign = 'center'; g.font = '900 78px "Segoe UI", Arial, sans-serif'; g.fillText('UWAGA!', w / 2, 100);
    g.font = '800 50px "Segoe UI", Arial, sans-serif'; g.fillText('PSZCZOŁY NIE LUBIĄ', w / 2, 166); g.fillText('STŁUCZEK', w / 2, 220);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.85), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.7 }));
  sign.position.set(3.7, 2.05, 2.245);
  for (const m of [skep, wood]) { m.castShadow = m.receiveShadow = true; }
  hive.add(skep, wood, hole, sign); scene.add(hive);
  world.addCircle(HX, HZ, HR);
  world.addCircle(HX + 3.7 * Math.cos(hYaw) + 2.2 * Math.sin(hYaw), HZ - 3.7 * Math.sin(hYaw) + 2.2 * Math.cos(hYaw), 0.15); // sign post

  // ---------------- swarm ----------------
  const NS = ctx.LITE ? 70 : 120, IDLE = 18;
  const beeTex = canvas(64, 64, g => {
    g.fillStyle = 'rgba(235,245,255,.75)'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(32 + s * 11, 22, 12, 7, s * 0.5, 0, 7); g.fill(); }
    g.fillStyle = '#ffc21a'; g.beginPath(); g.ellipse(32, 36, 16, 11, 0, 0, 7); g.fill();
    g.fillStyle = '#17110a'; for (const x of [26, 36]) g.fillRect(x, 25, 5, 22); g.beginPath(); g.arc(48, 36, 6, 0, 7); g.fill();
  });
  const wPos = new Float32Array(NS * 3), wPh = new Float32Array(NS * 4);
  for (let j = 0; j < NS; j++) wPh.set([Math.random() * 6.283, 1.5 + Math.random() * 3.5, (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 2.5), Math.random() * 6.283], j * 4);
  const swarmGeo = new THREE.BufferGeometry(); swarmGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3)); swarmGeo.setDrawRange(0, IDLE);
  const swarm = new THREE.Points(swarmGeo, new THREE.PointsMaterial({ size: 0.42, map: beeTex, transparent: true, alphaTest: 0.35, depthWrite: false }));
  swarm.frustumCulled = false;
  const S = { st: 0, t: 0, x: HX, y: 3.6, z: HZ, inten: 0 }; // st: 0 = around the hive, 1 = chasing, 2 = flying home
  scene.add(bees, wings, glow, beams, sparks, swarm);

  // ---------------- HUD ----------------
  ctx.css(`
    #beehud { position: absolute; left: 22px; top: 100px; display: flex; align-items: center; gap: 7px; color: ${GOLD}; font-size: 17px; font-weight: 900; text-shadow: 0 1px 4px #000; }
    #beehud svg { filter: drop-shadow(0 1px 2px rgba(0,0,0,.8)); }
    #beearrow { display: flex; align-items: center; gap: 3px; font-size: 11px; font-weight: 700; color: #fff; opacity: .85; }
    #beearrow svg { transition: none; }
    #beename { font-size: 12px; font-weight: 700; color: #fff; opacity: 0; transition: opacity .5s; white-space: nowrap; }
    #beevig { position: fixed; inset: 0; pointer-events: none; opacity: 0; z-index: 4;
      background: radial-gradient(ellipse at center, rgba(255,200,0,0) 48%, rgba(255,190,0,.32) 78%, rgba(255,160,0,.8) 100%); }
    body.touch #beehud { top: 200px; }`);
  const hudEl = document.createElement('div'); hudEl.id = 'beehud';
  hudEl.innerHTML = `<svg width="28" height="24" viewBox="0 0 28 24"><ellipse cx="9" cy="7" rx="6" ry="4" fill="#eaf6ff" opacity=".85" transform="rotate(-25 9 7)"/><ellipse cx="17" cy="6" rx="6" ry="4" fill="#eaf6ff" opacity=".85" transform="rotate(20 17 6)"/>`
    + `<ellipse cx="14" cy="15" rx="10" ry="7" fill="${GOLD}"/><rect x="9" y="8.5" width="3" height="13" fill="#17110a"/><rect x="15" y="8.2" width="3" height="13.6" fill="#17110a"/><circle cx="24" cy="15" r="3.4" fill="#17110a"/><path d="M4 15 L0.5 15" stroke="#17110a" stroke-width="2"/></svg>`
    + `<span id="beecnt"></span><span id="beearrow"><svg width="16" height="16" viewBox="-8 -8 16 16"><path d="M0 -7 L5 5 L0 2.5 L-5 5 Z" fill="${GOLD}" stroke="#000" stroke-width=".8"/></svg><span></span></span><span id="beename"></span>`;
  ctx.hud.appendChild(hudEl);
  const cntEl = hudEl.querySelector('#beecnt'), arrEl = hudEl.querySelector('#beearrow'), arrSvg = arrEl.firstChild, arrTxt = arrEl.lastChild, nameEl = hudEl.querySelector('#beename');
  const vig = document.createElement('div'); vig.id = 'beevig'; ctx.hud.appendChild(vig);
  const setCount = () => { cntEl.textContent = `${count}/${N}`; };
  setCount();
  let nameT = 0, lastArrow = '';

  // ---------------- sound ----------------
  let au = null;
  function audioInit() {
    const A = ctx.audio; if (au || !A.ctx || !A.master) return;
    const ac = A.ctx;
    const voice = (freqs, am, bpF) => {
      const out = ac.createGain(); out.gain.value = 0;
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = bpF; bp.Q.value = 0.9;
      const amg = ac.createGain(); amg.gain.value = 0.6; bp.connect(amg); amg.connect(out);
      const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = am; lg.gain.value = 0.35; lfo.connect(lg); lg.connect(amg.gain); lfo.start();
      for (const f of freqs) {
        const o = ac.createOscillator(), vib = ac.createOscillator(), vg = ac.createGain(); o.type = 'sawtooth'; o.frequency.value = f;
        vib.frequency.value = 4 + Math.random() * 4; vg.gain.value = f * 0.025; vib.connect(vg); vg.connect(o.frequency); vib.start(); o.connect(bp); o.start();
      }
      out.connect(A.master); return out;
    };
    au = { near: voice([208, 213], 31, 750), swarm: voice([170, 186, 203, 229, 251], 23, 850) };
  }
  function ding(big) {
    const A = ctx.audio; if (!au || A.muted) return;
    const ac = A.ctx, t0 = ac.currentTime, notes = big ? [784, 988, 1175, 1568, 1976, 2349] : [1047, 1319, 1568];
    notes.forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = t0 + i * (big ? 0.11 : 0.07);
      o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.2, t + 0.012); g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      o.connect(g); g.connect(A.master); o.start(t); o.stop(t + 0.6);
    });
  }
  const gainTo = (node, v) => node.gain.setTargetAtTime(v, ctx.audio.ctx.currentTime, 0.08);

  // ---------------- collecting ----------------
  let kingT = 0;
  function collect(i) {
    if (done[i]) return;
    done[i] = 1; count++; save(); marker(i); setCount();
    const b = BEES[i]; burst(b[1], 1.4, b[2]); ding(false);
    const pts = Math.round(500 * (1 + (count - 1) / 10));
    ctx.addPoints(pts, `PSZCZÓŁKA ${count}/${N}  +${pts.toLocaleString('pl-PL')}`, GOLD);
    nameEl.textContent = b[0]; nameEl.style.opacity = 1; nameT = 4;
    if (count === N) kingT = 1.8; // let the pickup message show first
  }
  function king() {
    const car = ctx.car;
    ctx.addPoints(50000, null); localStorage.setItem('psz_gold', '1');
    ctx.flash('KRÓL PSZCZÓŁEK!  +50 000', GOLD); ding(true);
    ctx.fireworks.show(car.x + Math.sin(car.yaw) * 30, car.z + Math.cos(car.yaw) * 30, 16);
    nameEl.textContent = 'Złoty lakier odblokowany w garażu!'; nameEl.style.opacity = 1; nameT = 8;
  }

  function startSwarm() {
    if (S.st === 1) return;
    S.st = 1; S.t = 0; swarmGeo.setDrawRange(0, NS); swarm.visible = true;
    ctx.flash('RÓJ PSZCZÓŁ! UCIEKAJ!', GOLD);
  }
  ctx.on('crash', () => { const c = ctx.car; if (c && Math.hypot(c.x - HX, c.z - HZ) < HR + 3.6) startSwarm(); });
  // main.js only emits 'crash' outside drifts and from the last physics step, so also catch "touching the hive at speed"
  let prevSpd = 0;

  // ---------------- per frame ----------------
  const mB = new THREE.Matrix4(), mL = new THREE.Matrix4(), mW = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new V3(), one = new V3(1, 1, 1), mir = new V3(-1, 1, 1), up = new V3(0, 1, 0);
  const beamM = BEES.map(b => new THREE.Matrix4().makeTranslation(b[1], 0, b[2])), col = new THREE.Color(), dir = new V3();
  let T = 0;
  function update(dt) {
    T += dt; audioInit();
    const car = ctx.car; if (!car) return;
    const cam = camera.position, driving = ctx.mode === 'drive' && !ctx.pause;
    let k = 0, kb = 0, nearD = 1e9, nearI = -1;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      if (done[i]) { gCol[i3] = gCol[i3 + 1] = gCol[i3 + 2] = 0; continue; }
      const b = BEES[i], x = b[1], z = b[2];
      const d = Math.hypot(x - car.x, z - car.z);
      if (driving && d < 3.2) { collect(i); gCol[i3] = gCol[i3 + 1] = gCol[i3 + 2] = 0; continue; }
      if (d < nearD) { nearD = d; nearI = i; }
      const dc = Math.hypot(x - cam.x, z - cam.z);
      const gl = Math.min(1, Math.max(0, (190 - dc) / 40)) * Math.min(1, 0.25 + dc / 25); // far fade, and calmer up close
      gCol[i3] = gl; gCol[i3 + 1] = gl * 0.72; gCol[i3 + 2] = gl * 0.2;
      if (dc < 210) {
        const y = 1.35 + 0.22 * Math.sin(T * 2.1 + i), yaw = T * 0.9 + i * 1.7;
        p.set(x, y, z); q.setFromAxisAngle(up, yaw); mB.compose(p, q, one); bees.setMatrixAt(k, mB);
        const fl = 0.25 + 0.75 * Math.sin(T * 120 + i); // ~20 Hz wing beat
        mL.makeRotationZ(fl).setPosition(0.1, 0.27, 0.12); mW.multiplyMatrices(mB, mL); wings.setMatrixAt(k * 2, mW);
        mL.makeRotationZ(-fl).scale(mir).setPosition(-0.1, 0.27, 0.12); mW.multiplyMatrices(mB, mL); wings.setMatrixAt(k * 2 + 1, mW);
        k++;
        if (dc < 60) { const s = Math.min(1, (60 - dc) / 20) * Math.min(1, dc / 12) * 0.2; beams.setMatrixAt(kb, beamM[i]); beams.setColorAt(kb, col.setRGB(s, s * 0.78, s * 0.3)); kb++; }
      }
    }
    bees.count = k; wings.count = k * 2; beams.count = kb;
    if (k) { bees.instanceMatrix.needsUpdate = true; wings.instanceMatrix.needsUpdate = true; }
    if (kb) { beams.instanceMatrix.needsUpdate = true; beams.instanceColor.needsUpdate = true; }
    glowGeo.attributes.color.needsUpdate = true;

    // sparks
    if (sparkT > 0) {
      sparkT -= dt;
      for (let j = 0; j < SP; j++) {
        const j3 = j * 3; sLife[j] -= dt; const l = Math.max(0, Math.min(1, sLife[j] * 1.5));
        sVel[j3 + 1] -= 7 * dt; sPos[j3] += sVel[j3] * dt; sPos[j3 + 1] = Math.max(0.05, sPos[j3 + 1] + sVel[j3 + 1] * dt); sPos[j3 + 2] += sVel[j3 + 2] * dt;
        sCol[j3] = l; sCol[j3 + 1] = l * 0.8; sCol[j3 + 2] = l * 0.3;
      }
      sparkGeo.attributes.position.needsUpdate = sparkGeo.attributes.color.needsUpdate = true;
      if (sparkT <= 0) sparks.visible = false;
    }
    if (kingT > 0 && (kingT -= dt) <= 0) king();

    // swarm
    const dHive = Math.hypot(HX - cam.x, HZ - cam.z);
    { // distance from the hive to the car's centre line (the car collides as 3 circles along it, like car.js)
      const sn = Math.sin(car.yaw), cs = Math.cos(car.yaw), cr = car.model.width / 2 * 0.95, half = car.model.length / 2 - cr;
      const o = Math.max(-half, Math.min(half, (HX - car.x) * sn + (HZ - car.z) * cs));
      const dc = Math.hypot(HX - car.x - sn * o, HZ - car.z - cs * o);
      if (driving && dc < HR + cr + 0.35 && Math.max(prevSpd, car.speed) > 3) startSwarm();
    }
    prevSpd = car.speed;
    if (S.st === 1) {
      S.t += dt; const a = 1 - Math.exp(-dt * 2.6);
      S.x += (car.x - S.x) * a; S.y += (1.4 - S.y) * a; S.z += (car.z - S.z) * a;
      if (S.t > 15) { S.st = 2; if (ctx.mode === 'drive') ctx.flash('Rój odpuścił…', '#ffe9a0'); }
    } else if (S.st === 2) {
      const a = 1 - Math.exp(-dt * 0.9);
      S.x += (HX - S.x) * a; S.y += (3.6 - S.y) * a; S.z += (HZ - S.z) * a;
      if (Math.hypot(HX - S.x, HZ - S.z) < 2) { S.st = 0; swarmGeo.setDrawRange(0, IDLE); }
    }
    S.inten += ((S.st === 1 ? 1 : 0) - S.inten) * (1 - Math.exp(-dt * 2.5));
    swarm.visible = S.st !== 0 || dHive < 260;
    if (swarm.visible) {
      const n = S.st ? NS : IDLE, spread = S.st === 1 ? 1 : 1.5, fast = S.st === 1 ? 1.8 : 1;
      for (let j = 0; j < n; j++) {
        const j4 = j * 4, a = wPh[j4] + T * wPh[j4 + 2] * fast, r = wPh[j4 + 1] * spread;
        wPos[j * 3] = S.x + Math.cos(a) * r + Math.sin(T * 7 + j) * 0.25;
        wPos[j * 3 + 1] = Math.max(0.3, S.y + Math.sin(T * 1.7 * fast + wPh[j4 + 3]) * 1.3 + Math.sin(T * 11 + j) * 0.12);
        wPos[j * 3 + 2] = S.z + Math.sin(a) * r + Math.cos(T * 6 + j) * 0.25;
      }
      swarmGeo.attributes.position.needsUpdate = true;
    }
    vig.style.opacity = S.inten > 0.01 ? (S.inten * (0.75 + 0.25 * Math.sin(T * 9))).toFixed(3) : '0';

    // sound
    if (au) {
      const live = ctx.mode === 'drive' && !ctx.audio.muted;
      const nb = nearD < 30 ? 0.06 * (1 - nearD / 30) ** 2 : 0;
      const dS = Math.hypot(S.x - car.x, S.z - car.z), dh = Math.hypot(HX - car.x, HZ - car.z);
      const sw = S.inten * 0.4 * Math.max(0.25, 1 - dS / 40) + (S.st === 0 && dh < 45 ? 0.08 * (1 - dh / 45) : 0);
      gainTo(au.near, live ? nb : 0); gainTo(au.swarm, live ? sw : 0);
    }

    // HUD: compass to the nearest uncollected bee within 400 m
    if (nameT > 0 && (nameT -= dt) <= 0) nameEl.style.opacity = 0;
    let key = '';
    if (nearI >= 0 && nearD < 400 && ctx.mode === 'drive') {
      camera.getWorldDirection(dir);
      const b = BEES[nearI], rel = Math.atan2(b[1] - car.x, b[2] - car.z) - Math.atan2(dir.x, dir.z);
      const deg = Math.round(-rel * 180 / Math.PI / 3) * 3; // screen clockwise; 3° steps keep DOM writes rare
      key = deg + '|' + Math.round(nearD / 10);
      if (key !== lastArrow) { arrSvg.style.transform = `rotate(${deg}deg)`; arrTxt.textContent = `${Math.round(nearD / 10) * 10} m`; }
    }
    if (key !== lastArrow) { arrEl.style.display = key ? '' : 'none'; lastArrow = key; }
  }

  return { update, _dbg: { BEES, done, collect, startSwarm, S, get count() { return count; } } };
}
