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

/** The index of the parenthesis that closes the call opened at `open`, or -1. */
export function callEnd(src: string, open: number): number {
  const st: Array<{ m: 'code' | 'tpl' | "'" | '"'; p: number; b: number }> = [{ m: 'code', p: 1, b: 0 }];
  for (let i = open + 1; i < src.length; i++) {
    const c = src[i], top = st[st.length - 1];
    if (top.m === 'code') {
      if (c === '/' && src[i + 1] === '/') { const nl = src.indexOf('\n', i); if (nl < 0) return -1; i = nl; }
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
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { out.push(src.slice(start, i).trim()); start = i + 1; }
  }
  const last = src.slice(start, end).trim();
  if (last) out.push(last);
  return out;
}
