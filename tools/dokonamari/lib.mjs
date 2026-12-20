// Shared by fit.mjs and simulate.mjs: the measured clips, which reading each one
// stands for, the imaginary "players" made from them, and the fitting itself.
import fs from 'node:fs';
import { DIMS, LETTERS, vectorise, speakerScale } from '../../public/dokonamari/js/analyze.js';

export const here = (name) => new URL(name, import.meta.url);

// clip set + key -> [letter, reading]
const V = (letter, name, ...keys) => keys.map((k) => [k, [letter, name]]);
export const VARMAP = Object.fromEntries([
  ...V('A', 'ei', 'us_A', 'gb_A', 'au_A', 'ko_A', 'ja_Ai'), ...V('A', 'ee', 'ja_A'),
  ...V('A', 'a', 'fr_A', 'de_A', 'es_A', 'mx_A', 'it_A', 'nl_A', 'pt_A', 'ru_A', 'tr_A', 'vi_A'),
  ...V('C', 'si', 'us_C', 'gb_C', 'au_C', 'in_C'), ...V('C', 'shi', 'ja_C'), ...V('C', 'ssi', 'ko_C'), ...V('C', 'chi', 'it_C'),
  ...V('C', 'se', 'fr_C', 'pt_C', 'vi_C', 'es_C', 'mx_C', 'de_C'), ...V('C', 'tse_ru', 'ru_C'), ...V('C', 'je', 'tr_C'),
  ...V('H', 'eitch', 'us_H', 'gb_H', 'au_H'), ...V('H', 'heitch', 'us_Hh', 'gb_Hh', 'au_Hh'),
  ...V('H', 'eichi', 'ja_H', 'ko_H'), ...V('H', 'etchi', 'ja_Ht'), ...V('H', 'ash', 'ru_H'), ...V('H', 'ashe', 'fr_H'),
  ...V('H', 'ha', 'de_H', 'nl_H'), ...V('H', 'he', 'tr_H'), ...V('H', 'akka', 'it_H'), ...V('H', 'atche', 'es_H', 'mx_H'), ...V('H', 'aga', 'pt_H'), ...V('H', 'hat', 'vi_H'),
  ...V('J', 'jei', 'us_J', 'gb_J', 'au_J'), ...V('J', 'jei_ko', 'ko_J'), ...V('J', 'jee', 'ja_J', 'ja_Ji'),
  ...V('J', 'zhi', 'fr_J'), ...V('J', 'zhi_ru', 'ru_J'), ...V('J', 'jot', 'de_J', 'ru_Jt'), ...V('J', 'ye', 'nl_J'),
  ...V('J', 'xota', 'es_J', 'mx_J'), ...V('J', 'zhota', 'pt_J'), ...V('J', 'ilunga', 'it_J'), ...V('J', 'zhe', 'tr_J'), ...V('J', 'zi_vi', 'vi_J'),
  ...V('R', 'ar', 'us_R'), ...V('R', 'ah', 'gb_R', 'au_R'), ...V('R', 'aaru', 'ja_R'), ...V('R', 'al', 'ko_R'),
  ...V('R', 'er_fr', 'fr_R'), ...V('R', 'er_de', 'de_R'), ...V('R', 'er', 'nl_R', 'ru_R'), ...V('R', 'erre', 'it_R', 'es_R', 'mx_R'),
  ...V('R', 'ehi', 'pt_R'), ...V('R', 're', 'tr_R'), ...V('R', 'ero', 'vi_R'),
  ...V('Z', 'zi', 'us_Zi', 'gb_Zi', 'au_Zi'), ...V('Z', 'zed', 'us_Zd', 'gb_Zd', 'au_Zd', 'in_Zd', 'fr_Z'), ...V('Z', 'zet', 'ru_Z'),
  ...V('Z', 'tset', 'de_Z', 'nl_Z'), ...V('Z', 'zetto', 'ja_Z'), ...V('Z', 'jeteu', 'ko_Z'), ...V('Z', 'zeta', 'it_Z'),
  ...V('Z', 'seta', 'es_Z', 'mx_Z'), ...V('Z', 'ze', 'pt_Z', 'tr_Z'), ...V('Z', 'zet_vi', 'vi_Z'),
]);

