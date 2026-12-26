/* node desktop/test/engine.test.js — every number the app shows is checked here against a room whose answer is known. */
const E = require('../engine.js'), S = require('../sim.js'); let bad = 0, n = 0;
const near = (name, got, want, tol) => { n++; const ok = Math.abs(got - want) <= tol; if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(58) + (+got).toFixed(3) + '  want ' + want + ' ±' + tol); };
const is = (name, v) => { n++; if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + name); };
for (const sr of [44100, 48000, 96000]) {
  const plan = E.makePlan(sr, { dur: 5, f1: 100, f2: 16000, level: -30 }), shelf = f => -6 / (1 + Math.pow(3000 / f, 4));
  const L = S.room(sr, { dist: 3, gain: 0 }), R = S.room(sr, { dist: 3 + E.C * .002, gain: -6, eq: shelf });
  const r = E.analyzeTake(S.record(plan, L, R, { noise: -70 }), plan);
  near(sr + ' level L-R, 500-2k', E.bandAvg(r.ch.L.mag, 500, 1000) - E.bandAvg(r.ch.R.mag, 500, 1000), 6, .15);
  near(sr + ' R treble shelf 8k vs 500', E.bandAvg(r.ch.R.mag, 7000, 9000) - E.bandAvg(r.ch.R.mag, 400, 600), -6, .35);
  near(sr + ' L flat 200-12k (spread)', Math.max(...E.GRID.map((f, i) => f > 200 && f < 12000 ? Math.abs(r.ch.L.mag[i] - E.bandAvg(r.ch.L.mag, 500, 2000)) : 0)), 0, .3);
  near(sr + ' delay L-R ms', r.delayMs, -2, .05); is(sr + ' same polarity', r.pol > .5); is(sr + ' take valid', r.valid);
  near(sr + ' absolute level of L (dB)', E.bandAvg(r.ch.L.mag, 500, 4000), 0, .15);
}
const sr = 48000, plan = E.makePlan(sr, { dur: 5, f1: 100, f2: 16000, level: -30 }), D = S.room(sr, { dist: 3, gain: 0 });
const go = (L, R, o, p) => E.analyzeTake(S.record(p || plan, L, R, o || {}), p || plan);
let r = go(D, S.room(sr, { dist: 3, gain: 0, inv: true })); is('inverted speaker found', r.pol < -.5);
r = go(D, S.room(sr, { dist: 3 + E.C * .001 }), { ppm: 80 }); near('delay with 80 ppm clock drift', r.delayMs, -1, .1); near('drift measured over 22.5 s, ms', r.driftMs, -80e-6 * 22500, .15); is('still valid', r.valid);
for (const rt of [.3, .6, 1.2]) { const q = S.room(sr, { dist: 3, rt, revDb: 0, seed: 5 }); r = go(q, q); const b = r.ch.L.bands.filter(x => x.fc >= 500 && x.fc <= 4000); near('RT ' + rt + ' s (500-4k mean)', E.mean(b.map(x => x.rt)), rt, rt * .1); }
{ const rt = .8, q = S.room(sr, { dist: 3, rt, revDb: 0, seed: 9 }), k = 13.816 / rt, late = Math.exp(-k * .046), want = 10 * Math.log10((1 + 1 - late) / late); r = go(q, q); near('C50 (1k-2k)', E.mean(r.ch.L.bands.filter(x => x.fc === 1000 || x.fc === 2000).map(x => x.c50)), want, 1.2); }
{ const q = S.room(sr, { dist: 3, refl: [[4, -6], [9, -12]] }); r = go(q, D); near('reflection time ms', r.ch.L.refl.list[0].ms, 4, .1); near('reflection level dB', r.ch.L.refl.list[0].db, -6, 1); near('second reflection ms', r.ch.L.refl.list[1].ms, 9, .15); near('notch predicted for 4 ms', E.notchFromDelay(4)[0], 125, .1);
  const c = S.room(sr, { dist: 3, refl: [[1.25, -2]] }), t = go(c, D), z = E.notches(t.ch.L.mag, 200, 2500), f = z.find(q => q.f < 600), g = z.find(q => q.f > 1000 && q.f < 1500); near('cancellation found at 400 Hz (1.25 ms path)', f ? f.f : 0, 400, 15); near('and its next one at 1200 Hz', g ? g.f : 0, 1200, 30); }
r = go(D, D, { thd: .02 }); near('THD 2 % at 1 kHz', r.ch.L.thd[E.GRID.findIndex(f => f > 990)], 2, .3); r = go(D, D, { thd: 0 }); is('no invented THD on a clean system', E.GRID.every((f, i) => !(r.ch.L.thd[i] > .3)));
r = go(D, D, { mic: 60 }); is('clipping rejected', !r.valid && r.issues.some(i => i.k === 'clip')); r = go(D, D, { noise: 44, mic: .01 }); is('noise rejected', !r.valid); r = go(D, D, { mic: 0 }); is('silence rejected', !r.valid);
{ const y = S.record(plan, D, D, {}); for (let i = plan.pre + plan.seg * 3; i < y.length; i++) y[i] *= .7; is('gain changed mid-take rejected', !E.analyzeTake(y, plan).valid); const z = S.record(plan, D, D, {}), cut = plan.pre + plan.seg + 90000; z.copyWithin(cut, cut + 900); is('dropped audio (900 samples) rejected', !E.analyzeTake(z, plan).valid); }
{ const cal = E.parseCal('* EMM-6\n20 1.0\n100 0.5\n1000 0.0\n5000 1.5\n10000 3.0\n20000 -2.0'); const t = E.analyzeTake(S.record(plan, D, D, {}), plan, { cal }); near('calibration file applied at 10k', E.bandAvg(t.ch.L.mag, 9700, 10300) - E.bandAvg(t.ch.L.mag, 950, 1050), -3, .25); }
{ const p = E.makePlan(sr, { dur: 6, f1: 20, f2: 20000, level: -30 }), t = go(D, D, {}, p); near('full range: 30 Hz vs 1 kHz', E.bandAvg(t.ch.L.mag, 28, 32) - E.bandAvg(t.ch.L.mag, 900, 1100), 0, .6); }
{ const t = E.GRID.map(() => 0), a = E.GRID.map(f => -E.peq(f, 120, -6, 2)), q = E.suggestEq(a, t, 60, 500); near('EQ suggestion frequency', q[0].f, 120, 5); near('EQ suggestion gain', q[0].g, -6, .5); }
console.log('\n' + (n - bad) + '/' + n + ' passed'); process.exit(bad ? 1 : 0);
