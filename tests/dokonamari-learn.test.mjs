// Tests for the part of "dokonamari" that learns from players' answers:
// what is remembered (learn.js), how it changes the guess (guess.js), and the
// server function that keeps it (netlify/functions/dokonamari.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getStore } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import { LETTERS, DIMS, vectorise } from '../public/dokonamari/js/analyze.js';
import { MODEL } from '../public/dokonamari/js/model.js';
import { infer, verdict, isHit } from '../public/dokonamari/js/guess.js';
import { SIG, CAP, packVec, unpackVec, emptyState, cleanPlay, playVectors, addPlay, readState } from '../public/dokonamari/js/learn.js';
import { handle, wasHit } from '../netlify/functions/dokonamari.mjs';

/** The numbers of a recording that sits exactly on a reference reading. */
function typicalFt(letter, reading) {
  const ref = MODEL.letters[letter].v[reading];
  const ft = {};
  DIMS.forEach((d, i) => {
    const v = ref.mu[i];
    if (v == null) return;
    ft[d.k] = d.tr === 'log' ? Math.exp(v) : d.tr === 'sqrt' ? v * v : d.tr === 'hz' ? 2 ** v : v;
  });
  return ft;
}
const READINGS = {
  jp: ['ee', 'shi', 'eichi', 'jee', 'aaru', 'zetto'],
  us: ['ei', 'si', 'eitch', 'jei', 'ar', 'zi'],
  usZed: ['ei', 'si', 'eitch', 'jei', 'ar', 'zed'],
  vn: ['a', 'se', 'hat', 'zi_vi', 'ero', 'zet_vi'],
};
const letters = (readings) => Object.fromEntries(LETTERS.map((L, i) => [L, { ft: typicalFt(L, readings[i]), f3: 0, f3n: 0 }]));
const meas = (readings) => Object.fromEntries(LETTERS.map((L, i) => [L, { ok: true, ft: typicalFt(L, readings[i]), f3: 0, f3n: 0 }]));
/** A round as the page sends it. */
const round = (readings, answer, said = 'no', guess = { kind: 'country', cc: 'US', region: 'eng', p: 0.6 }) => ({
  sig: SIG, said, answer, guess,
  letters: Object.fromEntries(LETTERS.map((L, i) => [L, { ...typicalFt(L, readings[i]), f0: 150, f3: 0, f3n: 0, snr: 40 }])),
});
/** State after `n` players from `cc` who all read like `readings`. */
function taught(plays) {
  const state = emptyState();
  let seed = 1;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (const [cc, readings, n] of plays) for (let i = 0; i < n; i++) addPlay(state, { answer: cc, hit: false, vecs: playVectors(letters(readings)) }, rand);
  return state;
}
const p = (post, g) => (post.groups.find((x) => x.g === g) || { p: 0 }).p;

test('examples survive being stored one byte per number', () => {
  const vec = vectorise(typicalFt('Z', 'zetto'));
  const back = unpackVec(packVec(vec));
  assert.equal(back.length, DIMS.length);
  DIMS.forEach((d, i) => {
    if (Number.isNaN(vec[i])) assert.ok(Number.isNaN(back[i]), `${d.k} stays "does not apply"`);
    else assert.ok(Math.abs(back[i] - vec[i]) <= d.floor / 8, `${d.k}: ${vec[i]} -> ${back[i]}`);
  });
  assert.equal(packVec(vec).length, 48);
  assert.equal(unpackVec('not base64!'), null);
  assert.equal(unpackVec(btoa('short')), null);
});

test('a round from a page is checked before anything is kept', () => {
  const ok = cleanPlay(round(READINGS.jp, 'JP', 'yes'));
  assert.equal(ok.answer, 'JP');
  assert.deepEqual(Object.keys(ok.letters), LETTERS);
  assert.equal(cleanPlay(null), null);
  assert.equal(cleanPlay({ ...round(READINGS.jp, 'JP'), sig: 'another version' }), null);
  assert.equal(cleanPlay({ ...round(READINGS.jp, 'JP'), said: 'maybe' }), null);
  assert.equal(cleanPlay(round(READINGS.jp, 'Japan')), null, 'answers are country codes');
  assert.equal(cleanPlay(round(READINGS.jp, null, 'yes')).answer, null, 'a yes without a country is fine');
  // Nonsense numbers and extra fields are dropped, not stored.
  const odd = round(READINGS.jp, 'JP');
  odd.letters.A.v1_f1a = 'DROP TABLE';
  odd.letters.A.note = 'x'.repeat(50);
  odd.letters.C.dur = 1e12;
  const cleaned = cleanPlay(odd);
  assert.equal(cleaned.letters.A.ft.v1_f1a, undefined);
  assert.equal(cleaned.letters.A.ft.note, undefined);
  assert.equal(cleaned.letters.C, undefined, 'a letter without a usable length is left out');
  const two = round(READINGS.jp, 'JP');
  for (const L of ['C', 'H', 'J', 'R']) delete two.letters[L];
  assert.equal(cleanPlay(two), null, 'too few letters to learn from');
});

