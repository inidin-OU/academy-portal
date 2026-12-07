"use client";

/** Running a Pro action: busy while it runs, its error after. */

import { useCallback, useState } from "react";
import { useErrorText } from "@/lib/use-error-text";

export type Run = (action: () => Promise<unknown>) => Promise<void>;
export function useRun(): { run: Run; busy: boolean; error: string | null } {
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const run = useCallback<Run>(
    async (action) => {
      setBusy(true);
      setError(null);
      try {
        await action();
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  return { run, busy, error };
}
