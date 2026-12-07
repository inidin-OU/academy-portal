import type { ReactNode } from "react";

/** One setting on one line: what it is, its current value, the button that changes it. */
export function SettingRow({
  label,
  value,
  action,
  id,
  testId,
}: {
  label: ReactNode;
  value: ReactNode;
  action?: ReactNode;
  id?: string;
  testId?: string;
}) {
  return (
    <div id={id} data-testid={testId} className="flex scroll-mt-20 flex-wrap items-center gap-x-4 gap-y-1 py-3">
      <span className="w-40 shrink-0 text-sm font-medium text-slate-700 dark:text-slate-300">{label}</span>
      <span className="min-w-0 flex-1 text-sm text-slate-600 dark:text-slate-400">{value}</span>
      {action && <span className="flex shrink-0 flex-wrap items-center gap-2">{action}</span>}
    </div>
  );
}

/** Rows one under the other, a thin line between them (a row with its notes counts as one). */
export const ROWS = "divide-y divide-slate-100 py-1 dark:divide-slate-800";

/** A status line under a row: what just happened (saved, sent). */
export function RowNotice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="py-1 text-sm text-teal-700 dark:text-teal-300">
      {children}
    </p>
  );
}
