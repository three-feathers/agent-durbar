/**
 * Spec 114 T041 (FR-051): a title Durbar takes from the agent app never shows the rules frame (`src/shared/vendortitle.ts`). The pure helper (the real
 * frame shape from the Mac run, cut short anywhere, all four part names, the person's words kept, lookalikes and a mention in the middle left alone, empty
 * after the strip), the Copilot event mapper (no title event, so the folder name shows), the three history readers, and that every entry goes through the helper
 * (wiring). `npm run test:vendortitle`. No Electron, no agent, no credits. Timing uses a large input and a wide limit.
 *
 * Mutants: `VTITLE_MUTANT=<name>` rewrites one anchor (exactly once, else exit 99) in a copy of a COMPILED module next to it (removed at exit) and the file
 * runs again: it must fail in the section named in MUTANTS.
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { tmpDir } from './test-tmp';
import { generalOpen, floorOpen, updatedOpen, rulesClose, FRAME_HEAD } from '../src/shared/rulesframe';
import { noteOpen, noteClose } from '../src/shared/memorynote';
import type { vendorTitle as VT } from '../src/shared/vendortitle';
import { EventMapper } from '../src/adapters/map';
import type { RawEvent } from '../src/adapters/map';
import { parseSessionHead } from '../src/adapters/claudeHistory';
import { codexPreviousSessions } from '../src/adapters/codexHistory';
import { previousSessionsFor } from '../src/adapters/history';
void (0 as unknown as typeof VT);

const COMPILED = path.join(__dirname, '..', 'src');
const MUTANTS: Record<string, { mod: string; from: string; to: string; section: string }> = {
  titleNotStripped: { mod: 'shared/vendortitle', from: 'return stripped ? t : raw;', to: 'return raw;', section: 'helper' },
  claudeSummaryNotStripped: { mod: 'adapters/claudeHistory', from: 'named = (0, vendortitle_1.vendorTitle)(o.summary);', to: 'named = o.summary;', section: 'history' },
  afterLoopCheckRemoved: { mod: 'shared/vendortitle', from: 'if (isCutOpening(t) !== undefined || openingAt(t) !== undefined)', to: 'if (false)', section: 'helper' },
  ellipsisNotCut: { mod: 'shared/vendortitle', from: 'const t = trimMarks(raw);', to: 'const t = raw;', section: 'helper' },
  noEarlyReturn: { mod: 'shared/vendortitle', from: "if (raw.length > CUT_CAP || (raw !== '' && raw[0] !== '['))\n        return undefined;\n    const t = trimMarks(raw);", to: "const t = raw.replace(/(?:\\u2026|\\.|\\s)+$/u, '');", section: 'timing' }, // back to the old quadratic regex, no early return
  nameReadNotStripped: { mod: 'adapters/copilot', from: 'cleanSessionTitle)((0, vendortitle_1.vendorTitle)(r?.name))', to: 'cleanSessionTitle)(r?.name)', section: 'copilotname' },
  simCopyAnyClose: { mod: 'src:sim', from: "const c = '[End of ' + m[1].toLowerCase() + ' ' + m[2] + ']';", to: "const c = '[End of';", section: 'parity' }, // rewrites the simulator's text in memory
  noFolderFallback: { mod: 'adapters/map', from: "return title ? this.emit({ type: 'title', title }) : undefined;", to: "return this.emit({ type: 'title', title: title ?? '' });", section: 'mapper' },
};
const mutantName = process.env.VTITLE_MUTANT || '';
const made: string[] = [];
function load(mod: string): any { // eslint-disable-line @typescript-eslint/no-explicit-any
  const file = path.join(COMPILED, mod + '.js');
  const m = MUTANTS[mutantName];
  if (!m || m.mod !== mod) return require(file); // eslint-disable-line @typescript-eslint/no-var-requires
  const src = fs.readFileSync(file, 'utf8');
  if (src.split(m.from).length !== 2) { console.error('MUTATION DID NOT APPLY: ' + mutantName); process.exit(99); }
  const copy = file.replace(/\.js$/, '.mut.js');
  fs.writeFileSync(copy, src.replace(m.from, m.to));
  made.push(copy);
  return require(copy); // eslint-disable-line @typescript-eslint/no-var-requires
}
process.on('exit', () => { for (const f of made) try { fs.unlinkSync(f); } catch { /* gone */ } });
const vendorTitle: typeof VT = load('shared/vendortitle').vendorTitle;
const { parseSessionHead: parseHead } = load('adapters/claudeHistory') as { parseSessionHead: typeof parseSessionHead };
const { EventMapper: Mapper } = load('adapters/map') as { EventMapper: typeof EventMapper };
const section = (name: string, f: () => void): void => { try { f(); } catch (e) { console.error('FAIL in section ' + name + ': ' + (e as Error).message); process.exit(1); } };

