/**
 * Spec 120 FR-443 / T550: the one shape of a tool name that is kept as text: letters, digits, `_`, `.`, `-`, at most 64 (as MCP names them).
 * The activity log (`activity.ts`) and the tool usage file (`toolusage.ts`) both take it from here, so there is one rule (FR-031).
 * A neutral module: it imports nothing, so reading it is not reading activity rows.
 */
export const NAME = '[A-Za-z0-9_.-]{1,64}';
const WHOLE_NAME = new RegExp(`^${NAME}$`);
/** Whether the whole string is a name in that shape. */
export const isActivityName = (v: unknown): v is string => typeof v === 'string' && WHOLE_NAME.test(v);
