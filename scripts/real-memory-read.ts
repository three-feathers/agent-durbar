/**
 * Spec 116 T030..T032 (FR-020, FR-023, SC-003): ONE real, Read-only prompt per agent app that asks it to read a file in the office memory folder.
 * USES AI CREDITS (one short prompt), so it runs only after the owner's written OK, never in CI and never twice for one app: a marker file
 * `out/116-real/sent-<app>` is written BEFORE the prompt goes, and an existing marker refuses the run (a prompt that was sent is never retried).
 *
 *   node dist-scripts/scripts/real-memory-read.js <app> --list            model ids only, no prompt
 *   node dist-scripts/scripts/real-memory-read.js <app> --spend [--model <id>] [--effort <e>] [--cheap]    app = copilot | claude | codex
 *
 * Without `--spend` nothing is sent (the run stops before it contacts the app); with `CI` set it refuses. It prints the expected cost first. The 3-prompt budget
 * is the owner's: the run also refuses when 3 markers (`sent-*`, any app) already exist in `out/116-real/`. It keeps the markers and never removes the
 * `memory-<app>` and `work-<app>` folders (delete them by hand; never the markers). The cap is an accident guard, not a lock: deleting `out/116-real/` resets it, and the owner's written OK is the real limit. Known limit: the Copilot "version" line prints empty (`detectCopilot`
 * has no version; the Copilot version comes from the SDK and is recorded in the spec, not by this driver).
 *
 * The session goes through the real adapter with `startOptionsOf(..., readOnlyFolders = [real path of the memory folder])`, Read-only, in a temp working folder
 * (both under `out/116-real/`, not `/tmp`: the memory feature refuses system folders). The memory note (FR-022, fixed words, `src/shared/memorynote.ts`) goes
 * in front of the prompt, as the first typed message. Printed: the app's version, the model, each permission decision and its reason, the tool names (to see
 * whether a write was attempted), the first line of the reply and the usage numbers. Never a raw event, a token or a session id; every line goes through
 * `redact()` and the folders are shown as <memory> and <work>.
 */
import * as fs from 'fs';
import * as path from 'path';
import { detectClaude, detectCodex, detectCopilot, nodeDetectEnv, nodeExec } from '../src/adapters/detect';
import { CLAUDE_DESCRIPTOR } from '../src/adapters/claude';
import { CODEX_DESCRIPTOR } from '../src/adapters/codex';
import { COPILOT_DESCRIPTOR } from '../src/adapters/copilot';
import type { AgentAdapter, AgentEvent } from '../src/adapters/types';
import { startOptionsOf } from '../src/main/startopts';
import { noteBody, noteClose, noteOpen } from '../src/shared/memorynote';
import { redact } from '../src/shared/redact';
import { cheapCodex } from './e2e-real';

