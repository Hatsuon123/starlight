// Tests for the "dokonamari" accent-guessing engine (public/dokonamari/js).
// They synthesise simple speech-like signals (buzzy vowels, hiss, silence), so
// no audio files are needed and the results are deterministic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resample, SR } from '../public/dokonamari/js/dsp.js';
import { skeleton } from '../public/dokonamari/js/segment.js';
import { measure, tells, featureVector } from '../public/dokonamari/js/analyze.js';
import { infer, verdict, modelGuess, isHit, GROUPS, COUNTRY_REGION, REGIONS } from '../public/dokonamari/js/guess.js';
import { I18N } from '../public/dokonamari/js/i18n.js';

const FS = 48000; // what a phone microphone delivers

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; };
}
const rand = rng(7);

const silence = (ms) => new Float32Array(Math.round((FS * ms) / 1000));

/** White noise, optionally run through a resonator at `fc` Hz to colour it. */
function noise(ms, amp, fc = 0) {
  const n = Math.round((FS * ms) / 1000);
  const x = new Float32Array(n);
  let y1 = 0, y2 = 0;
  const r = 0.965; // narrow enough that the hiss is as high-pitched as a real s
  const c = 2 * r * Math.cos((2 * Math.PI * fc) / FS);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    let v = rand();
    if (fc) { const y = v + c * y1 - r * r * y2; y2 = y1; y1 = y; v = y; }
    x[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  const fade = Math.round(FS * 0.008);
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / fade, (n - 1 - i) / fade);
    x[i] = (x[i] / peak) * amp * env;
  }
  return x;
}
const hiss = (ms, amp = 0.25) => noise(ms, amp, 7000); // "s"
const hush = (ms, amp = 0.25) => noise(ms, amp, 3400); // "sh"
const breath = (ms, amp = 0.04) => noise(ms, amp); // "th", "f", aspiration

/**
 * A buzzy vowel: harmonics of a 120 Hz voice shaped by three resonances.
 * `to` gives the resonances at the end of the vowel (for glides such as an r).
 */
function vowel(ms, from = [600, 1000, 2600], to = from, amp = 0.5) {
  const n = Math.round((FS * ms) / 1000);
  const x = new Float32Array(n);
  const f0 = 120;
  const gain = (hz, F) => F.reduce((s, f, i) => s + Math.exp(-(((hz - f) / 130) ** 2)) / (1 + i * 0.6), 0.02 * Math.exp(-hz / 1500));
  const fade = Math.round(FS * 0.02);
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const F = from.map((f, k) => f + (to[k] - f) * Math.max(0, Math.min(1, (u - 0.3) / 0.5)));
    let v = 0;
    for (let h = 1; h * f0 < 5000; h++) v += gain(h * f0, F) * Math.sin((2 * Math.PI * h * f0 * i) / FS);
    x[i] = v * amp * Math.min(1, i / fade, (n - 1 - i) / fade);
  }
  return x;
}

function word(...parts) {
  const all = [silence(300), ...parts, silence(300)];
  const out = new Float32Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of all) {
    for (let i = 0; i < p.length; i++) out[o + i] = p[i] + rand() * 0.0006; // faint room noise
    o += p.length;
  }
  return out;
}

const m = (w, x) => measure(w, x, FS);

