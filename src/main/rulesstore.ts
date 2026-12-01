/**
 * Spec 114 FR-001, FR-002, FR-006, FR-071 (T003, T005): the one store of general and floor rules, `<userData>/durbar-rules.json`:
 * `{ "version": 1, "general": { text }, "floors": [{ floor, text }] }`. Written by main only. No Electron import, no spawn, no shell; the
 * file system is injected (`TeamFs`, the type of `TeamTemplateStore`) so a test drives a fake, a crash and a huge file.
 *
 * Reused, not rebuilt (FR-031): `readCapped` (the one capped no-follow read), `atomicWriteSync` (temp file, mode 0600, rename, as `TeamTemplateStore`),
 * `removeStaleTemps`, the `.bad-<time>` set-aside of `TeamTemplateStore`, `checkRulesText` and `parseRulesDoc` (the only readers of a text and of the file).
 *
 * Constitution III: the store holds text the person wrote. Nothing here logs, and no error text carries a value, only fixed words and the
 * validator's own messages (which name a field and a line, never the text).
 *
 * Honest limits: 0600 applies on POSIX only (Windows keeps the folder's permissions, FR-071); unlike `TeamTemplateStore` there is no fingerprint of
 * the file, so a second running instance's save is overwritten (`[KNOWN GAP]`, last write wins). Not run on Windows or macOS here.
 */
import * as nodeFs from 'fs';
import * as path from 'path';
import { atomicWriteSync, pauseSync, pidAlive, renameRetrying, unlinkFile } from './atomicwrite';
import type { AtomicIo } from './atomicwrite';
import { readCapped, type CappedFlags } from '../shared/cappedread';
import { realFs, type TeamFs } from './teamstore';
import { removeStaleTemps } from './schedules';
import { checkRulesText, parseRulesDoc, entryView, RULES_VERSION, type RulesEntry, type RulesState, type RulesPutResult } from '../shared/rules';
import { isFloorId } from '../shared/floors';

/** 41 entries of 4,000 characters (up to 4 bytes each) stay far below this; a bigger file is not ours. */
export const MAX_RULES_BYTES = 512 * 1024;
/** how many `durbar-rules.bad-<time>.json` files are kept (each holds rules) */
export const KEEP_BAD = 5;
/** the fixed text of a save that failed or was refused for a reason that is not the text */
export const SAVE_FAILED = 'The rules could not be saved.';

export interface RulesStoreDeps {
  fs?: TeamFs; flags?: CappedFlags; now?: () => number; pid?: number; alive?: (pid: number) => boolean;
  /** a short blocking pause (a held file, a Windows rename); injected so a test does not wait */
  pause?: (ms: number) => void; platform?: NodeJS.Platform;
  /** whether a floor exists now (`FolderStore.floors()`); absent: any floor id of the right shape. Read by `dropOrphans` and at each put. */
  isFloor?: (id: string) => boolean;
}
interface Held { general?: RulesEntry; floors: (RulesEntry & { floor: string })[] }

export class RulesStore {
  private held: Held = { floors: [] };
  private readonly fs: TeamFs;
  private readonly flags: CappedFlags;
  private readonly now: () => number;
  private readonly pid: number;
  private readonly alive: (pid: number) => boolean;
  private readonly pause: (ms: number) => void;
  private readonly platform: NodeJS.Platform;
  private readonly isFloor: (id: string) => boolean;
  private aside = false;
  private dropped = 0;
  /** a file that could not be read or moved aside is in the way: nothing is written over it */
  private blocked = false;
  private onChange: (() => void) | undefined;

  constructor(private readonly file: string, deps: RulesStoreDeps = {}) {
    this.fs = deps.fs ?? realFs;
    this.flags = deps.flags ?? nodeFs.constants;
    this.now = deps.now ?? Date.now;
    this.pid = deps.pid ?? process.pid;
    this.alive = deps.alive ?? pidAlive;
    this.pause = deps.pause ?? pauseSync;
    this.platform = deps.platform ?? process.platform;
    this.isFloor = deps.isFloor ?? ((id) => isFloorId(id));
    this.load();
  }

  /** Called after every change that was written (a put, a floor drop): main pushes `rules:changed`. */
  setOnChange(fn: (() => void) | undefined): void { this.onChange = fn; }

