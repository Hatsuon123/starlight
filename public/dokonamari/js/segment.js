// Turns frame tracks into a coarse phonetic skeleton: runs of
//   'V' voiced (vowels, nasals, liquids, voiced consonants)
//   'N' noise  (voiceless frication, aspiration, bursts)
//   'S' silence (pauses and stop closures)
import { frames, bandTrack, centroid, meanSpec, binOf, percentile, smooth, HOP_MS } from './dsp.js';

const VOICE_NCCF = 0.5;

export function skeleton(x16k) {
  const fr = frames(x16k);
  const n = fr.n;
  const e = fr.e;
  const lo = bandTrack(fr, 80, 900);
  const hi = bandTrack(fr, 3500, 11000);
  let peak = -200;
  for (let f = 0; f < n; f++) if (e[f] > peak) peak = e[f];
  const floor = percentile(e, 8);
  // Anything this far above the room noise, or this close to the peak, counts as sound.
  const thr = Math.max(floor + 9, peak - 42);
  const loPeak = Math.max(...lo);

  const lab = new Array(n);
  for (let f = 0; f < n; f++) {
    // Voiced = periodic, or (for creaky / breathy stretches where the pitch
    // tracker stumbles) clearly dominated by low-frequency energy.
    const loud = e[f] > peak - 36 && lo[f] > loPeak - 30;
    const periodic = fr.nccf[f] >= VOICE_NCCF;
    const voiceBar = lo[f] > loPeak - 20 && lo[f] - hi[f] > 12 && fr.nccf[f] >= 0.25;
    // Creaky voice has irregular pulses and fools the pitch tracker entirely,
    // but nothing voiceless carries this much low-frequency energy.
    const creak = lo[f] > loPeak - 12 && lo[f] - hi[f] > 15;
    // Fast pitch glides smear the correlation too; a low band as strong as the
    // strongest vowel frame is voiced whatever the pitch tracker says.
    const strong = lo[f] - hi[f] > 8 && (lo[f] > loPeak - 6 || (lo[f] > loPeak - 9 && fr.nccf[f] >= 0.3));
    lab[f] = loud && (periodic || voiceBar || creak || strong) ? 'V' : e[f] > thr ? 'N' : 'S';
  }
  // Remove one- and two-frame flickers.
  for (let pass = 0; pass < 2; pass++) {
    for (let f = 1; f < n - 1; f++) {
      if (lab[f] !== lab[f - 1] && lab[f - 1] === lab[f + 1]) lab[f] = lab[f - 1];
    }
    for (let f = 1; f < n - 2; f++) {
      if (lab[f] === lab[f + 1] && lab[f] !== lab[f - 1] && lab[f - 1] === lab[f + 2]) { lab[f] = lab[f - 1]; lab[f + 1] = lab[f - 1]; }
    }
  }
  const collect = () => {
    const out = [];
    for (let f = 0; f < n; ) {
      let g = f;
      while (g + 1 < n && lab[g + 1] === lab[f]) g++;
      out.push({ t: lab[f], a: f, b: g });
      f = g + 1;
    }
    return out;
  };
  let runs = collect();
  // The low-frequency shortcuts above must not turn a rumble, a bump or plain
  // noise into a "vowel": a voiced run has to contain genuinely periodic
  // frames. A one- or two-frame wisp of noise beside a pause is just the
  // sound fading, so it joins the pause.
  let relabelled = false;
  runs.forEach((r, i) => {
    if (r.t === 'V') {
      let periodic = 0, lowHeavy = 0;
      const len = r.b - r.a + 1;
      for (let f = r.a; f <= r.b; f++) { if (fr.nccf[f] >= VOICE_NCCF) periodic++; lowHeavy += lo[f] - hi[f]; }
      // Very low or creaky voices are barely periodic, but they are always
      // far heavier in the lows than hiss is, so that also counts as voice.
      const hasPitch = periodic >= 3 && periodic >= 0.12 * len;
      if (!hasPitch && lowHeavy / len < 10) { for (let f = r.a; f <= r.b; f++) lab[f] = 'N'; relabelled = true; }
    } else if (r.t === 'N' && r.b - r.a < 2) {
      const beside = (runs[i - 1] && runs[i - 1].t === 'S') || (runs[i + 1] && runs[i + 1].t === 'S');
      let mx = -200;
      for (let f = r.a; f <= r.b; f++) if (e[f] > mx) mx = e[f];
      if (beside && mx < peak - 25) { for (let f = r.a; f <= r.b; f++) lab[f] = 'S'; relabelled = true; }
    }
  });
  if (relabelled) runs = collect();
  // Trim leading / trailing silence.
  while (runs.length && runs[0].t === 'S') runs.shift();
  while (runs.length && runs[runs.length - 1].t === 'S') runs.pop();
  // Trailing faint noise (breath, room tail) is not part of the word.
  while (runs.length > 1) {
    const r = runs[runs.length - 1];
    let mx = -200;
    for (let f = r.a; f <= r.b; f++) if (e[f] > mx) mx = e[f];
    if (r.t === 'N' && mx < peak - 34) { runs.pop(); while (runs.length && runs[runs.length - 1].t === 'S') runs.pop(); } else break;
  }

  const stats = (r) => {
    r.ms = (r.b - r.a + 1) * HOP_MS;
    let mx = -200, mh = -200, sum = 0;
    for (let f = r.a; f <= r.b; f++) { if (e[f] > mx) mx = e[f]; if (hi[f] > mh) mh = hi[f]; sum += e[f]; }
    r.level = mx - peak; // loudest frame, dB re. word peak
    r.mean = sum / (r.b - r.a + 1) - peak;
    r.hi = mh - peak; // loudest 3.5-11 kHz frame, dB re. word peak
    if (r.t === 'N') {
      // Centroid over the louder half of the run.
      const lv = [];
      for (let f = r.a; f <= r.b; f++) lv.push(e[f]);
      const cut = percentile(lv, 50);
      let a = r.a, b = r.b;
      while (a < b && e[a] < cut) a++;
      while (b > a && e[b] < cut) b--;
      r.cent = centroid(fr, a, b, 1000, 11000);
      // Spectral shape of the frication (dB differences between bands):
      //   tilt  = 4-11 kHz vs 1-3 kHz     -> sibilants are strongly high-heavy, th/f are flat
      //   front = 5.5-11 kHz vs 2-4.5 kHz -> "s" is higher-pitched than "sh"
      const ms = meanSpec(fr, a, b);
      const bp = (h1, h2) => { let p = 0; for (let k = binOf(h1); k <= binOf(h2); k++) p += ms[k]; return 10 * Math.log10(p + 1e-12); };
      r.tilt = bp(4000, 11000) - bp(1000, 3000);
      r.front = bp(5500, 11000) - bp(2000, 4500);
    }
    return r;
  };
  runs.forEach(stats);

  // A short, vowel-coloured "noise" patch between two voiced runs is a glitch
  // in the voice (creak, a pitch jump), not a consonant: real voiceless
  // consonants are either silent or hiss-coloured. Stitch such runs together.
  for (let i = 1; i < runs.length - 1; i++) {
    const r = runs[i];
    if (r.t === 'N' && runs[i - 1].t === 'V' && runs[i + 1].t === 'V' && r.ms <= 40 && r.tilt < 0 && r.level > -24) {
      const merged = stats({ t: 'V', a: runs[i - 1].a, b: runs[i + 1].b });
      runs.splice(i - 1, 3, merged);
      i = Math.max(0, i - 2);
    }
  }
  return { fr, runs, peak, floor, thr, lab, lo, hi, e, n };
}

