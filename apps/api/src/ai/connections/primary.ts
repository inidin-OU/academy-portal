/**
 * The single language model, embeddings and speech recognition, as set up in one step: which provider serves each
 * of them first, and removing it.
 */
import type { AiModelRole, AiPurpose } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { at, type AiScope } from "../scope-tables.js";
import { connection } from "./providers.js";
import { modelFor } from "./serving.js";
import type { ConnectionRow, ModelRow } from "./shared.js";
import { routes } from "./tasks.js";

/** The one-step settings: the language model, the embeddings and the speech recognition. */
export type PrimaryKind = "chat" | "embeddings" | "transcription";

/** The task a one-step setting stands for, and the role of its model. */
export const primaryPurpose = (kind: PrimaryKind): AiPurpose =>
  kind === "chat" ? "chat.default" : kind === "embeddings" ? "embeddings" : "transcription.media";
/** The role of the model a one-step setting sets. */
export const primaryRole = (kind: PrimaryKind): AiModelRole => (kind === "chat" ? "standard" : kind);
/** What the name of a provider a one-step setting adds ends with, so the three settings' providers tell apart. */
export const PRIMARY_SUFFIX: Record<PrimaryKind, string> = {
  chat: "",
  embeddings: " (embeddings)",
  transcription: " (speech recognition)",
};

/** The provider that serves a one-step setting first, with the model it uses there. */
export interface Primary {
  connection: ConnectionRow;
  model: ModelRow;
}

/**
 * The provider that serves the default task (or the embeddings, or the video transcripts) first,
 * with the model it uses there.
 */
export async function primary(tx: Tx, scope: AiScope, kind: PrimaryKind): Promise<Primary | null> {
  const ids = (await routes(tx, scope))[primaryPurpose(kind)] ?? [];
  if (!ids.length) return null;
  const conn = await connection(tx, scope, ids[0]!);
  if (!conn) return null;
  const own = await tx<
    ModelRow[]
  >`select id, connection_id, kind, role, model, input_price, output_price, voice, effort, cache_read_price, cache_write_price from ${at(tx, scope, "ai_models")} where connection_id = ${conn.id}`;
  const model = modelFor(own, primaryRole(kind));
  return model ? { connection: conn, model } : null;
}

/** Removes the provider that serves first (the one-step API's "remove"), with its models. */
export async function removePrimary(tx: Tx, scope: AiScope, kind: PrimaryKind): Promise<void> {
  const before = await primary(tx, scope, kind);
  if (before) await tx`delete from ${at(tx, scope, "ai_connections")} where id = ${before.connection.id}`;
}

/** Removes a provider that no task uses any more, with its models; one still in use stays. */
export async function dropIfUnused(tx: Tx, scope: AiScope, connectionId: string): Promise<void> {
  await tx`delete from ${at(tx, scope, "ai_connections")} c where c.id = ${connectionId} and not exists (select 1 from ${at(tx, scope, "ai_task_routes")} r where r.connection_id = c.id)`;
}
