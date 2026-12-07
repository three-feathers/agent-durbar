/** Spec 116 T007: Settings > Office memory, `src/renderer/memory.js`: the pure words, `~` shortening (POSIX and Windows), the status line for every state,
 *  the confirmation (Cancel first, the remote line only with a remote) and the mounted section driven by a small fake DOM and bridge. No Electron.
 *  `npm run test:memory-ui`. `MEMORY_UI_MUTANT=<name>` rewrites the source in memory so a mutant must fail (see MUTANTS). */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

const ROOT = path.join(__dirname, '..', '..');
const FILES = { memory: 'src/renderer/memory.js', screens: 'src/renderer/screens.js', app: 'src/renderer/app.js', css: 'src/renderer/screens.css', dialog: 'src/renderer/dialog.js', styles: 'src/renderer/styles.css' } as const;
type Which = keyof typeof FILES;
// [file, anchor (must be found exactly once), replacement]
const MUTANTS: Record<string, [Which, string, string]> = {
  confirmOrder: ['memory', "buttons:[{label:'Cancel',value:null},{label:'Use this folder',value:'ok',cls:'primary warn'}]", "buttons:[{label:'Use this folder',value:'ok',cls:'primary warn'},{label:'Cancel',value:null}]"],
  notWarn: ['memory', "cls:'primary warn'", "cls:'primary'"],
  remoteAlways: ['memory', "if(remote.kind==='remote'){", "if(remote.kind==='remote'||remote.kind==='none'){"],
  noAllowAll: ['memory', "<p class=\"scr-note\">${esc(WORDS.allowAll)}</p>", ''],
  refusedNoReason: ['memory', "'Refused: '+(why||'this folder cannot be used')+' ('+where+') The memory is off until that is fixed, then it comes back on by itself.'", "'Refused. The memory is off.'"],
  refusedStaysOff: ['memory', "The memory is off until that is fixed, then it comes back on by itself.", "The memory is off."],
  noteGateSim: ['app', "if(!host||!M||!M.shown()||!a||!a.live||", "if(!host||!M||!M.shown()||!SIM||!a||!a.live||"],
  noAsk: ['memory', "if(want&&!(await ask(st.path,null))){busy=false;paint('memSw');return;}", ''],
  shownSimOnly: ['memory', 'function shown(){return !!X;}', 'function shown(){return !!(X&&X.sim);}'],
  shownBeforeInit: ['memory', 'function shown(){return !!X;}', 'function shown(){return true;}'],
  refusedPickDialog: ['memory', "if(pk.ok===false){say(failText(pk),pk);busy=false;paint('memChoose');return;}", ''],
  applyPath: ['memory', 'memoryApply(pk.token)', 'memoryApply(pk.path)'],
  roleStatusBack: ['memory', 'id="memStatus"></p>', 'id="memStatus" role="status"></p>'],
  roleNoticeBack: ['memory', 'id="memNotice"></p>', 'id="memNotice" role="status"></p>'],
  twiceNamed: ['memory', 'aria-labelledby="memSwLabel"', 'aria-label="Use office memory"'],
  labelRead: ['memory', '<b id="memSwLabel" aria-hidden="true">', '<b id="memSwLabel">'],
  noDescribedby: ['memory', `\${canSwitch||busy?'':' aria-describedby="memStatus"'}`, ''],
  noPathLabel: ['memory', "pt.setAttribute('aria-label',spokenPath(st.path));", ''],
  tildeSpoken: ['memory', "x==='~'?'home folder':x", 'x'],
  pathSpanOff: ['memory', `'<span role="img" aria-label="'+esc(spokenPath(hit))+'">'+esc(hit)+'</span>'`, 'esc(hit)'],
  noticePathOff: ['memory', 'withPaths(notice,[...noticePaths,st&&st.path])', 'withPaths(notice,[])'],
  dialogPathOff: ['dialog', "sp.setAttribute('role','img');", ''],
  dialogPathLabelOff: ['dialog', "sp.setAttribute('aria-label',String(bodyPath.label==null?'':bodyPath.label));", ''],
  dialogOptionAlways: ['dialog', "if(bodyPath&&typeof bodyPath==='object'){", "if(true){bodyPath=bodyPath||{text:'',label:''};"],
  confirmNoBodyPath: ['memory', 'bodyPath:{text:clean(path),label:spokenPath(path)},', ''],
  askNoBodyPath: ['memory', 'body:p.body,bodyPath:p.bodyPath,', 'body:p.body,'],
  spokenNoClean: ['memory', 'const parts=clean(t).split(', 'const parts=String(t).split('],
  spokenEveryTilde: ['memory', "(x,i)=>i===0&&x==='~'?", "(x,i)=>x==='~'?"],
  clashPlain: ['memory', 'st&&clashPath(st.reason)]', ']'],
  noticeClashPlain: ['memory', '[res.path,clashPath(res.reason)]', '[res.path]'],
  noSayAnnounce: ['memory', 'if(X.announce&&t)X.announce(t);', ''],
  chooseNoGuard: ['memory', 'async function choose(){\n      if(busy)return;', 'async function choose(){\n      '],
  stopNoGuard: ['memory', 'async function stop(){\n      if(busy)return;', 'async function stop(){\n      '],
  toggleNoGuard: ['memory', 'if(busy||!st||!st.path)return;', 'if(!st||!st.path)return;'],
  noUnhide: ['memory', "u=X&&typeof X.unhide==='function'?X.unhide(String(t==null?'':t)):null;", "u=String(t==null?'':t);"],
  noClearNotice: ['memory', "notice='';if(X.announce)X.announce(statusLine(v).text);", "if(X.announce)X.announce(statusLine(v).text);"],
  noReasonCompare: ['memory', '||was.reason!==v.reason', ''],
  noAnnouncePush: ['memory', 'X.announce(statusLine(v).text);}', '0;}'],
  listenerLeak: ['memory', 'if(stopListening){stopListening();stopListening=null;}', ''],
  gateRemoved: ['screens', 'window.DurbarMemory&&window.DurbarMemory.shown()&&X.bridge.memoryStatus?', 'window.DurbarMemory&&X.bridge.memoryStatus?'],
  simFlag: ['app', 'DurbarMemory.init({bridge,sim:!!SIM,', 'DurbarMemory.init({bridge,sim:true,'],
  noUnhideWired: ['app', 'unhide:t=>window.DurbarRedact.unhide(t),', ''],
  skipSwitchAlways: ['memory', "if(d&&typeof onSkip==='function'&&(p.parts.includes('general')||p.parts.includes('floor'))){", "if(d&&typeof onSkip==='function'){"],
  skipClickRepeats: ['memory', 'if(used)return;used=true;', ''],
  swFocusNotNoted: ['memory', "if(doc.activeElement===sw&&host.dataset)host.dataset.swFocus='1';", ''],
  skipLineLost: ['memory', "if(skippedLine){const q=", "if(false){const q="],
  noteOpenLost: ['memory', 'if(wasOpen)d.open=true;', ''],
  noteFocusLost: ['memory', "if(hadFocus){const sm=d?(d.querySelector?d.querySelector('summary'):d.children&&d.children[0]):(doc.getElementById?doc.getElementById('msgInput'):null);if(sm&&typeof sm.focus==='function')sm.focus({preventScroll:true});}", ''],
  noDisclosureCrash: ['memory', "const sm=d?(d.querySelector?d.querySelector('summary'):d.children&&d.children[0]):(doc.getElementById?doc.getElementById('msgInput'):null);", "const sm=d.querySelector?d.querySelector('summary'):d.children&&d.children[0];"],
  noteFocusStolen: ['memory', 'const wasOpen=!!(prev&&prev.open),hadFocus=!!(prev&&doc0&&doc0.activeElement&&prev.contains&&prev.contains(doc0.activeElement));', 'const wasOpen=!!(prev&&prev.open),hadFocus=!!(doc0&&doc0.activeElement);'],
  timerNotClearedBeforeSet: ['app', ')){memNoteFor=my;if(memNoteTimer){clearTimeout(memNoteTimer);memNoteTimer=null;}memNoteTimer=setTimeout(', ')){memNoteFor=my;memNoteTimer=setTimeout('],
  noteHtml: ['memory', 'pre.textContent=t;pre.tabIndex=0; /* spec 114 T015', 'pre.innerHTML=t;pre.tabIndex=0; /* spec 114 T015'],
  partsNotInOrder: ['memory', 'const have=PART_ORDER.filter(k=>parts.includes(k)),names=[];', 'const have=parts.filter(k=>PART_ORDER.includes(k)),names=[];'],
  emptyPartsShown: ['memory', "&&p.text!==''&&partsLine(p.parts)!==''", "&&p.text!==''"],
  saidNotShown: ['memory', "q.textContent=sd;host.appendChild(q);", "q.textContent=sd;"],
  saidAsHtml: ['memory', "q.textContent=sd;", "q.innerHTML=sd;"],
  staleNameHtml: ['memory', "const t=typeof n==='string'&&n!==''?safeText(n):null;", "const t=typeof n==='string'&&n!==''?n:null;"],
  staleNoteRepeats: ['app', "  staleClear(chat);\n  if(v.kind==='none')", "  if(v.kind==='none')"],
  staleAddTwice: ['memory', 'add.addEventListener(\'click\',()=>{if(used)return;used=true;', 'add.addEventListener(\'click\',()=>{'],
  pendingNeverFlushed: ['app', 'if(byId(id)){stalePending.delete(id);staleShow(v);}', 'if(false){stalePending.delete(id);staleShow(v);}'],
  renamedNoSentence: ['memory', "if(st.kind==='renamed')return 'This chat got", "if(false)return 'This chat got"],
  renamedRawInWindow: ['memory', "return 'This chat got the rules of '+name(st.from)+'; that floor is now called '+name(st.to)+'.';", "return 'This chat got the rules of '+st.from+'; that floor is now called '+st.to+'.';"],
  pendingKeepsNone: ['app', 'else stalePending.delete(v.agentId);return;}', 'return;}'],
  dismissKeepsNote: ['app', "box=>{const had=!!(box&&box.contains&&box.contains(document.activeElement));staleClear(chat);", "box=>{const had=!!(box&&box.contains&&box.contains(document.activeElement));"],
  dismissKeepsArmed: ['app', "staleLast.delete(a.id);if(updatedArmed.delete(a.id)&&ui.selected===a.id)refreshMemNote(a);if(had)", "staleLast.delete(a.id);if(had)"],
  askNotCalled: ['app', "function staleStart(){staleFlush();if(bridge.rulesStaleAsk)", "function staleStart(){staleFlush();if(false&&bridge.rulesStaleAsk)"],
  noneKeepsArmed: ['app', "if(v.kind==='none'){staleLast.delete(a.id);updatedArmed.delete(a.id);", "if(v.kind==='none'){staleLast.delete(a.id);"],
  askingKeepsArmed: ['app', "  if(updatedArmed.delete(a.id)&&ui.selected===a.id)refreshMemNote(a); /* a note that asks again", "  if(false)refreshMemNote(a); /* a note that asks again"],
  focusLostOnReplace: ['app', "if(had){const b=el.querySelector&&el.querySelector('button');", "if(false){const b=el.querySelector&&el.querySelector('button');"],
  unknownChatDropped: ['app', "if(!a){if(v.kind!=='none'){", "if(!a){if(false){"],
  staleNoUndo: ['memory', "un.addEventListener('click',()=>{if(used)return;used=true;paint(false);if(typeof onUndo==='function')onUndo(box);});", "un.addEventListener('click',()=>{});"],
  staleNoWhy: ['app', 'staleShow(last,window.DurbarMemory.STALE_WORDS.noAdd)', 'staleShow(last)'],
  staleNoFocus: ['app', 'p.then(focusComposerLine)', 'p.then(()=>undefined)'],
  stalePreviewAlways: ['app', 'firstMessagePreview(my,updatedArmed.has(my)?{updated:true}:undefined)', 'firstMessagePreview(my,{updated:true})'],
  lineStaysAfterSend: ['app', 'if(noteId&&!(r&&r.refused)){if(r&&r.ok)updatedArmed.delete(a.id);refreshMemNote(a);}', ''],
  refusalNoSaid: ['app', "refreshMemNote(a,(r.error&&deskText(r.error))||'Not sent.');return;}", 'refreshMemNote(a);return;}'],
  sentLabelAlways: ['memory', "return l===''?'Sent first':'Sent first: '+l;", "return l===''||l==='memory note'?'Memory note sent':'Sent first: '+l;"],
  replayIgnoresFirst: ['memory', 'if(f&&typeof f===\'object\'&&Array.isArray(f.kinds)', 'if(false&&f&&typeof f===\'object\'&&Array.isArray(f.kinds)'],
  sentTextHtml: ['memory', 'const pre=doc.createElement(\'pre\');pre.className=\'mem-note-text\';pre.textContent=t;pre.tabIndex=0;\n      /* one Close', 'const pre=doc.createElement(\'pre\');pre.className=\'mem-note-text\';pre.innerHTML=t;pre.tabIndex=0;\n      /* one Close'],
  sentLinePartsDropped: ['app', 'sentLine(document,r.sentFirst.text,r.sentFirst.parts)', 'sentLine(document,r.sentFirst.text,undefined)'],
  sentBodyNoRules: ['memory', "k==='floor'?'the rules of the floor named in the text below':BODY_WORD[k]", "k==='floor'?'':BODY_WORD[k]"],
  noteTextUncapped: ['styles', 'max-height:min(28vh,220px);overflow:auto', ''],
  updatedLabelPlain: ['memory', "if(Array.isArray(parts)&&parts.includes('updated'))return 'Updated rules sent';", ''],
  bareNoKinds: ['memory', "if(partsLine(f.kinds)!=='')return sentLineBare(doc,f.kinds);", ''],
  viewerNoDescribe: ['memory', "role:'dialog',describe:true /*", "role:'dialog' /*"],
  bodyAlwaysRulesLater: ['memory', "(ps.some(k=>k==='general'||k==='floor'||k==='updated')?'; changing the rules later does not change it':'')", "'; changing the rules later does not change it'"],
  viewerAlert: ['memory', "role:'dialog',describe:true /* read-only: not an alert, and its body line stays its description */,", ''],
  viewerNoName: ['memory', "pre.setAttribute('aria-label','Exact text sent');", ''],
  retroSwitch: ['css', '.swt:not(.on){border-color:var(--line-ctl)}', ''],
};
const mutant = process.env.MEMORY_UI_MUTANT || '';
const SRC = {} as Record<Which, string>;
for (const k of Object.keys(FILES) as Which[]) SRC[k] = fs.readFileSync(path.join(ROOT, FILES[k]), 'utf8').replace(/\r\n/g, '\n'); // a CRLF checkout must not break a multi-line anchor
if (mutant) {
  assert.ok(MUTANTS[mutant], `unknown mutant ${mutant}`);
  const [f, from, to] = MUTANTS[mutant];
  const hits = SRC[f].split(from).length - 1;
  if (hits !== 1) { console.error(`MUTATION DID NOT APPLY: ${mutant} anchor found ${hits} times, needs exactly 1`); process.exit(99); }
  SRC[f] = SRC[f].split(from).join(to);
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const M: any = (() => { const m = { exports: {} as unknown }; vm.runInNewContext(SRC.memory, { module: m, self: {}, console }); return m.exports; })();
// the shared hidden-character definition, compiled (npm run build first), as app.js passes it
// eslint-disable-next-line @typescript-eslint/no-var-requires
const shared = require(path.join(ROOT, 'dist', 'shared', 'redact.js')) as { unhide: (t: unknown) => string };
const escHtml = (t: string): string => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const BASE = { sim: true, esc: escHtml, unhide: shared.unhide, announce: () => undefined };
M.init({ ...BASE });

let checks = 0;
const ok = (c: unknown, m: string): void => { assert.ok(c, m); checks++; };
const eq = (a: unknown, b: unknown, m: string): void => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a === undefined ? null : a)), JSON.parse(JSON.stringify(b === undefined ? null : b)), m); checks++; };

