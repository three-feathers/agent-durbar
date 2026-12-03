/*
 * Spec 050: build the project website (GitHub Pages) from what the repository already maintains. Plain Node, no framework.
 *
 *   node scripts/build-site.js            writes _site/ (index.html, docs.html, screenshots, icon)
 *   SITE_OUT=dir SITE_RELEASE=off node scripts/build-site.js   (tests: another folder, no network)
 *
 * Two pages (spec delta 2026-10-20):
 * - index.html, a short landing page from docs/site/landing.json (hand-written, curated) plus the README's install steps,
 *   the newest CHANGELOG release and the latest GitHub release. landing.json is checked against the README on every build:
 *   a card's anchor must be a README heading, a harness must be in the README's Harnesses table, and every screenshot must
 *   exist, or the build fails.
 * - docs.html, the whole README with a table of contents, the built-feature grid from the specs index, the gallery
 *   (docs/site/gallery.json) and the full newest release notes.
 * Raw HTML in Markdown is escaped; relative links go to the file on GitHub; images are copied next to the page. No scripts,
 * external fonts, analytics or cookies.
 * Delta 2026-10-26 (FR-014): docs/site/talk/ (unlisted talk pages, hand-written, noindex) is copied to _site/talk/ as it is;
 * those pages may use their own same-origin script under a strict CSP. See copyTalks().
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { Marked } = require('marked');
const specsIndex = require('./specs-index.js');

const ROOT = path.join(__dirname, '..');
const OUT = process.env.SITE_OUT ? path.resolve(process.env.SITE_OUT) : path.join(ROOT, '_site');
const REPO = 'three-feathers/agent-durbar';
const GH = `https://github.com/${REPO}`;
const SITE_URL = 'https://three-feathers.github.io/agent-durbar/';
const SHOTS = 'docs/screenshots';
// line endings normalised: a Windows checkout has CRLF, and the parsers match whole lines
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n?/g, '\n');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/* GitHub's heading anchors: lower case, punctuation dropped, spaces to hyphens, duplicates numbered. */
function slugger() {
  const seen = new Map();
  return (text) => {
    const base = String(text).toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/ /g, '-');
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    return n ? `${base}-${n}` : base;
  };
}
/* Every heading anchor in a Markdown file (outside code fences). */
function headingAnchors(md) {
  const slug = slugger();
  const out = new Set();
  let fence = false;
  for (const l of md.split('\n')) {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    if (fence) continue;
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l);
    if (m) out.add(slug(m[2].replace(/[*_`]/g, '')));
  }
  return out;
}

/* PNG width and height from the IHDR chunk, for width/height attributes (no layout shift). */
function pngSize(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(24);
    fs.readSync(fd, b, 0, 24, 0);
    fs.closeSync(fd);
    if (b.toString('latin1', 12, 16) !== 'IHDR') return null;
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  } catch {
    return null;
  }
}
/* a JPEG's size from its first start-of-frame marker (the docs pictures may be JPEG, FR-505's shots are) */
function jpegSize(file) {
  try {
    const b = fs.readFileSync(file);
    if (b[0] !== 0xff || b[1] !== 0xd8) return null;
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  } catch {
    /* no size */
  }
  return null;
}
const dims = (rel) => {
  const s = pngSize(path.join(ROOT, rel)) || jpegSize(path.join(ROOT, rel));
  return s ? ` width="${s.w}" height="${s.h}"` : '';
};

/* Markdown with our rules: raw HTML is shown as text; repo-relative links point to GitHub; screenshots are copied. */
const copied = new Set();
// spec 050 FR-012 delta 2026-11-20 (issue #1169): the 1280x800 copies stay in docs/screenshots, never in the site
const SHOT_1280 = /^docs\/screenshots\/[^/]+-1280x800\.(?:png|jpg|webp)$/;
const twinOf1440 = (rel) => {
  if (!SHOT_1280.test(rel)) return rel;
  const twin = rel.replace(/-1280x800\.(png|jpg|webp)$/, '-1440x900.$1');
  return fs.existsSync(path.join(ROOT, twin)) ? twin : rel;
};
function makeMd(baseDir, { ids = false } = {}) {
  const md = new Marked({ gfm: true, breaks: false, async: false });
  const fix = (href, isImg) => {
    if (!href || /^(https?:|mailto:|#)/.test(href)) return href;
    let rel = path.posix.normalize(path.posix.join(baseDir, href.split('#')[0]));
    const frag = href.includes('#') ? '#' + href.split('#')[1] : '';
    if (isImg || /^docs\/screenshots\/[^/]+\.png$/.test(rel)) {
      rel = twinOf1440(rel);
      copied.add(rel);
      return 'screenshots/' + path.posix.basename(rel);
    }
    return `${GH}/blob/main/${rel}${frag}`;
  };
  const slug = slugger();
  md.use({
    renderer: {
      html(tok) { return esc(tok.text !== undefined ? tok.text : tok.raw || ''); },
      image(tok) {
        let rel = /^https?:/.test(tok.href || '') ? null : path.posix.normalize(path.posix.join(baseDir, tok.href));
        if (rel) rel = twinOf1440(rel);
        if (rel && SHOT_1280.test(rel)) return ''; // spec 050 FR-012 delta 2026-11-20: no 1440x900 twin, so no picture
        const src = fix(tok.href, true);
        return `<img src="${esc(src)}" alt="${esc(tok.text || '')}"${rel ? dims(rel) : ''} loading="lazy">`;
      },
      link(tok) {
        // spec 050 FR-012 delta 2026-11-20: the site serves only 1440x900 pictures; a link to a 1280x800 one is its text
        if (!/^(https?:|mailto:|#)/.test(tok.href || '') && SHOT_1280.test(path.posix.normalize(path.posix.join(baseDir, tok.href.split('#')[0])))) return this.parser.parseInline(tok.tokens);
        const href = fix(tok.href, false);
        const ext = /^https?:/.test(href) ? ' rel="noopener"' : '';
        return `<a href="${esc(href)}"${ext}>${this.parser.parseInline(tok.tokens)}</a>`;
      },
      heading(tok) {
        const inner = this.parser.parseInline(tok.tokens);
        return ids ? `<h${tok.depth} id="${esc(slug(tok.text.replace(/[*_`]/g, '')))}">${inner}</h${tok.depth}>\n` : `<h${tok.depth}>${inner}</h${tok.depth}>\n`;
      },
    },
  });
  return md;
}
const mdRoot = makeMd('');

/* The text the site's docs page and the landing page checks read (spec 021 FR-065, 2026-10-31): the README is short on GitHub, so its
 * detail lives in docs/*.md pages listed in docs/site/pages.json. This joins the README's top (title, status block, picture), those
 * pages' `## ` sections in order and the README's "License and credits", as one README-shaped text with repo-root-relative links. */
function siteSource() {
  const readme = read('README.md');
  const pages = JSON.parse(read('docs/site/pages.json'));
  const names = new Set(pages);
  const rebase = (md) => md.replace(/\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g, (m, t, title) => {
    if (/^(https?:|mailto:|#)/.test(t)) return m;
    const [file, frag] = t.split('#');
    if (names.has(file)) return `](#${frag || ''}${title})`;
    return `](${path.posix.normalize(path.posix.join('docs', file))}${frag ? '#' + frag : ''}${title})`;
  });
  const parts = [readme.slice(0, readme.indexOf('\n## ') + 1).trim()];
  for (const f of pages) {
    const md = read('docs/' + f);
    const i = md.indexOf('\n## ');
    if (i < 0) throw new Error(`docs/${f} has no "## " section`);
    parts.push(rebase(md.slice(i + 1)).trim());
  }
  parts.push(`## License and credits\n\n${section(readme, 'License and credits')}`);
  return parts.join('\n\n') + '\n';
}

/* README: the text of one `## Title` section (until the next `## `). */
function section(readme, title) {
  const lines = readme.split('\n');
  const i = lines.findIndex((l) => l.trim() === '## ' + title);
  if (i < 0) throw new Error(`README has no section "## ${title}"`);
  let j = i + 1;
  while (j < lines.length && !lines[j].startsWith('## ')) j++;
  return lines.slice(i + 1, j).join('\n').trim();
}
/* README: every `## ` title in order. */
const sectionTitles = (readme) => readme.split('\n').filter((l) => l.startsWith('## ')).map((l) => l.slice(3).trim());

/* README Harnesses table: the bold names in its first column. */
function harnessNames(readme) {
  const names = new Set();
  for (const l of section(readme, 'Harnesses').split('\n')) {
    const m = /^\|\s*\*\*([^*]+)\*\*\s*\|/.exec(l);
    if (m) names.add(m[1].trim());
  }
  return names;
}

/* README Install: the first-run step for each OS (`- **macOS:** …`). */
function installSteps(readme) {
  const steps = {};
  let open = null; // an OS line with its steps as nested bullets below it ("- **Windows:**" then "  - …")
  for (const l of section(readme, 'Install').split('\n')) {
    const m = /^- \*\*(macOS|Windows|Linux):\*\*\s*(.*)$/.exec(l);
    if (m) { open = m[2].trim() ? null : m[1]; if (m[2].trim()) steps[m[1]] = m[2].trim().replace(/^[a-z]/, (c) => c.toUpperCase()); continue; }
    const sub = /^\s{2,}- (.+)$/.exec(l);
    if (open && sub) { steps[open] = ((steps[open] ? steps[open] + ' ' : '') + sub[1].trim()).replace(/^[a-z]/, (c) => c.toUpperCase()); continue; }
    if (!/^\s/.test(l)) open = null;
  }
  return steps;
}

/* The specs index: built features as cards (number, title, link); release specs and `exclude` (process specs) left out. */
function features(index, exclude = []) {
  const rows = [];
  for (const l of index.split('\n')) {
    const m = /^\| \[(\d{3})\]\(([^)]+)\) \| ([^|]+) \| (.+) \|\s*$/.exec(l);
    if (!m) continue;
    const [, num, link, title, status] = m;
    if (/^Release /i.test(title.trim()) || exclude.includes(num)) continue;
    const s = status.toLowerCase();
    // spec 021 FR-068: a removed (deprecated) or replaced (superseded) feature is no built feature, even when its note says "built"
    const built = /\b(built|implemented|published)\b/.test(s) && !/^\*{0,2}(draft|deprecated|superseded)\b/.test(s.trim());
    if (!built) continue;
    rows.push({ num, title: title.trim().replace(/\s*\(.*?issue.*?\)\s*$/i, ''), href: `${GH}/blob/main/specs/${link}` });
  }
  return rows;
}

/* CHANGELOG: the newest release section (its heading and intro paragraph and list). */
function latestChanges(changelog) {
  const parts = changelog.split(/\n(?=## v)/);
  const rel = parts.find((p) => p.startsWith('## v'));
  if (!rel) return null;
  const nl = rel.indexOf('\n');
  const head = rel.slice(3, nl).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  return { head, body: rel.slice(nl + 1).trim() };
}

/* Internal references (spec numbers, FR ids, issue numbers) left out for the landing page. */
function stripRefs(text) {
  return String(text)
    .replace(/\s*\((?=(?:[^()]|\([^()]*\))*?\b(?:spec \d{3}|specs? \d{3}|FR-\d+|#\d+|owner)\b)(?:[^()]|\([^()]*\))*\)/gi, '')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();
}
/* One top-level changelog line (without its "- ") as the landing page shows it: references out, the bold lead and its first sentence. */
function landingBullet(line) {
  let t = stripRefs(line);
  const lead = /^\*\*(.+?)\*\*\s*(.*)$/.exec(t);
  if (lead) {
    const rest = (/^(.+?[.!?])(\s|$)/.exec(lead[2]) || [, lead[2]])[1];
    t = `**${lead[1]}** ${rest}`.trim();
  }
  return t;
}
/* What the landing test refuses (scripts/test-site.js): an FR id or a spec number left in the text. */
const LANDING_REF_RE = /FR-\d|spec 0\d\d|spec \d{3}/i;
/*
 * Spec 008 FR-272: the site rules a changelog bullet must pass once folded, so a fragment fails in its own PR and not at the fold
 * (issue #1834): no unreleased phrase (spec 104 FR-008) anywhere in it, and no spec number or FR id left on the landing page after
 * landingBullet() (a bold lead that starts with "Spec 001" is not removed by stripRefs). Returns the problems, [] when none.
 */
function bulletSiteProblems(bullet, phrases) {
  const errs = [];
  for (const p of unreleasedHits(bullet, phrases)) errs.push(`names "${p}", which is not in a release (${UNRELEASED_FILE}, spec 104 FR-008)`);
  const first = String(bullet).split('\n')[0].replace(/^-\s+/, '');
  const m = LANDING_REF_RE.exec(landingBullet(first));
  if (m) errs.push(`its landing-page line keeps "${m[0]}": the site shows no spec number or FR id; move it into a (spec NNN) group after the bold lead`);
  return errs;
}
/* The landing page's "What's new": at most `max` top-level bullets, each its bold lead and first sentence. */
function shortChanges(changes, max = 5) {
  if (!changes) return null;
  const bullets = [];
  for (const l of changes.body.split('\n')) {
    if (!l.startsWith('- ')) continue;
    bullets.push(landingBullet(l.slice(2)));
    if (bullets.length >= max) break;
  }
  // the release's own summary paragraph (the text before the first bullet), when it has one: it reads better than internal bullet leads
  const intro = changes.body.split(/\n\s*\n/).map((x) => x.trim()).find((x) => x && !x.startsWith('- ') && !x.startsWith('#'));
  // the landing shows a short intro (visitor rounds 2026-10-20: a long release paragraph read as jargon); the full text is one link away
  let text = intro ? stripRefs(intro.replace(/\s*\n\s*/g, ' ')) : '';
  if (text.length > 360) {
    const cut = text.slice(0, 360).search(/[.!?](?=\s)[^.!?]*$/);
    text = cut > 80 ? text.slice(0, cut + 1) + ' …' : text.slice(0, 357) + '…';
  }
  return { head: changes.head, bullets, intro: text };
}

/* landing.json must stay in step with the README and the screenshots. Returns a list of problems (empty: fine). */
const ICONS = {
  inbox: '<path d="M4 13h4l2 3h4l2-3h4"/><path d="M5.5 5h13L21 13v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5z"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  coins: '<ellipse cx="9" cy="7" rx="6" ry="3"/><path d="M3 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7"/><path d="M9 15v2c0 1.7 2.7 3 6 3s6-1.3 6-3v-5c0-1.7-2.7-3-6-3"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-6"/>',
};
function validateLanding(landing, { readme, shotExists = (f) => fs.existsSync(path.join(ROOT, SHOTS, f)), worlds = JSON.parse(read(WORLDS_FILE)) }) {
  const errs = [];
  const anchors = headingAnchors(readme);
  const names = harnessNames(readme);
  const shot = (f, where) => { if (f && !shotExists(f)) errs.push(`${where}: screenshot ${SHOTS}/${f} is missing`); };
  const need = (v, where) => { if (!v || typeof v !== 'string') errs.push(`${where} is missing`); };
  if (!landing || typeof landing !== 'object') return ['landing.json is not an object'];
  need(landing.hero && landing.hero.title, 'hero.title');
  need(landing.hero && landing.hero.tagline, 'hero.tagline');
  need(landing.hero && landing.hero.image, 'hero.image');
  shot(landing.hero && landing.hero.image, 'hero.image');
  need(landing.status, 'status');
  (landing.cards || []).forEach((c, i) => {
    need(c.title, `cards[${i}].title`);
    if (!anchors.has(c.readmeAnchor)) errs.push(`cards[${i}].readmeAnchor "${c.readmeAnchor}" is not a README heading`);
    if (!ICONS[c.icon]) errs.push(`cards[${i}].icon "${c.icon}" is unknown`);
    shot(c.screenshot, `cards[${i}]`);
  });
  if (!Array.isArray(landing.howItWorks) || landing.howItWorks.length !== 3) errs.push('howItWorks needs 3 steps');
  (landing.howItWorks || []).forEach((s, i) => shot(s.screenshot, `howItWorks[${i}]`));
  (landing.faq || []).forEach((f, i) => {
    if (!f || !f.q || !f.a) errs.push(`faq[${i}] needs q and a`);
    else if (f.readmeAnchor && !anchors.has(f.readmeAnchor)) errs.push(`faq[${i}].readmeAnchor "${f.readmeAnchor}" is not a README heading`);
  });
  (landing.themes || []).forEach((t, i) => {
    need(t.name, `themes[${i}].name`);
    if (!t.screenshot) errs.push(`themes[${i}].screenshot is missing`);
    shot(t.screenshot, `themes[${i}]`);
    if (!/^#[0-9a-f]{6}$/i.test(t.swatch || '')) errs.push(`themes[${i}].swatch is not a #rrggbb colour`);
  });
  (landing.harnesses || []).forEach((h, i) => {
    if (!names.has(h.name)) errs.push(`harnesses[${i}].name "${h.name}" is not in the README's Harnesses table`);
    need(h.verified, `harnesses[${i}].verified`);
    need(h.notYet, `harnesses[${i}].notYet`);
  });
  if (!Array.isArray(landing.featuresExclude)) errs.push('featuresExclude is missing');
  // spec 104 FR-008: a world is shown only with an entry in docs/site/worlds.json naming the release that holds it
  if (landing.worlds !== undefined) {
    const known = new Set(((worlds && worlds.worlds) || []).map((w) => fold(w && w.name)));
    (Array.isArray(landing.worlds) ? landing.worlds : [null]).forEach((w, i) => { if (!w || !known.has(fold(w.name || ''))) errs.push(`worlds[${i}] is not in ${WORLDS_FILE}`); });
  }
  return errs;
}

/* Spec 104 FR-027: the site's download is the newest published app release. An asset-only release (`media-library`, spec 104
 * FR-024; `worlds-*`, spec 021 FR-066) builds no app, so only a stable `vX.Y.Z` tag counts; drafts, pre-releases and test builds never do. */
const APP_TAG_RE = /^v\d+\.\d+\.\d+$/; // stable only: a pre-release or a `-test.M` build from any branch never becomes the site's download (review of PR #1106)
function pickRelease(list) {
  if (!Array.isArray(list)) return null;
  return list.find((x) => x && !x.draft && APP_TAG_RE.test(String(x.tag_name || ''))) || null;
}
const releaseOf = (rel) => ({ tag: String(rel.tag_name), url: String(rel.html_url || ''), pre: rel.prerelease === true, date: String(rel.published_at || '').slice(0, 10), assets: (Array.isArray(rel.assets) ? rel.assets : []).map((a) => ({ name: String(a.name), url: String(a.browser_download_url) })) });

async function latestRelease() {
  if (process.env.SITE_RELEASE === 'off') return null;
  // tests only (spec 050 FR-013): a release object given as JSON, no network; the site's wording follows its `pre` flag
  if (process.env.SITE_FAKE_RELEASE) {
    try { const f = JSON.parse(process.env.SITE_FAKE_RELEASE); return { tag: String(f.tag), url: String(f.url || ''), pre: f.pre === true, date: String(f.date || ''), assets: (Array.isArray(f.assets) ? f.assets : []).map((a) => ({ name: String(a.name), url: String(a.url) })) }; } catch { return null; }
  }
  // tests only (spec 104 FR-027): a release list as the API returns it, no network; it goes through the same filter as the real one
  if (process.env.SITE_FAKE_RELEASES) {
    try { const rel = pickRelease(JSON.parse(process.env.SITE_FAKE_RELEASES)); return rel ? releaseOf(rel) : null; } catch { return null; }
  }
  try {
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-durbar-site' };
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    // 30, not 5: a run of asset-only releases must not push the newest app release off the page
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=30`, { headers });
    if (!r.ok) return null;
    const rel = pickRelease(await r.json());
    return rel ? releaseOf(rel) : null;
  } catch {
    return null; // no network: the page links to the Releases page instead
  }
}
// Spec 050 FR-013: the wording follows the latest release. A stable release (not flagged pre-release) drops "alpha"; no release found
// (offline build) or a pre-release keeps it. The landing.json eyebrow and status are hand-written and move with the README status block.
function releaseWords(rel) {
  const stable = !!(rel && rel.pre !== true);
  return { stable, button: stable ? 'Download' : 'Download alpha', install: stable ? 'Install Agent Durbar' : 'Install the alpha', og: stable ? 'Free, MIT, unsigned early release.' : 'Free, MIT, early alpha.' };
}
function assetsOf(rel) {
  const pick = (re) => (rel ? rel.assets.find((a) => re.test(a.name)) : null);
  return {
    macArm: pick(/arm64\.dmg$/), macIntel: pick(/x64\.dmg$/), win: pick(/^Agent-Durbar-Setup-.*\.exe$/),
    linux: pick(/\.AppImage$/), sums: pick(/^SHA256SUMS\.txt$/),
  };
}

const CSS_BASE = `
:root{--bg:#f7f4ee;--surface:#fffdf9;--ink:#1f1c18;--ink-2:#575046;--muted:#7a7266;--line:#e6dfd2;--accent:#2f6b57;--accent-2:#8a1c2b;--gold:#c8962e;--code:#efe9dc;
--s1:4px;--s2:8px;--s3:16px;--s4:24px;--s5:40px;--s6:64px;--s7:112px;--max:1120px;--prose:680px;--gut:24px}
@media (prefers-color-scheme:dark){:root{--bg:#141210;--surface:#1d1a17;--ink:#f1ece3;--ink-2:#cfc6b6;--muted:#a39a8b;--line:#2e2a25;--accent:#7fc0a6;--accent-2:#e0707e;--gold:#e2b456;--code:#26221e}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-padding-top:72px}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,Ubuntu,"Helvetica Neue",Arial,sans-serif}
a{color:var(--accent);text-underline-offset:2px}img{max-width:100%;height:auto}
h1,h2,h3{line-height:1.15;margin:0 0 var(--s3)}h2{font-size:clamp(26px,3.5vw,36px);letter-spacing:-.02em}h3{font-size:19px}
.wrap{max-width:var(--max);margin:0 auto;padding:0 var(--gut)}
header.top{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 90%,transparent);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.top .wrap{display:flex;align-items:center;gap:var(--s3);height:60px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;color:var(--ink);text-decoration:none;letter-spacing:-.01em}.brand img{width:28px;height:28px}
.top nav{margin-left:auto;display:flex;gap:var(--s4);align-items:center}.top nav a{color:var(--ink-2);text-decoration:none;font-size:14.5px}.top nav a:hover{color:var(--ink)}
.top nav a.gh{font-weight:600;color:var(--ink)}
.eyebrow{font-size:12px;text-transform:uppercase;letter-spacing:.12em;color:var(--accent-2);font-weight:700;margin:0 0 var(--s3)}
.lead{font-size:19px;color:var(--muted);margin:0 0 var(--s4)}.small{font-size:13.5px;color:var(--muted)}
code{background:var(--code);padding:1px 5px;border-radius:5px;font-size:.9em}pre{background:var(--code);padding:var(--s3);border-radius:10px;overflow-x:auto}pre code{background:none;padding:0}
table{border-collapse:collapse;width:100%;font-size:14.5px;display:block;overflow-x:auto}th,td{border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:44px;padding:0 20px;border-radius:10px;font-weight:600;font-size:15.5px;text-decoration:none;transition:transform .15s ease,box-shadow .15s ease}
.btn.primary{background:var(--ink);color:var(--bg)}.btn.secondary{color:var(--ink);box-shadow:inset 0 0 0 1px var(--line);background:var(--surface)}
.btn:hover{transform:translateY(-1px)}
@media (prefers-reduced-motion:reduce){.btn,.btn:hover{transition:none;transform:none}}
footer.foot{border-top:1px solid var(--line);margin-top:var(--s7);padding:var(--s5) 0 var(--s6);color:var(--muted);font-size:13.5px}
.foot nav{display:flex;flex-wrap:wrap;gap:var(--s3) var(--s4);margin-bottom:var(--s3)}.foot nav a{color:var(--ink-2)}.foot p{margin:var(--s2) 0;max-width:760px}
.durbar{height:14px;margin:var(--s7) auto;max-width:560px;position:relative;background:radial-gradient(circle at 50% 100%,transparent 5px,var(--gold) 5.5px 6.5px,transparent 7px) 0 0/16px 14px repeat-x;-webkit-mask:linear-gradient(90deg,transparent,#000 30%,#000 70%,transparent);mask:linear-gradient(90deg,transparent,#000 30%,#000 70%,transparent);opacity:.55}
.durbar::after{content:"";position:absolute;left:50%;top:3px;width:8px;height:8px;background:var(--accent-2);transform:translateX(-50%) rotate(45deg)}
@media (max-width:640px){:root{--gut:16px}.top nav a:not(.keep){display:none}.top nav{gap:var(--s3)}footer.foot{margin-top:var(--s6)}.durbar{margin:var(--s6) auto}}
`;

const CSS_LANDING = `
section.sec{margin:var(--s7) auto 0}.sec.flush{margin-top:0}section.sec>.head{max-width:var(--prose);margin-bottom:var(--s5)}section.sec>.head p{margin:0}
.hero{background:radial-gradient(60% 50% at 50% 0%,color-mix(in srgb,var(--gold) 14%,transparent),transparent),var(--bg);padding:var(--s6) 0 0;text-align:center}
.hero h1{font-size:clamp(36px,6vw,64px);line-height:1.05;font-weight:700;letter-spacing:-.03em;margin:0 auto var(--s3);max-width:820px}
.hero .lead{max-width:640px;margin:0 auto var(--s4)}
.cta{display:flex;gap:var(--s2);justify-content:center;flex-wrap:wrap}
.os{margin:var(--s3) 0 var(--s1);font-size:14px;color:var(--muted)}.os a{color:var(--ink-2)}.os span+span::before{content:"·";margin:0 8px;color:var(--line)}
.status{display:inline-block;margin:var(--s2) 0 0;font-size:13.5px;color:var(--ink-2);padding:4px 12px;border-radius:999px;background:color-mix(in srgb,var(--gold) 14%,var(--surface));border:1px solid color-mix(in srgb,var(--gold) 35%,var(--line))}
.frame{margin:var(--s5) auto 0;max-width:var(--max);border-radius:14px;border:1px solid var(--line);padding:6px;background:var(--surface);box-shadow:0 30px 60px -20px #2b1d0f40,0 12px 24px -12px #0002}
.frame .bar{display:flex;gap:6px;padding:4px 6px 8px}.frame .bar i{width:9px;height:9px;border-radius:50%;background:var(--line)}
.frame img{display:block;border-radius:9px;width:100%}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:var(--s3)}
.card{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:var(--s4);display:flex;flex-direction:column}
.card h3{margin:var(--s3) 0 var(--s2);font-size:18px}.card p{margin:0 0 var(--s3);color:var(--ink-2);font-size:15px}.card .more{margin-top:auto;font-size:14px;font-weight:600}
.card img{border-radius:8px;border:1px solid var(--line);margin:0 0 var(--s3);aspect-ratio:16/9;object-fit:cover;object-position:left top}
.ico{width:36px;height:36px;border-radius:10px;display:grid;place-items:center;background:color-mix(in srgb,var(--accent) 14%,transparent);color:var(--accent)}
.ico svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.how{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:var(--s5);align-items:center}
.steps{list-style:none;margin:0;padding:0;counter-reset:s}.steps li{counter-increment:s;position:relative;padding:0 0 var(--s4) 52px}
.steps li::before{content:counter(s);position:absolute;left:0;top:0;width:36px;height:36px;border-radius:50%;display:grid;place-items:center;font-weight:700;background:var(--ink);color:var(--bg)}
.steps h3{margin:4px 0 var(--s1);font-size:18px}.steps p{margin:0;color:var(--ink-2)}
.shot{margin:0;border-radius:12px;border:1px solid var(--line);box-shadow:0 18px 40px -20px #2b1d0f40;overflow:hidden;background:var(--surface)}
.shot .crop{display:block;overflow:hidden}.shot .crop img{display:block;max-width:none;height:auto;border:0;border-radius:0}
.shot figcaption{font-size:13.5px;color:var(--muted);padding:8px 12px;border-top:1px solid var(--line)}
a.zoom{display:block;cursor:zoom-in;color:inherit}a.zoom:focus-visible{outline:3px solid var(--accent);outline-offset:3px;border-radius:10px}
.faq{max-width:var(--prose);display:grid;gap:var(--s2)}.faq details{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:var(--s2) var(--s3)}.faq summary{font-weight:600;cursor:pointer;padding:6px 0}.faq p{margin:var(--s2) 0 6px;color:var(--ink-2)}
.phone-only{display:none}@media (max-width:640px){.phone-only{display:inline}}
.name-note{margin:var(--s3) auto 0;max-width:620px;font-size:14px;color:var(--muted)}
.os-col details{margin-top:var(--s2)}.os-col details summary{font-size:14px;font-weight:600;color:var(--ink-2);cursor:pointer}.os-col details p{margin-top:var(--s2)}
h1,h2,h3{text-wrap:balance}
.hero .caption{margin:var(--s2) 0 0;font-size:13px;color:var(--muted);text-align:center}
.proof{margin-top:var(--s3);color:var(--ink-2);max-width:68ch}
@media (max-width:640px){.hero .os{display:none}}
.os span{white-space:nowrap}
.themes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));max-width:480px;gap:var(--s3);margin:0;padding:0;list-style:none}
.themes figure{margin:0}.themes .tz{aspect-ratio:16/10;overflow:hidden;border-radius:12px;border:1px solid var(--line);background:var(--surface)}.themes .tz img{display:block;width:230%;max-width:none;height:auto;border:0;border-radius:0}
.themes figcaption{display:flex;align-items:center;gap:8px;margin-top:var(--s2);font-size:13.5px;color:var(--ink-2);line-height:1.3}
.sw{flex:none;width:12px;height:12px;border-radius:50%;box-shadow:0 0 0 2px var(--surface),0 0 0 3px var(--line)}
.apps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--s3)}
.app{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:var(--s4)}.app h3{font-size:18px;margin-bottom:var(--s2)}
.app p{margin:0 0 var(--s2);font-size:15px}.app .ok{color:var(--ink-2)}.app .ok::before{content:"✓ ";color:var(--accent);font-weight:700}
.app .no{color:var(--muted);font-size:14px}.app .no::before{content:"○ ";color:var(--gold)}
.points{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--s4)}.points h3{font-size:18px;margin:var(--s3) 0 var(--s1)}.points p{margin:0;color:var(--ink-2);font-size:15px}
.dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--s3)}
.os-col{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:var(--s4)}.os-col h3{font-size:18px;margin-bottom:var(--s2)}
.os-col .links{display:flex;flex-direction:column;gap:6px;margin:0 0 var(--s3)}.os-col .links a{font-weight:600}.os-col p{margin:0;font-size:14.5px;color:var(--ink-2)}
details{margin-top:var(--s4);background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:var(--s3) var(--s4)}summary{cursor:pointer;font-weight:600}
details ul{margin:var(--s2) 0 0;padding-left:20px;font-size:14.5px}
.news{max-width:var(--prose)}.news ul{padding-left:20px;margin:0 0 var(--s3)}.news li{margin-bottom:var(--s2);color:var(--ink-2)}.news li strong{color:var(--ink)}
@media (max-width:900px){.how{grid-template-columns:1fr}.apps,.points,.dl{grid-template-columns:1fr}.themes{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:640px){section.sec{margin-top:var(--s6)}section.sec>.head{margin-bottom:var(--s4)}.hero{padding-top:var(--s5)}
.cta .btn{width:100%}.cards{grid-template-columns:1fr}.lead{font-size:17px}.frame{margin-top:var(--s4);padding:4px}.frame .bar{padding:2px 4px 6px}
.themes{display:grid;grid-auto-flow:column;grid-template-columns:none;grid-auto-columns:72%;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:var(--s2)}.themes li{scroll-snap-align:start}
.card,.app,.os-col{padding:var(--s3)}.steps li{padding-bottom:var(--s3)}}
`;

const CSS_DOCS = `
.docs{display:grid;grid-template-columns:220px minmax(0,1fr);gap:var(--s5);padding-top:var(--s5)}
.toc{position:sticky;top:76px;align-self:start;max-height:calc(100vh - 92px);overflow:auto;font-size:14px}
.toc summary{font-weight:700;margin-bottom:var(--s2);list-style:none}.toc ol{list-style:none;margin:0;padding:0}.toc li a{display:block;padding:4px 0;color:var(--ink-2);text-decoration:none}.toc li a:hover{color:var(--accent)}
.doc{max-width:820px}.doc h1{font-size:clamp(32px,5vw,48px);letter-spacing:-.03em}
.doc section{padding-top:var(--s5);border-top:1px solid var(--line);margin-top:var(--s5)}.doc section:first-of-type{border-top:0;margin-top:0;padding-top:0}
.doc img{border-radius:10px;border:1px solid var(--line)}
blockquote{margin:0 0 var(--s3);padding:var(--s2) var(--s3);border-left:4px solid var(--gold);background:var(--surface);border-radius:6px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:var(--s2);padding:0;list-style:none}
.grid li a{display:block;height:100%;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--surface);text-decoration:none;color:var(--ink)}
.grid li small{display:block;color:var(--muted);font-size:12.5px}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:var(--s3)}.gallery figure{margin:0}.gallery figcaption{font-size:13.5px;color:var(--muted);margin-top:6px}
.doc code{overflow-wrap:anywhere}.doc pre{overflow-x:auto;max-width:100%}.doc pre code{overflow-wrap:normal}.doc table{display:block;max-width:100%;overflow-x:auto}
@media (max-width:860px){.docs{grid-template-columns:minmax(0,1fr);gap:var(--s3);padding-top:var(--s4)}.toc{position:static;max-height:none;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:var(--s3)}}
`;

function page({ title, description, css, nav, body, og }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="color-scheme" content="light dark">${og ? `
<meta property="og:type" content="website"><meta property="og:url" content="${esc(og.url)}"><meta property="og:title" content="${esc(og.title)}">
<meta property="og:description" content="${esc(og.description)}"><meta property="og:image" content="${esc(og.image)}">
<meta property="og:image:width" content="1440"><meta property="og:image:height" content="900"><meta property="og:image:alt" content="${esc(og.imageAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f7f4ee" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#141210" media="(prefers-color-scheme: dark)">` : ''}
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<style>${CSS_BASE}${css}</style></head>
<body>
<header class="top"><div class="wrap"><a class="brand" href="index.html"><img src="favicon.svg" alt="" width="28" height="28">Agent Durbar</a>
<nav aria-label="Site">${nav}</nav></div></header>
${body}
<footer class="foot"><div class="wrap">
<nav aria-label="Footer"><a href="${GH}">GitHub</a><a href="docs.html">Docs</a><a href="${GH}/blob/main/CHANGELOG.md">Changelog</a><a href="${GH}/blob/main/SECURITY.md">Security</a><a href="${GH}/blob/main/LICENSE">License (MIT)</a><a href="${GH}/releases">Releases</a></nav>
<p>Made by <a href="https://github.com/three-feathers">Three Feathers</a> and contributors, spec-driven with GitHub Spec Kit. MIT licence.</p>
<p>Agent Durbar is an independent community project, not affiliated with, endorsed by or sponsored by GitHub, Microsoft, Anthropic or OpenAI. "GitHub Copilot", "Claude" and "Codex" are trademarks of their owners. This site is built from the repository on every change; nothing here tracks you.</p>
</div></footer>
</body></html>
`;
}

const img = (file, alt, { lazy = true, cls = '' } = {}) => {
  copied.add(`${SHOTS}/${file}`);
  return `<img${cls ? ` class="${cls}"` : ''} src="screenshots/${esc(file)}" alt="${esc(alt)}"${dims(`${SHOTS}/${file}`)}${lazy ? ' loading="lazy"' : ''} decoding="async">`;
};

/* Site delta 2026-10-20 (visitor rounds): every screenshot opens at full size in the same tab (no script); `crop` is a box in the
   source image's pixels [x, y, w, h], shown with plain CSS so a small figure shows the part that matters. */
const zoom = (file, inner, label) => `<a class="zoom" href="screenshots/${esc(file)}" aria-label="${esc(label)} (open full size)">${inner}</a>`;
const cropped = (file, alt, box) => {
  const m = /(\d+)x(\d+)\.png$/.exec(file);
  if (!box || !m) return img(file, alt);
  const W = Number(m[1]), [x, y, w, h] = box;
  return `<span class="crop" style="aspect-ratio:${w}/${h}">${img(file, alt).replace('<img ', `<img style="width:${(W / w * 100).toFixed(2)}%;margin-left:-${(x / w * 100).toFixed(2)}%;margin-top:-${(y / w * 100).toFixed(2)}%" `)}</span>`;
};

function landingHtml({ landing, readme, rel, changes }) {
  const a = assetsOf(rel), words = releaseWords(rel);
  const relUrl = rel ? rel.url : `${GH}/releases`;
  const link = (asset, label) => `<a href="${esc(asset ? asset.url : relUrl)}">${esc(label)}</a>`;
  const steps = installSteps(readme);
  const step = (os) => {
    if (!steps[os]) return '<p>See the install notes in the docs.</p>';
    const t = steps[os];
    // a long note (Windows: SmartScreen, the hash check, PowerShell) shows its first sentence; the rest is one click away
    const cut = t.length > 260 ? t.slice(120).search(/\.\s/) : -1;
    if (cut < 0) return `<p>${mdRoot.parseInline(t)}</p>`;
    const at = 120 + cut + 1;
    return `<p>${mdRoot.parseInline(t.slice(0, at))}</p><details><summary>More for ${esc(os)}</summary><p>${mdRoot.parseInline(t.slice(at).trim())}</p></details>`;
  };
  const h = landing.hero;
  const osLinks = rel
    ? [[a.macArm, 'macOS Apple Silicon'], [a.macIntel, 'macOS Intel'], [a.win, 'Windows'], [a.linux, 'Linux']].filter(([x]) => x).map(([x, l]) => `<span>${link(x, l)}</span>`).join('')
    : `<span><a href="${GH}/releases">macOS, Windows and Linux builds on the Releases page</a></span>`;
  const news = shortChanges(changes);

  const nav = `<a href="#features">Features</a><a href="#themes">Themes</a><a href="#apps">Agent apps</a><a class="keep" href="#download">Download</a><a class="keep" href="docs.html">Docs</a><a class="keep gh" href="${GH}">GitHub</a>`;
  const body = `<main>
<div class="hero"><div class="wrap">
<p class="eyebrow">${esc(h.eyebrow || '')}</p>
<h1>${esc(h.title)}</h1>
<p class="lead">${esc(h.tagline)}</p>
<div class="cta"><a class="btn primary" href="${esc(relUrl)}">${esc(words.button)}</a><a class="btn secondary" href="${GH}">View on GitHub</a></div>
<p class="os">${osLinks}</p>
<p class="status" id="status">${esc(landing.status)}</p>
<div class="frame"><div class="bar" aria-hidden="true"><i></i><i></i><i></i></div>${zoom(h.image, img(h.image, h.alt || h.title, { lazy: false }), 'The office screenshot')}</div>${h.caption ? `<p class="caption">${esc(h.caption)}<span class="phone-only"> Tap the picture to see it full size.</span></p>` : ''}${h.nameNote ? `<p class="name-note">${esc(h.nameNote)}</p>` : ''}
</div></div>

<div class="wrap">
<section class="sec" id="features"><div class="head"><p class="eyebrow">Why Durbar</p><h2>One calm place for every agent</h2></div>
<div class="cards">${landing.cards.map((c) => `<article class="card"><div class="ico"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[c.icon]}</svg></div>
<h3>${esc(c.title)}</h3><p>${esc(c.text)}</p>${c.screenshot ? img(c.screenshot, c.alt || c.title) : ''}<a class="more" href="docs.html#${esc(c.readmeAnchor)}">Read more<span aria-hidden="true"> →</span></a></article>`).join('\n')}</div>
</section>

<section class="sec" id="how"><div class="head"><p class="eyebrow">How it works</p><h2>Three steps to a working office</h2></div>
<div class="how"><ol class="steps">${landing.howItWorks.map((s) => `<li><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></li>`).join('')}</ol>
<div>${(() => { const s = landing.howItWorks.find((x) => x.screenshot); return s ? `<figure class="shot">${zoom(s.screenshot, cropped(s.screenshot, s.alt || s.title, s.crop), s.alt || s.title)}${s.caption ? `<figcaption>${esc(s.caption)}</figcaption>` : ''}</figure>` : ''; })()}</div></div>
</section>

<div class="durbar" role="presentation"></div>

<section class="sec flush" id="themes"><div class="head"><p class="eyebrow">Themes</p><h2>Make the office yours</h2><p class="lead">Two built-in looks change the whole app live: colours, frames, people and furniture. Status and permission words stay the same in every one.</p></div>
<ul class="themes">${landing.themes.map((t) => `<li><figure><div class="tz">${zoom(t.screenshot, img(t.screenshot, `The office in the ${t.name} theme`), `The ${t.name} theme`)}</div><figcaption><span class="sw" style="background:${esc(t.swatch)}"></span>${esc(t.name)}</figcaption></figure></li>`).join('')}</ul>
</section>

<section class="sec" id="apps"><div class="head"><p class="eyebrow">Agent apps</p><h2>Works with the agents you already use</h2><p>Durbar drives the agent apps you installed and signed in to yourself. What we checked, and what we have not yet:</p></div>
<div class="apps">${landing.harnesses.map((x) => `<article class="app"><h3>${esc(x.name)}</h3><p class="ok">${esc(x.verified)}</p><p class="no">${esc(x.notYet)}</p></article>`).join('')}</div>
<p class="small"><a href="docs.html#harnesses">Details for each agent app</a></p>
${landing.proof ? `<p class="proof">${esc(landing.proof)} <a href="docs.html#specs-index">The specs</a> · <a href="https://github.com/orgs/three-feathers/projects/1">The board</a></p>` : ''}
</section>

<section class="sec" id="safety"><div class="head"><p class="eyebrow">Safety and cost</p><h2>Agents act only as far as you allow</h2></div>
<div class="points">${landing.safety.map((s, i) => `<div><div class="ico"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[['eye', 'lock', 'gauge'][i % 3]]}</svg></div><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></div>`).join('')}</div>
<p class="small"><a href="docs.html#safety-model">The full safety model</a> · <a href="docs.html#costs-and-caps">Costs and spending limits</a> · <a href="${GH}/blob/main/SECURITY.md">Report a security problem</a></p>
</section>

${Array.isArray(landing.faq) && landing.faq.length ? `<section class="sec" id="faq"><div class="head"><p class="eyebrow">Questions</p><h2>Before you try it</h2></div>
<div class="faq">${landing.faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}${f.readmeAnchor ? ` <a href="docs.html#${esc(f.readmeAnchor)}">More</a>` : ''}</p></details>`).join('')}</div>
</section>` : ''}

<div class="durbar" role="presentation"></div>

<section class="sec flush" id="download"><div class="head"><p class="eyebrow">Download</p><h2>${esc(words.install)}</h2><p>${rel ? `Latest: <a href="${esc(rel.url)}"><b>${esc(rel.tag)}</b></a>${rel.pre ? ' (pre-release)' : ''}${rel.date ? ', ' + esc(rel.date) : ''}. ` : ''}The builds are not code-signed yet, so your system warns you the first time. Only open files from the Releases page.</p></div>
<div class="dl">
<div class="os-col"><h3>macOS</h3><div class="links">${link(a.macArm, 'Apple Silicon (.dmg)')}${link(a.macIntel, 'Intel (.dmg)')}</div>${step('macOS')}</div>
<div class="os-col"><h3>Windows 10/11</h3><div class="links">${link(a.win, 'Installer (.exe)')}</div>${step('Windows')}</div>
<div class="os-col"><h3>Linux</h3><div class="links">${link(a.linux, 'AppImage (x64)')}</div>${step('Linux')}</div>
</div>
<details><summary>Check the download (SHA-256)</summary>
<p class="small">Compare your file with ${a.sums ? `<a href="${esc(a.sums.url)}">SHA256SUMS.txt</a>` : `<code>SHA256SUMS.txt</code> on the <a href="${esc(relUrl)}">release page</a>`}:</p>
<ul><li>macOS: <code>shasum -a 256 Agent-Durbar-*.dmg</code></li><li>Windows: <code>certutil -hashfile Agent-Durbar-Setup-*.exe SHA256</code></li><li>Linux: <code>sha256sum -c SHA256SUMS.txt --ignore-missing</code></li></ul>
</details>
</section>

${news ? `<section class="sec" id="new"><div class="head"><p class="eyebrow">What's new</p><h2>${esc(news.head)}</h2></div>
<div class="news">${news.intro ? `<p class="lead">${mdRoot.parseInline(news.intro)}</p>` : `<ul>${news.bullets.map((b) => `<li>${mdRoot.parseInline(b)}</li>`).join('')}</ul>`}
<p><a href="${GH}/blob/main/CHANGELOG.md">Full changelog on GitHub</a> · <a href="docs.html#whats-new">All of this release</a></p></div>
</section>` : ''}
</div>
</main>`;
  return page({
    title: 'Agent Durbar: see all your AI agents at once',
    description: h.tagline,
    og: { url: SITE_URL, title: 'Agent Durbar: every AI coding agent in one office', description: 'See which Copilot, Claude Code and Codex agents need you. Read-only by default. ' + words.og, image: SITE_URL + 'screenshots/' + h.image, imageAlt: h.alt || h.title },
    css: CSS_LANDING,
    nav,
    body,
  });
}

function docsHtml({ readme, intro, feats, gallery, changes, specsMd = '' }) {
  const mdDocs = makeMd('', { ids: true });
  const titles = sectionTitles(readme).filter((t) => t !== 'Contents');
  const slug = slugger();
  const secs = titles.map((t) => ({ id: slug(t), title: t, html: mdDocs.parse(section(readme, t)) }));
  const status = (/^> \*\*Status[\s\S]*?(?=\n\n)/m.exec(readme) || [''])[0];
  const extra = [
    { id: 'features', title: 'Every built feature', html: `<p class="small">Each card is a built feature with its spec: what it does, how it was checked, and its honest limits.</p><ul class="grid">${feats.map((f) => `<li><a href="${esc(f.href)}"><small>Spec ${esc(f.num)}</small>${esc(f.title)}</a></li>`).join('')}</ul>` },
    { id: 'gallery', title: 'Screenshots', html: `<div class="gallery">${gallery.map((g) => `<figure><a href="screenshots/${esc(g.file)}">${img(g.file, g.alt || g.caption)}</a><figcaption>${esc(g.caption)}</figcaption></figure>`).join('')}</div>` },
    // the whole specs index (generated; specs/README.md on GitHub has only its text), links to the specs on GitHub
    { id: 'specs-index', title: 'Specs index', html: makeMd('specs/').parse(specsMd.replace(/^# .*\n/, '')) },
    { id: 'whats-new', title: "What's new", html: changes ? `<h3>${esc(changes.head)}</h3>${mdRoot.parse(changes.body)}<p><a href="${GH}/blob/main/CHANGELOG.md">Full changelog</a></p>` : '' },
  ];
  const all = [...secs, ...extra];
  const nav = `<a href="index.html#features">Features</a><a class="keep" href="index.html#download">Download</a><a class="keep" href="docs.html">Docs</a><a class="keep gh" href="${GH}">GitHub</a>`;
  const body = `<main class="wrap docs">
<nav class="toc" aria-label="Contents"><details open><summary>Contents</summary><ol>${all.map((s) => `<li><a href="#${esc(s.id)}">${esc(s.title)}</a></li>`).join('')}</ol></details></nav>
<div class="doc">
<h1>Agent Durbar docs</h1>
<p class="lead">${mdRoot.parseInline(intro)}</p>
${status ? mdRoot.parse(status) : ''}
${all.map((s) => `<section id="${esc(s.id)}"><h2>${esc(s.title)}</h2>${s.html}</section>`).join('\n')}
</div>
</main>`;
  return page({ title: 'Agent Durbar docs', description: intro.replace(/\*\*/g, ''), css: CSS_DOCS, nav, body });
}

/*
 * Spec 050 delta 2026-10-26 (FR-014): unlisted talk pages. docs/site/talk/ is copied to _site/talk/ as it is (hand-written
 * static HTML, CSS, JS, fonts and art; the talk's video, captions and poster are dropped into the same folder). A talk
 * page names a repository screenshot as `shots/<file>.png`; that file is copied from docs/screenshots next to the page,
 * so no picture is committed twice. Nothing on the site links to these pages and they carry noindex,nofollow
 * (scripts/test-site.js checks both). Returns the talk pages' paths relative to the output folder.
 */
const TALK_SRC = 'docs/site/talk';
function copyTalks(out) {
  const src = path.join(ROOT, TALK_SRC);
  if (!fs.existsSync(src)) return [];
  const pages = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(src, rel), { withFileTypes: true })) {
      const r = path.join(rel, e.name);
      if (e.isSymbolicLink()) throw new Error(`${TALK_SRC}/${r}: symbolic links are not copied`);
      if (e.isDirectory()) { walk(r); continue; }
      const to = path.join(out, 'talk', r);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(src, r), to);
      if (!e.name.endsWith('.html')) continue;
      pages.push(path.join('talk', r).split(path.sep).join('/'));
      for (const m of fs.readFileSync(path.join(src, r), 'utf8').matchAll(/="shots\/([A-Za-z0-9._-]+\.png)"/g)) {
        const shot = path.join(ROOT, SHOTS, m[1]);
        if (!fs.existsSync(shot)) throw new Error(`${TALK_SRC}/${r}: missing screenshot ${SHOTS}/${m[1]}`);
        fs.mkdirSync(path.join(out, 'talk', path.dirname(r), 'shots'), { recursive: true });
        fs.copyFileSync(shot, path.join(out, 'talk', path.dirname(r), 'shots', m[1]));
      }
    }
  };
  walk('');
  return pages.sort();
}

/*
 * Spec 104 FR-008 (T003): nothing unreleased. docs/site/unreleased.json lists exact phrases (two words or more, so a common word
 * a shipped feature also uses never trips it) for worlds and features not yet in a release. The build fails when one appears in
 * the generated HTML or feed, in a caption or transcript, or in README.md. Text is compared after HTML tags and entities, Markdown
 * marks, accents and case are taken out, and a run of spaces, hyphens or underscores matches any other. Pictures cannot be scanned.
 */
const UNRELEASED_FILE = 'docs/site/unreleased.json';
function unreleasedPhrases(json) {
  const errs = [];
  if (!json || typeof json !== 'object' || !Array.isArray(json.phrases)) return { phrases: [], errs: ['unreleased.json needs a "phrases" array'] };
  const phrases = [];
  json.phrases.forEach((p, i) => {
    if (typeof p !== 'string' || !p.trim()) { errs.push(`phrases[${i}] is not a phrase`); return; }
    if (fold(p).split(' ').filter(Boolean).length < 2) { errs.push(`phrases[${i}] is one word: list exact phrases of two words or more (spec 104 FR-008)`); return; }
    phrases.push(p.trim());
  });
  return { phrases, errs };
}
function loadUnreleased(file = process.env.SITE_UNRELEASED || path.join(ROOT, UNRELEASED_FILE)) {
  let json;
  try { json = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${UNRELEASED_FILE} cannot be read: ${e.message}`); }
  const { phrases, errs } = unreleasedPhrases(json);
  if (errs.length) throw new Error(`${UNRELEASED_FILE}:\n- ${errs.join('\n- ')}`);
  return phrases;
}
/*
 * A text with every HTML tag taken out (replaced by `sep`), for reading what a page shows. Not a sanitiser: nothing it returns is
 * put into a page (output is always escaped with esc()). A `<` starts a tag only when a letter, `/`, `!` or `?` follows it and a
 * `>` closes it on the same line; any other `<` ("1 < 2") is text and kept, so nothing after it is hidden (review of PR #1106,
 * round 3). Linear: the next `>` and line end are found in one backward pass. (CodeQL js/incomplete-multi-character-sanitization
 * flagged the regex form, round 2.)
 */
function withoutTags(t, sep = '') {
  const s = String(t);
  const nextGt = new Array(s.length + 1);
  let gt = -1;
  for (let i = s.length - 1; i >= 0; i--) { if (s[i] === '\n') gt = -1; else if (s[i] === '>') gt = i; nextGt[i] = gt; }
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '<' && i + 1 < s.length && /[A-Za-z/!?]/.test(s[i + 1]) && nextGt[i + 1] > i) { out += sep; i = nextGt[i + 1]; continue; }
    out += c;
  }
  return out;
}
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/* Lower case, accents off, separators to one space. */
function fold(t) {
  return String(t).replace(/\p{Default_Ignorable_Code_Point}/gu, '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[\s_\-\u2010-\u2015]+/g, ' ').trim();
}
/* The readings of a text a reader could see: as written, with tags removed, with tags as spaces, with Markdown marks removed. */
function readings(text) {
  const decoded = String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
    return ENTITIES[e.toLowerCase()] !== undefined ? ENTITIES[e.toLowerCase()] : m;
  });
  const out = [decoded, withoutTags(decoded), withoutTags(decoded, ' '), decoded.replace(/\\(?=[!-/:-@[-`{-~])/g, '').replace(/[*`~]+/g, '')];
  return out.map(fold);
}
/* The phrases of `phrases` found in `text` (each once). */
function unreleasedHits(text, phrases) {
  const rs = readings(text).map((r) => ` ${r.replace(/[^\p{L}\p{N}]+/gu, ' ')} `);
  return phrases.filter((p) => { const f = ` ${fold(p).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `; return rs.some((r) => r.includes(f)); });
}
/* Every public text the gate reads: the built site's pages, feeds, captions and transcripts, README.md, and the captions in git. */
function publicTexts(out, root = ROOT) {
  const list = [];
  const walk = (dir, label, re) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) throw new Error(`${label}/${e.name}: symbolic links are not published`);
      if (e.isDirectory()) walk(p, `${label}/${e.name}`, re);
      else if (re.test(e.name)) list.push({ where: `${label}/${e.name}`, text: fs.readFileSync(p, 'utf8') });
    }
  };
  if (out) walk(out, '_site', /\.(html|xml|vtt|txt|md)$/i);
  list.push({ where: 'README.md', text: fs.readFileSync(path.join(root, 'README.md'), 'utf8') });
  walk(path.join(root, 'docs/site/captions'), 'docs/site/captions', /\.(vtt|txt|md)$/i);
  return list;
}
function unreleasedProblems(sources, phrases) {
  const errs = [];
  for (const s of sources) for (const p of unreleasedHits(s.text, phrases)) errs.push(`${s.where}: names "${p}", which is not in a release (${UNRELEASED_FILE}, spec 104 FR-008)`);
  return errs;
}
/* Spec 104 FR-008: the site's specs index leaves out the note of a `draft` spec, since notes name planned work. */
function stripDraftNotes(index) {
  return String(index).split('\n').map((l) => l.replace(/^(\| \[\d{3}\]\([^)]+\) \| .+ \| \*{0,2}draft\*{0,2}): .*( \|)\s*$/i, '$1$2')).join('\n');
}
/* Spec 104 FR-008: docs/site/worlds.json, the worlds the site may show, each with the `v*` release that holds it (a CHANGELOG heading). */
const WORLDS_FILE = 'docs/site/worlds.json';
function validateWorlds(worlds, { changelog, phrases = [] }) {
  const errs = [];
  if (!worlds || typeof worlds !== 'object' || !Array.isArray(worlds.worlds)) return ['worlds.json needs a "worlds" array'];
  const released = new Set([...String(changelog).matchAll(/^## (v\d+\.\d+\.\d+)\b/gm)].map((m) => m[1]));
  const names = new Set();
  worlds.worlds.forEach((w, i) => {
    if (!w || typeof w !== 'object') { errs.push(`worlds[${i}] is not an object`); return; }
    for (const k of Object.keys(w)) if (!['name', 'release', 'spec'].includes(k)) errs.push(`worlds[${i}] has an unknown key "${k}"`);
    if (typeof w.name !== 'string' || !w.name.trim()) errs.push(`worlds[${i}].name is missing`);
    else if (names.has(fold(w.name))) errs.push(`worlds[${i}].name "${w.name}" is listed twice`);
    else names.add(fold(w.name));
    if (typeof w.release !== 'string' || !/^v\d+\.\d+\.\d+$/.test(w.release)) errs.push(`worlds[${i}].release must be a stable v* tag`);
    else if (!released.has(w.release)) errs.push(`worlds[${i}].release ${w.release} is not a release in CHANGELOG.md`);
    if (typeof w.spec !== 'string' || !/^specs\/\d{3}-[a-z0-9-]+\/spec\.md$/.test(w.spec)) errs.push(`worlds[${i}].spec must be a specs/NNN-name/spec.md path`);
    if (typeof w.name === 'string' && unreleasedHits(w.name, phrases).length) errs.push(`worlds[${i}].name "${w.name}" is also on the unreleased list`);
  });
  return errs;
}

/*
 * Spec 104 FR-022..FR-025, FR-024a (T006): docs/site/media.json, the manifest of the site's videos and posters. The files live as
 * assets of the `media-library` release and are fetched and hash-checked at deploy (T008); this checks the manifest itself, so a
 * pull-request build checks every entry without fetching anything (FR-025). Captions are WebVTT in git under docs/site/captions/.
 */
const MEDIA_FILE = 'docs/site/media.json';
const MB = 1024 * 1024;
// FR-022: our own budgets (a short is a release asset for YouTube only, not deployed); FR-021: 1280x720 at most, 30 fps at most
const MEDIA_KINDS = {
  film: { bytes: 20 * MB, seconds: 240, video: true },
  explainer: { bytes: 6 * MB, seconds: 90, video: true },
  clip: { bytes: 2 * MB, seconds: 40, video: true },
  short: { bytes: 20 * MB, seconds: 60, video: true, vertical: true, notOnSite: true },
  poster: { bytes: 60 * 1024, video: false },
};
const MEDIA_SITE_MAX = 600 * MB;
const MEDIA_KEYS = ['name', 'kind', 'bytes', 'sha256', 'duration', 'width', 'height', 'fps', 'poster', 'captions', 'title', 'licence', 'madeBy', 'approvedBy'];
function validateMedia(manifest, { root = ROOT } = {}) {
  const errs = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) || !Array.isArray(manifest.files)) return ['media.json needs a "files" array'];
  for (const k of Object.keys(manifest)) if (k !== 'files') errs.push(`media.json has an unknown key "${k}"`);
  const byName = new Map();
  manifest.files.forEach((f, i) => {
    if (!f || typeof f !== 'object' || Array.isArray(f)) { errs.push(`files[${i}] is not an object`); return; }
    const at = `files[${i}]${typeof f.name === 'string' ? ` (${f.name.slice(0, 80)})` : ''}`;
    for (const k of Object.keys(f)) if (!MEDIA_KEYS.includes(k)) errs.push(`${at} has an unknown key "${k}"`);
    const kind = Object.prototype.hasOwnProperty.call(MEDIA_KINDS, f.kind) ? MEDIA_KINDS[f.kind] : null;
    if (!kind) { errs.push(`${at}.kind must be one of ${Object.keys(MEDIA_KINDS).join(', ')}`); return; }
    const ext = kind.video ? /\.mp4$/ : /\.(webp|png|jpg)$/;
    if (typeof f.name !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,99}$/.test(f.name) || !ext.test(f.name) || f.name.includes('..')) errs.push(`${at}.name must be a plain lower-case file name ending ${kind.video ? '.mp4' : '.webp, .png or .jpg'}`);
    else if (byName.has(f.name)) errs.push(`${at}.name is listed twice`);
    else byName.set(f.name, f);
    if (!Number.isSafeInteger(f.bytes) || f.bytes <= 0) errs.push(`${at}.bytes must be a positive whole number`);
    else if (f.bytes > kind.bytes) errs.push(`${at} is ${f.bytes} bytes, over the ${f.kind} budget of ${kind.bytes} (spec 104 FR-022)`);
    if (typeof f.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256)) errs.push(`${at}.sha256 must be 64 lower-case hex digits (spec 104 FR-024)`);
    for (const k of ['licence', 'madeBy', 'approvedBy']) if (typeof f[k] !== 'string' || !f[k].trim()) errs.push(`${at}.${k} is missing (spec 104 FR-024a)`);
    if (kind.video) {
      if (!(typeof f.duration === 'number' && Number.isFinite(f.duration) && f.duration > 0)) errs.push(`${at}.duration must be seconds above 0`);
      else if (f.duration > kind.seconds) errs.push(`${at} runs ${f.duration} s, over the ${f.kind} limit of ${kind.seconds} s (spec 104 FR-022)`);
      const [mw, mh] = kind.vertical ? [720, 1280] : [1280, 720];
      if (!Number.isSafeInteger(f.width) || !Number.isSafeInteger(f.height) || f.width <= 0 || f.height <= 0) errs.push(`${at}.width and .height must be whole pixels`);
      else if (f.width > mw || f.height > mh) errs.push(`${at} is ${f.width}x${f.height}, over ${mw}x${mh} (spec 104 FR-021, FR-028)`);
      if (!(typeof f.fps === 'number' && f.fps > 0 && f.fps <= 30)) errs.push(`${at}.fps must be above 0 and at most 30 (spec 104 FR-021)`);
      if (typeof f.title !== 'string' || !f.title.trim()) errs.push(`${at}.title is missing (the player's name)`);
      if (!kind.notOnSite) {
        if (typeof f.poster !== 'string' || !f.poster) errs.push(`${at}.poster is missing (spec 104 FR-023, SC-003)`);
        if (typeof f.captions !== 'string' || !f.captions) errs.push(`${at}.captions is missing (spec 104 FR-023, SC-003)`);
        else if (!/^docs\/site\/captions\/[a-z0-9][a-z0-9._-]{0,99}\.vtt$/.test(f.captions) || f.captions.includes('..')) errs.push(`${at}.captions must be a docs/site/captions/<name>.vtt path`);
        else {
          let vtt = null;
          try { vtt = fs.readFileSync(path.join(root, f.captions), 'utf8'); } catch { /* missing */ }
          if (vtt === null) errs.push(`${at}.captions ${f.captions} does not exist`);
          else if (!/^\uFEFF?WEBVTT(?:[ \t].*)?\r?\n/.test(vtt) || !vtt.includes('-->')) errs.push(`${at}.captions ${f.captions} is not WebVTT with at least one cue`);
        }
      }
    } else for (const k of ['duration', 'fps', 'poster', 'captions']) if (f[k] !== undefined) errs.push(`${at}.${k} is for videos only`);
  });
  let site = 0;
  for (const f of byName.values()) {
    const kind = MEDIA_KINDS[f.kind];
    if (kind && !kind.notOnSite && Number.isSafeInteger(f.bytes)) site += f.bytes;
    if (kind && kind.video && !kind.notOnSite && typeof f.poster === 'string' && f.poster) {
      const p = byName.get(f.poster);
      if (!p || p.kind !== 'poster') errs.push(`${f.name}.poster "${f.poster.slice(0, 80)}" is not a poster in the manifest (spec 104 SC-003)`);
    }
  }
  if (site > MEDIA_SITE_MAX) errs.push(`the site's media add up to ${site} bytes, over ${MEDIA_SITE_MAX} (spec 104 FR-022: the oldest clips leave the site)`);
  return errs;
}
/* The text of a WebVTT file's cues, for the transcript under a player. */
function vttText(vtt) {
  // a cue's timing line holds the WebVTT arrow; its text lines lose their tags (<b>, <v Name>); the caller escapes the result
  return String(vtt).replace(/\r\n?/g, '\n').split(/\n{2,}/).filter((b) => b.includes('-->'))
    .map((b) => withoutTags(b.split('\n').filter((l) => !l.includes('-->') && !/^\d+$/.test(l.trim())).join(' ')).trim()).filter(Boolean).join(' ');
}
/*
 * Spec 104 FR-023: the one player. No autoplay or loop, no sound until pressed, poster, size, captions and the transcript in the page.
 * FR-025: a build without the files (pull requests, tests) keeps the poster's place and says the video was not fetched.
 */
function videoTag(entry, { root = ROOT, fetched = false } = {}) {
  const vtt = fs.readFileSync(path.join(root, entry.captions), 'utf8');
  const cap = `captions/${path.posix.basename(entry.captions)}`;
  const box = `width="${entry.width}" height="${entry.height}"`;
  const player = fetched
    ? `<video controls preload="none" playsinline ${box} poster="media/${esc(entry.poster)}" aria-label="${esc(entry.title)}"><source src="media/${esc(entry.name)}" type="video/mp4"><track kind="captions" default src="${esc(cap)}" srclang="en" label="English"></video>`
    : `<div class="vid-off" style="aspect-ratio:${entry.width}/${entry.height}" role="img" aria-label="${esc(entry.title)}: video not fetched in this build"><p>Video not fetched in this build: ${esc(entry.title)}</p></div>`;
  return `<figure class="vid">${player}<details><summary>Transcript</summary><p>${esc(vttText(vtt))}</p></details></figure>`;
}
/* Spec 104 FR-023: what the build refuses in its own pages: every <video> has controls, preload="none", playsinline, a poster, a
 * size and a captions track, and none autoplays or loops. Returns the problems found in `html`. */
function playerProblems(html, where = 'page') {
  const errs = [];
  for (const m of String(html).matchAll(/<video\b[^>]*>[\s\S]*?<\/video>|<video\b[^>]*>/gi)) {
    const tag = /^<video\b[^>]*>/i.exec(m[0])[0];
    if (/\s(autoplay|loop)\b/i.test(tag)) errs.push(`${where}: a <video> with autoplay or loop (spec 104 FR-023)`);
    for (const [re, what] of [[/\scontrols\b/i, 'controls'], [/\spreload="none"/i, 'preload="none"'], [/\splaysinline\b/i, 'playsinline'], [/\sposter="[^"]+"/i, 'a poster'], [/\swidth="\d+"/i, 'a width'], [/\sheight="\d+"/i, 'a height']]) if (!re.test(tag)) errs.push(`${where}: a <video> without ${what} (spec 104 FR-023)`);
    if (!/<track\b[^>]*\skind="captions"[^>]*\sdefault\b|<track\b[^>]*\sdefault\b[^>]*\skind="captions"/i.test(m[0])) errs.push(`${where}: a <video> without a default captions track (spec 104 FR-023)`);
  }
  if (/<audio\b/i.test(html)) errs.push(`${where}: an <audio> element (spec 104 FR-023: sound only from a pressed video)`);
  return errs;
}

async function main() {
  const readme = siteSource();
  const intro = readme.split('\n').find((l) => l.startsWith('Agent Durbar is ')) || '';
  const landing = JSON.parse(read('docs/site/landing.json'));
  const errs = validateLanding(landing, { readme });
  if (errs.length) throw new Error(`docs/site/landing.json is out of step:\n- ${errs.join('\n- ')}`);
  const gallery = JSON.parse(read('docs/site/gallery.json'));
  // spec 025 delta 2026-10-22: the index rows are not committed; they are built from each spec's specs-index block
  const specsGen = specsIndex.generate(ROOT);
  if (specsGen.errors.length) console.warn(`specs index: ${specsGen.errors.length} problem(s) (npm run specs:check)`);
  const specsMd = stripDraftNotes(specsGen.text); // spec 104 FR-008: no note of a draft spec on the site
  const phrases = loadUnreleased();
  const worldErrs = validateWorlds(JSON.parse(read(WORLDS_FILE)), { changelog: read('CHANGELOG.md'), phrases });
  if (worldErrs.length) throw new Error(`${WORLDS_FILE} is out of step:\n- ${worldErrs.join('\n- ')}`);
  const media = JSON.parse(read(MEDIA_FILE));
  const mediaErrs = validateMedia(media);
  if (mediaErrs.length) throw new Error(`${MEDIA_FILE} is out of step:\n- ${mediaErrs.join('\n- ')}`);
  const feats = features(specsMd, landing.featuresExclude);
  const changes = latestChanges(read('CHANGELOG.md'));
  const rel = await latestRelease();

  const index = landingHtml({ landing, readme, rel, changes });
  const docs = docsHtml({ readme, intro, feats, gallery, changes, specsMd });

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, 'screenshots'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'index.html'), index);
  fs.writeFileSync(path.join(OUT, 'docs.html'), docs);
  fs.copyFileSync(path.join(ROOT, 'build', 'logo', 'icon-1-32.svg'), path.join(OUT, 'favicon.svg')); // spec 101 FR-051: icon 1 on its 32 px grid, a browser scales it for a tab
  fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
  for (const r of copied) {
    const src = path.join(ROOT, r);
    if (!fs.existsSync(src)) throw new Error(`missing image: ${r}`);
    fs.copyFileSync(src, path.join(OUT, 'screenshots', path.basename(r)));
  }
  const talks = copyTalks(OUT);
  // spec 104 FR-023: captions are text in git, copied next to the pages for the players' <track>
  for (const f of media.files) if (f.captions) { fs.mkdirSync(path.join(OUT, 'captions'), { recursive: true }); fs.copyFileSync(path.join(ROOT, f.captions), path.join(OUT, 'captions', path.posix.basename(f.captions))); }
  // spec 104 FR-023, FR-008: the build refuses a bad player and any unreleased phrase in what it publishes (and in README.md)
  const gate = [...playerProblems(index, 'index.html'), ...playerProblems(docs, 'docs.html'), ...unreleasedProblems(publicTexts(OUT), phrases)];
  if (gate.length) { fs.rmSync(OUT, { recursive: true, force: true }); throw new Error(`the site is not published:\n- ${gate.join('\n- ')}`); }
  console.log(`site: ${OUT} (index ${index.length} B, docs ${docs.length} B, ${feats.length} features, ${gallery.length} gallery images, ${copied.size} images copied${rel ? ', release ' + rel.tag : ', no release info'}${talks.length ? `, ${talks.length} unlisted talk page(s)` : ''})`);
}

module.exports = { SHOT_1280, makeMd, copiedImages: () => copied, withoutTags, pickRelease, APP_TAG_RE, unreleasedPhrases, loadUnreleased, unreleasedHits, readings, fold, publicTexts, unreleasedProblems, stripDraftNotes, validateWorlds, validateMedia, MEDIA_KINDS, MEDIA_SITE_MAX, vttText, videoTag, playerProblems, siteSource, copyTalks, validateLanding, headingAnchors, harnessNames, installSteps, features, latestChanges, shortChanges, stripRefs, slugger, landingBullet, LANDING_REF_RE, bulletSiteProblems };

if (require.main === module) {
  main().catch((e) => {
    console.error(e && e.message ? e.message : e);
    process.exit(1);
  });
}