// A native-like speaker and a katakana-style speaker, word by word.
function nativeRound({ rhotic }) {
  return {
    three: m('three', word(breath(80), vowel(300, [350, 1500, 2000], [300, 2300, 3000]))),
    four: m('four', word(breath(95), rhotic ? vowel(300, [550, 900, 2700], [500, 1300, 1700]) : vowel(300, [550, 900, 2700]))),
    six: m('six', word(hiss(100), vowel(120, [400, 2000, 2700]), silence(50), hiss(180, 0.2))),
    seven: m('seven', word(hiss(100), vowel(330, [550, 1800, 2600]))),
    eight: m('eight', word(vowel(200, [450, 2100, 2800]), silence(60), breath(60, 0.08))),
    ten: m('ten', word(breath(65, 0.08), vowel(330, [550, 1800, 2600]))),
    water: rhotic
      ? m('water', word(vowel(440, [600, 1000, 2600], [500, 1300, 1700])))
      : m('water', word(vowel(220, [550, 900, 2600]), silence(40), breath(55, 0.1), vowel(170, [550, 1400, 2500]))),
  };
}
function katakanaRound() {
  return {
    three: m('three', word(hiss(110), vowel(110, [350, 1300, 2400], [350, 1300, 2400], 0.3), silence(0), vowel(260, [300, 2300, 3000]))),
    four: m('four', word(vowel(380, [500, 850, 2600]))),
    six: m('six', word(hush(100), vowel(110, [350, 2200, 2900]), silence(140), breath(20, 0.1), vowel(90, [350, 1300, 2400]), hiss(120, 0.2))),
    seven: m('seven', word(hiss(95), vowel(420, [500, 1800, 2500]))),
    eight: m('eight', word(vowel(200, [450, 2100, 2800]), silence(70), breath(15, 0.1), vowel(150, [500, 900, 2500]))),
    ten: m('ten', word(breath(12, 0.1), vowel(350, [500, 1800, 2500]))),
    water: m('water', word(vowel(230, [500, 850, 2600]), silence(60), breath(15, 0.1), vowel(170, [750, 1250, 2600]))),
  };
}

test('resample keeps level and removes what would alias', () => {
  const tone = (hz) => Float32Array.from({ length: FS }, (_, i) => Math.sin((2 * Math.PI * hz * i) / FS));
  const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
  const low = resample(tone(1000), FS);
  assert.equal(low.length, SR);
  assert.ok(Math.abs(rms(low) - Math.SQRT1_2) < 0.01, 'a 1 kHz tone keeps its level');
  const high = resample(tone(15000), FS); // above the new Nyquist
  assert.ok(rms(high) < 0.01, 'a 15 kHz tone is filtered out');
});

test('skeleton splits a word into noise, voiced and silent runs', () => {
  const sk = skeleton(resample(word(hiss(100), vowel(250), silence(80), hiss(100)), FS));
  assert.deepEqual(sk.runs.map((r) => r.t), ['N', 'V', 'S', 'N']);
  const [n1, v, s] = sk.runs;
  assert.ok(Math.abs(n1.ms - 100) <= 25, `hiss ${n1.ms} ms`);
  assert.ok(Math.abs(v.ms - 250) <= 30, `vowel ${v.ms} ms`);
  assert.ok(Math.abs(s.ms - 80) <= 30, `gap ${s.ms} ms`);
  assert.ok(n1.tilt > 12, 'a hiss is strongly high-pitched');
});

test('silence and noise-only recordings are rejected', () => {
  assert.equal(m('ten', word(silence(400))).ok, false);
  const onlyNoise = m('ten', word(breath(400, 0.2)));
  assert.equal(onlyNoise.ok, false);
  assert.equal(onlyNoise.reason, 'novoice');
});

test('th: breathy th versus a hissed s', () => {
  const seven = m('seven', word(hiss(100), vowel(330)));
  const th = tells({ seven, three: m('three', word(breath(80), vowel(300))) }).th;
  assert.ok(th.th > 0.8, `th ${th.th}`);
  const s = tells({ seven, three: m('three', word(hiss(100), vowel(300))) }).th;
  assert.ok(s.s > 0.8, `s ${s.s}`);
});

test('six: "s" versus "sh" is judged against the speaker\'s own s', () => {
  const seven = m('seven', word(hiss(100), vowel(330)));
  const s = tells({ seven, six: m('six', word(hiss(100), vowel(120), silence(50), hiss(150))) }).sh;
  assert.ok(s.s > 0.8, `s ${s.s}`);
  const sh = tells({ seven, six: m('six', word(hush(100), vowel(120), silence(50), hiss(150))) }).sh;
  assert.ok(sh.sh > 0.8, `sh ${sh.sh}`);
});

test('ten: puff of air after the t', () => {
  const long = tells({ ten: m('ten', word(breath(70, 0.08), vowel(300))) }).vot;
  assert.ok(long.long > 0.9 && Math.abs(long.ms - 70) <= 20, JSON.stringify(long));
  const short = tells({ ten: m('ten', word(breath(12, 0.08), vowel(300))) }).vot;
  assert.ok(short.short > 0.9, JSON.stringify(short));
});

