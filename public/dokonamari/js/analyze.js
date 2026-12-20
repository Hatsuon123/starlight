// Per-letter measurements.
//
// The player reads six letters of the alphabet the way they say them in their
// first language. Each recording is reduced to a short list of numbers that
// describe how it was said: how many syllables, what kind of noise (if any)
// starts and ends it, where the vowels sit, how long the gaps are. Nothing here
// knows about countries; guess.js turns the numbers into a reading and a guess.

import { resample, binOf, smooth, median, bandTrack, formantTrack, SR, HOP_MS } from './dsp.js';
import { skeleton } from './segment.js';

export const LETTERS = ['A', 'C', 'H', 'J', 'R', 'Z'];

const HISS = -6; // energy above 4.5 kHz within this many dB of the vowel band = a hissing frame (at least)
const VOWEL_DROP = 16; // a vowel frame is within this many dB of the loudest one
const SPLIT_DIP = 7; // dB dip that separates two syllables inside one voiced stretch
const MIN_NUC = 6; // frames (30 ms)

/**
 * The numbers measured for every letter, and how each is compared:
 *   tr     transform applied before comparing (log / sqrt of ms / log2 of Hz / as is)
 *   floor  smallest spread ever assumed, in transformed units: people vary more
 *          than the reference voices do
 *   when   'always' or the name of the group that must be present
 */
export const DIMS = [
  { k: 'dur', tr: 'log', floor: 0.3 },
  { k: 'nuc', tr: 'lin', floor: 0.45 },
  { k: 'on_ns', tr: 'sqrt', floor: 2.2 },
  { k: 'on_vf', tr: 'sqrt', floor: 2.2 },
  { k: 'on_gl', tr: 'sqrt', floor: 2.5 },
  { k: 'on_br', tr: 'sqrt', floor: 3.5 },
  { k: 'on_lv', tr: 'lin', floor: 5, when: 'on' },
  { k: 'on_front', tr: 'lin', floor: 5, when: 'on' },
  { k: 'on_tilt', tr: 'lin', floor: 6, when: 'on' },
  { k: 'v1_ms', tr: 'sqrt', floor: 3 },
  { k: 'v1_f1a', tr: 'hz', floor: 0.16, when: 'v1' },
  { k: 'v1_f2a', tr: 'hz', floor: 0.13, when: 'v1' },
  { k: 'v1_f1b', tr: 'hz', floor: 0.16, when: 'v1' },
  { k: 'v1_f2b', tr: 'hz', floor: 0.13, when: 'v1' },
  { k: 'v1_f3b', tr: 'hz', floor: 0.1, when: 'f3' },
  { k: 'v1_ra', tr: 'lin', floor: 4 },
  { k: 'v1_rb', tr: 'lin', floor: 4 },
  { k: 'med_ms', tr: 'sqrt', floor: 2.5, when: 'v2' },
  { k: 'med_sil', tr: 'sqrt', floor: 2.5, when: 'v2' },
  { k: 'med_ns', tr: 'sqrt', floor: 2.5, when: 'v2' },
  { k: 'med_dip', tr: 'lin', floor: 5, when: 'v2' },
  { k: 'med_lv', tr: 'lin', floor: 5, when: 'med' },
  { k: 'med_front', tr: 'lin', floor: 5, when: 'med' },
  { k: 'vl_ms', tr: 'sqrt', floor: 3, when: 'v2' },
  { k: 'vl_lv', tr: 'lin', floor: 4, when: 'v2' },
  { k: 'vl_f1', tr: 'hz', floor: 0.16, when: 'vl' },
  { k: 'vl_f2', tr: 'hz', floor: 0.13, when: 'vl' },
  { k: 'vl_r', tr: 'lin', floor: 4, when: 'v2' },
  { k: 'cd_sil', tr: 'sqrt', floor: 2.5 },
  { k: 'cd_ns', tr: 'sqrt', floor: 2.5 },
  { k: 'cd_gl', tr: 'sqrt', floor: 3 },
  { k: 'cd_br', tr: 'sqrt', floor: 2.5 },
  { k: 'cd_lv', tr: 'lin', floor: 5, when: 'cd' },
  { k: 'cd_front', tr: 'lin', floor: 5, when: 'cd' },
  { k: 'cd_tilt', tr: 'lin', floor: 6, when: 'cd' },
];

