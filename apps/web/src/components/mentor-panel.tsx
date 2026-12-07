"use client";

/**
 * The chat with the AI mentor beside a lesson, in the plan or over the organisation's knowledge. This file
 * keeps the panel's state, streaming, voice and effects; the parts under `mentor-panel/` only show it.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  CompanionMemory,
  LearningWishView,
  MentorCitation,
  MentorConversation,
  MentorMessage,
  SendMentorMessageRequest,
} from "@academy/contracts";
import type { PlanAnswer } from "./plan-elements";
import { useCompanion } from "./companion-context";
import type { VoiceSink } from "./conversation-mode";
import { joinDictation, useDictation } from "./dictation";
import { api, ApiRequestError, streamMentorReply } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/features";
import { useOnceNotice } from "@/lib/privacy-choices";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ErrorText } from "./ui";
import { useDraftMode } from "./mentor-draft";
import { ConversationHeader } from "./mentor-panel/header";
import { SensitiveNotice } from "./mentor-panel/start";
import { StreamingAnswer } from "./mentor-panel/answer";
import { answersElement, conversationModeElement, startParts } from "./mentor-panel/panel-parts";
import { readMessage, stopAudio } from "./mentor-panel/read-aloud";
import { onReplyEvent, pendingMessage } from "./mentor-panel/reply";
import { Composer, PracticeActions } from "./mentor-panel/composer";

interface Props {
  courseId?: string;
  /** courses (default): course material; knowledge: the organisation's documents the person may read. */
  scope?: MentorConversation["scope"];
  /** What the learner is looking at, read when a message is sent. */
  context?: () => { learningObjectId?: string; positionMs?: number };
  className?: string;
  /** A conversation partner in a language course (ADR 0204): the language, how strictly it corrects, a role play's card. */
  partner?: SendMentorMessageRequest["partner"];
  /** Told the conversation once there is one (a role play asks for feedback on it). */
  onConversation?: (id: string) => void;
  /** A practice session of the language trainer (ADR 0219): its conversation, and the server sets the partner. */
  practice?: { sessionId: string; conversationId: string; language: string };
}

/**
 * Chat with the AI mentor. Replies stream in with their citations; ungrounded
 * replies are labelled. Grounded in the learner's courses by the backend.
 */
