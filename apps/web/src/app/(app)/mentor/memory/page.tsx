"use client";
/** "What my companion knows about me": the page with its state and actions; the lists are in `_memory-parts.tsx`. */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CONSENT_TEXTS, type CompanionMemory, type CompanionMemoryView } from "@academy/contracts";
import { Button, Card, ErrorText, Field, Select } from "@/components/ui";
import { api, ApiRequestError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { useFeatures } from "@/lib/features";
import { CompanionCareer } from "@/components/companion-career";
import { CourseOrders } from "@/components/course-orders";
import { MascotStill } from "@/components/mascot";
import { TabBar, useTab } from "@/components/tabs";
import { MoreText } from "@/components/more-text";
import { askConfirmChecked } from "@/components/dialogs";
import { MemoryNotes } from "@/components/companion-memory/memory-notes";
import { conversationsSection, pathSection, wishesSection } from "./_memory-parts";

/** The page's parts (#notes, #path, #career, #orders, #conversations, #settings); #orders is what course orders link to. */
const PARTS = ["notes", "path", "career", "orders", "conversations", "settings"] as const;

const RETENTION = [null, 30, 90, 180, 365] as const;

/**
 * "What my companion knows about me" (ADR 0139): the notes the companion keeps, the summaries of
 * earlier conversations, and the person's own settings. Only the person sees this page's data.
 */
export default function CompanionMemoryPage() {
  const { session } = useAuth();
  const { t, locale, date } = useI18n();
  const errorText = useErrorText();
  // Members of an organisation (on its AI) can report demand to its trainers; the platform's own learners have none.
  const inOrganisation = useFeatures()?.companionOrganisationAi ?? false;
  const [view, setView] = useState<CompanionMemoryView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [part, setPart] = useTab(PARTS);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      setView(await api.companionMemory(session.token));
    } catch (err) {
      setError(errorText(err));
    }
  }, [session, errorText]);
  useEffect(() => void load(), [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    setDone(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    }
  };

  const remove = (m: CompanionMemory) =>
    session &&
    act(async () => {
      await api.deleteCompanionMemory(session.token, m.id);
      setView((v) => v && { ...v, memories: v.memories.filter((x) => x.id !== m.id) });
    });

  const settings = (body: {
    paused?: boolean;
    retentionDays?: number | null;
    notifyEmail?: boolean;
    notifyEmailVersion?: string;
    locale?: string;
  }) => session && act(async () => setView(await api.saveCompanionSettings(session.token, body)));

  const removeStep = (id: string) =>
    session &&
    act(async () => {
      await api.deletePathStep(session.token, id);
      setView((v) => v && { ...v, path: v.path.filter((s) => s.id !== id) });
    });

  const toPlanner = () =>
    session &&
    act(async () => {
      try {
        const { added } = await api.pathToPlanner(session.token);
        setDone(t("mentor.memory.pathPlanned", { count: added }));
      } catch (err) {
        if (err instanceof ApiRequestError && err.code === "pro_required") setDone(t("mentor.memory.pathNeedsPro"));
        else throw err;
      }
    });

  /** Anonymous demand to the trainers, only with the person's consent (ADR 0146). */
  const demand = (id: string, report: boolean) =>
    session &&
    act(async () => {
      await api.reportDemand(session.token, id, report);
      setView((v) => v && { ...v, wishes: v.wishes.map((w) => (w.id === id ? { ...w, demandReported: report } : w)) });
    });

  const removeWish = (id: string) =>
    session &&
    act(async () => {
      await api.deleteCompanionWish(session.token, id);
      setView((v) => v && { ...v, wishes: v.wishes.filter((w) => w.id !== id) });
    });

  const removeConversation = (id: string) =>
    session &&
    act(async () => {
      await api.deleteMentorConversation(session.token, id);
      setView((v) => v && { ...v, summaries: v.summaries.filter((s) => s.conversationId !== id) });
    });

  // Through the confirm window, with the conversations as a box to tick (no forms in the page).
  async function forgetAll() {
    if (!session) return;
    const { ok, checked } = await askConfirmChecked(t("mentor.memory.forgetAllHint"), {
      title: t("mentor.memory.forgetAll"),
      confirm: t("mentor.memory.forgetConfirm"),
      check: t("mentor.memory.forgetConversationsToo"),
    });
    if (!ok) return;
    await act(async () => {
      const r = await api.forgetCompanion(session.token, checked);
      setDone(
        t("mentor.memory.forgotten", { memories: r.memories, summaries: r.summaries, conversations: r.conversations }),
      );
      await load();
    });
  }

  if (!view) return <ErrorText error={error} />;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/mentor" className="text-sm text-slate-500 hover:underline">
          ← {t("mentor.title")}
        </Link>
        <div className="mt-1 flex items-center gap-3">
          {/* Calm and neutral, in the header only, away from the e-mail consent below (ADR 0368). */}
          <MascotStill slot="pose.notes" size={56} />
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">{t("mentor.memory.title")}</h1>
            <MoreText text={t("mentor.memory.intro")} className="mt-1 text-sm text-slate-500" />
          </div>
        </div>
      </div>
      <ErrorText error={error} />
      {done && (
        <p className="text-sm text-emerald-700 dark:text-emerald-400" role="status">
          {done}
        </p>
      )}

      <TabBar
        tabs={PARTS.map((id) => ({ id, label: t(`mentor.memory.parts.${id}`) }))}
        value={part}
        onChange={setPart}
        label={t("mentor.memory.title")}
      />

      {part === "settings" && (
        <Card className="space-y-4">
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={view.paused}
              onChange={(e) => void settings({ paused: e.target.checked })}
              data-testid="memory-pause"
            />
            <span>
              <span className="font-medium">{t("mentor.memory.pause")}</span>
              <span className="block text-slate-500">{t("mentor.memory.pauseHint")}</span>
            </span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={view.notifyEmail}
              onChange={(e) =>
                // The news email recommends courses: on, it is the consent to this text (ADR 0297).
                void settings(
                  e.target.checked
                    ? { notifyEmail: true, notifyEmailVersion: CONSENT_TEXTS.course_recommendations.version, locale }
                    : { notifyEmail: false },
                )
              }
              data-testid="memory-notify"
            />
            <span>
              <span className="font-medium">{t("mentor.memory.notifyEmail")}</span>
              <span className="block text-slate-500">{t("consents.texts.course_recommendations")}</span>
            </span>
          </label>
          <Field label={t("mentor.memory.retention")} hint={t("mentor.memory.retentionHint")}>
            <Select
              value={view.retentionDays ?? ""}
              onChange={(e) => void settings({ retentionDays: e.target.value ? Number(e.target.value) : null })}
              data-testid="memory-retention"
            >
              {RETENTION.map((d) => (
                <option key={d ?? "forever"} value={d ?? ""}>
                  {d === null ? t("mentor.memory.retentionForever") : t("mentor.memory.retentionDays", { days: d })}
                </option>
              ))}
            </Select>
          </Field>
        </Card>
      )}

      {part === "notes" && session && (
        <MemoryNotes
          token={session.token}
          memories={view.memories}
          onChange={(memories) => setView((v) => v && { ...v, memories })}
          onRemove={(m) => void remove(m)}
        />
      )}

      {part === "orders" && <CourseOrders />}

      {part === "career" && <CompanionCareer />}

      {part === "path" &&
        pathSection(t, view.path, { toPlanner: () => void toPlanner(), removeStep: (id) => void removeStep(id) })}

      {part === "path" &&
        wishesSection(view.wishes, {
          t,
          date,
          inOrganisation,
          demand: (id, report) => void demand(id, report),
          removeWish: (id) => void removeWish(id),
        })}

      {part === "conversations" && conversationsSection(t, date, view.summaries, (id) => void removeConversation(id))}

      {part === "settings" && (
        <Card className="space-y-3 border-red-200 dark:border-red-900/60">
          <h2 className="font-semibold">{t("mentor.memory.forgetAll")}</h2>
          <p className="text-sm text-slate-500">{t("mentor.memory.forgetAllHint")}</p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void forgetAll()}
            className="text-red-700 dark:text-red-400"
            data-testid="memory-forget-confirm"
          >
            {t("mentor.memory.forgetAll")}
          </Button>
        </Card>
      )}
    </div>
  );
}
