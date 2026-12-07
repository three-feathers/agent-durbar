/**
 * Spec 116 T621: the office memory folder is READ-ONLY in Copilot's own sandbox (Read-only and Ask first), with the roots' secret
 * filters. Fakes only: no Copilot, no account, no credits. Part of `npm run test:runtime-sandbox`.
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { copilotSandboxConfig } from '../src/adapters/copilotSandbox';
import { HOME_SECRETS } from '../src/adapters/sandboxRoots';

type Cfg = ReturnType<typeof copilotSandboxConfig>;
type Inp = Parameters<typeof copilotSandboxConfig>[0];
const FULL = { supported: true, capabilities: ['shell', 'denied_paths', 'network'] };
const NODENY = { supported: true, capabilities: ['shell', 'network'] };
const HOME = '/home/me';
const MEM = '/home/me/<memory>';
const run = (f: typeof copilotSandboxConfig, o: Partial<Inp> & { mode: string }): Cfg => f({ roots: ['/work/p'], pathDirs: [], host: FULL, home: HOME, platform: 'linux', ...o });

function checks(f: typeof copilotSandboxConfig): void {
  for (const platform of ['linux', 'darwin', 'win32']) {
    for (const mode of ['read-only', 'ask']) {
      const c = run(f, { mode, extraRead: [MEM], platform })!;
      assert.ok(c.userPolicy.filesystem.readonlyPaths.includes(MEM), `${platform}/${mode}: memory in readonlyPaths`);
      assert.ok(!c.userPolicy.filesystem.readwritePaths.includes(MEM), `${platform}/${mode}: memory in no readwritePaths`);
      assert.deepStrictEqual(c.userPolicy.filesystem.readwritePaths, mode === 'ask' ? ['/work/p'] : [], `${platform}/${mode}: writes are the roots only`);
    }
  }
  assert.strictEqual(run(f, { mode: 'allow', extraRead: [MEM] }), undefined, 'Allow all sends nothing');
  // a credential folder, and a path inside one, is dropped
  for (const bad of [`${HOME}/${HOME_SECRETS[0]}`, `${HOME}/${HOME_SECRETS[0]}/notes`]) {
    for (const host of [FULL, NODENY]) {
      const c = run(f, { mode: 'ask', extraRead: [bad, MEM], host })!;
      assert.deepStrictEqual(c.userPolicy.filesystem.readonlyPaths, [MEM], `credential path dropped: ${bad}`);
    }
  }
  // the home folder and a parent of it: only with denied_paths, and then the credential paths are denied
  for (const broad of [HOME, '/home']) {
    const withDeny = run(f, { mode: 'read-only', extraRead: [broad], host: FULL })!;
    assert.ok(withDeny.userPolicy.filesystem.readonlyPaths.includes(broad), `${broad} kept with denied_paths`);
    for (const x of HOME_SECRETS) assert.ok(withDeny.userPolicy.filesystem.deniedPaths!.includes(`${HOME}/${x}`), `${x} denied`);
    const noDeny = run(f, { mode: 'read-only', extraRead: [broad], host: NODENY })!;
    assert.ok(!noDeny.userPolicy.filesystem.readonlyPaths.includes(broad), `${broad} dropped without denied_paths`);
    assert.strictEqual(noDeny.userPolicy.filesystem.deniedPaths, undefined);
  }
  // a raw `..` straight into the config (not through sandboxRoots): resolved to what it names and filtered, never passed on raw
  for (const host of [FULL, NODENY]) {
    const rp = run(f, { mode: 'ask', host, extraRead: [`${HOME}/x/../${HOME_SECRETS[0]}`, '/work/../..', '/a/../../b/..', 'relative/dir', `${HOME}/<memory>/../<memory>`] })!.userPolicy.filesystem.readonlyPaths;
    assert.ok(rp.every((p) => !p.includes('..')), `no raw .. in readonlyPaths: ${rp.join(',')}`);
    assert.ok(!rp.includes(`${HOME}/${HOME_SECRETS[0]}`), 'the credential folder named through a .. is dropped');
    assert.ok(!rp.includes('relative/dir'), 'a relative path is dropped');
    assert.ok(rp.includes(MEM), 'a .. that stays inside is resolved and kept');
  }
  // a memory folder that is also a root: once, with the root's grant
  const ask = run(f, { mode: 'ask', roots: ['/work/p'], extraRead: ['/work/p', MEM] })!;
  assert.deepStrictEqual(ask.userPolicy.filesystem.readwritePaths, ['/work/p'], 'Ask first: the root stays writable, once');
  assert.deepStrictEqual(ask.userPolicy.filesystem.readonlyPaths, [MEM], 'no second grant for the root');
  const ro = run(f, { mode: 'read-only', roots: ['/work/p'], extraRead: ['/work/p'] })!;
  assert.deepStrictEqual(ro.userPolicy.filesystem.readonlyPaths, ['/work/p'], 'Read-only: the root, once');
  assert.deepStrictEqual(run(f, { mode: 'read-only', roots: ['/Work/P'], extraRead: ['/work/p'], platform: 'darwin' })!.userPolicy.filesystem.readonlyPaths, ['/Work/P'], 'macOS compares case-insensitively');
  assert.deepStrictEqual(run(f, { mode: 'read-only', roots: ['/work/p'], extraRead: ['/WORK/P'], platform: 'darwin' })!.userPolicy.filesystem.readonlyPaths, ['/work/p'], 'macOS: an upper-case memory folder is no second entry');
  assert.deepStrictEqual(run(f, { mode: 'read-only', roots: ['/work/p'], extraRead: ['/Work/P'], platform: 'linux' })!.userPolicy.filesystem.readonlyPaths, ['/work/p', '/Work/P'], 'Linux is case-sensitive: kept separately');
  // real Windows path forms
  const W = 'C:\\Users\\me';
  const win = (o: Partial<Inp> & { mode: string }): Cfg => f({ roots: ['C:\\Work\\P'], pathDirs: [], host: FULL, home: W, platform: 'win32', ...o });
  assert.ok(!win({ mode: 'ask', extraRead: [`${W}\\.SSH\\keys`, 'C:\\Notes'] })!.userPolicy.filesystem.readonlyPaths.some((p) => /\.ssh/i.test(p)), 'Windows: a path inside .SSH is dropped (case-insensitive)');
  assert.ok(win({ mode: 'ask', extraRead: ['C:\\Notes'] })!.userPolicy.filesystem.readonlyPaths.includes('C:\\Notes'), 'Windows: a plain folder is kept');
  const wd = win({ mode: 'ask', extraRead: ['c:\\work\\p'] })!.userPolicy.filesystem;
  assert.deepStrictEqual([wd.readwritePaths, wd.readonlyPaths], [['C:\\Work\\P'], []], 'Windows: c:\\work\\p against root C:\\Work\\P gives no second entry');
}

// the real function
checks(copilotSandboxConfig);

// the realpath link target: the caller's `sandboxRoots` resolves it (the adapter test below); here a resolved link into a credential folder is dropped
{
  const real = (p: string): string => (p === `${HOME}/link` ? `${HOME}/${HOME_SECRETS[0]}` : p);
  const c = copilotSandboxConfig({ mode: 'read-only', roots: ['/work/p'], pathDirs: [], host: FULL, home: HOME, platform: 'linux', realpath: real, extraRead: [real(`${HOME}/link`)] })!;
  assert.ok(!c.userPolicy.filesystem.readonlyPaths.includes(`${HOME}/${HOME_SECRETS[0]}`), 'the link target is a credential folder: dropped');
}

// mutants: each must make `checks` fail
const mutants: Record<string, typeof copilotSandboxConfig> = {
  memoryReadWrite: (i) => {
    const c = copilotSandboxConfig(i);
    if (c) c.userPolicy.filesystem.readwritePaths = [...c.userPolicy.filesystem.readwritePaths, ...(i.extraRead ?? [])];
    return c;
  },
  memorySkipsSecretFilter: (i) => {
    const c = copilotSandboxConfig(i);
    if (c) c.userPolicy.filesystem.readonlyPaths = [...c.userPolicy.filesystem.readonlyPaths, ...(i.extraRead ?? [])];
    return c;
  },
  extraNotNormalised: (i) => {
    const c = copilotSandboxConfig({ ...i, extraRead: undefined });
    if (c) c.userPolicy.filesystem.readonlyPaths = [...c.userPolicy.filesystem.readonlyPaths, ...(i.extraRead ?? [])];
    return c;
  },
  memoryDroppedAlways: (i) => copilotSandboxConfig({ ...i, extraRead: undefined }),
};
for (const [name, m] of Object.entries(mutants)) assert.throws(() => checks(m), `mutant ${name} must fail the checks`);

// the adapter: the live session passes its readOnlyFolders (wiring), through sandboxRoots (realpath)
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'adapters', 'copilot.ts'), 'utf8');
assert.ok(src.includes('memoryRoots: sandboxRoots(options.readOnlyFolders, this.sandboxRealpath)'), 'the session keeps the memory roots resolved from the start options');
assert.ok(src.includes('extraRead: this.memoryStillThere(live)'), 'the config gets the stored roots through memoryStillThere');


// A mutant run (a child of this file, T621_MUT set): the compiled copilot.js is patched in memory, then the adapter tests run on it.
const MUT = process.env.T621_MUT;
const STILL = 'extraRead: this.memoryStillThere(live)';
const CATCH = 'catch {\n                return false;\n            }';
// each mutant: the patches, and the assert text that must kill it (a missing anchor is exit 9, never a kill)
const PATCHES: Record<string, { patch: Array<[string, string]>; kill: string }> = {
  changedNotDropped: { patch: [[STILL, 'extraRead: live.memoryRoots ?? []']], kill: 'swap: a folder whose real path changed is dropped' },
  reresolveResolved: { patch: [[STILL, 'extraRead: (0, sandboxRoots_1.sandboxRoots)(live.memoryRoots ?? [], this.sandboxRealpath)']], kill: 'nothing new' },
  modeChangeReresolves: {
    patch: [
      ['memoryRoots: (0, sandboxRoots_1.sandboxRoots)(options.readOnlyFolders, this.sandboxRealpath)', 'memoryRoots: [...options.readOnlyFolders]'],
      [STILL, 'extraRead: (0, sandboxRoots_1.sandboxRoots)(live.memoryRoots ?? [], this.sandboxRealpath)'],
    ],
    kill: 'nothing new',
  },
  stillThereCatchKeeps: { patch: [[CATCH, 'catch {\n                return true;\n            }']], kill: 'enoent: an unreadable folder is dropped' },
  stillThereCaseFold: { patch: [['return this.sandboxRealpath(p) === p;', 'return this.sandboxRealpath(p).toLowerCase() === p.toLowerCase();']], kill: 'case: a real path that differs only by case is dropped' },
};
const SELF_TEST = { patch: [['this text is in no compiled file', 'x']] as Array<[string, string]> }; // the parent expects exit 9 for it
if (MUT) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Mod = require('module') as { _extensions: Record<string, (m: { _compile(s: string, f: string): void }, f: string) => void> };
  const orig = Mod._extensions['.js'];
  Mod._extensions['.js'] = (m, filename) => {
    if (filename.endsWith(path.join('adapters', 'copilot.js'))) {
      let code = fs.readFileSync(filename, 'utf8');
      for (const [from, to] of (PATCHES[MUT] ?? SELF_TEST).patch) {
        if (!code.includes(from)) {
          console.error(`mutant ${MUT}: the patch anchor is missing`);
          process.exit(9); // never a kill
        }
        code = code.replace(from, to);
      }
      m._compile(code, filename);
      return;
    }
    orig(m, filename);
  };
}

async function updatesOf(fake: { sessions: Map<string, { calls: Array<{ name: string; args: unknown[] }> }> }, sid: string, n: number): Promise<Array<Cfg>> {
  const get = (): Array<Cfg> => fake.sessions.get(sid)!.calls.filter((c) => c.name === 'options.update' && (c.args[0] as { sandboxConfig?: unknown }).sandboxConfig).map((c) => (c.args[0] as { sandboxConfig: Cfg }).sandboxConfig);
  const end = Date.now() + 10000;
  while (get().length < n && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  return get();
}

async function adapter(): Promise<void> {
  const { tmpDir } = await import('./test-tmp');
  const { FakeClient, FakeCopilot } = await import('./fakes/copilot-sdk');
  const ws = fs.realpathSync.native(tmpDir('durbar-copilot-mem-'));
  const memReal = path.join(ws, 'mem-real');
  fs.mkdirSync(memReal);
  const memLink = path.join(ws, 'mem-link');
  fs.symlinkSync(memReal, memLink, 'junction');
  const DOCS = '/home/me/Documents'; // a swap target that is NOT a credential folder: the filter alone would not stop it
  for (const scenario of ['none', 'swap', 'enoent', 'eacces', 'case'] as const) {
    const fake = new FakeClient();
    let on = false;
    class A extends FakeCopilot {
      constructor() {
        super(fake);
        this.sandboxPlatform = 'linux';
        this.sandboxHome = () => '/home/me';
        this.sandboxPathDirs = () => [];
        this.sandboxRealpath = (p) => {
          if (on && (p === memLink || p === memReal)) {
            if (scenario === 'swap') return DOCS;
            if (scenario === 'case') return p.slice(0, p.lastIndexOf('/') + 1) + p.slice(p.lastIndexOf('/') + 1).toUpperCase(); // a sibling that differs only by case
            if (scenario === 'enoent' || scenario === 'eacces') throw Object.assign(new Error(scenario), { code: scenario === 'enoent' ? 'ENOENT' : 'EACCES' });
          }
          return fs.realpathSync.native(p);
        };
        this.sandboxTimeoutMs = 50;
      }
    }
    const ad = new A();
    const sid = await ad.start({ workspace: ws, quiet: true, permissionMode: 'read-only', readOnlyFolders: [memLink, '/home/me/../etc/..'] });
    const start = (await updatesOf(fake, sid, 1))[0]!.userPolicy.filesystem;
    assert.ok(start.readonlyPaths.includes(memReal), 'start: the link target is in readonlyPaths');
    assert.ok(!start.readwritePaths.includes(memReal) && !start.readonlyPaths.includes(memLink), 'start: not writable, not the link');
    on = scenario !== 'none'; // after start: the folder (and its link) now lead elsewhere, differ by case, or cannot be read
    ad.setPermMode(sid, 'ask');
    const all = await updatesOf(fake, sid, 2);
    assert.ok(all.length >= 2, 'the mode change sent a second config');
    const last = all[all.length - 1]!.userPolicy.filesystem;
    const granted = [...last.readonlyPaths, ...last.readwritePaths];
    assert.ok(!last.readwritePaths.includes(memReal) && !last.readwritePaths.includes(DOCS), 'ask: the memory folder is never writable');
    assert.ok(!granted.includes(DOCS), 'nothing new: the swapped target is never granted');
    if (scenario === 'none') assert.ok(last.readonlyPaths.includes(memReal), 'unchanged: kept at the mode change');
    else if (scenario === 'swap') assert.ok(!granted.includes(memReal), 'swap: a folder whose real path changed is dropped');
    else if (scenario === 'case') assert.ok(!granted.includes(memReal), 'case: a real path that differs only by case is dropped');
    else assert.ok(!granted.includes(memReal), `${scenario}: an unreadable folder is dropped`);
  }
}

if (MUT) {
  adapter().then(
    () => {
      console.error(`mutant ${MUT} SURVIVED`);
      process.exit(0);
    },
    (e) => {
      console.error(String((e as Error)?.message ?? e));
      process.exit(7);
    },
  );
} else {
  adapter()
    .then(() => {
      // every mutant must be killed by its OWN assert (exit 7 and its text); a missing patch anchor is exit 9 and fails the run
      const run = (name: string): { status: number | null; stderr: string } => spawnSync(process.execPath, [__filename], { env: { ...process.env, T621_MUT: name }, encoding: 'utf8' });
      const self = run('selfTestMissingAnchor');
      assert.strictEqual(self.status, 9, `self-test: a missing patch anchor must exit 9, never count as a kill (status ${self.status})`);
      for (const [name, m] of Object.entries(PATCHES)) {
        const r = run(name);
        assert.notStrictEqual(r.status, 9, `mutant ${name}: its patch anchor is missing in the compiled copilot.js`);
        assert.strictEqual(r.status, 7, `mutant ${name} must fail the adapter test (status ${r.status}): ${(r.stderr || '').slice(0, 300)}`);
        assert.ok(r.stderr.includes(m.kill), `mutant ${name} must die at '${m.kill}', not elsewhere: ${r.stderr.slice(0, 300)}`);
      }
      console.log('copilot memory sandbox (spec 116 T621): all checks passed');
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
