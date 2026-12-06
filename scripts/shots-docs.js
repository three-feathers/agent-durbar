/*
 * Every screenshot the README and the website link, retaken in one command (spec 001 FR-082/FR-083, owner 2026-10-23).
 * Simulator only: no real agent session, no account, no AI credits (constitution IV).
 *
 *   npm run shots:docs                       builds, then retakes every linked picture into docs/screenshots/
 *   node scripts/shots-docs.js --out <dir>   write somewhere else (CI: a folder to compare or upload)
 *   node scripts/shots-docs.js --only shots-hero,shots-001-lobby
 *   node scripts/shots-docs.js --list        which driver makes which linked file
 *   node scripts/shots-docs.js --check       no Electron: every linked image has a driver or a reason (also in test:uisuite)
 *   node scripts/shots-docs.js --linked-only copy only the linked files (default: also the other pictures of the same drivers
 *                                            that are already in docs/screenshots, e.g. the 1280x800 twin of a linked 1440x900)
 *   SHOTS_DOCS_JOBS=<n>                      drivers at once (default 1: one Electron at a time)
 *   SHOTS_DOCS_CLOCK=<UTC ISO time>          the pinned page clock (default below; spec 001 FR-084), time zone UTC, locale en-US
 *
 * It adds no driver of its own: the pictures come from the drivers that already take them, started by spec 008's runner
 * (ui-suite.js runOne: a fresh profile each, no shell, xvfb-run on Linux without a display or with UI_SUITE_XVFB=1). Every driver
 * writes into a new temporary folder; only then are the files copied, so a failed run leaves the old pictures in place.
 * Every written picture is then palette-compressed in place (scripts/compress-shots.js, spec 050 FR-012; DURBAR_SHOTS_COMPRESS=off skips it).
 * Linked = `docs/screenshots/*.png` (or `screenshots/*.png` in a docs page) in README.md and the docs pages of docs/site/pages.json, `file` in docs/site/gallery.json, any `*.png` in docs/site/landing.json.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const CLOCK = '2026-10-20T09:30:00Z';

/** `f`: a file the driver writes under the same name; `{ to, from }`: the linked name and the name the driver writes. */
const THEMES = [['clean-office', 'clean'], ['retro']];
/** `ship: '<folder>'`: the files are shipped with the app, not linked from the docs, so they are written into that folder of the repository (or into `--out`) and are exempt from the linked-picture check (spec 102 FR-302: the world previews). */
const DOC_SHOTS = [
  { name: 'shots-102-previews', ship: 'src/renderer/realoffice/previews', files: ['plain.webp', 'photo.webp', 'cave.webp', 'retro.webp', 'previews.json'] }, // spec 102 T265a: one 640 px preview per built-in world, each under 48 KB, with its zoom origin
  { name: 'shots-hero', files: ['m6-fullchat-sim15-1280x800.png'] },
  { name: 'shots-003-011', files: ['m6-fullchat-sim15-1440x900.png', '003-allow-all-menu-1440x900.png'] },
  { name: 'check-office-fill', files: ['001-helpers-2-1440x900.png', '001-helpers-2-1280x800.png', '001-helpers-3-1440x900.png', '001-helpers-3-1280x800.png', '001-fill-1-1440x900.png', '001-fill-1-1920x1080.png', '001-fill-4-1440x900.png', '001-fill-6-1440x900.png', '001-shutters-1440x900.png'] },
  { name: 'shots-001-live-activity', freeze: false, files: ['001-live-activity-dense-1440x900.png', '001-live-activity-side-1440x900.png'] },
  { name: 'shots-001-lobby', files: ['001-lobby-15-1280x800.png', '001-lobby-15-1440x900.png', '001-lobby-15-1440x900-retro.png', '001-lobby-3-1440x900.png'] },
  { name: 'check-unread', files: ['001-unread-1440x900.png'] }, // spec 001 FR-172 (issue #691): two unread replies on their desks
  { name: 'check-rail', files: ['005-rail-collapsed-1440x900.png'] }, // spec 005 FR-216: the agent rail with a collapsed folder (count and needs-you mark)
  { name: 'check-005-rail-fav', files: ['005-rail-favourites-1440x900.jpg', '005-rail-favourites-1280x800.jpg'] }, // spec 005 FR-180, FR-505 (issue #880): the rail's Favourites group on top, a star on every row, 4 of 15 starred
  { name: 'check-status-tooltip', files: ['001-status-tooltip-1440x900.png'] }, // spec 001 FR-187 (issue #875): the tooltip on the Idle count (hover)
  { name: 'shots-005-cardmenu', files: ['005-card-menu-stop-end-1440x900.png'] },
  { name: 'check-ro-ask', files: ['003-ro-ask-menu-1440x900.png'] },
  { name: 'check-why-allowed', files: ['003-why-allowed-1440x900.png'] },
  { name: 'check-003-assisted', files: ['003-assisted-menu-1440x900.png'] }, // spec 003 T054: Copilot's reviewer switch in Ask first's mode menu; its 1280x800 twin and the chip pictures are linked from the spec and retaken with it (as FR-118's)
  { name: 'check-sandbox-floor', files: ['087-sandbox-note-1440x900.png'] }, // spec 087: the OS sandbox note and the chip
  { name: 'check-composer-toolbar', files: ['005-composer-expert-light-1440x900.png', '005-composer-ctxsummary-1440x900.png', '005-composer-ctxsummary-1280x800.png'] },
  { name: 'check-edits', files: ['005-edit-expert-1440x900.png'] },
  { name: 'shots-006-crash', files: ['006-crash-card-1440x900.png'] },
  { name: 'shots-006-home', files: ['006-home-warning-1440x900.png'] },
  { name: 'shots-006-prevmarks', files: ['006-prev-menu-1440x900.png', '006-sessions-expanded-1440x900.png'] },
  { name: 'shots-009-vschat', files: ['009-vschat-latest-1440x900.png'] },
  { name: 'shots-012-cost-cap', freeze: false, files: ['cost-cap-1440x900.png'] },
  { name: 'shots-015-compact', files: ['015-compacting-office-1440x900.png', '015-compacting-office-1280x800.png', '015-compacting-chat-1440x900.png', '015-compacting-chat-1280x800.png'] },
  { name: 'shots-017', files: [{ to: '012-harness-picker-1440x900.png', from: '012-picker-1440x900.png' }] },
  { name: 'shots-024', files: ['024-lobby-1440x900.png'] },
  { name: 'shots-097-realoffice', files: ['097-office-layout-1440x900.png'] }, // spec 097 P1: Real office mode (its photo-heavy 15-agent pictures stay out of the site budget: linked from the spec only, retaken with SHOTS_OUT=docs/screenshots)
  { name: 'shots-readme-real', files: ['readme-real-office-1440x900.jpg', 'readme-real-inbox-1440x900.jpg'] }, // spec 008 delta 2026-11-08 (issue #1256): the README's lead pictures (Real office, simulated data)
  { name: 'shots-030-handoff', files: ['handoff-review-1440x900.png'] },
  { name: 'shots-033', files: ['033-floors-on-1440x900.png'] },
  { name: 'shots-040-picker', files: ['040-theme-picker-1440x900.png'] }, // spec 040 FR-032: the theme picker, Export and Remove
  { name: 'shots-043-ai', files: ['043-ai-questionnaire-1440x900.png'] },
  { name: 'shots-043-manage', files: ['043-profile-delete-confirm-1440x900.png'] },
  { name: 'shots-043-editor', files: ['043-editor-new-asp-split-1440x900.png', '043-editor-split-clean-1440x900.png'] },
  { name: 'shots-044-templates', files: ['044-templates-1440x900.png'] },
  { name: 'shots-051-setup', files: ['051-harnesses-1440x900.png'] },
  { label: 'shots-051-setup win32', name: 'shots-051-setup', files: ['051-install-manual-win32-1440x900.png'] },
  { name: 'shots-081-updates', files: ['081-updates-avail-1440x900.png'] },
  { name: 'check-selfupdate-dialog', files: ['118-update-toast-1440x900.png', '118-update-breaking-1440x900.png', '118-update-dialog-1280x800.png', '118-update-about-1280x800.png'] }, // spec 118 T015: Durbar's own update toast, menu line, dialogs and About block
  { name: 'shots-052-ux', files: ['052-office-1440x900.png'] },
  { name: 'check-settings-nav', files: ['052-settings-nav-1440x900.png'] }, // spec 052 FR-226: the Settings section list (the 1280x800 twin is not linked: the site's 8 MB budget)
  { name: 'check-auto-follow', files: ['052-auto-follow-queue-1440x900.png', '052-auto-follow-queue-1280x800.png'] },
  { name: 'shots-063-folder-status', files: ['063-folder-changes-1440x900.png'] },
  { name: 'shots-009-openwith', files: ['009-openwith-1440x900.png', '009-openwith-1280x800.png'] }, // spec 009 FR-019: the chat header's Open with menu
  { name: 'shots-093', files: ['093-choice-1440x900.png', '093-name-refused-1440x900.png', '093-clone-url-refused-1440x900.png', '093-clone-progress-1440x900.png', '093-clone-allow-1440x900.png'] }, // spec 093: + Folder's choice, a refused name; phase 2: a refused clone URL, the clone's progress, the Allow all host sentence
  { name: 'shots-064-send-several', files: ['064-send-several-1440x900.png'] },
  { name: 'shots-068-coffee', files: ['068-coffee-office-15-1440x900.png', '068-coffee-bar-1440x900.png'] },
  { name: 'check-slash-suggest', files: ['073-slash-1440x900.png'] },
  { name: 'shots-095', files: ['095-search-results-1440x900.png', '095-search-results-1280x800.png'] }, // spec 095: the conversation search's results (the jump picture stays out: the 8 MB site budget, issue 1169)
  { name: 'check-notes', files: ['083-notes-drawer-1440x900.png', '083-notes-drawer-1280x800.png', '083-notes-slash-1440x900.png', '083-notes-slash-1280x800.png', '083-notes-selection-1440x900.png', '083-notes-selection-1280x800.png'] }, // spec 083: the Notes drawer and the notes in the "/" list
  { name: 'check-notes-count', files: ['083-notes-count-1440x900.png', '083-notes-count-1280x800.png', '083-notes-marker-1440x900.png', '083-notes-marker-1280x800.png'] }, // spec 083 T030, T031: the header count and the marker
  { name: 'check-notes-screen', files: ['083-notes-screen-1440x900.png', '083-notes-screen-1280x800.png'] }, // spec 083 T034a: the per-folder Notes screen
  { name: 'check-notes-switch', files: ['083-notes-switch-1440x900.png', '083-notes-switch-1280x800.png'] }, // spec 083 T042: the project-file switch's warning
  { name: 'check-notes-export', files: ['083-notes-export-1440x900.png', '083-notes-export-1280x800.png', '083-notes-remove-1440x900.png', '083-notes-remove-1280x800.png'] }, // spec 083 T034b: Delete all… and Remove folder's Also delete its notes
  { name: 'shots-074-navigator', files: ['074-navigator-start-1440x900.png'] },
  { name: 'check-browser-tabs', files: ['080-browser-tabs-1440x900.png'] }, // spec 080 FR-122 (US6): the page tab strip with 10 tabs
  { label: 'check-browser-tabs 1280', name: 'check-browser-tabs', env: { BROWSER_TABS_SIZE: '1280x800' }, files: ['080-browser-tabs-1280x800.png'] },
  { name: 'check-080-browser-expand', files: ['080-browser-expand-small-flat-1440x900.png', '080-browser-expand-big-flat-1440x900.png', '080-browser-expand-small-flat-1280x800.png', '080-browser-expand-big-flat-1280x800.png'] }, // spec 080 FR-134, FR-135 (issue #1691): the browser small and expanded
  { name: 'shots-058-mcp-settings', files: ['058-mcp-settings-1440x900.png'] },
  { name: 'shots-076-orgpolicy', files: ['076-orgpolicy-mode-1440x900.png', '076-orgpolicy-server-1440x900.png', '076-orgpolicy-organization-1440x900.png'] },
  { name: 'shots-058-mcp-health', files: ['058-mcp-health-1440x900.png'] },
  { name: 'shots-058-mcp-launch', files: ['058-mcp-launch-closed-1440x900.png', '058-mcp-launch-closed-1280x800.png', '058-mcp-launch-settings-1440x900.png', '058-mcp-launch-settings-1280x800.png'] }, // spec 058 FR-195..FR-203
  { name: 'shots-058-mcp-signin-refresh', files: ['058-mcp-refresh-waiting-1440x900.png', '058-mcp-refresh-waiting-1280x800.png', '058-mcp-refresh-signin-1440x900.png', '058-mcp-refresh-signin-1280x800.png', '058-mcp-refresh-settings-1440x900.png', '058-mcp-refresh-settings-1280x800.png'] }, // spec 058 FR-208..FR-216
  // one office per theme (shots-themes.js, the Settings path); the README and the landing page show the same Retro picture (035-retro); the other themes' landing pictures are site-theme-*
  ...THEMES.map(([id, short]) => ({
    label: `shots-themes ${id}`, name: 'shots-themes', env: { DURBAR_THEME: id, SHOTS_SIZE: '1440x900', SHOTS_PREFIX: '' },
    files: [{ to: id === 'retro' ? `035-${id}-1440x900.png` : `site-theme-${short || id}-1440x900.png`, from: `${id}-1440x900.png` }],
  })),
];

