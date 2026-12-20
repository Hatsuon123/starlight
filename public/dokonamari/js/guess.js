// From measurements to a guess about where the speaker grew up.
//
// Two steps. First, each recorded letter is compared with reference readings
// ("zee", "zed", "zetto", "tsett" ...): model.js holds, for every reading, the
// typical value and spread of each measured number. Second, a table says how
// people from each place usually read each letter, and the evidence from the
// six letters is combined.
//
// The reference readings were fitted to synthetic voices and the table below
// is written from general knowledge of how the alphabet is recited in each
// language. Both are only the starting point. Once players have said where
// they are from (see learn.js), their recordings pull the reference readings
// towards how real people sound, and the table towards how each country
// really reads each letter; that evidence takes over as it grows.

import { LETTERS, DIMS, vectorise, speakerScale } from './analyze.js';
import { MODEL } from './model.js';

// Regions used for the fallback question when no single group stands out.
export const REGIONS = ['eng', 'eas', 'sea', 'sas', 'eur', 'lat', 'mea'];

// Groups of speakers who recite the alphabet alike. `cc` is the country shown
// for the guess; `countries` lists every country whose answer counts as a hit.
export const GROUPS = {
  us: { cc: 'US', region: 'eng', prior: 7, countries: ['US'] },
  ca: { cc: 'CA', region: 'eng', prior: 1.5, countries: ['CA'] },
  gb: { cc: 'GB', region: 'eng', prior: 4, countries: ['GB'] },
  ie: { cc: 'IE', region: 'eng', prior: 1, countries: ['IE'] },
  au: { cc: 'AU', region: 'eng', prior: 2, countries: ['AU', 'NZ'] },
  jp: { cc: 'JP', region: 'eas', prior: 16, countries: ['JP'] },
  kr: { cc: 'KR', region: 'eas', prior: 5, countries: ['KR'] },
  cn: { cc: 'CN', region: 'eas', prior: 5, countries: ['CN', 'TW', 'HK'] },
  vn: { cc: 'VN', region: 'sea', prior: 3, countries: ['VN'] },
  ph: { cc: 'PH', region: 'sea', prior: 2, countries: ['PH'] },
  in: { cc: 'IN', region: 'sas', prior: 3, countries: ['IN', 'PK', 'BD', 'LK', 'NP'] },
  fr: { cc: 'FR', region: 'eur', prior: 3, countries: ['FR'] },
  de: { cc: 'DE', region: 'eur', prior: 3, countries: ['DE', 'AT', 'CH'] },
  it: { cc: 'IT', region: 'eur', prior: 2.5, countries: ['IT'] },
  es: { cc: 'ES', region: 'eur', prior: 2.5, countries: ['ES'] },
  ru: { cc: 'RU', region: 'eur', prior: 3, countries: ['RU'] },
  nl: { cc: 'NL', region: 'eur', prior: 2, countries: ['NL'] },
  mx: { cc: 'MX', region: 'lat', prior: 3.5, countries: ['MX', 'AR', 'CO', 'CL', 'PE'] },
  br: { cc: 'BR', region: 'lat', prior: 3, countries: ['BR'] },
  ar: { cc: 'SA', region: 'mea', prior: 2, countries: ['SA', 'EG', 'AE'] },
  tr: { cc: 'TR', region: 'mea', prior: 2, countries: ['TR'] },
};

