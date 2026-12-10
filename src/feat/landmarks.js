// Real Pszczółki landmarks on top of the OSM footprints the world already extrudes: church towers, the station
// platforms, the town hall flags, OSP, police, school, post, hotels and the town entry/exit signs.
// Data: data/feat_landmarks.json (tools/feat_landmarks.py). Everything is merged per material (~9 draw calls);
// all sign faces, solid colours and window decals share ONE canvas atlas.
export async function init(ctx) {
  const { THREE, scene, world } = ctx;
  const D = await fetch('data/feat_landmarks.json', { cache: 'no-store' }).then(r => r.json());
  const B = D.b, V3 = THREE.Vector3;

  // ---------------- texture atlas (2048: crisp sign text is the whole point of this module) ----------------
  const S = 2048, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const A = cv.getContext('2d'), R = {}; // name -> [u0, v0, u1, v1]
  const FONT = (w, px) => `${w} ${px}px "Segoe UI", Arial, Helvetica, sans-serif`;
  const fit = (g, text, maxW, px, w = 'bold') => { do g.font = FONT(w, px); while (g.measureText(text).width > maxW && (px -= 2) > 8); return px; };
  const txt = (g, text, x, y, maxW, px, col, w = 'bold', align = 'center') => { fit(g, text, maxW, px, w); g.fillStyle = col; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(text, x, y); };
  const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  function eagle(g, x, y, s, col) { // simplified crowned white eagle of the Polish official plates
    g.save(); g.translate(x, y); g.scale(s / 100, s / 100); g.fillStyle = col;
    for (const m of [1, -1]) {
      g.save(); g.translate(50, 0); g.scale(m, 1); g.translate(-50, 0);
      g.beginPath(); g.moveTo(54, 40); g.quadraticCurveTo(70, 18, 94, 22);
      for (let i = 0; i < 5; i++) { const fx = 94 - i * 8, fy = 30 + i * 7; g.lineTo(fx, fy); g.lineTo(fx - 5, fy - 2); }
      g.lineTo(56, 62); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(52, 74); g.lineTo(62, 86); g.lineTo(58, 90); g.lineTo(50, 80); g.fill(); // leg
      g.restore();
    }
    g.beginPath(); g.ellipse(50, 54, 10, 21, 0, 0, 7); g.fill();
    g.beginPath(); g.arc(52, 27, 8, 0, 7); g.fill();
    g.beginPath(); g.moveTo(58, 24); g.lineTo(67, 29); g.lineTo(58, 32); g.fill();
    g.fillRect(43, 13, 17, 5); for (const cx of [44, 51.5, 59]) { g.beginPath(); g.moveTo(cx - 3, 14); g.lineTo(cx, 6); g.lineTo(cx + 3, 14); g.fill(); }
    g.beginPath(); g.moveTo(42, 72); g.lineTo(58, 72); g.lineTo(66, 94); g.lineTo(50, 88); g.lineTo(34, 94); g.fill(); // tail
    g.restore();
  }
  const plate = lines => (g, w, h) => { // red "tablica urzędowa": eagle + white text
    g.fillStyle = '#c8102e'; g.fillRect(0, 0, w, h); g.strokeStyle = '#e8c76a'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
    eagle(g, 22, (h - 120) / 2, 120, '#ffffff');
    lines.forEach((l, i) => txt(g, l, 170 + (w - 190) / 2, h / 2 + (i - (lines.length - 1) / 2) * (h - 40) / lines.length, w - 200, l === l.toUpperCase() ? 34 : 28, '#fff'));
  };
  const townSign = (name, exit) => (g, w, h) => {
    g.fillStyle = '#fbfbf7'; rr(g, 0, 0, w, h, 26); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 12; rr(g, 16, 16, w - 32, h - 32, 18); g.stroke();
    txt(g, name, w / 2, h / 2 + 4, w - 90, 118, '#111');
    if (exit) { g.strokeStyle = '#d0141e'; g.lineWidth = 20; g.beginPath(); g.moveTo(40, h - 34); g.lineTo(w - 40, 34); g.stroke(); }
  };
  const ENTRIES = {
    white: [24, 24, '#f4f4f0'], yellow: [24, 24, '#e6bd1c'], red: [24, 24, '#b52a20'], stone: [24, 24, '#cfc5b0'], dark: [24, 24, '#2b2e31'],
    plaster: [24, 24, '#e4ddcf'], wood: [24, 24, '#7a4e2c'], concrete: [24, 24, '#8d8983'], navy: [24, 24, '#173a74'], lav: [24, 24, '#7d5aa6'],
    pkp: [512, 104, (g, w, h) => { g.fillStyle = '#173a74'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 5; g.strokeRect(7, 7, w - 14, h - 14); txt(g, 'Pszczółki', w / 2, h / 2 + 3, w - 50, 70, '#fff'); }],
    pkpS: [512, 104, (g, w, h) => { g.fillStyle = '#173a74'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 5; g.strokeRect(7, 7, w - 14, h - 14); txt(g, 'Skowarcz', w / 2, h / 2 + 3, w - 50, 70, '#fff'); }],
    peron1: [200, 104, (g, w, h) => { g.fillStyle = '#173a74'; g.fillRect(0, 0, w, h); txt(g, 'peron', w * 0.36, h / 2, 110, 34, '#fff', '600'); txt(g, '1', w * 0.8, h / 2 + 2, 60, 74, '#fff'); }],
    peron2: [200, 104, (g, w, h) => { g.fillStyle = '#173a74'; g.fillRect(0, 0, w, h); txt(g, 'peron', w * 0.36, h / 2, 110, 34, '#fff', '600'); txt(g, '2', w * 0.8, h / 2 + 2, 60, 74, '#fff'); }],
    station: [1024, 120, (g, w, h) => { g.fillStyle = '#efe9dc'; g.fillRect(0, 0, w, h); g.strokeStyle = '#173a74'; g.lineWidth = 6; g.strokeRect(5, 5, w - 10, h - 10); txt(g, 'P S Z C Z Ó Ł K I', w / 2, h / 2 + 4, w - 80, 92, '#173a74'); }],
    townhall: [1024, 150, (g, w, h) => { g.fillStyle = '#f1ede4'; g.fillRect(0, 0, w, h); g.fillStyle = '#c8102e'; g.fillRect(0, h - 14, w, 14); txt(g, 'URZĄD GMINY PSZCZÓŁKI', w / 2, h / 2 - 4, w - 60, 84, '#2a2d33'); }],
    plateTH: [560, 200, plate(['URZĄD GMINY', 'PSZCZÓŁKI'])],
    platePol: [560, 220, plate(['KOMENDA POWIATOWA POLICJI', 'W PRUSZCZU GDAŃSKIM', 'POSTERUNEK POLICJI', 'W PSZCZÓŁKACH'])],
    plateSch: [560, 220, plate(['SZKOŁA PODSTAWOWA', 'im. Bohaterów Ziemi Gdańskiej', 'W PSZCZÓŁKACH'])],
    police: [560, 120, (g, w, h) => { g.fillStyle = '#14295a'; g.fillRect(0, 0, w, h); g.fillStyle = '#f2c230'; g.fillRect(0, h - 10, w, 10); txt(g, 'POLICJA', w / 2, h / 2 - 2, w - 60, 86, '#fff'); }],
    osp: [1024, 170, (g, w, h) => { g.fillStyle = '#b52a20'; g.fillRect(0, 0, w, h); txt(g, 'OSP PSZCZÓŁKI', w / 2, h * 0.38, w - 60, 88, '#fff'); txt(g, 'OCHOTNICZA STRAŻ POŻARNA', w / 2, h * 0.79, w - 120, 40, '#ffe2a0', '600'); }],
    garage: [256, 256, (g, w, h) => {
      g.fillStyle = '#b8231b'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 6; i++) { const y = i * h / 6; g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, y, w, 3); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, y + 3, w, 2); }
      g.fillStyle = '#26323b'; for (let k = 0; k < 4; k++) g.fillRect(14 + k * 60, h / 6 * 1 + 8, 46, h / 6 - 16);
      g.strokeStyle = '#ddd'; g.lineWidth = 8; g.strokeRect(0, 0, w, h);
    }],
    school: [1024, 150, (g, w, h) => { g.fillStyle = '#f3f0e8'; g.fillRect(0, 0, w, h); txt(g, 'SZKOŁA PODSTAWOWA', w / 2, h * 0.36, w - 60, 72, '#1e3d6e'); txt(g, 'im. Bohaterów Ziemi Gdańskiej w Pszczółkach', w / 2, h * 0.76, w - 80, 40, '#1e3d6e', '600'); }],
    kinder: [560, 200, (g, w, h) => {
      g.fillStyle = '#fff6d6'; rr(g, 0, 0, w, h, 30); g.fill(); g.strokeStyle = '#f2a81d'; g.lineWidth = 10; rr(g, 6, 6, w - 12, h - 12, 26); g.stroke();
      const bx = 82, by = 104; // the bee
      g.fillStyle = 'rgba(170,220,255,0.9)'; g.beginPath(); g.ellipse(bx - 14, by - 42, 20, 30, -0.5, 0, 7); g.fill(); g.beginPath(); g.ellipse(bx + 12, by - 44, 18, 28, 0.5, 0, 7); g.fill();
      g.fillStyle = '#f6c21a'; g.beginPath(); g.ellipse(bx, by, 46, 34, 0, 0, 7); g.fill();
      g.save(); g.clip(); g.fillStyle = '#222'; for (const sx of [-20, 4, 28]) g.fillRect(bx + sx, by - 40, 11, 80); g.restore();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(bx - 26, by - 8, 9, 0, 7); g.fill(); g.fillStyle = '#222'; g.beginPath(); g.arc(bx - 28, by - 8, 4.5, 0, 7); g.fill();
      txt(g, 'Przedszkole Gminne', 330, 62, 380, 40, '#c2410c'); txt(g, '„Pszczółka Maja”', 330, 128, 380, 58, '#1f7a3a');
    }],
    post: [600, 120, (g, w, h) => {
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#d4202a'; g.fillRect(0, 0, h, h);
      g.strokeStyle = '#ffd200'; g.lineWidth = 9; g.beginPath(); g.arc(h / 2 + 4, h / 2, 26, 0.6, 5.6); g.stroke(); // post horn
      g.beginPath(); g.moveTo(h / 2 + 24, h / 2 - 15); g.lineTo(h - 14, h / 2 - 30); g.lineTo(h - 14, h / 2 + 30); g.lineTo(h / 2 + 24, h / 2 + 15); g.fillStyle = '#ffd200'; g.fill();
      txt(g, 'POCZTA POLSKA', h + (w - h) / 2, h / 2 + 2, w - h - 30, 66, '#d4202a');
    }],
    postbox: [96, 128, (g, w, h) => { g.fillStyle = '#d4202a'; g.fillRect(0, 0, w, h); g.fillStyle = '#222'; g.fillRect(16, 18, w - 32, 10); g.strokeStyle = '#ffd200'; g.lineWidth = 6; g.beginPath(); g.arc(w / 2, 74, 18, 0.6, 5.6); g.stroke(); }],
    bartnik: [512, 230, (g, w, h) => {
      g.fillStyle = '#2f3b26'; g.fillRect(0, 0, w, h); g.strokeStyle = '#c9a54a'; g.lineWidth = 6; g.strokeRect(12, 12, w - 24, h - 24);
      txt(g, 'HOTEL · RESTAURACJA', w / 2, 52, w - 80, 30, '#e6cf8a', '600'); txt(g, 'BARTNIK', w / 2, 118, w - 70, 92, '#f1d98e');
      txt(g, '★ ★ ★', w / 2, 184, 200, 32, '#c9a54a');
    }],
    lawenda: [512, 230, (g, w, h) => {
      g.fillStyle = '#7d5aa6'; g.fillRect(0, 0, w, h); g.strokeStyle = '#efe6fa'; g.lineWidth = 5; g.strokeRect(12, 12, w - 24, h - 24);
      txt(g, 'Lawendowy Dwór', w / 2, 96, w - 60, 70, '#fff', 'italic bold'); txt(g, 'hotel · restauracja · wesela', w / 2, 168, w - 90, 32, '#efe6fa', '600');
    }],
    inP: [512, 224, townSign('Pszczółki', false)], outP: [512, 224, townSign('Pszczółki', true)],
    inS: [512, 224, townSign('Skowarcz', false)], outS: [512, 224, townSign('Skowarcz', true)],
    br: [256, 300, (g, w, h) => {
      g.fillStyle = '#1b5fae'; rr(g, 0, 0, w, h, 20); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 6; rr(g, 8, 8, w - 16, h - 16, 14); g.stroke();
      txt(g, 'B&R', w / 2, 62, w - 40, 72, '#fff');
      g.strokeStyle = '#fff'; g.lineWidth = 7; for (const cx of [70, 186]) { g.beginPath(); g.arc(cx, 160, 34, 0, 7); g.stroke(); } // bicycle
      g.beginPath(); g.moveTo(70, 160); g.lineTo(112, 120); g.lineTo(168, 120); g.lineTo(186, 160); g.moveTo(112, 120); g.lineTo(128, 160); g.lineTo(168, 120); g.moveTo(104, 108); g.lineTo(124, 108); g.moveTo(166, 120); g.lineTo(160, 102); g.stroke();
      txt(g, 'Pszczółki', w / 2, 248, w - 40, 40, '#fff', '600');
    }],
    lancet: [128, 384, (g, w, h) => { // pointed-arch stained-glass window in a sandstone frame
      const arch = (o) => { g.beginPath(); g.moveTo(o, h); g.lineTo(o, w * 0.55); g.quadraticCurveTo(o, o * 0.5, w / 2, o * 0.6); g.quadraticCurveTo(w - o, o * 0.5, w - o, w * 0.55); g.lineTo(w - o, h); g.closePath(); };
      g.fillStyle = '#cfc5b0'; g.fillRect(0, 0, w, h); arch(0); g.fillStyle = '#d8cfbb'; g.fill();
      arch(12); g.fillStyle = '#1d2733'; g.fill(); g.save(); arch(12); g.clip();
      const C = ['#2a4f8a', '#7a2230', '#b8892a', '#2f6a4a', '#3c6fae', '#8a3a24'];
      for (let y = 0; y < h; y += 22) for (let x = 0; x < w; x += 26) { g.fillStyle = C[(x * 7 + y * 3) % C.length]; g.globalAlpha = 0.55; g.fillRect(x + 2, y + 2, 22, 18); }
      g.globalAlpha = 1; g.fillStyle = '#c8bfa9'; g.fillRect(w / 2 - 3, 40, 6, h); g.restore();
      g.fillStyle = '#c8bfa9'; g.fillRect(0, h - 10, w, 10);
    }],
    rose: [256, 256, (g, w, h) => {
      g.clearRect(0, 0, w, h); g.fillStyle = '#cfc5b0'; g.beginPath(); g.arc(128, 128, 126, 0, 7); g.fill(); g.fillStyle = '#1d2733'; g.beginPath(); g.arc(128, 128, 108, 0, 7); g.fill();
      for (let i = 0; i < 12; i++) { g.fillStyle = ['#2a4f8a', '#7a2230', '#b8892a'][i % 3]; g.globalAlpha = 0.6; g.beginPath(); g.moveTo(128, 128); g.arc(128, 128, 100, i * Math.PI / 6 + 0.06, (i + 1) * Math.PI / 6 - 0.06); g.fill(); }
      g.globalAlpha = 1; g.fillStyle = '#cfc5b0'; g.beginPath(); g.arc(128, 128, 22, 0, 7); g.fill();
    }],
    portal: [256, 400, (g, w, h) => {
      g.fillStyle = '#cfc5b0'; g.fillRect(0, 0, w, h);
      for (const [o, c] of [[0, '#bfb49c'], [18, '#d6ccb7'], [34, '#bfb49c']]) { g.fillStyle = c; g.beginPath(); g.moveTo(o, h); g.lineTo(o, 150); g.quadraticCurveTo(o, o * 0.6, w / 2, o * 0.7 + 6); g.quadraticCurveTo(w - o, o * 0.6, w - o, 150); g.lineTo(w - o, h); g.fill(); }
      g.fillStyle = '#5b3a22'; g.beginPath(); g.moveTo(50, h); g.lineTo(50, 160); g.quadraticCurveTo(50, 60, w / 2, 56); g.quadraticCurveTo(w - 50, 60, w - 50, 160); g.lineTo(w - 50, h); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(w / 2 - 2, 60, 4, h); for (let y = 120; y < h; y += 36) g.fillRect(50, y, w - 100, 3);
      g.fillStyle = '#c9a54a'; g.beginPath(); g.arc(w / 2 - 14, 260, 5, 0, 7); g.arc(w / 2 + 14, 260, 5, 0, 7); g.fill();
    }],
    clock: [256, 256, (g, w, h) => {
      g.fillStyle = '#cfc5b0'; g.fillRect(0, 0, w, h); g.fillStyle = '#20242a'; g.beginPath(); g.arc(128, 128, 118, 0, 7); g.fill();
      g.fillStyle = '#f2efe6'; g.beginPath(); g.arc(128, 128, 104, 0, 7); g.fill(); g.fillStyle = '#20242a';
      for (let i = 0; i < 12; i++) { g.save(); g.translate(128, 128); g.rotate(i * Math.PI / 6); g.fillRect(-4, -98, 8, i % 3 ? 14 : 24); g.restore(); }
      g.lineCap = 'round'; g.strokeStyle = '#20242a'; g.lineWidth = 9; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 - 46, 128 - 30); g.stroke();
      g.lineWidth = 6; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + 62, 128 - 52); g.stroke();
    }],
    louvre: [128, 256, (g, w, h) => {
      g.fillStyle = '#cfc5b0'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b1d20'; g.beginPath(); g.moveTo(12, h); g.lineTo(12, 60); g.quadraticCurveTo(12, 8, w / 2, 8); g.quadraticCurveTo(w - 12, 8, w - 12, 60); g.lineTo(w - 12, h); g.fill();
      g.fillStyle = '#5d4a36'; for (let y = 60; y < h; y += 20) g.fillRect(12, y, w - 24, 9);
    }],
    flagPL: [160, 100, (g, w, h) => { g.fillStyle = '#f7f7f7'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#d4213d'; g.fillRect(0, h / 2, w, h / 2); }],
    flagEU: [240, 160, (g, w, h) => {
      g.fillStyle = '#003399'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffcc00';
      for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, x = w / 2 + Math.cos(a) * 50, y = h / 2 + Math.sin(a) * 50; g.beginPath(); for (let k = 0; k < 10; k++) { const r = k % 2 ? 3.4 : 8.5, b = -Math.PI / 2 + k * Math.PI / 5; g.lineTo(x + Math.cos(b) * r, y + Math.sin(b) * r); } g.fill(); }
    }],
  };
  { // shelf packing, tallest first; 6 px gutters so mipmaps don't bleed between entries
    let x = 0, y = 0, rowH = 0;
    for (const [k, [w, h, draw]] of Object.entries(ENTRIES).sort((a, b) => b[1][1] - a[1][1])) {
      if (x + w + 6 > S) { x = 0; y += rowH + 6; rowH = 0; }
      A.save(); A.translate(x, y); A.beginPath(); A.rect(0, 0, w, h); A.clip();
      if (typeof draw === 'string') { A.fillStyle = draw; A.fillRect(0, 0, w, h); } else draw(A, w, h);
      A.restore();
      R[k] = [(x + 0.5) / S, 1 - (y + h - 0.5) / S, (x + w - 0.5) / S, 1 - (y + 0.5) / S];
      x += w + 6; rowH = Math.max(rowH, h);
    }
    if (y + rowH > S) console.warn('[landmarks] atlas overflow');
  }
  const atlas = new THREE.CanvasTexture(cv); atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 8;

  const canvasTex = (size, draw, rep) => { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (rep) t.repeat.set(rep, rep); return t; };
  const brickT = canvasTex(512, (g, s) => { // 8 bricks x 16 courses = 2 m x 1.04 m
    g.fillStyle = '#b9ab98'; g.fillRect(0, 0, s, s);
    const bw = s / 8, bh = s / 16;
    for (let r = 0; r < 16; r++) for (let k = -1; k < 9; k++) {
      const v = Math.random(), x = k * bw + (r % 2 ? bw / 2 : 0);
      g.fillStyle = `rgb(${150 + v * 40 | 0},${62 + v * 22 | 0},${44 + v * 14 | 0})`; g.fillRect(x + 2, r * bh + 2, bw - 4, bh - 4);
      g.fillStyle = 'rgba(0,0,0,0.1)'; g.fillRect(x + 2, r * bh + bh - 5, bw - 4, 3);
    }
  });
  const paveT = canvasTex(256, (g, s) => { // grey concrete pavers, 1 m
    g.fillStyle = '#7c7a76'; g.fillRect(0, 0, s, s);
    for (let r = 0; r < 8; r++) for (let k = -1; k < 5; k++) { const v = 0.85 + Math.random() * 0.2 | 0, c = 150 + Math.random() * 30 | 0; g.fillStyle = `rgb(${c},${c - 2},${c - 6})`; g.fillRect(k * 64 + (r % 2) * 32 + 2, r * 32 + 2, 60, 28); }
  });

  const M = {
    atlas: new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.6, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    brick: new THREE.MeshStandardMaterial({ map: brickT, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    pave: new THREE.MeshStandardMaterial({ map: paveT, roughness: 0.92 }),
    metal: new THREE.MeshStandardMaterial({ color: '#80868c', metalness: 0.6, roughness: 0.45 }),
    gold: new THREE.MeshStandardMaterial({ color: '#d9ae4c', metalness: 1, roughness: 0.28 }),
    slate: new THREE.MeshStandardMaterial({ color: '#3f5c55', metalness: 0.35, roughness: 0.5, flatShading: true }),
    glass: new THREE.MeshStandardMaterial({ color: '#b9d2dc', metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
    lamp: new THREE.MeshStandardMaterial({ color: '#fff7e0', emissive: '#ffd998', emissiveIntensity: 0.7, roughness: 0.4 }),
    flag: new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.85, side: THREE.DoubleSide }),
  };
  const uT = { value: 0 };
  M.flag.onBeforeCompile = sh => { // cloth wave: fl = 0 at the pole .. 1 at the free end, ft = direction along the flag
    sh.uniforms.uT = uT;
    sh.vertexShader = 'attribute float fl; attribute vec3 ft; uniform float uT;\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = vec3(normal);
        float ph = fl * 5.5 - uT * 6.0 + (position.x + position.z) * 0.3;
        float wv = sin(ph) * 0.14 * fl, dw = (cos(ph) * 5.5 * fl + sin(ph)) * 0.14 / 1.6;
        objectNormal = normalize(objectNormal - ft * dw);`)
      .replace('#include <begin_vertex>', 'vec3 transformed = position + normal * wv - vec3(0.0, 0.06 * fl * fl, 0.0);');
  };

  // ---------------- geometry accumulators: one merged mesh per material ----------------
  const acc = {}; for (const k in M) acc[k] = { p: [], n: [], u: [], fl: [], ft: [] };
  const va = new V3(), vb = new V3(), vc = new V3(), vn = new V3();
  function tri(k, a, b, c, ua, ub, uc, want) { // want = desired normal [x,y,z]: winding flipped to match
    va.fromArray(b).sub(vb.fromArray(a)); vc.fromArray(c).sub(vb); vn.crossVectors(va, vc).normalize();
    if (want && vn.x * want[0] + vn.y * want[1] + vn.z * want[2] < 0) { [b, c] = [c, b]; [ub, uc] = [uc, ub]; vn.negate(); }
    const o = acc[k]; o.p.push(...a, ...b, ...c); o.u.push(...ua, ...ub, ...uc);
    for (let i = 0; i < 3; i++) o.n.push(vn.x, vn.y, vn.z);
  }
  const quad = (k, a, b, c, d, ua, ub, uc, ud, want) => { tri(k, a, b, c, ua, ub, uc, want); tri(k, a, c, d, ua, uc, ud, want); };
  const m4 = new THREE.Matrix4(), e3 = new THREE.Euler(), qq = new THREE.Quaternion(), one = new V3(1, 1, 1);
  // add a three geometry: placed at (x,y,z) turned by ry; uv: null = keep, string = atlas entry (solid -> centre, else stretched)
  function put(k, geo, x, y, z, ry = 0, uv = null, rx = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    m4.compose(vn.set(x, y, z), qq.setFromEuler(e3.set(rx, ry, 0, 'YXZ')), one); g.applyMatrix4(m4);
    const o = acc[k], P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    const r = typeof uv === 'string' ? R[uv] : null, solid = r && r[2] - r[0] < 40 / S;
    for (let i = 0; i < P.count; i++) {
      o.p.push(P.getX(i), P.getY(i), P.getZ(i)); o.n.push(N.getX(i), N.getY(i), N.getZ(i));
      const u = U ? U.getX(i) : 0, v = U ? U.getY(i) : 0;
      if (solid) o.u.push((r[0] + r[2]) / 2, (r[1] + r[3]) / 2);
      else if (r) o.u.push(r[0] + u * (r[2] - r[0]), r[1] + v * (r[3] - r[1]));
      else o.u.push(u, v);
    }
    return g;
  }
  const mbox = (w, h, d, s = 1) => { // box with metre UVs / s (for tiling textures)
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const j = f * 4 + i; uv.setXY(j, uv.getX(j) * dims[f][0] / s, uv.getY(j) * dims[f][1] / s); }
    return g;
  };
  const plane = (w, h) => new THREE.PlaneGeometry(w, h);
  const cyl = (r1, r2, h, n = 8) => new THREE.CylinderGeometry(r1, r2, h, n);
  const cross = (x, y, z, ry, s = 1) => { // gold cross, y = foot
    put('gold', new THREE.BoxGeometry(0.16 * s, 2.4 * s, 0.16 * s), x, y + 1.2 * s, z, ry);
    put('gold', new THREE.BoxGeometry(1.3 * s, 0.16 * s, 0.16 * s), x, y + 1.65 * s, z, ry);
  };
  // two-faced sign board: atlas face front, `back` face (or dark) behind, thin dark frame
  function board(x, y, z, ry, w, h, front, back = null, depth = 0.08) {
    put('atlas', mbox(w + 0.06, h + 0.06, depth), x, y, z, ry, 'dark');
    const sx = Math.sin(ry), cz = Math.cos(ry), o = depth / 2 + 0.006;
    put('atlas', plane(w, h), x + sx * o, y, z + cz * o, ry, front);
    if (back) put('atlas', plane(w, h), x - sx * o, y, z - cz * o, ry + Math.PI, back);
  }
  const FLOOR_GAP = 3.1; // world.js facades: 3 m floors, windows 0.9-2.3 m: wall boards sit in the gap above the ground floor
  const markers = (x, z, label, color = '#ffd36a') => ctx.mapMarkers.push({ x, z, color, label });

  // ---------------- footprint helpers (same winding + roof model as world.js) ----------------
  const area = p => { let a = 0; const n = p.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; } return a / 2; };
  function walls(b) {
    const p = b.p, n = p.length / 2, sgn = area(p) > 0 ? 1 : -1, out = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[j * 2], z2 = p[j * 2 + 1], l = Math.hypot(x2 - x1, z2 - z1);
      if (l < 0.01) continue;
      out.push({ x1, z1, x2, z2, l, dx: (x2 - x1) / l, dz: (z2 - z1) / l, nx: sgn * (z2 - z1) / l, nz: -sgn * (x2 - x1) / l, mx: (x1 + x2) / 2, mz: (z1 + z2) / 2 });
    }
    return out;
  }
  // wall facing the point (outward side looks at it), at least minL long, middle closest
  const facing = (b, px, pz, minL = 4) => walls(b).filter(w => w.l >= minL && w.nx * (px - w.mx) + w.nz * (pz - w.mz) > 0)
    .sort((a, c) => Math.hypot(px - a.mx, pz - a.mz) - Math.hypot(px - c.mx, pz - c.mz))[0];
  // frontmost wall towards the road (smallest distance along its normal), so a set-back wing loses
  const frontWall = (b, minL) => walls(b).filter(w => w.l >= minL && w.nx * (b.road[0] - w.mx) + w.nz * (b.road[1] - w.mz) > 0.7 * Math.hypot(b.road[0] - w.mx, b.road[1] - w.mz))
    .sort((a, c) => (a.nx * (b.road[0] - a.mx) + a.nz * (b.road[1] - a.mz)) - (c.nx * (b.road[0] - c.mx) + c.nz * (b.road[1] - c.mz)))[0];
  // point on a wall: s metres from its middle along the wall as seen from outside (+ = viewer's right), out = metres in front
  const onWall = (w, s, out) => { const rx = w.nz, rz = -w.nx; return [w.mx + rx * s + w.nx * out, w.mz + rz * s + w.nz * out]; };
  const wallRot = w => Math.atan2(w.nx, w.nz);
  // world.js fits round(l / 3.2) window bays per wall: the plain wall between two windows nearest to s (plates go there)
  const gapS = (w, s) => {
    const n = Math.max(1, Math.round(w.l / 3.2)), bw = w.l / n, c = [];
    if (bw * 0.29 > 1.25) c.push(w.l / 2 - bw * 0.145, -w.l / 2 + bw * 0.145); // plain wall at the corners (window = 0.42 of a bay)
    for (let k = 1; k < n; k++) c.push((k / n - 0.5) * w.l);
    return c.length ? c.sort((a, b) => Math.abs(a - s) - Math.abs(b - s))[0] : s;
  };
  function roofModel(b) {
    const [t, he, hr, ax, az, am, cm, L, W] = b.roof, pitch = hr - he, dA = Math.max(0, L - W), dC = Math.max(0, W - L);
    const S2 = { flat: () => 0, gA: (u, v) => Math.abs(v) / W, gC: (u, v) => Math.abs(u) / L,
      hA: (u, v) => Math.max(Math.abs(v) / W, (Math.abs(u) - dA) / W), hC: (u, v) => Math.max(Math.abs(u) / L, (Math.abs(v) - dC) / L) }[t];
    const U = (x, z) => x * ax + z * az - am, Vv = (x, z) => -x * az + z * ax - cm;
    const kinks = { flat: [], gA: [[0, 1, 0]], gC: [[1, 0, 0]], hA: [[0, 1, 0], [-1, 1, dA], [1, 1, dA], [-1, -1, dA], [1, -1, dA]], hC: [[1, 0, 0], [1, -1, dC], [1, 1, dC], [-1, -1, dC], [-1, 1, dC]] }[t];
    return {
      H: (x, z) => hr - pitch * Math.min(1.2, Math.max(0, S2(U(x, z), Vv(x, z)))), he, hr,
      top: [am * ax - cm * az, am * az + cm * ax], // ridge centre
      cuts(w) { const u1 = U(w.x1, w.z1), v1 = Vv(w.x1, w.z1), u2 = U(w.x2, w.z2), v2 = Vv(w.x2, w.z2), ts = [0, 1];
        for (const [a, bb, c] of kinks) { const f1 = a * u1 + bb * v1 + c, f2 = a * u2 + bb * v2 + c; if ((f1 > 0) !== (f2 > 0) && Math.abs(f1 - f2) > 1e-9) ts.push(f1 / (f1 - f2)); }
        return ts.sort((a, c) => a - c); },
    };
  }
  // cover the generic walls with a skin (brick for the churches, a coloured band for OSP); band = [from top, to top] metres
  function skin(b, k, uvKey, off = 0.07, band = null) {
    const rm = roofModel(b);
    for (const w of walls(b)) {
      const ts = rm.cuts(w), ox = w.nx * off, oz = w.nz * off;
      for (let i = 0; i + 1 < ts.length; i++) {
        const ta = ts[i], tb = ts[i + 1]; if (tb - ta < 1e-6) continue;
        const xa = w.x1 + (w.x2 - w.x1) * ta + ox, za = w.z1 + (w.z2 - w.z1) * ta + oz, xb = w.x1 + (w.x2 - w.x1) * tb + ox, zb = w.z1 + (w.z2 - w.z1) * tb + oz;
        let ha = rm.H(xa - ox, za - oz), hb = rm.H(xb - ox, zb - oz), ya = 0, yb = 0;
        if (band) { ya = ha - band[0]; yb = hb - band[0]; ha -= band[1]; hb -= band[1]; }
        const sa = w.l * ta / 2, sb = w.l * tb / 2, want = [w.nx, 0, w.nz];
        if (uvKey) { const r = R[uvKey], c = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2]; quad(k, [xa, ya, za], [xb, yb, zb], [xb, hb, zb], [xa, ha, za], c, c, c, c, want); }
        else quad(k, [xa, ya, za], [xb, yb, zb], [xb, hb, zb], [xa, ha, za], [sa, ya / 1.04], [sb, yb / 1.04], [sb, hb / 1.04], [sa, ha / 1.04], want);
      }
    }
    return rm;
  }
  // church windows: rows of lancets on long walls, one tall lancet + rose window on high gable ends
  function churchWindows(b, rm, skipNear, minBottom = 0.9) {
    for (const w of walls(b)) {
      if (w.l < 3.5 || (skipNear && Math.hypot(w.mx - skipNear[0], w.mz - skipNear[1]) < skipNear[2])) continue;
      const hEnd = Math.min(rm.H(w.x1, w.z1), rm.H(w.x2, w.z2)), hMid = rm.H(w.mx, w.mz), ry = wallRot(w);
      if (hMid - hEnd > 5 && w.l > 5) { // gable end
        const ww = Math.min(2.6, w.l * 0.22), hh = Math.min(9, (hMid - 2.5) * 0.55);
        const [x, z] = onWall(w, 0, 0.1); put('atlas', plane(ww, hh), x, 2.4 + hh / 2, z, ry, 'lancet');
        const rs = Math.min(3.2, w.l * 0.25), ry0 = 2.4 + hh + 0.6 + rs / 2;
        if (ry0 + rs / 2 < hMid - 1) put('atlas', plane(rs, rs), x, ry0, z, ry, 'rose');
        continue;
      }
      if (hEnd < 3.3 || w.l < 6) continue;
      const nWin = Math.floor((w.l - 1.5) / 3.6), hh = Math.min(hEnd - minBottom - 0.45, 7), y = minBottom + hh / 2;
      for (let i = 0; i < nWin; i++) { const s = (i - (nWin - 1) / 2) * 3.6, [x, z] = onWall(w, s, 0.1); put('atlas', plane(Math.min(1.4, hh / 2.2), hh), x, y, z, ry, 'lancet'); }
    }
  }
  const tower = (cx, cz, ry, size, h0, h1, belfry, spireH, fw) => { // brick tower from h0, belfry stage, octagonal spire, cross
    const half = size / 2, sx = Math.sin(ry), cz2 = Math.cos(ry), rx = cz2, rz = -sx;
    put('brick', mbox(size, h1 - h0, size, 2), cx, (h0 + h1) / 2, cz, ry);
    put('atlas', mbox(size + 0.4, 0.4, size + 0.4), cx, h1, cz, ry, 'stone');
    const bs = size * 0.88, b1 = h1 + belfry;
    put('brick', mbox(bs, belfry, bs, 2), cx, h1 + belfry / 2, cz, ry);
    put('atlas', mbox(bs + 0.5, 0.45, bs + 0.5), cx, b1, cz, ry, 'stone');
    for (let f = 0; f < 4; f++) { // louvred openings on all four belfry faces
      const a = ry + f * Math.PI / 2, fx = Math.sin(a), fz = Math.cos(a), lx = Math.cos(a), lz = -Math.sin(a);
      for (const s of bs > 4 ? [-0.9, 0.9] : [0]) put('atlas', plane(bs > 4 ? 1.2 : 0.9, belfry * 0.6), cx + fx * (bs / 2 + 0.02) + lx * s, h1 + belfry * 0.48, cz + fz * (bs / 2 + 0.02) + lz * s, a, 'louvre');
      if (fw) put('atlas', plane(size * 0.4, size * 0.4), cx + fx * (half + 0.02), h1 - size * 0.4, cz + fz * (half + 0.02), a, 'clock');
    }
    if (size > 4) for (const [a, b2] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { // corner pinnacles
      const px = cx + (rx * a + sx * b2) * (bs / 2 - 0.2), pz = cz + (rz * a + cz2 * b2) * (bs / 2 - 0.2);
      put('slate', new THREE.ConeGeometry(0.42, 2.6, 4), px, b1 + 1.5, pz, ry + Math.PI / 4);
    }
    const sr = bs / 2 / Math.cos(Math.PI / 8) * 0.92;
    put('slate', new THREE.ConeGeometry(sr, spireH, 8, 1, true), cx, b1 + 0.2 + spireH / 2, cz, ry + Math.PI / 8);
    put('gold', new THREE.SphereGeometry(0.3 * size / 6.6 + 0.12, 10, 8), cx, b1 + spireH + 0.25, cz);
    cross(cx, b1 + spireH + 0.4, cz, ry, size > 4 ? 1.1 : 0.7);
    return { front: [cx + sx * half, cz + cz2 * half] };
  };

  // ---------------- Kościół pw. Najświętszego Serca Pana Jezusa ----------------
  try {
    const b = B.church, rm = skin(b, 'brick'), w = walls(b).find(x => Math.abs(x.mx - (b.wall[0] + b.wall[2]) / 2) < 0.1 && Math.abs(x.mz - (b.wall[1] + b.wall[3]) / 2) < 0.1);
    const TF = 0.65; // tower face in front of the wall, clear of the world roof's 0.5 m overhang
    const ry = wallRot(w), size = 6.6, [tx, tz] = onWall(w, 0, -size / 2 + TF);
    const h1 = Math.max(24, rm.hr + 4);
    tower(tx, tz, ry, size, 0, h1, 7, 17, true);
    // portal + steps on the tower front
    const [px, pz] = onWall(w, 0, TF + 0.08); put('atlas', plane(2.9, 4.6), px, 2.3 + 0.45, pz, ry, 'portal');
    put('atlas', plane(1.4, 4.4), px, 9.6, pz, ry, 'lancet'); put('atlas', plane(2.2, 2.2), px, 14.6, pz, ry, 'rose'); // tower front above the portal
    for (let i = 0; i < 3; i++) { const [sx, sz] = onWall(w, 0, TF + 0.45 + (2 - i) * 0.35); put('atlas', mbox(4 - i * 0.4, 0.15 * (i + 1), 0.7 + (2 - i) * 0.7), sx, 0.075 * (i + 1), sz, ry, 'stone'); }
    { const [ax, az] = onWall(w, -2.4, TF + 1.45), [bx, bz] = onWall(w, 2.4, TF + 1.45); world.addSeg(ax, az, bx, bz); }
    churchWindows(b, rm, [tx, tz, 5.5]);
    markers(b.c[0], b.c[1], 'Kościół');
  } catch (e) { console.warn('[landmarks] church', e); }
  // second brick church (Pomorska 14, 1931): brick, lancets, portal, roof turret with a cross
  try {
    const b = B.church2, rm = skin(b, 'brick'), w = facing(b, b.road[0], b.road[1], 6), ry = wallRot(w);
    churchWindows(b, rm, [w.mx, w.mz, 0.5], 2.2); // the portal wall stays plain
    const [px, pz] = onWall(w, 0, 0.1); put('atlas', plane(2.6, 4.2), px, 2.1, pz, ry, 'portal');
    const top = Math.min(rm.H(w.x1, w.z1), rm.H(w.x2, w.z2)); // facade: rose window above the portal, lancets beside it
    if (top > 9) put('atlas', plane(3, 3), px, Math.min(top - 2.4, 8.2), pz, ry, 'rose');
    { const [cx, cz] = onWall(w, 0, 0.12); put('atlas', mbox(w.l + 0.3, 0.4, 0.36), cx, top - 0.15, cz, ry, 'stone'); } // cornice
    if (w.l > 8) for (const s of [-2.7, 2.7]) { const [lx, lz] = onWall(w, s, 0.1); put('atlas', plane(1.1, 4.6), lx, 4.2, lz, ry, 'lancet'); }
    const [tx, tz] = onWall(w, 0, -2.2);
    tower(tx, tz, ry, 2.6, rm.hr - 0.3, rm.hr + 1.2, 2.8, 5, false);
    markers(b.c[0], b.c[1], 'Kościół (Pomorska 14)');
  } catch (e) { console.warn('[landmarks] church2', e); }
  // parish chapel: cross on the ridge
  try { const rm = roofModel(B.chapel); cross(rm.top[0], rm.hr - 0.1, rm.top[1], 0, 0.7); } catch (e) { console.warn('[landmarks] chapel', e); }

  // ---------------- Dworzec PKP + platforms ----------------
  try {
    const b = B.station;
    for (const [px, pz] of [[b.road[0], b.road[1]], D.stationNode]) {
      const w = walls(b).filter(w => w.l >= 8 && w.nx * (px - w.mx) + w.nz * (pz - w.mz) > 0).sort((a, c) => c.l - a.l)[0]; if (!w) continue; // longest facade on that side
      const [x, z] = onWall(w, 0, 0.12);
      board(x, FLOOR_GAP, z, wallRot(w), Math.min(9, w.l * 0.6), 0.95, 'station');
    }
    markers(b.c[0], b.c[1], 'Dworzec PKP');
  } catch (e) { console.warn('[landmarks] station', e); }
  for (const pl of D.platforms) try { platform(pl); } catch (e) { console.warn('[landmarks] platform', e); }
  function platform(pl) {
    const p = pl.p, n = p.length / 2, H = 0.76, sgn = area(p) > 0 ? 1 : -1;
    // main axis = direction between the two farthest-apart vertices
    let bd = 0, ax = 1, az = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const d = Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]); if (d > bd) { bd = d; ax = (p[j * 2] - p[i * 2]) / bd; az = (p[j * 2 + 1] - p[i * 2 + 1]) / bd; } }
    // top (paving, world-metre UVs) + concrete sides + collision
    const pts = []; for (let i = 0; i < n; i++) pts.push(new THREE.Vector2(p[i * 2], p[i * 2 + 1]));
    for (const [a, b2, c] of THREE.ShapeUtils.triangulateShape(pts, [])) {
      const P = i => [p[i * 2], H, p[i * 2 + 1]], U = i => [p[i * 2], p[i * 2 + 1]];
      tri('pave', P(a), P(b2), P(c), U(a), U(b2), U(c), [0, 1, 0]);
    }
    const cr = R.concrete, cc = [(cr[0] + cr[2]) / 2, (cr[1] + cr[3]) / 2];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[j * 2], z2 = p[j * 2 + 1], l = Math.hypot(x2 - x1, z2 - z1); if (l < 0.01) continue;
      const nx = sgn * (z2 - z1) / l, nz = -sgn * (x2 - x1) / l;
      quad('atlas', [x1, 0, z1], [x2, 0, z2], [x2, H, z2], [x1, H, z1], cc, cc, cc, cc, [nx, 0, nz]);
      world.addSeg(x1, z1, x2, z2);
      // edge markings on the track sides (edges parallel to the axis): white line at the edge, yellow tactile strip inside
      if (l > 1.5 && Math.abs((x2 - x1) / l * ax + (z2 - z1) / l * az) > 0.94) {
        const dx = (x2 - x1) / l, dz = (z2 - z1) / l;
        for (const [k, a0, a1] of [['white', 0.04, 0.16], ['yellow', 0.55, 0.95]]) {
          const r = R[k], c = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2], sh = Math.min(a1, l / 2 - 0.01);
          const A = (s, o) => [x1 + dx * s - nx * o, H + 0.012, z1 + dz * s - nz * o];
          quad('atlas', A(sh, a0), A(l - sh, a0), A(l - sh, a1), A(sh, a1), c, c, c, c, [0, 1, 0]);
        }
      }
    }
    // centre line: for station s along the axis, the across-extent of the polygon
    let s0 = 1e9, s1 = -1e9; for (let i = 0; i < n; i++) { const s = p[i * 2] * ax + p[i * 2 + 1] * az; s0 = Math.min(s0, s); s1 = Math.max(s1, s); }
    const bx = -az, bz = ax;
    const across = s => { let lo = 1e9, hi = -1e9; for (let i = 0; i < n; i++) { const j = (i + 1) % n, sa = p[i * 2] * ax + p[i * 2 + 1] * az, sb = p[j * 2] * ax + p[j * 2 + 1] * az; if ((sa - s) * (sb - s) > 0 || sa === sb) continue; const t = (s - sa) / (sb - sa), c = (p[i * 2] + (p[j * 2] - p[i * 2]) * t) * bx + (p[i * 2 + 1] + (p[j * 2 + 1] - p[i * 2 + 1]) * t) * bz; lo = Math.min(lo, c); hi = Math.max(hi, c); } return [lo, hi]; };
    const at = (s, o = 0) => { const [lo, hi] = across(s), c = (lo + hi) / 2 + o; return [ax * s + bx * c, az * s + bz * c, hi - lo]; };
    // OSM puts real buildings (waiting rooms) on the platforms: keep furniture out of them
    const blocked = (x, z, r) => { for (let k = 0; k < 9; k++) { const a = k * Math.PI / 4, q = k < 8 ? r : 0; if (world.inBuilding(x + Math.cos(a) * q, z + Math.sin(a) * q)) return true; } return false; };
    const len = s1 - s0, ry = Math.atan2(ax, az), rAcross = Math.atan2(bx, bz), name = pl.town === 'Skowarcz' ? 'pkpS' : 'pkp';
    for (let s = s0 + 8; s < s1 - 4; s += 18) { // lamps
      const [x, z, w] = at(s, 0); if (w < 2 || blocked(x, z, 0.6)) continue;
      put('metal', cyl(0.06, 0.09, 5), x, H + 2.5, z); put('metal', mbox(0.08, 0.08, 1.0), x, H + 5, z, ry);
      for (const o of [-0.45, 0.45]) put('lamp', mbox(0.22, 0.12, 0.5), x + ax * o, H + 4.92, z + az * o, ry);
    }
    for (let s = s0 + 25; s < s1 - 10; s += 55) { // blue name boards, readable from both tracks
      const [x, z, w] = at(s, 0); if (w < 2 || blocked(x, z, 1.6)) continue;
      for (const o of [-1.25, 1.25]) put('metal', cyl(0.05, 0.05, 2.8), x + ax * o, H + 1.4, z + az * o);
      board(x, H + 2.6, z, rAcross, 2.7, 0.55, name, name, 0.13);
    }
    const nm = pl.name.endsWith('1') ? 'peron1' : 'peron2';
    for (const s of [s0 + 4, s1 - 4]) { const [x, z, w] = at(s, 0); if (w < 1.5 || blocked(x, z, 0.6)) continue; put('metal', cyl(0.05, 0.05, 2.6), x, H + 1.3, z); board(x, H + 2.45, z, ry, 0.9, 0.47, nm, nm, 0.13); }
    // shelters (wiaty) with benches; extra benches along the platform
    const bench = (x, z, r) => {
      put('atlas', mbox(1.8, 0.06, 0.42), x, H + 0.45, z, r, 'wood');
      const [qx, qz] = [x - Math.sin(r) * 0.2, z - Math.cos(r) * 0.2]; put('atlas', mbox(1.8, 0.4, 0.05), qx, H + 0.75, qz, r, 'wood');
      for (const o of [-0.75, 0.75]) put('metal', mbox(0.06, 0.45, 0.4), x + Math.cos(r) * o, H + 0.22, z - Math.sin(r) * o, r);
    };
    const shelters = len > 120 ? [s0 + len * 0.4, s0 + len * 0.62] : [s0 + len * 0.5];
    for (const s0_ of shelters) {
      const s = [0, 12, -12, 24, -24].map(d => s0_ + d).find(t => { const [x, z, w] = at(t, 0); return w >= 3 && !blocked(x, z, 3.5); });
      if (s === undefined) continue;
      const [x, z] = at(s, 0);
      for (const a of [-2.9, 2.9]) for (const o of [-0.9, 0.9]) put('metal', mbox(0.09, 2.6, 0.09), x + ax * a + bx * o, H + 1.3, z + az * a + bz * o, ry);
      put('atlas', mbox(2.4, 0.12, 6.6), x, H + 2.66, z, ry, 'dark');
      put('glass', plane(5.8, 2.1), x, H + 1.25, z, ry + Math.PI / 2); // back wall along the axis
      for (const e of [-2.9, 2.9]) put('glass', plane(1.8, 2.1), x + ax * e, H + 1.25, z + az * e, ry);
      bench(x + bx * 0.35, z + bz * 0.35, rAcross); bench(x - bx * 0.35, z - bz * 0.35, rAcross + Math.PI);
    }
    for (let s = s0 + 15; s < s1 - 10; s += 40) { const [x, z, w] = at(s + 9, 0); if (w > 3 && !blocked(x, z, 1.2)) bench(x, z, ry + Math.PI / 2); }
  }
  // B&R bike shelter: sign + a row of bicycle hoops in front
  try {
    const b = B.bikes, w = facing(b, b.road[0], b.road[1], 2.5) || facing(b, b.road[0], b.road[1], 1), ry = wallRot(w), rm = roofModel(b);
    const [x, z] = onWall(w, 0, 0.1); board(x, Math.max(1.6, rm.hr - 0.6), z, ry, 0.85, 1.0, 'br');
    const long = walls(b).sort((a, c) => c.l - a.l)[0], [lx, lz] = [long.dx, long.dz];
    const [cx, cz] = [b.c[0] + long.nx * 2.6, b.c[1] + long.nz * 2.6];
    if (world.roadAt(cx, cz)?.d > 0.5) for (let i = -2; i <= 2; i++) {
      const hx = cx + lx * i * 1.1, hz = cz + lz * i * 1.1;
      put('metal', new THREE.TorusGeometry(0.38, 0.025, 6, 12, Math.PI), hx, 0.42, hz, Math.atan2(lx, lz) + Math.PI / 2);
      for (const o of [-0.38, 0.38]) put('metal', cyl(0.025, 0.025, 0.42, 6), hx + long.nx * 0 + Math.cos(Math.atan2(lx, lz) + Math.PI / 2) * o, 0.21, hz - Math.sin(Math.atan2(lx, lz) + Math.PI / 2) * o);
    }
  } catch (e) { console.warn('[landmarks] bikes', e); }

  // ---------------- flags (Urząd Gminy, school) ----------------
  function flagPole(x, z, key, wind = 0.6) {
    put('metal', cyl(0.05, 0.08, 8.5, 8), x, 4.25, z); put('gold', new THREE.SphereGeometry(0.1, 8, 6), x, 8.55, z);
    const g = put('flag', new THREE.PlaneGeometry(1.6, 1.0, 12, 6).translate(0.8, 0, 0), x, 7.85, z, wind, key);
    const o = acc.flag, cnt = g.attributes.position.count, fx = Math.cos(wind), fz = -Math.sin(wind);
    for (let i = 0; i < cnt; i++) { const px = g.attributes.position.getX(i) - x, pz = g.attributes.position.getZ(i) - z; o.fl.push(Math.min(1, Math.max(0, (px * fx + pz * fz) / 1.6))); o.ft.push(fx, 0, fz); }
  }
  try {
    const b = B.townhall, w = facing(b, b.road[0], b.road[1], 6), ry = wallRot(w), rm = roofModel(b);
    const top = Math.min(rm.H(w.x1, w.z1), rm.H(w.x2, w.z2));
    { const [x, z] = onWall(w, 0, 0.1); board(x, Math.min(top - 0.7, FLOOR_GAP), z, ry, Math.min(5.6, w.l * 0.75), 0.82, 'townhall'); }
    { const [x, z] = onWall(w, gapS(w, 2.6), 0.08); board(x, 1.9, z, ry, 1.15, 0.41, 'plateTH', null, 0.04); }
    for (const [s, k] of [[-2.2, 'flagPL'], [2.2, 'flagEU']]) { let [x, z] = onWall(w, s, 3.2); if (world.roadAt(x, z)?.d < 0.6) [x, z] = onWall(w, s, 1.6); flagPole(x, z, k); world.addCircle(x, z, 0.12); }
    markers(b.c[0], b.c[1], 'Urząd Gminy');
  } catch (e) { console.warn('[landmarks] townhall', e); }

  // ---------------- OSP Pszczółki: red doors, lettering, red trim, hose tower ----------------
  try {
    const b = B.osp, w = facing(b, b.road[0], b.road[1], 6), ry = wallRot(w), rm = skin(b, 'atlas', 'red', 0.07, [0.75, 0.1]);
    const top = Math.min(rm.H(w.x1, w.z1), rm.H(w.x2, w.z2)), dh = Math.min(3.6, top - 1.0), dw = Math.min(3.3, w.l / 2 - 0.6);
    for (const s of [-w.l / 4, w.l / 4]) { const [x, z] = onWall(w, s, 0.11); put('atlas', plane(dw, dh), x, dh / 2, z, ry, 'garage'); }
    { const [x, z] = onWall(w, 0, 0.13); board(x, top - 0.42, z, ry, Math.min(6.5, w.l * 0.8), 0.6, 'osp', null, 0.05); }
    // hose tower behind the garages
    let [hx, hz] = [b.c[0] - w.nx * 2.5, b.c[1] - w.nz * 2.5];
    put('atlas', mbox(3.2, 13, 3.2), hx, 6.5, hz, ry, 'plaster');
    put('atlas', mbox(3.4, 0.7, 3.4), hx, 12.4, hz, ry, 'red');
    for (let f = 0; f < 4; f++) { const a = ry + f * Math.PI / 2; put('atlas', plane(0.5, 1.1), hx + Math.sin(a) * 1.62, 9.5, hz + Math.cos(a) * 1.62, a, 'dark'); }
    put('atlas', new THREE.ConeGeometry(2.5, 1.6, 4), hx, 13.6, hz, ry + Math.PI / 4, 'dark');
    put('metal', cyl(0.18, 0.18, 0.5, 10), hx, 14.6, hz); put('metal', cyl(0.03, 0.03, 0.8, 6), hx, 14.1, hz); // siren
    markers(b.c[0], b.c[1], 'OSP Pszczółki', '#ff5a4a');
  } catch (e) { console.warn('[landmarks] osp', e); }

  // ---------------- wall-mounted name boards ----------------
  const wallSign = (b, key, w0, h0, s = 0, plateKey = null, front = false) => {
    const w = front ? frontWall(b, Math.min(4, w0)) : facing(b, b.road[0], b.road[1], Math.min(4, w0)), ry = wallRot(w), rm = roofModel(b);
    const top = Math.min(rm.H(w.x1, w.z1), rm.H(w.x2, w.z2)), ww = Math.min(w0, w.l * 0.85), hh = h0 * ww / w0;
    const [x, z] = onWall(w, s, 0.1); board(x, Math.min(top - hh / 2 - 0.3, FLOOR_GAP), z, ry, ww, hh, key, null, 0.05);
    if (plateKey) { const [px, pz] = onWall(w, gapS(w, (ww / 2 + 0.2) * (s > 0 ? -1 : 1)), 0.08); board(px, 1.8, pz, ry, 1.15, 0.45, plateKey, null, 0.04); }
    return w;
  };
  try { wallSign(B.police, 'police', 2.6, 0.56, 0, 'platePol'); markers(B.police.c[0], B.police.c[1], 'Policja', '#4f8dff'); } catch (e) { console.warn('[landmarks] police', e); }
  try {
    const w = wallSign(B.school, 'school', 6.5, 0.95, 0, 'plateSch');
    let [x, z] = onWall(w, -w.l / 2 + 1, 4); if (world.roadAt(x, z)?.d > 0.6) { flagPole(x, z, 'flagPL', 0.9); world.addCircle(x, z, 0.12); }
    markers(B.school.c[0], B.school.c[1], 'Szkoła Podstawowa');
  } catch (e) { console.warn('[landmarks] school', e); }
  try { wallSign(B.kinder, 'kinder', 3.2, 1.14); markers(B.kinder.c[0], B.kinder.c[1], 'Przedszkole „Pszczółka Maja”'); } catch (e) { console.warn('[landmarks] kinder', e); }
  try {
    const w = wallSign(B.post, 'post', 3.4, 0.68, 0, null, true);
    let [x, z] = onWall(w, Math.min(1.6, w.l / 2), 0.6); // red post box on a post
    put('metal', cyl(0.04, 0.04, 1.0), x, 0.5, z); put('atlas', mbox(0.42, 0.55, 0.3), x, 1.25, z, wallRot(w), 'red');
    put('atlas', plane(0.42, 0.55), x + w.nx * 0.152, 1.25, z + w.nz * 0.152, wallRot(w), 'postbox');
    markers(B.post.c[0], B.post.c[1], 'Poczta Polska', '#ffd200');
  } catch (e) { console.warn('[landmarks] post', e); }

  // ---------------- free-standing hotel signs by the road ----------------
  const roadTangent = (x, z) => { let best = null, bd = 1e9; for (const r of ctx.map.roads) { const q = r.p; for (let i = 0; i + 3 < q.length; i += 2) { const dx = q[i + 2] - q[i], dz = q[i + 3] - q[i + 1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - q[i]) * dx + (z - q[i + 1]) * dz) / l2)), d = Math.hypot(x - q[i] - dx * t, z - q[i + 1] - dz * t); if (d < bd) { bd = d; const l = Math.sqrt(l2); best = [dx / l, dz / l]; } } } return best; };
  for (const [k, key, label] of [['bartnik', 'bartnik', 'Hotel Bartnik'], ['lawenda', 'lawenda', 'Lawendowy Dwór']]) try {
    const b = B[k], [rx, rz, rw] = b.road, wmx = (b.wall[0] + b.wall[2]) / 2, wmz = (b.wall[1] + b.wall[3]) / 2;
    const d = Math.hypot(wmx - rx, wmz - rz), ux = (wmx - rx) / d, uz = (wmz - rz) / d, off = Math.min(rw / 2 + 2.0, d - 1);
    const x = rx + ux * off, z = rz + uz * off, [tx, tz] = roadTangent(rx, rz), ry = Math.atan2(tx, tz);
    for (const o of [-1.2, 1.2]) { put('atlas', mbox(0.14, 3.2, 0.14), x + Math.cos(ry) * o, 1.6, z - Math.sin(ry) * o, ry, 'dark'); world.addCircle(x + Math.cos(ry) * o, z - Math.sin(ry) * o, 0.12); }
    board(x, 2.3, z, ry, 2.3, 1.03, key, key, 0.1);
    markers(b.c[0], b.c[1], label, '#c58cff');
  } catch (e) { console.warn('[landmarks] hotel', k, e); }

  // ---------------- town entry / exit signs ----------------
  for (const s of D.signs) try {
    // entry face to the right of incoming traffic (heading tx,tz into the village), exit face on its back
    const place = (dirx, dirz, inKey, outKey) => {
      const rx = -dirz, rz = dirx, off = s.w / 2 + 1.3, x = s.x + rx * off, z = s.z + rz * off, ry = Math.atan2(-dirx, -dirz);
      put('metal', cyl(0.045, 0.045, 2.6, 8), x, 1.3, z); world.addCircle(x, z, 0.1); // post ends inside the board
      board(x, 2.45, z, ry, 1.45, 0.64, inKey, outKey, 0.12);
    };
    place(s.tx, s.tz, 'inP', 'outP');
    if (s.next === 'Skowarcz') place(-s.tx, -s.tz, 'inS', 'outS');
  } catch (e) { console.warn('[landmarks] sign', e); }

  // ---------------- build the merged meshes ----------------
  const group = new THREE.Group(); group.name = 'landmarks';
  let tris = 0;
  for (const k in acc) {
    const o = acc[k]; if (!o.p.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2));
    if (k === 'flag') { g.setAttribute('fl', new THREE.Float32BufferAttribute(o.fl, 1)); g.setAttribute('ft', new THREE.Float32BufferAttribute(o.ft, 3)); }
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, M[k]); m.name = 'landmarks_' + k;
    m.castShadow = k !== 'glass' && k !== 'flag'; m.receiveShadow = k !== 'glass';
    if (k === 'flag') m.castShadow = true;
    group.add(m); tris += o.p.length / 9;
  }
  scene.add(group);
  ctx.landmarks = { group, tris };

  return {
    update(dt) { uT.value += dt; },
  };
}
