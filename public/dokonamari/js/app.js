// Screen flow: intro -> record seven words -> thinking -> questions -> result.

import { I18N, pickLang, countryName, countryInSentence, flag } from './i18n.js';
import { Mic } from './recorder.js';
import { WORDS, measure, tells, featureVector } from './analyze.js';
import { infer, verdict, modelGuess, COUNTRY_REGION, regionOfCountry } from './guess.js';
import { drawPrint, shareCard } from './card.js';
import { CONFIG } from './config.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SCREENS = ['intro', 'rec', 'think', 'ask', 'result'];
const RETRY_KEY = { novoice: 'reNovoice', noisy: 'reNoisy', short: 'reShort', long: 'reLong' };
// Habits that mark English learned as a foreign language (drawn in the warm colour).
const MARKED = new Set(['th_s', 'th_t', 'sh', 'ep', 'f_weak', 'vot_short']);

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
  tl: null, post: null, v: null, mg: null, keys: [],
  thinkKey: null, wake: null, skipped: false,
  stage: null, // which question is on screen: c | pick | m
  busy: false,
  ans: { c: null, cHit: null, m: null, mHit: null },
  sent: false,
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
  const priv = CONFIG.endpoint ? T.privacySend : T.privacyLocal;
  $('privacy').textContent = priv;
  $('privacy2').textContent = priv;
  if (S.screen === 'rec') { renderWord(); setStatus(...S.status); }
  if (S.screen === 'think' && S.thinkKey) $('th-msg').textContent = T.tell[S.thinkKey];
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
  const w = WORDS[Math.min(S.idx, WORDS.length - 1)];
  $('word').textContent = w;
  $('gloss').textContent = T.gloss[w] || '';
  $('count').textContent = T.wordN(Math.min(S.idx + 1, WORDS.length), WORDS.length);
  $('pips').innerHTML = WORDS.map((_, i) => `<i class="${i < S.idx ? 'done' : i === S.idx ? 'now' : ''}"></i>`).join('');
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
  if (S.idx >= WORDS.length) { finish(); return; }
  renderWord();
  setStatus(statusKey, warn ? 'warn' : '');
  await sleep(200); // let the tail of the previous word die away
  if (my !== S.token || !S.mic) return;
  let rec;
  try {
    rec = await S.mic.listen({ onStart: () => { if (my === S.token) setStatus('hearing', 'hearing'); } });
  } catch (e) {
    return; // cancelled by "back" or by leaving the screen
  }
  if (my !== S.token) return;
  const w = WORDS[S.idx];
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
  delete S.meas[WORDS[S.idx]];
  S.tries[WORDS[S.idx]] = 0;
  runWord();
});

/* ---------- thinking ---------- */

function salient(tl) {
  const out = [];
  if (tl.th) {
    if (tl.th.s >= 0.6) out.push('th_s');
    else if (tl.th.t >= 0.45) out.push('th_t');
    else if (tl.th.th >= 0.75) out.push('th_ok');
  }
  if (tl.sh && tl.sh.sh >= 0.6) out.push('sh');
  if (tl.ep && tl.ep.count >= 1) out.push('ep');
  if (tl.f && tl.f.weak >= 0.7) out.push('f_weak');
  if (tl.vot) {
    if (tl.vot.short >= 0.65) out.push('vot_short');
    else if (tl.vot.long >= 0.75) out.push('vot_long');
  }
  if (tl.rh) {
    if (tl.rh.r >= 0.7) out.push('rh');
    else if (tl.rh.none >= 0.75) out.push('rh_none');
  }
  if (tl.flap) {
    if (tl.flap.flap >= 0.7) out.push('flap');
    else if (tl.flap.t >= 0.75) out.push('flap_t');
  }
  if (!out.length) out.push('plain');
  // Most telling first.
  return out.sort((a, b) => Number(MARKED.has(b)) - Number(MARKED.has(a)));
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
  S.tl = tells(S.meas);
  S.post = infer(S.tl);
  S.v = verdict(S.post);
  S.keys = salient(S.tl);
  S.mg = modelGuess(S.tl, S.keys.filter((k) => MARKED.has(k)).length);
  if (location.hash === '#debug') console.log('dokonamari', JSON.stringify({ features: featureVector(S.meas, S.tl), groups: S.post.groups.slice(0, 5), verdict: S.v, model: S.mg }));
  S.skipped = false;
  S.thinkKey = null;
  $('th-msg').textContent = '';
  show('think');
  drawPrint($('th-cv'), S.meas, WORDS);
  await pause(600);
  for (const key of S.keys.slice(0, 4)) {
    if (S.skipped) break;
    S.thinkKey = key;
    const el = $('th-msg');
    el.textContent = T.tell[key];
    el.classList.remove('in');
    void el.offsetWidth; // restart the entrance animation
    el.classList.add('in');
    await pause(1900);
  }
  S.thinkKey = null;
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
  S.ans = { c: null, cHit: null, m: null, mHit: null };
  S.stage = 'c';
  S.busy = false;
  show('ask');
  renderQuestion();
}

