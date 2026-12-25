/**
 * Spec 069 FR-032: `agents:mcpTools(id, name)`, the tools of one MCP server of a running session for the expanded row. Pure (no Electron):
 * a known agent, a valid server name, an adapter with `listMcpTools`, a running session; at most 500 tools, names cut at 128 characters,
 * each description reduced to its first line and cut at 200 characters; 10 s at most. Spec 120 T560 slice 4 (FR-441, FR-449): names, descriptions and the
 * error as the MCP server sent them, no mask, made the form the window shows (`shownText`), with the session's held values `••••••`.
 */
import type { OrgVerdict } from '../shared/orgpolicy';
import type { AdapterRouter } from '../adapters/router';
import type { AgentInfo, McpToolsResult } from '../shared/api';
import { HIDDEN_CHARS, cut } from '../shared/redact';
import { MCP_ERROR_MAX_CHARS } from './mcpmask';
import { HELD_MARK, HELD_UNCHECKED_NEUTRAL, NEVER_SECRET, hideHeld, looksCut, shownForms } from './heldvalues';
import { rendererScript } from './convsearch';
import { failText } from './ipcerror';
import { ShownError } from '../shared/shownerror';

export const MCP_TOOLS_MAX = 500;
export const MCP_TOOL_NAME_MAX = 128;
export const MCP_TOOL_DESC_MAX = 200;
export const MCP_TOOLS_TIMEOUT_MS = 10_000;
/**
 * Spec 120 T560 slice 4 (Paco's reviews of PR 2415): how much of each text is read, from a description's first non-blank character, a name's or an error's start.
 * Only the first line (200), the name (128) and the error (300) are shown; a read this long holds them and a held value that runs past them (with junk), and a text
 * longer than its read is a cut text (a value's start at its end is hidden). The cost of a list is then bounded: 500 tools read at most 500 x (4,096 + 1,024) characters.
 */
export const MCP_DESC_READ = 4096;
export const MCP_NAME_READ = 1024;
export const MCP_ERROR_READ = 4096;

export interface McpToolsDeps {
  agents: Map<string, AgentInfo>;
  router: Pick<AdapterRouter, 'forAgent'>;
  secrets(agentId: string): readonly string[];
  timeoutMs?: number;
  /** Spec 076 FR-202 (issue #602): why the agent app's own organization policy blocks this tool, or undefined. */
  orgTool?(agentId: string, server: string, tool: string): Promise<OrgVerdict | undefined>;
  /** Where `rendererScript` finds `../renderer/mdplain.js` (tests: the source tree); the built tree by default. */
  baseDir?: string;
}

/** The window's own marker (`mdplain.js`, through `rendererScript`: one definition, as slices 1 and 2). */
export interface MdPlainApi {
  markHidden(t: unknown): string;
  stripTerminal(t: unknown): string;
  /** the terminal sequences, one definition */
  TERMINAL: RegExp;
  hasShared?(): boolean;
}
const HIDDEN_ONE = new RegExp(`(?:${HIDDEN_CHARS.source})`, 'uy');
const HIDDEN_ANY = new RegExp(`(?:${HIDDEN_CHARS.source})|[\\u0000-\\u001f\\u007f-\\u009f]`, 'u');
const CONTROL_ONE = /[\u0000-\u001f\u007f-\u009f]/y;
const INTRO_ONE = /\x1b[[\]PX^_]/y;
const TRUNCATED_END = /⟦[^⟧]*(?= \[truncated\]$)/;
/** The work the split searches of ONE call (a whole tool list, or one error) may do together (steps, shared by every name and description); once it is spent, every
 *  later text with any control or hidden character counts as holding a value and is hidden whole (fail closed); a plain text needs no search and is still shown. */
export const SPLIT_STEPS_MAX = 1_000_000;
/** One call's budget, shared by its texts. */
export interface SplitBudget { left: number }
export const newSplitBudget = (): SplitBudget => ({ left: SPLIT_STEPS_MAX });
/** Test only (spec 120 T560 slice 4): the steps spent and the characters read, counted (never timed), since the last reset. */
export const splitWork = { steps: 0, read: 0 };

