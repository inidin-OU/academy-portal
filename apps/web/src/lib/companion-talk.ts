import { createContext, useContext } from "react";

/** A conversation running in one of the companion's areas: how it is going, and how to end it. */
export interface CompanionTalk {
  phase: "starting" | "listening" | "thinking" | "speaking";
  /** The language spoken (a language partner), else null. */
  language: string | null;
  stop: () => void;
}

/**
 * Where a conversation mode tells the companion it runs (null: it ended), so the conversation goes
 * on while the person looks at another area, and every area shows it with a way back (ADR 0219
 * addendum). Outside the companion there is none.
 */
export const CompanionTalkContext = createContext<((talk: CompanionTalk | null) => void) | null>(null);

export const useTalkReport = () => useContext(CompanionTalkContext);
