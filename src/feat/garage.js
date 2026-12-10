// Tuning garage (Drift Hunters style): per-car upgrades paid with PUNKTY + visual tuning (paint, rims, tint, ride height, neon).
// Everything is saved per car id in localStorage 'psz_tune'. Upgrades go into car.tune multipliers (read live by the physics);
// visual changes swap materials on the car model and keep the originals so "Fabryczny" restores the factory look exactly.

const UPG = [ // key, label, description, max level, base price, per-level effect
  ['eng', 'Silnik', 'moc +8% na poziom', 5, 3000],
  ['turbo', 'Turbo', 'moc +12% na poziom, gwizd turbiny', 3, 5000],
  ['tyre', 'Opony', 'przyczepność +6% na poziom', 5, 2500],
  ['steer', 'Skręt', 'większy kąt skrętu kół do driftu', 4, 2000],
  ['brake', 'Hamulce', 'siła hamowania +15% na poziom', 4, 1500],
  ['weight', 'Odchudzanie', 'masa −4% na poziom', 5, 4000],
];
const price = (base, lvl) => Math.round(base * 1.75 ** lvl / 100) * 100; // price of buying level lvl+1
const PAINTS = ['#f4f4f2', '#b9bec4', '#55595f', '#0c0d10', '#c8102e', '#ff5a1f', '#ffd21a', '#7ac943', '#0f7a3d', '#38b6ff', '#1d3fbf', '#5b2a86', '#ff4fd8', '#8a5a3c'];
const GOLD = '#e2b13c';
const FINISH = { // metalness, roughness, clearcoat, iridescence
  metal: ['Metalik', 0.75, 0.32, 1, 0], gloss: ['Połysk', 0.05, 0.22, 1, 0], matte: ['Mat', 0.12, 0.72, 0, 0], pearl: ['Perła', 0.35, 0.24, 1, 0.9],
};
const RIMS = ['#c9ccd0', '#1a1a1c', GOLD, '#7b5a3a', '#f2f2f2', '#c8102e', '#1d3fbf', '#7ac943'];
const TINT = [['Fabryczne', 0], ['Lekkie', 0.55], ['Ciemne', 0.78], ['Limuzyna', 0.93]];
const NEON = ['#ff2bd6', '#2b6bff', '#00e5ff', '#39ff6a', '#ffe62b', '#ff3b2b', '#ffffff'];

const GLASS = /glass|window|windo|wind|screen|szyb/i, LIGHTS = /light|lamp|led|milk|signal|dash/i;
const NOT_PAINT = /glass|window|windo|wind|screen|tire|tyre|rubber|chrome|interior|int_|_int|engine|chassis|under|bottom|misc|frame|plastic|carpet|leather|light|lamp|grill|seat|dash|cage|diffuser|plate|brake|disc|call?iper|wheel|rim|nothing|fan|detail|mats?$|carbon|stitch|logo|emissive|reflect|metal|nodamage|^black|black$|silver|zebra/i;
const PAINT_NAME = /paint|body|skin|primary|hood|colou?r/i;
const TYRE = /tire|tyre|rubber|nothing|nodamage/i;
const RIM_NAME = /rim|wheel|felg/i, NOT_RIM = /brake|disc|call?iper|bolt|logo|under|chassis|suport|support|misc|etkc|nut/i;
const NOT_GLASS = /int|body|pin|plate|logo|decal|badge|shadow/i;

