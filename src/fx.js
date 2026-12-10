// Tyre smoke, skid marks, engine + tyre audio.
import * as THREE from 'three';

export class Smoke {
  constructor(scene, max = 600) {
    this.max = max; this.i = 0; this.wasLive = true; // first update uploads the initial state
    this.p = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.age = new Float32Array(max).fill(99); this.life = new Float32Array(max).fill(1);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: new THREE.CanvasTexture(c) }, scale: { value: 600 }, col: { value: new THREE.Color('#e4e4e6') }, fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 1000 } },
      vertexShader: `attribute float size; attribute float alpha; varying float vA; uniform float scale;
        void main(){ vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 col; varying float vA;
        void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(col, t.a * vA); }`,
      transparent: true, depthWrite: false
    });
    this.mat = mat;
    this.pts = new THREE.Points(g, mat); this.pts.frustumCulled = false; scene.add(this.pts);
  }
  emit(x, y, z, vx, vz, strength) {
    const i = this.i = (this.i + 1) % this.max;
    this.p[i * 3] = x + (Math.random() - 0.5) * 0.3; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z + (Math.random() - 0.5) * 0.3;
    this.vel[i * 3] = vx * 0.25 + (Math.random() - 0.5) * 1.2; this.vel[i * 3 + 1] = 0.5 + Math.random() * 0.8; this.vel[i * 3 + 2] = vz * 0.25 + (Math.random() - 0.5) * 1.2;
    this.age[i] = 0; this.life[i] = 0.9 + Math.random() * 1.1 * strength; this.size[i] = 0.6;
  }
  update(dt) {
    let live = 0;
    for (let i = 0; i < this.max; i++) {
      const a = this.age[i] += dt, t = a / this.life[i];
      if (t >= 1) { this.alpha[i] = 0; continue; }
      live++;
      this.p[i * 3] += this.vel[i * 3] * dt; this.p[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.vel[i * 3] *= 1 - dt * 1.5; this.vel[i * 3 + 2] *= 1 - dt * 1.5; this.vel[i * 3 + 1] *= 1 - dt * 0.6;
      this.size[i] = 0.7 + t * 3.2; this.alpha[i] = Math.min(1, a * 6) * (1 - t) * 0.2;
    }
    if (!live && !this.wasLive) return; // no smoke: nothing changed, skip re-uploading 600 particles every frame
    this.wasLive = live > 0;
    const g = this.pts.geometry; g.attributes.position.needsUpdate = g.attributes.size.needsUpdate = g.attributes.alpha.needsUpdate = true;
  }
}

export class Skids {
  constructor(scene, max = 5000) {
    this.max = max; this.n = 0; this.last = [null, null];
    this.pos = new Float32Array(max * 4 * 3); this.col = new Float32Array(max * 4 * 4);
    const g = new THREE.BufferGeometry(), idx = [];
    for (let i = 0; i < max; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, color: '#151515' }));
    this.mesh.frustumCulled = false; scene.add(this.mesh);
  }
  add(w, x, z, yaw, alpha) { // w = rear wheel 0/1
    const prev = this.last[w];
    if (alpha <= 0.02 || !prev) { this.last[w] = alpha > 0.02 ? [x, z] : null; return; }
    const dx = x - prev[0], dz = z - prev[1], l = Math.hypot(dx, dz);
    if (l < 0.25) return;
    if (l > 3) { this.last[w] = [x, z]; return; }
    const hw = 0.13, nx = -dz / l * hw, nz = dx / l * hw, i = this.n++ % this.max;
    const P = this.pos, C = this.col, y = 0.07;
    P.set([prev[0] + nx, y, prev[1] + nz, prev[0] - nx, y, prev[1] - nz, x + nx, y, z + nz, x - nx, y, z - nz], i * 12);
    for (let k = 0; k < 4; k++) C.set([1, 1, 1, alpha * 0.75], i * 16 + k * 4);
    this.last[w] = [x, z];
    const g = this.mesh.geometry; g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
  }
}

