/** Deletions at the providers (HeyGen, Synthesia, LiveAvatar, Mistral): the queue, its worker and the admin list. */
import type {
  ProviderCopyOutcome,
  ProviderDeletionKind,
  ProviderDeletionProvider,
  ProviderDeletionReason,
  ProviderDeletionView,
} from "@academy/contracts";
import type { Config } from "../config.js";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { AiKeys, connections, serverBase } from "../ai/connections.js";
import { providerCall, ProviderError } from "./http.js";
import { credentials, heygenClient, liveAvatarClient, synthesiaClient } from "./settings.js";

/**
 * What an organisation deletes in the Academy goes at the providers too (ADR 0315, GDPR Art. 17 and
 * 19): a library video made by HeyGen or Synthesia, the files it uploaded
 * for it, an own avatar or voice, a LiveAvatar context, a saved Mistral voice. Each is a row of
 * `provider_deletions`, done by a worker with the organisation's own key and retried; the
 * organisation's admins see the list with what failed. What a provider's API can't delete is kept
 * as `not_supported`: the provider keeps it until the organisation deletes it in its account there.
 */

/** What each provider's API can delete (as they document it, 11/2026). */
const SUPPORTED: Record<ProviderDeletionProvider, readonly ProviderDeletionKind[]> = {
  // DELETE /v3/videos/{id}, /v3/video-translations/{id}, /v3/assets/{id}, /v3/avatars/looks/{id}, /v3/models/audio/voices/{id}.
  heygen: ["video", "translation", "asset", "avatar", "voice"],
  // DELETE /v2/videos/{id}; dubbings, uploaded files, custom avatars and voices have no delete in the API.
  synthesia: ["video"],
  // DELETE /v1/contexts/{id}; avatars and voices have no delete in the API.
  liveavatar: ["context"],
  // DELETE /v1/audio/voices/{id}: a saved (custom) voice.
  mistral: ["voice"],
};

/** Whether the provider's API can delete this kind of thing. */
export const deletableAt = (provider: ProviderDeletionProvider, kind: ProviderDeletionKind) =>
  SUPPORTED[provider].includes(kind);

/** One thing to delete at a provider: whose, which, why and who asked. */
export interface DeletionInput {
  tenantId: string;
  provider: ProviderDeletionProvider;
  kind: ProviderDeletionKind;
  externalId: string;
  label?: string;
  reason: ProviderDeletionReason;
  requestedBy?: string | null;
}

/**
 * Puts a deletion in the queue (or records that the provider can't delete it). Asking again for one
 * that failed puts it back in the queue; one that is done stays done. Runs inside the caller's
 * transaction, so it goes with the deletion here or not at all.
 */
export async function queueDeletion(tx: Tx, d: DeletionInput): Promise<"queued" | "not_supported"> {
  const supported = deletableAt(d.provider, d.kind);
  const status = supported ? "queued" : "not_supported";
  await tx`
    insert into provider_deletions (tenant_id, provider, kind, external_id, label, reason, status, requested_by, finished_at)
    values (${d.tenantId}, ${d.provider}, ${d.kind}, ${d.externalId.slice(0, 200)}, ${(d.label ?? "").slice(0, 200)}, ${d.reason}, ${status},
      ${d.requestedBy ?? null}, ${supported ? null : new Date()})
    on conflict (tenant_id, provider, kind, external_id) do update set
      status = case when provider_deletions.status = 'done' then 'done' else excluded.status end,
      attempts = case when provider_deletions.status = 'done' then provider_deletions.attempts else 0 end,
      run_after = now(), error = case when provider_deletions.status = 'done' then provider_deletions.error else null end,
      reason = excluded.reason, label = case when excluded.label <> '' then excluded.label else provider_deletions.label end
  `;
  return status;
}

/** One line per provider: `queued` when anything there is being deleted, else `not_supported`. */
export function outcomes(
  results: { provider: ProviderDeletionProvider; status: "queued" | "not_supported" }[],
): ProviderCopyOutcome[] {
  const by = new Map<ProviderDeletionProvider, "queued" | "not_supported">();
  for (const r of results) by.set(r.provider, by.get(r.provider) === "queued" ? "queued" : r.status);
  return [...by].map(([provider, status]) => ({ provider, status }));
}

