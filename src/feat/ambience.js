// Ambience: the sound of Pszczółki + a car radio, all synthesised with WebAudio (no samples, no copyrighted music).
// Day: birds in trees and gardens, dogs behind fences, a rooster (mostly at dawn), a distant tractor on the fields, wind over
// open fields. Night: crickets, frogs near water, a tawny owl. Church bells (3D, from the church tower) every 5 real minutes
// and when the in-game clock passes 6:00 / 12:00 / 18:00 (Anioł Pański). Radio (B): 3 stations with procedural music,
// scheduled ahead on the audio clock, ducked under a loud engine; the choice persists in localStorage 'psz_radio'.
// Where the listener is decides what is heard: a 25 m grid built at init from map.trees / buildings / areas / water.

const STATIONS = [
  { name: 'Radio Pszczółki FM', fq: '98,3 MHz', song: 'Zespół Bzyk – „Miód na Pomorskiej”', bpm: 128, swing: 0 },
  { name: 'Rap Gdańsk', fq: '101,7 MHz', song: 'Kanciasty Bit – „Bity z Tczewskiej”', bpm: 88, swing: 0.17 },
  { name: 'Relaks', fq: '89,1 MHz', song: 'Żuławy o świcie', bpm: 72, swing: 0 },
];
const CHURCH = [136, 28, -17]; // x, y (tower), z
const BELLS = [196, 246.9, 293.7]; // G major peal
const BELL_PART = [[0.5, 0.5, 5], [1, 0.8, 3.5], [1.19, 0.45, 2.5], [1.5, 0.3, 2], [2, 0.55, 1.8], [2.52, 0.2, 1.2], [3.01, 0.18, 0.9], [4.2, 0.1, 0.6]]; // ratio, amp, decay s

// Radio Pszczółki FM: Am F C G, four-on-the-floor; melody phrases [step, midi, length in 16ths]
const DP_BASS = [33, 29, 36, 31], DP_STAB = [[57, 60, 64], [57, 60, 65], [55, 60, 64], [55, 59, 62]];
const DP_ARP = [[69, 72, 76, 81], [65, 69, 72, 77], [67, 72, 76, 79], [67, 71, 74, 79]];
const DP_MEL = [
  [[0, 76, 2], [2, 76, 2], [4, 74, 2], [6, 72, 2], [8, 74, 2], [10, 76, 4], [14, 69, 2]],
  [[0, 72, 2], [2, 72, 2], [4, 69, 2], [6, 72, 2], [8, 77, 4], [12, 76, 2], [14, 74, 2]],
  [[0, 76, 2], [2, 76, 2], [4, 74, 2], [6, 72, 2], [8, 79, 4], [12, 76, 4]],
  [[0, 74, 3], [3, 74, 1], [4, 71, 2], [6, 67, 2], [8, 71, 2], [10, 74, 6]],
  null, null, null,
  [[0, 74, 2], [2, 76, 2], [4, 74, 2], [6, 72, 2], [8, 71, 4], [12, 72, 2], [14, 71, 2]],
];
// Rap Gdańsk: Dm7 Bbmaj7 Gm7 A7, boom-bap
const RAP_BASS = [38, 34, 31, 33], RAP_EP = [[62, 65, 69, 72], [58, 62, 65, 69], [55, 58, 62, 65], [57, 61, 64, 67]];
const RAP_MEL = [
  [[0, 81, 3], [3, 77, 3], [6, 74, 2], [10, 72, 2], [12, 74, 4]],
  [[0, 77, 6], [8, 74, 4], [12, 70, 4]],
  [[0, 74, 3], [3, 70, 3], [6, 67, 2], [10, 70, 2], [12, 74, 4]],
  [[0, 73, 4], [4, 76, 4], [8, 79, 6]],
];
// Relaks: Cmaj7 Am7 Fmaj7 G6, two bars each
const CH_ROOT = [36, 33, 29, 31], CH_PAD = [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 64]];
const PENTA = [72, 74, 76, 79, 81, 84];
const byStep = phrases => phrases.map(p => { if (!p) return null; const a = new Array(16).fill(null); for (const [s, m, l] of p) a[s] = [m, l]; return a; });
const DP_M = byStep(DP_MEL), RAP_M = byStep(RAP_MEL);
const mtof = m => 440 * 2 ** ((m - 69) / 12);
const rnd = Math.random;

