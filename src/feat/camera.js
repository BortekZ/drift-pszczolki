// Camera features: P = photo mode (free camera, filters, PNG export), V = replay of the last 20 s with TV-style cameras,
// K = cinematic drive cameras (bumper, wheel, drone, side tracking). Photo mode and replay set ctx.pause and own the camera
// through ctx.camOverride; leaving them restores the live car state exactly.

const HZ = 30, N = 20 * HZ, S = 19; // ring buffer: 20 s at 30 Hz, S floats per sample
// sample layout: 0 x, 1 z, 2 yaw, 3 steer, 4-7 spinA, 8 ax, 9 ay, 10 vx, 11 vz, 12 r, 13 rpm, 14-17 slip, 18 gear
const FILTERS = [['normalny', 'none'], ['czarno-biały', 'grayscale(1) contrast(1.12)'],
  ['vintage', 'sepia(.6) saturate(.85) contrast(1.05) brightness(1.06)'], ['kontrast', 'contrast(1.38) saturate(1.3)']];
const NAMES = { tv: 'Kamera TV', chase: 'Pościgowa nisko', heli: 'Helikopter', wheel: 'Przy kole', side: 'Boczna', drone: 'Dron', bumper: 'Zderzak' };
const REPLAY_SHOTS = ['tv', 'chase', 'tv', 'heli', 'wheel', 'tv', 'side', 'drone', 'tv', 'bumper'];
const CINE = ['bumper', 'wheel', 'drone', 'side'];

