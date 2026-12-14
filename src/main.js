import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import * as worldMod from './world.js';
import * as carMod from './car.js';
import { Smoke, Skids, Audio, Flames, Neon, Fireworks } from './fx.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildRoadNet } from './roadnet.js';

// URL switches for testing: ?lite (no aerial photos, light car, small shadows: many tabs at once), ?feat=a,b (load only these
// feature modules, ?feat= for none), ?car=<id>, ?raf=timeout (keep running in a hidden browser tab, where requestAnimationFrame stops)
const Q = new URLSearchParams(location.search), LITE = Q.has('lite'), V = new URL(import.meta.url).searchParams.get('v') || '';
// ?physics=next / ?world=next: test the work-in-progress copies (src/car_next.js, src/world_next.js) without touching the live game
const { CARS, OVERRIDES, loadCarModel, Car } = Q.get('physics') === 'next' ? await import('./car_next.js?v=' + V) : carMod;
const { buildWorld } = Q.get('world') === 'next' ? await import('./world_next.js?v=' + V) : worldMod;
if (Q.get('raf') === 'timeout') window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 16);

const $ = id => document.getElementById(id);
// graphics level: 'high' | 'low' | 'min' (weak school PCs). First visit: a guess from the GPU name, then autoQuality steps down if it stutters.
function guessQuality() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2'), ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
    if (!gl || /swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 'min'; // no real GPU
    if (/intel|hd graphics|uhd|iris|mali|adreno|powervr/i.test(gpu) || (navigator.hardwareConcurrency || 4) <= 4) return 'low';
  } catch { return 'low'; }
  return 'high';
}
let quality = localStorage.getItem('psz_q') || guessQuality();
const renderer = new THREE.WebGLRenderer({ antialias: quality !== 'min', powerPreference: 'high-performance' }); // MSAA can only be chosen at start
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.85;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 3000);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); if (composer) composer.setSize(innerWidth, innerHeight); });

// post-processing (high quality): SMAA anti-aliasing (GTAO and bloom removed: they washed the image out). Low quality renders directly.
let composer = null;
const QNAME = { high: 'wysoka', low: 'niska', min: 'minimalna' };
function setupComposer() { // applies the whole graphics level
  composer = null;
  const min = quality === 'min';
  renderer.setPixelRatio(min ? 0.6 : quality === 'low' || LITE ? 1 : Math.min(devicePixelRatio, 1.5)); // min: render ~1/3 of the pixels, stretched
  renderer.setSize(innerWidth, innerHeight);
  light.castShadow = !min;
  const sm = LITE ? 1024 : quality === 'high' ? 4096 : 2048; // low quality: a 4x smaller sun shadow map
  if (!min && light.shadow.mapSize.x !== sm) { light.shadow.mapSize.set(sm, sm); light.shadow.map?.dispose(); light.shadow.map = null; }
  camera.far = min ? 750 : 3000; camera.updateProjectionMatrix(); // with min, far chunks (trees, lamps, fences...) are culled
  scene.fog.near = min ? 200 : 400; scene.fog.far = min ? 720 : 2400;
  if (quality !== 'high') return;
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new SMAAPass());
  composer.addPass(new OutputPass());
}

// sky, sun, environment
const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(36), THREE.MathUtils.degToRad(225));
const sky = new Sky(); sky.scale.setScalar(10000);
const su = sky.material.uniforms;
su.turbidity.value = 1.4; su.rayleigh.value = 2.4; su.mieCoefficient.value = 0.0008; su.mieDirectionalG.value = 0.8; su.sunPosition.value.copy(sun);
scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
// environment for ambient + reflections: sky gradient WITHOUT the sun disc (the sun comes from the shadowed light only)
const envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `varying vec3 vP; void main(){ float h = normalize(vP).y;
    vec3 zen = vec3(0.16,0.32,0.62), hor = vec3(0.72,0.80,0.88), gnd = vec3(0.16,0.17,0.11);
    vec3 c = h > 0.0 ? mix(hor, zen, pow(h, 0.55)) : mix(hor * 0.55, gnd, pow(-h, 0.4));
    gl_FragColor = vec4(c, 1.0); }`
})));
const envMap = pmrem.fromScene(envScene, 0.01).texture;
scene.environment = envMap; scene.environmentIntensity = 0.9;
scene.fog = new THREE.Fog('#a9c0da', 400, 2400);
const light = new THREE.DirectionalLight('#ffe2bd', 3.6);
light.castShadow = true; light.shadow.mapSize.setScalar(LITE ? 1024 : 4096);
Object.assign(light.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 400 });
light.shadow.bias = -0.0002; light.shadow.normalBias = 0.03; light.shadow.radius = 3;
scene.add(light, light.target);

