// Screen flow: intro -> record six letters -> thinking -> question -> result.

import { I18N, pickLang, countryName, countryInSentence, flag } from './i18n.js';
import { Mic } from './recorder.js';
import { LETTERS, measure, featureVector } from './analyze.js';
import { infer, verdict, isHit, readers, GROUPS, COUNTRY_REGION } from './guess.js';
import { readState, SIG } from './learn.js';
import { drawPrint, shareCard } from './card.js';
import { CONFIG } from './config.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SCREENS = ['intro', 'rec', 'think', 'ask', 'result'];
const RETRY_KEY = { novoice: 'reNovoice', noisy: 'reNoisy', short: 'reShort', long: 'reLong' };
const UNSURE = 0.35; // below this, the closest reading is shown with a question mark
const FAINT = 0.12; // below this, no known reading fits at all

let lang = pickLang();
let T = I18N[lang];

const S = {
  screen: 'intro',
  mic: null,
  meas: {},
  idx: 0,
  tries: {},
  token: 0, // bumps whenever the current recording attempt is abandoned
  status: ['sayIt', ''],
  post: null, v: null, order: [],
  thinkLetter: null, wake: null, skipped: false,
  stage: null, // which question is on screen: c | pick
  busy: false,
  ans: { c: null, cHit: null, said: null },
  sent: false,
  // What earlier players have taught the game. `online` is null until the
  // server has answered, then true or false; when false nothing is sent.
  learned: null,
  online: CONFIG.endpoint ? null : false,
  taught: false, // this round was accepted by the server
};

/* ---------- language ---------- */

function applyLang() {
  T = I18N[lang];
  document.documentElement.lang = lang;
  document.title = `${T.title} | ${T.tagline.join('')}`;
  document.querySelectorAll('[data-t]').forEach((el) => {
    const v = T[el.dataset.t];
    if (typeof v === 'string') el.textContent = v;
    // Phrase lists wrap between phrases, never inside one.
    else if (Array.isArray(v)) el.replaceChildren(...v.map((part) => Object.assign(document.createElement('span'), { className: 'phr', textContent: part })));
  });
  $('langs').querySelectorAll('button').forEach((b) => {
    b.classList.toggle('on', b.dataset.lang === lang);
    b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
  });
  const priv = S.online === false ? T.privacyLocal : T.privacySend;
  $('privacy').textContent = priv;
  $('privacy2').textContent = priv;
  $('how3').textContent = S.online ? T.how3Learn : T.how3;
  renderLearned();
  if (S.screen === 'rec') { renderWord(); setStatus(...S.status); }
  if (S.screen === 'think' && S.thinkLetter) $('th-msg').textContent = heardLine(S.thinkLetter, true);
  if (S.screen === 'ask' && !S.busy) renderQuestion();
  if (S.screen === 'result') renderResult();
}

$('langs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-lang]');
  if (!b || b.dataset.lang === lang) return;
  lang = b.dataset.lang;
  try { localStorage.setItem('dn_lang', lang); } catch (err) { /* private mode */ }
  applyLang();
});

function show(id) {
  for (const s of SCREENS) $(s).hidden = s !== id;
  S.screen = id;
  window.scrollTo(0, 0);
}

/* ---------- what earlier players taught the game ---------- */

function renderLearned() {
  const el = $('learned');
  el.hidden = !S.online;
  if (S.online) {
    const k = S.learned;
    if (!k || !k.plays) el.textContent = T.learnedNone;
    else {
      // A hit rate over a handful of players says nothing; wait for a few dozen.
      el.textContent = T.learnedN(k.plays) + (k.recentN >= 30 ? ' ' + T.learnedRate(k.recentN, Math.round((100 * k.recentHits) / k.recentN)) : '');
    }
  }
  $('r-learn').hidden = !S.taught;
  $('r-learn').textContent = T.taught;
}