function renderQuestion() {
  const total = S.mg ? 2 : 1;
  const o = $('q-o');
  o.innerHTML = '';
  $('q-r').textContent = '';
  $('q-r').className = 'qr';
  if (S.stage === 'c') {
    const name = guessName();
    $('q-n').textContent = T.qN(1, total);
    $('q-q').textContent = S.v.kind === 'country' && S.v.p >= 0.55 ? T.qC(name) : T.qCu(name);
    $('q-c').textContent = T.conf(Math.round(S.v.p * 100));
    o.append(
      button(T.yes, 'hot', () => {
        S.ans.c = S.v.kind === 'country' ? S.v.cc : null;
        S.ans.cHit = true;
        feedback(true, afterCountry);
      }),
      button(T.no, '', () => { S.stage = 'pick'; renderQuestion(); }),
      button(T.secret, 'ghost', () => { S.ans.cHit = null; afterCountry(); }),
    );
  } else if (S.stage === 'pick') {
    $('q-n').textContent = T.qN(1, total);
    $('q-q').textContent = T.pick;
    $('q-c').textContent = T.pickHint;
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
      S.ans.cHit = false;
      feedback(false, afterCountry);
    });
    ok.disabled = true;
    sel.addEventListener('change', () => { ok.disabled = !sel.value; });
    o.append(sel, ok, button(T.noAns, 'ghost', () => { S.ans.c = null; S.ans.cHit = false; afterCountry(); }));
  } else if (S.stage === 'm') {
    const us = S.mg.model === 'us';
    $('q-n').textContent = T.qN(2, 2);
    $('q-q').textContent = S.mg.p >= 0.7 ? (us ? T.qMus : T.qMgb) : (us ? T.qMusU : T.qMgbU);
    $('q-c').textContent = T.conf(Math.round(S.mg.p * 100));
    o.append(
      button(T.yes, 'hot', () => { S.ans.m = S.mg.model; S.ans.mHit = true; feedback(true, showResult); }),
      button(us ? T.mOtherGb : T.mOtherUs, '', () => { S.ans.m = us ? 'gb' : 'us'; S.ans.mHit = false; feedback(false, showResult); }),
      button(T.mNo, 'ghost', () => { S.ans.m = 'none'; S.ans.mHit = null; showResult(); }),
    );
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

function afterCountry() {
  // The bonus question only makes sense for people who learned English as a
  // foreign language.
  const known = S.ans.c && S.ans.c !== 'other' ? regionOfCountry(S.ans.c) : null;
  const region = known || (S.ans.cHit === false ? null : S.v.region);
  if (S.mg && region !== 'eng') { S.stage = 'm'; renderQuestion(); } else showResult();
}

$('q-skip').addEventListener('click', () => { if (!S.busy) showResult(); });

/* ---------- result ---------- */

function score() {
  const marks = [S.ans.cHit, S.ans.mHit].filter((v) => v !== null);
  return { n: marks.length, c: marks.filter(Boolean).length };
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
  const { n, c } = score();
  $('r-flag').textContent = S.v.kind === 'country' ? flag(S.v.cc) : '';
  $('r-big').textContent = T.resC(name);
  $('r-score').textContent = n ? T.score(c, n) : T.conf(Math.round(S.v.p * 100));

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
  if (S.mg && S.ans.m !== null) {
    const label = { us: T.mUs, gb: T.mGb, none: T.mNo };
    addRow(T.rowM, label[S.mg.model], label[S.ans.m], S.ans.mHit);
  }

  const ul = $('r-tells');
  ul.innerHTML = '';
  for (const key of S.keys) {
    const li = document.createElement('li');
    li.textContent = T.tellShort[key];
    if (!MARKED.has(key)) li.className = 'native';
    ul.append(li);
  }
  drawPrint($('r-cv'), S.meas, WORDS);
}

function shareText() {
  const { n, c } = score();
  return `${T.shareT(guessName())}${n ? ' ' + T.score(c, n) : ''} ${T.tag}`;
}

function cardBlob() {
  const { n, c } = score();
  const canvas = shareCard({
    title: T.title,
    label: T.resLbl,
    verdictText: T.resC(guessName()),
    flagText: S.v.kind === 'country' ? flag(S.v.cc) : '',
    sub: n ? T.score(c, n) : T.conf(Math.round(S.v.p * 100)),
    tellLines: S.keys.map((k) => T.tellShort[k]),
    meas: S.meas,
    words: WORDS,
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

/** Send the round to the learning backend, if one is configured. Never includes audio. */
function submit() {
  if (!CONFIG.endpoint || S.sent) return;
  const { n } = score();
  if (!n) return; // only rounds with at least one answer teach the model anything
  S.sent = true;
  const body = {
    v: CONFIG.version,
    features: featureVector(S.meas, S.tl),
    guess: { kind: S.v.kind, group: S.v.g, country: S.v.cc, region: S.v.region, p: +S.v.p.toFixed(3) },
    model: S.mg,
    answers: S.ans,
  };
  try {
    fetch(CONFIG.endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
  } catch (e) { /* offline: the round is simply not recorded */ }
}

/* ---------- wiring ---------- */

$('go').addEventListener('click', start);
$('again').addEventListener('click', start);
window.addEventListener('resize', () => {
  if (S.screen === 'result') drawPrint($('r-cv'), S.meas, WORDS);
  if (S.screen === 'think') drawPrint($('th-cv'), S.meas, WORDS);
});

applyLang();