// ---------------- the player's own photos: a person by the door of Łąkowa 27, a giant face in the sky ----------------
// Both are camera-facing cut-outs; the face is pinned to the view like the moon, so its eyes are always on you.
const texLoader = new THREE.TextureLoader();
const photo = {
  osoba: new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ transparent: true, alphaTest: 0.4, roughness: 0.9, side: THREE.DoubleSide })),
  niebo: new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, fog: false, depthWrite: false, toneMapped: false })),
};
photo.osoba.castShadow = true;
const SKY_DIR = new THREE.Vector3(0.15, 0.24, -1).normalize(); // north, above the horizon
function loadPhoto(slot) {
  texLoader.load(`data/${slot}.png?v=${window.__v}`, t => {
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = photo[slot], asp = t.image.width / t.image.height;
    m.material.map?.dispose(); m.material.map = t; m.material.needsUpdate = true;
    if (slot === 'osoba') m.scale.set(1.8 * asp, 1.8, 1); else m.scale.set(700 * asp, 700, 1);
    if (!m.parent) scene.add(m);
  }, undefined, () => {}); // no photo yet: nothing to show
}
function placePhotos() {
  if (world?.doorSpot && photo.osoba.parent) { const [x, z] = world.doorSpot; photo.osoba.position.set(x, 0, z); photo.osoba.rotation.y = Math.atan2(camera.position.x - x, camera.position.z - z); }
  if (photo.niebo.parent) { photo.niebo.position.copy(camera.position).addScaledVector(SKY_DIR, 2400); photo.niebo.lookAt(camera.position); }
}

// ---------------- state ----------------
let world, car = null, carModel = null, cfgIdx = Math.min(+(localStorage.getItem('psz_car') || 0), CARS.length - 1);
{ const want = Q.get('car') || (LITE && 'supra'), i = CARS.findIndex(c => c.id === want); if (i >= 0) cfgIdx = i; }
const keys = {}, touch = { l: 0, r: 0, g: 0, b: 0, h: 0 };
let mode = 'menu', camMode = 0, total = +(localStorage.getItem('psz_total') || 0), best = +(localStorage.getItem('psz_best') || 0);
const drift = { score: 0, combo: 1, t: 0, idle: 0, active: false };
const smoke = new Smoke(scene), skids = new Skids(scene), audio = new Audio();
const flames = new Flames(scene), neon = new Neon(scene), fireworks = new Fireworks(scene);
let nitro = 1, fovKick = 0, thrPrev = 0, popT = 0, lastCombo = 1;

