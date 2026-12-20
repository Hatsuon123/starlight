// Keeps what players teach the game (see public/dokonamari/js/learn.js).
//
//   GET  /api/dokonamari   the examples gathered so far, as JSON
//   POST /api/dokonamari   one answered round: measured numbers and the answer
//
// Nothing here ever receives audio. Each round is saved as its own entry (so
// the examples can be rebuilt or re-fitted later) and then folded into one
// summary entry, which is what pages download.
import { getStore } from '@netlify/blobs';
import { cleanPlay, playVectors, addPlay, emptyState, STATE_VERSION, SIG } from '../../public/dokonamari/js/learn.js';
import { isHit, COUNTRY_REGION } from '../../public/dokonamari/js/guess.js';

export const config = { path: '/api/dokonamari' };

const MAX_BODY = 12000; // bytes; a full round is about 3 kB
const TRIES = 8;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });

const fresh = (state) => (state && state.v === STATE_VERSION && state.sig === SIG ? state : emptyState());

/** Was the guess right? Worked out from the country when one was named, else the player's yes or no. */
export function wasHit(play) {
  const { answer, guess, said } = play;
  if (!answer || answer === 'other') return said === 'yes';
  return isHit(guess, answer);
}

/** `store` is a Netlify Blobs store (or anything with the same four methods). */
export async function handle(req, store, { now = () => new Date(), rand = Math.random } = {}) {
  if (req.method === 'GET') {
    const state = fresh(await store.get('state', { type: 'json' }));
    // Browsers and Netlify's CDN may reuse a copy for a couple of minutes;
    // nobody needs it fresher, and most visits then never reach this function.
    return json(state, 200, { 'cache-control': 'public, max-age=120', 'netlify-cdn-cache-control': 'public, max-age=120, stale-while-revalidate=600' });
  }
  if (req.method !== 'POST') return json({ error: 'method' }, 405, { allow: 'GET, POST' });

  const text = await req.text();
  if (text.length > MAX_BODY) return json({ error: 'too large' }, 413);
  let body;
  try { body = JSON.parse(text); } catch (e) { return json({ error: 'not json' }, 400); }
  const play = cleanPlay(body);
  if (!play) return json({ error: 'not a round this version understands' }, 422);
  if (play.answer && play.answer !== 'other' && !COUNTRY_REGION[play.answer]) return json({ error: 'unknown country' }, 422);
  const hit = wasHit(play);

  // 1. The round itself, kept as sent (numbers and answer; no address, no browser details).
  const t = now();
  const key = `plays/${t.toISOString().slice(0, 10)}/${t.getTime()}-${Math.floor(rand() * 1e9).toString(36)}`;
  await store.setJSON(key, { t: t.toISOString(), answer: play.answer, said: play.said, hit, guess: play.guess, letters: play.letters });

  // 2. The summary. Two rounds arriving together must not overwrite each
  //    other, so write only if nobody else has in the meantime, else retry.
  const vecs = playVectors(play.letters);
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const cur = await store.getWithMetadata('state', { type: 'json' });
    const state = addPlay(fresh(cur && cur.data), { answer: play.answer, hit, vecs }, rand);
    const res = cur && cur.etag ? await store.setJSON('state', state, { onlyIfMatch: cur.etag }) : await store.setJSON('state', state, { onlyIfNew: true });
    if (res.modified) return json({ ok: true, plays: state.plays });
    await sleep(15 + rand() * 60 * (attempt + 1)); // let the other writer finish
  }
  // Still saved under plays/; only the summary missed it.
  return json({ ok: true, queued: true }, 202);
}

export default async (req) => {
  try {
    return await handle(req, getStore({ name: 'dokonamari', consistency: 'strong' }));
  } catch (e) {
    console.error('dokonamari', e);
    return json({ error: 'unavailable' }, 503);
  }
};
