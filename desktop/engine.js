/* Polaris Acústica · measurement engine. Pure functions, no DOM: the same code runs in the page and in the tests. */
(function (root) {
'use strict';
const TAU = Math.PI * 2, db = x => 20 * Math.log10(Math.max(x, 1e-12)), dbp = x => 10 * Math.log10(Math.max(x, 1e-24));
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN;

/* ---------- FFT (radix-2, in place, cached twiddles) ---------- */
const TW = {};
function fft(re, im, inv) {
  const n = re.length; let t = TW[n];
  if (!t) { t = TW[n] = { c: new Float64Array(n / 2), s: new Float64Array(n / 2) }; for (let i = 0; i < n / 2; i++) { t.c[i] = Math.cos(TAU * i / n); t.s[i] = Math.sin(TAU * i / n); } }
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let q = re[i]; re[i] = re[j]; re[j] = q; q = im[i]; im[i] = im[j]; im[j] = q; } }
  const sg = inv ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, st = n / len;
    for (let i = 0; i < n; i += len) for (let k = 0, w = 0; k < h; k++, w += st) {
      const c = t.c[w], s = sg * t.s[w], a = i + k, b = a + h, xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const pow2 = n => { let p = 1; while (p < n) p <<= 1; return p; };

/* ---------- Stimulus: exponential sine sweep ---------- */
function makeSweep(sr, dur, f1, f2) {
  const n = Math.round(sr * dur), x = new Float32Array(n), L = dur / Math.log(f2 / f1), fi = Math.round(sr * .05), fo = Math.round(sr * .01);
  for (let i = 0; i < n; i++) {
    let w = 1; if (i < fi) w = .5 - .5 * Math.cos(Math.PI * i / fi); if (i > n - fo) w = .5 - .5 * Math.cos(Math.PI * (n - i) / fo);
    x[i] = w * Math.sin(TAU * f1 * L * (Math.exp(i / sr / L) - 1));
  }
  return { x, sr, dur, f1, f2, L };
}
/* One take = noise listen, then L, R, L+R and L again. The second L shows clock drift and whether the take can be trusted. */
function makePlan(sr, opt) {
  const sw = makeSweep(sr, opt.dur || 5, opt.f1 || 100, opt.f2 || 16000), tail = opt.tail || 2.5, seg = Math.round((sw.dur + tail) * sr), pre = Math.round((opt.noise || 4) * sr);
  const order = opt.order || ['L', 'R', 'B', 'L2', 'R2'], total = pre + seg * order.length, l = new Float32Array(total), r = new Float32Array(total), g = Math.pow(10, (opt.level == null ? -30 : opt.level) / 20);
  order.forEach((o, i) => { const s = pre + i * seg; for (let k = 0; k < sw.x.length; k++) { const v = sw.x[k] * g; if (o[0] !== 'R') l[s + k] = v; if (o[0] !== 'L') r[s + k] = v; } });
  return { sw, seg, pre, order, total, l, r, sr, gain: g };
}

/* ---------- Deconvolution ---------- */
function makeDeconv(sw, seg) {
  const n = pow2(seg + Math.round(sw.sr * .5)), re = new Float64Array(n), im = new Float64Array(n); re.set(sw.x); fft(re, im);
  let m = 0; for (let i = 0; i < n / 2; i++) m = Math.max(m, re[i] * re[i] + im[i] * im[i]);
  const df = sw.sr / n, lo = sw.f1, hi = Math.min(sw.f2, sw.sr * .48);
  for (let i = 0; i <= n / 2; i++) {
    const f = i * df, p = re[i] * re[i] + im[i] * im[i];
    let w = 1; if (f < lo) w = f < lo * .7 ? 0 : .5 - .5 * Math.cos(Math.PI * (f - lo * .7) / (lo * .3)); if (f > hi) w = f > hi * 1.12 ? 0 : .5 + .5 * Math.cos(Math.PI * (f - hi) / (hi * .12));
    const d = p + m * 1e-7, a = w * re[i] / d, b = -w * im[i] / d; re[i] = a; im[i] = b; if (i && i < n / 2) { re[n - i] = a; im[n - i] = -b; }
  }
  return { n, re, im };
}
function deconv(rec, start, len, D, gain) {
  const re = new Float64Array(D.n), im = new Float64Array(D.n), g = 1 / gain;
  for (let i = 0; i < len; i++) re[i] = (rec[start + i] || 0) * g;
  fft(re, im); for (let i = 0; i < D.n; i++) { const a = re[i] * D.re[i] - im[i] * D.im[i], b = re[i] * D.im[i] + im[i] * D.re[i]; re[i] = a; im[i] = b; }
  fft(re, im, true); return re;
}

/* ---------- Impulse response tools ---------- */
/* band-limited analytic envelope of a slice */
function envelope(ir, from, n, sr, f1, f2) {
  const N = pow2(n), re = new Float64Array(N), im = new Float64Array(N), T = ir.length; for (let i = 0; i < n; i++) re[i] = ir[((from + i) % T + T) % T];
  fft(re, im); const df = sr / N;
  for (let i = 0; i < N; i++) { const f = i * df; let w = i < N / 2 ? 2 : 0; if (f1) { const a = f / f1, b = f2 / Math.max(f, 1e-9); w *= Math.max(0, Math.min(1, 3 * a - 2)) * Math.max(0, Math.min(1, 3 * b - 2)); } re[i] *= w; im[i] *= w; }
  fft(re, im, true); const e = new Float64Array(n); for (let i = 0; i < n; i++) e[i] = Math.hypot(re[i], im[i]); return e;
}
/* direct sound: the first clear arrival, not necessarily the loudest one */
function arrival(ir, sr, f1, f2) {
  const n = Math.round(sr * .6), e = envelope(ir, 0, n, sr, Math.max(f1 * 1.2, 700), Math.min(f2 * .9, 9000)); let p = 0; for (let i = 1; i < n; i++) if (e[i] > e[p]) p = i;
  let q = p; for (let i = Math.max(1, p - Math.round(sr * .03)); i < p; i++) if (e[i] > e[p] * .35 && e[i] >= e[i - 1] && e[i] >= e[i + 1]) { q = i; break; }
  const a = e[q - 1] || 0, b = e[q], c = e[q + 1] || 0, d = a - 2 * b + c; return { i: q, t: (q + (d ? .5 * (a - c) / d : 0)) / sr, peak: b, max: e[p] };
}
function windowed(ir, at, pre, post, sr, N) {
  const re = new Float64Array(N), a = Math.round(pre * sr), b = Math.round(post * sr), T = ir.length;
  for (let i = -a; i < b && i + a < N; i++) { const w = i < 0 ? .5 + .5 * Math.cos(Math.PI * i / a) : i < b * .6 ? 1 : .5 + .5 * Math.cos(Math.PI * (i - b * .6) / (b * .4)); re[i + a] = ir[((at + i) % T + T) % T] * w; }
  return re;
}
const GRID = (() => { const g = []; for (let k = 0; k <= 240; k++) { const f = 20 * Math.pow(2, k / 24); if (f <= 20500) g.push(f); } return g; })();
function spectrum(ir, at, sr, pre, post) { const N = pow2(Math.max(8192, Math.round((pre + post) * sr))) * 2, re = windowed(ir, at, pre, post, sr, N), im = new Float64Array(N); fft(re, im); const p = new Float64Array(N / 2 + 1); for (let i = 0; i <= N / 2; i++) p[i] = re[i] * re[i] + im[i] * im[i]; return { p, df: sr / N }; }
/* power average in a fractional-octave window, in dB, on the 1/24-octave grid */
function smooth(S, frac) {
  const cum = new Float64Array(S.p.length + 1); for (let i = 0; i < S.p.length; i++) cum[i + 1] = cum[i] + S.p[i]; const h = Math.pow(2, 1 / frac / 2);
  return GRID.map(f => { let a = Math.floor(f / h / S.df), b = Math.ceil(f * h / S.df); a = Math.max(0, Math.min(a, S.p.length - 1)); b = Math.max(a, Math.min(b, S.p.length - 1)); return dbp((cum[b + 1] - cum[a]) / (b - a + 1)); });
}
function bandAvg(c, f1, f2) { let s = 0, n = 0; GRID.forEach((f, i) => { if (f >= f1 && f <= f2 && isFinite(c[i])) { s += Math.pow(10, c[i] / 10); n++; } }); return n ? dbp(s / n) : NaN; }
function bandMean(c, f1, f2) { return mean(c.filter((v, i) => GRID[i] >= f1 && GRID[i] <= f2 && isFinite(v))); }

/* energy decay in an octave band (Schroeder, noise-compensated by truncation) */
function decay(ir, at, sr, fc) {
  const n = Math.min(Math.round(sr * 2.2), ir.length), N = pow2(n) * 2, re = new Float64Array(N), im = new Float64Array(N), T = ir.length, o = Math.round(sr * .02);
  for (let i = 0; i < n; i++) re[i] = ir[((at - o + i) % T + T) % T]; fft(re, im); const df = sr / N;
  for (let i = 0; i < N; i++) { const f = (i <= N / 2 ? i : N - i) * df, u = Math.abs(Math.log2(Math.max(f, 1e-6) / fc)), w = u < .4 ? 1 : u > .7 ? 0 : .5 + .5 * Math.cos(Math.PI * (u - .4) / .3); re[i] *= w; im[i] *= w; }
  fft(re, im, true); const e = new Float64Array(n); for (let i = 0; i < n; i++) e[i] = re[i] * re[i];
  let noise = 0; const z = Math.round(n * .88); for (let i = z; i < n; i++) noise += e[i]; noise /= n - z;
  const bl = Math.round(sr * .01), sm = []; for (let i = 0; i + bl <= n; i += bl) { let s = 0; for (let k = 0; k < bl; k++) s += e[i + k]; sm.push(s / bl); }
  let pk = 0; sm.forEach((v, i) => { if (v > sm[pk]) pk = i; }); let end = sm.length; for (let i = pk; i < sm.length; i++) if (sm[i] < noise * 4) { end = i; break; }
  const E = Math.max(end * bl, o + bl * 3), sch = new Float64Array(E); let a = 0; for (let i = E - 1; i >= 0; i--) { a += Math.max(0, e[i] - noise); sch[i] = a; }
  const s0 = sch[o - Math.round(sr * Math.min(.015, 1.5 / fc))], cur = i => dbp(sch[i] / s0), range = dbp(sm[pk] / Math.max(noise, 1e-30));
  const fit = (hi, lo) => { let i0 = -1, i1 = -1; for (let i = o; i < E; i++) { const d = cur(i); if (i0 < 0 && d <= hi) i0 = i; if (d <= lo) { i1 = i; break; } } if (i0 < 0 || i1 < 0 || i1 - i0 < 20) return NaN; let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0; const st = Math.max(1, Math.floor((i1 - i0) / 400)); for (let i = i0; i <= i1; i += st) { const x = i / sr, y = cur(i); sx += x; sy += y; sxx += x * x; sxy += x * y; m++; } return -60 / ((m * sxy - sx * sy) / (m * sxx - sx * sx)); };
  const c = o + Math.round(sr * .05), early = s0 - (c < E ? sch[c] : 0), late = c < E ? sch[c] : 0;
  return { fc, rt: range > 38 ? fit(-5, -25) : NaN, edt: range > 25 ? fit(0, -10) : NaN, c50: range > 20 ? dbp(early / Math.max(late, 1e-30)) : NaN, range };
}

/* strongest early reflections, 1–25 ms after the direct sound, relative to it */
function reflections(ir, at, sr, f1, f2) {
  const o = Math.round(sr * .002), n = Math.round(sr * .03), e = envelope(ir, at - o, n + o, sr, Math.max(f1 * 1.2, 700), Math.min(f2 * .9, 8000)); let d = 0; for (let i = 0; i < o + Math.round(sr * .0006); i++) d = Math.max(d, e[i]);
  const out = []; for (let i = o + Math.round(sr * .0011); i < e.length - 2; i++) if (e[i] > e[i - 1] && e[i] >= e[i + 1] && e[i] > d * .1) out.push({ ms: (i - o) / sr * 1000, db: db(e[i] / d) });
  out.sort((a, b) => b.db - a.db); const keep = []; for (const r of out) if (keep.every(k => Math.abs(k.ms - r.ms) > .5)) keep.push(r); return { list: keep.slice(0, 5), etc: Array.from(e, v => db(v / d)), t0: o / sr };
}

/* harmonic distortion from the same sweep: harmonics arrive before the linear response */
function distortion(ir, nir, at, sr, sw) {
  const w = .06, H = (r, n) => smooth(spectrum(r, at - Math.round(sw.L * Math.log(n) * sr), sr, w * .4, w), 3), h1 = smooth(spectrum(ir, at, sr, w * .4, w), 3), hs = [2, 3].map(n => ({ n, h: H(ir, n), z: H(nir, n) }));
  const at2 = f => { let b = 0; GRID.forEach((g, i) => { if (Math.abs(Math.log(g / f)) < Math.abs(Math.log(GRID[b] / f))) b = i; }); return b; };
  return GRID.map((f, i) => { if (f < sw.f1 * 1.3 || f * 2 > sw.f2 * .85) return NaN; let s = 0, q = 0; for (const { n, h, z } of hs) if (f * n < sw.f2 * .85) { const k = at2(f * n); s += Math.pow(10, (h[k] - h1[i]) / 10); q += Math.pow(10, (z[k] - h1[i]) / 10); } return s > q * 4 ? Math.sqrt(s - q) * 100 : NaN; });
}

/* polarity between two speakers: compared in the mids, where both woofers work and the position still lines up */
function relPolarity(a, ia, b, ib, sr, f1) {
  const N = 16384, m = Math.round(sr * .012), lo = Math.max(150, f1 * 1.3), band = (x, at) => { const re = new Float64Array(N), im = new Float64Array(N), T = x.length; for (let i = 0; i < m * 2; i++) re[i] = x[((at - Math.round(sr * .004) + i) % T + T) % T] * (i < m ? 1 : .5 + .5 * Math.cos(Math.PI * (i - m) / m)); fft(re, im); return { re, im }; };
  const A = band(a, ia), B = band(b, ib), cr = new Float64Array(N), ci = new Float64Array(N); let ea = 0, eb = 0;
  for (let i = 1; i < N / 2; i++) { const f = i * sr / N; if (f < lo || f > 900) continue; cr[i] = A.re[i] * B.re[i] + A.im[i] * B.im[i]; ci[i] = A.im[i] * B.re[i] - A.re[i] * B.im[i]; ea += A.re[i] ** 2 + A.im[i] ** 2; eb += B.re[i] ** 2 + B.im[i] ** 2; }
  fft(cr, ci, true); let best = 0; const lim = Math.round(sr * .0006); for (let k = -lim; k <= lim; k++) { const v = cr[(k + N) % N] * N / Math.sqrt(ea * eb || 1); if (Math.abs(v) > Math.abs(best)) best = v; } return best;
}

function parseCal(txt) { const p = []; txt.split(/\r?\n/).forEach(l => { const m = l.trim().match(/^([\d.]+(?:e[+-]?\d+)?)[\s,;\t]+(-?[\d.]+(?:e[+-]?\d+)?)/i); if (m && +m[1] >= 5 && +m[1] <= 40000 && Math.abs(+m[2]) < 60) p.push([+m[1], +m[2]]); }); p.sort((a, b) => a[0] - b[0]); if (p.length < 5) return null; const ref = interp(p, 1000); return p.map(([f, v]) => [f, v - ref]); }
function interp(p, f) { if (f <= p[0][0]) return p[0][1]; for (let i = 1; i < p.length; i++) if (f <= p[i][0]) { const u = Math.log(f / p[i - 1][0]) / Math.log(p[i][0] / p[i - 1][0]); return p[i - 1][1] + u * (p[i][1] - p[i - 1][1]); } return p[p.length - 1][1]; }

/* ---------- One position: recording -> numbers ---------- */
function analyzeTake(rec, plan, opt) {
  opt = opt || {}; const { sw, seg, pre, order, sr, gain } = plan, D = plan.D || (plan.D = makeDeconv(sw, seg)), cal = opt.cal ? GRID.map(f => interp(opt.cal, f)) : null, irs = {}, out = { sr, f1: sw.f1, f2: sw.f2, ch: {}, issues: [] };
const raw = rec; { /* wireless or busy outputs arrive late: if two sweeps agree on when, line everything up before measuring */ const late = k => arrival(deconv(rec, pre + k * seg, seg + Math.round(sr * .5), D, gain), sr, sw.f1, sw.f2), at = late(0); out.latencyMs = at.t * 1000; if (at.t > .06 && Math.abs(late(Math.max(0, order.indexOf('L2'))).t - at.t) < .005) { const k = at.i - Math.round(sr * .02); if (rec.length - k > pre + seg) rec = rec.slice(k); } }
  let peak = 0, clip = 0; for (let i = pre; i < rec.length; i++) { const v = Math.abs(rec[i]); if (v > peak) peak = v; if (v >= .985) clip++; } out.peak = db(peak); out.clip = clip;
  order.forEach((o, i) => { irs[o] = deconv(rec, pre + i * seg, seg, D, gain); });
  const nl = Math.min(pre - Math.round(sr * .4), seg), nir = deconv(raw, Math.round(sr * .3), nl, D, gain * Math.sqrt(nl / seg));
  const a = {}; for (const o of order) a[o] = arrival(irs[o], sr, sw.f1, sw.f2);
  const drift = a.L2 ? a.L2.t - a.L.t : 0, per = drift / (order.indexOf('L2') - order.indexOf('L') || 1); out.driftMs = drift * 1000;
  for (const o of order) {
    const ir = irs[o], at = a[o].i, k = order.indexOf(o), S = spectrum(ir, at, sr, sw.f1 < 60 ? .12 : .03, .45), mag = smooth(S, 6), nz = smooth(spectrum(nir, at, sr, sw.f1 < 60 ? .12 : .03, .45), 6), ok = GRID.map(f => f >= sw.f1 * .98 && f <= sw.f2 * 1.02);
    out.ch[o] = { t: a[o].t - per * k, mag: mag.map((v, i) => ok[i] ? v - (cal ? cal[i] : 0) : NaN), snr: mag.map((v, i) => ok[i] ? v - nz[i] : NaN) };
    if (o === 'L' || o === 'R') {
      const direct = smooth(spectrum(ir, at, sr, .001, .006), 3), c = out.ch[o]; c.direct = direct.map((v, i) => ok[i] && GRID[i] > 400 ? v - (cal ? cal[i] : 0) : NaN);
      c.refl = reflections(ir, at, sr, sw.f1, sw.f2); c.bands = [125, 250, 500, 1000, 2000, 4000, 8000].filter(f => f > sw.f1 * 1.1 && f * 1.3 < sw.f2).map(f => decay(ir, at, sr, f)); c.thd = distortion(ir, nir, at, sr, sw);
      const w0 = at - Math.round(sr * .005), wn = Math.round(sr * .12); c.wave = Array.from({ length: 600 }, (_, i) => { let m = 0; const s = w0 + Math.floor(i * wn / 600), e = w0 + Math.floor((i + 1) * wn / 600); for (let q = s; q < e; q++) { const v = ir[(q + ir.length) % ir.length]; if (Math.abs(v) > Math.abs(m)) m = v; } return m; });
    }
  }
  if (a.L && a.R) { out.delayMs = (out.ch.L.t - out.ch.R.t) * 1000; out.pol = relPolarity(irs.L, a.L.i, irs.R, a.R.i, sr, sw.f1); }
  out.repeat = out.levelRepeat = NaN; for (const [x, y] of [['L', 'L2'], ['R', 'R2']]) if (irs[y]) { const l = out.ch[x].mag, m = out.ch[y].mag, d = l.map((v, i) => Math.abs(v - m[i])).filter((v, i) => GRID[i] >= Math.max(250, sw.f1) && GRID[i] <= 8000 && isFinite(v)); out.repeat = Math.max(out.repeat || 0, mean(d)); out.levelRepeat = Math.max(out.levelRepeat || 0, Math.abs(bandAvg(l, 500, 4000) - bandAvg(m, 500, 4000))); }
  const sn = Math.min(...['L', 'R'].filter(o => out.ch[o]).map(o => bandMean(out.ch[o].snr, Math.max(200, sw.f1), 8000))); out.snr = sn; out.snrBands = [[125, 250], [250, 500], [500, 1000], [1000, 2000], [2000, 4000], [4000, 8000], [8000, 16000]].map(([x, y]) => ({ f: x, v: Math.min(...['L', 'R'].filter(o => out.ch[o]).map(o => bandMean(out.ch[o].snr, x, y))) }));
  const I = (k, bad) => out.issues.push({ k, bad });
  if (clip > 2) I('clip', true); else if (out.peak > -3) I('hot', false); if (peak < 1e-4) I('silent', true); else if (sn < 15) I('noise', true); else if (sn < 25) I('lowsnr', false);
  if (out.repeat > 1.5 || out.levelRepeat > 1) I('unstable', true); else if (out.repeat > 1) I('repeat', false); if (Math.abs(out.driftMs) > 5) I('drift', true);
  out.valid = !out.issues.some(i => i.bad); if (opt.keepIr) out.irs = Object.fromEntries(['L', 'R', 'B'].filter(o => irs[o]).map(o => { const s = a[o].i - Math.round(sr * .01), n = Math.round(sr * 1.4), b = new Float32Array(n); for (let i = 0; i < n; i++) b[i] = irs[o][((s + i) % irs[o].length + irs[o].length) % irs[o].length]; return [o, b]; }));
  return out;
}

/* ---------- Notches and which path explains them ---------- */
function notches(mag, f1, f2) {
  const out = []; for (let i = 14; i < GRID.length - 14; i++) { const f = GRID[i]; if (f < f1 || f > f2 || !isFinite(mag[i])) continue; let lo = true; for (let k = -6; k <= 6; k++) if (k && mag[i + k] < mag[i]) lo = false; if (!lo) continue; const n = []; for (let k = 6; k <= 14; k++) { if (isFinite(mag[i - k])) n.push(mag[i - k]); if (isFinite(mag[i + k])) n.push(mag[i + k]); } const d = mean(n) - mag[i]; if (d >= 4) out.push({ f, depth: d }); }
  return out.sort((a, b) => b.depth - a.depth).slice(0, 5);
}
const C = 343.5;
/* a reflection arriving dt after the direct sound cancels at odd half-periods */
const notchFromDelay = ms => [1, 3, 5].map(k => k * 1000 / (2 * ms)), pathFromNotch = f => C / (2 * f);

/* cut-only parametric EQ, for what survives in every seat */
function suggestEq(avg, target, f1, f2) {
  const d = avg.map((v, i) => v - target[i]), res = [], w = d.slice();
  for (let n = 0; n < 5; n++) { let b = -1; GRID.forEach((f, i) => { if (f >= f1 && f <= f2 && isFinite(w[i]) && (b < 0 || w[i] > w[b])) b = i; }); if (b < 0 || w[b] < 3) break; const g = -Math.min(9, w[b]); let l = b, r = b; while (l > 0 && w[l] > w[b] / 2) l--; while (r < GRID.length - 1 && w[r] > w[b] / 2) r++; const bw = Math.max(.15, Math.log2(GRID[r] / GRID[l])), Q = Math.max(.7, Math.min(6, Math.sqrt(2 ** bw) / (2 ** bw - 1))); res.push({ f: GRID[b], g, Q }); GRID.forEach((f, i) => { w[i] += peq(f, GRID[b], g, Q); }); }
  return res;
}
function peq(f, f0, g, Q) { const A = Math.pow(10, g / 40), x = f / f0 - f0 / f; return dbp((x * x + (A / Q) ** 2) / (x * x + (1 / (A * Q)) ** 2)); }

/* Fine tuning after the first guess: every filter is adjusted together, as AutoEq and RoomEQ do. Cut only.
   Below `split` the room rules, so narrow filters are allowed; above it only broad ones. `w` lowers the weight of what changes from seat to seat. */
function fitEq(avg, target, o) {
  const I = GRID.map((f, i) => i).filter(i => GRID[i] >= o.lo * .8 && GRID[i] <= o.hi * 1.25 && isFinite(avg[i])), W = I.map(i => o.w ? o.w[i] : 1), d = I.map(i => avg[i] - target[i]);
  const qm = f => f < o.split ? 8 : 2, cost = F => { let s = 0; I.forEach((i, k) => { let v = d[k]; for (const q of F) v += peq(GRID[i], q.f, q.g, q.Q); const e = v > 0 ? v * v : Math.max(0, v * v - Math.min(0, d[k]) ** 2) * .8; if (v - d[k] < -o.max) s += 40 * (v - d[k] + o.max) ** 2; s += e * W[k]; }); return s / I.length + F.length * .02; };
  let cur = avg.slice(), F = []; for (let n = 0; n < o.n; n++) { const s = suggestEq(cur.map((v, i) => o.w && isFinite(v) ? target[i] + (v - target[i]) * Math.sqrt(o.w[i]) : v), target, o.lo, o.hi)[0]; if (!s) break; const q = { f: s.f, g: Math.max(-o.max, s.g), Q: Math.min(s.Q, qm(s.f)) }; F.push(q); cur = avg.map((v, i) => F.reduce((a, z) => a + peq(GRID[i], z.f, z.g, z.Q), v)); }
  let best = cost(F); for (let st = 1; st > .06; st *= .6) for (let r = 0; r < 4; r++) for (const q of F) for (const [k, up] of [['f', v => v * 2 ** (st / 6)], ['f', v => v / 2 ** (st / 6)], ['g', v => v - 2 * st], ['g', v => v + 2 * st], ['Q', v => v * (1 + .6 * st)], ['Q', v => v / (1 + .6 * st)]]) { const old = { ...q }; q[k] = up(q[k]); q.f = Math.min(o.hi, Math.max(o.lo, q.f)); q.g = Math.min(0, Math.max(-o.max, q.g)); q.Q = Math.min(qm(q.f), Math.max(.5, q.Q)); const c = cost(F); if (c < best - 1e-6) best = c; else Object.assign(q, old); }
  return F.filter(q => q.g <= -.75).map(q => ({ f: Math.round(q.f), g: Math.round(q.g * 2) / 2, Q: Math.round(q.Q * 10) / 10 })).sort((a, b) => a.f - b.f);
}
const api = { fitEq, fft, GRID, C, db, dbp, mean, makeSweep, makePlan, makeDeconv, deconv, arrival, spectrum, smooth, bandAvg, bandMean, decay, reflections, analyzeTake, parseCal, interp, notches, notchFromDelay, pathFromNotch, suggestEq, peq, pow2 };
if (typeof module !== 'undefined') module.exports = api; else root.PAE = api;
})(typeof self !== 'undefined' ? self : this);