// paths arrive from main as `~` paths (win32: `~\\...`); the window shows them as they are, with hidden characters out
eq(M.confirmParts('~/notes/brain', null).body, '~/notes/brain', 'posix ~ path as is');
eq(M.confirmParts('~\\notes\\brain', null).body, '~\\notes\\brain', 'win32 ~ path as is');
eq(M.confirmParts('C:\\Users\\Ana\\notes', null).body, 'C:\\Users\\Ana\\notes', 'a whole win32 path as is');
// hidden and direction characters (C1, bidi marks and overrides, isolates, zero-width, line separator, line breaks) are out of every text from main
const HOSTILE = 'a\u202eb\u200bc\u0085d\u2028e\nf\u2066g\u200fh\ufeffi\u061cj\u00adk';
const CLEAN = 'abcde fghijk';
eq(M.confirmParts(HOSTILE, null).body, CLEAN, 'the dialog body');
ok(M.statusLine({ on: false, path: HOSTILE, state: 'notFound' }).text.includes(CLEAN) && !/[\u202e\u200b\u0085\u2028\n]/.test(M.statusLine({ on: false, path: HOSTILE, state: 'notFound' }).text), 'the status path');
{ const t = M.statusLine({ on: false, path: '~/x', state: 'refused', reason: HOSTILE }).text; ok(t.includes(CLEAN) && !/[\u202e\u200b\u0085\u2028\n]/.test(t), 'the refusal reason'); }
{ const t = M.failText({ error: 'refused', reason: HOSTILE, path: HOSTILE }); ok(t.includes('Refused: ' + CLEAN + ' (' + CLEAN + ')') && !/[\u202e\u200b\u0085\u2028\n]/.test(t), 'a refused pick: reason and path'); }
{ const t = M.remoteLine({ kind: 'remote', hosts: [HOSTILE] }); ok(t.includes('(' + CLEAN + ')') && !/[\u202e\u200b\u0085\u2028\n]/.test(t), 'the remote host'); }
// fails closed: no unhide, nothing from main is shown
M.init({ ...BASE, unhide: undefined });
eq(M.confirmParts('~/secret-ish', null).body, '', 'no unhide: the body is empty');
ok(!M.statusLine({ on: false, path: '~/x', state: 'refused', reason: 'R' }).text.includes('R)') && M.statusLine({ on: false, path: '~/x', state: 'refused', reason: 'R' }).text.includes('this folder cannot be used'), 'no unhide: no reason shown');
M.init({ ...BASE, unhide: () => { throw new Error('x'); } });
eq(M.confirmParts('~/x', null).body, '', 'a throwing unhide: empty');
M.init({ ...BASE });
// big input stays fast
{ const big = '~/' + 'a\u200b'.repeat(100000); const t = Date.now(); M.confirmParts(big, null); ok(Date.now() - t < 1000, 'a 200k path is cleaned in under a second'); }

// status line: every state in words
const sl = (s: unknown) => M.statusLine(s);
ok(/^Not set up/.test(sl(undefined).text) && /^Not set up/.test(sl({ on: false, state: 'off' }).text), 'no folder: not set up');
ok(/^On\./.test(sl({ on: true, path: '~/notes/brain', state: 'on' }).text) && sl({ on: true, path: '~/n', state: 'on' }).cls === 'ok', 'on');
ok(/^Off\./.test(sl({ on: false, path: '~/notes/brain', state: 'off' }).text), 'off');
ok(/^Not found: ~\/notes\/brain/.test(sl({ on: false, path: '~/notes/brain', state: 'notFound' }).text) && sl({ on: false, path: '~/n', state: 'notFound' }).cls === 'warn', 'not found names the folder');
{ const r = sl({ on: false, path: '~/notes/brain', state: 'refused', reason: 'This is your home folder.' });
  ok(r.text.startsWith('Refused: This is your home folder.') && r.text.includes('~/notes/brain') && r.cls === 'warn', 'refused names the reason and the folder'); }
{ const r = M.statusLine({ on: false, path: '~/notes/brain', state: 'refused', reason: 'This is your home folder.', keepInGit: false } as never); ok(r.text.endsWith('The memory is off until that is fixed, then it comes back on by itself.'), 'Refused: says it comes back on by itself'); }