// How each group reads each letter: reading -> share of speakers. Shares in a
// cell need not add up to 1; whatever is left over is spread thinly across
// every other reading (people surprise you).
const ENG = ['us', 'ca', 'gb', 'ie', 'au', 'ph'];
const all = (gs, cell) => Object.fromEntries(gs.map((g) => [g, cell]));
export const READ = {
  A: {
    ...all(ENG, { ei: 0.97 }),
    jp: { ee: 0.65, ei: 0.33 }, kr: { ei: 0.85, ee: 0.13 }, cn: { ei: 0.88, ee: 0.1 }, in: { ei: 0.5, ee: 0.48 },
    ...all(['vn', 'fr', 'de', 'it', 'es', 'ru', 'nl', 'mx', 'br', 'tr'], { a: 0.97 }),
    ar: { ei: 0.68, a: 0.3 },
  },
  C: {
    ...all([...ENG, 'in'], { si: 0.97 }),
    jp: { shi: 0.85, si: 0.08, ssi: 0.05 }, kr: { ssi: 0.7, shi: 0.18, si: 0.1 }, cn: { si: 0.68, se: 0.2, shi: 0.1 },
    ...all(['vn', 'fr', 'nl', 'br', 'de', 'es', 'mx'], { se: 0.97 }),
    ru: { tse_ru: 0.8, se: 0.17 }, it: { chi: 0.97 }, tr: { je: 0.97 }, ar: { si: 0.68, se: 0.3 },
  },
  H: {
    us: { eitch: 0.94, heitch: 0.04 }, ca: { eitch: 0.94, heitch: 0.04 }, ph: { eitch: 0.97 },
    gb: { eitch: 0.8, heitch: 0.18 }, ie: { heitch: 0.8, eitch: 0.18 }, au: { eitch: 0.6, heitch: 0.38 }, in: { eitch: 0.6, heitch: 0.38 },
    jp: { eichi: 0.5, etchi: 0.44, eitch: 0.04 }, kr: { eichi: 0.88, eitch: 0.1 }, cn: { eitch: 0.58, eichi: 0.4 },
    vn: { hat: 0.97 }, fr: { ashe: 0.67, ash: 0.3 }, de: { ha: 0.97 }, nl: { ha: 0.97 },
    it: { akka: 0.97 }, es: { atche: 0.97 }, mx: { atche: 0.97 }, br: { aga: 0.97 },
    ru: { ash: 0.68, ha: 0.2, ashe: 0.1 }, tr: { he: 0.68, ha: 0.2, ash: 0.1 }, ar: { eitch: 0.58, ashe: 0.3, heitch: 0.1 },
  },
  J: {
    ...all([...ENG, 'in'], { jei: 0.97 }),
    jp: { jee: 0.9, jei: 0.04, jei_ko: 0.04 }, kr: { jei_ko: 0.88, jei: 0.1 }, cn: { jei: 0.88, jee: 0.1 },
    vn: { zi_vi: 0.8, jei: 0.17 }, fr: { zhi: 0.97 }, de: { jot: 0.97 }, nl: { ye: 0.97 },
    it: { ilunga: 0.8, jei: 0.17 }, es: { xota: 0.97 }, mx: { xota: 0.97 }, br: { zhota: 0.97 },
    ru: { zhi_ru: 0.5, jot: 0.47 }, tr: { zhe: 0.97 }, ar: { jei: 0.68, zhi: 0.3 },
  },
  R: {
    us: { ar: 0.97 }, ca: { ar: 0.97 }, ie: { ar: 0.9, ah: 0.08 }, gb: { ah: 0.86, ar: 0.12 }, au: { ah: 0.97 },
    ph: { ar: 0.8, ah: 0.18 }, in: { ar: 0.5, ah: 0.48 },
    jp: { aaru: 0.92, ar: 0.03, ah: 0.03 }, kr: { al: 0.88, ar: 0.1 }, cn: { ar: 0.5, ah: 0.3, aaru: 0.18 },
    vn: { ero: 0.97 }, fr: { er_fr: 0.97 }, de: { er_de: 0.97 }, nl: { er: 0.97 },
    it: { erre: 0.97 }, es: { erre: 0.97 }, mx: { erre: 0.97 }, br: { ehi: 0.97 },
    ru: { er: 0.88, erre: 0.1 }, tr: { re: 0.97 }, ar: { ar: 0.6, er: 0.2, er_fr: 0.18 },
  },
  Z: {
    us: { zi: 0.96, zed: 0.02 }, ph: { zi: 0.88, zed: 0.1 },
    ca: { zed: 0.83, zi: 0.15 }, gb: { zed: 0.97 }, ie: { zed: 0.97 }, au: { zed: 0.97 }, in: { zed: 0.88, zi: 0.1 },
    jp: { zetto: 0.9, zi: 0.04, zed: 0.04 }, kr: { jeteu: 0.84, zi: 0.1, zed: 0.04 }, cn: { zi: 0.4, zed: 0.38, ze: 0.2 },
    vn: { zet_vi: 0.8, zed: 0.17 }, fr: { zed: 0.97 }, de: { tset: 0.97 }, nl: { tset: 0.6, zet: 0.37 },
    it: { zeta: 0.97 }, es: { seta: 0.97 }, mx: { seta: 0.97 }, br: { ze: 0.97 },
    ru: { zet: 0.97 }, tr: { ze: 0.97 }, ar: { zed: 0.5, zi: 0.48 },
  },
};

