"use client";

import { useCallback, useRef, useState } from "react";
import { ApiRequestError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** Friendly, translated text for errors of live-session actions (session-specific codes first). */
export function useLiveErrorText() {
  const { maybe } = useI18n();
  const errorText = useErrorText();
  // Stable like useErrorText: an effect that lists it runs once, not on every render; the texts are
  // those of the latest render.
  const latest = useRef(maybe);
  // oxlint-disable-next-line react/refs -- the latest texts, read when an error is turned into words
  latest.current = maybe;
  return useCallback(
    (err: unknown): string =>
      (err instanceof ApiRequestError && latest.current(`live.errors.${err.code}`)) || errorText(err),
    [errorText],
  );
}

/** Runs an action, surfacing a friendly error message instead of throwing. */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const errorText = useLiveErrorText();
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return { error, run };
}
