# How `public/dokonamari/js/model.js` is made

`model.js` holds the reference readings of each letter ("zee", "zed", "zetto" ...). It is generated; do not edit it by hand.

1. **Clips.** Each letter was synthesised with text-to-speech voices of each language, one clip per voice and reading. `texts.tsv` lists what the voices were asked to read. The clips themselves are not in the repository.
2. **Measure.** `node tools/dokonamari/measure-clips.mjs <folder>` runs the page's own `measure()` on every clip and writes `feats.json` (numbers only). Needs ffmpeg. Rerun it whenever `analyze.js` changes what is measured.
3. **Fit.** `node tools/dokonamari/fit.mjs write` fits a typical value and spread per reading and rewrites `model.js`. `node tools/dokonamari/fit.mjs cv` checks the result with each voice held out in turn.

`VARMAP` in `fit.mjs` says which clip stands for which reading. Recordings of real people can be added the same way: name them `{set}_{speaker}_{take}_{key}.mp3`, map the set and key to a reading, measure, fit.

Which country reads a letter which way is not fitted at all: that is the hand-written `READ` table in `public/dokonamari/js/guess.js`.
