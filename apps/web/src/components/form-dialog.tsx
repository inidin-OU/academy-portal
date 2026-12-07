"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { askConfirm } from "@/components/dialogs";
import { Button, ErrorText, buttonClass } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { useReturnFocus } from "@/lib/return-focus";

/**
 * Where a page's work is done instead of in the page itself (no forms put on top of
 * the page): adding, editing, setting up. It opens above the page, keeps the focus inside, and
 * closing or saving brings the person back to the page where it was. On a phone it fills the
 * screen. With `dirty`, closing asks first, so typed work isn't lost by a stray Escape.
 */
export type DialogSize = "sm" | "md" | "lg" | "xl";

const WIDTH: Record<DialogSize, string> = {
  sm: "w-[min(28rem,calc(100%-2rem))]",
  md: "w-[min(36rem,calc(100%-2rem))]",
  lg: "w-[min(48rem,calc(100%-2rem))]",
  xl: "w-[min(64rem,calc(100%-2rem))]",
};

const DANGER =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 disabled:cursor-not-allowed disabled:opacity-50";

export interface FormDialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** One line under the title: what this window is for. */
  intro?: ReactNode;
  size?: DialogSize;
  children: ReactNode;
  /**
   * Makes the window a form: the submit button calls this with the form's fields; the window closes
   * when it resolves, and stays open (showing nothing more) when it resolves to false or throws.
   */
  onSubmit?: (data: FormData) => unknown | Promise<unknown>;
  /** Label of the submit button; "Save" when left out. */
  submitLabel?: ReactNode;
  /** A red submit button, for removing or ending something. */
  danger?: boolean;
  /** Turns the submit button off (a required choice is missing, say). */
  submitDisabled?: boolean;
  busy?: boolean;
  error?: string | null;
  /** Something typed and not saved: closing asks first. */
  dirty?: boolean;
  /** Replaces the buttons at the bottom (a wizard's back and next, say). */
  footer?: ReactNode;
  /** Buttons on the left of the bottom row, beside cancel and submit. */
  extra?: ReactNode;
  testId?: string;
  /**
   * Focus the first field when the window opens (the default). Off where the window must be read
   * from the top first, a purchase say: the browser then focuses the first control, the close button.
   */
  focusFirstField?: boolean;
}

export function FormDialog({
  open,
  onClose,
  title,
  intro,
  size = "md",
  children,
  onSubmit,
  submitLabel,
  danger,
  submitDisabled,
  busy,
  error,
  dirty,
  footer,
  extra,
  testId,
  focusFirstField = true,
}: FormDialogProps) {
  const { t } = useI18n();
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [working, setWorking] = useState(false);
  const pending = busy || working;

  // Focus goes into the dialog's first field when it opens and back to what opened it when it closes
  // (else it stays on the close button, then on the page's body). The dialog
  // unmounts as it closes, so the way back can't hang on it: `useReturnFocus` keeps it.
  useReturnFocus(open);
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog || dialog.open) return;
    dialog.showModal();
    if (!focusFirstField) return;
    dialog
      .querySelector<HTMLElement>(
        "input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])",
      )
      ?.focus();
  }, [open, focusFirstField]);

  const leave = useCallback(async () => {
    if (pending) return;
    if (
      dirty &&
      !(await askConfirm(t("common.layout.discardMessage"), {
        title: t("common.layout.discardTitle"),
        confirm: t("common.layout.discard"),
      }))
    )
      return;
    onClose();
  }, [dirty, onClose, pending, t]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!onSubmit || pending) return;
    setWorking(true);
    try {
      const result = await onSubmit(new FormData(e.currentTarget));
      if (result !== false) onClose();
    } catch {
      // The caller shows what went wrong through `error`; the window stays open with the input.
    } finally {
      setWorking(false);
    }
  }

  if (!open) return null;
  const inner = (
    <>
      <header className="flex items-start gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
        <div className="min-w-0 flex-1">
          <h2 id={`${id}-title`} className="text-base font-semibold">
            {title}
          </h2>
          {intro && (
            <p id={`${id}-intro`} className="mt-1 text-sm text-slate-500">
              {intro}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => void leave()}
          aria-label={t("common.close")}
          className="-m-1 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
        >
          <svg aria-hidden viewBox="0 0 20 20" className="h-5 w-5">
            <path
              fill="currentColor"
              d="M5.3 5.3a1 1 0 0 1 1.4 0L10 8.6l3.3-3.3a1 1 0 1 1 1.4 1.4L11.4 10l3.3 3.3a1 1 0 0 1-1.4 1.4L10 11.4l-3.3 3.3a1 1 0 0 1-1.4-1.4L8.6 10 5.3 6.7a1 1 0 0 1 0-1.4Z"
            />
          </svg>
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <ErrorText error={error ?? null} />
        {children}
      </div>
      {(footer || onSubmit || extra) && (
        <footer className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          {footer ?? (
            <>
              {extra}
              <span className="flex-1" />
              <Button type="button" variant="ghost" onClick={() => void leave()} disabled={pending}>
                {t("common.cancel")}
              </Button>
              {onSubmit && (
                <button
                  type="submit"
                  disabled={pending || submitDisabled}
                  className={danger ? DANGER : buttonClass("primary")}
                >
                  {pending ? t("common.saving") : (submitLabel ?? t("common.save"))}
                </button>
              )}
            </>
          )}
        </footer>
      )}
    </>
  );
  const frame = "flex max-h-[inherit] flex-col max-sm:h-full";
  return (
    <dialog
      ref={ref}
      data-testid={testId}
      aria-labelledby={`${id}-title`}
      aria-describedby={intro ? `${id}-intro` : undefined}
      // Escape: ask first when something is typed, instead of the browser closing at once.
      onCancel={(e) => (e.preventDefault(), void leave())}
      // A click on the dimmed backdrop (the dialog element itself, outside the panel) closes too.
      onMouseDown={(e) => e.target === e.currentTarget && void leave()}
      className={`m-auto max-h-[calc(100dvh-3rem)] rounded-2xl bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/50 max-sm:m-0 max-sm:h-full max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none dark:bg-slate-900 dark:text-slate-100 ${WIDTH[size]}`}
    >
      {onSubmit ? (
        <form onSubmit={submit} className={frame}>
          {inner}
        </form>
      ) : (
        <div className={frame}>{inner}</div>
      )}
    </dialog>
  );
}

/** Open and close for one dialog: `const add = useDialog(); <Button onClick={add.show}>…<FormDialog {...add.props}>`. */
export function useDialog<T = true>() {
  const [value, setValue] = useState<T | null>(null);
  const show = useCallback((v?: T) => setValue((v ?? true) as T), []);
  const hide = useCallback(() => setValue(null), []);
  return { open: value !== null, value, show, hide, props: { open: value !== null, onClose: hide } };
}
