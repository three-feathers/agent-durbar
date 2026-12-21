/**
 * Spec 120 T561 (FR-448): the team brief is kept and sent as written, and every other sender of the person's text is unchanged.
 * `npm run test:brief-as-written`. No credits, no Electron, no network.
 *
 * `checkMember` and `checkTeamTemplate` (`src/shared/teamtemplate.ts`) no longer mask a brief with `maskOutgoing`: the brief is kept byte for byte
 * (line ends made LF), and the frame guard judges that text alone and joined with the role (`Role: <role>. <brief>`, what the agent gets).
 * Not changed here, pinned: `checkRulesText` (`src/shared/rules.ts`, spec 114) and `firstMessageChain` (`src/main/firstmessage.ts`) still mask
 * (whether FR-448 covers them is an owners' question, spec 120 `## Changes` 2026-12-21).
 *
 * Each assert has a name; each MUTANT below is a text replacement on a COMPILED module (written beside it as a temporary file) and must fail at
 * its own named assert, the first one that fails; an exception, a missing anchor or a mutant that does not apply fails this test. Token-like data
 * is built at run time.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import * as realTeam from '../src/shared/teamtemplate';
import * as realRules from '../src/shared/rules';
import * as realChain from '../src/main/firstmessage';

type Team = typeof realTeam;
type Rules = typeof realRules;
type Chain = typeof realChain;
interface Api { team: Team; rules: Rules; chain: Chain }

const TOKEN = 'ghp' + '_' + 'abcdefghijklmnopqrstuvwxyz0123456789';
const AKIA = 'AKIA' + 'ABCDEFGHIJKLMNOP';
const NAMED = '**secret**: ' + 'abcdefgh' + '12345678';
const MARKER = ' [Role brief written by the author of an imported template]';
const base = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ name: 'Ana', role: 'Reviewer', app: 'claude', ...over });
const briefOf = (r: unknown): unknown => (r as { ok: boolean; member?: { brief?: string } }).ok ? (r as { member: { brief?: string } }).member.brief : r;

/** the asserts, in order; each returns normally or throws an AssertionError whose message starts with its name */
const checks: [string, (a: Api) => void][] = [
  // a named secret in Markdown (maskTokenShapes alone left it; maskOutgoing masked it): kept as written
  ['briefNamedSecret', (a) => assert.strictEqual(briefOf(a.team.checkMember(base({ brief: NAMED }), 'own')), NAMED, 'briefNamedSecret')],
  // a token in an own brief, over two lines: kept byte for byte
  ['briefToken', (a) => {
    const t = 'Use this: ' + TOKEN + ' then stop.\nsecond line';
    assert.strictEqual(briefOf(a.team.checkMember(base({ brief: t }), 'own')), t, 'briefToken');
  }],
  // an imported brief (a file) with a key: kept as written too
  ['briefImported', (a) => assert.strictEqual(briefOf(a.team.checkMember(base({ brief: 'key ' + AKIA }), 'imported')), 'key ' + AKIA, 'briefImported')],
  // the template path (the store's): the brief of the copy is the one written, CRLF made LF
  ['briefTemplate', (a) => {
    const r = a.team.checkTeamTemplate({ name: 'Team', members: [base({ brief: 'one ' + TOKEN + '\r\ntwo' })] }, 'own');
    assert.strictEqual(r.ok ? r.template.members[0].brief : JSON.stringify(r), 'one ' + TOKEN + '\ntwo', 'briefTemplate');
  }],
  // the frame guard judges the text as written: a token before a forged marker has no leading span there (the mask's `[redacted]` made one)
  ['frameAsWritten', (a) => {
    const t = TOKEN + MARKER;
    assert.strictEqual(briefOf(a.team.checkMember(base({ brief: t }), 'own')), t, 'frameAsWritten');
  }],
  // the joined text `Role: <role>. <brief>` is the text as written too: the marker on the brief's second line
  ['joinedAsWritten', (a) => {
    const t = 'ok\n' + TOKEN + MARKER;
    assert.strictEqual(briefOf(a.team.checkMember(base({ brief: t }), 'own')), t, 'joinedAsWritten');
  }],
  // every other sender unchanged: a rules text is still masked (spec 114)
  ['rulesMasked', (a) => {
    const r = a.rules.checkRulesText('use ' + TOKEN + ' here', 'own');
    assert.ok(r.ok && r.text === 'use ' + TOKEN + ' here' && !r.masked.includes(TOKEN) && r.masked.includes('[redacted]') && r.changed, 'rulesMasked');
  }],
  // and the first-message chain still masks each part as one piece (spec 116 T009)
  ['chainMasked', (a) => {
    const c = a.chain.firstMessageChain([{ id: 'memory', open: (n) => `[open ${n}]`, body: 'use ' + TOKEN + ' here', close: (n) => `[close ${n}]` }], { nonce: () => 'a'.repeat(16) });
    assert.ok(c !== undefined && !c.text.includes(TOKEN) && c.text.includes('[redacted]') && c.text.startsWith('[open ' + 'a'.repeat(16) + ']'), 'chainMasked');
  }],
];