// ---------------- feature modules: src/feat/<name>.js ----------------
// Each exports init(ctx) -> { update?(dt), afterCamera?(dt), afterRender?(), key?(code, down, event) } (init may be async).
// They load after the game is already running; one that fails to load or throws is switched off, never the game.
const FEATS = ['atmosphere', 'fences', 'landmarks', 'shops', 'leisure', 'traffic', 'trains', 'bees', 'police', 'garage', 'props', 'life', 'ambience', 'camera', 'ui'];
// the player can switch these off in the settings; switched-off modules are not even loaded at the next start
const OPTIONAL = [['traffic', 'Ruch na drogach'], ['police', 'Policja: fotoradary i pościgi'], ['atmosphere', 'Pora dnia i pogoda']];
const off = new Set(JSON.parse(localStorage.getItem('psz_off') || '[]'));
const feats = [], events = {};
const emit = (name, arg) => (events[name] || []).forEach(f => { try { f(arg); } catch (e) { console.error(`[event ${name}]`, e); } });
const runFeats = (hook, ...a) => { for (const f of feats) if (!f.off && f[hook]) try { f[hook](...a); } catch (e) { console.error(`[feat ${f.name}] ${hook} failed, switched off:`, e); f[hook] = null; } };
const ctx = {
  THREE, scene, camera, renderer, sky, sun, light, envMap, audio, keys, input, flash, LITE, Q,
  smoke, skids, flames, neon, fireworks,
  get world() { return world; }, get map() { return world.map; }, get car() { return car; }, get carModel() { return carModel; },
  get mode() { return mode; }, drift, roadnet: null,
  pause: false,       // true: physics, scoring and the chase camera stop (photo mode, replay)
  camOverride: null,  // (camera, dt) => true: a feature drives the camera this frame
  fov: 62, mouseSens: 1,
  get quality() { return quality; }, set quality(q) { quality = q; localStorage.setItem('psz_q', q); setupComposer(); },
  get points() { return total; },
  addPoints(n, label, col = '#9dff7a') { // label: undefined = "+n", null = silent
    total = Math.max(0, total + Math.round(n)); localStorage.setItem('psz_total', total);
    if (label !== null) flash(label ?? (n >= 0 ? '+' : '') + Math.round(n).toLocaleString('pl-PL'), col);
  },
  spend(n) { if (total < n) return false; total -= n; localStorage.setItem('psz_total', total); return true; },
  on(name, fn) { (events[name] ||= []).push(fn); }, // 'car' (new Car), 'drive', 'menu', 'reset', 'bank' (points), 'lost', 'crash' (impact m/s)
  css(text) { const el = document.createElement('style'); el.textContent = text; document.head.appendChild(el); return el; },
  hud: $('hud'), menu: $('menu'),
  optional: OPTIONAL,
  featureOn: name => !off.has(name),
  async setFeature(name, on) { // settings toggle; a module that can't hide itself (no setEnabled hook) needs a reload to go away
    if (on) off.delete(name); else off.add(name);
    localStorage.setItem('psz_off', JSON.stringify([...off]));
    const f = feats.find(x => x.name === name);
    if (!f) { if (on) await loadFeature(name); return; }
    f.off = !on;
    if (f.setEnabled) f.setEnabled(on); else if (!on) location.reload();
  },
  npcs: [],     // moving AI: each pushes one {x, z, r, vx, vz, kind} and updates it in place, so they can avoid each other
  help: [],     // [key, 'opis'] pairs for the help screen
  mapMarkers: [], // {x, z, color, label} for the big map
};
async function loadFeature(name) {
  try { const f = (await (await import(`./feat/${name}.js?v=${V}`)).init(ctx)) || {}; f.name = name; feats.push(f); window.__feats[name] = f; }
  catch (e) { console.warn(`[feat ${name}] off:`, e); }
}
async function loadFeatures() {
  ctx.roadnet = buildRoadNet(world.map.roads);
  window.__feats = {};
  const only = Q.get('feat');
  await Promise.all((only !== null ? only.split(',').filter(Boolean) : FEATS.filter(n => !off.has(n))).map(loadFeature));
}