const N = '1a2b3c4d5e6f7a8b';
const frame = (open: string, kind: 'general' | 'floor' | 'updated'): string => `${open}\nAnswer briefly.\n${rulesClose(kind, N)}`;
const GENERAL = frame(generalOpen(N), 'general');
const note = `${noteOpen(N)}\nMemory folder: /example.invalid/brain\n${noteClose(N)}`;
const oneLine = (s: string): string => s.replace(/\s+/g, ' ');

section('timing', () => {
  // a vendor title can be a whole first prompt (up to 256 KB, here 4 MB): a run of marks in the middle or at the end costs nothing. The smallest first, so a slow mutant fails fast.
  const runs: Array<[string, string]> = [[' ', 'spaces'], ['.', 'dots'], ['\u2026', 'ellipses'], [' .\u2026', 'a mix']];
  for (const size of [40000, 4000000]) {
    for (const [unit, label] of runs) {
      const run = unit.repeat(Math.ceil(size / unit.length));
      const cases: Array<[string, string]> = [['in the middle', 'Fix ' + run + ' the login bug'], ['at the end', 'Fix the login bug' + run], ['after a bracket', '[' + run + 'x'], ['after a frame start', '[General rules ' + run + 'x'], ['the start of a frame', '[General rules ' + N.slice(0, 5) + run],
        ['after a whole frame', GENERAL + '\n\n' + run + 'Say hi'], ['all marks', run]];
      for (const [where, t] of cases) {
        const t0 = Date.now(); vendorTitle(t); const ms = Date.now() - t0;
        assert.ok(ms < 1000, `${size} ${label} ${where}: ${ms} ms`);
      }
    }
  }
});

