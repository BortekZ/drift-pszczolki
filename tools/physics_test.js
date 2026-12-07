// Dev check for the driving model. In the game page console:
//   await import('/tools/physics_test.js?' + Date.now()).then(m => m.run([0, 6]))
const DT = 1 / 240;
const I = o => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, ...o });

export async function run(ids) {
  const out = [];
  for (const i of ids) {
    await __g.pick(i);
    const c = __g.car, step = (sec, o, f) => { for (let t = 0; t < sec; t += DT) { c.step(DT, I(typeof o === 'function' ? o(t) : o), null); f && f(); } };
    const launch = (kmh, gear) => { c.reset(0, 0, 0); c.vz = kmh / 3.6; c.wR = c.vz / c.R; c.wF = [c.wR, c.wR]; c.gear = gear; };
    let maxSlide = 0; const track = () => { maxSlide = Math.max(maxSlide, Math.abs(c.driftAngle * 57.3)); };
    const r = [__g.CARS[i].id];
    c.reset(0, 0, 0); let t = 0; while (c.speed < 27.78 && t < 30) { c.step(DT, I({ throttle: 1 }), null); t += DT; } r.push('0-100 ' + t.toFixed(1) + 's');
    c.reset(0, 0, 0); step(3, { throttle: 1, steer: 1 }); r.push('W+A from rest 3s ' + (c.speed * 3.6).toFixed(0) + 'kmh');
    launch(90, 4); maxSlide = 0; step(2, { throttle: 1, steer: 1 }, track); r.push('W+A@90 slide ' + maxSlide.toFixed(0));
    launch(60, 2); maxSlide = 0; step(3, t => ({ throttle: 1, steer: t < 1.5 ? 1 : -1 }), track); r.push('flick slide ' + maxSlide.toFixed(0));
    launch(60, 2); step(0.35, { steer: 1, handbrake: true });
    const a = []; for (let k = 0; k < 12; k++) { const d = c.driftAngle * 57.3; step(0.25, { throttle: 1, steer: d < -45 ? -0.6 : d > -20 ? 0.6 : 0 }); a.push(Math.round(c.driftAngle * 57.3)); }
    r.push('handbrake drift ' + a.join(',') + ' end ' + (c.speed * 3.6).toFixed(0) + 'kmh');
    launch(70, 3); maxSlide = 0; step(3, { throttle: 1, steer: 1 }, track); r.push('power-over W+A@70 3s slide ' + maxSlide.toFixed(0) + ' end ' + (c.speed * 3.6).toFixed(0) + 'kmh');
    out.push(r.join(' | '));
  }
  return out.join('\n');
}
