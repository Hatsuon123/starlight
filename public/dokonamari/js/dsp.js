// Low-level signal processing shared by the browser app and the Node tests.
// Everything works on mono Float32Array audio; analysis runs at 24 kHz so that
// sibilants (whose energy sits at 4-10 kHz) are fully inside the band.

export const SR = 24000;
export const HOP = 120; // 5 ms
export const WIN = 600; // 25 ms
export const NFFT = 1024;
export const HOP_MS = (HOP / SR) * 1000;

/** Windowed-sinc resampler (arbitrary ratio, anti-aliased). */
export function resample(x, srIn, srOut = SR) {
  if (srIn === srOut) return Float32Array.from(x);
  const ratio = srIn / srOut;
  const cutoff = Math.min(1, srOut / srIn) * 0.94; // relative to input Nyquist
  const half = 24; // taps each side, in units of the wider of the two periods
  const scale = Math.max(1, ratio);
  const n = Math.floor(x.length / ratio);
  const out = new Float32Array(n);
  const span = Math.ceil(half * scale);
  for (let i = 0; i < n; i++) {
    const c = i * ratio;
    const c0 = Math.floor(c);
    let acc = 0;
    let wsum = 0;
    const lo = Math.max(0, c0 - span + 1);
    const hi = Math.min(x.length - 1, c0 + span);
    for (let j = lo; j <= hi; j++) {
      const d = j - c;
      const u = d / span;
      const w = 0.42 + 0.5 * Math.cos(Math.PI * u) + 0.08 * Math.cos(2 * Math.PI * u); // Blackman
      const a = Math.PI * d * cutoff;
      const s = a === 0 ? 1 : Math.sin(a) / a;
      const k = s * w;
      acc += x[j] * k;
      wsum += k;
    }
    out[i] = wsum !== 0 ? acc / wsum : 0;
  }
  return out;
}

/** In-place radix-2 FFT on separate real / imaginary arrays. */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

const dB = (p) => 10 * Math.log10(p + 1e-12);
export const binOf = (hz) => Math.round((hz / SR) * NFFT);

/** One-pole-pair low-pass (biquad), used before pitch tracking. */
function lowpass(x, fc) {
  const w = (2 * Math.PI * fc) / SR;
  const alpha = Math.sin(w) / (2 * Math.SQRT1_2);
  const cs = Math.cos(w);
  const b0 = (1 - cs) / 2, b1 = 1 - cs, b2 = (1 - cs) / 2;
  const a0 = 1 + alpha, a1 = -2 * cs, a2 = 1 - alpha;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

/**
 * Frame-level tracks for a signal sampled at SR.
 * Returns per-frame arrays (hop = 5 ms):
 *   e      total level, dB
 *   spec   power spectrum rows (NFFT/2+1 bins each)
 *   nccf   normalised cross-correlation peak (0..1), periodicity strength
 *   f0     pitch estimate in Hz (0 when no usable peak)
 */
export function frames(x) {
  const n = Math.max(0, Math.floor((x.length - WIN) / HOP) + 1);
  const nb = NFFT / 2 + 1;
  const e = new Float32Array(n);
  const spec = new Float32Array(n * nb);
  const nccf = new Float32Array(n);
  const f0 = new Float32Array(n);
  const win = new Float32Array(WIN);
  for (let i = 0; i < WIN; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1));
  const re = new Float64Array(NFFT);
  const im = new Float64Array(NFFT);
  let mean = 0;
  for (let i = 0; i < x.length; i++) mean += x[i];
  mean /= x.length || 1;

  for (let f = 0; f < n; f++) {
    const o = f * HOP;
    let pw = 0;
    re.fill(0); im.fill(0);
    for (let i = 0; i < WIN; i++) {
      const v = x[o + i] - mean;
      pw += v * v;
      re[i] = v * win[i];
    }
    e[f] = dB(pw / WIN);
    fft(re, im);
    const row = f * nb;
    for (let k = 0; k < nb; k++) spec[row + k] = (re[k] * re[k] + im[k] * im[k]) / (WIN * WIN);
  }

  // Pitch / periodicity on a low-passed copy (fricative noise must not look periodic).
  const lp = lowpass(x, 900);
  const W = Math.round(SR * 0.03); // 30 ms correlation window
  const STRIDE = 4; // lp is band-limited to 900 Hz, so every 4th sample is plenty
  const minLag = Math.floor(SR / 420);
  const maxLag = Math.floor(SR / 65);
  for (let f = 0; f < n; f++) {
    const c = f * HOP + WIN / 2;
    const s = Math.max(0, c - W / 2);
    if (s + W + maxLag >= lp.length) { nccf[f] = 0; continue; }
    let e0 = 0;
    for (let i = 0; i < W; i++) e0 += lp[s + i] * lp[s + i];
    if (e0 < 1e-9) continue;
    let best = 0, bestLag = 0;
    // running energy of the lagged window
    let el = 0;
    for (let i = 0; i < W; i++) el += lp[s + minLag + i] * lp[s + minLag + i];
    for (let lag = minLag; lag <= maxLag; lag++) {
      let acc = 0;
      for (let i = 0; i < W; i += STRIDE) acc += lp[s + i] * lp[s + lag + i];
      acc *= STRIDE;
      const r = acc / Math.sqrt(e0 * el + 1e-18);
      // Prefer shorter lags slightly so we do not lock onto the octave below.
      if (r > best + 0.02 * (lag > bestLag ? 1 : 0) || (r > best && lag <= bestLag)) { best = r; bestLag = lag; }
      const a = lp[s + lag], b = lp[s + lag + W];
      el += b * b - a * a;
    }
    nccf[f] = Math.max(0, Math.min(1, best));
    f0[f] = bestLag ? SR / bestLag : 0;
  }
  return { n, nb, e, spec, nccf, f0 };
}

