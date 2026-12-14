// UI: settings (O), big village map (Tab), help (I), fullscreen (F), FPS counter, screen wake lock while driving.
// Settings persist in localStorage 'psz_ui'; graphics level stays main.js's own 'psz_q', optional modules main.js's 'psz_off'.

// real places from the common brief (game metres); major ones always get a label, the rest when there is room
const PLACES = [
  [64, 897, 'DOM', '#ff4d2e', 2],
  [136, -17, 'Kościół', '#ffd36a', 1], [403, -43, 'Dworzec PKP', '#ffd36a', 1], [258, 114, 'Urząd Gminy', '#ffd36a', 1],
  [-239, 71, 'OSP', '#ff5a4a', 1], [-274, 78, 'Policja', '#4f8dff', 1], [-711, 221, 'Szkoła Podstawowa', '#ffd36a', 1],
  [-588, -79, 'Stadion', '#7ad66a', 1], [970, -505, 'PORD – tor', '#c58cff', 1],
  [-676, -627, 'Orlen', '#ff5a4a', 1], [497, 780, 'Orlen', '#ff5a4a', 1],
  [-437, 616, 'Park Lipowy', '#7ad66a', 1], [746, -996, 'Park Brzozowy', '#7ad66a', 1],
  [163, 54, 'Żabka', '#7fd0ff', 0], [-42, 41, 'Koydo', '#7fd0ff', 0], [-168, -49, 'Biedronka', '#7fd0ff', 0],
  [35, 15, 'Zet Delikatesy', '#7fd0ff', 0], [371, 99, 'Lewiatan', '#7fd0ff', 0], [-816, 67, 'Zet', '#7fd0ff', 0],
  [-215, 72, 'Bar Słoneczny', '#7fd0ff', 0], [264, -25, 'Poczta', '#ffd36a', 0], [-639, 258, 'Przedszkole', '#ffd36a', 0],
  [196, 125, 'Hotel Bartnik', '#7fd0ff', 0], [-871, -666, 'Lawendowy Dwór', '#7fd0ff', 0],
  [222, 75, 'Apteka', '#7fd0ff', 0], [57, 79, 'Piekarnia Jędruś', '#7fd0ff', 0],
];
// the game's own keys (main.js); modules add theirs to ctx.help
const BASE_KEYS = [['W / ↑', 'gaz'], ['S / ↓', 'hamulec, wsteczny'], ['A D / ← →', 'skręt'], ['Spacja', 'ręczny – drift!'], ['Shift', 'nitro'],
  ['C', 'kamera'], ['R', 'wróć na drogę'], ['N', 'minimapa'], ['M', 'dźwięk wł./wył.'], ['H', 'klakson'], ['U', 'neon'],
  ['Q', 'jakość grafiki'], ['G / Esc', 'garaż (menu)'], ['Mysz', 'rozglądanie się (kliknij w grę)']];
const DEF = { vol: 100, sens: 1, fov: 62, shadows: true, res: 0, fps: false }; // res 0 = as the graphics level decides
const QNAME = [['high', 'wysoka'], ['low', 'niska'], ['min', 'minimalna']];
const RES = [[0, 'Auto'], [0.5, '50%'], [0.75, '75%'], [1, '100%'], [1.25, '125%'], [1.5, '150%']];