/** Sonority peaks inside a voiced run: local maxima of the smoothed level
 *  separated by a dip of at least `dip` dB. */
export function nuclei(sk, run, dip = 5) {
  const t = smooth(sk.e.subarray(run.a, run.b + 1), 5);
  const peaks = [];
  let lastPeak = -1, lastPeakVal = -200, minSince = 200, rising = true;
  for (let i = 0; i < t.length; i++) {
    const v = t[i];
    if (rising) {
      if (v > lastPeakVal) { lastPeakVal = v; lastPeak = i; }
      if (v < lastPeakVal - dip) { peaks.push({ i: lastPeak + run.a, v: lastPeakVal - sk.peak }); rising = false; minSince = v; }
    } else {
      if (v < minSince) minSince = v;
      if (v > minSince + dip) { rising = true; lastPeakVal = v; lastPeak = i; }
    }
  }
  if (rising && lastPeak >= 0) peaks.push({ i: lastPeak + run.a, v: lastPeakVal - sk.peak });
  return peaks.filter((p) => p.v > -22);
}

export function describe(sk) {
  return sk.runs.map((r) => {
    if (r.t === 'V') return `V${Math.round(r.ms)}(${nuclei(sk, r).length})`;
    if (r.t === 'N') return `N${Math.round(r.ms)}[${Math.round(r.level)}/${Math.round(r.hi)} t${Math.round(r.tilt)} f${Math.round(r.front)}]`;
    return `_${Math.round(r.ms)}`;
  }).join(' ');
}

/**
 * Deepest dip in loudness inside a voiced run, measured against the lower of
 * the two peaks around it. Two syllables with a tap or a nasal between them
 * ("su-ree") leave a dip in the middle; a single vowel does not.
 */
export function valley(sk, run) {
  const t = smooth(sk.e.subarray(run.a, run.b + 1), 5);
  let depth = 0, pos = 0;
  for (let i = 4; i < t.length - 4; i++) {
    let l = -200, r = -200;
    for (let j = 0; j < i; j++) if (t[j] > l) l = t[j];
    for (let j = i + 1; j < t.length; j++) if (t[j] > r) r = t[j];
    const d = Math.min(l, r) - t[i];
    if (d > depth) { depth = d; pos = i / t.length; }
  }
  return { depth, pos };
}