export async function init(ctx) {
  const { THREE } = ctx;
  let all = {};
  try { all = JSON.parse(localStorage.getItem('psz_tune') || '{}') || {}; } catch { all = {}; }
  const save = () => localStorage.setItem('psz_tune', JSON.stringify(all));
  const conf = id => (all[id] ||= { own: {}, lvl: {}, paint: null, fin: 'metal', rim: null, tint: 0, drop: 0, neon: null });
  const lv = (c, k) => c.lvl[k] || 0;
  const tuneOf = c => ({
    power: 1 + 0.08 * lv(c, 'eng') + 0.12 * lv(c, 'turbo'), grip: 1 + 0.06 * lv(c, 'tyre'), steer: 1 + 0.08 * lv(c, 'steer'),
    brake: 1 + 0.15 * lv(c, 'brake'), mass: 1 - 0.04 * lv(c, 'weight'),
  });

  // ---------------- model analysis (once per cached model): paint / rim / glass materials ----------------
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
  function triArea(g) {
    const p = g.attributes.position, idx = g.index, n = idx ? idx.count : p.count; let s = 0;
    for (let t = 0; t < n; t += 3) {
      const i0 = idx ? idx.getX(t) : t, i1 = idx ? idx.getX(t + 1) : t + 1, i2 = idx ? idx.getX(t + 2) : t + 2;
      va.fromBufferAttribute(p, i0); vb.fromBufferAttribute(p, i1).sub(va); vc.fromBufferAttribute(p, i2).sub(va);
      s += vb.cross(vc).length() / 2;
    }
    return s;
  }
  function analyse(md, cfg) {
    if (md.__gar) return md.__gar;
    const wheelMesh = new Set(); md.wheels.forEach(w => w.spin.traverse(o => o.isMesh && wheelMesh.add(o)));
    const meshes = [], stat = new Map(); // material -> {body area, wheel area, d: biggest diameter on a wheel / tyre diameter}
    md.group.traverse(o => {
      if (!o.isMesh || !o.material || !o.material.isMeshStandardMaterial) return;
      o.userData.garOrig = o.material; meshes.push(o);
      const s = stat.get(o.material) || { a: 0, w: 0, d: 0 }, onW = wheelMesh.has(o); s[onW ? 'w' : 'a'] += triArea(o.geometry); stat.set(o.material, s);
      if (onW) { const g = o.geometry; g.computeBoundingBox(); const b = g.boundingBox; s.d = Math.max(s.d, Math.max(b.max.y - b.min.y, b.max.z - b.min.z) / (2 * md.R)); }
    });
    const isGlass = m => !LIGHTS.test(m.name) && (GLASS.test(m.name) || m.transmission > 0 || (m.opacity < 0.99 && !NOT_GLASS.test(m.name)));
    // paint: cfg.paint names when declared, else names that say paint/body, else the biggest plain (untextured, opaque) exterior material
    let paint = new Set();
    if (cfg.paint) for (const m of stat.keys()) if (cfg.paint.includes(m.name)) paint.add(m);
    if (!paint.size) {
      let best = null, bs = 0;
      for (const [m, s] of stat) {
        if (m.map || isGlass(m) || NOT_PAINT.test(m.name) || s.w > s.a) continue;
        const sc = s.a * (PAINT_NAME.test(m.name) ? 4 : 1) * (m.metalness >= 0.3 || m.roughness < 0.35 ? 1.5 : 1);
        if (sc > bs) { bs = sc; best = m; }
      }
      // the same paint often comes as several material copies (same name, or same colour + finish)
      if (best) for (const m of stat.keys()) if (!m.map && !isGlass(m) && (m.name === best.name || (m.color.equals(best.color) && m.metalness === best.metalness && m.roughness === best.roughness && !NOT_PAINT.test(m.name)))) paint.add(m);
    }
    // rims: named rim/wheel materials on the wheels; else by size: a rim is 66-96% of the tyre diameter (tyre ~100%, brake
    // disc / hub smaller); models whose rims stayed in the body (wheels not cut out) get name-matched body materials (rimAll)
    const rim = new Set(), cand = [...stat].filter(([m, s]) => !paint.has(m) && !isGlass(m) && !TYRE.test(m.name) && !NOT_RIM.test(m.name));
    for (const [m, s] of cand) if (s.w > 0.02 && RIM_NAME.test(m.name)) rim.add(m);
    if (!rim.size) {
      for (const [m, s] of cand) if (s.w > 0.1 && s.d > 0.66 && s.d < 0.96) rim.add(m); // > 0.1 m2 over 4 wheels: no bolts / logos
    }
    let rimAll = false;
    if (!rim.size) for (const [m, s] of cand) if (RIM_NAME.test(m.name) && s.a > 0) { rim.add(m); rimAll = true; }
    const glass = new Set(); for (const m of stat.keys()) if (isGlass(m) && !paint.has(m)) glass.add(m);
    let wa = 0; for (const s of stat.values()) wa += s.w;
    return md.__gar = { meshes, wheelMesh, paint, rim, rimAll, cut: wa > 0.3, glass, paintMat: null, rimMats: new Map(), glassMats: new Map() };
  }

  // ---------------- applying a configuration to the current car ----------------
  function paintMaterial(A, src) {
    if (!A.paintMat) A.paintMat = new THREE.MeshPhysicalMaterial({ name: 'garage_paint', envMap: src.envMap, envMapIntensity: src.envMapIntensity ?? 1.2, normalMap: src.normalMap, aoMap: src.aoMap, side: src.side, clearcoatRoughness: 0.06, iridescenceIOR: 1.7 });
    return A.paintMat;
  }
  function applyLook(car, c) {
    const md = car.model, A = analyse(md, car.cfg);
    const gold = c.paint === 'gold';
    let pm = null;
    if (c.paint && A.paint.size) {
      const src = [...A.paint][0]; pm = paintMaterial(A, src);
      const f = gold ? ['', 1, 0.22, 0.6, 0] : FINISH[c.fin] || FINISH.metal;
      pm.color.set(gold ? GOLD : c.paint); [, pm.metalness, pm.roughness, pm.clearcoat, pm.iridescence] = f;
    }
    for (const [m, r] of A.rimMats) r.color.set(c.rim || '#ffffff');
    for (const [, g] of A.glassMats) g.opacity = Math.max(g.userData.base, (TINT[c.tint] || TINT[0])[1]);
    for (const o of A.meshes) {
      const orig = o.userData.garOrig;
      let m = orig;
      if (pm && A.paint.has(orig)) m = pm;
      else if (c.rim && (A.rimAll || A.wheelMesh.has(o)) && A.rim.has(orig)) {
        let r = A.rimMats.get(orig);
        if (!r) { r = orig.clone(); r.color.set(c.rim); r.metalness = Math.max(r.metalness, 0.6); r.roughness = Math.min(r.roughness, 0.4); A.rimMats.set(orig, r); }
        m = r;
      } else if (c.tint && A.glass.has(orig)) {
        let g = A.glassMats.get(orig);
        if (!g) {
          g = orig.clone(); g.color.set('#05070a'); g.transparent = true; g.depthWrite = false; g.metalness = 0.1; g.roughness = 0.05;
          if ('transmission' in g) g.transmission = 0; g.map = null; g.userData.base = orig.transmission > 0 ? 0 : orig.opacity;
          g.opacity = Math.max(g.userData.base, TINT[c.tint][1]); A.glassMats.set(orig, g);
        }
        m = g;
      }
      if (o.material !== m) o.material = m;
    }
    md.body.position.y = A.cut ? -(c.drop || 0) / 100 : 0; // wheels left in the body: lowering would sink them
  }
  function apply(car) {
    if (!car) return;
    const c = conf(car.cfg.id);
    car.tune = Object.assign(car.tune || {}, tuneOf(c));
    try { applyLook(car, c); } catch (e) { console.warn('[garage] look', e); }
  }

  // ---------------- turbo: spool whistle + blow-off valve (WebAudio, built lazily after the first key press) ----------------
  let T = null, boost = 0, thrPrev = 0;
  function turboAudio() {
    const a = ctx.audio.ctx; if (!a || !ctx.audio.master) return null;
    const osc = a.createOscillator(); osc.type = 'sine'; osc.frequency.value = 2000;
    const wg = a.createGain(); wg.gain.value = 0; osc.connect(wg); wg.connect(ctx.audio.master); osc.start();
    const nb = a.createBuffer(1, a.sampleRate, a.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ns = a.createBufferSource(); ns.buffer = nb; ns.loop = true;
    const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 6; bp.frequency.value = 3000;
    const hg = a.createGain(); hg.gain.value = 0; ns.connect(bp); bp.connect(hg); hg.connect(ctx.audio.master); ns.start();
    return { a, osc, wg, bp, hg, nb };
  }
  function blowOff(k) {
    const { a, nb } = T, t = a.currentTime;
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = nb; f.type = 'bandpass'; f.Q.value = 2.5;
    f.frequency.setValueAtTime(4200, t); f.frequency.exponentialRampToValueAtTime(900, t + 0.42);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32 * k, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    s.connect(f); f.connect(g); g.connect(ctx.audio.master); s.start(t, Math.random() * 0.5); s.stop(t + 0.5);
  }
  function turboStep(dt) {
    const car = ctx.car; if (!car) return;
    const lvl = lv(conf(car.cfg.id), 'turbo');
    if (!lvl && !T) return;
    if (!T && !(T = turboAudio())) return;
    const live = lvl > 0 && ctx.mode === 'drive' && !ctx.pause && !ctx.audio.muted;
    const thr = live ? ctx.input().throttle : 0;
    const target = thr * Math.min(1, Math.max(0, (car.rpm / car.cfg.red - 0.3) / 0.5));
    boost += (target - boost) * Math.min(1, dt * (target > boost ? 1.6 : 7));
    if (live && thrPrev > 0.5 && thr < 0.1 && boost > 0.4) blowOff(boost);
    thrPrev = thr;
    const t = T.a.currentTime, k = live ? boost : 0, loud = 0.6 + 0.2 * lvl;
    T.osc.frequency.setTargetAtTime(1800 + 5200 * boost, t, 0.05);
    T.wg.gain.setTargetAtTime(0.022 * k * k * loud, t, 0.05);
    T.bp.frequency.setTargetAtTime(2500 + 4500 * boost, t, 0.05);
    T.hg.gain.setTargetAtTime(0.05 * k * k * loud, t, 0.05);
  }

  // ---------------- UI ----------------
  ctx.css(`
  #garBtn { font: 900 20px/1 inherit; font-family: inherit; font-style: italic; padding: 16px 26px; border: 1px solid rgba(255,255,255,.35); border-radius: 10px; background: rgba(20,24,30,.8); color: #fff; cursor: pointer; letter-spacing: 1px; }
  #garBtn:hover { border-color: #ff4d2e; background: rgba(60,22,14,.85); }
  #garBtn small { display: block; font: 600 11px system-ui; font-style: normal; opacity: .7; margin-top: 4px; letter-spacing: 0; }
  #gar { position: fixed; right: 26px; top: 22px; bottom: 104px; width: 410px; z-index: 12; display: flex; flex-direction: column; background: rgba(10,12,16,.9); border: 1px solid rgba(255,255,255,.13); border-radius: 12px; box-shadow: 0 10px 40px rgba(0,0,0,.5); backdrop-filter: blur(6px); }
  #gar header { padding: 14px 16px 0; display: flex; align-items: start; justify-content: space-between; }
  #gar h2 { margin: 0; font-size: 28px; font-weight: 900; font-style: italic; letter-spacing: -0.5px; line-height: 1; } #gar h2 em { color: #ff4d2e; }
  #gar .sub { font-size: 13px; opacity: .75; margin-top: 3px; }
  #gar .pts { text-align: right; font-size: 11px; opacity: .9; } #gar .pts b { display: block; font-size: 20px; color: #9dff7a; }
  #gar .x { font: 700 18px system-ui; background: none; border: 0; color: #fff; opacity: .6; cursor: pointer; padding: 0 0 0 12px; } #gar .x:hover { opacity: 1; }
  #gar nav { display: flex; gap: 6px; padding: 12px 16px 8px; }
  #gar nav button { flex: 1; font: 800 14px system-ui; font-style: italic; padding: 8px; border-radius: 8px; border: 1px solid rgba(255,255,255,.15); background: rgba(255,255,255,.05); color: #fff; cursor: pointer; letter-spacing: 1px; }
  #gar nav button.on { background: #ff4d2e; border-color: #ff4d2e; }
  #gar .body { overflow-y: auto; padding: 4px 16px 14px; flex: 1; }
  #gar .stats { display: grid; grid-template-columns: 92px 1fr 74px; gap: 5px 8px; align-items: center; font-size: 12px; background: rgba(255,255,255,.04); border-radius: 9px; padding: 9px 10px; margin-bottom: 10px; }
  #gar .bar { height: 7px; background: rgba(255,255,255,.12); border-radius: 4px; overflow: hidden; display: flex; }
  #gar .bar i { display: block; height: 100%; background: #d8dde4; } #gar .bar i + i { background: #ff4d2e; box-shadow: 0 0 6px #ff4d2e; }
  #gar .stats span:nth-child(3n) { text-align: right; font-weight: 700; }
  #gar .ug { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; align-items: center; padding: 8px 10px; border-radius: 9px; border: 1px solid rgba(255,255,255,.1); background: rgba(20,24,30,.75); margin-bottom: 6px; }
  #gar .ug b { font-size: 15px; } #gar .ug small { grid-column: 1; font-size: 11px; opacity: .65; }
  #gar .pips { display: flex; gap: 4px; grid-column: 1; margin-top: 3px; }
  #gar .pips button { width: 26px; height: 8px; border-radius: 3px; border: 0; padding: 0; background: rgba(255,255,255,.14); cursor: default; }
  #gar .pips button.own { background: rgba(255,77,46,.35); cursor: pointer; } #gar .pips button.act { background: #ff4d2e; box-shadow: 0 0 6px #ff4d2e; }
  #gar .buy { grid-row: 1 / 4; grid-column: 2; font: 800 13px system-ui; padding: 9px 12px; min-width: 108px; border-radius: 8px; border: 0; background: #ff4d2e; color: #fff; cursor: pointer; }
  #gar .buy:hover:not(:disabled) { background: #ff6a4f; } #gar .buy:disabled { background: rgba(255,255,255,.1); color: rgba(255,255,255,.45); cursor: not-allowed; }
  #gar .buy.max { background: rgba(157,255,122,.15); color: #9dff7a; }
  #gar h3 { font-size: 12px; letter-spacing: 2px; opacity: .7; margin: 12px 0 6px; font-weight: 800; }
  #gar .sw { display: flex; flex-wrap: wrap; gap: 6px; }
  #gar .sw > * { width: 30px; height: 30px; border-radius: 50%; border: 2px solid rgba(255,255,255,.25); cursor: pointer; padding: 0; position: relative; }
  #gar .sw > .on { border-color: #fff; box-shadow: 0 0 0 2px #ff4d2e; }
  #gar .sw .txt { width: auto; border-radius: 15px; padding: 0 11px; font: 700 12px system-ui; color: #fff; background: rgba(255,255,255,.08); }
  #gar .sw label { overflow: hidden; background: conic-gradient(red, yellow, lime, cyan, blue, magenta, red); }
  #gar .sw label input { opacity: 0; width: 100%; height: 100%; cursor: pointer; }
  #gar .seg { display: flex; gap: 5px; flex-wrap: wrap; } #gar .seg button { font: 700 12px system-ui; padding: 6px 10px; border-radius: 7px; border: 1px solid rgba(255,255,255,.15); background: rgba(255,255,255,.06); color: #fff; cursor: pointer; }
  #gar .seg button.on { background: #ff4d2e; border-color: #ff4d2e; }
  #gar input[type=range] { width: 100%; accent-color: #ff4d2e; }
  #gar .note { font-size: 11px; opacity: .6; margin-top: 10px; line-height: 1.4; }
  @media (max-width: 760px) { #gar { left: 10px; right: 10px; width: auto; top: 10px; bottom: 90px; } }
  `);
  const panel = document.createElement('div'); panel.id = 'gar'; panel.className = 'hide'; document.body.appendChild(panel);
  const btn = document.createElement('button'); btn.id = 'garBtn'; btn.innerHTML = 'TUNING<small>ulepszenia i lakier</small>';
  const go = document.getElementById('go');
  if (go && go.parentElement) { const wrap = document.createElement('div'); wrap.style.cssText = 'display:flex;gap:10px;align-items:stretch'; go.parentElement.insertBefore(wrap, go); wrap.append(btn, go); }
  else ctx.menu.appendChild(btn);
  btn.onclick = () => { panel.classList.contains('hide') ? open() : close(); };
  let tab = 'perf';
  const open = () => { panel.classList.remove('hide'); render(); };
  const close = () => panel.classList.add('hide');
  ctx.on('drive', close);

  const fmt = n => Math.round(n).toLocaleString('pl-PL');
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  function bar(base, val, max) { const b = Math.min(base, val) / max * 100, u = Math.max(0, val - base) / max * 100; return `<div class="bar"><i style="width:${Math.min(100, b)}%"></i><i style="width:${Math.min(100 - b, u)}%"></i></div>`; }
  function render() {
    const car = ctx.car; if (!car) return;
    const cfg = car.cfg, c = conf(cfg.id), tn = tuneOf(c), pts = ctx.points;
    const lock0 = THREE.MathUtils.radToDeg(car.lock || THREE.MathUtils.degToRad(48));
    let h = `<header><div><h2>TUNING <em>GARAŻ</em></h2><div class="sub">${esc(cfg.name)}</div></div><div style="display:flex"><div class="pts">PUNKTY<b>${fmt(pts)}</b></div><button class="x" data-a="close" title="Zamknij">✕</button></div></header>
      <nav><button data-tab="perf" class="${tab === 'perf' ? 'on' : ''}">OSIĄGI</button><button data-tab="look" class="${tab === 'look' ? 'on' : ''}">WYGLĄD</button></nav><div class="body">`;
    h += `<div class="stats">
      <span>Moc</span>${bar(cfg.hp, cfg.hp * tn.power, 1000)}<span>${fmt(cfg.hp * tn.power)} KM</span>
      <span>Przyczepność</span>${bar(1, tn.grip, 1.5)}<span>${Math.round(tn.grip * 100)}%</span>
      <span>Skręt</span>${bar(lock0, lock0 * tn.steer, 75)}<span>${Math.round(lock0 * tn.steer)}°</span>
      <span>Masa</span>${bar(cfg.kg * tn.mass, cfg.kg, 2200)}<span>${fmt(cfg.kg * tn.mass)} kg</span></div>`;
    if (tab === 'perf') {
      for (const [k, name, desc, max, base] of UPG) {
        const own = c.own[k] || 0, act = lv(c, k), p = price(base, own);
        let pips = ''; for (let i = 1; i <= max; i++) pips += `<button data-a="lvl" data-k="${k}" data-i="${i}" class="${i <= act ? 'act' : i <= own ? 'own' : ''}" title="${i <= own ? 'Kliknij, aby włączyć/wyłączyć ten poziom' : 'Poziom ' + i}"></button>`;
        h += `<div class="ug"><b>${name} <span style="opacity:.6;font-size:12px">${act}/${max}</span></b>
          <button class="buy ${own >= max ? 'max' : ''}" data-a="buy" data-k="${k}" ${own >= max || pts < p ? 'disabled' : ''}>${own >= max ? 'MAKS.' : 'KUP · ' + fmt(p)}</button>
          <small>${desc}</small><div class="pips">${pips}</div></div>`;
      }
      h += `<div class="note">Punkty zdobywasz driftując. Kupione poziomy możesz wyłączać klikając paski (bez zwrotu punktów).</div>`;
    } else {
      const A = analyse(car.model, cfg), gold = localStorage.getItem('psz_gold') === '1';
      const sw = (a, v, col, on, title) => `<button data-a="${a}" data-v="${v}" class="${on ? 'on' : ''}" title="${title || ''}" style="background:${col}"></button>`;
      h += `<h3>LAKIER</h3><div class="sw"><button class="txt ${!c.paint ? 'on' : ''}" data-a="paint" data-v="">Fabryczny</button>`;
      for (const p of PAINTS) h += sw('paint', p, p, c.paint === p);
      if (gold) h += sw('paint', 'gold', `linear-gradient(135deg,#fff3b0,${GOLD} 45%,#8a6412)`, c.paint === 'gold', 'Złoty');
      const custom = c.paint && c.paint !== 'gold' && !PAINTS.includes(c.paint);
      h += `<label class="${custom ? 'on' : ''}" title="Własny kolor"><input type="color" data-a="paint" value="${custom ? c.paint : '#ff4d2e'}"></label></div>`;
      if (!A.paint.size) h += `<div class="note">Ten model nie ma osobnego materiału lakieru – kolor się nie zmieni.</div>`;
      h += `<h3>WYKOŃCZENIE</h3><div class="seg">${Object.entries(FINISH).map(([k, f]) => `<button data-a="fin" data-v="${k}" class="${c.fin === k ? 'on' : ''}" ${c.paint === 'gold' || !c.paint ? 'disabled style="opacity:.4"' : ''}>${f[0]}</button>`).join('')}</div>`;
      h += `<h3>FELGI</h3><div class="sw"><button class="txt ${!c.rim ? 'on' : ''}" data-a="rim" data-v="">Fabryczne</button>`;
      for (const r of RIMS) h += sw('rim', r, r, c.rim === r);
      const rc = c.rim && !RIMS.includes(c.rim);
      h += `<label class="${rc ? 'on' : ''}" title="Własny kolor"><input type="color" data-a="rim" value="${rc ? c.rim : '#c9ccd0'}"></label></div>`;
      h += `<h3>SZYBY</h3><div class="seg">${TINT.map(([n], i) => `<button data-a="tint" data-v="${i}" class="${(c.tint || 0) === i ? 'on' : ''}">${n}</button>`).join('')}</div>`;
      h += `<h3>PRZEŚWIT: <span id="garDrop">${A.cut && c.drop ? '−' + c.drop + ' cm' : 'fabryczny'}</span></h3><input type="range" min="0" max="8" step="1" value="${c.drop || 0}" data-a="drop" ${A.cut ? '' : 'disabled'}>`;
      if (!A.cut) h += `<div class="note">Ten model ma koła wtopione w karoserię – nie da się go obniżyć.</div>`;
      h += `<h3>NEON</h3><div class="sw"><button class="txt ${!c.neon ? 'on' : ''}" data-a="neon" data-v="">Tęcza</button>`;
      for (const n of NEON) h += sw('neon', n, n, c.neon === n);
      h += `</div><div class="note">Neon włączasz klawiszem <b>U</b> w czasie jazdy. Wygląd jest darmowy i zapisuje się osobno dla każdego auta.</div>`;
    }
    panel.innerHTML = h + '</div>';
  }
  function act(a, el) {
    const car = ctx.car; if (!car) return;
    const c = conf(car.cfg.id), v = el.dataset.v ?? el.value;
    if (a === 'close') return close();
    if (a === 'buy') {
      const u = UPG.find(u => u[0] === el.dataset.k), own = c.own[u[0]] || 0; if (own >= u[3]) return;
      if (!ctx.spend(price(u[4], own))) { ctx.flash('Za mało punktów', '#ff6a5a'); return; }
      c.own[u[0]] = c.lvl[u[0]] = own + 1; ctx.flash(`${u[1]} ${own + 1}/${u[3]}`, '#ffcf3a');
      if (u[0] === 'turbo' && T) blowOff(0.8);
    } else if (a === 'lvl') {
      const k = el.dataset.k, i = +el.dataset.i; if (i > (c.own[k] || 0)) return;
      c.lvl[k] = lv(c, k) === i ? i - 1 : i;
    } else if (a === 'paint') c.paint = v || null;
    else if (a === 'fin') c.fin = v;
    else if (a === 'rim') c.rim = v || null;
    else if (a === 'tint') c.tint = +v;
    else if (a === 'drop') c.drop = +v;
    else if (a === 'neon') { c.neon = v || null; ctx.neon.m.visible = true; }
    save(); apply(car);
    if (a !== 'drop') render(); else panel.querySelector('#garDrop').textContent = c.drop ? '−' + c.drop + ' cm' : 'fabryczny';
  }
  panel.addEventListener('click', e => {
    const t = e.target.closest('[data-tab],[data-a]'); if (!t || t.tagName === 'INPUT' || t.tagName === 'LABEL') return;
    if (t.dataset.tab) { tab = t.dataset.tab; render(); return; }
    act(t.dataset.a, t);
  });
  panel.addEventListener('input', e => { const t = e.target; if (t.dataset.a && (t.type === 'color' || t.type === 'range')) { const a = t.dataset.a; if (t.type === 'color') { conf(ctx.car.cfg.id)[a] = t.value; save(); apply(ctx.car); } else act(a, t); } });
  panel.addEventListener('change', e => { if (e.target.type === 'color') render(); }); // repaint swatch rings once the picker closes

  ctx.on('car', car => { apply(car); if (!panel.classList.contains('hide')) render(); });
  apply(ctx.car);
  ctx.help.push(['Menu → TUNING', 'ulepszenia auta za PUNKTY, lakier, felgi, neon']);

  const neonCol = new THREE.Color();
  return {
    update(dt) { turboStep(dt); },
    afterCamera() { // fx Neon cycles the hue every frame: hold the chosen colour
      const n = ctx.car && conf(ctx.car.cfg.id).neon;
      if (n && ctx.neon.m.visible) ctx.neon.m.material.color.copy(neonCol.set(n));
    },
  };
}
