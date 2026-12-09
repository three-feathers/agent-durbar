/**
 * Spec 095 T010, T014, T015, T017: the conversation search's scan over FAKE readers of the four kinds (open session, earlier Claude
 * Code, open Codex, VS Code chat), a fake clock and a fake yield: `npm run test:convsearch`. No credits, no network, no real store.
 */
import './safetext-shared'; // the compiled hidden-character module for safetext.js (spec 084 FR-033)
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import type { HistoryItem } from '../src/adapters/history';
import { ShownBudgetError, createShown, shownWork } from '../src/main/convshown';
import type { Shown, ShownLibs } from '../src/main/convshown';
import { SEARCH_HISTORY_LIMITS, SEARCH_MAX_TEXT_CHARS, cut as readerCut } from '../src/adapters/history';
import { BUDGET, createEarlyTitles, createReadGate, messageExcerpts, orderPlan, rendererScript, startScan } from '../src/main/convsearch';
import type { PlanSession, ReadOutcome, ScanBatch, ScanHit, ScanDeps, ScanEnd, SessionSearchApi } from '../src/main/convsearch';

process.exitCode = 1;
const ROOT = ((): string => {
  for (let d = __dirname; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'package.json')) && fs.existsSync(path.join(d, 'src', 'renderer'))) return d;
    if (path.dirname(d) === d) throw new Error('repo root not found');
  }
})();
const MAIN_DIR = path.join(ROOT, 'src', 'main');

// ---- T010: main loads the window's own file (one source of truth), by the dist layout: <dist>/main/.. + /renderer/<name>
const S = rendererScript<SessionSearchApi>('sessionsearch.js', MAIN_DIR);
assert.strictEqual(S, require(path.join(ROOT, 'src', 'renderer', 'sessionsearch.js')), 'the very module the window runs, not a copy');
assert.throws(() => rendererScript('app.js' as never, MAIN_DIR), /not a shared window script/);
{
  const copy = fs.readFileSync(path.join(ROOT, 'scripts', 'copy-assets.js'), 'utf8');
  for (const f of ['sessionsearch.js', 'safetext.js', 'cuttext.js']) assert.ok(copy.includes(`'${f}'`), `the build copies ${f} next to main`);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { build: { files: string[] } };
  assert.ok(pkg.build.files.includes('dist/**/*'), 'and the package ships dist/**');
  const built = path.join(ROOT, 'dist', 'renderer', 'sessionsearch.js');
  if (fs.existsSync(built)) assert.strictEqual(fs.readFileSync(built, 'utf8'), fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'sessionsearch.js'), 'utf8'), 'the built copy is the source');
  else console.log('convsearch: no dist build here, built-copy equality not checked');
}
const MD = rendererScript<ShownLibs>('mdplain.js', MAIN_DIR);
const SHOWN = createShown(MD);

// ---- fixtures
const GHP = 'gh' + 'p_' + 'Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2Ji1Hg0Fe9Dc8';
const MCPV = 'mcp-secret-VALUE-77fa';
const USER = 'alicewonder';
const SECRETS = [MCPV]; // spec 120 T560 slice 2: only a held value is hidden; a token or a name that is not held is shown as sent
const u = (text: string): HistoryItem => ({ type: 'user', text });
const a = (text: string): HistoryItem => ({ type: 'output', text });
const tool = (output: string): HistoryItem => ({ type: 'tool', callId: 'c' + output.length, tool: 'bash', label: output, output });
let sid = 0;
const sess = (o: Partial<PlanSession>): PlanSession => ({ adapter: 'claude', app: 'Claude Code', folderKey: '/home/' + USER + '/proj', folderName: 'proj', sessionId: `s${++sid}`, group: 'earlier', title: 'Untitled', time: 1000 - sid, content: 'read', ...o });

