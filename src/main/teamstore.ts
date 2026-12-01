/**
 * Spec 111 FR-001, FR-003, FR-021 (T006): the one store of team templates, `<userData>/team-templates.json`. Written by main only. No Electron
 * import, no spawn, no shell; the file system is injected (`TeamFs`) so a test drives a fake, a crash and a huge file.
 *
 * Reused, not rebuilt (FR-031): `readCapped` (`src/shared/cappedread.ts`, the one capped no-follow read), the save steps of `SettingsStore.save`
 * (temp file, mode 0600, rename), the `.bad-<time>` set-aside of the schedules and notes stores (`schedules.ts` `setAside`), `checkTeamTemplate`
 * (the only reader of a template object, FR-010) and `nameKey` (names compared as the person reads them, FR-012).
 *
 * Constitution III: the store holds role briefs. Nothing here logs, and no error text carries a field's value, only fixed words and the
 * validator's own messages (which name a field, never its text).
 *
 * Limits (honest): the file mode 0600 applies on POSIX only; on Windows `mode` is ignored and the file has the folder's permissions (FR-155).
 * Not run on Windows or macOS here (the paths use `path.join`/`path.extname` only).
 */
import * as nodeFs from 'fs';
import { atomicWriteSync, pauseSync, pidAlive, renameRetrying, unlinkFile } from './atomicwrite';
import type { AtomicIo } from './atomicwrite';
import * as path from 'path';
import * as crypto from 'crypto';
import { readCapped, type CappedFs, type CappedFlags } from '../shared/cappedread';
import { checkTeamTemplate, copyName, LIMITS, type TeamMember, type TeamTemplate } from '../shared/teamtemplate';
import { nameKey } from '../shared/skeleton';
import { removeStaleTemps } from './schedules';

/** 50 templates of 8 members of 4,000 characters (up to 4 bytes each) stay far below this; a bigger file is not ours. */
export const MAX_STORE_BYTES = 16 * 1024 * 1024;

/** The calls used; `node:fs` fits. */
export interface TeamFs extends CappedFs {
  mkdirSync(dir: string, opts: { recursive: true; mode: number }): unknown;
  /** a link, a folder or a file: set-aside files are counted and removed only when they are regular files */
  lstatSync(p: string): { isFile(): boolean };
  writeFileSync(file: string, data: string, opts: { mode: number; flag: string }): void;
  /** flushes the temp file to disk before the rename (power loss); best effort */
  fsyncFile(file: string): void;
  /** flushes the folder after the rename (POSIX, best effort); absent: not flushed (spec 060 FR-482) */
  flushDir?(dir: string): void;
  readdirSync(dir: string): string[];
  renameSync(from: string, to: string): void;
  /** removes ONE file (`unlink`): a folder or a link to one is never removed, so a folder swapped in at the path keeps its content (Node 22's `rmSync` falls back to a recursive delete) */
  unlinkSync(p: string): void;
  /** Windows only: `unlinkFile` clears a read-only flag of a plain file once, then unlinks again */
  chmodSync?(p: string, mode: number): void;
}
export interface TeamStoreDeps {
  fs?: TeamFs; flags?: CappedFlags; now?: () => number; newId?: () => string; newMemberId?: () => string; pid?: number; alive?: (pid: number) => boolean;
  /** a short blocking pause (a held file, a Windows rename); injected so a test does not wait */
  pause?: (ms: number) => void; platform?: NodeJS.Platform;
}
/** A template as stored: main's metadata is always set (FR-003). */
export type StoredTemplate = TeamTemplate & { id: string; origin: 'own' | 'imported'; createdAt: number; updatedAt: number };
export type StoreResult<T> = ({ ok: true } & T) | { ok: false; errors: string[] };