/** Measure one recorded letter. `x` is mono PCM at `sr` Hz. */
export function measure(letter, x, sr) {
  const y = sr === SR ? x : resample(x, sr, SR);
  const sk = skeleton(y);
  const m = { letter, ok: false, sk };
  const V = sk.runs.filter((r) => r.t === 'V' && r.ms >= 40);
  if (!V.length) { m.reason = 'novoice'; return m; }
  const A = sk.runs[0].a;
  const B = sk.runs[sk.runs.length - 1].b;
  m.durMs = (B - A + 1) * HOP_MS;
  m.snr = sk.peak - sk.floor;
  if (m.snr < 22) { m.reason = 'noisy'; return m; }
  if (m.durMs < 90) { m.reason = 'short'; return m; }
  if (m.durMs > 2600) { m.reason = 'long'; return m; }

  const { fr, lab, hi, e, peak } = sk;
  const son = bandTrack(fr, 150, 1200); // where a vowel's first resonance lives
  const sm = smooth(son, 5);
  let sonPeak = -200;
  for (let f = A; f <= B; f++) if (lab[f] === 'V' && son[f] > sonPeak) sonPeak = son[f];
  // A voiced frame counts as hissing (z, zh, j) when it carries far more
  // energy above 4.5 kHz than this speaker's own vowels do. Bright voices and
  // close microphones differ by 20 dB here, hence the per-recording baseline.
  const top = bandTrack(fr, 4500, 11000);
  const bright = [];
  for (let f = A; f <= B; f++) if (lab[f] === 'V' && son[f] >= sonPeak - 6) bright.push(top[f] - son[f]);
  const hissLimit = Math.max(HISS, median(bright) + 10);
  // ...and more of it in absolute terms than the vowel has: a vowel that ends
  // breathy loses its low frequencies first, which is not a hiss.
  const brightTop = [];
  for (let f = A; f <= B; f++) if (lab[f] === 'V' && son[f] >= sonPeak - 6) brightTop.push(top[f]);
  const topLimit = median(brightTop) + 6;
  const hiss = (f) => son[f] < sonPeak - 4 && top[f] >= topLimit && top[f] - son[f] >= hissLimit;
  // Voiceless frames are either hiss-coloured (s, sh, ch, the burst of a t) or
  // dull: breath, an h, or a creaky patch of voice the pitch tracker lost.
  const sharp = (f) => top[f] - son[f] >= HISS;
  const vowelish = (f) => lab[f] === 'V' && son[f] > sonPeak - VOWEL_DROP && !hiss(f);
  // May a gap between two vowel stretches be bridged? Only if nothing in it is
  // silent or hissing: a tap, an l, a nasal or a creak, to be split (or not)
  // by how far the loudness dips.
  const soft = (f) => (lab[f] === 'V' && !hiss(f)) || (lab[f] === 'N' && !sharp(f) && son[f] > sonPeak - 24);

  // ---- syllable nuclei: stretches of vowel-like frames, split at dips ----
  let groups = [];
  for (let f = A; f <= B; ) {
    if (!vowelish(f)) { f++; continue; }
    let g = f;
    for (;;) {
      while (g + 1 <= B && vowelish(g + 1)) g++;
      let h = g + 1;
      while (h <= B && h - g <= 10 && !vowelish(h) && soft(h)) h++;
      if (h <= B && h - g <= 10 && h > g + 1 && vowelish(h)) { g = h; continue; }
      break;
    }
    groups.push({ a: f, b: g });
    f = g + 1;
  }
  if (!groups.length) { m.reason = 'novoice'; return m; }
  const longest = groups.reduce((p, q) => (q.b - q.a > p.b - p.a ? q : p));
  groups = groups.filter((g) => g.b - g.a + 1 >= MIN_NUC || g === longest);
  const nuc = [];
  for (const g of groups) {
    let start = g.a;
    let pk = -200, pkAt = g.a, lowest = 200, lowestAt = g.a, falling = false;
    for (let f = g.a; f <= g.b; f++) {
      const v = sm[f];
      if (!falling) {
        if (v > pk) { pk = v; pkAt = f; }
        if (v < pk - SPLIT_DIP) { falling = true; lowest = v; lowestAt = f; }
      } else {
        if (v < lowest) { lowest = v; lowestAt = f; }
        if (v > lowest + SPLIT_DIP) {
          if (lowestAt - start >= MIN_NUC && g.b - lowestAt >= MIN_NUC) { nuc.push({ a: start, b: lowestAt - 1, dip: pk - lowest }); start = lowestAt; }
          falling = false; pk = v; pkAt = f;
        }
      }
    }
    nuc.push({ a: start, b: g.b });
    void pkAt;
  }
  for (const u of nuc) {
    u.pk = -200;
    for (let f = u.a; f <= u.b; f++) if (sm[f] > u.pk) u.pk = sm[f];
    u.core = [];
    for (let f = u.a; f <= u.b; f++) if (sm[f] > u.pk - 8) u.core.push(f);
    u.ms = (u.b - u.a + 1) * HOP_MS;
  }

  // ---- pitch, resonances ----
  const f0s = [];
  for (const u of nuc) for (const f of u.core) if (fr.f0[f] > 0) f0s.push(fr.f0[f]);
  m.f0 = f0s.length ? median(f0s) : 0;
  const ceiling = Math.max(5000, Math.min(6000, Math.round((5000 + ((m.f0 || 150) - 130) * 8) / 100) * 100));
  const mask = new Uint8Array(sk.n);
  for (const u of nuc) for (const f of u.core) mask[f] = 1;
  const F = formantTrack(y, sk.n, mask, ceiling);
  const med = (frames, arr, lo, hiLim) => {
    const v = [];
    for (const f of frames) if (arr[f] > lo && arr[f] < hiLim) v.push(arr[f]);
    return v.length >= Math.max(2, frames.length * 0.3) ? median(v) : null;
  };
  const thirds = (core) => {
    if (core.length < 6) return [core, core];
    const t = Math.max(2, Math.round(core.length / 3));
    return [core.slice(0, t), core.slice(core.length - t)];
  };
  // Balance between 1.3-2.25 kHz and 2.35-3.4 kHz. An r-coloured vowel pulls
  // its third resonance down into the lower band and leaves a hole above it;
  // "ee" does the opposite. Needs no peak-picking, so it holds up where the
  // resonance tracker does not.
  const k1 = binOf(1300), k2 = binOf(2250), k3 = binOf(2350), k4 = binOf(3400);
  const balance = (frames) => {
    let lo2 = 0, hi2 = 0;
    for (const f of frames) {
      const row = f * fr.nb;
      for (let k = k1; k <= k2; k++) lo2 += fr.spec[row + k];
      for (let k = k3; k <= k4; k++) hi2 += fr.spec[row + k];
    }
    return 10 * Math.log10((lo2 + 1e-12) / (hi2 + 1e-12));
  };
  const f3all = [];
  for (const u of nuc) for (const f of u.core) if (F.f3[f] > 2000 && F.f3[f] < 4300) f3all.push(F.f3[f]);
  m.f3 = f3all.length >= 4 ? median(f3all) : 0;
  m.f3n = f3all.length;

  // ---- noise description for a frame range ----
  const noise = (a, b) => {
    const out = { ns: 0, vf: 0, gl: 0, br: 0, sil: 0, lv: null, front: null, tilt: null };
    if (b < a) return out;
    const hs = [];
    let top = -200;
    for (let f = a; f <= b; f++) {
      if (lab[f] === 'S') out.sil += HOP_MS;
      else if (lab[f] === 'N') { if (sharp(f)) { out.ns += HOP_MS; hs.push(f); } else out.br += HOP_MS; }
      else if (hiss(f)) { out.vf += HOP_MS; hs.push(f); }
      else out.gl += HOP_MS;
    }
    if (out.ns + out.vf >= 15) {
      for (const f of hs) if (hi[f] > top) top = hi[f];
      const loud = hs.filter((f) => hi[f] > top - 8);
      const acc = new Float64Array(fr.nb);
      for (const f of loud) { const row = f * fr.nb; for (let k = 0; k < fr.nb; k++) acc[k] += fr.spec[row + k]; }
      const bp = (h1, h2) => { let p = 0; for (let k = binOf(h1); k <= binOf(h2); k++) p += acc[k]; return 10 * Math.log10(p + 1e-12); };
      let mx = -200;
      for (const f of hs) if (e[f] > mx) mx = e[f];
      out.lv = mx - peak;
      out.tilt = bp(4000, 11000) - bp(1000, 3000);
      out.front = bp(5500, 11000) - bp(2000, 4500);
    }
    return out;
  };

  const first = nuc[0];
  const last = nuc[nuc.length - 1];
  const ft = { dur: m.durMs, nuc: Math.min(4, nuc.length) };

  const on = noise(A, first.a - 1);
  ft.on_ns = on.ns; ft.on_vf = on.vf; ft.on_gl = on.gl; ft.on_br = on.br;
  ft.on_lv = on.lv; ft.on_front = on.front; ft.on_tilt = on.tilt;

  ft.v1_ms = first.ms;
  const [ca, cb] = thirds(first.core);
  ft.v1_f1a = med(ca, F.f1, 180, 1300); ft.v1_f2a = med(ca, F.f2, 500, 3800);
  ft.v1_f1b = med(cb, F.f1, 180, 1300); ft.v1_f2b = med(cb, F.f2, 500, 3800);
  ft.v1_f3b = med(cb, F.f3, 1200, 4300);
  ft.v1_ra = balance(ca); ft.v1_rb = balance(cb);

  if (nuc.length >= 2) {
    const second = nuc[1];
    const md = noise(first.b + 1, second.a - 1);
    ft.med_ms = (second.a - first.b - 1) * HOP_MS;
    ft.med_sil = md.sil; ft.med_ns = md.ns + md.vf;
    ft.med_lv = md.lv; ft.med_front = md.front;
    let low = 200;
    for (let f = first.b; f <= second.a; f++) if (sm[f] < low) low = sm[f];
    ft.med_dip = Math.min(40, Math.min(first.pk, second.pk) - low);
    ft.vl_ms = last.ms;
    ft.vl_lv = last.pk - sonPeak;
    ft.vl_f1 = med(last.core, F.f1, 180, 1300);
    ft.vl_f2 = med(last.core, F.f2, 500, 3800);
    ft.vl_r = balance(last.core);
  }

  const cd = noise(last.b + 1, B);
  ft.cd_sil = cd.sil; ft.cd_ns = cd.ns + cd.vf; ft.cd_gl = cd.gl; ft.cd_br = cd.br;
  ft.cd_lv = cd.lv; ft.cd_front = cd.front; ft.cd_tilt = cd.tilt;

  m.ft = ft;
  m.ok = true;
  m.print = voicePrint(sk, A, B);
  return m;
}