/**
 * The lengths of the "junk" tokens that start at `i`: what the window drops or shows as a mark between two characters of a value, so a reader still reads the value:
 * one control character (TAB, CR, LF, ESC, a C1), one hidden character (zero-width, bidi, BOM: the shared `HIDDEN_CHARS`), an ESC with a sequence introducer (`\x1b[`
 * before digits: the CSI would eat the digits) and a whole terminal sequence (`TERMINAL`).
 */
function junkAt(t: string, i: number, term: RegExp): number[] {
  const out: number[] = [];
  CONTROL_ONE.lastIndex = i; if (CONTROL_ONE.test(t)) out.push(1);
  HIDDEN_ONE.lastIndex = i; const h = HIDDEN_ONE.exec(t); if (h) out.push(h[0].length);
  INTRO_ONE.lastIndex = i; if (INTRO_ONE.test(t)) out.push(2);
  term.lastIndex = i; const m = term.exec(t); if (m && m[0].length) out.push(m[0].length);
  return out;
}

/**
 * Spec 120 T560 slice 4 (Paco's review of PR 2415, FR-449): whether `t` holds a held value with junk between its characters (any mix of `junkAt` tokens, each choice
 * tried: a lone ESC alone, `\x1b[` with its introducer, a whole sequence), so it reads as the value once the window drops or marks the junk. `words` are the values with
 * their own control and hidden characters deleted, 4+ characters. Linear per start and value; the steps come out of the call's shared `budget`, and when it runs out
 * the answer is yes (fail closed). `cutEnd`: the text is a cut read, so a match of 4+ characters still open at its end counts too (a value's start before the cut).
 */
export function splitHeld(t: string, words: readonly string[], terminal: RegExp, budget: SplitBudget, cutEnd = false): boolean {
  if (!HIDDEN_ANY.test(t)) return false; // no junk at all: the exact hides already ran
  if (budget.left <= 0) return true; // the call's budget is spent: hidden whole
  const term = new RegExp(terminal.source, 'y');
  const spend = (k: number): boolean => { splitWork.steps += k; budget.left -= k; return budget.left < 0; };
  for (const w of words) {
    for (let from = t.indexOf(w[0]); from >= 0; from = t.indexOf(w[0], from + 1)) {
      let states = new Set<number>([from]);
      for (let j = 0; j < w.length && states.size; j++) {
        if (j > 0) {
          const stack = [...states];
          while (stack.length) {
            const p = stack.pop() as number;
            for (const k of junkAt(t, p, term)) if (!states.has(p + k)) { states.add(p + k); stack.push(p + k); }
            if (spend(1)) return true;
          }
          if (cutEnd && j >= 4 && states.has(t.length)) return true; // the value runs past the cut read
        }
        const next = new Set<number>();
        for (const p of states) if (t[p] === w[j]) next.add(p + 1);
        if (spend(states.size)) return true;
        states = next;
        if (cutEnd && j + 1 >= 4 && j + 1 < w.length && states.has(t.length)) return true; // the value runs past the cut read
      }
      if (states.size) return true;
    }
  }
  return false;
}

/**
 * Spec 120 T560 slice 4 (FR-441, FR-449; reviews of PR 2415): a server's text as the window shows it, at most `max` characters. The order of slices 1 and 2: hide the
 * held values in the text as sent; make the shown form (terminal sequences out with the one `TERMINAL` of `mdplain.js`, as the window's `clearShown` does, then each hidden
 * character as its mark); hide again by each value as sent and as shown (`shownForms`). A tool NAME keeps its terminal sequences as marks (`keepTerminal`): it is also the
 * tool's identity for the off switch, so `del\x1b[0mete` must not become the other tool `delete` (the window's `toolName` then finds no escape left to drop). Then a check
 * (`splitHeld`): if the text as sent still holds a held value with control, hidden or escape characters between its characters, in any way the window could drop or mark
 * them, the whole text is `••••••` (slices 1 and 2 accept a value in pieces with marks as not the value; here the old mask hid such a token-shaped value, so this list
 * keeps it hidden). Hide before the cut (a value across it leaves no head); a mark the cut splits is dropped whole. Throws when the marker has no shared list of hidden
 * characters (the caller fails closed).
 */
