# llms.txt

Follows the llms.txt spec v2.1 (https://llmstxt.org). All of it is generated at build time by `scripts/llms.js`, called from `prerender.js`, so nothing is hand-maintained and nothing can go stale.

| Output | Contents |
|---|---|
| `dist/llms.txt` | H1 name, blockquote + bio, social links, then `## Notes` (every **listed** note, linking to its `.md`), `## Projects` (from `src/data/projects.js`), `## Pages` |
| `dist/llms-full.txt` | `llms.txt` followed by the full markdown of every listed note. Not part of the spec, but a common convention |
| `dist/notes/<slug>.md` | Clean markdown of every note, listed or not. The spec says to append `.md` to the page URL. Canonical note URLs have no trailing slash (`/notes/<slug>`), so it's `<slug>.md`, not `<slug>/index.md` (that form is for URLs ending in `/`) |

## Where the data comes from

- **Bio**: scraped from the server-rendered home page (`renderHome()`), between `.hero-content` and `.hero-links` in `Hero.jsx`. The first `hero-sub` paragraph becomes the blockquote summary. `mailto:` links are dropped. If that markup changes shape, `extractHeroBio` **throws and fails the build** rather than shipping an empty bio. Fix the regex in `scripts/llms.js` if you restructure the hero.
- **Notes**: `getAllNotes()` from the SSR bundle, same as the HTML pages. Body headings are demoted one level so the title is the only H1 (and once more in `llms-full.txt`), skipping fenced code. Root-relative links/images become absolute. ```` ```widget ```` blocks are replaced with a one-line pointer to the HTML page.

## Unlisted notes

Unlisted notes **do** get a `.md` file (an agent guessing `<page>.md` gets content instead of a 404), but nothing links to it: they're left out of both txt files and their HTML page has no `rel="alternate"` link. That matters because a raw `.md` can't carry `noindex`, so a crawler that found the `.md` via a link would index it. Reaching it means guessing the URL, the same as reaching the HTML page with no backlink. Param decided (2026-12) that the residual risk is fine.

## Discovery links

Per the spec: every page has `<link rel="describedby" href="/llms.txt">` (`index.html` statically; `buildPageHead`/`buildNoteHead` in `prerender.js`), and listed note pages have `<link rel="alternate" type="text/markdown" href="/notes/<slug>.md">`.

## Why this lives in the site repo, not paramt/notes

The generator needs the rendered home page, `projects.js`, and the notes loader, which only exist in the site build. The notes repo has no build step of its own.