interface JobCopy {
  provider: "heygen" | "synthesia";
  kind: string;
  externalIds: string[];
  videoAssetIds: string[];
  state: { agentVideoId?: string; uploadedAssets?: string[] };
}

/** The copies at the provider of a library video an AI video job made: the video (or translation, dubbing) and what the job uploaded. */
export async function providerCopiesOf(
  tx: Tx,
  videoAssetId: string,
): Promise<{ provider: ProviderDeletionProvider; kind: ProviderDeletionKind; externalId: string }[]> {
  const jobs = await tx<JobCopy[]>`
    select provider, kind, external_ids, video_asset_ids, state from avatar_jobs where ${videoAssetId}::uuid = any(video_asset_ids)
  `;
  const out: { provider: ProviderDeletionProvider; kind: ProviderDeletionKind; externalId: string }[] = [];
  for (const j of jobs) {
    const index = Math.max(0, j.videoAssetIds.indexOf(videoAssetId));
    if (j.provider === "heygen") {
      if (j.kind === "translation") {
        const id = j.externalIds[index] ?? j.externalIds[0];
        if (id) out.push({ provider: "heygen", kind: "translation", externalId: id });
      } else if (j.kind === "agent") {
        if (j.state?.agentVideoId) out.push({ provider: "heygen", kind: "video", externalId: j.state.agentVideoId });
      } else if (j.externalIds[0]) out.push({ provider: "heygen", kind: "video", externalId: j.externalIds[0] });
      for (const a of j.state?.uploadedAssets ?? []) out.push({ provider: "heygen", kind: "asset", externalId: a });
    } else if (j.kind === "dubbing") {
      if (j.externalIds[0]) out.push({ provider: "synthesia", kind: "dubbing", externalId: j.externalIds[0] });
    } else if (j.externalIds[0]) out.push({ provider: "synthesia", kind: "video", externalId: j.externalIds[0] });
  }
  return out;
}

/** Queues the deletion of a library video's copies at its provider; what the person deleting it is told. */
export async function queueVideoCopies(
  tx: Tx,
  input: {
    tenantId: string;
    videoAssetId: string;
    label: string;
    reason: ProviderDeletionReason;
    requestedBy?: string | null;
  },
): Promise<ProviderCopyOutcome[]> {
  const results = [];
  for (const c of await providerCopiesOf(tx, input.videoAssetId)) {
    results.push({
      provider: c.provider,
      status: await queueDeletion(tx, {
        tenantId: input.tenantId,
        ...c,
        label: input.label,
        reason: input.reason,
        requestedBy: input.requestedBy,
      }),
    });
  }
  return outcomes(results);
}

/**
 * What deleting a library video for good will do at its providers, without queueing anything yet:
 * the answer to moving it to the trash (ADR 0325), where it waits before it is deleted for good.
 */
export async function videoCopyOutcomes(tx: Tx, videoAssetId: string): Promise<ProviderCopyOutcome[]> {
  return outcomes(
    (await providerCopiesOf(tx, videoAssetId)).map((c) => ({
      provider: c.provider,
      status: deletableAt(c.provider, c.kind) ? ("queued" as const) : ("not_supported" as const),
    })),
  );
}

// ── The worker ──

interface Row {
  id: string;
  tenantId: string;
  provider: ProviderDeletionProvider;
  kind: ProviderDeletionKind;
  externalId: string;
  attempts: number;
}

/**
 * Can't be done with what is there (no key, a key refused, a request the provider refuses): no retries.
 * Stored as a code the admin page puts into words (`likeness.deletions.errors`), with the provider's own text after it.
 */