export function MentorPanel({
  courseId,
  scope = "courses",
  context,
  className,
  partner,
  onConversation,
  practice,
}: Props) {
  const { session } = useAuth();
  const features = useFeatures();
  const { t, maybe } = useI18n();
  const errorText = useErrorText();
  const mentorError = (err: unknown) =>
    (err instanceof ApiRequestError && maybe(`mentor.errors.${err.code}`)) || errorText(err);
  const [conversations, setConversations] = useState<MentorConversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  /** The same, for the conversation mode's turns, which outlive a render. */
  const conversationRef = useRef<string | null>(null);
  conversationRef.current = conversationId;
  const [messages, setMessages] = useState<MentorMessage[]>([]);
  const [streaming, setStreaming] = useState<{ text: string; citations: MentorCitation[] } | null>(null);
  /**
   * A spoken answer's text shows as far as it sounds (ADR 0212): the answer (null: still coming in)
   * and how many of its characters are heard so far. Gone once all of it was spoken or the voice stopped.
   */
  const [hold, setHold] = useState<{ id: string | null; upTo: number } | null>(null);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  /** The answer being read aloud (loading: its audio is on the way). */
  const [reading, setReading] = useState<{ id: string; loading: boolean } | null>(null);
  const [readError, setReadError] = useState<{ id: string; text: string } | null>(null);
  const playing = useRef<{ audio: HTMLAudioElement; url: string } | null>(null);
  /** Counts the reads, so audio that arrives after another click is dropped. */
  const readRun = useRef(0);
  /** Answers to a quick language question, by answer: the language trainer is offered under them (ADR 0219 addendum). */
  const [languageHelp, setLanguageHelp] = useState<Record<string, { language: string | null }>>({});
  /** What the companion noted after an answer (ADR 0139), by answer. */
  const [noted, setNoted] = useState<Record<string, CompanionMemory[]>>({});
  /** Planning (ADR 0142): the learning wish worked out so far. */
  const [wish, setWish] = useState<LearningWishView | null>(null);
  const planning = scope === "plan";
  const dictation = useDictation();
  /** Once per person, on the server (ADR 0318): no health or other special categories of data here. */
  const sensitive = useOnceNotice("companion_sensitive_data");
  /** Raised when the person chooses to practise speaking: the conversation mode starts (ADR 0219 addendum). */
  const [voiceStart, setVoiceStart] = useState(0);
  /** Talking with the language partner (practice or placement): no course questions, no conversation list. */
  const talking = !!(practice || partner);
  const draft = useDraftMode(scope === "knowledge" && !talking);
  const companion = useCompanion();

  async function unnote(messageId: string, memory: CompanionMemory) {
    if (!session) return;
    await api.deleteCompanionMemory(session.token, memory.id).catch(() => {});
    setNoted((n) => ({ ...n, [messageId]: (n[messageId] ?? []).filter((x) => x.id !== memory.id) }));
  }

  useEffect(() => {
    if (!session) return;
    api
      .mentorConversations(session.token)
      .then((r) =>
        setConversations(
          r.conversations.filter((c) => (c.scope ?? "courses") === scope && (!courseId || c.courseId === courseId)),
        ),
      );
    setConversationId(null);
    setMessages([]);
    setWish(null);
    // A practice session goes on in its own conversation.
    if (practice) void open(practice.conversationId);
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resets the panel only for another account, course, scope or practice conversation; open is a new function each render, and rerunning would wipe the conversation shown
  }, [session, courseId, scope, practice?.conversationId]);

  // Stops the voice when the panel goes.
  useEffect(() => () => stopAudio(readRun, playing), []);

  // Braces: scrollIntoView returns a promise in newer browsers, which React would call as a cleanup.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length, streaming?.text]);

  async function open(id: string) {
    if (!session) return;
    setConversationId(id);
    const { conversation } = await api.mentorConversation(session.token, id);
    setMessages(conversation.messages ?? []);
    setWish(conversation.wish ?? null);
  }

  function send(e: FormEvent) {
    e.preventDefault();
    // Enter submits too: a draft without its required field waits like the button.
    if (draft.canSend(input, streaming !== null)) void submit(input.trim());
  }

  /** The conversation messages go to, made with the first one. */
  async function ensureConversation(title: string): Promise<string> {
    if (conversationRef.current) return conversationRef.current;
    const { conversation } = await api.createMentorConversation(session!.token, courseId, scope);
    conversationRef.current = conversation.id;
    setConversationId(conversation.id);
    onConversation?.(conversation.id);
    setConversations((cs) => [{ ...conversation, title: title.slice(0, 80) }, ...cs]);
    return conversation.id;
  }

  /**
   * Sends a message: typed, what was clicked in a planning answer (ADR 0142), or said in the
   * conversation mode (ADR 0202), whose answer comes as speech too (`voice`).
   */
  async function submit(text: string, answer?: PlanAnswer["answer"], voice?: VoiceSink) {
    if (!session || !text || streaming) return;
    setError(null);
    // Written with the note on sensitive data in view: it was said once (ADR 0318).
    if (sensitive.show) sensitive.putAway();
    let id = conversationId;
    try {
      id = await ensureConversation(text);
      const pending = pendingMessage(text);
      setMessages((m) => [...m, pending]);
      setInput("");
      setStreaming({ text: "", citations: [] });
      setHold(voice ? { id: null, upTo: 0 } : null);
      abortRef.current = new AbortController();
      await streamMentorReply(
        session.token,
        id,
        {
          text,
          context: context?.(),
          ...(answer ? { answer } : {}),
          ...(voice ? { voice: true } : {}),
          ...draft.request(answer, voice),
          ...(practice ? { sessionId: practice.sessionId } : partner ? { partner } : {}),
        },
        onReplyEvent({
          pending,
          text,
          voice,
          setStreaming,
          setMessages,
          setHold,
          setWish,
          setLanguageHelp,
          setNoted,
          setError,
          setInput,
          t,
          maybe,
        }),
        abortRef.current.signal,
      );
      // Everything that is said has come; once it has sounded, the whole answer shows.
      if (voice) void voice.played().then(() => setHold(null));
    } catch (err) {
      setHold(null);
      if ((err as Error).name !== "AbortError") {
        setError(mentorError(err));
        setMessages((m) => m.filter((x) => !x.id.startsWith("pending-")));
        setInput(text);
      }
    } finally {
      setStreaming(null);
    }
  }

  function stopReading() {
    stopAudio(readRun, playing);
    setReading(null);
  }

  /** Reads an answer aloud; a second click on the same answer stops it, a click on another switches. */
  function readAloud(message: MentorMessage) {
    return readMessage(message, {
      session,
      reading,
      stopReading,
      setReadError,
      setReading,
      readRun,
      playing,
      mentorError,
      t,
    });
  }

  async function rate(message: MentorMessage, rating: 1 | -1) {
    if (!session) return;
    await api.mentorFeedback(session.token, message.id, rating);
    setMessages((m) => m.map((x) => (x.id === message.id ? { ...x, feedback: rating } : x)));
  }

  const start = startParts(t, {
    talking,
    empty: messages.length === 0 && !streaming,
    dictation,
    planning,
    scope,
    formRef,
    setVoiceStart,
    setInput,
    submit,
  });

  return (
    <div
      className={`flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${className ?? ""}`}
    >
      {!talking && (
        <ConversationHeader
          conversations={conversations}
          conversationId={conversationId}
          onChoose={(id) => (id ? open(id) : (setConversationId(null), setMessages([]), setWish(null)))}
        />
      )}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm" aria-live="polite">
        {sensitive.show && <SensitiveNotice onClose={sensitive.putAway} />}
        {start.practice}
        {start.mentor}
        {answersElement({
          messages,
          hold,
          scope,
          companion,
          languageHelp,
          wish,
          streaming,
          planning,
          submit,
          conversationId,
          session,
          setWish,
          reading,
          readError,
          voice: features?.companionVoice,
          rate,
          readAloud,
          setMessages,
          noted,
          unnote,
        })}
        {streaming && <StreamingAnswer streaming={streaming} hold={hold} />}
        <div ref={endRef} />
      </div>
      <ErrorText error={error} />
      {talking && !planning && <PracticeActions busy={streaming !== null} onSay={(text) => void submit(text)} />}
      {draft.composer}
      <Composer
        formRef={formRef}
        onSubmit={send}
        input={input}
        setInput={setInput}
        talking={talking}
        conversationMode={conversationModeElement(t, {
          planning,
          talking,
          practice,
          partner,
          empty: messages.length === 0,
          busy: streaming !== null,
          voiceStart,
          ensureConversation,
          submit,
          open,
        })}
        language={practice?.language ?? partner?.language}
        onDictated={(said) => void submit(joinDictation(input, said))}
        busy={streaming !== null}
        canSend={draft.canSend(input, streaming !== null)}
      />
      {/* One quiet line, always there (ADR 0349): the notice itself was confirmed once. */}
      <p className="px-3 pb-2 text-[11px] text-slate-500 dark:text-slate-400" data-testid="companion-sensitive-hint">
        {t("mentor.sensitiveHint")}
      </p>
    </div>
  );
}
