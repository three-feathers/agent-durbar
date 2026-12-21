/**
 * A fake of the Agent SDK's `query()` for `npm run test:prereview` (spec 103). It spends nothing and opens no network. It records what it
 * was given, plays the PreToolUse hook the way the real SDK would (so a test can try hostile tool calls), and answers from a script.
 */
import * as fs from 'fs';
import type { QueryFn } from '../prereview-run';

export interface FakeScript {
  /** replaces fields of the init message; `null` means no init at all */
  init?: Record<string, unknown> | null;
  /** tool calls the "model" tries; the hook's decision for each is recorded */
  toolCalls?: Array<{ tool_name: string; tool_input: unknown }>;
  /** replaces fields of the final result; or a ready result */
  result?: Record<string, unknown>;
  /** the structured answer */
  answer?: unknown;
  hang?: boolean;
  throws?: boolean;
  /** messages to send before the result */
  before?: any[];
  /** FR-522: replaces fields of what `initializationResult()` answers before the prompt (the real 0.3.346 shape by default) */
  initResult?: Record<string, unknown>;
  /** FR-522: replaces fields of what `reloadPlugins()` answers before the prompt */
  reload?: Record<string, unknown>;
  /** FR-522: an SDK without the two calls, or one whose calls fail */
  noControl?: boolean;
  controlThrows?: boolean;
  /** FR-522: the first pre-prompt call never answers */
  controlHangs?: boolean;
  /** FR-522: only the second pre-prompt call (`reloadPlugins`) never answers */
  reloadHangs?: boolean;
}
/**
 * `prompt` is the text the session was sent ('' while none), `sent` whether it was, and `events` the order of the pre-prompt calls and the
 * send (FR-522): the fake, like the real binary, sends `init` only after it has the prompt.
 */
export interface FakeRecord { calls: Array<{ prompt: string; sent?: boolean; events?: string[]; options: any; linkAtStart?: boolean }>; decisions: Array<{ tool: string; decision: string }> }

/**
 * What the real 0.3.346 binary answered before a prompt with the plugins switched off (probe 2026-12-21, loopback mock, fake key). `commands`
 * is left empty here: the real answer lists the built-in slash commands, and the bot does not check it (skills are checked at `init` only).
 */
export const realInitResult = (): Record<string, unknown> => ({ commands: [], agents: [{ name: 'claude' }, { name: 'general-purpose' }, { name: 'statusline-setup' }], output_style: 'default', available_output_styles: [], models: [], account: { tokenSource: 'none', apiKeySource: 'ANTHROPIC_API_KEY', apiProvider: 'firstParty' }, settings_applied: true });
export const realReload = (): Record<string, unknown> => ({ commands: [], agents: [{ name: 'claude' }, { name: 'general-purpose' }, { name: 'statusline-setup' }], plugins: [], mcpServers: [], error_count: 0, held: false });

export const goodAnswer = (extra: Record<string, unknown> = {}): unknown => ({ findings: [{ kind: 'reach', path: 'src/a.ts', line: 3, claim: 'misses the list view', evidence: 'src/b.ts:9 calls it', how_to_check: 'open the list view' }], not_checked: 'nothing ran', ...extra });
export const usage = (cost = 0.42, basis: string = 'list') => ({ total_cost_usd: cost, modelUsage: { 'claude-opus-5-5': { inputTokens: 1000, outputTokens: 200, cacheReadInputTokens: 5000, cacheCreationInputTokens: 3000, costUSD: cost, costBasis: basis } } });

export function fakeQuery(script: FakeScript | ((n: number) => FakeScript), rec: FakeRecord): QueryFn {
  let n = 0;
  return ({ prompt, options: opts }) => {
    const options: any = opts;
    const s = typeof script === 'function' ? script(n++) : script;
    let linkAtStart = false; try { linkAtStart = fs.readdirSync(options.cwd, { withFileTypes: true }).some((e) => e.isSymbolicLink()); } catch { /* no folder */ }
    const call: FakeRecord['calls'][number] = { prompt: '', sent: false, events: [], options, linkAtStart };
    rec.calls.push(call);
    const textOf = (m: any): string => typeof m === 'string' ? m : m && m.message && typeof m.message.content === 'string' ? m.message.content : JSON.stringify(m);
    const gen = (async function* () {
      if (s.throws) throw new Error('boom ghp_' + 'a'.repeat(36));
      // like the real binary: nothing before the first user message
      if (typeof prompt === 'string') { call.prompt = prompt; call.sent = true; call.events!.push('prompt'); }
      else {
        const first = await prompt[Symbol.asyncIterator]().next();
        if (first.done) return; // the stream ended unsent: the session ends with no message
        call.prompt = textOf(first.value); call.sent = true; call.events!.push('prompt');
      }
      if (s.init !== null) {
        yield { type: 'system', subtype: 'init', apiKeySource: 'ANTHROPIC_API_KEY', tools: ['Read', 'Grep', 'Glob', 'StructuredOutput'], mcp_servers: [], plugins: [], agents: [], permissionMode: 'dontAsk', cwd: options.cwd, model: options.model, ...(s.init ?? {}) };
      }
      if (s.hang) { await new Promise<void>((res) => { options.abortController.signal.addEventListener('abort', () => res()); }); return; }
      const hook = options.hooks && options.hooks.PreToolUse && options.hooks.PreToolUse[0].hooks[0];
      for (const c of s.toolCalls ?? []) {
        const out = await hook({ hook_event_name: 'PreToolUse', ...c, tool_use_id: 't' }, 't', { signal: options.abortController.signal });
        rec.decisions.push({ tool: c.tool_name, decision: out && out.hookSpecificOutput ? out.hookSpecificOutput.permissionDecision : 'none' });
      }
      for (const m of s.before ?? []) yield m;
      yield { type: 'result', subtype: 'success', is_error: false, num_turns: 4, stop_reason: 'end_turn', result: '', structured_output: s.answer === undefined ? goodAnswer() : s.answer, permission_denials: [], ...usage(), ...(s.result ?? {}) };
    })();
    if (s.noControl) return gen;
    const control = (name: string, answer: () => Record<string, unknown>) => async (arg?: unknown): Promise<any> => {
      call.events!.push(arg === undefined ? name : `${name}:${JSON.stringify(arg)}`);
      if (s.controlThrows) throw new Error('control failed');
      if (s.controlHangs || (s.reloadHangs && name === 'reloadPlugins')) await new Promise<void>(() => {}); // never settles; the caller's time limit must stop it
      return answer();
    };
    return Object.assign(gen, {
      initializationResult: control('initializationResult', () => ({ ...realInitResult(), ...(s.initResult ?? {}) })),
      reloadPlugins: control('reloadPlugins', () => ({ ...realReload(), ...(s.reload ?? {}) })),
    });
  };
}