test('the summary keeps a bounded sample per country and counts everything', () => {
  const state = taught([['JP', READINGS.jp, CAP + 50], ['TH', READINGS.vn, 2]]);
  addPlay(state, { answer: null, hit: true, vecs: playVectors(letters(READINGS.us)) });
  addPlay(state, { answer: 'other', hit: false, vecs: playVectors(letters(READINGS.us)) });
  assert.equal(state.plays, CAP + 54);
  assert.equal(state.hits, 1);
  assert.equal(state.c.JP.n, CAP + 50);
  assert.equal(state.c.JP.ex.length, CAP);
  assert.equal(state.c.other, undefined);
  assert.ok(JSON.stringify(state).length < 60000, `summary is ${JSON.stringify(state).length} bytes`);
  const k = readState(state);
  assert.equal(k.plays, CAP + 54);
  assert.equal(k.recentN, 100);
  assert.equal(k.countries.JP.ex.Z.length, CAP);
  assert.equal(readState({ ...state, sig: 'other measurements' }), null);
  assert.equal(readState({ ...state, v: 99 }), null);
  assert.equal(readState('junk'), null);
});

test('with nothing learned the guess is exactly the built-in one', () => {
  const a = infer(meas(READINGS.jp));
  const b = infer(meas(READINGS.jp), undefined, undefined, readState(emptyState()));
  assert.deepEqual(b.groups, a.groups);
  assert.deepEqual(b.heard, a.heard);
});

test('who plays shifts who is expected', () => {
  // Reads the American way; the more Americans have played, the surer the guess.
  const before = infer(meas(READINGS.us));
  const after = infer(meas(READINGS.us), undefined, undefined, readState(taught([['US', READINGS.us, 30]])));
  assert.equal(after.groups[0].g, 'us');
  assert.ok(p(after, 'us') > p(before, 'us'), `${p(before, 'us')} -> ${p(after, 'us')}`);
});

test('a country the table gets wrong is learned from its players', () => {
  // Suppose Japan mostly said "zed" and read the rest the American way.
  const before = infer(meas(READINGS.usZed));
  assert.notEqual(before.groups[0].g, 'jp');
  const after = infer(meas(READINGS.usZed), undefined, undefined, readState(taught([['JP', READINGS.usZed, 25]])));
  assert.equal(after.groups[0].g, 'jp');
  assert.equal(verdict(after).cc, 'JP');
});

test('a country missing from the table becomes guessable once a few people from it have played', () => {
  const thai = meas(READINGS.vn); // stands in for a way of reading the table does not know as Thai
  const before = infer(thai);
  assert.equal(before.groups.find((x) => x.g === 'TH'), undefined);
  const two = infer(thai, undefined, undefined, readState(taught([['TH', READINGS.vn, 2]])));
  assert.equal(two.groups.find((x) => x.g === 'TH'), undefined, 'two players are not enough');
  const many = infer(thai, undefined, undefined, readState(taught([['TH', READINGS.vn, 12]])));
  assert.equal(many.groups[0].g, 'TH');
  const v = verdict(many);
  assert.equal(v.cc, 'TH');
  assert.equal(v.region, 'sea');
  assert.ok(isHit(v, 'TH') && !isHit(v, 'VN'));
});

test('a multi-country group is shown as the country most of its players came from', () => {
  const spanish = ['a', 'se', 'atche', 'xota', 'erre', 'seta'];
  const before = infer(meas(spanish));
  assert.equal(before.groups.find((x) => x.g === 'mx').cc, 'MX');
  const after = infer(meas(spanish), undefined, undefined, readState(taught([['AR', spanish, 9], ['MX', spanish, 2]])));
  assert.equal(after.groups.find((x) => x.g === 'mx').cc, 'AR');
});

test('a few wrong answers do not overturn a clear case', () => {
  const liars = taught([['KR', READINGS.jp, 3], ['JP', READINGS.jp, 20]]);
  const post = infer(meas(READINGS.jp), undefined, undefined, readState(liars));
  assert.equal(post.groups[0].g, 'jp');
});

