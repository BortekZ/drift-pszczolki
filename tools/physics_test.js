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
    // run until cond() or limit seconds; returns elapsed time
    const until = (cond, o, limit = 15) => { let t = 0; while (!cond() && t < limit) { c.step(DT, I(typeof o === 'function' ? o(t) : o), null); t += DT; } return t; };
    let maxSlide = 0; const track = () => { maxSlide = Math.max(maxSlide, Math.abs(c.driftAngle * 57.3)); };
    const kmh = () => (c.speed * 3.6).toFixed(0), deg = () => Math.round(c.driftAngle * 57.3);
    const r = [__g.CARS[i].id];
    c.reset(0, 0, 0); let t = until(() => c.speed >= 27.78, { throttle: 1 }, 30); r.push('0-100 ' + t.toFixed(1) + 's');
    c.reset(0, 0, 0); step(3, { throttle: 1, steer: 1 }); r.push('W+A from rest 3s ' + kmh() + 'kmh');
    launch(90, 4); maxSlide = 0; step(2, { throttle: 1, steer: 1 }, track); r.push('W+A@90 slide ' + maxSlide.toFixed(0));
    launch(60, 2); maxSlide = 0; step(3, t => ({ throttle: 1, steer: t < 1.5 ? 1 : -1 }), track); r.push('flick slide ' + maxSlide.toFixed(0));
    // handbrake drift held on throttle with a simple angle-keeping steer
    const keep = (o = {}) => { const d = deg(); return { throttle: 1, steer: d < -45 ? -0.6 : d > -20 ? 0.6 : 0, ...o }; };
    launch(60, 2); step(0.35, { steer: 1, handbrake: true });
    const a = []; for (let k = 0; k < 12; k++) { step(0.25, keep); a.push(deg()); }
    r.push('handbrake drift ' + a.join(',') + ' end ' + kmh() + 'kmh');
    launch(70, 3); maxSlide = 0; step(3, { throttle: 1, steer: 1 }, track); r.push('power-over W+A@70 3s slide ' + maxSlide.toFixed(0) + ' end ' + kmh() + 'kmh');

    // --- brakes ---
    launch(100, 4); let x0 = c.z; t = until(() => c.fwd < 0.3, { brake: 1 }); r.push('brake 100-0 ' + t.toFixed(2) + 's ' + (c.z - x0).toFixed(1) + 'm');
    // drift at ~70 km/h, then S held, W released, steering still keeps the angle
    launch(80, 3); step(0.35, { steer: 1, handbrake: true }); step(0.8, keep);
    const v0 = c.speed, ang0 = deg(); let angMid = null;
    t = until(() => c.speed < 20 / 3.6, tt => { if (angMid === null && tt >= 0.5) angMid = deg(); return keep({ throttle: 0, brake: 1 }); }, 8);
    r.push('drift-brake ' + (v0 * 3.6).toFixed(0) + '->20kmh ' + t.toFixed(2) + 's (' + ((v0 - 20 / 3.6) / t).toFixed(1) + 'm/s2) angle ' + ang0 + '->' + angMid + ' rev=' + c.reverse);
    launch(80, 3); t = until(() => c.speed < 20 / 3.6, { throttle: 1, brake: 1 }, 8); r.push('W+S@80 ->20kmh ' + t.toFixed(2) + 's');
    // drift mode must end once the car is straight again
    launch(60, 2); step(0.35, { steer: 1, handbrake: true }); step(1, keep);
    const tStraight = until(() => Math.abs(c.driftAngle) < 0.1, { throttle: 0.3 }, 5), tEnd = until(() => !(c.driftT > 0), { throttle: 0.3 }, 5);
    r.push('drift ends: straight after ' + tStraight.toFixed(2) + 's, driftT<=0 ' + (c.driftT > 0 ? 'NEVER' : 'after +' + tEnd.toFixed(2) + 's'));
    // reverse: not while sliding sideways, yes when stopped
    c.reset(0, 0, 0); c.vx = 15; c.r = 0; let revEarly = false;
    until(() => c.speed < 1.5, () => { if (c.reverse) revEarly = true; return { brake: 1 }; }, 8);
    c.reset(0, 0, 0); step(2, { brake: 1 });
    r.push('reverse during sideways slide: ' + (revEarly ? 'YES (bad)' : 'no') + ', S from rest 2s fwd ' + (c.fwd * 3.6).toFixed(0) + 'kmh');
    // standstill: no creep
    c.reset(0, 0, 0); step(2, {}); r.push('idle creep ' + c.speed.toFixed(3) + 'm/s');
    if (c.tune) {
      c.tune.power = 1.3; c.reset(0, 0, 0); t = until(() => c.speed >= 27.78, { throttle: 1 }, 30); c.tune.power = 1;
      r.push('0-100 tune.power 1.3 ' + t.toFixed(1) + 's');
      c.tune.brake = 1.3; launch(100, 4); x0 = c.z; t = until(() => c.fwd < 0.3, { brake: 1 }); c.tune.brake = 1;
      r.push('brake 100-0 tune.brake 1.3 ' + t.toFixed(2) + 's ' + (c.z - x0).toFixed(1) + 'm');
      c.env.grip = 0.7; launch(100, 4); x0 = c.z; t = until(() => c.fwd < 0.3, { brake: 1 }); c.env.grip = 1;
      r.push('brake 100-0 env.grip 0.7 ' + t.toFixed(2) + 's ' + (c.z - x0).toFixed(1) + 'm');
    } else r.push('no car.tune');
    out.push(r.join(' | '));
  }
  return out.join('\n');
}