/** Linked pictures that no driver retakes, with the reason (FR-083). Empty: every linked picture is retaken; a new entry needs a reason a reviewer accepts. */
const NO_DRIVER = {};

/** main's own validator (src/main/simclock.ts, built by `npm run build`), so the script and the app accept exactly the same values. */
function builtClockQuery() {
  for (const f of [path.join(ROOT, 'dist', 'main', 'simclock.js'), path.join(ROOT, 'dist-scripts', 'src', 'main', 'simclock.js')]) {
    if (fs.existsSync(f)) return require(f).simClockQuery;
  }
  throw new Error('dist/main/simclock.js is missing: run `npm run build` first (npm run shots:docs does)');
}

/** Review on #574: the clock to pin, checked like main checks it. A value main would ignore fails here, before any driver starts. */
function pinnedClock(value, query = builtClockQuery()) {
  const v = value === undefined || value === '' ? CLOCK : String(value);
  if (!query(v)) throw new Error(`SHOTS_DOCS_CLOCK=${JSON.stringify(v)} is not a UTC time main accepts (YYYY-MM-DDTHH:MM[:SS]Z, for example ${CLOCK}); nothing was retaken`);
  return v;
}

const target = (f) => (typeof f === 'string' ? f : f.to);
const source = (f) => (typeof f === 'string' ? f : f.from);