async function loadLearned() {
  if (!CONFIG.endpoint) return;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    const res = await fetch(CONFIG.endpoint, { signal: ctl.signal, headers: { accept: 'application/json' } });
    clearTimeout(timer);
    if (!res.ok) throw new Error(String(res.status));
    const state = await res.json();
    if (!state || typeof state !== 'object' || !('plays' in state)) throw new Error('not the learning server');
    S.learned = readState(state); // null if it was gathered by another version of the page
    S.online = true;
    // Digest the examples now, while the player reads the intro, not mid-game.
    if (S.learned) setTimeout(() => { try { infer({}, undefined, undefined, S.learned); } catch (e) { S.learned = null; } }, 400);
  } catch (e) {
    S.online = false; // no server here (or offline): play on built-in knowledge, send nothing
  }
  applyLang();
}

let toastTimer = 0;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2200);
}

/* ---------- recording ---------- */

let level = 0;
let levelQueued = false;
function setLevel(v) {
  level = v;
  if (levelQueued) return;
  levelQueued = true;
  requestAnimationFrame(() => {
    levelQueued = false;
    $('ring').style.setProperty('--lv', level.toFixed(2));
  });
}

async function start() {
  const go = $('go');
  go.disabled = true;
  $('again').disabled = true;
  $('err').hidden = true;
  const mic = new Mic();
  try {
    await mic.open();
  } catch (e) {
    const key = e.code === 'missing' ? 'micMissing' : e.code === 'insecure' ? 'micInsecure' : 'micDenied';
    show('intro');
    $('err').textContent = T[key];
    $('err').hidden = false;
    go.disabled = false;
    $('again').disabled = false;
    return;
  }
  go.disabled = false;
  $('again').disabled = false;
  mic.onLevel = setLevel;
  S.mic = mic;
  S.meas = {};
  S.idx = 0;
  S.tries = {};
  S.sent = false;
  show('rec');
  runWord();
}

function renderWord() {
  $('word').textContent = LETTERS[Math.min(S.idx, LETTERS.length - 1)];
  $('gloss').textContent = T.recHint;
  $('count').textContent = T.wordN(Math.min(S.idx + 1, LETTERS.length), LETTERS.length);
  $('pips').innerHTML = LETTERS.map((_, i) => `<i class="${i < S.idx ? 'done' : i === S.idx ? 'now' : ''}"></i>`).join('');
  $('back').disabled = S.idx === 0;
}

function setStatus(key, cls) {
  S.status = [key, cls];
  $('status').textContent = T[key];
  $('status').className = 'status' + (cls === 'warn' ? ' warn' : '');
  $('ring').className = 'ring' + (cls && cls !== 'warn' ? ' ' + cls : '');
}

async function runWord(statusKey = 'sayIt', warn = false) {
  const my = ++S.token;
  if (S.idx >= LETTERS.length) { finish(); return; }
  renderWord();
  setStatus(statusKey, warn ? 'warn' : '');
  await sleep(200); // let the tail of the previous letter die away
  if (my !== S.token || !S.mic) return;
  let rec;
  try {
    rec = await S.mic.listen({ onStart: () => { if (my === S.token) setStatus('hearing', 'hearing'); } });
  } catch (e) {
    return; // cancelled by "back" or by leaving the screen
  }
  if (my !== S.token) return;
  const w = LETTERS[S.idx];
  const m = measure(w, rec.samples, rec.sampleRate);
  delete m.sk; // large frame data, no longer needed
  if (!m.ok) {
    S.tries[w] = (S.tries[w] || 0) + 1;
    if (S.tries[w] <= 2) { runWord(RETRY_KEY[m.reason] || 'reNovoice', true); return; }
  }
  S.meas[w] = m;
  setStatus('gotIt', 'ok');
  await sleep(450);
  if (my !== S.token) return;
  S.idx++;
  runWord();
}

$('back').addEventListener('click', () => {
  if (S.idx === 0 || !S.mic) return;
  S.mic.cancel();
  S.idx--;
  delete S.meas[LETTERS[S.idx]];
  S.tries[LETTERS[S.idx]] = 0;
  runWord();
});

