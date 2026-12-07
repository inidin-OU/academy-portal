"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { ProCard, ProDeck, ProInsights, ProStatus } from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { api, apiDownload } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";
import { ReadAloudButton } from "./read-aloud";
import { MascotStill } from "./mascot";
import { streakSlot } from "@/lib/mascot";
import { AddCardButton, GenerateCardsButton } from "@/components/pro/flashcard-dialogs";
import { useRun } from "./pro/run";

export { PlannerPanel } from "./pro/planner";
export { DocumentsPanel } from "./pro/documents";

/**
 * A Pro page (ADR 0100): its title, and its content for people with Pro; everyone else sees what
 * it does and the way to Pro.
 */
export function ProPage({
  page,
  children,
}: {
  page: "planner" | "flashcards" | "documents" | "insights";
  children: (token: string) => ReactNode;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const [status, setStatus] = useState<ProStatus | null>(null);
  useEffect(() => {
    if (session) void api.pro.status(session.token).then(setStatus, () => setStatus({ pro: false, eligible: false }));
  }, [session]);
  if (!session) return null;
  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t(`pro.${page}.title`)}</h1>
          <Badge tone="brand">{t("pro.badge")}</Badge>
        </div>
        <p className="mt-1.5 max-w-3xl text-slate-500">{t(`pro.${page}.subtitle`)}</p>
      </div>
      {!status ? (
        <p>{t("common.loading")}</p>
      ) : status.pro ? (
        children(session.token)
      ) : (
        <Card className="max-w-2xl space-y-3">
          <p className="text-sm">{t(status.eligible ? "pro.teaser" : "pro.notEligible")}</p>
          {status.eligible && (
            <a className="inline-flex rounded-xl bg-brand-600 px-4 py-2 text-sm font-medium text-white" href="/premium">
              {t("pro.toPremium")}
            </a>
          )}
        </Card>
      )}
    </div>
  );
}

/** Decks, cards (by hand or written by the AI from a text), reviewing what's due, Anki export. */
/** The language a deck's front sides are in, to read them aloud; empty: none. */
function DeckLanguage({
  value,
  disabled,
  onSave,
}: {
  value: string;
  disabled: boolean;
  onSave: (language: string | null) => void;
}) {
  const { t } = useI18n();
  const [v, setV] = useState(value);
  const valid = v.trim() === "" || /^[a-z]{2}(-[A-Z]{2})?$/.test(v.trim());
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field label={t("pro.flashcards.language")} hint={t("pro.flashcards.languageHint")}>
        <Input value={v} placeholder="es" onChange={(e) => setV(e.target.value)} />
      </Field>
      <Button
        variant="secondary"
        disabled={disabled || !valid || v.trim() === value}
        onClick={() => onSave(v.trim() || null)}
      >
        {t("common.save")}
      </Button>
    </div>
  );
}

