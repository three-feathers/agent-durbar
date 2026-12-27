/**
 * Spec 120 T560 slice 5: for a test that runs an MCP sink (`src/main/mcpshown.ts`). The sinks load the window's marker (`mdplain.js`) through `rendererScript`, which looks for
 * `../renderer/mdplain.js` beside the compiled `main` folder; the compiled test tree (`dist-scripts/src`) has none, so it is copied there (atomically: suites run in parallel), and
 * the copy finds the compiled shared list of hidden characters beside it (`../shared/redact.js`). Import this first. `BASE` is that `main` folder, for a sink that takes a `baseDir`.
 */
import * as fs from 'fs';
import * as path from 'path';

export const BASE = path.join(__dirname, '..', 'src', 'main');
const dest = path.join(__dirname, '..', 'src', 'renderer', 'mdplain.js');
const from = path.join(__dirname, '..', '..', 'src', 'renderer', 'mdplain.js');
if (!fs.existsSync(dest) || fs.statSync(dest).mtimeMs < fs.statSync(from).mtimeMs) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.tmp-${process.pid}`;
  fs.copyFileSync(from, tmp);
  fs.renameSync(tmp, dest);
}
