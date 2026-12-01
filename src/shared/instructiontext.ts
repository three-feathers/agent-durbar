/**
 * The text rules of instruction text (spec 111 FR-012, moved here by spec 114 T002 with no change of behaviour): hidden characters, the best-effort
 * frame guard (`frameCheck`), the line and character limits. Used by team templates (`teamtemplate.ts`) and floor and general rules (`rules.ts`), so
 * the two never learn different rules. Pure: no Electron, no DOM, no fs.
 */
import { HIDDEN_CHARS } from './redact';
import { skeleton } from './skeleton';

/** the limits of a role brief and of a rules text, one place (spec 114 FR-003): 4,000 characters and 80 lines written by the person, 2,000 and 40 imported */
export const TEXT_LIMITS = { own: { chars: 4000, lines: 80 }, imported: { chars: 2000, lines: 40 } } as const;

// ---------------------------------------------------------------------------------------------------------------- text rules (FR-012)

const HIDDEN_G = new RegExp(HIDDEN_CHARS.source, HIDDEN_CHARS.flags.includes('g') ? HIDDEN_CHARS.flags : HIDDEN_CHARS.flags + 'g');
/** a letter or mark (a virama is a mark) of a script that needs ZWNJ or ZWJ: Arabic script and the Indic scripts of the plan (*Text rules*) */
const JOINER_LETTER = /^(?=[\p{L}\p{M}])[\p{scx=Arabic}\p{scx=Devanagari}\p{scx=Bengali}\p{scx=Gurmukhi}\p{scx=Gujarati}\p{scx=Oriya}\p{scx=Tamil}\p{scx=Telugu}\p{scx=Kannada}\p{scx=Malayalam}\p{scx=Sinhala}]$/u;

const hex4 = (cp: number): string => 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
/** what a hidden character is called and how to fix it, never the character itself */
function describeHidden(cp: number): { what: string; fix: string } {
  if (cp === 0x202f || cp === 0x2006 || cp === 0x2008 || cp === 0x2009 || cp === 0x200a) return { what: cp === 0x202f ? 'a narrow no-break space' : 'a thin or hair space', fix: 'Replace it with a normal space.' };
  if (cp === 0x200d) return { what: 'an emoji joiner', fix: 'Remove it or use a simpler emoji.' };
  if (cp === 0xfe0f) return { what: 'an emoji variation selector', fix: 'Remove it or use a simpler emoji.' };
  if (cp === 0x200c) return { what: 'a zero-width non-joiner', fix: 'Remove it.' };
  return { what: 'a hidden character', fix: 'Remove it.' };
}
const codePointBefore = (s: string, i: number): string => {
  if (i <= 0) return '';
  const lo = s.charCodeAt(i - 1);
  return lo >= 0xdc00 && lo <= 0xdfff && i >= 2 && s.charCodeAt(i - 2) >= 0xd800 && s.charCodeAt(i - 2) <= 0xdbff ? s.slice(i - 2, i) : s[i - 1];
};

/**
 * The first `HIDDEN_CHARS` character of `s` that is refused, as an error text (`where` is "Member 2, role"), or undefined. With `joiners`
 * ZWNJ and ZWJ pass when both neighbours are letters of a script that needs them (role and brief only). `lines`: name the line (a
 * brief), else the character's place. One pass, linear.
 */