export function shownText(md: MdPlainApi, text: string, values: readonly string[], max: number, read: number, budget: SplitBudget, keepTerminal = false): string {
  if (typeof md.hasShared === 'function' && !md.hasShared()) throw new Error('no shared hidden-character list');
  const view = (t: string): string => md.markHidden(keepTerminal ? t : md.stripTerminal(t));
  const raw = text.slice(0, read); // at most `read` characters (a longer text is a cut read)
  splitWork.read += raw.length;
  const cutTail = text.length > raw.length;
  const cutRaw = cutTail || looksCut(raw);
  const asSent = hideHeld(raw, values);
  let out = hideHeld(view(asSent), shownForms(values, view), { cut: cutRaw });
  const words = [...new Set(values.map((v) => String(v).replace(new RegExp(HIDDEN_ANY.source, 'gu'), '')))].filter((w) => w.length >= 4 && !NEVER_SECRET.test(w));
  if (splitHeld(asSent, words, md.TERMINAL, budget, cutTail)) out = HELD_MARK;
  return cut(out, max).replace(TRUNCATED_END, '');
}


export async function mcpToolsOp(d: McpToolsDeps, id: unknown, name: unknown): Promise<McpToolsResult> {
  const a = typeof id === 'string' ? d.agents.get(id) : undefined;
  if (!a || typeof name !== 'string' || !name || name.length > 64) return { ok: false, error: 'Unknown agent or server.' };
  const ad = d.router.forAgent(a.id);
  if (!ad) return { ok: false, error: 'Unknown agent or server.' };
  if (typeof ad.listMcpTools !== 'function') return { ok: false, error: `${ad.displayName} cannot list a server's tools.` };
  if (!ad.isLive(a.id)) return { ok: false, notRunning: true, error: 'Start the session to see its tools.' };
  const secrets = d.secrets(a.id);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const list = await Promise.race([
      ad.listMcpTools(a.id, name),
      new Promise<never>((_r, reject) => {
        timer = setTimeout(() => reject(new ShownError('The server did not answer in time.')), d.timeoutMs ?? MCP_TOOLS_TIMEOUT_MS);
      }),
    ]);
    const all = Array.isArray(list) ? list : [];
    const org = await Promise.all(all.slice(0, MCP_TOOLS_MAX).map((t) => d.orgTool?.(a.id, name, String(t.name)))); // on the tool's own name, before the hide and the cut
    const md = rendererScript<MdPlainApi>('mdplain.js', d.baseDir);
    const budget = newSplitBudget(); // one budget for the whole list (Paco's review of PR 2415: per text, 500 tools could hold main for minutes)
    const tools = all.slice(0, MCP_TOOLS_MAX).map((t, i) => {
      // the description from its first non-blank character, `MCP_DESC_READ` characters, is shown (held values hidden, read back) BEFORE its first line is taken: the first
      // line is a cut, and a value across a line break would leave its head on it (Paco's review of PR 2415); a longer text is a cut read
      const whole = typeof t.description === 'string' ? shownText(md, t.description.slice(Math.max(0, t.description.search(/\S/))), secrets, Infinity, MCP_DESC_READ, budget) : undefined;
      const first = whole === undefined ? undefined : whole.split(/\r?\n/).find((l) => l.trim());
      const desc = first === undefined ? undefined : cut(first.trim(), MCP_TOOL_DESC_MAX).replace(TRUNCATED_END, '');
      const v = org[i];
      return { name: shownText(md, String(t.name), secrets, MCP_TOOL_NAME_MAX, MCP_NAME_READ, budget, true), ...(desc ? { description: desc } : {}), ...(v?.refuse ? { orgBlocked: v.why } : v ? { orgDoubt: v.why } : {}) };
    });
    return { ok: true, tools, total: all.length };
  } catch (err) {
    let error: string;
    try {
      error = shownText(rendererScript<MdPlainApi>('mdplain.js', d.baseDir), failText(err, 'mcp tools'), secrets, MCP_ERROR_MAX_CHARS, MCP_ERROR_READ, newSplitBudget()); // failText's own masks stay until its slice
    } catch {
      error = HELD_UNCHECKED_NEUTRAL; // the marker or the held values could not be read: no text
    }
    return { ok: false, error: error.trim() ? error : 'Could not list the tools.' }; // an empty or blank text says what failed

  } finally {
    if (timer) clearTimeout(timer);
  }
}
