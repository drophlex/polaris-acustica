/* Polaris Acústica · practice room. Builds a recording of an invented bar so the guide can be tried with no gear. Never mixed with real sessions. */
(function (root) {
'use strict';
const E = typeof module !== 'undefined' ? require('./engine.js') : root.PAE;
function rng(s) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
/* convolution of a long signal with an impulse response through one big FFT */
function conv(x, h) { const N = E.pow2(x.length + h.length), a = new Float64Array(N), b = new Float64Array(N), c = new Float64Array(N), d = new Float64Array(N); a.set(x); c.set(h); E.fft(a, b); E.fft(c, d); for (let i = 0; i < N; i++) { const r = a[i] * c[i] - b[i] * d[i], m = a[i] * d[i] + b[i] * c[i]; a[i] = r; b[i] = m; } E.fft(a, b, true); return a; }
function shape(h, sr, fn) { const N = E.pow2(h.length) * 2, a = new Float64Array(N), b = new Float64Array(N); a.set(h); E.fft(a, b); for (let i = 0; i <= N / 2; i++) { const g = Math.pow(10, fn(Math.max(i * sr / N, 1)) / 20); a[i] *= g; b[i] *= g; if (i && i < N / 2) { a[N - i] *= g; b[N - i] *= g; } } E.fft(a, b, true); return a.subarray(0, h.length); }
function put(h, s, g) { const i = Math.floor(s); for (let k = -15; k <= 16; k++) { const x = i + k - s, w = Math.abs(x) < 16 ? .5 + .5 * Math.cos(Math.PI * x / 16) : 0, v = Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x); if (i + k >= 0 && i + k < h.length) h[i + k] += g * v * w; } }
/* p: {dist, gain dB, refl:[[ms,dB]], rt, revDb, eq(f), inv, seed} */
function room(sr, p) {
  const h = new Float64Array(Math.round(sr * Math.max(1.2, (p.rt || .5) * 1.6))), t0 = p.dist / E.C, g = Math.pow(10, (p.gain || 0) / 20) * (p.inv ? -1 : 1); put(h, t0 * sr, g); (p.refl || []).forEach(([ms, d]) => put(h, (t0 + ms / 1000) * sr, g * Math.pow(10, d / 20)));
  if (p.revDb != null) { const r = rng(p.seed || 7), s = Math.round((t0 + .004) * sr); let e = 0; const n = new Float64Array(h.length); for (let i = s; i < h.length; i++) { n[i] = (r() + r() + r() - 1.5) * Math.pow(10, -3 * (i - s) / sr / p.rt); e += n[i] * n[i]; } const q = Math.abs(g) * Math.pow(10, p.revDb / 20) / Math.sqrt(e); for (let i = s; i < h.length; i++) h[i] += n[i] * q; }
  return p.eq ? shape(h, sr, p.eq) : h;
}
function record(plan, L, R, o) {
  o = o || {}; const sr = plan.sr, lat = Math.round((o.latency == null ? .042 : o.latency) * sr), nl = o.thd || 0, f = x => nl ? Float32Array.from(x, v => v + nl * 2 * v * v / plan.gain) : x, a = conv(f(plan.l), L), b = conv(f(plan.r), R), y = new Float32Array(plan.total), r = rng(o.seed || 3), ng = plan.gain * Math.pow(10, (o.noise == null ? -62 : o.noise) / 20), k = 1 + (o.ppm || 0) * 1e-6, g = o.mic == null ? 1 : o.mic;
  for (let i = 0; i < y.length; i++) { const s = (i - lat) * k, j = Math.floor(s), u = s - j; let v = 0; if (j >= 1 && j < a.length - 2) { const c = q => a[q] + b[q], p0 = c(j - 1), p1 = c(j), p2 = c(j + 1), p3 = c(j + 2); v = p1 + .5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0))); } y[i] = Math.max(-1, Math.min(1, (v + (r() + r() + r() - 1.5) * ng * 2) * g)); }
  return y;
}
/* the invented bar: dull horns, loud front row, weak back row, one side wall much closer than the other */
function bar(sr, plan, pos, after) {
  const row = pos[0], col = +pos[1], y = { F: 2.2, M: 4.6, T: 8.2 }[row], x = (col - 2) * 1.7, off = after ? .5 : 1, mk = (sx, side) => { const d = Math.hypot(x - sx, y), ang = Math.abs(Math.atan2(x - sx, y)), hf = { F: 3, M: 5.5, T: 9.5 }[row] * off + ang * 4 * off, tone = after ? 2 : 6;
    return room(sr, { dist: d, gain: -20 * Math.log10(d) * (after ? .62 : 1) - (side === 'R' ? (after ? .3 : 1.6) : 0), refl: side === 'L' ? [[2.9 + col * .15, after ? -13 : -6], [7.4, -14], [13, -17]] : [[5.6 - col * .2, after ? -15 : -11], [9.8, -15]], rt: .72, revDb: { F: -6, M: -2.5, T: 1 }[row], seed: 11 + col + (side === 'R' ? 40 : 0) + row.charCodeAt(0), eq: f => -(tone + hf) / (1 + Math.pow(2600 / f, 2)) + 5 / (1 + Math.pow((f / 118 - 118 / f) * 3, 2)) - 40 * Math.max(0, Math.log10(48 / f)) }); };
  return record(plan, mk(-2, 'L'), mk(2, 'R'), { noise: -58, seed: col * 7 + row.charCodeAt(0), ppm: 12, mic: 1.6, thd: after ? .003 : .012 });
}
const api = { conv, room, record, bar, rng }; if (typeof module !== 'undefined') module.exports = api; else root.PAS = api;
})(typeof self !== 'undefined' ? self : this);