export function FlashcardsPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const { run, busy, error } = useRun();
  const [decks, setDecks] = useState<ProDeck[] | null>(null),
    [open, setOpen] = useState<string | null>(null),
    [cards, setCards] = useState<ProCard[]>([]);
  const [title, setTitle] = useState("");
  const [review, setReview] = useState<ProCard[] | null>(null),
    [shown, setShown] = useState(false);
  /** A deck's cards are read aloud in its language (vocabulary of a language course, ADR 0204). */
  const languageOf = (deckId: string) => decks?.find((d) => d.id === deckId)?.language ?? undefined;
  const loadDecks = useCallback(async () => setDecks((await api.pro.decks(token)).decks), [token]);
  useEffect(() => {
    void run(loadDecks);
  }, [run, loadDecks]);
  useEffect(() => {
    if (open) void run(async () => setCards((await api.pro.cards(token, open)).cards));
  }, [open, token, run]);
  const afterAdd = async (list: ProCard[]) => {
    setCards(list);
    await loadDecks();
  };
  if (!decks) return <ErrorText error={error} />;
  if (review) {
    const c = review[0];
    return (
      <Card className="max-w-2xl space-y-4">
        {c ? (
          <>
            <p className="text-xs text-slate-500">{t("pro.flashcards.left", { count: review.length })}</p>
            <p className="whitespace-pre-wrap text-lg font-medium" lang={languageOf(c.deckId)}>
              {c.front} {languageOf(c.deckId) && <ReadAloudButton text={c.front} language={languageOf(c.deckId)} />}
            </p>
            {shown ? (
              <>
                <p className="whitespace-pre-wrap border-t border-slate-200 pt-3 dark:border-slate-700">{c.back}</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      [1, "again"],
                      [3, "hard"],
                      [4, "good"],
                      [5, "easy"],
                    ] as const
                  ).map(([g, k]) => (
                    <Button
                      key={k}
                      variant={g >= 4 ? "primary" : "secondary"}
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await api.pro.reviewCard(token, c.id, g);
                          setShown(false);
                          setReview(g < 3 ? [...review.slice(1), c] : review.slice(1));
                        })
                      }
                    >
                      {t(`pro.flashcards.grades.${k}`)}
                    </Button>
                  ))}
                </div>
              </>
            ) : (
              <Button onClick={() => setShown(true)}>{t("pro.flashcards.show")}</Button>
            )}
          </>
        ) : (
          <p className="flex items-center gap-3 text-sm">
            <MascotStill slot="emoji.cheer" size={40} />
            {t("pro.flashcards.done")}
          </p>
        )}
        <Button
          variant="ghost"
          onClick={() => {
            setReview(null);
            void run(loadDecks);
          }}
        >
          {t("pro.flashcards.stop")}
        </Button>
      </Card>
    );
  }
  const due = decks.reduce((n, d) => n + d.due, 0);
  return (
    <div className="max-w-5xl space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">{t("pro.flashcards.dueAll", { count: due })}</p>
        <Button
          disabled={!due || busy}
          onClick={() =>
            void run(async () => {
              setReview((await api.pro.review(token)).cards);
              setShown(false);
            })
          }
        >
          {t("pro.flashcards.start")}
        </Button>
      </Card>
      <Card className="space-y-3">
        <h2 className="font-semibold">{t("pro.flashcards.decks")}</h2>
        <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {decks.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <button
                type="button"
                className="font-medium text-brand-600"
                onClick={() => setOpen(open === d.id ? null : d.id)}
              >
                {d.title}
              </button>
              <span className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {t("pro.flashcards.counts", { cards: d.cards, due: d.due })}
                <Button
                  variant="ghost"
                  disabled={!d.due || busy}
                  onClick={() =>
                    void run(async () => {
                      setReview((await api.pro.review(token, d.id)).cards);
                      setShown(false);
                    })
                  }
                >
                  {t("pro.flashcards.start")}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => void run(() => apiDownload(token, `/v1/pro/decks/${d.id}/export`, `${d.title}.txt`))}
                >
                  {t("pro.flashcards.anki")}
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={async () => {
                    if (await askConfirm(t("pro.flashcards.deleteDeck")))
                      void run(async () => setDecks((await api.pro.deleteDeck(token, d.id)).decks));
                  }}
                >
                  {t("pro.remove")}
                </Button>
              </span>
            </li>
          ))}
        </ul>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              setDecks((await api.pro.addDeck(token, title)).decks);
              setTitle("");
            });
          }}
        >
          <Field label={t("pro.flashcards.newDeck")}>
            <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Button disabled={busy || !title.trim()}>{t("pro.add")}</Button>
        </form>
      </Card>
      {open && (
        <Card className="space-y-3">
          <h2 className="font-semibold">{decks.find((d) => d.id === open)?.title}</h2>
          <DeckLanguage
            key={open}
            value={languageOf(open) ?? ""}
            disabled={busy}
            onSave={(language) =>
              void run(async () => setDecks((await api.setDeckLanguage(token, open, language)).decks))
            }
          />
          {/* Adding happens in windows (no forms in the page). */}
          <div className="flex flex-wrap gap-2">
            <AddCardButton token={token} deckId={open} disabled={busy} onAdded={afterAdd} />
            <GenerateCardsButton token={token} deckId={open} disabled={busy} onAdded={afterAdd} />
          </div>
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {cards.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="block font-medium" lang={languageOf(c.deckId)}>
                    {c.front}{" "}
                    {languageOf(c.deckId) && <ReadAloudButton text={c.front} language={languageOf(c.deckId)} />}
                  </span>
                  <span className="block text-slate-500">{c.back}</span>
                </span>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      setCards((await api.pro.deleteCard(token, c.id)).cards);
                      await loadDecks();
                    })
                  }
                >
                  {t("pro.remove")}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <ErrorText error={error} />
    </div>
  );
}

