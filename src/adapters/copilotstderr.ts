/**
 * Spec 120 T569 (FR-444, FR-450): the Copilot SDK copies every stderr line of the Copilot runtime it starts to Durbar's own stderr, as
 * `[CLI subprocess] <line>` (`@github/copilot-sdk` 1.0.24 `dist/client.js` `startCLIServer`, stdio connection: one
 * `process.stderr.write` per line, on every stderr chunk, with no option to turn it off: the SDK has no stderr, `onStderr` or quiet
 * option, `logLevel` only adds lines, and the runtime's stderr pipe is fixed). Those lines are the agent app's text, so Durbar puts
 * a filter in front of the stream: a write that starts with that prefix is replaced by one line of facts (its length in characters),
 * the same rule as Durbar's own lines (FR-444); every other write passes unchanged. No node_modules patch: the SDK still reads the
 * runtime's stderr itself (its start errors carry it, and the pipe is drained, so the runtime never blocks on a full pipe).
 * Limit: the filter knows the SDK's prefix; `test:marker-adapters` runs the real SDK on a fake runtime, so an SDK update that changes
 * the prefix or the way it writes fails that test.
 */

/** What the SDK puts before each copied runtime line (1.0.24). */
export const RUNTIME_STDERR_PREFIX = '[CLI subprocess] ';

/** Marks a write function this module made, so a second install on the same stream adds no second filter. */
const FILTERED = Symbol.for('durbar.copilotRuntimeStderrFilter');

type Write = NodeJS.WriteStream['write'];

/** The line that replaces one copied write: fixed words and the line's length in characters (code points), never the text. */
export function runtimeStderrFacts(chunk: string): string {
  const line = chunk.slice(RUNTIME_STDERR_PREFIX.length).replace(/\r?\n$/, '');
  const n = [...line].length;
  return `[copilot runtime] a stderr line: ${n} character${n === 1 ? '' : 's'}\n`;
}

/** The text of a write's chunk when it can be read as text (a string, or bytes read as UTF-8 for the prefix check only). */
function chunkText(chunk: unknown): string | undefined {
  if (typeof chunk === 'string') return chunk;
  if (chunk instanceof Uint8Array) return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString('utf8');
  return undefined;
}

/**
 * Puts the filter in front of `stream.write` (Durbar passes `process.stderr`). Once per write function: a second call on a stream that
 * already has it does nothing. Returns a function that takes it off again (tests), only while it is still the stream's write function.
 */
export function installRuntimeStderrFilter(stream: NodeJS.WriteStream): () => void {
  const before = stream.write as Write & { [FILTERED]?: true };
  if (before[FILTERED]) return () => undefined;
  const filtered = function (this: NodeJS.WriteStream, chunk: unknown, a?: unknown, b?: unknown): boolean {
    const text = chunkText(chunk);
    if (text !== undefined && text.startsWith(RUNTIME_STDERR_PREFIX)) {
      const done = typeof a === 'function' ? a : typeof b === 'function' ? b : undefined;
      return (before as (c: string, cb?: unknown) => boolean).call(this, runtimeStderrFacts(text), done);
    }
    // eslint-disable-next-line prefer-rest-params
    return (before as (...x: unknown[]) => boolean).apply(this, Array.prototype.slice.call(arguments));
  } as unknown as Write & { [FILTERED]?: true };
  filtered[FILTERED] = true;
  stream.write = filtered;
  return () => {
    if (stream.write === filtered) stream.write = before;
  };
}