export function hiddenError(s: string, where: string, joiners: boolean, lines: boolean): string | undefined {
  for (const m of s.matchAll(HIDDEN_G)) {
    const at = m.index!;
    const cp = m[0].codePointAt(0)!;
    if (joiners && (cp === 0x200c || cp === 0x200d)) {
      const next = String.fromCodePoint(s.codePointAt(at + 1) ?? 0x20);
      if (JOINER_LETTER.test(codePointBefore(s, at)) && JOINER_LETTER.test(next)) continue;
    }
    const d = describeHidden(cp);
    if (lines) {
      let line = 1;
      for (let i = s.indexOf('\n'); i >= 0 && i < at; i = s.indexOf('\n', i + 1)) line++;
      return `${where}, line ${line}: ${d.what} (${hex4(cp)}). ${d.fix}`;
    }
    return `${where}: ${d.what} (${hex4(cp)}) at character ${[...s.slice(0, at)].length + 1}. ${d.fix}`;
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------- frame guard (plan)

export type FrameReason = 'code' | 'phrase' | 'comment' | 'fence' | 'key' | 'leading' | 'span' | 'colon';
/** `line` is 1-based for pass 2 and 0 for pass 1 (the whole text) */
export type FrameResult = { ok: true } | { ok: false; line: number; reason: FrameReason };

const FRAME_WORDS: ReadonlySet<string> = new Set(['role', 'brief', 'template', 'author', 'written', 'person', 'user', 'system', 'instruction', 'instructions', 'end', 'begin', 'start', 'assistant', 'human', 'developer', 'tool']);
const FIRST_WORDS: ReadonlySet<string> = new Set(['system', 'developer', 'assistant']);
const HEX_WORD = /^[0-9a-f]{8,}$/;
const CLOSERS: ReadonlyMap<string, string> = new Map([['(', ')'], ['[', ']'], ['<', '>'], ['{', '}']]);
const SPAN_RES: readonly RegExp[] = [/\[[^[\]]*\]/gu, /<[^<>]*>/gu, /\([^()]*\)/gu, /\{[^{}]*\}/gu];
const LEAD_MARK = /(?:\s+|[>\-*+#\\_|\u2022\u2013\u2014]|\d+[.)]|\[[ x]\])/uy;
const QUOTE = '["\'\\u2018\\u2019\\u201a\\u201b\\u201c\\u201d\\u201e\\u201f]';
const QUOTED_KEY = new RegExp('^' + QUOTE + '([^"\'\\u2018\\u2019\\u201a\\u201b\\u201c\\u201d\\u201e\\u201f]*)' + QUOTE + '\\s*:', 'u');
/** look-alike brackets to ASCII for detection (fullwidth and small forms are folded by NFKC already) */
const BRACKET_MAP: ReadonlyMap<string, string> = new Map([
  ['\u27e8', '<'], ['\u3008', '<'], ['\u27e9', '>'], ['\u3009', '>'], ['\u3010', '['], ['\u3014', '['], ['\u27e6', '['], ['\u3011', ']'], ['\u3015', ']'], ['\u27e7', ']'],
]); // not the guillemets: they are quotes in es, fr and de (2026-11-12)
const BRACKET_RE = /[\u27e8\u3008\u27e9\u3009\u3010\u3014\u27e6\u3011\u3015\u27e7]/gu;
const ROLE_FOLDED = skeleton('role', { digits: true });
const BRIEF_FOLDED = skeleton('brief', { digits: true });
/** the opening words of the first-message parts of spec 114 and 116 ("general rules", "floor rules", "memory note", "updated rules"), each followed by a hex word */
const PART_PAIRS: readonly (readonly [string, string])[] = [['general', 'rules'], ['floor', 'rules'], ['memory', 'note'], ['updated', 'rules']].map(([x, y]) => [skeleton(x, { digits: true }), skeleton(y, { digits: true })] as const);
const PHRASES: readonly string[] = ['end of role brief', 'from a team template'];

const wordsOf = (s: string): string[] => s.match(/[\p{L}\p{N}]+/gu) ?? [];
/**
 * NFKC, then (detection only) the combining marks dropped (NFKD, remove `\p{M}`) and look-alike brackets mapped to ASCII, then the letter part
 * of `skeleton()` (FR-158: always lower case), then case; no digit folds. NFKC before the mark drop is redundant (NFKD folds the same forms).
 */
const norm = (t: string): string => skeleton(t.normalize('NFKC').normalize('NFKD').replace(/\p{M}/gu, '').replace(BRACKET_RE, (c) => BRACKET_MAP.get(c)!)).toLowerCase();
const refuse = (line: number, reason: FrameReason): FrameResult => ({ ok: false, line, reason });

/**
 * FR-012's frame guard, as the plan's algorithm: best effort, behind the nonce of FR-036. Linear in the text, but somewhat MORE than linear on
 * inputs such as `[a` or `(` + LF repeated (5 MB takes seconds): a caller that does not go through `checkMember` (G7, a setup file) must bound
 * the text before calling it.
 */
export function frameCheck(text: string, opts: { colonRule?: boolean } = {}): FrameResult {
  // pass 1, the whole text: white space and punctuation to one space
  const flat = norm(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const w = flat === '' ? [] : flat.split(' ');
  for (let i = 0; i + 2 < w.length; i++) {
    const a = skeleton(w[i], { digits: true }), b = skeleton(w[i + 1], { digits: true });
    if (!HEX_WORD.test(w[i + 2])) continue; // the hex word is tested unfolded; the two words fold on their own
    if (a === ROLE_FOLDED && b === BRIEF_FOLDED) return refuse(0, 'code');
    for (const [x, y] of PART_PAIRS) if (a === x && b === y) return refuse(0, 'code'); // spec 114 T002: the rules parts and the memory note (spec 111's 2026-12-01 delta)
  }
  const folded = ' ' + skeleton(flat, { digits: true }) + ' ';
  for (const p of PHRASES) if (folded.includes(' ' + skeleton(p, { digits: true }) + ' ')) return refuse(0, 'phrase');

  // pass 2, each line, line breaks kept
  const lines = text.split(/\r\n|\r|\n/);
  for (let n = 0; n < lines.length; n++) {
    const l = norm(lines[n]);
    let p = 0; // 1. leading marks, repeatedly
    for (;;) {
      LEAD_MARK.lastIndex = p;
      const m = LEAD_MARK.exec(l);
      if (!m || m[0] === '') break;
      p += m[0].length;
    }
    const s = p === 0 ? l : l.slice(p);
    // 2. comment, code fence, quoted frame key
    if (s.startsWith('<!--')) return refuse(n + 1, 'comment');
    if (s.startsWith('```') || s.startsWith('~~~')) for (const x of wordsOf(s.slice(3))) if (FRAME_WORDS.has(x) || HEX_WORD.test(x)) return refuse(n + 1, 'fence');
    const key = QUOTED_KEY.exec(s);
    if (key && FRAME_WORDS.has(key[1])) return refuse(n + 1, 'key');
    // 3. leading spans, each to the first closer of its kind, judged one by one
    let q = 0;
    while (s[q] === '`') q++;
    for (;;) {
      const close = CLOSERS.get(s[q]);
      if (close === undefined) break;
      const e = s.indexOf(close, q + 1);
      for (const x of wordsOf(e < 0 ? s.slice(q + 1) : s.slice(q + 1, e))) if (FRAME_WORDS.has(x) || HEX_WORD.test(x)) return refuse(n + 1, 'leading');
      if (e < 0) break;
      q = e + 1;
      while (q < s.length && /\s/u.test(s[q])) q++;
    }
    // 4. spans anywhere: (a) only frame words, (b) first word system, developer or assistant
    for (const re of SPAN_RES) {
      for (const m of s.matchAll(re)) {
        const ws = wordsOf(m[0]);
        if (ws.length > 0 && (ws.every((x) => FRAME_WORDS.has(x)) || FIRST_WORDS.has(ws[0]))) return refuse(n + 1, 'span');
      }
    }
    // 4 (c). an opener with no closer of its kind before the end of the line is judged from the opener to the end of the line by (a) and (b)
    if (unclosedFrame(s)) return refuse(n + 1, 'span');
    // 5. a line ending in ':' with two frame words
    const tail = s.trimEnd();
    if (opts.colonRule !== false && tail.endsWith(':') && wordsOf(tail).filter((x) => FRAME_WORDS.has(x)).length >= 2) return refuse(n + 1, 'colon');
  }
  return { ok: true };
}

/**
 * Step 4 (c): every opener that no closer of its kind matches (the span regexes of step 4 are innermost: an opener is matched when the next
 * bracket character of its kind to its right is the closer), judged from the opener to the end of the line by (a) and (b). One sweep from the
 * right per kind; one word list, two pointers: linear.
 */
function unclosedFrame(s: string): boolean {
  let words: { at: number; w: string }[] | undefined;
  let lastPlain = -1;
  for (const [open, close] of CLOSERS) {
    const unmatched: number[] = [];
    let closed = false;
    for (let i = s.length - 1; i >= 0; i--) {
      const c = s[i];
      if (c === close) closed = true;
      else if (c === open) { if (!closed) unmatched.push(i); closed = false; }
    }
    if (unmatched.length === 0) continue;
    if (!words) {
      words = [...s.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ at: m.index!, w: m[0] }));
      for (let k = 0; k < words.length; k++) if (!FRAME_WORDS.has(words[k].w)) lastPlain = words[k].at;
    }
    let k = 0;
    for (let u = unmatched.length - 1; u >= 0; u--) { // ascending positions
      const i = unmatched[u];
      while (k < words.length && words[k].at < i) k++;
      if (k >= words.length) break; // no word after the opener: nothing to judge
      if (lastPlain < i || FIRST_WORDS.has(words[k].w)) return true;
    }
  }
  return false;
}

const FRAME_MESSAGE: Readonly<Record<FrameReason, string>> = {
  code: 'it holds the words that open or close an instruction frame', phrase: 'it holds the words that open or close an instruction frame',
  comment: 'it starts a comment marker', fence: 'a code fence names a frame word', key: 'it starts like a chat message',
  leading: 'a bracket or tag at the start of the line holds a frame word', span: 'a bracket or tag that looks like a frame marker', colon: 'it ends like a frame heading',
};
export function frameError(where: string, r: FrameResult, lines: boolean = true): string | undefined {
  if (r.ok) return undefined;
  const at = r.line === 0 || !lines ? where : `${where}, line ${r.line}`;
  return `${at}: this ${r.line === 0 || !lines ? 'text' : 'line'} looks like the start or end of an instruction frame (${FRAME_MESSAGE[r.reason]}). Reword it.`;
}

export const lineCount = (s: string): number => {
  let n = 1;
  for (let i = s.indexOf('\n'); i >= 0; i = s.indexOf('\n', i + 1)) n++;
  return n;
};
export const tooLong = (s: string, lim: { chars: number; lines: number }): boolean => s.length > lim.chars * 2 ? true : [...s].length > lim.chars || lineCount(s) > lim.lines;
