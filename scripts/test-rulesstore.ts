/**
 * Spec 114 T003, T005 (FR-001, FR-002, FR-006, FR-071): `RulesStore` on an injected in-memory file system. `npm run test:rulesstore`. No disk, no credits.
 * Token-like data is built at run time; hidden characters are \u escapes.
 *
 * Mutants (each applied to the COMPILED `dist-scripts/src/main/rulesstore.js` as a text replacement written beside it; the sections run again and the
 * named section must fail; an anchor that no longer matches fails loudly):
 *   written without mode 0600 -> fileMode; written in place (no temp, no rename) -> atomic; an orphan entry kept -> orphans; a damaged file throws at start -> badFile;
 *   an entry holding a token kept at load -> loadMask; rules kept after the floor is deleted -> dropFloor; a failed delete drops them (dropFloor ignores the write) -> dropFloor;
 *   a newer file read as ours -> badFile; the unmasked text stored -> put.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import * as real from '../src/main/rulesstore';

type Api = typeof real;
let n = 0;
const ok = (c: unknown, m: string): void => { n++; assert.ok(c, m); };
const eq = <T>(a: T, b: T, m: string): void => { n++; assert.deepStrictEqual(a, b, m); };
const F = path.join('userData', 'durbar-rules.json');
const tok = 'ghp' + '_' + 'abcdefghijklmnopqrstuvwxyz0123456789';

/** An in-memory `TeamFs`: files with a mode, a bytes-read counter, a failing rename or write on demand. */
class MemFs {
  files = new Map<string, { data: Buffer; mode: number; size?: number; mt?: number }>();
  openFails = 0; dirModes: number[] = []; static tick = 0;
  failRename = false; failWrite = false; bytesRead = 0; writes: { file: string; mode: number; flag: string }[] = []; renames: [string, string][] = [];
  private fds = new Map<number, string>(); private nextFd = 3;
  set(file: string, text: string | Buffer): void { this.files.set(file, { data: Buffer.from(text), mode: 0o644, mt: ++MemFs.tick }); }
  text(file: string): string | undefined { return this.files.get(file)?.data.toString('utf8'); }
  names(): string[] { return [...this.files.keys()].sort(); }
  mkdirSync(_d: string, o: { mode: number }): void { this.dirModes.push(o.mode); }
  dirs = new Set<string>(); denied = false; /** Windows: no `O_NOFOLLOW`, so the open follows a dangling link and finds no file (ENOENT) */ followLinks = false;
  private deny(): void { if (this.denied) throw Object.assign(new Error('no permission'), { code: 'EACCES' }); }
  lstatSync(p: string): { isFile(): boolean } {
    this.deny();
    if (this.dirs.has(p) || this.dangling.has(p)) return { isFile: () => false };
    if (!this.files.has(p)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    return { isFile: () => true };
  }
  /** dangling symlinks: `lstat` sees them, `stat` and `exists` (which follow) do not, `open` with O_NOFOLLOW says ELOOP */
  dangling = new Set<string>();
  statSync(p: string): { isFile(): boolean } { if (!this.files.has(p)) throw Object.assign(new Error('missing'), { code: 'ENOENT' }); return { isFile: () => true }; }
  writeFileSync(file: string, data: string, o: { mode: number; flag: string }): void {
    this.writes.push({ file, mode: o.mode, flag: o.flag });
    if (o.flag === 'wx' && this.files.has(file)) throw Object.assign(new Error('exists'), { code: 'EEXIST' });
    if (this.failWrite) { this.files.set(file, { data: Buffer.from(data.slice(0, 10)), mode: o.mode }); throw Object.assign(new Error('disk'), { code: 'ENOSPC' }); }
    const old = this.files.get(file);
    this.files.set(file, { data: Buffer.from(data), mode: old ? old.mode : o.mode, mt: ++MemFs.tick });
  }
  fsyncs: string[] = []; log: string[] = [];
  fsyncFile(file: string): void { this.fsyncs.push(file); this.log.push('fsync ' + file); }
  flushDir(dir: string): void { this.log.push('flushdir ' + dir); }
  readdirSync(dir: string): string[] { this.deny(); return [...this.names(), ...this.dirs, ...this.dangling].filter((x) => path.dirname(x) === dir).map((x) => path.basename(x)); }
  renameSync(from: string, to: string): void {
    this.renames.push([from, to]); this.log.push('rename ' + from);
    if (this.failRename && to === F) throw Object.assign(new Error('rename'), { code: 'EPERM' });
    if (this.dangling.has(from)) { this.dangling.delete(from); this.dangling.add(to); return; }
    if (this.dirs.has(from)) { this.dirs.delete(from); this.dirs.add(to); return; }
    const f = this.files.get(from);
    if (!f) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
    this.dangling.delete(to);
    this.files.delete(from); this.files.set(to, f);
  }
  /** ENOENT when nothing is there, as the real `unlink`. A folder is removed here (the old fake's rule, which lets the 'prune counts and removes folders' mutant show); the real folder case (EISDIR, kept) is in test-unlinksites. */
  unlinkSync(p: string): void {
    if (!this.files.has(p) && !this.dirs.has(p) && !this.dangling.has(p)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    this.files.delete(p); this.dirs.delete(p); this.dangling.delete(p);
  }
  openSync(file: string): number {
    this.deny();
    if (this.dangling.has(file)) throw Object.assign(new Error(this.followLinks ? 'missing' : 'loop'), { code: this.followLinks ? 'ENOENT' : 'ELOOP' });
    if (!this.files.has(file)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    if (this.openFails > 0 && file === F) { this.openFails--; throw Object.assign(new Error('held'), { code: 'EBUSY' }); }
    const fd = this.nextFd++; this.fds.set(fd, file); return fd;
  }
  fstatSync(fd: number): { isFile(): boolean; size: number; nlink: number } {
    const f = this.files.get(this.fds.get(fd)!)!;
    return { isFile: () => true, size: f.size ?? f.data.length, nlink: 1 };
  }
  readSync(fd: number, buf: Buffer, off: number, len: number, pos: number): number {
    const f = this.files.get(this.fds.get(fd)!)!;
    const k = Math.max(0, Math.min(len, f.data.length - pos));
    f.data.copy(buf, off, pos, pos + k); this.bytesRead += k; return k;
  }
  afterRead: (() => void) | undefined;
  closeSync(fd: number): void { const f = this.fds.get(fd); this.fds.delete(fd); if (f === F && this.afterRead) { const h = this.afterRead; this.afterRead = undefined; h(); } }
}

const KEYS = { O_RDONLY: 0 };
let clock = 1_700_000_000_000;
const pauses: number[] = [];
const GROUND = 'ground', FA = 'f-aaaaaaaa', FB = 'f-bbbbbbbb';
let known = new Set([GROUND, FA, FB]);
const make = (m: MemFs, api: Api, platform: NodeJS.Platform = 'linux'): InstanceType<Api['RulesStore']> =>
  new api.RulesStore(F, { fs: m, flags: KEYS, now: () => (clock += 1000), pid: 4242, alive: () => false, pause: (ms) => { pauses.push(ms); }, platform, isFloor: (id) => known.has(id) });
const doc = (o: Record<string, unknown>): string => JSON.stringify({ version: 1, ...o }, null, 1) + '\n';
const bad = (m: MemFs): string[] => [...m.names(), ...m.dirs, ...m.dangling].filter((x) => x.includes('.bad-'));
const fileJson = (m: MemFs): { version: number; general?: { text: string }; floors: { floor: string; text: string }[] } => JSON.parse(m.text(F)!);

type FoldersMod = typeof import('../src/main/folders');
const sections: Record<string, (a: Api, fo?: FoldersMod) => void> = {
  put: (a) => {
    known = new Set([GROUND, FA, FB]);
    const m = new MemFs(); const s = make(m, a);
    let changes = 0; s.setOnChange(() => { changes++; });
    eq(s.get(), { general: { text: '', from: 'own', send: true, chars: 0, lines: 0 }, floors: [] }, 'a new store is empty and notices nothing');
    const r = s.put('general', 'Be brief.\r\nAsk first.');
    ok(r.ok && (r as { state: { general: { text: string; chars: number; lines: number } } }).state.general.text === 'Be brief.\nAsk first.' && changes === 1, 'a put stores LF text, answers the state and signals once');
    ok(s.put(FA, 'Floor A rules').ok && s.put(GROUND, 'Ground rules').ok, 'floor puts');
    eq(fileJson(m), { version: 1, general: { text: 'Be brief.\nAsk first.' }, floors: [{ floor: FA, text: 'Floor A rules' }, { floor: GROUND, text: 'Ground rules' }] }, 'the file holds the version, the general text and the floors, nothing else');
    ok(!/\r/.test(m.text(F)!) && m.text(F)!.endsWith('\n') && !m.text(F)!.includes('userData'), 'LF only, no path stored (FR-071)');
    eq(s.text(FA), 'Floor A rules', 'text(scope)'); eq(s.text(FB), '', 'text of a floor with none is empty');
    const v = s.get().floors.find((f) => f.floor === FA)!;
    ok(v.chars === 13 && v.lines === 1 && v.from === 'own' && v.send === true, 'the entry view has counts');
    ok(s.put(FA, 'Changed').ok && s.text(FA) === 'Changed' && s.get().floors.length === 2, 'an edit replaces the entry');
    ok(s.put(FA, '  \n ').ok && s.text(FA) === '' && fileJson(m).floors.length === 1, 'empty text removes the entry');
    const w = m.writes.length, c0 = changes;
    for (const sc of ['nope', FB + 'x', 'f-zzzzzzzz', 7, undefined, '__proto__', null, 'x'.repeat(100)]) {
      const e = s.put(sc, 'x') as { ok: boolean; error?: string };
      ok(!e.ok && /^Scope:/.test(e.error!) && !e.error!.includes(String(sc)), 'an unknown or bad scope is refused, the value never echoed');
    }
    for (const tx of [7, 'x'.repeat(4001), '<system>', 'a\u200bb', undefined]) ok(!s.put('general', tx).ok, 'a bad text is refused');
    known.delete(FB); ok(!s.put(FB, 'x').ok, 'a floor the folder store no longer has is refused'); known.add(FB);
    ok(m.writes.length === w && changes === c0, 'a refused put writes nothing and signals nothing');
  },
  mask: (a) => {
    known = new Set([GROUND]);
    const m = new MemFs(); const s = make(m, a); const w = m.writes.length;
    const r = s.put('general', 'Use ' + tok + ' to build.') as { ok: boolean; masked?: string };
    ok(!r.ok && typeof r.masked === 'string' && r.masked.includes('[redacted]') && !r.masked.includes(tok), 'masking would change the text: nothing is stored, the answer carries the masked text');
    ok(m.writes.length === w && m.text(F) === undefined && s.text('general') === '', 'nothing was written (M1)');
    ok(s.put('general', r.masked!).ok && !m.text(F)!.includes(tok), 'the masked text can be saved');
  },
  fileMode: (a) => {
    known = new Set([GROUND]);
    const m = new MemFs(); const s = make(m, a, 'linux'); s.put('general', 'x');
    ok(m.writes.length > 0 && m.writes.every((w) => w.mode === 0o600 && w.flag === 'wx'), 'every write is a new file with mode 0600 (POSIX)');
    ok(m.files.get(F)!.mode === 0o600, 'the stored file has mode 0600');
    ok(m.dirModes.every((d) => d === 0o700), 'the folder is made 0700');
    const w = new MemFs(); const sw = make(w, a, 'win32'); ok(sw.put('general', 'x').ok && JSON.parse(w.text(F)!).general.text === 'x', 'win32: the same write works (the mode is ignored by the platform, FR-071)');
  },
  atomic: (a) => {
    known = new Set([GROUND]);
    const m = new MemFs(); const s = make(m, a); s.put('general', 'one');
    ok(m.writes.every((w) => w.file !== F) && m.renames.some(([from, to]) => to === F && from !== F && from.endsWith('.4242.tmp')), 'written to a temp file, then renamed over the file');
    ok(m.log.some((l) => l.startsWith('fsync ')) , 'the temp file is flushed before the rename');
    m.failWrite = true;
    const r = s.put('general', 'two');
    ok(!r.ok && (r as { error: string }).error === a.SAVE_FAILED && s.text('general') === 'one' && fileJson(m).general!.text === 'one', 'a failed write keeps the old file and the old memory');
    ok(!m.names().some((x) => x.endsWith('.tmp')), 'no temp file stays after a failure');
    m.failWrite = false; m.failRename = true;
    ok(!s.put('general', 'three').ok && fileJson(m).general!.text === 'one' && !m.names().some((x) => x.endsWith('.tmp')), 'a failed rename keeps the old file and leaves no temp');
    m.failRename = false;
    m.set(F + '.999.tmp', 'stale'); m.set(F + '.4242.tmp', 'own');
    make(m, a);
    ok(m.text(F + '.999.tmp') === undefined, 'a dead process\'s temp file is removed at start');
  },
  badFile: (a) => {
    known = new Set([GROUND]);
    const cases: [string, (m: MemFs) => void][] = [
      ['not JSON', (m) => m.set(F, '{"version": 1, "general": ')], ['not UTF-8', (m) => m.set(F, Buffer.from([0x7b, 0xff, 0xfe, 0x7d]))], ['an array', (m) => m.set(F, '[]')],
      ['no version', (m) => m.set(F, '{"general":{"text":"x"}}')], ['a newer version', (m) => m.set(F, doc({ version: 2, general: { text: 'x' } }))],
      ['a huge file', (m) => m.set(F, Buffer.alloc(600 * 1024, 0x20))], ['a link', (m) => { m.dangling.add(F); }],
    ];
    for (const [name, setup] of cases) {
      const m = new MemFs(); setup(m);
      let s: InstanceType<Api['RulesStore']> | undefined;
      try { s = make(m, a); } catch { ok(false, name + ': the start must not throw'); }
      ok(s!.text('general') === '' && s!.get().floors.length === 0, name + ': the store starts empty');
      ok(!m.files.has(F) && !m.dirs.has(F) && !m.dangling.has(F) && bad(m).length === 1, name + ': the file is set aside as .bad-<time>');
      ok(bad(m).length === 1 && /durbar-rules\.bad-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json$/.test(bad(m)[0]), name + ': named .bad-<UTC time>');
      ok(s!.put('general', 'fresh').ok && fileJson(m).general!.text === 'fresh', name + ': saving works afterwards');
    }
    const m1 = new MemFs(); m1.set(F, '{"nope'); const s1 = make(m1, a);
    ok(s1.get().setAside === true && s1.get().setAside === undefined, 'a set-aside file is said once');
    const aside = m1.text(bad(m1)[0]); ok(aside === '{"nope', 'the bad file is kept whole');
    const m2 = new MemFs(); m2.set(F, 'x'); m2.denied = true;
    const s2 = make(m2, a);
    ok(s2.get().blocked === true && !s2.put('general', 'x').ok, 'a file that cannot be read or moved blocks saving and never throws');
    const m3 = new MemFs();
    for (let i = 0; i < 8; i++) { m3.set(F, 'bad' + i); make(m3, a); }
    ok(bad(m3).length === a.KEEP_BAD, 'only the newest ' + a.KEEP_BAD + ' set-aside files stay');
  },
  loadMask: (a) => {
    known = new Set([GROUND, FA]);
    const m = new MemFs();
    m.set(F, doc({ general: { text: 'Keep me.' }, floors: [{ floor: FA, text: 'Has ' + tok + ' inside' }, { floor: GROUND, text: 'Fine' }, { floor: GROUND, text: 'Duplicate' }, { floor: 'x', text: 'y' }] }));
    const s = make(m, a);
    ok(s.text(FA) === '' && s.text(GROUND) === 'Fine' && s.text('general') === 'Keep me.', 'an entry that masking changes, a duplicate and a bad id are dropped; the rest is kept');
    const g = s.get(); ok(g.dropped === 3 && s.get().dropped === undefined, 'dropped entries are counted once');
    ok(bad(m).length === 1 && m.text(bad(m)[0])!.includes(tok), 'the original file is kept aside');
    ok(!m.text(F)!.includes(tok), 'the file now written holds no token');
    const m2 = new MemFs(); m2.set(F, doc({ general: { text: 'ok' } })); const s2 = make(m2, a);
    ok(s2.get().dropped === undefined && bad(m2).length === 0 && m2.writes.length === 0, 'a clean file is left alone (no write at start)');
    const m3 = new MemFs(); m3.set(F, doc({ general: { text: 'x'.repeat(2001), from: 'file' }, floors: [{ floor: GROUND, text: 'ok', from: 'file', send: true }] })); const s3 = make(m3, a);
    ok(s3.text('general') === '' && s3.get().floors[0].from === 'file' && s3.state().floors[0].send === true, 'an imported entry is held to the imported limit and keeps its marks');
    ok(s3.put(GROUND, 'edited').ok && s3.state().floors[0].from === 'own' && s3.state().floors[0].send === true && fileJson(m3).floors[0] && !('from' in fileJson(m3).floors[0]), 'an edit clears the imported mark');
  },
  orphans: (a) => {
    known = new Set([GROUND, FA]);
    const m = new MemFs(); m.set(F, doc({ floors: [{ floor: GROUND, text: 'g' }, { floor: FA, text: 'a' }, { floor: FB, text: 'gone' }] }));
    const s = make(m, a);
    ok(s.get().floors.length === 3, 'the constructor cannot judge floors (FolderStore has not loaded yet)');
    let changes = 0; s.setOnChange(() => { changes++; });
    ok(s.dropOrphans() === 1 && s.text(FB) === '' && s.text(FA) === 'a' && changes === 1, 'dropOrphans drops the floor that is gone and says so');
    ok(!fileJson(m).floors.some((f) => f.floor === FB), 'the file is written without it');
    ok(s.get().dropped === 1 && s.get().dropped === undefined, 'the count is said once');
    ok(s.dropOrphans() === 0 && changes === 1, 'nothing more to drop');
  },
  dropFloor: (a) => {
    known = new Set([GROUND, FA]);
    const m = new MemFs(); const s = make(m, a); s.put(FA, 'a'); s.put(GROUND, 'g');
    let changes = 0; s.setOnChange(() => { changes++; });
    ok(s.dropFloor(FA) === true && s.text(FA) === '' && s.text(GROUND) === 'g' && !fileJson(m).floors.some((f) => f.floor === FA) && changes === 1, 'a deleted floor takes its rules; the others stay');
    const w = m.writes.length; ok(s.dropFloor(FA) === true && s.dropFloor(FB) === true && m.writes.length === w && changes === 1, 'a floor with no rules: nothing written');
    m.failWrite = true; ok(s.dropFloor(GROUND) === false && s.text(GROUND) === 'g', 'a failed write keeps the rules and says so');
    m.failWrite = false;
    // the wiring of floors:delete: the drop runs only after FolderStore.deleteFloor succeeded
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'ipc', 'floors.ts'), 'utf8');
    ok(wired(src), 'floors:delete drops the rules after a successful delete');
  },
  // review of slice A: a folder store that failed to read its file knows the ground floor only; that must never delete the rules of the other floors
  folderLoad: (a, fo) => {
    const os = require('os') as typeof import('os');
    const { FolderStore } = fo ?? (require('../src/main/folders') as FoldersMod);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-rules-fl-'));
    try {
      const folders = path.join(dir, 'durbar-folders.json'), rules = path.join(dir, 'durbar-rules.json');
      const seed = new FolderStore(folders); seed.load();
      const made = seed.createFloor('Client A');
      const id = made.doc.floors.find((f) => f.id !== GROUND)!.id;
      const rs0 = new a.RulesStore(rules, { isFloor: (x) => x === GROUND || x === id });
      ok(rs0.put(id, 'Client A rules').ok && rs0.put('general', 'General').ok, 'setup: rules on a real floor');
      const before = fs.readFileSync(rules);
      const attempt = (setup: () => void, want: 'read' | 'missing' | 'failed'): InstanceType<Api['RulesStore']> => {
        setup();
        const fsr = new FolderStore(folders); fsr.load();
        ok(fsr.lastLoad === want, `FolderStore.load reports ${want}`);
        const rs = new a.RulesStore(rules, { isFloor: (x) => fsr.floors().floors.some((f) => f.id === x) });
        a.dropOrphansAfterLoad(fsr.lastLoad, rs);
        return rs;
      };
      const good = fs.readFileSync(folders);
      let rs = attempt(() => {}, 'read');
      ok(rs.text(id) === 'Client A rules' && fs.readFileSync(rules).equals(before), 'the folders file was read and the floor exists: rules kept, file untouched');
      rs = attempt(() => fs.writeFileSync(folders, '{"floors": [damaged'), 'failed');
      ok(fs.readFileSync(rules).equals(before) && rs.text(id) === 'Client A rules', 'a damaged folders file keeps every floor\'s rules on disk, byte for byte');
      rs = attempt(() => { fs.rmSync(folders); fs.mkdirSync(folders); }, 'failed');
      ok(fs.readFileSync(rules).equals(before), 'a folders file that cannot be read (a folder in its place, as a lock would) keeps the rules on disk');
      const gfloors = JSON.parse(good.toString()).floors as unknown[];
      for (const [name, body] of [['floors is not a list', { version: 1, floors: 'x', folders: [] }], ['no floors key', { version: 1, folders: [] }], ['a newer version (99)', { version: 99, floors: gfloors, folders: [] }],
        ['no version', { floors: gfloors, folders: [] }], ['one floor entry invalid', { version: 1, floors: [...gfloors, { id: 'not a floor id', name: 'Broken' }], folders: [] }], ['a duplicate floor entry', { version: 1, floors: [...gfloors, gfloors[1]], folders: [] }]] as [string, unknown][]) {
        rs = attempt(() => { fs.rmSync(folders, { recursive: true, force: true }); fs.writeFileSync(folders, JSON.stringify(body)); }, 'failed');
        ok(fs.readFileSync(rules).equals(before) && rs.text(id) === 'Client A rules' && !fs.readdirSync(dir).some((x) => x.includes('.bad-')), `folders file with ${name}: the rules stay on disk, byte for byte`);
      }
      rs = attempt(() => { fs.rmSync(folders, { recursive: true }); }, 'missing');
      ok(fs.readFileSync(rules).equals(before), 'a missing folders file does not drop rules either');
      attempt(() => fs.writeFileSync(folders, good), 'read');
      const gone = new FolderStore(folders); gone.load(); gone.deleteFloor(id);
      rs = attempt(() => {}, 'read');
      ok(rs.text(id) === '' && !fs.readFileSync(rules, 'utf8').includes('Client A rules') && rs.text('general') === 'General', 'a floor that is really gone (the file was read) loses its rules');
      ok(rs.get().dropped === 1, 'and the drop is counted');
      const copies = fs.readdirSync(dir).filter((x) => /^durbar-rules\.bad-.*\.json$/.test(x));
      ok(copies.length === 1 && fs.readFileSync(path.join(dir, copies[0])).equals(before), 'a real drop first keeps a copy of the old file as .bad-<time>, byte for byte (undo by hand)');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
};
/** `floors:delete` calls `dropFloor` only after `deleteFloor`, and only when it succeeded */
export const wired = (src: string): boolean => {
  const i = src.indexOf("ipcHandle('floors:delete'");
  const block = i < 0 ? '' : src.slice(i, src.indexOf('});', i));
  const d = block.indexOf('deleteFloor('), r = block.indexOf('dropFloor(');
  return d >= 0 && r > d && /r\?\.ok/.test(block.slice(d, r));
};

const run = (api: Api, fo?: FoldersMod): string[] => {
  const failed: string[] = [];
  for (const [name, fn] of Object.entries(sections)) { try { fn(api, fo); } catch (e) { if (!(e instanceof assert.AssertionError)) throw e; failed.push(name); } }
  return failed;
};
for (const [name, fn] of Object.entries(sections)) { try { fn(real); } catch (e) { console.error('section ' + name + ' failed'); throw e; } }
const checks = n;

// the real file system, once: mode 0600 on POSIX, a link is set aside (POSIX), a round trip through a restart
{
  const os = require('os') as typeof import('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-rules-'));
  try {
    known = new Set([GROUND]);
    const file = path.join(dir, 'durbar-rules.json');
    const s = new real.RulesStore(file, { isFloor: (id) => known.has(id) });
    ok(s.put('general', 'Real disk.').ok && s.put(GROUND, 'Ground').ok, 'real fs: puts');
    if (process.platform !== 'win32') ok((fs.statSync(file).mode & 0o777) === 0o600, 'real fs: mode 0600');
    const s2 = new real.RulesStore(file, { isFloor: (id) => known.has(id) });
    ok(s2.text('general') === 'Real disk.' && s2.text(GROUND) === 'Ground', 'real fs: a restart reads it back');
    {
      fs.rmSync(file); fs.mkdirSync(file);
      const s4 = new real.RulesStore(file, { isFloor: (id) => known.has(id) });
      ok(s4.text('general') === '' && fs.statSync(file, { throwIfNoEntry: false }) === undefined && fs.readdirSync(dir).some((x) => x.includes('.bad-')), 'real fs: a folder in the way is set aside');
      fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
      new real.RulesStore(file, { isFloor: (id) => known.has(id) }).put('general', 'again');
    }
    if (process.platform !== 'win32') {
      const target = path.join(dir, 'elsewhere.json'); fs.writeFileSync(target, doc({ general: { text: 'linked' } }));
      fs.rmSync(file); fs.symlinkSync(target, file);
      const s3 = new real.RulesStore(file, { isFloor: (id) => known.has(id) });
      ok(s3.text('general') === '' && fs.readdirSync(dir).some((x) => x.includes('.bad-')) && fs.readFileSync(target, 'utf8').includes('linked'), 'real fs: a linked file is not followed, it is set aside; the target is untouched');
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ---- mutants ----
const mainDir = path.join(__dirname, '..', 'src', 'main'), sharedDir = path.join(__dirname, '..', 'src', 'shared');
const storeJs = fs.readFileSync(path.join(mainDir, 'rulesstore.js'), 'utf8');
const rulesJs = fs.readFileSync(path.join(sharedDir, 'rules.js'), 'utf8');
type Edit = [string, string];
const foldersJs = fs.readFileSync(path.join(mainDir, 'folders.js'), 'utf8');
const mutants: { name: string; store?: Edit[]; rules?: Edit[]; folders?: Edit[]; breaks: string }[] = [
  { name: 'lastLoad is read for any version (a newer build\'s file)', folders: [['j.version === 1 && ', '']], breaks: 'folderLoad' },
  { name: 'lastLoad is read although a floor entry was dropped', folders: [['whole = this.floorsDoc.floors.length === j.floors.length + (hasGround ? 0 : 1);', 'whole = true;']], breaks: 'folderLoad' },
  { name: 'dropOrphans rewrites the file without keeping a copy', store: [['this.backup() && ', '']], breaks: 'folderLoad' },
  { name: 'written without mode 0600', store: [['{ mode: m, flag: \'wx\' }', '{ mode: 0o644, flag: \'wx\' }']], breaks: 'fileMode' },
  { name: 'written in place (no temp, no rename)', store: [["(0, atomicwrite_1.atomicWriteSync)(this.file, JSON.stringify(doc, null, 1) + '\\n', this.atomicIo(), { tmp });", "this.fs.writeFileSync(this.file, JSON.stringify(doc, null, 1) + '\\n', { mode: 0o600, flag: 'w' });"]], breaks: 'atomic' },
  { name: 'an orphan entry kept', store: [['this.held.floors.filter((f) => this.isFloor(f.floor))', 'this.held.floors.filter(() => true)']], breaks: 'orphans' },
  { name: 'a damaged file throws at start', store: [['catch { /* not UTF-8 or not JSON: a bad file */ }', 'catch (e) { throw e; }'], ['this.blocked = true; // never throws at the start', 'throw new Error("start");']], breaks: 'badFile' },
  { name: 'an entry holding a token kept at load', rules: [['if (!c.ok || c.changed)', 'if (!c.ok)']], breaks: 'loadMask' },
  { name: 'rules kept after the delete', store: [['if (!this.commit(this.without(floor)))', 'if (!this.commit(this.held))']], breaks: 'dropFloor' },
  { name: 'a failed delete write reported as done (rules lost in memory only)', store: [['if (!this.commit(this.without(floor)))', 'if (this.commit(this.without(floor)) && false)']], breaks: 'dropFloor' },
  { name: 'dropOrphans runs after a failed folders read too', store: [["load === 'read' && rules", "load !== 'missing' && rules"]], breaks: 'folderLoad' },
  { name: 'dropOrphans runs whenever a load happened (missing too)', store: [["load === 'read' && rules", 'load !== undefined && rules']], breaks: 'folderLoad' },
  { name: 'the unmasked text stored (the held save skipped)', store: [['if (c.changed)', 'if (false)']], breaks: 'mask' },
];
let killed = 0;
for (const m of mutants) {
  let st = storeJs, ru = rulesJs;
  for (const [from, to] of m.store ?? []) { assert.ok(st.includes(from), 'mutant anchor not found: ' + m.name + ' / ' + from); st = st.split(from).join(to); }
  for (const [from, to] of m.rules ?? []) { assert.ok(ru.includes(from), 'mutant anchor not found: ' + m.name + ' / ' + from); ru = ru.split(from).join(to); }
  const fs1 = path.join(mainDir, `rulesstore.mutant-${process.pid}.js`), fr = path.join(sharedDir, `rules.mutant-${process.pid}.js`), ff = path.join(mainDir, `folders.mutant-${process.pid}.js`);
  let fo = foldersJs;
  for (const [from, to] of m.folders ?? []) { assert.ok(fo.includes(from), 'mutant anchor not found: ' + m.name); fo = fo.split(from).join(to); }
  fs.writeFileSync(ff, fo);
  fs.writeFileSync(fr, ru);
  fs.writeFileSync(fs1, st.split('require("../shared/rules")').join(`require("../shared/rules.mutant-${process.pid}")`));
  try {
    delete require.cache[fs1]; delete require.cache[fr];
    delete require.cache[ff];
    const api = require(fs1) as Api;
    const failed = run(api, m.folders ? (require(ff) as FoldersMod) : undefined);
    assert.ok(failed.includes(m.breaks), `mutant NOT killed by section ${m.breaks}: ${m.name} (failed: ${failed.join(',') || 'none'})`);
    killed++;
  } finally { fs.rmSync(fs1, { force: true }); fs.rmSync(fr, { force: true }); fs.rmSync(ff, { force: true }); }
}
// the wiring of floors:delete, as a source test: a drop before the delete, or without checking it worked, is caught
{
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'ipc', 'floors.ts'), 'utf8');
  assert.ok(wired(src), 'floors:delete wiring');
  assert.ok(!wired(src.replace('deps.getRulesStore?.()?.dropFloor(id);', '')), 'mutant: the drop is gone -> caught (dropFloor wiring)');
  assert.ok(!wired(src.replace('if (r?.ok && typeof id === \'string\')', 'if (typeof id === \'string\')')), 'mutant: the drop runs even when the delete failed -> caught (dropFloor wiring)');
  killed += 2;
}
assert.strictEqual(killed, mutants.length + 2);
console.log(`test-rulesstore: ${checks} checks passed, ${killed} mutants killed`);