/** the name of the first assert that fails; an exception that is not an AssertionError is returned as `exception: ...` (never a kill) */
const firstFailure = (a: Api): string | undefined => {
  for (const [name, fn] of checks) {
    try { fn(a); } catch (e) {
      if (!(e instanceof assert.AssertionError)) return 'exception: ' + String((e as Error)?.message ?? e).slice(0, 80);
      return name;
    }
  }
  return undefined;
};

// the real modules: every assert passes (run once more without the catch for the message)
const real: Api = { team: realTeam, rules: realRules, chain: realChain };
for (const [, fn] of checks) fn(real);

// ---- mutants (compiled copies beside the real files) ----
const root = path.join(__dirname, '..', 'src');
const MASK = 'require("./redact").maskOutgoing';
type Where = 'team' | 'rules' | 'chain';
const FILES: Record<Where, string> = { team: path.join(root, 'shared', 'teamtemplate.js'), rules: path.join(root, 'shared', 'rules.js'), chain: path.join(root, 'main', 'firstmessage.js') };
const mutants: { name: string; where: Where; from: string; to: string; dies: string }[] = [
  { name: 'briefMaskedOutgoing', where: 'team', from: 'brief = lf;', to: `brief = ${MASK}(lf).text;`, dies: 'briefNamedSecret' },
  { name: 'briefMaskedShapes', where: 'team', from: 'brief = lf;', to: 'brief = require("./redact").maskTokenShapes(lf, "[redacted]");', dies: 'briefToken' },
  { name: 'briefMaskedImported', where: 'team', from: 'brief = lf;', to: `brief = imported ? ${MASK}(lf).text : lf;`, dies: 'briefImported' },
  { name: 'briefMaskedInTemplate', where: 'team', from: 'members: results.map((r) => r.member)', to: `members: results.map((r) => (r.member.brief === undefined ? r.member : { ...r.member, brief: ${MASK}(r.member.brief).text }))`, dies: 'briefTemplate' },
  { name: 'briefFrameOnMasked', where: 'team', from: '(`${at}, brief`, (0, instructiontext_1.frameCheck)(lf))', to: `(\`\${at}, brief\`, (0, instructiontext_1.frameCheck)(${MASK}(lf).text))`, dies: 'frameAsWritten' },
  { name: 'briefJoinedOnMasked', where: 'team', from: '`Role: ${role.text}. ${lf}`', to: `\`Role: \${role.text}. \${${MASK}(lf).text}\``, dies: 'joinedAsWritten' },
  { name: 'rulesUnmasked', where: 'rules', from: 'const masked = (0, redact_1.maskOutgoing)(lf).text;', to: 'const masked = lf;', dies: 'rulesMasked' },
  { name: 'chainUnmasked', where: 'chain', from: "return (0, redact_1.maskOutgoing)([p.open(n), p.body, p.close(n)].join('\\n')).text;", to: "return [p.open(n), p.body, p.close(n)].join('\\n');", dies: 'chainMasked' },
];

let killed = 0;
for (const m of mutants) {
  const src = fs.readFileSync(FILES[m.where], 'utf8');
  assert.strictEqual(src.split(m.from).length, 2, `mutant ${m.name}: its anchor must be in ${path.basename(FILES[m.where])} exactly once`);
  const out = src.split(m.from).join(m.to);
  assert.notStrictEqual(out, src, `mutant ${m.name}: did not apply`);
  const file = FILES[m.where].replace(/\.js$/, `.mutant-${process.pid}.js`);
  fs.writeFileSync(file, out);
  try {
    delete require.cache[file];
    const mod = require(file);
    const api: Api = { ...real, [m.where]: mod };
    // the mutant still works on plain input: it is killed by its fixture, not by a crash
    assert.ok(api.team.checkMember(base({ brief: 'Plain text.' }), 'own').ok, `mutant ${m.name}: runs`);
    const died = firstFailure(api);
    assert.strictEqual(died, m.dies, `mutant ${m.name} must die at ${m.dies}, died at ${died ?? 'nothing (survived)'}`);
    killed++;
  } finally {
    fs.rmSync(file, { force: true });
  }
}
assert.strictEqual(killed, 8);
assert.strictEqual(killed, mutants.length);
assert.strictEqual(checks.length, 8);
console.log(`test-brief-as-written: ${checks.length} checks passed, ${killed} mutants killed, each at its own assert`);