export type DeletionError = "not_connected" | "key_refused" | "not_deletable" | "provider_refused";
class DeletionFailed extends Error {
  constructor(code: DeletionError, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

const MAX_ATTEMPTS = 6;
const LEASE = "10 minutes";
/** Seconds until the next try: 1 min, doubling up to 6 h. */
export const retryDelay = (attempts: number) => Math.min(6 * 3600, 60 * 2 ** attempts);

/** What the deletion worker needs: the database, the keyring, the settings and a log. */
export interface DeletionDeps {
  sql: Sql;
  keyring: Keyring;
  config: Config;
  log: { info(obj: unknown, msg?: string): void; error(obj: unknown, msg?: string): void };
  pollMs?: number;
}

/** The organisation's Mistral servers with their keys: a saved voice is in one of their accounts. */
async function mistralKeys(deps: DeletionDeps, tx: Tx, tenantId: string): Promise<{ base: string; key: string }[]> {
  const keys = new AiKeys({ keyring: deps.keyring });
  const out = [];
  for (const c of (await connections(tx, tenantId)).filter((c) => c.vendor === "mistral" && c.apiKey)) {
    out.push({
      base: serverBase(c).replace(/\/$/, "").replace(/\/v1$/, ""),
      key: await keys.open(tx, tenantId, c.apiKey!),
    });
  }
  return out;
}

/** One deletion at its provider with the organisation's key (read in a short transaction, called outside it); gone already counts as done. */
async function perform(deps: DeletionDeps, row: Row): Promise<void> {
  const id = row.externalId;
  const keys = await withTenant(deps.sql, { tenantId: row.tenantId }, async (tx) => {
    if (row.provider === "mistral") return mistralKeys(deps, tx, row.tenantId);
    const creds = await credentials(tx, row.tenantId, deps.keyring, row.provider);
    return creds ? [{ base: "", key: creds.apiKey }] : [];
  });
  if (!keys.length) throw new DeletionFailed("not_connected");
  try {
    if (row.provider === "mistral") return await deleteAtMistral(keys, id);
    await deleteWithKey(deps, row, keys[0]!.key);
  } catch (err) {
    if (err instanceof ProviderError && err.status === 404) return;
    if (err instanceof ProviderError && err.unauthorized) throw new DeletionFailed("key_refused");
    // 400: a request the provider refuses (a stock avatar, a malformed id); 409 (not ready yet) and outages are tried again.
    if (err instanceof ProviderError && err.status === 400) throw new DeletionFailed("provider_refused", err.message);
    throw err;
  }
}

/** A saved voice at Mistral; a 404 only means that account didn't have it. */
async function deleteAtMistral(keys: { base: string; key: string }[], id: string): Promise<void> {
  // Each Mistral account the organisation connected, until one had the voice.
  for (const k of keys) {
    try {
      await providerCall(
        "Mistral",
        `${k.base}/v1/audio/voices/${encodeURIComponent(id)}`,
        { authorization: `Bearer ${k.key}` },
        { method: "DELETE" },
      );
      return;
    } catch (err) {
      if (!(err instanceof ProviderError && err.status === 404)) throw err;
    }
  }
}

/** The deletion at HeyGen, Synthesia or LiveAvatar with the organisation's key; a kind they can't delete fails. */
async function deleteWithKey(deps: DeletionDeps, row: Row, apiKey: string): Promise<void> {
  const id = row.externalId;
  if (row.provider === "heygen") {
    const heygen = heygenClient(deps.config, apiKey);
    if (row.kind === "video") await heygen.deleteVideo(id);
    else if (row.kind === "translation") await heygen.deleteTranslation(id);
    else if (row.kind === "asset") await heygen.deleteAsset(id);
    else if (row.kind === "avatar") await heygen.deleteLook(id);
    else if (row.kind === "voice") await heygen.deleteVoice(id);
    else throw new DeletionFailed("not_deletable");
  } else if (row.provider === "synthesia") {
    if (row.kind !== "video") throw new DeletionFailed("not_deletable");
    await synthesiaClient(deps.config, apiKey).deleteVideo(id);
  } else {
    if (row.kind !== "context") throw new DeletionFailed("not_deletable");
    await liveAvatarClient(deps.config, apiKey).deleteContext(id);
  }
}

async function settle(
  deps: DeletionDeps,
  row: Row,
  err: unknown | null,
  retry: boolean,
): Promise<"done" | "queued" | "failed"> {
  if (!err) {
    await deps.sql`update provider_deletions set status = 'done', error = null, locked_until = null, finished_at = now(), attempts = attempts + 1 where id = ${row.id}`;
    return "done";
  }
  const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
  const again = retry && !(err instanceof DeletionFailed) && row.attempts + 1 < MAX_ATTEMPTS;
  if (again) {
    await deps.sql`
      update provider_deletions set attempts = attempts + 1, error = ${message}, locked_until = null,
        run_after = now() + make_interval(secs => ${retryDelay(row.attempts)})
      where id = ${row.id}`;
    deps.log.error(
      { deletion: row.id, provider: row.provider, attempt: row.attempts + 1, err: message },
      "deletion at the provider will be retried",
    );
    return "queued";
  }
  await deps.sql`update provider_deletions set status = 'failed', attempts = attempts + 1, error = ${message}, locked_until = null, finished_at = now() where id = ${row.id}`;
  deps.log.error({ deletion: row.id, provider: row.provider, err: message }, "deletion at the provider failed");
  return "failed";
}

/**
 * Runs the queue: claims a due row with SKIP LOCKED under a lease, deletes it at the provider with the
 * organisation's key, and retries outages with a growing pause (1 minute up to 6 hours, 6 tries).
 */
export class ProviderDeletionRunner {
  private running = false;
  private loop: Promise<void> | null = null;

  constructor(private readonly deps: DeletionDeps) {}

  async processNext(): Promise<boolean> {
    // Runs as the table owner: the worker serves every organisation.
    const [row] = await this.deps.sql<Row[]>`
      update provider_deletions set locked_until = now() + ${LEASE}::interval
      where id = (
        select id from provider_deletions
        where status = 'queued' and run_after <= now() and (locked_until is null or locked_until < now())
        order by run_after limit 1 for update skip locked
      )
      returning id, tenant_id, provider, kind, external_id, attempts
    `;
    if (!row) return false;
    let err: unknown = null;
    try {
      await perform(this.deps, row);
    } catch (e) {
      err = e;
    }
    await settle(this.deps, row, err, true);
    return true;
  }

  start(): void {
    this.running = true;
    this.loop = (async () => {
      while (this.running) {
        let worked = false;
        try {
          worked = await this.processNext();
        } catch (err) {
          this.deps.log.error({ err }, "provider deletion worker error");
        }
        if (!worked && this.running) await new Promise((r) => setTimeout(r, this.deps.pollMs ?? 5000));
      }
    })();
  }

  async stop(): Promise<void> {
    this.running = false;
    await this.loop;
    this.loop = null;
  }
}

/**
 * Does every queued deletion of an organisation now, once each (its erasure: the keys go with it, so
 * nothing can be retried later). Returns how many were done and which failed, for the erasure's record.
 */
export async function deleteAllNow(
  deps: DeletionDeps,
  tenantId: string,
): Promise<{
  done: number;
  failed: { provider: string; kind: string; error: string }[];
  notSupported: { provider: string; kind: string }[];
}> {
  const rows = await deps.sql<
    Row[]
  >`select id, tenant_id, provider, kind, external_id, attempts from provider_deletions where tenant_id = ${tenantId} and status in ('queued', 'failed')`;
  let done = 0;
  const failed: { provider: string; kind: string; error: string }[] = [];
  for (const row of rows) {
    let err: unknown = null;
    try {
      await perform(deps, row);
    } catch (e) {
      err = e;
    }
    if ((await settle(deps, row, err, false)) === "done") done++;
    else
      failed.push({
        provider: row.provider,
        kind: row.kind,
        error: (err instanceof Error ? err.message : String(err)).slice(0, 200),
      });
  }
  const notSupported = await deps.sql<
    { provider: string; kind: string }[]
  >`select provider, kind from provider_deletions where tenant_id = ${tenantId} and status = 'not_supported'`;
  return { done, failed, notSupported: [...notSupported] };
}

/** The organisation's deletions at providers, newest first, for its admins. */
export async function deletionsOf(tx: Tx): Promise<ProviderDeletionView[]> {
  const rows = await tx<
    (Omit<ProviderDeletionView, "createdAt" | "finishedAt"> & { createdAt: Date; finishedAt: Date | null })[]
  >`
    select id, provider, kind, external_id, label, reason, status, attempts, error, created_at, finished_at
    from provider_deletions order by (status = 'failed') desc, created_at desc limit 200
  `;
  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
  }));
}
