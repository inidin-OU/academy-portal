"use client";

// The mentor panel's plain parts: how a conversation starts (practice or the mentor's suggestions), the answers so
// far, and the conversation mode in the composer. The panel keeps the state and passes it in.
import type { Dispatch, RefObject, SetStateAction } from "react";
import type {
  CompanionMemory,
  LearningWishView,
  MentorConversation,
  MentorMessage,
  SendMentorMessageRequest,
} from "@academy/contracts";
import { api } from "@/lib/api";
import type { useAuth } from "@/lib/auth";
import type { I18n } from "@/lib/i18n";
import type { useCompanion } from "../companion-overlay";
import { ConversationMode, type VoiceSink } from "../conversation-mode";
import type { useDictation } from "../dictation";
import type { PlanAnswer } from "../plan-elements";
import { AssistantAnswer, UserMessage, type Hold } from "./answer";
import type { AnswerActionState } from "./answer-actions";
import { firstUncovered } from "./common";
import { MentorEmpty, PracticeEmpty } from "./start";
import type { Streaming } from "./reply";

/** Sends a message: typed, a planning answer clicked, or said in the conversation mode. */
export type Submit = (text: string, answer?: PlanAnswer["answer"], voice?: VoiceSink) => Promise<void>;

/** What the start of a conversation needs: whose it is, whether it is empty, and how to begin. */
export interface StartOf {
  talking: boolean;
  empty: boolean;
  dictation: ReturnType<typeof useDictation>;
  planning: boolean;
  scope: MentorConversation["scope"];
  formRef: RefObject<HTMLFormElement | null>;
  setVoiceStart: Dispatch<SetStateAction<number>>;
  setInput: Dispatch<SetStateAction<string>>;
  submit: Submit;
}

/** The start of an empty conversation: speaking or writing with the partner, or the mentor's suggestions. */
export function startParts(
  t: I18n["t"],
  { talking, empty, dictation, planning, scope, formRef, setVoiceStart, setInput, submit }: StartOf,
) {
  return {
    practice: talking && empty && (
      <PracticeEmpty
        speakable={dictation?.available}
        planning={planning}
        onSpeak={() => setVoiceStart((n) => n + 1)}
        onWrite={() => void submit(t("mentor.practice.opener"))}
      />
    ),
    mentor: !talking && empty && (
      <MentorEmpty
        scope={scope}
        planning={planning}
        onPick={(text) => {
          if (planning) return void submit(text);
          setInput(text);
          formRef.current?.querySelector("textarea")?.focus();
        }}
      />
    ),
  };
}

/** What the answers need: the messages and what goes with them, the conversation, and the answers' actions. */
export interface AnswersOf {
  messages: MentorMessage[];
  hold: Hold;
  scope: MentorConversation["scope"];
  companion: ReturnType<typeof useCompanion>;
  languageHelp: Record<string, { language: string | null }>;
  wish: LearningWishView | null;
  streaming: Streaming;
  planning: boolean;
  submit: Submit;
  conversationId: string | null;
  session: ReturnType<typeof useAuth>["session"];
  setWish: Dispatch<SetStateAction<LearningWishView | null>>;
  reading: AnswerActionState["reading"];
  readError: AnswerActionState["readError"];
  voice: boolean | undefined;
  rate: (message: MentorMessage, rating: 1 | -1) => Promise<void>;
  readAloud: (message: MentorMessage) => Promise<void>;
  setMessages: Dispatch<SetStateAction<MentorMessage[]>>;
  noted: Record<string, CompanionMemory[]>;
  unnote: (messageId: string, memory: CompanionMemory) => Promise<void>;
}

/** The conversation so far: the person's messages and the mentor's answers with their actions. */
export function answersElement(a: AnswersOf) {
  const { messages, hold, scope, companion, languageHelp, wish, streaming, planning, submit, conversationId } = a;
  const { session, setWish, reading, readError, voice, rate, readAloud, setMessages, noted, unnote } = a;
  return messages.map((m, i) =>
    m.role === "user" ? (
      <UserMessage key={m.id} text={m.text} />
    ) : (
      <AssistantAnswer
        key={m.id}
        message={m}
        hold={hold}
        notCovered={m.grounded === false && firstUncovered(messages, i)}
        scope={scope}
        onCompanion={(area) => companion.show(area)}
        languageHelp={languageHelp[m.id]}
        wish={wish}
        last={i === messages.length - 1 && !streaming}
        planning={planning}
        onAnswer={(a) => void submit(a.text, a.answer)}
        onWishChanged={() =>
          conversationId &&
          session &&
          void api.mentorConversation(session.token, conversationId).then((r) => setWish(r.conversation.wish ?? null))
        }
        actions={{
          reading,
          readError,
          voice: voice,
          onRate: (message, rating) => rate(message, rating),
          onReadAloud: (message) => void readAloud(message),
        }}
        token={session?.token}
        setMessages={setMessages}
        notes={noted[m.id]}
        onForget={(x) => void unnote(m.id, x)}
      />
    ),
  );
}

/** What the conversation mode needs: planning or talking, the partner, and the panel's conversation and sending. */
export interface ConversationModeOf {
  planning: boolean;
  talking: boolean;
  practice: { sessionId: string; conversationId: string; language: string } | undefined;
  partner: SendMentorMessageRequest["partner"];
  empty: boolean;
  busy: boolean;
  voiceStart: number;
  ensureConversation: (title: string) => Promise<string>;
  submit: Submit;
  open: (id: string) => Promise<void>;
}

/** The conversation mode (speaking with the mentor or the partner); none while planning. */
export function conversationModeElement(t: I18n["t"], c: ConversationModeOf) {
  const { planning, talking, practice, partner, empty, busy, voiceStart, ensureConversation, submit, open } = c;
  return (
    !planning && (
      <ConversationMode
        ensure={() => ensureConversation(t("voice.conversation.title"))}
        ask={(said, sink) => submit(said, undefined, sink)}
        refresh={(id) => void open(id)}
        busy={busy}
        language={practice?.language ?? partner?.language}
        live={practice ? { sessionId: practice.sessionId } : partner ? { partner } : undefined}
        opener={talking && empty ? t("mentor.practice.opener") : undefined}
        start={voiceStart}
      />
    )
  );
}
