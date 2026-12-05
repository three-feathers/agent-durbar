/**
 * Developer/test hooks (spec 010 FR-017..FR-020). Every `DURBAR_*` environment variable is a hook
 * (simulator, driver, log, picker answers, user-data override, ...). A packaged build ignores all of them
 * unless the explicit opt-in `DURBAR_DEV=1` is set. Pure: no Electron import, so it is unit-tested.
 * Main-process code must read hooks only from the object returned here, never from `process.env.DURBAR_*`.
 */
export type DevEnv = Readonly<Record<string, string | undefined>>;

/** The only accepted opt-in value is the exact string "1". */
export const DEV_OPT_IN = 'DURBAR_DEV';

/** True when hooks are honored: always when not packaged; when packaged only with DURBAR_DEV=1. */
export function hooksEnabled(env: NodeJS.ProcessEnv, isPackaged: boolean): boolean {
  return !isPackaged || env[DEV_OPT_IN] === '1';
}

/** The `DURBAR_*` variables the app may read (empty in a packaged build without the opt-in). */
export function devEnv(env: NodeJS.ProcessEnv, isPackaged: boolean): DevEnv {
  if (!hooksEnabled(env, isPackaged)) return {};
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) if (k.startsWith('DURBAR_')) out[k] = v;
  return out;
}

/** Packaged build with the opt-in: say so once (stderr), so nobody runs a release with a back door by accident. */
export function devWarning(env: NodeJS.ProcessEnv, isPackaged: boolean): string | undefined {
  return isPackaged && env[DEV_OPT_IN] === '1' ? 'Agent Durbar: developer hooks are ACTIVE in this packaged build (DURBAR_DEV=1).' : undefined;
}

/**
 * Spec 010 FR-507 (issue #2280): a packaged build without the opt-in ignores `DURBAR_SIM`, so the run is a real one with the installed apps'
 * accounts. Say so once (stderr) when `DURBAR_SIM` is set there, so nobody takes a "simulator" picture of real account data.
 */
export function simIgnoredWarning(env: NodeJS.ProcessEnv, isPackaged: boolean): string | undefined {
  if (hooksEnabled(env, isPackaged) || (env.DURBAR_SIM ?? '').trim() === '') return undefined;
  return 'Agent Durbar: DURBAR_SIM is ignored in a packaged build without DURBAR_DEV=1. This is a REAL run with your real agent apps and accounts: take no simulator pictures from it.';
}

/**
 * Spec 099 (*Changes*, Phase 3 gate): the test-only switch for Autopilot while `AUTOPILOT_WIRED` is false: a simulator or driver run from source. Deliberately not `hooksEnabled`:
 * `DURBAR_DEV=1` does not open it, and no other variable does, because `isPackaged` alone decides. A plain `npm start` does not open it either.
 */
export function autopilotTestGate(env: NodeJS.ProcessEnv, isPackaged: boolean): boolean {
  if (isPackaged) return false;
  return env.DURBAR_AUTOPILOT_TEST === '1' && (!!env.DURBAR_SIM || !!env.DURBAR_DRIVER);
}
