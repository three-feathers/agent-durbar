/**
 * Spec 120 T569: a fake Copilot runtime for `test:marker-adapters`. The real Copilot SDK starts it as its runtime (through
 * `COPILOT_CLI_PATH`, a `.js` file is run with Node), so the SDK's own copy of the runtime's stderr runs on what it writes. It speaks no
 * protocol: it writes the chunks of `DURBAR_FAKE_RUNTIME_STDERR` (a JSON list, made by the test at run time) to stderr one by one, a
 * little apart so each arrives as its own chunk, then exits with code 3, so the SDK's start fails. No network, no agent app, no credits.
 */
'use strict';
const chunks = JSON.parse(process.env.DURBAR_FAKE_RUNTIME_STDERR || '[]');
let i = 0;
function next() {
  if (i < chunks.length) {
    process.stderr.write(chunks[i++]);
    setTimeout(next, 40);
  } else {
    setTimeout(() => process.exit(3), 300);
  }
}
process.stdin.resume(); // the SDK writes its first request to stdin; read and ignore it
next();
