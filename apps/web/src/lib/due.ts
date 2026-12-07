/**
 * A deadline as the web shows it (ADR 0535, W2). A date alone (`dueOn`) ends at 24:00 in each learner's own zone, so
 * it is shown as that calendar day, the same everywhere. An instant (`dueAt`) is shown in the viewer's zone. Null
 * without either.
 */
export function dueText(
  due: { dueAt: string | null; dueOn?: string | null },
  locale: string,
  date: (value: string) => string,
): string | null {
  if (due.dueOn)
    return new Date(`${due.dueOn}T12:00:00Z`).toLocaleDateString(locale, { dateStyle: "medium", timeZone: "UTC" });
  return due.dueAt ? date(due.dueAt) : null;
}
