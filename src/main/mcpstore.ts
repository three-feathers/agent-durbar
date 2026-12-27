/**
 * Agent Durbar's own optional MCP servers ("extras"), kept **per folder/workspace** (spec 020; spec 019 had one global list): one
 * small JSON file in userData. The only global list is the user's `~/.copilot/mcp-config.json`, which this store never touches. No Electron import: the secret codec is injected
 * (Electron `safeStorage` in main.ts, a fake in tests).
 *
 * Secrets (env values, header values) are encrypted with the codec before they are written. Without a codec they are NOT written
 * (key names only); they stay in memory for this run and the user is told. Views for the renderer never contain a secret value.
 *
 * Keychain at most once (spec 019 FR-023, 2026-10-21): on macOS every codec call can read the Keychain, and an app the Keychain
 * item does not trust gets a prompt. So all secret values live in ONE encrypted blob (`vault`), which is NOT decrypted on load:
 * views only need to know a value is stored. It is decrypted once, the first time a value is really needed (a session starts with
 * an enabled, trusted server that has secrets, or the user changes a secret), and kept in memory only. Switching a server on or
 * off, trusting it, moving it or editing its non-secret fields writes the same blob again without decrypting it.
 * Files of older versions (one `enc` blob per value) are read the same way and rewritten as one vault on that first unlock.
 *
 * Never lose what was not read (spec 019 change 2026-12-27, issue #2425): a per-value blob leaves the file only when its value is in
 * a written vault; a vault that was not opened, while a value in it is still unread, stays in the file (`vault`, or `olderVaults`).
 */
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import { atomicWriteSync } from './atomicwrite';
import * as path from 'path';
import { redact } from '../shared/redact';
import { mcpSecretValues, tooMuchText } from './heldvalues';
import { hasOwn } from '../shared/guards';
import { MAX_SERVERS, MCP_TOOL_OFF_RE, NAME_RE, trustHash, validateInput } from '../shared/mcp';
import type { McpSecretKey, McpServerInput, McpServerSpec, McpServerView, McpTransport, McpTrustInfo } from '../shared/mcp';

export interface SecretCodec {
  available(): boolean;
  encrypt(plain: string): string;
  decrypt(blob: string): string;
}

interface SecretEntry {
  key: string;
  /** Plain value in memory (main process only); undefined = not known (still locked in the vault, not persisted, or could not be decrypted). */
  value?: string;
  /** Id of this value inside the encrypted vault (written to disk; not a secret). */
  ref?: string;
  /** Older file format: this value's own encrypted blob, decrypted on the first unlock and then moved into the vault. */
  legacyEnc?: string;
  /** Review of PR 2424: a stored value that could not be decrypted (a refused keychain, a damaged vault). Kept in the file too, so it is known after the vault was written without it. */
  unread?: boolean;
}

interface Rec {
  name: string;
  transport: McpTransport;
  enabled: boolean;
  command?: string;
  args?: string[];
  workingDirectory?: string;
  url?: string;
  tools?: string[];
  trust?: string;
  env: SecretEntry[];
  headers: SecretEntry[];
}

export interface StoreResult {
  ok: boolean;
  error?: string;
  view?: McpServerView;
  /** Enabling needs the user's confirmation of this command/URL first. */
  needsTrust?: McpTrustInfo;
}

export interface SessionMcp {
  mcpServers: Record<string, McpServerSpec>;
  disabledMcpServers: string[];
  /** Servers that are on but were not passed, with the reason (shown in Settings). */
  skipped: { name: string; reason: string }[];
}

const MAX_FILE = 2 * 1024 * 1024;
const MAX_FOLDERS = 200;
const MAX_KEY = 4096;
const MAX_EXTRA_NAMES = 500;
const MAX_TOOL_SERVERS = 200;
const MAX_TOOLS_OFF = 500;
/** Vaults kept besides the current one (each needs a failed decrypt with a later successful write); the oldest goes first. */
const MAX_OLDER_VAULTS = 16;
const lc = (s: string): string => String(s).toLowerCase();
/** Run `f`; on any error give `fallback` (a codec error never reaches a log or the window). */
function safe<T>(f: () => T, fallback: T): T {
  try {
    return f();
  } catch {
    return fallback;
  }
}