// The measured numbers are far from independent (a long medial gap comes with
// a second vowel, and so on), so evidence is tempered to keep confidence honest.
const TEMPER = 0.3;
const Z2_CAP = 16; // one wild number cannot sink a reading on its own
const UNKNOWN = 0.03; // chance that a letter was read in a way no reference covers
const LEAK = 0.02; // share spread across readings a group "never" uses
// Learning from players' answers. The built-in knowledge is treated as if it
// were a number of earlier players, so real ones outweigh it gradually.
const KAPPA = 6; // a row of the table counts as this many players from that group
const KAPPA_NEW = 2; // ...but only this many for a country the table has no row for
const TAU = 16; // a reference reading counts as this many recordings of it
const TAU_OWN = 24; // ...and as this many against one group's own way of saying it
const TAU_BG = 30; // same, for "any reading at all"
const TAU_SHIFT = 12; // recordings it takes to half-believe that players differ from the references across the board
const PRIOR0 = 40; // the built-in guess at who plays counts as this many players
const MIN_OWN = 3; // players needed before a country missing from the table can be guessed
const OWN_MASS = 1.5; // recordings of a reading a group needs before it gets its own version
const ROUNDS = 3; // passes when re-estimating a row
const NONE = '?'; // "read in a way no reference covers"

const clampExp = (x) => Math.exp(Math.max(-40, Math.min(40, x)));

// log(sd) of a reference, worked out once: comparing is the hot loop when
// thousands of recordings are digested.
const logCache = new WeakMap();
function logsOf(sd) {
  let l = logCache.get(sd);
  if (!l) logCache.set(sd, (l = sd.map((v) => (v == null ? 0 : Math.log(v)))));
  return l;
}

/** Log likelihood ratio of "like this reference" against "any reading at all". */
function ratio(vec, mu, sd, bg) {
  const ls = logsOf(sd), lb = logsOf(bg.sd), bm = bg.mu, bs = bg.sd;
  let s = 0;
  for (let d = 0; d < vec.length; d++) {
    const x = vec[d];
    const m = mu[d];
    if (x !== x || m == null || bm[d] == null) continue; // x !== x: "does not apply"
    let z = (x - m) / sd[d];
    z *= z;
    if (z > Z2_CAP) z = Z2_CAP;
    let zb = (x - bm[d]) / bs[d];
    zb *= zb;
    if (zb > Z2_CAP) zb = Z2_CAP;
    s += 0.5 * (zb - z) + lb[d] - ls[d];
  }
  return s;
}

/**
 * Who the player might be: every group in the table, plus any other country
 * enough players have named. `learned` is the output of readState() or null.
 */
function candidates(learned) {
  let total = 0;
  for (const def of Object.values(GROUPS)) total += def.prior;
  const out = [];
  const taken = new Set();
  for (const [g, def] of Object.entries(GROUPS)) {
    let n = 0, most = 0, cc = def.cc;
    const ex = {};
    for (const c of def.countries) {
      taken.add(c);
      const own = learned && learned.countries[c];
      if (!own) continue;
      n += own.n;
      // Show whichever country of the group most players have actually come from.
      if (own.n > most) { most = own.n; cc = c; }
      for (const L of LETTERS) if (own.ex[L]) ex[L] = (ex[L] || []).concat(own.ex[L]);
    }
    out.push({ g, cc, region: def.region, countries: def.countries, table: g, prior: (def.prior / total) * PRIOR0 + n, ex });
  }
  if (learned) {
    for (const [cc, own] of Object.entries(learned.countries)) {
      if (taken.has(cc) || own.n < MIN_OWN || !COUNTRY_REGION[cc]) continue;
      out.push({ g: cc, cc, region: COUNTRY_REGION[cc], countries: [cc], table: null, prior: own.n, ex: own.ex });
    }
  }
  return out;
}

/** A row of the table as shares that add up to 1, including "none of these". */
function handRow(letter, g, names) {
  const cell = (READ[letter] && READ[letter][g]) || {};
  let named = 0;
  for (const v of names) named += cell[v] || 0;
  const rest = Math.max(LEAK, 1 - named) / names.length;
  const row = {};
  let sum = UNKNOWN;
  for (const v of names) { row[v] = (1 - UNKNOWN) * ((cell[v] || 0) + rest); sum += row[v]; }
  for (const v of names) row[v] /= sum;
  row[NONE] = UNKNOWN / sum;
  return row;
}

