/**
 * Spec 120 T560 slice 2 (FR-441, FR-449): the conversation search shows a title or a message as sent, invisible characters as marks, and Durbar's own held
 * values as `••••••` (`src/main/convshown.ts`, `hideHeld`), `npm run test:convshown`. Replaces `test-convmask.ts` (the mask of spec 095 FR-030), keeping its value-collection and
 * budget asserts. Held values are built from parts at run time (a token-shaped test string never sits in the repo). Mutants: a compiled copy of `convshown.js` or `convsearch.js` with
 * one site changed; each must die at its own named assert (an exception that is not an assert does not count). No credits, no network, no fs write but the compiled copies, removed at once.
 */
import './safetext-shared'; // the compiled hidden-character module for the window scripts (spec 084 FR-033)
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { SHOWN_CALL_WORK, ShownBudgetError, createShown, shownWork } from '../src/main/convshown';
import type { Shown, ShownLibs } from '../src/main/convshown';
import { BUDGET, messageExcerpts, rendererScript } from '../src/main/convsearch';
import type { SessionSearchApi } from '../src/main/convsearch';
import { cleanValues, scanSecretValues, sessionMaskValues } from '../src/main/heldvalues';

process.exitCode = 1;
const ROOT = ((): string => {
  for (let d = __dirname; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'package.json')) && fs.existsSync(path.join(d, 'src', 'renderer'))) return d;
    if (path.dirname(d) === d) throw new Error('repo root not found');
  }
})();
const MAIN_DIR = path.join(ROOT, 'src', 'main');
const MD = rendererScript<ShownLibs>('mdplain.js', MAIN_DIR);
const S = rendererScript<SessionSearchApi>('sessionsearch.js', MAIN_DIR);
const SHOWN = createShown(MD);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PICK = (require(path.join(ROOT, 'src', 'renderer', 'convsearch.js')) as { pickAnchor(keys: string[], a: unknown): number }).pickAnchor; // the window's jump (FR-013)

const MARK = '••••••';
const GHP = 'gh' + 'p_' + 'Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2Ji1Hg0Fe9Dc8'; // a token that is not held: shown as sent
const A = 'example' + 'AAA';
const B = 'example' + 'BBB';
const HELD = 'mcp-secret-' + 'VALUE-77fa';
const SPACED = 'open sesame ' + 'value 4242';
const ODD = A + '\u0001' + B; // a control character inside a held value
const dist = (name: string): string => path.join(__dirname, '..', 'src', 'main', name);

// ---- 1. the text as sent: nothing that is not held is changed
{
  const t = `use **bold** ${GHP} in /home/alice/notes and C:\\Users\\alice\\b [a](https://example.invalid/x?token=${GHP}) \`code\`\ttab\nline`;
  assert.strictEqual(SHOWN.text(t, []), t, 'asSent: no held value, no change (no [redacted], no ~)');
  assert.strictEqual(SHOWN.text(t, [HELD]), t, 'asSent: a held value that is not in the text changes nothing');
  assert.strictEqual(SHOWN.text('', [HELD]), '', 'asSent: an empty text');
  assert.strictEqual(SHOWN.text(String(12345678) as string, ['12345678']), MARK, 'a number-like text is hidden as any text');
  assert.strictEqual(SHOWN.text('a\u200Bb\u202Ec\td\n', []), 'a⟦U+200B⟧b⟦U+202E⟧c\td\n', 'marks: invisible and bidi characters are marks; tab and line ends stay');
  assert.strictEqual(SHOWN.text('Team \u{1F469}\u200D\u{1F4BB} ok', []), 'Team \u{1F469}\u200D\u{1F4BB} ok', 'marks: a joiner an emoji needs stays');
}

// ---- 2. the held values: as sent, in the copies hideHeld knows, several at once, overlapping
{
  assert.strictEqual(SHOWN.text(`the ${HELD} value`, [HELD]), `the ${MARK} value`, 'heldShown');
  assert.strictEqual(SHOWN.text(`x**${HELD}**y`, [HELD]), `x**${MARK}**y`, 'heldShown: glued to Markdown');
  assert.strictEqual(SHOWN.text(`https://bob:${HELD}@host.example.invalid/r`, [HELD]), `https://bob:${MARK}@host.example.invalid/r`, 'heldShown: in a URL');
  assert.strictEqual(SHOWN.text(`q=${encodeURIComponent(SPACED)} and ${JSON.stringify(SPACED).slice(1, -1)}`, [SPACED]), `q=${MARK} and ${MARK}`, 'heldCopies: the URL form and the JSON form');
  assert.strictEqual(SHOWN.text(`a ${SPACED} b`, [SPACED.replace(/ /g, '\n\t')]), `a ${MARK} b`, 'heldCopies: the whitespace form (the value has breaks and tabs, the text spaces)');
  assert.strictEqual(SHOWN.text(`${HELD} and ${A} and ${SPACED} and ${HELD}`, [A, SPACED, HELD]), `${MARK} and ${MARK} and ${MARK} and ${MARK}`, 'manyHeld: only the first held value is hidden');
  assert.strictEqual(SHOWN.text(`${HELD}${HELD}`, [HELD]), MARK, 'overlap: two copies side by side leave nothing');
  assert.strictEqual(SHOWN.text('the word true and abc here', ['true', 'abc', 'ab']), 'the word true and abc here', 'a never-secret word and a value of under four characters hide nothing');
  assert.strictEqual(SHOWN.text(`say ${HELD}`, [HELD, 7 as unknown as string, '']), `say ${MARK}`, 'a value that is not a string is skipped, not thrown on');
  // the hidden-character variant: a held value with a control character, in the text as sent and as the mark shows it
  assert.strictEqual(SHOWN.text(`x ${ODD} y`, [ODD]), `x ${MARK} y`, 'heldShown: a value with a control character, as sent');
  assert.strictEqual(SHOWN.text(`x ${A}⟦U+0001⟧${B} y`, [ODD]), `x ${MARK} y`, 'shownSame: text that shows as the held value (its mark typed out) is hidden too');
  assert.strictEqual(SHOWN.text(`x ${A}\u200B${B} y`, [A + '\u200B' + B]), `x ${MARK} y`, 'heldShown: a value with a zero-width space');
  // edge joiners: a held value that starts with a joiner shows differently alone than inside the text
  const J = '\u200D\u{1F468}' + A;
  assert.strictEqual(SHOWN.text(`\u{1F468}\u200D\u{1F468}${A} y`, [J]), `\u{1F468}${MARK} y`, 'shownJoiner: a joiner an emoji keeps');
  assert.strictEqual(SHOWN.text(`x \u{1F468}${A} y`, [J]), `x ${MARK} y`, 'shownJoiner: the visible part of the value, without its joiner, is hidden too');
}

