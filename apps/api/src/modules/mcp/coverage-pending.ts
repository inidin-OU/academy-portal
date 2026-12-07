/**
 * Routes still waiting for their MCP tool (ADR 0175). Every route of the API has a
 * tool or an exclusion with its reason in `coverage.ts`, so this list is empty and must stay so: a
 * new route gets its tool (or its exclusion) in the same change. The coverage test still reads it.
 */
export const PENDING: Readonly<Record<string, readonly string[]>> = {};
