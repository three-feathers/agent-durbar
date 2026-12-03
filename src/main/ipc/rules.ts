/**
 * IPC for the general and floor rules (spec 114 T004, FR-007, FR-041): window-only channels, each checked with `fromApp(e)`; the app's own page
 * sends a scope and a text, never a path. The checks are in `rulesipc.ts` and `RulesStore` (unit tested without Electron). The channels are
 * refused under the simulator before this code runs (its page answers from `simRulesApi`). Rule text is never logged (FR-041).
 */
import { fromAppFrame as fromApp, ipcHandle } from '../ipcguard';
import { rulesGet, rulesPut, NOT_AVAILABLE } from '../rulesipc';
import type { RulesStore } from '../rulesstore';

export interface RulesIpcDeps {
  /** created when the app is ready: read when a handler runs */
  getStore(): RulesStore | undefined;
}

export function register(deps: RulesIpcDeps): void {
  const store = deps.getStore;
  ipcHandle('rules:get', (e) => (!fromApp(e) ? { ok: false, error: NOT_AVAILABLE } : rulesGet(store())));
  ipcHandle('rules:put', (e, scope: unknown, text: unknown) => (!fromApp(e) ? { ok: false, error: NOT_AVAILABLE } : rulesPut(store(), scope, text)));
}
