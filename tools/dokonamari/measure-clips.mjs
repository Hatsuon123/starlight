// Measure a folder of recorded or synthesised letter clips and cache the numbers
// in feats.json, which fit.mjs reads.
//   node tools/dokonamari/measure-clips.mjs <folder> [out.json]
// Clips are named {set}_{voice}_{take}_{key}.mp3, e.g. ja_Ab12_t_Z.mp3: the set
// and key say what was read (see texts.tsv and VARMAP in fit.mjs), the voice
// groups clips by speaker, the first character of the key is the letter.
// Needs ffmpeg on the PATH to decode the audio.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { measure } from '../../public/dokonamari/js/analyze.js';

const [dir, outFile = new URL('feats.json', import.meta.url)] = process.argv.slice(2);
if (!dir) { console.error('usage: node measure-clips.mjs <folder> [out.json]'); process.exit(1); }

function loadAudio(file, sr = 44100) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '1', '-ar', String(sr), '-'], { maxBuffer: 1 << 28 });
  return { x: new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4), sr };
}

const out = {};
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.mp3')).sort()) {
  const [set, voice, model, key] = file.replace('.mp3', '').split('_');
  let rec;
  try {
    const { x: raw, sr } = loadAudio(path.join(dir, file));
    // The page records a little room tone before and after the voice; synthetic
    // clips are trimmed tight, so pad them the same way (with a fixed seed).
    const pad = Math.round(sr * 0.3);
    const x = new Float32Array(raw.length + 2 * pad);
    let seed = 12345;
    for (let i = 0; i < x.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; x[i] = ((seed / 0x7fffffff) * 2 - 1) * 0.0002; }
    for (let i = 0; i < raw.length; i++) x[pad + i] += raw[i];
    const m = measure(key[0], x, sr);
    rec = { set, voice, model, key, ok: m.ok, reason: m.reason, ft: m.ft, f0: m.f0, f3: m.f3, f3n: m.f3n, snr: m.snr };
  } catch (err) {
    rec = { set, voice, model, key, ok: false, reason: 'error ' + err.message };
  }
  out[file] = rec;
}
const names = Object.keys(out).sort();
fs.writeFileSync(outFile, '{\n' + names.map((k) => JSON.stringify(k) + ':' + JSON.stringify(out[k])).join(',\n') + '\n}\n');
const bad = names.filter((k) => !out[k].ok);
console.log(names.length, 'clips,', bad.length, 'rejected');
for (const f of bad.slice(0, 30)) console.log('  ', f, out[f].reason);