/** The docs/screenshots files the README, the website gallery and the landing page link (sorted, unique). */
function linkedImages(root = ROOT) {
  const out = new Set();
  // the README and the docs pages it moved its detail to (docs/site/pages.json, spec 021 FR-065)
  const pages = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'site', 'pages.json'), 'utf8'));
  const readme = ['README.md', ...pages.map((f) => 'docs/' + f)].map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
  for (const m of readme.matchAll(/(?:docs\/)?screenshots\/([A-Za-z0-9._-]+\.(?:png|jpg))/g)) out.add(m[1]);
  const gallery = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'site', 'gallery.json'), 'utf8'));
  for (const g of gallery) if (g && typeof g.file === 'string') out.add(g.file);
  const landing = fs.readFileSync(path.join(root, 'docs', 'site', 'landing.json'), 'utf8');
  for (const m of landing.matchAll(/([A-Za-z0-9._-]+\.png)/g)) out.add(m[1]);
  return [...out].sort();
}

/** FR-083: `uncovered` = linked but neither retaken nor explained; `unlinked` = retaken but linked nowhere; `missingDrivers`. */
function coverage(root = ROOT) {
  const linked = linkedImages(root);
  const made = new Set(DOC_SHOTS.filter((d) => !d.ship).flatMap((d) => d.files.map(target)));
  return {
    linked,
    uncovered: linked.filter((f) => !made.has(f) && !NO_DRIVER[f]),
    unlinked: [...made].filter((f) => !linked.includes(f)).sort(),
    explainedButMade: Object.keys(NO_DRIVER).filter((f) => made.has(f)),
    missingDrivers: [...new Set(DOC_SHOTS.map((d) => d.name))].filter((n) => !fs.existsSync(path.join(root, 'scripts', n + '.js'))),
  };
}

