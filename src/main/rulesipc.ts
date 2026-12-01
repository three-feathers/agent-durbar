/**
 * Spec 114 FR-007, FR-041 (T004): what `rules:get` and `rules:put` answer, with no Electron, so a test can drive them. Every argument is checked
 * here and in the store; an error names the field, never the value (a rules text may hold anything the person typed). Any throw answers one
 * fixed text: no message, no value, no stack. Nothing here logs.
 */
import type { RulesStore } from './rulesstore';
import { SAVE_FAILED } from './rulesstore';
import { entryView } from '../shared/rules';
import type { RulesState, RulesPutResult } from '../shared/rules';

export const NOT_AVAILABLE = 'Rules are not available.';
const NO_STATE: RulesState = { general: entryView(undefined), floors: [], blocked: true };

export function rulesGet(store: RulesStore | undefined): RulesState {
  try { return store ? store.get() : { ...NO_STATE }; } catch { return { ...NO_STATE }; }
}

/** A floor id is short; anything longer is no scope. The text is judged by `checkRulesText` inside the store (size before any costly step). */
export function rulesPut(store: RulesStore | undefined, scope: unknown, text: unknown): RulesPutResult {
  if (!store) return { ok: false, error: NOT_AVAILABLE };
  if (typeof scope !== 'string' || scope.length > 64) return { ok: false, error: 'Scope: use general or a floor that exists.' };
  if (typeof text !== 'string') return { ok: false, error: 'Rules: use text.' };
  try { return store.put(scope, text); } catch { return { ok: false, error: SAVE_FAILED }; }
}
