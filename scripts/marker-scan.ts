/**
 * Spec 120 FR-444, FR-445: the source scan the marker tests share (`test:marker-adapters` for the adapters' debug calls, `test:marker-logs`
 * for every console and stderr call in `src/main`, `src/adapters` and `src/shared`). It reads a call whole, across lines, and refuses
 * the shapes that put an agent app's or an error's text into a log line. It knows shapes, not where a value came from (spec 120 note).
 */

/** Shapes a log call must not hold: an error's text, a stderr tail, a text field, the prompt, a whole value serialized. */
export const CALL_TEXT = /\.message\b|\.stack\b|\[['"](?:message|stack)['"]\]|\bstderrTail\b(?!\.length)|\btail\b(?!\.length)|\bprompt=|\.reason\b|dropped\.join|String\(\s*(?:e|ex|err|error)\s*\)|\$\{\s*(?:e|ex|err|error)\s*\}|\+\s*(?:e|ex|err|error)\b|\.toString\(\)|\.cause\b|\binspect\(|\.text\b(?!\.length)|JSON\.stringify\(/;

/** A bare caught error as one whole argument (Node prints its message and stack), or a spread of unknown values. */
export const BARE_ARG = /^(?:\.\.\.\s*)?(?:e|ex|err|error)$|^\.\.\.\s*\w+$/;
/** A caught error handed whole to a function other than `errorFacts` (`redact(err)`, `String(e)`), inside any argument. */
export const WRAPPED_ERR = /(?<!errorFacts)\(\s*(?:e|ex|err|error)\s*[,)]/;

/**
 * When a `/` at `i` (in code, not `//` or `/*`) starts a regular expression literal, the index of its closing `/`; else -1. A `/` starts
 * one when the code before it cannot end a value (an operator, an opening bracket, a comma, the start, or `return`/`typeof`-like words);
 * after a name, a number, `)` or `]` it is a division. Inside, `\` escapes the next character and `[...]` may hold a `/`.
 */
export function regexEnd(src: string, i: number): number {
  let k = i - 1;
  while (k >= 0 && /\s/.test(src[k])) k--;
  const prev = k < 0 ? '' : src[k];
  const word = /(?:^|[^\w$])(return|typeof|case|in|of|void|delete|throw|new|else|do|yield|await)$/.test(src.slice(Math.max(0, k - 10), k + 1));
  if (prev && !'([{,;:=!&|?+-*%<>~^'.includes(prev) && !word) return -1;
  let cls = false;
  for (let j = i + 1; j < src.length; j++) {
    const d = src[j];
    if (d === '\\') { j++; continue; }
    if (d === '\n') return -1;
    if (cls) { if (d === ']') cls = false; }
    else if (d === '[') cls = true;
    else if (d === '/') return j;
  }
  return -1;
}

/** The index of the parenthesis that closes the call opened at `open`, or -1. */
export function callEnd(src: string, open: number): number {
  const st: Array<{ m: 'code' | 'tpl' | "'" | '"'; p: number; b: number }> = [{ m: 'code', p: 1, b: 0 }];
  for (let i = open + 1; i < src.length; i++) {
    const c = src[i], top = st[st.length - 1];
    if (top.m === 'code') {
      if (c === '\\') i++;
      else if (c === '/' && src[i + 1] !== '/' && src[i + 1] !== '*' && regexEnd(src, i) > 0) i = regexEnd(src, i);
      else if (c === '/' && src[i + 1] === '/') { const nl = src.indexOf('\n', i); if (nl < 0) return -1; i = nl; }
      else if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) return -1; i = e + 1; }
      else if (c === "'" || c === '"') st.push({ m: c, p: 0, b: 0 });
      else if (c === '`') st.push({ m: 'tpl', p: 0, b: 0 });
      else if (c === '(') top.p++;
      else if (c === ')') { top.p--; if (top.p === 0 && st.length === 1) return i; }
      else if (c === '{') top.b++;
      else if (c === '}') { if (top.b === 0 && st.length > 1) st.pop(); else top.b--; }
    } else if (top.m === 'tpl') {
      if (c === '\\') i++;
      else if (c === '`') st.pop();
      else if (c === '$' && src[i + 1] === '{') { st.push({ m: 'code', p: 0, b: 0 }); i++; }
    } else if (c === '\\') i++;
    else if (c === top.m) st.pop();
  }
  return -1;
}

/** The top-level arguments of the call whose `(` is at `open` and `)` at `end`, trimmed. */
export function callArgs(src: string, open: number, end: number): string[] {
  const out: string[] = [];
  let depth = 0, start = open + 1, quote = '';
  for (let i = open + 1; i < end; i++) {
    const c = src[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if (c === '\\') { i++; continue; }
    if (c === '/' && src[i + 1] !== '/' && src[i + 1] !== '*') { const r = regexEnd(src, i); if (r > 0) { i = r; continue; } } // a regex literal, as callEnd reads it
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { out.push(src.slice(start, i).trim()); start = i + 1; }
  }
  const last = src.slice(start, end).trim();
  if (last) out.push(last);
  return out;
}

/** `src` with every comment blanked to spaces (line breaks kept, so offsets and line numbers hold); strings, template literals and regular
 * expression literals are read as code, so a `//` inside one is not a comment (review of #2333). Shared by `test:marker-logs` and `test:marker-stores`. */
export function withoutComments(src: string): string {
  const out = src.split('');
  let mode: 'code' | 'line' | 'block' | "'" | '"' | '`' = 'code';
  const tpl: number[] = []; // brace depth inside each ${ } of the template literals around the current position
  for (let i = 0; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (mode === 'line') { if (c === '\n') mode = 'code'; else out[i] = ' '; continue; }
    if (mode === 'block') { if (c === '*' && n === '/') { out[i] = out[i + 1] = ' '; i++; mode = 'code'; } else if (c !== '\n') out[i] = ' '; continue; }
    if (mode === "'" || mode === '"') { if (c === '\\') i++; else if (c === mode) mode = 'code'; continue; }
    if (mode === '`') { if (c === '\\') i++; else if (c === '`') mode = 'code'; else if (c === '$' && n === '{') { tpl.push(0); mode = 'code'; i++; } continue; }
    if (c === '\\') { i++; continue; } // an escaped character in code (never the start of a comment)
    if (c === '/' && n !== '/' && n !== '*') { const r = regexEnd(src, i); if (r > 0) { i = r; continue; } } // a regex literal: its `//`, quotes and backticks are not code
    if (c === '/' && n === '/') { out[i] = out[i + 1] = ' '; i++; mode = 'line'; }
    else if (c === '/' && n === '*') { out[i] = out[i + 1] = ' '; i++; mode = 'block'; }
    else if (c === "'" || c === '"' || c === '`') mode = c;
    else if (tpl.length && c === '{') tpl[tpl.length - 1]++;
    else if (tpl.length && c === '}') { if (tpl[tpl.length - 1] === 0) { tpl.pop(); mode = '`'; } else tpl[tpl.length - 1]--; }
  }
  return out.join('');
}