/* ---------- thinking ---------- */

/** How a letter sounded, in words: "Z" sounded like "zed" (common in ...). */
function heardLine(letter, long) {
  const h = S.post.heard[letter];
  if (!h || h.p < FAINT) return long ? T.heardUnknown(letter) : `${letter}  ${T.unknownReading}`;
  const how = T.reading[letter][h.v] || h.v;
  // Heard, but not clearly: name the closest reading with a question mark and leave it at that.
  if (h.p < UNSURE && !long) return `${letter}  ${how}${T.unknownReading}`;
  const gs = readers(letter, h.v);
  let where = '';
  if (gs.length && gs.length <= 3) where = gs.map((g) => (long ? countryInSentence : countryName)(GROUPS[g].cc, lang)).join(T.sep);
  else if (gs.length) {
    // Too many to list: name the region most of them are in.
    const count = {};
    for (const g of gs) count[GROUPS[g].region] = (count[GROUPS[g].region] || 0) + 1;
    const [reg, n] = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
    where = n * 2 >= gs.length ? T.andMore(T.regions[reg]) : T.manyPlaces;
  }
  if (long) return T.heardAs(letter, how) + (where ? ' ' + T.heardWhere(where) : '');
  return `${letter}  ${how}` + (where ? `  (${where})` : '');
}

/**
 * Letters in the order worth talking about: readings that point at the guess
 * come first, and among those the rarest ones (the real giveaways).
 */
function tellingOrder(post, v) {
  const rank = (L) => {
    const h = post.heard[L];
    if (!h || h.p < UNSURE) return 999;
    const gs = readers(L, h.v);
    return (gs.includes(v.g) ? 0 : 100) + (gs.length || 50);
  };
  return Object.keys(post.heard).sort((a, b) => rank(a) - rank(b));
}

function pause(ms) {
  return new Promise((res) => {
    const done = () => { clearTimeout(t); S.wake = null; res(); };
    const t = setTimeout(done, ms);
    S.wake = done;
  });
}

$('think').addEventListener('click', () => {
  S.skipped = true;
  if (S.wake) S.wake();
});

async function finish() {
  S.token++;
  if (S.mic) { S.mic.close(); S.mic = null; }
  setLevel(0);
  S.post = infer(S.meas, undefined, undefined, S.learned);
  if (S.post.letters < 3) {
    // Not enough came through to say anything.
    show('intro');
    $('err').textContent = T.tooFew;
    $('err').hidden = false;
    return;
  }
  S.v = verdict(S.post);
  S.order = tellingOrder(S.post, S.v);
  if (location.hash === '#debug') console.log('dokonamari', JSON.stringify({ features: featureVector(S.meas), heard: S.post.heard, groups: S.post.groups.slice(0, 5), verdict: S.v }));
  S.skipped = false;
  S.thinkLetter = null;
  $('th-msg').textContent = '';
  show('think');
  drawPrint($('th-cv'), S.meas, LETTERS);
  await pause(600);
  for (const letter of S.order.filter((L) => S.post.heard[L].p >= UNSURE).slice(0, 4)) {
    if (S.skipped) break;
    S.thinkLetter = letter;
    const el = $('th-msg');
    el.textContent = heardLine(letter, true);
    el.classList.remove('in');
    void el.offsetWidth; // restart the entrance animation
    el.classList.add('in');
    await pause(1900);
  }
  S.thinkLetter = null;
  startQuestions();
}

/* ---------- questions ---------- */

function guessName() {
  return S.v.kind === 'country' ? countryInSentence(S.v.cc, lang) : T.regions[S.v.region];
}

