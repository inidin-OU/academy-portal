import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The region of the organisation whose work is being done (ADR 0514): a person's request, or a job on
 * one organisation's document. `redact` and the documents' removal of people read it, so no caller has
 * to pass it on. Kept apart from the lookup (./region.ts), so the table reader's sandboxed bundle
 * needs no database code.
 */
const store = new AsyncLocalStorage<{ region: string | null }>();

/** The region of the work being done; undefined outside such work or when none is known. */
export const currentRegion = (): string | undefined => store.getStore()?.region ?? undefined;

/** Runs `fn` with a region. */
export const withRegion = <T>(region: string | null, fn: () => T): T => store.run({ region }, fn);
