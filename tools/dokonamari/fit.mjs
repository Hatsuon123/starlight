// Fit the reference readings in public/dokonamari/js/model.js from measured clips
// (feats.json, written by measure-clips.mjs), or cross-validate them.
//   node tools/dokonamari/fit.mjs write          rewrite model.js
//   node tools/dokonamari/fit.mjs cv [temper...]  leave-one-voice-out check (-v lists dropped clips)
import fs from 'node:fs';
import { DIMS, LETTERS, vectorise, speakerScale } from '../../public/dokonamari/js/analyze.js';
import { infer, verdict, scoreReadings, GROUPS } from '../../public/dokonamari/js/guess.js';

const here = (name) => new URL(name, import.meta.url);
const feats = JSON.parse(fs.readFileSync(here('feats.json'), 'utf8'));
const clips = Object.entries(feats).filter(([, r]) => r.ok).map(([file, r]) => ({ file, ...r }));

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
const SESSIONS = [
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

const byVoice = {};
for (const c of clips) (byVoice[c.voice] ||= []).push(c);
const scale = {};
for (const v of Object.keys(byVoice)) scale[v] = speakerScale(byVoice[v]);
for (const c of clips) {
  c.vec = vectorise(c.ft, scale[c.voice]);
  const m = VARMAP[`${c.set}_${c.key}`];
  if (m) { c.letter = m[0]; c.reading = m[1]; }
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

// Drop clips the synthesiser fumbled: far from their own reading on average.
function clean(train) {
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

const mode = process.argv[2] || 'cv';
const labelled = clips.filter((c) => c.letter);
const { out: good, dropped } = clean(labelled);
console.log(`${clips.length} usable clips, ${labelled.length} with a reading, ${dropped.length} dropped as fumbled`);
if (process.argv.includes('-v')) console.log(dropped.join(' '));

if (mode === 'write') {
  const model = fit(good);
  const body = `// Reference readings of each letter: typical value (mu) and spread (sd) of every\n// measured number, in the order of \`dims\`. Generated by fitting synthetic voices;\n// see the README. null = that number does not apply to the reading.\nexport const MODEL = ${JSON.stringify(model).replace(/"letters":\{/, '\n"letters":{').replace(/"(A|C|H|J|R|Z)":\{"bg"/g, '\n"$1":{"bg"').replace(/\},"([a-z_]+)":\{"n"/g, '},\n  "$1":{"n"')};\n`;
  fs.writeFileSync(here('../../public/dokonamari/js/model.js'), body);
  const count = Object.values(model.letters).reduce((a, l) => a + Object.keys(l.v).length, 0);
  console.log('wrote model.js:', count, 'readings,', body.length, 'bytes');
} else {
  const tempers = process.argv.slice(3).filter((a) => !a.startsWith('-')).map(Number);
  if (!tempers.length) tempers.push(0.3);
  const goodSet = new Set(good.map((c) => c.file));
  const voices = Object.keys(byVoice);
  const models = {};
  for (const v of voices) models[v] = fit(good.filter((c) => c.voice !== v));
  // reading-level accuracy
  const conf = {};
  let hitR = 0, totR = 0;
  for (const c of good) {
    const sc = scoreReadings(c.letter, c.vec, models[c.voice]);
    const best = Object.keys(sc).sort((a, b) => sc[b] - sc[a])[0];
    totR++; if (best === c.reading) hitR++;
    ((conf[c.letter] ||= {})[c.reading] ||= {})[best] = (conf[c.letter][c.reading][best] || 0) + 1;
  }
  console.log(`reading heard correctly (voice held out): ${hitR}/${totR}`);
  for (const L of LETTERS) for (const [r, row] of Object.entries(conf[L])) {
    const n = Object.values(row).reduce((a, b) => a + b, 0);
    const wrong = Object.entries(row).filter(([k]) => k !== r).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' ');
    if (wrong) console.log(`  ${L} ${r.padEnd(8)} ${row[r] || 0}/${n}  ${wrong}`);
  }
  for (const temper of tempers) {
    console.log(`--- temper ${temper}`);
    let hit = 0, tot = 0, ll = 0;
    for (const [set, keys, right, label] of SESSIONS) {
      let h = 0, n = 0, reg = 0, cntry = 0; const miss = {};
      for (const v of voices) {
        const meas = {};
        for (const L of LETTERS) { const c = clips.find((q) => q.voice === v && q.set === set && q.key === keys[L] && goodSet.has(q.file)); if (c) meas[L] = { ok: true, ft: c.ft, f3: c.f3, f3n: c.f3n }; }
        if (Object.keys(meas).length < 5) continue;
        const post = infer(meas, models[v], temper);
        const vd = verdict(post);
        n++;
        const pr = right.reduce((a, g) => a + (post.groups.find((q) => q.g === g) || { p: 0 }).p, 0);
        ll += Math.log(Math.max(1e-6, pr));
        if (right.includes(post.groups[0].g)) h++; else miss[post.groups[0].g] = (miss[post.groups[0].g] || 0) + 1;
        if (vd.kind === 'country') { cntry++; } else if (GROUPS[right[0]].region === vd.region) reg++;
      }
      hit += h; tot += n;
      console.log(`  ${label.padEnd(8)} top group right ${h}/${n}  (said a country ${cntry}, region-only-and-right ${reg})  misses: ${Object.entries(miss).map(([k, c]) => `${k}:${c}`).join(' ')}`);
    }
    console.log(`  total ${hit}/${tot}  mean log p(right) ${(ll / tot).toFixed(3)}`);
  }
}
