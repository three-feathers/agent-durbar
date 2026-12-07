/** Spec 114 T007, T008 (FR-003, FR-010, FR-011, FR-012): the pure part of `src/renderer/rules.js` (the live count, the control's name, the preview order) and the
 *  places that must name it (Settings above Floors, the floor row, the delete sentence). No Electron, no credits. `npm run test:rules-words`.
 *  `RULES_WORDS_MUTANT=<name>` rewrites the source in memory so a mutant must fail at its own labelled assert (see MUTANTS). */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import { TEXT_LIMITS } from '../src/shared/instructiontext';

const ROOT = path.join(__dirname, '..', '..');
let EOL = '\n'; // the checkout's line ends: the loop at the end runs every check on an LF and on a CRLF copy, as Windows checks files out (finding 1 of the review of PR 2288)
/** the file as the checkout holds it (EOL), then read back as LF: the anchors below hold `\n` */
const raw = (f: string): string => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n?/g, '\n').replace(/\n/g, EOL);
const read = (f: string): string => raw(f).replace(/\r\n?/g, '\n');
// [file, anchor (found exactly once), replacement]
const MUTANTS: Record<string, [string, string, string]> = {
  limitDrift: ['src/renderer/rules.js', 'const LIMITS={chars:4000,lines:80};', 'const LIMITS={chars:4000,lines:100};'],
  orderSwapped: ['src/renderer/rules.js', "    if(g)out.push({title:'General rules',text:g});\n", ''],
  labelState: ['src/renderer/rules.js', "(set?'set':'none')", "'none'"],
  htmlText: ['src/renderer/rules.js', "const view=el('pre','rl-view',text||WORDS.none);", "const view=el('pre','rl-view');view.innerHTML=text||WORDS.none;"],
  belowFloors: ['src/renderer/screens.js', '${schedSec}${rulesSec}${floorsSec}', '${schedSec}${floorsSec}${rulesSec}'],
  noRowControl: ['src/renderer/app.js', '        ${rulesBtn(f)}\n', ''],
  noDeleteSentence: ['src/renderer/rules.js', "delSure:' Its rules are deleted too.',", "delSure:'',"],
  noHedge: ['src/renderer/rules.js', "(ST?'':WORDS.delMaybe)", "''"],
};
const mutant = process.env.RULES_WORDS_MUTANT || '';
if (mutant && !MUTANTS[mutant]) throw new Error('unknown mutant ' + mutant);
const src = (f: string): string => {
  let t = read(f);
  if (mutant && MUTANTS[mutant][0] === f) { const [, a, b] = MUTANTS[mutant]; assert.strictEqual(t.split(a).length - 1, 1, `mutant ${mutant}: anchor found once`); t = t.replace(a, () => b); }
  return t;
};
let n = 0;
const ok = (c: unknown, m: string): void => { n++; assert.ok(c, m); };
/** values from the page's context have another Object prototype: compare as JSON */
const eq = <T>(a: T, b: T, m: string): void => { n++; assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m); };