export class Audio {
  // Engine = two real recorded loops (CC0, opengameart "racing car engine sound loops") pitched by RPM and cross-faded,
  // with a throttle-dependent low-pass (muffled off-throttle). Tyre squeal = wavering tone + filtered noise.
  constructor() { this.ctx = null; this.muted = false; }
  start() {
    if (this.ctx) return;
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = ctx.createGain(); this.master.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor(); this.master.connect(comp); comp.connect(ctx.destination);
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.Q.value = 0.9;
    this.eng = ctx.createGain(); this.eng.gain.value = 0;
    this.lp.connect(this.eng); this.eng.connect(this.master);
    this.layers = [];
    const load = (url, base) => fetch(url).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).then(buf => {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const g = ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(this.lp); src.start();
      this.layers.push({ src, g, base });
    });
    load('sfx/engine_low.wav', 43); load('sfx/engine_high.wav', 76.7);
    // tyre squeal
    this.sq = ctx.createGain(); this.sq.gain.value = 0; this.sq.connect(this.master);
    this.sqOsc = ctx.createOscillator(); this.sqOsc.type = 'triangle'; this.sqOsc.frequency.value = 820;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 7; lfoG.gain.value = 35; lfo.connect(lfoG); lfoG.connect(this.sqOsc.frequency); lfo.start();
    const og = ctx.createGain(); og.gain.value = 0.35; this.sqOsc.connect(og); og.connect(this.sq); this.sqOsc.start();
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true;
    this.bp = ctx.createBiquadFilter(); this.bp.type = 'bandpass'; this.bp.frequency.value = 1400; this.bp.Q.value = 1.5;
    const ng = ctx.createGain(); ng.gain.value = 0.5; ns.connect(this.bp); this.bp.connect(ng); ng.connect(this.sq); ns.start();
    this.hit = (v) => { // crash thump
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(110, ctx.currentTime); o.frequency.exponentialRampToValueAtTime(40, ctx.currentTime + 0.25);
      g.gain.setValueAtTime(Math.min(0.9, v / 12), ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3); o.connect(g); g.connect(this.master); o.start(); o.stop(ctx.currentTime + 0.3);
    };
    const noise = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate), nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.pop = (v = 1) => { // exhaust backfire: short filtered noise crack
      if (this.muted) return;
      const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime;
      n.buffer = noise; f.type = 'lowpass'; f.frequency.value = 900 + Math.random() * 900;
      g.gain.setValueAtTime(0.9 * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      n.connect(f); f.connect(g); g.connect(this.master); n.start(t); n.stop(t + 0.15);
    };
    this.boom = () => { if (!this.muted) { this.pop(1.4); setTimeout(() => this.pop(0.7), 90); } };
    // horn: two detuned square tones while held
    this.hornG = ctx.createGain(); this.hornG.gain.value = 0; this.hornG.connect(this.master);
    for (const fq of [392, 494]) { const o = ctx.createOscillator(), lp = ctx.createBiquadFilter(); o.type = 'square'; o.frequency.value = fq; lp.type = 'lowpass'; lp.frequency.value = 1800; o.connect(lp); lp.connect(this.hornG); o.start(); }
    this.horn = on => this.hornG.gain.setTargetAtTime(on && !this.muted ? 0.18 : 0, ctx.currentTime, 0.02);
  }
  update(rpm, thr, squeal, cyl = 6, red = 7000) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, f = rpm / 60 * cyl / 2; // firing frequency
    const x = Math.min(1, Math.max(0, (rpm / red - 0.25) / 0.5)); // 0 = low layer, 1 = high layer
    for (const L of this.layers) {
      L.src.playbackRate.setTargetAtTime(Math.min(6, f / L.base), t, 0.03);
      const w = L.base < 50 ? Math.cos(x * Math.PI / 2) : Math.sin(x * Math.PI / 2);
      L.g.gain.setTargetAtTime(w, t, 0.05);
    }
    this.lp.frequency.setTargetAtTime(700 + rpm * 0.25 + thr * 5000, t, 0.06);
    this.eng.gain.setTargetAtTime(this.muted ? 0 : (0.22 + thr * 0.3) * (0.7 + 0.3 * rpm / red), t, 0.06);
    this.sq.gain.setTargetAtTime(this.muted ? 0 : Math.min(0.3, squeal * 0.3), t, 0.06);
    this.sqOsc.frequency.setTargetAtTime(760 + squeal * 160, t, 0.15);
  }
}