export class McpStore {
  /** Extras by folder/workspace key (the saved-folder key: .code-workspace file or folder path). */
  private folders = new Map<string, Rec[]>();
  /**
   * Spec 020 change 2026-11-02: the old app-level lists (`servers`, `legacy`) are no longer used. A file that still has them is carried
   * through each save untouched (never parsed, never decrypted, never logged), so nothing is deleted from the user's disk.
   */
  private oldLists: Record<string, unknown> = {};
  private disabledAmbient = new Set<string>();
  /** Spec 069 FR-061: single MCP tools turned off, per folder key, by server name (names only). */
  private toolsOff = new Map<string, Record<string, string[]>>();
  /** The encrypted vault as read from or last written to disk (never decrypted on load). */
  private vaultBlob?: string;
  /** Vaults that were not opened and may hold unread values, newest first (`olderVaults` in the file). */
  private olderVaults: string[] = [];
  /** Vaults whose content this run knows (decrypted, or written by it): all they still owe is in memory. */
  private opened = new Set<string>();
  /** True once the vault (and any old per-value blobs) was decrypted, or found to need nothing: never decrypted twice. */
  private unlocked = false;
  /** Spec 120 T560 slice 5 (review round 1): bumped by every load, unlock and save, so a cache of held values keyed on it never serves a list from before one of them. */
  private rev = 0;
  get revision(): number { return this.rev; }
  /** A secret value was added, changed or dropped since the vault was written: the next save encrypts a new vault. */
  private vaultDirty = false;
  private persistKnown?: boolean;
  /** Spec 019 change 2026-10-31: the file exists but could not be used, so it loaded as empty: moved aside before the first write. */
  private unreadable = false;

  constructor(
    private readonly file: string,
    private readonly codec?: SecretCodec,
  ) {}

  /** True when secrets can be persisted (an OS-protected store is available). */
  get secretsPersist(): boolean {
    return (this.persistKnown ??= !!this.codec && safe(() => this.codec?.available() === true, false));
  }

  private allRecs(): Rec[] {
    const out: Rec[] = [];
    for (const list of this.folders.values()) out.push(...list);
    return out;
  }

  private static pending(s: SecretEntry): boolean {
    return s.value === undefined && (s.ref !== undefined || s.legacyEnc !== undefined);
  }

  /**
   * Decrypt the stored secret values, at most once per run and only when one is needed. One codec call for the vault; a file of an
   * older version has one blob per value, decrypted here once and then rewritten as one vault. A failure leaves the values unknown
   * (the server shows "secrets missing"; nothing is logged) and leaves what is stored as it is.
   */
  private unlock(persistMigration = true): void {
    if (this.unlocked) return;
    this.unlocked = true;
    this.rev++;
    const entries = this.allRecs().flatMap((r) => [...r.env, ...r.headers]);
    const waiting = entries.filter((s) => McpStore.pending(s));
    if (!waiting.length) return;
    if (!this.secretsPersist) {
      for (const s of waiting) s.unread = true;
      return;
    }
    const codec = this.codec as SecretCodec;
    const { values, outdated } = this.openVaults(codec, waiting.flatMap((s) => (s.ref === undefined ? [] : [s.ref])));
    let migrated = false;
    for (const s of waiting) {
      if (s.legacyEnc !== undefined) {
        s.value = safe(() => codec.decrypt(s.legacyEnc as string), undefined); // the blob stays until a vault with its value is written
        migrated ||= s.value !== undefined;
      } else if (s.ref !== undefined) {
        s.value = values.get(s.ref);
      }
      s.unread = s.value === undefined ? true : undefined;
    }
    if ((migrated || outdated) && persistMigration) {
      this.vaultDirty = true;
      safe(() => this.save(), undefined);
    }
  }

