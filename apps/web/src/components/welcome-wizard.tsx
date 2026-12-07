"use client";
// The welcome wizard on first sign-in, and the sensitive-data notice that cannot be skipped (ADR 0349).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { knowledgeLevels, type KnowledgeLevel, type OnboardingGoal, type RoleHolder } from "@academy/contracts";
import { SensitiveNoticeBody, SensitiveNoticeDialog } from "@/components/sensitive-notice";
import { Button, ErrorText, Field, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useFeatures } from "@/lib/features";
import { useInternalAudience } from "@/lib/organisation-audience";
import { useErrorText } from "@/lib/use-error-text";
import { MascotStill, useMascot } from "@/components/mascot";

/** Who the AI is, with the figure explaining (ADR 0368): by the operator's name for it, or plainly. */
function AssistantLine() {
  const { t } = useI18n();
  const { view } = useMascot();
  return (
    <div
      className="flex items-center gap-3 rounded-xl bg-brand-50/60 p-3 text-sm dark:bg-brand-700/10"
      data-testid="welcome-assistant"
    >
      <MascotStill slot="pose.explaining" size={56} />
      <span className="font-medium">
        {view?.name ? t("mascot.welcome.named", { name: view.name }) : t("mascot.welcome.neutral")}
      </span>
    </div>
  );
}

/** Fired to show the wizard again (Help → "Show the introduction again"). */
export const OPEN_WELCOME = "academy:welcome";

export type Audience = "learner" | "instructor" | "admin";
const audienceOf = (who: RoleHolder): Audience =>
  can(who, "manageOrg") ? "admin" : can(who, "teach") ? "instructor" : "learner";

/** What each kind of person can start with, and where that is. */
const GOALS: Record<Audience, { goal: OnboardingGoal; href: string }[]> = {
  learner: [
    { goal: "start-course", href: "/home" },
    { goal: "ask-ai", href: "/mentor" },
    { goal: "live", href: "/live" },
    { goal: "mentoring", href: "/mentoring" },
    { goal: "groups", href: "/hubs" },
  ],
  instructor: [
    { goal: "create-course", href: "/author" },
    { goal: "record", href: "/studio#recordings" },
    { goal: "presentation", href: "/presentations" },
    { goal: "live", href: "/live" },
    { goal: "class", href: "/classes" },
  ],
  admin: [
    { goal: "invite", href: "/admin/people" },
    { goal: "organisation", href: "/admin/organisation" },
    { goal: "create-course", href: "/author" },
    { goal: "sell", href: "/admin/sales" },
    { goal: "integrations", href: "/admin/integrations" },
  ],
};

/** The menu areas each kind of person sees, explained in the tour. */
export type TourItem = "learn" | "teach" | "studio" | "manage" | "search" | "account" | "help";
const TOUR: Record<Audience, TourItem[]> = {
  learner: ["learn", "search", "account", "help"],
  instructor: ["learn", "teach", "studio", "search", "account", "help"],
  admin: ["learn", "teach", "manage", "search", "account", "help"],
};

/**
 * The goals offered: the AI's only with the companion, and selling not in an organisation for its own
 * people only, which has no sales (ADR 0485); nor do its greeting and tour name them.
 */
const goalsFor = (audience: Audience, features: ReturnType<typeof useFeatures>, internal: boolean) =>
  GOALS[audience].filter((g) => (g.goal !== "ask-ai" || features?.aiCompanion) && (g.goal !== "sell" || !internal));
/**
 * Nor does a learner's greeting, tour and "about you" step name the AI learning companion where it isn't
 * offered to them (the organisation's switch, or no AI set up): only where `aiCompanion` says so.
 */
export const helloKey = (audience: Audience, internal: boolean, companion: boolean): MessageKey =>
  audience === "admin" && internal
    ? "welcome.hello.adminInternal"
    : audience === "learner" && !companion
      ? "welcome.hello.learnerNoCompanion"
      : `welcome.hello.${audience}`;
export const tourTextKey = (key: TourItem, internal: boolean, companion: boolean): MessageKey =>
  key === "manage" && internal
    ? "welcome.tour.manage.textInternal"
    : key === "learn" && !companion
      ? "welcome.tour.learn.textNoCompanion"
      : `welcome.tour.${key}.text`;
const offersCompanion = (features: ReturnType<typeof useFeatures>) => Boolean(features?.aiCompanion);
export const aboutHintKey = (companion: boolean): MessageKey =>
  companion ? "welcome.about.hint" : "welcome.about.hintNoCompanion";

