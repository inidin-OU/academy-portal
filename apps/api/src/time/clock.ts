// The one source of "now" for calendar boundaries (portal ADR 0535). The console keeps an exact copy of this file
// (the copy guard, portal ADR 0568).

/**
 * The current instant. Code that cuts a day, a month or a deadline takes it from here, so a test fixes it in one
 * place (vi.setSystemTime, test/time.ts) and the boundaries follow. The scattered `new Date()` and `Date.now()`
 * move here with the bundles that fix each stage.
 */
export function now(): Date {
  return new Date();
}
