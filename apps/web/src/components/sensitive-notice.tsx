"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button, ErrorText } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { privacyHref } from "@/lib/privacy-notices";
import { useErrorText } from "@/lib/use-error-text";

/**
 * The notice not to enter sensitive information (ADR 0349): what it says and the box to tick.
 * Shared by the welcome wizard's step and the dialog for people who haven't confirmed it yet.
 */
export function SensitiveNoticeBody({
  titleId,
  title,
  checked,
  confirmed,
  onChange,
}: {
  titleId: string;
  title: string;
  checked: boolean;
  confirmed: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <h2 id={titleId} className="text-xl font-semibold">
        {title}
      </h2>
      <p className="text-slate-600 dark:text-slate-300">{t("welcome.notice.text")}</p>
      <p className="text-sm text-slate-600 dark:text-slate-300">{t("welcome.notice.ai")}</p>
      <p className="text-sm">
        <a
          href={privacyHref()}
          target="_blank"
          rel="noopener noreferrer"
          className="text-brand-600 underline hover:no-underline"
        >
          {t("welcome.notice.privacy")}
        </a>
      </p>
      <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm font-medium dark:bg-slate-800/60">
        <input
          type="checkbox"
          className="mt-0.5"
          required
          checked={checked || confirmed}
          disabled={confirmed}
          onChange={(e) => onChange(e.target.checked)}
          data-testid="sensitive-notice-understood"
        />
        <span>{t("welcome.notice.understood")}</span>
      </label>
    </>
  );
}

/**
 * Shown after sign-in to someone who hasn't confirmed the notice (skipped the wizard, or finished it
 * before the notice existed), until they do. Esc doesn't close it; signing out stays possible, and
 * the privacy policy opens in a new tab.
 */
export function SensitiveNoticeDialog({
  onConfirm,
  onSignOut,
}: {
  onConfirm: () => Promise<void>;
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!checked) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      onCancel={(e) => e.preventDefault()}
      className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-2xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-slate-100"
      data-testid="sensitive-notice"
    >
      <form onSubmit={submit} className="space-y-4">
        <SensitiveNoticeBody
          titleId={`${id}-title`}
          title={t("welcome.notice.dialogTitle")}
          checked={checked}
          confirmed={false}
          onChange={setChecked}
        />
        <ErrorText error={error} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="ghost" onClick={onSignOut}>
            {t("welcome.notice.signOut")}
          </Button>
          <Button type="submit" disabled={busy || !checked}>
            {t("welcome.notice.continue")}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
