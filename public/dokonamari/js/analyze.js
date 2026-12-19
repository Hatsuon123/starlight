// Per-word measurements, and the "tells" (pronunciation habits) derived from them.
//
// The player reads seven words. Each word is recorded separately, so every
// analyser knows which sounds to expect and only has to measure how they were
// produced. Wherever possible a sound is compared with the same speaker's own
// reference sound (e.g. the "th" of "three" against their "s" in "seven"), which
// cancels out microphone and voice differences.

import { resample, binOf, smooth, percentile, SR, HOP_MS } from './dsp.js';
import { skeleton, valley } from './segment.js';

export const WORDS = ['three', 'four', 'six', 'seven', 'eight', 'ten', 'water'];

const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const MIN_VOWEL_MS = 45;

/** Measure one recorded word. `x` is mono PCM at `sr` Hz. */
export function measure(word, x, sr) {
  const y = sr === SR ? x : resample(x, sr, SR);
  const sk = skeleton(y);
  const V = sk.runs.filter((r) => r.t === 'V' && r.ms >= MIN_VOWEL_MS);
  const m = { word, ok: false, sk };
  if (!V.length) { m.reason = 'novoice'; return m; }
  const first = sk.runs[0];
  const last = sk.runs[sk.runs.length - 1];
  m.durMs = (last.b - first.a + 1) * HOP_MS;
  m.snr = sk.peak - sk.floor;
  if (m.snr < 22) { m.reason = 'noisy'; return m; }
  if (m.durMs < 120) { m.reason = 'short'; return m; }
  if (m.durMs > 2600) { m.reason = 'long'; return m; }
  m.ok = true;
  m.voicedRuns = V.length;
  m.voicedMs = V.reduce((s, r) => s + r.ms, 0);

  // Everything before the first vowel: the word-initial consonant.
  const vi = sk.runs.indexOf(V[0]);
  const pre = sk.runs.slice(0, vi).filter((r) => r.t === 'N');
  m.preMs = pre.length ? (V[0].a - pre[0].a) * HOP_MS : 0;
  m.onset = pre.length ? pre.reduce((a, b) => (b.ms > a.ms ? b : a)) : null;

  // Median pitch of the voiced part (used only for the voice-print drawing).
  const f0 = [];
  for (const r of V) for (let f = r.a; f <= r.b; f++) if (sk.fr.f0[f] > 0) f0.push(sk.fr.f0[f]);
  f0.sort((a, b) => a - b);
  m.f0 = f0.length ? f0[f0.length >> 1] : 0;

  m.print = voicePrint(sk, first.a, last.b);

  if (word === 'three') {
    // "su-ree": an inserted vowel leaves a dip in the middle of the voiced part
    // (natives only dip, if at all, right at the start, during the r).
    const main = V.reduce((a, b) => (b.ms > a.ms ? b : a));
    const v = valley(sk, main);
    m.valley = v.depth;
    m.valleyPos = v.pos;
    m.split = V.length >= 2 || (v.depth >= 4.5 && v.pos >= 0.2 && v.pos <= 0.7);
  }
  if (word === 'six' || word === 'eight') {
    // Vowels after the one the word should have ("sikkusu", "eito"). A real
    // added vowel is long and loud; a breathy consonant release is neither.
    m.extraVowels = V.slice(1).filter((r) => r.ms >= 60 && r.level > -18).length;
  }
  if (word === 'four') {
    m.rhoticRise = rhoticRise(sk, V);
  }
  if (word === 'water') {
    // Between the two syllables: does voicing stop (a real "t") or carry on (a flap)?
    const a = sk.runs.indexOf(V[0]);
    const b = sk.runs.indexOf(V[V.length - 1]);
    let gap = 0;
    for (let i = a + 1; i < b; i++) if (sk.runs[i].t !== 'V') gap += sk.runs[i].ms;
    m.medialGapMs = gap;
    m.spanMs = (V[V.length - 1].b - V[0].a + 1) * HOP_MS;
  }
  return m;
}

/**
 * A drawable summary of the word: one column per 10 ms with loudness (0..1)
 * and brightness (0 = dark vowel-like sound, 1 = bright hiss).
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

/**
 * R-colouring pulls the 2nd and 3rd resonances together around 1.1-1.9 kHz and
 * empties the 2.1-3.4 kHz region. We track that balance through the vowel of
 * "four": it climbs steeply for a pronounced /r/ and stays flat for "foh".
 * Returns the climb in dB (late part of the vowel against its early part).
 */
function rhoticRise(sk, V) {
  const a = V[0].a;
  const b = V[V.length - 1].b;
  const n = b - a + 1;
  if (n < 20) return null;
  const fr = sk.fr;
  const k1 = binOf(1100), k2 = binOf(1900), k3 = binOf(2100), k4 = binOf(3400);
  const R = new Float32Array(n);
  for (let f = a; f <= b; f++) {
    const row = f * fr.nb;
    let lo = 0, hi = 0;
    for (let k = k1; k <= k2; k++) lo += fr.spec[row + k];
    for (let k = k3; k <= k4; k++) hi += fr.spec[row + k];
    R[f - a] = 10 * Math.log10((lo + 1e-12) / (hi + 1e-12));
  }
  const Rs = smooth(R, 7);
  const early = [], late = [];
  for (let i = 0; i < n; i++) {
    if (sk.e[a + i] < sk.peak - 22) continue; // skip the fading tail
    const pos = i / n;
    if (pos < 0.4) early.push(Rs[i]);
    else if (pos >= 0.5) late.push(Rs[i]);
  }
  if (early.length < 3 || late.length < 3) return null;
  return percentile(late, 85) - percentile(early, 50);
}

