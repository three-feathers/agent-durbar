/** Activity log (spec 052 FR-071): store cap, redaction, CSV escaping and formula-injection guard, only the listed fields. `npm run test:activity`. No credits spent. */
import * as assert from 'assert';
import './safetext-shared'; // hands the compiled shared mask to the window scripts (liveact.js) before they load
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ActivityStore } from '../src/main/activitystore';
import { activityKind, maskActivityAction } from '../src/main/activitymask';
import { ACTIVITY_DECISIONS, ACTIVITY_FIELDS, ACTIVITY_MAX_ROWS, activityCsv, activityJson, csvCell, decisionOf, sanitizeActivityRow } from '../src/shared/activity';
import type { ActivityRow } from '../src/shared/activity';
import { setCapOp, setModeOp } from '../src/main/agentops';
import type { OpsDeps } from '../src/main/agentops';
import { loopActivity } from '../src/main/loopwiring';
import type { LoopNote } from '../src/main/schedules';
import type { AgentInfo } from '../src/shared/api';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const T = require(path.join(__dirname, '..', '..', 'src', 'renderer', 'activitytable.js')) as {
  DECISION_WORDS: Record<string, string>;
  NOTE: string;
  EMPTY: string;
  tableHtml: (rows: unknown, esc: (s: string) => string) => string;
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-activity-'));
const file = path.join(dir, 'activity.json');
const noTimer = { setTimer: () => 1, clearTimer: () => undefined };
const base = { agent: 'Ana', folder: '/home/u/work/web-shop', path: '/home/u/work/web-shop', app: 'GitHub Copilot', mode: 'ask', action: 'Edit src/a.ts', decision: 'mode-change' as const }; // spec 120 FR-443: a row whose words are kept as given (a permission row's action is built from fields: test:marker-activity)

try {
  // only the listed fields are stored; the folder is a base name; extra keys (prompt, output, ...) are dropped
  {
    const st = new ActivityStore(file, { ...noTimer, env: {} });
    const r = st.record({ ...base, prompt: 'secret prompt', reply: 'model reply', output: 'tool output', content: 'file body' });
    assert.ok(r);
    assert.deepStrictEqual(Object.keys(r!).sort(), [...ACTIVITY_FIELDS].sort(), 'a row has exactly the listed fields');
    assert.strictEqual(r!.folder, 'web-shop', 'folder keeps the base name (the short label)');
    assert.strictEqual(r!.path, '/home/u/work/web-shop', 'owner decision 2026-11-23 (#2060 item 11): the full path as written, no ~ and no user name hidden');
    assert.strictEqual(sanitizeActivityRow({ ...base, t: new Date().toISOString(), folder: 'C:\\Users\\u\\proj\\' })!.folder, 'proj', 'Windows path: base name');
    {
      const at = (path: unknown) => sanitizeActivityRow({ ...base, t: new Date().toISOString(), path }, {})!.path;
      assert.strictEqual(at('C:\\Users\\Ana\\clients\\acme\\app\\'), 'C:\\Users\\Ana\\clients\\acme\\app\\', 'owner decision 2026-11-23: a Windows drive path as written');
      assert.strictEqual(at('\\\\srv\\share\\proj'), '\\\\srv\\share\\proj', 'owner decision 2026-11-23: a UNC path as written');
      assert.strictEqual(at('/Users/vikram/Projects/app'), '/Users/vikram/Projects/app', 'no ~ replacement');
      assert.strictEqual(at(undefined), '', 'an older row has no path');
      assert.strictEqual(at('/a/' + 'x'.repeat(500)).length, 400, 'cut at 400');
      const tok = 'ghp' + '_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
      const masked = at(`/home/u/${tok}/app`);
      assert.ok(!masked.includes(tok) && masked.includes('/app') && masked.startsWith('/home/u/'), `a token-shaped segment of a path is still masked, the rest is kept: ${masked}`);
    }
    // spec 012 FR-181 (issue #1541): the row's last redact() hides an escaped token (`ghp\_<body>`), so the log and its export never hold it
    assert.strictEqual(sanitizeActivityRow({ ...base, t: new Date().toISOString(), action: 'echo ' + 'ghp' + '\\_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8' }, {})!.action, 'echo [redacted]', '#1541 activity: the row hides an escaped token');
    // review of PR 1585: an escaped rest glued to a mask (an env value's named marker, or a plain mask) is hidden by the row's last redact() too
    {
      const V = 'Vq7Wx8Ec9Rv0' + 'Tb1Yn2Um3Ik4', REST = 'abcdefghij' + '0123456789xy';
      for (const [what, action] of [['named \\_<rest>', 'secret=' + V + '\\_' + REST], ['named _<4>\\<18>', 'secret=' + V + '_' + REST.slice(0, 4) + '\\' + REST.slice(4)], ['plain \\_<rest>', 'send x[redacted]\\_' + REST]] as const) {
        const got = sanitizeActivityRow({ ...base, t: new Date().toISOString(), action }, { FOO_TOKEN: V })!.action;
        assert.ok(!got.replace(/\\/g, '').includes(REST.slice(10, 18)) && !got.includes(V), `#1585 activity: an escaped rest after a mask is hidden (${what}): ${got}`);
      }
    }
    {
      // review of PR 2067 (finding 1): the folder NAME is masked like the path (it was not, before this PR): the screen, the tooltip, the accessible name, the stored row, the CSV and the JSON
      const tok = 'ghp' + '_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
      const st2 = new ActivityStore(path.join(dir, 'tok.json'), { ...noTimer, env: {} });
      const r2 = st2.record({ ...base, folder: `/home/u/${tok}`, path: `/home/u/${tok}` })!;
      assert.deepStrictEqual([r2.folder, r2.path], ['[redacted]', '/home/u/[redacted]'], 'the stored row: both folder texts masked, the rest as written');
      st2.flush();
      const esc = (x: string): string => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
      const html2 = T.tableHtml(st2.list(), esc);
      for (const [what, text] of [['the stored file', fs.readFileSync(path.join(dir, 'tok.json'), 'utf8')], ['the CSV', activityCsv(st2.all())], ['the JSON', activityJson(st2.all())], ['the screen, tooltip and accessible name', html2]] as const) assert.ok(!text.includes(tok) && !text.includes(tok.slice(4, 20)), `a token in a folder name is hidden in ${what}`);
      assert.ok(html2.includes('title="/home/u/[redacted]" aria-label="/home/u/[redacted]">/home/u/[redacted]</td>'), 'the cell, its title and its accessible name show the masked path');
    }
    st.flush();
    const disk = fs.readFileSync(file, 'utf8');
    for (const bad of ['secret prompt', 'model reply', 'tool output', 'file body']) assert.ok(!disk.includes(bad), `not on disk: ${bad}`);
    assert.deepStrictEqual(JSON.parse(disk).rows[0], { t: r!.t, agent: 'Ana', folder: 'web-shop', path: '/home/u/work/web-shop', app: 'GitHub Copilot', mode: 'ask', action: 'Edit src/a.ts', decision: 'mode-change' }, 'owner decision 2026-11-23 (#2060 item 11): the stored row is exactly this, the full path included (it was "not on disk: /home/u")');
    const back = new ActivityStore(file, { ...noTimer, env: {} });
    back.load();
    assert.strictEqual(back.list().length, 1, 'reloaded');
    assert.strictEqual(back.list()[0].action, 'Edit src/a.ts');
    // spec 120 FR-443: a permission row never keeps the text it is given: its kind word, a tool name and a length only (test:marker-activity plants a marker in every kind)
    assert.strictEqual(sanitizeActivityRow({ ...base, t: new Date().toISOString(), decision: 'allowed-once' })!.action, 'Request', 'FR-443: a permission row given text keeps no text');
    // unknown decisions and bad times are refused
    assert.strictEqual(st.record({ ...base, decision: 'hacked' as never }), undefined);
    assert.strictEqual(sanitizeActivityRow({ ...base, t: 'not a date' }), undefined);
  }

  // redaction and the 160-character action cap; one line only
  {
    const st = new ActivityStore(path.join(dir, 'r.json'), { ...noTimer, env: { MY_API_TOKEN: 'supersecretvalue123' } });
    const r1 = st.record({ ...base, action: 'Run curl -H "Authorization: Bearer abcdefghijklmnop" with ghp_' + 'a'.repeat(36) });
    assert.ok(!/abcdefghijklmnop/.test(r1!.action) && !/ghp_a{36}/.test(r1!.action) && /\[redacted\]/.test(r1!.action), r1!.action);
    const r2 = st.record({ ...base, action: 'echo supersecretvalue123' });
    assert.ok(!r2!.action.includes('supersecretvalue123'), 'environment secrets are redacted');
    const r3 = st.record({ ...base, action: 'x'.repeat(500) + '\nsecond line' });
    assert.strictEqual(r3!.action.length, 160, 'action cut to 160');
    assert.ok(!/[\r\n]/.test(r3!.action));
  }

  // the cap: at most 5000 rows, newest kept; list is newest first
  {
    assert.strictEqual(ACTIVITY_MAX_ROWS, 5000);
    const st = new ActivityStore(path.join(dir, 'cap.json'), { ...noTimer, env: {} });
    for (let i = 0; i < ACTIVITY_MAX_ROWS + 25; i++) st.record({ ...base, action: `n${i}` });
    const all = st.all();
    assert.strictEqual(all.length, 5000, 'capped at 5000');
    assert.strictEqual(all[0].action, 'n25', 'oldest dropped first');
    assert.strictEqual(st.list(3).map((r) => r.action).join(','), `n5024,n5023,n5022`, 'newest first');
    st.flush();
    const back = new ActivityStore(path.join(dir, 'cap.json'), { ...noTimer, env: {}, max: 100 });
    back.load();
    assert.strictEqual(back.all().length, 100, 'a smaller cap applies on load too');
    st.clear();
    assert.strictEqual(st.list().length, 0, 'cleared');
    const again = new ActivityStore(path.join(dir, 'cap.json'), { ...noTimer, env: {} });
    again.load();
    assert.strictEqual(again.list().length, 0, 'clear is written at once');
  }

  // a corrupt file is an empty log
  {
    fs.writeFileSync(path.join(dir, 'bad.json'), '{not json');
    const st = new ActivityStore(path.join(dir, 'bad.json'), { ...noTimer, env: {} });
    st.load();
    assert.strictEqual(st.list().length, 0);
  }

  // CSV: quotes, commas and line breaks are escaped; formulas are neutralised
  {
    assert.strictEqual(csvCell('plain'), 'plain');
    assert.strictEqual(csvCell('a,b'), '"a,b"');
    assert.strictEqual(csvCell('say "hi"'), '"say ""hi"""');
    assert.strictEqual(csvCell('|cmd'), "'|cmd"); assert.strictEqual(csvCell('%PATH%'), "'%PATH%"); // security review 2026-10-20
    assert.strictEqual(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
    for (const c of ['=', '+', '-', '@']) assert.strictEqual(csvCell(`${c}1+1`)[0], "'", `formula guard for ${c}`);
    assert.strictEqual(csvCell('\tx')[0], "'");
    const rows: ActivityRow[] = [{ t: '2026-10-20T10:00:00.000Z', agent: '=cmd|"/c calc"!A1', folder: 'f', path: '=C:/a,b/"c"\nd', app: 'GitHub Copilot', mode: 'ask', action: '@SUM(1,2)', decision: 'denied' }];
    const csv = activityCsv(rows);
    const lines = csv.trimEnd().split('\r\n');
    assert.strictEqual(lines[0], 't,agent,folder,path,app,mode,action,decision');
    assert.strictEqual(lines[1], `2026-10-20T10:00:00.000Z,"'=cmd|""/c calc""!A1",f,"'=C:/a,b/""c""\nd",GitHub Copilot,ask,"'@SUM(1,2)",denied`);
    const json = JSON.parse(activityJson(rows)) as ActivityRow[];
    assert.deepStrictEqual(Object.keys(json[0]), [...ACTIVITY_FIELDS]);
  }

  // spec 006 FR-031: a deleted session is a row with ids and a date, never a title; CSV and JSON carry it like any row
  {
    const st = new ActivityStore(path.join(dir, 'd.json'), { ...noTimer, env: {} });
    const r = st.record({ agent: 'web-shop', folder: 'web-shop', app: 'GitHub Copilot', mode: 'read-only', action: 'Session deleted · GitHub Copilot · a1b2c3d4 · last used 2026-10-18', decision: 'session-deleted' });
    assert.ok(r && r.decision === 'session-deleted', 'the new decision is accepted');
    assert.ok(activityCsv(st.all()).includes('session-deleted') && (JSON.parse(activityJson(st.all())) as ActivityRow[])[0].decision === 'session-deleted');
  }

  // decisions from final permission answers
  {
    assert.strictEqual(decisionOf({ state: 'pending' }), undefined);
    assert.strictEqual(decisionOf({ state: 'approved', via: 'user' }), 'allowed-once');
    assert.strictEqual(decisionOf({ state: 'approved', via: 'user', remembered: true }), 'allowed-session');
    assert.strictEqual(decisionOf({ state: 'denied', via: 'user' }), 'denied');
    assert.strictEqual(decisionOf({ state: 'approved', via: 'session' }), 'auto-session-grant');
    assert.strictEqual(decisionOf({ state: 'approved', via: 'app-review' }), 'auto-app-review', 'spec 003 FR-124: one row for a judge-approved call');
    assert.strictEqual(decisionOf({ state: 'approved', via: 'quiet' }), undefined, 'spec 003 FR-125: the app\'s own `permission.completed` tag for the same call adds no second row');
    assert.strictEqual(decisionOf({ state: 'approved', via: 'policy' }), 'auto-allow-all');
    assert.strictEqual(decisionOf({ state: 'denied', via: 'stopped' }), undefined, 'a stopped session is not a decision');
    assert.strictEqual(decisionOf({ state: 'denied' }), undefined, 'a Read-only denial is not logged');
  }

  // spec 012 FR-175 (issue #1295): the activity log masks an action the way the chat masks a permission request. Every value is made up at run time.
  {
    const body = (n: number): string => 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7aB3dE6gH9jK2'.slice(0, n);
    const baseDir = path.join(__dirname, '..', '..', 'src', 'main'); // rendererScript reads <baseDir>/../renderer/liveact.js (the source tree, as the other window-script tests do)
    const mask = (action: string, kind?: string): string => maskActivityAction(action, kind, baseDir);
    const tok = 'gh' + 'p_' + body(36);
    // a token-shaped tool name is not stored (the chat shows `tool`)
    {
      const out = mask('mcp srv › ' + tok, 'mcp');
      assert.ok(!out.includes(body(12)), `#1295: a token-shaped tool name is hidden: ${out}`);
      assert.strictEqual(out, 'mcp srv › tool', '#1295: the name is shown as the generic word `tool`');
      assert.strictEqual(mask('custom-tool ' + tok, 'custom-tool'), 'custom-tool tool', '#1295: a custom tool name too');
      assert.strictEqual(mask('mcp github › search', 'mcp'), 'mcp github › search', 'a plain tool name stays');
    }
    // a token split by an escape sequence (ANSI CSI, OSC) is hidden whole: the old redact-only path left its body readable
    {
      const csi = mask('run echo gh\x1b[0m' + 'p_' + body(36), 'shell');
      assert.ok(!csi.includes(body(12)) && !csi.includes('p_'), `#1295: a token split by an ANSI escape is hidden: ${csi}`);
      const osc = mask('run echo gh\x1b]0;title\x07' + 'p_' + body(36), 'shell');
      assert.ok(!osc.includes(body(12)), `#1295: a token split by an OSC is hidden: ${osc}`);
      const zw = mask('run echo gh​' + 'p_' + body(36), 'shell');
      assert.ok(!zw.includes(body(12)), `#1295: a token split by a zero-width space is hidden: ${zw}`);
    }
    // the command mask, not redact alone: a secret flag's value goes
    {
      const out = mask('run mytool --pass' + 'word ' + body(12) + ' db', 'shell');
      assert.strictEqual(out, 'run mytool --pass' + 'word [redacted] db', '#1295: the command mask hides a secret flag value');
      assert.ok(!mask('run echo \'pass\'"word"=' + body(12), 'shell').includes(body(12)), '#1295: a quote-split name in a command (FR-174) is hidden in the log too');
      assert.strictEqual(mask('run npm test', 'shell'), 'run npm test', 'a plain command stays');
      assert.strictEqual(mask('Read-only to Ask first'), 'Read-only to Ask first', 'a fixed phrase stays');
    }
    // kinds as the page maps them, and a mask that cannot load stores the neutral word
    assert.deepStrictEqual(['shell', 'shell-exact:ls', 'shell:git', 'mcp', 'custom-tool', 'mcp:a/b', 'write', undefined].map(activityKind), ['shell', 'shell', 'shell', 'tool', 'tool', 'tool', 'other', 'other'], '#1295: the kind words are the page\'s');
    assert.strictEqual(maskActivityAction('run ' + tok, 'shell', path.join(dir, 'no-such-tree', 'main')), 'a command', '#1295: no script, no text');
    // mask, then cut: a token that straddles the old 2,000-character cut is masked whole (a long token before it shrinks the text so the rest is within the 160 characters shown)
    {
      const row = sanitizeActivityRow({ ...base, t: new Date().toISOString(), action: 'sk-' + 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7'.repeat(80).slice(0, 1975) + ' ' + tok }, {})!;
      assert.strictEqual(row.action, '[redacted] [redacted]', `#1295: mask before cut: ${row.action}`);
    }
    // pre-review of PR 1317: a row that is not a permission request (no kind: a loop note, a mode change) shows a line break or a tab as a space, as before; a permission summary shows the marker, as the chat does
    {
      assert.strictEqual(mask('Loop pass 1 of 3: line one\nline two\tend'), 'Loop pass 1 of 3: line one line two end', '#1295: a row without a kind shows line breaks and tabs as spaces');
      assert.strictEqual(mask('run echo a\nb', 'shell'), 'run echo a⟦LF⟧b', '#1295: a permission summary keeps the visible marker');
      assert.ok(!mask('Loop pass: ' + tok + '\nnext').includes(body(12)), '#1295: a token in a row without a kind is still hidden');
      assert.ok(!mask('Loop pass: gh\x1b[0m' + 'p_' + body(36)).includes(body(12)), '#1295: an escape-split token in a row without a kind is still hidden');
    }
    // pre-review of PR 1317: the row's input is read to a bound before the mask (a stored row of 50 million characters cost seconds); the text is still masked
    {
      const big = 'run echo hello  world\n\t'.repeat(2_300_000);
      const c0 = process.cpuUsage();
      const row = sanitizeActivityRow({ ...base, t: new Date().toISOString(), action: big }, {})!;
      const d = process.cpuUsage(c0);
      const cpu = (d.user + d.system) / 1000;
      assert.ok(row.action.startsWith('run echo hello world'), `#1295: a very long action is still cleaned: ${row.action.slice(0, 40)}`);
      assert.ok(cpu < 1500, `#1295: the input of sanitizeActivityRow is bounded: ${cpu.toFixed(0)} ms CPU for 50 million characters`);
    }
    // pre-review of PR 1317: the BUILT tree (what the app runs: `<dist>/main/../renderer/liveact.js`, which finds `dist/shared/redact.js` itself; the tests above get the shared mask from the shim)
    {
      const root = path.join(__dirname, '..', '..');
      const copy = fs.readFileSync(path.join(root, 'scripts', 'copy-assets.js'), 'utf8');
      assert.ok(copy.includes("'liveact.js'") && copy.includes("'safetext.js'"), '#1295: the build copies liveact.js and safetext.js next to main');
      const distMain = path.join(root, 'dist', 'main');
      if (fs.existsSync(path.join(root, 'dist', 'renderer', 'liveact.js')) && fs.existsSync(path.join(root, 'dist', 'shared', 'redact.js'))) {
        assert.strictEqual(maskActivityAction('run npm test', 'shell', distMain), 'run npm test', '#1295: the built tree runs the mask (a plain command is shown, not the neutral word)');
        assert.ok(!maskActivityAction('run echo ' + tok, 'shell', distMain).includes(body(12)), '#1295: the built tree hides a token');
        assert.strictEqual(maskActivityAction('mcp srv › ' + tok, 'mcp', distMain), 'mcp srv › tool', '#1295: the built tree shows a token-shaped tool name as `tool`');
      } else console.log('activity: no dist build here, the built-tree mask not checked');
    }
    // main's wiring: the permission handler logs `permissionActivity` (spec 120 FR-443: kind, tool name, length); the other rows' words still go through maskActivityAction until stage 3
    // review of #2332 (R1, then Ruben 3): a Windows checkout has CRLF. Each variant is matched as it is (no normalising back), so the
    // patterns themselves must accept both line ends; the CRLF variant is checked to really hold CRLF
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.ts'), 'utf8');
    for (const eol of ['\n', '\r\n']) {
      const main = mainSrc.replace(/\r?\n/g, eol);
      assert.strictEqual(main.includes('\r\n'), eol === '\r\n', `the ${eol === '\n' ? 'LF' : 'CRLF'} variant has that line end`);
      assert.match(main, /const logActivity = [^\r\n]*\r?\n(?:[^\r\n]*\r?\n){0,3}?[^\r\n]*action: isPermissionDecision\(decision\) \? action : maskActivityAction\(action\)/, `#1295: logActivity masks the words of a row that is not a permission answer (${eol === '\n' ? 'LF' : 'CRLF'})`);
      assert.match(main, /const row = permissionActivity\(e\.permission\);\r?\n\s*if \(a && row\) logActivity\(a, row\.decision, row\.action\)/, `spec 120 FR-443: the permission handler logs the structured row (${eol === '\n' ? 'LF' : 'CRLF'})`);
      assert.ok(!/e\.permission\.summary/.test(main.slice(main.indexOf('const logActivity'), main.indexOf('const logActivity') + 2000)), 'spec 120 FR-443: no summary text reaches logActivity');
    }
  }

  // mode and limit changes are logged by main's own ops
  void (async () => {
    const logged: Array<[string, string]> = [];
    const a = { id: 's1', name: 'web-shop', cwd: '/w/web-shop', folders: [], permMode: 'read-only', adapterId: 'copilot' } as unknown as AgentInfo;
    const ad = { isLive: () => false, setPermMode: () => ({ pending: 0 }), capabilities: { capUnit: 'aiu' } };
    const d: OpsDeps = { agents: new Map([[a.id, a]]), router: { forAgent: () => ad as never }, wsKey: (x) => x.cwd, log: (_a, dec, action) => logged.push([dec, action]) };
    assert.ok(setModeOp(d, 's1', 'ask', {}).ok);
    assert.deepStrictEqual(logged[0], ['mode-change', 'Read-only to Ask first']);
    assert.ok((await setCapOp(d, 's1', 120)).ok);
    assert.deepStrictEqual(logged[1], ['limit-change', 'Spending limit set to 120 AI credits']);
    assert.ok((await setCapOp(d, 's1', null)).ok);
    assert.deepStrictEqual(logged[2], ['limit-change', 'Spending limit removed']);
    assert.ok(!(await setCapOp(d, 's1', 5)).ok);
    assert.strictEqual(logged.length, 3, 'a refused change is not logged');

    // the table: every value escaped, plain words for decisions, empty state
    const esc = (s: string): string => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
    assert.ok(T.tableHtml([], esc).includes(T.EMPTY));
    assert.strictEqual(T.EMPTY, 'Nothing yet. Answers to permission requests appear here.');
    assert.strictEqual(T.NOTE, 'Kept on this computer. Actions and decisions only; never prompts, replies or file contents.');
    const html = T.tableHtml([{ t: '2026-10-20T10:00:00Z', agent: '<img src=x onerror=alert(1)>', folder: 'f', app: 'a', mode: 'allow', action: '"><script>', decision: 'auto-allow-all' }], esc);
    assert.ok(!html.includes('<img') && !html.includes('<script>'), 'escaped');
    assert.ok(html.includes('Automatic (Allow all)') && html.includes('Allow all'));
    {
      // owner decision 2026-11-23 (#2060 item 11): the Folder cell shows the full path; too long, it is cut in the middle; title and aria-label hold all of it
      const short = '/home/ana/clients/acme/app', long = '/home/ana/clients/acme/' + 'deep/'.repeat(20) + 'app';
      const cell = (row: Record<string, unknown>): string => T.tableHtml([{ t: '2026-10-20T10:00:00Z', agent: 'a', app: 'a', mode: 'ask', action: 'x', decision: 'denied', ...row }], esc);
      const h1 = cell({ folder: 'app', path: short });
      assert.ok(h1.includes(`title="${short}" aria-label="${short}">${short}</td>`), 'the full path, as written, in the cell, the title and the accessible name');
      const h2 = cell({ folder: 'app', path: long });
      assert.ok(h2.includes(`title="${long}" aria-label="${long}">/home/ana/clients/a`) && h2.includes('…') && h2.includes('/deep/app</td>'), 'a long path is cut in the middle, the whole path stays in the title');
      assert.ok(cell({ folder: 'app' }).includes('title="app" aria-label="app">app</td>'), 'an older row (no path) shows its base name');
    }
    assert.deepStrictEqual(Object.values(T.DECISION_WORDS), ['Allowed once by you', 'Allowed for the session', 'Denied', 'Automatic (Allow all)', 'Automatic (session permission)', 'Automatic (agent app reviewer)', 'Mode changed', 'Limit changed', 'Remote control on', 'Remote control off', 'Session deleted', 'MCP restart', 'Loop started', 'Loop pass', 'Loop pass skipped', 'Loop on hold', 'Loop ended', 'Autopilot on', 'Autopilot ended', 'Autopilot off']);
    assert.deepStrictEqual(Object.keys(T.DECISION_WORDS), [...ACTIVITY_DECISIONS], 'one plain word per decision, in the same order');

    // spec 072 FR-024 (T008): the loop rows main records, through the store: kept, redacted, never the prompt or the reply
    {
      const st = new ActivityStore(path.join(dir, 'loops.json'), { ...noTimer, env: {} });
      const L = { minDelay: 5, maxDelay: 60, defaultDelay: 30, maxPasses: 12, endAt: 1 };
      const tok = 'ghp_' + 'B'.repeat(36);
      const notes: LoopNote[] = [{ kind: 'start' }, { kind: 'sent', pass: 1 }, { kind: 'pass', pass: 1, next: 1, minutes: 25, reason: `waiting for CI ${tok}`, source: 'agent' }, { kind: 'skip', why: 'busy' }, { kind: 'hold', why: 'person' }, { kind: 'end', reason: 'agent', text: `Stopped by the agent: merged ${tok}` }];
      for (const n of notes) {
        const r = loopActivity(n, { loop: L, cap: { amount: 50, unit: 'aiu' } });
        if (r) assert.ok(st.record({ agent: 'Ana', folder: '/home/u/w', app: 'GitHub Copilot', mode: 'read-only', action: r.action, decision: r.decision, prompt: 'the loop prompt' }));
      }
      const got = st.list();
      assert.deepStrictEqual(got.map((r) => r.decision).sort(), ['loop-end', 'loop-hold', 'loop-pass', 'loop-skip', 'loop-start'].sort(), 'one row per start, pass, skip, hold and end; a pass that only went out has none');
      assert.ok(got.every((r) => r.mode === 'read-only'), 'the session\'s own mode');
      const text = JSON.stringify(got);
      assert.ok(!text.includes('BBBBBBBB') && !text.includes('the loop prompt'), 'redacted, and no prompt');
      assert.ok(got.some((r) => r.decision === 'loop-pass' && r.action === 'Loop pass 1 of 12 · next in 25 min'), 'spec 120 FR-443: never the agent\'s pace reason');
      assert.ok(T.tableHtml(got, esc).includes('Loop pass skipped'), 'the table words the loop decisions');
    }

    // issue #973: the export is the notes export's atomic, no-follow write (main's own handler on a stand-in `electron`, a fake save dialog)
    {
      const electronPath = require.resolve('electron');
      let pick: string | undefined;
      let lastOpts: unknown;
      const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
      const fake = { ipcMain: { handle: (ch: string, fn: (e: unknown, ...a: unknown[]) => unknown) => handlers.set(ch, fn), on: () => undefined }, app: { getVersion: () => '0.0.0-test' }, dialog: { showSaveDialog: async (o: unknown) => { lastOpts = o; return pick ? { canceled: false, filePath: pick } : { canceled: true }; } } };
      const saved = require.cache[electronPath];
      require.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: fake } as unknown as NodeJS.Module;
      const out = fs.realpathSync(fs.mkdtempSync(path.join(dir, 'exp-')));
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        (require('../src/main/ipcguard') as typeof import('../src/main/ipcguard')).initSimGuard(false);
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { register } = require('../src/main/ipc/activity') as typeof import('../src/main/ipc/activity');
        const st = new ActivityStore(path.join(out, 'activity.json'), { ...noTimer, env: {} });
        st.record({ ...base });
        register({ getActivityStore: () => st, getWin: () => undefined });
        const frame = { url: require('url').pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href };
        const win = { senderFrame: frame, sender: { mainFrame: frame } };
        const exp = async (to: string, fmt = 'csv'): Promise<Record<string, unknown>> => { pick = to; return (await handlers.get('activity:export')!(win, fmt)) as Record<string, unknown>; };
        const leftovers = (d: string): string[] => fs.readdirSync(d).filter((n) => n.endsWith('.tmp'));
        const posix = process.platform !== 'win32';
        // a new file: exact content, 0600 where modes apply, no temp file left
        const f1 = path.join(out, 'a.csv');
        assert.deepStrictEqual(await exp(f1), { ok: true, count: 1, to: 'a.csv' });
        assert.strictEqual(fs.readFileSync(f1, 'utf8'), activityCsv(st.all()));
        if (posix) assert.strictEqual(fs.statSync(f1).mode & 0o777, 0o600, 'mode 0600');
        assert.deepStrictEqual(leftovers(out), []);
        // the Linux dialog asks before replacing a file, as the notes export's does (Windows and macOS always ask)
        assert.ok(((lastOpts as { properties?: string[] }).properties ?? []).includes('showOverwriteConfirmation'), 'the save dialog asks before replacing');
        // a plain file is replaced; a bad format and a cancelled dialog write nothing
        assert.strictEqual((await exp(f1, 'json')).ok, true);
        assert.strictEqual(JSON.parse(fs.readFileSync(f1, 'utf8')).length, 1, 'replaced');
        assert.strictEqual((await exp(path.join(out, 'b.csv'), 'xml')).ok, false);
        pick = undefined;
        assert.strictEqual(((await handlers.get('activity:export')!(win, 'csv')) as { cancelled?: boolean }).cancelled, true);
        // the size cap and the word in the refusal: above `maxBytes` is refused, says "activity" (not "notes") and writes nothing
        {
          const { ACTIVITY_EXPORT_MAX_BYTES } = require('../src/main/ipc/activity') as typeof import('../src/main/ipc/activity');
          const big = { ...base, t: '2026-10-20T10:00:00Z' };
          handlers.clear();
          register({ getActivityStore: () => ({ all: () => [{ ...big, action: 'x'.repeat(ACTIVITY_EXPORT_MAX_BYTES + 100) }], list: () => [], clear: () => undefined }) as unknown as ActivityStore, getWin: () => undefined });
          const f2 = path.join(out, 'big.json');
          const r = await exp(f2, 'json');
          assert.strictEqual(r.ok, false, 'over the cap: refused');
          assert.match(String(r.error), /^Could not export the activity: .*too large/, 'the refusal says activity, not notes');
          assert.ok(!fs.existsSync(f2), 'nothing written');
          // just under the cap works through the handler, above the notes' own limit (about 14.8 MB): without `maxBytes` the notes default would refuse it
          {
            const { NOTES_LIMITS } = require('../src/shared/notes') as typeof import('../src/shared/notes');
            handlers.clear();
            register({ getActivityStore: () => ({ all: () => [{ ...big, action: 'x'.repeat(15 * 1024 * 1024) }], list: () => [], clear: () => undefined }) as unknown as ActivityStore, getWin: () => undefined });
            const f3 = path.join(out, 'under.json');
            const u = await exp(f3, 'json');
            assert.deepStrictEqual([u.ok, u.count], [true, 1], 'between the notes limit and the cap: written');
            assert.ok(fs.statSync(f3).size > NOTES_LIMITS.mdBytes && fs.statSync(f3).size < ACTIVITY_EXPORT_MAX_BYTES, 'the file is above the notes limit and under the activity cap');
            fs.rmSync(f3);
          }
          // the cap is not self-referential: the worst possible full log, 5000 rows through the real store with every field at its cap and
          // the costliest characters (a lone surrogate is 6 bytes in JSON; a quote is doubled in CSV), is under it in both formats and exports
          for (const ch of ['\ud800', '"', '\u20ac']) {
            const wst = new ActivityStore(path.join(out, 'worst.json'), { ...noTimer, env: {} });
            const w = { ...base, agent: ch.repeat(80), folder: ch.repeat(80), app: ch.repeat(80), mode: ch.repeat(16), action: ch.repeat(160), t: '2026-10-20T10:00:00Z' };
            for (let i = 0; i < ACTIVITY_MAX_ROWS + 5; i++) wst.record({ ...w });
            const all = wst.all();
            assert.strictEqual(all.length, ACTIVITY_MAX_ROWS, 'the real store holds the newest 5000');
            assert.strictEqual(all[0].action.length, 160, 'the action is at its cap');
            const sizes = [Buffer.byteLength(activityCsv(all)), Buffer.byteLength(activityJson(all))];
            assert.ok(Math.max(...sizes) < ACTIVITY_EXPORT_MAX_BYTES, `worst-case log (${JSON.stringify(ch)}) ${sizes.join('/')} bytes is under the cap ${ACTIVITY_EXPORT_MAX_BYTES}`);
            assert.ok(Math.max(...sizes) > 1024 * 1024, 'and it is a real, large log (not a tiny test row)');
            handlers.clear();
            register({ getActivityStore: () => wst, getWin: () => undefined });
            for (const [fmt, ext] of [['csv', 'csv'], ['json', 'json']] as const) {
              const ok = await exp(path.join(out, 'worst.' + ext), fmt);
              assert.deepStrictEqual([ok.ok, ok.count], [true, ACTIVITY_MAX_ROWS], 'the worst-case log exports in ' + fmt);
              fs.rmSync(path.join(out, 'worst.' + ext));
            }
            fs.rmSync(path.join(out, 'worst.json'), { force: true });
          }
          handlers.clear();
          register({ getActivityStore: () => st, getWin: () => undefined });
        }
        // a link at the chosen name is refused and the file it points to is not touched
        const victim = path.join(out, 'victim.txt');
        fs.writeFileSync(victim, 'keep me');
        let linked = true;
        const lnk = path.join(out, 'link.csv');
        try { fs.symlinkSync(victim, lnk, 'file'); } catch { linked = false; }
        if (linked) {
          const r = await exp(lnk);
          assert.strictEqual(r.ok, false);
          assert.match(String(r.error), /^Could not export the activity: .*the chosen file is a link/);
          assert.strictEqual(fs.readFileSync(victim, 'utf8'), 'keep me', 'the link target is untouched');
          assert.ok(fs.lstatSync(lnk).isSymbolicLink(), 'the link is still a link');
        } else console.log('skip: symlinks are not allowed here');
        // a hard link is refused (it would write through to the other name)
        const hard = path.join(out, 'hard.csv');
        let hardOk = true;
        try { fs.linkSync(victim, hard); } catch { hardOk = false; }
        if (hardOk) {
          assert.match(String((await exp(hard)).error), /^Could not export the activity: .*hard link/);
          assert.strictEqual(fs.readFileSync(victim, 'utf8'), 'keep me');
        } else console.log('skip: hard links are not allowed here');
        // a folder, a missing folder and a FIFO
        assert.match(String((await exp(out)).error), /^Could not export the activity: .*(chosen name is a folder|is not a regular file)/);
        assert.match(String((await exp(path.join(out, 'nope', 'x.csv'))).error), /^Could not export the activity: .*chosen folder is not there/);
        if (posix) {
          const fifo = path.join(out, 'pipe.csv');
          if (require('child_process').spawnSync('mkfifo', [fifo], { stdio: 'ignore' }).status === 0) assert.match(String((await exp(fifo)).error), /^Could not export the activity: .*not a regular file/);
          else console.log('skip: mkfifo is not available');
        } else console.log('skip: FIFOs are POSIX only');
        // the toast shows the reason as main wrote it, with no second prefix (the notes export does the same)
        const scr = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'screens.js'), 'utf8');
        const fn = scr.slice(scr.indexOf('async function exportActivity'), scr.indexOf('async function clearActivity'));
        assert.ok(fn.includes("esc((r&&r.error)||") && !/Could not save the activity log/.test(fn), 'exportActivity shows r.error alone');
        assert.deepStrictEqual(leftovers(out), [], 'no temp file after a refusal');
      } finally {
        if (saved) require.cache[electronPath] = saved;
        else delete require.cache[electronPath];
      }
    }
    fs.rmSync(dir, { recursive: true, force: true });
    // owner decision 2026-11-23 (#2060 item 11): rows now hold the full path, so ONLY the local window (IPC list), the user's own Export buttons and the store itself may read them;
    // a diagnostics bundle, issue report, MCP answer or agent prompt that starts reading rows must add its own `~` masking and be added to `ALLOWED` on purpose.
    // Review of PR 2067 (finding 3): matched case-insensitively, by MODULE (an import, a re-export, a require or a dynamic import of `activitystore` or `shared/activity`, resolved from the importing file, whatever
    // the identifier is called), and closed: any such file not on the list fails. `[KNOWN GAP]`: a file that reaches rows by a path built at run time (a computed module name) is not seen.
    {
      const ALLOWED = new Set(['src/main/ipc/activity.ts', 'src/main/main.ts', 'src/main/activitystore.ts', 'src/shared/activity.ts', 'src/shared/api.ts', 'src/preload/preload.ts', 'src/renderer/sim.ts', 'src/renderer/screens.js', 'src/renderer/activitytable.js',
        // writers: these import only the `ActivityDecision` type or build a row to record; none reads stored rows
        'src/main/ipc/previous.ts', 'src/main/ipc/remote.ts', 'src/main/loopwiring.ts']);
      const MODULES = ['src/main/activitystore', 'src/shared/activity'];
      const NAMES = /activitystore|activitylist|activity:list|activityrow|activity\.json|activitycsv|activityjson/i;
      const SPEC = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s*)['"]([^'"]+)['"]/g;
      const touches = (rel: string, text: string): boolean => {
        if (NAMES.test(text)) return true;
        for (const m of text.matchAll(SPEC)) {
          if (!m[1].startsWith('.')) continue;
          const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])).replace(/\.(ts|js)$/, '');
          if (MODULES.includes(target)) return true;
        }
        return false;
      };
      // the reviewer's two bypasses and a few more: the guard must catch each
      const fixtures: Record<string, string> = {
        'src/main/a.ts': "import { ActivityStore as S } from './activitystore';\nexport const f = (s: unknown) => (s as any)['list']();",
        'src/main/b.ts': "const s = (globalThis as any).x; const rows = s.ACTIVITYSTORE.list();",
        'src/main/c.ts': "export * from './activitystore';",
        'src/shared/d.ts': "import * as A from './activity'; A.activityCsv([]);",
        'src/main/e.ts': "const m = require('../shared/activity.js');",
        'src/main/f.ts': "const m = await import('./activitystore');",
        'src/main/ipc/g.ts': "export { ActivityStore } from '../activitystore';",
      };
      for (const [rel, text] of Object.entries(fixtures)) assert.ok(touches(rel, text), `the guard catches ${rel}`);
      assert.ok(!touches('src/main/h.ts', "import { x } from './activitymask'; import { y } from '../shared/activityother';"), 'and does not flag a different module');
      const root = path.join(__dirname, '..', '..');
      const hits: string[] = [];
      const walk = (d: string): void => { for (const n of fs.readdirSync(path.join(root, d))) { const rel = `${d}/${n}`; if (fs.statSync(path.join(root, rel)).isDirectory()) walk(rel); else if (/\.(ts|js)$/.test(n) && touches(rel, fs.readFileSync(path.join(root, rel), 'utf8'))) hits.push(rel); } };
      walk('src');
      assert.deepStrictEqual(hits.filter((h) => !ALLOWED.has(h)), [], 'no other source reads activity rows (diagnostics, issue report, MCP, agent text)');
    }
    console.log('activity tests passed');
  })().catch((e) => { console.error(e); process.exit(1); });
} catch (e) {
  fs.rmSync(dir, { recursive: true, force: true });
  throw e;
}