/**
 * Which groups of numbers does this measurement have? (A letter said as one
 * syllable has no "second vowel", a letter with no hiss has no hiss colour.)
 */
function present(ft) {
  return {
    on: ft.on_lv != null,
    v1: ft.v1_f1a != null && ft.v1_f2a != null && ft.v1_f1b != null && ft.v1_f2b != null,
    f3: ft.v1_f3b != null,
    v2: ft.med_ms != null,
    med: ft.med_lv != null,
    vl: ft.vl_f1 != null && ft.vl_f2 != null,
    cd: ft.cd_lv != null,
  };
}

/**
 * Numbers in comparison units, NaN where a number does not apply. `scale`
 * removes the speaker's vocal-tract size from the resonances (1 = average).
 */
export function vectorise(ft, scale = 1) {
  const has = present(ft);
  return DIMS.map((d) => {
    if (d.when && !has[d.when]) return NaN;
    const v = ft[d.k];
    if (v == null) return NaN;
    if (d.tr === 'log') return Math.log(Math.max(1, v));
    if (d.tr === 'sqrt') return Math.sqrt(Math.max(0, v));
    if (d.tr === 'hz') return Math.log2(v / scale);
    return v;
  });
}

/**
 * Vocal-tract size of the speaker relative to an average adult, from the third
 * resonance across everything they said (it moves far less between vowels than
 * the first two, and scales with the length of the tract).
 */