export async function init(ctx) {
  const { THREE, camera, renderer } = ctx, cvs = renderer.domElement, keys = ctx.keys;
  ctx.help.push(['P', 'tryb foto'], ['V', 'powtórka ostatnich 20 s'], ['K', 'kamera filmowa']);

  // ---------------- UI ----------------
  ctx.css(`
  body.cam-clean > :not(canvas):not(.cam-ui) { visibility: hidden !important; }
  .cam-ui { position: fixed; z-index: 15; font-family: 'Segoe UI', system-ui, sans-serif; color: #fff; }
  #camPhoto { right: 22px; top: 50%; transform: translateY(-50%); width: 250px; padding: 16px; border-radius: 12px; background: rgba(10,12,16,.72); backdrop-filter: blur(6px); }
  #camPhoto h3 { margin: 0 0 10px; font-size: 20px; font-weight: 900; font-style: italic; letter-spacing: 1px; }
  #camPhoto label { font-size: 12px; opacity: .8; display: flex; justify-content: space-between; }
  #camPhoto input { width: 100%; margin: 4px 0 12px; accent-color: #ff4d2e; }
  .camF { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin: 4px 0 14px; }
  .camF button, #camShot, .camR button { font: 600 12px 'Segoe UI', system-ui, sans-serif; color: #fff; padding: 7px 6px; border-radius: 7px; cursor: pointer; background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.22); }
  .camF button.sel { border-color: #ff4d2e; background: rgba(255,77,46,.3); }
  #camShot { width: 100%; font-size: 17px; font-weight: 900; font-style: italic; padding: 12px; background: #ff4d2e; border: 0; box-shadow: 0 4px 20px rgba(255,77,46,.4); }
  #camShot:hover { background: #ff6a4f; }
  #camPhoto p { font-size: 11px; line-height: 1.55; opacity: .7; margin: 12px 0 0; }
  #camToast { margin-top: 8px; font-size: 13px; color: #9dff7a; min-height: 18px; text-align: center; }
  #camFlash { inset: 0; background: #fff; opacity: 0; pointer-events: none; z-index: 16; }
  #camFlash.go { animation: camflash .45s ease-out; } @keyframes camflash { 0% { opacity: .9; } 100% { opacity: 0; } }
  #camRep { inset: 0; pointer-events: none; }
  #camRep .t { position: absolute; left: 26px; top: calc(9vh + 14px); font-size: 30px; font-weight: 900; font-style: italic; letter-spacing: 2px; text-shadow: 0 2px 10px #000; }
  #camRep .t i { display: inline-block; width: 16px; height: 16px; border-radius: 50%; background: #ff3b30; margin-right: 10px; vertical-align: 3px; animation: camblink 1s steps(2) infinite; }
  @keyframes camblink { 50% { opacity: 0; } }
  #camRep .s { position: absolute; left: 28px; top: calc(9vh + 56px); font-size: 14px; opacity: .85; text-shadow: 0 1px 4px #000; }
  #camRep .b { position: absolute; left: 50%; bottom: calc(9vh + 14px); transform: translateX(-50%); width: min(640px, 70vw); text-align: center; }
  #camRep .bar { height: 6px; background: rgba(255,255,255,.22); border-radius: 3px; overflow: hidden; margin-bottom: 10px; }
  #camRep .bar div { height: 100%; width: 0; background: linear-gradient(90deg, #ff4d2e, #ffcf3a); }
  #camRep .h { font-size: 12px; opacity: .75; text-shadow: 0 1px 4px #000; }
  #camRep .k { position: absolute; right: 30px; bottom: calc(9vh + 10px); font-size: 54px; font-weight: 900; font-style: italic; text-shadow: 0 2px 10px rgba(0,0,0,.6); }
  #camRep .k small { font-size: 14px; opacity: .8; }
  #camRep .bars { position: absolute; inset: 0; box-shadow: inset 0 9vh 0 rgba(0,0,0,.55), inset 0 -9vh 0 rgba(0,0,0,.55); }
  `);
  const el = (html, id) => { const d = document.createElement('div'); d.className = 'cam-ui hide'; d.id = id; d.innerHTML = html; document.body.appendChild(d); return d; };
  const panel = el(`<h3>TRYB FOTO</h3>
    <label>Ogniskowa (FOV) <b id="camFovV"></b></label><input id="camFov" type="range" min="12" max="100" step="1">
    <label>Filtr</label><div class="camF">${FILTERS.map((f, i) => `<button data-f="${i}">${f[0]}</button>`).join('')}</div>
    <button id="camShot">ZRÓB ZDJĘCIE</button><div id="camToast"></div>
    <p>W S A D – ruch · przytrzymaj mysz – rozglądanie · Spacja / Ctrl – góra / dół · Shift – szybciej · kółko – zoom · Enter – zdjęcie · P – wyjście</p>`, 'camPhoto');
  const shutter = el('', 'camFlash');
  const rep = el(`<div class="bars"></div><div class="t"><i></i>POWTÓRKA</div><div class="s"></div><div class="k"><span>0</span> <small>km/h</small></div>
    <div class="b"><div class="bar"><div></div></div><div class="h">V – wyjście · Spacja – zwolnione tempo · K – następna kamera · P – zdjęcie</div></div>`, 'camRep');
  const $ = id => document.getElementById(id);
  const fovIn = $('camFov'), fovV = $('camFovV'), toast = $('camToast'), repS = rep.querySelector('.s'), repK = rep.querySelector('.k span'), repBar = rep.querySelector('.bar div');
  const fbtn = [...panel.querySelectorAll('.camF button')];

  // ---------------- state ----------------
  let photo = false, replay = false, cine = -1, shoot = false, filter = 0, toastT = 0;
  const buf = new Float64Array(N * S);
  let head = 0, count = 0, recAcc = 0;
  let rt = 0, rate = 1, shot = 0, shotT = 0, snap = true, snapState = null, uiT = 0, smokeAcc = 0;
  const ph = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, fov: 50, drag: false };
  const tv = { x: 0, y: 0, z: 0 };
  const sp = new THREE.Vector3(), tmp = new THREE.Vector3(), look = new THREE.Vector3();
  let cdir = 0, heliA = 0;

  const camFn = (cam, dt) => {
    if (photo) return photoCam(cam, dt);
    if (replay) { runShot(REPLAY_SHOTS[shot], cam, dt); return true; }
    if (cine >= 0 && ctx.mode === 'drive') { runShot(CINE[cine], cam, dt); return true; }
    return false;
  };
  function refresh() {
    ctx.pause = photo || replay;
    if (photo || replay || cine >= 0) ctx.camOverride = camFn; else if (ctx.camOverride === camFn) ctx.camOverride = null;
    document.body.classList.toggle('cam-clean', photo || replay);
    panel.classList.toggle('hide', !photo); rep.classList.toggle('hide', !replay || photo);
    if (!photo) cvs.style.filter = '';
  }

  // ---------------- recording ----------------
  function record(car) {
    const o = head * S;
    buf[o] = car.x; buf[o + 1] = car.z; buf[o + 2] = car.yaw; buf[o + 3] = car.steer;
    for (let i = 0; i < 4; i++) { buf[o + 4 + i] = car.spinA[i]; buf[o + 14 + i] = car.slip[i]; }
    buf[o + 8] = car.ax; buf[o + 9] = car.ay; buf[o + 10] = car.vx; buf[o + 11] = car.vz; buf[o + 12] = car.r; buf[o + 13] = car.rpm; buf[o + 18] = car.gear;
    head = (head + 1) % N; count = Math.min(N, count + 1);
  }
  const clear = () => { if (!replay) { count = 0; recAcc = 0; } };
  ctx.on('reset', clear); ctx.on('car', clear);
  const at = (i, k) => buf[((head - count + i + N) % N) * S + k];
  function val(f, k) { const i = Math.min(f | 0, count - 1), j = Math.min(i + 1, count - 1), a = f - i; return at(i, k) + (at(j, k) - at(i, k)) * a; }
  function valYaw(f) { const i = Math.min(f | 0, count - 1), j = Math.min(i + 1, count - 1), a0 = at(i, 2); let d = at(j, 2) - a0; d = Math.atan2(Math.sin(d), Math.cos(d)); return a0 + d * (f - i); }
  function applyReplay(car, f) {
    car.x = val(f, 0); car.z = val(f, 1); car.yaw = valYaw(f); car.steer = val(f, 3);
    for (let i = 0; i < 4; i++) { car.spinA[i] = val(f, 4 + i); car.slip[i] = val(f, 14 + i); }
    car.ax = val(f, 8); car.ay = val(f, 9); car.vx = val(f, 10); car.vz = val(f, 11); car.r = val(f, 12); car.rpm = val(f, 13); car.gear = at(Math.min(f | 0, count - 1), 18);
    car.sync();
  }

  // ---------------- replay ----------------
  function startReplay() {
    if (count < HZ * 2) { ctx.flash('Za krótkie nagranie – pojeźdź chwilę', '#ffd36a'); return; }
    const car = ctx.car; snapState = {};
    for (const k of Object.keys(car)) { const v = car[k]; if (k !== 'cfg' && k !== 'model' && typeof v !== 'function') snapState[k] = Array.isArray(v) ? v.slice() : v; }
    replay = true; rt = 0; rate = 1; shot = 0; shotT = 3; snap = true; refresh();
  }
  function stopReplay() {
    if (!replay) return;
    replay = false; const car = ctx.car;
    for (const k in snapState) { const v = snapState[k]; if (Array.isArray(v) && Array.isArray(car[k])) { car[k].length = 0; car[k].push(...v); } else car[k] = v; } // arrays in place: keep their identity
    car.sync(); snapState = null; refresh();
  }

  // ---------------- camera shots (work on whatever state the car shows: live or replay) ----------------
  const fovSet = (cam, f) => { if (cam.fov !== f) { cam.fov = f; cam.updateProjectionMatrix(); } };
  function local(car, cx, y, cz, out) { const sn = Math.sin(car.yaw), cs = Math.cos(car.yaw); return out.set(car.x + cs * cx + sn * cz, y, car.z - sn * cx + cs * cz); }
  function pickTV() { // a camera on a tripod by the road ~1.6 s ahead of the car, alternating sides
    const f = Math.min(count - 1, rt * HZ + 1.6 * HZ), px = val(f, 0), pz = val(f, 1), vx = val(f, 10), vz = val(f, 11);
    const h = Math.hypot(vx, vz) > 2 ? Math.atan2(vx, vz) : valYaw(f), w = ctx.world;
    let side = Math.random() < 0.5 ? 1 : -1, d = 8 + Math.random() * 7;
    for (let t = 0; t < 4; t++) {
      tv.x = px + Math.cos(h) * side * d + Math.sin(h) * 3; tv.z = pz - Math.sin(h) * side * d + Math.cos(h) * 3;
      if (!w.inBuilding?.(tv.x, tv.z)) break;
      side = -side; if (t === 1) d = 5;
    }
    tv.y = 1.3 + Math.random() * 2.6;
  }
  function runShot(name, cam, dt) {
    const car = ctx.car, s = car.speed, k = snap ? 1 : 1 - Math.exp(-dt * 5);
    const dir = s > 3 ? Math.atan2(car.vx, car.vz) : car.yaw;
    let dd = Math.atan2(Math.sin(dir - cdir), Math.cos(dir - cdir)); cdir += dd * k;
    const sn = Math.sin(cdir), cs = Math.cos(cdir), L = car.model.length || 4.4, W = car.model.width || 1.8;
    if (name === 'tv') {
      if (snap) pickTV();
      cam.position.set(tv.x, tv.y, tv.z); cam.lookAt(car.x, 0.7, car.z);
      const d = Math.hypot(car.x - tv.x, car.z - tv.z); fovSet(cam, THREE.MathUtils.clamp(2 * Math.atan(4.2 / d) * 57.3, 9, 62));
    } else if (name === 'chase') {
      cam.position.set(car.x - sn * (L + 1.6), 0.55, car.z - cs * (L + 1.6)); cam.lookAt(car.x + sn * 4, 0.6, car.z + cs * 4); fovSet(cam, 68);
    } else if (name === 'heli') {
      if (snap) heliA = cdir + Math.PI * 0.6;
      heliA += dt * 0.3; cam.position.set(car.x + Math.sin(heliA) * 24, 15, car.z + Math.cos(heliA) * 24); cam.lookAt(car.x, 0.5, car.z); fovSet(cam, 48);
    } else if (name === 'bumper') {
      local(car, 0, 0.42, L / 2 + 0.08, cam.position); cam.lookAt(local(car, 0, 0.5, L / 2 + 20, look)); fovSet(cam, 76);
    } else if (name === 'wheel') {
      local(car, W / 2 + 0.6, 0.42, -L * 0.5 - 0.4, cam.position); cam.lookAt(local(car, W / 2 - 0.2, 0.45, L, look)); fovSet(cam, 70);
    } else if (name === 'drone') {
      tmp.set(car.x - sn * 15, 19, car.z - cs * 15);
      if (snap) sp.copy(tmp); else sp.lerp(tmp, 1 - Math.exp(-dt * 3));
      cam.position.copy(sp); cam.lookAt(car.x + sn * 5, 0, car.z + cs * 5); fovSet(cam, 55);
    } else { // side tracking: a car driving alongside on the left
      tmp.set(car.x + cs * 7.5, 1.15, car.z - sn * 7.5);
      if (snap) sp.copy(tmp); else sp.lerp(tmp, 1 - Math.exp(-dt * 4));
      cam.position.copy(sp); cam.lookAt(car.x, 0.6, car.z); fovSet(cam, 46);
    }
    snap = false;
  }

  // ---------------- photo mode ----------------
  function startPhoto() {
    photo = true; document.exitPointerLock?.();
    ph.pos.copy(camera.position); camera.getWorldDirection(tmp);
    ph.yaw = Math.atan2(-tmp.x, -tmp.z); ph.pitch = Math.asin(THREE.MathUtils.clamp(tmp.y, -1, 1)); ph.fov = Math.round(camera.fov);
    fovIn.value = ph.fov; fovV.textContent = ph.fov + '°'; setFilter(filter); toast.textContent = ''; refresh();
  }
  function stopPhoto() { photo = false; ph.drag = false; refresh(); if (replay) snap = true; }
  function setFilter(i) { filter = i; cvs.style.filter = photo && i ? FILTERS[i][1] : ''; fbtn.forEach((b, j) => b.classList.toggle('sel', j === i)); }
  function photoCam(cam, dt) {
    const sp2 = (keys.ShiftLeft || keys.ShiftRight ? 40 : 9) * dt, f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const r = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0), u = (keys.Space ? 1 : 0) - (keys.ControlLeft || keys.ControlRight ? 1 : 0);
    const sy = Math.sin(ph.yaw), cy = Math.cos(ph.yaw), cp = Math.cos(ph.pitch), b = ctx.world.bounds;
    ph.pos.x += (-sy * cp * f + cy * r) * sp2; ph.pos.z += (-cy * cp * f - sy * r) * sp2; ph.pos.y += (Math.sin(ph.pitch) * f + u) * sp2;
    ph.pos.set(THREE.MathUtils.clamp(ph.pos.x, b.minX, b.maxX), THREE.MathUtils.clamp(ph.pos.y, 0.15, 400), THREE.MathUtils.clamp(ph.pos.z, b.minZ, b.maxZ));
    cam.position.copy(ph.pos); cam.rotation.set(ph.pitch, ph.yaw, 0, 'YXZ'); fovSet(cam, ph.fov);
    if (toastT > 0 && (toastT -= dt) <= 0) toast.textContent = '';
    return true;
  }
  function capture() { // runs right after the frame is drawn: the WebGL drawing buffer is still intact
    const c = document.createElement('canvas'); c.width = cvs.width; c.height = cvs.height;
    const g = c.getContext('2d'); g.filter = FILTERS[filter][1]; g.drawImage(cvs, 0, 0); g.filter = 'none';
    const fs = Math.max(14, c.height / 45); g.font = `italic 900 ${fs}px 'Segoe UI', system-ui, sans-serif`; g.textAlign = 'right';
    g.fillStyle = 'rgba(0,0,0,.45)'; g.fillText('DRIFT PSZCZÓŁKI', c.width - fs + 2, c.height - fs + 2); g.fillStyle = 'rgba(255,255,255,.85)'; g.fillText('DRIFT PSZCZÓŁKI', c.width - fs, c.height - fs);
    c.toBlob(blob => {
      if (!blob) return;
      const d = new Date(), p = n => String(n).padStart(2, '0'), a = document.createElement('a');
      a.download = `pszczolki-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
      a.href = URL.createObjectURL(blob); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      toast.textContent = 'Zapisano zdjęcie ✓'; toastT = 2.5;
    }, 'image/png');
    shutter.classList.remove('go'); void shutter.offsetWidth; shutter.classList.add('go');
    const ac = ctx.audio.ctx; // shutter click: a short burst of noise
    if (ac && !ctx.audio.muted && ctx.audio.master) {
      const n = ac.createBuffer(1, ac.sampleRate * 0.07 | 0, ac.sampleRate), ch = n.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length) ** 3;
      const s = ac.createBufferSource(); s.buffer = n; s.connect(ctx.audio.master); s.start();
    }
  }
  fovIn.oninput = () => { ph.fov = +fovIn.value; fovV.textContent = ph.fov + '°'; };
  fbtn.forEach((b, i) => b.onclick = () => setFilter(i));
  $('camShot').onclick = () => { shoot = true; };
  addEventListener('click', e => { if (photo && e.target === cvs) e.stopPropagation(); }, true); // no pointer lock in photo mode: the panel must stay clickable
  cvs.addEventListener('pointerdown', e => { if (photo) { ph.drag = true; e.preventDefault(); } });
  addEventListener('pointerup', () => { ph.drag = false; });
  addEventListener('pointermove', e => {
    if (!photo || !ph.drag) return;
    ph.yaw -= e.movementX * 0.0035 * ctx.mouseSens; ph.pitch = THREE.MathUtils.clamp(ph.pitch - e.movementY * 0.0035 * ctx.mouseSens, -1.5, 1.5);
  });
  cvs.addEventListener('wheel', e => { if (!photo) return; ph.fov = THREE.MathUtils.clamp(ph.fov + Math.sign(e.deltaY) * 3, 12, 100); fovIn.value = ph.fov; fovV.textContent = ph.fov + '°'; }, { passive: true });

  ctx.on('menu', () => { if (photo) stopPhoto(); stopReplay(); cine = -1; refresh(); });

  return {
    update(dt) {
      const car = ctx.car; if (!car) return;
      if (replay) {
        if (!photo) {
          rt += dt * rate; const dur = (count - 1) / HZ;
          if (rt >= dur) { rt = 0; snap = true; }
          if ((shotT -= dt) <= 0) { shot = (shot + 1) % REPLAY_SHOTS.length; shotT = 2.8 + Math.random() * 1.4; snap = true; }
        }
        applyReplay(car, rt * HZ);
        if (!photo) for (let i = 0; i < 2; i++) { // tyre smoke from the recorded slip
          const k = Math.max(0, Math.min(1, (car.slip[i] - 1.3) / 2.5)) * Math.min(1, car.speed / 4);
          if (k > 0.05 && car.surf[i] === 'asphalt') { smokeAcc += dt * rate * 28 * k; const [wx, wz] = car.wheelWorld(i); while (smokeAcc > 1) { smokeAcc--; ctx.smoke.emit(wx, 0.3, wz, car.vx, car.vz, k); } }
        }
        if ((uiT -= dt) <= 0) {
          uiT = 0.1; repK.textContent = Math.round(car.speed * 3.6); repBar.style.width = (rt / ((count - 1) / HZ) * 100).toFixed(1) + '%';
          repS.textContent = NAMES[REPLAY_SHOTS[shot]] + (rate < 1 ? ' · zwolnione tempo 0,25×' : '');
        }
      } else if (ctx.mode === 'drive' && !ctx.pause) {
        recAcc = Math.min(recAcc + dt, 0.2);
        while (recAcc >= 1 / HZ) { recAcc -= 1 / HZ; record(car); }
      }
    },
    afterRender() { if (shoot) { shoot = false; if (photo) capture(); } },
    key(code, down, e) {
      if (!down || e?.repeat || ctx.mode !== 'drive') return;
      if (code === 'KeyP') { if (photo) stopPhoto(); else startPhoto(); }
      else if (photo) { if (code === 'Enter' || code === 'NumpadEnter') shoot = true; }
      else if (code === 'KeyV') { if (replay) stopReplay(); else { cine = -1; startReplay(); } }
      else if (code === 'KeyK') {
        if (replay) { shot = (shot + 1) % REPLAY_SHOTS.length; shotT = 3.5; snap = true; }
        else { cine = cine + 1 >= CINE.length ? -1 : cine + 1; snap = true; refresh(); ctx.flash(cine < 0 ? 'Kamera gry' : 'Kamera: ' + NAMES[CINE[cine]].toLowerCase(), '#4fd2ff'); }
      } else if (replay && code === 'Space') rate = rate < 1 ? 1 : 0.25;
    },
  };
}