addEventListener('keydown', e => {
  keys[e.code] = true; audio.start();
  runFeats('key', e.code, true, e);
  if (mode !== 'drive') return;
  if (e.code === 'KeyC') camMode = (camMode + 1) % 3;
  if (e.code === 'KeyR') resetToRoad();
  if (e.code === 'KeyM') audio.muted = !audio.muted;
  if (e.code === 'KeyG' || e.code === 'Escape') openMenu();
  if (e.code === 'KeyN') $('mm').classList.toggle('hide');
  if (e.code === 'KeyU') { neon.m.visible = !neon.m.visible; flash(neon.m.visible ? 'NEON ON' : 'NEON OFF', '#ff4fd8'); }
  if (e.code === 'KeyH') audio.horn?.(true);
  if (e.code === 'KeyQ') { quality = { high: 'low', low: 'min', min: 'high' }[quality] || 'high'; localStorage.setItem('psz_q', quality); autoDone = true; setupComposer(); flash('Grafika: ' + QNAME[quality], '#ffd36a'); }
});
addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyH') audio.horn?.(false); runFeats('key', e.code, false, e); });
for (const [id, k] of [['tl', 'l'], ['tr', 'r'], ['tg', 'g'], ['tb', 'b'], ['th', 'h']]) {
  const el = $(id);
  el.addEventListener('pointerdown', e => { e.preventDefault(); touch[k] = 1; audio.start(); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, () => { touch[k] = 0; });
}
if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');

function input() {
  const L = keys.KeyA || keys.ArrowLeft || touch.l, R = keys.KeyD || keys.ArrowRight || touch.r;
  return {
    throttle: (keys.KeyW || keys.ArrowUp || touch.g) ? 1 : 0,
    brake: (keys.KeyS || keys.ArrowDown || touch.b) ? 1 : 0,
    steer: (L ? 1 : 0) - (R ? 1 : 0),
    handbrake: !!(keys.Space || touch.h),
  };
}

function resetToRoad() {
  const p = world.nearestRoad(car.x, car.z);
  if (p) car.reset(p.x, p.z, p.yaw); bankDrift(true); emit('reset');
}

// ---------------- garage / menu ----------------
function buildMenu() {
  const list = $('cars'); list.innerHTML = '';
  CARS.forEach((c, i) => {
    const b = document.createElement('button'); b.className = 'card' + (i === cfgIdx ? ' sel' : '');
    b.innerHTML = `<b>${c.name}</b><span>${c.sub}</span><i>${c.hp} KM · ${c.nm} Nm · ${c.kg} kg</i>`;
    b.onclick = () => { cfgIdx = i; localStorage.setItem('psz_car', i); buildMenu(); selectCar(); };
    list.appendChild(b);
  });
  const c = CARS[cfgIdx];
  $('credit').innerHTML = `Model: <a href="https://sketchfab.com/3d-models/${c.uid}" target="_blank" rel="noopener">„${c.name}” · ${c.by}</a> · ${c.lic}<br>Mapa: © OpenStreetMap · Ortofotomapa: GUGiK, geoportal.gov.pl`;
}
let loadToken = 0;
async function selectCar() {
  const tok = ++loadToken, cfg = CARS[cfgIdx];
  $('loading').textContent = 'Ładuję ' + cfg.name + '…'; $('loading').classList.remove('hide');
  const model = await loadCarModel(cfg, envMap);
  if (tok !== loadToken) return;
  if (carModel) scene.remove(carModel.group);
  carModel = model; scene.add(model.group);
  const prev = car; car = new Car(cfg, model);
  if (prev) car.reset(prev.x, prev.z, prev.yaw); else car.reset(world.spawn.x, world.spawn.z, world.spawn.yaw);
  car.sync(); emit('car', car);
  $('loading').classList.add('hide');
  $('wheelwarn').classList.toggle('hide', model.wheelsOk);
}
if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) document.querySelector('.photos').remove(); // uploads need tools/serve.py; a static host just shows the saved photos
else for (const slot of ['osoba', 'niebo']) $('up_' + slot).onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const b = $('up_' + slot).parentElement, old = b.firstChild.textContent; b.firstChild.textContent = 'Wycinam tło…';
  const r = await fetch('/upload/' + slot, { method: 'POST', body: f }).catch(() => null);
  b.firstChild.textContent = r?.ok ? 'Gotowe ✓' : 'Nie udało się'; setTimeout(() => b.firstChild.textContent = old, 2500);
  if (r?.ok) loadPhoto(slot);
};
function openMenu() { document.exitPointerLock?.(); mode = 'menu'; $('menu').classList.remove('hide'); $('hud').classList.add('hide'); bankDrift(); emit('menu'); }
$('go').onclick = () => { if (!car) return; mode = 'drive'; $('menu').classList.add('hide'); $('hud').classList.remove('hide'); audio.start(); emit('drive'); };
$('flip').onclick = async () => { // escape hatch if a model loads facing backwards
  const id = CARS[cfgIdx].id; OVERRIDES[id] = { flip: !(OVERRIDES[id] && OVERRIDES[id].flip) };
  localStorage.setItem('psz_car_fix', JSON.stringify(OVERRIDES)); location.reload();
};