test('eight / six: an added vowel after the consonant is counted', () => {
  assert.equal(m('eight', word(vowel(200), silence(60), breath(60, 0.08))).extraVowels, 0);
  assert.equal(m('eight', word(vowel(200), silence(70), breath(15, 0.1), vowel(150))).extraVowels, 1);
  // A short, weak voiced release is not a vowel.
  assert.equal(m('eight', word(vowel(200), silence(60), breath(40, 0.08), vowel(40, undefined, undefined, 0.05))).extraVowels, 0);
});

test('four: a pronounced r is heard as a rise, a plain "foh" is not', () => {
  const r = tells({ four: m('four', word(breath(95), vowel(300, [550, 900, 2700], [500, 1300, 1700]))) }).rh;
  assert.ok(r.r > 0.8, JSON.stringify(r));
  const none = tells({ four: m('four', word(breath(95), vowel(300, [550, 900, 2700]))) }).rh;
  assert.ok(none.none > 0.8, JSON.stringify(none));
});

test('water: flapped t keeps the voice going, a clear t stops it', () => {
  const flap = tells({ water: m('water', word(vowel(440))) }).flap;
  assert.ok(flap.flap > 0.9, JSON.stringify(flap));
  const t = tells({ water: m('water', word(vowel(220), silence(50), breath(40, 0.1), vowel(170))) }).flap;
  assert.ok(t.t > 0.9, JSON.stringify(t));
});

test('a full round: American, British and katakana-style speakers', () => {
  const us = tells(nativeRound({ rhotic: true }));
  const gb = tells(nativeRound({ rhotic: false }));
  const jp = tells(katakanaRound());
  assert.equal(infer(us).groups[0].g, 'us');
  assert.equal(infer(gb).groups[0].g, 'gb');
  assert.equal(infer(jp).groups[0].g, 'jp');
  const v = verdict(infer(jp));
  assert.equal(v.kind, 'country');
  assert.equal(v.cc, 'JP');
  assert.ok(v.p <= 0.95, 'confidence is capped');
  assert.ok(isHit(v, 'JP') && !isHit(v, 'KR'));
  // Bonus guess: only made when there is something to go on.
  assert.equal(modelGuess(us).model, 'us');
  assert.equal(modelGuess(gb).model, 'gb');
  assert.equal(modelGuess(jp, 4), null);
});

test('missing words leave the model with its prior, not a crash', () => {
  const t = tells({});
  assert.deepEqual(Object.keys(t), []);
  const post = infer(t);
  const total = post.groups.reduce((s, g) => s + g.p, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
  assert.ok(verdict(post));
});

test('noisy recordings soften the fragile tells', () => {
  const clean = tells({ ten: m('ten', word(breath(12, 0.08), vowel(300))) }).vot;
  const ten = m('ten', word(breath(12, 0.08), vowel(300)));
  ten.snr = 24; // barely above the rejection limit
  const noisy = tells({ ten }).vot;
  assert.ok(noisy.short < clean.short && noisy.short > 0.5);
});

test('the summary sent to a backend holds numbers only, no audio', () => {
  const round = katakanaRound();
  const fv = featureVector(round, tells(round));
  const json = JSON.stringify(fv);
  assert.ok(json.length < 4000, `summary is small (${json.length} bytes)`);
  assert.ok(!('print' in fv.words.three) && !('sk' in fv.words.three));
});

test('tables are consistent', () => {
  for (const [g, def] of Object.entries(GROUPS)) {
    assert.ok(REGIONS.includes(def.region), `${g} has a known region`);
    assert.ok(def.countries.includes(def.cc), `${g} lists its own country`);
    for (const cc of def.countries) assert.equal(COUNTRY_REGION[cc], def.region, `${cc} sits in ${def.region}`);
  }
  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(I18N.en), keys(I18N.ja));
  for (const k of ['tell', 'tellShort', 'regions', 'gloss']) assert.deepEqual(keys(I18N.en[k]), keys(I18N.ja[k]), k);
  assert.deepEqual(keys(I18N.ja.regions), [...REGIONS].sort());
});