function button(label, cls, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn ' + cls;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

function startQuestions() {
  S.ans = { c: null, cHit: null, said: null };
  S.taught = false;
  S.stage = 'c';
  S.busy = false;
  show('ask');
  renderQuestion();
}

function renderQuestion() {
  const o = $('q-o');
  o.innerHTML = '';
  $('q-r').textContent = '';
  $('q-r').className = 'qr';
  if (S.stage === 'c') {
    const name = guessName();
    $('q-n').textContent = T.qLabel;
    $('q-q').textContent = S.v.kind === 'country' && S.v.p >= 0.55 ? T.qC(name) : T.qCu(name);
    $('q-c').textContent = T.conf(Math.round(S.v.p * 100));
    o.append(
      button(T.yes, 'hot', () => {
        S.ans.said = 'yes';
        S.ans.c = S.v.kind === 'country' ? S.v.cc : null;
        S.ans.cHit = true;
        // Right about the region: ask which country, so the AI can learn it.
        feedback(true, S.v.kind === 'country' ? showResult : () => { S.stage = 'pick'; renderQuestion(); });
      }),
      button(T.no, '', () => { S.ans.said = 'no'; S.ans.cHit = false; S.stage = 'pick'; renderQuestion(); }),
      button(T.secret, 'ghost', () => { S.ans.cHit = null; showResult(); }),
    );
  } else if (S.stage === 'pick') {
    $('q-n').textContent = T.qLabel;
    $('q-q').textContent = S.ans.said === 'yes' ? T.pickWhich : T.pick;
    $('q-c').textContent = S.ans.said === 'yes' ? T.pickWhichHint : T.pickHint;
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', T.pick);
    const ph = new Option(T.pickPh, '');
    ph.disabled = true;
    ph.selected = true;
    sel.add(ph);
    const list = Object.keys(COUNTRY_REGION)
      .map((cc) => ({ cc, name: countryName(cc, lang) }))
      .sort((a, b) => a.name.localeCompare(b.name, lang));
    for (const c of list) sel.add(new Option(`${flag(c.cc)} ${c.name}`, c.cc));
    sel.add(new Option(T.other, 'other'));
    const ok = button(T.pickOk, 'hot', () => {
      S.ans.c = sel.value;
      // Judge by the country named (it may be the very one that was guessed).
      if (sel.value !== 'other') S.ans.cHit = isHit(S.v, sel.value);
      if (S.ans.said === 'yes') showResult(); else feedback(S.ans.cHit, showResult);
    });
    ok.disabled = true;
    sel.addEventListener('change', () => { ok.disabled = !sel.value; });
    o.append(sel, ok, button(T.noAns, 'ghost', () => { S.ans.c = null; showResult(); }));
  }
}

async function feedback(hit, next) {
  S.busy = true;
  $('q-o').querySelectorAll('button, select').forEach((el) => { el.disabled = true; });
  const r = $('q-r');
  r.textContent = hit ? T.hit : T.thanks;
  r.className = 'qr ' + (hit ? 'hit' : 'miss');
  await sleep(1000);
  S.busy = false;
  next();
}

$('q-skip').addEventListener('click', () => { if (!S.busy) showResult(); });

/* ---------- result ---------- */

/** One line under the verdict: how the guess fared, or how sure it was. */
function scoreLine() {
  if (S.ans.cHit === true) return T.scoreHit;
  if (S.ans.cHit === false) return T.scoreMiss;
  return T.conf(Math.round(S.v.p * 100));
}

function truthName() {
  if (S.ans.c === 'other') return T.other;
  if (S.ans.c) return countryName(S.ans.c, lang);
  if (S.ans.cHit === true) return T.regions[S.v.region];
  return T.skipped;
}

function showResult() {
  show('result');
  renderResult();
  submit();
}

function renderResult() {
  const name = guessName();
  $('r-flag').textContent = S.v.kind === 'country' ? flag(S.v.cc) : '';
  $('r-big').textContent = T.resC(name);
  $('r-score').textContent = scoreLine();

  const rows = $('r-rows');
  rows.innerHTML = '';
  const addRow = (label, guess, truth, hit) => {
    const r = document.createElement('div');
    r.className = 'r';
    const k = document.createElement('span');
    k.className = 'k';
    k.textContent = label;
    const v = document.createElement('span');
    v.className = 'v';
    v.innerHTML = '<span><small></small><b></b></span><span><small></small><b></b></span>';
    const [s1, s2] = v.querySelectorAll('small');
    const [b1, b2] = v.querySelectorAll('b');
    s1.textContent = T.rowGuess; b1.textContent = guess;
    s2.textContent = T.rowTruth; b2.textContent = truth;
    const m = document.createElement('span');
    m.className = 'm' + (hit === true ? ' hit' : hit === false ? ' miss' : '');
    m.textContent = hit === true ? '✓' : hit === false ? '✗' : '–';
    r.append(k, v, m);
    rows.append(r);
  };
  addRow(T.rowC, S.v.kind === 'country' ? countryName(S.v.cc, lang) : name, truthName(), S.ans.cHit);

  const ul = $('r-tells');
  ul.innerHTML = '';
  for (const letter of LETTERS) {
    if (!S.post.heard[letter]) continue;
    const li = document.createElement('li');
    li.textContent = heardLine(letter, false);
    // Cool dot: a reading the guessed group really uses. Warm dot: one that surprised the AI.
    const h = S.post.heard[letter];
    if (h.p >= UNSURE && readers(letter, h.v).includes(S.v.g)) li.className = 'native';
    ul.append(li);
  }
  drawPrint($('r-cv'), S.meas, LETTERS);
}

function shareText() {
  return `${T.shareT(guessName())}${S.ans.cHit === null ? '' : ' ' + scoreLine()} ${T.tag}`;
}

function cardBlob() {
  const canvas = shareCard({
    title: T.title,
    label: T.resLbl,
    verdictText: T.resC(guessName()),
    flagText: S.v.kind === 'country' ? flag(S.v.cc) : '',
    sub: scoreLine(),
    tellLines: S.order.filter((L) => S.post.heard[L].p >= UNSURE).map((L) => heardLine(L, false)),
    meas: S.meas,
    words: LETTERS,
    footer: location.host + location.pathname.replace(/index\.html$/, ''),
  });
  return new Promise((res) => canvas.toBlob(res, 'image/png'));
}

$('share').addEventListener('click', async () => {
  const text = shareText();
  const url = location.origin + location.pathname.replace(/index\.html$/, '');
  try {
    const blob = await cardBlob();
    const file = blob ? new File([blob], 'dokonamari.png', { type: 'image/png' }) : null;
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text: `${text}\n${url}` });
      return;
    }
    if (navigator.share) {
      await navigator.share({ text, url });
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return; // the player closed the share sheet
  }
  const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  if (!window.open(intent, '_blank', 'noopener')) {
    try { await navigator.clipboard.writeText(`${text}\n${url}`); toast(T.copied); } catch (e) { /* nothing more to try */ }
  }
});

$('save').addEventListener('click', async () => {
  const blob = await cardBlob();
  if (!blob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'dokonamari.png';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(T.saved);
});

/** Send the answered round to the learning server, if there is one. Never includes audio. */
async function submit() {
  if (!S.online || S.sent) return;
  if (!S.ans.said) return; // only rounds with an answer teach the AI anything
  S.sent = true;
  const body = {
    sig: SIG,
    said: S.ans.said,
    answer: S.ans.c,
    guess: { kind: S.v.kind, cc: S.v.cc, region: S.v.region, p: +S.v.p.toFixed(3) },
    letters: featureVector(S.meas),
  };
  try {
    const res = await fetch(CONFIG.endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true });
    if (!res.ok) return;
    S.taught = true;
    renderLearned();
  } catch (e) { /* offline: the round is simply not recorded */ }
}

/* ---------- wiring ---------- */

$('go').addEventListener('click', start);
$('again').addEventListener('click', start);
window.addEventListener('resize', () => {
  if (S.screen === 'result') drawPrint($('r-cv'), S.meas, LETTERS);
  if (S.screen === 'think') drawPrint($('th-cv'), S.meas, LETTERS);
});

applyLang();
loadLearned();
