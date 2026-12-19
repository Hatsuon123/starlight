// From tells to a guess about where the speaker grew up.
//
// This is a small hand-built Bayesian model: for every accent group we state
// how often each pronunciation habit shows up among its speakers (rough
// figures from the phonetics literature and teaching experience), then combine
// the evidence. It is the starting point that real, labelled recordings are
// meant to replace: every number below is a prior belief, not a measurement.

// Regions used for the fallback question when no single group stands out.
export const REGIONS = ['eng', 'eas', 'sea', 'sas', 'eur', 'lat', 'mea'];

// Accent groups. `cc` is the country shown for the guess; `countries` lists
// every country whose answer counts as a hit for this group.
export const GROUPS = {
  us: { cc: 'US', region: 'eng', prior: 7, countries: ['US', 'CA'] },
  gb: { cc: 'GB', region: 'eng', prior: 4, countries: ['GB'] },
  ie: { cc: 'IE', region: 'eng', prior: 1, countries: ['IE'] },
  au: { cc: 'AU', region: 'eng', prior: 2.5, countries: ['AU', 'NZ'] },
  jp: { cc: 'JP', region: 'eas', prior: 16, countries: ['JP'] },
  kr: { cc: 'KR', region: 'eas', prior: 5, countries: ['KR'] },
  cn: { cc: 'CN', region: 'eas', prior: 7, countries: ['CN', 'TW', 'HK'] },
  vn: { cc: 'VN', region: 'sea', prior: 3, countries: ['VN', 'TH'] },
  ph: { cc: 'PH', region: 'sea', prior: 3, countries: ['PH', 'ID', 'MY', 'SG'] },
  in: { cc: 'IN', region: 'sas', prior: 5, countries: ['IN', 'PK', 'BD', 'LK', 'NP'] },
  fr: { cc: 'FR', region: 'eur', prior: 3, countries: ['FR'] },
  de: { cc: 'DE', region: 'eur', prior: 3, countries: ['DE', 'AT', 'CH'] },
  it: { cc: 'IT', region: 'eur', prior: 2.5, countries: ['IT'] },
  es: { cc: 'ES', region: 'eur', prior: 2.5, countries: ['ES'] },
  ru: { cc: 'RU', region: 'eur', prior: 3, countries: ['RU', 'UA', 'PL'] },
  nl: { cc: 'NL', region: 'eur', prior: 2, countries: ['NL', 'SE', 'NO', 'DK', 'FI'] },
  mx: { cc: 'MX', region: 'lat', prior: 3.5, countries: ['MX', 'AR', 'CO', 'CL', 'PE'] },
  br: { cc: 'BR', region: 'lat', prior: 3, countries: ['BR'] },
  ar: { cc: 'SA', region: 'mea', prior: 2.5, countries: ['SA', 'EG', 'AE'] },
  tr: { cc: 'TR', region: 'mea', prior: 2, countries: ['TR', 'IR'] },
};

