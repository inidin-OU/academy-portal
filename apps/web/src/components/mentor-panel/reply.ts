// The mentor panel's streamed reply: what each event of an answer coming in changes in the panel (text and
// citations, the stored message, the wish, language help, what the companion noted, the voice, an error).
import type { Dispatch, SetStateAction } from "react";
import type { CompanionMemory, LearningWishView, MentorCitation, MentorMessage } from "@academy/contracts";
import type { streamMentorReply } from "@/lib/api";
import type { I18n } from "@/lib/i18n";
import type { VoiceSink } from "../conversation-mode";
import type { Hold } from "./answer";

/** One event of a streamed reply. */
type ReplyEvent = Parameters<Parameters<typeof streamMentorReply>[3]>[0];

/** An answer coming in: its text so far and its citations. */
export type Streaming = { text: string; citations: MentorCitation[] } | null;

/** What a reply's events change: the message sent, the panel's state, and how errors are worded. */
export interface ReplyTo {
  pending: MentorMessage;
  text: string;
  voice: VoiceSink | undefined;
  setStreaming: Dispatch<SetStateAction<Streaming>>;
  setMessages: Dispatch<SetStateAction<MentorMessage[]>>;
  setHold: Dispatch<SetStateAction<Hold>>;
  setWish: Dispatch<SetStateAction<LearningWishView | null>>;
  setLanguageHelp: Dispatch<SetStateAction<Record<string, { language: string | null }>>>;
  setNoted: Dispatch<SetStateAction<Record<string, CompanionMemory[]>>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setInput: Dispatch<SetStateAction<string>>;
  t: I18n["t"];
  maybe: I18n["maybe"];
}

/** The handler for a reply's events: text and citations stream in, then the stored answer; voice; an error. */
export function onReplyEvent(r: ReplyTo) {
  const { pending, text, voice, setStreaming, setMessages, setHold, setWish, setLanguageHelp, setNoted } = r;
  const { setError, setInput, t, maybe } = r;
  return (ev: ReplyEvent) => {
    if (ev.type === "delta") setStreaming((s) => s && { ...s, text: s.text + ev.text });
    else if (ev.type === "citation") setStreaming((s) => s && { ...s, citations: [...s.citations, ev.citation] });
    else if (ev.type === "done") {
      setMessages((m) => [...m.map((x) => (x.id === pending.id ? { ...x, id: ev.userMessageId } : x)), ev.message]);
      setHold((h) => h && { ...h, id: ev.message.id });
      if (ev.wish) setWish(ev.wish);
      if (ev.languageHelp) setLanguageHelp((h) => ({ ...h, [ev.message.id]: ev.languageHelp! }));
      // The answer is in; what the companion notes comes after it.
      setStreaming(null);
    } else if (ev.type === "memory") setNoted((n) => ({ ...n, [ev.messageId]: ev.memories }));
    else if (ev.type === "audio")
      voice?.audio(ev.contentType, ev.data, () => setHold((h) => h && { ...h, upTo: Math.max(h.upTo, ev.upTo) }));
    else if (ev.type === "voice_off") {
      voice?.off(ev.reason);
      setHold(null);
    } else if (ev.type === "error") {
      setHold(null);
      setError(maybe(`mentor.errors.${ev.code}`) ?? t("mentor.errors.unavailable"));
      setMessages((m) => m.filter((x) => x.id !== pending.id));
      setInput(text);
    }
  };
}

/** The person's message as shown until it is stored (it then takes the stored id). */
export const pendingMessage = (text: string): MentorMessage => ({
  id: `pending-${Date.now()}`,
  role: "user",
  text,
  citations: [],
  grounded: null,
  feedback: null,
  createdAt: new Date().toISOString(),
});
