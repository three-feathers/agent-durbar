/**
 * Spec 120 T570 (FR-444): main's handlers for an uncaught exception and an unhandled promise rejection. Without them Electron prints the
 * error's message and stack (checked 2026-12-06 on Electron 44.9.1, Linux, a probe app, no Durbar code): an unhandled rejection gives
 * Node's `UnhandledPromiseRejectionWarning` with the stack on stderr and the app runs on; an uncaught exception shows Electron's error box
 * ("A JavaScript error occurred in the main process") with the stack, which before the app is ready on Linux goes to stderr instead, and
 * the app runs on. A handler of Durbar's own turns Electron's box off (Electron shows it only when no other handler is installed).
 *
 * So these handlers keep Electron's behaviour and change only the text: one log line through `logFailed` (the place, the class name and a
 * code, never the message or stack), and for an uncaught exception the same error box with fixed words and those facts, so a crash is
 * never silent. The app runs on as before (no exit here), so the crash marker keeps its meaning: it is removed only on a normal exit.
 * No Electron here (the box comes in through `showErrorBox`), so `test:marker-logs` runs it with fakes.
 */
import { errorFacts } from '../shared/errorfacts';
import { logFailed } from './ipcerror';

/** Electron's own title for the box, kept so the person sees the same box as before. */
export const UNCAUGHT_TITLE = 'A JavaScript error occurred in the main process';

/** The box's text: fixed words and the class name and code (`errorFacts`), never the message or stack. */
export function uncaughtBoxText(err: unknown): string {
  return `Uncaught exception: ${errorFacts(err)}.\nAgent Durbar keeps running. If something no longer works, quit it and start it again.`;
}

export interface UncaughtDeps {
  /** `process.on` in main. */
  on: (event: 'uncaughtException' | 'unhandledRejection', fn: (value: unknown) => void) => void;
  /** Electron's `dialog.showErrorBox` (safe before the app is ready; on Linux it then writes to stderr). */
  showErrorBox: (title: string, content: string) => void;
}

/** Installs both handlers once, as early as main can (main.ts, before the app is ready). Neither handler ever throws. */
export function installUncaughtHandlers(d: UncaughtDeps): void {
  let inBox = false;
  d.on('uncaughtException', (err) => {
    try {
      logFailed('[main] uncaught exception', err);
      if (inBox) return; // an error thrown while the box is up is logged, not boxed again
      inBox = true;
      try { d.showErrorBox(UNCAUGHT_TITLE, uncaughtBoxText(err)); } finally { inBox = false; }
    } catch { /* a throw inside this handler would end the process with Node's own print of it */ }
  });
  d.on('unhandledRejection', (reason) => {
    try { logFailed('[main] unhandled promise rejection', reason); } catch { /* as above */ }
  });
}
