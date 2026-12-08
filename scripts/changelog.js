#!/usr/bin/env node
/*
 * Spec 025 delta 2026-10-22: CHANGELOG fragments, so pull requests stop colliding in CHANGELOG.md's "Unreleased" section.
 * Each PR adds one small file `changelog.d/<branch-or-topic>.md` with its bullet line(s); a release folds them into CHANGELOG.md.
 *
 *   node scripts/changelog.js check                      validate fragments; warn (or fail, after the cut-over) on bullets under Unreleased
 *   node scripts/changelog.js preview                    print the bullets the next release would get, change nothing
 *   node scripts/changelog.js build --release "<heading>" [--dry-run] [--previous <tag>]
 *                                                        new "## <heading>" section under Unreleased with every fragment and every
 *                                                        bullet still under Unreleased; deletes the fragments; marks the cut-over
 *   node scripts/changelog.js build --release "<heading>" --stdout [--previous <tag>]
 *                                                        spec 008 FR-117: print only that section (the release notes of a tag),
 *                                                        change nothing; a version already in CHANGELOG.md prints its section
 *
 * Fragment format: one or more top-level bullets ("- text"), each optionally followed by indented lines ("  more" or "  - sub");
 * blank lines between bullets are fine; nothing else (no headings, no unindented prose). Spec 008 FR-173: a fragment may end with
 * the indented field lines "  Highlight: <one line>" and "  Scene: <scene id>" (the release clip, scripts/release-video.js) and, spec 008 FR-486, "  Security: yes" (the
 * fragment is a security fix, or a change to a protection users relied on: its bullets lead the release notes and the CHANGELOG section); they are
 * metadata, dropped from the folded text, and a fragment without them is fine. File names are lower case
 * (`[a-z0-9][a-z0-9._-]*.md`) so two names never clash on a case-insensitive disk (Windows, macOS); changelog.d/README.md
 * explains the folder and is not a fragment.
 *
 * Transition (the open PRs still edit Unreleased the old way): until CHANGELOG.md's Unreleased section carries the cut-over marker,
 * bullets there are only a warning, and `build` folds them like fragments. The first `build` writes the marker, so from then on a
 * hand-written Unreleased bullet fails `check` (and `npm test`). Plain Node, no shell, no network.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MARKER = '<!-- changelog.d: fragments only; a bullet here fails npm run changelog:check -->';
const INTRO = 'Not released yet: each change is a file in [`changelog.d/`](changelog.d/) until the next release folds them in (`npm run changelog:preview` lists them).';
const MARKER_RE = /<!--\s*changelog\.d: fragments only\b/;
const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,79}\.md$/;
const NOT_FRAGMENTS = new Set(['README.md', '.gitkeep']);

const norm = (s) => String(s).replace(/\r\n?/g, '\n');

/* Split CHANGELOG.md into the lines before Unreleased, the Unreleased heading, its body lines, and the rest (from the next "## "). */
function splitChangelog(text) {
  const lines = norm(text).split('\n');
  const start = lines.findIndex((l) => /^## Unreleased\b/.test(l));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  return { before: lines.slice(0, start), heading: lines[start], body: lines.slice(start + 1, end), rest: lines.slice(end) };
}

/* Bullet blocks in a list of lines: a top-level "- " line plus the indented lines under it. Returns { bullets, other }. */
function bulletBlocks(lines) {
  const bullets = [];
  const other = [];
  let cur = null;
  for (const l of lines) {
    if (/^-[ \t]+\S/.test(l)) { cur = [l]; bullets.push(cur); continue; }
    if (cur && /^\s+\S/.test(l)) { cur.push(l); continue; }
    cur = null;
    other.push(l);
  }
  return { bullets: bullets.map((b) => b.join('\n')), other };
}

/* Spec 008 FR-173: the fragment fields, the scene ids a `Scene:` may name (the clip's catalogue without its title and end cards). */
const FIELD_RE = /^[ \t]+(Highlight|Scene|Security):[ \t]*(.*)$/;
const HIGHLIGHT_MAX = 100;
const HIGHLIGHTS_MAX = 5;
function sceneIds() {
  try { return Object.keys(require('./release-video.js').SCENES).filter((k) => k !== 'intro' && k !== 'outro'); } catch { return []; }
}

/*
 * Spec 008 FR-173 (review on #1083): a Highlight goes unattended into public release notes, so it is plain text from an allow-list:
 * letters, digits, spaces and . , ; : ' - / + % ?, and `*` only as balanced **bold**. No link, image, mention, issue reference,
 * HTML, code span, table pipe, URL, or control or invisible (bidi, zero-width) character. Returns what is wrong, or ''.
 */
const HIGHLIGHT_CHARS = /^[\p{L}\p{N} .,;:'\-/+%?*]+$/u;
function highlightProblem(v) {
  const bad = [...new Set([...String(v)].filter((c) => !HIGHLIGHT_CHARS.test(c)))];
  if (bad.length) return `may use only letters, digits, spaces, . , ; : ' - / + % ? and **bold**; not ${bad.map((c) => (/[\p{Cc}\p{Cf}\p{Z}]/u.test(c) && c !== ' ' ? `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}` : JSON.stringify(c))).join(' ')}`;
  if (/:\/\//.test(v) || /\bwww\./i.test(v)) return 'may not hold a web address';
  if (/\bgh-\d/i.test(v) || /\b[0-9a-f]{7,40}\b/i.test(v)) return 'may not hold an issue or commit reference (GitHub links GH-1 and commit hashes)';
  if (/\*/.test(String(v).replace(/\*\*[^*]+\*\*/g, ''))) return 'may use * only as balanced **bold**';
  return '';
}

/* Parse one fragment's text: { bullets, fields: { highlight?, scene? }, errors }. Field lines are not part of any bullet. */
function parseFragment(text, { scenes = sceneIds() } = {}) {
  const errors = [];
  const lines = norm(text).split('\n');
  let inBullet = false;
  const bullets = [];
  const fields = {};
  let fieldAt = 0; // the line of the first field: after it only fields (or blank lines) may follow
  lines.forEach((l, i) => {
    const n = i + 1;
    if (!l.trim()) { return; }
    const f = inBullet ? FIELD_RE.exec(l) : null;
    if (f) {
      const name = f[1].toLowerCase();
      const value = f[2].trim();
      if (!fieldAt) fieldAt = n;
      if (Object.prototype.hasOwnProperty.call(fields, name)) errors.push(`line ${n}: a second "${f[1]}:" (one per fragment)`);
      else if (!value) errors.push(`line ${n}: "${f[1]}:" needs a value`);
      else if (name === 'highlight' && value.length > HIGHLIGHT_MAX) errors.push(`line ${n}: "Highlight:" is ${value.length} characters (at most ${HIGHLIGHT_MAX})`);
      else if (name === 'highlight' && highlightProblem(value)) errors.push(`line ${n}: "Highlight:" ${highlightProblem(value)}`);
      else if (name === 'security' && value !== 'yes') errors.push(`line ${n}: "Security:" takes the value "yes" (got "${value}")`);
      else if (name === 'scene' && !scenes.includes(value)) errors.push(`line ${n}: "Scene: ${value}" is not in the clip's scene catalogue (${scenes.join(', ') || 'none found'}; scripts/release-video.js)`);
      else fields[name] = name === 'security' ? true : value;
      return;
    }
    if (fieldAt) { errors.push(`line ${n}: "Highlight:" and "Scene:" go at the end of the fragment (line ${fieldAt} is one)`); return; }
    if (/^-[ \t]+\S/.test(l)) { bullets.push([l.replace(/\s+$/, '')]); inBullet = true; return; }
    if (/^\s+\S/.test(l) && inBullet) { bullets[bullets.length - 1].push(l.replace(/\s+$/, '')); return; }
    if (/^#/.test(l)) errors.push(`line ${n}: no headings in a fragment (the release adds them)`);
    else if (/^\s/.test(l)) errors.push(`line ${n}: an indented line must follow a "- " bullet`);
    else errors.push(`line ${n}: every entry starts with "- " (a Markdown bullet)`);
  });
  if (!bullets.length && !errors.length) errors.push('empty: write at least one "- " bullet');
  if (/<!--|--!?>/.test(text)) errors.push('no HTML comments in a fragment');
  return { bullets: bullets.map((b) => b.join('\n')), fields, errors };
}

/*
 * Spec 008 FR-173: the Highlights of the fragments (file-name order, those with a Scene first), at most five, or [] when none has a
 * `Highlight:`. Returns [{ file, text, scene }]. The scenes of the clip are the `scene`s of these, in this order.
 */
function highlights(frs) {
  const withH = frs.filter((f) => f.fields && f.fields.highlight);
  const ordered = [...withH.filter((f) => f.fields.scene), ...withH.filter((f) => !f.fields.scene)];
  return ordered.slice(0, HIGHLIGHTS_MAX).map((f) => ({ file: f.file, text: f.fields.highlight, scene: f.fields.scene || null }));
}
/* The Markdown block (empty when there is nothing to show). */
function highlightsBlock(list) {
  return list.length ? ['### Highlights', '', ...list.map((h) => `- ${h.text}`)].join('\n') : '';
}

/* Read changelog.d/: [{ file, bullets, errors }] sorted by file name (the order a release lists them). */
function readFragments(root = ROOT) {
  const dir = path.join(root, 'changelog.d');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => !NOT_FRAGMENTS.has(f))
    .sort()
    .map((f) => {
      const full = path.join(dir, f);
      if (!fs.statSync(full).isFile()) return { file: f, bullets: [], fields: {}, errors: ['not a file'] };
      if (!NAME_RE.test(f)) return { file: f, bullets: [], fields: {}, errors: ['name must be lower case letters, digits, ".", "_" or "-", ending in .md'] };
      return { file: f, ...parseFragment(fs.readFileSync(full, 'utf8')) };
    });
}

const key = (b) => b.replace(/\s+/g, ' ').trim();

/*
 * check: { errors, warnings }. `strict` treats Unreleased bullets as errors even before the cut-over marker. `siteRules: false`
 * (spec 008 FR-272, delta 2026-11-18, issue #1864) skips the site's rules and never loads build-site.js (which needs `marked`): only
 * for release.yml's verify job, which runs with no dependency installed; the rules already ran in each fragment's own PR.
 */
function check(root = ROOT, { strict = false, siteRules = true } = {}) {
  const errors = [];
  const warnings = [];
  const file = path.join(root, 'CHANGELOG.md');
  const parts = splitChangelog(fs.readFileSync(file, 'utf8'));
  if (!parts) return { errors: ['CHANGELOG.md has no "## Unreleased" heading'], warnings };
  const seen = new Map();
  // every bullet already released (or under Unreleased) counts for the duplicate check
  for (const b of bulletBlocks([...parts.body, ...parts.rest]).bullets) seen.set(key(b), 'CHANGELOG.md');
  // spec 008 FR-272 (#1834): the site's own rules (build-site.js), so a fragment fails in its own PR, not at the fold. A root without
  // docs/site/unreleased.json (a throwaway test folder) has no list to check against.
  const unreleasedFile = path.join(root, 'docs', 'site', 'unreleased.json');
  const site = siteRules && fs.existsSync(unreleasedFile) ? require('./build-site.js') : null;
  const phrases = site ? site.loadUnreleased(unreleasedFile) : [];
  for (const fr of readFragments(root)) {
    for (const e of fr.errors) errors.push(`changelog.d/${fr.file}: ${e}`);
    for (const b of fr.bullets) {
      const k = key(b);
      if (site) for (const e of site.bulletSiteProblems(b, phrases)) errors.push(`changelog.d/${fr.file}: the entry "${k.slice(0, 50)}…" ${e}`);
      if (seen.has(k)) errors.push(`changelog.d/${fr.file}: the entry "${k.slice(0, 70)}…" is already in ${seen.get(k)}`);
      else seen.set(k, `changelog.d/${fr.file}`);
    }
  }
  const hand = bulletBlocks(parts.body).bullets;
  if (hand.length) {
    const cutOver = parts.body.some((l) => MARKER_RE.test(l));
    const msg = `CHANGELOG.md has ${hand.length} bullet(s) under "Unreleased": put a change in its own changelog.d/<branch>.md instead (the same line, moved)`;
    if (cutOver || strict) errors.push(msg);
    else warnings.push(`${msg}; allowed until the first changelog:build release (transition)`);
  }
  return { errors, warnings };
}

/*
 * Spec 008 FR-486 (issue #2127): the order a release lists its fragments, shared by `build` (the CHANGELOG section) and `notes` (the
 * release notes) through pending(): fragments marked `Security: yes` first, then the rest, each group in the order given (file name).
 * A fragment without the marker keeps its place relative to the other unmarked ones, so an old fragment folds as before.
 */
function securityFirst(frs) {
  const security = frs.filter((f) => f.fields && f.fields.security);
  return [...security, ...frs.filter((f) => !(f.fields && f.fields.security))];
}

/* The bullets the next release gets: fragments first (newer), then the transition bullets still under Unreleased. */
function pending(root = ROOT) {
  const parts = splitChangelog(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'));
  const frs = securityFirst(readFragments(root));
  return { parts, frs, bullets: [...frs.flatMap((f) => f.bullets), ...(parts ? bulletBlocks(parts.body).bullets : [])] };
}

const squeeze = (lines) => {
  const out = [];
  for (const l of lines) if (l.trim() || (out.length && out[out.length - 1].trim())) out.push(l);
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out;
};

/* The edited head (blank runs squeezed, one blank line before the next section) and the untouched rest of the file. */
const joinParts = (head, rest) => `${head.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '')}\n\n${rest.join('\n')}`;

// the version token of a "## v..." heading, not the whole heading: a different date or link must not make a second section
const ver = (h) => (/^##\s+(v\S+)/.exec(h) || [])[1];

/* Spec 008 FR-118: the previous release must already be folded, or the next release's notes would list its fragments again. */
function requirePrevious(parts, previous) {
  if (!previous) return;
  if (!parts.rest.some((l) => ver(l) === previous)) {
    throw new Error(`CHANGELOG.md has no section for the previous release ${previous}: merge its fold PR (changelog.d/README.md) before tagging the next release; if it was tagged but never released, add a "## ${previous} (not released, YYYY-MM-DD)" section instead (spec 008 FR-271)`);
  }
}

/* build: returns { changed, text, removed, section } and, unless dryRun, writes CHANGELOG.md and deletes the folded fragments. */
function build(root = ROOT, { release, dryRun = false, previous, siteRules = true } = {}) {
  const { errors } = check(root, { siteRules });
  if (errors.length) throw new Error(`fix these first:\n  ${errors.join('\n  ')}`);
  const { parts, frs, bullets } = pending(root);
  requirePrevious(parts, previous);
  if (!bullets.length) return { changed: false, removed: [] };
  if (!release || !release.trim() || /\n/.test(release)) throw new Error('give the release heading: --release "v0.1.0-alpha.N ([pre-release](<url>), YYYY-MM-DD)" or, for a stable tag, "v0.1.0 ([release](<url>), YYYY-MM-DD)"');
  const heading = `## ${release.trim().replace(/^##\s*/, '')}`;
  const v = ver(heading);
  if (!v) throw new Error(`the release heading must start with the version, like "v0.1.0-alpha.12 (...)" or "v0.1.0 (...)": got "${release}"`);
  const clash = parts.rest.find((l) => ver(l) === v);
  if (clash) throw new Error(`CHANGELOG.md already has a section for ${v}: "${clash}"`);
  const keep = squeeze(bulletBlocks(parts.body).other);
  if (!keep.some((l) => l.includes('](changelog.d/)'))) keep.unshift(INTRO, '');
  if (!keep.some((l) => MARKER_RE.test(l))) keep.push(MARKER);
  // "after the alpha.N tag" for a pre-release; a stable tag (v0.1.0, no "-") is named whole
  const tagName = /^v\d+\.\d+\.\d+-((?:alpha|beta|rc)\.\d+)$/.exec(v);
  const tag = tagName ? tagName[1] : /^v\d+\.\d+\.\d+$/.test(v) ? v : '';
  const unreleased = tag ? parts.heading.replace(/\bafter the \S+ tag\b/, `after the ${tag} tag`) : parts.heading;
  const text = joinParts([...parts.before, unreleased, '', ...keep, '', heading, '', ...bullets.join('\n').split('\n')], parts.rest);
  const removed = frs.map((f) => path.join('changelog.d', f.file));
  if (!dryRun) {
    fs.writeFileSync(path.join(root, 'CHANGELOG.md'), text);
    for (const f of removed) fs.unlinkSync(path.join(root, f));
  }
  return { changed: true, text, removed, section: [heading, '', ...bullets.join('\n').split('\n')].join('\n') };
}

/*
 * Spec 008 FR-117: the release notes of a tag, from the tagged commit's own files; writes nothing. Returns { section, source }:
 * source 'fragments' (the new flow: what `build` would fold) or 'changelog' (the version is already in CHANGELOG.md, folded the
 * old way by a release PR; its section is used as it is). Refuses invalid fragments, a heading without a version, a previous
 * release that is not folded yet, and a release with nothing in it.
 */
function notes(root = ROOT, { release, previous, siteRules = true } = {}) {
  const { errors } = check(root, { siteRules });
  if (errors.length) throw new Error(`fix these first:\n  ${errors.join('\n  ')}`);
  if (!release || !release.trim() || /\n/.test(release)) throw new Error('give the release heading: --release "v0.1.0-alpha.N ([pre-release](<url>), YYYY-MM-DD)" or, for a stable tag, "v0.1.0 ([release](<url>), YYYY-MM-DD)"');
  const v = ver(`## ${release.trim().replace(/^##\s*/, '')}`);
  if (!v) throw new Error(`the release heading must start with the version, like "v0.1.0-alpha.12 (...)" or "v0.1.0 (...)": got "${release}"`);
  const { parts } = pending(root);
  requirePrevious(parts, previous);
  const at = parts.rest.findIndex((l) => ver(l) === v);
  if (at >= 0) {
    let end = parts.rest.findIndex((l, i) => i > at && /^## /.test(l));
    if (end < 0) end = parts.rest.length;
    return { section: squeeze(parts.rest.slice(at, end)).join('\n'), source: 'changelog' };
  }
  const r = build(root, { release, dryRun: true, siteRules });
  if (!r.changed) throw new Error(`nothing to release for ${v}: no changelog.d/ fragments and no ${v} section in CHANGELOG.md`);
  return { section: r.section, source: 'fragments' };
}

module.exports = { requirePrevious, highlightProblem, MARKER, INTRO, splitChangelog, bulletBlocks, parseFragment, readFragments, check, pending, build, notes, securityFirst, highlights, highlightsBlock, sceneIds, HIGHLIGHT_MAX };

if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const root = opt('--root') ? path.resolve(opt('--root')) : ROOT;
  try {
    if (cmd === 'check') {
      const { errors, warnings } = check(root, { strict: args.includes('--strict') });
      for (const w of warnings) console.log(`warning: ${w}`);
      for (const e of errors) console.error(`error: ${e}`);
      const n = readFragments(root).length;
      console.log(errors.length ? `changelog:check failed (${errors.length} error(s))` : `changelog:check ok (${n} fragment(s))`);
      process.exit(errors.length ? 1 : 0);
    } else if (cmd === 'preview') {
      const { bullets, frs } = pending(root);
      const block = highlightsBlock(highlights(frs)); // spec 008 FR-173: what the Highlights will be (scripts/release-notes.js puts the same block in the notes)
      console.log(`${block ? `${block}\n\n` : ''}${bullets.length ? bullets.join('\n') : '(nothing pending)'}`);
    } else if (cmd === 'build' && args.includes('--stdout')) {
      process.stdout.write(`${notes(root, { release: opt('--release'), previous: opt('--previous') }).section}\n`);
    } else if (cmd === 'build') {
      const r = build(root, { release: opt('--release'), dryRun: args.includes('--dry-run'), previous: opt('--previous') });
      if (!r.changed) console.log('nothing to fold: no fragments and no bullets under Unreleased');
      else if (args.includes('--dry-run')) process.stdout.write(r.text);
      else console.log(`folded into CHANGELOG.md; removed ${r.removed.length} fragment(s)${r.removed.length ? `: ${r.removed.join(', ')}` : ''}`);
    } else {
      console.error('usage: node scripts/changelog.js check [--strict] | preview | build --release "<heading>" [--dry-run | --stdout] [--previous <tag>]');
      process.exit(2);
    }
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}