// ---- 3. the cut is decided on the text as sent
{
  const long = 'w'.repeat(200) + ' ' + A.slice(0, 5);
  assert.ok(!SHOWN.text(long, [A]).includes(A.slice(0, 4)), 'cutDropped: a 200+ character text that ends with the start of a held value hides it');
  assert.ok(!SHOWN.text(`cut text ${A.slice(0, 6)}…`, [A]).includes(A.slice(0, 4)), 'cutDropped: a text that ends with … hides the start of a held value');
  assert.ok(!SHOWN.text(`cut text ${A.slice(0, 6)}…\u2028\u200B`, [A]).includes(A.slice(0, 4)), 'cutDropped: invisible characters after the … do not hide the cut');
  // marks make a short text long: it is not a cut text, so an ordinary word that starts a held value stays
  const lengthened = '\u200B'.repeat(40) + ' the word ' + A.slice(0, 5);
  assert.ok(SHOWN.text(lengthened, [A]).endsWith(' the word ' + A.slice(0, 5)), 'cutMarked: the marks made the text longer than 200, but it was not cut as sent');
  assert.ok(SHOWN.text(`${A.slice(0, 5)} and the rest`, [A]).startsWith(A.slice(0, 5)), 'a start of a held value in the middle of a short text stays');
}

// ---- 4. fail closed: nothing returns the text when it cannot be shown
{
  assert.throws(() => createShown({} as never), /markHidden/, 'no markHidden, no shown');
  assert.throws(() => createShown({ markHidden: () => { throw new Error('boom'); } }).text(`x ${HELD}`, [HELD]), /boom/, 'a throwing marker throws');
  assert.throws(() => createShown({ markHidden: () => 42 as unknown as string }).text(`x ${HELD}`, [HELD]), /shown failed/, 'nonString: a marker that gives a non-string throws');
  assert.throws(() => createShown({ markHidden: (t) => String(t), hasShared: () => false }).text(`x ${HELD}`, [HELD]), /shown failed/, 'sharedUnchecked: no shared list of hidden characters, no text');
  // a held value with a lone surrogate: `echoForms` throws on main (URIError, fixed by PR 2387, which would make this a hidden value): either way the text is never shown with the value in it
  const LONE = 'abc\uD800def';
  for (const [what, run] of [['text', () => SHOWN.text(`x ${HELD} y ${LONE} z`, [HELD, LONE])], ['last', () => SHOWN.last(`x ${HELD} y ${LONE} z`, [HELD, LONE], (x) => x, false)]] as const) {
    let out: string | undefined;
    try { out = run(); } catch { out = undefined; }
    assert.ok(out === undefined || (!out.includes(HELD) && !out.includes(LONE)), `loneSurrogate: ${what} shows a text with a held value in it: ${out}`);
  }
  assert.throws(() => createShown({ markHidden: (t) => String(t) }).last('x', [HELD], () => { throw new Error('then'); }, false), /then/, 'a throwing transform throws');
}

// ---- 5. the work budget (not a mask): the cost is the characters times the held values; over it ShownBudgetError, nothing run
{
  assert.strictEqual(shownWork(1000), 100, 'linear: 0.1 per character');
  assert.strictEqual(shownWork(1000, 10), Math.ceil(100 + 10 * 1000 * 0.003), 'each held value: 0.003 per character');
  assert.strictEqual(shownWork(1000, ['aaaa', 'bbbb']), shownWork(1000, 2), 'a list counts as its length');
  assert.strictEqual(SHOWN_CALL_WORK, BUDGET.messageWork, 'one budget for a message, the same number as the scan keeps');
  const plain = 'We looked at many things first. '.repeat(625); // 20,000 characters
  assert.ok(shownWork(plain.length, 20) <= SHOWN_CALL_WORK, 'a 20,000-character message with 20 values fits');
  const many = Array.from({ length: 2000 }, (_, i) => `held-value-${String(i).padStart(4, '0')}-abc`);
  assert.throws(() => SHOWN.text(plain, many), ShownBudgetError, '2,000 values over 20,000 characters: over budget');
  assert.throws(() => SHOWN.text('the invoice', [HELD], 1), ShownBudgetError, "the caller's budget holds");
  assert.strictEqual(SHOWN.text(plain, many, Infinity).length, plain.length, 'with no budget it is shown (nothing held is in it)');
  // budgetBeforeWork: an over-budget text is refused before any pass reads it
  let marks = 0;
  const counting = createShown({ markHidden: (t) => { marks++; return MD.markHidden(t); } });
  assert.throws(() => counting.text(plain, many), ShownBudgetError);
  assert.strictEqual(marks, 0, 'budgetBeforeWork: the marker never ran on an over-budget text');
  // the marks can make the text eight times longer, and the last hide reads all of it
  const zw = '\u200B'.repeat(20_000);
  const vals100 = Array.from({ length: 100 }, (_, i) => `held-value-${String(i).padStart(4, '0')}-abc`);
  assert.ok(shownWork(zw.length, vals100) <= SHOWN_CALL_WORK, 'the text as sent is within budget');
  assert.throws(() => SHOWN.text(zw, vals100), ShownBudgetError, 'budgetMarked: the text the marks make is over it');
  // time: a large input, a loose limit (CPU of the machine varies); linear in the characters
  const big = ('some ordinary words of a long conversation ' + HELD + ' ').repeat(4_500); // about 200,000 characters
  const vals50 = [HELD, ...Array.from({ length: 49 }, (_, i) => `held-value-${String(i).padStart(4, '0')}-abc`)];
  const t0 = Date.now();
  const out = SHOWN.text(big, vals50, Infinity);
  const ms = Date.now() - t0;
  assert.ok(!out.includes(HELD) && out.includes(MARK), 'a 200,000-character text with 50 values is hidden');
  assert.ok(ms < 3000, `200,000 characters and 50 values in ${ms} ms, under 3000`);
}

