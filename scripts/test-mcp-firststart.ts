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
import type { AgentEvent, StartOptions } from '../src/adapters/types';
import { FakeCodexServer } from './fakes/codex-app-server';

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
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-019-first-'))); // as the adapter resolves it: no 8.3 short name on Windows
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
    fs.writeFileSync(path.join(root, 'none.toml'), '[mcp_servers.mine]\ncommand = "node"\n'); // the user's config.toml
    const file = path.join(root, 'folders.json');
    const wsKey = (a: { workspaceFile?: string; cwd: string }): string => a.workspaceFile ?? a.cwd;

    /** One run of the app: the real store with the folder's extras, Settings switches, the saved folder file. */
    const boot = (register = registerMcpIpc): { mcp: Mcp & ReturnType<typeof registerMcpIpc>; agents: Map<string, AgentInfo>; ads: Map<string, unknown>; store: InstanceType<typeof McpStore>; fstore: InstanceType<typeof FolderStore>; emit(e: unknown): void } => {
      const fstore = new FolderStore(file);
      fstore.load();
      if (!fstore.get(ws)) fstore.upsert({ workspace: ws, permMode: 'read-only', model: 'm', effort: 'medium' } as never);
      const store = new McpStore(path.join(root, 'durbar-mcp.json'));
      store.load();
      const agents = new Map<string, AgentInfo>();
      const ads = new Map<string, unknown>();
      let emit: (e: unknown) => void = () => undefined;
      const router = { onEvent: (fn: (e: unknown) => void) => { emit = fn; return () => undefined; }, forAgent: (id: string) => ads.get(id), adapterIdOf: (id: string) => agents.get(id)?.adapterId };
      const appOf = (id: string): string | undefined => router.adapterIdOf(id);
      const mcp = register({
        store: () => store,
        agents,
        router: router as never,
        dev: { DURBAR_COPILOT_DIR: path.join(root, 'copilot') } as never,
        appOf,
        globalNames: () => Object.fromEntries(lists.state(() => []).apps.map((x) => [x.app, x.servers.map((v) => v.name)])),
        globalList: (app) => { const a = lists.state(() => []).apps.find((x) => x.app === app); return a && !a.error ? a.servers.map((v) => v.name) : undefined; }, // as main.ts
        globalFor: (id, app) => sessionGlobalFor(app ?? appOf(id), lists, store.ambientDisabled()),
        savedOff: savedMcpOff(() => fstore, wsKey, (id) => id),
      });
      return { mcp: mcp as never, ads, agents, store, fstore, emit: (e: unknown) => emit(e) };
    };
    const draftOf = (app: string): AgentInfo => ({ id: '', name: 'Mia', cwd: ws, folders: [ws], permMode: 'read-only', adapterId: app }) as unknown as AgentInfo;
    const sorted = (o: Opts): unknown => JSON.parse(JSON.stringify({ mcpServers: o.mcpServers, disabledMcpTools: o.disabledMcpTools, mcpFallback: (o as StartOptions).mcpFallback, disabledMcpServers: [...(o.disabledMcpServers ?? [])].sort() }));

    /** `addWorkspace`'s order. */
    let n = 0;
    const firstStart = async (run: ReturnType<typeof boot>, app: string, o: { resume?: string } = {}): Promise<{ id: string; sent: StartOptions }> => {
      const draft = draftOf(app);
      let sent: StartOptions | undefined;
      const base = run.mcp.optionsFor('', { agent: draft, sessionId: o.resume, app });
      const id = `new-${app}-${++n}`;
      const adapter = { id: app, start: async (s: StartOptions): Promise<string> => { sent = s; await Promise.resolve(); return o.resume ?? id; } };
      let asked: { mode?: string } | undefined;
      const r = await startGuardOp({ refusal: async (_a, ask) => { asked = ask; return undefined; } }, adapter as never, { ...base, workspace: ws, permissionMode: 'read-only' } as StartOptions);
      assert.deepStrictEqual(asked, { mode: 'read-only', model: '' }, 'guard: asked about the options that are sent');
      assert.ok(sent && sent.mcpServers === base.mcpServers, 'guard: the options that are started are the ones that were checked');
      run.agents.set(r.result, { ...draft, id: r.result } as AgentInfo);
      run.mcp.noteStarted(r.result, draft);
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
      for (const n of ['tool', 'wiki', 'notes', 'Trusted']) assert.ok(!(n in (sent.mcpServers ?? {})), `${app}: resume: ${n} is not passed`);
      assert.ok(sent.disabledMcpServers?.includes('tool'), `${app}: resume: the chat's switch is sent`);
      assert.strictEqual(sent.disabledMcpServers?.includes('wiki'), true, `${app}: resume: the Settings switch`);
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
    await mutated('today (the draft is not looked at: no servers on the first start)', 'const a = known ?? start?.agent;', 'const a = known;', async (run) => {
      const sent = (await firstStart(run, 'copilot')).sent as unknown as Opts;
      assert.deepStrictEqual(Object.keys(sent.mcpServers ?? {}).sort(), ['Shared', 'Trusted'], 'copilot: first start servers');
    }, /copilot: first start servers/);

    // Codex refuses the thread over a switch for a name outside its merged config (spec 019 T726): main's options through the real adapter and a fake that refuses as the probe did
    type Run = ReturnType<typeof boot>;
    type Entry = { command?: string; url?: string; enabled?: boolean; disabled_tools?: string[] };
    type Codex = { new (o: Record<string, unknown>): import('../src/adapters/codex').CodexAdapter };
    const RealCodex = (require('../src/adapters/codex') as { CodexAdapter: Codex }).CodexAdapter; // eslint-disable-line @typescript-eslint/no-require-imports
    const settle = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
    const until = async (f: () => boolean): Promise<void> => { for (let i = 0; i < 500 && !f(); i++) await settle(10); };
    const codexOf = (C: Codex, config: string[]) => {
      const server = new FakeCodexServer({});
      server.configMcpNames = config;
      server.mcpList = [...config, 'Shared', 'Trusted', 'codex_apps', 'plug'].map((name) => ({ name, authStatus: 'unsupported', runtimeStatus: 'connected', tools: { t: { name: 't', inputSchema: {} } }, resources: [], resourceTemplates: [] }));
      const ad = new C({ spawn: server.spawn, locate: async () => ({ path: path.join(root, 'codex-bin'), version: '0.163.0' }), platform: 'linux', env: {}, appVersion: '1.0.0', closeGraceMs: 20, killGraceMs: 20 });
      const events: AgentEvent[] = [];
      ad.onEvent((e) => events.push(e));
      const rows = (): Record<string, string> => Object.fromEntries(((events.filter((e) => e.type === 'mcp').pop() as { servers: { name: string; status: string }[] } | undefined)?.servers ?? []).map((x) => [x.name, x.status]));
      const sent = (method = 'thread/start'): Record<string, Entry> => {
        const p = server.requests(method).pop()!.params as { config?: { mcp_servers?: Record<string, Entry> } };
        const e = p.config?.mcp_servers ?? {};
        for (const [n, x] of Object.entries(e)) assert.ok(x.command || x.url || (server.configMcpNames ?? []).includes(n), `no entry without a transport for a name outside the merged config (${n})`);
        return e;
      };
      const limit = (ms: number): void => { (ad as unknown as { mcpContextLimitMs: number }).mcpContextLimitMs = ms; };
      const start = async (o: Opts, more: Partial<StartOptions> = {}): Promise<string> => {
        try { return await ad.start({ ...(o as StartOptions), workspace: ws, permissionMode: 'read-only', ...more }); } catch (e) { throw new Error(`start refused: ${(e as Error).message}`); }
      };
      return { server, ad, events, rows, sent, limit, start };
    };
    type Check = (C: Codex) => Promise<void>;
    const offs = (run: Run): void => {
      for (const s of ['wiki', 'mine', 'proj', 'codex_apps', 'plug']) run.store.setAmbientDisabled(s, true);
      for (const s of ['tool', 'mine', 'proj', 'Shared', 'Switchedoff', 'codex_apps']) assert.ok(run.store.setToolsOff(ws, s, ['t']).ok);
      assert.ok(run.fstore.setSessionMcpOff(ws, 'sess-c', ['Trusted', 'removed', 'mine']));
    };
    const onlyMerged: Check = async (C) => {
      const run = setup();
      offs(run);
      const c = codexOf(C, ['mine', 'proj']);
      const o = (await firstStart(run, 'codex', { resume: 'sess-c' })).sent as unknown as Opts;
      const sid = await c.start(o);
      const e = c.sent();
      assert.deepStrictEqual(Object.keys(e).sort(), ['Shared', 'mine', 'proj'], 'the passed server and the two of the merged config, no other name');
      assert.deepStrictEqual(e.mine, { enabled: false, disabled_tools: ['t'] }, 'a server of config.toml is switched off');
      assert.deepStrictEqual(e.proj, { enabled: false, disabled_tools: ['t'] }, 'a server of the project file is switched off');
      assert.deepStrictEqual(e.Shared.disabled_tools, ['t'], 'a tool of a passed server is switched off');
      const asked = c.server.requests('config/read')[0].params as { cwd?: string };
      assert.strictEqual(asked.cwd, (c.server.requests('thread/start')[0].params as { cwd?: string }).cwd, 'config/read asks for the folder of the thread');
      assert.strictEqual(asked.cwd, ws, 'config/read asks for the project folder');
      await settle(60);
      const r = c.rows();
      assert.deepStrictEqual([r.mine, r.proj], ['disabled', 'disabled'], 'rows: told to be off');
      assert.strictEqual(r.codex_apps, 'connected', 'rows: a server Codex runs that was not told to be off does not read disabled');
      c.server.notifyAll('mcpServer/startupStatus/updated', { name: 'plug', status: 'ready', threadId: sid });
      await settle(60);
      assert.strictEqual(c.rows().plug, 'connected', 'rows: announced and not told to be off');
      assert.deepStrictEqual((await c.ad.mcpContext(sid)).servers.map((x) => x.name).sort(), ['Shared', 'codex_apps', 'plug'], 'context: the servers that run');
      await c.ad.dispose();
    };
    // the chat switched `mine` off, then it left config.toml: the next message after a switch (a fresh process), and a resume of the chat, still work
    const ghost: Check = async (C) => {
      const run = setup();
      const c = codexOf(C, ['mine']);
      const sid = await c.start((await firstStart(run, 'codex')).sent as unknown as Opts);
      c.server.save(sid); // a chat with a message: it is resumed (spec 012 FR-523)
      await settle(40);
      await c.ad.setMcpEnabled(sid, 'mine', false);
      assert.strictEqual(c.rows().mine, 'disabled', 'switched off here: the row says so at once');
      await c.ad.send(sid, { text: 'one' });
      await c.server.flush();
      assert.deepStrictEqual(c.sent('thread/resume').mine, { enabled: false }, 'relaunch: the switch is sent');
      c.server.configMcpNames = [];
      await c.ad.stop(sid);
      assert.ok(run.fstore.setSessionMcpOff(ws, sid, ['mine']));
      const o = (await firstStart(run, 'codex', { resume: sid })).sent as unknown as Opts;
      assert.ok(o.disabledMcpServers?.includes('mine'), 'the saved switch is asked for');
      await c.start(o, { resumeSessionId: sid });
      assert.strictEqual(c.sent('thread/resume').mine, undefined, 'resume: nothing for a server that is gone');
      await c.ad.dispose();
    };
    // every new Codex process reads again; a switch made in the running chat counts when that read fails
    const relaunch: Check = async (C) => {
      const run = setup();
      run.store.setAmbientDisabled('later', true);
      const c = codexOf(C, ['mine', 'plug']);
      const sid = await c.start((await firstStart(run, 'codex')).sent as unknown as Opts);
      c.server.save(sid); // a chat with a message: it is resumed (spec 012 FR-523)
      await settle(40);
      c.server.configMcpNames = ['mine', 'later'];
      await c.ad.setMcpEnabled(sid, 'mine', false);
      await c.ad.send(sid, { text: 'one' });
      await c.server.flush();
      assert.deepStrictEqual(c.sent('thread/resume'), { Shared: c.sent('thread/resume').Shared, Trusted: c.sent('thread/resume').Trusted, mine: { enabled: false }, later: { enabled: false } }, 'relaunch: the config is read again');
      c.server.configMcpNames = ['mine', 'later', 'added'];
      c.server.configReadFails = true;
      await c.ad.setMcpEnabled(sid, 'added', false);
      await settle(40);
      await c.ad.send(sid, { text: 'two' });
      await c.server.flush();
      assert.deepStrictEqual(c.sent('thread/resume').added, { enabled: false }, 'relaunch: the switch made here is sent though the config cannot be read');
      await c.ad.dispose();
    };
    // the row's "started off" is what the adapter sent, not what main asked for
    const startedOff = async (run: Run, C: Codex): Promise<void> => {
      for (const s of ['mine', 'codex_apps']) run.store.setAmbientDisabled(s, true);
      const c = codexOf(C, ['mine']);
      const first = await firstStart(run, 'codex');
      const sid = await c.start(first.sent as unknown as Opts, { sessionId: first.id });
      await settle(60);
      run.ads.set(sid, c.ad);
      run.emit({ type: 'mcp', sessionId: sid, servers: [{ name: 'mine', status: 'disabled' }, { name: 'codex_apps', status: 'connected' }] });
      const rows = await rowsOf(sid);
      await c.ad.dispose();
      assert.deepStrictEqual(['mine', 'codex_apps'].map((x) => !!rows.find((r) => r.name === x)?.launchedOff), [true, false], 'the row says started off only for what was sent as off');
    };
    // a folder behind a link: the read asks for the folder the thread is started in
    const linked: Check = async (C) => {
      const link = path.join(root, `link-${++n}`);
      fs.symlinkSync(ws, link, 'junction');
      const run = setup();
      const c = codexOf(C, ['mine']);
      run.store.setAmbientDisabled('mine', true);
      const o = (await firstStart(run, 'codex')).sent as unknown as Opts;
      await c.start(o, { workspace: link });
      await c.start({ mcpServers: o.mcpServers }, { workspace: link }); // no switch: read by the status read
      await until(() => c.server.requests('config/read').length >= 2);
      const starts = c.server.requests('thread/start').map((x) => (x.params as { cwd?: string }).cwd);
      assert.deepStrictEqual(c.server.requests('config/read').map((x) => (x.params as { cwd?: string }).cwd), starts, 'link: config/read asks for the folder of the thread');
      await c.ad.dispose();
    };
    // Allow everything in a folder Codex has no trust setting for: thread/start loads the project's config after the read
    const trusted: Check = async (C) => {
      const run = setup();
      offs(run);
      const o = (await firstStart(run, 'codex')).sent as unknown as Opts;
      const starts = (c: ReturnType<typeof codexOf>): number => c.server.requests('thread/start').length;
      const c = codexOf(C, ['mine']);
      c.server.untrustedMcpNames = ['proj', 'my.server'];
      const sid = await c.start(o, { permissionMode: 'allow' });
      assert.strictEqual(starts(c), 2, 'trust: started again when a switch can be sent only now');
      assert.deepStrictEqual(c.sent().proj, { enabled: false, disabled_tools: ['t'] }, 'trust: the project server is switched off before the first message');
      await settle(80);
      assert.strictEqual(c.rows().proj, 'disabled', 'trust: its row says so');
      assert.strictEqual(c.events.filter((e) => e.type === 'status').length, 1, 'trust: one Ready, no error of the process that was closed');
      assert.strictEqual(c.server.requests('thread/resume').length, 0, 'trust: a thread without a message is not resumed');
      await c.ad.send(sid, { text: 'hi' });
      await c.server.flush();
      assert.strictEqual((c.server.requests('turn/start').pop()!.params as { threadId?: string }).threadId, sid, 'trust: the message goes to the new thread');
      await c.ad.dispose();
      // no switch that could be sent (a name codexMcpConfig never writes, one already sent, or a limited mode): one start
      for (const [what, mode, names] of [['nothing new', 'allow', ['my.server']], ['ask', 'ask', ['proj']], ['read-only', 'read-only', ['proj']]] as const) {
        const d = codexOf(C, ['mine']);
        d.server.untrustedMcpNames = [...names];
        await d.start({ ...o, disabledMcpServers: [...(o.disabledMcpServers ?? []), 'my.server'] }, { permissionMode: mode, quiet: true });
        assert.strictEqual(starts(d), 1, `trust: one start (${what})`);
        assert.strictEqual(d.server.requests('config/read').length, mode === 'allow' ? 2 : 1, `trust: the second read only in Allow everything (${what})`);
        await d.ad.dispose();
      }
    };
    const UNREADABLE: [string, (s: FakeCodexServer) => void][] = [
      ['an error', (s) => { s.configReadFails = true; }],
      ['no answer', (s) => { s.configReadNever = true; }],
      ['no config object', (s) => { s.configReadAnswer = { config: 'x' }; }],
      ['mcp_servers of another shape', (s) => { s.configReadAnswer = { config: { mcp_servers: ['mine'] } }; }],
    ];
    const unreadable: Check = async (C) => {
      for (const [what, set] of UNREADABLE) {
        const run = setup();
        offs(run); // Settings: wiki, mine, proj, codex_apps, plug; this chat: Trusted (a folder extra), removed, mine
        const o = (await firstStart(run, 'codex', { resume: 'sess-c' })).sent as unknown as Opts;
        const other = (await firstStart(run, 'codex')).sent as unknown as Opts;
        // no good read yet: the user's config.toml as main reads it
        const c = codexOf(C, ['mine', 'proj']);
        set(c.server);
        c.limit(80);
        const sid = await c.start(other);
        assert.deepStrictEqual(Object.keys(c.sent()).sort(), ['Shared', 'Trusted', 'mine'], `unreadable (${what}): the names of config.toml that main knows, not every name`);
        c.limit(5000);
        await settle(150);
        assert.deepStrictEqual(c.rows(), { mine: 'disabled', Shared: 'connected', Trusted: 'connected', codex_apps: 'connected' }, `unreadable (${what}): the rows are there`);
        assert.deepStrictEqual((await c.ad.mcpContext(sid)).servers.map((x) => x.name).sort(), ['Shared', 'Trusted', 'codex_apps'], `unreadable (${what}): the context figures are there`);
        await c.ad.dispose();
        // after a good read of the folder: that one, and the chat's own switches (never a folder extra that is not passed)
        const d = codexOf(C, ['mine', 'proj', 'removed']);
        await d.start(other);
        set(d.server);
        d.limit(80);
        await d.start(o);
        assert.deepStrictEqual(Object.keys(d.sent()).sort(), ['Shared', 'mine', 'proj', 'removed'], `unreadable (${what}): the last good read of the folder`);
        await d.ad.dispose();
        const f = codexOf(C, ['mine', 'removed']);
        set(f.server);
        f.limit(80);
        await f.start(o);
        assert.deepStrictEqual(f.sent().removed, { enabled: false }, `unreadable (${what}): the chat's own switch`);
        await f.ad.dispose();
      }
      // an answer without `mcp_servers` is "none", not "unreadable"
      const run = setup();
      run.store.setAmbientDisabled('wiki', true);
      const c = codexOf(C, []);
      c.server.configReadAnswer = { config: {} };
      await c.start((await firstStart(run, 'codex')).sent as unknown as Opts);
      assert.strictEqual(c.sent().wiki, undefined, 'no mcp_servers: no server, no switch');
      await c.ad.dispose();
    };
    for (const check of [onlyMerged, ghost, relaunch, linked, trusted, unreadable]) await check(RealCodex);
    await startedOff(setup(), RealCodex);
    /** A copy of the compiled adapter (or of its `codexMcp`) with one place put wrong. */
    const adapterMutant = async (name: string, file: 'codex' | 'codexMcp', from: string, to: string, check: Check, re: RegExp): Promise<void> => {
      const real = require.resolve(`../src/adapters/${file}`);
      const src = fs.readFileSync(real, 'utf8');
      assert.strictEqual(src.split(from).length, 2, `anchor of mutant ${name} is there exactly once`);
      const made: string[] = [];
      const put = (of: string, text: string): string => { const f = of.replace(/\.js$/, `.mutant-first-${process.pid}-${++n}.js`); made.push(f); fs.writeFileSync(f, text); return f; };
      let msg = '';
      try {
        let entry = put(real, src.replace(from, () => to));
        if (file === 'codexMcp') {
          const ad = require.resolve('../src/adapters/codex');
          const t = fs.readFileSync(ad, 'utf8');
          assert.strictEqual(t.split('require("./codexMcp")').length, 2, 'the adapter loads codexMcp once');
          entry = put(ad, t.replace('require("./codexMcp")', () => `require(${JSON.stringify(entry)})`));
        }
        await check((require(entry) as { CodexAdapter: Codex }).CodexAdapter);
      } catch (e) { msg = (e as Error).message; } finally { for (const f of made) fs.rmSync(f, { force: true }); }
      assert.ok(re.test(msg), `mutant ${name} died at the wrong assert: "${msg}"`);
    };
    await adapterMutant('every name is sent', 'codex', 'options.disabledMcpTools, configured)', 'options.disabledMcpTools)', onlyMerged, /start refused: .*invalid transport/);
    await adapterMutant('switched-off tools of any name are sent', 'codexMcp', 'list.length && takes(name)', 'list.length', onlyMerged, /start refused: .*invalid transport/);
    await adapterMutant('switched-off servers of any name are sent', 'codexMcp', 'if (takes(name))', 'if (NAME.test(name))', ghost, /start refused: .*invalid transport/);
    await adapterMutant('the merged config is not looked at', 'codexMcp', 'configured.includes(name) ||', '', onlyMerged, /the two of the merged config/);
    await adapterMutant('config/read of another folder', 'codex', 'this.configuredMcp(live, threadCwd)', "this.configuredMcp(live, '')", onlyMerged, /asks for the folder of the thread/);
    await adapterMutant('a startup notice reads disabled by the off list', 'codex', 'const disabled = live.mcpOff.has(name);', 'const disabled = (live.options.disabledMcpServers ?? []).includes(name);', onlyMerged, /announced and not told to be off/);
    await adapterMutant('a status read reads disabled by the off list', 'codex', 'if (live.mcpOff.has(name))', 'if ((live.options.disabledMcpServers ?? []).includes(name))', onlyMerged, /was not told to be off does not read disabled/);
    await adapterMutant('the off rows by the off list', 'codex', 'const off = [...live.mcpOff];', 'const off = live.options.disabledMcpServers ?? [];', onlyMerged, /was not told to be off does not read disabled/);
    await adapterMutant('the context by the off list', 'codex', "'mcpOff' in live ? [...live.mcpOff] : []", "'options' in live ? live.options.disabledMcpServers ?? [] : []", onlyMerged, /context: the servers that run/);
    await adapterMutant('an answer of another shape is no servers', 'codexMcp', ': undefined;\n}\nconst RUNTIME', ': [];\n}\nconst RUNTIME', unreadable, /\(mcp_servers of another shape\): the names of config.toml that main knows/);
    await adapterMutant('no config object is no servers', 'codexMcp', '(0, guards_1.isObj)(res.config))\n        return undefined;', '(0, guards_1.isObj)(res.config))\n        return [];', unreadable, /\(no config object\): the names of config.toml that main knows/);
    await adapterMutant('the last good read is not kept', 'codex', 'this.lastConfigured.set(cwd, names);', ';', unreadable, /\(an error\): the last good read of the folder/);
    await adapterMutant("the chat's own switches are not in the fallback", 'codex', '...(live.options.mcpFallback?.chat ?? [])', '', unreadable, /the chat's own switch/);
    await adapterMutant('a switch made here is not in the fallback', 'codex', '...(enabled ? [] : [name])', '', relaunch, /the switch made here is sent/);
    await adapterMutant('the status read asks for the folder as given', 'codex', '{ cwd: live.threadCwd,', '{ cwd: live.cwd,', linked, /link: config.read asks for the folder of the thread/);
    await adapterMutant('no look after thread/start', 'codex', 'again = !!now &&', 'again = false &&', trusted, /trust: started again when a switch can be sent only now/);
    await adapterMutant('the look after thread/start in every mode', 'codex', "!restarted && mode === 'allow' &&", '!restarted &&', trusted, /trust: the second read only in Allow everything/);
    await mutated('the row says what main asked for', 'startedOff ? new Set(startedOff) :', '', (run) => startedOff(run, RealCodex), /started off only for what was sent as off/);
    await mutated('a folder extra is in the fallback', '.filter((n) => !extras.has(n))', '', async (run) => {
      offs(run);
      const o = (await firstStart(run, 'codex', { resume: 'sess-c' })).sent as StartOptions;
      assert.deepStrictEqual(o.mcpFallback, { configured: ['mine'], chat: ['removed', 'mine'] }, 'fallback: the chat switches without the folder extras');
    }, /fallback: the chat switches without the folder extras/);

    const launchedFiled = async (run: ReturnType<typeof boot>): Promise<void> => {
      run.store.setAmbientDisabled('wiki', true);
      const first = await firstStart(run, 'copilot');
      assert.strictEqual((await rowsOf(first.id)).find((r) => r.name === 'wiki')?.launchedOff, true, 'the row says the session was started with it off');
      run.store.setAmbientDisabled('wiki', false);
      restartOf(run, first.id);
      assert.ok(!(await rowsOf(first.id)).find((r) => r.name === 'wiki')?.launchedOff, 'restarted with it on: the row no longer says it was started off');
      run.store.setAmbientDisabled('wiki', true);
      restartOf(run, first.id);
      assert.strictEqual((await rowsOf(first.id)).find((r) => r.name === 'wiki')?.launchedOff, true, 'restarted with it off: the row says so');
    };
    await launchedFiled(setup());
    await mutated('launched not filed under the new id', 'launched.set(id, sent);', ';', launchedFiled, /the row says the session was started with it off/);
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

    process.exitCode = 0;
    console.log('mcp-firststart: ok');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
