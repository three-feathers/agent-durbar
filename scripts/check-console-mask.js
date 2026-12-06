#!/usr/bin/env node
/**
 * Spec 012 FR-080 delta 2026-11-01 (T137, issue #1009): outside `src/renderer` (whose console is only its own developer tools), nothing printed may carry a value that is not masked.
 * Read from the TypeScript syntax tree, so spacing, comments and `console["warn"]` make no difference. Every argument of a `console.*` call, or of `process.stdout.write` or
 * `process.stderr.write`, must be fixed text or one direct `redact(...)` call (`redact(a) + b` is refused). `console` and those streams may not be used any other way: no alias
 * (`const c = console`, `const { warn } = console`), no callback (`f(console.warn)`), no `console['warn']`.
 * One use is allowed (spec 120 T569): `process.stderr` as the only argument of `installRuntimeStderrFilter(...)`, only in `src/adapters/copilot.ts`, only once, only when that
 * file imports the name from `./copilotstderr` and declares nothing else of that name (`src/adapters/copilotstderr.ts` puts a filter in front of the stream's `write` that
 * turns the Copilot runtime's copied lines into their length; `test:marker-adapters` plants a marker through it).
 * Limits, not caught (this is a guard against slips, not against a determined author; a reviewer still reads the code): `globalThis.console.warn`, `const { stderr } = process`,
 * `const p = process; p.stderr.write`, `import c from "console"`, `require("console").warn`, `require("fs").writeSync(2, x)`, and a local function that happens to be named `redact`; and, for the one allowance above, what
 * `./copilotstderr`'s `installRuntimeStderrFilter` does with the stream (this check trusts the name; the filter's behaviour is `test:marker-adapters`'s).
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const fixed = (n) => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n);
const masked = (n) => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'redact';
const unwrap = (n) => { let x = n; while (ts.isParenthesizedExpression(x) || ts.isAsExpression(x) || ts.isNonNullExpression(x)) x = x.expression; return x; };
const isProcess = (n) => ts.isIdentifier(n) && n.text === 'process';
/** Spec 120 T569: the one file where `installRuntimeStderrFilter(process.stderr)` is allowed. */
const FILTER_FILE = 'src/adapters/copilot.ts';
const FILTER_NAME = 'installRuntimeStderrFilter';
/** True when the file imports the filter from `./copilotstderr` and declares nothing else of that name (no local function, variable, parameter or class). */
function filterImported(sf) {
  let imported = false, other = false;
  const walk = (n) => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && n.moduleSpecifier.text === './copilotstderr') {
      const b = n.importClause && n.importClause.namedBindings;
      if (b && ts.isNamedImports(b) && b.elements.some((e) => e.name.text === FILTER_NAME && !e.propertyName)) imported = true;
    } else if (!ts.isImportSpecifier(n) && n.name && ts.isIdentifier(n.name) && n.name.text === FILTER_NAME && (ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isClassDeclaration(n) || ts.isMethodDeclaration(n) || ts.isBindingElement(n) || ts.isFunctionExpression(n) || ts.isImportClause(n) || ts.isNamespaceImport(n))) other = true;
    else if (ts.isImportSpecifier(n) && n.name.text === FILTER_NAME && !(ts.isStringLiteral(n.parent.parent.parent.moduleSpecifier) && n.parent.parent.parent.moduleSpecifier.text === './copilotstderr')) other = true;
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return imported && !other;
}
/** Spec 120 T569: `installRuntimeStderrFilter(process.stderr)`, the stream as the call's only argument. */
const filterArg = (n) => ts.isCallExpression(n.parent) && n.parent.arguments.length === 1 && n.parent.arguments[0] === n && ts.isIdentifier(n.parent.expression) && n.parent.expression.text === 'installRuntimeStderrFilter' && ts.isPropertyAccessExpression(n) && n.name.text === 'stderr';
const isStream = (n) => (ts.isPropertyAccessExpression(n) && isProcess(unwrap(n.expression)) && /^std(?:out|err)$/.test(n.name.text)) || (ts.isElementAccessExpression(n) && isProcess(unwrap(n.expression)));

