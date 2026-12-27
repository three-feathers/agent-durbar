/**
 * Spec 019 FR-021, FR-022, spec 058 FR-067; spec 120 T560 slice 5 (FR-441, FR-449): an MCP server's error and a tool card's text leave main as sent, with only the
 * exact held values `••••••` (the mask of token shapes, URLs, flags and home paths is gone: `test:mcp-as-sent` pins that). This file keeps the held value, the cuts after the
 * hide, the same-object rules, the wiring and the linear shape.
 */
import './mcpshown-base';
import * as assert from 'assert';
import { MCP_CARD_MAX_CHARS, MCP_ERROR_MAX_CHARS, hideMcpEvent, hideMcpHistory, shownError } from '../src/main/mcpshown';
import { HELD_MARK, mcpSecretValues } from '../src/main/heldvalues';
import type { AgentEvent } from '../src/adapters/types';
import * as fs from 'fs';
import * as path from 'path';
import { assertLinearShape } from './redact-growth-lib';

const GH = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const SESSION = 'zq-hunter2-session-value';
const BEARER = 'Bearer abcdef1234567890XYZ';
const maskMcpEvent = <E extends AgentEvent>(e: E, v: readonly string[] = []): E => hideMcpEvent(e, () => v);

// a held value is hidden, the words around it are as sent; token shapes, URL keys, flags that are not held are as sent
{
  for (const t of [`401 from server, header Authorization: ${BEARER}`, `clone failed with token ${GH}`, 'GET https://api.example.com/mcp?key=sekretvalue99&x=1 failed', 'spawn failed: node server.js --token supersecretvalue1']) assert.strictEqual(shownError(t, [SESSION]), t, `as sent: ${t}`);
  assert.strictEqual(shownError(`env had ${SESSION} in it`, [SESSION]), `env had ${HELD_MARK} in it`);
}

// a normal error is unchanged; undefined stays undefined
assert.strictEqual(shownError('Connection refused (ECONNREFUSED 127.0.0.1:3000)', []), 'Connection refused (ECONNREFUSED 127.0.0.1:3000)');
assert.strictEqual(shownError(undefined, []), undefined);

// hidden before the cut: a held value straddling the cap leaves no prefix
{
  const text = 'x '.repeat(147) + 'token=' + SESSION + ' tail';
  const out = shownError(text, [SESSION]) as string;
  assert.ok(!out.includes('zq-h'), `no prefix of the straddling value: ${out.slice(-40)}`);
  assert.ok(out.length <= MCP_ERROR_MAX_CHARS + 20, 'cut to about 300');
  const long = shownError('word '.repeat(400), []) as string;
  assert.ok(long.length <= MCP_ERROR_MAX_CHARS + 20, 'long text is cut');
}

// session values come from env and headers of the extras; short ones are skipped
{
  const v = mcpSecretValues({ a: { type: 'stdio', env: { K: SESSION, S: 'ab' } }, b: { type: 'http', headers: { H: 'longer-header-secret' } } });
  assert.deepStrictEqual(v, ['longer-header-secret', SESSION].sort((x, y) => y.length - x.length));
  assert.deepStrictEqual(mcpSecretValues(undefined), []);
}

