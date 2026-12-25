/** Activity log (spec 052 FR-071): store cap, redaction, CSV escaping and formula-injection guard, only the listed fields. `npm run test:activity`. No credits spent. */
import * as assert from 'assert';
import './safetext-shared'; // hands the compiled shared hidden-character list to the window scripts (mdplain.js) before they load
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ActivityStore } from '../src/main/activitystore';
import { activityAction } from '../src/main/activityaction';
import { setHeldSource } from '../src/main/heldvalues';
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

  // spec 120 T560 slice 1: the activity log shows a row's words as sent (FR-441), marks hidden characters and hides held values (FR-449). Every value is made up at run time.
  {
    const body = (n: number): string => 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7aB3dE6gH9jK2'.slice(0, n);
    const baseDir = path.join(__dirname, '..', '..', 'src', 'main'); // rendererScript reads <baseDir>/../renderer/mdplain.js (the source tree, as the other window-script tests do)
    const tok = 'gh' + 'p_' + body(36);
    const HELD = 'Bea' + 'rer ' + body(14);
    const MARK = '••••••';
    const ODD = 'sec' + 'ret\u200B-' + body(10); // a held value with a zero-width character inside
    const NEUTRAL = 'Details were hidden because they could not be checked.';
    const halfTree = path.join(dir, 'half-tree'); // a tree with mdplain.js but no shared/redact.js
    fs.mkdirSync(path.join(halfTree, 'renderer'), { recursive: true });
    fs.mkdirSync(path.join(halfTree, 'main'), { recursive: true });
    fs.copyFileSync(path.join(baseDir, '..', 'renderer', 'mdplain.js'), path.join(halfTree, 'renderer', 'mdplain.js'));
    const halfBase = path.join(halfTree, 'main');
    const act = (a: unknown, held: () => readonly string[] = () => [HELD]): string => activityAction(a, held, baseDir);
    // a planted held value is hidden, stored and shown as the mark; the rest is as sent
    {
      const out = act(`MCP server srv restarted with ${HELD} and plain words`);
      assert.ok(!out.includes(HELD) && !out.includes(body(14)), `heldShown: a held value is shown in the activity text: ${out}`);
      assert.strictEqual(out, `MCP server srv restarted with ${MARK} and plain words`, 'heldRest: the rest of the text is as sent');
      const row = sanitizeActivityRow({ ...base, t: new Date().toISOString(), action: out }, {})!;
      assert.ok(row.action.includes(MARK) && !row.action.includes(body(14)), `heldStored: the stored row shows the mark: ${row.action}`);
      assert.strictEqual(act('x ' + HELD.slice(0, 3)), 'x ' + HELD.slice(0, 3), 'a 3-character piece is not hidden');
    }
    // a bidi override and a control character are marked, not stripped and not raw; a line break and a tab are spaces
    {
      const out = act('Loop note \u202Eevil\u200B end\x1b[0m');
      assert.ok(out.includes('⟦U+202E⟧') && out.includes('⟦U+200B⟧'), `marksMissing: a bidi or zero-width character is not marked: ${JSON.stringify(out)}`);
      assert.ok(!/[\u202E\u200B\x1b]/.test(out), `marksRaw: a hidden character is left raw: ${JSON.stringify(out)}`);
      assert.strictEqual(act('line one\r\nline two\tend'), 'line one line two end', 'breakKept: line breaks and tabs are spaces');
    }
    // an ordinary command and a token-shaped word are stored as sent (the shared redact of the row stays until stage 4)
    {
      assert.strictEqual(act('run npm test'), 'run npm test', 'plainChanged: an ordinary command is stored as sent');
      assert.strictEqual(act('Read-only to Ask first'), 'Read-only to Ask first', 'a fixed phrase stays');
      assert.strictEqual(act('mcp github › search'), 'mcp github › search', 'a tool name stays');
      assert.strictEqual(act(undefined), '', 'no text is no text');
    }
    // hidden before marked: a held value is found as it was sent
    {
      assert.strictEqual(act(`a ${ODD} b`, () => [ODD]), `a ${MARK} b`, 'orderKept: the held value is found before marks are made');
    }
    // review of #2385: a held value is hidden as it was sent, and nothing after the last hide joins text back into one (breaks, tabs, blank runs, line and paragraph separators)
    {
      const A = 'example' + 'AAA', B = 'example' + 'BBB';
      const SEPS: Array<[string, string]> = [['VT+LF', '\v\n'], ['SOH+TAB', '\u0001\t'], ['FF+CR', '\f\r'], ['CR', '\r'], ['FF', '\f'], ['NEL', '\u0085'], ['LS', '\u2028'], ['PS', '\u2029'], ['LF', '\n'], ['tab+space', ' \t '], ['space+tab', '\t ']];
      const through = (action: string, values: string[]): string[] => { // the same text through the file write (read back from disk), a fresh load, the CSV and the JSON export
        const f = path.join(dir, `leak-${Math.random().toString(36).slice(2)}.json`);
        const st = new ActivityStore(f, { ...noTimer, env: {} });
        const row = st.record({ ...base, action: act(action, () => values) })!;
        st.flush();
        const disk = fs.readFileSync(f, 'utf8');
        const back = new ActivityStore(f, { ...noTimer, env: {} });
        back.load();
        return [row.action, (JSON.parse(disk) as { rows: Array<{ action: string }> }).rows[0].action, back.list()[0].action, disk, activityCsv(back.all()), activityJson(back.all())];
      };
      const leaks = (s: string): boolean => s.includes(A) && s.includes(B) && /example(?:AAA)[\s\S]{0,40}example(?:BBB)/.test(s);
      for (const [name, sep] of SEPS) {
        // the separator is inside the held value and in the action around it
        const v = A + sep + B;
        for (const out of through(`restart ${v} done`, [v])) {
          assert.ok(!out.includes(A) && !out.includes(B), `sepInValue ${name}: a held value shows through the write or export: ${JSON.stringify(out)}`);
        }
        assert.strictEqual(act(`restart ${v} done`, () => [v]), `restart ${MARK} done`, `sepInValue ${name}: the stored action shows the mark`);
        // the value has a plain space; the action has the separator (a break or tab becomes the space, the rest is marked, never the value rebuilt)
        const joined = A + ' ' + B;
        for (const out of through(`x ${A}${sep}${B} y`, [joined])) assert.ok(!out.includes(joined), `sepInAction ${name}: a held value is rebuilt: ${JSON.stringify(out)}`);
        if (!/[\u0001\f\u0085\u2028\u2029\v]/.test(sep)) assert.strictEqual(act(`x ${A}${sep}${B} y`, () => [joined]), `x ${MARK} y`, `sepInAction ${name}: a break or tab between the words is hidden as the value`);
      }
      // blank runs: two, three and more spaces, inside the held value and in the action
      const joined = A + ' ' + B;
      for (const n of [2, 3, 7]) {
        const gap = ' '.repeat(n);
        assert.strictEqual(act(`x ${A}${gap}${B} y`, () => [joined]), `x ${MARK} y`, `gap${n}: a run of ${n} spaces in the action rebuilt the value`);
        assert.strictEqual(act(`x ${A}${gap}${B} y`, () => [A + gap + B]), `x ${MARK} y`, `gap${n}: a value with ${n} spaces is found`);
        for (const out of through(`x ${A}${gap}${B} y`, [joined])) assert.ok(!out.includes(joined) && !leaks(out), `gap${n}: a value is rebuilt in a write or export: ${JSON.stringify(out)}`);
      }
      // review of #2385 (round 3): text that SHOWS the same as a held value (equal after the marks and the one-line step) is hidden, whatever spacing is around a
      // control or invisible character, in the value or in the action, both ways round
      {
        const shownMemo = new Map<string, string>();
        const shownOf = (t: string): string => shownMemo.get(t) ?? (shownMemo.set(t, act(t, () => [])), shownMemo.get(t)!); // marks and one line, nothing held
        const CHARS: Array<[string, string]> = [['SOH', '\u0001'], ['VT', '\v'], ['ESC', '\u001b'], ['RLO', '\u202E'], ['ZWSP', '\u200B'], ['NEL', '\u0085'], ['LS', '\u2028'], ['NBSP', '\u00A0'], ['IDSP', '\u3000']];
        const SP = ['', ' ', '  ', '\n', '\t', '\r\n'];
        let same = 0, valueMore = 0, actionMore = 0;
        for (const [name, c] of CHARS) {
          for (const v1 of SP) for (const v2 of SP) for (const a1 of SP) for (const a2 of SP) {
            const v = A + v1 + c + v2 + B, action = `x ${A}${a1}${c}${a2}${B} y`;
            if (!shownOf(action).includes(shownOf(v))) continue;
            same++;
            if ((v1 + v2).length > (a1 + a2).length) valueMore++;
            if ((v1 + v2).length < (a1 + a2).length) actionMore++;
            const out = sanitizeActivityRow({ ...base, t: new Date().toISOString(), action: act(action, () => [v]) }, {})!.action;
            assert.ok(!out.includes(A) && !out.includes(B), `shownSame ${name}: text that shows as the held value is stored: ${JSON.stringify(v)} in ${JSON.stringify(action)} -> ${JSON.stringify(out)}`);
          }
          // the same through the file write, a fresh load, the CSV and the JSON export: the value has more spacing, then the action has more
          for (const [vs, as] of [[' ', '  '], ['  ', ' '], [' ', '\n'], ['\n', ' '], [' ', '\t'], ['\t', '\r\n'], [' ', '\r\n'], ['\r\n', ' ']]) {
            const v = A + c + vs + B;
            for (const out of through(`x ${A}${c}${as}${B} y`, [v])) assert.ok(!out.includes(A) && !out.includes(B), `shownSame ${name}: a write or export shows the value (${JSON.stringify(vs)} held, ${JSON.stringify(as)} sent): ${JSON.stringify(out)}`);
            for (const out of through(`x ${A}${as}${c}${B} y`, [A + vs + c + B])) assert.ok(!out.includes(A) && !out.includes(B), `shownSame ${name}: a write or export shows the value (spacing before): ${JSON.stringify(out)}`);
          }
        }
        assert.ok(same > 1000 && valueMore > 100 && actionMore > 100, `shownSame: the matrix covers both ways round (${same} same, ${valueMore} value has more, ${actionMore} action has more)`);
        // a value whose shown form is too short or a never-secret word: hidden as sent only; ordinary text with those words stays
        assert.strictEqual(act('a \tab\n b', () => ['\tab\n']), `a ${MARK} b`, 'shownShort: a value is hidden as sent even when its shown form is under 4 characters');
        assert.strictEqual(act('ab cd', () => ['\tab\n']), 'ab cd', 'shownShort: a shown form under 4 characters does not hide ordinary text');
        // a joiner at the edge of a value is marked alone but kept beside an emoji (or a keycap) in the action: the value's shown form without its edge joiners is hidden
        const E = String.fromCodePoint(0x1F468);
        const JOINED: Array<[string, string, string]> = [
          ['ZWJ start', '\u200D' + E + A + '\u0001 ' + B, `${E}\u200D${E}${A}\u0001  ${B} y`],
          ['ZWJ end', A + '\u0001 ' + B + E + '\u200D', `x ${A}\u0001\n${B}${E}\u200D${E}`],
          ['FE0F end', A + '\u0001 ' + B + '1\uFE0F', `x ${A}\u0001\t${B}1\uFE0F\u20E3 y`],
          ['ZWJ both', '\u200D' + E + A + '  \u202E' + B + E + '\u200D', `${E}\u200D${E}${A} \u202E${B}${E}\u200D${E}`],
        ];
        for (const [name, v, action] of JOINED) {
          for (const out of through(action, [v])) assert.ok(!out.includes(A) && !out.includes(B), `shownJoiner ${name}: a write or export shows the value: ${JSON.stringify(out)}`);
        }
        // spec 120 2026-12-09 (review of PR 2392): a run of blanks is one blank, so this action holds the value as sent (its joiner too) and all of it is hidden
        assert.strictEqual(act(JOINED[0][2], () => [JOINED[0][1]]), `${E}${MARK} y`, 'shownJoiner: the value is hidden, the emoji before it stays');
        assert.strictEqual(act('\u200Dab\u200D cd', () => ['\u200Dab\u200D']), `${MARK} cd`, 'shownJoiner: a value of joiners and fewer than 4 other characters is hidden as sent');
        assert.strictEqual(act('ab cd', () => ['\u200Dab\u200D']), 'ab cd', 'shownJoiner: its 2-character core does not hide ordinary text');
        // several held values: the shown form of the second and third is hidden as well as the first
        for (const [name, c] of CHARS) {
          const v = A + c + ' ' + B;
          for (const values of [['other' + 'Held1', v], ['other' + 'Held1', 'other' + 'Held22', v], ['other' + 'Held1', v, 'other' + 'Held22']]) {
            for (const out of through(`x ${A}${c}\n\t${B} y`, values)) assert.ok(!out.includes(A) && !out.includes(B), `shownMany ${name}: held value ${values.indexOf(v) + 1} of ${values.length} shows: ${JSON.stringify(out)}`);
          }
        }
      }
      // a run of spaces right next to the 160-character cut
      for (const pad of [140, 150, 155, 158, 159, 160]) {
        const out = through('w'.repeat(pad) + '   ' + A + '  ' + B + ' end', [joined]);
        for (const o of out) assert.ok(!o.includes(joined) && !o.includes(A + ' ' + B), `cut${pad}: a value shows next to the cut: ${JSON.stringify(o.slice(120))}`);
        assert.ok(!out[0].includes(A), `cut${pad}: a piece of the value shows`);
      }
      // review of #2385 (round 4): whether the text was cut is decided as sent; marks and the one-line step can make a cut text look whole
      {
        const V = A + '\u0001 ' + B;
        // round 6: every character Durbar marks as hidden (`HIDDEN_CHARS`), alone, doubled with a tab, and before a mark; and more than one `…`
        const HIDDEN_TAILS: Array<[string, string]> = [0xFE0F, 0xFE0E, 0xFE00, 0x034F, 0x180B, 0xE0100, 0x115F, 0x3164, 0x17B4, 0xFFF0, 0x2800].flatMap((cp) => {
          const c = String.fromCodePoint(cp), n = 'U+' + cp.toString(16).toUpperCase();
          return [[n, c], [`${n}+TAB+${n}`, c + '\t' + c], [`${n}+SOH`, c + '\u0001']] as Array<[string, string]>;
        }).concat([['……', '…'], ['… …', ' …'], ['…ㅤ…', '\u3164…\u200B']]);
        const pad = (t: string, n = 202): string => 'w'.repeat(n - 1 - t.length) + ' ' + t;
        for (const [name, start] of [['shown', A + '\u0001  ' + B.slice(0, 3)], ['raw', V.slice(0, 13)]] as Array<[string, string]>) {
          const long = pad(start + '\t'.repeat(12));
          assert.ok(long.length === 202 && act(long, () => []).length < 200, `cutAsSent: the 202-character text shows shorter than 200 (${act(long, () => []).length})`);
          for (const out of through(long, [V])) assert.ok(!out.includes(A), `cutAsSent ${name} tabs: the start of a held value shows at the end of a cut text: ${JSON.stringify(out.slice(-60))}`);
          for (const [tn, tail] of [['BOM', '\uFEFF'], ['VT', '\v'], ['LS', '\u2028'], ['BOM+VT', '\uFEFF\v'], ['SOH', '\u0001'], ['ZWSP', '\u200B'], ['NEL', '\u0085'], ['ESC', '\u001b'], ['RLO', '\u202E'], ['SOH+ZWSP+TAB', '\u0001\u200B\t'], ['tag', '\u{E0001}'], ...HIDDEN_TAILS]) {
            for (const out of through(`x ${start}  …${tail}`, [V])) assert.ok(!out.includes(A), `cutAsSent ${name} …${tn}: the start of a held value shows before a cut mark: ${JSON.stringify(out.slice(-60))}`);
          }
        }
        assert.strictEqual(act(`x ${A}\u0001  exa  …\uFEFF`, () => [V]), `x ${MARK} …⟦U+FEFF⟧`, 'cutAsSent: the start is hidden, the cut mark and the mark after it stay');
        assert.strictEqual(act('x exam  …', () => []), 'x exam …', 'cutAsSent: nothing held, nothing hidden');
        assert.strictEqual(act('wwwww example' + 'SEC…\u0001', () => ['example' + 'SECRET99']), `wwwww ${MARK}…⟦U+0001⟧`, 'cutAsSent: a control character after the … does not hide the cut');
        assert.strictEqual(act('wwwww example' + 'SEC…\u3164', () => ['example' + 'SECRET99']), `wwwww ${MARK}…⟦U+3164⟧`, 'cutAsSent: a Hangul filler after the … does not hide the cut');
        assert.strictEqual(act('wwwww example' + 'SEC… …', () => ['example' + 'SECRET99']), `wwwww ${MARK}… …`, 'cutAsSent: two ellipses are a cut');
        assert.strictEqual(act('x example' + 'SEC…\uE000', () => ['example' + 'SECRET99']), 'x example' + 'SEC…\uE000', 'cutAsSent: a private-use character is not marked, so it is visible text after the …: not a cut');
        // linear: a long run of marks at the end of a long text (loose bound)
        const t0 = Date.now();
        act('w'.repeat(100_000) + '\u0001'.repeat(100_000), () => [V]);
        assert.ok(Date.now() - t0 < 5000, `cutAsSent: 200k characters with a long tail of marks in ${Date.now() - t0} ms`);
      }
      // several held values in one action: each is hidden, the first alone is not enough
      const [H1, H2, H3] = ['one' + 'Held1', 'two' + 'Held22', 'three' + 'Held333'];
      assert.strictEqual(act(`a ${H1} b ${H2}\tc ${H3} d ${H2}`, () => [H1, H2, H3]), `a ${MARK} b ${MARK} c ${MARK} d ${MARK}`, 'manyHeld: every held value is hidden, each time');
      assert.strictEqual(act(`${H3} ${H2}`, () => [H1, H2, H3]), MARK + ' ' + MARK, 'manyHeld: two values side by side');
      // an action that is not a string: a number is its digits (hidden when held), nothing is nothing, an object is its default text
      assert.strictEqual(act(12345678, () => ['12345678']), MARK, 'nonString: a held number is hidden');
      assert.strictEqual(act(12345678, () => []), '12345678', 'nonString: a number is its digits');
      assert.strictEqual(act(null), '', 'nonString: null is empty');
      assert.strictEqual(act({}, () => []), '[object Object]', 'nonString: an object is its default text');
      // the shared hidden-character module is missing in a tree: the neutral sentence, never the text
      assert.strictEqual(activityAction(`x ${HELD}`, () => [HELD], halfBase), NEUTRAL, 'sharedUnchecked: no shared hidden-character module shows the neutral sentence');
    }
    // fail closed: values that cannot be read, a marker that cannot load
    {
      assert.strictEqual(act(`x ${HELD}`, () => { throw new Error('unreadable'); }), NEUTRAL, 'getterOpen: a throwing getter shows raw text');
      assert.strictEqual(activityAction(`x ${HELD}`, () => [HELD], path.join(dir, 'no-such-tree', 'main')), NEUTRAL, 'markerMissing: no marker script shows text');
    }
    // the process-wide source (`setHeldSource`) is the default
    {
      setHeldSource(() => [HELD]);
      try { assert.ok(!activityAction(`y ${HELD}`, undefined, baseDir).includes(body(14)), 'defaultSource: the default getter is the process-wide held source'); } finally { setHeldSource(undefined); }
    }
    // mask, then cut: a token that straddles the old 2,000-character cut is masked whole (a long token before it shrinks the text so the rest is within the 160 characters shown)
    {
      const row = sanitizeActivityRow({ ...base, t: new Date().toISOString(), action: 'sk-' + 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7'.repeat(80).slice(0, 1975) + ' ' + tok }, {})!;
      assert.strictEqual(row.action, '[redacted] [redacted]', `#1295: mask before cut: ${row.action}`);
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
    // a held value is not a cost of speed: 200k characters, no value, stays quick (loose bound)
    {
      const t0 = Date.now();
      const out = act('run echo hello  world '.repeat(10_000));
      assert.ok(out.startsWith('run echo hello') && Date.now() - t0 < 5000, `a 220k-character action is read in a bounded time: ${Date.now() - t0} ms`);
    }
    // the build copies the marker script next to main; the built tree runs it
    {
      const root = path.join(__dirname, '..', '..');
      const copy = fs.readFileSync(path.join(root, 'scripts', 'copy-assets.js'), 'utf8');
      assert.ok(copy.includes("'mdplain.js'"), 'the build copies mdplain.js next to main');
      const distMain = path.join(root, 'dist', 'main');
      if (fs.existsSync(path.join(root, 'dist', 'renderer', 'mdplain.js')) && fs.existsSync(path.join(root, 'dist', 'shared', 'redact.js'))) {
        assert.strictEqual(activityAction('run npm test', () => [], distMain), 'run npm test', 'the built tree shows a plain command, not the neutral sentence');
        assert.ok(activityAction('a\u202Eb', () => [], distMain).includes('⟦U+202E⟧'), 'the built tree marks a bidi character');
      } else console.log('activity: no dist build here, the built-tree marker not checked');
    }
    // main's wiring: a permission row is logged as built from fields (FR-443); the other rows go through activityAction. CRLF checkouts read the same.
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.ts'), 'utf8');
    for (const eol of ['\n', '\r\n']) {
      const main = mainSrc.replace(/\r?\n/g, eol);
      assert.strictEqual(main.includes('\r\n'), eol === '\r\n', `the ${eol === '\n' ? 'LF' : 'CRLF'} variant has that line end`);
      assert.match(main, /const logActivity = [^\r\n]*\r?\n(?:[^\r\n]*\r?\n){0,3}?[^\r\n]*action: isPermissionDecision\(decision\) \? action : activityAction\(action\)/, `wiring: logActivity shows the words of a row that is not a permission answer (${eol === '\n' ? 'LF' : 'CRLF'})`);
      assert.ok(!/maskActivityAction|activitymask/.test(main), 'the activity mask is gone from main');
      assert.match(main, /const row = permissionActivity\(e\.permission\);\r?\n\s*if \(a && row\) logActivity\(a, row\.decision, row\.action\)/, `spec 120 FR-443: the permission handler logs the structured row (${eol === '\n' ? 'LF' : 'CRLF'})`);
      assert.ok(!/e\.permission\.summary/.test(main.slice(main.indexOf('const logActivity'), main.indexOf('const logActivity') + 2000)), 'spec 120 FR-443: no summary text reaches logActivity');
    }
    // mutants: a compiled copy of activityaction.js with one site changed; each must die at its own assert
    {
      const real = path.join(__dirname, '..', 'src', 'main', 'activityaction.js');
      const src = fs.readFileSync(real, 'utf8');
      const scenario = (o: (a: unknown, h?: () => readonly string[], b?: string) => string): void => {
        assert.ok(!o(`MCP server srv restarted with ${HELD} and plain words`).includes(HELD), 'heldShown: a held value is shown');
        const bidi = o('Loop note \u202Eevil\u200B end');
        assert.ok(bidi.includes('⟦U+202E⟧'), 'marksMissing: a bidi character is not marked');
        assert.ok(!/[\u202E\u200B]/.test(bidi), 'marksRaw: a hidden character is left raw');
        assert.strictEqual(o('line one\r\nline two\tend'), 'line one line two end', 'breakKept: a line break or tab is kept');
        assert.strictEqual(o(`a ${ODD} b`, () => [ODD]), `a ${MARK} b`, 'orderKept: marks were made before the held values were hidden');
        assert.strictEqual(o('a \tab\n b', () => ['\tab\n']), `a ${MARK} b`, 'orderKept: a value whose shown form is too short to hide was not hidden as sent');
        assert.strictEqual(o(`x ${HELD}`, () => { throw new Error('unreadable'); }), NEUTRAL, 'getterOpen: a throwing getter shows raw text');
        for (const sep of ['\v\n', '\u0001\t', '\f\r']) { const v = 'example' + 'AAA' + sep + 'example' + 'BBB'; assert.strictEqual(o(`restart ${v} done`, () => [v]), `restart ${MARK} done`, `convertFirst: a value with a break or control character inside is converted before it is hidden (${JSON.stringify(sep)})`); }
        for (const gap of ['  ', ' \t ', '   ']) assert.strictEqual(o(`x exampleAAA${gap}exampleBBB y`, () => ['exampleAAA exampleBBB']), `x ${MARK} y`, `finalHide: blanks collapsed after the hide rebuilt the value (${JSON.stringify(gap)})`);
        // spec 120 2026-12-09 (review of PR 2392): a run of blanks is one blank in every hide, so the cases the final hide alone catches are marks typed out
        assert.strictEqual(o('x exampleAAA\u0001exampleBBB y', () => ['exampleAAA⟦U+0001⟧exampleBBB']), `x ${MARK} y`, 'finalHide: the marks made the value as sent');
        assert.strictEqual(o('x exampleAAA⟦U+0001⟧exampleBBB y', () => ['exampleAAA\u0001exampleBBB']), `x ${MARK} y`, 'shownSame: text that shows as the held value (its mark typed out) is left');
        assert.strictEqual(o('\u{1F468}\u200D\u{1F468}exampleAAA⟦U+0001⟧exampleBBB y', () => ['\u200D\u{1F468}exampleAAA\u0001exampleBBB']), `\u{1F468}\u200D${MARK} y`, 'shownJoiner: the shown value without its edge joiner (its mark typed out) is left');
        assert.ok(!o('w'.repeat(173) + ' exampleAAA⟦U+0001⟧exa' + '\t'.repeat(12), () => ['exampleAAA\u0001exampleBBB']).includes('exampleAAA'), 'cutAsSent: a cut text that shows shorter than 200 shows the start of a held value (its mark typed out)');
        assert.strictEqual(o(`x exampleAAA\u0001  exampleBBB y`, () => ['exampleAAA\u0001 exampleBBB']), `x ${MARK} y`, 'shownSame: text that shows as the held value is left');
        assert.strictEqual(o(`x exampleAAA\u202E exampleBBB y`, () => ['exampleAAA\u202E\n\texampleBBB']), `x ${MARK} y`, 'shownSame: text that shows as the held value is left (value has more spacing)');
        assert.strictEqual(o(`\u{1F468}\u200D\u{1F468}exampleAAA\u0001  exampleBBB y`, () => ['\u200D\u{1F468}exampleAAA\u0001 exampleBBB']), `\u{1F468}${MARK} y`, 'shownJoiner: a value with an edge joiner shows beside an emoji');
        assert.strictEqual(o('a one' + 'Held1 b two' + 'Held22\tc', () => ['one' + 'Held1', 'two' + 'Held22']), `a ${MARK} b ${MARK} c`, 'manyHeld: only the first held value is hidden');
        assert.strictEqual(o(`x exampleAAA\u0001  exampleBBB y`, () => ['other' + 'Held1', 'exampleAAA\u0001 exampleBBB']), `x ${MARK} y`, 'shownMany: the shown form of a second held value is left');
        assert.strictEqual(o(`x exampleAAA\u202E\n exampleBBB y`, () => ['other' + 'Held1', 'other' + 'Held22', 'exampleAAA\u202E exampleBBB']), `x ${MARK} y`, 'shownMany: the shown form of a third held value is left');
        assert.strictEqual(o('x exampleAAA⟦U+0001⟧exampleBBB y', () => ['other' + 'Held1', 'exampleAAA\u0001exampleBBB']), `x ${MARK} y`, 'shownMany: the shown form of a second held value (its mark typed out) is left');
        assert.ok(!o('w'.repeat(173) + ' exampleAAA\u0001  exa' + '\t'.repeat(12), () => ['exampleAAA\u0001 exampleBBB']).includes('exampleAAA'), 'cutAsSent: a cut text that shows shorter than 200 shows the start of a held value');
        assert.ok(!o('x exampleAAA\u0001  exa  …\u2028', () => ['exampleAAA\u0001 exampleBBB']).includes('exampleAAA'), 'cutAsSent: a mark after the … shows the start of a held value');
        assert.strictEqual(o(12345678, () => ['12345678']), MARK, 'nonString: a number as the action is dropped');
        assert.strictEqual(o(`x ${HELD}`, () => [HELD], halfBase), NEUTRAL, 'sharedUnchecked: no shared module shows the text');
      };
      scenario((a, h, b) => activityAction(a, h ?? (() => [HELD]), b ?? baseDir)); // the real module passes every assert of the scenario
      const H1 = 'const hidden = (0, heldvalues_1.hideHeld)(text, values);';
      const R1 = 'return (0, heldvalues_1.hideHeld)(shown(hidden), last, { cut: (0, heldvalues_1.looksCut)(text) });';
      const L1 = 'const last = (0, heldvalues_1.shownForms)(values, shown);';
      const SH = "if (typeof md.hasShared === 'function' && !md.hasShared())\n            return heldvalues_1.HELD_UNCHECKED_NEUTRAL; // the list of hidden characters is missing: a mark could not be made\n        ";
      const BRK = "text.replace(/[\\t\\r\\n]+/g, ' ')";
      const mutants: Array<[string, Array<[string, string]>, RegExp]> = [
        ['activityHeldSkipped', [[H1, `const hidden = ${BRK};`], [R1, 'return shown(hidden);']], /heldShown/],
        ['activityMarkSkipped', [[R1, 'return (0, heldvalues_1.hideHeld)((0, activity_1.oneLine)(hidden, Infinity), last, { cut: (0, heldvalues_1.looksCut)(text) });']], /marksMissing/],
        ['activityMarkRaw', [[R1, "return (0, heldvalues_1.hideHeld)((0, activity_1.oneLine)(md.markHidden(hidden) + hidden.replace(/[^\\u202e\\u200b]/g, ''), Infinity), last, { cut: (0, heldvalues_1.looksCut)(text) });"]], /marksRaw/],
        ['activityBreakKept', [[R1, 'return (0, heldvalues_1.hideHeld)(md.markHidden(hidden), last, { cut: (0, heldvalues_1.looksCut)(text) });']], /breakKept/],
        ['activityMarkOrder', [[R1, 'return (0, heldvalues_1.hideHeld)(shown(text), last, { cut: (0, heldvalues_1.looksCut)(text) });']], /orderKept/],
        ['activityGetterOpen', [['return heldvalues_1.HELD_UNCHECKED_NEUTRAL;\n    }\n}', 'return String(action);\n    }\n}']], /getterOpen/],
        // breaks made spaces before the hide no longer change what it finds (a run of blanks is one blank, spec 120 2026-12-09); the mutant still drops the final hide
        ['activityConvertFirst', [[H1, `const hidden = (0, heldvalues_1.hideHeld)(${BRK}, values);`], [R1, 'return md.markHidden(hidden);']], /convertFirst|finalHide/],
        ['activityFinalHideDropped', [[R1, 'return shown(hidden);']], /finalHide/],
        ['activityDisplayedFormSkipped', [[L1, 'const last = values;']], /shownSame/],
        ['activityJoinerCoreSkipped', [[L1, "const last = values.flatMap((v) => (typeof v === 'string' ? [v, shown(v)] : []));"]], /shownJoiner/],
        ['activityCutOnShown', [['{ cut: (0, heldvalues_1.looksCut)(text) }', '{ cut: (0, heldvalues_1.looksCut)((0, activity_1.oneLine)(md.markHidden(hidden), Infinity)) }']], /cutAsSent/],
        ['activityShownFirstOnly', [[L1, L1.replace('(values,', '(values.slice(0, 1),')]], /shownMany/],
        ['activityFirstHeldOnly', [['const values = held();', 'const values = held().slice(0, 1);']], /manyHeld/],
        ['activityNonStringDropped', [['String(action)', "''"]], /nonString/],
        ['activitySharedUnchecked', [[SH, '']], /sharedUnchecked/],
      ];
      for (const [name, edits, says] of mutants) {
        let mutated = src;
        for (const [from, to] of edits) {
          assert.strictEqual(mutated.split(from).length, 2, `mutant ${name} applies once`);
          mutated = mutated.replace(from, () => to);
        }
        const copy = path.join(path.dirname(real), `activityaction.${name}.js`);
        fs.writeFileSync(copy, mutated);
        try {
          const m = require(copy) as { activityAction(a: unknown, h?: () => readonly string[], b?: string): string };
          assert.throws(() => scenario((a, h, b) => m.activityAction(a, h ?? (() => [HELD]), b ?? baseDir)), (e: Error) => says.test(e.message) || (assert.fail(`mutant ${name} died at the wrong assert: ${e.message}`), true), `mutant ${name} survived`);
        } finally { fs.rmSync(copy, { force: true }); }
      }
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
      const ALLOWED = new Set(['src/main/ipc/activity.ts', 'src/main/main.ts', 'src/main/activitystore.ts', 'src/main/activityaction.ts', /* oneLine only, no rows */ 'src/shared/activity.ts', 'src/shared/api.ts', 'src/preload/preload.ts', 'src/renderer/sim.ts', 'src/renderer/screens.js', 'src/renderer/activitytable.js',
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
