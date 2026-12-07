"use client";

// The slide assistant beside the canvas: a conversation with the organisation's AI that proposes changes for the trainer to review.
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import type { ImageGenerator, SlideAssistantAction, SlideAssistantRequest } from "@academy/contracts";
import { AiNotConnected } from "@/components/ai-not-connected";
import { MascotStill } from "@/components/mascot";
import { ReadAloudButton } from "@/components/read-aloud";
import { joinDictation, MicButton } from "@/components/dictation";
import { Button, ErrorText, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/features";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { DeckProposalCard, headerElement, type Turn } from "./deck-assistant-parts";
import { acceptProposal, pendingProposal, type MadeImage, type Proposal, type SlideChoice } from "./deck-proposals";

export type { MadeImage } from "./deck-proposals";

/**
 * The slide assistant beside the canvas: a conversation with the organisation's AI about the deck.
 * The trainer can research a question or review proposed changes and approve them individually.
 */
export function DeckAssistant({
  presentationId,
  imageBase,
  slides,
  current,
  apply,
  undo,
}: {
  presentationId: string;
  imageBase: string;
  /** Slides on the path, for the slide choice of a made picture. */
  slides: SlideChoice[];
  /** The slide open or chosen in the editor (its number), if any. */
  current: number | null;
  /** Carries out an action on the deck; false when it could not (the slide is gone, say). */
  apply: (action: SlideAssistantAction, images: MadeImage[]) => boolean;
  undo: () => void;
}) {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const features = useFeatures();
  const [generators, setGenerators] = useState<ImageGenerator[] | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [lastApplied, setLastApplied] = useState<number | null>(null);
  const [images, setImages] = useState<MadeImage[]>([]);
  const nextImage = useRef(1);
  const claimed = useRef(new WeakSet<Proposal>());
  const sending = useRef(false);
  const [mode, setMode] = useState<NonNullable<SlideAssistantRequest["mode"]>>("research");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const token = session?.token;
  const text = features?.languageModel ?? false;

  useEffect(() => {
    if (!token) return;
    api.imageSources(token).then(
      (s) => setGenerators(s.generators),
      () => setGenerators([]),
    );
  }, [token]);
  // Braces: scrollIntoView returns a promise in newer browsers, which React would take for a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns, busy]);

  /** Makes a proposed picture and keeps it for this conversation. */
  async function makeImage(prompt: string): Promise<MadeImage> {
    if (!token) throw new Error(t("studio.presentations.assistant.failed"));
    const made = await api.generateSlideImage(token, presentationId, { prompt });
    const image: MadeImage = {
      id: `bild-${nextImage.current++}`,
      image: made.image,
      prompt,
      generator: made.generator,
    };
    setImages((all) => [...all, image]);
    return image;
  }

  async function send(e?: React.FormEvent, said?: string) {
    e?.preventDefault();
    const message = (said ?? draft).trim();
    if (!token || !message || sending.current) return;
    sending.current = true;
    setError(null);
    setDraft("");
    const history = [...turns, { role: "user" as const, text: message }];
    setTurns(history);
    setBusy(t("studio.presentations.assistant.thinking"));
    try {
      const out = await api.slideAssistant(token, presentationId, {
        mode,
        messages: history.slice(-30).map((m) => ({
          role: m.role,
          text: [m.text, ...(m.facts?.length ? ["", ...m.facts.map((f) => `- ${f}`)] : [])].join("\n").slice(0, 8000),
        })),
        slide: current,
        images: images.slice(-20).map((i) => ({ id: i.id, prompt: i.prompt })),
        language: locale,
      });
      const actions = (mode === "propose" ? out.actions : []).map((action) => pendingProposal(action, slides));
      setTurns((all) => [...all, { role: "assistant", text: out.reply, facts: out.facts, actions }]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      sending.current = false;
      setBusy(null);
    }
  }

  /** Commits just the proposal the trainer clicked, preserving the rest of the conversation. */
  async function accept(p: Proposal, turn: number, at: number, imageTarget: string | null) {
    if (!token) return;
    setError(null);
    const update = (next: Proposal) =>
      setTurns((all) =>
        all.map((m, i) =>
          i !== turn
            ? m
            : {
                ...m,
                actions: m.actions?.map((a, k) => (k === at ? next : a)),
              },
        ),
      );
    try {
      await acceptProposal(p, imageTarget, {
        slides,
        claimed: claimed.current,
        update,
        generate: makeImage,
        apply: (action) => {
          const applied = apply(action, images);
          if (applied) setLastApplied(turn);
          return applied;
        },
      });
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 rounded-2xl border border-slate-200 bg-white/80 p-3 shadow-sm dark:border-slate-700 dark:bg-slate-900/60">
      {headerElement(
        t,
        text,
        generators,
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          {/* The mascot with the slides' accessory beside the AI mark, never in its place (ADR 0373). */}
          <MascotStill slot="role.slides.portrait" size={24} className="rounded-full" />
          <svg viewBox="0 0 24 24" fill="currentColor" className="size-4 text-violet-500" aria-hidden>
            <path d="M12 2l1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8zM19 14l.9 2.6 2.6.9-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9z" />
          </svg>
          {t("studio.presentations.assistant.title")}
        </h3>,
      )}
      {features && !text ? (
        <AiNotConnected className="text-xs" />
      ) : (
        <>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 text-sm">
            {turns.length === 0 && (
              <p className="text-xs whitespace-pre-line text-slate-500">{t("studio.presentations.assistant.hint")}</p>
            )}
            {turns.map((m, i) =>
              m.role === "user" ? (
                <div
                  key={i}
                  className="ml-6 rounded-2xl rounded-br-sm bg-sky-600 px-3 py-2 whitespace-pre-line text-white"
                >
                  {m.text}
                </div>
              ) : (
                <div
                  key={i}
                  className="mr-2 space-y-2 rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 dark:bg-slate-800"
                >
                  <div className="prose prose-sm max-w-none dark:prose-invert [&_p]:my-1 [&_ul]:my-1">
                    <ReactMarkdown>{m.text}</ReactMarkdown>
                  </div>
                  <ReadAloudButton text={[m.text, ...(m.facts ?? [])].join("\n")} className="-ml-1" />
                  {!!m.facts?.length && (
                    <ol className="list-decimal space-y-0.5 pl-5 text-[13px]">
                      {m.facts.map((f, k) => (
                        <li key={k}>{f}</li>
                      ))}
                    </ol>
                  )}
                  {m.actions?.map((p, k) => (
                    <DeckProposalCard
                      key={k}
                      p={p}
                      slides={slides}
                      current={current}
                      images={images}
                      imageBase={imageBase}
                      generators={generators}
                      t={t}
                      accept={(target) => void accept(p, i, k, target)}
                    />
                  ))}
                  {i === lastApplied && (
                    <button
                      type="button"
                      onClick={() => {
                        undo();
                        setLastApplied(null);
                      }}
                      className="text-xs font-medium text-slate-500 underline-offset-2 hover:underline"
                    >
                      {t("studio.editor.undo")}
                    </button>
                  )}
                </div>
              ),
            )}
            {busy && <p className="animate-pulse text-xs text-slate-500">{busy}</p>}
            <div ref={end} />
          </div>
          <ErrorText error={error} />
          <form onSubmit={(e) => void send(e)} className="space-y-1.5">
            <Select
              aria-label={t("studio.presentations.assistant.mode")}
              value={mode}
              onChange={(e) => setMode(e.target.value === "propose" ? "propose" : "research")}
            >
              <option value="research">{t("studio.presentations.assistant.research")}</option>
              <option value="propose">{t("studio.presentations.assistant.proposals")}</option>
            </Select>
            <Textarea
              rows={3}
              maxLength={4000}
              value={draft}
              placeholder={t("studio.presentations.assistant.placeholder")}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              disabled={!text}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">
                {current
                  ? t("studio.presentations.assistant.on", { n: current })
                  : t("studio.presentations.assistant.onNone")}
              </span>
              <span className="flex items-center gap-2">
                <MicButton
                  onText={(said) => setDraft((v) => joinDictation(v, said))}
                  onSend={(said) => void send(undefined, joinDictation(draft, said))}
                  disabled={!text || !!busy}
                />
                <Button className="px-3 py-1.5 text-xs" disabled={!text || !draft.trim() || !!busy}>
                  {t("studio.presentations.assistant.send")}
                </Button>
              </span>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
