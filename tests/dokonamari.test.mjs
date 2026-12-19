// Tests for the "dokonamari" letter-reading engine (public/dokonamari/js).
// They synthesise simple speech-like signals (buzzy vowels, hiss, silence), so
// no audio files are needed and the results are deterministic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resample, SR } from '../public/dokonamari/js/dsp.js';
import { skeleton } from '../public/dokonamari/js/segment.js';
import { LETTERS, DIMS, measure, vectorise, speakerScale, featureVector } from '../public/dokonamari/js/analyze.js';
import { MODEL } from '../public/dokonamari/js/model.js';
import {
  infer, verdict, isHit, scoreReadings, readers, GROUPS, READ, COUNTRY_REGION, REGIONS,
} from '../public/dokonamari/js/guess.js';
import { I18N } from '../public/dokonamari/js/i18n.js';

const FS = 48000; // what a phone microphone delivers

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; };
}
const rand = rng(7);

const silence = (ms) => new Float32Array(Math.round((FS * ms) / 1000));

/** White noise run through a resonator at `fc` Hz to colour it. */
function noise(ms, amp, fc) {
  const n = Math.round((FS * ms) / 1000);
  const x = new Float32Array(n);
  let y1 = 0, y2 = 0;
  const r = 0.965;
  const c = 2 * r * Math.cos((2 * Math.PI * fc) / FS);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const y = rand() + c * y1 - r * r * y2;
    y2 = y1; y1 = y;
    x[i] = y;
    peak = Math.max(peak, Math.abs(y));
  }
  const fade = Math.round(FS * 0.008);
  for (let i = 0; i < n; i++) x[i] = (x[i] / peak) * amp * Math.min(1, i / fade, (n - 1 - i) / fade);
  return x;
}
const hiss = (ms, amp = 0.25) => noise(ms, amp, 7000); // "s"
const hush = (ms, amp = 0.25) => noise(ms, amp, 3400); // "sh"

/**
 * A vowel: pulses of a 120 Hz voice sent through three resonators, the way a
 * throat and mouth shape them. `to` gives the resonances at the end (a glide),
 * `dip` an optional loudness dip of that many dB in the middle (two syllables
 * said without a break).
 */
function vowel(ms, from = [700, 1200, 2600], { to = from, amp = 0.5, dip = 0 } = {}) {
  const n = Math.round((FS * ms) / 1000);
  const x = new Float32Array(n);
  const period = Math.round(FS / 120);
  const bw = [90, 110, 170];
  const st = from.map(() => [0, 0]);
  let lp1 = 0, lp2 = 0, peak = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const glide = Math.max(0, Math.min(1, (u - 0.25) / 0.5));
    // Glottal pulses are rounded (they lose their highs); what leaves the lips
    // is the change in flow, which also keeps the signal free of any offset.
    lp1 = 0.94 * lp1 + (i % period === 0 ? 1 : 0);
    const before = lp2;
    lp2 = 0.94 * lp2 + 0.06 * lp1;
    let v = lp2 - before;
    for (let k = 0; k < from.length; k++) {
      const f = from[k] + (to[k] - from[k]) * glide;
      const r = Math.exp((-Math.PI * bw[k]) / FS);
      const c = 2 * r * Math.cos((2 * Math.PI * f) / FS);
      const y = (1 - c + r * r) * v + c * st[k][0] - r * r * st[k][1];
      st[k][1] = st[k][0]; st[k][0] = y;
      v = y;
    }
    x[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  const fade = Math.round(FS * 0.02);
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const hole = dip ? Math.pow(10, (-dip * Math.exp(-(((u - 0.5) / 0.09) ** 2))) / 20) : 1;
    x[i] = (x[i] / peak) * amp * hole * Math.min(1, i / fade, (n - 1 - i) / fade);
  }
  return x;
}