section('helper', () => {
  // the real shape: Copilot names the chat after the whole first message; the title is the opening, cut by the vendor (anywhere), or the frame joined on one line
  const open = generalOpen(N);
  assert.strictEqual(open.slice(0, 40), `[General rules ${N} from Agent Durbar.`.slice(0, 40));
  for (let i = 1; i <= open.length; i += 7) assert.strictEqual(vendorTitle(open.slice(0, i)), '', `a title cut at ${i} characters is only the start of a frame`);
  assert.strictEqual(vendorTitle(open), '');
  assert.strictEqual(vendorTitle(open.slice(0, 120)), '');
  assert.strictEqual(vendorTitle(`[General rules ${N} from Agent Durbar.`), '');
  assert.strictEqual(vendorTitle('[General rules 1a2b'), '', 'cut inside the code');
  assert.strictEqual(vendorTitle('['), '');
  assert.strictEqual(vendorTitle('[Gen'), '');
  // each part name
  assert.strictEqual(vendorTitle(floorOpen(N, 'Client A').slice(0, 100)), '');
  assert.strictEqual(vendorTitle(updatedOpen(N).slice(0, 100)), '');
  assert.strictEqual(vendorTitle(noteOpen(N).slice(0, 100)), '');
  assert.strictEqual(vendorTitle(frame(floorOpen(N, 'Client A'), 'floor')), '');
  assert.strictEqual(vendorTitle(frame(updatedOpen(N), 'updated')), '');
  assert.strictEqual(vendorTitle(note), '');
  // a whole frame and then the person's words (line breaks kept, or the vendor joined the lines): the words stay
  assert.strictEqual(vendorTitle(GENERAL + '\n\nSay hi in five words.'), 'Say hi in five words.');
  assert.strictEqual(vendorTitle(oneLine(GENERAL + '\n\nSay hi in five words.')), 'Say hi in five words.');
  assert.strictEqual(vendorTitle(GENERAL + '\n\n' + note + '\n\nFix the login bug'), 'Fix the login bug');
  assert.strictEqual(vendorTitle('  ' + GENERAL + '\nFix it'), 'Fix it');
  // a whole frame, then a second frame the vendor cut: nothing is left
  assert.strictEqual(vendorTitle(GENERAL + '\n\n[Memory note 1a2b'), '');
  assert.strictEqual(vendorTitle(GENERAL + '\n\n' + noteOpen(N).slice(0, 60)), '');
  assert.strictEqual(vendorTitle(GENERAL + '\n\n' + noteOpen(N)), '');
  // a title cut with an ellipsis, or a space, still shows no frame
  for (const t of [`[General rules ${N.slice(0, 7)}\u2026`, `[General rules ${N.slice(0, 7)}...`, `${generalOpen(N).slice(0, 40)}\u2026`, `[General rules ${N} from Agent Du\u2026`, `[General rules ${N} from Agent Durbar...`, '[General rules ', '[Floor rules 1a2b ', '[Memory\u2026', `[General rules ${N.slice(0, 7)}..`, `[General rules ${N.slice(0, 7)}....`, `[General rules ${N.slice(0, 7)} \u2026 .`, `${GENERAL}\n\n[Memory note 1a2b\u2026`]) assert.strictEqual(vendorTitle(t), '', `cut with a mark: ${t.slice(0, 40)}`);
  for (const t of ['\u2026', '...', 'Fix it\u2026', 'Fix [General rules...']) assert.strictEqual(vendorTitle(t), t, `an ellipsis alone is not a frame: ${t}`);
  // nine frames: the ninth never shows, whole or cut
  const nine = Array.from({ length: 9 }, () => GENERAL).join('\n\n');
  assert.strictEqual(vendorTitle(nine), '');
  assert.strictEqual(vendorTitle(nine + '\n\nSay hi'), '');
  assert.strictEqual(vendorTitle(Array.from({ length: 8 }, () => GENERAL).join('\n\n') + '\n\nSay hi'), 'Say hi');
  // a closing line with another code or another part does not close it: nothing of the person's is there
  assert.strictEqual(vendorTitle(generalOpen(N) + '\nbody\n' + rulesClose('general', 'f'.repeat(16)) + ' hi'), '');
  assert.strictEqual(vendorTitle(generalOpen(N) + '\nbody\n' + rulesClose('floor', N) + ' hi'), '');
  // left as they are: a mention in the middle, a lookalike, no frame, other types
  for (const t of ['Fix the General rules page', 'Update [General rules] docs', `Say [General rules ${N} from Agent Durbar. in the middle`, `see ${GENERAL}`,
    '［General rules ' + N + ' from Agent Durbar.', `[Gen​eral rules ${N} from Agent Durbar. x`, `[General rules ${N.toUpperCase()} from Agent Durbar. x`,
    `[General rules ${N.slice(0, 15)}`.replace(/$/, ' from Agent Durbar. x'), '[Other rules ' + N + ' from Agent Durbar. x', '[1] Fix', 'Hello', 'Say hi in five words.']) {
    assert.strictEqual(vendorTitle(t), t, `unchanged: ${t.slice(0, 40)}`);
  }
  assert.strictEqual(vendorTitle(undefined), ''); assert.strictEqual(vendorTitle(5), ''); assert.strictEqual(vendorTitle(''), '');
  // every part name is covered by the opening line pattern of FR-051
  for (const k of ['general', 'floor', 'memory', 'updated'] as const) assert.ok(vendorTitle(`[${FRAME_HEAD[k]} ${N} from Agent Durbar.`) === '', k);
  // large input, wide limit
  const big = generalOpen(N) + '\n' + 'x'.repeat(200000) + '\n' + rulesClose('general', N) + ' ok';
  const t0 = Date.now(); assert.strictEqual(vendorTitle(big), 'ok'); assert.strictEqual(vendorTitle('[General rules ' + 'a'.repeat(150)), '', 'a short cut inside the code'); assert.strictEqual(vendorTitle('[General rules ' + 'a'.repeat(200000)).length, 200015, 'a title over the cut-check cap is not the start of a frame'); assert.ok(Date.now() - t0 < 1000, 'large titles are quick');
});