/** Band power (dB) for one frame. */
export function band(fr, f, hz1, hz2) {
  const a = Math.max(1, binOf(hz1));
  const b = Math.min(fr.nb - 1, binOf(hz2));
  let p = 0;
  const row = f * fr.nb;
  for (let k = a; k <= b; k++) p += fr.spec[row + k];
  return dB(p * 2);
}

/** Band power track across all frames. */
export function bandTrack(fr, hz1, hz2) {
  const t = new Float32Array(fr.n);
  for (let f = 0; f < fr.n; f++) t[f] = band(fr, f, hz1, hz2);
  return t;
}

/** Spectral centroid (Hz) of a frame range inside [hz1, hz2], power-weighted. */
export function centroid(fr, f1, f2, hz1, hz2) {
  const a = Math.max(1, binOf(hz1));
  const b = Math.min(fr.nb - 1, binOf(hz2));
  let num = 0, den = 0;
  for (let f = f1; f <= f2; f++) {
    const row = f * fr.nb;
    for (let k = a; k <= b; k++) {
      const p = fr.spec[row + k];
      num += p * k; den += p;
    }
  }
  return den > 0 ? ((num / den) * SR) / NFFT : 0;
}

/** Mean power spectrum (linear) over a frame range. */
export function meanSpec(fr, f1, f2) {
  const out = new Float64Array(fr.nb);
  const cnt = Math.max(1, f2 - f1 + 1);
  for (let f = f1; f <= f2; f++) {
    const row = f * fr.nb;
    for (let k = 0; k < fr.nb; k++) out[k] += fr.spec[row + k] / cnt;
  }
  return out;
}

export function percentile(arr, p) {
  const s = Array.from(arr).sort((a, b) => a - b);
  if (!s.length) return 0;
  const i = Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))));
  return s[i];
}

export function median(arr) { return percentile(arr, 50); }

/** Moving-average smoothing (odd width in frames). */
export function smooth(t, w) {
  const h = (w - 1) >> 1;
  const out = new Float32Array(t.length);
  for (let i = 0; i < t.length; i++) {
    let s = 0, c = 0;
    for (let j = Math.max(0, i - h); j <= Math.min(t.length - 1, i + h); j++) { s += t[j]; c++; }
    out[i] = s / c;
  }
  return out;
}

/* ---------- vowel resonances (formants) ---------- */