/** Blend a reference (mu, sd) with weighted recordings; `prior` is how many recordings the reference is worth. */
function adapt(ref, rows, weights, prior) {
  const mu = [], sd = [];
  for (let d = 0; d < DIMS.length; d++) {
    const m0 = ref.mu[d];
    if (m0 == null) { mu.push(null); sd.push(null); continue; }
    let s0 = 0, s1 = 0, s2 = 0;
    for (let i = 0; i < rows.length; i++) {
      const x = rows[i][d];
      const r = weights[i];
      if (Number.isNaN(x) || r <= 0) continue;
      s0 += r; s1 += r * x; s2 += r * x * x;
    }
    const m = (prior * m0 + s1) / (prior + s0);
    const v = (prior * (ref.sd[d] * ref.sd[d] + m0 * m0) + s2) / (prior + s0) - m * m;
    mu.push(m);
    sd.push(Math.max(DIMS[d].floor, Math.sqrt(Math.max(0, v))));
  }
  return { mu, sd };
}

/** Move a reference by the same amount as everything else has moved. */
const moved = (ref, shift) => ({ ...ref, mu: ref.mu.map((m, d) => (m == null ? null : m + shift[d])) });

/**
 * Everything infer() compares a player against, after taking in what players
 * have taught the game: per letter the reference readings, each group's row
 * of the table, and (where a group has been heard often enough) its own
 * version of a reading.
 */
function teach(learned, model, temper) {
  const cand = candidates(learned);
  const out = { cand, letters: {} };
  let weight = 0;
  for (const def of Object.values(GROUPS)) weight += def.prior;
  let recordings = 0;
  for (const L of LETTERS) {
    const base = model.letters[L];
    if (!base) continue;
    const names = Object.keys(base.v);
    // What the table says of "somebody, somewhere", for countries it has no row for.
    const anyone = {};
    const hand = {};
    for (const g of Object.keys(GROUPS)) {
      hand[g] = handRow(L, g, names);
      for (const v of [...names, NONE]) anyone[v] = (anyone[v] || 0) + (GROUPS[g].prior / weight) * hand[g][v];
    }
    const rows = {};
    const trust = {};
    for (const c of cand) { rows[c.g] = c.table ? hand[c.table] : anyone; trust[c.g] = c.table ? KAPPA : KAPPA_NEW; }
    const vecs = [], who = [];
    for (const c of cand) for (const e of c.ex[L] || []) { vecs.push(e); who.push(c.g); }
    recordings += vecs.length;
    out.letters[L] = { names, refs: base.v, bg: base.bg, rows, trust, own: {}, vecs, who };
  }
  if (!recordings) return out;

  // How plausible each reading is for each recording, given where the player
  // said they were from: { r: reading -> weight, sum } per recording.
  const share = (info, refs, bg, rows, own) => info.vecs.map((e, i) => {
    const g = info.who[i];
    const r = {};
    let sum = 0;
    for (const v of info.names) {
      const mu = own && own[g] && own[g][v] ? own[g][v] : refs[v].mu;
      r[v] = rows[g][v] * clampExp(temper * ratio(e, mu, refs[v].sd, bg));
      sum += r[v];
    }
    r[NONE] = rows[g][NONE];
    return { r, sum };
  });

  // 0. Real voices on real phones may differ from the references across the
  //    board (longer, breathier, duller...). Estimate that one shift from all
  //    letters together, so readings nobody has recorded yet move as well.
  let shift = DIMS.map(() => 0);
  for (let pass = 0; pass < 2; pass++) {
    const gaps = DIMS.map(() => []);
    for (const L of Object.keys(out.letters)) {
      const info = out.letters[L];
      if (!info.vecs.length) continue;
      const base = model.letters[L];
      const refs = {};
      for (const v of info.names) refs[v] = moved(base.v[v], shift);
      const resp = share(info, refs, moved(base.bg, shift), info.rows);
      info.vecs.forEach((e, i) => {
        if (!(resp[i].sum > 0)) return;
        for (let d = 0; d < DIMS.length; d++) {
          if (Number.isNaN(e[d])) continue;
          // Where the references expect this number, weighing the plausible readings.
          let m = 0, mass = 0;
          for (const v of info.names) {
            const mu = base.v[v].mu[d];
            if (mu == null) continue;
            m += resp[i].r[v] * mu;
            mass += resp[i].r[v];
          }
          if (mass > 0.5 * resp[i].sum) gaps[d].push(e[d] - m / mass);
        }
      });
    }
    shift = gaps.map((list) => {
      if (!list.length) return 0;
      list.sort((a, b) => a - b);
      // The middle gap, so a few oddly read letters do not pass for a shift.
      return (list[list.length >> 1] * list.length) / (list.length + TAU_SHIFT);
    });
  }

  for (const L of Object.keys(out.letters)) {
    const info = out.letters[L];
    const { names, rows, trust, vecs, who } = info;
    const base = { v: {}, bg: moved(model.letters[L].bg, shift) };
    for (const v of names) base.v[v] = moved(model.letters[L].v[v], shift);
    info.refs = base.v;
    info.bg = base.bg;
    if (!vecs.length) continue;

    // 1. Pull each reference towards the recordings that are most plausibly that reading.
    const first = share(info, base.v, base.bg, rows);
    const refs = {};
    for (const v of names) refs[v] = { ...base.v[v], ...adapt(base.v[v], vecs, first.map((o) => (o.sum > 0 ? o.r[v] / o.sum : 0)), TAU) };
    const bg = { ...base.bg, ...adapt(base.bg, vecs, vecs.map(() => 1), TAU_BG) };
    info.refs = refs;
    info.bg = bg;

    // 2. Re-estimate each group's row from how its own players read the letter.
    const learnedRows = { ...rows };
    const members = {};
    who.forEach((g, i) => (members[g] || (members[g] = [])).push(i));
    let last = null;
    for (let pass = 0; pass < ROUNDS; pass++) {
      last = share(info, refs, bg, learnedRows);
      for (const [g, idx] of Object.entries(members)) {
        const row = {};
        for (const v of [...names, NONE]) {
          let n = 0;
          for (const i of idx) n += last[i].r[v] / (last[i].sum + last[i].r[NONE]);
          row[v] = (trust[g] * rows[g][v] + n) / (trust[g] + idx.length);
        }
        learnedRows[g] = row;
      }
    }
    info.rows = learnedRows;

    // 3. A group heard often enough gets its own version of the readings it
    //    uses: same reading, that country's voice.
    for (const [g, idx] of Object.entries(members)) {
      const mine = idx.map((i) => vecs[i]);
      for (const v of names) {
        const wts = idx.map((i) => (last[i].sum > 0 ? last[i].r[v] / last[i].sum : 0));
        let mass = 0;
        for (const x of wts) mass += x;
        if (mass < OWN_MASS) continue;
        (info.own[g] || (info.own[g] = {}))[v] = adapt(refs[v], mine, wts, TAU_OWN).mu;
      }
    }
  }
  return out;
}

