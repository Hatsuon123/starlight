// UI text. Country names come from Intl.DisplayNames, so only regions are listed here.

export const I18N = {
  ja: {
    title: 'どこなまり？',
    tagline: ['アルファベットを6文字読むだけで、', 'AIがあなたの出身を当てる。'],
    howTitle: 'あそびかた',
    how1: '静かな場所で、画面に出るアルファベットを1文字ずつ、いつもの読み方で読む',
    how2: 'AIが読み方のクセから「どこの国の人か」を当てる',
    how3: '本当の答えを教えて、答え合わせ',
    native: '英語っぽく読まなくて大丈夫。学校で習った、あなたの国の読み方で。',
    honest: 'まだ試作中のAIです。外れたら笑ってやってください。',
    privacyLocal: '声はこの端末の中だけで解析します。録音も結果も、どこにも送信しません。',
    privacySend: '声の解析はこの端末の中で行います。録音は送信しません。送るのは、解析した数値とあなたの答えだけです。',
    start: 'マイクをオンにしてはじめる',
    micDenied: 'マイクが使えませんでした。ブラウザの設定でマイクを許可してから、もう一度ためしてください。',
    micMissing: 'マイクが見つかりません。マイクのある端末でためしてください。',
    micInsecure: 'このページは https で開かないとマイクが使えません。',
    tooFew: 'うまく聞き取れた文字が少なすぎました。静かな場所で、もう一度ためしてください。',
    wordN: (i, n) => `${i} / ${n}`,
    recHint: 'いつもの読み方で',
    sayIt: '声に出して読んでね',
    hearing: '聞いてる…',
    gotIt: 'OK！',
    hint: '静かな場所で、ふつうの速さで。文字が出てから読んでね。',
    back: 'ひとつ戻る',
    reNovoice: 'うまく聞き取れなかった…もう一回',
    reNoisy: 'まわりの音が大きいかも…少し近づいて、もう一回',
    reShort: '短すぎて聞き取れなかった…もう一回',
    reLong: '長かったみたい…この1文字だけ読んでね',
    thinking: '読み方を分析中',
    skipHint: 'タップでスキップ',
    heardAs: (letter, how) => `「${letter}」は「${how}」と聞こえた…`,
    heardWhere: (where) => `${where}でよく聞く読み方…`,
    heardUnknown: (letter) => `「${letter}」は、知っているどの読み方とも違う…`,
    unknownReading: '？',
    manyPlaces: 'いろいろな国',
    andMore: (where) => `${where}など`,
    sep: '・',
    reading: {
      A: { ei: 'エイ', ee: 'エー', a: 'アー' },
      C: { si: 'スィー', shi: 'シー', ssi: 'ッシ', chi: 'チ', se: 'セ', tse_ru: 'ツェ', je: 'ジェ' },
      H: {
        eitch: 'エイチ（最後に母音なし）', heitch: 'ヘイチ', eichi: 'エイチ', etchi: 'エッチ', ash: 'アッシュ', ashe: 'アッシュ',
        ha: 'ハー', he: 'ヘ', akka: 'アッカ', atche: 'アチェ', aga: 'アガー', hat: 'ハッ',
      },
      J: {
        jei: 'ジェイ', jei_ko: 'ジェイ', jee: 'ジェー', zhi: 'ジ', zhi_ru: 'ジ', jot: 'ヨット', ye: 'イェー',
        xota: 'ホタ', zhota: 'ジョタ', ilunga: 'イ・ルンガ', zhe: 'ジェ', zi_vi: 'ズィ',
      },
      R: {
        ar: 'アー（r が響く）', ah: 'アー（r なし）', aaru: 'アール', al: 'アル', er_fr: 'エール（のどの r）', er_de: 'エア',
        er: 'エル', erre: 'エレ（巻き舌）', ehi: 'エヒ', re: 'レ', ero: 'エロー',
      },
      Z: {
        zi: 'ズィー', zed: 'ゼッド', zet: 'ゼット（最後に母音なし）', tset: 'ツェット', zetto: 'ゼット', jeteu: 'ジェトゥ',
        zeta: 'ゼータ', seta: 'セタ', ze: 'ゼー', zet_vi: 'ゼッ',
      },
    },
    qLabel: 'AIの予想',
    conf: (p) => `自信 ${p}%`,
    qC: (c) => `あなた…${c}の人でしょ？`,
    qCu: (c) => `うーん…${c}の人、かな？`,
    yes: '当たり',
    no: 'ちがう',
    secret: 'ひみつ',
    pick: '本当はどこの人？',
    pickHint: '育った国をえらんでね',
    pickPh: '国をえらぶ',
    pickOk: 'これで答える',
    other: 'その他の国',
    noAns: '答えない',
    hit: '当たり！',
    miss: 'はずれ…',
    thanks: '外れた！ 教えてくれてありがとう',
    toResult: 'とばして結果へ',
    regions: { eng: '英語圏', eas: '東アジア', sea: '東南アジア', sas: '南アジア', eur: 'ヨーロッパ', lat: '中南米', mea: '中東・アフリカ' },
    resLbl: 'AIの見立て',
    resC: (c) => `${c}の人`,
    scoreHit: 'AIの予想、当たり！',
    scoreMiss: 'AIの予想、はずれ…',
    rowC: '出身',
    rowGuess: '予想',
    rowTruth: '本当',
    skipped: '答えなし',
    seen: 'AIにはこう聞こえた',
    voiceprint: 'あなたの声の模様',
    langNote: '画面の言語や端末の設定は、判定に使っていません。',
    share: '結果をシェア',
    save: '画像を保存',
    saved: '画像を保存しました',
    copied: 'シェア用の文をコピーしました',
    again: 'もう一回やる',
    shareT: (c) => `アルファベットを6文字読んだら、AIに「${c}の人？」と言われた。`,
    tag: '#どこなまり',
    proto: '試作版',
  },
  en: {
    title: "Where's Your Accent From?",
    tagline: ['Read 6 letters of the alphabet. ', 'The AI guesses where you grew up.'],
    howTitle: 'How it works',
    how1: 'Somewhere quiet, read each letter on screen out loud, the way you normally say it',
    how2: 'The AI listens to how you read them and guesses your country',
    how3: 'Tell it the real answer to see how it did',
    native: 'No need to sound English. Say the letters the way you learned them at school, in your own language.',
    honest: 'This AI is an early prototype. If it misses, have a laugh at its expense.',
    privacyLocal: 'Your voice is analysed on this device only. Neither the recording nor the result is sent anywhere.',
    privacySend: 'Your voice is analysed on this device and the recording is never sent. Only the measured numbers and your answers are.',
    start: 'Turn on the mic and start',
    micDenied: 'The microphone could not be used. Allow microphone access in your browser settings and try again.',
    micMissing: 'No microphone was found. Try on a device that has one.',
    micInsecure: 'This page must be opened over https for the microphone to work.',
    tooFew: 'Too few letters came through clearly. Try again somewhere quiet.',
    wordN: (i, n) => `${i} / ${n}`,
    recHint: 'the way you usually say it',
    sayIt: 'Say it out loud',
    hearing: 'Listening…',
    gotIt: 'Got it!',
    hint: 'Somewhere quiet, at normal speed. Wait for the letter to appear before you say it.',
    back: 'Back one',
    reNovoice: 'I could not catch that… once more',
    reNoisy: 'It may be noisy around you… move closer and try once more',
    reShort: 'That was too short to catch… once more',
    reLong: 'That ran long… say just this one letter',
    thinking: 'Analysing how you read them',
    skipHint: 'Tap to skip',
    heardAs: (letter, how) => `"${letter}" sounded like "${how}"…`,
    heardWhere: (where) => `common in ${where}…`,
    heardUnknown: (letter) => `"${letter}" matched none of the readings I know…`,
    unknownReading: '?',
    manyPlaces: 'many places',
    andMore: (where) => `${where} and elsewhere`,
    sep: ', ',
    reading: {
      A: { ei: 'ay', ee: 'eh', a: 'ah' },
      C: { si: 'see', shi: 'shee', ssi: 'ssi', chi: 'chee', se: 'seh', tse_ru: 'tseh', je: 'jeh' },
      H: {
        eitch: 'aitch', heitch: 'haitch', eichi: 'ei-chi', etchi: 'et-chi', ash: 'ash', ashe: 'ash',
        ha: 'hah', he: 'heh', akka: 'acca', atche: 'ah-cheh', aga: 'ah-gah', hat: 'hat',
      },
      J: {
        jei: 'jay', jei_ko: 'jay', jee: 'jeh', zhi: 'zhee', zhi_ru: 'zhi', jot: 'yot', ye: 'yay',
        xota: 'hota', zhota: 'zhota', ilunga: 'i lunga', zhe: 'zheh', zi_vi: 'zee',
      },
      R: {
        ar: 'ar (r sounded)', ah: 'ah (no r)', aaru: 'aa-ru', al: 'al', er_fr: 'ehr (throat r)', er_de: 'eh-a',
        er: 'err', erre: 'erre (rolled)', ehi: 'eh-hee', re: 'reh', ero: 'eh-ruh',
      },
      Z: {
        zi: 'zee', zed: 'zed', zet: 'zet', tset: 'tset', zetto: 'zet-to', jeteu: 'je-teu',
        zeta: 'dzeta', seta: 'seta', ze: 'zeh', zet_vi: 'zet (soft)',
      },
    },
    qLabel: "The AI's guess",
    conf: (p) => `${p}% sure`,
    qC: (c) => `You… grew up in ${c}, right?`,
    qCu: (c) => `Hmm… ${c}, maybe?`,
    yes: 'Correct',
    no: 'Nope',
    secret: 'Secret',
    pick: 'Where are you really from?',
    pickHint: 'Choose the country you grew up in',
    pickPh: 'Choose a country',
    pickOk: 'Answer',
    other: 'Another country',
    noAns: 'Prefer not to say',
    hit: 'Correct!',
    miss: 'Missed…',
    thanks: 'Missed! Thanks for telling me',
    toResult: 'Skip to the result',
    regions: { eng: 'the English-speaking world', eas: 'East Asia', sea: 'Southeast Asia', sas: 'South Asia', eur: 'Europe', lat: 'Latin America', mea: 'the Middle East or Africa' },
    resLbl: "The AI's read",
    resC: (c) => `From ${c}`,
    scoreHit: 'The AI got it right!',
    scoreMiss: 'The AI missed…',
    rowC: 'Origin',
    rowGuess: 'guess',
    rowTruth: 'actual',
    skipped: 'no answer',
    seen: 'What the AI heard',
    voiceprint: 'Your voice pattern',
    langNote: 'Your screen language and device settings are not used for the guess.',
    share: 'Share the result',
    save: 'Save image',
    saved: 'Image saved',
    copied: 'Share text copied',
    again: 'Play again',
    shareT: (c) => `I read 6 letters of the alphabet and the AI asked: "from ${c}?"`,
    tag: '#WheresYourAccentFrom',
    proto: 'prototype',
  },
};

export function pickLang() {
  try {
    const saved = localStorage.getItem('dn_lang');
    if (saved && I18N[saved]) return saved;
  } catch (e) { /* storage unavailable */ }
  return (navigator.language || 'en').toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

export function countryName(cc, lang) {
  try {
    return new Intl.DisplayNames([lang], { type: 'region' }).of(cc) || cc;
  } catch (e) {
    return cc;
  }
}

const EN_THE = new Set(['US', 'GB', 'NL', 'PH', 'AE']);

/** Country name as it reads inside a sentence ("from the United States"). */
export function countryInSentence(cc, lang) {
  const name = countryName(cc, lang);
  return lang === 'en' && EN_THE.has(cc) ? `the ${name}` : name;
}

export function flag(cc) {
  if (!/^[A-Z]{2}$/.test(cc)) return '';
  return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
