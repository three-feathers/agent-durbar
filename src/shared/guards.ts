/**
 * Small type guards shared by the adapters, main and the shared modules (tech-debt pass 2026-10-21: the same `isObj` was
 * defined in 14 files). Pure, no dependencies. Only exact equivalents live here; a guard with different rules (for example
 * a number check that allows negatives) stays where it is used, under its own name.
 */

/** A plain object (not null, not an array). */
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A non-empty string, or undefined. */
export const nonEmptyStr = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/**
 * Spec 058 (#2217): a map keyed by a server, tool or folder name is read and written as an OWN key, so `constructor`, `toString`,
 * `hasOwnProperty`, `valueOf` read as "not there" (not as the inherited function) and `__proto__` is an ordinary key (not the prototype).
 */
export const hasOwn = (o: object | null | undefined, key: string): boolean => o != null && Object.prototype.hasOwnProperty.call(o, key);
export const ownGet = <T>(o: Readonly<Record<string, T>> | null | undefined, key: string): T | undefined => (hasOwn(o, key) ? (o as Record<string, T>)[key] : undefined);
export const setOwn = <T>(o: Record<string, T>, key: string, value: T): void => {
  Object.defineProperty(o, key, { value, writable: true, enumerable: true, configurable: true });
};
