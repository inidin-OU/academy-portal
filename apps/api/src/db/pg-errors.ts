// PostgreSQL error codes the code reacts to, read in one place (ADR 0615).

/**
 * A row that another row still points to, or a reference to a row that isn't there.
 *
 * PostgreSQL 18 reports a foreign key declared `on delete restrict` (or `on update restrict`) as
 * restrict_violation, 23001; up to 17 that was foreign_key_violation, 23503, like every other foreign key.
 * Deleting an organisation that a lab node still names (lab_nodes.tenant_id … on delete restrict) is one such
 * case. Code that answers "still referenced" checks this function, never one code: test/pg-errors.test.ts
 * refuses a bare "23503" anywhere else in src/.
 */
export function isForeignKeyViolation(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code === "23503" || code === "23001";
}
