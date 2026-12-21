/**
 * Spec 114 T012 (FR-021, FR-024): the send path of the first-message chain, with test sources and fakes (no Electron, no adapter process, no credits).
 * `FirstMessage.take` compares the rebuild part by part and answers `{ refused: 'rulesChanged' }` or `{ refused: 'tooLong' }`; `sendWithFirstMessage`
 * (`src/main/agentops.ts`) asks `take` only after the slash is expanded and only for a line that carries the chain, and records every part after `ad.send`
 * resolved. The rules sources are in main's chain since T015 (no switch). `npm run test:rulessend`.
 *
 * Mutants: `RULESSEND_MUTANT=<name>` rewrites one anchor (exactly once, else exit 99) in a COMPILED module (a copy next to it, removed at exit) or in a
 * source text read in memory, and the file runs again: it must fail in the section named in MUTANTS with the message named in EXPECT.
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import { spawnSync } from 'child_process';
// type-only imports make tsc compile these modules into dist-scripts (they are loaded by path below, so a mutant can replace one)
import type { FirstMessage } from '../src/main/firstmessage';
import type { sendWithFirstMessage } from '../src/main/agentops';
import type { folderFirstSent } from '../src/main/rulessource';
import type { loadDigestKey } from '../src/main/digestkey';
import type { FolderStore } from '../src/main/folders';
import type { generalPart } from '../src/shared/rulesframe';
import type { noteOpen } from '../src/shared/memorynote';
void (0 as unknown as [FirstMessage, typeof sendWithFirstMessage, typeof generalPart, typeof noteOpen, typeof folderFirstSent, FolderStore, typeof loadDigestKey]);

const ROOT = path.join(__dirname, '..', '..');
const COMPILED = path.join(__dirname, '..', 'src');
type Mut = { needsSymlink?: true } & ({ kind: 'js'; mod: string; from: string; to: string; section: string } | { kind: 'src'; file: string; from: string; to: string; section: string });
const MUTANTS: Record<string, Mut> = {
  // only the memory part changed in the eyes of the person, but a rules part differs too: the rules must not go
  rulesGoWhenMemoryDiffers: { kind: 'js', mod: 'main/firstmessage', from: 'if (k && k.block === p.blocks[i] && keyKept(k.s, agentId, p.keys[i], k.key))', to: "if (k && (k.block === p.blocks[i] && keyKept(k.s, agentId, p.keys[i], k.key) || (b.kept.find((x) => x.kind === 'memory')?.block !== p.blocks[p.kinds.indexOf('memory')] && kind !== 'memory')))", section: 'parts' },
  staleRulesAccepted: { kind: 'js', mod: 'main/firstmessage', from: 'rulesChanged = true;', to: 'rulesChanged = false;', section: 'stale' },
  limitRemoved: { kind: 'js', mod: 'main/firstmessage', from: '> exports.MAX_FIRST_CHARS)', to: '> Infinity)', section: 'limit' },
  prefixBeforeExpansion: { kind: 'js', mod: 'main/agentops', from: 'ad.expandSlashCommand(id, text)', to: "ad.expandSlashCommand(id, (typeof prefix === 'function' ? (prefix(text.length) ?? '') : (prefix ?? '')) + '\\n\\n' + text)", section: 'send' },
  prefixOnTypedLine: { kind: 'js', mod: 'main/agentops', from: '(!!expanded || !/^\\s*\\//.test(text))', to: 'true', section: 'send' },
  commitWhenSendThrows: { kind: 'js', mod: 'main/agentops', from: 'taken?.release();', to: 'taken?.commit();', section: 'send' },
  limitRefusesMemoryOnlyToo: { kind: 'js', mod: 'main/firstmessage', from: "if (hasRules)\n                    return { refused: 'tooLong'", to: "if (true)\n                    return { refused: 'tooLong'", section: 'limit' },
  claimFailsOpenForRules: { kind: 'js', mod: 'main/firstmessage', from: 'if (hasRules) {\n                        this.drop(slot);', to: 'if (false) {\n                        this.drop(slot);', section: 'claim' },
  claimThrowFailsOpen: { kind: 'js', mod: 'main/firstmessage', from: 'catch {\n                    got = false;', to: 'catch {\n                    got = true;', section: 'throws' },
  outerCatchFailsOpen: { kind: 'js', mod: 'main/firstmessage', from: 'return rules ? changed : undefined; // fail closed', to: 'return undefined; // fail closed', section: 'throws' },
  supersededIdSent: { kind: 'js', mod: 'main/firstmessage', from: 'this.gone.set(id, now + exports.PREVIEW_MS);', to: '', section: 'gone' },
  goneNotAsked: { kind: 'js', mod: 'main/firstmessage', from: 'return until !== undefined && this.now() < until ? changed : undefined;', to: 'return undefined;', section: 'gone' },
  inFlightAsChanged: { kind: 'js', mod: 'main/firstmessage', from: "if (rules && this.flying.has(p.id))\n                return { refused: 'inFlight', error: exports.IN_FLIGHT_ERROR };", to: '', section: 'inflight' },
  inFlightTombstoned: { kind: 'js', mod: 'main/firstmessage', from: 'if (p.kinds.some(isRules) && !this.flying.has(p.id))', to: 'if (p.kinds.some(isRules))', section: 'inflight' },
  releaseNotTombstoned: { kind: 'js', mod: 'main/firstmessage', from: 'this.tomb(id); }, // a preview replaced while the send ran', to: 'void 0; }, // a preview replaced while the send ran', section: 'inflight' },
  refusalDropsAttachments: { kind: 'src', file: 'src/renderer/app.js', from: '&&atts&&atts.length&&!attached.length){attached=atts.slice();renderAttached();}', to: '&&false){attached=atts.slice();renderAttached();}', section: 'window' },
  inFlightMarksReady: { kind: 'src', file: 'src/renderer/app.js', from: ",'Not sent',atts,r.refused==='inFlight');", to: ",'Not sent',atts,false);", section: 'window' },
  refusalNotAnnounced: { kind: 'src', file: 'src/renderer/app.js', from: "noteSeen(addNote(chat,esc((r.error&&deskText(r.error))||'Not sent.')),", to: "void (addNote(chat,esc((r.error&&deskText(r.error))||'Not sent.'))),void (", section: 'window' },
  refusalShownAsFailed: { kind: 'src', file: 'src/renderer/app.js', from: "if(r&&(r.refused==='rulesChanged'||r.refused==='tooLong'||r.refused==='inFlight')){", to: "if(false){", section: 'window' },
  refusalSkipsPreview: { kind: 'src', file: 'src/renderer/app.js', from: "refreshMemNote(a,(r.error&&deskText(r.error))||'Not sent.');return;}", to: "return;}", section: 'window' },
  inFlightMarksIdle: { kind: 'src', file: 'src/main/ipc/agents.ts', from: "if (r.refused === 'inFlight') { /* the first message is still being sent: its state stands */ } else if (r.refused)", to: 'if (r.refused)', section: 'wiring' },
  refusalMarkedFailed: { kind: 'src', file: 'src/main/ipc/agents.ts', from: 'if (r.refused) agentState.noteNotSent(id); else', to: 'if (false) agentState.noteNotSent(id); else', section: 'wiring' },
  mainRefusalUnmarked: { kind: 'src', file: 'src/main/main.ts', from: 'error: refused.error, refused: refused.refused, ', to: 'error: refused.error, ', section: 'wiring' },
  mainChainWithoutTyped: { kind: 'src', file: 'src/main/main.ts', from: 'first ? (n) => getFirstMessage()?.take(id, first.noteId, n) : undefined', to: '(n) => getFirstMessage()?.take(id, first?.noteId, n)', section: 'wiring' },
  ipcNoteIdWithoutTyped: { kind: 'src', file: 'src/main/ipc/agents.ts', from: 'typed ? { noteId:', to: 'true ? { noteId:', section: 'wiring' },
  sameAnySession: { kind: 'js', mod: 'main/rulessource', from: '&& (a.sid === b.sid || a.sid === agentId)', to: '&& true', section: 'resolve' },
  sameNeverAsked: { kind: 'js', mod: 'main/firstmessage', from: 'previewed === now ||', to: 'previewed === now || false &&', section: 'resolve' },
  sameDigestIgnored: { kind: 'js', mod: 'main/rulessource', from: 'a.digest === b.digest &&', to: '', section: 'resolve' },
  sameFolderIgnored: { kind: 'js', mod: 'main/rulessource', from: 'a.ws === b.ws &&', to: '', section: 'resolve' },
  simRulesChangedWords: { kind: 'src', file: 'src/renderer/sim.ts', from: "const RULES_CHANGED = 'The rules changed.", to: "const RULES_CHANGED = 'The rules have changed.", section: 'resolve' },
  simTakeIgnoresUsable: { kind: 'src', file: 'src/renderer/sim.ts', from: "b[0] !== 'memory' || simNote.usable()", to: 'true', section: 'resolve' },
  skipInMemoryOnly: { kind: 'js', mod: 'main/rulessource', from: 'return { ok: st.skipFirstSent(t.ws, t.sid) === true };', to: "claimed.add(slot(t.ws, t.sid, 'general')); claimed.add(slot(t.ws, t.sid, 'floor')); return { ok: true };", section: 'skip' },
  skipNotCarried: { kind: 'js', mod: 'main/rulessource', from: '|| st.firstSentOf(t.ws, t.sid))', to: '|| true)', section: 'skip' },
  keyOfNoCarry: { kind: 'js', mod: 'main/rulessource', from: 'carry(agentId, t); return t ? JSON.stringify([t.ws, t.sid, kind, digest])', to: 'return t ? JSON.stringify([t.ws, t.sid, kind, digest])', section: 'skip' },
  carryForever: { kind: 'js', mod: 'main/rulessource', from: 'st.forgetSkippedFirstSent(t.ws, agentId);', to: '0;', section: 'skip' },
  carryLostOnRestart: { kind: 'js', mod: 'main/folders', from: 'cur.firstSent = (cur.firstSent ?? []).filter((x) => x.id !== id);\n        this.save();', to: 'cur.firstSent = (cur.firstSent ?? []).filter((x) => x.id !== id);', section: 'skip' },
  skipLineAfterRestart: { kind: 'js', mod: 'main/rulessource', from: ' && !(d.hadHistory?.(agentId) ?? false);', to: ';', section: 'skip' },
  forgetRemovesSent: { kind: 'js', mod: 'main/folders', from: '|| !old.skipped || old.parts.length > 0)', to: '|| !old.skipped)', section: 'skip' },
  skipLineForever: { kind: 'js', mod: 'main/rulessource', from: ' && !gone.has(goneKey(t))', to: '', section: 'skip' },
  skipDropsMemory: { kind: 'js', mod: 'main/firstmessage', from: 'skip = { rulesSkipped: true };', to: 'return { none: true, rulesSkipped: true };', section: 'skip' },
  sameKeyUnwired: { kind: 'src', file: 'src/main/main.ts', from: 'keyOf: firstSentRecord.keyOf, sameKey: firstSentRecord.sameKey,', to: 'keyOf: firstSentRecord.keyOf,', section: 'resolve' },
  // spec 114 T014 (FR-025)
  digestNotStored: { kind: 'js', mod: 'main/rulessource', from: '(0, firstmessage_1.partDigestOf)(part)', to: "Buffer.from(part.body).toString('hex').slice(0, 16)", section: 'record' },
  recordBeforeSend: { kind: 'js', mod: 'main/firstmessage', from: 'this.flying.add(p.id);', to: 'this.flying.add(p.id); held.forEach((k) => k.s.commit(k.key));', section: 'record' },
  recordOnFailedSend: { kind: 'js', mod: 'main/agentops', from: 'taken?.release();', to: 'taken?.commit();', section: 'record' },
  recordInMemoryOnly: { kind: 'js', mod: 'main/rulessource', from: 'd.store()?.recordFirstSent(p.ws, p.sid, p.kind, p.digest, stamp(p.ws));', to: '', section: 'record' },
  firstSentExported: { kind: 'js', mod: 'main/folders', from: 'firstSent: false,', to: 'firstSent: true,', section: 'export' },
  capOffByOne: { kind: 'js', mod: 'main/folders', from: "{ id, parts, ...(old?.skipped ? { skipped: true } : {}), ...(known ? { keyId: known } : {}), ...(fl ? { floor: fl } : {}) }].slice(-exports.MAX_FIRST_SENT);", to: "{ id, parts, ...(old?.skipped ? { skipped: true } : {}), ...(known ? { keyId: known } : {}), ...(fl ? { floor: fl } : {}) }].slice(-exports.MAX_FIRST_SENT - 1);", section: 'store' },
  unchangedSkipLoosened: { kind: 'js', mod: 'main/folders', from: 'old?.parts.some((p) => p.kind === kind && p.digest === digest)', to: 'old?.parts.some((p) => p.kind === kind)', section: 'store' },
  upperHexDigest: { kind: 'js', mod: 'main/folders', from: 'const DIGEST16 = /^[0-9a-f]{16}$/;', to: 'const DIGEST16 = /^[0-9a-fA-F]{16}$/;', section: 'store' },
  lookupIgnoresKind: { kind: 'js', mod: 'main/rulessource', from: 'x.kind === kind && x.digest === digest', to: 'x.digest === digest', section: 'store' },
  targetIsChatId: { kind: 'js', mod: 'main/rulessource', from: 'sid: d.resumeIdFor(id)', to: 'sid: id', section: 'store' },
  unkeyedDigest: { kind: 'js', mod: 'main/firstmessage', from: "(0, crypto_1.createHmac)('sha256', key)", to: "(0, crypto_1.createHash)('sha256')", section: 'digestkey' },
  constantDigestKey: { kind: 'js', mod: 'main/digestkey', from: '(0, crypto_1.randomBytes)(32)', to: 'Buffer.alloc(32)', section: 'digestkey' },
  keyInRecord: { kind: 'js', mod: 'main/rulessource', from: '(0, firstmessage_1.partDigestOf)(part)', to: "globalThis.__dkey.toString('hex').slice(0, 16)", section: 'record' },
  standInCollapses: { kind: 'js', mod: 'main/firstmessage', from: "'f' + n.toString(16).padStart(15, '0')", to: '(0x1000000000000000 + n).toString(16).padStart(16, \'0\')', section: 'candidate' },
  hasByKindAndDigest: { kind: 'js', mod: 'main/rulessource', from: 'return claimed.has(s) || recorded(p.ws, p.sid);', to: "return claimed.has(s) || !!d.store()?.firstSentOf(p.ws, p.sid)?.parts.some((x) => x.kind === p.kind && x.digest === p.digest);", section: 'record' },
  hasByKind: { kind: 'js', mod: 'main/rulessource', from: 'return claimed.has(s) || recorded(p.ws, p.sid);', to: "return claimed.has(s) || !!d.store()?.firstSentOf(p.ws, p.sid)?.parts.some((x) => x.kind === p.kind);", section: 'record' },
  unsavedFolderGoes: { kind: 'js', mod: 'main/rulessource', from: 'if (!st || !st.get(ws) ||', to: 'if (!st ||', section: 'record' },
  skipDropsParts: { kind: 'js', mod: 'main/folders', from: '{ id, parts: old?.parts ?? [], skipped: true }', to: '{ id, parts: [], skipped: true }', section: 'store' },
  recordDropsSkip: { kind: 'js', mod: 'main/folders', from: '{ id, parts, ...(old?.skipped ? { skipped: true } : {}), ...(known ? { keyId: known } : {})', to: '{ id, parts, ...(known ? { keyId: known } : {})', section: 'store' },
  shortKeyOk: { kind: 'js', mod: 'main/digestkey', from: 'const KEY_FILE_RE = /^[0-9a-f]{64}\\s*$/;', to: 'const KEY_FILE_RE = /^[0-9a-f]{2,64}\\s*$/;', section: 'digestkey' },
  constFallback: { kind: 'js', mod: 'main/firstmessage', from: '(processKey ??= (0, crypto_1.randomBytes)(32))', to: '(processKey ??= Buffer.alloc(32))', section: 'digestkey' },
  fallbackUncached: { kind: 'js', mod: 'main/firstmessage', from: '(processKey ??= (0, crypto_1.randomBytes)(32))', to: '(0, crypto_1.randomBytes)(32)', section: 'digestkey' },
  writeAfterReadError: { kind: 'js', mod: 'main/digestkey', from: "return { mayWrite: r.code === 'missing' || r.code === 'link' || r.code === 'links' || r.code === 'too-big' || r.code === 'not-file' };", to: 'return { mayWrite: true };', section: 'digestkey' },
  refusedIdSent: { kind: 'js', mod: 'main/rulessource', from: '|| !folders_1.SESSION_ID.test(sid)', to: '', section: 'record' },
  tooBigKept: { kind: 'js', mod: 'main/digestkey', from: " || r.code === 'too-big'", to: '', section: 'digestkey' },
  keySourceDeleted: { kind: 'src', file: 'src/main/main.ts', from: 'setDigestKeySource(() => (digestKeyValue ??= loadDigestKey(', to: 'void (() => (digestKeyValue ??= loadDigestKey(', section: 'recordwiring' },
  linkNotReplaced: { kind: 'js', mod: 'main/digestkey', from: " || r.code === 'link'", to: '', section: 'digestkey' },
  noLstat: { kind: 'js', mod: 'main/digestkey', from: '(0, samefileread_1.readSameFile)(file, 256, f)', to: "require('../shared/cappedread').readCapped(f, { O_RDONLY: f.constants.O_RDONLY, O_NOFOLLOW: f.constants.O_NOFOLLOW, O_NONBLOCK: f.constants.O_NONBLOCK }, file, 256)", section: 'digestkey' }, // the flags inline: `memorygit` is not in this suite's import closure, so a fresh Fast lane compile has no memorygit.js (found at #2415)
  notFileKept: { kind: 'js', mod: 'main/digestkey', from: " || r.code === 'not-file'", to: '', section: 'digestkey' },
  noIdentityCheck: { kind: 'js', mod: 'main/samefileread', from: "id.ino !== st.ino || id.dev !== st.dev ? 'replaced' : undefined", to: 'undefined', section: 'digestkey' },
  linkWrittenThrough: { needsSymlink: true, kind: 'js', mod: 'main/digestkey', from: '(0, atomicwrite_1.atomicWriteSync)(p, t, undefined, { mode: 0o600 })', to: '(0, atomicwrite_1.atomicWriteSync)(require(\'fs\').existsSync(p) ? require(\'fs\').realpathSync(p) : p, t, undefined, { mode: 0o600 })', section: 'digestkey' },
  writeFailThrows: { kind: 'js', mod: 'main/digestkey', from: 'catch {\n        return key; /* kept in memory', to: 'catch (e) {\n        throw e; /* kept in memory', section: 'digestkey' },
  emptyKeyAccepted: { kind: 'js', mod: 'main/firstmessage', from: 'k.length >= 16', to: 'k.length >= 0', section: 'digestkey' },
  noReadBack: { kind: 'js', mod: 'main/digestkey', from: 'return back ?? key;', to: 'return key;', section: 'digestkey' },
  gateLookupNone: { kind: 'src', file: 'src/main/main.ts', from: 'const firstSentLookup: FirstSentLookup = { ...firstSentRecord.lookup,', to: 'const firstSentLookup: FirstSentLookup = { ...noFirstSent,', section: 'recordwiring' },
  rulesSourceNoRecord: { kind: 'src', file: 'src/main/main.ts', from: 'sent: firstSentRecord.sent, keyOf: firstSentRecord.keyOf,', to: '', section: 'recordwiring' },
};
const EXPECT: Record<string, string> = {
  digestNotStored: 'a restarted chat of the same session id: the history gate strips the parts it recorded',
  recordBeforeSend: 'nothing is recorded while ad.send is running',
  recordOnFailedSend: 'a send that throws writes no firstSent record',
  recordInMemoryOnly: 'a restarted store still knows the session: the resumed id gets nothing',
  firstSentExported: 'firstSent is not in the keys a setup export may carry',
  capOffByOne: 'the live store holds at most 50 sessions of firstSent, the oldest gone',
  unchangedSkipLoosened: 'the same kind with a new digest replaces the digest and writes',
  upperHexDigest: 'a digest that is not 16 lower-case hex is dropped',
  lookupIgnoresKind: 'a general digest does not make a floor part match',
  targetIsChatId: 'a chat whose resume id differs from its Durbar id records under the resume id',
  unkeyedDigest: 'two installs with two keys give two digests for the same text',
  constantDigestKey: 'two installs get two different keys',
  keyInRecord: 'the key is not in durbar-folders.json',
  standInCollapses: 'the stand-in nonces are distinct 16-hex strings for every n',
  hasByKindAndDigest: 'rules that changed after a recorded send are not sent again (FR-026 is the note)',
  hasByKind: 'a floor added after the general rules went is not sent as a first part',
  unsavedFolderGoes: 'a folder with no saved entry gets no rules part',
  skipDropsParts: 'a skip keeps the parts already recorded',
  recordDropsSkip: 'a record after a skip keeps the skip',
  shortKeyOk: 'a key file that is not 64 hex characters is replaced by a new 32-byte key',
  constFallback: 'the fallback key is not the all-zero key',
  fallbackUncached: 'the fallback key of this process is the same for every digest',
  writeAfterReadError: 'a read error writes nothing: the good key file is untouched',
  refusedIdSent: 'a session id the store would refuse counts as recorded: no rules part',
  tooBigKept: 'an oversized key file is replaced by a valid 64-hex key',
  keySourceDeleted: 'main wires the digest key source to the per-install key file',
  linkNotReplaced: 'a link reported by lstat is replaced, not read, on every platform',
  linkWrittenThrough: 'a symlink at the key path is replaced by a regular file and the target is untouched',
  writeFailThrows: 'a directory at the key path does not throw: a key for this run, the directory untouched',
  emptyKeyAccepted: 'a key source that gives a too short key falls back to the process key',
  noReadBack: 'the key on disk after the write is the one adopted',
  noLstat: 'a link reported by lstat is replaced, not read, on every platform',
  notFileKept: 'a non-regular file at the key path is rewritten',
  noIdentityCheck: 'a file swapped between the lstat and the open is never adopted and nothing is written',
  gateLookupNone: 'main reads the history gate from the firstSent record',
  rulesSourceNoRecord: 'main gives the rules sources the firstSent record',
  rulesGoWhenMemoryDiffers: 'the memory part changed and a rules part differs too: refused, the rules do not go',
  staleRulesAccepted: 'a rules part that changed after the preview is refused with rulesChanged',
  limitRemoved: 'chain plus message one character over the limit is refused (tooLong)',
  prefixBeforeExpansion: 'the slash expansion is asked with the typed text only, the chain goes in front of the expansion',
  prefixOnTypedLine: 'a line that goes as typed carries no chain, claims nothing and keeps the preview',
  commitWhenSendThrows: 'a send that throws records nothing and gives the claim back',
  limitRefusesMemoryOnlyToo: 'a memory-only chain over the limit goes without the note and records nothing',
  claimFailsOpenForRules: 'a claim that fails while a rules part goes refuses with rulesChanged and gives back what was held',
  claimThrowFailsOpen: 'a claim that throws is a claim that failed: nothing goes, nothing stays claimed, the rules are offered again',
  outerCatchFailsOpen: 'anything that throws after a rules preview was found refuses and gives back what was held',
  supersededIdSent: 'a send against a replaced, evicted or expired preview id that held rules is refused',
  goneNotAsked: 'a send against a replaced, evicted or expired preview id that held rules is refused',
  inFlightAsChanged: 'a second send while the first is in flight is refused as inFlight, not as rulesChanged',
  inFlightTombstoned: 'a preview replaced while its send is in flight is not tombstoned: a send with its id goes without the chain',
  releaseNotTombstoned: 'a send that gave its claim back after its preview was replaced leaves a dropped id: refused',
  refusalDropsAttachments: 'the refusal puts the files back in the composer when it is empty and on the same agent (also the MCP not-sent path)',
  inFlightMarksReady: 'an inFlight refusal leaves the turn of the message being sent as it is: no Ready',
  refusalNotAnnounced: 'the refusal note is brought into view and read out through the live region',
  refusalShownAsFailed: 'the window shows a refusal as a plain not-sent note, never as Send failed',
  refusalSkipsPreview: 'the window refreshes the preview after a refusal',
  inFlightMarksIdle: 'an inFlight refusal leaves main\'s agent state as the running send left it',
  refusalMarkedFailed: 'a refusal sent nothing: the chat is ready again, not in Error',
  mainRefusalUnmarked: 'sendOp names the refusal so the handler can tell it from a failed send',
  mainChainWithoutTyped: 'main asks for the chain only when `first` is set (a typed send with a preview id)',
  ipcNoteIdWithoutTyped: 'the preview id is passed only for a typed send',
  sameAnySession: 'a session id that changed from one resume id to another is refused, nothing sent',
  sameNeverAsked: 'the first send goes with the rules, not refused with rulesChanged',
  sameDigestIgnored: 'sameKey: a different digest is a different key',
  sameFolderIgnored: 'sameKey: a different folder is a different key',
  simRulesChangedWords: 'the simulator has the rulesChanged sentence of main word for word',
  simTakeIgnoresUsable: 'the simulator leaves a memory part out at send when the memory is off',
  skipInMemoryOnly: 'the skip is in durbar-folders.json',
  skipNotCarried: 'the skip is found under the resume id',
  keyOfNoCarry: 'the skip was carried to the thread id',
  carryForever: 'a new session in the same chat does not inherit it',
  carryLostOnRestart: 'the chat id record is gone on disk and the first thread keeps the skip',
  skipLineAfterRestart: 'after a restart a resumed chat (it has history) does not show the line',
  forgetRemovesSent: 'a sent record is never removed',
  skipLineForever: 'the first message has gone: the line is hidden',
  skipDropsMemory: 'after the skip the preview carries no rules part, but the memory note still goes',
  sameKeyUnwired: 'main gives the rules sources the key check',
};
const mutantName = process.env.RULESSEND_MUTANT || '';
const M = mutantName ? MUTANTS[mutantName] : undefined;
if (mutantName && !M) { console.error('unknown mutant ' + mutantName); process.exit(1); }
const hitsOf = (text: string, from: string): number => text.split(from).length - 1;
const cleanup: string[] = [];
process.on('exit', () => { for (const f of cleanup) fs.rmSync(f, { force: true }); });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function load(mod: string): any {
  const file = path.join(COMPILED, mod + '.js');
  if (M && M.kind === 'js' && M.mod === mod) {
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    if (hitsOf(text, M.from) !== 1) { console.error(`MUTATION DID NOT APPLY: ${mutantName} anchor found ${hitsOf(text, M.from)} times, needs exactly 1`); process.exit(99); }
    const copy = path.join(path.dirname(file), `${path.basename(file, '.js')}.mutant-${process.pid}.js`);
    const mutated = text.split(M.from).join(M.to);
    try { new vm.Script(mutated, { filename: copy }); } catch (e) { console.error('mutant is not valid JavaScript: ' + (e as Error).message); process.exit(99); }
    fs.writeFileSync(copy, mutated); cleanup.push(copy);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(copy);
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require(file);
}
function source(rel: string): string {
  let t = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  if (M && M.kind === 'src' && M.file === rel) {
    if (hitsOf(t, M.from) !== 1) { console.error(`MUTATION DID NOT APPLY: ${mutantName} anchor found ${hitsOf(t, M.from)} times, needs exactly 1`); process.exit(99); }
    t = t.split(M.from).join(M.to);
  }
  return t;
}

const frames = load('shared/rulesframe');
const rsrc = load('main/rulessource');
const fstore = load('main/folders');
const note = load('shared/memorynote');
const fm = load('main/firstmessage');
const dkey = load('main/digestkey');
const sfr = load('main/samefileread');
const TEST_KEY = Buffer.alloc(32, 9);
fm.setDigestKeySource(() => TEST_KEY); // spec 114 FR-025 (review round 2): keyed digests
(globalThis as { __dkey?: Buffer }).__dkey = TEST_KEY; // only the keyInRecord mutant reads it
const ops = load('main/agentops');

let checks = 0;
const ok = (c: unknown, m: string): void => { checks++; assert.ok(c, m); };
const eq = (a: unknown, b: unknown, m: string): void => { checks++; assert.deepStrictEqual(a, b, m); };
const sections: Array<[string, () => void | Promise<void>]> = [];
const section = (name: string, fn: () => void | Promise<void>): void => { sections.push([name, fn]); };

/** the same probe as the symlink tests: a platform or account that cannot create a symlink (Windows without the right) skips them and the mutants that need one */
const CAN_SYMLINK = ((): boolean => {
  const d = fs.mkdtempSync(path.join(require('os').tmpdir(), 'durbar-symprobe-'));
  try { fs.writeFileSync(path.join(d, 'a'), 'x'); fs.symlinkSync(path.join(d, 'a'), path.join(d, 'b')); return true; } catch { return false; } finally { fs.rmSync(d, { recursive: true, force: true }); }
})();
const MAX = 262_144;
const MEM_BODY = ['Memory folder: /example.invalid/brain', note.NOTE_SENTENCE, 'Start with: README.md'].join('\n');
type Kind = 'general' | 'floor' | 'memory';

/** three test sources on the real chain, with one record of what was claimed, committed and released, in the order it happened */
function rig(o: { general?: string; floor?: string; mem?: boolean } = {}) {
  const w = { general: o.general ?? 'Be brief.', floor: o.floor ?? 'Use British spelling.', mem: o.mem ?? true, memBody: MEM_BODY, now: 1_000 };
  const log: string[] = [];
  const done = new Set<string>();
  const held = new Set<string>();
  const refuse = new Set<string>();
  const throwClaim = new Set<string>();
  const throwRelease = new Set<string>();
  const mk = (kind: Kind) => ({
    kind,
    build: () => {
      if (kind === 'memory') return w.mem ? { id: 'memory', open: note.noteOpen, body: w.memBody, close: note.noteClose } : undefined;
      return kind === 'general' ? frames.generalPart(w.general) : frames.floorPart('Client A', w.floor);
    },
    key: () => `${kind}|a1`,
    has: (k: string) => done.has(k) || held.has(k),
    claim: (k: string) => { if (throwClaim.has(k)) throw new Error('claim'); if (done.has(k) || held.has(k) || refuse.has(k)) return false; held.add(k); log.push('claim ' + k); return true; },
    commit: (k: string) => { held.delete(k); done.add(k); log.push('commit ' + k); },
    release: (k: string) => { if (throwRelease.has(k)) throw new Error('release'); held.delete(k); log.push('release ' + k); },
  });
  const first = new fm.FirstMessage([mk('general'), mk('floor'), mk('memory')], { now: () => w.now });
  return { w, log, first, done, held, refuse, throwClaim, throwRelease };
}
const CLAIMS = (log: string[]): string[] => log.filter((x) => x.startsWith('claim'));

interface Sent { text?: string }
function adapter(o: { expand?: (t: string) => Promise<unknown>; throws?: boolean; log?: string[] } = {}) {
  const sent: Sent[] = []; const asked: string[] = [];
  const ad = {
    send: async (_id: string, m: Sent): Promise<void> => { o.log?.push('send'); if (o.throws) throw new Error('refused'); sent.push(m); },
    ...(o.expand ? { expandSlashCommand: async (_id: string, t: string) => { asked.push(t); return o.expand?.(t); } } : {}),
  };
  return { ad, sent, asked };
}
const takeOf = (r: ReturnType<typeof rig>, id: string) => (n: number) => r.first.take('a1', id, n);
const blockText = (text: string, cutAt: string): string => text.slice(0, text.indexOf(cutAt));

// ---------- a rules part that changed after the preview is refused ----------
section('stale', () => {
  // first on purpose: only a rules part differs, the memory part is the one that was shown
  const r = rig(); const p = r.first.preview('a1');
  eq(p.parts, ['general', 'floor', 'memory'], 'the preview holds all three parts');
  r.w.general = 'Be very brief.';
  eq(r.first.take('a1', p.id, 5), { refused: 'rulesChanged', error: fm.RULES_CHANGED_ERROR }, 'a rules part that changed after the preview is refused with rulesChanged');
  eq(CLAIMS(r.log), [], 'and nothing is claimed');
  eq(r.first.take('a1', p.id, 5), { refused: 'rulesChanged', error: fm.RULES_CHANGED_ERROR }, 'a refused preview id that held rules is refused again, never sent without the rules');
  const p2 = r.first.preview('a1'); ok(p2.text.includes('Be very brief.') && p2.id !== p.id, 'the new preview has the new text');
  // the floor changes (a folder moved), a rules part that went, a preview that expired
  const f = rig(); const pf = f.first.preview('a1'); f.w.floor = '';
  eq(f.first.take('a1', pf.id, 0), { refused: 'rulesChanged', error: fm.RULES_CHANGED_ERROR }, 'a rules part that went (the text was emptied) is refused too');
  const e = rig(); const pe = e.first.preview('a1'); e.w.now += 10 * 60 * 1000;
  eq(e.first.take('a1', pe.id, 0), { refused: 'rulesChanged', error: fm.RULES_CHANGED_ERROR }, 'an expired preview that held rules is refused too');
  ok(/rules changed/i.test(fm.RULES_CHANGED_ERROR) && /Send again/.test(fm.RULES_CHANGED_ERROR), 'the refusal says what to do (FR-024 words)');
});

// ---------- part by part ----------
section('parts', () => {
  // memory changed, rules byte-identical: the rules go and the note does not
  const a = rig(); const pa = a.first.preview('a1'); a.w.memBody = MEM_BODY + '\nStart with: OTHER.md';
  const ta = a.first.take('a1', pa.id, 0);
  eq(ta.parts, ['general', 'floor'], 'only the memory part changed: the rules go, `parts` names exactly them');
  eq(ta.text, blockText(pa.text, '\n\n[Memory note '), 'and the text is the previewed rules, byte for byte');
  eq(CLAIMS(a.log), ['claim general|a1', 'claim floor|a1'], 'only what goes is claimed');
  ta.commit(); eq(a.log.filter((x) => x.startsWith('commit')), ['commit general|a1', 'commit floor|a1'], 'and only what went is recorded');
  ok(!a.done.has('memory|a1'), 'the memory note is not recorded as sent');
  // the memory part changed AND a rules part differs: the rules must not go
  const b = rig(); const pb = b.first.preview('a1'); b.w.memBody = MEM_BODY + '\nStart with: OTHER.md'; b.w.general = 'Be very brief.';
  eq(b.first.take('a1', pb.id, 0), { refused: 'rulesChanged', error: fm.RULES_CHANGED_ERROR }, 'the memory part changed and a rules part differs too: refused, the rules do not go');
  eq(CLAIMS(b.log), [], 'nothing claimed');
  // memory went (switched off): the rules go
  const c = rig(); const pc = c.first.preview('a1'); c.w.mem = false;
  eq(c.first.take('a1', pc.id, 0).parts, ['general', 'floor'], 'the memory note went: the rules go');
  // a part that appeared after the preview is not looked at
  const d = rig({ mem: false }); const pd = d.first.preview('a1'); d.w.mem = true;
  const td = d.first.take('a1', pd.id, 0);
  eq(td.parts, ['general', 'floor'], 'a part that was not previewed is left out'); eq(td.text, pd.text, 'and what goes is exactly the preview');
  // a memory-only preview that went stale still sends without the note, as before
  const e = rig({ general: '', floor: '' }); const pe = e.first.preview('a1'); eq(pe.parts, ['memory'], 'rules empty: the memory note alone');
  e.w.memBody = MEM_BODY + '\nStart with: OTHER.md';
  eq(e.first.take('a1', pe.id, 0), undefined, 'a memory-only stale preview sends without the note (nothing is taken)');
  // unchanged: all of it, in PART_ORDER, in one text
  const f = rig(); const pf = f.first.preview('a1'); const tf = f.first.take('a1', pf.id, 0);
  eq(tf.parts, ['general', 'floor', 'memory'], 'nothing changed: every part goes'); eq(tf.text, pf.text, 'exactly the preview');
  // no id, a wrong id: no chain (a send that is not a typed one with its preview id)
  const g = rig(); g.first.preview('a1');
  for (const bad of [undefined, null, 5, '', 'zz', {}]) eq(g.first.take('a1', bad as never, 0), undefined, 'a send without the preview id gets nothing: ' + JSON.stringify(bad));
  eq(CLAIMS(g.log), [], 'and claims nothing');
});

// ---------- the total limit ----------
section('limit', async () => {
  const t0 = Date.now();
  const r = rig(); const p = r.first.preview('a1'); const room = MAX - p.text.length - 2;
  ok(room > 200_000, 'the chain is small next to the limit (' + p.text.length + ')');
  const over = r.first.take('a1', p.id, room + 1);
  eq(over && over.refused, 'tooLong', 'chain plus message one character over the limit is refused (tooLong)');
  ok(/rules/.test(over.error) && /Shorten the message or the rules/.test(over.error) && /turn off Send rules for this chat/.test(over.error) && /262,144/.test(over.error), 'the answer names the rules and the limit and asks to shorten the message or the rules, and points to the Send rules switch (T019)');
  eq(CLAIMS(r.log), [], 'a refusal claims nothing');
  const fit = r.first.take('a1', p.id, room);
  ok(fit && fit.text === p.text, 'exactly at the limit goes (the preview was kept by the refusal)'); fit.release();
  // units are UTF-16 code units (`.length`), like MAX_SLASH_EXPANDED: astral characters count twice
  const sq = rig(); const ps = sq.first.preview('a1'); const want = MAX - ps.text.length - 2;
  const body = (n: number): string => '\u{1F600}'.repeat(Math.floor(n / 2)) + 'x'.repeat(n % 2);
  ok(body(want).length === want, 'the fixture has the exact length');
  const a1 = adapter({ expand: async () => ({ where: 'folder', text: body(want) }) });
  const s1 = await ops.sendWithFirstMessage(a1.ad, 'a1', { text: '/big' }, takeOf(sq, ps.id));
  eq(a1.sent.length, 1, 'an expansion that fits goes'); eq(s1.sentFirst?.parts, ['general', 'floor', 'memory'], 'with the chain'); eq(a1.sent[0].text?.length, MAX, 'and the whole text is exactly the limit');
  const sq2 = rig(); const ps2 = sq2.first.preview('a1');
  const a2 = adapter({ expand: async () => ({ where: 'folder', text: body(want + 1) }) });
  const s2 = await ops.sendWithFirstMessage(a2.ad, 'a1', { text: '/big' }, takeOf(sq2, ps2.id));
  eq(s2.refused && s2.refused.refused, 'tooLong', 'an expansion one character over is refused'); eq(a2.sent, [], 'and nothing reaches the adapter');
  eq(s2.sentFirst, undefined, 'and nothing is reported as sent'); eq(CLAIMS(sq2.log), [], 'nothing is claimed');
  // a command that goes as typed carries no chain: the limit is not asked
  const sq3 = rig(); const ps3 = sq3.first.preview('a1'); const huge = '/help ' + 'y'.repeat(MAX);
  const a3 = adapter({ expand: async () => undefined });
  const s3 = await ops.sendWithFirstMessage(a3.ad, 'a1', { text: huge }, takeOf(sq3, ps3.id));
  eq(a3.sent[0].text, huge, 'a huge line that goes as typed is sent as typed'); eq(s3.refused, undefined, 'and is not refused for the chain');
  // the memory note alone over the limit: it is left out, the message goes as it is, nothing is claimed or recorded
  const mo = rig({ general: '', floor: '' }); const pm = mo.first.preview('a1'); eq(pm.parts, ['memory'], 'rules empty: the memory note alone');
  const roomM = MAX - pm.text.length - 2;
  const am = adapter({ expand: async () => ({ where: 'folder', text: 'z'.repeat(roomM + 1) }) });
  const sm = await ops.sendWithFirstMessage(am.ad, 'a1', { text: '/big' }, takeOf(mo, pm.id));
  eq(am.sent[0]?.text, 'z'.repeat(roomM + 1), 'a memory-only chain over the limit goes without the note and records nothing');
  eq([sm.sentFirst, sm.refused, mo.log], [undefined, undefined, []], 'and nothing is claimed, recorded or refused');
  const fitM = mo.first.take('a1', pm.id, roomM); ok(fitM && fitM.parts[0] === 'memory', 'the note is still offered for a message that fits (the preview is kept)'); fitM.release();
  ok(Date.now() - t0 < 3000, 'a limit-sized message is handled in well under 3 s (took ' + (Date.now() - t0) + ' ms)');
});

// ---------- a claim or a release that throws ----------
section('throws', async () => {
  const r = rig(); const p = r.first.preview('a1'); r.throwClaim.add('floor|a1'); const a = adapter();
  const s = await ops.sendWithFirstMessage(a.ad, 'a1', { text: 'hi' }, takeOf(r, p.id));
  eq(s.refused && s.refused.refused, 'rulesChanged', 'a claim that throws is a claim that failed: nothing goes, nothing stays claimed, the rules are offered again');
  eq(a.sent, [], 'the adapter gets nothing'); eq(r.held.size, 0, 'the general rules claimed first are not left claimed');
  r.throwClaim.clear(); const p2 = r.first.preview('a1'); ok(p2 && p2.parts.includes('general'), 'and the next preview shows the general rules again');
  // anything else that throws after a rules preview was found: refused, what was held is given back
  const q = rig(); const pq = q.first.preview('a1'); q.refuse.add('floor|a1'); q.throwRelease.add('general|a1');
  eq(q.first.take('a1', pq.id, 0), { refused: 'rulesChanged', error: fm.RULES_CHANGED_ERROR }, 'anything that throws after a rules preview was found refuses and gives back what was held');
  // a memory-only chain whose claim throws goes without the note
  const m = rig({ general: '', floor: '' }); const pm = m.first.preview('a1'); m.throwClaim.add('memory|a1');
  eq(m.first.take('a1', pm.id, 0), undefined, 'a memory-only claim that throws sends without the note');
});

// ---------- an old preview id ----------
section('gone', () => {
  const REF = { refused: 'rulesChanged', error: fm.RULES_CHANGED_ERROR };
  // superseded by a new preview of the same agent
  const a = rig(); const pa = a.first.preview('a1'); a.first.preview('a1');
  eq(a.first.take('a1', pa.id, 0), REF, 'a send against a replaced, evicted or expired preview id that held rules is refused (replaced)');
  // evicted by the 64-entry cap
  const b = rig(); const pb = b.first.preview('b0');
  for (let i = 1; i <= 64; i++) b.first.preview('b' + i);
  eq(b.first.take('b0', pb.id, 0), REF, 'a send against a replaced, evicted or expired preview id that held rules is refused (evicted)');
  // expired and swept by another preview
  const c = rig(); const pc = c.first.preview('c0'); c.w.now += 10 * 60 * 1000 + 1; c.first.preview('c1');
  eq(c.first.take('c0', pc.id, 0), REF, 'a send against a replaced, evicted or expired preview id that held rules is refused (swept)');
  // the record itself expires and is bounded
  c.w.now += 10 * 60 * 1000 + 1; eq(c.first.take('c0', pc.id, 0), undefined, 'the record of a dropped id lasts as long as a preview does');
  // memory-only: an old id sends without the chain, as before
  const d = rig({ general: '', floor: '' }); const pd = d.first.preview('a1'); d.first.preview('a1');
  eq(d.first.take('a1', pd.id, 0), undefined, 'a dropped id that held only the memory note sends without the chain');
  // a committed id is not a dropped one: a second message with it goes as typed
  const e = rig(); const pe = e.first.preview('a1'); const te = e.first.take('a1', pe.id, 0); te.commit();
  eq(e.first.take('a1', pe.id, 0), undefined, 'a recorded preview id sends nothing more');
});

// ---------- a second send while the first is in flight ----------
section('inflight', () => {
  const r = rig(); const p = r.first.preview('a1'); const t = r.first.take('a1', p.id, 0); ok(t, 'the first send holds the parts');
  const before = r.log.length;
  const second = r.first.take('a1', p.id, 0);
  eq(second, { refused: 'inFlight', error: fm.IN_FLIGHT_ERROR }, 'a second send while the first is in flight is refused as inFlight, not as rulesChanged');
  ok(/still being sent/.test(fm.IN_FLIGHT_ERROR), 'with its own words'); eq(r.log.length, before, 'nothing is claimed or given back by it');
  t.release(); const third = r.first.take('a1', p.id, 0); ok(third && third.parts.length === 3, 'after the first gave its claim back the preview can be taken again'); third.release();
  // the preview is refreshed while a rules send is in flight: its id is not tombstoned, so nothing is refused after the rules went
  const f = rig(); const pf = f.first.preview('a1'); const tf = f.first.take('a1', pf.id, 0); f.first.preview('a1');
  eq(f.first.take('a1', pf.id, 0), undefined, 'a preview replaced while its send is in flight is not tombstoned: a send with its id goes without the chain');
  tf.commit(); eq(f.first.take('a1', pf.id, 0), undefined, 'and after the commit the rules went: nothing to send, not refused');
  // a send that gave its claim back after its preview was replaced: the old id is a dropped one
  const g = rig(); const pg = g.first.preview('a1'); const tg = g.first.take('a1', pg.id, 0); g.first.preview('a1'); tg.release();
  eq(g.first.take('a1', pg.id, 0), { refused: 'rulesChanged', error: fm.RULES_CHANGED_ERROR }, 'a send that gave its claim back after its preview was replaced leaves a dropped id: refused');
  // a memory-only chain in flight: a second send goes without it, as before
  const m = rig({ general: '', floor: '' }); const pm = m.first.preview('a1'); const tm = m.first.take('a1', pm.id, 0);
  eq(m.first.take('a1', pm.id, 0), undefined, 'a memory-only chain in flight: a second send goes without it'); tm.release();
});

// ---------- a claim that fails ----------
section('claim', () => {
  const r = rig(); const p = r.first.preview('a1'); r.refuse.add('floor|a1');
  eq(r.first.take('a1', p.id, 0), { refused: 'rulesChanged', error: fm.RULES_CHANGED_ERROR }, 'a claim that fails while a rules part goes refuses with rulesChanged and gives back what was held');
  eq(r.log, ['claim general|a1', 'release general|a1'], 'the general rules claimed first were given back');
  ok(r.held.size === 0, 'nothing stays held');
  // only droppable parts: the send goes without them
  const m = rig({ general: '', floor: '' }); const pm = m.first.preview('a1'); m.refuse.add('memory|a1');
  eq(m.first.take('a1', pm.id, 0), undefined, 'a memory-only claim that fails sends without the note');
});

// ---------- the send ----------
section('send', async () => {
  // the first send carries the chain once; a second carries none
  const r = rig(); const p = r.first.preview('a1'); const a = adapter({ log: r.log });
  const s = await ops.sendWithFirstMessage(a.ad, 'a1', { text: 'hello' }, takeOf(r, p.id));
  eq(a.sent[0].text, p.text + '\n\nhello', 'the chain, a blank line, the typed text');
  eq(s.sentFirst, { parts: ['general', 'floor', 'memory'], text: p.text }, 'the answer names the parts and the exact text that went');
  eq(r.log, ['claim general|a1', 'claim floor|a1', 'claim memory|a1', 'send', 'commit general|a1', 'commit floor|a1', 'commit memory|a1'], 'every part is recorded, and only after the send resolved');
  eq(r.first.preview('a1'), undefined, 'all three recorded: nothing more to preview');
  const a1b = adapter(); const s1b = await ops.sendWithFirstMessage(a1b.ad, 'a1', { text: 'again' }, takeOf(r, p.id));
  eq(a1b.sent[0].text, 'again', 'a second message carries none'); eq(s1b, {}, 'and the answer has no sentFirst');
  // the slash is expanded from what was typed, then the chain goes in front of the expansion
  const r2 = rig(); const p2 = r2.first.preview('a1');
  const a2 = adapter({ expand: async (t) => (t === '/review' ? { where: 'folder', text: 'EXPANDED REVIEW' } : undefined) });
  const s2 = await ops.sendWithFirstMessage(a2.ad, 'a1', { text: '/review' }, takeOf(r2, p2.id));
  eq(a2.asked, ['/review'], 'the slash expansion is asked with the typed text only, the chain goes in front of the expansion');
  eq(a2.sent[0].text, p2.text + '\n\nEXPANDED REVIEW', 'the chain is in front of the expanded text'); eq(s2.slash, 'folder', 'the slash place is still told');
  // a line that goes as typed: no chain, nothing claimed, the preview kept for the next message
  for (const [label, expand] of [['built-in', async () => undefined], ['asTyped', async () => ({ where: 'f', text: 'BIG', asTyped: true, note: 'too big' })], ['throws', async () => { throw new Error('x'); }]] as Array<[string, () => Promise<unknown>]>) {
    const t = rig(); const pt = t.first.preview('a1'); let asked = 0;
    const at = adapter({ expand });
    const st = await ops.sendWithFirstMessage(at.ad, 'a1', { text: '/help me' }, (n: number) => { asked++; return t.first.take('a1', pt.id, n); });
    eq(at.sent[0].text, '/help me', 'a line that goes as typed carries no chain, claims nothing and keeps the preview: ' + label);
    eq([asked, t.log, st.sentFirst], [0, [], undefined], 'the chain is never taken for it: ' + label);
    const again = t.first.take('a1', pt.id, 0); ok(again, 'and the preview is still there: ' + label); again.release();
  }
  for (const typed of ['  /help me', '\t/help', '\n/help']) {
    const t = rig(); const pt = t.first.preview('a1'); const at = adapter({ expand: async () => undefined });
    await ops.sendWithFirstMessage(at.ad, 'a1', { text: typed }, takeOf(t, pt.id));
    eq(at.sent[0].text, typed, 'a line that goes as typed carries no chain, with leading white space: ' + JSON.stringify(typed));
  }
  // a stale rules preview: refused before anything reaches the adapter
  const r3 = rig(); const p3 = r3.first.preview('a1'); r3.w.floor = 'Use American spelling.'; const a3 = adapter();
  const s3 = await ops.sendWithFirstMessage(a3.ad, 'a1', { text: 'hello' }, takeOf(r3, p3.id));
  eq(s3.refused && s3.refused.refused, 'rulesChanged', 'a stale rules preview is refused'); eq(a3.sent, [], 'and nothing reaches the adapter'); eq(s3.sentFirst, undefined, 'and nothing is reported as sent');
  // memory-only stale: the rules go, the answer names exactly them
  const r4 = rig(); const p4 = r4.first.preview('a1'); r4.w.memBody = MEM_BODY + '\nStart with: OTHER.md'; const a4 = adapter();
  const s4 = await ops.sendWithFirstMessage(a4.ad, 'a1', { text: 'hi' }, takeOf(r4, p4.id));
  eq(s4.sentFirst?.parts, ['general', 'floor'], 'sentFirst.parts names exactly the parts that went'); ok(!a4.sent[0].text?.includes('Memory note'), 'and the note is not in the text');
  // a send that throws: nothing is recorded, the claim is given back, the parts wait for the next message
  const r5 = rig(); const p5 = r5.first.preview('a1'); const a5 = adapter({ throws: true });
  await assert.rejects(ops.sendWithFirstMessage(a5.ad, 'a1', { text: 'hi' }, takeOf(r5, p5.id)), /refused/); checks++;
  eq(r5.log.filter((x) => x.startsWith('commit')), [], 'a send that throws records nothing and gives the claim back');
  eq(r5.log.filter((x) => x.startsWith('release')).length, 3, 'every claimed part is given back'); eq(r5.done.size, 0, 'nothing is marked as sent');
  const again5 = r5.first.take('a1', p5.id, 0); ok(again5, 'the preview can be taken again'); again5.release();
  // a record that cannot be written does not turn a delivered message into a failure
  const t6 = { text: 'CHAIN', parts: ['general'], commit: () => { throw new Error('disk'); }, release: () => undefined };
  const a6 = adapter(); const s6 = await ops.sendWithFirstMessage(a6.ad, 'a1', { text: 'hi' }, () => t6);
  eq(a6.sent[0].text, 'CHAIN\n\nhi', 'the message went'); eq(s6.sentFirst, { parts: ['general'], text: 'CHAIN' }, 'and is reported as sent even if the record failed');
  // no `first`: as typed, the answer is empty
  const a7 = adapter(); eq(await ops.sendWithFirstMessage(a7.ad, 'a1', { text: 'hi' }, undefined), {}, 'no chain: the text as typed and an empty answer');
});

// ---------- the wiring (source text: Electron is not loaded here) ----------
section('wiring', () => {
  const main = source('src/main/main.ts');
  const ipcAgents = source('src/main/ipc/agents.ts');
  const sendOpBody = main.slice(main.indexOf('async function sendOp('), main.indexOf('// ---- scheduled prompts (spec 044)'));
  ok(sendOpBody.includes('first ? (n) => getFirstMessage()?.take(id, first.noteId, n) : undefined'), 'main asks for the chain only when `first` is set (a typed send with a preview id)');
  ok(ipcAgents.includes("const typed = fromApp(e) && !!opts && typeof opts === 'object' && (opts as { typed?: unknown }).typed === true;"), 'typed needs the app frame and `typed: true`');
  ok(ipcAgents.includes('typed ? { noteId:'), 'the preview id is passed only for a typed send');
  eq(main.split('getFirstMessage()?.take(').length - 1, 1, 'one place takes the chain');
  ok(ipcAgents.includes('if (r.refused) agentState.noteNotSent(id); else agentState.noteSendFailed(id);'), 'a refusal sent nothing: the chat is ready again, not in Error');
  ok(ipcAgents.includes("if (r.refused === 'inFlight') { /* the first message is still being sent: its state stands */ } else if (r.refused) agentState.noteNotSent(id); else agentState.noteSendFailed(id);"), 'an inFlight refusal leaves main\'s agent state as the running send left it');
  ok(sendOpBody.includes('error: refused.error, refused: refused.refused, '), 'sendOp names the refusal so the handler can tell it from a failed send');
  ok(!main.includes('SEND_RULES') && main.includes('const sources = rulesSources(src);') && main.includes('if (SIMULATOR || !rulesStore) return undefined;') && main.includes('...(getRulesChain()?.sources ?? [])'), 'the rules reach a session: the one rulesSources( call is in the chain, behind the store only (T015; T018: shared with the stale check)');
  ok(sendOpBody.includes('if (refused) return { ok: false, error: refused.error, refused: refused.refused, ...(refused.refused === \'rulesChanged\' ? { rulesChanged: true as const } : {}) }'), 'a refusal answers ok false, with rulesChanged for a changed rules part, before the attachments are used up');
  ok(sendOpBody.indexOf('if (refused)') < sendOpBody.indexOf('pickedFiles.delete'), 'a refused send leaves the files picked');
  // `memoryNote` is gone from the answer: `sentFirst` in main, the API, the simulator and the window
  for (const f of ['src/main/main.ts', 'src/main/ipc/types.ts', 'src/shared/api.ts', 'src/renderer/sim.ts', 'src/renderer/app.js', 'src/main/agentops.ts']) ok(!/memoryNote|sendWithMemoryNote/.test(source(f)), f + ' has no memoryNote (one rule in, one out)');
  ok(source('src/shared/api.ts').includes('sentFirst?: { parts: string[]; text: string }; rulesChanged?: true; refused?: \'rulesChanged\' | \'tooLong\' | \'inFlight\' }>;'), 'the API answer is sentFirst and rulesChanged');
  ok(source('src/renderer/sim.ts').includes('sentFirst: note }') && source('src/renderer/sim.ts').includes("parts: kept.map((b) => b[0]) };"), 'the simulator answers sentFirst with the parts and text it previewed');
  ok(source('src/renderer/app.js').includes('r.sentFirst.text'), 'the window shows the line from sentFirst');
});

// ---------- the window (source text) ----------
section('window', () => {
  const app = source('src/renderer/app.js');
  const i = app.indexOf("if(r&&(r.refused==='rulesChanged'||r.refused==='tooLong'||r.refused==='inFlight')){");
  ok(i > 0, 'the window shows a refusal as a plain not-sent note, never as Send failed');
  const nfx = app.slice(app.indexOf('function mcpNotSent('), app.indexOf('function chipRepaint('));
  const branch = app.slice(i, app.indexOf('\n', i));
  ok(branch.includes("mcpNotSent(a,chat,text,fromComposer,'Not sent',atts,") && !/Send failed|'error'|,true\)/.test(branch.replace(/\/\*[\s\S]*?\*\//, '')), 'the refusal puts the text back, sets Ready (idle) and has no Error state');
  ok(branch.includes('addNote(chat,esc((r.error&&deskText(r.error))'), 'the refusal text is main\'s error, as sent (deskText: hidden characters marked, spec 120 slice 2a-2) and escaped, as a plain note');
  ok(branch.includes("refreshMemNote(a,(r.error&&deskText(r.error))||'Not sent.');return;"), 'the window refreshes the preview after a refusal, and the line says main\'s words (T015)');
  ok(branch.includes("'Not sent',atts,r.refused==='inFlight');"), 'an inFlight refusal leaves the turn of the message being sent as it is: no Ready');
  ok(nfx.includes('if(!keepState)closeTurn(a)') && nfx.includes("if(!keepState)setState(a,'idle'"), 'keepState skips closeTurn and setState');
  ok(nfx.includes('&&atts&&atts.length&&!attached.length){attached=atts.slice();renderAttached();}'), 'the refusal puts the files back in the composer when it is empty and on the same agent (also the MCP not-sent path)');
  ok(app.includes('mcpNotSent(a,chat,text,fromComposer,undefined,atts);'), 'the MCP not-sent path gets the same restore');
  ok(branch.includes("noteSeen(addNote(chat,esc((r.error&&deskText(r.error))||'Not sent.')),(r.error&&deskText(r.error))||'Not sent.');"), 'the refusal note is brought into view and read out through the live region');
  ok(app.includes("function noteSeen(n,text){if(n&&window.DurbarScroll)DurbarScroll.reveal(n,{block:'nearest'});announce(text,1);}"), 'noteSeen reveals through DurbarScroll (the nearest inner scroller, never the page) and uses the existing announce helper (the one #srAnnounce region)');
  ok(app.includes("modeRefusalAction(a,n,r.error);noteSeen(n,'Send failed: '"), 'the Send failed note is seen and heard the same way');
  ok(i < app.indexOf("if(!r.ok){closeTurn(a);const n=addNote(chat,'Send failed: '"), 'the refusal branch comes before the Send failed path');
  const nf = app.slice(app.indexOf('function mcpNotSent('), app.indexOf('function chipRepaint('));
  ok(nf.includes('!input.value.trim()') && nf.includes('liveRoot(byId(ui.selected)||a)===a'), 'the text goes back only into an empty composer of the same agent');
});

// ---------- spec 114 T014 (FR-025): the firstSent record on the folder entry, through the real store ----------
section('record', async () => {
  const os = await import('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-firstsent-'));
  try {
    const file = path.join(dir, 'folders.json');
    const ws = path.join(dir, 'proj');
    const TEXT = 'Keep every answer under ' + 'ten lines.';
    const st = { general: { text: TEXT, from: 'own', send: true, chars: 1, lines: 1 }, floors: [{ floor: 'f1', text: 'Floor words for Client A.', from: 'own', send: true, chars: 1, lines: 1 }] };
    /** one "run" of Durbar: a folder store read from the file, the record, the rules sources on the real chain; `sids` maps a chat to its session id */
    const run = (sids: Record<string, string>, saved = true) => {
      const store = new fstore.FolderStore(file);
      store.load();
      if (saved && !store.get(ws)) store.upsert({ workspace: ws, permMode: 'read-only' });
      const rec = rsrc.folderFirstSent({ store: () => store, target: (id: string) => (sids[id] ? { ws, sid: sids[id] } : undefined) });
      const sources = rsrc.rulesSources({ state: () => st, floorOf: () => ({ id: 'f1', name: 'Client A' }), keyOf: rec.keyOf, sent: rec.sent });
      return { store, rec, first: new fm.FirstMessage(sources) };
    };
    const sendOnce = async (r: ReturnType<typeof run>, id: string, o: { throws?: boolean; during?: () => void } = {}) => {
      const p = r.first.preview(id);
      if (!p) return { p, sent: [] as Sent[], res: undefined as unknown };
      const sent: Sent[] = [];
      const ad = { send: async (_i: string, m: Sent): Promise<void> => { o.during?.(); if (o.throws) throw new Error('refused'); sent.push(m); } };
      let res: unknown;
      try { res = await ops.sendWithFirstMessage(ad, id, { text: 'hello' }, (n: number) => r.first.take(id, p.id, n)); } catch { res = 'threw'; }
      return { p, sent, res };
    };
    const raw = (): string => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

    // nothing is written while the send runs; a failed send writes nothing
    let r = run({ a1: 'S1', a5: 'S5' });
    let during: unknown = 'unset';
    const s1 = await sendOnce(r, 'a1', { during: () => { during = r.store.firstSentOf(ws, 'S1'); } });
    eq(during, undefined, 'nothing is recorded while ad.send is running');
    eq((s1.res as { sentFirst: { parts: string[] } }).sentFirst.parts, ['general', 'floor'], 'the first send carries both rules parts');
    const before = raw();
    const f = await sendOnce(r, 'a5', { throws: true });
    eq(f.res, 'threw', 'the fake send threw');
    ok(r.store.firstSentOf(ws, 'S5') === undefined && raw() === before, 'a send that throws writes no firstSent record');
    ok(r.first.preview('a5'), 'and the rules are offered again');
    ok(run({ b0: 'S1' }).first.preview('b0') === undefined, 'a restarted store still knows the session: the resumed id gets nothing');
    const entry = r.store.firstSentOf(ws, 'S1');
    eq(entry?.parts.map((x: { kind: string }) => x.kind), ['general', 'floor'], 'the record holds the 16-hex digest of each rules part, kind by kind');
    ok(entry.parts.every((x: { digest: string }) => /^[0-9a-f]{16}$/.test(x.digest)), 'the record holds the 16-hex digest of each rules part, kind by kind');
    const bytes = raw();
    ok(!bytes.includes(TEXT) && !bytes.includes('Floor words') && !/General rules|Floor rules|from Agent Durbar/.test(bytes), 'durbar-folders.json holds no rules text, no frame words');
    const nonces = [...s1.p.text.matchAll(/\[(?:General|Floor) rules ([0-9a-f]{16,})/g)].map((m) => m[1]);
    const keyHex = TEST_KEY.toString('hex');
    ok(!bytes.includes(keyHex) && !bytes.includes(keyHex.slice(0, 16)), 'the key is not in durbar-folders.json');
    ok(nonces.length === 2 && nonces.every((n) => !bytes.includes(n)), 'and no nonce');
    ok(r.first.preview('a1') === undefined, 'the same run: nothing is offered again');
    ok(bytes.includes('"firstSent"'), 'the entry holds firstSent');

    // restart: a resumed session id sends nothing again; a new session id gets the chain once
    r = run({ b7: 'S1' });
    ok(r.first.preview('b7') === undefined, 'a restarted store still knows the session: the resumed id gets nothing');
    const lone = await sendOnce(r, 'b7');
    eq(lone.sent.length, 0, 'no chain and no send of rules for it');
    r = run({ b7: 'S1', c1: 'S2' });
    const n1 = await sendOnce(r, 'c1');
    eq((n1.res as { sentFirst: { parts: string[] } }).sentFirst.parts, ['general', 'floor'], 'a new session id gets the chain once');
    r = run({ c1: 'S2' });
    ok(r.first.preview('c1') === undefined, 'and not again after a restart');

    // the gate lookup reads the same record, by session id (not by chat id)
    const sp = note.splitMemoryNote(n1.p.text + '\n\nhello');
    const hist = { items: [{ type: 'user', text: sp.text, first: sp.first }] };
    eq((fm.gateFirstParts('c1', hist, r.rec.lookup).items[0] as { first?: { kinds: string[] } }).first?.kinds, ['general', 'floor'], 'a restarted chat of the same session id: the history gate strips the parts it recorded');
    const r3 = run({ q: 'S9' });
    ok(!('first' in (fm.gateFirstParts('q', hist, r3.rec.lookup).items[0] as object)), 'another session id: the same text stays visible');
    // R2 (a): the text changed after a recorded send: nothing is offered (FR-026's note is the way, never a second first message)
    st.general.text = TEXT + ' Changed since.';
    ok(run({ x1: 'S1' }).first.preview('x1') === undefined, 'rules that changed after a recorded send are not sent again (FR-026 is the note)');
    st.general.text = TEXT;
    // R2 (b): only the general rules went; a floor added afterwards is not sent as a first part, also after a restart
    const floors = st.floors; st.floors = [];
    r = run({ y1: 'S6' });
    const only = await sendOnce(r, 'y1');
    eq((only.res as { sentFirst: { parts: string[] } }).sentFirst.parts, ['general'], 'only the general rules went');
    st.floors = floors;
    ok(run({ y2: 'S6' }).first.preview('y2') === undefined, 'a floor added after the general rules went is not sent as a first part');

    // a session id the store would refuse cannot be recorded: nothing goes
    const bad = rsrc.folderFirstSent({ store: () => r.store, target: () => ({ ws, sid: 'bad id/../x' }) });
    ok(bad.sent.has(bad.keyOf('q', 'general', '0123456789abcdef')) === true, 'a session id the store would refuse counts as recorded: no rules part');
    // skipped: recorded, nothing is sent, also after a restart
    r = run({ d1: 'S3' });
    ok(r.store.skipFirstSent(ws, 'S3'), 'skip is recorded');
    ok(r.first.preview('d1') === undefined, 'a skipped session never gets the chain');
    r = run({ d1: 'S3' });
    ok(r.first.preview('d1') === undefined && r.store.firstSentOf(ws, 'S3')?.skipped === true, 'a skipped session never gets the chain, also after a restart');

    // a folder the store has no entry for cannot keep a record: no rules part goes (fail closed), and the digest of nothing is recorded
    const u0 = new fstore.FolderStore(path.join(dir, 'none.json'));
    const ur = rsrc.folderFirstSent({ store: () => u0, target: () => ({ ws, sid: 'S4' }) });
    const uf = new fm.FirstMessage(rsrc.rulesSources({ state: () => st, floorOf: () => ({ id: 'f1', name: 'Client A' }), keyOf: ur.keyOf, sent: ur.sent }));
    ok(uf.preview('e1') === undefined, 'a folder with no saved entry gets no rules part');
    const nostore = rsrc.folderFirstSent({ store: () => undefined, target: () => ({ ws, sid: 'S4' }) });
    ok(nostore.sent.has(nostore.keyOf('e1', 'general', '0123456789abcdef')) === true, 'no folder store: no rules part either');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

section('export', () => {
  ok(fstore.FOLDER_KEY_EXPORTED.firstSent === false, 'firstSent is not in the keys a setup export may carry');
  for (const k of ['lastSession', 'openSessions', 'sessionNames', 'prevPinned', 'prevHidden', 'sessionModes', 'notesIgnoreOwn']) ok(fstore.FOLDER_KEY_EXPORTED[k] === false, k + ' stays out too (109 FR-019)');
});

// ---------- spec 114 T014: the folder store's record, one by one (review round 1) ----------
section('store', async () => {
  const os = await import('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-firstsent2-'));
  try {
    const file = path.join(dir, 'f.json');
    const ws = path.join(dir, 'proj');
    const hex = (n: number): string => n.toString(16).padStart(16, '0');
    const st = new fstore.FolderStore(file); st.load(); st.upsert({ workspace: ws, permMode: 'read-only' });
    for (let i = 0; i < 55; i++) st.recordFirstSent(ws, 'x' + i, 'general', hex(i));
    const live = st.get(ws).firstSent;
    ok(live.length === 50 && !live.some((x: { id: string }) => x.id === 'x0' || x.id === 'x4') && live[49].id === 'x54', 'the live store holds at most 50 sessions of firstSent, the oldest gone');
    ok(st.recordFirstSent(ws, 'A', 'floor', hex(1)) && st.recordFirstSent(ws, 'A', 'floor', hex(2)), 'two records');
    eq(st.firstSentOf(ws, 'A').parts, [{ kind: 'floor', digest: hex(2) }], 'the same kind with a new digest replaces the digest and writes');
    ok(new fstore.FolderStore(file).load()[0].firstSent.some((x: { id: string; parts: Array<{ digest: string }> }) => x.id === 'A' && x.parts[0].digest === hex(2)), 'the replaced digest is on disk');
    const m0 = fs.statSync(file).mtimeMs; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
    st.recordFirstSent(ws, 'A', 'floor', hex(2));
    ok(fs.statSync(file).mtimeMs === m0, 'an identical record does not write');
    eq(fstore.parseFirstSent([{ id: 'u', parts: [{ kind: 'general', digest: 'ABCDEF0123456789' }] }]), undefined, 'a digest that is not 16 lower-case hex is dropped');
    ok(st.recordFirstSent(ws, 'U', 'general', 'ABCDEF0123456789') === false, 'and is not recorded');
    // R7: a skip keeps the parts already recorded, a record after a skip keeps the skip
    ok(st.recordFirstSent(ws, 'K', 'general', hex(11)) && st.skipFirstSent(ws, 'K'), 'a part, then a skip');
    eq(st.firstSentOf(ws, 'K'), { id: 'K', parts: [{ kind: 'general', digest: hex(11) }], skipped: true }, 'a skip keeps the parts already recorded');
    ok(st.skipFirstSent(ws, 'L') && st.recordFirstSent(ws, 'L', 'floor', hex(12)), 'a skip, then a part');
    ok(st.firstSentOf(ws, 'L')?.skipped === true, 'a record after a skip keeps the skip');
    // the lookup compares the kind: a general digest is no floor digest
    const rec = rsrc.folderFirstSent({ store: () => st, target: (id: string) => ({ ws, sid: id }) });
    st.recordFirstSent(ws, 'G', 'general', hex(77));
    ok(rec.lookup.has('G', 'general', hex(77)) && !rec.lookup.has('G', 'floor', hex(77)), 'a general digest does not make a floor part match');
    // the target is the session's own id, not the chat id (a Codex thread id differs from Durbar's)
    const chats: Record<string, string> = { chat1: 'thread-9' };
    const tgt = rsrc.sessionTarget({ agent: (id: string) => (chats[id] ? { w: ws } : undefined), wsKey: (a: { w: string }) => a.w, resumeIdFor: (id: string) => chats[id] ?? id });
    const r2 = rsrc.folderFirstSent({ store: () => st, target: tgt });
    const key = r2.keyOf('chat1', 'general', hex(5));
    r2.sent.claim(key); r2.sent.commit(key);
    ok(st.firstSentOf(ws, 'thread-9')?.parts[0].digest === hex(5) && st.firstSentOf(ws, 'chat1') === undefined, 'a chat whose resume id differs from its Durbar id records under the resume id');
    ok(tgt('nobody') === undefined, 'an unknown chat has no target');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- spec 114 FR-025 (review round 2): the keyed digest and its stand-in nonce ----------
section('digestkey', async () => {
  const os = await import('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-digestkey-'));
  try {
    const kfile = path.join(dir, 'durbar-digest.key');
    const k1 = dkey.loadDigestKey(kfile);
    ok(k1.length === 32 && fs.existsSync(kfile), 'a key of 32 bytes is drawn and written');
    if (process.platform !== 'win32') ok((fs.statSync(kfile).mode & 0o777) === 0o600, 'the key file is 0600');
    eq(dkey.loadDigestKey(kfile).toString('hex'), k1.toString('hex'), 'the same key is read back');
    const k2 = dkey.loadDigestKey(path.join(dir, 'other.key'));
    ok(!k1.equals(k2), 'two installs get two different keys');
    const part = frames.generalPart('Be brief.');
    fm.setDigestKeySource(() => k1); const d1 = fm.partDigestOf(part);
    fm.setDigestKeySource(() => k2); const d2 = fm.partDigestOf(part);
    fm.setDigestKeySource(() => TEST_KEY);
    ok(/^[0-9a-f]{16}$/.test(d1) && d1 !== d2, 'two installs with two keys give two digests for the same text');
    // a lost or damaged key: a new key, no crash, the old digests match nothing
    for (const bad of ['ab', 'ab'.repeat(31), 'ab'.repeat(16)]) {
      fs.writeFileSync(kfile, bad);
      const kb = dkey.loadDigestKey(kfile);
      ok(kb.length === 32 && fs.readFileSync(kfile, 'utf8') === kb.toString('hex') && kb.toString('hex').length === 64, 'a key file that is not 64 hex characters is replaced by a new 32-byte key');
    }
    fs.writeFileSync(kfile, 'ab'.repeat(150)); fs.chmodSync(kfile, 0o644);
    const kbig = dkey.loadDigestKey(kfile);
    ok(kbig.length === 32 && /^[0-9a-f]{64}$/.test(fs.readFileSync(kfile, 'utf8')) && fs.readFileSync(kfile, 'utf8') === kbig.toString('hex'), 'an oversized key file is replaced by a valid 64-hex key');
    if (process.platform !== 'win32') ok((fs.statSync(kfile).mode & 0o777) === 0o600, 'the replaced oversized key file is 0600');
    fs.writeFileSync(kfile, 'not a key'); fs.chmodSync(kfile, 0o644);
    const k3 = dkey.loadDigestKey(kfile);
    if (process.platform !== 'win32') ok((fs.statSync(kfile).mode & 0o777) === 0o600, 'a rewritten key file is 0600');
    ok(k3.length === 32 && !k3.equals(k1), 'a damaged key file draws a new key');
    fs.rmSync(kfile);
    ok(dkey.loadDigestKey(kfile).length === 32 && fs.existsSync(kfile), 'a missing key file draws a new key');
    // a link reported by lstat (a fake fs, so it runs where symlinks cannot be created too): replaced, never read
    const lk = path.join(dir, 'lk.key'); const lkey = Buffer.alloc(32, 4); fs.writeFileSync(lk, lkey.toString('hex'));
    const lkFs = { ...fs, lstatSync: ((p: string, o?: unknown) => (p === lk ? { isFile: () => false, isSymbolicLink: () => true, size: 0n, ino: 1n, dev: 1n } : fs.lstatSync(p, o as never))) as typeof fs.lstatSync };
    let wroteLk = 0;
    const klk = dkey.loadDigestKey(lk, { fs: lkFs, write: () => { wroteLk++; } });
    ok(wroteLk === 1 && !klk.equals(lkey), 'a link reported by lstat is replaced, not read, on every platform');
    // a symlink at the key path: replaced by a regular file, never written through (lstat before the read, on every OS)
    const target = path.join(dir, 'target.txt'); fs.writeFileSync(target, 'precious');
    fs.rmSync(kfile);
    let linked = true;
    try { fs.symlinkSync(target, kfile); } catch { linked = false; } // no symlink right (Windows without developer mode): skipped
    if (linked) {
      const kl = dkey.loadDigestKey(kfile);
      ok(kl.length === 32 && !fs.lstatSync(kfile).isSymbolicLink() && fs.readFileSync(kfile, 'utf8') === kl.toString('hex') && fs.readFileSync(target, 'utf8') === 'precious', 'a symlink at the key path is replaced by a regular file and the target is untouched');
      if (process.platform !== 'win32') ok((fs.statSync(kfile).mode & 0o777) === 0o600, 'the replaced link is a 0600 file');
    }
    // a directory at the key path: no throw, a key for this run, the directory stays
    const kdir = path.join(dir, 'keydir'); fs.mkdirSync(kdir); fs.writeFileSync(path.join(kdir, 'inner'), 'x');
    let kd: Buffer | undefined; let threw = false;
    try { kd = dkey.loadDigestKey(kdir); } catch { threw = true; }
    ok(!threw && kd?.length === 32 && fs.statSync(kdir).isDirectory() && fs.readFileSync(path.join(kdir, 'inner'), 'utf8') === 'x' && fs.readdirSync(dir).every((n) => !n.endsWith('.tmp')), 'a directory at the key path does not throw: a key for this run, the directory untouched');
    // two writers: the key on disk after the write is the install's
    const kw = path.join(dir, 'race.key'); const other = Buffer.alloc(32, 5);
    const raced = dkey.loadDigestKey(kw, { write: (p: string, t: string) => { fs.writeFileSync(p, t, { mode: 0o600 }); fs.writeFileSync(p, other.toString('hex')); } });
    ok(raced.equals(other), 'the key on disk after the write is the one adopted');
    const kv = path.join(dir, 'vanish.key');
    const lost = dkey.loadDigestKey(kv, { write: (p: string, t: string) => { fs.writeFileSync(p, t); fs.rmSync(p); } });
    ok(lost.length === 32 && !fs.existsSync(kv), 'a read-back that fails keeps the key of this run');
    // a transient read error never replaces a good key
    const good = dkey.loadDigestKey(kfile); const goodBytes = fs.readFileSync(kfile, 'utf8');
    let wrote = 0;
    const busyFs = { ...fs, openSync: (): number => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); } };
    const kb = dkey.loadDigestKey(kfile, { fs: busyFs, write: () => { wrote++; } });
    ok(kb.length === 32 && !kb.equals(good) && wrote === 0 && fs.readFileSync(kfile, 'utf8') === goodBytes, 'a read error writes nothing: the good key file is untouched');
    // no O_NOFOLLOW (Windows) and a link reported by lstat: replaced, never read (the fake open would follow it to a valid key)
    const kt = path.join(dir, 'target.key'); const tkey = Buffer.alloc(32, 3); fs.writeFileSync(kt, tkey.toString('hex'));
    const { O_NOFOLLOW: _nf, ...constantsNoFollow } = fs.constants; void _nf;
    const winFs = { ...fs, constants: constantsNoFollow as typeof fs.constants, lstatSync: ((p: string, o?: unknown) => (p === kt ? { isFile: () => false, isSymbolicLink: () => true, size: 0n, ino: 1n, dev: 1n } : fs.lstatSync(p, o as never))) as typeof fs.lstatSync };
    let wroteLink = 0;
    const kwin = dkey.loadDigestKey(kt, { fs: winFs, write: () => { wroteLink++; } });
    ok(wroteLink === 1 && !kwin.equals(tkey), 'a link reported by lstat is replaced, never read, where the platform has no O_NOFOLLOW');
    // a file that is neither a regular file nor a link (a FIFO, a device): rewritten
    let wroteOdd = 0;
    const oddFs = { ...fs, lstatSync: ((p: string, o?: unknown) => (p === kt ? { isFile: () => false, isSymbolicLink: () => false, size: 0n, ino: 1n, dev: 1n } : fs.lstatSync(p, o as never))) as typeof fs.lstatSync };
    dkey.loadDigestKey(kt, { fs: oddFs, write: () => { wroteOdd++; } });
    ok(wroteOdd === 1, 'a non-regular file at the key path is rewritten');
    // a file swapped between the lstat and the open (the inode differs): never adopted, nothing written
    let wroteSwap = 0;
    const swapFs = { ...fs, fstatSync: ((fd: number, o?: unknown) => { const r = fs.fstatSync(fd, o as never) as unknown as { ino: bigint }; return typeof r.ino === 'bigint' ? { ...r, ino: r.ino + 1n } : r; }) as typeof fs.fstatSync };
    const kswap = dkey.loadDigestKey(kt, { fs: swapFs, write: () => { wroteSwap++; } });
    const swapped = sfr.readSameFile(kt, 256, swapFs);
    ok(!swapped.ok && swapped.code === 'vetoed', 'a file swapped between the lstat and the open is never adopted and nothing is written');
    ok(wroteSwap === 0 && !kswap.equals(tkey) && kswap.length === 32, 'a file swapped between the lstat and the open is never adopted and nothing is written');
    ok(dkey.loadDigestKey(path.join(dir, 'x', 'y.key'), { write: () => { throw new Error('read only'); } }).length === 32, 'a key that cannot be written still serves this run');
    fm.setDigestKeySource(() => k3);
    const g = fm.gateFirstParts('c1', { items: [{ type: 'user', text: 'x', first: undefined }] }, { has: () => false });
    ok(g.items.length === 1, 'the gate runs with the new key');
    fm.setDigestKeySource(() => { throw new Error('no key'); });
    const fb1 = fm.partDigestOf(part);
    ok(fb1 === fm.partDigestOf(part), 'the fallback key of this process is the same for every digest');
    fm.setDigestKeySource(() => Buffer.alloc(32)); const zero = fm.partDigestOf(part);
    fm.setDigestKeySource(() => { throw new Error('no key'); });
    ok(fb1 !== zero, 'the fallback key is not the all-zero key');
    fm.setDigestKeySource(() => Buffer.alloc(0));
    ok(fm.partDigestOf(part) === fb1 && fm.partDigestOf(part) !== fm.partDigest('x', 'f000000000000000', Buffer.alloc(0)), 'a key source that gives a too short key falls back to the process key');
    fm.setDigestKeySource(() => Buffer.alloc(15, 1));
    ok(fm.partDigestOf(part) === fb1, 'a 15-byte key is too short too');
    fm.setDigestKeySource(() => { throw new Error('no key'); });
    ok(/^[0-9a-f]{16}$/.test(fm.partDigestOf(part)) && fm.partDigestOf(part) !== d1, 'a key source that throws falls back to a key of this process: nothing from before matches');
    fm.setDigestKeySource(() => TEST_KEY);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

section('candidate', () => {
  const seen = new Set<string>();
  for (let n = 0; n <= 2000; n++) { const c = fm.standInNonce(n); ok(/^[0-9a-f]{16}$/.test(c), 'a stand-in nonce is 16 hex'); seen.add(c); }
  ok(seen.size === 2001, 'the stand-in nonces are distinct 16-hex strings for every n');
  const body = [0, 1, 2].map((n) => fm.standInNonce(n)).join(' ') + ' end';
  const part = { id: 'general', open: (n: string) => `[General rules ${n} from Agent Durbar, ${n}]`, body, close: (n: string) => `[End of general rules ${n}]` };
  const real = 'ab12cd34ef56ab78';
  eq(fm.partDigestOf(part), fm.partDigest([part.open(real), body, part.close(real)].join('\n'), real), 'a body holding the first stand-in nonces gives the digest the gate computes for the built part');
});

// ---------- a chat previewed before its session started: the resume id becomes known at ensureLive (spec 114 T015, T014 hand-over) ----------
section('resolve', async () => {
  const os = await import('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-resolve-'));
  try {
    const ws = path.join(dir, 'proj');
    const st = { general: { text: 'Keep answers short.', from: 'own', send: true, chars: 1, lines: 1 }, floors: [] as unknown[] };
    /** `ids` is what `resumeIdFor` answers now: a chat that has not started has no resume id yet (the chat id), `ensureLive` sets the adapter's (Codex: the thread id) */
    const mk = (ids: Record<string, string>) => {
      const store = new fstore.FolderStore(path.join(dir, 'f.json')); store.load(); if (!store.get(ws)) store.upsert({ workspace: ws, permMode: 'read-only' });
      const target = rsrc.sessionTarget({ agent: (id: string) => (id in ids ? { w: ws } : undefined), wsKey: (a: { w: string }) => a.w, resumeIdFor: (id: string) => ids[id] ?? id });
      const rec = rsrc.folderFirstSent({ store: () => store, target });
      const first = new fm.FirstMessage(rsrc.rulesSources({ state: () => st, floorOf: () => undefined, keyOf: rec.keyOf, sent: rec.sent, sameKey: rec.sameKey }));
      return { store, first };
    };
    const go = async (r: ReturnType<typeof mk>, id: string, previewId: string) => { const sent: Sent[] = []; const res = await ops.sendWithFirstMessage({ send: async (_i: string, m: Sent): Promise<void> => { sent.push(m); } }, id, { text: 'hello' }, (n: number) => r.first.take(id, previewId, n)); return { res, sent }; };
    // a new Codex chat: previewed with the chat id, ensureLive then knows the thread id
    const ids: Record<string, string> = { chat1: 'chat1' };
    const r = mk(ids);
    const p = r.first.preview('chat1');
    ok(p && p.parts.join() === 'general', 'the not-started chat gets a preview');
    ids.chat1 = 'thread-1'; // ensureLive
    const a = await go(r, 'chat1', p.id);
    ok(a.res && !a.res.refused && a.res.sentFirst.parts.join() === 'general' && a.sent.length === 1 && a.sent[0].text?.includes('Keep answers short.'), 'the first send goes with the rules, not refused with rulesChanged');
    ok(r.store.firstSentOf(ws, 'thread-1')?.parts.length === 1 && r.store.firstSentOf(ws, 'chat1') === undefined, 'and the record is under the resume id the session will be resumed with');
    ok(r.first.preview('chat1') === undefined, 'nothing is offered again');
    // Copilot and Claude Code: the chat id is the session id from the start, so nothing changes at ensureLive
    const same: Record<string, string> = { c2: 'c2' };
    const r2 = mk(same); const p2 = r2.first.preview('c2'); const b = await go(r2, 'c2', p2.id);
    ok(b.res && !b.res.refused && r2.store.firstSentOf(ws, 'c2')?.parts.length === 1, 'an adapter whose session id is the chat id from the start sends and records under it');
    // a restored chat whose session id was known at preview and then changed to another one is a changed key: refused
    const rs: Record<string, string> = { c3: 'S-old' };
    const r3 = mk(rs); const p3 = r3.first.preview('c3'); rs.c3 = 'S-new';
    const c = await go(r3, 'c3', p3.id);
    ok(c.res && c.res.refused && c.res.refused.refused === 'rulesChanged' && c.sent.length === 0, 'a session id that changed from one resume id to another is refused, nothing sent');
    // Q2 (T014 review, moved here): a Codex chat restored from Previous chats: its chat id is new, its session is the stored thread; the composer previews it before ensureLive
    const rst: Record<string, string> = { chatR: 'chatR' };
    const r5 = mk(rst); const p5 = r5.first.preview('chatR'); rst.chatR = 'thread-R'; // ensureLive resumes thread-R
    const e = await go(r5, 'chatR', p5.id);
    ok(e.res && !e.res.refused && e.res.sentFirst.parts.join() === 'general' && e.sent.length === 1, 'a chat restored from Previous chats: no spurious rulesChanged, the rules part goes');
    eq(r5.store.firstSentOf(ws, 'thread-R')?.parts.map((x: { kind: string }) => x.kind), ['general'], 'and the part is kept under the stored thread id');
    // the stored thread already got the rules (an earlier Durbar run): the preview made before ensureLive is refused, which is right, and the next preview offers nothing
    const r6 = mk({ chatS: 'thread-S' }); r6.store.recordFirstSent(ws, 'thread-S', 'general', '0123456789abcdef');
    const rs2: Record<string, string> = { chatS: 'chatS' }; const r7 = mk(rs2); const p7 = r7.first.preview('chatS'); rs2.chatS = 'thread-S';
    const g = await go(r7, 'chatS', p7.id);
    ok(g.res && g.res.refused && g.res.refused.refused === 'rulesChanged' && g.sent.length === 0 && r7.first.preview('chatS') === undefined, 'a restored chat whose thread already has the rules: nothing is sent twice');
    // sameKey itself: only the session id may differ (chat id -> resume id); a different digest, kind or folder is a different key
    { const rec = rsrc.folderFirstSent({ store: () => undefined, target: () => undefined });
      const k = (w: string, sid: string, kind: string, dg: string): string => JSON.stringify([w, sid, kind, dg]);
      const d1 = 'aaaaaaaaaaaaaaaa'; const d2 = 'bbbbbbbbbbbbbbbb';
      ok(rec.sameKey('chatK', k(ws, 'chatK', 'general', d1), k(ws, 'thread-K', 'general', d1)) === true, 'sameKey: same digest, chat id to session id: the same key');
      ok(rec.sameKey('chatK', k(ws, 'chatK', 'general', d1), k(ws, 'chatK', 'general', d2)) === false, 'sameKey: a different digest is a different key');
      ok(rec.sameKey('chatK', k(ws, 'chatK', 'general', d1), k(ws, 'thread-K', 'general', d2)) === false, 'sameKey: a different digest with a resolved session id is a different key');
      ok(rec.sameKey('chatK', k(ws, 'chatK', 'general', d1), k(ws, 'thread-K', 'floor', d1)) === false, 'sameKey: a different kind is a different key');
      ok(rec.sameKey('chatK', k(ws, 'chatK', 'general', d1), k(ws + '-other', 'thread-K', 'general', d1)) === false, 'sameKey: a different folder is a different key'); }
    // a changed text
    const ids4: Record<string, string> = { c4: 'c4' }; const r4 = mk(ids4); const p4 = r4.first.preview('c4'); ids4.c4 = 'thread-4';
    st.general.text = 'Another text.';
    const d = await go(r4, 'c4', p4.id);
    ok(d.res && d.res.refused && d.res.refused.refused === 'rulesChanged', 'a changed text is still refused when the session id resolved too');
    st.general.text = 'Keep answers short.';
    // the simulator's copies of main's words (spec 114 T015): the refusal sentence, the general frame and the memory usable check at take time
    { const sim = source('src/renderer/sim.ts');
      ok(sim.includes("const RULES_CHANGED = '" + fm.RULES_CHANGED_ERROR + "';"), 'the simulator has the rulesChanged sentence of main word for word');
      ok(sim.includes(frames.generalOpen('NONCE').replace(/NONCE/g, '${nonce}')) && sim.includes(frames.rulesClose('general', 'NONCE').replace('NONCE', '${nonce}')), "the simulator's general rules frame is the real one (opening and closing line)");
      ok(sim.includes("const kept = p.blocks.filter((b) => b[0] !== 'memory' || simNote.usable());"), 'the simulator leaves a memory part out at send when the memory is off, as main leaves a changed memory part out'); }
    ok(source('src/main/main.ts').includes('keyOf: firstSentRecord.keyOf, sameKey: firstSentRecord.sameKey,'), 'main gives the rules sources the key check');
    ok(/const resumeIdFor = \(id: string\): string => router\.forAgent\(id\)\?\.resumeIdOf\?\.\(id\) \?\? id;/.test(source('src/main/main.ts')), 'main: resumeIdFor is the adapter\'s resume id, else the chat id');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- spec 114 T019 (FR-023): the per-chat Send rules switch only records ----------
section('skip', async () => {
  const os = await import('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-skip-'));
  try {
    const file = path.join(dir, 'folders.json');
    const ws = path.join(dir, 'proj');
    const TEXT = 'Keep every answer under ' + 'ten lines.';
    const st = { general: { text: TEXT, from: 'own', send: true, chars: 1, lines: 1 }, floors: [] };
    const memDone = new Set<string>(); // the memory note's own record (outside the folder store), kept across "restarts" like its file
    /** one "run" of Durbar: a folder store read from the file, the rules sources and a memory test source on the real chain */
    const run = (sids: Record<string, string>, hadHistory?: (id: string) => boolean) => {
      const store = new fstore.FolderStore(file);
      store.load();
      if (!store.get(ws)) store.upsert({ workspace: ws, permMode: 'read-only' });
      const rec = rsrc.folderFirstSent({ store: () => store, target: (id: string) => (sids[id] ? { ws, sid: sids[id] } : undefined), ...(hadHistory ? { hadHistory } : {}) });
      const memory = {
        kind: 'memory', build: () => ({ id: 'memory', open: note.noteOpen, body: MEM_BODY, close: note.noteClose }), key: (id: string) => 'mem|' + (sids[id] ?? id),
        has: (k: string) => memDone.has(k), claim: (k: string) => !memDone.has(k), commit: (k: string) => { memDone.add(k); }, release: () => undefined,
      };
      const sources = [...rsrc.rulesSources({ state: () => st, floorOf: () => undefined, keyOf: rec.keyOf, sent: rec.sent }), memory];
      return { store, rec, first: new fm.FirstMessage(sources, { skipped: rec.skipped }) };
    };
    const raw = (): string => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

    let r = run({ a1: 'S1', a2: 'S2', a3: 'S3' });
    eq(r.first.preview('a1').parts, ['general', 'memory'], 'before the switch the chat would get the rules and the memory note');
    ok(r.first.preview('a1').rulesSkipped === undefined, 'a chat that was not skipped does not say so');
    eq(r.rec.skip('a1'), { ok: true }, 'rules:skip records the choice');
    ok(raw().includes('"skipped": true') || raw().includes('"skipped":true'), 'the skip is in durbar-folders.json');
    ok(!raw().includes(TEXT) && !/General rules|from Agent Durbar/.test(raw()), 'and no text and no frame words');
    const e1 = r.store.firstSentOf(ws, 'S1');
    eq(e1, { id: 'S1', parts: [], skipped: true }, 'a skipped session has skipped: true and no digest');
    const p1 = r.first.preview('a1');
    eq(p1.parts, ['memory'], 'after the skip the preview carries no rules part, but the memory note still goes');
    ok(p1.rulesSkipped === true, 'and the preview says the rules were skipped');
    ok(!p1.text.includes(TEXT) && !p1.text.includes('General rules'), 'the previewed text has no rules');

    // the send: the chain is the memory note only; main decides from the record, also for an older preview id of a window
    const old = run({ a2: 'S2' });
    const oldPreview = old.first.preview('a2'); // previewed before the skip: it holds the rules
    eq(oldPreview.parts, ['general', 'memory'], 'a preview taken before the skip holds the rules');
    eq(old.rec.skip('a2'), { ok: true }, 'the chat is skipped after the preview');
    const sent: Sent[] = [];
    const res = await ops.sendWithFirstMessage({ send: async (_i: string, m: Sent): Promise<void> => { sent.push(m); } }, 'a2', { text: 'hello' }, (n: number) => old.first.take('a2', oldPreview.id, n));
    ok(!sent.some((m) => typeof m.text === 'string' && m.text.includes(TEXT)) && !JSON.stringify(res).includes(TEXT), 'an old preview id never brings rules to a skipped chat');
    ok((res as { refused?: { refused?: string } }).refused?.refused === 'rulesChanged' && sent.length === 0, 'the old preview id is refused whole (rulesChanged), nothing is sent: the person presses Send again on the new preview');
    eq((res as { refused?: { error?: string } }).refused?.error, 'The rules changed. Check what is sent and press Send again.', 'with main\'s words');
    ok(old.store.firstSentOf(ws, 'S2')?.skipped === true && old.store.firstSentOf(ws, 'S2')?.parts.length === 0, 'and the record still holds only the skip');

    // restart: a new store from the file, the same session id: still no rules, the memory note not yet sent still goes
    r = run({ b1: 'S1' });
    eq(r.first.preview('b1').parts, ['memory'], 'after a restart the skipped session still gets no rules (the record is on disk)');
    ok(r.first.preview('b1').rulesSkipped === true, 'and the line still says so');
    const fresh = run({ b1: 'S1' });
    const after = await (async () => { const p = fresh.first.preview('b1'); const out: Sent[] = []; await ops.sendWithFirstMessage({ send: async (_i: string, m: Sent): Promise<void> => { out.push(m); } }, 'b1', { text: 'hi' }, (n: number) => fresh.first.take('b1', p.id, n)); return out; })();
    ok(after.length === 1 && !String(after[0].text).includes(TEXT) && String(after[0].text).includes('Memory note'), 'the send after a restart carries the memory note and no rules');
    ok(fresh.first.preview('b1') === undefined || fresh.first.preview('b1').rulesSkipped === true && fresh.first.preview('b1').none === true, 'then only the plain skipped line is left');
    // a new session of the same folder is not skipped
    eq(run({ c9: 'S9' }).first.preview('c9').parts, ['general', 'memory'], 'a new session of the same folder is not skipped: it gets the rules');

    // spec 114 T019 (FR-023), Codex: skipped while the target is the chat id, then the adapter has its own resume id: the skip is carried over, also after a restart
    const ids: Record<string, string> = { cx1: 'cx1' };
    let cx = run(ids);
    eq(cx.rec.skip('cx1'), { ok: true }, 'a chat skipped while its target is the chat id');
    ids.cx1 = 'T501'; // the session started: the target is the resume id
    cx = run(ids);
    ok(cx.rec.skipped('cx1') === true, 'the skip is found under the resume id');
    const cxp = cx.first.preview('cx1');
    eq(cxp.parts, ['memory'], 'after the resume id appears the preview carries no rules part');
    ok(cxp.rulesSkipped === true, 'and says the rules were skipped');
    const cxs: Sent[] = [];
    await ops.sendWithFirstMessage({ send: async (_i: string, m: Sent): Promise<void> => { cxs.push(m); } }, 'cx1', { text: 'hello' }, (n: number) => cx.first.take('cx1', cxp.id, n));
    ok(cxs.length === 1 && !String(cxs[0].text).includes(TEXT), 'take gives no rules after the carry-over');
    eq(run(ids).store.firstSentOf(ws, 'T501'), { id: 'T501', parts: [], skipped: true }, 'the resume id is recorded as skipped on disk');
    { const rp = run(ids).first.preview('cx1'); ok(rp === undefined || (rp.rulesSkipped === true && !(rp.parts ?? []).includes('general')), 'after a restart still no rules'); }
    // never over a sent record, never for an unrelated session
    const ids2: Record<string, string> = { cx2: 'cx2', cx3: 'T503' };
    const cy = run(ids2);
    cy.rec.skip('cx2');
    ids2.cx2 = 'T502';
    ok(cy.store.recordFirstSent(ws, 'T502', 'general', '0123456789abcdef'), 'the resume id already holds a sent part');
    ok(cy.rec.skipped('cx2') === false && cy.store.firstSentOf(ws, 'T502')?.skipped === undefined, 'a sent record is never turned into a skip');
    ok(cy.rec.skipped('cx3') === false && cy.store.firstSentOf(ws, 'T503') === undefined, 'a chat that was never skipped carries nothing over');

    // R2 (review): previewed with the chat id, switched off, THEN the thread id appears, Send with the OLD preview id: refused, no rules text
    { const idr: Record<string, string> = { cr: 'cr' }; let cr = run(idr);
      const crp = cr.first.preview('cr'); eq(crp.parts, ['general', 'memory'], 'previewed with the chat id: the rules would go');
      eq(cr.rec.skip('cr'), { ok: true }, 'switched off');
      idr.cr = 'T701'; // the thread id appears
      const out: Sent[] = [];
      const rr = await ops.sendWithFirstMessage({ send: async (_i: string, m: Sent): Promise<void> => { out.push(m); } }, 'cr', { text: 'hello' }, (n: number) => cr.first.take('cr', crp.id, n));
      ok(out.length === 0 && !JSON.stringify(rr).includes(TEXT), 'the old preview id: no rules text sent');
      ok((rr as { refused?: { refused?: string } }).refused?.refused === 'rulesChanged', 'and the send is refused (rulesChanged), never sent without the rules the person was shown');
      ok(cr.store.firstSentOf(ws, 'T701')?.skipped === true && cr.store.firstSentOf(ws, 'T701')?.parts.length === 0, 'the skip was carried to the thread id'); }
    // D2: only the chat's FIRST thread inherits the skip; an End / new session in the same chat (a new thread id) gets the rules again
    { const idd: Record<string, string> = { cd: 'cd' }; const cd = run(idd);
      eq(cd.rec.skip('cd'), { ok: true }, 'a chat skipped before its session starts');
      idd.cd = 'T801'; ok(cd.rec.skipped('cd') === true, 'the first thread inherits the skip');
      idd.cd = 'T802'; ok(cd.rec.skipped('cd') === false && cd.store.firstSentOf(ws, 'T802') === undefined, 'a new session in the same chat does not inherit it');
      eq(cd.first.preview('cd').parts, ['general', 'memory'], 'a new session gets the rules again');
      idd.cd = 'T801'; ok(cd.rec.skipped('cd') === true, 'and the first thread is still skipped');
      // after a restart (a new store from the file): the chat id's skip was consumed on disk, so a later new thread gets the rules
      const cd2 = run({ cd: 'T803' }); ok(cd2.store.firstSentOf(ws, 'cd') === undefined && cd2.store.firstSentOf(ws, 'T801')?.skipped === true, 'the chat id record is gone on disk and the first thread keeps the skip');
      ok(cd2.rec.skipped('cd') === false, 'after a restart a new thread in the same chat is not skipped'); eq(cd2.first.preview('cd').parts, ['general', 'memory'], 'and is offered the rules'); }
    // D1: the "rules not sent" line shows only while something is left to send (FR-024): hidden once the chat's first message has gone
    { const idl: Record<string, string> = { cl: 'L1', cm: 'L2' }; const cl = run(idl);
      eq(cl.rec.skip('cl'), { ok: true }, 'skipped'); ok(cl.rec.skipped('cl') === true, 'the line shows before the first message');
      cl.rec.messageSent('cl'); ok(cl.rec.skipped('cl') === false, 'the first message has gone: the line is hidden');
      const pl = cl.first.preview('cl'); ok(pl === undefined || pl.rulesSkipped === undefined, 'and the preview does not say it');
      // after a restart: a fresh record with no memory of the send, the chat was resumed from the agent app's history (`hadHistory`): the line stays hidden
      eq(run({ cl: 'L1' }, () => true).rec.skipped('cl'), false, 'after a restart a resumed chat (it has history) does not show the line'); ok(run({ cl: 'L1' }, () => false).rec.skipped('cl') === true, 'a restored chat with no history still shows it');
      eq(cl.rec.skip('cm'), { ok: true }, 'another chat skipped'); ok(cl.store.recordFirstSent(ws, 'L2', 'general', '0123456789abcdef') && cl.rec.skipped('cm') === false, 'a firstSent record with parts: the line is hidden'); }

    // R10 (review round 3 of #2355): `hadHistory` only hides the line; it never changes what is sent
    { const hh = run({ hs: 'H1', hn: 'H2' }, () => true);
      eq(hh.rec.skip('hs'), { ok: true }, 'R10: a chat switched off (resumed from history)');
      const hp = hh.first.preview('hs'); ok(hp === undefined || !(hp.parts ?? []).includes('general'), 'R10: with hadHistory a switched-off chat gets no rules from preview');
      if (hp && hp.id) { const out: Sent[] = []; await ops.sendWithFirstMessage({ send: async (_i: string, m: Sent): Promise<void> => { out.push(m); } }, 'hs', { text: 'hi' }, (n: number) => hh.first.take('hs', hp.id, n));
        ok(!out.some((m) => String(m.text).includes(TEXT)), 'R10: and none from take'); }
      eq(hh.first.preview('hn').parts, ['general', 'memory'], 'R10: with hadHistory a chat with no saved record is still offered the rules'); }
    // a sent record is never removed by the carry's forget (mutant forgetRemovesSent)
    { const fz = run({ fz: 'FZ' }); ok(fz.store.recordFirstSent(ws, 'FZ', 'general', '0123456789abcdef') && fz.store.skipFirstSent(ws, 'FZ'), 'a sent part, then a skip'); ok(fz.store.forgetSkippedFirstSent(ws, 'FZ') === false && fz.store.firstSentOf(ws, 'FZ')?.parts.length === 1, 'a sent record is never removed'); }
    // harmless cases
    const h = run({ a3: 'S3' });
    eq(h.rec.skip('nobody'), { ok: false }, 'an unknown chat: nothing recorded');
    const before = raw();
    ok(raw() === before && h.store.firstSentOf(ws, 'S3') === undefined, 'and nothing written');
    const s3 = h.first.preview('a3');
    const got: Sent[] = [];
    await ops.sendWithFirstMessage({ send: async (_i: string, m: Sent): Promise<void> => { got.push(m); } }, 'a3', { text: 'x' }, (n: number) => h.first.take('a3', s3.id, n));
    eq(h.rec.skip('a3'), { ok: false }, 'a session that already got the rules cannot be skipped');
    ok(h.store.firstSentOf(ws, 'S3')?.skipped === undefined, 'and its record is as it was');
    eq(h.rec.skip('a3'), { ok: false }, 'again: the same answer');
    const unsaved = new fstore.FolderStore(path.join(dir, 'other.json'));
    const rec2 = rsrc.folderFirstSent({ store: () => unsaved, target: () => ({ ws: path.join(dir, 'nowhere'), sid: 'Z1' }) });
    eq(rec2.skip('q'), { ok: false }, 'a folder with no saved entry cannot keep a skip: nothing recorded');
    // rules going out right now (a claim held): no skip
    const c = run({ k1: 'K1' });
    const key = c.rec.keyOf('k1', 'general', '0123456789abcdef');
    ok(c.rec.sent.claim(key), 'a claim is held');
    eq(c.rec.skip('k1'), { ok: false }, 'a skip while the rules are being sent is refused');
    c.rec.sent.release(key);
    eq(c.rec.skip('k1'), { ok: true }, 'and works once the claim is given back');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

section('skipwiring', () => {
  const m = source('src/main/main.ts');
  ok(m.includes("rulesSkip: (id) => (agents.has(id) ? firstSentRecord.skip(id) : { ok: false })"), 'main records the skip through the firstSent record');
  ok(m.includes('{ skipped: (id) => firstSentRecord.skipped(id) }'), 'main tells the preview which chats are skipped');
  ok(source('src/main/ipc/memory.ts').includes("ipcHandle('rules:skip'"), 'rules:skip is a window-only handler');
  ok(fm.TOO_LONG_ERROR.includes('turn off Send rules for this chat'), 'the too-long words point to the switch');
  ok(m.includes('hadHistory: (id) => resumedChats.has(id)'), 'main hides the skipped line for a chat resumed from history (hadHistory)');
  ok(m.includes('if (resume) noteResumed(a.id);') && source('src/main/ipc/previous.ts').includes('deps.noteResumed?.(info.id);') && m.includes('vsChatRefs, noteResumed, maskHistory,'), 'a restored session and a Previous sessions resume both count as resumed through one helper');
  { const at = m.indexOf('firstSentRecord.messageSent(id);'), ref = m.indexOf('if (refused) return { ok: false, error: refused.error'); ok(at > 0 && ref > 0 && at > ref, 'main notes the sent message after the refused return (a refusal sent nothing)'); }
});

section('recordwiring', () => {
  const m = source('src/main/main.ts');
  ok(m.includes('const firstSentLookup: FirstSentLookup = { ...firstSentRecord.lookup,'), 'main reads the history gate from the firstSent record');
  ok(m.includes('target: sessionTarget({ agent: (id) => agents.get(id), wsKey, resumeIdFor: (id) => resumeIdFor(id) })'), 'main takes the record target from sessionTarget with resumeIdFor');
  ok(m.includes("setDigestKeySource(() => (digestKeyValue ??= loadDigestKey(path.join(app.getPath('userData'), 'durbar-digest.key'))))"), 'main wires the digest key source to the per-install key file');
  ok(m.includes('sent: firstSentRecord.sent, keyOf: firstSentRecord.keyOf,'), 'main gives the rules sources the firstSent record');
});

(async () => {
  let failed = 0;
  for (const [name, fn] of sections) {
    try { await fn(); } catch (e) { failed++; console.error(`SECTION ${name} FAILED`); console.error(e instanceof Error ? e.message.slice(0, 300) : 'failed'); }
  }
  if (failed > 0) { console.error(`rulessend: ${failed} section(s) failed`); process.exit(1); }
  if (M) { console.error('MUTANT NOT KILLED: ' + mutantName); process.exit(0); }
  let killed = 0;
  const names = Object.keys(MUTANTS);
  let skipped = 0;
  for (const name of names) {
    if ((MUTANTS[name] as { needsSymlink?: true }).needsSymlink && !CAN_SYMLINK) { skipped++; console.log(`rulessend: mutant ${name} skipped: this account cannot create a symlink (the same probe as its test)`); continue; }
    const r = spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { RULESSEND_MUTANT: name }), encoding: 'utf8', timeout: 120000 });
    assert.notStrictEqual(r.status, 99, `mutant did not apply: ${name}: ${r.stderr.slice(0, 200)}`);
    assert.notStrictEqual(r.status, 0, 'mutant NOT killed: ' + name);
    const died = [...r.stderr.matchAll(/SECTION (\w+) FAILED/g)].map((x) => x[1]);
    assert.ok(r.stderr.includes(EXPECT[name]), `mutant "${name}" must fail with the message "${EXPECT[name]}": ${r.stderr.slice(0, 300)}`);
    assert.ok(died.includes((MUTANTS[name] as { section: string }).section), `mutant "${name}" must die in section "${(MUTANTS[name] as { section: string }).section}", it died in: ${died.join(',') || r.stderr.slice(0, 200)}`);
    killed++;
  }
  assert.strictEqual(killed + skipped, names.length);
  console.log(`rulessend: ${checks} checks passed, ${killed} mutants killed${skipped ? `, ${skipped} skipped (no symlink right)` : ''}`);
})().catch((e) => { console.error(e); process.exit(1); });
