"use client";

/**
 * One turn of the conversation: the person's message, the companion's answer with everything under it,
 * and the answer still coming in. The panel keeps the state; these parts only show it.
 */
import type { Dispatch, SetStateAction } from "react";
import type {
  CompanionMemory,
  LearningWishView,
  MentorCitation,
  MentorConversation,
  MentorMessage,
} from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { moodSlot } from "@/lib/mascot";
import { Markdown } from "../markdown";
import { PlanElementView, type PlanAnswer } from "../plan-elements";
import { CourseOffer } from "../course-orders";
import { Citations } from "../mentor-citations";
import { MascotStill } from "../mascot";
import { answerClass, MessageSender } from "../mentor-draft";
import { MentorNotCovered } from "../mentor-not-covered";
import { NotedChips } from "../mentor-noted";
import { AnswerActions, LanguageHelpLink, type AnswerActionState } from "./answer-actions";

/** The mascot's face beside an AI turn (ADR 0368): it only decorates, the answer stays text. */
function AnswerFace({ slot }: { slot: string }) {
  return <MascotStill slot={slot} size={28} className="mt-0.5" />;
}

/** How far a spoken answer shows (ADR 0212): the answer (null: still coming in) and the characters heard. */
export type Hold = { id: string | null; upTo: number } | null;

/** A message the person wrote. */
export function UserMessage({ text }: { text: string }) {
  return (
    <p className="ml-8 whitespace-pre-wrap break-words rounded-lg bg-brand-50 px-3 py-2 dark:bg-brand-700/20">{text}</p>
  );
}

/** What an answer shows and offers; the panel passes its state and the actions on it. */
export interface AssistantAnswerProps {
  message: MentorMessage;
  hold: Hold;
  /** The first answer in a row that found nothing in the material. */
  notCovered: boolean;
  scope: MentorConversation["scope"];
  /** Opens the companion in an area: planning for an uncovered question, languages for a language question. */
  onCompanion: (area: "plan" | "languages") => void;
  languageHelp: { language: string | null } | undefined;
  wish: LearningWishView | null;
  /** The last turn while nothing streams: its planning element answers and its course offer shows. */
  last: boolean;
  planning: boolean;
  onAnswer: (a: PlanAnswer) => void;
  onWishChanged: () => void;
  /** The answer's rating, reading aloud and its error. */
  actions: AnswerActionState;
  token: string | undefined;
  setMessages: Dispatch<SetStateAction<MentorMessage[]>>;
  notes: CompanionMemory[] | undefined;
  onForget: (memory: CompanionMemory) => void;
}

/** The companion's answer, with its face, the notes on coverage and sources, its planning parts and actions. */
export function AssistantAnswer(p: AssistantAnswerProps) {
  const { message: m, hold } = p;
  return (
    <div className="flex items-start gap-2" data-mood={m.mood ?? "smile"}>
      <AnswerFace slot={moodSlot(m.mood)} />
      <div className="min-w-0 flex-1">
        <Markdown className={answerClass(m)} images={false}>
          {hold?.id === m.id ? m.text.slice(0, hold.upTo) : m.text}
        </Markdown>
        {hold?.id === m.id && hold.upTo < m.text.length && <span className="animate-pulse text-slate-400">…</span>}
        {p.notCovered && <MentorNotCovered scope={p.scope} onPlan={() => p.onCompanion("plan")} />}
        <Citations citations={m.citations} />
        {p.languageHelp && (
          <LanguageHelpLink language={p.languageHelp.language} onOpen={() => p.onCompanion("languages")} />
        )}
        {m.ui && (
          <PlanElementView
            element={m.ui}
            wish={p.wish?.wish ?? null}
            wishId={p.wish?.id ?? null}
            active={p.last}
            onAnswer={p.onAnswer}
            onWishChanged={p.onWishChanged}
          />
        )}
        {p.planning && p.wish && (p.wish.status === "matched" || p.wish.status === "no_match") && p.last && (
          <CourseOffer wish={p.wish} />
        )}
        <AnswerActions message={m} {...p.actions} />
        <MessageSender message={m} token={p.token} setMessages={p.setMessages} />
        <NotedChips notes={p.notes} onForget={p.onForget} />
      </div>
    </div>
  );
}

/** The answer coming in: the figure thinks (ADR 0368), the text grows and shows as far as it has sounded. */
export function StreamingAnswer({
  streaming,
  hold,
}: {
  streaming: { text: string; citations: MentorCitation[] };
  hold: Hold;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-start gap-2" data-mood="pondering">
      {/* While the answer comes in, the figure thinks (ADR 0368); the mood comes with the answer. */}
      <AnswerFace slot="emoji.pondering" />
      <div className="min-w-0 flex-1">
        <p className="whitespace-pre-wrap break-words text-slate-800 dark:text-slate-200">
          {(hold && hold.id === null ? streaming.text.slice(0, hold.upTo) : streaming.text) || (
            <span className="animate-pulse text-slate-400">{t("mentor.thinking")}</span>
          )}
        </p>
        <Citations citations={streaming.citations} />
      </div>
    </div>
  );
}