/** Learning across all organisations, and the monthly report by email. */
export function InsightsPanel({ token }: { token: string }) {
  const { t, number } = useI18n();
  const { run, busy, error } = useRun();
  const [i, setI] = useState<ProInsights | null>(null);
  useEffect(() => {
    void run(async () => setI(await api.pro.insights(token)));
  }, [token, run]);
  if (!i) return <ErrorText error={error} />;
  const tile = (label: string, value: string | number, face?: ReactNode) => (
    <Card className="space-y-1">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="flex items-center gap-2 text-2xl font-semibold">
        {value}
        {face}
      </p>
    </Card>
  );
  // Only ever a cheer, at a new best or a round number; nothing when a run breaks or is short (ADR 0373).
  const cheer = streakSlot(i.streak, i.streakBest ?? 0);
  return (
    <div className="max-w-5xl space-y-4">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tile(t("pro.insights.activeDays"), i.activeDays30)}
        {tile(t("pro.insights.streak"), i.streak, cheer && <MascotStill slot={cheer} size={32} />)}
        {tile(t("pro.insights.cards"), i.cardsReviewed30)}
        {tile(t("pro.insights.due"), i.cardsDue)}
        {tile(t("pro.insights.goals"), `${i.goalsDone} / ${i.goalsDone + i.goalsOpen}`)}
        {tile(t("pro.insights.planned"), `${number(i.plannedMinutesPerWeek / 60, { maximumFractionDigits: 1 })} h`)}
      </div>
      <Card className="space-y-2">
        <h2 className="font-semibold">{t("pro.insights.organisations")}</h2>
        {!i.organisations.length && <p className="text-sm text-slate-500">{t("pro.insights.noOrganisations")}</p>}
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="py-1">{t("pro.insights.org")}</th>
              <th>{t("pro.insights.enrolled")}</th>
              <th>{t("pro.insights.lessons")}</th>
              <th>{t("pro.insights.lessonsMonth")}</th>
              <th>{t("pro.insights.quizzes")}</th>
              <th>{t("pro.insights.average")}</th>
            </tr>
          </thead>
          <tbody>
            {i.organisations.map((o) => (
              <tr key={o.name} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1 font-medium">{o.name}</td>
                <td>{o.coursesEnrolled}</td>
                <td>{o.lessonsCompleted}</td>
                <td>{o.lessonsThisMonth}</td>
                <td>{o.quizAttemptsThisMonth}</td>
                <td>{o.quizAverage === null ? "–" : `${o.quizAverage} %`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={i.monthlyEmail}
            disabled={busy}
            onChange={(e) => void run(async () => setI(await api.pro.saveReport(token, e.target.checked)))}
          />
          <span>
            {t("pro.insights.monthly")}
            <span className="block text-xs text-slate-500">{t("pro.insights.monthlyHint")}</span>
          </span>
        </label>
      </Card>
      <ErrorText error={error} />
    </div>
  );
}
