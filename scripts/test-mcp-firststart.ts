/**
 * Issue #2423 (spec 019 Changes 2026-12-26): the first start of a brand-new session, and a resume from Previous sessions, pass the same MCP servers,
 * switched-off servers and switched-off tools as a restart of that session, in the three agent apps. The real `registerMcpIpc` and `McpStore`, the
 * real `startGuardOp`, and `addWorkspace`'s order: options for a draft with id '' first, the app gives the id, then the agent is put in the office
 * (`mcp.noteStarted`). Mutants of that flow must die at their own named assert. `npm run test:mcpfirststart`.
 */
process.exitCode = 1;
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import type { AgentInfo } from '../src/shared/api';
import type { StartOptions } from '../src/adapters/types';

type Opts = { mcpServers?: Record<string, { args?: string[]; env?: Record<string, string> }>; disabledMcpServers?: string[]; disabledMcpTools?: Record<string, string[]> };
type Mcp = { optionsFor(id: string, s?: { agent: AgentInfo; sessionId?: string; app?: string }): Opts; noteStarted(id: string, d: AgentInfo): void };

async function main(): Promise<void> {
  const electronPath = require.resolve('electron');
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  const fake = {
    ipcMain: { handle: (ch: string, fn: (e: unknown, ...a: unknown[]) => unknown) => handlers.set(ch, fn), on: () => undefined },
    app: { getVersion: () => '0.0.0', getPath: () => os.tmpdir() },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { openExternal: async () => assert.fail('never the browser') },
    safeStorage: { isEncryptionAvailable: () => false, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
  };
  require.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: fake } as unknown as NodeJS.Module;
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-019-first-')));
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    (require('../src/main/ipcguard') as typeof import('../src/main/ipcguard')).initSimGuard(false);
    const { registerMcpIpc } = require('../src/main/mcpipc') as typeof import('../src/main/mcpipc');
    const { McpStore } = require('../src/main/mcpstore') as typeof import('../src/main/mcpstore');
    const { savedMcpOff } = require('../src/main/mcpsavedoff') as typeof import('../src/main/mcpsavedoff');
    const { FolderStore } = require('../src/main/folders') as typeof import('../src/main/folders');
    const { claudeOffKey } = require('../src/main/mcpglobal') as typeof import('../src/main/mcpglobal');
    const { GlobalLists, sessionGlobalFor } = require('../src/main/mcpglobalio') as typeof import('../src/main/mcpglobalio');
    const { startGuardOp } = require('../src/main/agentops') as typeof import('../src/main/agentops');
    /* eslint-enable @typescript-eslint/no-require-imports */

    const frame = { url: pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href };
    const win = { senderFrame: frame, sender: { mainFrame: frame } };
    const call = (ch: string, ...a: unknown[]): Promise<unknown> => Promise.resolve(handlers.get(ch)!(win, ...a));
    type Row = { name: string; off?: boolean; launchedOff?: boolean; switchedHere?: boolean };
    const rowsOf = async (id: string): Promise<Row[]> => ((await call('agents:mcp', id)) as { servers: Row[] }).servers;
    const ws = path.join(root, 'ws');
    fs.mkdirSync(ws);
    fs.mkdirSync(path.join(root, 'copilot'));
    fs.writeFileSync(path.join(root, 'copilot', 'mcp-config.json'), JSON.stringify({ mcpServers: { wiki: { type: 'http', url: 'https://wiki.example.invalid/mcp' }, tool: { type: 'stdio', command: 'node', args: ['t.js'] } } }));
    const claudeFile = path.join(root, '.claude.json');
    fs.writeFileSync(claudeFile, JSON.stringify({ projects: {}, mcpServers: { notes: { type: 'stdio', command: 'node', args: ['n.js'] }, shared: { type: 'stdio', command: 'node', args: ['user.js'] }, gone: { type: 'stdio', command: 'node', args: ['g.js'] } } }));
    const lists = new GlobalLists(() => ({ copilot: { app: 'copilot', file: path.join(root, 'none.json'), label: 'c' }, claude: { app: 'claude', file: claudeFile, label: 'l' }, codex: { app: 'codex', file: path.join(root, 'none.toml'), label: 'x' } }));
    const file = path.join(root, 'folders.json');
    const wsKey = (a: { workspaceFile?: string; cwd: string }): string => a.workspaceFile ?? a.cwd;

    /** One run of the app: the real store with the folder's extras, Settings switches, the saved folder file. */
    const boot = (register = registerMcpIpc): { mcp: Mcp & ReturnType<typeof registerMcpIpc>; agents: Map<string, AgentInfo>; store: InstanceType<typeof McpStore>; fstore: InstanceType<typeof FolderStore> } => {
      const fstore = new FolderStore(file);
      fstore.load();
      if (!fstore.get(ws)) fstore.upsert({ workspace: ws, permMode: 'read-only', model: 'm', effort: 'medium' } as never);
      const store = new McpStore(path.join(root, 'durbar-mcp.json'));
      store.load();
      const agents = new Map<string, AgentInfo>();
      const router = { onEvent: () => () => undefined, forAgent: () => undefined, adapterIdOf: (id: string) => agents.get(id)?.adapterId };
      const appOf = (id: string): string | undefined => router.adapterIdOf(id);
      const mcp = register({
        store: () => store,
        agents,
        router: router as never,
        dev: { DURBAR_COPILOT_DIR: path.join(root, 'copilot') } as never,
        appOf,
        globalFor: (id, app) => sessionGlobalFor(app ?? appOf(id), lists, store.ambientDisabled()),
        savedOff: savedMcpOff(() => fstore, wsKey, (id) => id),
      });
      return { mcp: mcp as never, agents, store, fstore };
    };
    const draftOf = (app: string): AgentInfo => ({ id: '', name: 'Mia', cwd: ws, folders: [ws], permMode: 'read-only', adapterId: app }) as unknown as AgentInfo;
    const sorted = (o: Opts): unknown => JSON.parse(JSON.stringify({ mcpServers: o.mcpServers, disabledMcpTools: o.disabledMcpTools, disabledMcpServers: [...(o.disabledMcpServers ?? [])].sort() }));

    /** `addWorkspace`'s order. `skip` is the mutant: what a broken flow leaves out. */
    type Flow = 'real' | 'old-id-lookup' | 'no-noteStarted';
    let n = 0;
    const firstStart = async (run: ReturnType<typeof boot>, app: string, o: { resume?: string; flow?: Flow } = {}): Promise<{ id: string; sent: StartOptions }> => {
      const draft = draftOf(app);
      let sent: StartOptions | undefined;
      const flow = o.flow ?? 'real';
      const base = flow === 'old-id-lookup' ? { mcpServers: {}, disabledMcpServers: [] } : run.mcp.optionsFor('', { agent: draft, sessionId: o.resume, app }); // the mutant: today's code, no servers
      const id = `new-${app}-${++n}`;
      const adapter = { id: app, start: async (s: StartOptions): Promise<string> => { sent = s; await Promise.resolve(); return o.resume ?? id; } };
      let asked: { mode?: string } | undefined;
      const r = await startGuardOp({ refusal: async (_a, ask) => { asked = ask; return undefined; } }, adapter as never, { ...base, workspace: ws, permissionMode: 'read-only' } as StartOptions);
      assert.deepStrictEqual(asked, { mode: 'read-only', model: '' }, 'guard: asked about the options that are sent');
      assert.ok(sent && sent.mcpServers === base.mcpServers, 'guard: the options that are started are the ones that were checked');
      run.agents.set(r.result, { ...draft, id: r.result } as AgentInfo);
      if (flow !== 'no-noteStarted') run.mcp.noteStarted?.(r.result, draft);
      return { id: r.result, sent: sent as StartOptions };
    };
    const restartOf = (run: ReturnType<typeof boot>, id: string): Opts => run.mcp.optionsFor(id);

    const apps = ['copilot', 'claude', 'codex'] as const;
    const EXTRA = { transport: 'stdio' as const, args: ['x.js'], env: [], headers: [] };
    const setup = (): ReturnType<typeof boot> => {
      for (const f of [file, path.join(root, 'durbar-mcp.json')]) fs.rmSync(f, { force: true });
      const run = boot();
      assert.ok(run.store.upsert(ws, { ...EXTRA, name: 'Trusted', command: 'node' }).ok);
      assert.ok(run.store.setEnabled(ws, 'Trusted', true, true).ok);
      assert.ok(run.store.upsert(ws, { ...EXTRA, name: 'Shared', command: 'node', args: ['folder.js'] }).ok);
      assert.ok(run.store.setEnabled(ws, 'Shared', true, true).ok);
      assert.ok(run.store.upsert(ws, { ...EXTRA, name: 'Switchedoff', command: 'node' }).ok); // never enabled
      assert.ok(run.store.upsert(ws, { ...EXTRA, name: 'Untrusted', command: 'node' }).ok);
      // enabled in the saved file but never trusted (or edited after it was): the start leaves it out
      const f = path.join(root, 'durbar-mcp.json');
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      let hit = 0;
      const walk = (o: unknown): void => { if (o && typeof o === 'object') { const r = o as Record<string, unknown>; if (r.name === 'Untrusted') { delete r.trust; r.enabled = true; hit++; } for (const v of Object.values(r)) walk(v); } };
      walk(j);
      assert.strictEqual(hit, 1, 'the untrusted record was found in the store file');
      fs.writeFileSync(f, JSON.stringify(j));
      return boot();
    };

    for (const app of apps) {
      const run = setup();
      run.store.setAmbientDisabled('wiki', true); // Copilot CLI server switched off in Settings
      run.store.setAmbientDisabled(claudeOffKey('gone'), true); // Claude Code user server switched off in Settings
      assert.ok(run.store.setToolsOff(ws, 'Trusted', ['danger']).ok);
      const first = await firstStart(run, app);
      const sent = first.sent as unknown as Opts;
      const names = Object.keys(sent.mcpServers ?? {}).sort();
      assert.deepStrictEqual(names, app === 'claude' ? ['Shared', 'Trusted', 'notes'] : ['Shared', 'Trusted'], `${app}: first start servers`);
      assert.strictEqual(names.length, app === 'claude' ? 3 : 2, `${app}: first start server count`);
      assert.ok(!names.includes('Switchedoff'), `${app}: an extra switched off is left out`);
      assert.deepStrictEqual(sent.mcpServers?.Shared.args, ['folder.js'], `${app}: a folder extra wins over a user-list server of the same name`);
      assert.deepStrictEqual(sent.disabledMcpServers?.includes('wiki'), true, `${app}: a server switched off in Settings is passed as off`);
      assert.deepStrictEqual(sent.disabledMcpTools, { Trusted: ['danger'] }, `${app}: a tool switched off is passed as off`);
      assert.ok(!('' in (sent.mcpServers ?? {})), `${app}: nothing under an empty name`);
      const rows = await rowsOf(first.id);
      if (app === 'copilot') {
        assert.strictEqual(rows.find((r) => r.name === 'wiki')?.launchedOff, true, 'copilot: the row says the session was started with it off');
        assert.strictEqual(rows.filter((r) => r.switchedHere).length, 0, `${app}: nothing is switched since the start`);
        assert.deepStrictEqual(await call('agents:setMcp', first.id, 'wiki', true), { ok: true });
        assert.strictEqual((await rowsOf(first.id)).find((r) => r.name === 'wiki')?.switchedHere, true, 'copilot: switched since start, under the new id');
        assert.deepStrictEqual(await call('agents:setMcp', first.id, 'wiki', false), { ok: true });
      }
      // first start = restart
      assert.deepStrictEqual(sorted(sent), sorted(restartOf(run, first.id)), `${app}: first start equals a restart`);
    }

    // resume from Previous sessions: that chat's saved switches on top of Settings
    for (const app of apps) {
      const run = setup();
      run.store.setAmbientDisabled('wiki', true);
      assert.ok(run.fstore.setSessionMcpOff(ws, 'sess-1', ['tool', 'notes', 'Trusted']));
      const first = await firstStart(run, app, { resume: 'sess-1' });
      const sent = first.sent as unknown as Opts;
      assert.deepStrictEqual(Object.keys(sent.mcpServers ?? {}).sort(), app === 'claude' ? ['Shared', 'gone'] : ['Shared'], `${app}: resume: none of the chat's switched-off servers is passed`);
      for (const n of ['tool', 'wiki', 'notes', 'Trusted']) assert.ok(n !== 'tool' && n !== 'wiki' ? !(n in (sent.mcpServers ?? {})) : sent.disabledMcpServers?.includes(n), `${app}: resume: ${n} is off`);
      assert.deepStrictEqual(sorted(sent), sorted(restartOf(run, first.id)), `${app}: resume equals a restart`);
      const other = await firstStart(run, app, { resume: 'sess-2' });
      assert.deepStrictEqual((other.sent as unknown as Opts).disabledMcpServers?.includes('tool'), false, `${app}: another session does not get them`);
      assert.ok('Trusted' in ((other.sent as unknown as Opts).mcpServers ?? {}), `${app}: another session gets the extra`);
    }

    // a switch, the chat closed, the same id resumed: nothing is "switched since start" any more
    const switchedForgotten = async (run: ReturnType<typeof boot>): Promise<void> => {
      const first = await firstStart(run, 'copilot', { resume: 'sess-1' });
      assert.deepStrictEqual(await call('agents:setMcp', first.id, 'wiki', false), { ok: true });
      assert.strictEqual((await rowsOf(first.id)).find((r) => r.name === 'wiki')?.switchedHere, true, 'closed and resumed: the switch is noted');
      run.agents.delete(first.id);
      const back = await firstStart(run, 'copilot', { resume: 'sess-1' });
      assert.strictEqual((await rowsOf(back.id)).filter((r) => r.switchedHere).length, 0, 'closed and resumed: nothing switched since this start');
    };
    await switchedForgotten(setup());

    // source mutants of `mcpipc`: a copy of the compiled module with one place put wrong
    const realIpc = require.resolve('../src/main/mcpipc');
    const mutated = async (name: string, from: string, to: string, check: (run: ReturnType<typeof boot>) => Promise<void>, re: RegExp): Promise<void> => {
      const src = fs.readFileSync(realIpc, 'utf8');
      assert.strictEqual(src.split(from).length, 2, `anchor of mutant ${name} is there exactly once`);
      const copy = realIpc.replace(/\.js$/, `.mutant-first-${process.pid}-${++n}.js`); // one file each: `require` keeps what it loaded
      let msg = '';
      try {
        fs.writeFileSync(copy, src.replace(from, to));
        const run = setup(); // the real store and files; the app is booted again with the copy
        await check(boot((require(copy) as typeof import('../src/main/mcpipc')).registerMcpIpc));
        void run;
      } catch (e) { msg = (e as Error).message; } finally { fs.rmSync(copy, { force: true }); }
      assert.ok(re.test(msg), `mutant ${name} died at the wrong assert: "${msg}"`);
    };
    await mutated('the resumed chat saved switches not used for the user list', 'r.mcpServers, offNow)', 'r.mcpServers, known ? offNow : new Set())', async (run) => {
      assert.ok(run.fstore.setSessionMcpOff(ws, 'sess-1', ['notes']));
      const sent = (await firstStart(run, 'claude', { resume: 'sess-1' })).sent as unknown as Opts;
      assert.ok(!('notes' in (sent.mcpServers ?? {})), 'mutant: notes stays off');
    }, /notes stays off/);
    await mutated('noteStarted keeps the switched-since names', 'touched.delete(id);', ';', switchedForgotten, /nothing switched since this start/);

    // two starts at once do not mix: the state is filed under each new id
    {
      const run = setup();
      run.store.setAmbientDisabled('wiki', true);
      const a = draftOf('copilot');
      const b = draftOf('claude');
      const oa = run.mcp.optionsFor('', { agent: a, app: 'copilot' });
      const ob = run.mcp.optionsFor('', { agent: b, app: 'claude' });
      run.agents.set('id-b', { ...b, id: 'id-b' } as AgentInfo);
      run.agents.set('id-a', { ...a, id: 'id-a' } as AgentInfo);
      run.mcp.noteStarted('id-b', b);
      run.mcp.noteStarted('id-a', a);
      assert.ok(!('notes' in (oa.mcpServers ?? {})) && 'notes' in (ob.mcpServers ?? {}), 'two starts at once: each its own app');
      assert.strictEqual((await rowsOf('id-a')).find((r) => r.name === 'wiki')?.launchedOff, true, 'two starts at once: the copilot one was launched with wiki off');
      assert.strictEqual((await rowsOf('id-b')).filter((r) => r.launchedOff).length, 0, 'two starts at once: the other holds nothing of it');
    }

    // mutants of the flow die at their own named assert
    const dies = async (name: string, flow: Flow, re: RegExp): Promise<void> => {
      let msg = '';
      try {
        const run = setup();
        run.store.setAmbientDisabled('wiki', true);
        assert.ok(run.store.setToolsOff(ws, 'Trusted', ['danger']).ok);
        const first = await firstStart(run, 'copilot', { flow });
        const sent = first.sent as unknown as Opts;
        assert.deepStrictEqual(Object.keys(sent.mcpServers ?? {}).sort(), ['Shared', 'Trusted'], 'copilot: first start servers');
        assert.deepStrictEqual(sent.disabledMcpServers?.includes('wiki'), true, 'copilot: a server switched off in Settings is passed as off');
        assert.deepStrictEqual(sent.disabledMcpTools, { Trusted: ['danger'] }, 'copilot: a tool switched off is passed as off');
        assert.strictEqual((await rowsOf(first.id)).find((r) => r.name === 'wiki')?.launchedOff, true, 'copilot: the row says the session was started with it off');
      } catch (e) { msg = (e as Error).message; }
      assert.ok(re.test(msg), `mutant ${name} died at the wrong assert: "${msg}"`);
    };
    await dies('today (no servers on the first start)', 'old-id-lookup', /copilot: first start servers/);
    await dies('launched not filed under the new id', 'no-noteStarted', /the row says the session was started with it off/);
    await dies('control: the real flow does not die', 'real', /^$/);
    process.exitCode = 0;
    console.log('mcp-firststart: ok');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