for (const eol of ['\n', '\r\n']) {
  EOL = eol;
  const mod: { exports: any } = { exports: {} };
  const pageDoc: any = {};
  vm.runInNewContext(src('src/renderer/rules.js'), { module: mod, self: {}, document: pageDoc, window: {} });
  const R = mod.exports;

  // the limits are the shared ones (limits)
  eq([R.LIMITS.chars, R.LIMITS.lines], [TEXT_LIMITS.own.chars, TEXT_LIMITS.own.lines], 'limits: the editor shows the shared limits');
  // the live count in words (count)
  eq(R.countLine('').text, 'Empty: no rules. 0 of 4,000 characters, 0 of 80 lines.', 'count: empty');
  eq(R.countLine('a\nb\nc').text, '5 of 4,000 characters, 3 of 80 lines', 'count: numbers of both');
  ok(R.countLine('x'.repeat(4001)).over && /Too long/.test(R.countLine('x'.repeat(4001)).text), 'count: over the characters says so in words');
  ok(R.countLine('x\n'.repeat(81)).over, 'count: over the lines');
  ok(!R.countLine('x'.repeat(4000)).over, 'count: the limit itself is fine');
  eq(R.countLine('\u{1F600}'.repeat(3)).text.slice(0, 1), '3', 'count: code points, not UTF-16 units');
  // the control's name (label)
  eq(R.rulesLabel('Client A', true), 'Rules of Client A: set', 'label: set');
  eq(R.rulesLabel('Client A', false), 'Rules of Client A: none', 'label: none');
  // the preview: the two texts in order, general first (preview)
  const st = { general: { text: 'G' }, floors: [{ floor: 'f1', text: 'F' }] };
  eq(R.previewParts(st, 'f1', 'Client A').map((p: any) => p.text), ['G', 'F'], 'preview: general then floor');
  eq(R.previewParts(st, 'f2', 'Client B').map((p: any) => p.text), ['G'], 'preview: a floor without rules adds nothing');
  eq(R.previewParts({ general: { text: '' }, floors: [] }, 'f1', 'x').length, 1, 'preview: never an empty list');
  // source: rules are shown with textContent only, never as HTML (text)
  ok(!/innerHTML/.test(src('src/renderer/rules.js')), 'text: rules.js never sets innerHTML');
  // Settings: the section is above Floors and painted by rules.js (settings)
  ok(src('src/renderer/screens.js').includes('${schedSec}${rulesSec}${floorsSec}'), 'settings: General rules sits just above Floors');
  ok(/<h3 id="rlH"[^>]*>General rules<\/h3>/.test(src('src/renderer/screens.js')), 'settings: the heading the Settings list picks up');
  // the floor row and the delete sentence (row, delete)
  ok(src('src/renderer/app.js').includes('        ${rulesBtn(f)}\n'), 'row: floorsBodyHTML has the Rules… control');
  ok(/rules\.js/.test(read('scripts/copy-assets.js')) && /rules\.js/.test(read('src/renderer/index.html')), 'wired: copy-assets and index.html name rules.js');
  ok(EOL === '\n' || raw('src/renderer/app.js').includes('\r\n'), 'eol: the CRLF copy really has CRLF line ends');
  // the editor hint is the one sentence of WORDS.floorNote (FR-012), and the delete sentence follows what loaded (Q1)
  {
    // the line is built by mount(): a stub document, a section box, and the id the page looks for
    const mk = (): any => { const e: any = { id: '', className: '', kids: [] as any[], textContent: '', setAttribute() {}, classList: { add() {} }, appendChild(k: any) { e.kids.push(k); return k; }, append(...ks: any[]) { e.kids.push(...ks); }, querySelector() { return null; }, contains() { return false; } }; return e; };
    const doc = pageDoc; doc.createElement = mk; doc.activeElement = null;
    const box = mk(); box.ownerDocument = doc;
    R.init({ bridge: { rulesGet: () => new Promise(() => {}), rulesPut: () => new Promise(() => {}) } });
    R.mount(box);
    const more = box.kids.find((k: any) => k.id === 'rlMore');
    ok(!!more && more.textContent === R.WORDS.more, 'mount: the section holds the rlMore line with the More words (FR-031, FR-042)');
    { const pc = box.kids.find((k: any) => k.id === 'rlPerChat'); ok(!!pc && pc.textContent === R.WORDS.perChat && /Send rules/.test(R.WORDS.perChat) && /that chat/.test(R.WORDS.perChat), 'mount: one line names the per-chat Send rules switch (spec 114 FR-023, T019)'); }
  }
  ok(/instruction files/.test(R.WORDS.more) && /disagree/.test(R.WORDS.more) && /not a guarantee/.test(R.WORDS.more), 'words: the Settings note says the folder\'s own files may disagree and that rules are not a guarantee (FR-031, FR-042)');
  ok(/instructions to the agent, not permissions/i.test(R.WORDS.floorNote) && /first typed message/.test(R.WORDS.floorNote) && !/Nothing is sent yet/.test(R.WORDS.floorNote), 'words: floorNote says instructions, not permissions, and that they go with the first typed message');
  ok(src('src/renderer/rules.js').includes("'Plain text. '+WORDS.floorNote"), 'words: the editor hint is WORDS.floorNote, not a copy');
  eq(R.deleteNote('f1'), ' Any rules it has are deleted too.', 'delete: rules not loaded: the sentence is hedged');
  ok(src('src/renderer/app.js').includes('window.DurbarRules.deleteNote(id)'), 'delete: the question asks rules.js for its sentence');
  ok(src('src/renderer/rules.js').includes("return floorSet(id)?WORDS.delSure:(ST?'':WORDS.delMaybe);") && R.WORDS.delSure === ' Its rules are deleted too.', 'delete: loaded rules of that floor: the plain sentence');
}
console.log(`test-rules-words${mutant ? ' [mutant ' + mutant + ']' : ''}: ${n} checks passed`);