interface Harness { deps: ScanDeps; batches: ScanBatch[]; reads: string[]; slices: number[]; clock: { t: number }; work: { masks: number } }
function harness(items: Record<string, readonly HistoryItem[] | ReadOutcome>, o: { shown?: Shown; cost?: number; onYield?: () => void; values?: (s: PlanSession) => readonly string[] } = {}): Harness {
  const clock = { t: 0 };
  const batches: ScanBatch[] = [];
  const reads: string[] = [];
  const slices: number[] = [];
  const work = { masks: 0 };
  let last = 0;
  const cost = o.cost ?? 1;
  const base = o.shown ?? SHOWN;
  // the fake clock: showing a text costs `cost` ms per 1 000 characters, a message 0.2 ms
  const shown: Shown = {
    text: (raw, v, b, c, m) => { work.masks++; clock.t += (cost * raw.length) / 1000; return base.text(raw, v, b, c, m); },
    last: (t, v, then, cut) => base.last(t, v, then, cut),
    lastFor: (v, then, m) => base.lastFor(v, then, m),
  };
  const deps: ScanDeps = {
    now: () => (clock.t += 0.2),
    yieldNow: async () => { slices.push(clock.t - last); o.onYield?.(); await new Promise<void>((r) => setImmediate(r)); last = clock.t; },
    sleep: async (ms) => { clock.t += ms; last = clock.t; },
    read: async (s) => {
      reads.push(s.sessionId);
      await new Promise<void>((r) => setImmediate(r));
      last = clock.t;
      const x = items[s.sessionId];
      if (!x) return { ok: false, reason: 'missing' };
      return Array.isArray(x) ? { ok: true, items: x as HistoryItem[] } : (x as ReadOutcome);
    },
    values: o.values ?? (() => [MCPV]),
    shown,
    search: S,
    emit: (b) => batches.push(JSON.parse(JSON.stringify(b)) as ScanBatch),
  };
  return { deps, batches, reads, slices, clock, work };
}
const hitsOf = (h: Harness) => h.batches.flatMap((b) => b.hits);
/** SC-002 (spec 120 T560 slice 2): walk every string of every batch: no held value, no piece of one, no string over 180 characters. */
function walk(h: Harness, what: string): number {
  let n = 0;
  const visit = (v: unknown, at: string): void => {
    if (typeof v === 'string') {
      n++;
      for (const x of SECRETS) for (let i = 0; i + 8 <= x.length; i += 1) if (v.includes(x.slice(i, i + Math.min(8, x.length)))) assert.fail(`${what}: piece of a secret at ${at}: ${JSON.stringify(v)}`);
      assert.ok(v.length <= BUDGET.excerptChars, `${what}: a string over ${BUDGET.excerptChars} characters at ${at}`);
    } else if (Array.isArray(v)) v.forEach((x, i) => visit(x, `${at}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) visit(x, `${at}.${k}`);
  };
  visit(h.batches, 'batches');
  return n;
}
const run = async (h: Harness, sessions: PlanSession[], q: string, extra: { unavailable?: string[]; platform?: NodeJS.Platform } = {}): Promise<ScanEnd> => startScan({ sessions, ...extra }, q, h.deps).done;

async function main(): Promise<void> {
  // ---- issue 1904, FR-040: whole words first, in-word hits below and not hidden; the excerpt is the best place, not the first
  {
    const hs = (h: Harness) => hitsOf(h).map((x) => [x.sessionId, x.rank] as const);
    const t = (id: string, title: string, time: number): PlanSession => sess({ sessionId: id, title, time });
    // by title: the acronym, a word start and a word that only holds it
    const h1 = harness({});
    await run(h1, [t('in', 'He ha cambiado la vista', 3), t('start', 'Biarritz trip', 2), t('whole', 'BIA report', 1)], 'BIA');
    assert.deepStrictEqual(hs(h1).sort(), [['in', 2], ['start', 1], ['whole', 0]], 'rank by title: in a word 2, a word start 1, a whole word 0; all three are hits (nothing is hidden)');
    // by message: the best place in the whole session counts, and the excerpt shown is that one
    const filler = Array.from({ length: 6 }, (_, i) => u(`mensaje ${i}: se ha cambiado y había cambios`));
    const h2 = harness({ late: [...filler, a('See the BIA acronym here'), u('more cambiado'), a('and había again')], inword: [...filler] });
    await run(h2, [sess({ sessionId: 'late', title: 'one' }), sess({ sessionId: 'inword', title: 'two' })], 'bia');
    const late = hitsOf(h2).find((x) => x.sessionId === 'late')!;
    const inw = hitsOf(h2).find((x) => x.sessionId === 'inword')!;
    assert.deepStrictEqual([late.rank, inw.rank], [0, 2], 'rank by message: one whole word anywhere in the session makes it 0; only in-word hits make it 2');
    assert.ok(late.excerpts.some((x) => x.text.includes('BIA acronym')), 'excerpt: the whole-word message is shown even after six in-word messages, which would fill three lines');
    assert.ok(late.excerpts.length <= BUDGET.maxExcerpts, 'excerpt: still at most three');
    assert.strictEqual(late.more + late.excerpts.length, 9, 'excerpt: every message with a hit is counted (the "+N more" is unchanged)');
    // inside one message: the excerpt is built around the whole word, not the first in-word hit
    const msg = 'x '.repeat(200) + 'cambiado ' + 'y '.repeat(200) + 'and the BIA team ' + 'z '.repeat(100);
    const r = messageExcerpts(msg, 'bia', { n: 0, speaker: 'you', values: [], shown: SHOWN, search: S })!;
    assert.ok(r.excerpts.length === 1 && r.excerpts[0].text.includes('BIA team') && !r.excerpts[0].text.includes('cambiado'), 'excerpt: built around the whole word of the message, not the first occurrence');
    // two words: the hit is as good as its weakest word
    const h3 = harness({});
    await run(h3, [t('two', 'BIA cambiado', 1), t('both', 'BIA study', 2)], 'bia cambia');
    assert.deepStrictEqual(hs(h3), [['two', 1]], 'rank: a hit is as good as its weakest word ("cambia" starts "cambiado": 1)');
    // accents folded: an accented spelling of the word is still a whole word
    const h4 = harness({});
    await run(h4, [t('acc', 'La Bía del mar', 1)], 'bia');
    assert.deepStrictEqual(hs(h4), [['acc', 0]], 'rank: accents are folded before the rank is read');
  }

  // ---- issue 1904, part 2 (FR-022): a read that ran out of its own limit is skipped and counted; the scan goes on with the next session
  {
    const h = harness({ slow1: { ok: false, reason: 'timeout' }, fine: [u('the invoice export')], slow2: { ok: false, reason: 'timeout' } });
    const end = await run(h, [sess({ sessionId: 'slow1', title: 'a', time: 30 }), sess({ sessionId: 'fine', title: 'b', time: 20 }), sess({ sessionId: 'slow2', title: 'c', time: 10 })], 'invoice');
    assert.deepStrictEqual([end.notes.slow, end.notes.searched, end.notes.unreadable, end.notes.timedOut, end.failed], [2, 3, 0, false, false], 'slow: two reads that gave no answer in time are counted (not unreadable) and the scan is not failed');
    assert.deepStrictEqual(h.reads, ['slow1', 'fine', 'slow2'], 'slow: every session is tried, in order, after a slow one');
    assert.deepStrictEqual(hitsOf(h).map((x) => x.sessionId), ['fine'], 'slow: the session after a slow one is searched and found');
  }

  // ---- T014: the excerpt builder
  {
    const o = { n: 4, speaker: 'agent' as const, values: [MCPV], shown: SHOWN, search: S };
    const text = 'We looked at many things first. '.repeat(4) + 'Then the plan was to fix the invoice export to CSV when the totals were empty, ' + 'and the rest of the work waited. '.repeat(6);
    const r = messageExcerpts(text, 'invoice export', o)!;
    assert.strictEqual(r.excerpts.length, 1, 'both words in one excerpt');
    const e = r.excerpts[0];
    assert.ok(e.text.length <= BUDGET.excerptChars && e.text.length >= 100, `about 140 characters (${e.text.length})`);
    assert.ok(e.text.startsWith('…') && e.text.endsWith('…'), 'cut on both sides, marked');
    assert.deepStrictEqual(e.marks.map(([s, t]) => e.text.slice(s, t)), ['invoice', 'export'], 'every word marked');
    const body = e.text.slice(1, -1);
    assert.ok(text.includes(' ' + body + ' '), `cut at word boundaries on both sides: ${JSON.stringify(e.text)}`);
    assert.deepStrictEqual(e.anchor, { n: 4, head: S.anchorKey(text).slice(0, 60) }, 'the anchor: n and the head of the shown message');
    assert.deepStrictEqual([...r.confirmed].sort(), [0, 1]);
    // spec 120 T560 slice 2: the head is built from the text as shown: a token that is not held shows as sent, a held value at the start is hidden in the head too
    const r2 = messageExcerpts(`**${GHP}** then the invoice`, 'invoice', o)!;
    assert.ok(r2.excerpts[0].anchor.head.startsWith('gh' + 'pzx9y') && r2.excerpts[0].text.includes(GHP), `a token that is not held is shown as sent: ${r2.excerpts[0].anchor.head}`);
    const r2b = messageExcerpts(`**${MCPV}** then the invoice`, 'invoice', o)!;
    assert.ok(r2b.excerpts[0].anchor.head.startsWith('••••••') && !r2b.excerpts[0].anchor.head.includes('mcp-secret'), `a held value at the start is hidden in the head: ${r2b.excerpts[0].anchor.head}`);
    // issue 1234 (spec 095 T065): a 20,000-character message with one emoji ZWJ sequence or VS16 is searchable
    for (const emoji of ['\u{1F468}\u200d\u{1F4BB}', '\u2764\ufe0f\u{1F600}']) {
      const long = `Heads up ${emoji} ` + 'We looked at many things first. '.repeat(600) + 'then the invoice export was fixed. ' + 'more words here. '.repeat(10);
      assert.ok(long.length >= 19_000 && long.length <= SEARCH_MAX_TEXT_CHARS, `a long message (${long.length})`);
      const rl = messageExcerpts(long, 'invoice export', o);
      assert.ok(rl && rl.excerpts.length === 1, `a long message with ${JSON.stringify(emoji)} is searchable`);
    }
    // A2 (spec 120 T560 slice 2): the text that is searched is the text that is shown. A token or a home path that is not held is shown as sent and found; a held value is not
    assert.ok(messageExcerpts(`key ${GHP} here`, 'zx9yw8', o)!.excerpts[0].text.includes(GHP), 'a match inside a token that is not held is found and shown as sent');
    assert.ok(messageExcerpts(`see /home/${USER}/notes`, USER, o)!.excerpts[0].text.includes(`/home/${USER}/notes`), 'a user name in a home path is found and shown as sent');
    assert.deepStrictEqual(messageExcerpts(`the ${MCPV} value`, 'VALUE-77fa', o)!.excerpts, [], 'a match inside a held value is dropped (the shown text does not hold it)');
    assert.deepStrictEqual(messageExcerpts(`the ${MCPV} value`, 'mcp-secret', o)!.excerpts, [], 'and the start of it');
    assert.strictEqual(messageExcerpts('nothing here', 'invoice', o), undefined, 'no raw hit: nothing shown at all');
    // two words in far apart places: two excerpts, each marked
    const far = 'invoice ' + 'filler words go here and on '.repeat(40) + ' export';
    const r3 = messageExcerpts(far, 'invoice export', o)!;
    assert.strictEqual(r3.excerpts.length, 2);
    // a long match: still at most 180 characters, cut on a code point boundary
    // review of PR 1098 (the isLow survivor): a match over 178 characters whose cut falls between the two halves of a surrogate pair
    const longWord = 'x' + '\u{1F600}'.repeat(150);
    const r4 = messageExcerpts(`ab ${longWord} y`, longWord, o)!;
    assert.strictEqual(r4.excerpts.length, 1, 'a long match gives an excerpt');
    const t4 = r4.excerpts[0].text;
    assert.ok(t4.length <= BUDGET.excerptChars && t4.endsWith('…') && !/[\uD800-\uDBFF]…$/.test(t4), `cut on a code point: ${JSON.stringify(t4.slice(-4))}`);
    assert.deepStrictEqual(r4.excerpts[0].marks, [[1, t4.length - 1]], 'the visible part of the match is marked');
    assert.ok(r4.excerpts.every((x) => x.text.length <= BUDGET.excerptChars && !/[\uD800-\uDBFF]$/.test(x.text.replace(/…$/, ''))), 'a long match is cut on a code point boundary');
    // a held value next to the hit, glued to Markdown, at the edge of the excerpt: never shown, the hit still is
    for (let pad = 0; pad < 140; pad += 7) {
      const t = 'w '.repeat(pad) + `x**${MCPV}**` + ' w'.repeat(3) + ' invoice ' + 'w '.repeat(140 - pad) + ` x**${MCPV}** tail`;
      const ex = messageExcerpts(t, 'invoice', o)!.excerpts;
      assert.strictEqual(ex.length, 1);
      assert.ok(!ex[0].text.includes('mcp-secr') && !ex[0].text.includes('VALUE-77fa'), `no held value at pad ${pad}: ${ex[0].text}`);
    }
    // the excerpt is cut from the whole shown message (no window, no edge guard): a held value with spaces, where an old window's edge fell, is never shown in half
    {
      const SP = 'open sesame value 4242';
      let n = 0;
      for (let pad = 0; pad < 60; pad++) {
        const t = 'lead words '.repeat(150) + SP + ' ' + 'w '.repeat(pad) + ' invoice ' + 'w '.repeat(60) + SP + ' tail words '.repeat(150);
        for (const ex of messageExcerpts(t, 'invoice', { ...o, values: [SP] })!.excerpts) {
          assert.ok(!/sesame|open s|value 42|4242/.test(ex.text), `no half of a held value (pad ${pad}): ${ex.text}`);
          n++;
        }
      }
      assert.strictEqual(n, 60);
    }
    // the marker throws: the caller gets the throw (and drops the message)
    const bad = createShown({ markHidden: () => { throw new Error('x'); } });
    assert.throws(() => messageExcerpts('the invoice', 'invoice', { ...o, shown: bad }));
  }

  // ---- T015: plan order, dedupe, caps, notes (pure)
  {
    sid = 0;
    const p = orderPlan({
      platform: 'win32',
      sessions: [
        sess({ sessionId: 'e-old', folderKey: 'C:\\Work\\A', time: 1 }),
        sess({ sessionId: 'o1', group: 'office', folderKey: 'C:\\Work\\B', time: 5 }),
        sess({ sessionId: 'e-new', folderKey: 'C:\\Work\\A', time: 9 }),
        sess({ sessionId: 'e-new', folderKey: 'c:/work/a/', time: 9 }), // the same session listed by a second agent of the app (Windows: case and separators)
        sess({ sessionId: 'e-new', adapter: 'codex', folderKey: 'C:\\Work\\A', time: 9 }), // another app: not a duplicate
        sess({ sessionId: 'h', helper: true }),
        sess({ sessionId: 'f', floorOff: true }),
        sess({ sessionId: 'x', hidden: true }),
        sess({ sessionId: 'x2', hidden: true }),
        sess({ sessionId: 'o2', group: 'office', folderKey: 'C:\\Work\\A', time: 2 }),
        sess({ sessionId: 'b1', folderKey: 'C:\\Work\\B', time: 3 }),
      ],
    });
    assert.deepStrictEqual(p.list.map((s) => s.adapter + ':' + s.sessionId), ['claude:o2', 'claude:o1', 'claude:e-new', 'codex:e-new', 'claude:e-old', 'claude:b1'], 'office first; then per folder in office order, newest first; duplicates once');
    assert.deepStrictEqual([p.notes.hidden, p.notes.floorsOff, p.notes.folders], [2, 1, 2], 'hidden and floors off counted, helpers not');
    const linux = orderPlan({ platform: 'linux', sessions: [sess({ sessionId: 'd', folderKey: '/p/A' }), sess({ sessionId: 'd', folderKey: '/p/a' })] });
    assert.strictEqual(linux.list.length, 2, 'Linux: folder case matters');
    const mac = orderPlan({ platform: 'darwin', sessions: [sess({ sessionId: 'd', folderKey: '/Users/x/A' }), sess({ sessionId: 'd', folderKey: '/users/x/a/' })] });
    assert.strictEqual(mac.list.length, 1, 'macOS: case-insensitive');
    const many = orderPlan({ platform: 'linux', sessions: Array.from({ length: 630 }, (_, i) => sess({ folderKey: `/f${i % 3}`, time: i })) });
    assert.deepStrictEqual([many.list.length, many.notes.capped.perFolder, many.notes.capped.sessions], [400, true, true], '200 per folder, 400 per scan');
  }

  // ---- T015: the scan over the four kinds
  {
    sid = 0;
    const open = sess({ sessionId: 'open-copilot', adapter: 'copilot', app: 'GitHub Copilot', group: 'office', agentId: 'a1', title: 'Office work', time: 50 });
    const claude = sess({ sessionId: 'claude-earlier', title: 'Old chat', time: 40 });
    const codexOpen = sess({ sessionId: 'codex-open', adapter: 'codex', app: 'Codex', group: 'office', agentId: 'a2', title: 'Codex work', time: 45 });
    const vs = sess({ sessionId: 'vs-chat', adapter: 'vscode', app: 'VS Code', title: 'VS chat', time: 30 });
    const toolOnly = sess({ sessionId: 'tool-only', title: 'Tools', time: 35 });
    const codexEarlier = sess({ sessionId: 'codex-earlier', adapter: 'codex', app: 'Codex', title: 'invoice export notes', content: 'title', time: 20 });
    const copilotEarlier = sess({ sessionId: 'copilot-earlier', adapter: 'copilot', app: 'GitHub Copilot', title: 'nothing', content: 'title', time: 21 });
    const titleHit = sess({ sessionId: 'title-hit', title: 'Invoice export plan', time: 10 });
    const big = sess({ sessionId: 'too-big', time: 9 });
    const broken = sess({ sessionId: 'broken', time: 8 });
    const h = harness({
      'open-copilot': [u('please fix the invoice'), tool('invoice export TOOL'), a(`Done with the export, token ${GHP} kept out`)],
      'claude-earlier': [u('the export of the invoice to CSV'), a(`saved to /home/${USER}/proj/out.csv`)],
      'codex-open': [u('unrelated'), a('also unrelated')],
      'vs-chat': [u('Invoice'), a('export'), u('invoice export again'), a('invoice and export once more'), u('and invoice export a fifth time')],
      'tool-only': [u('hello'), tool('invoice export only in tool output')],
      'too-big': { ok: false, reason: 'too-large' },
      broken: { ok: false, reason: 'unreadable' },
      'codex-earlier': [u('invoice export')],
      'copilot-earlier': [u('invoice export')],
      'title-hit': [u('should not be read')],
    });
    const end = await run(h, [claude, open, vs, codexOpen, toolOnly, codexEarlier, copilotEarlier, titleHit, big, broken], 'invoice export', { unavailable: ['Codex (not installed)'] });
    const hits = hitsOf(h);
    assert.deepStrictEqual(hits.map((x) => x.sessionId), ['codex-earlier', 'title-hit', 'open-copilot', 'claude-earlier', 'vs-chat'], 'FR-054: the title rows first (the title pass, in plan order), then the content rows, office first, newest first');
    assert.ok(!hits.some((x) => x.sessionId === 'tool-only'), 'D2: tool output never matches');
    assert.ok(!hits.some((x) => x.sessionId === 'codex-open'), 'a session without the words is not a hit');
    assert.ok(!h.reads.includes('codex-earlier') && !h.reads.includes('copilot-earlier'), 'earlier Copilot and Codex sessions: title only, never read');
    assert.ok(h.reads.includes('title-hit'), 'FR-054: a title hit is shown at once and its messages are still read, for the excerpts');
    assert.strictEqual(h.batches[0].hits.map((x) => x.sessionId).join(), 'codex-earlier,title-hit', 'the title rows are in the first batch, before any read');
    const th = hits.find((x) => x.sessionId === 'title-hit')!;
    assert.deepStrictEqual([th.excerpts.length, th.titleMarks.map(([s, t]) => th.title.slice(s, t))], [0, ['Invoice', 'export']], 'title hit: no excerpt line, the title marked');
    const oc = hits.find((x) => x.sessionId === 'open-copilot')!;
    assert.deepStrictEqual(oc.excerpts.map((e) => [e.speaker, e.anchor.n]), [['you', 0], ['agent', 1]], 'the words in two messages: two excerpts; n counts text messages only (the tool item is not counted)');
    assert.deepStrictEqual([oc.agentId, oc.group, oc.folderName, oc.app], ['a1', 'office', 'proj', 'GitHub Copilot']);
    const v = hits.find((x) => x.sessionId === 'vs-chat')!;
    assert.deepStrictEqual([v.excerpts.length, v.more], [3, 2], 'at most 3 excerpts, then +N more');
    assert.deepStrictEqual(v.excerpts.map((e) => e.anchor.n), [0, 1, 2], 'the first ones that show every word, in message order');
    assert.deepStrictEqual([end.notes.tooLarge, end.notes.unreadable, end.notes.titleOnly.count, end.notes.notInstalled, end.cancelled, end.failed], [1, 1, 2, ['Codex (not installed)'], false, false]);
    assert.deepStrictEqual(end.notes.titleOnly.apps.sort(), ['Codex', 'GitHub Copilot']);
    assert.deepStrictEqual(end.progress, { done: 10, total: 10 });
    assert.ok(walk(h, 'four kinds') > 30, 'every string of every batch walked');
    // batches: at most 20 hits, at most one per 250 ms of the fake clock
    assert.ok(h.batches.every((b) => b.hits.length <= BUDGET.batchHits));
    const last = h.batches[h.batches.length - 1];
    assert.deepStrictEqual(last.groups, { office: 1, earlier: 4 });
  }

  // ---- every word, any order, across messages and the title; the minimum query is not the scan's (IPC, phase 2) but a blank one scans nothing
  {
    sid = 0;
    const h = harness({ s1: [u('alpha only')], s2: [u('beta here'), a('and ALPHA there')], s3: [u('gamma')] });
    await run(h, [sess({ sessionId: 's1' }), sess({ sessionId: 's2' }), sess({ sessionId: 's3', title: 'Beta notes' })], 'beta alpha');
    assert.deepStrictEqual(hitsOf(h).map((x) => x.sessionId), ['s2'], 'every word, any order; title words count with the messages');
    const h2 = harness({ s3: [u('alpha')] });
    sid = 2;
    await run(h2, [sess({ sessionId: 's3', title: 'Beta notes' })], 'beta alpha');
    assert.deepStrictEqual(hitsOf(h2).map((x) => [x.sessionId, x.excerpts.length, x.titleMarks.length]), [['s3', 1, 1]], 'title word plus message word');
    const h3 = harness({ s1: [u('x')] });
    const e3 = await run(h3, [sess({ sessionId: 's1' })], '   ');
    assert.deepStrictEqual([h3.reads.length, h3.batches.length, e3.progress.done], [0, 0, 0], 'a blank query reads nothing');
  }

  // ---- FR-021: the title is shown (held values hidden) before it is matched; a title that cannot be shown is no title hit
  {
    sid = 0;
    const h = harness({});
    await run(h, [sess({ sessionId: 't1', title: `deploy with ${MCPV}`, content: 'title' })], 'VALUE-77fa');
    assert.deepStrictEqual(hitsOf(h), [], 'a title cannot be found by a held value in it');
    const h1 = harness({});
    await run(h1, [sess({ sessionId: 't1', title: `deploy with ${MCPV}`, content: 'title' }), sess({ sessionId: 't2', title: `deploy with ${GHP} in /home/${USER}/proj`, content: 'title' })], 'deploy');
    assert.strictEqual(hitsOf(h1).find((x) => x.sessionId === 't1')!.title, 'deploy with ••••••', 'the title is sent with the held value hidden');
    assert.strictEqual(hitsOf(h1).find((x) => x.sessionId === 't2')!.title, `deploy with ${GHP} in /home/${USER}/proj`, 'a token and a home path that are not held are sent as written');
    walk(h1, 'shown title');
    const h1b = harness({});
    await run(h1b, [sess({ sessionId: 't4', title: `deploy ${GHP}`, content: 'title' })], 'zx9yw8vu7');
    assert.deepStrictEqual(hitsOf(h1b).map((x) => x.sessionId), ['t4'], 'a title is found by a word inside a token that is not held');
    const throwing: Shown = { text: () => { throw new Error('shown'); }, last: () => { throw new Error('shown'); }, lastFor: () => { throw new Error('shown'); } };
    const h2 = harness({ m: [u('deploy now')] }, { shown: throwing });
    await run(h2, [sess({ sessionId: 't3', title: 'deploy', content: 'title' }), sess({ sessionId: 'm', title: 'deploy' })], 'deploy');
    assert.deepStrictEqual(hitsOf(h2), [], 'fail closed: no title hit and no message hit when showing throws');
    const h3 = harness({ m: [u('deploy now')] }, { values: () => { throw new Error('store'); } });
    const e3 = await run(h3, [sess({ sessionId: 'm', title: 'deploy' })], 'deploy');
    assert.deepStrictEqual([hitsOf(h3).length, h3.reads.length, e3.notes.unreadable], [0, 0, 1], 'no held values, nothing searched (fail closed)');
  }

  // ---- SC-002: a corpus of held values in messages (and tokens that are not held, shown as sent); every string of every batch walked
  {
    sid = 0;
    const pad = (n: number) => 'filler words to move things around '.repeat(n);
    const msgs: HistoryItem[] = [];
    for (let k = 0; k < 30; k++) {
      msgs.push(u(`${pad(k)} invoice ${pad(k % 5)} x**${GHP}** ${MCPV} https://bob:${MCPV}@host.test/r /home/${USER}/a C:\\Users\\${USER}\\b /Users/${USER}/c ${pad(3)}`));
      msgs.push(a(`${GHP.slice(0, 20)}**${GHP.slice(20)}** invoice "C:\\\\Users\\\\${USER}\\\\x" ${pad(k)}`));
    }
    const h = harness({ big: msgs });
    await run(h, [sess({ sessionId: 'big', title: `notes ${GHP} /home/${USER}/x` })], 'invoice');
    assert.strictEqual(hitsOf(h)[0]?.excerpts.length, 3, 'excerpts were built');
    assert.strictEqual(hitsOf(h).length, 1);
    assert.ok(walk(h, 'secret corpus') > 10);
  }

  // ---- caps: 200 results, the 60 s stop (fake clock), 20 000 characters per message
  {
    sid = 0;
    const items: Record<string, HistoryItem[]> = {};
    const list = Array.from({ length: 260 }, (_, i) => { const s = sess({ folderKey: `/f${i % 3}`, sessionId: `r${i}` }); items[s.sessionId] = [u('match me')]; return s; });
    const h = harness(items);
    const e = await run(h, list, 'match');
    assert.deepStrictEqual([hitsOf(h).length, e.notes.capped.results], [BUDGET.maxResults, true], '200 results, then stop');
    assert.ok(h.batches.every((b) => b.hits.length <= BUDGET.batchHits), 'batches of at most 20');
    // the 60 s stop: a slow reader on the fake clock
    sid = 0;
    const slow = harness(Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`z${i}`, [u('no')]])));
    const realRead = slow.deps.read;
    slow.deps.read = async (s, stop) => { slow.clock.t += 5_000; return realRead(s, stop); };
    const e2 = await run(slow, Array.from({ length: 50 }, (_, i) => sess({ sessionId: `z${i}` })), 'match');
    assert.ok(e2.notes.timedOut && slow.reads.length < 15 && slow.reads.length >= 11, `stopped after 60 s (${slow.reads.length} reads)`);
    // 20 000 characters: a word after the cut is not searched, and the cut never leaves half a token
    sid = 0;
    const long = 'a '.repeat(9_990) + 'x'.repeat(30) + GHP + ' late';
    const h3 = harness({ L: [u(long)] });
    const e3 = await run(h3, [sess({ sessionId: 'L' })], 'late');
    assert.deepStrictEqual([hitsOf(h3).length, e3.notes.cut], [0, 1], 'beyond 20 000 characters: not searched, and said');
    const h4 = harness({ L: [u(long.slice(0, 20_001))] });
    await run(h4, [sess({ sessionId: 'L' })], 'xxxxxxxx');
    assert.deepStrictEqual(hitsOf(h4), [], 'the run the cut split is dropped, not searched half');
  }

  // ---- review finding 3: a spaced MCP value cut by the reader's 20 000-character limit (the reviewer's probe 5): the cut end is not the
  // message's own end, so a partial value there is hidden as at any cut end and the value's first word never shows
  {
    sid = 0;
    const V = 'Tr0ub4dorXYZ99 correcthorsebattery';
    const fill = (n: number): string => { let t = ''; for (let i = 0; t.length < n; i++) t += 'w' + (i % 97) + ' '; return t.slice(0, n); };
    for (const tail of [31, 60, 120, 190]) {
      const pre = fill(20_000 - 24);
      const rawMsg = pre.slice(0, pre.length - tail - 9) + ' invoice ' + pre.slice(pre.length - tail) + ' ' + V + ' tail';
      const h = harness({ cutv: [u(readerCut(rawMsg, 20_000))] }, { values: () => [V] });
      await run(h, [sess({ sessionId: 'cutv' })], 'invoice');
      assert.ok(!JSON.stringify(h.batches).includes('Tr0ub4dor'), `no first word of a cut value (tail ${tail}): ${JSON.stringify(hitsOf(h).map((x) => x.excerpts.map((e) => e.text)))}`);
    }
    // and a hit far from the cut is still found
    const pre = fill(20_000 - 24);
    const early = pre.slice(0, 5_000) + ' invoice ' + pre.slice(5_000) + ' ' + V + ' tail';
    const h2 = harness({ early: [u(readerCut(early, 20_000))] }, { values: () => [V] });
    await run(h2, [sess({ sessionId: 'early' })], 'invoice');
    assert.strictEqual(hitsOf(h2).length, 1, 'a hit far from the cut is found');
  }

  // ---- review finding 4: a 20 000-character message with many held values: showing it stops at the message budget, it shows nothing and is counted
  {
    const vals = Array.from({ length: 600 }, (_, i) => `held-value-${String(i).padStart(4, '0')}-abc`);
    const dense = 'invoice '.repeat(2_490);
    assert.ok(dense.length <= BUDGET.maxChars && shownWork(dense.length, vals) > BUDGET.messageWork, 'the message is over its budget');
    assert.throws(() => messageExcerpts(dense, 'invoice', { n: 0, speaker: 'you', values: vals, shown: SHOWN, search: S }), ShownBudgetError, 'over budget: ShownBudgetError, not an unchecked excerpt');
    assert.ok(messageExcerpts(dense, 'invoice', { n: 0, speaker: 'you', values: vals.slice(0, 20), shown: SHOWN, search: S })!.excerpts.length === 1, 'a few values over the same message are within budget');
    sid = 0;
    const h = harness({ dense: [u(dense), a('the invoice is fine')] }, { values: () => vals });
    const e = await run(h, [sess({ sessionId: 'dense' })], 'invoice');
    assert.deepStrictEqual([e.notes.bounded, hitsOf(h).length, hitsOf(h)[0]?.excerpts.map((x) => x.anchor.n)], [1, 1, [1]], 'the dense message is counted and shows nothing; the next message still matches');
    walk(h, 'dense');
  }

  // ---- review of PR 1098, finding 4: a reader that throws costs its session only (unreadable), the scan goes on
  {
    sid = 0;
    const h = harness({ good1: [u('deploy now')], good2: [a('the deploy is done')] });
    const real = h.deps.read;
    h.deps.read = async (s, stop) => { if (s.sessionId === 'bad') throw Object.assign(new Error('EIO'), { code: 'EIO' }); return real(s, stop); };
    const e = await run(h, [sess({ sessionId: 'bad', time: 30 }), sess({ sessionId: 'good1', time: 20 }), sess({ sessionId: 'good2', time: 10 })], 'deploy');
    assert.deepStrictEqual([e.failed, e.notes.unreadable, e.progress.done, hitsOf(h).map((x) => x.sessionId)], [false, 1, 3, ['good1', 'good2']]);
  }

  // ---- review of PR 1098, finding 5: showing that fails (not the budget) is counted, and nothing of it is shown
  {
    sid = 0;
    const broken = createShown({ markHidden: () => { throw new Error('mdplain missing'); } });
    const h = harness({ m1: [u('deploy one'), a('deploy two')] }, { shown: broken });
    const e = await run(h, [sess({ sessionId: 'm1', title: 'deploy' })], 'deploy');
    assert.deepStrictEqual([e.failed, hitsOf(h).length, e.notes.maskFailed, e.notes.bounded], [false, 0, 3, 0], 'the title and both messages counted as failures, none shown');
  }

  // ---- review of PR 1098, finding 6: one cap for the readers and the scan, and a text cut at the cap without a `…` counts as cut
  {
    assert.strictEqual(SEARCH_HISTORY_LIMITS.maxTextChars, BUDGET.maxChars);
    assert.strictEqual(SEARCH_MAX_TEXT_CHARS, BUDGET.maxChars);
    sid = 0;
    const V = 'Tr0ub4dorXYZ99 correcthorsebattery';
    const fill = (n: number): string => { let t = ''; for (let i = 0; t.length < n; i++) t += 'w' + (i % 97) + ' '; return t.slice(0, n); };
    const pre = fill(20_000 - 24);
    const rawMsg = pre.slice(0, pre.length - 40) + ' invoice ' + pre.slice(pre.length - 31) + ' ' + V + ' tail';
    const h = harness({ bare: [u(rawMsg.slice(0, BUDGET.maxChars))] }, { values: () => [V] });
    await run(h, [sess({ sessionId: 'bare' })], 'invoice');
    assert.ok(!JSON.stringify(h.batches).includes('Tr0ub4dor'), 'a bare slice at the cap hides the start of a value at its end');
    // readerCutShort: the scan's own step back to a blank can leave a SHORT text (under `CUT_MIN_TEXT`, no `…`) that ends with the start of a value with a blank
    sid = 0;
    const h2 = harness({ bare: [u(('invoice ' + V.split(' ')[0] + ' ' + 'x'.repeat(20_000)).slice(0, BUDGET.maxChars))] }, { values: () => [V] });
    await run(h2, [sess({ sessionId: 'bare' })], 'invoice');
    assert.ok(JSON.stringify(h2.batches).includes('invoice'), 'readerCutShort: the message is found');
    assert.ok(!JSON.stringify(h2.batches).toLowerCase().includes('tr0ub4dor'), 'readerCutShort: a text the scan cut back to a blank hides the start of a value at its end, however short (the excerpt and the head, whose key is lower case)');
  }

  // ---- review of PR 1098, finding 7: the 60 s stop holds during a read (the reader asks `stop` between its lines)
  {
    sid = 0;
    const h = harness({});
    let sawStop = false;
    let linesRead = 0;
    h.deps.read = async (_s, stop) => {
      for (let i = 0; i < 1000; i++) { h.clock.t += 100; linesRead++; if (stop()) { sawStop = true; break; } await Promise.resolve(); }
      return { ok: true, items: [u('match')] };
    };
    const e = await run(h, [sess({ sessionId: 'slow' }), sess({ sessionId: 'next' })], 'match');
    assert.ok(sawStop && e.notes.timedOut && linesRead <= 601, `the read stopped at 60 s (${linesRead} lines of 100 ms)`);
  }

  // ---- review of PR 1098, finding 8: cancel stops a read in progress (the reader's `stop` turns true)
  {
    sid = 0;
    const h = harness({});
    let stopSeen = false;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    let started!: () => void;
    const inRead = new Promise<void>((r) => { started = r; });
    h.deps.read = async (_s, stop) => { started(); await gate; stopSeen = stop(); return { ok: true, items: [u('match')] }; };
    const scan = startScan({ sessions: [sess({ sessionId: 'r1' })] }, 'match', h.deps);
    await inRead;
    scan.cancel();
    release();
    const e = await scan.done;
    assert.ok(e.cancelled && stopSeen, 'the reader is told to stop after a cancel');
    // (no case for the `cancelled` check in `flush`: every flush follows a cancel check with no await between, so a cancel, which arrives
    // only during an await, never reaches it; the check stays as defence. The `nothing emitted after cancel` case below covers the outcome.)
  }

  // ---- cancel between sessions and between messages; nothing emitted after it; no transcript kept (each read once, no cache across scans)
  {
    sid = 0;
    const items: Record<string, HistoryItem[]> = {};
    const list = Array.from({ length: 30 }, (_, i) => { const s = sess({ sessionId: `c${i}` }); items[s.sessionId] = Array.from({ length: 200 }, (_, k) => u(`message ${k} word`)); return s; });
    let handle: { cancel(): void } | undefined;
    let yields = 0;
    let readsAtCancel = -1;
    let masksAtCancel = -1;
    const h = harness(items, { onYield: () => { if (++yields === 5) { readsAtCancel = h.reads.length; masksAtCancel = h.work.masks; handle!.cancel(); } } });
    const scan = startScan({ sessions: list }, 'word', h.deps);
    handle = scan;
    const batchesAtStart = h.batches.length;
    const e = await scan.done;
    assert.ok(e.cancelled, 'cancelled');
    assert.strictEqual(h.reads.length, readsAtCancel, 'cancel between sessions: no further read');
    assert.ok(masksAtCancel > 0 && h.work.masks === masksAtCancel, `cancel between messages: no message of the session being read is matched after it (${masksAtCancel} -> ${h.work.masks})`);
    assert.ok(e.progress.done < list.length);
    const n = h.batches.length;
    await new Promise<void>((r) => setImmediate(r));
    assert.strictEqual(h.batches.length, n, 'nothing emitted after cancel');
    assert.ok(n >= batchesAtStart);
    // two scans one after the other read every session again: no cache of conversation text between queries
    sid = 0;
    const h2 = harness({ k1: [u('alpha')], k2: [u('beta')] });
    await run(h2, [sess({ sessionId: 'k1' }), sess({ sessionId: 'k2' })], 'alpha');
    await run(h2, [sess({ sessionId: 'k1' }), sess({ sessionId: 'k2' })], 'alpha');
    assert.deepStrictEqual(h2.reads, ['k1', 'k2', 'k1', 'k2'], 'each session read once per scan, again on the next scan');
  }

  // ---- slices: the scan yields within its budget on the fake clock
  {
    sid = 0;
    const items: Record<string, HistoryItem[]> = {};
    const list = Array.from({ length: 20 }, (_, i) => { const s = sess({ sessionId: `y${i}` }); items[s.sessionId] = Array.from({ length: 300 }, (_, k) => a(`reply ${k} with the target word inside ${'pad '.repeat(k % 50)}`)); return s; });
    const h = harness(items);
    await run(h, list, 'target');
    assert.ok(h.slices.length > 10, `it yields (${h.slices.length})`);
    const longest = Math.max(...h.slices);
    assert.ok(longest < 50, `longest slice ${longest.toFixed(1)} ms of the fake clock < 50`);
  }

  // ---- FR-023: one Codex thread/read at a time across scans; a read in flight is shared
  {
    const gate = createReadGate<ReadOutcome>();
    let live = 0;
    let maxLive = 0;
    const started: string[] = [];
    const codexRead = (id: string) => gate.run(id, async () => {
      started.push(id);
      live++;
      maxLive = Math.max(maxLive, live);
      await new Promise<void>((r) => setTimeout(r, 5));
      live--;
      return { ok: true, items: [u('codex invoice')] };
    });
    sid = 0;
    const hs = [harness({}), harness({}), harness({})];
    for (const h of hs) h.deps.read = (s) => codexRead(s.sessionId);
    const cx = (id: string) => sess({ sessionId: id, adapter: 'codex', group: 'office' });
    const s1 = startScan({ sessions: [cx('cx1'), cx('cx2')] }, 'invoice', hs[0].deps);
    // wait (bounded, on a condition) until the first scan's read is in flight, then type again: two new scans, the first is cancelled
    for (let i = 0; i < 1000 && !started.length; i++) await new Promise<void>((r) => setImmediate(r));
    assert.deepStrictEqual(started, ['cx1'], 'the first read is in flight');
    const s2 = startScan({ sessions: [cx('cx2'), cx('cx1')] }, 'invoice', hs[1].deps); // another session: must wait for the read in flight
    const s3 = startScan({ sessions: [cx('cx1')] }, 'invoice', hs[2].deps); // the same session: must reuse it
    s1.cancel();
    await Promise.all([s1.done, s2.done, s3.done]);
    assert.strictEqual(maxLive, 1, 'never two Codex reads at once, across scans');
    assert.deepStrictEqual(started, ['cx1', 'cx2', 'cx1'], `the read in flight was reused by the third scan, not started again (${started.join(',')})`);
    assert.strictEqual(gate.inFlight(), 0, 'no read result kept after it settled');
    assert.deepStrictEqual([hitsOf(hs[1]).length, hitsOf(hs[2]).length], [2, 1]);
    assert.strictEqual(hitsOf(hs[0]).length, 0, 'the cancelled scan emitted no hits');
  }

  // ---- T017: the scan path's sources import no network API, no child_process, write nothing, call no *Sync fs function, log nothing
  {
    const files = ['src/main/convsearch.ts', 'src/main/convshown.ts', 'src/adapters/claudeStream.ts'];
    let imports = 0;
    for (const f of files) {
      const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
      const lines = text.split(/\r?\n/);
      const code = lines.filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
      const mods = [...code.matchAll(/(?:from\s+|require\()\s*'([^']+)'/g)].map((m) => m[1]);
      imports += mods.length;
      for (const m of mods) assert.ok(['fs', 'path', 'readline', '../shared/redact', '../adapters/history', './convshown', './heldvalues', './claudeHistory', './history'].includes(m), `${f}: unexpected import ${m}`);
      if (f !== 'src/adapters/claudeStream.ts') assert.ok(!mods.includes('fs') && !mods.includes('readline'), `${f}: no fs at all`);
      assert.ok(!/\b(?:https?|net|tls|dgram|dns|http2|child_process|electron|undici)\b['"]/.test(code), `${f}: no network or process module`);
      assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket/.test(code), `${f}: no network call`);
      assert.ok(!/\b\w+Sync\s*\(/.test(code), `${f}: no *Sync call`);
      assert.ok(!/\b(?:writeFile|appendFile|createWriteStream|mkdir|rmdir|unlink|rename|copyFile|truncate|chmod|symlink)\w*\s*\(|\bfs\.(?:promises\.)?open\w*\s*\(|\bopen\s*\(/.test(code.replace(/fs\.promises\.stat|createReadStream|createInterface/g, '')), `${f}: no fs write`);
      assert.ok(!/\bconsole\.|\blog\w*\s*\(|debugSink|DURBAR_LOG/.test(code), `${f}: no log call (the query is never logged)`);
      assert.ok(!/\bspawn|exec(?:File)?\s*\(/.test(code), `${f}: no process`);
    }
    assert.ok(imports >= 6, `the import scan saw the imports (${imports})`);
  }

  // ---- FR-054: titles first, then the contents; a title row is updated in place and counted once
  {
    sid = 0;
    const h = harness({ c1: [u('nothing')], c2: [u('the invoice is here')], c3: [u('invoice too')] });
    const end = await run(h, [sess({ sessionId: 'c1', title: 'invoice notes' }), sess({ sessionId: 'c2' }), sess({ sessionId: 'c3', title: 'Invoice again' })], 'invoice');
    assert.deepStrictEqual(h.batches[0].hits.map((x) => x.sessionId), ['c1', 'c3'], 'the title rows go first, before any read');
    assert.deepStrictEqual(h.batches[0].progress, { done: 0, total: 3 }, 'and carry the total');
    assert.deepStrictEqual(hitsOf(h).map((x) => [x.sessionId, x.excerpts.length]), [['c1', 0], ['c3', 0], ['c2', 1], ['c3', 1]], 'c3 gets its excerpt later; c1 has none to add, no second row');
    assert.deepStrictEqual(h.batches[h.batches.length - 1].groups, { office: 0, earlier: 3 }, 'rows counted once');
    assert.strictEqual(end.progress.done, 3);
    // early rows (while the plan is built): sent at once, and the scan does not send them again
    sid = 0;
    const h2 = harness({ c2: [u('the invoice is here')] });
    const early = createEarlyTitles('invoice', { shown: h2.deps.shown, search: S, values: h2.deps.values, emit: h2.deps.emit });
    early.add([sess({ sessionId: 'c1', title: 'invoice notes' }), sess({ sessionId: 'x', title: 'other' }), sess({ sessionId: 'y', title: 'invoice hidden', hidden: true }), sess({ sessionId: 'f', title: 'invoice off floor', floorOff: true }), sess({ sessionId: 'hp', title: 'invoice helper', helper: true })]);
    assert.deepStrictEqual(h2.batches.map((b) => b.hits.map((x) => x.sessionId)), [['c1']], 'hidden, floor-off and helper sessions are not shown (orderPlan counts them); the title row is sent before the plan is complete');
    sid = 0;
    await startScan({ sessions: [sess({ sessionId: 'c1', title: 'invoice notes' }), sess({ sessionId: 'c2' })] }, 'invoice', { ...h2.deps, early }).done;
    assert.deepStrictEqual(hitsOf(h2).map((x) => x.sessionId), ['c1', 'c2'], 'c1 once (its read finds nothing to add), c2 from its content');
  }

  // ---- FR-054 with FR-022: title rows from the early pass and the title pass together stop at maxResults; nothing past it is read; early work is bounded
  {
    const titled = (n: number): PlanSession[] => Array.from({ length: n }, (_x, i) => sess({ sessionId: `t${i}`, title: `invoice ${i}`, folderKey: `/f${i % 5}`, time: 5000 - i }));
    for (const earlyN of [210, 120]) {
      sid = 0;
      const all = titled(210);
      const h = harness({});
      const early = createEarlyTitles('invoice', { shown: h.deps.shown, search: S, values: h.deps.values, emit: h.deps.emit });
      early.add(all.slice(0, earlyN));
      const end = await startScan({ sessions: all }, 'invoice', { ...h.deps, early }).done;
      const ids = new Set(hitsOf(h).map((x) => x.sessionId));
      assert.strictEqual(ids.size, BUDGET.maxResults, `${earlyN} early: the rows stop at maxResults`);
      assert.ok(end.notes.capped.results, 'and the end state says so');
      assert.ok(h.reads.every((id) => ids.has(id)), `${earlyN} early: no session without a row is read after the limit`);
    }
    // the early pass looks at a bounded number of sessions per call
    sid = 0;
    const many = Array.from({ length: 1000 }, (_x, i) => sess({ sessionId: `m${i}`, title: i === 900 ? 'invoice late' : `other ${i}`, folderKey: i === 900 ? '/g0' : `/g${i % 7}`, time: i === 900 ? 99_999 : 1000 - i }));
    const h2 = harness({});
    const early2 = createEarlyTitles('invoice', { shown: h2.deps.shown, search: S, values: h2.deps.values, emit: h2.deps.emit });
    early2.add(many);
    assert.ok(h2.work.masks <= BUDGET.maxSessions, `a call masks at most ${BUDGET.maxSessions} titles (${h2.work.masks})`);
    // review of PR 1972: the call takes its sessions in the plan's order, so the newest of a folder is within the bound wherever it is listed, and the scan does not send it again
    assert.deepStrictEqual([...early2.emitted].map((k) => k.split('\0')[2]), ['m900'], 'the plan\'s newest session is found within the bound, wherever it is listed');
    await startScan({ sessions: many }, 'invoice', { ...h2.deps, early: early2 }).done;
    assert.strictEqual(hitsOf(h2).filter((x) => x.sessionId === 'm900').length, 1, 'and its row is sent once');
  }

  // ---- review of PR 1972, finding 1: the early title pass keeps the plan's order and caps (200 earlier per folder, 400 in all), so old sessions the plan drops never take the result slots
  {
    const lastRows = (h: Harness): Map<string, ScanHit> => new Map(hitsOf(h).map((x) => [x.sessionId, x] as const));
    // two folders of 250 title matches, listed oldest first (a listing is in no plan order); content matches too
    sid = 0;
    const mk = (f: string, n: number, base: number): PlanSession[] => Array.from({ length: n }, (_x, i) => sess({ sessionId: `${f}-${i}`, title: `invoice ${f} ${i}`, folderKey: `/${f}`, time: base + i }));
    const f0 = mk('a', 250, 1000);
    const f1 = mk('b', 250, 9000);
    const items: Record<string, HistoryItem[]> = {};
    for (const x of [...f0, ...f1]) items[x.sessionId] = [u('the invoice is here')];
    const all = [...f0, ...f1];
    // the plan: folder a first (first seen), its newest 200 are a-50..a-249; 400 in all, the results stop at 200
    const want = new Set(Array.from({ length: BUDGET.perFolder }, (_x, i) => `a-${50 + i}`));
    for (const [what, calls] of [['one call', [all]], ['a call per folder', [f0, f1]]] as const) {
      const h = harness(items);
      const early = createEarlyTitles('invoice', { shown: h.deps.shown, search: S, values: h.deps.values, emit: h.deps.emit });
      for (const c of calls) early.add(c);
      const end = await startScan({ sessions: all }, 'invoice', { ...h.deps, early }).done;
      const rows = lastRows(h);
      assert.deepStrictEqual([...rows.keys()].sort(), [...want].sort(), `${what}: the 200 rows are the plan's newest 200 (office first, folder order, newest first), none the plan drops`);
      assert.ok(end.notes.capped.results, `${what}: the end state says the results are capped`);
      assert.ok(end.notes.searched > 0, `${what}: "Searched N" is not 0 while 200 rows show`);
      assert.strictEqual(end.notes.searched, h.reads.length, `${what}: "Searched N" is exactly the sessions the scan went into (${end.notes.searched} / ${h.reads.length} reads)`);
      assert.ok(h.reads.every((id) => want.has(id)), `${what}: only sessions with a row are read once the limit is reached`);
      // finding 2: every shown row gets its excerpts, also after the limit
      assert.ok([...rows.values()].every((x) => x.excerpts.length === 1), `${what}: every title row got its excerpts`);
    }
    // old title matches the plan drops do not push out the newer sessions whose content matches: the newest 100 match by content only
    {
      sid = 0;
      const folder = Array.from({ length: 300 }, (_x, i) => sess({ sessionId: `m-${i}`, title: i >= 200 ? `other ${i}` : `invoice ${i}`, folderKey: '/m', time: 1000 + i }));
      const its: Record<string, HistoryItem[]> = {};
      for (const x of folder) its[x.sessionId] = [u('the invoice is here')];
      const h = harness(its);
      const early = createEarlyTitles('invoice', { shown: h.deps.shown, search: S, values: h.deps.values, emit: h.deps.emit });
      early.add(folder); // oldest first, as a listing may come
      const end = await startScan({ sessions: folder }, 'invoice', { ...h.deps, early }).done;
      const rows = lastRows(h);
      assert.deepStrictEqual([...rows.keys()].sort(), Array.from({ length: 200 }, (_x, i) => `m-${100 + i}`).sort(), 'the rows are the plan\'s newest 200: m-100..m-299, not the old title matches m-0..m-99');
      assert.ok([...rows.values()].every((x) => x.excerpts.length >= 1), 'each of them has its excerpts');
      assert.strictEqual(end.notes.searched, 200, '"Searched N" is the 200 sessions read, not 0');
      assert.strictEqual(h.reads.length, 200);
    }
    // the 400 cap: folders a and b (content matches only) fill the plan; folder c, past it, has 200 title matches that must not take the slots
    {
      sid = 0;
      const fold = (f: string, title: (i: number) => string): PlanSession[] => Array.from({ length: 200 }, (_x, i) => sess({ sessionId: `${f}-${i}`, title: title(i), folderKey: `/${f}`, time: 1000 + i }));
      const fa = fold('a', (i) => `other ${i}`);
      const fb = fold('b', (i) => `other ${i}`);
      const fc = fold('c', (i) => `invoice ${i}`);
      const its: Record<string, HistoryItem[]> = {};
      for (const x of [...fa, ...fb, ...fc]) its[x.sessionId] = [u('the invoice is here')];
      const h = harness(its);
      const early = createEarlyTitles('invoice', { shown: h.deps.shown, search: S, values: h.deps.values, emit: h.deps.emit });
      early.add(fa); early.add(fb); early.add(fc);
      assert.strictEqual(early.emitted.size, 0, 'folder c is past the plan\'s 400: no early row');
      await startScan({ sessions: [...fa, ...fb, ...fc] }, 'invoice', { ...h.deps, early }).done;
      assert.deepStrictEqual([...lastRows(h).keys()].sort(), fa.map((x) => x.sessionId).sort(), 'the 200 rows are folder a (first in the plan)');
    }
    // the 400 counts worst case (review of PR 1972, Vikram's side): F (Claude Code) 100, G 200, H 200, then F's Codex listing, newer: the plan is F 200 + G 200, so H's titles must not get early rows
    {
      sid = 0;
      const mk2 = (f: string, n: number, base: number, title: string, adapter: string): PlanSession[] => Array.from({ length: n }, (_x, i) => sess({ sessionId: `${adapter}-${f}-${i}`, adapter, title: `${title} ${i}`, folderKey: `/${f}`, time: base + i }));
      const F1 = mk2('F', 100, 1000, 'invoice', 'claude');
      const G = mk2('G', 200, 1000, 'other', 'claude');
      const H = mk2('H', 200, 1000, 'invoice', 'claude');
      const F2 = mk2('F', 100, 5000, 'other', 'codex'); // newer than F's Claude Code sessions: the plan keeps them in F
      const all2 = [...F1, ...G, ...H, ...F2];
      const its: Record<string, HistoryItem[]> = {};
      for (const x of all2) its[x.sessionId] = [u('nothing')];
      const h = harness(its);
      const early = createEarlyTitles('invoice', { shown: h.deps.shown, search: S, values: h.deps.values, emit: h.deps.emit });
      for (const c of [F1, G, H, F2]) early.add(c);
      const ids2 = [...early.emitted].map((k) => k.split('\0')[2]);
      assert.ok(ids2.some((id) => id.startsWith('claude-F-')), 'F, the first folder, gets early rows');
      assert.ok(!ids2.some((id) => id.startsWith('claude-H-')), 'H is the third folder: the plan may drop it, so no early row (the scan\'s own title pass is in plan order)');
      await startScan({ sessions: all2 }, 'invoice', { ...h.deps, early }).done;
      assert.ok(!hitsOf(h).some((x) => x.sessionId.startsWith('claude-H-')), 'and no row of H is shown: the plan is F 200 + G 200');
      assert.strictEqual(lastRows(h).size, 100, 'the 100 title matches of F');
    }
    // once the limit is reached, a session without a row does not stop the scan: the rows after it still get their excerpts (finding 2), and it is not read or counted
    {
      sid = 0;
      const fa = Array.from({ length: 200 }, (_x, i) => sess({ sessionId: `n-${i}`, title: i === 199 ? 'nothing' : `invoice ${i}`, folderKey: '/na', time: 1000 + i })); // n-199: the newest, no match anywhere
      const fb = [sess({ sessionId: 'nb', title: 'invoice b', folderKey: '/nb', time: 1 })];
      const its: Record<string, HistoryItem[]> = {};
      for (const x of [...fa, ...fb]) its[x.sessionId] = [u(x.sessionId === 'n-199' ? 'no match here' : 'the invoice is here')];
      const h = harness(its);
      const early = createEarlyTitles('invoice', { shown: h.deps.shown, search: S, values: h.deps.values, emit: h.deps.emit });
      early.add(fa); early.add(fb);
      assert.strictEqual(early.emitted.size, BUDGET.maxResults, 'the early rows fill the limit: 199 + 1');
      const end = await startScan({ sessions: [...fa, ...fb] }, 'invoice', { ...h.deps, early }).done;
      const rows = lastRows(h);
      assert.ok([...rows.values()].every((x) => x.excerpts.length === 1), 'every shown row got its excerpts, after the session without a row too');
      assert.ok(!h.reads.includes('n-199'), 'the session without a row is not read');
      assert.strictEqual(end.notes.searched, BUDGET.maxResults, '"Searched N" counts the 200 sessions read');
    }
    // the early pass alone: nothing past the folder cap
    sid = 0;
    const h2 = harness({});
    const e2 = createEarlyTitles('invoice', { shown: h2.deps.shown, search: S, values: h2.deps.values, emit: h2.deps.emit });
    e2.add(mk('a', 250, 1000).slice(0, 220));
    const ids2 = new Set([...e2.emitted].map((k) => k.split('\0')[2]));
    assert.strictEqual(ids2.size, BUDGET.perFolder, 'the early pass alone keeps the folder\'s newest 200 of 220');
    assert.ok(Array.from({ length: 20 }, (_x, i) => `a-${i}`).every((id) => !ids2.has(id)), 'a-0..a-19 (the 20 oldest of 220) are the ones left out');
    // the 400 cap: three folders of 200; folder c is past it
    sid = 0;
    const h3 = harness({});
    const e3 = createEarlyTitles('invoice', { shown: h3.deps.shown, search: S, values: h3.deps.values, emit: h3.deps.emit });
    e3.add([...mk('a', 100, 1000), ...mk('b', 100, 1000)]);
    e3.add(mk('c', 100, 1000));
    assert.strictEqual(e3.emitted.size, 200, 'the results limit holds');
  }

  // ---- review of PR 1972, finding 3: a title row whose read then fails or times out stays shown, and the failure is counted as for any session
  {
    for (const [reason, field] of [['unreadable', 'unreadable'], ['timeout', 'slow'], ['too-large', 'tooLarge'], ['throws', 'unreadable']] as const) {
      sid = 0;
      const h = harness({ t1: reason === 'throws' ? [] : { ok: false, reason } });
      if (reason === 'throws') { const ok = h.deps.read; h.deps.read = async (x, stop) => { if (x.sessionId === 't1') throw new Error('reader broke'); return ok(x, stop); }; }
      const end = await run(h, [sess({ sessionId: 't1', title: 'invoice notes' }), sess({ sessionId: 't2', title: 'other' })], 'invoice');
      const rows = hitsOf(h).filter((x) => x.sessionId === 't1');
      assert.strictEqual(rows.length, 1, `${reason}: the title row stays, once, with no excerpts`);
      assert.strictEqual(rows[0].excerpts.length, 0);
      assert.strictEqual((end.notes as unknown as Record<string, number>)[field], 1, `${reason}: counted as ${field}`);
      assert.strictEqual(end.failed, false, `${reason}: the scan goes on`);
      assert.strictEqual(end.notes.searched, 2, `${reason}: both sessions are counted as searched`);
      assert.deepStrictEqual(h.batches[h.batches.length - 1].groups, { office: 0, earlier: 1 }, `${reason}: the row counts once`);
    }
  }

  console.log('convsearch tests passed');
  process.exitCode = 0;
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
