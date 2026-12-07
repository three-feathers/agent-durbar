/**
 * Spec 116 T621: the office memory folder is READ-ONLY in Copilot's own sandbox (Read-only and Ask first), with the roots' secret
 * filters. Fakes only: no Copilot, no account, no credits. Part of `npm run test:runtime-sandbox`.
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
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
assert.ok(src.includes('extraRead: live.memoryRoots ?? []'), 'copilot.ts passes the live session memory roots, resolved at start');
assert.ok(src.includes('memoryRoots: sandboxRoots(options.readOnlyFolders, this.sandboxRealpath)'), 'the session keeps the memory roots resolved from the start options');
assert.ok(!src.includes('sandboxRoots(live.readOnlyFolders'), 'a mode change never re-resolves');
{
  // mutant modeChangeReresolves: the same greps fail on a copilot.ts that re-resolves at a mode change
  const mut = src.replace('extraRead: live.memoryRoots ?? []', 'extraRead: sandboxRoots(live.readOnlyFolders ?? [], this.sandboxRealpath)');
  assert.ok(!mut.includes('extraRead: live.memoryRoots ?? []') && mut.includes('sandboxRoots(live.readOnlyFolders'), 'modeChangeReresolves is caught by the wiring checks');
}

async function adapter(): Promise<void> {
  const os = await import('os');
  const { FakeClient, FakeCopilot } = await import('./fakes/copilot-sdk');
  const ws = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-copilot-mem-')));
  const memReal = path.join(ws, 'mem-real');
  fs.mkdirSync(memReal);
  const memLink = path.join(ws, 'mem-link');
  fs.symlinkSync(memReal, memLink, 'junction');
  for (const mode of ['read-only', 'ask'] as const) {
    const fake = new FakeClient();
    class A extends FakeCopilot {
      constructor() {
        super(fake);
        this.sandboxPlatform = 'linux';
        this.sandboxHome = () => '/home/me';
        this.sandboxPathDirs = () => [];
        this.sandboxRealpath = (p) => fs.realpathSync.native(p);
        this.sandboxTimeoutMs = 50;
      }
    }
    const ad = new A();
    const sid = await ad.start({ workspace: ws, quiet: true, permissionMode: mode, readOnlyFolders: [memLink, '/home/me/../etc/..'] });
    const u = fake.sessions.get(sid)!.calls.filter((c) => c.name === 'options.update' && (c.args[0] as { sandboxConfig?: unknown }).sandboxConfig).map((c) => c.args[0] as { sandboxConfig: Cfg });
    assert.strictEqual(u.length, 1, `${mode}: one update`);
    const fsys = u[0].sandboxConfig!.userPolicy.filesystem;
    assert.ok(fsys.readonlyPaths.includes(memReal), `${mode}: the link target is in readonlyPaths`);
    assert.ok(!fsys.readwritePaths.includes(memReal) && !fsys.readonlyPaths.includes(memLink), `${mode}: not writable, not the link`);
  }
}
async function swapped(): Promise<void> {
  // a link swapped after start (into a credential folder) changes nothing at a mode change
  const os = await import('os');
  const { FakeClient, FakeCopilot } = await import('./fakes/copilot-sdk');
  const ws = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-copilot-swap-')));
  const memReal = path.join(ws, 'mem-real');
  fs.mkdirSync(memReal);
  const memLink = path.join(ws, 'mem-link');
  fs.symlinkSync(memReal, memLink, 'junction');
  const fake = new FakeClient();
  let target: string | undefined;
  const ssh = '/home/me/' + HOME_SECRETS[0];
  class A extends FakeCopilot {
    constructor() {
      super(fake);
      this.sandboxPlatform = 'linux';
      this.sandboxHome = () => '/home/me';
      this.sandboxPathDirs = () => [];
      this.sandboxRealpath = (p) => (target && p === memLink ? target : fs.realpathSync.native(p));
      this.sandboxTimeoutMs = 50;
    }
  }
  const ad = new A();
  const sid = await ad.start({ workspace: ws, quiet: true, permissionMode: 'read-only', readOnlyFolders: [memLink] });
  target = ssh; // the swap
  ad.setPermMode(sid, 'ask');
  await new Promise((r) => setTimeout(r, 300));
  const us = fake.sessions.get(sid)!.calls.filter((c) => c.name === 'options.update' && (c.args[0] as { sandboxConfig?: unknown }).sandboxConfig).map((c) => (c.args[0] as { sandboxConfig: Cfg }).sandboxConfig!.userPolicy.filesystem);
  assert.ok(us.length >= 2, 'the mode change sent a second config');
  const last = us[us.length - 1];
  assert.ok(last.readonlyPaths.includes(memReal), 'the start-time path is kept');
  assert.ok(![...last.readonlyPaths, ...last.readwritePaths].includes(ssh), 'nothing new: the swapped target is not granted');
}
adapter().then(swapped).then(
  () => console.log('copilot memory sandbox (spec 116 T621): all checks passed'),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