/** Every problem in one file's text, as `line: why`. */
function problems(text, name = 'x.ts') {
  const sf = ts.createSourceFile(name, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const out = [];
  const filterOk = name.replace(/\\/g, '/').endsWith(FILTER_FILE) && filterImported(sf);
  let filterUses = 0;
  const say = (n, why) => out.push(`${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}: ${why}`);
  const checkCall = (call, what) => {
    if (!call.arguments.map(unwrap).every((a) => fixed(a) || masked(a))) say(call, `${what} carries a value outside one redact() call`);
  };
  const visit = (n) => {
    if (ts.isIdentifier(n) && n.text === 'console') {
      const p = n.parent;
      const member = ts.isPropertyAccessExpression(p) && p.expression === n;
      const isName = (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n);
      if (!isName) {
        if (member && ts.isCallExpression(p.parent) && p.parent.expression === p) checkCall(p.parent, `console.${p.name.text}`);
        else say(n, 'console used other than as console.method(...)');
      }
    }
    if (isStream(n)) {
      const w = n.parent;
      const call = ts.isPropertyAccessExpression(w) && w.expression === n && w.name.text === 'write' && ts.isCallExpression(w.parent) && w.parent.expression === w ? w.parent : undefined;
      if (call) checkCall(call, 'a process stream');
      else if (!(filterOk && filterArg(n) && ++filterUses === 1)) say(n, 'process.stdout or stderr used other than as .write(...)');
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

function tsFiles(dir, skip) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== skip) out.push(...tsFiles(p, skip)); } else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

if (require.main === module) {
  const BAD = ['console.warn(x);', 'console.error("a", err);', 'console.log(`a ${b}`);', 'f(console.warn);', 'console.info(redact(a), b);', 'console.warn(err.message);', 'console.warn(redact(a)+b);', 'console.dir(x);', 'console.table(x);', 'console.assert(x);', 'console.group(x);', 'console.timeLog(x);', 'console["warn"](x);', 'console . warn ( x );', 'console\n  .warn(x);', 'console/* a */.warn(x);', 'const c = console;', 'const { warn } = console;', 'const w = console.warn; w(x);', '(console).warn(x);', 'console.warn(/* redact( */ x);', 'process.stderr.write(x);', 'process.stdout.write(`a${b}`);', 'const e = process.stderr;', 'process["stderr"].write(x);', 'other(process.stderr);', 'installRuntimeStderrFilter(process.stdout);', 'installRuntimeStderrFilter(process.stderr, x);', 'o.installRuntimeStderrFilter(process.stderr);', 'installRuntimeStderrFilter(process.stderr);', 'const s = "x"; /* */ console.warn(s); // console.warn("a")'];
  const GOOD = ['console.warn("fixed");', "console.log('a, (b)');", 'console.warn(redact(`a ${b}`));', 'console.error("a", redact(e instanceof Error ? e.message : e));', '// console.warn(x)', '/* console.warn(x) */', 'const s = "console.warn(x)";', 'console.log(`plain $5`);', 'process.stderr.write(redact(x));', 'const o = { console: 1 }; o.console;', 'console.warn(redact(x) as string);'];
  // the T569 allowance: only in src/adapters/copilot.ts, only once, only the name imported from ./copilotstderr ([text, file])
  const IMP = "import { installRuntimeStderrFilter } from './copilotstderr';\n";
  const FILTER_GOOD = [[`${IMP}installRuntimeStderrFilter(process.stderr);`, 'src/adapters/copilot.ts'], [`${IMP}installRuntimeStderrFilter(process.stderr);`, 'C:\\r\\src\\adapters\\copilot.ts']];
  const FILTER_BAD = [
    [`${IMP}installRuntimeStderrFilter(process.stderr);`, 'src/adapters/claude.ts'],
    ['installRuntimeStderrFilter(process.stderr);', 'src/adapters/copilot.ts'],
    ['function installRuntimeStderrFilter(s) { s.write(secret); }\ninstallRuntimeStderrFilter(process.stderr);', 'src/adapters/copilot.ts'],
    [`${IMP}function f() { const installRuntimeStderrFilter = (s) => s.write(secret); installRuntimeStderrFilter(process.stderr); }`, 'src/adapters/copilot.ts'],
    ["import { installRuntimeStderrFilter } from './other';\ninstallRuntimeStderrFilter(process.stderr);", 'src/adapters/copilot.ts'],
    ["import { x as installRuntimeStderrFilter } from './copilotstderr';\ninstallRuntimeStderrFilter(process.stderr);", 'src/adapters/copilot.ts'],
    [`${IMP}installRuntimeStderrFilter(process.stderr);\ninstallRuntimeStderrFilter(process.stderr);`, 'src/adapters/copilot.ts'],
  ];
  for (const [t, f] of FILTER_BAD) if (!problems(t, f).length) { console.error(`check-console-mask: should refuse in ${f}: ${t}`); process.exit(1); }
  for (const [t, f] of FILTER_GOOD) if (problems(t, f).length) { console.error(`check-console-mask: should allow in ${f}: ${t}: ${problems(t, f)}`); process.exit(1); }
  for (const b of BAD) if (!problems(b).length) { console.error(`check-console-mask: should refuse ${b}`); process.exit(1); }
  for (const g of GOOD) if (problems(g).length) { console.error(`check-console-mask: should allow ${g}: ${problems(g)}`); process.exit(1); }
  const root = path.join(__dirname, '..', 'src');
  const found = [];
  for (const f of tsFiles(root, 'renderer')) for (const p of problems(fs.readFileSync(f, 'utf8'), f)) found.push(`${path.relative(root, f)}:${p}`);
  if (found.length) { console.error(`check-console-mask: unmasked output (wrap the value in redact()):\n${found.join('\n')}`); process.exit(1); }
  console.log('check-console-mask ok');
}
module.exports = { problems };