function args(a) {
  const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  return {
    list: a.includes('--list'), check: a.includes('--check'), linkedOnly: a.includes('--linked-only'),
    out: val('--out'), only: val('--only') ? new Set(String(val('--only')).split(',').filter(Boolean)) : undefined,
  };
}

/** The ui-suite settings for a driver (sim kinds, floors, managers ...), so both runners start it the same way. */
function suiteEnv(d, suite) {
  const s = suite.find((x) => (x.label || x.name) === (d.label || d.name)) || suite.find((x) => x.name === d.name && !x.label);
  return { ...((s && s.env) || {}), ...(d.env || {}) };
}

/**
 * Spec 050 FR-012 (issue #759): compress one written picture in place (scripts/compress-shots.js: a 256-colour palette, about 60%
 * smaller, with a quality guard that keeps the original when the picture would look worse). Never fails the run: a refusal or an
 * error prints one line and leaves the picture as the driver wrote it. DURBAR_SHOTS_COMPRESS=off skips it. Returns the bytes saved.
 */
function squeeze(file, env = process.env, root = path.dirname(file)) {
  if (/^(off|0|false)$/i.test(String(env.DURBAR_SHOTS_COMPRESS || '')) || /\.jpe?g$/i.test(file)) return 0; // a JPEG is written at its quality by the driver (driver-helpers shot): nothing to palette-compress
  try {
    const r = require('./compress-shots.js').compressFile(file, { root });
    if (r.status === 'compressed') return r.before - r.after;
    console.log(`       kept ${path.basename(file)} as written: ${r.reason}`);
  } catch (e) { console.log(`       not compressed ${path.basename(file)}: ${e.message}`); }
  return 0;
}