// ---------------- silly extras: nitro flames, neon underglow, fireworks ----------------
const glowTex = (() => { // soft round sprite
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,0.6)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
})();

export class Flames { // two exhaust flames; k = 0 off, 1 full nitro
  constructor(scene) {
    this.m = [0, 1].map(() => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#66aaff', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.visible = false; scene.add(s); return s; });
  }
  update(car, k, blue) {
    const sn = Math.sin(car.yaw), cs = Math.cos(car.yaw), back = (car.cfg.len || 4.5) / 2 + 0.15;
    this.m.forEach((s, i) => {
      s.visible = k > 0.02; if (!s.visible) return;
      const side = (i ? 0.45 : -0.45), len = (0.6 + Math.random() * 0.5) * k;
      s.position.set(car.x - sn * (back + len * 0.5) + cs * side, 0.35, car.z - cs * (back + len * 0.5) - sn * side);
      s.scale.set(0.5 + len, 0.5 + len, 1); s.material.color.set(blue ? '#5aa8ff' : '#ff8a2a');
    });
  }
}

export class Neon { // colour-cycling glow under the car
  constructor(scene) {
    this.m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: -10 }));
    this.m.visible = false; this.h = 0; scene.add(this.m);
  }
  update(car, dt) {
    if (!this.m.visible) return;
    this.h = (this.h + dt * 0.25) % 1; this.m.material.color.setHSL(this.h, 1, 0.55);
    this.m.position.set(car.x, 0.1, car.z); this.m.rotation.y = car.yaw; this.m.scale.set(3.6, 1, (car.cfg.len || 4.5) * 1.3);
  }
}

export class Fireworks {
  constructor(scene, max = 1500) {
    this.max = max; this.i = 0; this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3); this.c = new Float32Array(max * 3); this.age = new Float32Array(max).fill(9);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.c, 3));
    this.pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 2.4, map: glowTex, vertexColors: true, depthWrite: false, transparent: true, fog: false, toneMapped: false }) /* normal blend: additive vanishes against a bright day sky */);
    this.pts.frustumCulled = false; scene.add(this.pts); this.queue = []; this.wasLive = true; // first update parks all points below ground
  }
  burst(x, y, z, n = 180) {
    const col = new THREE.Color().setHSL(Math.random(), 1, 0.6);
    for (let k = 0; k < n; k++) {
      const i = this.i = (this.i + 1) % this.max, u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = Math.sqrt(1 - u * u), sp = 9 + Math.random() * 4;
      this.p.set([x, y, z], i * 3); this.v.set([r * Math.cos(a) * sp, u * sp, r * Math.sin(a) * sp], i * 3); this.c.set([col.r, col.g, col.b], i * 3); this.age[i] = 0;
    }
  }
  show(x, z, count) { for (let k = 0; k < count; k++) this.queue.push({ t: k * 0.35 + Math.random() * 0.2, x: x + (Math.random() - 0.5) * 40, z: z + (Math.random() - 0.5) * 40 }); }
  update(dt) {
    if (this.queue.length) this.queue = this.queue.filter(q => (q.t -= dt) > 0 || (this.burst(q.x, 28 + Math.random() * 14, q.z), false));
    let live = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.age[i] > 2.2) { this.p[i * 3 + 1] = -999; continue; }
      live++;
      this.age[i] += dt; this.v[i * 3 + 1] -= 6 * dt; const d = Math.exp(-dt * 1.2);
      for (let j = 0; j < 3; j++) { this.v[i * 3 + j] *= d; this.p[i * 3 + j] += this.v[i * 3 + j] * dt; }
    }
    if (!live && !this.wasLive) return; // no fireworks in the air: skip the upload
    this.wasLive = live > 0;
    this.pts.geometry.attributes.position.needsUpdate = this.pts.geometry.attributes.color.needsUpdate = true; // colour changes on each burst
  }
}