// ---------------- drift scoring ----------------
function bankDrift(lost) {
  if (drift.score > 0 && !lost) {
    const pts = Math.round(drift.score * drift.combo); total += pts; best = Math.max(best, pts);
    localStorage.setItem('psz_total', total); localStorage.setItem('psz_best', best);
    flash(`+${pts.toLocaleString('pl-PL')}`, '#9dff7a');
    emit('bank', pts);
    if (pts >= 3000) { fireworks.show(car.x + Math.sin(car.yaw) * 30, car.z + Math.cos(car.yaw) * 30, Math.min(8, Math.floor(pts / 3000))); audio.boom?.(); }
  } else if (drift.score > 50 && lost) { flash('STRACONE', '#ff6a5a'); emit('lost'); }
  Object.assign(drift, { score: 0, combo: 1, t: 0, idle: 0, active: false });
}
let flashT = 0;
function flash(txt, col) { const f = $('flash'); f.textContent = txt; f.style.color = col; f.style.opacity = 1; flashT = 1.3; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
function scoreStep(dt) {
  const ang = Math.abs(THREE.MathUtils.radToDeg(car.driftAngle)), kmh = car.speed * 3.6;
  if (car.hitV > 4 && drift.active) { audio.hit && audio.hit(car.hitV); bankDrift(true); return; }
  if (car.hitV > 4) { audio.hit && audio.hit(car.hitV); emit('crash', car.hitV); }
  if (ang > 12 && ang < 120 && kmh > 22) {
    drift.active = true; drift.idle = 0; drift.t += dt;
    drift.score += dt * kmh * ang * 0.06;
    drift.combo = Math.min(5, 1 + Math.floor(drift.t / 2.5));
  } else if (drift.active) { drift.idle += dt; if (drift.idle > 1.6) bankDrift(); }
}

// ---------------- camera ----------------
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmp = new THREE.Vector3();
let camDir = 0, orbit = 0;
// mouse look: one click locks the mouse to the game, then just move it (no button held). Mouse still for 1.5 s
// -> the camera glides back behind the car. Esc frees the mouse.
const look = { yaw: 0, pitch: 0, idle: 9, ty: 0, tp: 0 };
renderer.domElement.addEventListener('click', () => { if (mode === 'drive' && !document.pointerLockElement) renderer.domElement.requestPointerLock?.(); });
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== renderer.domElement) return;
  look.ty -= e.movementX * 0.0035 * ctx.mouseSens; look.tp = THREE.MathUtils.clamp(look.tp + e.movementY * 0.0025 * ctx.mouseSens, -0.2, 0.8); look.idle = 0;
});
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
function updateCamera(dt, snap) {
  const s = car.speed;
  if (window.__camAbs) { camera.position.fromArray(window.__camAbs[0]); camera.lookAt(...window.__camAbs[1]); camera.fov = 60; camera.updateProjectionMatrix(); return; }
  if (ctx.camOverride && ctx.camOverride(camera, dt)) return;
  if (window.__camFix) { const [ox, oy, oz] = window.__camFix; camera.position.set(car.x + ox, oy, car.z + oz); camera.lookAt(car.x, 0.7, car.z); camera.fov = 40; camera.updateProjectionMatrix(); return; }
  if (mode === 'menu') {
    orbit += dt * 0.25;
    camPos.set(car.x + Math.sin(orbit) * 7.5, 2.1, car.z + Math.cos(orbit) * 7.5);
    camera.position.copy(camPos); camera.lookAt(car.x, 0.7, car.z); camera.fov = 45; camera.updateProjectionMatrix(); return;
  }
  // look along a mix of heading and travel direction (keeps the car's side in view while drifting)
  const vdir = s > 4 && car.fwd > 2 ? Math.atan2(car.vx, car.vz) : car.yaw; // reversing / bouncing off a wall: stay behind the car
  let diff = THREE.MathUtils.clamp(Math.atan2(Math.sin(vdir - car.yaw), Math.cos(vdir - car.yaw)), -1, 1);
  const target = car.yaw + diff * 0.45;
  let dd = Math.atan2(Math.sin(target - camDir), Math.cos(target - camDir));
  camDir += dd * (snap ? 1 : 1 - Math.exp(-dt * 6)); // one smooth follow (no second lag on the position -> no rubber-band wobble)
  const dist = [6.2, 9.5, 0][camMode] + Math.min(s, 50) * 0.02, hgt = [1.9, 3.6, 1.25][camMode];
  if (camMode === 2) { // bonnet
    const sn = Math.sin(car.yaw), cs = Math.cos(car.yaw);
    camera.position.set(car.x + sn * 0.3, hgt, car.z + cs * 0.3);
    camera.lookAt(car.x + sn * 20, 1.0, car.z + cs * 20);
  } else {
    if ((look.idle += dt) > 1.5) { const k = 1 - Math.exp(-dt * 2.5); look.ty *= 1 - k; look.tp *= 1 - k; }
    const km = 1 - Math.exp(-dt * 14); look.yaw += (look.ty - look.yaw) * km; look.pitch += (look.tp - look.pitch) * km; // smoothed mouse
    const cd = camDir + look.yaw, cp = Math.cos(look.pitch);
    camPos.set(car.x - Math.sin(cd) * dist * cp, hgt + Math.sin(look.pitch) * dist, car.z - Math.cos(cd) * dist * cp);
    camera.position.copy(camPos);
    camLook.set(car.x + Math.sin(cd) * 2, 0.9, car.z + Math.cos(cd) * 2);
    camera.lookAt(camLook);
  }
  camera.fov = ctx.fov + Math.min(s, 60) * 0.18 + fovKick; camera.updateProjectionMatrix();
}

