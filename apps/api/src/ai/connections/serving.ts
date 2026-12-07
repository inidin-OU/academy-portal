/**
 * Which of a provider's models serves a task or role, and the check that a task's providers exist
 * and can serve it. Pure functions over loaded rows.
 */
import {
  AI_PURPOSE_ROLE,
  AI_ROLE_STANDINS,
  AI_SINGLE_PROVIDER,
  aiRoleKind,
  type AiChatRole,
  type AiModelKind,
  type AiModelRole,
  type AiPurpose,
} from "@academy/contracts";
import type { ConnectionRow, ModelRow } from "./shared.js";

/** Whether a provider can serve a task: any text model for a text task, else a model of the very role. */
export function serves(mods: ModelRow[], connectionId: string, purpose: AiPurpose): boolean {
  const own = mods.filter((m) => m.connectionId === connectionId);
  const role = AI_PURPOSE_ROLE[purpose];
  return aiRoleKind(role) === "chat" ? own.some((m) => m.kind === "chat") : own.some((m) => m.role === role);
}

const MISSING: Record<AiModelKind, string> = {
  chat: "language model",
  embeddings: "embeddings model",
  transcription: "speech recognition model",
  speech: "speech output model",
  pronunciation: "pronunciation assessment",
  voice: "speech-to-speech model",
};

/** The providers of every task exist in the scope and can serve it. */
export function checkRoutes(
  conns: ConnectionRow[],
  mods: ModelRow[],
  next: Partial<Record<AiPurpose, string[]>>,
): string | null {
  const known = new Set(conns.map((c) => c.id));
  for (const [purpose, ids] of Object.entries(next) as [AiPurpose, string[]][]) {
    for (const id of ids) {
      if (!known.has(id)) return `routes.${purpose}: unknown provider ${id}`;
      if (!serves(mods, id, purpose)) {
        const name = conns.find((c) => c.id === id)!.name;
        return `routes.${purpose}: ${name} has no ${MISSING[aiRoleKind(AI_PURPOSE_ROLE[purpose])]}`;
      }
    }
    if (ids.length > 1 && AI_SINGLE_PROVIDER.includes(purpose))
      return `routes.${purpose}: only one provider serves this task`;
  }
  return null;
}

/** The model a role takes from a provider: its own, else (text roles only) a stand-in among the text roles. */
export function modelFor<M extends { role: AiModelRole }>(own: M[], role: AiModelRole): M | undefined {
  if (aiRoleKind(role) !== "chat") return own.find((m) => m.role === role);
  for (const r of AI_ROLE_STANDINS[role as AiChatRole]) {
    const m = own.find((x) => x.role === r);
    if (m) return m;
  }
  return undefined;
}
