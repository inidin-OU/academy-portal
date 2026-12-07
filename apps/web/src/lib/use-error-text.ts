"use client";

import { useCallback, useRef } from "react";
import { ApiRequestError } from "./api-base";
import { useI18n } from "./i18n";

/**
 * Turns an API or network error into a friendly, translated sentence.
 *
 * The function stays the same for the life of the component and reads the texts of the latest
 * render: the visitor's language loads right after the first render, and an effect that lists
 * `errorText` as a dependency (a load, a subscription) must not run a second time because of that.
 */
export function useErrorText() {
  const i18n = useI18n();
  const latest = useRef(i18n);
  // oxlint-disable-next-line react/refs -- the latest texts, read when an error is turned into words
  latest.current = i18n;
  return useCallback((err: unknown): string => {
    const { maybe, t } = latest.current;
    if (err instanceof ApiRequestError) {
      if (err.status === 0) return t("errors.network");
      // Some texts quote what the server learned ({detail}), e.g. what Microsoft answered.
      const text =
        maybe(`errors.${err.code}`, { detail: err.message }) ??
        maybe(`evidence.errors.${err.code}`) ??
        maybe(`creative.errors.${err.code}`) ??
        maybe(`community.errors.${err.code}`) ??
        (err.status >= 500 ? t("errors.generic") : err.message || t("errors.generic"));
      // Errors that name people (e.g. those a course can't be assigned to) list them.
      const people = (err.details as { people?: { name: string }[] } | undefined)?.people;
      return Array.isArray(people) && people.length ? `${text} ${people.map((p) => p.name).join(", ")}` : text;
    }
    if (err instanceof TypeError) return t("errors.network"); // fetch failed
    return t("errors.generic");
  }, []);
}