// ---------------- HUD ----------------
const TIERS = [[0, 'DRIFT', '#ffffff'], [1500, 'DOBRY', '#9dff7a'], [4000, 'ŚWIETNY', '#4fd2ff'], [9000, 'SZALONY', '#ffcf3a'], [18000, 'PSZCZÓŁKOWY BÓG', '#ff4fd8']];
const mmc = $('mm'), mmx = mmc.getContext('2d');
let nameT = 0;
// HUD writes go through a cache: the DOM is touched only when a shown value really changes (no layout work every frame)
const hudEl = {}, hudVal = {};
const E = id => hudEl[id] || (hudEl[id] = $(id));
const txt = (id, v) => { if (hudVal[id] !== v) { hudVal[id] = v; E(id).textContent = v; } };
const sty = (id, k, v) => { const c = id + ' ' + k; if (hudVal[c] !== v) { hudVal[c] = v; if (k[0] === '-') E(id).style.setProperty(k, v); else E(id).style[k] = v; } };
const pct = v => v.toFixed(1) + '%';
function hud(dt) {
  const kmh = Math.round(car.speed * 3.6);
  txt('spd', kmh);
  txt('gear', car.reverse ? 'R' : (car.speed < 0.5 && !keys.KeyW ? 'N' : car.gear));
  const rr = car.rpm / car.cfg.red; sty('rpmbar', 'width', pct(Math.min(100, rr * 100))); E('rpmbar').classList.toggle('red', rr > 0.9);
  txt('total', total.toLocaleString('pl-PL')); txt('best', best.toLocaleString('pl-PL'));
  const d = E('drift');
  if (drift.active || drift.idle > 0) {
    d.classList.remove('hide');
    const pts = drift.score * drift.combo, tier = TIERS.findLast(t => pts >= t[0]), ang = Math.abs(THREE.MathUtils.radToDeg(car.driftAngle));
    txt('dtier', tier[1]); sty('dtier', 'color', tier[2]); sty('drift', '--tc', tier[2]);
    txt('dscore', Math.round(drift.score).toLocaleString('pl-PL')); txt('dcombo', 'x' + drift.combo);
    sty('dfill', 'width', pct(drift.combo >= 5 ? 100 : (drift.t % 2.5) / 2.5 * 100));
    sty('dang', 'width', pct(Math.min(100, ang / 70 * 100))); txt('dangv', Math.round(ang) + '°');
    sty('drift', 'opacity', drift.active ? '1' : '0.55');
    if (drift.combo !== lastCombo) { lastCombo = drift.combo; const c = $('dcombo'); c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
  } else { d.classList.add('hide'); lastCombo = 1; }
  sty('nfill', 'width', pct(nitro * 100));
  if ((nameT -= dt) < 0) { nameT = 0.5; const n = world.roadName(car.x, car.z); txt('street', n ? 'ul. ' + n : 'Pszczółki'); }
  if (flashT > 0) { flashT -= dt; if (flashT <= 0.4) $('flash').style.opacity = Math.max(0, flashT / 0.4); }
  // minimap (rotates with the car)
  const mm = world.minimap, W = mmc.width, sc = 1.6;
  mmx.save(); mmx.fillStyle = '#121610'; mmx.fillRect(0, 0, W, W);
  mmx.translate(W / 2, W / 2); mmx.rotate(Math.PI + car.yaw); mmx.scale(sc, sc);
  mmx.drawImage(mm.canvas, -(car.x - mm.minX) / mm.scale, -(car.z - mm.minZ) / mm.scale);
  mmx.restore();
  mmx.fillStyle = '#ff3b30'; mmx.beginPath(); mmx.moveTo(W / 2, W / 2 - 8); mmx.lineTo(W / 2 + 6, W / 2 + 6); mmx.lineTo(W / 2 - 6, W / 2 + 6); mmx.fill();
}

// ---------------- main loop ----------------
const STEP = 1 / 240;
let acc = 0, last = performance.now(), smokeAcc = 0;
function simulate(dt, inp) {
  acc += Math.min(dt, 0.1);
  while (acc >= STEP) {
    car.step(STEP, inp, world); acc -= STEP;
    const b = world.bounds; car.x = THREE.MathUtils.clamp(car.x, b.minX + 30, b.maxX - 30); car.z = THREE.MathUtils.clamp(car.z, b.minZ + 30, b.maxZ - 30);
  }
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (car) {
    const inp = mode === 'drive' && !ctx.pause ? input() : { throttle: 0, brake: 0, steer: 0, handbrake: true };
    for (let i = 0; i < 4; i++) { const [wx, wz] = car.wheelWorld(i); car.surf[i] = world.surface(wx, wz); }
    if (!ctx.pause) simulate(dt, inp);
    // nitro (Shift): straight shove along the heading, refills fastest while drifting
    const boost = mode === 'drive' && (keys.ShiftLeft || keys.ShiftRight) && nitro > 0 && inp.throttle > 0 && car.fwd > -1;
    if (boost) { nitro = Math.max(0, nitro - dt * 0.3); const a = 9 * dt; car.vx += Math.sin(car.yaw) * a; car.vz += Math.cos(car.yaw) * a; }
    else nitro = Math.min(1, nitro + dt * (drift.active ? 0.12 : 0.03));
    fovKick += ((boost ? 14 : 0) - fovKick) * (1 - Math.exp(-dt * 5));
    // backfire: lifting off the gas high in the revs
    if (thrPrev > 0.5 && inp.throttle < 0.1 && car.rpm > car.cfg.red * 0.6) { popT = 0.35; audio.pop?.(1); }
    thrPrev = inp.throttle;
    if (popT > 0) { popT -= dt; if (Math.random() < dt * 14) audio.pop?.(0.5); }
    flames.update(car, boost ? 1 : popT > 0 && Math.random() < 0.6 ? 0.7 : 0, boost);
    neon.update(car, dt); fireworks.update(dt);
    car.sync();
    if (mode === 'drive' && !ctx.pause) scoreStep(dt);
    runFeats('update', dt);
    // smoke & skids from the rear wheels
    let squeal = 0;
    for (let i = 0; i < 2 && !ctx.pause; i++) {
      const s = car.slip[i], [wx, wz] = car.wheelWorld(i), onTarmac = car.surf[i] === 'asphalt';
      const k = Math.max(0, Math.min(1, (s - 1.3) / 2.5)) * Math.min(1, car.speed / 4 + (Math.abs(car.wR * car.R) > 6 ? 1 : 0));
      squeal = Math.max(squeal, onTarmac ? k : 0);
      skids.add(i, wx, wz, car.yaw, onTarmac ? k : 0);
      if (k > 0.05) { smokeAcc += dt * 28 * k; while (smokeAcc > 1) { smokeAcc--; smoke.emit(wx, 0.3, wz, car.vx, car.vz, k); } }
    }
    for (let i = 2; i < 4; i++) { const s = car.slip[i]; if (s > 2.2 && car.surf[i] === 'asphalt') squeal = Math.max(squeal, Math.min(1, (s - 2.2) / 3) * 0.6); }
    smoke.update(dt);
    audio.update(car.rpm, mode === 'drive' ? input().throttle : 0, squeal, car.cfg.cyl || 6, car.cfg.red);
    updateCamera(dt);
    runFeats('afterCamera', dt);
    { const sx = Math.round(car.x / 8) * 8, sz = Math.round(car.z / 8) * 8; // shadow box moves in steps: no shimmering shadow edges while driving
      light.position.set(sx + sun.x * 150, sun.y * 150, sz + sun.z * 150); light.target.position.set(sx, 0, sz); }
    if (mode === 'drive') hud(dt);
  }
  placePhotos();
  world.updateLOD(camera.position.x, camera.position.z, quality === 'min' ? 0.25 : 1);
  if (composer) composer.render(); else renderer.render(scene, camera);
  runFeats('afterRender');
  autoQuality(dt);
  requestAnimationFrame(frame);
}

// step the graphics down while driving if the machine can't keep ~30 fps (high -> low -> min); a Q press turns this off for the session
let fpsT = 0, fpsN = 0, autoDone = false;
function autoQuality(dt) {
  if (autoDone || mode !== 'drive' || ctx.pause) { fpsT = fpsN = 0; return; }
  fpsT += dt; fpsN++;
  if (fpsT < 4) return;
  const fps = fpsN / fpsT; fpsT = fpsN = 0;
  if (fps < 30 && quality !== 'min') {
    quality = quality === 'high' ? 'low' : 'min'; localStorage.setItem('psz_q', quality); setupComposer();
    flash('Grafika: ' + QNAME[quality] + ' (Q zmienia)', '#ffd36a');
  }
}

// ---------------- boot ----------------
(async () => {
  $('loading').textContent = 'Ładuję mapę Pszczółek…';
  // ?v= = this deploy's version (index.html): the browser may cache the 0.9 MB map between visits, but never an old one
  const map = await fetch('data/map.json?v=' + window.__v).then(r => r.json());
  const ortho = map.ortho && !LITE ? await fetch('data/orto/index.json?v=' + window.__v).then(r => r.json()).catch(() => null) : null;
  world = buildWorld(scene, map, ortho);
  setupComposer();
  buildMenu();
  loadPhoto('osoba'); loadPhoto('niebo');
  await selectCar();
  updateCamera(0, true);
  requestAnimationFrame(frame);
  loadFeatures();
  // test hooks
  window.__g = {
    get car() { return car; }, world, scene, camera, renderer, drift, CARS, ctx, feats,
    go: () => $('go').onclick(), input, keys, touch,
    step(sec, inp = {}) { const i = { throttle: 0, brake: 0, steer: 0, handbrake: false, ...inp }; for (let t = 0; t < sec; t += STEP) car.step(STEP, i, world); car.sync(); updateCamera(0, true); },
    render() { renderer.render(scene, camera); },
    pick: async i => { cfgIdx = i; buildMenu(); await selectCar(); },
  };
})();