const taught = new WeakMap(); // model -> learned state (or the model itself for "nothing learned") -> result
function taughtFor(learned, model, temper) {
  let per = taught.get(model);
  if (!per) taught.set(model, (per = new WeakMap()));
  const key = learned || model;
  let hit = per.get(key);
  if (!hit || hit.temper !== temper) per.set(key, (hit = { temper, value: teach(learned, model, temper) }));
  return hit.value;
}

/**
 * How well a measurement fits each reference reading of a letter. The score
 * is a log likelihood ratio against "any reading at all", so numbers that do
 * not apply to a reading (the second vowel of a one-syllable reading) simply
 * drop out.
 */
export function scoreReadings(letter, vec, model = MODEL) {
  const L = model.letters[letter];
  const out = {};
  if (!L) return out;
  for (const [name, ref] of Object.entries(L.v)) out[name] = ratio(vec, ref.mu, ref.sd, L.bg);
  return out;
}

/**
 * Posterior over groups, sorted most likely first, plus what each letter
 * sounded like. `meas` maps letter -> measure() result (missing or failed
 * letters are fine). `learned` is what players have taught the game so far
 * (readState() in learn.js); without it only the built-in knowledge is used.
 */
export function infer(meas, model = MODEL, temper = TEMPER, learned = null) {
  const ok = LETTERS.filter((L) => meas[L] && meas[L].ok);
  const scale = speakerScale(ok.map((L) => meas[L]));
  const { cand, letters } = taughtFor(learned, model, temper);
  const logp = {};
  for (const c of cand) logp[c.g] = Math.log(c.prior);
  const heard = {};
  for (const L of ok) {
    const info = letters[L];
    if (!info || !info.names.length) continue;
    const { names, refs, bg, rows, own } = info;
    const vec = vectorise(meas[L].ft, scale);
    const w = {};
    let total = 0;
    for (const v of names) { w[v] = clampExp(temper * ratio(vec, refs[v].mu, refs[v].sd, bg)); total += w[v]; }
    // "None of these" scores 0 by construction, i.e. weighs exactly 1.
    const ranked = names.map((v) => ({ v, p: w[v] / (total + 1) })).sort((a, b) => b.p - a.p);
    heard[L] = { v: ranked[0].v, p: ranked[0].p, next: ranked[1] ? ranked[1].v : null };
    for (const c of cand) {
      const row = rows[c.g];
      const mine = own[c.g];
      let lik = row[NONE];
      for (const v of names) lik += row[v] * (mine && mine[v] ? clampExp(temper * ratio(vec, mine[v], refs[v].sd, bg)) : w[v]);
      logp[c.g] += Math.log(lik);
    }
  }
  let max = -Infinity;
  for (const c of cand) if (logp[c.g] > max) max = logp[c.g];
  let sum = 0;
  for (const c of cand) { logp[c.g] = Math.exp(logp[c.g] - max); sum += logp[c.g]; }
  const groups = cand
    .map((c) => ({ g: c.g, p: logp[c.g] / sum, cc: c.cc, region: c.region, countries: c.countries }))
    .sort((a, b) => b.p - a.p);
  const regions = {};
  for (const { region, p } of groups) regions[region] = (regions[region] || 0) + p;
  const regionList = Object.keys(regions).map((r) => ({ r, p: regions[r] })).sort((a, b) => b.p - a.p);
  return { groups, regions: regionList, heard, letters: ok.length };
}