section('mapper', () => {
  const run = (title: unknown, agentId?: string): unknown[] => { const out: unknown[] = []; const m = new Mapper((b) => out.push(b)); m.map({ type: 'session.title_changed', data: { title }, ...(agentId ? { agentId } : {}) } as RawEvent); return out; };
  assert.deepStrictEqual(run(generalOpen(N).slice(0, 120)), [], 'a title that is only a frame start gives no title event (the folder name shows)');
  assert.deepStrictEqual(run(GENERAL), []);
  assert.deepStrictEqual(run(GENERAL + '\n\nSay hi'), [{ type: 'title', title: 'Say hi' }]);
  assert.deepStrictEqual(run('Fix the login bug'), [{ type: 'title', title: 'Fix the login bug' }]);
  assert.deepStrictEqual(run('Fix the General rules page'), [{ type: 'title', title: 'Fix the General rules page' }]);
});

section('history', () => {
  // Claude: the first prompt is the title (a cut frame leaves "Untitled session" later, never the frame)
  const user = (text: string): string => JSON.stringify({ type: 'user', cwd: '/example.invalid/a', message: { role: 'user', content: text } });
  assert.strictEqual(parseSessionHead(user(generalOpen(N).slice(0, 120))).title, undefined);
  assert.strictEqual(parseSessionHead(user(GENERAL + '\n\nSay hi')).title, 'Say hi');
  assert.strictEqual(parseSessionHead(user('Fix the login bug')).title, 'Fix the login bug');
  // a `summary` line is the runtime's title (stripped); a `custom-title` line is the person's name (as it is)
  const sum = (s: string): string => JSON.stringify({ type: 'summary', summary: s });
  const named = (s: string): string => JSON.stringify({ type: 'custom-title', customTitle: s });
  assert.strictEqual(parseHead([sum(GENERAL + '\n\nSay hi'), user('Fix the login bug')].join('\n')).title, 'Say hi');
  assert.strictEqual(parseHead([sum(generalOpen(N).slice(0, 120)), user('Fix the login bug')].join('\n')).title, 'Fix the login bug');
  assert.strictEqual(parseHead([named('My own name'), user('Fix it')].join('\n')).title, 'My own name');
  // Codex: preview
  const thread = (preview: string): unknown[] => [{ id: '0198a0a0-1111-7222-8333-444455556666', cwd: '/example.invalid/a', preview, updatedAt: 1000, createdAt: 900 }];
  assert.strictEqual(codexPreviousSessions(thread(generalOpen(N).slice(0, 120)), '/example.invalid/a')[0].title, 'Untitled session');
  assert.strictEqual(codexPreviousSessions(thread(GENERAL + '\n\nSay hi'), '/example.invalid/a')[0].title, 'Say hi');
  // Copilot: summary and name; a name the person typed with no frame is as typed
  const meta = (extra: Record<string, unknown>) => [{ sessionId: 's1', startTime: new Date(1000), modifiedTime: new Date(2000), isRemote: false, context: { workingDirectory: '/example.invalid/a' }, ...extra }];
  assert.strictEqual(previousSessionsFor(meta({ summary: generalOpen(N).slice(0, 120) }) as never, '/example.invalid/a')[0].title, 'Untitled session');
  assert.strictEqual(previousSessionsFor(meta({ summary: generalOpen(N).slice(0, 120), name: GENERAL.slice(0, 100) }) as never, '/example.invalid/a')[0].title, 'Untitled session');
  assert.strictEqual(previousSessionsFor(meta({ summary: GENERAL + '\n\nSay hi' }) as never, '/example.invalid/a')[0].title, 'Say hi');
  assert.strictEqual(previousSessionsFor(meta({ summary: generalOpen(N), name: 'My own name' }) as never, '/example.invalid/a')[0].title, 'My own name');
});