export async function init(ctx) {
  const { renderer, light } = ctx;
  const clamp = (v, a, b, d) => (typeof v === 'number' && isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
  const S = { ...DEF };
  try { Object.assign(S, JSON.parse(localStorage.getItem('psz_ui') || '{}')); } catch { /* corrupt save: defaults */ }
  S.vol = clamp(S.vol, 0, 150, 100); S.sens = clamp(S.sens, 0.3, 3, 1); S.fov = clamp(S.fov, 55, 85, 62);
  S.res = RES.some(r => r[0] === S.res) ? S.res : 0; S.shadows = S.shadows !== false; S.fps = !!S.fps;
  const save = () => localStorage.setItem('psz_ui', JSON.stringify(S));
  ctx.fov = S.fov; ctx.mouseSens = S.sens;

  // graphics: main.js's setupComposer() sets the pixel ratio and light.castShadow for each graphics level and builds the
  // post-processing buffers from that ratio, so the player's choices are applied inside those calls rather than after them
  const setPR = renderer.setPixelRatio.bind(renderer);
  renderer.setPixelRatio = v => setPR(S.res || v);
  let wantCast = light.castShadow;
  Object.defineProperty(light, 'castShadow', { configurable: true, get: () => wantCast && S.shadows, set: v => { wantCast = v; } });
  function applyGfx(shadowsChanged) {
    renderer.shadowMap.enabled = S.shadows;
    if (shadowsChanged) ctx.scene.traverse(o => { const m = o.material; if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true; });
    ctx.quality = ctx.quality; // re-runs setupComposer: pixel ratio (through the wrapper) + composer buffers
  }
  if (!S.shadows || S.res) applyGfx(!S.shadows);

  ctx.help.push(['F', 'pełny ekran'], ['Tab', 'mapa wsi (kółko myszy – zoom)'], ['I', 'pomoc – wszystkie klawisze'], ['O', 'ustawienia']);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const el = (tag, attrs, html) => { const e = document.createElement(tag); Object.assign(e, attrs); if (html) e.innerHTML = html; return e; };

  ctx.css(`
  .uib { font: 800 13px 'Segoe UI', system-ui, sans-serif; font-style: italic; letter-spacing: 1px; min-height: 44px; padding: 10px 16px; border: 1px solid rgba(255,255,255,.3); border-radius: 9px; background: rgba(20,24,30,.8); color: #fff; cursor: pointer; touch-action: manipulation; }
  .uib:hover { border-color: #ff4d2e; background: rgba(60,22,14,.85); }
  #uiBar { position: absolute; top: 26px; right: 30px; display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; max-width: 50vw; }
  @media (max-width: 700px) { #uiBar { position: static; max-width: none; justify-content: flex-start; margin-top: 8px; } }
  .uiov { position: fixed; inset: 0; z-index: 14; display: grid; place-items: center; background: rgba(4,6,9,.55); backdrop-filter: blur(3px); font-family: 'Segoe UI', system-ui, sans-serif; color: #fff; }
  .uip { width: min(560px, 94vw); max-height: 92vh; display: flex; flex-direction: column; background: rgba(10,12,16,.93); border: 1px solid rgba(255,255,255,.13); border-radius: 12px; box-shadow: 0 10px 40px rgba(0,0,0,.5); }
  .uip header, #uiMap header { display: flex; justify-content: space-between; align-items: start; padding: 14px 16px 6px; }
  .uip h2, #uiMap h2 { margin: 0; font-size: 28px; font-weight: 900; font-style: italic; letter-spacing: -0.5px; line-height: 1; } .uip h2 em, #uiMap h2 em { color: #ff4d2e; }
  .uip .sub, #uiMap .sub { font-size: 12px; opacity: .7; margin-top: 4px; }
  .uix { font: 700 20px system-ui; background: none; border: 0; color: #fff; opacity: .65; cursor: pointer; min-width: 44px; min-height: 44px; } .uix:hover { opacity: 1; }
  .uip .body { overflow-y: auto; padding: 4px 16px 16px; }
  .uip h3 { font-size: 12px; letter-spacing: 2px; opacity: .7; margin: 14px 0 6px; font-weight: 800; }
  .uirow { display: grid; grid-template-columns: 150px 1fr 58px; gap: 10px; align-items: center; min-height: 40px; font-size: 14px; }
  .uirow output { text-align: right; font-weight: 700; font-size: 13px; }
  .uirow input[type=range] { width: 100%; accent-color: #ff4d2e; height: 28px; }
  .uiseg { display: flex; gap: 5px; flex-wrap: wrap; grid-column: 2 / 4; }
  .uiseg button { font: 700 13px system-ui; min-height: 36px; padding: 6px 11px; border-radius: 7px; border: 1px solid rgba(255,255,255,.15); background: rgba(255,255,255,.06); color: #fff; cursor: pointer; }
  .uiseg button.on { background: #ff4d2e; border-color: #ff4d2e; }
  .uisw { grid-column: 2 / 4; justify-self: start; position: relative; width: 52px; height: 28px; }
  .uisw input { opacity: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; position: relative; z-index: 1; }
  .uisw i { position: absolute; inset: 0; border-radius: 14px; background: rgba(255,255,255,.18); transition: background .15s; pointer-events: none; }
  .uisw i::after { content: ''; position: absolute; left: 3px; top: 3px; width: 22px; height: 22px; border-radius: 50%; background: #fff; transition: transform .15s; }
  .uisw input:checked + i { background: #ff4d2e; } .uisw input:checked + i::after { transform: translateX(24px); }
  .uisw input:disabled + i { opacity: .5; }
  .uinote { font-size: 11px; opacity: .6; margin-top: 10px; line-height: 1.4; }
  .uikeys { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 4px 14px; font-size: 14px; }
  .uikeys div { display: flex; gap: 10px; align-items: baseline; padding: 3px 0; border-bottom: 1px solid rgba(255,255,255,.06); }
  .uikeys kbd { flex: none; min-width: 74px; text-align: center; font-weight: 700; font-size: 12px; padding: 2px 6px; }
  #uiMap { position: fixed; inset: 0; z-index: 14; background: #121610; font-family: 'Segoe UI', system-ui, sans-serif; color: #fff; touch-action: none; }
  #uiMap canvas { position: absolute; inset: 0; width: 100%; height: 100%; cursor: grab; } #uiMap canvas:active { cursor: grabbing; }
  #uiMap header { position: absolute; left: 0; right: 0; top: 0; pointer-events: none; background: linear-gradient(rgba(8,10,14,.85), rgba(8,10,14,0)); padding-bottom: 30px; }
  #uiMap header > * { pointer-events: auto; }
  #uiMap .zb { position: absolute; right: 18px; bottom: 60px; display: flex; flex-direction: column; gap: 8px; }
  #uiMap .zb .uib { width: 48px; height: 48px; padding: 0; font-size: 22px; font-style: normal; }
  #uiMap .hint { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); font-size: 13px; background: rgba(0,0,0,.55); padding: 5px 14px; border-radius: 20px; white-space: nowrap; }
  #uiTip { position: absolute; pointer-events: none; font: 700 13px system-ui; background: rgba(0,0,0,.8); padding: 4px 9px; border-radius: 6px; white-space: nowrap; transform: translate(12px, -50%); }
  #uiFps { position: fixed; top: 3px; right: 8px; z-index: 9; font: 700 11px ui-monospace, Consolas, monospace; opacity: .8; text-shadow: 0 1px 3px #000; pointer-events: none; }
  #uiTouch { display: none; position: absolute; left: 20px; top: 205px; flex-direction: column; gap: 8px; pointer-events: auto; }
  body.touch #uiTouch { display: flex; } #uiTouch .uib { min-width: 64px; }
  `);

  // ---------------- menu buttons, touch buttons, FPS ----------------
  const bar = el('div', { id: 'uiBar' }, `<button class="uib" data-p="set">USTAWIENIA</button><button class="uib" data-p="map">MAPA</button><button class="uib" data-p="help">POMOC</button><button class="uib" data-p="fs">PEŁNY EKRAN</button>`);
  ctx.menu.appendChild(bar);
  const touchBar = el('div', { id: 'uiTouch' }, `<button class="uib" data-p="map">MAPA</button><button class="uib" data-p="set">OPCJE</button>`);
  ctx.hud.appendChild(touchBar);
  for (const b of [...bar.children, ...touchBar.children]) b.onclick = () => (b.dataset.p === 'fs' ? toggleFS() : show(b.dataset.p));
  const fsBtn = bar.lastChild;
  const menuHelp = ctx.menu.querySelector('.help');
  // appended to the short last line (no extra <br>): the menu is already tight on 768 px tall screens
  if (menuHelp) menuHelp.insertAdjacentHTML('beforeend', ' · <kbd>Tab</kbd> mapa · <kbd>O</kbd> opcje · <kbd>I</kbd> pomoc · <kbd>F</kbd> pełny ekran');
  const fpsEl = el('div', { id: 'uiFps', className: S.fps ? '' : 'hide' }); document.body.appendChild(fpsEl);

  function toggleFS() {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => ctx.flash('Pełny ekran niedostępny', '#ff6a5a'));
  }
  document.addEventListener('fullscreenchange', () => { fsBtn.textContent = document.fullscreenElement ? 'OKNO' : 'PEŁNY EKRAN'; });

  // keep the screen on while driving (school PCs and tablets dim it otherwise)
  let wl = null;
  async function wake(on) {
    try {
      if (on && !wl && navigator.wakeLock && document.visibilityState === 'visible') { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; }); }
      else if (!on && wl) { const w = wl; wl = null; await w.release(); }
    } catch { wl = null; } // not allowed (no user gesture, battery saver...): the game works without it
  }
  document.addEventListener('visibilitychange', () => { if (ctx.mode === 'drive') wake(true); });

  // ---------------- overlays: one at a time; while driving they pause the game ----------------
  const panels = {}, render = {};
  let open = null, pausedByMe = false, prevPause = false;
  function show(name) {
    if (open === name) return hide();
    if (open) panels[open].classList.add('hide');
    else if (ctx.mode === 'drive') { prevPause = ctx.pause; pausedByMe = true; ctx.pause = true; document.exitPointerLock?.(); }
    open = name; panels[name].classList.remove('hide'); render[name]();
  }
  function hide() {
    if (!open) return;
    panels[open].classList.add('hide'); open = null; tip.classList.add('hide');
    if (pausedByMe) { pausedByMe = false; ctx.pause = prevPause; }
  }
  ctx.on('drive', () => { hide(); wake(true); });
  ctx.on('menu', () => { hide(); wake(false); });
  // Escape closes the overlay instead of opening the garage: this runs before main.js's window listener
  document.addEventListener('keydown', e => { if (open && e.code === 'Escape') { e.stopPropagation(); e.preventDefault(); hide(); } }, true);
  const overlay = (id, inner) => {
    const o = el('div', { id, className: 'uiov hide' }, `<div class="uip">${inner}</div>`);
    o.addEventListener('pointerdown', e => { if (e.target === o) hide(); }); // click beside the panel closes it
    document.body.appendChild(o); return o;
  };
  const head = (title, sub) => `<header><div><h2>${title}</h2><div class="sub">${sub}</div></div><button class="uix" title="Zamknij">✕</button></header>`;

  // ---------------- settings ----------------
  const optional = ctx.optional || [];
  panels.set = overlay('uiSet', head('USTAWIENIA', 'Zmiany zapisują się same') + `<div class="body">
    <h3>STEROWANIE I DŹWIĘK</h3>
    <div class="uirow">Głośność<input type="range" id="uiVol" min="0" max="150" step="5"><output></output></div>
    <div class="uirow">Czułość myszy<input type="range" id="uiSens" min="0.3" max="3" step="0.1"><output></output></div>
    <div class="uirow">Pole widzenia<input type="range" id="uiFov" min="55" max="85" step="1"><output></output></div>
    <h3>GRAFIKA</h3>
    <div class="uirow">Jakość<div class="uiseg" id="uiQ">${QNAME.map(([k, n]) => `<button data-v="${k}">${n}</button>`).join('')}</div></div>
    <div class="uirow">Rozdzielczość<div class="uiseg" id="uiRes">${RES.map(([v, n]) => `<button data-v="${v}">${n}</button>`).join('')}</div></div>
    <div class="uirow">Cienie<label class="uisw"><input type="checkbox" id="uiSh"><i></i></label></div>
    <div class="uirow">Licznik FPS<label class="uisw"><input type="checkbox" id="uiFpsOn"><i></i></label></div>
    ${optional.length ? '<h3>DODATKI</h3>' : ''}
    ${optional.map(([n, label]) => `<div class="uirow">${esc(label)}<label class="uisw"><input type="checkbox" data-feat="${esc(n)}"><i></i></label></div>`).join('')}
    <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap"><button class="uib" id="uiFs">PEŁNY EKRAN</button><button class="uib" id="uiDef">PRZYWRÓĆ DOMYŚLNE</button></div>
    <div class="uinote">Słaby komputer? Jakość „minimalna”, rozdzielczość 50–75% i bez cieni. Wyłączone dodatki nie wczytują się przy następnym uruchomieniu.</div>
  </div>`);
  const P = panels.set, $s = sel => P.querySelector(sel);
  P.querySelector('.uix').onclick = hide;
  const fmt1 = v => v.toFixed(1).replace('.', ',');
  const slider = (id, key, out, apply) => {
    const i = $s(id); i.value = S[key]; i.nextElementSibling.textContent = out(S[key]);
    i.oninput = () => { S[key] = +i.value; i.nextElementSibling.textContent = out(S[key]); apply(); save(); };
  };
  let volSet = -1;
  const applyVol = () => { const m = ctx.audio.master; if (m && volSet !== S.vol) { m.gain.value = 0.55 * S.vol / 100; volSet = S.vol; } };
  render.set = () => {
    slider('#uiVol', 'vol', v => v + '%', applyVol);
    slider('#uiSens', 'sens', v => fmt1(v) + '×', () => { ctx.mouseSens = S.sens; });
    slider('#uiFov', 'fov', v => v + '°', () => { ctx.fov = S.fov; });
    for (const b of $s('#uiQ').children) b.classList.toggle('on', b.dataset.v === ctx.quality);
    for (const b of $s('#uiRes').children) b.classList.toggle('on', +b.dataset.v === S.res);
    $s('#uiSh').checked = S.shadows; $s('#uiFpsOn').checked = S.fps;
    for (const i of P.querySelectorAll('[data-feat]')) i.checked = ctx.featureOn(i.dataset.feat);
  };
  $s('#uiQ').onclick = e => { const v = e.target.dataset?.v; if (!v) return; ctx.quality = v; render.set(); };
  $s('#uiRes').onclick = e => { const v = e.target.dataset?.v; if (v === undefined) return; S.res = +v; save(); applyGfx(false); render.set(); };
  $s('#uiSh').onchange = e => { S.shadows = e.target.checked; save(); applyGfx(true); };
  $s('#uiFpsOn').onchange = e => { S.fps = e.target.checked; save(); fpsEl.classList.toggle('hide', !S.fps); };
  $s('#uiFs').onclick = toggleFS;
  $s('#uiDef').onclick = () => {
    const sh = S.shadows !== DEF.shadows, rs = S.res !== DEF.res;
    Object.assign(S, DEF); save(); ctx.fov = S.fov; ctx.mouseSens = S.sens; applyVol(); fpsEl.classList.add('hide');
    if (sh || rs) applyGfx(sh);
    render.set();
  };
  for (const i of P.querySelectorAll('[data-feat]')) i.onchange = async () => {
    i.disabled = true;
    try { await ctx.setFeature(i.dataset.feat, i.checked); } catch (e) { console.warn('[ui] setFeature', e); }
    i.checked = ctx.featureOn(i.dataset.feat); i.disabled = false;
  };

  // ---------------- help ----------------
  panels.help = overlay('uiHelp', head('POMOC', 'Wszystkie klawisze') + '<div class="body"></div>');
  panels.help.querySelector('.uix').onclick = hide;
  const keyList = list => `<div class="uikeys">${list.map(([k, d]) => `<div><kbd>${esc(k)}</kbd><span>${esc(d)}</span></div>`).join('')}</div>`;
  render.help = () => {
    const seen = new Set(), extra = ctx.help.filter(([k, d]) => { const id = k + '|' + d; return !seen.has(id) && seen.add(id); });
    panels.help.querySelector('.body').innerHTML = '<h3>JAZDA</h3>' + keyList(BASE_KEYS) + (extra.length ? '<h3>DODATKI</h3>' + keyList(extra) : '')
      + '<div class="uinote">Drift: rozpędź się, skręć i zaciągnij ręczny (Spacja), potem kontruj kierownicą i dodawaj gazu. Punkty z driftu wydasz w garażu na tuning.</div>';
  };

  // ---------------- big map ----------------
  const M = el('div', { id: 'uiMap', className: 'hide' }, `<canvas></canvas>
    <header><div><h2>MAPA <em>PSZCZÓŁEK</em></h2><div class="sub">© OpenStreetMap · czerwona strzałka – Ty</div></div><button class="uix" title="Zamknij">✕</button></header>
    <div class="zb"><button class="uib" data-z="1.5">+</button><button class="uib" data-z="0.667">−</button><button class="uib" data-z="0" title="Pokaż auto">◎</button></div>
    <div class="hint">kółko myszy – przybliż · przeciągnij – przesuń · Tab / Esc – zamknij</div><div id="uiTip" class="hide"></div>`);
  document.body.appendChild(M); panels.map = M;
  const cv = M.querySelector('canvas'), g = cv.getContext('2d'), tip = M.querySelector('#uiTip');
  M.querySelector('.uix').onclick = hide;
  const mv = { cx: 0, cz: 0, z: 0 }; // view centre (m) and zoom (CSS px per metre)
  let dirty = true, mapT = 0;
  const W = () => cv.clientWidth, H = () => cv.clientHeight;
  function zoomLimits() { const b = ctx.world.bounds; return [Math.min(W() / (b.maxX - b.minX), H() / (b.maxZ - b.minZ)), 8]; }
  function setZoom(z, px = W() / 2, py = H() / 2) { // keeps the world point under (px, py) in place
    const [lo, hi] = zoomLimits(), nz = Math.min(hi, Math.max(lo, z));
    mv.cx += (px - W() / 2) / mv.z - (px - W() / 2) / nz; mv.cz += (py - H() / 2) / mv.z - (py - H() / 2) / nz; mv.z = nz; clampView(); dirty = true;
  }
  function clampView() { const b = ctx.world.bounds; mv.cx = Math.min(b.maxX, Math.max(b.minX, mv.cx)); mv.cz = Math.min(b.maxZ, Math.max(b.minZ, mv.cz)); }
  const centreCar = () => { const c = ctx.car; if (c) { mv.cx = c.x; mv.cz = c.z; } clampView(); dirty = true; };
  render.map = () => { if (!mv.z) mv.z = Math.max(zoomLimits()[0], Math.min(W(), H()) / 1800); centreCar(); drawMap(); };
  M.querySelector('.zb').onclick = e => { const z = e.target.dataset?.z; if (z === undefined) return; if (+z) setZoom(mv.z * z); else centreCar(); };
  cv.addEventListener('wheel', e => { e.preventDefault(); setZoom(mv.z * Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
  let drag = null;
  cv.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointerup', () => { drag = null; });
  cv.addEventListener('pointermove', e => {
    if (drag) { mv.cx -= (e.clientX - drag[0]) / mv.z; mv.cz -= (e.clientY - drag[1]) / mv.z; drag = [e.clientX, e.clientY]; clampView(); dirty = true; tip.classList.add('hide'); return; }
    // tooltip: nearest label-able point within 14 px
    let best = null, bd = 196;
    const test = (x, z, label) => { const dx = (x - mv.cx) * mv.z + W() / 2 - e.offsetX, dy = (z - mv.cz) * mv.z + H() / 2 - e.offsetY, d = dx * dx + dy * dy; if (label && d < bd) { bd = d; best = label; } };
    for (const p of PLACES) test(p[0], p[1], p[2] === 'DOM' ? 'Dom – Łąkowa 27' : p[2]);
    for (const m of ctx.mapMarkers) test(m.x, m.z, m.label);
    tip.classList.toggle('hide', !best);
    if (best) { tip.textContent = best; tip.style.left = e.offsetX + 'px'; tip.style.top = e.offsetY + 'px'; }
  });
  const rects = [];
  function freeSpot(x, y, w, h) { // simple label collision test
    for (const r of rects) if (x < r[2] && x + w > r[0] && y < r[3] && y + h > r[1]) return false;
    rects.push([x, y, x + w, y + h]); return true;
  }
  function label(text, x, y, col, size, force) { // force: drawn even where it collides (the home label sits under the car at spawn)
    g.font = `${size > 12 ? 800 : 700} ${size}px 'Segoe UI', system-ui, sans-serif`;
    const w = g.measureText(text).width;
    if (!freeSpot(x + 6, y - size / 2 - 2, w + 4, size + 4) && !force) return;
    g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.85)'; g.strokeText(text, x + 8, y); g.fillStyle = col; g.fillText(text, x + 8, y);
  }
  function drawMap() {
    dirty = false;
    const w = W(), h = H(), dpr = Math.min(devicePixelRatio || 1, 2), mm = ctx.world.minimap;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#121610'; g.fillRect(0, 0, w, h);
    const sx = x => (x - mv.cx) * mv.z + w / 2, sy = z => (z - mv.cz) * mv.z + h / 2;
    g.imageSmoothingEnabled = mv.z * mm.scale < 3;
    g.drawImage(mm.canvas, sx(mm.minX), sy(mm.minZ), mm.canvas.width * mm.scale * mv.z, mm.canvas.height * mm.scale * mv.z);
    rects.length = 0; g.textBaseline = 'middle';
    const c = ctx.car;
    if (c) rects.push([sx(c.x) - 12, sy(c.z) - 12, sx(c.x) + 12, sy(c.z) + 12]);
    for (const [x, z, name, col, rank] of PLACES) { // DOM first, then major, then the rest
      const px = sx(x), py = sy(z);
      if (px < -50 || py < -20 || px > w + 50 || py > h + 20) continue;
      g.fillStyle = col; g.beginPath(); g.arc(px, py, rank === 2 ? 6 : rank ? 4.5 : 3.5, 0, 7); g.fill();
      g.lineWidth = 1.5; g.strokeStyle = '#000'; g.stroke();
      if (rank || mv.z > 0.7) label(name, px, py, col, rank === 2 ? 16 : rank ? 13 : 12, rank === 2);
    }
    for (const m of ctx.mapMarkers) {
      const px = sx(m.x), py = sy(m.z);
      if (px < -50 || py < -20 || px > w + 50 || py > h + 20) continue;
      g.fillStyle = m.color || '#fff'; g.beginPath(); g.arc(px, py, 3, 0, 7); g.fill(); g.lineWidth = 1; g.strokeStyle = '#000'; g.stroke();
      // a marker for a place already labelled above (landmarks/shops push them too) stays a dot
      if (m.label && mv.z > 1 && !PLACES.some(p => Math.abs(p[0] - m.x) < 40 && Math.abs(p[1] - m.z) < 40)) label(m.label, px, py, '#e8e8e8', 11);
    }
    if (c) { // player arrow
      g.save(); g.translate(sx(c.x), sy(c.z)); g.rotate(Math.PI - c.yaw);
      g.beginPath(); g.moveTo(0, -12); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath();
      g.fillStyle = '#ff3b30'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); g.restore();
    }
    // scale bar
    const len = [10, 20, 50, 100, 200, 500, 1000, 2000].find(l => l * mv.z >= 70) || 2000, bl = len * mv.z;
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(14, h - 46, bl + 16, 30);
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(22, h - 26); g.lineTo(22, h - 20); g.lineTo(22 + bl, h - 20); g.lineTo(22 + bl, h - 26); g.stroke();
    g.font = '700 12px system-ui'; g.fillStyle = '#fff'; g.fillText(len >= 1000 ? len / 1000 + ' km' : len + ' m', 24, h - 33);
  }
  addEventListener('resize', () => { if (open === 'map') dirty = true; });

  // ---------------- hooks ----------------
  let fpsN = 0, fpsT0 = performance.now();
  return {
    update(dt) {
      applyVol();
      if (open === 'map' && ((mapT += dt) > 0.2 || dirty)) { mapT = 0; dirty = true; } // moving markers (police, traffic...)
    },
    afterRender() {
      if (open === 'map' && dirty) drawMap();
      if (S.fps) {
        fpsN++; const now = performance.now();
        if (now - fpsT0 > 500) { fpsEl.textContent = Math.round(fpsN * 1000 / (now - fpsT0)) + ' FPS'; fpsN = 0; fpsT0 = now; }
      }
    },
    key(code, down, e) {
      if (code === 'Tab') { e?.preventDefault(); if (down && !e?.repeat) show('map'); return; }
      if (!down || e?.repeat) return;
      if (code === 'KeyF') toggleFS(); else if (code === 'KeyI') show('help'); else if (code === 'KeyO') show('set');
    },
  };
}
