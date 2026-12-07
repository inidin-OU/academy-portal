/**
 * A topic's or a version's revision (ADR 0530 part 3): its `updated_at` to the microsecond, as text
 * from the database. It never passes through a JavaScript `Date`, which ends at the millisecond
 * (ADR 0520): two changes within one millisecond still have different revisions.
 */
export const REVISION_FORMAT = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';

/** What a revision looks like: 2026-12-02T10:00:00.123456Z. */
export const REVISION_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