function Dots({ count, at }: { count: number; at: number }) {
  return (
    <div className="flex gap-1.5" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={`h-1.5 rounded-full transition-all ${i === at ? "w-6 bg-teal-500" : "w-1.5 bg-slate-300 dark:bg-slate-600"}`}
        />
      ))}
    </div>
  );
}

/**
 * Shown once, the first time someone signs in: who they are here, the notice not to enter
 * sensitive information (ADR 0349), what they want to do first, how the portal is laid out, and
 * where help is. Skipping counts as done; Help can open it again.
 *
 * The notice can't be skipped: whoever hasn't confirmed it (skipped the wizard, or was introduced
 * before it existed) gets it as a small dialog until they do. `noticeOnly`: a session without an
 * organisation, which has no wizard, gets only that dialog.
 */
export function WelcomeWizard({ onSignOut, noticeOnly = false }: { onSignOut: () => void; noticeOnly?: boolean }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const features = useFeatures();
  const internal = useInternalAudience();
  const companion = offersCompanion(features);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState<OnboardingGoal | null>(null);
  const [level, setLevel] = useState<KnowledgeLevel | "">("");
  const [interests, setInterests] = useState("");
  /** Whether the person confirmed the notice; null until known (or when it can't be read). */
  const [noticed, setNoticed] = useState<boolean | null>(null);
  /** The wizard's own state is known, so the dialog doesn't open just before the wizard does. */
  const [settled, setSettled] = useState(noticeOnly);
  const [understood, setUnderstood] = useState(false);
  const [noticeError, setNoticeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!session) return;
    let live = true;
    setNoticed(null);
    setSettled(noticeOnly);
    api.sensitiveNotice(session.token).then(
      (s) => live && setNoticed(s.confirmedAt !== null),
      () => {},
    );
    if (noticeOnly) return () => void (live = false);
    api
      .onboarding(session.token)
      .then(
        (s) => {
          if (live && !s.done) {
            setGoal(s.goal);
            setOpen(true);
          }
        },
        () => {},
      )
      .finally(() => live && setSettled(true));
    const reopen = () => {
      setStep(0);
      setOpen(true);
    };
    window.addEventListener(OPEN_WELCOME, reopen);
    return () => {
      live = false;
      window.removeEventListener(OPEN_WELCOME, reopen);
    };
  }, [session, noticeOnly]);

  async function confirmNotice() {
    if (!session) return;
    await api.confirmSensitiveNotice(session.token);
    setNoticed(true);
  }

  if (!session) return null;
  if (!open)
    return settled && noticed === false ? (
      <SensitiveNoticeDialog onConfirm={confirmNotice} onSignOut={onSignOut} />
    ) : null;
  const user = session.user;
  const audience = audienceOf(user);
  const firstName = user.name.split(" ")[0] ?? user.name;
  // The notice comes early, before anyone types something about themselves.
  const steps =
    audience === "learner" ? ["hello", "notice", "goal", "about", "tour"] : ["hello", "notice", "goal", "tour"];
  const current = steps[step]!;
  const goals = goalsFor(audience, features, internal);
  const target = goals.find((g) => g.goal === goal);

  async function finish(go: boolean) {
    if (!session) return;
    setOpen(false);
    await api.saveOnboarding(session.token, { done: true, goal }).catch(() => {});
    if (audience === "learner" && (level || interests.trim())) {
      await api
        .updateMe(session.token, {
          ...(level ? { level } : {}),
          ...(interests.trim() ? { interests: interests.trim() } : {}),
        })
        .catch(() => {});
    }
    if (go && target) router.push(target.href);
  }

  /** Next; on the notice step only once it is ticked, confirming it the first time. */
  async function next() {
    if (current === "notice" && !noticed) {
      if (!understood || !session) return;
      setBusy(true);
      setNoticeError(null);
      try {
        await confirmNotice();
      } catch (err) {
        setNoticeError(errorText(err));
        return;
      } finally {
        setBusy(false);
      }
    }
    setStep((s) => s + 1);
  }

  let body: ReactNode;
  if (current === "hello") {
    body = (
      <>
        {/* The AI's figure waves (ADR 0368); the steps that ask for a confirmation have none. */}
        <MascotStill slot="pose.hello" size={88} />
        <h2 id="welcome-title" className="text-2xl font-bold tracking-tight text-brand-600">
          {t("welcome.hello.title", { name: firstName })}
        </h2>
        <p className="text-slate-600 dark:text-slate-300">{t(helloKey(audience, internal, companion))}</p>
        <p className="text-sm text-slate-500">{t("welcome.hello.intro")}</p>
      </>
    );
  } else if (current === "notice") {
    body = (
      <>
        <SensitiveNoticeBody
          titleId="welcome-title"
          title={t("welcome.notice.title")}
          checked={understood}
          confirmed={noticed === true}
          onChange={setUnderstood}
        />
        <ErrorText error={noticeError} />
      </>
    );
  } else if (current === "goal") {
    body = goalElement(t, { goals, goal, setGoal });
  } else if (current === "about") {
    body = (
      <>
        <h2 id="welcome-title" className="text-xl font-semibold">
          {t("welcome.about.title")}
        </h2>
        <p className="text-sm text-slate-500">{t(aboutHintKey(companion))}</p>
        <Field label={t("welcome.about.level")}>
          <Select value={level} onChange={(e) => setLevel(e.target.value as KnowledgeLevel | "")}>
            <option value="">{t("welcome.about.levelNone")}</option>
            {knowledgeLevels.map((l) => (
              <option key={l} value={l}>
                {t(`account.learning.levels.${l}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("welcome.about.interests")} hint={t("welcome.about.interestsHint")}>
          <Textarea rows={3} maxLength={500} value={interests} onChange={(e) => setInterests(e.target.value)} />
        </Field>
      </>
    );
  } else {
    body = tourElement(t, { audience, internal, companion });
  }

  const last = step === steps.length - 1;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-title"
    >
      <div className="max-h-[92dvh] w-full max-w-xl space-y-4 overflow-y-auto rounded-t-2xl bg-white p-6 shadow-xl sm:rounded-2xl dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3">
          <Dots count={steps.length} at={step} />
          <button
            type="button"
            onClick={() => void finish(false)}
            className="text-sm text-slate-500 hover:text-brand-600"
          >
            {t("welcome.skip")}
          </button>
        </div>
        {body}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          {step > 0 ? (
            <Button variant="ghost" onClick={() => setStep((s) => s - 1)}>
              {t("welcome.back")}
            </Button>
          ) : (
            <span />
          )}
          {last ? (
            <div className="flex flex-wrap gap-2">
              <Link
                href="/help"
                onClick={() => void finish(false)}
                className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:text-brand-600 dark:text-slate-300"
              >
                {t("welcome.openHelp")}
              </Link>
              <Button onClick={() => void finish(true)}>
                {target ? t(`welcome.goals.${target.goal}.go`) : t("welcome.done")}
              </Button>
            </div>
          ) : (
            <Button onClick={() => void next()} disabled={busy || (current === "notice" && !noticed && !understood)}>
              {current === "goal" && !goal ? t("welcome.notSure") : t("welcome.next")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];

/** What the goal step needs. */
interface GoalOf {
  goals: ReturnType<typeof goalsFor>;
  goal: OnboardingGoal | null;
  setGoal: (goal: OnboardingGoal) => void;
}

/** The goal step: what the person wants to do first, as choices. */
function goalElement(t: T, { goals, goal, setGoal }: GoalOf) {
  return (
    <>
      <h2 id="welcome-title" className="text-xl font-semibold">
        {t("welcome.goal.title")}
      </h2>
      <p className="text-sm text-slate-500">{t("welcome.goal.hint")}</p>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-labelledby="welcome-title">
        {goals.map((g) => (
          <button
            key={g.goal}
            type="button"
            role="radio"
            aria-checked={goal === g.goal}
            onClick={() => setGoal(g.goal)}
            className={`rounded-xl border p-3 text-left transition ${
              goal === g.goal
                ? "border-teal-500 bg-teal-50 ring-2 ring-teal-500/30 dark:bg-teal-950"
                : "border-slate-200 hover:border-slate-300 dark:border-slate-700"
            }`}
          >
            <span className="block font-medium">{t(`welcome.goals.${g.goal}.title`)}</span>
            <span className="mt-0.5 block text-xs text-slate-500">{t(`welcome.goals.${g.goal}.text`)}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/** The tour step: how the portal is laid out for this audience, with the assistant where it is offered. */
function tourElement(
  t: T,
  { audience, internal, companion }: { audience: Audience; internal: boolean; companion: boolean },
) {
  return (
    <>
      <h2 id="welcome-title" className="text-xl font-semibold">
        {t("welcome.tour.title")}
      </h2>
      {companion && <AssistantLine />}
      <ul className="space-y-3">
        {TOUR[audience].map((key) => (
          <li key={key} className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
            <span className="block font-medium">{t(`welcome.tour.${key}.title`)}</span>
            <span className="text-slate-600 dark:text-slate-300">{t(tourTextKey(key, internal, companion))}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
