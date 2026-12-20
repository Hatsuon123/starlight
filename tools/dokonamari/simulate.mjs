// Does the game get better as people play? A rehearsal with the synthetic voices.
//
// The voices are split five ways. Each fifth in turn plays the part of new
// players; the reference readings are fitted without them, and the other
// voices "play first", each telling the game where it is from. The new
// players are then guessed after 0, 10, 25 ... earlier players.
//
//   node tools/dokonamari/simulate.mjs [players.json] [--liars 0.1] [--unknown] [--shift 1] [--rounds 5]
//
// players.json  measurements the players are drawn from (default: feats.json).
//               Give a file measured under other conditions (a phone in a noisy
//               room, say) to see the game adapt to voices unlike its references.
// --liars x     that share of earlier players name a random wrong country
// --unknown     the Vietnamese-reading voices say they are from Thailand, a
//               country the built-in table does not know
// --shift x     every player's numbers are pushed off the references by x times
//               the smallest spread, always the same way (a crude stand-in for
//               "real voices on real phones do not sound like the references")
import { LETTERS, DIMS } from '../../public/dokonamari/js/analyze.js';
import { infer, GROUPS, COUNTRY_REGION } from '../../public/dokonamari/js/guess.js';
import { emptyState, addPlay, readState, playVectors } from '../../public/dokonamari/js/learn.js';
import { loadClips, SESSIONS, fit, clean } from './lib.mjs';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i < 0 ? dflt : args[i + 1]; };
const playersFile = args[0] && !args[0].startsWith('--') ? args[0] : undefined;
const liars = Number(opt('--liars', 0));
const rounds = Number(opt('--rounds', 5));
const unknown = args.includes('--unknown');
const shift = Number(opt('--shift', 0));
const STEPS = [0, 10, 25, 50, 100, 1e9];
const HOME = { us: 'US', 'us+zed': 'CA', gb: 'GB', au: 'AU', ja: 'JP', 'ja-alt': 'JP', ko: 'KR', fr: 'FR', de: 'DE', nl: 'NL', it: 'IT', es: 'ES', mx: 'MX', pt: 'BR', ru: 'RU', 'ru-alt': 'RU', tr: 'TR', vi: unknown ? 'TH' : 'VN' };

const ref = loadClips();
const good = clean(ref.clips.filter((c) => c.letter)).out;
const from = playersFile ? loadClips(playersFile) : ref;
const voices = Object.keys(ref.byVoice).sort();

// The same nudge for everybody: up for some numbers, down for others.
const nudge = DIMS.map((d, i) => (d.k === 'nuc' ? 0 : ((i * 7919) % 5 < 3 ? 1 : -1) * shift * d.floor));
function shifted(ft) {
  if (!shift) return ft;
  const out = { ...ft };
  DIMS.forEach((d, i) => {
    const v = ft[d.k];
    if (v == null) return;
    if (d.tr === 'log') out[d.k] = Math.exp(Math.log(Math.max(1, v)) + nudge[i]);
    else if (d.tr === 'sqrt') out[d.k] = Math.max(0, Math.sqrt(Math.max(0, v)) + nudge[i]) ** 2;
    else if (d.tr === 'hz') out[d.k] = v * 2 ** nudge[i];
    else out[d.k] = v + nudge[i];
  });
  return out;
}

// One player = one voice reading one country's alphabet.
const players = [];
for (const [set, keys, , label] of SESSIONS) {
  for (const v of voices) {
    const letters = {};
    for (const L of LETTERS) {
      const c = from.clips.find((q) => q.voice === v && q.set === set && q.key === keys[L]);
      if (c) letters[L] = { ft: shifted(c.ft), f3: c.f3, f3n: c.f3n };
    }
    if (Object.keys(letters).length < 5) continue;
    const meas = Object.fromEntries(Object.entries(letters).map(([L, o]) => [L, { ok: true, ...o }]));
    players.push({ voice: v, label, home: HOME[label], letters, meas });
  }
}

let seed = 20261220;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const countries = Object.keys(COUNTRY_REGION);

const tally = STEPS.map(() => ({ n: 0, hit: 0, by: {} }));
for (let round = 0; round < rounds; round++) {
  const order = shuffle(voices.slice());
  for (let fold = 0; fold < 5; fold++) {
    const held = new Set(order.filter((_, i) => i % 5 === fold));
    const model = fit(good.filter((c) => !held.has(c.voice)));
    const earlier = shuffle(players.filter((p) => !held.has(p.voice)));
    const fresh = players.filter((p) => held.has(p.voice));
    const state = emptyState();
    let played = 0;
    STEPS.forEach((step, s) => {
      while (played < Math.min(step, earlier.length)) {
        const p = earlier[played++];
        let answer = p.home;
        if (rnd() < liars) { do { answer = countries[Math.floor(rnd() * countries.length)]; } while (answer === p.home); }
        const top = infer(p.meas, model, undefined, readState(state)).groups[0];
        addPlay(state, { answer, hit: top.countries.includes(p.home), vecs: playVectors(p.letters) }, rnd);
      }
      const learned = readState(state);
      for (const p of fresh) {
        const top = infer(p.meas, model, undefined, learned).groups[0];
        const hit = top.countries.includes(p.home);
        const t = tally[s];
        t.n++; if (hit) t.hit++;
        const b = (t.by[p.label] ||= { n: 0, hit: 0 });
        b.n++; if (hit) b.hit++;
      }
    });
  }
}

const pct = (t) => `${((100 * t.hit) / t.n).toFixed(0)}%`.padStart(4);
console.log(`players drawn from ${playersFile || 'feats.json'}${liars ? `, ${liars * 100}% of earlier players lying` : ''}${unknown ? ', Vietnamese-reading voices say Thailand' : ''}${shift ? `, every number pushed off by ${shift} x its smallest spread` : ''}`);
console.log(`${players.length} players, ${rounds} reshuffles; a guess counts only if the player's own country is named`);
console.log('earlier players   ' + STEPS.map((s) => (s > 1e6 ? ' all' : String(s).padStart(4))).join('  '));
console.log('guessed right     ' + tally.map(pct).join('  '));
for (const label of Object.keys(HOME)) {
  if (!tally[0].by[label]) continue;
  console.log(`  ${(label + ' (' + HOME[label] + ')').padEnd(15)} ` + tally.map((t) => pct(t.by[label])).join('  '));
}
