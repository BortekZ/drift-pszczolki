// Pora dnia (T: dzień -> zachód słońca -> noc -> świt), pogoda (Y: słonecznie -> pochmurno -> deszcz -> burza -> mgła -> śnieg)
// i światła auta (L). Every look is a preset of plain numbers; switching blends the current numbers to the new preset over
// TRANS seconds. Day + sunny is main.js's own look, snapshotted at init and restored exactly once the blend settles there.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TRANS = 3.5;
const TIMES = ['dzień', 'zachód słońca', 'noc', 'świt'];
const WEATHERS = [['sunny', 'słonecznie'], ['cloudy', 'pochmurno'], ['rain', 'deszcz'], ['storm', 'burza'], ['fog', 'mgła'], ['snow', 'śnieg']];
const SAVE = 'psz_atmo';

export async function init(ctx) {
  const { THREE, scene, camera, renderer, sky, sun, light } = ctx;
  const su = sky.material.uniforms, rad = THREE.MathUtils.degToRad, deg = THREE.MathUtils.radToDeg;
  const world = ctx.world;

  // ---------------- presets ----------------
  const D = { // main.js's default look
    sun: sun.clone(), col: light.color.clone(), I: light.intensity, turb: su.turbidity.value, ray: su.rayleigh.value, mie: su.mieCoefficient.value,
    skySun: su.sunPosition.value.clone(), fog: scene.fog.color.clone(), near: scene.fog.near, far: scene.fog.far,
    exp: renderer.toneMappingExposure, env: scene.environmentIntensity,
  };
  const flat = o => { const r = {}; for (const k in o) { let v = o[k]; if (typeof v === 'string') v = new THREE.Color(v); if (v && v.isColor) { r[k + 'R'] = v.r; r[k + 'G'] = v.g; r[k + 'B'] = v.b; } else r[k] = v; } return r; };
  // el/az: shadow-light direction (sun, or the moon at night); sel/saz: the sun the Sky shader draws; night: lamps + windows;
  // dome/domeA: night sky dome colour/opacity; lum: how bright grey weather looks at this time; tod: ctx.timeOfDay
  const TP = [
    flat({ tod: 0.5, el: deg(Math.asin(D.sun.y)), az: deg(Math.atan2(D.sun.x, D.sun.z)), sel: deg(Math.asin(D.skySun.y)), saz: deg(Math.atan2(D.skySun.x, D.skySun.z)),
      col: D.col, I: D.I, turb: D.turb, ray: D.ray, mie: D.mie, fog: D.fog, near: D.near, far: D.far, exp: D.exp, env: D.env, night: 0, dome: '#000000', domeA: 0, stars: 0, lum: 1 }),
    flat({ tod: 0.78, el: 7, az: 250, sel: 1.2, saz: 250, col: '#ff9a5a', I: 2.1, turb: 6, ray: 3, mie: 0.008, fog: '#d29c7e', near: 300, far: 1900, exp: 0.85, env: 0.45, night: 0.35, dome: '#000000', domeA: 0, stars: 0, lum: 0.62 }),
    flat({ tod: 0, el: 38, az: 20, sel: -12, saz: 300, col: '#9db2ff', I: 0.38, turb: 2, ray: 1, mie: 0.001, fog: '#0d1628', near: 120, far: 1100, exp: 0.95, env: 0.1, night: 1, dome: '#02040c', domeA: 1, stars: 1, lum: 0.08 }),
    flat({ tod: 0.25, el: 5, az: 105, sel: 1.8, saz: 105, col: '#ffbf98', I: 1.7, turb: 4, ray: 2.6, mie: 0.005, fog: '#c7b3b0', near: 300, far: 1900, exp: 0.85, env: 0.42, night: 0.2, dome: '#000000', domeA: 0, stars: 0, lum: 0.6 }),
  ];
  // cloud: hides sky/sun, dims the sun light; fw: how much the weather's own fog (grey, near, far) replaces the time-of-day fog
  const WP = [
    flat({ dim: 0, cloud: 0, rain: 0, snow: 0, fogw: 0, storm: 0, wind: 0, grip: 1, grey: '#9aa3ad', near: 400, far: 2400, fw: 0 }),
    flat({ dim: 0.08, cloud: 1, rain: 0, snow: 0, fogw: 0, storm: 0, wind: 0.15, grip: 1, grey: '#a3aab2', near: 250, far: 1500, fw: 0.6 }),
    flat({ dim: 0.2, cloud: 1, rain: 0.7, snow: 0, fogw: 0, storm: 0, wind: 0.3, grip: 0.82, grey: '#7c848d', near: 70, far: 650, fw: 1 }),
    flat({ dim: 0.34, cloud: 1, rain: 1, snow: 0, fogw: 0, storm: 1, wind: 1, grip: 0.78, grey: '#5d646d', near: 50, far: 480, fw: 1 }),
    flat({ dim: 0, cloud: 0.7, rain: 0, snow: 0, fogw: 1, storm: 0, wind: 0, grip: 1, grey: '#c3c8cc', near: 25, far: 210, fw: 1 }),
    flat({ dim: 0.04, cloud: 1, rain: 0, snow: 1, fogw: 0, storm: 0, wind: 0.35, grip: 0.55, grey: '#c8cdd3', near: 50, far: 520, fw: 1 }),
  ];
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(SAVE) || '{}'); } catch { }
  let tIdx = (saved.t | 0) % TIMES.length, wIdx = (saved.w | 0) % WEATHERS.length;
  const tc = { ...TP[tIdx] }, wc = { ...WP[wIdx] };
  let tFrom = { ...tc }, tTo = TP[tIdx], tU = 1, wFrom = { ...wc }, wTo = WP[wIdx], wU = 1;
  const lerpInto = (out, a, b, k) => { for (const key in out) out[key] = (1 - k) * a[key] + k * b[key]; }; // exact b at k = 1
  const ease = u => u * u * (3 - 2 * u);
  function setTime(i, instant) {
    tIdx = i; Object.assign(tFrom, tc); tTo = { ...TP[i] };
    const sh = (a, b) => a + ((b - a) % 360 + 540) % 360 - 180; // shortest way round
    tTo.az = sh(tc.az, tTo.az); tTo.saz = sh(tc.saz, tTo.saz);
    tTo.tod = tc.tod + ((TP[i].tod - tc.tod) % 1 + 1) % 1; // always forward in time
    tU = instant ? 1 : 0; if (instant) Object.assign(tc, tTo);
  }
  function setWeather(i, instant) { wIdx = i; Object.assign(wFrom, wc); wTo = WP[i]; wU = instant ? 1 : 0; if (instant) Object.assign(wc, wTo); }
  const save = () => localStorage.setItem(SAVE, JSON.stringify({ t: tIdx, w: wIdx }));

  // ---------------- shared bits ----------------
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'; // same output path as built-in materials
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const root = new THREE.Group(); root.name = 'atmosphere'; scene.add(root);

  // ---------------- sky dome (night sky / overcast / fog), stars, moon ----------------
  const domeU = { uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uA: { value: 0 } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(2500, 32, 16), new THREE.ShaderMaterial({
    uniforms: domeU, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uTop, uHor; uniform float uA; varying vec3 vP; void main(){ float h = normalize(vP).y; gl_FragColor = vec4(mix(uHor, uTop, smoothstep(-0.02, 0.45, h)), uA);' + OUT,
  }));
  dome.renderOrder = -3; dome.frustumCulled = false;
  const NS = 1800, sp = new Float32Array(NS * 3), ss = new Float32Array(NS);
  for (let i = 0, s = 99; i < NS; i++) {
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const y = 0.03 + r() * 0.97, a = r() * Math.PI * 2, h = Math.sqrt(1 - y * y);
    sp.set([Math.cos(a) * h * 2300, y * 2300, Math.sin(a) * h * 2300], i * 3); ss[i] = 0.9 + Math.pow(r(), 6) * 2.6;
  }
  const starG = new THREE.BufferGeometry(); starG.setAttribute('position', new THREE.BufferAttribute(sp, 3)); starG.setAttribute('size', new THREE.BufferAttribute(ss, 1));
  const starU = { uA: { value: 0 }, uT: { value: 0 } };
  const stars = new THREE.Points(starG, new THREE.ShaderMaterial({
    uniforms: starU, ...additive, fog: false,
    vertexShader: 'attribute float size; uniform float uT; varying float vB; void main(){ vB = 0.75 + 0.25 * sin(uT * 3.0 + position.x * 0.37 + position.z * 0.11); gl_PointSize = size; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float uA; varying float vB; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * vB * uA * smoothstep(0.5, 0.1, d), 1.0);' + OUT,
  }));
  stars.renderOrder = -2; stars.frustumCulled = false;
  const moonTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    let gr = g.createRadialGradient(128, 128, 20, 128, 128, 128); gr.addColorStop(0, 'rgba(190,205,255,0.35)'); gr.addColorStop(1, 'rgba(190,205,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    gr = g.createRadialGradient(120, 120, 4, 128, 128, 34); gr.addColorStop(0, '#fffdf2'); gr.addColorStop(1, '#d9d6c8');
    g.fillStyle = gr; g.beginPath(); g.arc(128, 128, 34, 0, 7); g.fill();
    g.fillStyle = 'rgba(120,120,115,0.35)';
    for (const [x, y, r] of [[116, 118, 9], [138, 112, 6], [132, 140, 11], [112, 142, 5], [146, 132, 4]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const moon = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshBasicMaterial({ map: moonTex, transparent: true, depthWrite: false, fog: false, opacity: 0 }));
  moon.renderOrder = -1;
  root.add(dome, stars, moon);

  // ---------------- street lamps: glowing heads + warm light pools on the road (one draw call each) ----------------
  const L = world.lamps || [], NL = L.length / 3;
  const headP = new Float32Array(NL * 3), poolP = new Float32Array(NL * 12), poolUV = new Float32Array(NL * 8), poolI = [];
  for (let i = 0; i < NL; i++) {
    const a = L[i * 3 + 2], hx = L[i * 3] + Math.sin(a) * 1.5, hz = L[i * 3 + 1] - Math.cos(a) * 1.5; // head = 1.5 m towards the road (world.js lamp code)
    headP.set([hx, 7.2, hz], i * 3);
    const R = 7.5, px = hx + Math.sin(a) * 0.8, pz = hz - Math.cos(a) * 0.8;
    poolP.set([px - R, 0.13, pz - R, px + R, 0.13, pz - R, px + R, 0.13, pz + R, px - R, 0.13, pz + R], i * 12);
    poolUV.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8); const b = i * 4; poolI.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  const lampU = { uK: { value: 0 }, uFar: { value: 600 }, uScale: { value: 500 }, uSize: { value: 2.2 }, uCol: { value: new THREE.Color('#ffc47a') } };
  const headG = new THREE.BufferGeometry(); headG.setAttribute('position', new THREE.BufferAttribute(headP, 3));
  const halos = new THREE.Points(headG, new THREE.ShaderMaterial({
    uniforms: lampU, ...additive, fog: false,
    vertexShader: 'uniform float uScale, uSize, uFar; varying float vF; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vF = 1.0 - smoothstep(uFar * 0.5, uFar, -mv.z); gl_PointSize = clamp(uSize * uScale / -mv.z, 1.5, 0.05 * uScale); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uK; uniform vec3 uCol; varying float vF; void main(){ float r = max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0); float g = r * r * r * 0.55 + pow(r, 14.0) * 1.6; gl_FragColor = vec4(uCol * g * uK * vF, 1.0);' + OUT,
  }));
  const poolG = new THREE.BufferGeometry(); poolG.setAttribute('position', new THREE.BufferAttribute(poolP, 3)); poolG.setAttribute('uv', new THREE.BufferAttribute(poolUV, 2)); poolG.setIndex(poolI);
  const pools = new THREE.Mesh(poolG, new THREE.ShaderMaterial({
    uniforms: lampU, ...additive, fog: false,
    vertexShader: 'uniform float uFar; varying vec2 vUv; varying float vF; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vF = 1.0 - smoothstep(uFar * 0.4, uFar * 0.8, -mv.z); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uK; uniform vec3 uCol; varying vec2 vUv; varying float vF; void main(){ float r = length(vUv - 0.5) * 2.0; float g = pow(max(0.0, 1.0 - r), 1.8); gl_FragColor = vec4(uCol * g * uK * vF * 0.55, 1.0);' + OUT,
  }));
  halos.frustumCulled = pools.frustumCulled = false; // spread over the whole village
  if (NL) root.add(pools, halos);

  // ---------------- rain streaks and snowflakes: positions wrap around the camera in the shader (no CPU work) ----------------
  const NR = ctx.LITE ? 4000 : 6000, NF = ctx.LITE ? 3500 : 5000;
  const rnd = n => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = Math.random(); return a; };
  const rs = rnd(NR * 3), rSeed = new Float32Array(NR * 6), rTail = new Float32Array(NR * 2);
  for (let i = 0; i < NR; i++) { rSeed.set([rs[i * 3], rs[i * 3 + 1], rs[i * 3 + 2], rs[i * 3], rs[i * 3 + 1], rs[i * 3 + 2]], i * 6); rTail[i * 2 + 1] = 1; }
  const rainG = new THREE.BufferGeometry(); rainG.setAttribute('position', new THREE.BufferAttribute(rSeed, 3)); rainG.setAttribute('tail', new THREE.BufferAttribute(rTail, 1));
  const WRAP = `vec3 wrapCam(vec3 p, vec3 B) { return mod(p - uCam + B * 0.5, B) - B * 0.5 + uCam; }\n`;
  const rainU = { uT: { value: 0 }, uCam: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3(0, -21, 0) }, uCol: { value: new THREE.Color() }, uA: { value: 0 } };
  const rain = new THREE.LineSegments(rainG, new THREE.ShaderMaterial({
    uniforms: rainU, transparent: true, depthWrite: false, fog: false,
    vertexShader: 'uniform float uT; uniform vec3 uCam, uVel; attribute float tail; varying float vA;\n' + WRAP +
      'void main(){ vec3 B = vec3(46.0, 26.0, 46.0); vec3 p = wrapCam(position * B + uVel * uT, B) - normalize(uVel) * 1.1 * tail; vec4 mv = modelViewMatrix * vec4(p, 1.0);' +
      ' vA = (1.0 - smoothstep(10.0, 23.0, length(mv.xyz))) * (1.0 - 0.8 * tail); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uCol; uniform float uA; varying float vA; void main(){ gl_FragColor = vec4(uCol, uA * vA);' + OUT,
  }));
  const snowG = new THREE.BufferGeometry(); snowG.setAttribute('position', new THREE.BufferAttribute(rnd(NF * 3), 3));
  const snowU = { uT: { value: 0 }, uCam: rainU.uCam, uWind: { value: new THREE.Vector2() }, uCol: { value: new THREE.Color() }, uA: { value: 0 }, uScale: lampU.uScale };
  const snow = new THREE.Points(snowG, new THREE.ShaderMaterial({
    uniforms: snowU, transparent: true, depthWrite: false, fog: false,
    vertexShader: 'uniform float uT, uScale; uniform vec3 uCam; uniform vec2 uWind; varying float vA;\n' + WRAP +
      'void main(){ vec3 B = vec3(50.0, 26.0, 50.0); vec3 p = position * B + vec3(uWind.x * uT, -1.3 * uT, uWind.y * uT);' +
      ' p.x += sin(uT * 0.9 + position.y * 40.0) * 0.7; p.z += cos(uT * 0.7 + position.x * 40.0) * 0.7; p = wrapCam(p, B);' +
      ' vec4 mv = modelViewMatrix * vec4(p, 1.0); vA = 1.0 - smoothstep(14.0, 25.0, length(mv.xyz)); gl_PointSize = clamp(0.13 * uScale / -mv.z, 1.5, 12.0); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uCol; uniform float uA; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uCol, uA * vA * smoothstep(0.5, 0.25, d));' + OUT,
  }));
  rain.frustumCulled = snow.frustumCulled = false;
  root.add(rain, snow);

  // ---------------- lightning bolt: a camera-facing jagged ribbon far away ----------------
  const NB = 18, boltP = new Float32Array(NB * 2 * 3), boltI = [];
  for (let i = 0; i < NB - 1; i++) { const b = i * 2; boltI.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  const boltG = new THREE.BufferGeometry(); boltG.setAttribute('position', new THREE.BufferAttribute(boltP, 3)); boltG.setIndex(boltI);
  const bolt = new THREE.Mesh(boltG, new THREE.MeshBasicMaterial({ color: '#dfe8ff', ...additive, fog: false, side: THREE.DoubleSide, opacity: 0 }));
  bolt.frustumCulled = false; bolt.visible = false; root.add(bolt);
  const bv = new THREE.Vector3(), bs = new THREE.Vector3(), camV = new THREE.Vector3();
  function makeBolt(dist, ang) {
    const cx = camera.position.x + Math.sin(ang) * dist, cz = camera.position.z + Math.cos(ang) * dist;
    bs.set(Math.cos(ang), 0, -Math.sin(ang)).multiplyScalar(2.5); // across the line of sight
    let x = cx, z = cz;
    for (let i = 0; i < NB; i++) {
      const y = 380 * (1 - i / (NB - 1));
      if (i) { x += (Math.random() - 0.5) * 50; z += (Math.random() - 0.5) * 50; }
      bv.set(x, y, z);
      boltP.set([bv.x - bs.x, y, bv.z - bs.z, bv.x + bs.x, y, bv.z + bs.z], i * 6);
    }
    boltG.attributes.position.needsUpdate = true;
  }

  // ---------------- car lights: two shadowless SpotLights + lens glow + beams, red tail lights ----------------
  const cl = new THREE.Group(); cl.name = 'carLights';
  const spots = [-1, 1].map(() => { const s = new THREE.SpotLight('#fff1dc', 0, 90, 0.5, 0.6, 1.5); s.visible = false; cl.add(s, s.target); return s; });
  const headMat = new THREE.SpriteMaterial({ map: glowTex, color: '#fff6e6', ...additive, opacity: 0 });
  const tailMat = new THREE.SpriteMaterial({ map: glowTex, color: '#ff1a10', ...additive, opacity: 0 });
  const heads = [-1, 1].map(() => new THREE.Sprite(headMat)), tails = [-1, 1].map(() => new THREE.Sprite(tailMat));
  const beamU = { uA: { value: 0 }, uCol: { value: new THREE.Color('#fff3df') } };
  const beamMat = new THREE.ShaderMaterial({
    uniforms: beamU, ...additive, side: THREE.DoubleSide, fog: false,
    vertexShader: 'varying float vV, vC; varying vec3 vN, vD; void main(){ vV = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vD = normalize(-mv.xyz); vC = smoothstep(2.0, 9.0, length(mv.xyz)); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uA; uniform vec3 uCol; varying float vV, vC; varying vec3 vN, vD; void main(){ float e = pow(abs(dot(normalize(vN), normalize(vD))), 2.0); gl_FragColor = vec4(uCol * uA * e * vC * pow(1.0 - vV, 1.6), 1.0);' + OUT, // vC: fades out when the camera is inside the beam
  });
  let beams = null;
  cl.add(...heads, ...tails);
  function fitLights() {
    const m = ctx.carModel; if (!m) return;
    const w = m.width, len = m.length, h = m.height || 1.3;
    [-1, 1].forEach((s, i) => {
      spots[i].position.set(s * w * 0.32, h * 0.47, len / 2 - 0.2); spots[i].target.position.set(s * w * 0.3, 0, len / 2 + 24);
      heads[i].position.set(s * w * 0.32, h * 0.47, len / 2 + 0.04); heads[i].scale.setScalar(0.6);
      tails[i].position.set(s * w * 0.25, h * 0.64, -len / 2 - 0.1); tails[i].scale.setScalar(0.45);
    });
    if (beams) { cl.remove(beams); beams.geometry.dispose(); }
    const cone = s => new THREE.CylinderGeometry(3.4, 0.09, 20, 14, 1, true).translate(0, 10, 0).rotateX(Math.PI / 2 + 0.05).translate(s * w * 0.32, h * 0.47, len / 2);
    const g = mergeGeometries([cone(-1), cone(1)]); // uv.y: 0 at the lamp, 1 at the far end
    beams = new THREE.Mesh(g, beamMat); beams.visible = false; cl.add(beams);
    m.group.add(cl);
  }
  fitLights();
  // car.js gives the car's materials their own envMap, so scene.environmentIntensity never reaches them: scale them along
  // (else the car glows at night), and light the model's own lamp materials (grey emissive = head, red emissive = tail)
  const carMats = []; // {m, env, ei, kind: 0 other | 1 head | 2 tail}
  function restoreCarMats() { for (const c of carMats) { c.m.envMapIntensity = c.env; if (c.kind) c.m.emissiveIntensity = c.ei; } }
  function grabCarMats() {
    restoreCarMats(); carMats.length = 0;
    const seen = new Set();
    ctx.carModel?.group.traverse(o => {
      const m = o.material; if (!o.isMesh || !m || seen.has(m) || !('envMapIntensity' in m)) return; seen.add(m);
      const e = m.emissive, kind = !e ? 0 : e.r > 0.1 && e.g < 0.05 ? 2 : e.r > 0.2 && Math.abs(e.r - e.b) < 0.05 ? 1 : 0;
      carMats.push({ m, env: m.envMapIntensity, ei: m.emissiveIntensity, kind });
    });
  }
  grabCarMats();

  // ---------------- sound: rain + wind loops (filtered noise), thunder ----------------
  let snd = null;
  function buildSound() {
    const ac = ctx.audio.ctx, buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type, f, q) => {
      const s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
      s.buffer = buf; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0;
      s.connect(fl); fl.connect(g); g.connect(ctx.audio.master); s.start(0, Math.random() * 2); return { g, fl };
    };
    const rainL = loop('bandpass', 2600, 0.5), windL = loop('lowpass', 420, 1.2);
    const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 0.11; lg.gain.value = 220; lfo.connect(lg); lg.connect(windL.fl.frequency); lfo.start();
    snd = { buf, rain: rainL.g, wind: windL.g };
  }
  function thunder(k) {
    const a = ctx.audio; if (!snd || a.muted) return;
    const ac = a.ctx, t0 = ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = snd.buf; s.loop = true; s.playbackRate.value = 0.55; f.type = 'lowpass';
    f.frequency.setValueAtTime(250 + 700 * k, t0); f.frequency.exponentialRampToValueAtTime(70, t0 + 3.5);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.3 + 0.9 * k, t0 + 0.08);
    g.gain.exponentialRampToValueAtTime(0.25 + 0.3 * k, t0 + 0.9); g.gain.exponentialRampToValueAtTime(0.001, t0 + 4.5);
    s.connect(f); f.connect(g); g.connect(a.master); s.start(t0, Math.random() * 1.5); s.stop(t0 + 4.6);
  }

  // ---------------- composition ----------------
  let enabled = true, lightsOn = false, autoPrev = null, flashK = 0, boltT = 9, strikeT = -1, thunderT = -1, thunderK = 0, time = 0, settled = false;
  const last = { night: -1, wet: -1, snow: -1 };
  const fogC = new THREE.Color(), tmpC = new THREE.Color(), FLASH = new THREE.Color('#c9d6ff');
  function worldHooks(night, wet, snowK) {
    if (Math.abs(night - last.night) > 1e-3 || (night === 0) !== (last.night === 0)) { last.night = night; world.setNight?.(night); }
    if (Math.abs(wet - last.wet) > 1e-3 || (wet === 0) !== (last.wet === 0)) { last.wet = wet; world.setWet?.(wet); }
    if (Math.abs(snowK - last.snow) > 1e-3 || (snowK === 0) !== (last.snow === 0)) { last.snow = snowK; world.setSnow?.(snowK); }
  }
  function restore() { // main.js's default look, exactly
    sun.copy(D.sun); su.sunPosition.value.copy(D.skySun); light.color.copy(D.col); light.intensity = D.I;
    su.turbidity.value = D.turb; su.rayleigh.value = D.ray; su.mieCoefficient.value = D.mie;
    scene.fog.color.copy(D.fog); scene.fog.near = D.near; scene.fog.far = D.far;
    renderer.toneMappingExposure = D.exp; scene.environmentIntensity = D.env;
    dome.visible = stars.visible = moon.visible = pools.visible = halos.visible = rain.visible = snow.visible = bolt.visible = false;
    worldHooks(0, 0, 0);
  }
  function compose() {
    const t = tc, w = wc, ow = Math.max(w.cloud, w.fogw); // how much of the sky clouds / fog hide
    sun.setFromSphericalCoords(1, rad(90 - t.el), rad(t.az));
    su.sunPosition.value.setFromSphericalCoords(1, rad(90 - t.sel), rad(t.saz));
    light.color.setRGB(t.colR, t.colG, t.colB).lerp(FLASH, flashK);
    light.intensity = t.I * (1 - 0.9 * w.cloud) * (1 - 0.4 * w.fogw) + flashK * 4;
    su.turbidity.value = t.turb + 8 * w.cloud; su.rayleigh.value = t.ray; su.mieCoefficient.value = t.mie;
    tmpC.setRGB(w.greyR, w.greyG, w.greyB).multiplyScalar(t.lum);
    fogC.setRGB(t.fogR, t.fogG, t.fogB).lerp(tmpC, Math.max(w.cloud * 0.85, w.fogw)).lerp(FLASH, flashK * 0.35);
    scene.fog.color.copy(fogC);
    scene.fog.near = (1 - w.fw) * t.near + w.fw * w.near; scene.fog.far = (1 - w.fw) * t.far + w.fw * w.far;
    renderer.toneMappingExposure = t.exp * (1 - w.dim) + flashK * 0.35;
    scene.environmentIntensity = t.env * (1 - 0.35 * w.cloud) + flashK * 0.8;
    const dA = 1 - (1 - t.domeA) * (1 - ow);
    dome.visible = dA > 0.002; domeU.uA.value = dA;
    domeU.uTop.value.setRGB(t.domeR, t.domeG, t.domeB).lerp(tmpC.copy(fogC).multiplyScalar(0.8), ow); domeU.uHor.value.copy(fogC);
    const sk = t.stars * (1 - ow);
    stars.visible = sk > 0.002; starU.uA.value = sk;
    moon.visible = sk > 0.002; moon.material.opacity = sk;
    lampU.uK.value = t.night; pools.visible = halos.visible = t.night > 0.002;
    lampU.uFar.value = Math.min(650, scene.fog.far); lampU.uSize.value = 2.2 * (1 + 1.2 * w.fogw + 0.5 * w.rain);
    const lit = Math.max(0.12, t.lum);
    rain.visible = w.rain > 0.01; rainU.uA.value = 0.5 + 0.2 * flashK; rainU.uCol.value.setRGB(0.75, 0.78, 0.82).multiplyScalar(lit * 1.2 + flashK + t.night * 0.25);
    rainG.setDrawRange(0, Math.floor(NR * w.rain) * 2); rainU.uVel.value.set(w.wind * 7, -21, w.wind * 2.5);
    snow.visible = w.snow > 0.01; snowU.uA.value = 0.9; snowU.uCol.value.setRGB(1, 1, 1).multiplyScalar(Math.max(0.25, lit) + t.night * 0.2);
    snowG.setDrawRange(0, Math.floor(NF * w.snow)); snowU.uWind.value.set(1.5 + w.wind * 3, 0.6);
    bolt.visible = flashK > 0.01 && strikeT >= 0; bolt.material.opacity = Math.min(1, flashK * 1.5);
    worldHooks(t.night, w.rain, w.snow);
  }
  function expose() {
    ctx.timeOfDay = enabled ? ((tc.tod % 1) + 1) % 1 : 0.5;
    ctx.isNight = enabled && tc.night > 0.5;
    ctx.weather = enabled ? WEATHERS[wIdx][0] : 'sunny';
    ctx.weatherName = enabled ? WEATHERS[wIdx][1] : 'słonecznie';
  }
  function applyGrip() { const c = ctx.car; if (!c) return; const g = enabled ? wc.grip : 1; if (c.env) c.env.grip = g; else c.env = { grip: g }; }
  // the spots join the scene the first time the lights go on and then stay (intensity 0 when off): every change in the number
  // of lights recompiles all shaders, a visible hitch. Only setEnabled(false) takes them out again.
  function setLights(on) { lightsOn = on; if (on) spots.forEach(s => { s.visible = true; }); if (beams) beams.visible = on; }

  ctx.on('car', () => { fitLights(); grabCarMats(); applyGrip(); });
  ctx.help.push(['T', 'pora dnia'], ['Y', 'pogoda'], ['L', 'światła auta']);
  setTime(tIdx, true); setWeather(wIdx, true); expose(); applyGrip();

  function update(dt) {
    time += dt; if (time > 3600) time -= 3600;
    if (tU < 1) { tU = Math.min(1, tU + dt / TRANS); lerpInto(tc, tFrom, tTo, ease(tU)); }
    if (wU < 1) { wU = Math.min(1, wU + dt / TRANS); lerpInto(wc, wFrom, wTo, ease(wU)); }
    // lightning: random strikes while stormy; thunder arrives at the speed of sound
    if (wc.storm > 0.5 && (boltT -= dt) < 0) {
      boltT = 5 + Math.random() * 11; strikeT = 0;
      const dist = 450 + Math.random() * 1100; camera.getWorldDirection(camV); makeBolt(dist, Math.atan2(camV.x, camV.z) + (Math.random() - 0.5) * 1.6); // mostly in view
      thunderT = dist / 343; thunderK = 1 - (dist - 450) / 1100;
    }
    if (strikeT >= 0) {
      strikeT += dt; const s = strikeT;
      flashK = s < 0.07 ? 1 : s < 0.14 ? 0.15 : s < 0.2 ? 0.85 : Math.max(0, 0.85 * Math.exp(-(s - 0.2) * 9));
      if (s > 0.8) { strikeT = -1; flashK = 0; }
    }
    if (thunderT >= 0 && (thunderT -= dt) < 0) thunder(thunderK);
    const def = tIdx === 0 && wIdx === 0 && tU >= 1 && wU >= 1 && flashK === 0;
    if (def) { if (!settled) restore(); settled = true; } else { settled = false; compose(); }
    expose(); applyGrip();
    // automatic headlights: switch on at dusk / in fog or storm, off again when it clears (L overrides until the next change)
    const auto = tc.night > 0.3 || wc.fogw > 0.5 || wc.storm > 0.5;
    if (auto !== autoPrev) { autoPrev = auto; setLights(auto); }
    // sound
    if (!snd && ctx.audio.ctx) buildSound();
    if (snd) {
      const t0 = ctx.audio.ctx.currentTime, m = ctx.audio.muted ? 0 : 1;
      snd.rain.gain.setTargetAtTime(m * wc.rain * 0.16, t0, 0.4);
      snd.wind.gain.setTargetAtTime(m * (wc.wind * 0.3 + wc.snow * 0.06), t0, 0.4);
    }
  }

  function afterCamera() {
    const cp = camera.position;
    dome.position.copy(cp); stars.position.copy(cp);
    if (moon.visible) { camV.setFromSphericalCoords(2200, rad(90 - tc.el), rad(tc.az)); moon.position.copy(cp).add(camV); moon.lookAt(cp); }
    rainU.uCam.value.copy(cp); rainU.uT.value = time; snowU.uT.value = time; starU.uT.value = time;
    lampU.uScale.value = renderer.domElement.height / (2 * Math.tan(rad(camera.fov) / 2));
    // car lights: dim parking glow by day, bright at night; brake lights flare up
    const inp = ctx.mode === 'drive' ? ctx.input() : null, brake = !!(inp && inp.brake && ctx.car && ctx.car.fwd > 0.3);
    const nk = tc.night, on = lightsOn ? 1 : 0;
    headMat.opacity = on * (0.35 + 0.65 * nk);
    tailMat.opacity = on * (0.35 + 0.35 * nk) + (brake ? 0.45 + 0.3 * nk : 0);
    const tsc = brake ? 0.7 : 0.45; tails[0].scale.setScalar(tsc); tails[1].scale.setScalar(tsc);
    spots.forEach(s => { s.intensity = on * 60; });
    const envK = scene.environmentIntensity / D.env; // exactly 1 in the default look
    for (const c of carMats) {
      c.m.envMapIntensity = c.env * envK;
      if (c.kind === 1) c.m.emissiveIntensity = c.ei * (1 + on * (1 + 4 * nk));
      else if (c.kind === 2) c.m.emissiveIntensity = c.ei * (1 + on * (1.5 + 3 * nk) + (brake ? 5 + 4 * nk : 0));
    }
    if (beams) { beamU.uA.value = on * Math.min(0.3, 0.05 * nk + 0.16 * wc.fogw + 0.1 * wc.rain + 0.08 * wc.snow); beams.visible = lightsOn && beamU.uA.value > 0.005; }
  }

  function key(code, down, e) {
    if (!down || e?.repeat || ctx.mode !== 'drive') return;
    if (code === 'KeyT') { setTime((tIdx + 1) % TIMES.length); save(); ctx.flash('Pora dnia: ' + TIMES[tIdx], '#ffd36a'); }
    if (code === 'KeyY') { setWeather((wIdx + 1) % WEATHERS.length); save(); boltT = 1.5; ctx.flash('Pogoda: ' + WEATHERS[wIdx][1], '#8fd0ff'); }
    if (code === 'KeyL') { setLights(!lightsOn); ctx.flash(lightsOn ? 'Światła: włączone' : 'Światła: wyłączone', '#fff2b0'); }
  }

  function setEnabled(on) {
    if (on === enabled) return;
    enabled = on;
    if (!on) {
      strikeT = thunderT = -1; flashK = 0; settled = true;
      restore(); restoreCarMats(); setLights(false); spots.forEach(s => { s.visible = false; }); cl.visible = false; root.visible = false; autoPrev = null;
      if (snd) { const t0 = ctx.audio.ctx.currentTime; snd.rain.gain.setTargetAtTime(0, t0, 0.1); snd.wind.gain.setTargetAtTime(0, t0, 0.1); }
      expose(); applyGrip();
    } else {
      // come back from the plain default look, blending into the saved time / weather
      root.visible = true; cl.visible = true;
      Object.assign(tc, TP[0]); Object.assign(wc, WP[0]); const ti = tIdx, wi = wIdx;
      setTime(ti); setWeather(wi); settled = false;
      expose(); applyGrip();
    }
  }

  return { update, afterCamera, key, setEnabled, strike: () => { boltT = 0; } }; // strike(): test hook (fires in storm only)
}