export const realFs: TeamFs = {
  openSync: (f, fl) => nodeFs.openSync(f, fl), fstatSync: (fd) => nodeFs.fstatSync(fd), readSync: (fd, b, o, l, p) => nodeFs.readSync(fd, b, o, l, p), closeSync: (fd) => nodeFs.closeSync(fd),
  mkdirSync: (d, o) => nodeFs.mkdirSync(d, o), lstatSync: (p) => nodeFs.lstatSync(p), writeFileSync: (f, d, o) => nodeFs.writeFileSync(f, d, o),
  renameSync: (a, b) => nodeFs.renameSync(a, b), unlinkSync: (p) => nodeFs.unlinkSync(p), chmodSync: (p, m) => nodeFs.chmodSync(p, m), readdirSync: (d) => nodeFs.readdirSync(d),
  fsyncFile: (f) => { const fd = nodeFs.openSync(f, 'r+'); try { nodeFs.fsyncSync(fd); } finally { nodeFs.closeSync(fd); } },
  flushDir: process.platform === 'win32' ? undefined : (d) => { const fd = nodeFs.openSync(d, 'r'); try { nodeFs.fsyncSync(fd); } finally { nodeFs.closeSync(fd); } },
};
const FORMAT = 'agent-durbar-team-templates';
/** The newest schemaVersion this build writes. Older files are upgraded in memory by `MIGRATIONS[v]` (v -> v + 1), pure; none exists yet (FR-004). */
export const SCHEMA_VERSION = 1;
export const MIGRATIONS: Record<number, (doc: Record<string, unknown>) => Record<string, unknown>> = {};
/** how many `team-templates.bad-<time>.json` files are kept (each may hold briefs) */
export const KEEP_BAD = 5;
/** the fixed texts of a refused save (T007 tells `changed` and `failed` from a validation error by these) */
export const SAVE_FAILED = 'The team templates could not be saved.';
export const CHANGED = 'changed';
/** FR-002: a store-only member id, 128 random bits as hex (`MEMBER_ID_RE` of the validator) */
export const newMemberId = (): string => crypto.randomBytes(16).toString('hex');
const sha = (b: Buffer | string): string => crypto.createHash('sha256').update(b).digest('hex');
type Seen = { kind: 'hash'; hash: string } | { kind: 'busy' } | { kind: 'bad' };
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export class TeamTemplateStore {
  private items: StoredTemplate[] = [];
  private readonly fs: TeamFs;
  private readonly flags: CappedFlags;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly newMember: () => string;
  private readonly pid: number;
  private readonly alive: (pid: number) => boolean;
  private readonly pause: (ms: number) => void;
  private readonly platform: NodeJS.Platform;
  /** SHA-256 of the file's bytes as this store last read or wrote them (`none`: no file); a save that finds other bytes (another running instance) is refused */
  private fp: string | undefined = 'none';
  private toast = false;
  /** blocked: a file that could not be read at the load, or a bad file that could not be moved, and is still there; nothing is written over it. A save reads it again and may lift this (see `commit`). */
  private blocked = false;

  constructor(private readonly file: string, deps: TeamStoreDeps = {}) {
    this.fs = deps.fs ?? realFs;
    this.flags = deps.flags ?? nodeFs.constants;
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? (() => crypto.randomBytes(16).toString('hex'));
    this.newMember = deps.newMemberId ?? newMemberId;
    this.pid = deps.pid ?? process.pid;
    this.alive = deps.alive ?? pidAlive;
    this.pause = deps.pause ?? pauseSync;
    this.platform = deps.platform ?? process.platform;
    this.load();
  }

  /** True once after a bad file was set aside at load (the caller shows one toast, no content); false after that. */
  takeToast(): boolean {
    const t = this.toast;
    this.toast = false;
    return t;
  }

  /**
   * True while a file that could not be read at the load, or a bad file that could not be moved, is still in the way: the list shows the valid part and
   * a save reads the file again and either lifts this (readable and valid: reloaded, the save answers `changed`) or fails. Nothing re-checks between
   * saves, so the notice stays until a save finds the file readable (T007 shows a notice, not a toast).
   */
  isBlocked(): boolean { return this.blocked; }

  list(): StoredTemplate[] { return clone(this.items); }
  get(id: string): StoredTemplate | undefined {
    const t = this.items.find((x) => x.id === id);
    return t ? clone(t) : undefined;
  }

  /**
   * Create (no id) or update (a known id), from the window. Validated at level `own` (FR-010); an unknown id is refused (the window never
   * picks an id). A new template is always `own` (the value's `origin` is ignored); an update keeps the stored `origin` and `createdAt`
   * (FR-023). Nothing is written when the value is refused.
   */
  put(value: unknown): StoreResult<{ template: StoredTemplate }> {
    return this.write(value, false);
  }

  /**
   * The import path of main ONLY: creates a template with `origin: 'imported'` from a value main already built (checked at level `imported`,
   * FR-090..FR-098, then re-checked here at `own`: the store is the person's file). A value with an `id` is refused. T007 must not expose
   * this to the window.
   */
  putImported(value: unknown): StoreResult<{ template: StoredTemplate }> {
    return this.write(value, true);
  }

  /** A stored member always has one `memberId` of its own (spec 111, 2026-11-12): a member with none, or one another member of the template holds, gets a new one; its mark stays. */
  private ensureMemberIds(members: TeamMember[]): void {
    const seen = new Set<string>();
    for (const m of members) {
      if (m.memberId === undefined || seen.has(m.memberId)) m.memberId = this.newMember();
      seen.add(m.memberId);
    }
  }

  private write(value: unknown, imported: boolean): StoreResult<{ template: StoredTemplate }> {
    const r = checkTeamTemplate(value, 'own');
    if (!r.ok) return { ok: false, errors: r.errors };
    const t = r.template;
    if (imported) for (const m of t.members) m.memberId = this.newMember(); // a FRESH id for every member, whatever the caller passed (spec 111, review of #1640); the mark stays
    if (imported && t.id !== undefined) return { ok: false, errors: ['Template: an imported template has no id yet.'] };
    const cur = t.id !== undefined ? this.items.find((x) => x.id === t.id) : undefined;
    if (t.id !== undefined && !cur) return { ok: false, errors: ['Template: not found.'] };
    if (!cur && this.items.length >= LIMITS.templates) return { ok: false, errors: [`Templates: at most ${LIMITS.templates}.`] };
    const at = this.now();
    const stored: StoredTemplate = { ...t, id: cur ? cur.id : this.newId(), origin: cur ? cur.origin : imported ? 'imported' : 'own', createdAt: cur ? cur.createdAt : at, updatedAt: at };
    const next = cur ? this.items.map((x) => (x === cur ? stored : x)) : [...this.items, stored];
    const c = this.commit(next);
    if (c !== 'ok') return { ok: false, errors: [c === 'changed' ? CHANGED : SAVE_FAILED] };
    return { ok: true, template: clone(stored) };
  }

  /**
   * FR-021: "<name> copy", origin `own`, each brief's `briefFrom` copied, each member a NEW `memberId` (T007). The name gets
   * " copy", then " copy 2", " copy 3" until its `nameKey` is not one of a stored name (an NFD spelling or a Cyrillic lookalike counts as the same).
   */
  duplicate(id: string): StoreResult<{ template: StoredTemplate }> {
    const src = this.items.find((x) => x.id === id);
    if (!src) return { ok: false, errors: ['Template: not found.'] };
    const copy = clone(src) as Partial<StoredTemplate> & TeamTemplate;
    delete copy.id; delete copy.createdAt; delete copy.updatedAt;
    copy.origin = 'own';
    for (const m of copy.members) m.memberId = this.newMember(); // new ids: a duplicate's members are not the source's (FR-021)
    const name = copyName(src.name, new Set(this.items.map((x) => nameKey(x.name)))); // the one naming rule, shared with the simulator's fake
    if (name === null) return { ok: false, errors: ['Template: no free name.'] };
    copy.name = name;
    return this.put(copy);
  }

  /** `removed` is false (and nothing is written) for an id that is not stored. */
  delete(id: string): StoreResult<{ removed: boolean }> {
    if (!this.items.some((x) => x.id === id)) return { ok: true, removed: false };
    const c = this.commit(this.items.filter((x) => x.id !== id));
    if (c !== 'ok') return { ok: false, errors: [c === 'changed' ? CHANGED : SAVE_FAILED] };
    return { ok: true, removed: true };
  }

  // ------------------------------------------------------------------------------------------------------------------ disk

  /**
   * `loadFile` hashes the very bytes it parses (one read, so the hash and the templates cannot differ: a file another instance writes
   * after that read is seen as changed at the next save). `setAside` and `commit` set it again themselves, after their own change.
   */
  private load(): void {
    this.loadFile();
  }

  /** What the file is now (after the one retry of `readFile`). */
  private seenNow(): Seen {
    return this.seen(this.readFile());
  }
  /**
   * `hash`: the SHA-256 of its bytes, or `none` when the file is not there. `busy`: it could not be read (an error that stays, a changing
   * file, no permission): that is NOT a hash and never compares equal to anything. `bad`: a link (a dangling one too), a folder, too big: a change.
   */
  private seen(r: ReturnType<typeof readCapped>): Seen {
    if (r.ok) return { kind: 'hash', hash: sha(r.buf) };
    if (r.code === 'missing') return { kind: 'hash', hash: 'none' };
    return r.code === 'error' || r.code === 'changing' ? { kind: 'busy' } : { kind: 'bad' };
  }

  /** One capped read; a read that fails with an error or a changing file is tried once more after a short pause (an antivirus or an indexer holding it). */
  private readFile(): ReturnType<typeof readCapped> {
    let r = readCapped(this.fs, this.flags, this.file, MAX_STORE_BYTES);
    if (!r.ok && (r.code === 'error' || r.code === 'changing')) { this.pause(200); r = readCapped(this.fs, this.flags, this.file, MAX_STORE_BYTES); }
    return r;
  }

  /** The templates a file's bytes hold, and whether anything in it was bad (so the file must go aside). */
  private parseDoc(buf: Buffer): { good: StoredTemplate[]; bad: boolean } {
    const good: StoredTemplate[] = [];
    let bad = false;
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(buf); // bad UTF-8 throws: a bad file, never rewritten with U+FFFD; a BOM is stripped
      let doc = JSON.parse(text) as Record<string, unknown> | null;
      // another format, a version that is not an integer, or a newer one: refused and set aside whole (FR-004, FR-093)
      const v = doc && typeof doc === 'object' ? doc.schemaVersion : undefined;
      if (doc && typeof doc === 'object' && doc.format === FORMAT && typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= SCHEMA_VERSION) {
        for (let k = v; k < SCHEMA_VERSION; k++) doc = MIGRATIONS[k](doc); // ordered, pure; none yet
      } else doc = null;
      if (!doc || !Array.isArray(doc.templates)) bad = true;
      else {
        const ids = new Set<string>();
        for (const raw of doc.templates) {
          // the file is the person's own store: level `own` whatever a template's origin says (2026-11-12); an `imported` template keeps its marks
          const c = checkTeamTemplate(raw, 'own');
          if (!c.ok || c.template.id === undefined || ids.has(c.template.id) || good.length >= LIMITS.templates) { bad = true; continue; }
          ids.add(c.template.id);
          this.ensureMemberIds(c.template.members); // in memory; the next save writes them
          good.push({ ...c.template, id: c.template.id, origin: c.template.origin ?? 'own', createdAt: c.template.createdAt ?? 0, updatedAt: c.template.updatedAt ?? 0 });
        }
      }
    } catch {
      bad = true;
    }
    return { good, bad };
  }

  private loadFile(): void {
    removeStaleTemps(this.file, { fs: this.fs, pid: this.pid, alive: this.alive }); // a dead process's temp may hold briefs
    const r = this.readFile(); // only a second failure sets the file aside
    const seen = this.seen(r);
    this.fp = seen.kind === 'hash' ? seen.hash : undefined; // `undefined` equals nothing
    if (!r.ok) {
      if (r.code === 'missing') return;
      this.setAside(); // too big, a link, a directory, unreadable twice: out of the way, the store starts empty
      return;
    }
    const { good, bad } = this.parseDoc(r.buf);
    if (!bad) { this.items = good; return; }
    this.items = good;
    if (this.setAside() && good.length > 0) this.commit(good); // the valid ones go on; the bad file keeps the rest
  }

  /** Moves the file to `<name>.bad-<UTC time>.json` once, and asks for one toast; only the newest `KEEP_BAD` such files stay. False when the move failed: saves are refused until it works. */
  private setAside(): boolean {
    try {
      if (!this.exists(this.file)) { this.blocked = false; return true; }
      const ext = path.extname(this.file);
      const stem = ext ? this.file.slice(0, -ext.length) : this.file;
      const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, '-');
      let dest = `${stem}.bad-${stamp}${ext}`;
      for (let i = 2; this.exists(dest); i++) {
        if (i > 100) throw new Error('no free name');
        dest = `${stem}.bad-${stamp}-${i}${ext}`;
      }
      this.rename(this.file, dest);
      this.blocked = false;
      this.toast = true;
      const h = this.seenNow();
      this.fp = h.kind === 'hash' ? h.hash : undefined;
      this.pruneBad(stem, ext, dest);
      return true;
    } catch {
      this.blocked = true;
      return false;
    }
  }

  /**
   * Each set-aside file may hold briefs: at most `KEEP_BAD` stay, `dest` (the file just moved aside, never removed) and the newest others;
   * the older ones are removed. Only regular files named as `setAside` names them are counted or touched
   * (`<name>.bad-<UTC time as YYYY-MM-DDTHH-MM-SS-mmmZ>[-<n>]<ext>`); the order is the time, then `n` as a number (-10 after -2).
   */
  private pruneBad(stem: string, ext: string, dest: string): void {
    try {
      const esc = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`^${esc(path.basename(stem))}\\.bad-(\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}-\\d{3}Z)(?:-(\\d+))?${esc(ext)}$`);
      const dir = path.dirname(this.file);
      const found: { name: string; at: string; n: number }[] = [];
      for (const name of this.fs.readdirSync(dir)) {
        const m = re.exec(name);
        if (m && name !== path.basename(dest) && this.isRegular(path.join(dir, name))) found.push({ name, at: m[1], n: m[2] ? Number(m[2]) : 1 });
      }
      found.sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : x.n - y.n));
      for (const f of found.slice(0, Math.max(0, found.length - (KEEP_BAD - 1)))) { try { this.removeFile(path.join(dir, f.name)); } catch { /* next time */ } }
    } catch { /* best effort */ }
  }

  /** Whether something is at `p`, a link included: `lstat`, never following it (a dangling link is there, `existsSync` would say it is not); only ENOENT means no. */
  private exists(p: string): boolean {
    try {
      this.fs.lstatSync(p);
      return true;
    } catch (e) {
      if ((e as { code?: unknown } | null)?.code === 'ENOENT') return false;
      throw e;
    }
  }

  /** Removes one file with `unlink`, never a folder or a recursive delete; a file that is not there (ENOENT, by code only) is fine, anything else throws. */
  private removeFile(p: string): void { unlinkFile(this.fs, this.platform, p); }

  private isRegular(p: string): boolean {
    try { return this.fs.lstatSync(p).isFile(); } catch { return false; }
  }

  private atomicIo(): AtomicIo {
    const f = this.fs;
    return {
      platform: this.platform, pause: this.pause, renameSync: (a, b) => f.renameSync(a, b), rmSync: (p) => this.removeFile(p), // AtomicIo names it rmSync; here it is an unlink (a folder at the path throws and is kept)
      writeNew: (t, d, m) => { f.writeFileSync(t, String(d), { mode: m, flag: 'wx' }); try { f.fsyncFile(t); } catch { /* best effort, as schedules */ } },
      flushDir: f.flushDir ? (d) => f.flushDir!(d) : undefined,
    };
  }

  /** Windows: an antivirus or indexer may hold the file for a moment, so a rename that fails with EPERM, EBUSY or EACCES is tried once more after a pause (as `saveSchedules`). */
  private rename(from: string, to: string): void {
    renameRetrying({ renameSync: (x, y) => this.fs.renameSync(x, y), platform: this.platform, pause: this.pause }, from, to);
  }

  /**
   * Writes `next` (temp file, rename); memory changes only when the write worked, and a failure leaves the old file as it was. When the file
   * is not the one this store last read or wrote (another running instance saved: the app takes no single-instance lock) nothing is written:
   * the store reloads and answers `changed`, so that instance's templates are not lost, except two saves in the very same instant (no lock).
   */
  private commit(next: StoredTemplate[]): 'ok' | 'changed' | 'failed' {
    if (this.blocked) {
      // blocked (a file that could not be read at the load, or a bad file that could not be moved): read it again BEFORE moving anything: a file that is
      // readable and valid now (a folder permission came back) is reloaded and the save answers `changed`; only a file that is still bad is set aside
      const r = this.readFile();
      if (!r.ok && this.seen(r).kind === 'busy') return 'failed';
      if (r.ok && !this.parseDoc(r.buf).bad) { this.blocked = false; this.load(); return 'changed'; }
      if (!this.setAside()) return 'failed';
    }
    const now = this.seenNow();
    if (now.kind === 'busy') return 'failed'; // still unreadable after the retry: an ordinary failed save; the file is left as it is, nothing is reloaded or set aside
    if (now.kind !== 'hash' || now.hash !== this.fp) { this.load(); return 'changed'; } // other bytes, or created, removed, a link, a folder, too big
    const tmp = `${this.file}.${this.pid}.tmp`;
    try {
      this.fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 }); // POSIX; Windows ignores the mode
      const text = JSON.stringify({ format: FORMAT, schemaVersion: SCHEMA_VERSION, templates: next }, null, 1) + '\n';
      // temp name `<file>.<pid>.tmp` is read by the stale-temp cleanup at load; the write is the shared helper (spec 060 FR-482, #1620)
      atomicWriteSync(this.file, text, this.atomicIo(), { tmp });
      this.items = next;
      this.fp = sha(text);
      return 'ok';
    } catch {
      return 'failed'; // the helper removed its temp file
    }
  }
}