  /**
   * The values of `refs`: from the current vault, then, only for refs it does not hold, from the older ones. After a failure the next
   * vault is tried only if a decrypt already worked, so a refused keychain is asked once. `outdated`: an older vault was opened, or
   * a vault holds a value no entry uses (removed or replaced while it could not be read): it is written again, without that value.
   */
  private openVaults(codec: SecretCodec, refs: string[]): { values: Map<string, string>; outdated: boolean } {
    const values = new Map<string, string>();
    let worked = false;
    let outdated = false;
    const used = new Set(refs);
    const oldLists = JSON.stringify(this.oldLists); // their refs alone are no reason to write it again (their values go at the next secret change, spec 020 FR-032)
    const vaults = [...(this.vaultBlob === undefined ? [] : [this.vaultBlob]), ...this.olderVaults];
    for (const blob of vaults) {
      if (refs.every((r) => values.has(r))) break;
      const plain = safe<string | undefined>(() => codec.decrypt(blob), undefined);
      if (plain === undefined) {
        if (worked) continue;
        break;
      }
      worked = true;
      const o = safe<unknown>(() => JSON.parse(plain), undefined);
      if (!o || typeof o !== 'object' || Array.isArray(o)) continue; // not a vault: kept, as one that did not decrypt
      this.opened.add(blob);
      outdated ||= blob !== this.vaultBlob || Object.keys(o).some((ref) => !used.has(ref) && !oldLists.includes(ref));
      for (const [ref, v] of Object.entries(o)) if (typeof v === 'string' && !values.has(ref)) values.set(ref, v);
    }
    // Every value was found: an older vault, opened or not, holds nothing that is still needed (only removed or replaced values).
    outdated ||= this.olderVaults.length > 0 && refs.every((r) => values.has(r));
    return { values, outdated };
  }

  /** A value changed: write a new vault of every known value, without deleting from disk what was not read. */
  private rewriteVault(): void {
    // The new vault needs every value, so the old one is decrypted first (once per run), then encrypted once.
    this.unlock(false);
    const entries = this.allRecs().flatMap((r) => [...r.env, ...r.headers]);
    const map: Record<string, string> = {};
    const refs = new Map<SecretEntry, string>();
    for (const s of entries) {
      if (s.value === undefined) continue;
      if (s.value === '') {
        s.ref = undefined;
        s.legacyEnc = undefined;
        continue;
      }
      const ref = s.ref ?? randomUUID();
      refs.set(s, ref);
      map[ref] = s.value;
    }
    let vault: string | undefined;
    if (refs.size && this.secretsPersist) vault = safe(() => (this.codec as SecretCodec).encrypt(JSON.stringify(map)), undefined);
    const old = [...(this.vaultBlob === undefined ? [] : [this.vaultBlob]), ...this.olderVaults];
    let keep: string[];
    if (vault === undefined && refs.size) {
      // Nothing could be written: every stored vault stays while an entry still points into one (a new value has no ref).
      keep = entries.some((s) => s.ref !== undefined) ? old : [];
    } else {
      for (const [s, ref] of refs) s.ref = ref; // from here a `ref` is written, so a per-value blob leaves the file
      const unread = entries.some((s) => s.value === undefined && s.ref !== undefined);
      keep = unread ? old.filter((b) => !this.opened.has(b)) : [];
      if (vault !== undefined) this.opened.add(vault);
    }
    this.vaultBlob = vault ?? keep.shift(); // an older build reads `vault` only
    this.olderVaults = keep.slice(0, MAX_OLDER_VAULTS);
    if (this.vaultBlob === undefined) for (const s of entries) s.ref = undefined;
    this.vaultDirty = false;
  }

  /** One stored server -> record (undefined when it does not validate). Secrets stay encrypted until `unlock()` (FR-023). */
  private parseRec(e: unknown): Rec | undefined {
    const r = e && typeof e === 'object' ? (e as Record<string, unknown>) : {};
    const v = validateInput({ ...r, env: [], headers: [] });
    if (!v.ok) return undefined;
    const secrets = (list: unknown): SecretEntry[] =>
      Array.isArray(list)
        ? list
            .filter((s): s is { key: string; enc?: unknown; ref?: unknown } => !!s && typeof (s as { key?: unknown }).key === 'string')
            // Nothing is decrypted here (FR-023): only where the value is kept.
            .map((s) => ({
              key: s.key,
              ref: typeof s.ref === 'string' && s.ref.length <= 64 ? s.ref : undefined,
              legacyEnc: typeof s.enc === 'string' && typeof s.ref !== 'string' ? s.enc : undefined,
              ...((s as { unread?: unknown }).unread === true ? { unread: true } : {}),
            }))
        : [];
    const x = v.value;
    return {
      name: x.name,
      transport: x.transport,
      enabled: r.enabled === true,
      command: x.command,
      args: x.args,
      workingDirectory: x.workingDirectory,
      url: x.url,
      tools: x.tools,
      trust: typeof r.trust === 'string' ? r.trust : undefined,
      env: secrets(r.env),
      headers: secrets(r.headers),
    };
  }