export async function init(ctx) {
  const { THREE, world } = ctx, map = ctx.map;

  // ---------------- environment grid (25 m cells): trees, open fields, buildings, water ----------------
  const CS = 25, B = world.bounds, GX = Math.ceil((B.maxX - B.minX) / CS) + 1, GZ = Math.ceil((B.maxZ - B.minZ) / CS) + 1, N = GX * GZ;
  const treeR = new Float32Array(N), openR = new Float32Array(N), built = new Uint8Array(N), urban = new Uint8Array(N), water = new Uint8Array(N);
  const cell = (x, z) => { const i = Math.floor((x - B.minX) / CS), j = Math.floor((z - B.minZ) / CS); return i < 0 || j < 0 || i >= GX || j >= GZ ? -1 : j * GX + i; };
  const addPt = (arr, x, z, v) => { const c = cell(x, z); if (c >= 0) arr[c] += v; };
  for (const T of [map.trees || [], map.bushes || []]) for (let i = 0; i < T.length; i += 2) addPt(treeR, T[i], T[i + 1], T === map.trees ? 1 : 0.4);
  for (const b of map.buildings) { let x = 0, z = 0; const n = b.p.length / 2; for (let i = 0; i < b.p.length; i += 2) { x += b.p[i]; z += b.p[i + 1]; } const c = cell(x / n, z / n); if (c >= 0 && built[c] < 255) built[c]++; }
  const AREA = { // tree weight, open, urban, water
    forest: [4, 0, 0, 0], park: [1.5, 0, 0, 0], orchard: [2, 0.3, 0, 0], cemetery: [1.5, 0, 0, 0], allotments: [1, 0.3, 0, 0], scrub: [1, 0.6, 0, 0],
    residential: [0.5, 0, 1, 0], farmland: [0, 1, 0, 0], grassland: [0, 1, 0, 0], meadow: [0, 1, 0, 0], grass: [0, 0.8, 0, 0], recreation_ground: [0.2, 0.7, 0, 0],
    wetland: [0.3, 0.9, 0, 1], water: [0, 0.9, 0, 1], brownfield: [0, 0.7, 0, 0], quarry: [0, 0.8, 0, 0], farmyard: [0.3, 0.3, 1, 0],
    industrial: [0, 0, 1, 0], retail: [0, 0, 1, 0], commercial: [0, 0, 1, 0], railway: [0, 0.3, 1, 0],
  };
  for (const a of map.areas) {
    const w = AREA[a.t]; if (!w) continue;
    const p = a.p; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
    const i0 = Math.max(0, Math.floor((x0 - B.minX) / CS)), i1 = Math.min(GX - 1, Math.floor((x1 - B.minX) / CS));
    const j0 = Math.max(0, Math.floor((z0 - B.minZ) / CS)), j1 = Math.min(GZ - 1, Math.floor((z1 - B.minZ) / CS));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = B.minX + (i + 0.5) * CS, z = B.minZ + (j + 0.5) * CS; let inside = false;
      for (let k = 0, l = p.length - 2; k < p.length; l = k, k += 2) if ((p[k + 1] > z) !== (p[l + 1] > z) && x < (p[l] - p[k]) * (z - p[k + 1]) / (p[l + 1] - p[k + 1]) + p[k]) inside = !inside;
      if (!inside) continue;
      const c = j * GX + i; treeR[c] += w[0] * 3; openR[c] = Math.max(openR[c], w[1]); if (w[2]) urban[c] = 1; if (w[3]) water[c] = 1;
    }
  }
  for (const wl of map.water || []) { const p = wl.p; for (let k = 2; k < p.length; k += 2) { const dx = p[k] - p[k - 2], dz = p[k + 1] - p[k - 1], n = Math.ceil(Math.hypot(dx, dz) / 10); for (let s = 0; s <= n; s++) { const c = cell(p[k - 2] + dx * s / n, p[k - 1] + dz * s / n); if (c >= 0) water[c] = 1; } } }
  for (let c = 0; c < N; c++) if (!openR[c] && !urban[c] && !built[c]) openR[c] = 0.7; // unmapped countryside = fields
  for (let c = 0; c < N; c++) if (built[c]) openR[c] *= 0.3;
  const blur = (src, r) => { // separable box blur (sum / count)
    const tmp = new Float32Array(N), out = new Float32Array(N);
    for (let j = 0; j < GZ; j++) for (let i = 0; i < GX; i++) { let s = 0, n = 0; for (let k = Math.max(0, i - r); k <= Math.min(GX - 1, i + r); k++) { s += src[j * GX + k]; n++; } tmp[j * GX + i] = s / n; }
    for (let j = 0; j < GZ; j++) for (let i = 0; i < GX; i++) { let s = 0, n = 0; for (let k = Math.max(0, j - r); k <= Math.min(GZ - 1, j + r); k++) { s += tmp[k * GX + i]; n++; } out[j * GX + i] = s / n; }
    return out;
  };
  const birdF = blur(treeR, 2), windF = blur(openR, 3);
  const at = (F, x, z) => { const c = cell(x, z); return c < 0 ? 0 : F[c]; };
  const birdsAt = (x, z) => Math.min(1, at(birdF, x, z) / 2.5);

  // ---------------- HUD + help ----------------
  ctx.css(`#psz-radio{position:absolute;left:50%;bottom:58px;transform:translateX(-50%);text-align:center;font-size:14px;line-height:1.35;background:rgba(0,0,0,.5);padding:5px 16px;border-radius:14px;opacity:0;transition:opacity .6s;pointer-events:none;white-space:nowrap;text-shadow:0 1px 3px rgba(0,0,0,.6)}
#psz-radio.on{opacity:1}#psz-radio b{color:#ffd36a}#psz-radio small{opacity:.8;font-size:12px}`);
  const el = document.createElement('div'); el.id = 'psz-radio'; ctx.hud.appendChild(el);
  ctx.help.push(['B', 'radio: następna stacja / wyłącz']);
  let hideT = 0;
  const show = () => {
    const s = STATIONS[station];
    el.innerHTML = s ? `<b>${s.name}</b> ${s.fq}<br><small>${s.song}</small>` : 'Radio wyłączone';
    el.classList.add('on'); hideT = 3.5;
  };

  // ---------------- audio graph (built after the first key press creates ctx.audio.ctx) ----------------
  let ac = null, OUT, AMB, NOISE, R = null, L = null;
  let station = +(localStorage.getItem('psz_radio') ?? -1); if (!(station >= -1 && station < STATIONS.length)) station = -1;
  const stats = { bird: 0, dog: 0, rooster: 0, owl: 0, tractor: 0, peal: 0, strikes: 0, notes: 0, steps: 0 };
  const setP = (p, v, tc = 0.15) => { if (Math.abs((p._t ?? -9) - v) < 0.002) return; p._t = v; p.setTargetAtTime(v, ac.currentTime, tc); };
  const setPos = (n, x, y, z) => { if (n.positionX) { n.positionX.value = x; n.positionY.value = y; n.positionZ.value = z; } else n.setPosition(x, y, z); };
  const panner = (x, y, z, ref, roll = 1) => {
    const p = ac.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = roll; p.maxDistance = 1e4;
    setPos(p, x, y, z); p.connect(AMB); return p;
  };
  const distLP = (d, x) => { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700 + 9000 * Math.exp(-d / (x || 120)); return f; };
  const loopSrc = (buf, dest) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.connect(dest); s.start(0, rnd() * buf.duration); return s; };

  function build() {
    ac = ctx.audio.ctx; const sr = ac.sampleRate;
    OUT = ac.createGain(); OUT.gain.value = 0; OUT.connect(ctx.audio.master);
    AMB = ac.createGain(); AMB.gain.value = 0.9; AMB.connect(OUT);
    NOISE = ac.createBuffer(1, sr * 2, sr); { const d = NOISE.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1; }
    // crickets: stereo 3 s loop of 7 insects; every chirp ends inside the loop so it wraps seamlessly
    const LC = 3, cb = ac.createBuffer(2, sr * LC, sr), cl = cb.getChannelData(0), cr = cb.getChannelData(1);
    for (let k = 0; k < 7; k++) {
      const f = 4000 + rnd() * 1300, n = 6 + (rnd() * 5 | 0), per = LC / n, np = 3 + (rnd() * 2 | 0), pd = 0.016, ps = 0.034, amp = 0.05 + rnd() * 0.12, pan = rnd();
      const off = rnd() * (per - np * ps - 0.01);
      for (let c = 0; c < n; c++) for (let q = 0; q < np; q++) {
        const s0 = Math.floor((c * per + off + q * ps) * sr), ns = Math.floor(pd * sr);
        for (let i = 0; i < ns; i++) { const v = amp * Math.sin(Math.PI * i / ns) * Math.sin(2 * Math.PI * f * (s0 + i) / sr); cl[s0 + i] += v * (1 - pan); cr[s0 + i] += v * pan; }
      }
    }
    // frogs: mono 5 s loop, croaks = trains of damped resonances
    const LF = 5, fb = ac.createBuffer(1, sr * LF, sr), fd = fb.getChannelData(0);
    for (let k = 0; k < 5; k++) {
      const fc = 450 + rnd() * 500, rate = 35 + rnd() * 35, amp = 0.15 + rnd() * 0.2;
      for (let call = 0, n = 2 + (rnd() * 2 | 0); call < n; call++) {
        let t = rnd() * (LF - 1.4); const croaks = 1 + (rnd() * 3 | 0);
        for (let c = 0; c < croaks; c++) {
          const dur = 0.2 + rnd() * 0.25, np = Math.floor(dur * rate);
          for (let q = 0; q < np; q++) {
            const s0 = Math.floor((t + q / rate) * sr), e = Math.sin(Math.PI * (q + 0.5) / np), ns = Math.floor(0.02 * sr);
            for (let i = 0; i < ns && s0 + i < fd.length; i++) fd[s0 + i] += amp * e * Math.exp(-i / (0.005 * sr)) * Math.sin(2 * Math.PI * fc * i / sr);
          }
          t += dur + 0.12 + rnd() * 0.15;
        }
      }
    }
    // continuous layers
    L = {};
    L.windLP = ac.createBiquadFilter(); L.windLP.type = 'lowpass'; L.windLP.frequency.value = 450; L.windLP.Q.value = 0.6;
    L.wind = ac.createGain(); L.wind.gain.value = 0; L.windPan = ac.createStereoPanner();
    loopSrc(NOISE, L.windLP); L.windLP.connect(L.wind); L.wind.connect(L.windPan); L.windPan.connect(AMB);
    L.cr = ac.createGain(); L.cr.gain.value = 0; loopSrc(cb, L.cr); L.cr.connect(AMB);
    L.frP = panner(0, 1, 0, 25); L.fr = ac.createGain(); L.fr.gain.value = 0; loopSrc(fb, L.fr); L.fr.connect(L.frP);
    L.bellP = panner(CHURCH[0], CHURCH[1], CHURCH[2], 60, 0.7); L.bellLP = distLP(500, 500); L.bell = ac.createGain(); L.bell.gain.value = 0.22;
    L.bell.connect(L.bellLP); L.bellLP.connect(L.bellP);
    // radio
    R = { st: -1 };
    R.out = ac.createGain(); R.out.gain.value = 0; R.out.connect(OUT);
    R.bus = ac.createGain(); R.bus.gain.value = 1;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 40;
    const sh = ac.createBiquadFilter(); sh.type = 'highshelf'; sh.frequency.value = 7000; sh.gain.value = -5; // small car speakers
    R.bus.connect(hp); hp.connect(sh); sh.connect(R.out);
    R.send = ac.createGain(); R.send.gain.value = 0.3; R.dl = ac.createDelay(1); R.fb = ac.createGain(); R.fb.gain.value = 0.32;
    const dlf = ac.createBiquadFilter(); dlf.type = 'lowpass'; dlf.frequency.value = 2600;
    R.send.connect(R.dl); R.dl.connect(dlf); dlf.connect(R.fb); R.fb.connect(R.dl); dlf.connect(R.bus);
    // vinyl crackle for the rap station
    R.crk = ac.createBuffer(1, sr * 4, sr); { const d = R.crk.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (rnd() - 0.5) * 0.012 + (rnd() < 18 / sr ? (rnd() - 0.5) * 0.9 : 0); }
    if (station >= 0) tune(station, false);
  }

  // ---------------- one-shot ambient voices ----------------
  // shared: an oscillator through optional filters into a gain and a 3D panner, cleaned up when it ends
  function shot(x, y, z, ref, type, filters, setup) {
    const d = Math.hypot(x - lx, z - lz), o = ac.createOscillator(), g = ac.createGain(), p = panner(x, y, z, ref);
    o.type = type; g.gain.value = 0; let n = o; for (const f of filters) { n.connect(f); n = f; }
    const lp = distLP(d); n.connect(lp); lp.connect(g); g.connect(p);
    const t = setup(o.frequency, g.gain, ac.currentTime + 0.05, o);
    o.start(); o.stop(t + 0.1); o.onended = () => p.disconnect();
  }
  const blip = (F, G, t, dur, f1, f2, amp, att = 0.008) => {
    F.setValueAtTime(f1, t); F.exponentialRampToValueAtTime(f2, t + dur);
    G.setValueAtTime(0, t); G.linearRampToValueAtTime(amp, t + Math.min(att, dur * 0.4)); G.linearRampToValueAtTime(0, t + dur);
    return t + dur;
  };
  function bird(x, z) {
    stats.bird++;
    const sp = rnd() * 4 | 0, a = 0.05 + rnd() * 0.06;
    shot(x, 4 + rnd() * 6, z, 9, 'sine', [], (F, G, t) => {
      if (sp === 0) for (let i = 0, n = 2 + (rnd() * 4 | 0); i < n; i++) { t = blip(F, G, t, 0.065, 3200 + rnd() * 500, 4400 + rnd() * 400, a); t = blip(F, G, t + 0.01, 0.05, 4300, 3000, a * 0.8) + 0.09 + rnd() * 0.08; } // wróbel
      else if (sp === 1) for (let i = 0, n = 5 + (rnd() * 5 | 0); i < n; i++) { const f = 1500 + rnd() * 1700; t = blip(F, G, t, 0.08 + rnd() * 0.14, f, f * (0.8 + rnd() * 0.5), a * 0.9, 0.02) + 0.03 + rnd() * 0.06; } // kos
      else if (sp === 2) for (let i = 0, n = 3 + (rnd() * 3 | 0); i < n; i++) { t = blip(F, G, t, 0.07, 5400, 5000, a) + 0.04; t = blip(F, G, t, 0.09, 3700, 3450, a) + 0.12; } // sikora
      else { const n = 10 + (rnd() * 5 | 0); for (let i = 0; i < n; i++) { const f = 5200 - 2400 * i / n; t = blip(F, G, t, 0.09 - 0.045 * i / n, f, f * 0.93, a) + 0.025; } t = blip(F, G, t, 0.15, 3000, 5500, a); } // zięba
      return t;
    });
  }
  function dog(x, z, answer) {
    stats.dog++;
    const f0 = 280 + rnd() * 320, bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900 + rnd() * 500; bp.Q.value = 1.3;
    shot(x, 0.6, z, 14, 'sawtooth', [bp], (F, G, t) => {
      for (let i = 0, n = 2 + (rnd() * 3 | 0); i < n; i++) {
        F.setValueAtTime(f0 * 0.8, t); F.linearRampToValueAtTime(f0 * 1.15, t + 0.03); F.exponentialRampToValueAtTime(f0 * 0.7, t + 0.15);
        G.setValueAtTime(0, t); G.linearRampToValueAtTime(0.5, t + 0.015); G.exponentialRampToValueAtTime(0.01, t + 0.16); G.linearRampToValueAtTime(0, t + 0.17);
        t += 0.23 + rnd() * 0.25;
      }
      return t;
    });
    if (!answer && rnd() < 0.4) setTimeout(() => { if (ac) { const s = spot(60, 180, c => built[c] > 0); if (s) dog(s[0], s[1], true); } }, 900 + rnd() * 1500);
  }
  function rooster(x, z) {
    stats.rooster++;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300; bp.Q.value = 1.6;
    shot(x, 1.5, z, 25, 'sawtooth', [bp], (F, G, t, o) => {
      const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 7; lg.gain.value = 18; lfo.connect(lg); lg.connect(o.frequency);
      lfo.start(t); t = blip(F, G, t, 0.1, 520, 640, 0.32) + 0.05; t = blip(F, G, t, 0.1, 600, 700, 0.32) + 0.04; t = blip(F, G, t, 0.12, 700, 760, 0.34) + 0.03;
      F.setValueAtTime(780, t); F.linearRampToValueAtTime(850, t + 0.3); F.exponentialRampToValueAtTime(560, t + 0.95);
      G.setValueAtTime(0, t); G.linearRampToValueAtTime(0.36, t + 0.03); G.setValueAtTime(0.36, t + 0.6); G.linearRampToValueAtTime(0, t + 0.95);
      lfo.stop(t + 1); return t + 0.95;
    });
  }
  function owl(x, z) {
    stats.owl++;
    shot(x, 8, z, 18, 'sine', [], (F, G, t, o) => {
      const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 9; lg.gain.value = 10; lfo.connect(lg); lg.connect(o.frequency); lfo.start(t);
      t = blip(F, G, t, 0.6, 430, 400, 0.3, 0.12) + 2.2 + rnd() * 0.6;
      for (let i = 0; i < 3; i++) t = blip(F, G, t, 0.08, 390, 380, 0.18, 0.02) + 0.07;
      t = blip(F, G, t + 0.1, 0.95, 410, 370, 0.3, 0.1); lfo.stop(t + 0.1); return t;
    });
  }
  let tractor = null;
  function tractorStart(x, z) {
    stats.tractor++;
    const a = rnd() * Math.PI * 2, dur = 35 + rnd() * 30, t = ac.currentTime, p = panner(x, 1.5, z, 30);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; const g = ac.createGain(), am = ac.createGain();
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(), lfo = ac.createOscillator(), lg = ac.createGain();
    o1.type = 'sawtooth'; o1.frequency.value = 30 + rnd() * 8; o2.type = 'square'; o2.frequency.value = o1.frequency.value / 2;
    lfo.frequency.value = 2.3; lg.gain.value = 0.25; am.gain.value = 0.75; lfo.connect(lg); lg.connect(am.gain);
    o1.connect(lp); o2.connect(lp); lp.connect(am); am.connect(g); g.connect(p);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 5); g.gain.setValueAtTime(0.5, t + dur - 5); g.gain.linearRampToValueAtTime(0, t + dur);
    for (const o of [o1, o2, lfo]) { o.start(t); o.stop(t + dur + 0.1); }
    o1.onended = () => p.disconnect();
    tractor = { p, x, z, vx: Math.sin(a) * 3, vz: Math.cos(a) * 3, end: t + dur };
  }
  // church bells: three bells swinging at their own pace for ~20 s
  let peal = null;
  function startPeal() { if (!ac || peal) return; stats.peal++; const t = ac.currentTime + 0.1; peal = { end: t + 20, b: BELLS.map((f, i) => ({ f, per: 1.15 + i * 0.21, next: t + i * 0.45, n: 0 })) }; }
  function strike(f, t, v) {
    stats.strikes++;
    for (const [r, a, dc] of BELL_PART) {
      const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f * r * (1 + (rnd() - 0.5) * 0.002);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a * v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dc);
      o.connect(g); g.connect(L.bell); o.start(t); o.stop(t + dc + 0.05);
    }
  }

  // random spot near the listener whose grid cell passes test(c)
  let lx = 0, lz = 0;
  function spot(r0, r1, test) {
    for (let k = 0; k < 6; k++) { const a = rnd() * 6.283, r = r0 + rnd() * (r1 - r0), x = lx + Math.sin(a) * r, z = lz + Math.cos(a) * r, c = cell(x, z); if (c >= 0 && test(c)) return [x, z]; }
    return null;
  }

  // ---------------- radio instruments ----------------
  function voice(t, midi, dur, o) {
    const os = ac.createOscillator(), fl = ac.createBiquadFilter(), g = ac.createGain(), v = o.vol, a = o.a || 0.005, r = o.r || 0.06;
    os.type = o.type || 'sawtooth'; os.frequency.value = mtof(midi); if (o.det) os.detune.value = o.det;
    fl.type = 'lowpass'; fl.frequency.value = o.cut || 2500; fl.Q.value = o.q || 0.7;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a);
    if (o.pluck) g.gain.exponentialRampToValueAtTime(0.0005, t + dur + r);
    else { g.gain.linearRampToValueAtTime(v * (o.sus ?? 0.8), t + Math.max(a + 0.01, dur)); g.gain.linearRampToValueAtTime(0, t + dur + r); }
    os.connect(fl); fl.connect(g); g.connect(R.bus); if (o.send) g.connect(R.send);
    os.start(t); os.stop(t + dur + r + 0.02); stats.notes++;
  }
  function kick(t, v, f0 = 150, dec = 0.35) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.12);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dec);
    o.connect(g); g.connect(R.bus); o.start(t); o.stop(t + dec + 0.01); stats.notes++;
  }
  function noise(t, type, f, q, v, dur, send) {
    const s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = NOISE; fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(R.bus); if (send) g.connect(R.send);
    s.start(t, rnd() * 1.5); s.stop(t + dur + 0.01); stats.notes++;
  }
  const hat = (t, v, open) => noise(t, 'highpass', 7500, 0.7, v * 0.22, open ? 0.2 : 0.045);
  const clap = (t, v) => { noise(t, 'bandpass', 1400, 0.9, v * 0.3, 0.03); noise(t + 0.012, 'bandpass', 1400, 0.9, v * 0.3, 0.03); noise(t + 0.024, 'bandpass', 1300, 0.7, v * 0.35, 0.2, true); };
  const snare = (t, v) => { noise(t, 'bandpass', 1900, 0.6, v * 0.45, 0.18); voice(t, 54, 0.05, { type: 'triangle', vol: v * 0.25, pluck: 1, r: 0.08, cut: 3000 }); };

  // step(s, t, d): s = 16th counter since the station started, t = time, d = 16th length
  const PROGRAM = [
    function disco(s, t, d) {
      const bar = (s >> 4) % 16, st = s & 15, ch = bar & 3, chorus = bar >= 8;
      if (st % 4 === 0) kick(t, 0.9);
      if (st === 4 || st === 12) clap(t, 0.9);
      if (st % 4 === 2) hat(t, 0.9, true); else if (st & 1) hat(t, 0.45);
      if (!(st & 1)) voice(t, DP_BASS[ch] + (st % 4 === 2 ? 12 : 0), d * 1.6, { vol: 0.2, cut: 650, pluck: 1, r: 0.05 });
      if (st % 4 === 2) for (const m of DP_STAB[ch]) voice(t, m, d * 1.1, { type: 'square', vol: 0.03, cut: 2400, pluck: 1 });
      const ph = DP_M[bar & 7] || DP_M[bar & 3], n = ph[st];
      if (n) { const dur = n[1] * d * 0.92; for (const det of [-8, 8]) voice(t, n[0], dur, { type: 'square', vol: 0.045, cut: 3200, det, send: 1, sus: 0.7 }); if (chorus) voice(t, n[0] - 12, dur, { vol: 0.05, cut: 2000, sus: 0.7 }); }
      if (chorus) voice(t, DP_ARP[ch][st & 3] + 12, d * 0.8, { type: 'square', vol: 0.018, cut: 4000, pluck: 1, send: 1 });
      if ((bar === 0 || bar === 8) && st === 0) noise(t, 'highpass', 5000, 0.5, 0.16, 1.4);
      if (bar === 15 && st >= 12) noise(t, 'bandpass', 1800, 0.7, 0.12 + (st - 12) * 0.05, 0.1);
    },
    function rap(s, t, d) {
      const bar = (s >> 4) % 8, st = s & 15, ch = bar & 3;
      const kicks = (bar & 3) === 3 ? [0, 6, 10, 11] : [0, 7, 10];
      if (kicks.includes(st)) { kick(t, 1, 120, 0.45); voice(t, RAP_BASS[ch], d * 3, { type: 'triangle', vol: 0.3, cut: 380, sus: 0.6, r: 0.1 }); }
      if (st === 4 || st === 12) snare(t, 1);
      if (!(st & 1)) hat(t, st % 4 === 0 ? 0.8 : 0.5); else if ((bar & 1) && st >= 13) hat(t, 0.4);
      if (st === 0) for (const m of RAP_EP[ch]) { voice(t, m, d * 14, { type: 'sine', vol: 0.06, cut: 1800, a: 0.01, sus: 0.25, r: 0.3 }); voice(t, m + 12, d * 3, { type: 'triangle', vol: 0.012, cut: 2500, pluck: 1 }); }
      if (st === 10 && (bar & 1)) for (const m of RAP_EP[ch]) voice(t, m, d * 4, { type: 'sine', vol: 0.04, cut: 1800, sus: 0.3, r: 0.2 });
      const n = bar >= 4 && RAP_M[ch][st];
      if (n) voice(t, n[0], n[1] * d, { type: 'sine', vol: 0.07, cut: 5000, pluck: 1, r: 0.4, send: 1 });
    },
    function chill(s, t, d) {
      const bar = (s >> 4) % 8, st = s & 15, ch = bar >> 1;
      if (st === 0 && !(bar & 1)) {
        for (const m of CH_PAD[ch]) for (const det of [-9, 9]) voice(t, m, d * 30, { vol: 0.022, cut: 1100, a: 1.4, sus: 1, r: 2, det });
        voice(t, CH_ROOT[ch], d * 30, { type: 'sine', vol: 0.16, cut: 400, a: 0.6, sus: 0.9, r: 1.5 });
      }
      if (!(st & 1)) noise(t, 'bandpass', 6500, 1.2, st % 4 === 0 ? 0.05 : 0.03, 0.06);
      if (!(st & 1) && rnd() < (st % 4 === 0 ? 0.35 : 0.18)) voice(t, PENTA[rnd() * PENTA.length | 0], d * 2, { type: 'sine', vol: 0.06, cut: 6000, pluck: 1, r: 1.6, send: 1 });
    },
  ];
  function tune(i, fx = true) { // switch station (i = -1: off)
    const now = ac.currentTime;
    if (R.crkSrc) { R.crkSrc.stop(now + 0.2); R.crkSrc = null; }
    if (fx) noise(now, 'bandpass', 2400, 0.4, 0.25, 0.35); // tuning hiss between stations
    R.st = i; if (i < 0) return;
    const S = STATIONS[i]; R.d = 60 / S.bpm / 4; R.s = 0; R.next = now + (fx ? 0.3 : 0.05);
    R.dl.delayTime.setValueAtTime(R.d * 3, now); R.fb.gain.setValueAtTime(i === 2 ? 0.45 : 0.32, now);
    if (i === 1) { R.crkSrc = loopSrc(R.crk, R.bus); }
  }

  // ---------------- per-frame ----------------
  let slow = 0, nightK = 0, duckK = 0, pealT = 75, prevH = null, gust = 0.5, birdsK = 0, windK = 0, frogD = 1e9;
  const fwd = new THREE.Vector3(), up = new THREE.Vector3(), lastMs = { t: 0, n: 0 };

  function update(dt) {
    if (!ac) { if (!ctx.audio.ctx || !ctx.audio.master) return; build(); }
    const t0 = performance.now(), now = ac.currentTime, cam = ctx.camera.position;
    lx = cam.x; lz = cam.z;
    const tod = ctx.timeOfDay ?? 0.5, w = ctx.weather || 'sunny';
    const rainK = w === 'storm' ? 1 : w === 'rain' ? 0.8 : 0, snowK = w === 'snow' ? 1 : 0;
    const nightT = ctx.isNight !== undefined ? (ctx.isNight ? 1 : 0) : (ctx.sun.y < 0.05 ? 1 : 0);
    nightK += (nightT - nightK) * Math.min(1, dt / 3);
    const dawnK = Math.max(0, 1 - Math.abs(tod - 0.25) / 0.06), duskK = Math.max(0, 1 - Math.abs(tod - 0.78) / 0.07);
    const birdMul = (1 - nightK) * (1 - 0.85 * rainK) * (1 - 0.7 * snowK) * (1 + 1.5 * dawnK) * (1 - 0.4 * duskK);

    // mute, radio volume (ducked under a loud engine)
    setP(OUT.gain, ctx.audio.muted ? 0 : 1, 0.05);
    const car = ctx.car, eng = ctx.mode === 'drive' && car ? Math.min(1, (ctx.input().throttle || 0) * car.rpm / (car.cfg.red || 7000) + Math.abs(car.speed || 0) / 90) : 0;
    duckK += (Math.min(1, eng) - duckK) * Math.min(1, dt * 4);
    setP(R.out.gain, R.st >= 0 ? 0.55 * (1 - 0.45 * duckK) : 0, 0.12);

    // slow layer (4 Hz): sample the grid, set the loops
    if ((slow -= dt) < 0) {
      slow = 0.25;
      birdsK = birdsAt(lx, lz); windK = Math.min(1, at(windF, lx, lz));
      gust += (rnd() - 0.5) * 0.25; gust = Math.min(1, Math.max(0.15, gust));
      const windW = (0.25 + 0.75 * windK) * (1 + 0.6 * rainK + 0.4 * snowK) * (0.6 + 0.4 * gust);
      setP(L.wind.gain, 0.09 * windW, 0.6); setP(L.windLP.frequency, 280 + 420 * gust * (0.5 + windK), 0.8); setP(L.windPan.pan, (gust - 0.55) * 0.8, 1);
      const green = Math.min(1, 0.4 + windK + birdsK);
      setP(L.cr.gain, 0.5 * Math.max(nightK, duskK * 0.5) * green * (1 - 0.8 * rainK) * (1 - snowK), 1.5);
      // nearest water cell within 200 m for the frog chorus
      let best = 1e9, bx = 0, bz = 0; const ci = Math.floor((lx - B.minX) / CS), cj = Math.floor((lz - B.minZ) / CS);
      for (let j = cj - 8; j <= cj + 8; j++) if (j >= 0 && j < GZ) for (let i = ci - 8; i <= ci + 8; i++) if (i >= 0 && i < GX && water[j * GX + i]) {
        const x = B.minX + (i + 0.5) * CS, z = B.minZ + (j + 0.5) * CS, d2 = (x - lx) ** 2 + (z - lz) ** 2; if (d2 < best) { best = d2; bx = x; bz = z; }
      }
      frogD = Math.sqrt(best);
      if (best < 1e9) { if (L.frP.positionX) { L.frP.positionX.setTargetAtTime(bx, now, 1); L.frP.positionZ.setTargetAtTime(bz, now, 1); } else L.frP.setPosition(bx, 1, bz); }
      setP(L.fr.gain, frogD < 220 ? 1.2 * Math.max(nightK, duskK * 0.6) * (1 - snowK) : 0, 1.5);
      const dc = Math.hypot(lx - CHURCH[0], lz - CHURCH[2]); setP(L.bellLP.frequency, 900 + 9000 * Math.exp(-dc / 500), 0.5);
      // church bells: every 5 real minutes, and when the in-game clock passes 6:00, 12:00 or 18:00
      const h = tod * 24;
      if (prevH !== null && h !== prevH) { const d = ((h - prevH) % 24 + 24) % 24; if (d < 12) for (const H of [6, 12, 18]) if (((H - prevH) % 24 + 24) % 24 <= d && ((H - prevH) % 24 + 24) % 24 > 0) startPeal(); }
      prevH = h;
    }
    if ((pealT -= dt) < 0) { pealT = 300; startPeal(); }

    // random events (Poisson)
    if (rnd() < dt * (0.15 + 1.3 * birdsK) * birdMul) { const s = spot(8, 45, c => birdF[c] > 0.3) || spot(10, 40, () => true); if (s) bird(s[0], s[1]); }
    if (rnd() < dt / 35 * (1 - 0.5 * nightK)) { const s = spot(50, 190, c => built[c] > 0); if (s) dog(s[0], s[1]); }
    if (rnd() < dt * (dawnK > 0 ? 1 / 12 : 1 / 150) * (1 - nightK)) { const s = spot(70, 260, c => built[c] > 0 && windF[c] > 0.3); if (s) rooster(s[0], s[1]); }
    if (nightK > 0.6 && rnd() < dt / 28) { const s = spot(30, 140, c => birdF[c] > 0.4); if (s) owl(s[0], s[1]); }
    if (!tractor && nightK < 0.3 && !rainK && !snowK && rnd() < dt / 50) { const s = spot(180, 420, c => openR[c] >= 0.9); if (s) tractorStart(s[0], s[1]); }
    if (tractor) { if (now > tractor.end) tractor = null; else { tractor.x += tractor.vx * dt; tractor.z += tractor.vz * dt; setPos(tractor.p, tractor.x, 1.5, tractor.z); } }

    // bells
    if (peal) {
      for (const b of peal.b) while (b.next < now + 0.3 && b.next < peal.end) { strike(b.f, Math.max(b.next, now), Math.min(1, 0.4 + b.n * 0.2) * (b.next > peal.end - 4 ? 0.6 : 1)); b.n++; b.next += b.per * (1 + (rnd() - 0.5) * 0.06); }
      if (now > peal.end + 5) peal = null;
    }

    // radio sequencer: schedule 16ths up to 0.25 s ahead on the audio clock
    if (R.st >= 0) {
      if (R.next < now - 0.1) R.next = now + 0.05; // frames stalled: skip instead of a burst
      const S = STATIONS[R.st], P = PROGRAM[R.st];
      while (R.next < now + 0.25) { P(R.s, R.next + (R.s & 1 ? S.swing * R.d : 0), R.d); R.s++; R.next += R.d; stats.steps++; }
    }
    if (hideT > 0 && (hideT -= dt) <= 0) el.classList.remove('on');
    lastMs.t += performance.now() - t0; lastMs.n++;
  }

  function afterCamera() {
    if (!ac) return;
    const l = ac.listener, c = ctx.camera, p = c.position;
    fwd.set(0, 0, -1).applyQuaternion(c.quaternion); up.set(0, 1, 0).applyQuaternion(c.quaternion);
    if (l.positionX) { l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z; l.forwardX.value = fwd.x; l.forwardY.value = fwd.y; l.forwardZ.value = fwd.z; l.upX.value = up.x; l.upY.value = up.y; l.upZ.value = up.z; }
    else { l.setPosition(p.x, p.y, p.z); l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z); }
  }

  function key(code, down, e) {
    if (code !== 'KeyB' || !down || e?.repeat || ctx.mode !== 'drive') return;
    station = station + 1 >= STATIONS.length ? -1 : station + 1;
    localStorage.setItem('psz_radio', station);
    if (!ac && ctx.audio.ctx && ctx.audio.master) build(); else if (ac) tune(station);
    show();
  }
  ctx.on('drive', () => { if (station >= 0) show(); });

  // test helpers: levels via analysers, forced events
  let an = null;
  const rms = a => { const b = new Float32Array(a.fftSize); a.getFloatTimeDomainData(b); let s = 0; for (const v of b) s += v * v; return Math.sqrt(s / b.length); };
  return {
    update, afterCamera, key,
    debug() {
      if (!ac) return { ac: null };
      if (!an) { an = { out: ac.createAnalyser(), amb: ac.createAnalyser(), radio: ac.createAnalyser() }; OUT.connect(an.out); AMB.connect(an.amb); R.out.connect(an.radio); }
      return { state: ac.state, time: ac.currentTime, station: R.st, step: R.s, stats: { ...stats }, rms: { out: rms(an.out), amb: rms(an.amb), radio: rms(an.radio) },
        env: { birdsK, windK, frogD: Math.round(frogD), nightK, duckK, grid: [GX, GZ] }, peal: !!peal, tractor: !!tractor, updMs: lastMs.n ? lastMs.t / lastMs.n : 0 };
    },
    resetTiming() { lastMs.t = 0; lastMs.n = 0; },
    radio(i) { if (ac) { station = i; tune(i); show(); } },
    peal: startPeal,
    fire(kind) { const s = [lx + 30, lz + 20]; ({ bird, dog, rooster, owl, tractor: tractorStart })[kind](s[0], s[1]); },
  };
}
