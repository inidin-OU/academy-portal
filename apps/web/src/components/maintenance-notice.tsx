"use client";

// The maintenance notice: a banner, warnings, a question and a countdown before a maintenance window (ADR 0284).
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { askConfirm } from "@/components/dialogs";
import { API_URL } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** What GET /v1/public/maintenance answers (apps/api/src/ops/maintenance.ts). */
interface MaintenanceState {
  phase: "none" | "announced" | "warning" | "locked" | "testing";
  window: {
    id: string;
    startsAt: string;
    plannedEndAt: string;
    lockedSince: string | null;
    overrun: boolean;
    note: Record<string, string>;
  } | null;
}

const MIN = 60_000;
/** The steps people are warned at before the lock, in minutes (ADR 0284). */
const STEPS = [60, 30, 15, 5] as const;
const DISMISSED = "academy.maintenance.dismissed";

const remembered = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED) ?? "[]") as string[];
  } catch {
    return [];
  }
};
const remember = (key: string) => {
  try {
    localStorage.setItem(DISMISSED, JSON.stringify([...remembered().slice(-20), key]));
  } catch {}
};

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];

/** Time until the window starts, or null without a window. */
const leftOf = (state: MaintenanceState | null, now: number) =>
  state?.window ? Date.parse(state.window.startsAt) - now : null;

/** Locked: the window says so, or its start has passed (not while it is only tested). */
const isLocked = (state: MaintenanceState | null, left: number | null) =>
  state?.phase === "locked" || (left !== null && left <= 0 && state?.phase !== "testing");

/** The warning step reached (60, 30, 15 or 5 minutes before), or null. */
const stepOf = (left: number | null) => (left === null ? null : (STEPS.filter((m) => left <= m * MIN).at(-1) ?? null));

/** Nothing to say: no window, only tested, or already locked (the maintenance page takes over). */
const quiet = (state: MaintenanceState, locked: boolean) =>
  state.phase === "none" || state.phase === "testing" || locked;

/** The window's note in the person's language, else in English, else the first there is. */
const noteOf = (w: NonNullable<MaintenanceState["window"]>, locale: string) =>
  w.note[locale] ?? w.note.en ?? Object.values(w.note)[0];

/** The last minutes: a countdown to being signed out. */
function countdownElement(t: T, left: number) {
  const m = Math.max(0, Math.floor(left / MIN));
  const s = Math.max(0, Math.floor((left % MIN) / 1000));
  return (
    <div
      role="alert"
      className="mb-6 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
      data-testid="maintenance-countdown"
    >
      {t("maintenance.countdown", { left: `${m}:${String(s).padStart(2, "0")}` })}
    </div>
  );
}

/** A warning at 60, 30 or 15 minutes that stays until it is understood. */
function warningElement(t: T, { left, at, dismiss }: { left: number | null; at: string; dismiss: () => void }) {
  return (
    <div
      role="alert"
      className="mb-6 flex items-start justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
      data-testid="maintenance-warning"
    >
      <p>{t("maintenance.warning", { minutes: Math.max(1, Math.ceil((left ?? 0) / MIN)), time: at })}</p>
      <button type="button" className="shrink-0 font-semibold underline" onClick={dismiss}>
        {t("maintenance.understood")}
      </button>
    </div>
  );
}

/** The quiet banner from the announcement on, with the window's note. */
function bannerElement(
  t: T,
  { from, until, note, dismiss }: { from: string; until: string; note: string | undefined; dismiss: () => void },
) {
  return (
    <div
      role="status"
      className="mb-6 flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
      data-testid="maintenance-banner"
    >
      <p>
        {t("maintenance.banner", { from, until })}
        {note ? ` ${note}` : ""}
      </p>
      <button type="button" className="shrink-0 font-semibold underline" onClick={dismiss}>
        {t("maintenance.hide")}
      </button>
    </div>
  );
}

/**
 * Tells the people signed in about a maintenance window (ADR 0284): a quiet banner from the
 * announcement on; at 60 and 30 minutes a warning that stays; at 15 minutes a question to confirm,
 * with "sign out now"; from 5 minutes a countdown to being signed out. When the lock begins, the
 * maintenance page. It asks every minute, every 15 seconds in the last minutes.
 */
export function MaintenanceNotice() {
  const { t, dateTime, time, locale } = useI18n();
  const { signOut } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<MaintenanceState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [dismissed, setDismissed] = useState<string[]>([]);
  const asked = useRef<string | null>(null);

  useEffect(() => setDismissed(remembered()), []);

  const left = leftOf(state, now);
  const close = left !== null && left <= 6 * MIN;

  useEffect(() => {
    let stop = false;
    const ask = () =>
      fetch(`${API_URL}/v1/public/maintenance`, { cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<MaintenanceState>) : null))
        .then((s) => {
          if (!stop && s) setState(s);
        })
        .catch(() => {});
    void ask();
    const timer = setInterval(ask, close ? 15_000 : MIN);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [close]);

  // The countdown ticks every second in the last minutes, else every 20 seconds.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), close ? 1000 : 20_000);
    return () => clearInterval(timer);
  }, [close]);

  const locked = isLocked(state, left);
  useEffect(() => {
    if (locked && !window.location.pathname.startsWith("/maintenance")) window.location.assign("/maintenance");
  }, [locked]);

  const w = state?.window;
  const step = stepOf(left);

  // The question at 15 minutes, once per window.
  useEffect(() => {
    if (!w || step !== 15 || asked.current === w.id) return;
    asked.current = w.id;
    void askConfirm(t("maintenance.dialog", { time: time(w.startsAt) }), { confirm: t("maintenance.signOutNow") }).then(
      (yes) => {
        if (!yes) return;
        signOut();
        router.push("/login");
      },
    );
  }, [step, w, t, time, signOut, router]);

  if (!w || !state || quiet(state, locked)) return null;
  /** Hides a notice for good (in this browser): its key is remembered. */
  const dismiss = (key: string) => {
    remember(key);
    setDismissed((d) => [...d, key]);
  };

  if (step === 5 && left !== null) return countdownElement(t, left);

  if (step === 60 || step === 30 || step === 15) {
    const key = `${w.id}:${w.startsAt}:${step}`;
    if (dismissed.includes(key)) return null;
    return warningElement(t, { left, at: time(w.startsAt), dismiss: () => dismiss(key) });
  }

  const key = `${w.id}:${w.startsAt}:${w.plannedEndAt}`;
  if (dismissed.includes(key)) return null;
  return bannerElement(t, {
    from: dateTime(w.startsAt),
    until: time(w.plannedEndAt),
    note: noteOf(w, locale),
    dismiss: () => dismiss(key),
  });
}
