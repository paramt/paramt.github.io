import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { extractHeroBio, buildNoteMarkdown, noteMarkdownUrl, buildLlmsTxt, buildLlmsFullTxt } from './scripts/llms.js';
import { projects } from './src/data/projects.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distClient = path.resolve(__dirname, 'dist');
const distServer = path.resolve(__dirname, 'dist-server');

const SITE_URL = 'https://www.param.me';
const OG_IMAGE = `${SITE_URL}/og-image.webp`;
const NOTE_MEDIA_DIR = path.join(__dirname, 'src', 'data', 'notes');
const NOTE_MEDIA_OUT_DIR = path.join(distClient, 'notes-media');
const NOTE_MEDIA_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg']);

function gitLastMod(pathspec = '') {
  try {
    const cmd = pathspec
      ? `git log -1 --format=%cs -- ${pathspec}`
      : `git log -1 --format=%cs`;
    const out = execSync(cmd, { cwd: __dirname, encoding: 'utf-8' }).trim();
    return out || null;
  } catch {
    return null;
  }
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function buildPageHead({ title, description, url }) {
  return [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${OG_IMAGE}" />`,
    `<meta property="og:site_name" content="Param Thakkar" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:url" content="${url}" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${OG_IMAGE}" />`,
    `<link rel="describedby" href="/llms.txt" />`,
  ].join('\n    ');
}

function buildNotesListingHead() {
  return buildPageHead({
    title: 'Param\'s Notes',
    description: 'Notes, ideas, and things I figured out',
    url: `${SITE_URL}/notes`,
  });
}

function buildTagsHead() {
  return buildPageHead({
    title: 'Tags — Param\'s Notes',
    description: 'Notes grouped by tag',
    url: `${SITE_URL}/notes/tags`,
  });
}

function buildTagHead({ tag, notes: taggedNotes }) {
  const title = `${tag} — Param's Notes`;
  const description = `Notes tagged "${tag}"`;
  const url = `${SITE_URL}/notes/tags/${tag}`;
  const head = buildPageHead({ title, description, url });
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: title,
    description,
    url,
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: taggedNotes.map((n, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: `${SITE_URL}/notes/${n.slug}`,
        name: n.title,
      })),
    },
  };
  return `${head}\n    <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`;
}