// the confirmation
{ const none = M.confirmParts('~/notes/brain', { kind: 'none' });
  eq(none.buttons.map((b: { label: string }) => b.label), ['Cancel', 'Use this folder'], 'Cancel first');
  ok(none.buttons[0].value === null && /\bwarn\b/.test(none.buttons[1].cls), 'Cancel is the cancel value; the primary is warn, so the dialog focuses Cancel');
  eq(none.lines.length, 4, 'no remote: four lines');
  ok(none.lines.some((l: string) => /every agent can read every file in it, in every mode/i.test(l)) && none.lines.some((l: string) => /never runs git/.test(l)) && none.lines.some((l: string) => /never chat text/.test(l)), 'US1.2');
  ok(!none.lines.some((l: string) => /remote/i.test(l)), 'no remote line without a remote');
  eq(M.confirmParts('~/x', null).lines.length, 4, 'no pick answer: no remote line');
  const rem = M.confirmParts('~/notes/brain', { kind: 'remote', hosts: ['host.example.invalid'], rewritten: false });
  eq(rem.lines.length, 5, 'a remote adds one line');
  ok(rem.lines[4] === 'This folder has a git remote (host.example.invalid). Durbar cannot tell whether it is public.', 'US1.3 text');
  ok(M.remoteLine({ kind: 'remote', hosts: ['a'.repeat(500) + '\u202e\n'] }).length < 200, 'a host is cut and control characters are removed');
  ok(!/[\u202e\n]/.test(M.remoteLine({ kind: 'remote', hosts: ['a\u202eb\nc'] })), 'no bidi or newline in a host');
  ok(/unknown host/.test(M.remoteLine({ kind: 'remote', hosts: [] })), 'a remote without a host');
  ok(/could not check/.test(M.remoteLine({ kind: 'unknown' })), 'unknown is not none'); }

// words
ok(M.WORDS.allowAll === 'An agent in Allow all can also change files in your memory folder.', 'FR-054 sentence');
ok(/Read-only stays read-only/.test(M.WORDS.injection) && /Running sessions keep it until they restart/.test(M.WORDS.restart), 'FR-053 and the restart line');
ok(/expired/.test(M.failText({ error: 'invalid' })) && /Refused: It is X/.test(M.failText({ error: 'refused', reason: 'It is X.' })) && /did not work/.test(M.failText(null)), 'failure words');

