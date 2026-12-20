# Starlight Starter Kit: Basics

[![Built with Starlight](https://astro.badg.es/v2/built-with-starlight/tiny.svg)](https://starlight.astro.build)

```
npm create astro@latest -- --template starlight
```

<!-- ASTRO:REMOVE:START -->

[![Open in StackBlitz](https://developer.stackblitz.com/img/open_in_stackblitz.svg)](https://stackblitz.com/github/withastro/starlight/tree/main/examples/basics)
[![Open with CodeSandbox](https://assets.codesandbox.io/github/button-edit-lime.svg)](https://codesandbox.io/p/sandbox/github/withastro/starlight/tree/main/examples/basics)
[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/withastro/starlight&create_from_path=examples/basics)
[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fwithastro%2Fstarlight%2Ftree%2Fmain%2Fexamples%2Fbasics&project-name=my-starlight-docs&repository-name=my-starlight-docs)

<!-- ASTRO:REMOVE:END -->

> 🧑‍🚀 **Seasoned astronaut?** Delete this file. Have fun!

## 🚀 Project Structure

Inside of your Astro + Starlight project, you'll see the following folders and files:

```
.
├── public/
├── src/
│   ├── assets/
│   ├── content/
│   │   └── docs/
│   └── content.config.ts
├── astro.config.mjs
├── package.json
└── tsconfig.json
```

Starlight looks for `.md` or `.mdx` files in the `src/content/docs/` directory. Each file is exposed as a route based on its file name.

Images can be added to `src/assets/` and embedded in Markdown with a relative link.

Static assets, like favicons, can be placed in the `public/` directory.

## 🧞 Commands

All commands are run from the root of the project, from a terminal:

| Command                   | Action                                           |
| :------------------------ | :----------------------------------------------- |
| `npm install`             | Installs dependencies                            |
| `npm run dev`             | Starts local dev server at `localhost:4321`      |
| `npm run build`           | Build your production site to `./dist/`          |
| `npm run preview`         | Preview your build locally, before deploying     |
| `npm run astro ...`       | Run CLI commands like `astro add`, `astro check` |
| `npm run astro -- --help` | Get help using the Astro CLI                     |

## 👀 Want to learn more?

Check out [Starlight’s docs](https://starlight.astro.build/), read [the Astro documentation](https://docs.astro.build), or jump into the [Astro Discord server](https://astro.build/chat).

## 🎙 どこなまり？ (prototype)

`public/dokonamari/` is a small standalone page, served at `/dokonamari/`. The player reads six letters of the alphabet aloud (`A C H J R Z`) the way they say them in their own language, and the page guesses where they grew up from how the letters were read ("zee" / "zed" / "zetto" / "tsett" ...), then asks for the real answer.

**How it guesses**

- Each recording is reduced, in the browser, to about 35 numbers (syllables, hiss, vowel resonances, gaps) and compared with reference readings in `js/model.js`; a hand-written table in `js/guess.js` (`READ`) says how people from each place usually read each letter.
- `js/model.js` is generated (see `tools/dokonamari/`): the reference readings were fitted to synthetic text-to-speech voices, not to people. The table of who reads what is written from general knowledge.

**How it learns**

- When a player says where they are from, the page sends the measured numbers and that answer to `/api/dokonamari`, a Netlify Function (`netlify/functions/dokonamari.mjs`) that stores them with Netlify Blobs. The recording itself never leaves the device, and no address or browser details are stored with a round.
- The function keeps every round under `plays/` in the store `dokonamari`, and folds it into one summary (`state`): per country, a count and a sample of up to 80 players. Pages download that summary and use it (`js/learn.js`, `teach()` in `js/guess.js`) to correct three things: how real voices differ from the references overall, how each country really reads each letter, and who actually plays. A country missing from the table can be guessed once three people from it have played.
- To switch learning off, set `CONFIG.endpoint` in `js/config.js` to `''`; nothing is then sent and the page says so. The same happens by itself wherever the function is not available. To make the game forget, delete the summary: `netlify blobs:delete dokonamari state`.
- `node tools/dokonamari/simulate.mjs` rehearses this with the synthetic voices: guesses for unseen voices go from about 73% right with no earlier players to about 84% after roughly 150.

**Limits**

- It has been checked only against synthetic voices and Netlify's local tools: not real speakers, real microphones, or a live Netlify site.
- Anyone can post a round, and a player can lie. Rounds are checked for shape and size and one answer weighs little, but there is no protection against deliberate flooding.
- Countries that read the alphabet alike (Spain and Mexico, the UK and Australia) are told apart mostly by how many players each has had.

`npm test` runs the tests in `tests/`.
