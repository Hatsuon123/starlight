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
// language. Neither has been checked against real players yet: both are the
// starting point that labelled recordings are meant to replace.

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
  const g = (x, mu, sd) => { const z = (x - mu) / sd; return -0.5 * Math.min(Z2_CAP, z * z) - Math.log(sd); };
  for (const [name, ref] of Object.entries(L.v)) {
    let s = 0;
    for (let d = 0; d < vec.length; d++) {
      const x = vec[d];
      if (Number.isNaN(x) || ref.mu[d] == null || L.bg.mu[d] == null) continue;
      s += g(x, ref.mu[d], ref.sd[d]) - g(x, L.bg.mu[d], L.bg.sd[d]);
    }
    out[name] = s;
  }
  return out;
}

/**
 * Posterior over groups, sorted most likely first, plus what each letter
 * sounded like. `meas` maps letter -> measure() result (missing or failed
 * letters are fine).
 */
export function infer(meas, model = MODEL, temper = TEMPER) {
  const ok = LETTERS.filter((L) => meas[L] && meas[L].ok);
  const scale = speakerScale(ok.map((L) => meas[L]));
  const logp = {};
  for (const g of Object.keys(GROUPS)) logp[g] = Math.log(GROUPS[g].prior);
  const heard = {};
  for (const L of ok) {
    const sc = scoreReadings(L, vectorise(meas[L].ft, scale), model);
    const names = Object.keys(sc);
    if (!names.length) continue;
    const w = {};
    let total = 0;
    for (const v of names) { w[v] = Math.exp(Math.max(-40, Math.min(40, temper * sc[v]))); total += w[v]; }
    // "None of these" scores 0 by construction, i.e. weighs exactly 1.
    const ranked = names.map((v) => ({ v, p: w[v] / (total + 1) })).sort((a, b) => b.p - a.p);
    heard[L] = { v: ranked[0].v, p: ranked[0].p, next: ranked[1] ? ranked[1].v : null };
    for (const g of Object.keys(GROUPS)) {
      const cell = (READ[L] && READ[L][g]) || {};
      let named = 0;
      for (const v of names) named += cell[v] || 0;
      const rest = Math.max(LEAK, 1 - named) / names.length;
      let lik = UNKNOWN;
      for (const v of names) lik += (1 - UNKNOWN) * ((cell[v] || 0) + rest) * w[v];
      logp[g] += Math.log(lik);
    }
  }
  let max = -Infinity;
  for (const g of Object.keys(logp)) if (logp[g] > max) max = logp[g];
  let sum = 0;
  for (const g of Object.keys(logp)) { logp[g] = Math.exp(logp[g] - max); sum += logp[g]; }
  const groups = Object.keys(logp).map((g) => ({ g, p: logp[g] / sum })).sort((a, b) => b.p - a.p);
  const regions = {};
  for (const { g, p } of groups) regions[GROUPS[g].region] = (regions[GROUPS[g].region] || 0) + p;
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
    return { kind: 'country', g: top.g, cc: GROUPS[top.g].cc, region: GROUPS[top.g].region, p: cap(top.p) };
  }
  return { kind: 'region', region: reg.r, p: cap(reg.p), g: top.g, cc: GROUPS[top.g].cc };
}

/** Is the player's real country a hit for this verdict? */
export function isHit(v, country) {
  if (!country) return false;
  if (v.kind === 'country') return GROUPS[v.g].countries.includes(country);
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