/**
 * What to say. A single country when the model is reasonably sure, otherwise
 * the broader region.
 */
export function verdict(post) {
  const top = post.groups[0];
  const reg = post.regions[0];
  const cap = (p) => Math.min(0.95, p);
  if (top.p >= 0.4 || top.p >= 1.6 * (post.groups[1] ? post.groups[1].p : 0)) {
    return { kind: 'country', g: top.g, cc: top.cc, region: top.region, countries: top.countries, p: cap(top.p) };
  }
  return { kind: 'region', region: reg.r, p: cap(reg.p), g: top.g, cc: top.cc, countries: top.countries };
}

/** Was the guess right, given the country the player named? The guess shown is a country or a region. */
export function isHit(v, country) {
  if (!country) return false;
  if (v.kind === 'country') return country === v.cc;
  return regionOfCountry(country) === v.region;
}

// Countries offered in the picker, with the region each belongs to. Countries
// not covered by a group are still listed so the answer can be recorded.
export const COUNTRY_REGION = {
  US: 'eng', CA: 'eng', GB: 'eng', IE: 'eng', AU: 'eng', NZ: 'eng',
  JP: 'eas', KR: 'eas', CN: 'eas', TW: 'eas', HK: 'eas', MN: 'eas',
  VN: 'sea', TH: 'sea', PH: 'sea', ID: 'sea', MY: 'sea', SG: 'sea', MM: 'sea', KH: 'sea',
  IN: 'sas', PK: 'sas', BD: 'sas', LK: 'sas', NP: 'sas',
  FR: 'eur', DE: 'eur', IT: 'eur', ES: 'eur', PT: 'eur', RU: 'eur', UA: 'eur', PL: 'eur', NL: 'eur', BE: 'eur', CH: 'eur', AT: 'eur',
  SE: 'eur', NO: 'eur', DK: 'eur', FI: 'eur', GR: 'eur', CZ: 'eur', HU: 'eur', RO: 'eur',
  MX: 'lat', BR: 'lat', AR: 'lat', CO: 'lat', CL: 'lat', PE: 'lat',
  SA: 'mea', AE: 'mea', EG: 'mea', TR: 'mea', IR: 'mea', IL: 'mea', NG: 'mea', KE: 'mea', ZA: 'mea', GH: 'mea', ET: 'mea',
};

export function regionOfCountry(cc) { return COUNTRY_REGION[cc] || null; }

export { DIMS };

/** Groups that commonly read `letter` this way, most populous first. */
export function readers(letter, reading) {
  const cells = READ[letter] || {};
  return Object.keys(GROUPS)
    .filter((g) => cells[g] && (cells[g][reading] || 0) >= 0.5)
    .sort((a, b) => GROUPS[b].prior - GROUPS[a].prior);
}