  private parseList(list: unknown): Rec[] {
    if (!Array.isArray(list)) return [];
    const out: Rec[] = [];
    for (const e of list.slice(0, MAX_SERVERS)) {
      const r = this.parseRec(e);
      if (r && !out.some((o) => lc(o.name) === lc(r.name))) out.push(r);
    }
    return out;
  }

  load(): void {
    this.rev++;
    this.folders = new Map();
    this.oldLists = {};
    this.disabledAmbient = new Set();
    this.toolsOff = new Map();
    this.vaultBlob = undefined;
    this.olderVaults = [];
    this.opened = new Set();
    this.unlocked = false;
    this.vaultDirty = false;
    this.unreadable = false;
    let doc: unknown;
    try {
      if (fs.statSync(this.file).size > MAX_FILE) {
        this.unreadable = true;
        return;
      }
      doc = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      this.unreadable = (e as NodeJS.ErrnoException).code !== 'ENOENT'; // a missing file is a normal empty store
      return;
    }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
      this.unreadable = true;
      return;
    }
    const o = doc as Record<string, unknown>;
    if (typeof o.vault === 'string') this.vaultBlob = o.vault;
    if (Array.isArray(o.olderVaults)) this.olderVaults = o.olderVaults.filter((b): b is string => typeof b === 'string').slice(0, MAX_OLDER_VAULTS);
    const to = o.toolsOff && typeof o.toolsOff === 'object' && !Array.isArray(o.toolsOff) ? (o.toolsOff as Record<string, unknown>) : {};
    for (const key of Object.keys(to).slice(0, MAX_FOLDERS)) {
      const m = to[key];
      if (!key || key.length > MAX_KEY || !m || typeof m !== 'object' || Array.isArray(m)) continue;
      const rec: Record<string, string[]> = {};
      for (const [srv, list] of Object.entries(m as Record<string, unknown>).slice(0, MAX_TOOL_SERVERS)) {
        const tools = McpStore.toolList(list);
        if (srv && srv.length <= 64 && srv !== '__proto__' && tools.length) rec[srv] = tools;
      }
      if (Object.keys(rec).length) this.toolsOff.set(key, rec);
    }
    if (Array.isArray(o.disabledAmbient)) for (const n of o.disabledAmbient) if (typeof n === 'string' && n.length <= 80) this.disabledAmbient.add(n);
    for (const k of ['servers', 'legacy']) if (Array.isArray(o[k]) && (o[k] as unknown[]).length) this.oldLists[k] = o[k]; // kept as it is, ignored
    const f = o.folders && typeof o.folders === 'object' && !Array.isArray(o.folders) ? (o.folders as Record<string, unknown>) : {};
    for (const key of Object.keys(f).slice(0, MAX_FOLDERS)) {
      if (!key || key.length > MAX_KEY) continue;
      const list = this.parseList(f[key]);
      if (list.length) this.folders.set(key, list);
    }
  }

  /** Rename the unusable file to a dated sibling. Never deleted, never read; a failed rename throws, so the save writes nothing over it. */
  private moveUnreadableAside(): void {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-'); // no ":" in a Windows file name
    let dest = `${this.file}.unreadable-${stamp}`;
    for (let n = 1; fs.existsSync(dest); n++) dest = `${this.file}.unreadable-${stamp}-${n}`;
    try {
      fs.renameSync(this.file, dest);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; // gone since the load: nothing left to keep
      this.unreadable = false;
      return;
    }
    this.unreadable = false;
    safe(() => fs.chmodSync(dest, fs.statSync(dest).isDirectory() ? 0o700 : 0o600), undefined); // a folder needs its search bit to stay readable
    console.warn(redact(`MCP store: an unreadable file was moved aside as ${path.basename(dest)}`));
  }

  private save(): void {
    this.rev++;
    if (this.unreadable) this.moveUnreadableAside();
    if (this.vaultDirty) this.rewriteVault();
    const vault = this.vaultBlob;
    const enc = (s: SecretEntry): { key: string; ref?: string; enc?: string; unread?: true } => {
      const mark = s.value === undefined && s.unread ? { unread: true as const } : {};
      if (vault !== undefined && s.ref !== undefined) return { key: s.key, ref: s.ref, ...mark };
      if (s.legacyEnc !== undefined) return { key: s.key, enc: s.legacyEnc, ...mark }; // not in a written vault yet: kept as it was
      return (s.value === undefined ? s.unread : s.value !== '') ? { key: s.key, unread: true } : { key: s.key }; // no saved copy (also no secret store, or it failed): not known after a restart
    };
    const ser = (r: Rec) => ({
      name: r.name,
      transport: r.transport,
      enabled: r.enabled,
      command: r.command,
      args: r.args,
      workingDirectory: r.workingDirectory,
      url: r.url,
      tools: r.tools,
      trust: r.trust,
      env: r.env.map(enc),
      headers: r.headers.map(enc),
    });
    const folders: Record<string, unknown[]> = {};
    for (const [k, list] of this.folders) if (list.length) folders[k] = list.map(ser);
    const toolsOff: Record<string, Record<string, string[]>> = {};
    for (const [k, m] of this.toolsOff) if (Object.keys(m).length) toolsOff[k] = m;
    const doc = { version: 3, folders, ...this.oldLists, disabledAmbient: [...this.disabledAmbient], ...(Object.keys(toolsOff).length ? { toolsOff } : {}), ...(vault !== undefined ? { vault } : {}), ...(this.olderVaults.length ? { olderVaults: this.olderVaults } : {}) };
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    atomicWriteSync(this.file, JSON.stringify(doc, null, 1)); // spec 060 FR-482: temp file, flush, rename, owner-only
  }

  private isTrusted(r: Rec): boolean {
    return !!r.trust && r.trust === trustHash(r);
  }

  private view(r: Rec): McpServerView {
    const keys = (l: SecretEntry[]): McpSecretKey[] => l.map((s) => ({ key: s.key, set: this.isSet(s) }));
    return {
      name: r.name,
      transport: r.transport,
      enabled: r.enabled,
      trusted: this.isTrusted(r),
      command: r.command,
      args: r.args,
      workingDirectory: r.workingDirectory,
      url: r.url,
      tools: r.tools,
      env: keys(r.env),
      headers: keys(r.headers),
      needsSecrets: [...r.env, ...r.headers].some((s) => s.value === undefined && !this.isSet(s)), // an empty value known in this run is passed as it is
      ...([...r.env, ...r.headers].some((s) => s.value === undefined && s.unread) ? { unread: true as const } : {}),
    };
  }

  /** A value is known, or stored encrypted and not yet unlocked (shown as set without decrypting it). */
  private isSet(s: SecretEntry): boolean {
    if (s.value !== undefined) return s.value !== '';
    if (this.unlocked || !this.secretsPersist) return false;
    return s.legacyEnc !== undefined || (s.ref !== undefined && this.vaultBlob !== undefined);
  }

  private validKey(key: unknown): key is string {
    return typeof key === 'string' && key.length > 0 && key.length <= MAX_KEY;
  }

  private recsOf(key: string): Rec[] {
    return this.folders.get(key) ?? [];
  }

  private find(key: string, name: string): Rec | undefined {
    return this.recsOf(key).find((r) => lc(r.name) === lc(name));
  }

  /**
   * Spec 083 FR-005 (issue 699): every secret value of one folder's extras that is known in memory right now, enabled or not, trusted or
   * not (4 characters or more, longest first). It NEVER decrypts: a value still locked in the vault is simply not included, so a notes save
   * cannot cause an OS keychain prompt. Main only; the values are used to mask text and never leave it.
   */
  knownSecretValues(key: string): string[] {
    if (!this.validKey(key)) return [];
    const out = new Set<string>();
    for (const r of this.recsOf(key)) {
      for (const v of mcpSecretValues({ x: McpStore.known(r) })) out.add(v); // the rule of every typed list: the whole values, what is held inside them, and the references
    }
    return [...out].sort((a, b) => b.length - a.length);
  }

  /**
   * Spec 120 T560 slice 5: main does not know a value that a text can hold. Never decrypts; the MCP texts give the neutral sentence while it is true.
   * Live (`start`: the chat's `off` and `reserved`, as `forSession` takes them): an extra this start would pass waits in a vault not tried in this run. A value that could not be read
   * does not count: `forSession` skips its server, so no chat of this run got it.
   * History (no `start`): any enabled, trusted extra, and also a value that could not be read (`unread`), until the person enters it again, removes the server or switches it off: an
   * earlier run could have passed it.
   * Both: the extras are too long to be read for the parts of their values.
   */
  hasLockedFor(key: string, start?: { off: Iterable<string>; reserved: Iterable<string> }): boolean {
    if (!this.validKey(key)) return false;
    const [off, taken] = [new Set(start?.off), new Set([...(start?.reserved ?? [])].map(lc))];
    const passed = this.recsOf(key).filter((r) => !this.startSkips(r, off, taken));
    const waits = (s: SecretEntry): boolean => !this.unlocked && McpStore.pending(s) && !s.unread; // kept since a failed read: as unread as before (issue #2425)
    const unread = (s: SecretEntry): boolean => !start && s.unread === true;
    return tooMuchText(passed.map((r) => McpStore.known(r))) || passed.some((r) => [...r.env, ...r.headers].some((s) => s.value === undefined && (waits(s) || unread(s))));
  }

  /** Review of PR 2424, round 5: an enabled, trusted extra of the folder has a value that could not be read (`unread`): an app that restores servers on a resume could run it again. */
  hasUnread(key: string): boolean {
    if (!this.validKey(key)) return false;
    return this.recsOf(key).some((r) => !this.startSkips(r, new Set(), new Set()) && [...r.env, ...r.headers].some((s) => s.value === undefined && s.unread === true));
  }

  /** The one rule for "a start does not pass this extra", before its values are looked at (`forSession`, `hasLockedFor`): switched off (in the folder or for this chat), a name of the Copilot CLI list, not trusted. */
  private startSkips(r: Rec, off: ReadonlySet<string>, taken: ReadonlySet<string>): 'off' | 'taken' | 'untrusted' | undefined {
    if (!r.enabled || off.has(r.name)) return 'off';
    if (taken.has(lc(r.name))) return 'taken';
    return this.isTrusted(r) ? undefined : 'untrusted';
  }

  /** An extra with the values known in memory now. */
  private static known(r: Rec): Pick<McpServerSpec, 'env' | 'headers' | 'url' | 'command' | 'args'> {
    const rec = (l: SecretEntry[]): Record<string, string> => Object.fromEntries(l.flatMap((e) => (typeof e.key === 'string' && typeof e.value === 'string' ? [[e.key, e.value]] : [])));
    return { env: rec(r.env), headers: rec(r.headers), url: r.url, command: r.command, args: r.args };
  }

  /** True when reading any session's secret values (`forSession`) cannot decrypt anything: the vault is open already, or nothing waits in it. */
  noPrompt(): boolean {
    return this.unlocked || !this.allRecs().some((r) => [...r.env, ...r.headers].some((s) => McpStore.pending(s)));
  }

  /** The extras of one folder/workspace (secrets masked). */
  list(key: string): McpServerView[] {
    return this.validKey(key) ? this.recsOf(key).map((r) => this.view(r)) : [];
  }

  /**
   * Names only (spec 024 FR-015): the extras of every saved folder, in any state (on, off, untrusted, secrets missing), each exact name once,
   * for the Settings > Places list. Memory only; no command, URL, env, folder key or path. A name that
   * matches `reserved` (the Copilot CLI list, built-in servers) ignoring case is left out: its CLI row already covers it.
   */
  extraNames(reserved: Iterable<string> = []): string[] {
    const taken = new Set<string>([...reserved].map(lc));
    const out = new Set<string>();
    for (const list of this.folders.values())
      for (const r of list) {
        if (typeof r.name !== 'string' || !NAME_RE.test(r.name) || r.name === '__proto__' || taken.has(lc(r.name))) continue;
        out.add(r.name);
      }
    return [...out].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).slice(0, MAX_EXTRA_NAMES);
  }

  trustInfo(key: string, name: string): McpTrustInfo | undefined {
    const r = this.validKey(key) ? this.find(key, name) : undefined;
    return r && { name: r.name, transport: r.transport, command: r.command, args: r.args, workingDirectory: r.workingDirectory, url: r.url };
  }

  /**
   * Add (`originalName` undefined) or edit an extra of this folder. A change of command/args/URL/type switches the server off and drops
   * its trust. `reserved` = names that already mean something else (the Copilot CLI list, the built-in server): refused.
   */
  upsert(key: string, input: unknown, originalName?: string, reserved: Iterable<string> = []): StoreResult {
    if (!this.validKey(key)) return { ok: false, error: 'Unknown folder.' };
    const v = validateInput(input);
    if (!v.ok) return { ok: false, error: v.error };
    const x = v.value;
    if ([...reserved].some((n) => lc(n) === lc(x.name))) return { ok: false, error: `"${x.name}" is already a server of the Copilot CLI list. Pick another name.` };
    const cur = originalName ? this.find(key, originalName) : undefined;
    if (originalName && !cur) return { ok: false, error: 'That server no longer exists.' };
    const clash = this.find(key, x.name);
    if (clash && clash !== cur) return { ok: false, error: `A server named "${x.name}" already exists in this folder.` };
    const list = this.recsOf(key);
    if (!cur && list.length >= MAX_SERVERS) return { ok: false, error: `At most ${MAX_SERVERS} servers per folder.` };
    if (!cur && !this.folders.has(key) && this.folders.size >= MAX_FOLDERS) return { ok: false, error: `Extras are kept for at most ${MAX_FOLDERS} folders.` };
    // A kept value (input without a value) keeps its place in the vault, still locked; a new value marks the vault for rewriting.
    const merge = (incoming: { key: string; value?: string }[], old: SecretEntry[]): SecretEntry[] =>
      incoming.map((s) => {
        if (s.value !== undefined) return { key: s.key, value: s.value };
        const o = old.find((x) => lc(x.key) === lc(s.key));
        return { key: s.key, value: o?.value, ref: o?.ref, legacyEnc: o?.legacyEnc, ...(o?.unread ? { unread: true } : {}) };
      });
    const next: Rec = {
      name: x.name,
      transport: x.transport,
      enabled: cur?.enabled ?? false,
      command: x.command,
      args: x.args,
      workingDirectory: x.workingDirectory,
      url: x.url,
      tools: x.tools,
      trust: cur?.trust,
      env: merge(x.env ?? [], cur?.env ?? []),
      headers: merge(x.headers ?? [], cur?.headers ?? []),
    };
    if (cur && trustHash(cur) !== trustHash(next)) {
      next.trust = undefined;
      next.enabled = false;
    }
    if ([...(x.env ?? []), ...(x.headers ?? [])].some((s) => s.value !== undefined)) this.vaultDirty = true;
    else if (cur) {
      // A stored value whose key was removed or renamed must leave the vault too.
      const kept = new Set([...next.env, ...next.headers].map((s) => s.ref ?? s.legacyEnc));
      if ([...cur.env, ...cur.headers].some((s) => (s.ref ?? s.legacyEnc) !== undefined && !kept.has(s.ref ?? s.legacyEnc))) this.vaultDirty = true;
    }
    const out = list.slice();
    if (cur) out[out.indexOf(cur)] = next;
    else out.push(next);
    this.folders.set(key, out);
    this.save();
    return { ok: true, view: this.view(next) };
  }

  remove(key: string, name: string): boolean {
    const r = this.validKey(key) ? this.find(key, name) : undefined;
    if (!r) return false;
    const out = this.recsOf(key).filter((x) => x !== r);
    if (out.length) this.folders.set(key, out);
    else this.folders.delete(key);
    if ([...r.env, ...r.headers].some((s) => s.ref !== undefined || s.value !== undefined)) this.vaultDirty = true; // its values leave the vault
    this.save();
    return true;
  }

  /** Enabling an untrusted server returns `needsTrust` until called again with `trustAck` (the user confirmed the shown command). */
  setEnabled(key: string, name: string, enabled: boolean, trustAck = false): StoreResult {
    const r = this.validKey(key) ? this.find(key, name) : undefined;
    if (!r) return { ok: false, error: 'Unknown server.' };
    if (enabled && !this.isTrusted(r)) {
      if (!trustAck) return { ok: false, needsTrust: this.trustInfo(key, r.name) };
      r.trust = trustHash(r);
    }
    r.enabled = enabled;
    this.save();
    return { ok: true, view: this.view(r) };
  }

  private static toolList(v: unknown): string[] {
    if (!Array.isArray(v)) return [];
    return [...new Set(v.filter((t): t is string => typeof t === 'string' && MCP_TOOL_OFF_RE.test(t)))].slice(0, MAX_TOOLS_OFF);
  }

  /** Spec 069 FR-061: the tools turned off in this folder, by server (a copy). */
  toolsOffFor(key: string): Record<string, string[]> {
    const m = this.validKey(key) ? this.toolsOff.get(key) : undefined;
    return m ? Object.fromEntries(Object.entries(m).map(([s, l]) => [s, [...l]])) : {};
  }

  /** Spec 069 FR-061: replace the list of turned-off tools of one server in one folder (empty = all on). */
  setToolsOff(key: string, server: string, tools: unknown): { ok: boolean; error?: string } {
    if (!this.validKey(key) || typeof server !== 'string' || !server || server.length > 64 || server === '__proto__') return { ok: false, error: 'Unknown server.' };
    // FR-063 (change 2026-10-22): a name the agent apps' filters cannot carry is refused, not stored as "off" while it stays usable.
    const odd = Array.isArray(tools) ? tools.find((t) => typeof t === 'string' && t.length > 0 && t.length <= 128 && !MCP_TOOL_OFF_RE.test(t)) : undefined;
    if (odd !== undefined) return { ok: false, error: `"${String(odd).slice(0, 64)}" cannot be turned off: Agent Durbar can only turn off tools named with letters, digits, "_", "." or "-".` };
    const list = McpStore.toolList(tools);
    const m = { ...(this.toolsOff.get(key) ?? {}) };
    if (list.length) m[server] = list;
    else delete m[server];
    if (!hasOwn(m, server) && !Object.keys(m).length) this.toolsOff.delete(key);
    else {
      if (Object.keys(m).length > MAX_TOOL_SERVERS) return { ok: false, error: 'Too many servers with tools turned off in this folder.' };
      if (!this.toolsOff.has(key) && this.toolsOff.size >= MAX_FOLDERS) return { ok: false, error: `Kept for at most ${MAX_FOLDERS} folders.` };
      this.toolsOff.set(key, m);
    }
    this.save();
    return { ok: true };
  }

  ambientDisabled(): string[] {
    return [...this.disabledAmbient];
  }

  /** A Copilot CLI name, or `claude:<name>` for a Claude Code list entry (spec 069 FR-009). */
  setAmbientDisabled(name: string, disabled: boolean): void {
    if (typeof name !== 'string' || !name || name.length > 80) return;
    if (disabled) this.disabledAmbient.add(name);
    else this.disabledAmbient.delete(name);
    this.save();
  }

  /**
   * What a new session of an agent in folder `key` gets: that folder's enabled + trusted extras as `mcpServers` (never another
   * folder's), and the names to switch off (CLI-list servers turned off globally, plus the names this agent turned off).
   * `reserved` = CLI-list/built-in names: an extra with such a name is skipped (a name must mean one server).
   */
  forSession(key: string, agentDisabled: Iterable<string> = [], reserved: Iterable<string> = []): SessionMcp {
    const off = new Set<string>(agentDisabled);
    const taken = new Set<string>([...reserved].map(lc));
    const mcpServers: Record<string, McpServerSpec> = {};
    const skipped: { name: string; reason: string }[] = [];
    for (const r of this.validKey(key) ? this.recsOf(key) : []) {
      const why = this.startSkips(r, off, taken);
      if (why === 'off') continue;
      if (why === 'taken') {
        skipped.push({ name: r.name, reason: 'same name as a Copilot CLI server: rename it' });
        continue;
      }
      if (why === 'untrusted') {
        skipped.push({ name: r.name, reason: 'not trusted: review and confirm it in this folder\'s MCP extras' });
        continue;
      }
      if ([...r.env, ...r.headers].some((s) => McpStore.pending(s))) this.unlock(); // the only read at session start, once per run
      if ([...r.env, ...r.headers].some((s) => s.value === undefined)) {
        skipped.push({ name: r.name, reason: 'secret values are not available: enter them again in this folder\'s MCP extras, or remove or switch off the server' });
        continue;
      }
      const kv = (l: SecretEntry[]): Record<string, string> => Object.fromEntries(l.map((s) => [s.key, s.value as string]));
      mcpServers[r.name] =
        r.transport === 'stdio'
          ? { type: 'stdio', command: r.command, args: r.args ?? [], env: kv(r.env), workingDirectory: r.workingDirectory, tools: r.tools ?? ['*'] }
          : { type: r.transport, url: r.url, headers: kv(r.headers), tools: r.tools ?? ['*'] };
    }
    // A name that is passed inline is not also listed as disabled (disabling a name would switch the inline server off too).
    const disabledMcpServers = [...new Set([...this.disabledAmbient, ...off])].filter((n) => !hasOwn(mcpServers, n) && !n.startsWith('claude:'));
    return { mcpServers, disabledMcpServers, skipped };
  }
}