/**
 * Turn the seven measurements into tells. Each tell is a probability
 * distribution over a few named outcomes, so an unclear measurement simply
 * carries little weight. `meas` maps word -> measure() result (missing or
 * failed words are fine).
 */
export function tells(meas) {
  const t = {};
  const ok = (w) => meas[w] && meas[w].ok;
  const sRef = ok('seven') ? meas.seven.onset : null;
  // Soft consonant noises (th, f, the puff after t) drown in room noise long
  // before vowels do. With a noisy recording those tells are pulled towards
  // "can't say" instead of being trusted.
  const trust = (w) => Math.max(0, Math.min(1, (meas[w].snr - 22) / 14));
  const soften = (dist, w) => {
    const keys = Object.keys(dist);
    for (const k of keys) dist[k] = w * dist[k] + (1 - w) / keys.length;
    return dist;
  };

  // 1. "th" in three: breathy th, hissing s, or a stop.
  if (ok('three')) {
    const o = meas.three.onset;
    let pS, pT;
    if (!o || o.ms < 20) {
      // Hardly any friction before the vowel: a stop ("tree"), or a th too soft to hear.
      pS = 0.04; pT = 0.5;
    } else {
      const dTilt = sRef ? o.tilt - sRef.tilt : -8;
      pS = sigmoid((dTilt + 8) / 4 + (o.tilt - 11) / 10);
      pT = o.ms < 30 ? 0.3 : 0.04;
    }
    const rest = 1 - pT;
    t.th = soften({ th: rest * (1 - pS), s: rest * pS, t: pT }, trust('three'));
  }

  // 2. "s" in six: does it slide to "sh" compared with the s of seven?
  if (ok('six') && sRef && meas.six.onset && meas.six.onset.ms >= 30 && sRef.ms >= 30) {
    const ratio = meas.six.onset.cent / sRef.cent;
    const p = sigmoid((0.86 - ratio) / 0.035);
    t.sh = { sh: p, s: 1 - p };
    t.sh.ratio = ratio;
  }

  // 3. Extra vowels after consonants (six -> sikkusu, eight -> eito, three -> suree).
  {
    let n = 0, seen = 0;
    if (ok('six')) { seen++; if (meas.six.extraVowels >= 1) n++; }
    if (ok('eight')) { seen++; if (meas.eight.extraVowels >= 1) n++; }
    if (ok('three')) { seen++; if (meas.three.split) n++; }
    if (seen >= 2) {
      const e = 0.06; // measurement slack
      t.ep = { none: n === 0 ? 1 - e : e / 2, some: n === 1 ? 1 - e : e / 2, many: n >= 2 ? 1 - e : e / 2 };
      t.ep.count = n;
    }
  }

  // 4. Puff of air after the t of ten (voice onset time).
  if (ok('ten')) {
    const vot = meas.ten.preMs;
    const p = sigmoid((36 - vot) / 7);
    t.vot = soften({ short: p, long: 1 - p }, trust('ten'));
    t.vot.ms = vot;
  }

  // 5. Is the r of four pronounced?
  if (ok('four') && meas.four.rhoticRise != null) {
    const p = sigmoid((meas.four.rhoticRise - 17) / 4);
    t.rh = { r: p, none: 1 - p };
    t.rh.rise = meas.four.rhoticRise;
  }

  // 6. The f of four: a firm lip-teeth f, or a soft "fo/ho" (or a p-like pop).
  if (ok('four')) {
    const o = meas.four.onset;
    const p = !o ? 0.9 : sigmoid(Math.max((45 - o.ms) / 10, (-3 - o.tilt) / 3));
    t.f = soften({ weak: p, firm: 1 - p }, trust('four'));
  }

  // 7. The t of water: flapped ("wadder") or a clear t.
  if (ok('water') && meas.water.spanMs >= 220) {
    const p = sigmoid((22 - meas.water.medialGapMs) / 6);
    t.flap = { flap: p, t: 1 - p };
    t.flap.gapMs = meas.water.medialGapMs;
  }
  return t;
}

/** Compact numeric summary of a play, suitable for sending to a learning backend. */
export function featureVector(meas, tl) {
  const out = {};
  for (const w of WORDS) {
    const m = meas[w];
    if (!m || !m.ok) continue;
    out[w] = {
      dur: Math.round(m.durMs), pre: Math.round(m.preMs), runs: m.voicedRuns, f0: Math.round(m.f0),
      on: m.onset ? [Math.round(m.onset.ms), +m.onset.level.toFixed(1), +m.onset.tilt.toFixed(1), +m.onset.front.toFixed(1), Math.round(m.onset.cent)] : null,
    };
    if (m.rhoticRise != null) out[w].rise = +m.rhoticRise.toFixed(1);
    if (m.medialGapMs != null) out[w].gap = Math.round(m.medialGapMs);
    if (m.extraVowels != null) out[w].xv = m.extraVowels;
    if (m.valley != null) out[w].val = [+m.valley.toFixed(1), +m.valleyPos.toFixed(2)];
  }
  const tv = {};
  for (const k of Object.keys(tl)) {
    tv[k] = {};
    for (const [name, v] of Object.entries(tl[k])) if (typeof v === 'number') tv[k][name] = +v.toFixed(3);
  }
  return { words: out, tells: tv };
}