function buildNoteHead({ title, description, slug, date, unlisted }) {
  const desc = description || title;
  const url = `${SITE_URL}/notes/${slug}`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: title,
    ...(date && { datePublished: date, dateModified: date }),
    author: { '@type': 'Person', name: 'Param Thakkar', url: SITE_URL },
    mainEntityOfPage: url,
    image: OG_IMAGE,
  };
  const tags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(desc)}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<link rel="describedby" href="/llms.txt" />`,
  ];
  // Unlisted notes still get a .md file, but it isn't linked from here (or
  // llms.txt): a crawler following the link would index it, since .md can't carry noindex.
  if (unlisted) tags.push(`<meta name="robots" content="noindex, follow" />`);
  else tags.push(`<link rel="alternate" type="text/markdown" href="${noteMarkdownUrl(SITE_URL, slug)}" />`);
  tags.push(
    `<meta property="og:type" content="article" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(desc)}" />`,
    `<meta property="og:image" content="${OG_IMAGE}" />`,
    `<meta property="og:site_name" content="Param Thakkar" />`,
  );
  if (date) tags.push(`<meta property="article:published_time" content="${date}" />`);
  tags.push(
    `<meta property="article:author" content="Param Thakkar" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:url" content="${url}" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(desc)}" />`,
    `<meta name="twitter:image" content="${OG_IMAGE}" />`,
    `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
  );
  return tags.join('\n    ');
}

function sitemapEntry({ loc, lastmod, changefreq, priority }) {
  const parts = [`    <loc>${SITE_URL}${loc}</loc>`];
  if (lastmod) parts.push(`    <lastmod>${lastmod}</lastmod>`);
  if (changefreq) parts.push(`    <changefreq>${changefreq}</changefreq>`);
  if (priority) parts.push(`    <priority>${priority}</priority>`);
  return `  <url>\n${parts.join('\n')}\n  </url>`;
}

function buildSitemap(notes, tagGroups) {
  const listedNotes = notes.filter((n) => !n.unlisted);
  const notesListingLastMod = listedNotes.length
    ? listedNotes.reduce((max, n) => (n.date > max ? n.date : max), listedNotes[0].date)
    : null;

  const routes = [
    { loc: '/', lastmod: gitLastMod(), priority: '1.0', changefreq: 'monthly' },
    { loc: '/notes', lastmod: notesListingLastMod, priority: '0.8', changefreq: 'weekly' },
    { loc: '/notes/tags', lastmod: notesListingLastMod, priority: '0.5', changefreq: 'weekly' },
    { loc: '/poker', priority: '0.7', changefreq: 'monthly' },
    { loc: '/poker-analytics', priority: '0.7', changefreq: 'monthly' },
    { loc: '/resume', lastmod: gitLastMod('public/resume'), priority: '0.5', changefreq: 'yearly' },
  ];

  const entries = routes.map(sitemapEntry);
  for (const n of listedNotes) {
    entries.push(sitemapEntry({
      loc: `/notes/${n.slug}`,
      lastmod: n.date,
      changefreq: 'monthly',
      priority: '0.6',
    }));
  }
  for (const { tag, notes: taggedNotes } of tagGroups) {
    entries.push(sitemapEntry({
      loc: `/notes/tags/${tag}`,
      lastmod: taggedNotes[0].date,
      changefreq: 'weekly',
      priority: '0.4',
    }));
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

function copyNoteMedia() {
  const walk = (srcDir, relDir = '') => {
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const relPath = path.join(relDir, entry.name);
      const srcPath = path.join(srcDir, entry.name);
      const outPath = path.join(NOTE_MEDIA_OUT_DIR, relPath);

      if (entry.isDirectory()) {
        walk(srcPath, relPath);
        continue;
      }
      if (!NOTE_MEDIA_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.copyFileSync(srcPath, outPath);
    }
  };

  fs.mkdirSync(NOTE_MEDIA_OUT_DIR, { recursive: true });
  walk(NOTE_MEDIA_DIR);
}

async function prerender() {
  const { renderHome, renderNotes, getAllNotes, getAllTags } = await import('./dist-server/entry-server.js');
  copyNoteMedia();

  // --- Home ---
  const homeTemplate = fs.readFileSync(path.join(distClient, 'index.html'), 'utf-8');
  const homeBody = renderHome();
  let homeHtml = homeTemplate.replace('<div id="root"></div>', `<div id="root">${homeBody}</div>`);
  try {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(distClient, '.vite/manifest.json'), 'utf-8')
    );
    const heroKey = Object.keys(manifest).find((k) => k.includes('hero/3/3.webp'));
    if (heroKey) {
      const heroFile = manifest[heroKey].file;
      homeHtml = homeHtml.replace(
        '</head>',
        `  <link rel="preload" as="image" href="/${heroFile}" />\n  </head>`
      );
    }
  } catch {
    // manifest not available — fetchpriority="high" on the img still helps
  }
  fs.writeFileSync(path.join(distClient, 'index.html'), homeHtml);

  // --- Notes ---
  const notesTemplate = fs.readFileSync(path.join(distClient, 'notes.html'), 'utf-8');
  const notesDir = path.join(distClient, 'notes');
  fs.mkdirSync(notesDir, { recursive: true });

  const listingHtml = notesTemplate
    .replace('<!--ssr-head-->', buildNotesListingHead())
    .replace('<div id="root"></div>', `<div id="root">${renderNotes(null)}</div>`);
  fs.writeFileSync(path.join(notesDir, 'index.html'), listingHtml);
  console.log('  /notes');

  const tagsHtml = notesTemplate
    .replace('<!--ssr-head-->', buildTagsHead())
    .replace('<div id="root"></div>', `<div id="root">${renderNotes('tags')}</div>`);
  const tagsDir = path.join(notesDir, 'tags');
  fs.mkdirSync(tagsDir, { recursive: true });
  fs.writeFileSync(path.join(tagsDir, 'index.html'), tagsHtml);
  console.log('  /notes/tags');

  // getAllTags() already excludes the "unlisted" pseudo-tag; filtered again
  // here so it's obvious at the generation site that no page is ever written for it.
  const tagGroups = getAllTags().filter((g) => g.tag !== 'unlisted');
  for (const group of tagGroups) {
    const html = notesTemplate
      .replace('<!--ssr-head-->', buildTagHead(group))
      .replace('<div id="root"></div>', `<div id="root">${renderNotes(null, group.tag)}</div>`);
    const tagDir = path.join(tagsDir, group.tag);
    fs.mkdirSync(tagDir, { recursive: true });
    fs.writeFileSync(path.join(tagDir, 'index.html'), html);
    console.log(`  /notes/tags/${group.tag}`);
  }

  const notes = getAllNotes();
  for (const note of notes) {
    const html = notesTemplate
      .replace('<!--ssr-head-->', buildNoteHead(note))
      .replace('<div id="root"></div>', `<div id="root">${renderNotes(note.slug)}</div>`);
    const slugDir = path.join(notesDir, note.slug);
    fs.mkdirSync(slugDir, { recursive: true });
    fs.writeFileSync(path.join(slugDir, 'index.html'), html);
    fs.writeFileSync(path.join(notesDir, `${note.slug}.md`), buildNoteMarkdown(note, SITE_URL));
    console.log(`  /notes/${note.slug}${note.unlisted ? ' (unlisted, noindex)' : ''}`);
  }

  // --- Sitemap ---
  fs.writeFileSync(path.join(distClient, 'sitemap.xml'), buildSitemap(notes, tagGroups));
  console.log('  sitemap.xml');

  // --- llms.txt (https://llmstxt.org) ---
  const llmsTxt = buildLlmsTxt({ siteUrl: SITE_URL, bio: extractHeroBio(homeBody), notes, projects });
  fs.writeFileSync(path.join(distClient, 'llms.txt'), llmsTxt);
  fs.writeFileSync(path.join(distClient, 'llms-full.txt'), buildLlmsFullTxt({ llmsTxt, notes, siteUrl: SITE_URL }));
  console.log('  llms.txt, llms-full.txt');

  // --- Cleanup ---
  // dist/notes.html is the raw template Vite emitted (multi-page input); the
  // processed listing lives at dist/notes/index.html. GitHub Pages resolves
  // /notes to notes.html before notes/index.html, so leaving it behind serves
  // the unprocessed <!--ssr-head--> template in prod (vite preview's resolution
  // order is the opposite, masking the bug locally).
  fs.rmSync(path.join(distClient, 'notes.html'), { force: true });
  fs.rmSync(distServer, { recursive: true, force: true });

  console.log(`Pre-render complete: home + listing + ${notes.length} note page(s).`);
}

prerender().catch((e) => {
  console.error(e);
  process.exit(1);
});