test('server: decides hits itself', () => {
  const g = (kind, cc, region) => ({ kind, cc, region });
  assert.equal(wasHit({ answer: 'JP', said: 'no', guess: g('country', 'JP', 'eas') }), true);
  assert.equal(wasHit({ answer: 'KR', said: 'yes', guess: g('country', 'JP', 'eas') }), false);
  assert.equal(wasHit({ answer: 'KR', said: 'yes', guess: g('region', 'JP', 'eas') }), true);
  assert.equal(wasHit({ answer: null, said: 'yes', guess: g('region', 'JP', 'eas') }), true);
  assert.equal(wasHit({ answer: 'other', said: 'no', guess: g('country', 'JP', 'eas') }), false);
});

/** In memory, with "write only if unchanged" done properly, as the real store promises. */
function memoryStore() {
  const data = new Map();
  let tick = 0;
  const later = () => new Promise((r) => setImmediate(r));
  return {
    data,
    async get(key) { await later(); const e = data.get(key); return e ? JSON.parse(e.body) : null; },
    async getWithMetadata(key) { await later(); const e = data.get(key); return e ? { data: JSON.parse(e.body), etag: e.etag, metadata: {} } : null; },
    async setJSON(key, value, opts = {}) {
      await later();
      const e = data.get(key);
      if (opts.onlyIfNew && e) return { modified: false };
      if (opts.onlyIfMatch && (!e || e.etag !== opts.onlyIfMatch)) return { modified: false };
      const etag = `"${++tick}"`;
      data.set(key, { body: JSON.stringify(value), etag });
      return { modified: true, etag };
    },
  };
}
const post = (body) => new Request('https://example.test/api/dokonamari', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
const get = () => new Request('https://example.test/api/dokonamari');

test('server: rounds arriving together are all counted', async () => {
  const store = memoryStore();
  const replies = await Promise.all(Array.from({ length: 12 }, (_, i) => handle(post(round(READINGS.jp, i % 3 ? 'JP' : 'KR', 'no')), store)));
  const queued = replies.filter((r) => r.status === 202).length;
  assert.ok(replies.every((r) => r.status === 200 || r.status === 202));
  const state = await (await handle(get(), store)).json();
  assert.equal(state.plays + queued, 12, 'nothing silently lost');
  assert.ok(queued <= 2, `${queued} rounds missed the summary`);
  assert.equal([...store.data.keys()].filter((k) => k.startsWith('plays/')).length, 12, 'every round is kept on its own as well');
  const raw = JSON.parse(store.data.get([...store.data.keys()].find((k) => k.startsWith('plays/'))).body);
  assert.deepEqual(Object.keys(raw).sort(), ['answer', 'guess', 'hit', 'letters', 'said', 't']);
});

test('server: refuses what it should', async () => {
  const store = memoryStore();
  assert.equal((await handle(post('{not json'), store)).status, 400);
  assert.equal((await handle(post({ hello: 'world' }), store)).status, 422);
  assert.equal((await handle(post(round(READINGS.jp, 'ZZ')), store)).status, 422, 'a country that is not on the list');
  assert.equal((await handle(post('x'.repeat(20000)), store)).status, 413);
  assert.equal((await handle(new Request('https://example.test/api/dokonamari', { method: 'DELETE' }), store)).status, 405);
  assert.equal(store.data.size, 0, 'nothing was stored');
  const empty = await handle(get(), store);
  assert.equal(empty.status, 200);
  assert.equal((await empty.json()).plays, 0);
});

test('server: works against the real storage library, and a page can use what comes back', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dokonamari-blobs-'));
  const server = new BlobsServer({ directory: dir, token: 'local' });
  const { port } = await server.start();
  try {
    const store = getStore({ edgeURL: `http://localhost:${port}`, name: 'dokonamari', token: 'local', siteID: 'local' });
    for (let i = 0; i < 12; i++) {
      const r = await handle(post(round(READINGS.vn, 'TH', 'no', { kind: 'country', cc: 'VN', region: 'sea', p: 0.7 })), store);
      assert.equal(r.status, 200);
    }
    const res = await handle(get(), store);
    assert.match(res.headers.get('cache-control'), /max-age=\d+/);
    const state = await res.json();
    assert.equal(state.plays, 12);
    assert.equal(state.hits, 0);
    assert.equal(state.c.TH.n, 12);
    const { blobs } = await store.list({ prefix: 'plays/' });
    assert.equal(blobs.length, 12);
    // The page's side: what was a Vietnamese guess is now a Thai one.
    const guess = infer(meas(READINGS.vn), undefined, undefined, readState(state));
    assert.equal(guess.groups[0].g, 'TH');
  } finally {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