// One "player" = one voice reading one country's set. Which clip stands for each letter, and which groups count as right.
export const SESSIONS = [
  ['us', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Zi' }, ['us'], 'us'],
  ['us', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Zd' }, ['ca', 'ie'], 'us+zed'],
  ['gb', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Zd' }, ['gb', 'au'], 'gb'],
  ['au', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Zd' }, ['gb', 'au'], 'au'],
  ['ja', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Z' }, ['jp'], 'ja'],
  ['ja', { A: 'Ai', C: 'C', H: 'Ht', J: 'Ji', R: 'R', Z: 'Z' }, ['jp'], 'ja-alt'],
  ['ko', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Z' }, ['kr'], 'ko'],
  ['fr', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Z' }, ['fr'], 'fr'],
  ['de', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Z' }, ['de'], 'de'],
  ['nl', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Z' }, ['nl'], 'nl'],
  ['it', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Z' }, ['it'], 'it'],
  ['es', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Z' }, ['es', 'mx'], 'es'],
  ['mx', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Z' }, ['es', 'mx'], 'mx'],
  ['pt', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Z' }, ['br'], 'pt'],
  ['ru', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Z' }, ['ru'], 'ru'],
  ['ru', { A: 'A', C: 'C', H: 'H', J: 'Jt', R: 'R', Z: 'Z' }, ['ru'], 'ru-alt'],
  ['tr', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Z' }, ['tr'], 'tr'],
  ['vi', { A: 'A', C: 'C', H: 'H', J: 'J', R: 'R', Z: 'Z' }, ['vn'], 'vi'],
];

/** Usable clips from a feats file, each with its comparison vector and (if known) its reading. */
export function loadClips(file = here('feats.json')) {
  const feats = JSON.parse(fs.readFileSync(file, 'utf8'));
  const clips = Object.entries(feats).filter(([, r]) => r.ok).map(([name, r]) => ({ file: name, ...r }));
  const byVoice = {};
  for (const c of clips) (byVoice[c.voice] ||= []).push(c);
  for (const v of Object.keys(byVoice)) {
    const scale = speakerScale(byVoice[v]);
    for (const c of byVoice[v]) c.vec = vectorise(c.ft, scale);
  }
  for (const c of clips) {
    const m = VARMAP[`${c.set}_${c.key}`];
    if (m) { c.letter = m[0]; c.reading = m[1]; }
  }
  return { clips, byVoice };
}

const stats = (vals, floor) => {
  const s = vals.slice().sort((a, b) => a - b);
  if (s.length < 3) return null;
  const med = s[s.length >> 1];
  const mad = s.map((v) => Math.abs(v - med)).sort((a, b) => a - b)[s.length >> 1] * 1.4826;
  const keep = s.filter((v) => Math.abs(v - med) <= 3.5 * Math.max(mad, floor));
  const mu = keep.reduce((a, b) => a + b, 0) / keep.length;
  const sd = Math.sqrt(keep.reduce((a, b) => a + (b - mu) * (b - mu), 0) / Math.max(1, keep.length - 1));
  return [mu, Math.max(floor, sd)];
};
const gauss = (rows) => {
  const mu = [], sd = [];
  DIMS.forEach((d, i) => {
    const st = stats(rows.map((r) => r.vec[i]).filter((v) => !Number.isNaN(v)), d.floor);
    mu.push(st ? +st[0].toFixed(3) : null); sd.push(st ? +st[1].toFixed(3) : null);
  });
  return { n: rows.length, mu, sd };
};

export function fit(train) {
  const model = { dims: DIMS.map((d) => d.k), letters: {} };
  for (const L of LETTERS) {
    const rows = train.filter((c) => c.letter === L);
    const v = {};
    for (const name of [...new Set(rows.map((c) => c.reading))]) v[name] = gauss(rows.filter((c) => c.reading === name));
    model.letters[L] = { bg: gauss(rows), v };
  }
  return model;
}

/** Drop clips the synthesiser fumbled: far from their own reading on average. */
export function clean(train) {
  const model = fit(train);
  const out = [], dropped = [];
  for (const c of train) {
    if (!c.letter) continue;
    const ref = model.letters[c.letter].v[c.reading];
    let s = 0, n = 0;
    c.vec.forEach((x, d) => { if (!Number.isNaN(x) && ref.mu[d] != null) { const z = (x - ref.mu[d]) / ref.sd[d]; s += Math.min(25, z * z); n++; } });
    if (s / n > 4) dropped.push(`${c.file}(${(s / n).toFixed(1)})`); else out.push(c);
  }
  return { out, dropped };
}

