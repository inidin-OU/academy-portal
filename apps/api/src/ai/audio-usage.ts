import type { AiPurpose } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import type { AudioServed } from "./audio.js";
import { fellBackRow } from "./fell-back.js";

/** One speech call in the organisation's usage records, with its cost (no tokens: audio is priced by minute or character). */
export async function recordAudio(
  sql: Sql,
  entry: {
    tenantId: string;
    userId: string | null;
    feature: string;
    purpose: AiPurpose;
    platform: boolean;
    served: AudioServed;
    latencyMs?: number;
  },
): Promise<void> {
  const s = entry.served;
  const provider = `${entry.platform ? "platform:" : ""}${s.vendor}`;
  // The speech models given up before this one, as codes (ADR 0546).
  const fellBack = fellBackRow(s.fellBack);
  await withTenant(
    sql,
    { tenantId: entry.tenantId },
    (tx) => tx`
    insert into ai_usage (tenant_id, user_id, feature, provider, model, latency_ms, purpose, connection_id, model_id, cost_eur, audio_seconds, characters, served_by_platform, fell_back)
    values (${entry.tenantId}, ${entry.userId}, ${entry.feature}, ${provider}, ${s.model}, ${entry.latencyMs ?? 0}, ${entry.purpose},
            ${s.connectionId}, ${s.modelId}, ${s.costEur}, ${s.seconds ?? null}, ${s.characters ?? null}, ${entry.platform},
            ${fellBack ? tx.json(fellBack as never) : null})
  `,
  );
}