// ---- 6. the value collectors (moved from convmask.ts to heldvalues.ts, unchanged): the values come without any keychain prompt (spec 095 FR-030, spec 069 FR-070)
{
  const calls: string[] = [];
  const src = (noPrompt: boolean) => ({
    knownSecretValues: (k: string) => { calls.push(`known:${k}`); return ['abc', 'folder-value-1']; },
    noPrompt: () => { calls.push('noPrompt'); return noPrompt; },
    secretValuesFor: (id: string) => { calls.push(`session:${id}`); return ['session-value-22']; },
  });
  assert.deepStrictEqual(scanSecretValues(src(false), { folderKey: 'F', agentId: 'a1', open: true }), ['folder-value-1'], 'locked vault: the folder values only (under 4 characters skipped)');
  assert.deepStrictEqual(calls, ['known:F', 'noPrompt'], 'secretValuesFor is never called while it could prompt');
  calls.length = 0;
  assert.deepStrictEqual(scanSecretValues(src(true), { folderKey: 'F', agentId: 'a1', open: true }), ['session-value-22', 'folder-value-1'], 'no prompt possible: the session values too, longest first');
  assert.deepStrictEqual(calls, ['known:F', 'noPrompt', 'session:a1'], 'FR-030 calls: noPrompt is asked once, then the session values');
  calls.length = 0;
  assert.deepStrictEqual(scanSecretValues(src(true), { folderKey: 'F', agentId: 'a1', open: false }), ['folder-value-1'], 'an earlier session: its folder values only');
  assert.ok(!calls.some((c) => c.startsWith('session:')));
  assert.throws(() => scanSecretValues({ ...src(true), knownSecretValues: () => { throw new Error('store'); } }, { folderKey: 'F', open: false }), 'a failing store throws (the scan then searches nothing of it)');
  assert.deepStrictEqual(cleanValues(['abcd', 'abcd', 7, 'xyz', 'longer-one']), ['longer-one', 'abcd']);
  calls.length = 0;
  const withCopilot = (noPrompt: boolean) => ({ ...src(noPrompt), copilotValuesFor: (id: string) => { calls.push(`copilot:${id}`); return ['copilot-list-value-333', 'xy']; } });
  assert.deepStrictEqual(scanSecretValues(withCopilot(false), { folderKey: 'F', agentId: 'a1', open: true }), ['copilot-list-value-333', 'folder-value-1'], 'FR-070 search locked: the Copilot-list values join the folder values');
  assert.ok(!calls.some((c) => c.startsWith('session:')), 'FR-070 search locked: secretValuesFor is still never called while it could prompt');
  calls.length = 0;
  assert.deepStrictEqual(scanSecretValues(withCopilot(false), { folderKey: 'F', agentId: 'a1', open: false }), ['folder-value-1'], 'FR-070 search past session: no Copilot-list values (no agent to key on)');
  assert.ok(!calls.some((c) => c.startsWith('copilot:')));
  calls.length = 0;
  assert.deepStrictEqual(sessionMaskValues(withCopilot(false), 'a1'), ['copilot-list-value-333'], 'FR-070 notes locked: sessionMaskValues gives the Copilot-list values');
  assert.deepStrictEqual(calls, ['noPrompt', 'copilot:a1'], 'FR-070 notes locked: secretValuesFor is never called while it could prompt');
  calls.length = 0;
  assert.deepStrictEqual(sessionMaskValues(withCopilot(true), 'a1'), ['session-value-22'], 'FR-070 notes open vault: all session values (secretValuesFor already holds the Copilot list)');
  assert.deepStrictEqual(calls, ['noPrompt', 'session:a1'], 'FR-070 notes open vault: noPrompt then the session values');
  assert.deepStrictEqual(sessionMaskValues(src(false), 'a1'), [], 'a source without copilotValuesFor: nothing while locked');
}

// ---- 7. the last hide of a text derived from the shown one (an excerpt, the head): the transform it went through
{
  const collapse = (x: string): string => x.replace(/\s+/g, ' ');
  assert.strictEqual(SHOWN.last(`x ${A}⟦U+0001⟧ ${B} y`, [A + '\u0001  ' + B], collapse, false), `x ${MARK} y`, 'a held value spaced differently from the text');
  assert.strictEqual(SHOWN.last('x exampleaaa1 y', ['ExampleAAA1'], (x) => x.toLowerCase(), false), `x ${MARK} y`, 'thenKept: the value as the transform shows it (here folded)');
  assert.strictEqual(SHOWN.last(`x ${A} ${B} y`, [A + '\n\t' + B], collapse, false), `x ${MARK} y`, 'thenKept: a break and a tab in the value, one space in the text');
  assert.strictEqual(SHOWN.last(`x ${A.slice(0, 5)}`, [A], collapse, true), 'x ' + MARK, 'lastCut: the end of a cut text is the start of a held value');
  assert.strictEqual(SHOWN.last(`x ${A.slice(0, 5)}`, [A], collapse, false), 'x ' + A.slice(0, 5), 'lastCut: a text that was not cut keeps an ordinary word');
}