/** Roots of a real monic polynomial z^p + a[1] z^(p-1) + ... + a[p] (Durand-Kerner). */
function polyRoots(a, p) {
  const zr = new Float64Array(p), zi = new Float64Array(p);
  for (let k = 0; k < p; k++) {
    const ang = (2 * Math.PI * k) / p + 0.4;
    zr[k] = 0.9 * Math.cos(ang); zi[k] = 0.9 * Math.sin(ang);
  }
  for (let it = 0; it < 80; it++) {
    let move = 0;
    for (let k = 0; k < p; k++) {
      // numerator: polynomial value at z_k (Horner)
      let nr = 1, ni = 0;
      for (let j = 1; j <= p; j++) {
        const tr = nr * zr[k] - ni * zi[k] + a[j];
        ni = nr * zi[k] + ni * zr[k];
        nr = tr;
      }
      // denominator: product of (z_k - z_j)
      let dr = 1, di = 0;
      for (let j = 0; j < p; j++) {
        if (j === k) continue;
        const xr = zr[k] - zr[j], xi = zi[k] - zi[j];
        const tr = dr * xr - di * xi;
        di = dr * xi + di * xr;
        dr = tr;
      }
      const den = dr * dr + di * di || 1e-30;
      const qr = (nr * dr + ni * di) / den, qi = (ni * dr - nr * di) / den;
      zr[k] -= qr; zi[k] -= qi;
      move = Math.max(move, Math.abs(qr) + Math.abs(qi));
    }
    if (move < 1e-9) break;
  }
  return { zr, zi };
}

/**
 * Resonance frequencies of the vocal tract for the frames flagged in `mask`
 * (frame grid identical to frames()). Linear prediction on a band-limited
 * copy; `ceiling` is the top of that band: about 5000 Hz suits low voices,
 * 5500 Hz high ones. Returns Float32Arrays f1, f2, f3 in Hz (0 = not found).
 */
export function formantTrack(x, n, mask, ceiling = 5500) {
  const FS = ceiling * 2;
  const y = resample(x, SR, FS);
  const hop = (HOP * FS) / SR; // 50 or 55 samples, an integer for both ceilings
  const W = Math.round((WIN * FS) / SR);
  const P = 10;
  const f1 = new Float32Array(n), f2 = new Float32Array(n), f3 = new Float32Array(n);
  const buf = new Float64Array(W);
  const r = new Float64Array(P + 1);
  const a = new Float64Array(P + 1), tmp = new Float64Array(P + 1);
  for (let f = 0; f < n; f++) {
    if (mask && !mask[f]) continue;
    const o = Math.round(f * hop);
    if (o + W > y.length) break;
    for (let i = 0; i < W; i++) {
      const pre = y[o + i] - 0.97 * (o + i > 0 ? y[o + i - 1] : 0);
      buf[i] = pre * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (W - 1)));
    }
    for (let k = 0; k <= P; k++) {
      let s = 0;
      for (let i = k; i < W; i++) s += buf[i] * buf[i - k];
      r[k] = s;
    }
    if (r[0] < 1e-10) continue;
    r[0] *= 1.0001;
    // Levinson-Durbin
    a.fill(0); a[0] = 1;
    let err = r[0];
    let ok = true;
    for (let i = 1; i <= P; i++) {
      let acc = r[i];
      for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
      const k = -acc / err;
      for (let j = 1; j < i; j++) tmp[j] = a[j] + k * a[i - j];
      for (let j = 1; j < i; j++) a[j] = tmp[j];
      a[i] = k;
      err *= 1 - k * k;
      if (!(err > 0)) { ok = false; break; }
    }
    if (!ok) continue;
    const { zr, zi } = polyRoots(a, P);
    const cand = [];
    for (let k = 0; k < P; k++) {
      if (zi[k] <= 0.01) continue;
      const hz = (Math.atan2(zi[k], zr[k]) * FS) / (2 * Math.PI);
      const bw = (-Math.log(Math.hypot(zr[k], zi[k])) * FS) / Math.PI;
      if (hz > 180 && hz < ceiling - 150 && bw < 600) cand.push(hz);
    }
    cand.sort((p, q) => p - q);
    f1[f] = cand[0] || 0; f2[f] = cand[1] || 0; f3[f] = cand[2] || 0;
  }
  return { f1, f2, f3 };
}