// the text of an HTML string as a real parser reads it (jsdom), not a regex strip
// eslint-disable-next-line @typescript-eslint/no-var-requires
const PARSE = new (require('jsdom').JSDOM)('<!doctype html><body></body>').window.document as Document;
const textOf = (h: string): string => { const d = PARSE.createElement('div'); d.innerHTML = h; return d.textContent || ''; };
// the mounted section on a fake DOM
type El = { id: string; _h: string; innerHTML: string; textContent: string; disabled: boolean; attrs: Record<string, string>; setAttribute: (k: string, v: string) => void; onclick?: () => void; focused?: boolean; focus: () => void };
function fakeBox(): { box: unknown; els: Record<string, El>; html: () => string } {
  const els: Record<string, El> = {};
  const doc = { activeElement: null as unknown };
  let html = '';
  const box = {
    ownerDocument: doc, isConnected: true,
    contains: () => false,
    get innerHTML() { return html; },
    set innerHTML(v: string) {
      html = v; for (const k of Object.keys(els)) delete els[k];
      for (const m of v.matchAll(/id="(mem[A-Za-z]+)"([^>]*)>/g)) { const id = m[1]; els[id] = { id, _h: '', get innerHTML() { return this._h; }, set innerHTML(h: string) { this._h = h; this.textContent = textOf(h); }, textContent: '', disabled: / disabled/.test(m[2]), attrs: {}, setAttribute(k: string, v: string) { this.attrs[k] = v; }, focus() { this.focused = true; } }; }
    },
    querySelector(sel: string) { return els[sel.replace('#', '')] || null; },
  };
  return { box, els, html: () => html };
}
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
type Rec = { pick: number; apply: unknown[][]; setOn: boolean[]; stop: number; announced: string[]; listeners: Set<(v: unknown) => void>; subscribed: number };
async function run(status: unknown, remote: unknown, answer: string | null, pick?: unknown, o?: { slow?: boolean; sim?: boolean }) {
  const asked: Array<{ title: string; buttons: Array<{ label: string }>; lines: string[]; body: string; bodyPath?: { label: string } }> = [];
  const calls: string[] = [];
  const rec: Rec = { pick: 0, apply: [], setOn: [], stop: 0, announced: [], listeners: new Set(), subscribed: 0 };
  const f = fakeBox();
  const wait = (): Promise<void> => (o && o.slow ? new Promise((r) => setTimeout(r, 15)) : Promise.resolve());
  M.init({
    ...BASE, sim: o && o.sim !== undefined ? o.sim : BASE.sim, announce: (t: string) => { rec.announced.push(t); },
    askDialog: async (x: { title: string; buttons: Array<{ label: string }>; lines: string[]; body: string; bodyPath?: { label: string } }) => { asked.push(x); return { value: answer }; },
    bridge: {
      memoryStatus: async () => status,
      onMemoryChanged: (cb: (v: unknown) => void) => { rec.listeners.add(cb); rec.subscribed++; return () => { rec.listeners.delete(cb); }; },
      memoryPick: async () => { rec.pick++; await wait(); return pick || ({ ok: true, token: 'tok' + 'en1', expiresAt: 1, path: '~/notes/brain', remote }); },
      memoryApply: async (...a: unknown[]) => { rec.apply.push(a); calls.push('apply'); return { ok: true, path: '~/notes/brain' }; },
      memorySetOn: async (v: boolean) => { rec.setOn.push(v); calls.push('setOn:' + v); await wait(); return { ok: true }; },
      memoryStop: async () => { rec.stop++; calls.push('stop'); await wait(); return { ok: true }; },
    },
  });
  M.mount(f.box); await flush(); await flush();
  return { ...f, asked, calls, rec };
}
(async () => {
  // T618 D: the confirmation dialog body (the shared askDialog, rendered in jsdom) reads the path as a folder path; text unchanged; no option = as before
  {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { JSDOM } = require('jsdom') as { JSDOM: new (html: string) => { window: any } }; // eslint-disable-line @typescript-eslint/no-explicit-any
    const mk = () => { const w = new JSDOM('<!doctype html><body><button id="o">o</button></body>').window; const m = { exports: {} as unknown }; vm.runInNewContext(SRC.dialog, { module: m, self: {}, console }); return { doc: w.document as Document, ask: (m.exports as (d: Document) => (o: unknown) => Promise<unknown>)(w.document as Document) }; };
    const a = mk(); const cp = M.confirmParts('~/notes/brain', null);
    void a.ask({ title: cp.title, body: cp.body, bodyPath: cp.bodyPath, lines: cp.lines, buttons: cp.buttons });
    const sp = a.doc.querySelector('#mdB span');
    ok(!!sp && sp.getAttribute('role') === 'img' && sp.getAttribute('aria-label') === 'home folder \u203a notes \u203a brain' && a.doc.getElementById('mdB')!.textContent === '~/notes/brain', 'D: the dialog body path has the readable name and the same visible text');
    const b = mk(); void b.ask({ title: 'T', body: 'plain <b>text</b>', buttons: [{ label: 'OK', value: null }] });
    ok(b.doc.getElementById('mdB')!.innerHTML === 'plain &lt;b&gt;text&lt;/b&gt;' && !b.doc.querySelector('#mdB span'), 'D: a call without bodyPath renders as before');
    ok(cp.bodyPath.text === '~/notes/brain' && M.confirmParts('~/x', null).bodyPath.label === 'home folder \u203a x', 'D: confirmParts gives the path and its label');
  }
  // renders every element
  let r = await run({ on: true, path: '~/notes/brain', state: 'on', keepInGit: false }, { kind: 'none' }, 'ok');
  ok(M.shown(), 'shown with the simulator');
  for (const id of ['memChoose', 'memStop', 'memSw', 'memStatus']) ok(r.els[id], id + ' is rendered');
  ok(/aria-checked="true"/.test(r.html()), 'the switch is on'); ok(!r.els.memStop.disabled, 'Stop using enabled with a folder');
  ok(r.html().includes('An agent in Allow all can also change files') && r.html().includes('Running sessions keep it until they restart') && r.html().includes('Read-only stays read-only'), 'the fixed sentences are in the section');
  ok(/role="switch"/.test(r.html()), 'the switch is a switch');
  // T618 A: one name source, the label (hidden from the tree, still visible)
  ok(/id="memSw"[^>]*aria-labelledby="memSwLabel"/.test(r.html()) && !/id="memSw"[^>]*aria-label=/.test(r.html()), 'A: the switch is named by aria-labelledby only');
  ok(/<b id="memSwLabel" aria-hidden="true">Use office memory<\/b>/.test(r.html()), 'A: the label is the one name and is not read a second time');
  ok(!/id="memSw"[^>]*aria-describedby/.test(r.html()), 'C: an enabled switch has no description');
  // T618 B: no role=status node is rebuilt on a repaint; the persistent #srAnnounce speaks
  ok(!/role="status"/.test(r.html()), 'B: no role=status in the section');
  // T618 D: the readable path name; the visible text is untouched
  ok(r.els.memPathText.attrs['aria-label'] === 'home folder \u203a notes \u203a brain' && r.els.memPathText.textContent === '~/notes/brain' && /id="memPathText" role="img"/.test(r.html()), 'D: the path has a readable name, the text stays ~/notes/brain');
  ok(M.spokenPath('~') === 'home folder' && M.spokenPath('~\\notes\\brain') === 'home folder \u203a notes \u203a brain', 'D: "~" and the Windows form are readable');
  // no folder: stop and switch are disabled
  r = await run({ on: false, state: 'off', keepInGit: false }, { kind: 'none' }, 'ok');
  ok(r.els.memStop.disabled && r.els.memSw.disabled && !r.els.memChoose.disabled, 'no folder: Stop and the switch disabled');
  // refused: the switch is disabled; the reason is in the status line
  r = await run({ on: false, path: '~/notes/brain', state: 'refused', reason: 'This is your home folder.', keepInGit: false }, null, null);
  ok(r.els.memSw.disabled, 'refused: the switch is disabled'); ok(/id="memSw"[^>]*aria-describedby="memStatus"/.test(r.html()) && r.els.memStatus, 'C: the disabled refused switch is described by the reason line'); ok(r.els.memStatus.textContent.startsWith('Refused: This is your home folder.'), 'refused status line');
  r = await run({ on: false, path: '~/notes/brain', state: 'notFound', keepInGit: false }, null, null);
  ok(r.els.memStatus.textContent.startsWith('Not found'), 'not-found status line');
  // T618 D: every path shown in the status line and the notice carries the readable name; the visible text is unchanged
  r = await run({ on: false, path: '~/notes/brain', state: 'refused', reason: 'This is your home folder.', keepInGit: false }, null, null);
  ok(/\(<span role="img" aria-label="home folder \u203a notes \u203a brain">~\/notes\/brain<\/span>\) The memory is off until that is fixed, then it comes back on by itself\./.test(r.els.memStatus.innerHTML) && r.els.memStatus.textContent === 'Refused: This is your home folder. (~/notes/brain) The memory is off until that is fixed, then it comes back on by itself.', 'D: the status line path is read as a folder path, the text is unchanged');
  r = await run({ on: false, path: '~/notes/brain', state: 'notFound', keepInGit: false }, null, null);
  ok(/Not found: <span role="img" aria-label="home folder \u203a notes \u203a brain">~\/notes\/brain<\/span> is not there/.test(r.els.memStatus.innerHTML), 'D: the not-found path is read as a folder path');
  ok(M.withPaths('a <b> ~/x&y', ['~/x&y']).includes('a &lt;b&gt; <span role="img" aria-label="home folder \u203a x&amp;y">~/x&amp;y</span>') && M.withPaths('t ~/x', []) === 't ~/x', 'D: withPaths escapes, and an empty path list leaves the text');
  r = await run({ on: false, state: 'off', keepInGit: false }, null, 'ok', { ok: false, error: 'refused', reason: 'This is your home folder.', path: '~/notes/brain' });
  r.els.memChoose.onclick!(); await flush(); await flush(); await flush();
  ok(/<span role="img" aria-label="home folder \u203a notes \u203a brain">~\/notes\/brain<\/span>/.test(r.els.memNotice.innerHTML), 'D: the refused-pick path in the notice is read as a folder path');
  // T618 review: G1 clean first (hidden characters never reach the label; built at run time), G3 only a leading ~, G2 the clash folder of a refusal reads as a path
  { const hid = '\u202e', zw = '\u200b'; const lab = M.spokenPath('~/no' + hid + 'tes/br' + zw + 'ain'); ok(lab === 'home folder \u203a notes \u203a brain' && !/[\u202e\u200b]/.test(lab), 'G1: the readable name has no hidden characters'); }
  ok(M.spokenPath('/data/~/notes') === 'data \u203a ~ \u203a notes' && M.spokenPath('~') === 'home folder', 'G3: only a leading ~ is the home folder');
  eq(M.clashPath('This folder holds the office. The folder: ~/work'), '~/work', 'G2: the clash folder is cut from the reason'); eq(M.clashPath('plain'), '', 'G2: no clash, no path');
  r = await run({ on: false, path: '~/notes/brain', state: 'refused', reason: 'It overlaps an office folder. The folder: ~/work', keepInGit: false }, null, null);
  ok(/The folder: <span role="img" aria-label="home folder \u203a work">~\/work<\/span>/.test(r.els.memStatus.innerHTML), 'G2: the clashing folder in the status line reads as a path');
  r = await run({ on: false, state: 'off', keepInGit: false }, null, 'ok', { ok: false, error: 'refused', reason: 'It overlaps an office folder. The folder: ~/work', path: '~/notes/brain' });
  r.els.memChoose.onclick!(); await flush(); await flush(); await flush();
  ok(/The folder: <span role="img" aria-label="home folder \u203a work">~\/work<\/span>/.test(r.els.memNotice.innerHTML), 'G2: the clashing folder in a refused pick reads as a path');
  // B: a say() goes through the page's announcer (#srAnnounce)
  r = await run({ on: true, path: '~/notes/brain', state: 'on', keepInGit: false }, null, null);
  r.els.memSw.onclick!(); await flush(); await flush(); await flush(); ok(r.rec.announced.includes('Office memory is off.'), 'B: the change is spoken through the announcer');
  // Choose folder: the dialog has Cancel first; a remote shows its line; Cancel applies nothing
  r = await run({ on: false, state: 'off', keepInGit: false }, { kind: 'remote', hosts: ['host.example.invalid'], rewritten: false }, null);
  r.els.memChoose.onclick!(); await flush(); await flush(); await flush();
  eq(r.asked.length, 1, 'one confirmation'); eq(r.asked[0].buttons[0].label, 'Cancel', 'Cancel is first');
  ok(r.asked[0].lines.some((l) => /git remote \(host\.example\.invalid\)/.test(l)), 'the remote line is shown with a remote');
  ok(r.asked[0].body === '~/notes/brain', 'the dialog shows the ~ path'); ok(!!r.asked[0].bodyPath && r.asked[0].bodyPath.label === 'home folder \u203a notes \u203a brain', 'D: mount hands the dialog the readable path name'); ok(!r.calls.includes('apply'), 'Cancel applies nothing');
  r = await run({ on: false, state: 'off', keepInGit: false }, { kind: 'none' }, 'ok');
  r.els.memChoose.onclick!(); await flush(); await flush(); await flush();
  ok(!r.asked[0].lines.some((l) => /remote/i.test(l)), 'no remote line without a remote'); ok(r.calls.includes('apply'), 'confirming applies');
  // switch on asks first; off does not; Stop does not ask
  r = await run({ on: false, path: '~/notes/brain', state: 'off', keepInGit: false }, null, null);
  r.els.memSw.onclick!(); await flush(); await flush(); await flush();
  eq(r.asked.length, 1, 'turning on asks'); ok(!r.calls.includes('setOn:true'), 'Cancel on the question keeps it off');
  r = await run({ on: false, path: '~/notes/brain', state: 'off', keepInGit: false }, null, 'ok');
  r.els.memSw.onclick!(); await flush(); await flush(); await flush(); ok(r.calls.includes('setOn:true'), 'confirmed: setOn(true)');
  r = await run({ on: true, path: '~/notes/brain', state: 'on', keepInGit: false }, null, null);
  r.els.memSw.onclick!(); await flush(); await flush(); await flush(); eq(r.asked.length, 0, 'turning off does not ask'); ok(r.calls.includes('setOn:false'), 'setOn(false)');
  r = await run({ on: true, path: '~/notes/brain', state: 'on', keepInGit: false }, null, null);
  r.els.memStop.onclick!(); await flush(); await flush(); ok(r.calls.includes('stop'), 'Stop using calls memoryStop');
  // a refused pick shows the reason and never opens the dialog
  r = await run({ on: false, state: 'off', keepInGit: false }, null, 'ok', { ok: false, error: 'refused', reason: 'This is your home folder.', path: '~' });
  r.els.memChoose.onclick!(); await flush(); await flush(); await flush();
  eq(r.asked.length, 0, 'a refused pick opens no dialog'); ok(/Refused: This is your home folder\./.test(r.els.memNotice.textContent), 'a refused pick shows the reason'); ok(!r.calls.includes('apply'), 'nothing applied');
  // the label has its separator; the live regions keep their role
  r = await run({ on: false, state: 'off', keepInGit: false }, null, null);
  ok(/Folder:<\/b> <span>none chosen/.test(r.html()), 'label: "Folder: none chosen"');
  ok(!/role="status"/.test(r.html()), 'B: no role=status nodes rebuilt on a repaint');
  r = await run({ on: false, path: '~/notes/brain', state: 'off', keepInGit: false }, null, null);
  ok(/Folder:<\/b> <code id="memPathText"/.test(r.html()), 'label with a path: "Folder: <path>"');
  // apply gets exactly the token, never a path
  r = await run({ on: false, state: 'off', keepInGit: false }, { kind: 'none' }, 'ok');
  r.els.memChoose.onclick!(); await flush(); await flush(); await flush();
  eq(r.rec.apply, [['token1']], 'memoryApply gets exactly the token');
  // a second press while busy makes no second call
  r = await run({ on: false, state: 'off', keepInGit: false }, null, null, undefined, { slow: true });
  { const b = r.els.memChoose; b.onclick!(); b.onclick!(); await new Promise((x) => setTimeout(x, 60)); eq(r.rec.pick, 1, 'Choose while busy: one pick'); }
  r = await run({ on: true, path: '~/notes/brain', state: 'on', keepInGit: false }, null, null, undefined, { slow: true });
  { const b = r.els.memStop; b.onclick!(); b.onclick!(); await new Promise((x) => setTimeout(x, 60)); eq(r.rec.stop, 1, 'Stop while busy: one call'); }
  r = await run({ on: false, path: '~/notes/brain', state: 'off', keepInGit: false }, null, 'ok', undefined, { slow: true });
  { const b = r.els.memSw; b.onclick!(); b.onclick!(); await new Promise((x) => setTimeout(x, 60)); eq(r.rec.setOn, [true], 'the switch while busy: one call'); }
  // a pushed state change clears the old notice and is announced; the same state again is not
  r = await run({ on: true, path: '~/notes/brain', state: 'on', keepInGit: false }, null, null);
  r.els.memStop.onclick!(); await flush(); await flush(); await flush();
  ok(/Stopped/.test(r.els.memNotice.textContent), 'the notice shows after Stop');
  { const n0 = r.rec.announced.length, push = [...r.rec.listeners][0];
    push({ on: false, path: '~/notes/brain', state: 'refused', reason: 'This is your home folder.', keepInGit: false });
    eq(r.els.memNotice.textContent, '', 'a pushed refusal clears the stale notice');
    ok(r.rec.announced.length === n0 + 1 && /^Refused: This is your home folder\./.test(r.rec.announced[n0]), 'the pushed state is announced');
    ok(/^Refused:/.test(r.els.memStatus.textContent), 'the status line shows the push');
    push({ on: false, path: '~/notes/brain', state: 'refused', reason: 'This is your home folder.', keepInGit: false });
    eq(r.rec.announced.length, n0 + 1, 'the same state again is not announced'); }
  // refused for reason A, then refused for reason B: both pushes are announced and the notice stays empty
  r = await run({ on: false, path: '~/notes/brain', state: 'refused', reason: 'Reason A.', keepInGit: false }, null, null);
  { const n0 = r.rec.announced.length, push = [...r.rec.listeners][0];
    push({ on: false, path: '~/notes/brain', state: 'refused', reason: 'Reason B.', keepInGit: false });
    push({ on: false, path: '~/notes/brain', state: 'refused', reason: 'Reason C.', keepInGit: false });
    eq(r.rec.announced.length, n0 + 2, 'a changed reason is announced each time');
    ok(/Reason B\./.test(r.rec.announced[n0]) && /Reason C\./.test(r.rec.announced[n0 + 1]), 'each announcement carries its own reason');
    eq(r.els.memNotice.textContent, '', 'the notice stays empty after a reason change'); }
  // one listener, however many times Settings is opened
  r = await run({ on: false, state: 'off', keepInGit: false }, null, null);
  for (let i = 0; i < 11; i++) { M.mount(r.box); await flush(); }
  eq([r.rec.subscribed, r.rec.listeners.size], [12, 1], '12 opens: 12 subscriptions, 1 live listener');
  // the source of the gate and the wiring (a mutant of screens.js or app.js must die here)
  ok(/const memSec=window\.DurbarMemory&&window\.DurbarMemory\.shown\(\)&&X\.bridge\.memoryStatus\?/.test(SRC.screens), 'screens.js: the section needs DurbarMemory.shown()');
  ok(/DurbarMemory\.init\(\{bridge,sim:!!SIM,/.test(SRC.app), 'app.js: sim is !!SIM');
  ok(/unhide:t=>window\.DurbarRedact\.unhide\(t\)/.test(SRC.app), 'app.js: the shared unhide is passed in');
  ok(/(^|\r?\n)\.swt:not\(\.on\)\{border-color:var\(--line-ctl\)\}/.test(SRC.css), 'screens.css: the Retro off switch has the 3:1 edge (one rule for every world since spec 070 T623)');
  // T619: the gate is "initialised", not "simulator": the real app shows the section too
  M.init({ bridge: {}, sim: false, esc: String }); ok(M.shown(), 'T619: shown without the simulator (the real app)');
  M.init({ bridge: {}, sim: true, esc: String }); ok(M.shown(), 'T619: shown with the simulator');
  M.init(null); ok(!M.shown(), 'not shown before init');
  { // the real window's setting: `run` inits the page with sim false; the bridge has memoryStatus, so the mounted section paints
    const rr = await run({ on: true, path: '~/notes/brain', state: 'on', keepInGit: false }, { kind: 'none' }, 'ok', { sim: false });
    ok(rr.els.memStatus && /^On/.test(rr.els.memStatus.textContent), 'T619: the section mounts and shows On with sim false');
  }
  // T619: the composer note's gate is the same `shown()`, with no simulator check of its own: asked for and painted in a window with sim false
  ok(/function refreshMemNote\(a(?:,said)?\)\{[^]*?!M\.shown\(\)\|\|!a\|\|!a\.live\|\|!bridge\.firstMessagePreview\)/.test(SRC.app) && !/function refreshMemNote\(a(?:,said)?\)\{[^}]*SIM/.test(SRC.app), 'the composer note is gated by DurbarMemory.shown() alone (app.js refreshMemNote)');
  // spec 114 T011 (F3): the shown preview is asked for again before main's 10 minutes run out; the timer is cleared by the next refresh and checks the agent and host
  { const m = /const MEM_NOTE_REFRESH_MS=(\d+)\*60\*1000;/.exec(SRC.app);
    ok(m && Number(m[1]) >= 1 && Number(m[1]) < 10, 'the composer asks for the preview again within 10 minutes (' + (m ? m[1] : '?') + ' min)');
    const fn = SRC.app.slice(SRC.app.indexOf('function refreshMemNote(a,said){'), SRC.app.indexOf('async function sendMessage(text,forId,typed){'));
    ok(fn.includes('if(memNoteTimer){clearTimeout(memNoteTimer);memNoteTimer=null;}') && fn.includes('setTimeout(()=>{memNoteTimer=null;const b=byId(ui.selected);if(b&&b.id===my&&$(\'memNote\')===host)refreshMemNote(b);},MEM_NOTE_REFRESH_MS)'), 'the refresh timer is cleared on every refresh and fires only for the same agent and host'); }
  // spec 114 T011 (round 3, R3): the old timer is cleared right before the new one is set, so two overlapping refreshes leave one timer
  ok(SRC.app.includes(')){memNoteFor=my;if(memNoteTimer){clearTimeout(memNoteTimer);memNoteTimer=null;}memNoteTimer=setTimeout('), 'the refresh timer is cleared again just before it is set (two overlapping refreshes leave one timer)');
  // spec 114 T011 (round 3, R1): a repaint of the shown preview keeps the disclosure open and the focus inside it; it never takes focus from elsewhere
  { class FEl { tag: string; children: FEl[] = []; dataset: Record<string, string> = {}; hidden = false; open = false; className = ''; text = ''; constructor(t: string, public ownerDocument: FDoc) { this.tag = t; }
      get textContent(): string { return this.text; } set textContent(v: string) { this.text = v; this.children = []; }
      appendChild(c: FEl): FEl { this.children.push(c); return c; }
      querySelector(sel: string): FEl | null { for (const c of this.children) { if (c.tag === sel) return c; const f = c.querySelector(sel); if (f) return f; } return null; }
      contains(n: unknown): boolean { return n === this || this.children.some((c) => c.contains(n)); }
      focus(): void { this.ownerDocument.activeElement = this; } }
    class FDoc { activeElement: unknown = null; box: FEl | null = null; createElement(t: string): FEl { return new FEl(t, this); } getElementById(id: string): FEl | null { return id === 'msgInput' ? this.box : null; } }
    const doc = new FDoc(); const host = doc.createElement('div'); const outside = doc.createElement('input'); doc.box = doc.createElement('textarea');
    const T = '[Memory note 0123456789abcdef from Agent Durbar. x]\nMemory folder: /example.invalid/m\n[End of memory note 0123456789abcdef]';
    eq(M.paintNotePreview(host, { id: 'one', text: T, parts: ['memory'] }), 'one', 'the preview is painted');
    const d1 = host.children[0]; ok(d1.open === false, 'a new preview starts closed');
    M.paintNotePreview(host, { id: 'two', text: T, parts: ['memory'] }); ok(host.children[0] !== d1 && host.children[0].open === false, 'a closed disclosure stays closed after a repaint');
    host.children[0].open = true; M.paintNotePreview(host, { id: 'three', text: T, parts: ['memory'] }); ok(host.children[0].open === true && host.dataset.noteId === 'three', 'an open disclosure stays open after a repaint, with the new id');
    doc.activeElement = outside; M.paintNotePreview(host, { id: 'four', text: T, parts: ['memory'] }); ok(doc.activeElement === outside, 'a repaint does not take focus from elsewhere');
    const sm = host.children[0].children[0]; sm.focus(); M.paintNotePreview(host, { id: 'five', text: T, parts: ['memory'] }); ok(doc.activeElement === host.children[0].children[0] && doc.activeElement !== sm, 'focus inside the note moves to the new summary after a repaint');
    // spec 114 T019 (review R1): the focus was inside the disclosure and the repaint has none (the switch is off and nothing else goes): no throw, the message box gets the focus
    { const sm2 = host.children[0].children[0]; sm2.focus(); let threw = false; try { M.paintNotePreview(host, { ok: true, none: true, rulesSkipped: true }); } catch { threw = true; }
      ok(!threw && doc.activeElement === doc.box, 'no disclosure left: the repaint does not throw and the focus goes to the message box'); M.paintNotePreview(host, { ok: true, none: true }); } }

  // spec 114 T015 (FR-024): the composer line names the parts that will go, in PART_ORDER, holds the exact chain text as text, says main's words after a refused send, and hides when nothing is left
  { class LEl { tag: string; children: LEl[] = []; dataset: Record<string, string> = {}; hidden = false; open = false; className = ''; text = ''; innerHTML?: string; attrs: Record<string, string> = {}; id = ''; type = ''; disabled = false; tabIndex = 0; handlers: Array<() => void> = []; addEventListener(_e: string, f: () => void): void { this.handlers.push(f); } click(): void { for (const f of this.handlers) f(); } constructor(t: string, public ownerDocument: LDoc) { this.tag = t; }
      get textContent(): string { return this.text; } set textContent(v: string) { this.text = v; this.children = []; }
      appendChild(c: LEl): LEl { this.children.push(c); return c; }
      setAttribute(k: string, v: string): void { this.attrs[k] = v; }
      querySelector(sel: string): LEl | null { for (const c of this.children) { if (c.tag === sel) return c; const f = c.querySelector(sel); if (f) return f; } return null; }
      contains(n: unknown): boolean { return n === this || this.children.some((c) => c.contains(n)); } focus(): void { this.ownerDocument.activeElement = this; } }
    class LDoc { activeElement: unknown = null; createElement(t: string): LEl { return new LEl(t, this); } }
    const doc = new LDoc(); const host = doc.createElement('div');
    const CHAIN = '[General rules 0123456789abcdef from Agent Durbar. x]\nbe <b>brief</b> & "kind"\n[End of general rules 0123456789abcdef]\n\n[Memory note fedcba9876543210 from Agent Durbar. y]\nMemory folder: /example.invalid/m\n[End of memory note fedcba9876543210]';
    const lineOf = (parts: unknown): string | null => { const r = M.paintNotePreview(host, { id: 'x1', text: CHAIN, parts }); return r === null ? null : host.children[0].children[0].textContent; };
    eq(lineOf(['general', 'memory']), 'Sent with your next message: rules, memory note', 'the line lists the rules and the memory note');
    eq(lineOf(['general', 'floor', 'memory']), 'Sent with your next message: rules, memory note', 'the general and the floor part are one word, "rules"');
    eq(lineOf(['general']), 'Sent with your next message: rules', 'rules alone');
    eq(lineOf(['memory']), 'Sent with your next message: memory note', 'the memory note alone');
    eq(lineOf(['memory', 'role', 'floor', 'general']), 'Sent with your next message: rules, memory note, role brief', 'the parts are listed in PART_ORDER, not in the order main named them');
    eq(lineOf(['role']), 'Sent with your next message: role brief', 'the role brief');
    eq(lineOf(['updated']), 'Sent with your next message: updated rules', 'the Updated rules frame');
    eq(lineOf(['memory', 'bogus', 'general', 'general']), 'Sent with your next message: rules, memory note', 'an unknown kind is not named, a kind once');
    // the disclosure holds the exact chain, as text
    lineOf(['general', 'memory']); const d = host.children[0];
    eq(d.children[2].textContent, CHAIN, 'the disclosure equals the preview text byte for byte'); ok(d.children[2].innerHTML === undefined && d.children[1].innerHTML === undefined && d.children[0].innerHTML === undefined, 'set with textContent, never innerHTML');
    // nothing left to send: the line hides
    for (const none of [[], undefined, null, 'general', ['bogus'], {}]) { M.paintNotePreview(host, { id: 'x2', text: CHAIN, parts: none }); ok(host.hidden === true && host.children.length === 0 && host.dataset.noteId === undefined, 'no part, no line: ' + JSON.stringify(none)); }
    M.paintNotePreview(host, { ok: true, none: true }); ok(host.hidden === true && host.children.length === 0, 'main has nothing left (after the chain went): the line is hidden and empty');
    // a refused send: the line says main's words as text, under the disclosure
    const SAID = 'The rules changed. Check what is sent and press Send again.';
    eq(M.paintNotePreview(host, { id: 'x3', text: CHAIN, parts: ['general', 'memory'] }, SAID), 'x3', 'the refreshed preview is painted with the sentence');
    ok(host.children.length === 2 && host.children[1].textContent === SAID && /mem-note-said/.test(host.children[1].className) && host.children[1].innerHTML === undefined, 'the line says: ' + SAID);
    M.paintNotePreview(host, { id: 'x4', text: CHAIN, parts: ['general'] }, '<i>x</i>'); eq(host.children[1].textContent, '<i>x</i>', 'main\'s words are text, not HTML');
    M.paintNotePreview(host, { id: 'x5', text: CHAIN, parts: ['general'] }); ok(host.children.length === 1, 'the next repaint has no sentence');
    M.paintNotePreview(host, { ok: true, none: true }, SAID); ok(host.hidden === true && host.children.length === 0, 'nothing to send: the sentence alone does not show the line');
    // spec 114 T019 (FR-023): the Send rules switch is offered only when a rules part goes and a way to record is given; one click records once; the plain line follows
    { let skips = 0; const sk = (): void => { skips++; };
      type Q = { tag: string; className: string; children: Q[]; attrs: Record<string, string>; disabled: boolean; textContent: string; click(): void };
      const sw = (): Q | undefined => (host.children as Q[]).find((c) => c.children.some((g) => g.tag === 'button'))?.children.find((g) => g.tag === 'button');
      M.paintNotePreview(host, { id: 's1', text: CHAIN, parts: ['general', 'memory'] }, undefined, sk);
      const b = sw(); ok(b !== undefined && b.attrs.role === 'switch' && b.attrs['aria-checked'] === 'true', 'rules in the preview: a real switch, on');
      const row = (host.children as Q[]).find((c) => /mem-rules-row/.test(c.className)) as Q;
      eq(row.children[0].textContent, 'Send rules', 'the switch is labelled Send rules'); ok(/^On: /.test(row.children[2].textContent), 'its state is in words');
      b!.click(); b!.click(); eq(skips, 1, 'a click records once, a second click does nothing'); ok(b!.attrs['aria-checked'] === 'false' && b!.disabled === true && /^Off: /.test(row.children[2].textContent), 'and the switch shows off, in words');
      // finding 2: a disabled button may drop the page's focus; the click notes that the switch had it, so the repaint moves focus to the summary, not nowhere
      { M.paintNotePreview(host, { id: 's1b', text: CHAIN, parts: ['general', 'memory'] }, undefined, sk); const b2 = sw()!; (b2 as unknown as { focus(): void }).focus(); b2.click(); doc.activeElement = null;
        M.paintNotePreview(host, { id: 's1c', text: CHAIN, parts: ['memory'], rulesSkipped: true }, undefined, sk);
        ok(doc.activeElement === host.children[0].children[0] && host.dataset.swFocus === undefined, 'the switch had focus when clicked: after the repaint the summary has it, though the disabled button dropped it');
        M.paintNotePreview(host, { id: 's1d', text: CHAIN, parts: ['general', 'memory'] }, undefined, sk); const b3 = sw()!; doc.activeElement = null; b3.click(); doc.activeElement = null;
        M.paintNotePreview(host, { id: 's1e', text: CHAIN, parts: ['memory'], rulesSkipped: true }, undefined, sk); ok(doc.activeElement === null, 'a switch clicked without focus does not take focus on the repaint'); }
      M.paintNotePreview(host, { id: 's2', text: CHAIN, parts: ['memory'] }, undefined, sk); ok(sw() === undefined, 'no rules part, no switch (the memory note has its own record)');
      M.paintNotePreview(host, { id: 's3', text: CHAIN, parts: ['floor'] }); ok(sw() === undefined, 'no way to record: no switch');
      M.paintNotePreview(host, { id: 's4', text: CHAIN, parts: ['memory'], rulesSkipped: true }, undefined, sk);
      ok(host.hidden === false && host.children.length === 2 && host.children[1].textContent === 'Rules not sent in this chat. It stays off here; a new chat sends them.' && sw() === undefined, 'a skipped chat: the note part still shows, the plain line says the rules are not sent, no switch');
      M.paintNotePreview(host, { ok: true, none: true, rulesSkipped: true }); ok(host.hidden === false && host.children.length === 1 && /^Rules not sent in this chat/.test(host.children[0].textContent) && host.dataset.noteId === undefined, 'a skipped chat with nothing else to send keeps the plain line, with no preview id');
      M.paintNotePreview(host, { ok: true, none: true }); ok(host.hidden === true && host.children.length === 0, 'and without the skip the line is hidden again'); }
    ok(SRC.app.includes('bridge.rulesSkip?()=>{') && SRC.app.includes('bridge.rulesSkip(my)'), 'the window gives paintNotePreview the way to record through rulesSkip');
    // the window: a refusal refreshes the line with main's words; a send that went refreshes it (it then hides); a refusal refreshes once
    const sw = SRC.app.slice(SRC.app.indexOf('async function sendLive('), SRC.app.indexOf('async function sendLive(') + 9000);
    ok(sw.includes("refreshMemNote(a,(r.error&&deskText(r.error))||'Not sent.');return;"), 'a refusal refreshes the line with the error text of main (rulesChanged: "The rules changed. Check what is sent and press Send again.")');
    ok(sw.includes('if(noteId&&!(r&&r.refused)){if(r&&r.ok)updatedArmed.delete(a.id);refreshMemNote(a);}'), 'a typed send that went refreshes the line, which then hides (nothing left)');
    // spec 114 T015 (R4): the words above the first bubble follow what went
    // spec 114 T017 (FR-050): ONE label for every case; "Memory note sent" is gone
    eq(M.sentLabel(['memory']), 'Sent first: memory note', 'the memory note alone: the one label'); eq(M.sentLabel(undefined), 'Sent first', 'no parts named: the label without a part');
    eq(M.sentLabel(['general', 'memory']), 'Sent first: rules, memory note', 'rules and the memory note went'); eq(M.sentLabel(['floor']), 'Sent first: rules', 'rules alone');
    eq(M.sentLabel(['memory', 'role', 'floor', 'general']), 'Sent first: rules, memory note, role brief', 'rules, memory note and role brief, in PART_ORDER');
    ok(!('sent' in M.NOTE_WORDS) && !SRC.memory.includes("'Memory note sent'"), 'no separate Memory note sent words remain');
    // the line opens the exact text in the app dialog (askDialog), with textContent; Esc and focus are the dialog's contract (`returnFocus` is the line's button)
    {
      class SEl { tag: string; children: SEl[] = []; className = ''; type = ''; tabIndex = -1; attrs: Record<string, string> = {}; handlers: Array<() => void> = []; private t = ''; innerHTMLSet = false; constructor(t: string) { this.tag = t; }
        get textContent(): string { return this.t + this.children.map((c) => c.textContent).join(''); } set textContent(v: string) { this.t = v; this.children = []; } set innerHTML(v: string) { this.innerHTMLSet = true; this.t = v; }
        appendChild(c: SEl): SEl { this.children.push(c); return c; } setAttribute(k: string, v: string): void { this.attrs[k] = v; } getAttribute(k: string): string | null { return k in this.attrs ? this.attrs[k] : null; }
        addEventListener(_e: string, f: () => void): void { this.handlers.push(f); } click(): void { for (const f of this.handlers) f(); } }
      const sdoc = { createElement: (t: string) => new SEl(t) };
      const asked: Array<Record<string, any>> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
      M.init({ ...BASE, askDialog: (o: Record<string, unknown>) => { asked.push(o); return Promise.resolve(null); } });
      const TXT = '[General rules 0123456789abcdef from Agent Durbar. x]\nbe <b>brief</b> & "kind"\n[End of general rules 0123456789abcdef]';
      const open = (line: SEl): Record<string, any> => { const n = asked.length; line.children[0].click(); eq(asked.length, n + 1, 'pressing the line opens one dialog'); return asked[n]; }; // eslint-disable-line @typescript-eslint/no-explicit-any
      const ln = M.sentLine(sdoc, TXT, ['general', 'floor', 'memory']) as SEl;
      eq(ln.children[0].textContent, 'Sent first: rules, memory note', 'the line says what went'); eq(asked.length, 0, 'nothing opens until the line is pressed');
      const dlg = open(ln);
      eq(dlg.custom.node.textContent, TXT, 'the dialog holds the exact text'); ok(dlg.custom.node.innerHTMLSet === false && dlg.custom.node.tag === 'pre', 'an HTML-looking text stays literal: textContent, never innerHTML');
      ok(dlg.returnFocus === ln.children[0], 'the focus goes back to the line\'s button when the dialog closes'); eq(dlg.buttons.map((b: { label: string }) => b.label), ['Close'], 'read-only: one Close button, no input');
      ok(/general rules/.test(dlg.body) && /floor named in the text below/.test(dlg.body) && /memory note/.test(dlg.body), 'the dialog names the general rules, points to the floor named in the text, and the memory note');
      ok(!/Client A|this chat is on/.test(dlg.body), 'no current-floor name is added to the dialog');
      ok(!/floor/.test(open(M.sentLine(sdoc, TXT, ['memory']) as SEl).body), 'only the parts sent are mentioned: no floor when none went');
      // after a restart: the history item's `first` gives the same line and dialog
      const rp = M.sentLineFor(sdoc, { note: true, first: { kinds: ['general', 'memory'], text: TXT } }) as SEl;
      eq(rp.children.length, 1, 'replay: the line has its button (the item\'s first was used)');
      eq(rp.children[0].textContent, 'Sent first: rules, memory note', 'replay: the same label'); eq(open(rp).custom.node.textContent, TXT, 'replay: the same dialog, from first.text');
      eq((M.sentLineFor(sdoc, { first: { kinds: ['general'], text: TXT } }) as SEl).children[0].textContent, 'Sent first: rules', 'replay: rules alone, no note flag');
      eq(dlg.role, 'dialog', 'the viewer is a dialog, not an alertdialog'); eq(dlg.describe, true, 'and it is described by its body line (aria-describedby kept)'); eq(dlg.custom.node.attrs['aria-label'], 'Exact text sent', 'the scrollable text has a name');
      // R3: rules stripped from the bubble but the text fails safeText: a plain line from the kinds, nothing to open
      for (const [kinds, want] of [[['general'], 'Sent first: rules'], [['general', 'memory'], 'Sent first: rules, memory note']] as const) {
        const b = M.sentLineFor(sdoc, { first: { kinds: [...kinds], text: 'a\u202eb' } }) as SEl;
        ok(b && b.children.length === 0 && b.textContent === want && /bare/.test(b.className), 'rules with an unsafe text: the plain line ' + want);
      }
      eq(M.sentLineFor(sdoc, { first: { kinds: [], text: 'a\u202eb' } }), null, 'no known part and an unsafe text: no line');
      // W1: "changing the rules later does not change it" only when a rules part went
      ok(!/rules later/.test(open(M.sentLine(sdoc, TXT, ['memory']) as SEl).body), 'the memory note alone: no sentence about changing the rules'); ok(/changing the rules later does not change it/.test(open(M.sentLine(sdoc, TXT, ['floor', 'memory']) as SEl).body), 'with rules: the sentence stays');
      // R5: the Updated rules frame keeps its words
      eq(M.sentLabel(['updated']), 'Updated rules sent', 'updated rules: FR-050 words'); eq((M.sentLine(sdoc, TXT, ['updated']) as SEl).children[0].textContent, 'Updated rules sent', 'the line says it');
      // spec 114 T018 (FR-026, FR-027): the rules changed note, with floor names as text; Add arms it, Do not add undoes it, Dismiss clears once
      {
        const log: string[] = [];
        const n1 = M.staleNote(sdoc, { kind: 'changed' }, () => log.push('add'), () => log.push('dismiss'), () => log.push('undo')) as SEl;
        eq(n1.children[0].textContent, 'The rules changed since this chat got them.', 'the changed note words');
        eq(n1.children[1].textContent, 'Add the updated rules to my next message', 'the button words'); ok(n1.children[1].tag === 'button' && n1.children[1].type === 'button', 'a real button');
        eq(n1.attrs['aria-label'], 'Rules changed', 'the group has a name');
        const add = n1.children[1]; add.click(); add.click();
        eq(log.join(), 'add', 'the button asks once');
        eq(n1.children.map((c) => c.textContent), ['The updated rules go with your next message.', 'Do not add'], 'armed: the sentence and Do not add (no Add, no Dismiss)');
        const undo = n1.children[1]; undo.click(); undo.click();
        eq(log.join(), 'add,undo', 'Do not add undoes once');
        eq(n1.children.map((c) => c.textContent), ['The rules changed since this chat got them.', 'Add the updated rules to my next message', 'Dismiss'], 'back to asking, with both buttons');
        n1.children[2].click(); n1.children[2].click(); eq(log.join(), 'add,undo,dismiss', 'dismiss clears once');
        const n2 = M.staleNote(sdoc, { kind: 'moved', from: 'Personal', to: '<i>Client A</i>' }, () => undefined, () => undefined) as SEl;
        eq(n2.children[0].textContent, 'This chat got the rules of Personal; its folder is now on <i>Client A</i>.', 'the moved note names both floors, as text'); ok(!(n2.children[0] as SEl).innerHTMLSet, 'never innerHTML');
        eq((M.staleNote(sdoc, { kind: 'renamed', from: 'Personal', to: '<b>Client A</b>' }, () => undefined, () => undefined) as SEl).children[0].textContent, 'This chat got the rules of Personal; that floor is now called <b>Client A</b>.', 'the renamed note names the old and the new name, as text');
        eq((M.staleNote(sdoc, { kind: 'renamed', from: 'a\u202eb', to: 'Client A' }, () => undefined, () => undefined) as SEl).children[0].textContent, 'This chat got the rules of another floor; that floor is now called Client A.', 'a renamed name with a bidi override is replaced, never shown');
        ok(!/\u202e/.test((M.staleNote(sdoc, { kind: 'renamed', from: 'Personal', to: 'Client\u202e A' }, () => undefined, () => undefined) as SEl).children[0].textContent), 'a bidi override in the new name never reaches the note (line breaks are made one line by main, section rename of test:rulesstale)');
        const n3 = M.staleNote(sdoc, { kind: 'changed' }, () => undefined, () => undefined, () => undefined, M.STALE_WORDS.noAdd) as SEl;
        eq(n3.children.map((c) => c.textContent), ['The rules changed since this chat got them.', 'The updated rules could not be added to your next message.', 'Add the updated rules to my next message', 'Dismiss'], 'an empty preview: the note says why and keeps its buttons');
        eq((M.staleNote(sdoc, { kind: 'moved', from: 'a\u202eb', to: '' }, () => undefined, () => undefined) as SEl).children[0].textContent, 'This chat got the rules of another floor; its folder is now on another floor.', 'a name that is not safe to show is replaced');
        eq(M.staleNote(sdoc, { kind: 'none' }, () => undefined, () => undefined), null, 'none is no note'); eq(M.staleNote(sdoc, null, () => undefined, () => undefined), null, 'a bad shape is no note');
      }
      // an item with a note and no usable `first`: the plain line, no button; a malformed `first` never throws
      for (const bad of [undefined, null, 5, 'x', {}, { kinds: 'memory', text: TXT }, { kinds: [1], text: TXT }, { kinds: ['memory'] }, { kinds: ['memory'], text: 7 }, { kinds: ['memory'], text: '' }, { kinds: ['memory'], text: 'a\u202eb' }]) {
        const b = M.sentLineFor(sdoc, { note: true, first: bad }) as SEl;
        ok(b && b.children.length === 0 && b.textContent === 'Sent first: memory note' && /bare/.test(b.className), 'the plain line for first = ' + JSON.stringify(bad));
      }
      eq(M.sentLineFor(sdoc, { first: { kinds: 'x', text: TXT } }), null, 'no note and no usable first: no line'); eq(M.sentLineFor(sdoc, null), null, 'no item: no line');
      M.init({ ...BASE });
    }
    ok(SRC.app.includes('sentLine(document,r.sentFirst.text,r.sentFirst.parts)'), 'the window gives the sent line the parts that went');
    ok(SRC.app.includes('bridge.onRulesStale(v=>staleShow(v))') && SRC.app.includes('staleClear(chat);') && SRC.app.includes('firstMessagePreview(my,updatedArmed.has(my)?{updated:true}:undefined)'), 'T018: the window shows the stale note and asks for the Updated rules preview only after the button');
    ok(SRC.app.split('M.staleNote(').length - 1 === 1 && /chat\.el\.appendChild\(el\);chat\.staleEl=el;/.test(SRC.app), 'T018: one note element per chat, replaced by a new push (a repaint never adds one)');
    ok(SRC.app.includes('staleShow(last,window.DurbarMemory.STALE_WORDS.noAdd)'), 'T018: an armed preview that comes back empty brings the note back and says why');
    ok(SRC.app.includes('const p=refreshMemNote(a);if(p&&p.then)p.then(focusComposerLine);') && SRC.app.includes("if(had){const i=$('msgInput');"), 'T018: Add moves focus to the composer line, Dismiss to the message box');
    ok(SRC.app.includes('bridge.rulesStaleAsk'), 'T018: a reloaded window asks for the notes it missed');
    // spec 114 T018 (review): behaviour of the window's stale-note code, the real text of app.js run against a small fake page
    {
      const at = SRC.app.indexOf('const staleLast=new Map();'), end = SRC.app.indexOf('if(window.DurbarMemory&&bridge.onRulesStale)');
      ok(at > 0 && end > at, 'the stale block is in app.js');
      class FN {
        children: FN[] = []; parentNode: FN | null = null; className = ''; type = ''; disabled = false; attrs: Record<string, string> = {}; handlers: Array<() => void> = []; private t = '';
        constructor(public tag: string, private doc: { activeElement: FN | null }) {}
        get textContent(): string { return this.t + this.children.map((c) => c.textContent).join(''); }
        set textContent(v: string) { this.children.forEach((c) => { c.parentNode = null; }); this.children = []; this.t = v; }
        appendChild(c: FN): FN { c.parentNode = this; this.children.push(c); return c; }
        removeChild(c: FN): FN { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; }
        setAttribute(k: string, v: string): void { this.attrs[k] = v; } getAttribute(k: string): string | null { return k in this.attrs ? this.attrs[k] : null; }
        addEventListener(_e: string, f: () => void): void { this.handlers.push(f); }
        click(): void { if (!this.disabled) for (const f of [...this.handlers]) f(); }
        focus(): void { this.doc.activeElement = this; }
        contains(n: FN | null): boolean { return n === this || this.children.some((c) => c.contains(n)); }
        querySelector(sel: string): FN | null { if (sel !== 'button') return null; for (const c of this.children) { if (c.tag === 'button') return c; const d = c.querySelector(sel); if (d) return d; } return null; }
      }
      const world = (): { s: Record<string, any>; doc: { activeElement: FN | null; createElement(t: string): FN; querySelector(q: string): FN | null }; agents: Map<string, any>; armed: Set<string>; log: string[]; input: FN } => { // eslint-disable-line @typescript-eslint/no-explicit-any
        const doc: { activeElement: FN | null; createElement(t: string): FN; querySelector(q: string): FN | null } = { activeElement: null, createElement: (t) => new FN(t, doc), querySelector: () => null };
        const input = new FN('textarea', doc); const agents = new Map<string, any>(); const armed = new Set<string>(); const log: string[] = []; const ui = { selected: 'A' }; // eslint-disable-line @typescript-eslint/no-explicit-any
        const mk = (id: string): void => { agents.set(id, { id, live: true, chat: { el: new FN('div', doc) } }); };
        mk('A');
        const asks: number[] = [];
        const f = new Function('byId', 'liveChat', 'ui', 'refreshMemNote', 'updatedArmed', 'stickyScroll', 'noteSeen', 'window', 'document', '$', 'bridge', SRC.app.slice(at, end) + '\n;return {staleShow,staleClear,staleLast,stalePending,staleStart,staleFlush};');
        const s = f((id: string) => agents.get(id), (a: any) => a.chat, ui, (a: any) => { log.push('refresh:' + a.id + ':' + (armed.has(a.id) ? 'armed' : 'plain')); return Promise.resolve(); }, armed, () => undefined, () => undefined, { DurbarMemory: M }, doc, (id: string) => (id === 'msgInput' ? input : null), { rulesStaleAsk: () => { asks.push(1); log.push('ask'); return Promise.resolve({ ok: true }); } }); // eslint-disable-line @typescript-eslint/no-explicit-any
        return { s: Object.assign(s, { mk, asks, ui }), doc, agents, armed, log, input };
      };
      M.init({ ...BASE });
      const w = world(); const A = w.agents.get('A'); const btns = (): string[] => (A.chat.staleEl ? A.chat.staleEl.children.filter((c: FN) => c.tag === 'button').map((c: FN) => c.textContent) : []);
      w.s.staleShow({ agentId: 'A', kind: 'changed' });
      eq(A.chat.el.children.length, 1, 'a push puts one note in the chat'); eq(btns(), ['Add the updated rules to my next message', 'Dismiss'], 'asking: Add and Dismiss');
      w.s.staleShow({ agentId: 'A', kind: 'changed' }); eq(A.chat.el.children.length, 1, 'a second push replaces it, never a second note');
      // Add arms; a second change repaints an asking note and the arming goes with it (the Updated rules must not go against a note that asks again)
      A.chat.staleEl.children[1].click();
      ok(w.armed.has('A') && btns().join() === 'Do not add', 'Add arms the chat'); ok(w.log.includes('refresh:A:armed'), 'and refreshes the composer line for the Updated rules');
      w.log.length = 0;
      w.s.staleShow({ agentId: 'A', kind: 'changed' });
      ok(!w.armed.has('A'), 'a note that asks again is not armed'); eq(btns(), ['Add the updated rules to my next message', 'Dismiss'], 'asking again'); ok(w.log.includes('refresh:A:plain'), 'the composer line is refreshed without the Updated rules');
      // Dismiss removes the note, clears the arming and refreshes
      w.armed.add('A'); w.log.length = 0;
      A.chat.staleEl.children[2].focus(); A.chat.staleEl.children[2].click();
      eq(A.chat.el.children.length, 0, 'Dismiss removes the note'); ok(!w.armed.has('A'), 'Dismiss clears the arming'); ok(w.log.includes('refresh:A:plain'), 'and refreshes the line'); ok(w.doc.activeElement === w.input, 'focus goes to the message box');
      // none removes the note and the arming
      w.s.staleShow({ agentId: 'A', kind: 'moved', from: 'Personal', to: 'Client A' }); w.armed.add('A');
      w.s.staleShow({ agentId: 'A', kind: 'none' });
      eq(A.chat.el.children.length, 0, 'none removes the note'); ok(!w.armed.has('A'), 'none clears the arming');
      // a replacement note keeps keyboard focus on its first button
      w.s.staleShow({ agentId: 'A', kind: 'changed' }); A.chat.staleEl.children[1].focus();
      w.s.staleShow({ agentId: 'A', kind: 'moved', from: 'Personal', to: 'Client A' });
      ok(w.doc.activeElement === A.chat.staleEl.children[1] && (w.doc.activeElement as FN).textContent === 'Add the updated rules to my next message', 'focus stays on the first button of the replacement note');
      w.s.staleShow({ agentId: 'A', kind: 'none' });
      // a chat that is not live gets no note
      A.live = false; w.s.staleShow({ agentId: 'A', kind: 'changed' }); eq(A.chat.el.children.length, 0, 'a chat that is not live gets no note'); A.live = true;
      // a `changed` and then a `none` for a chat the window does not know yet: main already cleared it, so the note must not be shown when the list arrives
      w.s.staleShow({ agentId: 'C', kind: 'changed' }); ok(w.s.stalePending.has('C'), 'kept while unknown');
      w.s.staleShow({ agentId: 'C', kind: 'none' }); ok(!w.s.stalePending.has('C'), 'a later none drops the kept push');
      w.s.mk('C'); w.s.staleFlush(); eq(w.agents.get('C').chat.el.children.length, 0, 'a note main already cleared is not shown when the chat becomes known');
      w.s.staleShow({ agentId: 'D', kind: 'renamed', from: 'Personal', to: 'Client A' }); w.s.mk('D'); w.s.staleFlush();
      eq(w.agents.get('D').chat.el.children.length, 1, 'a push kept for an unknown chat is shown once the chat is known');
      eq(w.agents.get('D').chat.el.children[0].children[0].textContent, 'This chat got the rules of Personal; that floor is now called Client A.', 'the rename note says the floor was renamed');
      // startup: a push for a chat the window does not know yet is kept; the ask comes after the list
      w.s.staleShow({ agentId: 'B', kind: 'changed' }); ok(w.s.stalePending.has('B'), 'a push for an unknown chat is kept');
      w.log.length = 0; w.s.mk('B'); w.s.staleStart(); await new Promise((r) => setTimeout(r, 5));
      eq(w.agents.get('B').chat.el.children.length, 1, 'once the chat is known its note is shown'); ok(!w.s.stalePending.has('B'), 'and no longer pending'); eq(w.s.asks.length, 1, 'the ask goes to main once the list is there');
      ok(/agentsListed=true;if\(window\.DurbarMemory\)staleStart\(\)/.test(SRC.app), 'the ask is made after the agent list loaded, not before');
      ok(!/bridge\.onRulesStale\(v=>staleShow\(v\)\);if\(bridge\.rulesStaleAsk\)/.test(SRC.app), 'and not at subscription time');
      M.init({ ...BASE });
    }
    ok(SRC.app.includes("  staleClear(chat);\n  if(v.kind==='none')"), 'T018: a push replaces the chat\'s note first');
    // spec 114 T015 (R3): the open text is capped and scrolls inside itself, so the message box stays in the window
    ok(/\.mem-note-text\{[^}]*max-height:min\(24vh,200px\);overflow:auto/.test(SRC.styles), 'the open text is capped in height and scrolls');
    // PART_ORDER here is the one of src/shared/rulesframe.ts
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const frame = require(path.join(ROOT, 'dist', 'shared', 'rulesframe.js')) as { PART_ORDER: readonly string[] };
    eq(M.PART_ORDER, [...frame.PART_ORDER], 'the window\'s PART_ORDER equals src/shared/rulesframe.ts');
    // the words of main's refusal are the ones the line says
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fmod = require(path.join(ROOT, 'dist', 'main', 'firstmessage.js')) as { RULES_CHANGED_ERROR: string };
    eq(fmod.RULES_CHANGED_ERROR, SAID, 'main\'s rulesChanged words are the sentence of FR-024');
  }
  // a path with markup is text, never HTML
  r = await run({ on: false, path: '~/<img src=x onerror=y>', state: 'off', keepInGit: false }, null, null);
  ok(!r.html().includes('<img'), 'the path is set as text');
  console.log(`test-memory-ui${mutant ? ' [mutant ' + mutant + ']' : ''}: ${checks} checks passed`);
})().catch((e) => { console.error(e instanceof Error ? e.message.slice(0, 400) : 'failed'); process.exit(1); });