const copilotDone = ((): Promise<void> => {
  // Copilot's own name, read after a resume (copilot.ts askTitle), through the fake SDK client; the mutant is put in the module cache under the real path
  const copilotFile = require.resolve(path.join(COMPILED, 'adapters/copilot.js')); // eslint-disable-line @typescript-eslint/no-var-requires
  const copilotMod = load('adapters/copilot');
  require.cache[copilotFile] = { id: copilotFile, filename: copilotFile, loaded: true, exports: copilotMod } as unknown as NodeJS.Module;
  const fakes = require(path.join(__dirname, 'fakes', 'copilot-sdk.js')); // eslint-disable-line @typescript-eslint/no-var-requires
  const dir = tmpDir('durbar-vtitle-'); // removed at exit
  const ask = async (name: string, id: string): Promise<string[]> => {
    const fake = new fakes.FakeClient(); fake.nameAnswer = name;
    const ad = new fakes.TestAdapter(fake); const titles: string[] = [];
    ad.onEvent((e: { type: string; title?: string }) => { if (e.type === 'title' && e.title) titles.push(e.title); });
    await ad.start({ workspace: dir, model: 'auto', resumeSessionId: id });
    await new Promise((r) => setTimeout(r, 20));
    return titles;
  };
  return (async () => {
    assert.deepStrictEqual(await ask(generalOpen(N).slice(0, 120), 'old-1'), [], 'a name that is only a frame start gives no title (folder name)');
    assert.deepStrictEqual(await ask(GENERAL + '\n\nSay hi', 'old-2'), ['Say hi']);
    assert.deepStrictEqual(await ask('Review PR 121', 'old-3'), ['Review PR 121']);
  })().catch((e) => { console.error('FAIL in section copilotname: ' + (e as Error).message); process.exit(1); });
})();

section('parity', () => {
  // the simulator's copy (src/renderer/sim.ts) and the helper give the same answer on the same fixtures
  let sim = fs.readFileSync(path.join(__dirname, '..', '..', 'src/renderer/sim.ts'), 'utf8');
  const sm = MUTANTS[mutantName];
  if (sm && sm.mod === 'src:sim') { if (sim.split(sm.from).length !== 2) { console.error('MUTATION DID NOT APPLY: ' + mutantName); process.exit(99); } sim = sim.replace(sm.from, sm.to); }
  const m = /const simVendorTitle = (\(raw: string\): string => \{[^\n]*\});/.exec(sim);
  assert.ok(m, 'the simulator keeps its copy in one line');
  const simVT = new Function('return ' + m![1].replace(/: (?:string|boolean)\b/g, '').replace(/\/\*[\s\S]*$/, '').replace(/;\s*$/, ''))() as (s: string) => string; // eslint-disable-line no-new-func
  const OTHER = 'f'.repeat(16);
  const fixtures = [`[General rules ${N.slice(0, 7)}..`, `[General rules ${N.slice(0, 7)}....`, `[General rules ${N.slice(0, 7)} \u2026 .`, ' '.repeat(500) + 'x', '[' + '.'.repeat(300),`[General rules ${N.slice(0, 7)}\u2026`, `[General rules ${N.slice(0, 7)}...`, `[General rules ${N} from Agent Du\u2026`, `[General rules ${N} from Agent Durbar...`, '[General rules ', GENERAL + '\n\n[Memory note 1a2b\u2026', '\u2026', 'Fix it...', Array.from({ length: 9 }, () => GENERAL).join('\n\n') + ' hi', GENERAL, GENERAL + '\n\nSay hi', frame(floorOpen(N, 'Client A'), 'floor') + ' Fix it', generalOpen(N), generalOpen(N).slice(0, 120), `[General rules ${N.slice(0, 15)} from Agent Durbar. x`, `[General rules ${N.toUpperCase()} from Agent Durbar. x`,
    generalOpen(N) + '\nbody\n' + rulesClose('general', OTHER) + ' hi', generalOpen(N) + '\nbody\n' + rulesClose('floor', N) + ' hi', GENERAL + '\n\n' + noteOpen(N), GENERAL + '\n\n' + note + '\n\nFix it', 'Fix the General rules page', 'Hello'];
  for (const f of fixtures) assert.strictEqual(simVT(f), vendorTitle(f), `the simulator's copy agrees on: ${f.slice(0, 50)}`);
});