export function speakerScale(measList) {
  let num = 0, den = 0;
  for (const m of measList) if (m && m.ok && m.f3) { num += Math.log(m.f3) * m.f3n; den += m.f3n; }
  if (den < 12) return 1;
  return Math.max(0.82, Math.min(1.3, Math.exp(num / den) / 2750));
}

/**
 * A drawable summary of the recording: one column per 10 ms with loudness
 * (0..1) and brightness (0 = dark vowel-like sound, 1 = bright hiss).
 */
function voicePrint(sk, a, b) {
  const cols = [];
  const fr = sk.fr;
  const k1 = binOf(300), k2 = binOf(10000);
  for (let f = a; f <= b; f += 2) {
    const h = Math.max(0, Math.min(1, (sk.e[f] - (sk.peak - 42)) / 42));
    let num = 0, den = 0;
    const row = f * fr.nb;
    for (let k = k1; k <= k2; k++) { const p = fr.spec[row + k]; num += p * k; den += p; }
    const hz = den > 0 ? ((num / den) * SR) / ((fr.nb - 1) * 2) : 300;
    const c = Math.max(0, Math.min(1, Math.log(hz / 400) / Math.log(7000 / 400)));
    cols.push([+h.toFixed(3), +c.toFixed(3)]);
  }
  return cols;
}

/** Compact numeric summary of a play, suitable for sending to a learning backend. */
export function featureVector(meas) {
  const out = {};
  for (const L of LETTERS) {
    const m = meas[L];
    if (!m || !m.ok) continue;
    const o = { f0: Math.round(m.f0), f3: Math.round(m.f3), f3n: m.f3n, snr: Math.round(m.snr) };
    for (const d of DIMS) {
      const v = m.ft[d.k];
      if (v != null) o[d.k] = Math.round(v * 10) / 10;
    }
    out[L] = o;
  }
  return out;
}