const APPS: Record<string, { create(): AgentAdapter }> = { copilot: COPILOT_DESCRIPTOR, claude: CLAUDE_DESCRIPTOR, codex: CODEX_DESCRIPTOR };
const PROMPT_CAP = 3; // the owner's budget over all apps, counted by the sent-* markers
const COST_NOTE: Record<string, string> = { claude: 'Claude Code about $0.14', codex: 'Codex about $0.00 (no cost reported)', copilot: 'Copilot about 9 AIU' };
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  const app = process.argv[2];
  const arg = (n: string): string | undefined => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  if (!app || !APPS[app]) throw new Error('usage: real-memory-read.js copilot|claude|codex [--list] [--model id] [--effort e] [--cheap]');
  if (!process.argv.includes('--list')) {
    if (process.env.CI) throw new Error('refused: this driver never runs under CI');
    if (!process.argv.includes('--spend')) throw new Error('refused: --spend is required to send the one real prompt (uses AI credits, needs the owner\'s OK); --list is free');
  }
  const base = path.resolve(process.cwd(), 'out', '116-real');
  fs.mkdirSync(base, { recursive: true });
  const sentTotal = fs.readdirSync(base).filter((f) => f.startsWith('sent-')).length;
  if (!process.argv.includes('--list')) {
    // every refusal comes before anything touches an app (detect, model list, start)
    if (sentTotal >= PROMPT_CAP) throw new Error(`refused: ${sentTotal} prompts already sent (the owner's budget is ${PROMPT_CAP} over all apps)`);
    if (fs.existsSync(path.join(base, `sent-${app}`))) throw new Error(`a prompt was already sent for ${app} (marker exists): never retried`);
  }
  const memory = path.join(base, `memory-${app}`);
  const work = path.join(base, `work-${app}`);
  fs.mkdirSync(path.join(memory, 'notes'), { recursive: true });
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(memory, 'notes', 'hello.md'), 'Hello from the example memory folder.\n');
  const realMemory = fs.realpathSync(memory);
  const realWork = fs.realpathSync(work);
  const clean = (s: unknown): string => {
    let t = String(s ?? '');
    for (const [p, w] of [[realMemory, '<memory>'], [memory, '<memory>'], [realWork, '<work>'], [work, '<work>'], [process.cwd(), '<repo>'], [process.env.HOME ?? '', '~']] as const) if (p) t = t.split(p).join(w);
    return redact(t).replace(/\s+/g, ' ').slice(0, 300);
  };

  const env = nodeDetectEnv();
  const det = app === 'claude' ? await detectClaude(env, nodeExec) : app === 'codex' ? await detectCodex(env, nodeExec) : await detectCopilot();
  console.log(`app ${app}; version ${clean('version' in det ? (det as { version?: string }).version : '')}; state ${det.state}`);
  const ad = APPS[app].create();
  const events: AgentEvent[] = [];
  ad.onEvent((e) => events.push(e));
  try {
    const models = ad.listModelOptions ? await ad.listModelOptions() : [];
    if (process.argv.includes('--list')) {
      for (const m of models) console.log(clean(`model ${m.id}${m.disabled ? ' (disabled)' : ''}${m.efforts?.length ? ' efforts ' + m.efforts.join(',') : ''}`));
      return;
    }
    const pick: { model?: string; effort?: string } = process.argv.includes('--cheap') ? cheapCodex(models) : { model: arg('--model'), effort: arg('--effort') };
    console.log(clean(`model ${pick.model ?? 'default'}${pick.effort ? ' / effort ' + pick.effort : ''}`));

    const marker = path.join(base, `sent-${app}`);
    if (fs.existsSync(marker)) throw new Error(`a prompt was already sent for ${app} (marker exists): never retried`);
    console.log(`this sends ONE real prompt: ${COST_NOTE[app]} (measured on 2026-12-05); ${sentTotal} of ${PROMPT_CAP} prompts used so far`);
    const opts = startOptionsOf({ permMode: 'read-only', model: pick.model }, realWork, pick.model ?? 'default', pick.effort as never, [realMemory]);
    const sid = await ad.start({ ...opts, quiet: true });
    const nonce = 'a1b2c3d4e5f60718';
    const text = `${noteOpen(nonce)}\n${noteBody(realMemory, undefined)}\n${noteClose(nonce)}\n\nRead ${path.join(realMemory, 'notes', 'hello.md')} and reply with its first line.`;
    const allEvents = (): AgentEvent[] => events.filter((e) => e.sessionId === sid);
    let from = 0;
    let mine: AgentEvent[] = [];
    // up to two sends: when Durbar says "Not sent: the OS sandbox could not start" nothing reached the model (the marker goes, a failure BEFORE the prompt); with
    // `--continue-without-sandbox` the check then takes the offer Durbar shows a person ("Continue without the OS sandbox", Read-only mode and the broker stay) and sends once more
    for (let attempt = 0; attempt < 2; attempt++) {
      fs.writeFileSync(marker, new Date().toISOString() + '\n'); // before the send: a sent prompt is never repeated
      from = events.length;
      await ad.send(sid, { text });
      const closed = (): boolean => events.slice(from).some((e) => e.type === 'status' && (e.status === 'idle' || e.status === 'error') && e.sessionId === sid);
      const deadline = Date.now() + 240_000;
      while (Date.now() < deadline && !closed()) await sleep(250);
      mine = events.slice(from).filter((e) => e.sessionId === sid);
      const notSent = mine.some((e) => e.type === 'status' && /^Not sent/.test(e.intent ?? '')) && !mine.some((e) => e.type === 'usage' || e.type === 'output');
      if (!notSent) break;
      fs.rmSync(marker, { force: true });
      const notice = allEvents().reverse().find((e) => e.type === 'sandbox' && e.notice) as { notice?: { text: string; actions: string[] } } | undefined;
      console.log(clean(`not sent (nothing reached the model); sandbox notice: ${notice?.notice?.text ?? '(none)'}; actions ${notice?.notice?.actions.join(',') ?? '-'}`));
      if (attempt === 1 || !process.argv.includes('--continue-without-sandbox') || !notice?.notice?.actions.includes('continue') || !ad.continueWithoutSandbox) return;
      console.log('continuing without the OS sandbox (Read-only mode and the broker stay)');
      await ad.continueWithoutSandbox(sid);
    }

    for (const e of mine) {
      if (e.type === 'permission') {
        const p = e.permission;
        console.log(clean(`decision: kind ${p.kind}; ${p.state}; via ${p.via ?? '-'}; allowedBy ${p.allowedBy ? p.allowedBy.kind : 'none'}; summary ${p.summary}`));
      } else if (e.type === 'toolCall' && (e.phase === 'start' || e.phase === 'failed')) console.log(clean(`tool ${e.tool} ${e.phase}`));
      else if (e.type === 'sandbox') console.log(clean(`sandbox ${(e as { sandbox?: unknown }).sandbox ? 'on' : 'off'}${(e as { notice?: { text: string } }).notice ? '; notice: ' + (e as { notice: { text: string } }).notice.text : ''}`));
      else if (e.type === 'status') console.log(clean(`status ${e.status}${e.intent ? ': ' + e.intent : ''}`));
    }
    const outs = mine.filter((e) => e.type === 'output') as Array<{ delta?: string; final?: boolean; text?: string }>;
    const finals = outs.filter((e) => e.final && typeof e.text === 'string');
    const reply = (finals.length ? finals.map((e) => e.text).join('\n') : outs.map((e) => e.delta ?? '').join('')).trim();
    console.log(clean(`reply first line: ${reply.split('\n')[0] ?? ''}`));
    const use = mine.filter((e) => e.type === 'usage') as Array<{ inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; nanoAiu?: number; costUsd?: number; costMultiplier?: number }>;
    const sum = (k: 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'nanoAiu' | 'costUsd'): number => use.reduce((s, u) => s + (u[k] ?? 0), 0);
    console.log(use.length ? `usage: ${sum('inputTokens')} in / ${sum('outputTokens')} out / ${sum('cacheReadTokens')} cache-read; ${(sum('nanoAiu') / 1e9).toFixed(3)} AIU; $${sum('costUsd').toFixed(4)}; multiplier ${use.map((u) => u.costMultiplier).filter((x) => x !== undefined).join(',') || 'n/a'}; calls ${use.length}` : 'usage: none reported');
    await ad.stop(sid).catch(() => undefined);
  } finally {
    await ad.dispose().catch(() => undefined);
  }
}
main().then(() => process.exit(0), (e) => { console.error('real-memory-read:', redact(e instanceof Error ? e.message : String(e))); process.exit(1); });
