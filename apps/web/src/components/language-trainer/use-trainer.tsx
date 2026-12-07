"use client";

/** The language trainer's state: my languages, the open session, what I learned, and its actions. */

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  type CorrectionTiming,
  type LanguageProgressView,
  type LearnedView,
  type MyLanguagesView,
  type PracticeMode,
  type PracticeSessionView,
  type SkillLevel,
} from "@academy/contracts";
import { api, ApiRequestError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { useLanguageName, useLevelName, Session } from "./common";

/** The trainer's hooks and actions, in their original order. */
export function useTrainer() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const name = useLanguageName();
  const levelName = useLevelName();
  const [view, setView] = useState<MyLanguagesView | null>(null);
  const [adding, setAdding] = useState({ language: "", level: "unknown" as SkillLevel });
  const [active, setActive] = useState<Session | null>(null);
  const [open, setOpen] = useState<Record<string, PracticeSessionView[]>>({});
  const [situation, setSituation] = useState<{
    language: string;
    scenario: string;
    aiRole: string;
    goal: string;
  } | null>(null);
  const [progress, setProgress] = useState<Record<string, LanguageProgressView>>({});
  /** "Learned today" after finishing a session (ADR 0220). */
  const [learned, setLearned] = useState<{ language: string; view: LearnedView; saved: "no" | "yes" | "pro" } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  /** Which action is on its way, so its button says so. */
  const [pending, setPending] = useState<string | null>(null);
  const dots = (key: string) => (pending === key ? " …" : "");
  const [error, setError] = useState<string | null>(null);
  const token = session?.token ?? null;

  const load = useCallback(() => {
    if (!token) return;
    void api.myLanguages(token).then(
      async (v) => {
        setView(v);
        // Sessions still open, to go on with.
        const lists = await Promise.all(
          v.languages.map((p) =>
            api.practiceSessions(token, p.language).then(
              (r) => [p.language, r.sessions.filter((x) => x.status !== "done")] as const,
              () => [p.language, []] as const,
            ),
          ),
        );
        setOpen(Object.fromEntries(lists));
        // What is due again, per language.
        const due = await Promise.all(
          v.languages.map((p) =>
            api.languageProgress(token, p.language).then(
              (r) => [p.language, r] as const,
              () => [p.language, { due: [], evidence: null }] as const,
            ),
          ),
        );
        setProgress(Object.fromEntries(due));
      },
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!adding.language) return;
    setBusy(true);
    setError(null);
    try {
      await api.addLanguage(token!, {
        language: adding.language,
        ...(adding.level !== "unknown" ? { level: adding.level } : {}),
      });
      setAdding({ language: "", level: "unknown" });
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function practise(
    language: string,
    mode: PracticeMode,
    extra: { situation?: { scenario: string; aiRole: string; goal: string }; goal?: string } = {},
  ) {
    setBusy(true);
    setPending(`${language}:${mode}:${extra.goal ?? ""}`);
    setError(null);
    try {
      const { session } = await api.startPractice(token!, language, { mode, ...extra });
      setSituation(null);
      setActive({ language, kind: "practice", session });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setPending(null);
    }
  }

  /** Finishes the session with "Learned today". */
  async function finish() {
    if (active?.kind !== "practice") return;
    setBusy(true);
    setPending("finish");
    setError(null);
    try {
      const [view, pro] = await Promise.all([
        api.learned(token!, active.session.id),
        api.pro.status(token!).catch(() => ({ pro: false })),
      ]);
      // Flashcards are Pro's: without it, the button shows greyed with the reason, before any click.
      setLearned({ language: active.session.language, view, saved: pro.pro ? "no" : "pro" });
      setActive(null);
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setPending(null);
    }
  }

  /** The new words as Pro flashcards, in a deck of the language (read aloud in it). */
  async function saveWords() {
    if (!learned) return;
    const title = name(learned.language);
    try {
      let deck = (await api.pro.decks(token!)).decks.find((d) => d.title === title);
      if (!deck) {
        deck = (await api.pro.addDeck(token!, title)).decks.find((d) => d.title === title);
        if (deck) await api.setDeckLanguage(token!, deck.id, learned.language);
      }
      if (!deck) return;
      for (const w of learned.view.words) await api.pro.addCard(token!, deck.id, { front: w.word, back: w.meaning });
      setLearned({ ...learned, saved: "yes" });
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === "pro_required") setLearned({ ...learned, saved: "pro" });
      else setError(errorText(err));
    }
  }

  async function change(body: { status?: "paused" | "done"; correction?: CorrectionTiming }) {
    if (active?.kind !== "practice") return;
    if (body.status) setPending("pause");
    try {
      const { session } = await api.updatePractice(token!, active.session.id, body);
      if (body.status) {
        setActive(null);
        load();
      } else setActive({ ...active, session });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(null);
    }
  }

  async function finishPlacement() {
    if (active?.kind !== "placement" || !active.conversationId) return;
    setBusy(true);
    setError(null);
    try {
      await api.finishPlacement(token!, active.language, active.conversationId);
      setActive(null);
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return {
    view,
    setView,
    adding,
    setAdding,
    active,
    setActive,
    open,
    setOpen,
    situation,
    setSituation,
    progress,
    setProgress,
    learned,
    setLearned,
    busy,
    setBusy,
    pending,
    setPending,
    error,
    setError,
    session,
    t,
    errorText,
    name,
    levelName,
    dots,
    token,
    load,
    add,
    practise,
    finish,
    saveWords,
    change,
    finishPlacement,
  };
}

export type Trainer = ReturnType<typeof useTrainer>;
/** The trainer once I am signed in. */
export type Ready = Trainer & { token: string };