// ---- 8. the scan's excerpts and head: from the shown text, never a held value
{
  const search = { n: 3, speaker: 'agent' as const, search: S, shown: SHOWN };
  const o = { ...search, values: [HELD] };
  const pad = (n: number, w = 'filler words go here ') => w.repeat(n);
  const ex = (raw: string, q: string, vals: readonly string[] = [HELD]) => messageExcerpts(raw, q, { ...search, values: vals });
  // a token that is not held is found and shown as sent
  assert.ok(ex(`key ${GHP} here`, 'zx9yw8')!.excerpts[0].text.includes(GHP), 'asSent: a match inside a token that is not held is found and shown as sent');
  assert.ok(ex(`see /home/alice/notes`, 'alice')!.excerpts[0].text.includes('/home/alice/notes'), 'asSent: a home path is shown as sent');
  // a match inside a held value is not found; neither is its start or its end; a word next to it is
  assert.deepStrictEqual(ex(`the ${HELD} value`, 'VALUE-77fa')!.excerpts, [], 'matchInside: the end of a held value');
  assert.deepStrictEqual(ex(`the ${HELD} value`, 'mcp-secret')!.excerpts, [], 'matchInside: the start of a held value');
  assert.deepStrictEqual(ex(`the ${HELD} value`, 'secret-VALUE')!.excerpts, [], 'matchInside: across the middle of it');
  assert.strictEqual(ex(`the ${HELD} value`, 'value')!.excerpts[0].text, `the ${MARK} value`, 'a word next to it is found, the value is hidden in the excerpt');
  // an excerpt window that would cut a held value in half: the value is hidden before the cut, wherever the cut falls (many pads)
  let windows = 0;
  for (let p = 0; p < 40; p++) {
    for (const v of [HELD, SPACED]) {
      const t = pad(p) + v + ' ' + pad(2) + 'invoice ' + pad(p % 7) + v + pad(p);
      for (const e of ex(t, 'invoice', [v])!.excerpts) {
        assert.ok(!/mcp-secr|VALUE-77|sesame|open s|value 42|4242/.test(e.text) && !/mcp-secr|VALUE-77|sesame|open s|value 42|4242/.test(e.anchor.head), `windowEdge: no half of a held value (pad ${p}): ${e.text}`);
        windows++;
      }
    }
  }
  assert.strictEqual(windows, 80);
  // the excerpt cut falls exactly on a held value with spaces: around every offset of the value
  for (let k = 0; k < SPACED.length + 140; k += 5) {
    const t = 'x '.repeat(100) + 'invoice ' + 'y '.repeat(Math.floor(k / 2)) + SPACED + ' tail words after it ' + 'z '.repeat(50);
    for (const e of ex(t, 'invoice', [SPACED])!.excerpts) assert.ok(!/sesame|open s|value 42/.test(e.text), `windowEdge: a held value with spaces at the cut (k ${k}): ${e.text}`);
  }
  // several held values in one message, in one excerpt
  const three = ex(`${HELD} invoice ${A} and ${SPACED} end`, 'invoice', [A, SPACED, HELD])!.excerpts[0].text;
  assert.strictEqual(three, `${MARK} invoice ${MARK} and ${MARK} end`, 'manyHeld: three held values in one excerpt');
  // the copies of a held value: the URL form and the JSON form are hidden in an excerpt
  assert.strictEqual(ex(`link ?q=${encodeURIComponent(SPACED)} invoice`, 'invoice', [SPACED])!.excerpts[0].text, `link ?q=${MARK} invoice`, 'heldCopies: the URL form');
  // the edge joiners and a hidden-character variant
  const J = '\u200D\u{1F468}' + A;
  assert.strictEqual(ex(`\u{1F468}\u200D\u{1F468}${A} invoice`, 'invoice', [J])!.excerpts[0].text, `\u{1F468}${MARK} invoice`, 'shownJoiner: an edge joiner');
  assert.strictEqual(ex(`x ${A}\u0001  ${B} invoice`, 'invoice', [A + '\u0001 ' + B])!.excerpts[0].text, `x ${MARK} invoice`, 'excerptBlanks: blanks made one space, the held value is hidden in the excerpt');
  assert.strictEqual(ex(`x ${A}\u200B\n\n${B} invoice`, 'invoice', [A + '\u200B ' + B])!.excerpts[0].text, `x ${MARK} invoice`, 'excerptBlanks: with a hidden character and breaks');
  assert.ok(ex(`a\u200Binvoice b`, 'invoice')!.excerpts[0].text === 'a⟦U+200B⟧invoice b', 'marks: a hidden character is a mark in the excerpt');
  assert.strictEqual(ex(`pass\u200Bword here`, 'password'), undefined, 'a word split by a hidden character is not found (the mark is in between)');
  // the end of a cut text: a partial value at the end of an excerpt that reaches the end of a long message is hidden; a word that only starts like one, in the middle, is not
  const tail = pad(12) + 'invoice ' + A + '\u0001  ' + B.slice(0, 3); // 200+ characters, ends with the start of a held value (blanks collapse in the excerpt)
  assert.ok(tail.length >= 200);
  const cutEx = ex(tail, 'invoice', [A + '\u0001 ' + B])!.excerpts[0].text;
  assert.ok(!cutEx.includes(A), `cutAsSent: the excerpt at the end of a cut text hides the start of a held value: ${cutEx}`);
  const mid = ex('w '.repeat(60) + 'invoice ' + 'q '.repeat(30) + A.slice(0, 5) + ' ' + 'w '.repeat(60), 'invoice', [A])!.excerpts[0].text;
  assert.ok(mid.endsWith(A.slice(0, 5) + '…'), `cutMid: an excerpt that ends in the middle of the message keeps an ordinary word: ${mid}`);
  // the head: the first 60 characters of the key of the shown message, hidden once more through the key's own transform
  assert.strictEqual(ex(`${HELD} then the invoice`, 'invoice')!.excerpts[0].anchor.head, `${MARK} then the invoice`, 'headHidden: a held value at the start');
  assert.strictEqual(ex('exa*mple_aaa1 then the invoice', 'invoice', ['ExampleAAA1'])!.excerpts[0].anchor.head, `${MARK} then the invoice`, 'headKey: the key of the text (Markdown marks out, folded) holds the value: hidden');
  assert.strictEqual(ex('plain start then the invoice', 'invoice')!.excerpts[0].anchor.head, 'plain start then the invoice', 'the head of a message with nothing held is its key');
  // the cut is decided on the text as sent: 200+ characters as sent, under 200 once shown (the held values shrink), ends with the start of a held value
  {
    const v = A + '\u0001 ' + B;
    const raw = (HELD + ' ').repeat(9) + 'w w … invoice ' + A + '\u0001  exa';
    assert.ok(raw.length >= 200, 'as sent: a cut text');
    assert.ok(!ex(raw, 'invoice', [HELD, v])!.excerpts[0].text.includes(A), 'cutOnShown: a text that is cut as sent hides the start of a held value in its excerpt');
  }
  // the head's key window covers a value that starts inside the head and ends after it
  assert.strictEqual(ex('w '.repeat(25) + 'exa*mple_aaa1 then the invoice', 'invoice', ['ExampleAAA1'])!.excerpts[0].anchor.head, ('w '.repeat(25) + MARK + ' then the invoice').slice(0, BUDGET.headChars), 'headWindow: a value across the end of the head is hidden whole');
  // over the work budget: nothing, as a counted error
  const dense = 'invoice '.repeat(2_490);
  const vals = Array.from({ length: 600 }, (_, i) => `held-value-${String(i).padStart(4, '0')}-abc`);
  assert.throws(() => ex(dense, 'invoice', vals), ShownBudgetError, 'budget: an over-budget message is an error, not an unchecked excerpt');
  // fail closed
  assert.throws(() => messageExcerpts(`the invoice ${HELD}`, 'invoice', { ...o, shown: createShown({ markHidden: () => { throw new Error('x'); } }) }), 'a marker that throws gives no excerpt');
  assert.strictEqual(ex('nothing here', 'invoice'), undefined, 'no word in the raw text: nothing is shown at all');
}

