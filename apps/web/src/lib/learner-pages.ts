/**
 * Pages of an organisation's own people that a learner from its catalog (ADR 0023) doesn't see: its groups, teams,
 * reports, evidence and people. Classes are not among them: public and private classes take learners too (ADR 0085),
 * and `/v1/me/classes` shows a learner only those.
 */
export const INTERNAL_PAGES = ["/hubs", "/my-team", "/reports", "/evidence", "/development", "/people"];

/** Whether the path is one of the pages or below one. */
export const isUnder = (pathname: string, pages: readonly string[]) =>
  pages.some((p) => pathname === p || pathname.startsWith(`${p}/`));
