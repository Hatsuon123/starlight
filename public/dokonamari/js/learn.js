// What the game remembers from players who told it where they are from.
//
// Every answered round adds one example to the country the player named: the
// measured numbers for each letter, never the audio. guess.js compares a new
// player with these examples, so the more people from a country have played,
// the better that country is recognised. This file is shared by the page and
// by the server function that keeps the examples.

import { DIMS, LETTERS, vectorise, speakerScale } from './analyze.js';

export const STATE_VERSION = 1;
export const CAP = 80; // examples kept per country; beyond that, a random sample of everyone
const RECENT = 100; // how many of the latest rounds the "recent hit rate" covers

// Examples are stored one byte per number. Each kind of number gets a centre
// and a step that cover its whole range, far finer than people differ.
const Q = { log: [6.2, 0.02], sqrt: [25.4, 0.2], hz: [9.8, 0.02], lin: [0, 0.5] };
const COUNT = [2.5, 0.05]; // the syllable count is a small number and needs finer steps
const stepOf = (dim) => (dim.k === 'nuc' ? COUNT : Q[dim.tr]);

/** Changes whenever the measured numbers change, so stale examples are never compared. */
export const SIG = (() => {
  let h = 5381;
  for (const ch of DIMS.map((d) => `${d.k}:${d.tr}`).join(',')) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
})();

export function packVec(vec) {
  let s = '';
  for (let d = 0; d < DIMS.length; d++) {
    const x = vec[d];
    let q = -128; // "does not apply"
    if (x != null && !Number.isNaN(x)) {
      const [c, step] = stepOf(DIMS[d]);
      q = Math.max(-127, Math.min(127, Math.round((x - c) / step)));
    }
    s += String.fromCharCode(q & 255);
  }
  return btoa(s);
}

export function unpackVec(str) {
  let bin;
  try { bin = atob(str); } catch (e) { return null; }
  if (bin.length !== DIMS.length) return null;
  const out = new Array(DIMS.length);
  for (let d = 0; d < DIMS.length; d++) {
    let q = bin.charCodeAt(d);
    if (q > 127) q -= 256;
    const [c, step] = stepOf(DIMS[d]);
    out[d] = q === -128 ? NaN : c + q * step;
  }
  return out;
}

export function emptyState() {
  return { v: STATE_VERSION, sig: SIG, plays: 0, hits: 0, recent: '', c: {} };
}

/**
 * Check a round sent by a page and keep only what is understood. Returns
 * null when it is not a usable round. `answer` is a country code, 'other',
 * or null (the player confirmed or denied the guess without naming a country).
 */
export function cleanPlay(body) {
  if (!body || typeof body !== 'object' || body.sig !== SIG) return null;
  if (body.said !== 'yes' && body.said !== 'no') return null;
  const answer = body.answer == null ? null : String(body.answer);
  if (answer !== null && answer !== 'other' && !/^[A-Z]{2}$/.test(answer)) return null;
  const src = body.letters && typeof body.letters === 'object' ? body.letters : {};
  const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
  const letters = {};
  for (const L of LETTERS) {
    const o = src[L];
    if (!o || typeof o !== 'object') continue;
    const ft = {};
    for (const d of DIMS) {
      const v = d.tr === 'hz' ? num(o[d.k], 50, 8000) : d.tr === 'lin' ? num(o[d.k], -300, 300) : num(o[d.k], 0, 6000);
      if (v != null) ft[d.k] = v;
    }
    if (ft.dur == null || ft.nuc == null || ft.v1_ms == null) continue;
    letters[L] = { ft, f3: num(o.f3, 0, 8000) || 0, f3n: num(o.f3n, 0, 5000) || 0 };
  }
  if (Object.keys(letters).length < 3) return null;
  const g = body.guess && typeof body.guess === 'object' ? body.guess : {};
  const guess = {
    kind: g.kind === 'country' ? 'country' : 'region',
    cc: /^[A-Z]{2}$/.test(String(g.cc)) ? String(g.cc) : null,
    region: /^[a-z]{3}$/.test(String(g.region)) ? String(g.region) : null,
    p: num(g.p, 0, 1),
  };
  return { answer, said: body.said, guess, letters };
}

/** The numbers of a cleaned round in comparison units: letter -> vector. */
export function playVectors(letters) {
  const list = Object.values(letters).map((o) => ({ ok: true, f3: o.f3, f3n: o.f3n }));
  const scale = speakerScale(list);
  const out = {};
  for (const L of LETTERS) if (letters[L]) out[L] = vectorise(letters[L].ft, scale);
  return out;
}

/**
 * Add one answered round. `answer` is the country the player named (or null
 * / 'other', in which case only the tallies move), `hit` whether the guess
 * was right, `vecs` the output of playVectors().
 */
export function addPlay(state, { answer, hit, vecs }, rand = Math.random) {
  state.plays += 1;
  if (hit) state.hits += 1;
  state.recent = (state.recent + (hit ? '1' : '0')).slice(-RECENT);
  if (!answer || answer === 'other') return state;
  const c = state.c[answer] || (state.c[answer] = { n: 0, ex: [] });
  c.n += 1;
  const ex = {};
  for (const L of LETTERS) if (vecs[L]) ex[L] = packVec(vecs[L]);
  if (c.ex.length < CAP) c.ex.push(ex);
  else {
    // Keep a fair sample of everyone who ever played, not just the first or the latest.
    const j = Math.floor(rand() * c.n);
    if (j < CAP) c.ex[j] = ex;
  }
  return state;
}

/**
 * Turn stored state into what guess.js compares against. Returns null when
 * the state is missing, damaged, or made with different measurements.
 */
export function readState(state) {
  if (!state || typeof state !== 'object' || state.v !== STATE_VERSION || state.sig !== SIG) return null;
  if (!state.c || typeof state.c !== 'object') return null;
  const countries = {};
  for (const [cc, c] of Object.entries(state.c)) {
    if (!/^[A-Z]{2}$/.test(cc) || !c || !Array.isArray(c.ex)) continue;
    const ex = {};
    for (const one of c.ex) {
      if (!one || typeof one !== 'object') continue;
      for (const L of LETTERS) {
        const vec = typeof one[L] === 'string' ? unpackVec(one[L]) : null;
        if (vec) (ex[L] || (ex[L] = [])).push(vec);
      }
    }
    countries[cc] = { n: Math.max(0, Number(c.n) || 0), ex };
  }
  const recent = typeof state.recent === 'string' ? state.recent : '';
  return {
    plays: Math.max(0, Number(state.plays) || 0),
    hits: Math.max(0, Number(state.hits) || 0),
    recentN: recent.length,
    recentHits: recent.split('1').length - 1,
    countries,
  };
}