// ---- 9. mutants: a compiled copy with one site changed; each must die at its own named assert
{
  const edit = (src: string, edits: Array<[string, string]>, name: string): string => {
    let out = src;
    for (const [from, to] of edits) {
      assert.strictEqual(out.split(from).length, 2, `mutant ${name} applies once (${from.slice(0, 50)})`);
      out = out.replace(from, () => to);
    }
    return out;
  };
  /** Runs `scenario` on a mutated copy of a compiled module; the scenario must fail with a message matching `says`. */
  const kill = (file: string, name: string, edits: Array<[string, string]>, says: RegExp, scenario: (mod: Record<string, unknown>) => void): void => {
    const real = dist(file);
    const copy = path.join(path.dirname(real), file.replace(/\.js$/, `.${name}.js`));
    fs.writeFileSync(copy, edit(fs.readFileSync(real, 'utf8'), edits, name));
    try {
      const mod = require(copy) as Record<string, unknown>; // eslint-disable-line @typescript-eslint/no-require-imports
      assert.throws(() => scenario(mod), (e: Error) => (e instanceof assert.AssertionError && says.test(e.message)) || (assert.fail(`mutant ${name} died at the wrong place: ${e.message}`), true), `mutant ${name} survived`);
    } finally { fs.rmSync(copy, { force: true }); }
  };

  // convshown.js: a scenario over `text`, `last` and the budget, with the real module passing every assert
  const shownScenario = (mod: { createShown(l: ShownLibs): Shown; ShownBudgetError: typeof ShownBudgetError }): void => {
    const sh = mod.createShown(MD);
    assert.strictEqual(sh.text(`the ${HELD} value`, [HELD]), `the ${MARK} value`, 'heldShown: a held value is shown');
    assert.strictEqual(sh.text('a\u200Bb', []), 'a⟦U+200B⟧b', 'marksMissing: a hidden character is not marked');
    assert.strictEqual(sh.text(`x ${A}⟦U+0001⟧${B} y`, [ODD]), `x ${MARK} y`, 'shownSame: text that shows as the held value is left');
    assert.strictEqual(sh.text(`x \u{1F468}${A} y`, ['\u200D\u{1F468}' + A]), `x ${MARK} y`, 'shownJoiner: the visible part of a value with an edge joiner is left');
    assert.strictEqual(sh.text(`${HELD} and ${A} and ${SPACED}`, [A, SPACED, HELD]), `${MARK} and ${MARK} and ${MARK}`, 'manyHeld: only some held values are hidden');
    assert.ok(!sh.text('w'.repeat(200) + ' ' + A.slice(0, 5), [A]).includes(A.slice(0, 4)), 'cutDropped: the start of a held value at the end of a cut text shows');
    assert.ok(sh.text('\u200B'.repeat(40) + ' the word ' + A.slice(0, 5), [A]).endsWith(' the word ' + A.slice(0, 5)), 'cutMarked: the cut was decided on the marked text');
    assert.strictEqual(sh.text('x open sesame ', [SPACED], undefined, true), `x ${MARK} `, 'cutGiven: a short text the caller cut shows the start of a held value at its end');
    assert.strictEqual(sh.last('x exampleaaa1 y', ['ExampleAAA1'], (x) => x.toLowerCase(), false), `x ${MARK} y`, 'thenKept: the transform of a derived text is not applied to the value');
    assert.throws(() => mod.createShown({ markHidden: () => 42 as unknown as string }).text(`x ${HELD}`, [HELD]), /shown failed/, 'nonString: a marker that gives a non-string is accepted');
    assert.throws(() => mod.createShown({ markHidden: (t) => String(t), hasShared: () => false }).text(`x ${HELD}`, [HELD]), /shown failed/, 'sharedUnchecked: a missing shared list is accepted');
    const plain = 'We looked at many things first. '.repeat(625);
    const many = Array.from({ length: 2000 }, (_, i) => `held-value-${String(i).padStart(4, '0')}-abc`);
    assert.throws(() => sh.text(plain, many), mod.ShownBudgetError, 'budgetMissing: an over-budget text is shown');
    let marks = 0;
    assert.throws(() => mod.createShown({ markHidden: (t) => { marks++; return MD.markHidden(t); } }).text(plain, many), mod.ShownBudgetError);
    assert.strictEqual(marks, 0, 'budgetBeforeWork: the marker ran on an over-budget text');
    assert.throws(() => sh.text('\u200B'.repeat(20_000), Array.from({ length: 100 }, (_, i) => `held-value-${String(i).padStart(4, '0')}-abc`)), mod.ShownBudgetError, 'budgetMarked: the text the marks make is not counted');
  };
  shownScenario(require(dist('convshown.js'))); // eslint-disable-line @typescript-eslint/no-require-imports
  const H1 = '(0, heldvalues_1.hideHeld)(s, vals, { cut })';
  const L1 = '(0, heldvalues_1.hideHeld)(marked, (0, heldvalues_1.shownForms)(vals, mark), { cut })';
  const F1 = '(0, heldvalues_1.shownForms)(vals, mark)';
  const shownMutants: Array<[string, Array<[string, string]>, RegExp]> = [
    ['shownHeldSkipped', [[H1, 's'], [L1, 'marked']], /heldShown/],
    ['shownMarkSkipped', [[`mark(${H1})`, H1]], /marksMissing/],
    ['shownLastDropped', [[`return ${L1}`, 'return marked']], /shownSame/],
    ['shownFormsAsSent', [[F1, 'vals']], /shownSame/],
    ['shownCoreSkipped', [[F1, 'vals.flatMap((v) => [v, mark(v)])']], /shownJoiner/],
    ['shownFirstOnly', [[F1, '(0, heldvalues_1.shownForms)(vals.slice(0, 1), mark)'], [H1, '(0, heldvalues_1.hideHeld)(s, vals.slice(0, 1), { cut })']], /manyHeld/],
    ['shownCutDropped', [[H1, '(0, heldvalues_1.hideHeld)(s, vals, { cut: false })'], [L1, '(0, heldvalues_1.hideHeld)(marked, (0, heldvalues_1.shownForms)(vals, mark), { cut: false })']], /cutDropped/],
    ['shownCutGivenIgnored', [['cutBy || ', '']], /cutGiven/],
    ['shownCutOnMarked', [['const cut = cutBy || (0, heldvalues_1.looksCut)(s);', 'const cut = cutBy || (0, heldvalues_1.looksCut)(mark(s));']], /cutMarked/],
    ['shownThenDropped', [['then(mark(x))', 'mark(x)']], /thenKept/],
    ['shownNonStringKept', [["if (typeof m !== 'string')\n            throw new Error('shown failed');", '']], /nonString/],
    ['shownSharedUnchecked', [["if (typeof libs.hasShared === 'function' && !libs.hasShared())\n            throw new Error('shown failed'); // the list of hidden characters is missing", '']], /sharedUnchecked/],
    ['shownBudgetDropped', [['if (work > budget)\n            throw new ShownBudgetError();\n        const cut', 'const cut']], /budgetBeforeWork/],
    ['shownBudgetMarksFree', [['work += shownWork(marked.length, vals);', 'work += 0;']], /budgetMarked/],
  ];
  for (const [name, edits, says] of shownMutants) kill('convshown.js', name, edits, says, (mod) => shownScenario(mod as never));

  // convsearch.js: the excerpts and the head
  type Excerpts = typeof messageExcerpts;
  const searchScenario = (messageEx: Excerpts, budgetError: typeof ShownBudgetError): void => {
    const ex = (raw: string, q: string, vals: readonly string[] = [HELD]) => messageEx(raw, q, { n: 3, speaker: 'agent', values: vals, shown: SHOWN, search: S });
    assert.strictEqual(ex(`the ${HELD} value`, 'value')!.excerpts[0].text, `the ${MARK} value`, 'heldShown: a held value is shown in an excerpt');
    assert.deepStrictEqual(ex(`the ${HELD} value`, 'VALUE-77fa')!.excerpts, [], 'matchInside: a word inside a held value is found');
    // windowEdge: an excerpt cut at a blank that falls inside a held value with spaces would show half of it: the value is hidden in the whole message before any cut
    for (let k = 0; k < 40; k++) {
      const t = 'x '.repeat(100) + 'invoice ' + 'y '.repeat(k) + SPACED + ' tail words after it ' + 'z '.repeat(50);
      for (const e of ex(t, 'invoice', [SPACED])!.excerpts) assert.ok(!/open|sesame|4242/.test(e.text), `windowEdge: half of a held value at the cut (k ${k}): ${e.text}`);
    }
    assert.strictEqual(ex(`x ${A}\u0001  ${B} invoice`, 'invoice', [A + '\u0001 ' + B])!.excerpts[0].text, `x ${MARK} invoice`, 'excerptBlanks: blanks made one space show a held value');
    assert.ok(!ex('w '.repeat(100) + `invoice ${A}\u0001  ${B.slice(0, 3)}`, 'invoice', [A + '\u0001 ' + B])!.excerpts[0].text.includes(A), 'cutAsSent: the end of a cut text shows the start of a held value');
    assert.ok(ex('w '.repeat(60) + 'invoice ' + 'q '.repeat(30) + A.slice(0, 5) + ' ' + 'w '.repeat(60), 'invoice', [A])!.excerpts[0].text.endsWith(A.slice(0, 5) + '…'), 'cutMid: the middle of a message is hidden as if it were a cut end');
    assert.strictEqual(ex(`${HELD} then the invoice`, 'invoice')!.excerpts[0].anchor.head, `${MARK} then the invoice`, 'headHidden: a held value at the start of the head shows');
    assert.strictEqual(ex('exa*mple_aaa1 then the invoice', 'invoice', ['ExampleAAA1'])!.excerpts[0].anchor.head, `${MARK} then the invoice`, 'headKey: the head shows a value its key assembled');
    assert.strictEqual(ex('w '.repeat(25) + ' '.repeat(969) + 'exa*mple_aaa1 then the invoice', 'invoice', ['ExampleAAA1'])!.excerpts[0].anchor.head, ('w '.repeat(25) + MARK + ' then the invoice').slice(0, BUDGET.headChars), 'headGrow: a prefix whose key is short (blanks collapse) grows until the value is whole');
    assert.ok(!ex(`${(HELD + ' ').repeat(9)}w w … invoice ${A}\u0001  exa`, 'invoice', [HELD, A + '\u0001 ' + B])!.excerpts[0].text.includes(A), 'cutOnShown: the cut is decided on the shown text');
    assert.strictEqual(ex('w '.repeat(25) + 'exa*mple_aaa1 then the invoice', 'invoice', ['ExampleAAA1'])!.excerpts[0].anchor.head, ('w '.repeat(25) + MARK + ' then the invoice').slice(0, BUDGET.headChars), 'headWindow: the head reads only its own 60 characters of key');
    {
      const byScan = messageEx('invoice open sesame ', 'invoice', { n: 0, speaker: 'agent', values: [SPACED], shown: SHOWN, search: S, cutEnd: true })!.excerpts[0];
      assert.ok(!byScan.text.includes('sesame'), 'cutByScan: a short text the scan cut back to a blank shows the start of a held value at its end');
      assert.ok(!byScan.anchor.head.includes('sesame'), `cutByScan: the head of a short text the scan cut shows the start of a held value at its end: ${byScan.anchor.head}`);
    }
    // cutTextOnly: a 178-character word (an excerpt of its own, not hidden a second time) at the end of a short text the scan cut, the start of a held value
    {
      const long = 'q'.repeat(BUDGET.excerptChars - 2);
      const got = messageEx(long + ' ', long, { n: 0, speaker: 'agent', values: [long + ' and the rest'], shown: SHOWN, search: S, cutEnd: true });
      assert.ok(!JSON.stringify(got).includes('qqqq'), 'cutTextOnly: the shown text of a short text the scan cut keeps the start of a held value at its end');
    }
    // headCutEnd: the head's last hide treats the end of a cut text as cut (a value the key assembles), as an excerpt's does; a short ordinary message still jumps
    for (const [raw, cutEnd] of [['invoice exa*mple_aa ', true], ['invoice exa*mple_aa…', false]] as Array<[string, boolean]>) {
      const head = messageEx(raw, 'invoice', { n: 0, speaker: 'agent', values: ['ExampleAAA1'], shown: SHOWN, search: S, cutEnd })!.excerpts[0].anchor.head;
      assert.ok(!head.includes('exampleaa'), `headCutEnd: the head of a cut text shows the start of a value its key assembles (${JSON.stringify(raw)}): ${head}`);
      assert.strictEqual(PICK(['hello', S.anchorKey(MD.markHidden(raw))], { n: 0, head }), 1, `headCutEnd: the jump still finds the message (${JSON.stringify(raw)}): ${head}`);
    }
    {
      // headAtEnd: a cut message (200+ characters) whose key read stops in a run of marks: the read's end is not the text's end, so `exam` in the head stays
      const raw = 'a the invoice exam' + '\u200B'.repeat(200) + ' and more words after it';
      const head = messageEx(raw, 'invoice', { n: 0, speaker: 'agent', values: ['ExampleAAA1'], shown: SHOWN, search: S })!.excerpts[0].anchor.head;
      assert.ok(head.startsWith('a the invoice exam\u27E6'), `headAtEnd: a key read that stops before the end is hidden as a cut end: ${head}`);
      assert.strictEqual(PICK(['hello', S.anchorKey(MD.markHidden(raw))], { n: 0, head }), 1, 'headAtEnd: the jump finds the message');
    }
    {
      const raw = 'Waiting for localhost…';
      const head = messageEx(raw, 'waiting', { n: 0, speaker: 'agent', values: ['localhost:8080'], shown: SHOWN, search: S })!.excerpts[0].anchor.head;
      assert.strictEqual(head, `waiting for ${MARK}…`, 'headCutEnd: a short message that ends with the start of a held value and `…` loses its last word in the head');
      assert.strictEqual(PICK(['hello', S.anchorKey(MD.markHidden(raw))], { n: 1, head }), 1, 'headCutEnd: the head is still a prefix the jump finds');
      const whole = messageEx('the invoice is ready', 'invoice', { n: 0, speaker: 'agent', values: ['unrelated-value'], shown: SHOWN, search: S, cutEnd: true })!.excerpts[0].anchor.head;
      assert.strictEqual(whole, 'the invoice is ready', 'headCutEnd: a cut text whose end is not the start of a held value keeps its head');
    }
    assert.strictEqual(ex('w '.repeat(27) + 'exa*mple_' + 'a'.repeat(100) + '1 then the invoice', 'invoice', ['Example' + 'A'.repeat(100) + '1'])!.excerpts[0].anchor.head, 'w '.repeat(27) + MARK, 'headWindow: a long value that starts inside the head is read whole');
    // headWholeMark: a held value that starts at key positions 50 to 62 (55 to 59 put the 60th character inside its mark); the head never ends in part of a
    // `••••••` (the jump would read the dots as text and give the "older" note for the right message), and the jump finds the message
    for (let k = 50; k <= 62; k++) {
      const raw = 'v'.repeat(k - 1) + ' ' + HELD + ' then the invoice';
      const head = ex(raw, 'invoice')!.excerpts[0].anchor.head;
      assert.ok(!head.split(MARK).join('').includes('\u2022'), `headWholeMark: the head ends in part of a mark (value at ${k}): ${head}`);
      assert.strictEqual(PICK(['hello', S.anchorKey(MD.markHidden(raw))], { n: 3, head }), 1, `headWholeMark: the jump finds the message (value at ${k}): ${head}`);
    }
    {
      const raw = 'w '.repeat(28) + HELD + ' then the invoice';
      const head = ex(raw, 'invoice')!.excerpts[0].anchor.head;
      assert.strictEqual(head, 'w '.repeat(28), `headWholeMark: the head stops before a mark the cut falls in: ${head}`);
      assert.strictEqual(PICK(['hello', S.anchorKey(MD.markHidden(raw))], { n: 1, head }), 1, 'headWholeMark: the jump finds the message');
    }
    assert.strictEqual([...ex('\u{1F600}'.repeat(70) + ' invoice', 'invoice', [])!.excerpts[0].anchor.head].length, BUDGET.headChars, 'headAstral: the head holds 60 characters of a key in astral characters');
    // headAstralSplit: no lone surrogate in the head, with the pairs at even units (a read one unit short splits the 60th) and odd ones (the read splits the 61st)
    for (const lead of ['', 'a']) {
      const head = ex(lead + '\u{1F600}'.repeat(70) + ' invoice', 'invoice', [])!.excerpts[0].anchor.head;
      assert.ok([...head].length === BUDGET.headChars && !/[\uD800-\uDFFF]/.test(head.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')), `headAstralSplit: a lone surrogate in the head (lead ${JSON.stringify(lead)}, ${head.length} units)`);
    }
    {
      const big = ('invoice export csv total ' + 'filler words of a long chat '.repeat(2)).repeat(250).slice(0, 19_990); // 20,000 characters, every word many times
      let ranked = 0;
      let keyChars = 0;
      const counted = { ...S, locateRanked: (...a: Parameters<SessionSearchApi['locateRanked']>) => { ranked++; return S.locateRanked(...a); }, anchorKey: (t: unknown) => { keyChars += String(t).length; return S.anchorKey(t); } } as SessionSearchApi;
      const t0 = Date.now();
      const got = messageEx(big, 'invoice export csv total', { n: 0, speaker: 'agent', values: [HELD], shown: SHOWN, search: counted })!;
      assert.ok(got.excerpts.length >= 1);
      assert.strictEqual(ranked, 1, `matchOnce: the whole message is searched once, not once per word (${ranked})`);
      assert.ok(keyChars <= 4_000, `headBounded: the jump key is built from a bounded prefix, not the whole message (${keyChars} characters)`);
      for (let i = 0; i < 40; i++) messageEx(big, 'invoice export csv total', { n: 0, speaker: 'agent', values: [HELD], shown: SHOWN, search: S });
      const ms = Date.now() - t0;
      assert.ok(ms < 5_000, `41 messages of 20,000 characters in ${ms} ms, under 5000`);
    }
    assert.throws(() => ex('invoice '.repeat(2_490), 'invoice', Array.from({ length: 600 }, (_, i) => `held-value-${String(i).padStart(4, '0')}-abc`)), budgetError, 'budgetMissing: an over-budget message is searched');
  };
  searchScenario(messageExcerpts, ShownBudgetError);
  const CUT = '{ hide: (t, atEnd) => o.shown.last(t, o.values, (x) => x.replace(/\\s+/g, \' \'), cut && atEnd) }';
  const searchMutants: Array<[string, Array<[string, string]>, RegExp]> = [
    ['searchShownSkipped', [['o.shown.text(raw, o.values, exports.BUDGET.messageWork, cut)', 'raw']], /windowEdge/],
    ['searchExcerptLastDropped', [[CUT, '{ hide: (t) => t }']], /excerptBlanks/],
    ['searchCutIgnored', [['cut && atEnd) }', 'false) }']], /cutAsSent/],
    ['searchCutByScanDropped', [['o.cutEnd === true || ', '']], /cutByScan/],
    ['searchCutAlways', [['cut && atEnd) }', 'cut) }']], /cutMid/],
    ['searchCutNotIntoText', [['o.shown.text(raw, o.values, exports.BUDGET.messageWork, cut)', 'o.shown.text(raw, o.values, exports.BUDGET.messageWork)']], /cutTextOnly/],
    ['searchHeadAtEndAlways', [['len >= shown.length && key.length <= need', 'true']], /headAtEnd/],
    ['searchHeadCutDropped', [['(x) => search.anchorKey(x), cut && atEnd))', '(x) => search.anchorKey(x), false))']], /headCutEnd/],
    ['searchHeadLastDropped', [['o.shown.last(key, o.values, (x) => search.anchorKey(x), cut && atEnd)', 'key']], /headKey/],
    ['searchCutOnShown', [['(0, heldvalues_1.looksCut)(raw);', '(0, heldvalues_1.looksCut)(o.shown.text(raw, o.values));']], /cutOnShown/],
    ['searchHeadWindowShort', [['2 * exports.BUDGET.headChars + FORM_FACTOR * values.reduce', '2 * exports.BUDGET.headChars + 0 * values.reduce']], /headWindow|headGrow/],
    ['searchHeadUnitsShort', [['2 * exports.BUDGET.headChars + FORM_FACTOR', 'exports.BUDGET.headChars + FORM_FACTOR']], /headAstral/],
    ['searchHeadUnitsOdd', [['2 * exports.BUDGET.headChars + FORM_FACTOR', '2 * exports.BUDGET.headChars - 1 + FORM_FACTOR']], /headAstralSplit/],
    ['searchHeadPartialMark', [['cps[end] === HELD_DOT', 'false']], /headWholeMark/],
    ['searchHeadGrowDropped', [['while (key.length < need && len < shown.length) {', 'while (false) {']], /headGrow/],
    ['searchHeadWholeKey', [['let len = Math.max(1024, need);', 'let len = shown.length;']], /headBounded/],
    ['searchHeadKeyDropped', [['(x) => search.anchorKey(x), cut && atEnd)', '(x) => x, cut && atEnd)']], /headKey/],
    ['searchBudgetDropped', [['o.shown.text(raw, o.values, exports.BUDGET.messageWork, cut)', 'o.shown.text(raw, o.values, Infinity, cut)']], /budgetMissing/],
    ['searchRawMatched', [['search.locateRanked(text, query, 64)', 'search.locateRanked(raw, query, 64)'], ['cutIn(search, text, r, query, last)', 'cutIn(search, raw, r, query, last)']], /windowEdge|matchInside/],
  ];
  for (const [name, edits, says] of searchMutants) kill('convsearch.js', name, edits, says, (mod) => searchScenario(mod.messageExcerpts as Excerpts, ShownBudgetError));
}

console.log('convshown tests passed');
process.exitCode = 0;