/** Parts in a row, with a little faint room noise around them. */
function said(...parts) {
  const all = [silence(300), ...parts, silence(300)];
  const out = new Float32Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of all) {
    for (let i = 0; i < p.length; i++) out[o + i] = p[i] + rand() * 0.0006;
    o += p.length;
  }
  return out;
}

const m = (letter, x) => measure(letter, x, FS);
const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: ${got} (wanted ${want} ± ${tol})`);

/** A measurement that sits exactly on a reference reading. */
function typical(letter, reading) {
  const ref = MODEL.letters[letter].v[reading];
  assert.ok(ref, `${letter}/${reading} is in the model`);
  const ft = {};
  DIMS.forEach((d, i) => {
    const v = ref.mu[i];
    if (v == null) ft[d.k] = null;
    else if (d.tr === 'log') ft[d.k] = Math.exp(v);
    else if (d.tr === 'sqrt') ft[d.k] = v * v;
    else if (d.tr === 'hz') ft[d.k] = 2 ** v;
    else ft[d.k] = v;
  });
  return { letter, ok: true, f0: 150, f3: 0, f3n: 0, snr: 40, durMs: ft.dur, ft };
}
const session = (readings) => Object.fromEntries(LETTERS.map((L, i) => [L, typical(L, readings[i])]));

test('resample keeps level and removes what would alias', () => {
  const tone = (hz) => Float32Array.from({ length: FS }, (_, i) => Math.sin((2 * Math.PI * hz * i) / FS));
  const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
  const low = resample(tone(1000), FS);
  assert.equal(low.length, SR);
  assert.ok(Math.abs(rms(low) - Math.SQRT1_2) < 0.01, 'a 1 kHz tone keeps its level');
  const high = resample(tone(15000), FS); // above the new Nyquist
  assert.ok(rms(high) < 0.01, 'a 15 kHz tone is filtered out');
});

test('skeleton splits a recording into noise, voiced and silent runs', () => {
  const sk = skeleton(resample(said(hiss(100), vowel(250), silence(80), hiss(100)), FS));
  assert.deepEqual(sk.runs.map((r) => r.t), ['N', 'V', 'S', 'N']);
  const [n1, v, s] = sk.runs;
  near(n1.ms, 100, 25, 'hiss');
  near(v.ms, 250, 30, 'vowel');
  near(s.ms, 80, 30, 'gap');
  assert.ok(n1.tilt > 12, 'a hiss is strongly high-pitched');
});

test('silence, noise without a voice and clipped-off blips are rejected', () => {
  assert.equal(m('A', said(silence(400))).ok, false);
  const onlyNoise = m('C', said(hiss(400)));
  assert.equal(onlyNoise.ok, false);
  assert.equal(onlyNoise.reason, 'novoice');
  const blip = m('A', said(vowel(60)));
  assert.equal(blip.ok, false);
});

test('a plain vowel: one syllable, no noise, resonances where they were put', () => {
  const a = m('A', said(vowel(350, [700, 1200, 2600])));
  assert.equal(a.ok, true);
  assert.equal(a.ft.nuc, 1);
  near(a.durMs, 350, 50, 'length');
  near(a.f0, 120, 8, 'pitch');
  near(a.ft.v1_f1a, 700, 80, 'first resonance');
  near(a.ft.v1_f2a, 1200, 120, 'second resonance');
  assert.equal(a.ft.on_ns, 0);
  assert.equal(a.ft.cd_ns, 0);
  assert.equal(a.ft.med_ms, undefined, 'no second syllable, so no gap to describe');
  const i = m('A', said(vowel(350, [300, 2300, 3000])));
  assert.ok(i.ft.v1_f1a < 420 && i.ft.v1_f2a > 2000, `"ee": ${i.ft.v1_f1a} / ${i.ft.v1_f2a}`);
});

test('a glide ("ei") is seen as movement between the start and end of the vowel', () => {
  const ei = m('A', said(vowel(400, [600, 1800, 2600], { to: [320, 2300, 2900] })));
  assert.equal(ei.ft.nuc, 1);
  assert.ok(ei.ft.v1_f1b < ei.ft.v1_f1a - 120, `first resonance falls: ${ei.ft.v1_f1a} -> ${ei.ft.v1_f1b}`);
  assert.ok(ei.ft.v1_f2b > ei.ft.v1_f2a + 250, `second resonance rises: ${ei.ft.v1_f2a} -> ${ei.ft.v1_f2b}`);
});

test('syllables are counted across gaps and across dips in loudness', () => {
  const gap = m('R', said(vowel(220), silence(90), vowel(200, [500, 1500, 2500])));
  assert.equal(gap.ft.nuc, 2);
  near(gap.ft.med_sil, 90, 30, 'silent gap');
  const dipped = m('R', said(vowel(480, [700, 1200, 2600], { dip: 16 })));
  assert.equal(dipped.ft.nuc, 2, 'a 16 dB dip splits one voiced stretch in two');
  assert.equal(dipped.ft.med_sil, 0);
  const shallow = m('R', said(vowel(480, [700, 1200, 2600], { dip: 3 })));
  assert.equal(shallow.ft.nuc, 1, 'a 3 dB wobble does not');
});

test('noise before and after the vowel is timed and coloured', () => {
  const s = m('C', said(hiss(110), vowel(300, [300, 2300, 3000])));
  near(s.ft.on_ns, 110, 30, 'onset hiss');
  assert.equal(s.ft.cd_ns, 0);
  const sh = m('C', said(hush(110), vowel(300, [300, 2300, 3000])));
  near(sh.ft.on_ns, 110, 30, 'onset hush');
  assert.ok(s.ft.on_front > sh.ft.on_front + 10, `"s" sits further forward than "sh": ${s.ft.on_front} vs ${sh.ft.on_front}`);
  // "eitch": vowel, a stop, then a burst of hush.
  const h = m('H', said(vowel(220, [500, 1900, 2600]), silence(70), hush(130)));
  assert.equal(h.ft.nuc, 1);
  near(h.ft.cd_sil, 70, 30, 'closure');
  near(h.ft.cd_ns, 130, 35, 'release');
  assert.equal(h.ft.on_ns, 0);
});

test('resonances are compared after removing the size of the speaker', () => {
  const ft = m('A', said(vowel(350))).ft;
  const plain = vectorise(ft, 1);
  const small = vectorise(ft, 1.1);
  DIMS.forEach((d, i) => {
    if (Number.isNaN(plain[i])) return;
    if (d.tr === 'hz') near(plain[i] - small[i], Math.log2(1.1), 1e-9, d.k);
    else assert.equal(plain[i], small[i], d.k);
  });
  const withF3 = (f3, f3n) => ({ ok: true, f3, f3n });
  assert.equal(speakerScale([withF3(3300, 5)]), 1, 'too little to go on');
  near(speakerScale([withF3(3025, 20)]), 1.1, 1e-9, 'a shorter vocal tract');
  assert.equal(speakerScale([withF3(5000, 20)]), 1.3, 'clamped');
  assert.equal(speakerScale([null, { ok: false }]), 1);
});

test('every reference reading beats "no idea" for a recording that sits right on it', () => {
  for (const L of LETTERS) {
    for (const v of Object.keys(MODEL.letters[L].v)) {
      const sc = scoreReadings(L, vectorise(typical(L, v).ft));
      assert.ok(sc[v] > 0, `${L}/${v} scores ${sc[v]}`);
      const rank = Object.values(sc).filter((s) => s > sc[v]).length;
      assert.ok(rank < 3, `${L}/${v} is among the three best matches for itself (rank ${rank + 1})`);
    }
  }
});

test('typical readers of each alphabet are placed where they belong', () => {
  const cases = [
    ['jp', ['ee', 'shi', 'eichi', 'jee', 'aaru', 'zetto']],
    ['us', ['ei', 'si', 'eitch', 'jei', 'ar', 'zi']],
    ['gb', ['ei', 'si', 'eitch', 'jei', 'ah', 'zed']],
    ['kr', ['ei', 'ssi', 'eichi', 'jei_ko', 'al', 'jeteu']],
    ['fr', ['a', 'se', 'ashe', 'zhi', 'er_fr', 'zed']],
    ['de', ['a', 'se', 'ha', 'jot', 'er_de', 'tset']],
    ['it', ['a', 'chi', 'akka', 'ilunga', 'erre', 'zeta']],
    ['br', ['a', 'se', 'aga', 'zhota', 'ehi', 'ze']],
    ['ru', ['a', 'tse_ru', 'ash', 'zhi_ru', 'er', 'zet']],
    ['tr', ['a', 'je', 'he', 'zhe', 're', 'ze']],
    ['vn', ['a', 'se', 'hat', 'zi_vi', 'ero', 'zet_vi']],
    ['nl', ['a', 'se', 'ha', 'ye', 'er', 'tset']],
  ];
  for (const [g, readings] of cases) {
    const post = infer(session(readings));
    assert.equal(post.groups[0].g, g, `${g}: got ${post.groups.slice(0, 3).map((x) => `${x.g} ${x.p.toFixed(2)}`).join(', ')}`);
    assert.equal(post.letters, 6);
    LETTERS.forEach((L, i) => {
      // Near-identical readings ("si" / "ssi") may swap places; the heard one
      // must still be a reading this group is known for or the one given.
      const h = post.heard[L];
      assert.ok(h.v === readings[i] || h.next === readings[i] || (READ[L][g][h.v] || 0) > 0, `${g} ${L}: heard ${h.v}`);
    });
  }
  // Spain and Latin America recite alike; either is a fair answer.
  const es = infer(session(['a', 'se', 'atche', 'xota', 'erre', 'seta']));
  assert.ok(['es', 'mx'].includes(es.groups[0].g) && ['es', 'mx'].includes(es.groups[1].g));
});

test('the verdict names a country only when one stands out, and never claims certainty', () => {
  const jp = verdict(infer(session(['ee', 'shi', 'eichi', 'jee', 'aaru', 'zetto'])));
  assert.equal(jp.kind, 'country');
  assert.equal(jp.cc, 'JP');
  assert.ok(jp.p > 0.6 && jp.p <= 0.95, `confidence ${jp.p}`);
  assert.ok(isHit(jp, 'JP') && !isHit(jp, 'KR') && !isHit(jp, ''));
  // An evenly split posterior falls back to the region.
  const split = { groups: [{ g: 'gb', p: 0.3 }, { g: 'au', p: 0.28 }, { g: 'ie', p: 0.22 }, { g: 'fr', p: 0.2 }], regions: [{ r: 'eng', p: 0.8 }, { r: 'eur', p: 0.2 }] };
  const v = verdict(split);
  assert.equal(v.kind, 'region');
  assert.equal(v.region, 'eng');
  assert.ok(isHit(v, 'NZ') && !isHit(v, 'FR'));
});

test('one letter read the foreign way does not overturn the other five', () => {
  // A Japanese reader who says "zee" as taught in English class.
  const post = infer(session(['ee', 'shi', 'eichi', 'jee', 'aaru', 'zi']));
  assert.equal(post.groups[0].g, 'jp');
  // Z alone separates the American and British alphabets in this model.
  const zee = infer(session(['ei', 'si', 'eitch', 'jei', 'ar', 'zi']));
  const zed = infer(session(['ei', 'si', 'eitch', 'jei', 'ar', 'zed']));
  const p = (post2, g) => post2.groups.find((x) => x.g === g).p;
  assert.ok(p(zee, 'us') > 3 * p(zed, 'us'), '"zed" counts heavily against the United States');
});

test('missing letters leave the model with its prior, not a crash', () => {
  const post = infer({});
  assert.equal(post.letters, 0);
  assert.deepEqual(post.heard, {});
  near(post.groups.reduce((s, g) => s + g.p, 0), 1, 1e-9, 'probabilities');
  assert.equal(post.groups[0].g, 'jp', 'the most common player comes first');
  assert.ok(verdict(post));
  const failed = infer({ A: { ok: false, reason: 'noisy' }, Z: typical('Z', 'zetto') });
  assert.equal(failed.letters, 1);
});

test('readers() lists who reads a letter a given way', () => {
  assert.deepEqual(readers('Z', 'zetto'), ['jp']);
  assert.deepEqual(readers('Z', 'zi'), ['us', 'ph']);
  const zed = readers('Z', 'zed');
  for (const g of ['gb', 'au', 'ie', 'ca', 'fr', 'in']) assert.ok(zed.includes(g), `${g} says zed`);
  assert.ok(!zed.includes('us'));
  assert.deepEqual(readers('Z', 'nonsense'), []);
});

test('the summary sent to a backend holds numbers only, no audio', () => {
  const meas = { A: m('A', said(vowel(350))), C: m('C', said(hiss(110), vowel(300, [300, 2300, 3000]))), Z: { ok: false, reason: 'noisy' } };
  const fv = featureVector(meas);
  assert.deepEqual(Object.keys(fv), ['A', 'C']);
  assert.ok(JSON.stringify(fv).length < 2500);
  for (const o of Object.values(fv)) for (const [k, v] of Object.entries(o)) assert.equal(typeof v, 'number', k);
});

test('tables are consistent', () => {
  for (const [g, def] of Object.entries(GROUPS)) {
    assert.ok(REGIONS.includes(def.region), `${g} has a known region`);
    assert.ok(def.countries.includes(def.cc), `${g} lists its own country`);
    for (const cc of def.countries) assert.equal(COUNTRY_REGION[cc], def.region, `${cc} sits in ${def.region}`);
  }
  const claimed = Object.values(GROUPS).flatMap((d) => d.countries);
  assert.equal(new Set(claimed).size, claimed.length, 'no country belongs to two groups');

  assert.deepEqual(MODEL.dims, DIMS.map((d) => d.k));
  assert.deepEqual(Object.keys(MODEL.letters), LETTERS);
  for (const L of LETTERS) {
    const known = Object.keys(MODEL.letters[L].v);
    for (const ref of [MODEL.letters[L].bg, ...Object.values(MODEL.letters[L].v)]) {
      assert.equal(ref.mu.length, DIMS.length);
      ref.sd.forEach((sd, i) => assert.ok(sd == null ? ref.mu[i] == null : sd >= DIMS[i].floor - 1e-9, `${L} ${DIMS[i].k} spread`));
    }
    assert.deepEqual(Object.keys(READ[L]).sort(), Object.keys(GROUPS).sort(), `${L}: every group has a row`);
    const used = new Set();
    for (const [g, cell] of Object.entries(READ[L])) {
      let total = 0;
      for (const [v, share] of Object.entries(cell)) {
        assert.ok(known.includes(v), `${L}/${g}: "${v}" has a reference`);
        used.add(v);
        total += share;
      }
      assert.ok(total > 0.5 && total <= 1 + 1e-9, `${L}/${g} shares add up to ${total}`);
    }
    for (const v of known) {
      assert.ok(used.has(v), `${L}/${v} is read that way by someone`);
      for (const lang of ['ja', 'en']) assert.ok(I18N[lang].reading[L][v], `${L}/${v} has a ${lang} label`);
    }
  }

  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(I18N.en), keys(I18N.ja));
  for (const k of ['reading', 'regions']) assert.deepEqual(keys(I18N.en[k]), keys(I18N.ja[k]), k);
  for (const L of LETTERS) assert.deepEqual(keys(I18N.en.reading[L]), keys(I18N.ja.reading[L]), L);
  assert.deepEqual(keys(I18N.ja.regions), [...REGIONS].sort());
});