  /** The state without the one-time notices (the push `rules:changed` and the answer of a put). */
  state(): RulesState {
    const s: RulesState = { general: entryView(this.held.general), floors: this.held.floors.map((f) => ({ floor: f.floor, ...entryView(f) })) };
    if (this.blocked) s.blocked = true;
    return s;
  }

  /** The state for `rules:get`. `setAside` and `dropped` are said once: the first read after the start takes them. */
  get(): RulesState {
    const s = this.state();
    if (this.aside) { s.setAside = true; this.aside = false; }
    if (this.dropped > 0) { s.dropped = this.dropped; this.dropped = 0; }
    return s;
  }

  /**
   * T003: entries for floors that are gone are dropped and counted (said once, in `get`). Main calls it once `FolderStore.load()` has read the floors:
   * before that only the ground floor is known, so the constructor cannot judge them. Returns how many were dropped.
   */
  dropOrphans(): number {
    const floors = this.held.floors.filter((f) => this.isFloor(f.floor));
    const n = this.held.floors.length - floors.length;
    if (n > 0 && this.backup() && this.commit({ general: this.held.general, floors })) { this.dropped += n; this.onChange?.(); return n; }
    return 0;
  }

  /** A copy of the file as `durbar-rules.bad-<time>.json` (same name and pruning as a set-aside file) before a drop rewrites it, so even a correct drop can be undone by hand. False when it could not be made: nothing is dropped. */
  private backup(): boolean {
    try {
      const r = this.readFile();
      if (!r.ok) return r.code === 'missing';
      const ext = path.extname(this.file);
      const stem = ext ? this.file.slice(0, -ext.length) : this.file;
      const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, '-');
      let dest = `${stem}.bad-${stamp}${ext}`;
      for (let i = 2; this.exists(dest); i++) { if (i > 100) return false; dest = `${stem}.bad-${stamp}-${i}${ext}`; }
      this.fs.writeFileSync(dest, r.buf.toString('utf8'), { mode: 0o600, flag: 'wx' });
      this.pruneBad(stem, ext, dest);
      return true;
    } catch { return false; }
  }

  /** The stored text of one scope, '' when none (for the preview and the chain, later tasks). */
  text(scope: string): string {
    return (scope === 'general' ? this.held.general : this.held.floors.find((f) => f.floor === scope))?.text ?? '';
  }

  /**
   * `rules:put`: `scope` is `general` or the id of a floor that exists; `text` is checked at level `own`, then masked (M1). Nothing is written when the
   * text is refused or when masking would change it (the answer carries the masked text). Empty text removes the entry. An edit clears `from` and `send`.
   */
  put(scope: unknown, text: unknown): RulesPutResult {
    if (scope !== 'general' && (typeof scope !== 'string' || !isFloorId(scope) || !this.isFloor(scope))) return { ok: false, error: 'Scope: use general or a floor that exists.' };
    const c = checkRulesText(text, 'own', scope === 'general' ? 'General rules' : 'Floor rules');
    if (!c.ok) return c.line === undefined ? { ok: false, error: c.error } : { ok: false, error: c.error, line: c.line };
    if (c.changed) return { ok: false, masked: c.masked };
    const next = this.without(scope);
    if (c.text !== '') { if (scope === 'general') next.general = { text: c.text }; else next.floors.push({ floor: scope as string, text: c.text }); }
    if (!this.commit(next)) return { ok: false, error: SAVE_FAILED };
    this.onChange?.();
    return { ok: true, state: this.state() };
  }

  /** T005: a deleted floor takes its rules with it. True when nothing is left to drop or the drop was written; false when the write failed (the rules stay). */
  dropFloor(floor: string): boolean {
    if (!this.held.floors.some((f) => f.floor === floor)) return true;
    if (!this.commit(this.without(floor))) return false;
    this.onChange?.();
    return true;
  }

  private without(scope: string): Held {
    return scope === 'general' ? { floors: this.held.floors.map((f) => ({ ...f })) } : { general: this.held.general ? { ...this.held.general } : undefined, floors: this.held.floors.filter((f) => f.floor !== scope).map((f) => ({ ...f })) };
  }

  // ------------------------------------------------------------------------------------------------------------------ disk

  private readFile(): ReturnType<typeof readCapped> {
    let r = readCapped(this.fs, this.flags, this.file, MAX_RULES_BYTES);
    if (!r.ok && (r.code === 'error' || r.code === 'changing')) { this.pause(200); r = readCapped(this.fs, this.flags, this.file, MAX_RULES_BYTES); }
    return r;
  }

  /** A bad, huge, linked, unreadable or newer file is moved aside whole and the store starts empty; bad entries move the file aside too and the good ones are written again. Never throws. */
  private load(): void {
    try {
      removeStaleTemps(this.file, { fs: this.fs, pid: this.pid, alive: this.alive }); // a dead process's temp may hold rules
      const r = this.readFile();
      if (!r.ok) { if (r.code !== 'missing') this.setAside(); return; }
      let parsed: ReturnType<typeof parseRulesDoc> = { ok: false, newer: false };
      try { parsed = parseRulesDoc(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(r.buf))); } catch { /* not UTF-8 or not JSON: a bad file */ }
      if (!parsed.ok) { this.setAside(); return; }
      this.held = { general: parsed.doc.general, floors: parsed.doc.floors };
      this.dropped = parsed.dropped;
      if (parsed.dropped > 0 && this.setAside()) this.commit(this.held); // a bad entry: the file is kept aside, the good ones go on
    } catch {
      this.blocked = true; // never throws at the start
    }
  }

  private exists(p: string): boolean {
    try { this.fs.lstatSync(p); return true; } catch (e) { if ((e as { code?: unknown } | null)?.code === 'ENOENT') return false; throw e; }
  }
  private removeFile(p: string): void { unlinkFile(this.fs, this.platform, p); }
  private isRegular(p: string): boolean { try { return this.fs.lstatSync(p).isFile(); } catch { return false; } }
  private rename(from: string, to: string): void { renameRetrying({ renameSync: (x, y) => this.fs.renameSync(x, y), platform: this.platform, pause: this.pause }, from, to); }

  /** Moves the file to `<name>.bad-<UTC time>.json` once and asks for one notice; only the newest `KEEP_BAD` such files stay. False when the move failed: saves are refused. */
  private setAside(): boolean {
    try {
      if (!this.exists(this.file)) { this.blocked = false; return true; }
      const ext = path.extname(this.file);
      const stem = ext ? this.file.slice(0, -ext.length) : this.file;
      const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, '-');
      let dest = `${stem}.bad-${stamp}${ext}`;
      for (let i = 2; this.exists(dest); i++) { if (i > 100) throw new Error('no free name'); dest = `${stem}.bad-${stamp}-${i}${ext}`; }
      this.rename(this.file, dest);
      this.blocked = false;
      this.aside = true;
      this.pruneBad(stem, ext, dest);
      return true;
    } catch {
      this.blocked = true;
      return false;
    }
  }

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

  private atomicIo(): AtomicIo {
    const f = this.fs;
    return {
      platform: this.platform, pause: this.pause, renameSync: (a, b) => f.renameSync(a, b), rmSync: (p) => this.removeFile(p),
      writeNew: (t, d, m) => { f.writeFileSync(t, String(d), { mode: m, flag: 'wx' }); try { f.fsyncFile(t); } catch { /* best effort */ } },
      flushDir: f.flushDir ? (d) => f.flushDir!(d) : undefined,
    };
  }

  /** Writes `next` (temp file, rename, mode 0600); memory changes only when the write worked, and a failure leaves the old file as it was. A file in the way blocks the write. */
  private commit(next: Held): boolean {
    if (this.blocked && !this.setAside()) return false;
    const tmp = `${this.file}.${this.pid}.tmp`;
    try {
      this.fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 }); // POSIX; Windows ignores the mode
      const doc: Record<string, unknown> = { version: RULES_VERSION };
      if (next.general) doc.general = { ...next.general };
      doc.floors = next.floors.map((f) => ({ ...f }));
      atomicWriteSync(this.file, JSON.stringify(doc, null, 1) + '\n', this.atomicIo(), { tmp });
      this.held = next;
      return true;
    } catch {
      return false; // the helper removed its temp file
    }
  }
}

/**
 * Spec 114 (review of slice A): rules of a floor that is gone are dropped only when the folder store really READ its file. After a read or parse error
 * (a damaged file, a Windows lock, an antivirus) it knows the ground floor only, and a drop would delete the rules of every other floor for good; a fresh
 * install has no rules to drop. Returns how many were dropped.
 */
export function dropOrphansAfterLoad(load: 'read' | 'missing' | 'failed' | undefined, rules: Pick<RulesStore, 'dropOrphans'> | undefined): number {
  return load === 'read' && rules ? rules.dropOrphans() : 0;
}