section('wiring', () => {
  const root = path.join(__dirname, '..', '..');
  const src = (f: string): string => fs.readFileSync(path.join(root, f), 'utf8');
  const entries: Array<[string, RegExp]> = [
    ['src/adapters/map.ts', /cleanSessionTitle\(vendorTitle\(d\.title\)\)/], // Copilot session.title_changed (agent list row, chat header, brain panel title, composer placeholder, reply label)
    ['src/adapters/copilot.ts', /cleanSessionTitle\(vendorTitle\(r\?\.name\)\)/], // Copilot's own name read after a resume
    ['src/adapters/history.ts', /vendorTitle\(m\.name\)[\s\S]*vendorTitle\(userMessageText\(m\.summary\)\)/], // Previous sessions (Copilot)
    ['src/adapters/claudeHistory.ts', /vendorTitle\(userMessageText\(typedPrompt\(o\)\)\)/], // Previous sessions (Claude)
    ['src/adapters/codexHistory.ts', /vendorTitle\(userMessageText\(t\.preview\)\)/], // Previous sessions (Codex)
  ];
  for (const [f, re] of entries) { const s = src(f); assert.ok(re.test(s), `${f} takes the vendor title through vendorTitle`); assert.ok(/from '\.\.\/shared\/vendortitle'/.test(s), `${f} imports the helper`); }
  // a person's own name (spec 059) is not touched: the live Claude title and Codex thread name do not go through it
  for (const f of ['src/adapters/claude.ts', 'src/adapters/codex.ts']) assert.ok(!/vendorTitle/.test(src(f)), `${f}: the person's own name is never touched`);
  // adapter-neutral: nothing of Copilot in the helper
  assert.ok(!/copilot/i.test(src('src/shared/vendortitle.ts').replace(/\/\*[\s\S]*?\*\//, '')), 'no adapter types in the helper');
  // the simulator's copy of the rule lists every part name
  const sim = src('src/renderer/sim.ts');
  for (const k of ['general', 'floor', 'memory', 'updated'] as const) assert.ok(sim.includes(FRAME_HEAD[k]), `the simulator's copy names ${FRAME_HEAD[k]}`);
  assert.ok(/simtitles/.test(src('src/renderer/app.js')) && /'frame'/.test(src('src/renderer/app.js')), 'the page address simtitles=frame reaches the simulator');
});

void copilotDone.then(() => {
if (!mutantName && process.argv[1] === __filename) {
  for (const name of Object.keys(MUTANTS)) {
    const r = spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { VTITLE_MUTANT: name }), encoding: 'utf8', timeout: 120000 });
    assert.ok(r.status !== 0 && r.status !== 99, `mutant ${name} must fail (exit ${r.status})`);
    assert.ok((r.stderr || '').includes('FAIL in section ' + MUTANTS[name].section), `mutant ${name} must fail in ${MUTANTS[name].section}: ${(r.stderr || '').slice(0, 200)}`);
  }
  console.log('vendortitle OK');
}
});
