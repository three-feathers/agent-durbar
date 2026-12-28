/**
 * Spec 116 T009 (FR-022, FR-050, FR-001): the memory note for one session's first typed message. Pure of Electron: every dependency is injected.
 * `preview` builds the block for the composer (the nonce stays in memory here, per agent, never on disk or in a log); `take` is asked by the send:
 * it rebuilds the block with the previewed nonce and hands it out only when it equals what the person saw, byte for byte. Everything fails closed:
 * the memory off or refused (`roots` empty), a throw, a path with a hidden character, a changed preview, an already sent session: no note.
 * Durbar reads only the folder's top-level NAMES (one `readdir`): never a file (FR-050).
 */
import { entryNameOf, noteBody, noteClose, noteOpen } from '../shared/memorynote';
import { unhide } from '../shared/redact';
import type { ChainPart, FirstSource } from './firstmessage';

export interface MemoryNoteDeps {
  /** `MemoryOps.readRoots()`: the real path of the folder while the memory is on and T002 passes now, else none */
  roots(agentId: string): string[];
  /** the memory folder(s) this session was STARTED with: the note names the live folder only while it is still the same one */
  startRoots(agentId: string): readonly string[];
  /** ONE `readdir` of the folder's top level, names only */
  names(dir: string): string[];
  /** the record key of this session AND this memory folder (`fingerprint(app id, resume id, folder)`): a session resumed later with another memory folder gets one note for it, or undefined when it cannot be told */
  keyOf(agentId: string, folder: string): string | undefined;
  sent: { has(key: string): boolean; claim(key: string): boolean; release(key: string): void; commit(key: string): void };
}
export interface NotePreview { id: string; text: string }
export interface NoteTaken { text: string; commit(): void; release(): void }

/**
 * Spec 114 T011: the memory note as a source of the shared chain (`FirstMessage`, `src/main/firstmessage.ts`). `build` and `key` fail closed (undefined:
 * memory off or refused, a throw, a hidden character in the path, a session that did not start with this folder). The nonce, the mask check, the
 * preview and the claim are the chain's, not this file's.
 */
export function memorySource(d: MemoryNoteDeps): FirstSource {
  const keyFor = (agentId: string, dir: string): string | undefined => d.keyOf(agentId, dir);
  /** the live memory folder and this session's record key for it, or undefined */
  const locate = (agentId: string): { dir: string; key: string } | undefined => {
    try {
      const dir = d.roots(agentId)[0];
      if (typeof dir === 'string' && d.startRoots(agentId)[0] !== dir) return undefined; // a session started before the memory was on, or with another folder, cannot read this one
      if (typeof dir !== 'string' || !dir || unhide(dir) !== dir || /[\u0000-\u001f\u007f]/.test(dir)) return undefined;
      const key = keyFor(agentId, dir);
      return key === undefined ? undefined : { dir, key };
    } catch { return undefined; }
  };
  /** the key each part was built with: ONE lookup of the folder gives both the note's folder and its record key, so they cannot come from two different lookups */
  const made = new WeakMap<ChainPart, string>(); // the folder; the session's part of the key is read again (spec 012 FR-524)
  return {
    kind: 'memory',
    build(agentId): ChainPart | undefined {
      const at = locate(agentId);
      if (!at) return undefined;
      let names: string[] = [];
      try { names = d.names(at.dir); } catch { names = []; } // a folder that cannot be listed still gets its note, without an entry line
      const part: ChainPart = { id: 'memory', open: noteOpen, body: noteBody(at.dir, entryNameOf(names)), close: noteClose };
      made.set(part, at.dir);
      return part;
    },
    key: (agentId, part) => { const folder = made.get(part); return folder === undefined ? undefined : keyFor(agentId, folder); },
    has: (key) => d.sent.has(key),
    claim: (key) => d.sent.claim(key),
    commit: (key) => d.sent.commit(key),
    release: (key) => d.sent.release(key),
  };
}

/**
 * The memory folder(s) each session was STARTED with: `ask` records what a start asked the adapter to read (the draft or agent object, before the id is
 * known), `begin` ties it to the session id once the start has gone through, `of` is what `MemoryNote` is given. A session never started with the memory on
 * has none, so it is offered no note (it cannot read the folder).
 */
export class StartRoots {
  private readonly asked = new WeakMap<object, readonly string[]>();
  private readonly started = new Map<string, readonly string[]>();
  ask(a: object, roots: readonly string[] | undefined): void { this.asked.set(a, roots ?? []); }
  begin(id: string, a: object): void { this.started.set(id, this.asked.get(a) ?? []); }
  of(id: string): readonly string[] { return this.started.get(id) ?? []; }
}