/** `run` and `ensure` are for tests; by default the real ui-suite runner and Electron install. */
async function main({ argv = process.argv.slice(2), run, ensure, clockQuery } = {}) {
  const a = args(argv);
  if (a.list) { for (const d of DOC_SHOTS) console.log(`${(d.label || d.name).padEnd(30)} ${d.files.map(target).join(' ')}`); return; }
  const c = coverage();
  const problems = [
    ...c.uncovered.map((f) => `linked but no driver retakes it (add it to DOC_SHOTS, or to NO_DRIVER with a reason): ${f}`),
    ...c.unlinked.map((f) => `retaken but linked nowhere (drop it from DOC_SHOTS): ${f}`),
    ...c.explainedButMade.map((f) => `both retaken and in NO_DRIVER: ${f}`),
    ...c.missingDrivers.map((n) => `no such driver: scripts/${n}.js`),
  ];
  if (problems.length) { for (const p of problems) console.error('shots-docs: ' + p); throw new Error(`${problems.length} problem(s) in the linked-screenshot list`); }
  if (a.check) { console.log(`shots-docs: ${c.linked.length} linked screenshots, each with a driver or a reason`); return; }

  const clock = pinnedClock(process.env.SHOTS_DOCS_CLOCK, clockQuery || builtClockQuery()); // before any Electron starts
  const suite = require('./ui-suite');
  const runOne = run || suite.runOne;
  const todo = DOC_SHOTS.filter((d) => !a.only || a.only.has(d.name) || a.only.has(d.label || ''));
  if (!todo.length) throw new Error('no driver selected');
  if (!(ensure || require('./ensure-electron').ensureElectron)()) throw new Error('the Electron binary is not installed and could not be fetched');
  const out = path.resolve(a.out || SHOTS);
  fs.mkdirSync(out, { recursive: true });
  const jobs = Math.max(1, Math.min(4, Number(process.env.SHOTS_DOCS_JOBS || 1) || 1));
  console.log(`shots-docs: ${todo.length} driver runs on ${process.platform}, ${jobs} at a time, clock ${clock} UTC, into ${out}`);
  const failed = [];
  const copied = [];
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const d = todo[next++];
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-docs-shots-'));
      const r = await runOne({ name: d.name, sim: d.sim, freeze: d.freeze, env: { ...suiteEnv(d, suite.DRIVERS), DURBAR_SIM_CLOCK: clock, DURBAR_DOC_SHOTS: '1' } }, tmp);
      const missing = d.files.filter((f) => !fs.existsSync(path.join(tmp, source(f))));
      const label = d.label || d.name;
      if (!r.ok || missing.length) {
        failed.push(label);
        console.log(`  FAIL ${label.padEnd(30)} ${String(r.secs).padStart(4)} s  ${r.ok ? 'not written: ' + missing.map(source).join(', ') : r.why.trim().slice(0, 300)}`);
        if (!r.ok) console.log(r.log.split(/\r?\n/).filter((l) => l.trim()).slice(-20).map((l) => '      | ' + l.slice(0, 240)).join('\n'));
      } else {
        const names = d.files.map((f) => [source(f), target(f)]);
        if (d.ship) { // shipped files: into their folder (or --out), as written (a WebP is not palette-compressed, and the driver keeps it under its cap)
          const dest = a.out ? out : path.join(ROOT, d.ship);
          fs.mkdirSync(dest, { recursive: true });
          for (const [sf, t] of names) { fs.copyFileSync(path.join(tmp, sf), path.join(dest, t)); copied.push(t); }
          console.log(`  ok   ${label.padEnd(30)} ${String(r.secs).padStart(4)} s  ${names.length} file(s) into ${path.relative(ROOT, dest) || '.'}`);
          fs.rmSync(tmp, { recursive: true, force: true });
          continue;
        }
        if (!a.linkedOnly) {
          // the same driver's other pictures that docs/screenshots already has (a linked 1440x900's 1280x800 twin, other spec views)
          const mapped = new Set(names.map(([s]) => s));
          for (const f of fs.readdirSync(tmp)) if (f.endsWith('.png') && !mapped.has(f) && fs.existsSync(path.join(SHOTS, f))) names.push([f, f]);
        }
        let saved = 0;
        for (const [s, t] of names) {
          fs.copyFileSync(path.join(tmp, s), path.join(out, t)); copied.push(t);
          saved += squeeze(path.join(out, t), process.env, out); // spec 050 FR-012: palette-compress the written picture, fail-soft
        }
        console.log(`  ok   ${label.padEnd(30)} ${String(r.secs).padStart(4)} s  ${names.length} file(s)${saved ? `, ${Math.round(saved / 1024)} KB smaller` : ''}`);
      }
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  console.log(`\nshots-docs: ${copied.length} file(s) written${failed.length ? '; failed: ' + failed.join(', ') : ''}`);
  if (failed.length) process.exitCode = 1;
  return { copied, failed };
}

module.exports = { DOC_SHOTS, NO_DRIVER, CLOCK, linkedImages, coverage, pinnedClock, squeeze, main };
if (require.main === module) main().catch((e) => { console.error('shots-docs:', e.message); process.exitCode = 1; });
