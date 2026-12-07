/** Constants and pure helpers of the mentor panel, shared by the panel and its parts without a cycle. */
import type { MentorConversation, MentorMessage } from "@academy/contracts";

/** The starters of an empty course conversation, as keys under `mentor.suggestions`. */
export const SUGGESTIONS = ["simpler", "quiz", "next"] as const;

/** The figure of an empty conversation, with the accessory of its area (ADR 0368, plan 7.1). */
export const EMPTY_POSE: Record<MentorConversation["scope"], string> = {
  courses: "pose.idea",
  plan: "role.plan.pose",
  knowledge: "role.knowledge.pose",
};

/** The starters of an empty planning conversation, as keys under `mentor.plan.starters`. */
export const PLAN_STARTERS = ["website", "data", "ai", "unsure"] as const;

/** A language's name in the portal language. */
export function languageName(locale: string, code: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Nothing found for it: noted under the first such answer only, until one is covered again (ADR 0212). */
export function firstUncovered(messages: MentorMessage[], i: number): boolean {
  for (let j = i - 1; j >= 0; j--) {
    const before = messages[j]!;
    if (before.role === "assistant" && before.grounded !== null) return before.grounded !== false;
  }
  return true;
}
