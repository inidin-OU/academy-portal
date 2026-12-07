"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ILLEGAL_CATEGORIES,
  TERMS_CATEGORIES,
  type NoticeCategory,
  type NoticeGround,
  type NoticeItemKind,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText, Field, Select, Textarea } from "@/components/ui";

/*
 * The one report dialog for every kind of content people see (ADR 0332, Art. 16 DSA): the item,
 * why (illegal, with its kind, or against the terms of use), an explanation and the statement of
 * good faith. Name and email come from the account. A person looks at every report; the receipt
 * and the decision reach the reporter by email.
 */

const CATEGORIES: Record<NoticeGround, readonly NoticeCategory[]> = {
  illegal: ILLEGAL_CATEGORIES,
  terms: TERMS_CATEGORIES,
};

/** A small "Report" button that opens the report dialog; nothing for someone not signed in. */
export function ReportButton({
  kind,
  id,
  slug,
  label,
  className,
  children,
}: {
  kind: NoticeItemKind;
  id?: string;
  slug?: string;
  label?: string;
  className?: string;
  children?: ReactNode;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  if (!session) return null;
  if (sent !== null)
    return (
      <span role="status" className="text-xs text-slate-500">
        {t("notices.sentShort", { ref: sent })}
      </span>
    );
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          className ??
          "inline-flex items-center gap-1 text-xs text-slate-500 hover:text-amber-700 hover:underline dark:hover:text-amber-300"
        }
        aria-haspopup="dialog"
      >
        {children ?? (
          <>
            <FlagIcon />
            {t("notices.report")}
          </>
        )}
      </button>
      {open && (
        <ReportDialog
          kind={kind}
          id={id}
          slug={slug}
          label={label}
          onClose={(ref) => {
            setOpen(false);
            if (ref !== null) setSent(ref);
          }}
        />
      )}
    </>
  );
}

export function FlagIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="size-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 21V4" />
      <path d="M4 4h12l-2 4 2 4H4" />
    </svg>
  );
}

/** The dialog itself: `onClose` gets the report's number when it was sent, null when cancelled. */
/** `slug` names an organisation's public page, which carries no id. */
export function ReportDialog({
  kind,
  id,
  slug,
  label,
  onClose,
}: {
  kind: NoticeItemKind;
  id?: string;
  slug?: string;
  label?: string;
  onClose: (ref: number | null) => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const ref = useRef<HTMLDialogElement>(null);
  const htmlId = useId();
  const [ground, setGround] = useState<NoticeGround>("terms");
  const [category, setCategory] = useState<NoticeCategory>("terms_other");
  const [explanation, setExplanation] = useState("");
  const [goodFaith, setGoodFaith] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // showModal keeps focus inside and puts it above everything, a fullscreen player included.
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const pickGround = (g: NoticeGround) => {
    setGround(g);
    setCategory(CATEGORIES[g][CATEGORIES[g].length - 1]!);
  };
  const ready = explanation.trim().length >= 10 && goodFaith && !busy;

  const send = async () => {
    if (!session || !ready) return;
    setBusy(true);
    setError(null);
    try {
      const body = { ground, category, goodFaith: true as const };
      // A post's report also reaches the area's moderators in their list of reports (ADR 0082).
      const result =
        kind === "community_post" && id
          ? await api.community.report(session.token, id, { ...body, reason: explanation.trim() })
          : await api.contentNotices.report(session.token, {
              ...body,
              kind,
              ...(id ? { id } : { slug }),
              explanation: explanation.trim(),
            });
      onClose(result.ref ?? 0);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${htmlId}-title`}
      onCancel={(e) => (e.preventDefault(), onClose(null))}
      className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-2xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-slate-100"
    >
      <form onSubmit={(e) => (e.preventDefault(), void send())} className="space-y-4">
        <div>
          <h2 id={`${htmlId}-title`} className="text-base font-semibold">
            {t("notices.reportThis")}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {t(`notices.kinds.${kind}`)}
            {label ? `: ${label}` : ""}
          </p>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">{t("notices.intro")}</p>
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">{t("notices.ground")}</legend>
          {(["illegal", "terms"] as const).map((g) => (
            <label key={g} className="flex items-center gap-2 text-sm">
              <input type="radio" name={`${htmlId}-ground`} checked={ground === g} onChange={() => pickGround(g)} />
              {t(`notices.grounds.${g}`)}
            </label>
          ))}
        </fieldset>
        <Field label={t("notices.category")}>
          <Select value={category} onChange={(e) => setCategory(e.target.value as NoticeCategory)}>
            {CATEGORIES[ground].map((c) => (
              <option key={c} value={c}>
                {t(`notices.categories.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("notices.explanation")} hint={t("notices.explanationHint")}>
          <Textarea
            required
            minLength={10}
            maxLength={kind === "community_post" ? 1000 : 5000}
            rows={4}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
          />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={goodFaith}
            onChange={(e) => setGoodFaith(e.target.checked)}
          />
          <span>{t("notices.goodFaith")}</span>
        </label>
        <p className="text-xs text-slate-500">{t("notices.from")}</p>
        <ErrorText error={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => onClose(null)}>
            {t("notices.cancel")}
          </Button>
          <Button type="submit" disabled={!ready}>
            {t("notices.send")}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
