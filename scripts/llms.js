// Builds the llms.txt family (https://llmstxt.org, v2.1) from the same data the
// HTML pages are rendered from, so it can't drift from the site:
//   /llms.txt                 index: name, bio, links to every listed note (as .md)
//   /llms-full.txt            llms.txt + the full markdown of every listed note
//   /notes/<slug>.md          clean markdown of each note (spec: page URL + .md;
//                             the canonical URL has no trailing slash)
// Called from prerender.js. See .claude/docs/llms-txt.md.

const WIDGET_BLOCK_RE = /^(`{3,}|~{3,})widget[ \t]+([\w-]+)[^\n]*\n[\s\S]*?^\1[ \t]*$/gm;

function decodeEntities(s) {
  return s
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&');
}

// Minimal HTML -> markdown for the hero's inline markup (text + <a>).
function inlineHtmlToMd(html) {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (_, href, text) => `[${text.replace(/<[^>]+>/g, '').trim()}](${href})`)
      .replace(/<[^>]+>/g, '')
  ).replace(/\s+/g, ' ').trim();
}

// Pull the bio from the server-rendered home page, so llms.txt says whatever
// the hero says. Throws if the hero markup changes shape, rather than
// silently shipping an empty/stale bio.
export function extractHeroBio(homeHtml) {
  const content = homeHtml.match(/<div class="hero-content">([\s\S]*?)<div class="hero-links">([\s\S]*?)<\/div>/);
  if (!content) throw new Error('llms.txt: could not find .hero-content/.hero-links in rendered home page');
  const [, body, linksHtml] = content;
  const paragraphs = [...body.matchAll(/<p class="hero-sub">([\s\S]*?)<\/p>/g)].map((m) => inlineHtmlToMd(m[1]));
  const experience = [...body.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => inlineHtmlToMd(m[1]));
  const links = [...linksHtml.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*aria-label="([^"]*)"/g)]
    .map(([, href, label]) => ({ href: decodeEntities(href), label: decodeEntities(label) }))
    .filter((l) => !l.href.startsWith('mailto:'));
  if (!paragraphs.length) throw new Error('llms.txt: hero bio is empty');
  return { paragraphs, experience, links };
}

function absolutize(md, siteUrl) {
  // Root-relative markdown links/images -> absolute, so the .md files work
  // when read out of context (llms-full.txt, pasted into a chat, etc.).
  return md.replace(/(\]\()\/(?!\/)/g, `$1${siteUrl}/`);
}

function noteUrl(siteUrl, slug) {
  return `${siteUrl}/notes/${slug}`;
}

export function noteMarkdownUrl(siteUrl, slug) {
  return `${noteUrl(siteUrl, slug)}.md`;
}

// Skips fenced code so e.g. Python comments aren't turned into "## comment".
function demoteHeadings(md) {
  let fence = null;
  return md.split('\n').map((line) => {
    const f = line.match(/^(`{3,}|~{3,})/);
    if (f) {
      if (!fence) fence = f[1];
      else if (line.trim() === fence || line.startsWith(fence)) fence = null;
      return line;
    }
    return !fence && /^#{1,5} /.test(line) ? `#${line}` : line;
  }).join('\n');
}

export function buildNoteMarkdown(note, siteUrl) {
  const url = noteUrl(siteUrl, note.slug);
  // Body headings are demoted so the title is the file's only H1.
  const body = demoteHeadings(note.content
    .replace(WIDGET_BLOCK_RE, (_, __, name) => `*[Interactive widget "${name}" omitted. See it at ${url}]*`)
    .trim());
  const meta = [
    note.date && `Date: ${note.date}`,
    note.tags.length && `Tags: ${note.tags.join(', ')}`,
    `URL: ${url}`,
  ].filter(Boolean);
  const header = [`# ${note.title || note.slug}`, ''];
  if (note.description) header.push(`> ${note.description}`, '');
  header.push(...meta.map((m) => `${m}  `), '');
  return `${header.join('\n')}\n${absolutize(body, siteUrl)}\n`;
}

export function buildLlmsTxt({ siteUrl, bio, notes, projects }) {
  const listed = notes.filter((n) => !n.unlisted && n.title);
  const [summary, ...rest] = bio.paragraphs;
  const lines = ['# Param Thakkar', '', `> ${summary}`, ''];
  for (const p of rest) lines.push(p, '');
  if (bio.experience.length) {
    for (const e of bio.experience) lines.push(`- ${e}`);
    lines.push('');
  }
  if (bio.links.length) {
    lines.push(`Elsewhere: ${bio.links.map((l) => `[${l.label}](${l.href})`).join(', ')}`, '');
  }
  lines.push(
    `Each note below links to a plain markdown version. The full text of every note is in [llms-full.txt](${siteUrl}/llms-full.txt).`,
    '',
  );

  lines.push('## Notes', '');
  for (const n of listed) {
    const desc = [n.date, n.description].filter(Boolean).join('. ');
    lines.push(`- [${n.title}](${noteMarkdownUrl(siteUrl, n.slug)})${desc ? `: ${desc}` : ''}`);
  }
  lines.push('');

  if (projects?.length) {
    lines.push('## Projects', '');
    for (const p of projects) {
      const extra = p.github ? ` (source: ${p.github})` : '';
      lines.push(`- [${p.name}](${p.link})${p.description ? `: ${p.description}` : ''}${extra}`);
    }
    lines.push('');
  }

  lines.push(
    '## Pages',
    '',
    `- [Home](${siteUrl}/): bio, projects, and a timeline of travels`,
    `- [Notes index](${siteUrl}/notes): all listed notes, newest first`,
    `- [Resume (PDF)](${siteUrl}/resume/ParamThakkarResume.pdf)`,
    '',
  );
  return lines.join('\n');
}

export function buildLlmsFullTxt({ llmsTxt, notes, siteUrl }) {
  const listed = notes.filter((n) => !n.unlisted && n.title);
  const parts = [llmsTxt.trimEnd(), '', '---', ''];
  for (const n of listed) {
    // Demote the note's headings one level so each note nests under the file's H1.
    const md = demoteHeadings(buildNoteMarkdown(n, siteUrl));
    parts.push(md.trimEnd(), '', '---', '');
  }
  return parts.join('\n');
}