// FR-022: one hidden copy of the event for every outward path (window, DURBAR_LOG sink)
{
  const ev = { type: 'mcp', sessionId: 's1', timestamp: 1, servers: [{ name: 'x', status: 'failed', error: `401 header X-Api-Key: ${SESSION}` }, { name: 'y', status: 'connected' }] } as unknown as AgentEvent;
  const out = maskMcpEvent(ev, [SESSION]);
  assert.ok(!JSON.stringify(out).includes(SESSION), 'the held value is hidden in the event copy');
  assert.ok(JSON.stringify(ev).includes(SESSION), 'the original event is not changed (main keeps the raw state)');
  assert.strictEqual((out as { servers: { error?: string }[] }).servers[1].error, undefined);
  const other = { type: 'status', sessionId: 's1', timestamp: 1, status: 'idle' } as unknown as AgentEvent;
  assert.strictEqual(maskMcpEvent(other, [SESSION]), other, 'other events pass through as the same object');
}
// FR-022 wiring: both outward paths in main.ts send the hidden copy, never the raw event (spec 087: `toWindowEvent(e, outward)` applies outward() first)
{
  const main = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.ts'), 'utf8');
  const sends = main.split(/\r?\n/).filter((l) => l.includes('router.onEvent') && l.includes("'agent:event'"));
  assert.ok(sends.length >= 1 && sends.every((x) => x.includes('outward(') || x.includes('toWindowEvent(e, outward)')), `agent:event to the window goes through outward(): ${sends.join(' | ')}`);
  const sink = main.match(/\blog\.event\([^\n]*/g) ?? [];
  assert.ok(sink.length === 1 && sink[0].startsWith('log.event(outward('), `the DURBAR_LOG sink writes outward(e): ${sink.join(' | ')}`);
}
// spec 058 FR-067: a failed MCP tool card shows its text as sent (no 300-character cut), the held value hidden, the 50,000 cut after the hide
{
  const HDR = 'hdr-secret-value-77';
  const card = (over: Record<string, unknown>): AgentEvent => ({ type: 'toolCall', sessionId: 's1', timestamp: 1, callId: 'c1', tool: 'srv-search', phase: 'failed', mcpServer: 'srv', mcpTool: 'search', ...over }) as unknown as AgentEvent;
  const long = 'detail line. '.repeat(60); // 780 characters
  const tail = `X-Api-Key: ${HDR} token ${GH} GET https://api.example.com/mcp?key=sekretvalue99&x=1`;
  const out = maskMcpEvent(card({ output: long + tail }), [HDR]) as unknown as { output: string };
  assert.strictEqual(out.output, long + tail.replace(HDR, HELD_MARK), 'card output as sent, only the held value hidden');
  // only an MCP call after its start
  for (const e of [card({ mcpServer: undefined, output: HDR }), card({ output: undefined }), card({ phase: 'start', output: HDR })]) assert.strictEqual(maskMcpEvent(e, [HDR]), e, 'other tool events pass through as the same object');
  // a streaming update of an MCP tool is shown too, a token shape that is not held as sent
  const upd = maskMcpEvent(card({ phase: 'update', output: `got ${GH}` }), []) as unknown as { output: string };
  assert.strictEqual(upd.output, `got ${GH}`, 'update output as sent');
  // 1 MB of text: read to the card limit and a little more, so it stays fast
  {
    const bigText = '?a=&'.repeat(250_000);
    const big = maskMcpEvent(card({ output: bigText }), [HDR]) as unknown as { output: string };
    assertLinearShape('MCP card output', (x) => void maskMcpEvent(card({ output: x }), [HDR]), (n) => '?a=&'.repeat(Math.ceil(n / 4)));
    assert.ok(big.output.length <= MCP_CARD_MAX_CHARS + 20, 'cut to the card limit');
    const sec = maskMcpEvent(card({ output: 'w '.repeat(30_000) + 'k=' + HDR + ' ' + GH }), [HDR]) as unknown as { output: string };
    assert.ok(!sec.output.includes(HDR), 'a held value past the cut leaves nothing');
  }
  // a held value with non-token characters that straddles the cut leaves no head
  {
    const PW = 'hunter2!Secret#Part2,End';
    const txt = 'w '.repeat((MCP_CARD_MAX_CHARS - 15) / 2) + PW + ' tail ' + 'z '.repeat(100);
    const o = (maskMcpEvent(card({ output: txt }), [PW]) as unknown as { output: string }).output;
    for (let n = 4; n <= PW.length; n++) assert.ok(!o.includes(PW.slice(0, n)), `no ${n}-character prefix of the straddling value remains`);
  }
  // review on #466 (Vikram): a completed MCP card is hidden too, not only failed/updating ones
  { const c = maskMcpEvent(card({ phase: 'complete', output: 'x ' + HDR + ' y' }), [HDR]) as { output?: string }; assert.strictEqual(c.output, `x ${HELD_MARK} y`, 'completed MCP card output'); }
  // replayed history: failed tool output is hidden, the rest is the same object
  {
    const ok = { type: 'tool' as const, callId: 'a', tool: 't', label: 'l', output: HDR, failed: false };
    const bad = { type: 'tool' as const, callId: 'b', tool: 't', label: 'l', output: `401 ${HDR} ${GH}`, failed: true };
    const txt = { type: 'output' as const, text: HDR };
    const h = hideMcpHistory({ items: [ok, bad, txt], total: 3, truncated: false }, [HDR]);
    assert.strictEqual(h.items[0], ok); assert.strictEqual(h.items[2], txt);
    assert.strictEqual((h.items[1] as { output: string }).output, `401 ${HELD_MARK} ${GH}`, 'failed history output');
    assert.ok(h.total === 3 && h.truncated === false);
  }
  // wiring: both resume replies send hidden history
  for (const f of ['agents.ts', 'previous.ts']) {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'ipc', f), 'utf8');
    assert.ok(/history = maskHistory\(.*historyOf\(/.test(src), `${f}: history goes through maskHistory`);
  }
  // wiring: outward() composes the arguments' step, then the MCP step with the held reader (never the vault: no prompt), then the status and subagent step
  const main = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.ts'), 'utf8');
  const line = main.split(/\r?\n/).find((l) => l.startsWith('const outward = ')) ?? '';
  assert.ok(line.includes('hideMcpEvent(maskEventArgs(e,') && line.includes('e.args !== undefined ? mcp.maskValuesFor(e.sessionId) : [], toolArgsMasker), (id) => held.ofMcp(id)), (id) => held.of(id), (id) => held.ofError(id))'), `outward() composes the args step, hideMcpEvent and hideHeldInEvent: ${line}`);
  assert.ok(/^const toolArgsMasker = createToolArgsMasker\(\);$/m.test(main), "outward() masks arguments with main's one cached masker");
  // review round 1: the reader gets the values the starts sent, the store's revision, the start epoch and the lock check; a start notes what the folder's `.mcp.json` sends
  const heldLine = main.split(/\r?\n/).find((l) => l.startsWith('const held = ')) ?? '';
  assert.strictEqual(heldLine, 'const held = heldReaderFor({ agents, store: () => mcpStore, mcp });', 'main builds the held reader with the function test:mcp-as-sent drives');
  assert.ok(main.includes("  codexEntries: () => globalLists.allEntryValues('codex'),"), "main gives Codex's own entries to the held values");
  assert.ok(main.includes('globalFor: (id, app) => (mcpStore ? sessionGlobalFor(app ?? appIdOf(id),'), "a new session's start reads its app's user list too");
  assert.ok(main.includes('mcp.optionsFor(a.id, { agent: a, sessionId: resumeSessionId, app:'), 'every start says its folder, a new session too');
  assert.ok(main.includes('appId, new Set(Object.keys(base.mcpServers)));'), "a folder extra wins over an accepted .mcp.json server of the same name: its names are taken");
  assert.ok(main.includes('mcp.noteStarted(id, draft)'), 'a new session files what its first start sent under the id it was given (issue #2423)');
  assert.ok(main.includes('mcp.noteFolderSetup(a, appId, fs61.mcpServers)'), "a start notes the folder's accepted .mcp.json servers");
  assert.ok(/maskHistory = .*hideMcpHistory\(gateFirstParts\(id, h, firstSentLookup\), \(\) => held\.ofHistory\(id\)\)/.test(main), 'history is hidden with the held reader');
}
console.log('mcp error text: held value hidden, as sent otherwise, hide-then-cut, event copy, history, wiring OK');