// P(outcome | group). Each row lists the outcomes of one tell; missing
// outcomes share the remaining probability.
//            th: th / s / t        sh    ep: some / many   vot short  r     f weak  flap
const T = {
  us: { th: [0.92, 0.03, 0.05], sh: 0.02, ep: [0.05, 0.01], vot: 0.07, rh: 0.95, f: 0.08, flap: 0.9 },
  gb: { th: [0.88, 0.04, 0.08], sh: 0.02, ep: [0.05, 0.01], vot: 0.09, rh: 0.08, f: 0.08, flap: 0.12 },
  ie: { th: [0.45, 0.05, 0.5], sh: 0.03, ep: [0.05, 0.01], vot: 0.12, rh: 0.93, f: 0.08, flap: 0.3 },
  au: { th: [0.9, 0.04, 0.06], sh: 0.02, ep: [0.05, 0.01], vot: 0.09, rh: 0.05, f: 0.08, flap: 0.78 },
  jp: { th: [0.24, 0.68, 0.08], sh: 0.6, ep: [0.3, 0.45], vot: 0.68, rh: 0.14, f: 0.45, flap: 0.14 },
  kr: { th: [0.24, 0.64, 0.12], sh: 0.45, ep: [0.3, 0.35], vot: 0.14, rh: 0.5, f: 0.5, flap: 0.3 },
  cn: { th: [0.36, 0.54, 0.1], sh: 0.08, ep: [0.2, 0.06], vot: 0.12, rh: 0.5, f: 0.1, flap: 0.25 },
  vn: { th: [0.2, 0.15, 0.65], sh: 0.06, ep: [0.05, 0.01], vot: 0.3, rh: 0.2, f: 0.12, flap: 0.14 },
  ph: { th: [0.2, 0.06, 0.74], sh: 0.05, ep: [0.06, 0.01], vot: 0.7, rh: 0.5, f: 0.35, flap: 0.3 },
  in: { th: [0.1, 0.05, 0.85], sh: 0.03, ep: [0.06, 0.01], vot: 0.8, rh: 0.45, f: 0.1, flap: 0.1 },
  fr: { th: [0.2, 0.66, 0.14], sh: 0.03, ep: [0.1, 0.02], vot: 0.8, rh: 0.1, f: 0.08, flap: 0.08 },
  de: { th: [0.3, 0.6, 0.1], sh: 0.03, ep: [0.06, 0.01], vot: 0.14, rh: 0.14, f: 0.08, flap: 0.1 },
  it: { th: [0.2, 0.2, 0.6], sh: 0.03, ep: [0.35, 0.18], vot: 0.84, rh: 0.3, f: 0.08, flap: 0.1 },
  es: { th: [0.6, 0.15, 0.25], sh: 0.03, ep: [0.1, 0.02], vot: 0.85, rh: 0.3, f: 0.08, flap: 0.14 },
  ru: { th: [0.2, 0.6, 0.2], sh: 0.03, ep: [0.06, 0.01], vot: 0.84, rh: 0.3, f: 0.08, flap: 0.08 },
  nl: { th: [0.5, 0.18, 0.32], sh: 0.02, ep: [0.05, 0.01], vot: 0.4, rh: 0.5, f: 0.08, flap: 0.3 },
  mx: { th: [0.3, 0.28, 0.42], sh: 0.03, ep: [0.1, 0.02], vot: 0.85, rh: 0.3, f: 0.08, flap: 0.16 },
  br: { th: [0.25, 0.25, 0.5], sh: 0.08, ep: [0.36, 0.2], vot: 0.8, rh: 0.3, f: 0.08, flap: 0.12 },
  ar: { th: [0.4, 0.45, 0.15], sh: 0.03, ep: [0.15, 0.03], vot: 0.5, rh: 0.35, f: 0.08, flap: 0.1 },
  tr: { th: [0.15, 0.15, 0.7], sh: 0.03, ep: [0.15, 0.03], vot: 0.3, rh: 0.3, f: 0.08, flap: 0.1 },
};

function likelihood(g, key, obs) {
  const row = T[g];
  switch (key) {
    case 'th': return obs.th * row.th[0] + obs.s * row.th[1] + obs.t * row.th[2];
    case 'sh': return obs.sh * row.sh + obs.s * (1 - row.sh);
    case 'ep': return obs.none * (1 - row.ep[0] - row.ep[1]) + obs.some * row.ep[0] + obs.many * row.ep[1];
    case 'vot': return obs.short * row.vot + obs.long * (1 - row.vot);
    case 'rh': return obs.r * row.rh + obs.none * (1 - row.rh);
    case 'f': return obs.weak * row.f + obs.firm * (1 - row.f);
    case 'flap': return obs.flap * row.flap + obs.t * (1 - row.flap);
    default: return 1;
  }
}

// The habits are not independent (a katakana-style speaker tends to show
// several at once), so the evidence is tempered to keep confidence honest.
const TEMPER = 0.75;

/** Posterior over accent groups, sorted most likely first. */
export function infer(tl) {
  const logp = {};
  let max = -Infinity;
  for (const g of Object.keys(GROUPS)) {
    let lp = Math.log(GROUPS[g].prior);
    for (const key of Object.keys(tl)) lp += TEMPER * Math.log(Math.max(1e-4, likelihood(g, key, tl[key])));
    logp[g] = lp;
    if (lp > max) max = lp;
  }
  let sum = 0;
  for (const g of Object.keys(logp)) { logp[g] = Math.exp(logp[g] - max); sum += logp[g]; }
  const groups = Object.keys(logp).map((g) => ({ g, p: logp[g] / sum })).sort((a, b) => b.p - a.p);
  const regions = {};
  for (const { g, p } of groups) regions[GROUPS[g].region] = (regions[GROUPS[g].region] || 0) + p;
  const regionList = Object.keys(regions).map((r) => ({ r, p: regions[r] })).sort((a, b) => b.p - a.p);
  return { groups, regions: regionList };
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

/**
 * "Whose English did you model yours on?" A bonus guess for learners:
 * a pronounced r and a flapped t point to American English. Their absence
 * points to British English only for a speaker who otherwise sounds close to
 * native; in a strong accent it just means the r was never acquired, so with
 * `marked` (the number of foreign-accent habits heard) at 2 or more there is
 * nothing to go on and no guess is made.
 */
export function modelGuess(tl, marked = 0) {
  let z = 0, n = 0;
  if (tl.rh) { z += (tl.rh.r - 0.5) * 2; n++; }
  if (tl.flap) { z += (tl.flap.flap - 0.5) * 1.4; n++; }
  if (!n) return null;
  const p = 1 / (1 + Math.exp(-2.2 * z));
  if (p >= 0.5) return { model: 'us', p: Math.min(0.95, p) };
  if (marked >= 2) return null;
  return { model: 'gb', p: Math.min(0.9, 1 - p) };
}
